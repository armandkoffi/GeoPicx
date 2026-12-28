import type { Media, Project, RemoteFile, RemoteFiles } from "../types";

export type CloudIndex = { app: "geopicx"; version: 1; projects: Project[]; media: Media[] };
export const INDEX_VERSION = 1;

type AnyRecord = Project | Media;

/** JSON à clés triées : deux enregistrements identiques donnent le même texte. */
export function canonical(value: unknown): string {
  return JSON.stringify(value, (_key, v) =>
    v && typeof v === "object" && !Array.isArray(v)
      ? Object.fromEntries(Object.entries(v).filter(([, x]) => x !== undefined).sort(([a], [b]) => (a < b ? -1 : 1)))
      : v,
  );
}

/** Version attendue d'un fichier distant, pour choisir la bonne référence. */
export function expectedRev(record: AnyRecord, kind: string): string | null {
  if (kind === "cover") return (record as Project).coverRev ?? null;
  return (record as Media).revs?.[kind as "thumb"] ?? null;
}

function mergeRemote(winner: AnyRecord, loser: AnyRecord, account: string): RemoteFiles | null {
  const a = winner.remote?.account === account ? winner.remote.files : {};
  const b = loser.remote?.account === account ? loser.remote.files : {};
  const files: Record<string, RemoteFile> = {};
  for (const kind of new Set([...Object.keys(a), ...Object.keys(b)])) {
    const expected = expectedRev(winner, kind);
    const candidates = [a[kind], b[kind]].filter((f): f is RemoteFile => Boolean(f));
    files[kind] = candidates.find((f) => f.rev === expected) ?? candidates[0];
  }
  return Object.keys(files).length > 0 ? { account, files } : null;
}

/** Fusionne deux versions d'un même élément : la modification la plus récente
 * l'emporte, et on conserve la référence du fichier cloud correspondant.
 * Sans compte (restauration d'une sauvegarde), les références locales restent. */
export function mergeRecord<T extends AnyRecord>(local: T, remote: T, account: string | null): T {
  const remoteWins =
    remote.updatedAt > local.updatedAt ||
    // À égalité, choix identique sur tous les appareils.
    (remote.updatedAt === local.updatedAt && canonical({ ...remote, remote: null }) > canonical({ ...local, remote: null }));
  const [winner, loser] = remoteWins ? [remote, local] : [local, remote];
  if (account !== null && (winner.purged || loser.purged)) {
    // Fichiers déjà effacés du cloud : plus rien à supprimer. Et si l'élément a
    // été modifié après sa suppression, ses fichiers sont à renvoyer.
    return { ...winner, remote: null, purged: winner.deleted ? true : undefined } as T;
  }
  return {
    ...winner,
    remote: account === null ? (local.remote ?? remote.remote ?? null) : mergeRemote(winner, loser, account),
  } as T;
}

export function emptyIndex(): CloudIndex {
  return { app: "geopicx", version: INDEX_VERSION, projects: [], media: [] };
}

export function parseIndex(text: string): CloudIndex {
  let data: Omit<CloudIndex, "app"> & { app: string };
  try {
    data = JSON.parse(text) as typeof data;
  } catch {
    throw new Error("L'index GeoPicx est illisible.");
  }
  // « lakymaps » : fichiers créés avant que l'application s'appelle GeoPicx.
  if (!["geopicx", "lakymaps"].includes(data?.app) || !Array.isArray(data.projects) || !Array.isArray(data.media)) {
    throw new Error("Ce fichier n'est pas un index GeoPicx valide.");
  }
  if (data.version > INDEX_VERSION) {
    throw new Error("Ces données viennent d'une version plus récente de GeoPicx : rechargez la page.");
  }
  const valid = (r: AnyRecord) => typeof r?.id === "string" && typeof r.updatedAt === "string";
  return { ...data, app: "geopicx", projects: data.projects.filter(valid), media: data.media.filter(valid) };
}

/** Projets à rétablir : supprimés sur un appareil alors qu'un autre y avait
 * ajouté des photos entre-temps. Aucune photo ne doit devenir invisible. */
export function projectsToRestore(projects: Project[], media: Media[]): string[] {
  const alive = new Set(projects.filter((p) => !p.deleted).map((p) => p.id));
  return [...new Set(media.filter((m) => !m.deleted && !alive.has(m.projectId)).map((m) => m.projectId))];
}
