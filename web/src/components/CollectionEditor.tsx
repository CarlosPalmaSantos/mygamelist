import AddIcon from "@mui/icons-material/Add";
import ArrowDownwardIcon from "@mui/icons-material/ArrowDownward";
import ArrowUpwardIcon from "@mui/icons-material/ArrowUpward";
import CloseIcon from "@mui/icons-material/Close";
import StarIcon from "@mui/icons-material/Star";
import StarBorderIcon from "@mui/icons-material/StarBorder";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Chip from "@mui/material/Chip";
import Dialog from "@mui/material/Dialog";
import DialogActions from "@mui/material/DialogActions";
import DialogContent from "@mui/material/DialogContent";
import DialogTitle from "@mui/material/DialogTitle";
import IconButton from "@mui/material/IconButton";
import Stack from "@mui/material/Stack";
import TextField from "@mui/material/TextField";
import Typography from "@mui/material/Typography";
import useMediaQuery from "@mui/material/useMediaQuery";
import type { Collection, CollectionChanges, CollectionDetail, CollectionOrder, Game, OrderChange } from "@mygamelist/shared";
import { type ReactNode, useRef, useState } from "react";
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

/** An order on the form. New ones have no id yet; `key` tells them apart. */
interface Draft {
  key: number;
  id?: number;
  name: string;
  games: number[];
}

interface Form {
  name: string;
  description: string;
  games: Game[];
  secondary: Set<number>;
  orders: Draft[];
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
  const appended = [...old.filter((id) => ids.includes(id)), ...add];
  const secondary = ids.filter((id) => form.secondary.has(id) && !oldSecondary.has(id));
  const main = ids.filter((id) => !form.secondary.has(id) && oldSecondary.has(id));

  const orders: OrderChange[] = (before?.orders ?? []).filter((o) => !form.orders.some((d) => d.id === o.id)).map((o) => ({ id: o.id, delete: true }));
  for (const draft of form.orders) {
    const was: CollectionOrder | undefined = before?.orders.find((o) => o.id === draft.id);
    // Leaving the collection takes a game out of its orders by itself.
    const renamed = draft.name.trim() !== was?.name;
    const reordered = draft.games.join() !== was?.games.filter((id) => ids.includes(id)).join();
    if (!was) orders.push({ name: draft.name.trim(), games: draft.games });
    else if (renamed || reordered) orders.push({ id: was.id, ...(renamed && { name: draft.name.trim() }), ...(reordered && { games: draft.games }) });
  }

  const versions = ids.flatMap((game) => {
    // A game with a place of its own is no longer a version of another.
    const own = (list: Game[]) => list.map((v) => v.id).filter((id) => !ids.includes(id));
    const alternatives = own(form.versions.get(game) ?? []);
    const was = own(before?.items.find((g) => g.id === game)?.versions ?? []);
    return alternatives.join() === was.join() ? [] : [{ game, alternatives }];
  });

  return {
    ...(versions.length && { versions }),
    ...(name !== (before?.name ?? "") && { name }),
    ...(description !== (before?.description ?? "") && { description }),
    ...(add.length && { add }),
    ...(remove.length && { remove }),
    ...(appended.join() !== ids.join() && { order: ids }),
    ...(secondary.length && { secondary }),
    ...(main.length && { main }),
    ...(orders.length && { orders }),
  };
}

const moved = <T,>(list: T[], from: number, to: number) => {
  const next = [...list];
  next.splice(to, 0, ...next.splice(from, 1));
  return next;
};

/** A numbered game of the list or of an order, with its arrows and whatever else acts on it. */
function Row({ game, at, count, onMove, under, before, after }: { game: Game; at: number; count: number; onMove(to: number): void; under?: ReactNode; before?: ReactNode; after: ReactNode }) {
  const t = useMessages();
  return (
    // On a phone the buttons go under the title, which would not fit beside them.
    <Box component="li" sx={{ display: "flex", flexWrap: { xs: "wrap", sm: "nowrap" }, alignItems: "center", gap: { xs: 0.5, sm: 1 } }}>
      <Typography color="text.secondary" sx={{ width: 24, textAlign: "right", flexShrink: 0 }}>{at + 1}</Typography>
      <Box sx={{ width: 32, flexShrink: 0 }}><Cover game={game} radius={1} /></Box>
      <Box sx={{ flex: { xs: "1 1 calc(100% - 72px)", sm: 1 }, minWidth: 0 }}>
        <Typography sx={{ overflowWrap: "anywhere" }}>{game.name}</Typography>
        {under}
      </Box>
      <Box sx={{ display: "flex", ml: "auto", gap: { sm: 1 } }}>
        {before}
        <IconButton size="small" aria-label={t.moveUp(game.name)} disabled={at === 0} onClick={() => onMove(at - 1)}><ArrowUpwardIcon fontSize="small" /></IconButton>
        <IconButton size="small" aria-label={t.moveDown(game.name)} disabled={at === count - 1} onClick={() => onMove(at + 1)}><ArrowDownwardIcon fontSize="small" /></IconButton>
        {after}
      </Box>
    </Box>
  );
}

const LIST = { m: 0, p: 0, listStyle: "none" };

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
  const [drafts, setDrafts] = useState<Draft[]>(() => before?.orders.map((o) => ({ ...o, key: o.id })) ?? []);
  const [versions, setVersions] = useState(() => new Map<number, Game[]>(before?.items.map((g) => [g.id, g.versions])));
  /** The game whose versions are being edited. */
  const [versionsFor, setVersionsFor] = useState<Game | null>(null);
  /** Key of the order being edited; null for the whole list. */
  const [tab, setTab] = useState<number | null>(null);
  const newKey = useRef(0);
  const [note, setNote] = useState("");
  const [adding, setAdding] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const proposing = before !== null && !before.canEdit;

  const ids = new Set(games.map((g) => g.id));
  // Games taken out of the collection are out of its orders, and come back with them if added again.
  const orders = drafts.map((d) => ({ ...d, games: d.games.filter((id) => ids.has(id)) }));
  const changes = diff(before, { name, description, games, secondary, orders, versions });
  const versionsOf = (id: number) => (versions.get(id) ?? []).filter((v) => !ids.has(v.id));
  const changed = Object.keys(changes).length > 0;
  const complete = orders.every((o) => o.name.trim() && o.games.length) && new Set(orders.map((o) => o.name.trim().toLowerCase())).size === orders.length;
  const order = orders.find((o) => o.key === tab);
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

  const update = (changes: Partial<Draft>) => setDrafts((list) => list.map((d) => (d.key === tab ? { ...d, ...changes } : d)));
  const addOrder = () => {
    // Negative, so it cannot clash with the ids of the orders that exist.
    const key = --newKey.current;
    // Starting from the whole list is quicker than adding games one by one.
    setDrafts((list) => [...list, { key, name: "", games: games.map((g) => g.id) }]);
    setTab(key);
  };
  const toggleSecondary = (id: number) =>
    setSecondary((prev) => {
      const next = new Set(prev);
      if (!next.delete(id)) next.add(id);
      return next;
    });
  const tabChip = (key: number | null, label: string) => {
    const on = key === (order?.key ?? null);
    return <Chip key={key ?? "all"} label={label} aria-pressed={on} color={on ? "primary" : "default"} variant={on ? "filled" : "outlined"} onClick={() => setTab(key)} />;
  };

  return (
    <Dialog open onClose={guard.close} fullWidth maxWidth="sm" fullScreen={phone} slotProps={{ paper: { sx: phone ? { borderRadius: 0, pt: "var(--safe-top)", pb: "var(--safe-bottom)" } : {} } }}>
      <DialogTitle>{proposing ? t.proposeChanges : before ? t.editCollection : t.newCollection}</DialogTitle>
      <DialogContent>
        <Stack spacing={2} sx={{ pt: 1 }}>
          <TextField autoFocus={!before} label={t.name} value={name} onChange={(e) => setName(e.target.value)} slotProps={{ htmlInput: { maxLength: 80 } }} />
          <TextField multiline minRows={2} label={t.summary} value={description} onChange={(e) => setDescription(e.target.value)} slotProps={{ htmlInput: { maxLength: 2000 } }} />
          <Box sx={{ display: "flex", flexWrap: "wrap", gap: 1, alignItems: "center", justifyContent: "space-between" }}>
            <Typography sx={{ fontWeight: 600 }}>{t.gamesInOrder}</Typography>
            <Button startIcon={<AddIcon />} onClick={() => setAdding(true)}>{t.addGames}</Button>
          </Box>
          {games.length > 0 && (
            <Box role="group" aria-label={t.orders} sx={{ display: "flex", flexWrap: "wrap", gap: 1 }}>
              {tabChip(null, t.allGames)}
              {orders.map((o) => tabChip(o.key, o.name.trim() || t.newOrder))}
              {orders.length < 10 && <Chip icon={<AddIcon />} label={t.newOrder} variant="outlined" onClick={addOrder} />}
            </Box>
          )}

          {order ? (
            <>
              <TextField key={order.key} autoFocus={!order.id} size="small" label={t.orderName} value={order.name} onChange={(e) => update({ name: e.target.value })} slotProps={{ htmlInput: { maxLength: 60 } }} />
              <Stack component="ol" spacing={0.5} sx={LIST}>
                {order.games.map((id, i) => {
                  const game = games.find((g) => g.id === id)!;
                  return (
                    <Row
                      key={id}
                      game={game}
                      at={i}
                      count={order.games.length}
                      onMove={(to) => update({ games: moved(order.games, i, to) })}
                      after={<IconButton size="small" aria-label={t.removeFromOrder(game.name)} onClick={() => update({ games: order.games.filter((x) => x !== id) })}><CloseIcon fontSize="small" /></IconButton>}
                    />
                  );
                })}
              </Stack>
              {order.games.length < games.length && (
                <Box>
                  <Typography variant="subtitle2" sx={{ mb: 1 }}>{t.notInOrder}</Typography>
                  <Box sx={{ display: "flex", flexWrap: "wrap", gap: 1 }}>
                    {games.filter((g) => !order.games.includes(g.id)).map((g) => (
                      <Chip key={g.id} icon={<AddIcon />} label={g.name} variant="outlined" aria-label={t.addToOrder(g.name)} onClick={() => update({ games: [...order.games, g.id] })} />
                    ))}
                  </Box>
                </Box>
              )}
              <Button color="error" onClick={() => setDrafts((list) => list.filter((d) => d.key !== order.key))} sx={{ alignSelf: "flex-start" }}>{t.deleteOrder}</Button>
            </>
          ) : (
            <>
              {games.length > 0 && <Typography variant="body2" color="text.secondary">{t.starHelp}</Typography>}
              <Stack component="ol" spacing={0.5} sx={LIST}>
                {games.map((game, i) => {
                  const extra = secondary.has(game.id);
                  return (
                    <Row
                      key={game.id}
                      game={game}
                      at={i}
                      count={games.length}
                      onMove={(to) => setGames((list) => moved(list, i, to))}
                      under={
                        <Button size="small" onClick={() => setVersionsFor(game)} sx={{ minHeight: 0, p: 0, fontWeight: 500 }}>
                          {t.versionsButton(versionsOf(game.id).length)}
                        </Button>
                      }
                      before={
                        <IconButton size="small" color={extra ? "default" : "warning"} aria-label={extra ? t.secondaryGame(game.name) : t.mainGame(game.name)} onClick={() => toggleSecondary(game.id)}>
                          {extra ? <StarBorderIcon fontSize="small" /> : <StarIcon fontSize="small" />}
                        </IconButton>
                      }
                      after={<IconButton size="small" aria-label={t.removeGame(game.name)} onClick={() => setGames(games.filter((g) => g.id !== game.id))}><CloseIcon fontSize="small" /></IconButton>}
                    />
                  );
                })}
              </Stack>
            </>
          )}
          {!complete && <Typography variant="body2" color="error">{t.orderIncomplete}</Typography>}
          {proposing && <TextField label={t.note} value={note} onChange={(e) => setNote(e.target.value)} slotProps={{ htmlInput: { maxLength: 500 } }} />}
        </Stack>
      </DialogContent>
      <DialogActions sx={{ p: 2 }}>
        {before?.canEdit && <Button color="error" disabled={remove.busy} onClick={() => setDeleting(true)} sx={{ mr: "auto" }}>{t.delete}</Button>}
        <Button onClick={guard.close}>{t.cancel}</Button>
        <Button
          variant="contained"
          disabled={!name.trim() || !changed || !complete || save.busy || propose.busy}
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
          taken={new Set([...ids, ...games.filter((g) => g.id !== versionsFor.id).flatMap((g) => versionsOf(g.id).map((v) => v.id))])}
          onChange={(list) => setVersions((map) => new Map(map).set(versionsFor.id, list))}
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
