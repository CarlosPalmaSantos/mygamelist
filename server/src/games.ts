import type { DatabaseSync } from "node:sqlite";
import type { Game } from "@mygamelist/shared";
import { transaction } from "./db.ts";
import { type IgdbClient, MAX_BATCH } from "./igdb.ts";

const DAY = 86_400_000;
const REFRESH_AFTER = 7 * DAY;
const FORGET_AFTER = 30 * DAY;
const SEARCH_TTL = 10 * 60_000;

export interface GameRow {
  id: number;
  name: string;
  summary: string | null;
  cover: string | null;
  release_date: string | null;
  genres: string;
  platforms: string;
}

export const rowToGame = (r: GameRow): Game => ({
  id: r.id,
  name: r.name,
  summary: r.summary,
  cover: r.cover,
  releaseDate: r.release_date,
  genres: JSON.parse(r.genres),
  platforms: JSON.parse(r.platforms),
});

/** Local copy of the IGDB games users have searched for or added. */
export class GameStore {
  #db;
  #igdb;
  #searches = new Map<string, { at: number; games: Game[] }>();

  constructor(db: DatabaseSync, igdb: IgdbClient) {
    this.#db = db;
    this.#igdb = igdb;
  }

  async search(q: string): Promise<{ source: "igdb" | "local"; games: Game[] }> {
    if (this.#igdb.configured) {
      const key = q.toLowerCase();
      const hit = this.#searches.get(key);
      if (hit && Date.now() - hit.at < SEARCH_TTL) return { source: "igdb", games: hit.games };
      try {
        const games = await this.#igdb.search(q);
        this.#save(games);
        if (this.#searches.size >= 200) this.#searches.delete(this.#searches.keys().next().value!);
        this.#searches.set(key, { at: Date.now(), games });
        return { source: "igdb", games };
      } catch (e) {
        console.error("IGDB search failed, using local games:", (e as Error).message);
      }
    }
    const like = `%${q.replace(/[\\%_]/g, "\\$&")}%`;
    const rows = this.#db.prepare("SELECT * FROM games WHERE name LIKE ? ESCAPE '\\' ORDER BY name LIMIT 40").all(like);
    return { source: "local", games: (rows as unknown as GameRow[]).map(rowToGame) };
  }

  async get(id: number): Promise<Game | null> {
    const row = this.#db.prepare("SELECT * FROM games WHERE id = ?").get(id) as unknown as GameRow | undefined;
    if (row) return rowToGame(row);
    if (!this.#igdb.configured) return null;
    const games = await this.#igdb.byIds([id]);
    this.#save(games);
    return games[0] ?? null;
  }

  /** Refreshes stale games that users have, and forgets old search results nobody added. */
  async sync(now = Date.now()): Promise<number> {
    this.#db
      .prepare(
        `DELETE FROM games WHERE synced_at < ?
         AND id NOT IN (SELECT game_id FROM library)
         AND id NOT IN (SELECT game_id FROM tags WHERE game_id IS NOT NULL)`,
      )
      .run(now - FORGET_AFTER);
    if (!this.#igdb.configured) return 0;
    const stale = this.#db
      .prepare("SELECT id FROM games WHERE synced_at < ? AND id IN (SELECT game_id FROM library)")
      .all(now - REFRESH_AFTER) as { id: number }[];
    let updated = 0;
    for (let i = 0; i < stale.length; i += MAX_BATCH) {
      const games = await this.#igdb.byIds(stale.slice(i, i + MAX_BATCH).map((r) => r.id));
      this.#save(games, now);
      updated += games.length;
    }
    return updated;
  }

  #save(games: Game[], now = Date.now()) {
    const stmt = this.#db.prepare(
      `INSERT INTO games (id, name, summary, cover, release_date, genres, platforms, synced_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT (id) DO UPDATE SET name = excluded.name, summary = excluded.summary, cover = excluded.cover,
         release_date = excluded.release_date, genres = excluded.genres, platforms = excluded.platforms,
         synced_at = excluded.synced_at`,
    );
    transaction(this.#db, () => {
      for (const g of games) {
        stmt.run(g.id, g.name, g.summary, g.cover, g.releaseDate, JSON.stringify(g.genres), JSON.stringify(g.platforms), now);
      }
    });
  }
}
