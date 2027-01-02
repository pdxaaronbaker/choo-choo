import { looksShort, parseTrainingPlan, parseAppRows, parseGarminRows, fmtMinutes, splitCombined, splitDrop, dropCells, sessionToRows, History, compareSets, topSet, cloneStructure, normType, exKey, parseDateLabel, displayType, isLiftType, isPortable, orderedTypes, sessionDiff, DEFAULT_LOCATION, splitWarmups, warmups, working, fmtSet, fmtTop, unitOf, varKey, overloadStatus, prOf, movementKey, insightStats, isCardioName, normalizeGroups, splitGroup, groupLabels } from '../js/core.js?v=4';
import { demoSourceRows } from '../js/demo.js';

let fails = 0;
const eq = (a, b, msg) => { const ok = JSON.stringify(a) === JSON.stringify(b); if (!ok) { fails++; print('FAIL ' + msg + ': got ' + JSON.stringify(a) + ' want ' + JSON.stringify(b)); } else print('ok   ' + msg); };

eq(parseDateLabel('February 09, 2026'), '2026-02-09', 'date label');
eq(normType('PM: '.slice(4) || 'Push Day'), 'push', 'normType push day');
eq(normType('Leg Day'), 'legs', 'leg day -> legs');
eq(exKey('A1. Seated low-row '), 'seated low-row', 'superset prefix stripped');

// Real rows copied from the sheet (Feb 11-12, 2026), including Dead hang 1:10 and a "Burn drop" text cell
const real = [
 ["Day","Workout Type","","Progressive Overload Tracking"],
 ["Wednesday","February 11, 2026","Miles","Exercise Description","Variation","","Set 1","Set 2","Set 3","Set 4","Set 5"],
 ["","AM: Legs","","Calf Raises","Standing","Weight","187","220","231","231","231"],
 ["","PM: ","","","","Reps","15","12","11","10","10"],
 ["","","","Abductor / Adductor machine","Gym 80","Weight","","","143;231"],
 ["","","","","","Reps","","","12;14"],
 ["","","","","","Weight"],["","","","","","Reps"],
 ["Thursday","February 12, 2026","Miles","Exercise Description","Variation","","Set 1","Set 2","Set 3","Set 4","Set 5"],
 ["","AM: ","","Tricep Burnouts","Cable rope ","Weight","50","55","55","Burn drop"],
 ["","PM: Push Day","","","","Reps","15","12","10"],
 ["","","","Dead hang","","Weight","BW","BW","BW"],
 ["","","","","","Reps","1:10",":30",":30"],
 ["","","","Sauna + Cold Plunge","","Weight"],["","","","","","Reps"],
 ["","Total Mileage","0"],[]
];
const rs = parseTrainingPlan(real);
eq(rs.map(s => `${s.date} ${s.slot} ${s.type} ${s.exercises.length}`), ['2026-02-11 AM Strength: Legs 3', '2026-02-12 PM Strength: Push 3'], 'real rows: sessions and slot ownership');
eq([rs[0].exercises[1].sets, rs[0].exercises[2].sets], [[{ w: '143', r: '12' }], [{ w: '231', r: '14' }]], 'empty leading sets dropped (combined lift splits in two)');
eq(rs[1].exercises[0].variation, 'Cable rope', 'variation trimmed');
eq(rs[1].exercises[2].sets.length, 0, 'sauna has no sets');
eq([topSet(rs[1].exercises[1]).r, topSet(rs[1].exercises[1]).bw], [70, true], 'dead hang 1:10 = 70s, bodyweight');

// Demo data, same parser
const sessions = parseTrainingPlan(demoSourceRows());
const lifts = sessions.filter(s => s.exercises.length);
eq(lifts.length > 10, true, 'demo parsed lift sessions: ' + lifts.length);
const pushB = lifts.find(s => s.type === 'Strength: Push' && s.slot === 'PM');
eq(!!pushB, true, 'PM push assigned to PM slot');

const h = new History(sessions);
const last = h.last('compound chest', 'incline db', '2999-01-01');
eq(last.ex.variation, 'Incline DB', 'last by variation (case-insensitive)');
const lastBench = h.last('Compound Chest', 'Barbell bench', '2999-01-01');
eq(topSet(lastBench.ex).w, 225, 'top set bench 225 (0;135;185 ramp ignored)');
eq(h.variations('Compound Chest').map(v => v.variation).sort(), ['Barbell bench', 'Incline DB'], 'variations listed');
eq([h.lastAny('Seated low-row').ex.name, h.lastAny('Seated low-row').ex.group], ['Seated low-row', 'A'], 'superset label moves into group, name is plain');
eq(h.lastOfType('Strength: Push', '2999-01-01').type, 'Strength: Push', 'lastOfType matches old "push day" rows');

eq(compareSets({ w: '80', r: '6' }, { w: '75', r: '8' }), 'up', 'heavier = up');
eq(compareSets({ w: '75', r: '9' }, { w: '75', r: '8' }), 'up', 'more reps same weight = up');
eq(compareSets({ w: '75', r: '8' }, { w: '75', r: '8' }), 'same', 'same');
eq(compareSets({ w: '70', r: '12' }, { w: '75', r: '8' }), 'down', 'lighter = down');
eq(compareSets({ w: '75', r: '' }, { w: '75', r: '8' }), null, 'no reps yet = no verdict');
eq(compareSets({ w: 'BW', r: '15' }, { w: 'BW', r: '11' }), 'up', 'bodyweight reps');

// Round trip through the Claude Testing row format
const clone = cloneStructure(pushB, '2027-01-05', 'AM', 'Strength: Push', 'Hotel');
eq(clone.exercises[0].sets.map(x => !!x.wu), [true, true, false, false, false, false], 'clone keeps 2 warm-ups + 4 working');
clone.exercises[0].sets = [{ w: '0', r: '10', wu: true }, { w: '45', r: '8', wu: true }, { w: '80', r: '6' }, { w: '', r: '' }];
clone.exercises[0].notes = 'felt good';
clone.miles = '2';
const rows = sessionToRows(clone, 'T');
// simulate the sheet returning formatted strings
const back = parseAppRows(rows.map(r => r.map(v => String(v))));
eq(back.length, 1, 'round trip one session');
eq(back[0].exercises.length, clone.exercises.length, 'round trip exercise count');
eq(back[0].exercises[0].sets.slice(0, 3), [{ w: '0', r: '10', wu: true }, { w: '45', r: '8', wu: true }, { w: '80', r: '6' }], 'round trip warm-ups + working');
eq(rows.filter(r => r[5] === 'Compound Chest').map(r => r[7]), ['W1', 'W2', 1, 2], 'Set column: W1, W2, 1, 2');
eq(back[0].exercises[0].notes, 'felt good', 'round trip notes');
eq([back[0].type, back[0].miles, back[0].location], ['Strength: Push', '2', 'Hotel'], 'round trip type + miles + location');
eq(back[0].exercises[0].sets.length, clone.exercises[0].sets.length, 'empty planned sets survive');


// ----- types -----
eq(['push day', 'Push', 'Strength: Push', 'strength - push'].map(normType), ['push', 'push', 'push', 'push'], 'push spellings match');
eq(['Push day', 'Legs', 'Arms + mobility', 'Surf?', 'surf', 'Run', 'hyrox', 'Golf'].map(displayType),
   ['Strength: Push', 'Strength: Legs', 'Strength: Arms + Mobility', 'Surf', 'Surf', 'Run', 'Interval Training: Hyrox', 'Golf'], 'display types');
eq([isLiftType('Surf?'), isLiftType('Rest'), isLiftType('Strength: Arms'), isLiftType('hyrox')], [false, false, true, false], 'lift detection');
const now = new Date(); const todayStr = now.getFullYear() + '-' + String(now.getMonth() + 1).padStart(2, '0') + '-' + String(now.getDate()).padStart(2, '0');
const ord = orderedTypes(new History(sessions), todayStr);
eq(ord.core[0], 'Surf', 'most used type first (demo has the most surf days): ' + ord.core.join(', '));
eq(ord.core.indexOf('Golf') > ord.core.indexOf('Strength: Legs') && ord.core.indexOf('Yoga') > ord.core.indexOf('Run'), true, 'unused core types sink to the end');
eq(ord.older.includes('Surf') || ord.older.includes('Strength: Push'), false, 'core types not repeated in older list');

// ----- location rules -----
eq([isPortable('Incline DB'), isPortable('Barbell bench'), isPortable(''), isPortable('Hammer strength incline'), isPortable('Cable rope'), isPortable('Smith machine'), isPortable('Arsenal plate')],
   [true, true, true, false, false, false, false], 'portable vs machine');
const hotel = { id: 'x', source: 'app', date: '2999-01-01', slot: 'AM', type: 'Strength: Push', location: 'Hotel', exercises: [
  { name: 'Chest flye', variation: 'Arsenal plate', sets: [{ w: '50', r: '10' }] },
  { name: 'Compound Chest', variation: 'Incline DB', sets: [{ w: '50', r: '10' }] } ] };
const h2 = new History([...sessions, hotel]);
eq(h2.last('Chest flye', 'Arsenal plate', '3000-01-01', DEFAULT_LOCATION).ex.sets[0].w !== '50', true, 'home machine ignores hotel entry');
eq(h2.last('Chest flye', 'Arsenal plate', '3000-01-01', 'Hotel').ex.sets[0].w, '50', 'hotel machine uses hotel entry');
eq(h2.last('Compound Chest', 'Incline DB', '3000-01-01', DEFAULT_LOCATION).session.location, 'Hotel', 'dumbbells compare across gyms');
eq(h2.last('Chest flye', 'Arsenal plate', '3000-01-01', 'Some Other Gym'), null, 'machine at a new gym has no history');

// ----- older-day diff -----
const lastPush = h.lastOfType('Strength: Push', '2999-01-01');
const olderPush = h.sessions.find(s => s !== lastPush && s.type === 'Strength: Push' && s.exercises[0].variation !== lastPush.exercises[0].variation);
const d = sessionDiff(olderPush, lastPush);
eq(d.includes('Compound Chest: Barbell bench') && d.some(x => x.startsWith('Overhead press:')), true, 'diff names swapped machines: ' + d.join(' · '));
eq(sessionDiff(lastPush, lastPush), [], 'same session has no diff');

// ----- warm-ups from the old sheet -----
eq(splitWarmups([{ w: '0;45;90', r: '10;8;8' }, { w: '135', r: '5' }]).map(x => [x.w, x.r, !!x.wu]),
   [['0', '10', true], ['45', '8', true], ['90', '8', true], ['135', '5', false]], 'Set 1 ramp splits into warm-ups');
eq(splitWarmups([{ w: '195;285', r: '12;12' }, { w: '195;285', r: '12;12' }]).length, 2, 'paired machines are not warm-ups');
eq(splitWarmups([{ w: '115', r: '8' }, { w: '115;45', r: '8:10' }]).length, 2, 'drop set later is untouched');
eq(splitWarmups([{ w: '90;180', r: '10;10' }]).length, 1, 'single packed set left alone');
const bench = h.last('Compound Chest', 'Barbell bench', '2999-01-01');
eq([warmups(bench.ex).length, working(bench.ex).length, topSet(bench.ex).w], [3, 4, 225], 'bench: 3 warm-ups, 4 working, top 225');
const hack = h.last('Compound Quad focus', 'Hack squat', '2999-01-01');
eq(warmups(hack.ex).map(x => x.w), ['0', '90', '180'], 'hack squat warm-ups');

// ----- units + shorthand -----
eq([fmtSet({ w: '70', r: '10' }), fmtSet({ w: '', r: '10', u: 'bw' }), fmtSet({ w: 'BW', r: '12' }), fmtSet({ w: '16', r: '12', u: 'kg' }), fmtSet({ w: '25', r: '8', u: 'bw' })],
   ['70 lbs × 10', 'BW × 10', 'BW × 12', '16 kg × 12', 'BW +25 lbs × 8'], 'set formatting with units');
eq(compareSets({ w: '16', r: '10', u: 'kg' }, { w: '35', r: '10' }), 'up', '16 kg (35.3 lb) beats 35 lb');
eq(compareSets({ w: '', r: '12', u: 'bw' }, { w: 'BW', r: '11' }), 'up', 'bodyweight reps vs old BW row');
eq(varKey('OH DB') === varKey('Overhead dumbbell') && varKey('SA cable') === varKey('Single arm cable') && varKey('SL RDL') === varKey('single leg rdl'), true, 'shorthand matches spelled-out');
const pull = h.last('Pull ups', '', '2999-01-01');
eq(pull.ex.sets.map(unitOf).every(u => u === 'bw'), true, 'pull-ups read as bodyweight');
const pclone = cloneStructure({ exercises: [pull.ex] }, '2999-02-01', 'AM', 'Strength: Pull');
eq(unitOf(pclone.exercises[0].sets[0]), 'bw', 'copied pull-ups default to BW');
const ur = sessionToRows({ date: '2999-02-01', slot: 'AM', type: 'Strength: Pull', exercises: [{ name: 'Swings', variation: 'KB', sets: [{ w: '24', r: '15', u: 'kg' }, { w: '', r: '10', u: 'bw' }, { w: '50', r: '10' }] }] }, 'T');
eq(ur.slice(1).map(r => r[13]), ['kg', 'BW', 'lb'], 'Unit column values');
eq(parseAppRows(ur.map(r => r.map(String)))[0].exercises[0].sets.map(unitOf), ['kg', 'bw', 'lb'], 'Unit column round trip');

// ----- completion -----
const doneRows = sessionToRows({ date: '2999-03-01', slot: 'AM', type: 'Surf', done: true, exercises: [] }, 'T');
eq([doneRows[0].length, doneRows[0][14]], [15, true], 'Completed column on session row');
eq(parseAppRows(doneRows.map(r => r.map(String)))[0].done, true, 'Completed round trip');
eq(parseAppRows(sessionToRows({ date: '2999-03-01', slot: 'AM', type: 'Surf', exercises: [] }, 'T').map(r => r.map(String)))[0].done, false, 'not completed by default');


// ---------- progressive overload ----------
{
  const ex = (sets) => ({ name: 'Incline', variation: 'DB', sets: sets.map(([w, r, wu]) => ({ w: String(w), r: String(r), ...(wu ? { wu: true } : {}) })) });
  const last = ex([[60, 12, 1], [70, 10], [75, 8], [75, 7], [75, 6]]);
  const st = (cur) => overloadStatus(ex(cur), last).state;
  eq(st([[70, 10], [75, 8], [75, 7], [75, 6]]), 'missed', 'PO: same as last = missed');
  eq(st([[70, 10], [75, 9], [75, 7], [75, 6]]), 'reached', 'PO: one more rep = reached');
  eq(st([[75, 9], [80, 7], [75, 7], [75, 6]]), 'reached', 'PO: heavier on 2 sets = reached');
  eq(st([[70, 10], [75, 8], [75, 7], [75, 6], [75, 5]]), 'reached', 'PO: extra set = reached');
  eq(st([[65, 12, 1], [70, 10], [75, 8], [75, 7], [75, 6]]), 'missed', 'PO: warm-up heavier does not count');
  eq(st([[80, 7], [75, 8], [75, 7], [75, 6]]), 'missed', 'PO: heavier but 3 fewer reps = no');
  eq(st([[80, 9], [75, 4], [75, 3], [75, 3]]), 'missed', 'PO: heavy first set then big drop = missed (volume)');
  eq(st([[75, 10]]), 'ontrack', 'PO: partial with gain = ontrack');
  eq(st([[70, 10]]), 'pending', 'PO: partial no gain = pending');
  eq(overloadStatus(ex([[70, 10]]), null).state, 'none', 'PO: no history = none');
  eq(overloadStatus(ex([[75, 9], [80, 7], [75, 7], [75, 6], [70, 8]]), last).reasons.join(' | '), 'heavier on sets 1, 2 | +1 set', 'PO: reasons');
}


// ---------- historical PRs ----------
{
  const S = (date, name, variation, sets) => ({ date, slot: 'AM', type: 'Push', exercises: [{ name, variation, sets: sets.map(([w, r, wu]) => ({ w: String(w), r: String(r), ...(wu ? { wu: true } : {}) })) }] });
  const h = new History([
    S('2026-02-25', 'Incline Press', 'DB', [[65, 10], [75, 10], [85, 6]]),
    S('2026-10-22', 'Compound Chest', 'Incline Dumbbell press', [[75, 12], [80, 7]]),
    S('2026-12-08', 'Compound Chest', 'Incline DB', [[95, 20, 1], [70, 10], [75, 8]]),
  ]);
  const rec = h.records('Compound Chest', 'Incline DB', undefined, '2026-12-15');
  const pr = (w, r) => (prOf({ w: String(w), r: String(r) }, rec) || {}).kind || 'no';
  eq(movementKey('Incline Press', 'DB'), movementKey('Compound Chest', 'Incline Dumbbell press'), 'PR: same lift under different names');
  eq(movementKey('Tricep extension', 'Incline DB') === movementKey('Compound Chest', 'Incline DB'), false, 'PR: different lift stays separate');
  eq(pr(75, 10), 'no', 'PR: 75x10 not a PR when 75x12 exists');
  eq(pr(75, 13), 'reps', 'PR: rep PR at 75');
  eq(pr(80, 8), 'reps', 'PR: rep PR at 80');
  eq(pr(85, 6), 'no', 'PR: ties are not PRs');
  eq(pr(90, 1), 'weight', 'PR: heaviest ever');
  eq(pr(70, 12), 'no', 'PR: lighter weight, fewer reps than heavier set');
  eq(pr(95, 5), 'weight', 'PR: warm-up sets never count as records');
  eq(prOf({ w: '90', r: '5', wu: true }, rec), null, 'PR: warm-up sets are never PRs');
  eq(prOf({ w: '90', r: '5' }, null), null, 'PR: no history, no PR');
  eq(h.best('Compound Chest', 'Incline DB', undefined, '2026-12-15').top.w, 85, 'Best uses all names of the lift');
}

// ---------- insights ----------
{
  const ex = (sets) => ({ name: 'X', variation: 'DB', sets: sets.map(([w, r, wu]) => ({ w: String(w), r: String(r), ...(wu ? { wu: true } : {}) })) });
  const last = ex([[50, 15, 1], [55, 10], [55, 10], [55, 9], [55, 8]]);
  const a = insightStats(ex([[60, 9], [60, 8]]), last);
  eq([a.logged, a.lastSets, a.reps.cur, a.reps.last, a.weight.cur, a.weight.last], [2, 4, 17, 20, 60, 55], 'Insights: first 2 sets vs first 2 last time, warm-up ignored');
  eq(Math.round(a.overall), -7, 'Insights: overall = weight x reps (1020 vs 1100)');
  const b = insightStats(ex([[55, 10], [55, 10], [55, 9], [55, 8], [55, 6]]), last);
  eq(Math.round(b.overall), 16, 'Insights: extra set counts in full (2365 vs 2035)');
  const c = insightStats(ex([['', 12], ['', 10]]), ex([['', 10], ['', 10]]));
  eq([c.basis, c.overall], ['reps', 10], 'Insights: bodyweight uses reps');
  eq(insightStats(ex([]), last).overall, null, 'Insights: nothing logged yet');
  eq(insightStats(ex([[60, 9]]), null).overall, null, 'Insights: no previous session');
}

// ---------- skipped exercises ----------
{
  const sess = { date: '2999-04-01', slot: 'PM', type: 'Strength: Push', exercises: [
    { name: 'Bench', variation: 'BB', sets: [{ w: '200', r: '5' }] },
    { name: 'Walk', variation: '', skipped: true, sets: [{ w: '', r: '' }] },
  ] };
  const rows = sessionToRows(sess, 'T');
  eq([rows[2][5], rows[2][15]], ['Walk', true], 'Skipped column P on exercise rows');
  eq(rows[1][15], '', 'not skipped by default');
  const back = parseAppRows(rows.map((r) => r.map(String)))[0];
  eq(back.exercises.map((e) => !!e.skipped), [false, true], 'Skipped round trip');
  const h = new History([back]);
  eq(h.sessions[0].exercises.map((e) => e.name), ['Bench'], 'History leaves skipped exercises out');
  eq(h.original('2999-04-01', 'PM').exercises.length, 2, 'Copy source still has skipped exercise');
  eq(cloneStructure(h.original('2999-04-01', 'PM'), '2999-04-08', 'PM').exercises.map((e) => !!e.skipped), [false, false], 'Copy resets skipped');
  eq(h.records('Walk', '', undefined, '3000-01-01'), null, 'Skipped never counts toward records');
}

// ---------- cardio ----------
{
  eq(['Walk', 'Stair stepper', 'Incline walk', 'Seated low-row', 'Core', 'Kettlebell / club swings', 'Bike'].map(isCardioName), [true, true, true, false, false, false, true], 'Cardio names');
  const sess = { date: '2999-05-01', slot: 'PM', type: 'Strength: Push', exercises: [
    { name: 'Bench', variation: 'BB', sets: [{ w: '200', r: '5' }] },
    { name: 'Stair stepper', variation: '', kind: 'cardio', min: '15', mi: '', notes: 'level 8', sets: [] },
  ] };
  const rows = sessionToRows(sess, 'T');
  eq(rows[2].slice(5, 14), ['Stair stepper', '', 'Cardio', '15 min', '', 'level 8', 'T', 'Compound Solana Beach', 'Cardio'], 'Cardio row: one readable row');
  const back = parseAppRows(rows.map((r) => r.map(String)))[0].exercises[1];
  eq([back.kind, back.min, back.mi, back.notes, back.sets.length], ['cardio', '15', '', 'level 8', 0], 'Cardio round trip');
  const h = new History([parseAppRows(rows.map((r) => r.map(String)))[0]]);
  eq(h.lastCardio('Stair stepper', '3000-01-01').ex.min, '15', 'Last cardio');
  eq(h.records('Stair stepper', '', undefined, '3000-01-01'), null, 'Cardio never counts as strength records');
  const c = cloneStructure({ exercises: [{ name: 'Walk', variation: '', sets: [{ w: '', r: '' }] }, { name: 'Core', variation: 'Cable crunch', sets: [{ w: '90', r: '12' }] }] }, '2999-05-08', 'PM');
  eq(c.exercises.map((e) => e.kind || 'strength'), ['cardio', 'strength'], 'Copy turns an empty Walk into cardio, Core stays strength');
}

// ---------- supersets ----------
{
  const g = (list) => normalizeGroups(list.map((x) => (x ? { name: 'e', group: x } : { name: 'e' }))).map((e) => e.group || '-').join('');
  eq(g(['', 'Z', 'Z', '', 'Q', 'Q', 'Q']), '-AA-BBB', 'Superset letters run A, B in order');
  eq(g(['A', '', 'A']), '---', 'Non-touching members are not a superset');
  eq(g(['A', 'A', '', 'B']), 'AA--', 'Lone member drops out');
  eq(splitGroup('A1. Seated low-row'), { group: 'A', name: 'Seated low-row' }, 'Split A1. label');
  const sess = { date: '2999-06-01', slot: 'PM', type: 'Strength: Push', exercises: [
    { name: 'Dips', variation: '', sets: [{ w: '', r: '10', u: 'bw' }] },
    { name: 'Tricep pushdown', variation: 'Cable', group: 'A', sets: [{ w: '60', r: '12' }] },
    { name: 'Cable crunch', variation: '', group: 'A', sets: [{ w: '90', r: '12' }] },
  ] };
  const rows = sessionToRows(sess, 'T');
  eq(rows.slice(1).map((r) => r[5]), ['Dips', 'A1. Tricep pushdown', 'A2. Cable crunch'], 'Sheet stores A1./A2. labels');
  const back = parseAppRows(rows.map((r) => r.map(String)))[0];
  eq(back.exercises.map((e) => `${e.group || '-'} ${e.name}`), ['- Dips', 'A Tricep pushdown', 'A Cable crunch'], 'Superset round trip');
  eq(cloneStructure(back, '2999-06-08', 'PM').exercises.map((e) => e.group || '-').join(''), '-AA', 'Copy keeps supersets');
  eq(groupLabels(back.exercises), ['', 'A1', 'A2'], 'Labels');
}

// ---------- same lift under another name drives Last ----------
{
  const S = (date, name, variation, sets) => ({ date, slot: 'PM', type: 'Push', exercises: [{ name, variation, sets: sets.map(([w, r]) => ({ w: String(w), r: String(r) })) }] });
  const h = new History([
    S('2026-08-21', 'Overhead tricep extension', 'Cable', [[50, 15], [50, 10]]),
    S('2026-12-08', 'Tricep extension', 'OH DB', [[70, 12], [70, 10]]),
  ]);
  const l = h.last('tricep extension', 'Overhead Cable', '2026-12-15', 'Compound Solana Beach');
  eq([l.session.date, l.ex.variation], ['2026-08-21', 'Cable'], 'Last = same lift under its old name, not OH DB');
  eq(h.last('tricep extension', 'Rope pushdown', '2026-12-15', 'Compound Solana Beach'), null, 'New setup has no Last');
  const rec = h.records('tricep extension', 'Overhead Cable', 'Compound Solana Beach', '2026-12-15');
  const today = [{ w: 65, r: 12, u: 'lb', raw: 65, date: '2026-12-15' }];
  eq((prOf({ w: '65', r: '12' }, rec) || {}).kind, 'weight', 'First 65 is a PR');
  eq(prOf({ w: '65', r: '12' }, rec.concat(today)), null, 'Second 65x12 the same day is not');
  eq(prOf({ w: '65', r: '9' }, rec.concat(today)), null, 'Third 65x9 is not');
}

// ---------- Garmin rows ----------
{
  const g = parseGarminRows([
    ['25415601338', '2026-12-16', '06:18', 'AM', 'Surf', 'surfing_v2', 'Solana Beach Surfing', 'Solana Beach', '117.2', '41.7', '2.76', '4863', '', '971', '121', '164', '41.6', '37.3', '17.8', '0.2', '0', '2.4', '1.2', '49.4', 'Aerobic Base', '12'],
    ['Activity ID', 'Date'],
  ]);
  eq(g.length === 1, true, 'garmin parse: header and junk skipped');
  eq(g[0].calories === 971 && g[0].waves === 12 && g[0].z5 === 0 && g[0].pace === '', true, 'garmin parse: numbers');
  eq(g[0].id === '25415601338', true, 'garmin parse: id is a string');
  eq(fmtMinutes(117.2) === '1h 57m' && fmtMinutes(27) === '27 min' && fmtMinutes(null) === '', true, 'fmtMinutes');
}


// ---------- Combined adductor/abductor rows split into a superset ----------
{
  const out = splitCombined([{ name: 'Adductors / abductors', variation: 'Life fitness', notes: 'n', sets: [{ w: '195;285', r: '12;12' }, { w: '', r: '' }] }, { name: 'Calf raises', variation: 'Seated', sets: [] }]);
  eq(out.map((e) => e.name), ['Adductors', 'Abductors', 'Calf raises'], 'split: names');
  eq(out[0].sets[0], { w: '195', r: '12' }, 'split: first half');
  eq(out[1].sets[0], { w: '285', r: '12' }, 'split: second half');
  eq(!!out[0].group && out[0].group === out[1].group && !out[2].group, true, 'split: linked as superset');
  eq(splitCombined(out).length, 3, 'split: idempotent');
  eq(splitCombined([{ name: 'Abductor / Adductor machine', variation: 'x', sets: [{ w: '180', r: '15' }] }])[0].name, 'Abductor / Adductor machine', 'split: single values left alone');
  const rows = [['2026-12-17', 'AM', 'Legs', '', '6', 'Adductors / abductors', 'Life fitness', '1', '', '', '', '', '', 'lb']];
  const s = parseAppRows(rows)[0];
  eq(s.exercises.map((e) => e.group + ':' + e.name), ['A:Adductors', 'A:Abductors'], 'split: app rows parse into A superset');
}


// ---------- Drop sets ----------
{
  eq(splitDrop({ w: '125;45', r: '8:10' }), { w: '125', r: '8', drop: [{ w: '45', r: '10' }] }, 'drop: weight drop, 8:10 typo read as 8;10');
  eq(splitDrop({ w: '160', r: '8;4' }), { w: '160', r: '8', drop: [{ w: '160', r: '4' }] }, 'drop: rest-pause at same weight');
  eq(splitDrop({ w: '45;70', r: '10;8' }), { w: '45;70', r: '10;8' }, 'drop: climbing weights stay packed');
  eq(splitDrop({ w: '60;65', r: '12;10', wu: true }).drop, undefined, 'drop: warm-ups untouched');
  eq(dropCells({ w: '125', r: '8', drop: [{ w: '45', r: '10' }] }), { w: '125;45', r: '8;10' }, 'drop: back to sheet cells');
  eq(dropCells({ w: '160', r: '8', drop: [{ w: '160', r: '4' }] }), { w: '160', r: '8;4' }, 'drop: rest-pause keeps one weight');
  eq(dropCells({ w: '125', r: '8', drop: [{ w: '', r: '' }] }), { w: '125', r: '8' }, 'drop: empty drop ignored');
  const ex = { name: 'T-Bar Row', variation: 'Mega mass', sets: [{ w: '125', r: '9' }, { w: '125', r: '8', drop: [{ w: '45', r: '10' }] }] };
  eq(topSet(ex).w, 125, 'drop: top set ignores the drop');
  eq(fmtSet(ex.sets[1]), '125 lbs × 8 ↓ 45 × 10', 'drop: display');
  const rows = sessionToRows({ date: '2026-12-20', slot: 'AM', type: 'Pull', exercises: [ex] });
  eq(rows[2].slice(8, 10), ['125;45', '8;10'], 'drop: saved in one row like the old sheet');
  eq(parseAppRows(rows)[0].exercises[0].sets[1], { w: '125', r: '8', drop: [{ w: '45', r: '10' }] }, 'drop: round trip');
}


// ---------- Interval training (Hyrox) ----------
{
  const st = (name, time = '', w = '') => ({ kind: 'interval', name, variation: '', time, w, notes: '', sets: [] });
  const mk = (date, exercises) => ({ date, slot: 'AM', source: 'app', type: 'Interval Training: Hyrox', exercises });
  const src = mk('2026-12-01', [st('500m run', '2:10'), st('Sled push', '', '150'), st('500m run', '2:30')]);
  const back = parseAppRows(sessionToRows(src))[0];
  eq(back.exercises.map((e) => [e.kind, e.name, e.time, String(e.w)]), [['interval', '500m run', '2:10', ''], ['interval', 'Sled push', '', '150'], ['interval', '500m run', '2:30', '']], 'interval: round trip');
  const h = new History([src]);
  eq(h.lastStation('500m run', '2026-12-22', 1).ex.time, '2:30', 'interval: run 2 compares to run 2');
  eq(cloneStructure(src, '2026-12-22', 'AM').exercises.map((e) => e.kind + e.time), ['interval', 'interval', 'interval'], 'interval: copy keeps stations, clears times');
  eq([isLiftType('Interval Training: Hyrox'), normType('Interval Training: Hyrox')], [false, 'hyrox'], 'interval: not a lift, same type as old hyrox');
}


{
  const row = Array(28).fill(''); row[0] = '9'; row[1] = '2026-12-22'; row[3] = 'PM'; row[27] = '2:05|152|170; 1:58|160|';
  eq(parseGarminRows([row])[0].laps, [{ time: '2:05', avg: 152, max: 170 }, { time: '1:58', avg: 160, max: null }], 'garmin laps parse');
  row[27] = 'none'; eq(parseGarminRows([row])[0].laps, [], 'garmin laps: none');
  const src = { date: '2026-12-01', slot: 'AM', type: 'Hyrox', exercises: [{ kind: 'interval', name: 'Sled push', variation: '', time: '3:00', w: '150', notes: '', sets: [] }] };
  const c = cloneStructure(src, '2026-12-22', 'AM');
  eq([c.exercises[0].time, c.exercises[0].w], ['', '150'], 'station weight carries over, time does not');
  eq(new History([src, c]).lastStation('Sled push', '2026-12-29').ex.time, '3:00', 'carried weight does not hide the last real time');
}


// ---------- Shortened workouts ----------
{
  const ex = (name, n, w = '100', o = {}) => ({ name, variation: 'Cable', notes: '', sets: Array.from({ length: n }, () => ({ w, r: '10' })), ...o });
  const day = (date, exercises, o = {}) => ({ date, slot: 'AM', source: 'app', type: 'Strength: Push', location: '', miles: '', notes: '', exercises, ...o });
  const full = day('2026-12-21', [ex('Bench', 4), ex('Fly', 3), ex('Core', 3)], { done: true });
  const cut = day('2026-12-31', [ex('Bench', 4, '120'), ex('Fly', 3), ex('Core', 3, '', { skipped: true })], { done: true, short: true });
  eq(looksShort(cut, full), { cut: ['Core'], sets: 7, refSets: 10 }, 'short: skipped exercise spotted');
  eq(looksShort(day('2026-12-31', full.exercises), full), null, 'short: a full day is not flagged');
  eq(looksShort(day('2026-12-31', [ex('Bench', 4), ex('Fly', 3), ex('Core', 2)]), full), null, 'short: one set fewer is not flagged');
  eq(looksShort(day('2026-12-31', [ex('Bench', 4), ex('Fly', 3)]), full).sets, 7, 'short: deleted exercise spotted by set count');
  eq(looksShort(day('2026-12-31', [{ name: 'Bench', variation: '', notes: '', sets: [{ w: '', r: '' }] }]), full), null, 'short: untouched plan is not flagged');
  const rows = sessionToRows(cut), back = parseAppRows(rows)[0];
  eq([rows[0][14], back.done, back.short], ['Shortened', true, true], 'short: saved in the Completed column');
  eq(parseAppRows(sessionToRows(full))[0].short, undefined, 'short: full days unchanged');
  const h = new History([full, cut]);
  eq(h.lastOfType('Push', '2027-01-05').date, '2026-12-21', 'short: copy uses the last full day');
  eq(h.last('Bench', 'Cable', '2027-01-05')?.session.date, '2026-12-31', 'short: Last still uses the shortened day');
  eq(Math.max(...h.records('Bench', 'Cable', undefined, '2027-01-05').map((x) => x.w)), 120, 'short: PRs still count');
  const A = { group: 'A' };
  const f2 = day('2026-12-21', [{ ...ex('Press', 4), variation: 'Machine' }, ex('Dips', 3), ex('Core', 3, '90', A), { ...ex('Tricep', 3, '68', A), variation: 'Overhead cable' }], { done: true });
  const c2 = day('2026-12-31', [{ ...ex('Press', 4, '60'), variation: 'DB press' }, ex('Dips', 2, '120'), ex('Core', 3, '', { ...A, skipped: true }), { ...ex('Tricep', 2, '50', A), variation: 'Cable pushdown' }, ex('Shrug', 2)], { done: true, short: true });
  const h2 = new History([f2, c2]), src = h2.copySource('Push', '2027-01-05');
  eq(src.exercises.map((e) => [e.name, e.variation, e.sets.length, e.group || ''].join('/')),
    ['Press/DB press/4/', 'Dips/Cable/3/', 'Core/Cable/3/A', 'Tricep/Overhead cable/3/A', 'Shrug/Cable/2/'], 'short: copy mixes full exercises from both days');
  eq(src.parts, [{ date: '2026-12-31', names: ['Press', 'Shrug'] }, { date: '2026-12-21', names: ['Dips', 'Core', 'Tricep'] }], 'short: copy says where each came from');
  eq([h2.last('Dips', 'Cable', '2027-01-05').session.date, h2.last('Dips', 'Cable', '2027-01-05').cut.session.date], ['2026-12-21', '2026-12-31'], 'short: Last for a cut exercise is the last full one');
  eq(h2.last('Press', 'DB press', '2027-01-05').session.date, '2026-12-31', 'short: Last for a full exercise is that day');
  eq(Math.max(...h2.records('Dips', 'Cable', undefined, '2027-01-05').map((x) => x.w)), 120, 'short: a PR on a cut exercise still counts');
  eq(h2.copySource('Push', '2026-12-31').parts.length, 1, 'short: later days never leak into an earlier copy');
  eq(new History([cut]).lastOfType('Push', '2027-01-05').date, '2026-12-31', 'short: used when there is no full day');
}


// ---------- Bodyweight plus added weight ----------
{
  const bw = (w, r) => ({ name: 'Box jumps', variation: '', sets: [1, 2, 3].map(() => ({ w, r, u: 'bw' })) });
  const st = (a, b) => { const x = insightStats(a, b); return [x.basis, x.overall, x.weight.delta]; };
  eq(fmtSet(bw('20', '10').sets[0]), 'BW +20 lbs × 10', 'bw+: display');
  eq(st(bw('20', '10'), bw('', '10')), ['added', null, 20], 'bw+: vest added shows +20, not a percent');
  eq(st(bw('', '12'), bw('20', '10')), ['added', null, -20], 'bw+: vest off is not -100%');
  eq(st(bw('20', '12'), bw('20', '10')), ['reps', 20, 0], 'bw+: same vest compares reps');
  eq(overloadStatus(bw('20', '8'), bw('', '10')).state, 'reached', 'bw+: heavier counts as overload');
  eq(overloadStatus({ ...bw('30', '8'), sets: [...bw('30', '8').sets.slice(0, 1), ...bw('10', '12').sets.slice(0, 2)] }, bw('20', '10')).state, 'reached', 'bw+: no false volume drop');
}

print(fails ? `\n${fails} FAILED` : '\nALL PASSED');
