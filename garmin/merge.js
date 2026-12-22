// Run by sync.py through macOS jsc, so the server uses the exact same parsing
// and row format as the app. Input: a JSON file path. Output: JSON on stdout.
//
// in:  { tpRows, wlRows, acts: [{ id, date, slot, kind, miles, location, segs }], retry: [...] }
//      acts holds only activities not yet in the Garmin tab. retry holds recent ones
//      that are: they only fill station times that are all still blank (the phone may
//      have synced its Hyrox after Garmin did). segs: { laps: ['2:05', ...], sets: ... }
// out: { keys: ['date|slot', ...], rows: [...Workout Log rows for those keys],
//        links: { id: 'AM' | 'PM' | '' }, log: [...] }
//
// Rules: fill blanks only. Never overwrite what was typed. Training Plan is never written.

import { parseTrainingPlan, parseAppRows, sessionToRows, sessionKey, normType, isLiftType, isStation } from '../js/core.js';

const input = JSON.parse(readFile(arguments[0]));
const plan = parseTrainingPlan(input.tpRows);
const app = parseAppRows(input.wlRows);
const appBy = new Map(app.map((s) => [sessionKey(s.date, s.slot), s]));
const planBy = new Map(plan.map((s) => [sessionKey(s.date, s.slot), s]));

const changed = new Map();
const links = {};
const log = [];
const stations = {}; // activity id -> station count, so the Garmin tab stores the matching laps

function kindOf(type) {
  const n = normType(type);
  if (!n) return '';
  if (isLiftType(type)) return 'Strength';
  if (/\bsurf/.test(n)) return 'Surf';
  if (/\b(run|jog|trail)/.test(n)) return 'Run';
  if (/\bwalk/.test(n)) return 'Walk';
  if (/\bhik/.test(n)) return 'Hike';
  if (/\b(hiit|hyrox|crossfit|circuit)/.test(n)) return 'HIIT';
  return n;
}

// What the app would show for this slot: its own session, else the plan's.
function shown(date, slot) {
  const k = sessionKey(date, slot);
  return changed.get(k) || appBy.get(k) || planBy.get(k) || null;
}

// A slot holding only a planned type ("Pull", nothing planned inside, not done).
function replaceable(s) {
  return !!s && !s.done && !s.exercises.length && !String(s.miles || '').trim();
}

const hasStations = (s) => !!s && s.exercises.some(isStation);

// Button presses -> station times, in order. Counts must match, and only when no
// station has a time yet, so times never land on the wrong station.
function fillStations(session, a) {
  const st = session.exercises.filter((e) => isStation(e) && !e.skipped);
  if (!st.length || !a.segs || st.some((e) => String(e.time || '').trim())) return '';
  const hit = Object.entries(a.segs).find(([, t]) => t.length === st.length);
  if (!hit) {
    const got = Object.entries(a.segs).filter(([, t]) => t.length).map(([n, t]) => `${t.length} ${n}`).join(', ');
    log.push(`${a.date} ${session.type}: ${st.length} stations but Garmin has ${got || 'no laps'}, times left blank`);
    return '';
  }
  stations[a.id] = st.length;
  st.forEach((e, i) => { e.time = hit[1][i]; });
  return `${st.length} station times from ${hit[0]}`;
}

const claimed = new Set();
for (const a of input.acts) {
  const other = a.slot === 'AM' ? 'PM' : 'AM';
  let slot = null;
  // Recorded as a run or cardio with lots of button presses while a Hyrox is planned: that's the Hyrox.
  if (a.segs && !['Surf', 'Strength'].includes(a.kind) && Object.values(a.segs).some((t) => t.length >= 8)) {
    slot = [a.slot, other].find((s) => hasStations(shown(a.date, s)) && !shown(a.date, s).done && !claimed.has(sessionKey(a.date, s))) || null;
  }
  if (!slot) for (const s of [a.slot, other]) {
    const cur = shown(a.date, s);
    if (cur && !claimed.has(sessionKey(a.date, s)) && kindOf(cur.type).toLowerCase() === a.kind.toLowerCase()) { slot = s; break; }
  }
  let session;
  if (slot) {
    session = JSON.parse(JSON.stringify(shown(a.date, slot)));
  } else if (replaceable(shown(a.date, a.slot)) && !claimed.has(sessionKey(a.date, a.slot))) {
    // Changed plans: a bare planned type (no exercises, not done) in the slot you
    // actually trained gets swapped for what you did. A real plan is kept.
    slot = a.slot;
    const old = shown(a.date, slot);
    session = { date: a.date, slot, type: a.kind, miles: '', notes: old.notes || '', location: '', exercises: [] };
    log.push(`${a.date} ${slot}: replaced ${old.type} with ${a.kind}`);
  } else {
    slot = [a.slot, other].find((s) => !shown(a.date, s));
    if (!slot) { links[a.id] = ''; log.push(`${a.date} ${a.kind}: both slots taken, left in Garmin tab only`); continue; }
    session = { date: a.date, slot, type: a.kind, miles: '', notes: '', location: '', exercises: [] };
    log.push(`${a.date} ${slot}: added ${a.kind} (not planned)`);
  }
  const k = sessionKey(a.date, slot);
  claimed.add(k);
  links[a.id] = slot;
  const fills = [];
  if (!session.done) { session.done = true; fills.push('complete'); }
  const got = fillStations(session, a);
  if (got) fills.push(got);
  if (a.miles && !hasStations(session) && !String(session.miles || '').trim() && ['Run', 'Walk', 'Hike'].includes(a.kind)) { session.miles = a.miles; fills.push(`${a.miles} mi`); }
  if (a.location && !String(session.location || '').trim() && a.kind !== 'Strength') { session.location = a.location; fills.push(a.location); }
  if (fills.length) log.push(`${a.date} ${slot} ${session.type}: ${fills.join(', ')}`);
  if (fills.length || !appBy.has(k)) changed.set(k, session);
}

for (const a of input.retry || []) {
  const slot = [a.slot, a.slot === 'AM' ? 'PM' : 'AM'].find((s) => hasStations(changed.get(sessionKey(a.date, s)) || appBy.get(sessionKey(a.date, s))));
  if (!slot) continue;
  const k = sessionKey(a.date, slot);
  const session = JSON.parse(JSON.stringify(changed.get(k) || appBy.get(k)));
  const got = fillStations(session, a);
  if (!got) continue;
  session.done = true;
  changed.set(k, session);
  links[a.id] = slot;
  log.push(`${a.date} ${slot} ${session.type}: ${got}`);
}

const keys = [...changed.keys()];
const stamp = new Date().toISOString();
const rows = keys.flatMap((k) => sessionToRows(changed.get(k), stamp));
print(JSON.stringify({ keys, rows, links, log, stations }));
