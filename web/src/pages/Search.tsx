import AddIcon from "@mui/icons-material/Add";
import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import ButtonBase from "@mui/material/ButtonBase";
import Paper from "@mui/material/Paper";
import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router";
import { api } from "../api.ts";
import { Cover } from "../components/Cover.tsx";
import { GameDialog } from "../components/GameDialog.tsx";
import { Empty, Loaded, Page } from "../components/Page.tsx";
import { SearchField } from "../components/SearchField.tsx";
import { StatusButton } from "../components/status.tsx";
import { useMessages } from "../i18n.ts";

export function SearchPage() {
  const t = useMessages();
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
      <Button variant="outlined" startIcon={<AddIcon />} onClick={() => setAdding(true)}>{t.addByHand}</Button>
    </Box>
  );

  return (
    <Page narrow>
      <SearchField autoFocus label={t.findGame} value={text} onChange={setText} />
      {q === "" ? (
        <Empty title={t.searchTitle}>{t.searchHelp}{addButton}</Empty>
      ) : (
        <Loaded query={query}>
          {({ source, games }) => (
            <Stack spacing={1} sx={{ mt: 2, opacity: query.isPlaceholderData ? 0.6 : 1 }}>
              {source === "local" && (
                <Alert severity="warning">{t.localOnly}</Alert>
              )}
              {games.map((game) => (
                <Paper key={game.id} sx={{ borderRadius: 4, overflow: "hidden", display: "flex", alignItems: "center", pr: 1.5 }}>
                  <ButtonBase
                    component={Link}
                    to={`/game/${game.id}`}
                    sx={{ display: "flex", justifyContent: "flex-start", gap: 2, p: 1, flex: 1, minWidth: 0, textAlign: "left" }}
                  >
                    <Box sx={{ width: 60, flexShrink: 0 }}><Cover game={game} radius={2} /></Box>
                    <Box sx={{ flex: 1, minWidth: 0 }}>
                      <Typography sx={{ fontWeight: 600 }}>{game.name}</Typography>
                      <Typography variant="body2" color="text.secondary" noWrap>
                        {[game.releaseDate?.slice(0, 4), game.platforms.join(", ")].filter(Boolean).join(" · ")}
                      </Typography>
                    </Box>
                  </ButtonBase>
                  <StatusButton game={game} status={game.status} />
                </Paper>
              ))}
              {!games.length && <Empty title={t.noResults(q)}>{t.noResultsHelp}{addButton}</Empty>}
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
