import "dotenv/config";
import path from "node:path";
import { loadEnv } from "../config/env.js";
import { connectMongo, disconnectMongo } from "../db/connect.js";
import { ProfileModel } from "../models/Profile.js";
import { ProgressEventModel } from "../models/ProgressEvent.js";
import { UserModel } from "../models/User.js";
import { UserSkillModel } from "../models/UserSkill.js";
import { hashPassword } from "../services/authTokens.js";
import { seedDatasets } from "./seed.js";

/**
 * Idempotent demo account seed using synthetic skills (no real PII, no hardcoded password).
 * Provide DEMO_USER_EMAIL and DEMO_USER_PASSWORD in environment before running.
 */
async function main(): Promise<void> {
  const email = process.env.DEMO_USER_EMAIL?.trim().toLowerCase();
  const password = process.env.DEMO_USER_PASSWORD;
  if (!email || !password || password.length < 8) {
    throw new Error(
      "Set DEMO_USER_EMAIL and DEMO_USER_PASSWORD (min 8 chars) in the environment before seeding demo account.",
    );
  }

  const env = loadEnv();
  if (!env.MONGODB_URI) {
    throw new Error("MONGODB_URI must be set.");
  }

  await connectMongo(env.MONGODB_URI);
  try {
    const datasetDir = path.resolve(env.DATASET_PATH);
    await seedDatasets(datasetDir);

    let user = await UserModel.findOne({ email });
    if (!user) {
      user = await UserModel.create({
        email,
        passwordHash: await hashPassword(password),
        name: "Demo Engineer (Synthetic)",
        role: "user",
        active: true,
      });
    }

    await ProfileModel.findOneAndUpdate(
      { userId: user._id },
      {
        $set: {
          education: [{ degree: "B.S.", field: "Computer Science", institution: "Synthetic University" }],
          experience: [
            {
              title: "Junior Backend Developer",
              domain: "Web APIs",
              summary: "Built REST APIs with TypeScript, Node.js, PostgreSQL, and Docker (synthetic demo).",
              months: 18,
            },
          ],
          interests: ["apis", "databases", "security"],
          weeklyHours: 10,
          targetRoleId: "backend-engineer",
          preferences: {
            cost: "free",
            formats: ["documentation", "guide", "interactive", "course", "book"],
          },
        },
      },
      { upsert: true, returnDocument: "after" },
    );

    const demoSkills = [
      { skillId: "typescript", level: 2, factor: 0.8, kind: "resume_experience_or_project" },
      { skillId: "nodejs", level: 2, factor: 0.8, kind: "resume_experience_or_project" },
      { skillId: "express", level: 2, factor: 0.8, kind: "resume_experience_or_project" },
      { skillId: "postgresql", level: 2, factor: 0.5, kind: "resume_skills_or_cert" },
      { skillId: "sql", level: 2, factor: 0.5, kind: "resume_skills_or_cert" },
      { skillId: "rest-apis", level: 3, factor: 0.8, kind: "resume_experience_or_project" },
      { skillId: "git", level: 2, factor: 0.5, kind: "resume_skills_or_cert" },
    ] as const;

    for (const sk of demoSkills) {
      await UserSkillModel.findOneAndUpdate(
        { userId: user._id, skillId: sk.skillId },
        {
          $setOnInsert: {
            level: sk.level,
            provisional: false,
            source: "explicit",
            confirmed: true,
            evidence: [
              {
                kind: sk.kind,
                factor: sk.factor,
                section: sk.kind === "resume_experience_or_project" ? "experience" : "skills",
                snippet: "Synthetic demo profile skill entry.",
              },
            ],
          },
        },
        { upsert: true },
      );
    }

    await ProgressEventModel.create({
      userId: user._id,
      type: "skill_added",
      skillId: null,
      before: null,
      after: { note: "synthetic demo seed", skillCount: demoSkills.length },
    });

    process.stdout.write(
      `${JSON.stringify({ msg: "demo account seeded", email, skillCount: demoSkills.length })}\n`,
    );
  } finally {
    await disconnectMongo();
  }
}

main().catch((err: unknown) => {
  process.stderr.write(`${err instanceof Error ? err.message : String(err)}\n`);
  process.exit(1);
});
