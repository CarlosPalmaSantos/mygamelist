import Button from "@mui/material/Button";
import Dialog from "@mui/material/Dialog";
import DialogActions from "@mui/material/DialogActions";
import DialogContent from "@mui/material/DialogContent";
import DialogTitle from "@mui/material/DialogTitle";
import Stack from "@mui/material/Stack";
import TextField from "@mui/material/TextField";
import type { Folder } from "@mygamelist/shared";
import { useState } from "react";
import { api } from "../api.ts";
import { useMessages } from "../i18n.ts";
import { useAction } from "../queries.ts";
import { ConfirmDialog } from "./ConfirmDialog.tsx";
import { useDiscardGuard } from "./useDiscardGuard.tsx";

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
  const [deleting, setDeleting] = useState(false);
  const guard = useDiscardGuard(name !== (folder?.name ?? "") || description !== (folder?.description ?? ""), onClose);
  const save = useAction(api.saveFolder, (saved) => {
    guard.done();
    onClose();
    onSaved?.(saved);
  });
  const remove = useAction(api.deleteFolder, () => {
    guard.done();
    onClose();
    onDeleted?.();
  });
  return (
    <Dialog open onClose={guard.close} fullWidth maxWidth="xs">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (name.trim()) save.run(folder?.id ?? null, { name, description });
        }}
      >
        <DialogTitle>{folder ? t.editFolder : t.newFolder}</DialogTitle>
        <DialogContent>
          <Stack spacing={2} sx={{ pt: 1 }}>
            <TextField autoFocus label={t.name} value={name} onChange={(e) => setName(e.target.value)} slotProps={{ htmlInput: { maxLength: 80 } }} />
            <TextField multiline minRows={2} label={t.summary} value={description} onChange={(e) => setDescription(e.target.value)} slotProps={{ htmlInput: { maxLength: 2000 } }} />
          </Stack>
        </DialogContent>
        <DialogActions sx={{ p: 2 }}>
          {folder && <Button color="error" disabled={remove.busy} onClick={() => setDeleting(true)} sx={{ mr: "auto" }}>{t.delete}</Button>}
          <Button onClick={guard.close}>{t.cancel}</Button>
          <Button type="submit" variant="contained" disabled={!name.trim() || save.busy}>{t.save}</Button>
        </DialogActions>
      </form>
      {guard.dialog}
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
