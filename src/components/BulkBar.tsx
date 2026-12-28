import { Copy, FolderInput, MapPin, MessageSquare, Trash2, X } from "lucide-react";
import { useState } from "react";
import { copyMedia, deleteMedia, updateMedia } from "@/lib/media";
import { plural } from "@/lib/format";
import { ProjectPicker } from "./ProjectPicker";
import { Dialog, Spinner, confirmAction, toast, toastError } from "./ui";

type Panel = "move" | "copy" | "address" | "note";
const TITLES: Record<Panel, string> = {
  move: "Déplacer vers un projet",
  copy: "Copier vers un projet",
  address: "Modifier l'adresse",
  note: "Modifier le commentaire",
};

/** Actions sur une sélection de médias (galerie et carte). */
export function BulkBar({ ids, total, projectId, onSelectAll, onDone, className = "" }: {
  ids: string[];
  total?: number;
  projectId?: string;
  onSelectAll?: () => void;
  onDone: () => void;
  className?: string;
}) {
  const [panel, setPanel] = useState<Panel | null>(null);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const count = plural(ids.length, "média");

  async function run(task: () => Promise<number | void>, success: string) {
    setPanel(null);
    setBusy(true);
    try {
      const failures = (await task()) ?? 0;
      if (failures > 0) toast(`${plural(failures, "média n'a", "médias n'ont")} pas pu être traité${failures > 1 ? "s" : ""} (original non disponible hors ligne).`, "error");
      else toast(success);
      onDone();
    } catch (err) {
      toastError(err);
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    const ok = await confirmAction({
      title: `Supprimer ${count} ?`,
      message: "La suppression s'applique à tous vos appareils et à votre cloud.",
      action: "Supprimer",
      danger: true,
    });
    if (ok) await run(() => deleteMedia(ids), `${plural(ids.length, "média supprimé", "médias supprimés")}.`);
  }

  const actions: { label: string; icon: typeof Copy; onClick: () => void; danger?: boolean }[] = [
    { label: "Déplacer", icon: FolderInput, onClick: () => setPanel("move") },
    { label: "Copier", icon: Copy, onClick: () => setPanel("copy") },
    { label: "Adresse", icon: MapPin, onClick: () => (setText(""), setPanel("address")) },
    { label: "Commentaire", icon: MessageSquare, onClick: () => (setText(""), setPanel("note")) },
    { label: "Supprimer", icon: Trash2, onClick: remove, danger: true },
  ];

  return (
    <>
      <div className={`z-40 mx-auto w-[calc(100%-1rem)] max-w-fit animate-rise rounded-2xl border border-line bg-card p-2 shadow-xl ${className}`}>
        <div className="flex items-center justify-between gap-4 pl-2">
          <span className="flex items-center gap-2 text-sm font-semibold text-ink">
            {busy && <Spinner className="size-4" />}
            {plural(ids.length, "sélectionné")}
          </span>
          <div className="flex items-center">
            {onSelectAll && total !== undefined && ids.length < total && (
              <button className="rounded-lg px-3 py-2 text-sm font-semibold text-link hover:bg-soft" onClick={onSelectAll}>Tout sélectionner</button>
            )}
            <button className="icon-btn text-muted hover:bg-soft" onClick={onDone} aria-label="Annuler la sélection"><X className="size-5" /></button>
          </div>
        </div>
        <div className="flex justify-between gap-1">
          {actions.map(({ label, icon: Icon, onClick, danger }) => (
            <button
              key={label}
              onClick={onClick}
              disabled={busy}
              className={`flex min-w-0 flex-1 flex-col items-center gap-1 rounded-xl px-1.5 py-2 text-xs font-semibold hover:bg-soft disabled:opacity-50 sm:px-4 ${danger ? "text-danger" : "text-ink"}`}
            >
              <Icon className="size-5" />
              {label}
            </button>
          ))}
        </div>
      </div>

      {panel && (
        <Dialog
          title={`${TITLES[panel]} (${count})`}
          onClose={() => setPanel(null)}
          footer={
            (panel === "address" || panel === "note") && (
              <button
                className="btn btn-primary"
                onClick={() => {
                  const value = text.trim() || null;
                  void run(
                    () => updateMedia(ids, panel === "note" ? { note: value } : { address: value, addressPending: false }),
                    `${panel === "note" ? "Commentaire" : "Adresse"} mis${panel === "note" ? "" : "e"} à jour.`,
                  );
                }}
              >
                Appliquer à {count}
              </button>
            )
          }
        >
          {panel === "move" || panel === "copy" ? (
            <ProjectPicker
              value=""
              placeholder="Choisir le projet de destination"
              exclude={panel === "move" ? projectId : undefined}
              onChange={(id, name) =>
                panel === "move"
                  ? run(() => updateMedia(ids, { projectId: id }), `Déplacé vers ${name}.`)
                  : run(() => copyMedia(ids, id), `Copié dans ${name}.`)
              }
            />
          ) : (
            <textarea
              autoFocus
              rows={3}
              maxLength={1000}
              className="field"
              aria-label={TITLES[panel]}
              placeholder={panel === "note" ? "Ex. : façade nord, fissure observée" : "Laissez vide pour retirer l'adresse"}
              value={text}
              onChange={(e) => setText(e.target.value)}
            />
          )}
        </Dialog>
      )}
    </>
  );
}
