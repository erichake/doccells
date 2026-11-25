import {
  RECOVERY_STORE_NAME,
  runStoreRequest,
} from "../persistence/indexedDbDatabase.js";
import { getFormulaDisplayValue } from "../workbook/excelDateFormulaUtils.js";

// Une copie par fenêtre. Chaque fenêtre tient un verrou à son nom : une copie
// dont le verrou n'est plus tenu est celle d'une fenêtre fermée. Sans verrous
// (page non sécurisée), toute copie est celle d'une autre session.
const LOCK_PREFIX = "doccells-recovery-";
const SNAPSHOT_KEY =
  globalThis.crypto?.randomUUID?.() || `${Date.now()}-${Math.random()}`;

// À appeler une fois, dans une fenêtre qui enregistre.
export const holdRecoveryLock = () => {
  globalThis.navigator?.locks
    ?.request(LOCK_PREFIX + SNAPSHOT_KEY, () => new Promise(() => {}))
    .catch(() => {});
};

const openWindowKeys = async () => {
  const locks = await globalThis.navigator?.locks?.query?.();
  return new Set(
    (locks?.held ?? [])
      .filter(({ name }) => name.startsWith(LOCK_PREFIX))
      .map(({ name }) => name.slice(LOCK_PREFIX.length)),
  );
};

const deleteSnapshot = (key) =>
  runStoreRequest(RECOVERY_STORE_NAME, "readwrite", (store) => store.delete(key));

export const AUTOSAVE_DEBOUNCE_MS = 800;

const dataToCelldata = (data) => {
  const celldata = [];
  if (!Array.isArray(data)) return celldata;

  data.forEach((row, r) => {
    if (!Array.isArray(row)) return;
    row.forEach((cell, c) => {
      if (cell == null) return;
      celldata.push({
        r,
        c,
        v: typeof cell === "object" ? cell : { v: cell, m: String(cell) },
      });
    });
  });

  return celldata;
};

const sanitizeCell = (cell) => {
  if (
    !cell?.v ||
    typeof cell.v !== "object" ||
    cell.v.m !== undefined ||
    cell.v.v == null
  ) {
    return cell;
  }

  const value = { ...cell.v };
  const displayValue = getFormulaDisplayValue(value.v, value);
  if (displayValue === undefined) {
    delete value.m;
  } else {
    value.m = displayValue;
  }
  return { ...cell, v: value };
};

const hasEntries = (value) =>
  Array.isArray(value)
    ? value.length > 0
    : Boolean(value && typeof value === "object" && Object.keys(value).length > 0);

const hasNonDefaultSizes = (sizes, defaultSize) =>
  Boolean(
    sizes &&
      typeof sizes === "object" &&
      Object.values(sizes).some((size) => Number(size) !== defaultSize),
  );

const hasMeaningfulCell = (cell) => {
  const value = cell?.v;
  if (value == null) return false;
  if (typeof value !== "object") return value !== "";

  if (value.v != null && value.v !== "") return true;
  if (value.m != null && value.m !== "") return true;
  if (value.f) return true;

  return Object.keys(value).some(
    (key) => !["v", "m", "f", "VF", "_dcCf"].includes(key),
  );
};

const DEFAULT_SHEET_NAME_RE =
  /^(Sheet|Feuille|Hoja|工作表|Folha|Tabelle|Φύλλο|Foglio|Blad|Лист|शीट)\s*\d+$/i;

export const hasMeaningfulRecoveryContent = (sheets) => {
  if (!Array.isArray(sheets) || sheets.length === 0) return false;
  if (sheets.length > 1) return true;

  return sheets.some((sheet) => {
    const cells =
      Array.isArray(sheet.celldata) && sheet.celldata.length > 0
        ? sheet.celldata
        : dataToCelldata(sheet.data);
    if (cells.some(hasMeaningfulCell)) return true;
    if (!DEFAULT_SHEET_NAME_RE.test(String(sheet.name || ""))) return true;
    if (sheet.showGridLines === false || sheet.showGridLines === 0) return true;
    if (sheet.frozen || sheet.filter || sheet.filter_select) return true;
    if (hasEntries(sheet.images)) return true;
    if (hasEntries(sheet.customCharts)) return true;
    if (hasEntries(sheet.customConditionalFormatting)) return true;
    if (hasEntries(sheet.dataVerification)) return true;

    const config = sheet.config || {};
    if (hasNonDefaultSizes(config.columnlen, 99)) return true;
    if (hasNonDefaultSizes(config.rowlen, 19)) return true;

    return [
      config.colhidden,
      config.rowhidden,
      config.borderInfo,
      config.merge,
      config.authority,
    ].some(hasEntries);
  });
};

// FortuneSheet reconstruit sa grille depuis `celldata` au montage. Les
// valeurs numériques ont besoin de leur représentation d'affichage `m` pour
// être dessinées dans le canvas. On répare les anciens instantanés qui n'en
// ont pas et on retire `data`, représentation vivante et redondante.
export const prepareSheetsForRecovery = (sheets) =>
  (sheets || []).map((sheet) => {
    const preparedSheet = { ...sheet };
    const sourceCells =
      Array.isArray(sheet.celldata) && sheet.celldata.length > 0
        ? sheet.celldata
        : dataToCelldata(sheet.data);

    preparedSheet.celldata = sourceCells.map(sanitizeCell);
    delete preparedSheet.data;
    return preparedSheet;
  });

const isRecoverable = (snapshot) =>
  snapshot?.version === 1 &&
  Number.isFinite(snapshot.savedAt) &&
  Array.isArray(snapshot.sheets) &&
  snapshot.sheets.length > 0 &&
  hasMeaningfulRecoveryContent(snapshot.sheets);

// La copie la plus récente d'une fenêtre fermée, avec sa clé.
export const getRecoverySnapshot = async () => {
  const keys = await runStoreRequest(RECOVERY_STORE_NAME, "readonly", (store) =>
    store.getAllKeys(),
  );
  const open = await openWindowKeys();
  let latest = null;
  for (const key of keys) {
    if (open.has(key) || key === SNAPSHOT_KEY) continue;
    const snapshot = await runStoreRequest(RECOVERY_STORE_NAME, "readonly", (store) =>
      store.get(key),
    );
    if (!isRecoverable(snapshot)) await deleteSnapshot(key);
    else if (!latest || snapshot.savedAt > latest.savedAt) latest = { ...snapshot, key };
  }
  return latest && { ...latest, sheets: prepareSheetsForRecovery(latest.sheets) };
};

// La copie restaurée devient celle de cette fenêtre.
export const adoptRecoverySnapshot = async (snapshot) => {
  await saveRecoverySnapshot(snapshot.sheets, snapshot);
  await deleteSnapshot(snapshot.key);
};

export const discardRecoverySnapshot = (snapshot) => deleteSnapshot(snapshot.key);

export const saveRecoverySnapshot = (sheets, { documentName } = {}) => {
  if (!Array.isArray(sheets) || sheets.length === 0) {
    return Promise.resolve();
  }

  if (!hasMeaningfulRecoveryContent(sheets)) {
    return deleteRecoverySnapshot();
  }

  return runStoreRequest(RECOVERY_STORE_NAME, "readwrite", (store) =>
    store.put(
      {
        version: 1,
        savedAt: Date.now(),
        documentName,
        sheets: prepareSheetsForRecovery(sheets),
      },
      SNAPSHOT_KEY,
    ),
  );
};

export const deleteRecoverySnapshot = () => deleteSnapshot(SNAPSHOT_KEY);
