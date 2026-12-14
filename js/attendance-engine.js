/**
 * AttendanceEngine
 * Pure in-process module for slot-keyed attendance tracking, substitution resolution,
 * remedial period merging, KTU eligibility thresholds (75% boys / 73% girls),
 * safe-bunk / classes-needed calculations, and backup payload validation.
 * Free of DOM, CSS, timers, and storage dependencies.
 */

(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory(require('./schedule-engine'));
  } else {
    root.AttendanceEngine = factory(root.ScheduleEngine);
  }
})(typeof self !== 'undefined' ? self : this, function (ScheduleEngine) {
  'use strict';

  const EXCLUDED_SUBJECT_KEYS = ['ACT', 'DEPT', 'MINOR'];
  const CANCELLED_KEY = 'CANCELLED';

  const STATUS = {
    PRESENT: 'P',
    ABSENT: 'A',
    DUTY_LEAVE: 'DL',
    CANCELLED: 'C',
  };

  const VALID_STATUSES = [STATUS.PRESENT, STATUS.ABSENT, STATUS.DUTY_LEAVE, STATUS.CANCELLED];

  const THRESHOLDS = {
    boys: 75,
    girls: 73,
  };

  const SLOT_KEY_RE = /^(\d{4}-\d{2}-\d{2})\|([01]\d|2[0-3]):[0-5]\d(?:#(\d+))?$/;

  function makeSlotKey(dateStr, startTime, hourIndex = null) {
    if (!dateStr || !startTime) return '';
    const base = `${String(dateStr).trim()}|${String(startTime).trim()}`;
    if (hourIndex !== null && hourIndex !== undefined && Number.isInteger(Number(hourIndex))) {
      return `${base}#${Number(hourIndex)}`;
    }
    return base;
  }

  function parseSlotKey(slotKey) {
    if (typeof slotKey !== 'string') return null;
    const match = SLOT_KEY_RE.exec(slotKey);
    if (!match) return null;
    const [date, startTime] = slotKey.split('#')[0].split('|');
    return {
      date,
      startTime,
      hourIndex: match[3] !== undefined ? Number(match[3]) : null,
    };
  }

  function getThresholdForProfile(profile) {
    if (profile === 'girls') return THRESHOLDS.girls;
    return THRESHOLDS.boys;
  }

  function isTrackedSubject(key) {
    return Boolean(key && key !== CANCELLED_KEY && !EXCLUDED_SUBJECT_KEYS.includes(key));
  }

  function getTrackedSubjects(subjectsMap = {}) {
    const out = {};
    for (const [key, details] of Object.entries(subjectsMap || {})) {
      if (isTrackedSubject(key)) {
        out[key] = details;
      }
    }
    return out;
  }

  function normalizeSubArrayToMap(subs) {
    if (!subs) return {};
    if (!Array.isArray(subs) && typeof subs === 'object') {
      return subs;
    }
    const map = {};
    for (const item of subs) {
      if (!item || !item.date || !item.startTime) continue;
      const key = makeSlotKey(item.date, item.startTime);
      map[key] = {
        actualSubject: item.actualSubject || '',
        hourSubjects: Array.isArray(item.hourSubjects) ? item.hourSubjects : null,
        note: item.note || '',
      };
    }
    return map;
  }

  function getDayNameForDate(dateStr) {
    if (!ScheduleEngine) return '';
    const d = ScheduleEngine.toLocalDate(dateStr, 12, 0, 0);
    if (!d) return '';
    return ScheduleEngine.DAY_NAMES[d.getDay()] || '';
  }

  function isWorkingDayDate(dateStr, holidays = []) {
    if (!ScheduleEngine) return false;
    const d = ScheduleEngine.toLocalDate(dateStr, 12, 0, 0);
    if (!d) return false;
    const dayName = ScheduleEngine.DAY_NAMES[d.getDay()];
    return ScheduleEngine.isClassDay(dayName, d, holidays);
  }

  function findSubjectKeyByNameOrKey(value, subjectsMap = {}) {
    if (!value) return '';
    const trimmed = String(value).trim();
    if (subjectsMap && Object.prototype.hasOwnProperty.call(subjectsMap, trimmed)) {
      return trimmed;
    }
    const lower = trimmed.toLowerCase();
    for (const [key, details] of Object.entries(subjectsMap || {})) {
      if (details && details.name && details.name.trim().toLowerCase() === lower) {
        return key;
      }
      if (details && details.chipLabel && details.chipLabel.trim().toLowerCase() === lower) {
        return key;
      }
    }
    return '';
  }

  function getExamPeriodsForDate(dateStr, events = [], subjectsMap = {}) {
    if (!Array.isArray(events) || events.length === 0) return [];
    const matched = events.filter(ev => ev && ev.date === dateStr && ev.type === 'exam');
    if (matched.length === 0) return [];

    const periods = [];
    for (const ev of matched) {
      const subjectKey = findSubjectKeyByNameOrKey(ev.subject, subjectsMap);
      if (!isTrackedSubject(subjectKey)) continue;
      const startTime = (ScheduleEngine && ScheduleEngine.isValidTimeKey(ev.time)) ? ev.time : '09:00';
      const startMin = ScheduleEngine ? ScheduleEngine.minutesOf(startTime) : 540;
      const endMin = Math.min(23 * 60 + 59, startMin + 180);
      const endH = String(Math.floor(endMin / 60)).padStart(2, '0');
      const endM = String(endMin % 60).padStart(2, '0');
      periods.push({
        start: startTime,
        end: `${endH}:${endM}`,
        subject: subjectKey,
        label: ev.title || 'Series Exam',
        weight: 6,
        isRemedial: false,
        isExam: true,
        note: ev.title || 'Series Exam (6h)',
      });
    }
    return periods;
  }

  function getRawSchedulePeriodsForDate(dateStr, schedule = {}, holidays = [], remedials = [], events = [], subjectsMap = {}) {
    // Holidays override everything (including regular classes and exams).
    if (ScheduleEngine && ScheduleEngine.isHolidayDate(dateStr, holidays)) {
      return [];
    }

    // Series exam days grant 6h attendance for the exam subject instead of the regular schedule.
    const examPeriods = getExamPeriodsForDate(dateStr, events, subjectsMap);
    if (examPeriods.length > 0) {
      return examPeriods;
    }

    const dayName = getDayNameForDate(dateStr);
    const hasRegularClass = isWorkingDayDate(dateStr, holidays);
    const basePeriods = hasRegularClass && Array.isArray(schedule[dayName])
      ? schedule[dayName].map(p => ({
        start: p[0],
        end: p[1],
        subject: p[2],
        label: p[3] || '',
        weight: Number(p[4]) > 0 ? Number(p[4]) : 1,
        isRemedial: false,
        note: '',
      }))
      : [];

    const dayRemedials = Array.isArray(remedials)
      ? remedials
        .filter(r => r && r.date === dateStr && r.startTime && r.endTime && r.subject)
        .map(r => ({
          start: r.startTime,
          end: r.endTime,
          subject: r.subject,
          label: 'Remedial',
          weight: Number(r.weight) > 0 ? Number(r.weight) : 1,
          isRemedial: true,
          note: r.note || '',
        }))
      : [];

    if (dayRemedials.length === 0) return basePeriods;

    // If a remedial starts at the same time as an existing period, replace it; otherwise merge and sort.
    const merged = [...basePeriods];
    for (const rem of dayRemedials) {
      const idx = merged.findIndex(p => p.start === rem.start);
      if (idx !== -1) {
        merged[idx] = rem;
      } else {
        merged.push(rem);
      }
    }
    merged.sort((a, b) => ScheduleEngine.minutesOf(a.start) - ScheduleEngine.minutesOf(b.start));
    return merged;
  }

  function resolvePeriodForDate(period, dateStr, adminSubsMap = {}, localSubsMap = {}) {
    const slotKey = makeSlotKey(dateStr, period.start);
    const localSub = localSubsMap && localSubsMap[slotKey];
    const adminSub = adminSubsMap && adminSubsMap[slotKey];
    const weight = Number(period.weight) > 0 ? Number(period.weight) : 1;

    let effectiveSubject = period.subject;
    let hourSubjects = null;
    let isSubstituted = false;
    let subSource = null;
    let subNote = period.note || '';

    const activeSub = (localSub && (localSub.actualSubject || (Array.isArray(localSub.hourSubjects) && localSub.hourSubjects.length > 0)))
      ? { sub: localSub, source: 'local' }
      : (adminSub && (adminSub.actualSubject || (Array.isArray(adminSub.hourSubjects) && adminSub.hourSubjects.length > 0)))
        ? { sub: adminSub, source: 'admin' }
        : null;

    if (activeSub) {
      subSource = activeSub.source;
      subNote = activeSub.sub.note || subNote;
      if (Array.isArray(activeSub.sub.hourSubjects) && activeSub.sub.hourSubjects.length > 0) {
        hourSubjects = activeSub.sub.hourSubjects.slice(0, weight).map(s => (s && String(s).trim()) ? String(s).trim() : period.subject);
        while (hourSubjects.length < weight) {
          hourSubjects.push(period.subject);
        }
        effectiveSubject = hourSubjects[0];
        isSubstituted = hourSubjects.some(s => s !== period.subject);
      } else if (activeSub.sub.actualSubject) {
        effectiveSubject = activeSub.sub.actualSubject;
        isSubstituted = effectiveSubject !== period.subject;
      }
    }

    const isCancelled = hourSubjects
      ? hourSubjects.every(s => s === CANCELLED_KEY)
      : effectiveSubject === CANCELLED_KEY;

    return {
      slotKey,
      date: dateStr,
      start: period.start,
      end: period.end,
      originalSubject: period.subject,
      effectiveSubject,
      hourSubjects,
      weight,
      isRemedial: Boolean(period.isRemedial),
      isExam: Boolean(period.isExam),
      isSubstituted,
      subSource,
      isCancelled,
      note: subNote,
    };
  }

  function getPeriodsForDate(dateStr, schedule = {}, subjectsMap = {}, holidays = [], adminSubs = [], localSubs = {}, remedials = [], events = []) {
    const adminSubsMap = normalizeSubArrayToMap(adminSubs);
    const localSubsMap = normalizeSubArrayToMap(localSubs);
    const raw = getRawSchedulePeriodsForDate(dateStr, schedule, holidays, remedials, events, subjectsMap);

    const resolved = [];
    for (const p of raw) {
      const r = resolvePeriodForDate(p, dateStr, adminSubsMap, localSubsMap);
      const hasTrackedHour = Array.isArray(r.hourSubjects) && r.hourSubjects.some(isTrackedSubject);
      // Show period if it's originally tracked, substituted to a tracked subject, or cancelled from a tracked subject.
      if (!(isTrackedSubject(r.effectiveSubject) || hasTrackedHour || isTrackedSubject(r.originalSubject))) {
        continue;
      }
      if (Array.isArray(r.hourSubjects) && r.hourSubjects.length > 1) {
        const hourCount = r.hourSubjects.length;
        r.hourSubjects.forEach((subj, hourIndex) => {
          resolved.push({
            ...r,
            slotKey: makeSlotKey(dateStr, r.start, hourIndex),
            baseSlotKey: r.slotKey,
            hourIndex,
            hourCount,
            effectiveSubject: subj,
            weight: 1,
            isSubstituted: subj !== r.originalSubject,
            isCancelled: subj === CANCELLED_KEY,
          });
        });
      } else {
        resolved.push(r);
      }
    }
    return resolved;
  }

  function mergeRemedialsIntoSchedulePeriods(regularPeriods = [], remedialsForDate = []) {
    const base = Array.isArray(regularPeriods) ? regularPeriods.map(p => [...p]) : [];
    const extras = Array.isArray(remedialsForDate)
      ? remedialsForDate.filter(r => r && r.startTime && r.endTime && r.subject)
      : [];

    if (extras.length === 0) return base;

    for (const r of extras) {
      const tuple = [r.startTime, r.endTime, r.subject, r.note ? `Remedial · ${r.note}` : 'Remedial', Number(r.weight) > 0 ? Number(r.weight) : 1, true];
      const idx = base.findIndex(p => p[0] === r.startTime);
      if (idx !== -1) {
        base[idx] = tuple;
      } else {
        base.push(tuple);
      }
    }

    if (ScheduleEngine) {
      base.sort((a, b) => ScheduleEngine.minutesOf(a[0]) - ScheduleEngine.minutesOf(b[0]));
    }
    return base;
  }

  function computeGuidance(attended, total, thresholdPercent = THRESHOLDS.boys) {
    const a = Math.max(0, Number(attended) || 0);
    const t = Math.max(0, Number(total) || 0);
    const p = Number(thresholdPercent) || THRESHOLDS.boys;

    if (t === 0) {
      return {
        percentage: null,
        status: 'empty',
        safeBunks: 0,
        classesNeeded: 0,
      };
    }

    const percentage = (a / t) * 100;
    const isEligible = percentage >= p;

    if (isEligible) {
      const rawSafe = (a * 100) / p - t;
      // Guard floating point precision (e.g. 2.9999999999999996 -> 3)
      const safeBunks = Math.max(0, Math.floor(rawSafe + 1e-9));
      return {
        percentage,
        status: 'safe',
        safeBunks,
        classesNeeded: 0,
      };
    }

    const denom = 100 - p;
    const rawNeeded = denom > 0 ? (p * t - 100 * a) / denom : 0;
    const classesNeeded = Math.max(1, Math.ceil(rawNeeded - 1e-9));
    return {
      percentage,
      status: 'shortage',
      safeBunks: 0,
      classesNeeded,
    };
  }

  function computeSubjectStats({
    subjects = {},
    schedule = {},
    holidays = [],
    records = {},
    adminSubs = [],
    localSubs = {},
    remedials = [],
    events = [],
    offsets = {},
    thresholdPercent = THRESHOLDS.boys,
  } = {}) {
    const trackedSubjects = getTrackedSubjects(subjects);
    const adminSubsMap = normalizeSubArrayToMap(adminSubs);
    const localSubsMap = normalizeSubArrayToMap(localSubs);

    const accum = {};
    for (const [key, details] of Object.entries(trackedSubjects)) {
      const off = offsets && offsets[key] ? offsets[key] : {};
      const offAttended = Math.max(0, Math.floor(Number(off.attended) || 0));
      const offTotal = Math.max(offAttended, Math.floor(Number(off.total) || 0));
      accum[key] = {
        key,
        name: details.name || key,
        chipLabel: details.chipLabel || key,
        accentKey: details.accentKey || key,
        attended: offAttended,
        total: offTotal,
        dutyLeaveHours: 0,
        absentHours: 0,
        offset: { attended: offAttended, total: offTotal },
      };
    }

    function applyMarkToBucket(bucket, mark, weight) {
      if (mark === STATUS.PRESENT) {
        bucket.attended += weight;
        bucket.total += weight;
      } else if (mark === STATUS.DUTY_LEAVE) {
        bucket.attended += weight;
        bucket.total += weight;
        bucket.dutyLeaveHours += weight;
      } else if (mark === STATUS.ABSENT) {
        bucket.total += weight;
        bucket.absentHours += weight;
      }
    }

    // Group logged slot keys by date and startTime to support both base and per-hour (#index) keys.
    const recordsByDate = new Map();
    for (const [slotKey, mark] of Object.entries(records || {})) {
      if (!VALID_STATUSES.includes(mark)) continue;
      const parsed = parseSlotKey(slotKey);
      if (!parsed) continue;
      if (!recordsByDate.has(parsed.date)) {
        recordsByDate.set(parsed.date, new Map());
      }
      const byStart = recordsByDate.get(parsed.date);
      if (!byStart.has(parsed.startTime)) {
        byStart.set(parsed.startTime, { baseMark: null, hourMarks: {} });
      }
      const entry = byStart.get(parsed.startTime);
      if (parsed.hourIndex === null) {
        entry.baseMark = mark;
      } else {
        entry.hourMarks[parsed.hourIndex] = mark;
      }
    }

    for (const [dateStr, byStart] of recordsByDate.entries()) {
      const rawPeriods = getRawSchedulePeriodsForDate(dateStr, schedule, holidays, remedials, events, subjects);
      if (rawPeriods.length === 0) continue;

      const periodByStart = new Map();
      for (const p of rawPeriods) {
        periodByStart.set(p.start, p);
      }

      for (const [startTime, { baseMark, hourMarks }] of byStart.entries()) {
        const rawPeriod = periodByStart.get(startTime);
        if (!rawPeriod) continue;

        const resolved = resolvePeriodForDate(rawPeriod, dateStr, adminSubsMap, localSubsMap);
        if (resolved.isCancelled) continue;

        if (Array.isArray(resolved.hourSubjects) && resolved.hourSubjects.length > 1) {
          resolved.hourSubjects.forEach((subj, hourIndex) => {
            const mark = hourMarks[hourIndex] || baseMark;
            if (!mark || mark === STATUS.CANCELLED) return;
            if (subj === CANCELLED_KEY || !isTrackedSubject(subj)) return;
            const bucket = accum[subj];
            if (!bucket) return;
            applyMarkToBucket(bucket, mark, 1);
          });
        } else {
          if (!baseMark || baseMark === STATUS.CANCELLED) continue;
          if (!isTrackedSubject(resolved.effectiveSubject)) continue;
          const bucket = accum[resolved.effectiveSubject];
          if (!bucket) continue;
          applyMarkToBucket(bucket, baseMark, resolved.weight);
        }
      }
    }

    let overallAttended = 0;
    let overallTotal = 0;
    let eligibleCount = 0;
    let shortageCount = 0;

    const bySubject = Object.values(accum).map((item) => {
      const guidance = computeGuidance(item.attended, item.total, thresholdPercent);
      overallAttended += item.attended;
      overallTotal += item.total;
      if (guidance.status === 'safe') eligibleCount += 1;
      if (guidance.status === 'shortage') shortageCount += 1;
      return {
        ...item,
        ...guidance,
      };
    });

    const overallGuidance = computeGuidance(overallAttended, overallTotal, thresholdPercent);

    return {
      thresholdPercent,
      subjects: bySubject,
      overall: {
        attended: overallAttended,
        total: overallTotal,
        ...overallGuidance,
        eligibleCount,
        shortageCount,
        trackedCount: bySubject.length,
      },
    };
  }

  function validateImportPayload(payload) {
    if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
      return { valid: false, error: 'Backup file must be a JSON object.' };
    }

    const profile = payload.profile === 'boys' || payload.profile === 'girls'
      ? payload.profile
      : null;

    if (payload.records !== undefined && (typeof payload.records !== 'object' || payload.records === null || Array.isArray(payload.records))) {
      return { valid: false, error: 'Invalid records format in backup file.' };
    }
    if (payload.localSubs !== undefined && (typeof payload.localSubs !== 'object' || payload.localSubs === null || Array.isArray(payload.localSubs))) {
      return { valid: false, error: 'Invalid localSubs format in backup file.' };
    }
    if (payload.offsets !== undefined && (typeof payload.offsets !== 'object' || payload.offsets === null || Array.isArray(payload.offsets))) {
      return { valid: false, error: 'Invalid offsets format in backup file.' };
    }

    const cleanRecords = {};
    for (const [k, v] of Object.entries(payload.records || {})) {
      if (parseSlotKey(k) && VALID_STATUSES.includes(v)) {
        cleanRecords[k] = v;
      }
    }

    const cleanLocalSubs = {};
    for (const [k, v] of Object.entries(payload.localSubs || {})) {
      if (parseSlotKey(k) && v && typeof v === 'object' && typeof v.actualSubject === 'string' && v.actualSubject.trim()) {
        cleanLocalSubs[k] = {
          actualSubject: v.actualSubject.trim(),
          note: typeof v.note === 'string' ? v.note.trim().slice(0, 120) : '',
        };
      }
    }

    const cleanOffsets = {};
    for (const [subj, v] of Object.entries(payload.offsets || {})) {
      if (typeof subj === 'string' && subj.trim() && v && typeof v === 'object') {
        const attended = Math.max(0, Math.floor(Number(v.attended) || 0));
        const total = Math.max(attended, Math.floor(Number(v.total) || 0));
        if (attended > 0 || total > 0) {
          cleanOffsets[subj.trim()] = { attended, total };
        }
      }
    }

    return {
      valid: true,
      data: {
        version: 1,
        profile,
        records: cleanRecords,
        localSubs: cleanLocalSubs,
        offsets: cleanOffsets,
      },
      summary: {
        recordCount: Object.keys(cleanRecords).length,
        localSubCount: Object.keys(cleanLocalSubs).length,
        offsetCount: Object.keys(cleanOffsets).length,
      },
    };
  }

  return {
    EXCLUDED_SUBJECT_KEYS,
    CANCELLED_KEY,
    STATUS,
    VALID_STATUSES,
    THRESHOLDS,
    makeSlotKey,
    parseSlotKey,
    getThresholdForProfile,
    isTrackedSubject,
    getTrackedSubjects,
    normalizeSubArrayToMap,
    getDayNameForDate,
    isWorkingDayDate,
    findSubjectKeyByNameOrKey,
    getExamPeriodsForDate,
    getRawSchedulePeriodsForDate,
    resolvePeriodForDate,
    getPeriodsForDate,
    mergeRemedialsIntoSchedulePeriods,
    computeGuidance,
    computeSubjectStats,
    validateImportPayload,
  };
});
