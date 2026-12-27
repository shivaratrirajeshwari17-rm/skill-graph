import { Router } from "express";
import { z } from "zod";
import type { Env } from "../config/env.js";
import { createRequireAuth } from "../middleware/auth.js";
import { AppError } from "../middleware/errorHandler.js";
import { validateBody } from "../middleware/validate.js";
import { AnalysisModel } from "../models/Analysis.js";
import { FeedbackModel, RoleModel } from "../models/Catalog.js";
import { ProfileModel } from "../models/Profile.js";
import { ProgressEventModel } from "../models/ProgressEvent.js";
import { RefreshTokenModel } from "../models/RefreshToken.js";
import { ResumeModel } from "../models/Resume.js";
import { RoadmapModel } from "../models/Roadmap.js";
import { UserModel } from "../models/User.js";
import { UserSkillModel } from "../models/UserSkill.js";
import { clearAuthCookies } from "../services/authTokens.js";

const profileUpdateSchema = z.object({
  education: z
    .array(
      z.object({
        degree: z.string().trim().min(1).max(120),
        field: z.string().trim().min(1).max(120),
        institution: z.string().trim().max(160).default(""),
        year: z.number().int().min(1950).max(2100).optional(),
      }),
    )
    .max(20)
    .optional(),
  experience: z
    .array(
      z.object({
        title: z.string().trim().min(1).max(120),
        domain: z.string().trim().max(120).default(""),
        summary: z.string().trim().max(1000).default(""),
        months: z.number().int().min(0).max(600).default(0),
      }),
    )
    .max(30)
    .optional(),
  interests: z.array(z.string().trim().min(1).max(60)).max(30).optional(),
  weeklyHours: z.number().min(1).max(80).optional(),
  targetRoleId: z.string().trim().min(1).max(100).nullable().optional(),
  preferences: z
    .object({
      cost: z.enum(["any", "free", "paid"]).default("free"),
      formats: z
        .array(z.enum(["documentation", "guide", "interactive", "course", "video", "book"]))
        .min(1)
        .default(["documentation", "guide", "interactive", "course", "book"]),
    })
    .optional(),
});

export function createProfileRouter(env: Env): Router {
  const router = Router();
  const requireAuth = createRequireAuth(env);

  router.get("/profile", requireAuth, async (req, res, next) => {
    try {
      let profile = await ProfileModel.findOne({ userId: req.user!.id }).lean();
      if (!profile) {
        const created = await ProfileModel.create({ userId: req.user!.id });
        profile = created.toObject();
      }
      res.json({ profile });
    } catch (err) {
      next(err);
    }
  });

  router.put(
    "/profile",
    requireAuth,
    validateBody(profileUpdateSchema),
    async (req, res, next) => {
      try {
        const body = req.body as z.infer<typeof profileUpdateSchema>;
        if (body.targetRoleId) {
          const roleExists = await RoleModel.exists({ id: body.targetRoleId });
          if (!roleExists) {
            next(new AppError(404, "ROLE_NOT_FOUND", `Unknown targetRoleId: ${body.targetRoleId}`));
            return;
          }
        }
        const profile = await ProfileModel.findOneAndUpdate(
          { userId: req.user!.id },
          { $set: body },
          { returnDocument: "after", upsert: true, runValidators: true },
        ).lean();
        res.json({ profile });
      } catch (err) {
        next(err);
      }
    },
  );

  router.get("/account/export", requireAuth, async (req, res, next) => {
    try {
      const userId = req.user!.id;
      const [user, profile, resumes, userSkills, analyses, roadmaps, progressEvents, feedback] =
        await Promise.all([
          UserModel.findById(userId).select("-passwordHash").lean(),
          ProfileModel.findOne({ userId }).lean(),
          ResumeModel.find({ userId }).lean(),
          UserSkillModel.find({ userId }).lean(),
          AnalysisModel.find({ userId }).lean(),
          RoadmapModel.find({ userId }).lean(),
          ProgressEventModel.find({ userId }).lean(),
          FeedbackModel.find({ userId }).lean(),
        ]);

      res.json({
        exportedAt: new Date().toISOString(),
        user,
        profile,
        resumes,
        userSkills,
        analyses,
        roadmaps,
        progressEvents,
        feedback,
      });
    } catch (err) {
      next(err);
    }
  });

  router.delete("/account", requireAuth, async (req, res, next) => {
    try {
      const userId = req.user!.id;
      // Remove all user-owned records across every collection (Section 15)
      await Promise.all([
        ProfileModel.deleteMany({ userId }),
        ResumeModel.deleteMany({ userId }),
        UserSkillModel.deleteMany({ userId }),
        AnalysisModel.deleteMany({ userId }),
        RoadmapModel.deleteMany({ userId }),
        ProgressEventModel.deleteMany({ userId }),
        RefreshTokenModel.deleteMany({ userId }),
        FeedbackModel.deleteMany({ userId }),
        UserModel.deleteOne({ _id: userId }),
      ]);
      clearAuthCookies(res, env);
      res.status(204).send();
    } catch (err) {
      next(err);
    }
  });

  return router;
}
