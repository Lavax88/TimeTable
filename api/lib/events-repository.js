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
  constructor(initialData = { EVENTS: [], HOLIDAYS: [], SETTINGS: {} }) {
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
      return { EVENTS: [], HOLIDAYS: [], SETTINGS: {} };
    }
    const { get } = require('@vercel/edge-config');
    const data = await get('events');
    return {
      EVENTS: (data && data.EVENTS) || [],
      HOLIDAYS: (data && data.HOLIDAYS) || [],
      SETTINGS: (data && data.SETTINGS) || {},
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

    const activeEvents = rawEvents.filter(e => !this.isExpired(e, referenceTime));

    if (pruneExpired && activeEvents.length !== rawEvents.length) {
      try {
        await this.adapter.write({
          EVENTS: activeEvents,
          HOLIDAYS: holidays,
          SETTINGS: settings,
        });
      } catch (err) {
        console.error('EventsRepository auto-prune failed:', err.message || err);
      }
    }

    return {
      EVENTS: activeEvents,
      HOLIDAYS: holidays,
      SETTINGS: settings,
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
        const date = body.holidayDate;
        if (!ScheduleEngine.isValidDateKey(date)) {
          throw new RepositoryError('Holiday date must be in YYYY-MM-DD format.', 400);
        }
        if (!current.HOLIDAYS.includes(date)) {
          current.HOLIDAYS.push(date);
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
      default:
        throw new RepositoryError(`Unknown action: ${action}`, 400);
    }

    const updatedState = {
      EVENTS: current.EVENTS,
      HOLIDAYS: current.HOLIDAYS,
      SETTINGS: current.SETTINGS,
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
