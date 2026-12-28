import { Loader2, X } from "lucide-react";
import {
  useEffect, useId, useLayoutEffect, useRef, useState, useSyncExternalStore,
  type ReactNode,
} from "react";

/* ------------------------------------------------------------ Messages */

type Toast = { id: number; text: string; tone: "ok" | "error" | "info" };
let toasts: Toast[] = [];
let nextToast = 1;
const toastListeners = new Set<() => void>();
const emitToasts = () => toastListeners.forEach((l) => l());

export function toast(text: string, tone: Toast["tone"] = "ok") {
  const id = nextToast++;
  toasts = [...toasts.slice(-2), { id, text, tone }];
  emitToasts();
  setTimeout(() => dismissToast(id), tone === "error" ? 8000 : 4000);
}
function dismissToast(id: number) {
  toasts = toasts.filter((t) => t.id !== id);
  emitToasts();
}
export const toastError = (err: unknown) => toast(err instanceof Error ? err.message : String(err), "error");

const TONES = { ok: "bg-brand-800 text-white", info: "bg-brand-800 text-white", error: "bg-[#8f1d14] text-white" };

export function Toaster() {
  const list = useSyncExternalStore((l) => (toastListeners.add(l), () => toastListeners.delete(l)), () => toasts);
  const ref = useRef<HTMLDivElement>(null);
  // « popover » place les messages devant une fenêtre ouverte (couche supérieure) ;
  // le rouvrir à chaque message le remet au premier plan.
  const latest = list.at(-1)?.id;
  useEffect(() => {
    const el = ref.current;
    if (!latest || !el?.showPopover) return;
    if (el.matches(":popover-open")) el.hidePopover();
    el.showPopover();
  }, [latest]);
  return (
    <div
      ref={ref}
      popover="manual"
      aria-live="polite"
      className="pointer-events-none fixed inset-x-0 bottom-auto top-[calc(4rem+env(safe-area-inset-top))] z-[5000] m-0 flex w-full flex-col items-center gap-2 overflow-visible border-0 bg-transparent px-4 py-0"
    >
      {list.map((t) => (
        <div
          key={t.id}
          role={t.tone === "error" ? "alert" : "status"}
          className={`pointer-events-auto flex max-w-md animate-rise items-center gap-3 rounded-xl py-2.5 pl-4 pr-2 text-sm font-medium shadow-lg ${TONES[t.tone]}`}
        >
          <span>{t.text}</span>
          <button onClick={() => dismissToast(t.id)} className="rounded-full p-1.5 hover:bg-white/15" aria-label="Fermer le message">
            <X className="size-4" />
          </button>
        </div>
      ))}
    </div>
  );
}

/* ------------------------------------------------------------- Fenêtres */

export function Dialog({
  title, onClose, children, footer, wide = false,
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
  footer?: ReactNode;
  wide?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  useEffect(() => {
    const el = ref.current;
    if (el && !el.open) el.showModal();
  }, []);
  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onMouseDown={(e) => e.target === e.currentTarget && onClose()}
      className={`m-auto max-h-[90dvh] w-[calc(100%-2rem)] overflow-hidden rounded-2xl border border-line bg-card p-0 text-body shadow-2xl backdrop:bg-[#02141d]/60 open:animate-pop ${wide ? "max-w-2xl" : "max-w-md"}`}
    >
      <div className="flex max-h-[90dvh] flex-col">
        <div className="flex items-center justify-between gap-3 py-3 pl-5 pr-3">
          <h2 id={titleId} className="text-lg">{title}</h2>
          <button onClick={onClose} className="icon-btn text-muted hover:bg-soft" aria-label="Fermer">
            <X className="size-5" />
          </button>
        </div>
        <div className="overflow-y-auto px-5 pb-5">{children}</div>
        {footer && <div className="flex flex-wrap justify-end gap-2 border-t border-line px-5 py-3">{footer}</div>}
      </div>
    </dialog>
  );
}

type ConfirmRequest = {
  title: string;
  message: string;
  action: string;
  danger?: boolean;
  resolve: (ok: boolean) => void;
};
let confirmRequest: ConfirmRequest | null = null;
const confirmListeners = new Set<() => void>();
function setConfirm(value: ConfirmRequest | null) {
  confirmRequest = value;
  confirmListeners.forEach((l) => l());
}

/** Demande de confirmation ; renvoie true si l'action est validée. */
export function confirmAction(options: Omit<ConfirmRequest, "resolve">): Promise<boolean> {
  return new Promise((resolve) => setConfirm({ ...options, resolve }));
}

export function ConfirmHost() {
  const request = useSyncExternalStore(
    (l) => (confirmListeners.add(l), () => confirmListeners.delete(l)),
    () => confirmRequest,
  );
  if (!request) return null;
  const close = (ok: boolean) => {
    setConfirm(null);
    request.resolve(ok);
  };
  return (
    <Dialog
      title={request.title}
      onClose={() => close(false)}
      footer={
        <>
          <button className="btn btn-ghost" onClick={() => close(false)}>Annuler</button>
          <button className={`btn ${request.danger ? "bg-[#b42318] text-white hover:bg-[#8f1d14]" : "btn-primary"}`} onClick={() => close(true)}>
            {request.action}
          </button>
        </>
      }
    >
      <p className="text-[15px] leading-relaxed">{request.message}</p>
    </Dialog>
  );
}

/* ----------------------------------------------------------------- Menu */

export type MenuItem = { label: string; icon: ReactNode; onClick: () => void; danger?: boolean };

/** Menu flottant (clic droit, appui long ou bouton « ⋯ »). */
export function FloatingMenu({ x, y, items, onClose }: { x: number; y: number; items: MenuItem[]; onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const [position, setPosition] = useState({ left: x, top: y });

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const { width, height } = el.getBoundingClientRect();
    setPosition({
      left: Math.max(8, Math.min(x, window.innerWidth - width - 8)),
      top: Math.max(8, Math.min(y, window.innerHeight - height - 8)),
    });
    el.querySelector("button")?.focus();
  }, [x, y]);

  useEffect(() => {
    const outside = (e: PointerEvent) => !ref.current?.contains(e.target as Node) && onClose();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
      if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
      e.preventDefault();
      const buttons = [...(ref.current?.querySelectorAll("button") ?? [])];
      const at = buttons.indexOf(document.activeElement as HTMLButtonElement);
      buttons[(at + (e.key === "ArrowDown" ? 1 : -1) + buttons.length) % buttons.length]?.focus();
    };
    document.addEventListener("pointerdown", outside);
    document.addEventListener("keydown", onKey);
    window.addEventListener("scroll", onClose, { passive: true });
    return () => {
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("keydown", onKey);
      window.removeEventListener("scroll", onClose);
    };
  }, [onClose]);

  return (
    <div
      ref={ref}
      role="menu"
      style={position}
      className="fixed z-[3000] min-w-56 animate-pop overflow-hidden rounded-xl border border-line bg-card p-1 shadow-2xl"
    >
      {items.map((item) => (
        <button
          key={item.label}
          role="menuitem"
          onClick={() => {
            onClose();
            item.onClick();
          }}
          className={`flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-left text-sm font-medium hover:bg-soft ${item.danger ? "text-danger" : "text-ink"}`}
        >
          {item.icon}
          {item.label}
        </button>
      ))}
    </div>
  );
}

/* --------------------------------------------------------------- Divers */

export const Spinner = ({ className = "size-5" }: { className?: string }) => (
  <Loader2 className={`animate-spin ${className}`} aria-hidden />
);

export function PageLoader() {
  return (
    <div className="flex h-[60vh] items-center justify-center text-muted" role="status" aria-label="Chargement">
      <Spinner className="size-7" />
    </div>
  );
}

export function EmptyState({ icon, title, children, action }: { icon: ReactNode; title: string; children: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center rounded-2xl border border-dashed border-line px-6 py-14 text-center">
      <div className="mb-4 text-brand-500 [&_svg]:size-10">{icon}</div>
      <h2 className="text-lg">{title}</h2>
      <p className="mb-5 mt-1 max-w-sm text-[15px] text-muted">{children}</p>
      {action}
    </div>
  );
}

/** Flèche indiquant la direction de prise de vue. */
export function DirectionArrow({ degrees, className = "size-3.5" }: { degrees: number; className?: string }) {
  return (
    <svg viewBox="0 0 16 16" className={className} style={{ transform: `rotate(${degrees}deg)` }} aria-hidden>
      <path d="M8 1 13.500 14 8 11 2.500 14Z" fill="currentColor" />
    </svg>
  );
}

export function SelectDot({ selected, onToggle, label }: { selected: boolean; onToggle: () => void; label: string }) {
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={selected}
      aria-label={label}
      onClick={(e) => {
        e.preventDefault();
        e.stopPropagation();
        onToggle();
      }}
      className="absolute left-0 top-0 z-10 flex size-11 items-center justify-center"
    >
      <span
        className={`flex size-6 items-center justify-center rounded-full border-2 shadow transition ${
          selected ? "border-white bg-accent-500 text-[#2b1700]" : "border-white bg-black/35 text-transparent"
        }`}
      >
        <svg viewBox="0 0 16 16" className="size-3.5" aria-hidden>
          <path d="m3 8.500 3.200 3.200L13 5" fill="none" stroke="currentColor" strokeWidth="2.400" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </span>
    </button>
  );
}

export function useOnline(): boolean {
  return useSyncExternalStore(
    (l) => {
      window.addEventListener("online", l);
      window.addEventListener("offline", l);
      return () => {
        window.removeEventListener("online", l);
        window.removeEventListener("offline", l);
      };
    },
    () => navigator.onLine,
  );
}

export function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
