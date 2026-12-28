import { ExternalLink } from "lucide-react";
import { useEffect, useState } from "react";
import { preloadGoogle } from "@/lib/cloud/google";
import type { CloudId } from "@/lib/cloud/provider";
import { connectCloud } from "@/lib/cloud/sync";
import { dropboxAppKey, googleClientId, updateSettings, useSettings } from "@/lib/settings";
import { Dialog, Spinner, toast, toastError } from "./ui";

const siteAddress = () => location.origin + location.pathname;

function CopyValue({ value }: { value: string }) {
  return (
    <button
      type="button"
      onClick={() => navigator.clipboard.writeText(value).then(() => toast("Copié."), () => {})}
      title="Copier"
      className="my-1 block w-full break-all rounded-lg bg-soft px-3 py-2 text-left font-mono text-[13px] text-ink"
    >
      {value}
    </button>
  );
}

const linkClass = "inline-flex items-center gap-1 font-semibold text-link underline underline-offset-2";
const Out = ({ href, children }: { href: string; children: string }) => (
  <a href={href} target="_blank" rel="noreferrer" className={linkClass}>
    {children}
    <ExternalLink className="size-3.5" />
  </a>
);

/** Guide de création (gratuite) de l'identifiant qui relie le site au cloud. */
function SetupDialog({ cloud, onClose, onReady }: { cloud: CloudId; onClose: () => void; onReady: () => void }) {
  const settings = useSettings();
  const isGoogle = cloud === "google";
  const [value, setValue] = useState(isGoogle ? settings.googleClientId : settings.dropboxAppKey);
  const clean = value.trim();
  const valid = isGoogle ? /^[\w-]+\.apps\.googleusercontent\.com$/.test(clean) : /^[a-z0-9]{10,20}$/.test(clean);

  return (
    <Dialog
      title={isGoogle ? "Relier Google Drive" : "Relier Dropbox"}
      wide
      onClose={onClose}
      footer={
        <button
          className="btn btn-primary"
          disabled={!valid}
          onClick={() => {
            updateSettings(isGoogle ? { googleClientId: clean } : { dropboxAppKey: clean });
            onReady();
          }}
        >
          Enregistrer et se connecter
        </button>
      }
    >
      <p className="mb-4 text-[15px]">
        À faire une seule fois, gratuitement. Cet identifiant autorise ce site, et lui seul, à ranger vos photos dans votre{" "}
        {isGoogle ? "Drive" : "Dropbox"}. Ce n'est pas un mot de passe.
      </p>
      {isGoogle ? (
        <ol className="list-decimal space-y-3 pl-5 text-[15px] marker:font-bold marker:text-ink">
          <li>
            Ouvrez <Out href="https://console.cloud.google.com/projectcreate">Google Cloud</Out> et créez un projet nommé LakyMaps.
          </li>
          <li>
            Activez l'<Out href="https://console.cloud.google.com/apis/library/drive.googleapis.com">API Google Drive</Out>.
          </li>
          <li>
            Dans <Out href="https://console.cloud.google.com/auth/overview">Google Auth Platform</Out>, renseignez le nom et votre
            e-mail, choisissez l'audience « Externe », puis publiez l'application (« En production »).
          </li>
          <li>
            Dans <Out href="https://console.cloud.google.com/auth/clients/create">Clients</Out>, créez un client « Application Web »
            et ajoutez cette origine JavaScript autorisée :
            <CopyValue value={location.origin} />
          </li>
          <li>Copiez l'ID client obtenu ci-dessous.</li>
        </ol>
      ) : (
        <ol className="list-decimal space-y-3 pl-5 text-[15px] marker:font-bold marker:text-ink">
          <li>
            Ouvrez la <Out href="https://www.dropbox.com/developers/apps/create">console Dropbox</Out> et créez une application :
            « Scoped access », puis « App folder » (elle ne verra que son propre dossier).
          </li>
          <li>
            Dans l'onglet Permissions, cochez <b>account_info.read</b>, <b>files.content.read</b> et <b>files.content.write</b>,
            puis « Submit ».
          </li>
          <li>
            Dans l'onglet Settings, ajoutez cette adresse dans « Redirect URIs » :
            <CopyValue value={siteAddress()} />
          </li>
          <li>Copiez l'« App key » ci-dessous (pas l'« App secret »).</li>
        </ol>
      )}
      <label className="label mt-5" htmlFor="cloud-id">{isGoogle ? "ID client Google" : "App key Dropbox"}</label>
      <input
        id="cloud-id"
        className="field font-mono text-sm"
        value={value}
        onChange={(e) => setValue(e.target.value)}
        placeholder={isGoogle ? "1234567890-abc.apps.googleusercontent.com" : "ex. a1b2c3d4e5f6g7h"}
        autoComplete="off"
        spellCheck={false}
      />
      {clean && !valid && <p className="mt-1.5 text-sm text-danger">{isGoogle ? "Un ID client se termine par .apps.googleusercontent.com." : "Une App key contient environ 15 lettres minuscules et chiffres."}</p>}
    </Dialog>
  );
}

const CLOUDS: { id: CloudId; name: string; detail: string }[] = [
  { id: "google", name: "Google Drive", detail: "15 Go gratuits. Connexion à confirmer d'un appui quand elle expire (toutes les heures)." },
  { id: "dropbox", name: "Dropbox", detail: "2 Go gratuits. Reste connecté en permanence." },
];

export function CloudConnect({ onConnected }: { onConnected?: () => void }) {
  const [setup, setSetup] = useState<CloudId | null>(null);
  const [busy, setBusy] = useState<CloudId | null>(null);

  useEffect(() => {
    if (googleClientId()) void preloadGoogle().catch(() => {});
  }, []);

  async function connect(id: CloudId) {
    if (!(id === "google" ? googleClientId() : dropboxAppKey())) return setSetup(id);
    setBusy(id);
    try {
      await connectCloud(id);
      toast("Cloud connecté. Vos photos y seront copiées automatiquement.");
      onConnected?.();
    } catch (err) {
      toastError(err);
    } finally {
      setBusy(null);
    }
  }

  return (
    <>
      <div className="grid gap-3 sm:grid-cols-2">
        {CLOUDS.map((cloud) => (
          <button
            key={cloud.id}
            onClick={() => connect(cloud.id)}
            disabled={busy !== null}
            className="card p-4 text-left transition hover:border-brand-400 hover:bg-soft disabled:opacity-60"
          >
            <span className="flex items-center justify-between gap-2 font-bold text-ink">
              Connecter {cloud.name}
              {busy === cloud.id && <Spinner className="size-4" />}
            </span>
            <span className="mt-1 block text-sm text-muted">{cloud.detail}</span>
          </button>
        ))}
      </div>
      {setup && (
        <SetupDialog
          cloud={setup}
          onClose={() => setSetup(null)}
          onReady={() => {
            const id = setup;
            setSetup(null);
            void connect(id);
          }}
        />
      )}
    </>
  );
}
