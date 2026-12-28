import { useEffect } from "react";
import { MapContainer, Marker, ZoomControl, useMap, useMapEvents } from "react-leaflet";
import type { LatLng } from "@/lib/types";
import { MapLayers, pinIcon } from "./mapLayers";

function Behaviour({ position, onChange }: { position: LatLng; onChange: (p: LatLng) => void }) {
  const map = useMap();
  useMapEvents({ click: (e) => onChange({ latitude: e.latlng.lat, longitude: e.latlng.lng }) });
  useEffect(() => {
    // Suit la position seulement si elle est sortie de la vue (saisie, collage).
    const target: [number, number] = [position.latitude, position.longitude];
    if (!map.getBounds().contains(target)) map.setView(target, Math.max(map.getZoom(), 17));
  }, [map, position]);
  return null;
}

export default function PositionMap({ position, zoom, onChange }: { position: LatLng; zoom: number; onChange: (p: LatLng) => void }) {
  return (
    <MapContainer center={[position.latitude, position.longitude]} zoom={zoom} zoomControl={false} className="z-0 h-72 w-full overflow-hidden rounded-xl">
      <ZoomControl position="bottomright" />
      <MapLayers />
      <Behaviour position={position} onChange={onChange} />
      <Marker
        position={[position.latitude, position.longitude]}
        icon={pinIcon}
        draggable
        eventHandlers={{
          dragend: (e) => {
            const { lat, lng } = e.target.getLatLng();
            onChange({ latitude: lat, longitude: lng });
          },
        }}
      />
    </MapContainer>
  );
}
