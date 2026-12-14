const test = require('node:test');
const assert = require('node:assert/strict');
const AE = require('../js/attendance-engine');
const SE = require('../js/schedule-engine');
const data = require('../data.json');

test('data.json removes MINOR from all days and subjects', () => {
  assert.equal(data.SUBJECTS.MINOR, undefined);
  for (const [day, periods] of Object.entries(data.SCHEDULE)) {
    const hasMinor = periods.some(p => p[2] === 'MINOR');
    assert.equal(hasMinor, false, `${day} should not contain MINOR`);
    const withBreaks = SE.withBreaks(periods);
    const hasTrailingBreak = withBreaks.some(p => p[2] === 'BREAK' && p[0] === '13:30');
    assert.equal(hasTrailingBreak, false, `${day} should not have 13:30 break without remedial`);
  }
});

test('AttendanceEngine - excludes ACT, DEPT, MINOR from tracked subjects', () => {
  const tracked = AE.getTrackedSubjects(data.SUBJECTS);
  assert.equal(tracked.ACT, undefined);
  assert.equal(tracked.DEPT, undefined);
  assert.equal(tracked.MINOR, undefined);
  assert.ok(tracked.DBMS);
  assert.ok(tracked.DBMSLAB);
  assert.ok(tracked.OSLAB);
});

test('AttendanceEngine - computes safe bunks and classes needed for 75% (boys) and 73% (girls)', () => {
  // Empty
  const empty = AE.computeGuidance(0, 0, 75);
  assert.equal(empty.status, 'empty');
  assert.equal(empty.percentage, null);

  // Boys 75% exact boundary
  const boysExact = AE.computeGuidance(15, 20, 75);
  assert.equal(boysExact.status, 'safe');
  assert.equal(boysExact.safeBunks, 0);

  // Boys 75% with safe bunks: 18/20 = 90% -> floor(1800/75 - 20) = 4
  const boysSafe = AE.computeGuidance(18, 20, 75);
  assert.equal(boysSafe.status, 'safe');
  assert.equal(boysSafe.safeBunks, 4);

  // Boys 75% shortage: 14/20 = 70% -> ceil((1500 - 1400) / 25) = 4
  const boysRisk = AE.computeGuidance(14, 20, 75);
  assert.equal(boysRisk.status, 'shortage');
  assert.equal(boysRisk.classesNeeded, 4);

  // Girls 73% eligible where boys 75% would be shortage: 73/100 = 73%
  const girlsExact = AE.computeGuidance(73, 100, 73);
  assert.equal(girlsExact.status, 'safe');
  assert.equal(girlsExact.safeBunks, 0);

  const boysSame = AE.computeGuidance(73, 100, 75);
  assert.equal(boysSame.status, 'shortage');
  assert.equal(boysSame.classesNeeded, 8);
});

test('AttendanceEngine - retroactive admin substitution moves attendance between subjects automatically', () => {
  // 2026-12-14 is a Monday (08:00 DBMS, 09:10 OS, 10:00 COA, 10:50-13:30 DBMSLAB x3)
  const dateStr = '2026-12-14';
  const records = {
    [`${dateStr}|08:00`]: 'P',
    [`${dateStr}|10:50`]: 'P', // DBMSLAB counts as 3 hours
  };

  // Before substitution: DBMS = 1/1, DBMSLAB = 3/3, OS = 0/0
  const before = AE.computeSubjectStats({
    subjects: data.SUBJECTS,
    schedule: data.SCHEDULE,
    records,
    adminSubs: [],
    thresholdPercent: 75,
  });
  const byKey = (res, k) => res.subjects.find(s => s.key === k);
  assert.equal(byKey(before, 'DBMS').attended, 1);
  assert.equal(byKey(before, 'DBMS').total, 1);
  assert.equal(byKey(before, 'DBMSLAB').attended, 3);
  assert.equal(byKey(before, 'OS').attended, 0);

  // Two days later admin retroactively updates 08:00 to OS
  const after = AE.computeSubjectStats({
    subjects: data.SUBJECTS,
    schedule: data.SCHEDULE,
    records,
    adminSubs: [{ date: dateStr, startTime: '08:00', actualSubject: 'OS', note: 'Swapped' }],
    thresholdPercent: 75,
  });
  assert.equal(byKey(after, 'DBMS').attended, 0);
  assert.equal(byKey(after, 'DBMS').total, 0);
  assert.equal(byKey(after, 'OS').attended, 1);
  assert.equal(byKey(after, 'OS').total, 1);
  assert.equal(byKey(after, 'DBMSLAB').attended, 3);

  // Local override beats admin substitution
  const withLocal = AE.computeSubjectStats({
    subjects: data.SUBJECTS,
    schedule: data.SCHEDULE,
    records,
    adminSubs: [{ date: dateStr, startTime: '08:00', actualSubject: 'OS' }],
    localSubs: { [`${dateStr}|08:00`]: { actualSubject: 'MAT' } },
    thresholdPercent: 75,
  });
  assert.equal(byKey(withLocal, 'OS').attended, 0);
  assert.equal(byKey(withLocal, 'MAT').attended, 1);
});

test('AttendanceEngine - Duty Leave, Cancelled, and Starting Offsets', () => {
  const dateStr = '2026-12-14'; // Monday
  const records = {
    [`${dateStr}|08:00`]: 'DL', // DBMS: attended + total + dutyLeaveHours
    [`${dateStr}|09:10`]: 'C',  // OS: excluded
    [`${dateStr}|10:00`]: 'A',  // COA: total only
  };
  const stats = AE.computeSubjectStats({
    subjects: data.SUBJECTS,
    schedule: data.SCHEDULE,
    records,
    offsets: { DBMS: { attended: 9, total: 10 } },
    thresholdPercent: 75,
  });
  const dbms = stats.subjects.find(s => s.key === 'DBMS');
  const os = stats.subjects.find(s => s.key === 'OS');
  const coa = stats.subjects.find(s => s.key === 'COA');

  assert.equal(dbms.attended, 10);
  assert.equal(dbms.total, 11);
  assert.equal(dbms.dutyLeaveHours, 1);
  assert.equal(os.total, 0);
  assert.equal(coa.attended, 0);
  assert.equal(coa.total, 1);
});

test('AttendanceEngine - Remedial adds 13:30 break in timetable and counts toward assigned subject', () => {
  const dateStr = '2026-12-14'; // Monday
  const remedials = [{ date: dateStr, startTime: '14:30', endTime: '15:30', subject: 'COA', weight: 1, note: 'Unit 2' }];

  const merged = AE.mergeRemedialsIntoSchedulePeriods(data.SCHEDULE.Monday, remedials);
  const withBreaks = SE.withBreaks(merged);
  const trailingBreak = withBreaks.find(p => p[2] === 'BREAK' && p[0] === '13:30' && p[1] === '14:30');
  assert.ok(trailingBreak, '13:30-14:30 break should reappear on days with a remedial');

  const records = { [`${dateStr}|14:30`]: 'P' };
  const stats = AE.computeSubjectStats({
    subjects: data.SUBJECTS,
    schedule: data.SCHEDULE,
    records,
    remedials,
    thresholdPercent: 75,
  });
  const coa = stats.subjects.find(s => s.key === 'COA');
  assert.equal(coa.attended, 1);
  assert.equal(coa.total, 1);
});

test('AttendanceEngine - validates backup import payload', () => {
  assert.equal(AE.validateImportPayload(null).valid, false);
  assert.equal(AE.validateImportPayload({ records: [] }).valid, false);

  const ok = AE.validateImportPayload({
    profile: 'girls',
    records: { '2026-12-14|08:00': 'P', 'bad-key': 'P', '2026-12-14|09:10': 'INVALID' },
    localSubs: { '2026-12-14|08:00': { actualSubject: 'OS', note: 'Swap' } },
    offsets: { DBMS: { attended: 5, total: 6 } },
  });
  assert.equal(ok.valid, true);
  assert.equal(ok.data.profile, 'girls');
  assert.equal(ok.summary.recordCount, 1);
  assert.equal(ok.summary.localSubCount, 1);
  assert.equal(ok.summary.offsetCount, 1);
});

test('AttendanceEngine - per-hour lab substitution splits 3-hour lab across 3 different subjects', () => {
  const dateStr = '2026-12-14'; // Monday: 10:50 DBMSLAB (weight 3)
  const records = { [`${dateStr}|10:50`]: 'P' };
  const adminSubs = [
    { date: dateStr, startTime: '10:50', hourSubjects: ['OS', 'COA', 'MAT'], note: '3 different faculties' },
  ];

  const stats = AE.computeSubjectStats({
    subjects: data.SUBJECTS,
    schedule: data.SCHEDULE,
    records,
    adminSubs,
    thresholdPercent: 75,
  });
  const byKey = k => stats.subjects.find(s => s.key === k);
  assert.equal(byKey('DBMSLAB').total, 0);
  assert.equal(byKey('OS').attended, 1);
  assert.equal(byKey('COA').attended, 1);
  assert.equal(byKey('MAT').attended, 1);
});

test('AttendanceEngine - holidays block periods and series exams grant 6hr attendance for exam subject', () => {
  const examDate = '2026-12-14'; // Monday
  const holidayDate = '2026-12-15'; // Tuesday
  const events = [
    {
      title: 'Series Exam 1',
      date: examDate,
      type: 'exam',
      subject: 'Database Management Systems', // full name as stored by admin.js
      time: '09:30',
    },
  ];
  const holidays = [holidayDate];

  // Holiday yields zero periods even with regular schedule
  const holidayPeriods = AE.getPeriodsForDate(holidayDate, data.SCHEDULE, data.SUBJECTS, holidays, [], {}, [], events);
  assert.equal(holidayPeriods.length, 0);

  // Series exam replaces regular schedule with 1 exam period weighing 6 hrs
  const examPeriods = AE.getPeriodsForDate(examDate, data.SCHEDULE, data.SUBJECTS, holidays, [], {}, [], events);
  assert.equal(examPeriods.length, 1);
  assert.equal(examPeriods[0].subject, undefined);
  assert.equal(examPeriods[0].effectiveSubject, 'DBMS');
  assert.equal(examPeriods[0].weight, 6);
  assert.equal(examPeriods[0].isExam, true);

  const stats = AE.computeSubjectStats({
    subjects: data.SUBJECTS,
    schedule: data.SCHEDULE,
    holidays,
    events,
    records: { [`${examDate}|09:30`]: 'P' },
    thresholdPercent: 75,
  });
  const dbms = stats.subjects.find(s => s.key === 'DBMS');
  assert.equal(dbms.attended, 6);
  assert.equal(dbms.total, 6);
});

test('AttendanceEngine - getPeriodsForDate splits 3-hour lab substitution into 3 individual hour rows with independent marks', () => {
  const dateStr = '2026-12-14'; // Monday: 10:50 DBMSLAB (weight 3)
  const adminSubs = [
    { date: dateStr, startTime: '10:50', hourSubjects: ['OS', 'COA', 'CANCELLED'], note: 'Split lab' },
  ];

  const periods = AE.getPeriodsForDate(dateStr, data.SCHEDULE, data.SUBJECTS, [], adminSubs, {}, [], []);
  const splitRows = periods.filter(p => p.baseSlotKey === `${dateStr}|10:50`);
  assert.equal(splitRows.length, 3);
  assert.deepEqual(splitRows.map(p => p.slotKey), [
    `${dateStr}|10:50#0`,
    `${dateStr}|10:50#1`,
    `${dateStr}|10:50#2`,
  ]);
  assert.deepEqual(splitRows.map(p => p.effectiveSubject), ['OS', 'COA', 'CANCELLED']);
  assert.deepEqual(splitRows.map(p => p.weight), [1, 1, 1]);
  assert.deepEqual(splitRows.map(p => p.isCancelled), [false, false, true]);

  const records = {
    [`${dateStr}|10:50#0`]: 'P',
    [`${dateStr}|10:50#1`]: 'A',
    [`${dateStr}|10:50#2`]: 'P',
  };
  const stats = AE.computeSubjectStats({
    subjects: data.SUBJECTS,
    schedule: data.SCHEDULE,
    records,
    adminSubs,
    thresholdPercent: 75,
  });
  const byKey = k => stats.subjects.find(s => s.key === k);
  assert.equal(byKey('OS').attended, 1);
  assert.equal(byKey('OS').total, 1);
  assert.equal(byKey('COA').attended, 0);
  assert.equal(byKey('COA').total, 1);

  const backup = AE.validateImportPayload({
    profile: 'boys',
    records,
    localSubs: {},
    offsets: {},
  });
  assert.equal(backup.valid, true);
  assert.equal(backup.data.records[`${dateStr}|10:50#0`], 'P');
});
