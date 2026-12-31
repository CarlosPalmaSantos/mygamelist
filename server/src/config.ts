import { existsSync, readFileSync } from "node:fs";
import { basename, join, resolve } from "node:path";

// In the repo this file runs from server/src or server/dist; in a release,
// server.mjs sits at the root next to web/ and .env.
const here = import.meta.dirname;
const root = ["src", "dist"].includes(basename(here)) ? resolve(here, "../..") : here;

/** The environment before reading .env, so that a restart reads .env again. */
export const initialEnv = { ...process.env };

const envFile = join(root, ".env");
if (existsSync(envFile)) process.loadEnvFile(envFile);

const env = process.env;
const versionFile = join(root, "VERSION");

export const config = {
  /** Written by scripts/release.mjs. */
  version: existsSync(versionFile) ? readFileSync(versionFile, "utf8").trim() : "dev",
  port: Number(env.PORT || 3000),
  host: env.HOST || "0.0.0.0",
  dataDir: resolve(root, env.DATA_DIR || "data"),
  webDir: [join(root, "web/dist"), join(root, "web")].find((d) => existsSync(join(d, "assets"))),
  registrationOpen: env.REGISTRATION !== "closed",
  igdb: {
    clientId: env.IGDB_CLIENT_ID ?? "",
    clientSecret: env.IGDB_CLIENT_SECRET ?? "",
    apiUrl: env.IGDB_API_URL || "https://api.igdb.com/v4",
    tokenUrl: env.IGDB_TOKEN_URL || "https://id.twitch.tv/oauth2/token",
  },
};
