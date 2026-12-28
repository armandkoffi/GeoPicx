import { ArrowDownUp, FolderPlus, FolderKanban, MapPin, Plus, Search, Trash2 } from "lucide-react";
import { useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { MediaImage } from "@/components/MediaImage";
import { ProjectForm } from "@/components/ProjectForm";
import { EmptyState, PageLoader, SelectDot, confirmAction, toast, toastError } from "@/components/ui";
import { useAllMedia, useProjects } from "@/hooks/useData";
import { formatDate, groupBy, plural } from "@/lib/format";
import { createProject, deleteProject, setProjectCover } from "@/lib/media";
import type { Media, Project } from "@/lib/types";

const SORTS = {
  recent: "Activité récente",
  name: "Nom (A à Z)",
  created: "Date de création",
  count: "Nombre de médias",
} as const;
type Sort = keyof typeof SORTS;
type Row = { project: Project; count: number; cover: Media | null; lastActivity: string };

export function ProjectsPage() {
  const projects = useProjects();
  const media = useAllMedia();
  const navigate = useNavigate();
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState<Sort>("recent");
  const [creating, setCreating] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(new Set());

  const rows = useMemo<Row[]>(() => {
    if (!projects || !media) return [];
    const groups = groupBy(media, (m) => m.projectId);
    const needle = query.trim().toLowerCase();
    return projects
      .filter((p) => !needle || `${p.name} ${p.address ?? ""} ${p.description ?? ""}`.toLowerCase().includes(needle))
      .map((project) => {
        const items = groups.get(project.id) ?? [];
        // Certaines vidéos n'ont pas d'image d'aperçu : une photo est préférée.
        const illustrated = items.filter((m) => m.revs.thumb);
        const latest = (illustrated.length > 0 ? illustrated : items).reduce<Media | null>((a, b) => (!a || b.capturedAt > a.capturedAt ? b : a), null);
        const lastAdded = items.reduce((max, m) => (m.createdAt > max ? m.createdAt : max), project.createdAt);
        return { project, count: items.length, cover: latest, lastActivity: lastAdded };
      })
      .sort((a, b) => {
        if (sort === "created") return b.project.createdAt.localeCompare(a.project.createdAt);
        if (sort === "count") return b.count - a.count;
        if (sort === "recent") return b.lastActivity.localeCompare(a.lastActivity);
        return 0; // déjà trié par nom
      });
  }, [projects, media, query, sort]);

  if (!projects || !media) return <PageLoader />;

  const toggle = (id: string) =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (!next.delete(id)) next.add(id);
      return next;
    });

  async function removeSelected() {
    const ids = [...selected];
    const count = media!.filter((m) => selected.has(m.projectId)).length;
    const ok = await confirmAction({
      title: `Supprimer ${plural(ids.length, "projet")} ?`,
      message: count > 0
        ? `${plural(count, "photo ou vidéo", "photos et vidéos")} seront aussi supprimées, sur tous vos appareils.`
        : "Ces projets sont vides.",
      action: "Supprimer",
      danger: true,
    });
    if (!ok) return;
    try {
      for (const id of ids) await deleteProject(id);
      setSelected(new Set());
      toast(`${plural(ids.length, "projet supprimé", "projets supprimés")}.`);
    } catch (err) {
      toastError(err);
    }
  }

  return (
    <>
      <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-3xl">Projets</h1>
          {projects.length > 0 && (
            <p className="mt-1 text-muted">
              {plural(projects.length, "projet")}, {plural(media.length, "photo ou vidéo", "photos et vidéos")}
            </p>
          )}
        </div>
        <button className="btn btn-primary" onClick={() => setCreating(true)}>
          <Plus className="size-5" />
          Nouveau projet
        </button>
      </div>

      {projects.length === 0 ? (
        <EmptyState
          icon={<FolderPlus />}
          title="Créez votre premier projet"
          action={<button className="btn btn-accent" onClick={() => setCreating(true)}>Créer un projet</button>}
        >
          Un projet regroupe les photos d'un même site. Il vous suffit d'un nom pour commencer à photographier.
        </EmptyState>
      ) : (
        <>
          <div className="mb-5 flex gap-2">
            <label className="relative flex-1">
              <span className="sr-only">Rechercher un projet</span>
              <Search className="pointer-events-none absolute left-3.5 top-1/2 size-4.5 -translate-y-1/2 text-muted" />
              <input value={query} onChange={(e) => setQuery(e.target.value)} type="search" placeholder="Rechercher un projet" className="field pl-10" />
            </label>
            <label className="relative">
              <span className="sr-only">Trier les projets</span>
              <ArrowDownUp className="pointer-events-none absolute left-3.5 top-1/2 size-4.5 -translate-y-1/2 text-muted" />
              <select value={sort} onChange={(e) => setSort(e.target.value as Sort)} className="field w-12 pl-10 text-transparent sm:w-auto sm:text-ink [&>option]:text-ink">
                {Object.entries(SORTS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
              </select>
            </label>
          </div>

          {rows.length === 0 ? (
            <p className="py-16 text-center text-muted">Aucun projet ne correspond à « {query} ».</p>
          ) : (
            <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {rows.map(({ project, count, cover, lastActivity }) => (
                <li key={project.id} className="relative">
                  <SelectDot selected={selected.has(project.id)} onToggle={() => toggle(project.id)} label={`Sélectionner ${project.name}`} />
                  <Link
                    to={`/projet/${project.id}`}
                    className={`card group block overflow-hidden transition hover:border-brand-400 ${selected.has(project.id) ? "ring-3 ring-accent-500" : ""}`}
                  >
                    <div className="aspect-[16/9] overflow-hidden bg-soft">
                      {project.coverRev || cover ? (
                        <MediaImage
                          owner={project.coverRev ? project : (cover as Media)}
                          kind={project.coverRev ? "cover" : "thumb"}
                          alt=""
                          className="size-full object-cover transition duration-300 group-hover:scale-[1.03]"
                        />
                      ) : (
                        <div className="flex size-full items-center justify-center text-muted/50"><FolderKanban className="size-10" /></div>
                      )}
                    </div>
                    <div className="p-4">
                      <h2 className="truncate text-lg">{project.name}</h2>
                      {project.address && (
                        <p className="mt-0.5 flex items-center gap-1.5 text-sm text-muted">
                          <MapPin className="size-3.5 shrink-0" />
                          <span className="truncate">{project.address}</span>
                        </p>
                      )}
                      <p className="mt-2 text-sm font-semibold text-body">
                        {count === 0 ? "Aucune photo" : plural(count, "média")}
                        <span className="font-normal text-muted"> · {formatDate(lastActivity)}</span>
                      </p>
                    </div>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </>
      )}

      {selected.size > 0 && (
        <div className="fixed inset-x-0 bottom-20 z-40 mx-auto flex w-fit animate-rise items-center gap-2 rounded-2xl border border-line bg-card p-2 pl-4 shadow-xl md:bottom-6">
          <span className="text-sm font-semibold text-ink">{plural(selected.size, "sélectionné")}</span>
          <button className="btn btn-ghost btn-sm" onClick={() => setSelected(new Set())}>Annuler</button>
          <button className="btn btn-danger btn-sm" onClick={removeSelected}><Trash2 className="size-4" />Supprimer</button>
        </div>
      )}

      {creating && (
        <ProjectForm
          onClose={() => setCreating(false)}
          onSubmit={async (values, cover) => {
            const project = await createProject(values);
            if (cover) await setProjectCover(project.id, cover);
            navigate(`/projet/${project.id}`);
          }}
        />
      )}
    </>
  );
}
