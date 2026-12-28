import { useEffect, useState } from "react";
import { db } from "./db";
import type { Media, Project } from "./types";

export type BlobKind = "original" | "stamped" | "thumb" | "cover";
type Owner = Media | Project;

export function fileRev(owner: Owner, kind: BlobKind): string | null {
  if (kind === "cover") return (owner as Project).coverRev ?? null;
  return (owner as Media).revs?.[kind] ?? null;
}

/** Fichier à montrer en grand : une vidéo n'a pas de version avec bandeau. */
export const displayKind = (m: Media): BlobKind => (m.type === "video" ? "original" : "stamped");

const blobKey = (id: string, kind: BlobKind) => `${id}:${kind}`;

export async function putBlob(id: string, kind: BlobKind, rev: string, blob: Blob) {
  await db.blobs.put({ key: blobKey(id, kind), rev, blob });
}

export async function getLocalBlob(owner: Owner, kind: BlobKind): Promise<Blob | null> {
  const rev = fileRev(owner, kind);
  if (!rev) return null;
  const stored = await db.blobs.get(blobKey(owner.id, kind));
  return stored && stored.rev === rev ? stored.blob : null;
}

export const allBlobKeys = (id: string) => (["original", "stamped", "thumb", "cover"] as const).map((k) => blobKey(id, k));

export class BlobUnavailableError extends Error {
  constructor(message = "Ce fichier est dans votre cloud : reconnectez-vous à Internet et à votre cloud pour l'ouvrir.") {
    super(message);
  }
}

type Downloader = (owner: Owner, kind: BlobKind) => Promise<Blob>;
let downloader: Downloader | null = null;
/** Branché par la synchronisation, pour éviter une dépendance circulaire. */
export const setBlobDownloader = (fn: Downloader) => (downloader = fn);

// Limite les téléchargements simultanés (galerie de plusieurs centaines de vignettes).
let active = 0;
const waiting: (() => void)[] = [];
async function withSlot<T>(fn: () => Promise<T>): Promise<T> {
  if (active >= 5) await new Promise<void>((resolve) => waiting.push(resolve));
  active += 1;
  try {
    return await fn();
  } finally {
    active -= 1;
    waiting.shift()?.();
  }
}

const inFlight = new Map<string, Promise<Blob>>();

/** Fichier local, ou à défaut téléchargé depuis le cloud puis conservé. */
export async function getBlob(owner: Owner, kind: BlobKind): Promise<Blob> {
  const local = await getLocalBlob(owner, kind);
  if (local) return local;
  const rev = fileRev(owner, kind);
  if (!rev || !downloader) throw new BlobUnavailableError();
  const key = `${blobKey(owner.id, kind)}:${rev}`;
  let pending = inFlight.get(key);
  if (!pending) {
    const fetchBlob = downloader;
    pending = withSlot(async () => {
      const isOriginal = kind === "original" && "mime" in owner;
      const blob = new Blob([await fetchBlob(owner, kind)], { type: isOriginal ? owner.mime : "image/jpeg" });
      await putBlob(owner.id, kind, rev, blob);
      return blob;
    }).finally(() => inFlight.delete(key));
    inFlight.set(key, pending);
  }
  return pending;
}

// Adresses « blob: » partagées entre composants. Les plus anciennes sont
// libérées au-delà d'un certain nombre, sauf si elles sont encore affichées.
type UrlEntry = { url: string; users: number };
const urls = new Map<string, UrlEntry>();
const MAX_URLS = 400;

function trimUrls() {
  if (urls.size <= MAX_URLS) return;
  for (const [key, entry] of urls) {
    if (entry.users > 0) continue;
    URL.revokeObjectURL(entry.url);
    urls.delete(key);
    if (urls.size <= MAX_URLS) return;
  }
}

/** Adresse affichable hors composant React (repères de la carte). */
export async function acquireUrl(owner: Owner, kind: BlobKind): Promise<{ url: string; release: () => void }> {
  const key = `${owner.id}:${kind}:${fileRev(owner, kind)}`;
  const blob = urls.has(key) ? null : await getBlob(owner, kind);
  const entry = urls.get(key) ?? { url: URL.createObjectURL(blob as Blob), users: 0 };
  urls.set(key, entry);
  entry.users += 1;
  trimUrls();
  return { url: entry.url, release: () => (entry.users -= 1) };
}

export type BlobUrlState = { url: string | null; error: string | null };

/** Adresse affichable d'un fichier (se met à jour quand sa version change). */
export function useBlobUrl(owner: Owner | null | undefined, kind: BlobKind): BlobUrlState {
  const rev = owner ? fileRev(owner, kind) : null;
  const key = owner && rev ? `${owner.id}:${kind}:${rev}` : null;
  const [state, setState] = useState<BlobUrlState & { key: string | null }>({ url: null, error: null, key: null });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!key || !owner) return;
    let cancelled = false;
    let held: UrlEntry | null = null;
    const hold = (entry: UrlEntry) => {
      entry.users += 1;
      held = entry;
      setState({ url: entry.url, error: null, key });
    };
    const cached = urls.get(key);
    if (cached) hold(cached);
    else {
      getBlob(owner, kind)
        .then((blob) => {
          if (cancelled) return;
          const entry = urls.get(key) ?? { url: URL.createObjectURL(blob), users: 0 };
          urls.set(key, entry);
          hold(entry);
          trimUrls();
        })
        .catch((err: Error) => !cancelled && setState({ url: null, error: err.message, key }));
    }
    return () => {
      cancelled = true;
      if (held) held.users -= 1;
    };
    // `owner` change d'identité à chaque lecture de la base ; seule la version compte.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, attempt]);

  // Nouvelle tentative quand le cloud redevient joignable.
  useEffect(() => {
    if (!state.error) return;
    const retry = () => setAttempt((n) => n + 1);
    window.addEventListener("lakymaps:cloud-pret", retry);
    return () => window.removeEventListener("lakymaps:cloud-pret", retry);
  }, [state.error]);

  // Garde l'image précédente pendant le chargement de la nouvelle version.
  if (!key) return { url: null, error: null };
  if (state.key !== key && !state.key?.startsWith(`${owner?.id}:${kind}:`)) return { url: null, error: null };
  return { url: state.url, error: state.error };
}
