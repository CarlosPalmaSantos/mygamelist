import SearchIcon from "@mui/icons-material/Search";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import ButtonBase from "@mui/material/ButtonBase";
import Chip from "@mui/material/Chip";
import InputAdornment from "@mui/material/InputAdornment";
import MenuItem from "@mui/material/MenuItem";
import Stack from "@mui/material/Stack";
import TextField from "@mui/material/TextField";
import Typography from "@mui/material/Typography";
import { type LibraryEntry, STATUS_LABELS, STATUSES, type Status } from "@mygamelist/shared";
import { useQuery } from "@tanstack/react-query";
import { useMemo } from "react";
import { Link, useSearchParams } from "react-router";
import { api } from "../api.ts";
import { Cover } from "../components/Cover.tsx";
import { Empty, Loaded, Page } from "../components/Page.tsx";
import { STATUS_ICONS, StatusBadge } from "../components/status.tsx";

const SORTS = {
  recent: { label: "Últimos cambios", compare: (a: LibraryEntry, b: LibraryEntry) => b.updatedAt - a.updatedAt },
  name: { label: "Nombre", compare: (a: LibraryEntry, b: LibraryEntry) => a.game.name.localeCompare(b.game.name) },
  release: {
    label: "Lanzamiento",
    compare: (a: LibraryEntry, b: LibraryEntry) => (b.game.releaseDate ?? "").localeCompare(a.game.releaseDate ?? ""),
  },
  replays: { label: "Más rejugados", compare: (a: LibraryEntry, b: LibraryEntry) => b.playthroughs - a.playthroughs },
};
type Sort = keyof typeof SORTS;

const fold = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

export function LibraryPage() {
  const query = useQuery({ queryKey: ["library"], queryFn: api.library });
  return (
    <Page>
      <Typography variant="h4" component="h1" sx={{ mb: 2 }}>
        Mis juegos
      </Typography>
      <Loaded query={query}>{(entries) => <Library entries={entries} />}</Loaded>
    </Page>
  );
}

function Library({ entries }: { entries: LibraryEntry[] }) {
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
    () => [...new Set(entries.flatMap((e) => e.tags.map((t) => t.name)))].sort((a, b) => a.localeCompare(b)),
    [entries],
  );
  const matching = useMemo(() => {
    const needle = fold(text);
    return entries
      .filter((e) => fold(e.game.name).includes(needle) && (!tag || e.tags.some((t) => t.name === tag)))
      .sort(SORTS[sort].compare);
  }, [entries, text, tag, sort]);
  const count = (s: Status) => matching.filter((e) => e.status === s).length;
  const shown = status ? matching.filter((e) => e.status === status) : matching;

  if (!entries.length) {
    return (
      <Empty title="Aún no has marcado ningún juego">
        <Button component={Link} to="/search" variant="contained" startIcon={<SearchIcon />} sx={{ mt: 2 }}>
          Buscar un juego
        </Button>
      </Empty>
    );
  }
  return (
    <>
      <Stack direction="row" spacing={1} sx={{ overflowX: "auto", mx: { xs: -2, md: 0 }, px: { xs: 2, md: 0 }, py: 0.5, scrollbarWidth: "none" }}>
        <Chip label={`Todos ${matching.length}`} variant={status ? "outlined" : "filled"} color={status ? "default" : "secondary"} onClick={() => set("status", "")} />
        {STATUSES.map((s) => {
          const Icon = STATUS_ICONS[s];
          return (
            <Chip
              key={s}
              icon={<Icon />}
              label={`${STATUS_LABELS[s]} ${count(s)}`}
              variant={status === s ? "filled" : "outlined"}
              color={status === s ? "secondary" : "default"}
              onClick={() => set("status", status === s ? "" : s)}
            />
          );
        })}
      </Stack>
      <Stack direction={{ xs: "column", sm: "row" }} spacing={1.5} sx={{ mt: 2, mb: 3 }}>
        <TextField
          size="small"
          placeholder="Filtrar por nombre"
          value={text}
          onChange={(e) => set("q", e.target.value)}
          sx={{ flex: 1, maxWidth: { sm: 360 } }}
          slotProps={{
            htmlInput: { "aria-label": "Filtrar por nombre" },
            input: { startAdornment: <InputAdornment position="start"><SearchIcon /></InputAdornment> },
          }}
        />
        <Stack direction="row" spacing={1.5}>
          <TextField select size="small" label="Orden" value={sort} onChange={(e) => set("sort", e.target.value)} sx={{ minWidth: 180, flex: 1 }}>
            {Object.entries(SORTS).map(([key, { label }]) => (
              <MenuItem key={key} value={key}>{label}</MenuItem>
            ))}
          </TextField>
          {(tagNames.length > 0 || tag) && (
            <TextField
              select
              size="small"
              label="Etiqueta"
              value={tag}
              onChange={(e) => set("tag", e.target.value)}
              sx={{ minWidth: 150, flex: 1 }}
              slotProps={{ select: { displayEmpty: true }, inputLabel: { shrink: true } }}
            >
              <MenuItem value="">Todas</MenuItem>
              {(tag && !tagNames.includes(tag) ? [tag, ...tagNames] : tagNames).map((name) => (
                <MenuItem key={name} value={name}>{name}</MenuItem>
              ))}
            </TextField>
          )}
        </Stack>
      </Stack>
      {shown.length ? (
        <Box sx={{ display: "grid", gap: { xs: 1.5, sm: 2.5 }, gridTemplateColumns: { xs: "repeat(auto-fill, minmax(140px, 1fr))", sm: "repeat(auto-fill, minmax(170px, 1fr))" } }}>
          {shown.map((e) => <GameCard key={e.game.id} entry={e} />)}
        </Box>
      ) : (
        <Empty title="Ningún juego coincide">Prueba con otro estado, etiqueta o nombre.</Empty>
      )}
    </>
  );
}

function GameCard({ entry: { game, status, playthroughs, tags } }: { entry: LibraryEntry }) {
  const details = [game.releaseDate?.slice(0, 4), playthroughs > 1 && `${playthroughs} partidas`, tags.map((t) => t.name).join(", ")].filter(Boolean);
  return (
    <ButtonBase
      component={Link}
      to={`/game/${game.id}`}
      sx={{
        display: "block",
        textAlign: "left",
        borderRadius: "16px 16px 4px 4px",
        contentVisibility: "auto",
        containIntrinsicSize: "auto 290px",
        "& img": { transition: "transform .3s" },
        "&:hover img": { transform: "scale(1.04)" },
        "&:focus-visible": { outline: "3px solid", outlineColor: "primary.main", outlineOffset: -3 },
      }}
    >
      <Box sx={{ position: "relative" }}>
        <Cover game={game} />
        <Box sx={{ position: "absolute", left: 8, bottom: 8 }}>
          <StatusBadge status={status} />
        </Box>
      </Box>
      <Typography noWrap sx={{ mt: 1, px: 0.5, fontWeight: 600 }}>{game.name}</Typography>
      <Typography noWrap variant="body2" color="text.secondary" sx={{ px: 0.5, pb: 0.5 }}>
        {details.join(" · ") || "\u00a0"}
      </Typography>
    </ButtonBase>
  );
}
