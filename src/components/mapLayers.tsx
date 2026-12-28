import "leaflet/dist/leaflet.css";
import { createTileLayerComponent, type LayerProps } from "@react-leaflet/core";
import L from "leaflet";
import { LayersControl, TileLayer } from "react-leaflet";
import { tileBounds } from "@/lib/geo";

const IGN = "https://data.geopf.fr/wmts?SERVICE=WMTS&VERSION=1.0.0&REQUEST=GetTile&TILEMATRIXSET=PM&TILEMATRIX={z}&TILEROW={y}&TILECOL={x}&STYLE=normal";
const ITALY_WMS = "https://wms.cartografia.agenziaentrate.gov.it/inspire/wms/ows01.php";

/** Le cadastre italien ne connaît pas la projection des cartes web (3857),
 * seulement des coordonnées lat/lon (EPSG:6706) : chaque tuile est demandée
 * directement avec son emprise géographique, sans serveur intermédiaire. */
class ItalianCadastreLayer extends L.TileLayer {
  getTileUrl(coords: L.Coords): string {
    const b = tileBounds(coords.z, coords.x, coords.y);
    const params = new URLSearchParams({
      SERVICE: "WMS", VERSION: "1.3.0", REQUEST: "GetMap", LAYERS: "CP.CadastralParcel", STYLES: "", CRS: "EPSG:6706",
      BBOX: [b.south, b.west, b.north, b.east].join(","), WIDTH: "256", HEIGHT: "256", FORMAT: "image/png", TRANSPARENT: "true",
    });
    return `${ITALY_WMS}?${params}`;
  }
}
type ItalianProps = L.TileLayerOptions & LayerProps;
const ItalianCadastre = createTileLayerComponent<ItalianCadastreLayer, ItalianProps>(
  (props, context) => ({ instance: new ItalianCadastreLayer("", props), context }),
);

/** Fonds de carte et calques communs aux deux cartes de l'application. */
export function MapLayers() {
  return (
    <LayersControl position="topright">
      <LayersControl.BaseLayer checked name="Satellite">
        <TileLayer
          attribution="Images &copy; Esri, Maxar, Earthstar Geographics"
          url="https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}"
          maxNativeZoom={19} maxZoom={21} crossOrigin="anonymous"
        />
      </LayersControl.BaseLayer>
      <LayersControl.BaseLayer name="Plan (OpenStreetMap)">
        <TileLayer
          attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
          url="https://tile.openstreetmap.org/{z}/{x}/{y}.png"
          maxNativeZoom={19} maxZoom={21} crossOrigin="anonymous"
        />
      </LayersControl.BaseLayer>
      <LayersControl.Overlay name="Cadastre (France)">
        <TileLayer attribution="Cadastre &copy; IGN / DGFiP" url={`${IGN}&LAYER=CADASTRALPARCELS.PARCELLAIRE_EXPRESS&FORMAT=image/png`} minZoom={14} maxNativeZoom={19} maxZoom={21} crossOrigin="anonymous" />
      </LayersControl.Overlay>
      <LayersControl.Overlay name="Limites administratives (France)">
        <TileLayer attribution="Limites &copy; IGN" url={`${IGN}&LAYER=LIMITES_ADMINISTRATIVES_EXPRESS.LATEST&FORMAT=image/png`} minZoom={6} maxNativeZoom={16} maxZoom={21} crossOrigin="anonymous" />
      </LayersControl.Overlay>
      <LayersControl.Overlay name="Cadastre (Italie)">
        <ItalianCadastre attribution="Catasto &copy; Agenzia delle Entrate" minZoom={15} maxNativeZoom={19} maxZoom={21} />
      </LayersControl.Overlay>
    </LayersControl>
  );
}

export const pinIcon = L.divIcon({
  className: "",
  html: `<div style="position:relative;width:48px;height:48px;cursor:grab">
    <div class="pulse-ring" style="background:rgb(243 152 21 / 0.45)"></div>
    <div style="position:absolute;inset:10px;border-radius:50%;background:#f39815;border:3px solid #fff;box-shadow:0 2px 10px rgb(0 0 0 / 0.55)"></div>
  </div>`,
  iconSize: [48, 48],
  iconAnchor: [24, 24],
});
