import LogoutIcon from "@mui/icons-material/Logout";
import Avatar from "@mui/material/Avatar";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import FormControlLabel from "@mui/material/FormControlLabel";
import Paper from "@mui/material/Paper";
import Stack from "@mui/material/Stack";
import Switch from "@mui/material/Switch";
import TextField from "@mui/material/TextField";
import ToggleButton from "@mui/material/ToggleButton";
import ToggleButtonGroup from "@mui/material/ToggleButtonGroup";
import Typography from "@mui/material/Typography";
import { useColorScheme } from "@mui/material/styles";
import { useQuery } from "@tanstack/react-query";
import { type FormEvent, type ReactNode, useState } from "react";
import { api, getSession } from "../api.ts";
import { LanguagePicker } from "../components/LanguagePicker.tsx";
import { Loaded, Page } from "../components/Page.tsx";
import { useToast } from "../components/Toast.tsx";
import { useMessages } from "../i18n.ts";
import { useAction } from "../queries.ts";

export function AccountPage() {
  const t = useMessages();
  const session = getSession();
  const { mode, setMode } = useColorScheme();
  const version = useQuery({ queryKey: ["version"], queryFn: api.serverVersion });
  const username = session?.user.username ?? "";
  // Asked every time: an administrator may have changed it since signing in.
  const me = useQuery({ queryKey: ["me"], queryFn: api.me });

  return (
    <Page narrow>
      <Stack spacing={2}>
        <Stack direction="row" spacing={2} sx={{ alignItems: "center", pb: 1 }}>
          <Avatar sx={{ width: 64, height: 64, fontSize: 28, fontWeight: 600, bgcolor: "primary.main", color: "primary.contrastText" }}>
            {username.slice(0, 1).toUpperCase()}
          </Avatar>
          <Box sx={{ minWidth: 0, overflowWrap: "anywhere" }}>
            <Typography variant="h4" component="h1">{username}</Typography>
            <Typography color="text.secondary">{session?.server || window.location.origin}</Typography>
            {version.isSuccess && <Typography color="text.secondary">{t.serverVersion(version.data ?? t.oldServer)}</Typography>}
          </Box>
        </Stack>
        <Section title={t.appearance}>
          <Setting label={t.theme}>
            <ToggleButtonGroup exclusive aria-label={t.theme} value={mode ?? "system"} onChange={(_, m) => m && setMode(m)}>
              <ToggleButton value="light">{t.light}</ToggleButton>
              <ToggleButton value="system">{t.system}</ToggleButton>
              <ToggleButton value="dark">{t.dark}</ToggleButton>
            </ToggleButtonGroup>
          </Setting>
          <Setting label={t.language}><LanguagePicker /></Setting>
        </Section>
        <Section title={t.changePassword}><PasswordForm /></Section>
        {me.data?.admin && <Section title={t.users}><Users me={me.data.id} /></Section>}
        <Button color="error" variant="outlined" startIcon={<LogoutIcon />} onClick={() => api.signOut()} sx={{ alignSelf: "flex-start" }}>
          {t.signOut}
        </Button>
      </Stack>
    </Page>
  );
}

function Users({ me }: { me: number }) {
  const t = useMessages();
  const users = useQuery({ queryKey: ["users"], queryFn: api.users });
  const setAdmin = useAction(api.setAdmin);
  return (
    <>
      <Typography variant="body2" color="text.secondary">{t.adminHelp}</Typography>
      <Loaded query={users}>
        {(list) =>
          list.map((user) => (
            <Setting key={user.id} label={user.id === me ? `${user.username} (${t.you})` : user.username}>
              <FormControlLabel
                label={t.admin}
                control={<Switch checked={user.admin} disabled={setAdmin.busy} onChange={(e) => setAdmin.run(user.id, e.target.checked)} slotProps={{ input: { "aria-label": `${t.admin}: ${user.username}` } }} />}
              />
            </Setting>
          ))
        }
      </Loaded>
    </>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <Paper component="section" sx={{ p: { xs: 2, sm: 3 }, borderRadius: 6 }}>
      <Typography variant="h6" component="h2" sx={{ mb: 2 }}>{title}</Typography>
      <Stack spacing={2}>{children}</Stack>
    </Paper>
  );
}

function Setting({ label, children }: { label: string; children: ReactNode }) {
  return (
    <Box sx={{ display: "flex", flexWrap: "wrap", gap: 1, alignItems: "center", justifyContent: "space-between" }}>
      <Typography>{label}</Typography>
      {children}
    </Box>
  );
}

function PasswordForm() {
  const t = useMessages();
  const toast = useToast();
  const [current, setCurrent] = useState("");
  const [password, setPassword] = useState("");
  const change = useAction(api.changePassword, () => {
    setCurrent("");
    setPassword("");
    toast(t.passwordChanged);
  });
  const submit = (e: FormEvent) => {
    e.preventDefault();
    change.run(current, password);
  };
  return (
    <Stack component="form" onSubmit={submit} spacing={2} sx={{ alignItems: "flex-start" }}>
      <TextField fullWidth required type="password" label={t.currentPassword} autoComplete="current-password" value={current} onChange={(e) => setCurrent(e.target.value)} />
      <TextField
        fullWidth
        required
        type="password"
        label={t.newPassword}
        helperText={t.passwordHelp}
        autoComplete="new-password"
        value={password}
        onChange={(e) => setPassword(e.target.value)}
        slotProps={{ htmlInput: { minLength: 8 } }}
      />
      <Button type="submit" variant="contained" disabled={change.busy}>{t.change}</Button>
    </Stack>
  );
}
