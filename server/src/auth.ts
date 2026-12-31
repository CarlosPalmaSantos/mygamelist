import { createHash, randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";

const scryptAsync = promisify(scrypt) as (pw: string, salt: Buffer, len: number) => Promise<Buffer>;

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const key = await scryptAsync(password, salt, 32);
  return `${salt.toString("base64")}:${key.toString("base64")}`;
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const [salt, key] = stored.split(":").map((p) => Buffer.from(p, "base64"));
  return timingSafeEqual(await scryptAsync(password, salt!, 32), key!);
}

/** Checked when the username does not exist, so both cases take as long. */
export const DUMMY_HASH = await hashPassword(randomBytes(16).toString("hex"));

export const newToken = () => randomBytes(32).toString("base64url");
export const hashToken = (token: string) => createHash("sha256").update(token).digest("base64url");

/** Blocks a key for a while after too many failed logins. */
export class LoginLimiter {
  #fails = new Map<string, { count: number; until: number }>();
  static MAX = 10;
  static WINDOW = 10 * 60_000;

  blocked(key: string): boolean {
    const f = this.#fails.get(key);
    if (f && f.until < Date.now()) this.#fails.delete(key);
    return (this.#fails.get(key)?.count ?? 0) >= LoginLimiter.MAX;
  }

  fail(key: string) {
    if (this.#fails.size > 10_000) this.#fails.clear();
    const count = (this.#fails.get(key)?.count ?? 0) + 1;
    this.#fails.set(key, { count, until: Date.now() + LoginLimiter.WINDOW });
  }

  reset(key: string) {
    this.#fails.delete(key);
  }
}
