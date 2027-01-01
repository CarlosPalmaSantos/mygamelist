import PlayIcon from "@mui/icons-material/PlayArrow";
import SkipIcon from "@mui/icons-material/SkipNext";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import FormControlLabel from "@mui/material/FormControlLabel";
import MenuItem from "@mui/material/MenuItem";
import Paper from "@mui/material/Paper";
import Switch from "@mui/material/Switch";
import TextField from "@mui/material/TextField";
import Typography from "@mui/material/Typography";
import type { CollectionDetail, CollectionItem } from "@mygamelist/shared";
import { Link } from "react-router";
import { api } from "../api.ts";
import { useMessages } from "../i18n.ts";
import { useAction } from "../queries.ts";
import { Cover } from "./Cover.tsx";
import { StatusButton } from "./status.tsx";

export const shownVersion = (item: CollectionItem) => item.versions.find((v) => v.id === item.shown) ?? item;

/** The viewer's way through a collection: in which order, and what to play now. */
export function RunCard({ collection, viewing }: { collection: CollectionDetail; viewing: number | null }) {
  const t = useMessages();
  const play = useAction(api.play);
  const stop = useAction(api.stopPlaying);
  const skip = useAction(api.skip);
  const { run } = collection;
  if (!collection.items.length) return null;
  if (!run) {
    return (
      <Button variant="contained" startIcon={<PlayIcon />} disabled={play.busy} onClick={() => play.run(collection.id, { order: viewing, secondary: true })} sx={{ mt: 2 }}>
        {t.playCollection}
      </Button>
    );
  }
  const [current, then] = collection.upcoming.flatMap((id) => collection.items.find((i) => i.id === id) ?? []);
  const game = current && shownVersion(current);
  return (
    <Paper component="section" sx={{ mt: 2, p: 2, borderRadius: 5, maxWidth: 560, border: 2, borderColor: "primary.main" }}>
      <Box sx={{ display: "flex", flexWrap: "wrap", gap: 1.5, alignItems: "center" }}>
        <TextField
          select
          size="small"
          label={t.playingInOrder}
          value={run.order ?? 0}
          onChange={(e) => play.run(collection.id, { order: Number(e.target.value) || null, secondary: run.secondary })}
          sx={{ minWidth: 190, flex: 1 }}
        >
          <MenuItem value={0}>{t.byDate}</MenuItem>
          {collection.orders.map((o) => <MenuItem key={o.id} value={o.id}>{o.name}</MenuItem>)}
        </TextField>
        <FormControlLabel
          label={t.withSecondary}
          control={<Switch checked={run.secondary} disabled={play.busy} onChange={(e) => play.run(collection.id, { order: run.order, secondary: e.target.checked })} />}
        />
      </Box>
      {current && game ? (
        <Box sx={{ display: "flex", gap: 2, mt: 2 }}>
          <Box component={Link} to={`/game/${game.id}`} sx={{ width: 84, flexShrink: 0 }} aria-label={game.name}><Cover game={game} radius={2} /></Box>
          <Box sx={{ minWidth: 0 }}>
            <Typography variant="overline" color="primary">{game.status === "playing" ? t.playingNow : t.upNext}</Typography>
            <Typography sx={{ fontWeight: 700, fontSize: 18, overflowWrap: "anywhere" }}>{game.name}</Typography>
            <Box sx={{ display: "flex", flexWrap: "wrap", gap: 1, mt: 1 }}>
              <StatusButton game={game} status={game.status} />
              <Button size="small" startIcon={<SkipIcon />} disabled={skip.busy} onClick={() => skip.run(collection.id, current.id, true)}>{t.skip}</Button>
            </Box>
          </Box>
        </Box>
      ) : (
        <Typography sx={{ mt: 2, fontWeight: 600 }}>{t.nothingLeft}</Typography>
      )}
      {then && <Typography variant="body2" color="text.secondary" sx={{ mt: 1.5, overflowWrap: "anywhere" }}>{t.afterThat(shownVersion(then).name)}</Typography>}
      <Button size="small" color="inherit" disabled={stop.busy} onClick={() => stop.run(collection.id)} sx={{ mt: 1 }}>{t.stopPlaying}</Button>
    </Paper>
  );
}
