// Convertit les données de l'ancienne version (serveur Next.js + SQLite) en
// une sauvegarde ZIP à restaurer dans LakyMaps (Réglages > Sauvegarde).
//
//   node scripts/convertir-ancienne-version.mjs --base prisma/dev.db --photos storage
//   node scripts/convertir-ancienne-version.mjs --base ... --photos ... --email moi@exemple.com
//
// Les fichiers d'origine sont seulement lus, jamais modifiés.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { parseArgs } from "node:util";
import { strToU8, zipSync } from "fflate";

const { values: args } = parseArgs({
  options: {
    base: { type: "string", default: "prisma/dev.db" },
    photos: { type: "string", default: "storage" },
    email: { type: "string" },
    sortie: { type: "string", default: "LakyMaps ancienne version.zip" },
  },
});

if (!existsSync(args.base)) {
  console.error(`Base introuvable : ${args.base}`);
  process.exit(1);
}
const db = new DatabaseSync(args.base, { readOnly: true });
const users = db
  .prepare('SELECT u.id, u.email, COUNT(p.id) AS projets FROM "User" u LEFT JOIN "Project" p ON p.ownerId = u.id GROUP BY u.id')
  .all();
const user = args.email ? users.find((u) => u.email === args.email.trim().toLowerCase()) : users.length === 1 ? users[0] : null;
if (!user) {
  console.log("Précisez le compte à convertir avec --email :");
  for (const u of users) if (u.projets > 0) console.log(`  ${u.email} (${u.projets} projet${u.projets > 1 ? "s" : ""})`);
  process.exit(1);
}

const iso = (v) => new Date(typeof v === "bigint" ? Number(v) : v).toISOString();
const files = {};
let missing = 0;
const addFile = (id, kind, relative) => {
  const absolute = path.resolve(args.photos, relative);
  if (!existsSync(absolute)) {
    missing += 1;
    return false;
  }
  files[`fichiers/${id}/${kind}`] = [readFileSync(absolute), { level: 0 }];
  return true;
};

const projects = db
  .prepare('SELECT * FROM "Project" WHERE ownerId = ?')
  .all(user.id)
  .map((p) => ({
    id: p.id,
    name: p.name,
    address: p.address,
    description: p.description,
    folderUrl: p.sharePointUrl,
    coverRev: p.coverPhotoPath && addFile(p.id, "cover", p.coverPhotoPath) ? "v1" : null,
    createdAt: iso(p.createdAt),
    updatedAt: iso(p.updatedAt),
  }));

const media = [];
for (const m of db.prepare('SELECT m.* FROM "Photo" m JOIN "Project" p ON p.id = m.projectId WHERE p.ownerId = ?').all(user.id)) {
  if (!addFile(m.id, "original", m.originalPath)) continue;
  const isVideo = m.mediaType === "video";
  media.push({
    id: m.id,
    projectId: m.projectId,
    type: isVideo ? "video" : "photo",
    ext: isVideo ? "mp4" : "jpg",
    mime: isVideo ? "video/mp4" : "image/jpeg",
    capturedAt: iso(m.capturedAt),
    latitude: m.latitude,
    longitude: m.longitude,
    accuracy: m.accuracy,
    address: m.address,
    country: m.country,
    addressPending: m.latitude !== null && !m.address,
    note: m.note,
    direction: m.direction,
    crop: m.cropData ? JSON.parse(m.cropData) : null,
    groupId: m.groupId,
    duration: m.durationSeconds,
    // Bandeau et vignette sont recréés à la restauration.
    revs: { original: "v1" },
    createdAt: iso(m.createdAt),
    updatedAt: iso(m.updatedAt),
  });
}

const index = { app: "lakymaps", version: 1, projects, media };
// L'index doit être le premier fichier de l'archive.
writeFileSync(args.sortie, zipSync({ "lakymaps-index.json": strToU8(JSON.stringify(index)), ...files }));
console.log(`${projects.length} projet(s) et ${media.length} média(s) convertis dans « ${args.sortie} ».`);
if (missing > 0) console.log(`${missing} fichier(s) absent(s) du dossier des photos ont été ignorés.`);
