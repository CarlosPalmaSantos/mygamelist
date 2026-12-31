/** Runs the server against a mock IGDB with a separate database, to try the apps without keys. */
import { startMockIgdb } from "./mock-igdb.ts";

const { url } = await startMockIgdb();
Object.assign(process.env, {
  IGDB_CLIENT_ID: "test-id",
  IGDB_CLIENT_SECRET: "x",
  IGDB_API_URL: url,
  IGDB_TOKEN_URL: `${url}/token`,
  DATA_DIR: "data/demo",
});
await import("../src/main.ts");
