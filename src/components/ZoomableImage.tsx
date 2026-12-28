import { Maximize, ZoomIn, ZoomOut } from "lucide-react";
import { TransformComponent, TransformWrapper } from "react-zoom-pan-pinch";

/** Image avec zoom (molette, pincement, double appui). */
export function ZoomableImage({ src, alt }: { src: string; alt: string }) {
  return (
    <TransformWrapper minScale={1} maxScale={8} centerOnInit doubleClick={{ mode: "toggle", step: 2 }} wheel={{ step: 0.2 }}>
      {({ zoomIn, zoomOut, resetTransform }) => (
        <>
          <TransformComponent wrapperStyle={{ width: "100%", height: "100%" }} contentStyle={{ width: "100%", height: "100%" }}>
            <img src={src} alt={alt} className="size-full object-contain" draggable={false} />
          </TransformComponent>
          <div className="absolute right-3 top-3 z-10 flex gap-1.5 text-white">
            <button type="button" className="icon-btn bg-black/60 hover:bg-black/80" onClick={() => zoomOut()} aria-label="Dézoomer"><ZoomOut className="size-5" /></button>
            <button type="button" className="icon-btn bg-black/60 hover:bg-black/80" onClick={() => zoomIn()} aria-label="Zoomer"><ZoomIn className="size-5" /></button>
            <button type="button" className="icon-btn bg-black/60 hover:bg-black/80" onClick={() => resetTransform()} aria-label="Image entière"><Maximize className="size-5" /></button>
          </div>
        </>
      )}
    </TransformWrapper>
  );
}
