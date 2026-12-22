/**
 * پورت جاوااسکریپتی ReminderParser.java
 * تحلیل فرمان فارسی مثل:
 * «بیست و هشتم مهر ماه صبح ساعت یازده یادم بنداز برم بانک»
 * خروجی: عنوان کار، تاریخ (نیمه‌شب محلی) و ساعت.
 */

import { fromDate, toDate, monthLength } from './jalali.js';
import { normalizeForParse, cleanSpaces } from './persian.js';

export const REPEAT_NONE = 0;
export const REPEAT_DAILY = 1;
export const REPEAT_WEEKLY = 2;
export const REPEAT_MONTHLY = 3;
export const REPEAT_EVERY_N_DAYS = 4;
export const REPEAT_YEARLY = 5;

const PERIOD_AM = 'AM';
const PERIOD_NOON = 'NOON';
const PERIOD_PM = 'PM';
const PERIOD_NIGHT = 'NIGHT';

// ------------------------------------------------------------------ واژگان

const NUM = new Map();
const MONTHS = new Map();
const PERIOD_TOKENS = new Set([
  'صبح', 'بامداد', 'ظهر', 'نیمروز', 'عصر', 'عصری',
  'شب', 'شبانه', 'شبانگاه', 'بعدازظهر', 'بعدظهر', 'بعد', 'ازظهر', 'از',
]);

function putNum(value, ...words) {
  for (const w of words) {
    NUM.set(w, value);
  }
}

function putMonth(month, ...words) {
  for (const w of words) {
    MONTHS.set(w, month);
    MONTHS.set(w + 'ماه', month);
    // در یکسان‌سازی متن، «آ» به «ا» تبدیل می‌شود (آبان → ابان، آذر → اذر)
    const plain = w.replace(/آ/g, 'ا');
    MONTHS.set(plain, month);
    MONTHS.set(plain + 'ماه', month);
  }
}

// اعداد اصلی
putNum(1, 'یک', 'یه');
putNum(2, 'دو');
putNum(3, 'سه');
putNum(4, 'چهار');
putNum(5, 'پنج');
putNum(6, 'شش', 'شیش');
putNum(7, 'هفت');
putNum(8, 'هشت');
putNum(9, 'نه');
putNum(10, 'ده');
putNum(11, 'یازده', 'یازدهم');
putNum(12, 'دوازده', 'دوازدهم');
putNum(13, 'سیزده', 'سیزدهم');
putNum(14, 'چهارده', 'چهاردهم');
putNum(15, 'پانزده', 'پونزده', 'پانزدهم', 'پونزهم');
putNum(16, 'شانزده', 'شونزده', 'شانزدهم', 'شونزدهم');
putNum(17, 'هفده', 'هفدهم');
putNum(18, 'هجده', 'هیجده', 'هجدهم', 'هیجدهم');
putNum(19, 'نوزده', 'نوزدهم');
putNum(20, 'بیست', 'بیستم');
putNum(30, 'سی', 'سیم');
putNum(40, 'چهل', 'چهلم');
putNum(50, 'پنجاه', 'پنجاهم');
putNum(60, 'شصت', 'شصتم');
putNum(70, 'هفتاد', 'هفتادم');
putNum(80, 'هشتاد', 'هشتادم');
putNum(90, 'نود', 'نودم');
putNum(100, 'صد', 'یکصد');
putNum(200, 'دویست');
putNum(300, 'سیصد');
putNum(400, 'چهارصد');
putNum(500, 'پانصد', 'پونصد');
putNum(600, 'ششصد');
putNum(700, 'هفتصد');
putNum(800, 'هشتصد');
putNum(900, 'نهصد');
// شکل‌های ترتیبی
putNum(1, 'اول', 'یکم');
putNum(2, 'دوم');
putNum(3, 'سوم');
putNum(4, 'چهارم');
putNum(5, 'پنجم');
putNum(6, 'ششم');
putNum(7, 'هفتم');
putNum(8, 'هشتم');
putNum(9, 'نهم');
putNum(10, 'دهم');
putNum(0, 'ام'); // پسوند «سی‌ام» پس از تبدیل نیم‌فاصله به فاصله

putMonth(1, 'فروردین', 'فروردين');
putMonth(2, 'اردیبهشت', 'ارد');
putMonth(3, 'خرداد');
putMonth(4, 'تیر');
putMonth(5, 'مرداد', 'امرداد');
putMonth(6, 'شهریور');
putMonth(7, 'مهر');
putMonth(8, 'آبان');
putMonth(9, 'آذر');
putMonth(10, 'دی');
putMonth(11, 'بهمن');
putMonth(12, 'اسفند');

// ------------------------------------------------------------------ کمکی‌ها

function isDigits(s) {
  if (s === undefined || s === null || s.length === 0 || s.length > 4) {
    return false;
  }
  for (let i = 0; i < s.length; i++) {
    if (s[i] < '0' || s[i] > '9') {
      return false;
    }
  }
  return true;
}

function startOfDay(date) {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate(), 0, 0, 0, 0);
}

function addDays(date, days) {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() + days, 0, 0, 0, 0);
}

function addWeeks(date, weeks) {
  return addDays(date, weeks * 7);
}

/** now ممکن است Date یا {hour, minute} باشد. */
function toTime(now) {
  if (now instanceof Date) {
    return { hour: now.getHours(), minute: now.getMinutes() };
  }
  if (now && typeof now === 'object') {
    return { hour: now.hour | 0, minute: now.minute | 0 };
  }
  return { hour: 0, minute: 0 };
}

function dateTimeValue(date, time) {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate(),
    time.hour, time.minute, 0, 0).getTime();
}

/** آیا «تاریخ+ساعت» اولی بعد از دومی است؟ */
function isAfterDateTime(aDate, aTime, bDate, bTime) {
  return dateTimeValue(aDate, aTime) > dateTimeValue(bDate, bTime);
}

function safeJalali(jy, jm, jd) {
  if (jy < 1200 || jy > 1600 || jm < 1 || jm > 12 || jd < 1) {
    return null;
  }
  if (jd > monthLength(jy, jm)) {
    return null;
  }
  try {
    return toDate(jy, jm, jd);
  } catch (e) {
    return null;
  }
}

/** بیت هفته بر اساس getDay() جاوااسکریپت (هم‌ارز Recurrence.weekdayBit در جاوا). */
function weekdayBit(jsDay) {
  return (jsDay + 1) % 7;
}

// ------------------------------------------------------------------ ساعت

function parseClockToken(token, endIndex) {
  const m = /^(\d{1,2}):(\d{2})$/.exec(token);
  if (!m) {
    return null;
  }
  let h = parseInt(m[1], 10);
  const min = parseInt(m[2], 10);
  if (h < 0 || h > 24 || min < 0 || min > 59) {
    return null;
  }
  if (h === 24) {
    h = 0;
  }
  return { hour: h, minute: min, end: endIndex };
}

/** فقط یک عدد (بدون «و» و ادامه‌ی عدد) را می‌خواند. */
function parseSingleNumber(t, start) {
  if (start >= t.length) {
    return null;
  }
  const w = t[start];
  if (isDigits(w)) {
    return { value: parseInt(w, 10), end: start + 1 };
  }
  const v = NUM.get(w);
  if (v === undefined || v === 0) {
    return null;
  }
  return { value: v, end: start + 1 };
}

/** عددسازی از یک یا چند توکن: «بیست و هشتم» => ۲۸ */
function parseNumberAt(t, start) {
  if (start >= t.length) {
    return null;
  }
  const first = t[start];
  if (isDigits(first)) {
    return { value: parseInt(first, 10), end: start + 1 };
  }
  let total = 0;
  let matched = 0;
  let i = start;
  while (i < t.length && matched < 6) {
    const w = t[i];
    if (w === 'و' || w === 'ام') {
      i++;
      continue;
    }
    const v = NUM.get(w);
    if (v === undefined) {
      break;
    }
    total += v;
    matched++;
    i++;
  }
  if (matched === 0) {
    return null;
  }
  return { value: total, end: i };
}

function containsWord(t, word) {
  for (const s of t) {
    if (s === word) {
      return true;
    }
  }
  return false;
}

function isPeriodStart(t, i) {
  const w = t[i];
  if (w === 'امشب') {
    return false;
  }
  return PERIOD_TOKENS.has(w);
}

/** آیا از این توکن یک عبارت زمانی (صبح، بعد از ظهر، شب...) شروع می‌شود؟ */
function matchPeriodForward(t, start, limit) {
  if (start < 0 || start >= limit) {
    return null;
  }
  const w = t[start];
  if (w === 'بعد') {
    if (start + 2 < limit && t[start + 1] === 'از' && t[start + 2] === 'ظهر') {
      return { period: PERIOD_PM, start, end: start + 3 };
    }
    if (start + 1 < limit && t[start + 1] === 'ازظهر') {
      return { period: PERIOD_PM, start, end: start + 2 };
    }
    if (start + 1 < limit && t[start + 1] === 'ظهر') {
      return { period: PERIOD_PM, start, end: start + 2 };
    }
    return null;
  }
  if (w === 'بعدازظهر' || w === 'بعدظهر') {
    return { period: PERIOD_PM, start, end: start + 1 };
  }
  if (w === 'صبح' || w === 'بامداد') {
    return { period: PERIOD_AM, start, end: start + 1 };
  }
  if (w === 'ظهر' || w === 'نیمروز') {
    return { period: PERIOD_NOON, start, end: start + 1 };
  }
  if (w === 'عصر' || w === 'عصری') {
    return { period: PERIOD_PM, start, end: start + 1 };
  }
  if (w === 'شب' || w === 'شبانه' || w === 'شبانگاه') {
    return { period: PERIOD_NIGHT, start, end: start + 1 };
  }
  return null;
}

function applyPeriod(hour, minute, period) {
  let h = hour;
  if (period === PERIOD_AM) {
    if (h === 12) {
      h = 0;
    }
    if (h > 11) {
      return null;
    }
  } else if (period === PERIOD_PM) {
    if (h === 12) {
      h = 12;
    } else if (h > 0 && h < 12) {
      h += 12;
    } else if (h === 0) {
      h = 12;
    }
  } else if (period === PERIOD_NOON) {
    if (h >= 1 && h <= 6) {
      h += 12;
    } else if (h === 0) {
      h = 12;
    }
  } else if (period === PERIOD_NIGHT) {
    if (h === 12) {
      h = 0;
    } else if (h > 0 && h < 12) {
      h += 12;
    }
  }
  if (h < 0 || h > 23 || minute < 0 || minute > 59) {
    return null;
  }
  return { hour: h, minute };
}

/** پس از کلمه‌ی «ساعت»: عدد، ساعت:دقیقه، «و نیم»، «و ربع»، «و ۱۵ دقیقه»... */
function parseAfterWord(t, start, n) {
  if (start >= n) {
    return null;
  }
  let hour;
  let minute = 0;
  let k;
  const cm = parseClockToken(t[start], start + 1);
  if (cm !== null) {
    hour = cm.hour;
    minute = cm.minute;
    k = cm.end;
  } else {
    let nm = parseNumberAt(t, start);
    if (nm === null) {
      return null;
    }
    let end = nm.end;
    // «ساعت هشت و ده دقیقه»: عدد ۱۸ ساخته نشود؛ ساعت ۸ و دقیقه ۱۰ است.
    if (end < n && t[end] === 'دقیقه' && end > start + 1) {
      const first = parseSingleNumber(t, start);
      if (first === null) {
        return null;
      }
      nm = first;
      end = first.end;
    }
    hour = nm.value;
    k = end;
    if (hour > 24) {
      return null;
    }
  }

  // کسری‌های دقیقه: نیم، ربع، «و ۱۵ دقیقه»، «و بیست و پنج دقیقه»
  while (k < n) {
    const w = t[k];
    if (w === 'و') {
      if (k + 1 < n) {
        const next = t[k + 1];
        if (next === 'نیم' || next === 'ربع' || next === 'دقیقه'
          || NUM.has(next) || isDigits(next)) {
          k++;
          continue;
        }
      }
      break;
    }
    if (w === 'نیم') {
      minute += 30;
      k++;
      continue;
    }
    if (w === 'ربع') {
      minute += 15;
      k++;
      continue;
    }
    if (w === 'دقیقه') {
      k++;
      continue;
    }
    if (isDigits(w) || NUM.has(w)) {
      const dm = parseNumberAt(t, k);
      if (dm !== null && dm.end < n && t[dm.end] === 'دقیقه') {
        minute += dm.value;
        k = dm.end + 1;
        continue;
      }
    }
    break;
  }
  if (hour === 24) {
    hour = 0;
  }
  if (hour < 0 || hour > 23 || minute < 0 || minute > 59) {
    return null;
  }
  return { hour, minute, next: k };
}

/** ساعت دقیقاً قبل از کلمه‌ی periodo: «۸ صبح»، «۸:۳۰ عصر» */
function findHourJustBefore(t, periodIndex, used) {
  for (let j = periodIndex - 1; j >= Math.max(0, periodIndex - 2); j--) {
    if (used[j]) {
      break;
    }
    const cm = parseClockToken(t[j], j + 1);
    if (cm !== null && cm.end === periodIndex) {
      return { hour: cm.hour, minute: cm.minute, start: j, end: cm.end };
    }
    const nm = parseSingleNumber(t, j);
    if (nm !== null && nm.end === periodIndex) {
      let hour = nm.value;
      if (hour === 24) {
        hour = 0;
      }
      if (hour >= 0 && hour <= 23) {
        return { hour, minute: 0, start: j, end: nm.end };
      }
    }
  }
  return null;
}

function findPeriodAround(t, wordIndex, after) {
  // بعد از عبارت زمانی
  if (after < t.length) {
    let s = after;
    if (t[s] === 'و' && s + 1 < t.length) {
      s++;
    }
    const pm = matchPeriodForward(t, s, t.length);
    if (pm !== null) {
      return pm;
    }
  }
  // قبل از «ساعت»: «صبح ساعت یازده»، «بعد از ظهر ساعت ۵»
  for (let s = Math.max(0, wordIndex - 4); s < wordIndex; s++) {
    const pm = matchPeriodForward(t, s, wordIndex);
    if (pm !== null && pm.end === wordIndex) {
      return pm;
    }
  }
  return null;
}

function extractTime(t, used) {
  const n = t.length;

  // ۱) الگوی صریح «ساعت ...»
  for (let i = 0; i < n; i++) {
    if (used[i] || t[i] !== 'ساعت') {
      continue;
    }
    const cf = parseAfterWord(t, i + 1, n);
    if (cf === null) {
      continue;
    }
    const pm = findPeriodAround(t, i, cf.next);
    let time = applyPeriod(cf.hour, cf.minute, pm === null ? null : pm.period);
    if (time === null) {
      continue;
    }
    // «امشب ساعت ۹» یعنی ۹ شب، نه ۹ صبح
    if (pm === null && time.hour < 12 && containsWord(t, 'امشب')) {
      time = { hour: (time.hour + 12) % 24, minute: time.minute };
    }
    used[i] = true;
    for (let k = i + 1; k < cf.next; k++) {
      used[k] = true;
    }
    if (pm !== null) {
      for (let k = pm.start; k < pm.end; k++) {
        used[k] = true;
      }
      // «و» قبل از کلمه‌ی periodo اگر جا مانده باشد
      if (pm.start - 1 > i && t[pm.start - 1] === 'و' && !used[pm.start - 1]) {
        used[pm.start - 1] = true;
      }
    }
    return { time, tonight: false };
  }

  // ۲) ساعت بدون کلمه‌ی «ساعت»: «فردا ۸ صبح»، «۸:۳۰ عصر»، «فردا شب»
  for (let i = 0; i < n; i++) {
    if (used[i]) {
      continue;
    }
    if (!isPeriodStart(t, i)) {
      continue;
    }
    const pm = matchPeriodForward(t, i, n);
    if (pm === null) {
      continue;
    }
    const hf = findHourJustBefore(t, i, used);
    if (hf !== null) {
      const time = applyPeriod(hf.hour, hf.minute, pm.period);
      if (time !== null) {
        for (let k = hf.start; k < hf.end; k++) {
          used[k] = true;
        }
        for (let k = pm.start; k < pm.end; k++) {
          used[k] = true;
        }
        return { time, tonight: false };
      }
    }
  }

  // ۳) واژه‌های زمانی تنها: «ظهر»، «نصف شب»، «امشب»، «فردا صبح»
  for (let i = 0; i < n; i++) {
    const w = t[i];
    if (used[i]) {
      continue;
    }
    if (w === 'امشب') {
      used[i] = true;
      return { time: { hour: 20, minute: 0 }, tonight: true };
    }
    if ((w === 'نصف' || w === 'نیمه') && i + 1 < n && t[i + 1] === 'شب') {
      used[i] = true;
      used[i + 1] = true;
      return { time: { hour: 0, minute: 0 }, tonight: false };
    }
    if (!isPeriodStart(t, i)) {
      continue;
    }
    const pm = matchPeriodForward(t, i, n);
    if (pm === null) {
      continue;
    }
    let fallback = null;
    switch (pm.period) {
      case PERIOD_AM:
        fallback = { hour: 9, minute: 0 };
        break;
      case PERIOD_NOON:
        fallback = { hour: 12, minute: 0 };
        break;
      case PERIOD_PM:
        fallback = { hour: 17, minute: 0 };
        break;
      case PERIOD_NIGHT:
        fallback = { hour: 20, minute: 0 };
        break;
      default:
        break;
    }
    if (fallback !== null) {
      for (let k = pm.start; k < pm.end; k++) {
        used[k] = true;
      }
      if (i > 0 && !used[i - 1] && t[i - 1] === 'ساعت') {
        used[i - 1] = true;
      }
      return { time: fallback, tonight: false };
    }
  }
  return null;
}

// ------------------------------------------------------------------ روز هفته

/** روز هفته به شکل getDay(): 0=یکشنبه ... 6=شنبه */
function weekdayAt(t, i) {
  if (i < 0 || i >= t.length) {
    return null;
  }
  const w = t[i];
  if (w === 'شنبه') {
    return 6;
  }
  if (w === 'یکشنبه') {
    return 0;
  }
  if (w === 'دوشنبه') {
    return 1;
  }
  if (w === 'سه' && i + 1 < t.length && t[i + 1] === 'شنبه') {
    return 2;
  }
  if (w === 'سه‌شنبه' || w === 'سهشنبه') {
    return 2;
  }
  if (w === 'چهارشنبه') {
    return 3;
  }
  if (w === 'پنج' && i + 1 < t.length && t[i + 1] === 'شنبه') {
    return 4;
  }
  if (w === 'پنجشنبه') {
    return 4;
  }
  if (w === 'جمعه') {
    return 5;
  }
  return null;
}

function weekdayTokenEnd(t, i) {
  if (i + 1 < t.length && (t[i] === 'سه' || t[i] === 'پنج') && t[i + 1] === 'شنبه') {
    return i + 2;
  }
  return i + 1;
}

/**
 * زنجیرهٔ روزهای هفته با «و» را می‌خواند و ماسک می‌سازد.
 * اگر requirePluralFirst درست باشد، روز اول باید «ها» داشته باشد.
 */
function parseWeekdayChain(t, used, start, maskOut, requirePluralFirst) {
  const n = t.length;
  let k = start;
  let mask = 0;
  let first = true;
  while (k < n) {
    const dow = weekdayAt(t, k);
    if (dow === null || used[k]) {
      break;
    }
    const end = weekdayTokenEnd(t, k);
    const plural = end < n && !used[end] && t[end] === 'ها';
    if (first && requirePluralFirst && !plural) {
      return start;
    }
    mask |= 1 << weekdayBit(dow);
    const consumeTo = plural ? end + 1 : end;
    for (let j = k; j < consumeTo; j++) {
      used[j] = true;
    }
    k = consumeTo;
    first = false;
    // «و» و روز بعد
    if (k < n && !used[k] && t[k] === 'و' && k + 1 < n && !used[k + 1]
      && weekdayAt(t, k + 1) !== null) {
      used[k] = true;
      k++;
      continue;
    }
    break;
  }
  maskOut.value = mask;
  return k;
}

function bitCount(value) {
  let v = value;
  let count = 0;
  while (v) {
    count += v & 1;
    v >>>= 1;
  }
  return count;
}

function nextSelectedDate(start, mask) {
  for (let i = 0; i < 7; i++) {
    const d = addDays(start, i);
    if ((mask & (1 << weekdayBit(d.getDay()))) !== 0) {
      return d;
    }
  }
  return start;
}

function firstWeeklyDate(today, nowTime, time, mask) {
  let candidate = nextSelectedDate(today, mask);
  if (time !== null && !isAfterDateTime(candidate, time, today, nowTime)) {
    candidate = nextSelectedDate(addDays(candidate, 1), mask);
  }
  return candidate;
}

function firstMonthlyDate(today, nowTime, time, day) {
  const j = fromDate(today);
  let jy = j[0];
  let jm = j[1];
  for (let i = 0; i < 24; i++) {
    const d = Math.min(day, monthLength(jy, jm));
    const candidate = toDate(jy, jm, d);
    if (!(candidate.getTime() < today.getTime())) {
      if (time === null || isAfterDateTime(candidate, time, today, nowTime)) {
        return candidate;
      }
    }
    jm++;
    if (jm > 12) {
      jm = 1;
      jy++;
    }
  }
  return today;
}

// ------------------------------------------------------------------ تکرار

function isRepeatPeriodWord(w) {
  return w === 'صبح' || w === 'بامداد' || w === 'ظهر' || w === 'نیمروز'
    || w === 'عصر' || w === 'عصری' || w === 'شب' || w === 'شبانه'
    || w === 'شبانگاه' || w === 'بعدازظهر' || w === 'بعدظهر';
}

/** خروجی: روز ماه یا ۰. قالب‌های «روز ۱۵» یا «۱۵» بعد از «هر ماه». */
function parseMonthlyDayAfter(t, used, start) {
  const n = t.length;
  if (start >= n) {
    return 0;
  }
  let pos = start;
  if (!used[pos] && t[pos] === 'روز') {
    pos++;
  }
  if (pos >= n || used[pos]) {
    return 0;
  }
  const nm = parseNumberAt(t, pos);
  if (nm === null || nm.value < 1 || nm.value > 31) {
    return 0;
  }
  for (let k = start; k < nm.end; k++) {
    used[k] = true;
  }
  return nm.value;
}

function newRecurrence() {
  return {
    type: REPEAT_NONE,
    interval: 0,
    weekdayMask: 0,
    day: 0,
    dayExplicit: false,
    endDate: null,
    count: 0,
  };
}

/** تشخیص عبارت‌های تکرار و علامت‌گذاری توکن‌های آن‌ها تا در عنوان نیایند. */
function extractRecurrence(t, used) {
  const found = newRecurrence();
  const n = t.length;
  for (let i = 0; i < n && found.type === REPEAT_NONE; i++) {
    if (used[i]) {
      continue;
    }
    const w = t[i];

    // «همه روزها» یعنی تکرار روزانه.
    if (w === 'همه' && i + 1 < n && !used[i + 1] && t[i + 1] === 'روزها') {
      used[i] = true;
      used[i + 1] = true;
      found.type = REPEAT_DAILY;
      found.interval = 1;
      break;
    }
    // «اول هر ماه» و «آخر هر ماه».
    if ((w === 'اول' || w === 'آخر') && i + 2 < n && !used[i + 1]
      && !used[i + 2] && t[i + 1] === 'هر' && t[i + 2] === 'ماه') {
      used[i] = true;
      used[i + 1] = true;
      used[i + 2] = true;
      found.type = REPEAT_MONTHLY;
      found.day = w === 'اول' ? 1 : 31;
      found.dayExplicit = true;
      break;
    }
    // «هر شب»، «هر صبح»، «هر عصر»... بخش زمان ممکن است کلمهٔ بازه را قبلاً مصرف کرده باشد.
    if (w === 'هر' && i + 1 < n && isRepeatPeriodWord(t[i + 1])) {
      used[i] = true;
      if (!used[i + 1]) {
        used[i + 1] = true;
      }
      found.type = REPEAT_DAILY;
      found.interval = 1;
      break;
    }
    if (w === 'روزانه') {
      used[i] = true;
      found.type = REPEAT_DAILY;
      found.interval = 1;
      break;
    }
    if (w === 'هفتگی') {
      used[i] = true;
      found.type = REPEAT_WEEKLY;
      break;
    }
    if (w === 'ماهانه') {
      used[i] = true;
      found.type = REPEAT_MONTHLY;
      const day = parseMonthlyDayAfter(t, used, i + 1);
      if (day > 0) {
        found.day = day;
        found.dayExplicit = true;
      }
      break;
    }
    if (w === 'سالانه' || w === 'هرسال') {
      used[i] = true;
      found.type = REPEAT_YEARLY;
      break;
    }
    if (w === 'هر' && i + 1 < n && !used[i + 1]) {
      const next = t[i + 1];
      if (next === 'سال') {
        used[i] = true;
        used[i + 1] = true;
        found.type = REPEAT_YEARLY;
        break;
      }
      if (next === 'روز') {
        used[i] = true;
        used[i + 1] = true;
        found.type = REPEAT_DAILY;
        found.interval = 1;
        break;
      }
      if (next === 'هفته') {
        used[i] = true;
        used[i + 1] = true;
        found.type = REPEAT_WEEKLY;
        // «هر هفته شنبه» یا «هر هفته شنبه‌ها و دوشنبه‌ها» یا «هر هفته روز شنبه»
        let chainEnd = i + 2;
        if (chainEnd < n && !used[chainEnd]
          && (t[chainEnd] === 'روز' || t[chainEnd] === 'روزها' || t[chainEnd] === 'روزهای')
          && chainEnd + 1 < n && !used[chainEnd + 1]
          && weekdayAt(t, chainEnd + 1) !== null) {
          used[chainEnd] = true;
          chainEnd++;
        }
        if (chainEnd < n && !used[chainEnd] && weekdayAt(t, chainEnd) !== null) {
          const maskOut = { value: 0 };
          const end = parseWeekdayChain(t, used, chainEnd, maskOut, false);
          if (end > chainEnd && maskOut.value !== 0) {
            found.weekdayMask = maskOut.value;
          }
        }
        break;
      }
      if (next === 'ماه') {
        used[i] = true;
        used[i + 1] = true;
        found.type = REPEAT_MONTHLY;
        // «پانزدهم هر ماه» / «روز پانزدهم هر ماه»
        if (i > 0 && !used[i - 1]) {
          const before = parseSingleNumber(t, i - 1);
          if (before !== null && before.end === i && before.value >= 1 && before.value <= 31) {
            found.day = before.value;
            found.dayExplicit = true;
            used[i - 1] = true;
            if (i > 1 && !used[i - 2] && t[i - 2] === 'روز') {
              used[i - 2] = true;
            }
          }
        }
        // «هر ماه اول» / «هر ماه آخر»
        if (!found.dayExplicit && i + 2 < n && !used[i + 2]
          && (t[i + 2] === 'اول' || t[i + 2] === 'آخر')) {
          found.day = t[i + 2] === 'اول' ? 1 : 31;
          found.dayExplicit = true;
          used[i + 2] = true;
        }
        if (!found.dayExplicit) {
          const day = parseMonthlyDayAfter(t, used, i + 2);
          if (day > 0) {
            found.day = day;
            found.dayExplicit = true;
          }
        }
        break;
      }
      // «هر دو هفته» / «هر ۲ هفته» / «هر دو هفته یک بار»
      const nmWeeks = parseNumberAt(t, i + 1);
      if (nmWeeks !== null && nmWeeks.end < n && !used[nmWeeks.end]
        && t[nmWeeks.end] === 'هفته'
        && nmWeeks.value >= 1 && nmWeeks.value <= 12) {
        const afterWeek = nmWeeks.end + 1;
        for (let k = i; k < afterWeek; k++) {
          used[k] = true;
        }
        if (afterWeek + 1 < n && !used[afterWeek] && !used[afterWeek + 1]
          && t[afterWeek] === 'یک' && t[afterWeek + 1] === 'بار') {
          used[afterWeek] = true;
          used[afterWeek + 1] = true;
        }
        found.type = REPEAT_EVERY_N_DAYS;
        found.interval = nmWeeks.value * 7;
        break;
      }
      // «هر ۳ روز» / «هر بیست و پنج روز»
      const nm = parseNumberAt(t, i + 1);
      if (nm !== null && nm.end < n && !used[nm.end] && t[nm.end] === 'روز'
        && nm.value >= 1 && nm.value <= 365) {
        for (let k = i; k <= nm.end; k++) {
          used[k] = true;
        }
        found.type = REPEAT_EVERY_N_DAYS;
        found.interval = nm.value;
        break;
      }
      // «هر شنبه» / «هر شنبه‌ها»
      const dow = weekdayAt(t, i + 1);
      if (dow !== null) {
        const maskOut = { value: 0 };
        const end = parseWeekdayChain(t, used, i + 1, maskOut, false);
        if (end > i + 1 && maskOut.value !== 0) {
          used[i] = true;
          found.type = REPEAT_WEEKLY;
          found.weekdayMask = maskOut.value;
          break;
        }
      }
    }
    // «دو هفته یک بار» / «سه هفته یک بار»
    if (w === 'هفته' && i > 0 && i + 2 < n && !used[i - 1] && !used[i + 1]
      && !used[i + 2] && t[i + 1] === 'یک' && t[i + 2] === 'بار') {
      const prev = parseSingleNumber(t, i - 1);
      if (prev !== null && prev.value >= 1 && prev.value <= 12) {
        used[i - 1] = true;
        used[i] = true;
        used[i + 1] = true;
        used[i + 2] = true;
        found.type = REPEAT_EVERY_N_DAYS;
        found.interval = prev.value * 7;
        break;
      }
    }
    // «شنبه‌ها و دوشنبه‌ها»؛ حداقل یک روز باید شکل جمع «ها» داشته باشد
    if (weekdayAt(t, i) !== null) {
      const firstEnd = weekdayTokenEnd(t, i);
      const plural = firstEnd < n && !used[firstEnd] && t[firstEnd] === 'ها';
      if (plural) {
        const maskOut = { value: 0 };
        const end = parseWeekdayChain(t, used, i, maskOut, true);
        if (end > i && maskOut.value !== 0) {
          found.type = REPEAT_WEEKLY;
          found.weekdayMask = maskOut.value;
          break;
        }
      } else if (firstEnd < n && !used[firstEnd] && t[firstEnd] === 'و'
        && firstEnd + 1 < n && !used[firstEnd + 1]
        && weekdayAt(t, firstEnd + 1) !== null) {
        // «شنبه و دوشنبه» بدون «ها» هم یک الگوی تکرار هفتگی است.
        const maskOut = { value: 0 };
        const end = parseWeekdayChain(t, used, i, maskOut, false);
        if (end > i && bitCount(maskOut.value) >= 2) {
          found.type = REPEAT_WEEKLY;
          found.weekdayMask = maskOut.value;
          break;
        }
      }
    }
  }
  return found;
}

// ------------------------------------------------------------------ محدوده تکرار

/** پایان تکرار («تا تاریخ» / «N بار») را فقط وقتی عبارت تکرار وجود دارد جدا می‌کند. */
function extractRepeatLimits(t, used, today, found) {
  const n = t.length;
  for (let i = 0; i < n && found.endDate === null; i++) {
    if (used[i] || t[i] !== 'تا') {
      continue;
    }
    const ep = parseEndPhrase(t, used, today, i);
    if (ep !== null) {
      found.endDate = ep.date;
      for (let k = i; k < ep.end && k < n; k++) {
        used[k] = true;
      }
    }
  }
  for (let i = 0; i < n && found.count === 0; i++) {
    if (used[i]) {
      continue;
    }
    const w = t[i];
    if (!(w === 'بار' || w === 'دفعه' || w === 'مرتبه')) {
      continue;
    }
    const minStart = Math.max(0, i - 5);
    for (let s = minStart; s < i; s++) {
      if (t[s] === 'و' || t[s] === 'ام') {
        continue;
      }
      let clean = true;
      for (let k = s; k < i; k++) {
        if (used[k]) {
          clean = false;
          break;
        }
      }
      if (!clean) {
        continue;
      }
      const nm = parseNumberAt(t, s);
      if (nm === null || nm.end !== i || nm.value < 2 || nm.value > 999) {
        continue;
      }
      for (let k = s; k <= i; k++) {
        used[k] = true;
      }
      found.count = nm.value;
      break;
    }
  }
}

function parseYearAfter(t, used, start) {
  const n = t.length;
  for (let k = start; k < Math.min(n, start + 3); k++) {
    if (used[k]) {
      break;
    }
    const token = t[k];
    if (token === 'سال' && k + 1 < n && !used[k + 1] && isDigits(t[k + 1])) {
      const y = parseInt(t[k + 1], 10);
      if (y >= 1200 && y <= 1600) {
        return { year: y, explicit: true, end: k + 2 };
      }
      break;
    }
    if (isDigits(token) && token.length === 4) {
      const y = parseInt(token, 10);
      if (y >= 1200 && y <= 1600) {
        return { year: y, explicit: true, end: k + 1 };
      }
      break;
    }
    break;
  }
  return { year: 0, explicit: false, end: start };
}

const NUM_DATE_YMD = /^(\d{4})[/-](\d{1,2})[/-](\d{1,2})$/;
const NUM_DATE_DMY = /^(\d{1,2})[/-](\d{1,2})[/-](\d{2,4})$/;

function parseNumericDateToken(w) {
  let m = NUM_DATE_YMD.exec(w);
  const ymd = m !== null;
  if (!ymd) {
    m = NUM_DATE_DMY.exec(w);
    if (!m) {
      return null;
    }
  }
  const a = parseInt(m[1], 10);
  const b = parseInt(m[2], 10);
  const c = parseInt(m[3], 10);
  let jy;
  let jm;
  let jd;
  if (ymd) {
    jy = a;
    jm = b;
    jd = c;
  } else {
    jd = a;
    jm = b;
    jy = c < 100 ? 1400 + c : c;
  }
  return safeJalali(jy, jm, jd);
}

function parseEndPhrase(t, used, today, taIndex) {
  const n = t.length;
  let p = taIndex + 1;
  while (p < n && !used[p] && (t[p] === 'روز' || t[p] === 'تاریخ')) {
    p++;
  }
  if (p >= n || used[p]) {
    return null;
  }
  const numeric = parseNumericDateToken(t[p]);
  if (numeric !== null) {
    return { date: numeric, end: p + 1 };
  }
  if (t[p] === 'پایان') {
    const monthIndex = p + 1;
    if (monthIndex >= n || used[monthIndex]) {
      return null;
    }
    const month = MONTHS.get(t[monthIndex]);
    if (month === undefined) {
      return null;
    }
    let after = monthIndex + 1;
    if (after < n && !used[after] && t[after] === 'ماه') {
      after++;
    }
    const yi = parseYearAfter(t, used, after);
    let jy = yi.explicit ? yi.year : fromDate(today)[0];
    let d = safeJalali(jy, month, monthLength(jy, month));
    if (!yi.explicit && d !== null && d.getTime() < today.getTime()) {
      jy++;
      d = safeJalali(jy, month, monthLength(jy, month));
    }
    if (d === null) {
      return null;
    }
    return { date: d, end: Math.max(after, yi.end) };
  }
  let monthIndex = -1;
  for (let k = p; k < n && k <= p + 4; k++) {
    if (used[k]) {
      break;
    }
    if (MONTHS.has(t[k])) {
      monthIndex = k;
      break;
    }
  }
  if (monthIndex < 0) {
    return null;
  }
  const month = MONTHS.get(t[monthIndex]);
  let afterMonth = monthIndex + 1;
  if (afterMonth < n && !used[afterMonth] && t[afterMonth] === 'ماه') {
    afterMonth++;
  }
  let day = -1;
  let dayEnd = -1;
  let dayBefore = false;
  for (let s = p; s < monthIndex; s++) {
    if (used[s]) {
      continue;
    }
    const nm = parseNumberAt(t, s);
    if (nm !== null && nm.end === monthIndex && nm.value >= 1 && nm.value <= 31) {
      day = nm.value;
      dayEnd = monthIndex;
      dayBefore = true;
      break;
    }
  }
  if (day < 0) {
    if (afterMonth < n && !used[afterMonth]) {
      const nm = parseNumberAt(t, afterMonth);
      if (nm !== null && nm.value >= 1 && nm.value <= 31) {
        day = nm.value;
        dayEnd = nm.end;
      }
    }
  }
  if (day < 0) {
    return null;
  }
  const end = dayBefore ? afterMonth : dayEnd;
  const yi = parseYearAfter(t, used, end);
  const jy = yi.explicit ? yi.year : fromDate(today)[0];
  let d = safeJalali(jy, month, day);
  if (d === null) {
    return null;
  }
  if (!yi.explicit && d.getTime() < today.getTime()) {
    const next = safeJalali(jy + 1, month, day);
    if (next !== null) {
      d = next;
    }
  }
  const finalEnd = Math.max(end, yi.end);
  return { date: d, end: Math.max(finalEnd, Math.max(afterMonth, dayEnd)) };
}

// ------------------------------------------------------------------ تاریخ

function weekdayOf(t, i, used) {
  const w = t[i];
  if (w === 'شنبه') {
    return 6;
  }
  if (w === 'یکشنبه') {
    return 0;
  }
  if (w === 'دوشنبه') {
    return 1;
  }
  if (w === 'سه' && i + 1 < t.length && !used[i + 1] && t[i + 1] === 'شنبه') {
    return 2;
  }
  if (w === 'سهشنبه') {
    return 2;
  }
  if (w === 'چهارشنبه') {
    return 3;
  }
  if (w === 'پنج' && i + 1 < t.length && !used[i + 1] && t[i + 1] === 'شنبه') {
    return 4;
  }
  if (w === 'پنجشنبه') {
    return 4;
  }
  if (w === 'جمعه') {
    return 5;
  }
  return null;
}

function weekdayEnd(t, i, used) {
  if (i + 1 < t.length && !used[i + 1] && (t[i] === 'سه' || t[i] === 'پنج')
    && t[i + 1] === 'شنبه') {
    return i + 2;
  }
  return i + 1;
}

function extractDate(t, used, today, tf, nowTime, yearlyRepeat) {
  const n = t.length;
  const todayJ = fromDate(today);
  const currentJy = todayJ[0];
  let found = null;
  let weekdayRule = false;
  let foundMonth = 0;
  let foundDay = 0;

  // ۱) تاریخ عددی: ۱۴۰۵/۰۹/۲۸ یا ۲۸/۰۹/۱۴۰۵
  for (let i = 0; i < n && found === null; i++) {
    if (used[i]) {
      continue;
    }
    const w = t[i];
    let m = NUM_DATE_YMD.exec(w);
    if (!m) {
      m = NUM_DATE_DMY.exec(w);
    }
    if (!m) {
      continue;
    }
    const a = parseInt(m[1], 10);
    const b = parseInt(m[2], 10);
    const c = parseInt(m[3], 10);
    let jy;
    let jm;
    let jd;
    if (/^\d{4}/.test(w)) {
      jy = a;
      jm = b;
      jd = c;
    } else {
      jd = a;
      jm = b;
      jy = c < 100 ? 1400 + c : c;
    }
    let effectiveDay = jd;
    if (yearlyRepeat && jy >= 1200 && jy <= 1600 && jm >= 1 && jm <= 12
      && jd >= 1 && jd <= 31) {
      effectiveDay = Math.min(jd, monthLength(jy, jm));
    }
    const d = safeJalali(jy, jm, effectiveDay);
    if (d !== null) {
      found = d;
      used[i] = true;
      if (yearlyRepeat) {
        foundMonth = jm;
        foundDay = jd;
      }
    }
  }

  // ۲) نام ماه: «بیست و هشتم مهر ماه» یا «مهر ۲۸»
  for (let i = 0; i < n && found === null; i++) {
    if (used[i]) {
      continue;
    }
    const month = MONTHS.get(t[i]);
    if (month === undefined) {
      continue;
    }

    // «ماه» بعد از نام ماه
    let afterMonth = i + 1;
    if (afterMonth < n && !used[afterMonth] && t[afterMonth] === 'ماه') {
      afterMonth++;
    }

    let day = -1;
    let dayStart = -1;
    let dayEnd = -1;
    let dayBefore = false;

    // روز قبل از نام ماه: «بیست و هشتم مهر»
    for (let s = Math.max(0, i - 6); s < i; s++) {
      if (used[s]) {
        continue;
      }
      const nm = parseNumberAt(t, s);
      if (nm !== null && nm.end === i && nm.value >= 1 && nm.value <= 31) {
        day = nm.value;
        dayStart = s;
        dayEnd = i;
        dayBefore = true;
        break;
      }
    }
    // روز بعد از نام ماه: «مهر ۲۸»
    if (day < 0) {
      const j = afterMonth;
      if (j < n && !used[j]) {
        const nm = parseNumberAt(t, j);
        if (nm !== null && nm.value >= 1 && nm.value <= 31) {
          day = nm.value;
          dayStart = j;
          dayEnd = nm.end;
        }
      }
    }
    if (day < 0) {
      continue;
    }

    let end = dayBefore ? afterMonth : dayEnd;
    let year = currentJy;
    let yearExplicit = false;

    // سال: «سال ۱۴۰۶» یا عدد چهاررقمی «۱۴۰۶» در ادامه‌ی عبارت
    for (let k = end; k < Math.min(n, end + 3); k++) {
      if (used[k]) {
        break;
      }
      const token = t[k];
      if (token === 'سال' && k + 1 < n && !used[k + 1] && isDigits(t[k + 1])) {
        const y = parseInt(t[k + 1], 10);
        if (y >= 1200 && y <= 1600) {
          year = y;
          yearExplicit = true;
          end = k + 2;
        }
        break;
      }
      if (isDigits(token) && token.length === 4) {
        const y = parseInt(token, 10);
        if (y >= 1200 && y <= 1600) {
          year = y;
          yearExplicit = true;
          end = k + 1;
        }
        break;
      }
      break;
    }

    const effectiveDay = yearlyRepeat
      ? Math.min(day, monthLength(year, month)) : day;
    let d = safeJalali(year, month, effectiveDay);
    if (d === null) {
      continue;
    }
    if (!yearExplicit && d.getTime() < today.getTime()) {
      const nextEffective = yearlyRepeat
        ? Math.min(day, monthLength(year + 1, month)) : day;
      const nextYear = safeJalali(year + 1, month, nextEffective);
      if (nextYear !== null) {
        d = nextYear;
      }
    }
    found = d;
    weekdayRule = false;
    if (yearlyRepeat) {
      foundMonth = month;
      foundDay = day;
    }

    let from = dayBefore ? dayStart : i;
    if (from > 0 && !used[from - 1] && t[from - 1] === 'روز') {
      from--;
    }
    const to = Math.max(end, Math.max(afterMonth, dayEnd));
    for (let k = from; k < to && k < n; k++) {
      used[k] = true;
    }
  }

  // ۳) روزهای نسبی و هفته
  if (found === null) {
    for (let i = 0; i < n && found === null; i++) {
      if (used[i]) {
        continue;
      }
      const w = t[i];
      let offset = null;
      let end = i + 1;
      let week = false;
      if (w === 'امروز' || w === 'امشب') {
        offset = 0;
      } else if (w === 'فردا') {
        offset = 1;
      } else if (w === 'پسفردا') {
        offset = 2;
      } else if (w === 'پس' && i + 1 < n && !used[i + 1] && t[i + 1] === 'فردا') {
        offset = 2;
        end = i + 2;
      } else if (w === 'دیروز') {
        offset = -1;
      } else if (w === 'پریروز') {
        offset = -2;
      } else if (w === 'هفته' && i + 1 < n && !used[i + 1]
        && (t[i + 1] === 'بعد' || t[i + 1] === 'آینده' || t[i + 1] === 'دیگه')) {
        offset = 7;
        end = i + 2;
        week = true;
      } else {
        const dow = weekdayOf(t, i, used);
        if (dow !== null) {
          // «پنجشنبه شب» را دست نمی‌زنیم؛ خود شب در بخش زمان مدیریت می‌شود
          const delta = (dow - today.getDay() + 7) % 7;
          found = addDays(today, delta);
          weekdayRule = true;
          end = weekdayEnd(t, i, used);
          for (let k = i; k < end; k++) {
            used[k] = true;
          }
        }
      }
      if (offset !== null) {
        found = addDays(today, offset);
        if (week) {
          weekdayRule = false;
        }
        for (let k = i; k < end; k++) {
          used[k] = true;
        }
      }
    }
  }

  if (found === null && tf !== null && tf.tonight) {
    found = today;
  }
  if (found === null) {
    return null;
  }
  return { date: found, weekdayRule, repeatMonth: foundMonth, repeatDay: foundDay };
}

// ------------------------------------------------------------------ عنوان

const COMMAND_PHRASES = [
  'برای من یادآوری کن', 'برام یادآوری کن', 'به من یادآوری کن',
  'برای من یادآوری', 'برام یادآوری', 'به من یادآوری',
  'یادآوری کن', 'یاد آوری کن', 'یادآوری', 'یاد آوری',
  'برای من یاداوری کن', 'برام یاداوری کن', 'به من یاداوری کن',
  'برای من یاداوری', 'برام یاداوری', 'به من یاداوری',
  'یاداوری کن', 'یاد اوری کن', 'یاداوری', 'یاد اوری',
  'یادم بنداز', 'یادم بندازو', 'یادم بیار', 'یادم بیارو',
  'یادم باشه', 'یادت باشه', 'یادم باشد', 'یادم نره',
  'فراموش نکن', 'فراموشم نشه', 'یادت نره',
  'ثبتش کن', 'ثبت کن', 'ذخیره کن', 'اضافه کن', 'اضافه اش کن',
  'یادداشت کن', 'یادداشت بردار', 'بنویس', 'قرار بذار', 'قرار بزار',
  'قرار بده', 'تنظیم کن', 'ست کن', 'به من', 'برای من', 'برام',
  'واسه من', 'مال من', 'لطفا', 'لطفن', 'می شه', 'میشه', 'می تونی',
  'میتونی', 'یه لطفی', 'اگر میشه', 'اگه میشه', 'اینکه', 'این که',
];

const EDGE_MARKERS = ['که', 'و', 'رو', 'را'];
const OBJECT_MARKERS = new Set(['رو', 'را']);

/** توکن‌های «رو/را» را از هر جای جمله حذف می‌کند. */
function dropObjectMarkers(title) {
  if (title === '') {
    return '';
  }
  return title.split(' ').filter((w) => !OBJECT_MARKERS.has(w)).join(' ');
}

/** حذف یک عبارت کامل (به صورت توکن‌های پشت سر هم). */
function removePhrase(title, phrase) {
  const tokens = title === '' ? [] : title.split(' ');
  const parts = phrase.split(' ');
  const out = [];
  for (let i = 0; i < tokens.length; i++) {
    let match = i + parts.length <= tokens.length;
    if (match) {
      for (let k = 0; k < parts.length; k++) {
        if (tokens[i + k] !== parts[k]) {
          match = false;
          break;
        }
      }
    }
    if (match) {
      i += parts.length - 1;
      continue;
    }
    out.push(tokens[i]);
  }
  return out.join(' ');
}

function removeEdgeMarkers(value) {
  let s = cleanSpaces(value);
  let changed = true;
  while (changed && s !== '') {
    changed = false;
    for (const marker of EDGE_MARKERS) {
      if (s === marker) {
        return '';
      }
      if (s.startsWith(marker + ' ')) {
        s = cleanSpaces(s.substring(marker.length + 1));
        changed = true;
      }
      if (s.endsWith(' ' + marker)) {
        s = cleanSpaces(s.substring(0, s.length - marker.length - 1));
        changed = true;
      }
    }
  }
  return s;
}

function buildTitle(tokens, used) {
  const kept = [];
  for (let i = 0; i < tokens.length; i++) {
    if (used[i]) {
      continue;
    }
    kept.push(tokens[i]);
  }
  let title = kept.join(' ');
  // حذف «رو/را» به عنوان نشانه‌ی مفعول در هر جای جمله
  title = dropObjectMarkers(title);
  for (const phrase of COMMAND_PHRASES) {
    title = removePhrase(title, phrase);
    title = cleanSpaces(title);
  }
  title = removeEdgeMarkers(title);
  // حذف «رو/را» ممکن است دوباره در لبه ظاهر شود
  title = dropObjectMarkers(title);
  title = cleanSpaces(title);
  title = removeEdgeMarkers(title);
  return title.trim();
}

// ------------------------------------------------------------------ ورودی اصلی

/**
 * تحلیل فرمان فارسی.
 * @param {string} raw متن ورودی
 * @param {Date} today تاریخ مبنا (نیمه‌شب محلی)
 * @param {Date|{hour:number, minute:number}} now ساعت مبنا
 */
export function parse(raw, today = new Date(), now = new Date()) {
  const result = {
    title: '',
    date: null,
    time: null,
    dateExplicit: false,
    dateInferred: false,
    timeExplicit: false,
    normalized: '',
    repeatType: REPEAT_NONE,
    repeatInterval: 0,
    repeatDays: 0,
    repeatDay: 0,
    repeatMonth: 0,
    repeatEndDate: null,
    repeatCount: 0,
    isComplete: false,
  };
  const normalized = normalizeForParse(raw);
  result.normalized = normalized;
  if (normalized === '') {
    return result;
  }
  const t = normalized.split(' ');
  const used = new Array(t.length).fill(false);
  const nowTime = toTime(now);
  const baseDay = startOfDay(today);

  const tf = extractTime(t, used);
  const rf = extractRecurrence(t, used);
  if (rf.type !== REPEAT_NONE) {
    extractRepeatLimits(t, used, baseDay, rf);
  }
  const df = extractDate(t, used, baseDay, tf, nowTime, rf.type === REPEAT_YEARLY);

  const time = tf === null ? null : tf.time;
  let date = df === null ? null : df.date;
  let dateExplicit = df !== null;
  let dateInferred = false;
  let weekdayRule = df !== null && df.weekdayRule;

  if (date === null && time !== null) {
    const candidate = new Date(baseDay.getFullYear(), baseDay.getMonth(), baseDay.getDate(),
      time.hour, time.minute, 0, 0);
    const reference = new Date(baseDay.getFullYear(), baseDay.getMonth(), baseDay.getDate(),
      nowTime.hour, nowTime.minute, 0, 0);
    date = candidate.getTime() > reference.getTime() ? baseDay : addDays(baseDay, 1);
    dateInferred = true;
  }
  if (date !== null && weekdayRule && time !== null) {
    if (!isAfterDateTime(date, time, baseDay, nowTime)) {
      date = addWeeks(date, 1);
    }
  }

  if (rf.type === REPEAT_WEEKLY && rf.weekdayMask !== 0) {
    date = firstWeeklyDate(baseDay, nowTime, time, rf.weekdayMask);
    dateExplicit = true;
    dateInferred = false;
    weekdayRule = false;
  } else if (rf.type === REPEAT_MONTHLY && rf.dayExplicit) {
    date = firstMonthlyDate(baseDay, nowTime, time, rf.day);
    dateExplicit = true;
    dateInferred = false;
    weekdayRule = false;
  }

  result.date = date;
  result.time = time;
  result.dateExplicit = dateExplicit;
  result.dateInferred = dateInferred;
  result.timeExplicit = time !== null;
  result.repeatType = rf.type;
  if (rf.type === REPEAT_DAILY) {
    result.repeatInterval = 1;
  } else if (rf.type === REPEAT_EVERY_N_DAYS) {
    result.repeatInterval = rf.interval;
  }
  if (rf.type === REPEAT_WEEKLY) {
    if (rf.weekdayMask !== 0) {
      result.repeatDays = rf.weekdayMask;
    } else if (date !== null) {
      result.repeatDays = 1 << weekdayBit(date.getDay());
    }
  } else if (rf.type === REPEAT_MONTHLY) {
    if (rf.day > 0) {
      result.repeatDay = rf.day;
    } else if (date !== null) {
      result.repeatDay = fromDate(date)[2];
    } else {
      // مانند نسخه‌ی جاوا از تاریخ امروز سیستم استفاده می‌شود.
      result.repeatDay = fromDate(new Date())[2];
    }
  } else if (rf.type === REPEAT_YEARLY) {
    if (df !== null && df.repeatMonth > 0 && df.repeatDay > 0) {
      result.repeatMonth = df.repeatMonth;
      result.repeatDay = df.repeatDay;
    } else {
      const j = date !== null ? fromDate(date) : fromDate(baseDay);
      result.repeatMonth = j[1];
      result.repeatDay = j[2];
    }
  }
  result.repeatEndDate = rf.endDate;
  result.repeatCount = rf.count;
  result.title = buildTitle(t, used);
  result.isComplete = date !== null && time !== null;
  return result;
}

export default parse;
