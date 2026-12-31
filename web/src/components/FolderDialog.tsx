import Button from "@mui/material/Button";
import Dialog from "@mui/material/Dialog";
import DialogActions from "@mui/material/DialogActions";
import DialogContent from "@mui/material/DialogContent";
import DialogTitle from "@mui/material/DialogTitle";
import FormControlLabel from "@mui/material/FormControlLabel";
import Stack from "@mui/material/Stack";
import Switch from "@mui/material/Switch";
import TextField from "@mui/material/TextField";
import Typography from "@mui/material/Typography";
import type { Folder } from "@mygamelist/shared";
import { useState } from "react";
import { api } from "../api.ts";
import { useMessages } from "../i18n.ts";
import { useAction } from "../queries.ts";
import { ConfirmDialog } from "./ConfirmDialog.tsx";

interface Props {
  /** null to make a new one. */
  folder: Folder | null;
  onClose(): void;
  onSaved?(folder: Folder): void;
  onDeleted?(): void;
}

export function FolderDialog({ folder, onClose, onSaved, onDeleted }: Props) {
  const t = useMessages();
  const [name, setName] = useState(folder?.name ?? "");
  const [description, setDescription] = useState(folder?.description ?? "");
  const [isPublic, setPublic] = useState(folder?.public ?? false);
  const [deleting, setDeleting] = useState(false);
  const save = useAction(api.saveFolder, (saved) => {
    onClose();
    onSaved?.(saved);
  });
  const remove = useAction(api.deleteFolder, () => {
    onClose();
    onDeleted?.();
  });
  return (
    <Dialog open onClose={onClose} fullWidth maxWidth="xs">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (name.trim()) save.run(folder?.id ?? null, { name, description, public: isPublic });
        }}
      >
        <DialogTitle>{folder ? t.editFolder : t.newFolder}</DialogTitle>
        <DialogContent>
          <Stack spacing={2} sx={{ pt: 1 }}>
            <TextField autoFocus label={t.name} value={name} onChange={(e) => setName(e.target.value)} slotProps={{ htmlInput: { maxLength: 80 } }} />
            <TextField multiline minRows={2} label={t.summary} value={description} onChange={(e) => setDescription(e.target.value)} slotProps={{ htmlInput: { maxLength: 2000 } }} />
            <div>
              <FormControlLabel control={<Switch checked={isPublic} onChange={(e) => setPublic(e.target.checked)} />} label={t.publicFolder} />
              <Typography variant="body2" color="text.secondary">{t.publicFolderHelp}</Typography>
            </div>
          </Stack>
        </DialogContent>
        <DialogActions sx={{ p: 2 }}>
          {folder && <Button color="error" disabled={remove.busy} onClick={() => setDeleting(true)} sx={{ mr: "auto" }}>{t.delete}</Button>}
          <Button onClick={onClose}>{t.cancel}</Button>
          <Button type="submit" variant="contained" disabled={!name.trim() || save.busy}>{t.save}</Button>
        </DialogActions>
      </form>
      {folder && (
        <ConfirmDialog
          open={deleting}
          title={t.deleteFolderTitle}
          text={t.deleteFolderText}
          action={t.delete}
          onClose={() => setDeleting(false)}
          onConfirm={() => remove.run(folder.id)}
        />
      )}
    </Dialog>
  );
}
