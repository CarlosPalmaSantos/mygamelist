/** Types and constants shared by the server and the web client. */

export const STATUSES = ["pending", "playing", "paused", "played", "platinum", "dropped"] as const;
export type Status = (typeof STATUSES)[number];

export const STATUS_LABELS: Record<Status, string> = {
  pending: "Pendiente",
  playing: "Jugando",
  paused: "Pausa",
  played: "Jugado",
  platinum: "Platinado",
  dropped: "Abandonado",
};

/** General tags every new user starts with. */
export const DEFAULT_TAGS = ["Randomizado", "Archipelago", "Difícil"];

export interface User {
  id: number;
  username: string;
}

export interface AuthResponse {
  token: string;
  user: User;
}

/** Game data as synced from IGDB. `id` is the IGDB id. */
export interface Game {
  id: number;
  name: string;
  summary: string | null;
  /** IGDB image id, used to build image URLs. */
  cover: string | null;
  /** YYYY-MM-DD */
  releaseDate: string | null;
  genres: string[];
  platforms: string[];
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

export interface GameDetail {
  game: Game;
  /** null when the game is not in the user's list. */
  status: Status | null;
  /** Oldest first. */
  playthroughs: Playthrough[];
  /** General tags plus the challenges of this game. */
  availableTags: Tag[];
}

export interface SearchResult {
  /** "local" when IGDB is unavailable and only synced games were searched. */
  source: "igdb" | "local";
  games: (Game & { status: Status | null })[];
}
