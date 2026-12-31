import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Paper from "@mui/material/Paper";
import Stack from "@mui/material/Stack";
import TextField from "@mui/material/TextField";
import Typography from "@mui/material/Typography";
import { type FormEvent, useState } from "react";
import { api, lastServer } from "../api.ts";
import { isNative } from "../native.ts";

export function LoginPage() {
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
          <Box component="img" src="/icon.svg" alt="" sx={{ width: 56, height: 56 }} />
          <Box>
            <Typography variant="h5" component="h1">
              {login ? "Entra en MyGameList" : "Crea tu cuenta"}
            </Typography>
            <Typography color="text.secondary">Tus juegos, sus estados y tus rejugadas.</Typography>
          </Box>
          {error && <Alert severity="error">{error}</Alert>}
          {isNative && (
            <TextField
              label="Servidor"
              placeholder="192.168.1.20:3000"
              helperText="La dirección que muestra el servidor al arrancar"
              value={server}
              onChange={(e) => setServer(e.target.value)}
              required
              slotProps={{ htmlInput: { inputMode: "url", autoCapitalize: "none", autoCorrect: "off" } }}
            />
          )}
          <TextField
            label="Usuario"
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            required
            autoFocus={!isNative}
            autoComplete="username"
            slotProps={{ htmlInput: { autoCapitalize: "none" } }}
          />
          <TextField
            label="Contraseña"
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            required
            helperText={login ? undefined : "Al menos 8 caracteres"}
            autoComplete={login ? "current-password" : "new-password"}
            slotProps={{ htmlInput: { minLength: login ? undefined : 8 } }}
          />
          <Button type="submit" variant="contained" size="large" disabled={busy}>
            {login ? "Entrar" : "Crear cuenta"}
          </Button>
          <Button onClick={() => setMode(login ? "register" : "login")}>{login ? "Crear una cuenta nueva" : "Ya tengo cuenta"}</Button>
        </Stack>
      </Paper>
    </Box>
  );
}
