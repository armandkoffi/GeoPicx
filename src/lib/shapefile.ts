import type { Media } from "./types";

const METERS_PER_DEG_LAT = 111320;
// Même secteur que celui affiché sur la carte (environ 56° d'ouverture).
const CONE_RADIUS_METERS = 15;
const CONE_HALF_ANGLE_DEG = 28;
const DOT_RADIUS_METERS = 3;

export type LocatedMedia = Media & { latitude: number; longitude: number };
export const isLocated = (m: Media): m is LocatedMedia => m.latitude !== null && m.longitude !== null;

function offsetPoint(lat: number, lon: number, bearingDeg: number, meters: number): [number, number] {
  const rad = (bearingDeg * Math.PI) / 180;
  const metersPerDegLon = METERS_PER_DEG_LAT * Math.cos((lat * Math.PI) / 180);
  return [lon + (meters * Math.sin(rad)) / metersPerDegLon, lat + (meters * Math.cos(rad)) / METERS_PER_DEG_LAT];
}

function coneRing(lat: number, lon: number, direction: number): [number, number][] {
  const steps = 8;
  const arc = Array.from({ length: steps + 1 }, (_, i) =>
    offsetPoint(lat, lon, direction - CONE_HALF_ANGLE_DEG + (2 * CONE_HALF_ANGLE_DEG * i) / steps, CONE_RADIUS_METERS),
  );
  return [[lon, lat], ...arc, [lon, lat]];
}

function dotRing(lat: number, lon: number): [number, number][] {
  const ring = Array.from({ length: 10 }, (_, i) => offsetPoint(lat, lon, 36 * i, DOT_RADIUS_METERS));
  return [...ring, ring[0]];
}

/** Le format Shapefile (.dbf) stocke 254 octets par champ, sans accents fiables. */
const field = (value: string | null) =>
  (value ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .slice(0, 254);

/** Shapefile zippé pour QGIS : un secteur orienté par média dont le cap est
 * connu, sinon un petit cercle (un seul type de géométrie par fichier). */
export async function buildShapefile(projectName: string, media: Media[]): Promise<Blob | null> {
  const located = media.filter(isLocated);
  if (located.length === 0) return null;
  const { default: shpwrite } = await import("@mapbox/shp-write");
  const features = located.map((m) => ({
    type: "Feature" as const,
    properties: {
      photo_id: m.id,
      project: field(projectName),
      address: field(m.address),
      note: field(m.note),
      mediatype: m.type,
      direction: m.direction ?? -1,
      captured: m.capturedAt.slice(0, 10),
      lat: m.latitude,
      lng: m.longitude,
    },
    geometry: {
      type: "Polygon" as const,
      coordinates: [
        m.direction !== null ? coneRing(m.latitude, m.longitude, m.direction) : dotRing(m.latitude, m.longitude),
      ],
    },
  }));
  return shpwrite.zip<"blob">(
    { type: "FeatureCollection", features },
    { outputType: "blob", compression: "DEFLATE", types: { polygon: "photos" } },
  ) as Promise<Blob>;
}

const xml = (value: string) =>
  value.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&apos;" })[c] as string);

/** Fichier KML (Google Earth, Google My Maps, GPS...). */
export function buildKml(projectName: string, media: Media[], describe: (m: Media) => string): Blob | null {
  const located = media.filter(isLocated);
  if (located.length === 0) return null;
  const placemarks = located.map(
    (m) => `<Placemark><name>${xml(describe(m))}</name><description>${xml([m.address, m.note].filter(Boolean).join("\n"))}</description><TimeStamp><when>${m.capturedAt}</when></TimeStamp><Point><coordinates>${m.longitude},${m.latitude}</coordinates></Point></Placemark>`,
  );
  return new Blob(
    [`<?xml version="1.0" encoding="UTF-8"?>\n<kml xmlns="http://www.opengis.net/kml/2.2"><Document><name>${xml(projectName)}</name>${placemarks.join("")}</Document></kml>`],
    { type: "application/vnd.google-earth.kml+xml" },
  );
}
