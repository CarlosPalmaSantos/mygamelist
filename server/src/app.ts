import type { DatabaseSync } from "node:sqlite";
import {
  type AuthResponse,
  DEFAULT_TAGS,
  type Game,
  type GameDetail,
  type LibraryEntry,
  type Playthrough,
  type SearchResult,
  STATUSES,
  type Status,
  type Tag,
  type User,
} from "@mygamelist/shared";
import { type Context, Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { compress } from "hono/compress";
import { cors } from "hono/cors";
import { HTTPException } from "hono/http-exception";
import { DUMMY_HASH, hashPassword, hashToken, LoginLimiter, newToken, verifyPassword } from "./auth.ts";
import { transaction } from "./db.ts";
import { COVER_PATH, type GameRow, GameStore, rowToGame } from "./games.ts";
import type { IgdbClient } from "./igdb.ts";

const DAY = 86_400_000;
const SESSION_TTL = 180 * DAY;

type Env = { Variables: { user: User; tokenHash: string }; Bindings: { incoming?: { socket: { remoteAddress?: string } } } };
type PlaythroughRow = { id: number; game_id: number; started_at: string | null; finished_at: string | null; notes: string };
type TagRow = { id: number; name: string; game_id: number | null };
type Fields = Record<string, unknown>;

const bad = (message: string) => new HTTPException(400, { message });
const notFound = (message: string) => new HTTPException(404, { message });
const toTag = (r: TagRow): Tag => ({ id: r.id, name: r.name, gameId: r.game_id });

async function body(c: Context): Promise<Fields> {
  const json = await c.req.json().catch(() => null);
  if (typeof json !== "object" || json === null || Array.isArray(json)) throw bad("Se esperaba un objeto JSON");
  return json as Fields;
}

function idParam(c: Context): number {
  const id = Number(c.req.param("id"));
  if (!Number.isSafeInteger(id) || id <= 0) throw bad("Id no válido");
  return id;
}

/** Games added by users have negative ids. */
function gameParam(c: Context): number {
  const id = Number(c.req.param("id"));
  if (!Number.isSafeInteger(id) || id === 0) throw bad("Id no válido");
  return id;
}

function textField(value: unknown, name: string, max: number): string {
  const text = value == null ? "" : value;
  if (typeof text !== "string" || text.length > max) throw bad(`${name} admite hasta ${max} caracteres`);
  return text.trim();
}

function listField(value: unknown, name: string): string[] {
  const list = value ?? [];
  if (!Array.isArray(list) || list.length > 30) throw bad(`${name} debe ser una lista de hasta 30 textos`);
  return [...new Set(list.map((x) => textField(x, name, 60)).filter(Boolean))];
}

function dateField(value: unknown, name: string): string | null {
  if (value == null || value === "") return null;
  if (typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value)) {
    const d = new Date(`${value}T00:00:00Z`);
    if (!Number.isNaN(d.getTime()) && d.toISOString().startsWith(value)) return value;
  }
  throw bad(`${name} debe ser una fecha AAAA-MM-DD válida`);
}

function nameField(value: unknown): string {
  const name = typeof value === "string" ? value.trim().replace(/\s+/g, " ") : "";
  if (!name || name.length > 60) throw bad("La etiqueta debe tener entre 1 y 60 caracteres");
  return name;
}

export function createApp(db: DatabaseSync, igdb: IgdbClient, opts: { registrationOpen: boolean; version: string }) {
  const store = new GameStore(db, igdb);
  const limiter = new LoginLimiter();
  const app = new Hono<Env>();
  const tooBig = () => {
    throw new HTTPException(413, { message: "Los datos enviados son demasiado grandes" });
  };
  const jsonLimit = bodyLimit({ maxSize: 64 * 1024, onError: tooBig });
  const coverLimit = bodyLimit({ maxSize: 1024 * 1024, onError: tooBig });

  app.use(compress());
  // Auth uses bearer tokens, never cookies, so any origin (such as the Android app) is fine.
  app.use("/api/*", cors(), (c, next) => (c.req.path.endsWith("/cover") ? coverLimit : jsonLimit)(c, next));

  app.onError((err, c) => {
    if (err instanceof HTTPException) return c.json({ error: err.message }, err.status);
    console.error(err);
    return c.json({ error: "Error interno del servidor" }, 500);
  });

  // ---- Auth ----

  const openSession = (user: User): AuthResponse => {
    const token = newToken();
    db.prepare("DELETE FROM sessions WHERE last_used < ?").run(Date.now() - SESSION_TTL);
    db.prepare("INSERT INTO sessions (token_hash, user_id, last_used) VALUES (?, ?, ?)").run(hashToken(token), user.id, Date.now());
    return { token, user };
  };

  const passwordField = (value: unknown): string => {
    if (typeof value !== "string" || value.length < 8 || value.length > 200) {
      throw bad("La contraseña debe tener entre 8 y 200 caracteres");
    }
    return value;
  };

  app.get("/api/health", (c) => c.json({ ok: true, version: opts.version, igdb: igdb.configured }));

  app.post("/api/auth/register", async (c) => {
    const { username, password } = await body(c);
    const anyUser = db.prepare("SELECT 1 FROM users LIMIT 1").get();
    if (anyUser && !opts.registrationOpen) throw new HTTPException(403, { message: "El registro está cerrado" });
    if (typeof username !== "string" || !/^[\p{L}\p{N}_.-]{2,30}$/u.test(username)) {
      throw bad("El usuario debe tener de 2 a 30 letras, números, puntos o guiones");
    }
    const hash = await hashPassword(passwordField(password));
    const user = transaction(db, () => {
      const row = db
        .prepare("INSERT INTO users (username, password, created_at) VALUES (?, ?, ?) ON CONFLICT DO NOTHING RETURNING id, username")
        .get(username, hash, Date.now()) as unknown as User | undefined;
      if (!row) throw new HTTPException(409, { message: "Ese usuario ya existe" });
      const tag = db.prepare("INSERT INTO tags (user_id, name) VALUES (?, ?)");
      for (const name of DEFAULT_TAGS) tag.run(row.id, name);
      return { id: row.id, username: row.username };
    });
    return c.json(openSession(user), 201);
  });

  app.post("/api/auth/login", async (c) => {
    const { username, password } = await body(c);
    if (typeof username !== "string" || typeof password !== "string") throw bad("Faltan el usuario o la contraseña");
    const key = `${c.env?.incoming?.socket.remoteAddress ?? ""}|${username.toLowerCase()}`;
    if (limiter.blocked(key)) throw new HTTPException(429, { message: "Demasiados intentos, prueba más tarde" });
    const row = db.prepare("SELECT id, username, password FROM users WHERE username = ?").get(username) as
      | { id: number; username: string; password: string }
      | undefined;
    const ok = await verifyPassword(password, row?.password ?? DUMMY_HASH);
    if (!row || !ok) {
      limiter.fail(key);
      throw new HTTPException(401, { message: "Usuario o contraseña incorrectos" });
    }
    limiter.reset(key);
    return c.json(openSession({ id: row.id, username: row.username }));
  });

  // Public because <img> cannot send the token; the random name keeps covers from being guessed.
  app.get(`${COVER_PATH}:id`, (c) => {
    const data = store.cover(c.req.param("id"));
    if (!data) throw notFound("Portada no encontrada");
    return c.body(data, 200, {
      "Content-Type": "image/jpeg",
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": "public, max-age=31536000, immutable",
    });
  });

  // Everything below needs a session.
  app.use("/api/*", async (c, next) => {
    const token = c.req.header("Authorization")?.match(/^Bearer (.+)$/)?.[1];
    const tokenHash = token ? hashToken(token) : "";
    const row = db
      .prepare("SELECT u.id, u.username, s.last_used FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ? AND s.last_used > ?")
      .get(tokenHash, Date.now() - SESSION_TTL) as { id: number; username: string; last_used: number } | undefined;
    if (!row) throw new HTTPException(401, { message: "No has iniciado sesión" });
    if (Date.now() - row.last_used > DAY) {
      db.prepare("UPDATE sessions SET last_used = ? WHERE token_hash = ?").run(Date.now(), tokenHash);
    }
    c.set("user", { id: row.id, username: row.username });
    c.set("tokenHash", tokenHash);
    await next();
  });

  app.get("/api/me", (c) => c.json(c.get("user")));

  app.post("/api/auth/logout", (c) => {
    db.prepare("DELETE FROM sessions WHERE token_hash = ?").run(c.get("tokenHash"));
    return c.body(null, 204);
  });

  // Changing the password signs out every other device.
  app.put("/api/auth/password", async (c) => {
    const { current, password } = await body(c);
    const { id } = c.get("user");
    const row = db.prepare("SELECT password FROM users WHERE id = ?").get(id) as { password: string };
    if (typeof current !== "string" || !(await verifyPassword(current, row.password))) {
      throw new HTTPException(403, { message: "La contraseña actual no es correcta" });
    }
    const hash = await hashPassword(passwordField(password));
    transaction(db, () => {
      db.prepare("UPDATE users SET password = ? WHERE id = ?").run(hash, id);
      db.prepare("DELETE FROM sessions WHERE user_id = ? AND token_hash <> ?").run(id, c.get("tokenHash"));
    });
    return c.body(null, 204);
  });

  // ---- Games and library ----

  const statusOf = (userId: number, gameId: number) =>
    (db.prepare("SELECT status FROM library WHERE user_id = ? AND game_id = ?").get(userId, gameId) as { status: Status } | undefined)
      ?.status ?? null;

  const setStatus = (userId: number, gameId: number, status: Status) =>
    db
      .prepare(
        `INSERT INTO library (user_id, game_id, status, updated_at) VALUES (?, ?, ?, ?)
         ON CONFLICT DO UPDATE SET status = excluded.status, updated_at = excluded.updated_at`,
      )
      .run(userId, gameId, status, Date.now());

  const requireGame = async (id: number) => {
    const game = await store.get(id).catch((e: Error) => {
      console.error("IGDB lookup failed:", e.message);
      throw new HTTPException(502, { message: "IGDB no está disponible" });
    });
    if (!game) throw notFound("Juego no encontrado");
    return game;
  };

  const listPlaythroughs = (userId: number, gameId: number): Playthrough[] => {
    const rows = db
      .prepare("SELECT id, game_id, started_at, finished_at, notes FROM playthroughs WHERE user_id = ? AND game_id = ? ORDER BY id")
      .all(userId, gameId) as unknown as PlaythroughRow[];
    const tags = db
      .prepare(
        `SELECT pt.playthrough_id, t.id, t.name, t.game_id FROM playthroughs p
         JOIN playthrough_tags pt ON pt.playthrough_id = p.id JOIN tags t ON t.id = pt.tag_id
         WHERE p.user_id = ? AND p.game_id = ? ORDER BY t.name`,
      )
      .all(userId, gameId) as unknown as (TagRow & { playthrough_id: number })[];
    return rows.map((r) => ({
      id: r.id,
      gameId: r.game_id,
      startedAt: r.started_at,
      finishedAt: r.finished_at,
      notes: r.notes,
      tags: tags.filter((t) => t.playthrough_id === r.id).map(toTag),
    }));
  };

  app.get("/api/games/search", async (c) => {
    const q = (c.req.query("q") ?? "").trim().slice(0, 100);
    if (!q) return c.json({ source: "local", games: [] } satisfies SearchResult);
    const { source, games } = await store.search(q);
    const { id } = c.get("user");
    return c.json({ source, games: games.map((g) => ({ ...g, status: statusOf(id, g.id) })) } satisfies SearchResult);
  });

  app.get("/api/games/:id", async (c) => {
    const game = await requireGame(gameParam(c));
    const { id } = c.get("user");
    const tags = db
      .prepare("SELECT id, name, game_id FROM tags WHERE user_id = ? AND (game_id IS NULL OR game_id = ?) ORDER BY game_id IS NULL, name")
      .all(id, game.id) as unknown as TagRow[];
    return c.json({
      game,
      editable: store.isOwner(game.id, id),
      status: statusOf(id, game.id),
      playthroughs: listPlaythroughs(id, game.id),
      availableTags: tags.map(toTag),
    } satisfies GameDetail);
  });

  // ---- Games added by users: everyone finds them, only their author changes them ----

  const gameFields = (input: Fields, old?: Game) => {
    const name = "name" in input || !old ? textField(input.name, "El nombre", 200) : old.name;
    if (!name) throw bad("El juego necesita un nombre");
    return {
      name,
      summary: "summary" in input ? textField(input.summary, "La descripción", 5000) || null : (old?.summary ?? null),
      releaseDate: "releaseDate" in input ? dateField(input.releaseDate, "La fecha de lanzamiento") : (old?.releaseDate ?? null),
      genres: "genres" in input ? listField(input.genres, "Géneros") : (old?.genres ?? []),
      platforms: "platforms" in input ? listField(input.platforms, "Plataformas") : (old?.platforms ?? []),
    };
  };

  const requireOwnGame = async (c: Context<Env>) => {
    const game = await requireGame(gameParam(c));
    if (!store.isOwner(game.id, c.get("user").id)) throw new HTTPException(403, { message: "Solo quien añadió el juego puede cambiarlo" });
    return game;
  };

  app.post("/api/games", async (c) => c.json(store.add(gameFields(await body(c)), c.get("user").id), 201));

  app.patch("/api/games/:id", async (c) => {
    const input = await body(c);
    const game = await requireOwnGame(c);
    return c.json(store.update({ ...game, ...gameFields(input, game) }));
  });

  app.put("/api/games/:id/cover", async (c) => {
    const jpeg = new Uint8Array(await c.req.arrayBuffer());
    if (jpeg[0] !== 0xff || jpeg[1] !== 0xd8 || jpeg[2] !== 0xff) throw bad("La portada debe ser una imagen JPEG");
    return c.json(store.setCover(await requireOwnGame(c), jpeg));
  });

  app.delete("/api/games/:id/cover", async (c) => c.json(store.setCover(await requireOwnGame(c), null)));

  app.delete("/api/games/:id", async (c) => {
    if (!store.remove(await requireOwnGame(c), c.get("user").id)) {
      throw new HTTPException(409, { message: "Otros usuarios tienen este juego, así que no se puede borrar" });
    }
    return c.body(null, 204);
  });

  app.get("/api/library", (c) => {
    const { id } = c.get("user");
    const rows = db
      .prepare(
        `SELECT g.*, l.status, l.updated_at,
           (SELECT count(*) FROM playthroughs p WHERE p.user_id = l.user_id AND p.game_id = l.game_id) AS playthroughs
         FROM library l JOIN games g ON g.id = l.game_id WHERE l.user_id = ? ORDER BY l.updated_at DESC`,
      )
      .all(id) as unknown as (GameRow & { status: Status; updated_at: number; playthroughs: number })[];
    const used = db
      .prepare(
        `SELECT DISTINCT p.game_id AS entry, t.id, t.name, t.game_id FROM playthroughs p
         JOIN playthrough_tags pt ON pt.playthrough_id = p.id JOIN tags t ON t.id = pt.tag_id
         WHERE p.user_id = ? ORDER BY t.name`,
      )
      .all(id) as unknown as (TagRow & { entry: number })[];
    const tagsByGame = Map.groupBy(used, (t) => t.entry);
    return c.json(
      rows.map(
        (r): LibraryEntry => ({
          game: rowToGame(r),
          status: r.status,
          updatedAt: r.updated_at,
          playthroughs: r.playthroughs,
          tags: (tagsByGame.get(r.id) ?? []).map(toTag),
        }),
      ),
    );
  });

  app.put("/api/library/:id", async (c) => {
    const { status } = await body(c);
    if (!STATUSES.includes(status as Status)) throw bad(`El estado debe ser uno de: ${STATUSES.join(", ")}`);
    const game = await requireGame(gameParam(c));
    setStatus(c.get("user").id, game.id, status as Status);
    return c.body(null, 204);
  });

  app.delete("/api/library/:id", (c) => {
    const { changes } = db.prepare("DELETE FROM library WHERE user_id = ? AND game_id = ?").run(c.get("user").id, gameParam(c));
    if (!changes) throw notFound("El juego no está en tu lista");
    return c.body(null, 204);
  });

  // ---- Playthroughs ----

  const savePlaythrough = (userId: number, gameId: number, input: Fields, existing?: Playthrough): Playthrough => {
    const startedAt = "startedAt" in input ? dateField(input.startedAt, "startedAt") : (existing?.startedAt ?? null);
    const finishedAt = "finishedAt" in input ? dateField(input.finishedAt, "finishedAt") : (existing?.finishedAt ?? null);
    if (startedAt && finishedAt && finishedAt < startedAt) throw bad("La fecha de fin es anterior a la de inicio");
    const notes = input.notes ?? existing?.notes ?? "";
    if (typeof notes !== "string" || notes.length > 10_000) throw bad("Las notas admiten hasta 10000 caracteres");
    const tagIds = input.tagIds ?? existing?.tags.map((t) => t.id) ?? [];
    if (!Array.isArray(tagIds) || !tagIds.every((t) => Number.isSafeInteger(t))) throw bad("tagIds debe ser una lista de ids");

    const id = transaction(db, () => {
      let id = existing?.id;
      if (id === undefined) {
        // Logging a playthrough adds the game, or takes it out of "pending".
        const status = statusOf(userId, gameId);
        if (!status || status === "pending") setStatus(userId, gameId, finishedAt ? "played" : "playing");
        const row = db
          .prepare("INSERT INTO playthroughs (user_id, game_id, started_at, finished_at, notes) VALUES (?, ?, ?, ?, ?) RETURNING id")
          .get(userId, gameId, startedAt, finishedAt, notes) as { id: number };
        id = row.id;
      } else {
        db.prepare("UPDATE playthroughs SET started_at = ?, finished_at = ?, notes = ? WHERE id = ?").run(startedAt, finishedAt, notes, id);
        db.prepare("DELETE FROM playthrough_tags WHERE playthrough_id = ?").run(id);
      }
      // Only the user's own general tags and this game's challenges can be used.
      const addTag = db.prepare(
        "INSERT INTO playthrough_tags SELECT ?, id FROM tags WHERE id = ? AND user_id = ? AND (game_id IS NULL OR game_id = ?)",
      );
      for (const tagId of new Set(tagIds as number[])) {
        if (!addTag.run(id, tagId, userId, gameId).changes) throw bad(`La etiqueta ${tagId} no se puede usar en este juego`);
      }
      db.prepare("UPDATE library SET updated_at = ? WHERE user_id = ? AND game_id = ?").run(Date.now(), userId, gameId);
      return id;
    });
    return listPlaythroughs(userId, gameId).find((p) => p.id === id)!;
  };

  app.post("/api/games/:id/playthroughs", async (c) => {
    const input = await body(c);
    const game = await requireGame(gameParam(c));
    return c.json(savePlaythrough(c.get("user").id, game.id, input), 201);
  });

  app.patch("/api/playthroughs/:id", async (c) => {
    const input = await body(c);
    const id = idParam(c);
    const userId = c.get("user").id;
    const row = db.prepare("SELECT game_id FROM playthroughs WHERE id = ? AND user_id = ?").get(id, userId) as { game_id: number } | undefined;
    if (!row) throw notFound("Partida no encontrada");
    const existing = listPlaythroughs(userId, row.game_id).find((p) => p.id === id)!;
    return c.json(savePlaythrough(userId, row.game_id, input, existing));
  });

  app.delete("/api/playthroughs/:id", (c) => {
    const { changes } = db.prepare("DELETE FROM playthroughs WHERE id = ? AND user_id = ?").run(idParam(c), c.get("user").id);
    if (!changes) throw notFound("Partida no encontrada");
    return c.body(null, 204);
  });

  // ---- Tags ----

  app.get("/api/tags", (c) => {
    const rows = db.prepare("SELECT id, name, game_id FROM tags WHERE user_id = ? ORDER BY name").all(c.get("user").id);
    return c.json((rows as unknown as TagRow[]).map(toTag));
  });

  const tagTaken = () => new HTTPException(409, { message: "Esa etiqueta ya existe" });

  app.post("/api/tags", async (c) => {
    const { name, gameId = null } = await body(c);
    const clean = nameField(name);
    if (gameId !== null) {
      if (!Number.isSafeInteger(gameId)) throw bad("Id de juego no válido");
      await requireGame(gameId as number);
    }
    const row = db
      .prepare("INSERT INTO tags (user_id, game_id, name) VALUES (?, ?, ?) ON CONFLICT DO NOTHING RETURNING id, name, game_id")
      .get(c.get("user").id, gameId as number | null, clean) as unknown as TagRow | undefined;
    if (!row) throw tagTaken();
    return c.json(toTag(row), 201);
  });

  app.patch("/api/tags/:id", async (c) => {
    const id = idParam(c);
    const name = nameField((await body(c)).name);
    const userId = c.get("user").id;
    const tag = db.prepare("SELECT id, name, game_id FROM tags WHERE id = ? AND user_id = ?").get(id, userId) as unknown as TagRow | undefined;
    if (!tag) throw notFound("Etiqueta no encontrada");
    if (!db.prepare("UPDATE OR IGNORE tags SET name = ? WHERE id = ?").run(name, id).changes) throw tagTaken();
    return c.json(toTag({ ...tag, name }));
  });

  app.delete("/api/tags/:id", (c) => {
    const { changes } = db.prepare("DELETE FROM tags WHERE id = ? AND user_id = ?").run(idParam(c), c.get("user").id);
    if (!changes) throw notFound("Etiqueta no encontrada");
    return c.body(null, 204);
  });

  app.all("/api/*", () => {
    throw notFound("No encontrado");
  });

  return { app, store };
}
