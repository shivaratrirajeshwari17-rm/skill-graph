import mongoose from "mongoose";
import { Router } from "express";
import { z } from "zod";
import type { Env } from "../config/env.js";
import { createRequireAuth, requireRole } from "../middleware/auth.js";
import { AppError } from "../middleware/errorHandler.js";
import { buildPaginationMeta, parsePagination, validateBody } from "../middleware/validate.js";
import { AnalysisModel } from "../models/Analysis.js";
import {
  FeedbackModel,
  ProjectModel,
  ResourceModel,
  RoleModel,
  SkillModel,
} from "../models/Catalog.js";
import { ProfileModel } from "../models/Profile.js";
import { ProgressEventModel } from "../models/ProgressEvent.js";
import { RoadmapModel } from "../models/Roadmap.js";
import { UserModel } from "../models/User.js";
import { UserSkillModel } from "../models/UserSkill.js";
import { postToAi } from "../services/aiClient.js";

const createRoadmapSchema = z.object({
  analysisId: z.string().trim().min(1).optional(),
  roleId: z.string().trim().min(1).max(100).optional(),
});

const patchRoadmapItemSchema = z.object({
  completed: z.boolean().optional(),
  checkedChecklist: z.array(z.number().int().min(0).max(20)).optional(),
  repositoryUrl: z
    .string()
    .trim()
    .url()
    .refine((u) => u.startsWith("https://") || u.startsWith("http://"), {
      message: "Repository URL must use http or https.",
    })
    .nullable()
    .optional(),
});

const patchAdminResourceSchema = z.object({
  disabled: z.boolean(),
});

const patchAdminUserSchema = z.object({
  active: z.boolean(),
});

async function loadConfirmedSkillInputs(userId: string) {
  const docs = await UserSkillModel.find({ userId, confirmed: true }).sort({ skillId: 1 }).lean();
  return docs.map((sk) => {
    const maxFactor =
      sk.evidence.length > 0 ? Math.max(...sk.evidence.map((ev) => ev.factor)) : 0.4;
    return {
      skillId: sk.skillId,
      level: sk.level,
      evidenceFactor: maxFactor,
      provisional: sk.provisional,
      describedInProjectOrExperience: sk.evidence.some(
        (ev) => ev.kind === "resume_experience_or_project",
      ),
      completedPlatformProject: sk.evidence.some(
        (ev) => ev.kind === "completed_platform_project",
      ),
    };
  });
}

async function loadDisabledResourceIds(): Promise<string[]> {
  const disabled = await ResourceModel.find({ disabled: true }).select("id").lean();
  return disabled.map((r) => r.id);
}

interface StoredGapItem {
  id: string;
  skillId: string;
  category: string;
  requiredLevel: number;
  userLevel: number;
  gapClass: "strength" | "weak" | "missing";
  priority: number;
  evidenceFactor: number;
}

interface StoredRoadmapMilestone {
  week: number;
  totalEstimatedHours: number;
  items: Array<Record<string, unknown> & {
    itemId: string;
    skillId: string;
    estimatedHours: number;
    completed?: boolean;
    checkedChecklist?: number[];
    repositoryUrl?: string | null;
  }>;
}

export function createPhase8Router(env: Env): Router {
  const router = Router();
  const requireAuth = createRequireAuth(env);
  const requireAdmin = requireRole("admin");

  // ---------- Career Recommendations ----------
  router.get("/recommendations/careers", requireAuth, async (req, res, next) => {
    try {
      const [profile, skills] = await Promise.all([
        ProfileModel.findOne({ userId: req.user!.id }).lean(),
        loadConfirmedSkillInputs(req.user!.id),
      ]);

      // Strictly whitelist non-PII profile fields (never name, email, gender, age, photo, address)
      const payload = {
        skills,
        education: (profile?.education ?? []).map((e) => ({
          degree: e.degree,
          field: e.field,
        })),
        experience: (profile?.experience ?? []).map((e) => ({
          title: e.title,
          domain: e.domain ?? "",
          summary: e.summary ?? "",
        })),
        interests: profile?.interests ?? [],
      };

      const result = await postToAi(
        env.AI_SERVICE_URL,
        env.INTERNAL_SERVICE_KEY,
        "/recommend/careers",
        payload,
        req.requestId,
      );
      res.json(result);
    } catch (err) {
      next(err);
    }
  });

  // ---------- Resources & Projects Recommendations ----------
  router.get("/analyses/:id/resources", requireAuth, async (req, res, next) => {
    try {
      const id = typeof req.params.id === "string" ? req.params.id : "";
      if (!mongoose.Types.ObjectId.isValid(id)) {
        next(new AppError(404, "ANALYSIS_NOT_FOUND", "Analysis not found."));
        return;
      }
      const [analysis, profile, disabledResourceIds] = await Promise.all([
        AnalysisModel.findOne({ _id: id, userId: req.user!.id }).lean(),
        ProfileModel.findOne({ userId: req.user!.id }).lean(),
        loadDisabledResourceIds(),
      ]);
      if (!analysis) {
        next(new AppError(404, "ANALYSIS_NOT_FOUND", "Analysis not found."));
        return;
      }

      const gapItems = (analysis.items as StoredGapItem[]).filter(
        (item) => item.gapClass !== "strength",
      );
      const result = await postToAi(
        env.AI_SERVICE_URL,
        env.INTERNAL_SERVICE_KEY,
        "/recommend/resources",
        {
          skills: gapItems.map((g) => ({
            skillId: g.skillId,
            currentLevel: g.userLevel,
            targetLevel: g.requiredLevel,
          })),
          costPreference: profile?.preferences?.cost ?? "free",
          formatPreferences: profile?.preferences?.formats ?? [],
          disabledResourceIds,
        },
        req.requestId,
      );
      res.json(result);
    } catch (err) {
      next(err);
    }
  });

  router.get("/analyses/:id/projects", requireAuth, async (req, res, next) => {
    try {
      const id = typeof req.params.id === "string" ? req.params.id : "";
      if (!mongoose.Types.ObjectId.isValid(id)) {
        next(new AppError(404, "ANALYSIS_NOT_FOUND", "Analysis not found."));
        return;
      }
      const [analysis, confirmedSkills] = await Promise.all([
        AnalysisModel.findOne({ _id: id, userId: req.user!.id }).lean(),
        loadConfirmedSkillInputs(req.user!.id),
      ]);
      if (!analysis) {
        next(new AppError(404, "ANALYSIS_NOT_FOUND", "Analysis not found."));
        return;
      }

      const gaps = (analysis.items as StoredGapItem[])
        .filter((item) => item.gapClass !== "strength" && item.priority > 0)
        .map((item) => ({ skillId: item.skillId, priority: item.priority }));

      const result = await postToAi(
        env.AI_SERVICE_URL,
        env.INTERNAL_SERVICE_KEY,
        "/recommend/projects",
        { gaps, confirmedSkills },
        req.requestId,
      );
      res.json(result);
    } catch (err) {
      next(err);
    }
  });

  // ---------- Learning Roadmap ----------
  router.post(
    "/roadmaps",
    requireAuth,
    validateBody(createRoadmapSchema),
    async (req, res, next) => {
      try {
        const body = req.body as z.infer<typeof createRoadmapSchema>;
        let analysis = null;
        if (body.analysisId) {
          if (!mongoose.Types.ObjectId.isValid(body.analysisId)) {
            next(new AppError(404, "ANALYSIS_NOT_FOUND", "Analysis not found."));
            return;
          }
          analysis = await AnalysisModel.findOne({
            _id: body.analysisId,
            userId: req.user!.id,
          }).lean();
        } else {
          const filter: Record<string, unknown> = { userId: req.user!.id };
          if (body.roleId) filter.roleId = body.roleId;
          analysis = await AnalysisModel.findOne(filter).sort({ createdAt: -1 }).lean();
        }
        if (!analysis) {
          next(
            new AppError(
              400,
              "ANALYSIS_REQUIRED",
              "Please run a gap analysis first before generating a learning roadmap.",
            ),
          );
          return;
        }

        const [profile, skills, disabledResourceIds, existingActive] = await Promise.all([
          ProfileModel.findOne({ userId: req.user!.id }).lean(),
          loadConfirmedSkillInputs(req.user!.id),
          loadDisabledResourceIds(),
          RoadmapModel.findOne({ userId: req.user!.id, status: "active" }),
        ]);

        // Preserve completed skills across regeneration and archive history (Section 9)
        const completedSkillIds = new Set<string>();
        const prevHistory: unknown[] = existingActive ? [...existingActive.history] : [];
        if (existingActive) {
          for (const ms of existingActive.milestones as StoredRoadmapMilestone[]) {
            for (const item of ms.items ?? []) {
              if (item.completed) {
                completedSkillIds.add(item.skillId);
              }
            }
          }
          prevHistory.push({
            archivedAt: new Date().toISOString(),
            analysisId: existingActive.analysisId.toString(),
            roleId: existingActive.roleId,
            completedSkillIds: Array.from(completedSkillIds),
            milestones: existingActive.milestones,
          });
          existingActive.status = "archived";
          await existingActive.save();
        }

        const aiRoadmap = await postToAi<{
          roleId: string;
          weeklyHours: number;
          milestones: StoredRoadmapMilestone[];
          totalWeeks: number;
          totalEstimatedHours: number;
          preservedCompletedCount: number;
          disclaimer: string;
          datasetVersion: string;
          modelVersion: string;
          scoringVersion: string;
        }>(
          env.AI_SERVICE_URL,
          env.INTERNAL_SERVICE_KEY,
          "/roadmap",
          {
            roleId: analysis.roleId,
            skills,
            weeklyHours: profile?.weeklyHours ?? 8,
            costPreference: profile?.preferences?.cost ?? "free",
            formatPreferences: profile?.preferences?.formats ?? [],
            completedSkillIds: Array.from(completedSkillIds),
            disabledResourceIds,
          },
          req.requestId,
        );

        const milestonesWithState = aiRoadmap.milestones.map((ms) => ({
          ...ms,
          items: ms.items.map((item) => ({
            ...item,
            completed: false,
            checkedChecklist: [],
            repositoryUrl: null,
          })),
        }));

        const roadmap = await RoadmapModel.create({
          userId: req.user!.id,
          analysisId: analysis._id,
          roleId: aiRoadmap.roleId,
          weeklyHours: aiRoadmap.weeklyHours,
          milestones: milestonesWithState,
          history: prevHistory,
          status: "active",
        });

        await ProgressEventModel.create({
          userId: req.user!.id,
          type: "roadmap_created",
          skillId: null,
          before: null,
          after: {
            roadmapId: roadmap._id.toString(),
            roleId: roadmap.roleId,
            totalWeeks: aiRoadmap.totalWeeks,
            preservedCompletedCount: aiRoadmap.preservedCompletedCount,
          },
        });

        res.status(201).json({
          roadmap,
          meta: {
            roleTitle: analysis.roleTitle,
            totalEstimatedHours: aiRoadmap.totalEstimatedHours,
            totalWeeks: aiRoadmap.totalWeeks,
            preservedCompletedCount: aiRoadmap.preservedCompletedCount,
            disclaimer: aiRoadmap.disclaimer,
            datasetVersion: aiRoadmap.datasetVersion,
            modelVersion: aiRoadmap.modelVersion,
            scoringVersion: aiRoadmap.scoringVersion,
          },
        });
      } catch (err) {
        next(err);
      }
    },
  );

  router.get("/roadmaps/active", requireAuth, async (req, res, next) => {
    try {
      const roadmap = await RoadmapModel.findOne({
        userId: req.user!.id,
        status: "active",
      })
        .sort({ createdAt: -1 })
        .lean();
      res.json({ roadmap: roadmap ?? null });
    } catch (err) {
      next(err);
    }
  });

  router.patch(
    "/roadmaps/:id/items/:itemId",
    requireAuth,
    validateBody(patchRoadmapItemSchema),
    async (req, res, next) => {
      try {
        const id = typeof req.params.id === "string" ? req.params.id : "";
        const itemId = typeof req.params.itemId === "string" ? req.params.itemId : "";
        if (!mongoose.Types.ObjectId.isValid(id)) {
          next(new AppError(404, "ROADMAP_NOT_FOUND", "Roadmap not found."));
          return;
        }
        const roadmap = await RoadmapModel.findOne({ _id: id, userId: req.user!.id });
        if (!roadmap) {
          next(new AppError(404, "ROADMAP_NOT_FOUND", "Roadmap not found."));
          return;
        }

        const patch = req.body as z.infer<typeof patchRoadmapItemSchema>;
        let foundItem: StoredRoadmapMilestone["items"][number] | null = null;
        for (const ms of roadmap.milestones as StoredRoadmapMilestone[]) {
          for (const item of ms.items ?? []) {
            if (item.itemId === itemId) {
              foundItem = item;
              break;
            }
          }
          if (foundItem) break;
        }
        if (!foundItem) {
          next(new AppError(404, "ROADMAP_ITEM_NOT_FOUND", `Roadmap item not found: ${itemId}`));
          return;
        }

        const before = {
          completed: Boolean(foundItem.completed),
          checkedChecklist: foundItem.checkedChecklist ?? [],
          repositoryUrl: foundItem.repositoryUrl ?? null,
        };
        if (patch.completed !== undefined) foundItem.completed = patch.completed;
        if (patch.checkedChecklist !== undefined) foundItem.checkedChecklist = patch.checkedChecklist;
        if (patch.repositoryUrl !== undefined) foundItem.repositoryUrl = patch.repositoryUrl;

        roadmap.markModified("milestones");
        await roadmap.save();

        await ProgressEventModel.create({
          userId: req.user!.id,
          type: patch.repositoryUrl ? "project_repo_attached" : "roadmap_item_updated",
          skillId: foundItem.skillId,
          before,
          after: {
            itemId,
            completed: Boolean(foundItem.completed),
            checkedChecklist: foundItem.checkedChecklist ?? [],
            repositoryUrl: foundItem.repositoryUrl ?? null,
          },
        });

        // Section 11: finishing a course/item never auto-raises skill level; prompt user to reassess
        const reassessPrompt = Boolean(patch.completed === true && !before.completed);
        res.json({
          roadmap,
          reassessPrompt,
          reassessMessage: reassessPrompt
            ? `Completed ${foundItem.skillId}. Completing a task does not raise your skill level automatically — please reassess your level in My Skills.`
            : null,
        });
      } catch (err) {
        next(err);
      }
    },
  );

  // ---------- Progress & Analytics ----------
  router.get("/progress/summary", requireAuth, async (req, res, next) => {
    try {
      const [analyses, roadmap, userSkills] = await Promise.all([
        AnalysisModel.find({ userId: req.user!.id }).sort({ createdAt: 1 }).lean(),
        RoadmapModel.findOne({ userId: req.user!.id, status: "active" }).lean(),
        UserSkillModel.find({ userId: req.user!.id, confirmed: true }).lean(),
      ]);

      const scoreTimeline = analyses.map((a, idx) => {
        const prev = idx > 0 ? analyses[idx - 1] : null;
        const versionChanged = Boolean(
          prev &&
            (prev.datasetVersion !== a.datasetVersion ||
              prev.scoringVersion !== a.scoringVersion),
        );
        return {
          analysisId: a._id.toString(),
          date: a.createdAt,
          roleId: a.roleId,
          roleTitle: a.roleTitle,
          matchScore: a.scores?.matchScore ?? 0,
          evidenceScore: a.scores?.evidenceScore ?? 0,
          band: a.band,
          datasetVersion: a.datasetVersion,
          scoringVersion: a.scoringVersion,
          versionChanged,
        };
      });

      const latest = analyses.length > 0 ? analyses[analyses.length - 1] : null;
      const categoryMap = new Map<string, { reqSum: number; curSum: number; count: number }>();
      const gapCounts = latest
        ? latest.countsByClass ?? { strength: 0, weak: 0, missing: 0 }
        : { strength: 0, weak: 0, missing: 0 };

      if (latest) {
        for (const item of latest.items as StoredGapItem[]) {
          const entry = categoryMap.get(item.category) ?? { reqSum: 0, curSum: 0, count: 0 };
          entry.reqSum += item.requiredLevel;
          entry.curSum += item.userLevel;
          entry.count += 1;
          categoryMap.set(item.category, entry);
        }
      }

      const categoryRadar = Array.from(categoryMap.entries()).map(([category, v]) => ({
        category,
        requiredAvg: Number((v.reqSum / v.count).toFixed(2)),
        currentAvg: Number((v.curSum / v.count).toFixed(2)),
      }));

      // Evidence factor distribution across confirmed skills
      const evidenceBuckets = new Map<string, number>([
        ["0.4 (Self-declared)", 0],
        ["0.5 (Skills/Cert)", 0],
        ["0.8 (Exp/Project)", 0],
        ["0.9 (Platform Project)", 0],
      ]);
      for (const sk of userSkills) {
        const maxE = sk.evidence.length > 0 ? Math.max(...sk.evidence.map((e) => e.factor)) : 0.4;
        if (maxE >= 0.9) {
          evidenceBuckets.set("0.9 (Platform Project)", (evidenceBuckets.get("0.9 (Platform Project)") ?? 0) + 1);
        } else if (maxE >= 0.8) {
          evidenceBuckets.set("0.8 (Exp/Project)", (evidenceBuckets.get("0.8 (Exp/Project)") ?? 0) + 1);
        } else if (maxE >= 0.5) {
          evidenceBuckets.set("0.5 (Skills/Cert)", (evidenceBuckets.get("0.5 (Skills/Cert)") ?? 0) + 1);
        } else {
          evidenceBuckets.set("0.4 (Self-declared)", (evidenceBuckets.get("0.4 (Self-declared)") ?? 0) + 1);
        }
      }

      // Separate roadmap hours & completion from skill levels (Section 11)
      let totalItems = 0;
      let completedItems = 0;
      let totalPlannedHours = 0;
      let completedHours = 0;
      if (roadmap) {
        for (const ms of roadmap.milestones as StoredRoadmapMilestone[]) {
          for (const item of ms.items ?? []) {
            totalItems += 1;
            totalPlannedHours += Number(item.estimatedHours ?? 0);
            if (item.completed) {
              completedItems += 1;
              completedHours += Number(item.estimatedHours ?? 0);
            }
          }
        }
      }

      res.json({
        scoreTimeline,
        categoryRadar,
        gapCounts,
        evidenceDistribution: Array.from(evidenceBuckets.entries()).map(([label, count]) => ({
          label,
          count,
        })),
        roadmapProgress: {
          hasActiveRoadmap: Boolean(roadmap),
          totalItems,
          completedItems,
          completionPct: totalItems > 0 ? Math.round((completedItems / totalItems) * 100) : 0,
          totalEstimatedHours: Number(totalPlannedHours.toFixed(1)),
          completedEstimatedHours: Number(completedHours.toFixed(1)),
          note: "Hours and completion are tracked separately from skill proficiency levels.",
        },
        confirmedSkillCount: userSkills.length,
        provisionalSkillCount: userSkills.filter((s) => s.provisional).length,
      });
    } catch (err) {
      next(err);
    }
  });

  router.get("/progress/history", requireAuth, async (req, res, next) => {
    try {
      const { page, limit, skip } = parsePagination(req.query);
      const filter = { userId: req.user!.id };
      const [data, total] = await Promise.all([
        ProgressEventModel.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit).lean(),
        ProgressEventModel.countDocuments(filter),
      ]);
      res.json({ data, pagination: buildPaginationMeta(page, limit, total) });
    } catch (err) {
      next(err);
    }
  });

  // ---------- Admin (NO access to resume content or raw snippets!) ----------
  router.get("/admin/dataset", requireAuth, requireAdmin, async (_req, res, next) => {
    try {
      const [skillsCount, rolesCount, resourcesCount, disabledResourcesCount, projectsCount, usersCount, firstSkill, resources] =
        await Promise.all([
          SkillModel.countDocuments({}),
          RoleModel.countDocuments({}),
          ResourceModel.countDocuments({}),
          ResourceModel.countDocuments({ disabled: true }),
          ProjectModel.countDocuments({}),
          UserModel.countDocuments({}),
          SkillModel.findOne({}).select("datasetVersion").lean(),
          ResourceModel.find({})
            .select("id title provider url type cost disabled lastVerified")
            .sort({ id: 1 })
            .lean(),
        ]);

      res.json({
        datasetVersion: firstSkill?.datasetVersion ?? "unknown",
        counts: {
          skills: skillsCount,
          roles: rolesCount,
          resources: resourcesCount,
          disabledResources: disabledResourcesCount,
          projects: projectsCount,
          users: usersCount,
        },
        resources,
        users: await UserModel.find({})
          .select("_id name email role active createdAt")
          .sort({ createdAt: -1 })
          .limit(100)
          .lean(),
      });
    } catch (err) {
      next(err);
    }
  });

  router.get("/admin/feedback", requireAuth, requireAdmin, async (req, res, next) => {
    try {
      const { page, limit, skip } = parsePagination(req.query);
      // Intentionally exclude userId/PII and any resume content/snippets
      const [data, total] = await Promise.all([
        FeedbackModel.find({})
          .select("skillId type action section rule createdAt")
          .sort({ createdAt: -1 })
          .skip(skip)
          .limit(limit)
          .lean(),
        FeedbackModel.countDocuments({}),
      ]);
      res.json({ data, pagination: buildPaginationMeta(page, limit, total) });
    } catch (err) {
      next(err);
    }
  });

  router.patch(
    "/admin/resources/:id",
    requireAuth,
    requireAdmin,
    validateBody(patchAdminResourceSchema),
    async (req, res, next) => {
      try {
        const resId = typeof req.params.id === "string" ? req.params.id : "";
        const { disabled } = req.body as z.infer<typeof patchAdminResourceSchema>;
        const updated = await ResourceModel.findOneAndUpdate(
          { id: resId },
          { $set: { disabled } },
          { returnDocument: "after" },
        ).lean();
        if (!updated) {
          next(new AppError(404, "RESOURCE_NOT_FOUND", `Resource not found: ${resId}`));
          return;
        }
        res.json({ resource: updated });
      } catch (err) {
        next(err);
      }
    },
  );

  router.patch(
    "/admin/users/:id",
    requireAuth,
    requireAdmin,
    validateBody(patchAdminUserSchema),
    async (req, res, next) => {
      try {
        const userId = typeof req.params.id === "string" ? req.params.id : "";
        if (!mongoose.Types.ObjectId.isValid(userId)) {
          next(new AppError(404, "USER_NOT_FOUND", "User not found."));
          return;
        }
        const { active } = req.body as z.infer<typeof patchAdminUserSchema>;
        const updated = await UserModel.findByIdAndUpdate(
          userId,
          { $set: { active } },
          { returnDocument: "after" },
        )
          .select("_id name email role active")
          .lean();
        if (!updated) {
          next(new AppError(404, "USER_NOT_FOUND", "User not found."));
          return;
        }
        res.json({ user: updated });
      } catch (err) {
        next(err);
      }
    },
  );

  return router;
}
