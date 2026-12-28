import {
  ChevronLeft, ChevronRight, Crop, Download, ImageUp, Images, MapPinned, RotateCcw, RotateCw, Save, Trash2, Undo2,
} from "lucide-react";
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import Cropper, { type Area } from "react-easy-crop";
import "react-easy-crop/react-easy-crop.css";
import { Link, useNavigate, useParams } from "react-router-dom";
import { ProjectPicker } from "@/components/ProjectPicker";
import { ZoomableImage } from "@/components/ZoomableImage";
import { DirectionArrow, EmptyState, PageLoader, Spinner, confirmAction, downloadBlob, toast, toastError } from "@/components/ui";
import { useMedia, useProject, useProjectMedia } from "@/hooks/useData";
import { displayKind, getBlob, useBlobUrl } from "@/lib/blobs";
import { compassLabel, parseCoordsInput } from "@/lib/geo";
import { fileStamp, formatDateTime, formatDuration, safeName } from "@/lib/format";
import { deleteMedia, replaceMediaFile, updateMedia, type MediaPatch } from "@/lib/media";
import type { CropData, LatLng, Media, Project } from "@/lib/types";

const PositionMap = lazy(() => import("@/components/PositionMap"));

export default function MediaPage() {
  const { id } = useParams();
  const media = useMedia(id);
  const project = useProject(media?.projectId);
  if (media === undefined || (media && !project)) return <PageLoader />;
  if (!media || !project) {
    return (
      <EmptyState icon={<Images />} title="Photo introuvable" action={<Link to="/projets" className="btn btn-primary">Voir mes projets</Link>}>
        Elle a peut-être été supprimée depuis un autre appareil.
      </EmptyState>
    );
  }
  return <Editor key={media.id} media={media} project={project} />;
}

type Draft = {
  note: string;
  address: string;
  projectId: string;
  position: LatLng | null;
  direction: string;
  capturedAt: string;
};

/** Valeur d'un champ date-heure, à l'heure locale. */
const toLocalInput = (iso: string) => {
  const d = new Date(iso);
  return new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
};
const draftOf = (m: Media): Draft => ({
  note: m.note ?? "",
  address: m.address ?? "",
  projectId: m.projectId,
  position: m.latitude !== null && m.longitude !== null ? { latitude: m.latitude, longitude: m.longitude } : null,
  direction: m.direction === null ? "" : String(Math.round(m.direction)),
  capturedAt: toLocalInput(m.capturedAt),
});
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

function Editor({ media, project }: { media: Media; project: Project }) {
  const navigate = useNavigate();
  const isVideo = media.type === "video";
  const view = useBlobUrl(media, displayKind(media));
  const siblings = useProjectMedia(media.projectId);
  const [cropping, setCropping] = useState(false);
  const [busy, setBusy] = useState(false);
  const replaceRef = useRef<HTMLInputElement>(null);

  const saved = useMemo(() => draftOf(media), [media]);
  const [draft, setDraft] = useState(saved);
  const [history, setHistory] = useState<Draft[]>([]);
  const editingField = useRef<string | null>(null);
  const dirty = !same(draft, saved);

  // Une valeur mise à jour ailleurs (adresse trouvée, synchronisation) est
  // reprise, sauf dans les champs que l'utilisateur est en train de modifier.
  const lastSaved = useRef(saved);
  useEffect(() => {
    // Lu avant setDraft : React exécute la fonction de mise à jour plus tard.
    const before = lastSaved.current;
    lastSaved.current = saved;
    setDraft((d) => {
      const keep = (Object.keys(d) as (keyof Draft)[]).filter((k) => !same(d[k], before[k]));
      return { ...saved, ...Object.fromEntries(keep.map((k) => [k, d[k]])) };
    });
  }, [saved]);

  const change = useCallback((patch: Partial<Draft>, field?: string) => {
    setDraft((current) => {
      // Une saisie continue dans un même champ compte pour une seule étape.
      if (!field || editingField.current !== field) setHistory((h) => [...h.slice(-29), current]);
      editingField.current = field ?? null;
      return { ...current, ...patch };
    });
  }, []);
  const undo = useCallback(() => {
    editingField.current = null;
    setHistory((h) => {
      if (h.length > 0) setDraft(h[h.length - 1]);
      return h.slice(0, -1);
    });
  }, []);

  const index = siblings?.findIndex((m) => m.id === media.id) ?? -1;
  const previous = index > 0 ? siblings?.[index - 1] : undefined;
  const next = index >= 0 ? siblings?.[index + 1] : undefined;

  const leave = useCallback(
    async (to: string) => {
      if (dirty) {
        const ok = await confirmAction({ title: "Quitter sans enregistrer ?", message: "Vos modifications sur cette fiche seront perdues.", action: "Quitter", danger: true });
        if (!ok) return;
      }
      navigate(to);
    },
    [dirty, navigate],
  );

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const typing = /^(input|textarea|select)$/i.test(document.activeElement?.tagName ?? "");
      if (typing || cropping || document.querySelector("dialog[open]")) return;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") (e.preventDefault(), undo());
      if (e.key === "ArrowLeft" && previous) void leave(`/media/${previous.id}`);
      if (e.key === "ArrowRight" && next) void leave(`/media/${next.id}`);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [previous, next, leave, undo, cropping]);

  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  async function save() {
    const patch: MediaPatch = {};
    if (draft.note !== saved.note) patch.note = draft.note.trim() || null;
    if (draft.projectId !== saved.projectId) patch.projectId = draft.projectId;
    if (draft.direction !== saved.direction) patch.direction = draft.direction.trim() === "" ? null : ((Number(draft.direction) % 360) + 360) % 360;
    if (draft.capturedAt !== saved.capturedAt && draft.capturedAt) patch.capturedAt = new Date(draft.capturedAt).toISOString();
    if (!same(draft.position, saved.position)) {
      patch.latitude = draft.position?.latitude ?? null;
      patch.longitude = draft.position?.longitude ?? null;
      patch.accuracy = null; // la précision GPS ne vaut plus pour un point corrigé à la main
      patch.addressPending = draft.position !== null;
      if (draft.address === saved.address) (patch.address = null), (patch.country = null);
    }
    if (draft.address !== saved.address) (patch.address = draft.address.trim() || null), (patch.addressPending = false);
    setBusy(true);
    try {
      await updateMedia([media.id], patch);
      setHistory([]);
      toast("Modifications enregistrées.");
    } catch (err) {
      toastError(err);
    } finally {
      setBusy(false);
    }
  }

  async function run(task: () => Promise<unknown>, success?: string) {
    setBusy(true);
    try {
      await task();
      if (success) toast(success);
    } catch (err) {
      toastError(err);
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    const ok = await confirmAction({
      title: isVideo ? "Supprimer cette vidéo ?" : "Supprimer cette photo ?",
      message: "La suppression s'applique à tous vos appareils et à votre cloud.",
      action: "Supprimer",
      danger: true,
    });
    if (!ok) return;
    const target = next ?? previous;
    await run(() => deleteMedia([media.id]));
    navigate(target ? `/media/${target.id}` : `/projet/${media.projectId}`, { replace: true });
  }

  return (
    <div className="pb-20 md:pb-0">
      <div className="mb-3 flex items-center justify-between gap-3">
        <button onClick={() => void leave(`/projet/${media.projectId}`)} className="-ml-1 inline-flex min-w-0 items-center gap-1 text-sm font-semibold text-link hover:underline">
          <ChevronLeft className="size-4 shrink-0" />
          <span className="truncate">{project.name}</span>
        </button>
        {siblings && siblings.length > 1 && (
          <div className="flex shrink-0 items-center gap-1 text-sm text-muted">
            <button className="icon-btn hover:bg-soft" disabled={!previous} onClick={() => previous && void leave(`/media/${previous.id}`)} aria-label="Média précédent"><ChevronLeft className="size-5" /></button>
            <span className="tabular-nums">{index + 1} sur {siblings.length}</span>
            <button className="icon-btn hover:bg-soft" disabled={!next} onClick={() => next && void leave(`/media/${next.id}`)} aria-label="Média suivant"><ChevronRight className="size-5" /></button>
          </div>
        )}
      </div>

      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1.45fr)_minmax(0,1fr)]">
        <div className="lg:sticky lg:top-20">
          {cropping ? (
            <CropEditor
              media={media}
              onCancel={() => setCropping(false)}
              onApply={(crop) => run(() => updateMedia([media.id], { crop }), "Cadrage enregistré.").then(() => setCropping(false))}
            />
          ) : (
            <>
              <div className="relative h-[46vh] overflow-hidden rounded-2xl bg-[#050b0f] lg:h-[62vh]">
                {!view.url ? (
                  <div className="flex size-full items-center justify-center px-8 text-center text-white/80">{view.error ?? <Spinner className="size-8" />}</div>
                ) : isVideo ? (
                  <video src={view.url} controls playsInline className="size-full object-contain" />
                ) : (
                  <ZoomableImage key={view.url} src={view.url} alt={media.note || media.address || `Photo du ${formatDateTime(media.capturedAt)}`} />
                )}
              </div>
              <div className="mt-3 flex flex-wrap items-center gap-2">
                {!isVideo && <button className="btn btn-ghost btn-sm" onClick={() => setCropping(true)} disabled={busy}><Crop className="size-4" />Recadrer</button>}
                <button
                  className="btn btn-ghost btn-sm"
                  disabled={busy}
                  onClick={() => run(async () => downloadBlob(await getBlob(media, displayKind(media)), `${safeName(project.name)}_${fileStamp(media.capturedAt)}.${media.ext}`))}
                >
                  <Download className="size-4" />Télécharger
                </button>
                <button className="btn btn-ghost btn-sm" onClick={() => replaceRef.current?.click()} disabled={busy}><ImageUp className="size-4" />Remplacer</button>
                <button className="btn btn-danger btn-sm" onClick={remove} disabled={busy}><Trash2 className="size-4" />Supprimer</button>
                {media.duration ? <span className="ml-auto text-sm text-muted">Durée {formatDuration(media.duration)}</span> : null}
              </div>
              <input
                ref={replaceRef}
                type="file"
                accept={isVideo ? "video/*" : "image/*"}
                className="hidden"
                onChange={async (e) => {
                  const file = e.target.files?.[0];
                  e.target.value = "";
                  if (!file) return;
                  const ok = await confirmAction({
                    title: isVideo ? "Remplacer la vidéo ?" : "Remplacer la photo ?",
                    message: "Le fichier actuel sera perdu. La position, la date et le commentaire sont conservés.",
                    action: "Remplacer",
                    danger: true,
                  });
                  if (ok) void run(() => replaceMediaFile(media.id, file), "Fichier remplacé.");
                }}
              />
            </>
          )}
        </div>

        <form
          className="space-y-5"
          onSubmit={(e) => {
            e.preventDefault();
            void save();
          }}
        >
          <div>
            <label className="label" htmlFor="m-note">Commentaire</label>
            <textarea id="m-note" rows={3} maxLength={1000} className="field" value={draft.note} onChange={(e) => change({ note: e.target.value }, "note")} />
          </div>
          <div>
            <label className="label" htmlFor="m-address">Adresse</label>
            <textarea
              id="m-address" rows={2} maxLength={400} className="field" value={draft.address}
              placeholder={media.addressPending ? "Recherche dès que le réseau sera disponible" : "Aucune adresse"}
              onChange={(e) => change({ address: e.target.value }, "address")}
            />
          </div>
          <div className="grid grid-cols-[1.5fr_1fr] gap-3">
            <div>
              <label className="label" htmlFor="m-date">Date et heure</label>
              <input id="m-date" type="datetime-local" className="field" value={draft.capturedAt} onChange={(e) => change({ capturedAt: e.target.value }, "date")} />
            </div>
            <div>
              <label className="label" htmlFor="m-direction">Direction (°)</label>
              <input id="m-direction" type="number" min={0} max={360} step={1} className="field" value={draft.direction} onChange={(e) => change({ direction: e.target.value }, "direction")} />
            </div>
          </div>
          {draft.direction !== "" && (
            <p className="-mt-3 flex items-center gap-2 text-sm text-muted">
              <DirectionArrow degrees={Number(draft.direction)} className="size-4 text-accent-500" />
              Photo prise vers : {compassLabel(Number(draft.direction))}
            </p>
          )}
          <div>
            <span className="label">Projet</span>
            <ProjectPicker value={draft.projectId} onChange={(id) => change({ projectId: id })} />
          </div>
          <PositionField position={draft.position} onChange={(position) => change({ position })} />

          <div className="sticky bottom-16 -mx-4 flex gap-2 border-t border-line bg-page px-4 py-3 md:bottom-0 md:mx-0 md:px-0">
            <button type="button" className="btn btn-ghost" onClick={undo} disabled={history.length === 0} title="Annuler la dernière modification (Ctrl+Z)">
              <Undo2 className="size-5" /><span className="sr-only sm:not-sr-only">Annuler</span>
            </button>
            <button type="submit" className="btn btn-primary flex-1" disabled={!dirty || busy}>
              {busy ? <Spinner className="size-5" /> : <Save className="size-5" />}
              {dirty || busy ? "Enregistrer" : "Enregistré"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

const FRANCE: LatLng = { latitude: 46.6, longitude: 2.5 };

function PositionField({ position, onChange }: { position: LatLng | null; onChange: (p: LatLng | null) => void }) {
  const [text, setText] = useState("");
  const [open, setOpen] = useState(false);
  const parsed = parseCoordsInput(text);
  const apply = () => parsed && (onChange(parsed), setText(""));

  return (
    <div>
      <span className="label flex items-center justify-between">
        Position
        {position && <span className="font-mono text-xs font-normal text-muted">{position.latitude.toFixed(6)}, {position.longitude.toFixed(6)}</span>}
      </span>
      {position || open ? (
        <>
          <Suspense fallback={<div className="flex h-72 items-center justify-center rounded-xl bg-soft text-muted"><Spinner /></div>}>
            <PositionMap position={position ?? FRANCE} zoom={position ? 18 : 5} onChange={onChange} />
          </Suspense>
          <p className="my-2 text-sm text-muted">Faites glisser le repère orange, touchez la carte, ou collez des coordonnées.</p>
        </>
      ) : (
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2 rounded-xl bg-soft p-3 text-sm">
          Aucune position enregistrée.
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => setOpen(true)}><MapPinned className="size-4" />Placer sur la carte</button>
        </div>
      )}
      <div className="flex gap-2">
        <input
          className="field" aria-label="Coordonnées GPS" placeholder="48.858370, 2.294481" value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") (e.preventDefault(), apply());
          }}
        />
        <button type="button" className="btn btn-ghost" onClick={apply} disabled={!parsed}>Appliquer</button>
      </div>
      {text.trim() && !parsed && <p className="mt-1.5 text-sm text-danger">Format attendu : latitude, longitude. Exemple : 48.858370, 2.294481</p>}
    </div>
  );
}

function CropEditor({ media, onCancel, onApply }: { media: Media; onCancel: () => void; onApply: (crop: CropData | null) => Promise<void> }) {
  const { url, error } = useBlobUrl(media, "original");
  const [crop, setCrop] = useState({ x: 0, y: 0 });
  const [zoom, setZoom] = useState(1);
  const [rotation, setRotation] = useState(media.crop?.rotation ?? 0);
  const [natural, setNatural] = useState(4 / 3);
  const initial = media.crop;
  const [aspect, setAspect] = useState<number | null>(initial ? initial.width / initial.height : null);
  const [area, setArea] = useState<Area | null>(null);
  const [saving, setSaving] = useState(false);

  const turned = Math.round(rotation / 90) % 2 !== 0;
  const ratios = [
    { label: "Original", value: null },
    { label: "Carré", value: 1 },
    { label: "4:3", value: 4 / 3 },
    { label: "3:4", value: 3 / 4 },
    { label: "16:9", value: 16 / 9 },
  ];

  if (!url) return <div className="flex h-[46vh] items-center justify-center rounded-2xl bg-soft px-8 text-center text-muted">{error ?? <Spinner />}</div>;

  return (
    <div>
      <div className="relative h-[46vh] overflow-hidden rounded-2xl bg-[#050b0f] lg:h-[56vh]">
        <Cropper
          image={url}
          crop={crop}
          zoom={zoom}
          maxZoom={6}
          rotation={rotation}
          aspect={aspect ?? (turned ? 1 / natural : natural)}
          initialCroppedAreaPixels={initial ? { x: initial.x, y: initial.y, width: initial.width, height: initial.height } : undefined}
          onCropChange={setCrop}
          onZoomChange={setZoom}
          onRotationChange={setRotation}
          onCropComplete={(_, pixels) => setArea(pixels)}
          onMediaLoaded={(size) => setNatural(size.naturalWidth / size.naturalHeight)}
        />
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        {ratios.map((r) => (
          <button key={r.label} className={`btn btn-sm ${aspect === r.value ? "btn-primary" : "btn-ghost"}`} onClick={() => setAspect(r.value)}>{r.label}</button>
        ))}
        <span className="ml-auto flex gap-1">
          <button className="icon-btn hover:bg-soft" onClick={() => setRotation((r) => (r + 270) % 360)} aria-label="Tourner à gauche"><RotateCcw className="size-5" /></button>
          <button className="icon-btn hover:bg-soft" onClick={() => setRotation((r) => (r + 90) % 360)} aria-label="Tourner à droite"><RotateCw className="size-5" /></button>
        </span>
      </div>
      <label className="mt-3 flex items-center gap-3 text-sm font-semibold text-ink">
        Zoom
        <input type="range" min={1} max={6} step={0.05} value={zoom} onChange={(e) => setZoom(Number(e.target.value))} className="flex-1 accent-brand-600" />
      </label>
      <div className="mt-4 flex flex-wrap gap-2">
        <button className="btn btn-ghost" onClick={onCancel} disabled={saving}>Annuler</button>
        {initial && <button className="btn btn-ghost" disabled={saving} onClick={() => (setSaving(true), void onApply(null))}>Rétablir l'original</button>}
        <button
          className="btn btn-primary flex-1"
          disabled={!area || saving}
          onClick={() => area && (setSaving(true), void onApply({ ...area, rotation }))}
        >
          {saving && <Spinner className="size-4" />}
          Appliquer le cadrage
        </button>
      </div>
    </div>
  );
}
