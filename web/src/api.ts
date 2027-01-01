import type {
  AuthResponse,
  Collection,
  CollectionChanges,
  CollectionDetail,
  CollectionRun,
  Folder,
  FolderDetail,
  FolderInput,
  Game,
  GameDetail,
  GameInput,
  LibraryEntry,
  Playthrough,
  PlaythroughInput,
  SearchResult,
  Status,
  Tag,
  User,
} from "@mygamelist/shared";
import { getLang, messages } from "./i18n.ts";

interface Session {
  /** Empty when the server that hosts the web client is used. */
  server: string;
  token: string;
  user: User;
}

const SESSION_KEY = "session";
const SERVER_KEY = "server";

let session: Session | null = JSON.parse(localStorage.getItem(SESSION_KEY) ?? "null");
const listeners = new Set<() => void>();

export const getSession = () => session;
export const lastServer = () => localStorage.getItem(SERVER_KEY) ?? "";
export const onSessionChange = (fn: () => void) => {
  listeners.add(fn);
  return () => void listeners.delete(fn);
};

function setSession(next: Session | null) {
  session = next;
  if (next) {
    localStorage.setItem(SESSION_KEY, JSON.stringify(next));
    localStorage.setItem(SERVER_KEY, next.server);
  } else {
    localStorage.removeItem(SESSION_KEY);
  }
  for (const fn of listeners) fn();
}

export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

async function request<T>(method: string, path: string, body?: unknown, server = session?.server ?? ""): Promise<T> {
  const token = session?.token;
  let res: Response;
  try {
    res = await fetch(`${server}/api${path}`, {
      method,
      headers: {
        "Accept-Language": getLang(),
        ...(body !== undefined && { "Content-Type": body instanceof Blob ? body.type : "application/json" }),
        ...(token && { Authorization: `Bearer ${token}` }),
      },
      body: body === undefined || body instanceof Blob ? body : JSON.stringify(body),
      signal: AbortSignal.timeout(20_000),
    });
  } catch {
    throw new ApiError(0, messages().offline);
  }
  if (res.status === 204) return undefined as T;
  const json = await res.json().catch(() => null);
  if (!res.ok || json === null) {
    // Only drop the session if it is still the one that was rejected.
    if (res.status === 401 && token && session?.token === token) setSession(null);
    throw new ApiError(res.status, json?.error ?? messages().badResponse);
  }
  return json;
}

/** Accepts "192.168.1.5:3000" as well as a full URL. */
export function normalizeServer(input: string): string {
  const text = input.trim().replace(/\/+$/, "");
  return !text || /^https?:\/\//i.test(text) ? text : `http://${text}`;
}

export const api = {
  async signIn(mode: "login" | "register", server: string, username: string, password: string) {
    const base = normalizeServer(server);
    const { token, user } = await request<AuthResponse>("POST", `/auth/${mode}`, { username, password }, base);
    setSession({ server: base, token, user });
  },
  async signOut() {
    await request("POST", "/auth/logout").catch(() => {});
    setSession(null);
  },
  changePassword: (current: string, password: string) => request<void>("PUT", "/auth/password", { current, password }),

  /** null for servers older than 1.1, which do not tell. */
  serverVersion: async () => (await request<{ version?: string }>("GET", "/health")).version ?? null,

  library: () => request<LibraryEntry[]>("GET", "/library"),
  search: (q: string) => request<SearchResult>("GET", `/games/search?q=${encodeURIComponent(q)}`),
  game: (id: number) => request<GameDetail>("GET", `/games/${id}`),
  setStatus: (id: number, status: Status | null) =>
    status ? request<void>("PUT", `/library/${id}`, { status }) : request<void>("DELETE", `/library/${id}`),

  saveGame: (id: number | null, input: GameInput) =>
    id === null ? request<Game>("POST", "/games", input) : request<Game>("PATCH", `/games/${id}`, input),
  setCover: (id: number, jpeg: Blob) => request<Game>("PUT", `/games/${id}/cover`, jpeg),
  deleteGame: (id: number) => request<void>("DELETE", `/games/${id}`),

  savePlaythrough: (gameId: number, id: number | null, input: PlaythroughInput) =>
    id === null
      ? request<Playthrough>("POST", `/games/${gameId}/playthroughs`, input)
      : request<Playthrough>("PATCH", `/playthroughs/${id}`, input),
  deletePlaythrough: (id: number) => request<void>("DELETE", `/playthroughs/${id}`),

  folders: () => request<Folder[]>("GET", "/folders"),
  folder: (id: number) => request<FolderDetail>("GET", `/folders/${id}`),
  saveFolder: (id: number | null, input: FolderInput) =>
    id === null ? request<Folder>("POST", "/folders", input) : request<Folder>("PATCH", `/folders/${id}`, input),
  deleteFolder: (id: number) => request<void>("DELETE", `/folders/${id}`),
  setInFolder: (folderId: number, gameId: number, inside: boolean) =>
    request<void>(inside ? "PUT" : "DELETE", `/folders/${folderId}/games/${gameId}`),

  collections: () => request<Collection[]>("GET", "/collections"),
  collection: (id: number) => request<CollectionDetail>("GET", `/collections/${id}`),
  versions: (gameId: number) => request<Game[]>("GET", `/games/${gameId}/versions`),
  pickVersion: (id: number, game: number, version: number | null) => request<void>("PUT", `/collections/${id}/versions/${game}`, { version }),
  play: (id: number, run: CollectionRun) => request<void>("PUT", `/collections/${id}/run`, run),
  stopPlaying: (id: number) => request<void>("DELETE", `/collections/${id}/run`),
  skip: (id: number, game: number, on: boolean) => request<void>(on ? "PUT" : "DELETE", `/collections/${id}/skips/${game}`),
  saveCollection: (id: number | null, changes: CollectionChanges) =>
    id === null ? request<Collection>("POST", "/collections", changes) : request<Collection>("PATCH", `/collections/${id}`, changes),
  deleteCollection: (id: number) => request<void>("DELETE", `/collections/${id}`),
  follow: (id: number, follow: boolean) => request<void>(follow ? "PUT" : "DELETE", `/collections/${id}/follow`),
  propose: (id: number, changes: CollectionChanges, note: string) => request<void>("POST", `/collections/${id}/proposals`, { ...changes, note }),
  decide: (id: number, proposal: number, accept: boolean) => request<void>("POST", `/collections/${id}/proposals/${proposal}/${accept ? "accept" : "reject"}`),
  withdraw: (id: number, proposal: number) => request<void>("DELETE", `/collections/${id}/proposals/${proposal}`),

  me: () => request<User>("GET", "/me"),
  users: () => request<User[]>("GET", "/users"),
  setAdmin: (id: number, admin: boolean) => request<void>("PATCH", `/users/${id}`, { admin }),

  tags: () => request<Tag[]>("GET", "/tags"),
  addTag: (name: string, gameId: number | null) => request<Tag>("POST", "/tags", { name, gameId }),
  renameTag: (id: number, name: string) => request<Tag>("PATCH", `/tags/${id}`, { name }),
  deleteTag: (id: number) => request<void>("DELETE", `/tags/${id}`),
};
