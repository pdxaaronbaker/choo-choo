"""Garmin Connect Personal API client (read only). Key comes from Keychain."""
import json, os, subprocess, time, urllib.parse

# macOS's built-in Python can't do TLS 1.3, which Garmin requires, so HTTP
# goes through the system curl. Auth headers go in over stdin (-H @-) so the
# key and token never show up in the process list.
def _curl(url, header, method='GET', accept='application/json'):
    r = subprocess.run(['curl', '-sS', '--fail-with-body', '-X', method, '-H', '@-', '-H', f'Accept: {accept}', url],
                       input=header + '\n', capture_output=True, text=True)
    if r.returncode != 0:
        raise RuntimeError(f'Garmin {method} {url.split("?")[0]} failed: {r.stderr.strip()} {r.stdout[:300]}')
    return r.stdout

HOST = 'https://personal.connectapi.garmin.com'
TOKEN_URL = HOST + '/personalapitoken-service/personal-api/personal-api-key/token'
CACHE = os.path.expanduser('~/.choo-choo/garmin-token.json')


def api_key():
    return subprocess.run(['security', 'find-generic-password', '-a', os.environ.get('USER', 'Aaron'), '-s', 'choo-choo-garmin', '-w'],
                          capture_output=True, text=True, check=True).stdout.strip()


def _token():
    try:
        c = json.load(open(CACHE))
        if c.get('exp', 0) > time.time() + 3600:
            return c['token']
    except Exception:
        pass
    raw = _curl(TOKEN_URL, f'Authorization: ApiKey {api_key()}', 'POST', accept='*/*')
    try:
        d = json.loads(raw)
        tok = d.get('access_token') or d.get('accessToken') or d.get('token') or raw
    except ValueError:
        tok = raw.strip()
    exp = time.time() + 23 * 3600
    fd = os.open(CACHE, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
    with os.fdopen(fd, 'w') as f:
        json.dump({'token': tok, 'exp': exp}, f)
    return tok


def get(path, params=None):
    url = HOST + path + ('?' + urllib.parse.urlencode(params) if params else '')
    return json.loads(_curl(url, f'Authorization: Bearer {_token()}'))


def activities(start_date, end_date, limit=100):
    return get('/activitylist-service/activities/search/activities', {'start': 0, 'limit': limit, 'startDate': start_date, 'endDate': end_date})


def activity(activity_id):
    return get(f'/activity-service/activity/{activity_id}')


def activity_file(activity_id):
    """The original recording (a zip holding a FIT file), as bytes."""
    r = subprocess.run(['curl', '-sS', '--fail', '-L', '-H', '@-', '-H', 'Accept: */*', f'{HOST}/download-service/files/activity/{activity_id}'],
                       input=f'Authorization: Bearer {_token()}\n'.encode(), capture_output=True, timeout=120)
    if r.returncode != 0:
        raise RuntimeError(f'Garmin file {activity_id} failed: {r.stderr.decode(errors="replace").strip()}')
    return r.stdout
