import type { LatLng } from "./types";

const COMPASS_LABELS = ["Nord", "Nord-Est", "Est", "Sud-Est", "Sud", "Sud-Ouest", "Ouest", "Nord-Ouest"];
const COMPASS_ABBREVIATIONS = ["N", "NE", "E", "SE", "S", "SO", "O", "NO"];

export function normalizeDegrees(degrees: number): number {
  return ((degrees % 360) + 360) % 360;
}

/** Convertit un cap (0 = Nord, sens horaire) en libellé cardinal (8 directions). */
export function compassLabel(degrees: number): string {
  return COMPASS_LABELS[Math.round(normalizeDegrees(degrees) / 45) % 8];
}

export function compassAbbreviation(degrees: number): string {
  return COMPASS_ABBREVIATIONS[Math.round(normalizeDegrees(degrees) / 45) % 8];
}

function toDMSPart(value: number, positiveSuffix: string, negativeSuffix: string): string {
  const suffix = value >= 0 ? positiveSuffix : negativeSuffix;
  // Arrondi sur le total en secondes : évite les « 59'60" ».
  const total = Math.round(Math.abs(value) * 3600);
  const degrees = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  return `${degrees}°${minutes}'${total % 60}"${suffix}`;
}

/** Notation degrés/minutes/secondes, ex. 44°50'57"N, 0°33'38"O. */
export function formatDMS(latitude: number, longitude: number): string {
  return `${toDMSPart(latitude, "N", "S")}, ${toDMSPart(longitude, "E", "O")}`;
}

export function formatCoords(latitude: number | null, longitude: number | null): string | null {
  if (latitude === null || longitude === null) return null;
  return `${latitude.toFixed(6)}, ${longitude.toFixed(6)}`;
}

/** Lit des coordonnées collées : « 48.858370, 2.294481 » ou « 48,858370 ; 2,294481 ». */
export function parseCoordsInput(input: string): LatLng | null {
  const text = input.trim().replace(/[()°]/g, "");
  const match =
    text.match(/^([+-]?\d+(?:\.\d+)?)\s*[,;\s]\s*([+-]?\d+(?:\.\d+)?)$/) ??
    text.match(/^([+-]?\d+(?:,\d+)?)(?:\s*;\s*|\s+)([+-]?\d+(?:,\d+)?)$/);
  if (!match) return null;
  const latitude = Number(match[1].replace(",", "."));
  const longitude = Number(match[2].replace(",", "."));
  if (Math.abs(latitude) > 90 || Math.abs(longitude) > 180) return null;
  return { latitude, longitude };
}

/** Distance en mètres entre deux points (haversine). */
export function distanceMeters(a: LatLng, b: LatLng): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(b.latitude - a.latitude);
  const dLon = toRad(b.longitude - a.longitude);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(a.latitude)) * Math.cos(toRad(b.latitude)) * Math.sin(dLon / 2) ** 2;
  return 2 * 6371000 * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** Emprise lat/lon d'une tuile Web Mercator {z}/{x}/{y}. */
export function tileBounds(z: number, x: number, y: number) {
  const n = 2 ** z;
  const lat = (row: number) => (Math.atan(Math.sinh(Math.PI * (1 - (2 * row) / n))) * 180) / Math.PI;
  return {
    west: (x / n) * 360 - 180,
    east: ((x + 1) / n) * 360 - 180,
    north: lat(y),
    south: lat(y + 1),
  };
}
