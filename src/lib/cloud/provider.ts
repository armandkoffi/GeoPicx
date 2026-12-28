export type CloudId = "google" | "dropbox";
export type CloudAccount = { id: string; name: string; email: string };
export type CloudUsage = { used: number; total: number | null };

/** L'accès a expiré ou a été retiré : une action de l'utilisateur est requise. */
export class AuthError extends Error {}
/** L'index a été modifié par un autre appareil depuis sa dernière lecture. */
export class ConflictError extends Error {}
export class NotFoundError extends Error {}

export type UploadRequest = {
  folder: string;
  name: string;
  blob: Blob;
  mime: string;
  /** Fichier existant à mettre à jour, s'il est déjà dans le même dossier. */
  replaces: string | null;
};

/** Ce que l'application attend d'un service de stockage. Ajouter un cloud
 * (OneDrive, Nextcloud...) revient à écrire un fichier de ce type. */
export interface CloudProvider {
  readonly id: CloudId;
  readonly label: string;
  /** true si les appels sont possibles sans intervention de l'utilisateur. */
  hasAccess(): boolean;
  /** À appeler depuis un clic. Peut quitter la page (redirection). */
  connect(emailHint?: string): Promise<CloudAccount>;
  disconnect(): Promise<void>;
  usage(): Promise<CloudUsage | null>;
  readIndex(): Promise<{ text: string; version: string } | null>;
  writeIndex(text: string, version: string | null): Promise<void>;
  ensureFolder(parent: string | null, name: string): Promise<string>;
  renameFolder(folder: string, name: string): Promise<string>;
  upload(request: UploadRequest): Promise<string>;
  download(ref: string): Promise<Blob>;
  remove(ref: string): Promise<void>;
}

export const INDEX_NAME = "geopicx-index.json";
/** Nom utilisé quand l'application s'appelait LakyMaps. */
export const OLD_INDEX_NAME = "lakymaps-index.json";

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Appel réseau avec nouvelles tentatives en cas de saturation passagère. */
export async function fetchRetry(url: string, init: RequestInit, isTransient: (res: Response) => Promise<boolean>): Promise<Response> {
  for (let attempt = 0; ; attempt++) {
    const res = await fetch(url, init);
    if (res.ok || attempt >= 4 || !(await isTransient(res.clone()))) return res;
    const retryAfter = Number(res.headers.get("Retry-After")) || 0;
    await wait(Math.min(30000, Math.max(retryAfter * 1000, 2 ** attempt * 800 + Math.random() * 400)));
  }
}

export function readStored<T>(key: string): T | null {
  try {
    return JSON.parse(localStorage.getItem(key) ?? "null") as T | null;
  } catch {
    return null;
  }
}
