import Button from "@mui/material/Button";
import Dialog from "@mui/material/Dialog";
import DialogActions from "@mui/material/DialogActions";
import DialogContent from "@mui/material/DialogContent";
import DialogTitle from "@mui/material/DialogTitle";
import { useMessages } from "../i18n.ts";

interface Props {
  open: boolean;
  title: string;
  text: string;
  action: string;
  cancel?: string;
  onConfirm(): void;
  onClose(): void;
}

export function ConfirmDialog({ open, title, text, action, cancel, onConfirm, onClose }: Props) {
  const t = useMessages();
  return (
    <Dialog open={open} onClose={onClose}>
      <DialogTitle>{title}</DialogTitle>
      <DialogContent>{text}</DialogContent>
      <DialogActions sx={{ p: 2 }}>
        <Button onClick={onClose}>{cancel ?? t.cancel}</Button>
        <Button
          color="error"
          onClick={() => {
            onConfirm();
            onClose();
          }}
        >
          {action}
        </Button>
      </DialogActions>
    </Dialog>
  );
}
