import { Router } from "express";
import { AppError } from "../middleware/errorHandler.js";
import { buildPaginationMeta, parsePagination } from "../middleware/validate.js";
import { RoleModel, SkillModel } from "../models/Catalog.js";

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export function createCatalogRouter(): Router {
  const router = Router();

  router.get("/skills", async (req, res, next) => {
    try {
      const { page, limit, skip } = parsePagination(req.query);
      const filter: Record<string, unknown> = {};

      if (typeof req.query.category === "string" && req.query.category.trim()) {
        filter.category = req.query.category.trim();
      }
      if (typeof req.query.q === "string" && req.query.q.trim()) {
        const safe = escapeRegex(req.query.q.trim().slice(0, 64));
        const rx = new RegExp(safe, "i");
        filter.$or = [{ name: rx }, { id: rx }, { aliases: rx }];
      }

      const [data, total] = await Promise.all([
        SkillModel.find(filter).sort({ name: 1 }).skip(skip).limit(limit).lean(),
        SkillModel.countDocuments(filter),
      ]);

      res.json({
        data,
        pagination: buildPaginationMeta(page, limit, total),
      });
    } catch (err) {
      next(err);
    }
  });

  router.get("/roles", async (req, res, next) => {
    try {
      const { page, limit, skip } = parsePagination(req.query);
      const [data, total] = await Promise.all([
        RoleModel.find({}).sort({ title: 1 }).skip(skip).limit(limit).lean(),
        RoleModel.countDocuments({}),
      ]);

      res.json({
        data,
        pagination: buildPaginationMeta(page, limit, total),
      });
    } catch (err) {
      next(err);
    }
  });

  router.get("/roles/:id", async (req, res, next) => {
    try {
      const role = await RoleModel.findOne({ id: req.params.id }).lean();
      if (!role) {
        next(new AppError(404, "ROLE_NOT_FOUND", `Role not found: ${req.params.id}`));
        return;
      }
      res.json({ role });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
