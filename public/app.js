import { t, evalPhrase, formatLine, signed } from './i18n.js';
import { renderFen } from './board.js';
import { savedMode, modeLabel, playLabel, streakOf, weekStrip } from './home.js';

// En la app Capacitor el origen es https://localhost: API absoluta y sesión por Bearer (la cookie no viaja).
const NATIVE = window.Capacitor?.isNativePlatform?.() ?? false;
const API = NATIVE ? 'https://chedex.app/tempo/api' : '/tempo/api';
const NATIVE_REDIRECT = 'com.chedex.tempo://callback';
const LICHESS = 'https://lichess.org';
const CLIENT_ID = 'chedex-tempo';
const TRIALS = 3;
const RING = 2 * Math.PI * 20;

const $ = (sel) => document.querySelector(sel);
const $$ = (sel) => document.querySelectorAll(sel);

// localStorage guarda nombre público, puntuación, días jugados y, solo en nativo, el id de sesión; nunca el token de Lichess.
const store = {
  get(k) { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} },
};

let day = null;       // respuesta de /daily
let practiceMode = null; // modo elegido en la práctica; se conserva entre rondas
let prac = null;      // respuesta de /practice/next (misma forma, una ronda)
let practicing = false;
let active = null;    // { round, ctx, fen, resumed, deadline }
let rankScope = 'global';
let timer = 0;
let gateSkipped = sessionStorage.getItem('tempo_skip') === '1';

async function api(path, body) {
  let res;
  const sid = NATIVE && store.get('tempo_sid');
  const headers = {
    ...(body && { 'content-type': 'application/json' }),
    ...(NATIVE && { 'x-tempo-client': 'native' }),
    ...(sid && { authorization: `Bearer ${sid}` }),
  };
  const credentials = NATIVE ? 'omit' : 'same-origin';
  try {
    res = await fetch(API + path, body
      ? { method: 'POST', headers, body: JSON.stringify(body), credentials }
      : { headers, credentials });
  } catch { throw Object.assign(new Error(t.errorNetwork), { status: 0 }); }
  const data = await res.json().catch(() => ({}));
  if (NATIVE && data.sessionId) store.set('tempo_sid', data.sessionId);
  if (!res.ok) throw Object.assign(new Error(data.error || String(res.status)), { status: res.status });
  return data;
}

/* ---------- vistas ---------- */

const PANELS = ['answers', 'reveal', 'setup', 'gate', 'done', 'error'];
function panel(name) {
  for (const p of PANELS) $(`#${p}`).hidden = p !== name;
  $('#ring').hidden = name !== 'answers';
  $('#change-mode').hidden = name !== 'reveal'; // cambiar tiempo/riesgo solo entre rondas
  $('#view-play').classList.toggle('solo', ['setup', 'gate', 'done'].includes(name));
}

function tab(name, dailyOnly = false) {
  for (const v of ['home', 'play', 'ranking', 'profile']) $(`#view-${v}`).hidden = v !== name;
  for (const b of $$('.tabs button')) {
    if (b.dataset.tab === name) b.setAttribute('aria-current', 'page');
    else b.removeAttribute('aria-current');
  }
  if (name === 'home') renderHome();
  if (name === 'play') openPlay(dailyOnly);
  if (name === 'ranking') loadRanking();
  if (name === 'profile') renderProfile();
}

function showError(e) {
  stopTimer();
  $('#error-text').textContent = e.status === 410 ? t.errorGone : e.status === 429 ? t.errorLimit
    : e.status === 0 ? t.errorNetwork : `${t.errorNetwork} (${e.message})`;
  panel('error');
}

function toast(text) {
  const el = $('#toast');
  el.textContent = text;
  el.hidden = false;
  setTimeout(() => { el.hidden = true; }, 3500);
}

function dots(list) {
  list.replaceChildren(...(day?.rounds ?? []).map((r) => {
    const li = document.createElement('li');
    li.className = `dot-result ${r.result ?? 'pending'}`;
    li.title = r.result ? t[r.result] : '';
    return li;
  }));
}

const answered = () => (day?.rounds ?? []).filter((r) => r.status === 'answered');
const user = () => store.get('tempo_user');

// Cabecera: puntos de progreso (el actual resaltado) y racha. Solo presentación.
function hud(current) {
  const pips = $('#progress-dots');
  dots(pips);
  pips.children[current]?.classList.add('now');
  const n = streak();
  $('#streak-n').textContent = n;
  $('#streak').hidden = n === 0;
  $('#streak').title = `${t.streakLabel}: ${t.streak(n)}`;
}

/* ---------- reto diario ---------- */

async function loadDay() {
  panel(null);
  practicing = false;
  $('#turn').textContent = t.loading;
  try {
    day = await api('/daily');
    await showNext();
  } catch (e) { showError(e); }
}

async function showNext() {
  delete document.body.dataset.result;
  const i = day.rounds.findIndex((r) => r.status !== 'answered');
  const total = day.rounds.length;
  const done = answered();
  $('#progress').textContent = i === -1 ? '' : t.progress(i + 1, total) + (i < TRIALS && !user() ? ` · ${t.trialTag}` : '');
  hud(i);
  if (i === -1) return showDone();
  if (done.length >= TRIALS && !user() && !gateSkipped) {
    $('#gate-score').textContent = t.score(done.filter((r) => r.result === 'hit').length, done.length);
    return panel('gate');
  }
  if (!day.mode) return showSetup(day, showNext); // primera ronda de la tanda: pantalla «Partida»
  return playRound(day.rounds[i], day);
}

// Jugar: siempre pasa primero por «Partida». Empezar sigue el reto si queda (o muestra el acceso/resumen sin cuenta)
// y, con el reto terminado y cuenta, la práctica. dailyOnly («Reto diario» de Inicio): sin «Partida» si ya hay modo.
async function openPlay(dailyOnly) {
  stopTimer();
  active = null; // una ronda a medias se reanuda con su reloj del servidor
  practicing = false;
  delete document.body.dataset.result;
  panel(null);
  hud(-1);
  $('#turn').textContent = t.loading;
  try { day = await api('/daily'); } catch (e) { return showError(e); }
  const saved = store.get('tempo_mode');
  if (dailyOnly && (saved || day.mode)) { // el modo se fija por ronda: manda el último elegido
    day.mode = saved ? savedMode(saved) : day.mode;
    return showNext().catch(showError);
  }
  showSetup(day, () => {
    if (!user() || day.rounds.some((r) => r.status !== 'answered')) return showNext();
    practiceMode = day.mode;
    return nextPractice();
  });
}

/* ---------- práctica (tras el reto, con cuenta) ---------- */

async function nextPractice() {
  practicing = true;
  delete document.body.dataset.result;
  panel(null);
  $('#progress').textContent = t.practiceTag;
  hud(-1);
  prac = await api('/practice/next', {});
  if (practiceMode) prac.mode = practiceMode;
  if (!prac.mode) return showSetup(prac, () => playRound(prac.rounds[0], prac));
  return playRound(prac.rounds[0], prac);
}

/* ---------- pantalla «Partida»: tiempo y riesgo de la tanda ---------- */

// Copia de src/core/score.js (la PWA no importa src/). Solo para mostrar lo que hay en juego; el servidor calcula el real.
const BAND_BASE = { '<1200': 1000, '1200-1600': 1400, '1600-2000': 1800, '>2000': 2200 };
const TIME_MULT = { fast: 1.25, normal: 1, none: 0 };
const RISK_MULT = { low: 0.5, normal: 1, high: 2 };

// Fallo contra la dificultad media de su franja; acierto «hasta» contra la más difícil (+100), con su rating y K actuales.
function stakes({ band, elo }, { time, risk }) {
  const mult = TIME_MULT[time] * RISK_MULT[risk];
  const k = elo.played < 30 ? 32 : 16;
  const expected = (d) => 1 / (1 + 10 ** ((d - elo.rating) / 400));
  const base = BAND_BASE[band] ?? 1400;
  return { loss: Math.round(k * expected(base) * mult), win: Math.round(k * (1 - expected(base + 100)) * mult) };
}

let onStart = null;
function showSetup(ctx, then) {
  const saved = store.get('tempo_mode') ?? {};
  const form = $('#setup');
  form.elements.time.value = Object.prototype.hasOwnProperty.call(TIME_MULT, saved.time ?? '') ? saved.time : 'normal';
  form.elements.risk.value = Object.prototype.hasOwnProperty.call(RISK_MULT, saved.risk ?? '') ? saved.risk : 'normal';
  const update = () => {
    const mode = { time: form.elements.time.value, risk: form.elements.risk.value };
    form.toggleAttribute('data-none', mode.time === 'none');
    const { loss, win } = stakes(ctx, mode);
    $('#setup-note').textContent = mode.time === 'none' ? t.timeNoneNote : t.riskNote(loss, win);
    $('#stake').textContent = mode.time === 'none' ? '0' : `±${Math.max(loss, win)}`;
    return mode;
  };
  form.oninput = update;
  update();
  onStart = () => {
    ctx.mode = update();
    store.set('tempo_mode', ctx.mode);
    if (practicing) practiceMode = ctx.mode;
    then().catch(showError);
  };
  $('#turn').textContent = '';
  panel('setup');
}

async function playRound(round, ctx) {
  const resumed = round.status === 'started'; // ya mostrada antes (app cerrada a mitad): su reloj no se reinicia
  const { fen, seconds, remaining, mode } = await api('/round/start', { roundId: round.roundId, mode: ctx.mode });
  ctx.mode = mode; // manda el servidor (modo fijado en la tanda)
  round.status = 'started';
  const board = renderFen(fen);
  board.setAttribute('role', 'img');
  board.setAttribute('aria-label', t.boardLabel);
  $('#board-slot').replaceChildren(board);
  $('#turn').textContent = fen.split(' ')[1] === 'b' ? t.turnBlack : t.turnWhite;
  for (const b of $$('.call')) { b.disabled = false; b.classList.remove('chosen'); }
  panel('answers');
  // Reanudar una ronda sin tiempo no puede haber agotado el reloj.
  // El reloj manda el servidor: al reanudar solo queda lo que le quedaba (0 = ya agotada, se cierra como fallo por tiempo).
  const left = remaining ?? (seconds ?? 0) * 1000;
  active = { round, ctx, fen, resumed: resumed && Boolean(seconds), deadline: performance.now() + left };
  if (seconds) startTimer(left / 1000);
  else { stopTimer(); $('#ring').hidden = true; } // sin tiempo: sin reloj ni anillo
}

function startTimer(seconds) {
  stopTimer();
  const bar = $('#ring-bar');
  bar.style.strokeDasharray = RING;
  bar.classList.remove('run');
  void bar.getBoundingClientRect(); // reinicia la animación CSS
  bar.style.animationDuration = `${seconds}s`;
  bar.classList.add('run');
  const tick = () => {
    const left = active.deadline - performance.now();
    $('#secs').textContent = Math.max(0, Math.ceil(left / 1000));
    $('#ring').classList.toggle('urgent', left < 3000);
    // El cliente arranca después que el servidor: al agotarse aquí, el servidor ya cuenta fallo.
    if (left <= 0) answer('equal', true);
  };
  tick();
  timer = setInterval(tick, 200);
}

function stopTimer() {
  clearInterval(timer);
  timer = 0;
}

async function answer(call, timedOut = false) {
  if (!active) return;
  const { round, ctx, fen, resumed } = active;
  active = null;
  stopTimer();
  for (const b of $$('.call')) { b.disabled = true; b.classList.toggle('chosen', !timedOut && b.dataset.call === call); }
  try {
    const res = await api('/round', { roundId: round.roundId, call });
    round.status = 'answered';
    round.result = res.result;
    store.set('tempo_rating', res.rating);
    markPlayed(ctx.date);
    reveal(res, fen, (timedOut || resumed) && res.result === 'miss' ? null : call, ctx);
  } catch (e) {
    if (e.status === 409) return loadDay(); // ya respondida (otra pestaña o reenvío): el servidor manda
    showError(e);
  }
}

function reveal(res, fen, call, ctx) {
  document.body.dataset.result = res.result;
  $('#verdict').textContent = call ? t[res.result] : t.timeout;
  $('#eval').textContent = evalPhrase(res.cp);
  // Barra de evaluación: parte blanca entre 3 % y 97 %, curva suave como las barras de Lichess.
  $('#eval-bar').style.setProperty('--white', `${50 + 47 * Math.tanh(res.cp / 400)}%`);
  $('#your-call').textContent = call ? t.yourCall(call) : t.noCall;
  $('#line').textContent = formatLine(fen, res.next);
  $('#delta').textContent = ctx.mode?.time === 'none' ? t.trainingNote : t.delta(res.delta);
  $('#delta').dataset.sign = ctx.mode?.time === 'none' ? 0 : Math.sign(res.delta);
  const i = day.rounds.findIndex((r) => r.status !== 'answered');
  $('#next').textContent = practicing ? t.nextPractice : i === -1 ? t.summary : t.next(i + 1, day.rounds.length);
  hud(-1);
  panel('reveal');
  $('#next').focus({ preventScroll: true });
}

function showDone() {
  const done = answered();
  $('#done-score').textContent = t.score(done.filter((r) => r.result === 'hit').length, done.length);
  dots($('#done-dots'));
  $('#done-login').hidden = Boolean(user());
  $('#keep-playing').hidden = !user(); // la práctica exige cuenta
  $('#done-text').textContent = user() ? t.doneText : t.doneTextAnon;
  $('#turn').textContent = '';
  panel('done');
}

/* ---------- racha local (días UTC con al menos una ronda) ---------- */

function markPlayed(date) {
  const days = store.get('tempo_days') ?? [];
  if (!days.includes(date)) store.set('tempo_days', [...days, date].slice(-400));
}

const streak = () => streakOf(store.get('tempo_days'));

/* ---------- ranking y perfil ---------- */

const el = (tag, cls, text) => Object.assign(document.createElement(tag), { className: cls, textContent: text ?? '' });

// Fila: posición, avatar con inicial, nombre + barra relativa al líder, píldora con la cifra.
function rankRow({ pos, name, value, share, sub, me }) {
  const li = el('li', me ? 'me' : '');
  const who = el('div', 'who');
  const bar = el('span', 'bar');
  bar.style.setProperty('--share', `${Math.round(Math.max(0.03, Math.min(1, share)) * 100)}%`);
  who.append(el('span', 'name', name), ...(sub ? [el('span', 'sub', sub)] : []), bar);
  li.append(el('span', 'pos', pos), el('span', 'avatar sm', name[0]?.toUpperCase()), who, el('span', 'pill', value));
  return li;
}

async function loadRanking() {
  const list = $('#ranking');
  const week = rankScope === 'week';
  for (const b of $$('.switch button')) b.setAttribute('aria-pressed', String(b.dataset.scope === rankScope));
  $('#ranking-hint').textContent = week ? t.rankingHintWeek : t.rankingHint;
  try {
    const { users, me } = await api(`/leaderboard?scope=${rankScope}`);
    const key = week ? 'gain' : 'rating';
    const fmt = (v) => (week ? signed(v) : String(v));
    // Barra: ELO sobre el mínimo (100) relativo al líder; en Semana, ganancia relativa a la del líder.
    const lead = users[0]?.[key] ?? 0;
    const share = (v) => (week ? Math.max(0, v) / Math.max(1, lead) : (v - 100) / Math.max(1, lead - 100));
    const mine = user()?.username;
    list.replaceChildren(...users.map((u, i) =>
      rankRow({ pos: i + 1, name: u.username, value: fmt(u[key]), share: share(u[key]), me: u.username === mine })));
    $('#ranking-me').hidden = !me || !mine;
    if (me && mine) {
      $('#ranking-me').replaceChildren(rankRow({
        pos: me.position ?? '—', name: mine, value: fmt(me[key]), share: share(me[key]), me: true,
        sub: me.position ? `${t.you} · ${t.meRounds(me.rounds)}` : t.meNeed(10 - me.rounds),
      }));
    }
    $('#ranking-empty').textContent = t.rankingEmpty;
    $('#ranking-empty').hidden = users.length > 0;
  } catch (e) {
    list.replaceChildren();
    $('#ranking-me').hidden = true;
    $('#ranking-empty').hidden = false;
    $('#ranking-empty').textContent = e.message;
  }
}

/* ---------- Inicio ---------- */

async function renderHome() {
  const mode = savedMode(store.get('tempo_mode'));
  $('#home-play').textContent = playLabel(mode);
  $('#home-mode').textContent = modeLabel(mode);
  $('#home-streak').textContent = t.streakRow(streak());
  $('#home-days').replaceChildren(...weekStrip(store.get('tempo_days')).map((d) =>
    el('li', [d.played && 'played', d.today && 'hoy'].filter(Boolean).join(' '), d.label)));
  const showRating = () => { $('#home-rating').textContent = day?.elo?.rating ?? store.get('tempo_rating') ?? 1000; };
  showRating();
  const [daily, week] = await Promise.allSettled([api('/daily'), api('/leaderboard?scope=week')]);
  if (daily.status === 'fulfilled') { day = daily.value; showRating(); }
  const me = user() && week.status === 'fulfilled' ? week.value.me : null;
  $('#home-change').hidden = !me;
  $('#home-week').hidden = !me;
  if (me) {
    $('#home-gain').textContent = t.weekGain(me.gain);
    $('#home-gain').dataset.sign = Math.sign(me.gain);
    $('#home-since').textContent = day?.elo ? ` · ${t.sinceStart(day.elo.rating - 1000)}` : '';
    $('#home-week').textContent = t.weekRow(me.gain);
  }
  const top = week.status === 'fulfilled' ? week.value.users.slice(0, 3) : [];
  const mine = user()?.username;
  $('#home-top3').replaceChildren(...top.map((u, i) =>
    rankRow({ pos: i + 1, name: u.username, value: signed(u.gain), share: 1, me: u.username === mine })));
  $('#home-top-empty').hidden = top.length > 0;
}

function renderProfile() {
  const u = user();
  $('#profile-name').textContent = u ? u.username : t.anonymous;
  $('#profile-avatar').textContent = u ? u.username[0].toUpperCase() : '?';
  $('#profile-anon').hidden = Boolean(u);
  $('#profile-login').hidden = Boolean(u);
  $('#account').hidden = !u;
  $('#profile-rating').textContent = store.get('tempo_rating') ?? '—';
  $('#profile-streak').textContent = t.streak(streak());
  dots($('#profile-dots'));
}

/* ---------- Lichess OAuth PKCE (sin secreto, sin scopes) ---------- */

const b64url = (bytes) => btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const redirectUri = () => NATIVE ? NATIVE_REDIRECT : `${location.origin}/tempo/app/callback`;
// En nativo, Android puede cerrar la WebView mientras el usuario está en el navegador: sessionStorage no basta.
const pkceStore = NATIVE ? localStorage : sessionStorage;

async function startLogin() {
  const verifier = b64url(crypto.getRandomValues(new Uint8Array(32)));
  const state = b64url(crypto.getRandomValues(new Uint8Array(16)));
  const challenge = b64url(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier)));
  pkceStore.setItem('tempo_pkce', JSON.stringify({ verifier, state }));
  const q = new URLSearchParams({
    response_type: 'code', client_id: CLIENT_ID, redirect_uri: redirectUri(),
    code_challenge_method: 'S256', code_challenge: challenge, state,
  });
  location.assign(`${LICHESS}/oauth?${q}`);
}

async function finishLogin(params) {
  let saved = null;
  try { saved = JSON.parse(pkceStore.getItem('tempo_pkce')); } catch {}
  pkceStore.removeItem('tempo_pkce');
  history.replaceState(null, '', './');
  if (params.get('error')) return toast(t.loginCancelled);
  const code = params.get('code');
  if (!saved || !code || params.get('state') !== saved.state) return toast(t.errorLogin);
  try {
    const res = await fetch(`${LICHESS}/api/token`, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ grant_type: 'authorization_code', code, code_verifier: saved.verifier, redirect_uri: redirectUri(), client_id: CLIENT_ID }),
    });
    const { access_token: token } = await res.json();
    if (!res.ok || !token) throw new Error('token');
    try {
      const me = await api('/auth/lichess', { token });
      store.set('tempo_user', { username: me.username });
      store.set('tempo_rating', me.rating);
      toast(t.loggedIn(me.username));
    } finally {
      // El Worker ya ha leído la identidad: revocamos el token para que no quede vivo en ninguna parte.
      fetch(`${LICHESS}/api/token`, { method: 'DELETE', headers: { authorization: `Bearer ${token}` } }).catch(() => {});
    }
  } catch { toast(t.errorLogin); }
}

/* ---------- arranque ---------- */

function init() {
  for (const el of $$('[data-i18n]')) el.textContent = t[el.dataset.i18n];
  $('#ring').setAttribute('aria-label', t.secondsLeft);
  for (const b of $$('.call')) b.addEventListener('click', () => answer(b.dataset.call));
  for (const b of $$('.login')) b.addEventListener('click', startLogin);
  const leave = async (path, body, msg, clear) => {
    try { await api(path, body); } catch (e) { return toast(e.message); }
    for (const k of ['tempo_user', 'tempo_rating', ...clear]) store.set(k, null);
    day = null; prac = null; practicing = false; practiceMode = null;
    tab('home');
    toast(msg);
  };
  $('#logout').addEventListener('click', () => leave('/auth/logout', {}, t.loggedOut, []));
  $('#delete-account').addEventListener('click', () => {
    if (confirm(t.deleteConfirm)) leave('/auth/delete', { confirm: true }, t.deleted, ['tempo_days', 'tempo_mode']);
  });
  for (const b of $$('.tabs button')) b.addEventListener('click', () => tab(b.dataset.tab));
  for (const b of $$('.go-home')) b.addEventListener('click', () => tab('home'));
  $('#home-play').addEventListener('click', () => tab('play'));
  $('#home-mode').addEventListener('click', () => tab('play'));
  $('#home-daily').addEventListener('click', () => tab('play', true));
  $('#home-top').addEventListener('click', () => tab('ranking'));
  $('#next').addEventListener('click', () => (practicing ? nextPractice() : showNext()).catch(showError));
  $('#change-mode').addEventListener('click', () => {
    const again = practicing ? nextPractice : showNext;
    showSetup(practicing ? prac : day, () => again());
  });
  $('#keep-playing').addEventListener('click', () => nextPractice().catch(showError));
  $('#setup').addEventListener('submit', (e) => { e.preventDefault(); onStart?.(); });
  for (const b of $$('.switch button')) b.addEventListener('click', () => { rankScope = b.dataset.scope; loadRanking(); });
  $('#retry').addEventListener('click', loadDay);
  $('#skip').addEventListener('click', () => {
    gateSkipped = true;
    sessionStorage.setItem('tempo_skip', '1');
    showNext().catch(showError);
  });
  // En nativo la web ya va empaquetada: el service worker solo añadiría una caché que puede servir un shell viejo.
  if (!NATIVE && 'serviceWorker' in navigator) navigator.serviceWorker.register('sw.js', { scope: './' }).catch(() => {});
}

init();
if (NATIVE) {
  const App = window.Capacitor.Plugins.App;
  // Vuelta del login en nativo: Lichess redirige a com.chedex.tempo://callback y el sistema reabre la app (@capacitor/app).
  App?.addListener('appUrlOpen', ({ url }) => {
    if (url.startsWith(NATIVE_REDIRECT)) finishLogin(new URL(url).searchParams).then(() => tab('home'));
  });
  // Atrás de Android: desde una pantalla interna vuelve a Inicio; en Inicio sale de la app.
  App?.addListener('backButton', () => ($('#view-home').hidden ? tab('home') : App.exitApp()));
}
const params = new URLSearchParams(location.search);
(location.pathname.endsWith('/callback') ? finishLogin(params) : Promise.resolve()).then(() => tab('home'));
