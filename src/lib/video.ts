import type { LatLng } from "./types";

const ISO6709 = /([+-]\d{1,2}(?:\.\d+)?)([+-]\d{1,3}(?:\.\d+)?)/;

/** Position enregistrée par iPhone/Android au format ISO 6709, ex. "+48.8566+002.3522/". */
export function parseIso6709(text: string): LatLng | null {
  const match = ISO6709.exec(text);
  if (!match) return null;
  const latitude = Number(match[1]);
  const longitude = Number(match[2]);
  if (Math.abs(latitude) > 90 || Math.abs(longitude) > 180) return null;
  return { latitude, longitude };
}

/** Recherche la position dans l'en-tête « moov » d'un MP4/MOV, sans charger
 * toute la vidéo : on saute de bloc en bloc jusqu'à l'en-tête, puis on y
 * cherche la balise de position. */
export async function readVideoLocation(file: Blob): Promise<LatLng | null> {
  try {
    let offset = 0;
    while (offset + 8 <= file.size) {
      const head = new DataView(await file.slice(offset, offset + 16).arrayBuffer());
      let size = head.getUint32(0);
      const type = String.fromCharCode(head.getUint8(4), head.getUint8(5), head.getUint8(6), head.getUint8(7));
      if (size === 1 && head.byteLength >= 16) size = Number(head.getBigUint64(8));
      if (size === 0) size = file.size - offset;
      if (size < 8) return null;
      if (type === "moov") {
        const bytes = await file.slice(offset, offset + Math.min(size, 32 * 1024 * 1024)).arrayBuffer();
        const text = new TextDecoder("latin1").decode(bytes);
        for (const tag of ["\u00a9xyz", "com.apple.quicktime.location.ISO6709"]) {
          let at = text.indexOf(tag);
          while (at !== -1) {
            const found = parseIso6709(text.slice(at + tag.length, at + tag.length + 64));
            if (found) return found;
            at = text.indexOf(tag, at + 1);
          }
        }
        // iOS range les valeurs à part des noms de balises (bloc « ilst »).
        const loose = /[+-]\d{2}\.\d{4,}[+-]\d{3}\.\d{4,}/.exec(text);
        return loose ? parseIso6709(loose[0]) : null;
      }
      offset += size;
    }
  } catch {
    // fichier illisible : la position pourra être saisie à la main
  }
  return null;
}

/** Image d'aperçu et durée d'une vidéo, lues par le navigateur. */
export async function readVideoPreview(file: Blob): Promise<{ poster: Blob | null; duration: number | null }> {
  const url = URL.createObjectURL(file);
  const video = document.createElement("video");
  video.muted = true;
  video.playsInline = true;
  video.preload = "auto";
  try {
    const wait = (event: string) =>
      new Promise<void>((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error("délai dépassé")), 10000);
        video.addEventListener(event, () => (clearTimeout(timer), resolve()), { once: true });
        video.addEventListener("error", () => (clearTimeout(timer), reject(new Error("vidéo illisible"))), { once: true });
      });
    const loaded = wait("loadeddata");
    video.src = url;
    await loaded;
    const duration = Number.isFinite(video.duration) ? video.duration : null;
    const seeked = wait("seeked");
    video.currentTime = Math.min(0.5, (duration ?? 1) / 2);
    await seeked;
    const scale = Math.min(1, 480 / Math.max(video.videoWidth, video.videoHeight));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(video.videoWidth * scale);
    canvas.height = Math.round(video.videoHeight * scale);
    canvas.getContext("2d")?.drawImage(video, 0, 0, canvas.width, canvas.height);
    const poster = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.75));
    return { poster, duration };
  } catch {
    return { poster: null, duration: null };
  } finally {
    video.removeAttribute("src");
    video.load();
    URL.revokeObjectURL(url);
  }
}
