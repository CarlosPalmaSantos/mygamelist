// Packs the built server and web client into release/mygamelist-server.tar.gz.
// It needs only Node to run, so nothing has to be installed or compiled in Termux.
import { execFileSync } from "node:child_process";
import { cpSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

const root = resolve(import.meta.dirname, "..");
const out = join(root, "release");
const dir = join(out, "mygamelist-server");

rmSync(dir, { recursive: true, force: true });
mkdirSync(dir, { recursive: true });
cpSync(join(root, "server/dist/server.mjs"), join(dir, "server.mjs"));
cpSync(join(root, "web/dist"), join(dir, "web"), { recursive: true });
cpSync(join(root, ".env.example"), join(dir, ".env.example"));
writeFileSync(join(dir, "start.sh"), '#!/usr/bin/env sh\ncd "$(dirname "$0")" && exec node server.mjs\n', { mode: 0o755 });

execFileSync("tar", ["-czf", "mygamelist-server.tar.gz", "mygamelist-server"], { cwd: out });
rmSync(dir, { recursive: true });
console.log("Built release/mygamelist-server.tar.gz");
