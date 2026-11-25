// DocCells installée comme application depuis Chrome ou Edge (INSTALLATION.md).

const isTopWindow = () => {
  try {
    return window.self === window.top;
  } catch {
    return false;
  }
};

// Donnée par le navigateur quand DocCells peut être installée : jamais dans
// l'application installée, ni dans Firefox ou Safari. Écoutée dès le
// chargement (main.jsx) : elle peut précéder le premier rendu.
let offer = null;
const offerListeners = new Set();

const setOffer = (next) => {
  offer = next;
  offerListeners.forEach((listener) => listener());
};

window.addEventListener("beforeinstallprompt", (event) => {
  if (!isTopWindow()) return;
  event.preventDefault();
  setOffer(event);
});
window.addEventListener("appinstalled", () => setOffer(null));

// Pour useSyncExternalStore.
export const canInstallApp = () => offer !== null;
export const subscribeToInstallOffer = (listener) => {
  offerListeners.add(listener);
  return () => offerListeners.delete(listener);
};

// L'offre ne sert qu'une fois : le navigateur en donne une autre si
// l'utilisateur annule.
export const installApp = () => {
  const accepted = offer;
  setOffer(null);
  void accepted?.prompt();
};

// Fichiers ouverts depuis le système (double clic) : gardés jusqu'à ce que
// l'application les demande.
const installed =
  isTopWindow() && window.matchMedia("(display-mode: standalone)").matches;
const LAUNCH_WAIT_MS = 1000;

let fileListener = null;
let pendingHandles = [];
let announceLaunch;
const launch = new Promise((resolve) => {
  announceLaunch = resolve;
});

if (isTopWindow()) {
  window.launchQueue?.setConsumer(({ files }) => {
    announceLaunch(files.length > 0);
    // Un classeur par fenêtre (launch_type du manifeste).
    if (files.length === 0) return;
    if (fileListener) fileListener(files[0]);
    else pendingHandles.push(files[0]);
  });
}

// Si l'application s'ouvre sur un fichier du système.
export const isLaunchedWithFile = () =>
  installed && window.launchQueue
    ? Promise.race([
        launch,
        new Promise((resolve) => setTimeout(resolve, LAUNCH_WAIT_MS, false)),
      ])
    : Promise.resolve(false);

export const listenToLaunchedFiles = (listener) => {
  fileListener = listener;
  pendingHandles.splice(0).forEach((handle) => listener(handle));
  return () => {
    fileListener = null;
  };
};

// Copie hors ligne (sw.js, écrit par vite.config.js), dans le build de
// DocTools seulement.
if (import.meta.env.MODE === "doctools" && isTopWindow()) {
  navigator.serviceWorker
    ?.register("sw.js", { scope: "index" })
    .catch((error) => console.warn("Copie hors ligne indisponible :", error));
}
