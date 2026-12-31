import BlockIcon from "@mui/icons-material/Block";
import CheckCircleIcon from "@mui/icons-material/CheckCircle";
import EmojiEventsIcon from "@mui/icons-material/EmojiEvents";
import PauseCircleIcon from "@mui/icons-material/PauseCircle";
import ScheduleIcon from "@mui/icons-material/Schedule";
import SportsEsportsIcon from "@mui/icons-material/SportsEsports";
import type { SvgIconComponent } from "@mui/icons-material";
import Box from "@mui/material/Box";
import { STATUS_LABELS, type Status } from "@mygamelist/shared";

export const STATUS_ICONS: Record<Status, SvgIconComponent> = {
  pending: ScheduleIcon,
  playing: SportsEsportsIcon,
  paused: PauseCircleIcon,
  played: CheckCircleIcon,
  platinum: EmojiEventsIcon,
  dropped: BlockIcon,
};

/** Readable on the dark badge laid over covers. */
const STATUS_COLORS: Record<Status, string> = {
  pending: "#c3c7cf",
  playing: "#7fdc8f",
  paused: "#ffcf70",
  played: "#8fc9ff",
  platinum: "#d9c2ff",
  dropped: "#ffb0a6",
};

export function StatusBadge({ status }: { status: Status }) {
  const Icon = STATUS_ICONS[status];
  return (
    <Box
      sx={{
        display: "inline-flex",
        alignItems: "center",
        gap: 0.5,
        px: 1,
        py: 0.375,
        borderRadius: 2,
        bgcolor: "rgba(10, 15, 14, 0.86)",
        color: STATUS_COLORS[status],
        fontSize: 12,
        fontWeight: 600,
      }}
    >
      <Icon sx={{ fontSize: 15 }} />
      {STATUS_LABELS[status]}
    </Box>
  );
}
