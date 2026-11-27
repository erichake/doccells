// Texte ou nombre : FortuneSheet garde un nombre saisi au clavier sous forme
// de texte (v: "3", ct.t: "n"), qui doit redevenir un nombre. Une cellule
// texte (texte importé d'Excel, saisie précédée d'une apostrophe, format
// Texte) garde au contraire sa chaîne telle quelle : « 06072014 » ne doit pas
// devenir 6072014.

export const NUMERIC_TEXT_PATTERN = /^[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?$/;

export const isTextCell = (cell) =>
  cell?.ct?.fa === "@" ||
  cell?.ct?.t === "s" ||
  cell?.ct?.t === "inlineStr" ||
  cell?.ct?.t === "str";

// Valeur de la cellule telle qu'elle doit être enregistrée : un nombre fini,
// du texte, un booléen, null, ou undefined pour un nombre non fini.
export const storedCellValue = (cell) => {
  const value = cell?.v;
  if (value === null) return null;
  if (typeof value === "number") return Number.isFinite(value) ? value : undefined;
  if (
    typeof value === "string" &&
    !isTextCell(cell) &&
    NUMERIC_TEXT_PATTERN.test(value.trim())
  ) {
    return Number(value);
  }
  return value;
};
