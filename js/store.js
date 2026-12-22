// ذخیره‌سازی آفلاین یادآورها، نوبت‌ها، تاریخچه و تنظیمات روی localStorage.
// مدل داده با Reminder اندروید سازگار است تا پشتیبان JSON قابل تبادل باشد.
import { displayTitle, normalizeForParse } from './core/persian.js';
import { fa, fromDate, toDate, formatTime, formatNumeric, relativeDay, weekdayName } from './core/jalali.js';
import {
  REPEAT_NONE, REPEAT_DAILY, REPEAT_WEEKLY, REPEAT_MONTHLY, REPEAT_EVERY_N_DAYS, REPEAT_YEARLY,
  isRepeating, nextAfter, repeatSummary, weekdayBitForDate,
} from './core/recurrence.js';

const KEY = 'yadam.pwa.state.v1';
const HISTORY_DAYS = 90;
const MAX_BACKUP_ITEMS = 5000;
const MIN_TIME_MS = Date.UTC(2000, 0, 1);
const MAX_TIME_MS = Date.UTC(2100, 0, 1);
const MIN_EPOCH_DAY = Math.floor(MIN_TIME_MS / 86400000);
const MAX_EPOCH_DAY = Math.floor(MAX_TIME_MS / 86400000);
const DAY_MS = 86400000;

export const CATEGORY_PRESETS = ['کار', 'شخصی', 'سلامت', 'خانه', 'خرید'];

export function normalizeCategory(raw) {
  const s = displayTitle(raw || '').slice(0, 24).trim();
  if (!s) return '';
  const check = normalizeForParse(s).replace(/ /g, '');
  if (check === 'عمومی' || check === 'عمومى') return '';
  return s;
}
export function categoryLabel(raw) {
  const n = normalizeCategory(raw);
  return n || 'عمومی';
}

export function epochDay(date) {
  return Math.floor(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / DAY_MS);
}
export function dateFromEpochDay(day) {
  const d = new Date(day * DAY_MS);
  return new Date(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
}
export function dateKey(date) {
  const [jy, jm, jd] = fromDate(date);
  return `${jy}-${jm}-${jd}`;
}
export function startOfDay(date) {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}
export function combineDateTime(date, time) {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate(), time.hour, time.minute, 0, 0);
}
export function normalizeRepeatType(v) {
  const n = Number(v) || 0;
  return n >= 0 && n <= 5 ? n : 0;
}

function emptyState() {
  return {
    schema: 1,
    meta: { nextId: 1, nextOccId: 1 },
    reminders: [],
    occurrences: [],
    settings: { darkMode: 'auto', serverUrl: '', pushEnabled: false },
  };
}

let state = emptyState();
let listeners = new Set();
let lastAction = null;

function load() {
  lastAction = null;
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return;
    const parsed = JSON.parse(raw);
    if (!parsed || !Array.isArray(parsed.reminders)) return;
    const base = emptyState();
    state = {
      schema: 1,
      meta: {
        nextId: Math.max(1, Number(parsed.meta?.nextId) || 1, ...parsed.reminders.map((r) => (Number(r.id) || 0) + 1)),
        nextOccId: Math.max(1, Number(parsed.meta?.nextOccId) || 1, ...(parsed.occurrences || []).map((o) => (Number(o.id) || 0) + 1)),
      },
      reminders: parsed.reminders.filter((r) => r && typeof r === 'object'),
      occurrences: Array.isArray(parsed.occurrences) ? parsed.occurrences.filter((o) => o && typeof o === 'object') : [],
      settings: { ...base.settings, ...(parsed.settings || {}) },
    };
    purgeHistory();
  } catch (err) {
    console.warn('خواندن داده‌های ذخیره‌شده ناموفق بود', err);
    state = emptyState();
  }
}

function save() {
  try {
    localStorage.setItem(KEY, JSON.stringify(state));
  } catch (err) {
    console.warn('ذخیره‌سازی ناموفق بود', err);
  }
  listeners.forEach((fn) => { try { fn(); } catch (_) { /* ignore */ } });
}

function purgeHistory(now = Date.now()) {
  const cutoff = now - HISTORY_DAYS * DAY_MS;
  const before = state.occurrences.length;
  state.occurrences = state.occurrences.filter((o) => o.state === 0 || o.state === 1 || o.state === 2)
    .filter((o) => o.state === 0 || (o.completedAt || o.dueAt || 0) >= cutoff);
  return state.occurrences.length !== before;
}

load();
if (typeof window !== 'undefined') {
  window.addEventListener('storage', (e) => {
    if (e.key === KEY) { load(); listeners.forEach((fn) => fn()); }
  });
}

function newReminder(fields) {
  const now = Date.now();
  const dueAt = Number(fields.dueAt);
  const r = {
    id: state.meta.nextId++,
    title: displayTitle(fields.title || '') || 'یادآوری',
    dueAt,
    createdAt: fields.createdAt || now,
    repeatType: normalizeRepeatType(fields.repeatType),
    repeatInterval: Math.max(0, Number(fields.repeatInterval) || 0),
    repeatDays: (Number(fields.repeatDays) || 0) & 0x7f,
    repeatDay: Math.max(0, Number(fields.repeatDay) || 0),
    repeatMonth: Math.max(0, Number(fields.repeatMonth) || 0),
    repeatEndDay: Math.max(0, Number(fields.repeatEndDay) || 0),
    repeatCount: Math.max(0, Number(fields.repeatCount) || 0),
    anchorAt: Number(fields.anchorAt) || dueAt,
    enabled: fields.enabled !== false,
    status: 0,
    updatedAt: now,
    category: normalizeCategory(fields.category || ''),
    sourceText: String(fields.sourceText || '').slice(0, 2000),
  };
  if (!isFinite(r.dueAt)) r.dueAt = now + 3600000;
  return r;
}

function findReminder(id) {
  return state.reminders.find((r) => r.id === Number(id) && r.status !== 2) || null;
}
function findOccurrence(id) {
  return state.occurrences.find((o) => o.id === Number(id)) || null;
}

function archive(r, now) {
  r.enabled = false;
  r.status = 1;
  r.updatedAt = now;
}

function advanceAfterFire(r, now) {
  const dueAt = r.dueAt;
  let next = 0;
  const wasLimited = r.repeatCount > 0;
  if (isRepeating(r)) {
    if (wasLimited) {
      r.repeatCount--;
      if (r.repeatCount > 0) next = nextAfter(r, dueAt);
    } else {
      next = nextAfter(r, dueAt);
    }
  }
  if (next > 0) {
    r.dueAt = next;
    if (!r.anchorAt) r.anchorAt = dueAt;
    r.updatedAt = now;
  } else {
    archive(r, now);
  }
  return next;
}

function makeOccurrence(r, fields) {
  return {
    id: state.meta.nextOccId++,
    reminderId: r ? r.id : fields.reminderId,
    title: fields.title || (r ? r.title : 'یادآوری'),
    category: fields.category !== undefined ? fields.category : (r ? r.category : ''),
    dueAt: fields.dueAt,
    originalDueAt: fields.originalDueAt ?? fields.dueAt,
    state: fields.state ?? 0,
    createdAt: fields.createdAt ?? Date.now(),
    completedAt: fields.completedAt ?? 0,
  };
}

function markOtherOpenMissed(reminderId, exceptId, now) {
  state.occurrences.forEach((o) => {
    if (o.reminderId === reminderId && o.state === 0 && o.id !== exceptId) {
      o.state = 2;
      o.completedAt = now;
    }
  });
}

export const store = {
  get state() { return state; },
  get settings() { return state.settings; },
  getLastAction() { return lastAction; },
  subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); },
  reload() { load(); listeners.forEach((fn) => fn()); },
  updateSettings(patch) {
    Object.assign(state.settings, patch || {});
    lastAction = null;
    save();
    return state.settings;
  },

  deleteOccurrence(occId) {
    const i = state.occurrences.findIndex((o) => o.id === Number(occId) && o.state === 0);
    if (i < 0) return null;
    const [removed] = state.occurrences.splice(i, 1);
    lastAction = `حذف نوبت «${removed.title}»`;
    save();
    return removed;
  },

  addReminder(fields) {
    const r = newReminder(fields);
    state.reminders.push(r);
    lastAction = `افزودن «${r.title}»`;
    save();
    return r;
  },

  getReminder(id) { return findReminder(id); },

  updateReminder(id, patch) {
    const r = findReminder(id);
    if (!r) return null;
    const beforeDue = r.dueAt;
    if (patch.title !== undefined) r.title = displayTitle(patch.title) || r.title;
    if (patch.dueAt !== undefined && isFinite(Number(patch.dueAt))) r.dueAt = Number(patch.dueAt);
    if (patch.repeatType !== undefined) r.repeatType = normalizeRepeatType(patch.repeatType);
    if (patch.repeatInterval !== undefined) r.repeatInterval = Math.max(0, Number(patch.repeatInterval) || 0);
    if (patch.repeatDays !== undefined) r.repeatDays = (Number(patch.repeatDays) || 0) & 0x7f;
    if (patch.repeatDay !== undefined) r.repeatDay = Math.max(0, Number(patch.repeatDay) || 0);
    if (patch.repeatMonth !== undefined) r.repeatMonth = Math.max(0, Number(patch.repeatMonth) || 0);
    if (patch.repeatEndDay !== undefined) r.repeatEndDay = Math.max(0, Number(patch.repeatEndDay) || 0);
    if (patch.repeatCount !== undefined) r.repeatCount = Math.max(0, Number(patch.repeatCount) || 0);
    if (patch.category !== undefined) r.category = normalizeCategory(patch.category);
    if (patch.sourceText !== undefined) r.sourceText = String(patch.sourceText || '').slice(0, 2000);
    if (patch.enabled !== undefined) r.enabled = !!patch.enabled;
    if (patch.anchorAt !== undefined) r.anchorAt = Number(patch.anchorAt) || r.dueAt;
    // اگر ساعت/تاریخ تغییر کرده و لنگر قبلی بوده، زمان دیواری جدید لنگر تکرار شود.
    if (patch.dueAt !== undefined && beforeDue !== r.dueAt && patch.anchorAt === undefined) {
      r.anchorAt = r.dueAt;
    }
    // سازگاری فیلدهای تکرار با نوع جدید
    if (r.repeatType === REPEAT_NONE) {
      r.repeatInterval = 0; r.repeatDays = 0; r.repeatDay = 0; r.repeatMonth = 0;
      r.repeatEndDay = 0; r.repeatCount = 0;
    } else if (r.repeatType === REPEAT_DAILY) {
      r.repeatInterval = 1;
    } else if (r.repeatType === REPEAT_WEEKLY) {
      if (!r.repeatDays) r.repeatDays = 1 << weekdayBitForDate(new Date(r.dueAt));
    } else if (r.repeatType === REPEAT_MONTHLY) {
      if (!r.repeatDay) r.repeatDay = fromDate(new Date(r.dueAt))[2];
    } else if (r.repeatType === REPEAT_EVERY_N_DAYS) {
      r.repeatInterval = Math.max(1, r.repeatInterval || 2);
    } else if (r.repeatType === REPEAT_YEARLY) {
      const [, jm, jd] = fromDate(new Date(r.dueAt));
      if (!r.repeatMonth) r.repeatMonth = jm;
      if (!r.repeatDay) r.repeatDay = jd;
    }
    r.updatedAt = Date.now();
    lastAction = `ویرایش «${r.title}»`;
    save();
    return r;
  },

  setEnabled(id, enabled) {
    const r = findReminder(id);
    if (!r) return null;
    r.enabled = !!enabled;
    r.status = 0;
    if (r.enabled && r.dueAt <= Date.now() && isRepeating(r)) {
      const next = nextAfter(r, Date.now() - 1);
      if (next > 0) r.dueAt = next;
    }
    r.updatedAt = Date.now();
    lastAction = `${r.enabled ? 'فعال‌سازی' : 'غیرفعال‌سازی'} «${r.title}»`;
    save();
    return r;
  },

  completeSeries(id, now = Date.now()) {
    const r = findReminder(id);
    if (!r || r.status !== 0) return null;
    const occ = makeOccurrence(r, { dueAt: r.dueAt, state: 1, createdAt: now, completedAt: now });
    state.occurrences.push(occ);
    markOtherOpenMissed(r.id, occ.id, now);
    advanceAfterFire(r, now);
    lastAction = `انجام «${r.title}»`;
    save();
    return { occurrence: occ, reminder: r };
  },

  completeOccurrence(occId, now = Date.now()) {
    const o = findOccurrence(occId);
    if (!o || o.state !== 0) return null;
    o.state = 1;
    o.completedAt = now;
    lastAction = `انجام «${o.title}»`;
    save();
    return { occurrence: o };
  },

  snoozeSeries(id, untilMs, now = Date.now()) {
    const r = findReminder(id);
    if (!r || r.status !== 0) return null;
    if (isRepeating(r)) {
      const occ = makeOccurrence(r, {
        dueAt: untilMs, originalDueAt: r.dueAt, state: 0, createdAt: now,
      });
      state.occurrences.push(occ);
      markOtherOpenMissed(r.id, occ.id, now);
      advanceAfterFire(r, now);
      lastAction = `تعویق «${r.title}»`;
      save();
      return { occurrence: occ, reminder: r };
    }
    r.dueAt = untilMs;
    r.updatedAt = now;
    lastAction = `تعویق «${r.title}»`;
    save();
    return { reminder: r };
  },

  snoozeOccurrence(occId, untilMs) {
    const o = findOccurrence(occId);
    if (!o || o.state !== 0) return null;
    o.dueAt = untilMs;
    lastAction = `تعویق «${o.title}»`;
    save();
    return { occurrence: o };
  },

  deleteReminder(id) {
    const r = findReminder(id);
    if (!r) return null;
    r.status = 2;
    r.enabled = false;
    r.updatedAt = Date.now();
    lastAction = `حذف «${r.title}»`;
    save();
    return r;
  },

  snapshot() {
    return JSON.stringify({ meta: state.meta, reminders: state.reminders, occurrences: state.occurrences, settings: state.settings });
  },

  restoreSnapshot(snap, opts = {}) {
    try {
      const s = JSON.parse(snap);
      if (!s || !Array.isArray(s.reminders)) return false;
      const keepSettings = opts && opts.keepSettings ? state.settings : null;
      state = {
        schema: 1,
        meta: s.meta || state.meta,
        reminders: s.reminders,
        occurrences: s.occurrences || [],
        settings: keepSettings ? { ...keepSettings } : { ...emptyState().settings, ...(s.settings || state.settings) },
      };
      lastAction = opts && opts.label === null ? null : ((opts && opts.label) || 'بازگردانی نسخه');
      save();
      return true;
    } catch (_) {
      return false;
    }
  },

  /** یادآورهای فعال (شامل تعویق‌شده‌ها) مرتب بر اساس زمان. */
  upcoming(now = Date.now()) {
    const items = [];
    for (const r of state.reminders) {
      if (r.status === 0 && r.enabled) {
        items.push({
          kind: 'series', key: `s${r.id}`, id: r.id, reminder: r, title: r.title,
          dueAt: r.dueAt, category: r.category, sourceText: r.sourceText,
          repeat: repeatSummary(r), repeating: isRepeating(r),
          overdue: r.dueAt <= now,
        });
      }
    }
    for (const o of state.occurrences) {
      if (o.state === 0) {
        const series = state.reminders.find((r) => r.id === o.reminderId) || null;
        items.push({
          kind: 'occ', key: `o${o.id}`, occId: o.id, occurrence: o, reminderId: o.reminderId,
          reminder: series, title: o.title, dueAt: o.dueAt, category: o.category || series?.category || '',
          repeat: 'تعویق‌شده', repeating: false, snoozed: true, overdue: o.dueAt <= now,
        });
      }
    }
    return items.sort((a, b) => a.dueAt - b.dueAt || a.title.localeCompare(b.title, 'fa'));
  },

  disabledReminders() {
    return state.reminders.filter((r) => r.status === 0 && !r.enabled);
  },

  history(now = Date.now()) {
    purgeHistory(now);
    return state.occurrences
      .filter((o) => o.state === 1 || o.state === 2)
      .slice()
      .sort((a, b) => (b.completedAt || b.dueAt) - (a.completedAt || a.dueAt));
  },

  /** رویدادهای تقویم در بازهٔ [fromMs, toMs]، کلید هر روز شمسی «jy-jm-jd». */
  expandEvents(fromMs, toMs) {
    const map = new Map();
    const add = (dueAt, ev) => {
      if (dueAt < fromMs || dueAt > toMs) return;
      const key = dateKey(new Date(dueAt));
      if (!map.has(key)) map.set(key, []);
      map.get(key).push(ev);
    };
    for (const r of state.reminders) {
      if (r.status !== 0 || !r.enabled) continue;
      const base = { reminderId: r.id, title: r.title, category: r.category, repeatSummary: repeatSummary(r), pending: true };
      if (r.dueAt >= fromMs && r.dueAt <= toMs) add(r.dueAt, { ...base, dueAt: r.dueAt, kind: 'series' });
      if (isRepeating(r)) {
        let cursor = Math.max(r.dueAt, fromMs - 1);
        for (let i = 0; i < 200; i++) {
          const next = nextAfter(r, cursor);
          if (!next || next > toMs) break;
          if (next !== r.dueAt) add(next, { ...base, dueAt: next, kind: 'series' });
          cursor = next;
        }
      }
    }
    for (const o of state.occurrences) {
      if (o.state !== 0) continue;
      const series = state.reminders.find((r) => r.id === o.reminderId);
      add(o.dueAt, {
        kind: 'occ', occId: o.id, reminderId: o.reminderId, dueAt: o.dueAt, title: o.title,
        category: o.category || series?.category || '', repeatSummary: 'تعویق‌شده', pending: true, snoozed: true,
      });
    }
    map.forEach((list) => list.sort((a, b) => a.dueAt - b.dueAt));
    return map;
  },

  /** خط زمانی برای سرور اعلان اختیاری (نوبت‌های ۳۰ روز آینده). */
  pushTimeline(now = Date.now(), horizonDays = 30) {
    const toMs = now + horizonDays * DAY_MS;
    const out = [];
    const seen = new Set();
    const push = (key, r, dueAt) => {
      if (seen.has(key) || out.length >= 250) return;
      seen.add(key);
      const d = new Date(dueAt);
      let body = '';
      try {
        body = `${relativeDay(d, startOfDay(new Date(now)))}، ${formatNumeric(d)} • ${formatTime(d)}`;
      } catch (_) { body = formatTime(d); }
      out.push({
        key, reminderId: r.id, title: r.title, body, dueAt,
        category: normalizeCategory(r.category || ''),
      });
    };
    for (const r of state.reminders) {
      if (r.status !== 0 || !r.enabled) continue;
      if (r.dueAt <= toMs) push(`s${r.id}:${r.dueAt}`, r, r.dueAt);
      if (isRepeating(r)) {
        let cursor = r.dueAt;
        for (let i = 0; i < 250; i++) {
          const next = nextAfter(r, cursor);
          if (!next || next > toMs) break;
          push(`s${r.id}:${next}`, r, next);
          cursor = next;
        }
      }
    }
    for (const o of state.occurrences) {
      if (o.state !== 0 || o.dueAt > toMs) continue;
      const series = state.reminders.find((r) => r.id === o.reminderId);
      push(`o${o.id}:${o.dueAt}`, series || { id: o.reminderId, title: o.title, category: o.category || '' }, o.dueAt);
    }
    return out.sort((a, b) => a.dueAt - b.dueAt);
  },

  // ---------- پشتیبان‌گیری ----------
  exportBackup() {
    const reminders = state.reminders.filter((r) => r.status === 0).map((r) => ({
      title: r.title, dueAt: r.dueAt, createdAt: r.createdAt,
      repeatType: r.repeatType, repeatInterval: r.repeatInterval, repeatDays: r.repeatDays,
      repeatDay: r.repeatDay, repeatMonth: r.repeatMonth, repeatEndDay: r.repeatEndDay,
      repeatCount: r.repeatCount, anchorAt: r.anchorAt, category: normalizeCategory(r.category),
      sourceText: r.sourceText || '', enabled: r.enabled !== false,
    }));
    return JSON.stringify({ format: 'yadam-backup', version: 1, exportedAt: Date.now(), reminders }, null, 2);
  },

  importBackup(text) {
    let root;
    try { root = JSON.parse(text); } catch (_) { throw new Error('فایل پشتیبان معتبر نیست.'); }
    if (!root || root.format !== 'yadam-backup' || Number(root.version) !== 1) {
      throw new Error('فایل پشتیبان معتبر نیست.');
    }
    const arr = root.reminders;
    if (!Array.isArray(arr)) throw new Error('فایل پشتیبان معتبر نیست.');
    if (arr.length > MAX_BACKUP_ITEMS) throw new Error('حجم فایل پشتیبان بیش از حد مجاز است.');
    const items = [];
    arr.forEach((o, i) => {
      if (!o || typeof o !== 'object') return;
      const title = displayTitle(String(o.title || '')).slice(0, 500).trim();
      if (!title) return;
      const dueAt = Number(o.dueAt);
      if (!isFinite(dueAt) || dueAt < MIN_TIME_MS || dueAt >= MAX_TIME_MS) return;
      const createdAt = isFinite(Number(o.createdAt)) ? Number(o.createdAt) : Date.now();
      const repeatType = normalizeRepeatType(o.repeatType);
      const repeatEndDay = Number.isFinite(Number(o.repeatEndDay)) ? Number(o.repeatEndDay) : 0;
      const item = {
        title, dueAt, createdAt, repeatType,
        repeatInterval: Number(o.repeatInterval) || 0,
        repeatDays: (Number(o.repeatDays) || 0) & 0x7f,
        repeatDay: Number(o.repeatDay) || 0,
        repeatMonth: Number(o.repeatMonth) || 0,
        repeatEndDay: repeatEndDay >= MIN_EPOCH_DAY && repeatEndDay <= MAX_EPOCH_DAY ? repeatEndDay : 0,
        repeatCount: Math.max(0, Number(o.repeatCount) || 0),
        anchorAt: Number(o.anchorAt) || dueAt,
        category: normalizeCategory(String(o.category || '')),
        sourceText: String(o.sourceText || '').slice(0, 2000),
        enabled: o.enabled !== false,
      };
      if (!isFinite(item.anchorAt) || item.anchorAt < MIN_TIME_MS || item.anchorAt >= MAX_TIME_MS) item.anchorAt = dueAt;
      items.push(item);
    });
    if (!items.length) throw new Error('این فایل پشتیبان هیچ یادآوری ندارد.');
    state.reminders = [];
    state.occurrences = [];
    state.meta = { nextId: 1, nextOccId: 1 };
    for (const item of items) state.reminders.push(newReminder(item));
    lastAction = 'بازگردانی از پشتیبان';
    save();
    return { count: items.length };
  },

  deleteAllData() {
    const settings = state.settings;
    state = emptyState();
    state.settings = settings;
    lastAction = 'پاک کردن همهٔ داده‌ها';
    save();
  },

  /** خروجی تقویم استاندارد (.ics) با هشدار یادآوری. */
  exportIcs(now = Date.now()) {
    const stamp = (ms) => {
      const d = new Date(ms);
      const p = (n) => String(n).padStart(2, '0');
      return `${d.getUTCFullYear()}${p(d.getUTCMonth() + 1)}${p(d.getUTCDate())}T${p(d.getUTCHours())}${p(d.getUTCMinutes())}${p(d.getUTCSeconds())}Z`;
    };
    const esc = (s) => String(s).replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
    const lines = [
      'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Yadam Reminder//FA//', 'CALSCALE:GREGORIAN',
      'METHOD:PUBLISH', 'X-WR-CALNAME:یادآور', 'X-WR-TIMEZONE:UTC',
    ];
    const horizon = now + 365 * DAY_MS;
    let count = 0;
    const addEvent = (r, dueAt) => {
      if (count >= 400) return;
      count++;
      const end = dueAt + 15 * 60 * 1000;
      lines.push('BEGIN:VEVENT');
      lines.push(`UID:yadam-${r.id}-${dueAt}@local`);
      lines.push(`DTSTAMP:${stamp(now)}`);
      lines.push(`DTSTART:${stamp(dueAt)}`);
      lines.push(`DTEND:${stamp(end)}`);
      lines.push(`SUMMARY:${esc(r.title)}`);
      lines.push(`DESCRIPTION:${esc(`یادآور${r.category ? ' • ' + r.category : ''}${isRepeating(r) ? ' • ' + repeatSummary(r) : ''}`)}`);
      lines.push('BEGIN:VALARM', 'ACTION:DISPLAY', 'TRIGGER:-PT0M', `DESCRIPTION:${esc(r.title)}`, 'END:VALARM');
      lines.push('END:VEVENT');
    };
    for (const r of state.reminders) {
      if (r.status !== 0 || !r.enabled) continue;
      if (r.dueAt >= now - DAY_MS) addEvent(r, r.dueAt);
      if (isRepeating(r)) {
        let cursor = Math.max(r.dueAt, now - 1);
        for (let i = 0; i < 400; i++) {
          const next = nextAfter(r, cursor);
          if (!next || next > horizon) break;
          if (next !== r.dueAt) addEvent(r, next);
          cursor = next;
        }
      }
    }
    for (const o of state.occurrences) {
      if (o.state !== 0 || o.dueAt > horizon) continue;
      addEvent({ id: `o${o.id}`, title: o.title, category: o.category || '' }, o.dueAt);
    }
    lines.push('END:VCALENDAR');
    return lines.join('\r\n') + '\r\n';
  },

  // ---------- کمکی نمایش ----------
  formatDue(ms, now = new Date()) {
    const d = new Date(ms);
    const rel = relativeDay(d, startOfDay(now));
    return `${rel}، ${formatNumeric(d)} • ${formatTime(d)}`;
  },
  formatDayLabel(ms) {
    const d = new Date(ms);
    return `${weekdayName(d)} ${formatNumeric(d)}`;
  },
};

export { fa, toDate };
