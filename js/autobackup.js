// پشتیبان خودکار داخلی: پس از هر تغییر یادآور، نسخه‌ای در IndexedDB همین مرورگر
// ذخیره می‌کند و ۱۰ نسخهٔ آخر را نگه می‌دارد. بدون هیچ سرور یا وابستگی بیرونی.
import { store } from './store.js';

export const MAX_SNAPSHOTS = 10;
const DB_NAME = 'yadam-autobackup';
const DB_VERSION = 1;
const STORE_NAME = 'snapshots';
const PREF_KEY = 'yadam.pwa.autobackup.enabled';
const DEBOUNCE_MS = 900;

const cache = {
  enabled: true,
  supported: typeof indexedDB !== 'undefined',
  loaded: false,
  error: '',
  snapshots: [],
  last: null,
};
let timer = null;
let pendingLabel = '';
let queue = Promise.resolve();
let initialized = false;
const listeners = new Set();

// ---------- توابع خالص (قابل تست در Node) ----------
export function trimSnapshots(entries, max = MAX_SNAPSHOTS) {
  const limit = Math.max(0, Math.floor(Number(max) || 0));
  if (!Array.isArray(entries)) return [];
  return entries
    .filter((e) => e && Number.isFinite(Number(e.at)))
    .slice()
    .sort((a, b) => Number(b.at) - Number(a.at))
    .slice(0, limit);
}

export function countActiveReminders(snapshotJson) {
  try {
    const s = typeof snapshotJson === 'string' ? JSON.parse(snapshotJson) : snapshotJson;
    if (!s || !Array.isArray(s.reminders)) return 0;
    return s.reminders.filter((r) => r && r.status === 0).length;
  } catch (_) {
    return 0;
  }
}

// ---------- ترجیحات ----------
export function isEnabled() {
  try {
    return localStorage.getItem(PREF_KEY) !== '0';
  } catch (_) {
    return true;
  }
}

function notify() {
  listeners.forEach((fn) => { try { fn(); } catch (_) { /* ignore */ } });
}

export function onChange(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function getStatus() {
  return {
    enabled: cache.supported ? isEnabled() : false,
    supported: cache.supported,
    loaded: cache.loaded,
    error: cache.error,
    snapshots: cache.snapshots.map((e) => ({ ...e })),
    last: cache.last ? { ...cache.last } : null,
  };
}

// ---------- IndexedDB ----------
function reqPromise(req) {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('idb request failed'));
  });
}

function txDone(tx) {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error || new Error('idb transaction failed'));
    tx.onabort = () => reject(tx.error || new Error('idb transaction aborted'));
  });
}

function openDb() {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') { reject(new Error('unsupported')); return; }
    let req;
    try { req = indexedDB.open(DB_NAME, DB_VERSION); } catch (err) { reject(err); return; }
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        const os = db.createObjectStore(STORE_NAME, { keyPath: 'id', autoIncrement: true });
        os.createIndex('at', 'at');
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('idb open failed'));
    req.onblocked = () => reject(new Error('idb blocked'));
  });
}

function enqueue(fn) {
  const run = queue.then(fn, fn);
  queue = run.catch(() => { /* خطا در گام بعدی تکرار نشود */ });
  return run;
}

function metaOf(e) {
  return { id: e.id, at: e.at, label: e.label || 'تغییر یادآورها', count: Number(e.count) || 0 };
}

async function addEntry(entry) {
  const db = await openDb();
  try {
    const tx1 = db.transaction(STORE_NAME, 'readwrite');
    const addReq = tx1.objectStore(STORE_NAME).add(entry);
    await txDone(tx1);
    entry.id = addReq.result;

    const tx2 = db.transaction(STORE_NAME, 'readwrite');
    const os2 = tx2.objectStore(STORE_NAME);
    const allReq = os2.getAll();
    allReq.onsuccess = () => {
      const keep = new Set(trimSnapshots(allReq.result, MAX_SNAPSHOTS).map((e) => e.id));
      for (const e of allReq.result) {
        if (!keep.has(e.id)) os2.delete(e.id);
      }
    };
    await txDone(tx2);
    return entry;
  } finally {
    db.close();
  }
}

async function getEntry(id) {
  const db = await openDb();
  try {
    const tx = db.transaction(STORE_NAME, 'readonly');
    return await reqPromise(tx.objectStore(STORE_NAME).get(Number(id)));
  } finally {
    db.close();
  }
}

async function readAllEntries() {
  const db = await openDb();
  try {
    const tx = db.transaction(STORE_NAME, 'readonly');
    const all = await reqPromise(tx.objectStore(STORE_NAME).getAll());
    return trimSnapshots(all, MAX_SNAPSHOTS);
  } finally {
    db.close();
  }
}

async function reloadMeta() {
  const all = await readAllEntries();
  cache.snapshots = all.map(metaOf);
  cache.last = cache.snapshots[0] || null;
}

function handleError(err) {
  console.warn('پشتیبان خودکار در دسترس نیست', err);
  cache.supported = false;
  cache.error = 'پشتیبان خودکار در این مرورگر در دسترس نیست؛ از پشتیبان JSON استفاده کن.';
  cache.snapshots = [];
  cache.last = null;
}

// ---------- عملیات عمومی ----------
function cancelPending() {
  if (timer) clearTimeout(timer);
  timer = null;
  pendingLabel = '';
}

function scheduleSnapshot(label) {
  if (!isEnabled() || !cache.supported) return;
  pendingLabel = label || pendingLabel || 'تغییر یادآورها';
  if (timer) clearTimeout(timer);
  timer = setTimeout(() => {
    timer = null;
    const l = pendingLabel;
    pendingLabel = '';
    captureNow(l);
  }, DEBOUNCE_MS);
}

export function setEnabled(on) {
  const val = !!on;
  try { localStorage.setItem(PREF_KEY, val ? '1' : '0'); } catch (_) { /* ignore */ }
  if (!val) cancelPending();
  notify();
  return val;
}

export function refresh() {
  if (!cache.supported) {
    cache.loaded = true;
    return Promise.resolve(getStatus());
  }
  return enqueue(async () => {
    try {
      await reloadMeta();
    } catch (err) {
      handleError(err);
    }
    cache.loaded = true;
    notify();
    return getStatus();
  });
}

export function captureNow(label = 'تغییر یادآورها') {
  if (timer) { clearTimeout(timer); timer = null; pendingLabel = ''; }
  return enqueue(async () => {
    if (!isEnabled() || !cache.supported) return null;
    try {
      const snap = store.snapshot();
      const entry = await addEntry({
        at: Date.now(),
        label: String(label || 'تغییر یادآورها'),
        count: countActiveReminders(snap),
        snapshot: snap,
      });
      await reloadMeta();
      notify();
      return metaOf(entry);
    } catch (err) {
      handleError(err);
      notify();
      return null;
    }
  });
}

export function clearAll() {
  cancelPending();
  return enqueue(async () => {
    if (!cache.supported) { notify(); return; }
    try {
      const db = await openDb();
      try {
        const tx = db.transaction(STORE_NAME, 'readwrite');
        tx.objectStore(STORE_NAME).clear();
        await txDone(tx);
      } finally {
        db.close();
      }
      cache.snapshots = [];
      cache.last = null;
    } catch (err) {
      handleError(err);
    }
    notify();
  });
}

export function restoreById(id) {
  return enqueue(async () => {
    if (!cache.supported) return { ok: false, error: cache.error || 'پشتیبان خودکار در دسترس نیست.' };
    try {
      const entry = await getEntry(id);
      if (!entry || typeof entry.snapshot !== 'string') {
        return { ok: false, error: 'این نسخه پیدا نشد.' };
      }
      const pre = store.snapshot();
      await addEntry({
        at: Date.now(),
        label: 'پیش از بازگردانی',
        count: countActiveReminders(pre),
        snapshot: pre,
      });
      const ok = store.restoreSnapshot(entry.snapshot, { keepSettings: true, label: null });
      if (!ok) return { ok: false, error: 'این نسخه قابل بازگردانی نیست.' };
      await reloadMeta();
      notify();
      return { ok: true };
    } catch (err) {
      handleError(err);
      notify();
      return { ok: false, error: 'بازگردانی نسخه ممکن نشد.' };
    }
  });
}

export function initAutoBackup() {
  if (!initialized) {
    initialized = true;
    store.subscribe(() => {
      const label = store.getLastAction ? store.getLastAction() : null;
      if (!label) return;
      scheduleSnapshot(label);
    });
    if (typeof window !== 'undefined') {
      window.addEventListener('storage', (e) => {
        if (e.key === PREF_KEY && !isEnabled()) cancelPending();
      });
    }
  }
  return refresh();
}
