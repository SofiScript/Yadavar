// یادآور PWA — رابط کاربری فارسی، راست‌به‌چپ، شیشه‌ای و آفلاین
import { parse, REPEAT_NONE, REPEAT_DAILY, REPEAT_WEEKLY, REPEAT_MONTHLY, REPEAT_EVERY_N_DAYS, REPEAT_YEARLY } from './core/parser.js';
import * as J from './core/jalali.js';
import { displayTitle, normalizeForParse } from './core/persian.js';
import { isRepeating, repeatSummary, weekdayBitForDate } from './core/recurrence.js';
import {
  store, CATEGORY_PRESETS, normalizeCategory, categoryLabel, epochDay, dateFromEpochDay,
  dateKey, startOfDay, combineDateTime, normalizeRepeatType, fa,
} from './store.js';
import { icon, hydrateIcons } from './icons.js';
import * as notify from './notify.js';
import * as autoBackup from './autobackup.js';

const APP_VERSION = '۲٫۶ وب';
const DAY_MS = 86400000;
const pad2 = (n) => String(n).padStart(2, '0');
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const $ = (sel, root = document) => root.querySelector(sel);

const todayStart = () => startOfDay(new Date());
const nowTime = () => { const n = new Date(); return { hour: n.getHours(), minute: n.getMinutes() }; };

function blankDraft(keepCategory = '') {
  return {
    text: '', title: '', date: null, time: null, dateManual: false, timeManual: false,
    repeatType: 0, repeatInterval: 0, repeatDays: 0, repeatDay: 0, repeatMonth: 0,
    repeatEndDate: null, repeatCount: 0, repeatManual: false,
    category: keepCategory || '', sourceText: '',
  };
}

function initialCalendar() {
  const today = todayStart();
  const [jy, jm] = J.fromDate(today);
  return { jy, jm, selKey: dateKey(today) };
}

const ui = {
  tab: 'home',
  draft: blankDraft(),
  draftError: '',
  composerMsg: '',
  listening: false,
  voicePanelOpen: false,
  speechError: '',
  editing: null,
  editingError: '',
  sheets: [],
  lastSheet: null,
  repeatDraft: null,
  timeDraft: '',
  timeError: '',
  customCategory: '',
  categoryError: '',
  snoozeError: '',
  snoozeCustom: '',
  dateError: '',
  home: { query: '', category: 'all', showDisabled: false },
  cal: initialCalendar(),
  history: { filter: 'all' },
  serverUrlInput: null,
  pushUi: { busy: false, error: '', supported: true, subscribed: false, loaded: false },
  notifyError: '',
  importError: '',
  clearError: '',
  examples: [
    'فردا ساعت ۸ صبح یادم بنداز برم بانک',
    'هر روز ساعت ۸ صبح یادم بنداز قرص بخورم',
    'پنجشنبه ساعت ۵ عصر یادم بنداز جلسه',
  ],
};

// ---------- کمکی‌های نمایش ----------
function chipDateLabel(date, today = todayStart()) {
  if (!date) return 'انتخاب تاریخ';
  const rel = J.relativeDay(date, today);
  if (rel === 'امروز' || rel === 'فردا' || rel === 'پس‌فردا') {
    return `${rel}، ${J.formatDayMonthNoWeekday(date)}`;
  }
  const [jy] = J.fromDate(date); const [ty] = J.fromDate(today);
  return jy === ty ? J.formatDayMonth(date) : J.formatNumeric(date);
}

function rowDateLabel(dueMs, today = todayStart()) {
  const d = new Date(dueMs);
  const rel = J.relativeDay(d, today);
  if (rel === 'امروز' || rel === 'فردا' || rel === 'پس‌فردا') return `${rel}، ${J.formatDayMonthNoWeekday(d)}`;
  return J.formatDayMonth(d);
}

function summaryForSource(src) {
  if (!src || !src.repeatType) return '';
  const date = src.date || (src.dueAt ? new Date(src.dueAt) : todayStart());
  const time = src.time || (src.dueAt ? nowTimeFromDate(new Date(src.dueAt)) : { hour: 9, minute: 0 });
  const dueAt = src.dueAt || combineDateTime(startOfDay(date), time).getTime();
  return repeatSummary({
    repeatType: src.repeatType,
    repeatInterval: src.repeatInterval,
    repeatDays: src.repeatDays,
    repeatDay: src.repeatType === REPEAT_MONTHLY ? (src.repeatDay || J.fromDate(date)[2]) : src.repeatDay,
    repeatMonth: src.repeatType === REPEAT_YEARLY ? (src.repeatMonth || J.fromDate(date)[1]) : src.repeatMonth,
    repeatEndDay: src.repeatEndDate ? epochDay(src.repeatEndDate) : 0,
    repeatCount: src.repeatCount,
    dueAt, anchorAt: dueAt,
  });
}

function nowTimeFromDate(d) { return { hour: d.getHours(), minute: d.getMinutes() }; }

function draftToPayload(d) {
  const dueDate = startOfDay(d.date);
  const dueAt = combineDateTime(dueDate, d.time).getTime();
  const [, jm, jd] = J.fromDate(dueDate);
  return {
    title: d.title || displayTitle(d.text),
    dueAt, anchorAt: dueAt,
    repeatType: d.repeatType,
    repeatInterval: d.repeatType === REPEAT_EVERY_N_DAYS ? Math.max(1, d.repeatInterval || 2) : (d.repeatType === REPEAT_DAILY ? 1 : 0),
    repeatDays: d.repeatType === REPEAT_WEEKLY ? d.repeatDays : 0,
    repeatDay: d.repeatType === REPEAT_MONTHLY ? (d.repeatDay || jd) : (d.repeatType === REPEAT_YEARLY ? jd : 0),
    repeatMonth: d.repeatType === REPEAT_YEARLY ? jm : 0,
    repeatEndDay: d.repeatEndDate ? epochDay(d.repeatEndDate) : 0,
    repeatCount: d.repeatCount || 0,
    category: normalizeCategory(d.category),
    sourceText: d.text.trim(),
    enabled: true,
  };
}

// ---------- توست ----------
function showToast(message, opts = {}) {
  const region = $('#toast-region');
  if (!region) return;
  const el = document.createElement('div');
  el.className = 'toast glass-sheet';
  const text = document.createElement('span');
  text.className = 'toast-text';
  text.textContent = message;
  el.appendChild(text);
  let timer = null;
  const remove = () => { if (timer) clearTimeout(timer); el.remove(); };
  if (opts.actionLabel && typeof opts.onAction === 'function') {
    const btn = document.createElement('button');
    btn.type = 'button'; btn.className = 'btn ghost'; btn.textContent = opts.actionLabel;
    btn.addEventListener('click', () => { remove(); opts.onAction(); });
    el.appendChild(btn);
  }
  while (region.children.length >= 2) region.firstElementChild.remove();
  region.appendChild(el);
  timer = setTimeout(remove, opts.duration || 4200);
}

// ---------- تم ----------
const darkMq = window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : null;
function applyTheme() {
  const mode = store.settings.darkMode || 'auto';
  const dark = mode === 'dark' || (mode === 'auto' && !!darkMq?.matches);
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  const meta = document.querySelector('meta[name="apple-mobile-web-app-status-bar-style"]');
  if (meta) meta.setAttribute('content', dark ? 'black-translucent' : 'default');
}
if (darkMq?.addEventListener) darkMq.addEventListener('change', () => { if ((store.settings.darkMode || 'auto') === 'auto') applyTheme(); });

// ---------- سربرگ و ناوبری ----------
function renderHeader() {
  const header = $('#app-header');
  const today = todayStart();
  let html = '';
  if (ui.tab === 'home') {
    html = `
      <div class="brand-row">
        <div class="brand-mark" aria-hidden="true">${icon('bell', 24)}</div>
        <div class="grow">
          <h1 class="app-title">یادآور</h1>
          <p class="app-sub">امروز: ${J.formatFull(today)}</p>
        </div>
      </div>`;
  } else if (ui.tab === 'calendar') {
    html = `<h1>تقویم شمسی</h1><p class="app-sub">امروز: ${J.formatFull(today)}</p>`;
  } else if (ui.tab === 'history') {
    const items = store.history();
    const done = items.filter((o) => o.state === 1).length;
    html = `<h1>تاریخچه</h1><p class="app-sub">${items.length ? `${fa(done)} مورد انجام‌شده از ${fa(items.length)} مورد` : 'یادآورهای انجام‌شده و ازدست‌رفته تا ۹۰ روز اینجا می‌مانند.'}</p>`;
  } else {
    html = '<h1>تنظیمات</h1><p class="app-sub">اعلان‌ها، پشتیبان‌گیری و ظاهر برنامه</p>';
  }
  header.innerHTML = html;
}

function updateTabs() {
  document.querySelectorAll('#tabbar .tab').forEach((btn) => {
    const active = btn.dataset.tab === ui.tab;
    if (active) btn.setAttribute('aria-current', 'page'); else btn.removeAttribute('aria-current');
  });
}

// ---------- صفحهٔ اصلی ----------
function renderHome() {
  const view = $('#view');
  const today = todayStart();
  const d = ui.draft;
  view.innerHTML = `
    <section class="glass-sheet composer" aria-label="ثبت یادآور جدید">
      <div class="capture-row" id="capture-row">
        <textarea id="command-input" rows="1" enterkeyhint="done" autocomplete="off"
          placeholder="${ui.listening ? 'گوش می‌دهم… بگو چه کاری رو یادت بیارم' : 'مثلاً: «فردا ساعت ۸ صبح یادم بنداز برم بانک»'}"
          aria-label="فرمان یادآور">${esc(d.text)}</textarea>
        <button type="button" class="icon-btn filled ${ui.listening ? 'listening' : ''}" data-action="mic" id="mic-btn"
          aria-label="${ui.listening ? 'پایان ضبط صدا' : 'ضبط فرمان صوتی'}" aria-pressed="${ui.listening ? 'true' : 'false'}">${icon('mic', 22)}</button>
      </div>
      <div id="draft-details">${draftDetailsHtml()}</div>
    </section>
    <div id="home-list" class="section">${homeListHtml()}</div>`;
  hydrateIcons(view);
  resizeTextarea();
}

function chipHtml({ target, kind, value, selected, error, label, iconName }) {
  return `
    <button type="button" class="chip ${selected ? 'selected' : ''} ${error ? 'error' : ''}" data-action="pick-${kind}" data-target="${target}"
      aria-label="${label}: ${esc(value)}${error ? '، نیاز به انتخاب دارد' : ''}">
      <span class="chip-ico">${icon(iconName, 20)}</span>
      <span class="chip-text"><span class="chip-label">${label}</span><span class="chip-value">${esc(value)}</span></span>
    </button>`;
}

function chipsHtml(target, src, withErrors) {
  const today = todayStart();
  const dateErr = withErrors && !src.date;
  const timeErr = withErrors && !src.time;
  const repeatText = src.repeatType ? summaryForSource(src) : 'بدون تکرار';
  const cat = categoryLabel(src.category);
  const catCustom = !!normalizeCategory(src.category);
  return `
    ${chipHtml({ target, kind: 'date', value: chipDateLabel(src.date, today), selected: !!src.date, error: dateErr, label: 'تاریخ', iconName: 'calendar' })}
    ${chipHtml({ target, kind: 'time', value: src.time ? J.formatTime(src.time) : 'انتخاب ساعت', selected: !!src.time, error: timeErr, label: 'ساعت', iconName: 'clock' })}
    ${chipHtml({ target, kind: 'repeat', value: repeatText, selected: !!src.repeatType, error: false, label: 'تکرار', iconName: 'repeat' })}
    ${chipHtml({ target, kind: 'category', value: cat, selected: catCustom, error: false, label: 'دسته‌بندی', iconName: 'tag' })}`;
}

function draftDetailsHtml() {
  const d = ui.draft;
  const showPreview = !!d.text.trim() || !!d.date || !!d.time;
  const title = d.title || (d.text.trim() ? displayTitle(d.text) : '');
  let preview = '';
  if (showPreview) {
    const when = [d.date ? chipDateLabel(d.date) : '', d.time ? J.formatTime(d.time) : ''].filter(Boolean).join('، ');
    preview = `
      <div class="draft-preview" aria-live="polite">
        <span class="preview-ico">${icon('bell', 18)}</span>
        <div><strong>${esc(title || 'عنوان یادآور')}</strong>${when ? `<br><span>${esc(when)}</span>` : ''}</div>
      </div>`;
  }
  const msg = ui.speechError || ui.draftError;
  const msgHtml = msg ? `<p class="inline-error" role="alert">${icon('alert', 18)}<span>${esc(msg)}</span></p>` : '';
  const empty = !d.text.trim() && !d.date && !d.time && !d.category;
  return `
    <div class="chips" role="group" aria-label="جزئیات یادآور">${chipsHtml('draft', d, !!ui.draftError)}</div>
    ${preview}
    ${msgHtml}
    <div class="composer-actions">
      <button type="button" class="btn primary" data-action="save-draft">${icon('plus', 20)}ثبت یادآور</button>
      <button type="button" class="btn secondary small" data-action="clear-draft" ${empty ? 'disabled' : ''} aria-label="پاک کردن فرم">پاک کردن</button>
    </div>`;
}

function updateDraftUI() {
  const el = $('#draft-details');
  if (el) { el.innerHTML = draftDetailsHtml(); hydrateIcons(el); }
  const empty = !ui.draft.text.trim() && !ui.draft.date && !ui.draft.time && !ui.draft.category;
  const clearBtn = el?.querySelector('[data-action="clear-draft"]');
  if (clearBtn) clearBtn.disabled = empty;
}

function resizeTextarea() {
  const ta = $('#command-input');
  if (!ta) return;
  ta.style.height = 'auto';
  ta.style.height = Math.min(132, Math.max(48, ta.scrollHeight)) + 'px';
}

function updateMicUI() {
  const btn = $('#mic-btn'); const row = $('#capture-row'); const ta = $('#command-input');
  if (!btn) return;
  btn.classList.toggle('listening', ui.listening);
  btn.setAttribute('aria-pressed', ui.listening ? 'true' : 'false');
  btn.setAttribute('aria-label', ui.listening ? 'پایان ضبط صدا' : 'ضبط فرمان صوتی');
  if (row) row.classList.toggle('listening', ui.listening);
  if (ta) ta.placeholder = ui.listening ? 'گوش می‌دهم… بگو چه کاری رو یادت بیارم' : 'مثلاً: «فردا ساعت ۸ صبح یادم بنداز برم بانک»';
  const el = $('#draft-details');
  if (el) {
    const msg = ui.speechError || ui.draftError;
    let err = el.querySelector('.inline-error');
    if (msg && !err) {
      err = document.createElement('p'); err.className = 'inline-error'; err.setAttribute('role', 'alert');
      const actions = el.querySelector('.composer-actions');
      el.insertBefore(err, actions);
    }
    if (err) {
      if (!msg) err.remove();
      else { err.innerHTML = `${icon('alert', 18)}<span>${esc(msg)}</span>`; }
    }
    hydrateIcons(el);
  }
  updateVoicePanel();
}

function parseDraft() {
  const d = ui.draft;
  const text = d.text;
  if (!text.trim()) {
    const cat = d.category;
    Object.assign(d, blankDraft(cat));
    return;
  }
  let r;
  try {
    r = parse(text, new Date(), new Date());
  } catch (err) {
    console.warn('تحلیل فرمان ناموفق بود', err);
    r = { title: displayTitle(text), date: null, time: null, repeatType: 0 };
  }
  d.title = r.title || '';
  if (r.dateExplicit) { d.date = r.date || null; d.dateManual = false; }
  else if (!d.dateManual) { d.date = r.date || null; }
  if (r.timeExplicit) { d.time = r.time || null; d.timeManual = false; }
  else if (!d.timeManual) { d.time = r.time || null; }
  if ((r.repeatType || 0) !== 0) {
    d.repeatType = r.repeatType;
    d.repeatInterval = r.repeatInterval || 0;
    d.repeatDays = r.repeatDays || 0;
    d.repeatDay = r.repeatDay || 0;
    d.repeatMonth = r.repeatMonth || 0;
    d.repeatEndDate = r.repeatEndDate || null;
    d.repeatCount = r.repeatCount || 0;
    d.repeatManual = false;
  } else if (!d.repeatManual) {
    d.repeatType = 0; d.repeatInterval = 0; d.repeatDays = 0; d.repeatDay = 0;
    d.repeatMonth = 0; d.repeatEndDate = null; d.repeatCount = 0;
  }
}

function saveDraft() {
  const d = ui.draft;
  if (d.text.trim()) {
    clearTimeout(parseTimer);
    parseDraft();
  }
  const title = d.title || displayTitle(d.text);
  if (!title) {
    ui.draftError = 'عنوان کار را بنویس؛ مثلاً «فردا ساعت ۸ یادم بنداز برم بانک».';
    updateDraftUI();
    return;
  }
  if (!d.date || !d.time) {
    ui.draftError = !d.date && !d.time ? 'تاریخ و ساعت را مشخص کن.' : (!d.date ? 'تاریخ را مشخص کن.' : 'ساعت را مشخص کن.');
    updateDraftUI();
    focusFirstErrorChip();
    return;
  }
  if (d.repeatType !== REPEAT_NONE && d.repeatType !== REPEAT_YEARLY && d.repeatType !== REPEAT_MONTHLY) {
    if (d.repeatType === REPEAT_WEEKLY && !d.repeatDays) {
      ui.draftError = 'حداقل یک روز هفته را برای تکرار انتخاب کن.';
      updateDraftUI();
      return;
    }
  }
  store.addReminder(draftToPayload(d));
  const keepCat = '';
  ui.draft = blankDraft(keepCat);
  ui.draftError = '';
  ui.speechError = '';
  ui.composerMsg = '';
  renderHome();
  const ta = $('#command-input'); if (ta) { ta.focus(); resizeTextarea(); }
  showToast('یادآور ثبت شد');
  notify.syncPush();
}

function focusFirstErrorChip() {
  const el = $('#draft-details .chip.error');
  if (el) el.focus();
}

function fillExample(text) {
  ui.draft.text = text;
  ui.draftError = ''; ui.speechError = '';
  const ta = $('#command-input');
  if (ta) { ta.value = text; const d = ta.value.length; ta.focus(); ta.setSelectionRange(d, d); resizeTextarea(); }
  parseDraft();
  updateDraftUI();
}

function homeListHtml() {
  const now = Date.now();
  const all = store.upcoming(now);
  const disabled = store.disabledReminders();
  const q = normalizeForParse(ui.home.query || '').trim();
  const catFilter = ui.home.category;
  const channels = [];
  const cats = new Map();
  const addCat = (c) => { const n = normalizeCategory(c); cats.set(n, (cats.get(n) || 0) + 1); };
  all.forEach((it) => addCat(it.category));
  disabled.forEach((r) => addCat(r.category));
  const filterCats = [['all', 'همه', all.length + disabled.length]];
  filterCats.push(['__default', 'عمومی', cats.get('') || 0]);
  [...cats.keys()].filter((c) => c).sort((a, b) => a.localeCompare(b, 'fa')).forEach((c) => filterCats.push([c, c, cats.get(c) || 0]));

  const matches = (title, category, repeatText, source) => {
    if (catFilter === '__default' && normalizeCategory(category) !== '') return false;
    if (catFilter !== 'all' && catFilter !== '__default' && normalizeCategory(category) !== catFilter) return false;
    if (!q) return true;
    const hay = normalizeForParse(`${title} ${categoryLabel(category)} ${repeatText || ''} ${source || ''}`);
    return hay.includes(q);
  };

  const visible = all.filter((it) => matches(it.title, it.category, it.repeat, it.sourceText));
  const disabledVisible = disabled.filter((r) => matches(r.title, r.category, repeatSummary(r), r.sourceText));
  const hasAny = all.length > 0 || disabled.length > 0;
  if (!hasAny) return emptyHomeHtml();

  let html = '';
  const searchActive = !!q || catFilter !== 'all';
  html += `
    <div class="section-head">
      <h2 class="section-title">یادآورهای پیش‌رو</h2>
      <span class="section-count">${all.length ? `${fa(all.length)} یادآور` : 'بدون یادآور فعال'}</span>
    </div>
    <div class="field-search">
      ${icon('search', 20)}
      <input type="search" id="search-input" value="${esc(ui.home.query)}" placeholder="جست‌وجو در عنوان، دسته یا متن فرمان…" aria-label="جست‌وجوی یادآورها" autocomplete="off">
      ${ui.home.query ? `<button type="button" class="icon-btn plain clear-btn" data-action="search-clear" aria-label="پاک‌کردن جست‌وجو">${icon('x', 20)}</button>` : ''}
    </div>
    <div class="filters" role="group" aria-label="فیلتر دسته‌بندی">
      ${filterCats.map(([val, label, count]) => `<button type="button" class="filter" data-action="filter-cat" data-cat="${esc(val)}" aria-pressed="${catFilter === val ? 'true' : 'false'}">${esc(label)}<span class="count">${fa(count)}</span></button>`).join('')}
    </div>`;

  if (!visible.length && !disabledVisible.length) {
    html += `
      <div class="empty glass panel">
        <div class="empty-ico">${icon('search', 26)}</div>
        <h3>چیزی پیدا نشد</h3>
        <p>عبارت جست‌وجو یا دسته‌بندی را عوض کن.</p>
        <button type="button" class="btn secondary small" data-action="home-clear-filters">پاک‌کردن جست‌وجو و فیلتر</button>
      </div>`;
  } else {
    html += `<div class="list">${visible.map((it) => reminderCardHtml(it, now)).join('')}</div>`;
    if (!visible.length && searchActive) {
      html += `<p class="help" style="text-align:center">یادآوری با این فیلتر پیدا نشد.</p>`;
    }
  }

  if (disabled.length) {
    const expanded = ui.home.showDisabled;
    html += `
      <div class="section-head" style="margin-top:.5rem">
        <button type="button" class="filter" data-action="toggle-disabled" aria-expanded="${expanded ? 'true' : 'false'}" aria-controls="disabled-list">
          ${icon('bell', 18)}غیرفعال‌ها<span class="count">${fa(disabled.length)}</span>
        </button>
      </div>`;
    if (expanded) {
      html += `<div class="list" id="disabled-list">${disabledVisible.map((r) => disabledCardHtml(r)).join('') || '<p class="help" style="text-align:center">موردی با این فیلتر پیدا نشد.</p>'}</div>`;
    }
  }
  return html;
}

function emptyHomeHtml() {
  return `
    <div class="empty glass panel">
      <div class="empty-ico">${icon('bell', 26)}</div>
      <h3>هنوز یادآوری نداری</h3>
      <p>بنویس چه کاری و کِی؛ یا یکی از نمونه‌ها را بزن.</p>
      <div class="quick-row" style="justify-content:center">
        ${ui.examples.map((ex, i) => `<button type="button" class="filter" data-action="use-example" data-index="${i}">${icon('plus', 16)}${esc(ex.length > 26 ? ex.slice(0, 25) + '…' : ex)}</button>`).join('')}
      </div>
    </div>`;
}

function reminderCardHtml(item, now) {
  const d = new Date(item.dueAt);
  const badges = [];
  if (normalizeCategory(item.category)) badges.push(`<span class="badge teal">${esc(categoryLabel(item.category))}</span>`);
  if (item.overdue) badges.push('<span class="badge coral">عقب‌افتاده</span>');
  if (item.snoozed) badges.push('<span class="badge gold">تعویق‌شده</span>');
  const sourceLine = item.kind === 'series' && item.sourceText && normalizeForParse(item.sourceText) !== normalizeForParse(item.title)
    ? `<p class="rem-source">شنیدیم: <span>«${esc(item.sourceText)}»</span></p>` : '';
  const dateLabel = rowDateLabel(item.dueAt);
  const timeLabel = J.formatTime(d);
  const repeatLine = item.kind === 'series' && item.repeating
    ? `<span>${icon('repeat', 16)}<strong>${esc(item.repeat)}</strong></span>` : '';
  const editBtn = item.kind === 'series'
    ? `<button type="button" class="rem-action" data-action="edit-reminder" data-id="${item.id}" aria-label="ویرایش یادآور ${esc(item.title)}">${icon('edit', 20)}<span>ویرایش</span></button>`
    : '';
  return `
    <article class="glass panel card">
      <div class="rem-top">
        <h3 class="rem-title">${esc(item.title)}</h3>
        <div class="rem-badges">${badges.join('')}</div>
      </div>
      <div class="rem-meta">
        <span>${icon('calendar', 16)}<strong>${esc(dateLabel)}</strong></span>
        <span>${icon('clock', 16)}<strong>${esc(timeLabel)}</strong></span>
        ${repeatLine}
      </div>
      ${sourceLine}
      <div class="rem-actions">
        <button type="button" class="rem-action done" data-action="complete-item" data-key="${esc(item.key)}" aria-label="انجام شد: ${esc(item.title)}">${icon('check', 21)}<span>انجام شد</span></button>
        <button type="button" class="rem-action" data-action="snooze-item" data-key="${esc(item.key)}" aria-label="تعویق: ${esc(item.title)}">${icon('clock', 20)}<span>تعویق</span></button>
        ${editBtn}
        <button type="button" class="rem-action danger" data-action="delete-item" data-key="${esc(item.key)}" aria-label="حذف: ${esc(item.title)}">${icon('trash', 20)}<span>حذف</span></button>
      </div>
    </article>`;
}

function disabledCardHtml(r) {
  return `
    <article class="glass panel card">
      <div class="rem-top">
        <h3 class="rem-title">${esc(r.title)}</h3>
        <div class="rem-badges"><span class="badge">غیرفعال</span>${normalizeCategory(r.category) ? `<span class="badge teal">${esc(categoryLabel(r.category))}</span>` : ''}</div>
      </div>
      <div class="rem-meta">
        <span>${icon('calendar', 16)}${esc(rowDateLabel(r.dueAt))}</span>
        <span>${icon('clock', 16)}${esc(J.formatTime(new Date(r.dueAt)))}</span>
      </div>
      <div class="rem-actions" style="grid-template-columns:repeat(2,1fr)">
        <button type="button" class="rem-action done" data-action="enable-reminder" data-id="${r.id}">${icon('check', 20)}<span>فعال‌سازی</span></button>
        <button type="button" class="rem-action danger" data-action="delete-reminder" data-id="${r.id}">${icon('trash', 20)}<span>حذف</span></button>
      </div>
    </article>`;
}

function renderHomeList() {
  const el = $('#home-list');
  if (el) { el.innerHTML = homeListHtml(); hydrateIcons(el); }
}

function findUpcomingItem(key) {
  return store.upcoming(Date.now()).find((it) => it.key === key) || null;
}

// ---------- عملیات یادآور ----------
function completeItem(item) {
  if (!item) return;
  const snap = store.snapshot();
  if (item.kind === 'series') store.completeSeries(item.id); else store.completeOccurrence(item.occId);
  ui.sheets = ui.sheets.filter((s) => s.type !== 'alert');
  render();
  showToast(`انجام شد • «${item.title}»`, {
    actionLabel: 'واگرد',
    onAction: () => { store.restoreSnapshot(snap); render(); notify.syncPush(); },
  });
  notify.syncPush();
}

function applySnooze(item, untilMs) {
  if (!item || !isFinite(untilMs)) return;
  const snap = store.snapshot();
  let res;
  if (item.kind === 'series') res = store.snoozeSeries(item.id, untilMs);
  else res = store.snoozeOccurrence(item.occId, untilMs);
  if (!res) return;
  ui.sheets = ui.sheets.filter((s) => s.type !== 'snooze' && s.type !== 'alert' && s.type !== 'edit');
  render();
  showToast('یادآوری به تعویق افتاد.', {
    actionLabel: 'واگرد',
    onAction: () => { store.restoreSnapshot(snap); render(); notify.syncPush(); },
  });
  notify.syncPush();
}

function findNotificationItem(tag, reminderId, dueAt) {
  const items = store.upcoming(Date.now());
  if (tag) {
    const byTag = items.find((it) => it.key === tag);
    if (byTag) return byTag;
  }
  if (reminderId != null) {
    const rid = Number(reminderId);
    const series = items.find((it) => it.kind === 'series' && it.id === rid);
    if (series) return series;
    const occ = items.filter((it) => it.kind === 'occ' && it.reminderId === rid);
    if (occ.length) {
      const byDue = dueAt ? occ.find((it) => Math.abs(it.dueAt - Number(dueAt)) < 60000) : null;
      return byDue || occ[0];
    }
  }
  return null;
}

/** نتیجهٔ دکمه‌های اعلان (انجام شد / ۱۰ دقیقه دیگر) را روی داده اعمال می‌کند. */
function applyNotificationAction(action, tag, reminderId, dueAt) {
  if (action !== 'done' && action !== 'snooze') return false;
  const item = findNotificationItem(tag, reminderId, dueAt);
  if (!item) return false;
  if (action === 'done') completeItem(item);
  else applySnooze(item, Date.now() + 10 * 60000);
  return true;
}

function openDeleteSheet(item) {
  const isSeries = item.kind === 'series';
  let msg;
  if (isSeries) {
    const r = item.reminder;
    msg = r && isRepeating(r)
      ? `«${item.title}» و همهٔ تکرارهای آیندهٔ آن حذف شوند؟`
      : `یادآور «${item.title}» حذف شود؟`;
  } else {
    msg = `این نوبتِ به‌تعویق‌افتاده از «${item.title}» حذف شود؟`;
  }
  ui.sheets.push({ type: 'delete', item, message: msg });
  renderModal();
}

function confirmDelete(sheet) {
  const item = sheet.item;
  const snap = store.snapshot();
  if (item.kind === 'series') store.deleteReminder(item.id); else store.deleteOccurrence(item.occId);
  ui.sheets.pop();
  render();
  showToast(`«${item.title}» حذف شد`, {
    actionLabel: 'واگرد',
    onAction: () => { store.restoreSnapshot(snap); render(); notify.syncPush(); },
  });
  notify.syncPush();
}

function openEditSheet(id) {
  const r = store.getReminder(id);
  if (!r || r.status !== 0) return;
  const due = new Date(r.dueAt);
  ui.editing = {
    id: r.id, title: r.title, date: startOfDay(due), time: nowTimeFromDate(due),
    repeatType: r.repeatType, repeatInterval: r.repeatInterval, repeatDays: r.repeatDays,
    repeatDay: r.repeatDay, repeatMonth: r.repeatMonth,
    repeatEndDate: r.repeatEndDay ? dateFromEpochDay(r.repeatEndDay) : null,
    repeatCount: r.repeatCount, category: r.category || '', enabled: r.enabled !== false,
  };
  ui.editingError = '';
  ui.sheets.push({ type: 'edit', id: r.id });
  renderModal();
}

function saveEdit() {
  const e = ui.editing;
  if (!e) return;
  const title = displayTitle(e.title);
  if (!title) { e.title = e.title; ui.editingError = 'عنوان یادآور را بنویس.'; renderModal(); return; }
  if (!e.date || !e.time) { ui.editingError = 'تاریخ و ساعت را مشخص کن.'; renderModal(); return; }
  if (e.repeatType === REPEAT_WEEKLY && !e.repeatDays) { ui.editingError = 'حداقل یک روز هفته را انتخاب کن.'; renderModal(); return; }
  const dueDate = startOfDay(e.date);
  const [, jm, jd] = J.fromDate(dueDate);
  const dueAt = combineDateTime(dueDate, e.time).getTime();
  const patch = {
    title, dueAt, category: normalizeCategory(e.category), enabled: !!e.enabled,
    repeatType: e.repeatType,
    repeatInterval: e.repeatType === REPEAT_EVERY_N_DAYS ? Math.max(1, e.repeatInterval || 2) : (e.repeatType === REPEAT_DAILY ? 1 : 0),
    repeatDays: e.repeatType === REPEAT_WEEKLY ? e.repeatDays : 0,
    repeatDay: (e.repeatType === REPEAT_MONTHLY || e.repeatType === REPEAT_YEARLY) ? (e.repeatDay || jd) : 0,
    repeatMonth: e.repeatType === REPEAT_YEARLY ? (e.repeatMonth || jm) : 0,
    repeatEndDay: e.repeatEndDate ? epochDay(e.repeatEndDate) : 0,
    repeatCount: e.repeatType ? (e.repeatCount || 0) : 0,
  };
  store.updateReminder(e.id, patch);
  ui.sheets = [];
  ui.editing = null;
  render();
  showToast('تغییرات ذخیره شد');
  notify.syncPush();
}

// ---------- تقویم ----------
function buildMonthCells(jy, jm, eventMap) {
  const length = J.monthLength(jy, jm);
  const first = J.toDate(jy, jm, 1);
  const col = (first.getDay() + 1) % 7; // شنبه = ۰
  const start = new Date(first.getFullYear(), first.getMonth(), first.getDate() - col);
  const todayK = dateKey(todayStart());
  const cells = [];
  for (let i = 0; i < 42; i++) {
    const d = new Date(start.getFullYear(), start.getMonth(), start.getDate() + i);
    const [cy, cm, cd] = J.fromDate(d);
    const k = `${cy}-${cm}-${cd}`;
    cells.push({
      date: d, key: k, jy: cy, jm: cm, jd: cd,
      inMonth: cy === jy && cm === jm, isToday: k === todayK,
      count: eventMap ? (eventMap.get(k)?.length || 0) : 0,
      first: i === 0, length,
    });
  }
  return cells;
}

function calendarGridHtml(jy, jm, eventMap, selectedKey, actionName) {
  const cells = buildMonthCells(jy, jm, eventMap);
  const wds = ['ش', 'ی', 'د', 'س', 'چ', 'پ', 'ج'];
  return `
    <div class="cal-weekdays" aria-hidden="true">${wds.map((w) => `<span class="cal-weekday">${w}</span>`).join('')}</div>
    <div class="cal-grid" role="grid" aria-label="${J.monthName(jm)} ${fa(jy)}">
      ${cells.map((c) => {
        const selected = c.key === selectedKey;
        const label = `${J.weekdayName(c.date)} ${fa(c.jd)} ${J.monthName(c.jm)} ${fa(c.jy)}${c.count ? `، ${fa(c.count)} یادآور` : ''}`;
        return `<button type="button" class="cal-cell ${c.inMonth ? '' : 'other'} ${c.isToday ? 'today' : ''} ${selected ? 'selected' : ''}"
          role="gridcell" data-action="${actionName}" data-ts="${c.date.getTime()}" data-dkey="${c.key}" aria-label="${label}" aria-pressed="${selected ? 'true' : 'false'}" aria-selected="${selected ? 'true' : 'false'}">
          <span>${fa(c.jd)}</span>
          <span class="cal-dots">${c.count ? (c.count > 1 ? `<span class="cal-count">${fa(c.count)}</span>` : '<span class="cal-dot"></span>') : ''}</span>
        </button>`;
      }).join('')}
    </div>`;
}

function renderCalendar() {
  const view = $('#view');
  const today = todayStart();
  const { jy, jm, selKey } = ui.cal;
  const gridStart = new Date(J.toDate(jy, jm, 1).getFullYear(), J.toDate(jy, jm, 1).getMonth(), J.toDate(jy, jm, 1).getDate());
  const col = (J.toDate(jy, jm, 1).getDay() + 1) % 7;
  const start = new Date(gridStart.getFullYear(), gridStart.getMonth(), gridStart.getDate() - col);
  const end = new Date(start.getFullYear(), start.getMonth(), start.getDate() + 42);
  const events = store.expandEvents(start.getTime(), end.getTime() - 1);
  const selParts = selKey.split('-').map(Number);
  const selDate = J.toDate(selParts[0], selParts[1], selParts[2]);
  const dayEvents = events.get(selKey) || [];
  const monthLabel = `${J.monthName(jm)} ${fa(jy)}`;
  const isCurrentMonth = (() => { const [ty, tm] = J.fromDate(today); return ty === jy && tm === jm; })();

  view.innerHTML = `
    <section class="calendar-card glass-sheet" aria-label="تقویم ماه">
      <div class="cal-head">
        <button type="button" class="icon-btn" data-action="cal-prev" aria-label="ماه قبل">${icon('chevronRight', 22)}</button>
        <div class="cal-title-wrap">
          <h2 class="cal-month">${monthLabel}</h2>
          <p class="cal-year">${isCurrentMonth ? 'ماه جاری' : J.relativeDay(J.toDate(jy, jm, 1), today)}</p>
        </div>
        <button type="button" class="icon-btn" data-action="cal-next" aria-label="ماه بعد">${icon('chevronLeft', 22)}</button>
      </div>
      <div class="cal-nav">
        <button type="button" class="btn secondary small" data-action="cal-year-prev">سال قبل</button>
        <button type="button" class="btn secondary small" data-action="cal-today">${icon('calendar', 18)}امروز</button>
        <button type="button" class="btn secondary small" data-action="cal-year-next">سال بعد</button>
      </div>
      ${calendarGridHtml(jy, jm, events, selKey, 'cal-day')}
      <div class="cal-legend">
        <span><i style="background:var(--gold-icon)"></i>امروز</span>
        <span><i style="background:var(--teal)"></i>یادآور</span>
      </div>
    </section>
    <section class="section" aria-label="یادآورهای روز انتخاب‌شده">
      <div class="day-title">
        <h2>${J.formatFull(selDate)}</h2>
        <span>${dayEvents.length ? `${fa(dayEvents.length)} یادآور` : 'بدون یادآور'}</span>
      </div>
      ${dayEvents.length
        ? `<div class="list">${dayEvents.map((ev) => calendarEventHtml(ev)).join('')}</div>`
        : `<div class="empty glass panel">
            <div class="empty-ico">${icon('calendar', 26)}</div>
            <h3>در این روز یادآوری نداری</h3>
            <p>می‌توانی همین حالا یک یادآور جدید بسازی.</p>
            <button type="button" class="btn secondary small" data-action="day-add-new">${icon('plus', 18)}ثبت یادآور جدید</button>
          </div>`}
    </section>`;
  hydrateIcons(view);
}

function calendarEventHtml(ev) {
  const time = J.formatTime(new Date(ev.dueAt));
  const badges = [];
  if (normalizeCategory(ev.category)) badges.push(`<span class="badge teal">${esc(categoryLabel(ev.category))}</span>`);
  if (ev.snoozed) badges.push('<span class="badge gold">تعویق‌شده</span>');
  const canEdit = ev.kind === 'series' && !!store.getReminder(ev.reminderId);
  const inner = `
    <span class="event-time">${esc(time)}</span>
    <span class="event-main">
      <strong>${esc(ev.title)}</strong>
      <small>${esc(ev.repeatSummary || 'یادآوری')}${canEdit ? ' • برای ویرایش بزن' : ''}</small>
    </span>
    ${badges.join('')}`;
  if (canEdit) {
    return `<button type="button" class="glass panel event-row press" data-action="edit-reminder" data-id="${ev.reminderId}" aria-label="ویرایش ${esc(ev.title)}، ${esc(time)}">${inner}</button>`;
  }
  return `<div class="glass panel event-row">${inner}</div>`;
}

function calMove(deltaMonth = 0, deltaYear = 0) {
  let { jy, jm, selKey } = ui.cal;
  if (deltaYear) {
    jy += deltaYear;
    if (jy < 1300) jy = 1300; if (jy > 1500) jy = 1500;
  }
  if (deltaMonth) {
    jm += deltaMonth;
    if (jm < 1) { jm = 12; jy -= 1; }
    if (jm > 12) { jm = 1; jy += 1; }
  }
  const first = J.toDate(jy, jm, 1);
  ui.cal = { jy, jm, selKey: dateKey(first) };
  renderCalendar();
}

// ---------- تاریخچه ----------
function renderHistory() {
  const view = $('#view');
  let items = store.history();
  const counts = { all: items.length, done: items.filter((o) => o.state === 1).length, missed: items.filter((o) => o.state === 2).length };
  const filter = ui.history.filter;
  if (filter === 'done') items = items.filter((o) => o.state === 1);
  else if (filter === 'missed') items = items.filter((o) => o.state === 2);

  const seg = `
    <div class="segmented" role="group" aria-label="فیلتر تاریخچه">
      ${[['all', 'همه'], ['done', 'انجام‌شده'], ['missed', 'از دست رفته']].map(([v, l]) =>
        `<button type="button" data-action="history-filter" data-filter="${v}" aria-pressed="${filter === v ? 'true' : 'false'}">${l}<span>${fa(counts[v])}</span></button>`).join('')}
    </div>`;

  let body = '';
  if (!counts.all) {
    body = `
      <div class="empty glass panel">
        <div class="empty-ico">${icon('history', 26)}</div>
        <h3>تاریخچه خالی است</h3>
        <p>یادآورهایی که انجام بدهی یا از دست بروند، تا ۹۰ روز اینجا می‌مانند.</p>
      </div>`;
  } else if (!items.length) {
    body = `
      <div class="empty glass panel">
        <div class="empty-ico">${icon('history', 26)}</div>
        <h3>${filter === 'done' ? 'هنوز موردی انجام نشده' : 'موردی از دست نرفته'}</h3>
        <p>${filter === 'done' ? 'یادآورهای انجام‌شده اینجا ثبت می‌شوند.' : 'یادآورهای ازدست‌رفته اینجا ثبت می‌شوند.'}</p>
      </div>`;
  } else {
    body = `<div class="list">${items.map((o) => historyCardHtml(o)).join('')}</div>`;
  }
  view.innerHTML = `<div class="section" style="margin-top:0">${seg}${body}</div>`;
  hydrateIcons(view);
}

function historyCardHtml(o) {
  const done = o.state === 1;
  const when = o.completedAt || o.dueAt;
  return `
    <article class="glass panel card">
      <div class="rem-top">
        <h3 class="rem-title">${esc(o.title)}</h3>
        <div class="rem-badges">
          ${normalizeCategory(o.category) ? `<span class="badge teal">${esc(categoryLabel(o.category))}</span>` : ''}
          <span class="badge ${done ? 'teal' : 'coral'}">${done ? 'انجام‌شده' : 'از دست رفته'}</span>
        </div>
      </div>
      <div class="rem-meta">
        <span>${icon('calendar', 16)}<strong>${esc(rowDateLabel(o.dueAt))}</strong></span>
        <span>${icon('clock', 16)}<strong>${esc(J.formatTime(new Date(o.dueAt)))}</strong></span>
      </div>
      <p class="rem-source">${done ? 'انجام در' : 'ثبت‌شده در'} <span>${esc(J.formatDayMonthNoWeekday(new Date(when)))}، ساعت ${esc(J.formatTime(new Date(when)))}</span></p>
    </article>`;
}

// ---------- تنظیمات ----------
function formatAutoBackupTime(at) {
  const d = new Date(at);
  const today = todayStart();
  const rel = J.relativeDay(d, today);
  if (rel === 'امروز' || rel === 'فردا' || rel === 'پس‌فردا') return rel;
  const sameYear = J.fromDate(d)[0] === J.fromDate(today)[0];
  return sameYear ? J.formatDayMonthNoWeekday(d) : J.formatNumeric(d);
}

function autoBackupStatusHtml() {
  const st = autoBackup.getStatus();
  if (!st.supported) return 'پشتیبان خودکار در این مرورگر در دسترس نیست؛ از پشتیبان JSON استفاده کن.';
  if (!st.enabled) return 'پشتیبان خودکار خاموش است.';
  if (!st.last) return 'هنوز نسخه‌ای ذخیره نشده است.';
  return `آخرین نسخه: ${formatAutoBackupTime(st.last.at)}، ساعت ${J.formatTime(new Date(st.last.at))} • ${fa(st.snapshots.length)} نسخه`;
}

function renderSettings() {
  const view = $('#view');
  const mode = store.settings.darkMode || 'auto';
  const ab = autoBackup.getStatus();
  const perm = notify.notificationPermission();
  const pushOn = !!store.settings.pushEnabled;
  const serverVal = ui.serverUrlInput ?? store.settings.serverUrl ?? '';
  const isIOS = /iPhone|iPad|iPod/i.test(navigator.userAgent);
  const permLabel = perm === 'granted' ? 'فعال' : perm === 'denied' ? 'مسدود' : perm === 'unsupported' ? 'پشتیبانی نمی‌شود' : 'خاموش';
  const permClass = perm === 'granted' ? 'ok' : perm === 'denied' ? 'coral' : 'off';
  const pushLabel = store.settings.pushEnabled ? 'متصل' : 'فعال‌سازی‌نشده';
  const busy = ui.pushUi.busy;

  view.innerHTML = `
    <div class="settings-stack">
      <section class="settings-group" aria-labelledby="g-appearance">
        <h2 class="group-title" id="g-appearance">ظاهر</h2>
        <div class="glass panel settings-card">
          <div class="segmented" role="group" aria-label="حالت نمایش">
            ${[['auto', 'خودکار', 'sun'], ['light', 'روشن', 'sun'], ['dark', 'تاریک', 'moon']].map(([v, l, ic]) =>
              `<button type="button" data-action="set-theme" data-mode="${v}" aria-pressed="${mode === v ? 'true' : 'false'}">${icon(ic, 18)}${l}</button>`).join('')}
          </div>
          <p class="help">خودکار از تنظیم گوشی پیروی می‌کند.</p>
        </div>
      </section>

      <section class="settings-group" aria-labelledby="g-notify">
        <h2 class="group-title" id="g-notify">اعلان‌ها</h2>
        <div class="glass panel settings-card">
          <div class="setting-row">
            <div class="setting-line">
              <strong>اعلان‌های این دستگاه</strong>
              <span class="status-pill ${perm === 'granted' ? 'ok' : perm === 'denied' ? 'coral' : 'off'}">${permLabel}</span>
            </div>
            <p class="help">وقتی برنامه باز است پنجرهٔ یادآوری نشان داده می‌شود. برای برنامهٔ کاملاً بسته، اعلان سروری یا خروجی تقویم را ببین.</p>
            ${isIOS && !notify.isStandalone() ? `<p class="help">برای اعلان در آیفون، از Safari دکمهٔ اشتراک‌گذاری را بزن و «افزودن به صفحهٔ اصلی» را انتخاب کن (iOS ۱۶٫۴ به بعد).</p>` : ''}
            ${perm === 'granted'
              ? `<div class="setting-actions"><button type="button" class="btn secondary small" data-action="notify-test">${icon('bell', 18)}ارسال اعلان آزمایشی</button></div>`
              : `<div class="setting-actions"><button type="button" class="btn secondary small" data-action="notify-enable" ${perm === 'unsupported' ? 'disabled' : ''}>${icon('bell', 18)}فعال‌سازی اعلان‌ها</button></div>`}
            ${ui.notifyError ? `<p class="inline-error" role="alert">${icon('alert', 18)}<span>${esc(ui.notifyError)}</span></p>` : ''}
          </div>
          <div class="setting-row">
            <div class="setting-line">
              <strong>اعلان سروری (اختیاری)</strong>
              <span class="status-pill ${pushOn ? 'ok' : 'off'}" id="push-status-pill">${pushLabel}</span>
            </div>
            <p class="help">برای برنامهٔ کاملاً بسته به سرور اعلان نیاز داری؛ بدون آن هم برنامه آفلاین کار می‌کند.</p>
            <div class="field">
              <label for="server-url">نشانی سرور اعلان</label>
              <input class="input" id="server-url" inputmode="url" dir="ltr" autocomplete="off" placeholder="https://yadam-push.example.workers.dev" value="${esc(serverVal)}">
            </div>
            <div class="setting-actions">
              <button type="button" class="btn secondary small" data-action="push-connect" ${busy ? 'disabled' : ''}>${icon('cloud', 18)}${busy ? 'در حال اتصال…' : (pushOn ? 'به‌روزرسانی اتصال' : 'اتصال')}</button>
              ${pushOn ? `<button type="button" class="btn danger small" data-action="push-disconnect" ${busy ? 'disabled' : ''}>${icon('x', 18)}قطع اتصال</button>` : ''}
            </div>
            ${ui.pushUi.error ? `<p class="inline-error" role="alert">${icon('alert', 18)}<span>${esc(ui.pushUi.error)}</span></p>` : ''}
            <p class="help" id="push-detail">${ui.pushUi.loaded && !ui.pushUi.supported ? 'این مرورگر از Web Push پشتیبانی نمی‌کند.' : 'عنوان و زمان یادآورهای ۳۰ روز آینده به سرور خودت فرستاده می‌شود.'}</p>
          </div>
        </div>
      </section>

      <section class="settings-group" aria-labelledby="g-backup">
        <h2 class="group-title" id="g-backup">پشتیبان‌گیری و تقویم</h2>
        <div class="glass panel settings-card">
          <div class="setting-row">
            <div class="setting-line">
              <strong>پشتیبان خودکار</strong>
              <button type="button" class="switch" role="switch" aria-checked="${ab.enabled ? 'true' : 'false'}" aria-label="پشتیبان خودکار" data-action="autobackup-toggle" ${ab.supported ? '' : 'disabled'}></button>
            </div>
            <p class="help">با هر افزودن، ویرایش یا حذف یادآور، یک نسخه در حافظهٔ داخلی همین مرورگر ذخیره می‌شود (۱۰ نسخهٔ آخر). برای نگهداری بیرون از گوشی از پشتیبان JSON استفاده کن.</p>
            <p class="help" id="autobackup-last">${autoBackupStatusHtml()}</p>
            <div class="setting-actions">
              <button type="button" class="btn secondary small" data-action="autobackup-open" ${ab.supported ? '' : 'disabled'}>${icon('history', 18)}نسخه‌های خودکار</button>
            </div>
          </div>
          <div class="setting-row">
            <div class="setting-line"><strong>پشتیبان JSON</strong></div>
            <p class="help">از یادآورهای فعال فایل پشتیبان بگیر یا برگردان.</p>
            <div class="setting-actions">
              <button type="button" class="btn secondary small" data-action="export-json">${icon('download', 18)}ساخت پشتیبان</button>
              <button type="button" class="btn secondary small" data-action="import-json">${icon('upload', 18)}بازگردانی از پشتیبان</button>
            </div>
          </div>
          <div class="setting-row">
            <div class="setting-line"><strong>خروجی تقویم (.ics)</strong></div>
            <p class="help">یادآورهای یک سال آینده با هشدار وارد تقویم آیفون یا هر تقویم دیگری می‌شوند.</p>
            <div class="setting-actions">
              <button type="button" class="btn secondary small" data-action="export-ics">${icon('calendar', 18)}دریافت فایل تقویم</button>
            </div>
          </div>
        </div>
      </section>

      <section class="settings-group" aria-labelledby="g-about">
        <h2 class="group-title" id="g-about">حریم خصوصی و درباره</h2>
        <div class="glass panel settings-card about-card">
          <div class="about-brand">
            <div class="brand-mark" aria-hidden="true">${icon('lock', 20)}</div>
            <div class="grow">
              <strong>داده‌ها روی همین دستگاه می‌مانند</strong>
              <p class="help">یادآورها در همین مرورگر می‌مانند؛ مگر اعلان سروری را روشن کنی.</p>
            </div>
          </div>
          <div class="setting-row">
            <div class="about-brand">
              <div class="brand-mark" aria-hidden="true">${icon('bell', 20)}</div>
              <div class="grow">
                <strong>یادآور</strong>
                <p class="help">دستیار سادهٔ یادآوری‌های روزانه؛ با صدا، تقویم شمسی و تکرار هوشمند.</p>
              </div>
            </div>
            <p class="about-meta">سازنده: قاسم علیزاده • اینستاگرام: worldinfo.hub</p>
            <div class="about-links">
              <a href="https://instagram.com/worldinfo.hub" target="_blank" rel="noopener">ارتباط در اینستاگرام${icon('arrowRight', 16)}</a>
            </div>
            <p class="about-meta">نسخهٔ ${APP_VERSION} • ساخته‌شده برای استفادهٔ روزمره</p>
          </div>
          <div class="setting-row">
            <div class="setting-line"><strong>پاک کردن همهٔ داده‌ها</strong></div>
            <p class="help">همهٔ یادآورها و تاریخچه از این دستگاه پاک می‌شوند.</p>
            <div class="setting-actions">
              <button type="button" class="btn danger small" data-action="clear-data">${icon('trash', 18)}پاک کردن همهٔ داده‌ها</button>
            </div>
          </div>
        </div>
      </section>
    </div>`;
  hydrateIcons(view);
  refreshPushState();
}

async function refreshPushState() {
  if (ui.tab !== 'settings') return;
  const st = await notify.pushStatus();
  ui.pushUi.supported = st.supported;
  ui.pushUi.subscribed = st.subscribed;
  ui.pushUi.loaded = true;
  const detail = $('#push-detail');
  if (detail && !st.supported) detail.textContent = 'این مرورگر از Web Push پشتیبانی نمی‌کند.';
}

// ---------- برگه‌ها (شیت‌ها) ----------
function renderModal() {
  const root = $('#modal-root');
  const top = ui.sheets[ui.sheets.length - 1] || null;
  document.body.style.overflow = top ? 'hidden' : '';
  if (!top) { if (!ui.voicePanelOpen) root.innerHTML = ''; ui.lastSheet = null; return; }
  const built = buildSheet(top);
  const wrap = document.createElement('div');
  wrap.className = `overlay ${built.centered ? 'center' : ''}`;
  wrap.dataset.action = 'backdrop';
  wrap.innerHTML = `<div class="sheet glass-sheet" role="${built.centered ? 'alertdialog' : 'dialog'}" aria-modal="true" aria-labelledby="sheet-title" tabindex="-1">
    ${built.centered ? '' : '<div class="sheet-handle" aria-hidden="true"></div>'}
    ${built.html}
  </div>`;
  root.replaceChildren(wrap);
  hydrateIcons(wrap);
  if (ui.lastSheet !== top) {
    ui.lastSheet = top;
    requestAnimationFrame(() => { const el = wrap.querySelector('.sheet'); if (el) el.focus({ preventScroll: true }); });
  }
}

function closeTopSheet() {
  if (!ui.sheets.length) return;
  const closed = ui.sheets.pop();
  if (closed && closed.type === 'edit') { ui.editing = null; ui.editingError = ''; }
  renderModal();
}

function sheetHead(title, subtitle = '') {
  return `
    <div class="sheet-head">
      <div class="grow"><h2 id="sheet-title">${esc(title)}</h2>${subtitle ? `<p class="help" style="margin-top:2px">${esc(subtitle)}</p>` : ''}</div>
      <button type="button" class="icon-btn plain" data-action="sheet-close" aria-label="بستن">${icon('x', 22)}</button>
    </div>`;
}

function buildSheet(sheet) {
  switch (sheet.type) {
    case 'date': return buildDateSheet(sheet);
    case 'time': return buildTimeSheet(sheet);
    case 'repeat': return buildRepeatSheet(sheet);
    case 'category': return buildCategorySheet(sheet);
    case 'snooze': return buildSnoozeSheet(sheet);
    case 'edit': return buildEditSheet(sheet);
    case 'delete': return buildDeleteSheet(sheet);
    case 'alert': return buildAlertSheet(sheet);
    case 'clear': return buildClearSheet(sheet);
    case 'import': return buildImportSheet(sheet);
    case 'autobackup': return buildAutoBackupSheet();
    case 'autobackup-confirm': return buildAutoBackupConfirmSheet(sheet);
    default: return { html: '', centered: false };
  }
}

// --- انتخاب تاریخ ---
function openDateSheet(target) {
  let initial = todayStart();
  if (target === 'editDate' && ui.editing?.date) initial = ui.editing.date;
  else if (target === 'repeatEnd' && ui.repeatDraft?.endDate) initial = ui.repeatDraft.endDate;
  else if (target === 'draft' && ui.draft.date) initial = ui.draft.date;
  else if (target === 'editDate' && ui.editing && !ui.editing.date) initial = todayStart();
  const [jy, jm] = J.fromDate(initial);
  ui.dateError = '';
  ui.sheets.push({ type: 'date', target, jy, jm, selKey: dateKey(initial) });
  renderModal();
}

function buildDateSheet(sheet) {
  const today = todayStart();
  const gridStart = J.toDate(sheet.jy, sheet.jm, 1);
  const col = (gridStart.getDay() + 1) % 7;
  const start = new Date(gridStart.getFullYear(), gridStart.getMonth(), gridStart.getDate() - col);
  const end = new Date(start.getFullYear(), start.getMonth(), start.getDate() + 42);
  const events = store.expandEvents(start.getTime(), end.getTime() - 1);
  const html = `
    ${sheetHead('انتخاب تاریخ')}
    <div class="sheet-body">
      <div class="quick-row" role="group" aria-label="انتخاب سریع تاریخ">
        <button type="button" class="filter" data-action="date-quick" data-offset="0">امروز</button>
        <button type="button" class="filter" data-action="date-quick" data-offset="1">فردا</button>
        <button type="button" class="filter" data-action="date-quick" data-offset="2">پس‌فردا</button>
      </div>
      <div class="segmented" style="grid-template-columns:48px 1fr 48px;gap:.25rem">
        <button type="button" data-action="picker-prev" aria-label="ماه قبل" style="min-height:48px">${icon('chevronRight', 20)}</button>
        <div style="display:flex;align-items:center;justify-content:center;font-weight:700">${J.monthName(sheet.jm)} ${fa(sheet.jy)}</div>
        <button type="button" data-action="picker-next" aria-label="ماه بعد" style="min-height:48px">${icon('chevronLeft', 20)}</button>
      </div>
      ${calendarGridHtml(sheet.jy, sheet.jm, events, sheet.selKey, 'date-pick')}
      <p class="help" style="text-align:center">روز موردنظر را بزن تا انتخاب شود.</p>
    </div>`;
  return { html, centered: false };
}

function retargetRepeatAnchor(src, date) {
  if (!src || !date) return;
  const [, jm, jd] = J.fromDate(date);
  if (src.repeatType === REPEAT_MONTHLY) {
    src.repeatDay = jd;
  } else if (src.repeatType === REPEAT_YEARLY) {
    src.repeatDay = jd;
    src.repeatMonth = jm;
  }
}

function chooseDate(ts) {
  const top = ui.sheets[ui.sheets.length - 1];
  if (!top || top.type !== 'date') return;
  const date = startOfDay(new Date(Number(ts)));
  if (top.target === 'repeatEnd') {
    ui.repeatDraft.endDate = date;
    ui.repeatDraft.error = '';
    ui.sheets.pop();
    renderModal();
  } else if (top.target === 'editDate') {
    ui.editing.date = date;
    retargetRepeatAnchor(ui.editing, date);
    ui.editingError = '';
    ui.sheets.pop();
    renderModal();
  } else {
    ui.draft.date = date;
    ui.draft.dateManual = true;
    retargetRepeatAnchor(ui.draft, date);
    ui.draftError = '';
    ui.sheets.pop();
    render();
  }
}

// --- انتخاب ساعت ---
function openTimeSheet(target) {
  const src = target === 'edit' ? ui.editing : ui.draft;
  ui.timeDraft = src && src.time ? `${pad2(src.time.hour)}:${pad2(src.time.minute)}` : '';
  ui.timeError = '';
  ui.sheets.push({ type: 'time', target });
  renderModal();
}

function buildTimeSheet() {
  const presets = [
    ['07:00', '۷ صبح'], ['08:00', '۸ صبح'], ['09:00', '۹ صبح'], ['12:00', '۱۲ ظهر'],
    ['17:00', '۵ عصر'], ['20:00', '۸ شب'], ['22:00', '۱۰ شب'],
  ];
  const html = `
    ${sheetHead('انتخاب ساعت')}
    <div class="sheet-body">
      <div class="field">
        <label for="time-input">ساعت یادآوری</label>
        <input class="input" id="time-input" type="time" step="60" value="${esc(ui.timeDraft)}" dir="ltr" style="text-align:center;font-size:1.125rem;font-weight:700">
      </div>
      <div>
        <p class="field-label" style="margin:0 0 .5rem">انتخاب سریع</p>
        <div class="quick-row">
          ${presets.map(([v, l]) => `<button type="button" class="filter" data-action="time-quick" data-time="${v}" aria-pressed="${ui.timeDraft === v ? 'true' : 'false'}">${l}</button>`).join('')}
        </div>
      </div>
      ${ui.timeError ? `<p class="inline-error" role="alert">${icon('alert', 18)}<span>${esc(ui.timeError)}</span></p>` : ''}
      <button type="button" class="btn primary block" data-action="time-confirm">${icon('check', 20)}تأیید ساعت</button>
    </div>`;
  return { html, centered: false };
}

function confirmTimeValue(value) {
  const m = /^(\d{1,2}):(\d{2})$/.exec(String(value || '').trim());
  if (!m) { ui.timeError = 'ساعت را به شکل درست وارد کن؛ مثلاً ۰۸:۳۰.'; renderModal(); return; }
  const hour = Number(m[1]); const minute = Number(m[2]);
  if (hour > 23 || minute > 59) { ui.timeError = 'ساعت باید بین ۰۰:۰۰ تا ۲۳:۵۹ باشد.'; renderModal(); return; }
  const top = ui.sheets[ui.sheets.length - 1];
  if (!top || top.type !== 'time') return;
  const time = { hour, minute };
  if (top.target === 'edit') { ui.editing.time = time; ui.editingError = ''; }
  else { ui.draft.time = time; ui.draft.timeManual = true; ui.draftError = ''; }
  ui.sheets.pop();
  render();
}

// --- دسته‌بندی ---
function openCategorySheet(target) {
  const src = target === 'edit' ? ui.editing : ui.draft;
  ui.customCategory = normalizeCategory(src.category) || '';
  ui.categoryError = '';
  ui.sheets.push({ type: 'category', target });
  renderModal();
}

function buildCategorySheet() {
  const src = ui.sheets[ui.sheets.length - 1].target === 'edit' ? ui.editing : ui.draft;
  const cur = normalizeCategory(src.category);
  const cats = ['', ...CATEGORY_PRESETS];
  // اگر دستهٔ دلخواهِ فعلی در پیش‌فرض‌ها نیست، بالای فهرست نشان داده شود.
  if (cur && !CATEGORY_PRESETS.includes(cur)) cats.unshift(cur);
  const html = `
    ${sheetHead('دسته‌بندی')}
    <div class="sheet-body">
      <div class="preset-grid">
        ${cats.map((c) => `<button type="button" class="option-row" data-action="category-pick" data-cat="${esc(c)}" aria-pressed="${cur === c ? 'true' : 'false'}">${cur === c ? icon('check', 18) : ''}${esc(c || 'عمومی')}</button>`).join('')}
      </div>
      <div class="field">
        <label for="custom-category-input">دستهٔ دلخواه</label>
        <input class="input" id="custom-category-input" maxlength="24" placeholder="مثلاً ورزش" value="${esc(ui.customCategory)}" autocomplete="off">
      </div>
      ${ui.categoryError ? `<p class="inline-error" role="alert">${icon('alert', 18)}<span>${esc(ui.categoryError)}</span></p>` : ''}
      <button type="button" class="btn secondary block" data-action="category-custom">ذخیرهٔ دستهٔ دلخواه</button>
    </div>`;
  return { html, centered: false };
}

function applyCategory(category) {
  const top = ui.sheets[ui.sheets.length - 1];
  if (!top || top.type !== 'category') return;
  const cat = normalizeCategory(category);
  if (top.target === 'edit') { ui.editing.category = cat; ui.editingError = ''; }
  else { ui.draft.category = cat; }
  ui.sheets.pop();
  if (ui.tab === 'home' && top.target !== 'edit') { updateDraftUI(); renderModal(); }
  else render();
}

// --- تکرار ---
function openRepeatSheet(target) {
  const src = target === 'edit' ? ui.editing : ui.draft;
  const dueDate = src.date || todayStart();
  const [jy, jm, jd] = J.fromDate(dueDate);
  ui.repeatDraft = {
    target, type: src.repeatType || 0,
    interval: src.repeatInterval > 0 ? src.repeatInterval : 2,
    days: src.repeatDays || (1 << weekdayBitForDate(dueDate)),
    day: src.repeatDay || jd,
    month: src.repeatMonth || jm,
    endMode: src.repeatEndDate ? 'date' : (src.repeatCount > 0 ? 'count' : 'never'),
    endDate: src.repeatEndDate || null,
    count: src.repeatCount > 0 ? src.repeatCount : 5,
    dueDate: startOfDay(dueDate),
    error: '',
  };
  ui.sheets.push({ type: 'repeat' });
  renderModal();
}

function buildRepeatSheet() {
  const rp = ui.repeatDraft;
  const types = [
    [REPEAT_NONE, 'بدون تکرار', ''],
    [REPEAT_DAILY, 'هر روز', ''],
    [REPEAT_EVERY_N_DAYS, 'هر چند روز', ''],
    [REPEAT_WEEKLY, 'هر هفته', ''],
    [REPEAT_MONTHLY, 'هر ماه', ''],
    [REPEAT_YEARLY, 'هر سال', ''],
  ];
  const [, m, d] = J.fromDate(rp.dueDate);
  let extra = '';
  if (rp.type === REPEAT_EVERY_N_DAYS) {
    extra = `
      <div class="stepper">
        <button type="button" class="icon-btn plain" data-action="repeat-interval-dec" aria-label="کاهش فاصله">−</button>
        <span class="step-val">هر ${fa(rp.interval)} روز</span>
        <button type="button" class="icon-btn plain" data-action="repeat-interval-inc" aria-label="افزایش فاصله">+</button>
      </div>`;
  } else if (rp.type === REPEAT_WEEKLY) {
    extra = `
      <div>
        <p class="field-label" style="margin:0 0 .5rem">روزهای هفته</p>
        <div class="wd-grid" role="group" aria-label="روزهای هفته" style="grid-template-columns:repeat(4,1fr)">
          ${['شنبه', 'یکشنبه', 'دوشنبه', 'سه‌شنبه', 'چهارشنبه', 'پنجشنبه', 'جمعه'].map((name, bit) => {
            const on = !!(rp.days & (1 << bit));
            return `<button type="button" class="wd-day" data-action="repeat-weekday" data-bit="${bit}" aria-pressed="${on ? 'true' : 'false'}" aria-label="${name}">${name}</button>`;
          }).join('')}
        </div>
      </div>`;
  } else if (rp.type === REPEAT_MONTHLY) {
    extra = `
      <div class="stepper">
        <button type="button" class="icon-btn plain" data-action="repeat-day-dec" aria-label="روز قبل">−</button>
        <span class="step-val">روز ${fa(rp.day)} هر ماه</span>
        <button type="button" class="icon-btn plain" data-action="repeat-day-inc" aria-label="روز بعد">+</button>
      </div>
      <p class="help">اگر ماه کوتاه‌تر باشد، آخرین روز همان ماه انتخاب می‌شود.</p>`;
  } else if (rp.type === REPEAT_YEARLY) {
    extra = `<p class="help">هر سال در <strong>${fa(d)} ${J.monthName(m)}</strong> تکرار می‌شود.</p>`;
  }

  let endSection = '';
  if (rp.type !== REPEAT_NONE) {
    endSection = `
      <div>
        <p class="field-label" style="margin:0 0 .5rem">پایان تکرار</p>
        <div class="quick-row" role="group" aria-label="شرط پایان تکرار">
          <button type="button" class="filter" data-action="repeat-end-mode" data-mode="never" aria-pressed="${rp.endMode === 'never' ? 'true' : 'false'}">بی‌پایان</button>
          <button type="button" class="filter" data-action="repeat-end-mode" data-mode="date" aria-pressed="${rp.endMode === 'date' ? 'true' : 'false'}">تا تاریخ</button>
          <button type="button" class="filter" data-action="repeat-end-mode" data-mode="count" aria-pressed="${rp.endMode === 'count' ? 'true' : 'false'}">تعداد دفعات</button>
        </div>
      </div>
      ${rp.endMode === 'date' ? `
        <button type="button" class="option-row ${rp.endDate ? 'selected' : ''}" data-action="repeat-end-date">
          <span class="chip-ico">${icon('calendar', 20)}</span>
          <span class="grow">${rp.endDate ? chipDateLabel(rp.endDate) : 'انتخاب تاریخ پایان'}</span>
          ${icon('chevronLeft', 18)}
        </button>` : ''}
      ${rp.endMode === 'count' ? `
        <div class="stepper">
          <button type="button" class="icon-btn plain" data-action="repeat-count-dec" aria-label="کاهش تعداد">−</button>
          <span class="step-val">${fa(rp.count)} بار</span>
          <button type="button" class="icon-btn plain" data-action="repeat-count-inc" aria-label="افزایش تعداد">+</button>
        </div>` : ''}`;
  }

  const html = `
    ${sheetHead('تکرار یادآور')}
    <div class="sheet-body">
      <div class="option-list" role="group" aria-label="نوع تکرار">
        ${types.map(([val, label]) => `
          <button type="button" class="option-row" data-action="repeat-type" data-type="${val}" aria-pressed="${rp.type === val ? 'true' : 'false'}">
            <span class="grow">${label}</span>${rp.type === val ? `<span class="check">${icon('check', 20)}</span>` : ''}
          </button>`).join('')}
      </div>
      ${extra}${endSection}
      ${rp.error ? `<p class="inline-error" role="alert">${icon('alert', 18)}<span>${esc(rp.error)}</span></p>` : ''}
      <div class="sheet-cta">
        <button type="button" class="btn primary block" data-action="repeat-confirm">${icon('check', 20)}تأیید تکرار</button>
      </div>
    </div>`;
  return { html, centered: false };
}

function confirmRepeat() {
  const rp = ui.repeatDraft;
  if (!rp) return;
  if (rp.type === REPEAT_WEEKLY && !rp.days) { rp.error = 'حداقل یک روز هفته را انتخاب کن.'; renderModal(); return; }
  if (rp.type !== REPEAT_NONE && rp.endMode === 'date') {
    if (!rp.endDate) { rp.error = 'تاریخ پایان را انتخاب کن.'; renderModal(); return; }
    if (startOfDay(rp.endDate) < rp.dueDate) { rp.error = 'تاریخ پایان نباید قبل از تاریخ یادآور باشد.'; renderModal(); return; }
  }
  if (rp.type !== REPEAT_NONE && rp.endMode === 'count' && rp.count < 1) { rp.error = 'تعداد دفعات باید حداقل ۱ باشد.'; renderModal(); return; }
  const [, jm, jd] = J.fromDate(rp.dueDate);
  const target = rp.target === 'edit' ? ui.editing : ui.draft;
  if (target) {
    target.repeatType = rp.type;
    target.repeatInterval = rp.type === REPEAT_EVERY_N_DAYS ? Math.max(1, rp.interval) : (rp.type === REPEAT_DAILY ? 1 : 0);
    target.repeatDays = rp.type === REPEAT_WEEKLY ? rp.days : 0;
    target.repeatDay = (rp.type === REPEAT_MONTHLY || rp.type === REPEAT_YEARLY) ? rp.day : 0;
    target.repeatMonth = rp.type === REPEAT_YEARLY ? jm : 0;
    target.repeatEndDate = rp.type !== REPEAT_NONE && rp.endMode === 'date' ? rp.endDate : null;
    target.repeatCount = rp.type !== REPEAT_NONE && rp.endMode === 'count' ? rp.count : 0;
    if (rp.target !== 'edit') target.repeatManual = true;
  }
  ui.sheets.pop();
  render();
}

// --- تعویق ---
function openSnoozeSheet(item) {
  ui.snoozeError = '';
  ui.snoozeCustom = '';
  ui.sheets.push({ type: 'snooze', item });
  renderModal();
}

function buildSnoozeSheet(sheet) {
  const item = sheet.item;
  const options = [[10, '۱۰ دقیقه'], [30, '۳۰ دقیقه'], [60, '۱ ساعت'], [180, '۳ ساعت'], [1440, '۱ روز']];
  const minDt = new Date(Date.now() + 60000);
  const minAttr = `${minDt.getFullYear()}-${pad2(minDt.getMonth() + 1)}-${pad2(minDt.getDate())}T${pad2(minDt.getHours())}:${pad2(minDt.getMinutes())}`;
  const html = `
    ${sheetHead('تعویق یادآور', `«${item.title}» تا چه زمانی به تعویق بیفتد؟`)}
    <div class="sheet-body">
      <div class="option-list" role="group" aria-label="مدت تعویق">
        ${options.map(([min, label]) => `<button type="button" class="option-row" data-action="snooze-quick" data-min="${min}"><span class="grow">${label}</span>${icon('clock', 18)}</button>`).join('')}
      </div>
      <div class="field">
        <label for="snooze-custom-input">زمان دلخواه</label>
        <input class="input" id="snooze-custom-input" type="datetime-local" value="${esc(ui.snoozeCustom)}" min="${minAttr}" dir="ltr">
      </div>
      ${ui.snoozeError ? `<p class="inline-error" role="alert">${icon('alert', 18)}<span>${esc(ui.snoozeError)}</span></p>` : ''}
      <button type="button" class="btn secondary block" data-action="snooze-custom-confirm">تعویق تا زمان دلخواه</button>
    </div>`;
  return { html, centered: false };
}

function snoozeQuick(minutes) {
  const top = ui.sheets[ui.sheets.length - 1];
  if (!top || top.type !== 'snooze') return;
  applySnooze(top.item, Date.now() + minutes * 60000);
}

function snoozeCustomConfirm() {
  const top = ui.sheets[ui.sheets.length - 1];
  if (!top || top.type !== 'snooze') return;
  const input = $('#snooze-custom-input');
  const raw = input ? input.value : ui.snoozeCustom;
  const dt = raw ? new Date(raw) : null;
  if (!dt || isNaN(dt.getTime())) { ui.snoozeError = 'زمان دلخواه را انتخاب کن.'; renderModal(); return; }
  if (dt.getTime() <= Date.now()) { ui.snoozeError = 'زمان تعویق باید بعد از الان باشد.'; renderModal(); return; }
  applySnooze(top.item, dt.getTime());
}

// --- ویرایش ---
function buildEditSheet() {
  const e = ui.editing;
  if (!e) return { html: '', centered: false };
  const html = `
    ${sheetHead('ویرایش یادآور')}
    <div class="sheet-body">
      <div class="field">
        <label for="edit-title">عنوان یادآور</label>
        <input class="input" id="edit-title" value="${esc(e.title)}" maxlength="500" autocomplete="off">
      </div>
      <div class="chips" role="group" aria-label="جزئیات یادآور">${chipsHtml('edit', e, false)}</div>
      <div class="switch-row">
        <div class="switch-text"><strong>یادآور فعال باشد</strong><small>اگر خاموش باشد در فهرست پیش‌رو نشان داده نمی‌شود.</small></div>
        <button type="button" class="switch" role="switch" aria-checked="${e.enabled ? 'true' : 'false'}" aria-label="یادآور فعال باشد" data-action="edit-toggle-enabled"></button>
      </div>
      ${ui.editingError ? `<p class="inline-error" role="alert">${icon('alert', 18)}<span>${esc(ui.editingError)}</span></p>` : ''}
      <div class="sheet-actions">
        <button type="button" class="btn primary block" data-action="edit-save">${icon('check', 20)}ذخیره تغییرات</button>
        <button type="button" class="btn ghost block" data-action="sheet-close">انصراف</button>
      </div>
    </div>`;
  return { html, centered: false };
}

// --- حذف ---
function buildDeleteSheet(sheet) {
  const html = `
    <h2 id="sheet-title" style="margin:.25rem 0 0;font-size:1.125rem">حذف یادآور</h2>
    <p class="help" style="margin:.5rem 0 0;color:var(--ink);font-size:.9375rem">${esc(sheet.message)}</p>
    <div class="sheet-actions">
      <button type="button" class="btn danger block" data-action="delete-confirm">${icon('trash', 20)}حذف</button>
      <button type="button" class="btn secondary block" data-action="sheet-close">انصراف</button>
    </div>`;
  return { html, centered: true };
}

// --- پنجرهٔ یادآوری ---
function buildAlertSheet(sheet) {
  const item = sheet.item;
  const html = `
    <div style="display:flex;flex-direction:column;align-items:center;gap:.5rem;text-align:center">
      <div class="empty-ico" aria-hidden="true" style="border-radius:50%">${icon('bell', 28)}</div>
      <p class="app-sub" style="margin:0">یادآوری</p>
      <h2 id="sheet-title" style="margin:0;font-size:1.375rem">وقتشه!</h2>
      <p style="margin:0;font-size:1.0625rem;font-weight:700;overflow-wrap:anywhere">${esc(item.title)}</p>
      <p class="help" style="margin:0">${esc(rowDateLabel(item.dueAt))} • ساعت ${esc(J.formatTime(new Date(item.dueAt)))}</p>
    </div>
    <div class="sheet-actions" style="margin-top:1rem">
      <button type="button" class="btn primary block" data-action="alert-complete">${icon('check', 20)}انجام شد</button>
      <button type="button" class="btn secondary block" data-action="alert-snooze" data-min="10">${icon('clock', 20)}۱۰ دقیقه دیگر</button>
      <button type="button" class="btn ghost block" data-action="alert-close">بستن</button>
    </div>`;
  return { html, centered: true };
}

function buildClearSheet() {
  const html = `
    <h2 id="sheet-title" style="margin:.25rem 0 0;font-size:1.125rem">پاک کردن همهٔ داده‌ها</h2>
    <p class="help" style="margin:.5rem 0 0;color:var(--ink);font-size:.9375rem">همهٔ یادآورها و تاریخچه از این دستگاه پاک شوند؟</p>
    ${ui.clearError ? `<p class="inline-error" role="alert" style="margin-top:.75rem">${icon('alert', 18)}<span>${esc(ui.clearError)}</span></p>` : ''}
    <div class="sheet-actions">
      <button type="button" class="btn danger block" data-action="clear-confirm">${icon('trash', 20)}پاک کردن</button>
      <button type="button" class="btn secondary block" data-action="sheet-close">انصراف</button>
    </div>`;
  return { html, centered: true };
}

function buildImportSheet(sheet) {
  const html = `
    <h2 id="sheet-title" style="margin:.25rem 0 0;font-size:1.125rem">بازگردانی از پشتیبان</h2>
    <p class="help" style="margin:.5rem 0 0;color:var(--ink);font-size:.9375rem">این فایل ${fa(sheet.count)} یادآور دارد. یادآورهای فعلی و تاریخچه جایگزین می‌شوند.</p>
    ${ui.importError ? `<p class="inline-error" role="alert" style="margin-top:.75rem">${icon('alert', 18)}<span>${esc(ui.importError)}</span></p>` : ''}
    <div class="sheet-actions">
      <button type="button" class="btn primary block" data-action="import-confirm">${icon('upload', 20)}بازگردانی</button>
      <button type="button" class="btn secondary block" data-action="sheet-close">انصراف</button>
    </div>`;
  return { html, centered: true };
}

function buildAutoBackupSheet() {
  const st = autoBackup.getStatus();
  const rows = st.snapshots.length
    ? st.snapshots.map((s) => `
        <div class="autobackup-row" role="listitem">
          <div class="grow">
            <strong>${esc(formatAutoBackupTime(s.at))}، ساعت ${esc(J.formatTime(new Date(s.at)))}</strong>
            <small>${esc(s.label || 'تغییر یادآورها')} • ${fa(s.count)} یادآور</small>
          </div>
          <button type="button" class="btn secondary small" data-action="autobackup-restore" data-id="${s.id}">بازگردانی</button>
        </div>`).join('')
    : `<div class="empty"><p>هنوز نسخهٔ خودکاری ذخیره نشده است.</p><p class="help">با افزودن یا حذف یادآور، نسخهٔ جدید اینجا ذخیره می‌شود.</p></div>`;
  const html = `
    ${sheetHead('نسخه‌های خودکار', 'ذخیره‌شده در حافظهٔ داخلی همین مرورگر')}
    <div class="sheet-body">
      <div class="autobackup-list" role="list">${rows}</div>
      <p class="help">با بازگردانی، وضعیت فعلی هم به‌صورت خودکار ذخیره می‌شود و تنظیمات فعلی تغییر نمی‌کند.</p>
    </div>`;
  return { html, centered: false };
}

function buildAutoBackupConfirmSheet(sheet) {
  const html = `
    <h2 id="sheet-title" style="margin:.25rem 0 0;font-size:1.125rem">بازگردانی نسخهٔ خودکار</h2>
    <p class="help" style="margin:.5rem 0 0;color:var(--ink);font-size:.9375rem">داده‌های فعلی با نسخهٔ ${esc(formatAutoBackupTime(sheet.at))}، ساعت ${esc(J.formatTime(new Date(sheet.at)))} (${fa(sheet.count)} یادآور) جایگزین شوند؟ وضعیت فعلی قبل از بازگردانی ذخیره می‌شود.</p>
    <div class="sheet-actions">
      <button type="button" class="btn primary block" data-action="autobackup-restore-confirm">${icon('undo', 20)}بازگردانی</button>
      <button type="button" class="btn secondary block" data-action="sheet-close">انصراف</button>
    </div>`;
  return { html, centered: true };
}

// ---------- رندر کلی ----------
function renderView() {
  if (ui.tab === 'home') renderHome();
  else if (ui.tab === 'calendar') renderCalendar();
  else if (ui.tab === 'history') renderHistory();
  else renderSettings();
}

function render() {
  applyTheme();
  renderHeader();
  updateTabs();
  renderView();
  renderModal();
}

function voicePanelHtml() {
  const transcript = ui.draft.text.trim();
  const bars = Array.from({ length: 25 }, (_, i) => `<i style="animation-delay:${-i * 53}ms"></i>`).join('');
  const supported = !!SpeechRecognitionCtor;
  const status = ui.listening ? 'در حال شنیدن' : (ui.speechError ? 'نیاز به بررسی' : (transcript ? 'فرمان دریافت شد' : 'آمادهٔ شنیدن'));
  const message = ui.speechError || (supported
    ? (transcript ? 'متن فرمان در فرم اصلی قرار گرفت؛ می‌توانی آن را اصلاح کنی.' : 'آرام و واضح صحبت کن؛ تاریخ و ساعت را هم می‌توانی بگویی.')
    : 'تشخیص گفتار در این مرورگر در دسترس نیست. پنجره را ببند و فرمان را در کادر اصلی تایپ کن.');
  return `
    <div class="voice-overlay" id="voice-overlay" data-action="voice-backdrop">
      <span class="voice-particle particle-a" aria-hidden="true"></span>
      <span class="voice-particle particle-b" aria-hidden="true"></span>
      <span class="voice-particle particle-c" aria-hidden="true"></span>
      <span class="voice-particle particle-d" aria-hidden="true"></span>
      <span class="voice-particle particle-e" aria-hidden="true"></span>
      <section class="voice-panel glass-sheet ${ui.listening ? 'is-listening' : ''}" role="dialog" aria-modal="true" aria-labelledby="voice-title" tabindex="-1">
        <div class="voice-panel-top">
          <span class="voice-live"><i></i><span id="voice-status">${status}</span></span>
          <button type="button" class="voice-close" data-action="voice-close" aria-label="بستن پنجره">${icon('x', 20)}</button>
        </div>
        <div class="voice-orb-wrap" aria-hidden="true">
          <span class="voice-orb-halo"></span>
          <span class="voice-orb-ring ring-one"></span>
          <span class="voice-orb-ring ring-two"></span>
          <span class="voice-orb-core">${icon('mic', 38)}</span>
        </div>
        <h2 id="voice-title">${ui.listening ? 'دارم گوش می‌دهم…' : 'چی رو یادت بیارم؟'}</h2>
        <p class="voice-subtitle">${ui.listening ? 'فرمانت را واضح و طبیعی بیان کن' : 'با صدات یادآورت رو بساز'}</p>
        <div class="voice-wave" aria-hidden="true">${bars}</div>
        <div class="voice-transcript" id="voice-transcript" aria-live="polite">
          ${transcript ? esc(transcript) : '<span>متن فرمانت اینجا نمایش داده می‌شود…</span>'}
        </div>
        <p class="voice-message ${ui.speechError ? 'has-error' : ''}" id="voice-message">${esc(message)}</p>
        <div class="voice-actions">
          ${supported ? `<button type="button" class="voice-main-action ${ui.listening ? 'active' : ''}" data-action="voice-toggle">
            <span class="voice-action-icon">${icon(ui.listening ? 'pause' : 'mic', 19)}</span>${ui.listening ? 'توقف شنیدن' : 'شروع شنیدن'}
          </button>` : ''}
          <button type="button" class="voice-main-action voice-save-action" data-action="voice-save" ${transcript ? '' : 'hidden'}>
            <span class="voice-action-icon">${icon('check', 19)}</span>ثبت یادآور
          </button>
          <button type="button" class="voice-secondary-action" data-action="voice-close">بازگشت به یادآور</button>
        </div>
        <div class="voice-safe-note">${supported ? 'برای بهترین نتیجه، دسترسی میکروفن را مجاز کن' : 'ورودی متنی همیشه در دسترس است'}</div>
      </section>
    </div>`;
}

function renderVoicePanel() {
  const root = $('#modal-root');
  if (!root) return;
  root.innerHTML = voicePanelHtml();
  document.body.classList.add('voice-only-mode');
  hydrateIcons(root);
  document.body.style.overflow = 'hidden';
  requestAnimationFrame(() => root.querySelector('.voice-panel')?.focus({ preventScroll: true }));
}

function updateVoicePanel() {
  const overlay = $('#voice-overlay');
  if (!overlay || !ui.voicePanelOpen) return;
  const panel = overlay.querySelector('.voice-panel');
  const transcript = overlay.querySelector('#voice-transcript');
  const status = overlay.querySelector('#voice-status');
  const title = overlay.querySelector('#voice-title');
  const subtitle = overlay.querySelector('.voice-subtitle');
  const message = overlay.querySelector('#voice-message');
  const action = overlay.querySelector('[data-action="voice-toggle"]');
  const text = ui.draft.text.trim();
  const supported = !!SpeechRecognitionCtor;
  if (panel) panel.classList.toggle('is-listening', ui.listening);
  if (status) status.textContent = ui.listening ? 'در حال شنیدن' : (ui.speechError ? 'نیاز به بررسی' : (text ? 'فرمان دریافت شد' : 'آمادهٔ شنیدن'));
  if (title) title.textContent = ui.listening ? 'دارم گوش می‌دهم…' : 'چی رو یادت بیارم؟';
  if (subtitle) subtitle.textContent = ui.listening ? 'فرمانت را واضح و طبیعی بیان کن' : 'با صدات یادآورت رو بساز';
  if (transcript) transcript.innerHTML = text ? esc(text) : '<span>متن فرمانت اینجا نمایش داده می‌شود…</span>';
  if (message) {
    message.textContent = ui.speechError || (supported
      ? (text ? 'متن فرمان در فرم اصلی قرار گرفت؛ می‌توانی آن را اصلاح کنی.' : 'آرام و واضح صحبت کن؛ تاریخ و ساعت را هم می‌توانی بگویی.')
      : 'تشخیص گفتار در این مرورگر در دسترس نیست. پنجره را ببند و فرمان را در کادر اصلی تایپ کن.');
    message.classList.toggle('has-error', !!ui.speechError);
  }
  if (action) {
    action.classList.toggle('active', ui.listening);
    action.innerHTML = `<span class="voice-action-icon">${icon(ui.listening ? 'pause' : 'mic', 19)}</span>${ui.listening ? 'توقف شنیدن' : 'شروع شنیدن'}`;
    hydrateIcons(action);
  }
  const saveAction = overlay.querySelector('[data-action="voice-save"]');
  if (saveAction) saveAction.hidden = !text;
}

function openVoicePanel() {
  if (ui.voicePanelOpen) return;
  ui.voicePanelOpen = true;
  ui.speechError = '';
  ui.draftError = '';
  renderVoicePanel();
  if (SpeechRecognitionCtor) toggleVoice();
  else {
    ui.speechError = 'تشخیص گفتار در این مرورگر پشتیبانی نمی‌شود.';
    updateVoicePanel();
    updateDraftUI();
  }
}

function closeVoicePanel() {
  const overlay = $('#voice-overlay');
  if (!ui.voicePanelOpen || !overlay) return;
  if (ui.listening) stopVoice();
  ui.listening = false;
  ui.voicePanelOpen = false;
  document.body.classList.remove('voice-only-mode');
  overlay.classList.add('is-closing');
  document.body.style.overflow = '';
  window.setTimeout(() => {
    if (!ui.voicePanelOpen && overlay.isConnected) overlay.remove();
  }, 560);
  updateMicUI();
}

function saveFromVoicePanel() {
  if (ui.listening) stopVoice();
  parseDraft();
  saveDraft();
  // saveDraft فرم را فقط در حالت موفقیت پاک می‌کند؛ در حالت خطا popup باز بماند
  // تا کاربر تاریخ/ساعت را اصلاح کند یا به فرم اصلی برگردد.
  if (!ui.draft.text.trim()) closeVoicePanel();
}

function switchTab(tab) {
  if (!['home', 'calendar', 'history', 'settings'].includes(tab)) return;
  if (ui.voicePanelOpen) closeVoicePanel();
  else if (ui.listening) stopVoice();
  ui.tab = tab;
  ui.sheets = [];
  ui.editing = null;
  ui.editingError = '';
  render();
  window.scrollTo({ top: 0, behavior: 'instant' in window ? 'instant' : 'auto' });
  const view = $('#view');
  if (view) view.focus({ preventScroll: true });
}

// ---------- گفتار ----------
const SpeechRecognitionCtor = window.SpeechRecognition || window.webkitSpeechRecognition;
let recognizer = null;
let speechBaseText = '';

function setDraftText(text) {
  const d = ui.draft;
  if (!text.trim() && d.text.trim()) {
    // پاک شدن کامل متن: فیلدهای تحلیل‌شده بازنشانی شوند.
    const cat = d.category;
    Object.assign(d, blankDraft(cat));
  }
  d.text = text;
  const ta = $('#command-input');
  if (ta) { ta.value = text; resizeTextarea(); }
  parseDraft();
  updateDraftUI();
}

function stopVoice() {
  if (recognizer) { try { recognizer.stop(); } catch (_) { /* ignore */ } }
}

function toggleVoice() {
  if (ui.listening) { stopVoice(); return; }
  if (!SpeechRecognitionCtor) {
    ui.speechError = 'سرویس تشخیص گفتار در این مرورگر در دسترس نیست. می‌توانی فرمانت را تایپ کنی.';
    ui.draftError = '';
    updateDraftUI();
    return;
  }
  ui.speechError = '';
  ui.draftError = '';
  try {
    recognizer = new SpeechRecognitionCtor();
    recognizer.lang = 'fa-IR';
    recognizer.interimResults = true;
    recognizer.continuous = false;
    recognizer.maxAlternatives = 1;
    speechBaseText = ui.draft.text.trim();
    recognizer.onstart = () => { ui.listening = true; updateMicUI(); updateVoicePanel(); };
    recognizer.onresult = (event) => {
      let transcript = '';
      for (let i = 0; i < event.results.length; i++) transcript += event.results[i][0].transcript;
      const text = (speechBaseText ? speechBaseText + ' ' : '') + transcript.trim();
      const d = ui.draft;
      d.text = text;
      const ta = $('#command-input'); if (ta) { ta.value = text; resizeTextarea(); }
      parseDraft();
      updateDraftUI();
      updateVoicePanel();
    };
    recognizer.onerror = (event) => {
      const code = event.error || '';
      if (code === 'aborted') return;
      if (code === 'not-allowed' || code === 'service-not-allowed') ui.speechError = 'اجازهٔ میکروفن داده نشده؛ آن را فعال کن یا فرمانت را تایپ کن.';
      else if (code === 'no-speech') ui.speechError = 'چیزی نشنیدم؛ دوباره بزن و واضح‌تر بگو یا فرمانت را تایپ کن.';
      else if (code === 'network') ui.speechError = 'سرویس گفتار به اینترنت نیاز دارد یا در دسترس نیست. می‌توانی تایپ کنی.';
      else ui.speechError = 'مشکلی در ضبط صدا پیش آمد؛ دوباره امتحان کن یا فرمانت را تایپ کن.';
      ui.listening = false;
      updateMicUI();
      updateVoicePanel();
    };
    recognizer.onend = () => { ui.listening = false; updateMicUI(); updateVoicePanel(); };
    recognizer.start();
  } catch (_) {
    ui.listening = false;
    ui.speechError = 'ضبط صدا شروع نشد. دوباره امتحان کن یا فرمانت را تایپ کن.';
    updateMicUI();
    updateVoicePanel();
  }
}

// ---------- پشتیبان و تنظیمات ----------
function downloadFile(filename, content, type) {
  const blob = new Blob([content], { type });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = filename; a.rel = 'noopener';
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

function stampForFile() {
  const d = new Date();
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

function onImportFileChosen(file) {
  if (!file) return;
  if (file.size > 5 * 1024 * 1024) { showToast('حجم فایل پشتیبان بیش از حد مجاز است.'); return; }
  const reader = new FileReader();
  reader.onerror = () => showToast('خواندن فایل پشتیبان ممکن نشد.');
  reader.onload = () => {
    const text = String(reader.result || '');
    let parsed;
    try { parsed = JSON.parse(text); } catch (_) { showToast('فایل پشتیبان معتبر نیست.'); return; }
    if (!parsed || parsed.format !== 'yadam-backup' || Number(parsed.version) !== 1 || !Array.isArray(parsed.reminders)) {
      showToast('فایل پشتیبان معتبر نیست.'); return;
    }
    if (!parsed.reminders.length) { showToast('این فایل پشتیبان هیچ یادآوری ندارد.'); return; }
    ui.importError = '';
    ui.sheets.push({ type: 'import', text, count: parsed.reminders.length });
    renderModal();
  };
  reader.readAsText(file);
}

async function connectPush() {
  const raw = $('#server-url')?.value ?? ui.serverUrlInput ?? store.settings.serverUrl ?? '';
  ui.serverUrlInput = raw;
  ui.pushUi.busy = true; ui.pushUi.error = '';
  renderView();
  try {
    await notify.subscribePush(raw);
    ui.pushUi.busy = false; ui.pushUi.error = '';
    ui.serverUrlInput = null;
    showToast('اعلان سروری فعال شد.');
  } catch (err) {
    ui.pushUi.busy = false;
    ui.pushUi.error = err?.message || 'اتصال به سرور اعلان ناموفق بود.';
  }
  renderView();
}

async function disconnectPush() {
  ui.pushUi.busy = true; ui.pushUi.error = '';
  renderView();
  try { await notify.unsubscribePush(); showToast('اعلان سروری قطع شد.'); }
  catch (_) { ui.pushUi.error = 'قطع اتصال ناموفق بود.'; }
  ui.pushUi.busy = false;
  renderView();
}

async function enableNotifications() {
  ui.notifyError = '';
  try { await notify.requestNotificationPermission(); showToast('اعلان‌ها فعال شد.'); }
  catch (err) { ui.notifyError = err?.message || 'فعال‌سازی اعلان ناموفق بود.'; }
  renderView();
}

async function testNotification() {
  ui.notifyError = '';
  try { await notify.sendTestNotification(); showToast('اعلان آزمایشی فرستاده شد.'); }
  catch (err) { ui.notifyError = err?.message || 'ارسال اعلان آزمایشی ناموفق بود.'; }
  renderView();
}

// ---------- رویدادها ----------
function onBackdropClick(target) {
  const wrap = target.closest('.overlay');
  if (wrap && target === wrap) closeTopSheet();
}

function handleClick(event) {
  const el = event.target.closest('[data-action]');
  if (!el) return;
  const action = el.dataset.action;
  if (action === 'backdrop') { onBackdropClick(el); return; }

  switch (action) {
    case 'mic': openVoicePanel(); break;
    case 'voice-toggle': toggleVoice(); break;
    case 'voice-save': saveFromVoicePanel(); break;
    case 'voice-close': closeVoicePanel(); break;
    case 'voice-backdrop': if (event.target === el) closeVoicePanel(); break;
    case 'save-draft': saveDraft(); break;
    case 'clear-draft': {
      if (ui.listening) stopVoice();
      const cat = ui.draft.category;
      ui.draft = blankDraft(cat);
      ui.draftError = ''; ui.speechError = '';
      renderHome();
      const ta = $('#command-input'); if (ta) ta.focus();
      break;
    }
    case 'use-example': {
      const i = Number(el.dataset.index);
      if (ui.examples[i]) fillExample(ui.examples[i]);
      break;
    }
    case 'scan': break; // placeholder never used
    case 'pick-date': openDateSheet(el.dataset.target === 'edit' ? 'editDate' : 'draft'); break;
    case 'pick-time': openTimeSheet(el.dataset.target === 'edit' ? 'edit' : 'draft'); break;
    case 'pick-repeat': openRepeatSheet(el.dataset.target === 'edit' ? 'edit' : 'draft'); break;
    case 'pick-category': openCategorySheet(el.dataset.target === 'edit' ? 'edit' : 'draft'); break;

    case 'complete-item': {
      const item = findUpcomingItem(el.dataset.key);
      if (item) completeItem(item);
      break;
    }
    case 'snooze-item': {
      const item = findUpcomingItem(el.dataset.key);
      if (item) openSnoozeSheet(item);
      break;
    }
    case 'edit-reminder': {
      const id = Number(el.dataset.id);
      if (ui.tab === 'calendar' && ui.sheets.length) ui.sheets = [];
      openEditSheet(id);
      break;
    }
    case 'delete-item': {
      const item = findUpcomingItem(el.dataset.key);
      if (item) openDeleteSheet(item);
      break;
    }
    case 'delete-reminder': {
      const r = store.getReminder(Number(el.dataset.id));
      if (r) openDeleteSheet({ kind: 'series', id: r.id, title: r.title, reminder: r });
      break;
    }
    case 'enable-reminder': {
      store.setEnabled(Number(el.dataset.id), true);
      renderHomeList(); renderHeader();
      showToast('یادآور دوباره فعال شد.');
      notify.syncPush();
      break;
    }
    case 'toggle-disabled': ui.home.showDisabled = !ui.home.showDisabled; renderHomeList(); break;
    case 'filter-cat': ui.home.category = el.dataset.cat; renderHomeList(); break;
    case 'home-clear-filters': ui.home.query = ''; ui.home.category = 'all'; renderHomeList(); break;
    case 'search-clear': ui.home.query = ''; renderHomeList(); const si = $('#search-input'); if (si) si.focus(); break;

    case 'cal-prev': calMove(-1, 0); break;
    case 'cal-next': calMove(1, 0); break;
    case 'cal-year-prev': calMove(0, -1); break;
    case 'cal-year-next': calMove(0, 1); break;
    case 'cal-today': ui.cal = initialCalendar(); renderCalendar(); break;
    case 'cal-day': {
      const ts = Number(el.dataset.ts);
      const d = startOfDay(new Date(ts));
      const [jy, jm] = J.fromDate(d);
      ui.cal = { jy, jm, selKey: dateKey(d) };
      renderCalendar();
      break;
    }
    case 'day-add-new': {
      const parts = ui.cal.selKey.split('-').map(Number);
      const date = J.toDate(parts[0], parts[1], parts[2]);
      ui.draft = blankDraft('');
      ui.draft.date = date; ui.draft.dateManual = true;
      ui.draft.time = { hour: 9, minute: 0 }; ui.draft.timeManual = true;
      ui.draftError = ''; ui.speechError = '';
      switchTab('home');
      const ta = $('#command-input'); if (ta) ta.focus();
      break;
    }

    case 'history-filter': ui.history.filter = el.dataset.filter; renderHistory(); break;

    case 'sheet-close': closeTopSheet(); break;
    case 'edit-save': saveEdit(); break;
    case 'edit-toggle-enabled': {
      if (ui.editing) ui.editing.enabled = !ui.editing.enabled;
      renderModal();
      break;
    }
    case 'delete-confirm': {
      const top = ui.sheets[ui.sheets.length - 1];
      if (top?.type === 'delete') confirmDelete(top);
      break;
    }
    case 'alert-complete': {
      const top = ui.sheets[ui.sheets.length - 1];
      if (top?.type === 'alert') completeItem(top.item, true);
      break;
    }
    case 'alert-snooze': {
      const top = ui.sheets[ui.sheets.length - 1];
      if (top?.type === 'alert') applySnooze(top.item, Date.now() + Number(el.dataset.min || 10) * 60000);
      break;
    }
    case 'alert-close': {
      ui.sheets = ui.sheets.filter((s) => s.type !== 'alert');
      renderModal();
      break;
    }

    case 'date-quick': {
      const offset = Number(el.dataset.offset) || 0;
      const t = new Date(); const d = new Date(t.getFullYear(), t.getMonth(), t.getDate() + offset);
      chooseDate(d.getTime());
      break;
    }
    case 'date-pick': chooseDate(Number(el.dataset.ts)); break;
    case 'picker-prev':
    case 'picker-next': {
      const top = ui.sheets[ui.sheets.length - 1];
      if (!top || top.type !== 'date') break;
      const delta = action === 'picker-prev' ? -1 : 1;
      let jy = top.jy, jm = top.jm + delta;
      if (jm < 1) { jm = 12; jy -= 1; }
      if (jm > 12) { jm = 1; jy += 1; }
      top.jy = jy; top.jm = jm;
      renderModal();
      break;
    }
    case 'time-quick': {
      ui.timeDraft = el.dataset.time;
      const ti = $('#time-input'); if (ti) ti.value = ui.timeDraft;
      confirmTimeValue(ui.timeDraft);
      break;
    }
    case 'time-confirm': {
      const ti = $('#time-input');
      confirmTimeValue(ti ? ti.value : ui.timeDraft);
      break;
    }
    case 'category-pick': applyCategory(el.dataset.cat || ''); break;
    case 'category-custom': {
      const raw = ui.customCategory.trim();
      if (!raw) { ui.categoryError = 'نام دسته را بنویس.'; renderModal(); break; }
      ui.categoryError = '';
      applyCategory(raw);
      break;
    }
    case 'repeat-type': {
      const rp = ui.repeatDraft;
      if (!rp) break;
      rp.type = normalizeRepeatType(el.dataset.type);
      rp.error = '';
      renderModal();
      break;
    }
    case 'repeat-weekday': {
      const rp = ui.repeatDraft; const bit = Number(el.dataset.bit);
      rp.days = (rp.days || 0) ^ (1 << bit);
      rp.error = '';
      renderModal();
      // برگرداندن فوکوس به همان دکمه پس از رندر
      const again = document.querySelector(`[data-action="repeat-weekday"][data-bit="${bit}"]`);
      if (again) again.focus({ preventScroll: true });
      break;
    }
    case 'repeat-interval-dec': ui.repeatDraft.interval = Math.max(1, (ui.repeatDraft.interval || 2) - 1); renderModal(); break;
    case 'repeat-interval-inc': ui.repeatDraft.interval = Math.min(365, (ui.repeatDraft.interval || 2) + 1); renderModal(); break;
    case 'repeat-day-dec': ui.repeatDraft.day = Math.max(1, (ui.repeatDraft.day || 1) - 1); renderModal(); break;
    case 'repeat-day-inc': ui.repeatDraft.day = Math.min(31, (ui.repeatDraft.day || 1) + 1); renderModal(); break;
    case 'repeat-end-mode': ui.repeatDraft.endMode = el.dataset.mode; ui.repeatDraft.error = ''; renderModal(); break;
    case 'repeat-end-date': openDateSheet('repeatEnd'); break;
    case 'repeat-count-dec': ui.repeatDraft.count = Math.max(1, (ui.repeatDraft.count || 1) - 1); renderModal(); break;
    case 'repeat-count-inc': ui.repeatDraft.count = Math.min(365, (ui.repeatDraft.count || 1) + 1); renderModal(); break;
    case 'repeat-confirm': confirmRepeat(); break;

    case 'snooze-quick': snoozeQuick(Number(el.dataset.min) || 10); break;
    case 'snooze-custom-confirm': snoozeCustomConfirm(); break;

    case 'set-theme': {
      store.updateSettings({ darkMode: el.dataset.mode });
      applyTheme();
      renderSettings();
      break;
    }
    case 'notify-enable': enableNotifications(); break;
    case 'notify-test': testNotification(); break;
    case 'push-connect': connectPush(); break;
    case 'push-disconnect': disconnectPush(); break;

    case 'autobackup-toggle': {
      const st = autoBackup.getStatus();
      if (!st.supported) break;
      const on = !st.enabled;
      autoBackup.setEnabled(on);
      if (on) autoBackup.captureNow('فعال‌سازی پشتیبان خودکار');
      renderSettings();
      showToast(on ? 'پشتیبان خودکار روشن شد.' : 'پشتیبان خودکار خاموش شد.');
      break;
    }
    case 'autobackup-open': {
      autoBackup.refresh().then(() => {
        ui.sheets.push({ type: 'autobackup' });
        renderModal();
      });
      break;
    }
    case 'autobackup-restore': {
      const id = Number(el.dataset.id);
      const snap = autoBackup.getStatus().snapshots.find((s) => s.id === id);
      if (!snap) { showToast('این نسخه پیدا نشد.'); break; }
      ui.sheets.push({ type: 'autobackup-confirm', id, at: snap.at, label: snap.label, count: snap.count });
      renderModal();
      break;
    }
    case 'autobackup-restore-confirm': {
      const top = ui.sheets[ui.sheets.length - 1];
      if (!top || top.type !== 'autobackup-confirm') break;
      autoBackup.restoreById(top.id).then((res) => {
        if (!res.ok) { showToast(res.error || 'بازگردانی نسخه ممکن نشد.'); return; }
        ui.sheets = [];
        ui.draft = blankDraft('');
        ui.draftError = '';
        render();
        showToast('این نسخه بازگردانی شد.');
        notify.syncPush();
      });
      break;
    }
    case 'export-json': {
      const json = store.exportBackup();
      downloadFile(`yadam-backup-${stampForFile()}.json`, json, 'application/json;charset=utf-8');
      showToast('پشتیبان JSON ذخیره شد.');
      break;
    }
    case 'import-json': {
      const input = $('#import-file');
      if (input) { input.value = ''; input.click(); }
      break;
    }
    case 'import-confirm': {
      const top = ui.sheets[ui.sheets.length - 1];
      if (!top || top.type !== 'import') break;
      try {
        const res = store.importBackup(top.text);
        ui.sheets = [];
        ui.importError = '';
        render();
        showToast(`${fa(res.count)} یادآور بازگردانی شد.`);
        notify.syncPush();
      } catch (err) {
        ui.importError = err?.message || 'فایل پشتیبان معتبر نیست.';
        renderModal();
      }
      break;
    }
    case 'export-ics': {
      const ics = store.exportIcs();
      downloadFile(`yadam-calendar-${stampForFile()}.ics`, ics, 'text/calendar;charset=utf-8');
      showToast('فایل تقویم آماده شد.');
      break;
    }
    case 'clear-data': {
      ui.clearError = '';
      ui.sheets.push({ type: 'clear' });
      renderModal();
      break;
    }
    case 'clear-confirm': {
      const snap = store.snapshot();
      autoBackup.clearAll();
      store.deleteAllData();
      ui.sheets = [];
      ui.draft = blankDraft('');
      ui.draftError = '';
      render();
      showToast('همهٔ داده‌ها پاک شد.', {
        actionLabel: 'واگرد',
        onAction: () => { store.restoreSnapshot(snap); render(); notify.syncPush(); },
      });
      notify.syncPush();
      break;
    }
    default: break;
  }
}

let parseTimer = null;
let searchTimer = null;
function handleInput(event) {
  const t = event.target;
  if (t.id === 'command-input') {
    ui.draft.text = t.value;
    ui.draftError = ''; ui.speechError = '';
    resizeTextarea();
    clearTimeout(parseTimer);
    parseTimer = setTimeout(() => { parseDraft(); updateDraftUI(); }, 140);
    return;
  }
  if (t.id === 'edit-title') { if (ui.editing) ui.editing.title = t.value; return; }
  if (t.id === 'time-input') { ui.timeDraft = t.value; return; }
  if (t.id === 'custom-category-input') { ui.customCategory = t.value; return; }
  if (t.id === 'snooze-custom-input') { ui.snoozeCustom = t.value; return; }
  if (t.id === 'server-url') { ui.serverUrlInput = t.value; return; }
  if (t.id === 'search-input') {
    ui.home.query = t.value;
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => {
      renderHomeList();
      const si = $('#search-input');
      if (si) { si.focus(); const v = si.value; si.setSelectionRange(v.length, v.length); }
    }, 140);
    return;
  }
}

function handleKeydown(event) {
  if (event.key === 'Escape' && ui.voicePanelOpen) {
    event.preventDefault();
    closeVoicePanel();
    return;
  }
  if (event.key === 'Escape' && ui.sheets.length) {
    event.preventDefault();
    closeTopSheet();
    return;
  }
  const t = event.target;
  if (t && t.id === 'command-input' && event.key === 'Enter' && !event.shiftKey) {
    event.preventDefault();
    clearTimeout(parseTimer);
    parseDraft();
    updateDraftUI();
    saveDraft();
  }
  if (t && t.id === 'edit-title' && event.key === 'Enter') {
    event.preventDefault();
    saveEdit();
  }
  if (t && t.id === 'custom-category-input' && event.key === 'Enter') {
    event.preventDefault();
    const raw = ui.customCategory.trim();
    if (!raw) { ui.categoryError = 'نام دسته را بنویس.'; renderModal(); return; }
    applyCategory(raw);
  }
  if (t && t.id === 'search-input' && event.key === 'Enter') {
    event.preventDefault();
    clearTimeout(searchTimer);
    renderHomeList();
  }
}

// ---------- آغاز ----------
function init() {
  hydrateIcons(document);
  document.addEventListener('click', handleClick);
  document.addEventListener('input', handleInput);
  document.addEventListener('keydown', handleKeydown);
  document.querySelectorAll('#tabbar .tab').forEach((btn) => {
    btn.addEventListener('click', () => switchTab(btn.dataset.tab));
  });
  const importInput = $('#import-file');
  if (importInput) importInput.addEventListener('change', () => onImportFileChosen(importInput.files?.[0]));

  // میان‌بر افزودن یادآور از منوی برنامه (manifest shortcuts) و دکمه‌های اعلان
  try {
    const params = new URLSearchParams(location.search);
    // اجرای عادی PWA همیشه از صفحهٔ ثبت یادآور شروع شود؛ تب تنظیمات نباید از
    // اجرای قبلی یا بازگشت مرورگر به‌عنوان صفحهٔ شروع باقی بماند.
    ui.tab = 'home';
    if (params.get('action') === 'new') {
      ui.tab = 'home';
      setTimeout(() => { const ta = $('#command-input'); if (ta) ta.focus(); }, 250);
    }
    if (params.get('voice') === '1') {
      setTimeout(() => openVoicePanel(), 350);
    }
    const action = params.get('done') === '1' ? 'done' : (params.get('snooze') ? 'snooze' : '');
    if (action) {
      const tag = params.get('tag') || '';
      const rid = params.get('rid');
      const due = params.get('due');
      const cleaned = new URL(location.href);
      ['done', 'snooze', 'rid', 'tag', 'due', 'source'].forEach((k) => cleaned.searchParams.delete(k));
      history.replaceState(null, '', cleaned.pathname + cleaned.search + cleaned.hash);
      setTimeout(() => {
        if (!applyNotificationAction(action, tag, rid, due)) showToast('این یادآور دیگر در فهرست نیست.');
      }, 0);
    }
  } catch (_) { /* ignore */ }

  notify.setDueHandler((item) => {
    if (!ui.sheets.length) {
      ui.sheets.push({ type: 'alert', item });
      renderModal();
    } else {
      showToast(`وقتِ «${item.title}» است`);
      notify.showSystemNotification(item.title, { body: store.formatDue(item.dueAt), tag: item.key });
    }
  });
  notify.setNotificationActionHandler((action, tag, reminderId, dueAt) => {
    applyNotificationAction(action, tag, reminderId, dueAt);
  });

  autoBackup.onChange(() => {
    const last = $('#autobackup-last');
    if (last) last.textContent = autoBackupStatusHtml();
  });
  autoBackup.initAutoBackup().then(() => {
    if (ui.tab === 'settings' && !ui.sheets.length) renderSettings();
  });

  render();
  notify.startScheduler();
  notify.registerServiceWorker();
  notify.syncPush();
  window.addEventListener('online', () => notify.syncPush());
  // هر دقیقه برچسب‌های نسبی (امروز/فردا) در صفحهٔ اصلی به‌روز شوند.
  setInterval(() => {
    if (ui.tab === 'home' && !ui.sheets.length && document.visibilityState === 'visible' && !$('#search-input')?.matches(':focus')) {
      renderHeader(); renderHomeList();
    }
  }, 60000);
}

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
else init();
