"""python3 garmin/test_laps.py : lap reading and station matching, with made-up recordings."""
import struct, sys
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parent))
import fit, sync

T0, fails = 1167000000, 0


def ok(got, want, name):
    global fails
    if got != want: fails += 1
    print(('ok   ' if got == want else 'FAIL ') + name + ('' if got == want else f': got {got} want {want}'))


def make(kind, secs, triggers=None):
    """FIT bytes with a heartbeat per second and one lap / set / round per entry."""
    d = lambda l, num, f: bytes([0x40 | l, 0, 0]) + struct.pack('<HB', num, len(f)) + b''.join(bytes(x) for x in f)
    body = d(0, 20, [(253, 4, 134), (3, 1, 2)])
    body += {'lap': d(1, 19, [(253, 4, 134), (2, 4, 134), (8, 4, 134), (9, 4, 134), (24, 1, 0)]),
             'set': d(1, 225, [(6, 4, 134), (0, 4, 134), (5, 2, 132)]),
             'round': d(1, 312, [(9, 4, 134), (27, 4, 134), (2, 4, 134), (0, 1, 0)])}[kind]
    t = T0
    for i, s in enumerate(secs):
        for k in range(s): body += b'\0' + struct.pack('<IB', t + k, 140 + i)
        if kind == 'lap': body += b'\1' + struct.pack('<IIIIB', t + s, t, s * 1000, 50000, (triggers or [0] * len(secs))[i])
        if kind == 'set': body += b'\1' + struct.pack('<IIH', t, s * 1000, (i + 1) % 2)
        if kind == 'round': body += b'\1' + struct.pack('<IIIB', t, t + s, s * 1000, 14)
        t += s
    return bytes([14, 16]) + struct.pack('<HI4sH', 100, len(body), b'.FIT', 0) + body


SECS = [120 + i for i in range(16)]
WANT = [sync.clock(s) for s in SECS]
STATIONS = ['500m run', 'Ski erg'] * 8


def act(data, kind='HIIT', slot='PM'):
    x = {'id': '1', 'date': '2026-12-22', 'slot': slot, 'kind': kind, 'miles': 2.5, 'location': ''}
    sync.garmin_api.activity_file = lambda _id: data
    sync.add_segments(x)
    return x


def hyrox(times=(), slot='PM'):
    base = ['2026-12-22', slot, 'Interval Training: Hyrox']
    times = list(times) + [''] * (16 - len(times))
    return [base + [''] * 13] + [base + ['', i + 1, n, '', 'Interval', times[i], '', '', '', '', 'Interval', '', ''] for i, n in enumerate(STATIONS)]


times = lambda res: [r[8] for r in res['rows'] if r[4]]
done = lambda res: [r[14] for r in res['rows'] if not r[4]]

for kind in ('lap', 'set', 'round'):
    x = act(make(kind, SECS)); r = sync.merge([], hyrox(), [x])
    ok((times(r), done(r)), (WANT, [True]), f'16 {kind}s fill 16 stations and mark complete')
x = act(make('lap', SECS + [6])); r = sync.merge([], hyrox(), [x])
ok(times(r), WANT, 'a few seconds after the last press are dropped')
x['stations'] = r['stations'].get('1')
ok(len(sync.laps_cell(x, 16).split('; ')), 16, 'laps cell has 16 entries')
ok(sync.laps_cell(x, 16).split('; ')[1], '2:01|141|141', 'laps cell: time and heart rate per press')
x = act(make('lap', SECS + [30, 40], [0] * 7 + [2] + [0] * 10)); r = sync.merge([], hyrox(), [x])
ok(len(x['segs']['laps']), 17, 'Auto Lap folded into the next press')
ok(set(times(r)), {''}, 'wrong count leaves every station blank')
ok(done(r), [True], 'wrong count still marks the workout complete')
r = sync.merge([], hyrox(['9:99']), [act(make('lap', SECS))])
ok(times(r), ['9:99'] + [''] * 15, 'typed times are never overwritten')
r = sync.merge([], hyrox(), [act(make('lap', SECS), 'Run')])
ok((times(r), r['links'], r['rows'][0][3]), (WANT, {'1': 'PM'}, ''), 'recorded as a Run: still the Hyrox, no extra session')
r = sync.merge([], hyrox(slot='AM'), [act(make('lap', SECS))])
ok((times(r), r['links']), (WANT, {'1': 'AM'}), 'planned AM, done PM: matched')
r = sync.merge([], hyrox(), [], [act(make('lap', SECS))])
ok((times(r), done(r)), (WANT, [True]), 'Hyrox synced from the phone after Garmin: filled on a later run')
r = sync.merge([], hyrox(WANT), [], [act(make('lap', SECS))])
ok(r['keys'], [], 'already filled: later runs change nothing')
ok(act(b'junk')['segs'], None, 'unreadable file does not break the sync')
print(f'\n{fails} FAILED' if fails else '\nALL PASSED')
sys.exit(bool(fails))
