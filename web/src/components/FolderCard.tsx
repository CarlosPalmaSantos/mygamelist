import Box from "@mui/material/Box";
import ButtonBase from "@mui/material/ButtonBase";
import Paper from "@mui/material/Paper";
import Typography from "@mui/material/Typography";
import type { Folder } from "@mygamelist/shared";
import type { ReactNode } from "react";
import { Link } from "react-router";
import { coverUrl } from "./Cover.tsx";

export const CARD_GRID = { display: "grid", gap: 2, gridTemplateColumns: "repeat(auto-fill, minmax(min(280px, 100%), 1fr))" };

/** A folder or a collection, drawn with the covers of its first games. */
export function FolderCard({ folder, to, detail, icon }: { folder: Folder; to: string; detail: string; icon: ReactNode }) {
  return (
    <Paper sx={{ borderRadius: 4, overflow: "hidden" }}>
      <ButtonBase component={Link} to={to} sx={{ display: "block", width: "100%", textAlign: "left", "&:focus-visible": { outline: "3px solid", outlineColor: "primary.main", outlineOffset: -3 } }}>
        <Box sx={{ height: 128, display: "flex", bgcolor: "secondary.main", color: "secondary.contrastText", alignItems: "center", justifyContent: "center" }}>
          {folder.covers.length ? (
            folder.covers.map((cover) => <Box key={cover} component="img" src={coverUrl(cover)} alt="" loading="lazy" sx={{ flex: 1, minWidth: 0, height: "100%", objectFit: "cover" }} />)
          ) : (
            icon
          )}
        </Box>
        <Box sx={{ p: 2 }}>
          <Typography noWrap sx={{ fontWeight: 600, fontSize: 18 }}>{folder.name}</Typography>
          <Typography variant="body2" color="text.secondary" noWrap>{detail}</Typography>
        </Box>
      </ButtonBase>
    </Paper>
  );
}
