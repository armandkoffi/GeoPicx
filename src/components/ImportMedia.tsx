import { CheckCircle2, Film, ImagePlus, MapPin, MapPinOff, TriangleAlert, X } from "lucide-react";
import { useEffect, useRef, useState, type DragEvent } from "react";
import { Link } from "react-router-dom";
import { newId } from "@/lib/db";
import { readPhotoMetadata } from "@/lib/exif";
import { plural } from "@/lib/format";
import { createMedia } from "@/lib/media";
import { readVideoLocation } from "@/lib/video";
import { Spinner } from "./ui";

type Item = {
  id: string;
  file: File;
  preview: string;
  isVideo: boolean;
  latitude: number | null;
  longitude: number | null;
  direction: number | null;
  capturedAt: Date;
  status: "reading" | "ready" | "saving" | "done" | "error";
  error?: string;
  /** Le navigateur ne sait pas afficher ce fichier. */
  broken?: boolean;
};

export function ImportMedia({ projectId }: { projectId: string }) {
  const [items, setItems] = useState<Item[]>([]);
  const [note, setNote] = useState("");
  const [running, setRunning] = useState(false);
  const [dragging, setDragging] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const previews = useRef<string[]>([]);
  useEffect(() => () => previews.current.forEach((u) => URL.revokeObjectURL(u)), []);

  const patch = (id: string, change: Partial<Item>) => setItems((prev) => prev.map((i) => (i.id === id ? { ...i, ...change } : i)));

  async function addFiles(files: File[]) {
    const accepted = files.filter((f) => /^(image|video)\//.test(f.type));
    const added = accepted.map<Item>((file) => {
      const preview = URL.createObjectURL(file);
      previews.current.push(preview);
      return {
        id: newId(), file, preview, isVideo: file.type.startsWith("video/"), latitude: null, longitude: null, direction: null,
        capturedAt: new Date(file.lastModified || Date.now()), status: "reading",
      };
    });
    setItems((prev) => [...prev, ...added]);
    for (const item of added) {
      if (item.isVideo) {
        const position = await readVideoLocation(item.file);
        patch(item.id, { ...(position ?? {}), status: "ready" });
      } else {
        const meta = await readPhotoMetadata(item.file);
        patch(item.id, {
          latitude: meta.latitude, longitude: meta.longitude, direction: meta.direction, capturedAt: meta.capturedAt ?? item.capturedAt, status: "ready",
        });
      }
    }
  }

  async function importAll() {
    setRunning(true);
    for (const item of items) {
      if (item.status !== "ready" && item.status !== "error") continue;
      patch(item.id, { status: "saving" });
      try {
        await createMedia({ projectId, type: item.isVideo ? "video" : "photo", note, ...item });
        patch(item.id, { status: "done" });
      } catch (err) {
        patch(item.id, { status: "error", error: (err as Error).message });
      }
    }
    setRunning(false);
  }

  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    setDragging(false);
    void addFiles([...e.dataTransfer.files]);
  };

  const done = items.filter((i) => i.status === "done").length;
  const errors = items.filter((i) => i.status === "error");
  const located = items.filter((i) => i.latitude !== null).length;
  const reading = items.some((i) => i.status === "reading");
  const finished = !running && done > 0 && done + errors.length === items.length;
  const remaining = items.length - done;

  return (
    <div className="mx-auto w-full max-w-2xl p-4 text-body">
      <input
        ref={inputRef} type="file" accept="image/*,video/*" multiple className="hidden"
        onChange={(e) => {
          void addFiles([...(e.target.files ?? [])]);
          e.target.value = "";
        }}
      />
      <button
        onClick={() => inputRef.current?.click()}
        onDragOver={(e) => (e.preventDefault(), setDragging(true))}
        onDragLeave={() => setDragging(false)}
        onDrop={onDrop}
        disabled={running}
        className={`flex w-full flex-col items-center gap-2 rounded-2xl border-2 border-dashed px-6 transition ${items.length ? "py-5" : "py-14"} ${dragging ? "border-brand-500 bg-soft" : "border-line bg-card hover:border-brand-400"}`}
      >
        <ImagePlus className="size-9 text-brand-500" />
        <span className="font-bold text-ink">{items.length ? "Ajouter d'autres fichiers" : "Choisir des photos ou des vidéos"}</span>
        {items.length === 0 && (
          <span className="max-w-sm text-sm text-muted">Ou déposez-les ici. La position GPS, la date et la direction sont lues dans chaque fichier quand elles s'y trouvent.</span>
        )}
      </button>

      {items.length > 0 && (
        <>
          <p className="my-3 text-sm text-muted" role="status">
            {reading ? "Lecture des positions GPS…" : `${located} sur ${items.length} avec une position GPS`}
          </p>
          <ul className="grid grid-cols-3 gap-2 sm:grid-cols-5">
            {items.map((item) => (
              <li key={item.id} className="relative overflow-hidden rounded-xl bg-soft" title={item.error ?? item.file.name}>
                {item.broken ? <p className="flex aspect-square items-center break-all p-2 text-center text-xs text-muted">{item.file.name}</p> : item.isVideo ? <video src={item.preview} muted preload="metadata" className="aspect-square w-full object-cover" /> : <img src={item.preview} alt={item.file.name} className="aspect-square w-full object-cover" onError={() => patch(item.id, { broken: true })} />}
                <span className="absolute bottom-1.5 left-1.5 flex gap-1 text-white [&>*]:size-6 [&>*]:rounded-full [&>*]:bg-black/60 [&>*]:p-1">
                  {item.status === "reading" ? <Spinner className="" /> : item.latitude !== null ? <MapPin className="text-[#7be0a8]" /> : <MapPinOff className="text-accent-300" />}
                  {item.isVideo && <Film />}
                </span>
                {(item.status === "saving" || item.status === "done" || item.status === "error") && (
                  <span className="absolute inset-0 flex items-center justify-center bg-black/45 text-white">
                    {item.status === "saving" ? <Spinner className="size-7" /> : item.status === "done" ? <CheckCircle2 className="size-8" /> : <TriangleAlert className="size-8 text-accent-300" />}
                  </span>
                )}
                {!running && item.status !== "done" && (
                  <button onClick={() => setItems((prev) => prev.filter((i) => i.id !== item.id))} aria-label={`Retirer ${item.file.name}`} className="absolute right-0 top-0 flex size-9 items-center justify-center rounded-bl-xl bg-black/55 text-white">
                    <X className="size-4" />
                  </button>
                )}
              </li>
            ))}
          </ul>
          {errors.length > 0 && !running && <p className="mt-3 text-sm text-danger">{plural(errors.length, "fichier non importé", "fichiers non importés")} : {errors[0].error}</p>}

          {finished && errors.length === 0 ? (
            <div className="mt-5 flex flex-wrap gap-2">
              <Link to={`/projet/${projectId}`} className="btn btn-primary flex-1">Voir le projet</Link>
              <button className="btn btn-ghost flex-1" onClick={() => (setItems([]), setNote(""))}>Importer d'autres fichiers</button>
            </div>
          ) : (
            <>
              <label className="label mt-5" htmlFor="i-note">Commentaire commun <span className="font-normal text-muted">(facultatif)</span></label>
              <input id="i-note" className="field" value={note} maxLength={1000} onChange={(e) => setNote(e.target.value)} disabled={running} />
              <button className="btn btn-primary mt-4 w-full" onClick={importAll} disabled={running || reading || remaining === 0}>
                {running && <Spinner className="size-4" />}
                {running ? `Import ${done + 1} sur ${items.length}` : errors.length > 0 && done > 0 ? `Réessayer (${remaining})` : `Importer ${plural(remaining, "fichier")}`}
              </button>
            </>
          )}
        </>
      )}
    </div>
  );
}
