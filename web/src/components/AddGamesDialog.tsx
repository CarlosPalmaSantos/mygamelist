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
import { useEffect, useState } from "react";
import { api } from "../api.ts";
import { useMessages } from "../i18n.ts";
import { Cover } from "./Cover.tsx";
import { Loaded } from "./Page.tsx";
import { SearchField } from "./SearchField.tsx";

interface Props {
  /** "list" offers the user's own games, "all" searches every game. */
  from: "list" | "all";
  inside: Set<number>;
  busy?: boolean;
  onToggle(game: Game, add: boolean): void;
  onClose(): void;
}

const fold = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

/** Puts games in, or takes them out of, a folder or collection without leaving it. */
export function AddGamesDialog({ from, inside, busy, onToggle, onClose }: Props) {
  const t = useMessages();
  // A phone has no width to spare: the dialog takes the screen and the button is only its icon.
  const phone = useMediaQuery((theme) => theme.breakpoints.down("sm"));
  const [text, setText] = useState("");
  const [q, setQ] = useState("");

  useEffect(() => {
    const timer = setTimeout(() => setQ(text.trim()), 400);
    return () => clearTimeout(timer);
  }, [text]);

  const search = useQuery({
    queryKey: ["search", q],
    queryFn: async () => (await api.search(q)).games,
    enabled: from === "all" && q !== "",
    placeholderData: keepPreviousData,
  });
  const list = useQuery({ queryKey: ["library"], queryFn: api.library, enabled: from === "list" });
  const query = from === "all" ? search : list;
  const games: Game[] | undefined =
    from === "all" ? search.data : list.data?.map((e) => e.game).filter((g) => fold(g.name).includes(fold(text.trim()))).sort((a, b) => a.name.localeCompare(b.name));

  return (
    <Dialog open onClose={onClose} fullWidth maxWidth="sm" fullScreen={phone} slotProps={{ paper: { sx: phone ? { borderRadius: 0, pt: "var(--safe-top)", pb: "var(--safe-bottom)" } : {} } }}>
      <DialogTitle>{t.addGames}</DialogTitle>
      <DialogContent sx={{ height: { sm: "60dvh" } }}>
        <Box sx={{ pt: 0.5 }}>
          <SearchField autoFocus label={from === "list" ? t.filter : t.findGame} value={text} onChange={setText} />
        </Box>
        {from === "list" && <Typography variant="body2" color="text.secondary" sx={{ mt: 1 }}>{t.onlyListed}</Typography>}
        {(from === "list" || q !== "") && (
          <Loaded query={{ ...query, data: games } as typeof search}>
            {(found) => (
              <Stack spacing={1} sx={{ mt: 2 }}>
                {found.map((game) => {
                  const added = inside.has(game.id);
                  return (
                    <Box key={game.id} sx={{ display: "flex", alignItems: "center", gap: 1.5 }}>
                      <Box sx={{ width: 40, flexShrink: 0 }}><Cover game={game} radius={1} /></Box>
                      <Box sx={{ flex: 1, minWidth: 0 }}>
                        <Typography sx={{ fontWeight: 600, overflowWrap: "anywhere" }}>{game.name}</Typography>
                        <Typography variant="body2" color="text.secondary">{game.releaseDate?.slice(0, 4)}</Typography>
                      </Box>
                      {phone ? (
                        <IconButton
                          color="primary"
                          aria-pressed={added}
                          aria-label={`${added ? t.added : t.add}: ${game.name}`}
                          disabled={busy}
                          onClick={() => onToggle(game, !added)}
                          sx={{ border: 1, ...(added && { bgcolor: "primary.main", color: "primary.contrastText", "&:hover": { bgcolor: "primary.main" } }) }}
                        >
                          {added ? <CheckIcon /> : <AddIcon />}
                        </IconButton>
                      ) : (
                        <Button
                          variant={added ? "contained" : "outlined"}
                          startIcon={added ? <CheckIcon /> : <AddIcon />}
                          aria-pressed={added}
                          aria-label={`${added ? t.added : t.add}: ${game.name}`}
                          disabled={busy}
                          onClick={() => onToggle(game, !added)}
                        >
                          {added ? t.added : t.add}
                        </Button>
                      )}
                    </Box>
                  );
                })}
                {!found.length && <Typography color="text.secondary">{text.trim() ? t.noResults(text.trim()) : t.noGames}</Typography>}
              </Stack>
            )}
          </Loaded>
        )}
      </DialogContent>
      <DialogActions sx={{ p: 2 }}>
        <Button onClick={onClose}>{t.done}</Button>
      </DialogActions>
    </Dialog>
  );
}
