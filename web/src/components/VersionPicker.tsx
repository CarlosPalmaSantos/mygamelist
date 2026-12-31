import LayersIcon from "@mui/icons-material/Layers";
import Button from "@mui/material/Button";
import Divider from "@mui/material/Divider";
import ListItemText from "@mui/material/ListItemText";
import Menu from "@mui/material/Menu";
import MenuItem from "@mui/material/MenuItem";
import type { CollectionItem } from "@mygamelist/shared";
import { useState } from "react";
import { api } from "../api.ts";
import { useMessages } from "../i18n.ts";
import { useAction } from "../queries.ts";

/** Under a game with other versions: picks which one the viewer sees there. */
export function VersionPicker({ collectionId, item }: { collectionId: number; item: CollectionItem }) {
  const t = useMessages();
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const pick = useAction(api.pickVersion);
  const all = [item, ...item.versions];
  const choose = (version: number | null) => {
    setAnchor(null);
    pick.run(collectionId, item.id, version);
  };
  return (
    <>
      <Button size="small" startIcon={<LayersIcon />} aria-haspopup="menu" disabled={pick.busy} onClick={(e) => setAnchor(e.currentTarget)}>
        {t.versionCount(all.length)}
      </Button>
      <Menu anchorEl={anchor} open={anchor !== null} onClose={() => setAnchor(null)}>
        {all.map((v) => (
          <MenuItem key={v.id} selected={v.id === item.shown} onClick={() => choose(v.id)} sx={{ whiteSpace: "normal" }}>
            <ListItemText primary={v.name} secondary={[v.releaseDate?.slice(0, 4), v.status && t.status[v.status]].filter(Boolean).join(" · ")} />
          </MenuItem>
        ))}
        {item.chosen && <Divider />}
        {item.chosen && <MenuItem onClick={() => choose(null)}>{t.versionByList}</MenuItem>}
      </Menu>
    </>
  );
}
