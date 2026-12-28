import { useSyncExternalStore } from "react";
import { liveQuery } from "dexie";
import { allBlobKeys, BlobUnavailableError, fileRev, getLocalBlob, setBlobDownloader, type BlobKind } from "../blobs";
import { db, nextUpdatedAt, nowIso } from "../db";
import { fileStamp, safeName } from "../format";
import { processPendingAddresses, setChangeListener } from "../media";
import { getSettings } from "../settings";
import type { Media, Project, RemoteFile } from "../types";
import { completeDropboxLogin, dropbox } from "./dropbox";
import { googleDrive, preloadGoogle } from "./google";
import { canonical, emptyIndex, mergeRecord, parseIndex, projectsToRestore, type CloudIndex } from "./merge";
import { AuthError, ConflictError, readStored, type CloudAccount, type CloudId, type CloudProvider } from "./provider";

export const PROVIDERS: Record<CloudId, CloudProvider> = { google: googleDrive, dropbox };

type Connection = { provider: CloudId; account: CloudAccount };
export type SyncState = {
  connection: Connection | null;
  status: "idle" | "syncing" | "reauth" | "offline" | "error";
  progress: { done: number; total: number } | null;
  pending: number;
  /** Une modification locale attend la prochaine synchronisation. */
  unsent: boolean;
  lastSync: string | null;
  error: string | null;
};

const CONNECTION_KEY = "lakymaps:cloud";
const LAST_SYNC_KEY = "lakymaps:derniere-synchro";
const TOMBSTONE_DAYS = 365;

let state: SyncState = {
  connection: readStored<Connection>(CONNECTION_KEY),
  status: "idle",
  progress: null,
  pending: 0,
  unsent: false,
  lastSync: localStorage.getItem(LAST_SYNC_KEY),
  error: null,
};
const listeners = new Set<() => void>();
function setState(patch: Partial<SyncState>) {
  state = { ...state, ...patch };
  listeners.forEach((l) => l());
}
export const getSyncState = () => state;
export function useSyncState(): SyncState {
  return useSyncExternalStore((l) => (listeners.add(l), () => listeners.delete(l)), getSyncState);
}

const provider = () => (state.connection ? PROVIDERS[state.connection.provider] : null);
const accountKey = (c: Connection) => `${c.provider}:${c.account.id}`;

/* ------------------------------------------------------------- Connexion */

function setConnection(connection: Connection) {
  localStorage.setItem(CONNECTION_KEY, JSON.stringify(connection));
  setState({ connection, status: "idle", error: null });
  window.dispatchEvent(new Event("geopicx:cloud-pret"));
  void syncNow({ manual: true });
}

export async function connectCloud(id: CloudId) {
  const account = await PROVIDERS[id].connect();
  if (state.connection && state.connection.provider !== id) await PROVIDERS[state.connection.provider].disconnect();
  setConnection({ provider: id, account });
}

/** Renouvelle l'accès (jeton Google valable une heure). À appeler depuis un clic. */
export async function reconnectCloud() {
  if (!state.connection) return;
  const { provider: id, account } = state.connection;
  const renewed = await PROVIDERS[id].connect(account.email);
  setConnection({ provider: id, account: renewed });
}

export async function disconnectCloud() {
  await provider()?.disconnect();
  localStorage.removeItem(CONNECTION_KEY);
  localStorage.removeItem(LAST_SYNC_KEY);
  setState({ connection: null, status: "idle", error: null, lastSync: null, pending: 0, unsent: false });
}

/* ------------------------------------------------------ Fichiers à envoyer */

const KIND_FOLDERS: Record<string, string | null> = { stamped: null, original: "Originaux", thumb: "Vignettes", cover: "Vignettes" };

function kindsToUpload(record: Project | Media, account: string): BlobKind[] {
  if (record.deleted) return [];
  const kinds: BlobKind[] = "projectId" in record ? ["thumb", "stamped", "original"] : ["cover"];
  const files = record.remote?.account === account ? record.remote.files : {};
  return kinds.filter((kind) => {
    const rev = fileRev(record, kind);
    const folder = "projectId" in record ? record.projectId : record.id;
    return rev && (files[kind]?.rev !== rev || files[kind]?.folder !== folder);
  });
}

/** Éléments dont au moins un fichier de cet appareil manque dans le cloud. */
export async function countPending(account: string): Promise<number> {
  const [media, projects] = await Promise.all([db.media.toArray(), db.projects.toArray()]);
  return [...media, ...projects].filter((r) => kindsToUpload(r, account).length > 0).length;
}

/** Deux projets de même nom doivent avoir deux dossiers distincts. */
export function folderNameFor(project: Project, all: Project[]): string {
  const name = safeName(project.name);
  const twin = all.some(
    (p) => p.id !== project.id && !p.deleted && safeName(p.name).toLowerCase() === name.toLowerCase() &&
      `${p.createdAt}${p.id}` < `${project.createdAt}${project.id}`,
  );
  return twin ? `${name} (${project.id.slice(0, 4)})` : name;
}

const uploadName = (m: Media, kind: BlobKind) =>
  `${fileStamp(m.capturedAt)}_${m.id.slice(0, 6)}.${kind === "original" ? m.ext : "jpg"}`;

/** Enregistre une référence cloud sans toucher à la date de modification. */
async function recordRemote(table: "projects" | "media", id: string, account: string, kind: string, file: RemoteFile) {
  await db.table(table).where("id").equals(id).modify((r: Project | Media) => {
    const files = r.remote?.account === account ? r.remote.files : {};
    r.remote = { account, files: { ...files, [kind]: file } };
  });
}

async function projectFolder(p: CloudProvider, account: string, projectId: string): Promise<string> {
  const all = await db.projects.toArray();
  const project = all.find((x) => x.id === projectId);
  if (!project) throw new Error("Projet introuvable.");
  const name = folderNameFor(project, all);
  const known = project.remote?.account === account ? project.remote.files.folder : undefined;
  if (known?.rev === name) return known.ref;
  const ref = known ? await p.renameFolder(known.ref, name) : await p.ensureFolder(null, name);
  await recordRemote("projects", projectId, account, "folder", { rev: name, ref, folder: projectId });
  return ref;
}

async function uploadRecord(p: CloudProvider, account: string, record: Project | Media) {
  const isMedia = "projectId" in record;
  const projectId = isMedia ? record.projectId : record.id;
  for (const kind of kindsToUpload(record, account)) {
    const blob = await getLocalBlob(record, kind);
    if (!blob) continue; // l'appareil qui possède ce fichier l'enverra
    const base = await projectFolder(p, account, projectId);
    const sub = KIND_FOLDERS[kind];
    const folder = sub ? await p.ensureFolder(base, sub) : base;
    const previous = record.remote?.account === account ? record.remote.files[kind] : undefined;
    const sameFolder = previous?.folder === projectId;
    const rev = fileRev(record, kind) as string;
    const ref = await p.upload({
      folder,
      name: isMedia ? uploadName(record, kind) : "couverture.jpg",
      blob,
      mime: blob.type || "application/octet-stream",
      replaces: sameFolder ? previous.ref : null,
    });
    await recordRemote(isMedia ? "media" : "projects", record.id, account, kind, { rev, ref, folder: projectId });
    if (previous && !sameFolder && previous.ref !== ref) await p.remove(previous.ref);
  }
}

async function removeDeletedFiles(p: CloudProvider, account: string) {
  const deleted = await db.media.filter((m) => Boolean(m.deleted) && m.remote?.account === account).toArray();
  for (const media of deleted) {
    for (const file of Object.values(media.remote!.files)) if (file) await p.remove(file.ref);
    await db.media.update(media.id, { remote: null, purged: true });
  }
  const projects = await db.projects.filter((x) => Boolean(x.deleted) && x.remote?.account === account).toArray();
  for (const project of projects) {
    const { folder, cover } = project.remote!.files;
    if (cover) await p.remove(cover.ref);
    // Un média déplacé ailleurs peut encore avoir son fichier dans ce dossier :
    // on attend alors qu'il ait été renvoyé dans son nouveau projet.
    const stillUsed = await db.media
      .filter((m) => !m.deleted && Object.values(m.remote?.files ?? {}).some((f) => f?.folder === project.id))
      .count();
    if (stillUsed > 0) continue;
    if (folder) await p.remove(folder.ref);
    await db.projects.update(project.id, { remote: null, purged: true });
  }
}

/* ----------------------------------------------------------------- Index */

/** Intègre un index (cloud ou sauvegarde) dans la base locale. Tout se passe
 * dans une transaction, pour ne perdre aucune modification faite pendant les
 * échanges réseau. */
export async function mergeIntoLocal(index: CloudIndex, account: string | null): Promise<CloudIndex> {
  return db.transaction("rw", db.projects, db.media, db.blobs, async () => {
    const limit = new Date(Date.now() - TOMBSTONE_DAYS * 86400_000).toISOString();
    const mergeTable = async <T extends Project | Media>(name: "projects" | "media", remoteList: T[]): Promise<T[]> => {
      const table = db.table<T, string>(name);
      const result = new Map((await table.toArray()).map((r) => [r.id, r]));
      const changed: T[] = [];
      for (const remote of remoteList) {
        const local = result.get(remote.id);
        const merged = local ? mergeRecord(local, remote, account) : remote;
        if (!local || canonical(merged) !== canonical(local)) changed.push(merged);
        if (merged.deleted && local && !local.deleted) await db.blobs.bulkDelete(allBlobKeys(merged.id));
        result.set(merged.id, merged);
      }
      await table.bulkPut(changed);
      const expired = [...result.values()].filter((r) => r.deleted && r.updatedAt < limit).map((r) => r.id);
      await table.bulkDelete(expired);
      expired.forEach((id) => result.delete(id));
      return [...result.values()];
    };
    const projects = await mergeTable<Project>("projects", index.projects);
    const media = await mergeTable<Media>("media", index.media);
    for (const id of projectsToRestore(projects, media)) {
      const existing = projects.find((p) => p.id === id);
      const now = nowIso();
      const restored: Project = existing
        ? { ...existing, deleted: false, purged: undefined, remote: null, updatedAt: nextUpdatedAt(existing.updatedAt) }
        : { id, name: "Projet récupéré", address: null, description: null, folderUrl: null, coverRev: null, createdAt: now, updatedAt: now };
      await db.projects.put(restored);
      if (existing) projects.splice(projects.indexOf(existing), 1, restored);
      else projects.push(restored);
    }
    return { ...emptyIndex(), projects, media };
  });
}

const sortById = <T extends { id: string }>(list: T[]) => [...list].sort((a, b) => (a.id < b.id ? -1 : 1));
const indexText = (index: CloudIndex) =>
  canonical({ ...index, projects: sortById(index.projects), media: sortById(index.media) });

/** Lit l'index du cloud, le fusionne avec l'appareil et réécrit le résultat. */
async function exchangeIndex(p: CloudProvider, account: string) {
  for (let attempt = 0; ; attempt++) {
    const remote = await p.readIndex();
    const remoteIndex = remote ? parseIndex(remote.text) : emptyIndex();
    const merged = await mergeIntoLocal(remoteIndex, account);
    const text = indexText(merged);
    if (remote && text === indexText(remoteIndex)) return;
    try {
      await p.writeIndex(text, remote?.version ?? null);
      return;
    } catch (err) {
      if (!(err instanceof ConflictError) || attempt >= 4) throw err;
    }
  }
}

/* ------------------------------------------------------- Synchronisation */

let running: Promise<void> | null = null;
let rerun = false;

function onMobileData(): boolean {
  const connection = (navigator as Navigator & { connection?: { type?: string } }).connection;
  return connection?.type === "cellular";
}

export function syncNow(options: { manual?: boolean } = {}): Promise<void> {
  if (running) {
    rerun = true;
    return running;
  }
  running = runSync(options.manual ?? false).finally(() => {
    running = null;
    if (rerun) {
      rerun = false;
      requestSync();
    }
  });
  return running;
}

async function runSync(manual: boolean) {
  const connection = state.connection;
  const p = provider();
  if (!navigator.onLine) {
    if (connection) setState({ status: "offline" });
    return;
  }
  const addresses = processPendingAddresses();
  if (!connection || !p) return;
  if (!manual && getSettings().wifiOnly && onMobileData()) return;
  if (!p.hasAccess()) {
    setState({ status: "reauth" });
    return;
  }
  const account = accountKey(connection);

  // Un seul onglet synchronise à la fois.
  await navigator.locks.request("geopicx-synchro", { ifAvailable: true }, async (lock) => {
    if (!lock) return;
    setState({ status: "syncing", error: null, progress: null, unsent: false });
    try {
      // Laisse une chance aux adresses d'arriver, pour n'envoyer chaque photo
      // qu'une fois. Un service d'adresses lent ne doit pas bloquer l'envoi.
      await Promise.race([addresses, new Promise((r) => setTimeout(r, 3000))]);
      await exchangeIndex(p, account);
      const records = [...(await db.projects.toArray()), ...(await db.media.toArray())].filter(
        (r) => kindsToUpload(r, account).length > 0,
      );
      let done = 0;
      let lastExchange = Date.now();
      for (const { id, ...rest } of records) {
        setState({ progress: { done, total: records.length } });
        // Relu juste avant l'envoi : l'élément a pu changer entre-temps.
        const fresh = "projectId" in rest ? await db.media.get(id) : await db.projects.get(id);
        if (fresh) await uploadRecord(p, account, fresh);
        done += 1;
        // Publie l'avancement régulièrement, pour les longues synchronisations.
        if (Date.now() - lastExchange > 60_000) {
          await exchangeIndex(p, account);
          lastExchange = Date.now();
        }
      }
      await removeDeletedFiles(p, account);
      await exchangeIndex(p, account);
      const lastSync = nowIso();
      localStorage.setItem(LAST_SYNC_KEY, lastSync);
      setState({ status: "idle", lastSync, progress: null });
      window.dispatchEvent(new Event("geopicx:cloud-pret"));
    } catch (err) {
      console.warn("Synchronisation interrompue :", err);
      if (err instanceof AuthError) setState({ status: "reauth", progress: null });
      else if (!navigator.onLine || err instanceof TypeError) setState({ status: "offline", progress: null });
      else setState({ status: "error", error: (err as Error).message, progress: null });
    }
  });
}

let timer: ReturnType<typeof setTimeout> | undefined;
/** Demande une synchronisation un peu plus tard (regroupe les modifications). */
export function requestSync(delay = 2500) {
  clearTimeout(timer);
  timer = setTimeout(() => void syncNow(), delay);
}

/* ------------------------------------------------------------- Démarrage */

export async function startSync(): Promise<{ connected?: string; error?: string }> {
  setChangeListener(() => {
    if (state.connection && !state.unsent) setState({ unsent: true });
    requestSync();
  });
  setBlobDownloader(async (owner, kind) => {
    const p = provider();
    const file = owner.remote?.files[kind];
    if (!p || !state.connection || !file || owner.remote?.account !== accountKey(state.connection)) {
      throw new BlobUnavailableError("Ce fichier n'est pas encore disponible : il se trouve sur un autre appareil qui n'a pas terminé sa synchronisation.");
    }
    if (!navigator.onLine) throw new BlobUnavailableError();
    if (!p.hasAccess()) {
      setState({ status: "reauth" });
      throw new BlobUnavailableError();
    }
    return p.download(file.ref);
  });

  liveQuery(() => (state.connection ? countPending(accountKey(state.connection)) : Promise.resolve(0))).subscribe({
    next: (pending) => pending !== state.pending && setState({ pending }),
    error: (err) => console.warn(err),
  });

  window.addEventListener("online", () => requestSync(1000));
  window.addEventListener("offline", () => state.connection && setState({ status: "offline" }));
  document.addEventListener("visibilitychange", () => document.visibilityState === "visible" && requestSync(1000));
  setInterval(() => document.visibilityState === "visible" && void syncNow(), 5 * 60_000);

  try {
    const account = await completeDropboxLogin();
    if (account) {
      setConnection({ provider: "dropbox", account });
      return { connected: "Dropbox" };
    }
  } catch (err) {
    return { error: (err as Error).message };
  }
  if (state.connection?.provider === "google") void preloadGoogle().catch(() => {});
  requestSync(500);
  return {};
}

/* --------------------------------------------------------------- Espace */

/** Supprime de l'appareil les fichiers volumineux déjà présents dans le cloud
 * (les vignettes sont gardées). Ils seront retéléchargés à la demande. */
export async function freeLocalSpace(): Promise<number> {
  if (!state.connection) return 0;
  const account = accountKey(state.connection);
  let freed = 0;
  for (const media of await db.media.toArray()) {
    if (media.deleted || media.remote?.account !== account) continue;
    for (const kind of ["original", "stamped"] as const) {
      const rev = fileRev(media, kind);
      if (!rev || media.remote.files[kind]?.rev !== rev) continue;
      const blob = await getLocalBlob(media, kind);
      if (!blob) continue;
      await db.blobs.delete(`${media.id}:${kind}`);
      freed += blob.size;
    }
  }
  return freed;
}
