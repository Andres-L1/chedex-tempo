// Genera icono adaptativo, iconos legacy, splash e imágenes de Google Play con la marca de Tempo
// («C» naranja dentro del anillo de cuenta atrás, sobre gris cálido). Sin dependencias: PNG con node:zlib.
// Uso: node scripts/android-assets.js
import { deflateSync, crc32 } from 'node:zlib';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { pathToFileURL } from 'node:url';

export const BG = [0x17, 0x17, 0x16];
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

// Marca de Tempo: la «C» de Chedex dentro del anillo de cuenta atrás de la ronda (3/4 restantes).
const TRACK = [0x2d, 0x2b, 0x28];
const C_TOP = [0xfb, 0xb0, 0x78], C_BOTTOM = [0xe2, 0x72, 0x32];
const box = (x, y, hw, hh) => { // distancia con signo a un rectángulo (negativa dentro)
  const qx = Math.abs(x) - hw, qy = Math.abs(y) - hh;
  return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0);
};
const TILT_COS = Math.cos(0.08), TILT_SIN = Math.sin(0.08);
const R = 0.42, T = 0.075, ARC = 1.5 * Math.PI; // radio y grosor del anillo, en fracción del tamaño

// Capas de la marca en (x, y) para una marca de diámetro `size` centrada en (cx, cy): [[color, alfa], ...] de abajo arriba.
export function markLayers(x, y, cx, cy, size) {
  const u = (x - cx) / size, v = (y - cy) / size;
  const ring = Math.abs(Math.hypot(u, v) - R) - T / 2;
  const a = (Math.atan2(v, u) + Math.PI / 2 + 2 * Math.PI) % (2 * Math.PI); // 0 arriba, horario
  const cap = (t) => Math.hypot(u - R * Math.cos(t - Math.PI / 2), v - R * Math.sin(t - Math.PI / 2)) - T / 2;
  const arc = a <= ARC ? ring : Math.min(cap(0), cap(ARC)); // extremos redondeados
  const cu = u * TILT_COS - v * TILT_SIN, cv = u * TILT_SIN + v * TILT_COS; // «C» inclinada como la de Chedex
  const c = Math.max(box(cu, cv, 0.19, 0.21), -box(cu - 0.13, cv, 0.18, 0.075)); // rectángulo menos la abertura
  const g = Math.min(1, Math.max(0, (cv + 0.21) / 0.42));
  return [
    [TRACK, cover(ring * size)],
    [ORANGE, cover(arc * size)],
    [C_TOP.map((t, i) => Math.round(t + (C_BOTTOM[i] - t) * g)), cover(c * size)],
  ];
}

// Lienzo w×h: fondo (null = transparente, 'square' | 'round' | 'full'), marca de diámetro `k`·min(w,h).
function image(w, h, { bg = 'full', k = 0.5 } = {}) {
  const cx = w / 2, cy = h / 2, s = Math.min(w, h);
  return png(w, h, (x, y) => {
    let col = [0, 0, 0], a = 0;
    if (bg === 'full') a = 1;
    if (bg === 'square') a = cover(roundBox(x - cx, y - cy, s * 0.46, s * 0.1)); // margen de las plantillas legacy
    if (bg === 'round') a = cover(Math.hypot(x - cx, y - cy) - s * 0.46);
    if (a) col = BG;
    for (const [c, l] of markLayers(x, y, cx, cy, s * k)) if (l) { const na = l + a * (1 - l); col = over(c, l / na, col); a = na; } // alfa recto
    return [...col, a];
  });
}

const RES = 'android/app/src/main/res';
const DENSITIES = { mdpi: 1, hdpi: 1.5, xhdpi: 2, xxhdpi: 3, xxxhdpi: 4 };
const SPLASH = { mdpi: [320, 480], hdpi: [480, 800], xhdpi: [720, 1280], xxhdpi: [960, 1600], xxxhdpi: [1280, 1920] };

export function files() {
  const out = {};
  for (const [d, f] of Object.entries(DENSITIES)) {
    // Capa delantera del icono adaptativo: 108 dp, la marca dentro de la zona segura de 66 dp.
    out[`${RES}/mipmap-${d}/ic_launcher_foreground.png`] = () => image(108 * f, 108 * f, { bg: null, k: 0.5 });
    out[`${RES}/mipmap-${d}/ic_launcher.png`] = () => image(48 * f, 48 * f, { bg: 'square', k: 0.74 });
    out[`${RES}/mipmap-${d}/ic_launcher_round.png`] = () => image(48 * f, 48 * f, { bg: 'round', k: 0.74 });
    const [w, h] = SPLASH[d];
    out[`${RES}/drawable-port-${d}/splash.png`] = () => image(w, h, { k: 0.32 });
    out[`${RES}/drawable-land-${d}/splash.png`] = () => image(h, w, { k: 0.32 });
  }
  out[`${RES}/drawable/splash.png`] = () => image(480, 320, { k: 0.32 });
  for (const n of [192, 512]) out[`public/assets/icon-${n}.png`] = () => image(n, n, { k: 0.74 });
  out['docs/play/icon-512.png'] = () => image(512, 512, { k: 0.74 }); // Play aplica su propia máscara
  return out;
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  for (const [path, make] of Object.entries(files())) {
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, make());
    console.log(path);
  }
}
