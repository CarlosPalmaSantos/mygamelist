import SearchIcon from "@mui/icons-material/Search";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import ButtonBase from "@mui/material/ButtonBase";
import Chip from "@mui/material/Chip";
import MenuItem from "@mui/material/MenuItem";
import Skeleton from "@mui/material/Skeleton";
import Stack from "@mui/material/Stack";
import Tab from "@mui/material/Tab";
import Tabs from "@mui/material/Tabs";
import TextField from "@mui/material/TextField";
import Typography from "@mui/material/Typography";
import { type LibraryEntry, STATUSES, type Status } from "@mygamelist/shared";
import { useQuery } from "@tanstack/react-query";
import { useMemo } from "react";
import { Link, useSearchParams } from "react-router";
import { api } from "../api.ts";
import { Cover } from "../components/Cover.tsx";
import { FolderList } from "../components/FolderList.tsx";
import { GAME_GRID } from "../components/grid.ts";
import { Empty, Loaded, Page } from "../components/Page.tsx";
import { SearchField } from "../components/SearchField.tsx";
import { StatusFab } from "../components/StatusFab.tsx";
import { STATUS_ICONS, StatusButton, statusFill } from "../components/status.tsx";
import { useMessages } from "../i18n.ts";

const SORTS = {
  recent: { label: "recent", compare: (a: LibraryEntry, b: LibraryEntry) => b.updatedAt - a.updatedAt },
  name: { label: "name", compare: (a: LibraryEntry, b: LibraryEntry) => a.game.name.localeCompare(b.game.name) },
  release: {
    label: "release",
    compare: (a: LibraryEntry, b: LibraryEntry) => (b.game.releaseDate ?? "").localeCompare(a.game.releaseDate ?? ""),
  },
  replays: { label: "mostReplayed", compare: (a: LibraryEntry, b: LibraryEntry) => b.playthroughs - a.playthroughs },
} as const;
type Sort = keyof typeof SORTS;

const fold = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

export function LibraryPage() {
  const t = useMessages();
  const [params, setParams] = useSearchParams();
  const folders = params.get("view") === "folders";
  const query = useQuery({ queryKey: ["library"], queryFn: api.library });
  return (
    <Page>
      <Typography variant="h4" component="h1" sx={{ mb: 1 }}>
        {t.library}
      </Typography>
      <Tabs value={folders ? "folders" : "games"} onChange={(_, v) => setParams(v === "games" ? {} : { view: v }, { replace: true })} sx={{ mb: 2 }}>
        <Tab value="games" label={t.games} />
        <Tab value="folders" label={t.folders} />
      </Tabs>
      {folders ? <FolderList /> : <Loaded query={query} skeleton={<Skeletons />}>{(entries) => <Library entries={entries} />}</Loaded>}
    </Page>
  );
}

function Library({ entries }: { entries: LibraryEntry[] }) {
  const t = useMessages();
  // Filters live in the URL so they survive opening a game and coming back.
  const [params, setParams] = useSearchParams();
  const status = STATUSES.find((s) => s === params.get("status")) ?? null;
  const tag = params.get("tag") ?? "";
  const text = params.get("q") ?? "";
  const sort: Sort = (params.get("sort") ?? "") in SORTS ? (params.get("sort") as Sort) : "recent";
  const set = (key: string, value: string) =>
    setParams(
      (prev) => {
        if (value) prev.set(key, value);
        else prev.delete(key);
        return prev;
      },
      { replace: true },
    );

  const tagNames = useMemo(
    () => [...new Set(entries.flatMap((e) => e.tags.map((x) => x.name)))].sort((a, b) => a.localeCompare(b)),
    [entries],
  );
  const matching = useMemo(() => {
    const needle = fold(text);
    return entries
      .filter((e) => fold(e.game.name).includes(needle) && (!tag || e.tags.some((x) => x.name === tag)))
      .sort(SORTS[sort].compare);
  }, [entries, text, tag, sort]);
  const count = (s: Status) => matching.filter((e) => e.status === s).length;
  const shown = status ? matching.filter((e) => e.status === status) : matching;

  if (!entries.length) {
    return (
      <Empty title={t.noGames}>
        {t.noGamesHelp}
        <br />
        <Button component={Link} to="/search" variant="contained" startIcon={<SearchIcon />} sx={{ mt: 2 }}>
          {t.findGame}
        </Button>
      </Empty>
    );
  }
  return (
    <>
      <StatusFab status={status} count={(s) => (s ? count(s) : matching.length)} onChange={(s) => set("status", s ?? "")} />
      <Stack direction="row" spacing={1} sx={{ display: { xs: "none", md: "flex" }, overflowX: "auto", py: 0.5, scrollbarWidth: "none" }}>
        <Chip label={`${t.all} ${matching.length}`} variant={status ? "outlined" : "filled"} color={status ? "default" : "secondary"} onClick={() => set("status", "")} />
        {STATUSES.map((s) => {
          const Icon = STATUS_ICONS[s];
          return (
            <Chip
              key={s}
              icon={<Icon />}
              label={`${t.status[s]} ${count(s)}`}
              variant={status === s ? "filled" : "outlined"}
              sx={status === s ? statusFill(s) : undefined}
              onClick={() => set("status", status === s ? "" : s)}
            />
          );
        })}
      </Stack>
      <Stack direction={{ xs: "column", sm: "row" }} spacing={1.5} sx={{ mt: { md: 2 }, mb: 3 }}>
        <SearchField label={t.filter} value={text} onChange={(v) => set("q", v)} sx={{ flex: 1, maxWidth: { sm: 420 }, "& .MuiInputBase-root": { height: 40 } }} />
        <Stack direction="row" spacing={1.5}>
          <TextField select size="small" label={t.sort} value={sort} onChange={(e) => set("sort", e.target.value)} sx={{ minWidth: 180, flex: 1 }}>
            {Object.entries(SORTS).map(([key, { label }]) => (
              <MenuItem key={key} value={key}>{t[label]}</MenuItem>
            ))}
          </TextField>
          {(tagNames.length > 0 || tag) && (
            <TextField
              select
              size="small"
              label={t.tag}
              value={tag}
              onChange={(e) => set("tag", e.target.value)}
              sx={{ minWidth: 150, flex: 1 }}
              slotProps={{ select: { displayEmpty: true }, inputLabel: { shrink: true } }}
            >
              <MenuItem value="">{t.allTags}</MenuItem>
              {(tag && !tagNames.includes(tag) ? [tag, ...tagNames] : tagNames).map((name) => (
                <MenuItem key={name} value={name}>{name}</MenuItem>
              ))}
            </TextField>
          )}
        </Stack>
      </Stack>
      {shown.length ? (
        <Box sx={{ ...GAME_GRID, pb: { xs: 9, md: 0 } }}>
          {shown.map((e) => <GameCard key={e.game.id} entry={e} />)}
        </Box>
      ) : (
        <Empty title={t.noMatch}>
          <Stack spacing={1} sx={{ alignItems: "center", mt: 2 }}>
            <Button variant="contained" onClick={() => setParams({}, { replace: true })}>{t.clearFilters}</Button>
            {text.trim() && (
              <Button component={Link} to={`/search?q=${encodeURIComponent(text.trim())}`} startIcon={<SearchIcon />}>{t.searchAll(text.trim())}</Button>
            )}
          </Stack>
        </Empty>
      )}
    </>
  );
}

function Skeletons() {
  return (
    <Box sx={{ ...GAME_GRID, mt: 14 }}>
      {Array.from({ length: 12 }, (_, i) => (
        <Skeleton key={i} variant="rounded" sx={{ width: "100%", height: "auto", aspectRatio: "3 / 4", borderRadius: 4 }} />
      ))}
    </Box>
  );
}

function GameCard({ entry: { game, status, playthroughs, tags } }: { entry: LibraryEntry }) {
  const t = useMessages();
  const details = [game.releaseDate?.slice(0, 4), playthroughs > 1 && t.runCount(playthroughs), tags.map((x) => x.name).join(", ")].filter(Boolean);
  return (
    <Box sx={{ position: "relative", contentVisibility: "auto", containIntrinsicSize: "auto 290px" }}>
      <ButtonBase
        component={Link}
        to={`/game/${game.id}`}
        sx={{
          display: "block",
          textAlign: "left",
          borderRadius: "16px 16px 4px 4px",
          "& img": { transition: "transform .3s" },
          "&:hover img": { transform: "scale(1.04)" },
          "&:focus-visible": { outline: "3px solid", outlineColor: "primary.main", outlineOffset: -3 },
        }}
      >
        <Cover game={game} />
        <Typography noWrap sx={{ mt: 1, px: 0.5, fontWeight: 600 }}>{game.name}</Typography>
        <Typography noWrap variant="body2" color="text.secondary" sx={{ px: 0.5, pb: 0.5 }}>
          {details.join(" · ") || "\u00a0"}
        </Typography>
      </ButtonBase>
      {/* Same shape as the cover, to sit on its lower corner without being part of the link. */}
      <Box sx={{ position: "absolute", inset: "0 0 auto 0", aspectRatio: "3 / 4", p: 1, display: "flex", alignItems: "flex-end", pointerEvents: "none", "& > *": { pointerEvents: "auto" } }}>
        <StatusButton game={game} status={status} runs={playthroughs} />
      </Box>
    </Box>
  );
}
