import { describe, it, expect } from 'vitest';
import { inflateSync } from 'node:zlib';
import { png, markLayers, files } from '../scripts/android-assets.js';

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
  it('la marca: anillo con hueco arriba a la izquierda y «C» con abertura a la derecha', () => {
    const alpha = (x, y) => markLayers(x, y, 50, 50, 100).map(([, a]) => a); // [pista, arco, C]
    expect(alpha(92, 50)[1]).toBe(1); // arco a las 3
    expect(alpha(50, 92)[1]).toBe(1); // arco a las 6
    expect(alpha(20.3, 20.3)).toEqual([1, 0, 0]); // hueco arriba a la izquierda: solo pista
    expect(alpha(36, 50)[2]).toBe(1); // trazo vertical de la «C»
    expect(alpha(62, 50)[2]).toBe(0); // abertura
    expect(alpha(50, 2)).toEqual([0, 0, 0]); // fuera
  });
  it('genera todas las densidades', () => {
    const paths = Object.keys(files());
    for (const d of ['mdpi', 'hdpi', 'xhdpi', 'xxhdpi', 'xxxhdpi']) {
      expect(paths).toContain(`android/app/src/main/res/mipmap-${d}/ic_launcher_foreground.png`);
      expect(paths).toContain(`android/app/src/main/res/drawable-port-${d}/splash.png`);
    }
  });
});
