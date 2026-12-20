// COS-02: the Milky Way behind Living Cosmos: ESA's all-sky map "The colour of the sky from Gaia's Early Data Release 3"
// (ESA/Gaia/DPAC, CC BY-SA 3.0 IGO; acknowledgement: A. Moitinho), the equirectangular version of the official page.
//
// That file is already an equirectangular map in galactic coordinates (the galactic centre in the middle, longitude growing
// to the left, the north galactic pole at the top), so nothing has to be turned: this tool checks the frame on globular
// clusters of known position, and re-encodes the map as JPEG (full size for the desktop, half size for phones: 2 x 2 pixels
// averaged in linear light). The page then projects it on the sky around the camera, dimmed.
// The results are adaptations, under the licence of the original (CC BY-SA 3.0 IGO): see NOTICE.md.
//
// Usage: node tools/build-cosmos-sky.mjs              (reads tmp/cosmos-sky/, downloads the source once if it is not there)
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { decodePng } from './lib/png.mjs';
import { encodeJpeg } from './lib/jpeg-encode.mjs';

const ROOT = path.resolve(fileURLToPath(new URL('../', import.meta.url)));
export const SKY_SOURCE = Object.freeze({
  title: 'The colour of the sky from Gaia’s Early Data Release 3 – equirectangular projection',
  page: 'https://sci.esa.int/web/gaia/-/the-colour-of-the-sky-from-gaia-s-early-data-release-3-equirectangular-projection',
  url: 'https://sci.esa.int/documents/33580/35361/Gaia_EDR3_flux_cartesian_4k.png/4648ec09-6c63-47a5-d0da-3ab3e0b42afe?version=1.0&t=1606986362680&download=true',
  file: 'Gaia_EDR3_flux_cartesian_4k.png', width: 4000, height: 2000, bytes: 18137183,
  sha256: '68fef2ee355015f84a43105bbf296f5a8d8b38d2fe8fe1a068ba1402e9ce5550', retrieved: '2026-12-20',
  credit: 'ESA/Gaia/DPAC; CC BY-SA 3.0 IGO. Acknowledgement: A. Moitinho', license: 'CC BY-SA 3.0 IGO', licensePage: 'https://creativecommons.org/licenses/by-sa/3.0/igo/',
});
const QUALITY = 84;
/** Globular clusters, galactic longitude and latitude in degrees (Harris 1996, 2010 edition). */
const CLUSTERS = [['Omega Centauri', 309.1, 14.97], ['47 Tucanae', 305.89, -44.89], ['M5', 3.86, 46.8], ['M13', 59.01, 40.91]];

/** Pixel (from the top left, pixel edges at whole numbers) of a galactic direction on the map. */
export function skyPixel(lDeg, bDeg, width, height) {
  return { x: ((((0.5 - lDeg / 360) % 1) + 1) % 1) * width, y: (0.5 - bDeg / 180) * height };
}

/** How far (degrees on the sky) the light of each cluster lies from its catalogue position. */
function checkFrame({ width, height, at }) {
  return CLUSTERS.map(([name, l, b]) => {
    const p = skyPixel(l, b, width, height); const R = 12; const x0 = Math.floor(p.x); const y0 = Math.floor(p.y);
    const cells = [];
    for (let dy = -R; dy <= R; dy += 1) for (let dx = -R; dx <= R; dx += 1) cells.push([x0 + dx, y0 + dy, at(x0 + dx, y0 + dy)]);
    const floor = cells.map((c) => c[2]).sort((i, j) => i - j)[cells.length >> 1] * 1.5;
    let sum = 0; let sx = 0; let sy = 0;
    for (const [x, y, v] of cells) { const w = Math.max(0, v - floor); sum += w; sx += w * (x + 0.5); sy += w * (y + 0.5); }
    const off = Math.hypot((sx / sum - p.x) * (360 / width) * Math.cos((b * Math.PI) / 180), (sy / sum - p.y) * (180 / height));
    return { name, l, b, offsetDeg: Number(off.toFixed(3)) };
  });
}

async function main() {
  const sha256 = (data) => crypto.createHash('sha256').update(data).digest('hex');
  const dir = path.join(ROOT, 'tmp/cosmos-sky'); const local = path.join(dir, SKY_SOURCE.file);
  if (!fs.existsSync(local)) {
    const response = await fetch(SKY_SOURCE.url);
    if (!response.ok) throw new Error(`HTTP ${response.status} for ${SKY_SOURCE.url}`);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(local, Buffer.from(await response.arrayBuffer()));
  }
  const bytes = fs.readFileSync(local);
  if (bytes.length !== SKY_SOURCE.bytes || sha256(bytes) !== SKY_SOURCE.sha256) throw new Error(`${SKY_SOURCE.file}: not the recorded file`);
  const png = decodePng(bytes); const { width, height } = png;
  if (width !== SKY_SOURCE.width || height !== SKY_SOURCE.height) throw new Error(`${width} x ${height}`);
  const stride = png.data.length / (width * height);
  const rgb = Buffer.alloc(width * height * 3);
  for (let i = 0; i < width * height; i += 1) for (let k = 0; k < 3; k += 1) rgb[i * 3 + k] = png.data[i * stride + k];

  const frameCheck = checkFrame({ width, height, at: (x, y) => { const i = (y * width + x) * 3; return rgb[i] + rgb[i + 1] + rgb[i + 2]; } });
  const worst = Math.max(...frameCheck.map((c) => c.offsetDeg));
  if (!(worst < 0.1)) throw new Error(`the map is not in the expected galactic frame: ${JSON.stringify(frameCheck)}`);

  const linear = Float64Array.from({ length: 256 }, (_, v) => { const c = v / 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; });
  const code = (c) => Math.round(255 * (c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055));
  const w2 = width / 2; const h2 = height / 2; const half = Buffer.alloc(w2 * h2 * 3);
  for (let y = 0; y < h2; y += 1) for (let x = 0; x < w2; x += 1) for (let k = 0; k < 3; k += 1) {
    const a = ((2 * y) * width + 2 * x) * 3 + k;
    half[(y * w2 + x) * 3 + k] = code((linear[rgb[a]] + linear[rgb[a + 3]] + linear[rgb[a + width * 3]] + linear[rgb[a + width * 3 + 3]]) / 4);
  }
  const files = {};
  for (const [w, h, data] of [[width, height, rgb], [w2, h2, half]]) {
    const jpeg = encodeJpeg({ width: w, height: h, data, channels: 3, quality: QUALITY });
    const name = `gaia-edr3-sky-${w}.jpg`;
    fs.writeFileSync(path.join(ROOT, 'assets/cosmos', name), jpeg);
    files[name] = { width: w, height: h, bytes: jpeg.length, sha256: sha256(jpeg) };
  }
  const meta = {
    provenance: 'observed', source: SKY_SOURCE,
    frame: 'equirectangular, galactic coordinates: centre l = 0, b = 0; longitude grows to the left; north galactic pole at the top', frameCheck,
    adaptation: { license: SKY_SOURCE.license, changes: ['re-encoded from PNG to JPEG', 'half-size version for phones (2 x 2 average in linear light)', 'on the page: projected on the sky around the camera and dimmed'], tool: 'tools/build-cosmos-sky.mjs', quality: QUALITY },
    limit: 'the sky as seen from the Sun; it also holds the light of the nearby stars that the page draws as points', files,
  };
  fs.writeFileSync(path.join(ROOT, 'assets/cosmos/gaia-edr3-sky.json'), `${JSON.stringify(meta, null, 1)}\n`);
  console.log(JSON.stringify({ frameCheck, files }, null, 1));
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main();
