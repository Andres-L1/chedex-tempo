// Lógica pura de la pantalla Inicio (sin DOM): modo guardado, racha y tira de la semana.
import { t } from './i18n.js';

const TIMES = ['fast', 'normal', 'none'];
const RISKS = ['low', 'normal', 'high'];
export const SECONDS = { fast: 10, normal: 20, none: 0 };

// Modo guardado en 'tempo_mode' validado; por defecto Normal / Normal (igual que la pantalla «Partida»).
export function savedMode(saved) {
  return {
    time: TIMES.includes(saved?.time) ? saved.time : 'normal',
    risk: RISKS.includes(saved?.risk) ? saved.risk : 'normal',
  };
}

// «NORMAL · 20 s · RIESGO ×1»; sin tiempo: «SIN TIEMPO · NO PUNTÚA».
export function modeLabel(mode) {
  const { time, risk } = savedMode(mode);
  if (time === 'none') return t.modeNone;
  return `${t.modeTime[time]} · ${SECONDS[time]} s · ${t.modeRisk(risk)}`;
}

export const playLabel = (mode) => {
  const { time } = savedMode(mode);
  return time === 'none' ? t.playNoTime : t.playSecs(SECONDS[time]);
};

const iso = (d) => d.toISOString().slice(0, 10);

// Días UTC seguidos con al menos una ronda, contando hasta hoy (o hasta ayer si hoy aún no se ha jugado).
export function streakOf(days, now = new Date()) {
  const set = new Set(days ?? []);
  const d = new Date(now);
  if (!set.has(iso(d))) d.setUTCDate(d.getUTCDate() - 1);
  let n = 0;
  while (set.has(iso(d))) { n++; d.setUTCDate(d.getUTCDate() - 1); }
  return n;
}

// Semana UTC de lunes a domingo: { label, played, today } por día, con los días jugados guardados en este dispositivo.
export function weekStrip(days, now = new Date()) {
  const set = new Set(days ?? []);
  const monday = new Date(now);
  monday.setUTCDate(monday.getUTCDate() - ((monday.getUTCDay() + 6) % 7));
  const today = iso(now);
  return t.weekDays.map((label, i) => {
    const d = new Date(monday);
    d.setUTCDate(monday.getUTCDate() + i);
    return { label, played: set.has(iso(d)), today: iso(d) === today };
  });
}
