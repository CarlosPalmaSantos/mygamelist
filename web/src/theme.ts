import { createTheme } from "@mui/material/styles";

// Catppuccin (https://catppuccin.com): Latte when light, Mocha when dark, mauve as the accent.
const latte = { base: "#eff1f5", mantle: "#e6e9ef", crust: "#dce0e8", surface0: "#ccd0da", surface1: "#bcc0cc", text: "#4c4f69", subtext: "#5c5f77", mauve: "#8839ef", pink: "#ea76cb", red: "#d20f39", green: "#40a02b", yellow: "#df8e1d", blue: "#1e66f5" };
export const mocha = { base: "#1e1e2e", mantle: "#181825", crust: "#11111b", surface0: "#313244", surface1: "#45475a", text: "#cdd6f4", subtext: "#bac2de", mauve: "#cba6f7", pink: "#f5c2e7", red: "#f38ba8", green: "#a6e3a1", yellow: "#f9e2af", blue: "#89b4fa" };

const palette = (c: typeof latte, contrast: string) => ({
  primary: { main: c.mauve, contrastText: contrast },
  secondary: { main: c.surface0, contrastText: c.text },
  error: { main: c.red, contrastText: contrast },
  warning: { main: c.yellow },
  success: { main: c.green },
  info: { main: c.blue },
  background: { default: c.base, paper: c.mantle },
  text: { primary: c.text, secondary: c.subtext },
  divider: c.surface1,
});

export const theme = createTheme({
  cssVariables: true,
  colorSchemes: {
    light: { palette: palette(latte, latte.base) },
    dark: { palette: palette(mocha, mocha.crust) },
  },
  shape: { borderRadius: 4 },
  typography: {
    fontFamily: "'Roboto Flex Variable', Roboto, sans-serif",
    h4: { fontWeight: 600, letterSpacing: "-0.01em" },
    h5: { fontWeight: 600 },
    h6: { fontWeight: 600 },
    button: { textTransform: "none", fontWeight: 600 },
  },
  components: {
    MuiButton: { defaultProps: { disableElevation: true }, styleOverrides: { root: { borderRadius: 20, minHeight: 40, paddingInline: 20 } } },
    MuiPaper: { defaultProps: { elevation: 0 }, styleOverrides: { root: { backgroundImage: "none" } } },
    MuiDialog: { styleOverrides: { paper: { borderRadius: 28 } } },
    MuiMenu: { styleOverrides: { paper: { borderRadius: 16 } } },
    MuiToggleButton: { styleOverrides: { root: { textTransform: "none", paddingInline: 16 } } },
    MuiChip: { styleOverrides: { root: { borderRadius: 8, fontWeight: 500 } } },
  },
});
