import { z } from "zod";

const envSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  PORT: z.coerce.number().int().min(1).max(65535).default(4000),
  CORS_ORIGIN: z.string().min(1).default("http://localhost:5173"),
  LOG_LEVEL: z
    .enum(["fatal", "error", "warn", "info", "debug", "trace", "silent"])
    .default("info"),
  MONGODB_URI: z.string().optional(),
  AI_SERVICE_URL: z.string().url().default("http://localhost:8000"),
  INTERNAL_SERVICE_KEY: z.string().default(""),
  DATASET_PATH: z.string().default("../data"),
  JWT_ACCESS_SECRET: z
    .string()
    .min(16)
    .default("dev-only-access-secret-change-in-production"),
  JWT_REFRESH_SECRET: z
    .string()
    .min(16)
    .default("dev-only-refresh-secret-change-in-production"),
  ACCESS_TOKEN_TTL_MIN: z.coerce.number().int().min(1).max(60).default(15),
  REFRESH_TOKEN_TTL_DAYS: z.coerce.number().int().min(1).max(30).default(7),
});

export type Env = z.infer<typeof envSchema>;

export function loadEnv(raw: NodeJS.ProcessEnv = process.env): Env {
  const parsed = envSchema.safeParse(raw);
  if (!parsed.success) {
    const details = parsed.error.issues
      .map((issue) => `${issue.path.join(".")}: ${issue.message}`)
      .join("; ");
    throw new Error(`Invalid environment configuration: ${details}`);
  }
  const env = parsed.data;
  if (env.NODE_ENV === "production") {
    if (
      env.JWT_ACCESS_SECRET.startsWith("dev-only-") ||
      env.JWT_REFRESH_SECRET.startsWith("dev-only-")
    ) {
      throw new Error("Production JWT secrets must be explicitly configured.");
    }
    if (!env.MONGODB_URI) {
      throw new Error("MONGODB_URI must be set in production.");
    }
    if (env.INTERNAL_SERVICE_KEY.length < 16) {
      throw new Error("INTERNAL_SERVICE_KEY must be at least 16 characters in production.");
    }
  }
  return env;
}
