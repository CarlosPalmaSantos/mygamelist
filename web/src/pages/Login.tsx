import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Paper from "@mui/material/Paper";
import Stack from "@mui/material/Stack";
import TextField from "@mui/material/TextField";
import Typography from "@mui/material/Typography";
import { type FormEvent, useState } from "react";
import { api, lastServer } from "../api.ts";
import { LanguagePicker } from "../components/LanguagePicker.tsx";
import { useMessages } from "../i18n.ts";
import { isNative } from "../native.ts";

export function LoginPage() {
  const t = useMessages();
  const [mode, setMode] = useState<"login" | "register">("login");
  const [server, setServer] = useState(lastServer);
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const login = mode === "login";

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      await api.signIn(mode, isNative ? server : "", username.trim(), password);
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  };

  return (
    <Box sx={{ minHeight: "100dvh", display: "grid", placeItems: "center", p: 2, pt: "calc(16px + var(--safe-top))" }}>
      <Paper component="form" onSubmit={submit} sx={{ width: "100%", maxWidth: 400, p: { xs: 3, sm: 4 }, borderRadius: 7 }}>
        <Stack spacing={2.5}>
          <Stack direction="row" sx={{ alignItems: "center", justifyContent: "space-between" }}>
            <Box component="img" src="/icon.svg" alt="" sx={{ width: 56, height: 56 }} />
            <LanguagePicker size="small" />
          </Stack>
          <Box>
            <Typography variant="h5" component="h1">
              {login ? t.signInTitle : t.registerTitle}
            </Typography>
            <Typography color="text.secondary">{t.tagline}</Typography>
          </Box>
          {error && <Alert severity="error">{error}</Alert>}
          {isNative && (
            <TextField
              label={t.server}
              placeholder="192.168.1.20:3000"
              helperText={t.serverHelp}
              value={server}
              onChange={(e) => setServer(e.target.value)}
              required
              slotProps={{ htmlInput: { inputMode: "url", autoCapitalize: "none", autoCorrect: "off" } }}
            />
          )}
          <TextField
            label={t.username}
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            required
            autoFocus={!isNative}
            autoComplete="username"
            slotProps={{ htmlInput: { autoCapitalize: "none" } }}
          />
          <TextField
            label={t.password}
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            required
            helperText={login ? undefined : t.passwordHelp}
            autoComplete={login ? "current-password" : "new-password"}
            slotProps={{ htmlInput: { minLength: login ? undefined : 8 } }}
          />
          <Button type="submit" variant="contained" size="large" disabled={busy}>
            {login ? t.signIn : t.register}
          </Button>
          <Button onClick={() => setMode(login ? "register" : "login")}>{login ? t.toRegister : t.toSignIn}</Button>
        </Stack>
      </Paper>
    </Box>
  );
}
