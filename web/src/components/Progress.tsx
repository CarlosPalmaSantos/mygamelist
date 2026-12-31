import Box from "@mui/material/Box";
import LinearProgress from "@mui/material/LinearProgress";
import Typography from "@mui/material/Typography";
import { useMessages } from "../i18n.ts";

export function Progress({ done, total, extras = 0, extrasDone = 0 }: { done: number; total: number; extras?: number; extrasDone?: number }) {
  const t = useMessages();
  if (!total && !extras) return null;
  if (!total) return <Typography variant="body2" color="text.secondary" sx={{ mt: 2 }}>{t.extraProgress(extrasDone, extras)}</Typography>;
  return (
    <Box sx={{ mt: 2, maxWidth: 420 }}>
      <Typography variant="body2" color="text.secondary" sx={{ mb: 0.5 }}>{t.progress(done, total)}</Typography>
      <LinearProgress variant="determinate" value={(100 * done) / total} aria-label={t.progress(done, total)} sx={{ height: 8, borderRadius: 4 }} />
      {extras > 0 && <Typography variant="body2" color="text.secondary" sx={{ mt: 0.5 }}>{t.extraProgress(extrasDone, extras)}</Typography>}
    </Box>
  );
}
