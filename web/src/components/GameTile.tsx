import Box from "@mui/material/Box";
import ButtonBase from "@mui/material/ButtonBase";
import Typography from "@mui/material/Typography";
import type { GameWithStatus } from "@mygamelist/shared";
import type { ReactNode } from "react";
import { Link } from "react-router";
import { Cover } from "./Cover.tsx";
import { StatusButton } from "./status.tsx";
import { mocha } from "../theme.ts";

/** A game of a folder or collection: cover, name, status, and room for something in the top corners. */
export function GameTile({ game, position, action }: { game: GameWithStatus; position?: number; action?: ReactNode }) {
  return (
    <Box sx={{ position: "relative", minWidth: 0 }}>
      <ButtonBase component={Link} to={`/game/${game.id}`} sx={{ display: "block", width: "100%", textAlign: "left", borderRadius: "16px 16px 4px 4px", "&:focus-visible": { outline: "3px solid", outlineColor: "primary.main" } }}>
        <Cover game={game} />
        <Typography noWrap sx={{ mt: 1, px: 0.5, fontWeight: 600 }}>{game.name}</Typography>
        <Typography variant="body2" color="text.secondary" sx={{ px: 0.5, pb: 0.5 }}>{game.releaseDate?.slice(0, 4) || "\u00a0"}</Typography>
      </ButtonBase>
      <Box sx={{ position: "absolute", inset: "0 0 auto 0", aspectRatio: "3 / 4", p: 1, display: "flex", alignItems: "flex-end", pointerEvents: "none", "& > *": { pointerEvents: "auto" } }}>
        <StatusButton game={game} status={game.status} />
      </Box>
      {position !== undefined && (
        <Box sx={{ position: "absolute", top: 8, left: 8, minWidth: 28, height: 28, px: 1, borderRadius: 4, display: "grid", placeItems: "center", fontSize: 14, fontWeight: 700, color: mocha.text, bgcolor: `${mocha.crust}e0` }}>
          {position}
        </Box>
      )}
      {action && <Box sx={{ position: "absolute", top: 8, right: 8 }}>{action}</Box>}
    </Box>
  );
}
