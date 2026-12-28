import { describe, expect, it } from "vitest";
import { canonical, mergeRecord, parseIndex, projectsToRestore } from "@/lib/cloud/merge";
import type { Media, Project } from "@/lib/types";

const media = (patch: Partial<Media>): Media => ({
  id: "m1", projectId: "p1", type: "photo", ext: "jpg", mime: "image/jpeg", capturedAt: "2026-08-14T10:00:00.000Z",
  latitude: null, longitude: null, accuracy: null, address: null, country: null, addressPending: false, note: null, direction: null,
  crop: null, groupId: null, duration: null, revs: { original: "o1", stamped: "s1", thumb: "t1" },
  createdAt: "2026-08-14T10:00:00.000Z", updatedAt: "2026-08-14T10:00:00.000Z", ...patch,
});
const project = (patch: Partial<Project>): Project => ({
  id: "p1", name: "Lac", address: null, description: null, folderUrl: null, coverRev: null,
  createdAt: "2026-08-14T10:00:00.000Z", updatedAt: "2026-08-14T10:00:00.000Z", ...patch,
});
const file = (rev: string, ref = rev) => ({ rev, ref, folder: "p1" });
const ACC = "google:1";

describe("fusion entre appareils", () => {
  it("garde la modification la plus récente, dans les deux sens", () => {
    const old = media({ note: "ancienne" });
    const recent = media({ note: "récente", updatedAt: "2026-08-14T11:00:00.000Z" });
    expect(mergeRecord(old, recent, ACC).note).toBe("récente");
    expect(mergeRecord(recent, old, ACC).note).toBe("récente");
  });
  it("donne le même résultat sur les deux appareils à date égale", () => {
    const a = media({ note: "A" });
    const b = media({ note: "B" });
    expect(mergeRecord(a, b, ACC).note).toBe(mergeRecord(b, a, ACC).note);
  });
  it("associe chaque fichier à la référence cloud de sa version", () => {
    const local = media({ note: "x", updatedAt: "2026-08-14T12:00:00.000Z", revs: { original: "o1", stamped: "s2", thumb: "t1" }, remote: { account: ACC, files: { stamped: file("s1") } } });
    const remote = media({ remote: { account: ACC, files: { stamped: file("s1"), original: file("o1") } } });
    const merged = mergeRecord(local, remote, ACC);
    expect(merged.remote?.files.original?.rev).toBe("o1");
    expect(merged.remote?.files.stamped?.rev).toBe("s1"); // à renvoyer : la version voulue est s2
    expect(merged.revs.stamped).toBe("s2");
  });
  it("ignore les références d'un autre compte cloud", () => {
    const local = media({ remote: { account: "dropbox:9", files: { original: file("o1") } } });
    expect(mergeRecord(local, media({ updatedAt: "2026-08-15T00:00:00.000Z" }), ACC).remote).toBeNull();
  });
  it("propage une suppression, sauf si l'élément a été modifié après", () => {
    const deleted = media({ deleted: true, updatedAt: "2026-08-14T11:00:00.000Z" });
    expect(mergeRecord(media({}), deleted, ACC).deleted).toBe(true);
    expect(mergeRecord(media({ updatedAt: "2026-08-14T12:00:00.000Z" }), deleted, ACC).deleted).toBeUndefined();
  });
  it("n'efface qu'une fois les fichiers d'un élément supprimé", () => {
    const remote = { account: ACC, files: { original: file("o1") } };
    const deleted = media({ deleted: true, updatedAt: "2026-08-14T11:00:00.000Z" });
    const merged = mergeRecord({ ...deleted, purged: true, remote: null }, { ...deleted, remote }, ACC);
    expect(merged.remote).toBeNull();
    expect(merged.purged).toBe(true);
    // Modifié après la suppression : l'élément revit et ses fichiers sont à renvoyer.
    const edited = mergeRecord(media({ updatedAt: "2026-08-14T12:00:00.000Z", remote }), { ...deleted, purged: true }, ACC);
    expect(edited).toMatchObject({ remote: null, purged: undefined });
    expect(edited.deleted).toBeUndefined();
  });
  it("conserve les références locales à la restauration d'une sauvegarde", () => {
    const local = media({ remote: { account: ACC, files: { original: file("o1") } } });
    expect(mergeRecord(local, media({ updatedAt: "2026-08-15T00:00:00.000Z" }), null).remote?.account).toBe(ACC);
  });
  it("rétablit un projet supprimé ailleurs s'il a reçu de nouvelles photos", () => {
    expect(projectsToRestore([project({ deleted: true })], [media({})])).toEqual(["p1"]);
    expect(projectsToRestore([project({ deleted: true })], [media({ deleted: true })])).toEqual([]);
    expect(projectsToRestore([project({})], [media({})])).toEqual([]);
  });
});

describe("index", () => {
  it("compare sans tenir compte de l'ordre des clés", () => {
    expect(canonical({ b: 1, a: [{ d: 1, c: undefined }] })).toBe(canonical({ a: [{ d: 1 }], b: 1 }));
  });
  it("refuse un fichier étranger ou trop récent", () => {
    expect(() => parseIndex("pas du json")).toThrow(/illisible/);
    expect(() => parseIndex('{"app":"autre"}')).toThrow(/pas un index/);
    expect(parseIndex('{"app":"lakymaps","version":1,"projects":[],"media":[]}').app).toBe("geopicx");
    expect(() => parseIndex('{"app":"geopicx","version":99,"projects":[],"media":[]}')).toThrow(/plus récente/);
  });
});
