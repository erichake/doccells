// DocCells installée et fichiers .dcls, contre le build de DocTools, sans
// serveur ni port : les pages sont servies par interception de requêtes.
//
//   npx vite build --mode doctools --outDir /tmp/dc-doctools --emptyOutDir
//   DOCCELLS_DIST=/tmp/dc-doctools \
//   PLAYWRIGHT_MODULE=../docgeo_MAIN/node_modules/playwright/index.mjs \
//   node tests/browser/installedApp.browser.mjs
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { gunzipSync } from "node:zlib";

// Le service worker passe lui aussi par l'interception.
process.env.PW_EXPERIMENTAL_SERVICE_WORKER_NETWORK_EVENTS = "1";
const { chromium } = await import(
  process.env.PLAYWRIGHT_MODULE
    ? pathToFileURL(path.resolve(process.env.PLAYWRIGHT_MODULE)).href
    : "playwright"
);
const DIST = process.env.DOCCELLS_DIST;
const SITE = "https://doctools.test/apps/doccells/";
const TYPES = {
  ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".png": "image/png",
  ".webmanifest": "application/manifest+json",
};

let failures = 0;
const test = async (name, run) => {
  try {
    const detail = await run();
    console.log(`✅ ${name}${detail ? ` — ${detail}` : ""}`);
  } catch (error) {
    failures += 1;
    console.log(`❌ ${name}\n${error.stack}`);
  }
};

const browser = await chromium.launch({ channel: process.env.CHROME_CHANNEL });
let online = true;

const newContext = async (options = {}) => {
  const context = await browser.newContext({ locale: "fr-FR", viewport: { width: 1400, height: 800 }, ...options });
  await context.route(`${SITE}**`, async (route) => {
    if (!online) return route.abort();
    const name = new URL(route.request().url()).pathname.replace("/apps/doccells/", "") || "index.html";
    const file = path.join(DIST, name);
    if (!fs.existsSync(file) || !fs.statSync(file).isFile()) return route.fulfill({ status: 404 });
    return route.fulfill({
      body: fs.readFileSync(file),
      contentType: TYPES[path.extname(file)] ?? "application/octet-stream",
    });
  });
  // Fichier enregistré : gardé dans la page (window.written).
  await context.addInitScript(() => {
    window.written = {};
    window.showSaveFilePicker = async (options) => {
      window.saveOptions = JSON.parse(JSON.stringify(options));
      return window.fakeHandle(window.saveName ?? options.suggestedName);
    };
    window.fakeHandle = (name, blob) => ({
      kind: "file",
      name,
      queryPermission: async () => "granted",
      getFile: async () => new File([blob], name),
      createWritable: async () => ({
        write: async (data) => (window.written[name] = data),
        close: async () => {},
      }),
    });
  });
  return context;
};

const ready = async (page, url = SITE) => {
  await page.goto(url);
  await page.evaluate(() => window.whenDocCellsReady());
  await page.waitForSelector("#splash-screen", { state: "detached" });
};

const bytes = async (page, name) =>
  Buffer.from(
    await page.evaluate(async (file) => {
      const data = new Uint8Array(await window.written[file].arrayBuffer());
      return btoa(Array.from(data, (byte) => String.fromCharCode(byte)).join(""));
    }, name),
    "base64",
  );

// Cellules { "r_c": { v, f, m, style… } } par feuille.
const cells = (page) =>
  page.evaluate(() =>
    window.getSheetData().map(({ name, config, celldata }) => ({
      name,
      config: { columnlen: config?.columnlen, merge: config?.merge },
      cells: Object.fromEntries(
        celldata
          .filter(({ v }) => v && (v.v != null || v.f || v.bg))
          .map(({ r, c, v }) => [`${r}_${c}`, { v: v.v, f: v.f, m: v.m, ct: v.ct, bl: v.bl, bg: v.bg }]),
      ),
    })),
  );

// Les premières cellules qui diffèrent.
const gaps = (before, after) => {
  const found = [];
  before.forEach((sheet, index) => {
    const other = after[index] ?? { cells: {} };
    for (const key of new Set([...Object.keys(sheet.cells), ...Object.keys(other.cells)])) {
      const [a, b] = [sheet.cells[key], other.cells[key]].map((cell) => JSON.stringify(cell));
      if (a !== b && found.length < 5) found.push(`${key}: ${a} / ${b}`);
    }
    const [a, b] = [sheet.config, other.config].map((config) => JSON.stringify(config));
    if (a !== b || sheet.name !== other.name) found.push(`${sheet.name} ${a} / ${other.name} ${b}`);
  });
  return found;
};

const save = async (page, name) => {
  await page.evaluate((value) => (window.saveName = value), name);
  await page.keyboard.press("ControlOrMeta+s");
  await page.waitForFunction((file) => window.written[file], name);
};

// Classeurs pour mesurer : notes d'une classe, grille de formules.
const WORKBOOKS = {
  notes: () => {
    const head = ["Nom", "Prénom", "DS 1", "DS 2", "DS 3", "Moyenne", "Rang", "Avis"];
    const celldata = head.map((v, c) => ({ r: 0, c, v: { v, m: v, ct: { fa: "General", t: "g" }, bl: 1, bg: "#d9e1f2" } }));
    for (let r = 1; r <= 35; r += 1) {
      celldata.push({ r, c: 0, v: { v: `Nom ${r * 7}`, m: `Nom ${r * 7}`, ct: { fa: "General", t: "g" } } });
      celldata.push({ r, c: 1, v: { v: `Prénom ${r * 3}`, m: `Prénom ${r * 3}`, ct: { fa: "General", t: "g" } } });
      for (let c = 2; c < 5; c += 1) {
        const v = ((r * 37 + c * 53) % 41) / 2;
        celldata.push({ r, c, v: { v, m: String(v), ct: { fa: "General", t: "n" } } });
      }
      celldata.push({ r, c: 5, v: { f: `=AVERAGE(C${r + 1}:E${r + 1})`, ct: { fa: "0.00", t: "n" } } });
      celldata.push({ r, c: 6, v: { f: `=RANK(F${r + 1},F$2:F$36)`, ct: { fa: "General", t: "n" } } });
      celldata.push({ r, c: 7, v: { f: `=IF(F${r + 1}>=10,"admis","refusé")`, ct: { fa: "General", t: "g" } } });
    }
    return [{ name: "Notes", id: "0", order: 0, status: 1, row: 84, column: 60, config: { columnlen: { 0: 140, 1: 120 } }, celldata }];
  },
  formules: () => {
    const celldata = [{ r: 0, c: 0, v: { v: 0.7, m: "0.7", ct: { fa: "General", t: "n" } } }];
    for (let r = 1; r <= 1000; r += 1) {
      celldata.push({ r, c: 0, v: { v: r / 10, m: String(r / 10), ct: { fa: "General", t: "n" } } });
      celldata.push({ r, c: 1, v: { f: `=SIN($A$1*A${r + 1})+A${r + 1}^2/2`, ct: { fa: "General", t: "n" } } });
      celldata.push({ r, c: 2, v: { f: r === 1 ? "=B2" : `=C${r}+B${r + 1}`, ct: { fa: "General", t: "n" } } });
    }
    return [{ name: "Calculs", id: "0", order: 0, status: 1, row: 1010, column: 26, config: {}, celldata }];
  },
};

for (const [name, make] of Object.entries(WORKBOOKS)) {
  await test(`.dcls : aller-retour et taille (${name})`, async () => {
    const context = await newContext();
    const page = await context.newPage();
    await ready(page);
    assert.equal(new URL(page.url()).pathname, "/apps/doccells/index.html");
    await page.evaluate((sheets) => window.setSheetData(sheets), make());
    // Résultats calculés, comme après une saisie.
    await page.evaluate(() => window.setCellValues([{ r: 1, c: 2, v: 11 }]));
    await page.evaluate(() => {
      const sheets = window.getSheetData();
      return window.setCellValues(
        sheets[0].celldata.filter(({ v }) => typeof v.v === "number" && !v.f).map(({ r, c, v }) => ({ r, c, v: v.v })),
      );
    });
    const before = await cells(page);
    await save(page, `${name}.dcls`);
    const types = await page.evaluate(() => window.saveOptions);
    assert.deepEqual(Object.values(types.types[0].accept), [[".dcls"]]);
    assert.match(types.suggestedName, /\.dcls$/);
    const file = await bytes(page, `${name}.dcls`);
    const xlsx = Buffer.from(await page.evaluate(() => window.getExcelAsBase64()), "base64");
    const json = gunzipSync(file).toString();
    if (process.env.KEEP) fs.writeFileSync(path.join(process.env.KEEP, `${name}.json`), json);
    const other = await context.newPage();
    await ready(other);
    await other.evaluate(([data, title]) => window.openExcel(data, title), [`data:application/x-doccells;base64,${file.toString("base64")}`, `${name}.dcls`]);
    await other.waitForTimeout(500);
    assert.deepEqual(gaps(before, await cells(other)), []);
    await context.close();
    return `xlsx ${xlsx.length} o → dcls ${file.length} o (÷ ${(xlsx.length / file.length).toFixed(1)})`;
  });
}

await test(".xlsx ouvert : Cmd+S l'enregistre en .xlsx", async () => {
  const context = await newContext();
  const page = await context.newPage();
  await ready(page);
  await page.evaluate(async () => {
    const data = await window.getExcelAsBase64();
    await window.openExcel(data, "Devis.xlsx");
  });
  await page.evaluate(() => (window.saveName = undefined));
  await page.keyboard.press("ControlOrMeta+s");
  await page.waitForFunction(() => window.written["Devis.xlsx"]);
  assert.equal((await bytes(page, "Devis.xlsx")).subarray(0, 2).toString(), "PK");
  await context.close();
});

await test("Enregistrer sous : un format par entrée, l'extension avec lui", async () => {
  const context = await newContext();
  const page = await context.newPage();
  await ready(page);
  await page.evaluate(async () => {
    const data = await window.getExcelAsBase64();
    await window.openExcel(`data:application/zip;base64,${data}`, "Notes.xlsx");
  });
  for (const [label, name, magic] of [
    ["Classeur DocCells (.dcls)…", "Notes.dcls", 0x1f],
    ["Classeur Excel (.xlsx)…", "Notes.xlsx", 0x50],
  ]) {
    await page.click(".dc-menu-root-button >> nth=0");
    await page.hover(`.dc-menu-item >> text="Enregistrer sous"`);
    await page.click(`text="${label}"`);
    await page.waitForFunction((file) => window.written[file], name);
    const options = await page.evaluate(() => window.saveOptions);
    assert.equal(options.suggestedName, name);
    assert.equal(options.types.length, 1);
    assert.equal((await bytes(page, name))[0], magic);
    assert.match(await page.title(), new RegExp(`^${name}`));
  }
  await context.close();
});

await test(".dcls illisible : refusé, sans plantage", async () => {
  const context = await newContext();
  const page = await context.newPage();
  const alerts = [];
  page.on("dialog", (dialog) => { alerts.push(dialog.message()); void dialog.accept(); });
  await ready(page);
  await page.evaluate(() => window.openExcel(new Blob([new Uint8Array([0x1f, 0x8b, 1, 2, 3])]), "x.dcls"));
  await page.evaluate(async () => {
    const stream = new Blob([JSON.stringify({ dcls: 1, st: [{}], sheets: [{ name: "a", cells: [[0, [0, 1e9], [{ n: 1e9, v: 1 }], 0]] }] })])
      .stream().pipeThrough(new CompressionStream("gzip"));
    await window.openExcel(await new Response(stream).blob(), "y.dcls");
  });
  assert.equal(alerts.length, 2, alerts.join("\n"));
  await context.close();
});

await test("fichier ouvert depuis le système (launchQueue)", async () => {
  const context = await newContext();
  await context.addInitScript(() => {
    const matchMedia = window.matchMedia.bind(window);
    window.matchMedia = (query) =>
      query === "(display-mode: standalone)" ? { matches: true } : matchMedia(query);
    Object.defineProperty(window, "launchQueue", {
      configurable: true,
      value: {
        setConsumer: async (consumer) => {
          const stream = new Blob([JSON.stringify({ dcls: 1, st: [{ ct: "g General" }], sheets: [{ name: "Reçue", status: 1, cells: [[0, [0, 1], ["bonjour"], 0]] }] })])
            .stream().pipeThrough(new CompressionStream("gzip"));
          consumer({ files: [window.fakeHandle("recu.dcls", await new Response(stream).blob())] });
        },
      },
    });
  });
  const page = await context.newPage();
  await ready(page);
  await page.waitForFunction(() => window.getSheetData()[0]?.name === "Reçue");
  assert.match(await page.title(), /^recu\.dcls/);
  // Cmd+S réécrit ce fichier, sans rien demander.
  await page.keyboard.press("ControlOrMeta+s");
  await page.waitForFunction(() => window.written["recu.dcls"]);
  await context.close();
});

await test("menu Fichier : installation, seulement si le navigateur la propose", async () => {
  const context = await newContext();
  const page = await context.newPage();
  await ready(page);
  const labels = async () => {
    await page.click(".dc-menu-root-button >> nth=0");
    const texts = await page.locator(".dc-menu-root >> nth=0 >> .dc-menu-label").allTextContents();
    await page.keyboard.press("Escape");
    return texts;
  };
  assert.ok(!(await labels()).some((text) => /Installer/.test(text)));
  await page.evaluate(() => {
    const event = new Event("beforeinstallprompt", { cancelable: true });
    event.prompt = async () => (window.prompted = true);
    window.dispatchEvent(event);
  });
  assert.ok((await labels()).includes("Installer DocCells sur cet ordinateur…"));
  await page.click(".dc-menu-root-button >> nth=0");
  await page.click("text=Installer DocCells sur cet ordinateur…");
  assert.equal(await page.evaluate(() => window.prompted), true);
  assert.ok(!(await labels()).some((text) => /Installer/.test(text)));
  await context.close();
});

await test("reprise : une copie par fenêtre, proposée une fois la fenêtre fermée", async () => {
  const context = await newContext();
  const first = await context.newPage();
  await ready(first);
  await first.waitForTimeout(600);
  const area = await first.locator(".fortune-cell-area").boundingBox();
  await first.mouse.click(area.x + 40, area.y + 10);
  await first.keyboard.type("gardé");
  await first.keyboard.press("Enter");
  await first.waitForTimeout(1800);
  // La première est ouverte : la deuxième ne propose rien et n'efface rien.
  const second = await context.newPage();
  await ready(second);
  await second.close();
  await first.close();
  const third = await context.newPage();
  await third.goto(SITE);
  await third.click("#splash-restore");
  await third.waitForSelector("#splash-screen", { state: "detached" });
  assert.equal(await third.evaluate(() => window.getSheetData()[0].celldata.find(({ r, c }) => r === 0 && c === 0)?.v.v), "gardé");
  await context.close();
});

await test("installable selon le navigateur, page et manifeste", async () => {
  const context = await newContext();
  const page = await context.newPage();
  await ready(page);
  const cdp = await context.newCDPSession(page);
  const { errors } = await cdp.send("Page.getAppManifest");
  assert.deepEqual(errors, []);
  const { installabilityErrors } = await cdp.send("Page.getInstallabilityErrors");
  assert.deepEqual(installabilityErrors.filter(({ errorId }) => !["in-incognito", "not-from-secure-origin"].includes(errorId)), []);
  await context.close();
});

await test("hors ligne, une fois ouverte en ligne", async () => {
  const context = await newContext();
  const page = await context.newPage();
  await ready(page);
  await page.waitForFunction(async () =>
    (await navigator.serviceWorker.getRegistrations()).some(({ active }) => active?.state === "activated"),
  );
  online = false;
  try {
    const other = await context.newPage();
    await ready(other, `${SITE}index.html`);
    assert.equal(await other.evaluate(() => window.getSheetData().length), 1);
  } finally {
    online = true;
  }
  await context.close();
});

// DocTools (DocShare) et DocGeo montrent DocCells dans une iframe de même
// origine : rien de ce que fait l'application installée ne les concerne.
await test("iframe : ni service worker, ni adresse changée, ni copie en cache", async () => {
  const context = await newContext();
  const alone = await context.newPage();
  await ready(alone);
  await alone.waitForFunction(async () =>
    (await navigator.serviceWorker.getRegistrations()).some(({ active }) => active?.state === "activated"),
  );
  await context.route("https://doctools.test/host.html", (route) =>
    route.fulfill({ contentType: "text/html", body: '<iframe src="apps/doccells/index.html" style="width:1200px;height:700px"></iframe>' }),
  );
  const host = await context.newPage();
  const served = [];
  // Seule la page de l'application autonome peut être servie par le worker.
  host.on("response", (response) => {
    if (!response.request().serviceWorker()) served.push(response.fromServiceWorker());
  });
  await host.goto("https://doctools.test/host.html");
  const frame = await (await host.waitForSelector("iframe")).contentFrame();
  await frame.waitForFunction(() => window.whenDocCellsReady);
  await frame.evaluate(() => window.whenDocCellsReady());
  assert.equal(new URL(frame.url()).search, "");
  // API de DocShare : .xlsx reçu, .xlsx rendu.
  const data = await frame.evaluate(async () => {
    const xlsx = await window.getExcelAsBase64();
    await window.openExcel(`data:application/vnd.openxmlformats-officedocument.spreadsheetml.sheet;base64,${xlsx}`, "Doc.xlsx");
    return window.getExcelAsBase64();
  });
  assert.equal(Buffer.from(data, "base64").subarray(0, 2).toString(), "PK");
  assert.ok(served.length > 3);
  const snapshots = await frame.evaluate(() => navigator.serviceWorker.getRegistrations().then((list) => list.length));
  assert.equal(snapshots, 1, "celui de la page autonome seulement");
  await context.close();
  return `${served.length} réponses`;
});

await test("iframe hors ligne : pas servie par le cache", async () => {
  const context = await newContext();
  const alone = await context.newPage();
  await ready(alone);
  await alone.waitForFunction(async () =>
    (await navigator.serviceWorker.getRegistrations()).some(({ active }) => active?.state === "activated"),
  );
  const host = await context.newPage();
  await context.route("https://doctools.test/host.html", (route) =>
    route.fulfill({ contentType: "text/html", body: '<iframe src="apps/doccells/index.html"></iframe>' }),
  );
  online = false;
  try {
    await host.goto("https://doctools.test/host.html");
    await host.waitForTimeout(800);
    const frame = await (await host.waitForSelector("iframe")).contentFrame();
    assert.equal(await frame.evaluate(() => typeof window.whenDocCellsReady).catch(() => "undefined"), "undefined");
  } finally {
    online = true;
  }
  await context.close();
});

await browser.close();
console.log(failures ? `${failures} échec(s)` : "Tout passe.");
process.exit(failures ? 1 : 0);
