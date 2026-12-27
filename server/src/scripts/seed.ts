import "dotenv/config";
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { loadEnv } from "../config/env.js";
import { connectMongo, disconnectMongo } from "../db/connect.js";
import {
  ProjectModel,
  ResourceModel,
  RoleModel,
  SkillModel,
} from "../models/Catalog.js";

function readJson<T>(filePath: string): T {
  return JSON.parse(fs.readFileSync(filePath, "utf-8")) as T;
}

export interface SeedSummary {
  datasetVersion: string;
  skills: number;
  roles: number;
  resources: number;
  projects: number;
}

export async function seedDatasets(datasetDir: string): Promise<SeedSummary> {
  const resolved = path.resolve(datasetDir);
  const manifest = readJson<{ datasetVersion: string }>(path.join(resolved, "manifest.json"));
  const version = manifest.datasetVersion;

  const skills = readJson<Array<Record<string, unknown> & { id: string }>>(
    path.join(resolved, "skills.json"),
  );
  const roles = readJson<Array<Record<string, unknown> & { id: string }>>(
    path.join(resolved, "roles.json"),
  );
  const resources = readJson<Array<Record<string, unknown> & { id: string }>>(
    path.join(resolved, "resources.json"),
  );
  const projects = readJson<Array<Record<string, unknown> & { id: string }>>(
    path.join(resolved, "projects.json"),
  );

  if (skills.length > 0) {
    await SkillModel.bulkWrite(
      skills.map((doc) => ({
        updateOne: {
          filter: { id: doc.id },
          update: { $set: { ...doc, datasetVersion: version } },
          upsert: true,
        },
      })),
    );
  }
  if (roles.length > 0) {
    await RoleModel.bulkWrite(
      roles.map((doc) => ({
        updateOne: {
          filter: { id: doc.id },
          update: { $set: { ...doc, datasetVersion: version } },
          upsert: true,
        },
      })),
    );
  }
  if (resources.length > 0) {
    await ResourceModel.bulkWrite(
      resources.map((doc) => ({
        updateOne: {
          filter: { id: doc.id },
          update: {
            $set: { ...doc, datasetVersion: version },
            $setOnInsert: { disabled: false },
          },
          upsert: true,
        },
      })),
    );
  }
  if (projects.length > 0) {
    await ProjectModel.bulkWrite(
      projects.map((doc) => ({
        updateOne: {
          filter: { id: doc.id },
          update: { $set: { ...doc, datasetVersion: version } },
          upsert: true,
        },
      })),
    );
  }

  return {
    datasetVersion: version,
    skills: skills.length,
    roles: roles.length,
    resources: resources.length,
    projects: projects.length,
  };
}

const isDirectRun =
  process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;

if (isDirectRun) {
  (async () => {
    const env = loadEnv();
    if (!env.MONGODB_URI) {
      throw new Error("MONGODB_URI must be configured to run seed.");
    }
    await connectMongo(env.MONGODB_URI);
    try {
      const summary = await seedDatasets(env.DATASET_PATH);
      process.stdout.write(`${JSON.stringify({ msg: "seed completed", ...summary })}\n`);
    } finally {
      await disconnectMongo();
    }
  })().catch((err: unknown) => {
    process.stderr.write(`${err instanceof Error ? err.message : String(err)}\n`);
    process.exit(1);
  });
}
