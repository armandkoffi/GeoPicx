import { ImagePlus } from "lucide-react";
import { useEffect, useRef, useState, type FormEvent } from "react";
import type { Project } from "@/lib/types";
import { MediaImage } from "./MediaImage";
import { Dialog, Spinner, toastError } from "./ui";

type Values = { name: string; address: string | null; description: string | null; folderUrl: string | null };

/** Fenêtre de création et de modification d'un projet. `cover` vaut undefined
 * si l'image est inchangée, null si elle est retirée. */
export function ProjectForm({ project, onClose, onSubmit }: {
  project?: Project;
  onClose: () => void;
  onSubmit: (values: Values, cover: File | null | undefined) => Promise<void>;
}) {
  const [cover, setCover] = useState<File | null | undefined>(undefined);
  const [preview, setPreview] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!cover) return setPreview(null);
    const url = URL.createObjectURL(cover);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [cover]);

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const data = new FormData(e.currentTarget);
    const text = (key: string) => String(data.get(key) ?? "").trim() || null;
    const name = text("name");
    if (!name) return;
    let folderUrl = text("folderUrl");
    // Seules les adresses web sont acceptées (pas de « javascript: »).
    if (folderUrl && !/^https?:\/\//i.test(folderUrl)) folderUrl = `https://${folderUrl}`;
    setBusy(true);
    try {
      await onSubmit({ name, address: text("address"), description: text("description"), folderUrl }, cover);
      onClose();
    } catch (err) {
      toastError(err);
      setBusy(false);
    }
  }

  const showCurrent = project?.coverRev && cover === undefined;

  return (
    <Dialog
      title={project ? "Modifier le projet" : "Nouveau projet"}
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn btn-ghost" onClick={onClose}>Annuler</button>
          <button type="submit" form="projet" className="btn btn-primary" disabled={busy}>
            {busy && <Spinner className="size-4" />}
            {project ? "Enregistrer" : "Créer le projet"}
          </button>
        </>
      }
    >
      <form id="projet" onSubmit={submit} className="space-y-4">
        <div>
          <label className="label" htmlFor="p-name">Nom du projet ou du site</label>
          <input id="p-name" name="name" required maxLength={200} autoFocus defaultValue={project?.name} className="field" />
          {project && <p className="mt-1.5 text-sm text-muted">Le nom est aussi mis à jour sur le bandeau des photos.</p>}
        </div>
        <div>
          <label className="label" htmlFor="p-address">Adresse <span className="font-normal text-muted">(facultatif)</span></label>
          <input id="p-address" name="address" maxLength={400} defaultValue={project?.address ?? ""} className="field" />
        </div>
        <div>
          <label className="label" htmlFor="p-desc">Description <span className="font-normal text-muted">(facultatif, reprise dans le rapport)</span></label>
          <textarea id="p-desc" name="description" rows={2} maxLength={2000} defaultValue={project?.description ?? ""} className="field" />
        </div>
        <div>
          <label className="label" htmlFor="p-url">Lien vers un dossier <span className="font-normal text-muted">(SharePoint, Drive…, facultatif)</span></label>
          <input id="p-url" name="folderUrl" inputMode="url" maxLength={1000} defaultValue={project?.folderUrl ?? ""} className="field" />
        </div>
        <div>
          <span className="label">Image de couverture</span>
          <div className="flex items-center gap-3">
            <div className="flex aspect-[16/9] w-32 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-soft text-muted">
              {preview ? <img src={preview} alt="" className="size-full object-cover" />
                : showCurrent ? <MediaImage owner={project} kind="cover" alt="" className="size-full object-cover" />
                : <ImagePlus className="size-6 opacity-50" />}
            </div>
            <input ref={fileRef} type="file" accept="image/*" className="hidden" onChange={(e) => setCover(e.target.files?.[0] ?? undefined)} />
            <div className="flex flex-wrap gap-2">
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => fileRef.current?.click()}>Choisir une image</button>
              {(preview || showCurrent) && <button type="button" className="btn btn-ghost btn-sm" onClick={() => setCover(project?.coverRev ? null : undefined)}>Retirer</button>}
            </div>
          </div>
          <p className="mt-1.5 text-sm text-muted">Sans image, la photo la plus récente est utilisée.</p>
        </div>
      </form>
    </Dialog>
  );
}
