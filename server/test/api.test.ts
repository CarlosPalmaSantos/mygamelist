import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, beforeEach, test } from "node:test";
import type { AuthResponse, Game, GameDetail, LibraryEntry, Playthrough, SearchResult, Tag } from "@mygamelist/shared";
import { createApp } from "../src/app.ts";
import { openDb } from "../src/db.ts";
import { IgdbClient } from "../src/igdb.ts";
import { GAMES, startMockIgdb } from "./mock-igdb.ts";

const mock = await startMockIgdb();
after(() => mock.close());

const METROID = 1103;
const HADES = 113112;

function setup(opts: { registrationOpen?: boolean; igdb?: boolean } = {}) {
  const db = openDb(":memory:");
  const keys = opts.igdb === false ? "" : "test-id";
  const igdb = new IgdbClient({ clientId: keys, clientSecret: keys, apiUrl: mock.url, tokenUrl: `${mock.url}/token` });
  const { app, store } = createApp(db, igdb, { registrationOpen: opts.registrationOpen ?? true, version: "test" });
  const call = async <T = any>(method: string, path: string, body?: unknown, token?: string) => {
    const res = await app.request(path, {
      method,
      headers: { "Content-Type": "application/json", ...(token && { Authorization: `Bearer ${token}` }) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await res.text();
    return { status: res.status, json: (text ? JSON.parse(text) : null) as T };
  };
  const register = async (username: string) => {
    const { status, json } = await call<AuthResponse>("POST", "/api/auth/register", { username, password: "password1" });
    assert.equal(status, 201);
    return <T = any>(method: string, path: string, body?: unknown) => call<T>(method, path, body, json.token);
  };
  return { app, db, store, call, register };
}

beforeEach(() => {
  mock.state.games = GAMES;
  mock.state.queries = [];
  mock.state.down = false;
});

test("register, login, logout and wrong credentials", async () => {
  const { call, register } = setup();
  const ana = await register("Ana");
  assert.equal((await ana("GET", "/api/me")).json.username, "Ana");
  assert.equal((await call("POST", "/api/auth/register", { username: "ana", password: "password1" })).status, 409);
  assert.equal((await call("POST", "/api/auth/register", { username: "bob", password: "short" })).status, 400);
  assert.equal((await call("POST", "/api/auth/login", { username: "ana", password: "nope" })).status, 401);
  assert.equal((await call("POST", "/api/auth/login", { username: "ghost", password: "nope" })).status, 401);
  assert.equal((await call("POST", "/api/auth/login", { username: "ANA", password: "password1" })).status, 200);
  assert.equal((await call("GET", "/api/library")).status, 401);
  assert.equal((await ana("POST", "/api/auth/logout")).status, 204);
  assert.equal((await ana("GET", "/api/me")).status, 401);
});

test("login is blocked after repeated failures", async () => {
  const { call, register } = setup();
  await register("ana");
  for (let i = 0; i < 10; i++) await call("POST", "/api/auth/login", { username: "ana", password: "wrong" });
  assert.equal((await call("POST", "/api/auth/login", { username: "ana", password: "password1" })).status, 429);
});

test("changing the password signs out other sessions", async () => {
  const { call, register } = setup();
  const ana = await register("ana");
  const other = (await call("POST", "/api/auth/login", { username: "ana", password: "password1" })).json.token;
  assert.equal((await ana("PUT", "/api/auth/password", { current: "bad", password: "password2" })).status, 403);
  assert.equal((await ana("PUT", "/api/auth/password", { current: "password1", password: "password2" })).status, 204);
  assert.equal((await ana("GET", "/api/me")).status, 200);
  assert.equal((await call("GET", "/api/me", undefined, other)).status, 401);
});

test("closed registration still allows the first user", async () => {
  const { call, register } = setup({ registrationOpen: false });
  await register("ana");
  assert.equal((await call("POST", "/api/auth/register", { username: "bob", password: "password1" })).status, 403);
});

test("search syncs games from IGDB, caches, and survives a revoked token", async () => {
  const { register } = setup();
  const ana = await register("ana");
  const { json } = await ana<SearchResult>("GET", "/api/games/search?q=metroid");
  assert.equal(json.source, "igdb");
  assert.deepEqual(json.games[0], {
    id: METROID,
    name: "Super Metroid",
    summary: "Samus returns to Zebes to recover the last Metroid.",
    cover: "co5osy",
    releaseDate: "1994-03-19",
    genres: ["Platform", "Adventure"],
    platforms: ["SNES"],
    status: null,
  });
  await ana("GET", "/api/games/search?q=Metroid");
  assert.equal(mock.state.queries.length, 1);
  mock.state.revoked = true;
  assert.equal((await ana<SearchResult>("GET", "/api/games/search?q=hades")).json.source, "igdb");
});

test("search text cannot break out of the IGDB query", async () => {
  const { register } = setup();
  const ana = await register("ana");
  await ana("GET", `/api/games/search?q=${encodeURIComponent('x"; where id = 1; "')}`);
  assert.match(mock.state.queries[0]!, /^search "x\s+where id = 1"; fields /);
});

test("search falls back to local games when IGDB is down or has no keys", async () => {
  const { register } = setup();
  const ana = await register("ana");
  await ana("GET", "/api/games/search?q=hades");
  mock.state.down = true;
  const { json } = await ana<SearchResult>("GET", "/api/games/search?q=ade");
  assert.equal(json.source, "local");
  assert.deepEqual(json.games.map((g) => g.name), ["Hades"]);
  assert.equal((await ana("GET", "/api/games/26226")).status, 502);

  const offline = await setup({ igdb: false }).register("ana");
  assert.deepEqual((await offline("GET", "/api/games/search?q=hades")).json, { source: "local", games: [] });
});

test("every status can be set, and lists are private to each user", async () => {
  const { register } = setup();
  const ana = await register("ana");
  const bob = await register("bob");
  for (const status of ["pending", "paused", "dropped", "playing", "played", "platinum"]) {
    assert.equal((await ana("PUT", `/api/library/${METROID}`, { status })).status, 204);
    assert.equal((await ana<LibraryEntry[]>("GET", "/api/library")).json[0]!.status, status);
  }
  assert.equal((await ana("PUT", `/api/library/${METROID}`, { status: "nope" })).status, 400);
  assert.equal((await ana("PUT", "/api/library/999", { status: "played" })).status, 404);
  assert.deepEqual((await bob("GET", "/api/library")).json, []);
  assert.equal((await bob<GameDetail>("GET", `/api/games/${METROID}`)).json.status, null);
  assert.equal((await ana("DELETE", `/api/library/${METROID}`)).status, 204);
  assert.deepEqual((await ana("GET", "/api/library")).json, []);
});

test("replays with general tags and game challenges", async () => {
  const { register } = setup();
  const ana = await register("ana");
  const { json: tags } = await ana<Tag[]>("GET", "/api/tags");
  assert.deepEqual(tags.map((t) => t.name).sort(), ["Archipelago", "Difícil", "Randomizado"]);
  const random = tags.find((t) => t.name === "Randomizado")!.id;
  const { json: lowPercent } = await ana<Tag>("POST", "/api/tags", { name: " Low%  run ", gameId: METROID });
  assert.equal(lowPercent.name, "Low% run");
  assert.equal((await ana("POST", "/api/tags", { name: "low% RUN", gameId: METROID })).status, 409);

  const first = await ana<Playthrough>("POST", `/api/games/${METROID}/playthroughs`, { startedAt: "2024-01-01", finishedAt: "2024-01-05" });
  assert.equal(first.status, 201);
  const replay = await ana<Playthrough>("POST", `/api/games/${METROID}/playthroughs`, {
    startedAt: "2025-01-01",
    tagIds: [random, lowPercent.id],
    notes: "Sin morir",
  });
  assert.deepEqual(replay.json.tags.map((t) => t.name), ["Low% run", "Randomizado"]);

  let { json: detail } = await ana<GameDetail>("GET", `/api/games/${METROID}`);
  assert.equal(detail.status, "played");
  assert.equal(detail.playthroughs.length, 2);
  assert.equal(detail.availableTags[0]!.name, "Low% run");

  // A partial update keeps the other fields.
  const patched = await ana<Playthrough>("PATCH", `/api/playthroughs/${replay.json.id}`, { finishedAt: "2025-02-01" });
  assert.equal(patched.json.notes, "Sin morir");
  assert.equal(patched.json.tags.length, 2);
  assert.equal((await ana("PATCH", `/api/playthroughs/${replay.json.id}`, { finishedAt: "2020-01-01" })).status, 400);
  assert.equal((await ana("PATCH", `/api/playthroughs/${replay.json.id}`, { finishedAt: "2025-02-30" })).status, 400);

  // A challenge only fits its own game, and a rejected tag saves nothing.
  assert.equal((await ana("POST", `/api/games/${HADES}/playthroughs`, { tagIds: [lowPercent.id] })).status, 400);
  assert.equal((await ana<GameDetail>("GET", `/api/games/${HADES}`)).json.status, null);

  const { json: library } = await ana<LibraryEntry[]>("GET", "/api/library");
  assert.equal(library[0]!.playthroughs, 2);
  assert.deepEqual(library[0]!.tags.map((t) => t.name), ["Low% run", "Randomizado"]);

  assert.equal((await ana("PATCH", `/api/tags/${lowPercent.id}`, { name: "Any%" })).json.name, "Any%");
  assert.equal((await ana("DELETE", `/api/tags/${random}`)).status, 204);
  assert.equal((await ana("DELETE", `/api/playthroughs/${first.json.id}`)).status, 204);
  detail = (await ana<GameDetail>("GET", `/api/games/${METROID}`)).json;
  assert.deepEqual(detail.playthroughs.map((p) => p.tags.map((t) => t.name)), [["Any%"]]);
});

test("users cannot touch each other's playthroughs or tags", async () => {
  const { register } = setup();
  const ana = await register("ana");
  const bob = await register("bob");
  const tag = (await ana<Tag>("POST", "/api/tags", { name: "Mío" })).json;
  const run = (await ana<Playthrough>("POST", `/api/games/${HADES}/playthroughs`, { tagIds: [tag.id] })).json;
  assert.equal((await bob("PATCH", `/api/playthroughs/${run.id}`, { notes: "x" })).status, 404);
  assert.equal((await bob("DELETE", `/api/playthroughs/${run.id}`)).status, 404);
  assert.equal((await bob("PATCH", `/api/tags/${tag.id}`, { name: "x" })).status, 404);
  assert.equal((await bob("DELETE", `/api/tags/${tag.id}`)).status, 404);
  assert.equal((await bob("POST", `/api/games/${HADES}/playthroughs`, { tagIds: [tag.id] })).status, 400);
});

test("starting a pending game marks it as playing", async () => {
  const { register } = setup();
  const ana = await register("ana");
  await ana("PUT", `/api/library/${HADES}`, { status: "pending" });
  await ana("POST", `/api/games/${HADES}/playthroughs`, { startedAt: "2025-01-01" });
  assert.equal((await ana<GameDetail>("GET", `/api/games/${HADES}`)).json.status, "playing");
});

test("sync refreshes stale library games and forgets unused ones", async () => {
  const { register, store, db } = setup();
  const ana = await register("ana");
  await ana("GET", "/api/games/search?q=celeste");
  await ana("PUT", `/api/library/${HADES}`, { status: "played" });
  assert.equal(await store.sync(), 0);
  mock.state.games = GAMES.map((g) => ({ ...g, name: `${g.name} (updated)` }));
  assert.equal(await store.sync(Date.now() + 40 * 86_400_000), 1);
  const names = db.prepare("SELECT name FROM games").all().map((r) => r.name);
  assert.deepEqual(names, ["Hades (updated)"]);
});

test("any user can add games, and only their author changes them", async () => {
  const { register, store, call } = setup();
  const ana = await register("ana");
  const bob = await register("bob");
  assert.equal((await ana("POST", "/api/games", { name: "  " })).status, 400);
  assert.equal((await ana("POST", "/api/games", { name: "x", genres: "RPG" })).status, 400);
  assert.equal((await call("POST", "/api/games", { name: "x" })).status, 401);
  const { status, json: game } = await ana<Game>("POST", "/api/games", { name: "Metroid casero", releaseDate: "2020-05-01", platforms: ["PC", "PC", " "] });
  assert.equal(status, 201);
  assert.ok(game.id < 0);
  assert.deepEqual(game.platforms, ["PC"]);
  const second = (await bob<Game>("POST", "/api/games", { name: "Otro" })).json;
  assert.notEqual(second.id, game.id);

  // Everyone finds it next to the IGDB results, also when they come from the cache.
  for (let i = 0; i < 2; i++) {
    const { json } = await bob<SearchResult>("GET", "/api/games/search?q=metroid");
    assert.deepEqual(json.games.map((g) => g.name), ["Metroid casero", "Super Metroid"]);
  }
  mock.state.down = true;
  assert.equal((await bob<SearchResult>("GET", "/api/games/search?q=metroid")).json.games.length, 2);
  mock.state.down = false;

  assert.equal((await ana<GameDetail>("GET", `/api/games/${game.id}`)).json.editable, true);
  assert.equal((await bob<GameDetail>("GET", `/api/games/${game.id}`)).json.editable, false);
  assert.equal((await ana<GameDetail>("GET", `/api/games/${METROID}`)).json.editable, false);
  for (const [method, path] of [["PATCH", ""], ["DELETE", ""], ["DELETE", "/cover"]] as const) {
    assert.equal((await bob(method, `/api/games/${game.id}${path}`, method === "PATCH" ? { name: "x" } : undefined)).status, 403);
    assert.equal((await ana(method, `/api/games/${METROID}${path}`, method === "PATCH" ? { name: "x" } : undefined)).status, 403);
  }
  const edited = await ana<Game>("PATCH", `/api/games/${game.id}`, { name: "AM2R" });
  assert.equal(edited.json.releaseDate, "2020-05-01");

  // It takes statuses, challenges and replays like any other game.
  assert.equal((await bob("PUT", `/api/library/${game.id}`, { status: "played" })).status, 204);
  const tag = (await bob<Tag>("POST", "/api/tags", { name: "Low%", gameId: game.id })).json;
  assert.equal((await bob("POST", `/api/games/${game.id}/playthroughs`, { tagIds: [tag.id] })).status, 201);

  // The IGDB sync neither asks for it nor forgets it.
  mock.state.queries = [];
  await store.sync(Date.now() + 90 * 86_400_000);
  assert.equal(mock.state.queries.length, 0);
  assert.equal((await ana("GET", `/api/games/${game.id}`)).status, 200);
  assert.equal((await bob("GET", `/api/games/${second.id}`)).status, 200);

  // Deleting must not take it away from someone else.
  assert.equal((await ana("DELETE", `/api/games/${game.id}`)).status, 409);
  await bob("DELETE", `/api/library/${game.id}`);
  assert.equal((await ana("DELETE", `/api/games/${game.id}`)).status, 409); // bob's challenge
  await bob("DELETE", `/api/tags/${tag.id}`);
  await ana("PUT", `/api/library/${game.id}`, { status: "played" });
  assert.equal((await ana("DELETE", `/api/games/${game.id}`)).status, 204);
  assert.equal((await ana("GET", `/api/games/${game.id}`)).status, 404);
});

test("covers of added games", async () => {
  const { app, db, call } = setup();
  const { token } = (await call<AuthResponse>("POST", "/api/auth/register", { username: "ana", password: "password1" })).json;
  const game = (await call<Game>("POST", "/api/games", { name: "Casero" }, token)).json;
  const upload = (data: Uint8Array<ArrayBuffer>) =>
    app.request(`/api/games/${game.id}/cover`, { method: "PUT", body: data, headers: { Authorization: `Bearer ${token}` } });
  const jpeg = new Uint8Array(200_000);
  jpeg.set([0xff, 0xd8, 0xff]);

  assert.equal((await upload(new TextEncoder().encode("<svg/>"))).status, 400);
  assert.equal((await upload(new Uint8Array(2_000_000))).status, 413);
  const first = (await (await upload(jpeg)).json()) as Game;
  const res = await app.request(first.cover!);
  assert.equal(res.headers.get("content-type"), "image/jpeg");
  assert.deepEqual(new Uint8Array(await res.arrayBuffer()), jpeg);

  const second = (await (await upload(jpeg)).json()) as Game;
  assert.equal((await app.request(first.cover!)).status, 404);
  assert.equal((await call<Game>("PATCH", `/api/games/${game.id}`, { name: "Nuevo" }, token)).json.cover, second.cover);
  await call("DELETE", `/api/games/${game.id}`, undefined, token);
  assert.equal(db.prepare("SELECT count(*) AS n FROM covers").get()!.n, 0);
});

test("errors and starting tags follow the client's language", async () => {
  const { app } = setup();
  const post = (path: string, body: unknown, lang?: string) =>
    app.request(path, { method: "POST", body: JSON.stringify(body), headers: lang ? { "Accept-Language": lang } : {} });
  const error = async (lang?: string) => ((await (await post("/api/auth/login", { username: "x", password: "y" }, lang)).json()) as { error: string }).error;
  assert.equal(await error(), "Usuario o contraseña incorrectos");
  assert.equal(await error("es-MX,es;q=0.9,en;q=0.8"), "Usuario o contraseña incorrectos");
  assert.equal(await error("fr, en-GB;q=0.8"), "Wrong username or password");

  const { token } = (await (await post("/api/auth/register", { username: "ann", password: "password1" }, "en")).json()) as AuthResponse;
  const tags = (await (await app.request("/api/tags", { headers: { Authorization: `Bearer ${token}` } })).json()) as Tag[];
  assert.deepEqual(tags.map((t) => t.name), ["Archipelago", "Hard", "Randomized"]);
});

test("folders are private and hold only games of one's list", async () => {
  const { register } = setup();
  const ana = await register("ana");
  const bob = await register("bob");
  const folder = (await bob("POST", "/api/folders", { name: "  Para   verano " })).json;
  assert.equal(folder.name, "Para verano");
  assert.equal((await bob("POST", "/api/folders", { name: "para verano" })).status, 409);
  assert.equal((await bob("PUT", `/api/folders/${folder.id}/games/${METROID}`)).status, 400);

  await bob("PUT", `/api/library/${METROID}`, { status: "pending" });
  assert.equal((await bob("PUT", `/api/folders/${folder.id}/games/${METROID}`)).status, 204);
  assert.deepEqual((await bob("GET", `/api/games/${METROID}`)).json.folderIds, [folder.id]);
  // Not even an administrator sees it.
  assert.deepEqual((await ana("GET", "/api/folders")).json, []);
  assert.equal((await ana("GET", `/api/folders/${folder.id}`)).status, 404);

  // Out of the list, out of sight; back again with a status.
  await bob("DELETE", `/api/library/${METROID}`);
  assert.equal((await bob("GET", `/api/folders/${folder.id}`)).json.games, 0);
  await bob("PUT", `/api/library/${METROID}`, { status: "played" });
  const seen = (await bob("GET", `/api/folders/${folder.id}`)).json;
  assert.deepEqual([seen.games, seen.done, seen.items.length], [1, 1, 1]);
});

test("collections are shared, ordered and followed", async () => {
  const { register, store } = setup();
  await register("admin");
  const ana = await register("ana");
  const bob = await register("bob");
  const saga = (await ana("POST", "/api/collections", { name: "Saga", add: [METROID, HADES] })).json;
  assert.deepEqual([saga.games, saga.mine, saga.canEdit], [2, true, true]);
  const order = async () => (await bob("GET", `/api/collections/${saga.id}`)).json.items.map((g: Game) => g.id);
  assert.deepEqual(await order(), [METROID, HADES]);

  await bob("PUT", `/api/library/${METROID}`, { status: "platinum" });
  assert.equal((await bob("PUT", `/api/collections/${saga.id}/follow`)).status, 204);
  const [seen] = (await bob("GET", "/api/collections")).json;
  assert.deepEqual([seen.following, seen.done, seen.canEdit, seen.owner], [true, 1, false, "ana"]);
  assert.equal((await bob("PATCH", `/api/collections/${saga.id}`, { name: "mine" })).status, 403);
  assert.equal((await bob("DELETE", `/api/collections/${saga.id}`)).status, 403);
  assert.deepEqual((await bob("GET", `/api/games/${METROID}`)).json.collections, [{ id: saga.id, name: "Saga" }]);

  await store.sync(Date.now() + 60 * 86_400_000);
  assert.equal((await ana("GET", `/api/collections/${saga.id}`)).json.games, 2);
});

test("anyone proposes changes; the author or an administrator decides", async () => {
  const { register } = setup();
  const admin = await register("admin");
  const ana = await register("ana");
  const bob = await register("bob");
  const { id } = (await ana("POST", "/api/collections", { name: "Saga", add: [METROID] })).json;
  const url = `/api/collections/${id}`;

  assert.equal((await bob("POST", `${url}/proposals`, { name: "Saga", add: [METROID] })).status, 400);
  assert.equal((await bob("POST", `${url}/proposals`, { add: [HADES], name: "Mejor", note: "falta" })).status, 204);
  assert.equal((await ana("GET", "/api/collections")).json[0].pending, 1);
  assert.equal((await bob("GET", "/api/collections")).json[0].pending, 0);
  const [proposal] = (await ana("GET", url)).json.proposals;
  assert.deepEqual([proposal.author, proposal.note, proposal.status], ["bob", "falta", "pending"]);
  assert.equal((await bob("POST", `${url}/proposals/${proposal.id}/accept`)).status, 403);
  assert.equal((await ana("GET", url)).json.games, 1);

  assert.equal((await admin("POST", `${url}/proposals/${proposal.id}/accept`)).status, 204);
  assert.equal((await ana("POST", `${url}/proposals/${proposal.id}/reject`)).status, 409);
  const after = (await bob("GET", url)).json;
  assert.equal(after.name, "Mejor");
  assert.deepEqual(after.items.map((g: Game) => g.id), [METROID, HADES]);
  assert.equal(after.proposals[0].status, "accepted");
  assert.equal((await ana("DELETE", `${url}/proposals/${proposal.id}`)).status, 403);
  assert.equal((await bob("DELETE", `${url}/proposals/${proposal.id}`)).status, 204);

  await bob("POST", `${url}/proposals`, { remove: [HADES] });
  const [second] = (await ana("GET", url)).json.proposals;
  assert.equal((await ana("POST", `${url}/proposals/${second.id}/reject`)).status, 204);
  assert.equal((await ana("GET", url)).json.games, 2);
});

test("the first account is administrator and names others", async () => {
  const { register } = setup();
  const admin = await register("admin");
  const bob = await register("bob");
  assert.equal((await admin("GET", "/api/me")).json.admin, true);
  assert.equal((await bob("GET", "/api/me")).json.admin, false);
  assert.equal((await bob("GET", "/api/users")).status, 403);
  const [first, second] = (await admin("GET", "/api/users")).json;
  assert.equal((await bob("PATCH", `/api/users/${second.id}`, { admin: true })).status, 403);
  assert.equal((await admin("PATCH", `/api/users/${first.id}`, { admin: false })).status, 409);
  assert.equal((await admin("PATCH", `/api/users/${second.id}`, { admin: true })).status, 204);
  assert.equal((await bob("PATCH", `/api/users/${first.id}`, { admin: false })).status, 204);
  assert.equal((await admin("GET", "/api/users")).status, 403);
});

test("public folders from 1.3 become collections", async () => {
  const path = join(mkdtempSync(join(tmpdir(), "mgl-")), "old.db");
  const old = openDb(path, 3);
  old.exec(`
    INSERT INTO users (id, username, password, created_at) VALUES (1, 'ana', 'x', 1), (2, 'bob', 'x', 2);
    INSERT INTO games (id, name, release_date, genres, platforms, synced_at) VALUES (1, 'B', '2002-01-01', '[]', '[]', 0), (2, 'A', '2001-01-01', '[]', '[]', 0);
    INSERT INTO folders VALUES (1, 2, 'Saga', '', 1, 0), (2, 2, 'Mia', '', 0, 0);
    INSERT INTO folder_games VALUES (1, 1), (1, 2), (2, 1);
  `);
  old.close();
  const db = openDb(path);
  const rows = (sql: string) => db.prepare(sql).all().map((r) => Object.values(r));
  assert.deepEqual(rows("SELECT username, admin FROM users ORDER BY id"), [["ana", 1], ["bob", 0]]);
  assert.deepEqual(rows("SELECT id, name FROM folders"), [[2, "Mia"]]);
  assert.deepEqual(rows("SELECT id, name FROM collections"), [[1, "Saga"]]);
  assert.deepEqual(rows("SELECT game_id, position FROM collection_games ORDER BY position"), [[2, 1], [1, 2]]);
  db.close();
});

test("an added game in someone else's collection cannot be deleted", async () => {
  const { register } = setup();
  const ana = await register("ana");
  const bob = await register("bob");
  const game = (await ana("POST", "/api/games", { name: "Casero" })).json;
  const collection = (await bob("POST", "/api/collections", { name: "Raros", add: [game.id] })).json;
  assert.equal((await ana("DELETE", `/api/games/${game.id}`)).status, 409);
  await bob("PATCH", `/api/collections/${collection.id}`, { remove: [game.id] });
  assert.equal((await ana("DELETE", `/api/games/${game.id}`)).status, 204);
});

test("collections have main and secondary games, and several orders", async () => {
  const { register } = setup();
  const ana = await register("ana");
  const bob = await register("bob");
  const { id } = (
    await ana("POST", "/api/collections", { name: "Saga", add: [METROID, HADES], secondary: [HADES], orders: [{ name: "Cronológico", games: [HADES, METROID] }] })
  ).json;
  const url = `/api/collections/${id}`;
  await ana("PUT", `/api/library/${HADES}`, { status: "played" });
  let detail = (await ana("GET", url)).json;
  assert.deepEqual([detail.games, detail.done, detail.extras, detail.extrasDone], [1, 0, 1, 1]);
  assert.deepEqual(detail.items.map((g: { secondary: boolean }) => g.secondary), [false, true]);
  const [first] = detail.orders;
  assert.deepEqual([first.name, first.games], ["Cronológico", [HADES, METROID]]);

  assert.equal((await ana("PATCH", url, { orders: [{ name: "cronológico", games: [METROID] }] })).status, 409);
  assert.equal((await ana("PATCH", url, { orders: [{ name: "Vacío", games: [] }] })).status, 400);
  assert.equal((await bob("POST", `${url}/proposals`, { orders: [{ id: first.id, name: "Cronológico", games: [HADES, METROID] }] })).status, 400);

  // Proposals may arrive after what they change is gone.
  await bob("POST", `${url}/proposals`, { main: [HADES], orders: [{ id: first.id, name: "Historia" }, { name: "Corto", games: [METROID] }] });
  await ana("PATCH", url, { orders: [{ id: first.id, delete: true }] });
  const [proposal] = (await ana("GET", url)).json.proposals;
  assert.equal((await ana("POST", `${url}/proposals/${proposal.id}/accept`)).status, 204);
  detail = (await ana("GET", url)).json;
  assert.deepEqual([detail.games, detail.extras, detail.orders.map((o: { name: string }) => o.name)], [2, 0, ["Corto"]]);

  await ana("PATCH", url, { remove: [METROID] });
  assert.deepEqual((await ana("GET", url)).json.orders, []);
});

test("a game of a collection can have other versions, and any of them completes it", async () => {
  const { register, store } = setup();
  const ana = await register("ana");
  const bob = await register("bob");
  const [OOT, OOT3D] = [1029, 8534];
  assert.deepEqual((await ana("GET", `/api/games/${OOT}/versions`)).json.map((g: Game) => g.id), [OOT3D]);
  assert.deepEqual((await ana("GET", `/api/games/${OOT3D}/versions`)).json.map((g: Game) => g.id), [OOT]);

  const { id } = (await ana("POST", "/api/collections", { name: "Zelda", add: [OOT], versions: [{ game: OOT, alternatives: [OOT3D] }] })).json;
  const url = `/api/collections/${id}`;
  const slot = async (as = bob) => (await as("GET", url)).json.items[0];
  assert.deepEqual([(await slot()).shown, (await slot()).chosen], [OOT, false]);

  await bob("PUT", `/api/library/${OOT3D}`, { status: "played" });
  assert.equal((await slot()).shown, OOT3D);
  assert.equal((await bob("GET", url)).json.done, 1);
  assert.equal((await ana("GET", url)).json.done, 0);
  assert.equal((await bob("PUT", `${url}/versions/${OOT}`, { version: OOT })).status, 204);
  assert.deepEqual([(await slot()).shown, (await slot()).chosen, (await slot(ana)).chosen], [OOT, true, false]);
  assert.equal((await bob("PUT", `${url}/versions/${OOT}`, { version: HADES })).status, 400);
  await bob("PUT", `${url}/versions/${OOT}`, { version: null });
  assert.equal((await slot()).shown, OOT3D);
  assert.deepEqual((await bob("GET", `/api/games/${OOT3D}`)).json.collections, [{ id, name: "Zelda" }]);

  // Once per collection, versions included.
  assert.equal((await ana("PATCH", url, { add: [HADES], versions: [{ game: HADES, alternatives: [OOT3D] }] })).status, 400);
  assert.equal((await ana("PATCH", url, { versions: [{ game: OOT, alternatives: [OOT] }] })).status, 400);
  await store.sync(Date.now() + 60 * 86_400_000);
  assert.equal((await slot()).versions.length, 1);

  // Given a place of its own, it stops being a version.
  await ana("PATCH", url, { add: [OOT3D] });
  assert.deepEqual((await bob("GET", url)).json.items.map((g: { versions: unknown[] }) => g.versions.length), [0, 0]);
});

test("playing through a collection says what comes next, and games can be skipped", async () => {
  const { register } = setup();
  const ana = await register("ana");
  const [CELESTE, HOLLOW] = [26226, 14593];
  const { id } = (
    await ana("POST", "/api/collections", { name: "Saga", add: [HADES, CELESTE, METROID, HOLLOW], secondary: [HOLLOW], orders: [{ name: "Raro", games: [HADES, METROID] }] })
  ).json;
  const url = `/api/collections/${id}`;
  const get = async () => (await ana("GET", url)).json;
  let detail = await get();
  assert.deepEqual(detail.items.map((g: Game) => g.id), [METROID, HOLLOW, CELESTE, HADES], "by release date");
  assert.deepEqual([detail.run, detail.upcoming], [null, []]);

  assert.equal((await ana("PUT", `${url}/run`, {})).status, 204);
  assert.deepEqual((await get()).upcoming, [METROID, HOLLOW]);
  await ana("PUT", `${url}/run`, { secondary: false });
  await ana("PUT", `${url}/skips/${CELESTE}`);
  assert.deepEqual((await get()).upcoming, [METROID, HADES]);
  await ana("PUT", `/api/library/${METROID}`, { status: "played" });
  const [listed] = (await ana("GET", "/api/collections")).json;
  assert.deepEqual([listed.playing, listed.following, listed.next.id], [true, true, HADES]);
  await ana("DELETE", `${url}/skips/${CELESTE}`);
  assert.deepEqual((await get()).upcoming, [CELESTE, HADES]);

  const order = (await get()).orders[0].id;
  await ana("PUT", `${url}/run`, { order });
  assert.deepEqual((await get()).upcoming, [HADES]);
  await ana("PATCH", url, { orders: [{ id: order, delete: true }] });
  detail = await get();
  assert.deepEqual([detail.run.order, detail.upcoming], [null, [HOLLOW, CELESTE]]);

  // A game turned into a version of another leaves its place in the orders to it.
  await ana("PATCH", url, { orders: [{ name: "Uno", games: [CELESTE] }] });
  await ana("PATCH", url, { remove: [CELESTE], versions: [{ game: HADES, alternatives: [CELESTE] }] });
  assert.deepEqual((await get()).orders[0].games, [HADES]);

  await ana("DELETE", `${url}/run`);
  assert.equal((await get()).run, null);
});

test("collections sorted by hand keep that order when listed by date", () => {
  const path = join(mkdtempSync(join(tmpdir(), "mgl-")), "old.db");
  const old = openDb(path, 6);
  old.exec(`
    INSERT INTO users (id, username, password, created_at) VALUES (1, 'ana', 'x', 1);
    INSERT INTO games (id, name, release_date, genres, platforms, synced_at) VALUES (1, 'Old', '1990-01-01', '[]', '[]', 0), (2, 'New', '2000-01-01', '[]', '[]', 0);
    INSERT INTO collections VALUES (1, 1, 'Hand', '', 0), (2, 1, 'Dated', '', 0);
    INSERT INTO collection_games VALUES (1, 2, 1, 0), (1, 1, 2, 0), (2, 1, 1, 0), (2, 2, 2, 0);
  `);
  old.close();
  const db = openDb(path);
  const rows = (sql: string) => db.prepare(sql).all().map((r) => Object.values(r));
  assert.deepEqual(rows("SELECT collection_id, name FROM collection_orders"), [[1, "Orden anterior"]]);
  assert.deepEqual(rows("SELECT game_id FROM order_games ORDER BY position"), [[2], [1]]);
  db.close();
});
