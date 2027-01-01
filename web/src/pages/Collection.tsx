import ArrowBackIcon from "@mui/icons-material/ArrowBack";
import BookmarkIcon from "@mui/icons-material/Bookmark";
import BookmarkBorderIcon from "@mui/icons-material/BookmarkBorder";
import EditIcon from "@mui/icons-material/Edit";
import ReorderIcon from "@mui/icons-material/FormatListNumbered";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Chip from "@mui/material/Chip";
import FormControlLabel from "@mui/material/FormControlLabel";
import Switch from "@mui/material/Switch";
import IconButton from "@mui/material/IconButton";
import Paper from "@mui/material/Paper";
import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";
import type { CollectionDetail, Proposal } from "@mygamelist/shared";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { useNavigate, useParams } from "react-router";
import { api } from "../api.ts";
import { CollectionEditor } from "../components/CollectionEditor.tsx";
import { CollectionGame } from "../components/CollectionGame.tsx";
import { OrdersDialog } from "../components/OrdersDialog.tsx";
import { QuickVersions } from "../components/QuickVersions.tsx";
import { RunCard } from "../components/RunCard.tsx";
import { GAME_GRID } from "../components/grid.ts";
import { Empty, Loaded, Page } from "../components/Page.tsx";
import { Progress } from "../components/Progress.tsx";
import { useMessages } from "../i18n.ts";
import { useAction } from "../queries.ts";

export function CollectionPage() {
  const t = useMessages();
  const id = Number(useParams().id);
  const query = useQuery({ queryKey: ["collection", id], queryFn: () => api.collection(id) });
  const navigate = useNavigate();
  return (
    <Page>
      <IconButton aria-label={t.back} onClick={() => navigate("/collections")} sx={{ ml: -1, mb: 1 }}>
        <ArrowBackIcon />
      </IconButton>
      <Loaded query={query}>{(collection) => <Detail collection={collection} />}</Loaded>
    </Page>
  );
}

function Detail({ collection }: { collection: CollectionDetail }) {
  const t = useMessages();
  const navigate = useNavigate();
  const [editing, setEditing] = useState(false);
  const follow = useAction(api.follow);
  // Opens on the order being played.
  const [orderId, setOrderId] = useState<number | null>(collection.run?.order ?? null);
  const [sorting, setSorting] = useState(false);
  const [versionsFor, setVersionsFor] = useState<number | null>(null);
  const [mainOnly, setMainOnly] = useState(false);
  const versionsItem = collection.items.find((i) => i.id === versionsFor);
  // null, or one deleted meanwhile, lists everything by release date.
  const order = collection.orders.find((o) => o.id === orderId);
  const sequence = order ? order.games.flatMap((id) => collection.items.find((g) => g.id === id) ?? []) : collection.items;
  const items = sequence.map((item, i) => ({ item, position: i + 1 })).filter(({ item }) => !mainOnly || !item.secondary);
  return (
    <>
      <Typography variant="h4" component="h1" sx={{ overflowWrap: "anywhere" }}>{collection.name}</Typography>
      <Typography color="text.secondary" sx={{ mt: 0.5 }}>{collection.mine ? t.yours : t.by(collection.owner)}</Typography>
      {collection.description && <Typography sx={{ mt: 1.5, maxWidth: "68ch", whiteSpace: "pre-line" }}>{collection.description}</Typography>}
      <Progress done={collection.done} total={collection.games} extras={collection.extras} extrasDone={collection.extrasDone} />
      <RunCard collection={collection} viewing={order?.id ?? null} />
      <Box sx={{ display: "flex", flexWrap: "wrap", gap: 1, mt: 2 }}>
        <Button
          variant={collection.following ? "outlined" : "contained"}
          startIcon={collection.following ? <BookmarkIcon /> : <BookmarkBorderIcon />}
          aria-pressed={collection.following}
          disabled={follow.busy}
          onClick={() => follow.run(collection.id, !collection.following)}
        >
          {collection.following ? t.following : t.follow}
        </Button>
        {collection.items.length > 0 && <Button startIcon={<ReorderIcon />} onClick={() => setSorting(true)}>{t.orders}</Button>}
        <Button startIcon={<EditIcon />} onClick={() => setEditing(true)}>{collection.canEdit ? t.editCollection : t.proposeChanges}</Button>
      </Box>

      {collection.proposals.length > 0 && (
        <Box component="section" sx={{ mt: 3, maxWidth: 820 }}>
          <Typography variant="h6" component="h2" sx={{ mb: 1.5 }}>{t.proposals}</Typography>
          <Stack spacing={1.5}>
            {collection.proposals.map((p) => <ProposalCard key={p.id} collection={collection} proposal={p} />)}
          </Stack>
        </Box>
      )}

      {collection.items.length > 0 && (
        <Box sx={{ display: "flex", flexWrap: "wrap", gap: 1, mt: 3, alignItems: "center" }}>
          <Box role="group" aria-label={t.orders} sx={{ display: "flex", flexWrap: "wrap", gap: 1, mr: "auto" }}>
            {[{ id: null, name: t.byDate }, ...collection.orders].map((o) => {
              const on = o.id === (order?.id ?? null);
              return <Chip key={o.id ?? "date"} label={o.name} aria-pressed={on} color={on ? "primary" : "default"} variant={on ? "filled" : "outlined"} onClick={() => setOrderId(o.id)} />;
            })}
          </Box>
          {collection.extras > 0 && <FormControlLabel label={t.mainOnly} control={<Switch checked={mainOnly} onChange={(e) => setMainOnly(e.target.checked)} />} />}
        </Box>
      )}

      {items.length ? (
        <Box sx={{ ...GAME_GRID, mt: 2 }}>
          {items.map(({ item, position }) => <CollectionGame key={item.id} collection={collection} item={item} position={position} onVersions={() => setVersionsFor(item.id)} />)}
        </Box>
      ) : (
        <Empty title={t.emptyCollection} />
      )}

      {sorting && <OrdersDialog collection={collection} onClose={() => setSorting(false)} />}
      {versionsItem && <QuickVersions collection={collection} item={versionsItem} onClose={() => setVersionsFor(null)} />}
      {editing && <CollectionEditor collection={collection} onClose={() => setEditing(false)} onDeleted={() => navigate("/collections", { replace: true })} />}
    </>
  );
}

function ProposalCard({ collection, proposal: p }: { collection: CollectionDetail; proposal: Proposal }) {
  const t = useMessages();
  const decide = useAction(api.decide);
  const withdraw = useAction(api.withdraw);
  const names = (ids: number[]) => ids.map((id) => p.games.find((g) => g.id === id)?.name ?? "?").join(", ");
  const { name, description, add, remove, secondary, main, orders = [], versions = [] } = p.changes;
  const orderLines = orders.flatMap((o) => {
    if (o.id === undefined) return t.changeNewOrder(o.name!, names(o.games!));
    const current = collection.orders.find((x) => x.id === o.id)?.name ?? t.deletedOrder;
    if (o.delete) return t.changeOrderDelete(current);
    return [o.name !== undefined && t.changeOrderName(current, o.name), o.games && t.changeOrderGames(current, names(o.games))].filter(Boolean) as string[];
  });
  const lines = [
    name !== undefined && t.changeName(name),
    description !== undefined && t.changeDescription(description),
    add && t.changeAdd(names(add)),
    remove && t.changeRemove(names(remove)),
    secondary && t.changeSecondary(names(secondary)),
    main && t.changeMain(names(main)),
    ...orderLines,
    ...versions.map((v) => t.changeVersions(names([v.game]), v.alternatives.length ? names(v.alternatives) : "")),
  ].filter(Boolean) as string[];
  return (
    <Paper sx={{ p: 2, borderRadius: 4 }}>
      <Box sx={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 1 }}>
        <Typography sx={{ fontWeight: 600, mr: "auto" }}>{p.author}</Typography>
        <Chip size="small" label={t.proposalStatus[p.status]} color={p.status === "pending" ? "secondary" : "default"} />
      </Box>
      <Box component="ul" sx={{ my: 1, pl: 2.5 }}>
        {lines.map((line) => <Typography component="li" key={line} sx={{ overflowWrap: "anywhere" }}>{line}</Typography>)}
      </Box>
      {p.note && <Typography variant="body2" color="text.secondary" sx={{ overflowWrap: "anywhere" }}>“{p.note}”</Typography>}
      <Box sx={{ display: "flex", justifyContent: "flex-end", gap: 1, mt: 1 }}>
        {p.mine && <Button disabled={withdraw.busy} onClick={() => withdraw.run(collection.id, p.id)}>{p.status === "pending" ? t.withdraw : t.dismiss}</Button>}
        {collection.canEdit && p.status === "pending" && (
          <>
            <Button color="error" disabled={decide.busy} onClick={() => decide.run(collection.id, p.id, false)}>{t.reject}</Button>
            <Button variant="contained" disabled={decide.busy} onClick={() => decide.run(collection.id, p.id, true)}>{t.accept}</Button>
          </>
        )}
      </Box>
    </Paper>
  );
}
