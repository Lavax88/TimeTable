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
  };
});
