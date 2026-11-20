"use client";

import { useEffect } from "react";

/** Registers public/sw.js once, so places can be saved for offline use. */
export function ServiceWorkerRegister() {
  useEffect(() => {
    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.register("/sw.js").catch((error) => {
        console.warn("Service worker registration failed", error);
      });
    }
  }, []);
  return null;
}
