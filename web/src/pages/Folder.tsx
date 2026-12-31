import AddIcon from "@mui/icons-material/Add";
import ArrowBackIcon from "@mui/icons-material/ArrowBack";
import CloseIcon from "@mui/icons-material/Close";
import EditIcon from "@mui/icons-material/Edit";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import IconButton from "@mui/material/IconButton";
import Typography from "@mui/material/Typography";
import type { FolderDetail } from "@mygamelist/shared";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { useNavigate, useParams } from "react-router";
import { api } from "../api.ts";
import { AddGamesDialog } from "../components/AddGamesDialog.tsx";
import { FolderDialog } from "../components/FolderDialog.tsx";
import { GameTile } from "../components/GameTile.tsx";
import { GAME_GRID } from "../components/grid.ts";
import { Empty, Loaded, Page } from "../components/Page.tsx";
import { Progress } from "../components/Progress.tsx";
import { useMessages } from "../i18n.ts";
import { useAction } from "../queries.ts";

const LIST = "/?view=folders";

export function FolderPage() {
  const t = useMessages();
  const id = Number(useParams().id);
  const query = useQuery({ queryKey: ["folder", id], queryFn: () => api.folder(id) });
  const navigate = useNavigate();
  return (
    <Page>
      <IconButton aria-label={t.back} onClick={() => navigate(LIST)} sx={{ ml: -1, mb: 1 }}>
        <ArrowBackIcon />
      </IconButton>
      <Loaded query={query}>{(folder) => <Detail folder={folder} />}</Loaded>
    </Page>
  );
}

function Detail({ folder }: { folder: FolderDetail }) {
  const t = useMessages();
  const navigate = useNavigate();
  const [editing, setEditing] = useState(false);
  const [adding, setAdding] = useState(false);
  const put = useAction(api.setInFolder);
  return (
    <>
      <Typography variant="h4" component="h1" sx={{ overflowWrap: "anywhere" }}>{folder.name}</Typography>
      {folder.description && <Typography sx={{ mt: 1.5, maxWidth: "68ch", whiteSpace: "pre-line" }}>{folder.description}</Typography>}
      <Progress done={folder.done} total={folder.games} />
      <Box sx={{ display: "flex", flexWrap: "wrap", gap: 1, mt: 2 }}>
        <Button variant="contained" startIcon={<AddIcon />} onClick={() => setAdding(true)}>{t.addGames}</Button>
        <Button startIcon={<EditIcon />} onClick={() => setEditing(true)}>{t.editFolder}</Button>
      </Box>

      {folder.items.length ? (
        <Box sx={{ ...GAME_GRID, mt: 3 }}>
          {folder.items.map((game) => (
            <GameTile
              key={game.id}
              game={game}
              action={
                <IconButton
                  size="small"
                  aria-label={t.removeFromFolder(game.name)}
                  disabled={put.busy}
                  onClick={() => put.run(folder.id, game.id, false)}
                  sx={{ color: "#fff", bgcolor: "rgba(10, 15, 14, 0.86)", "&:hover": { bgcolor: "#0a0f0e" } }}
                >
                  <CloseIcon fontSize="small" />
                </IconButton>
              }
            />
          ))}
        </Box>
      ) : (
        <Empty title={t.emptyFolder} />
      )}

      {editing && <FolderDialog folder={folder} onClose={() => setEditing(false)} onDeleted={() => navigate(LIST, { replace: true })} />}
      {adding && (
        <AddGamesDialog
          from="list"
          inside={new Set(folder.items.map((g) => g.id))}
          busy={put.busy}
          onToggle={(game, add) => put.run(folder.id, game.id, add)}
          onClose={() => setAdding(false)}
        />
      )}
    </>
  );
}
