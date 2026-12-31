import Button from "@mui/material/Button";
import Stack from "@mui/material/Stack";
import TextField from "@mui/material/TextField";
import ToggleButton from "@mui/material/ToggleButton";
import ToggleButtonGroup from "@mui/material/ToggleButtonGroup";
import Typography from "@mui/material/Typography";
import { useColorScheme } from "@mui/material/styles";
import { useQuery } from "@tanstack/react-query";
import { type FormEvent, useState } from "react";
import { api, getSession } from "../api.ts";
import { Page } from "../components/Page.tsx";
import { useToast } from "../components/Toast.tsx";
import { useAction } from "../queries.ts";

export function AccountPage() {
  const session = getSession();
  const { mode, setMode } = useColorScheme();
  const [current, setCurrent] = useState("");
  const [password, setPassword] = useState("");
  const toast = useToast();
  const version = useQuery({ queryKey: ["version"], queryFn: api.serverVersion });
  const change = useAction(api.changePassword, () => {
    setCurrent("");
    setPassword("");
    toast("Contraseña cambiada. Las demás sesiones se han cerrado.");
  });
  const submit = (e: FormEvent) => {
    e.preventDefault();
    change.run(current, password);
  };

  return (
    <Page narrow>
      <Stack spacing={5} sx={{ alignItems: "flex-start" }}>
        <div>
          <Typography variant="h4" component="h1">{session?.user.username}</Typography>
          <Typography color="text.secondary">{session?.server || window.location.origin}</Typography>
          {version.data && <Typography color="text.secondary">Versión del servidor: {version.data}</Typography>}
        </div>
        <Stack spacing={1.5}>
          <Typography variant="h6" component="h2">Tema</Typography>
          <ToggleButtonGroup exclusive value={mode ?? "system"} onChange={(_, m) => m && setMode(m)}>
            <ToggleButton value="light" sx={{ textTransform: "none", px: 3 }}>Claro</ToggleButton>
            <ToggleButton value="system" sx={{ textTransform: "none", px: 3 }}>Sistema</ToggleButton>
            <ToggleButton value="dark" sx={{ textTransform: "none", px: 3 }}>Oscuro</ToggleButton>
          </ToggleButtonGroup>
        </Stack>
        <Stack component="form" onSubmit={submit} spacing={2} sx={{ width: "100%", maxWidth: 400, alignItems: "flex-start" }}>
          <Typography variant="h6" component="h2">Cambiar contraseña</Typography>
          <TextField fullWidth required type="password" label="Contraseña actual" autoComplete="current-password" value={current} onChange={(e) => setCurrent(e.target.value)} />
          <TextField
            fullWidth
            required
            type="password"
            label="Contraseña nueva"
            helperText="Al menos 8 caracteres"
            autoComplete="new-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            slotProps={{ htmlInput: { minLength: 8 } }}
          />
          <Button type="submit" variant="contained" disabled={change.busy}>Cambiar</Button>
        </Stack>
        <Button color="error" variant="outlined" onClick={() => api.signOut()}>Cerrar sesión</Button>
      </Stack>
    </Page>
  );
}
