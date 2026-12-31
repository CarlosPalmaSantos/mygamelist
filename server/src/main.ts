import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { networkInterfaces } from "node:os";
import { join } from "node:path";
import { serve } from "@hono/node-server";
import { serveStatic } from "@hono/node-server/serve-static";
import { createApp } from "./app.ts";
import { config, initialEnv } from "./config.ts";
import { openDb } from "./db.ts";
import { IgdbClient } from "./igdb.ts";

const SYNC_EVERY = 6 * 60 * 60_000;

function lanAddresses(): string[] {
  try {
    const nets = Object.values(networkInterfaces()).flat();
    return nets.filter((n) => n?.family === "IPv4" && !n.internal).map((n) => n!.address);
  } catch {
    return []; // Android may not let Termux list network interfaces
  }
}

mkdirSync(config.dataDir, { recursive: true });
const db = openDb(join(config.dataDir, "mygamelist.db"));
const { app, store } = createApp(db, new IgdbClient(), config);

if (config.webDir) {
  const root = config.webDir;
  app.use(
    "/assets/*",
    async (c, next) => {
      await next();
      if (c.res.ok) c.res.headers.set("Cache-Control", "public, max-age=31536000, immutable");
    },
    serveStatic({ root }),
    // Never answer with index.html here: browsers would cache it as the asset.
    async (c) => c.notFound(),
  );
  // Ask for the page each time, so that browsers notice new versions.
  app.use(async (c, next) => {
    await next();
    c.res.headers.set("Cache-Control", "no-cache");
  });
  app.use(serveStatic({ root }));
  app.get("*", serveStatic({ root, path: "index.html" }));
} else {
  app.get("/", (c) => c.text("mygamelist server is running. Build the web client with: pnpm build"));
}

const server = serve({ fetch: app.fetch, port: config.port, hostname: config.host }, () => {
  console.log(`mygamelist ${config.version} listening on http://localhost:${config.port}`);
  if (config.host === "0.0.0.0") {
    for (const address of lanAddresses()) console.log(`  on your network: http://${address}:${config.port}`);
  }
  if (!config.igdb.clientId || !config.igdb.clientSecret) {
    console.warn("IGDB keys are missing, so new games cannot be found. See .env.example.");
  }
});

const sync = () =>
  store.sync().then(
    (n) => n && console.log(`Refreshed ${n} games from IGDB`),
    (e) => console.error("IGDB sync failed:", e.message),
  );
sync();
setInterval(sync, SYNC_EVERY).unref();

// update.sh finds the server through this file.
const pidFile = join(config.dataDir, "server.pid");
writeFileSync(pidFile, String(process.pid));

function stop() {
  rmSync(pidFile, { force: true });
  server.close();
  db.close();
}

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.on(signal, () => {
    stop();
    process.exit(0);
  });
}

// Sent by update.sh: start the new version in this same process, keeping its terminal.
process.on("SIGUSR2", () => {
  console.log("Restarting...");
  stop();
  process.execve!(process.execPath, [process.execPath, ...process.execArgv, ...process.argv.slice(1)], initialEnv);
});
