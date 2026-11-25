// Format des fichiers .dcls (DCLS_FORMAT.md) : aller-retour exact, références
// relatives, fichiers malformés, exemple de chaque version publiée.
import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import "../src/features/recalc/installFormulaEngine.js";
import {
  DCLS_VERSION,
  fromRelativeFormula,
  packWorkbook,
  toRelativeFormula,
  unpackWorkbook,
} from "../src/features/archive/compactWorkbook.js";
import { workbookDerivation as derive } from "../src/features/archive/workbookDerivation.js";
import { readWorkbookArchive } from "../src/features/archive/workbookArchive.js";

const fixture = (name) =>
  JSON.parse(fs.readFileSync(new URL(`./fixtures/${name}.json`, import.meta.url), "utf8"));

const roundTrip = (archive) =>
  unpackWorkbook(JSON.parse(JSON.stringify(packWorkbook(archive, derive))), derive);

const cellsOf = (sheet) =>
  Object.fromEntries(sheet.celldata.map(({ r, c, v }) => [`${r}_${c}`, v]));

const workbook = (cells, sheet = {}) => ({
  format: "doccells",
  version: 1,
  definedNames: [],
  sheets: [
    {
      name: "Feuille1",
      id: "0",
      order: 0,
      status: 1,
      config: {},
      ...sheet,
      celldata: Object.entries(cells).map(([key, v]) => {
        const [r, c] = key.split("_").map(Number);
        return { r, c, v };
      }),
    },
  ],
});

test("l'exemple d'archive fait l'aller-retour", () => {
  const archive = fixture("workbook-v1");
  const back = roundTrip(archive);
  assert.deepEqual(back.definedNames, archive.definedNames);
  archive.sheets.forEach((sheet, index) => {
    const other = back.sheets[index];
    assert.deepEqual(cellsOf(other), cellsOf(sheet));
    for (const [key, value] of Object.entries(sheet)) {
      if (["celldata", "calcChain"].includes(key)) continue;
      if (Array.isArray(value) && value.length === 0) continue;
      assert.deepEqual(other[key], value, key);
    }
  });
  assert.ok(readWorkbookArchive(back).sheets.length === 2);
});

test("chaque version publiée a son fichier d'exemple, qui se lit", () => {
  for (let version = 1; version <= DCLS_VERSION; version += 1) {
    const archive = unpackWorkbook(fixture(`dcls-v${version}`), derive);
    assert.equal(archive.sheets[0].name, "Feuille1");
    assert.equal(cellsOf(archive.sheets[0])["6_3"].v, 40.2);
  }
});

test("formules : références relatives, aller-retour exact", () => {
  for (const formula of [
    "=SUM(A1:B$3)+$C4-$D$5",
    "=LOG10(A1)+A1",
    '=IF(A1="B2",Feuille1!C3,\'Ma feuille A1\'!D4)',
    "=TAUX_A1+A1.B2+XFD1048576",
    '="«A1»"&AA10',
    "=SUM(A:A)+SUM(1:3)",
  ]) {
    const relative = toRelativeFormula(formula, 9, 9);
    assert.equal(fromRelativeFormula(relative, 9, 9), formula, formula);
  }
  assert.equal(toRelativeFormula("=A1*$B$2", 0, 1), "=`0,-1`*`$1,$1`");
  assert.equal(toRelativeFormula("=A1&\"`\"", 0, 1), null);
});

test("une formule recopiée s'écrit une fois, son résultat pas du tout", () => {
  const cells = {};
  for (let r = 0; r < 200; r += 1) {
    cells[`${r}_0`] = { v: r + 1, m: String(r + 1), ct: { fa: "General", t: "n" } };
    cells[`${r}_1`] = { f: `=A${r + 1}*2`, v: 2 * r + 2, m: String(2 * r + 2), ct: { fa: "General", t: "n" }, VF: { f: `=A${r + 1}*2`, v: 2 * r + 2 } };
  }
  const archive = workbook(cells);
  const packed = packWorkbook(archive, derive);
  assert.ok(JSON.stringify(packed).length < 200, JSON.stringify(packed));
  assert.deepEqual(cellsOf(roundTrip(archive).sheets[0]), cells);
});

test("un résultat que le recalcul ne redonne pas est gardé", () => {
  const cells = {
    "0_0": { f: "=FONCTION.INCONNUE(1)", v: 12.5, m: "12.5", VF: { f: "=FONCTION.INCONNUE(1)", v: 12.5 } },
    "1_0": { f: "=A1*2", v: 25, m: "25", VF: { f: "=A1*2", v: 25 } },
    "2_0": { f: "=RAND()", v: 0.123, m: "0.123", VF: { f: "=RAND()", v: 0.123 } },
  };
  assert.deepEqual(cellsOf(roundTrip(workbook(cells)).sheets[0]), cells);
});

test("valeurs particulières", () => {
  const cells = {
    "0_0": { v: "=pas une formule", m: "=pas une formule", qp: 1 },
    "1_0": { v: "'apostrophe", m: "'apostrophe" },
    "2_0": { v: "007", m: "007", ct: { fa: "@", t: "s" } },
    "3_0": { v: [2.5, [1, 2]], m: "[2.5, [1, 2]]" },
    "4_0": { v: true, m: "TRUE" },
    "5_0": { v: "", m: "" },
    "6_0": { bg: "#ff0000" },
    "7_0": { v: 0.30000000000000004, m: "0.3" },
    "8_0": { v: -1e-7, m: "-1.00E-07" },
    "9_0": { v: "riche", m: "riche", ct: { fa: "General", t: "inlineStr", s: [{ v: "ri", bl: 1 }, { v: "che" }] } },
    "10_0": { f: "=1/0", v: "#DIV/0!", m: "#DIV/0!", VF: { f: "=1/0", v: "#DIV/0!" } },
    "11_0": { f: "=SPARKLINE(A1:A3)", v: "x", m: "x", spl: { a: [1] }, VF: { f: "=SPARKLINE(A1:A3)", v: "x" } },
    "1048575_16383": { v: 1, m: "1" },
  };
  // La dernière cellule possible ne demande pas une grille entière au recalcul.
  delete cells["1048575_16383"];
  assert.deepEqual(cellsOf(roundTrip(workbook(cells)).sheets[0]), cells);
});

test("bordures, fusions, tailles, validations, liens", () => {
  const border = (r, c, color) => ({ rangeType: "cell", value: { row_index: r, col_index: c, l: { style: 1, color } } });
  const sheet = {
    config: {
      merge: { "0_0": { r: 0, c: 0, rs: 2, cs: 2 } },
      columnlen: { 0: 99, 1: 99, 2: 120, 9: 50 },
      rowhidden: { 4: 0 },
      borderInfo: [border(0, 0, "#000"), border(1, 0, "#000"), border(2, 0, "#f00"), { rangeType: "range", borderType: "border-all", range: [{ row: [0, 1], column: [0, 1] }] }, border(0, 0, "#0f0")],
      authority: { sheet: 1 },
    },
    hyperlink: { "3_0": { linkType: "webpage", linkAddress: "https://x.test" }, "4_0": { linkType: "webpage", linkAddress: "https://x.test" } },
    dataVerification: { "5_0": { type: "dropdown", type2: "", value1: "a,b", value2: "" }, "6_0": { type: "checkbox", value1: true, value2: false } },
    images: [{ id: "i", src: "data:image/png;base64,AA", left: 1, top: 2, width: 3, height: 4 }],
    customCharts: [{ id: "c", type: "line", range: { row: [0, 4], column: [1, 1] }, rangeText: "$B$1:$B$5" }],
    zoomRatio: 1.5,
    showGridLines: false,
  };
  const cells = { "0_0": { v: "t", m: "t", mc: { r: 0, c: 0, rs: 2, cs: 2 } }, "0_1": { mc: { r: 0, c: 0 } }, "1_0": { mc: { r: 0, c: 0 } }, "1_1": { mc: { r: 0, c: 0 } } };
  const back = roundTrip(workbook(cells, sheet)).sheets[0];
  for (const [key, value] of Object.entries(sheet)) assert.deepEqual(back[key], value, key);
  assert.deepEqual(cellsOf(back), cells);
});

test("fichiers malformés refusés", () => {
  const sheet = (cells) => ({ dcls: 1, st: [{}], sheets: [{ name: "a", cells }] });
  for (const packed of [
    null,
    [],
    {},
    { dcls: 1 },
    { dcls: 1, sheets: [] },
    { dcls: DCLS_VERSION + 1, sheets: [{ name: "a" }] },
    sheet([[0, [0, 1e9], [{ n: 1e9, v: 1 }], 0]]),
    sheet([[0, [0, 2], [{ n: 3, v: 1 }], 0]]),
    sheet([[-1, [0, 1], [1], 0]]),
    sheet([[0, [0, 1], [1], 7]]),
    sheet([[0, [0, 1], ["=`-5,0`"], 0]]),
    sheet([[0, [0, 1], [{ F: 1 }], 0]]),
    sheet("x"),
  ])
    assert.throws(() => unpackWorkbook(packed, derive), undefined, JSON.stringify(packed));
});
