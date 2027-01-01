import { DatabaseSync } from "node:sqlite";

/** Each entry upgrades the schema by one version; never edit a released one. */
const MIGRATIONS = [
  `
  CREATE TABLE users (
    id INTEGER PRIMARY KEY,
    username TEXT NOT NULL UNIQUE COLLATE NOCASE,
    password TEXT NOT NULL,
    created_at INTEGER NOT NULL
  ) STRICT;

  CREATE TABLE sessions (
    token_hash TEXT PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users ON DELETE CASCADE,
    last_used INTEGER NOT NULL
  ) STRICT, WITHOUT ROWID;
  CREATE INDEX sessions_user ON sessions(user_id);

  -- id is the IGDB id
  CREATE TABLE games (
    id INTEGER PRIMARY KEY,
    name TEXT NOT NULL,
    summary TEXT,
    cover TEXT,
    release_date TEXT,
    genres TEXT NOT NULL,
    platforms TEXT NOT NULL,
    synced_at INTEGER NOT NULL
  ) STRICT;

  CREATE TABLE library (
    user_id INTEGER NOT NULL REFERENCES users ON DELETE CASCADE,
    game_id INTEGER NOT NULL REFERENCES games,
    status TEXT NOT NULL,
    updated_at INTEGER NOT NULL,
    PRIMARY KEY (user_id, game_id)
  ) STRICT, WITHOUT ROWID;
  CREATE INDEX library_game ON library(game_id);

  CREATE TABLE playthroughs (
    id INTEGER PRIMARY KEY,
    user_id INTEGER NOT NULL,
    game_id INTEGER NOT NULL,
    started_at TEXT,
    finished_at TEXT,
    notes TEXT NOT NULL,
    FOREIGN KEY (user_id, game_id) REFERENCES library ON DELETE CASCADE
  ) STRICT;
  CREATE INDEX playthroughs_entry ON playthroughs(user_id, game_id);

  -- game_id NULL: general tag. Otherwise: a challenge of that game.
  CREATE TABLE tags (
    id INTEGER PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users ON DELETE CASCADE,
    game_id INTEGER REFERENCES games,
    name TEXT NOT NULL COLLATE NOCASE
  ) STRICT;
  CREATE UNIQUE INDEX tags_name ON tags(user_id, ifnull(game_id, 0), name);
  CREATE INDEX tags_game ON tags(game_id);

  CREATE TABLE playthrough_tags (
    playthrough_id INTEGER NOT NULL REFERENCES playthroughs ON DELETE CASCADE,
    tag_id INTEGER NOT NULL REFERENCES tags ON DELETE CASCADE,
    PRIMARY KEY (playthrough_id, tag_id)
  ) STRICT, WITHOUT ROWID;
  CREATE INDEX playthrough_tags_tag ON playthrough_tags(tag_id);
  `,
  `
  -- Games added by users have negative ids, which IGDB never uses.
  ALTER TABLE games ADD COLUMN created_by INTEGER REFERENCES users ON DELETE SET NULL;

  -- JPEG covers of those games
  CREATE TABLE covers (
    id TEXT PRIMARY KEY,
    data BLOB NOT NULL
  ) STRICT;
  `,
  `
  -- A user's folder of games. Public ones are the "collections" everyone on the server sees.
  CREATE TABLE folders (
    id INTEGER PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users ON DELETE CASCADE,
    name TEXT NOT NULL COLLATE NOCASE,
    description TEXT NOT NULL,
    public INTEGER NOT NULL,
    updated_at INTEGER NOT NULL,
    UNIQUE (user_id, name)
  ) STRICT;

  -- Independent of the library: a saga can list games its owner does not have.
  CREATE TABLE folder_games (
    folder_id INTEGER NOT NULL REFERENCES folders ON DELETE CASCADE,
    game_id INTEGER NOT NULL REFERENCES games,
    PRIMARY KEY (folder_id, game_id)
  ) STRICT, WITHOUT ROWID;
  CREATE INDEX folder_games_game ON folder_games(game_id);
  `,
  `
  -- Folders are now only a private way to organise one's own list; collections are shared by everyone.
  ALTER TABLE users ADD COLUMN admin INTEGER NOT NULL DEFAULT 0;
  UPDATE users SET admin = 1 WHERE id = (SELECT id FROM users ORDER BY created_at, id LIMIT 1);

  CREATE TABLE collections (
    id INTEGER PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users ON DELETE CASCADE,
    name TEXT NOT NULL COLLATE NOCASE,
    description TEXT NOT NULL,
    updated_at INTEGER NOT NULL,
    UNIQUE (user_id, name)
  ) STRICT;

  CREATE TABLE collection_games (
    collection_id INTEGER NOT NULL REFERENCES collections ON DELETE CASCADE,
    game_id INTEGER NOT NULL REFERENCES games,
    position INTEGER NOT NULL,
    PRIMARY KEY (collection_id, game_id)
  ) STRICT, WITHOUT ROWID;
  CREATE INDEX collection_games_game ON collection_games(game_id);

  CREATE TABLE collection_follows (
    user_id INTEGER NOT NULL REFERENCES users ON DELETE CASCADE,
    collection_id INTEGER NOT NULL REFERENCES collections ON DELETE CASCADE,
    PRIMARY KEY (user_id, collection_id)
  ) STRICT, WITHOUT ROWID;

  -- changes is a CollectionChanges as JSON; status is pending, accepted or rejected.
  CREATE TABLE proposals (
    id INTEGER PRIMARY KEY,
    collection_id INTEGER NOT NULL REFERENCES collections ON DELETE CASCADE,
    user_id INTEGER NOT NULL REFERENCES users ON DELETE CASCADE,
    changes TEXT NOT NULL,
    note TEXT NOT NULL,
    status TEXT NOT NULL,
    created_at INTEGER NOT NULL
  ) STRICT;
  CREATE INDEX proposals_collection ON proposals(collection_id);

  -- The public folders of 1.3 become collections, in the order they were shown.
  INSERT INTO collections SELECT id, user_id, name, description, updated_at FROM folders WHERE public = 1;
  INSERT INTO collection_games
    SELECT fg.folder_id, fg.game_id, row_number() OVER (PARTITION BY fg.folder_id ORDER BY g.release_date IS NULL, g.release_date, g.name)
    FROM folder_games fg JOIN folders f ON f.id = fg.folder_id JOIN games g ON g.id = fg.game_id WHERE f.public = 1;
  DELETE FROM folders WHERE public = 1;
  ALTER TABLE folders DROP COLUMN public;
  `,
  `
  ALTER TABLE collection_games ADD COLUMN secondary INTEGER NOT NULL DEFAULT 0;

  -- Other ways to play through a collection, each with the games it picks.
  CREATE TABLE collection_orders (
    id INTEGER PRIMARY KEY,
    collection_id INTEGER NOT NULL REFERENCES collections ON DELETE CASCADE,
    name TEXT NOT NULL COLLATE NOCASE,
    UNIQUE (collection_id, name)
  ) STRICT;

  -- Kept a subset of the collection's games by the server.
  CREATE TABLE order_games (
    order_id INTEGER NOT NULL REFERENCES collection_orders ON DELETE CASCADE,
    game_id INTEGER NOT NULL,
    position INTEGER NOT NULL,
    PRIMARY KEY (order_id, game_id)
  ) STRICT, WITHOUT ROWID;
  `,
  `
  -- Other ways to play a game of a collection (remakes, remasters), sharing its place. game_id is the collection's.
  CREATE TABLE collection_versions (
    collection_id INTEGER NOT NULL REFERENCES collections ON DELETE CASCADE,
    game_id INTEGER NOT NULL,
    version_id INTEGER NOT NULL REFERENCES games,
    position INTEGER NOT NULL,
    PRIMARY KEY (collection_id, version_id)
  ) STRICT, WITHOUT ROWID;
  CREATE INDEX collection_versions_version ON collection_versions(version_id);

  -- The version each user picked to see.
  CREATE TABLE version_choices (
    user_id INTEGER NOT NULL REFERENCES users ON DELETE CASCADE,
    collection_id INTEGER NOT NULL REFERENCES collections ON DELETE CASCADE,
    game_id INTEGER NOT NULL,
    version_id INTEGER NOT NULL,
    PRIMARY KEY (user_id, collection_id, game_id)
  ) STRICT, WITHOUT ROWID;
  `,
  `
  -- A row means the user is playing through the collection, in one of its orders or by release date (NULL).
  CREATE TABLE collection_runs (
    user_id INTEGER NOT NULL REFERENCES users ON DELETE CASCADE,
    collection_id INTEGER NOT NULL REFERENCES collections ON DELETE CASCADE,
    order_id INTEGER REFERENCES collection_orders ON DELETE SET NULL,
    secondary INTEGER NOT NULL,
    PRIMARY KEY (user_id, collection_id)
  ) STRICT, WITHOUT ROWID;

  -- Games the user will not play on their way through a collection.
  CREATE TABLE collection_skips (
    user_id INTEGER NOT NULL REFERENCES users ON DELETE CASCADE,
    collection_id INTEGER NOT NULL REFERENCES collections ON DELETE CASCADE,
    game_id INTEGER NOT NULL,
    PRIMARY KEY (user_id, collection_id, game_id)
  ) STRICT, WITHOUT ROWID;

  -- Collections are now listed by release date. Those sorted by hand keep that as an order of its own.
  INSERT OR IGNORE INTO collection_orders (collection_id, name)
    SELECT DISTINCT collection_id, 'Orden anterior' FROM (
      SELECT cg.collection_id,
        row_number() OVER (PARTITION BY cg.collection_id ORDER BY cg.position) AS hand,
        row_number() OVER (PARTITION BY cg.collection_id ORDER BY g.release_date IS NULL, g.release_date, g.name) AS dated
      FROM collection_games cg JOIN games g ON g.id = cg.game_id
    ) WHERE hand <> dated;
  INSERT OR IGNORE INTO order_games (order_id, game_id, position)
    SELECT o.id, cg.game_id, cg.position FROM collection_orders o JOIN collection_games cg ON cg.collection_id = o.collection_id
    WHERE o.name = 'Orden anterior';
  `,
];

/** `version` stops at an older schema, to test upgrading from it. */
export function openDb(path: string, version = MIGRATIONS.length): DatabaseSync {
  const db = new DatabaseSync(path);
  db.exec("PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 3000;");
  const { user_version } = db.prepare("PRAGMA user_version").get() as { user_version: number };
  for (let v = user_version; v < version; v++) {
    transaction(db, () => db.exec(`${MIGRATIONS[v]}; PRAGMA user_version = ${v + 1};`));
  }
  return db;
}

export function transaction<T>(db: DatabaseSync, fn: () => T): T {
  db.exec("BEGIN IMMEDIATE");
  try {
    const result = fn();
    db.exec("COMMIT");
    return result;
  } catch (e) {
    db.exec("ROLLBACK");
    throw e;
  }
}
