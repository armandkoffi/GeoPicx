import { CloudOff, Film, ImageIcon } from "lucide-react";
import { useBlobUrl, type BlobKind } from "@/lib/blobs";
import type { Media, Project } from "@/lib/types";

/** Image stockée localement ou dans le cloud, avec états de chargement. */
export function MediaImage({ owner, kind, alt, className = "" }: { owner: Media | Project; kind: BlobKind; alt: string; className?: string }) {
  const { url, error } = useBlobUrl(owner, kind);
  if (url) return <img src={url} alt={alt} className={className} draggable={false} />;
  const isVideo = "type" in owner && owner.type === "video";
  const hasFile = kind === "cover" ? "coverRev" in owner && owner.coverRev : "revs" in owner && owner.revs[kind as "thumb"];
  const Icon = error ? CloudOff : isVideo ? Film : ImageIcon;
  return (
    <div
      className={`flex items-center justify-center bg-soft text-muted ${hasFile && !error ? "animate-pulse" : ""} ${className}`}
      title={error ?? undefined}
      role="img"
      aria-label={error ?? alt}
    >
      <Icon className="size-8 opacity-50" />
    </div>
  );
}
