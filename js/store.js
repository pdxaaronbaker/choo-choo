// App state, local persistence and sync to the sheet.
// Every edit lands in localStorage first, so a dead gym signal or an expired
// sign-in never loses a set. The sync queue pushes changes when it can.

import { parseTrainingPlan, parseAppRows, parseGarminRows, splitCombined, normalizeGroups, isIntervalType, toStations, sessionToRows, sessionKey, sortSessions, History } from './core.js?v=47';
import { SheetsClient, AuthError } from './google.js?v=47';
import { demoSourceRows } from './demo.js?v=47';

const LS = {
  cache: 'cc.cache',
  app: 'cc.app',
  dirty: 'cc.dirty',
  demoSheet: 'cc.demoSheet',
};

const load = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } };
const save = (k, v) => localStorage.setItem(k, JSON.stringify(v));

export class Store {
  constructor(cfg) {
    this.cfg = cfg;
    if (cfg.appTab.trim().toLowerCase() === cfg.sourceTab.trim().toLowerCase()) {
      throw new Error('Write tab and history tab cannot be the same. Check config.js.');
    }
    this.demo = cfg.demo;
    this.client = new SheetsClient(cfg);
    const cache = load(LS.cache, null);
    this.sheetSessions = cache ? cache.sheet : [];
    // The saved copy may come from an older app version: turn old Hyrox rows into
    // stations here too, so copying works before (or without) a fresh sync.
    for (const x of this.sheetSessions) if (isIntervalType(x.type)) x.exercises = toStations(x.exercises);
    this.loadedAt = cache ? cache.at : 0;
    this.garmin = ((cache && cache.garmin) || []).map((a) => ({ laps: [], ...a }));
    this.appSessions = load(LS.app, []);
    this.dirty = new Set(load(LS.dirty, []));
    // Sessions saved on this phone before combined lifts were split: split them and resync.
    for (const s of this.appSessions) {
      const before = s.exercises.length;
      s.exercises = normalizeGroups(splitCombined(s.exercises));
      if (s.exercises.length !== before) this.dirty.add(sessionKey(s.date, s.slot));
    }
    this.status = { syncing: false, error: '', needsAuth: false };
    this.listeners = new Set();
    this.rebuild();
  }

  on(fn) { this.listeners.add(fn); return () => this.listeners.delete(fn); }
  emit() { for (const fn of this.listeners) fn(); }

  rebuild() {
    sortSessions(this.appSessions);
    this.history = new History([...this.sheetSessions, ...this.appSessions]);
  }

  persist() {
    save(LS.app, this.appSessions);
    save(LS.dirty, [...this.dirty]);
  }

  // ----- reads -----

  sessionsOn(date) {
    const app = this.appSessions.filter((s) => s.date === date);
    const sheet = this.sheetSessions.filter((s) => s.date === date);
    return { app, sheet };
  }

  shownOn(date) {
    const { app, sheet } = this.sessionsOn(date);
    const slots = new Set(app.map((s) => s.slot));
    return [...app, ...sheet.filter((s) => !slots.has(s.slot))].sort((a, b) => a.slot.localeCompare(b.slot));
  }

  garminFor(date, slot) {
    return this.garmin.filter((a) => a.date === date && a.slot === slot);
  }

  get(key) {
    return this.appSessions.find((s) => sessionKey(s.date, s.slot) === key) || null;
  }

  // ----- writes -----

  upsert(session) {
    const key = sessionKey(session.date, session.slot);
    const i = this.appSessions.findIndex((s) => sessionKey(s.date, s.slot) === key);
    session.source = 'app';
    session.id = `app:${session.date}:${session.slot}`;
    if (i >= 0) this.appSessions[i] = session; else this.appSessions.push(session);
    this.dirty.add(key);
    this.rebuild();
    this.persist();
    this.emit();
    this.scheduleSync();
  }

  remove(key) {
    this.appSessions = this.appSessions.filter((s) => sessionKey(s.date, s.slot) !== key);
    this.dirty.add(key);
    this.rebuild();
    this.persist();
    this.emit();
    this.scheduleSync();
  }

  // Move a session to another date/slot (two keys change).
  move(oldKey, session) {
    this.appSessions = this.appSessions.filter((s) => sessionKey(s.date, s.slot) !== oldKey);
    this.dirty.add(oldKey);
    this.upsert(session);
  }

  // ----- sync -----

  scheduleSync(delay = 2500) {
    clearTimeout(this._t);
    this._t = setTimeout(() => this.sync(), delay);
  }

  async refresh() {
    this.status.error = '';
    this.status.syncing = true;
    this.emit();
    try {
      let sourceRows, appRows, garminRows = [];
      if (this.demo) {
        sourceRows = demoSourceRows();
        appRows = load(LS.demoSheet, []);
        garminRows = load('cc.demoGarmin', []);
      } else {
        ({ sourceRows, appRows, garminRows } = await this.client.loadAll());
      }
      this.sheetSessions = parseTrainingPlan(sourceRows);
      this.garmin = parseGarminRows(garminRows);
      this.loadedAt = Date.now();
      save(LS.cache, { sheet: this.sheetSessions, garmin: this.garmin, at: this.loadedAt });
      this.mergeRemote(parseAppRows(appRows));
      this.status.needsAuth = false;
    } catch (e) {
      this.fail(e);
    }
    this.status.syncing = false;
    this.rebuild();
    this.emit();
    if (this.dirty.size) this.sync();
  }

  // Remote rows win, except sessions with unsynced local edits.
  mergeRemote(remote) {
    const local = new Map(this.appSessions.map((s) => [sessionKey(s.date, s.slot), s]));
    const merged = [];
    for (const r of remote) {
      const k = sessionKey(r.date, r.slot);
      if (this.dirty.has(k)) continue;
      merged.push(r);
    }
    for (const k of this.dirty) if (local.has(k)) merged.push(local.get(k));
    this.appSessions = merged;
    this.persist();
  }

  async sync() {
    if (!this.dirty.size || this.status.syncing) return;
    this.status.syncing = true;
    this.status.error = '';
    this.emit();
    const keys = [...this.dirty];
    const snap = new Map(keys.map((k) => [k, JSON.stringify(this.get(k))]));
    try {
      // Re-read the tab right before writing so edits made in the sheet by hand survive.
      const rows = this.demo ? load(LS.demoSheet, []) : await this.client.loadAppRows();
      const remote = new Map(parseAppRows(rows).map((s) => [sessionKey(s.date, s.slot), s]));
      for (const k of keys) {
        const local = this.get(k);
        if (local) remote.set(k, local); else remote.delete(k);
      }
      const all = sortSessions([...remote.values()]);
      const stamp = new Date().toISOString();
      const out = all.flatMap((s) => sessionToRows(s, stamp));
      if (this.demo) save(LS.demoSheet, out);
      else await this.client.writeAppRows(out);
      // Only clear keys that weren't edited again while this write was in flight.
      for (const k of keys) if (JSON.stringify(this.get(k)) === snap.get(k)) this.dirty.delete(k);
      this.persist();
      if (this.dirty.size) this.scheduleSync(500);
      this.status.needsAuth = false;
    } catch (e) {
      this.fail(e);
    }
    this.status.syncing = false;
    this.emit();
  }

  fail(e) {
    if (e instanceof AuthError) {
      this.status.needsAuth = true;
      this.status.error = 'Sign in to sync';
    } else {
      this.status.error = navigator.onLine === false ? 'Offline. Changes saved on this phone.' : e.message || String(e);
    }
    console.error(e);
  }
}
