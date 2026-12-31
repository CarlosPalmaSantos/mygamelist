import { type Lang, pickLang } from "@mygamelist/shared";
import type { Context } from "hono";
import { HTTPException } from "hono/http-exception";
import type { ContentfulStatusCode } from "hono/utils/http-status";

export type Fields = Record<string, unknown>;

/** An error in both languages; the client's Accept-Language decides which one it gets. */
export class ApiError extends HTTPException {
  text: Record<Lang, string>;
  constructor(status: ContentfulStatusCode, es: string, en: string) {
    super(status, { message: en });
    this.text = { es, en };
  }
}

export const bad = (es: string, en: string) => new ApiError(400, es, en);
export const notFound = (es: string, en: string) => new ApiError(404, es, en);

/** Clients that do not say are older ones, which were only in Spanish. */
export const langOf = (c: Context) => pickLang(c.req.header("Accept-Language")?.split(",") ?? [], "es");

export async function body(c: Context): Promise<Fields> {
  const json = await c.req.json().catch(() => null);
  if (typeof json !== "object" || json === null || Array.isArray(json)) throw bad("Se esperaba un objeto JSON", "Expected a JSON object");
  return json as Fields;
}

export function idParam(c: Context): number {
  const id = Number(c.req.param("id"));
  if (!Number.isSafeInteger(id) || id <= 0) throw bad("Id no válido", "Invalid id");
  return id;
}

/** Games added by users have negative ids. */
export function gameParam(c: Context, name = "id"): number {
  const id = Number(c.req.param(name));
  if (!Number.isSafeInteger(id) || id === 0) throw bad("Id no válido", "Invalid id");
  return id;
}

/** What a field is called in each language, at the start of a sentence. */
export type Name = readonly [es: string, en: string];

export function textField(value: unknown, [es, en]: Name, max: number): string {
  const text = value == null ? "" : value;
  if (typeof text !== "string" || text.length > max) throw bad(`${es} admite hasta ${max} caracteres`, `${en} can have up to ${max} characters`);
  return text.trim();
}

export const oneLine = (value: unknown) => (typeof value === "string" ? value.trim().replace(/\s+/g, " ") : "");
