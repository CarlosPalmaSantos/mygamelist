import AddPhotoIcon from "@mui/icons-material/AddPhotoAlternate";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Dialog from "@mui/material/Dialog";
import DialogActions from "@mui/material/DialogActions";
import DialogContent from "@mui/material/DialogContent";
import DialogTitle from "@mui/material/DialogTitle";
import Stack from "@mui/material/Stack";
import TextField from "@mui/material/TextField";
import useMediaQuery from "@mui/material/useMediaQuery";
import type { Game } from "@mygamelist/shared";
import { type ChangeEvent, useEffect, useRef, useState } from "react";
import { api } from "../api.ts";
import { useMessages } from "../i18n.ts";
import { useAction } from "../queries.ts";
import { ConfirmDialog } from "./ConfirmDialog.tsx";
import { coverUrl } from "./Cover.tsx";
import { useToast } from "./Toast.tsx";
import { useDiscardGuard } from "./useDiscardGuard.tsx";

/** Shrinks a photo to cover size, cropped to 3:4, as the JPEG the server expects. */
async function toCover(file: File): Promise<Blob> {
  const image = await createImageBitmap(file);
  const scale = Math.max(528 / image.width, 704 / image.height);
  const canvas = Object.assign(document.createElement("canvas"), { width: 528, height: 704 });
  const [w, h] = [image.width * scale, image.height * scale];
  const context = canvas.getContext("2d")!;
  context.fillStyle = "#fff"; // JPEG has no transparency
  context.fillRect(0, 0, 528, 704);
  context.drawImage(image, (528 - w) / 2, (704 - h) / 2, w, h);
  return new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("no blob"))), "image/jpeg", 0.85));
}

const split = (text: string) => text.split(",").map((t) => t.trim()).filter(Boolean);

interface Props {
  /** null to add a new one. */
  game: Game | null;
  initialName?: string;
  onClose(): void;
  onSaved?(game: Game): void;
  onDeleted?(): void;
}

export function GameDialog({ game, initialName = "", onClose, onSaved, onDeleted }: Props) {
  const t = useMessages();
  const [name, setName] = useState(game?.name ?? initialName);
  const [releaseDate, setReleaseDate] = useState(game?.releaseDate ?? "");
  const [genres, setGenres] = useState(game?.genres.join(", ") ?? "");
  const [platforms, setPlatforms] = useState(game?.platforms.join(", ") ?? "");
  const [summary, setSummary] = useState(game?.summary ?? "");
  const [cover, setCover] = useState<{ blob: Blob; url: string } | null>(null);
  const [deleting, setDeleting] = useState(false);
  // Set once created, so retrying after a failed cover upload does not add the game twice.
  const savedId = useRef(game?.id ?? null);
  const fullScreen = useMediaQuery("(max-width: 600px)");
  const toast = useToast();

  const form = JSON.stringify([name, releaseDate, genres, platforms, summary]);
  const [opened] = useState(form);
  const guard = useDiscardGuard(form !== opened || cover !== null, onClose);

  useEffect(() => () => { if (cover) URL.revokeObjectURL(cover.url); }, [cover]);

  const save = useAction(
    async () => {
      const input = { name, releaseDate: releaseDate || null, genres: split(genres), platforms: split(platforms), summary };
      const saved = await api.saveGame(savedId.current, input);
      savedId.current = saved.id;
      return cover ? api.setCover(saved.id, cover.blob) : saved;
    },
    (saved) => {
      guard.done();
      onClose();
      onSaved?.(saved);
    },
  );
  const remove = useAction(api.deleteGame, () => {
    guard.done();
    onDeleted?.();
  });

  const pick = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    try {
      const blob = await toCover(file);
      setCover({ blob, url: URL.createObjectURL(blob) });
    } catch {
      toast(t.badImage);
    }
  };
  const preview = cover?.url ?? (game?.cover ? coverUrl(game.cover) : null);

  return (
    <Dialog
      open
      onClose={guard.close}
      fullWidth
      maxWidth="sm"
      fullScreen={fullScreen}
      slotProps={{ paper: { sx: fullScreen ? { borderRadius: 0, pt: "var(--safe-top)", pb: "var(--safe-bottom)" } : {} } }}
    >
      <DialogTitle>{game ? t.editGame : t.addGame}</DialogTitle>
      <DialogContent>
        <Stack spacing={2.5} sx={{ pt: 1 }}>
          <Stack direction="row" spacing={2}>
            <Button
              component="label"
              aria-label={t.chooseCover}
              sx={{
                width: 120,
                flexShrink: 0,
                aspectRatio: "3 / 4",
                p: 0,
                borderRadius: 3,
                overflow: "hidden",
                bgcolor: "secondary.main",
                color: "secondary.contrastText",
                flexDirection: "column",
                "&:focus-within": { outline: "3px solid", outlineColor: "primary.main" },
              }}
            >
              {preview ? (
                <Box component="img" src={preview} alt="" sx={{ width: "100%", height: "100%", objectFit: "cover" }} />
              ) : (
                <>
                  <AddPhotoIcon />
                  {t.cover}
                </>
              )}
              <Box
                component="input"
                type="file"
                accept="image/*"
                onChange={pick}
                sx={{ position: "absolute", width: 1, height: 1, opacity: 0, overflow: "hidden" }}
              />
            </Button>
            <Stack spacing={2.5} sx={{ flex: 1, minWidth: 0 }}>
              <TextField label={t.name} required autoFocus value={name} onChange={(e) => setName(e.target.value)} slotProps={{ htmlInput: { maxLength: 200 } }} />
              <TextField
                type="date"
                label={t.release}
                value={releaseDate}
                onChange={(e) => setReleaseDate(e.target.value)}
                slotProps={{ inputLabel: { shrink: true } }}
              />
            </Stack>
          </Stack>
          <TextField label={t.platforms} helperText={t.platformsHelp} value={platforms} onChange={(e) => setPlatforms(e.target.value)} />
          <TextField label={t.genres} helperText={t.genresHelp} value={genres} onChange={(e) => setGenres(e.target.value)} />
          <TextField label={t.summary} multiline minRows={3} value={summary} onChange={(e) => setSummary(e.target.value)} slotProps={{ htmlInput: { maxLength: 5000 } }} />
        </Stack>
      </DialogContent>
      <DialogActions sx={{ p: 2 }}>
        {game && <Button color="error" disabled={remove.busy} onClick={() => setDeleting(true)} sx={{ mr: "auto" }}>{t.delete}</Button>}
        <Button onClick={guard.close}>{t.cancel}</Button>
        <Button variant="contained" disabled={!name.trim() || save.busy} onClick={() => save.run()}>{game ? t.save : t.add}</Button>
      </DialogActions>
      {guard.dialog}
      {game && (
        <ConfirmDialog
          open={deleting}
          title={t.deleteGameTitle}
          text={t.deleteGameText}
          action={t.delete}
          onClose={() => setDeleting(false)}
          onConfirm={() => remove.run(game.id)}
        />
      )}
    </Dialog>
  );
}
