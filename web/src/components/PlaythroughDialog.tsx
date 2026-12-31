import EventAvailableIcon from "@mui/icons-material/EventAvailable";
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
import { useMessages } from "../i18n.ts";
import { useAction } from "../queries.ts";
import { AddTag } from "./AddTag.tsx";
import { ConfirmDialog } from "./ConfirmDialog.tsx";
import { useDiscardGuard } from "./useDiscardGuard.tsx";

const today = () => new Date().toLocaleDateString("sv"); // YYYY-MM-DD in local time

interface Props {
  detail: GameDetail;
  /** null to log a new one. */
  playthrough: Playthrough | null;
  onClose(): void;
}

export function PlaythroughDialog({ detail, playthrough, onClose }: Props) {
  const t = useMessages();
  const { game, availableTags, playthroughs } = detail;
  const [startedAt, setStartedAt] = useState(playthrough ? (playthrough.startedAt ?? "") : today());
  const [finishedAt, setFinishedAt] = useState(playthrough?.finishedAt ?? "");
  const [notes, setNotes] = useState(playthrough?.notes ?? "");
  const [tagIds, setTagIds] = useState(() => new Set(playthrough?.tags.map((t) => t.id)));
  const [deleting, setDeleting] = useState(false);
  const fullScreen = useMediaQuery("(max-width: 600px)");
  const form = JSON.stringify([startedAt, finishedAt, notes, [...tagIds].sort()]);
  const [opened] = useState(form);
  const guard = useDiscardGuard(form !== opened, onClose);
  const finish = () => {
    guard.done();
    onClose();
  };
  const save = useAction(api.savePlaythrough, finish);
  const remove = useAction(api.deletePlaythrough, finish);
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
        {tags.map((tag) => (
          <Chip
            key={tag.id}
            label={tag.name}
            aria-pressed={tagIds.has(tag.id)}
            color={tagIds.has(tag.id) ? "primary" : "default"}
            variant={tagIds.has(tag.id) ? "filled" : "outlined"}
            onClick={() => toggle(tag.id)}
          />
        ))}
        <AddTag label={label} gameId={gameId} onAdded={select} />
      </Box>
    </Box>
  );

  return (
    <Dialog
      open
      onClose={guard.close}
      fullWidth
      maxWidth="sm"
      fullScreen={fullScreen}
      slotProps={{ paper: { sx: fullScreen ? { borderRadius: 0, pt: "var(--safe-top)", pb: "var(--safe-bottom)" } : {} } }}
    >
      <DialogTitle>
        {playthrough ? t.editRun : playthroughs.length ? t.newReplay : t.newRun}
        <Typography color="text.secondary">{game.name}</Typography>
      </DialogTitle>
      <DialogContent>
        <Stack spacing={3} sx={{ pt: 1 }}>
          <Stack direction="row" spacing={1.5}>
            <TextField
              fullWidth
              type="date"
              label={t.started}
              value={startedAt}
              onChange={(e) => setStartedAt(e.target.value)}
              slotProps={{ inputLabel: { shrink: true } }}
            />
            <TextField
              fullWidth
              type="date"
              label={t.finished}
              value={finishedAt}
              error={badOrder}
              helperText={badOrder ? t.badOrder : t.finishedHelp}
              onChange={(e) => setFinishedAt(e.target.value)}
              slotProps={{ inputLabel: { shrink: true } }}
            />
          </Stack>
          {!finishedAt && (
            <Button startIcon={<EventAvailableIcon />} onClick={() => setFinishedAt(today())} sx={{ alignSelf: "flex-start", mt: "8px !important" }}>
              {t.finishedToday}
            </Button>
          )}
          {tagSection(t.challengesOf(game.name), availableTags.filter((x) => x.gameId !== null), game.id, t.newChallenge)}
          {tagSection(t.tags, availableTags.filter((x) => x.gameId === null), null, t.newTag)}
          <TextField
            label={t.notes}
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
          <Button color="error" onClick={() => setDeleting(true)} sx={{ mr: "auto" }}>{t.delete}</Button>
        )}
        <Button onClick={guard.close}>{t.cancel}</Button>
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
          {t.save}
        </Button>
      </DialogActions>
      {guard.dialog}
      {playthrough && (
        <ConfirmDialog
          open={deleting}
          title={t.deleteRunTitle}
          text={t.deleteRunText}
          action={t.delete}
          onClose={() => setDeleting(false)}
          onConfirm={() => remove.run(playthrough.id)}
        />
      )}
    </Dialog>
  );
}
