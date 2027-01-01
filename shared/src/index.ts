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
  /** Can change any collection and name other administrators. */
  admin: boolean;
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

export type GameWithStatus = Game & { status: Status | null };

/** A user's own private way to organise the games of their list. */
export interface Folder {
  id: number;
  name: string;
  description: string;
  games: number;
  /** How many of them have been played or platinumed. */
  done: number;
  /** Up to four covers, to draw the folder with. */
  covers: string[];
}

export interface FolderInput {
  name?: string;
  description?: string;
}

/** Games come by release date, undated ones last. */
export interface FolderDetail extends Folder {
  items: GameWithStatus[];
}

/** Related games, such as a saga, that every user of the server sees. */
export interface Collection extends Folder {
  /** Username of who made it. */
  owner: string;
  mine: boolean;
  /** True for its maker and for administrators; everyone else proposes changes. */
  canEdit: boolean;
  following: boolean;
  /** Secondary games, and how many of them the viewer has finished. `games` and `done` count the main ones. */
  extras: number;
  extrasDone: number;
  /** True while the viewer is playing through it. */
  playing: boolean;
  /** The game to play next, when playing. */
  next: { id: number; name: string } | null;
  /** Proposals waiting for the viewer's decision; 0 unless they can edit. */
  pending: number;
}

/** What to do to a collection, whether applied at once or proposed. Ids are game ids. */
export interface CollectionChanges {
  name?: string;
  description?: string;
  add?: number[];
  remove?: number[];
  /** Games that become secondary, and secondary ones that become main. New games are main unless listed. */
  secondary?: number[];
  main?: number[];
  orders?: OrderChange[];
  /** The other versions of a game of the collection, replacing those it had. */
  versions?: { game: number; alternatives: number[] }[];
}

/** Without an id it is a new order, which needs a name and games. */
export interface OrderChange {
  id?: number;
  name?: string;
  /** All of its games, in the order to play them. */
  games?: number[];
  delete?: boolean;
}

/** A way to play through a collection, with the games it picks. */
export interface CollectionOrder {
  id: number;
  name: string;
  games: number[];
}

/** A place in a collection. The game itself is the one the collection lists. */
export interface CollectionItem extends GameWithStatus {
  secondary: boolean;
  /** Other ways to play it: remakes, remasters… */
  versions: GameWithStatus[];
  /** The id of the version to show the viewer: the one they picked, or else one in their list. */
  shown: number;
  /** True when they picked it. */
  chosen: boolean;
  /** True when the viewer leaves it out of their way through the collection. */
  skipped: boolean;
}

/** How the viewer is playing through a collection. */
export interface CollectionRun {
  /** null follows the release dates. */
  order: number | null;
  /** Whether secondary games are among the next ones. */
  secondary: boolean;
}

export interface Proposal {
  id: number;
  author: string;
  mine: boolean;
  changes: CollectionChanges;
  /** Every game the changes mention. */
  games: Game[];
  note: string;
  status: "pending" | "accepted" | "rejected";
  createdAt: number;
}

/** `items` holds every game by release date. */
export interface CollectionDetail extends Collection {
  items: CollectionItem[];
  orders: CollectionOrder[];
  run: CollectionRun | null;
  /** While playing: the ids of the items to play, the current one first. At most two. */
  upcoming: number[];
  /** Pending ones for those who can edit, plus the viewer's own whatever happened to them. Newest first. */
  proposals: Proposal[];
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
  collections: { id: number; name: string }[];
}

export interface SearchResult {
  /** "local" when IGDB is unavailable and only synced games were searched. */
  source: "igdb" | "local";
  games: GameWithStatus[];
}
