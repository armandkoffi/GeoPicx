import { getBlob } from "./blobs";
import { compassLabel, formatCoords } from "./geo";
import { formatDateTime, formatDuration, plural } from "./format";
import type { Media, Project } from "./types";

export type ReportOptions = { perPage: 1 | 2; company: string; includeVideos: boolean };

// A4 en points.
const PAGE = { width: 595.28, height: 841.89 };
const MARGIN = 42;

/** Les polices PDF standard se limitent aux caractères d'Europe de l'Ouest :
 * les autres sont remplacés, au lieu de faire échouer tout le rapport. */
export function toWinAnsi(text: string): string {
  const single: Record<string, string> = { Ł: "L", ł: "l", Đ: "D", đ: "d", ı: "i", Ħ: "H", ħ: "h", "−": "-", "→": "-" };
  const extra = "€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ";
  return [...text.replace(/[\u202f\u00a0\u2009]/g, " ").replace(/\s+/g, " ")]
    .map((c) => {
      const code = c.codePointAt(0) as number;
      if ((code >= 32 && code <= 126) || (code >= 161 && code <= 255) || extra.includes(c)) return c;
      if (single[c]) return single[c];
      const plain = c.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
      return /^[\x20-\x7e]+$/.test(plain) ? plain : "?";
    })
    .join("");
}

export async function buildReport(
  project: Project,
  media: Media[],
  options: ReportOptions,
  onProgress: (done: number, total: number) => void,
): Promise<{ blob: Blob; missing: number }> {
  const { PDFDocument, StandardFonts, rgb } = await import("pdf-lib");
  const items = media
    .filter((m) => options.includeVideos || m.type === "photo")
    .sort((a, b) => a.capturedAt.localeCompare(b.capturedAt));

  const pdf = await PDFDocument.create();
  pdf.setTitle(project.name);
  pdf.setCreator("LakyMaps");
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const regular = await pdf.embedFont(StandardFonts.Helvetica);
  type Page = ReturnType<typeof pdf.addPage>;
  type Font = typeof bold;
  const INK = rgb(0.024, 0.157, 0.227);
  const GREY = rgb(0.345, 0.447, 0.51);
  const BRAND = rgb(0, 0.353, 0.502);
  const ACCENT = rgb(0.953, 0.596, 0.082);

  const wrap = (text: string, font: Font, size: number, width: number, maxLines: number) => {
    const lines: string[] = [];
    let current = "";
    for (const word of toWinAnsi(text).split(" ").filter(Boolean)) {
      const next = current ? `${current} ${word}` : word;
      if (current && font.widthOfTextAtSize(next, size) > width) {
        lines.push(current);
        current = word;
      } else current = next;
    }
    if (current) lines.push(current);
    if (lines.length > maxLines) return [...lines.slice(0, maxLines - 1), `${lines[maxLines - 1]}…`];
    return lines;
  };
  const write = (page: Page, lines: string[], x: number, top: number, size: number, font: Font, color = INK) => {
    lines.forEach((line, i) => page.drawText(line, { x, y: top - size - i * size * 1.35, size, font, color }));
    return top - lines.length * size * 1.35;
  };

  // Page de garde
  const cover = pdf.addPage([PAGE.width, PAGE.height]);
  const band = 300;
  cover.drawRectangle({ x: 0, y: PAGE.height - band, width: PAGE.width, height: band, color: BRAND });
  const coverOwner = project.coverRev ? project : items.find((m) => m.revs.thumb);
  let bandText = PAGE.height - 90;
  if (options.company) bandText = write(cover, wrap(options.company, regular, 13, 500, 1), MARGIN, PAGE.height - 48, 13, regular, rgb(0.81, 0.92, 0.95)) - 24;
  bandText = write(cover, wrap(project.name, bold, 32, PAGE.width - MARGIN * 2, 3), MARGIN, bandText, 32, bold, rgb(1, 1, 1)) - 8;
  if (project.address) write(cover, wrap(project.address, regular, 14, PAGE.width - MARGIN * 2, 2), MARGIN, bandText, 14, regular, rgb(0.81, 0.92, 0.95));
  cover.drawRectangle({ x: 0, y: PAGE.height - band - 5, width: PAGE.width, height: 5, color: ACCENT });

  let y = PAGE.height - band - 40;
  const dates = items.map((m) => m.capturedAt);
  const facts = [
    `Rapport du ${formatDateTime(new Date())}`,
    `${plural(items.length, "prise de vue", "prises de vue")}, dont ${items.filter((m) => m.latitude !== null).length} avec position GPS`,
    ...(dates.length > 0 ? [`Du ${formatDateTime(dates[0])} au ${formatDateTime(dates[dates.length - 1])}`] : []),
  ];
  for (const fact of facts) y = write(cover, [toWinAnsi(fact)], MARGIN, y, 12, regular, GREY) - 3;
  if (project.description) y = write(cover, wrap(project.description, regular, 12, PAGE.width - MARGIN * 2, 10), MARGIN, y - 10, 12, regular);
  if (coverOwner) {
    const blob = await getBlob(coverOwner, project.coverRev ? "cover" : "thumb").catch(() => null);
    if (blob) {
      const image = await pdf.embedJpg(await blob.arrayBuffer());
      const room = { width: PAGE.width - MARGIN * 2, height: Math.max(80, y - MARGIN - 20) };
      const scale = Math.min(room.width / image.width, room.height / image.height);
      cover.drawImage(image, {
        x: (PAGE.width - image.width * scale) / 2, y: y - 20 - image.height * scale, width: image.width * scale, height: image.height * scale,
      });
    }
  }

  // Photos
  let missing = 0;
  let page: Page | null = null;
  let slot = 0;
  const slotHeight = (PAGE.height - MARGIN * 2 - 24) / options.perPage;
  const captionHeight = options.perPage === 1 ? 92 : 70;

  for (const [index, item] of items.entries()) {
    onProgress(index, items.length);
    // Une vidéo est représentée par son image d'aperçu.
    const blob = await getBlob(item, item.type === "video" ? "thumb" : "stamped").catch(() => null);
    // Certaines vidéos ne sont pas lisibles par le navigateur (HEVC d'iPhone sous
    // Windows, par exemple) : elles figurent dans le rapport sans image.
    const withoutPreview = item.type === "video" && !item.revs.thumb;
    if (!blob && !withoutPreview) {
      missing += 1;
      continue;
    }
    const image = blob ? await pdf.embedJpg(await blob.arrayBuffer()) : null;
    if (!page || slot === options.perPage) {
      page = pdf.addPage([PAGE.width, PAGE.height]);
      slot = 0;
      write(page, wrap(project.name, bold, 10, 380, 1), MARGIN, PAGE.height - 26, 10, bold, BRAND);
      const number = `${pdf.getPageCount()}`;
      page.drawText(number, { x: PAGE.width - MARGIN - regular.widthOfTextAtSize(number, 10), y: PAGE.height - 36, size: 10, font: regular, color: GREY });
    }
    const top = PAGE.height - MARGIN - 12 - slot * (slotHeight + 6);
    const maxWidth = PAGE.width - MARGIN * 2;
    const maxHeight = slotHeight - captionHeight - 8;
    const size = image ?? { width: 480, height: 200 };
    const scale = Math.min(maxWidth / size.width, maxHeight / size.height);
    const width = size.width * scale;
    const height = size.height * scale;
    const box = { x: (PAGE.width - width) / 2, y: top - height, width, height };
    if (image) page.drawImage(image, box);
    else {
      page.drawRectangle({ ...box, color: rgb(0.91, 0.94, 0.955) });
      const label = "Vidéo sans image d'aperçu";
      page.drawText(label, { x: (PAGE.width - regular.widthOfTextAtSize(label, 12)) / 2, y: top - height / 2 - 4, size: 12, font: regular, color: GREY });
    }

    const kind = item.type === "video" ? `Vidéo${item.duration ? ` (${formatDuration(item.duration)})` : ""}` : "Photo";
    let captionY = write(page, [toWinAnsi(`${kind} ${index + 1}, ${formatDateTime(item.capturedAt)}`)], MARGIN, top - height - 8, 10.5, bold);
    const details = [
      item.address,
      [formatCoords(item.latitude, item.longitude), item.direction !== null ? `vers ${compassLabel(item.direction)} (${Math.round(item.direction)}°)` : null]
        .filter(Boolean)
        .join(", "),
    ].filter((t): t is string => Boolean(t));
    for (const detail of details) captionY = write(page, wrap(detail, regular, 9, maxWidth, 1), MARGIN, captionY, 9, regular, GREY);
    if (item.note) write(page, wrap(item.note, regular, 10, maxWidth, options.perPage === 1 ? 3 : 1), MARGIN, captionY - 2, 10, regular);
    slot += 1;
  }
  onProgress(items.length, items.length);
  const bytes = await pdf.save();
  return { blob: new Blob([bytes as Uint8Array<ArrayBuffer>], { type: "application/pdf" }), missing };
}
