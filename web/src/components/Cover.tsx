import SportsEsportsIcon from "@mui/icons-material/SportsEsports";
import Box from "@mui/material/Box";
import type { Game } from "@mygamelist/shared";
import { getSession } from "../api.ts";

/** Added games keep their cover on the server; the rest come from IGDB. */
export const coverUrl = (cover: string, size = "cover_big") =>
  cover.startsWith("/") ? `${getSession()?.server ?? ""}${cover}` : `https://images.igdb.com/igdb/image/upload/t_${size}/${cover}.jpg`;

export function Cover({ game, radius = 4 }: { game: Game; radius?: number }) {
  return (
    <Box
      sx={{
        aspectRatio: "3 / 4",
        width: "100%",
        borderRadius: radius,
        overflow: "hidden",
        bgcolor: "secondary.main",
        color: "secondary.contrastText",
        display: "grid",
        placeItems: "center",
      }}
    >
      {game.cover ? (
        <Box
          component="img"
          src={coverUrl(game.cover)}
          srcSet={`${coverUrl(game.cover)} 1x, ${coverUrl(game.cover, "cover_big_2x")} 2x`}
          alt=""
          loading="lazy"
          decoding="async"
          sx={{ width: "100%", height: "100%", objectFit: "cover", display: "block" }}
        />
      ) : (
        <SportsEsportsIcon fontSize="large" />
      )}
    </Box>
  );
}
