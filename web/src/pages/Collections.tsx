import AddIcon from "@mui/icons-material/Add";
import CollectionsBookmarkIcon from "@mui/icons-material/CollectionsBookmark";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { useNavigate } from "react-router";
import { api } from "../api.ts";
import { CollectionEditor } from "../components/CollectionEditor.tsx";
import { CARD_GRID, FolderCard } from "../components/FolderCard.tsx";
import { Empty, Loaded, Page } from "../components/Page.tsx";
import { useMessages } from "../i18n.ts";

export function CollectionsPage() {
  const t = useMessages();
  const query = useQuery({ queryKey: ["collections"], queryFn: api.collections });
  const [creating, setCreating] = useState(false);
  const navigate = useNavigate();
  return (
    <Page>
      <Stack direction="row" sx={{ flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: 2, mb: 3 }}>
        <Typography variant="h4" component="h1">{t.collections}</Typography>
        <Button variant="contained" startIcon={<AddIcon />} onClick={() => setCreating(true)}>{t.newCollection}</Button>
      </Stack>
      <Loaded query={query}>
        {(collections) =>
          collections.length ? (
            <Box sx={CARD_GRID}>
              {collections.map((c) => (
                <FolderCard
                  key={c.id}
                  folder={c}
                  to={`/collections/${c.id}`}
                  detail={[c.playing && (c.next ? t.nextIs(c.next.name) : t.nothingLeft), c.pending > 0 && t.pendingCount(c.pending), c.following && t.following, c.games > 0 && t.progress(c.done, c.games), c.extras > 0 && t.extraProgress(c.extrasDone, c.extras), c.mine ? t.yours : t.by(c.owner)].filter(Boolean).join(" · ")}
                  icon={<CollectionsBookmarkIcon fontSize="large" />}
                />
              ))}
            </Box>
          ) : (
            <Empty title={t.noCollections}>{t.noCollectionsHelp}</Empty>
          )
        }
      </Loaded>
      {creating && <CollectionEditor collection={null} onClose={() => setCreating(false)} onCreated={(c) => navigate(`/collections/${c.id}`)} />}
    </Page>
  );
}
