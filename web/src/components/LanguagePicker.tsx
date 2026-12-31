import ToggleButton from "@mui/material/ToggleButton";
import ToggleButtonGroup from "@mui/material/ToggleButtonGroup";
import type { Lang } from "@mygamelist/shared";
import { setLang, useLang, useMessages } from "../i18n.ts";

export function LanguagePicker({ size }: { size?: "small" }) {
  const t = useMessages();
  return (
    <ToggleButtonGroup exclusive size={size} aria-label={t.language} value={useLang()} onChange={(_, l: Lang | null) => l && setLang(l)}>
      <ToggleButton value="es" lang="es">Español</ToggleButton>
      <ToggleButton value="en" lang="en">English</ToggleButton>
    </ToggleButtonGroup>
  );
}
