import {
  todayISO, displayType, normType, isLiftType, isFootType, shortType, orderedTypes, sessionDiff,
  isPortable, locKey, DEFAULT_LOCATION, warmups, working, unitOf, fmtTop, sessionKey, cloneStructure,
  fmtSet, fmtNum, topSet, volume, compareSets, hasData, exKey, varKey, cleanName, overloadStatus, prOf, movementKey, insightStats, pairs, realDrops, isCardio, isStation, looksShort, isIntervalType, isPlannedType,  isCardioName, normalizeGroups, groupLabels, fmtMinutes,
} from './core.js?v=52';
import { auth } from './google.js?v=52';
import { Store } from './store.js?v=52';

// ---------- setup ----------

const cfg = { ...window.CHOO_CONFIG };
const params = new URLSearchParams(location.search);
cfg.demo = !cfg.clientId || params.has('demo');

const redirect = auth.handleRedirect();
const store = new Store(cfg);
const $app = document.getElementById('app');
// Only #app scrolls (see styles.css). When the iPhone keyboard opens, iOS slides the
// whole page up and sometimes leaves it there, bars and all. Once nothing is being
// typed in, put the page back.
const typing = () => /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName || '');
const unshift = () => { if (!typing() && (window.scrollY || window.scrollX || window.visualViewport?.offsetTop)) window.scrollTo(0, 0); };
const settle = () => [0, 100, 400].forEach((ms) => setTimeout(unshift, ms)); // the keyboard takes a moment to slide away
document.addEventListener('focusout', settle);
// Locking the phone or switching apps closes the keyboard without a focusout, so end
// typing on the way out (every keystroke is already saved) and lay the page out fresh
// on the way back in.
const leave = () => { if (typing()) document.activeElement.blur(); };
const comeBack = () => {
  document.body.style.height = 'calc(100vh - 1px)'; // any change makes iOS redo the layout
  requestAnimationFrame(() => { document.body.style.height = ''; });
  setTimeout(() => { document.body.style.height = ''; }, 150);
  settle();
};
document.addEventListener('visibilitychange', () => (document.hidden ? leave() : comeBack()));
window.addEventListener('pagehide', leave);
window.addEventListener('pageshow', (ev) => { if (ev.persisted) comeBack(); });
window.addEventListener('scroll', unshift);
window.visualViewport?.addEventListener('resize', settle);
const $status = document.getElementById('status');

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const COMMON_EQUIPMENT = ['Barbell', 'DB', 'Bodyweight', 'Cable', 'Machine', 'Smith machine', 'Kettlebell', 'Bands'];

// Lifting sessions have a gym. Missing means your home gym.
const sessionLoc = (s) => (s.location || '').trim() || DEFAULT_LOCATION;
const isHome = (loc) => locKey(loc) === locKey(DEFAULT_LOCATION);

const toDate = (iso) => { const [y, m, d] = iso.split('-').map(Number); return new Date(y, m - 1, d, 12); };
const addDays = (iso, n) => { const d = toDate(iso); d.setDate(d.getDate() + n); return todayISO(d); };
const mondayOf = (iso) => { const d = toDate(iso); const k = (d.getDay() + 6) % 7; d.setDate(d.getDate() - k); return todayISO(d); };
const nice = (iso, withDow = true) => { const d = toDate(iso); return `${withDow ? DOW[d.getDay()] + ' ' : ''}${MON[d.getMonth()]} ${d.getDate()}`; };
const niceShort = (iso) => { const d = toDate(iso); const y = d.getFullYear() !== new Date().getFullYear() ? ` '${String(d.getFullYear()).slice(2)}` : ''; return `${MON[d.getMonth()]} ${d.getDate()}${y}`; };

function typeClass(t) {
  const n = normType(t);
  if (['push', 'pull', 'legs', 'surf', 'run', 'rest'].includes(n)) return 't-' + n;
  if (n.includes('push')) return 't-push';
  if (n.includes('pull')) return 't-pull';
  if (n.includes('leg')) return 't-legs';
  return isLiftType(n) ? 't-lift' : isIntervalType(n) ? 't-int' : 't-other';
}

function setsLine(ex) {
  if (isStation(ex)) return [ex.time, ex.w && `${ex.w} lbs`].filter(Boolean).join(' · ');
  if (isCardio(ex)) return [ex.min && `${ex.min} min`, ex.mi && `${ex.mi} mi`].filter(Boolean).join(' · ');
  const wu = warmups(ex).map(fmtSet).filter(Boolean);
  const work = working(ex).map(fmtSet).filter(Boolean).join(' · ');
  return (wu.length ? `(WU ${wu.join(', ')}) ` : '') + work;
}

// ---------- routing ----------

function route() {
  const parts = location.hash.replace(/^#\/?/, '').split('/').map(decodeURIComponent);
  return { name: parts[0] || 'week', args: parts.slice(1) };
}
const go = (h) => { location.hash = h; };

// In-app back stack, so "‹" returns to wherever you tapped from.
const navStack = [location.hash || '#/week'];
let replacing = false;
window.addEventListener('hashchange', () => {
  const h = location.hash || '#/week';
  if (replacing) { navStack[navStack.length - 1] = h; replacing = false; }
  else if (navStack.length > 1 && navStack[navStack.length - 2] === h) navStack.pop();
  else navStack.push(h);
  draft = null; dayEdit = null; varOpen = null; varExpanded = false; nameOpen = null; nameExpanded = false; swipeOpen = null;
  render(); $app.scrollTo(0, 0);
});
function goBack(fallback) {
  if (navStack.length > 1) history.back(); else go(fallback || '#/week');
}
// Swap the current screen without leaving it in the back stack (new -> session).
function replaceTo(h) { replacing = true; location.replace(h); }
store.on(() => {
  renderStatus();
  // The session screen keeps its draft, so it only redraws while still empty
  // (past days to copy from may have just loaded).
  const r = route().name;
  // Garmin marked this workout complete while it was open: pick that up, so saving
  // the open screen doesn't undo it.
  if (r === 's' && draft && !dayEdit) {
    const key = sessionKey(draft.date, draft.slot), saved = store.get(key);
    if (saved && !store.dirty.has(key) && saved.done && !draft.done) { draft = null; render(); return; }
    const vs = $app.querySelector('.gm-slot');
    if (vs) vs.innerHTML = garminCard(draft);
  }
  if ((r !== 's' || (draft && !draft.exercises.length)) && !dayEdit) render();
});
window.addEventListener('online', () => store.sync());
document.addEventListener('change', (ev) => {
  if (ev.target.matches('[data-older]') && ev.target.value && onTypePick) onTypePick(ev.target.value);
});
// Coming back to the app pulls fresh sheet data (Garmin fills land while it sits in the background).
document.addEventListener('visibilitychange', () => {
  if (document.hidden) return;
  if (!ensureToken()) return;
  if (Date.now() - store.loadedAt > 60000) store.refresh(); else store.sync();
});

// Google tokens last an hour. When it has run out, renew it quietly instead of
// showing stale data. If Google wants a tap (or the quiet try just failed), show Sign in.
const SILENT_KEY = 'cc.silentAt';
function ensureToken() {
  if (cfg.demo || auth.token()) return true;
  const last = +localStorage.getItem(SILENT_KEY) || 0;
  if (auth.signedInBefore() && !(redirect && redirect.error) && Date.now() - last > 5 * 60_000) {
    localStorage.setItem(SILENT_KEY, String(Date.now()));
    auth.signIn(cfg.clientId, location.hash, true);
    return false;
  }
  store.status.needsAuth = true;
  store.status.error = 'Sign in to sync';
  renderStatus();
  return false;
}

// ---------- status pill ----------

function renderStatus() {
  const st = store.status;
  let txt = '', cls = '';
  if (cfg.demo) { txt = 'Demo'; cls = 'demo'; }
  if (st.syncing) { txt = 'Syncing…'; cls = 'busy'; }
  else if (st.needsAuth) { txt = 'Sign in'; cls = 'warn'; }
  else if (st.error) { txt = store.dirty.size ? `${store.dirty.size} unsynced` : 'Error'; cls = 'warn'; }
  else if (store.dirty.size) { txt = 'Saving…'; cls = 'busy'; }
  else if (!cfg.demo) { txt = 'Synced'; cls = 'ok'; }
  $status.textContent = txt;
  $status.className = 'pill ' + cls;
  $status.title = st.error || '';
}
$status.addEventListener('click', () => {
  if (store.status.needsAuth) auth.signIn(cfg.clientId);
  else if (store.status.error) alert(store.status.error);
  else store.refresh();
});

// ---------- views ----------

let draft = null; // working copy of the session being edited

function render() {
  try { renderRoute(); } catch (e) { showError(e); }
}

// Never leave a blank screen: show what broke and a way out.
function showError(e) {
  console.error(e);
  $app.innerHTML = `<div class="card"><b>Something broke on this screen.</b>
    <p class="small muted">${esc(e && (e.stack || e.message) || e)}</p>
    <button class="btn primary block" onclick="location.reload()">Reload</button>
    <button class="btn block" onclick="location.hash='#/week'">Go to week view</button></div>`;
}
window.addEventListener('error', (ev) => showError(ev.error || ev.message));
window.addEventListener('unhandledrejection', (ev) => showError(ev.reason));

function renderRoute() {
  const r = route();
  document.querySelector('.back-tab')?.classList.toggle('off', navStack.length <= 1);
  renderStatus();
  document.querySelectorAll('.tabbar a').forEach((a) => a.classList.toggle('on', a.dataset.r === r.name || (r.name === 'week' && a.dataset.r === 'week')));
  if (!cfg.demo && !auth.token() && !store.sheetSessions.length) return renderSignIn();
  switch (r.name) {
    case 'month': return renderMonth(r.args[0]);
    case 'day': return renderDay(r.args[0]);
    case 's': return renderSession(r.args[0], r.args[1], r.args[2]);
    case 'new': return renderNew(r.args[0], r.args[1], r.args[2], r.args[3]);
    case 'ex': return renderExercise(r.args[0], r.args[1]);
    case 'settings': return renderSettings();
    default: return renderWeek(r.args[0]);
  }
}

function renderSignIn() {
  $app.innerHTML = `
    <div class="center">
      <h1>CHOO CHOO</h1>
      <p class="muted">Sign in with the Google account that owns the sheet.</p>
      <button class="btn primary big" id="signin">Sign in with Google</button>
      ${redirect && redirect.error ? `<p class="warn-text">Sign-in failed: ${esc(redirect.error)}</p>` : ''}
    </div>`;
  document.getElementById('signin').onclick = () => auth.signIn(cfg.clientId);
}

// Week view: the planning screen.
const emptyDay = (d) => (d < todayISO() ? 'Nothing recorded · rest day' : 'Nothing planned');

function renderWeek(anchor) {
  const start = mondayOf(anchor || todayISO());
  const today = todayISO();
  let html = `
    <div class="bar">
      <button class="btn ghost" data-go="#/week/${addDays(start, -7)}">‹</button>
      <div class="bar-title">${nice(start, false)} – ${nice(addDays(start, 6), false)}</div>
      <button class="btn ghost" data-go="#/week/${addDays(start, 7)}">›</button>
    </div>
    <div class="row-actions"><button class="btn small" data-go="#/week/${today}">This week</button><button class="btn small" data-go="#/month/${start.slice(0, 7)}">Month</button>${weekMilesPill(start)}</div>
    <div class="week">`;
  for (let i = 0; i < 7; i++) {
    const d = addDays(start, i);
    const shown = store.shownOn(d);
    html += `<a class="day-row ${d === today ? 'today' : ''} ${d < today ? 'past' : ''}" href="#/day/${d}">
      <div class="day-date"><span>${DOW[toDate(d).getDay()]}</span><b>${toDate(d).getDate()}</b></div>
      <div class="day-body">${shown.length ? shown.map((s) => `
        <div class="sess-line ${s.done ? 'is-done' : ''}">${doneBox(s)}<span class="chip ${typeClass(s.type)}">${esc(s.slot)} · ${esc(shortType(s.type) || 'Workout')}</span>
        <span class="muted small">${s.done ? `<b class="done-note">${s.short ? 'Shortened workout completed' : 'Workout completed'}</b>` : [s.exercises.length ? `${s.exercises.length} ex${s.exercises.some(hasData) ? '' : ' · planned'}` : '', s.miles ? `${esc(s.miles)} mi` : '', s.source === 'sheet' ? 'sheet' : ''].filter(Boolean).join(' · ')}</span></div>`).join('') : `<span class="muted small">${emptyDay(d)}</span>`}
      </div>${workoutButton(d, shown)}</a>`;
  }
  html += '</div>';
  $app.innerHTML = html;
}

function renderMonth(ym) {
  ym = ym || todayISO().slice(0, 7);
  const [y, m] = ym.split('-').map(Number);
  const first = `${ym}-01`;
  const prev = todayISO(new Date(y, m - 2, 1, 12)).slice(0, 7);
  const next = todayISO(new Date(y, m, 1, 12)).slice(0, 7);
  const start = mondayOf(first);
  const today = todayISO();
  let html = `
    <div class="bar">
      <button class="btn ghost" data-go="#/month/${prev}">‹</button>
      <div class="bar-title">${MON[m - 1]} ${y}</div>
      <button class="btn ghost" data-go="#/month/${next}">›</button>
    </div>
    <div class="row-actions"><button class="btn small" data-go="#/month/${today.slice(0, 7)}">Today</button><button class="btn small" data-go="#/week/${first}">Week</button></div>
    <div class="month"><div class="mh">M</div><div class="mh">T</div><div class="mh">W</div><div class="mh">T</div><div class="mh">F</div><div class="mh">S</div><div class="mh">S</div>`;
  for (let i = 0; i < 42; i++) {
    const d = addDays(start, i);
    if (i >= 35 && d.slice(0, 7) !== ym) break;
    const shown = store.shownOn(d);
    html += `<a class="mc ${d.slice(0, 7) !== ym ? 'out' : ''} ${d === today ? 'today' : ''}" href="#/day/${d}">
      <span class="mn">${toDate(d).getDate()}</span>
      ${shown.map((s) => `<span class="mt ${typeClass(s.type)}">${esc((shortType(s.type) || 'W').slice(0, 5))}</span>`).join('')}
    </a>`;
  }
  html += '</div>';
  $app.innerHTML = html;
}

// Right-side button on a week row: straight into workout mode for a lifting
// session you've set up, or "Start" for a lifting day planned in the sheet.
function workoutButton(d, shown) {
  const app = shown.find((x) => x.source === 'app' && isPlannedType(x.type) && x.exercises.length && !x.done);
  if (app) {
    const started = app.exercises.some((x) => hasData(x) || (isCardio(x) && (x.min || x.mi)));
    return `<button class="btn small go-btn" data-go="#/s/${d}/${app.slot}/log">${started ? 'Resume' : 'Start Workout'}</button>`;
  }
  // Plan only for future days. Today, an unplanned lift goes straight to the
  // set-up screen (copy last / start empty) under "Start Workout".
  const planned = shown.find((x) => isPlannedType(x.type) && !x.done && !x.exercises.length && d >= todayISO());
  if (planned) {
    const href = `#/new/${d}/${planned.slot}/${encodeURIComponent(displayType(planned.type))}`;
    return d > todayISO()
      ? `<button class="btn small go-btn ghostish" data-go="${href}">Plan</button>`
      : `<button class="btn small go-btn" data-go="${href}">Start Workout</button>`;
  }
  return '';
}

// Completion checkbox: works on app sessions and Training Plan entries alike
// (a Training Plan entry is copied into the app tab with the flag).
function doneBox(s) {
  return `<button class="check ${s.done ? 'on' : ''}" data-done="${s.date}|${s.slot}" aria-label="${s.done ? 'Mark not complete' : 'Mark complete'}">${s.done ? '✓' : ''}</button>`;
}

function toggleDone(key) {
  const [date, slot] = key.split('|');
  const cur = store.get(key) || store.sheetSessions.find((x) => x.date === date && x.slot === slot);
  if (!cur) return;
  const copy = JSON.parse(JSON.stringify(cur));
  copy.done = !cur.done;
  if (!copy.done) delete copy.short;
  store.upsert(copy);
}

function weekMilesPill(start) {
  let total = 0;
  const parts = [];
  for (let i = 0; i < 7; i++) {
    const d = addDays(start, i);
    for (const x of store.shownOn(d)) {
      const m = parseFloat(x.miles);
      if (!isNaN(m) && m > 0) { total += m; parts.push(`${DOW[toDate(d).getDay()]} ${fmtNum(m)}`); }
    }
  }
  return `<span class="miles-pill" title="${esc(parts.join(' · ') || 'No miles this week')}">${fmtNum(total)} mi</span>`;
}

// Shared type picker: core types by recent use, older ones in a dropdown,
// plus a custom box that can add the "Strength:" prefix.
let onTypePick = null;
function typePicker(selected) {
  const { core, older } = orderedTypes(store.history, todayISO());
  const sel = normType(selected);
  const chips = core.map((t) => `<button class="chip ${typeClass(t)} ${sel && normType(t) === sel ? 'sel' : ''}" data-pick="${esc(t)}">${esc(t)}</button>`);
  if (selected && !core.some((t) => normType(t) === sel)) chips.unshift(`<button class="chip ${typeClass(selected)} sel" data-pick="${esc(displayType(selected))}">${esc(displayType(selected))}</button>`);
  return `<div class="chips">${chips.join('')}</div>
    ${older.length ? `<select class="older" data-older><option value="">Older types…</option>${older.map((t) => `<option value="${esc(t)}">${esc(t)}</option>`).join('')}</select>` : ''}
    <div class="inline"><input id="typeOther" placeholder="Other type, e.g. Arms"><button class="btn small" data-pickcustom="strength">As strength</button><button class="btn small" data-pickcustom="plain">Use</button></div>`;
}

let dayEdit = null; // { key, what: 'type' | 'miles' }

// Garmin numbers for a session (filled by the server Mac twice a day).
const ZONE_NAMES = ['Warm up', 'Easy', 'Aerobic', 'Threshold', 'Max'];
// This workout against the average of every earlier one of the same type.
function garminCompare(s, a) {
  const past = [...new Set(store.garmin.filter((x) => x.date + x.slot < s.date + s.slot))].filter((x) => {
    const was = store.shownOn(x.date).find((y) => y.slot === x.slot);
    return was && normType(was.type) === normType(s.type);
  });
  const label = shortType(s.type);
  if (!past.length) return `<div class="gm gm-cmp small muted">First ${esc(label)} with Garmin data. Your next one compares to this.</div>`;
  const hard = (x) => (x.z4 == null && x.z5 == null ? null : (x.z4 || 0) + (x.z5 || 0));
  const rows = [
    ['Time', (x) => x.minutes, (v) => fmtMinutes(v)],
    ['Calories', (x) => x.calories],
    ['Avg HR', (x) => x.avgHR],
    ['Max HR', (x) => x.maxHR],
    ['Hard minutes (Z4+)', hard, (v) => fmtMinutes(v)],
    ['Training load', (x) => x.load],
    ['Aerobic TE', (x) => x.aerobic, (v) => v.toFixed(1), 0.05],
  ].map(([name, get, fmt = (v) => String(Math.round(v)), tiny = 0.5]) => {
    const now = get(a), vals = past.map(get).filter((v) => v != null);
    if (now == null || !vals.length) return '';
    const avg = vals.reduce((x, y) => x + y, 0) / vals.length;
    const step = tiny * 2, r = (v) => Math.round(v / step) * step, d = r(now) - r(avg); // diff matches the numbers shown
    const diff = Math.abs(d) < tiny ? 'same' : `${d > 0 ? '+' : '−'}${fmt(Math.abs(d))}`;
    return `<tr><td>${name}</td><td><b>${fmt(now)}</b></td><td>${fmt(avg)}</td><td class="muted">${diff}</td></tr>`;
  }).join('');
  const vs = past.length === 1 ? niceShort(past[0].date) : `Avg of ${past.length}`;
  return `<div class="gm gm-cmp"><table><tr class="muted small"><th>vs past ${esc(label)}</th><th>This</th><th>${vs}</th><th>Diff</th></tr>${rows}</table></div>`;
}

function garminCard(s) {
  const acts = store.garminFor(s.date, s.slot);
  if (!acts.length) return '';
  return acts.map((a) => {
    const stat = (v, l) => (v === '' || v == null ? '' : `<div class="gm-stat"><b>${esc(String(v))}</b><span>${esc(l)}</span></div>`);
    const foot = ['Run', 'Walk', 'Hike'].includes(a.kind);
    const head = [
      stat(fmtMinutes(a.minutes), 'time'),
      stat(a.calories, 'cal'),
      a.kind === 'Surf' ? stat(a.yards != null ? a.yards.toLocaleString() : '', 'yards') : '',
      a.kind === 'Surf' ? stat(a.waves, 'waves') : '',
      foot ? stat(a.miles, 'miles') : '',
      foot ? stat(a.pace, 'min/mi') : '',
    ].join('');
    const zones = [a.z1, a.z2, a.z3, a.z4, a.z5].map((z) => z || 0);
    const total = zones.reduce((x, y) => x + y, 0);
    const bar = total ? `<div class="gm-zones">${zones.map((z, i) => (z ? `<i class="z${i + 1}" style="flex:${z}" title="${ZONE_NAMES[i]} ${Math.round(z)} min"></i>` : '')).join('')}</div>
      <div class="gm-zone-key small muted">${zones.map((z, i) => (z >= 1 ? `<span><i class="z${i + 1}"></i>Z${i + 1} ${Math.round(z)}m</span>` : '')).join('')}</div>` : '';
    const te = [
      a.avgHR ? `HR <b>${a.avgHR}</b> avg · <b>${a.maxHR}</b> max` : '',
      a.aerobic != null ? `TE <b>${a.aerobic}</b> aerobic · <b>${a.anaerobic}</b> anaerobic` : '',
      a.load != null ? `Load <b>${Math.round(a.load)}</b>${a.label ? ` · ${esc(a.label)}` : ''}` : '',
    ].filter(Boolean).map((t) => `<div class="small">${t}</div>`).join('');
    return `<div class="gm">
      <div class="gm-title small"><b>Garmin</b> <span class="muted">${esc(a.start)}${a.location && a.kind !== 'Strength' ? ` · ${esc(a.location)}` : ''}</span></div>
      <div class="gm-stats">${head}</div>${bar}${te}</div>${isIntervalType(s.type) ? garminCompare(s, a) : ''}`;
  }).join('');
}

function sessionBlock(s) {
  const editable = s.source === 'app';
  const key = sessionKey(s.date, s.slot);
  const editing = dayEdit && dayEdit.key === key ? dayEdit.what : null;
  const showMiles = isFootType(s.type) || s.miles;
  if (editing === 'type') onTypePick = (t) => patchSession(key, { type: t });
  return `<div class="card">
    <div class="card-head">
      ${doneBox(s)}<span class="chip ${typeClass(s.type)}">${esc(s.slot)} · ${esc(displayType(s.type) || 'Workout')}</span>
      ${s.done ? `<b class="small done-note">${s.short ? 'Completed · shortened' : 'Completed'}</b>` : ''}
      ${s.miles ? `<span class="small"><b>${esc(s.miles)}</b> mi</span>` : ''}
      ${isPlannedType(s.type) && !isHome(sessionLoc(s)) ? `<span class="small loc">@ ${esc(sessionLoc(s))}</span>` : ''}
      <span class="muted small src">${editable ? 'App' : 'Training Plan'}</span>
    </div>
    ${s.exercises.map((e) => `<div class="ex-mini">
      <a href="#/ex/${encodeURIComponent(e.name)}/${encodeURIComponent(e.variation)}"><b>${esc(e.name)}</b> <span class="muted">${esc(e.variation)}</span></a>
      <div class="small">${esc(setsLine(e)) || '<span class="muted">planned</span>'}</div></div>`).join('')}
    ${s.notes ? `<p class="small muted">${esc(s.notes)}</p>` : ''}
    ${garminCard(s)}
    ${editing === 'type' ? `<div class="edit-panel">
      <span class="lbl">Change workout type</span>
      ${typePicker(s.type)}
      <button class="btn small" data-dayedit="">Cancel</button>
    </div>` : ''}
    ${editing === 'miles' ? `<div class="edit-panel">
      <span class="lbl">Miles</span>
      <div class="inline"><input id="milesIn" inputmode="decimal" value="${esc(s.miles)}" placeholder="0.0"><button class="btn primary" data-setmiles="${key}">Save</button></div>
      <button class="btn small" data-dayedit="">Cancel</button>
    </div>` : ''}
    <div class="row-actions" ${editing ? 'hidden' : ''}>
      ${editable ? `<button class="btn primary" data-go="#/s/${s.date}/${s.slot}">Open</button>` : ''}
      <button class="btn" data-dayedit="${key}|type">Change type</button>
      ${showMiles ? `<button class="btn" data-dayedit="${key}|miles">${s.miles ? 'Edit miles' : '+ Add miles'}</button>` : ''}
      ${editable && s.done && isPlannedType(s.type) && s.exercises.length ? `<button class="btn" data-short="${key}">${s.short ? 'Count as full workout' : 'Mark as shortened'}</button>` : ''}
      ${!editable && s.exercises.length ? `<button class="btn" data-repeat="${s.date}|${s.slot}">Repeat this workout</button>` : ''}
      ${!editable && !s.exercises.length && isPlannedType(s.type) ? `<button class="btn" data-go="#/new/${s.date}/${s.slot}/${encodeURIComponent(displayType(s.type))}">Plan this workout</button>` : ''}
    </div></div>`;
}

// Edit a session's type or miles from the day view. A Training Plan entry is
// copied into the app tab with the change; the Training Plan row is never touched.
function patchSession(key, patch) {
  const [date, slot] = key.split('|');
  const cur = store.get(key) || store.sheetSessions.find((x) => x.date === date && x.slot === slot);
  const base = cur ? JSON.parse(JSON.stringify(cur)) : { date, slot, type: '', miles: '', notes: '', exercises: [] };
  store.upsert({ ...base, ...patch });
  dayEdit = null;
  renderDay(date);
}

function renderDay(date) {
  date = date || todayISO();
  const shown = store.shownOn(date);
  const used = new Set(shown.map((s) => s.slot));
  $app.innerHTML = `
    <div class="bar">
      <button class="btn ghost" data-go="#/day/${addDays(date, -1)}">‹</button>
      <div class="bar-title">${nice(date)}</div>
      <button class="btn ghost" data-go="#/day/${addDays(date, 1)}">›</button>
    </div>
    <div class="row-actions"><button class="btn small" data-go="#/week/${date}">Week</button></div>
    ${shown.map((s) => sessionBlock(s)).join('')}
    ${!shown.length ? `<p class="muted center-text">${emptyDay(date)}</p>` : ''}
    <div class="row-actions">
      ${!used.has('AM') ? `<button class="btn primary" data-go="#/new/${date}/AM">+ AM session</button>` : ''}
      ${!used.has('PM') ? `<button class="btn primary" data-go="#/new/${date}/PM">+ PM session</button>` : ''}
    </div>`;
  const mi = document.getElementById('milesIn');
  if (mi) mi.focus();
}

// Repeat a past session onto a chosen date.
function repeatSession(key) {
  const [date, slot] = key.split('|');
  const src = store.history.original(date, slot);
  if (!src) return;
  const target = prompt('Repeat on which date? (YYYY-MM-DD)', todayISO());
  if (!target || !/^\d{4}-\d{2}-\d{2}$/.test(target)) return;
  const slotTo = (prompt('AM or PM?', slot) || slot).toUpperCase() === 'PM' ? 'PM' : 'AM';
  if (store.get(sessionKey(target, slotTo)) && !confirm(`Replace the ${slotTo} session on ${nice(target)}?`)) return;
  store.upsert(cloneStructure(src, target, slotTo, undefined, isPlannedType(src.type) ? DEFAULT_LOCATION : ''));
  go(`#/s/${target}/${slotTo}`);
}

// New session: pick slot and type, then copy the last workout of that type.
// Past days of the same workout type: the latest, plus up to 6 older ones
// with a note on what was different from the latest.
function pastDays(date, type) {
  const lastSame = type ? store.history.lastOfType(type, date) : null;
  const others = [];
  if (isPlannedType(type) && lastSame) {
    for (const s of store.history.sessions) {
      if (s.date >= date || normType(s.type) !== normType(type) || !s.exercises.some(hasData) || s === lastSame) continue;
      others.push(s);
      if (others.length >= 6) break;
    }
  }
  return { lastSame, others };
}

// "latest" = the last full version of every exercise; otherwise exactly that day.
function copyFrom(key, type, date) {
  if (key === 'latest') return store.history.copySource(type, date);
  const [d, sl] = key.split('|');
  return store.history.original(d, sl);
}

function pastDaysHtml(date, type) {
  const { lastSame, others } = pastDays(date, type);
  if (!lastSame) return '';
  const exNames = (s) => s.exercises.map((e) => esc(cleanName(e.name).replace(/^[A-Za-z]\d+\.\s*/, ''))).slice(0, 4).join(', ') + (s.exercises.length > 4 ? '…' : '');
  const diffLine = (s) => {
    const diff = sessionDiff(s, lastSame);
    if (!diff.length) return 'Same exercises and machines';
    return diff.slice(0, 4).map(esc).join(' · ') + (diff.length > 4 ? ` · +${diff.length - 4} more` : '');
  };
  const parts = store.history.copySource(type, date).parts;
  const mixed = parts.length > 1;
  const where = isHome(sessionLoc(lastSame)) ? '' : ` @ ${esc(sessionLoc(lastSame))}`;
  const from = mixed
    ? parts.map((p) => `<br><span class="small">${nice(p.date)}: ${p.names.map(esc).join(', ')}</span>`).join('')
    : `<br><span class="small">${exNames(lastSame)}</span>`;
  return `<button class="btn primary big" data-copy="latest">Copy last ${esc(shortType(type))}${mixed ? '' : ` · ${nice(lastSame.date)}`}${where}${from}</button>
    ${mixed ? `<p class="small muted">Each exercise comes from the last time you did it in full.</p>` : ''}
    ${others.length ? `<label class="lbl">Or an older ${esc(shortType(type))} day. Shows what was different from ${niceShort(lastSame.date)}.</label>
      ${others.map((s) => `<button class="btn block older-day" data-copy="${s.date}|${s.slot}"><b>${nice(s.date)}${s.short ? ' · shortened' : ''}</b><span class="small diff">${diffLine(s)}</span></button>`).join('')}` : ''}`;
}

function renderNew(date, slot = 'AM', type = '', locParam = '') {
  date = date || todayISO();
  const chosen = type ? displayType(type) : '';
  const lift = chosen && isPlannedType(chosen);
  const loc = locParam || DEFAULT_LOCATION;
  const link = (t, sl = slot) => `#/new/${date}/${sl}/${encodeURIComponent(t)}`;
  onTypePick = (t) => go(link(t));
  $app.innerHTML = `
    <div class="bar"><button class="btn ghost" data-back="#/week/${date}">‹</button><div class="bar-title">New · ${nice(date)}</div><span></span></div>
    <div class="card">
      <label class="lbl">Session</label>
      <div class="seg">${['AM', 'PM'].map((s) => `<button class="${s === slot ? 'on' : ''}" data-go="${link(chosen, s)}">${s}</button>`).join('')}</div>
      <label class="lbl">Workout type</label>
      ${typePicker(chosen)}
      ${lift ? `<label class="lbl">Location</label>
        <input id="newLoc" list="dl-loc" value="${esc(loc)}">
        <datalist id="dl-loc">${[...store.history.locations(), 'Hotel'].map((l) => `<option value="${esc(l)}">`).join('')}</datalist>` : ''}
    </div>
    ${chosen ? `<div class="card">
      ${pastDaysHtml(date, chosen)}
      <button class="btn block" id="startEmpty">${lift ? 'Start empty' : 'Save'}</button>
    </div>` : ''}`;
  const locNow = () => { const el = document.getElementById('newLoc'); return lift ? ((el && el.value.trim()) || DEFAULT_LOCATION) : ''; };
  const startEmpty = document.getElementById('startEmpty');
  if (startEmpty) startEmpty.onclick = () => {
    if (store.get(sessionKey(date, slot)) && !confirm(`Replace the existing ${slot} session?`)) return;
    store.upsert({ date, slot, type: chosen, location: locNow(), miles: '', notes: '', exercises: [] });
    replaceTo(`#/s/${date}/${slot}`);
  };
  $app.querySelectorAll('[data-copy]').forEach((b) => b.onclick = () => {
    const src = copyFrom(b.dataset.copy, chosen, date);
    if (store.get(sessionKey(date, slot)) && !confirm(`Replace the existing ${slot} session?`)) return;
    store.upsert(cloneStructure(src, date, slot, chosen, locNow()));
    replaceTo(`#/s/${date}/${slot}`);
  });
}

// ---------- session screen (plan + workout mode) ----------

let mode = null;

function renderSession(date, slot, forceMode) {
  const key = sessionKey(date, slot);
  const saved = store.get(key);
  if (!saved) { go(`#/new/${date}/${slot}`); return; }
  if (!draft || sessionKey(draft.date, draft.slot) !== key) {
    draft = JSON.parse(JSON.stringify(saved));
    mode = forceMode === 'log' || forceMode === 'plan' ? forceMode : date > todayISO() ? 'plan' : 'log';
  }
  const lift = isPlannedType(draft.type) || draft.exercises.length;
  $app.innerHTML = `
    <div class="bar sticky">
      <button class="btn ghost" data-back="#/week/${date}">‹</button>
      <div class="bar-title">${nice(date)} · ${esc(slot)} <span class="chip ${typeClass(draft.type)}">${esc(displayType(draft.type) || 'Workout')}</span></div>
      <span></span>
    </div>
    ${lift ? `<div class="seg wide">
      <button class="${mode === 'plan' ? 'on' : ''}" data-mode="plan">Plan</button>
      <button class="${mode === 'log' ? 'on' : ''}" data-mode="log">Workout</button>
    </div>` : ''}
    ${isPlannedType(draft.type) ? `<div class="inline loc-row"><label class="lbl">Location</label>
      <input id="sLoc" list="dl-loc" value="${esc(sessionLoc(draft))}">
      <datalist id="dl-loc">${[...store.history.locations(), 'Hotel'].map((l) => `<option value="${esc(l)}">`).join('')}</datalist></div>
      ${isHome(sessionLoc(draft)) ? '' : '<p class="small muted">Away from your home gym: machines and cables only compare against past sessions here. Barbell, dumbbell and bodyweight compare everywhere.</p>'}` : ''}
    ${isPlannedType(draft.type) && !draft.exercises.length && pastDaysHtml(date, draft.type)
      ? `<div class="card" id="pastDays"><label class="lbl">Start from a past ${esc(shortType(draft.type))} day</label>${pastDaysHtml(date, draft.type)}</div>` : ''}
    <div id="exlist">${draft.exercises.map((e, i) => exerciseCard(e, i)).join('')}</div>
    ${lift ? `<button class="btn block" id="addEx">${isIntervalType(draft.type) ? '+ Add station' : '+ Add exercise'}</button>` : ''}
    <datalist id="dl-st">${[...new Set(store.history.sessions.flatMap((x) => x.exercises.filter(isStation).map((y) => y.name)))].map((n) => `<option value="${esc(n)}">`).join('')}</datalist>
    ${lift && mode === 'plan' && draft.exercises.length ? '<button class="btn primary block" data-mode="log">Done planning · go to workout</button>' : ''}
    <div class="card gm-slot">${garminCard(draft)}</div>
    <div class="card">
      <div class="inline"><label class="lbl">Type</label><input id="sType" value="${esc(displayType(draft.type))}"></div>
      <div class="inline"><label class="lbl">Miles</label><input id="sMiles" inputmode="decimal" value="${esc(draft.miles)}"></div>
      <label class="lbl">Notes</label><textarea id="sNotes" rows="2">${esc(draft.notes)}</textarea>
    </div>
    <div id="finish">${finishHtml()}</div>
    <button class="btn danger block" id="delSession">Delete session</button>
    <datalist id="dl-ex">${store.history.exerciseNames().map((n) => `<option value="${esc(n)}">`).join('')}</datalist>`;
  bindSession();
}

// End of the workout. If it looks cut short, offer to finish it as shortened: sets, PRs
// and overload still count, but "Copy last" restores whatever was cut (see copySource).
function finishHtml() {
  const canShort = isPlannedType(draft.type) && draft.exercises.length > 0;
  const ref = canShort ? store.history.lastOfType(draft.type, draft.date) : null;
  const cut = canShort ? looksShort(draft, ref) : null;
  const names = cut ? cut.cut.slice(0, 3).join(', ') + (cut.cut.length > 3 ? ` and ${cut.cut.length - 3} more` : '') : '';
  const why = cut ? [names && `Not done: ${names}`, ref && cut.sets < cut.refSets && `${cut.sets} sets vs ${cut.refSets} on ${niceShort(ref.date)}`].filter(Boolean).map(esc).join('<br>') : '';
  const note = '<p class="small muted">Shortened still counts for PRs and progressive overload. Next time, Copy last takes each exercise from the last time you did it in full.</p>';
  if (draft.done) {
    return `<div class="done-banner">✓ ${draft.short ? 'Shortened workout completed' : 'Workout completed'} <button class="btn small link" id="undoDone">Mark not complete</button></div>
      ${canShort ? (draft.short
        ? '<button class="btn block" id="toFull">Count as a full workout</button>'
        : `${cut ? `<div class="card short-card"><b>Looks like a shortened workout</b><div class="small">${why}</div>${note}</div>` : ''}<button class="btn block" id="toShort">Mark as shortened</button>`) : ''}
      <button class="btn primary big" id="done">Save and close</button>`;
  }
  return `${cut ? `<div class="card short-card"><b>Finishing here? This looks like a shortened workout</b><div class="small">${why}</div>${note}
      <button class="btn primary big complete-btn" id="completeShort">✓ Complete as shortened</button>
      <button class="btn block" id="complete">✓ Complete as full workout</button></div>`
    : `<button class="btn primary big complete-btn" id="complete">✓ Complete workout</button>${canShort ? '<button class="btn block" id="completeShort">Complete as shortened</button>' : ''}`}
    <button class="btn block" id="done">Save and close</button>`;
}

function curLoc() {
  return isPlannedType(draft.type) ? sessionLoc(draft) : undefined;
}

function prevFor(e) {
  const same = e.name ? store.history.last(e.name, e.variation, draft.date, curLoc()) : null;
  const any = e.name ? store.history.lastAny(e.name, draft.date) : null;
  // Set-by-set arrows only compare against a fair reference: the same setup,
  // or a different variation at this same gym. A machine at another gym is
  // shown in the "last" line for context but never drives the arrows.
  // Only the same lift drives the Last column, arrows, overload and insights.
  // A different variation (OH DB vs overhead cable) is a different lift: it
  // shows as a hint, never as the comparison.
  return { same, any, ref: same };
}

// ---------- superset helpers ----------
const ssLabel = (i) => groupLabels(draft.exercises)[i] || '';
const numBadge = (i) => { const l = ssLabel(i); return `<span class="ex-num ${l ? 'ss' : ''}">${l || i + 1}</span>`; };
function ssClass(i) {
  const g = draft.exercises[i] && draft.exercises[i].group;
  if (!g) return '';
  const prev = draft.exercises[i - 1], next = draft.exercises[i + 1];
  return `ss${!prev || prev.group !== g ? ' ss-first' : ''}${!next || next.group !== g ? ' ss-last' : ''}`;
}
const ssAttr = (i) => (draft.exercises[i] && draft.exercises[i].group ? ` data-ss="${draft.exercises[i].group}"` : '');
function ssButton(i) {
  const e = draft.exercises[i], next = draft.exercises[i + 1];
  if (e.group) return '<button class="btn small" data-act="ssout">Unlink superset</button>';
  return next ? '<button class="btn small" data-act="ssnext">⛓ Superset with next</button>' : '';
}
function linkNext(i) {
  const e = draft.exercises[i], next = draft.exercises[i + 1];
  if (!next) return;
  const g = e.group || next.group || 'Z';
  e.group = g; next.group = g;
  normalizeGroups(draft.exercises);
}

const cardioBox = (e) => `<label class="cardio-box"><input type="checkbox" data-act="cardio" ${isCardio(e) ? 'checked' : ''}> Cardio / intervals <span class="muted small">(minutes and miles, no sets)</span></label>`;

// Cardio card: minutes, miles, notes. No sets, PRs or overload.
function cardioCard(e, i) {
  const last = e.name ? store.history.lastCardio(e.name, draft.date) : null;
  const lastTxt = last ? `Last ${niceShort(last.session.date)}: ${[last.ex.min && `${last.ex.min} min`, last.ex.mi && `${last.ex.mi} mi`].filter(Boolean).join(' · ')}${last.ex.notes ? ` · ${esc(last.ex.notes)}` : ''}` : '';
  const name = mode === 'plan'
    ? exercisePicker(e, i)
    : `<span class="ex-title">${esc(e.name) || 'Cardio'}</span><span class="chip t-run small-chip">Cardio</span>`;
  return `<div class="card ex ${ssClass(i)} cardio" data-i="${i}"${ssAttr(i)}>
    <div class="ex-head">${numBadge(i)}${name}</div>
    ${mode === 'plan' ? cardioBox(e) : ''}
    ${lastTxt ? `<div class="last muted small">${lastTxt}</div>` : ''}
    <div class="cardio-fields">
      <label><span class="lbl">Minutes</span><input data-f="min" inputmode="decimal" value="${esc(e.min || '')}" placeholder="${esc(last && last.ex.min ? last.ex.min : 'min')}"></label>
      <label><span class="lbl">Miles</span><input data-f="mi" inputmode="decimal" value="${esc(e.mi || '')}" placeholder="${esc(last && last.ex.mi ? last.ex.mi : 'optional')}"></label>
    </div>
    <input class="ex-notes" data-f="notes" value="${esc(e.notes)}" placeholder="Notes (level, incline, intervals)">
    ${mode === 'plan' ? `<div class="plan-row">${ssButton(i)}<span class="spacer"></span>
      <button class="btn small" data-act="up" ${i === 0 ? 'disabled' : ''}>↑</button>
      <button class="btn small" data-act="down" ${i === draft.exercises.length - 1 ? 'disabled' : ''}>↓</button>
      <button class="btn small danger" data-act="del">✕</button></div>` : ''}
  </div>`;
}

// Interval station (Hyrox etc.): a line telling you what to do next. Name, weight and
// notes are edited in Plan mode. Results come from Garmin for the whole workout.
function stationCard(e, i) {
  const open = `<div class="card ex ${ssClass(i)} station" data-i="${i}"${ssAttr(i)}>`;
  if (mode !== 'plan' && e.name) {
    const extra = [e.w && `${e.w} lbs`, e.time, e.notes].filter(Boolean).join(' · ');
    return `${open}<div class="ex-head">${numBadge(i)}<span class="ex-title">${esc(e.name)}</span>${extra ? `<span class="muted small">${esc(extra)}</span>` : ''}</div></div>`;
  }
  return `${open}
    <div class="ex-head">${numBadge(i)}<input class="station-name" data-f="name" value="${esc(e.name)}" placeholder="Station (e.g. 500m row)" list="dl-st"></div>
    <div class="cardio-fields">
      <label><span class="lbl">Weight</span><input data-f="w" inputmode="decimal" value="${esc(e.w || '')}" placeholder="optional"></label>
      <label><span class="lbl">Notes</span><input data-f="notes" value="${esc(e.notes)}" placeholder="optional"></label>
    </div>
    <div class="plan-row"><span class="spacer"></span>
      <button class="btn small" data-act="up" ${i === 0 ? 'disabled' : ''}>↑</button>
      <button class="btn small" data-act="down" ${i === draft.exercises.length - 1 ? 'disabled' : ''}>↓</button>
      <button class="btn small danger" data-act="del">✕</button></div>
  </div>`;
}

let swipeOpen = null; // index of the card showing Skip / Delete

function exerciseCard(e, i) {
  if (swipeOpen === i) {
    return `<div class="card ex ${ssClass(i)} swiped" data-i="${i}"${ssAttr(i)}>
      <div class="ex-head">${numBadge(i)}<b class="ex-title">${esc(e.name) || 'Exercise'}</b></div>
      <div class="swipe-actions">
        ${e.skipped ? '<button class="btn" data-act="unskip">Not skipped</button>' : '<button class="btn skip" data-act="skip">Skip this session</button>'}
        <button class="btn" data-act="cardio">${isCardio(e) ? 'Make strength' : 'Make cardio'}</button>
        ${e.group ? '<button class="btn" data-act="ssout">Unlink superset</button>' : draft.exercises[i + 1] ? '<button class="btn" data-act="ssnext">⛓ Superset with next</button>' : ''}
        <button class="btn danger-fill" data-act="delex">Delete</button>
        <button class="btn ghost" data-act="swipeclose">Cancel</button>
      </div>
      <p class="small muted">Skip keeps it in the plan but leaves it out of your history, PRs and overload. Delete removes it from this workout.</p>
    </div>`;
  }
  if (e.skipped) {
    return `<div class="card ex ${ssClass(i)} skipped" data-i="${i}"${ssAttr(i)}>
      <div class="ex-head">${numBadge(i)}<span class="ex-title">${esc(e.name) || 'Exercise'}</span></div>
      <div class="inline skip-row"><span class="muted small">Skipped this session. Not counted in history.</span><button class="btn small link" data-act="unskip">Undo</button></div>
    </div>`;
  }
  // A planned walk / stair stepper with nothing logged becomes cardio.
  if (!e.kind && e.name && isCardioName(e.name) && !hasData(e)) { e.kind = 'cardio'; e.sets = []; saveDraft(); }
  if (isStation(e)) return stationCard(e, i);
  if (isCardio(e)) return cardioCard(e, i);
  const { same, any, ref } = prevFor(e);
  const head = `<div class="ex-head">
      ${numBadge(i)}
      ${mode === 'plan'
        ? exercisePicker(e, i)
        : exercisePicker(e, i)}
    </div>
    ${variationPicker(e, i)}`;

  if (mode === 'plan') {
    const nW = warmups(e).length, nS = working(e).length;
    return `<div class="card ex ${ssClass(i)}" data-i="${i}"${ssAttr(i)}>${head}
      ${cardioBox(e)}
      <div class="last">${lastLine(same, any, e)}</div>
      <div class="plan-row">
        <span class="lbl">Warm-up</span>
        <button class="btn small" data-act="wuminus" ${nW ? '' : 'disabled'}>−</button><b>${nW}</b><button class="btn small" data-act="wuplus">+</button>
        <span class="lbl">Sets</span>
        <button class="btn small" data-act="setminus">−</button><b>${nS}</b><button class="btn small" data-act="setplus">+</button>
      </div>
      <div class="plan-row">
        ${ssButton(i)}<span class="spacer"></span>
        <button class="btn small" data-act="up" ${i === 0 ? 'disabled' : ''}>↑</button>
        <button class="btn small" data-act="down" ${i === draft.exercises.length - 1 ? 'disabled' : ''}>↓</button>
        <button class="btn small danger" data-act="del">✕</button>
      </div>
      <input class="ex-notes" data-f="notes" value="${esc(e.notes)}" placeholder="Notes">
    </div>`;
  }

  const rec = e.name ? store.history.records(e.name, e.variation, curLoc(), draft.date) : null;
  const rowHtml = (s, j) => {
    const p = prevSet(e, j, ref);
    const label = s.wu ? `W${kindIndex(e, j) + 1}` : `${kindIndex(e, j) + 1}`;
    const cmp = s.wu ? null : compareSets(s, p);
    const pr = !!prOf(s, recFor(e, j, rec));
    const u = unitOf(s);
    const pw = p ? (unitOf(p) === 'bw' ? (p.w && !/^bw$/i.test(p.w) ? p.w : '') : p.w) : '';
    return `<div class="set-row ${s.wu ? 'wu' : ''} ${cmp === 'up' ? 'up' : ''}" data-j="${j}">
      <span class="set-n">${label}</span>
      <button class="prev" data-act="fill" ${p ? '' : 'disabled'}>${esc(fmtSet(p && { ...p, drop: undefined })) || '–'}</button>
      <span class="cell ${u === 'bw' ? 'plus' : ''}"><input class="w" data-s="w" inputmode="decimal" value="${esc(u === 'bw' && /^bw$/i.test(s.w) ? '' : s.w)}" placeholder="${esc(u === 'bw' ? (pw ? '+' + pw : 'BW') : pw || u)}"><button class="x" data-clear="w" tabindex="-1" aria-label="Clear">×</button></span>
      <select class="unit" data-s="u">${['lb', 'kg', 'bw'].map((x) => `<option value="${x}" ${u === x ? 'selected' : ''}>${x === 'lb' ? 'lbs' : x === 'kg' ? 'kg' : 'BW'}</option>`).join('')}</select>
      <span class="cell"><input class="r" data-s="r" inputmode="decimal" value="${esc(s.r)}" placeholder="${esc(p ? p.r : 'reps')}"><button class="x" data-clear="r" tabindex="-1" aria-label="Clear">×</button></span>
      <span class="ind ${cmp || ''}">${indText(cmp, pr)}</span>
    </div>${s.wu ? '' : dropRows(s, j, p)}`;
  };
  const warmRows = e.sets.map((s, j) => (s.wu ? rowHtml(s, j) : '')).join('');
  const workRows = e.sets.map((s, j) => (s.wu ? '' : rowHtml(s, j))).join('');

  return `<div class="card ex ${ssClass(i)}" data-i="${i}"${ssAttr(i)}>${head}
    <div class="last">${lastBrief(same, any, ref, e)}</div>
    <div class="section-lbl">Warm-up <button class="btn small link" data-act="wuplus">+ Warm-up</button>${warmups(e).length ? '<button class="btn small link" data-act="wuminus">− Warm-up</button>' : ''}</div>
    ${warmRows ? `<div class="set-head"><span></span><span>Last</span><span>Weight</span><span>Unit</span><span>Reps</span><span></span></div>${warmRows}` : ''}
    <div class="section-lbl">Working sets</div>
    <div class="set-head"><span>Set</span><span>Last${ref && ref !== same ? ' (other)' : ''}</span><span>Weight</span><span>Unit</span><span>Reps</span><span></span></div>
    ${workRows}
    <div class="row-actions tight">
      <button class="btn small" data-act="setplus">+ Set</button>
      ${working(e).length > 1 ? '<button class="btn small" data-act="setminus">− Set</button>' : ''}
      ${ref ? '<button class="btn small" data-act="fillall">Copy last</button>' : ''}
      ${working(e).length ? '<button class="btn small" data-act="dropadd">+ Drop set</button>' : ''}
    </div>
    <div class="summary">${prNotes(e)}</div>
    <div class="po-slot">${overloadBar(e, ref)}</div>
    <div class="ins-slot">${insightsHtml(e, ref)}</div>
    ${e.notes ? `<div class="small muted">${esc(e.notes)}</div>` : ''}
  </div>`;
}

// Drop / rest-pause rows under a working set. Shown when you added one, or when
// that set had one last time (its numbers become the placeholders).
function dropCount(s, p) {
  return s.drop ? s.drop.length : realDrops(p).length;
}
function dropRows(s, j, p) {
  const prev = realDrops(p);
  let out = '';
  for (let d = 0; d < dropCount(s, p); d++) {
    const v = (s.drop && s.drop[d]) || { w: '', r: '' };
    const q = prev[d];
    const qw = q ? String(q.w || p.w || '') : '';
    out += `<div class="set-row drop-row" data-j="${j}" data-d="${d}">
      <span class="set-n" title="Drop set">↓</span>
      <button class="prev" data-act="filldrop" ${q ? '' : 'disabled'}>${q ? esc(`${qw} × ${q.r}`) : '–'}</button>
      <span class="cell"><input class="w" data-drop="w" inputmode="decimal" value="${esc(v.w)}" placeholder="${esc(qw || 'drop')}"><button class="x" data-clear="w" tabindex="-1" aria-label="Clear">×</button></span>
      <span class="drop-lbl">drop</span>
      <span class="cell"><input class="r" data-drop="r" inputmode="decimal" value="${esc(v.r)}" placeholder="${esc(q ? q.r : 'reps')}"><button class="x" data-clear="r" tabindex="-1" aria-label="Clear">×</button></span>
      <button class="ind drop-del" data-act="dropdel" aria-label="Remove drop">✕</button>
    </div>`;
  }
  return out;
}
// Make s.drop real (copying how many rows are showing) before editing it.
function ownDrops(s, p) {
  if (!s.drop) s.drop = realDrops(p).map(() => ({ w: '', r: '' }));
  return s.drop;
}

// Position of set j among sets of the same kind (warm-up or working).
function kindIndex(e, j) {
  const wu = !!e.sets[j].wu;
  let k = 0;
  for (let x = 0; x < j; x++) if (!!e.sets[x].wu === wu) k++;
  return k;
}

// The matching set from last time: warm-up 2 vs warm-up 2, set 3 vs set 3.
function prevSet(e, j, ref) {
  if (!ref) return null;
  const list = e.sets[j].wu ? warmups(ref.ex) : working(ref.ex);
  return list[kindIndex(e, j)] || null;
}

// Beats the best working set ever logged on this setup (before today).

function indText(cmp, pr) {
  if (pr) return '<span class="pr">PR</span>';
  return cmp === 'up' ? '▲' : cmp === 'down' ? '▼' : cmp === 'same' ? '=' : '';
}

const atTag = (session) => {
  const l = sessionLoc(session);
  return curLoc() !== undefined && locKey(l) !== locKey(curLoc()) ? ` @ ${esc(l)}` : '';
};

// Workout mode: the Last column already shows the sets, so this is just one
// short line saying where those numbers came from (and the best on record).
function lastBrief(same, any, ref, e) {
  if (!e.name) return '';
  const loc = curLoc();
  if (same) {
    const best = store.history.best(e.name, e.variation, loc, draft.date);
    const alias = exKey(same.ex.name) !== exKey(e.name) || varKey(same.ex.variation) !== varKey(e.variation)
      ? ` as ${esc(cleanName(same.ex.name))}${same.ex.variation ? ' / ' + esc(same.ex.variation) : ''}` : '';
    return `<div class="muted small">Last ${niceShort(same.session.date)}${alias}${best ? ` · Best ${esc(fmtTop(best.top))} (${niceShort(best.date)})` : ''}${same.cut ? ` · cut short ${niceShort(same.cut.session.date)}` : ''}</div>`;
  }
  if (ref) return `<div class="muted small">Last column is from <b>${esc(ref.ex.variation || 'no variation')}</b>${atTag(ref.session)}, ${niceShort(ref.session.date)}</div>`;
  return lastLine(same, any, e);
}

function lastLine(same, any, e) {
  if (!e.name) return '';
  const bits = [];
  const loc = curLoc();
  if (same) bits.push(`<div><span class="tag">Last · this variation${atTag(same.session)}</span> ${niceShort(same.session.date)}: ${esc(setsLine(same.ex))}</div>`);
  else if (e.variation) bits.push(`<div class="muted">No history on <b>${esc(e.variation)}</b>${loc !== undefined && !isPortable(e.variation) ? ` at ${esc(loc)}` : ''} yet.</div>`);
  if (any && (!same || any.session.date !== same.session.date || varKey(any.ex.variation) !== varKey(same.ex.variation))) {
    bits.push(`<div><span class="tag alt">Last · ${esc(any.ex.variation || 'no variation')}${atTag(any.session)}</span> ${niceShort(any.session.date)}: ${esc(setsLine(any.ex))}</div>`);
  }
  const best = store.history.best(e.name, e.variation, loc, draft.date);
  if (best && same) bits.push(`<div class="muted small">Best on this variation: ${esc(fmtTop(best.top))} (${niceShort(best.date)})</div>`);
  if (!same && !any) bits.push('<div class="muted">First time logging this one.</div>');
  return bits.join('');
}

// Variation / equipment dropdown: your 5 most recent first (filtered to what
// fits this gym), then "+ Add equipment", then the rest behind "Show more".
let varOpen = null;     // index of the exercise whose dropdown is open
let varExpanded = false;
let nameOpen = null;    // index of the exercise whose name dropdown is open
let nameExpanded = false;

// Exercise names newest first, ones done on this workout type ahead of the rest.
function exerciseOptions(type) {
  const t = normType(type), sameType = [], other = [], seen = new Set();
  for (const s of store.history.sessions) {
    if (s.date >= draft.date && s !== draft) continue;
    for (const x of s.exercises) {
      const k = exKey(x.name);
      if (!k || seen.has(k)) continue;
      seen.add(k);
      const v = { name: cleanName(x.name).replace(/^[A-Za-z]\d+\.\s*/, ''), date: s.date, variation: x.variation };
      (normType(s.type) === t ? sameType : other).push(v);
    }
  }
  return { sameType, other };
}

// Every exercise name in history: how often it was used, its variations
// and when it was last done. Feeds the search box in the name dropdown.
let exIndexCache = null;
function exerciseIndex() {
  if (exIndexCache && exIndexCache.h === store.history) return exIndexCache.list;
  const m = new Map();
  for (const s of store.history.sessions) {
    for (const x of s.exercises) {
      const k = exKey(x.name);
      if (!k) continue;
      let it = m.get(k);
      if (!it) m.set(k, it = { name: cleanName(x.name).replace(/^[A-Za-z]\d+\.\s*/, ''), key: k, count: 0, vars: new Map(), last: s.date, lastVar: x.variation || '', cardio: isCardio(x) });
      it.count++;
      const vk = varKey(x.variation);
      if (vk) it.vars.set(vk, (it.vars.get(vk) || 0) + 1);
    }
  }
  const list = [...m.values()];
  exIndexCache = { h: store.history, list };
  return list;
}
const normQ = (t) => (t || '').toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();
function searchExercises(q) {
  const words = normQ(q).split(' ').filter(Boolean).map((w) => (w.length > 3 && w.endsWith('s') ? w.slice(0, -1) : w));
  if (!words.length) return [];
  return exerciseIndex().filter((it) => { const n = normQ(it.name); return words.every((w) => n.includes(w)); })
    .sort((a, b) => b.count - a.count || b.last.localeCompare(a.last));
}
const usageTxt = (it) => `${it.count}× · ${it.vars.size} variation${it.vars.size === 1 ? '' : 's'} · last ${niceShort(it.last)}`;

function nameResults(q, i) {
  const e = draft.exercises[i];
  const hits = searchExercises(q).slice(0, 12);
  const exact = hits.some((it) => it.key === exKey(q));
  const opt = (it) => `<button class="var-opt ${it.key === exKey(e.name) ? 'sel' : ''}" data-act="pickname" data-n="${esc(it.name)}" data-v="${esc(it.lastVar)}">
      <b>${esc(it.name)}</b><span class="muted small">${usageTxt(it)}</span></button>`;
  return `${hits.length ? hits.map(opt).join('') : `<div class="muted small">Nothing in your history matches “${esc(q)}”.</div>`}
    ${q.trim() && !exact ? `<button class="btn small block" data-act="nameadd">+ Add “${esc(q.trim())}” as a new exercise${hits.length ? ' (check the list above first)' : ''}</button>` : ''}`;
}

function exercisePicker(e, i) {
  const open = nameOpen === i;
  const btn = `<button class="var-btn ex-name-btn" data-act="nameopen">${esc(e.name) || '<span class="muted">Choose exercise</span>'}<span class="caret">${open ? '▴' : '▾'}</span></button>`;
  if (!open) return btn;
  const inSession = new Set(draft.exercises.filter((_, j) => j !== i).map((x) => exKey(x.name)));
  const { sameType, other } = exerciseOptions(draft.type);
  const keep = (v) => !inSession.has(exKey(v.name));
  let top = sameType.filter(keep);
  let rest = other.filter(keep);
  const allUsed = !top.length && sameType.length > 0;
  if (!top.length) { top = rest; rest = []; } // nothing new for this type: offer the rest
  const shown = nameExpanded ? top : top.slice(0, 8);
  const idx = new Map(exerciseIndex().map((it) => [it.key, it]));
  const opt = (v) => { const it = idx.get(exKey(v.name)); return `<button class="var-opt ${exKey(v.name) === exKey(e.name) ? 'sel' : ''}" data-act="pickname" data-n="${esc(v.name)}" data-v="${esc(v.variation || '')}">
      <b>${esc(v.name)}</b><span class="muted small">${it ? usageTxt(it) : niceShort(v.date)}</span></button>`; };
  return `${btn}
    <div class="var-panel name-panel">
      <input class="name-new name-search" type="search" placeholder="Search your exercises, or type a new one" autocomplete="off">
      <div class="name-results" hidden></div>
      <div class="name-recent">
      ${allUsed ? '<div class="muted small">Every past exercise for this type is already in this workout. From other workouts:</div>' : ''}
      ${shown.map(opt).join('') || '<div class="muted small">No past exercises yet. Add one below.</div>'}
      ${nameExpanded && rest.length ? `<div class="section-lbl">Other workouts</div>${rest.map(opt).join('')}` : ''}
      ${top.length > 8 || rest.length ? `<button class="btn small link" data-act="namemore">${nameExpanded ? 'Show fewer' : 'Show all exercises'}</button>` : ''}
      </div>
    </div>`;
}

function variationPicker(e, i) {
  const loc = curLoc();
  const open = varOpen === i;
  const current = `<button class="var-btn" data-act="varopen">${esc(e.variation) || '<span class="muted">Choose equipment</span>'}<span class="caret">${open ? '▴' : '▾'}</span></button>`;
  if (!open) return `<div class="ex-var">${current}</div>`;
  const vars = e.name ? store.history.variations(e.name, draft.date)
    .filter((v) => loc === undefined || v.portable || locKey(v.location) === locKey(loc)) : [];
  // one entry per variation name, newest first
  const seen = new Set();
  const list = vars.filter((v) => { const k = varKey(v.variation); if (seen.has(k)) return false; seen.add(k); return true; });
  const extra = loc !== undefined && !isHome(loc) ? COMMON_EQUIPMENT.filter((c) => !seen.has(varKey(c))) : [];
  const shown = varExpanded ? list : list.slice(0, 5);
  const opt = (v) => `<button class="var-opt ${varKey(v.variation) === varKey(e.variation) ? 'sel' : ''}" data-act="swap" data-v="${esc(v.variation)}">
      <b>${esc(v.variation || 'No variation')}</b><span class="muted small">${niceShort(v.date)}${v.top ? ' · top ' + esc(fmtTop(v.top)) : ''}</span></button>`;
  return `<div class="ex-var">${current}
    <div class="var-panel">
      ${shown.map(opt).join('') || '<div class="muted small">No history for this exercise yet.</div>'}
      ${extra.length ? `<div class="chips small-chips">${extra.map((c) => `<button class="chip t-other" data-act="swap" data-v="${esc(c)}">${esc(c)}</button>`).join('')}</div>` : ''}
      <div class="inline add-var"><input class="var-new" placeholder="+ Add equipment (e.g. Smith machine)"><button class="btn small primary" data-act="varadd">Add</button></div>
      ${list.length > 5 ? `<button class="btn small link" data-act="varmore">${varExpanded ? 'Show fewer' : `Show ${list.length - 5} more`}</button>` : ''}
    </div></div>`;
}

// Bottom of each exercise card: turns green once progressive overload is
// reached vs last time (working sets only, see overloadStatus in core.js).
function overloadBar(e, ref) {
  if (!e.name) return '';
  if (!ref) return `<div class="po pending">New setup: no history on ${esc(e.variation || e.name)} yet. Today sets the baseline.</div>`;
  const st = overloadStatus(e, ref.ex);
  if (st.state === 'none') return '';
  const n = st.last.length;
  const goal = `Goal: beat one set (more weight or 1 more rep) or do ${n + 1} sets`;
  const body = {
    reached: `✓ Progressive overload: ${esc(st.reasons.join(' · '))}`,
    ontrack: `On track: ${esc(st.reasons.join(' · '))}. ${st.left} more set${st.left > 1 ? 's' : ''} to match last time`,
    pending: `Progressive overload · ${goal}`,
    missed: st.volumeDrop ? `Not yet: ${esc(st.reasons.join(' · '))}, but total volume is down ${st.volumeDrop}%` : `Not yet · ${goal}`,
  }[st.state];
  return `<div class="po ${st.state}">${body}</div>`;
}

// One line per PR set, saying what record it beat.
// Records to beat for set j: all history plus today's earlier sets of this
// exercise, so one new record doesn't light up every set after it.
function recFor(e, j, rec) {
  const today = e.sets.slice(0, j).filter((x) => !x.wu).flatMap((x) => pairs(x))
    .filter((p) => !isNaN(p.r) && p.r > 0 && !isNaN(p.w)).map((p) => ({ w: p.w || 0, r: p.r, u: p.u, raw: p.raw, bw: p.bw, date: draft.date }));
  if (!rec) return null; // no history at all: nothing to beat yet
  return today.length ? rec.concat(today) : rec;
}

function prNotes(e) {
  if (!e.name) return '';
  const rec = store.history.records(e.name, e.variation, curLoc(), draft.date);
  if (!rec) return '';
  const lines = [];
  working(e).forEach((s, k) => {
    const pr = prOf(s, recFor(e, e.sets.indexOf(s), rec));
    if (!pr) return;
    const was = `${fmtTop(pr.prev)}, ${niceShort(pr.prev.date)}`;
    lines.push(pr.kind === 'weight'
      ? `<div class="pr-note"><span class="pr">PR</span> Set ${k + 1}: heaviest ever (was ${esc(was)})</div>`
      : `<div class="pr-note"><span class="pr">PR</span> Set ${k + 1}: most reps at this weight (was ${esc(was)})</div>`);
  });
  return lines.join('');
}

// ---------- insights dropdown (every exercise, even before any sets) ----------
const insOpen = new Set(JSON.parse(localStorage.getItem('cc.insOpen') || '[]'));
const insKey = (e) => movementKey(e.name, e.variation);
function toggleInsights(e) {
  const k = insKey(e);
  insOpen.has(k) ? insOpen.delete(k) : insOpen.add(k);
  localStorage.setItem('cc.insOpen', JSON.stringify([...insOpen]));
}

const signed = (n, digits = 0) => (n > 0 ? '+' : n < 0 ? '−' : '±') + fmtNum(Math.abs(+n.toFixed(digits)));
const pctTxt = (p) => (p === null || !isFinite(p) ? '' : `${signed(p)}%`);
const pctCls = (p) => (p === null || !isFinite(p) ? '' : p > 0.5 ? 'up' : p < -0.5 ? 'down' : 'same');

function insightsHtml(e, ref) {
  if (!e.name) return '';
  const open = insOpen.has(insKey(e));
  const st = insightStats(e, ref ? ref.ex : null);
  const rec = store.history.records(e.name, e.variation, curLoc(), draft.date);
  // header: overall at a glance
  let head;
  if (!ref) head = '<span class="muted">No previous session to compare</span>';
  else if (st.basis === 'added') head = `<b class="ind ${pctCls(st.weight.delta)}">${signed(st.weight.delta, 1)} lbs</b> added weight <span class="muted small">reps ${st.reps.delta ? pctTxt(st.reps.pct) : 'matched'}${st.logged < st.lastSets ? `, first ${st.logged} of ${st.lastSets} sets` : ''}</span>`;
  else if (st.overall === null) head = `<span class="muted">Overall vs last time: log a set to see it</span>`;
  else head = `Overall <b class="ind ${pctCls(st.overall)}">${pctTxt(st.overall)}</b> <span class="muted small">${st.basis === 'reps' ? 'reps' : 'weight × reps'}${st.logged < st.lastSets ? `, first ${st.logged} of ${st.lastSets} sets` : ''}</span>`;
  const btn = `<button class="ins-head" data-act="insights">${head}<span class="caret">${open ? '▴' : '▾'}</span></button>`;
  if (!open) return `<div class="ins">${btn}</div>`;

  const rows = [];
  if (ref && st.logged) {
    const row = (label, cur, last, delta, p, unit = '') => `<div class="ins-row"><span>${label}</span><span>${cur}${unit} <span class="muted">vs ${last}${unit}</span></span><b class="ind ${pctCls(p)}">${signed(delta, 1)}${unit}${pctTxt(p) ? ` (${pctTxt(p)})` : ''}</b></div>`;
    if (st.bodyweight) { if (st.weight.cur || st.weight.last) rows.push(row('Added weight', `+${fmtNum(+st.weight.cur.toFixed(1))}`, `+${fmtNum(+st.weight.last.toFixed(1))}`, st.weight.delta, null, ' lbs')); }
    else if (st.basis !== 'reps') rows.push(row('Avg weight', fmtNum(+st.weight.cur.toFixed(1)), fmtNum(+st.weight.last.toFixed(1)), st.weight.delta, st.weight.pct, ' lbs'));
    rows.push(row('Total reps', fmtNum(st.reps.cur), fmtNum(st.reps.last), st.reps.delta, st.reps.pct));
    if (st.basis === 'volume') rows.push(row('Volume', fmtNum(Math.round(st.volume.cur)), fmtNum(Math.round(st.volume.last)), Math.round(st.volume.delta), st.volume.pct, ' lbs'));
    rows.push(`<div class="ins-row"><span>Sets</span><span>${st.logged} <span class="muted">vs ${st.lastSets}</span></span><b class="ind ${st.logged > st.lastSets ? 'up' : ''}">${st.logged > st.lastSets ? '+' + (st.logged - st.lastSets) : st.logged < st.lastSets ? `${st.lastSets - st.logged} to go` : 'matched'}</b></div>`);
    const a = topSet(e), b = topSet(ref.ex);
    if (a && b) rows.push(`<div class="ins-row"><span>Top set</span><span>${esc(fmtTop(b))} → <b>${esc(fmtTop(a))}</b></span><span></span></div>`);
  } else if (ref) {
    const b = topSet(ref.ex);
    rows.push(`<div class="ins-row"><span>Last time</span><span>${working(ref.ex).filter(hasDataSet).length} sets · top ${esc(fmtTop(b))}</span><span class="muted small">${niceShort(ref.session.date)}</span></div>`);
  }
  // all-time records for this lift
  if (rec) {
    const heaviest = rec.reduce((m, x) => (x.w > m.w || (x.w === m.w && x.r > m.r) ? x : m), rec[0]);
    const mostReps = rec.reduce((m, x) => (x.r > m.r || (x.r === m.r && x.w > m.w) ? x : m), rec[0]);
    const at = (topSet(e) || (ref && topSet(ref.ex)) || heaviest);
    const atW = at.w || 0;
    const bestAt = rec.filter((x) => x.w >= atW - 0.01).reduce((m, x) => (!m || x.r > m.r ? x : m), null);
    rows.push('<div class="ins-sub">All-time PRs</div>');
    rows.push(`<div class="ins-row"><span>Heaviest</span><span>${esc(fmtTop(heaviest))}</span><span class="muted small">${niceShort(heaviest.date)}</span></div>`);
    const atLbl = esc(fmtTop({ ...at, r: NaN }) || 'BW');
    if (bestAt) rows.push(`<div class="ins-row"><span>Most reps at ${atLbl}${heaviest.w > atW + 0.01 ? '+' : ''}</span><span>${esc(fmtTop(bestAt))}</span><span class="muted small">${niceShort(bestAt.date)}</span></div>`);
    else rows.push(`<div class="ins-row"><span>Most reps at ${atLbl}</span><span>New weight, no record yet</span><span></span></div>`);
    if (mostReps !== bestAt && mostReps !== heaviest) rows.push(`<div class="ins-row"><span>Most reps</span><span>${esc(fmtTop(mostReps))}</span><span class="muted small">${niceShort(mostReps.date)}</span></div>`);
    rows.push(`<div class="muted small">${rec.length} working sets on record across all names for this lift${curLoc() !== undefined && !isPortable(e.variation) ? ` at ${esc(curLoc())}` : ''}.</div>`);
  } else rows.push('<div class="muted small">No records yet. Today sets the first ones.</div>');
  rows.push(`<a class="btn small link hist-link" href="#/ex/${encodeURIComponent(e.name)}/${encodeURIComponent(e.variation)}">Full history for ${esc(e.name)} ›</a>`);
  return `<div class="ins open">${btn}<div class="ins-body">${rows.join('')}</div></div>`;
}
const hasDataSet = (s) => String(s.w || '').trim() || String(s.r || '').trim();

function summaryLine(e, ref) {
  if (!hasData(e) || !ref) return '';
  const a = topSet(e), b = topSet(ref.ex);
  if (!a || !b) return '';
  const va = volume(e), vb = volume(ref.ex);
  let verdict = 'same';
  if ((a.w || 0) > (b.w || 0) || ((a.w || 0) === (b.w || 0) && (a.r || 0) > (b.r || 0))) verdict = 'up';
  else if ((a.w || 0) < (b.w || 0) || (a.r || 0) < (b.r || 0)) verdict = 'down';
  const pct = vb ? Math.round(((va - vb) / vb) * 100) : null;
  // Only compare volume once you've logged as many sets as last time.
  const logged = working(e).filter((s) => (String(s.w).trim() || unitOf(s) === 'bw') && String(s.r).trim()).length;
  return `<span class="ind ${verdict}">${verdict === 'up' ? '▲ Heavier' : verdict === 'down' ? '▼ Lighter' : '= Matched'}</span>
    top ${esc(fmtTop(b))} → <b>${esc(fmtTop(a))}</b>
    ${pct !== null && isFinite(pct) && logged >= working(ref.ex).filter((s) => s.w || s.r).length ? ` · volume ${pct >= 0 ? '+' : ''}${pct}%` : ''}`;
}

let saveT = null;
function saveDraft(immediate) {
  clearTimeout(saveT);
  const fn = () => store.upsert(JSON.parse(JSON.stringify(draft)));
  if (immediate) fn(); else saveT = setTimeout(fn, 400);
  const fin = document.getElementById('finish');
  if (fin) { const html = finishHtml(); if (fin._html !== html) { fin.innerHTML = html; fin._html = html; } }
}

function rerenderCard(i) {
  const el = $app.querySelector(`.ex[data-i="${i}"]`);
  if (!el) return;
  const tmp = document.createElement('div');
  tmp.innerHTML = exerciseCard(draft.exercises[i], i);
  el.replaceWith(tmp.firstElementChild);
}

// ---------- press-and-hold to reorder exercises ----------
// Hold an exercise's header for ~0.4s, then drag. While dragging, every card
// shrinks to its header so the whole list fits; release to drop.
const HOLD_MS = 400, MOVE_CANCEL = 10;
let swallowClick = false;

function bindReorder(exlist) {
  let timer = null, startX = 0, startY = 0, drag = null, lastY = 0, raf = 0;

  const cancelHold = () => { clearTimeout(timer); timer = null; };
  const cards = () => [...exlist.querySelectorAll('.ex')];

  const begin = (card) => {
    timer = null;
    if (draft.exercises.length < 2) return;
    exlist.classList.add('reordering');
    card.classList.add('lifted');
    // keep the lifted card under the finger after everything shrinks
    const after = card.getBoundingClientRect();
    $app.scrollBy(0, after.top + after.height / 2 - lastY);
    drag = { card };
    autoScroll();
  };

  const moveTo = (y) => {
    lastY = y;
    if (!drag) return;
    for (const c of cards()) {
      if (c === drag.card) continue;
      const r = c.getBoundingClientRect();
      if (y > r.top && y < r.bottom) {
        const rel = (y - r.top) / r.height;
        if (rel > 0.25 && rel < 0.75) { hoverNest(c); break; }
        hoverNest(null);
        exlist.insertBefore(drag.card, rel <= 0.25 ? c : c.nextSibling);
        cards().forEach((x, k) => { const n = x.querySelector('.ex-num'); if (n) n.textContent = k + 1; });
        break;
      }
    }
  };

  // Hold the dragged card over the middle of another one to superset them.
  const NEST_MS = 600;
  let nestTimer = null, nestOver = null;
  const hoverNest = (c) => {
    if (c === nestOver) return;
    clearTimeout(nestTimer);
    if (nestOver) nestOver.classList.remove('nest-pending');
    if (drag && drag.nest && drag.nest !== c) { drag.nest.classList.remove('nest-target'); drag.nest = null; }
    nestOver = c;
    if (!c) return;
    c.classList.add('nest-pending');
    nestTimer = setTimeout(() => { if (drag && nestOver === c) { drag.nest = c; c.classList.remove('nest-pending'); c.classList.add('nest-target'); } }, NEST_MS);
  };

  const autoScroll = () => {
    if (!drag) return;
    const box = $app.getBoundingClientRect(), edge = box.top + 40, bottom = box.bottom - 50;
    if (lastY < edge) $app.scrollBy(0, -8);
    else if (lastY > bottom) $app.scrollBy(0, 8);
    moveTo(lastY);
    raf = requestAnimationFrame(autoScroll);
  };

  const finish = () => {
    cancelHold();
    if (!drag) return;
    cancelAnimationFrame(raf);
    clearTimeout(nestTimer);
    const nest = drag.nest;
    if (nest) exlist.insertBefore(drag.card, nest.nextSibling);
    const from = +drag.card.dataset.i, onto = nest ? +nest.dataset.i : null;
    const order = cards().map((c) => +c.dataset.i);
    let moved = order.some((v, k) => v !== k);
    nestOver = null;
    drag = null;
    if (onto !== null) {
      const a = draft.exercises[onto], b = draft.exercises[from];
      const g = a.group || 'Z';
      a.group = g; b.group = g;
      moved = true;
    }
    swallowClick = true; setTimeout(() => { swallowClick = false; }, 350);
    if (moved) {
      draft.exercises = normalizeGroups(order.map((k) => draft.exercises[k]));
      varOpen = null; nameOpen = null;
      saveDraft(true);
    }
    const y = $app.scrollTop;
    renderSession(draft.date, draft.slot);
    $app.scrollTo(0, y);
  };

  // swipe left on a header: Skip / Delete
  let swipe = null;
  const SWIPE_OPEN = 60;
  const swipeMove = (x, y) => {
    if (!swipe || drag) return false;
    const dx = x - startX, dy = y - startY;
    if (!swipe.on) {
      if (Math.abs(dx) > 12 && Math.abs(dx) > Math.abs(dy) * 1.5) swipe.on = true;
      else return false;
    }
    swipe.dx = Math.min(0, dx);
    swipe.card.style.transform = `translateX(${Math.max(swipe.dx, -140)}px)`;
    return true;
  };
  const swipeEnd = () => {
    if (!swipe) return;
    const { card, dx, on } = swipe;
    swipe = null;
    card.style.transform = '';
    if (!on) return;
    swallowClick = true; setTimeout(() => { swallowClick = false; }, 350);
    if (dx < -SWIPE_OPEN) {
      const prev = swipeOpen;
      swipeOpen = +card.dataset.i;
      if (prev !== null && prev !== swipeOpen) rerenderCard(prev);
      rerenderCard(swipeOpen);
    }
  };

  const start = (target, x, y) => {
    const head = target.closest('.ex-head');
    if (!head || target.closest('input, select, textarea, .var-panel')) return;
    startX = x; startY = y; lastY = y;
    const card = head.closest('.ex');
    swipe = card.classList.contains('swiped') ? null : { card, dx: 0, on: false };
    timer = setTimeout(() => { if (!swipe || !swipe.on) { swipe = null; begin(card); } }, HOLD_MS);
  };

  exlist.addEventListener('touchstart', (ev) => {
    if (ev.touches.length !== 1) return cancelHold();
    start(ev.target, ev.touches[0].clientX, ev.touches[0].clientY);
  }, { passive: true });
  exlist.addEventListener('touchmove', (ev) => {
    const t = ev.touches[0];
    if (drag) { ev.preventDefault(); moveTo(t.clientY); return; }
    if (swipeMove(t.clientX, t.clientY)) { cancelHold(); ev.preventDefault(); return; }
    if (timer && (Math.abs(t.clientX - startX) > MOVE_CANCEL || Math.abs(t.clientY - startY) > MOVE_CANCEL)) cancelHold();
  }, { passive: false });
  exlist.addEventListener('touchend', () => { swipeEnd(); finish(); });
  exlist.addEventListener('touchcancel', () => { swipeEnd(); finish(); });
  exlist.addEventListener('contextmenu', (ev) => { if (ev.target.closest('.ex-head')) ev.preventDefault(); });

  // mouse, for testing on a computer
  exlist.addEventListener('mousedown', (ev) => { if (ev.button === 0) start(ev.target, ev.clientX, ev.clientY); });
  window.addEventListener('mousemove', (ev) => {
    if (drag) { moveTo(ev.clientY); return; }
    if (swipeMove(ev.clientX, ev.clientY)) { cancelHold(); return; }
    if (timer && (Math.abs(ev.clientX - startX) > MOVE_CANCEL || Math.abs(ev.clientY - startY) > MOVE_CANCEL)) cancelHold();
  });
  window.addEventListener('mouseup', () => { swipeEnd(); finish(); });
  // a hold that turned into a drag shouldn't also open the link or dropdown
  exlist.addEventListener('click', (ev) => { if (swallowClick) { ev.preventDefault(); ev.stopPropagation(); } }, true);
}

function bindSession() {
  $app.querySelectorAll('[data-mode]').forEach((b) => b.onclick = () => { mode = b.dataset.mode; renderSession(draft.date, draft.slot); });
  $app.querySelectorAll('#pastDays [data-copy]').forEach((b) => b.onclick = () => {
    const src = copyFrom(b.dataset.copy, draft.type, draft.date);
    if (!src) return;
    draft.exercises = cloneStructure(src, draft.date, draft.slot, draft.type, sessionLoc(draft)).exercises;
    saveDraft(true);
    renderSession(draft.date, draft.slot);
  });

  const exlist = document.getElementById('exlist');
  bindReorder(exlist);
  exlist.addEventListener('input', (ev) => {
    const card = ev.target.closest('.ex');
    if (!card) return;
    const i = +card.dataset.i;
    const e = draft.exercises[i];
    if (ev.target.classList.contains('name-search')) {
      const panel = ev.target.closest('.name-panel'), q = ev.target.value;
      panel.querySelector('.name-results').hidden = !q.trim();
      panel.querySelector('.name-recent').hidden = !!q.trim();
      panel.querySelector('.name-results').innerHTML = q.trim() ? nameResults(q, i) : '';
      return;
    }
    if (ev.target.dataset.drop) {
      const row = ev.target.closest('.drop-row');
      const j = +row.dataset.j, d = +row.dataset.d;
      const drops = ownDrops(e.sets[j], prevSet(e, j, prevFor(e).ref));
      while (drops.length <= d) drops.push({ w: '', r: '' });
      drops[d][ev.target.dataset.drop] = ev.target.value;
      const { ref } = prevFor(e);
      const ins = card.querySelector('.ins-slot'); if (ins) ins.innerHTML = insightsHtml(e, ref);
    } else if (ev.target.dataset.f) {
      e[ev.target.dataset.f] = ev.target.value;
    } else if (ev.target.dataset.s) {
      const row = ev.target.closest('.set-row');
      const j = +row.dataset.j;
      // BW boxes already show a plus, so a typed one isn't doubled
      if (ev.target.dataset.s === 'w' && unitOf(e.sets[j]) === 'bw' && /^\+/.test(ev.target.value)) ev.target.value = ev.target.value.replace(/^\++/, '');
      e.sets[j][ev.target.dataset.s] = ev.target.value;
      // update just this row's indicator and the summary, keep focus
      const { ref } = prevFor(e);
      const s = e.sets[j];
      const cmp = s.wu ? null : compareSets(s, prevSet(e, j, ref));
      const pr = !!prOf(s, recFor(e, j, e.name ? store.history.records(e.name, e.variation, curLoc(), draft.date) : null));
      const ind = row.querySelector('.ind');
      ind.className = 'ind ' + (cmp || '');
      ind.innerHTML = indText(cmp, pr);
      row.classList.toggle('up', cmp === 'up');
      card.querySelector('.summary').innerHTML = prNotes(e);
      const ins = card.querySelector('.ins-slot'); if (ins) ins.innerHTML = insightsHtml(e, ref);
      const po = card.querySelector('.po-slot'); if (po) po.innerHTML = overloadBar(e, ref);
    }
    saveDraft();
  });
  // Variation or name changed: refresh the "last time" panel for that card.
  // × inside a box clears it without losing focus
  exlist.addEventListener('pointerdown', (ev) => {
    const x = ev.target.closest('[data-clear]');
    if (!x) return;
    ev.preventDefault();
    const input = x.parentElement.querySelector('input');
    input.value = '';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.focus();
  });
  exlist.addEventListener('keydown', (ev) => {
    if (ev.key === 'Enter' && ev.target.classList.contains('var-new')) ev.target.closest('.ex').querySelector('[data-act="varadd"]').click();
    if (ev.key === 'Enter' && ev.target.classList.contains('name-new')) {
      const q = exKey(ev.target.value);
      const res = ev.target.closest('.ex').querySelector('.name-results');
      const b = [...res.querySelectorAll('[data-act="pickname"]')].find((x) => exKey(x.dataset.n) === q) || res.querySelector('[data-act="nameadd"]');
      if (b) b.click();
    }
  });
  exlist.addEventListener('change', (ev) => {
    if (ev.target.dataset.s === 'u') {
      const i = +ev.target.closest('.ex').dataset.i, j = +ev.target.closest('.set-row').dataset.j;
      const st = draft.exercises[i].sets[j];
      if (st.u === 'bw') st.w = String(st.w || '').replace(/^(\+|bw)\s*/i, ''); // BW: the number is weight added on top
      rerenderCard(i); saveDraft(true); return;
    }
    const card = ev.target.closest('.ex');
    if (card && (ev.target.dataset.f === 'variation' || ev.target.dataset.f === 'name')) {
      draft.exercises[+card.dataset.i][ev.target.dataset.f] = cleanName(ev.target.value);
      rerenderCard(+card.dataset.i);
      saveDraft(true);
    }
  });
  exlist.addEventListener('click', (ev) => {
    const btn = ev.target.closest('[data-act]');
    if (!btn) return;
    const card = btn.closest('.ex');
    const i = +card.dataset.i;
    const e = draft.exercises[i];
    const { ref } = prevFor(e);
    const act = btn.dataset.act;
    const lastOf = (list) => (list.length ? list[list.length - 1] : null);
    if (act === 'setplus') { const l = lastOf(working(e)); e.sets.push({ w: l ? l.w : '', r: '', ...(l && l.u ? { u: l.u } : {}) }); }
    else if (act === 'setminus') {
      const k = e.sets.map((s) => !s.wu).lastIndexOf(true);
      if (k >= 0 && (working(e).length > 1 || mode === 'plan')) e.sets.splice(k, 1);
    } else if (act === 'wuplus') {
      e.sets.splice(warmups(e).length, 0, { w: '', r: '', wu: true });
    } else if (act === 'wuminus') {
      const n = warmups(e).length;
      if (n) e.sets.splice(n - 1, 1);
    } else if (act === 'fill') {
      const j = +btn.closest('.set-row').dataset.j;
      const p = prevSet(e, j, ref);
      if (p) e.sets[j] = { w: p.w, r: p.r, ...(p.u ? { u: p.u } : {}), ...(e.sets[j].wu ? { wu: true } : {}), ...(realDrops(p).length && !e.sets[j].wu ? { drop: realDrops(p).map((x) => ({ w: x.w || p.w, r: x.r })) } : {}) };
    } else if (act === 'filldrop') {
      const row = btn.closest('.drop-row'), j = +row.dataset.j, d = +row.dataset.d;
      const p = prevSet(e, j, ref), q = realDrops(p)[d];
      if (q) { const drops = ownDrops(e.sets[j], p); while (drops.length <= d) drops.push({ w: '', r: '' }); drops[d] = { w: q.w || p.w, r: q.r }; }
    } else if (act === 'dropadd') {
      const k = e.sets.map((x) => !x.wu).lastIndexOf(true);
      if (k >= 0) ownDrops(e.sets[k], prevSet(e, k, ref)).push({ w: '', r: '' });
    } else if (act === 'dropdel') {
      const row = btn.closest('.drop-row'), j = +row.dataset.j, d = +row.dataset.d;
      ownDrops(e.sets[j], prevSet(e, j, ref)).splice(d, 1);
    } else if (act === 'fillall') {
      if (ref) {
        // add missing rows so the shape matches last time, then fill empties
        while (warmups(e).length < warmups(ref.ex).length) e.sets.splice(warmups(e).length, 0, { w: '', r: '', wu: true });
        while (working(e).length < working(ref.ex).length) e.sets.push({ w: '', r: '' });
        e.sets.forEach((s, j) => {
          const p = prevSet(e, j, ref);
          if (p && !s.w && !s.r) { s.w = p.w; s.r = p.r; if (p.u) s.u = p.u; if (!s.wu && realDrops(p).length && !realDrops(s).length) s.drop = realDrops(p).map((x) => ({ w: x.w || p.w, r: x.r })); }
        });
      }
    } else if (act === 'nameopen') {
      nameOpen = nameOpen === i ? null : i; nameExpanded = false; varOpen = null;
      if (nameOpen === null) return rerenderCard(i);
      return renderSession(draft.date, draft.slot); // closes any other open dropdown
    } else if (act === 'namemore') {
      nameExpanded = !nameExpanded;
    } else if (act === 'pickname' || act === 'nameadd') {
      let n = act === 'pickname' ? btn.dataset.n : cleanName(card.querySelector('.name-new').value);
      if (!n) return;
      let v = act === 'pickname' ? btn.dataset.v : '';
      // typed a name that already exists: reuse it so history stays in one place
      const known = act === 'nameadd' && exerciseIndex().find((it) => it.key === exKey(n));
      if (known) { n = known.name; v = known.lastVar; }
      if (exKey(n) !== exKey(e.name)) e.variation = v;
      e.name = n; nameOpen = null;
      if (!isCardio(e) && !isStation(e) && isCardioName(n) && !hasData(e)) { e.kind = 'cardio'; e.sets = []; }
    } else if (act === 'cardio') {
      if (isCardio(e)) {
        delete e.kind; delete e.min; delete e.mi;
        e.sets = [{ w: '', r: '' }, { w: '', r: '' }, { w: '', r: '' }];
      } else {
        if (hasData(e) && !confirm(`Make ${e.name || 'this'} cardio? Its logged sets will be cleared.`)) return rerenderCard(i);
        e.kind = 'cardio'; e.sets = [];
      }
      swipeOpen = null;
    } else if (act === 'ssnext') {
      linkNext(i); swipeOpen = null;
      saveDraft(true); return renderSession(draft.date, draft.slot);
    } else if (act === 'ssout') {
      delete e.group; normalizeGroups(draft.exercises); swipeOpen = null;
      saveDraft(true); return renderSession(draft.date, draft.slot);
    } else if (act === 'swipeclose') {
      swipeOpen = null;
    } else if (act === 'skip') {
      e.skipped = true; swipeOpen = null;
    } else if (act === 'unskip') {
      delete e.skipped; swipeOpen = null;
    } else if (act === 'delex') {
      if (!confirm(`Delete ${e.name || 'this exercise'} from this workout? Use Skip if you only want it left out of history.`)) return;
      draft.exercises.splice(i, 1); swipeOpen = null; normalizeGroups(draft.exercises);
      saveDraft(true); return renderSession(draft.date, draft.slot);
    } else if (act === 'insights') {
      toggleInsights(e); return rerenderCard(i);
    } else if (act === 'varopen') {
      varOpen = varOpen === i ? null : i; varExpanded = false; nameOpen = null;
    } else if (act === 'varmore') {
      varExpanded = !varExpanded;
    } else if (act === 'varadd') {
      const v = cleanName(card.querySelector('.var-new').value);
      if (!v) return;
      e.variation = v; varOpen = null;
    } else if (act === 'swap') {
      e.variation = btn.dataset.v; varOpen = null;
    } else if (act === 'up' && i > 0) {
      [draft.exercises[i - 1], draft.exercises[i]] = [draft.exercises[i], draft.exercises[i - 1]];
      normalizeGroups(draft.exercises); saveDraft(true); return renderSession(draft.date, draft.slot);
    } else if (act === 'down' && i < draft.exercises.length - 1) {
      [draft.exercises[i + 1], draft.exercises[i]] = [draft.exercises[i], draft.exercises[i + 1]];
      normalizeGroups(draft.exercises); saveDraft(true); return renderSession(draft.date, draft.slot);
    } else if (act === 'del') {
      if (!confirm(`Remove ${e.name || 'this exercise'}?`)) return;
      draft.exercises.splice(i, 1); normalizeGroups(draft.exercises);
      saveDraft(true); return renderSession(draft.date, draft.slot);
    }
    rerenderCard(i);
    saveDraft(true);
  });

  const addEx = document.getElementById('addEx');
  if (addEx) addEx.onclick = () => {
    if (isIntervalType(draft.type)) {
      draft.exercises.push({ kind: 'interval', name: '', variation: '', time: '', w: '', notes: '', sets: [] });
      saveDraft(true); renderSession(draft.date, draft.slot);
      [...$app.querySelectorAll('.station-name')].pop()?.focus();
      return;
    }
    draft.exercises.push({ name: '', variation: '', notes: '', sets: [{ w: '', r: '' }, { w: '', r: '' }, { w: '', r: '' }] });
    // stay in Workout mode: the name dropdown works there too
    nameOpen = draft.exercises.length - 1; nameExpanded = false; varOpen = null;
    saveDraft(true);
    renderSession(draft.date, draft.slot);
    $app.querySelector('.name-panel')?.scrollIntoView({ block: 'center' });
  };

  const bindField = (id, f, clean) => {
    const el = document.getElementById(id);
    el.addEventListener('input', () => { draft[f] = clean ? clean(el.value) : el.value; saveDraft(); });
  };
  bindField('sType', 'type', (v) => v.trim());
  const sLoc = document.getElementById('sLoc');
  if (sLoc) sLoc.addEventListener('change', () => {
    draft.location = sLoc.value.trim() || DEFAULT_LOCATION;
    saveDraft(true);
    renderSession(draft.date, draft.slot); // last-time numbers depend on location
  });
  bindField('sMiles', 'miles', (v) => v.trim());
  bindField('sNotes', 'notes');

  // Finish buttons are redrawn as sets are logged, so listen on their container.
  document.getElementById('finish').onclick = (ev) => {
    const id = ev.target.closest('button')?.id;
    if (!id) return;
    if (id === 'complete' || id === 'completeShort' || id === 'done') {
      if (id !== 'done') { draft.done = true; draft.short = id === 'completeShort'; }
      saveDraft(true);
      store.sync();
      goBack(`#/week/${draft.date}`);
      return;
    }
    if (id === 'undoDone') { draft.done = false; draft.short = false; }
    if (id === 'toShort') draft.short = true;
    if (id === 'toFull') draft.short = false;
    saveDraft(true);
  };
  document.getElementById('delSession').onclick = () => {
    if (!confirm('Delete this session from the Workout Log tab?')) return;
    clearTimeout(saveT);
    store.remove(sessionKey(draft.date, draft.slot));
    goBack(`#/week/${draft.date}`);
  };
}

// ---------- exercise history ----------

function renderExercise(name, variation) {
  const vars = store.history.variations(name);
  const filter = variation != null && variation !== 'all' ? variation : null;
  const entries = [...store.history.entries(name)].filter((it) => filter === null || varKey(it.ex.variation) === varKey(filter));

  let html = `
    <div class="bar"><button class="btn ghost" data-back="#/week">‹</button><div class="bar-title">${esc(cleanName(name))}</div><span></span></div>
    <div class="chips">
      <a class="chip ${filter === null ? 'sel' : ''}" href="#/ex/${encodeURIComponent(name)}/all">All</a>
      ${vars.map((v) => `<a class="chip ${filter !== null && varKey(v.variation) === varKey(filter) ? 'sel' : ''}" href="#/ex/${encodeURIComponent(name)}/${encodeURIComponent(v.variation)}">${esc(v.variation || 'none')} <span class="muted">${v.count}</span></a>`).join('')}
    </div>`;
  if (!entries.length) html += '<p class="muted center-text">No history yet.</p>';
  html += '<div class="hist">';
  entries.forEach((it, k) => {
    const t = topSet(it.ex);
    const older = entries[k + 1];
    let ind = '';
    if (older && varKey(older.ex.variation) === varKey(it.ex.variation)) {
      const o = topSet(older.ex);
      if (t && o) ind = (t.w > o.w || (t.w === o.w && t.r > o.r)) ? 'up' : (t.w < o.w || t.r < o.r) ? 'down' : 'same';
    }
    html += `<a class="hist-row" href="#/day/${it.session.date}">
      <div><b>${niceShort(it.session.date)}</b> <span class="muted small">${esc(it.ex.variation)}</span></div>
      <div class="small">${esc(setsLine(it.ex))}</div>
      <div class="small">top ${t ? esc(fmtTop(t)) : '–'} <span class="ind ${ind}">${ind === 'up' ? '▲' : ind === 'down' ? '▼' : ind === 'same' ? '=' : ''}</span></div>
    </a>`;
  });
  html += '</div>';
  $app.innerHTML = html;
}

// ---------- settings ----------

function renderSettings() {
  const ago = store.loadedAt ? Math.round((Date.now() - store.loadedAt) / 60000) : null;
  $app.innerHTML = `
    <div class="bar"><span></span><div class="bar-title">Settings</div><span></span></div>
    <div class="card">
      ${cfg.demo ? '<p><b>Demo mode.</b> Sample data, nothing is written to Google. Add a client ID in config.js to connect the real sheet.</p>' : ''}
      <p class="small">Reads history from <b>${esc(cfg.sourceTab)}</b> (read only).<br>Writes to <b>${esc(cfg.appTab)}</b>.</p>
      <p class="small muted">History loaded ${ago === null ? 'never' : ago < 1 ? 'just now' : ago + ' min ago'} · ${store.sheetSessions.length} sheet sessions · ${store.appSessions.length} app sessions · ${store.dirty.size} waiting to sync</p>
      <p class="small"><a href="https://docs.google.com/spreadsheets/d/${esc(cfg.spreadsheetId)}/edit" target="_blank" rel="noopener">Open the sheet</a></p>
      <button class="btn block" id="refresh">Reload from sheet</button>
      <button class="btn block" id="syncNow">Sync now</button>
      ${cfg.demo ? '' : auth.token() ? '<button class="btn block" id="signout">Sign out</button>' : '<button class="btn primary block" id="signin">Sign in with Google</button>'}
    </div>
    ${store.status.error ? `<div class="card warn-text small">${esc(store.status.error)}</div>` : ''}`;
  document.getElementById('refresh').onclick = () => store.refresh();
  document.getElementById('syncNow').onclick = () => store.sync();
  const so = document.getElementById('signout');
  if (so) so.onclick = () => { auth.signOut(); render(); };
  const si = document.getElementById('signin');
  if (si) si.onclick = () => auth.signIn(cfg.clientId);
}

// ---------- global click handling ----------

document.addEventListener('click', (ev) => {
  const dn = ev.target.closest('[data-done]');
  const sh = ev.target.closest('[data-short]');
  if (sh) { ev.preventDefault(); patchSession(sh.dataset.short, { short: !store.get(sh.dataset.short)?.short }); return; }
  if (dn) { ev.preventDefault(); ev.stopPropagation(); toggleDone(dn.dataset.done); if (route().name === 'day') renderDay(route().args[0]); return; }
  const bk = ev.target.closest('[data-back]');
  if (bk) { ev.preventDefault(); goBack(bk.dataset.back); return; }
  const g = ev.target.closest('[data-go]');
  if (g) { ev.preventDefault(); go(g.dataset.go); return; }
  const de = ev.target.closest('[data-dayedit]');
  if (de) {
    const v = de.dataset.dayedit;
    dayEdit = v ? { key: v.split('|').slice(0, 2).join('|'), what: v.split('|')[2] } : null;
    renderDay(route().args[0]);
    return;
  }
  const pk = ev.target.closest('[data-pick]');
  if (pk && onTypePick) { ev.preventDefault(); onTypePick(pk.dataset.pick); return; }
  const pc = ev.target.closest('[data-pickcustom]');
  if (pc && onTypePick) {
    const raw = (document.getElementById('typeOther').value || '').trim().replace(/^strength\s*[:\-]\s*/i, '');
    if (!raw) return;
    onTypePick(pc.dataset.pickcustom === 'strength' ? `Strength: ${raw.replace(/\b\w/g, (c) => c.toUpperCase())}` : raw);
    return;
  }
  const sm = ev.target.closest('[data-setmiles]');
  if (sm) {
    const v = document.getElementById('milesIn').value.trim();
    if (v && isNaN(parseFloat(v))) { alert('Miles should be a number, like 3 or 4.5'); return; }
    patchSession(sm.dataset.setmiles, { miles: v });
    return;
  }
  const rp = ev.target.closest('[data-repeat]');
  if (rp) { ev.preventDefault(); repeatSession(rp.dataset.repeat); }
});

// ---------- boot ----------

render();
if (ensureToken()) store.refresh();

if ('serviceWorker' in navigator && location.protocol === 'https:') {
  navigator.serviceWorker.register('sw.js').catch(() => {});
}
