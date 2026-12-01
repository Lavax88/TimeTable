/**
 * ScheduleEngine
 * Deep in-process module for KTU timetable schedule calculations,
 * Period/Break timeline state, Saturday Working Day rules, IST (+05:30) Event
 * expiration, Exam Mode activation, and urgency filtering.
 * Free of DOM, CSS, timers, and storage dependencies.
 */

(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.ScheduleEngine = factory();
  }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  const WEEK_DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  const BREAK_MIN_GAP = 5;
  const IST_OFFSET_MS = 330 * 60 * 1000;
  const DATE_KEY_RE = /^\d{4}-\d{2}-\d{2}$/;
  const TIME_KEY_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

  const NO_SUBJECT_EVENT_TYPES = ['general', 'reminder'];
  const EVENT_TYPE_CARD_LABELS = {
    exam: 'Upcoming Exam',
    test: 'Upcoming Class Test',
    deadline: 'Pending Assignment',
    general: 'General Event',
    reminder: 'Reminder',
  };
  const EVENT_TYPE_SHORT_LABELS = {
    exam: 'SERIES',
    test: 'TEST',
    deadline: 'DEADLINE',
    general: 'EVENT',
    reminder: 'REMINDER',
  };

  function isValidDateKey(dateStr) {
    return typeof dateStr === 'string' && DATE_KEY_RE.test(dateStr);
  }

  function isValidTimeKey(timeStr) {
    return typeof timeStr === 'string' && TIME_KEY_RE.test(timeStr);
  }

  function parseDateKey(dateStr) {
    if (!isValidDateKey(dateStr)) return null;
    const [year, month, day] = dateStr.split('-').map(Number);
    return { year, month, day };
  }

  function toLocalDate(dateStr, hours = 0, minutes = 0, seconds = 0) {
    const parsed = parseDateKey(dateStr);
    if (!parsed) return null;
    return new Date(parsed.year, parsed.month - 1, parsed.day, hours, minutes, seconds, 0);
  }

  function toIstTimestamp(dateStr, timeStr = '00:00') {
    if (!isValidDateKey(dateStr)) return NaN;
    const hhmm = isValidTimeKey(timeStr) ? timeStr : '00:00';
    return new Date(`${dateStr}T${hhmm}:00+05:30`).getTime();
  }

  function formatIstDateKey(referenceTime = new Date()) {
    const ms = referenceTime instanceof Date ? referenceTime.getTime() : Number(referenceTime);
    if (Number.isNaN(ms)) return '';
    const ist = new Date(ms + IST_OFFSET_MS);
    const y = ist.getUTCFullYear();
    const m = String(ist.getUTCMonth() + 1).padStart(2, '0');
    const d = String(ist.getUTCDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }

  function minutesOf(hhmm) {
    if (!hhmm || typeof hhmm !== 'string') return 0;
    const [h, m] = hhmm.split(':').map(Number);
    return (h || 0) * 60 + (m || 0);
  }

  function fmt(hhmm) {
    if (!hhmm) return '';
    const [h, m] = hhmm.split(':').map(Number);
    const period = h >= 12 ? 'PM' : 'AM';
    let h12 = h % 12;
    if (h12 === 0) h12 = 12;
    return `${h12}:${String(m).padStart(2, '0')} ${period}`;
  }

  function minsToLabel(mins) {
    if (mins < 60) return `${mins} min`;
    const h = Math.floor(mins / 60);
    const m = mins % 60;
    return m ? `${h}h ${m}m` : `${h}h`;
  }

  function withBreaks(periods) {
    if (!periods || !Array.isArray(periods)) return [];
    const out = [];
    for (let i = 0; i < periods.length; i++) {
      out.push(periods[i]);
      if (i < periods.length - 1) {
        const gap = minutesOf(periods[i + 1][0]) - minutesOf(periods[i][1]);
        if (gap > BREAK_MIN_GAP) {
          out.push([periods[i][1], periods[i + 1][0], 'BREAK', minsToLabel(gap)]);
        }
      }
    }
    return out;
  }

  function isSaturdayWorkingDay(date) {
    const d = date instanceof Date ? date : new Date(date);
    const occurrence = Math.ceil(d.getDate() / 7);
    return occurrence === 1 || occurrence === 3 || occurrence === 5;
  }

  function thisWeeksSaturday(date) {
    const d = date instanceof Date ? new Date(date) : new Date();
    const daysSinceMonday = (d.getDay() + 6) % 7;
    const offsetToSaturday = 5 - daysSinceMonday;
    const sat = new Date(d);
    sat.setDate(d.getDate() + offsetToSaturday);
    return sat;
  }

  function getSaturdayBannerInfo(currentDate) {
    const satDate = thisWeeksSaturday(currentDate);
    const satOccurrence = Math.ceil(satDate.getDate() / 7);
    const hasClass = isSaturdayWorkingDay(satDate);

    if (!hasClass) {
      return {
        hasClass: false,
        occurrence: satOccurrence,
        variant: 'neutral',
        message: 'No classes this Saturday. Classes only run on the 1st, 3rd & 5th Saturdays of the month.',
      };
    }
    if (satOccurrence === 5) {
      return {
        hasClass: true,
        occurrence: satOccurrence,
        variant: 'success',
        message: 'Saturday Working Day is scheduled this week — there is class during the 5th Saturday.',
      };
    }
    return {
      hasClass: true,
      occurrence: satOccurrence,
      variant: 'success',
      message: 'Saturday Working Day is scheduled this week.',
    };
  }

  function formatDateKey(date) {
    if (isValidDateKey(date)) return date;
    const d = date instanceof Date ? date : new Date(date);
    if (Number.isNaN(d.getTime())) return '';
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  }

  function formatTimeKey(date) {
    const d = date instanceof Date ? date : new Date(date);
    if (Number.isNaN(d.getTime())) return '';
    return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  }

  function isHolidayDate(date, holidays = []) {
    if (!Array.isArray(holidays) || holidays.length === 0) return false;
    const key = formatDateKey(date);
    return Boolean(key && holidays.includes(key));
  }

  function getDateForWeekDay(dayName, referenceDate) {
    const idx = WEEK_DAYS.indexOf(dayName);
    if (idx === -1) return null;
    const { monday } = getWeekRange(referenceDate);
    const target = new Date(monday);
    target.setDate(monday.getDate() + idx);
    return target;
  }

  function getHolidayBannerInfo(dayName, referenceDate, holidays = []) {
    const targetDate = getDateForWeekDay(dayName, referenceDate);
    if (!targetDate || !isHolidayDate(targetDate, holidays)) return null;

    const ref = referenceDate instanceof Date ? referenceDate : new Date(referenceDate);
    const dateStr = formatDateKey(targetDate);
    const isToday = dateStr === formatDateKey(ref);

    return {
      isHoliday: true,
      dateStr,
      isToday,
      variant: 'holiday',
      message: isToday
        ? 'Holiday today — No classes scheduled.'
        : `Holiday on ${dayName} — No classes scheduled.`,
    };
  }

  function isClassDay(dayName, currentDate, holidays = []) {
    const d = currentDate instanceof Date ? currentDate : new Date(currentDate);
    const currentDayName = DAY_NAMES[d.getDay()];

    if (dayName !== currentDayName) return false;
    if (isHolidayDate(d, holidays)) return false;
    if (dayName === 'Saturday') return isSaturdayWorkingDay(d);
    if (dayName === 'Sunday') return false;
    return true;
  }

  function getWeekRange(date) {
    const now = date instanceof Date ? new Date(date) : new Date();
    const nowDay = now.getDay();
    const monday = new Date(now);
    monday.setDate(now.getDate() - ((nowDay + 6) % 7));
    monday.setHours(0, 0, 0, 0);

    const nextMonday = new Date(monday);
    nextMonday.setDate(monday.getDate() + 7);

    return { monday, nextMonday };
  }

  function getPeriodState(startMin, endMin, currentMinutes, currentSeconds = 0) {
    if (currentMinutes < startMin) {
      return {
        status: 'upcoming',
        progressPercent: 0,
        remainingMinutes: startMin - currentMinutes,
      };
    }
    if (currentMinutes >= endMin) {
      return {
        status: 'passed',
        progressPercent: 100,
        remainingMinutes: 0,
      };
    }

    const totalSeconds = (endMin - startMin) * 60;
    const elapsedSeconds = (currentMinutes - startMin) * 60 + currentSeconds;
    const progressPercent = Math.min(100, Math.max(0, (elapsedSeconds / totalSeconds) * 100));
    const remainingSeconds = Math.max(0, totalSeconds - elapsedSeconds);
    const remMin = Math.ceil(remainingSeconds / 60);

    return {
      status: 'active',
      progressPercent,
      remainingMinutes: remMin,
      remainingSeconds,
    };
  }

  function isEventExpired(ev, referenceTime = new Date()) {
    if (!ev || !isValidDateKey(ev.date)) return false;
    const expiry = toIstTimestamp(ev.date, '13:30');
    const refTime = referenceTime instanceof Date ? referenceTime.getTime() : Number(referenceTime);
    return refTime >= expiry;
  }

  function resolveSubjectKey(subjectName, subjects) {
    if (!subjectName || !subjects) return '';
    if (subjects[subjectName]) return subjectName;
    for (const [key, details] of Object.entries(subjects)) {
      if (details && details.name === subjectName) return key;
    }
    return '';
  }

  function getEventTargetTimestamp(ev, schedule = null, subjects = null) {
    if (!ev || !isValidDateKey(ev.date)) return NaN;
    if (isValidTimeKey(ev.time)) {
      return toIstTimestamp(ev.date, ev.time);
    }
    if (ev.type === 'exam') {
      return toIstTimestamp(ev.date, '09:00');
    }
    const subjectKey = resolveSubjectKey(ev.subject, subjects);
    if (subjectKey && schedule) {
      const localDate = toLocalDate(ev.date);
      if (localDate) {
        const dayPeriods = schedule[DAY_NAMES[localDate.getDay()]] || [];
        const match = dayPeriods.find(p => p[2] === subjectKey);
        if (match && isValidTimeKey(match[0])) {
          return toIstTimestamp(ev.date, match[0]);
        }
      }
    }
    return toIstTimestamp(ev.date, '23:59') + 59 * 1000;
  }

  function compareEventsChronologically(a, b) {
    const dateCmp = String(a.date || '').localeCompare(String(b.date || ''));
    if (dateCmp !== 0) return dateCmp;
    const timeA = isValidTimeKey(a.time) ? a.time : (a.type === 'exam' ? '09:00' : '23:59');
    const timeB = isValidTimeKey(b.time) ? b.time : (b.type === 'exam' ? '09:00' : '23:59');
    return timeA.localeCompare(timeB);
  }

  function isExamModeActive(events = [], settings = {}, referenceTime = new Date()) {
    const manual = Boolean(settings && settings.forceExamMode === true);
    if (manual) {
      return { active: true, manual: true, examInfo: null, isToday: false };
    }

    const refMs = referenceTime instanceof Date ? referenceTime.getTime() : Number(referenceTime);
    const activeExams = (events || [])
      .filter(e => e && e.type === 'exam' && !isEventExpired(e, refMs))
      .sort(compareEventsChronologically);

    const istToday = formatIstDateKey(refMs);
    const windowMs = 24 * 60 * 60 * 1000;

    for (const ev of activeExams) {
      const startMs = getEventTargetTimestamp(ev);
      if (Number.isNaN(startMs)) continue;
      const diffMs = startMs - refMs;
      if (diffMs <= windowMs) {
        return {
          active: true,
          manual: false,
          examInfo: ev,
          isToday: ev.date === istToday,
        };
      }
    }

    return { active: false, manual: false, examInfo: null, isToday: false };
  }

  function getUrgentEvents(events = [], referenceTime = new Date(), windowHours = 48) {
    const refMs = referenceTime instanceof Date ? referenceTime.getTime() : Number(referenceTime);
    const thresholdMs = windowHours * 60 * 60 * 1000;

    return (events || [])
      .filter(ev => {
        if (!ev || ev.type === 'exam' || isEventExpired(ev, refMs)) return false;
        const dueEndMs = toIstTimestamp(ev.date, '23:59') + 59 * 1000;
        if (Number.isNaN(dueEndMs)) return false;
        const diff = dueEndMs - refMs;
        return diff >= 0 && diff <= thresholdMs;
      })
      .sort(compareEventsChronologically);
  }

  function getDayTimelineState({ schedule, holidays = [], referenceDate = new Date(), inExamMode = false } = {}) {
    if (inExamMode) {
      return { kind: 'exam' };
    }

    const d = referenceDate instanceof Date ? referenceDate : new Date(referenceDate);
    const dayName = DAY_NAMES[d.getDay()];

    if (isHolidayDate(d, holidays)) {
      return {
        kind: 'holiday',
        dayName,
        info: getHolidayBannerInfo(dayName, d, holidays),
      };
    }

    if (!isClassDay(dayName, d, holidays)) {
      return { kind: 'weekend', dayName };
    }

    const rawPeriods = schedule && schedule[dayName];
    if (!rawPeriods || rawPeriods.length === 0) {
      return { kind: 'done' };
    }

    const curMinutes = d.getHours() * 60 + d.getMinutes() + d.getSeconds() / 60;
    let nextPeriod = null;

    for (let i = 0; i < rawPeriods.length; i++) {
      const p = rawPeriods[i];
      const startMin = minutesOf(p[0]);
      const endMin = minutesOf(p[1]);

      if (curMinutes >= startMin && curMinutes < endMin) {
        return { kind: 'active-period', period: p };
      }

      if (i < rawPeriods.length - 1) {
        const nextStart = minutesOf(rawPeriods[i + 1][0]);
        const gap = nextStart - endMin;
        if (gap > BREAK_MIN_GAP && curMinutes >= endMin && curMinutes < nextStart) {
          const elapsedMins = curMinutes - endMin;
          const progressPercent = Math.min(100, Math.max(0, (elapsedMins / gap) * 100));
          const remainingSeconds = Math.max(0, Math.round((nextStart - curMinutes) * 60));
          return {
            kind: 'break',
            startMin: endMin,
            endMin: nextStart,
            nextPeriod: rawPeriods[i + 1],
            elapsedMins,
            totalMins: gap,
            progressPercent,
            remainingSeconds,
          };
        }
      }

      if (startMin > curMinutes && !nextPeriod) {
        nextPeriod = p;
      }
    }

    if (nextPeriod) {
      return {
        kind: 'upcoming',
        nextPeriod,
        minsUntil: Math.max(1, Math.ceil(minutesOf(nextPeriod[0]) - curMinutes)),
      };
    }

    return { kind: 'done' };
  }

  return {
    DAY_NAMES,
    WEEK_DAYS,
    BREAK_MIN_GAP,
    NO_SUBJECT_EVENT_TYPES,
    EVENT_TYPE_CARD_LABELS,
    EVENT_TYPE_SHORT_LABELS,
    isValidDateKey,
    isValidTimeKey,
    parseDateKey,
    toLocalDate,
    toIstTimestamp,
    formatIstDateKey,
    minutesOf,
    fmt,
    minsToLabel,
    withBreaks,
    formatDateKey,
    formatTimeKey,
    isHolidayDate,
    getDateForWeekDay,
    getHolidayBannerInfo,
    isSaturdayWorkingDay,
    thisWeeksSaturday,
    getSaturdayBannerInfo,
    isClassDay,
    getWeekRange,
    getPeriodState,
    isEventExpired,
    resolveSubjectKey,
    getEventTargetTimestamp,
    compareEventsChronologically,
    isExamModeActive,
    getUrgentEvents,
    getDayTimelineState,
  };
});
