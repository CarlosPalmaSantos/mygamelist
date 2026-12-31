import AddIcon from "@mui/icons-material/Add";
import IconButton from "@mui/material/IconButton";
import InputAdornment from "@mui/material/InputAdornment";
import TextField from "@mui/material/TextField";
import type { Tag } from "@mygamelist/shared";
import { useState } from "react";
import { api } from "../api.ts";
import { useMessages } from "../i18n.ts";
import { useAction } from "../queries.ts";

export function AddTag({ label, gameId, onAdded }: { label: string; gameId: number | null; onAdded?(tag: Tag): void }) {
  const t = useMessages();
  const [name, setName] = useState("");
  const add = useAction(api.addTag, (tag) => {
    setName("");
    onAdded?.(tag);
  });
  const submit = () => name.trim() && !add.busy && add.run(name, gameId);
  return (
    <TextField
      size="small"
      placeholder={label}
      value={name}
      onChange={(e) => setName(e.target.value)}
      onKeyDown={(e) => {
        if (e.key === "Enter") {
          e.preventDefault();
          submit();
        }
      }}
      slotProps={{
        htmlInput: { "aria-label": label, maxLength: 60 },
        input: {
          endAdornment: (
            <InputAdornment position="end">
              <IconButton edge="end" size="small" aria-label={t.add} disabled={!name.trim() || add.busy} onClick={submit}>
                <AddIcon />
              </IconButton>
            </InputAdornment>
          ),
        },
      }}
    />
  );
}
