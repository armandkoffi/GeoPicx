import type { LatLng } from "./types";

export type GeocodeResult = { address: string; country: string | null };
export type PlaceMatch = LatLng & { label: string };

type PhotonFeature = {
  geometry: { coordinates: [number, number] };
  properties: Record<string, string | undefined>;
};

const PHOTON = "https://photon.komoot.io";
const IGN = "https://data.geopf.fr/geocodage";

async function getJson<T>(url: string, signal?: AbortSignal): Promise<T> {
  const res = await fetch(url, { signal: signal ?? AbortSignal.timeout(8000) });
  if (!res.ok) throw new Error(`Géocodage : réponse ${res.status}`);
  return res.json() as Promise<T>;
}

export function photonLabel(p: PhotonFeature["properties"], withName: boolean): string {
  const street = [p.housenumber, p.street ?? (p.osm_key === "highway" ? p.name : undefined)].filter(Boolean).join(" ");
  const city = [p.postcode, p.city ?? p.town ?? p.village ?? p.county].filter(Boolean).join(" ");
  const name = withName && p.name !== p.street ? p.name : undefined;
  return [...new Set([name, street, city, p.country].filter(Boolean))].join(", ");
}

/** Adresse la plus proche d'un point. Services gratuits et sans clé : Photon
 * (OpenStreetMap, monde entier), complété en France par la Base Adresse
 * Nationale (IGN), plus précise. Lève une erreur si le réseau est
 * indisponible, pour que la recherche soit retentée plus tard. */
export async function reverseGeocode({ latitude, longitude }: LatLng): Promise<GeocodeResult | null> {
  const data = await getJson<{ features: PhotonFeature[] }>(
    `${PHOTON}/reverse?lat=${latitude}&lon=${longitude}&lang=fr`,
  );
  const props = data.features[0]?.properties;
  if (!props) return null;
  const country = props.country ?? null;

  if (props.countrycode === "FR") {
    try {
      const ban = await getJson<{ features: { properties: { label: string; distance?: number } }[] }>(
        `${IGN}/reverse?lat=${latitude}&lon=${longitude}&index=address&limit=1`,
      );
      const best = ban.features[0]?.properties;
      if (best && (best.distance ?? 0) < 150) return { address: `${best.label}, ${country}`, country };
    } catch {
      // l'adresse OpenStreetMap suffit
    }
  }
  const address = photonLabel(props, false);
  return address ? { address, country } : null;
}

/** Recherche d'un lieu ou d'une adresse (suggestions pendant la saisie). */
export async function searchPlaces(query: string, near?: LatLng, signal?: AbortSignal): Promise<PlaceMatch[]> {
  const bias = near ? `&lat=${near.latitude.toFixed(3)}&lon=${near.longitude.toFixed(3)}` : "";
  const data = await getJson<{ features: PhotonFeature[] }>(
    `${PHOTON}/api/?q=${encodeURIComponent(query)}&limit=8&lang=fr${bias}`,
    signal,
  );
  const places = data.features.map((f) => ({
    label: photonLabel(f.properties, true),
    longitude: f.geometry.coordinates[0],
    latitude: f.geometry.coordinates[1],
  }));
  // Un même lieu est souvent renvoyé plusieurs fois.
  return places.filter((p, i) => places.findIndex((q) => q.label === p.label) === i);
}
