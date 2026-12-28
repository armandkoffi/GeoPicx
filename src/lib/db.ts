import Dexie, { type EntityTable } from "dexie";
import type { Media, Project, StoredBlob } from "./types";

type MetaEntry = { key: string; value: unknown };

/** Base locale du navigateur (IndexedDB) : source de vérité de l'application.
 * Tout y est enregistré immédiatement, avec ou sans réseau ; le cloud n'est
 * qu'une copie synchronisée.
 * « lakymaps » est l'ancien nom de l'application : le changer, ici ou dans les
 * clés de localStorage, ferait disparaître les données déjà enregistrées. */
export const db = new Dexie("lakymaps") as Dexie & {
  projects: EntityTable<Project, "id">;
  media: EntityTable<Media, "id">;
  blobs: EntityTable<StoredBlob, "key">;
  meta: EntityTable<MetaEntry, "key">;
};

db.version(1).stores({
  projects: "id",
  media: "id, projectId, groupId",
  blobs: "key",
  meta: "key",
});

export function newId(): string {
  return crypto.randomUUID().replace(/-/g, "").slice(0, 20);
}

export function nowIso(): string {
  return new Date().toISOString();
}

/** Horodatage strictement postérieur au précédent, même si l'horloge de
 * l'appareil est en retard : garantit que la modification locale l'emporte. */
export function nextUpdatedAt(previous?: string): string {
  const now = Date.now();
  const prev = previous ? Date.parse(previous) : 0;
  return new Date(Math.max(now, prev + 1)).toISOString();
}

export async function getMeta<T>(key: string): Promise<T | undefined> {
  return (await db.meta.get(key))?.value as T | undefined;
}

export async function setMeta(key: string, value: unknown) {
  await db.meta.put({ key, value });
}
