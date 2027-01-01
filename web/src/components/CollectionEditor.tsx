import AddIcon from "@mui/icons-material/Add";
import CloseIcon from "@mui/icons-material/Close";
import StarIcon from "@mui/icons-material/Star";
import StarBorderIcon from "@mui/icons-material/StarBorder";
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
import { type ReactNode, useState } from "react";
import { api } from "../api.ts";
import { useMessages } from "../i18n.ts";
import { useAction } from "../queries.ts";
import { AddGamesDialog } from "./AddGamesDialog.tsx";
import { ConfirmDialog } from "./ConfirmDialog.tsx";
import { Cover } from "./Cover.tsx";
import { useToast } from "./Toast.tsx";
import { VersionsDialog } from "./VersionsDialog.tsx";
import { useDiscardGuard } from "./useDiscardGuard.tsx";

interface Props {
  /** null to make a new one. */
  collection: CollectionDetail | null;
  onClose(): void;
  onCreated?(collection: Collection): void;
  onDeleted?(): void;
}

interface Form {
  name: string;
  description: string;
  games: Game[];
  secondary: Set<number>;
  /** Other versions, by the id of the game whose place they share. */
  versions: Map<number, Game[]>;
}

/** What turns the collection as it was opened into what is on the form. */
function diff(before: CollectionDetail | null, form: Form): CollectionChanges {
  const old = before?.items.map((g) => g.id) ?? [];
  const oldSecondary = new Set(before?.items.filter((g) => g.secondary).map((g) => g.id));
  const ids = form.games.map((g) => g.id);
  const name = form.name.trim();
  const description = form.description.trim();
  const add = ids.filter((id) => !old.includes(id));
  const remove = old.filter((id) => !ids.includes(id));
  const secondary = ids.filter((id) => form.secondary.has(id) && !oldSecondary.has(id));
  const main = ids.filter((id) => !form.secondary.has(id) && oldSecondary.has(id));
  const versions = ids.flatMap((game) => {
    // A game with a place of its own is no longer a version of another.
    const own = (list: Game[]) => list.map((v) => v.id).filter((id) => !ids.includes(id));
    const alternatives = own(form.versions.get(game) ?? []);
    const was = own(before?.items.find((g) => g.id === game)?.versions ?? []);
    return alternatives.join() === was.join() ? [] : [{ game, alternatives }];
  });

  return {
    ...(name !== (before?.name ?? "") && { name }),
    ...(description !== (before?.description ?? "") && { description }),
    ...(add.length && { add }),
    ...(remove.length && { remove }),
    ...(secondary.length && { secondary }),
    ...(main.length && { main }),
    ...(versions.length && { versions }),
  };
}

/** A game of the collection, by release date, with what acts on it. */
function Row({ game, under, children }: { game: Game; under: ReactNode; children: ReactNode }) {
  return (
    <Box component="li" sx={{ display: "flex", alignItems: "center", gap: 1 }}>
      <Box sx={{ width: 40, flexShrink: 0 }}><Cover game={game} radius={1} /></Box>
      <Box sx={{ flex: 1, minWidth: 0 }}>
        <Typography sx={{ overflowWrap: "anywhere" }}>{game.name}</Typography>
        {under}
      </Box>
      {children}
    </Box>
  );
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
  const [secondary, setSecondary] = useState(() => new Set(before?.items.filter((g) => g.secondary).map((g) => g.id)));
  const [versions, setVersions] = useState(() => new Map<number, Game[]>(before?.items.map((g) => [g.id, g.versions])));
  /** The game whose versions are being edited. */
  const [versionsFor, setVersionsFor] = useState<Game | null>(null);
  const [note, setNote] = useState("");
  const [adding, setAdding] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const proposing = before !== null && !before.canEdit;

  const ids = new Set(games.map((g) => g.id));
  const changes = diff(before, { name, description, games, secondary, versions });
  const versionsOf = (id: number) => (versions.get(id) ?? []).filter((v) => !ids.has(v.id));
  const changed = Object.keys(changes).length > 0;
  const guard = useDiscardGuard(changed || note.trim() !== "", onClose);

  const save = useAction(api.saveCollection, (saved) => {
    guard.done();
    onClose();
    if (!before) onCreated?.(saved);
  });
  const propose = useAction(api.propose, () => {
    guard.done();
    onClose();
    toast(t.proposalSent);
  });
  const remove = useAction(api.deleteCollection, () => {
    guard.done();
    onClose();
    onDeleted?.();
  });

  const toggleSecondary = (id: number) =>
    setSecondary((prev) => {
      const next = new Set(prev);
      if (!next.delete(id)) next.add(id);
      return next;
    });
  return (
    <Dialog open onClose={guard.close} fullWidth maxWidth="sm" fullScreen={phone} slotProps={{ paper: { sx: phone ? { borderRadius: 0, pt: "var(--safe-top)", pb: "var(--safe-bottom)" } : {} } }}>
      <DialogTitle>{proposing ? t.proposeChanges : before ? t.editCollection : t.newCollection}</DialogTitle>
      <DialogContent>
        <Stack spacing={2} sx={{ pt: 1 }}>
          <TextField autoFocus={!before} label={t.name} value={name} onChange={(e) => setName(e.target.value)} slotProps={{ htmlInput: { maxLength: 80 } }} />
          <TextField multiline minRows={2} label={t.summary} value={description} onChange={(e) => setDescription(e.target.value)} slotProps={{ htmlInput: { maxLength: 2000 } }} />
          <Box sx={{ display: "flex", flexWrap: "wrap", gap: 1, alignItems: "center", justifyContent: "space-between" }}>
            <Typography sx={{ fontWeight: 600 }}>{t.games}</Typography>
            <Button startIcon={<AddIcon />} onClick={() => setAdding(true)}>{t.addGames}</Button>
          </Box>
          {games.length > 0 && <Typography variant="body2" color="text.secondary">{t.starHelp}</Typography>}
          <Stack component="ul" spacing={1} sx={{ m: 0, p: 0, listStyle: "none" }}>
            {[...games].sort((a, b) => (a.releaseDate ?? "9999").localeCompare(b.releaseDate ?? "9999") || a.name.localeCompare(b.name)).map((game) => {
              const extra = secondary.has(game.id);
              return (
                <Row
                  key={game.id}
                  game={game}
                  under={
                    <Box sx={{ display: "flex", flexWrap: "wrap", columnGap: 1.5, alignItems: "center" }}>
                      <Typography variant="body2" color="text.secondary">{[game.releaseDate?.slice(0, 4), extra && t.secondary].filter(Boolean).join(" · ")}</Typography>
                      <Button size="small" onClick={() => setVersionsFor(game)} sx={{ minHeight: 0, p: 0, fontWeight: 500 }}>{t.versionsButton(versionsOf(game.id).length)}</Button>
                    </Box>
                  }
                >
                  <IconButton size="small" color={extra ? "default" : "warning"} aria-label={extra ? t.secondaryGame(game.name) : t.mainGame(game.name)} onClick={() => toggleSecondary(game.id)}>
                    {extra ? <StarBorderIcon fontSize="small" /> : <StarIcon fontSize="small" />}
                  </IconButton>
                  <IconButton size="small" aria-label={t.removeGame(game.name)} onClick={() => setGames(games.filter((g) => g.id !== game.id))}><CloseIcon fontSize="small" /></IconButton>
                </Row>
              );
            })}
          </Stack>
          {proposing && <TextField label={t.note} value={note} onChange={(e) => setNote(e.target.value)} slotProps={{ htmlInput: { maxLength: 500 } }} />}
        </Stack>
      </DialogContent>
      <DialogActions sx={{ p: 2 }}>
        {before?.canEdit && <Button color="error" disabled={remove.busy} onClick={() => setDeleting(true)} sx={{ mr: "auto" }}>{t.delete}</Button>}
        <Button onClick={guard.close}>{t.cancel}</Button>
        <Button
          variant="contained"
          disabled={!name.trim() || !changed || save.busy || propose.busy}
          onClick={() => (proposing ? propose.run(before.id, changes, note) : save.run(before?.id ?? null, changes))}
        >
          {proposing ? t.send : t.save}
        </Button>
      </DialogActions>
      {guard.dialog}
      {versionsFor && (
        <VersionsDialog
          game={versionsFor}
          versions={versionsOf(versionsFor.id)}
          others={games.filter((g) => g.id !== versionsFor.id)}
          taken={new Set(games.filter((g) => g.id !== versionsFor.id).flatMap((g) => versionsOf(g.id).map((v) => v.id)))}
          onChange={(list) => setVersions((map) => new Map(map).set(versionsFor.id, list))}
          onMove={(game) => {
            setVersions((map) => new Map(map).set(versionsFor.id, [...versionsOf(versionsFor.id), game, ...versionsOf(game.id)]));
            setGames((list) => list.filter((g) => g.id !== game.id));
          }}
          onClose={() => setVersionsFor(null)}
        />
      )}
      {adding && (
        <AddGamesDialog
          from="all"
          inside={ids}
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
