import AddIcon from "@mui/icons-material/Add";
import CloseIcon from "@mui/icons-material/Close";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Dialog from "@mui/material/Dialog";
import DialogActions from "@mui/material/DialogActions";
import DialogContent from "@mui/material/DialogContent";
import DialogTitle from "@mui/material/DialogTitle";
import IconButton from "@mui/material/IconButton";
import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";
import type { Game } from "@mygamelist/shared";
import { useQuery } from "@tanstack/react-query";
import { type ReactNode, useState } from "react";
import { api } from "../api.ts";
import { useMessages } from "../i18n.ts";
import { AddGamesDialog } from "./AddGamesDialog.tsx";
import { Cover } from "./Cover.tsx";
import { useToast } from "./Toast.tsx";

interface Props {
  game: Game;
  versions: Game[];
  /** Ids that cannot be added: the collection's games and the versions of the others. */
  taken: Set<number>;
  onChange(versions: Game[]): void;
  onClose(): void;
}

/** The remakes, remasters and other ways to play one game of a collection. */
export function VersionsDialog({ game, versions, taken, onChange, onClose }: Props) {
  const t = useMessages();
  const toast = useToast();
  const [searching, setSearching] = useState(false);
  const related = useQuery({ queryKey: ["versions", game.id], queryFn: () => api.versions(game.id) });
  const inside = new Set(versions.map((v) => v.id));
  const suggestions = (related.data ?? []).filter((g) => !inside.has(g.id) && !taken.has(g.id));

  const row = (g: Game, action: ReactNode) => (
    <Box component="li" key={g.id} sx={{ display: "flex", alignItems: "center", gap: 1.5 }}>
      <Box sx={{ width: 32, flexShrink: 0 }}><Cover game={g} radius={1} /></Box>
      <Box sx={{ flex: 1, minWidth: 0 }}>
        <Typography sx={{ overflowWrap: "anywhere" }}>{g.name}</Typography>
        <Typography variant="body2" color="text.secondary" noWrap>{[g.releaseDate?.slice(0, 4), g.platforms.join(", ")].filter(Boolean).join(" · ")}</Typography>
      </Box>
      {action}
    </Box>
  );
  const list = { m: 0, p: 0, listStyle: "none" };

  return (
    <Dialog open onClose={onClose} fullWidth maxWidth="xs">
      <DialogTitle>{t.versionsOf(game.name)}</DialogTitle>
      <DialogContent>
        <Stack spacing={2}>
          {versions.length ? (
            <Stack component="ul" spacing={1} sx={list}>
              {versions.map((v) => row(v, <IconButton aria-label={t.removeGame(v.name)} onClick={() => onChange(versions.filter((x) => x.id !== v.id))}><CloseIcon fontSize="small" /></IconButton>))}
            </Stack>
          ) : (
            <Typography color="text.secondary">{t.noVersions}</Typography>
          )}
          {suggestions.length > 0 && (
            <Box>
              <Typography variant="subtitle2" sx={{ mb: 1 }}>{t.suggestedVersions}</Typography>
              <Stack component="ul" spacing={1} sx={list}>
                {suggestions.map((s) => row(s, <IconButton aria-label={t.addVersion(s.name)} onClick={() => onChange([...versions, s])}><AddIcon fontSize="small" /></IconButton>))}
              </Stack>
            </Box>
          )}
          <Button startIcon={<AddIcon />} onClick={() => setSearching(true)} sx={{ alignSelf: "flex-start" }}>{t.searchVersion}</Button>
        </Stack>
      </DialogContent>
      <DialogActions sx={{ p: 2 }}>
        <Button onClick={onClose}>{t.done}</Button>
      </DialogActions>
      {searching && (
        <AddGamesDialog
          from="all"
          inside={inside}
          onToggle={(g, add) => {
            if (add && (g.id === game.id || taken.has(g.id))) toast(t.alreadyInCollection);
            else onChange(add ? [...versions, g] : versions.filter((v) => v.id !== g.id));
          }}
          onClose={() => setSearching(false)}
        />
      )}
    </Dialog>
  );
}
