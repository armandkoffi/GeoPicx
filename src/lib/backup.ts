import { Unzip, UnzipInflate, UnzipPassThrough, Zip, ZipPassThrough, strToU8 } from "fflate";
import { getBlob, putBlob, type BlobKind } from "./blobs";
import { canonical, emptyIndex, parseIndex } from "./cloud/merge";
import { mergeIntoLocal, requestSync } from "./cloud/sync";
import { db, nextUpdatedAt } from "./db";
import { INDEX_NAME, OLD_INDEX_NAME } from "./cloud/provider";
import { updateMedia } from "./media";
import type { Media, Project } from "./types";

type Progress = (done: number, total: number) => void;

/** Sauvegarde complète dans un fichier ZIP : index + originaux, photos avec
 * bandeau, vignettes et couvertures. */
export async function exportBackup(onProgress: Progress): Promise<{ blob: Blob; missing: number }> {
  const projects = await db.projects.filter((p) => !p.deleted).toArray();
  const media = await db.media.filter((m) => !m.deleted).toArray();
  const parts: BlobPart[] = [];
  let failure: Error | null = null;
  const zip = new Zip((err, chunk) => {
    if (err) failure = err;
    else parts.push(chunk as Uint8Array<ArrayBuffer>);
  });
  const add = (name: string, bytes: Uint8Array) => {
    // Pas de compression : les JPEG et vidéos sont déjà compressés.
    const entry = new ZipPassThrough(name);
    zip.add(entry);
    entry.push(bytes, true);
  };
  const index = { ...emptyIndex(), projects, media };
  add(INDEX_NAME, strToU8(canonical(index)));

  const owners = [...projects, ...media];
  let missing = 0;
  for (const [i, owner] of owners.entries()) {
    const kinds: BlobKind[] = "projectId" in owner ? (Object.keys(owner.revs) as BlobKind[]) : owner.coverRev ? ["cover"] : [];
    for (const kind of kinds) {
      try {
        add(`fichiers/${owner.id}/${kind}`, new Uint8Array(await (await getBlob(owner, kind)).arrayBuffer()));
      } catch {
        missing += 1;
      }
    }
    onProgress(i + 1, owners.length);
  }
  zip.end();
  if (failure) throw failure;
  return { blob: new Blob(parts, { type: "application/zip" }), missing };
}

/** Restaure une sauvegarde en la fusionnant avec les données présentes : rien
 * n'est effacé, la version la plus récente de chaque élément est gardée, et ce
 * qui avait été supprimé depuis la sauvegarde revient. */
export async function importBackup(file: File, onProgress: Progress): Promise<{ projects: number; media: number }> {
  let index = emptyIndex();
  let hasIndex = false;
  const writes: Promise<void>[] = [];
  const toRender: Media[] = [];
  let failure: Error | null = null;

  const removed = new Map(
    [...(await db.projects.toArray()), ...(await db.media.toArray())].filter((r) => r.deleted).map((r) => [r.id, r.updatedAt]),
  );
  // Plus récent que la suppression, sinon celle-ci l'emporterait à la fusion.
  const revive = <T extends Project | Media>(record: T): T => {
    const deletedAt = removed.get(record.id);
    return deletedAt ? { ...record, remote: null, updatedAt: nextUpdatedAt(deletedAt) } : record;
  };

  const store = async (name: string, bytes: Uint8Array<ArrayBuffer>) => {
    const match = /^fichiers\/([\w-]+)\/(original|stamped|thumb|cover)$/.exec(name);
    if (!match) return;
    const [, id, kind] = match as unknown as [string, string, BlobKind];
    const media = index.media.find((m) => m.id === id);
    const project = index.projects.find((p) => p.id === id);
    const rev = kind === "cover" ? project?.coverRev : media?.revs[kind];
    if (!rev) return;
    // Ne remplace pas un fichier plus récent déjà présent sur l'appareil.
    const existing = kind === "cover" ? await db.projects.get(id) : await db.media.get(id);
    const reference = kind === "cover" ? project : media;
    if (existing && reference && existing.updatedAt > reference.updatedAt) return;
    await putBlob(id, kind, rev, new Blob([bytes], { type: kind === "original" && media ? media.mime : "image/jpeg" }));
  };

  const unzip = new Unzip((entry) => {
    const chunks: Uint8Array<ArrayBuffer>[] = [];
    entry.ondata = (err, chunk, final) => {
      if (err) {
        failure = err;
        return;
      }
      chunks.push(chunk as Uint8Array<ArrayBuffer>);
      if (!final) return;
      if (entry.name === INDEX_NAME || entry.name === OLD_INDEX_NAME) {
        try {
          const saved = parseIndex(new TextDecoder().decode(concat(chunks)));
          index = { ...saved, projects: saved.projects.map(revive), media: saved.media.map(revive) };
          hasIndex = true;
        } catch (e) {
          failure = e as Error;
        }
      } else if (hasIndex) writes.push(store(entry.name, concat(chunks)));
    };
    entry.start();
  });
  unzip.register(UnzipPassThrough);
  unzip.register(UnzipInflate);

  const reader = file.stream().getReader();
  let read = 0;
  for (;;) {
    const { done, value } = await reader.read();
    unzip.push(value ?? new Uint8Array(0), done);
    if (failure) throw failure;
    // Attend l'écriture au fur et à mesure pour limiter la mémoire utilisée.
    await Promise.all(writes.splice(0));
    read += value?.length ?? 0;
    onProgress(read, file.size);
    if (done) break;
  }
  if (!hasIndex) throw new Error("Ce fichier n'est pas une sauvegarde GeoPicx.");

  await mergeIntoLocal(index, null);
  // Sauvegarde issue de l'ancienne version : vignettes et bandeaux à créer.
  toRender.push(...index.media.filter((m) => m.type === "photo" && (!m.revs.thumb || !m.revs.stamped)));
  for (const [i, media] of toRender.entries()) {
    await updateMedia([media.id], {}, { forceRender: true }).catch(() => {});
    onProgress(i + 1, toRender.length);
  }
  requestSync();
  return { projects: index.projects.length, media: index.media.length };
}

function concat(chunks: Uint8Array<ArrayBuffer>[]): Uint8Array<ArrayBuffer> {
  if (chunks.length === 1) return chunks[0];
  const out = new Uint8Array(chunks.reduce((n, c) => n + c.length, 0));
  let at = 0;
  for (const c of chunks) {
    out.set(c, at);
    at += c.length;
  }
  return out;
}
