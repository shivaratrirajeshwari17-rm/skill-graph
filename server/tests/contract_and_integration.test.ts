import { spawn, type ChildProcess } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { MongoMemoryServer } from "mongodb-memory-server";
import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";
import { loadEnv } from "../src/config/env.js";
import {
  analyzeRequestSchema,
  analyzeResponseSchema,
  analysisScoresSchema,
  extractedSkillCandidateSchema,
  gapItemResultSchema,
  parseExtractResponseSchema,
} from "../src/contracts/aiSchemas.js";
import { connectMongo, disconnectMongo } from "../src/db/connect.js";
import { AnalysisModel } from "../src/models/Analysis.js";
import { FeedbackModel } from "../src/models/Catalog.js";
import { ProfileModel } from "../src/models/Profile.js";
import { ProgressEventModel } from "../src/models/ProgressEvent.js";
import { RefreshTokenModel } from "../src/models/RefreshToken.js";
import { ResumeModel } from "../src/models/Resume.js";
import { UserModel } from "../src/models/User.js";
import { UserSkillModel } from "../src/models/UserSkill.js";
import { seedDatasets } from "../src/scripts/seed.js";

const REPO_ROOT = path.resolve(import.meta.dirname, "../..");
const DATA_DIR = path.join(REPO_ROOT, "data");
const OPENAPI_PATH = path.join(REPO_ROOT, "docs", "ai-openapi.json");
const SAMPLE_PDF_PATH = path.join(REPO_ROOT, "evaluation", "resumes", "test", "res-test-01.pdf");
const AI_SERVICE_DIR = path.join(REPO_ROOT, "ai-service");
const UVICORN_BIN =
  process.platform === "win32"
    ? path.join(AI_SERVICE_DIR, ".venv", "Scripts", "uvicorn.exe")
    : path.join(AI_SERVICE_DIR, ".venv", "bin", "uvicorn");

const AI_PORT = 8019;
const SERVICE_KEY = "integration-test-shared-service-key-1234";

interface OpenApiSpec {
  paths: Record<string, unknown>;
  components: {
    schemas: Record<string, { required?: string[]; properties?: Record<string, unknown> }>;
  };
}

async function waitForAiReady(url: string, timeoutMs = 45_000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(`${url}/ready`);
      if (res.ok) return;
    } catch {
      // retry until ready
    }
    await new Promise((r) => setTimeout(r, 400));
  }
  throw new Error(`FastAPI AI service did not become ready at ${url} within ${timeoutMs}ms`);
}

describe("Phase 6: OpenAPI contract sync & real PDF -> analysis integration", () => {
  it("Express Zod contracts match exported FastAPI docs/ai-openapi.json", () => {
    const spec = JSON.parse(fs.readFileSync(OPENAPI_PATH, "utf-8")) as OpenApiSpec;
    expect(spec.paths["/health"]).toBeTruthy();
    expect(spec.paths["/ready"]).toBeTruthy();
    expect(spec.paths["/parse-extract"]).toBeTruthy();
    expect(spec.paths["/analyze"]).toBeTruthy();

    const pairs: Array<[string, { shape: Record<string, unknown> }]> = [
      ["ParseExtractResponse", parseExtractResponseSchema],
      ["ExtractedSkillCandidate", extractedSkillCandidateSchema],
      ["AnalyzeRequest", analyzeRequestSchema],
      ["AnalyzeResponse", analyzeResponseSchema],
      ["AnalysisScores", analysisScoresSchema],
      ["GapItemResult", gapItemResultSchema],
    ];

    for (const [schemaName, zodObj] of pairs) {
      const oaSchema = spec.components.schemas[schemaName];
      expect(oaSchema, `OpenAPI schema ${schemaName} missing`).toBeTruthy();
      const oaProps = Object.keys(oaSchema.properties ?? {}).sort();
      const zodProps = Object.keys(zodObj.shape).sort();
      expect(zodProps, `Property mismatch in ${schemaName}`).toEqual(oaProps);
    }
  });

  const hasLocalVenv = fs.existsSync(UVICORN_BIN);

  describe.skipIf(!hasLocalVenv)("Real Express <-> FastAPI <-> MongoDB flow", () => {
    let mongod: MongoMemoryServer;
    let aiProc: ChildProcess;

    const app = createApp(
      loadEnv({
        NODE_ENV: "test",
        PORT: "4000",
        CORS_ORIGIN: "http://localhost:5173",
        LOG_LEVEL: "silent",
        AI_SERVICE_URL: `http://127.0.0.1:${AI_PORT}`,
        INTERNAL_SERVICE_KEY: SERVICE_KEY,
        JWT_ACCESS_SECRET: "test-access-secret-1234567890",
        JWT_REFRESH_SECRET: "test-refresh-secret-1234567890",
        DATASET_PATH: DATA_DIR,
      }),
    );

    beforeAll(async () => {
      mongod = await MongoMemoryServer.create();
      await connectMongo(mongod.getUri());
      await seedDatasets(DATA_DIR);

      aiProc = spawn(
        UVICORN_BIN,
        ["app.main:app", "--host", "127.0.0.1", "--port", String(AI_PORT)],
        {
          cwd: AI_SERVICE_DIR,
          env: {
            ...process.env,
            AI_ENV: "development",
            DATASET_PATH: DATA_DIR,
            INTERNAL_SERVICE_KEY: SERVICE_KEY,
          },
          stdio: "ignore",
        },
      );
      await waitForAiReady(`http://127.0.0.1:${AI_PORT}`);
    }, 90_000);

    afterAll(async () => {
      if (aiProc && !aiProc.killed) {
        aiProc.kill();
      }
      await disconnectMongo();
      await mongod.stop();
    });

    beforeEach(async () => {
      await Promise.all([
        UserModel.deleteMany({}),
        ProfileModel.deleteMany({}),
        ResumeModel.deleteMany({}),
        UserSkillModel.deleteMany({}),
        AnalysisModel.deleteMany({}),
        ProgressEventModel.deleteMany({}),
        RefreshTokenModel.deleteMany({}),
        FeedbackModel.deleteMany({}),
      ]);
    });

    it(
      "uploads real PDF -> extracts -> confirms (feedback hides snippets) -> analyzes -> enforces ownership",
      async () => {
        const userA = await request(app).post("/api/v1/auth/register").send({
          email: "flow@example.com",
          password: "StrongPassword123!",
          name: "Flow User",
        });
        const userB = await request(app).post("/api/v1/auth/register").send({
          email: "other@example.com",
          password: "StrongPassword123!",
          name: "Other User",
        });
        const tokenA = userA.body.accessToken as string;
        const tokenB = userB.body.accessToken as string;

        // Consent is required before processing
        const noConsent = await request(app)
          .post("/api/v1/resumes")
          .set("Authorization", `Bearer ${tokenA}`)
          .attach("file", SAMPLE_PDF_PATH);
        expect(noConsent.status).toBe(400);
        expect(noConsent.body.error.code).toBe("CONSENT_REQUIRED");

        // Upload real synthetic PDF (triggers real spaCy + all-MiniLM-L6-v2)
        const upload = await request(app)
          .post("/api/v1/resumes")
          .set("Authorization", `Bearer ${tokenA}`)
          .field("consent", "true")
          .attach("file", SAMPLE_PDF_PATH);
        expect(upload.status).toBe(201);
        const resumeId = upload.body.resume._id as string;
        const candidates = upload.body.resume.candidates as Array<{
          skillId: string;
          type: string;
        }>;
        expect(candidates.length).toBeGreaterThanOrEqual(5);
        expect(upload.body.resume.datasetVersion).toBe("1.0.0");

        // User B cannot read or delete User A's resume
        await request(app)
          .get(`/api/v1/resumes/${resumeId}`)
          .set("Authorization", `Bearer ${tokenB}`)
          .expect(404);
        await request(app)
          .delete(`/api/v1/resumes/${resumeId}`)
          .set("Authorization", `Bearer ${tokenB}`)
          .expect(404);

        // Confirm first 4 explicit skills (1 rated, 3 provisional) and reject 1 candidate
        const explicitCands = candidates.filter((c) => c.type === "explicit");
        const accepted = explicitCands.slice(0, 4);
        const rejected = explicitCands[4];
        const confirm = await request(app)
          .post(`/api/v1/resumes/${resumeId}/confirm`)
          .set("Authorization", `Bearer ${tokenA}`)
          .send({
            decisions: [
              { skillId: accepted[0].skillId, action: "accept", level: 3 },
              ...accepted.slice(1).map((c) => ({ skillId: c.skillId, action: "accept" })),
              { skillId: rejected.skillId, action: "reject" },
            ],
          });
        expect(confirm.status).toBe(200);
        expect(confirm.body.summary.acceptedCount).toBe(4);
        expect(confirm.body.summary.rejectedCount).toBe(1);

        // Check provisional default for unrated accepted skills
        const savedSkills = await UserSkillModel.find({ userId: userA.body.user.id }).lean();
        expect(savedSkills).toHaveLength(4);
        const rated = savedSkills.find((s) => s.skillId === accepted[0].skillId);
        expect(rated?.level).toBe(3);
        expect(rated?.provisional).toBe(false);
        const unrated = savedSkills.find((s) => s.skillId === accepted[1].skillId);
        expect(unrated?.level).toBe(1);
        expect(unrated?.provisional).toBe(true);

        // Check feedback omits raw evidence snippet (ADR-003)
        const fb = await FeedbackModel.findOne({
          userId: userA.body.user.id,
          action: "rejected",
        }).lean();
        expect(fb).toBeTruthy();
        expect((fb as Record<string, unknown>).evidenceSnippet).toBeUndefined();
        expect((fb as Record<string, unknown>).snippet).toBeUndefined();

        // Analyze using confirmed skills only
        const analysisRes = await request(app)
          .post("/api/v1/analyses")
          .set("Authorization", `Bearer ${tokenA}`)
          .send({ roleId: "backend-engineer" });
        expect(analysisRes.status).toBe(201);
        const analysis = analysisRes.body.analysis;
        const analysisId = analysis._id as string;
        expect(analysis.datasetVersion).toBe("1.0.0");
        expect(analysis.modelVersion).toBeTruthy();
        expect(analysis.scoringVersion).toBeTruthy();
        expect(analysis.inputsSnapshot.skills).toHaveLength(4);
        expect(analysis.scores.matchScore).toBeGreaterThan(0);

        // Ownership enforcement on analyses
        await request(app)
          .get(`/api/v1/analyses/${analysisId}`)
          .set("Authorization", `Bearer ${tokenB}`)
          .expect(404);

        const listA = await request(app)
          .get("/api/v1/analyses")
          .set("Authorization", `Bearer ${tokenA}`);
        expect(listA.status).toBe(200);
        expect(listA.body.data).toHaveLength(1);
      },
      90_000,
    );

    it("returns clear 503 AI_SERVICE_UNAVAILABLE when FastAPI is unreachable", async () => {
      const offlineApp = createApp(
        loadEnv({
          NODE_ENV: "test",
          PORT: "4001",
          CORS_ORIGIN: "http://localhost:5173",
          LOG_LEVEL: "silent",
          AI_SERVICE_URL: "http://127.0.0.1:19999",
          INTERNAL_SERVICE_KEY: SERVICE_KEY,
          JWT_ACCESS_SECRET: "test-access-secret-1234567890",
          JWT_REFRESH_SECRET: "test-refresh-secret-1234567890",
          DATASET_PATH: DATA_DIR,
        }),
      );
      const user = await request(offlineApp).post("/api/v1/auth/register").send({
        email: "offline@example.com",
        password: "StrongPassword123!",
        name: "Offline User",
      });
      const res = await request(offlineApp)
        .post("/api/v1/analyses")
        .set("Authorization", `Bearer ${user.body.accessToken}`)
        .send({ roleId: "backend-engineer" });
      expect(res.status).toBe(503);
      expect(res.body.error.code).toBe("AI_SERVICE_UNAVAILABLE");
    });
  });
});
