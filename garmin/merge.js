// Run by sync.py through macOS jsc, so the server uses the exact same parsing
// and row format as the app. Input: a JSON file path. Output: JSON on stdout.
//
// in:  { tpRows, wlRows, acts: [{ id, date, slot, kind, miles, location }] }
//      acts holds only activities not yet in the Garmin tab.
// out: { keys: ['date|slot', ...], rows: [...Workout Log rows for those keys],
//        links: { id: 'AM' | 'PM' | '' }, log: [...] }
//
// Rules: fill blanks only. Never overwrite what was typed. Training Plan is never written.

import { parseTrainingPlan, parseAppRows, sessionToRows, sessionKey, normType, isLiftType } from '../js/core.js';

const input = JSON.parse(readFile(arguments[0]));
const plan = parseTrainingPlan(input.tpRows);
const app = parseAppRows(input.wlRows);
const appBy = new Map(app.map((s) => [sessionKey(s.date, s.slot), s]));
const planBy = new Map(plan.map((s) => [sessionKey(s.date, s.slot), s]));

const changed = new Map();
const links = {};
const log = [];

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

const claimed = new Set();
for (const a of input.acts) {
  const other = a.slot === 'AM' ? 'PM' : 'AM';
  let slot = null;
  for (const s of [a.slot, other]) {
    const cur = shown(a.date, s);
    if (cur && !claimed.has(sessionKey(a.date, s)) && kindOf(cur.type).toLowerCase() === a.kind.toLowerCase()) { slot = s; break; }
  }
  let session;
  if (slot) {
    session = JSON.parse(JSON.stringify(shown(a.date, slot)));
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
  if (a.miles && !String(session.miles || '').trim() && ['Run', 'Walk', 'Hike'].includes(a.kind)) { session.miles = a.miles; fills.push(`${a.miles} mi`); }
  if (a.location && !String(session.location || '').trim() && a.kind !== 'Strength') { session.location = a.location; fills.push(a.location); }
  if (fills.length) log.push(`${a.date} ${slot} ${session.type}: ${fills.join(', ')}`);
  if (fills.length || !appBy.has(k)) changed.set(k, session);
}

const keys = [...changed.keys()];
const stamp = new Date().toISOString();
const rows = keys.flatMap((k) => sessionToRows(changed.get(k), stamp));
print(JSON.stringify({ keys, rows, links, log }));
