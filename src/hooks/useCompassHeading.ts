import { useCallback, useEffect, useRef, useState } from "react";
import { normalizeDegrees } from "@/lib/geo";

export type CompassState = {
  /** 0-360, 0 = Nord, sens horaire. null tant qu'aucune lecture n'est arrivée. */
  heading: number | null;
  /** true si la lecture est réellement référencée au nord ; sinon elle peut dériver. */
  absolute: boolean;
};

type OrientationEventClass = { requestPermission?: () => Promise<"granted" | "denied"> };
type CompassEvent = DeviceOrientationEvent & { webkitCompassHeading?: number };

// Moyenne circulaire : lisse le bruit du magnétomètre sans saut de 359° à 0°.
const SMOOTHING = 0.15;

const orientationClass = () => window.DeviceOrientationEvent as unknown as OrientationEventClass | undefined;

export function useCompassHeading() {
  const [state, setState] = useState<CompassState>({ heading: null, absolute: false });
  const [needsPermission, setNeedsPermission] = useState(() => typeof orientationClass()?.requestPermission === "function");
  const vector = useRef<{ x: number; y: number } | null>(null);
  const frame = useRef<number | null>(null);

  useEffect(() => {
    if (!("DeviceOrientationEvent" in window)) return;

    function apply(raw: number, absolute: boolean) {
      const rad = ((raw + (screen.orientation?.angle ?? 0)) * Math.PI) / 180;
      const sample = { x: Math.sin(rad), y: Math.cos(rad) };
      const prev = vector.current ?? sample;
      const next = { x: prev.x + (sample.x - prev.x) * SMOOTHING, y: prev.y + (sample.y - prev.y) * SMOOTHING };
      vector.current = next;
      frame.current ??= requestAnimationFrame(() => {
        frame.current = null;
        const v = vector.current;
        if (v) setState({ heading: normalizeDegrees((Math.atan2(v.x, v.y) * 180) / Math.PI), absolute });
      });
    }

    function onOrientation(e: Event) {
      const event = e as CompassEvent;
      if (typeof event.webkitCompassHeading === "number") apply(event.webkitCompassHeading, true);
      else if (event.alpha !== null) apply(360 - event.alpha, event.absolute);
    }

    // Un seul canal : Android fournit l'événement « absolute », iOS non.
    const name = "ondeviceorientationabsolute" in window ? "deviceorientationabsolute" : "deviceorientation";
    window.addEventListener(name, onOrientation);
    return () => {
      window.removeEventListener(name, onOrientation);
      if (frame.current !== null) cancelAnimationFrame(frame.current);
      frame.current = null;
    };
  }, []);

  // iOS exige un accord explicite, demandé depuis un appui.
  const requestPermission = useCallback(async () => {
    try {
      await orientationClass()?.requestPermission?.();
    } catch {
      // refusé : la photo reste utilisable sans cap
    }
    setNeedsPermission(false);
  }, []);

  return { ...state, needsPermission: needsPermission && state.heading === null, requestPermission };
}
