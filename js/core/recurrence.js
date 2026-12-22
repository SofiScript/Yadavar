// Port of app/src/main/java/ir/yadam/reminder/Recurrence.java to dependency-free ES modules.
// Wall-clock local times follow the host/browser system time zone, like ZoneId.systemDefault().

import { fa, toJalali, toGregorian, monthLength, monthName, formatNumeric } from './jalali.js';

export const REPEAT_NONE = 0;
export const REPEAT_DAILY = 1;
export const REPEAT_WEEKLY = 2;
export const REPEAT_MONTHLY = 3;
export const REPEAT_EVERY_N_DAYS = 4;
export const REPEAT_YEARLY = 5;

// Matches Recurrence.weekdayBit(DayOfWeek): bit 0 = Saturday ... bit 6 = Friday.
export const WEEKDAY_BITS = Object.freeze({
  SATURDAY: 0,
  SUNDAY: 1,
  MONDAY: 2,
  TUESDAY: 3,
  WEDNESDAY: 4,
  THURSDAY: 5,
  FRIDAY: 6,
});

export const WEEKDAY_NAMES = Object.freeze([
  'شنبه',
  'یکشنبه',
  'دوشنبه',
  'سه‌شنبه',
  'چهارشنبه',
  'پنجشنبه',
  'جمعه',
]);

const DAY_MS = 86400000;

/** JS Date.getDay() uses Sunday=0..Saturday=6; return Java weekdayBit mapping (Saturday=0..Friday=6). */
export function weekdayBitFromJsDay(jsDay) {
  return (jsDay + 1) % 7;
}

/** Weekday bit of a JS Date in local time. */
export function weekdayBitForDate(date) {
  return weekdayBitFromJsDay(date.getDay());
}

function localDateFromYmd(y, m, d, h = 0, min = 0, s = 0, ms = 0) {
  const dt = new Date(y, m - 1, d, h, min, s, ms);
  if (y >= 0 && y < 100) {
    dt.setFullYear(y);
  }
  return dt;
}

function ymdFromDate(date) {
  return { y: date.getFullYear(), m: date.getMonth() + 1, d: date.getDate() };
}

function timeParts(date) {
  return {
    h: date.getHours(),
    min: date.getMinutes(),
    s: date.getSeconds(),
    ms: date.getMilliseconds(),
  };
}

function epochDayFromYmd(y, m, d) {
  const dt = new Date(0);
  dt.setUTCHours(0, 0, 0, 0);
  dt.setUTCFullYear(y, m - 1, d);
  return Math.round(dt.getTime() / DAY_MS);
}

function ymdFromEpochDay(epochDay) {
  const dt = new Date(epochDay * DAY_MS);
  return { y: dt.getUTCFullYear(), m: dt.getUTCMonth() + 1, d: dt.getUTCDate() };
}

function addDays(ymd, days) {
  return ymdFromEpochDay(epochDayFromYmd(ymd.y, ymd.m, ymd.d) + days);
}

function localDateFromYmdAndTime(ymd, time) {
  return localDateFromYmd(ymd.y, ymd.m, ymd.d, time.h, time.min, time.s, time.ms);
}

function weekdayBitFromYmd(ymd) {
  const dt = new Date(epochDayFromYmd(ymd.y, ymd.m, ymd.d) * DAY_MS);
  return weekdayBitFromJsDay(dt.getUTCDay());
}

/** پایان بازه شمولى است؛ نوبتِ همان روز پایان مجاز است. */
function isAfterEnd(r, ymd) {
  const endDay = r.repeatEndDay;
  return endDay > 0 && epochDayFromYmd(ymd.y, ymd.m, ymd.d) > endDay;
}

export function isRepeating(r) {
  return r != null && (r.repeatType ?? REPEAT_NONE) !== REPEAT_NONE;
}

export function nextAfter(r, afterMillis) {
  if (r == null || (r.repeatType ?? REPEAT_NONE) === REPEAT_NONE) {
    return 0;
  }
  const anchor = r.anchorAt > 0 ? r.anchorAt : r.dueAt;
  if (!(anchor > 0)) {
    return 0;
  }
  if (!Number.isFinite(afterMillis)) {
    return 0;
  }
  const anchorDate = new Date(anchor);
  const afterDate = new Date(afterMillis);
  switch (r.repeatType) {
    case REPEAT_DAILY:
      return nextEveryDays(anchorDate, afterMillis, 1, r);
    case REPEAT_EVERY_N_DAYS:
      return nextEveryDays(anchorDate, afterMillis, Math.max(1, r.repeatInterval || 0), r);
    case REPEAT_WEEKLY:
      return nextWeekly(anchorDate, afterMillis, r.repeatDays || 0, r);
    case REPEAT_MONTHLY:
      return nextMonthly(anchorDate, afterMillis, r.repeatDay || 0, r);
    case REPEAT_YEARLY:
      return nextYearly(anchorDate, afterMillis, r);
    default:
      return 0;
  }
}

function nextEveryDays(anchorDate, afterMillis, interval, r) {
  const anchorYmd = ymdFromDate(anchorDate);
  const time = timeParts(anchorDate);
  const afterYmd = ymdFromDate(new Date(afterMillis));
  const anchorDay = epochDayFromYmd(anchorYmd.y, anchorYmd.m, anchorYmd.d);
  const afterDay = epochDayFromYmd(afterYmd.y, afterYmd.m, afterYmd.d);
  const diff = afterDay - anchorDay;
  const step = diff >= 0 ? Math.floor(diff / interval) : 0;
  let candidate = addDays(anchorYmd, step * interval);
  let z = localDateFromYmdAndTime(candidate, time);
  if (!(z.getTime() > afterMillis)) {
    candidate = addDays(anchorYmd, (step + 1) * interval);
    if (isAfterEnd(r, candidate)) {
      return 0;
    }
    z = localDateFromYmdAndTime(candidate, time);
  }
  if (isAfterEnd(r, candidate)) {
    return 0;
  }
  return z.getTime();
}

function nextWeekly(anchorDate, afterMillis, mask, r) {
  const days = mask & 0x7f;
  if (days === 0) {
    return 0;
  }
  const time = timeParts(anchorDate);
  const anchorYmd = ymdFromDate(anchorDate);
  const afterYmd = ymdFromDate(new Date(afterMillis));
  const anchorDay = epochDayFromYmd(anchorYmd.y, anchorYmd.m, anchorYmd.d);
  const afterDay = epochDayFromYmd(afterYmd.y, afterYmd.m, afterYmd.d);
  const start = afterDay < anchorDay ? anchorYmd : afterYmd;
  for (let i = 0; i <= 14; i++) {
    const d = addDays(start, i);
    if (isAfterEnd(r, d)) {
      return 0;
    }
    if ((days & (1 << weekdayBitFromYmd(d))) === 0) {
      continue;
    }
    const z = localDateFromYmdAndTime(d, time);
    if (z.getTime() > afterMillis) {
      return z.getTime();
    }
  }
  return 0;
}

function nextMonthly(anchorDate, afterMillis, repeatDay, r) {
  const anchorYmd = ymdFromDate(anchorDate);
  const time = timeParts(anchorDate);
  const anchorJ = toJalali(anchorYmd.y, anchorYmd.m, anchorYmd.d);
  const targetDay = repeatDay > 0 ? repeatDay : anchorJ[2];
  const afterYmd = ymdFromDate(new Date(afterMillis));
  const afterJ = toJalali(afterYmd.y, afterYmd.m, afterYmd.d);
  const anchorDay = epochDayFromYmd(anchorYmd.y, anchorYmd.m, anchorYmd.d);
  let jy = afterJ[0];
  let jm = afterJ[1];
  for (let i = 0; i < 24; i++) {
    const day = Math.min(targetDay, monthLength(jy, jm));
    const g = toGregorian(jy, jm, day);
    const candidate = { y: g[0], m: g[1], d: g[2] };
    if (isAfterEnd(r, candidate)) {
      return 0;
    }
    const candidateDay = epochDayFromYmd(candidate.y, candidate.m, candidate.d);
    if (candidateDay >= anchorDay) {
      const z = localDateFromYmdAndTime(candidate, time);
      if (z.getTime() > afterMillis) {
        return z.getTime();
      }
    }
    jm++;
    if (jm > 12) {
      jm = 1;
      jy++;
    }
  }
  return 0;
}

function nextYearly(anchorDate, afterMillis, r) {
  const anchorYmd = ymdFromDate(anchorDate);
  const time = timeParts(anchorDate);
  const anchorJ = toJalali(anchorYmd.y, anchorYmd.m, anchorYmd.d);
  const targetMonth = (r.repeatMonth || 0) > 0 ? r.repeatMonth : anchorJ[1];
  if (targetMonth < 1 || targetMonth > 12) {
    return 0;
  }
  const targetDay = (r.repeatDay || 0) > 0 ? r.repeatDay : anchorJ[2];
  if (targetDay < 1 || targetDay > 31) {
    return 0;
  }
  const afterYmd = ymdFromDate(new Date(afterMillis));
  const afterJ = toJalali(afterYmd.y, afterYmd.m, afterYmd.d);
  const anchorDay = epochDayFromYmd(anchorYmd.y, anchorYmd.m, anchorYmd.d);
  const startYear = Math.max(anchorJ[0], afterJ[0]);
  for (let i = 0; i < 3; i++) {
    const jy = startYear + i;
    const day = Math.min(targetDay, monthLength(jy, targetMonth));
    const g = toGregorian(jy, targetMonth, day);
    const candidate = { y: g[0], m: g[1], d: g[2] };
    if (isAfterEnd(r, candidate)) {
      return 0;
    }
    const candidateDay = epochDayFromYmd(candidate.y, candidate.m, candidate.d);
    if (candidateDay < anchorDay) {
      continue;
    }
    const z = localDateFromYmdAndTime(candidate, time);
    if (z.getTime() > afterMillis) {
      return z.getTime();
    }
  }
  return 0;
}

export function occurrencesBetween(r, fromMillis, toMillis, max) {
  const result = [];
  if (r == null || (r.repeatType ?? REPEAT_NONE) === REPEAT_NONE || max <= 0 || toMillis < fromMillis) {
    return result;
  }
  let cursor = fromMillis;
  for (let i = 0; i < max; i++) {
    const next = nextAfter(r, cursor);
    if (next <= 0 || next > toMillis) {
      break;
    }
    result.push(next);
    if (next <= cursor) {
      break;
    }
    cursor = next;
  }
  return result;
}

export function repeatSummary(r) {
  if (r == null || (r.repeatType ?? REPEAT_NONE) === REPEAT_NONE) {
    return 'هرگز';
  }
  let summary;
  switch (r.repeatType) {
    case REPEAT_DAILY:
      summary = 'هر روز';
      break;
    case REPEAT_EVERY_N_DAYS: {
      const interval = r.repeatInterval || 0;
      if (interval <= 1) {
        summary = 'هر روز';
      } else if (interval % 7 === 0) {
        const weeks = interval / 7;
        summary = weeks === 1 ? 'هر هفته' : 'هر ' + fa(weeks) + ' هفته';
      } else {
        summary = 'هر ' + fa(interval) + ' روز';
      }
      break;
    }
    case REPEAT_WEEKLY:
      summary = weeklySummary(r.repeatDays || 0);
      break;
    case REPEAT_MONTHLY:
      summary = 'روز ' + fa(r.repeatDay || 0) + ' هر ماه';
      break;
    case REPEAT_YEARLY:
      summary = yearlySummary(r);
      break;
    default:
      summary = 'هرگز';
      break;
  }
  if (r.repeatEndDay > 0) {
    try {
      const ymd = ymdFromEpochDay(r.repeatEndDay);
      summary += ' • تا ' + formatNumeric(localDateFromYmd(ymd.y, ymd.m, ymd.d));
    } catch (_err) {
      // تاریخ خارج از محدوده در متن خلاصه نمایش داده نمی‌شود.
    }
  }
  if (r.repeatCount > 0) {
    summary += ' • ' + fa(r.repeatCount) + ' بار';
  }
  return summary;
}

function yearlySummary(r) {
  const month = r.repeatMonth || 0;
  if (month < 1 || month > 12) {
    return 'هر سال';
  }
  let day = r.repeatDay || 0;
  if (day < 1) {
    return 'هر سال در ' + monthName(month);
  }
  let max = 31;
  if (month >= 7 && month <= 11) {
    max = 30;
  } else if (month === 12) {
    max = 30;
  }
  if (day > max) {
    day = max;
  }
  return 'هر سال در ' + fa(day) + ' ' + monthName(month);
}

function weeklySummary(mask) {
  const days = mask & 0x7f;
  if (days === 0) {
    return 'هر هفته';
  }
  if (days === 0x7f) {
    return 'هر روز';
  }
  let sb = 'هر هفته';
  let first = true;
  for (let i = 0; i < 7; i++) {
    if ((days & (1 << i)) === 0) {
      continue;
    }
    sb += first ? '، ' : ' و ';
    sb += WEEKDAY_NAMES[i];
    first = false;
  }
  return sb;
}
