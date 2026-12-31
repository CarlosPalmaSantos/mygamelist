import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Chip from "@mui/material/Chip";
import Dialog from "@mui/material/Dialog";
import DialogActions from "@mui/material/DialogActions";
import DialogContent from "@mui/material/DialogContent";
import DialogTitle from "@mui/material/DialogTitle";
import Paper from "@mui/material/Paper";
import Stack from "@mui/material/Stack";
import TextField from "@mui/material/TextField";
import Typography from "@mui/material/Typography";
import type { Tag } from "@mygamelist/shared";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { api } from "../api.ts";
import { AddTag } from "../components/AddTag.tsx";
import { Loaded, Page } from "../components/Page.tsx";
import { useDiscardGuard } from "../components/useDiscardGuard.tsx";
import { useMessages } from "../i18n.ts";
import { useAction } from "../queries.ts";

export function TagsPage() {
  const t = useMessages();
  const tags = useQuery({ queryKey: ["tags"], queryFn: api.tags });
  const library = useQuery({ queryKey: ["library"], queryFn: api.library });
  const [editing, setEditing] = useState<Tag | null>(null);
  const gameName = (id: number) => library.data?.find((e) => e.game.id === id)?.game.name ?? t.otherGames;

  const chips = (list: Tag[]) => list.map((tag) => <Chip key={tag.id} label={tag.name} variant="outlined" onClick={() => setEditing(tag)} />);
  const section = { p: { xs: 2, sm: 3 }, borderRadius: 6 };
  const wrap = { display: "flex", flexWrap: "wrap", gap: 1, alignItems: "center" };

  return (
    <Page narrow>
      <Typography variant="h4" component="h1" sx={{ mb: 3 }}>{t.tags}</Typography>
      <Loaded query={tags}>
        {(all) => {
          const challenges = Map.groupBy(all.filter((tag) => tag.gameId !== null), (tag) => gameName(tag.gameId!));
          return (
            <Stack spacing={2}>
              <Paper component="section" sx={section}>
                <Typography variant="h6" component="h2">{t.generalTags}</Typography>
                <Typography color="text.secondary" sx={{ mb: 2 }}>{t.generalTagsHelp}</Typography>
                <Box sx={wrap}>
                  {chips(all.filter((tag) => tag.gameId === null))}
                  <AddTag label={t.newTag} gameId={null} />
                </Box>
              </Paper>
              <Paper component="section" sx={section}>
                <Typography variant="h6" component="h2">{t.challenges}</Typography>
                <Typography color="text.secondary" sx={{ mb: 2 }}>{t.challengesHelp}</Typography>
                <Stack spacing={2}>
                  {[...challenges].map(([name, list]) => (
                    <Box key={name}>
                      <Typography variant="subtitle2" component="h3" sx={{ mb: 1 }}>{name}</Typography>
                      <Box sx={wrap}>{chips(list)}</Box>
                    </Box>
                  ))}
                </Stack>
              </Paper>
            </Stack>
          );
        }}
      </Loaded>
      {editing && <EditTag key={editing.id} tag={editing} onClose={() => setEditing(null)} />}
    </Page>
  );
}

function EditTag({ tag, onClose }: { tag: Tag; onClose(): void }) {
  const t = useMessages();
  const [name, setName] = useState(tag.name);
  const guard = useDiscardGuard(name !== tag.name, onClose);
  const finish = () => {
    guard.done();
    onClose();
  };
  const rename = useAction(api.renameTag, finish);
  const remove = useAction(api.deleteTag, finish);
  return (
    <Dialog open onClose={guard.close} fullWidth maxWidth="xs">
      <DialogTitle>{t.editTag}</DialogTitle>
      <DialogContent>
        <TextField fullWidth autoFocus label={t.name} value={name} onChange={(e) => setName(e.target.value)} sx={{ mt: 1 }} slotProps={{ htmlInput: { maxLength: 60 } }} />
        <Typography variant="body2" color="text.secondary" sx={{ mt: 1.5 }}>{t.deleteTagHelp}</Typography>
      </DialogContent>
      <DialogActions sx={{ p: 2 }}>
        <Button color="error" disabled={remove.busy} onClick={() => remove.run(tag.id)} sx={{ mr: "auto" }}>{t.delete}</Button>
        <Button onClick={guard.close}>{t.cancel}</Button>
        <Button variant="contained" disabled={!name.trim() || rename.busy} onClick={() => rename.run(tag.id, name)}>{t.save}</Button>
      </DialogActions>
      {guard.dialog}
    </Dialog>
  );
}
