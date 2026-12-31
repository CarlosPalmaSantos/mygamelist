import BlockIcon from "@mui/icons-material/Block";
import BookmarkAddIcon from "@mui/icons-material/BookmarkAdd";
import BookmarkRemoveIcon from "@mui/icons-material/BookmarkRemove";
import CheckCircleIcon from "@mui/icons-material/CheckCircle";
import EmojiEventsIcon from "@mui/icons-material/EmojiEvents";
import PauseCircleIcon from "@mui/icons-material/PauseCircle";
import ScheduleIcon from "@mui/icons-material/Schedule";
import SportsEsportsIcon from "@mui/icons-material/SportsEsports";
import type { SvgIconComponent } from "@mui/icons-material";
import ButtonBase from "@mui/material/ButtonBase";
import Divider from "@mui/material/Divider";
import ListItemIcon from "@mui/material/ListItemIcon";
import Menu from "@mui/material/Menu";
import MenuItem from "@mui/material/MenuItem";
import { type Game, STATUSES, type Status } from "@mygamelist/shared";
import { useState } from "react";
import { api } from "../api.ts";
import { useMessages } from "../i18n.ts";
import { mocha } from "../theme.ts";
import { useAction } from "../queries.ts";
import { ConfirmDialog } from "./ConfirmDialog.tsx";

export const STATUS_ICONS: Record<Status, SvgIconComponent> = {
  pending: ScheduleIcon,
  playing: SportsEsportsIcon,
  paused: PauseCircleIcon,
  played: CheckCircleIcon,
  platinum: EmojiEventsIcon,
  dropped: BlockIcon,
};

/** Mocha tones in both themes: text on the dark badge over covers, or the fill behind dark text. */
const STATUS_COLORS: Record<Status, string> = {
  pending: mocha.subtext,
  playing: mocha.green,
  paused: mocha.yellow,
  played: mocha.blue,
  platinum: mocha.pink,
  dropped: mocha.red,
};

/** Fills a selected status chip with the colour of its status, in both themes. */
export const statusFill = (status: Status) => ({
  "&, &:hover, &.Mui-focusVisible": { bgcolor: STATUS_COLORS[status], color: mocha.crust },
  "& .MuiChip-icon": { color: "inherit" },
});

/**
 * Shows a game's status, and changes it or removes the game from the list without opening it.
 * `runs` is how many playthroughs it has, when known: removing the game deletes them.
 */
export function StatusButton({ game, status, runs }: { game: Game; status: Status | null; runs?: number }) {
  const t = useMessages();
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const change = useAction(api.setStatus);
  const [removing, setRemoving] = useState(false);
  const Icon = status ? STATUS_ICONS[status] : BookmarkAddIcon;
  return (
    <>
      <ButtonBase
        aria-label={status ? `${t.status[status]}. ${t.setStatusOf(game.name)}` : t.setStatusOf(game.name)}
        aria-haspopup="menu"
        disabled={change.busy}
        onClick={(e) => setAnchor(e.currentTarget)}
        sx={{
          gap: 0.5,
          px: 1.25,
          height: 32,
          flexShrink: 0,
          borderRadius: 4,
          bgcolor: `${mocha.crust}e0`,
          color: status ? STATUS_COLORS[status] : mocha.text,
          fontSize: 12,
          fontWeight: 600,
          "&:hover": { bgcolor: mocha.crust },
          "&:focus-visible": { outline: "3px solid", outlineColor: "primary.main" },
        }}
      >
        <Icon sx={{ fontSize: 16 }} />
        {status ? t.status[status] : t.mark}
      </ButtonBase>
      <Menu anchorEl={anchor} open={anchor !== null} onClose={() => setAnchor(null)}>
        {STATUSES.map((s) => {
          const Item = STATUS_ICONS[s];
          return (
            <MenuItem
              key={s}
              selected={s === status}
              onClick={() => {
                setAnchor(null);
                if (s !== status) change.run(game.id, s);
              }}
            >
              <ListItemIcon><Item fontSize="small" /></ListItemIcon>
              {t.status[s]}
            </MenuItem>
          );
        })}
        {status && <Divider />}
        {status && (
          <MenuItem
            sx={{ color: "error.main" }}
            onClick={() => {
              setAnchor(null);
              if (runs === 0) change.run(game.id, null);
              else setRemoving(true);
            }}
          >
            <ListItemIcon sx={{ color: "inherit" }}><BookmarkRemoveIcon fontSize="small" /></ListItemIcon>
            {t.removeFromList}
          </MenuItem>
        )}
      </Menu>
      <ConfirmDialog
        open={removing}
        title={t.removeTitle}
        text={runs ? t.removeText(runs) : t.removeAnyText}
        action={t.remove}
        onClose={() => setRemoving(false)}
        onConfirm={() => change.run(game.id, null)}
      />
    </>
  );
}
