// Builds the web client and packs it into release/mygamelist.apk.
// Signed with the key of `pnpm android:key` when there is one, otherwise with the local debug key.
import { execFileSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { KEYSTORE, PASSWORD_FILE } from "./android-key-path.mjs";

const root = resolve(import.meta.dirname, "..");
const web = join(root, "web");
const sdk = process.env.ANDROID_HOME ?? join(homedir(), "Android/Sdk");
if (!existsSync(sdk)) throw new Error("Android SDK not found. Install it and set ANDROID_HOME.");

const env = { ...process.env, ANDROID_HOME: sdk };
env.MYGAMELIST_VERSION ??= JSON.parse(readFileSync(join(root, "package.json"), "utf8")).version;
const signed = existsSync(KEYSTORE);
if (signed) {
  env.ANDROID_KEYSTORE = KEYSTORE;
  env.ANDROID_KEYSTORE_PASSWORD = readFileSync(PASSWORD_FILE, "utf8").trim();
}
const type = signed ? "release" : "debug";

const run = (cwd, cmd, ...args) => execFileSync(cmd, args, { cwd, stdio: "inherit", env });
run(web, "pnpm", "build");
run(web, "pnpm", "exec", "cap", "sync", "android");
run(join(web, "android"), "./gradlew", signed ? "assembleRelease" : "assembleDebug", "--console=plain", "-q");

mkdirSync(join(root, "release"), { recursive: true });
copyFileSync(join(web, `android/app/build/outputs/apk/${type}/app-${type}.apk`), join(root, "release/mygamelist.apk"));
console.log(`Built release/mygamelist.apk ${env.MYGAMELIST_VERSION} (${type} key)`);
