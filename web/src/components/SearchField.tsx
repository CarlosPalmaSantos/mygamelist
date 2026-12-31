import CloseIcon from "@mui/icons-material/Close";
import SearchIcon from "@mui/icons-material/Search";
import IconButton from "@mui/material/IconButton";
import InputAdornment from "@mui/material/InputAdornment";
import TextField from "@mui/material/TextField";
import type { SxProps } from "@mui/material/styles";
import { useEffect, useRef } from "react";
import { useMessages } from "../i18n.ts";

interface Props {
  label: string;
  value: string;
  onChange(value: string): void;
  autoFocus?: boolean;
  sx?: SxProps;
}

/** The page's search box. Pressing / anywhere on the page jumps to it. */
export function SearchField({ label, value, onChange, autoFocus, sx }: Props) {
  const t = useMessages();
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const busy = (e.target as Element).closest?.("input, textarea, [contenteditable], .MuiModal-root");
      if (e.key !== "/" || e.ctrlKey || e.metaKey || e.altKey || busy) return;
      e.preventDefault();
      input.current?.select();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);

  return (
    <TextField
      fullWidth
      inputRef={input}
      autoFocus={autoFocus}
      placeholder={label}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      sx={sx}
      slotProps={{
        htmlInput: { "aria-label": label, enterKeyHint: "search" },
        input: {
          startAdornment: <InputAdornment position="start"><SearchIcon /></InputAdornment>,
          endAdornment: value && (
            <InputAdornment position="end">
              <IconButton
                edge="end"
                aria-label={t.clear}
                onClick={() => {
                  onChange("");
                  input.current?.focus();
                }}
              >
                <CloseIcon />
              </IconButton>
            </InputAdornment>
          ),
          sx: { borderRadius: 7, bgcolor: "background.paper", "& fieldset": { borderColor: "transparent" } },
        },
      }}
    />
  );
}
