import AddIcon from "@mui/icons-material/Add";
import CheckIcon from "@mui/icons-material/Check";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Dialog from "@mui/material/Dialog";
import DialogActions from "@mui/material/DialogActions";
import DialogContent from "@mui/material/DialogContent";
import DialogTitle from "@mui/material/DialogTitle";
import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";
import type { FolderDetail } from "@mygamelist/shared";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { api } from "../api.ts";
import { useMessages } from "../i18n.ts";
import { useAction } from "../queries.ts";
import { Cover } from "./Cover.tsx";
import { Loaded } from "./Page.tsx";
import { SearchField } from "./SearchField.tsx";

/** Searches all games and puts them in, or takes them out of, a folder without leaving it. */
export function AddGamesDialog({ folder, onClose }: { folder: FolderDetail; onClose(): void }) {
  const t = useMessages();
  const [text, setText] = useState("");
  const [q, setQ] = useState("");
  const put = useAction(api.setInFolder);
  const inside = new Set(folder.items.map((g) => g.id));

  useEffect(() => {
    const timer = setTimeout(() => setQ(text.trim()), 400);
    return () => clearTimeout(timer);
  }, [text]);

  const query = useQuery({ queryKey: ["search", q], queryFn: () => api.search(q), enabled: q !== "", placeholderData: keepPreviousData });

  return (
    <Dialog open onClose={onClose} fullWidth maxWidth="sm">
      <DialogTitle>{t.addGames}</DialogTitle>
      <DialogContent sx={{ height: "60dvh" }}>
        <Box sx={{ pt: 0.5 }}>
          <SearchField autoFocus label={t.findGame} value={text} onChange={setText} />
        </Box>
        {q !== "" && (
          <Loaded query={query}>
            {({ games }) => (
              <Stack spacing={1} sx={{ mt: 2 }}>
                {games.map((game) => {
                  const added = inside.has(game.id);
                  return (
                    <Box key={game.id} sx={{ display: "flex", alignItems: "center", gap: 1.5 }}>
                      <Box sx={{ width: 40, flexShrink: 0 }}><Cover game={game} radius={1} /></Box>
                      <Box sx={{ flex: 1, minWidth: 0 }}>
                        <Typography noWrap sx={{ fontWeight: 600 }}>{game.name}</Typography>
                        <Typography variant="body2" color="text.secondary">{game.releaseDate?.slice(0, 4)}</Typography>
                      </Box>
                      <Button
                        variant={added ? "contained" : "outlined"}
                        startIcon={added ? <CheckIcon /> : <AddIcon />}
                        aria-pressed={added}
                        aria-label={`${added ? t.added : t.add}: ${game.name}`}
                        disabled={put.busy}
                        onClick={() => put.run(folder.id, game.id, !added)}
                      >
                        {added ? t.added : t.add}
                      </Button>
                    </Box>
                  );
                })}
                {!games.length && <Typography color="text.secondary">{t.noResults(q)}</Typography>}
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
