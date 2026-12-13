/**
 * ClientStore
 * Deep local-substitutable module encapsulating client storage (localStorage, sessionStorage)
 * with schema validation, Task Completion keys, install-banner dismiss policy,
 * and memory fallbacks for restricted environments.
 */

(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.ClientStore = factory();
  }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const RETRY_DAYS = 7;
  const MAX_DISMISS_BEFORE_LONG_WAIT = 5;
  const LONG_WAIT_DAYS = 14;
  const DAY_MS = 86400000;

  const memStorage = {
    local: {},
    session: {},
  };

  function getStorage(type) {
    try {
      const s = type === 'session' ? window.sessionStorage : window.localStorage;
      const testKey = '__test_store__';
      s.setItem(testKey, '1');
      s.removeItem(testKey);
      return s;
    } catch (_) {
      return {
        getItem: k => (memStorage[type][k] !== undefined ? memStorage[type][k] : null),
        setItem: (k, v) => { memStorage[type][k] = String(v); },
        removeItem: k => { delete memStorage[type][k]; },
      };
    }
  }

  const local = getStorage('local');
  const session = getStorage('session');

  function safeJsonParse(str, fallback) {
    if (!str) return fallback;
    try {
      return JSON.parse(str);
    } catch (_) {
      return fallback;
    }
  }

  // --- Theme ---
  function getTheme(defaultTheme) {
    const saved = local.getItem('timetableTheme');
    return saved || defaultTheme;
  }

  function setTheme(theme) {
    local.setItem('timetableTheme', theme);
  }

  function getSeedColor(defaultColor) {
    const saved = local.getItem('timetableSeedColor');
    return saved && /^#[0-9a-fA-F]{6}$/.test(saved) ? saved.toUpperCase() : defaultColor;
  }

  function setSeedColor(hex) {
    if (typeof hex === 'string' && /^#[0-9a-fA-F]{6}$/.test(hex.trim())) {
      local.setItem('timetableSeedColor', hex.trim().toUpperCase());
    } else {
      local.removeItem('timetableSeedColor');
    }
  }

  // --- Task Completion ---
  function eventKey(evOrKey) {
    if (typeof evOrKey === 'string') return evOrKey;
    if (!evOrKey || typeof evOrKey !== 'object') return '';
    return `${evOrKey.title || ''}|${evOrKey.date || ''}`;
  }

  function getCompletedEvents() {
    return safeJsonParse(local.getItem('timetableCompleted'), []);
  }

  function isEventCompleted(evOrKey) {
    const key = eventKey(evOrKey);
    if (!key) return false;
    const arr = getCompletedEvents();
    return arr.indexOf(key) >= 0;
  }

  function toggleEventCompleted(evOrKey) {
    const key = eventKey(evOrKey);
    if (!key) return false;
    const arr = getCompletedEvents();
    const idx = arr.indexOf(key);
    const completed = idx < 0;
    if (completed) {
      arr.push(key);
    } else {
      arr.splice(idx, 1);
    }
    local.setItem('timetableCompleted', JSON.stringify(arr));
    return completed;
  }

  // --- Install Banner Policy & Meta ---
  function getInstallMeta() {
    return safeJsonParse(local.getItem('installBannerMeta'), {});
  }

  function setInstallMeta(meta) {
    local.setItem('installBannerMeta', JSON.stringify(meta));
  }

  function shouldShowInstallBanner(isStandalone = false, nowMs = Date.now()) {
    if (isStandalone) return false;
    const meta = getInstallMeta();
    if (meta.installed) return false;
    if (!meta.dismissCount) return true;

    const elapsed = nowMs - (meta.lastDismissed || 0);
    if (meta.dismissCount >= MAX_DISMISS_BEFORE_LONG_WAIT) {
      return elapsed >= LONG_WAIT_DAYS * DAY_MS;
    }
    return elapsed >= RETRY_DAYS * DAY_MS;
  }

  function recordInstallDismiss(nowMs = Date.now()) {
    const meta = getInstallMeta();
    meta.dismissCount = (meta.dismissCount || 0) + 1;
    meta.lastDismissed = nowMs;
    setInstallMeta(meta);
    return meta;
  }

  function markAppInstalled() {
    const meta = { installed: true, dismissCount: 0 };
    setInstallMeta(meta);
    return meta;
  }

  // --- Dev / Virtual Date Simulation ---
  function getDevTestDateMeta() {
    const stored = session.getItem('timetableTestDate');
    const storedAt = session.getItem('timetableTestAt');
    if (!stored || !storedAt) return null;
    const initialDate = new Date(stored);
    if (Number.isNaN(initialDate.getTime())) return null;
    return {
      iso: stored,
      initialDate,
      startedAt: Number(storedAt),
    };
  }

  function getDevTestDate() {
    const meta = getDevTestDateMeta();
    if (!meta) return null;
    return new Date(meta.initialDate.getTime() + (Date.now() - meta.startedAt));
  }

  function setDevTestDate(isoString) {
    session.setItem('timetableTestDate', isoString);
    session.setItem('timetableTestAt', String(Date.now()));
  }

  function clearDevTestDate() {
    session.removeItem('timetableTestDate');
    session.removeItem('timetableTestAt');
  }

  function getDevViewport() {
    return session.getItem('timetableDevViewport') || null;
  }

  function setDevViewport(mode) {
    if (!mode) {
      session.removeItem('timetableDevViewport');
    } else {
      session.setItem('timetableDevViewport', mode);
    }
  }

  // --- Cached Timetable Data ---
  function getCachedTimetableData() {
    return safeJsonParse(session.getItem('timetableData'), null);
  }

  function setCachedTimetableData(data) {
    try {
      session.setItem('timetableData', JSON.stringify(data));
      session.setItem('timetableDataAt', String(Date.now()));
    } catch (_) {}
  }

  // --- Attendance Tracker (Personal, localStorage) ---
  const ATTENDANCE_KEYS = {
    profile: 'timetableAttendanceProfile',
    records: 'timetableAttendanceRecords',
    localSubs: 'timetableAttendanceLocalSubs',
    offsets: 'timetableAttendanceOffsets',
  };

  function getAttendanceProfile() {
    const val = local.getItem(ATTENDANCE_KEYS.profile);
    return val === 'boys' || val === 'girls' ? val : null;
  }

  function setAttendanceProfile(profile) {
    if (profile === 'boys' || profile === 'girls') {
      local.setItem(ATTENDANCE_KEYS.profile, profile);
    } else {
      local.removeItem(ATTENDANCE_KEYS.profile);
    }
  }

  function getAttendanceRecords() {
    const parsed = safeJsonParse(local.getItem(ATTENDANCE_KEYS.records), {});
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  }

  function setAttendanceRecord(slotKey, status) {
    if (!slotKey) return;
    const records = getAttendanceRecords();
    if (!status) {
      delete records[slotKey];
    } else {
      records[slotKey] = status;
    }
    local.setItem(ATTENDANCE_KEYS.records, JSON.stringify(records));
  }

  function clearAttendanceRecord(slotKey) {
    setAttendanceRecord(slotKey, null);
  }

  function setAttendanceRecordsBulk(map) {
    if (!map || typeof map !== 'object') return;
    const records = getAttendanceRecords();
    for (const [k, v] of Object.entries(map)) {
      if (!v) {
        delete records[k];
      } else {
        records[k] = v;
      }
    }
    local.setItem(ATTENDANCE_KEYS.records, JSON.stringify(records));
  }

  function getLocalSubstitutions() {
    const parsed = safeJsonParse(local.getItem(ATTENDANCE_KEYS.localSubs), {});
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  }

  function setLocalSubstitution(slotKey, subObj) {
    if (!slotKey) return;
    const subs = getLocalSubstitutions();
    const hasHourSubs = subObj && Array.isArray(subObj.hourSubjects) && subObj.hourSubjects.length > 0;
    const hasActual = subObj && typeof subObj.actualSubject === 'string' && subObj.actualSubject.trim();
    if (!subObj || (!hasActual && !hasHourSubs)) {
      delete subs[slotKey];
    } else if (hasHourSubs) {
      subs[slotKey] = {
        hourSubjects: subObj.hourSubjects.map(s => String(s || '').trim()).filter(Boolean),
        actualSubject: String(subObj.hourSubjects[0] || '').trim(),
        note: subObj.note ? String(subObj.note).trim().slice(0, 120) : '',
      };
    } else {
      subs[slotKey] = {
        actualSubject: String(subObj.actualSubject).trim(),
        note: subObj.note ? String(subObj.note).trim().slice(0, 120) : '',
      };
    }
    local.setItem(ATTENDANCE_KEYS.localSubs, JSON.stringify(subs));
  }

  function clearLocalSubstitution(slotKey) {
    setLocalSubstitution(slotKey, null);
  }

  function getAttendanceOffsets() {
    const parsed = safeJsonParse(local.getItem(ATTENDANCE_KEYS.offsets), {});
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  }

  function setAttendanceOffset(subjectKey, attended, total) {
    if (!subjectKey) return;
    const offsets = getAttendanceOffsets();
    const a = Math.max(0, Math.floor(Number(attended) || 0));
    const t = Math.max(a, Math.floor(Number(total) || 0));
    if (a === 0 && t === 0) {
      delete offsets[subjectKey];
    } else {
      offsets[subjectKey] = { attended: a, total: t };
    }
    local.setItem(ATTENDANCE_KEYS.offsets, JSON.stringify(offsets));
  }

  function exportAttendanceData() {
    return {
      version: 1,
      exportedAt: new Date().toISOString(),
      profile: getAttendanceProfile(),
      records: getAttendanceRecords(),
      localSubs: getLocalSubstitutions(),
      offsets: getAttendanceOffsets(),
    };
  }

  function importAttendanceData(payload) {
    if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
      return { ok: false, error: 'Backup file must be a JSON object.' };
    }
    if (payload.records !== undefined && (typeof payload.records !== 'object' || payload.records === null || Array.isArray(payload.records))) {
      return { ok: false, error: 'Invalid records format in backup file.' };
    }
    if (payload.localSubs !== undefined && (typeof payload.localSubs !== 'object' || payload.localSubs === null || Array.isArray(payload.localSubs))) {
      return { ok: false, error: 'Invalid localSubs format in backup file.' };
    }
    if (payload.offsets !== undefined && (typeof payload.offsets !== 'object' || payload.offsets === null || Array.isArray(payload.offsets))) {
      return { ok: false, error: 'Invalid offsets format in backup file.' };
    }

    const slotRe = /^\d{4}-\d{2}-\d{2}\|([01]\d|2[0-3]):[0-5]\d$/;
    const validStatuses = ['P', 'A', 'DL', 'C'];

    const cleanRecords = {};
    for (const [k, v] of Object.entries(payload.records || {})) {
      if (slotRe.test(k) && validStatuses.includes(v)) {
        cleanRecords[k] = v;
      }
    }

    const cleanLocalSubs = {};
    for (const [k, v] of Object.entries(payload.localSubs || {})) {
      if (slotRe.test(k) && v && typeof v === 'object' && typeof v.actualSubject === 'string' && v.actualSubject.trim()) {
        cleanLocalSubs[k] = {
          actualSubject: v.actualSubject.trim(),
          note: typeof v.note === 'string' ? v.note.trim().slice(0, 120) : '',
        };
      }
    }

    const cleanOffsets = {};
    for (const [subj, v] of Object.entries(payload.offsets || {})) {
      if (typeof subj === 'string' && subj.trim() && v && typeof v === 'object') {
        const a = Math.max(0, Math.floor(Number(v.attended) || 0));
        const t = Math.max(a, Math.floor(Number(v.total) || 0));
        if (a > 0 || t > 0) {
          cleanOffsets[subj.trim()] = { attended: a, total: t };
        }
      }
    }

    if (payload.profile === 'boys' || payload.profile === 'girls') {
      local.setItem(ATTENDANCE_KEYS.profile, payload.profile);
    }
    local.setItem(ATTENDANCE_KEYS.records, JSON.stringify(cleanRecords));
    local.setItem(ATTENDANCE_KEYS.localSubs, JSON.stringify(cleanLocalSubs));
    local.setItem(ATTENDANCE_KEYS.offsets, JSON.stringify(cleanOffsets));

    return {
      ok: true,
      summary: {
        recordCount: Object.keys(cleanRecords).length,
        localSubCount: Object.keys(cleanLocalSubs).length,
        offsetCount: Object.keys(cleanOffsets).length,
      },
    };
  }

  return {
    getTheme,
    setTheme,
    getSeedColor,
    setSeedColor,
    eventKey,
    getCompletedEvents,
    isEventCompleted,
    toggleEventCompleted,
    getInstallMeta,
    setInstallMeta,
    shouldShowInstallBanner,
    recordInstallDismiss,
    markAppInstalled,
    getDevTestDateMeta,
    getDevTestDate,
    setDevTestDate,
    clearDevTestDate,
    getDevViewport,
    setDevViewport,
    getCachedTimetableData,
    setCachedTimetableData,
    getAttendanceProfile,
    setAttendanceProfile,
    getAttendanceRecords,
    setAttendanceRecord,
    clearAttendanceRecord,
    setAttendanceRecordsBulk,
    getLocalSubstitutions,
    setLocalSubstitution,
    clearLocalSubstitution,
    getAttendanceOffsets,
    setAttendanceOffset,
    exportAttendanceData,
    importAttendanceData,
  };
});
