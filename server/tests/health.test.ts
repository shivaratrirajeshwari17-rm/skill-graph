import request from "supertest";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createApp } from "../src/app.js";
import { loadEnv } from "../src/config/env.js";

const baseEnv = loadEnv({
  NODE_ENV: "test",
  PORT: "4000",
  CORS_ORIGIN: "http://localhost:5173",
  LOG_LEVEL: "silent",
  AI_SERVICE_URL: "http://127.0.0.1:8000",
});

describe("health and error envelope", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("GET /api/v1/health returns ok and echoes X-Request-Id", async () => {
    const app = createApp(baseEnv);
    const res = await request(app)
      .get("/api/v1/health")
      .set("X-Request-Id", "req-abc-123");

    expect(res.status).toBe(200);
    expect(res.headers["x-request-id"]).toBe("req-abc-123");
    expect(res.body).toMatchObject({
      status: "ok",
      service: "skillgraph-api",
    });
  });

  it("GET /api/v1/ready returns 200 when AI service is healthy", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(JSON.stringify({ status: "ok" }), { status: 200 }),
    );
    const app = createApp(baseEnv);
    const res = await request(app).get("/api/v1/ready");

    expect(res.status).toBe(200);
    expect(res.body.status).toBe("ready");
    expect(res.body.checks.aiService).toBe(true);
  });

  it("GET /api/v1/ready returns 503 when AI service is unreachable", async () => {
    vi.spyOn(globalThis, "fetch").mockRejectedValue(new Error("ECONNREFUSED"));
    const app = createApp(baseEnv);
    const res = await request(app).get("/api/v1/ready");

    expect(res.status).toBe(503);
    expect(res.body.status).toBe("degraded");
    expect(res.body.checks.aiService).toBe(false);
  });

  it("unknown route returns standard error envelope", async () => {
    const app = createApp(baseEnv);
    const res = await request(app).get("/api/v1/does-not-exist");

    expect(res.status).toBe(404);
    expect(res.body.error).toMatchObject({
      code: "NOT_FOUND",
      details: null,
    });
    expect(typeof res.body.error.requestId).toBe("string");
  });
});
