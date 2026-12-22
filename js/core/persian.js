/**
 * پورت جاوااسکریپتی PersianText.java
 * ابزارهای متن فارسی: یکسان‌سازی حروف، اعداد و فاصله‌ها.
 */

import { fa as faDigits, enDigits as enDigitsBase } from './jalali.js';

export { faDigits as fa };

/** ارقام فارسی/عربی را به لاتین تبدیل می‌کند. */
export function enDigits(value) {
  return enDigitsBase(value);
}

const PUNCTUATION = new Set([
  '،', ',', '؛', ';', '؟', '?', '!', '.', '…', '«', '»',
  '"', "'", '(', ')', '[', ']', '{', '}', 'ـ',
]);

function isLatinDigit(c) {
  return c >= '0' && c <= '9';
}

/**
 * متن را برای تحلیل یکسان می‌کند: اعداد فارسی به لاتین، حروف عربی به فارسی،
 * نیم‌فاصله و علائم به فاصله. دو نقطه برای ساعت حفظ می‌شود.
 */
export function normalizeForParse(input) {
  if (input === null || input === undefined) {
    return '';
  }
  const s = enDigits(input);
  let out = '';
  for (let i = 0; i < s.length; i++) {
    let c = s[i];
    // حروف عربی به فارسی
    if (c === 'ي' || c === 'ى') {
      c = 'ی';
    } else if (c === 'ك') {
      c = 'ک';
    } else if (c === 'ة' || c === 'ۀ') {
      c = 'ه';
    }
    // «آ/أ/إ/ؤ» حفظ می‌شوند تا املای عنوان یادآور درست بماند؛
    // تحلیل‌گر برای ماه‌ها و فرمان‌ها هر دو شکل را می‌شناسد.
    const code = c.charCodeAt(0);
    // اعراب، تنوین، تشدید، خط تیره‌ی کشیده و علامت‌های نگارشی
    if (c === '\u200c' || c === '\u200d' || c === '\u200e' || c === '\u200f'
      || c === '\u0640' || (code >= 0x064B && code <= 0x065F)
      || (code >= 0x06D6 && code <= 0x06ED)) {
      out += ' ';
      continue;
    }
    if (PUNCTUATION.has(c)) {
      out += ' ';
      continue;
    }
    if (c === ':' && i + 1 < s.length && !isLatinDigit(s[i + 1])) {
      out += ' ';
      continue;
    }
    out += c;
  }
  return cleanSpaces(out);
}

// کلاس فاصله‌ی جاوا (\s در Java فقط فاصله، تب و خط جدیدهای ASCII است)
const WS = '[ \\t\\n\\x0B\\f\\r]';

export function cleanSpaces(s) {
  if (s === null || s === undefined) {
    return '';
  }
  return String(s)
    .replace(/\u00A0/g, ' ')
    .replace(/[ \t\n\x0B\f\r]+/g, ' ')
    .replace(/^[ \t\n\x0B\f\r]+|[ \t\n\x0B\f\r]+$/g, '');
}

/** برای نمایش عنوان یادآور: فاصله‌های اضافه حذف و حروف یکسان‌سازی می‌شوند. */
export function displayTitle(title) {
  if (title === null || title === undefined) {
    return '';
  }
  // نیم‌فاصله در عنوان حفظ می‌شود (در جاوا هم همین‌طور است).
  let s = enDigits(title).replace(/ي/g, 'ی').replace(/ك/g, 'ک');
  s = cleanSpaces(s);
  if (s === '') {
    return '';
  }
  s = s.replace(new RegExp('^' + WS + '*[،,.;:!؟?\\-]+|^' + WS + '+'), '');
  s = s.replace(new RegExp(WS + '+$|[،,.;:\\-]+$'), '');
  return cleanSpaces(s);
}

/** کلید ماه شمسی از یک توکن («مهر»، «مهرماه»...). */
export function monthKey(token) {
  if (token === null || token === undefined) {
    return '';
  }
  const t = String(token).replace(/ماه/g, '').trim();
  if (t === '') {
    return '';
  }
  switch (t) {
    case 'فروردین':
    case 'فروردين':
    case 'فرورد':
      return 'فروردین';
    case 'اردیبهشت':
    case 'ارد':
      return 'اردیبهشت';
    case 'خرداد':
      return 'خرداد';
    case 'تیر':
      return 'تیر';
    case 'مرداد':
    case 'امرداد':
      return 'مرداد';
    case 'شهریور':
      return 'شهریور';
    case 'مهر':
      return 'مهر';
    case 'ابان':
      return 'آبان';
    case 'اذر':
    case 'آذر':
      return 'آذر';
    case 'دی':
      return 'دی';
    case 'بهمن':
      return 'بهمن';
    case 'اسفند':
      return 'اسفند';
    default:
      return '';
  }
}

/** عدد با یک رقم اعشار و ممیز لاتین، مثل «3.5» (معادل Locale.US در جاوا). */
export function formatLatin(value) {
  return Number(value).toFixed(1);
}
