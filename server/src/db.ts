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
];

export function openDb(path: string): DatabaseSync {
  const db = new DatabaseSync(path);
  db.exec("PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 3000;");
  const { user_version } = db.prepare("PRAGMA user_version").get() as { user_version: number };
  for (let v = user_version; v < MIGRATIONS.length; v++) {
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
