import { Camera, ChevronLeft, ImagePlus, Video } from "lucide-react";
import { useEffect } from "react";
import { Link, Navigate, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { CameraCapture } from "@/components/CameraCapture";
import { ImportMedia } from "@/components/ImportMedia";
import { ProjectPicker } from "@/components/ProjectPicker";
import { PageLoader } from "@/components/ui";
import { useProject, useProjects } from "@/hooks/useData";
import { getSettings, updateSettings } from "@/lib/settings";

const MODES = [
  { id: "photo", label: "Photo", icon: Camera },
  { id: "video", label: "Vidéo", icon: Video },
  { id: "import", label: "Importer", icon: ImagePlus },
] as const;
type Mode = (typeof MODES)[number]["id"];

export default function CapturePage() {
  const { id } = useParams();
  return id ? <CaptureView key={id} projectId={id} /> : <ChooseProject />;
}

/** Bouton « Photo » hors d'un projet : reprend le dernier projet utilisé. */
function ChooseProject() {
  const projects = useProjects();
  const navigate = useNavigate();
  if (!projects) return <PageLoader />;
  const last = projects.find((p) => p.id === getSettings().lastProjectId) ?? (projects.length === 1 ? projects[0] : null);
  if (last) return <Navigate to={`/capture/${last.id}`} replace />;
  return (
    <div className="mx-auto max-w-md">
      <h1 className="text-2xl">Dans quel projet ?</h1>
      <p className="mb-5 mt-1 text-muted">Les photos sont rangées par projet ou par site.</p>
      <ProjectPicker value="" onChange={(id) => navigate(`/capture/${id}`)} />
    </div>
  );
}

function CaptureView({ projectId }: { projectId: string }) {
  const project = useProject(projectId);
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const mode: Mode = MODES.find((m) => m.id === params.get("mode"))?.id ?? "photo";

  useEffect(() => {
    if (project) updateSettings({ lastProjectId: project.id });
  }, [project]);

  if (project === undefined) return <PageLoader />;
  if (project === null) return <Navigate to="/capture" replace />;
  const isCamera = mode !== "import";

  return (
    <div className={`fixed inset-0 z-50 flex flex-col ${isCamera ? "bg-[#050b0f]" : "overflow-y-auto bg-page"}`}>
      <div className={`flex shrink-0 items-center gap-2 px-2 pb-2 pt-[max(0.5rem,env(safe-area-inset-top))] ${isCamera ? "text-white" : "text-ink"}`}>
        <Link to={`/projet/${projectId}`} className="icon-btn" aria-label="Retour au projet"><ChevronLeft className="size-6" /></Link>
        <div className="min-w-0 flex-1 [&_select]:!border-0 [&_select]:!bg-transparent [&_select]:!px-1 [&_select]:font-bold [&_select]:!text-inherit [&_option]:text-black">
          <ProjectPicker value={projectId} onChange={(id) => navigate(`/capture/${id}?mode=${mode}`, { replace: true })} />
        </div>
      </div>
      <div role="tablist" aria-label="Mode" className={`mx-auto mb-2 flex shrink-0 gap-1 rounded-full p-1 ${isCamera ? "bg-white/10 text-white" : "bg-soft"}`}>
        {MODES.map(({ id, label, icon: Icon }) => (
          <button
            key={id}
            role="tab"
            aria-selected={mode === id}
            onClick={() => setParams({ mode: id }, { replace: true })}
            className={`flex min-h-10 items-center gap-1.5 rounded-full px-4 text-sm font-semibold ${mode === id ? "bg-accent-500 text-[#2b1700]" : ""}`}
          >
            <Icon className="size-4" />
            {label}
          </button>
        ))}
      </div>
      {mode === "import" ? <ImportMedia projectId={projectId} /> : <CameraCapture key={mode} projectId={projectId} mode={mode} />}
    </div>
  );
}
