export type FileKind = "original" | "stamped" | "thumb";
export const FILE_KINDS: FileKind[] = ["thumb", "stamped", "original"];

/** Fichier déjà envoyé dans le cloud. `rev` permet de savoir si la copie
 * distante correspond toujours à la version courante du fichier. */
export type RemoteFile = { rev: string; ref: string; folder: string };

export type RemoteFiles = {
  /** Compte cloud auquel appartiennent ces références, ex. "google:1234". */
  account: string;
  files: Partial<Record<string, RemoteFile>>;
};

type SyncedRecord = {
  id: string;
  createdAt: string;
  updatedAt: string;
  /** Marque de suppression conservée pour propager l'effacement aux autres appareils. */
  deleted?: boolean;
  /** Élément supprimé dont les fichiers ont déjà été effacés du cloud. */
  purged?: boolean;
  remote?: RemoteFiles | null;
};

export type Project = SyncedRecord & {
  name: string;
  address: string | null;
  description: string | null;
  /** Lien libre vers un dossier de référence (SharePoint, Drive...). */
  folderUrl: string | null;
  coverRev: string | null;
};

export type CropData = { x: number; y: number; width: number; height: number; rotation: number };

export type Media = SyncedRecord & {
  projectId: string;
  type: "photo" | "video";
  ext: string;
  mime: string;
  capturedAt: string;
  latitude: number | null;
  longitude: number | null;
  accuracy: number | null;
  address: string | null;
  country: string | null;
  /** true tant que l'adresse n'a pas pu être recherchée (hors ligne). */
  addressPending: boolean;
  note: string | null;
  direction: number | null;
  crop: CropData | null;
  groupId: string | null;
  duration: number | null;
  revs: Partial<Record<FileKind, string>>;
};

export type StoredBlob = { key: string; rev: string; blob: Blob };

export type LatLng = { latitude: number; longitude: number };
