import SportsEsportsIcon from "@mui/icons-material/SportsEsports";
import Box from "@mui/material/Box";
import type { Game } from "@mygamelist/shared";

const url = (size: string, id: string) => `https://images.igdb.com/igdb/image/upload/t_${size}/${id}.jpg`;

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
          src={url("cover_big", game.cover)}
          srcSet={`${url("cover_big", game.cover)} 1x, ${url("cover_big_2x", game.cover)} 2x`}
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
