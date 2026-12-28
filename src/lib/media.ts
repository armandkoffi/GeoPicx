import { allBlobKeys, getBlob, getLocalBlob, putBlob } from "./blobs";
import { db, newId, nextUpdatedAt, nowIso } from "./db";
import { embedExif } from "./exif";
import { reverseGeocode, type GeocodeResult } from "./geocode";
import { makeCover, normalizeImage, renderStamped } from "./image";
import { getSettings } from "./settings";
import type { CropData, Media, Project } from "./types";
import { readVideoPreview } from "./video";

type Listener = () => void;
let onChange: Listener = () => {};
/** Prévient la synchronisation qu'une donnée locale a changé. */
export const setChangeListener = (fn: Listener) => (onChange = fn);

// Les traitements d'image passent un par un : évite les conflits sur une même
// photo et les pics de mémoire sur mobile.
let queue: Promise<unknown> = Promise.resolve();
function enqueue<T>(task: () => Promise<T>): Promise<T> {
  const run = queue.then(task, task);
  queue = run.catch(() => {});
  return run;
}

/* ---------------------------------------------------------------- Projets */

export async function createProject(data: Partial<Pick<Project, "name" | "address" | "description" | "folderUrl">>) {
  const now = nowIso();
  const project: Project = {
    id: newId(),
    name: data.name?.trim() || "Nouveau projet",
    address: data.address?.trim() || null,
    description: data.description?.trim() || null,
    folderUrl: data.folderUrl?.trim() || null,
    coverRev: null,
    createdAt: now,
    updatedAt: now,
  };
  await db.projects.add(project);
  void navigator.storage?.persist?.();
  onChange();
  return project;
}

async function patchProject(id: string, patch: Partial<Project>) {
  await db.projects
    .where("id")
    .equals(id)
    .modify((p) => {
      Object.assign(p, patch, { updatedAt: nextUpdatedAt(p.updatedAt) });
    });
  onChange();
}

/** Renvoie le nombre de photos dont le bandeau n'a pas pu être refait. */
export async function updateProject(
  id: string,
  patch: Partial<Pick<Project, "name" | "address" | "description" | "folderUrl">>,
): Promise<number> {
  const before = await db.projects.get(id);
  await patchProject(id, patch);
  if (!before || !patch.name || patch.name === before.name) return 0;
  // Le nom du projet figure sur chaque photo : les bandeaux sont refaits.
  const media = await projectMedia(id);
  return updateMedia(media.filter((m) => m.type === "photo").map((m) => m.id), {}, { forceRender: true });
}

export async function setProjectCover(id: string, image: Blob | null) {
  if (!image) {
    await patchProject(id, { coverRev: null });
    return;
  }
  const rev = newId();
  await putBlob(id, "cover", rev, await makeCover(image));
  await patchProject(id, { coverRev: rev });
}

export async function projectMedia(projectId: string): Promise<Media[]> {
  const list = await db.media.where("projectId").equals(projectId).toArray();
  return list.filter((m) => !m.deleted).sort((a, b) => b.capturedAt.localeCompare(a.capturedAt));
}

export async function deleteProject(id: string) {
  await deleteMedia((await projectMedia(id)).map((m) => m.id));
  await db.blobs.bulkDelete(allBlobKeys(id));
  await patchProject(id, { deleted: true, coverRev: null });
}

/* ----------------------------------------------------------------- Médias */

async function render(media: Media, project: Project | undefined, original: Blob) {
  const { stamped, thumb } = await renderStamped(
    original,
    {
      title: project?.name ?? "",
      address: media.address,
      latitude: media.latitude,
      longitude: media.longitude,
      accuracy: media.accuracy,
      direction: media.direction,
      capturedAt: media.capturedAt,
      note: media.note,
    },
    media.crop,
  );
  return { stamped: await embedExif(stamped, media), thumb };
}

export type NewMedia = {
  projectId: string;
  file: Blob;
  type: "photo" | "video";
  capturedAt: Date;
  latitude?: number | null;
  longitude?: number | null;
  accuracy?: number | null;
  direction?: number | null;
  duration?: number | null;
  note?: string | null;
  groupId?: string | null;
};

function videoExtension(mime: string): string {
  if (mime.includes("webm")) return "webm";
  if (mime.includes("quicktime")) return "mov";
  return "mp4";
}

/** Enregistre une photo ou une vidéo sur l'appareil. Aucune connexion n'est
 * nécessaire : l'adresse et l'envoi vers le cloud suivent dès que possible. */
export function createMedia(input: NewMedia): Promise<Media> {
  return enqueue(async () => {
    if (input.file.size === 0) throw new Error("Ce fichier est vide.");
    const now = nowIso();
    const isVideo = input.type === "video";
    const hasPosition = input.latitude != null && input.longitude != null;
    const media: Media = {
      id: newId(),
      projectId: input.projectId,
      type: input.type,
      ext: isVideo ? videoExtension(input.file.type) : "jpg",
      mime: isVideo ? input.file.type.split(";")[0] || "video/mp4" : "image/jpeg",
      capturedAt: input.capturedAt.toISOString(),
      latitude: hasPosition ? (input.latitude as number) : null,
      longitude: hasPosition ? (input.longitude as number) : null,
      accuracy: hasPosition ? (input.accuracy ?? null) : null,
      address: null,
      country: null,
      addressPending: hasPosition,
      note: input.note?.trim() || null,
      direction: input.direction ?? null,
      crop: null,
      groupId: input.groupId ?? null,
      duration: input.duration ?? null,
      revs: {},
      createdAt: now,
      updatedAt: now,
    };
    const files: { kind: "original" | "stamped" | "thumb"; blob: Blob }[] = [];

    if (isVideo) {
      const { poster, duration } = await readVideoPreview(input.file);
      media.duration = media.duration ?? duration;
      files.push({ kind: "original", blob: new Blob([input.file], { type: media.mime }) });
      if (poster) files.push({ kind: "thumb", blob: poster });
    } else {
      const original = await embedExif(await normalizeImage(input.file, getSettings().quality), media);
      const project = await db.projects.get(input.projectId);
      const { stamped, thumb } = await render(media, project, original);
      files.push({ kind: "original", blob: original }, { kind: "stamped", blob: stamped }, { kind: "thumb", blob: thumb });
    }

    await saveWithFiles(media, files);
    void processPendingAddresses();
    return media;
  });
}

async function saveWithFiles(media: Media, files: { kind: "original" | "stamped" | "thumb"; blob: Blob }[]) {
  for (const { kind } of files) media.revs = { ...media.revs, [kind]: newId() };
  try {
    await db.transaction("rw", db.media, db.blobs, async () => {
      // La préparation des images prend du temps : la synchronisation a pu, entre
      // la lecture et l'écriture, envoyer des fichiers ou supprimer l'élément.
      const latest = await db.media.get(media.id);
      if (latest?.deleted) return;
      for (const { kind, blob } of files) await putBlob(media.id, kind, media.revs[kind] as string, blob);
      await db.media.put(latest ? { ...media, remote: latest.remote } : media);
    });
  } catch (err) {
    if ((err as Error).name === "QuotaExceededError" || String(err).includes("Quota")) {
      throw new Error("Mémoire de l'appareil pleine : synchronisez puis libérez de l'espace dans les Réglages.");
    }
    throw err;
  }
  onChange();
}

export type MediaPatch = Partial<
  Pick<
    Media,
    "note" | "address" | "country" | "latitude" | "longitude" | "accuracy" | "direction" | "capturedAt" | "crop" | "groupId" | "projectId" | "addressPending"
  >
>;

const STAMP_FIELDS: (keyof MediaPatch)[] = [
  "note", "address", "latitude", "longitude", "accuracy", "direction", "capturedAt", "crop", "projectId",
];

/** Modifie un ou plusieurs médias et refait leurs bandeaux si nécessaire.
 * Renvoie le nombre de médias qui n'ont pas pu être modifiés. */
export async function updateMedia(ids: string[], patch: MediaPatch, options: { forceRender?: boolean } = {}): Promise<number> {
  let failures = 0;
  for (const id of ids) {
    try {
      await enqueue(() => updateOne(id, patch, options.forceRender ?? false));
    } catch (err) {
      console.warn("Modification impossible", id, err);
      failures += 1;
      if (ids.length === 1) throw err;
    }
  }
  if (patch.addressPending) void processPendingAddresses();
  return failures;
}

async function updateOne(id: string, patch: MediaPatch, forceRender: boolean) {
  const current = await db.media.get(id);
  if (!current || current.deleted) return;
  const changed = (Object.keys(patch) as (keyof MediaPatch)[]).filter(
    (k) => JSON.stringify(patch[k]) !== JSON.stringify(current[k]),
  );
  if (changed.length === 0 && !forceRender) return;
  const next: Media = { ...current, ...patch, updatedAt: nextUpdatedAt(current.updatedAt) };

  if (changed.includes("projectId")) {
    // Le fichier devra être renvoyé dans le dossier du nouveau projet : il faut
    // l'avoir sur l'appareil avant de changer de projet.
    await getBlob(current, "original");
    await getBlob(current, "thumb").catch(() => {});
  }
  const files: { kind: "original" | "stamped" | "thumb"; blob: Blob }[] = [];
  if (next.type === "photo" && (forceRender || changed.some((k) => STAMP_FIELDS.includes(k)))) {
    const original = await getBlob(current, "original");
    const { stamped, thumb } = await render(next, await db.projects.get(next.projectId), original);
    files.push({ kind: "stamped", blob: stamped });
    if (changed.includes("crop") || !next.revs.thumb) files.push({ kind: "thumb", blob: thumb });
  }
  await saveWithFiles(next, files);
}

export function replaceMediaFile(id: string, file: Blob): Promise<void> {
  return enqueue(async () => {
    const current = await db.media.get(id);
    if (!current) return;
    if (!file.type.startsWith(current.type === "video" ? "video/" : "image/")) {
      throw new Error(current.type === "video" ? "Choisissez une vidéo." : "Choisissez une image.");
    }
    const next: Media = { ...current, crop: null, updatedAt: nextUpdatedAt(current.updatedAt) };
    if (current.type === "video") {
      const { poster, duration } = await readVideoPreview(file);
      Object.assign(next, { ext: videoExtension(file.type), mime: file.type.split(";")[0], duration });
      await saveWithFiles(next, [
        { kind: "original", blob: new Blob([file], { type: next.mime }) },
        ...(poster ? [{ kind: "thumb" as const, blob: poster }] : []),
      ]);
      return;
    }
    const original = await embedExif(await normalizeImage(file, getSettings().quality), next);
    const { stamped, thumb } = await render(next, await db.projects.get(next.projectId), original);
    await saveWithFiles(next, [
      { kind: "original", blob: original },
      { kind: "stamped", blob: stamped },
      { kind: "thumb", blob: thumb },
    ]);
  });
}

/** Duplique des médias dans un autre projet (copies indépendantes). */
export async function copyMedia(ids: string[], targetProjectId: string): Promise<number> {
  let failures = 0;
  const project = await db.projects.get(targetProjectId);
  for (const id of ids) {
    try {
      await enqueue(async () => {
        const source = await db.media.get(id);
        if (!source || source.deleted) return;
        const now = nowIso();
        // Pas de lot commun : la copie ne doit pas être regroupée avec l'original.
        const copy: Media = {
          ...source, id: newId(), projectId: targetProjectId, groupId: null, remote: null, revs: {}, createdAt: now, updatedAt: now,
        };
        const original = await getBlob(source, "original");
        if (source.type === "video") {
          const thumb = await getBlob(source, "thumb").catch(() => null);
          await saveWithFiles(copy, [{ kind: "original", blob: original }, ...(thumb ? [{ kind: "thumb" as const, blob: thumb }] : [])]);
        } else {
          const { stamped, thumb } = await render(copy, project, original);
          await saveWithFiles(copy, [
            { kind: "original", blob: original }, { kind: "stamped", blob: stamped }, { kind: "thumb", blob: thumb },
          ]);
        }
      });
    } catch (err) {
      console.warn("Copie impossible", id, err);
      failures += 1;
    }
  }
  return failures;
}

export async function deleteMedia(ids: string[]) {
  if (ids.length === 0) return;
  await enqueue(async () => {
    await db.transaction("rw", db.media, db.blobs, async () => {
      await db.media
        .where("id")
        .anyOf(ids)
        .modify((m) => {
          Object.assign(m, {
            deleted: true, note: null, address: null, country: null, latitude: null, longitude: null, addressPending: false, crop: null,
            updatedAt: nextUpdatedAt(m.updatedAt),
          });
        });
      await db.blobs.bulkDelete(ids.flatMap(allBlobKeys));
    });
  });
  onChange();
}

export const applyCrop = (id: string, crop: CropData | null) => updateMedia([id], { crop });

/* --------------------------------------------------- Adresses en attente */

let addressRun: Promise<void> | null = null;

/** Recherche les adresses des photos prises hors ligne. S'arrête à la
 * première erreur réseau ; relancé au retour de la connexion. */
export function processPendingAddresses(): Promise<void> {
  addressRun ??= (async () => {
    const cache = new Map<string, GeocodeResult | null>();
    const skipped = new Set<string>();
    while (navigator.onLine) {
      const next = await db.media.filter((m) => m.addressPending && !m.deleted && !skipped.has(m.id)).first();
      if (!next) return;
      if (next.latitude === null || next.longitude === null) {
        await updateMedia([next.id], { addressPending: false });
        continue;
      }
      // Seul l'appareil qui possède l'original peut refaire le bandeau.
      if (next.type === "photo" && !(await getLocalBlob(next, "original"))) {
        skipped.add(next.id);
        continue;
      }
      // ~10 m : les photos d'une même rafale partagent une seule recherche.
      const key = `${next.latitude.toFixed(4)},${next.longitude.toFixed(4)}`;
      if (!cache.has(key)) {
        cache.set(key, await reverseGeocode({ latitude: next.latitude, longitude: next.longitude }));
        await new Promise((r) => setTimeout(r, 300));
      }
      const result = cache.get(key);
      const latest = await db.media.get(next.id);
      // L'utilisateur a pu saisir une adresse ou déplacer le point entre-temps.
      if (!latest?.addressPending || latest.latitude !== next.latitude || latest.longitude !== next.longitude) continue;
      await updateMedia([next.id], {
        addressPending: false,
        ...(result ? { address: result.address, country: result.country } : {}),
      }).catch(() => skipped.add(next.id));
    }
  })()
    .catch((err) => console.warn("Recherche d'adresse reportée :", err))
    .finally(() => (addressRun = null));
  return addressRun;
}
