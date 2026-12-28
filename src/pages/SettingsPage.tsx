import { CloudOff, Download, HardDrive, RefreshCw, Upload } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { CloudConnect } from "@/components/CloudConnect";
import { Spinner, confirmAction, downloadBlob, toast, toastError } from "@/components/ui";
import { exportBackup, importBackup } from "@/lib/backup";
import { PROVIDERS, disconnectCloud, freeLocalSpace, reconnectCloud, syncNow, useSyncState } from "@/lib/cloud/sync";
import type { CloudUsage } from "@/lib/cloud/provider";
import { formatBytes, formatDateTime, plural } from "@/lib/format";
import { QUALITY_PRESETS, type QualityPreset } from "@/lib/image";
import { updateSettings, useSettings, type Settings } from "@/lib/settings";

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="border-t border-line py-7 first-of-type:border-0 first-of-type:pt-2 md:grid md:grid-cols-[13rem_1fr] md:gap-8">
      <h2 className="mb-4 text-lg md:mb-0">{title}</h2>
      <div className="min-w-0">{children}</div>
    </section>
  );
}

export default function SettingsPage() {
  return (
    <div className="mx-auto max-w-3xl">
      <h1 className="mb-6 text-3xl">Réglages</h1>
      <Section title="Stockage cloud"><CloudSection /></Section>
      <Section title="Photos"><PhotoSection /></Section>
      <Section title="Cet appareil"><DeviceSection /></Section>
      <Section title="Sauvegarde"><BackupSection /></Section>
      <Section title="À propos">
        <p className="text-[15px] leading-relaxed">
          LakyMaps est une application gratuite, sans serveur ni publicité. Vos photos ne passent que par votre appareil et le cloud que vous choisissez.
          Pour trouver une adresse ou afficher la carte, seuls le lieu et le texte recherché sont envoyés à Photon (OpenStreetMap), à l'IGN et à Esri.
        </p>
      </Section>
    </div>
  );
}

function CloudSection() {
  const sync = useSyncState();
  const settings = useSettings();
  const [usage, setUsage] = useState<CloudUsage | null>(null);
  const provider = sync.connection ? PROVIDERS[sync.connection.provider] : null;

  useEffect(() => {
    setUsage(null);
    if (provider?.hasAccess()) provider.usage().then(setUsage, () => {});
  }, [provider, sync.lastSync]);

  if (!sync.connection || !provider) {
    return (
      <>
        <p className="mb-4 text-[15px]">
          Connectez votre propre cloud pour sauvegarder vos photos et les retrouver sur tous vos appareils. LakyMaps ne voit que le dossier qu'il y crée.
        </p>
        <CloudConnect />
      </>
    );
  }

  async function disconnect() {
    const ok = await confirmAction({
      title: `Déconnecter ${provider!.label} ?`,
      message: sync.pending > 0
        ? `${plural(sync.pending, "élément n'a", "éléments n'ont")} pas encore été envoyé. Vos photos restent sur cet appareil et dans votre cloud, mais ne seront plus synchronisées.`
        : "Vos photos restent sur cet appareil et dans votre cloud, mais ne seront plus synchronisées.",
      action: "Déconnecter",
    });
    if (ok) await disconnectCloud().catch(toastError);
  }

  const { account } = sync.connection;
  return (
    <>
      <p className="font-bold text-ink">{provider.label}</p>
      <p className="text-muted">{account.name}{account.email && `, ${account.email}`}</p>
      {usage && (
        <div className="mt-3 max-w-sm">
          {usage.total !== null && (
            <div className="h-2 overflow-hidden rounded-full bg-soft"><div className="h-full rounded-full bg-brand-500" style={{ width: `${Math.min(100, (usage.used / usage.total) * 100)}%` }} /></div>
          )}
          <p className="mt-1.5 text-sm text-muted">{formatBytes(usage.used)} utilisés{usage.total !== null && ` sur ${formatBytes(usage.total)}`}</p>
        </div>
      )}
      <p className="mt-3 text-[15px]" role="status">
        {sync.status === "syncing" ? (sync.progress ? `Envoi ${sync.progress.done + 1} sur ${sync.progress.total}…` : "Synchronisation…")
          : sync.status === "reauth" ? "La connexion a expiré. Vos photos restent enregistrées ici en attendant."
          : sync.status === "offline" ? "Hors ligne. L'envoi reprendra au retour du réseau."
          : sync.status === "error" ? <span className="text-danger">{sync.error}</span>
          : sync.pending > 0 ? `${plural(sync.pending, "élément")} à envoyer.`
          : sync.lastSync ? `Tout est à jour, dernière synchronisation le ${formatDateTime(sync.lastSync)}.` : "En attente de la première synchronisation."}
      </p>
      <div className="mt-4 flex flex-wrap gap-2">
        {sync.status === "reauth" ? (
          <button className="btn btn-accent" onClick={() => void reconnectCloud().catch(toastError)}><RefreshCw className="size-4" />Reconnecter</button>
        ) : (
          <button className="btn btn-primary" onClick={() => void syncNow({ manual: true })} disabled={sync.status === "syncing"}>
            {sync.status === "syncing" ? <Spinner className="size-4" /> : <RefreshCw className="size-4" />}Synchroniser
          </button>
        )}
        <button className="btn btn-ghost" onClick={disconnect}><CloudOff className="size-4" />Déconnecter</button>
      </div>
      <label className="mt-4 flex items-center gap-2.5 text-[15px]">
        <input type="checkbox" className="size-4.5 accent-brand-600" checked={settings.wifiOnly} onChange={(e) => updateSettings({ wifiOnly: e.target.checked })} />
        Ne pas synchroniser automatiquement en données mobiles (Android)
      </label>
    </>
  );
}

function PhotoSection() {
  const settings = useSettings();
  return (
    <div className="grid gap-4 sm:grid-cols-[1.3fr_1fr]">
      <div>
        <label className="label" htmlFor="s-quality">Qualité d'enregistrement</label>
        <select id="s-quality" className="field" value={settings.quality} onChange={(e) => updateSettings({ quality: e.target.value as QualityPreset })}>
          {Object.entries(QUALITY_PRESETS).map(([id, p]) => <option key={id} value={id}>{p.label}</option>)}
        </select>
      </div>
      <div>
        <label className="label" htmlFor="s-theme">Apparence</label>
        <select id="s-theme" className="field" value={settings.theme} onChange={(e) => updateSettings({ theme: e.target.value as Settings["theme"] })}>
          <option value="auto">Comme l'appareil</option>
          <option value="clair">Claire</option>
          <option value="sombre">Sombre</option>
        </select>
      </div>
    </div>
  );
}

function DeviceSection() {
  const sync = useSyncState();
  const [used, setUsed] = useState<number | null>(null);
  const [persistent, setPersistent] = useState(true);
  const [busy, setBusy] = useState(false);
  const measure = () => {
    void navigator.storage?.estimate?.().then((e) => setUsed(e.usage ?? null));
    void navigator.storage?.persisted?.().then(setPersistent);
  };
  useEffect(measure, []);

  async function free() {
    const ok = await confirmAction({
      title: "Libérer de l'espace ?",
      message: "Les photos déjà copiées dans votre cloud sont retirées de cet appareil. Les vignettes restent, et chaque photo se retélécharge quand vous l'ouvrez.",
      action: "Libérer",
    });
    if (!ok) return;
    setBusy(true);
    try {
      toast(`${formatBytes(await freeLocalSpace())} libérés.`);
      measure();
    } catch (err) {
      toastError(err);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <p className="text-[15px]">{used === null ? "Espace utilisé inconnu." : `LakyMaps utilise ${formatBytes(used)} sur cet appareil.`}</p>
      {!persistent && (
        <p className="mt-2 text-sm text-muted">
          Le navigateur peut effacer ces données s'il manque de place. Installez LakyMaps sur l'écran d'accueil ou connectez un cloud pour les protéger.
        </p>
      )}
      {sync.connection && <button className="btn btn-ghost mt-4" onClick={free} disabled={busy}>{busy ? <Spinner className="size-4" /> : <HardDrive className="size-4" />}Libérer de l'espace</button>}
    </>
  );
}

function BackupSection() {
  const inputRef = useRef<HTMLInputElement>(null);
  const [progress, setProgress] = useState<string | null>(null);

  async function run(task: () => Promise<string>) {
    setProgress("Préparation…");
    try {
      toast(await task());
    } catch (err) {
      toastError(err);
    } finally {
      setProgress(null);
    }
  }

  return (
    <>
      <p className="mb-4 text-[15px]">Un fichier ZIP avec tous vos projets, à garder où vous voulez. La restauration complète vos données sans rien effacer.</p>
      <div className="flex flex-wrap items-center gap-2">
        <button
          className="btn btn-ghost"
          disabled={progress !== null}
          onClick={() =>
            run(async () => {
              const { blob, missing } = await exportBackup((d, t) => setProgress(`${d} sur ${t}`));
              downloadBlob(blob, `LakyMaps sauvegarde ${new Date().toISOString().slice(0, 10)}.zip`);
              return missing > 0 ? `Sauvegarde créée, sans ${plural(missing, "fichier resté", "fichiers restés")} dans le cloud.` : "Sauvegarde créée.";
            })
          }
        >
          <Download className="size-4" />Créer une sauvegarde
        </button>
        <button className="btn btn-ghost" disabled={progress !== null} onClick={() => inputRef.current?.click()}><Upload className="size-4" />Restaurer</button>
        {progress && <span className="flex items-center gap-2 text-sm text-muted" role="status"><Spinner className="size-4" />{progress}</span>}
      </div>
      <input
        ref={inputRef}
        type="file"
        accept=".zip,application/zip"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = "";
          if (!file) return;
          void run(async () => {
            const { projects, media } = await importBackup(file, (d, t) => setProgress(t > 10_000 ? `${Math.round((d / t) * 100)} %` : `${d} sur ${t}`));
            return `${plural(projects, "projet")} et ${plural(media, "média")} restaurés.`;
          });
        }}
      />
    </>
  );
}
