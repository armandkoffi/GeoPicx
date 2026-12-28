import { compassAbbreviation, formatCoords } from "./geo";
import { formatDateTime } from "./format";
import type { CropData } from "./types";

export const QUALITY_PRESETS = {
  legere: { label: "Légère (1600 px, 0,3 Mo)", size: 1600, quality: 0.78 },
  standard: { label: "Standard (2560 px, 1 Mo)", size: 2560, quality: 0.85 },
  haute: { label: "Haute (4096 px, 3 Mo)", size: 4096, quality: 0.9 },
} as const;
export type QualityPreset = keyof typeof QUALITY_PRESETS;

const THUMB_SIZE = 480;

function makeCanvas(width: number, height: number) {
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(width));
  canvas.height = Math.max(1, Math.round(height));
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Traitement d'image indisponible sur ce navigateur.");
  ctx.imageSmoothingQuality = "high";
  return { canvas, ctx };
}

function toJpeg(canvas: HTMLCanvasElement, quality: number): Promise<Blob> {
  return new Promise((resolve, reject) =>
    canvas.toBlob(
      (blob) => {
        // Libère la mémoire tout de suite : Safari iOS plafonne le total des canvas.
        canvas.width = canvas.height = 0;
        if (blob) resolve(blob);
        else reject(new Error("Conversion de l'image impossible."));
      },
      "image/jpeg",
      quality,
    ),
  );
}

async function decode(blob: Blob): Promise<ImageBitmap> {
  try {
    return await createImageBitmap(blob, { imageOrientation: "from-image" });
  } catch {
    throw new Error("Format d'image non pris en charge par ce navigateur (essayez en JPEG ou PNG).");
  }
}

async function resize(blob: Blob, maxSize: number, quality: number): Promise<Blob> {
  const bitmap = await decode(blob);
  const scale = Math.min(1, maxSize / Math.max(bitmap.width, bitmap.height));
  const { canvas, ctx } = makeCanvas(bitmap.width * scale, bitmap.height * scale);
  // Fond blanc : un PNG transparent deviendrait noir en JPEG.
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  return toJpeg(canvas, quality);
}

/** Corrige l'orientation, redimensionne et compresse une photo avant stockage. */
export function normalizeImage(blob: Blob, preset: QualityPreset): Promise<Blob> {
  const { size, quality } = QUALITY_PRESETS[preset];
  return resize(blob, size, quality);
}

/** Petite image (vignette de galerie, couverture). */
export const makeThumbnail = (blob: Blob) => resize(blob, THUMB_SIZE, 0.75);
export const makeCover = (blob: Blob) => resize(blob, 1200, 0.8);

export type StampFields = {
  title: string;
  address: string | null;
  latitude: number | null;
  longitude: number | null;
  accuracy: number | null;
  direction: number | null;
  capturedAt: string;
  note: string | null;
};

function wrapText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number, maxLines: number): string[] {
  const lines: string[] = [];
  for (const paragraph of text.split(/\n+/)) {
    let current = "";
    for (const word of paragraph.split(/\s+/).filter(Boolean)) {
      const candidate = current ? `${current} ${word}` : word;
      if (current && ctx.measureText(candidate).width > maxWidth) {
        lines.push(current);
        current = word;
      } else {
        current = candidate;
      }
    }
    if (current) lines.push(current);
  }
  if (lines.length <= maxLines) return lines;
  return [...lines.slice(0, maxLines - 1), `${lines[maxLines - 1]}…`];
}

function drawCompass(ctx: CanvasRenderingContext2D, cx: number, cy: number, r: number, direction: number) {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.beginPath();
  ctx.arc(0, 0, r, 0, Math.PI * 2);
  ctx.fillStyle = "rgba(0,0,0,0.45)";
  ctx.fill();
  ctx.lineWidth = r * 0.06;
  ctx.strokeStyle = "rgba(255,255,255,0.75)";
  ctx.stroke();
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillStyle = "#ffffff";
  ctx.font = `700 ${r * 0.3}px Arial, sans-serif`;
  ctx.fillText("N", 0, -r * 0.78);
  ctx.font = `700 ${r * 0.36}px Arial, sans-serif`;
  ctx.fillText(`${Math.round(direction) % 360}°`, 0, r * 0.42);
  ctx.font = `600 ${r * 0.26}px Arial, sans-serif`;
  ctx.fillText(compassAbbreviation(direction), 0, r * 0.74);
  ctx.rotate((direction * Math.PI) / 180);
  ctx.beginPath();
  ctx.moveTo(0, -r * 0.62);
  ctx.lineTo(r * 0.17, -r * 0.05);
  ctx.lineTo(0, -r * 0.16);
  ctx.lineTo(-r * 0.17, -r * 0.05);
  ctx.closePath();
  ctx.fillStyle = "#fca527";
  ctx.fill();
  ctx.restore();
}

function drawStamp(ctx: CanvasRenderingContext2D, width: number, height: number, fields: StampFields) {
  // Taille du texte liée au petit côté : lisible en portrait comme en paysage.
  const unit = Math.max(320, Math.min(width, height * 1.25));
  const titleSize = unit * 0.034;
  const bodySize = unit * 0.025;
  const pad = unit * 0.035;
  const hasCompass = fields.direction !== null;
  const compassR = unit * 0.07;
  const textX = pad * 1.5;
  const maxWidth = width - textX - pad - (hasCompass ? compassR * 2 + pad : 0);
  const titleFont = `700 ${titleSize}px Arial, Helvetica, sans-serif`;
  const bodyFont = `400 ${bodySize}px Arial, Helvetica, sans-serif`;
  const noteFont = `italic 400 ${bodySize}px Arial, Helvetica, sans-serif`;

  const lines: { text: string; font: string; size: number; color: string }[] = [];
  const add = (text: string, font: string, size: number, maxLines: number, color = "#ffffff") => {
    ctx.font = font;
    for (const line of wrapText(ctx, text, maxWidth, maxLines)) lines.push({ text: line, font, size, color });
  };
  add(fields.title, titleFont, titleSize, 2);
  if (fields.address) add(fields.address, bodyFont, bodySize, 3);
  const coords = formatCoords(fields.latitude, fields.longitude);
  const precision = fields.accuracy ? ` (±${Math.round(fields.accuracy)} m)` : "";
  add([formatDateTime(fields.capturedAt), coords && `${coords}${precision}`].filter(Boolean).join("   •   "), bodyFont, bodySize, 2);
  if (fields.note) add(fields.note, noteFont, bodySize, 4, "#ffe4b8");

  const textHeight = lines.reduce((sum, l) => sum + l.size * 1.4, 0);
  const contentHeight = Math.max(textHeight, hasCompass ? compassR * 2 : 0);
  const barHeight = contentHeight + pad * 2;
  const top = height - barHeight;

  const gradient = ctx.createLinearGradient(0, top - pad, 0, height);
  gradient.addColorStop(0, "rgba(0,20,30,0)");
  gradient.addColorStop(0.22, "rgba(0,20,30,0.55)");
  gradient.addColorStop(1, "rgba(0,20,30,0.82)");
  ctx.fillStyle = gradient;
  ctx.fillRect(0, top - pad, width, barHeight + pad);

  let y = top + pad + (contentHeight - textHeight) / 2;
  ctx.fillStyle = "#f39815";
  ctx.fillRect(pad * 0.8, y, Math.max(2, unit * 0.006), textHeight);
  ctx.textBaseline = "alphabetic";
  ctx.textAlign = "left";
  for (const line of lines) {
    ctx.font = line.font;
    ctx.fillStyle = line.color;
    ctx.fillText(line.text, textX, y + line.size * 1.02);
    y += line.size * 1.4;
  }
  if (hasCompass) {
    drawCompass(ctx, width - pad - compassR, top + pad + contentHeight / 2, compassR, fields.direction as number);
  }
}

/** Applique rotation et recadrage à l'original, puis produit la vignette et
 * l'image avec bandeau d'informations incrusté. Le recadrage est exprimé en
 * pixels de l'image tournée. */
export async function renderStamped(
  original: Blob,
  fields: StampFields,
  crop: CropData | null,
): Promise<{ stamped: Blob; thumb: Blob }> {
  const bitmap = await decode(original);
  let output = makeCanvas(bitmap.width, bitmap.height);

  if (crop) {
    const rad = (crop.rotation * Math.PI) / 180;
    const boxW = Math.abs(Math.cos(rad) * bitmap.width) + Math.abs(Math.sin(rad) * bitmap.height);
    const boxH = Math.abs(Math.sin(rad) * bitmap.width) + Math.abs(Math.cos(rad) * bitmap.height);
    output = makeCanvas(crop.width, crop.height);
    output.ctx.fillStyle = "#000000";
    output.ctx.fillRect(0, 0, output.canvas.width, output.canvas.height);
    output.ctx.save();
    output.ctx.translate(boxW / 2 - crop.x, boxH / 2 - crop.y);
    output.ctx.rotate(rad);
    output.ctx.drawImage(bitmap, -bitmap.width / 2, -bitmap.height / 2);
    output.ctx.restore();
  } else {
    output.ctx.drawImage(bitmap, 0, 0);
  }
  bitmap.close();
  const { width, height } = output.canvas;
  const scale = Math.min(1, THUMB_SIZE / Math.max(width, height));
  const small = makeCanvas(width * scale, height * scale);
  small.ctx.drawImage(output.canvas, 0, 0, small.canvas.width, small.canvas.height);
  drawStamp(output.ctx, width, height, fields);
  return { thumb: await toJpeg(small.canvas, 0.75), stamped: await toJpeg(output.canvas, 0.88) };
}
