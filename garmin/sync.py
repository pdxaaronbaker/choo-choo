#!/usr/bin/env python3
"""Pull recent Garmin activities into the CHOO CHOO sheet.

Runs on the server Mac every hour, 7:00 to 21:00 (LaunchAgent). Each new activity:
  1. gets one row in the Garmin tab (calories, time, HR, zones, training effect, load),
  2. marks its session complete in the Workout Log and fills blank fields only. A bare planned type (no exercises) in the slot you trained is replaced by what you did
     (miles for runs and walks, location for surf and runs). Unplanned activities
     become new sessions. Garmin's lift and exercise data is ignored.
Training Plan is read only. Each activity is applied once: after that, whatever
is in the Workout Log is yours and the sync leaves it alone.

Usage: python3 sync.py [--days N] [--dry-run]
"""
import json, os, subprocess, sys, tempfile, datetime as dt
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
import garmin_api, gsheets

SHEET_ID = '111lowo2FHd_MXYQu263r3uKwH8QC0w0JqYoSu_1SgsM'
PLAN, LOG, TAB = 'Training Plan', 'Workout Log', 'Garmin'
JSC = '/System/Library/Frameworks/JavaScriptCore.framework/Versions/A/Helpers/jsc'
MIN_MINUTES = 10  # skip accidental starts

HEADER = ['Activity ID', 'Date', 'Start', 'Session', 'Type', 'Garmin Type', 'Name', 'Location',
          'Duration (min)', 'Moving (min)', 'Miles', 'Yards', 'Pace (min/mi)', 'Calories',
          'Avg HR', 'Max HR', 'Z1 (min)', 'Z2 (min)', 'Z3 (min)', 'Z4 (min)', 'Z5 (min)',
          'Aerobic TE', 'Anaerobic TE', 'Training Load', 'TE Label', 'Waves', 'Synced']
LAST_COL = 'AA'  # 27 columns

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


def tab_row(x, slot, stamp):
    return [x['id'], x['date'], x['start'], slot, x['kind'], x['garminType'], x['name'], x['location'],
            x['minutes'], x['moving'], x['miles'], x['yards'], x['pace'], x['calories'], x['avgHR'], x['maxHR'],
            *x['zones'], x['aerobic'], x['anaerobic'], x['load'], x['label'], x['waves'], stamp]


def ensure_tab(sh):
    tabs = sh.tabs()
    if TAB in tabs:
        return
    sh.batch([{'addSheet': {'properties': {'title': TAB, 'gridProperties': {'rowCount': 2000, 'columnCount': len(HEADER), 'frozenRowCount': 1}}}}])
    sid = sh.tabs()[TAB]['sheetId']
    sh.put(f"'{TAB}'!A1:{LAST_COL}1", [HEADER])
    sh.batch([{'repeatCell': {'range': {'sheetId': sid, 'startRowIndex': 0, 'endRowIndex': 1},
                              'cell': {'userEnteredFormat': {'textFormat': {'bold': True}}},
                              'fields': 'userEnteredFormat.textFormat.bold'}}])
    print('created Garmin tab')


def merge(tp_rows, wl_rows, acts):
    with tempfile.NamedTemporaryFile('w', suffix='.json', delete=False) as f:
        json.dump({'tpRows': tp_rows, 'wlRows': wl_rows, 'acts': acts}, f)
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
    seen = set()
    if TAB in sh.tabs():
        seen = {r[0] for r in sh.get(f"'{TAB}'!A2:A") if r}
    new = [x for x in acts if x['id'] not in seen]
    print(f'{len(acts)} activities, {len(new)} new')
    if not new:
        return

    res = merge(sh.get(f"'{PLAN}'!A1:K"), sh.get(f"'{LOG}'!A2:P"), new)
    for line in res['log']:
        print(' ', line)
    if dry:
        return
    if res['keys']:
        write_log(sh, res['keys'], res['rows'])
    stamp = now.strftime('%Y-%m-%d %H:%M')
    sh.call(f"/values/{gsheets.urllib.parse.quote(f'{TAB}!A:{LAST_COL}')}:append?valueInputOption=RAW&insertDataOption=INSERT_ROWS",
            'POST', {'values': [tab_row(x, res['links'].get(x['id'], ''), stamp) for x in new]})
    print(f'wrote {len(new)} Garmin rows, {len(res["keys"])} sessions')


if __name__ == '__main__':
    try:
        main()
    except Exception as e:
        print('ERROR', e)
        raise
