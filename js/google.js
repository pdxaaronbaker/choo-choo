// Google sign-in (OAuth implicit redirect flow) and Sheets API calls.
// Redirect flow instead of a popup because popups break in iOS home screen apps.

const SCOPE = 'https://www.googleapis.com/auth/spreadsheets';
const TOKEN_KEY = 'cc.token';

export const auth = {
  token() {
    try {
      const t = JSON.parse(localStorage.getItem(TOKEN_KEY) || 'null');
      if (t && t.exp > Date.now() + 60_000) return t.value;
    } catch {}
    return null;
  },

  // Call once on page load. Picks up the token Google put in the URL hash.
  handleRedirect() {
    if (!location.hash.includes('access_token=')) {
      if (location.hash.includes('error=')) {
        const p = new URLSearchParams(location.hash.slice(1));
        const back = p.get('state') || '';
        history.replaceState(null, '', location.pathname + location.search + (back ? '#' + decodeURIComponent(back) : ''));
        return { error: p.get('error') };
      }
      return null;
    }
    const p = new URLSearchParams(location.hash.slice(1));
    const value = p.get('access_token');
    const exp = Date.now() + (parseInt(p.get('expires_in') || '3600', 10) * 1000);
    localStorage.setItem(TOKEN_KEY, JSON.stringify({ value, exp }));
    const back = p.get('state') || '';
    history.replaceState(null, '', location.pathname + location.search + (back ? '#' + decodeURIComponent(back) : ''));
    return { ok: true };
  },

  // True if this phone has signed in before (token may be expired) and not signed out.
  signedInBefore() {
    return !!localStorage.getItem(TOKEN_KEY);
  },

  // silent: renew without showing Google's screen (prompt=none). Google sends
  // back an error instead if it needs you to tap something.
  signIn(clientId, returnHash = location.hash, silent = false) {
    const redirect = location.origin + location.pathname;
    const q = new URLSearchParams({
      client_id: clientId,
      redirect_uri: redirect,
      response_type: 'token',
      scope: SCOPE,
      include_granted_scopes: 'true',
      state: encodeURIComponent((returnHash || '').replace(/^#/, '')),
    });
    const hint = localStorage.getItem('cc.hint');
    if (hint) q.set('login_hint', hint);
    if (silent) q.set('prompt', 'none');
    location.href = 'https://accounts.google.com/o/oauth2/v2/auth?' + q.toString();
  },

  signOut() {
    const t = this.token();
    localStorage.removeItem(TOKEN_KEY);
    if (t) fetch('https://oauth2.googleapis.com/revoke?token=' + t, { method: 'POST' }).catch(() => {});
  },
};

export class AuthError extends Error {}

export class SheetsClient {
  constructor(cfg) {
    this.cfg = cfg;
  }

  async call(path, opts = {}) {
    const token = auth.token();
    if (!token) throw new AuthError('signed out');
    const res = await fetch(`https://sheets.googleapis.com/v4/spreadsheets/${this.cfg.spreadsheetId}${path}`, {
      ...opts,
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', ...(opts.headers || {}) },
    });
    if (res.status === 401) {
      // Expired, but remember this phone signed in before so it can renew quietly.
      localStorage.setItem(TOKEN_KEY, JSON.stringify({ value: '', exp: 0 }));
      throw new AuthError('token expired');
    }
    if (!res.ok) {
      let msg = res.statusText;
      try { msg = (await res.json()).error.message; } catch {}
      throw new Error(`Sheets ${res.status}: ${msg}`);
    }
    return res.json();
  }

  q(tab, range) {
    return `'${tab.replace(/'/g, "''")}'!${range}`;
  }

  async loadAll() {
    const ranges = [this.q(this.cfg.sourceTab, 'A1:K'), this.q(this.cfg.appTab, 'A2:P')];
    const params = ranges.map((r) => 'ranges=' + encodeURIComponent(r)).join('&');
    const data = await this.call(`/values:batchGet?${params}&valueRenderOption=FORMATTED_VALUE`);
    // The Garmin tab is filled by the server Mac. Missing tab means no Garmin data.
    const garminRows = await this.call(`/values/${encodeURIComponent(this.q('Garmin', 'A2:AB'))}?valueRenderOption=UNFORMATTED_VALUE`)
      .then((d) => d.values || []).catch((e) => { if (e instanceof AuthError) throw e; return []; });
    return {
      sourceRows: data.valueRanges[0].values || [],
      appRows: data.valueRanges[1].values || [],
      garminRows,
    };
  }

  async loadAppRows() {
    const data = await this.call(`/values/${encodeURIComponent(this.q(this.cfg.appTab, 'A2:P'))}?valueRenderOption=FORMATTED_VALUE`);
    return data.values || [];
  }

  // Rewrites the app tab body. Writes first, then clears leftover rows below,
  // so a failed call never leaves the tab empty.
  // Make sure the tab has room (Sheets rejects writes past the grid).
  async ensureGrid(rowsNeeded, colsNeeded = 16) {
    if (!this.grid) {
      const meta = await this.call('?fields=sheets.properties');
      const sh = meta.sheets.map((x) => x.properties).find((p) => p.title === this.cfg.appTab);
      if (!sh) throw new Error(`Tab "${this.cfg.appTab}" not found in the sheet.`);
      this.grid = { id: sh.sheetId, rows: sh.gridProperties.rowCount, cols: sh.gridProperties.columnCount };
    }
    const requests = [];
    if (this.grid.rows < rowsNeeded + 200) requests.push({ appendDimension: { sheetId: this.grid.id, dimension: 'ROWS', length: rowsNeeded + 2000 - this.grid.rows } });
    if (this.grid.cols < colsNeeded) requests.push({ appendDimension: { sheetId: this.grid.id, dimension: 'COLUMNS', length: colsNeeded - this.grid.cols } });
    if (!requests.length) return;
    await this.call(':batchUpdate', { method: 'POST', body: JSON.stringify({ requests }) });
    this.grid = null; // re-read next time
  }

  async writeAppRows(rows) {
    await this.ensureGrid(rows.length + 1);
    if (rows.length) {
      await this.call('/values:batchUpdate', {
        method: 'POST',
        body: JSON.stringify({
          valueInputOption: 'RAW',
          data: [{ range: this.q(this.cfg.appTab, `A2:P${rows.length + 1}`), values: rows }],
        }),
      });
    }
    await this.call('/values:batchClear', {
      method: 'POST',
      body: JSON.stringify({ ranges: [this.q(this.cfg.appTab, `A${rows.length + 2}:P`)] }),
    });
  }
}
