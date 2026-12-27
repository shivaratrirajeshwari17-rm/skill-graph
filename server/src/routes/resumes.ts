import mongoose from "mongoose";
import { Router, type NextFunction, type Request, type Response } from "express";
import { rateLimit } from "express-rate-limit";
import multer from "multer";
import { z } from "zod";
import type { Env } from "../config/env.js";
import { createRequireAuth } from "../middleware/auth.js";
import { AppError } from "../middleware/errorHandler.js";
import { validateBody } from "../middleware/validate.js";
import { FeedbackModel } from "../models/Catalog.js";
import { ProgressEventModel } from "../models/ProgressEvent.js";
import { ResumeModel } from "../models/Resume.js";
import { UserSkillModel } from "../models/UserSkill.js";
import type { AiServiceClient } from "../services/aiClient.js";

const MAX_PDF_BYTES = 4 * 1024 * 1024;
const PDF_MAGIC = Buffer.from("%PDF-");

const confirmSchema = z.object({
  decisions: z
    .array(
      z.object({
        skillId: z.string().trim().min(1).max(100),
        action: z.enum(["accept", "reject"]),
        // Optional initial self-rated level; if omitted, stored as level 1 provisional=true
        level: z.number().int().min(1).max(4).optional(),
      }),
    )
    .min(1)
    .max(200),
});

function evidenceKindFromFactor(
  factor: number,
  section: string,
): "self_declared" | "resume_skills_or_cert" | "resume_experience_or_project" | "completed_platform_project" {
  if (factor >= 0.9) return "completed_platform_project";
  if (factor >= 0.8 || section === "experience" || section === "projects") {
    return "resume_experience_or_project";
  }
  if (factor >= 0.5 || section === "skills" || section === "certifications") {
    return "resume_skills_or_cert";
  }
  return "self_declared";
}

export function createResumesRouter(env: Env, aiClient: AiServiceClient): Router {
  const router = Router();
  const requireAuth = createRequireAuth(env);

  const uploadLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: env.NODE_ENV === "test" ? 1000 : 15,
    standardHeaders: true,
    legacyHeaders: false,
    handler: (req, res) => {
      res.status(429).json({
        error: {
          code: "RATE_LIMITED",
          message: "Too many resume uploads. Please wait before trying again.",
          details: null,
          requestId: req.requestId ?? "unknown",
        },
      });
    },
  });

  // Strictly in-memory storage; raw PDF bytes are discarded after FastAPI parses them
  const upload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: MAX_PDF_BYTES, files: 1 },
  });

  const handleUpload = (req: Request, res: Response, next: NextFunction): void => {
    upload.single("file")(req, res, (err: unknown) => {
      if (err instanceof multer.MulterError) {
        if (err.code === "LIMIT_FILE_SIZE") {
          next(
            new AppError(
              413,
              "PDF_TOO_LARGE",
              "PDF exceeds the 4 MB maximum size limit.",
            ),
          );
          return;
        }
        next(new AppError(400, "UPLOAD_ERROR", err.message));
        return;
      }
      if (err) {
        next(err);
        return;
      }
      next();
    });
  };

  router.post(
    "/resumes",
    requireAuth,
    uploadLimiter,
    handleUpload,
    async (req, res, next) => {
      try {
        const consentRaw = (req.body as Record<string, unknown> | undefined)?.consent;
        const consented =
          consentRaw === true || consentRaw === "true" || consentRaw === "1";
        if (!consented) {
          next(
            new AppError(
              400,
              "CONSENT_REQUIRED",
              "Please confirm consent to process your resume before uploading. Raw PDF files are never stored.",
            ),
          );
          return;
        }

        const file = req.file;
        if (!file) {
          next(new AppError(400, "FILE_REQUIRED", "Please attach a PDF file under field 'file'."));
          return;
        }
        if (file.mimetype !== "application/pdf") {
          next(
            new AppError(
              415,
              "PDF_INVALID_MIME",
              "Only PDF files (application/pdf) are supported. You can also enter skills manually.",
            ),
          );
          return;
        }
        if (
          file.buffer.length < PDF_MAGIC.length ||
          !file.buffer.subarray(0, 16).includes(PDF_MAGIC)
        ) {
          next(
            new AppError(
              415,
              "PDF_INVALID_SIGNATURE",
              "The uploaded file does not have a valid PDF signature (%PDF-).",
            ),
          );
          return;
        }

        const aiResult = await aiClient.parseAndExtract(
          file.buffer,
          file.originalname,
          file.mimetype,
          req.requestId,
        );

        const resume = await ResumeModel.create({
          userId: req.user!.id,
          status: "parsed",
          pageCount: aiResult.pageCount,
          layoutMode: aiResult.layoutMode,
          sectionsFound: aiResult.sectionsFound,
          candidates: aiResult.candidates.map((c) => ({ ...c, decision: "pending" })),
          excludedNegatedOrAspirationalCount: aiResult.excludedNegatedOrAspirationalCount,
          consentAcceptedAt: new Date(),
          datasetVersion: aiResult.datasetVersion,
          modelVersion: aiResult.modelVersion,
          error: null,
        });

        res.status(201).json({ resume });
      } catch (err) {
        next(err);
      }
    },
  );

  router.get("/resumes/:id", requireAuth, async (req, res, next) => {
    try {
      const id = typeof req.params.id === "string" ? req.params.id : "";
      if (!mongoose.Types.ObjectId.isValid(id)) {
        next(new AppError(404, "RESUME_NOT_FOUND", "Resume not found."));
        return;
      }
      const resume = await ResumeModel.findOne({ _id: id, userId: req.user!.id }).lean();
      if (!resume) {
        next(new AppError(404, "RESUME_NOT_FOUND", "Resume not found."));
        return;
      }
      res.json({ resume });
    } catch (err) {
      next(err);
    }
  });

  router.post(
    "/resumes/:id/confirm",
    requireAuth,
    validateBody(confirmSchema),
    async (req, res, next) => {
      try {
        const id = typeof req.params.id === "string" ? req.params.id : "";
        if (!mongoose.Types.ObjectId.isValid(id)) {
          next(new AppError(404, "RESUME_NOT_FOUND", "Resume not found."));
          return;
        }
        const resume = await ResumeModel.findOne({ _id: id, userId: req.user!.id });
        if (!resume) {
          next(new AppError(404, "RESUME_NOT_FOUND", "Resume not found."));
          return;
        }

        const { decisions } = req.body as z.infer<typeof confirmSchema>;
        const candidateBySkill = new Map(resume.candidates.map((c) => [c.skillId, c]));

        let acceptedCount = 0;
        let rejectedCount = 0;
        const feedbackDocs: Array<{
          userId: string;
          skillId: string;
          type: "explicit" | "suggested" | "inferred";
          action: "accepted" | "rejected";
          section: string | null;
          rule: string | null;
        }> = [];

        for (const decision of decisions) {
          const cand = candidateBySkill.get(decision.skillId);
          if (!cand) continue;

          if (decision.action === "reject") {
            cand.decision = "rejected";
            rejectedCount += 1;
            // Omit evidence snippet intentionally (ADR-003: no resume content exposed to Admin)
            feedbackDocs.push({
              userId: req.user!.id,
              skillId: cand.skillId,
              type: cand.type,
              action: "rejected",
              section: cand.section,
              rule: cand.rule,
            });
            continue;
          }

          cand.decision = "accepted";
          acceptedCount += 1;
          const evKind = evidenceKindFromFactor(cand.suggestedEvidenceFactor, cand.section);
          const evEntry = {
            kind: evKind,
            factor: cand.suggestedEvidenceFactor,
            section: cand.section,
            snippet: cand.evidenceSnippet,
            resumeId: resume._id,
          };

          const existing = await UserSkillModel.findOne({
            userId: req.user!.id,
            skillId: cand.skillId,
          });
          if (!existing) {
            // Section 6: resume mention does not prove level; default to level 1 provisional until rated
            await UserSkillModel.create({
              userId: req.user!.id,
              skillId: cand.skillId,
              level: decision.level ?? 1,
              provisional: decision.level === undefined,
              source: cand.type,
              confirmed: true,
              evidence: [evEntry],
            });
          } else {
            existing.confirmed = true;
            if (decision.level !== undefined) {
              existing.level = decision.level;
              existing.provisional = false;
            }
            const alreadyLinked = existing.evidence.some(
              (ev) => ev.resumeId && ev.resumeId.toString() === resume._id.toString(),
            );
            if (!alreadyLinked) {
              existing.evidence.push(evEntry);
            }
            await existing.save();
          }

          feedbackDocs.push({
            userId: req.user!.id,
            skillId: cand.skillId,
            type: cand.type,
            action: "accepted",
            section: cand.section,
            rule: cand.rule,
          });
        }

        if (feedbackDocs.length > 0) {
          await FeedbackModel.insertMany(feedbackDocs);
        }

        resume.status = "confirmed";
        resume.markModified("candidates");
        await resume.save();

        await ProgressEventModel.create({
          userId: req.user!.id,
          type: "resume_confirmed",
          skillId: null,
          before: null,
          after: {
            resumeId: resume._id.toString(),
            acceptedCount,
            rejectedCount,
          },
        });

        res.json({
          resume,
          summary: { acceptedCount, rejectedCount },
        });
      } catch (err) {
        next(err);
      }
    },
  );

  router.delete("/resumes/:id", requireAuth, async (req, res, next) => {
    try {
      const id = typeof req.params.id === "string" ? req.params.id : "";
      if (!mongoose.Types.ObjectId.isValid(id)) {
        next(new AppError(404, "RESUME_NOT_FOUND", "Resume not found."));
        return;
      }
      const deleted = await ResumeModel.findOneAndDelete({
        _id: id,
        userId: req.user!.id,
      }).lean();
      if (!deleted) {
        next(new AppError(404, "RESUME_NOT_FOUND", "Resume not found."));
        return;
      }
      res.status(204).send();
    } catch (err) {
      next(err);
    }
  });

  return router;
}
