import mongoose from "mongoose";
import { Router } from "express";
import { z } from "zod";
import type { Env } from "../config/env.js";
import { createRequireAuth } from "../middleware/auth.js";
import { AppError } from "../middleware/errorHandler.js";
import { buildPaginationMeta, parsePagination, validateBody } from "../middleware/validate.js";
import { SkillModel } from "../models/Catalog.js";
import { ProgressEventModel } from "../models/ProgressEvent.js";
import { UserSkillModel } from "../models/UserSkill.js";

const createSkillSchema = z.object({
  skillId: z.string().trim().min(1).max(100),
  level: z.number().int().min(0).max(4).default(1),
  provisional: z.boolean().optional(),
});

const patchSkillSchema = z.object({
  level: z.number().int().min(0).max(4).optional(),
  provisional: z.boolean().optional(),
  confirmed: z.boolean().optional(),
});

export function createUserSkillsRouter(env: Env): Router {
  const router = Router();
  const requireAuth = createRequireAuth(env);

  router.get("/me/skills", requireAuth, async (req, res, next) => {
    try {
      const { page, limit, skip } = parsePagination(req.query);
      const filter = { userId: req.user!.id };
      const [data, total] = await Promise.all([
        UserSkillModel.find(filter).sort({ skillId: 1 }).skip(skip).limit(limit).lean(),
        UserSkillModel.countDocuments(filter),
      ]);
      res.json({
        data,
        pagination: buildPaginationMeta(page, limit, total),
      });
    } catch (err) {
      next(err);
    }
  });

  router.post("/me/skills", requireAuth, validateBody(createSkillSchema), async (req, res, next) => {
    try {
      const { skillId, level, provisional } = req.body as z.infer<typeof createSkillSchema>;
      const catalogSkill = await SkillModel.findOne({ id: skillId }).lean();
      if (!catalogSkill) {
        next(new AppError(404, "SKILL_NOT_FOUND", `Unknown skillId: ${skillId}`));
        return;
      }

      const existing = await UserSkillModel.findOne({
        userId: req.user!.id,
        skillId,
      }).lean();
      if (existing) {
        next(new AppError(409, "SKILL_ALREADY_ADDED", `Skill ${skillId} is already in your profile.`));
        return;
      }

      const doc = await UserSkillModel.create({
        userId: req.user!.id,
        skillId,
        level,
        provisional: provisional ?? false,
        source: "manual",
        confirmed: true,
        evidence: [
          {
            kind: "self_declared",
            factor: 0.4,
            section: null,
            snippet: null,
          },
        ],
      });

      await ProgressEventModel.create({
        userId: req.user!.id,
        type: "skill_added",
        skillId,
        before: null,
        after: { level: doc.level, provisional: doc.provisional },
      });

      res.status(201).json({ skill: doc });
    } catch (err) {
      next(err);
    }
  });

  router.patch(
    "/me/skills/:id",
    requireAuth,
    validateBody(patchSkillSchema),
    async (req, res, next) => {
      try {
        const paramId = typeof req.params.id === "string" ? req.params.id : "";
        if (!mongoose.Types.ObjectId.isValid(paramId)) {
          next(new AppError(404, "USER_SKILL_NOT_FOUND", "User skill not found."));
          return;
        }
        // Strictly scope lookup by BOTH _id and authenticated userId (ownership enforcement)
        const doc = await UserSkillModel.findOne({ _id: paramId, userId: req.user!.id });
        if (!doc) {
          next(new AppError(404, "USER_SKILL_NOT_FOUND", "User skill not found."));
          return;
        }

        const before = { level: doc.level, provisional: doc.provisional, confirmed: doc.confirmed };
        const patch = req.body as z.infer<typeof patchSkillSchema>;
        if (patch.level !== undefined) {
          doc.level = patch.level;
          doc.provisional = patch.provisional ?? false;
        } else if (patch.provisional !== undefined) {
          doc.provisional = patch.provisional;
        }
        if (patch.confirmed !== undefined) {
          doc.confirmed = patch.confirmed;
        }
        await doc.save();

        await ProgressEventModel.create({
          userId: req.user!.id,
          type: "skill_level_updated",
          skillId: doc.skillId,
          before,
          after: { level: doc.level, provisional: doc.provisional, confirmed: doc.confirmed },
        });

        res.json({ skill: doc });
      } catch (err) {
        next(err);
      }
    },
  );

  router.delete("/me/skills/:id", requireAuth, async (req, res, next) => {
    try {
      const paramId = typeof req.params.id === "string" ? req.params.id : "";
      if (!mongoose.Types.ObjectId.isValid(paramId)) {
        next(new AppError(404, "USER_SKILL_NOT_FOUND", "User skill not found."));
        return;
      }
      const deleted = await UserSkillModel.findOneAndDelete({
        _id: paramId,
        userId: req.user!.id,
      }).lean();
      if (!deleted) {
        next(new AppError(404, "USER_SKILL_NOT_FOUND", "User skill not found."));
        return;
      }

      await ProgressEventModel.create({
        userId: req.user!.id,
        type: "skill_deleted",
        skillId: deleted.skillId,
        before: { level: deleted.level, source: deleted.source },
        after: null,
      });

      res.status(204).send();
    } catch (err) {
      next(err);
    }
  });

  return router;
}
