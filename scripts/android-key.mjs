// Creates the key that signs the Android app and stores it in the repository's GitHub secrets.
// Android only installs an update signed with the same key, so run this once and back the folder up.
import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { KEY_DIR, KEYSTORE, PASSWORD_FILE } from "./android-key-path.mjs";

if (existsSync(KEYSTORE)) {
  console.log(`Using the existing key in ${KEY_DIR}`);
} else {
  mkdirSync(KEY_DIR, { recursive: true, mode: 0o700 });
  const password = randomBytes(24).toString("base64url");
  writeFileSync(PASSWORD_FILE, password, { mode: 0o600 });
  const args = "-genkeypair -alias mygamelist -keyalg RSA -keysize 4096 -validity 36500 -storetype PKCS12 -dname CN=MyGameList";
  execFileSync("keytool", [...args.split(" "), "-keystore", KEYSTORE, "-storepass:env", "KEY_PASSWORD"], {
    stdio: "inherit",
    env: { ...process.env, KEY_PASSWORD: password },
  });
  console.log(`Created a new key in ${KEY_DIR}`);
}

const setSecret = (name, value) => execFileSync("gh", ["secret", "set", name], { input: value, stdio: ["pipe", "inherit", "inherit"] });
setSecret("ANDROID_KEYSTORE_BASE64", readFileSync(KEYSTORE).toString("base64"));
setSecret("ANDROID_KEYSTORE_PASSWORD", readFileSync(PASSWORD_FILE, "utf8"));
console.log(`Done. Back up ${KEY_DIR}: without it, the app can no longer be updated, only reinstalled.`);
