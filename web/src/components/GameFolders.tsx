import AddIcon from "@mui/icons-material/Add";
import FolderIcon from "@mui/icons-material/Folder";
import FolderOutlinedIcon from "@mui/icons-material/FolderOutlined";
import Box from "@mui/material/Box";
import Chip from "@mui/material/Chip";
import Typography from "@mui/material/Typography";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { api } from "../api.ts";
import { useMessages } from "../i18n.ts";
import { useAction } from "../queries.ts";
import { FolderDialog } from "./FolderDialog.tsx";

/** The user's folders, to put this game in or take it out. */
export function GameFolders({ gameId, folderIds, listed }: { gameId: number; folderIds: number[]; listed: boolean }) {
  const t = useMessages();
  const folders = useQuery({ queryKey: ["folders"], queryFn: api.folders });
  const put = useAction(api.setInFolder);
  const [creating, setCreating] = useState(false);
  return (
    <Box>
      <Typography variant="h6" component="h2" sx={{ mb: 1.5 }}>{t.folders}</Typography>
      {!listed && <Typography color="text.secondary">{t.folderNeedsStatus}</Typography>}
      <Box sx={{ display: listed ? "flex" : "none", flexWrap: "wrap", gap: 1 }}>
        {folders.data?.map((folder) => {
          const inside = folderIds.includes(folder.id);
          return (
            <Chip
              key={folder.id}
              icon={inside ? <FolderIcon /> : <FolderOutlinedIcon />}
              label={folder.name}
              aria-pressed={inside}
              color={inside ? "secondary" : "default"}
              variant={inside ? "filled" : "outlined"}
              disabled={put.busy}
              onClick={() => put.run(folder.id, gameId, !inside)}
            />
          );
        })}
        <Chip icon={<AddIcon />} label={t.newFolder} variant="outlined" onClick={() => setCreating(true)} />
      </Box>
      {creating && <FolderDialog folder={null} onClose={() => setCreating(false)} onSaved={(folder) => put.run(folder.id, gameId, true)} />}
    </Box>
  );
}
