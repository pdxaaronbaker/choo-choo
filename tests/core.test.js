import { parseTrainingPlan, parseAppRows, sessionToRows, History, compareSets, topSet, cloneStructure, normType, exKey, parseDateLabel } from '../js/core.js?v=4';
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
eq(rs.map(s => `${s.date} ${s.slot} ${s.type} ${s.exercises.length}`), ['2026-02-11 AM Legs 2', '2026-02-12 PM Push 3'], 'real rows: sessions and slot ownership');
eq(rs[0].exercises[1].sets, [{ w: '143;231', r: '12;14' }], 'empty leading sets dropped');
eq(rs[1].exercises[0].variation, 'Cable rope', 'variation trimmed');
eq(rs[1].exercises[2].sets.length, 0, 'sauna has no sets');
eq(topSet(rs[1].exercises[1]), { w: 0, r: 70, bw: true }, 'dead hang 1:10 = 70s');

// Demo data, same parser
const sessions = parseTrainingPlan(demoSourceRows());
const lifts = sessions.filter(s => s.exercises.length);
eq(lifts.length > 10, true, 'demo parsed lift sessions: ' + lifts.length);
const pushB = lifts.find(s => s.type === 'Push' && s.slot === 'PM');
eq(!!pushB, true, 'PM push assigned to PM slot');

const h = new History(sessions);
const last = h.last('compound chest', 'incline db', '2999-01-01');
eq(last.ex.variation, 'Incline DB', 'last by variation (case-insensitive)');
const lastBench = h.last('Compound Chest', 'Barbell bench', '2999-01-01');
eq(topSet(lastBench.ex).w, 225, 'top set bench 225 (0;135;185 ramp ignored)');
eq(h.variations('Compound Chest').map(v => v.variation).sort(), ['Barbell bench', 'Incline DB'], 'variations listed');
eq(h.lastAny('Seated low-row').ex.name, 'A1. Seated low-row', 'superset name matches plain name');
eq(h.lastOfType('push day', '2999-01-01').type, 'Push', 'lastOfType normalizes');

eq(compareSets({ w: '80', r: '6' }, { w: '75', r: '8' }), 'up', 'heavier = up');
eq(compareSets({ w: '75', r: '9' }, { w: '75', r: '8' }), 'up', 'more reps same weight = up');
eq(compareSets({ w: '75', r: '8' }, { w: '75', r: '8' }), 'same', 'same');
eq(compareSets({ w: '70', r: '12' }, { w: '75', r: '8' }), 'down', 'lighter = down');
eq(compareSets({ w: '75', r: '' }, { w: '75', r: '8' }), null, 'no reps yet = no verdict');
eq(compareSets({ w: 'BW', r: '15' }, { w: 'BW', r: '11' }), 'up', 'bodyweight reps');

// Round trip through the Claude Testing row format
const clone = cloneStructure(pushB, '2027-01-05', 'AM', 'Push');
clone.exercises[0].sets[0] = { w: '60;65', r: '12;10' };
clone.exercises[0].sets[1] = { w: '80', r: '6' };
clone.exercises[0].notes = 'felt good';
clone.miles = '2';
const rows = sessionToRows(clone, 'T');
// simulate the sheet returning formatted strings
const back = parseAppRows(rows.map(r => r.map(v => String(v))));
eq(back.length, 1, 'round trip one session');
eq(back[0].exercises.length, clone.exercises.length, 'round trip exercise count');
eq(back[0].exercises[0].sets.slice(0, 2), [{ w: '60;65', r: '12;10' }, { w: '80', r: '6' }], 'round trip sets');
eq(back[0].exercises[0].notes, 'felt good', 'round trip notes');
eq([back[0].type, back[0].miles], ['Push', '2'], 'round trip type + miles');
eq(back[0].exercises[0].sets.length, clone.exercises[0].sets.length, 'empty planned sets survive');

print(fails ? `\n${fails} FAILED` : '\nALL PASSED');
