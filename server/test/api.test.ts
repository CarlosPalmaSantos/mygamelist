import assert from "node:assert/strict";
import { after, beforeEach, test } from "node:test";
import type { AuthResponse, GameDetail, LibraryEntry, Playthrough, SearchResult, Tag } from "@mygamelist/shared";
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
  const { app, store } = createApp(db, igdb, { registrationOpen: opts.registrationOpen ?? true });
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
  return { db, store, call, register };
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
