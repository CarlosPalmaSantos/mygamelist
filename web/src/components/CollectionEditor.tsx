import AddIcon from "@mui/icons-material/Add";
import ArrowDownwardIcon from "@mui/icons-material/ArrowDownward";
import ArrowUpwardIcon from "@mui/icons-material/ArrowUpward";
import CloseIcon from "@mui/icons-material/Close";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Dialog from "@mui/material/Dialog";
import DialogActions from "@mui/material/DialogActions";
import DialogContent from "@mui/material/DialogContent";
import DialogTitle from "@mui/material/DialogTitle";
import IconButton from "@mui/material/IconButton";
import Stack from "@mui/material/Stack";
import TextField from "@mui/material/TextField";
import Typography from "@mui/material/Typography";
import useMediaQuery from "@mui/material/useMediaQuery";
import type { Collection, CollectionChanges, CollectionDetail, Game } from "@mygamelist/shared";
import { useState } from "react";
import { api } from "../api.ts";
import { useMessages } from "../i18n.ts";
import { useAction } from "../queries.ts";
import { AddGamesDialog } from "./AddGamesDialog.tsx";
import { ConfirmDialog } from "./ConfirmDialog.tsx";
import { Cover } from "./Cover.tsx";
import { useToast } from "./Toast.tsx";

interface Props {
  /** null to make a new one. */
  collection: CollectionDetail | null;
  onClose(): void;
  onCreated?(collection: Collection): void;
  onDeleted?(): void;
}

/** What turns the collection as it was opened into what is on the form. */
function diff(before: CollectionDetail | null, name: string, description: string, games: Game[]): CollectionChanges {
  const old = before?.items.map((g) => g.id) ?? [];
  const ids = games.map((g) => g.id);
  const add = ids.filter((id) => !old.includes(id));
  const remove = old.filter((id) => !ids.includes(id));
  const appended = [...old.filter((id) => ids.includes(id)), ...add];
  return {
    ...(name.trim() !== (before?.name ?? "") && { name: name.trim() }),
    ...(description.trim() !== (before?.description ?? "") && { description: description.trim() }),
    ...(add.length && { add }),
    ...(remove.length && { remove }),
    ...(appended.join() !== ids.join() && { order: ids }),
  };
}

/** Creates or edits a collection; for those who cannot edit it, the same form sends a proposal. */
export function CollectionEditor({ collection, onClose, onCreated, onDeleted }: Props) {
  const t = useMessages();
  const toast = useToast();
  const phone = useMediaQuery((theme) => theme.breakpoints.down("sm"));
  // As it was when opened: what arrives later must not count as a change made here.
  const [before] = useState(collection);
  const [name, setName] = useState(before?.name ?? "");
  const [description, setDescription] = useState(before?.description ?? "");
  const [games, setGames] = useState<Game[]>(before?.items ?? []);
  const [note, setNote] = useState("");
  const [adding, setAdding] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const proposing = before !== null && !before.canEdit;
  const changes = diff(before, name, description, games);
  const changed = Object.keys(changes).length > 0;

  const save = useAction(api.saveCollection, (saved) => {
    onClose();
    if (!before) onCreated?.(saved);
  });
  const propose = useAction(api.propose, () => {
    onClose();
    toast(t.proposalSent);
  });
  const remove = useAction(api.deleteCollection, () => {
    onClose();
    onDeleted?.();
  });

  const move = (from: number, to: number) =>
    setGames((list) => {
      const next = [...list];
      next.splice(to, 0, ...next.splice(from, 1));
      return next;
    });

  return (
    <Dialog open onClose={onClose} fullWidth maxWidth="sm" fullScreen={phone}>
      <DialogTitle>{proposing ? t.proposeChanges : before ? t.editCollection : t.newCollection}</DialogTitle>
      <DialogContent>
        <Stack spacing={2} sx={{ pt: 1 }}>
          <TextField autoFocus={!before} label={t.name} value={name} onChange={(e) => setName(e.target.value)} slotProps={{ htmlInput: { maxLength: 80 } }} />
          <TextField multiline minRows={2} label={t.summary} value={description} onChange={(e) => setDescription(e.target.value)} slotProps={{ htmlInput: { maxLength: 2000 } }} />
          <Box sx={{ display: "flex", flexWrap: "wrap", gap: 1, alignItems: "center", justifyContent: "space-between" }}>
            <Typography sx={{ fontWeight: 600 }}>{t.gamesInOrder}</Typography>
            <Button startIcon={<AddIcon />} onClick={() => setAdding(true)}>{t.addGames}</Button>
          </Box>
          <Stack component="ol" spacing={0.5} sx={{ m: 0, p: 0, listStyle: "none" }}>
            {games.map((game, i) => (
              <Box component="li" key={game.id} sx={{ display: "flex", alignItems: "center", gap: 1 }}>
                <Typography color="text.secondary" sx={{ width: 28, textAlign: "right", flexShrink: 0 }}>{i + 1}</Typography>
                <Box sx={{ width: 32, flexShrink: 0 }}><Cover game={game} radius={1} /></Box>
                <Typography noWrap sx={{ flex: 1, minWidth: 0 }}>{game.name}</Typography>
                <IconButton size="small" aria-label={t.moveUp(game.name)} disabled={i === 0} onClick={() => move(i, i - 1)}><ArrowUpwardIcon fontSize="small" /></IconButton>
                <IconButton size="small" aria-label={t.moveDown(game.name)} disabled={i === games.length - 1} onClick={() => move(i, i + 1)}><ArrowDownwardIcon fontSize="small" /></IconButton>
                <IconButton size="small" aria-label={t.removeGame(game.name)} onClick={() => setGames(games.filter((g) => g.id !== game.id))}><CloseIcon fontSize="small" /></IconButton>
              </Box>
            ))}
          </Stack>
          {proposing && <TextField label={t.note} value={note} onChange={(e) => setNote(e.target.value)} slotProps={{ htmlInput: { maxLength: 500 } }} />}
        </Stack>
      </DialogContent>
      <DialogActions sx={{ p: 2 }}>
        {before?.canEdit && <Button color="error" disabled={remove.busy} onClick={() => setDeleting(true)} sx={{ mr: "auto" }}>{t.delete}</Button>}
        <Button onClick={onClose}>{t.cancel}</Button>
        <Button
          variant="contained"
          disabled={!name.trim() || !changed || save.busy || propose.busy}
          onClick={() => (proposing ? propose.run(before.id, changes, note) : save.run(before?.id ?? null, changes))}
        >
          {proposing ? t.send : t.save}
        </Button>
      </DialogActions>
      {adding && (
        <AddGamesDialog
          from="all"
          inside={new Set(games.map((g) => g.id))}
          onToggle={(game, add) => setGames((list) => (add ? [...list, game] : list.filter((g) => g.id !== game.id)))}
          onClose={() => setAdding(false)}
        />
      )}
      {before && (
        <ConfirmDialog
          open={deleting}
          title={t.deleteCollectionTitle}
          text={t.deleteCollectionText}
          action={t.delete}
          onClose={() => setDeleting(false)}
          onConfirm={() => remove.run(before.id)}
        />
      )}
    </Dialog>
  );
}
