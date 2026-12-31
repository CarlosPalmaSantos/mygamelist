import AddIcon from "@mui/icons-material/Add";
import ArrowBackIcon from "@mui/icons-material/ArrowBack";
import CloseIcon from "@mui/icons-material/Close";
import EditIcon from "@mui/icons-material/Edit";
import PublicIcon from "@mui/icons-material/Public";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import ButtonBase from "@mui/material/ButtonBase";
import Chip from "@mui/material/Chip";
import IconButton from "@mui/material/IconButton";
import LinearProgress from "@mui/material/LinearProgress";
import Typography from "@mui/material/Typography";
import type { FolderDetail } from "@mygamelist/shared";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Link, useNavigate, useParams } from "react-router";
import { api } from "../api.ts";
import { AddGamesDialog } from "../components/AddGamesDialog.tsx";
import { Cover } from "../components/Cover.tsx";
import { FolderDialog } from "../components/FolderDialog.tsx";
import { GAME_GRID } from "../components/grid.ts";
import { Empty, Loaded, Page } from "../components/Page.tsx";
import { StatusButton } from "../components/status.tsx";
import { useMessages } from "../i18n.ts";
import { useAction } from "../queries.ts";

export function FolderPage() {
  const t = useMessages();
  const id = Number(useParams().id);
  const query = useQuery({ queryKey: ["folder", id], queryFn: () => api.folder(id) });
  const navigate = useNavigate();
  return (
    <Page>
      <IconButton aria-label={t.back} onClick={() => navigate("/folders")} sx={{ ml: -1, mb: 1 }}>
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
      <Box sx={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 1, mt: 1 }}>
        {folder.public && <Chip size="small" color="secondary" icon={<PublicIcon />} label={t.publicBadge} />}
        {!folder.mine && <Typography color="text.secondary">{t.by(folder.owner)}</Typography>}
      </Box>
      {folder.description && <Typography sx={{ mt: 1.5, maxWidth: "68ch", whiteSpace: "pre-line" }}>{folder.description}</Typography>}
      {folder.games > 0 && (
        <Box sx={{ mt: 2, maxWidth: 420 }}>
          <Typography variant="body2" color="text.secondary" sx={{ mb: 0.5 }}>{t.progress(folder.done, folder.games)}</Typography>
          <LinearProgress variant="determinate" value={(100 * folder.done) / folder.games} aria-label={t.progress(folder.done, folder.games)} sx={{ height: 8, borderRadius: 4 }} />
        </Box>
      )}
      {folder.mine && (
        <Box sx={{ display: "flex", flexWrap: "wrap", gap: 1, mt: 2 }}>
          <Button variant="contained" startIcon={<AddIcon />} onClick={() => setAdding(true)}>{t.addGames}</Button>
          <Button startIcon={<EditIcon />} onClick={() => setEditing(true)}>{t.editFolder}</Button>
        </Box>
      )}

      {folder.items.length ? (
        <Box sx={{ ...GAME_GRID, mt: 3 }}>
          {folder.items.map((game) => (
            <Box key={game.id} sx={{ position: "relative", minWidth: 0 }}>
              <ButtonBase component={Link} to={`/game/${game.id}`} sx={{ display: "block", width: "100%", textAlign: "left", borderRadius: "16px 16px 4px 4px", "&:focus-visible": { outline: "3px solid", outlineColor: "primary.main" } }}>
                <Cover game={game} />
                <Typography noWrap sx={{ mt: 1, px: 0.5, fontWeight: 600 }}>{game.name}</Typography>
                <Typography variant="body2" color="text.secondary" sx={{ px: 0.5, pb: 0.5 }}>{game.releaseDate?.slice(0, 4) || "\u00a0"}</Typography>
              </ButtonBase>
              <Box sx={{ position: "absolute", inset: "0 0 auto 0", aspectRatio: "3 / 4", p: 1, display: "flex", alignItems: "flex-end", pointerEvents: "none", "& > *": { pointerEvents: "auto" } }}>
                <StatusButton game={game} status={game.status} />
              </Box>
              {folder.mine && (
                <IconButton
                  size="small"
                  aria-label={t.removeFromFolder(game.name)}
                  disabled={put.busy}
                  onClick={() => put.run(folder.id, game.id, false)}
                  sx={{ position: "absolute", top: 8, right: 8, color: "#fff", bgcolor: "rgba(10, 15, 14, 0.86)", "&:hover": { bgcolor: "#0a0f0e" } }}
                >
                  <CloseIcon fontSize="small" />
                </IconButton>
              )}
            </Box>
          ))}
        </Box>
      ) : (
        <Empty title={t.emptyFolder} />
      )}

      {editing && <FolderDialog folder={folder} onClose={() => setEditing(false)} onDeleted={() => navigate("/folders", { replace: true })} />}
      {adding && <AddGamesDialog folder={folder} onClose={() => setAdding(false)} />}
    </>
  );
}
