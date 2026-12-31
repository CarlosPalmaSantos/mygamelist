import { App } from "@capacitor/app";
import { Capacitor, SystemBars, SystemBarsStyle } from "@capacitor/core";

/** True inside the Android app, where the server address must be typed in. */
export const isNative = Capacitor.isNativePlatform();

/** The Android back button closes the open dialog or menu, then goes back, then leaves the app. */
export function handleBackButton() {
  if (!isNative) return;
  App.addListener("backButton", ({ canGoBack }) => {
    const modal = [...document.querySelectorAll(".MuiModal-root")].at(-1);
    if (modal) {
      const inside = modal.querySelector("[tabindex='-1']") ?? modal;
      inside.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    } else if (canGoBack) {
      window.history.back();
    } else {
      App.minimizeApp();
    }
  });
}

/** Keeps the status bar icons readable when the theme chosen in the app differs from the system's. */
export function styleSystemBars(mode: "light" | "dark") {
  if (isNative) SystemBars.setStyle({ style: mode === "dark" ? SystemBarsStyle.Dark : SystemBarsStyle.Light });
}
