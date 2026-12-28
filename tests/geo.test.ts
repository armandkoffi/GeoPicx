import { describe, expect, it } from "vitest";
import { compassAbbreviation, compassLabel, distanceMeters, formatDMS, parseCoordsInput, tileBounds } from "@/lib/geo";
import { fileStamp, formatBytes, formatDuration, plural, safeName } from "@/lib/format";
import { photonLabel } from "@/lib/geocode";
import { toWinAnsi } from "@/lib/report";
import { parseIso6709, readVideoLocation } from "@/lib/video";
import { headerJson } from "@/lib/cloud/dropbox";

describe("coordonnées", () => {
  it("lit les formats courants", () => {
    expect(parseCoordsInput("48.858370, 2.294481")).toEqual({ latitude: 48.85837, longitude: 2.294481 });
    expect(parseCoordsInput("(48.85 -0.59)")).toEqual({ latitude: 48.85, longitude: -0.59 });
    expect(parseCoordsInput("48,858370 ; 2,294481")).toEqual({ latitude: 48.85837, longitude: 2.294481 });
  });
  it("refuse les valeurs hors limites et les textes", () => {
    expect(parseCoordsInput("91, 0")).toBeNull();
    expect(parseCoordsInput("10, 181")).toBeNull();
    expect(parseCoordsInput("12 rue de Rivoli")).toBeNull();
  });
  it("n'écrit jamais 60 secondes", () => {
    expect(formatDMS(44.99999, -0.5606)).toBe(`45°0'0"N, 0°33'38"O`);
  });
  it("nomme les directions, y compris autour du Nord", () => {
    expect(compassLabel(359)).toBe("Nord");
    expect(compassLabel(-45)).toBe("Nord-Ouest");
    expect(compassAbbreviation(225)).toBe("SO");
  });
  it("mesure Paris - Milan", () => {
    const km = distanceMeters({ latitude: 48.8566, longitude: 2.3522 }, { latitude: 45.4642, longitude: 9.19 }) / 1000;
    expect(km).toBeGreaterThan(635);
    expect(km).toBeLessThan(645);
  });
  it("calcule l'emprise d'une tuile", () => {
    const b = tileBounds(1, 1, 0);
    expect(b.west).toBe(0);
    expect(b.east).toBe(180);
    expect(b.north).toBeCloseTo(85.0511, 3);
    expect(b.south).toBeCloseTo(0, 9);
  });
});

describe("textes", () => {
  it("produit des noms de dossiers valides", () => {
    expect(safeName("Lac / Nord : phase 2?")).toBe("Lac - Nord - phase 2-");
    expect(safeName("...")).toBe("projet");
    expect(safeName("Été à Évian")).toBe("Été à Évian");
  });
  it("formate tailles, durées, pluriels et dates", () => {
    expect(formatBytes(1536)).toBe("1,5 Ko");
    expect(formatDuration(65.4)).toBe("1:05");
    expect(plural(1, "photo")).toBe("1 photo");
    expect(plural(0, "photo")).toBe("0 photo");
    expect(plural(2, "journal", "journaux")).toBe("2 journaux");
    expect(fileStamp(new Date(2026, 7, 14, 9, 5))).toBe("2026-08-14_09h05");
  });
  it("remplace les caractères absents des polices PDF", () => {
    expect(toWinAnsi("Été – 25 €")).toBe("Été – 25 €");
    expect(toWinAnsi("Łódź 中 🚧")).toBe("Lódz ? ?");
  });
  it("échappe les accents dans les en-têtes Dropbox", () => {
    expect(headerJson({ path: "/Évian/a.jpg" })).toBe('{"path":"/\\u00c9vian/a.jpg"}');
  });
  it("compose une adresse lisible", () => {
    expect(photonLabel({ housenumber: "5", street: "Rue Haute", postcode: "33000", city: "Bordeaux", country: "France", name: "Mairie" }, true)).toBe(
      "Mairie, 5 Rue Haute, 33000 Bordeaux, France",
    );
    expect(photonLabel({ name: "Via Roma", osm_key: "highway", city: "Milan", country: "Italie" }, false)).toBe("Via Roma, Milan, Italie");
  });
});

describe("position des vidéos", () => {
  const box = (type: string, body: Uint8Array) => {
    const out = new Uint8Array(8 + body.length);
    new DataView(out.buffer).setUint32(0, out.length);
    out.set([...type].map((c) => c.charCodeAt(0)), 4);
    out.set(body, 8);
    return out;
  };
  const latin = (s: string) => Uint8Array.from([...s].map((c) => c.charCodeAt(0)));

  it("lit la norme ISO 6709", () => {
    expect(parseIso6709("+48.8566+002.3522+035.000/")).toEqual({ latitude: 48.8566, longitude: 2.3522 });
    expect(parseIso6709("rien")).toBeNull();
  });
  it("trouve la balise Android après un gros bloc de données", async () => {
    const file = new Blob([box("ftyp", latin("isom")), box("mdat", new Uint8Array(50_000)), box("moov", box("udta", box("\u00a9xyz", latin("\u0000\u0012\u0015\u00c7+44.6548-000.5963/"))))]);
    expect(await readVideoLocation(file)).toEqual({ latitude: 44.6548, longitude: -0.5963 });
  });
  it("trouve la position d'un iPhone, rangée loin du nom de balise", async () => {
    const file = new Blob([box("moov", latin(`com.apple.quicktime.location.ISO6709${" ".repeat(300)}+45.4642+009.1900+120.0/`))]);
    expect(await readVideoLocation(file)).toEqual({ latitude: 45.4642, longitude: 9.19 });
  });
  it("renvoie null sans position ou sur un fichier abîmé", async () => {
    expect(await readVideoLocation(new Blob([box("moov", latin("vide"))]))).toBeNull();
    expect(await readVideoLocation(new Blob([new Uint8Array(20)]))).toBeNull();
  });
});
