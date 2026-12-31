import { setTimeout as sleep } from "node:timers/promises";
import type { Game } from "@mygamelist/shared";
import { config } from "./config.ts";

interface IgdbGame {
  id: number;
  name: string;
  summary?: string;
  cover?: { image_id: string };
  first_release_date?: number;
  genres?: { name: string }[];
  platforms?: { name: string }[];
}

interface Related {
  id: number;
  remakes?: number[];
  remasters?: number[];
  ports?: number[];
  expanded_games?: number[];
}

const FIELDS = "fields name, summary, cover.image_id, first_release_date, genres.name, platforms.name;";
// Every game type except episodes (6), seasons (7), packs (13) and updates (14).
const GAME_TYPES = "(0,1,2,3,4,5,8,9,10,11,12)";
/** IGDB's maximum page size. */
export const MAX_BATCH = 500;
/** IGDB allows 4 requests per second. */
const MIN_GAP_MS = 260;

export class IgdbClient {
  #opts;
  #token: { value: string; expires: number } | null = null;
  #nextSlot = 0;

  constructor(opts = config.igdb) {
    this.#opts = opts;
  }

  get configured() {
    return Boolean(this.#opts.clientId && this.#opts.clientSecret);
  }

  search(text: string): Promise<Game[]> {
    const q = text.replace(/["\\;\n\r]/g, " ").trim();
    return this.#games(`search "${q}"; ${FIELDS} where version_parent = null & game_type = ${GAME_TYPES}; limit 40;`);
  }

  /** What the game was remade, remastered or ported into, and what it was remade or remastered from. */
  async versionIds(id: number): Promise<number[]> {
    const rows = await this.#query<Related>(`fields remakes, remasters, ports, expanded_games; where id = (${id}) | remakes = (${id}) | remasters = (${id}); limit 50;`);
    const ids = rows.flatMap((r) => (r.id === id ? [...(r.remakes ?? []), ...(r.remasters ?? []), ...(r.ports ?? []), ...(r.expanded_games ?? [])] : [r.id]));
    return [...new Set(ids)].filter((x) => x !== id).slice(0, 20);
  }

  byIds(ids: number[]): Promise<Game[]> {
    return this.#games(`${FIELDS} where id = (${ids.join(",")}); limit ${MAX_BATCH};`);
  }

  async #games(query: string): Promise<Game[]> {
    return (await this.#query<IgdbGame>(query)).map(toGame);
  }

  async #query<T>(query: string): Promise<T[]> {
    let res = await this.#post(query);
    if (res.status === 401) {
      this.#token = null; // revoked early
      res = await this.#post(query);
    } else if (res.status === 429) {
      await sleep(1000);
      res = await this.#post(query);
    }
    if (!res.ok) throw new Error(`IGDB responded ${res.status}: ${(await res.text()).slice(0, 200)}`);
    return (await res.json()) as T[];
  }

  async #post(body: string): Promise<Response> {
    const token = await this.#getToken();
    const now = Date.now();
    const slot = Math.max(now, this.#nextSlot);
    this.#nextSlot = slot + MIN_GAP_MS;
    if (slot > now) await sleep(slot - now);
    return fetch(`${this.#opts.apiUrl}/games`, {
      method: "POST",
      headers: { "Client-ID": this.#opts.clientId, Authorization: `Bearer ${token}`, Accept: "application/json" },
      body,
      signal: AbortSignal.timeout(10_000),
    });
  }

  async #getToken(): Promise<string> {
    if (this.#token && this.#token.expires > Date.now()) return this.#token.value;
    const res = await fetch(this.#opts.tokenUrl, {
      method: "POST",
      body: new URLSearchParams({
        client_id: this.#opts.clientId,
        client_secret: this.#opts.clientSecret,
        grant_type: "client_credentials",
      }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) throw new Error(`Twitch rejected the IGDB credentials (${res.status})`);
    const json = (await res.json()) as { access_token: string; expires_in: number };
    this.#token = { value: json.access_token, expires: Date.now() + (json.expires_in - 60) * 1000 };
    return this.#token.value;
  }
}

function toGame(g: IgdbGame): Game {
  return {
    id: g.id,
    name: g.name,
    summary: g.summary ?? null,
    cover: g.cover?.image_id ?? null,
    releaseDate: g.first_release_date == null ? null : new Date(g.first_release_date * 1000).toISOString().slice(0, 10),
    genres: g.genres?.map((x) => x.name) ?? [],
    platforms: g.platforms?.map((x) => x.name) ?? [],
  };
}
