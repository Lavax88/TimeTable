const test = require('node:test');
const assert = require('node:assert/strict');
const ScheduleEngine = require('../js/schedule-engine');

test('ScheduleEngine - Time conversions', () => {
  assert.equal(ScheduleEngine.minutesOf('08:00'), 480);
  assert.equal(ScheduleEngine.minutesOf('13:30'), 810);
  assert.equal(ScheduleEngine.minutesOf('00:00'), 0);

  assert.equal(ScheduleEngine.fmt('08:00'), '8:00 AM');
  assert.equal(ScheduleEngine.fmt('12:00'), '12:00 PM');
  assert.equal(ScheduleEngine.fmt('13:30'), '1:30 PM');

  assert.equal(ScheduleEngine.minsToLabel(15), '15 min');
  assert.equal(ScheduleEngine.minsToLabel(60), '1h');
  assert.equal(ScheduleEngine.minsToLabel(75), '1h 15m');
});

test('ScheduleEngine - withBreaks inserts break cards when gap > 5 mins', () => {
  const periods = [
    ['08:00', '08:45', 'DS', ''],
    ['09:10', '09:55', 'TOC', '']
  ];
  const result = ScheduleEngine.withBreaks(periods);
  assert.equal(result.length, 3);
  assert.deepEqual(result[1], ['08:45', '09:10', 'BREAK', '25 min']);
});

test('ScheduleEngine - withBreaks ignores gaps <= 5 mins', () => {
  const periods = [
    ['09:55', '10:00', 'P1', ''],
    ['10:05', '10:50', 'P2', '']
  ];
  const result = ScheduleEngine.withBreaks(periods);
  assert.equal(result.length, 2);
});

test('ScheduleEngine - Saturday Working Day rotation (1st, 3rd, 5th working; 2nd, 4th off)', () => {
  assert.equal(ScheduleEngine.isSaturdayWorkingDay(new Date('2026-11-07')), true);
  assert.equal(ScheduleEngine.isSaturdayWorkingDay(new Date('2026-11-14')), false);
  assert.equal(ScheduleEngine.isSaturdayWorkingDay(new Date('2026-11-21')), true);
  assert.equal(ScheduleEngine.isSaturdayWorkingDay(new Date('2026-11-28')), false);
  assert.equal(ScheduleEngine.isSaturdayWorkingDay(new Date('2026-05-30')), true);
});

test('ScheduleEngine - getPeriodState tracks progress accurately', () => {
  const start = 480; // 08:00
  const end = 525;   // 08:45

  const before = ScheduleEngine.getPeriodState(start, end, 470, 0);
  assert.equal(before.status, 'upcoming');
  assert.equal(before.progressPercent, 0);

  const mid = ScheduleEngine.getPeriodState(start, end, 502, 30);
  assert.equal(mid.status, 'active');
  assert.equal(Math.round(mid.progressPercent), 50);

  const after = ScheduleEngine.getPeriodState(start, end, 530, 0);
  assert.equal(after.status, 'passed');
  assert.equal(after.progressPercent, 100);
});

test('ScheduleEngine - holidays disable class days and generate holiday banners', () => {
  const wed = new Date(2026, 10, 11, 10, 0, 0);
  assert.equal(ScheduleEngine.formatDateKey(wed), '2026-11-11');
  assert.equal(ScheduleEngine.isHolidayDate(wed, ['2026-11-11']), true);
  assert.equal(ScheduleEngine.isHolidayDate(wed, ['2026-11-12']), false);

  assert.equal(ScheduleEngine.isClassDay('Wednesday', wed, []), true);
  assert.equal(ScheduleEngine.isClassDay('Wednesday', wed, ['2026-11-11']), false);

  const firstSat = new Date(2026, 10, 7, 10, 0, 0);
  assert.equal(ScheduleEngine.isClassDay('Saturday', firstSat, []), true);
  assert.equal(ScheduleEngine.isClassDay('Saturday', firstSat, ['2026-11-07']), false);

  const todayBanner = ScheduleEngine.getHolidayBannerInfo('Wednesday', wed, ['2026-11-11', '2026-11-13']);
  assert.equal(todayBanner.isHoliday, true);
  assert.equal(todayBanner.dateStr, '2026-11-11');
  assert.equal(todayBanner.variant, 'holiday');
  assert.match(todayBanner.message, /Holiday today/i);

  const fridayBanner = ScheduleEngine.getHolidayBannerInfo('Friday', wed, ['2026-11-11', '2026-11-13']);
  assert.equal(fridayBanner.isHoliday, true);
  assert.equal(fridayBanner.dateStr, '2026-11-13');
  assert.match(fridayBanner.message, /Friday/i);

  assert.equal(ScheduleEngine.getHolidayBannerInfo('Thursday', wed, ['2026-11-11', '2026-11-13']), null);
});

test('ScheduleEngine - isEventExpired enforces 13:30 IST (+05:30)', () => {
  const ev = { title: 'Test', date: '2026-12-01', type: 'exam', time: '13:30' };
  const before = new Date('2026-12-01T13:29:59+05:30');
  const atExpiry = new Date('2026-12-01T13:30:00+05:30');
  assert.equal(ScheduleEngine.isEventExpired(ev, before), false);
  assert.equal(ScheduleEngine.isEventExpired(ev, atExpiry), true);
});

test('ScheduleEngine - isExamModeActive enforces 24h window using optional ev.time', () => {
  const events = [
    { title: 'Afternoon Exam', date: '2026-12-02', type: 'exam', time: '13:30' },
  ];

  // 25h before 13:30 IST on Dec 2 -> Dec 1 12:30 IST -> NOT active yet
  const tooEarly = new Date('2026-12-01T12:30:00+05:30');
  assert.equal(ScheduleEngine.isExamModeActive(events, {}, tooEarly).active, false);

  // 23h before 13:30 IST on Dec 2 -> Dec 1 14:30 IST -> ACTIVE
  const within24h = new Date('2026-12-01T14:30:00+05:30');
  const res = ScheduleEngine.isExamModeActive(events, {}, within24h);
  assert.equal(res.active, true);
  assert.equal(res.manual, false);
  assert.equal(res.isToday, false);
  assert.equal(res.examInfo.title, 'Afternoon Exam');

  // Default time 09:00 when ev.time omitted
  const defaultExam = [{ title: 'Morning Exam', date: '2026-12-02', type: 'exam' }];
  assert.equal(ScheduleEngine.isExamModeActive(defaultExam, {}, new Date('2026-12-01T08:59:00+05:30')).active, false);
  assert.equal(ScheduleEngine.isExamModeActive(defaultExam, {}, new Date('2026-12-01T09:00:00+05:30')).active, true);

  // Manual override works with zero exams
  assert.equal(ScheduleEngine.isExamModeActive([], { forceExamMode: true }, tooEarly).manual, true);
});

test('ScheduleEngine - getDayTimelineState ignores <= 5 min passing gaps and detects > 5 min breaks', () => {
  const schedule = {
    Monday: [
      ['08:00', '08:45', 'OOP', ''],
      ['09:10', '09:55', 'TOC', ''],
      ['10:00', '10:45', 'DS', ''],
    ],
  };

  // Real 25-min break (08:45 - 09:10) -> break
  const realBreakTime = new Date(2026, 11, 7, 8, 50, 0); // Monday Dec 7, 2026
  const realBreak = ScheduleEngine.getDayTimelineState({ schedule, referenceDate: realBreakTime });
  assert.equal(realBreak.kind, 'break');
  assert.equal(realBreak.totalMins, 25);

  // 5-min passing gap (09:55 - 10:00) -> NOT a break; upcoming DS
  const passingGapTime = new Date(2026, 11, 7, 9, 57, 0);
  const passingGap = ScheduleEngine.getDayTimelineState({ schedule, referenceDate: passingGapTime });
  assert.equal(passingGap.kind, 'upcoming');
  assert.equal(passingGap.nextPeriod[2], 'DS');
});

test('ScheduleEngine - getUrgentEvents filters non-exam events within 48h', () => {
  const ref = new Date('2026-12-01T10:00:00+05:30');
  const events = [
    { title: 'Exam', date: '2026-12-02', type: 'exam' },
    { title: 'Lab Due', date: '2026-12-02', type: 'deadline' },
    { title: 'Far Task', date: '2026-12-10', type: 'deadline' },
  ];
  const urgent = ScheduleEngine.getUrgentEvents(events, ref, 48);
  assert.equal(urgent.length, 1);
  assert.equal(urgent[0].title, 'Lab Due');
});
