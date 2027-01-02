// Pure data logic: parsing the sheets, serializing, history lookups, overload math.
// No DOM or network here so it can be tested on its own.

const WEEKDAYS = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'];
const MONTHS = {
  january: 1, february: 2, march: 3, april: 4, may: 5, june: 6,
  july: 7, august: 8, september: 9, october: 10, november: 11, december: 12,
};

// Types that are not lifting sessions. Used to decide which slot (AM/PM) owns
// the exercises on a Training Plan day when both slots have a label.
const NON_LIFT = ['surf', 'run', 'rest', 'walk', 'sauna', 'hike', 'swim', 'yoga', 'bike', 'golf', 'off', 'travel'];

export const SET_COLS = 5; // Training Plan has Set 1..Set 5 (columns G..K)
export const APP_HEADER = ['Date', 'Session', 'Workout Type', 'Miles', 'Order', 'Exercise', 'Variation', 'Set', 'Weight', 'Reps', 'Notes', 'Updated', 'Location', 'Unit', 'Completed', 'Skipped'];

const pad = (n) => String(n).padStart(2, '0');
const cell = (row, i) => (row && row[i] != null ? String(row[i]).trim() : '');

export function todayISO(d = new Date()) {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function parseDateLabel(s) {
  const m = /^([A-Za-z]+)\s+(\d{1,2}),\s*(\d{4})$/.exec((s || '').trim());
  if (!m) return null;
  const mo = MONTHS[m[1].toLowerCase()];
  if (!mo) return null;
  return `${m[3]}-${pad(mo)}-${pad(+m[2])}`;
}

// "Strength: Push", "push day" and "Push" all reduce to "push".
export function normType(t) {
  let s = (t || '').trim().toLowerCase().replace(/\s+/g, ' ');
  s = s.replace(/^strength\s*[:\-]\s*/, '').replace(/^interval(?: training)?\s*[:\-]\s*/, '').replace(/[?!.]+$/, '').trim();
  s = s.replace(/\s*day$/, '').trim();
  if (s === 'leg') s = 'legs';
  if (s === 'surfing') s = 'surf';
  if (s === 'running') s = 'run';
  return s;
}

const LIFT_WORDS = /\b(push|pull|legs?|arms|upper|lower|full body|chest|back|shoulders|glutes|lift|lifting|weights|strength|bis|tris)\b/;

// Lifting sessions: anything labeled "Strength: ..." or using a lifting word.
export function isLiftType(t) {
  const raw = (t || '').trim().toLowerCase();
  if (/^strength\b/.test(raw)) return true;
  const n = normType(t);
  return !!n && !NON_LIFT.includes(n) && LIFT_WORDS.test(n);
}

const title = (n) => n.replace(/\b\w/g, (c) => c.toUpperCase());

// Interval sessions (Hyrox, HIIT, circuits): a list of timed stations, no sets.
const INTERVAL_WORDS = /\b(hyrox|hiit|intervals?|interval training|crossfit|circuit|metcon|emom|amrap)\b/;
export function isIntervalType(t) {
  const raw = (t || '').trim().toLowerCase();
  return /^interval\b/.test(raw) || INTERVAL_WORDS.test(normType(t));
}
// Workouts built from a list of exercises or stations (lifting and intervals).
export const isPlannedType = (t) => isLiftType(t) || isIntervalType(t);
const SUB_NAMES = { hyrox: 'Hyrox', hiit: 'HIIT', emom: 'EMOM', amrap: 'AMRAP', crossfit: 'CrossFit', metcon: 'Metcon' };

export function displayType(t) {
  const n = normType(t);
  if (!n) return '';
  if (isIntervalType(t)) return /^interval(s| training)?$/.test(n) ? 'Interval Training' : `Interval Training: ${SUB_NAMES[n] || title(n)}`;
  if (n === 'strength') return 'Strength';
  return isLiftType(t) ? `Strength: ${title(n)}` : title(n);
}

// Short label for tight spaces (month grid): "Strength: Push" -> "Push".
export function shortType(t) {
  return title(normType(t));
}

export const DEFAULT_LOCATION = 'Compound Solana Beach';

// Barbell, dumbbell, bodyweight and kettlebell work is the same at any gym.
// Machines and cables differ, so those only compare at the same location.
export function isPortable(variation) {
  const v = (variation || '').trim().toLowerCase();
  if (!v) return true;
  return /\b(barbell|bb|db|dbs|dumbbells?|bw|bodyweight|body weight|kb|kettlebells?|ez ?bar|bands?|trap bar|pull ?up bar|dip bar|rings|plate)\b/.test(v)
    && !/\b(machine|smith|cable|hammer|plate loaded|pec deck|panatta|arsenal|life fitness|startrac|freemotion|gym 80|mega mass|rogue)\b/.test(v);
}

export function locKey(loc) {
  return (loc || DEFAULT_LOCATION).trim().toLowerCase().replace(/\s+/g, ' ');
}

// Walking, running and hiking: the activities that log miles.
export function isFootType(t) {
  return /\b(run|running|jog|walk|hike|hiking|trail)\b/.test(normType(t));
}


// "A1. Seated low-row" and "seated low-row " match each other.
export function exKey(name) {
  return (name || '').trim().toLowerCase().replace(/^[a-z]\d+\.\s*/, '').replace(/\s+/g, ' ');
}
// Your shorthand: OH overhead, SL single leg, SA single arm, DB dumbbell,
// BB barbell, BW bodyweight, KB kettlebell. "OH DB" matches "Overhead dumbbell".
const SHORTHAND = { oh: 'overhead', sl: 'single leg', sa: 'single arm', db: 'dumbbell', dbs: 'dumbbell', dumbbells: 'dumbbell', bb: 'barbell', bw: 'bodyweight', kb: 'kettlebell', kbs: 'kettlebell' };
export function varKey(v) {
  return (v || '').trim().toLowerCase().replace(/\s+/g, ' ')
    .split(' ').map((w) => SHORTHAND[w] || w).join(' ');
}
// Same lift under different names: "Incline Press / DB", "Incline chest
// press / DB" and "Compound Chest / Incline Dumbbell press" all become
// "dumbbell incline". Name and variation are pooled, filler words dropped.
const MOVE_FILLER = new Set(['compound', 'chest', 'press', 'the', 'and', 'with', 'focus', 'a', 'of', 'on']);
export function movementKey(name, variation) {
  const words = `${name || ''} ${variation || ''}`.toLowerCase()
    .replace(/^[a-z]\d+\.\s*/, '').replace(/[^a-z0-9+ ]+/g, ' ').split(/\s+/).filter(Boolean)
    .flatMap((w) => (SHORTHAND[w] || w).split(' '))
    .map((w) => (w.length > 3 && w.endsWith('s') && !w.endsWith('ss') ? w.slice(0, -1) : w))
    .filter((w) => !MOVE_FILLER.has(w));
  return [...new Set(words)].sort().join(' ');
}

// Cardio / intervals: logged as minutes + miles, no sets, PRs or overload.
const CARDIO_RE = /\b(walk|walking|stairs?|stepper|stairmaster|treadmill|elliptical|bike|biking|cycling|cycle|spin|assault|airdyne|echo bike|swim|swimming|jump rope|ski ?erg|rower|rowing machine|sauna|cardio|intervals?|hiit|jog|jogging|run|running|sprints?)\b/i;
export function isCardioName(name) {
  return CARDIO_RE.test(name || '');
}
export const isCardio = (e) => !!e && e.kind === 'cardio';
export const isStation = (e) => !!e && e.kind === 'interval';
// "4:32" -> 272 seconds, "45" -> 45 seconds... minutes? Treat a bare number as minutes.
export function parseTime(v) {
  const t = String(v || '').trim();
  if (!t) return NaN;
  const p = t.split(':').map(Number);
  if (p.some(isNaN)) return NaN;
  if (p.length === 3) return p[0] * 3600 + p[1] * 60 + p[2];
  if (p.length === 2) return p[0] * 60 + p[1];
  return p[0] * 60;
}
export function fmtTime(sec) {
  if (sec == null || isNaN(sec)) return '';
  sec = Math.round(sec);
  const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), x = String(sec % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${x}` : `${m}:${x}`;
}
const capFirst = (n) => n.charAt(0).toUpperCase() + n.slice(1);
// Old sheet rows packed two stations per line ("500m run" | "500m ski erg").
export function toStations(exercises) {
  return exercises.flatMap((e) => (e.kind || hasData(e) ? [e] : [e.name, e.variation].map((n) => cleanName(n)).filter(Boolean)
    .map((n) => ({ kind: 'interval', name: capFirst(n), variation: '', time: '', w: '', notes: '', sets: [] }))));
}
const num = (v) => { const m = String(v || '').match(/-?\d+(\.\d+)?/); return m ? m[0] : ''; };

// ---------- supersets ----------
// Same convention as the Training Plan: "A1. Seated low-row", "A2. Rear delts".
// In the app an exercise carries group: 'A'; neighbours sharing a letter are
// one superset. The sheet stores the label in front of the name.
const GROUP_RE = /^([A-Za-z])(\d+)\.\s*(.*)$/;
export function splitGroup(name) {
  const m = GROUP_RE.exec((name || '').trim());
  return m ? { group: m[1].toUpperCase(), name: m[3].trim() } : { group: '', name: (name || '').trim() };
}

// Keep groups tidy: only touching neighbours share a letter, a lone member
// drops out, and letters run A, B, C in order down the workout.
export function normalizeGroups(exercises) {
  const runs = [];
  exercises.forEach((e, i) => {
    const g = e.group || '';
    if (g && i > 0 && (exercises[i - 1].group || '') === g && runs.length && runs[runs.length - 1].end === i - 1) runs[runs.length - 1].end = i;
    else if (g) runs.push({ start: i, end: i });
  });
  exercises.forEach((e) => { delete e.group; });
  let letter = 0;
  for (const r of runs) {
    if (r.end === r.start) continue;
    const L = String.fromCharCode(65 + (letter++ % 26));
    for (let i = r.start; i <= r.end; i++) exercises[i].group = L;
  }
  return exercises;
}

// 'A1', 'A2', ... per exercise, or '' when not in a superset.
export function groupLabels(exercises) {
  const n = {};
  return exercises.map((e) => (e.group ? `${e.group}${(n[e.group] = (n[e.group] || 0) + 1)}` : ''));
}

export function cleanName(name) {
  return (name || '').trim().replace(/\s+/g, ' ');
}

export function sessionKey(date, slot) {
  return `${date}|${slot}`;
}

// Lifts logged as one row with "a;b" values that are really a superset of two
// machines. The sheet keeps the old combined rows; the app splits them into two
// linked exercises so each gets its own Last, PRs and overload. First value is
// the first name below (matches how the history was entered).
const COMBINED_LIFTS = [
  { re: /^(adductors?\s*\/\s*abductors?|abductors?\s*\/\s*adductors?)(\s+machines?)?$/i, parts: ['Adductors', 'Abductors'] },
];
const halfOf = (v, k) => {
  const p = String(v == null ? '' : v).split(';');
  return p.length === 2 ? p[k].trim() : String(v == null ? '' : v).trim();
};
export function splitCombined(exercises) {
  let n = 0;
  const out = [];
  for (const e of exercises) {
    const c = !e || e.kind === 'cardio' ? null : COMBINED_LIFTS.find((x) => x.re.test(cleanName(e.name)));
    // One old entry had a single number and no ";" at all: leave those alone.
    if (!c || e.sets.some((st) => String(st.w || '').trim() && !String(st.w).includes(';'))) { out.push(e); continue; }
    const group = e.group || `~split${n++}`;
    c.parts.forEach((name, k) => {
      out.push({
        ...e, name, group,
        notes: k === 0 ? e.notes || '' : '',
        sets: e.sets.map((st) => ({ ...st, w: halfOf(st.w, k), r: halfOf(st.r, k) })),
      });
    });
  }
  return out;
}

// ---------- Training Plan (read only) ----------

export function parseTrainingPlan(rows) {
  const out = [];
  let day = null;
  let last = null;
  let lastRow = -1;

  const flush = () => {
    if (!day) return;
    const exercises = splitCombined(day.exercises.map((e) => {
      const sets = [];
      for (let j = 0; j < SET_COLS; j++) {
        const w = e.w[j] || '';
        const r = e.r[j] || '';
        if (w || r) sets.push(/^bw$/i.test(w) ? { w: '', r, u: 'bw' } : { w, r });
      }
      const g = splitGroup(cleanName(e.name));
      return { name: g.name, variation: cleanName(e.variation), sets: splitWarmups(sets), notes: '', ...(g.group ? { group: g.group } : {}) };
    })).map((e) => ({ ...e, sets: e.sets.map(splitDrop) }));
    normalizeGroups(exercises);
    const am = { slot: 'AM', type: day.am, miles: day.amMiles };
    const pm = { slot: 'PM', type: day.pm, miles: day.pmMiles };
    let owner = null;
    if (exercises.length) {
      if (am.type && !pm.type) owner = am;
      else if (pm.type && !am.type) owner = pm;
      else if (isLiftType(pm.type) && !isLiftType(am.type)) owner = pm;
      else owner = am;
    }
    for (const s of [am, pm]) {
      const ex = s === owner ? (isIntervalType(s.type) ? toStations(exercises) : exercises) : [];
      if (!s.type && !ex.length && !s.miles) continue;
      out.push({
        id: `sheet:${day.date}:${s.slot}`,
        source: 'sheet',
        date: day.date,
        slot: s.slot,
        type: displayType(s.type) || (ex.length ? 'Workout' : ''),
        miles: s.miles && s.miles !== '0' ? s.miles : '',
        notes: '',
        exercises: ex,
      });
    }
    day = null;
  };

  rows.forEach((r, i) => {
    const a = cell(r, 0);
    const b = cell(r, 1);
    if (WEEKDAYS.includes(a.toLowerCase()) && parseDateLabel(b)) {
      flush();
      day = { date: parseDateLabel(b), am: '', pm: '', amMiles: '', pmMiles: '', exercises: [] };
      last = null;
      return;
    }
    if (a === 'Day' || b === 'Total Mileage') { flush(); return; }
    if (!day) return;

    let m;
    if ((m = /^AM:\s*(.*)$/i.exec(b))) { day.am = m[1].trim(); day.amMiles = cell(r, 2); }
    else if ((m = /^PM:\s*(.*)$/i.exec(b))) { day.pm = m[1].trim(); day.pmMiles = cell(r, 2); }

    const kind = cell(r, 5);
    const vals = [6, 7, 8, 9, 10].map((k) => cell(r, k));
    if (kind === 'Weight') {
      const name = cell(r, 3);
      if (name) {
        last = { name, variation: cell(r, 4), w: vals, r: [] };
        day.exercises.push(last);
        lastRow = i;
      } else last = null;
    } else if (kind === 'Reps' && last && lastRow === i - 1) {
      last.r = vals;
    }
  });
  flush();
  return out;
}

// The old sheet packed warm-ups into Set 1: "0;45;90" with reps "10;8;8".
// Split that into separate warm-up sets when it looks like a ramp: Set 1 has
// several values, rises (or holds), and the next set is a single value.
// Pairs like "195;285" repeated every set are two machines, not warm-ups.
export function splitWarmups(sets) {
  if (sets.length < 2) return sets;
  const first = sets[0];
  const ws = String(first.w || '').split(';').map((x) => x.trim());
  if (ws.length < 2 || String(sets[1].w || '').includes(';')) return sets;
  const nums = ws.map(parseWeight);
  if (nums.some(isNaN)) return sets;
  for (let i = 1; i < nums.length; i++) if (nums[i] < nums[i - 1]) return sets;
  const rs = String(first.r || '').split(';').map((x) => x.trim());
  const warm = ws.map((w, i) => ({ w, r: rs[i] ?? '', wu: true }));
  return [...warm, ...sets.slice(1)];
}

export const warmups = (ex) => (ex.sets || []).filter((s) => s.wu);
export const working = (ex) => (ex.sets || []).filter((s) => !s.wu);

// ---------- Drop sets ----------
// A working set saved as "125;45" × "8;10" is ONE set: 125 × 8, then dropped to
// 45 for 10 more. "160" × "8;4" is a rest-pause (same weight), saved the same way.
// Only the first part counts for Last, PRs and overload; volume counts it all.
// Weights that climb ("45;70") are still several sets packed in one cell.
const blank = (v) => !String(v ?? '').trim();
export function splitDrop(st) {
  if (!st || st.wu || st.drop) return st;
  const w = String(st.w ?? '').trim();
  let r = String(st.r ?? '').trim();
  if (w.includes(';') && /^\d+:\d+$/.test(r) && +r.split(':')[0] >= 3) r = r.replace(':', ';'); // "8:10" typo for "8;10"
  if (!w.includes(';') && !r.includes(';')) return st;
  const ws = w.split(';').map((x) => x.trim()), rs = r.split(';').map((x) => x.trim());
  const n = Math.max(ws.length, rs.length);
  const wAt = (i) => (ws.length === 1 ? ws[0] : ws[i] ?? '');
  const top = parseWeight(wAt(0));
  for (let i = 1; i < n; i++) { const x = parseWeight(wAt(i)); if (!isNaN(x) && !isNaN(top) && x > top) return st; }
  const drop = [];
  for (let i = 1; i < n; i++) drop.push({ w: wAt(i), r: rs[i] ?? '' });
  return { ...st, w: wAt(0), r: rs[0] ?? '', drop };
}
export const splitDrops = (exercises) => exercises.map((e) => (e.sets ? { ...e, sets: e.sets.map(splitDrop) } : e));
export const realDrops = (st) => (st && st.drop ? st.drop.filter((d) => !blank(d.w) || !blank(d.r)) : []);
// Back to the sheet's one-cell format.
export function dropCells(st) {
  const d = realDrops(st);
  if (!d.length) return { w: st.w, r: st.r };
  const main = String(st.w ?? '').trim();
  const same = d.every((x) => blank(x.w) || String(x.w).trim() === main);
  return {
    w: same ? main : [main, ...d.map((x) => (blank(x.w) ? main : String(x.w).trim()))].join(';'),
    r: [String(st.r ?? '').trim(), ...d.map((x) => String(x.r ?? '').trim())].join(';'),
  };
}

// ---------- Workout Log tab (read/write) ----------

export function parseAppRows(rows) {
  const map = new Map();
  for (const r of rows) {
    const date = cell(r, 0);
    const slot = cell(r, 1).toUpperCase() === 'PM' ? 'PM' : 'AM';
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) continue;
    const key = sessionKey(date, slot);
    let s = map.get(key);
    if (!s) {
      s = { id: `app:${date}:${slot}`, source: 'app', date, slot, type: '', miles: '', notes: '', location: '', exercises: [] };
      map.set(key, s);
    }
    const order = parseInt(cell(r, 4), 10);
    const name = cell(r, 5);
    if (!name || !order) {
      s.type = cell(r, 2);
      s.miles = cell(r, 3);
      s.notes = cell(r, 10);
      s.location = cell(r, 12);
      s.done = /^(true|shortened)$/i.test(cell(r, 14));
      if (/^shortened$/i.test(cell(r, 14))) s.short = true; // cut short: counts everywhere, but isn't the day to copy
      continue;
    }
    if (!s.type) s.type = cell(r, 2);
    if (!s.location) s.location = cell(r, 12);
    let ex = s.exercises[order - 1];
    if (!ex) {
      const g = splitGroup(name);
      ex = s.exercises[order - 1] = { name: g.name, variation: cell(r, 6), notes: '', sets: [], warm: [], ...(g.group ? { group: g.group } : {}) };
    }
    if (cell(r, 13).toLowerCase() === 'interval') {
      ex.kind = 'interval'; ex.time = cell(r, 8); ex.w = cell(r, 9);
      if (cell(r, 10)) ex.notes = cell(r, 10);
      if (/^true$/i.test(cell(r, 15))) ex.skipped = true;
      continue;
    }
    if (cell(r, 13).toLowerCase() === 'cardio') {
      ex.kind = 'cardio'; ex.min = num(cell(r, 8)); ex.mi = num(cell(r, 9));
      if (cell(r, 10)) ex.notes = cell(r, 10);
      if (/^true$/i.test(cell(r, 15))) ex.skipped = true;
      continue;
    }
    const setCell = cell(r, 7);
    const wuNo = /^w(\d+)$/i.exec(setCell);
    const setNo = parseInt(setCell, 10);
    const unitCell = cell(r, 13).toLowerCase();
    const st = { w: cell(r, 8), r: cell(r, 9) };
    if (unitCell === 'kg' || unitCell === 'bw') st.u = unitCell;
    else if (/^bw$/i.test(st.w)) { st.u = 'bw'; st.w = ''; }
    if (wuNo) ex.warm[+wuNo[1] - 1] = { ...st, wu: true };
    else if (setNo) ex.sets[setNo - 1] = st;
    if (cell(r, 10)) ex.notes = cell(r, 10);
    if (/^true$/i.test(cell(r, 15))) ex.skipped = true;
  }
  const out = [];
  for (const s of map.values()) {
    s.exercises = splitCombined(s.exercises.filter(Boolean).map(({ warm, ...e }) => ({
      ...e,
      sets: [
        ...[...warm].map((x) => x || { w: '', r: '', wu: true }),
        ...[...e.sets].map((x) => x || { w: '', r: '' }),
      ],
    }))).map((e) => (e.sets ? { ...e, sets: e.sets.map(splitDrop) } : e));
    normalizeGroups(s.exercises);
    out.push(s);
  }
  return sortSessions(out);
}

const toCell = (v) => {
  const s = (v == null ? '' : String(v)).trim();
  return /^-?\d+(\.\d+)?$/.test(s) ? Number(s) : s;
};

export function sessionToRows(s, stamp = new Date().toISOString()) {
  const base = [s.date, s.slot, s.type || ''];
  const loc = isLiftType(s.type) ? (s.location || DEFAULT_LOCATION) : (s.location || '');
  const rows = [[...base, toCell(s.miles), '', '', '', '', '', '', s.notes || '', stamp, loc, '', s.done ? (s.short ? 'Shortened' : true) : '']];
  const labels = groupLabels(s.exercises);
  const nameOf = (e, i) => (labels[i] ? `${labels[i]}. ${cleanName(e.name)}` : cleanName(e.name));
  s.exercises.forEach((e, i) => {
    if (isStation(e)) {
      rows.push([
        ...base, '', i + 1, nameOf(e, i), cleanName(e.variation),
        'Interval', e.time || '', toCell(e.w), e.notes || '', stamp, loc, 'Interval', '', e.skipped ? true : '',
      ]);
      return;
    }
    if (isCardio(e)) {
      rows.push([
        ...base, '', i + 1, nameOf(e, i), cleanName(e.variation),
        'Cardio', e.min ? `${e.min} min` : '', e.mi ? `${e.mi} mi` : '',
        e.notes || '', stamp, loc, 'Cardio', '', e.skipped ? true : '',
      ]);
      return;
    }
    const sets = e.sets.length ? e.sets : [null];
    let wn = 0, sn = 0;
    sets.forEach((st, j) => {
      const label = !st ? '' : st.wu ? `W${++wn}` : ++sn;
      if (st && !st.wu && realDrops(st).length) st = { ...st, ...dropCells(st) };
      rows.push([
        ...base, '', i + 1, nameOf(e, i), cleanName(e.variation),
        label, st ? toCell(st.w) : '', st ? toCell(st.r) : '',
        j === 0 ? e.notes || '' : '', stamp, loc,
        st ? ({ kg: 'kg', bw: 'BW' }[unitOf(st)] || 'lb') : '',
        '', e.skipped ? true : '',
      ]);
    });
  });
  return rows;
}

export function sortSessions(list) {
  return list.sort((a, b) => (a.date === b.date ? a.slot.localeCompare(b.slot) : a.date.localeCompare(b.date)));
}

// ---------- Numbers and comparisons ----------

// One cell can hold "60;65" (ramp sets packed in one cell). Pair weights with reps by position.
// Units: 'lb' (default), 'kg', 'bw' (bodyweight). Old rows wrote "BW" as the weight.
export const KG_TO_LB = 2.20462;
export function unitOf(set) {
  if (!set) return 'lb';
  const u = String(set.u || '').trim().toLowerCase();
  if (u === 'kg' || u === 'bw') return u;
  if (/^bw$/i.test(String(set.w || '').trim())) return 'bw';
  return 'lb';
}

// Weights are compared in pounds; kg gets converted.
export function pairs(set) {
  const u = unitOf(set);
  const ws = String(set.w || '').split(';').map((x) => x.trim());
  const rs = String(set.r || '').split(';').map((x) => x.trim());
  const n = Math.max(ws.length, rs.length);
  const out = [];
  for (let i = 0; i < n; i++) {
    let w = ws[i] ?? ws[ws.length - 1] ?? '';
    const r = rs[i] ?? '';
    if (u === 'bw' && /^bw$/i.test(w)) w = '';
    if (w === '' && r === '' ) continue;
    const raw = u === 'bw' ? (w === '' ? 0 : parseWeight(w)) : parseWeight(w);
    out.push({ w: u === 'kg' ? raw * KG_TO_LB : raw, raw, u, r: parseReps(r), bw: u === 'bw' });
  }
  for (const d of realDrops(set)) {
    const w = blank(d.w) ? String(set.w ?? '') : String(d.w);
    const raw = u === 'bw' ? (blank(w) || /^bw$/i.test(w) ? 0 : parseWeight(w)) : parseWeight(w);
    out.push({ w: u === 'kg' ? raw * KG_TO_LB : raw, raw, u, r: parseReps(d.r), bw: u === 'bw', drop: true });
  }
  return out;
}

const unitLabel = (u) => (u === 'kg' ? 'kg' : 'lbs');

// "70 lbs × 10", "16 kg × 12", "BW × 10", "BW +25 lbs × 8"
export function fmtTop(p) {
  if (!p) return '';
  const r = isNaN(p.r) ? '' : ` × ${fmtNum(p.r)}`;
  if (p.bw) return `BW${p.raw ? ` +${fmtNum(p.raw)} lbs` : ''}${r}`;
  if (isNaN(p.raw)) return r ? `${fmtNum(p.r)} reps` : '';
  return `${fmtNum(p.raw)} ${unitLabel(p.u)}${r}`;
}

export function parseWeight(s) {
  s = String(s || '').trim();
  if (!s) return NaN;
  if (/^bw$/i.test(s) || /^bar$/i.test(s)) return /^bar$/i.test(s) ? 45 : 0;
  return parseFloat(s);
}

export function parseReps(s) {
  s = String(s || '').trim();
  const t = /^(\d+):(\d{2})$/.exec(s);
  if (t && +t[1] < 3) return +t[1] * 60 + +t[2]; // 1:10 hold -> 70 seconds
  if (/^:\d{2}$/.test(s)) return +s.slice(1);
  return parseFloat(s);
}

// The heaviest pair in a set (ties broken by reps).
export function bestPair(set) {
  let best = null;
  for (const p of pairs(set)) {
    if (p.drop || (isNaN(p.w) && isNaN(p.r))) continue;
    if (!best || (p.w || 0) > (best.w || 0) || ((p.w || 0) === (best.w || 0) && (p.r || 0) > (best.r || 0))) best = p;
  }
  return best;
}

export function topSet(ex) {
  let best = null;
  for (const s of working(ex)) {
    const p = bestPair(s);
    if (!p) continue;
    if (!best || (p.w || 0) > (best.w || 0) || ((p.w || 0) === (best.w || 0) && (p.r || 0) > (best.r || 0))) best = p;
  }
  return best;
}

export function volume(ex) {
  let v = 0;
  for (const s of working(ex)) for (const p of pairs(s)) if (!isNaN(p.w) && !isNaN(p.r)) v += (p.w || 0) * p.r;
  return v;
}

export function hasData(ex) {
  return (ex.sets || []).some((s) => String(s.w || '').trim() || String(s.r || '').trim());
}

// 'up' | 'same' | 'down' | null
export function compareSets(cur, prev) {
  if (!cur || !prev) return null;
  const a = bestPair(cur);
  const b = bestPair(prev);
  if (!a || !b || isNaN(a.w) && isNaN(a.r)) return null;
  const aw = a.w || 0, bw = b.w || 0, ar = a.r || 0, br = b.r || 0;
  if (String(cur.w).trim() === '' && String(cur.r).trim() === '') return null;
  if (aw > bw) return 'up';
  if (aw < bw) return 'down';
  if (isNaN(a.r) || String(cur.r).trim() === '') return null;
  if (ar > br) return 'up';
  if (ar < br) return 'down';
  return 'same';
}

export function fmtSet(s) {
  if (!s) return '';
  const u = unitOf(s);
  let w = String(s.w || '').trim();
  const r = String(s.r || '').trim();
  if (u === 'bw' && /^bw$/i.test(w)) w = '';
  if (!w && !r && u !== 'bw') return '';
  if (!w && !r) return '';
  const wt = u === 'bw' ? `BW${w ? ` +${w} lbs` : ''}` : w ? `${w} ${unitLabel(u)}` : '';
  const tail = realDrops(s).map((d) => (blank(d.w) || String(d.w).trim() === w ? ` +${String(d.r).trim()}` : ` ↓ ${String(d.w).trim()}${blank(d.r) ? '' : ` × ${String(d.r).trim()}`}`)).join('');
  if (!r) return wt + tail;
  if (!wt) return `${r} reps` + tail;
  return `${wt} × ${r}` + tail;
}

export function fmtNum(n) {
  if (n == null || isNaN(n)) return '';
  return Number.isInteger(n) ? String(n) : String(Math.round(n * 10) / 10);
}

// ---------- History index ----------

export class History {
  constructor(sessions) {
    // newest first. Exercises marked "skipped this session" are left out of
    // history entirely (last time, PRs, overload), but kept for copying.
    this.raw = [...sessions].sort((a, b) => (a.date === b.date ? b.slot.localeCompare(a.slot) : b.date.localeCompare(a.date)));
    this.sessions = this.raw.map((s) => (s.exercises.some((e) => e.skipped) ? { ...s, exercises: s.exercises.filter((e) => !e.skipped) } : s));
  }

  // The full session (skipped exercises included), for "copy this day".
  original(date, slot) {
    // The app's copy of a day wins over the Training Plan's (that's what the app shows).
    const all = this.raw.filter((s) => s.date === date && s.slot === slot && s.exercises.length);
    return all.find((s) => s.source === 'app') || all[0] || null;
  }

  *entries(name, before) {
    const k = exKey(name);
    for (const s of this.sessions) {
      if (before && s.date >= before) continue;
      for (const e of s.exercises) if (exKey(e.name) === k && hasData(e)) yield { session: s, ex: e };
    }
  }

  // Sessions without a location (all of Training Plan) count as the home gym.
  static loc(session) {
    return locKey(session.location);
  }

  // Same exercise + variation. Machines must also match the location;
  // barbell, dumbbell and bodyweight match at any gym.
  last(name, variation, before, location) {
    // Same lift: exact name + variation, or the same lift written another way
    // ("Overhead tricep extension / Cable OH" = "Tricep extension / Overhead cable").
    const mk = movementKey(name, variation);
    const portable = isPortable(variation);
    const l = locKey(location);
    let cut = null; // newest entry, if it's from a shortened workout
    for (const s of this.sessions) {
      if (before && s.date >= before) continue;
      if (!portable && location !== undefined && History.loc(s) !== l) continue;
      const e = s.exercises.find((x) => hasData(x) && !isCardio(x) && movementKey(x.name, x.variation) === mk);
      if (!e) continue;
      if (s.short) { if (!cut || loggedCount(e) > loggedCount(cut.ex)) cut = { session: s, ex: e }; continue; }
      // Cut to fewer sets that day: compare against the last time it was done in full.
      if (cut && loggedCount(e) <= loggedCount(cut.ex)) return cut;
      return { session: s, ex: e, ...(cut ? { cut } : {}) };
    }
    return cut;
  }

  // What "Copy last" copies. The last full workout, except that exercises done in full on
  // a later shortened day come from that day (its machine and set count). Exercises cut
  // that day stay as they were in the full workout. parts says what came from where.
  copySource(type, before) {
    const base = this.lastOfType(type, before);
    if (!base) return null;
    const full = this.original(base.date, base.slot) || base;
    const list = full.exercises.map((e) => ({ e, date: full.date }));
    const n = normType(type);
    const later = full.short ? [] : this.sessions.filter((s) => s.short && normType(s.type) === n && s.date > full.date
      && (!before || s.date < before) && History.loc(s) === History.loc(full)).reverse(); // oldest first
    for (const s of later) {
      const used = new Set();
      const slotFor = (e) => {
        const free = (x) => !used.has(x);
        return list.find((x) => free(x) && movementKey(x.e.name, x.e.variation) === movementKey(e.name, e.variation))
          || list.find((x) => free(x) && exKey(x.e.name) === exKey(e.name) && !s.exercises.some((y) => movementKey(y.name, y.variation) === movementKey(x.e.name, x.e.variation)));
      };
      for (const e of s.exercises) {
        const done = isStation(e) || (isCardio(e) ? !!(e.min || e.mi) : loggedCount(e) > 0);
        const at = slotFor(e);
        if (at) used.add(at);
        if (!done) continue;
        const { group, ...rest } = e;
        if (!at) { const x = { e: rest, date: s.date }; list.push(x); used.add(x); } // added that day
        else if (loggedCount(e) >= loggedCount(at.e)) { at.e = { ...rest, ...(at.e.group ? { group: at.e.group } : {}) }; at.date = s.date; }
      }
    }
    const parts = [...new Set(list.map((x) => x.date))].sort().reverse()
      .map((date) => ({ date, names: list.filter((x) => x.date === date).map((x) => cleanName(x.e.name)) }));
    return { ...full, exercises: list.map((x) => x.e), parts };
  }

  lastAny(name, before) {
    for (const it of this.entries(name, before)) return it;
    return null;
  }

  // Every variation you've used for an exercise (per location for machines), most recent first.
  variations(name, before) {
    const seen = new Map();
    for (const it of this.entries(name, before)) {
      const portable = isPortable(it.ex.variation);
      const loc = History.loc(it.session);
      const k = varKey(it.ex.variation) + '|' + (portable ? '*' : loc);
      if (!seen.has(k)) seen.set(k, { variation: cleanName(it.ex.variation), location: it.session.location || DEFAULT_LOCATION, portable, date: it.session.date, top: topSet(it.ex), ex: it.ex, count: 0 });
      seen.get(k).count++;
    }
    return [...seen.values()];
  }

  locations() {
    const m = new Map([[locKey(DEFAULT_LOCATION), DEFAULT_LOCATION]]);
    for (const s of this.sessions) if (s.location && !m.has(locKey(s.location))) m.set(locKey(s.location), s.location.trim());
    return [...m.values()];
  }

  // Heaviest working set ever on this lift (any of its names).
  best(name, variation, location, before) {
    const rec = this.records(name, variation, location, before);
    if (!rec) return null;
    const t = rec.reduce((m, x) => (x.w > m.w || (x.w === m.w && x.r > m.r) ? x : m), rec[0]);
    return { top: { w: t.w, r: t.r, raw: t.raw, u: t.u, bw: t.bw }, date: t.date };
  }

  // Every working set ever logged for this lift (any of its names), for PRs.
  // Machines only count at the same gym; free weights count anywhere.
  records(name, variation, location, before) {
    const mk = movementKey(name, variation);
    const checkLoc = location !== undefined && !isPortable(variation);
    const sets = [];
    for (const s of this.sessions) {
      if (before && s.date >= before) continue;
      if (checkLoc && History.loc(s) !== locKey(location)) continue;
      for (const e of s.exercises) {
        if (movementKey(e.name, e.variation) !== mk) continue;
        for (const st of working(e)) for (const p of pairs(st)) {
          if (p.drop || isNaN(p.r) || !(p.r > 0) || isNaN(p.w)) continue;
          sets.push({ w: p.w || 0, r: p.r, u: p.u, raw: p.raw, bw: p.bw, date: s.date });
        }
      }
    }
    return sets.length ? sets : null;
  }

  // Most recent interval station with this name: one with a time if any, else the latest planned.
  // nth: which repeat of this station (Hyrox has 8 runs: run 3 compares to run 3).
  lastStation(name, before, nth = 0) {
    const k = exKey(name);
    let planned = null, weighed = null; // weights carry over, so a weight alone doesn't mean it was timed
    for (const s of this.sessions) {
      if (before && s.date >= before) continue;
      const same = s.exercises.filter((e) => isStation(e) && exKey(e.name) === k);
      if (!same.length) continue;
      const e = same[Math.min(nth, same.length - 1)];
      if (e.time) return { session: s, ex: e };
      if (e.w && !weighed) weighed = { session: s, ex: e };
      if (!planned) planned = { session: s, ex: e };
    }
    return weighed || planned;
  }

  // Most recent cardio entry with this name that has minutes or miles.
  lastCardio(name, before) {
    const k = exKey(name);
    for (const s of this.sessions) {
      if (before && s.date >= before) continue;
      for (const e of s.exercises) if (exKey(e.name) === k && isCardio(e) && (e.min || e.mi)) return { session: s, ex: e };
    }
    return null;
  }

  // The workout to copy: the last full one. A shortened one only if there's nothing else.
  lastOfType(type, before) {
    const n = normType(type);
    let short = null;
    for (const s of this.sessions) {
      if (before && s.date >= before) continue;
      if (normType(s.type) !== n || !s.exercises.some((e) => hasData(e) || isStation(e))) continue;
      if (!s.short) return s;
      if (!short) short = s;
    }
    return short;
  }

  // Autocomplete lists
  exerciseNames() {
    const m = new Map();
    for (const s of this.sessions) for (const e of s.exercises) {
      const k = exKey(e.name);
      if (k && !m.has(k)) m.set(k, cleanName(e.name).replace(/^[A-Za-z]\d+\.\s*/, ''));
    }
    return [...m.values()].sort((a, b) => a.localeCompare(b));
  }

  variationNames(name) {
    const k = exKey(name);
    const m = new Map();
    for (const s of this.sessions) for (const e of s.exercises) {
      if (k && exKey(e.name) !== k) continue;
      const v = varKey(e.variation);
      if (v && !m.has(v)) m.set(v, cleanName(e.variation));
    }
    return [...m.values()];
  }

  // { norm: { label, count, last } } across all history, newest label wins.
  typeStats(since) {
    const m = new Map();
    for (const s of this.sessions) {
      const n = normType(s.type);
      if (!n) continue;
      if (!m.has(n)) m.set(n, { norm: n, label: displayType(s.type), count: 0, recent: 0, last: s.date });
      const t = m.get(n);
      t.count++;
      if (!since || s.date >= since) t.recent++;
    }
    return m;
  }

  types() {
    return [...this.typeStats().values()].map((t) => t.label);
  }
}

// Copy a session's structure (exercises, variations, set count) with empty values.
export function cloneStructure(src, date, slot, type, location) {
  return {
    id: `app:${date}:${slot}`,
    source: 'app',
    date,
    slot,
    type: type || src.type,
    location: location || '',
    done: false,
    miles: '',
    notes: '',
    exercises: normalizeGroups(src.exercises
      .filter((e) => cleanName(e.name))
      .map((e) => (isStation(e) ? {
        name: cleanName(e.name), variation: cleanName(e.variation), notes: '', kind: 'interval', time: '', w: e.w || '', sets: [], // weight carries over until changed
        ...(e.group ? { group: e.group } : {}),
      } : isCardio(e) || (isCardioName(e.name) && !hasData(e)) ? {
        name: cleanName(e.name), variation: cleanName(e.variation), notes: '', kind: 'cardio', min: '', mi: '', sets: [],
        ...(e.group ? { group: e.group } : {}),
      } : {
        ...(e.group ? { group: e.group } : {}),
        name: cleanName(e.name),
        variation: cleanName(e.variation),
        notes: '',
        sets: [
          ...warmups(e).map((x) => ({ w: '', r: '', wu: true, ...(unitOf(x) !== 'lb' ? { u: unitOf(x) } : {}) })),
          ...Array.from({ length: Math.max(working(e).length, 1) }, (_, k) => {
            const u = unitOf(working(e)[k] || working(e)[0]);
            return { w: '', r: '', ...(u !== 'lb' ? { u } : {}) };
          }),
        ],
      }))),
  };
}

// ---------- type picker ordering ----------

export const CORE_TYPES = ['Strength: Push', 'Strength: Pull', 'Strength: Legs', 'Strength: Full Body', 'Interval Training: Hyrox', 'Surf', 'Run', 'Rest', 'Golf', 'Yoga', 'Walk', 'Hike'];

// Core types ordered by use in the last 90 days, then by most recent use.
// Everything else in your history goes to "older", newest first.
export function orderedTypes(history, today) {
  const d = new Date(today + 'T12:00:00');
  d.setDate(d.getDate() - 90);
  const since = d.toISOString().slice(0, 10);
  const stats = history.typeStats(since);
  const coreNorms = new Set(CORE_TYPES.map(normType));
  const core = CORE_TYPES.map((label, i) => {
    const st = stats.get(normType(label));
    return { label, recent: st ? st.recent : 0, last: st ? st.last : '', i };
  }).sort((a, b) => b.recent - a.recent || b.last.localeCompare(a.last) || a.i - b.i).map((x) => x.label);
  const older = [...stats.values()]
    .filter((t) => !coreNorms.has(t.norm) && t.label.length <= 30)
    .sort((a, b) => b.last.localeCompare(a.last))
    .map((t) => t.label);
  return { core, older };
}

// What a past session did differently from a reference session, for the
// "older days" list: swapped machines, added or dropped exercises, location.
export function sessionDiff(s, ref) {
  const out = [];
  if (ref && locKey(s.location) !== locKey(ref.location)) out.push(`@ ${s.location || DEFAULT_LOCATION}`);
  const refMap = new Map((ref ? ref.exercises : []).map((e) => [exKey(e.name), e]));
  const seen = new Set();
  for (const e of s.exercises) {
    const k = exKey(e.name);
    seen.add(k);
    const r = refMap.get(k);
    const short = cleanName(e.name).replace(/^[A-Za-z]\d+\.\s*/, '');
    if (!r) out.push(`+ ${short}${e.variation ? ` (${cleanName(e.variation)})` : ''}`);
    else if (varKey(r.variation) !== varKey(e.variation)) out.push(`${short}: ${cleanName(e.variation) || 'no variation'}`);
  }
  for (const [k, r] of refMap) if (!seen.has(k)) out.push(`− ${cleanName(r.name).replace(/^[A-Za-z]\d+\.\s*/, '')}`);
  return out;
}

// ---------- progressive overload ----------
// Working sets only (warm-ups never count). Compared with the last time on
// this exercise and setup. Reached when every set from last time is logged
// (or more) and at least one of these is true:
//   heavier:  a set used more weight, with no more than 2 fewer reps
//   reps:     a set did more reps at the same weight
//   sets:     more working sets than last time
// Guard: total working volume can't drop more than 10%, so one heavy single
// followed by a collapse doesn't count.
export const PO_REP_SLACK = 2;
export const PO_VOLUME_FLOOR = 0.9;

const loggedSet = (s) => { const p = bestPair(s); return p && !isNaN(p.r) && p.r > 0 ? p : null; };

const loggedCount = (e) => (e.skipped || isCardio(e) ? 0 : working(e).filter(loggedSet).length);

// Does this lifting day look cut short? Compares it to its own plan and to the last
// full day of the same type. Returns { cut: [names not done], sets, refSets } or null.
// One missed finisher on an otherwise full day doesn't count as short.
export const SHORT_SETS = 0.9; // under 90% of last time's sets, or 2+ exercises not done
export function looksShort(s, ref) {
  if (!isLiftType(s.type)) return null;
  const nSets = loggedCount;
  const did = (e) => !e.skipped && (isCardio(e) ? !!(e.min || e.mi) : nSets(e) > 0);
  const total = (x) => x.exercises.reduce((n, e) => n + nSets(e), 0);
  const list = s.exercises.filter((e) => cleanName(e.name));
  const sets = total(s), refSets = ref ? total(ref) : 0;
  if (!sets) return null; // nothing lifted yet
  const cut = list.filter((e) => !did(e)).map((e) => cleanName(e.name));
  return cut.length >= 2 || sets < refSets * SHORT_SETS ? { cut, sets, refSets } : null;
}

export function overloadStatus(cur, prev) {
  const B = prev ? working(prev).map(loggedSet).filter(Boolean) : [];
  if (!B.length) return { state: 'none' };
  const A = working(cur).map(loggedSet).filter(Boolean);
  const heavier = [], moreReps = [];
  for (let i = 0; i < Math.min(A.length, B.length); i++) {
    const a = A[i], b = B[i], aw = a.w || 0, bw = b.w || 0;
    if (aw > bw + 0.01 && a.r >= b.r - PO_REP_SLACK) heavier.push(i + 1);
    else if (Math.abs(aw - bw) <= 0.01 && a.r > b.r) moreReps.push(i + 1);
  }
  const extra = Math.max(0, A.length - B.length);
  const reasons = [];
  if (heavier.length) reasons.push(`heavier on set${heavier.length > 1 ? 's' : ''} ${heavier.join(', ')}`);
  if (moreReps.length) reasons.push(`more reps on set${moreReps.length > 1 ? 's' : ''} ${moreReps.join(', ')}`);
  if (extra) reasons.push(`+${extra} set${extra > 1 ? 's' : ''}`);
  const vol = (L) => L.reduce((t, p) => t + (p.w || 0) * p.r, 0);
  const va = vol(A), vb = vol(B);
  const left = Math.max(0, B.length - A.length);
  if (left) return { state: reasons.length ? 'ontrack' : 'pending', reasons, left, last: B };
  if (!reasons.length) return { state: 'missed', reasons, last: B };
  // Bodyweight lifts only know the added weight, so their volume means nothing here.
  const bodyweight = A.every((p) => p.bw) && B.every((p) => p.bw);
  if (!bodyweight && vb > 0 && va < vb * PO_VOLUME_FLOOR) return { state: 'missed', reasons, volumeDrop: Math.round((1 - va / vb) * 100), last: B };
  return { state: 'reached', reasons, last: B };
}

// PR against all history (not just last time). Either:
//   weight: heavier than any working set ever on this lift
//   reps:   more reps than ever at this weight or heavier
// Returns null when it isn't a PR, or when there's no history to beat.
export function prOf(set, records) {
  if (!records || !set || set.wu) return null;
  if (!String(set.r || '').trim()) return null;
  const p = bestPair(set);
  if (!p || isNaN(p.r) || !(p.r > 0) || isNaN(p.w)) return null;
  const w = p.w || 0;
  const heaviest = records.reduce((m, x) => (x.w > m.w + 0.01 || (Math.abs(x.w - m.w) <= 0.01 && x.r > m.r) ? x : m), records[0]);
  if (w > heaviest.w + 0.01) return { kind: 'weight', prev: heaviest };
  const atOrAbove = records.filter((x) => x.w >= w - 0.01);
  const most = atOrAbove.reduce((m, x) => (!m || x.r > m.r ? x : m), null);
  if (most && p.r > most.r) return { kind: 'reps', prev: most };
  return null;
}

// ---------- insights ----------
// Today's logged working sets vs the same sets last time (set 1 vs set 1...).
// Mid-workout that means "so far"; extra sets today count in full.
// Overall = weight x reps combined (volume load). For bodyweight-only work
// (no added weight either day) it falls back to total reps.
export function insightStats(cur, prev) {
  const A = working(cur).map(loggedSet).filter(Boolean);
  const Ball = prev ? working(prev).map(loggedSet).filter(Boolean) : [];
  const B = Ball.slice(0, A.length);
  const sum = (L, f) => L.reduce((t, p) => t + f(p), 0);
  const pct = (a, b) => (b > 0 ? ((a - b) / b) * 100 : null);
  const avgW = (L) => (L.length ? sum(L, (p) => p.w || 0) / L.length : 0);
  const out = {
    logged: A.length, lastSets: Ball.length,
    reps: { cur: sum(A, (p) => p.r), last: sum(B, (p) => p.r) },
    weight: { cur: avgW(A), last: avgW(B) },
    volume: { cur: sum(A, (p) => (p.w || 0) * p.r), last: sum(B, (p) => (p.w || 0) * p.r) },
  };
  for (const k of ['reps', 'weight', 'volume']) { out[k].delta = out[k].cur - out[k].last; out[k].pct = pct(out[k].cur, out[k].last); }
  // Bodyweight: the number is weight added on top, so a percentage of it (or of weight x
  // reps) is misleading. Same added weight compares reps; otherwise show the change itself.
  const bodyweight = A.length > 0 && A.every((p) => p.bw) && B.every((p) => p.bw);
  const zero = out.volume.cur === 0 && out.volume.last === 0;
  out.basis = bodyweight && Math.abs(out.weight.delta) > 0.01 && B.length ? 'added' : bodyweight || zero ? 'reps' : 'volume';
  out.bodyweight = bodyweight;
  out.overall = A.length && B.length && out.basis !== 'added' ? out[out.basis].pct : null;
  return out;
}

// ---------- Garmin ----------
// One row per activity in the Garmin tab (written by garmin/sync.py on the server Mac).
const GARMIN_COLS = ['id', 'date', 'start', 'slot', 'kind', 'garminType', 'name', 'location', 'minutes', 'moving',
  'miles', 'yards', 'pace', 'calories', 'avgHR', 'maxHR', 'z1', 'z2', 'z3', 'z4', 'z5', 'aerobic', 'anaerobic', 'load', 'label', 'waves', 'synced', 'laps'];
export function parseGarminRows(rows) {
  return rows.filter((r) => r && /^\d{4}-\d{2}-\d{2}$/.test(String(r[1] || ''))).map((r) => {
    const a = {};
    GARMIN_COLS.forEach((k, i) => { a[k] = r[i] === undefined ? '' : r[i]; });
    for (const k of ['minutes', 'moving', 'miles', 'yards', 'calories', 'avgHR', 'maxHR', 'z1', 'z2', 'z3', 'z4', 'z5', 'aerobic', 'anaerobic', 'load', 'waves']) {
      a[k] = a[k] === '' ? null : Number(a[k]);
    }
    a.id = String(a.id);
    // "2:05|152|170; ..." = time, average HR, max HR per lap-button press
    a.laps = String(a.laps || '').includes('|') ? String(a.laps).split(';').map((x) => {
      const [time, avg, max] = x.trim().split('|');
      return { time, avg: Number(avg) || null, max: Number(max) || null };
    }) : [];
    return a;
  });
}

export function fmtMinutes(m) {
  if (m == null || isNaN(m)) return '';
  const t = Math.round(m);
  return t >= 60 ? `${Math.floor(t / 60)}h ${String(t % 60).padStart(2, '0')}m` : `${t} min`;
}
