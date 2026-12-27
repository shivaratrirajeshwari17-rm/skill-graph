import mongoose from "mongoose";
import { Router } from "express";
import { z } from "zod";
import type { Env } from "../config/env.js";
import { createRequireAuth } from "../middleware/auth.js";
import { AppError } from "../middleware/errorHandler.js";
import { buildPaginationMeta, parsePagination, validateBody } from "../middleware/validate.js";
import { AnalysisModel } from "../models/Analysis.js";
import { RoleModel } from "../models/Catalog.js";
import { ProgressEventModel } from "../models/ProgressEvent.js";
import { UserSkillModel } from "../models/UserSkill.js";
import type { AiServiceClient } from "../services/aiClient.js";

const createAnalysisSchema = z.object({
  roleId: z.string().trim().min(1).max(100),
});

export function createAnalysesRouter(env: Env, aiClient: AiServiceClient): Router {
  const router = Router();
  const requireAuth = createRequireAuth(env);

  router.post(
    "/analyses",
    requireAuth,
    validateBody(createAnalysisSchema),
    async (req, res, next) => {
      try {
        const { roleId } = req.body as z.infer<typeof createAnalysisSchema>;
        const roleExists = await RoleModel.exists({ id: roleId });
        if (!roleExists) {
          next(new AppError(404, "ROLE_NOT_FOUND", `Unknown roleId: ${roleId}`));
          return;
        }

        // Only confirmed userSkills feed analysis (never pending/rejected resume candidates)
        const confirmedSkills = await UserSkillModel.find({
          userId: req.user!.id,
          confirmed: true,
        })
          .sort({ skillId: 1 })
          .lean();

        const inputs = confirmedSkills.map((sk) => {
          const maxFactor =
            sk.evidence.length > 0
              ? Math.max(...sk.evidence.map((ev) => ev.factor))
              : 0.4;
          const describedInProjectOrExperience = sk.evidence.some(
            (ev) => ev.kind === "resume_experience_or_project",
          );
          const completedPlatformProject = sk.evidence.some(
            (ev) => ev.kind === "completed_platform_project",
          );
          return {
            skillId: sk.skillId,
            level: sk.level,
            evidenceFactor: maxFactor,
            provisional: sk.provisional,
            describedInProjectOrExperience,
            completedPlatformProject,
          };
        });

        const aiResult = await aiClient.analyze(
          {
            roleId,
            skills: inputs,
          },
          req.requestId,
        );

        const doc = await AnalysisModel.create({
          userId: req.user!.id,
          roleId: aiResult.roleId,
          roleTitle: aiResult.roleTitle,
          scores: aiResult.scores,
          band: aiResult.band,
          bandReason: aiResult.bandReason,
          disclaimer: aiResult.disclaimer,
          items: aiResult.items,
          priorityOrder: aiResult.priorityOrder,
          countsByClass: aiResult.countsByClass,
          coreProjectCount: aiResult.coreProjectCount,
          inputsSnapshot: { skills: inputs },
          datasetVersion: aiResult.datasetVersion,
          modelVersion: aiResult.modelVersion,
          scoringVersion: aiResult.scoringVersion,
        });

        await ProgressEventModel.create({
          userId: req.user!.id,
          type: "analysis_created",
          skillId: null,
          before: null,
          after: {
            analysisId: doc._id.toString(),
            roleId: doc.roleId,
            matchScore: aiResult.scores.matchScore,
            evidenceScore: aiResult.scores.evidenceScore,
            band: doc.band,
            datasetVersion: doc.datasetVersion,
            scoringVersion: doc.scoringVersion,
          },
        });

        res.status(201).json({ analysis: doc });
      } catch (err) {
        next(err);
      }
    },
  );

  router.get("/analyses", requireAuth, async (req, res, next) => {
    try {
      const { page, limit, skip } = parsePagination(req.query);
      const filter: Record<string, unknown> = { userId: req.user!.id };
      if (typeof req.query.roleId === "string" && req.query.roleId.trim()) {
        filter.roleId = req.query.roleId.trim();
      }
      const [data, total] = await Promise.all([
        AnalysisModel.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit).lean(),
        AnalysisModel.countDocuments(filter),
      ]);
      res.json({
        data,
        pagination: buildPaginationMeta(page, limit, total),
      });
    } catch (err) {
      next(err);
    }
  });

  router.get("/analyses/:id", requireAuth, async (req, res, next) => {
    try {
      const id = typeof req.params.id === "string" ? req.params.id : "";
      if (!mongoose.Types.ObjectId.isValid(id)) {
        next(new AppError(404, "ANALYSIS_NOT_FOUND", "Analysis not found."));
        return;
      }
      const analysis = await AnalysisModel.findOne({ _id: id, userId: req.user!.id }).lean();
      if (!analysis) {
        next(new AppError(404, "ANALYSIS_NOT_FOUND", "Analysis not found."));
        return;
      }
      res.json({ analysis });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
