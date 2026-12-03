import React from "react";
import ReactDOM from "react-dom/client";
import "@fontsource-variable/inter";
import "./styles/tokens.css";
import "./styles/base.css";
import "./styles/layout.css";
import "./styles/components.css";
import { App } from "./App";
import { applyTheme, followSystemTheme, readThemePref } from "./lib/theme";

// Setzt normalerweise schon public/theme-init.js; hier noch einmal, falls die Datei fehlt (z. B. im Test-Build)
applyTheme(readThemePref());
followSystemTheme();

// Nach einem Update der App heißen die nachgeladenen Dateien anders; ein Browser mit der alten Seite bekommt dann
// „Failed to fetch dynamically imported module“ (Rückmeldung ABM 03.12.2026). Einmal neu laden holt die neue Fassung.
// Der Merker verhindert eine Endlosschleife, falls das Laden auch danach scheitert.
const RELOAD_MERKER = "abm-neu-geladen";
window.addEventListener("vite:preloadError", (ev) => {
  const schon = sessionStorage.getItem(RELOAD_MERKER);
  if (schon && Date.now() - Number(schon) < 60_000) return;
  ev.preventDefault();
  sessionStorage.setItem(RELOAD_MERKER, String(Date.now()));
  window.location.reload();
});

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
