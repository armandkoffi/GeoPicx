import piexif from "piexifjs";
import { normalizeDegrees } from "./geo";

export type ImportedMetadata = {
  latitude: number | null;
  longitude: number | null;
  direction: number | null;
  capturedAt: Date | null;
};

/** Lit position GPS, cap et date de prise de vue d'une photo importée. */
export async function readPhotoMetadata(file: Blob): Promise<ImportedMetadata> {
  const { default: exifr } = await import("exifr");
  const tags = await exifr
    .parse(file, { tiff: true, exif: true, gps: true, xmp: false, icc: false, iptc: false })
    .catch(() => null);
  const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);
  const latitude = num(tags?.latitude);
  const longitude = num(tags?.longitude);
  // Certains téléphones écrivent 0,0 quand le GPS n'avait pas encore de position.
  const hasPosition = latitude !== null && longitude !== null && !(latitude === 0 && longitude === 0);
  const date = tags?.DateTimeOriginal ?? tags?.CreateDate;
  return {
    latitude: hasPosition ? latitude : null,
    longitude: hasPosition ? longitude : null,
    direction: num(tags?.GPSImgDirection),
    capturedAt: date instanceof Date && !Number.isNaN(date.getTime()) ? date : null,
  };
}

const bytesToBinary = (bytes: Uint8Array) => {
  let out = "";
  for (let i = 0; i < bytes.length; i += 0x8000) out += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return out;
};

/** Écrit position, cap et date dans les métadonnées EXIF du JPEG : la photo
 * reste géolocalisée une fois téléchargée ou ouverte dans un autre logiciel.
 * En cas d'échec, l'image est renvoyée telle quelle. */
export async function embedExif(
  blob: Blob,
  data: { latitude: number | null; longitude: number | null; direction: number | null; capturedAt: string },
): Promise<Blob> {
  try {
    const gps: Record<number, unknown> = {};
    if (data.latitude !== null && data.longitude !== null) {
      gps[piexif.GPSIFD.GPSLatitudeRef] = data.latitude >= 0 ? "N" : "S";
      gps[piexif.GPSIFD.GPSLatitude] = piexif.GPSHelper.degToDmsRational(Math.abs(data.latitude));
      gps[piexif.GPSIFD.GPSLongitudeRef] = data.longitude >= 0 ? "E" : "W";
      gps[piexif.GPSIFD.GPSLongitude] = piexif.GPSHelper.degToDmsRational(Math.abs(data.longitude));
    }
    if (data.direction !== null) {
      gps[piexif.GPSIFD.GPSImgDirectionRef] = "T";
      gps[piexif.GPSIFD.GPSImgDirection] = [Math.round(normalizeDegrees(data.direction) * 100), 100];
    }
    const d = new Date(data.capturedAt);
    const p = (n: number) => String(n).padStart(2, "0");
    const date = `${d.getFullYear()}:${p(d.getMonth() + 1)}:${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
    const exif = piexif.dump({
      "0th": { [piexif.ImageIFD.Software]: "LakyMaps" },
      Exif: { [piexif.ExifIFD.DateTimeOriginal]: date },
      GPS: gps,
    } as Parameters<typeof piexif.dump>[0]);
    const binary = piexif.insert(exif, bytesToBinary(new Uint8Array(await blob.arrayBuffer())));
    const out = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i);
    return new Blob([out], { type: "image/jpeg" });
  } catch {
    return blob;
  }
}
