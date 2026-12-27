import "dotenv/config";
import { createApp } from "./app.js";
import { loadEnv } from "./config/env.js";
import { connectMongo, disconnectMongo } from "./db/connect.js";

async function start(): Promise<void> {
  const env = loadEnv();
  if (env.MONGODB_URI) {
    await connectMongo(env.MONGODB_URI);
  }
  const app = createApp(env);

  const server = app.listen(env.PORT, () => {
    process.stdout.write(
      `${JSON.stringify({ level: "info", msg: "skillgraph-api listening", port: env.PORT, env: env.NODE_ENV })}\n`,
    );
  });

  const shutdown = (signal: string): void => {
    process.stdout.write(`${JSON.stringify({ level: "info", msg: "shutting down", signal })}\n`);
    server.close(() => {
      disconnectMongo()
        .catch(() => {})
        .finally(() => process.exit(0));
    });
  };

  process.on("SIGINT", () => shutdown("SIGINT"));
  process.on("SIGTERM", () => shutdown("SIGTERM"));
}

start().catch((err: unknown) => {
  process.stderr.write(`${err instanceof Error ? err.message : String(err)}\n`);
  process.exit(1);
});
