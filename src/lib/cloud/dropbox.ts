import { dropboxAppKey } from "../settings";
import {
  AuthError, ConflictError, INDEX_NAME, NotFoundError, fetchRetry, readStored,
  type CloudAccount, type CloudProvider, type UploadRequest,
} from "./provider";

const TOKEN_KEY = "lakymaps:dropbox";
const PENDING_KEY = "lakymaps:dropbox-connexion";
const API = "https://api.dropboxapi.com/2";
const CONTENT = "https://content.dropboxapi.com/2";
const SCOPES = "account_info.read files.content.read files.content.write";
const CHUNK = 32 * 1024 * 1024;

type Token = { value: string; expiresAt: number; refresh: string };
type TokenResponse = { access_token: string; expires_in: number; refresh_token?: string };

const redirectUri = () => location.origin + location.pathname;

const base64Url = (bytes: Uint8Array) =>
  btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const randomString = () => base64Url(crypto.getRandomValues(new Uint8Array(48)));

async function requestToken(params: Record<string, string>): Promise<TokenResponse> {
  const res = await fetch("https://api.dropboxapi.com/oauth2/token", {
    method: "POST",
    body: new URLSearchParams({ client_id: dropboxAppKey(), ...params }),
  });
  if (res.status >= 500) throw new Error(`Dropbox a répondu ${res.status}.`);
  if (!res.ok) throw new AuthError("Connexion à Dropbox à renouveler.");
  return res.json() as Promise<TokenResponse>;
}

function store(response: TokenResponse, refresh: string): Token {
  const token = { value: response.access_token, expiresAt: Date.now() + response.expires_in * 1000, refresh };
  localStorage.setItem(TOKEN_KEY, JSON.stringify(token));
  return token;
}

let refreshing: Promise<Token> | null = null;
async function accessToken(): Promise<string> {
  const token = readStored<Token>(TOKEN_KEY);
  if (!token) throw new AuthError("Connexion à Dropbox à renouveler.");
  if (token.expiresAt > Date.now() + 60_000) return token.value;
  refreshing ??= requestToken({ grant_type: "refresh_token", refresh_token: token.refresh })
    .then((r) => store(r, token.refresh))
    .catch((err) => {
      if (err instanceof AuthError) localStorage.removeItem(TOKEN_KEY);
      throw err;
    })
    .finally(() => (refreshing = null));
  return (await refreshing).value;
}

const isTransient = async (res: Response) => res.status === 429 || res.status >= 500;

async function call(url: string, init: RequestInit): Promise<Response> {
  const res = await fetchRetry(
    url,
    { method: "POST", ...init, headers: { ...init.headers, Authorization: `Bearer ${await accessToken()}` } },
    isTransient,
  );
  if (res.ok) return res;
  const detail = await res.text();
  if (res.status === 401) {
    if (/missing_scope/.test(detail)) throw new Error("Autorisations manquantes dans l'application Dropbox (onglet Permissions).");
    localStorage.removeItem(TOKEN_KEY);
    throw new AuthError("Connexion à Dropbox à renouveler.");
  }
  if (/not_found/.test(detail)) throw new NotFoundError("Fichier introuvable dans Dropbox.");
  if (/insufficient_space/.test(detail)) throw new Error("Votre Dropbox est plein.");
  if (res.status === 409 && /conflict/.test(detail)) throw new ConflictError();
  throw new Error(`Dropbox a répondu ${res.status}.`);
}

const rpc = async <T,>(path: string, body: unknown) =>
  (await (
    await call(`${API}/${path}`, { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) })
  ).json()) as T;

/** L'en-tête Dropbox-API-Arg doit rester en ASCII (accents échappés). */
export const headerJson = (value: unknown) =>
  JSON.stringify(value).replace(/[\u007f-\uffff]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, "0")}`);

async function content<T>(path: string, arg: unknown, body: Blob): Promise<T> {
  const res = await call(`${CONTENT}/${path}`, {
    headers: { "Content-Type": "application/octet-stream", "Dropbox-API-Arg": headerJson(arg) },
    body,
  });
  const text = await res.text();
  return (text ? JSON.parse(text) : null) as T;
}

type FileMetadata = { id: string; rev: string };

async function send(path: string, blob: Blob, mode: unknown): Promise<FileMetadata> {
  const commit = { path, mode, autorename: false, mute: true };
  if (blob.size <= 4 * CHUNK) return content<FileMetadata>("files/upload", commit, blob);
  // Vidéos volumineuses : envoi en plusieurs morceaux.
  const { session_id } = await content<{ session_id: string }>("files/upload_session/start", { close: false }, blob.slice(0, CHUNK));
  let offset = CHUNK;
  while (blob.size - offset > CHUNK) {
    await content("files/upload_session/append_v2", { cursor: { session_id, offset }, close: false }, blob.slice(offset, offset + CHUNK));
    offset += CHUNK;
  }
  return content<FileMetadata>("files/upload_session/finish", { cursor: { session_id, offset }, commit }, blob.slice(offset));
}

async function currentAccount(): Promise<CloudAccount> {
  const user = await rpc<{ account_id: string; email: string; name: { display_name: string } }>("users/get_current_account", null);
  return { id: user.account_id, name: user.name.display_name, email: user.email };
}

/** Termine la connexion au retour de dropbox.com (adresse ?code=...&state=...). */
export async function completeDropboxLogin(): Promise<CloudAccount | null> {
  const params = new URLSearchParams(location.search);
  const pending = readStored<{ state: string; verifier: string }>(PENDING_KEY);
  if (!pending || !params.has("state")) return null;
  localStorage.removeItem(PENDING_KEY);
  // Retire le code de l'adresse, quel que soit le résultat.
  history.replaceState(null, "", `${location.pathname}#/reglages`);
  const code = params.get("code");
  if (params.get("state") !== pending.state) throw new Error("Connexion à Dropbox interrompue : recommencez.");
  if (!code) throw new Error("Connexion à Dropbox refusée.");
  const response = await requestToken({
    grant_type: "authorization_code", code, code_verifier: pending.verifier, redirect_uri: redirectUri(),
  });
  store(response, response.refresh_token ?? "");
  return currentAccount();
}

export const dropbox: CloudProvider = {
  id: "dropbox",
  label: "Dropbox",
  hasAccess: () => readStored<Token>(TOKEN_KEY) !== null,

  async connect(): Promise<CloudAccount> {
    const key = dropboxAppKey();
    if (!key) throw new Error("Clé d'application Dropbox manquante : voir Réglages.");
    const pending = { state: randomString(), verifier: randomString() };
    localStorage.setItem(PENDING_KEY, JSON.stringify(pending));
    const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(pending.verifier));
    const params = new URLSearchParams({
      client_id: key,
      response_type: "code",
      redirect_uri: redirectUri(),
      code_challenge: base64Url(new Uint8Array(digest)),
      code_challenge_method: "S256",
      token_access_type: "offline",
      scope: SCOPES,
      state: pending.state,
      locale: "fr_FR",
    });
    location.assign(`https://www.dropbox.com/oauth2/authorize?${params}`);
    return new Promise(() => {}); // la page est remplacée par celle de Dropbox
  },

  async disconnect() {
    await call(`${API}/auth/token/revoke`, {}).catch(() => {});
    localStorage.removeItem(TOKEN_KEY);
  },

  async usage() {
    const u = await rpc<{ used: number; allocation: { allocated?: number } }>("users/get_space_usage", null);
    return { used: u.used, total: u.allocation.allocated ?? null };
  },

  async readIndex() {
    try {
      const res = await call(`${CONTENT}/files/download`, { headers: { "Dropbox-API-Arg": headerJson({ path: `/${INDEX_NAME}` }) } });
      const { rev } = JSON.parse(res.headers.get("Dropbox-API-Result") ?? "{}") as FileMetadata;
      return { text: await res.text(), version: rev };
    } catch (err) {
      if (err instanceof NotFoundError) return null;
      throw err;
    }
  },

  async writeIndex(text, version) {
    await send(`/${INDEX_NAME}`, new Blob([text]), version ? { ".tag": "update", update: version } : { ".tag": "add" });
  },

  // Dropbox crée les dossiers à la volée : la référence d'un dossier est son chemin.
  ensureFolder: async (parent, name) => `${parent ?? ""}/${name}`,

  async renameFolder(folder, name) {
    const target = `${folder.slice(0, folder.lastIndexOf("/"))}/${name}`;
    if (target === folder) return folder;
    try {
      await rpc("files/move_v2", { from_path: folder, to_path: target, autorename: false });
    } catch (err) {
      // Rien à déplacer (dossier encore vide), ou déplacement déjà fait ailleurs.
      if (!(err instanceof NotFoundError) && !(err instanceof ConflictError)) throw err;
    }
    return target;
  },

  async upload({ folder, name, blob }: UploadRequest) {
    return (await send(`${folder}/${name}`, blob, { ".tag": "overwrite" })).id;
  },

  async download(ref) {
    return (await call(`${CONTENT}/files/download`, { headers: { "Dropbox-API-Arg": headerJson({ path: ref }) } })).blob();
  },

  async remove(ref) {
    await rpc("files/delete_v2", { path: ref }).catch((err) => {
      if (!(err instanceof NotFoundError)) throw err;
    });
  },
};
