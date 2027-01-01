import { randomBytes } from "node:crypto";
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
  created_by: number | null;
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

/** Where the cover of an added game is served. */
export const COVER_PATH = "/api/covers/";

/** Local copy of the IGDB games users have searched for or listed, plus the games they added themselves. */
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
      if (hit && Date.now() - hit.at < SEARCH_TTL) return { source: "igdb", games: [...this.#local(q, true), ...hit.games] };
      try {
        const games = await this.#igdb.search(q);
        this.#save(games);
        if (this.#searches.size >= 200) this.#searches.delete(this.#searches.keys().next().value!);
        this.#searches.set(key, { at: Date.now(), games });
        return { source: "igdb", games: [...this.#local(q, true), ...games] };
      } catch (e) {
        console.error("IGDB search failed, using local games:", (e as Error).message);
      }
    }
    return { source: "local", games: this.#local(q) };
  }

  #local(q: string, onlyAdded = false): Game[] {
    const like = `%${q.replace(/[\\%_]/g, "\\$&")}%`;
    const rows = this.#db
      .prepare(`SELECT * FROM games WHERE name LIKE ? ESCAPE '\\' ${onlyAdded ? "AND id < 0" : ""} ORDER BY name LIMIT 40`)
      .all(like);
    return (rows as unknown as GameRow[]).map(rowToGame);
  }

  async get(id: number): Promise<Game | null> {
    const row = this.#db.prepare("SELECT * FROM games WHERE id = ?").get(id) as unknown as GameRow | undefined;
    if (row) return rowToGame(row);
    if (id < 0 || !this.#igdb.configured) return null;
    const games = await this.#igdb.byIds([id]);
    this.#save(games);
    return games[0] ?? null;
  }

  /** Refreshes stale games that users have, and forgets old search results nobody added. */
  async sync(now = Date.now()): Promise<number> {
    this.#db
      .prepare(
        `DELETE FROM games WHERE synced_at < ? AND id > 0
         AND id NOT IN (SELECT game_id FROM library)
         AND id NOT IN (SELECT game_id FROM folder_games)
         AND id NOT IN (SELECT game_id FROM collection_games)
         AND id NOT IN (SELECT version_id FROM collection_versions)
         AND id NOT IN (SELECT game_id FROM tags WHERE game_id IS NOT NULL)`,
      )
      .run(now - FORGET_AFTER);
    if (!this.#igdb.configured) return 0;
    const stale = this.#db
      .prepare("SELECT id FROM games WHERE synced_at < ? AND id > 0 AND id IN (SELECT game_id FROM library UNION SELECT game_id FROM folder_games UNION SELECT game_id FROM collection_games UNION SELECT version_id FROM collection_versions)")
      .all(now - REFRESH_AFTER) as { id: number }[];
    let updated = 0;
    for (let i = 0; i < stale.length; i += MAX_BATCH) {
      const games = await this.#igdb.byIds(stale.slice(i, i + MAX_BATCH).map((r) => r.id));
      this.#save(games, now);
      updated += games.length;
    }
    return updated;
  }

  /** Remakes, remasters and ports IGDB relates to a game, to offer them as other versions. */
  async versions(id: number): Promise<Game[]> {
    if (id < 0 || !this.#igdb.configured) return [];
    try {
      const ids = await this.#igdb.versionIds(id);
      if (!ids.length) return [];
      const games = await this.#igdb.byIds(ids);
      this.#save(games);
      return games.sort((a, b) => (a.releaseDate ?? "9999").localeCompare(b.releaseDate ?? "9999"));
    } catch (e) {
      console.error("IGDB versions lookup failed:", (e as Error).message);
      return [];
    }
  }

  // ---- Games added by users ----

  isOwner(gameId: number, userId: number): boolean {
    return Boolean(this.#db.prepare("SELECT 1 FROM games WHERE id = ? AND id < 0 AND created_by = ?").get(gameId, userId));
  }

  add(game: Omit<Game, "id" | "cover">, userId: number): Game {
    const row = this.#db
      .prepare(
        `INSERT INTO games (id, name, summary, release_date, genres, platforms, synced_at, created_by)
         VALUES ((SELECT min(ifnull(min(id), 0), 0) - 1 FROM games), ?, ?, ?, ?, ?, ?, ?) RETURNING *`,
      )
      .get(game.name, game.summary, game.releaseDate, JSON.stringify(game.genres), JSON.stringify(game.platforms), Date.now(), userId);
    return rowToGame(row as unknown as GameRow);
  }

  update(game: Game): Game {
    this.#db
      .prepare("UPDATE games SET name = ?, summary = ?, release_date = ?, genres = ?, platforms = ? WHERE id = ?")
      .run(game.name, game.summary, game.releaseDate, JSON.stringify(game.genres), JSON.stringify(game.platforms), game.id);
    return game;
  }

  /** Every upload gets a new random name, so covers can be cached forever. */
  setCover(game: Game, jpeg: Uint8Array | null): Game {
    const id = jpeg && randomBytes(16).toString("hex");
    const cover = id && `${COVER_PATH}${id}`;
    transaction(this.#db, () => {
      this.#dropCover(game);
      if (id) this.#db.prepare("INSERT INTO covers (id, data) VALUES (?, ?)").run(id, jpeg);
      this.#db.prepare("UPDATE games SET cover = ? WHERE id = ?").run(cover, game.id);
    });
    return { ...game, cover };
  }

  cover(id: string): Uint8Array<ArrayBuffer> | null {
    const row = this.#db.prepare("SELECT data FROM covers WHERE id = ?").get(id) as { data: Uint8Array<ArrayBuffer> } | undefined;
    return row?.data ?? null;
  }

  /** Deletes the game with its owner's data, unless other users have it too. */
  remove(game: Game, userId: number): boolean {
    return transaction(this.#db, () => {
      const others = this.#db
        .prepare(
          `SELECT 1 FROM library WHERE game_id = ? AND user_id <> ?
           UNION ALL SELECT 1 FROM tags WHERE game_id = ? AND user_id <> ?
           UNION ALL SELECT 1 FROM folder_games fg JOIN folders f ON f.id = fg.folder_id WHERE fg.game_id = ? AND f.user_id <> ?
           UNION ALL SELECT 1 FROM collection_games cg JOIN collections c ON c.id = cg.collection_id WHERE cg.game_id = ? AND c.user_id <> ?
           UNION ALL SELECT 1 FROM collection_versions cv JOIN collections c ON c.id = cv.collection_id WHERE cv.version_id = ? AND c.user_id <> ?`,
        )
        .get(game.id, userId, game.id, userId, game.id, userId, game.id, userId, game.id, userId);
      if (others) return false;
      this.#dropCover(game);
      for (const sql of ["DELETE FROM folder_games WHERE game_id = ?", "DELETE FROM order_games WHERE game_id = ?", "DELETE FROM collection_skips WHERE game_id = ?", "DELETE FROM collection_games WHERE game_id = ?", "DELETE FROM collection_versions WHERE ? IN (game_id, version_id)", "DELETE FROM library WHERE game_id = ?", "DELETE FROM tags WHERE game_id = ?", "DELETE FROM games WHERE id = ?"]) {
        this.#db.prepare(sql).run(game.id);
      }
      return true;
    });
  }

  #dropCover(game: Game) {
    if (game.cover) this.#db.prepare("DELETE FROM covers WHERE id = ?").run(game.cover.slice(COVER_PATH.length));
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
