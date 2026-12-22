"""Read lap-button segments out of a Garmin activity file (FIT). No packages needed.

Runs store presses as laps. HIIT may store them as sets (active / rest) or rounds
instead, so every kind is read and the caller picks the one that fits.
"""
import io, struct, zipfile

TYPES = {0: ('B', 1, 255), 1: ('b', 1, 127), 2: ('B', 1, 255), 3: ('h', 2, 32767), 4: ('H', 2, 65535),
         5: ('i', 4, 2147483647), 6: ('I', 4, 4294967295), 7: ('s', 1, None), 8: ('f', 4, None), 9: ('d', 8, None),
         10: ('B', 1, 0), 11: ('H', 2, 0), 12: ('I', 4, 0), 13: ('B', 1, 255), 14: ('q', 8, None),
         15: ('Q', 8, 2 ** 64 - 1), 16: ('Q', 8, 0)}
RECORD, LAP, SET, SPLIT = 20, 19, 225, 312
AUTO_TRIGGERS = (1, 2)  # time and distance: Auto Lap, not a button press


def messages(b):
    if b[:2] == b'PK':
        z = zipfile.ZipFile(io.BytesIO(b))
        b = z.read(next(n for n in z.namelist() if n.lower().endswith('.fit')))
    if b[8:12] != b'.FIT':
        raise ValueError('not a FIT file')
    p, defs = b[0], {}
    end = p + struct.unpack('<I', b[4:8])[0]
    while p < end:
        h = b[p]; p += 1
        if h & 0x80:
            local = (h >> 5) & 3
        else:
            local = h & 15
            if h & 0x40:
                e = '>' if b[p + 1] else '<'
                num = struct.unpack(e + 'H', b[p + 2:p + 4])[0]
                n = b[p + 4]; p += 5
                fields = [tuple(b[p + 3 * i:p + 3 * i + 3]) for i in range(n)]; p += 3 * n
                dev = 0
                if h & 0x20:
                    k = b[p]; p += 1
                    dev = sum(b[p + 3 * i + 1] for i in range(k)); p += 3 * k
                defs[local] = (e, num, fields, dev)
                continue
        e, num, fields, dev = defs[local]
        m = {}
        for f, size, base in fields:
            c, s, bad = TYPES.get(base & 31, ('B', 1, 255))
            raw = b[p:p + size]; p += size
            if c == 's' or size < s:
                continue
            v = [None if x == bad else x for x in struct.unpack(e + c * (size // s), raw[:size // s * s])]
            m[f] = v[0] if len(v) == 1 else v
        p += dev
        yield num, m


def segments(b):
    """{'laps': [...], 'sets': [...], 'active sets': [...], 'rounds': [...]}, each a list of
    {sec, m, avgHR, maxHR} in order."""
    hr, laps, sets, rounds = [], [], [], []
    carry = None
    for num, m in messages(b):
        if num == RECORD and m.get(253) and m.get(3):
            hr.append((m[253], m[3]))
        elif num == LAP and m.get(2):
            seg = {'start': m[2], 'end': m.get(253) or m[2], 'sec': (m.get(8) or m.get(7) or 0) / 1000, 'm': (m.get(9) or 0) / 100}
            if carry:  # fold Auto Laps into the button press that ends the segment
                seg.update(start=carry['start'], sec=seg['sec'] + carry['sec'], m=seg['m'] + carry['m'])
            carry = seg if m.get(24) in AUTO_TRIGGERS else None
            if not carry:
                laps.append(seg)
        elif num == SET and m.get(6) and m.get(0):
            sets.append({'start': m[6], 'end': m[6] + m[0] / 1000, 'sec': m[0] / 1000, 'm': 0, 'active': m.get(5) == 1})
        elif num == SPLIT and m.get(9) and m.get(0) == 14:  # WORKOUT_ROUND
            sec = (m.get(2) or m.get(1) or 0) / 1000
            rounds.append({'start': m[9], 'end': m.get(27) or m[9] + sec, 'sec': sec, 'm': (m.get(3) or 0) / 100})
    if carry:
        laps.append(carry)
    out = {'laps': laps, 'sets': sets, 'active sets': [s for s in sets if s['active']], 'rounds': rounds}
    for segs in out.values():
        segs.sort(key=lambda s: s['start'])
        for s in segs:
            beats = [v for t, v in hr if s['start'] <= t < s['end']]
            s['avgHR'] = round(sum(beats) / len(beats)) if beats else None
            s['maxHR'] = max(beats) if beats else None
    return out


def best(segs, want=None):
    """Pick the list matching the number of stations, else the most detailed one.
    A few seconds after the last press (before stopping the watch) is not a segment."""
    lists = []
    for name, s in segs.items():
        if len(s) > 1 and s[-1]['sec'] < 20:
            s = s[:-1]
        lists.append((name, s))
    for name, s in lists:
        if want and len(s) == want:
            return name, s
    name, s = max(lists, key=lambda x: len(x[1]))
    return (name, s) if len(s) > 1 else ('', [])
