import { useLiveQuery } from "dexie-react-hooks";
import { db } from "@/lib/db";
import { projectMedia } from "@/lib/media";
import type { Media, Project } from "@/lib/types";

const byName = (a: Project, b: Project) => a.name.localeCompare(b.name, "fr", { numeric: true });

/** Ces lectures se mettent à jour toutes seules quand la base change.
 * undefined = chargement en cours, null = introuvable. */
export const useProjects = (): Project[] | undefined =>
  useLiveQuery(async () => (await db.projects.toArray()).filter((p) => !p.deleted).sort(byName));

export const useProject = (id: string | undefined): Project | null | undefined =>
  useLiveQuery(async () => {
    const project = id ? await db.projects.get(id) : null;
    return project && !project.deleted ? project : null;
  }, [id]);

export const useProjectMedia = (id: string | undefined): Media[] | undefined =>
  useLiveQuery(() => (id ? projectMedia(id) : []), [id]);

export const useAllMedia = (): Media[] | undefined =>
  useLiveQuery(async () => (await db.media.toArray()).filter((m) => !m.deleted));

export const useMedia = (id: string | undefined): Media | null | undefined =>
  useLiveQuery(async () => {
    const media = id ? await db.media.get(id) : null;
    return media && !media.deleted ? media : null;
  }, [id]);
