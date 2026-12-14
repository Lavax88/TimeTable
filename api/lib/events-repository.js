/**
 * EventsRepository
 * Deep module encapsulating schedule events, holidays, settings, and expiration logic.
 * Sits at the persistence seam with two adapters:
 * 1. EdgeConfigAdapter (Production)
 * 2. InMemoryAdapter (Tests and offline execution)
 */

const ScheduleEngine = require('../../js/schedule-engine');

class RepositoryError extends Error {
  constructor(message, statusCode = 400) {
    super(message);
    this.name = 'RepositoryError';
    this.statusCode = statusCode;
  }
}

function isExpired(ev, referenceTime = new Date()) {
  return ScheduleEngine.isEventExpired(ev, referenceTime);
}

function normalizeEventInput(raw, existing = null) {
  if (!raw || typeof raw !== 'object') {
    throw new RepositoryError('Invalid event payload.', 400);
  }
  const title = typeof raw.title === 'string' ? raw.title.trim() : '';
  const date = typeof raw.date === 'string' ? raw.date.trim() : '';
  const type = typeof raw.type === 'string' && raw.type.trim()
    ? raw.type.trim()
    : (existing && existing.type) || 'general';

  if (!title || !ScheduleEngine.isValidDateKey(date)) {
    throw new RepositoryError('Event requires a non-empty title and valid YYYY-MM-DD date.', 400);
  }

  const normalized = {
    ...(existing || {}),
    title,
    date,
    type,
  };

  if (raw.time !== undefined && raw.time !== null && String(raw.time).trim() !== '') {
    const timeStr = String(raw.time).trim();
    if (!ScheduleEngine.isValidTimeKey(timeStr)) {
      throw new RepositoryError('Event time must be in HH:MM (24-hour) format.', 400);
    }
    normalized.time = timeStr;
  } else {
    delete normalized.time;
  }

  if (raw.subject && !ScheduleEngine.NO_SUBJECT_EVENT_TYPES.includes(type)) {
    normalized.subject = String(raw.subject).trim();
  } else {
    delete normalized.subject;
  }

  return normalized;
}

function normalizeSubstitutionInput(raw) {
  if (!raw || typeof raw !== 'object') {
    throw new RepositoryError('Invalid substitution payload.', 400);
  }
  const date = typeof raw.date === 'string' ? raw.date.trim() : '';
  const startTime = typeof raw.startTime === 'string' ? raw.startTime.trim() : '';
  const actualSubject = typeof raw.actualSubject === 'string' ? raw.actualSubject.trim() : '';
  const hourSubjects = Array.isArray(raw.hourSubjects)
    ? raw.hourSubjects.map(s => (typeof s === 'string' ? s.trim() : '')).filter(Boolean)
    : null;
  const note = typeof raw.note === 'string' ? raw.note.trim().slice(0, 120) : '';

  if (!ScheduleEngine.isValidDateKey(date)) {
    throw new RepositoryError('Substitution date must be in YYYY-MM-DD format.', 400);
  }
  if (!ScheduleEngine.isValidTimeKey(startTime)) {
    throw new RepositoryError('Substitution startTime must be in HH:MM (24-hour) format.', 400);
  }
  if (!actualSubject && (!hourSubjects || hourSubjects.length === 0)) {
    throw new RepositoryError('Substitution requires an actualSubject (or hourSubjects / CANCELLED).', 400);
  }

  const out = {
    date,
    startTime,
    actualSubject: actualSubject || hourSubjects[0],
  };
  if (hourSubjects && hourSubjects.length > 0) out.hourSubjects = hourSubjects;
  if (note) out.note = note;
  return out;
}

function normalizeRemedialInput(raw) {
  if (!raw || typeof raw !== 'object') {
    throw new RepositoryError('Invalid remedial payload.', 400);
  }
  const date = typeof raw.date === 'string' ? raw.date.trim() : '';
  const startTime = typeof raw.startTime === 'string' && raw.startTime.trim() ? raw.startTime.trim() : '14:30';
  const endTime = typeof raw.endTime === 'string' && raw.endTime.trim() ? raw.endTime.trim() : '15:30';
  const subject = typeof raw.subject === 'string' ? raw.subject.trim() : '';
  const note = typeof raw.note === 'string' ? raw.note.trim().slice(0, 120) : '';
  const weightRaw = raw.weight !== undefined ? Number(raw.weight) : 1;
  const weight = Number.isInteger(weightRaw) && weightRaw > 0 ? weightRaw : 1;

  if (!ScheduleEngine.isValidDateKey(date)) {
    throw new RepositoryError('Remedial date must be in YYYY-MM-DD format.', 400);
  }
  if (!ScheduleEngine.isValidTimeKey(startTime) || !ScheduleEngine.isValidTimeKey(endTime)) {
    throw new RepositoryError('Remedial startTime and endTime must be in HH:MM (24-hour) format.', 400);
  }
  if (ScheduleEngine.minutesOf(endTime) <= ScheduleEngine.minutesOf(startTime)) {
    throw new RepositoryError('Remedial endTime must be after startTime.', 400);
  }
  if (!subject) {
    throw new RepositoryError('Remedial requires a subject.', 400);
  }

  const out = { date, startTime, endTime, subject, weight };
  if (note) out.note = note;
  return out;
}

function findEventIndex(events, { targetTitle, targetDate, targetSubject }) {
  if (targetSubject !== undefined && targetSubject !== '') {
    const idx = events.findIndex(
      e => e.title === targetTitle && e.date === targetDate && e.subject === targetSubject
    );
    if (idx !== -1) return idx;
  }
  return events.findIndex(e => e.title === targetTitle && e.date === targetDate);
}

class InMemoryAdapter {
  constructor(initialData = { EVENTS: [], HOLIDAYS: [], SETTINGS: {}, SUBSTITUTIONS: [], REMEDIALS: [] }) {
    this.data = JSON.parse(JSON.stringify(initialData));
  }

  async read() {
    return JSON.parse(JSON.stringify(this.data));
  }

  async write(payload) {
    this.data = JSON.parse(JSON.stringify(payload));
    return true;
  }
}

class EdgeConfigAdapter {
  constructor(options = {}) {
    this.edgeConfigEnv = options.edgeConfigEnv || process.env.EDGE_CONFIG;
    this.edgeConfigId = options.edgeConfigId || process.env.EDGE_CONFIG_ID;
    this.vercelApiToken = options.vercelApiToken || process.env.VERCEL_API_TOKEN;
  }

  async read() {
    if (!this.edgeConfigEnv) {
      return { EVENTS: [], HOLIDAYS: [], SETTINGS: {}, SUBSTITUTIONS: [], REMEDIALS: [] };
    }
    const { get } = require('@vercel/edge-config');
    const data = await get('events');
    return {
      EVENTS: (data && data.EVENTS) || [],
      HOLIDAYS: (data && data.HOLIDAYS) || [],
      SETTINGS: (data && data.SETTINGS) || {},
      SUBSTITUTIONS: (data && data.SUBSTITUTIONS) || [],
      REMEDIALS: (data && data.REMEDIALS) || [],
    };
  }

  async write(payload) {
    if (!this.edgeConfigId) throw new Error('EDGE_CONFIG_ID env var is not set');
    if (!this.vercelApiToken) throw new Error('VERCEL_API_TOKEN env var is not set');

    const url = `https://api.vercel.com/v1/edge-config/${this.edgeConfigId}/items`;
    const body = {
      items: [
        {
          operation: 'upsert',
          key: 'events',
          value: payload,
        },
      ],
    };

    const res = await fetch(url, {
      method: 'PATCH',
      headers: {
        Authorization: `Bearer ${this.vercelApiToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(body),
    });

    if (!res.ok) {
      const text = await res.text();
      throw new Error(`Edge Config write failed (${res.status}): ${text}`);
    }
    return true;
  }
}

class EventsRepository {
  constructor(adapter) {
    this.adapter = adapter || new EdgeConfigAdapter();
  }

  isExpired(ev, referenceTime = new Date()) {
    return isExpired(ev, referenceTime);
  }

  /**
   * Retrieves active events, holidays, and settings.
   * Awaits auto-pruning write when expired events are removed.
   */
  async getData({ pruneExpired = true, referenceTime = new Date() } = {}) {
    const data = await this.adapter.read();
    const rawEvents = data.EVENTS || [];
    const holidays = data.HOLIDAYS || [];
    const settings = data.SETTINGS || {};
    const substitutions = data.SUBSTITUTIONS || [];
    const remedials = data.REMEDIALS || [];

    const activeEvents = rawEvents.filter(e => !this.isExpired(e, referenceTime));

    if (pruneExpired && activeEvents.length !== rawEvents.length) {
      try {
        await this.adapter.write({
          EVENTS: activeEvents,
          HOLIDAYS: holidays,
          SETTINGS: settings,
          SUBSTITUTIONS: substitutions,
          REMEDIALS: remedials,
        });
      } catch (err) {
        console.error('EventsRepository auto-prune failed:', err.message || err);
      }
    }

    return {
      EVENTS: activeEvents,
      HOLIDAYS: holidays,
      SETTINGS: settings,
      SUBSTITUTIONS: substitutions,
      REMEDIALS: remedials,
    };
  }

  /**
   * Applies an admin command mutation and persists the updated state.
   */
  async applyMutation(action, body = {}, referenceTime = new Date()) {
    const current = await this.adapter.read();
    current.EVENTS = (current.EVENTS || []).filter(e => !this.isExpired(e, referenceTime));
    current.HOLIDAYS = current.HOLIDAYS || [];
    current.SETTINGS = current.SETTINGS || {};
    current.SUBSTITUTIONS = Array.isArray(current.SUBSTITUTIONS) ? current.SUBSTITUTIONS : [];
    current.REMEDIALS = Array.isArray(current.REMEDIALS) ? current.REMEDIALS : [];

    switch (action) {
      case 'add': {
        const newEvents = body.events;
        if (!Array.isArray(newEvents) || newEvents.length === 0) {
          throw new RepositoryError('Missing events array to add.', 400);
        }
        const normalized = newEvents.map(ev => normalizeEventInput(ev));
        current.EVENTS.push(...normalized);
        break;
      }
      case 'edit': {
        const { targetTitle, targetDate, targetSubject, updatedEvent } = body;
        if (!updatedEvent || !updatedEvent.title || !updatedEvent.date) {
          throw new RepositoryError('Missing title or date for updated event.', 400);
        }
        const idx = findEventIndex(current.EVENTS, { targetTitle, targetDate, targetSubject });
        if (idx === -1) {
          throw new RepositoryError('Original event not found to edit.', 404);
        }
        current.EVENTS[idx] = normalizeEventInput(updatedEvent, current.EVENTS[idx]);
        break;
      }
      case 'delete': {
        const { targetTitle, targetDate, targetSubject } = body;
        const idx = findEventIndex(current.EVENTS, { targetTitle, targetDate, targetSubject });
        if (idx !== -1) {
          current.EVENTS.splice(idx, 1);
        }
        break;
      }
      case 'delete_multiple': {
        const targets = Array.isArray(body.targets) ? body.targets : [];
        current.EVENTS = current.EVENTS.filter(e => {
          return !targets.some(
            t => t.title === e.title && t.date === e.date && (t.subject === undefined || t.subject === e.subject)
          );
        });
        break;
      }
      case 'delete_series': {
        const targetTitle = body.targetTitle;
        current.EVENTS = current.EVENTS.filter(e => e.title !== targetTitle);
        break;
      }
      case 'clear_all': {
        current.EVENTS = [];
        break;
      }
      case 'add_holiday': {
        const startDate = body.fromDate || body.holidayDate;
        const endDate = body.toDate || body.holidayEndDate || startDate;
        if (!ScheduleEngine.isValidDateKey(startDate) || !ScheduleEngine.isValidDateKey(endDate)) {
          throw new RepositoryError('Holiday date must be in YYYY-MM-DD format.', 400);
        }
        const startD = ScheduleEngine.toLocalDate(startDate, 12, 0, 0);
        const endD = ScheduleEngine.toLocalDate(endDate, 12, 0, 0);
        if (!startD || !endD || endD.getTime() < startD.getTime()) {
          throw new RepositoryError('Holiday end date must be on or after start date.', 400);
        }
        const dayDiff = Math.round((endD.getTime() - startD.getTime()) / 86400000);
        if (dayDiff > 90) {
          throw new RepositoryError('Holiday range cannot exceed 90 days at once.', 400);
        }
        for (let i = 0; i <= dayDiff; i++) {
          const cur = new Date(startD);
          cur.setDate(startD.getDate() + i);
          const key = ScheduleEngine.formatDateKey(cur);
          if (key && !current.HOLIDAYS.includes(key)) {
            current.HOLIDAYS.push(key);
          }
        }
        break;
      }
      case 'remove_holiday': {
        const date = body.holidayDate;
        if (!ScheduleEngine.isValidDateKey(date)) {
          throw new RepositoryError('Holiday date must be in YYYY-MM-DD format.', 400);
        }
        current.HOLIDAYS = current.HOLIDAYS.filter(d => d !== date);
        break;
      }
      case 'update_settings': {
        const incoming = body.settings || {};
        const nextSettings = { ...current.SETTINGS };
        if (Object.prototype.hasOwnProperty.call(incoming, 'forceExamMode')) {
          nextSettings.forceExamMode = Boolean(incoming.forceExamMode);
        }
        current.SETTINGS = nextSettings;
        break;
      }
      case 'upsert_substitution': {
        const sub = normalizeSubstitutionInput(body.substitution || body);
        const idx = current.SUBSTITUTIONS.findIndex(
          s => s.date === sub.date && s.startTime === sub.startTime
        );
        if (idx !== -1) {
          current.SUBSTITUTIONS[idx] = sub;
        } else {
          current.SUBSTITUTIONS.push(sub);
        }
        break;
      }
      case 'delete_substitution': {
        const date = typeof body.date === 'string' ? body.date.trim() : '';
        const startTime = typeof body.startTime === 'string' ? body.startTime.trim() : '';
        if (!ScheduleEngine.isValidDateKey(date) || !ScheduleEngine.isValidTimeKey(startTime)) {
          throw new RepositoryError('delete_substitution requires valid date (YYYY-MM-DD) and startTime (HH:MM).', 400);
        }
        current.SUBSTITUTIONS = current.SUBSTITUTIONS.filter(
          s => !(s.date === date && s.startTime === startTime)
        );
        break;
      }
      case 'upsert_remedial': {
        const rem = normalizeRemedialInput(body.remedial || body);
        const idx = current.REMEDIALS.findIndex(
          r => r.date === rem.date && r.startTime === rem.startTime
        );
        if (idx !== -1) {
          current.REMEDIALS[idx] = rem;
        } else {
          current.REMEDIALS.push(rem);
        }
        break;
      }
      case 'delete_remedial': {
        const date = typeof body.date === 'string' ? body.date.trim() : '';
        const startTime = typeof body.startTime === 'string' ? body.startTime.trim() : '';
        if (!ScheduleEngine.isValidDateKey(date) || !ScheduleEngine.isValidTimeKey(startTime)) {
          throw new RepositoryError('delete_remedial requires valid date (YYYY-MM-DD) and startTime (HH:MM).', 400);
        }
        current.REMEDIALS = current.REMEDIALS.filter(
          r => !(r.date === date && r.startTime === startTime)
        );
        break;
      }
      default:
        throw new RepositoryError(`Unknown action: ${action}`, 400);
    }

    const updatedState = {
      EVENTS: current.EVENTS,
      HOLIDAYS: current.HOLIDAYS,
      SETTINGS: current.SETTINGS,
      SUBSTITUTIONS: current.SUBSTITUTIONS,
      REMEDIALS: current.REMEDIALS,
    };

    await this.adapter.write(updatedState);

    return { success: true, data: updatedState };
  }
}

module.exports = {
  EventsRepository,
  EdgeConfigAdapter,
  InMemoryAdapter,
  RepositoryError,
  isExpired,
};
