import CollectionsBookmarkIcon from "@mui/icons-material/CollectionsBookmark";
import LocalOfferIcon from "@mui/icons-material/LocalOffer";
import PersonIcon from "@mui/icons-material/Person";
import SearchIcon from "@mui/icons-material/Search";
import ViewModuleIcon from "@mui/icons-material/ViewModule";
import Box from "@mui/material/Box";
import ButtonBase from "@mui/material/ButtonBase";
import { useColorScheme } from "@mui/material/styles";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useSyncExternalStore } from "react";
import { Link, Navigate, Route, Routes, useLocation, useNavigationType } from "react-router";
import { getSession, onSessionChange } from "./api.ts";
import { useMessages } from "./i18n.ts";
import { styleSystemBars } from "./native.ts";
import { AccountPage } from "./pages/Account.tsx";
import { CollectionPage } from "./pages/Collection.tsx";
import { CollectionsPage } from "./pages/Collections.tsx";
import { FolderPage } from "./pages/Folder.tsx";
import { GamePage } from "./pages/Game.tsx";
import { LibraryPage } from "./pages/Library.tsx";
import { LoginPage } from "./pages/Login.tsx";
import { SearchPage } from "./pages/Search.tsx";
import { TagsPage } from "./pages/Tags.tsx";

const NAV = [
  { to: "/", label: "library", Icon: ViewModuleIcon },
  { to: "/search", label: "search", Icon: SearchIcon },
  { to: "/collections", label: "collections", Icon: CollectionsBookmarkIcon },
  { to: "/tags", label: "tags", Icon: LocalOfferIcon },
  { to: "/account", label: "account", Icon: PersonIcon },
] as const;

export function App() {
  const session = useSyncExternalStore(onSessionChange, getSession);
  const client = useQueryClient();
  const { pathname } = useLocation();
  const navigation = useNavigationType();
  const { mode, systemMode } = useColorScheme();
  const shown = mode === "system" ? systemMode : mode;

  useEffect(() => {
    if (shown) styleSystemBars(shown);
  }, [shown]);

  // Never show one user's cached data to the next one.
  useEffect(() => {
    if (!session) client.clear();
  }, [session, client]);

  // Start new pages at the top; going back keeps the browser's restored position.
  useEffect(() => {
    if (navigation !== "POP") window.scrollTo(0, 0);
  }, [pathname, navigation]);

  if (!session) return <LoginPage />;
  return (
    <Box sx={{ display: "flex", minHeight: "100dvh" }}>
      <NavBar pathname={pathname} />
      <Box sx={{ flex: 1, minWidth: 0, position: "relative", zIndex: 0, pt: "var(--safe-top)", pb: { xs: "calc(80px + var(--safe-bottom))", md: 0 } }}>
        <Routes>
          <Route path="/" element={<LibraryPage />} />
          <Route path="/search" element={<SearchPage />} />
          <Route path="/game/:id" element={<GamePage />} />
          <Route path="/collections" element={<CollectionsPage />} />
          <Route path="/collections/:id" element={<CollectionPage />} />
          <Route path="/folders/:id" element={<FolderPage />} />
          <Route path="/tags" element={<TagsPage />} />
          <Route path="/account" element={<AccountPage />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </Box>
    </Box>
  );
}

/** Material 3 navigation: a bottom bar on phones, a rail on larger screens. */
function NavBar({ pathname }: { pathname: string }) {
  const t = useMessages();
  return (
    <Box
      component="nav"
      sx={{
        zIndex: "appBar",
        bgcolor: "background.paper",
        display: "flex",
        position: { xs: "fixed", md: "sticky" },
        inset: { xs: "auto 0 0 0", md: "0 auto auto 0" },
        height: { xs: "calc(80px + var(--safe-bottom))", md: "100dvh" },
        pb: { xs: "var(--safe-bottom)", md: 0 },
        width: { md: 96 },
        flexDirection: { md: "column" },
        justifyContent: { xs: "space-around", md: "flex-start" },
        gap: { md: 1.5 },
        pt: { md: 3 },
      }}
    >
      <Box component="img" src="/icon.svg" alt="" sx={{ display: { xs: "none", md: "block" }, width: 48, height: 48, mx: "auto", mb: 1 }} />
      {NAV.map(({ to, label, Icon }) => {
        // Folders are part of "My games".
        const active = pathname === to || pathname.startsWith(`${to}/`) || (to === "/" && pathname.startsWith("/folders/"));
        return (
          <ButtonBase
            key={to}
            component={Link}
            to={to}
            aria-current={active ? "page" : undefined}
            sx={{
              flex: { xs: 1, md: "none" },
              flexDirection: "column",
              gap: 0.5,
              py: { md: 0.5 },
              fontSize: 12,
              fontWeight: active ? 700 : 500,
              color: active ? "text.primary" : "text.secondary",
              "&:focus-visible .pill, &:hover .pill": { bgcolor: "secondary.main" },
            }}
          >
            <Box
              className="pill"
              sx={{
                display: "grid",
                placeItems: "center",
                width: 60,
                height: 32,
                borderRadius: 4,
                transition: "background-color .2s",
                bgcolor: active ? "secondary.main" : "transparent",
                color: active ? "secondary.contrastText" : "inherit",
              }}
            >
              <Icon />
            </Box>
            {t[label]}
          </ButtonBase>
        );
      })}
    </Box>
  );
}
