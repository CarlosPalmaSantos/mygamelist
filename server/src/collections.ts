import type { DatabaseSync } from "node:sqlite";
import type { Collection, CollectionChanges, CollectionDetail, CollectionItem, CollectionOrder, Game, OrderChange, Proposal, Status } from "@mygamelist/shared";
import type { Context, Hono } from "hono";
import type { Env } from "./app.ts";
import { transaction } from "./db.ts";
import { type GameRow, type GameStore, rowToGame } from "./games.ts";
import { ApiError, bad, body, type Fields, gameParam, idParam, notFound, oneLine, textField } from "./http.ts";

const MAX_GAMES = 500;
const MAX_ORDERS = 10;
const MAX_VERSIONS = 10;
/** True when the viewer finished the game of this place, or any other version of it. */
const DONE = `EXISTS (SELECT 1 FROM library l WHERE l.user_id = :viewer AND l.status IN ('played', 'platinum') AND (l.game_id = cg.game_id
  OR l.game_id IN (SELECT version_id FROM collection_versions v WHERE v.collection_id = cg.collection_id AND v.game_id = cg.game_id)))`;
/** Per user and collection, so one person cannot bury its owner in proposals. */
const MAX_PENDING = 10;

type CollectionRow = Omit<Collection, "mine" | "canEdit" | "following" | "covers" | "playing" | "next"> & { user_id: number; following: number; playing: number };
/** Collections list their games by release date, undated ones last. */
const BY_DATE = "g.release_date IS NULL, g.release_date, g.name";
const finished = (status: Status | null) => status === "played" || status === "platinum";
type ProposalRow = { id: number; user_id: number; author: string; changes: string; note: string; status: Proposal["status"]; created_at: number };

const tooManyOrders = () => bad(`Una colección admite hasta ${MAX_ORDERS} órdenes`, `A collection can have up to ${MAX_ORDERS} orders`);
const orderTaken = () => new ApiError(409, "La colección ya tiene un orden con ese nombre", "The collection already has an order with that name");
const taken = () => new ApiError(409, "Ya hay una colección de ese autor con ese nombre", "Its author already has a collection with that name");

export function collectionRoutes(app: Hono<Env>, db: DatabaseSync, store: GameStore, requireGame: (id: number) => Promise<Game>) {
  /** Collections as `viewer` sees them, the followed ones first. */
  const list = (viewer: Env["Variables"]["user"], id?: number): Collection[] => {
    const rows = db
      .prepare(
        `SELECT c.id, c.user_id, c.name, c.description, u.username AS owner,
           EXISTS (SELECT 1 FROM collection_follows f WHERE f.collection_id = c.id AND f.user_id = :viewer) AS following,
           EXISTS (SELECT 1 FROM collection_runs r WHERE r.collection_id = c.id AND r.user_id = :viewer) AS playing,
           count(CASE WHEN cg.secondary = 0 THEN 1 END) AS games,
           count(CASE WHEN cg.secondary = 0 AND ${DONE} THEN 1 END) AS done,
           count(CASE WHEN cg.secondary = 1 THEN 1 END) AS extras,
           count(CASE WHEN cg.secondary = 1 AND ${DONE} THEN 1 END) AS extrasDone,
           (SELECT count(*) FROM proposals p WHERE p.collection_id = c.id AND p.status = 'pending'
              AND (c.user_id = :viewer OR :admin)) AS pending
         FROM collections c JOIN users u ON u.id = c.user_id
         LEFT JOIN collection_games cg ON cg.collection_id = c.id
         WHERE :id IS NULL OR c.id = :id
         GROUP BY c.id ORDER BY playing DESC, following DESC, c.name, u.username`,
      )
      .all({ viewer: viewer.id, admin: Number(viewer.admin), id: id ?? null }) as unknown as CollectionRow[];
    const covers = db.prepare(
      `SELECT g.cover FROM collection_games cg JOIN games g ON g.id = cg.game_id
       WHERE cg.collection_id = ? AND g.cover IS NOT NULL ORDER BY cg.secondary, ${BY_DATE} LIMIT 4`,
    );
    return rows.map(({ user_id, following, playing, ...r }) => ({
      ...r,
      playing: playing === 1,
      next: playing === 1 ? nextGame(viewer.id, r.id) : null,
      mine: user_id === viewer.id,
      canEdit: user_id === viewer.id || viewer.admin,
      following: following === 1,
      covers: (covers.all(r.id) as { cover: string }[]).map((g) => g.cover),
    }));
  };

  const one = (c: Context<Env>): Collection => {
    const [collection] = list(c.get("user"), idParam(c));
    if (!collection) throw notFound("Colección no encontrada", "Collection not found");
    return collection;
  };

  const requireEditable = (c: Context<Env>): Collection => {
    const collection = one(c);
    if (!collection.canEdit) {
      throw new ApiError(403, "Solo su autor o un administrador pueden cambiarla; puedes proponer el cambio", "Only its author or an administrator can change it; you can propose the change");
    }
    return collection;
  };

  const gameIds = (collectionId: number) =>
    (db.prepare(`SELECT cg.game_id FROM collection_games cg JOIN games g ON g.id = cg.game_id WHERE cg.collection_id = ? ORDER BY ${BY_DATE}`).all(collectionId) as { game_id: number }[]).map((r) => r.game_id);

  const secondaryIds = (collectionId: number) =>
    new Set((db.prepare("SELECT game_id FROM collection_games WHERE collection_id = ? AND secondary = 1").all(collectionId) as { game_id: number }[]).map((r) => r.game_id));

  const orders = (collectionId: number): CollectionOrder[] => {
    const games = db.prepare("SELECT game_id FROM order_games WHERE order_id = ? ORDER BY position");
    return (db.prepare("SELECT id, name FROM collection_orders WHERE collection_id = ? ORDER BY id").all(collectionId) as { id: number; name: string }[]).map((o) => ({
      ...o,
      games: (games.all(o.id) as { game_id: number }[]).map((r) => r.game_id),
    }));
  };

  /** The other versions of each game of the collection that has some. */
  const versions = (collectionId: number) => {
    const rows = db.prepare("SELECT game_id, version_id FROM collection_versions WHERE collection_id = ? ORDER BY position").all(collectionId) as { game_id: number; version_id: number }[];
    const byGame = new Map<number, number[]>();
    for (const r of rows) byGame.set(r.game_id, [...(byGame.get(r.game_id) ?? []), r.version_id]);
    return byGame;
  };

  /** The games of a collection as one user sees them, with their way through it. */
  const progress = (userId: number, collectionId: number) => {
    const rows = db
      .prepare(
        `SELECT g.*, l.status, cg.secondary FROM collection_games cg JOIN games g ON g.id = cg.game_id
         LEFT JOIN library l ON l.user_id = ? AND l.game_id = g.id
         WHERE cg.collection_id = ? ORDER BY ${BY_DATE}`,
      )
      .all(userId, collectionId) as unknown as (GameRow & { status: Status | null; secondary: number })[];
    const others = versions(collectionId);
    const game = db.prepare("SELECT g.*, l.status FROM games g LEFT JOIN library l ON l.user_id = ? AND l.game_id = g.id WHERE g.id = ?");
    const mine = (sql: string) => db.prepare(`${sql} WHERE user_id = ? AND collection_id = ?`).all(userId, collectionId);
    const choices = new Map((mine("SELECT game_id, version_id FROM version_choices") as { game_id: number; version_id: number }[]).map((r) => [r.game_id, r.version_id]));
    const skips = new Set((mine("SELECT game_id FROM collection_skips") as { game_id: number }[]).map((r) => r.game_id));
    const items = rows.map((r): CollectionItem => {
      const alternatives = (others.get(r.id) ?? []).map((id) => {
        const row = game.get(userId, id) as unknown as GameRow & { status: Status | null };
        return { ...rowToGame(row), status: row.status };
      });
      const all = [{ id: r.id, status: r.status }, ...alternatives];
      const picked = all.find((g) => g.id === choices.get(r.id));
      // Without a pick: one they finished, else one in their list, else the collection's own.
      const own = all.find((g) => finished(g.status)) ?? all.find((g) => g.status);
      return {
        ...rowToGame(r),
        status: r.status,
        secondary: r.secondary === 1,
        versions: alternatives,
        shown: (picked ?? own ?? all[0]!).id,
        chosen: picked !== undefined,
        skipped: skips.has(r.id),
      };
    });

    const row = (mine("SELECT order_id, secondary FROM collection_runs") as { order_id: number | null; secondary: number }[])[0];
    const run = row ? { order: row.order_id, secondary: row.secondary === 1 } : null;
    let upcoming: number[] = [];
    if (run) {
      const sequence = orders(collectionId).find((o) => o.id === run.order)?.games ?? items.map((i) => i.id);
      upcoming = sequence
        .filter((id) => {
          const item = items.find((i) => i.id === id);
          return item && !item.skipped && (run.secondary || !item.secondary) && ![item, ...item.versions].some((g) => finished(g.status));
        })
        .slice(0, 2);
    }
    return { items, run, upcoming };
  };

  const nextGame = (userId: number, collectionId: number): Collection["next"] => {
    const { items, upcoming } = progress(userId, collectionId);
    const item = items.find((i) => i.id === upcoming[0]);
    if (!item) return null;
    const shown = item.versions.find((v) => v.id === item.shown) ?? item;
    return { id: shown.id, name: shown.name };
  };

  const nameField = (value: unknown) => {
    const name = oneLine(value);
    if (!name || name.length > 80) throw bad("El nombre de la colección debe tener entre 1 y 80 caracteres", "Collection names must have 1 to 80 characters");
    return name;
  };

  const idsField = (value: unknown): number[] => {
    const ids = value ?? [];
    if (!Array.isArray(ids) || ids.length > MAX_GAMES || !ids.every((x) => Number.isSafeInteger(x) && x !== 0)) {
      throw bad("Lista de juegos no válida", "Invalid list of games");
    }
    return [...new Set(ids as number[])];
  };

  /** `after` holds the games the collection will have. */
  const ordersFields = (input: unknown, current: CollectionOrder[], after: number[]): OrderChange[] => {
    const list = input ?? [];
    if (!Array.isArray(list) || list.length > 2 * MAX_ORDERS || !list.every((o) => o && typeof o === "object")) {
      throw bad("Órdenes no válidos", "Invalid orders");
    }
    const changes: OrderChange[] = [];
    const names = new Map<number | symbol, string>(current.map((o) => [o.id, o.name.toLowerCase()]));
    for (const entry of list as Fields[]) {
      const old = current.find((o) => o.id === entry.id);
      if (entry.id !== undefined && !old) throw notFound("Ese orden ya no existe", "That order no longer exists");
      if (old && entry.delete === true) {
        names.delete(old.id);
        changes.push({ id: old.id, delete: true });
        continue;
      }
      const change: OrderChange = old ? { id: old.id } : {};
      if ("name" in entry || !old) {
        const name = oneLine(entry.name);
        if (!name || name.length > 60) throw bad("El nombre del orden debe tener entre 1 y 60 caracteres", "Order names must have 1 to 60 characters");
        if (name !== old?.name) change.name = name;
      }
      if ("games" in entry || !old) {
        const games = idsField(entry.games).filter((id) => after.includes(id));
        if (!games.length) throw bad("Un orden necesita al menos un juego de la colección", "An order needs at least one of the collection's games");
        if (games.join() !== old?.games.join()) change.games = games;
      }
      if (change.name === undefined && !change.games) continue;
      if (change.name !== undefined) names.set(old?.id ?? Symbol(), change.name.toLowerCase());
      changes.push(change);
    }
    if (names.size > MAX_ORDERS) throw tooManyOrders();
    if (new Set(names.values()).size < names.size) throw orderTaken();
    return changes;
  };

  /** `after` holds the games the collection will have. */
  const versionsFields = async (input: unknown, current: Map<number, number[]>, after: number[]) => {
    const list = input ?? [];
    if (!Array.isArray(list) || list.length > MAX_GAMES || !list.every((v) => v && typeof v === "object")) {
      throw bad("Versiones no válidas", "Invalid versions");
    }
    const result = new Map([...current].filter(([game]) => after.includes(game)));
    const changes: NonNullable<CollectionChanges["versions"]> = [];
    for (const entry of list as Fields[]) {
      const game = entry.game as number;
      if (!after.includes(game)) throw bad("Ese juego no está en la colección", "That game is not in the collection");
      const alternatives = idsField(entry.alternatives);
      if (alternatives.length > MAX_VERSIONS) throw bad(`Un juego admite hasta ${MAX_VERSIONS} versiones`, `A game can have up to ${MAX_VERSIONS} other versions`);
      for (const id of alternatives) await requireGame(id);
      if (alternatives.join() === (current.get(game) ?? []).join()) continue;
      result.set(game, alternatives);
      changes.push({ game, alternatives });
    }
    const all = changes.flatMap((c) => c.alternatives);
    const others = [...result].filter(([game]) => !changes.some((c) => c.game === game)).flatMap(([, ids]) => ids);
    if (all.some((id) => after.includes(id)) || new Set([...all, ...others]).size < all.length + others.length) {
      throw bad("Cada juego solo puede estar una vez en la colección, contando las versiones", "A game can only be in the collection once, versions included");
    }
    return changes;
  };

  /** Checks a CollectionChanges and drops whatever would change nothing. */
  const changesFields = async (input: Fields, collection?: Collection): Promise<CollectionChanges> => {
    const changes: CollectionChanges = {};
    const current = collection ? gameIds(collection.id) : [];
    if ("name" in input || !collection) {
      const name = nameField(input.name);
      if (name !== collection?.name) changes.name = name;
    }
    if ("description" in input) {
      const description = textField(input.description, ["La descripción", "The description"], 2000);
      if (description !== (collection?.description ?? "")) changes.description = description;
    }
    const add = idsField(input.add).filter((id) => !current.includes(id));
    for (const id of add) await requireGame(id);
    const remove = idsField(input.remove).filter((id) => current.includes(id));
    if (current.length + add.length - remove.length > MAX_GAMES) throw bad(`Una colección admite hasta ${MAX_GAMES} juegos`, `A collection can have up to ${MAX_GAMES} games`);
    if (add.length) changes.add = add;
    if (remove.length) changes.remove = remove;
    const after = [...current.filter((id) => !remove.includes(id)), ...add];
    const extras = collection ? secondaryIds(collection.id) : new Set<number>();
    const secondary = idsField(input.secondary).filter((id) => after.includes(id) && !extras.has(id));
    const main = idsField(input.main).filter((id) => after.includes(id) && extras.has(id));
    if (secondary.length) changes.secondary = secondary;
    if (main.length) changes.main = main;
    const orderChanges = ordersFields(input.orders, collection ? orders(collection.id) : [], after);
    if (orderChanges.length) changes.orders = orderChanges;
    const versionChanges = await versionsFields(input.versions, collection ? versions(collection.id) : new Map(), after);
    if (versionChanges.length) changes.versions = versionChanges;
    return changes;
  };

  /** Applies changes that passed changesFields, maybe long ago: games may have come or gone since. */
  const apply = (collectionId: number, changes: CollectionChanges) => {
    const set = db.prepare("UPDATE OR IGNORE collections SET name = ifnull(?, name), description = ifnull(?, description), updated_at = ? WHERE id = ?");
    if (!set.run(changes.name ?? null, changes.description ?? null, Date.now(), collectionId).changes) throw taken();
    const before = gameIds(collectionId);
    let ids = before.filter((id) => !changes.remove?.includes(id));
    const exists = db.prepare("SELECT 1 FROM games WHERE id = ?");
    ids.push(...(changes.add ?? []).filter((id) => !ids.includes(id) && exists.get(id)));
    if (ids.length > MAX_GAMES) throw bad(`Una colección admite hasta ${MAX_GAMES} juegos`, `A collection can have up to ${MAX_GAMES} games`);
    const extras = secondaryIds(collectionId);
    for (const id of changes.secondary ?? []) extras.add(id);
    for (const id of changes.main ?? []) extras.delete(id);
    db.prepare("DELETE FROM collection_games WHERE collection_id = ?").run(collectionId);
    const insert = db.prepare("INSERT INTO collection_games (collection_id, game_id, position, secondary) VALUES (?, ?, ?, ?)");
    ids.forEach((id, i) => insert.run(collectionId, id, i + 1, Number(extras.has(id))));
    // A game that becomes a version of another leaves its place in the orders to that one.
    const replace = db.prepare("UPDATE OR IGNORE order_games SET game_id = ? WHERE game_id = ? AND order_id IN (SELECT id FROM collection_orders WHERE collection_id = ?)");
    for (const { game, alternatives } of changes.versions ?? []) {
      for (const id of alternatives) if (before.includes(id) && !ids.includes(id) && ids.includes(game)) replace.run(game, id, collectionId);
    }
    applyOrders(collectionId, changes.orders ?? [], ids);
    applyVersions(collectionId, changes.versions ?? [], ids);
  };

  const applyVersions = (collectionId: number, changes: NonNullable<CollectionChanges["versions"]>, ids: number[]) => {
    const insert = db.prepare("INSERT OR IGNORE INTO collection_versions (collection_id, game_id, version_id, position) VALUES (?, ?, ?, ?)");
    const clear = db.prepare("DELETE FROM collection_versions WHERE collection_id = ? AND game_id = ?");
    const exists = db.prepare("SELECT 1 FROM games WHERE id = ?");
    for (const { game } of changes) clear.run(collectionId, game);
    for (const { game, alternatives } of changes) {
      // A proposal may name games that have left since, or that now have a place of their own.
      if (ids.includes(game)) alternatives.filter((id) => !ids.includes(id) && exists.get(id)).forEach((id, i) => insert.run(collectionId, game, id, i + 1));
    }
    // Versions go with their game, and a game with a place of its own is no longer a version of another.
    db.prepare(
      `DELETE FROM collection_versions WHERE collection_id = :id AND (game_id NOT IN (SELECT game_id FROM collection_games WHERE collection_id = :id)
       OR version_id IN (SELECT game_id FROM collection_games WHERE collection_id = :id))`,
    ).run({ id: collectionId });
  };

  const applyOrders = (collectionId: number, changes: OrderChange[], ids: number[]) => {
    const insert = db.prepare("INSERT INTO order_games (order_id, game_id, position) VALUES (?, ?, ?)");
    for (const change of changes) {
      let id = change.id;
      if (id !== undefined && change.delete) {
        db.prepare("DELETE FROM collection_orders WHERE id = ? AND collection_id = ?").run(id, collectionId);
        continue;
      }
      if (id === undefined) {
        const row = db.prepare("INSERT INTO collection_orders (collection_id, name) VALUES (?, ?) ON CONFLICT DO NOTHING RETURNING id").get(collectionId, change.name!) as { id: number } | undefined;
        if (!row) throw orderTaken();
        id = row.id;
      } else {
        // It may have been deleted since it was proposed.
        if (!db.prepare("SELECT 1 FROM collection_orders WHERE id = ? AND collection_id = ?").get(id, collectionId)) continue;
        if (change.name !== undefined && !db.prepare("UPDATE OR IGNORE collection_orders SET name = ? WHERE id = ?").run(change.name, id).changes) throw orderTaken();
      }
      if (change.games) {
        db.prepare("DELETE FROM order_games WHERE order_id = ?").run(id);
        change.games.filter((game) => ids.includes(game)).forEach((game, i) => insert.run(id, game, i + 1));
      }
    }
    // Games that left the collection leave its orders, and an order without games goes with them.
    db.prepare(
      `DELETE FROM order_games WHERE order_id IN (SELECT id FROM collection_orders WHERE collection_id = :id)
       AND game_id NOT IN (SELECT game_id FROM collection_games WHERE collection_id = :id)`,
    ).run({ id: collectionId });
    db.prepare("DELETE FROM collection_orders WHERE collection_id = ? AND id NOT IN (SELECT order_id FROM order_games)").run(collectionId);
    if (orders(collectionId).length > MAX_ORDERS) throw tooManyOrders();
  };

  const proposals = (viewer: Env["Variables"]["user"], collection: Collection): Proposal[] => {
    const rows = db
      .prepare(
        `SELECT p.*, u.username AS author FROM proposals p JOIN users u ON u.id = p.user_id
         WHERE p.collection_id = ? AND (p.user_id = ? OR (p.status = 'pending' AND ?)) ORDER BY p.id DESC`,
      )
      .all(collection.id, viewer.id, Number(collection.canEdit)) as unknown as ProposalRow[];
    const game = db.prepare("SELECT * FROM games WHERE id = ?");
    return rows.map((r) => {
      const changes = JSON.parse(r.changes) as CollectionChanges;
      const { add = [], remove = [], secondary = [], main = [] } = changes;
      const versioned = (changes.versions ?? []).flatMap((v) => [v.game, ...v.alternatives]);
      const ids = new Set([...add, ...remove, ...secondary, ...main, ...(changes.orders ?? []).flatMap((o) => o.games ?? []), ...versioned]);
      return {
        id: r.id,
        author: r.author,
        mine: r.user_id === viewer.id,
        changes,
        games: [...ids].flatMap((id) => {
          const row = game.get(id) as unknown as GameRow | undefined;
          return row ? [rowToGame(row)] : [];
        }),
        note: r.note,
        status: r.status,
        createdAt: r.created_at,
      };
    });
  };

  app.get("/api/collections", (c) => c.json(list(c.get("user"))));

  app.get("/api/collections/:id", (c) => {
    const collection = one(c);
    const user = c.get("user");
    return c.json({ ...collection, ...progress(user.id, collection.id), orders: orders(collection.id), proposals: proposals(user, collection) } satisfies CollectionDetail);
  });

  /** Picks which version of a game the user sees; null goes back to choosing by their list. */
  app.put("/api/collections/:id/versions/:game", async (c) => {
    const { version } = await body(c);
    const collection = one(c);
    const game = gameParam(c, "game");
    const userId = c.get("user").id;
    if (!gameIds(collection.id).includes(game)) throw notFound("Ese juego no está en la colección", "That game is not in the collection");
    if (version === null) {
      db.prepare("DELETE FROM version_choices WHERE user_id = ? AND collection_id = ? AND game_id = ?").run(userId, collection.id, game);
    } else {
      if (version !== game && !versions(collection.id).get(game)?.includes(version as number)) throw bad("Esa versión no está en la colección", "That version is not in the collection");
      db.prepare("INSERT OR REPLACE INTO version_choices (user_id, collection_id, game_id, version_id) VALUES (?, ?, ?, ?)").run(userId, collection.id, game, version as number);
    }
    return c.body(null, 204);
  });

  app.post("/api/collections", async (c) => {
    const { name, description, add, secondary, orders, versions } = await body(c);
    const changes = await changesFields({ name, description, add, secondary, orders, versions });
    const user = c.get("user");
    const id = transaction(db, () => {
      const row = db
        .prepare("INSERT INTO collections (user_id, name, description, updated_at) VALUES (?, ?, '', ?) ON CONFLICT DO NOTHING RETURNING id")
        .get(user.id, changes.name!, Date.now()) as { id: number } | undefined;
      if (!row) throw taken();
      apply(row.id, changes);
      return row.id;
    });
    return c.json(list(user, id)[0]!, 201);
  });

  app.patch("/api/collections/:id", async (c) => {
    const input = await body(c);
    const collection = requireEditable(c);
    const changes = await changesFields(input, collection);
    transaction(db, () => apply(collection.id, changes));
    return c.json(list(c.get("user"), collection.id)[0]!);
  });

  app.delete("/api/collections/:id", (c) => {
    db.prepare("DELETE FROM collections WHERE id = ?").run(requireEditable(c).id);
    return c.body(null, 204);
  });

  app.put("/api/collections/:id/follow", (c) => {
    db.prepare("INSERT INTO collection_follows (user_id, collection_id) VALUES (?, ?) ON CONFLICT DO NOTHING").run(c.get("user").id, one(c).id);
    return c.body(null, 204);
  });

  app.delete("/api/collections/:id/follow", (c) => {
    db.prepare("DELETE FROM collection_follows WHERE user_id = ? AND collection_id = ?").run(c.get("user").id, one(c).id);
    return c.body(null, 204);
  });

  /** Starts playing through the collection, or changes how. Playing it follows it too. */
  app.put("/api/collections/:id/run", async (c) => {
    const { order = null, secondary = true } = await body(c);
    const collection = one(c);
    const userId = c.get("user").id;
    if (order !== null && !orders(collection.id).some((o) => o.id === order)) throw bad("Ese orden ya no existe", "That order no longer exists");
    if (typeof secondary !== "boolean") throw bad("Petición no válida", "Invalid request");
    transaction(db, () => {
      db.prepare("INSERT OR REPLACE INTO collection_runs (user_id, collection_id, order_id, secondary) VALUES (?, ?, ?, ?)").run(userId, collection.id, order as number | null, Number(secondary));
      db.prepare("INSERT INTO collection_follows (user_id, collection_id) VALUES (?, ?) ON CONFLICT DO NOTHING").run(userId, collection.id);
    });
    return c.body(null, 204);
  });

  app.delete("/api/collections/:id/run", (c) => {
    db.prepare("DELETE FROM collection_runs WHERE user_id = ? AND collection_id = ?").run(c.get("user").id, one(c).id);
    return c.body(null, 204);
  });

  const skip = (on: boolean) => (c: Context<Env>) => {
    const collection = one(c);
    const game = gameParam(c, "game");
    if (!gameIds(collection.id).includes(game)) throw notFound("Ese juego no está en la colección", "That game is not in the collection");
    const sql = on
      ? "INSERT INTO collection_skips (user_id, collection_id, game_id) VALUES (?, ?, ?) ON CONFLICT DO NOTHING"
      : "DELETE FROM collection_skips WHERE user_id = ? AND collection_id = ? AND game_id = ?";
    db.prepare(sql).run(c.get("user").id, collection.id, game);
    return c.body(null, 204);
  };
  app.put("/api/collections/:id/skips/:game", skip(true));
  app.delete("/api/collections/:id/skips/:game", skip(false));

  app.post("/api/collections/:id/proposals", async (c) => {
    const input = await body(c);
    const collection = one(c);
    const userId = c.get("user").id;
    const changes = await changesFields(input, collection);
    if (!Object.keys(changes).length) throw bad("La propuesta no cambia nada", "The proposal changes nothing");
    const note = textField(input.note, ["El comentario", "The comment"], 500);
    const { n } = db.prepare("SELECT count(*) AS n FROM proposals WHERE collection_id = ? AND user_id = ? AND status = 'pending'").get(collection.id, userId) as { n: number };
    if (n >= MAX_PENDING) throw new ApiError(409, "Ya tienes demasiadas propuestas pendientes en esta colección", "You already have too many pending proposals for this collection");
    db.prepare("INSERT INTO proposals (collection_id, user_id, changes, note, status, created_at) VALUES (?, ?, ?, ?, 'pending', ?)").run(
      collection.id,
      userId,
      JSON.stringify(changes),
      note,
      Date.now(),
    );
    return c.body(null, 204);
  });

  const proposal = (c: Context<Env>, collection: Collection): ProposalRow => {
    const row = db.prepare("SELECT * FROM proposals WHERE id = ? AND collection_id = ?").get(gameParam(c, "proposal"), collection.id) as unknown as ProposalRow | undefined;
    if (!row) throw notFound("Propuesta no encontrada", "Proposal not found");
    return row;
  };

  const resolve = (accept: boolean) => (c: Context<Env>) => {
    const collection = requireEditable(c);
    const row = proposal(c, collection);
    if (row.status !== "pending") throw new ApiError(409, "Esa propuesta ya está resuelta", "That proposal was already decided");
    transaction(db, () => {
      if (accept) apply(collection.id, JSON.parse(row.changes));
      db.prepare("UPDATE proposals SET status = ? WHERE id = ?").run(accept ? "accepted" : "rejected", row.id);
    });
    return c.body(null, 204);
  };
  app.post("/api/collections/:id/proposals/:proposal/accept", resolve(true));
  app.post("/api/collections/:id/proposals/:proposal/reject", resolve(false));

  /** Its author withdraws a pending proposal, or clears away a decided one. */
  app.delete("/api/collections/:id/proposals/:proposal", (c) => {
    const row = proposal(c, one(c));
    if (row.user_id !== c.get("user").id) throw new ApiError(403, "Solo quien la hizo puede retirarla", "Only the user who made it can withdraw it");
    db.prepare("DELETE FROM proposals WHERE id = ?").run(row.id);
    return c.body(null, 204);
  });
}
