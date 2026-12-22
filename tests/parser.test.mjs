/**
 * پورت ParserTest.java با node:test
 * اجرا: node --test pwa/tests/parser.test.mjs
 */

import test from 'node:test';
import assert from 'node:assert/strict';

import {
  parse,
  REPEAT_NONE,
  REPEAT_DAILY,
  REPEAT_WEEKLY,
  REPEAT_MONTHLY,
  REPEAT_EVERY_N_DAYS,
  REPEAT_YEARLY,
} from '../js/core/parser.js';

import {
  fromDate,
  toDate,
  toGregorian,
  isLeapYear,
  formatFull,
  formatNumeric,
  formatTime,
} from '../js/core/jalali.js';

const TODAY = new Date(2026, 11, 19); // شنبه ۲۸ آذر ۱۴۰۵
const NOON = { hour: 12, minute: 0 };

function p(text, today = TODAY, now = NOON) {
  return parse(text, today, now);
}

function ymd(date) {
  return [date.getFullYear(), date.getMonth() + 1, date.getDate()];
}

function assertDate(actual, expected) {
  assert.notEqual(actual, null, 'تاریخ نباید تهی باشد');
  assert.deepEqual(ymd(actual), expected);
}

function assertTime(actual, hour, minute) {
  assert.notEqual(actual, null, 'ساعت نباید تهی باشد');
  assert.equal(actual.hour, hour);
  assert.equal(actual.minute, minute);
}

// هم‌ارز Recurrence.weekdayBit در جاوا با getDay() جاوااسکریپت
function weekdayBit(jsDay) {
  return (jsDay + 1) % 7;
}

const SATURDAY = 6;
const SUNDAY = 0;
const MONDAY = 1;

test('exampleCommandFromUser', () => {
  const r = p('بیست و هشتم مهر ماه صبح ساعت یازده یادم بنداز برم بانک');
  assert.equal(r.title, 'برم بانک');
  assertDate(r.date, [2027, 10, 20]); // ۲۸ مهر ۱۴۰۶
  assertTime(r.time, 11, 0);
  assert.equal(r.dateExplicit, true);
  assert.equal(r.timeExplicit, true);
  assert.equal(r.isComplete, true);
});

test('jalaliConversionKnownDates', () => {
  assert.deepEqual(fromDate(new Date(2024, 2, 20)), [1403, 1, 1]);
  assert.deepEqual(fromDate(new Date(2025, 2, 21)), [1404, 1, 1]);
  assert.deepEqual(fromDate(new Date(2026, 2, 21)), [1405, 1, 1]);
  assert.deepEqual(fromDate(new Date(2026, 11, 19)), [1405, 9, 28]);
  assert.deepEqual(ymd(toDate(1403, 12, 30)), [2025, 3, 20]);
  assert.equal(isLeapYear(1403), true);
  assert.equal(isLeapYear(1404), false);
  assert.deepEqual(toGregorian(1403, 12, 30), [2025, 3, 20]);
});

test('tomorrowMorning', () => {
  const r = p('فردا ساعت ۸ صبح یادم بنداز برم دندانپزشکی');
  assert.equal(r.title, 'برم دندانپزشکی');
  assertDate(r.date, [2026, 12, 20]);
  assertTime(r.time, 8, 0);
});

test('dayAfterTomorrowEveningHalfPast', () => {
  const r = p('پس فردا ساعت ۷ و نیم عصر برام یادآوری کن جلسه با تیم');
  assert.equal(r.title, 'جلسه با تیم');
  assertDate(r.date, [2026, 12, 21]);
  assertTime(r.time, 19, 30);
});

test('pastMonthDayWithoutYearRollsToNextYear', () => {
  const r = p('۱۵ آذر ساعت ۱۴:۳۰ یادم بنداز قبض برق رو پرداخت کنم');
  assert.equal(r.title, 'قبض برق پرداخت کنم');
  assertDate(r.date, [2027, 12, 6]); // ۱۵ آذر ۱۴۰۶
  assertTime(r.time, 14, 30);
});

test('explicitYearAndMonthName', () => {
  const r = p('۳۰ آبان ۱۴۰۶ ساعت ۱۶ یادآوری کن ارسال گزارش');
  assert.equal(r.title, 'ارسال گزارش');
  assertDate(r.date, [2027, 11, 21]); // ۳۰ آبان ۱۴۰۶
  assertTime(r.time, 16, 0);
});

test('currentMonthDayWithHalfPast', () => {
  const r = p('۲۹ آذر ۱۴۰۵ ساعت ۹ و نیم');
  assert.equal(r.title, '');
  assertDate(r.date, [2026, 12, 20]);
  assertTime(r.time, 9, 30);
});

test('weekdayName', () => {
  const r = p('پنجشنبه ساعت ۱۰ صبح جلسه هیئت مدیره');
  assert.equal(r.title, 'جلسه هیئت مدیره');
  assertDate(r.date, [2026, 12, 24]);
  assertTime(r.time, 10, 0);
});

test('weekdayTodayWithPastTimeMovesToNextWeek', () => {
  const r = p('شنبه ساعت ۹ صبح');
  assertDate(r.date, [2026, 12, 26]);
  assertTime(r.time, 9, 0);
  assert.equal(r.dateExplicit, true);
});

test('eveningWithoutDateUsesTodayWhenStillAhead', () => {
  const r = p('ساعت ۹ شب یادم بنداز زنگ بزنم به مامان');
  assert.equal(r.title, 'زنگ بزنم به مامان');
  assertDate(r.date, [2026, 12, 19]);
  assertTime(r.time, 21, 0);
  assert.equal(r.dateExplicit, false);
  assert.equal(r.dateInferred, true);
});

test('morningWithoutDateUsesTomorrowWhenPassed', () => {
  const r = p('ساعت ۱۱ صبح');
  assertDate(r.date, [2026, 12, 20]);
  assertTime(r.time, 11, 0);
  assert.equal(r.dateInferred, true);
});

test('tonightSetsEveningAndToday', () => {
  const r = p('امشب ساعت ۹');
  assertDate(r.date, [2026, 12, 19]);
  assertTime(r.time, 21, 0);
  assert.equal(r.dateExplicit, true);
});

test('nightAndNoonTwelve', () => {
  const night = p('ساعت ۱۲ شب');
  assertTime(night.time, 0, 0);
  assertDate(night.date, [2026, 12, 20]);

  const noon = p('ساعت ۱۲ ظهر');
  assertTime(noon.time, 12, 0);
  assertDate(noon.date, [2026, 12, 20]);

  const afternoon = p('ساعت ۱۲ بعد از ظهر');
  assertTime(afternoon.time, 12, 0);
});

test('minutesAndQuarterHandling', () => {
  assertTime(p('ساعت هشت و ده دقیقه شب').time, 20, 10);
  assertTime(p('ساعت هشت و بیست و پنج دقیقه صبح').time, 8, 25);
  assertTime(p('ساعت هشت و ربع شب').time, 20, 15);
  assertTime(p('ساعت ۸ و نیم').time, 8, 30);
});

test('standalonePeriodWords', () => {
  const noon = p('ظهر');
  assertTime(noon.time, 12, 0);
  assertDate(noon.date, [2026, 12, 20]);

  const tomorrowNight = p('فردا شب');
  assertDate(tomorrowNight.date, [2026, 12, 20]);
  assertTime(tomorrowNight.time, 20, 0);
  assert.equal(tomorrowNight.title, '');

  const fridayNight = p('پنجشنبه شب ساعت ۸');
  assertDate(fridayNight.date, [2026, 12, 24]);
  assertTime(fridayNight.time, 20, 0);
});

test('explicitHourBeforePeriodWithoutSaatWord', () => {
  const r = p('فردا ۸:۳۰ عصر');
  assertDate(r.date, [2026, 12, 20]);
  assertTime(r.time, 20, 30);
  assert.equal(r.title, '');
});

test('numericJalaliDates', () => {
  const ymdResult = p('۱۴۰۵/۰۹/۲۹ ساعت ۹ صبح');
  assertDate(ymdResult.date, [2026, 12, 20]);
  assertTime(ymdResult.time, 9, 0);

  const dmy = p('۲۹-۰۹-۱۴۰۵ ساعت ۹');
  assertDate(dmy.date, [2026, 12, 20]);
  assertTime(dmy.time, 9, 0);
});

test('commandWordsAtBeginningAreRemoved', () => {
  const r = p('یادم بنداز فردا ساعت ۸ صبح برم بانک');
  assert.equal(r.title, 'برم بانک');
  assertDate(r.date, [2026, 12, 20]);
  assertTime(r.time, 8, 0);
});

test('politeCommandRemoved', () => {
  const r = p('برای من یادآوری کن فردا ساعت ۵ عصر زنگ بزنم به مامان');
  assert.equal(r.title, 'زنگ بزنم به مامان');
  assertTime(r.time, 17, 0);
});

test('onlyTimeInMorningUsesTodayIfStillAhead', () => {
  const r = parse('ساعت ۸ صبح', TODAY, { hour: 7, minute: 0 });
  assertDate(r.date, [2026, 12, 19]);
  assertTime(r.time, 8, 0);
  assert.equal(r.dateInferred, true);
});

test('missingDateOrTimeIsReported', () => {
  const onlyDate = p('۲۸ مهر');
  assert.notEqual(onlyDate.date, null);
  assert.equal(onlyDate.time, null);
  assert.equal(onlyDate.isComplete, false);

  const onlyTime = p('ساعت ۸');
  assert.notEqual(onlyTime.time, null);
  assert.notEqual(onlyTime.date, null); // تاریخ امروز/فردا استنتاج می‌شود
  assert.equal(onlyTime.dateInferred, true);
});

test('explicitPastDateStaysInThePastForUiValidation', () => {
  const r = p('۲۵ اسفند ۱۴۰۴ ساعت ۱۰ صبح');
  assertDate(r.date, [2026, 3, 16]);
  assert.ok(r.date.getTime() < TODAY.getTime());
});

test('nextWeekPhrase', () => {
  const r = p('هفته بعد ساعت ۱۰ صبح');
  assertDate(r.date, [2026, 12, 26]);
  assertTime(r.time, 10, 0);
});

test('emptyInput', () => {
  const r = p('   ');
  assert.equal(r.title, '');
  assert.equal(r.date, null);
  assert.equal(r.time, null);
  assert.equal(r.isComplete, false);
});

test('parserRecognizesDailyRepeat', () => {
  const r = p('هر روز ساعت ۸ صبح قرص بخور');
  assert.equal(r.title, 'قرص بخور');
  assert.equal(r.repeatType, REPEAT_DAILY);
  assert.equal(r.repeatInterval, 1);
  assertTime(r.time, 8, 0);
});

test('parserRecognizesEveryThreeDays', () => {
  const r = p('هر ۳ روز ساعت ۹ صبح ورزش');
  assert.equal(r.title, 'ورزش');
  assert.equal(r.repeatType, REPEAT_EVERY_N_DAYS);
  assert.equal(r.repeatInterval, 3);
});

test('parserRecognizesWeeklyMultipleDays', () => {
  const r = p('شنبه‌ها و دوشنبه‌ها ساعت ۱۰ جلسه');
  assert.equal(r.title, 'جلسه');
  assert.equal(r.repeatType, REPEAT_WEEKLY);
  const expected = (1 << weekdayBit(SATURDAY)) | (1 << weekdayBit(MONDAY));
  assert.equal(r.repeatDays, expected);
  assertDate(r.date, [2026, 12, 21]);
  assertTime(r.time, 10, 0);
});

test('parserRecognizesWeeklySingularChain', () => {
  const r = p('شنبه و دوشنبه ساعت ۱۰ جلسه');
  assert.equal(r.title, 'جلسه');
  assert.equal(r.repeatType, REPEAT_WEEKLY);
  const expected = (1 << weekdayBit(SATURDAY)) | (1 << weekdayBit(MONDAY));
  assert.equal(r.repeatDays, expected);
  assertDate(r.date, [2026, 12, 21]);
});

test('parserRecognizesMonthlyOrdinalDay', () => {
  const r = p('پانزدهم هر ماه ساعت ۱۲ قبض');
  assert.equal(r.title, 'قبض');
  assert.equal(r.repeatType, REPEAT_MONTHLY);
  assert.equal(r.repeatDay, 15);
  assertDate(r.date, ymd(toDate(1405, 10, 15)));
});

test('parserRecognizesMonthlyDayWithRoozPrefix', () => {
  const r = p('روز پانزدهم هر ماه ساعت ۹ صبح پرداخت');
  assert.equal(r.title, 'پرداخت');
  assert.equal(r.repeatType, REPEAT_MONTHLY);
  assert.equal(r.repeatDay, 15);
});

test('parserRecognizesMonthlyDayAfterMonthWord', () => {
  const r = p('هر ماه پانزدهم ساعت ۹ صبح قبض');
  assert.equal(r.title, 'قبض');
  assert.equal(r.repeatType, REPEAT_MONTHLY);
  assert.equal(r.repeatDay, 15);
  assertTime(r.time, 9, 0);
});

test('parserRecognizesMonthlyDayWithRoozAfterMonthWord', () => {
  const r = p('هر ماه روز پانزدهم ساعت ۹ صبح قبض');
  assert.equal(r.title, 'قبض');
  assert.equal(r.repeatType, REPEAT_MONTHLY);
  assert.equal(r.repeatDay, 15);
});

test('parserRecognizesLastDayOfMonthPhrase', () => {
  const r = p('آخر هر ماه ساعت ۸ شب گزارش');
  assert.equal(r.title, 'گزارش');
  assert.equal(r.repeatType, REPEAT_MONTHLY);
  assert.equal(r.repeatDay, 31);
  assertTime(r.time, 20, 0);
});

test('parserRecognizesFirstDayOfMonthPhrase', () => {
  const r = p('اول هر ماه ساعت ۹ صبح شارژ');
  assert.equal(r.title, 'شارژ');
  assert.equal(r.repeatType, REPEAT_MONTHLY);
  assert.equal(r.repeatDay, 1);
  assertTime(r.time, 9, 0);
});

test('parserRecognizesEveryTwoWeeks', () => {
  const r = p('هر دو هفته ساعت ۱۰ صبح جلسه');
  assert.equal(r.title, 'جلسه');
  assert.equal(r.repeatType, REPEAT_EVERY_N_DAYS);
  assert.equal(r.repeatInterval, 14);
  assertTime(r.time, 10, 0);
});

test('parserRecognizesTwoWeeksOncePhrase', () => {
  const r = p('دو هفته یک بار ساعت ۱۰ صبح جلسه');
  assert.equal(r.title, 'جلسه');
  assert.equal(r.repeatType, REPEAT_EVERY_N_DAYS);
  assert.equal(r.repeatInterval, 14);
});

test('parserRecognizesEveryNightAsDailyNight', () => {
  const r = p('هر شب ساعت ۱۰ قرص');
  assert.equal(r.title, 'قرص');
  assert.equal(r.repeatType, REPEAT_DAILY);
  assertTime(r.time, 22, 0);
});

test('parserRecognizesEveryNightAlone', () => {
  const r = p('هر شب');
  assert.equal(r.title, '');
  assert.equal(r.repeatType, REPEAT_DAILY);
  assertTime(r.time, 20, 0);
});

test('parserRecognizesAllDaysAndMorning', () => {
  const r = p('همه روزها ساعت ۷ صبح ورزش');
  assert.equal(r.title, 'ورزش');
  assert.equal(r.repeatType, REPEAT_DAILY);
  assertTime(r.time, 7, 0);
  assert.notEqual(r.date, null);
});

test('parserRecognizesWeeklyWithRoozWord', () => {
  const r = p('هر هفته روز شنبه ساعت ۱۰ صبح جلسه');
  assert.equal(r.title, 'جلسه');
  assert.equal(r.repeatType, REPEAT_WEEKLY);
  assert.equal(r.repeatDays, 1 << weekdayBit(SATURDAY));
  assertDate(r.date, [2026, 12, 26]);
});

test('parserWeeklyWithoutDayUsesComputedDateWeekday', () => {
  const r = p('هر هفته ساعت ۸ صبح جلسه');
  assert.equal(r.title, 'جلسه');
  assert.equal(r.repeatType, REPEAT_WEEKLY);
  assertDate(r.date, [2026, 12, 20]);
  assert.equal(r.repeatDays, 1 << weekdayBit(SUNDAY));
});

test('parserWithoutRepeatPhraseStaysNone', () => {
  const r = p('فردا ساعت ۸ بانک');
  assert.equal(r.repeatType, REPEAT_NONE);
});

test('parserRecognizesYearlyPhrase', () => {
  const r = p('هر سال ۲۸ مهر ساعت ۹ صبح یادم بنداز سالگرد');
  assert.equal(r.title, 'سالگرد');
  assert.equal(r.repeatType, REPEAT_YEARLY);
  assertDate(r.date, [2027, 10, 20]);
  assertTime(r.time, 9, 0);
  assert.equal(r.repeatMonth, 7);
  assert.equal(r.repeatDay, 28);
});

test('parserYearlyEsfand30KeepsNominalDayAndClampsSeedDate', () => {
  const r = p('هر سال ۳۰ اسفند ساعت ۸ صبح یادم بنداز سالگرد');
  assert.equal(r.title, 'سالگرد');
  assert.equal(r.repeatType, REPEAT_YEARLY);
  assertTime(r.time, 8, 0);
  assert.deepEqual(fromDate(r.date), [1405, 12, 29]);
  assert.equal(r.repeatMonth, 12);
  assert.equal(r.repeatDay, 30);
});

test('parserRecognizesSaleYearlyWord', () => {
  const r = p('سالانه ساعت ۸ صبح چکاپ');
  assert.equal(r.title, 'چکاپ');
  assert.equal(r.repeatType, REPEAT_YEARLY);
  assertDate(r.date, [2026, 12, 20]);
  assert.equal(r.repeatMonth, 9);
  assert.equal(r.repeatDay, 29);
});

test('parserRecognizesRepeatCount', () => {
  const r = p('هر روز پنج بار ساعت ۸ صبح دارو');
  assert.equal(r.title, 'دارو');
  assert.equal(r.repeatType, REPEAT_DAILY);
  assert.equal(r.repeatCount, 5);
  assertTime(r.time, 8, 0);
});

test('parserRecognizesRepeatEndDate', () => {
  const r = p('هر روز تا ۲۸ مهر ساعت ۸ صبح دارو');
  assert.equal(r.title, 'دارو');
  assert.equal(r.repeatType, REPEAT_DAILY);
  assertDate(r.repeatEndDate, [2027, 10, 20]);
  assertDate(r.date, [2026, 12, 20]);
});

test('parserRecognizesEndDateWithExplicitYear', () => {
  const r = p('هر روز تا ۲۸ مهر ۱۴۰۶ ساعت ۸ دارو');
  assert.equal(r.title, 'دارو');
  assert.equal(r.repeatType, REPEAT_DAILY);
  assertDate(r.repeatEndDate, [2027, 10, 20]);
  assert.equal(r.title, 'دارو');
  assertDate(r.date, [2026, 12, 20]);
});

test('parserRecognizesEndOfMonth', () => {
  const r = p('هفتگی تا پایان مهر ساعت ۹ جلسه');
  assert.equal(r.title, 'جلسه');
  assert.equal(r.repeatType, REPEAT_WEEKLY);
  assertDate(r.repeatEndDate, [2027, 10, 22]); // ۳۰ مهر ۱۴۰۶
});

test('parserRecognizesCountAndEndTogether', () => {
  const r = p('هر هفته تا ۲۸ مهر پنج بار ساعت ۱۰ جلسه');
  assert.equal(r.title, 'جلسه');
  assert.equal(r.repeatType, REPEAT_WEEKLY);
  assertDate(r.repeatEndDate, [2027, 10, 20]);
  assert.equal(r.repeatCount, 5);
});

test('nonRepeatingCountPhraseStaysInTitle', () => {
  const r = p('فردا ساعت ۸ پنج بار ورزش');
  assert.equal(r.repeatType, REPEAT_NONE);
  assert.equal(r.repeatCount, 0);
  assert.ok(r.title.includes('پنج بار'));
});

test('persianDigitsHelpers', () => {
  assert.equal(formatTime({ hour: 11, minute: 0 }), '۱۱:۰۰ صبح');
  assert.equal(formatFull(TODAY), 'شنبه ۲۸ آذر ۱۴۰۵');
  assert.equal(formatNumeric(TODAY), '۲۸ آذر ۱۴۰۵');
});
