// Demo data in the same layout as the Training Plan tab, so demo mode runs the
// real parser. Used when no Google client ID is set, or with ?demo=1.

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

const PUSH_A = [
  ['Compound Chest', 'Barbell bench', ['0;135;185', '225', '225', '225', '225'], ['10;10;8', '5', '4', '4', '4']],
  ['Overhead press', 'Seated machine press', ['110', '110', '120', '120'], ['10', '10', '10', '9']],
  ['Plate loaded chest press', 'Hammer strength incline', ['90', '140', '140', '140', '140'], ['10', '10', '10', '10', '8']],
  ['Tricep extension', 'Dips', ['BW', 'BW', 'BW'], ['15', '15', '11']],
  ['Chest flye', 'Arsenal plate', ['70', '70', '70'], ['14', '11', '10']],
  ['Lateral raises', 'Panatta', ['99', '99', '99'], ['14', '14', '12']],
  ['Core', 'Cable crunch', ['95', '95', '95'], ['12', '12']],
];
const PUSH_B = [
  ['Compound Chest', 'Incline DB', ['60;65', '70', '75', '75', '75'], ['12;10', '10', '8', '7', '6']],
  ['Overhead press', 'DB press', ['55', '55', '55', '55'], ['10', '10', '9', '8']],
  ['Plate loaded chest press', 'Hammer strength incline', ['140', '140', '140', '140', '140'], ['10', '10', '9', '8', '7']],
  ['Tricep extension', 'OH DB', ['70', '70', '70'], ['12', '10', '10']],
  ['Chest flye', 'Arsenal plate', ['75', '75', '75'], ['12', '11', '10']],
  ['Lateral raises', 'DB seated', ['27.5', '27.5', '27.5'], ['12', '12', '11']],
  ['Core', 'Cable crunch', ['95', '95', '95'], ['14', '12', '10']],
];
const PULL_A = [
  ['Pull ups', '', ['BW', 'BW', 'BW', 'BW', 'BW'], ['14', '11', '8', '7.5', '7']],
  ['T-Bar Row', 'Mega mass', ['90', '115', '115', '115', '115;45'], ['10', '10', '9', '8', '8']],
  ['A1. Seated low-row', 'Cable pushdown', ['57.5', '57.5', '57.5', '57.5'], ['12', '12', '12', '12']],
  ['A2. Rear delts', 'Cable SA', ['12.5', '12.5', '12.5', '12.5'], ['12', '12', '10', '11']],
  ['Curls', 'Alternating DB seated', ['25', '30', '30', '30'], ['10', '10', '8', '8']],
  ['Hammer curls', 'Incline hammer', ['27.5', '27.5', '27.5'], ['12', '11', '10']],
];
const PULL_B = [
  ['Pull ups', 'Panatta pulldown', ['90;180', '200', '210', '210', '210'], ['10;10', '10', '8', '7', '7']],
  ['T-Bar Row', 'Mega mass', ['115', '125', '125', '125', '125;45'], ['11', '10', '10', '9', '8']],
  ['A1. Seated low-row', 'Cable pushdown', ['57.5', '61.25', '61.25', '61.25'], ['12', '12', '12', '12']],
  ['A2. Rear delts', 'Cable SA', ['16.25', '16.25', '12.5', '12.5'], ['10', '8', '12', '10']],
  ['Curls', 'Alternating DB seated', ['32.5', '32.5', '32.5', '32.5'], ['10', '10', '10', '8']],
  ['Hammer curls', 'Incline hammer', ['30', '30', '30'], ['10', '9', '9']],
];
const LEGS_A = [
  ['Calf raises', 'Flex fitness', ['450', '465', '465', '465'], ['12', '12', '12', '10']],
  ['Leg curls', 'Lying', ['110', '110', '110', '110'], ['10', '10', '10', '9']],
  ['Compound Quad focus', 'Hack squat', ['0;90;180', '270', '320', '320', '270'], ['10;8;8', '10', '5', '5', '8']],
  ['Compound posterior', 'Deadlift', ['135;225', '315', '405', '405'], ['10;8', '6', '4', '3']],
  ['Quad extensions', 'Hammer + stretch', ['190', '190', '190'], ['12', '10']],
];
const LEGS_B = [
  ['Calf raises', 'Flex fitness', ['465', '465', '465', '465'], ['12', '12', '12', '12']],
  ['Leg curls', 'Seated', ['160', '175', '175', '175'], ['14', '12', '11', '9']],
  ['Compound Quad focus', 'Close stance smith squat', ['Bar', '135', '185', '185', '185'], ['10', '12', '9', '8', '8']],
  ['Compound posterior', 'Rogue cable RDL', ['140', '160', '160', '160'], ['10', '10', '9', '8']],
  ['Quad extensions', 'Hammer + stretch', ['190', '195', '195'], ['12', '10', '10']],
];

// Repeating 2-week pattern, newest week ends yesterday.
const PATTERN = [
  { am: 'push day', ex: PUSH_A }, { am: 'surf' }, { am: 'pull day', ex: PULL_A }, { am: 'run', miles: '3' },
  { am: 'Legs', ex: LEGS_A }, { am: 'surf' }, { am: 'surf' },
  { am: 'Rest' }, { pm: 'push day', ex: PUSH_B }, { am: 'Surf' }, { am: 'Surf' },
  { am: 'Legs', ex: LEGS_B }, { am: 'Pull day', ex: PULL_B }, { am: 'Rest' },
];

const pad = (n) => String(n).padStart(2, '0');

function dayRows(date, d) {
  const label = `${MONTHS[date.getMonth()]} ${pad(date.getDate())}, ${date.getFullYear()}`;
  const rows = [[DAYS[date.getDay()], label, 'Miles', 'Exercise Description', 'Variation', '', 'Set 1', 'Set 2', 'Set 3', 'Set 4', 'Set 5']];
  const body = [];
  for (let i = 0; i < 9; i++) {
    const e = (d.ex || [])[i];
    body.push(['', '', '', e ? e[0] : '', e ? e[1] : '', 'Weight', ...(e ? e[2] : [])]);
    body.push(['', '', '', '', '', 'Reps', ...(e ? e[3] : [])]);
  }
  body[0][1] = 'AM: ' + (d.am || '');
  body[0][2] = d.miles || '';
  body[1][1] = 'PM: ' + (d.pm || '');
  return rows.concat(body);
}

export function demoSourceRows() {
  const rows = [];
  const today = new Date();
  today.setHours(12, 0, 0, 0);
  const start = new Date(today);
  start.setDate(start.getDate() - 42);
  for (let i = 0; i < 42; i++) {
    const date = new Date(start);
    date.setDate(start.getDate() + i);
    if (i % 7 === 0) rows.push(['Day', 'Workout Type', '', 'Progressive Overload Tracking']);
    rows.push(...dayRows(date, PATTERN[i % PATTERN.length]));
    if (i % 7 === 6) rows.push(['', 'Total Mileage', '0'], []);
  }
  return rows;
}
