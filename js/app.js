import {
  todayISO, displayType, normType, isLiftType, isFootType, sessionKey, cloneStructure,
  fmtSet, fmtNum, topSet, volume, compareSets, hasData, exKey, varKey, cleanName,
} from './core.js?v=4';
import { auth } from './google.js?v=4';
import { Store } from './store.js?v=4';

// ---------- setup ----------

const cfg = { ...window.CHOO_CONFIG };
const params = new URLSearchParams(location.search);
cfg.demo = !cfg.clientId || params.has('demo');

const redirect = auth.handleRedirect();
const store = new Store(cfg);
const $app = document.getElementById('app');
const $status = document.getElementById('status');

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const QUICK_TYPES = ['Push', 'Pull', 'Legs', 'Surf', 'Run', 'Rest'];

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
  return isLiftType(n) ? 't-lift' : 't-other';
}

function setsLine(ex) {
  return ex.sets.map(fmtSet).filter(Boolean).join(' · ');
}

// ---------- routing ----------

function route() {
  const parts = location.hash.replace(/^#\/?/, '').split('/').map(decodeURIComponent);
  return { name: parts[0] || 'week', args: parts.slice(1) };
}
const go = (h) => { location.hash = h; };

window.addEventListener('hashchange', () => { draft = null; dayEdit = null; render(); window.scrollTo(0, 0); });
store.on(() => { renderStatus(); if (route().name !== 's' && !dayEdit) render(); });
window.addEventListener('online', () => store.sync());
document.addEventListener('visibilitychange', () => { if (!document.hidden) store.sync(); });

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
  renderStatus();
  document.querySelectorAll('.tabbar a').forEach((a) => a.classList.toggle('on', a.dataset.r === r.name || (r.name === 'week' && a.dataset.r === 'week')));
  if (!cfg.demo && !auth.token() && !store.sheetSessions.length) return renderSignIn();
  switch (r.name) {
    case 'month': return renderMonth(r.args[0]);
    case 'day': return renderDay(r.args[0]);
    case 's': return renderSession(r.args[0], r.args[1]);
    case 'new': return renderNew(r.args[0], r.args[1], r.args[2]);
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
function renderWeek(anchor) {
  const start = mondayOf(anchor || todayISO());
  const today = todayISO();
  let html = `
    <div class="bar">
      <button class="btn ghost" data-go="#/week/${addDays(start, -7)}">‹</button>
      <div class="bar-title">${nice(start, false)} – ${nice(addDays(start, 6), false)}</div>
      <button class="btn ghost" data-go="#/week/${addDays(start, 7)}">›</button>
    </div>
    <div class="row-actions"><button class="btn small" data-go="#/week/${today}">This week</button><button class="btn small" data-go="#/month/${start.slice(0, 7)}">Month</button></div>
    ${weekMilesCard(start)}
    <div class="week">`;
  for (let i = 0; i < 7; i++) {
    const d = addDays(start, i);
    const shown = store.shownOn(d);
    html += `<a class="day-row ${d === today ? 'today' : ''} ${d < today ? 'past' : ''}" href="#/day/${d}">
      <div class="day-date"><span>${DOW[toDate(d).getDay()]}</span><b>${toDate(d).getDate()}</b></div>
      <div class="day-body">${shown.length ? shown.map((s) => `
        <div class="sess-line"><span class="chip ${typeClass(s.type)}">${esc(s.slot)} · ${esc(displayType(s.type) || 'Workout')}</span>
        <span class="muted small">${[s.exercises.length ? `${s.exercises.length} ex${s.exercises.some(hasData) ? '' : ' · planned'}` : '', s.miles ? `${esc(s.miles)} mi` : '', s.source === 'sheet' ? 'sheet' : ''].filter(Boolean).join(' · ')}</span></div>`).join('') : '<span class="muted small">Nothing planned</span>'}
      </div></a>`;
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
      ${shown.map((s) => `<span class="mt ${typeClass(s.type)}">${esc((displayType(s.type) || 'W').slice(0, 4))}</span>`).join('')}
    </a>`;
  }
  html += '</div>';
  $app.innerHTML = html;
}

function weekMilesCard(start) {
  let total = 0;
  const parts = [];
  for (let i = 0; i < 7; i++) {
    const d = addDays(start, i);
    for (const x of store.shownOn(d)) {
      const m = parseFloat(x.miles);
      if (!isNaN(m) && m > 0) { total += m; parts.push(`${DOW[toDate(d).getDay()]} ${fmtNum(m)}`); }
    }
  }
  return `<div class="card miles-card"><div><span class="lbl">Weekly mileage</span><b class="miles-total">${fmtNum(total)} mi</b></div>
    <div class="small muted">${parts.join(' · ') || 'No miles logged yet'}</div></div>`;
}

let dayEdit = null; // { key, what: 'type' | 'miles' }

function sessionBlock(s) {
  const editable = s.source === 'app';
  const key = sessionKey(s.date, s.slot);
  const editing = dayEdit && dayEdit.key === key ? dayEdit.what : null;
  const showMiles = isFootType(s.type) || s.miles;
  const types = [...new Set([...QUICK_TYPES, 'Walk', 'Hike', ...store.history.types().filter((t) => t && t.length < 18)])];
  return `<div class="card">
    <div class="card-head">
      <span class="chip ${typeClass(s.type)}">${esc(s.slot)} · ${esc(displayType(s.type) || 'Workout')}</span>
      ${s.miles ? `<span class="small"><b>${esc(s.miles)}</b> mi</span>` : ''}
      <span class="muted small src">${editable ? 'App' : 'Training Plan'}</span>
    </div>
    ${s.exercises.map((e) => `<div class="ex-mini">
      <a href="#/ex/${encodeURIComponent(e.name)}/${encodeURIComponent(e.variation)}"><b>${esc(e.name)}</b> <span class="muted">${esc(e.variation)}</span></a>
      <div class="small">${esc(setsLine(e)) || '<span class="muted">planned</span>'}</div></div>`).join('')}
    ${s.notes ? `<p class="small muted">${esc(s.notes)}</p>` : ''}
    ${editing === 'type' ? `<div class="edit-panel">
      <span class="lbl">Change workout type</span>
      <div class="chips">${types.map((t) => `<button class="chip ${typeClass(t)} ${normType(t) === normType(s.type) ? 'sel' : ''}" data-settype="${key}" data-v="${esc(t)}">${esc(t)}</button>`).join('')}</div>
      <div class="inline"><input id="typeOther" placeholder="Other type"><button class="btn" data-settype="${key}" data-other="1">Use</button></div>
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
      ${!editable && s.exercises.length ? `<button class="btn" data-repeat="${s.date}|${s.slot}">Repeat this workout</button>` : ''}
      ${!editable && !s.exercises.length && isLiftType(s.type) ? `<button class="btn" data-go="#/new/${s.date}/${s.slot}/${encodeURIComponent(displayType(s.type))}">Plan this workout</button>` : ''}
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
    ${!shown.length ? '<p class="muted center-text">Nothing on this day yet.</p>' : ''}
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
  const src = store.history.sessions.find((s) => s.date === date && s.slot === slot && s.exercises.length);
  if (!src) return;
  const target = prompt('Repeat on which date? (YYYY-MM-DD)', todayISO());
  if (!target || !/^\d{4}-\d{2}-\d{2}$/.test(target)) return;
  const slotTo = (prompt('AM or PM?', slot) || slot).toUpperCase() === 'PM' ? 'PM' : 'AM';
  if (store.get(sessionKey(target, slotTo)) && !confirm(`Replace the ${slotTo} session on ${nice(target)}?`)) return;
  store.upsert(cloneStructure(src, target, slotTo));
  go(`#/s/${target}/${slotTo}`);
}

// New session: pick slot and type, then copy the last workout of that type.
function renderNew(date, slot = 'AM', type = '') {
  date = date || todayISO();
  const types = [...new Set([...QUICK_TYPES, ...store.history.types().filter((t) => t && t.length < 18)])];
  const chosen = displayType(type);
  const lastSame = chosen ? store.history.lastOfType(chosen, date) : null;
  const others = [];
  if (chosen && isLiftType(chosen)) {
    for (const s of store.history.sessions) {
      if (s.date >= date || normType(s.type) !== normType(chosen) || !s.exercises.some(hasData) || s === lastSame) continue;
      others.push(s);
      if (others.length >= 5) break;
    }
  }
  $app.innerHTML = `
    <div class="bar"><button class="btn ghost" data-go="#/day/${date}">‹</button><div class="bar-title">New · ${nice(date)}</div><span></span></div>
    <div class="card">
      <label class="lbl">Session</label>
      <div class="seg">${['AM', 'PM'].map((s) => `<button class="${s === slot ? 'on' : ''}" data-go="#/new/${date}/${s}/${encodeURIComponent(chosen)}">${s}</button>`).join('')}</div>
      <label class="lbl">Workout type</label>
      <div class="chips">${types.map((t) => `<button class="chip ${typeClass(t)} ${normType(t) === normType(chosen) ? 'sel' : ''}" data-go="#/new/${date}/${slot}/${encodeURIComponent(t)}">${esc(t)}</button>`).join('')}</div>
      <div class="inline"><input id="customType" placeholder="Other type" value="${types.some((t) => normType(t) === normType(chosen)) ? '' : esc(chosen)}"><button class="btn" id="customGo">Use</button></div>
    </div>
    ${chosen ? `<div class="card">
      ${lastSame ? `<button class="btn primary big" data-copy="${lastSame.date}|${lastSame.slot}">Copy last ${esc(chosen)} · ${nice(lastSame.date)}<br><span class="small">${lastSame.exercises.map((e) => esc(e.name)).slice(0, 4).join(', ')}${lastSame.exercises.length > 4 ? '…' : ''}</span></button>` : ''}
      ${others.length ? `<label class="lbl">Or an older ${esc(chosen)} day</label>${others.map((s) => `<button class="btn block" data-copy="${s.date}|${s.slot}">${nice(s.date)} · ${s.exercises.length} exercises · ${esc(s.exercises[0]?.variation || '')}</button>`).join('')}` : ''}
      <button class="btn block" id="startEmpty">${isLiftType(chosen) ? 'Start empty' : 'Save'}</button>
    </div>` : ''}`;
  document.getElementById('customGo').onclick = () => {
    const v = document.getElementById('customType').value.trim();
    if (v) go(`#/new/${date}/${slot}/${encodeURIComponent(v)}`);
  };
  const startEmpty = document.getElementById('startEmpty');
  if (startEmpty) startEmpty.onclick = () => {
    if (store.get(sessionKey(date, slot)) && !confirm(`Replace the existing ${slot} session?`)) return;
    store.upsert({ date, slot, type: chosen, miles: '', notes: '', exercises: [] });
    go(`#/s/${date}/${slot}`);
  };
  $app.querySelectorAll('[data-copy]').forEach((b) => b.onclick = () => {
    const [d, sl] = b.dataset.copy.split('|');
    const src = store.history.sessions.find((s) => s.date === d && s.slot === sl && s.exercises.length);
    if (store.get(sessionKey(date, slot)) && !confirm(`Replace the existing ${slot} session?`)) return;
    store.upsert(cloneStructure(src, date, slot, chosen));
    go(`#/s/${date}/${slot}`);
  });
}

// ---------- session screen (plan + workout mode) ----------

let mode = null;

function renderSession(date, slot) {
  const key = sessionKey(date, slot);
  const saved = store.get(key);
  if (!saved) { go(`#/new/${date}/${slot}`); return; }
  if (!draft || sessionKey(draft.date, draft.slot) !== key) {
    draft = JSON.parse(JSON.stringify(saved));
    mode = date > todayISO() ? 'plan' : 'log';
  }
  const lift = isLiftType(draft.type) || draft.exercises.length;
  $app.innerHTML = `
    <div class="bar sticky">
      <button class="btn ghost" data-go="#/day/${date}">‹</button>
      <div class="bar-title">${nice(date)} · ${esc(slot)} <span class="chip ${typeClass(draft.type)}">${esc(displayType(draft.type) || 'Workout')}</span></div>
      <span></span>
    </div>
    ${lift ? `<div class="seg wide">
      <button class="${mode === 'plan' ? 'on' : ''}" data-mode="plan">Plan</button>
      <button class="${mode === 'log' ? 'on' : ''}" data-mode="log">Workout</button>
    </div>` : ''}
    <div id="exlist">${draft.exercises.map((e, i) => exerciseCard(e, i)).join('')}</div>
    ${lift ? '<button class="btn block" id="addEx">+ Add exercise</button>' : ''}
    <div class="card">
      <div class="inline"><label class="lbl">Type</label><input id="sType" value="${esc(displayType(draft.type))}"></div>
      <div class="inline"><label class="lbl">Miles</label><input id="sMiles" inputmode="decimal" value="${esc(draft.miles)}"></div>
      <label class="lbl">Notes</label><textarea id="sNotes" rows="2">${esc(draft.notes)}</textarea>
    </div>
    <button class="btn primary big" id="done">Done</button>
    <button class="btn danger block" id="delSession">Delete session</button>
    <datalist id="dl-ex">${store.history.exerciseNames().map((n) => `<option value="${esc(n)}">`).join('')}</datalist>`;
  bindSession();
}

function prevFor(e) {
  const same = e.name ? store.history.last(e.name, e.variation, draft.date) : null;
  const any = e.name ? store.history.lastAny(e.name, draft.date) : null;
  return { same, any, ref: same || any };
}

function exerciseCard(e, i) {
  const { same, any, ref } = prevFor(e);
  const varOpts = store.history.variationNames(e.name);
  const head = `<div class="ex-head">
      <span class="ex-num">${i + 1}</span>
      ${mode === 'plan'
        ? `<input class="ex-name" data-f="name" list="dl-ex" value="${esc(e.name)}" placeholder="Exercise">`
        : `<a class="ex-title" href="#/ex/${encodeURIComponent(e.name)}/${encodeURIComponent(e.variation)}">${esc(e.name) || 'Exercise'}</a>`}
    </div>
    <div class="ex-var">
      <input data-f="variation" list="dl-var-${i}" value="${esc(e.variation)}" placeholder="Variation / machine">
      <datalist id="dl-var-${i}">${varOpts.map((v) => `<option value="${esc(v)}">`).join('')}</datalist>
    </div>`;

  if (mode === 'plan') {
    return `<div class="card ex" data-i="${i}">${head}
      <div class="last">${lastLine(same, any, e)}</div>
      <div class="plan-row">
        <span class="lbl">Sets</span>
        <button class="btn small" data-act="setminus">−</button><b>${e.sets.length}</b><button class="btn small" data-act="setplus">+</button>
        <span class="spacer"></span>
        <button class="btn small" data-act="up" ${i === 0 ? 'disabled' : ''}>↑</button>
        <button class="btn small" data-act="down" ${i === draft.exercises.length - 1 ? 'disabled' : ''}>↓</button>
        <button class="btn small danger" data-act="del">✕</button>
      </div>
      <input class="ex-notes" data-f="notes" value="${esc(e.notes)}" placeholder="Notes">
    </div>`;
  }

  const rows = e.sets.map((s, j) => {
    const p = ref ? ref.ex.sets[j] : null;
    const cmp = compareSets(s, p);
    return `<div class="set-row" data-j="${j}">
      <span class="set-n">${j + 1}</span>
      <button class="prev" data-act="fill" ${p ? '' : 'disabled'}>${esc(fmtSet(p)) || '–'}</button>
      <input class="w" data-s="w" inputmode="decimal" value="${esc(s.w)}" placeholder="${esc(p ? p.w : 'lb')}">
      <input class="r" data-s="r" inputmode="decimal" value="${esc(s.r)}" placeholder="${esc(p ? p.r : 'reps')}">
      <span class="ind ${cmp || ''}">${cmp === 'up' ? '▲' : cmp === 'down' ? '▼' : cmp === 'same' ? '=' : ''}</span>
    </div>`;
  }).join('');

  return `<div class="card ex" data-i="${i}">${head}
    <div class="last">${lastLine(same, any, e)}</div>
    ${variationChips(e)}
    <div class="set-head"><span>Set</span><span>Last${ref && ref !== same ? ' (other var.)' : ''}</span><span>Weight</span><span>Reps</span><span></span></div>
    ${rows}
    <div class="row-actions tight">
      <button class="btn small" data-act="setplus">+ Set</button>
      ${e.sets.length > 1 ? '<button class="btn small" data-act="setminus">− Set</button>' : ''}
      <button class="btn small" data-act="bw">BW</button>
      ${ref ? '<button class="btn small" data-act="fillall">Copy last</button>' : ''}
    </div>
    <div class="summary">${summaryLine(e, ref)}</div>
    ${e.notes ? `<div class="small muted">${esc(e.notes)}</div>` : ''}
  </div>`;
}

function lastLine(same, any, e) {
  if (!e.name) return '';
  const bits = [];
  if (same) bits.push(`<div><span class="tag">Last · this variation</span> ${niceShort(same.session.date)}: ${esc(setsLine(same.ex))}</div>`);
  else if (e.variation) bits.push(`<div class="muted">No history on <b>${esc(e.variation)}</b> yet.</div>`);
  if (any && (!same || any.session.date !== same.session.date || varKey(any.ex.variation) !== varKey(same.ex.variation))) {
    bits.push(`<div><span class="tag alt">Last · ${esc(any.ex.variation || 'no variation')}</span> ${niceShort(any.session.date)}: ${esc(setsLine(any.ex))}</div>`);
  }
  const best = store.history.best(e.name, e.variation);
  if (best && same) bits.push(`<div class="muted small">Best on this variation: ${fmtNum(best.top.w)}×${fmtNum(best.top.r)} (${niceShort(best.date)})</div>`);
  if (!same && !any) bits.push('<div class="muted">First time logging this one.</div>');
  return bits.join('');
}

// Other machines you've used for this exercise, so a swap shows its last numbers.
function variationChips(e) {
  if (!e.name) return '';
  const vars = store.history.variations(e.name, draft.date).filter((v) => varKey(v.variation) !== varKey(e.variation));
  if (!vars.length) return '';
  return `<details class="vars"><summary>Swap machine (${vars.length} other${vars.length > 1 ? 's' : ''})</summary>
    ${vars.slice(0, 8).map((v) => `<button class="var-opt" data-act="swap" data-v="${esc(v.variation)}">
      <b>${esc(v.variation || 'no variation')}</b><span class="muted small">${niceShort(v.date)} · top ${v.top ? `${fmtNum(v.top.w)}×${fmtNum(v.top.r)}` : '–'}</span></button>`).join('')}
  </details>`;
}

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
  const logged = e.sets.filter((s) => String(s.w).trim() && String(s.r).trim()).length;
  return `<span class="ind ${verdict}">${verdict === 'up' ? '▲ Heavier' : verdict === 'down' ? '▼ Lighter' : '= Matched'}</span>
    top ${fmtNum(b.w)}×${fmtNum(b.r)} → <b>${fmtNum(a.w)}×${fmtNum(a.r)}</b>
    ${pct !== null && isFinite(pct) && logged >= ref.ex.sets.filter((s) => s.w || s.r).length ? ` · volume ${pct >= 0 ? '+' : ''}${pct}%` : ''}`;
}

let saveT = null;
function saveDraft(immediate) {
  clearTimeout(saveT);
  const fn = () => store.upsert(JSON.parse(JSON.stringify(draft)));
  if (immediate) fn(); else saveT = setTimeout(fn, 400);
}

function rerenderCard(i) {
  const el = $app.querySelector(`.ex[data-i="${i}"]`);
  if (!el) return;
  const tmp = document.createElement('div');
  tmp.innerHTML = exerciseCard(draft.exercises[i], i);
  el.replaceWith(tmp.firstElementChild);
}

function bindSession() {
  $app.querySelectorAll('[data-mode]').forEach((b) => b.onclick = () => { mode = b.dataset.mode; renderSession(draft.date, draft.slot); });

  const exlist = document.getElementById('exlist');
  exlist.addEventListener('input', (ev) => {
    const card = ev.target.closest('.ex');
    if (!card) return;
    const i = +card.dataset.i;
    const e = draft.exercises[i];
    if (ev.target.dataset.f) {
      e[ev.target.dataset.f] = ev.target.value;
    } else if (ev.target.dataset.s) {
      const j = +ev.target.closest('.set-row').dataset.j;
      e.sets[j][ev.target.dataset.s] = ev.target.value;
      // update just this row's indicator and the summary, keep focus
      const { ref } = prevFor(e);
      const cmp = compareSets(e.sets[j], ref ? ref.ex.sets[j] : null);
      const ind = ev.target.closest('.set-row').querySelector('.ind');
      ind.className = 'ind ' + (cmp || '');
      ind.textContent = cmp === 'up' ? '▲' : cmp === 'down' ? '▼' : cmp === 'same' ? '=' : '';
      card.querySelector('.summary').innerHTML = summaryLine(e, ref);
    }
    saveDraft();
  });
  // Variation or name changed: refresh the "last time" panel for that card.
  exlist.addEventListener('change', (ev) => {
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
    if (act === 'setplus') e.sets.push({ w: e.sets.length ? e.sets[e.sets.length - 1].w : '', r: '' });
    else if (act === 'setminus') { if (e.sets.length > 1 || mode === 'plan') e.sets.pop(); }
    else if (act === 'fill') {
      const j = +btn.closest('.set-row').dataset.j;
      const p = ref && ref.ex.sets[j];
      if (p) e.sets[j] = { w: p.w, r: p.r };
    } else if (act === 'fillall') {
      if (ref) ref.ex.sets.forEach((p, j) => { if (!e.sets[j]) e.sets[j] = { w: '', r: '' }; if (!e.sets[j].w && !e.sets[j].r) e.sets[j] = { w: p.w, r: p.r }; });
    } else if (act === 'bw') {
      e.sets.forEach((s) => { if (!s.w) s.w = 'BW'; });
    } else if (act === 'swap') {
      e.variation = btn.dataset.v;
    } else if (act === 'up' && i > 0) {
      [draft.exercises[i - 1], draft.exercises[i]] = [draft.exercises[i], draft.exercises[i - 1]];
      saveDraft(true); return renderSession(draft.date, draft.slot);
    } else if (act === 'down' && i < draft.exercises.length - 1) {
      [draft.exercises[i + 1], draft.exercises[i]] = [draft.exercises[i], draft.exercises[i + 1]];
      saveDraft(true); return renderSession(draft.date, draft.slot);
    } else if (act === 'del') {
      if (!confirm(`Remove ${e.name || 'this exercise'}?`)) return;
      draft.exercises.splice(i, 1);
      saveDraft(true); return renderSession(draft.date, draft.slot);
    }
    rerenderCard(i);
    saveDraft(true);
  });

  const addEx = document.getElementById('addEx');
  if (addEx) addEx.onclick = () => {
    draft.exercises.push({ name: '', variation: '', notes: '', sets: [{ w: '', r: '' }, { w: '', r: '' }, { w: '', r: '' }] });
    mode = 'plan'; // naming a new exercise happens in plan mode
    saveDraft(true);
    renderSession(draft.date, draft.slot);
    const inputs = $app.querySelectorAll('.ex-name');
    inputs[inputs.length - 1]?.focus();
  };

  const bindField = (id, f, clean) => {
    const el = document.getElementById(id);
    el.addEventListener('input', () => { draft[f] = clean ? clean(el.value) : el.value; saveDraft(); });
  };
  bindField('sType', 'type', (v) => v.trim());
  bindField('sMiles', 'miles', (v) => v.trim());
  bindField('sNotes', 'notes');

  document.getElementById('done').onclick = () => {
    saveDraft(true);
    store.sync();
    go(`#/week/${draft.date}`);
  };
  document.getElementById('delSession').onclick = () => {
    if (!confirm('Delete this session from the Claude Testing tab?')) return;
    clearTimeout(saveT);
    store.remove(sessionKey(draft.date, draft.slot));
    go(`#/day/${draft.date}`);
  };
}

// ---------- exercise history ----------

function renderExercise(name, variation) {
  const vars = store.history.variations(name);
  const filter = variation != null && variation !== 'all' ? variation : null;
  const entries = [...store.history.entries(name)].filter((it) => filter === null || varKey(it.ex.variation) === varKey(filter));
  const back = history.length > 1 ? 'javascript:history.back()' : '#/week';
  let html = `
    <div class="bar"><a class="btn ghost" href="${back}">‹</a><div class="bar-title">${esc(cleanName(name))}</div><span></span></div>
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
      <div class="small">top ${t ? `${fmtNum(t.w)}×${fmtNum(t.r)}` : '–'} <span class="ind ${ind}">${ind === 'up' ? '▲' : ind === 'down' ? '▼' : ind === 'same' ? '=' : ''}</span></div>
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
  const g = ev.target.closest('[data-go]');
  if (g) { ev.preventDefault(); go(g.dataset.go); return; }
  const de = ev.target.closest('[data-dayedit]');
  if (de) {
    const v = de.dataset.dayedit;
    dayEdit = v ? { key: v.split('|').slice(0, 2).join('|'), what: v.split('|')[2] } : null;
    renderDay(route().args[0]);
    return;
  }
  const stp = ev.target.closest('[data-settype]');
  if (stp) {
    const t = stp.dataset.other ? (document.getElementById('typeOther').value || '').trim() : stp.dataset.v;
    if (t) patchSession(stp.dataset.settype, { type: displayType(t) });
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
if (cfg.demo || auth.token()) store.refresh();

if ('serviceWorker' in navigator && location.protocol === 'https:') {
  navigator.serviceWorker.register('sw.js').catch(() => {});
}
