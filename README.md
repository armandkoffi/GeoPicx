# LakyMaps

Photos et vidéos de visite de site, géolocalisées. Chaque photo porte un bandeau avec le nom du projet, l'adresse, la date, la position GPS et la direction de prise de vue, puis se place sur la carte.

**Application en ligne : https://armandkoffi.github.io/LakyMaps/**

LakyMaps fonctionne entièrement dans le navigateur. Il n'y a ni serveur, ni base de données, ni abonnement :

- le code est hébergé gratuitement par GitHub Pages ;
- les photos restent sur l'appareil, et sont copiées dans **votre** Google Drive ou **votre** Dropbox si vous en connectez un ;
- l'application s'installe sur l'écran d'accueil et marche sans réseau.

## Fonctions

- Photo et vidéo avec GPS, boussole et adresse automatique, enregistrées dès le déclenchement
- Import de photos existantes : position, date et direction lues dans le fichier
- Recadrage, rotation, correction de la position, de la date et de l'adresse, avec annulation
- Carte satellite ou plan, cadastre français et italien, recherche d'adresse ou de coordonnées
- Actions groupées : déplacer, copier, commenter, supprimer
- Rapport PDF, export QGIS (Shapefile) et Google Earth (KML)
- Sauvegarde et restauration dans un fichier ZIP
- Synchronisation entre plusieurs appareils par votre cloud

## Connecter un cloud

Cette étape se fait une seule fois. Google et Dropbox demandent que l'application soit déclarée sous un identifiant public ; ce n'est pas un mot de passe. Le guide s'affiche aussi dans l'application.

| | Google Drive | Dropbox |
|---|---|---|
| Espace gratuit | 15 Go, partagés avec Gmail | 2 Go |
| Connexion | à confirmer d'un appui environ toutes les heures | permanente |
| Accès de LakyMaps | seulement les fichiers qu'il a créés | seulement son dossier d'application |

**Google Drive**

1. Dans [Google Cloud](https://console.cloud.google.com/projectcreate), créez un projet, puis activez l'[API Google Drive](https://console.cloud.google.com/apis/library/drive.googleapis.com).
2. Dans [Google Auth Platform](https://console.cloud.google.com/auth/overview), choisissez l'audience « Externe » et publiez l'application (« En production »).
3. Créez un client de type « Application Web » avec l'origine JavaScript `https://armandkoffi.github.io`.
4. Copiez l'ID client.

**Dropbox**

1. Dans la [console Dropbox](https://www.dropbox.com/developers/apps/create), créez une application « Scoped access », « App folder ».
2. Onglet Permissions : cochez `account_info.read`, `files.content.read` et `files.content.write`, puis « Submit ».
3. Onglet Settings : ajoutez la « Redirect URI » `https://armandkoffi.github.io/LakyMaps/`.
4. Copiez l'« App key ». Ne publiez jamais l'« App secret », LakyMaps n'en a pas besoin.

Saisissez l'identifiant dans l'application, ou inscrivez-le dans [`config.json`](config.json) pour qu'il soit actif sur tous les appareils :

```json
{
  "googleClientId": "….apps.googleusercontent.com",
  "dropboxAppKey": "…"
}
```

### Rangement dans le cloud

```
LakyMaps/
├── Lac nord/
│   ├── 2026-08-14_15h20_a1b2c3.jpg    photo avec bandeau
│   ├── Originaux/                     fichiers sans bandeau
│   └── Vignettes/
└── lakymaps-index.json                positions, adresses, commentaires
```

Ne modifiez pas `lakymaps-index.json` à la main : il relie les photos à leurs informations.

## Reprendre les données de l'ancienne version

L'ancienne version (Next.js, SQLite) se trouve dans l'historique, au commit `bdde297`. Le convertisseur lit sa base et son dossier de photos sans les modifier :

```bash
npm install
npm run convertir-ancienne-version -- --base prisma/dev.db --photos storage --email vous@exemple.com
```

Restaurez ensuite le ZIP obtenu dans Réglages, Sauvegarde.

## Développement

Node.js 22.13 ou plus récent.

```bash
npm install
npm run dev        # http://localhost:5173
npm test           # tests unitaires
npm run build      # version de production dans dist/
```

Chaque envoi sur la branche `main` lance les tests, puis met l'application en ligne.

## Limites

- Pas de partage entre collègues : chacun utilise son propre cloud. Pour transmettre un projet, utilisez le rapport PDF, les exports ou une sauvegarde ZIP.
- Sans cloud connecté, le navigateur peut effacer les photos s'il manque de place. Installez l'application, ou faites des sauvegardes.
- Les vidéos sont gardées telles quelles, sans compression.
- La caméra et le GPS exigent une adresse en HTTPS, ce que GitHub Pages fournit.

## Services utilisés

Adresses : [Photon](https://photon.komoot.io) (OpenStreetMap) et [IGN Géoplateforme](https://geoservices.ign.fr). Cartes : Esri, OpenStreetMap, IGN, Agenzia delle Entrate. Ces services reçoivent les lieux consultés, jamais les photos.
