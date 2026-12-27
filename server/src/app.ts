import cookieParser from "cookie-parser";
import cors from "cors";
import express from "express";
import helmet from "helmet";
import { pino } from "pino";
import { pinoHttp } from "pino-http";
import type { Env } from "./config/env.js";
import { errorHandler, notFoundHandler } from "./middleware/errorHandler.js";
import { requestIdMiddleware } from "./middleware/requestId.js";
import { sanitizeNoSql } from "./middleware/sanitize.js";
import { createAnalysesRouter } from "./routes/analyses.js";
import { createAuthRouter } from "./routes/auth.js";
import { createCatalogRouter } from "./routes/catalog.js";
import { createHealthRouter } from "./routes/health.js";
import { createPhase8Router } from "./routes/phase8.js";
import { createProfileRouter } from "./routes/profile.js";
import { createResumesRouter } from "./routes/resumes.js";
import { createUserSkillsRouter } from "./routes/userSkills.js";
import { AiServiceClient } from "./services/aiClient.js";

export function createApp(env: Env): express.Express {
  const app = express();
  const logger = pino({
    level: env.LOG_LEVEL,
    redact: {
      paths: [
        "req.headers.authorization",
        "req.headers.cookie",
        "req.headers['x-internal-service-key']",
        "req.headers['x-csrf-token']",
      ],
      remove: true,
    },
  });

  app.disable("x-powered-by");
  app.set("trust proxy", 1);
  app.use(requestIdMiddleware);
  app.use(
    pinoHttp({
      logger,
      genReqId: (req) => req.requestId,
      customLogLevel: (_req, res, err) => {
        if (err || res.statusCode >= 500) return "error";
        if (res.statusCode >= 400) return "warn";
        return "info";
      },
      // Log minimal metadata only; never log request bodies, cookies, or PII
      serializers: {
        req: (req) => ({ method: req.method, url: req.url, id: req.id }),
        res: (res) => ({ statusCode: res.statusCode }),
      },
    }),
  );

  app.use(helmet());
  const allowedOrigins = env.CORS_ORIGIN.split(",")
    .map((origin) => origin.trim())
    .filter(Boolean);
  app.use(
    cors({
      origin: allowedOrigins,
      credentials: true,
    }),
  );
  app.use(cookieParser());
  app.use(express.json({ limit: "1mb" }));
  app.use(sanitizeNoSql);

  const healthRouter = createHealthRouter(env);
  app.use("/api/v1", healthRouter);
  app.use("/", healthRouter);

  const aiClient = new AiServiceClient(env);
  app.use("/api/v1/auth", createAuthRouter(env));
  app.use("/api/v1", createProfileRouter(env));
  app.use("/api/v1", createCatalogRouter());
  app.use("/api/v1", createUserSkillsRouter(env));
  app.use("/api/v1", createResumesRouter(env, aiClient));
  app.use("/api/v1", createAnalysesRouter(env, aiClient));
  app.use("/api/v1", createPhase8Router(env));

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
