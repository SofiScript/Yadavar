/**
 * پورت جاوااسکریپتی Jalali.java
 * تبدیل دقیق تاریخ میلادی و هجری شمسی (جلالی) بدون وابستگی به کتابخانه‌ی بیرونی.
 * همه‌ی محاسبات با Date محلی انجام می‌شود؛ تقسیم صحیح مثل جاوا به سمت صفر بریده می‌شود.
 */

const BREAKS = [
  -61, 9, 38, 199, 426, 686, 756, 818, 1111, 1181, 1210,
  1635, 2060, 2097, 2192, 2262, 2324, 2394, 2456, 3178,
];

export const MONTHS = [
  'فروردین', 'اردیبهشت', 'خرداد', 'تیر', 'مرداد', 'شهریور',
  'مهر', 'آبان', 'آذر', 'دی', 'بهمن', 'اسفند',
];

/** ترتیب شبکه‌ی تقویم: شنبه اول هفته است. */
export const WEEKDAYS = ['شنبه', 'یکشنبه', 'دوشنبه', 'سه‌شنبه', 'چهارشنبه', 'پنجشنبه', 'جمعه'];

// getDay(): 0=یکشنبه ... 6=شنبه
const WEEKDAY_BY_JS_DAY = [1, 2, 3, 4, 5, 6, 0].map((i) => WEEKDAYS[i]);

const PERSIAN_DIGITS = '۰۱۲۳۴۵۶۷۸۹';
const ARABIC_DIGITS = '٠١٢٣٤٥٦٧٨٩';

/** تقسیم صحیح جاوا (برش به سمت صفر). */
function div(a, b) {
  return Math.trunc(a / b);
}

/** باقیمانده‌ی جاوا (علامت مقسوم). */
function mod(a, b) {
  return a % b;
}

function jalCal(jy) {
  const bl = BREAKS.length;
  const gy = jy + 621;
  let leapJ = -14;
  let jp = BREAKS[0];
  let jump = 0;
  if (jy < jp || jy >= BREAKS[bl - 1]) {
    throw new RangeError('سال شمسی خارج از محدوده: ' + jy);
  }
  for (let i = 1; i < bl; i++) {
    const jm = BREAKS[i];
    jump = jm - jp;
    if (jy < jm) {
      break;
    }
    leapJ = leapJ + div(jump, 33) * 8 + div(mod(jump, 33), 4);
    jp = jm;
  }
  let n = jy - jp;
  leapJ = leapJ + div(n, 33) * 8 + div(mod(n, 33) + 3, 4);
  if (mod(jump, 33) === 4 && jump - n === 4) {
    leapJ++;
  }
  const leapG = div(gy, 4) - div((div(gy, 100) + 1) * 3, 4) - 150;
  const march = 20 + leapJ - leapG;
  if (jump - n < 6) {
    n = n - jump + div(jump + 4, 33) * 33;
  }
  let leap = mod(mod(n + 1, 33) - 1, 4);
  if (leap === -1) {
    leap = 4;
  }
  return [leap, gy, march];
}

/** شماره‌ی روز جولیَن از تاریخ میلادی. */
function g2d(gy, gm, gd) {
  let d = div((gy + div(gm - 8, 6) + 100100) * 1461, 4)
    + div(153 * mod(gm + 9, 12) + 2, 5)
    + gd - 34840408;
  d = d - div(div(gy + 100100 + div(gm - 8, 6), 100) * 3, 4) + 752;
  return d;
}

/** تاریخ میلادی از شماره‌ی روز جولیَن. */
function d2g(jdn) {
  let j = Math.trunc(4 * jdn + 139361631);
  j = j + div(div(Math.trunc(4 * jdn + 183187720), 146097) * 3, 4) * 4 - 3908;
  const i = div(mod(j, 1461), 4) * 5 + 308;
  const gd = div(mod(i, 153), 5) + 1;
  const gm = mod(div(i, 153), 12) + 1;
  const gy = div(j, 1461) - 100100 + div(8 - gm, 6);
  return [gy, gm, gd];
}

function j2d(jy, jm, jd) {
  const r = jalCal(jy);
  return g2d(r[1], 3, r[2]) + (jm - 1) * 31 - div(jm, 7) * (jm - 7) + jd - 1;
}

function d2j(jdn) {
  const g = d2g(jdn);
  const gy = g[0];
  let jy = gy - 621;
  const r = jalCal(jy);
  const jdn1f = g2d(gy, 3, r[2]);
  let k = jdn - jdn1f;
  if (k >= 0) {
    if (k <= 185) {
      const jm = 1 + div(k, 31);
      const jd = mod(k, 31) + 1;
      return [jy, jm, jd];
    }
    k -= 186;
  } else {
    jy -= 1;
    k += 179;
    if (r[0] === 1) {
      k += 1;
    }
  }
  const jm = 7 + div(k, 30);
  const jd = mod(k, 30) + 1;
  return [jy, jm, jd];
}

// ------------------------------------------------------------------ عمومی

/** از میلادی به شمسی: [سال، ماه، روز] */
export function toJalali(gy, gm, gd) {
  return d2j(g2d(gy, gm, gd));
}

/** نام دیگر toJalali برای خوانایی. */
export function fromGregorian(gy, gm, gd) {
  return toJalali(gy, gm, gd);
}

/** از Date محلی به [سال، ماه، روز] شمسی. */
export function fromDate(date) {
  return toJalali(date.getFullYear(), date.getMonth() + 1, date.getDate());
}

/** از شمسی به میلادی: [سال، ماه، روز] */
export function toGregorian(jy, jm, jd) {
  return d2g(j2d(jy, jm, jd));
}

/** Date در نیمه‌شب محلی همان روز شمسی. */
export function toDate(jy, jm, jd) {
  const g = toGregorian(jy, jm, jd);
  return new Date(g[0], g[1] - 1, g[2], 0, 0, 0, 0);
}

export function isLeapYear(jy) {
  return jalCal(jy)[0] === 0;
}

export function monthLength(jy, jm) {
  if (jm <= 6) {
    return 31;
  }
  if (jm <= 11) {
    return 30;
  }
  return isLeapYear(jy) ? 30 : 29;
}

export function monthName(jm) {
  if (jm < 1 || jm > 12) {
    return '';
  }
  return MONTHS[jm - 1];
}

/** نام روز هفته: ورودی Date (یا شماره‌ی getDay) */
export function weekdayName(input) {
  const day = typeof input === 'number' ? input : input.getDay();
  return WEEKDAY_BY_JS_DAY[((day % 7) + 7) % 7];
}

// ------------------------------------------------------------------ قالب‌ها

/** مثال: شنبه ۲۸ آذر ۱۴۰۵ */
export function formatFull(date) {
  const j = fromDate(date);
  return weekdayName(date) + ' ' + fa(j[2]) + ' ' + monthName(j[1]) + ' ' + fa(j[0]);
}

/** مثال: ۲۸ آذر ۱۴۰۵ */
export function formatNumeric(date) {
  const j = fromDate(date);
  return fa(j[2]) + ' ' + monthName(j[1]) + ' ' + fa(j[0]);
}

/** مثال: شنبه ۲۸ آذر */
export function formatDayMonth(date) {
  const j = fromDate(date);
  return weekdayName(date) + ' ' + fa(j[2]) + ' ' + monthName(j[1]);
}

/** مثال: ۲۸ آذر */
export function formatDayMonthNoWeekday(date) {
  const j = fromDate(date);
  return fa(j[2]) + ' ' + monthName(j[1]);
}

function pad2(n) {
  return n < 10 ? '0' + n : String(n);
}

/** مثال: ۱۱:۰۰ صبح — ورودی Date یا {hour, minute} */
export function formatTime(input) {
  let h;
  let m;
  if (input instanceof Date) {
    h = input.getHours();
    m = input.getMinutes();
  } else {
    h = input.hour;
    m = input.minute;
  }
  let period;
  if (h < 12) {
    period = 'صبح';
  } else if (h < 17) {
    period = 'بعدازظهر';
  } else if (h < 20) {
    period = 'عصر';
  } else {
    period = 'شب';
  }
  let h12 = h % 12;
  if (h12 === 0) {
    h12 = 12;
  }
  return fa(h12) + ':' + fa(pad2(m)) + ' ' + period;
}

function dayNumber(date) {
  return Math.round(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / 86400000);
}

/** فاصله‌ی روز نسبت به امروز را به متن دوستانه تبدیل می‌کند. */
export function relativeDay(date, today = new Date()) {
  const days = dayNumber(date) - dayNumber(today);
  if (days === 0) {
    return 'امروز';
  }
  if (days === 1) {
    return 'فردا';
  }
  if (days === 2) {
    return 'پس‌فردا';
  }
  if (days > 0) {
    return fa(days) + ' روز دیگر';
  }
  if (days === -1) {
    return 'دیروز';
  }
  return fa(-days) + ' روز پیش';
}

// ------------------------------------------------------------------ ارقام

/** ارقام لاتین را به فارسی تبدیل می‌کند (رشته یا عدد). */
export function fa(value) {
  if (value === null || value === undefined) {
    return '';
  }
  const s = String(value);
  let out = '';
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (c >= '0' && c <= '9') {
      out += PERSIAN_DIGITS[c.charCodeAt(0) - 48];
    } else {
      out += c;
    }
  }
  return out;
}

/** ارقام فارسی و عربی را به لاتین تبدیل می‌کند. */
export function enDigits(value) {
  if (value === null || value === undefined) {
    return '';
  }
  const s = String(value);
  let out = '';
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    let idx = PERSIAN_DIGITS.indexOf(c);
    if (idx < 0) {
      idx = ARABIC_DIGITS.indexOf(c);
    }
    out += idx >= 0 ? String(idx) : c;
  }
  return out;
}
