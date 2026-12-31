/** Types and constants shared by the server and the web client. */

export const STATUSES = ["pending", "playing", "paused", "played", "platinum", "dropped"] as const;
export type Status = (typeof STATUSES)[number];

export const LANGS = ["es", "en"] as const;
export type Lang = (typeof LANGS)[number];

export const STATUS_LABELS: Record<Lang, Record<Status, string>> = {
  es: {
    pending: "Pendiente",
    playing: "Jugando",
    paused: "Pausa",
    played: "Jugado",
    platinum: "Platinado",
    dropped: "Abandonado",
  },
  en: {
    pending: "Pending",
    playing: "Playing",
    paused: "Paused",
    played: "Played",
    platinum: "Platinum",
    dropped: "Dropped",
  },
};

/** General tags every new user starts with, in the language they sign up in. */
export const DEFAULT_TAGS: Record<Lang, string[]> = {
  es: ["Randomizado", "Archipelago", "Difícil"],
  en: ["Randomized", "Archipelago", "Hard"],
};

/** Picks the first supported language of a list such as navigator.languages or Accept-Language. */
export function pickLang(wanted: readonly string[], fallback: Lang): Lang {
  for (const tag of wanted) {
    const lang = LANGS.find((l) => tag.trim().toLowerCase().startsWith(l));
    if (lang) return lang;
  }
  return fallback;
}

export interface User {
  id: number;
  username: string;
}

export interface AuthResponse {
  token: string;
  user: User;
}

/** A game synced from IGDB, or added by a user. `id` is the IGDB id, or negative for added games. */
export interface Game {
  id: number;
  name: string;
  summary: string | null;
  /** IGDB image id, or for added games a path on the server starting with "/". */
  cover: string | null;
  /** YYYY-MM-DD */
  releaseDate: string | null;
  genres: string[];
  platforms: string[];
}

/** Fields of a game added by a user. */
export interface GameInput {
  name?: string;
  summary?: string | null;
  releaseDate?: string | null;
  genres?: string[];
  platforms?: string[];
}

/** `gameId === null` is a general tag; otherwise a challenge of that game. */
export interface Tag {
  id: number;
  name: string;
  gameId: number | null;
}

export interface Playthrough {
  id: number;
  gameId: number;
  /** YYYY-MM-DD */
  startedAt: string | null;
  /** YYYY-MM-DD; null while still in progress. */
  finishedAt: string | null;
  notes: string;
  tags: Tag[];
}

export interface PlaythroughInput {
  startedAt?: string | null;
  finishedAt?: string | null;
  notes?: string;
  tagIds?: number[];
}

export interface LibraryEntry {
  game: Game;
  status: Status;
  updatedAt: number;
  playthroughs: number;
  /** Distinct tags used across the playthroughs of this game. */
  tags: Tag[];
}

/** A folder of games. Public folders are the collections every user of the server can browse. */
export interface Folder {
  id: number;
  name: string;
  description: string;
  public: boolean;
  /** Username of who made it; only they can change it. */
  owner: string;
  mine: boolean;
  games: number;
  /** How many of them the viewer has played or platinumed. */
  done: number;
  /** Up to four covers, to draw the folder with. */
  covers: string[];
}

export interface FolderInput {
  name?: string;
  description?: string;
  public?: boolean;
}

/** Games come by release date, undated ones last. */
export interface FolderDetail extends Folder {
  items: (Game & { status: Status | null })[];
}

export interface GameDetail {
  game: Game;
  /** True when the user added this game, so they can edit or delete it. */
  editable: boolean;
  /** null when the game is not in the user's list. */
  status: Status | null;
  /** Oldest first. */
  playthroughs: Playthrough[];
  /** General tags plus the challenges of this game. */
  availableTags: Tag[];
  /** The user's own folders that contain this game. */
  folderIds: number[];
}

export interface SearchResult {
  /** "local" when IGDB is unavailable and only synced games were searched. */
  source: "igdb" | "local";
  games: (Game & { status: Status | null })[];
}
