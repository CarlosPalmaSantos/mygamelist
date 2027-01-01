import { closestCenter, DndContext, type DragEndEvent, KeyboardSensor, PointerSensor, useSensor, useSensors } from "@dnd-kit/core";
import { arrayMove, SortableContext, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import AddIcon from "@mui/icons-material/Add";
import CloseIcon from "@mui/icons-material/Close";
import ContentCopyIcon from "@mui/icons-material/ContentCopy";
import DragIcon from "@mui/icons-material/DragIndicator";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Chip from "@mui/material/Chip";
import Dialog from "@mui/material/Dialog";
import DialogActions from "@mui/material/DialogActions";
import DialogContent from "@mui/material/DialogContent";
import DialogTitle from "@mui/material/DialogTitle";
import IconButton from "@mui/material/IconButton";
import Menu from "@mui/material/Menu";
import MenuItem from "@mui/material/MenuItem";
import Stack from "@mui/material/Stack";
import TextField from "@mui/material/TextField";
import Typography from "@mui/material/Typography";
import useMediaQuery from "@mui/material/useMediaQuery";
import type { CollectionDetail, CollectionItem, OrderChange } from "@mygamelist/shared";
import { useRef, useState } from "react";
import { api } from "../api.ts";
import { useMessages } from "../i18n.ts";
import { useAction } from "../queries.ts";
import { Cover } from "./Cover.tsx";
import { useToast } from "./Toast.tsx";
import { useDiscardGuard } from "./useDiscardGuard.tsx";

const MAX_ORDERS = 10;

/** An order on the form. New ones have no id yet; `key` tells them apart. */
interface Draft {
  key: number;
  id?: number;
  name: string;
  games: number[];
}

function diff(before: CollectionDetail, drafts: Draft[]): OrderChange[] {
  const changes: OrderChange[] = before.orders.filter((o) => !drafts.some((d) => d.id === o.id)).map((o) => ({ id: o.id, delete: true }));
  for (const draft of drafts) {
    const was = before.orders.find((o) => o.id === draft.id);
    const name = draft.name.trim();
    if (!was) changes.push({ name, games: draft.games });
    else {
      const renamed = name !== was.name;
      const reordered = draft.games.join() !== was.games.join();
      if (renamed || reordered) changes.push({ id: was.id, ...(renamed && { name }), ...(reordered && { games: draft.games }) });
    }
  }
  return changes;
}

function SortableGame({ item, at, onRemove }: { item: CollectionItem; at: number; onRemove(): void }) {
  const t = useMessages();
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({ id: item.id });
  return (
    <Box
      component="li"
      ref={setNodeRef}
      style={{ transform: CSS.Translate.toString(transform), transition }}
      sx={{ display: "flex", alignItems: "center", gap: 1, bgcolor: "background.paper", borderRadius: 3, p: 0.5, position: "relative", zIndex: isDragging ? 1 : 0, boxShadow: isDragging ? 6 : 0, borderLeft: item.secondary ? "4px dashed" : "4px solid", borderColor: item.secondary ? "divider" : "primary.main" }}
    >
      {/* Only the handle drags, so that the list still scrolls under a finger. */}
      <IconButton ref={setActivatorNodeRef} aria-label={t.dragGame(item.name)} {...attributes} {...listeners} sx={{ cursor: "grab", touchAction: "none" }}>
        <DragIcon />
      </IconButton>
      <Typography color="text.secondary" sx={{ width: 22, textAlign: "right", flexShrink: 0 }}>{at + 1}</Typography>
      <Box sx={{ width: 32, flexShrink: 0 }}><Cover game={item} radius={1} /></Box>
      <Box sx={{ flex: 1, minWidth: 0 }}>
        <Typography sx={{ overflowWrap: "anywhere" }}>{item.name}</Typography>
        {item.secondary && <Typography variant="body2" color="text.secondary">{t.secondary}</Typography>}
      </Box>
      <IconButton size="small" aria-label={t.removeFromOrder(item.name)} onClick={onRemove}><CloseIcon fontSize="small" /></IconButton>
    </Box>
  );
}

/** Creates and sorts the play orders of a collection; for those who cannot edit it, the same form sends a proposal. */
export function OrdersDialog({ collection, onClose }: { collection: CollectionDetail; onClose(): void }) {
  const t = useMessages();
  const toast = useToast();
  const phone = useMediaQuery((theme) => theme.breakpoints.down("sm"));
  // As it was when opened: what arrives later must not count as a change made here.
  const [before] = useState(collection);
  const [drafts, setDrafts] = useState<Draft[]>(() => before.orders.map((o) => ({ ...o, key: o.id })));
  const [tab, setTab] = useState<number | null>(() => before.orders[0]?.id ?? null);
  const [copyFrom, setCopyFrom] = useState<HTMLElement | null>(null);
  const [note, setNote] = useState("");
  const newKey = useRef(0);
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 4 } }), useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }));

  const order = drafts.find((d) => d.key === tab) ?? drafts[0];
  const changes = diff(before, drafts);
  const complete = drafts.every((o) => o.name.trim() && o.games.length) && new Set(drafts.map((o) => o.name.trim().toLowerCase())).size === drafts.length;
  const guard = useDiscardGuard(changes.length > 0, onClose);
  const finish = () => {
    guard.done();
    onClose();
  };
  const save = useAction(api.saveCollection, finish);
  const propose = useAction(api.propose, () => {
    finish();
    toast(t.proposalSent);
  });

  const update = (change: Partial<Draft>) => setDrafts((list) => list.map((d) => (d.key === order?.key ? { ...d, ...change } : d)));
  const addOrder = () => {
    // Negative, so it cannot clash with the ids of the orders that exist. It starts empty: tapping the games in turn fills it.
    const key = --newKey.current;
    setDrafts((list) => [...list, { key, name: "", games: [] }]);
    setTab(key);
  };
  const dragEnd = ({ active, over }: DragEndEvent) => {
    if (order && over && active.id !== over.id) update({ games: arrayMove(order.games, order.games.indexOf(Number(active.id)), order.games.indexOf(Number(over.id))) });
  };
  const sources = [{ key: 0, name: t.byDate, games: before.items.map((i) => i.id) }, ...drafts.filter((d) => d.key !== order?.key && d.games.length)];
  const out = order ? before.items.filter((i) => !order.games.includes(i.id)) : [];

  return (
    <Dialog open onClose={guard.close} fullWidth maxWidth="sm" fullScreen={phone} slotProps={{ paper: { sx: phone ? { borderRadius: 0, pt: "var(--safe-top)", pb: "var(--safe-bottom)" } : {} } }}>
      <DialogTitle>{t.orders}</DialogTitle>
      <DialogContent sx={{ height: { sm: "70dvh" } }}>
        <Stack spacing={2} sx={{ pt: 0.5 }}>
          <Box role="group" aria-label={t.orders} sx={{ display: "flex", flexWrap: "wrap", gap: 1 }}>
            {drafts.map((o) => {
              const on = o.key === order?.key;
              return <Chip key={o.key} label={o.name.trim() || t.newOrder} aria-pressed={on} color={on ? "primary" : "default"} variant={on ? "filled" : "outlined"} onClick={() => setTab(o.key)} />;
            })}
            {drafts.length < MAX_ORDERS && <Chip icon={<AddIcon />} label={t.newOrder} variant="outlined" onClick={addOrder} />}
          </Box>
          {!order && <Typography color="text.secondary">{t.noOrders}</Typography>}
          {order && (
            <>
              <TextField key={order.key} autoFocus={!order.id} size="small" label={t.orderName} value={order.name} onChange={(e) => update({ name: e.target.value })} slotProps={{ htmlInput: { maxLength: 60 } }} />
              <Box sx={{ display: "flex", flexWrap: "wrap", gap: 1 }}>
                <Button size="small" startIcon={<ContentCopyIcon />} aria-haspopup="menu" onClick={(e) => setCopyFrom(e.currentTarget)}>{t.copyFrom}</Button>
                {order.games.length > 0 && <Button size="small" onClick={() => update({ games: [] })}>{t.emptyOrder}</Button>}
              </Box>
              <Menu anchorEl={copyFrom} open={copyFrom !== null} onClose={() => setCopyFrom(null)}>
                {sources.map((s) => (
                  <MenuItem key={s.key} onClick={() => { update({ games: [...s.games] }); setCopyFrom(null); }}>{s.name.trim() || t.newOrder}</MenuItem>
                ))}
              </Menu>
              <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={dragEnd}>
                <SortableContext items={order.games} strategy={verticalListSortingStrategy}>
                  <Stack component="ol" spacing={0.75} sx={{ m: 0, p: 0, listStyle: "none" }}>
                    {order.games.map((id, i) => {
                      const item = before.items.find((x) => x.id === id);
                      return item && <SortableGame key={id} item={item} at={i} onRemove={() => update({ games: order.games.filter((x) => x !== id) })} />;
                    })}
                  </Stack>
                </SortableContext>
              </DndContext>
              {out.length > 0 && (
                <Box>
                  <Typography variant="subtitle2" sx={{ mb: 1 }}>{t.tapToAdd}</Typography>
                  <Stack spacing={0.75}>
                    {out.map((i) => (
                      <Button key={i.id} variant="outlined" startIcon={<AddIcon />} onClick={() => update({ games: [...order.games, i.id] })} sx={{ justifyContent: "flex-start", textAlign: "left", borderStyle: i.secondary ? "dashed" : "solid" }} aria-label={t.addToOrder(i.name)}>
                        {i.name}
                      </Button>
                    ))}
                  </Stack>
                </Box>
              )}
              <Button color="error" onClick={() => setDrafts((list) => list.filter((d) => d.key !== order.key))} sx={{ alignSelf: "flex-start" }}>{t.deleteOrder}</Button>
            </>
          )}
          {!complete && <Typography variant="body2" color="error">{t.orderIncomplete}</Typography>}
          {!before.canEdit && <TextField label={t.note} value={note} onChange={(e) => setNote(e.target.value)} slotProps={{ htmlInput: { maxLength: 500 } }} />}
        </Stack>
      </DialogContent>
      <DialogActions sx={{ p: 2 }}>
        <Button onClick={guard.close}>{t.cancel}</Button>
        <Button
          variant="contained"
          disabled={!changes.length || !complete || save.busy || propose.busy}
          onClick={() => (before.canEdit ? save.run(before.id, { orders: changes }) : propose.run(before.id, { orders: changes }, note))}
        >
          {before.canEdit ? t.save : t.send}
        </Button>
      </DialogActions>
      {guard.dialog}
    </Dialog>
  );
}
