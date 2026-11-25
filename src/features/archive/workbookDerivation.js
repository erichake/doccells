// Ce que les fichiers .dcls n'écrivent pas et que compactWorkbook.js déduit :
// le texte affiché d'une valeur et les résultats des formules, calculés par
// le moteur de DocCells hors de tout classeur affiché.
import { defaultContext, update as formatCellValue } from "@fortune-sheet/core";
import { recalculateWorkbook } from "../liveUpdate/liveCellUpdates.js";
import { ensureSheetCalcChains } from "../workbook/workbookUtils.js";

// Taille d'une grille de FortuneSheet, sauf indication de la feuille.
const DEFAULT_ROWS = 84;
const DEFAULT_COLUMNS = 60;

// Au-delà, pas de recalcul hors écran : les résultats restent dans le fichier.
const MAX_GRID = 20000000;

const formats = new Map();

const display = ({ v, ct }) => {
  if (typeof v === "boolean") return v ? "TRUE" : "FALSE";
  if (typeof v === "string") return v;
  if (typeof v !== "number") return undefined;
  const format = ct?.fa ?? "General";
  let texts = formats.get(format);
  if (!texts || texts.size > 20000) formats.set(format, (texts = new Map()));
  if (!texts.has(v)) {
    let text;
    try {
      text = String(formatCellValue(format, v));
    } catch {
      text = String(v);
    }
    texts.set(v, text);
  }
  return texts.get(v);
};

// Grille d'une feuille (gridSize : ses lignes et ses colonnes), ses formules sans résultat : le recalcul ne dépend
// que des valeurs et des formules.
const gridSize = (sheet) => {
  let rows = Number(sheet.row) || DEFAULT_ROWS;
  let columns = Number(sheet.column) || DEFAULT_COLUMNS;
  for (const { r, c } of sheet.celldata || []) {
    rows = Math.max(rows, r + 1);
    columns = Math.max(columns, c + 1);
  }
  return [rows, columns];
};

const gridOf = (sheet) => {
  const [rows, columns] = gridSize(sheet);
  const data = Array.from({ length: rows }, () => new Array(columns).fill(null));
  for (const { r, c, v } of sheet.celldata || []) {
    if (v == null) continue;
    const cell = typeof v === "object" ? { ...v } : { v, m: String(v) };
    if (cell.f) {
      delete cell.v;
      delete cell.m;
      delete cell.VF;
    }
    data[r][c] = cell;
  }
  return data;
};

const hasFormula = (sheet) =>
  (sheet.celldata || []).some(({ v }) => typeof v?.f === "string" && v.f.startsWith("="));

/**
 * @returns par feuille, les résultats de ses formules : Map("r_c" → { v, m }) ;
 *   null sans formule, ou si le moteur échoue.
 */
const recalculate = ({ sheets, definedNames }) => {
  if (!sheets.some(hasFormula)) return null;
  const size = sheets.reduce((sum, sheet) => {
    const [rows, columns] = gridSize(sheet);
    return sum + rows * columns;
  }, 0);
  if (!(size <= MAX_GRID)) return null;
  const files = ensureSheetCalcChains(
    sheets.map((sheet) => ({
      ...sheet,
      calcChain: undefined,
      definedNames: definedNames ?? [],
      config: sheet.config ?? {},
      data: gridOf(sheet),
    })),
  );
  const ctx = defaultContext({});
  ctx.luckysheetfile = files;
  ctx.currentSheetId = files[0].id;
  try {
    recalculateWorkbook(ctx);
  } catch (error) {
    console.warn("Recalcul hors écran impossible :", error);
    return null;
  }
  return files.map(({ data, celldata }) => {
    const results = new Map();
    for (const { r, c, v } of celldata || []) {
      const cell = data[r]?.[c];
      if (v?.f && cell)
        results.set(`${r}_${c}`, { v: cell.v ?? undefined, m: cell.m ?? undefined });
    }
    return results;
  });
};

export const workbookDerivation = { display, recalculate };
