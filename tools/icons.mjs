// The application's icons: public/icon_192.png, icon_512.png and
// icon_maskable_512.png, the drawing of favicon.png enlarged; and the document
// icons of the formats DocCells opens: public/file_dcls.png, file_xlsx.png
// (512 px, web manifest, Mac, Windows) and, for .dcls, file_dcls_<size>.png
// (Linux hicolor sizes). Below 48 px the extension cannot be read: a simpler
// drawing, aligned on the pixel grid.
// Playwright as in tools/manual/generate.mjs.
// Usage: node tools/icons.mjs
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const { chromium } = require(
  process.env.PLAYWRIGHT_MODULE ??
    join(ROOT, "../docgeo_MAIN/node_modules/playwright"),
);

const BLUE = "#60a5fa";
const SLATE = "#475569";
const LINE = "#94a3b8";
const FOLD = "#dbeafe";
const GREEN = "#16a34a";

// The favicon's drawing, in a square of 64.
const app = `<clipPath id="c"><rect x="2" y="2" width="60" height="60" rx="13"/></clipPath>
<g clip-path="url(#c)"><path d="M0 0H64V64H0Z" fill="#fff"/><path d="M0 0H32V32H0Z" fill="${BLUE}"/></g>
<rect x="3" y="3" width="58" height="58" rx="12" fill="none" stroke="${SLATE}" stroke-width="6"/>
<path d="M32 6V58M6 32H58" stroke="${LINE}" stroke-width="2"/>`;

const icon = `<svg viewBox="0 0 64 64">${app}</svg>`;
// A solid background, the drawing at 70 %: what the system crops leaves it whole.
const maskable = `<svg viewBox="0 0 64 64"><path d="M0 0H64V64H0Z" fill="${FOLD}"/><g transform="translate(9.6 9.6) scale(.7)">${app}</g></svg>`;

const page = "M96 24H336L432 120V488H96Z";
const large = (ext, color) => `<svg viewBox="0 0 512 512">
<defs><clipPath id="b"><rect y="392" width="512" height="120"/></clipPath><clipPath id="g"><rect x="166" y="156" width="196" height="196" rx="40"/></clipPath></defs>
<path d="${page}" fill="#fff" stroke="${LINE}" stroke-width="10" stroke-linejoin="round"/>
<path d="M336 24V120H432" fill="${FOLD}" stroke="${LINE}" stroke-width="10" stroke-linejoin="round"/>
<path d="M166 156H264V254H166Z" fill="${BLUE}" clip-path="url(#g)"/>
<path d="M264 166V342M176 254H352" stroke="${LINE}" stroke-width="8"/>
<rect x="166" y="156" width="196" height="196" rx="40" fill="none" stroke="${SLATE}" stroke-width="18"/>
<path d="${page}" fill="${color}" clip-path="url(#b)"/>
<text x="264" y="465" fill="#fff" font-family="Arial, Helvetica, sans-serif" font-weight="700" font-size="77" text-anchor="middle">${ext.toUpperCase()}</text>
</svg>`;

// Coordinates in pixels; strokes of 1 px on half pixels stay sharp. `grid` is
// the left, the top and the side of the table.
const SMALL = {
  32: { page: [6.5, 1.5, 26.5, 30.5], fold: 7, band: 6, grid: [10.5, 9.5, 12] },
  24: { page: [4.5, 1.5, 19.5, 22.5], fold: 5, band: 4, grid: [7.5, 7.5, 9] },
  16: { page: [2.5, 0.5, 13.5, 15.5], fold: 4, band: 2, grid: [4.5, 4.5, 7] },
};

const small = (size) => {
  const {
    page: [x0, y0, x1, y1],
    fold,
    band,
    grid: [x, y, s],
  } = SMALL[size];
  const f = x1 - fold;
  // The middle line is a pixel wide too: on a half pixel.
  const mx = x + Math.floor(s / 2);
  const my = y + Math.floor(s / 2);
  return `<svg viewBox="0 0 ${size} ${size}">
<path d="M${x0} ${y0}H${f}L${x1} ${y0 + fold}V${y1}H${x0}Z" fill="#fff" stroke="${LINE}"/>
<path d="M${f} ${y0}V${y0 + fold}H${x1}" fill="${FOLD}" stroke="${LINE}"/>
<path d="M${x} ${y}H${mx}V${my}H${x}Z" fill="${BLUE}"/>
<path d="M${mx} ${y}V${y + s}M${x} ${my}H${x + s}" stroke="${LINE}"/>
<rect x="${x}" y="${y}" width="${s}" height="${s}" fill="none" stroke="${SLATE}"/>
<rect x="${x0 + 0.5}" y="${y1 - 0.5 - band}" width="${x1 - x0 - 1}" height="${band}" fill="${GREEN}"/>
</svg>`;
};

const images = [
  ["icon_192", icon, 192],
  ["icon_512", icon, 512],
  ["icon_maskable_512", maskable, 512],
  ...[16, 24, 32, 48, 64, 128, 256, 512].map((size) => [
    `file_dcls${size === 512 ? "" : `_${size}`}`,
    size in SMALL ? small(size) : large("dcls", GREEN),
    size,
  ]),
  ["file_xlsx", large("xlsx", SLATE), 512],
];

const browser = await chromium.launch();
const tab = await browser.newPage();
for (const [name, svg, size] of images) {
  await tab.setContent(
    `<body style="margin:0">${svg.replace("<svg", `<svg width="${size}" height="${size}" style="display:block"`)}</body>`,
  );
  await tab.locator("svg").screenshot({
    path: join(ROOT, "public", `${name}.png`),
    omitBackground: true,
  });
}
await browser.close();
