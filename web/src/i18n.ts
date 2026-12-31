import { type Lang, pickLang, STATUS_LABELS } from "@mygamelist/shared";
import { useSyncExternalStore } from "react";

const es = {
  library: "Mis juegos",
  search: "Buscar",
  tags: "Etiquetas",
  account: "Cuenta",
  status: STATUS_LABELS.es,

  cancel: "Cancelar",
  save: "Guardar",
  add: "Añadir",
  remove: "Quitar",
  delete: "Borrar",
  retry: "Reintentar",
  loading: "Cargando",
  back: "Volver",
  name: "Nombre",

  offline: "No se puede conectar con el servidor",
  badResponse: "Respuesta inesperada del servidor",

  signInTitle: "Entra en MyGameList",
  registerTitle: "Crea tu cuenta",
  tagline: "Tus juegos, sus estados y tus rejugadas.",
  server: "Servidor",
  serverHelp: "La dirección que muestra el servidor al arrancar",
  username: "Usuario",
  password: "Contraseña",
  passwordHelp: "Al menos 8 caracteres",
  signIn: "Entrar",
  register: "Crear cuenta",
  toRegister: "Crear una cuenta nueva",
  toSignIn: "Ya tengo cuenta",

  recent: "Últimos cambios",
  release: "Lanzamiento",
  mostReplayed: "Más rejugados",
  noGames: "Aún no has marcado ningún juego",
  noGamesHelp: "Busca uno que hayas jugado y dale un estado.",
  findGame: "Buscar un juego",
  all: "Todos",
  filter: "Filtrar por nombre",
  clear: "Borrar el texto",
  sort: "Orden",
  tag: "Etiqueta",
  allTags: "Todas",
  noMatch: "Ningún juego coincide",
  clearFilters: "Quitar los filtros",
  searchAll: (q: string) => `Buscar «${q}» en todos los juegos`,
  runCount: (n: number) => `${n} partidas`,

  searchTitle: "Busca un juego para marcarlo",
  searchHelp: "Aparecen los de IGDB y los que habéis añadido a mano.",
  addByHand: "¿No está? Añádelo a mano",
  localOnly: "IGDB no está disponible. Solo aparecen juegos que el servidor ya conoce.",
  noResults: (q: string) => `Sin resultados para «${q}»`,
  noResultsHelp: "Prueba con el título original.",
  mark: "Marcar",
  setStatusOf: (game: string) => `Cambiar el estado de ${game}`,

  editGame: "Editar juego",
  addGame: "Añadir un juego",
  statusTitle: "Estado",
  removeFromList: "Quitar de mi lista",
  removeTitle: "¿Quitar de tu lista?",
  removeText: (n: number) => `También se borrarán sus partidas apuntadas (${n}).`,
  removeAnyText: "Si tiene partidas apuntadas, también se borrarán.",
  readMore: "Leer más",
  readLess: "Leer menos",
  chooseCover: "Elegir portada",
  cover: "Portada",
  badImage: "No se puede leer esa imagen",
  platforms: "Plataformas",
  platformsHelp: "Separadas por comas",
  genres: "Géneros",
  genresHelp: "Separados por comas",
  summary: "Descripción",
  deleteGameTitle: "¿Borrar este juego?",
  deleteGameText: "Se borrará del servidor, junto con tus partidas y retos de este juego.",

  runs: "Partidas",
  addRun: "Partida",
  addReplay: "Rejugada",
  noRuns: "Apunta cada vez que lo juegues, con sus fechas, etiquetas y retos.",
  firstRun: "Primera partida",
  replay: (n: number) => `Rejugada ${n}`,
  finishedOn: (date: string) => `Terminada el ${date}`,
  runningSince: (date: string) => `En curso desde el ${date}`,
  noDates: "Sin fechas",
  editRun: "Editar partida",
  newRun: "Nueva partida",
  newReplay: "Nueva rejugada",
  started: "Empezada",
  finished: "Terminada",
  badOrder: "Es anterior al inicio",
  finishedHelp: "Vacía si sigue en curso",
  finishedToday: "Terminada hoy",
  challengesOf: (game: string) => `Retos de ${game}`,
  newChallenge: "Nuevo reto",
  newTag: "Nueva etiqueta",
  notes: "Notas",
  deleteRunTitle: "¿Borrar esta partida?",
  deleteRunText: "Se perderán sus fechas, etiquetas y notas.",

  otherGames: "Otros juegos",
  generalTags: "Generales",
  generalTagsHelp: "Sirven para las partidas de cualquier juego. Pulsa una para cambiarla.",
  challenges: "Retos por juego",
  challengesHelp: "Se crean al apuntar una partida del juego.",
  editTag: "Editar etiqueta",
  deleteTagHelp: "Si la borras, se quitará de todas las partidas que la usan.",

  serverVersion: (v: string) => `Versión del servidor: ${v}`,
  oldServer: "anterior a la 1.1",
  appearance: "Apariencia",
  theme: "Tema",
  light: "Claro",
  system: "Sistema",
  dark: "Oscuro",
  language: "Idioma",
  changePassword: "Cambiar contraseña",
  currentPassword: "Contraseña actual",
  newPassword: "Contraseña nueva",
  change: "Cambiar",
  passwordChanged: "Contraseña cambiada. Las demás sesiones se han cerrado.",
  signOut: "Cerrar sesión",
};

export type Messages = Omit<typeof es, "status"> & { status: (typeof STATUS_LABELS)[Lang] };

const en: Messages = {
  library: "My games",
  search: "Search",
  tags: "Tags",
  account: "Account",
  status: STATUS_LABELS.en,

  cancel: "Cancel",
  save: "Save",
  add: "Add",
  remove: "Remove",
  delete: "Delete",
  retry: "Retry",
  loading: "Loading",
  back: "Back",
  name: "Name",

  offline: "Cannot reach the server",
  badResponse: "Unexpected answer from the server",

  signInTitle: "Sign in to MyGameList",
  registerTitle: "Create your account",
  tagline: "Your games, their status and your replays.",
  server: "Server",
  serverHelp: "The address the server shows when it starts",
  username: "Username",
  password: "Password",
  passwordHelp: "At least 8 characters",
  signIn: "Sign in",
  register: "Create account",
  toRegister: "Create a new account",
  toSignIn: "I already have an account",

  recent: "Recently changed",
  release: "Release date",
  mostReplayed: "Most replayed",
  noGames: "You have not marked any games yet",
  noGamesHelp: "Find one you have played and give it a status.",
  findGame: "Search for a game",
  all: "All",
  filter: "Filter by name",
  clear: "Clear the text",
  sort: "Sort by",
  tag: "Tag",
  allTags: "All",
  noMatch: "No games match",
  clearFilters: "Clear filters",
  searchAll: (q) => `Search all games for “${q}”`,
  runCount: (n) => `${n} playthroughs`,

  searchTitle: "Find a game to mark it",
  searchHelp: "Includes games from IGDB and the ones added by hand.",
  addByHand: "Not here? Add it by hand",
  localOnly: "IGDB is not available. Only games the server already knows are shown.",
  noResults: (q) => `No results for “${q}”`,
  noResultsHelp: "Try the original title.",
  mark: "Mark",
  setStatusOf: (game) => `Change the status of ${game}`,

  editGame: "Edit game",
  addGame: "Add a game",
  statusTitle: "Status",
  removeFromList: "Remove from my list",
  removeTitle: "Remove from your list?",
  removeText: (n) => `Its logged playthroughs (${n}) will be deleted too.`,
  removeAnyText: "Any playthroughs logged for it will be deleted too.",
  readMore: "Read more",
  readLess: "Read less",
  chooseCover: "Choose a cover",
  cover: "Cover",
  badImage: "That image cannot be read",
  platforms: "Platforms",
  platformsHelp: "Separated by commas",
  genres: "Genres",
  genresHelp: "Separated by commas",
  summary: "Description",
  deleteGameTitle: "Delete this game?",
  deleteGameText: "It will be deleted from the server, along with your playthroughs and challenges for it.",

  runs: "Playthroughs",
  addRun: "Playthrough",
  addReplay: "Replay",
  noRuns: "Log each time you play it, with its dates, tags and challenges.",
  firstRun: "First playthrough",
  replay: (n) => `Replay ${n}`,
  finishedOn: (date) => `Finished on ${date}`,
  runningSince: (date) => `In progress since ${date}`,
  noDates: "No dates",
  editRun: "Edit playthrough",
  newRun: "New playthrough",
  newReplay: "New replay",
  started: "Started",
  finished: "Finished",
  badOrder: "It is before the start",
  finishedHelp: "Empty while in progress",
  finishedToday: "Finished today",
  challengesOf: (game) => `${game} challenges`,
  newChallenge: "New challenge",
  newTag: "New tag",
  notes: "Notes",
  deleteRunTitle: "Delete this playthrough?",
  deleteRunText: "Its dates, tags and notes will be lost.",

  otherGames: "Other games",
  generalTags: "General",
  generalTagsHelp: "For playthroughs of any game. Select one to change it.",
  challenges: "Challenges by game",
  challengesHelp: "Create them when you log a playthrough of the game.",
  editTag: "Edit tag",
  deleteTagHelp: "Deleting it removes it from every playthrough that uses it.",

  serverVersion: (v) => `Server version: ${v}`,
  oldServer: "older than 1.1",
  appearance: "Appearance",
  theme: "Theme",
  light: "Light",
  system: "System",
  dark: "Dark",
  language: "Language",
  changePassword: "Change password",
  currentPassword: "Current password",
  newPassword: "New password",
  change: "Change",
  passwordChanged: "Password changed. Your other sessions have been signed out.",
  signOut: "Sign out",
};

const LANG_KEY = "lang";
const MESSAGES: Record<Lang, Messages> = { es, en };
const listeners = new Set<() => void>();

/** The language chosen before, or the first one of the browser that we have. */
let lang: Lang = pickLang([localStorage.getItem(LANG_KEY) ?? "", ...navigator.languages], "en");
document.documentElement.lang = lang;

export const getLang = () => lang;
/** For code outside React; components use `useMessages`. */
export const messages = () => MESSAGES[lang];

export function setLang(next: Lang) {
  lang = next;
  localStorage.setItem(LANG_KEY, next);
  document.documentElement.lang = next;
  for (const fn of listeners) fn();
}

const subscribe = (fn: () => void) => {
  listeners.add(fn);
  return () => void listeners.delete(fn);
};

export const useLang = () => useSyncExternalStore(subscribe, getLang);
export const useMessages = () => MESSAGES[useLang()];

export const formatDate = (date: string) =>
  new Date(`${date}T00:00:00`).toLocaleDateString(lang, { day: "numeric", month: "short", year: "numeric" });
