"""Minimal Google Sheets client for a service account, no extra packages.
Signs the JWT with the system openssl so nothing needs pip installing."""
import base64, json, subprocess, tempfile, time, urllib.parse, urllib.request, os

SA_PATH = os.path.expanduser('~/.choo-choo/google-sa.json')
SCOPE = 'https://www.googleapis.com/auth/spreadsheets'


def _b64(b):
    return base64.urlsafe_b64encode(b).rstrip(b'=').decode()


def access_token():
    sa = json.load(open(SA_PATH))
    now = int(time.time())
    head = _b64(json.dumps({'alg': 'RS256', 'typ': 'JWT'}).encode())
    claim = _b64(json.dumps({'iss': sa['client_email'], 'scope': SCOPE, 'aud': sa['token_uri'], 'iat': now, 'exp': now + 3600}).encode())
    msg = f'{head}.{claim}'.encode()
    with tempfile.NamedTemporaryFile('w', delete=True, dir=os.path.dirname(SA_PATH)) as kf:
        os.chmod(kf.name, 0o600)
        kf.write(sa['private_key']); kf.flush()
        sig = subprocess.run(['openssl', 'dgst', '-sha256', '-sign', kf.name], input=msg, capture_output=True, check=True).stdout
    jwt = f'{head}.{claim}.{_b64(sig)}'
    body = urllib.parse.urlencode({'grant_type': 'urn:ietf:params:oauth:grant-type:jwt-bearer', 'assertion': jwt}).encode()
    return json.load(urllib.request.urlopen(urllib.request.Request(sa['token_uri'], data=body)))['access_token']


class Sheets:
    def __init__(self, spreadsheet_id):
        self.id = spreadsheet_id
        self.token = access_token()

    def call(self, path, method='GET', body=None):
        url = f'https://sheets.googleapis.com/v4/spreadsheets/{self.id}{path}'
        req = urllib.request.Request(url, method=method, data=json.dumps(body).encode() if body is not None else None,
                                     headers={'Authorization': f'Bearer {self.token}', 'Content-Type': 'application/json'})
        return json.load(urllib.request.urlopen(req))

    def get(self, rng):
        return self.call('/values/' + urllib.parse.quote(rng)).get('values', [])

    def put(self, rng, values):
        return self.call('/values/' + urllib.parse.quote(rng) + '?valueInputOption=RAW', 'PUT', {'values': values})

    def tabs(self):
        return {s['properties']['title']: s['properties'] for s in self.call('?fields=sheets.properties')['sheets']}

    def batch(self, requests):
        return self.call(':batchUpdate', 'POST', {'requests': requests})
