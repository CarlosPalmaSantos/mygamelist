import AddIcon from "@mui/icons-material/Add";
import ArrowBackIcon from "@mui/icons-material/ArrowBack";
import EditIcon from "@mui/icons-material/Edit";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Chip from "@mui/material/Chip";
import IconButton from "@mui/material/IconButton";
import Paper from "@mui/material/Paper";
import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";
import { type GameDetail, type Playthrough, STATUS_LABELS, STATUSES } from "@mygamelist/shared";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { useLocation, useNavigate, useParams } from "react-router";
import { api } from "../api.ts";
import { GameDialog } from "../components/GameDialog.tsx";
import { ConfirmDialog } from "../components/ConfirmDialog.tsx";
import { Cover } from "../components/Cover.tsx";
import { Loaded, Page } from "../components/Page.tsx";
import { PlaythroughDialog } from "../components/PlaythroughDialog.tsx";
import { STATUS_ICONS } from "../components/status.tsx";
import { useAction } from "../queries.ts";

export const formatDate = (date: string) =>
  new Date(`${date}T00:00:00`).toLocaleDateString("es", { day: "numeric", month: "short", year: "numeric" });

export function GamePage() {
  const id = Number(useParams().id);
  const query = useQuery({ queryKey: ["game", id], queryFn: () => api.game(id) });
  const navigate = useNavigate();
  const { key } = useLocation();
  return (
    <Page>
      <IconButton aria-label="Volver" onClick={() => (key === "default" ? navigate("/") : navigate(-1))} sx={{ ml: -1, mb: 1 }}>
        <ArrowBackIcon />
      </IconButton>
      <Loaded query={query}>{(detail) => <Detail detail={detail} />}</Loaded>
    </Page>
  );
}

function Detail({ detail }: { detail: GameDetail }) {
  const { game, status, playthroughs, editable } = detail;
  const navigate = useNavigate();
  const [editingGame, setEditingGame] = useState(false);
  const setStatus = useAction(api.setStatus);
  const [editing, setEditing] = useState<Playthrough | "new" | null>(null);
  const [removing, setRemoving] = useState(false);
  const facts = [game.releaseDate && formatDate(game.releaseDate), game.genres.join(", "), game.platforms.join(", ")].filter(Boolean);

  return (
    <Box sx={{ display: "grid", gap: { xs: 3, md: 5 }, gridTemplateColumns: { xs: "minmax(0, 1fr)", md: "280px minmax(0, 1fr)" } }}>
      <Box sx={{ width: { xs: 160, md: "100%" } }}>
        <Cover game={game} radius={5} />
      </Box>
      <Stack spacing={4} sx={{ maxWidth: 820 }}>
        <Box>
          <Typography variant="h4" component="h1">{game.name}</Typography>
          {facts.map((fact) => (
            <Typography key={fact} color="text.secondary" sx={{ mt: 0.5 }}>{fact}</Typography>
          ))}
          {game.summary && <Typography sx={{ mt: 2, maxWidth: "68ch", whiteSpace: "pre-line" }}>{game.summary}</Typography>}
          {editable && (
            <Button startIcon={<EditIcon />} sx={{ mt: 1, ml: -2 }} onClick={() => setEditingGame(true)}>Editar juego</Button>
          )}
        </Box>

        <Box>
          <Typography variant="h6" component="h2" sx={{ mb: 1.5 }}>Estado</Typography>
          <Box sx={{ display: "flex", flexWrap: "wrap", gap: 1 }}>
            {STATUSES.map((s) => {
              const Icon = STATUS_ICONS[s];
              return (
                <Chip
                  key={s}
                  icon={<Icon />}
                  label={STATUS_LABELS[s]}
                  aria-pressed={status === s}
                  variant={status === s ? "filled" : "outlined"}
                  color={status === s ? "primary" : "default"}
                  disabled={setStatus.busy}
                  onClick={() => status !== s && setStatus.run(game.id, s)}
                  sx={{ height: 40, px: 0.5, fontSize: 14 }}
                />
              );
            })}
          </Box>
          {status && (
            <Button color="error" size="small" sx={{ mt: 1.5, ml: -1.5 }} onClick={() => (playthroughs.length ? setRemoving(true) : setStatus.run(game.id, null))}>
              Quitar de mi lista
            </Button>
          )}
        </Box>

        <Box>
          <Stack direction="row" sx={{ alignItems: "center", justifyContent: "space-between", mb: 1.5 }}>
            <Typography variant="h6" component="h2">Partidas</Typography>
            <Button variant="contained" startIcon={<AddIcon />} onClick={() => setEditing("new")}>
              {playthroughs.length ? "Rejugada" : "Partida"}
            </Button>
          </Stack>
          {playthroughs.length ? (
            <Stack spacing={1.5}>
              {playthroughs.map((p, i) => <PlaythroughCard key={p.id} playthrough={p} index={i} onEdit={() => setEditing(p)} />).reverse()}
            </Stack>
          ) : (
            <Typography color="text.secondary">Apunta cada vez que lo juegues, con sus fechas, etiquetas y retos.</Typography>
          )}
        </Box>
      </Stack>

      {editingGame && <GameDialog game={game} onClose={() => setEditingGame(false)} onDeleted={() => navigate("/", { replace: true })} />}
      {editing && <PlaythroughDialog detail={detail} playthrough={editing === "new" ? null : editing} onClose={() => setEditing(null)} />}
      <ConfirmDialog
        open={removing}
        title="¿Quitar de tu lista?"
        text={`También se borrarán sus partidas apuntadas (${playthroughs.length}).`}
        action="Quitar"
        onClose={() => setRemoving(false)}
        onConfirm={() => setStatus.run(game.id, null)}
      />
    </Box>
  );
}

function PlaythroughCard({ playthrough: p, index, onEdit }: { playthrough: Playthrough; index: number; onEdit(): void }) {
  const dates =
    p.startedAt && p.finishedAt
      ? `${formatDate(p.startedAt)} – ${formatDate(p.finishedAt)}`
      : p.finishedAt
        ? `Terminada el ${formatDate(p.finishedAt)}`
        : p.startedAt
          ? `En curso desde el ${formatDate(p.startedAt)}`
          : "Sin fechas";
  return (
    <Paper sx={{ p: 2, borderRadius: 4, display: "flex", gap: 1 }}>
      <Box sx={{ flex: 1, minWidth: 0 }}>
        <Typography sx={{ fontWeight: 600 }}>{index === 0 ? "Primera partida" : `Rejugada ${index}`}</Typography>
        <Typography variant="body2" color="text.secondary">{dates}</Typography>
        {p.tags.length > 0 && (
          <Box sx={{ display: "flex", flexWrap: "wrap", gap: 0.75, mt: 1.5 }}>
            {p.tags.map((t) => <Chip key={t.id} size="small" label={t.name} color="secondary" />)}
          </Box>
        )}
        {p.notes && <Typography variant="body2" sx={{ mt: 1.5, whiteSpace: "pre-line", overflowWrap: "anywhere" }}>{p.notes}</Typography>}
      </Box>
      <IconButton aria-label="Editar partida" onClick={onEdit} sx={{ alignSelf: "flex-start" }}><EditIcon /></IconButton>
    </Paper>
  );
}
