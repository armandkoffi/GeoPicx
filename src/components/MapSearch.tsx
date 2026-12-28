import { Crosshair, FolderKanban, MapPin, Search, X } from "lucide-react";
import { useEffect, useState } from "react";
import { parseCoordsInput } from "@/lib/geo";
import { searchPlaces } from "@/lib/geocode";
import type { LatLng } from "@/lib/types";
import { Spinner } from "./ui";

type Suggestion =
  | ({ type: "coords" | "place"; label: string } & LatLng)
  | { type: "project"; id: string; label: string };

const ICONS = { coords: Crosshair, place: MapPin, project: FolderKanban };

/** Recherche sur la carte : projet, adresse ou coordonnées GPS. */
export function MapSearch({ projects, near, onProject, onPlace }: {
  projects: { id: string; name: string }[];
  near: () => LatLng | undefined;
  onProject: (id: string) => void;
  onPlace: (place: LatLng) => void;
}) {
  const [query, setQuery] = useState("");
  const [places, setPlaces] = useState<Suggestion[]>([]);
  const [state, setState] = useState<"idle" | "loading" | "failed">("idle");
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const text = query.trim();
  const coords = parseCoordsInput(text);

  useEffect(() => {
    setPlaces([]);
    setState("idle");
    if (text.length < 3 || parseCoordsInput(text)) return;
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      setState("loading");
      try {
        const found = await searchPlaces(text, near(), controller.signal);
        setPlaces(found.map((p) => ({ type: "place", ...p })));
        setState("idle");
      } catch {
        if (!controller.signal.aborted) setState("failed");
      }
    }, 350);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [text]);

  const suggestions: Suggestion[] = coords
    ? [{ type: "coords", ...coords, label: `${coords.latitude}, ${coords.longitude}` }]
    : text
      ? [
          ...projects.filter((p) => p.name.toLowerCase().includes(text.toLowerCase())).slice(0, 4).map((p) => ({ type: "project" as const, id: p.id, label: p.name })),
          ...places,
        ]
      : [];

  function pick(s: Suggestion) {
    if (s.type === "project") onProject(s.id);
    else onPlace(s);
    setOpen(false);
    (document.activeElement as HTMLElement | null)?.blur();
  }

  return (
    <div className="relative w-full" onBlur={(e) => !e.currentTarget.contains(e.relatedTarget) && setOpen(false)}>
      <div className="flex h-11 items-center gap-2 rounded-xl border border-line bg-card px-3 shadow-md focus-within:border-brand-500">
        <Search className="size-4.5 shrink-0 text-muted" />
        <input
          role="combobox"
          aria-label="Rechercher sur la carte"
          aria-expanded={open && suggestions.length > 0}
          aria-controls="carte-suggestions"
          value={query}
          onChange={(e) => (setQuery(e.target.value), setOpen(true), setActive(0))}
          onFocus={() => setOpen(true)}
          onKeyDown={(e) => {
            if (e.key === "Escape") setOpen(false);
            if (e.key === "ArrowDown") (e.preventDefault(), setActive((i) => Math.min(i + 1, suggestions.length - 1)));
            if (e.key === "ArrowUp") (e.preventDefault(), setActive((i) => Math.max(i - 1, 0)));
            if (e.key === "Enter" && suggestions[active]) pick(suggestions[active]);
          }}
          placeholder="Projet, adresse ou GPS"
          className="min-w-0 flex-1 bg-transparent text-ink outline-none placeholder:text-muted"
        />
        {state === "loading" ? <Spinner className="size-4 text-muted" /> : query && (
          <button onClick={() => setQuery("")} aria-label="Effacer la recherche" className="-mr-1 rounded-full p-1.5 text-muted hover:bg-soft"><X className="size-4" /></button>
        )}
      </div>
      {open && text.length >= 1 && (suggestions.length > 0 || state === "failed") && (
        <ul id="carte-suggestions" role="listbox" className="absolute inset-x-0 top-full mt-1.5 overflow-hidden rounded-xl border border-line bg-card p-1 shadow-xl">
          {suggestions.map((s, i) => {
            const Icon = ICONS[s.type];
            return (
              <li key={`${s.type}-${i}`} role="option" aria-selected={i === active}>
                <button tabIndex={-1} onMouseDown={(e) => e.preventDefault()} onClick={() => pick(s)} className={`flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2.5 text-left text-sm text-ink hover:bg-soft ${i === active ? "bg-soft" : ""}`}>
                  <Icon className="size-4 shrink-0 text-muted" />
                  <span className="line-clamp-2">{s.label}</span>
                </button>
              </li>
            );
          })}
          {state === "failed" && <li className="px-3 py-2.5 text-sm text-muted">Recherche d'adresse indisponible sans connexion.</li>}
        </ul>
      )}
    </div>
  );
}
