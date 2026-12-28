import { useState } from "react";
import { useProjects } from "@/hooks/useData";
import { createProject } from "@/lib/media";
import { toastError } from "./ui";

const NEW = "__nouveau__";

/** Choix d'un projet existant, ou création immédiate d'un nouveau. */
export function ProjectPicker({
  value, onChange, placeholder, exclude, id,
}: {
  value: string;
  onChange: (id: string, name: string) => void;
  placeholder?: string;
  exclude?: string;
  id?: string;
}) {
  const projects = useProjects();
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState("");

  async function create() {
    if (!name.trim()) return;
    try {
      const project = await createProject({ name });
      setCreating(false);
      setName("");
      onChange(project.id, project.name);
    } catch (err) {
      toastError(err);
    }
  }

  if (creating) {
    return (
      <div className="flex gap-2">
        <input
          autoFocus
          aria-label="Nom du nouveau projet"
          value={name}
          onChange={(e) => setName(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") (e.preventDefault(), void create());
          }}
          placeholder="Nom du nouveau projet"
          className="field"
        />
        <button type="button" className="btn btn-primary" onClick={create} disabled={!name.trim()}>Créer</button>
        <button type="button" className="btn btn-ghost" onClick={() => setCreating(false)}>Annuler</button>
      </div>
    );
  }

  return (
    <select
      id={id}
      aria-label="Projet"
      value={value}
      onChange={(e) => {
        if (e.target.value === NEW) return setCreating(true);
        const project = projects?.find((p) => p.id === e.target.value);
        if (project) onChange(project.id, project.name);
      }}
      className="field"
    >
      {(placeholder || !value) && <option value="" disabled>{placeholder ?? "Choisir un projet"}</option>}
      {projects?.filter((p) => p.id !== exclude).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
      <option value={NEW}>+ Nouveau projet…</option>
    </select>
  );
}
