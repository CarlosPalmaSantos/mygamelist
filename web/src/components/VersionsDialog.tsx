import AddIcon from "@mui/icons-material/Add";
import CheckIcon from "@mui/icons-material/Check";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Dialog from "@mui/material/Dialog";
import DialogActions from "@mui/material/DialogActions";
import DialogContent from "@mui/material/DialogContent";
import DialogTitle from "@mui/material/DialogTitle";
import IconButton from "@mui/material/IconButton";
import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";
import useMediaQuery from "@mui/material/useMediaQuery";
import type { Game } from "@mygamelist/shared";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { type ReactNode, useEffect, useState } from "react";
import { api } from "../api.ts";
import { useMessages } from "../i18n.ts";
import { Cover } from "./Cover.tsx";
import { SearchField } from "./SearchField.tsx";

interface Props {
  game: Game;
  versions: Game[];
  /** The other games of the collection, which can be turned into versions of this one. */
  others: Game[];
  /** Ids that cannot be added: versions of the other games. */
  taken: Set<number>;
  onChange(versions: Game[]): void;
  /** Takes a game of the collection out of its place and makes it a version. */
  onMove(game: Game): void;
  onClose(): void;
  /** Extra content and the buttons, when the dialog saves by itself. */
  footer?: ReactNode;
  actions?: ReactNode;
}

/** The remakes, remasters and other ways to play one game of a collection. */
export function VersionsDialog({ game, versions, others, taken, onChange, onMove, onClose, footer, actions }: Props) {
  const t = useMessages();
  const phone = useMediaQuery((theme) => theme.breakpoints.down("sm"));
  // Most versions share the name, so that is searched for to begin with.
  const [text, setText] = useState(game.name);
  const [q, setQ] = useState(game.name);
  useEffect(() => {
    const timer = setTimeout(() => setQ(text.trim()), 400);
    return () => clearTimeout(timer);
  }, [text]);
  const related = useQuery({ queryKey: ["versions", game.id], queryFn: () => api.versions(game.id) });
  const search = useQuery({ queryKey: ["search", q], queryFn: async () => (await api.search(q)).games, enabled: q !== "", placeholderData: keepPreviousData });

  const inside = new Set(versions.map((v) => v.id));
  const elsewhere = new Set(others.map((g) => g.id));
  const suggested = (related.data ?? []).filter((g) => g.id !== game.id && !inside.has(g.id));
  const known = new Set([game.id, ...suggested.map((g) => g.id)]);
  const found = (q ? (search.data ?? []) : []).filter((g) => !known.has(g.id) && !inside.has(g.id));

  const toggle = (g: Game) => onChange(inside.has(g.id) ? versions.filter((v) => v.id !== g.id) : [...versions, g]);

  const row = (g: Game) => {
    const added = inside.has(g.id);
    const move = !added && elsewhere.has(g.id);
    return (
      <Box component="li" key={g.id} sx={{ display: "flex", alignItems: "center", gap: 1.5 }}>
        <Box sx={{ width: 36, flexShrink: 0 }}><Cover game={g} radius={1} /></Box>
        <Box sx={{ flex: 1, minWidth: 0 }}>
          <Typography sx={{ overflowWrap: "anywhere" }}>{g.name}</Typography>
          <Typography variant="body2" color="text.secondary">
            {[g.releaseDate?.slice(0, 4), move ? t.inCollectionAlready : g.platforms.join(", ")].filter(Boolean).join(" · ")}
          </Typography>
        </Box>
        {move ? (
          <Button size="small" variant="outlined" onClick={() => onMove(g)}>{t.moveHere}</Button>
        ) : (
          <IconButton
            color="primary"
            aria-pressed={added}
            aria-label={added ? t.removeGame(g.name) : t.addVersion(g.name)}
            disabled={!added && taken.has(g.id)}
            onClick={() => toggle(g)}
            sx={{ border: 1, ...(added && { bgcolor: "primary.main", color: "primary.contrastText", "&:hover": { bgcolor: "primary.main" } }) }}
          >
            {added ? <CheckIcon /> : <AddIcon />}
          </IconButton>
        )}
      </Box>
    );
  };
  const section = (title: string, games: Game[]) =>
    games.length > 0 && (
      <Box>
        <Typography variant="subtitle2" sx={{ mb: 1 }}>{title}</Typography>
        <Stack component="ul" spacing={1} sx={{ m: 0, p: 0, listStyle: "none" }}>{games.map(row)}</Stack>
      </Box>
    );

  return (
    <Dialog open onClose={onClose} fullWidth maxWidth="sm" fullScreen={phone} slotProps={{ paper: { sx: phone ? { borderRadius: 0, pt: "var(--safe-top)", pb: "var(--safe-bottom)" } : {} } }}>
      <DialogTitle>{t.versionsOf(game.name)}</DialogTitle>
      <DialogContent sx={{ height: { sm: "65dvh" } }}>
        <Stack spacing={2.5} sx={{ pt: 0.5 }}>
          {versions.length ? section(t.chosenVersions, versions) : <Typography color="text.secondary">{t.noVersions}</Typography>}
          {section(t.suggestedVersions, suggested)}
          <SearchField label={t.findGame} value={text} onChange={setText} />
          {section(t.results, found)}
          {footer}
        </Stack>
      </DialogContent>
      <DialogActions sx={{ p: 2 }}>{actions ?? <Button onClick={onClose}>{t.done}</Button>}</DialogActions>
    </Dialog>
  );
}
