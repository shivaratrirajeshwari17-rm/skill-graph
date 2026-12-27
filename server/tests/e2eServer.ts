import path from "node:path";
import { MongoMemoryServer } from "mongodb-memory-server";
import { createApp } from "../src/app.js";
import { loadEnv } from "../src/config/env.js";
import { connectMongo, disconnectMongo } from "../src/db/connect.js";
import { seedDatasets } from "../src/scripts/seed.js";

const DATA_DIR = path.resolve(import.meta.dirname, "../../data");

async function main() {
  const mongod = await MongoMemoryServer.create();
  await connectMongo(mongod.getUri());
  await seedDatasets(DATA_DIR);

  const env = loadEnv({
    NODE_ENV: "development",
    PORT: process.env.PORT ?? "4000",
    CORS_ORIGIN: process.env.CORS_ORIGIN ?? "http://127.0.0.1:5173",
    LOG_LEVEL: "warn",
    MONGODB_URI: mongod.getUri(),
    AI_SERVICE_URL: process.env.AI_SERVICE_URL ?? "http://127.0.0.1:8000",
    INTERNAL_SERVICE_KEY: process.env.INTERNAL_SERVICE_KEY ?? "e2e-internal-service-key-1234",
    JWT_ACCESS_SECRET: "e2e-access-secret-1234567890",
    JWT_REFRESH_SECRET: "e2e-refresh-secret-1234567890",
    DATASET_PATH: DATA_DIR,
  });

  const app = createApp(env);
  const server = app.listen(env.PORT, "127.0.0.1", () => {
    process.stdout.write(`E2E Express server listening on http://127.0.0.1:${env.PORT}\n`);
  });

  const shutdown = () => {
    server.close(() => {
      disconnectMongo()
        .then(() => mongod.stop())
        .finally(() => process.exit(0));
    });
  };
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}

main().catch((err) => {
  process.stderr.write(`${err}\n`);
  process.exit(1);
});
