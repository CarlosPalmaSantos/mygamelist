import AddIcon from "@mui/icons-material/Add";
import FolderIcon from "@mui/icons-material/Folder";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { useNavigate } from "react-router";
import { api } from "../api.ts";
import { useMessages } from "../i18n.ts";
import { CARD_GRID, FolderCard } from "./FolderCard.tsx";
import { FolderDialog } from "./FolderDialog.tsx";
import { Empty, Loaded } from "./Page.tsx";

/** The folders tab of "My games". */
export function FolderList() {
  const t = useMessages();
  const query = useQuery({ queryKey: ["folders"], queryFn: api.folders });
  const [creating, setCreating] = useState(false);
  const navigate = useNavigate();
  return (
    <>
      <Button variant="contained" startIcon={<AddIcon />} onClick={() => setCreating(true)} sx={{ mb: 2 }}>{t.newFolder}</Button>
      <Loaded query={query}>
        {(folders) =>
          folders.length ? (
            <Box sx={CARD_GRID}>
              {folders.map((folder) => (
                <FolderCard key={folder.id} folder={folder} to={`/folders/${folder.id}`} detail={t.progress(folder.done, folder.games)} icon={<FolderIcon fontSize="large" />} />
              ))}
            </Box>
          ) : (
            <Empty title={t.noFolders}>{t.noFoldersHelp}</Empty>
          )
        }
      </Loaded>
      {creating && <FolderDialog folder={null} onClose={() => setCreating(false)} onSaved={(folder) => navigate(`/folders/${folder.id}`)} />}
    </>
  );
}
