import type { CapacitorConfig } from "@capacitor/cli";

const config: CapacitorConfig = {
  appId: "app.mygamelist",
  appName: "MyGameList",
  webDir: "dist",
  server: {
    // The server usually runs on the home network, or on this phone in Termux, without HTTPS.
    // An https page could not call it.
    androidScheme: "http",
    cleartext: true,
  },
};

export default config;
