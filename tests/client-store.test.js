const test = require('node:test');
const assert = require('node:assert/strict');
const ClientStore = require('../js/client-store');

test('ClientStore - Theme management with fallback', () => {
  assert.equal(ClientStore.getTheme('dark'), 'dark');
  ClientStore.setTheme('light');
  assert.equal(ClientStore.getTheme('dark'), 'light');
});

test('ClientStore - Seed color persistence with stock fallback', () => {
  assert.equal(ClientStore.getSeedColor('#4F46E5'), '#4F46E5');
  ClientStore.setSeedColor('#0d9488');
  assert.equal(ClientStore.getSeedColor('#4F46E5'), '#0D9488');

  ClientStore.setSeedColor('not-a-hex');
  assert.equal(ClientStore.getSeedColor('#4F46E5'), '#4F46E5');
  ClientStore.setSeedColor('#E11D48');
  ClientStore.setSeedColor(null);
  assert.equal(ClientStore.getSeedColor('#4F46E5'), '#4F46E5');
});

test('ClientStore - Task completion toggle and query with key or event object', () => {
  const ev = { title: 'Assignment 1', date: '2026-11-20' };
  const taskKey = ClientStore.eventKey(ev);
  assert.equal(taskKey, 'Assignment 1|2026-11-20');
  assert.equal(ClientStore.isEventCompleted(ev), false);

  const completed = ClientStore.toggleEventCompleted(ev);
  assert.equal(completed, true);
  assert.equal(ClientStore.isEventCompleted(taskKey), true);
  assert.deepEqual(ClientStore.getCompletedEvents(), [taskKey]);

  const undone = ClientStore.toggleEventCompleted(taskKey);
  assert.equal(undone, false);
  assert.equal(ClientStore.isEventCompleted(ev), false);
  assert.deepEqual(ClientStore.getCompletedEvents(), []);
});

test('ClientStore - Install banner policy enforces dismiss cooldowns', () => {
  ClientStore.setInstallMeta({});
  const t0 = 1700000000000;
  assert.equal(ClientStore.shouldShowInstallBanner(false, t0), true);
  assert.equal(ClientStore.shouldShowInstallBanner(true, t0), false);

  ClientStore.recordInstallDismiss(t0);
  // Within 7 days -> hidden
  assert.equal(ClientStore.shouldShowInstallBanner(false, t0 + 3 * 86400000), false);
  // After 7 days -> shown again
  assert.equal(ClientStore.shouldShowInstallBanner(false, t0 + 7 * 86400000), true);

  // 5+ dismissals -> 14 day wait
  ClientStore.setInstallMeta({ dismissCount: 5, lastDismissed: t0 });
  assert.equal(ClientStore.shouldShowInstallBanner(false, t0 + 10 * 86400000), false);
  assert.equal(ClientStore.shouldShowInstallBanner(false, t0 + 14 * 86400000), true);

  // Installed -> never shown
  ClientStore.markAppInstalled();
  assert.equal(ClientStore.shouldShowInstallBanner(false, t0 + 30 * 86400000), false);
});

test('ClientStore - Dev date, viewport, and timetable cache persistence', () => {
  assert.equal(ClientStore.getDevTestDate(), null);
  assert.equal(ClientStore.getDevTestDateMeta(), null);

  const iso = '2026-11-15T09:00:00';
  ClientStore.setDevTestDate(iso);
  const virtual = ClientStore.getDevTestDate();
  assert.ok(virtual instanceof Date);
  assert.equal(virtual.getFullYear(), 2026);
  assert.equal(virtual.getMonth(), 10);
  assert.equal(ClientStore.getDevTestDateMeta().iso, iso);

  ClientStore.clearDevTestDate();
  assert.equal(ClientStore.getDevTestDate(), null);

  assert.equal(ClientStore.getDevViewport(), null);
  ClientStore.setDevViewport('mobile');
  assert.equal(ClientStore.getDevViewport(), 'mobile');
  ClientStore.setDevViewport('');
  assert.equal(ClientStore.getDevViewport(), null);

  const sample = { SCHEDULE: { Monday: [] } };
  ClientStore.setCachedTimetableData(sample);
  assert.deepEqual(ClientStore.getCachedTimetableData(), sample);
});

test('ClientStore - Attendance profile, records, local subs, offsets, export/import', () => {
  ClientStore.setAttendanceProfile('girls');
  assert.equal(ClientStore.getAttendanceProfile(), 'girls');

  ClientStore.setAttendanceRecord('2026-12-14|08:00', 'P');
  ClientStore.setAttendanceRecordsBulk({ '2026-12-14|09:10': 'A', '2026-12-14|10:00': 'DL' });
  assert.equal(ClientStore.getAttendanceRecords()['2026-12-14|08:00'], 'P');
  assert.equal(ClientStore.getAttendanceRecords()['2026-12-14|09:10'], 'A');

  ClientStore.setLocalSubstitution('2026-12-14|08:00', { actualSubject: 'OS', note: 'Proxy' });
  assert.equal(ClientStore.getLocalSubstitutions()['2026-12-14|08:00'].actualSubject, 'OS');

  ClientStore.setAttendanceOffset('DBMS', 8, 10);
  assert.deepEqual(ClientStore.getAttendanceOffsets().DBMS, { attended: 8, total: 10 });

  const exported = ClientStore.exportAttendanceData();
  assert.equal(exported.version, 1);
  assert.equal(exported.profile, 'girls');

  // Corrupt import rejected
  assert.equal(ClientStore.importAttendanceData('nope').ok, false);

  // Round-trip import
  ClientStore.clearAttendanceRecord('2026-12-14|08:00');
  ClientStore.clearLocalSubstitution('2026-12-14|08:00');
  const imported = ClientStore.importAttendanceData(exported);
  assert.equal(imported.ok, true);
  assert.equal(ClientStore.getAttendanceRecords()['2026-12-14|08:00'], 'P');
  assert.equal(ClientStore.getLocalSubstitutions()['2026-12-14|08:00'].actualSubject, 'OS');
});
