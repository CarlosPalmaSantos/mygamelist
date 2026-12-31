import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Chip from "@mui/material/Chip";
import Dialog from "@mui/material/Dialog";
import DialogActions from "@mui/material/DialogActions";
import DialogContent from "@mui/material/DialogContent";
import DialogTitle from "@mui/material/DialogTitle";
import Stack from "@mui/material/Stack";
import TextField from "@mui/material/TextField";
import Typography from "@mui/material/Typography";
import useMediaQuery from "@mui/material/useMediaQuery";
import type { GameDetail, Playthrough, Tag } from "@mygamelist/shared";
import { useState } from "react";
import { api } from "../api.ts";
import { useAction } from "../queries.ts";
import { AddTag } from "./AddTag.tsx";
import { ConfirmDialog } from "./ConfirmDialog.tsx";

const today = () => new Date().toLocaleDateString("sv"); // YYYY-MM-DD in local time

interface Props {
  detail: GameDetail;
  /** null to log a new one. */
  playthrough: Playthrough | null;
  onClose(): void;
}

export function PlaythroughDialog({ detail, playthrough, onClose }: Props) {
  const { game, availableTags, playthroughs } = detail;
  const [startedAt, setStartedAt] = useState(playthrough ? (playthrough.startedAt ?? "") : today());
  const [finishedAt, setFinishedAt] = useState(playthrough?.finishedAt ?? "");
  const [notes, setNotes] = useState(playthrough?.notes ?? "");
  const [tagIds, setTagIds] = useState(() => new Set(playthrough?.tags.map((t) => t.id)));
  const [deleting, setDeleting] = useState(false);
  const fullScreen = useMediaQuery("(max-width: 600px)");
  const save = useAction(api.savePlaythrough, onClose);
  const remove = useAction(api.deletePlaythrough, onClose);
  const badOrder = Boolean(startedAt && finishedAt && finishedAt < startedAt);

  const toggle = (id: number) =>
    setTagIds((prev) => {
      const next = new Set(prev);
      if (!next.delete(id)) next.add(id);
      return next;
    });
  const select = (tag: Tag) => setTagIds((prev) => new Set(prev).add(tag.id));

  const tagSection = (title: string, tags: Tag[], gameId: number | null, label: string) => (
    <Box>
      <Typography component="h3" variant="subtitle2" sx={{ mb: 1 }}>{title}</Typography>
      <Box sx={{ display: "flex", flexWrap: "wrap", gap: 1, alignItems: "center" }}>
        {tags.map((t) => (
          <Chip
            key={t.id}
            label={t.name}
            aria-pressed={tagIds.has(t.id)}
            color={tagIds.has(t.id) ? "primary" : "default"}
            variant={tagIds.has(t.id) ? "filled" : "outlined"}
            onClick={() => toggle(t.id)}
          />
        ))}
        <AddTag label={label} gameId={gameId} onAdded={select} />
      </Box>
    </Box>
  );

  return (
    <Dialog
      open
      onClose={onClose}
      fullWidth
      maxWidth="sm"
      fullScreen={fullScreen}
      slotProps={{ paper: { sx: fullScreen ? { borderRadius: 0, pt: "var(--safe-top)", pb: "var(--safe-bottom)" } : {} } }}
    >
      <DialogTitle>
        {playthrough ? "Editar partida" : playthroughs.length ? "Nueva rejugada" : "Nueva partida"}
        <Typography color="text.secondary">{game.name}</Typography>
      </DialogTitle>
      <DialogContent>
        <Stack spacing={3} sx={{ pt: 1 }}>
          <Stack direction="row" spacing={1.5}>
            <TextField
              fullWidth
              type="date"
              label="Empezada"
              value={startedAt}
              onChange={(e) => setStartedAt(e.target.value)}
              slotProps={{ inputLabel: { shrink: true } }}
            />
            <TextField
              fullWidth
              type="date"
              label="Terminada"
              value={finishedAt}
              error={badOrder}
              helperText={badOrder ? "Es anterior al inicio" : "Vacía si sigue en curso"}
              onChange={(e) => setFinishedAt(e.target.value)}
              slotProps={{ inputLabel: { shrink: true } }}
            />
          </Stack>
          {tagSection(`Retos de ${game.name}`, availableTags.filter((t) => t.gameId !== null), game.id, "Nuevo reto")}
          {tagSection("Etiquetas", availableTags.filter((t) => t.gameId === null), null, "Nueva etiqueta")}
          <TextField
            label="Notas"
            multiline
            minRows={2}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            slotProps={{ htmlInput: { maxLength: 10_000 } }}
          />
        </Stack>
      </DialogContent>
      <DialogActions sx={{ p: 2 }}>
        {playthrough && (
          <Button color="error" onClick={() => setDeleting(true)} sx={{ mr: "auto" }}>Borrar</Button>
        )}
        <Button onClick={onClose}>Cancelar</Button>
        <Button
          variant="contained"
          disabled={badOrder || save.busy}
          onClick={() =>
            save.run(game.id, playthrough?.id ?? null, {
              startedAt: startedAt || null,
              finishedAt: finishedAt || null,
              notes: notes.trim(),
              tagIds: [...tagIds],
            })
          }
        >
          Guardar
        </Button>
      </DialogActions>
      {playthrough && (
        <ConfirmDialog
          open={deleting}
          title="¿Borrar esta partida?"
          text="Se perderán sus fechas, etiquetas y notas."
          action="Borrar"
          onClose={() => setDeleting(false)}
          onConfirm={() => remove.run(playthrough.id)}
        />
      )}
    </Dialog>
  );
}
