#!/usr/bin/env python3
"""Pull recent Garmin activities into the CHOO CHOO sheet.

Runs on the server Mac every hour, 7:00 to 21:00 (LaunchAgent). Each new activity:
  1. gets one row in the Garmin tab (calories, time, HR, zones, training effect, load),
  2. marks its session complete in the Workout Log and fills blank fields only. A bare planned type (no exercises) in the slot you trained is replaced by what you did
     (miles for runs and walks, location for surf and runs). Unplanned activities
     become new sessions. Garmin's lift and exercise data is ignored.
  3. for Hyrox and other interval sessions, fills station times from your lap-button
     presses, but only when the number of presses matches the number of stations.
Training Plan is read only. Each activity is applied once: after that, whatever
is in the Workout Log is yours and the sync leaves it alone.

Usage: python3 sync.py [--days N] [--dry-run]
"""
import json, os, subprocess, sys, tempfile, datetime as dt
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
import fit, garmin_api, gsheets

SHEET_ID = '111lowo2FHd_MXYQu263r3uKwH8QC0w0JqYoSu_1SgsM'
PLAN, LOG, TAB = 'Training Plan', 'Workout Log', 'Garmin'
JSC = '/System/Library/Frameworks/JavaScriptCore.framework/Versions/A/Helpers/jsc'
MIN_MINUTES = 10  # skip accidental starts

HEADER = ['Activity ID', 'Date', 'Start', 'Session', 'Type', 'Garmin Type', 'Name', 'Location',
          'Duration (min)', 'Moving (min)', 'Miles', 'Yards', 'Pace (min/mi)', 'Calories',
          'Avg HR', 'Max HR', 'Z1 (min)', 'Z2 (min)', 'Z3 (min)', 'Z4 (min)', 'Z5 (min)',
          'Aerobic TE', 'Anaerobic TE', 'Training Load', 'TE Label', 'Waves', 'Synced', 'Laps']
LAST_COL = 'AB'  # 28 columns
NO_LAPS = 'none'  # looked, nothing there (blank = not read yet, try again)
NO_LAP_KINDS = ('Surf', 'Strength', 'Walk', 'Hike', 'Yoga')

KINDS = {'surfing': 'Surf', 'surfing_v2': 'Surf', 'running': 'Run', 'trail_running': 'Run',
         'treadmill_running': 'Run', 'track_running': 'Run', 'walking': 'Walk', 'hiking': 'Hike',
         'strength_training': 'Strength', 'hiit': 'HIIT', 'yoga': 'Yoga', 'cycling': 'Bike',
         'lap_swimming': 'Swim', 'open_water_swimming': 'Swim'}


def r1(x, n=1):
    return '' if x is None else round(float(x), n)


def pace(seconds, miles):
    if not seconds or not miles:
        return ''
    p = seconds / 60 / miles
    return f'{int(p)}:{round((p % 1) * 60):02d}'


def normalize(a):
    key = a.get('activityType', {}).get('typeKey', '')
    kind = KINDS.get(key, key.replace('_', ' ').title())
    start = a.get('startTimeLocal', '')
    meters = a.get('distance') or 0
    miles = round(meters / 1609.344, 2) if meters else ''
    waves = next((s.get('noOfSplits') for s in a.get('splitSummaries', []) if s.get('splitType') == 'SURF_ACTIVE'), '')
    zones = [r1((a.get(f'hrTimeInZone_{i}') or 0) / 60) for i in range(1, 6)]
    return {
        'id': str(a['activityId']), 'date': start[:10], 'start': start[11:16],
        'slot': 'AM' if start[11:13] < '12' else 'PM', 'kind': kind, 'garminType': key,
        'name': a.get('activityName') or '', 'location': a.get('locationName') or '',
        'minutes': r1((a.get('duration') or 0) / 60), 'moving': r1((a.get('movingDuration') or 0) / 60),
        'miles': miles, 'yards': round(meters * 1.09361) if meters else '',
        'pace': pace(a.get('duration'), miles) if kind in ('Run', 'Walk', 'Hike') else '',
        'calories': r1(a.get('calories'), 0), 'avgHR': r1(a.get('averageHR'), 0), 'maxHR': r1(a.get('maxHR'), 0),
        'zones': zones, 'aerobic': r1(a.get('aerobicTrainingEffect')), 'anaerobic': r1(a.get('anaerobicTrainingEffect')),
        'load': r1(a.get('activityTrainingLoad')), 'label': '' if (a.get('trainingEffectLabel') or '').upper() in ('', 'UNKNOWN') else a['trainingEffectLabel'].replace('_', ' ').title(),
        'waves': waves,
    }


def clock(sec):
    sec = round(sec)
    return f'{sec // 3600}:{sec % 3600 // 60:02d}:{sec % 60:02d}' if sec >= 3600 else f'{sec // 60}:{sec % 60:02d}'


def add_segments(x):
    """Read the lap-button presses. A failed download never blocks the sync; it retries next hour."""
    x['segs'], x['raw'] = None, None
    if x['kind'] in NO_LAP_KINDS:
        return
    try:
        raw = fit.segments(garmin_api.activity_file(x['id']))
    except Exception as e:
        print(f'  laps for {x["date"]} {x["kind"]} not read: {e}')
        return
    x['raw'] = raw
    # one entry per way Garmin stores presses, with the seconds after the last press dropped
    x['segs'] = {n: [clock(s['sec']) for s in fit.best({n: segs})[1]] for n, segs in raw.items()}


def laps_cell(x, stations=None):
    """'2:05|152|170; 1:58|160|171': time, average HR, max HR per press."""
    if x['kind'] in NO_LAP_KINDS:
        return NO_LAPS
    if x.get('raw') is None:
        return ''
    segs = fit.best(x['raw'], stations)[1]
    return '; '.join(f"{clock(s['sec'])}|{s['avgHR'] or ''}|{s['maxHR'] or ''}" for s in segs) or NO_LAPS


def tab_row(x, slot, stamp):
    return [x['id'], x['date'], x['start'], slot, x['kind'], x['garminType'], x['name'], x['location'],
            x['minutes'], x['moving'], x['miles'], x['yards'], x['pace'], x['calories'], x['avgHR'], x['maxHR'],
            *x['zones'], x['aerobic'], x['anaerobic'], x['load'], x['label'], x['waves'], stamp, laps_cell(x, x.get('stations'))]


def ensure_tab(sh):
    tabs = sh.tabs()
    if TAB in tabs:
        cols = tabs[TAB]['gridProperties']['columnCount']
        if cols < len(HEADER):
            sh.batch([{'appendDimension': {'sheetId': tabs[TAB]['sheetId'], 'dimension': 'COLUMNS', 'length': len(HEADER) - cols}}])
        if sh.get(f"'{TAB}'!{LAST_COL}1") != [[HEADER[-1]]]:
            sh.put(f"'{TAB}'!{LAST_COL}1", [[HEADER[-1]]])
        return
    sh.batch([{'addSheet': {'properties': {'title': TAB, 'gridProperties': {'rowCount': 2000, 'columnCount': len(HEADER), 'frozenRowCount': 1}}}}])
    sid = sh.tabs()[TAB]['sheetId']
    sh.put(f"'{TAB}'!A1:{LAST_COL}1", [HEADER])
    sh.batch([{'repeatCell': {'range': {'sheetId': sid, 'startRowIndex': 0, 'endRowIndex': 1},
                              'cell': {'userEnteredFormat': {'textFormat': {'bold': True}}},
                              'fields': 'userEnteredFormat.textFormat.bold'}}])
    print('created Garmin tab')


def merge(tp_rows, wl_rows, acts, retry=()):
    with tempfile.NamedTemporaryFile('w', suffix='.json', delete=False) as f:
        json.dump({'tpRows': tp_rows, 'wlRows': wl_rows, 'acts': [{k: v for k, v in x.items() if k != 'raw'} for x in acts],
                   'retry': [{k: v for k, v in x.items() if k != 'raw'} for x in retry]}, f)
    try:
        out = subprocess.run([JSC, '-m', str(HERE / 'merge.js'), '--', f.name], capture_output=True, text=True, timeout=60)
    finally:
        os.unlink(f.name)
    if out.returncode or not out.stdout.strip():
        raise RuntimeError('merge.js failed: ' + (out.stderr or out.stdout)[-2000:])
    return json.loads(out.stdout.strip().splitlines()[-1])


def slot_of(cell):
    return 'PM' if str(cell).strip().upper() == 'PM' else 'AM'


def write_log(sh, keys, new_rows):
    """Swap whole sessions, same as the app does: re-read, replace, sort, write, clear the tail."""
    rows = sh.get(f"'{LOG}'!A2:P")
    keyset = set(keys)
    keep = [r for r in rows if not (r and f'{r[0]}|{slot_of(r[1] if len(r) > 1 else "")}' in keyset)]
    allrows = keep + new_rows
    dated = [r for r in allrows if r and len(r[0]) == 10 and r[0][4] == '-']
    other = [r for r in allrows if r not in dated and any(str(c).strip() for c in r)]
    dated.sort(key=lambda r: (r[0], slot_of(r[1] if len(r) > 1 else '')))
    out = [list(r) + [''] * (16 - len(r)) for r in dated + other]
    sh.call('/values:batchUpdate', 'POST', {'valueInputOption': 'RAW', 'data': [{'range': f"'{LOG}'!A2:P{len(out) + 1}", 'values': out}]})
    sh.call('/values:batchClear', 'POST', {'ranges': [f"'{LOG}'!A{len(out) + 2}:P"]})


def main():
    days = int(sys.argv[sys.argv.index('--days') + 1]) if '--days' in sys.argv else 3
    dry = '--dry-run' in sys.argv
    now = dt.datetime.now()
    print(f'--- {now:%Y-%m-%d %H:%M} sync, last {days} days{" (dry run)" if dry else ""}')
    today = now.date()
    raw = garmin_api.activities((today - dt.timedelta(days=days)).isoformat(), today.isoformat())
    acts = sorted((normalize(a) for a in raw), key=lambda x: (x['date'], x['start']))
    acts = [x for x in acts if (x['minutes'] or 0) >= MIN_MINUTES]

    sh = gsheets.Sheets(SHEET_ID)
    if not dry:
        ensure_tab(sh)
    tab = sh.get(f"'{TAB}'!A2:{LAST_COL}") if TAB in sh.tabs() else []
    row_of = {r[0]: i + 2 for i, r in enumerate(tab) if r}
    laps_of = {r[0]: (r[len(HEADER) - 1] if len(r) >= len(HEADER) else '') for r in tab if r}
    new = [x for x in acts if x['id'] not in row_of]
    print(f'{len(acts)} activities, {len(new)} new')

    wl = sh.get(f"'{LOG}'!A2:P")
    # Stations per day still waiting for times (interval rows with a blank time).
    waiting = {}
    for r in wl:
        if len(r) > 13 and str(r[13]).lower() == 'interval':
            waiting.setdefault(r[0], []).append(str(r[8]).strip())
    waiting = {d: len(t) for d, t in waiting.items() if not any(t)}
    # Already synced, but laps weren't read yet, or that day's Hyrox showed up later without times.
    retry = [x for x in acts if x['id'] in row_of and x['kind'] not in NO_LAP_KINDS
             and (not laps_of[x['id']] or (x['date'] in waiting and laps_of[x['id']] != NO_LAPS))]
    if not new and not retry:
        return
    for x in new + retry:
        add_segments(x)

    plan = sh.get(f"'{PLAN}'!A1:K")
    res = merge(plan, wl, new, [x for x in retry if x['segs']])
    for x in new + retry:
        x['stations'] = res['stations'].get(x['id'])
    for line in res['log']:
        print(' ', line)
    if dry:
        for x in new + retry:
            print('  laps', x['date'], x['kind'], laps_cell(x, x['stations']) or '(not read)')
        return
    if res['keys']:
        write_log(sh, res['keys'], res['rows'])
    stamp = now.strftime('%Y-%m-%d %H:%M')
    if new:
        sh.call(f"/values/{gsheets.urllib.parse.quote(f'{TAB}!A:{LAST_COL}')}:append?valueInputOption=RAW&insertDataOption=INSERT_ROWS",
                'POST', {'values': [tab_row(x, res['links'].get(x['id'], ''), stamp) for x in new]})
    for x in retry:
        cell = laps_cell(x, x['stations'])
        if cell and cell != laps_of[x['id']]:
            sh.put(f"'{TAB}'!{LAST_COL}{row_of[x['id']]}", [[cell]])
        if x['id'] in res['links']:
            sh.put(f"'{TAB}'!D{row_of[x['id']]}", [[res['links'][x['id']]]])
    print(f'wrote {len(new)} Garmin rows, {len(res["keys"])} sessions')


if __name__ == '__main__':
    try:
        main()
    except Exception as e:
        print('ERROR', e)
        raise
