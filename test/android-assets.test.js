import { describe, it, expect } from 'vitest';
import { inflateSync } from 'node:zlib';
import { png, rhombusAlpha, files } from '../scripts/android-assets.js';

describe('generador de iconos Android', () => {
  it('escribe un PNG RGBA válido', () => {
    const buf = png(3, 2, () => [241, 139, 66, 1]);
    expect(buf.subarray(1, 4).toString()).toBe('PNG');
    expect(buf.readUInt32BE(16)).toBe(3);
    expect(buf.readUInt32BE(20)).toBe(2);
    const idatLen = buf.readUInt32BE(33);
    const raw = inflateSync(buf.subarray(41, 41 + idatLen));
    expect(raw.length).toBe((3 * 4 + 1) * 2);
    expect([...raw.subarray(1, 5)]).toEqual([241, 139, 66, 255]);
  });
  it('el rombo cubre el centro y deja fuera las esquinas', () => {
    expect(rhombusAlpha(50, 50, 50, 50, 40)).toBe(1);
    expect(rhombusAlpha(36, 36, 50, 50, 40)).toBe(0); // esquina del cuadrado, fuera del rombo
    expect(rhombusAlpha(50, 38, 50, 50, 40)).toBe(1); // hacia la punta superior
    expect(rhombusAlpha(50, 31, 50, 50, 40)).toBe(0); // la punta va redondeada
  });
  it('genera todas las densidades', () => {
    const paths = Object.keys(files());
    for (const d of ['mdpi', 'hdpi', 'xhdpi', 'xxhdpi', 'xxxhdpi']) {
      expect(paths).toContain(`android/app/src/main/res/mipmap-${d}/ic_launcher_foreground.png`);
      expect(paths).toContain(`android/app/src/main/res/drawable-port-${d}/splash.png`);
    }
  });
});
