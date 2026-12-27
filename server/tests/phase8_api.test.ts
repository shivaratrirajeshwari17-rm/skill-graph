import path from "node:path";
import { MongoMemoryServer } from "mongodb-memory-server";
import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createApp } from "../src/app.js";
import { loadEnv } from "../src/config/env.js";
import { connectMongo, disconnectMongo } from "../src/db/connect.js";
import { AnalysisModel } from "../src/models/Analysis.js";
import { FeedbackModel, ResourceModel } from "../src/models/Catalog.js";
import { ProfileModel } from "../src/models/Profile.js";
import { ProgressEventModel } from "../src/models/ProgressEvent.js";
import { RefreshTokenModel } from "../src/models/RefreshToken.js";
import { RoadmapModel } from "../src/models/Roadmap.js";
import { UserModel } from "../src/models/User.js";
import { UserSkillModel } from "../src/models/UserSkill.js";
import { seedDatasets } from "../src/scripts/seed.js";

const DATA_DIR = path.resolve(import.meta.dirname, "../../data");

const testEnv = loadEnv({
  NODE_ENV: "test",
  PORT: "4000",
  CORS_ORIGIN: "http://localhost:5173",
  LOG_LEVEL: "silent",
  AI_SERVICE_URL: "http://127.0.0.1:8000",
  INTERNAL_SERVICE_KEY: "test-key",
  JWT_ACCESS_SECRET: "test-access-secret-1234567890",
  JWT_REFRESH_SECRET: "test-refresh-secret-1234567890",
  DATASET_PATH: DATA_DIR,
});

describe("Phase 8: roadmap, progress version flag, and admin RBAC", () => {
  let mongod: MongoMemoryServer;
  const app = createApp(testEnv);

  beforeAll(async () => {
    mongod = await MongoMemoryServer.create();
    await connectMongo(mongod.getUri());
    await seedDatasets(DATA_DIR);
  });

  afterAll(async () => {
    await disconnectMongo();
    await mongod.stop();
  });

  beforeEach(async () => {
    vi.restoreAllMocks();
    await Promise.all([
      UserModel.deleteMany({}),
      ProfileModel.deleteMany({}),
      UserSkillModel.deleteMany({}),
      AnalysisModel.deleteMany({}),
      RoadmapModel.deleteMany({}),
      ProgressEventModel.deleteMany({}),
      RefreshTokenModel.deleteMany({}),
      FeedbackModel.deleteMany({}),
      ResourceModel.updateMany({}, { $set: { disabled: false } }),
    ]);
  });

  it("enforces admin RBAC and hides resume snippets from /admin/feedback", async () => {
    const regUser = await request(app).post("/api/v1/auth/register").send({
      email: "normie@example.com",
      password: "Password123!",
      name: "Normal User",
    });
    const userToken = regUser.body.accessToken as string;

    // Regular user cannot call any /admin route
    await request(app)
      .get("/api/v1/admin/dataset")
      .set("Authorization", `Bearer ${userToken}`)
      .expect(403);
    await request(app)
      .get("/api/v1/admin/feedback")
      .set("Authorization", `Bearer ${userToken}`)
      .expect(403);

    // Promote separate admin directly in DB (never via public register)
    const regAdmin = await request(app).post("/api/v1/auth/register").send({
      email: "admin@example.com",
      password: "Password123!",
      name: "Admin User",
    });
    await UserModel.updateOne({ _id: regAdmin.body.user.id }, { $set: { role: "admin" } });
    const adminLogin = await request(app).post("/api/v1/auth/login").send({
      email: "admin@example.com",
      password: "Password123!",
    });
    const adminToken = adminLogin.body.accessToken as string;

    await FeedbackModel.create({
      userId: regUser.body.user.id,
      skillId: "docker",
      type: "suggested",
      action: "rejected",
      section: "projects",
      rule: "semantic_similarity",
    });

    const dsRes = await request(app)
      .get("/api/v1/admin/dataset")
      .set("Authorization", `Bearer ${adminToken}`)
      .expect(200);
    expect(dsRes.body.counts.skills).toBe(156);

    const fbRes = await request(app)
      .get("/api/v1/admin/feedback")
      .set("Authorization", `Bearer ${adminToken}`)
      .expect(200);
    expect(fbRes.body.data).toHaveLength(1);
    expect(fbRes.body.data[0].userId).toBeUndefined();
    expect(fbRes.body.data[0].evidenceSnippet).toBeUndefined();

    // Disable resource & deactivate user
    await request(app)
      .patch("/api/v1/admin/resources/res-python-tutorial")
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ disabled: true })
      .expect(200);
    const r = await ResourceModel.findOne({ id: "res-python-tutorial" }).lean();
    expect(r?.disabled).toBe(true);

    await request(app)
      .patch(`/api/v1/admin/users/${regUser.body.user.id}`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ active: false })
      .expect(200);
    await request(app)
      .get("/api/v1/auth/me")
      .set("Authorization", `Bearer ${userToken}`)
      .expect(401);
  });

  it("roadmap item completion returns reassessPrompt without auto-raising level and flags versionChanged", async () => {
    const reg = await request(app).post("/api/v1/auth/register").send({
      email: "prog@example.com",
      password: "Password123!",
      name: "Progress User",
    });
    const token = reg.body.accessToken as string;
    const userId = reg.body.user.id as string;

    await UserSkillModel.create({
      userId,
      skillId: "python",
      level: 1,
      provisional: false,
      source: "manual",
      confirmed: true,
      evidence: [{ kind: "self_declared", factor: 0.4 }],
    });

    // Two analyses with different datasetVersion -> versionChanged must be true
    await AnalysisModel.create({
      userId,
      roleId: "backend-engineer",
      roleTitle: "Backend Engineer",
      scores: {
        matchScore: 40,
        evidenceScore: 0.4,
        totalWeight: 10,
        weightedCoverage: 4,
        weightedEvidence: 1.6,
      },
      band: "Developing",
      bandReason: "test",
      disclaimer: "test",
      items: [
        {
          id: "python",
          skillId: "python",
          category: "language",
          requiredLevel: 3,
          userLevel: 1,
          gapClass: "weak",
          priority: 2,
          evidenceFactor: 0.4,
        },
      ],
      priorityOrder: ["python"],
      countsByClass: { strength: 0, weak: 1, missing: 0 },
      coreProjectCount: 0,
      inputsSnapshot: { skills: [] },
      datasetVersion: "0.1.0",
      modelVersion: "m1",
      scoringVersion: "1.0.0",
    });

    const a2 = await AnalysisModel.create({
      userId,
      roleId: "backend-engineer",
      roleTitle: "Backend Engineer",
      scores: {
        matchScore: 45,
        evidenceScore: 0.4,
        totalWeight: 10,
        weightedCoverage: 4.5,
        weightedEvidence: 1.8,
      },
      band: "Developing",
      bandReason: "test",
      disclaimer: "test",
      items: [
        {
          id: "python",
          skillId: "python",
          category: "language",
          requiredLevel: 3,
          userLevel: 1,
          gapClass: "weak",
          priority: 2,
          evidenceFactor: 0.4,
        },
      ],
      priorityOrder: ["python"],
      countsByClass: { strength: 0, weak: 1, missing: 0 },
      coreProjectCount: 0,
      inputsSnapshot: { skills: [] },
      datasetVersion: "0.2.0",
      modelVersion: "m1",
      scoringVersion: "1.0.0",
    });

    const rm = await RoadmapModel.create({
      userId,
      analysisId: a2._id,
      roleId: "backend-engineer",
      weeklyHours: 8,
      status: "active",
      milestones: [
        {
          week: 1,
          totalEstimatedHours: 6,
          items: [
            {
              itemId: "python-part-1",
              skillId: "python",
              estimatedHours: 6,
              completed: false,
              checkedChecklist: [],
              repositoryUrl: null,
            },
          ],
        },
      ],
    });

    const patchRes = await request(app)
      .patch(`/api/v1/roadmaps/${rm._id}/items/python-part-1`)
      .set("Authorization", `Bearer ${token}`)
      .send({
        completed: true,
        checkedChecklist: [0, 1],
        repositoryUrl: "https://github.com/example/python-lab",
      })
      .expect(200);
    expect(patchRes.body.reassessPrompt).toBe(true);

    // Skill level MUST remain 1 (never auto-raised!)
    const skillAfter = await UserSkillModel.findOne({ userId, skillId: "python" }).lean();
    expect(skillAfter?.level).toBe(1);

    const summary = await request(app)
      .get("/api/v1/progress/summary")
      .set("Authorization", `Bearer ${token}`)
      .expect(200);
    expect(summary.body.scoreTimeline[0].versionChanged).toBe(false);
    expect(summary.body.scoreTimeline[1].versionChanged).toBe(true);
    expect(summary.body.roadmapProgress.completionPct).toBe(100);
  });
});
