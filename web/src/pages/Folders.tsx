import AddIcon from "@mui/icons-material/Add";
import FolderIcon from "@mui/icons-material/Folder";
import PublicIcon from "@mui/icons-material/Public";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import ButtonBase from "@mui/material/ButtonBase";
import Paper from "@mui/material/Paper";
import Stack from "@mui/material/Stack";
import Tab from "@mui/material/Tab";
import Tabs from "@mui/material/Tabs";
import Typography from "@mui/material/Typography";
import type { Folder } from "@mygamelist/shared";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router";
import { api } from "../api.ts";
import { coverUrl } from "../components/Cover.tsx";
import { FolderDialog } from "../components/FolderDialog.tsx";
import { Empty, Loaded, Page } from "../components/Page.tsx";
import { useMessages } from "../i18n.ts";

export function FoldersPage() {
  const t = useMessages();
  const [params, setParams] = useSearchParams();
  const collections = params.get("tab") === "collections";
  const query = useQuery({ queryKey: [collections ? "collections" : "folders"], queryFn: collections ? api.collections : api.folders });
  const [creating, setCreating] = useState(false);
  const navigate = useNavigate();
  return (
    <Page>
      <Stack direction="row" sx={{ alignItems: "center", justifyContent: "space-between", gap: 2, mb: 1 }}>
        <Typography variant="h4" component="h1">{t.folders}</Typography>
        <Button variant="contained" startIcon={<AddIcon />} onClick={() => setCreating(true)}>{t.newFolder}</Button>
      </Stack>
      <Tabs value={collections ? "collections" : "mine"} onChange={(_, v) => setParams(v === "mine" ? {} : { tab: v }, { replace: true })} sx={{ mb: 3 }}>
        <Tab value="mine" label={t.myFolders} />
        <Tab value="collections" label={t.collections} />
      </Tabs>
      <Loaded query={query}>
        {(folders) =>
          folders.length ? (
            <Box sx={{ display: "grid", gap: 2, gridTemplateColumns: "repeat(auto-fill, minmax(min(280px, 100%), 1fr))" }}>
              {folders.map((folder) => <FolderCard key={folder.id} folder={folder} />)}
            </Box>
          ) : (
            <Empty title={collections ? t.noCollections : t.noFolders}>{collections ? t.noCollectionsHelp : t.noFoldersHelp}</Empty>
          )
        }
      </Loaded>
      {creating && <FolderDialog folder={null} onClose={() => setCreating(false)} onSaved={(folder) => navigate(`/folders/${folder.id}`)} />}
    </Page>
  );
}

function FolderCard({ folder }: { folder: Folder }) {
  const t = useMessages();
  return (
    <Paper sx={{ borderRadius: 4, overflow: "hidden" }}>
      <ButtonBase component={Link} to={`/folders/${folder.id}`} sx={{ display: "block", width: "100%", textAlign: "left", "&:focus-visible": { outline: "3px solid", outlineColor: "primary.main", outlineOffset: -3 } }}>
        <Box sx={{ height: 128, display: "flex", bgcolor: "secondary.main", color: "secondary.contrastText", alignItems: "center", justifyContent: "center" }}>
          {folder.covers.length ? (
            folder.covers.map((cover) => <Box key={cover} component="img" src={coverUrl(cover)} alt="" loading="lazy" sx={{ flex: 1, minWidth: 0, height: "100%", objectFit: "cover" }} />)
          ) : (
            <FolderIcon fontSize="large" />
          )}
        </Box>
        <Box sx={{ p: 2 }}>
          <Stack direction="row" spacing={1} sx={{ alignItems: "center" }}>
            <Typography noWrap sx={{ fontWeight: 600, fontSize: 18 }}>{folder.name}</Typography>
            {folder.public && <PublicIcon fontSize="small" titleAccess={t.publicBadge} />}
          </Stack>
          <Typography variant="body2" color="text.secondary" noWrap>
            {[t.progress(folder.done, folder.games), !folder.mine && t.by(folder.owner)].filter(Boolean).join(" · ")}
          </Typography>
        </Box>
      </ButtonBase>
    </Paper>
  );
}
