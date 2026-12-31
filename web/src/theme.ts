import { createTheme } from "@mui/material/styles";

// Material 3 tonal palette, mapped onto MUI's theme.
export const theme = createTheme({
  cssVariables: true,
  colorSchemes: {
    light: {
      palette: {
        primary: { main: "#006a62", contrastText: "#ffffff" },
        secondary: { main: "#cce8e3", contrastText: "#05201d" },
        error: { main: "#ba1a1a" },
        background: { default: "#f4fbf8", paper: "#e9efed" },
        text: { primary: "#161d1c", secondary: "#3f4947" },
        divider: "#bec9c6",
      },
    },
    dark: {
      palette: {
        primary: { main: "#82d5c9", contrastText: "#003732" },
        secondary: { main: "#334b48", contrastText: "#cce8e3" },
        error: { main: "#ffb4ab" },
        background: { default: "#0e1514", paper: "#1a2120" },
        text: { primary: "#dde4e2", secondary: "#bec9c6" },
        divider: "#3f4947",
      },
    },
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
