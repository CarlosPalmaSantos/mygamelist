import Snackbar from "@mui/material/Snackbar";
import { createContext, type ReactNode, useCallback, useContext, useState } from "react";

const ToastContext = createContext<(message: string) => void>(() => {});
export const useToast = () => useContext(ToastContext);

export function ToastProvider({ children }: { children: ReactNode }) {
  const [message, setMessage] = useState("");
  const [open, setOpen] = useState(false);
  const show = useCallback((text: string) => {
    setMessage(text);
    setOpen(true);
  }, []);
  return (
    <ToastContext value={show}>
      {children}
      <Snackbar
        open={open}
        message={message}
        autoHideDuration={4000}
        onClose={(_, reason) => reason !== "clickaway" && setOpen(false)}
        sx={{ mb: { xs: "calc(80px + var(--safe-bottom))", md: 0 } }}
      />
    </ToastContext>
  );
}
