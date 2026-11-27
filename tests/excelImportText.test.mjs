import assert from "node:assert/strict";
import test from "node:test";
import JSZip from "jszip";
import { normalizeImportedWorkbook } from "../src/features/excelImport/normalizeImportedWorkbook.js";
import {
  isTextCell,
  storedCellValue,
} from "../src/features/workbook/cellText.js";
import { transformExcelToFortune } from "../src/lib/FortuneSheetExcel/main.js";
import { exportToExcel } from "../src/utils/exportToExcel.js";

// Texte fait de chiffres, sous les formes qu'on trouve dans les fichiers :
// chaîne en ligne sans style (export d'un ENT), chaîne partagée sans style
// (Excel), chaîne partagée avec style, t="str" sans formule.
const xlsxWithNumericText = async () => {
  const zip = new JSZip();
  const ns = "http://schemas.openxmlformats.org/spreadsheetml/2006/main";
  zip.file(
    "[Content_Types].xml",
    `<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/><Override PartName="/xl/sharedStrings.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sharedStrings+xml"/></Types>`,
  );
  zip.file(
    "_rels/.rels",
    `<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
  );
  zip.file(
    "xl/workbook.xml",
    `<?xml version="1.0" encoding="UTF-8"?><workbook xmlns="${ns}" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Élèves" sheetId="1" r:id="rId1"/></sheets></workbook>`,
  );
  zip.file(
    "xl/_rels/workbook.xml.rels",
    `<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/><Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/sharedStrings" Target="sharedStrings.xml"/></Relationships>`,
  );
  zip.file(
    "xl/styles.xml",
    `<?xml version="1.0" encoding="UTF-8"?><styleSheet xmlns="${ns}"><fonts count="1"><font><sz val="11"/><name val="Calibri"/></font></fonts><fills count="1"><fill><patternFill patternType="none"/></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="2"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0" applyAlignment="1"><alignment vertical="center"/></xf></cellXfs></styleSheet>`,
  );
  zip.file(
    "xl/sharedStrings.xml",
    `<?xml version="1.0" encoding="UTF-8"?><sst xmlns="${ns}" count="2" uniqueCount="2"><si><t>03102014</t></si><si><t>01102012</t></si></sst>`,
  );
  zip.file(
    "xl/worksheets/sheet1.xml",
    `<?xml version="1.0" encoding="UTF-8"?><worksheet xmlns="${ns}"><sheetData><row r="1">` +
      `<c r="A1" t="inlineStr"><is><t xml:space="preserve">06072014</t></is></c>` +
      `<c r="B1" t="s"><v>0</v></c>` +
      `<c r="C1" s="1" t="s"><v>1</v></c>` +
      `<c r="D1" t="str"><v>0042</v></c>` +
      `<c r="E1"><v>13042015</v></c>` +
      `</row></sheetData></worksheet>`,
  );
  const buffer = await zip.generateAsync({ type: "nodebuffer" });
  buffer.name = "eleves.xlsx";
  return buffer;
};

const importWorkbook = async (input) => {
  const parsed = await transformExcelToFortune(input);
  return normalizeImportedWorkbook(parsed.sheets, { sheetPrefix: "Feuille" });
};

const cellAt = (sheet, r, c) =>
  sheet.celldata.find((cell) => cell.r === r && cell.c === c)?.v;

const expectedText = ["06072014", "03102014", "01102012", "0042"];

test("imports digit-only text cells as text, with their leading zeros", async () => {
  const { sheets } = await importWorkbook(await xlsxWithNumericText());

  expectedText.forEach((text, c) => {
    const cell = cellAt(sheets[0], 0, c);
    assert.equal(cell.v, text);
    assert.ok(isTextCell(cell), `cellule ${c} : ${JSON.stringify(cell)}`);
    assert.equal(storedCellValue(cell), text);
  });
  const number = cellAt(sheets[0], 0, 4);
  assert.ok(!isTextCell(number));
  assert.equal(storedCellValue(number), 13042015);
});

test("keeps digit-only text as text through an xlsx round trip", async () => {
  const { sheets } = await importWorkbook(await xlsxWithNumericText());
  // Ce que fait la normalisation de l'application avant l'enregistrement.
  const saved = sheets.map((sheet) => ({
    ...sheet,
    celldata: sheet.celldata.map((cell) => ({
      ...cell,
      v: { ...cell.v, v: storedCellValue(cell.v) },
    })),
  }));
  const blob = await exportToExcel(saved, { returnBlob: true });
  const exported = Buffer.from(await blob.arrayBuffer());

  const zip = await JSZip.loadAsync(exported);
  const sheetXml = await zip.file("xl/worksheets/sheet1.xml").async("string");
  ["A1", "B1", "C1", "D1"].forEach((ref) => {
    assert.match(sheetXml, new RegExp(`<c r="${ref}"[^>]* t="s"`), ref);
  });
  assert.doesNotMatch(sheetXml, /<c r="E1"[^>]* t="s"/);

  exported.name = "eleves-doccells.xlsx";
  const { sheets: reopened } = await importWorkbook(exported);
  expectedText.forEach((text, c) => {
    assert.equal(cellAt(reopened[0], 0, c).v, text);
  });
  assert.equal(storedCellValue(cellAt(reopened[0], 0, 4)), 13042015);
});

test("still turns a typed number held as text into a number", () => {
  assert.equal(storedCellValue({ v: "3", ct: { fa: "General", t: "n" } }), 3);
  assert.equal(storedCellValue({ v: "0042", ct: { fa: "General", t: "g" } }), 42);
  assert.equal(storedCellValue({ v: "0042", ct: { fa: "@", t: "s" } }), "0042");
  assert.equal(storedCellValue({ v: "0x1F" }), "0x1F");
  assert.equal(storedCellValue({ v: "" }), "");
  assert.equal(storedCellValue({ v: null }), null);
  assert.equal(storedCellValue({ v: Infinity }), undefined);
});
