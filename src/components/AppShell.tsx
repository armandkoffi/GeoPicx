import { Camera, FolderKanban, Map, Settings } from "lucide-react";
import { Link, NavLink, Outlet, useLocation } from "react-router-dom";
import { CloudStatus } from "./CloudStatus";

const TABS = [
  { to: "/projets", label: "Projets", icon: FolderKanban },
  { to: "/carte", label: "Carte", icon: Map },
  { to: "/reglages", label: "Réglages", icon: Settings },
];

function Logo() {
  return (
    <Link to="/projets" className="flex items-center gap-2 font-heading text-lg font-extrabold text-ink">
      <img src="./favicon.svg" alt="" className="size-8" />
      LakyMaps
    </Link>
  );
}

export function AppShell() {
  const { pathname } = useLocation();
  const fullBleed = pathname.startsWith("/carte");
  // Pendant la prise de vue, tout l'écran est réservé à l'appareil photo.
  const immersive = pathname.startsWith("/capture/");
  const projectId = /^\/projet\/([\w-]+)/.exec(pathname)?.[1];
  const captureLink = projectId ? `/capture/${projectId}` : "/capture";

  return (
    <div className={`flex flex-col ${fullBleed ? "h-dvh" : "min-h-dvh"}`}>
      <header className="sticky top-0 z-30 border-b border-line bg-card pt-[env(safe-area-inset-top)]">
        <div className="mx-auto flex h-14 max-w-6xl items-center justify-between gap-3 px-4">
          <div className="flex items-center gap-6">
            <Logo />
            <nav aria-label="Navigation principale" className="hidden gap-1 md:flex">
              {TABS.map(({ to, label }) => (
                <NavLink
                  key={to}
                  to={to}
                  className={({ isActive }) =>
                    `rounded-lg px-3 py-2 text-[15px] font-semibold transition ${isActive ? "bg-soft text-ink" : "text-muted hover:text-ink"}`
                  }
                >
                  {label}
                </NavLink>
              ))}
            </nav>
          </div>
          <div className="flex items-center gap-2">
            <CloudStatus />
            <Link to={captureLink} className="btn btn-accent btn-sm hidden md:inline-flex">
              <Camera className="size-4" />
              Prendre une photo
            </Link>
          </div>
        </div>
      </header>

      <main className={fullBleed ? "relative min-h-0 flex-1" : "mx-auto w-full max-w-6xl flex-1 px-4 pb-28 pt-6 md:pb-12"}>
        <Outlet />
      </main>

      {!immersive && (
        <nav
          aria-label="Navigation principale"
          className={`${fullBleed ? "" : "fixed inset-x-0 bottom-0"} z-30 grid grid-cols-4 border-t border-line bg-card pb-[env(safe-area-inset-bottom)] md:hidden`}
        >
          <MobileTab {...TABS[0]} />
          <MobileTab {...TABS[1]} />
          <Link to={captureLink} className="flex h-16 flex-col items-center justify-end gap-0.5 pb-2 text-xs font-semibold text-ink">
            <span className="-mt-6 flex size-14 items-center justify-center rounded-full border-4 border-card bg-accent-500 text-[#2b1700] shadow-md">
              <Camera className="size-6" />
            </span>
            Photo
          </Link>
          <MobileTab {...TABS[2]} />
        </nav>
      )}
    </div>
  );
}

function MobileTab({ to, label, icon: Icon }: (typeof TABS)[number]) {
  return (
    <NavLink
      to={to}
      className={({ isActive }) =>
        `flex h-16 flex-col items-center justify-end gap-1 pb-2 text-xs font-semibold ${isActive ? "text-link" : "text-muted"}`
      }
    >
      <Icon className="size-6" />
      {label}
    </NavLink>
  );
}
