import path from "node:path";
import { MongoMemoryServer } from "mongodb-memory-server";
import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";
import { loadEnv } from "../src/config/env.js";
import { connectMongo, disconnectMongo } from "../src/db/connect.js";
import { ProgressEventModel } from "../src/models/ProgressEvent.js";
import { ProfileModel } from "../src/models/Profile.js";
import { RefreshTokenModel } from "../src/models/RefreshToken.js";
import { UserModel } from "../src/models/User.js";
import { UserSkillModel } from "../src/models/UserSkill.js";
import { RoleModel, SkillModel } from "../src/models/Catalog.js";
import { seedDatasets } from "../src/scripts/seed.js";

const DATA_DIR = path.resolve(import.meta.dirname, "../../data");

const testEnv = loadEnv({
  NODE_ENV: "test",
  PORT: "4000",
  CORS_ORIGIN: "http://localhost:5173",
  LOG_LEVEL: "silent",
  AI_SERVICE_URL: "http://127.0.0.1:8000",
  JWT_ACCESS_SECRET: "test-access-secret-1234567890",
  JWT_REFRESH_SECRET: "test-refresh-secret-1234567890",
  DATASET_PATH: DATA_DIR,
});

function extractCookieValue(setCookies: string[] | undefined, name: string): string | null {
  if (!setCookies) return null;
  for (const cookie of setCookies) {
    if (cookie.startsWith(`${name}=`)) {
      return cookie.split(";")[0].slice(name.length + 1);
    }
  }
  return null;
}

describe("Phase 5: schemas, seed, auth, CSRF, reuse detection, ownership", () => {
  let mongod: MongoMemoryServer;
  const app = createApp(testEnv);

  beforeAll(async () => {
    mongod = await MongoMemoryServer.create();
    await connectMongo(mongod.getUri());
  });

  afterAll(async () => {
    await disconnectMongo();
    await mongod.stop();
  });

  beforeEach(async () => {
    await Promise.all([
      UserModel.deleteMany({}),
      ProfileModel.deleteMany({}),
      UserSkillModel.deleteMany({}),
      ProgressEventModel.deleteMany({}),
      RefreshTokenModel.deleteMany({}),
    ]);
    await seedDatasets(DATA_DIR);
  });

  it("seedDatasets is idempotent and loads exact Phase 2 counts", async () => {
    const first = await seedDatasets(DATA_DIR);
    const second = await seedDatasets(DATA_DIR);
    expect(first).toEqual(second);
    expect(first.skills).toBe(156);
    expect(first.roles).toBe(10);
    expect(first.resources).toBe(58);
    expect(first.projects).toBe(15);
    expect(await SkillModel.countDocuments({})).toBe(156);
    expect(await RoleModel.countDocuments({})).toBe(10);
  });

  it("register -> login -> /auth/me never exposes passwordHash", async () => {
    const reg = await request(app).post("/api/v1/auth/register").send({
      email: "Alice@Example.com",
      password: "StrongPassword123!",
      name: "Alice Dev",
    });

    expect(reg.status).toBe(201);
    expect(reg.body.accessToken).toBeTruthy();
    expect(reg.body.user.email).toBe("alice@example.com");
    expect(reg.body.user.role).toBe("user");
    expect(reg.body.user.passwordHash).toBeUndefined();

    const setCookies = reg.headers["set-cookie"] as unknown as string[];
    expect(extractCookieValue(setCookies, "sg_refresh")).toBeTruthy();
    expect(extractCookieValue(setCookies, "sg_csrf")).toBeTruthy();

    // Privilege escalation attempt via register body is ignored
    const esc = await request(app).post("/api/v1/auth/register").send({
      email: "bob@example.com",
      password: "StrongPassword123!",
      name: "Bob",
      role: "admin",
    });
    expect(esc.status).toBe(201);
    expect(esc.body.user.role).toBe("user");

    const me = await request(app)
      .get("/api/v1/auth/me")
      .set("Authorization", `Bearer ${reg.body.accessToken}`);
    expect(me.status).toBe(200);
    expect(me.body.user.email).toBe("alice@example.com");

    const login = await request(app).post("/api/v1/auth/login").send({
      email: "alice@example.com",
      password: "StrongPassword123!",
    });
    expect(login.status).toBe(200);
    expect(login.body.accessToken).toBeTruthy();
  });

  it("enforces CSRF on /auth/refresh and detects refresh token reuse", async () => {
    const reg = await request(app).post("/api/v1/auth/register").send({
      email: "rotate@example.com",
      password: "StrongPassword123!",
      name: "Rotate User",
    });
    const cookies1 = reg.headers["set-cookie"] as unknown as string[];
    const refresh1 = extractCookieValue(cookies1, "sg_refresh")!;
    const csrf1 = extractCookieValue(cookies1, "sg_csrf")!;

    // Missing CSRF header -> 403
    const noCsrf = await request(app)
      .post("/api/v1/auth/refresh")
      .set("Cookie", [`sg_refresh=${refresh1}`, `sg_csrf=${csrf1}`]);
    expect(noCsrf.status).toBe(403);
    expect(noCsrf.body.error.code).toBe("CSRF_TOKEN_INVALID");

    // Valid rotation -> issues new refresh2 + csrf2
    const rot = await request(app)
      .post("/api/v1/auth/refresh")
      .set("Cookie", [`sg_refresh=${refresh1}`, `sg_csrf=${csrf1}`])
      .set("X-CSRF-Token", csrf1);
    expect(rot.status).toBe(200);
    expect(rot.body.accessToken).toBeTruthy();
    const cookies2 = rot.headers["set-cookie"] as unknown as string[];
    const refresh2 = extractCookieValue(cookies2, "sg_refresh")!;
    const csrf2 = extractCookieValue(cookies2, "sg_csrf")!;
    expect(refresh2).not.toBe(refresh1);

    // Replay OLD refresh1 -> reuse detected -> revokes entire family!
    const replay = await request(app)
      .post("/api/v1/auth/refresh")
      .set("Cookie", [`sg_refresh=${refresh1}`, `sg_csrf=${csrf1}`])
      .set("X-CSRF-Token", csrf1);
    expect(replay.status).toBe(401);
    expect(replay.body.error.code).toBe("REFRESH_TOKEN_REUSE");

    // Even the newer refresh2 from that same family is now revoked!
    const afterReuse = await request(app)
      .post("/api/v1/auth/refresh")
      .set("Cookie", [`sg_refresh=${refresh2}`, `sg_csrf=${csrf2}`])
      .set("X-CSRF-Token", csrf2);
    expect(afterReuse.status).toBe(401);
  });

  it("prevents cross-user access to /me/skills and logs progress events", async () => {
    const userA = await request(app).post("/api/v1/auth/register").send({
      email: "usera@example.com",
      password: "Password123!",
      name: "User A",
    });
    const userB = await request(app).post("/api/v1/auth/register").send({
      email: "userb@example.com",
      password: "Password123!",
      name: "User B",
    });
    const tokenA = userA.body.accessToken as string;
    const tokenB = userB.body.accessToken as string;

    const add = await request(app)
      .post("/api/v1/me/skills")
      .set("Authorization", `Bearer ${tokenA}`)
      .send({ skillId: "python", level: 2 });
    expect(add.status).toBe(201);
    const skillRecordId = add.body.skill._id as string;

    // User B cannot see, patch, or delete User A's skill record
    const listB = await request(app)
      .get("/api/v1/me/skills")
      .set("Authorization", `Bearer ${tokenB}`);
    expect(listB.status).toBe(200);
    expect(listB.body.data).toHaveLength(0);

    const patchB = await request(app)
      .patch(`/api/v1/me/skills/${skillRecordId}`)
      .set("Authorization", `Bearer ${tokenB}`)
      .send({ level: 4 });
    expect(patchB.status).toBe(404);

    const delB = await request(app)
      .delete(`/api/v1/me/skills/${skillRecordId}`)
      .set("Authorization", `Bearer ${tokenB}`);
    expect(delB.status).toBe(404);

    // User A can update their own skill
    const patchA = await request(app)
      .patch(`/api/v1/me/skills/${skillRecordId}`)
      .set("Authorization", `Bearer ${tokenA}`)
      .send({ level: 3 });
    expect(patchA.status).toBe(200);
    expect(patchA.body.skill.level).toBe(3);

    const events = await ProgressEventModel.find({ userId: userA.body.user.id })
      .sort({ createdAt: 1, _id: 1 })
      .lean();
    expect(events.map((e) => e.type)).toEqual(["skill_added", "skill_level_updated"]);
  });

  it("supports catalog search/pagination, NoSQL sanitization, export, and cascading delete", async () => {
    const reg = await request(app).post("/api/v1/auth/register").send({
      email: "export@example.com",
      password: "Password123!",
      name: "Export User",
    });
    const token = reg.body.accessToken as string;
    const userId = reg.body.user.id as string;

    // Catalog search & pagination
    const skills = await request(app).get("/api/v1/skills?q=python&page=1&limit=5");
    expect(skills.status).toBe(200);
    expect(skills.body.data.some((s: { id: string }) => s.id === "python")).toBe(true);
    expect(skills.body.pagination.page).toBe(1);
    expect(skills.body.pagination.limit).toBe(5);

    const role = await request(app).get("/api/v1/roles/backend-engineer");
    expect(role.status).toBe(200);
    expect(role.body.role.title).toBe("Backend Engineer");

    // NoSQL operator injection attempt on login fails cleanly
    const inject = await request(app)
      .post("/api/v1/auth/login")
      .send({ email: { $gt: "" }, password: { $ne: "" } });
    expect(inject.status).toBe(422);

    await request(app)
      .put("/api/v1/profile")
      .set("Authorization", `Bearer ${token}`)
      .send({
        interests: ["apis", "databases"],
        weeklyHours: 10,
        targetRoleId: "backend-engineer",
      })
      .expect(200);

    await request(app)
      .post("/api/v1/me/skills")
      .set("Authorization", `Bearer ${token}`)
      .send({ skillId: "sql", level: 2 })
      .expect(201);

    const exp = await request(app)
      .get("/api/v1/account/export")
      .set("Authorization", `Bearer ${token}`);
    expect(exp.status).toBe(200);
    expect(exp.body.user.passwordHash).toBeUndefined();
    expect(exp.body.profile.targetRoleId).toBe("backend-engineer");
    expect(exp.body.userSkills).toHaveLength(1);

    const del = await request(app)
      .delete("/api/v1/account")
      .set("Authorization", `Bearer ${token}`);
    expect(del.status).toBe(204);

    expect(await UserModel.countDocuments({ _id: userId })).toBe(0);
    expect(await ProfileModel.countDocuments({ userId })).toBe(0);
    expect(await UserSkillModel.countDocuments({ userId })).toBe(0);
    expect(await ProgressEventModel.countDocuments({ userId })).toBe(0);
    expect(await RefreshTokenModel.countDocuments({ userId })).toBe(0);
  });
});
