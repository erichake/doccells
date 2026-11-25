# DocCells installable

Application web installable depuis Chrome ou Edge (2026-11-25), sur le modèle
de DocGeo (`EDITOR.md` de docgeo_MAIN, « Application installable ») : usage
hors ligne, ouverture des `.dcls` et `.xlsx` par le système. Tests :
`tests/browser/installedApp.browser.mjs`. Manuel : page `installer`.

- `public/doccells.webmanifest` : portée `index` (préfixe d'adresse), pour que
  le manuel s'ouvre dans le navigateur. L'adresse du dossier seul n'y étant
  pas, `index.html` la remplace par `index.html` (page de premier niveau
  seulement). Pas d'`id` : c'est `start_url`.
- Menu Fichier (`src/features/pwa/installedApp.js`) : « Installer DocCells sur
  cet ordinateur… », seulement quand le navigateur le propose
  (`beforeinstallprompt`).
- Fichiers reçus du système : `window.launchQueue`, un par fenêtre
  (`launch_type`). Une fenêtre ouverte sur un fichier ne propose pas de
  récupérer une copie de secours ; celle-ci reste pour un lancement ordinaire.
- Copies de secours (`indexedDbAutosave.js`) : une par fenêtre, avec un verrou
  (`navigator.locks`) ; seules celles de fenêtres fermées sont proposées.
- Service worker `sw.js`, écrit par `vite.config.js` dans le build de DocTools
  seulement : fichiers de l'application en cache, la page demandée d'abord au
  réseau. Mises à jour : cycle par défaut du navigateur.
- **Pages qui intègrent DocCells (DocShare, DocGeo)** : rien ne les concerne.
  Le worker ne répond ni à une iframe ni à ses requêtes ; installation,
  fichiers du système, verrou et changement d'adresse sont réservés à la page
  de premier niveau.
- Icônes : `node tools/icons.mjs` (application : dessin de `favicon.png` ;
  documents : `file_dcls*.png`, `file_xlsx.png`).

## Icônes des fichiers

Chrome ignore celles du manifeste. Trois scripts que l'utilisateur lance,
dérivés de ceux de DocGeo, éprouvés là-bas : `public/macos-icons.sh`,
`windows-icons.ps1`, `linux-icons.sh`. Ne pas s'écarter de leurs recettes
(voir `EDITOR.md` de DocGeo pour les échecs passés).

- macOS : essayé sur macOS 27.2 le 2026-11-25 (type `.dcls` inconnu avant,
  icône après, retour à l'état d'avant à la désinstallation), sans le
  redémarrage du Finder, repris tel quel de DocGeo.
- Windows et Linux : non réessayés pour DocCells. Différence avec DocGeo :
  sous Windows, le script donne aussi une icône aux `.xlsx` que DocCells ouvre
  (une seule clé de plus, retirée seulement si c'est la nôtre).

### Pourquoi pas d'icône pour .xlsx sur Mac et Linux

- macOS déclare lui-même `org.openxmlformats.spreadsheetml.sheet` (`imported
  core trusted`). Essayé : un type exporté concurrent, le même type redéclaré,
  l'application lancée une fois (« trusted ») : tous restent `inactive`.
  Seule compte `CFBundleTypeIconFile` de l'application par défaut, que Chrome
  ne déclare pas. Une application relais (AppleScript, `open -a DocCells`)
  fonctionne mais double l'application dans « Ouvrir avec ». Attention aux
  essais : une application dans `/tmp` est `launch-disabled`, et changer
  l'application par défaut par programme affiche une confirmation.
- Linux : les thèmes ont déjà une icône de tableur, prioritaire sur `hicolor`
  (déduit du code de GTK, non essayé).
