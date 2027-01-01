import MoreIcon from "@mui/icons-material/MoreHoriz";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Chip from "@mui/material/Chip";
import Divider from "@mui/material/Divider";
import ListItemText from "@mui/material/ListItemText";
import ListSubheader from "@mui/material/ListSubheader";
import Menu from "@mui/material/Menu";
import MenuItem from "@mui/material/MenuItem";
import type { CollectionDetail, CollectionItem } from "@mygamelist/shared";
import { useState } from "react";
import { api } from "../api.ts";
import { useMessages } from "../i18n.ts";
import { useAction } from "../queries.ts";
import { GameTile } from "./GameTile.tsx";
import { shownVersion } from "./RunCard.tsx";

interface Props {
  collection: CollectionDetail;
  item: CollectionItem;
  position: number;
  onVersions(): void;
}

/** A game on the collection's page, with everything about its place in it. */
export function CollectionGame({ collection, item, position, onVersions }: Props) {
  const t = useMessages();
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const pick = useAction(api.pickVersion);
  const skip = useAction(api.skip);
  const next = collection.upcoming[0] === item.id;
  const all = [item, ...item.versions];
  const close = () => setAnchor(null);
  const badge = next ? t.upNext : item.skipped ? t.skipped : item.secondary ? t.secondary : null;
  return (
    <Box
      sx={{
        minWidth: 0,
        p: 0.5,
        borderRadius: 4,
        border: 2,
        borderColor: next ? "primary.main" : item.secondary ? "divider" : "transparent",
        borderStyle: item.secondary && !next ? "dashed" : "solid",
        opacity: item.skipped ? 0.45 : 1,
        // Secondary games stand back: faded covers inside a dashed frame.
        "& img": item.secondary && !next ? { filter: "grayscale(0.7)" } : {},
      }}
    >
      <GameTile game={shownVersion(item)} position={position} action={badge && <Chip size="small" color={next ? "primary" : "secondary"} label={badge} />} />
      <Button size="small" startIcon={<MoreIcon />} aria-haspopup="menu" aria-label={t.optionsFor(item.name)} onClick={(e) => setAnchor(e.currentTarget)}>
        {item.versions.length ? t.versionCount(all.length) : t.options}
      </Button>
      <Menu anchorEl={anchor} open={anchor !== null} onClose={close}>
        {item.versions.length > 0 && <ListSubheader>{t.versionToPlay}</ListSubheader>}
        {item.versions.length > 0 &&
          all.map((v) => (
            <MenuItem key={v.id} selected={v.id === item.shown} onClick={() => { close(); pick.run(collection.id, item.id, v.id); }} sx={{ whiteSpace: "normal" }}>
              <ListItemText primary={v.name} secondary={[v.releaseDate?.slice(0, 4), v.status && t.status[v.status]].filter(Boolean).join(" · ")} />
            </MenuItem>
          ))}
        {item.chosen && <MenuItem onClick={() => { close(); pick.run(collection.id, item.id, null); }}>{t.versionByList}</MenuItem>}
        {item.versions.length > 0 && <Divider />}
        <MenuItem onClick={() => { close(); onVersions(); }}>{collection.canEdit ? t.editVersions : t.proposeVersions}</MenuItem>
        <MenuItem onClick={() => { close(); skip.run(collection.id, item.id, !item.skipped); }}>{item.skipped ? t.unskip : t.skip}</MenuItem>
      </Menu>
    </Box>
  );
}
