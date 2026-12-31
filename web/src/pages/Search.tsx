import AddIcon from "@mui/icons-material/Add";
import SearchIcon from "@mui/icons-material/Search";
import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import ButtonBase from "@mui/material/ButtonBase";
import InputAdornment from "@mui/material/InputAdornment";
import Paper from "@mui/material/Paper";
import Stack from "@mui/material/Stack";
import TextField from "@mui/material/TextField";
import Typography from "@mui/material/Typography";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router";
import { api } from "../api.ts";
import { Cover } from "../components/Cover.tsx";
import { GameDialog } from "../components/GameDialog.tsx";
import { Empty, Loaded, Page } from "../components/Page.tsx";
import { StatusBadge } from "../components/status.tsx";

export function SearchPage() {
  const [params, setParams] = useSearchParams();
  const [text, setText] = useState(params.get("q") ?? "");
  const q = params.get("q") ?? "";
  const [adding, setAdding] = useState(false);
  const navigate = useNavigate();

  // Wait for a pause in typing before asking IGDB.
  useEffect(() => {
    const next = text.trim();
    if (next === q) return;
    const timer = setTimeout(() => setParams(next ? { q: next } : {}, { replace: true }), 400);
    return () => clearTimeout(timer);
  }, [text, q, setParams]);

  const query = useQuery({
    queryKey: ["search", q],
    queryFn: () => api.search(q),
    enabled: q !== "",
    placeholderData: keepPreviousData,
  });

  const addButton = (
    <Box sx={{ textAlign: "center", pt: 2 }}>
      <Button variant="outlined" startIcon={<AddIcon />} onClick={() => setAdding(true)}>¿No está? Añádelo a mano</Button>
    </Box>
  );

  return (
    <Page narrow>
      <TextField
        fullWidth
        autoFocus
        placeholder="Buscar un juego"
        value={text}
        onChange={(e) => setText(e.target.value)}
        slotProps={{
          htmlInput: { "aria-label": "Buscar un juego", enterKeyHint: "search" },
          input: {
            startAdornment: <InputAdornment position="start"><SearchIcon /></InputAdornment>,
            sx: { borderRadius: 7, bgcolor: "background.paper" },
          },
        }}
      />
      {q === "" ? (
        <Empty title="Busca un juego para marcarlo">Aparecen los de IGDB y los que habéis añadido a mano.{addButton}</Empty>
      ) : (
        <Loaded query={query}>
          {({ source, games }) => (
            <Stack spacing={1} sx={{ mt: 2, opacity: query.isPlaceholderData ? 0.6 : 1 }}>
              {source === "local" && (
                <Alert severity="warning">IGDB no está disponible. Solo aparecen juegos que el servidor ya conoce.</Alert>
              )}
              {games.map((game) => (
                <Paper key={game.id} sx={{ borderRadius: 4, overflow: "hidden" }}>
                  <ButtonBase
                    component={Link}
                    to={`/game/${game.id}`}
                    sx={{ display: "flex", justifyContent: "flex-start", gap: 2, p: 1, width: "100%", textAlign: "left" }}
                  >
                    <Box sx={{ width: 60, flexShrink: 0 }}><Cover game={game} radius={2} /></Box>
                    <Box sx={{ flex: 1, minWidth: 0 }}>
                      <Typography sx={{ fontWeight: 600 }}>{game.name}</Typography>
                      <Typography variant="body2" color="text.secondary" noWrap>
                        {[game.releaseDate?.slice(0, 4), game.platforms.join(", ")].filter(Boolean).join(" · ")}
                      </Typography>
                    </Box>
                    {game.status && <StatusBadge status={game.status} />}
                  </ButtonBase>
                </Paper>
              ))}
              {!games.length && <Empty title={`Sin resultados para «${q}»`}>Prueba con el título original.{addButton}</Empty>}
              {games.length > 0 && addButton}
            </Stack>
          )}
        </Loaded>
      )}
      {adding && (
        <GameDialog game={null} initialName={text.trim()} onClose={() => setAdding(false)} onSaved={(game) => navigate(`/game/${game.id}`)} />
      )}
    </Page>
  );
}
