import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Chip from "@mui/material/Chip";
import Dialog from "@mui/material/Dialog";
import DialogActions from "@mui/material/DialogActions";
import DialogContent from "@mui/material/DialogContent";
import DialogTitle from "@mui/material/DialogTitle";
import Stack from "@mui/material/Stack";
import TextField from "@mui/material/TextField";
import Typography from "@mui/material/Typography";
import type { Tag } from "@mygamelist/shared";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { api } from "../api.ts";
import { AddTag } from "../components/AddTag.tsx";
import { Loaded, Page } from "../components/Page.tsx";
import { useAction } from "../queries.ts";

export function TagsPage() {
  const tags = useQuery({ queryKey: ["tags"], queryFn: api.tags });
  const library = useQuery({ queryKey: ["library"], queryFn: api.library });
  const [editing, setEditing] = useState<Tag | null>(null);
  const gameName = (id: number) => library.data?.find((e) => e.game.id === id)?.game.name ?? "Otros juegos";

  const chips = (list: Tag[]) => list.map((t) => <Chip key={t.id} label={t.name} variant="outlined" onClick={() => setEditing(t)} />);
  const wrap = { display: "flex", flexWrap: "wrap", gap: 1, alignItems: "center" };

  return (
    <Page narrow>
      <Typography variant="h4" component="h1" sx={{ mb: 3 }}>Etiquetas</Typography>
      <Loaded query={tags}>
        {(all) => {
          const challenges = Map.groupBy(all.filter((t) => t.gameId !== null), (t) => gameName(t.gameId!));
          return (
            <Stack spacing={4}>
              <Box>
                <Typography variant="h6" component="h2">Generales</Typography>
                <Typography color="text.secondary" sx={{ mb: 2 }}>Sirven para las partidas de cualquier juego. Pulsa una para cambiarla.</Typography>
                <Box sx={wrap}>
                  {chips(all.filter((t) => t.gameId === null))}
                  <AddTag label="Nueva etiqueta" gameId={null} />
                </Box>
              </Box>
              <Box>
                <Typography variant="h6" component="h2">Retos por juego</Typography>
                <Typography color="text.secondary" sx={{ mb: 2 }}>Se crean al apuntar una partida del juego.</Typography>
                <Stack spacing={2}>
                  {[...challenges].map(([name, list]) => (
                    <Box key={name}>
                      <Typography variant="subtitle2" component="h3" sx={{ mb: 1 }}>{name}</Typography>
                      <Box sx={wrap}>{chips(list)}</Box>
                    </Box>
                  ))}
                </Stack>
              </Box>
            </Stack>
          );
        }}
      </Loaded>
      {editing && <EditTag key={editing.id} tag={editing} onClose={() => setEditing(null)} />}
    </Page>
  );
}

function EditTag({ tag, onClose }: { tag: Tag; onClose(): void }) {
  const [name, setName] = useState(tag.name);
  const rename = useAction(api.renameTag, onClose);
  const remove = useAction(api.deleteTag, onClose);
  return (
    <Dialog open onClose={onClose} fullWidth maxWidth="xs">
      <DialogTitle>Editar etiqueta</DialogTitle>
      <DialogContent>
        <TextField fullWidth autoFocus label="Nombre" value={name} onChange={(e) => setName(e.target.value)} sx={{ mt: 1 }} slotProps={{ htmlInput: { maxLength: 60 } }} />
        <Typography variant="body2" color="text.secondary" sx={{ mt: 1.5 }}>Si la borras, se quitará de todas las partidas que la usan.</Typography>
      </DialogContent>
      <DialogActions sx={{ p: 2 }}>
        <Button color="error" disabled={remove.busy} onClick={() => remove.run(tag.id)} sx={{ mr: "auto" }}>Borrar</Button>
        <Button onClick={onClose}>Cancelar</Button>
        <Button variant="contained" disabled={!name.trim() || rename.busy} onClick={() => rename.run(tag.id, name)}>Guardar</Button>
      </DialogActions>
    </Dialog>
  );
}
