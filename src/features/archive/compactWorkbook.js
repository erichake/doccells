// Format compact des fichiers .dcls (DCLS_FORMAT.md) : l'archive d'un classeur
// (workbookArchive.js) sans ce qui se déduit du reste.
//
// - packWorkbook(archive, derive) → objet JSON { dcls: 1, … }
// - unpackWorkbook(packed, derive) → archive
//
// `derive` (workbookDerivation.js) calcule ce que le fichier n'écrit pas :
// display(cell), le texte affiché d'une valeur, et recalculate(archive), les
// résultats des formules. packWorkbook n'omet une donnée qu'après avoir
// vérifié que unpackWorkbook la redonne.

export const DCLS_VERSION = 1;

const MAX_ROWS = 1048576;
const MAX_COLUMNS = 16384;
const MAX_CELLS = 5000000;

const invalid = (reason) => new Error(`Invalid .dcls file: ${reason}`);

const isPlainObject = (value) =>
  value !== null && typeof value === "object" && !Array.isArray(value);

const isEmpty = (value) =>
  value == null ||
  (Array.isArray(value)
    ? value.length === 0
    : typeof value === "object" && Object.keys(value).length === 0);

export const isDeepEqual = (a, b) => {
  if (a === b) return true;
  if (typeof a !== "object" || typeof b !== "object" || !a || !b) return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  const keys = Object.keys(a);
  return (
    keys.length === Object.keys(b).length &&
    keys.every((key) => Object.hasOwn(b, key) && isDeepEqual(a[key], b[key]))
  );
};

// Un résultat recalculé vaut celui du fichier d'origine au dernier chiffre
// près (un résultat enregistré par Excel peut différer là).
const isSameResult = (a, b) =>
  isDeepEqual(a, b) ||
  (typeof a === "number" &&
    typeof b === "number" &&
    Math.abs(a - b) <= 1e-13 * Math.max(Math.abs(a), Math.abs(b)));

const packSequence = (values) => {
  // Suites [écart, longueur, écart, longueur…] d'entiers croissants.
  const runs = [];
  let end = 0;
  for (let i = 0; i < values.length; ) {
    let j = i + 1;
    while (j < values.length && values[j] === values[j - 1] + 1) j += 1;
    runs.push(values[i] - end, j - i);
    end = values[j - 1] + 1;
    i = j;
  }
  return runs;
};

const readSequence = (runs, limit) => {
  if (!Array.isArray(runs) || runs.length % 2) throw invalid("bad rows");
  const values = [];
  let next = 0;
  for (let i = 0; i < runs.length; i += 2) {
    const [gap, length] = [runs[i], runs[i + 1]];
    if (!Number.isInteger(gap) || gap < 0 || !Number.isInteger(length) || length < 1)
      throw invalid("bad rows");
    next += gap;
    if (next + length > limit) throw invalid("cell out of the sheet");
    for (let k = 0; k < length; k += 1) values.push(next + k);
    next += length;
  }
  return values;
};

// --- Formules -------------------------------------------------------------

const columnIndex = (letters) => {
  let index = 0;
  for (const letter of letters) index = index * 26 + letter.charCodeAt(0) - 64;
  return index - 1;
};

const columnLetters = (index) => {
  let letters = "";
  for (let n = index + 1; n > 0; n = Math.floor((n - 1) / 26))
    letters = String.fromCharCode(65 + ((n - 1) % 26)) + letters;
  return letters;
};

// Textes et noms de feuilles entre guillemets, ou référence hors d'un nom.
const REFERENCE =
  /"(?:[^"]|"")*"|'(?:[^']|'')*'|(?<![\w.$\\])(\$?)([A-Z]{1,3})(\$?)([1-9]\d{0,6})(?![\w.(\\])/g;

// Les références d'une formule, écrites par rapport à sa cellule : `dr,dc`,
// avec $ devant une ligne ou une colonne absolue. Une formule recopiée est
// alors la même sur toute la plage.
export const toRelativeFormula = (formula, r, c) => {
  if (formula.includes("`")) return null;
  return formula.replace(REFERENCE, (all, dc, letters, dr, digits) => {
    if (letters === undefined) return all;
    const row = Number(digits) - 1;
    const column = columnIndex(letters);
    return `\`${dr ? `$${row}` : row - r},${dc ? `$${column}` : column - c}\``;
  });
};

export const fromRelativeFormula = (formula, r, c) =>
  formula.replace(/`(\$?)(-?\d+),(\$?)(-?\d+)`/g, (_, dr, row, dc, column) => {
    const y = dr ? Number(row) : r + Number(row);
    const x = dc ? Number(column) : c + Number(column);
    if (y < 0 || x < 0 || y >= MAX_ROWS * 10 || x >= 18278)
      throw invalid("reference out of the sheet");
    return `${dc}${columnLetters(x)}${dr}${y + 1}`;
  });

// --- Contenu d'une colonne --------------------------------------------------

const isFormula = (cell) => typeof cell.f === "string" && cell.f.startsWith("=");

// Un contenu : nombre, booléen, texte (précédé de ' s'il commence par = ou '),
// formule relative (=…), { F: formule telle quelle }, liste (tableau), ou null.
const contentOf = (cell, r, c) => {
  if (isFormula(cell)) {
    const relative = toRelativeFormula(cell.f, r, c);
    return relative !== null && fromRelativeFormula(relative, r, c) === cell.f
      ? relative
      : { F: cell.f };
  }
  const { v } = cell;
  if (typeof v === "string") return /^[=']/.test(v) ? `'${v}` : v;
  if (typeof v === "number" || typeof v === "boolean" || Array.isArray(v)) return v;
  return null;
};

const readContent = (content, r, c) => {
  if (typeof content === "string") {
    if (content.startsWith("=")) return { f: fromRelativeFormula(content, r, c) };
    return { v: content.startsWith("'") ? content.slice(1) : content };
  }
  if (typeof content === "number" || typeof content === "boolean" || Array.isArray(content))
    return { v: content };
  if (content === null) return {};
  if (typeof content.F === "string") return { f: content.F };
  throw invalid("bad content");
};

// Terme d'une suite arithmétique, arrondi à 15 chiffres : 0.1, 0.2, 0.3…
const sequenceTerm = (first, step, rank) => Number((first + rank * step).toPrecision(15));

// Suites : { n, v } pour n contenus égaux, { n, s, d } pour s, s + d, s + 2d…
const packContents = (contents) => {
  const items = [];
  for (let i = 0; i < contents.length; ) {
    const first = contents[i];
    let j = i + 1;
    while (j < contents.length && isDeepEqual(contents[j], first)) j += 1;
    if (j - i >= 3) {
      items.push({ n: j - i, v: first });
      i = j;
      continue;
    }
    if (typeof first === "number" && typeof contents[i + 1] === "number") {
      const step = Number((contents[i + 1] - first).toPrecision(12));
      j = i + 1;
      while (j < contents.length && contents[j] === sequenceTerm(first, step, j - i)) j += 1;
      if (j - i >= 4) {
        items.push({ n: j - i, s: first, d: step });
        i = j;
        continue;
      }
    }
    items.push(first);
    i += 1;
  }
  return items;
};

const readContents = (items, length) => {
  if (!Array.isArray(items)) throw invalid("bad contents");
  const contents = [];
  for (const item of items) {
    if (isPlainObject(item) && "n" in item) {
      if (!Number.isInteger(item.n) || item.n < 1 || contents.length + item.n > length)
        throw invalid("bad run");
      for (let k = 0; k < item.n; k += 1)
        contents.push("s" in item ? sequenceTerm(Number(item.s), Number(item.d), k) : item.v);
    } else contents.push(item);
  }
  if (contents.length !== length) throw invalid("bad contents");
  return contents;
};

// Numéros de style : un seul, ou suites [style, longueur, style, longueur…].
const packStyles = (styles) => {
  if (styles.every((style) => style === styles[0])) return styles[0];
  const runs = [];
  for (let i = 0; i < styles.length; ) {
    let j = i + 1;
    while (j < styles.length && styles[j] === styles[i]) j += 1;
    runs.push(styles[i], j - i);
    i = j;
  }
  return runs;
};

const readStyles = (packed, length) => {
  if (Number.isInteger(packed)) return new Array(length).fill(packed);
  if (!Array.isArray(packed)) throw invalid("bad styles");
  const styles = [];
  for (let i = 0; i < packed.length; i += 2) {
    const count = packed[i + 1];
    if (!Number.isInteger(count) || count < 1 || styles.length + count > length)
      throw invalid("bad styles");
    for (let k = 0; k < count; k += 1) styles.push(packed[i]);
  }
  if (styles.length !== length) throw invalid("bad styles");
  return styles;
};

// --- Cellules ---------------------------------------------------------------

// Propres à une cellule, les autres champs formant son style.
const OWN_FIELDS = new Set(["v", "m", "f", "VF", "mc", "ps", "hl", "spl"]);

const styleOf = (cell) => {
  const style = {};
  for (const [key, value] of Object.entries(cell)) {
    if (OWN_FIELDS.has(key) || value === undefined) continue;
    if (key !== "ct") style[key] = value;
    else if (
      isPlainObject(value) &&
      Object.keys(value).length === 2 &&
      typeof value.fa === "string" &&
      typeof value.t === "string" &&
      !value.t.includes(" ")
    )
      style.ct = `${value.t} ${value.fa}`;
  }
  return style;
};

const readStyle = (style) => {
  if (!isPlainObject(style)) throw invalid("bad style");
  if (typeof style.ct !== "string") return { ...style };
  const at = style.ct.indexOf(" ");
  return { ...style, ct: { fa: style.ct.slice(at + 1), t: style.ct.slice(0, at) } };
};

// Cellule déduite de son contenu, de son style et des fusions.
const derivedCell = (content, style, r, c, merged, derive) => {
  const cell = { ...readStyle(style), ...readContent(content, r, c) };
  const merge = merged.get(`${r}_${c}`);
  if (merge) cell.mc = { ...merge };
  if (cell.f === undefined && cell.v !== undefined) {
    const text = derive.display(cell);
    if (text !== undefined) cell.m = text;
  }
  return cell;
};

const mergedCells = (merge) => {
  const cells = new Map();
  if (!isPlainObject(merge)) return cells;
  for (const { r, c, rs, cs } of Object.values(merge).filter(isPlainObject)) {
    if (![r, c, rs, cs].every(Number.isInteger) || rs * cs > 100000) continue;
    for (let y = r; y < r + rs; y += 1)
      for (let x = c; x < c + cs; x += 1)
        cells.set(`${y}_${x}`, y === r && x === c ? { r, c, rs, cs } : { r, c });
  }
  return cells;
};

// Ce que la cellule a de plus ou d'autre que la cellule déduite : { champ:
// valeur }, null pour un champ absent.
const differences = (cell, derived) => {
  const extra = {};
  for (const key of new Set([...Object.keys(cell), ...Object.keys(derived)])) {
    if (cell[key] === undefined) {
      if (derived[key] !== undefined) extra[key] = null;
    } else if (!isDeepEqual(cell[key], derived[key])) extra[key] = cell[key];
  }
  return extra;
};

const applyDifferences = (cell, extra) => {
  if (!isPlainObject(extra)) throw invalid("bad cell");
  const result = { ...cell };
  for (const [key, value] of Object.entries(extra)) {
    if (value === null) delete result[key];
    else result[key] = value;
  }
  return result;
};

// Un champ à null ne se distingue pas d'un champ absent : sans effet dans
// FortuneSheet, il n'est pas écrit.
const withoutNulls = (cell) =>
  Object.fromEntries(Object.entries(cell).filter(([, value]) => value != null));

const packCells = (sheet, styles, results, derive) => {
  const merged = mergedCells(sheet.config?.merge);
  const columns = new Map();
  for (const { r, c, v } of sheet.celldata || []) {
    if (v == null) continue;
    const cell = withoutNulls(isPlainObject(v) ? v : { v, m: String(v) });
    if (!columns.has(c)) columns.set(c, new Map());
    columns.get(c).set(r, cell);
  }
  return [...columns.keys()]
    .sort((a, b) => a - b)
    .map((c) => {
      const cells = columns.get(c);
      const rows = [...cells.keys()].sort((a, b) => a - b);
      const contents = [];
      const numbers = [];
      const extras = {};
      rows.forEach((r, index) => {
        const cell = cells.get(r);
        const content = contentOf(cell, r, c);
        const style = styleOf(cell);
        contents.push(content);
        numbers.push(styles.number(style));

        const derived = derivedCell(content, style, r, c, merged, derive);
        const kept = { ...cell };
        if (isFormula(cell)) {
          // Le résultat et son texte ne sont gardés que si le recalcul ne
          // les redonne pas ; VF les répète.
          const result = results?.get(`${r}_${c}`);
          const same = result !== undefined && isSameResult(cell.v, result.v);
          if (isDeepEqual(kept.VF, withoutNulls({ f: cell.f, v: cell.v }))) delete kept.VF;
          else kept.VF ??= 0;
          if (same) {
            delete kept.v;
            if (kept.m === result.m) delete kept.m;
            else kept.m ??= 0;
          } else {
            kept.v ??= 0;
            if (cell.v === undefined) kept.v = { none: 1 };
          }
        }
        const extra = differences(kept, derived);
        if (Object.keys(extra).length > 0) extras[index] = extra;
      });
      const column = [c, packSequence(rows), packContents(contents), packStyles(numbers)];
      if (Object.keys(extras).length > 0) column.push(extras);
      return column;
    });
};

const readCells = (columns, styles, merge, derive, budget) => {
  if (!Array.isArray(columns)) throw invalid("bad cells");
  const merged = mergedCells(merge);
  const celldata = [];
  // Formules dont le résultat est à recalculer.
  const missing = [];
  for (const column of columns) {
    if (!Array.isArray(column)) throw invalid("bad column");
    const [c, runs, items, styleRuns, extras = {}] = column;
    if (!Number.isInteger(c) || c < 0 || c >= MAX_COLUMNS) throw invalid("bad column");
    const rows = readSequence(runs, MAX_ROWS);
    budget.cells += rows.length;
    if (budget.cells > MAX_CELLS) throw invalid("too many cells");
    const contents = readContents(items, rows.length);
    const numbers = readStyles(styleRuns, rows.length);
    rows.forEach((r, index) => {
      const style = styles[numbers[index]];
      let cell = derivedCell(contents[index], style, r, c, merged, derive);
      const extra = Object.hasOwn(extras, index) ? extras[index] : null;
      if (extra) cell = applyDifferences(cell, extra);
      if (isFormula(cell)) {
        const kept = cell.v !== undefined;
        if (isPlainObject(cell.v)) delete cell.v;
        if (!kept) missing.push({ r, c, cell, text: cell.m === undefined });
        if (cell.VF === undefined) cell.VF = null;
        else if (cell.VF === 0) delete cell.VF;
        if (cell.m === 0) delete cell.m;
        if (cell.VF === null)
          cell.VF = cell.v === undefined ? { f: cell.f } : { f: cell.f, v: cell.v };
      }
      celldata.push({ r, c, v: cell });
    });
  }
  // Dans l'ordre de l'archive : ligne par ligne.
  celldata.sort((a, b) => a.r - b.r || a.c - b.c);
  return { celldata, missing };
};

// --- Feuilles ---------------------------------------------------------------

// { "0": 140, "1": 140, "5": 20 } ↔ [écart, longueur, valeur…].
const packIndexMap = (map) => {
  const keys = Object.keys(map).map(Number);
  if (
    keys.some((key, i) => !Number.isInteger(key) || key < 0 || (i > 0 && key <= keys[i - 1])) ||
    Object.keys(map).some((key, i) => key !== String(keys[i]))
  )
    return map;
  const runs = [];
  let end = 0;
  for (let i = 0; i < keys.length; ) {
    let j = i + 1;
    while (j < keys.length && keys[j] === keys[j - 1] + 1 && map[keys[j]] === map[keys[i]]) j += 1;
    runs.push(keys[i] - end, j - i, map[keys[i]]);
    end = keys[j - 1] + 1;
    i = j;
  }
  return runs;
};

const readIndexMap = (runs) => {
  if (!Array.isArray(runs)) return runs;
  const map = {};
  let next = 0;
  for (let i = 0; i + 2 < runs.length; i += 3) {
    next += runs[i];
    if (!Number.isInteger(next) || next < 0 || !(runs[i + 1] >= 1) || next + runs[i + 1] > MAX_ROWS)
      throw invalid("bad sizes");
    for (let k = 0; k < runs[i + 1]; k += 1) map[next + k] = runs[i + 2];
    next += runs[i + 1];
  }
  return map;
};

const INDEX_MAPS = ["columnlen", "rowlen", "rowhidden", "colhidden", "customHeight", "customWidth", "rowReadOnly", "colReadOnly"];

// Des cellules, groupées par colonne : [colonne, lignes, colonne, lignes…].
const packAddresses = (addresses) => {
  const columns = new Map();
  for (const [r, c] of addresses) {
    if (!columns.has(c)) columns.set(c, []);
    columns.get(c).push(r);
  }
  return [...columns.keys()]
    .sort((a, b) => a - b)
    .flatMap((c) => [c, packSequence(columns.get(c).sort((a, b) => a - b))]);
};

const readAddresses = (packed) => {
  if (!Array.isArray(packed)) throw invalid("bad cells");
  const addresses = [];
  for (let i = 0; i < packed.length; i += 2) {
    const c = packed[i];
    if (!Number.isInteger(c) || c < 0 || c >= MAX_COLUMNS) throw invalid("bad column");
    for (const r of readSequence(packed[i + 1], MAX_ROWS)) addresses.push([r, c]);
    if (addresses.length > MAX_CELLS) throw invalid("too many cells");
  }
  return addresses;
};

// { "r_c": valeur } ↔ [[valeur, cellules], …], les valeurs égales groupées.
const packCellMap = (map) => {
  const groups = new Map();
  for (const [key, value] of Object.entries(map)) {
    const match = /^(0|[1-9]\d*)_(0|[1-9]\d*)$/.exec(key);
    if (!match) return map;
    const text = JSON.stringify(value);
    if (!groups.has(text)) groups.set(text, { value, addresses: [] });
    groups.get(text).addresses.push([Number(match[1]), Number(match[2])]);
  }
  return [...groups.values()].map(({ value, addresses }) => [value, packAddresses(addresses)]);
};

const readCellMap = (packed) => {
  if (!Array.isArray(packed)) return packed;
  const map = {};
  for (const [value, addresses] of packed)
    for (const [r, c] of readAddresses(addresses))
      map[`${r}_${c}`] = isPlainObject(value) ? { ...value } : value;
  return map;
};

const CELL_MAPS = ["hyperlink", "dataVerification"];

// Fusions { "r_c": { r, c, rs, cs } } ↔ [r, c, rs, cs, r, c, rs, cs…].
const packMerges = (merge) => {
  const entries = Object.entries(merge);
  return entries.every(
    ([key, m]) =>
      isPlainObject(m) && Object.keys(m).length === 4 && key === `${m.r}_${m.c}` && m.rs > 0 && m.cs > 0,
  )
    ? entries.flatMap(([, { r, c, rs, cs }]) => [r, c, rs, cs])
    : merge;
};

const readMerges = (packed) => {
  if (!Array.isArray(packed)) return packed;
  const merge = {};
  for (let i = 0; i + 3 < packed.length; i += 4) {
    const [r, c, rs, cs] = packed.slice(i, i + 4);
    if (![r, c, rs, cs].every((n) => Number.isInteger(n) && n >= 0)) throw invalid("bad merge");
    merge[`${r}_${c}`] = { r, c, rs, cs };
  }
  return merge;
};

// Les bordures de cellules qui se suivent, groupées par bordure égale :
// { cells, value } ; les bordures de plages restent telles quelles.
const packBorders = (borders) => {
  const packed = [];
  let groups = new Map();
  let seen = new Set();
  const flush = () => {
    for (const { value, addresses } of groups.values())
      packed.push({ cells: packAddresses(addresses), value });
    groups = new Map();
    seen = new Set();
  };
  for (const border of borders) {
    const { row_index: r, col_index: c, ...value } = border?.value ?? {};
    const isCell =
      border?.rangeType === "cell" &&
      Object.keys(border).length === 2 &&
      Number.isInteger(r) &&
      Number.isInteger(c);
    if (!isCell || seen.has(`${r}_${c}`)) flush();
    if (!isCell) {
      packed.push(border);
      continue;
    }
    seen.add(`${r}_${c}`);
    const text = JSON.stringify(value);
    if (!groups.has(text)) groups.set(text, { value, addresses: [] });
    groups.get(text).addresses.push([r, c]);
  }
  flush();
  return packed;
};

const readBorders = (packed) =>
  Array.isArray(packed)
    ? packed.flatMap((border) =>
        Array.isArray(border?.cells)
          ? readAddresses(border.cells).map(([r, c]) => ({
              rangeType: "cell",
              value: { row_index: r, col_index: c, ...border.value },
            }))
          : [border],
      )
    : packed;

// Objets de DocCells dont les champs valent presque toujours la même chose :
// seul ce qui en diffère est écrit, { }, et null pour un champ absent.
const USUAL = {
  dataVerification: {
    type2: null,
    value2: "",
    checked: false,
    remote: false,
    prohibitInput: true,
    hintShow: false,
    hintText: "",
  },
  customConditionalFormatting: {
    enabled: true,
    compareType: "value",
    value2: "",
    reference: "",
    bold: false,
    italic: false,
    underline: false,
  },
  customCharts: {
    title: "",
    showValues: false,
    showLegend: false,
    showXAxis: true,
    showYAxis: true,
    showGridlines: true,
  },
};

const columnRow = (row, column) => `${columnLetters(column)}${row + 1}`;

// Plage écrite comme DocCells l'écrit : A1, ou A1:B2.
const usualRangeText = ({ range }) => {
  const [row, column] = [range?.row, range?.column];
  if (![row, column].every((ends) => Array.isArray(ends) && ends.every(Number.isInteger)))
    return undefined;
  const first = columnRow(row[0], column[0]);
  const last = columnRow(row[1], column[1]);
  return first === last ? first : `${first}:${last}`;
};

const packUsual = (value, usual) => {
  if (!isPlainObject(value)) return value;
  const packed = { ...value };
  for (const [key, text] of Object.entries(usual)) {
    if (!Object.hasOwn(packed, key)) packed[key] = "\u0000";
    else if (packed[key] === text) delete packed[key];
  }
  if (packed.rangeText !== undefined && packed.rangeText === usualRangeText(value))
    delete packed.rangeText;
  return packed;
};

const readUsual = (packed, usual) => {
  if (!isPlainObject(packed)) return packed;
  const value = { ...usual, ...packed };
  for (const key of Object.keys(usual)) if (value[key] === "\u0000") delete value[key];
  if (isPlainObject(value.range) && value.rangeText === undefined) {
    const text = usualRangeText(value);
    if (text !== undefined) value.rangeText = text;
  }
  return value;
};

const packField = (key, value) => {
  const usual = USUAL[key];
  if (CELL_MAPS.includes(key) && isPlainObject(value)) {
    const groups = packCellMap(value);
    return usual && Array.isArray(groups)
      ? groups.map(([item, cells]) => [packUsual(item, usual), cells])
      : groups;
  }
  return usual && Array.isArray(value) ? value.map((item) => packUsual(item, usual)) : value;
};

const readField = (key, packed) => {
  const usual = USUAL[key];
  if (CELL_MAPS.includes(key))
    return readCellMap(
      usual && Array.isArray(packed)
        ? packed.map(([item, cells]) => [readUsual(item, usual), cells])
        : packed,
    );
  return usual && Array.isArray(packed) ? packed.map((item) => readUsual(item, usual)) : packed;
};

const packConfig = (config) => {
  const packed = {};
  for (const [key, value] of Object.entries(config)) {
    if (isEmpty(value)) continue;
    if (INDEX_MAPS.includes(key) && isPlainObject(value)) packed[key] = packIndexMap(value);
    else if (key === "merge" && isPlainObject(value)) packed[key] = packMerges(value);
    else if (key === "borderInfo" && Array.isArray(value)) packed[key] = packBorders(value);
    else packed[key] = value;
  }
  return packed;
};

const readConfig = (packed) => {
  const config = {};
  for (const [key, value] of Object.entries(isPlainObject(packed) ? packed : {})) {
    if (INDEX_MAPS.includes(key)) config[key] = readIndexMap(value);
    else if (key === "merge") config[key] = readMerges(value);
    else if (key === "borderInfo") config[key] = readBorders(value);
    else config[key] = value;
  }
  return config;
};

// Valeur d'un champ de feuille absent du fichier.
const defaults = (index) => ({
  id: String(index),
  order: index,
  status: 0,
  showGridLines: true,
  zoomRatio: 1,
});

const packSheet = (sheet, index, styles, results, derive) => {
  const packed = {};
  const usual = defaults(index);
  for (const [key, value] of Object.entries(sheet)) {
    // calcChain se reconstruit à l'ouverture depuis les formules.
    if (["celldata", "config", "calcChain", "definedNames"].includes(key)) continue;
    if (isEmpty(value) || value === usual[key]) continue;
    packed[key] = packField(key, value);
  }
  const config = packConfig(sheet.config || {});
  if (!isEmpty(config)) packed.config = config;
  const cells = packCells(sheet, styles, results, derive);
  if (cells.length > 0) packed.cells = cells;
  return packed;
};

const readSheet = (packed, index, styles, derive, budget) => {
  if (!isPlainObject(packed)) throw invalid("bad sheet");
  const { cells = [], config, ...fields } = packed;
  const sheet = { ...defaults(index), ...fields, config: readConfig(config) };
  for (const key of new Set([...CELL_MAPS, ...Object.keys(USUAL)]))
    if (key in sheet) sheet[key] = readField(key, sheet[key]);
  const { celldata, missing } = readCells(cells, styles, sheet.config.merge, derive, budget);
  return { sheet: { ...sheet, celldata }, missing };
};

// --- Classeur ---------------------------------------------------------------

export const packWorkbook = (archive, derive) => {
  const table = [];
  const numbers = new Map();
  const styles = {
    number: (style) => {
      const text = JSON.stringify(style);
      if (!numbers.has(text)) {
        numbers.set(text, table.length);
        table.push(style);
      }
      return numbers.get(text);
    },
  };
  // Résultats que l'ouverture recalculera : [Map("r_c" → { v, m })] par feuille.
  const results = derive.recalculate(archive);
  const sheets = archive.sheets.map((sheet, index) =>
    packSheet(sheet, index, styles, results?.[index], derive),
  );
  const packed = { dcls: DCLS_VERSION };
  if (archive.definedNames?.length > 0) packed.names = archive.definedNames;
  if (table.length > 0) packed.st = table;
  packed.sheets = sheets;
  return packed;
};

export const unpackWorkbook = (packed, derive) => {
  if (!isPlainObject(packed) || !Number.isInteger(packed.dcls) || packed.dcls < 1)
    throw invalid("not a DocCells workbook");
  if (packed.dcls > DCLS_VERSION) throw new Error(`Unsupported .dcls version: ${packed.dcls}`);
  if (!Array.isArray(packed.sheets) || packed.sheets.length === 0) throw invalid("no sheet");
  const styles = packed.st ?? [];
  if (!Array.isArray(styles)) throw invalid("bad styles");
  const budget = { cells: 0 };
  const read = packed.sheets.map((sheet, index) =>
    readSheet(sheet, index, styles, derive, budget),
  );
  const archive = {
    format: "doccells",
    version: 1,
    definedNames: packed.names ?? [],
    sheets: read.map(({ sheet }) => sheet),
  };
  if (read.some(({ missing }) => missing.length > 0)) {
    const results = derive.recalculate(archive);
    read.forEach(({ missing }, index) => {
      for (const { r, c, cell, text } of missing) {
        const result = results?.[index]?.get(`${r}_${c}`);
        if (!result) continue;
        if (result.v !== undefined && result.v !== null) {
          cell.v = result.v;
          if (cell.VF && cell.VF.f === cell.f) cell.VF = { f: cell.f, v: result.v };
        }
        if (text && result.m !== undefined) cell.m = result.m;
      }
    });
  }
  return archive;
};
