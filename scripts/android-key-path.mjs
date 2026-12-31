import { homedir } from "node:os";
import { join } from "node:path";

/** Where the Android signing key lives, outside the repository. */
export const KEY_DIR = process.env.MYGAMELIST_KEY_DIR ?? join(homedir(), ".config/mygamelist-android-key");
export const KEYSTORE = join(KEY_DIR, "release.p12");
export const PASSWORD_FILE = join(KEY_DIR, "password");
