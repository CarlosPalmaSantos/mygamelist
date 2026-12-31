/** Stand-in for Twitch auth and IGDB, used by the tests and demo.ts. */
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";

const day = (d: string) => Date.parse(d) / 1000;
const game = (id: number, name: string, cover: string, date: string, genres: string[], platforms: string[], summary: string) => ({
  id,
  name,
  summary,
  cover: { image_id: cover },
  first_release_date: day(date),
  genres: genres.map((name) => ({ name })),
  platforms: platforms.map((name) => ({ name })),
});

export const GAMES = [
  game(1103, "Super Metroid", "co5osy", "1994-03-19", ["Platform", "Adventure"], ["SNES"], "Samus returns to Zebes to recover the last Metroid."),
  game(14593, "Hollow Knight", "co93cr", "2017-02-24", ["Platform", "Indie"], ["PC", "Switch"], "Explore the ruined kingdom of Hallownest."),
  game(26226, "Celeste", "co3byy", "2018-01-25", ["Platform", "Indie"], ["PC", "Switch"], "Help Madeline climb Celeste Mountain."),
  game(119133, "Elden Ring", "co4jni", "2022-02-25", ["RPG"], ["PC", "PS5"], "Rise, Tarnished."),
  game(113112, "Hades", "co39vc", "2020-09-17", ["RPG", "Indie"], ["PC", "Switch"], "Hack and slash out of the Underworld."),
  game(1029, "Ocarina of Time", "co3nnx", "1998-11-21", ["Adventure"], ["N64"], "Link travels through time to stop Ganondorf."),
  game(8534, "Ocarina of Time 3D", "co3nny", "2011-06-16", ["Adventure"], ["3DS"], "The adventure, remade for the 3DS."),
];

export function startMockIgdb() {
  const state = { games: GAMES, queries: [] as string[], tokens: 0, revoked: false, down: false };
  const server = createServer(async (req, res) => {
    let body = "";
    for await (const chunk of req) body += chunk;
    const send = (status: number, json: unknown) => {
      res.writeHead(status, { "Content-Type": "application/json" });
      res.end(JSON.stringify(json));
    };
    if (state.down) return send(500, {});
    if (req.url === "/token") {
      state.revoked = false;
      return send(200, { access_token: `token-${++state.tokens}`, expires_in: 5_000_000, token_type: "bearer" });
    }
    if (state.revoked || req.headers.authorization !== `Bearer token-${state.tokens}` || req.headers["client-id"] !== "test-id") {
      return send(401, {});
    }
    state.queries.push(body);
    const text = body.match(/search "([^"]*)"/)?.[1]?.toLowerCase();
    const ids = body.match(/id = \(([\d,]+)\)/)?.[1]?.split(",").map(Number);
    const related = Number(body.match(/remakes = \((\d+)\)/)?.[1]);
    if (related) return send(200, related === 1029 ? [{ id: 1029, remakes: [8534] }] : related === 8534 ? [{ id: 1029, remakes: [8534] }, { id: 8534 }] : []);
    send(200, state.games.filter((g) => (text !== undefined ? g.name.toLowerCase().includes(text) : ids?.includes(g.id))));
  });
  return new Promise<{ url: string; state: typeof state; close(): void }>((resolve) =>
    server.listen(0, "127.0.0.1", () => {
      const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
      resolve({ url, state, close: () => server.close() });
    }),
  );
}
