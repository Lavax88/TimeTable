const test = require('node:test');
const assert = require('node:assert/strict');
const { EventsRepository, InMemoryAdapter, RepositoryError, isExpired } = require('../api/lib/events-repository');

test('EventsRepository - Expiration logic (IST 13:30)', () => {
  const ev = { title: 'CS Test', date: '2026-11-11' };

  const beforeExpiry = new Date('2026-11-11T13:00:00+05:30');
  assert.equal(isExpired(ev, beforeExpiry), false);

  const afterExpiry = new Date('2026-11-11T13:30:00+05:30');
  assert.equal(isExpired(ev, afterExpiry), true);
});

test('EventsRepository - CRUD mutations and optional time with InMemoryAdapter', async () => {
  const adapter = new InMemoryAdapter({
    EVENTS: [
      { title: 'Assignment 1', date: '2026-11-20', type: 'deadline', subject: 'Theory of Computation' }
    ],
    HOLIDAYS: [],
    SETTINGS: {}
  });
  const repo = new EventsRepository(adapter);
  const now = new Date('2026-11-15T12:00:00+05:30');

  // Add exam with custom time
  await repo.applyMutation('add', {
    events: [{ title: 'Series 1 Exam', date: '2026-11-25', time: '13:30', type: 'exam', subject: 'Data Structures' }]
  }, now);
  let data = await repo.getData({ pruneExpired: false, referenceTime: now });
  assert.equal(data.EVENTS.length, 2);
  assert.equal(data.EVENTS[1].time, '13:30');

  // Edit event
  await repo.applyMutation('edit', {
    targetTitle: 'Assignment 1',
    targetDate: '2026-11-20',
    updatedEvent: { title: 'Assignment 1 (Extended)', date: '2026-11-22', type: 'deadline' }
  }, now);
  data = await repo.getData({ pruneExpired: false, referenceTime: now });
  assert.equal(data.EVENTS.find(e => e.title === 'Assignment 1 (Extended)').date, '2026-11-22');

  // Add (with deduplication) & remove holiday
  await repo.applyMutation('add_holiday', { holidayDate: '2026-11-28' }, now);
  await repo.applyMutation('add_holiday', { holidayDate: '2026-11-28' }, now);
  data = await repo.getData({ pruneExpired: false, referenceTime: now });
  assert.deepEqual(data.HOLIDAYS, ['2026-11-28']);

  await repo.applyMutation('remove_holiday', { holidayDate: '2026-11-28' }, now);
  data = await repo.getData({ pruneExpired: false, referenceTime: now });
  assert.deepEqual(data.HOLIDAYS, []);

  // Delete event returns updated state snapshot immediately
  const delResult = await repo.applyMutation('delete', {
    targetTitle: 'Assignment 1 (Extended)',
    targetDate: '2026-11-22'
  }, now);
  assert.equal(delResult.success, true);
  assert.equal(delResult.data.EVENTS.length, 1);
});

test('EventsRepository - delete_multiple, delete_series, clear_all, update_settings', async () => {
  const adapter = new InMemoryAdapter({
    EVENTS: [
      { title: 'Series 1', date: '2026-12-05', type: 'exam', subject: 'TOC' },
      { title: 'Series 1', date: '2026-12-06', type: 'exam', subject: 'DS' },
      { title: 'Lab', date: '2026-12-07', type: 'deadline', subject: 'OOP' },
      { title: 'Notice', date: '2026-12-08', type: 'general' },
    ],
    HOLIDAYS: [],
    SETTINGS: {}
  });
  const repo = new EventsRepository(adapter);
  const now = new Date('2026-12-01T10:00:00+05:30');

  await repo.applyMutation('delete_series', { targetTitle: 'Series 1' }, now);
  let data = await repo.getData({ pruneExpired: false, referenceTime: now });
  assert.equal(data.EVENTS.length, 2);

  await repo.applyMutation('delete_multiple', {
    targets: [{ title: 'Lab', date: '2026-12-07', subject: 'OOP' }]
  }, now);
  data = await repo.getData({ pruneExpired: false, referenceTime: now });
  assert.equal(data.EVENTS.length, 1);

  await repo.applyMutation('update_settings', {
    settings: { forceExamMode: true, unknownKey: 'ignored' }
  }, now);
  data = await repo.getData({ pruneExpired: false, referenceTime: now });
  assert.deepEqual(data.SETTINGS, { forceExamMode: true });

  await repo.applyMutation('clear_all', {}, now);
  data = await repo.getData({ pruneExpired: false, referenceTime: now });
  assert.equal(data.EVENTS.length, 0);
});

test('EventsRepository - Validation and typed error status codes', async () => {
  const repo = new EventsRepository(new InMemoryAdapter());
  const now = new Date('2026-12-01T10:00:00+05:30');

  await assert.rejects(
    () => repo.applyMutation('add', { events: [] }, now),
    err => err instanceof RepositoryError && err.statusCode === 400
  );

  await assert.rejects(
    () => repo.applyMutation('add', { events: [{ title: 'Bad', date: '2026-12-05', time: '25:99' }] }, now),
    err => err instanceof RepositoryError && err.statusCode === 400
  );

  await assert.rejects(
    () => repo.applyMutation('edit', {
      targetTitle: 'Missing',
      targetDate: '2026-12-05',
      updatedEvent: { title: 'X', date: '2026-12-05' }
    }, now),
    err => err instanceof RepositoryError && err.statusCode === 404
  );

  await assert.rejects(
    () => repo.applyMutation('add_holiday', { holidayDate: 'not-a-date' }, now),
    err => err instanceof RepositoryError && err.statusCode === 400
  );
});

test('EventsRepository - Auto-prunes expired events on getData and awaits write', async () => {
  const adapter = new InMemoryAdapter({
    EVENTS: [
      { title: 'Past Event', date: '2026-11-01', type: 'general' },
      { title: 'Future Event', date: '2026-12-01', type: 'general' }
    ],
    HOLIDAYS: [],
    SETTINGS: {}
  });
  const repo = new EventsRepository(adapter);
  const now = new Date('2026-11-15T12:00:00+05:30');

  const data = await repo.getData({ pruneExpired: true, referenceTime: now });
  assert.equal(data.EVENTS.length, 1);
  assert.equal(data.EVENTS[0].title, 'Future Event');
  assert.equal(adapter.data.EVENTS.length, 1);
});

test('EventsRepository - upsert and delete substitutions and remedials without expiring them', async () => {
  const pastDate = '2026-12-01';
  const adapter = new InMemoryAdapter({
    EVENTS: [{ title: 'Old Event', date: pastDate, type: 'general' }],
    HOLIDAYS: [],
    SETTINGS: {},
    SUBSTITUTIONS: [],
    REMEDIALS: [],
  });
  const repo = new EventsRepository(adapter);
  const now = new Date('2026-12-13T10:00:00+05:30');

  await repo.applyMutation('upsert_substitution', {
    substitution: { date: pastDate, startTime: '08:00', actualSubject: 'OS', note: 'Swap' },
  }, now);

  await repo.applyMutation('upsert_substitution', {
    substitution: { date: pastDate, startTime: '08:00', actualSubject: 'MAT', note: 'Correction' },
  }, now);

  await repo.applyMutation('upsert_remedial', {
    remedial: { date: pastDate, startTime: '14:30', endTime: '15:30', subject: 'COA', weight: 1 },
  }, now);

  const data = await repo.getData({ pruneExpired: true, referenceTime: now });
  assert.equal(data.EVENTS.length, 0);
  assert.equal(data.SUBSTITUTIONS.length, 1);
  assert.equal(data.SUBSTITUTIONS[0].actualSubject, 'MAT');
  assert.equal(data.REMEDIALS.length, 1);
  assert.equal(data.REMEDIALS[0].subject, 'COA');

  await repo.applyMutation('delete_substitution', { date: pastDate, startTime: '08:00' }, now);
  await repo.applyMutation('delete_remedial', { date: pastDate, startTime: '14:30' }, now);
  const after = await repo.getData({ pruneExpired: true, referenceTime: now });
  assert.equal(after.SUBSTITUTIONS.length, 0);
  assert.equal(after.REMEDIALS.length, 0);
});

test('EventsRepository - add_holiday supports from/to date ranges and validates order', async () => {
  const adapter = new InMemoryAdapter({ EVENTS: [], HOLIDAYS: ['2026-12-25'], SETTINGS: {} });
  const repo = new EventsRepository(adapter);

  const res = await repo.applyMutation('add_holiday', {
    holidayDate: '2026-12-24',
    holidayEndDate: '2026-12-27',
  });
  assert.deepEqual(res.data.HOLIDAYS.sort(), ['2026-12-24', '2026-12-25', '2026-12-26', '2026-12-27']);

  await assert.rejects(
    () => repo.applyMutation('add_holiday', { holidayDate: '2026-12-28', holidayEndDate: '2026-12-25' }),
    /end date must be on or after start date/i
  );
});
