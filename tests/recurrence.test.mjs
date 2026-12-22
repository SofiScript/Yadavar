import test from 'node:test';
import assert from 'node:assert/strict';

import {
  REPEAT_NONE,
  REPEAT_DAILY,
  REPEAT_WEEKLY,
  REPEAT_MONTHLY,
  REPEAT_EVERY_N_DAYS,
  REPEAT_YEARLY,
  WEEKDAY_BITS,
  isRepeating,
  nextAfter,
  occurrencesBetween,
  repeatSummary,
} from '../js/core/recurrence.js';
import { toGregorian, monthLength } from '../js/core/jalali.js';

process.env.TZ = 'Asia/Tehran';

function at(year, month, day, hour, minute) {
  return new Date(year, month - 1, day, hour, minute, 0, 0).getTime();
}

function jalaliAt(jy, jm, jd, hour, minute) {
  const g = toGregorian(jy, jm, jd);
  return new Date(g[0], g[1] - 1, g[2], hour, minute, 0, 0).getTime();
}

function jalaliEpochDay(jy, jm, jd) {
  const g = toGregorian(jy, jm, jd);
  return Math.floor(Date.UTC(g[0], g[1] - 1, g[2]) / 86400000);
}

function epochDay(year, month, day) {
  return Math.floor(Date.UTC(year, month - 1, day) / 86400000);
}

function series(type, interval, days, dayOfMonth, anchor) {
  return {
    id: 1,
    title: 'تست',
    dueAt: anchor,
    createdAt: anchor,
    repeatType: type,
    repeatInterval: interval,
    repeatDays: days,
    repeatDay: dayOfMonth,
    repeatMonth: 0,
    repeatEndDay: 0,
    repeatCount: 0,
    anchorAt: anchor,
    enabled: true,
    status: 0,
    updatedAt: anchor,
    category: '',
    sourceText: '',
  };
}

test('noneReturnsZero', () => {
  const r = series(REPEAT_NONE, 0, 0, 0, at(2026, 12, 19, 8, 0));
  assert.equal(nextAfter(r, at(2026, 12, 19, 9, 0)), 0);
  assert.equal(isRepeating(r), false);
});

test('dailyKeepsWallClock', () => {
  const r = series(REPEAT_DAILY, 1, 0, 0, at(2026, 12, 19, 8, 0));
  assert.equal(nextAfter(r, at(2026, 12, 19, 9, 0)), at(2026, 12, 20, 8, 0));
  assert.equal(nextAfter(r, at(2026, 12, 19, 7, 0)), at(2026, 12, 19, 8, 0));
});

test('everyThreeDaysAdvancesFromAnchor', () => {
  const r = series(REPEAT_EVERY_N_DAYS, 3, 0, 0, at(2026, 12, 19, 8, 0));
  assert.equal(nextAfter(r, at(2026, 12, 20, 9, 0)), at(2026, 12, 22, 8, 0));
});

test('weeklyMultipleDaysPicksNearestSelectedDay', () => {
  const days = (1 << WEEKDAY_BITS.SATURDAY) | (1 << WEEKDAY_BITS.MONDAY);
  const r = series(REPEAT_WEEKLY, 0, days, 0, at(2026, 12, 19, 10, 0));
  assert.equal(nextAfter(r, at(2026, 12, 19, 11, 0)), at(2026, 12, 21, 10, 0));
});

test('weeklyWithoutSelectedDaysReturnsZero', () => {
  const r = series(REPEAT_WEEKLY, 0, 0, 0, at(2026, 12, 19, 10, 0));
  assert.equal(nextAfter(r, at(2026, 12, 19, 11, 0)), 0);
});

test('monthlyRollsToNextJalaliMonth', () => {
  const r = series(REPEAT_MONTHLY, 0, 0, 28, jalaliAt(1405, 9, 28, 8, 0));
  assert.equal(
    nextAfter(r, jalaliAt(1405, 9, 28, 9, 0)),
    jalaliAt(1405, 10, 28, 8, 0),
  );
});

test('monthlyClampsToMonthLength', () => {
  const r = series(REPEAT_MONTHLY, 0, 0, 31, jalaliAt(1405, 6, 31, 8, 0));
  assert.equal(
    nextAfter(r, jalaliAt(1405, 7, 1, 0, 0)),
    jalaliAt(1405, 7, 30, 8, 0),
  );
});

test('dstKeepsLocalTime', () => {
  const prev = process.env.TZ;
  process.env.TZ = 'Europe/Berlin';
  try {
    const anchor = new Date(2026, 2, 28, 8, 0, 0, 0).getTime();
    const r = series(REPEAT_DAILY, 1, 0, 0, anchor);
    const after = new Date(2026, 2, 29, 0, 0, 0, 0).getTime();
    const expected = new Date(2026, 2, 29, 8, 0, 0, 0).getTime();
    assert.equal(nextAfter(r, after), expected);
  } finally {
    process.env.TZ = prev || 'Asia/Tehran';
  }
});

test('occurrencesBetweenRespectsMax', () => {
  const r = series(REPEAT_DAILY, 1, 0, 0, at(2026, 12, 19, 8, 0));
  const all = occurrencesBetween(r, at(2026, 12, 19, 9, 0), at(2026, 12, 22, 9, 0), 10);
  assert.equal(all.length, 3);
  assert.equal(all[0], at(2026, 12, 20, 8, 0));

  const limited = occurrencesBetween(r, at(2026, 12, 19, 9, 0), at(2026, 12, 22, 9, 0), 2);
  assert.equal(limited.length, 2);
});

test('yearlyRepeatsOnJalaliMonthAndDay', () => {
  const r = series(REPEAT_YEARLY, 0, 0, 0, jalaliAt(1405, 7, 28, 8, 0));
  r.repeatMonth = 7;
  r.repeatDay = 28;
  assert.equal(
    nextAfter(r, jalaliAt(1405, 7, 28, 9, 0)),
    jalaliAt(1406, 7, 28, 8, 0),
  );
  assert.equal(
    nextAfter(r, jalaliAt(1405, 7, 1, 0, 0)),
    jalaliAt(1405, 7, 28, 8, 0),
  );
});

test('yearlyClampsEsfand30InCommonYear', () => {
  assert.equal(monthLength(1403, 12), 30);
  assert.equal(monthLength(1404, 12), 29);
  const r = series(REPEAT_YEARLY, 0, 0, 30, jalaliAt(1403, 12, 30, 8, 0));
  r.repeatMonth = 12;
  r.repeatDay = 30;
  assert.equal(
    nextAfter(r, jalaliAt(1403, 12, 30, 9, 0)),
    jalaliAt(1404, 12, 29, 8, 0),
  );
  assert.equal(
    nextAfter(r, jalaliAt(1404, 12, 29, 9, 0)),
    jalaliAt(1405, 12, 29, 8, 0),
  );
});

test('yearlyRejectsInvalidMonth', () => {
  const r = series(REPEAT_YEARLY, 0, 0, 28, jalaliAt(1405, 7, 28, 8, 0));
  r.repeatMonth = 13;
  r.repeatDay = 28;
  assert.equal(nextAfter(r, jalaliAt(1405, 7, 28, 9, 0)), 0);
});

test('endDateIsInclusiveAndStopsAfter', () => {
  const r = series(REPEAT_DAILY, 1, 0, 0, at(2026, 12, 19, 8, 0));
  r.repeatEndDay = epochDay(2026, 12, 21);
  assert.equal(nextAfter(r, at(2026, 12, 19, 9, 0)), at(2026, 12, 20, 8, 0));
  assert.equal(nextAfter(r, at(2026, 12, 20, 9, 0)), at(2026, 12, 21, 8, 0));
  assert.equal(nextAfter(r, at(2026, 12, 21, 9, 0)), 0);
});

test('monthlyRespectsEndDate', () => {
  const r = series(REPEAT_MONTHLY, 0, 0, 28, jalaliAt(1405, 9, 28, 8, 0));
  r.repeatEndDay = jalaliEpochDay(1405, 10, 27);
  assert.equal(nextAfter(r, jalaliAt(1405, 9, 28, 9, 0)), 0);
});

test('occurrencesBetweenStopsAtEndDate', () => {
  const r = series(REPEAT_DAILY, 1, 0, 0, at(2026, 12, 19, 8, 0));
  r.repeatEndDay = epochDay(2026, 12, 21);
  const all = occurrencesBetween(r, at(2026, 12, 19, 9, 0), at(2026, 12, 26, 9, 0), 20);
  assert.equal(all.length, 2);
  assert.equal(all[0], at(2026, 12, 20, 8, 0));
  assert.equal(all[1], at(2026, 12, 21, 8, 0));
});

test('repeatSummaryIncludesYearlyAndEnd', () => {
  const r = series(REPEAT_YEARLY, 0, 0, 28, jalaliAt(1405, 7, 28, 8, 0));
  r.repeatMonth = 7;
  r.repeatDay = 28;
  assert.equal(repeatSummary(r), 'هر سال در ۲۸ مهر');

  r.repeatEndDay = jalaliEpochDay(1406, 7, 28);
  assert.equal(repeatSummary(r), 'هر سال در ۲۸ مهر • تا ۲۸ مهر ۱۴۰۶');

  r.repeatEndDay = 0;
  r.repeatCount = 5;
  assert.equal(repeatSummary(r), 'هر سال در ۲۸ مهر • ۵ بار');
});
