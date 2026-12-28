import { googleClientId } from "../settings";
import {
  AuthError, ConflictError, INDEX_NAME, NotFoundError, OLD_INDEX_NAME, fetchRetry, readStored,
  type CloudAccount, type CloudProvider, type CloudUsage, type UploadRequest,
} from "./provider";

/** Accès limité aux seuls fichiers créés par GeoPicx : l'application ne peut
 * pas voir le reste du Drive. */
const SCOPE = "https://www.googleapis.com/auth/drive.file";
const TOKEN_KEY = "lakymaps:google";
const API = "https://www.googleapis.com/drive/v3";
const UPLOAD = "https://www.googleapis.com/upload/drive/v3";
const FOLDER_MIME = "application/vnd.google-apps.folder";
const ROOT_NAME = "GeoPicx";
const OLD_ROOT_NAME = "LakyMaps";

type Token = { value: string; expiresAt: number };
type TokenResponse = { access_token?: string; expires_in?: number; scope?: string; error?: string; error_description?: string };
type TokenClient = { requestAccessToken(): void };
type GoogleApi = {
  accounts: {
    oauth2: {
      initTokenClient(options: {
        client_id: string;
        scope: string;
        prompt?: string;
        login_hint?: string;
        callback: (r: TokenResponse) => void;
        error_callback: (e: { type: string }) => void;
      }): TokenClient;
    };
  };
};
declare global {
  interface Window {
    google?: GoogleApi;
  }
}

let scriptPromise: Promise<void> | null = null;
/** Charge la bibliothèque de connexion Google. À appeler avant le clic, sinon
 * le navigateur risque de bloquer la fenêtre de connexion. */
export function preloadGoogle(): Promise<void> {
  if (window.google?.accounts?.oauth2) return Promise.resolve();
  scriptPromise ??= new Promise<void>((resolve, reject) => {
    const script = document.createElement("script");
    script.src = "https://accounts.google.com/gsi/client";
    script.async = true;
    script.onload = () => resolve();
    script.onerror = () => {
      scriptPromise = null;
      script.remove();
      reject(new Error("Connexion à Google impossible : vérifiez votre accès Internet."));
    };
    document.head.append(script);
  });
  return scriptPromise;
}

const getToken = () => {
  const token = readStored<Token>(TOKEN_KEY);
  return token && token.expiresAt > Date.now() + 60_000 ? token.value : null;
};

const isTransient = async (res: Response) => {
  if (res.status === 429 || res.status >= 500) return true;
  return res.status === 403 && /rateLimitExceeded/i.test(await res.text());
};

async function call(url: string, init: RequestInit = {}): Promise<Response> {
  const token = getToken();
  if (!token) throw new AuthError("Connexion à Google Drive à renouveler.");
  const res = await fetchRetry(url, { ...init, headers: { ...init.headers, Authorization: `Bearer ${token}` } }, isTransient);
  if (res.ok) return res;
  if (res.status === 401) {
    localStorage.removeItem(TOKEN_KEY);
    throw new AuthError("Connexion à Google Drive à renouveler.");
  }
  if (res.status === 404) throw new NotFoundError("Fichier introuvable dans Google Drive.");
  const detail = await res.text();
  if (/storageQuotaExceeded/.test(detail)) throw new Error("Votre Google Drive est plein.");
  if (/accessNotConfigured|SERVICE_DISABLED/.test(detail)) {
    throw new Error("L'API Google Drive n'est pas activée dans votre projet Google Cloud.");
  }
  throw new Error(`Google Drive a répondu ${res.status}.`);
}

const json = async <T,>(url: string, init?: RequestInit) => (await (await call(url, init)).json()) as T;
const jsonBody = (method: string, body: unknown): RequestInit => ({
  method,
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify(body),
});
const quote = (value: string) => `'${value.replace(/\\/g, "\\\\").replace(/'/g, "\\'")}'`;

type DriveFile = { id: string; headRevisionId?: string };

/** Le plus ancien d'abord : si deux appareils ont créé le même dossier au
 * même moment, tous finissent par utiliser le même. */
async function find(query: string): Promise<DriveFile | null> {
  const params = new URLSearchParams({
    q: `${query} and trashed=false`,
    orderBy: "createdTime",
    pageSize: "1",
    fields: "files(id,headRevisionId)",
    spaces: "drive",
  });
  return (await json<{ files: DriveFile[] }>(`${API}/files?${params}`)).files[0] ?? null;
}

const folders = new Map<string, Promise<string>>();

/** Un dossier demandé par plusieurs envois n'est cherché ou créé qu'une fois. */
function once(key: string, task: () => Promise<string>): Promise<string> {
  let pending = folders.get(key);
  if (!pending) {
    pending = task();
    pending.catch(() => folders.delete(key));
    folders.set(key, pending);
  }
  return pending;
}

const findFolder = (parentId: string, name: string) =>
  find(`name=${quote(name)} and mimeType='${FOLDER_MIME}' and ${quote(parentId)} in parents`);
const createFolder = async (parentId: string, name: string) =>
  (await json<DriveFile>(`${API}/files?fields=id`, jsonBody("POST", { name, mimeType: FOLDER_MIME, parents: [parentId] }))).id;
const setName = (id: string, name: string) => call(`${API}/files/${id}?fields=id`, jsonBody("PATCH", { name }));

const rootFolder = () =>
  once("racine", async () => {
    const existing = await findFolder("root", ROOT_NAME);
    if (existing) return existing.id;
    const old = await findFolder("root", OLD_ROOT_NAME);
    if (!old) return createFolder("root", ROOT_NAME);
    await setName(old.id, ROOT_NAME);
    return old.id;
  });

const ensureFolder = (parent: string | null, name: string) =>
  once(`${parent ?? ""}/${name}`, async () => {
    const parentId = parent ?? (await rootFolder());
    return (await findFolder(parentId, name))?.id ?? createFolder(parentId, name);
  });

async function send(blob: Blob, mime: string, metadata: Record<string, unknown>, fileId: string | null): Promise<string> {
  const target = `${UPLOAD}/files${fileId ? `/${fileId}` : ""}`;
  const method = fileId ? "PATCH" : "POST";
  if (blob.size < 4 * 1024 * 1024) {
    const boundary = `geopicx${crypto.randomUUID()}`;
    const body = new Blob([
      `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(metadata)}\r\n--${boundary}\r\nContent-Type: ${mime}\r\n\r\n`,
      blob,
      `\r\n--${boundary}--`,
    ]);
    const file = await json<DriveFile>(`${target}?uploadType=multipart&fields=id`, {
      method, headers: { "Content-Type": `multipart/related; boundary=${boundary}` }, body,
    });
    return file.id;
  }
  const session = await call(`${target}?uploadType=resumable&fields=id`, {
    method,
    headers: { "Content-Type": "application/json; charset=UTF-8", "X-Upload-Content-Type": mime },
    body: JSON.stringify(metadata),
  });
  const location = session.headers.get("Location");
  if (!location) throw new Error("Google Drive n'a pas ouvert la session d'envoi.");
  return (await json<DriveFile>(location, { method: "PUT", headers: { "Content-Type": mime }, body: blob })).id;
}

let indexId: string | null = null;
async function findIndex(): Promise<DriveFile | null> {
  const parent = `${quote(await rootFolder())} in parents`;
  const file = (await find(`name=${quote(INDEX_NAME)} and ${parent}`)) ?? (await find(`name=${quote(OLD_INDEX_NAME)} and ${parent}`));
  indexId = file?.id ?? null;
  return file;
}

export const googleDrive: CloudProvider = {
  id: "google",
  label: "Google Drive",
  hasAccess: () => getToken() !== null,

  async connect(emailHint): Promise<CloudAccount> {
    const clientId = googleClientId();
    if (!clientId) throw new Error("Identifiant Google manquant : voir Réglages.");
    await preloadGoogle();
    const token = await new Promise<Token>((resolve, reject) => {
      window.google!.accounts.oauth2
        .initTokenClient({
          client_id: clientId,
          scope: SCOPE,
          prompt: emailHint ? "" : "select_account",
          login_hint: emailHint,
          callback: (r) => {
            if (!r.access_token) reject(new Error(r.error_description || "Connexion à Google refusée."));
            else if (!r.scope?.includes(SCOPE)) {
              reject(new Error("Autorisez l'accès à Google Drive (case à cocher dans la fenêtre Google) pour continuer."));
            } else resolve({ value: r.access_token, expiresAt: Date.now() + Number(r.expires_in ?? 3600) * 1000 });
          },
          error_callback: (e) =>
            reject(
              new Error(
                e.type === "popup_failed_to_open"
                  ? "La fenêtre Google a été bloquée par le navigateur : autorisez les fenêtres pour ce site."
                  : "Connexion à Google annulée.",
              ),
            ),
        })
        .requestAccessToken();
    });
    localStorage.setItem(TOKEN_KEY, JSON.stringify(token));
    folders.clear();
    const { user } = await json<{ user: { permissionId: string; displayName: string; emailAddress: string } }>(
      `${API}/about?fields=user`,
    );
    return { id: user.permissionId, name: user.displayName, email: user.emailAddress };
  },

  async disconnect() {
    localStorage.removeItem(TOKEN_KEY);
    folders.clear();
    indexId = null;
  },

  async usage(): Promise<CloudUsage> {
    const { storageQuota: q } = await json<{ storageQuota: { limit?: string; usage: string } }>(`${API}/about?fields=storageQuota`);
    return { used: Number(q.usage), total: q.limit ? Number(q.limit) : null };
  },

  async readIndex() {
    const file = await findIndex();
    if (!file) return null;
    const res = await call(`${API}/files/${file.id}?alt=media`, { cache: "no-store" });
    return { text: await res.text(), version: file.headRevisionId ?? "" };
  },

  async writeIndex(text, version) {
    // Drive n'offre pas d'écriture conditionnelle : on vérifie juste avant.
    // En cas de croisement, chaque appareil garde ses données et la
    // synchronisation suivante refait la fusion.
    const current = await findIndex();
    if ((current?.headRevisionId ?? null) !== version) throw new ConflictError();
    const blob = new Blob([text], { type: "application/json" });
    const metadata = indexId ? { name: INDEX_NAME } : { name: INDEX_NAME, parents: [await rootFolder()] };
    indexId = await send(blob, "application/json", metadata, indexId);
  },

  ensureFolder,

  async renameFolder(folder, name) {
    await setName(folder, name);
    folders.clear();
    return folder;
  },

  async upload({ folder, name, blob, mime, replaces }: UploadRequest) {
    if (replaces) {
      try {
        return await send(blob, mime, { name }, replaces);
      } catch (err) {
        if (!(err instanceof NotFoundError)) throw err;
      }
    }
    return send(blob, mime, { name, parents: [folder] }, null);
  },

  download: async (ref) => (await call(`${API}/files/${ref}?alt=media`)).blob(),

  async remove(ref) {
    // Mise à la corbeille du Drive : récupérable pendant 30 jours.
    await call(`${API}/files/${ref}?fields=id`, jsonBody("PATCH", { trashed: true })).catch((err) => {
      if (!(err instanceof NotFoundError)) throw err;
    });
  },
};
