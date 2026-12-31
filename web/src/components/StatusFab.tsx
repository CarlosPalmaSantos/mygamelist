import CheckIcon from "@mui/icons-material/Check";
import ViewListIcon from "@mui/icons-material/ViewList";
import Box from "@mui/material/Box";
import Drawer from "@mui/material/Drawer";
import Fab from "@mui/material/Fab";
import List from "@mui/material/List";
import ListItemButton from "@mui/material/ListItemButton";
import ListItemIcon from "@mui/material/ListItemIcon";
import ListItemText from "@mui/material/ListItemText";
import Typography from "@mui/material/Typography";
import Zoom from "@mui/material/Zoom";
import { STATUSES, type Status } from "@mygamelist/shared";
import { useEffect, useState } from "react";
import { useMessages } from "../i18n.ts";
import { STATUS_ICONS } from "./status.tsx";

interface Props {
  /** null shows every list. */
  status: Status | null;
  count(status: Status | null): number;
  onChange(status: Status | null): void;
}

/**
 * On phones, as in MoeList: a floating button says which list is on screen, and opens a sheet to change it.
 * It gets out of the way while scrolling down.
 */
export function StatusFab({ status, count, onChange }: Props) {
  const t = useMessages();
  const [open, setOpen] = useState(false);
  const visible = useScrollingUp();
  const label = (s: Status | null) => (s ? t.status[s] : t.all);
  const Icon = status ? STATUS_ICONS[status] : ViewListIcon;
  return (
    <Box sx={{ display: { md: "none" } }}>
      <Zoom in={visible}>
        <Fab
          variant="extended"
          color="primary"
          aria-haspopup="dialog"
          aria-label={t.showingList(label(status))}
          onClick={() => setOpen(true)}
          sx={{ position: "fixed", right: 16, bottom: "calc(96px + var(--safe-bottom))", gap: 1, textTransform: "none", fontSize: 15 }}
        >
          <Icon />
          {label(status)} · {count(status)}
        </Fab>
      </Zoom>
      <Drawer
        anchor="bottom"
        open={open}
        onClose={() => setOpen(false)}
        slotProps={{ paper: { role: "dialog", "aria-label": t.lists, sx: { borderRadius: "28px 28px 0 0", pb: "var(--safe-bottom)", maxHeight: "85dvh" } } }}
      >
        <Box aria-hidden sx={{ width: 32, height: 4, borderRadius: 2, bgcolor: "text.disabled", mx: "auto", mt: 1.5 }} />
        <Typography variant="h6" component="h2" sx={{ px: 3, pt: 1.5 }}>{t.lists}</Typography>
        <List>
          {[null, ...STATUSES].map((s) => {
            const Item = s ? STATUS_ICONS[s] : ViewListIcon;
            const selected = s === status;
            return (
              <ListItemButton
                key={s ?? "all"}
                selected={selected}
                aria-current={selected || undefined}
                onClick={() => {
                  setOpen(false);
                  onChange(s);
                }}
                sx={{ px: 3, minHeight: 52, color: selected ? "primary.main" : "text.primary" }}
              >
                <ListItemIcon sx={{ color: "inherit" }}><Item /></ListItemIcon>
                <ListItemText primary={label(s)} slotProps={{ primary: { sx: { fontWeight: selected ? 700 : 500 } } }} />
                <Typography variant="body2" color="text.secondary" sx={{ mr: 1.5 }}>{count(s)}</Typography>
                <CheckIcon fontSize="small" sx={{ visibility: selected ? "visible" : "hidden" }} />
              </ListItemButton>
            );
          })}
        </List>
      </Drawer>
    </Box>
  );
}

/** False after scrolling down, true again after scrolling up. */
function useScrollingUp() {
  const [up, setUp] = useState(true);
  useEffect(() => {
    let last = window.scrollY;
    const onScroll = () => {
      const y = window.scrollY;
      if (Math.abs(y - last) < 8) return;
      setUp(y < last || y <= 0);
      last = y;
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);
  return up;
}
