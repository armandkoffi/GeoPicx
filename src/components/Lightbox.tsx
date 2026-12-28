import { ChevronLeft, ChevronRight, MapPinned, Pencil, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { displayKind, useBlobUrl } from "@/lib/blobs";
import { compassLabel } from "@/lib/geo";
import { formatDateTime } from "@/lib/format";
import type { Media } from "@/lib/types";
import { DirectionArrow, Spinner } from "./ui";
import { ZoomableImage } from "./ZoomableImage";

/** Visionneuse plein écran. */
export function Lightbox({ media, projectName, onClose, onEditPosition }: {
  media: Media[];
  projectName: (id: string) => string;
  onClose: () => void;
  onEditPosition?: (m: Media) => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [index, setIndex] = useState(0);
  const count = media.length;
  const current = media[Math.min(index, count - 1)];
  const { url, error } = useBlobUrl(current, displayKind(current));
  const move = (delta: number) => setIndex((i) => (i + delta + count) % count);

  useEffect(() => {
    const el = ref.current;
    if (el && !el.open) el.showModal();
  }, []);

  return (
    <dialog
      ref={ref}
      aria-label="Visionneuse"
      onCancel={(e) => (e.preventDefault(), onClose())}
      onKeyDown={(e) => {
        if (e.key === "ArrowRight" && count > 1) move(1);
        if (e.key === "ArrowLeft" && count > 1) move(-1);
      }}
      className="m-0 h-dvh max-h-none w-screen max-w-none bg-[#050b0f] p-0 text-white open:flex open:flex-col"
    >
      <div className="flex items-center justify-between px-4 py-2 pt-[max(0.5rem,env(safe-area-inset-top))]">
        <span className="truncate font-semibold">{projectName(current.projectId)}{count > 1 && ` (${index + 1} sur ${count})`}</span>
        <button className="icon-btn hover:bg-white/15" onClick={onClose} aria-label="Fermer"><X className="size-6" /></button>
      </div>
      <div className="relative min-h-0 flex-1">
        {!url ? (
          <div className="flex size-full items-center justify-center px-8 text-center text-white/80">{error ?? <Spinner className="size-8" />}</div>
        ) : current.type === "video" ? (
          <video key={current.id} src={url} controls playsInline className="size-full object-contain" />
        ) : (
          <ZoomableImage key={current.id} src={url} alt={current.note || current.address || "Photo"} />
        )}
        {count > 1 && (
          <>
            <button className="icon-btn absolute left-2 top-1/2 z-10 -translate-y-1/2 bg-black/60 hover:bg-black/80" onClick={() => move(-1)} aria-label="Média précédent"><ChevronLeft className="size-6" /></button>
            <button className="icon-btn absolute right-2 top-1/2 z-10 -translate-y-1/2 bg-black/60 hover:bg-black/80" onClick={() => move(1)} aria-label="Média suivant"><ChevronRight className="size-6" /></button>
          </>
        )}
      </div>
      <div className="flex max-h-[38vh] flex-wrap items-end justify-between gap-3 overflow-y-auto px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
        <div className="min-w-0 space-y-0.5 text-sm text-white/80">
          {current.note && <p className="text-base font-semibold text-white">{current.note}</p>}
          {current.address && <p>{current.address}</p>}
          <p className="flex flex-wrap items-center gap-x-3">
            {formatDateTime(current.capturedAt)}
            {current.direction !== null && (
              <span className="inline-flex items-center gap-1.5"><DirectionArrow degrees={current.direction} />{compassLabel(current.direction)} ({Math.round(current.direction)}°)</span>
            )}
          </p>
        </div>
        <div className="flex gap-2">
          {onEditPosition && <button className="btn btn-sm bg-white/15 hover:bg-white/25" onClick={() => onEditPosition(current)}><MapPinned className="size-4" />Déplacer</button>}
          <Link to={`/media/${current.id}`} className="btn btn-sm bg-white/15 hover:bg-white/25"><Pencil className="size-4" />Modifier</Link>
        </div>
      </div>
    </dialog>
  );
}
