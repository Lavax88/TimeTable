/* ---------- Timetable Application ---------- */
const {
  DAY_NAMES,
  WEEK_DAYS,
  EVENT_TYPE_CARD_LABELS,
  EVENT_TYPE_SHORT_LABELS,
  fmt,
  minutesOf,
  minsToLabel,
  withBreaks,
  formatDateKey,
  formatTimeKey,
  toLocalDate,
  isValidTimeKey,
  isHolidayDate,
  isClassDay,
  getHolidayBannerInfo,
  getDateForWeekDay,
  getSaturdayBannerInfo,
  getWeekRange,
  getPeriodState,
  isEventExpired,
  getEventTargetTimestamp,
  compareEventsChronologically,
  isExamModeActive,
  getUrgentEvents,
  getDayTimelineState,
} = window.ScheduleEngine;

const { M3Shell, ClientStore, SwipeNavigator } = window;
const IS_DEV = M3Shell.isDevEnvironment();

let _ACCENT = null;
let _SUBJECTS = null;
let _SUBJECT_BY_NAME = new Map();
let _SCHEDULE = null;
let _events = [];
let _holidays = [];
let _settings = {};
let _substitutions = [];
let _remedials = [];
let _lastCheckedDate = new Date().toDateString();
let _lastBadgeMinute = -1;
let _onHolidaysUpdated = null;
let _taskFilter = 'all';

function getDevNow() {
  if (!IS_DEV) return new Date();
  return ClientStore.getDevTestDate() || new Date();
}

function escapeHtml(str) {
  if (str === null || str === undefined) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function getDividers(count) {
  const n = count || 1;
  const out = [];
  for (let i = 0; i < n - 1; i++) {
    out.push(Math.round((((i + 1) / n) * 100) * 100) / 100);
  }
  return out;
}

function formatSubjectSubLine(subjData) {
  if (!subjData) return '';
  if (Array.isArray(subjData.subLines)) {
    return subjData.subLines.map(escapeHtml).join('<br>');
  }
  return escapeHtml(subjData.subLine || '');
}

function formatShortDate(dateStr) {
  const local = toLocalDate(dateStr);
  if (!local) return escapeHtml(dateStr);
  return local.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
}

function getSubjectEntry(subjectName) {
  if (!subjectName) return null;
  const raw = String(subjectName).trim();
  if (!raw) return null;
  if (_SUBJECT_BY_NAME.has(raw)) return _SUBJECT_BY_NAME.get(raw);
  if (_SUBJECTS && _SUBJECTS[raw]) return { key: raw, details: _SUBJECTS[raw] };
  const lower = raw.toLowerCase();
  for (const [key, details] of Object.entries(_SUBJECTS || {})) {
    if (
      key.toLowerCase() === lower ||
      (details && details.name && details.name.toLowerCase() === lower) ||
      (details && details.chipLabel && details.chipLabel.toLowerCase() === lower)
    ) {
      return { key, details };
    }
  }
  return null;
}

function toggleEventComplete(ev) {
  ClientStore.toggleEventCompleted(ev);
  renderEvents();
}

function createEventCard(ev, { showExamDetails = true } = {}) {
  const showDetails = ev.type !== 'exam' || showExamDetails;
  const item = document.createElement('m3e-list-item');
  item.className = 'card event-card' + (showDetails ? ' now' : '');

  const subjEntry = getSubjectEntry(ev.subject);
  const accent = (subjEntry && _ACCENT && _ACCENT[subjEntry.details.accentKey])
    || (_ACCENT && _ACCENT.ACT)
    || ['var(--act)', 'var(--act-soft)'];
  item.style.setProperty('--card-accent', accent[0]);

  item.dataset.eventDate = ev.date;
  item.dataset.eventType = ev.type;
  if (ev.time && isValidTimeKey(ev.time)) {
    item.dataset.eventTime = ev.time;
  }
  if (subjEntry) {
    item.dataset.eventSubjectKey = subjEntry.key;
  }

  const dateStr = formatShortDate(ev.date);
  const tagLabel = EVENT_TYPE_CARD_LABELS[ev.type] || 'Event';
  const completedLabels = {
    exam: 'Completed Exam',
    test: 'Completed Class Test',
    deadline: 'Completed Assignment',
    general: 'Completed Event',
    reminder: 'Completed Reminder',
  };
  const canComplete = ev.type !== 'exam';
  const completed = canComplete && ClientStore.isEventCompleted(ev);
  if (completed) item.classList.add('is-completed');

  const displayTag = completed ? (completedLabels[ev.type] || tagLabel) : tagLabel;
  const shortLabel = EVENT_TYPE_SHORT_LABELS[ev.type] || (ev.type || '').toUpperCase();
  const timeBadge = ev.time && isValidTimeKey(ev.time) ? ` · ${fmt(ev.time)}` : '';

  const subjLabel = subjEntry ? subjEntry.details.chipLabel : '';
  const displayTitle = (ev.type === 'exam' && ev.subject) ? ev.subject : ev.title;
  let mainHeading = displayTitle || '';
  if (subjLabel && !mainHeading.includes(`(${subjLabel})`) && mainHeading !== subjLabel) {
    mainHeading += ` (${subjLabel})`;
  }

  const completeBtnHtml = canComplete
    ? (completed
        ? '<m3e-button slot="trailing" class="complete-btn completed" variant="tonal" aria-label="Undo completion"><span class="material-symbols-outlined" style="font-size:16px;margin-right:4px;">undo</span>Undo</m3e-button>'
        : '<m3e-button slot="trailing" class="complete-btn" variant="outlined" aria-label="Mark as completed"><span class="material-symbols-outlined" style="font-size:16px;margin-right:4px;">check</span>Done</m3e-button>')
    : '';

  const overlineHtml = showDetails
    ? `<span slot="overline" class="now-tag" style="background:${accent[0]}">${escapeHtml(displayTag + timeBadge)}</span>`
    : '';
  const supportingHtml = showDetails
    ? `<div slot="supporting-text">
      <div class="progress-wrap">
        <m3e-linear-progress-indicator class="m3-event-progress" variant="wavy" value="0" max="100"></m3e-linear-progress-indicator>
        <span class="progress-remaining num"></span>
      </div>
    </div>`
    : (ev.title && ev.title !== displayTitle
        ? `<span slot="supporting-text">${escapeHtml(ev.title + timeBadge)}</span>`
        : (timeBadge ? `<span slot="supporting-text">${escapeHtml(fmt(ev.time))}</span>` : ''));

  item.innerHTML = `
    <div slot="leading" class="seg-leading">
      <span class="seg-accent" style="background:${accent[0]}"></span>
      <div class="seg-time num">
        <span>${dateStr}</span>
        <span>${escapeHtml(shortLabel)}</span>
      </div>
    </div>
    ${overlineHtml}
    <span class="subj-name">${escapeHtml(mainHeading)}</span>
    ${supportingHtml}
    ${completeBtnHtml}
  `;

  if (canComplete) {
    const btn = item.querySelector('.complete-btn');
    if (btn) {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        toggleEventComplete(ev);
      });
    }
  }
  return item;
}

function injectCalendarBadges() {
  document.querySelectorAll('.event-calendar-badge').forEach(el => el.remove());

  const now = getDevNow();
  const nowMinutes = now.getHours() * 60 + now.getMinutes();
  _lastBadgeMinute = nowMinutes;
  const nowDayName = DAY_NAMES[now.getDay()];
  const { monday, nextMonday } = getWeekRange(now);

  if (!_events || !_events.length) return;

  _events.filter(ev => !isEventExpired(ev, now)).forEach((ev) => {
    const subjEntry = getSubjectEntry(ev.subject);
    if (!subjEntry) return;
    const evDate = toLocalDate(ev.date);
    if (!evDate || evDate < monday || evDate >= nextMonday) return;

    const evDayName = DAY_NAMES[evDate.getDay()];
    const panel = document.querySelector(`.day-panel[data-day="${evDayName}"]`);
    if (!panel) return;

    const cards = panel.querySelectorAll(`.card[data-subject-key="${subjEntry.key}"]`);
    if (!cards.length) return;

    const shortLabel = EVENT_TYPE_SHORT_LABELS[ev.type] || (ev.type || '').toUpperCase();
    const accent = (_ACCENT && _ACCENT[subjEntry.details.accentKey])
      || (_ACCENT && _ACCENT.ACT)
      || null;

    cards.forEach((card) => {
      if (evDayName === nowDayName) {
        const endMin = Number(card.dataset.endMin);
        if (endMin && nowMinutes >= endMin) return;
      }
      const badge = document.createElement('div');
      badge.className = 'event-calendar-badge';
      if (accent) {
        badge.style.setProperty('--badge-accent', accent[0]);
        badge.style.setProperty('--badge-soft', accent[1]);
      }
      badge.textContent = `${shortLabel}: ${ev.title}`;
      const subEl = card.querySelector('.subj-sub');
      if (subEl) subEl.after(badge);
    });
  });
}

async function loadEvents() {
  try {
    const res = await fetch('/api/events', { cache: 'no-store' });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    _events = data.EVENTS || [];
    _holidays = data.HOLIDAYS || [];
    _settings = data.SETTINGS || {};
    _substitutions = Array.isArray(data.SUBSTITUTIONS) ? data.SUBSTITUTIONS : [];
    _remedials = Array.isArray(data.REMEDIALS) ? data.REMEDIALS : [];
  } catch (e) {
    console.error('Failed to load events:', e);
    _events = [];
    _holidays = [];
    _settings = {};
    _substitutions = [];
    _remedials = [];
  }
  const detail = {
    subjects: _SUBJECTS,
    schedule: _SCHEDULE,
    accent: _ACCENT,
    events: _events,
    holidays: _holidays,
    substitutions: _substitutions,
    remedials: _remedials,
  };
  window.__timetableData = detail;
  window.dispatchEvent(new CustomEvent('timetable:data', { detail }));
  renderEvents();
  checkExamMode();
  if (typeof _onHolidaysUpdated === 'function') _onHolidaysUpdated();
}

function getFilteredEvents() {
  const now = getDevNow();
  const upcoming = _events
    .filter(ev => !isEventExpired(ev, now))
    .sort(compareEventsChronologically);
  return {
    upcoming,
    exams: upcoming.filter(e => e.type === 'exam'),
    deadlines: upcoming.filter(e => e.type !== 'exam'),
  };
}

function renderUrgentTasksStrip(upcoming) {
  const strip = document.getElementById('urgentTasksStrip');
  if (!strip) return;

  const urgent = getUrgentEvents(upcoming, getDevNow(), 48)
    .filter(ev => !ClientStore.isEventCompleted(ev));

  if (urgent.length === 0) {
    strip.style.display = 'none';
    return;
  }

  const titleEl = document.getElementById('urgentStripTitle');
  const detailEl = document.getElementById('urgentStripDetail');
  const first = urgent[0];
  const dateLabel = formatShortDate(first.date);

  if (titleEl) {
    titleEl.textContent = `${urgent.length} urgent ${urgent.length === 1 ? 'task' : 'tasks'} due within 48h`;
  }
  if (detailEl) {
    const more = urgent.length > 1 ? ` (+${urgent.length - 1} more)` : '';
    detailEl.textContent = `${first.title} · ${dateLabel}${more}`;
  }
  strip.style.display = '';
}

function updateNavTasksBadge(upcoming) {
  const activeCount = upcoming.filter(ev => !(ev.type !== 'exam' && ClientStore.isEventCompleted(ev))).length;
  const label = activeCount > 99 ? '99+' : String(activeCount);
  document.querySelectorAll('.nav-tasks-badge').forEach((badge) => {
    if (activeCount > 0) {
      badge.textContent = label;
      badge.hidden = false;
      badge.setAttribute('aria-label', `${activeCount} active ${activeCount === 1 ? 'task' : 'tasks'}`);
    } else {
      badge.textContent = '';
      badge.hidden = true;
      badge.removeAttribute('aria-label');
    }
  });
}

function renderEvents() {
  const { upcoming } = getFilteredEvents();
  updateNavTasksBadge(upcoming);
  renderUrgentTasksStrip(upcoming);

  const container = document.getElementById('upcomingTasks');
  if (!container) return;

  container.innerHTML = '';
  const firstExam = upcoming.find(e => e.type === 'exam') || null;
  const filtered = upcoming.filter((ev) => {
    const done = ev.type !== 'exam' && ClientStore.isEventCompleted(ev);
    if (_taskFilter === 'done') return done;
    if (_taskFilter === 'tests') return ev.type === 'exam' || ev.type === 'test';
    if (_taskFilter === 'deadlines') return ev.type === 'deadline' || ev.type === 'reminder' || ev.type === 'general';
    return true;
  });

  if (filtered.length === 0) {
    const emptyMsg = _taskFilter === 'done'
      ? 'No completed tasks yet.'
      : 'No upcoming tasks in this category.';
    container.innerHTML = `<div class="free-note">${emptyMsg}</div>`;
    return;
  }

  const segList = document.createElement('m3e-list');
  segList.setAttribute('variant', 'segmented');
  segList.className = 'day-segmented-list tasks-segmented-list';
  filtered.forEach(ev => segList.appendChild(createEventCard(ev, { showExamDetails: ev === firstExam })));
  container.appendChild(segList);
}

(function initTaskFilters() {
  const filterWrap = document.getElementById('taskFilterChips');
  if (!filterWrap) return;
  filterWrap.addEventListener('change', () => {
    const chips = Array.from(filterWrap.querySelectorAll('m3e-filter-chip'));
    let selectedChip = (Array.isArray(filterWrap.selected) && filterWrap.selected[0])
      || chips.find(chip => chip.selected);
    if (!selectedChip) {
      const allChip = filterWrap.querySelector('m3e-filter-chip[data-filter="all"]');
      if (allChip) allChip.selected = true;
      selectedChip = allChip;
    }
    _taskFilter = (selectedChip && (selectedChip.dataset.filter || selectedChip.value)) || 'all';
    renderEvents();
  });
})();

const urgentViewTasksBtn = document.getElementById('urgentViewTasksBtn');
if (urgentViewTasksBtn) {
  urgentViewTasksBtn.addEventListener('click', () => {
    M3Shell.setView('tasks');
  });
}

async function initTimetableApp() {
  try {
    let data = null;
    try {
      const response = await fetch('/data.json');
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      data = await response.json();
      ClientStore.setCachedTimetableData(data);
    } catch (_) {
      data = ClientStore.getCachedTimetableData();
    }

    if (!data) {
      throw new Error('Schedule data unavailable offline.');
    }

    _ACCENT = data.ACCENT;
    _SUBJECTS = data.SUBJECTS;
    _SCHEDULE = data.SCHEDULE;
    _SUBJECT_BY_NAME = new Map();
    for (const [key, details] of Object.entries(_SUBJECTS || {})) {
      if (details && details.name) {
        _SUBJECT_BY_NAME.set(details.name, { key, details });
      }
    }

    const now = getDevNow();
    const nowDayName = DAY_NAMES[now.getDay()];
    const nowMinutes = now.getHours() * 60 + now.getMinutes();

    const tabsEl = document.getElementById('tabs');
    tabsEl.innerHTML = '';
    const panelsEl = document.getElementById('panels');
    panelsEl.innerHTML = '';
    const panelsTrack = document.createElement('div');
    panelsTrack.className = 'panels-track';
    panelsEl.appendChild(panelsTrack);

    function buildPeriodListForDay(day, nowDate) {
      const classDay = isClassDay(day, nowDate, _holidays);
      const nowMinutes = nowDate.getHours() * 60 + nowDate.getMinutes();
      const panelDateObj = getDateForWeekDay(day, nowDate);
      const panelDateKey = panelDateObj ? formatDateKey(panelDateObj) : '';
      const dayRemedials = panelDateKey ? _remedials.filter(r => r && r.date === panelDateKey) : [];
      const basePeriods = _SCHEDULE[day] || [];
      const rawPeriods = (window.AttendanceEngine && dayRemedials.length > 0)
        ? window.AttendanceEngine.mergeRemedialsIntoSchedulePeriods(basePeriods, dayRemedials)
        : basePeriods;
      if (!rawPeriods || rawPeriods.length === 0) {
        return null;
      }

      const periods = withBreaks(rawPeriods);
      const segList = document.createElement('m3e-list');
      segList.setAttribute('variant', 'segmented');
      segList.className = 'day-segmented-list';

      periods.forEach((p) => {
        const [start, end, key, note, subCount] = p;

        if (key === 'BREAK') {
          const isBreakNow = classDay && nowMinutes >= minutesOf(start) && nowMinutes < minutesOf(end);
          const item = document.createElement('m3e-list-item');
          item.className = 'card break' + (isBreakNow ? ' now' : '');
          item.dataset.startMin = minutesOf(start);
          item.dataset.endMin = minutesOf(end);
          item.innerHTML = `
            <div slot="leading" class="seg-leading">
              <span class="seg-accent" style="background:var(--md-sys-color-outline-variant)"></span>
              <div class="seg-time num">
                <span>${fmt(start)}</span>
                <span>${fmt(end)}</span>
              </div>
            </div>
            ${isBreakNow ? '<span slot="overline" class="now-tag break-now-tag">Ongoing break</span>' : ''}
            <span class="subj-name">Break</span>
            <div slot="supporting-text">
              <span class="subj-sub">${escapeHtml(note)} free</span>
              ${isBreakNow ? '<div class="progress-wrap"><m3e-linear-progress-indicator class="m3-period-progress" variant="wavy" value="0" max="100"></m3e-linear-progress-indicator><span class="progress-remaining num"></span></div>' : ''}
            </div>
          `;
          segList.appendChild(item);
          return;
        }

        const subjData = _SUBJECTS[key];
        if (!subjData) return;
        const accent = _ACCENT[subjData.accentKey];
        const extraNote = note || '';
        const isRemedial = Boolean(p[5]);
        const isNow = classDay && nowMinutes >= minutesOf(start) && nowMinutes < minutesOf(end);
        const dividerCount = subCount > 1 ? subCount : 1;
        const dividersHtml = getDividers(dividerCount).map(pos =>
          `<div class="progress-divider" data-pos="${pos}" style="left:${pos}%"></div>`
        ).join('');

        const item = document.createElement('m3e-list-item');
        item.className = 'card' + (isNow ? ' now' : '');
        item.style.setProperty('--card-accent', accent[0]);
        item.dataset.startMin = minutesOf(start);
        item.dataset.endMin = minutesOf(end);
        item.dataset.subjectKey = key;
        item.dataset.dividerCount = dividerCount;

        item.innerHTML = `
          <div slot="leading" class="seg-leading">
            <span class="seg-accent" style="background:${accent[0]}"></span>
            <div class="seg-time num">
              <span>${fmt(start)}</span>
              <span>${fmt(end)}</span>
            </div>
          </div>
          ${isNow ? '<span slot="overline" class="now-tag">Ongoing lecture</span>' : (isRemedial ? '<span slot="overline" class="remedial-tag">Remedial</span>' : '')}
          <span class="subj-name">${escapeHtml(subjData.name)}${extraNote ? ` <span class="subj-note">(${escapeHtml(extraNote)})</span>` : ''}</span>
          <div slot="supporting-text">
            <span class="subj-sub">${formatSubjectSubLine(subjData)}</span>
            ${isNow ? `<div class="progress-wrap"><div class="progress-track-wrap">${dividersHtml}<m3e-linear-progress-indicator class="m3-period-progress" variant="wavy" value="0" max="100"></m3e-linear-progress-indicator></div><span class="progress-remaining num"></span></div>` : ''}
          </div>
          <span slot="trailing" class="subj-badge" style="--chip-accent:${accent[0]}; --chip-soft:${accent[1]};">${escapeHtml(subjData.chipLabel)}</span>
        `;
        segList.appendChild(item);
      });
      return segList;
    }

    function syncRemedialPeriods() {
      const refNow = getDevNow();
      WEEK_DAYS.forEach((day) => {
        const panel = panelsTrack.querySelector(`.day-panel[data-day="${day}"]`);
        if (!panel) return;
        const oldList = panel.querySelector('.day-segmented-list');
        const oldFree = panel.querySelector('.free-note');
        const nextList = buildPeriodListForDay(day, refNow);
        if (oldList) oldList.remove();
        if (oldFree) oldFree.remove();
        if (nextList) {
          panel.appendChild(nextList);
        } else {
          panel.insertAdjacentHTML('beforeend', '<div class="free-note">No classes scheduled.</div>');
        }
      });
    }

    WEEK_DAYS.forEach((day) => {
      const isToday = day === nowDayName;

      const btn = document.createElement('m3e-button');
      btn.setAttribute('variant', 'tonal');
      btn.setAttribute('toggle', '');
      btn.className = 'tab' + (isToday ? ' today' : '');
      btn.dataset.day = day;
      btn.setAttribute('aria-label', day);
      btn.textContent = day.slice(0, 3);

      btn.addEventListener('beforeinput', (e) => {
        if (btn.classList.contains('active')) e.preventDefault();
      });
      btn.addEventListener('click', () => selectDay(day));
      tabsEl.appendChild(btn);

      const panel = document.createElement('div');
      panel.className = 'day-panel';
      panel.dataset.day = day;

      if (day === 'Saturday') {
        const bannerInfo = getSaturdayBannerInfo(now);
        const banner = document.createElement('m3e-callout');
        banner.className = bannerInfo.variant === 'success' ? 'caution-banner success' : 'caution-banner';
        banner.setAttribute('variant', 'secondary');
        banner.innerHTML = `<m3e-icon slot="icon" name="info"></m3e-icon><span>${escapeHtml(bannerInfo.message)}</span>`;
        panel.appendChild(banner);
      }

      const segList = buildPeriodListForDay(day, now);
      if (segList) {
        panel.appendChild(segList);
      } else {
        panel.insertAdjacentHTML('beforeend', '<div class="free-note">No classes scheduled.</div>');
      }
      panelsTrack.appendChild(panel);
    });

    let currentDay = null;
    let animTimer = null;
    let breakTimetableVisible = false;

    function updateContainerHeight(animate = false, durationMs = 240) {
      const idx = WEEK_DAYS.indexOf(currentDay);
      if (idx === -1) return;
      const activePanel = panelsTrack.children[idx];
      if (!activePanel) return;
      const h = activePanel.offsetHeight;
      if (h > 0) {
        panelsEl.style.transition = animate
          ? `height ${durationMs}ms cubic-bezier(0.25, 1, 0.5, 1)`
          : 'none';
        panelsEl.style.height = h + 'px';
      }
    }

    function selectDay(day, animate = true) {
      if (!day) return;
      const targetIdx = WEEK_DAYS.indexOf(day);
      if (targetIdx === -1) return;

      currentDay = day;

      const allTabs = tabsEl.querySelectorAll('m3e-button.tab');
      allTabs.forEach((t, i) => {
        const isActive = i === targetIdx;
        t.classList.toggle('active', isActive);
        t.toggleAttribute('selected', isActive);
        if ('selected' in t) t.selected = isActive;
      });

      const activeTab = allTabs[targetIdx];
      if (activeTab && typeof activeTab.scrollIntoView === 'function') {
        activeTab.scrollIntoView({
          behavior: animate ? 'smooth' : 'auto',
          inline: 'nearest',
          block: 'nearest',
        });
      }

      Array.from(panelsTrack.children).forEach((p, i) => {
        p.classList.toggle('active', i === targetIdx);
      });

      const durationMs = animate ? 240 : 0;
      const easing = 'cubic-bezier(0.25, 1, 0.5, 1)';

      if (animTimer) {
        clearTimeout(animTimer);
        animTimer = null;
      }

      if (animate) {
        panelsTrack.classList.add('swiping');
        panelsTrack.style.transition = `transform ${durationMs}ms ${easing}`;
        updateContainerHeight(true, durationMs);
      } else {
        panelsTrack.style.transition = 'none';
        updateContainerHeight(false);
      }

      panelsTrack.style.transform = `translateX(calc(-${targetIdx * 100}% - ${targetIdx * 16}px))`;

      if (animate) {
        animTimer = setTimeout(() => {
          panelsTrack.style.transition = 'none';
          panelsEl.style.transition = 'none';
          updateContainerHeight(false);
          panelsTrack.classList.remove('swiping');
          animTimer = null;
        }, durationMs + 20);
      }
    }

    window.addEventListener('resize', () => updateContainerHeight(false));

    if (typeof ResizeObserver === 'function') {
      let resizeRaf = 0;
      const panelResizeObserver = new ResizeObserver((entries) => {
        if (animTimer) return;
        const idx = WEEK_DAYS.indexOf(currentDay);
        if (idx === -1) return;
        const activePanel = panelsTrack.children[idx];
        if (!activePanel) return;
        if (entries.some((entry) => entry.target === activePanel)) {
          if (resizeRaf) cancelAnimationFrame(resizeRaf);
          resizeRaf = requestAnimationFrame(() => {
            resizeRaf = 0;
            if (!animTimer) updateContainerHeight(false);
          });
        }
      });
      panelsTrack.querySelectorAll('.day-panel').forEach((panel) => {
        panelResizeObserver.observe(panel);
      });
    }

    const mainContentEl = document.getElementById('mainContent');
    if (mainContentEl && SwipeNavigator && typeof SwipeNavigator.attachUnifiedSwipe === 'function') {
      SwipeNavigator.attachUnifiedSwipe({
        mainContentEl,
        setView: M3Shell.setView,
      });
    }

    /* ---------- Subjects View (derived from SUBJECTS) ---------- */
    const legendEl = document.getElementById('legend');
    if (legendEl) {
      legendEl.innerHTML = '';
      const segList = document.createElement('m3e-list');
      segList.setAttribute('variant', 'segmented');
      segList.className = 'day-segmented-list subjects-segmented-list';

      Object.entries(_SUBJECTS || {}).forEach(([key, subjData]) => {
        if (key === 'ACT') return;
        const accent = _ACCENT[subjData.accentKey] || _ACCENT.ACT;
        const subText = Array.isArray(subjData.subLines)
          ? subjData.subLines.join(' / ')
          : (subjData.subLine || '');
        const item = document.createElement('m3e-list-item');
        item.className = 'legend-item';
        item.innerHTML = `
          <span slot="leading" class="seg-accent" style="background:${accent[0]}"></span>
          <span class="subj-name">${escapeHtml(subjData.name)}</span>
          <span slot="supporting-text">${escapeHtml(subText)}</span>
        `;
        segList.appendChild(item);
      });

      legendEl.appendChild(segList);
    }

    selectDay(WEEK_DAYS.includes(nowDayName) ? nowDayName : 'Monday', false);
    requestAnimationFrame(() => updateContainerHeight(false));
    if (document.fonts && document.fonts.ready) {
      document.fonts.ready.then(() => updateContainerHeight(false));
    }

    setTimeout(() => {
      const nowCard = document.querySelector('.day-panel.active .card.now');
      if (nowCard) {
        const rect = nowCard.getBoundingClientRect();
        if (rect.top < 0 || rect.bottom > window.innerHeight) {
          nowCard.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }
      }
    }, 500);

    function stripClassProgressCards() {
      document.querySelectorAll('.day-panel .card[data-start-min]').forEach((card) => {
        card.classList.remove('now');
        const nowTag = card.querySelector('.now-tag');
        if (nowTag) nowTag.remove();
        const progressWrap = card.querySelector('.progress-wrap');
        if (progressWrap) progressWrap.remove();
      });
    }

    function syncHolidayState() {
      const refNow = getDevNow();
      WEEK_DAYS.forEach((day) => {
        const panel = document.querySelector(`.day-panel[data-day="${day}"]`);
        if (!panel) return;

        panel.querySelectorAll('.holiday-banner').forEach(el => el.remove());
        panel.querySelectorAll('.caution-banner:not(.holiday-banner)').forEach((el) => {
          el.style.display = '';
        });

        const bannerInfo = getHolidayBannerInfo(day, refNow, _holidays);
        if (bannerInfo) {
          panel.querySelectorAll('.caution-banner:not(.holiday-banner)').forEach((el) => {
            el.style.display = 'none';
          });
          const banner = document.createElement('m3e-callout');
          banner.className = 'caution-banner holiday-banner';
          banner.setAttribute('variant', 'tertiary');
          banner.innerHTML = `<m3e-icon slot="icon" name="event_busy"></m3e-icon><span>${escapeHtml(bannerInfo.message)}</span>`;
          panel.prepend(banner);
        }
      });

      if (isHolidayDate(refNow, _holidays)) {
        stripClassProgressCards();
      }
      updateContainerHeight(false);
    }

    _onHolidaysUpdated = () => {
      syncRemedialPeriods();
      syncHolidayState();
      updateProgressBars();
    };

    function setProgressValue(el, pct) {
      if (!el) return;
      const clamped = Math.max(0, Math.min(100, Math.round(pct * 10) / 10));
      el.value = clamped;
      el.setAttribute('value', String(clamped));
    }

    function updateLiveHeroCard(timeline) {
      const hero = document.getElementById('liveHeroCard');
      if (!hero) return;

      if (timeline.kind === 'exam' || timeline.kind === 'break' || timeline.kind === 'active-period') {
        hero.style.display = 'none';
        return;
      }

      if (timeline.kind === 'holiday') {
        hero.style.display = '';
        hero.innerHTML = `
          <div class="hero-inner hero-state-calm">
            <div class="hero-top">
              <span class="hero-pill"><span class="material-symbols-outlined">celebration</span>Holiday</span>
            </div>
            <h2 class="hero-title">No Classes Today</h2>
            <p class="hero-sub">${escapeHtml(timeline.info ? timeline.info.message : 'Enjoy your day off!')}</p>
          </div>
        `;
        return;
      }

      if (timeline.kind === 'weekend') {
        const msg = timeline.dayName === 'Saturday'
          ? '2nd / 4th Saturday off — enjoy your weekend.'
          : 'Sunday — rest and recharge for the week ahead.';
        hero.style.display = '';
        hero.innerHTML = `
          <div class="hero-inner hero-state-calm">
            <div class="hero-top">
              <span class="hero-pill"><span class="material-symbols-outlined">weekend</span>Weekend</span>
            </div>
            <h2 class="hero-title">No Classes Today</h2>
            <p class="hero-sub">${msg}</p>
          </div>
        `;
        return;
      }

      if (timeline.kind === 'upcoming') {
        const [start, end, key] = timeline.nextPeriod;
        const subjData = _SUBJECTS && _SUBJECTS[key];
        hero.style.display = '';
        hero.innerHTML = `
          <div class="hero-inner hero-state-calm">
            <div class="hero-top">
              <span class="hero-pill"><span class="material-symbols-outlined">schedule</span>Up Next</span>
              <span class="hero-time num">${fmt(start)} – ${fmt(end)}</span>
            </div>
            <h2 class="hero-title">${escapeHtml(subjData ? subjData.name : key)}</h2>
            <p class="hero-sub">Starts in ${minsToLabel(timeline.minsUntil)} · ${formatSubjectSubLine(subjData)}</p>
          </div>
        `;
        return;
      }

      hero.style.display = '';
      hero.innerHTML = `
        <div class="hero-inner hero-state-calm">
          <div class="hero-top">
            <span class="hero-pill"><span class="material-symbols-outlined">task_alt</span>Done for Today</span>
          </div>
          <h2 class="hero-title">All Classes Completed</h2>
          <p class="hero-sub">Check Tasks for upcoming deadlines and tests.</p>
        </div>
      `;
    }

    function updateProgressBars() {
      const t = getDevNow();
      const isHolidayToday = isHolidayDate(t, _holidays);

      const classCards = document.querySelectorAll('.card.now[data-start-min]');
      if (!isHolidayToday) {
        classCards.forEach((card) => {
          const startMin = Number(card.dataset.startMin);
          const endMin = Number(card.dataset.endMin);
          const state = getPeriodState(startMin, endMin, t.getHours() * 60 + t.getMinutes(), t.getSeconds());
          const pct = state.progressPercent;

          setProgressValue(card.querySelector('.m3-period-progress'), pct);
          card.querySelectorAll('.progress-divider').forEach((d) => {
            d.classList.toggle('passed', pct >= parseFloat(d.dataset.pos));
          });

          const remainingEl = card.querySelector('.progress-remaining');
          if (remainingEl) {
            remainingEl.textContent = state.remainingMinutes <= 0
              ? 'Wrapping up'
              : `${minsToLabel(state.remainingMinutes)} left`;
          }
        });
      }

      const eventCards = document.querySelectorAll('.card.now[data-event-date]');
      eventCards.forEach((card) => {
        const targetMs = getEventTargetTimestamp(
          {
            date: card.dataset.eventDate,
            type: card.dataset.eventType,
            time: card.dataset.eventTime,
            subject: card.dataset.eventSubjectKey,
          },
          _SCHEDULE,
          _SUBJECTS
        );
        const diffMs = targetMs - t.getTime();
        const bar = card.querySelector('.m3-event-progress');
        const remainingEl = card.querySelector('.progress-remaining');

        if (diffMs <= 0) {
          if (remainingEl) remainingEl.textContent = "It's Time!";
          setProgressValue(bar, 100);
        } else {
          const d = Math.floor(diffMs / 86400000);
          const h = Math.floor((diffMs / 3600000) % 24);
          const m = Math.floor((diffMs / 60000) % 60);
          const s = Math.floor((diffMs / 1000) % 60);

          if (remainingEl) {
            if (d > 0) remainingEl.textContent = `${d}d ${h}h left`;
            else if (h > 0) remainingEl.textContent = `${h}h ${m}m left`;
            else remainingEl.textContent = `${m}m ${s}s left!`;
          }

          const totalMs = 14 * 86400000;
          const pct = Math.max(0, 100 - ((diffMs / totalMs) * 100));
          setProgressValue(bar, Math.min(100, pct));
        }
      });

      const curIntMinute = t.getHours() * 60 + t.getMinutes();
      if (curIntMinute !== _lastBadgeMinute) {
        injectCalendarBadges();
      }

      const inExamMode = document.body.classList.contains('exam-mode');
      const todayKey = formatDateKey(t);
      const todayName = DAY_NAMES[t.getDay()];
      const todayRemedials = _remedials.filter(r => r && r.date === todayKey);
      const scheduleForTimeline = (window.AttendanceEngine && todayRemedials.length > 0)
        ? {
          ..._SCHEDULE,
          [todayName]: window.AttendanceEngine.mergeRemedialsIntoSchedulePeriods(_SCHEDULE[todayName] || [], todayRemedials),
        }
        : _SCHEDULE;
      const timeline = getDayTimelineState({
        schedule: scheduleForTimeline,
        holidays: _holidays,
        referenceDate: t,
        inExamMode,
      });

      const overlay = document.getElementById('breakOverlay');
      const breakActive = timeline.kind === 'break';

      if (breakActive) {
        setProgressValue(document.getElementById('breakProgressRing'), timeline.progressPercent);
        const m = Math.floor(timeline.remainingSeconds / 60);
        const s = timeline.remainingSeconds % 60;
        const breakTimeEl = document.getElementById('breakOverlayTime');
        if (breakTimeEl) breakTimeEl.textContent = `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
        const nextKey = timeline.nextPeriod[2];
        const nextSubj = _SUBJECTS && _SUBJECTS[nextKey] ? _SUBJECTS[nextKey].name : nextKey;
        const breakNextEl = document.getElementById('breakOverlayNext');
        if (breakNextEl) breakNextEl.textContent = nextSubj;
      }

      if (overlay) overlay.style.display = breakActive ? '' : 'none';

      updateLiveHeroCard(timeline);

      if (!inExamMode) {
        const shouldHidePanels = breakActive && !breakTimetableVisible;
        panelsEl.style.display = shouldHidePanels ? 'none' : '';
        const todayPanel = panelsEl.querySelector('.day-panel.active');
        if (todayPanel) {
          todayPanel.style.opacity = '';
          todayPanel.style.pointerEvents = '';
        }
        if (!shouldHidePanels) updateContainerHeight(false);
        if (!breakActive) breakTimetableVisible = false;
      } else {
        panelsEl.style.display = '';
      }

      const viewBtn = document.getElementById('breakViewTimetableBtn');
      if (viewBtn) {
        viewBtn.textContent = breakTimetableVisible ? 'Hide Timetable' : 'View Timetable';
      }
    }

    updateProgressBars();

    const breakViewBtn = document.getElementById('breakViewTimetableBtn');
    if (breakViewBtn) {
      breakViewBtn.addEventListener('click', () => {
        breakTimetableVisible = !breakTimetableVisible;
        updateProgressBars();
      });
    }

    setInterval(updateProgressBars, 1000);
    setInterval(checkForDateChange, 30000);
    injectCalendarBadges();

    await loadEvents();
    injectCalendarBadges();

    if (IS_DEV) setupDevDatePicker();
  } catch (error) {
    console.error('Failed to load timetable data:', error);
    const panels = document.getElementById('panels');
    if (panels) {
      panels.innerHTML = `<div class="free-note">Error loading schedule. Please check your connection.<br><span style="font-size:12px;color:var(--os);">${escapeHtml(error.message || error)}</span></div>`;
    }
  }
}

function setupDevDatePicker() {
  M3Shell.initDevViewportSwitcher('devPanel');

  const dateInput = document.getElementById('devDateInput');
  const timeInput = document.getElementById('devTimeInput');
  const datePicker = document.getElementById('devDatePicker');
  const timePicker = document.getElementById('devTimePicker');
  const resetBtn = document.getElementById('devDateReset');
  const label = document.getElementById('devDateLabel');

  const meta = ClientStore.getDevTestDateMeta();
  const initialDate = meta ? meta.initialDate : new Date();
  if (dateInput) dateInput.value = formatDateKey(initialDate);
  if (timeInput) timeInput.value = formatTimeKey(initialDate);
  if (datePicker) {
    datePicker.setAttribute('date', formatDateKey(initialDate));
    datePicker.date = initialDate;
  }
  if (timePicker) {
    timePicker.date = initialDate;
  }

  if (meta && label) {
    const diff = Date.now() - meta.startedAt;
    const totalSec = Math.max(0, Math.floor(diff / 1000));
    const h = Math.floor(totalSec / 3600);
    const m = Math.floor((totalSec % 3600) / 60);
    const s = totalSec % 60;
    label.textContent = `Virtual time: ${initialDate.toLocaleString()} (running ${h ? h + 'h ' : ''}${m ? m + 'm ' : ''}${s}s ago)`;
  } else if (label) {
    label.textContent = 'Live mode. Set date/time below to test future schedule.';
  }

  function setDevDateTime() {
    if (!dateInput || !timeInput || !dateInput.value || !timeInput.value) return;
    ClientStore.setDevTestDate(`${dateInput.value}T${timeInput.value}:00`);
    location.reload();
  }

  if (dateInput && datePicker) {
    dateInput.addEventListener('click', () => {
      if (typeof datePicker.show === 'function') datePicker.show(dateInput);
    });
    datePicker.addEventListener('change', () => {
      if (datePicker.date instanceof Date && !Number.isNaN(datePicker.date.getTime())) {
        dateInput.value = formatDateKey(datePicker.date);
        setDevDateTime();
      }
    });
  }

  if (timeInput && timePicker) {
    timeInput.addEventListener('click', () => {
      if (typeof timePicker.show === 'function') timePicker.show(timeInput);
    });
    timePicker.addEventListener('change', () => {
      if (timePicker.date instanceof Date && !Number.isNaN(timePicker.date.getTime())) {
        timeInput.value = formatTimeKey(timePicker.date);
        setDevDateTime();
      }
    });
  }

  if (resetBtn) {
    resetBtn.addEventListener('click', () => {
      ClientStore.clearDevTestDate();
      location.reload();
    });
  }
}

function checkExamMode() {
  const now = getDevNow();
  const examState = isExamModeActive(_events, _settings, now);
  document.body.classList.toggle('exam-mode', examState.active);

  const banner = document.getElementById('examModeBanner');
  const bannerText = document.getElementById('examModeBannerText');
  const content = document.getElementById('examModeContent');
  if (!banner || !content) return;

  if (!examState.active) {
    banner.style.display = 'none';
    return;
  }

  let reason = 'Exam mode active.';
  if (examState.manual) {
    reason = 'Exam mode manually enabled by admin.';
  } else if (examState.examInfo) {
    const ev = examState.examInfo;
    const when = examState.isToday ? 'today' : 'within 24 hours';
    const timeNote = ev.time && isValidTimeKey(ev.time) ? ` at ${fmt(ev.time)}` : '';
    reason = `${ev.title}${ev.subject ? ` (${ev.subject})` : ''} is scheduled ${when}${timeNote}.`;
  }

  if (bannerText) {
    bannerText.textContent = reason;
  } else {
    banner.textContent = `Exam mode · ${reason}`;
  }
  banner.style.display = '';

  const examEvents = (_events || [])
    .filter(e => e.type === 'exam' && !isEventExpired(e, now))
    .sort(compareEventsChronologically);

  content.innerHTML = '';
  if (examEvents.length === 0) {
    content.innerHTML = '<div class="free-note">No upcoming exams scheduled.</div>';
  } else {
    const segList = document.createElement('m3e-list');
    segList.setAttribute('variant', 'segmented');
    segList.className = 'day-segmented-list exam-segmented-list';
    examEvents.forEach((ev, idx) => segList.appendChild(createEventCard(ev, { showExamDetails: idx === 0 })));
    content.appendChild(segList);
  }
}

function checkForDateChange() {
  const today = getDevNow().toDateString();
  if (today !== _lastCheckedDate) {
    _lastCheckedDate = today;
    _lastBadgeMinute = -1;
    renderEvents();
    checkExamMode();
    if (typeof _onHolidaysUpdated === 'function') _onHolidaysUpdated();
  }
}

document.addEventListener('visibilitychange', () => {
  if (!document.hidden) {
    checkForDateChange();
  }
});

initTimetableApp();
