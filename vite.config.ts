import { fileURLToPath } from "node:url";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { defineConfig, type Plugin } from "vite";
import { VitePWA } from "vite-plugin-pwa";

/** Politique de sécurité du contenu, appliquée au site publié uniquement (le
 * serveur de développement a besoin de scripts en ligne). GitHub Pages ne
 * permet pas de définir d'en-têtes HTTP, d'où la balise <meta>. */
const CSP = [
  "default-src 'self'",
  "script-src 'self' https://accounts.google.com/gsi/client",
  "style-src 'self' 'unsafe-inline' https://accounts.google.com/gsi/style",
  "img-src 'self' blob: data: https:",
  "media-src 'self' blob:",
  "font-src 'self' data:",
  "worker-src 'self' blob:",
  "frame-src https://accounts.google.com",
  [
    "connect-src 'self' blob: data:",
    "https://accounts.google.com/gsi/",
    "https://www.googleapis.com",
    "https://oauth2.googleapis.com",
    "https://api.dropboxapi.com",
    "https://content.dropboxapi.com",
    "https://photon.komoot.io",
    "https://data.geopf.fr",
    "https://server.arcgisonline.com",
    "https://tile.openstreetmap.org",
  ].join(" "),
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
].join("; ");

function cspPlugin(): Plugin {
  return {
    name: "lakymaps-csp",
    apply: "build",
    transformIndexHtml: () => [
      { tag: "meta", attrs: { "http-equiv": "Content-Security-Policy", content: CSP }, injectTo: "head-prepend" },
    ],
  };
}

const tileCache = (name: string, pattern: RegExp) => ({
  urlPattern: pattern,
  handler: "CacheFirst" as const,
  options: {
    cacheName: name,
    expiration: { maxEntries: 600, maxAgeSeconds: 60 * 60 * 24 * 30, purgeOnQuotaError: true },
    cacheableResponse: { statuses: [200] },
  },
});

export default defineConfig({
  // Chemins relatifs : le site fonctionne sous n'importe quelle adresse
  // (https://compte.github.io/LakyMaps/, domaine personnel, localhost...).
  base: "./",
  resolve: { alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) } },
  plugins: [
    react(),
    tailwindcss(),
    cspPlugin(),
    VitePWA({
      registerType: "autoUpdate",
      includeAssets: ["icons/*.png", "favicon.svg"],
      manifest: {
        name: "LakyMaps",
        short_name: "LakyMaps",
        description: "Photos géolocalisées pour visites de site",
        lang: "fr",
        start_url: "./",
        scope: "./",
        display: "standalone",
        background_color: "#f3f7f9",
        theme_color: "#005a80",
        icons: [
          { src: "icons/icon-192.png", sizes: "192x192", type: "image/png" },
          { src: "icons/icon-512.png", sizes: "512x512", type: "image/png" },
          { src: "icons/icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
        ],
      },
      workbox: {
        globPatterns: ["**/*.{js,css,html,svg,png,woff2}"],
        maximumFileSizeToCacheInBytes: 4 * 1024 * 1024,
        runtimeCaching: [
          tileCache("tuiles-satellite", /^https:\/\/server\.arcgisonline\.com\/.*/),
          tileCache("tuiles-osm", /^https:\/\/tile\.openstreetmap\.org\/.*/),
          tileCache("tuiles-ign", /^https:\/\/data\.geopf\.fr\/wmts.*/),
        ],
      },
    }),
  ],
  build: {
    target: "es2022",
    chunkSizeWarningLimit: 900,
  },
});
