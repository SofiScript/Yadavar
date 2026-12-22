/**
 * تست‌های تقویم شمسی (برگرفته از CalendarTest.java و قواعد طول ماه/سال کبیسه)
 * اجرا: node --test pwa/tests/jalali.test.mjs
 */

import test from 'node:test';
import assert from 'node:assert/strict';

import {
  MONTHS,
  WEEKDAYS,
  fa,
  enDigits,
  toJalali,
  fromGregorian,
  fromDate,
  toGregorian,
  toDate,
  isLeapYear,
  monthLength,
  monthName,
  weekdayName,
  formatFull,
  formatNumeric,
  formatDayMonth,
  formatDayMonthNoWeekday,
  formatTime,
  relativeDay,
} from '../js/core/jalali.js';

test('monthLengthFollowsJalaliRule', () => {
  // شش ماه اول ۳۱ روز
  for (let m = 1; m <= 6; m++) {
    assert.equal(monthLength(1405, m), 31, 'ماه ' + m);
  }
  // ماه‌های ۷ تا ۱۱ سی روز
  for (let m = 7; m <= 11; m++) {
    assert.equal(monthLength(1405, m), 30, 'ماه ' + m);
  }
});

test('esfandHas30DaysOnlyInLeapYears', () => {
  assert.equal(isLeapYear(1403), true);
  assert.equal(monthLength(1403, 12), 30);
  assert.equal(isLeapYear(1404), false);
  assert.equal(monthLength(1404, 12), 29);
  assert.equal(isLeapYear(1405), false);
  assert.equal(monthLength(1405, 12), 29);
});

test('leapYearsInRecentCycle', () => {
  const leaps = [];
  for (let y = 1395; y <= 1415; y++) {
    if (isLeapYear(y)) {
      leaps.push(y);
    }
  }
  assert.deepEqual(leaps, [1395, 1399, 1403, 1408, 1412]);
});

test('calendarMonthFactsFromCalendarTest', () => {
  // CalendarMonth(1405, 9): طول ماه و شروع از شنبه
  assert.equal(monthLength(1405, 9), 30);
  assert.equal(monthLength(1406, 7), 30);
  assert.equal(monthLength(1407, 7), 30);

  const day1 = toDate(1405, 9, 1);
  const col = (day1.getDay() + 1) % 7;
  assert.equal(col, 1);
  assert.equal(day1.getDay(), 0); // یکشنبه
  const cell0 = new Date(day1.getFullYear(), day1.getMonth(), day1.getDate() - col);
  assert.equal(cell0.getDay(), 6); // شنبه
  const cell41 = new Date(cell0.getFullYear(), cell0.getMonth(), cell0.getDate() + 41);
  assert.equal(cell41.getDay(), 5); // جمعه
});

test('knownJalaliGregorianConversions', () => {
  assert.deepEqual(toJalali(2024, 3, 20), [1403, 1, 1]);
  assert.deepEqual(toJalali(2025, 3, 21), [1404, 1, 1]);
  assert.deepEqual(toJalali(2026, 3, 21), [1405, 1, 1]);
  assert.deepEqual(toJalali(2026, 12, 19), [1405, 9, 28]);
  assert.deepEqual(fromGregorian(2026, 12, 19), [1405, 9, 28]);
  assert.deepEqual(toGregorian(1403, 12, 30), [2025, 3, 20]);
  assert.deepEqual(toGregorian(1405, 10, 15), [2027, 1, 5]);
  assert.deepEqual(toGregorian(1406, 7, 28), [2027, 10, 20]);
  assert.deepEqual(toGregorian(1407, 7, 28), [2028, 10, 19]);
});

test('roundTripEveryDayOver150Years', () => {
  for (let t = Date.UTC(1950, 0, 1); t < Date.UTC(2100, 0, 1); t += 86400000) {
    const d = new Date(t);
    const g = [d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate()];
    const j = toJalali(g[0], g[1], g[2]);
    assert.deepEqual(toGregorian(j[0], j[1], j[2]), g, 'برای ' + g.join('/'));
    // روز اول هر ماه هم باید معتبر باشد
    assert.ok(j[1] >= 1 && j[1] <= 12);
    assert.ok(j[2] >= 1 && j[2] <= monthLength(j[0], j[1]));
  }
});

test('toDateIsLocalMidnight', () => {
  const d = toDate(1405, 9, 28);
  assert.equal(d.getHours(), 0);
  assert.equal(d.getMinutes(), 0);
  assert.equal(d.getSeconds(), 0);
  assert.equal(d.getMilliseconds(), 0);
  assert.deepEqual(fromDate(d), [1405, 9, 28]);
});

test('monthAndWeekdayNames', () => {
  assert.deepEqual(MONTHS, [
    'فروردین', 'اردیبهشت', 'خرداد', 'تیر', 'مرداد', 'شهریور',
    'مهر', 'آبان', 'آذر', 'دی', 'بهمن', 'اسفند',
  ]);
  assert.equal(monthName(9), 'آذر');
  assert.equal(monthName(0), '');
  assert.equal(monthName(13), '');

  assert.deepEqual(WEEKDAYS, [
    'شنبه', 'یکشنبه', 'دوشنبه', 'سه‌شنبه', 'چهارشنبه', 'پنجشنبه', 'جمعه',
  ]);
  // ۲۸ آذر ۱۴۰۵ شنبه است
  const expected = ['شنبه', 'یکشنبه', 'دوشنبه', 'سه‌شنبه', 'چهارشنبه', 'پنجشنبه', 'جمعه'];
  for (let i = 0; i < 7; i++) {
    const d = new Date(2026, 11, 19 + i);
    assert.equal(weekdayName(d), expected[i]);
  }
});

test('formattingHelpers', () => {
  const d = new Date(2026, 11, 19);
  assert.equal(formatFull(d), 'شنبه ۲۸ آذر ۱۴۰۵');
  assert.equal(formatNumeric(d), '۲۸ آذر ۱۴۰۵');
  assert.equal(formatDayMonth(d), 'شنبه ۲۸ آذر');
  assert.equal(formatDayMonthNoWeekday(d), '۲۸ آذر');
});

test('formatTimePeriods', () => {
  assert.equal(formatTime({ hour: 11, minute: 0 }), '۱۱:۰۰ صبح');
  assert.equal(formatTime({ hour: 0, minute: 5 }), '۱۲:۰۵ صبح');
  assert.equal(formatTime({ hour: 12, minute: 0 }), '۱۲:۰۰ بعدازظهر');
  assert.equal(formatTime({ hour: 16, minute: 30 }), '۴:۳۰ بعدازظهر');
  assert.equal(formatTime({ hour: 17, minute: 0 }), '۵:۰۰ عصر');
  assert.equal(formatTime({ hour: 19, minute: 59 }), '۷:۵۹ عصر');
  assert.equal(formatTime({ hour: 20, minute: 0 }), '۸:۰۰ شب');
  assert.equal(formatTime(new Date(2026, 11, 19, 23, 7)), '۱۱:۰۷ شب');
});

test('relativeDayWording', () => {
  const today = new Date(2026, 11, 19);
  assert.equal(relativeDay(new Date(2026, 11, 19), today), 'امروز');
  assert.equal(relativeDay(new Date(2026, 11, 20), today), 'فردا');
  assert.equal(relativeDay(new Date(2026, 11, 21), today), 'پس‌فردا');
  assert.equal(relativeDay(new Date(2026, 11, 24), today), '۵ روز دیگر');
  assert.equal(relativeDay(new Date(2026, 11, 18), today), 'دیروز');
  assert.equal(relativeDay(new Date(2026, 11, 14), today), '۵ روز پیش');
});

test('digitHelpers', () => {
  assert.equal(fa(1405), '۱۴۰۵');
  assert.equal(fa('28 آذر'), '۲۸ آذر');
  assert.equal(fa(null), '');
  assert.equal(enDigits('۱۴۰۵/۰۹/۲۸'), '1405/09/28');
  assert.equal(enDigits('٣٠'), '30');
  assert.equal(enDigits(null), '');
});
