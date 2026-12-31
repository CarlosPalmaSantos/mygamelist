import AddIcon from "@mui/icons-material/Add";
import ArrowBackIcon from "@mui/icons-material/ArrowBack";
import CollectionsBookmarkIcon from "@mui/icons-material/CollectionsBookmark";
import EditIcon from "@mui/icons-material/Edit";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Chip from "@mui/material/Chip";
import IconButton from "@mui/material/IconButton";
import Paper from "@mui/material/Paper";
import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";
import { type GameDetail, type Playthrough, STATUSES } from "@mygamelist/shared";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Link, useLocation, useNavigate, useParams } from "react-router";
import { api } from "../api.ts";
import { GameDialog } from "../components/GameDialog.tsx";
import { ConfirmDialog } from "../components/ConfirmDialog.tsx";
import { GameFolders } from "../components/GameFolders.tsx";
import { Cover, coverUrl } from "../components/Cover.tsx";
import { Loaded, Page } from "../components/Page.tsx";
import { PlaythroughDialog } from "../components/PlaythroughDialog.tsx";
import { STATUS_ICONS, statusFill } from "../components/status.tsx";
import { formatDate, useMessages } from "../i18n.ts";
import { useAction } from "../queries.ts";

export function GamePage() {
  const t = useMessages();
  const id = Number(useParams().id);
  const query = useQuery({ queryKey: ["game", id], queryFn: () => api.game(id) });
  const navigate = useNavigate();
  const { key } = useLocation();
  return (
    <Page>
      <IconButton aria-label={t.back} onClick={() => (key === "default" ? navigate("/") : navigate(-1))} sx={{ ml: -1, mb: 1 }}>
        <ArrowBackIcon />
      </IconButton>
      <Loaded query={query}>{(detail) => <Detail detail={detail} />}</Loaded>
    </Page>
  );
}

function Detail({ detail }: { detail: GameDetail }) {
  const { game, status, playthroughs, editable } = detail;
  const t = useMessages();
  const navigate = useNavigate();
  const [editingGame, setEditingGame] = useState(false);
  const setStatus = useAction(api.setStatus);
  const [editing, setEditing] = useState<Playthrough | "new" | null>(null);
  const [removing, setRemoving] = useState(false);
  return (
    <Box
      sx={{
        display: "grid",
        gap: { xs: 2, sm: 3, md: 5 },
        gridTemplateColumns: { xs: "120px minmax(0, 1fr)", sm: "180px minmax(0, 1fr)", md: "280px minmax(0, 1fr)" },
        gridTemplateRows: "auto 1fr",
      }}
    >
      {game.cover && <Backdrop url={coverUrl(game.cover)} />}
      <Box sx={{ gridRow: { md: "span 2" } }}>
        <Cover game={game} radius={5} />
      </Box>
      <Box sx={{ alignSelf: { xs: "end", md: "start" }, minWidth: 0 }}>
        <Typography variant="h4" component="h1" sx={{ fontSize: { xs: 24, sm: 34, md: 44 }, lineHeight: 1.15, overflowWrap: "anywhere" }}>{game.name}</Typography>
        {game.releaseDate && <Typography color="text.secondary" sx={{ mt: 1 }}>{formatDate(game.releaseDate)}</Typography>}
        {game.platforms.length > 0 && <Typography color="text.secondary" sx={{ mt: 0.5 }}>{game.platforms.join(", ")}</Typography>}
        {game.genres.length > 0 && (
          <Box sx={{ display: "flex", flexWrap: "wrap", gap: 0.75, mt: 1.5 }}>
            {game.genres.map((genre) => <Chip key={genre} size="small" color="secondary" label={genre} />)}
          </Box>
        )}
        {editable && (
          <Button startIcon={<EditIcon />} sx={{ mt: 1, ml: -2 }} onClick={() => setEditingGame(true)}>{t.editGame}</Button>
        )}
      </Box>
      <Stack spacing={4} sx={{ maxWidth: 820, gridColumn: { xs: "1 / -1", md: "auto" } }}>

        <Box>
          <Typography variant="h6" component="h2" sx={{ mb: 1.5 }}>{t.statusTitle}</Typography>
          <Box sx={{ display: "flex", flexWrap: "wrap", gap: 1 }}>
            {STATUSES.map((s) => {
              const Icon = STATUS_ICONS[s];
              return (
                <Chip
                  key={s}
                  icon={<Icon />}
                  label={t.status[s]}
                  aria-pressed={status === s}
                  variant={status === s ? "filled" : "outlined"}
                  disabled={setStatus.busy}
                  onClick={() => status !== s && setStatus.run(game.id, s)}
                  sx={{ height: 40, px: 0.5, fontSize: 14, ...(status === s && statusFill(s)) }}
                />
              );
            })}
          </Box>
          {status && (
            <Button color="error" size="small" sx={{ mt: 1.5, ml: -1.5 }} onClick={() => (playthroughs.length ? setRemoving(true) : setStatus.run(game.id, null))}>
              {t.removeFromList}
            </Button>
          )}
        </Box>

        {/* Servers older than folders do not say which ones have the game. */}
        {detail.folderIds && <GameFolders gameId={game.id} folderIds={detail.folderIds} listed={status !== null} />}

        {detail.collections && detail.collections.length > 0 && (
          <Box>
            <Typography variant="h6" component="h2" sx={{ mb: 1.5 }}>{t.collections}</Typography>
            <Box sx={{ display: "flex", flexWrap: "wrap", gap: 1 }}>
              {detail.collections.map((c) => <Chip key={c.id} icon={<CollectionsBookmarkIcon />} label={c.name} component={Link} to={`/collections/${c.id}`} clickable />)}
            </Box>
          </Box>
        )}

        {game.summary && <Summary text={game.summary} />}

        <Box>
          <Stack direction="row" sx={{ alignItems: "center", justifyContent: "space-between", mb: 1.5 }}>
            <Typography variant="h6" component="h2">{t.runs}</Typography>
            <Button variant="contained" startIcon={<AddIcon />} onClick={() => setEditing("new")}>
              {playthroughs.length ? t.addReplay : t.addRun}
            </Button>
          </Stack>
          {playthroughs.length ? (
            <Stack spacing={1.5}>
              {playthroughs.map((p, i) => <PlaythroughCard key={p.id} playthrough={p} index={i} onEdit={() => setEditing(p)} />).reverse()}
            </Stack>
          ) : (
            <Typography color="text.secondary">{t.noRuns}</Typography>
          )}
        </Box>
      </Stack>

      {editingGame && <GameDialog game={game} onClose={() => setEditingGame(false)} onDeleted={() => navigate("/", { replace: true })} />}
      {editing && <PlaythroughDialog detail={detail} playthrough={editing === "new" ? null : editing} onClose={() => setEditing(null)} />}
      <ConfirmDialog
        open={removing}
        title={t.removeTitle}
        text={t.removeText(playthroughs.length)}
        action={t.remove}
        onClose={() => setRemoving(false)}
        onConfirm={() => setStatus.run(game.id, null)}
      />
    </Box>
  );
}

/** The cover, blurred, behind the top of the page. */
function Backdrop({ url }: { url: string }) {
  return (
    <Box
      aria-hidden
      sx={{
        position: "absolute",
        zIndex: -1,
        inset: "0 0 auto 0",
        height: 420,
        overflow: "hidden",
        opacity: 0.35,
        maskImage: "linear-gradient(#000, transparent)",
      }}
    >
      <Box component="img" src={url} alt="" sx={{ width: "100%", height: "100%", objectFit: "cover", filter: "blur(40px)", transform: "scale(1.2)" }} />
    </Box>
  );
}

function Summary({ text }: { text: string }) {
  const t = useMessages();
  const [open, setOpen] = useState(false);
  const long = text.length > 320;
  return (
    <Box>
      <Typography
        sx={{
          maxWidth: "68ch",
          whiteSpace: "pre-line",
          ...(long && !open && { display: "-webkit-box", WebkitLineClamp: 4, WebkitBoxOrient: "vertical", overflow: "hidden" }),
        }}
      >
        {text}
      </Typography>
      {long && <Button size="small" aria-expanded={open} sx={{ ml: -2.5 }} onClick={() => setOpen(!open)}>{open ? t.readLess : t.readMore}</Button>}
    </Box>
  );
}

function PlaythroughCard({ playthrough: p, index, onEdit }: { playthrough: Playthrough; index: number; onEdit(): void }) {
  const t = useMessages();
  const dates =
    p.startedAt && p.finishedAt
      ? `${formatDate(p.startedAt)} – ${formatDate(p.finishedAt)}`
      : p.finishedAt
        ? t.finishedOn(formatDate(p.finishedAt))
        : p.startedAt
          ? t.runningSince(formatDate(p.startedAt))
          : t.noDates;
  return (
    <Paper sx={{ p: 2, borderRadius: 4, display: "flex", gap: 1 }}>
      <Box sx={{ flex: 1, minWidth: 0 }}>
        <Typography sx={{ fontWeight: 600 }}>{index === 0 ? t.firstRun : t.replay(index)}</Typography>
        <Typography variant="body2" color="text.secondary">{dates}</Typography>
        {p.tags.length > 0 && (
          <Box sx={{ display: "flex", flexWrap: "wrap", gap: 0.75, mt: 1.5 }}>
            {p.tags.map((tag) => <Chip key={tag.id} size="small" label={tag.name} color="secondary" />)}
          </Box>
        )}
        {p.notes && <Typography variant="body2" sx={{ mt: 1.5, whiteSpace: "pre-line", overflowWrap: "anywhere" }}>{p.notes}</Typography>}
      </Box>
      <IconButton aria-label={t.editRun} onClick={onEdit} sx={{ alignSelf: "flex-start" }}><EditIcon /></IconButton>
    </Paper>
  );
}
