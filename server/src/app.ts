import type { DatabaseSync } from "node:sqlite";
import {
  type AuthResponse,
  DEFAULT_TAGS,
  type Folder,
  type FolderDetail,
  type Game,
  type GameDetail,
  type Lang,
  type LibraryEntry,
  type Playthrough,
  pickLang,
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
import type { ContentfulStatusCode } from "hono/utils/http-status";
import { DUMMY_HASH, hashPassword, hashToken, LoginLimiter, newToken, verifyPassword } from "./auth.ts";
import { transaction } from "./db.ts";
import { COVER_PATH, type GameRow, GameStore, rowToGame } from "./games.ts";
import type { IgdbClient } from "./igdb.ts";

const DAY = 86_400_000;
const SESSION_TTL = 180 * DAY;

type Env = { Variables: { user: User; tokenHash: string }; Bindings: { incoming?: { socket: { remoteAddress?: string } } } };
type PlaythroughRow = { id: number; game_id: number; started_at: string | null; finished_at: string | null; notes: string };
type TagRow = { id: number; name: string; game_id: number | null };
type FolderRow = { id: number; user_id: number; name: string; description: string; public: number; owner: string; games: number; done: number };
type Fields = Record<string, unknown>;

/** An error in both languages; the client's Accept-Language decides which one it gets. */
class ApiError extends HTTPException {
  text: Record<Lang, string>;
  constructor(status: ContentfulStatusCode, es: string, en: string) {
    super(status, { message: en });
    this.text = { es, en };
  }
}

const bad = (es: string, en: string) => new ApiError(400, es, en);
const notFound = (es: string, en: string) => new ApiError(404, es, en);

/** Clients that do not say are older ones, which were only in Spanish. */
const langOf = (c: Context) => pickLang(c.req.header("Accept-Language")?.split(",") ?? [], "es");
const toTag = (r: TagRow): Tag => ({ id: r.id, name: r.name, gameId: r.game_id });

async function body(c: Context): Promise<Fields> {
  const json = await c.req.json().catch(() => null);
  if (typeof json !== "object" || json === null || Array.isArray(json)) throw bad("Se esperaba un objeto JSON", "Expected a JSON object");
  return json as Fields;
}

function idParam(c: Context): number {
  const id = Number(c.req.param("id"));
  if (!Number.isSafeInteger(id) || id <= 0) throw bad("Id no válido", "Invalid id");
  return id;
}

/** Games added by users have negative ids. */
function gameParam(c: Context, name = "id"): number {
  const id = Number(c.req.param(name));
  if (!Number.isSafeInteger(id) || id === 0) throw bad("Id no válido", "Invalid id");
  return id;
}

/** What a field is called in each language, at the start of a sentence. */
type Name = readonly [es: string, en: string];

function textField(value: unknown, [es, en]: Name, max: number): string {
  const text = value == null ? "" : value;
  if (typeof text !== "string" || text.length > max) throw bad(`${es} admite hasta ${max} caracteres`, `${en} can have up to ${max} characters`);
  return text.trim();
}

function listField(value: unknown, name: Name): string[] {
  const list = value ?? [];
  if (!Array.isArray(list) || list.length > 30) throw bad(`${name[0]} debe ser una lista de hasta 30 textos`, `${name[1]} must be a list of up to 30 texts`);
  return [...new Set(list.map((x) => textField(x, name, 60)).filter(Boolean))];
}

function dateField(value: unknown, [es, en]: Name): string | null {
  if (value == null || value === "") return null;
  if (typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value)) {
    const d = new Date(`${value}T00:00:00Z`);
    if (!Number.isNaN(d.getTime()) && d.toISOString().startsWith(value)) return value;
  }
  throw bad(`${es} debe ser una fecha AAAA-MM-DD válida`, `${en} must be a valid YYYY-MM-DD date`);
}

const oneLine = (value: unknown) => (typeof value === "string" ? value.trim().replace(/\s+/g, " ") : "");

function nameField(value: unknown): string {
  const name = oneLine(value);
  if (!name || name.length > 60) throw bad("La etiqueta debe tener entre 1 y 60 caracteres", "Tags must have 1 to 60 characters");
  return name;
}

export function createApp(db: DatabaseSync, igdb: IgdbClient, opts: { registrationOpen: boolean; version: string }) {
  const store = new GameStore(db, igdb);
  const limiter = new LoginLimiter();
  const app = new Hono<Env>();
  const tooBig = () => {
    throw new ApiError(413, "Los datos enviados son demasiado grandes", "The data sent is too large");
  };
  const jsonLimit = bodyLimit({ maxSize: 64 * 1024, onError: tooBig });
  const coverLimit = bodyLimit({ maxSize: 1024 * 1024, onError: tooBig });

  app.use(compress());
  // Auth uses bearer tokens, never cookies, so any origin (such as the Android app) is fine.
  app.use("/api/*", cors(), (c, next) => (c.req.path.endsWith("/cover") ? coverLimit : jsonLimit)(c, next));

  app.onError((err, c) => {
    if (err instanceof ApiError) return c.json({ error: err.text[langOf(c)] }, err.status);
    if (err instanceof HTTPException) return c.json({ error: err.message }, err.status);
    console.error(err);
    return c.json({ error: langOf(c) === "es" ? "Error interno del servidor" : "Internal server error" }, 500);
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
      throw bad("La contraseña debe tener entre 8 y 200 caracteres", "The password must have 8 to 200 characters");
    }
    return value;
  };

  app.get("/api/health", (c) => c.json({ ok: true, version: opts.version, igdb: igdb.configured }));

  app.post("/api/auth/register", async (c) => {
    const { username, password } = await body(c);
    const anyUser = db.prepare("SELECT 1 FROM users LIMIT 1").get();
    if (anyUser && !opts.registrationOpen) throw new ApiError(403, "El registro está cerrado", "Sign-ups are closed");
    if (typeof username !== "string" || !/^[\p{L}\p{N}_.-]{2,30}$/u.test(username)) {
      throw bad("El usuario debe tener de 2 a 30 letras, números, puntos o guiones", "The username must have 2 to 30 letters, digits, dots or dashes");
    }
    const hash = await hashPassword(passwordField(password));
    const user = transaction(db, () => {
      const row = db
        .prepare("INSERT INTO users (username, password, created_at) VALUES (?, ?, ?) ON CONFLICT DO NOTHING RETURNING id, username")
        .get(username, hash, Date.now()) as unknown as User | undefined;
      if (!row) throw new ApiError(409, "Ese usuario ya existe", "That username is taken");
      const tag = db.prepare("INSERT INTO tags (user_id, name) VALUES (?, ?)");
      for (const name of DEFAULT_TAGS[langOf(c)]) tag.run(row.id, name);
      return { id: row.id, username: row.username };
    });
    return c.json(openSession(user), 201);
  });

  app.post("/api/auth/login", async (c) => {
    const { username, password } = await body(c);
    if (typeof username !== "string" || typeof password !== "string") throw bad("Faltan el usuario o la contraseña", "Username and password are required");
    const key = `${c.env?.incoming?.socket.remoteAddress ?? ""}|${username.toLowerCase()}`;
    if (limiter.blocked(key)) throw new ApiError(429, "Demasiados intentos, prueba más tarde", "Too many attempts, try again later");
    const row = db.prepare("SELECT id, username, password FROM users WHERE username = ?").get(username) as
      | { id: number; username: string; password: string }
      | undefined;
    const ok = await verifyPassword(password, row?.password ?? DUMMY_HASH);
    if (!row || !ok) {
      limiter.fail(key);
      throw new ApiError(401, "Usuario o contraseña incorrectos", "Wrong username or password");
    }
    limiter.reset(key);
    return c.json(openSession({ id: row.id, username: row.username }));
  });

  // Public because <img> cannot send the token; the random name keeps covers from being guessed.
  app.get(`${COVER_PATH}:id`, (c) => {
    const data = store.cover(c.req.param("id"));
    if (!data) throw notFound("Portada no encontrada", "Cover not found");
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
    if (!row) throw new ApiError(401, "No has iniciado sesión", "You are not signed in");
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
      throw new ApiError(403, "La contraseña actual no es correcta", "The current password is wrong");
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
      throw new ApiError(502, "IGDB no está disponible", "IGDB is not available");
    });
    if (!game) throw notFound("Juego no encontrado", "Game not found");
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
      folderIds: (
        db
          .prepare("SELECT f.id FROM folders f JOIN folder_games fg ON fg.folder_id = f.id WHERE f.user_id = ? AND fg.game_id = ?")
          .all(id, game.id) as { id: number }[]
      ).map((r) => r.id),
    } satisfies GameDetail);
  });

  // ---- Games added by users: everyone finds them, only their author changes them ----

  const gameFields = (input: Fields, old?: Game) => {
    const name = "name" in input || !old ? textField(input.name, ["El nombre", "The name"], 200) : old.name;
    if (!name) throw bad("El juego necesita un nombre", "The game needs a name");
    return {
      name,
      summary: "summary" in input ? textField(input.summary, ["La descripción", "The description"], 5000) || null : (old?.summary ?? null),
      releaseDate: "releaseDate" in input ? dateField(input.releaseDate, ["La fecha de lanzamiento", "The release date"]) : (old?.releaseDate ?? null),
      genres: "genres" in input ? listField(input.genres, ["Géneros", "Genres"]) : (old?.genres ?? []),
      platforms: "platforms" in input ? listField(input.platforms, ["Plataformas", "Platforms"]) : (old?.platforms ?? []),
    };
  };

  const requireOwnGame = async (c: Context<Env>) => {
    const game = await requireGame(gameParam(c));
    if (!store.isOwner(game.id, c.get("user").id)) throw new ApiError(403, "Solo quien añadió el juego puede cambiarlo", "Only the user who added the game can change it");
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
    if (jpeg[0] !== 0xff || jpeg[1] !== 0xd8 || jpeg[2] !== 0xff) throw bad("La portada debe ser una imagen JPEG", "The cover must be a JPEG image");
    return c.json(store.setCover(await requireOwnGame(c), jpeg));
  });

  app.delete("/api/games/:id/cover", async (c) => c.json(store.setCover(await requireOwnGame(c), null)));

  app.delete("/api/games/:id", async (c) => {
    if (!store.remove(await requireOwnGame(c), c.get("user").id)) {
      throw new ApiError(409, "Otros usuarios tienen este juego, así que no se puede borrar", "Other users have this game, so it cannot be deleted");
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
    if (!STATUSES.includes(status as Status)) {
      throw bad(`El estado debe ser uno de: ${STATUSES.join(", ")}`, `The status must be one of: ${STATUSES.join(", ")}`);
    }
    const game = await requireGame(gameParam(c));
    setStatus(c.get("user").id, game.id, status as Status);
    return c.body(null, 204);
  });

  app.delete("/api/library/:id", (c) => {
    const { changes } = db.prepare("DELETE FROM library WHERE user_id = ? AND game_id = ?").run(c.get("user").id, gameParam(c));
    if (!changes) throw notFound("El juego no está en tu lista", "The game is not in your list");
    return c.body(null, 204);
  });

  // ---- Playthroughs ----

  const savePlaythrough = (userId: number, gameId: number, input: Fields, existing?: Playthrough): Playthrough => {
    const startedAt = "startedAt" in input ? dateField(input.startedAt, ["La fecha de inicio", "The start date"]) : (existing?.startedAt ?? null);
    const finishedAt = "finishedAt" in input ? dateField(input.finishedAt, ["La fecha de fin", "The end date"]) : (existing?.finishedAt ?? null);
    if (startedAt && finishedAt && finishedAt < startedAt) throw bad("La fecha de fin es anterior a la de inicio", "The end date is before the start date");
    const notes = input.notes ?? existing?.notes ?? "";
    if (typeof notes !== "string" || notes.length > 10_000) throw bad("Las notas admiten hasta 10000 caracteres", "Notes can have up to 10000 characters");
    const tagIds = input.tagIds ?? existing?.tags.map((t) => t.id) ?? [];
    if (!Array.isArray(tagIds) || !tagIds.every((t) => Number.isSafeInteger(t))) throw bad("tagIds debe ser una lista de ids", "tagIds must be a list of ids");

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
        if (!addTag.run(id, tagId, userId, gameId).changes) {
          throw bad(`La etiqueta ${tagId} no se puede usar en este juego`, `Tag ${tagId} cannot be used on this game`);
        }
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
    if (!row) throw notFound("Partida no encontrada", "Playthrough not found");
    const existing = listPlaythroughs(userId, row.game_id).find((p) => p.id === id)!;
    return c.json(savePlaythrough(userId, row.game_id, input, existing));
  });

  app.delete("/api/playthroughs/:id", (c) => {
    const { changes } = db.prepare("DELETE FROM playthroughs WHERE id = ? AND user_id = ?").run(idParam(c), c.get("user").id);
    if (!changes) throw notFound("Partida no encontrada", "Playthrough not found");
    return c.body(null, 204);
  });

  // ---- Tags ----

  app.get("/api/tags", (c) => {
    const rows = db.prepare("SELECT id, name, game_id FROM tags WHERE user_id = ? ORDER BY name").all(c.get("user").id);
    return c.json((rows as unknown as TagRow[]).map(toTag));
  });

  const tagTaken = () => new ApiError(409, "Esa etiqueta ya existe", "That tag already exists");

  app.post("/api/tags", async (c) => {
    const { name, gameId = null } = await body(c);
    const clean = nameField(name);
    if (gameId !== null) {
      if (!Number.isSafeInteger(gameId)) throw bad("Id de juego no válido", "Invalid game id");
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
    if (!tag) throw notFound("Etiqueta no encontrada", "Tag not found");
    if (!db.prepare("UPDATE OR IGNORE tags SET name = ? WHERE id = ?").run(name, id).changes) throw tagTaken();
    return c.json(toTag({ ...tag, name }));
  });

  app.delete("/api/tags/:id", (c) => {
    const { changes } = db.prepare("DELETE FROM tags WHERE id = ? AND user_id = ?").run(idParam(c), c.get("user").id);
    if (!changes) throw notFound("Etiqueta no encontrada", "Tag not found");
    return c.body(null, 204);
  });

  // ---- Folders and collections ----

  /** Folders as `viewer` sees them. `where` is one of the fixed conditions below, never user input. */
  const folders = (viewer: number, where: string, ...params: number[]): Folder[] => {
    const rows = db
      .prepare(
        `SELECT f.id, f.user_id, f.name, f.description, f.public, u.username AS owner,
           count(fg.game_id) AS games, count(l.game_id) AS done
         FROM folders f JOIN users u ON u.id = f.user_id
         LEFT JOIN folder_games fg ON fg.folder_id = f.id
         LEFT JOIN library l ON l.user_id = ? AND l.game_id = fg.game_id AND l.status IN ('played', 'platinum')
         WHERE ${where} GROUP BY f.id ORDER BY f.name, u.username`,
      )
      .all(viewer, ...params) as unknown as FolderRow[];
    const covers = db.prepare(
      `SELECT g.cover FROM folder_games fg JOIN games g ON g.id = fg.game_id
       WHERE fg.folder_id = ? AND g.cover IS NOT NULL ORDER BY g.release_date IS NULL, g.release_date, g.name LIMIT 4`,
    );
    return rows.map((r) => ({
      id: r.id,
      name: r.name,
      description: r.description,
      public: r.public === 1,
      owner: r.owner,
      mine: r.user_id === viewer,
      games: r.games,
      done: r.done,
      covers: (covers.all(r.id) as { cover: string }[]).map((g) => g.cover),
    }));
  };

  /** A folder the user may see: their own, or a public one. Private ones look like they do not exist. */
  const requireFolder = (c: Context<Env>): Folder => {
    const { id } = c.get("user");
    const [folder] = folders(id, "f.id = ? AND (f.public = 1 OR f.user_id = ?)", idParam(c), id);
    if (!folder) throw notFound("Carpeta no encontrada", "Folder not found");
    return folder;
  };

  const requireOwnFolder = (c: Context<Env>): Folder => {
    const folder = requireFolder(c);
    if (!folder.mine) throw new ApiError(403, "Solo quien creó la colección puede cambiarla", "Only the user who made the collection can change it");
    return folder;
  };

  const folderFields = (input: Fields, old?: Folder) => {
    const name = "name" in input || !old ? oneLine(input.name) : old.name;
    if (!name || name.length > 80) throw bad("El nombre de la carpeta debe tener entre 1 y 80 caracteres", "Folder names must have 1 to 80 characters");
    const description = "description" in input ? textField(input.description, ["La descripción", "The description"], 2000) : (old?.description ?? "");
    const isPublic = "public" in input ? input.public : (old?.public ?? false);
    if (typeof isPublic !== "boolean") throw bad("public debe ser true o false", "public must be true or false");
    return [name, description, Number(isPublic)] as const;
  };

  const folderTaken = () => new ApiError(409, "Ya tienes una carpeta con ese nombre", "You already have a folder with that name");
  const touchFolder = (id: number) => db.prepare("UPDATE folders SET updated_at = ? WHERE id = ?").run(Date.now(), id);

  app.get("/api/folders", (c) => c.json(folders(c.get("user").id, "f.user_id = ?", c.get("user").id)));
  app.get("/api/collections", (c) => c.json(folders(c.get("user").id, "f.public = 1")));

  app.get("/api/folders/:id", (c) => {
    const folder = requireFolder(c);
    const rows = db
      .prepare(
        `SELECT g.*, l.status FROM folder_games fg JOIN games g ON g.id = fg.game_id
         LEFT JOIN library l ON l.user_id = ? AND l.game_id = g.id
         WHERE fg.folder_id = ? ORDER BY g.release_date IS NULL, g.release_date, g.name`,
      )
      .all(c.get("user").id, folder.id) as unknown as (GameRow & { status: Status | null })[];
    return c.json({ ...folder, items: rows.map((r) => ({ ...rowToGame(r), status: r.status })) } satisfies FolderDetail);
  });

  app.post("/api/folders", async (c) => {
    const fields = folderFields(await body(c));
    const { id } = c.get("user");
    const row = db
      .prepare("INSERT INTO folders (user_id, name, description, public, updated_at) VALUES (?, ?, ?, ?, ?) ON CONFLICT DO NOTHING RETURNING id")
      .get(id, ...fields, Date.now()) as { id: number } | undefined;
    if (!row) throw folderTaken();
    return c.json(folders(id, "f.id = ?", row.id)[0]!, 201);
  });

  app.patch("/api/folders/:id", async (c) => {
    const input = await body(c);
    const folder = requireOwnFolder(c);
    const { changes } = db
      .prepare("UPDATE OR IGNORE folders SET name = ?, description = ?, public = ?, updated_at = ? WHERE id = ?")
      .run(...folderFields(input, folder), Date.now(), folder.id);
    if (!changes) throw folderTaken();
    return c.json(folders(c.get("user").id, "f.id = ?", folder.id)[0]!);
  });

  app.delete("/api/folders/:id", (c) => {
    db.prepare("DELETE FROM folders WHERE id = ?").run(requireOwnFolder(c).id);
    return c.body(null, 204);
  });

  app.put("/api/folders/:id/games/:game", async (c) => {
    const game = await requireGame(gameParam(c, "game"));
    const folder = requireOwnFolder(c);
    db.prepare("INSERT INTO folder_games (folder_id, game_id) VALUES (?, ?) ON CONFLICT DO NOTHING").run(folder.id, game.id);
    touchFolder(folder.id);
    return c.body(null, 204);
  });

  app.delete("/api/folders/:id/games/:game", (c) => {
    const folder = requireOwnFolder(c);
    const { changes } = db.prepare("DELETE FROM folder_games WHERE folder_id = ? AND game_id = ?").run(folder.id, gameParam(c, "game"));
    if (!changes) throw notFound("El juego no está en la carpeta", "The game is not in the folder");
    touchFolder(folder.id);
    return c.body(null, 204);
  });

  app.all("/api/*", () => {
    throw notFound("No encontrado", "Not found");
  });

  return { app, store };
}
