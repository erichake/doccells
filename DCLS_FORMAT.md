# Format des fichiers .dcls

Format natif de DocCells, depuis le 2026-11-25 : un classeur neuf s'enregistre
en `.dcls` (Cmd-S), un classeur ouvert depuis un `.xlsx` reste en `.xlsx`.
Code : `src/features/archive/compactWorkbook.js` (écriture et lecture),
`workbookDerivation.js` (ce qui se calcule), `dclsFile.js` (gzip).

## Portée

Le `.dcls` n'existe que dans DocCells autonome, pour les fichiers. Rien ne
change pour les hôtes : `getExcelAsBase64` (DocShare) rend un `.xlsx`, le mode
intégré (DocGeo, `EMBED.md`) échange l'archive JSON de `WORKBOOK_FORMAT.md`.
`openExcel`, l'ouverture d'un fichier et `?url=` acceptent les deux formats,
reconnus à leur contenu (`1f 8b` : gzip), jamais à leur nom.

## Principe

`.dcls = gzip(JSON)` : l'archive de `WORKBOOK_FORMAT.md` (version 1) sans ce qui
se déduit du reste. À la lecture, l'archive est reconstituée puis passe par
`readWorkbookArchive`, avec ses contrôles.

**Une donnée n'est omise que si la relecture la redonne** : le résultat et le
texte d'une formule sont comparés, à l'enregistrement, à ceux d'un recalcul
hors écran ; une différence (fonction non calculée, `RAND`, référence
circulaire, calcul d'Excel différent) est écrite. Le texte affiché se recalcule
dans la langue du lecteur.

Mesures (2026-11-25) : notes de 35 élèves, 8 844 o en `.xlsx`, 580 o en
`.dcls` ; 1 000 lignes de trois colonnes de calculs, 55 747 o et 201 o.

## Engagements

Le format est diffusé : il n'évolue que par ajout, ou par une nouvelle version
que DocCells convertit. Chaque version a son exemple,
`tests/fixtures/dcls-v<N>.json`, jamais modifié, que les tests relisent
(`tests/compactWorkbook.test.mjs`). Les valeurs habituelles (`USUAL`,
`defaults`) et la règle du texte affiché font partie de la version : ne pas les
changer. Une version plus récente que celle connue est refusée.

## Version 1

`{ dcls: 1, names, st, sheets }` : `names` les noms définis de l'archive, `st`
les styles, `sheets` les feuilles, dans l'ordre des onglets.

### Feuille

Les champs de l'archive, sous leur nom, sauf :

- absents s'ils sont vides ou valent : `id` le rang, `order` le rang, `status`
  0, `showGridLines` vrai, `zoomRatio` 1 ; `calcChain`, reconstruit, n'est
  jamais écrit ;
- `cells` remplace `celldata` ;
- `config` : `columnlen`, `rowlen`, `rowhidden`, `colhidden`, `customHeight`,
  `customWidth`, `rowReadOnly`, `colReadOnly` en suites `[écart, longueur,
  valeur…]` ; `merge` en `[r, c, rs, cs…]` ; `borderInfo`, les bordures de
  cellules égales groupées en `{ cells, value }` ;
- `hyperlink`, `dataVerification` : `[[valeur, cellules], …]` ;
- `dataVerification`, `customConditionalFormatting`, `customCharts` : sans
  leurs champs habituels (`USUAL`), `"\u0000"` pour un champ absent de
  l'archive ; `rangeText` absent s'il se déduit de `range`.

Des cellules s'écrivent `[colonne, lignes, colonne, lignes…]`, des lignes
`[écart, longueur…]`. Un objet à la place d'un de ces tableaux est la valeur de
l'archive telle quelle.

### Cellules

`cells` : une colonne par tableau `[c, lignes, contenus, styles, écarts]`.

- **contenus**, un par ligne : nombre, booléen, texte (précédé de `'` s'il
  commence par `=` ou `'`), formule (`=…`), `{ F }` une formule telle quelle,
  liste (tableau), ou `null`. Une suite : `{ n, v }`, n fois v, ou `{ n, s, d }`,
  les termes `s + k·d` arrondis à 15 chiffres ;
- **formules** : chaque référence s'écrit `` `dr,dc` `` par rapport à la
  cellule, `$` devant une ligne ou une colonne absolue (comptée depuis 0) :
  ``=SIN(`$0,$0`*`0,-1`)`` ;
- **styles** : un numéro de `st`, ou des suites `[numéro, longueur…]`. Un style
  est la cellule sans `v m f VF mc ps hl spl` ; `ct` s'y écrit `"t fa"` ;
- **écarts** : `{ rang: { champ: valeur } }`, ce que la cellule a de plus ou
  d'autre que la cellule déduite, `null` pour un champ absent. Pour une
  formule : `v` et `m` si le recalcul ne les redonne pas (`m: 0` sans texte,
  `v: { none: 1 }` sans valeur), `VF: 0` sans `VF`.

Se déduisent : `m` (valeur au format de `ct`, par FortuneSheet), `mc` (de
`config.merge`), `VF` (`{ f, v }`), et le résultat des formules.

### Fichiers d'origine inconnue

Tout est validé à la lecture : suites bornées à la grille d'Excel, 5 millions
de cellules, 256 Mo décompressés, 20 millions de cases pour le recalcul ; ce
qui déborde est refusé avant toute allocation. Le reste est contrôlé comme une
archive (`WORKBOOK_FORMAT.md`).
