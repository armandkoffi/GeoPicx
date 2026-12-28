import {
  Camera, ChevronLeft, Download, EllipsisVertical, ExternalLink, FileText, Film, Globe, Images, ImagePlus, Layers, Map, MapPin, MapPinOff,
  Pencil, Star, Trash2,
} from "lucide-react";
import { useCallback, useMemo, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { BulkBar } from "@/components/BulkBar";
import { MediaImage } from "@/components/MediaImage";
import { ProjectForm } from "@/components/ProjectForm";
import {
  Dialog, DirectionArrow, EmptyState, FloatingMenu, PageLoader, SelectDot, Spinner, confirmAction, downloadBlob, toast, toastError, type MenuItem,
} from "@/components/ui";
import { useProject, useProjectMedia } from "@/hooks/useData";
import { displayKind, getBlob } from "@/lib/blobs";
import { fileStamp, formatDateTime, formatDay, formatDuration, groupBy, plural, safeName } from "@/lib/format";
import { deleteMedia, deleteProject, setProjectCover, updateProject } from "@/lib/media";
import { buildReport } from "@/lib/report";
import { getSettings, updateSettings } from "@/lib/settings";
import { buildKml, buildShapefile } from "@/lib/shapefile";
import type { Media, Project } from "@/lib/types";

export default function ProjectPage() {
  const { id } = useParams();
  const project = useProject(id);
  const media = useProjectMedia(id);
  if (project === undefined || media === undefined) return <PageLoader />;
  if (project === null) {
    return (
      <EmptyState icon={<Images />} title="Projet introuvable" action={<Link to="/projets" className="btn btn-primary">Voir mes projets</Link>}>
        Il a peut-être été supprimé depuis un autre appareil.
      </EmptyState>
    );
  }
  return <ProjectView key={project.id} project={project} media={media} />;
}

function ProjectView({ project, media }: { project: Project; media: Media[] }) {
  const navigate = useNavigate();
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [menu, setMenu] = useState<{ x: number; y: number; items: MenuItem[] } | null>(null);
  const [editing, setEditing] = useState(false);
  const [reporting, setReporting] = useState(false);
  const closeMenu = useCallback(() => setMenu(null), []);

  const days = useMemo(() => [...groupBy(media, (m) => formatDay(m.capturedAt))], [media]);
  const ids = useMemo(() => media.filter((m) => selected.has(m.id)).map((m) => m.id), [media, selected]);
  const located = media.filter((m) => m.latitude !== null).length;

  const toggle = (id: string) =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (!next.delete(id)) next.add(id);
      return next;
    });

  async function exportFile(build: () => Promise<Blob | null> | Blob | null, extension: string) {
    try {
      const blob = await build();
      if (!blob) return toast("Aucun média de ce projet n'a de position GPS.", "error");
      downloadBlob(blob, `${safeName(project.name)}.${extension}`);
    } catch (err) {
      toastError(err);
    }
  }

  async function removeProject() {
    const ok = await confirmAction({
      title: "Supprimer ce projet ?",
      message: media.length > 0
        ? `« ${project.name} » et ses ${plural(media.length, "photo ou vidéo", "photos et vidéos")} seront supprimés sur tous vos appareils et dans votre cloud.`
        : `« ${project.name} » sera supprimé.`,
      action: "Supprimer",
      danger: true,
    });
    if (!ok) return;
    await deleteProject(project.id).then(() => navigate("/projets"), toastError);
  }

  async function removeOne(item: Media) {
    const ok = await confirmAction({
      title: item.type === "video" ? "Supprimer cette vidéo ?" : "Supprimer cette photo ?",
      message: "La suppression s'applique à tous vos appareils et à votre cloud.",
      action: "Supprimer",
      danger: true,
    });
    if (ok) await deleteMedia([item.id]).catch(toastError);
  }

  const mediaMenu = (item: Media): MenuItem[] => [
    { label: "Ouvrir et modifier", icon: <Pencil className="size-4" />, onClick: () => navigate(`/media/${item.id}`) },
    {
      label: "Télécharger",
      icon: <Download className="size-4" />,
      onClick: () =>
        void getBlob(item, displayKind(item))
          .then((blob) => downloadBlob(blob, `${safeName(project.name)}_${fileStamp(item.capturedAt)}.${item.ext}`))
          .catch(toastError),
    },
    ...(item.type === "photo"
      ? [{
          label: "Utiliser comme couverture",
          icon: <Star className="size-4" />,
          onClick: () =>
            void getBlob(item, "original").then((b) => setProjectCover(project.id, b)).then(() => toast("Couverture mise à jour."), toastError),
        }]
      : []),
    { label: "Supprimer", icon: <Trash2 className="size-4" />, danger: true, onClick: () => void removeOne(item) },
  ];

  const projectMenu: MenuItem[] = [
    { label: "Modifier le projet", icon: <Pencil className="size-4" />, onClick: () => setEditing(true) },
    { label: "Export QGIS (Shapefile)", icon: <Layers className="size-4" />, onClick: () => void exportFile(() => buildShapefile(project.name, media), "shp.zip") },
    {
      label: "Export Google Earth (KML)",
      icon: <Globe className="size-4" />,
      onClick: () =>
        void exportFile(() => buildKml(project.name, media, (m) => `${m.type === "video" ? "Vidéo" : "Photo"} du ${formatDateTime(m.capturedAt)}`), "kml"),
    },
    { label: "Supprimer le projet", icon: <Trash2 className="size-4" />, danger: true, onClick: () => void removeProject() },
  ];

  const openMenu = (e: React.MouseEvent, items: MenuItem[]) => {
    e.preventDefault();
    e.stopPropagation();
    // Ouverture au clavier : pas de position de souris.
    const rect = e.currentTarget.getBoundingClientRect();
    setMenu({ x: e.clientX || rect.left, y: e.clientY || rect.bottom, items });
  };

  return (
    <>
      <Link to="/projets" className="-ml-1 mb-3 inline-flex items-center gap-1 text-sm font-semibold text-link hover:underline">
        <ChevronLeft className="size-4" />
        Projets
      </Link>

      <div className="mb-7 flex flex-wrap items-start justify-between gap-x-6 gap-y-4">
        <div className="min-w-0 max-w-2xl">
          <h1 className="text-3xl [overflow-wrap:anywhere]">{project.name}</h1>
          {project.address && (
            <p className="mt-1.5 flex items-center gap-1.5 text-muted"><MapPin className="size-4 shrink-0" />{project.address}</p>
          )}
          {project.description && <p className="mt-2 whitespace-pre-line">{project.description}</p>}
          {project.folderUrl && /^https?:/i.test(project.folderUrl) && (
            <a href={project.folderUrl} target="_blank" rel="noreferrer" className="mt-2 inline-flex items-center gap-1.5 text-sm font-semibold text-link hover:underline">
              <ExternalLink className="size-4" />Dossier du projet
            </a>
          )}
        </div>
        <div className="flex flex-wrap gap-2">
          <Link to={`/capture/${project.id}`} className="btn btn-accent"><Camera className="size-5" />Photographier</Link>
          {located > 0 && <Link to={`/carte?projet=${project.id}`} className="btn btn-ghost"><Map className="size-5" />Carte</Link>}
          {media.length > 0 && <button className="btn btn-ghost" onClick={() => setReporting(true)}><FileText className="size-5" />Rapport</button>}
          <button className="icon-btn border border-line bg-card text-ink hover:bg-soft !size-11 !rounded-xl" onClick={(e) => openMenu(e, projectMenu)} aria-label="Plus d'actions" aria-haspopup="menu">
            <EllipsisVertical className="size-5" />
          </button>
        </div>
      </div>

      {media.length === 0 ? (
        <EmptyState
          icon={<Camera />}
          title="Pas encore de photo"
          action={
            <div className="flex flex-wrap justify-center gap-2">
              <Link to={`/capture/${project.id}`} className="btn btn-accent"><Camera className="size-5" />Prendre une photo</Link>
              <Link to={`/capture/${project.id}?mode=import`} className="btn btn-ghost"><ImagePlus className="size-5" />Importer</Link>
            </div>
          }
        >
          Photographiez le site avec votre téléphone, ou importez des photos existantes : leur position GPS est lue automatiquement.
        </EmptyState>
      ) : (
        <div className={`space-y-7 ${ids.length > 0 ? "pb-28" : ""}`}>
          {days.map(([day, items]) => (
            <section key={day} aria-label={day}>
              <h2 className="mb-2.5 text-base">
                {day} <span className="font-sans text-sm font-normal text-muted">{plural(items.length, "média")}</span>
              </h2>
              <ul className="grid grid-cols-3 gap-1.5 sm:grid-cols-4 sm:gap-2.5 lg:grid-cols-6">
                {items.map((item) => {
                  const isSelected = selected.has(item.id);
                  return (
                    <li key={item.id} className={`group relative overflow-hidden rounded-xl bg-soft ${isSelected ? "ring-3 ring-accent-500" : ""}`}>
                      <SelectDot selected={isSelected} onToggle={() => toggle(item.id)} label={`Sélectionner le média du ${formatDateTime(item.capturedAt)}`} />
                      <Link
                        to={`/media/${item.id}`}
                        onClick={(e) => {
                          // En mode sélection, un appui n'importe où sélectionne.
                          if (selected.size > 0) (e.preventDefault(), toggle(item.id));
                        }}
                        onContextMenu={(e) => openMenu(e, mediaMenu(item))}
                        className="block [-webkit-touch-callout:none]"
                      >
                        <MediaImage
                          owner={item}
                          kind="thumb"
                          alt={item.note || item.address || `${item.type === "video" ? "Vidéo" : "Photo"} du ${formatDateTime(item.capturedAt)}`}
                          className="aspect-square w-full object-cover transition group-hover:brightness-90"
                        />
                        <span className="pointer-events-none absolute inset-x-1.5 bottom-1.5 flex items-center gap-1 text-white [&>span]:flex [&>span]:h-6 [&>span]:items-center [&>span]:gap-1 [&>span]:rounded-full [&>span]:bg-black/60 [&>span]:px-1.5 [&>span]:text-xs [&>span]:font-semibold">
                          {item.type === "video" && <span><Film className="size-3.5" />{item.duration ? formatDuration(item.duration) : ""}</span>}
                          {item.latitude === null && <span title="Sans position GPS"><MapPinOff className="size-3.5 text-accent-300" /></span>}
                          {item.direction !== null && <span title="Direction de prise de vue"><DirectionArrow degrees={item.direction} /></span>}
                        </span>
                      </Link>
                      <button
                        onClick={(e) => openMenu(e, mediaMenu(item))}
                        aria-label="Actions sur ce média"
                        aria-haspopup="menu"
                        className="absolute right-1 top-1 hidden size-8 items-center justify-center rounded-full bg-black/45 text-white hover:bg-black/70 focus-visible:flex group-hover:flex"
                      >
                        <EllipsisVertical className="size-4" />
                      </button>
                    </li>
                  );
                })}
              </ul>
            </section>
          ))}
        </div>
      )}

      {ids.length > 0 && (
        <BulkBar
          ids={ids}
          total={media.length}
          projectId={project.id}
          onSelectAll={() => setSelected(new Set(media.map((m) => m.id)))}
          onDone={() => setSelected(new Set())}
          className="fixed inset-x-0 bottom-20 md:bottom-6"
        />
      )}
      {menu && <FloatingMenu {...menu} onClose={closeMenu} />}
      {reporting && <ReportDialog project={project} media={media} onClose={() => setReporting(false)} />}
      {editing && (
        <ProjectForm
          project={project}
          onClose={() => setEditing(false)}
          onSubmit={async (values, cover) => {
            if (cover !== undefined) await setProjectCover(project.id, cover);
            const renamed = values.name !== project.name && media.some((m) => m.type === "photo");
            if (renamed) toast("Mise à jour du nom sur les photos…", "info");
            // Sans attendre : le bandeau de chaque photo est refait en arrière-plan.
            void updateProject(project.id, values).then((failures) => {
              if (failures > 0) toast(`${plural(failures, "photo garde", "photos gardent")} l'ancien nom (original non disponible hors ligne).`, "error");
              else if (renamed) toast("Photos mises à jour.");
            }, toastError);
          }}
        />
      )}
    </>
  );
}

function ReportDialog({ project, media, onClose }: { project: Project; media: Media[]; onClose: () => void }) {
  const [perPage, setPerPage] = useState<1 | 2>(2);
  const [includeVideos, setIncludeVideos] = useState(true);
  const [company, setCompany] = useState(getSettings().company);
  const [progress, setProgress] = useState<string | null>(null);
  const hasVideos = media.some((m) => m.type === "video");

  async function generate() {
    updateSettings({ company: company.trim() });
    setProgress("Préparation…");
    try {
      const { blob, missing } = await buildReport(project, media, { perPage, company: company.trim(), includeVideos }, (done, total) =>
        setProgress(`Page ${done} sur ${total}…`),
      );
      downloadBlob(blob, `Rapport ${safeName(project.name)}.pdf`);
      if (missing > 0) toast(`${plural(missing, "média absent", "médias absents")} du rapport (non disponible hors ligne).`, "error");
      onClose();
    } catch (err) {
      toastError(err);
      setProgress(null);
    }
  }

  return (
    <Dialog
      title="Rapport PDF"
      onClose={onClose}
      footer={
        <button className="btn btn-primary" onClick={generate} disabled={progress !== null}>
          {progress ? <Spinner className="size-4" /> : <Download className="size-4" />}
          {progress ?? "Créer le rapport"}
        </button>
      }
    >
      <fieldset className="mb-4">
        <legend className="label">Mise en page</legend>
        <div className="grid grid-cols-2 gap-2">
          {([2, 1] as const).map((n) => (
            <label key={n} className={`flex cursor-pointer items-center gap-2 rounded-xl border px-3 py-2.5 font-semibold ${perPage === n ? "border-brand-500 bg-soft text-ink" : "border-line"}`}>
              <input type="radio" name="perPage" checked={perPage === n} onChange={() => setPerPage(n)} className="accent-brand-600" />
              {plural(n, "photo")} par page
            </label>
          ))}
        </div>
      </fieldset>
      <label className="label" htmlFor="r-company">Nom ou société, en page de garde</label>
      <input id="r-company" className="field" value={company} maxLength={100} onChange={(e) => setCompany(e.target.value)} />
      {hasVideos && (
        <label className="mt-4 flex items-center gap-2.5 text-[15px]">
          <input type="checkbox" checked={includeVideos} onChange={(e) => setIncludeVideos(e.target.checked)} className="size-4.5 accent-brand-600" />
          Inclure les vidéos (image d'aperçu)
        </label>
      )}
    </Dialog>
  );
}
