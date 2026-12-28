import { Check, CloudAlert, CloudOff, CloudUpload, HardDrive, RefreshCw } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { PROVIDERS, reconnectCloud, syncNow, useSyncState } from "@/lib/cloud/sync";
import { Spinner, toastError } from "./ui";

/** État de la synchronisation, toujours visible. Un appui synchronise, ou
 * renouvelle la connexion si elle a expiré. */
export function CloudStatus() {
  const sync = useSyncState();
  const navigate = useNavigate();
  const label = sync.connection ? PROVIDERS[sync.connection.provider].label : "";

  let icon = <Check className="size-4" />;
  let text = "À jour";
  let tone = "text-body hover:bg-soft";
  let title = `Tout est enregistré dans ${label}`;
  let action: () => void = () => void syncNow({ manual: true });

  if (!sync.connection) {
    icon = <HardDrive className="size-4" />;
    text = "Sur cet appareil";
    title = "Vos photos ne sont que sur cet appareil. Connecter un cloud";
    action = () => navigate("/reglages");
  } else if (sync.status === "syncing") {
    icon = <Spinner className="size-4" />;
    text = sync.progress ? `Envoi ${sync.progress.done + 1}/${sync.progress.total}` : "Synchronisation";
    title = `Synchronisation avec ${label}`;
  } else if (sync.status === "reauth") {
    icon = <RefreshCw className="size-4" />;
    text = sync.pending ? `Reconnecter (${sync.pending} à envoyer)` : "Reconnecter";
    tone = "bg-accent-500 text-[#2b1700] hover:bg-accent-400";
    title = `La connexion à ${label} a expiré : appuyez pour la renouveler`;
    action = () => void reconnectCloud().catch(toastError);
  } else if (sync.status === "offline") {
    icon = <CloudOff className="size-4" />;
    text = sync.pending ? `Hors ligne, ${sync.pending} en attente` : "Hors ligne";
    title = "L'envoi reprendra au retour de la connexion";
  } else if (sync.status === "error") {
    icon = <CloudAlert className="size-4" />;
    text = "Erreur de synchro";
    tone = "text-danger hover:bg-danger/10";
    title = `${sync.error} Appuyez pour réessayer`;
  } else if (sync.pending > 0 || sync.unsent) {
    icon = <CloudUpload className="size-4" />;
    text = sync.pending > 0 ? `${sync.pending} à envoyer` : "À envoyer";
    title = `Envoyer vers ${label}`;
  }

  return (
    <button onClick={action} title={title} className={`flex min-h-10 items-center gap-1.5 whitespace-nowrap rounded-full px-3 text-sm font-semibold transition ${tone}`}>
      {icon}
      {text}
    </button>
  );
}
