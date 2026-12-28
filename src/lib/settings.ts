import { useSyncExternalStore } from "react";
import config from "../../config.json";
import type { QualityPreset } from "./image";

export type Settings = {
  theme: "auto" | "clair" | "sombre";
  quality: QualityPreset;
  company: string;
  wifiOnly: boolean;
  googleClientId: string;
  dropboxAppKey: string;
  lastProjectId: string;
  welcomed: boolean;
};

const DEFAULTS: Settings = {
  theme: "auto",
  quality: "standard",
  company: "",
  wifiOnly: false,
  googleClientId: "",
  dropboxAppKey: "",
  lastProjectId: "",
  welcomed: false,
};

const KEY = "lakymaps:reglages";
const listeners = new Set<() => void>();
let current: Settings = load();

function load(): Settings {
  try {
    return { ...DEFAULTS, ...JSON.parse(localStorage.getItem(KEY) ?? "{}") };
  } catch {
    return DEFAULTS;
  }
}

export const getSettings = () => current;

export function updateSettings(patch: Partial<Settings>) {
  current = { ...current, ...patch };
  localStorage.setItem(KEY, JSON.stringify(current));
  if (patch.theme) applyTheme();
  listeners.forEach((l) => l());
}

export function useSettings(): Settings {
  return useSyncExternalStore(
    (l) => (listeners.add(l), () => listeners.delete(l)),
    () => current,
  );
}

/** Identifiants d'application : config.json (valable pour tous les appareils),
 * ou à défaut la valeur saisie dans les réglages de cet appareil. */
export const googleClientId = () => config.googleClientId || current.googleClientId.trim();
export const dropboxAppKey = () => config.dropboxAppKey || current.dropboxAppKey.trim();
export const configuredIn = { google: Boolean(config.googleClientId), dropbox: Boolean(config.dropboxAppKey) };

const darkQuery = window.matchMedia("(prefers-color-scheme: dark)");
export function applyTheme() {
  const dark = current.theme === "sombre" || (current.theme === "auto" && darkQuery.matches);
  document.documentElement.classList.toggle("dark", dark);
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", dark ? "#0b1a22" : "#005a80");
}
darkQuery.addEventListener("change", applyTheme);
