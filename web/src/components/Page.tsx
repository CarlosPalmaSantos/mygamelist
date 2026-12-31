import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import CircularProgress from "@mui/material/CircularProgress";
import Typography from "@mui/material/Typography";
import type { UseQueryResult } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { useMessages } from "../i18n.ts";

export function Page({ children, narrow }: { children: ReactNode; narrow?: boolean }) {
  return (
    <Box component="main" sx={{ maxWidth: narrow ? 760 : 1400, mx: "auto", px: { xs: 2, md: 4 }, pt: { xs: 2, md: 4 }, pb: 4 }}>
      {children}
    </Box>
  );
}

export function Empty({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <Box sx={{ textAlign: "center", py: 10, px: 2 }}>
      <Typography variant="h6">{title}</Typography>
      <Box sx={{ mt: 1, color: "text.secondary" }}>{children}</Box>
    </Box>
  );
}

/** Shows loading (`skeleton`, or a spinner) and error states, then the data. */
export function Loaded<T>({ query, skeleton, children }: { query: UseQueryResult<T>; skeleton?: ReactNode; children: (data: T) => ReactNode }) {
  const t = useMessages();
  if (query.data !== undefined) return children(query.data);
  if (query.isError) {
    return (
      <Alert severity="error" sx={{ my: 4 }} action={<Button color="inherit" onClick={() => query.refetch()}>{t.retry}</Button>}>
        {query.error.message}
      </Alert>
    );
  }
  if (skeleton) return <div aria-busy="true" aria-label={t.loading}>{skeleton}</div>;
  return (
    <Box sx={{ display: "grid", placeItems: "center", py: 10 }}>
      <CircularProgress aria-label={t.loading} />
    </Box>
  );
}
