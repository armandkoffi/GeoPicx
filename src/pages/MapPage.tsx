import L from "leaflet";
import "react-leaflet-cluster/dist/assets/MarkerCluster.css";
import { Check, LocateFixed, SquareDashedMousePointer, X } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { MapContainer, Marker, ScaleControl, ZoomControl, useMap } from "react-leaflet";
import MarkerClusterGroup from "react-leaflet-cluster";
import { useSearchParams } from "react-router-dom";
import { BulkBar } from "@/components/BulkBar";
import { Lightbox } from "@/components/Lightbox";
import { MapSearch } from "@/components/MapSearch";
import { MapLayers, pinIcon } from "@/components/mapLayers";
import { PageLoader, Spinner, toast, toastError } from "@/components/ui";
import { useAllMedia, useProjects } from "@/hooks/useData";
import { acquireUrl } from "@/lib/blobs";
import { distanceMeters } from "@/lib/geo";
import { groupBy, plural } from "@/lib/format";
import { updateMedia } from "@/lib/media";
import { isLocated, type LocatedMedia } from "@/lib/shapefile";
import type { LatLng } from "@/lib/types";

/** Repère : un média isolé, ou une série prise au même endroit. */
type Point = { key: string; position: [number, number]; members: LocatedMedia[] };
type PhotoIcon = L.DivIcon & { options: L.DivIconOptions & { cover?: string; count?: number } };

function buildPoints(media: LocatedMedia[]): Point[] {
  const groups = groupBy(media, (m) => m.groupId ?? m.id);
  return [...groups].map(([key, members]) => ({
    key,
    members: members.sort((a, b) => a.capturedAt.localeCompare(b.capturedAt)),
    position: [
      members.reduce((s, m) => s + m.latitude, 0) / members.length,
      members.reduce((s, m) => s + m.longitude, 0) / members.length,
    ],
  }));
}

/** Secteur orange montrant la direction de prise de vue, tracé hors de la vignette. */
function directionCone(direction: number, size: number): string {
  const near = size * 0.78;
  const far = near + size * 0.5;
  const half = (28 * Math.PI) / 180;
  const p = (r: number, a: number) => `${(r * Math.sin(a)).toFixed(1)} ${(-r * Math.cos(a)).toFixed(1)}`;
  const d = `M${p(near, -half)}L${p(far, -half)}A${far} ${far} 0 0 1 ${p(far, half)}L${p(near, half)}A${near} ${near} 0 0 0 ${p(near, -half)}Z`;
  return `<svg width="${far * 2}" height="${far * 2}" viewBox="${-far} ${-far} ${far * 2} ${far * 2}" style="position:absolute;left:50%;top:50%;transform:translate(-50%,-50%) rotate(${direction}deg);pointer-events:none"><path d="${d}" fill="#fca527" fill-opacity=".8" stroke="#5c3306" stroke-width="1.500" stroke-linejoin="round"/></svg>`;
}

/** Les vignettes sont ajoutées ensuite, seulement pour les repères affichés. */
function photoIcon(cover: string, count: number, options: { direction?: number | null; selected?: boolean; video?: boolean } = {}): PhotoIcon {
  const size = count > 1 ? 62 : 54;
  const icon = L.divIcon({
    className: "",
    iconSize: [size, size],
    iconAnchor: [size / 2, size / 2],
    html: `<div style="position:relative;width:${size}px;height:${size}px">
      ${options.direction != null ? directionCone(options.direction, size) : ""}
      <div style="position:absolute;inset:0;border-radius:14px;overflow:hidden;background:#004763;border:3px solid ${options.selected ? "#f39815" : "#fff"};box-shadow:0 2px 9px rgb(0 0 0 / .5)">
        <img data-media="${cover}" alt="" style="width:100%;height:100%;object-fit:cover;display:block;opacity:0;transition:opacity .2s">
        ${options.video ? `<svg viewBox="0 0 24 24" width="24" height="24" style="position:absolute;inset:0;margin:auto"><circle cx="12" cy="12" r="12" fill="#000" fill-opacity=".6"/><path d="m9.500 7 8 5-8 5Z" fill="#fff"/></svg>` : ""}
      </div>
      ${count > 1 ? `<span style="position:absolute;right:-7px;top:-7px;min-width:24px;height:24px;padding:0 6px;border-radius:12px;background:#006f9c;border:2px solid #fff;color:#fff;font:700 12px/20px var(--font-sans);text-align:center">${count}</span>` : ""}
    </div>`,
  }) as PhotoIcon;
  icon.options.cover = cover;
  icon.options.count = count;
  return icon;
}

function meIcon(heading: number | null) {
  return L.divIcon({
    className: "",
    iconSize: [28, 28],
    iconAnchor: [14, 14],
    html: `<div style="position:relative;width:28px;height:28px"><div class="pulse-ring" style="background:rgb(58 161 199 / .5)"></div>${
      heading === null ? "" : `<svg viewBox="-20 -20 40 40" style="position:absolute;inset:-12px;transform:rotate(${heading}deg)"><path d="m0-19 6 9H-6Z" fill="#006f9c" stroke="#fff"/></svg>`
    }<div style="position:absolute;inset:6px;border-radius:50%;background:#006f9c;border:3px solid #fff;box-shadow:0 1px 6px rgb(0 0 0 / .5)"></div></div>`,
  });
}

/** Charge les vignettes au fur et à mesure que les repères apparaissent. */
function ThumbLoader({ media }: { media: LocatedMedia[] }) {
  const map = useMap();
  const byId = useRef(new Map<string, LocatedMedia>());
  byId.current = useMemo(() => new Map(media.map((m) => [m.id, m])), [media]);

  useEffect(() => {
    const pane = map.getPane("markerPane");
    if (!pane) return;
    const releases: (() => void)[] = [];
    const load = (img: HTMLImageElement) => {
      const item = byId.current.get(img.dataset.media ?? "");
      if (!item || img.src || !item.revs.thumb) return;
      acquireUrl(item, "thumb").then(({ url, release }) => {
        releases.push(release);
        img.onload = () => (img.style.opacity = "1");
        img.src = url;
      }, () => {});
    };
    const scan = (root: ParentNode) => root.querySelectorAll<HTMLImageElement>("img[data-media]").forEach(load);
    const observer = new MutationObserver((changes) =>
      changes.forEach((c) => c.addedNodes.forEach((n) => n instanceof Element && scan(n))),
    );
    observer.observe(pane, { childList: true, subtree: true });
    scan(pane);
    return () => {
      observer.disconnect();
      releases.forEach((r) => r());
    };
  }, [map]);
  return null;
}

const boundsOf = (points: LatLng[]) => L.latLngBounds(points.map((p) => [p.latitude, p.longitude] as [number, number]));

export default function MapPage() {
  const media = useAllMedia();
  const projects = useProjects();
  if (!media || !projects) return <PageLoader />;
  return <MapView media={media.filter(isLocated)} projects={projects} />;
}

function MapView({ media, projects }: { media: LocatedMedia[]; projects: { id: string; name: string }[] }) {
  const [params, setParams] = useSearchParams();
  const projectId = params.get("projet") ?? "";
  const [country, setCountry] = useState("");
  const [map, setMap] = useState<L.Map | null>(null);
  const [viewing, setViewing] = useState<string[] | null>(null);
  const [selecting, setSelecting] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [moving, setMoving] = useState<{ id: string; position: LatLng } | null>(null);
  const [savingMove, setSavingMove] = useState(false);
  const tracking = useTracking(map);

  const names = useMemo(() => new Map(projects.map((p) => [p.id, p.name])), [projects]);
  const projectName = useCallback((id: string) => names.get(id) ?? "", [names]);
  const countries = useMemo(() => [...new Set(media.map((m) => m.country).filter((c): c is string => Boolean(c)))].sort((a, b) => a.localeCompare(b, "fr")), [media]);
  const withMedia = useMemo(() => {
    const used = new Set(media.map((m) => m.projectId));
    return projects.filter((p) => used.has(p.id));
  }, [media, projects]);
  const visible = useMemo(
    () => media.filter((m) => (!projectId || m.projectId === projectId) && (!country || m.country === country)),
    [media, projectId, country],
  );
  const points = useMemo(() => buildPoints(visible.filter((m) => m.id !== moving?.id)), [visible, moving?.id]);

  // Cadre sur les médias à l'ouverture et à chaque changement de filtre.
  const initial = useRef(visible.length > 0 ? boundsOf(visible) : null);
  const firstFilter = useRef(true);
  useEffect(() => {
    if (firstFilter.current) {
      firstFilter.current = false;
      return;
    }
    if (map && visible.length > 0) map.flyToBounds(boundsOf(visible), { padding: [70, 70], maxZoom: 17, duration: 0.6 });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map, projectId, country]);

  const setProject = (id: string) => setParams(id ? { projet: id } : {}, { replace: true });

  function openPlace(place: LatLng) {
    const nearby = visible.filter((m) => distanceMeters(place, m) <= 300).sort((a, b) => distanceMeters(place, a) - distanceMeters(place, b));
    if (nearby.length > 0) toast(`${plural(nearby.length, "média")} à moins de 300 m.`, "info");
    map?.flyTo([place.latitude, place.longitude], 17, { duration: 0.6 });
  }

  function onPointClick(point: Point, event: L.LeafletMouseEvent) {
    if (!selecting && !event.originalEvent.ctrlKey && !event.originalEvent.metaKey) return setViewing(point.members.map((m) => m.id));
    setSelecting(true);
    setSelected((prev) => {
      const next = new Set(prev);
      const all = point.members.every((m) => prev.has(m.id));
      point.members.forEach((m) => (all ? next.delete(m.id) : next.add(m.id)));
      return next;
    });
  }

  async function saveMove() {
    if (!moving) return;
    setSavingMove(true);
    try {
      await updateMedia([moving.id], { ...moving.position, accuracy: null, address: null, country: null, addressPending: true });
      toast("Position enregistrée.");
      setMoving(null);
    } catch (err) {
      toastError(err);
    } finally {
      setSavingMove(false);
    }
  }

  const stopSelecting = () => {
    setSelecting(false);
    setSelected(new Set());
  };
  const viewed = viewing?.map((id) => media.find((m) => m.id === id)).filter((m) => m !== undefined) ?? [];
  const mapButton = "icon-btn !size-11 border border-line shadow-md";
  const select = "h-9 min-w-0 max-w-44 rounded-full border border-line bg-card pl-3 pr-2 !text-sm font-semibold text-ink shadow-md";

  return (
    <div className="absolute inset-0">
      <MapContainer
        ref={setMap}
        {...(initial.current ? { bounds: initial.current, boundsOptions: { padding: [70, 70], maxZoom: 17 } } : { center: [46.6, 2.5], zoom: 5 })}
        zoomControl={false}
        className="map-full z-0 size-full"
      >
        <ZoomControl position="bottomright" />
        <ScaleControl position="bottomleft" imperial={false} />
        <MapLayers />
        <ThumbLoader media={media} />
        <MarkerClusterGroup
          chunkedLoading
          showCoverageOnHover={false}
          maxClusterRadius={56}
          iconCreateFunction={(cluster: { getAllChildMarkers: () => { options: { icon?: PhotoIcon } }[] }) => {
            const icons = cluster.getAllChildMarkers().map((m) => m.options.icon?.options);
            return photoIcon(icons[0]?.cover ?? "", icons.reduce((sum, o) => sum + (o?.count ?? 1), 0));
          }}
        >
          {points.map((point) => {
            const [first] = point.members;
            const single = point.members.length === 1;
            const isSelected = point.members.every((m) => selected.has(m.id));
            return (
              <PointMarker
                key={point.key}
                point={point}
                signature={`${first.revs.thumb}|${point.members.length}|${first.direction}|${isSelected}`}
                icon={() => photoIcon(first.id, point.members.length, { direction: single ? first.direction : null, selected: isSelected, video: single && first.type === "video" })}
                onClick={onPointClick}
              />
            );
          })}
        </MarkerClusterGroup>
        {moving && (
          <Marker
            position={[moving.position.latitude, moving.position.longitude]}
            icon={pinIcon}
            draggable
            zIndexOffset={2000}
            eventHandlers={{
              dragend: (e) => {
                const { lat, lng } = e.target.getLatLng();
                setMoving((m) => m && { ...m, position: { latitude: lat, longitude: lng } });
              },
            }}
          />
        )}
        {tracking.position && <Marker position={[tracking.position.latitude, tracking.position.longitude]} icon={meIcon(tracking.position.heading)} interactive={false} zIndexOffset={1000} />}
      </MapContainer>

      <div className="pointer-events-none absolute left-3 right-16 top-3 z-10 flex max-w-md flex-col gap-2 [&>*]:pointer-events-auto">
        <MapSearch projects={withMedia} near={() => map ? { latitude: map.getCenter().lat, longitude: map.getCenter().lng } : undefined} onProject={setProject} onPlace={openPlace} />
        <div className="flex flex-wrap items-center gap-2">
          <select aria-label="Filtrer par projet" value={projectId} onChange={(e) => setProject(e.target.value)} className={select}>
            <option value="">Tous les projets</option>
            {withMedia.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
          {countries.length > 1 && (
            <select aria-label="Filtrer par pays" value={country} onChange={(e) => setCountry(e.target.value)} className={select}>
              <option value="">Tous les pays</option>
              {countries.map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
          )}
          <span className="rounded-full bg-black/60 px-3 py-1.5 text-sm font-semibold text-white">{plural(visible.length, "média")}</span>
        </div>
      </div>

      <div className="absolute bottom-28 right-2.5 z-10 flex flex-col gap-2">
        {media.length > 0 && (
          <button onClick={() => (selecting ? stopSelecting() : setSelecting(true))} aria-pressed={selecting} title="Sélectionner plusieurs repères" aria-label="Sélectionner plusieurs repères" className={`${mapButton} ${selecting ? "bg-accent-500 text-[#2b1700]" : "bg-card text-ink"}`}>
            <SquareDashedMousePointer className="size-5" />
          </button>
        )}
        <button onClick={tracking.toggle} aria-pressed={tracking.active} title="Ma position" aria-label="Afficher ma position" className={`${mapButton} ${tracking.active ? "bg-brand-600 text-white" : "bg-card text-ink"}`}>
          {tracking.active && !tracking.position ? <Spinner /> : <LocateFixed className="size-5" />}
        </button>
      </div>

      {media.length === 0 && (
        <p className="pointer-events-none absolute inset-x-6 bottom-12 z-10 mx-auto w-fit max-w-sm rounded-xl bg-card px-4 py-3 text-center text-sm shadow-lg">
          Vos photos géolocalisées apparaîtront ici.
        </p>
      )}
      {selecting && selected.size === 0 && (
        <p className="absolute inset-x-6 bottom-6 z-10 mx-auto w-fit rounded-xl bg-card px-4 py-3 text-sm font-semibold text-ink shadow-lg">Touchez les repères à sélectionner.</p>
      )}
      {selected.size > 0 && <BulkBar ids={[...selected]} onDone={stopSelecting} className="absolute inset-x-0 bottom-4" />}
      {moving && (
        <div className="absolute inset-x-3 bottom-4 z-10 mx-auto flex max-w-md flex-wrap items-center justify-between gap-3 rounded-2xl border border-line bg-card p-3 pl-4 shadow-xl">
          <p className="text-sm font-semibold text-ink">Faites glisser le repère orange.</p>
          <div className="flex gap-2">
            <button className="btn btn-ghost btn-sm" onClick={() => setMoving(null)} disabled={savingMove}><X className="size-4" />Annuler</button>
            <button className="btn btn-primary btn-sm" onClick={saveMove} disabled={savingMove}>{savingMove ? <Spinner className="size-4" /> : <Check className="size-4" />}Enregistrer</button>
          </div>
        </div>
      )}
      {viewed.length > 0 && (
        <Lightbox
          media={viewed}
          projectName={projectName}
          onClose={() => setViewing(null)}
          onEditPosition={(m) => {
            if (m.latitude === null || m.longitude === null) return;
            const position = { latitude: m.latitude, longitude: m.longitude };
            setViewing(null);
            setMoving({ id: m.id, position });
            map?.flyTo([m.latitude, m.longitude], Math.max(map.getZoom(), 18), { duration: 0.5 });
          }}
        />
      )}
    </div>
  );
}

/** L'icône n'est recréée que si son apparence change, pour éviter que les
 * vignettes clignotent à chaque mise à jour de la carte. */
function PointMarker({ point, signature, icon, onClick }: { point: Point; signature: string; icon: () => PhotoIcon; onClick: (p: Point, e: L.LeafletMouseEvent) => void }) {
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const stable = useMemo(icon, [signature]);
  return <Marker position={point.position} icon={stable} alt={plural(point.members.length, "média")} eventHandlers={{ click: (e) => onClick(point, e) }} />;
}

function useTracking(map: L.Map | null) {
  const [active, setActive] = useState(false);
  const [position, setPosition] = useState<(LatLng & { heading: number | null }) | null>(null);
  useEffect(() => {
    if (!active) return setPosition(null);
    let centered = false;
    const watch = navigator.geolocation.watchPosition(
      ({ coords }) => {
        setPosition({ latitude: coords.latitude, longitude: coords.longitude, heading: Number.isFinite(coords.heading) ? coords.heading : null });
        if (!centered) map?.flyTo([coords.latitude, coords.longitude], 17, { duration: 0.6 });
        centered = true;
      },
      (err) => {
        // Sans autorisation, aucune position ne viendra ; sinon le navigateur réessaie seul.
        if (err.code === err.PERMISSION_DENIED) {
          toast("Autorisez la localisation dans votre navigateur pour voir votre position.", "error");
          setActive(false);
        }
      },
      { enableHighAccuracy: true, maximumAge: 5000, timeout: 20000 },
    );
    return () => navigator.geolocation.clearWatch(watch);
  }, [active, map]);
  return { active, position, toggle: () => ("geolocation" in navigator ? setActive((a) => !a) : toast("La localisation n'est pas disponible sur cet appareil.", "error")) };
}
