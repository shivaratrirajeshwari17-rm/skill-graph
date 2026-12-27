import { Router } from "express";
import mongoose from "mongoose";
import type { Env } from "../config/env.js";

export function createHealthRouter(env: Env): Router {
  const router = Router();

  router.get("/health", (_req, res) => {
    res.json({
      status: "ok",
      service: "skillgraph-api",
      version: "0.1.0",
      environment: env.NODE_ENV,
    });
  });

  router.get("/ready", async (req, res) => {
    let aiReachable: boolean;
    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 2000);
      const response = await fetch(`${env.AI_SERVICE_URL}/health`, {
        signal: controller.signal,
        headers: {
          "X-Request-Id": req.requestId,
        },
      });
      clearTimeout(timeout);
      aiReachable = response.ok;
    } catch {
      aiReachable = false;
    }

    const dbReady = mongoose.connection.readyState === 1;
    const dbStatus = dbReady
      ? "connected"
      : env.MONGODB_URI
        ? "disconnected"
        : "not_configured";

    const status = aiReachable ? "ready" : "degraded";
    res.status(aiReachable ? 200 : 503).json({
      status,
      service: "skillgraph-api",
      checks: {
        aiService: aiReachable,
        database: dbStatus,
      },
    });
  });

  return router;
}
