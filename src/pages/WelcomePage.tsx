import { useNavigate } from "react-router-dom";
import { CloudConnect } from "@/components/CloudConnect";
import { updateSettings } from "@/lib/settings";

export function WelcomePage() {
  const navigate = useNavigate();
  const start = () => {
    updateSettings({ welcomed: true });
    navigate("/projets");
  };

  return (
    <div className="grid min-h-dvh lg:grid-cols-2">
      <section className="flex flex-col justify-between gap-10 bg-brand-800 px-6 py-8 text-white sm:px-12 lg:py-12">
        <p className="flex items-center gap-2 font-heading text-xl font-extrabold">
          <img src="./favicon.svg" alt="" className="size-9" />
          LakyMaps
        </p>
        <div className="max-w-lg">
          <h1 className="text-3xl leading-tight text-white sm:text-5xl">Chaque photo de chantier, au bon endroit sur la carte.</h1>
          <p className="mt-5 text-lg leading-relaxed text-brand-100">
            Position, adresse, date et direction de prise de vue sont incrustées sur l'image, même sans réseau.
          </p>
        </div>
        <StampPreview />
      </section>

      <section className="flex items-center px-6 py-10 sm:px-12">
        <div className="w-full max-w-lg">
          <h2 className="text-2xl">Où ranger vos photos ?</h2>
          <p className="mb-6 mt-2 text-muted">
            Elles restent chez vous : LakyMaps n'a pas de serveur et ne reçoit aucune de vos données.
          </p>
          <CloudConnect onConnected={start} />
          <div className="my-6 flex items-center gap-3 text-sm text-muted before:h-px before:flex-1 before:bg-line after:h-px after:flex-1 after:bg-line">
            ou
          </div>
          <button className="btn btn-primary w-full" onClick={start}>Commencer sans compte</button>
          <p className="mt-3 text-sm text-muted">
            Les photos sont alors gardées sur cet appareil uniquement. Vous pourrez connecter un cloud plus tard sans rien perdre.
          </p>
        </div>
      </section>
    </div>
  );
}

/** Aperçu du bandeau tel qu'il est incrusté sur les photos. */
function StampPreview() {
  return (
    <div className="relative hidden max-w-lg overflow-hidden rounded-2xl sm:block" aria-hidden>
      <svg viewBox="0 0 480 270" className="block w-full">
        <rect width="480" height="270" fill="#a3d6e8" />
        <circle cx="392" cy="62" r="24" fill="#ffcf85" />
        <path d="M0 150 90 96l74 44 92-70 104 74 120-40v166H0Z" fill="#3aa1c7" />
        <path d="M0 176h480v94H0Z" fill="#006f9c" />
        <g fill="#00344a">
          {[0, 1, 2, 3, 4, 5].map((i) => <path key={i} d={`M${70 + i * 58} 186h50l-7 22h-50Z`} />)}
        </g>
        <path d="M0 196h480v74H0Z" fill="#00141e" fillOpacity=".78" />
        <rect x="16" y="208" width="3" height="50" fill="#f39815" />
        <g fill="#fff" fontFamily="Arial, sans-serif">
          <text x="28" y="221" fontSize="14" fontWeight="700">Centrale flottante, lac nord</text>
          <text x="28" y="238" fontSize="10.500">Chemin de la Digue, 33650 Saucats, France</text>
          <text x="28" y="254" fontSize="10.500">14 août 2026, 15:20   •   44.654812, -0.596341 (±4 m)</text>
        </g>
        <circle cx="440" cy="233" r="24" fill="#000" fillOpacity=".45" stroke="#fff" strokeOpacity=".75" strokeWidth="1.500" />
        <path d="m440 217 5 17-5-3-5 3Z" fill="#fca527" transform="rotate(45 440 233)" />
      </svg>
    </div>
  );
}
