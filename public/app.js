import { t, evalPhrase, formatLine } from './i18n.js';
import { renderFen } from './board.js';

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
let active = null;    // { round, fen, deadline }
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

const PANELS = ['answers', 'reveal', 'gate', 'done', 'error'];
function panel(name) {
  for (const p of PANELS) $(`#${p}`).hidden = p !== name;
  $('#ring').hidden = name !== 'answers';
  $('#view-play').classList.toggle('solo', name === 'gate' || name === 'done');
}

function tab(name) {
  for (const v of ['play', 'ranking', 'profile']) $(`#view-${v}`).hidden = v !== name;
  for (const b of $$('.tabs button')) {
    if (b.dataset.tab === name) b.setAttribute('aria-current', 'page');
    else b.removeAttribute('aria-current');
  }
  if (name === 'ranking') loadRanking();
  if (name === 'profile') renderProfile();
}

function showError(e) {
  stopTimer();
  $('#error-text').textContent = e.status === 410 ? t.errorGone : e.status === 0 ? t.errorNetwork : `${t.errorNetwork} (${e.message})`;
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
  const round = day.rounds[i];
  const resumed = round.status === 'started'; // ya mostrada antes (app cerrada a mitad): su reloj no se reinicia
  const { fen, seconds } = await api('/round/start', { roundId: round.roundId });
  round.status = 'started';
  const board = renderFen(fen);
  board.setAttribute('role', 'img');
  board.setAttribute('aria-label', t.boardLabel);
  $('#board-slot').replaceChildren(board);
  $('#turn').textContent = fen.split(' ')[1] === 'b' ? t.turnBlack : t.turnWhite;
  for (const b of $$('.call')) { b.disabled = false; b.classList.remove('chosen'); }
  panel('answers');
  active = { round, fen, resumed, deadline: performance.now() + seconds * 1000 };
  startTimer(seconds);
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
  const { round, fen, resumed } = active;
  active = null;
  stopTimer();
  for (const b of $$('.call')) { b.disabled = true; b.classList.toggle('chosen', !timedOut && b.dataset.call === call); }
  try {
    const res = await api('/round', { roundId: round.roundId, call });
    round.status = 'answered';
    round.result = res.result;
    store.set('tempo_rating', res.rating);
    markPlayed(day.date);
    reveal(res, fen, (timedOut || resumed) && res.result === 'miss' ? null : call);
  } catch (e) {
    if (e.status === 409) return loadDay(); // ya respondida (otra pestaña o reenvío): el servidor manda
    showError(e);
  }
}

function reveal(res, fen, call) {
  document.body.dataset.result = res.result;
  $('#verdict').textContent = call ? t[res.result] : t.timeout;
  $('#eval').textContent = evalPhrase(res.cp);
  // Barra de evaluación: parte blanca entre 3 % y 97 %, curva suave como las barras de Lichess.
  $('#eval-bar').style.setProperty('--white', `${50 + 47 * Math.tanh(res.cp / 400)}%`);
  $('#your-call').textContent = call ? t.yourCall(call) : t.noCall;
  $('#line').textContent = formatLine(fen, res.next);
  const i = day.rounds.findIndex((r) => r.status !== 'answered');
  $('#next').textContent = i === -1 ? t.summary : t.next(i + 1, day.rounds.length);
  hud(-1);
  panel('reveal');
  $('#next').focus({ preventScroll: true });
}

function showDone() {
  const done = answered();
  $('#done-score').textContent = t.score(done.filter((r) => r.result === 'hit').length, done.length);
  dots($('#done-dots'));
  $('#done-login').hidden = Boolean(user());
  $('#turn').textContent = '';
  panel('done');
}

/* ---------- racha local (días UTC con al menos una ronda) ---------- */

function markPlayed(date) {
  const days = store.get('tempo_days') ?? [];
  if (!days.includes(date)) store.set('tempo_days', [...days, date].slice(-400));
}

function streak() {
  const days = new Set(store.get('tempo_days') ?? []);
  const d = new Date();
  const iso = () => d.toISOString().slice(0, 10);
  if (!days.has(iso())) d.setUTCDate(d.getUTCDate() - 1);
  let n = 0;
  while (days.has(iso())) { n++; d.setUTCDate(d.getUTCDate() - 1); }
  return n;
}

/* ---------- ranking y perfil ---------- */

async function loadRanking() {
  const list = $('#ranking');
  try {
    const { users } = await api('/leaderboard?scope=global');
    const me = user()?.username;
    list.replaceChildren(...users.map((u, i) => {
      const li = document.createElement('li');
      if (u.username === me) li.className = 'me';
      const pos = document.createElement('span');
      pos.className = 'pos';
      pos.textContent = i + 1;
      const name = document.createElement('span');
      name.className = 'name';
      name.textContent = u.username;
      const rating = document.createElement('span');
      rating.className = 'rating';
      rating.textContent = u.rating;
      li.append(pos, name, rating);
      return li;
    }));
    $('#ranking-empty').hidden = users.length > 0;
  } catch (e) {
    list.replaceChildren();
    $('#ranking-empty').hidden = false;
    $('#ranking-empty').textContent = e.message;
  }
}

function renderProfile() {
  const u = user();
  $('#profile-name').textContent = u ? u.username : t.anonymous;
  $('#profile-avatar').textContent = u ? u.username[0].toUpperCase() : '?';
  $('#profile-anon').hidden = Boolean(u);
  $('#profile-login').hidden = Boolean(u);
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
  for (const b of $$('.tabs button')) b.addEventListener('click', () => tab(b.dataset.tab));
  $('#next').addEventListener('click', () => showNext().catch(showError));
  $('#retry').addEventListener('click', loadDay);
  $('#skip').addEventListener('click', () => {
    gateSkipped = true;
    sessionStorage.setItem('tempo_skip', '1');
    showNext().catch(showError);
  });
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js', { scope: './' }).catch(() => {});
}

init();
// Vuelta del login en nativo: Lichess redirige a com.chedex.tempo://callback y el sistema reabre la app (@capacitor/app).
if (NATIVE) window.Capacitor.Plugins.App?.addListener('appUrlOpen', ({ url }) => {
  if (url.startsWith(NATIVE_REDIRECT)) finishLogin(new URL(url).searchParams).then(loadDay);
});
const params = new URLSearchParams(location.search);
(location.pathname.endsWith('/callback') ? finishLogin(params) : Promise.resolve()).then(loadDay);
