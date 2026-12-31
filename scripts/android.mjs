// Builds the web client and packs it into release/mygamelist.apk.
import { execFileSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";

const root = resolve(import.meta.dirname, "..");
const web = join(root, "web");
const sdk = process.env.ANDROID_HOME ?? join(homedir(), "Android/Sdk");
if (!existsSync(sdk)) throw new Error("Android SDK not found. Install it and set ANDROID_HOME.");

const run = (cwd, cmd, ...args) => execFileSync(cmd, args, { cwd, stdio: "inherit", env: { ...process.env, ANDROID_HOME: sdk } });
run(web, "pnpm", "build");
run(web, "pnpm", "exec", "cap", "sync", "android");
run(join(web, "android"), "./gradlew", "assembleDebug", "--console=plain", "-q");

mkdirSync(join(root, "release"), { recursive: true });
copyFileSync(join(web, "android/app/build/outputs/apk/debug/app-debug.apk"), join(root, "release/mygamelist.apk"));
console.log("Built release/mygamelist.apk");
