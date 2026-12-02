// Genera icono adaptativo, iconos legacy, splash e imágenes de Google Play con la marca de Tempo
// (rombo naranja sobre fondo oscuro, como `.brand i` de public/style.css). Sin dependencias: PNG con node:zlib.
// Uso: node scripts/android-assets.js
import { deflateSync, crc32 } from 'node:zlib';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { pathToFileURL } from 'node:url';

export const BG = [0x0e, 0x10, 0x13];
export const ORANGE = [0xf1, 0x8b, 0x42];

const chunk = (type, data) => {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
};

// PNG RGBA 8 bits; pixel(x, y) devuelve [r, g, b, a] con a en 0..1.
export function png(w, h, pixel) {
  const raw = Buffer.alloc((w * 4 + 1) * h);
  for (let y = 0; y < h; y++) {
    const row = y * (w * 4 + 1); // byte de filtro 0 (None)
    for (let x = 0; x < w; x++) {
      const [r, g, b, a] = pixel(x + 0.5, y + 0.5);
      raw.set([r, g, b, Math.round(a * 255)], row + 1 + x * 4);
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr.set([8, 6, 0, 0, 0], 8);
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]);
}

// Distancia con signo a un cuadrado redondeado de semilado `half` y radio `r` (negativa dentro).
const roundBox = (x, y, half, r) => {
  const qx = Math.abs(x) - (half - r), qy = Math.abs(y) - (half - r);
  return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - r;
};
const cover = (d) => Math.min(1, Math.max(0, 0.5 - d)); // antialias de 1 px
const over = (top, a, under) => top.map((c, i) => Math.round(c * a + under[i] * (1 - a)));

// Rombo: cuadrado redondeado (radio 30 %, como el border-radius 3px/10px del CSS) girado 45°; `size` = diagonal.
export function rhombusAlpha(x, y, cx, cy, size) {
  const dx = x - cx, dy = y - cy;
  const u = (dx + dy) / Math.SQRT2, v = (dy - dx) / Math.SQRT2;
  const half = size / Math.SQRT2 / 2;
  return cover(roundBox(u, v, half, half * 0.6));
}

// Lienzo w×h: fondo (null = transparente, 'square' | 'round' | 'full'), rombo de diagonal `k`·min(w,h).
function image(w, h, { bg = 'full', k = 0.5 } = {}) {
  const cx = w / 2, cy = h / 2, s = Math.min(w, h);
  return png(w, h, (x, y) => {
    let base = [0, 0, 0], a = 0;
    if (bg === 'full') a = 1;
    if (bg === 'square') a = cover(roundBox(x - cx, y - cy, s * 0.46, s * 0.1)); // margen de las plantillas legacy
    if (bg === 'round') a = cover(Math.hypot(x - cx, y - cy) - s * 0.46);
    if (a) base = BG;
    const r = rhombusAlpha(x, y, cx, cy, s * k);
    return r ? [...over(ORANGE, r, base), r + a * (1 - r)] : [...base, a];
  });
}

const RES = 'android/app/src/main/res';
const DENSITIES = { mdpi: 1, hdpi: 1.5, xhdpi: 2, xxhdpi: 3, xxxhdpi: 4 };
const SPLASH = { mdpi: [320, 480], hdpi: [480, 800], xhdpi: [720, 1280], xxhdpi: [960, 1600], xxxhdpi: [1280, 1920] };

export function files() {
  const out = {};
  for (const [d, f] of Object.entries(DENSITIES)) {
    // Capa delantera del icono adaptativo: 108 dp, el rombo dentro de la zona segura de 66 dp.
    out[`${RES}/mipmap-${d}/ic_launcher_foreground.png`] = () => image(108 * f, 108 * f, { bg: null, k: 0.46 });
    out[`${RES}/mipmap-${d}/ic_launcher.png`] = () => image(48 * f, 48 * f, { bg: 'square', k: 0.5 });
    out[`${RES}/mipmap-${d}/ic_launcher_round.png`] = () => image(48 * f, 48 * f, { bg: 'round', k: 0.5 });
    const [w, h] = SPLASH[d];
    out[`${RES}/drawable-port-${d}/splash.png`] = () => image(w, h, { k: 0.28 });
    out[`${RES}/drawable-land-${d}/splash.png`] = () => image(h, w, { k: 0.28 });
  }
  out[`${RES}/drawable/splash.png`] = () => image(480, 320, { k: 0.28 });
  out['docs/play/icon-512.png'] = () => image(512, 512, { k: 0.5 }); // Play aplica su propia máscara
  out['docs/play/feature-1024x500.png'] = () => image(1024, 500, { k: 0.5 });
  return out;
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  for (const [path, make] of Object.entries(files())) {
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, make());
    console.log(path);
  }
}
