import { Camera, MapPin, MapPinOff, SwitchCamera, Trash2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useCompassHeading } from "@/hooks/useCompassHeading";
import { useAllMedia } from "@/hooks/useData";
import { newId } from "@/lib/db";
import { compassAbbreviation } from "@/lib/geo";
import { formatDuration, plural } from "@/lib/format";
import { createMedia, deleteMedia, updateMedia } from "@/lib/media";
import { MediaImage } from "./MediaImage";
import { Dialog, Spinner, toast, toastError } from "./ui";

type Coords = { latitude: number; longitude: number; accuracy: number };

const VIDEO_TYPES = ["video/mp4", "video/webm;codecs=vp9,opus", "video/webm;codecs=vp8,opus", "video/webm"];

function useGps() {
  const [coords, setCoords] = useState<Coords | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (!("geolocation" in navigator)) return setError("GPS absent");
    const watch = navigator.geolocation.watchPosition(
      ({ coords: c }) => {
        setCoords({ latitude: c.latitude, longitude: c.longitude, accuracy: c.accuracy });
        setError(null);
      },
      (e) => setError(e.code === e.PERMISSION_DENIED ? "Localisation refusée" : "Signal GPS faible"),
      { enableHighAccuracy: true, maximumAge: 0, timeout: 20000 },
    );
    return () => navigator.geolocation.clearWatch(watch);
  }, []);
  return { coords, error };
}

/** Prise de vue : chaque photo est enregistrée dès le déclenchement. Fermer
 * l'application en cours de visite ne fait donc rien perdre. */
export function CameraCapture({ projectId, mode }: { projectId: string; mode: "photo" | "video" }) {
  const navigate = useNavigate();
  const { coords, error: gpsError } = useGps();
  const compass = useCompassHeading();
  const [camera, setCamera] = useState<"starting" | "live" | "unavailable">("starting");
  const [attempt, setAttempt] = useState(0);
  const [facing, setFacing] = useState<"environment" | "user">("environment");
  const [recordingSince, setRecordingSince] = useState<number | null>(null);
  const [elapsed, setElapsed] = useState(0);
  const [shotIds, setShotIds] = useState<string[]>([]);
  const [saving, setSaving] = useState(0);
  const [flash, setFlash] = useState(0);
  const [finishing, setFinishing] = useState(false);
  const [note, setNote] = useState("");

  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const nativeRef = useRef<HTMLInputElement>(null);
  const isVideo = mode === "video";

  const allMedia = useAllMedia();
  const shots = shotIds.map((id) => allMedia?.find((m) => m.id === id)).filter((m) => m !== undefined);

  useEffect(() => {
    let cancelled = false;
    let waiting: ReturnType<typeof setInterval> | undefined;
    setCamera("starting");
    (async () => {
      try {
        // Un nouvel essai demande moins de détail : certains appareils ouvrent la
        // caméra en 4K sans jamais fournir d'image.
        const [width, height] = isVideo ? [1280, 720] : attempt > 0 ? [1920, 1080] : [3840, 2160];
        const size = { width: { ideal: width }, height: { ideal: height } };
        const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: facing }, ...size }, audio: isVideo });
        if (cancelled) return stream.getTracks().forEach((t) => t.stop());
        streamRef.current = stream;
        // Avant la première image, le navigateur annonce une vidéo de 2 × 2 pixels :
        // le déclencheur attend une vraie image, et on abandonne au bout de 6 s.
        const since = Date.now();
        waiting = setInterval(() => {
          // Après un nouvel essai, la zone vidéo peut s'afficher après l'arrivée du flux.
          const video = videoRef.current;
          if (video && video.srcObject !== stream) video.srcObject = stream;
          const ready = (video?.videoWidth ?? 0) > 16;
          if (!ready && Date.now() - since < 6_000) return;
          clearInterval(waiting);
          setCamera(ready ? "live" : "unavailable");
        }, 100);
      } catch {
        if (!cancelled) setCamera("unavailable");
      }
    })();
    return () => {
      cancelled = true;
      clearInterval(waiting);
      if (recorderRef.current?.state === "recording") recorderRef.current.stop();
      streamRef.current?.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    };
  }, [isVideo, facing, attempt]);

  // Empêche l'écran de s'éteindre pendant la visite.
  useEffect(() => {
    let lock: WakeLockSentinel | null = null;
    const acquire = () => void navigator.wakeLock?.request("screen").then((l) => (lock = l), () => {});
    const onVisible = () => document.visibilityState === "visible" && acquire();
    acquire();
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      document.removeEventListener("visibilitychange", onVisible);
      void lock?.release();
    };
  }, []);

  useEffect(() => {
    if (recordingSince === null) return;
    const timer = setInterval(() => setElapsed((Date.now() - recordingSince) / 1000), 250);
    return () => clearInterval(timer);
  }, [recordingSince]);

  async function save(file: Blob, details: { coords: Coords | null; direction: number | null; capturedAt: Date; duration?: number }) {
    setSaving((n) => n + 1);
    try {
      const media = await createMedia({
        projectId,
        file,
        type: isVideo ? "video" : "photo",
        capturedAt: details.capturedAt,
        latitude: details.coords?.latitude,
        longitude: details.coords?.longitude,
        accuracy: details.coords?.accuracy,
        direction: details.direction,
        duration: details.duration,
      });
      setShotIds((prev) => [...prev, media.id]);
    } catch (err) {
      toastError(err);
    } finally {
      setSaving((n) => n - 1);
    }
  }

  function takePhoto() {
    const video = videoRef.current;
    if (!video?.videoWidth) return;
    // Position et cap relevés à l'instant du déclenchement.
    const details = { coords, direction: compass.heading, capturedAt: new Date() };
    const canvas = document.createElement("canvas");
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    canvas.getContext("2d")?.drawImage(video, 0, 0);
    setFlash((n) => n + 1);
    navigator.vibrate?.(30);
    canvas.toBlob((blob) => blob && void save(blob, details), "image/jpeg", 0.95);
  }

  function toggleRecording() {
    if (recorderRef.current?.state === "recording") return recorderRef.current.stop();
    const stream = streamRef.current;
    if (!stream) return;
    const details = { coords, direction: compass.heading, capturedAt: new Date() };
    const mimeType = VIDEO_TYPES.find((t) => MediaRecorder.isTypeSupported(t));
    const recorder = new MediaRecorder(stream, { mimeType, videoBitsPerSecond: 3_000_000 });
    const chunks: Blob[] = [];
    recorder.ondataavailable = (e) => e.data.size > 0 && chunks.push(e.data);
    recorder.onstop = () => {
      setRecordingSince(null);
      const duration = (Date.now() - details.capturedAt.getTime()) / 1000;
      void save(new Blob(chunks, { type: recorder.mimeType || "video/webm" }), { ...details, duration });
    };
    recorderRef.current = recorder;
    recorder.start(1000);
    setElapsed(0);
    setRecordingSince(Date.now());
  }

  async function finish(withNote: boolean) {
    const text = note.trim();
    setFinishing(false);
    const ids = shotIds;
    navigate(`/projet/${projectId}`);
    // Les prises d'une même série sont regroupées en un seul repère sur la carte.
    const patch = { ...(withNote && text ? { note: text } : {}), ...(ids.length > 1 ? { groupId: newId() } : {}) };
    if (Object.keys(patch).length > 0) {
      const failures = await updateMedia(ids, patch).catch(() => ids.length);
      if (failures) toast("Le commentaire n'a pas pu être ajouté partout.", "error");
    }
  }

  const gpsText = coords ? `±${Math.round(coords.accuracy)} m` : (gpsError ?? "Recherche GPS");
  const busy = saving > 0;

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {camera === "unavailable" ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-4 px-8 text-center text-white">
          <p className="max-w-xs">
            La caméra n'est pas accessible depuis cette page. Autorisez-la dans le navigateur, ou utilisez l'appareil photo du téléphone.
          </p>
          <div className="flex flex-wrap justify-center gap-2">
            <button className="btn btn-accent" onClick={() => nativeRef.current?.click()}><Camera className="size-5" />Ouvrir l'appareil photo</button>
            <button className="btn bg-white/15 text-white hover:bg-white/25" onClick={() => setAttempt((n) => n + 1)}>Réessayer</button>
          </div>
        </div>
      ) : (
        <div className="relative min-h-0 flex-1 overflow-hidden">
          <video ref={videoRef} autoPlay playsInline muted className={`size-full object-contain ${facing === "user" ? "-scale-x-100" : ""}`} />
          {flash > 0 && <div key={flash} className="pointer-events-none absolute inset-0 animate-[pop_0.25s_reverse_forwards] bg-white" />}
          {camera === "starting" && <div className="absolute inset-0 flex items-center justify-center text-white"><Spinner className="size-8" /></div>}

          <div className="absolute inset-x-3 top-3 flex items-start justify-between gap-2 text-sm font-semibold text-white">
            <span className={`flex items-center gap-1.5 rounded-full px-3 py-1.5 ${coords ? "bg-black/55" : "bg-[#8a4d08]"}`} role="status">
              {coords ? <MapPin className="size-4 text-[#7be0a8]" /> : <MapPinOff className="size-4" />}
              {gpsText}
            </span>
            {compass.heading !== null ? (
              <CompassDial heading={compass.heading} reliable={compass.absolute} />
            ) : (
              compass.needsPermission && (
                <button className="rounded-full bg-black/55 px-3 py-1.5" onClick={compass.requestPermission}>Activer la boussole</button>
              )
            )}
          </div>
          {recordingSince !== null && (
            <span className="absolute bottom-3 left-1/2 flex -translate-x-1/2 items-center gap-2 rounded-full bg-[#b42318] px-3 py-1.5 text-sm font-bold tabular-nums text-white">
              <span className="size-2.5 animate-pulse rounded-full bg-white" />
              {formatDuration(elapsed)}
            </span>
          )}
        </div>
      )}
      <input
        ref={nativeRef}
        type="file"
        accept={isVideo ? "video/*" : "image/*"}
        capture="environment"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = "";
          if (file) void save(file, { coords, direction: compass.heading, capturedAt: new Date() });
        }}
      />

      <div className="shrink-0 px-4 pb-[max(1rem,env(safe-area-inset-bottom))] pt-3 text-white">
        {shots.length > 0 && (
          <ul className="mb-3 flex gap-2 overflow-x-auto" aria-label="Prises de cette série">
            {shots.map((shot) => (
              <li key={shot.id} className="relative size-16 shrink-0 overflow-hidden rounded-lg">
                <MediaImage owner={shot} kind="thumb" alt="" className="size-full object-cover" />
                <button
                  onClick={() => {
                    setShotIds((prev) => prev.filter((id) => id !== shot.id));
                    void deleteMedia([shot.id]).catch(toastError);
                  }}
                  aria-label="Supprimer cette prise"
                  className="absolute right-0 top-0 flex size-8 items-center justify-center rounded-bl-lg bg-black/60"
                >
                  <Trash2 className="size-4" />
                </button>
              </li>
            ))}
          </ul>
        )}
        <div className="grid grid-cols-3 items-center">
          <button
            onClick={() => setFacing((f) => (f === "environment" ? "user" : "environment"))}
            disabled={camera !== "live" || recordingSince !== null}
            className="icon-btn !size-12 justify-self-start bg-white/15 hover:bg-white/25"
            aria-label="Changer de caméra"
          >
            <SwitchCamera className="size-5" />
          </button>
          <button
            onClick={isVideo ? toggleRecording : takePhoto}
            disabled={camera !== "live"}
            aria-label={isVideo ? (recordingSince !== null ? "Arrêter l'enregistrement" : "Démarrer l'enregistrement") : "Prendre la photo"}
            className="flex size-19 items-center justify-center justify-self-center rounded-full border-4 border-white transition active:scale-95 disabled:opacity-40"
          >
            <span className={`transition-all ${recordingSince !== null ? "size-7 rounded-md bg-[#e5484d]" : `size-15 rounded-full ${isVideo ? "bg-[#e5484d]" : "bg-white"}`}`} />
          </button>
          <button
            onClick={() => (shotIds.length > 0 ? setFinishing(true) : navigate(`/projet/${projectId}`))}
            disabled={busy || recordingSince !== null}
            className={`btn justify-self-end ${shotIds.length > 0 ? "btn-accent" : "bg-white/15 text-white hover:bg-white/25"}`}
          >
            {busy ? <Spinner className="size-4" /> : null}
            {shotIds.length > 0 ? `Terminer (${shotIds.length})` : "Fermer"}
          </button>
        </div>
      </div>

      {finishing && (
        <Dialog
          title="Ajouter un commentaire ?"
          onClose={() => setFinishing(false)}
          footer={
            <>
              <button className="btn btn-ghost" onClick={() => void finish(false)}>Sans commentaire</button>
              <button className="btn btn-primary" disabled={!note.trim()} onClick={() => void finish(true)}>Ajouter</button>
            </>
          }
        >
          <p className="mb-3 text-[15px]">
            {plural(shotIds.length, isVideo ? "vidéo enregistrée" : "photo enregistrée", isVideo ? "vidéos enregistrées" : "photos enregistrées")}.
            {shotIds.length > 1 && " Le commentaire s'appliquera à toute la série."}
          </p>
          <textarea
            autoFocus rows={3} maxLength={1000} className="field" aria-label="Commentaire"
            placeholder="Ex. : façade nord, fissure observée" value={note} onChange={(e) => setNote(e.target.value)}
          />
        </Dialog>
      )}
    </div>
  );
}

/** Boussole en direct : l'aiguille orange montre où vise l'appareil. */
function CompassDial({ heading, reliable }: { heading: number; reliable: boolean }) {
  return (
    <div className="flex flex-col items-center gap-1" title={reliable ? undefined : "Décrivez un 8 avec le téléphone pour calibrer la boussole"}>
      <svg viewBox="-50 -50 100 100" className="size-20" role="img" aria-label={`Cap ${Math.round(heading)} degrés`}>
        <circle r="47" fill="#000" fillOpacity=".55" stroke="#fff" strokeOpacity=".6" strokeWidth="2" />
        <g fill="#fff" fontSize="13" fontWeight="700" textAnchor="middle">
          <text y="-31">N</text><text x="37" y="5" opacity=".7">E</text><text y="41" opacity=".7">S</text><text x="-37" y="5" opacity=".7">O</text>
        </g>
        <path d="m0-44 8 14H-8Z" fill="#fca527" transform={`rotate(${heading})`} />
        <text y="3" fill="#fff" fontSize="19" fontWeight="800" textAnchor="middle">{Math.round(heading) % 360}°</text>
        <text y="19" fill="#fff" fontSize="13" fontWeight="600" textAnchor="middle">{compassAbbreviation(heading)}</text>
      </svg>
      {!reliable && <span className="rounded-full bg-[#8a4d08] px-2 py-0.5 text-xs">À calibrer</span>}
    </div>
  );
}

