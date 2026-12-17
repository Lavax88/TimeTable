const lockScreen = document.getElementById('lockScreen');
const eventBuilder = document.getElementById('eventBuilder');
const pwdInput = document.getElementById('password');
const seriesRows = document.getElementById('seriesRows');
const addSeriesRowBtn = document.getElementById('addSeriesRow');
const eventRowsContainer = document.getElementById('eventRows');
const addEventRowBtn = document.getElementById('addEventRow');
const unlockBtn = document.getElementById('unlockBtn');

const {
  DAY_NAMES,
  formatDateKey,
  fmt,
  isEventExpired,
  isValidDateKey,
  isValidTimeKey,
  minutesOf,
  toLocalDate,
  NO_SUBJECT_EVENT_TYPES,
  EVENT_TYPE_SHORT_LABELS,
} = window.ScheduleEngine;

const TYPE_LABELS = {
  exam: 'Exam',
  test: 'Test',
  deadline: 'Deadline',
  general: 'General',
  reminder: 'Reminder',
};

let _subjects = {};
let _schedule = {};
let _cachedEvents = [];
let _holidays = [];
let _settings = {};
let _substitutions = [];
let _subViewDate = formatDateKey(new Date());
let _remedials = [];
let rowIdCounter = 1;

function escapeHtml(str) {
  if (str === null || str === undefined) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function notifyFieldState(control) {
  const field = control && control.closest ? control.closest('m3e-form-field') : null;
  if (field && typeof field.notifyControlStateChange === 'function') {
    field.notifyControlStateChange();
  }
}

function setSelectValue(sel, value) {
  if (!sel) return;
  const nextVal = value || '';
  sel.value = nextVal;
  sel.querySelectorAll('m3e-option').forEach((opt) => {
    const optVal = opt.getAttribute('value') ?? opt.textContent.trim();
    if (nextVal !== '' && optVal === nextVal) {
      opt.setAttribute('selected', '');
    } else {
      opt.removeAttribute('selected');
    }
  });
  notifyFieldState(sel);
}

function bindDatePicker(picker, input) {
  if (!picker || !input || picker.dataset.bound) return;
  picker.dataset.bound = 'true';
  picker.addEventListener('change', () => {
    input.value = picker.date instanceof Date && !Number.isNaN(picker.date.getTime())
      ? formatDateKey(picker.date)
      : '';
    notifyFieldState(input);
  });
}

function populateSubjectSelect(sel, includeEmpty = true, selectedValue = '') {
  if (!sel) return;
  sel.innerHTML = '';
  if (includeEmpty) {
    const emptyOpt = document.createElement('m3e-option');
    emptyOpt.setAttribute('value', '');
    emptyOpt.textContent = '(No subject)';
    sel.appendChild(emptyOpt);
  }
  for (const [key, details] of Object.entries(_subjects || {})) {
    if (key !== 'ACT' && key !== 'DEPT' && key !== 'MINOR') {
      const opt = document.createElement('m3e-option');
      opt.setAttribute('value', details.name);
      opt.textContent = details.name;
      sel.appendChild(opt);
    }
  }
  const genOpt = document.createElement('m3e-option');
  genOpt.setAttribute('value', 'General');
  genOpt.textContent = 'General / Other';
  sel.appendChild(genOpt);
  if (selectedValue) {
    setSelectValue(sel, selectedValue);
  }
}

async function handleUnlock() {
  const pwd = pwdInput.value.trim();
  if (!pwd) {
    alert('Please enter a password.');
    return;
  }

  unlockBtn.textContent = 'Verifying...';
  unlockBtn.disabled = true;

  try {
    const res = await fetch('/api/admin/events', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ password: pwd, action: 'verify' }),
    });
    const result = await res.json();

    if (res.ok) {
      lockScreen.style.display = 'none';
      eventBuilder.style.display = 'flex';
      document.getElementById('holidaysSection').style.display = 'block';
      document.getElementById('substitutionsSection').style.display = 'block';
      document.getElementById('remedialsSection').style.display = 'block';
      document.getElementById('examToggleSection').style.display = 'block';
    } else {
      alert(result.error || 'Incorrect password.');
      unlockBtn.textContent = 'Enter dashboard';
      unlockBtn.disabled = false;
    }
  } catch {
    alert('Network error. Check your connection.');
    unlockBtn.textContent = 'Enter dashboard';
    unlockBtn.disabled = false;
  }
}

unlockBtn.addEventListener('click', handleUnlock);
pwdInput.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') {
    e.preventDefault();
    handleUnlock();
  }
});

function applyEventsData(eventsData) {
  const safe = eventsData || {};
  _holidays = safe.HOLIDAYS || [];
  _settings = safe.SETTINGS || {};
  _substitutions = Array.isArray(safe.SUBSTITUTIONS) ? safe.SUBSTITUTIONS : [];
  _remedials = Array.isArray(safe.REMEDIALS) ? safe.REMEDIALS : [];
  renderEventsList(safe.EVENTS || []);
  renderHolidaysList();
  populateSubPeriodSelect();
  renderSubstitutionsList();
  renderRemedialsList();
  initExamModeToggle();
}

async function loadData() {
  try {
    const [dataRes, eventsRes] = await Promise.all([
      fetch('/data.json'),
      fetch('/api/events', { cache: 'no-store' }),
    ]);
    const data = await dataRes.json();
    let eventsData = { EVENTS: [], HOLIDAYS: [], SETTINGS: {} };
    if (eventsRes.ok) {
      eventsData = await eventsRes.json();
    }
    _subjects = data.SUBJECTS || {};
    _schedule = data.SCHEDULE || {};

    document.querySelectorAll('.event-subject').forEach(sel => populateSubjectSelect(sel, true));
    document.querySelectorAll('.series-subject').forEach(sel => populateSubjectSelect(sel, false));
    populateKeyedSubjectSelect(document.getElementById('subActualSubject'), true);
    populateKeyedSubjectSelect(document.getElementById('remSubject'), false);

    applyEventsData(eventsData);
  } catch (err) {
    console.error('Failed to load data', err);
  }
}

function setMinDates() {
  const min = formatDateKey(new Date());
  document.querySelectorAll('.event-datepicker, .series-datepicker, #holidayPicker, #holidayEndPicker').forEach((picker) => {
    picker.setAttribute('min-date', min);
  });
}

function initInitialDatePickers() {
  document.querySelectorAll('.event-row, .series-row').forEach((row) => {
    bindDatePicker(row.querySelector('m3e-datepicker'), row.querySelector('.event-date, .series-date'));
  });
  bindDatePicker(document.getElementById('holidayPicker'), document.getElementById('holidayDate'));
  bindDatePicker(document.getElementById('holidayEndPicker'), document.getElementById('holidayEndDate'));
  const subPicker = document.getElementById('subDatePicker');
  const subInput = document.getElementById('subDate');
  bindDatePicker(subPicker, subInput);
  if (subPicker && !subPicker.dataset.subBound) {
    subPicker.dataset.subBound = 'true';
    subPicker.addEventListener('change', () => {
      populateSubPeriodSelect();
      if (subInput && isValidDateKey(subInput.value)) {
        _subViewDate = subInput.value;
        renderSubstitutionsList();
      }
    });
  }
  bindDatePicker(document.getElementById('remDatePicker'), document.getElementById('remDate'));
}

function populateKeyedSubjectSelect(sel, includeCancelled = false, selectedValue = '') {
  if (!sel) return;
  sel.innerHTML = '';
  for (const [key, details] of Object.entries(_subjects || {})) {
    if (key === 'ACT' || key === 'DEPT' || key === 'MINOR') continue;
    const opt = document.createElement('m3e-option');
    opt.setAttribute('value', key);
    opt.textContent = `${details.chipLabel || key} — ${details.name}`;
    sel.appendChild(opt);
  }
  if (includeCancelled) {
    const cancelOpt = document.createElement('m3e-option');
    cancelOpt.setAttribute('value', 'CANCELLED');
    cancelOpt.textContent = 'CANCELLED (No Class)';
    sel.appendChild(cancelOpt);
  }
  if (selectedValue) {
    setSelectValue(sel, selectedValue);
  }
}

function populateSubPeriodSelect(selectedStart = '') {
  const dateInput = document.getElementById('subDate');
  const sel = document.getElementById('subPeriod');
  if (!dateInput || !sel) return;
  const dateStr = dateInput.value;
  sel.innerHTML = '';
  if (!dateStr) {
    const opt = document.createElement('m3e-option');
    opt.setAttribute('value', '');
    opt.setAttribute('disabled', '');
    opt.textContent = 'Select a date first…';
    sel.appendChild(opt);
    return;
  }
  const d = window.ScheduleEngine.toLocalDate(dateStr, 12, 0, 0);
  const dayName = d ? window.ScheduleEngine.DAY_NAMES[d.getDay()] : '';
  const basePeriods = Array.isArray(_schedule[dayName]) ? _schedule[dayName] : [];
  const dayRemedials = _remedials.filter(r => r.date === dateStr);
  const combined = basePeriods.map(p => ({ start: p[0], end: p[1], subject: p[2], weight: Number(p[4]) > 1 ? Number(p[4]) : 1, isRemedial: false }));
  dayRemedials.forEach((r) => {
    const idx = combined.findIndex(p => p.start === r.startTime);
    const entry = { start: r.startTime, end: r.endTime, subject: r.subject, weight: Number(r.weight) > 1 ? Number(r.weight) : 1, isRemedial: true };
    if (idx !== -1) combined[idx] = entry;
    else combined.push(entry);
  });
  combined.sort((a, b) => window.ScheduleEngine.minutesOf(a.start) - window.ScheduleEngine.minutesOf(b.start));

  if (combined.length === 0) {
    const opt = document.createElement('m3e-option');
    opt.setAttribute('value', '');
    opt.setAttribute('disabled', '');
    opt.textContent = `No classes scheduled (${dayName})`;
    sel.appendChild(opt);
    renderSubSubjectInputs(1);
    return;
  }
  combined.forEach((p) => {
    const opt = document.createElement('m3e-option');
    opt.setAttribute('value', p.start);
    opt.dataset.weight = String(p.weight);
    opt.dataset.subject = p.subject;
    const label = `${fmt(p.start)}–${fmt(p.end)} · ${p.subject}${p.isRemedial ? ' (Remedial)' : ''}`;
    opt.textContent = label;
    sel.appendChild(opt);
  });
  if (selectedStart) {
    setSelectValue(sel, selectedStart);
  }
  const chosenOpt = sel.querySelector(`m3e-option[value="${selectedStart || (combined[0] && combined[0].start)}"]`);
  renderSubSubjectInputs(chosenOpt ? Number(chosenOpt.dataset.weight) || 1 : 1);
  if (!sel.dataset.weightBound) {
    sel.dataset.weightBound = 'true';
    sel.addEventListener('change', () => {
      const opt = sel.querySelector(`m3e-option[value="${sel.value}"]`);
      renderSubSubjectInputs(opt ? Number(opt.dataset.weight) || 1 : 1);
    });
  }
}

function renderSubSubjectInputs(weight = 1, hourValues = null, defaultSubject = '') {
  const singleWrap = document.getElementById('subSingleWrap');
  const hoursWrap = document.getElementById('subHoursWrap');
  if (!singleWrap || !hoursWrap) return;

  if (weight > 1) {
    singleWrap.style.display = 'none';
    hoursWrap.style.display = 'grid';
    hoursWrap.innerHTML = '';
    for (let i = 0; i < weight; i++) {
      const field = document.createElement('m3e-form-field');
      field.setAttribute('variant', 'outlined');
      field.setAttribute('hide-subscript', 'always');
      const label = document.createElement('label');
      label.setAttribute('slot', 'label');
      label.textContent = `Hour ${i + 1}`;
      const hSel = document.createElement('m3e-select');
      hSel.className = 'admin-sub-hour-select';
      hSel.dataset.hourIndex = String(i);
      field.appendChild(label);
      field.appendChild(hSel);
      hoursWrap.appendChild(field);
      const val = (Array.isArray(hourValues) && hourValues[i]) ? hourValues[i] : defaultSubject;
      populateKeyedSubjectSelect(hSel, true, val);
    }
  } else {
    singleWrap.style.display = '';
    hoursWrap.style.display = 'none';
    hoursWrap.innerHTML = '';
  }
}

function shiftSubDateKey(dateStr, deltaDays) {
  const d = toLocalDate(dateStr, 12, 0, 0) || new Date();
  d.setDate(d.getDate() + deltaDays);
  return formatDateKey(d);
}

function renderSubstitutionsList() {
  const listEl = document.getElementById('substitutionsList');
  const dateInput = document.getElementById('subViewDateInput');
  const metaEl = document.getElementById('subViewMeta');
  if (!listEl) return;

  if (!isValidDateKey(_subViewDate)) {
    _subViewDate = formatDateKey(new Date());
  }
  if (dateInput && dateInput.value !== _subViewDate) {
    dateInput.value = _subViewDate;
    notifyFieldState(dateInput);
  }

  const d = toLocalDate(_subViewDate, 12, 0, 0);
  const dayName = d ? DAY_NAMES[d.getDay()] : '';
  const daySubs = _substitutions
    .filter(sub => sub.date === _subViewDate)
    .sort((a, b) => minutesOf(a.startTime) - minutesOf(b.startTime));

  if (metaEl) {
    const countLabel = `${daySubs.length} on ${dayName || _subViewDate}`;
    metaEl.textContent = _substitutions.length
      ? `${countLabel} · ${_substitutions.length} total`
      : countLabel;
  }

  if (!daySubs.length) {
    listEl.innerHTML = `<p class="admin-muted-text">No substitutions recorded for ${escapeHtml(_subViewDate)}.</p>`;
    return;
  }

  listEl.innerHTML = '';
  daySubs.forEach((sub) => {
    const row = document.createElement('div');
    row.className = 'admin-sub-item';
    const formatOne = key => (key === 'CANCELLED'
      ? 'CANCELLED'
      : ((_subjects[key] && (_subjects[key].chipLabel || _subjects[key].name)) || key));
    const subjLabel = Array.isArray(sub.hourSubjects) && sub.hourSubjects.length > 0
      ? sub.hourSubjects.map(formatOne).join(' / ')
      : (sub.actualSubject === 'CANCELLED'
        ? 'CANCELLED (No Class)'
        : ((_subjects[sub.actualSubject] && _subjects[sub.actualSubject].name) || sub.actualSubject));
    row.innerHTML = `
      <div class="admin-sub-meta">
        <strong>${escapeHtml(sub.date)} · ${escapeHtml(fmt(sub.startTime))}</strong>
        <span>→ ${escapeHtml(subjLabel)}${sub.note ? ` · ${escapeHtml(sub.note)}` : ''}</span>
      </div>
      <div class="admin-sub-actions">
        <m3e-button variant="text" class="sub-edit-btn">Edit</m3e-button>
        <m3e-button variant="text" class="sub-del-btn">Delete</m3e-button>
      </div>
    `;
    row.querySelector('.sub-edit-btn').addEventListener('click', () => {
      document.getElementById('subDate').value = sub.date;
      notifyFieldState(document.getElementById('subDate'));
      populateSubPeriodSelect(sub.startTime);
      if (Array.isArray(sub.hourSubjects) && sub.hourSubjects.length > 1) {
        renderSubSubjectInputs(sub.hourSubjects.length, sub.hourSubjects);
      } else {
        renderSubSubjectInputs(1);
        setSelectValue(document.getElementById('subActualSubject'), sub.actualSubject);
      }
      document.getElementById('subNote').value = sub.note || '';
      notifyFieldState(document.getElementById('subNote'));
    });
    row.querySelector('.sub-del-btn').addEventListener('click', () => {
      if (!pwdInput.value) {
        alert('Please enter the Admin Password at the top first.');
        return;
      }
      if (confirm(`Delete substitution on ${sub.date} at ${fmt(sub.startTime)}?`)) {
        sendToAPI({
          password: pwdInput.value,
          action: 'delete_substitution',
          date: sub.date,
          startTime: sub.startTime,
        });
      }
    });
    listEl.appendChild(row);
  });
}

function renderRemedialsList() {
  const listEl = document.getElementById('remedialsList');
  if (!listEl) return;
  if (!_remedials.length) {
    listEl.innerHTML = '<p class="admin-muted-text">No remedial sessions scheduled.</p>';
    return;
  }
  const sorted = [..._remedials].sort((a, b) => `${b.date}|${b.startTime}`.localeCompare(`${a.date}|${a.startTime}`));
  listEl.innerHTML = '';
  sorted.forEach((rem) => {
    const row = document.createElement('div');
    row.className = 'admin-sub-item';
    const subjLabel = (_subjects[rem.subject] && _subjects[rem.subject].name) || rem.subject;
    row.innerHTML = `
      <div class="admin-sub-meta">
        <strong>${escapeHtml(rem.date)} · ${escapeHtml(fmt(rem.startTime))}–${escapeHtml(fmt(rem.endTime))}</strong>
        <span>${escapeHtml(subjLabel)} (Remedial)${rem.note ? ` · ${escapeHtml(rem.note)}` : ''}</span>
      </div>
      <div class="admin-sub-actions">
        <m3e-button variant="text" class="rem-edit-btn">Edit</m3e-button>
        <m3e-button variant="text" class="rem-del-btn">Delete</m3e-button>
      </div>
    `;
    row.querySelector('.rem-edit-btn').addEventListener('click', () => {
      document.getElementById('remDate').value = rem.date;
      notifyFieldState(document.getElementById('remDate'));
      setSelectValue(document.getElementById('remSubject'), rem.subject);
      document.getElementById('remStartTime').value = rem.startTime;
      document.getElementById('remEndTime').value = rem.endTime;
      document.getElementById('remNote').value = rem.note || '';
      notifyFieldState(document.getElementById('remStartTime'));
      notifyFieldState(document.getElementById('remEndTime'));
      notifyFieldState(document.getElementById('remNote'));
    });
    row.querySelector('.rem-del-btn').addEventListener('click', () => {
      if (!pwdInput.value) {
        alert('Please enter the Admin Password at the top first.');
        return;
      }
      if (confirm(`Delete remedial on ${rem.date} at ${fmt(rem.startTime)}?`)) {
        sendToAPI({
          password: pwdInput.value,
          action: 'delete_remedial',
          date: rem.date,
          startTime: rem.startTime,
        });
      }
    });
    listEl.appendChild(row);
  });
}

function updateRowFields(row) {
  const typeSel = row.querySelector('.event-type');
  const type = (typeSel && typeSel.value) || 'test';
  const subjectField = row.querySelector('.event-subject-field');
  const subjectSel = row.querySelector('.event-subject');
  const titleInp = row.querySelector('.event-title');
  const noSubjNeeded = NO_SUBJECT_EVENT_TYPES.includes(type);
  if (subjectField) {
    subjectField.style.display = noSubjNeeded ? 'none' : '';
  }
  if (noSubjNeeded) {
    setSelectValue(subjectSel, '');
    titleInp.value = TYPE_LABELS[type] || type;
    notifyFieldState(titleInp);
  } else if (subjectSel && subjectSel.value && subjectSel.value !== 'General') {
    titleInp.value = subjectSel.value;
    notifyFieldState(titleInp);
  }
}

document.addEventListener('change', (e) => {
  if (e.target.matches('.event-type')) {
    updateRowFields(e.target.closest('.event-row'));
  }
  if (e.target.matches('.event-subject')) {
    const row = e.target.closest('.event-row');
    const titleInp = row.querySelector('.event-title');
    const type = row.querySelector('.event-type').value || 'test';
    if (e.target.value && e.target.value !== 'General' && !NO_SUBJECT_EVENT_TYPES.includes(type)) {
      titleInp.value = e.target.value;
      notifyFieldState(titleInp);
    }
  }
});

function addEventRow() {
  const id = ++rowIdCounter;
  const row = document.createElement('div');
  row.className = 'event-row';
  row.innerHTML = `
    <m3e-form-field variant="outlined" class="event-type-field" hide-subscript="always">
      <label slot="label" for="event-type-${id}">Type</label>
      <m3e-select id="event-type-${id}" class="event-type" value="test">
        <m3e-option value="test" selected>Test</m3e-option>
        <m3e-option value="deadline">Deadline</m3e-option>
        <m3e-option value="general">General</m3e-option>
        <m3e-option value="reminder">Reminder</m3e-option>
      </m3e-select>
    </m3e-form-field>
    <m3e-form-field variant="outlined" class="event-subject-field" hide-subscript="always">
      <label slot="label" for="event-subject-${id}">Subject</label>
      <m3e-select id="event-subject-${id}" class="event-subject"></m3e-select>
    </m3e-form-field>
    <m3e-form-field variant="outlined" class="event-title-field" hide-subscript="always">
      <label slot="label" for="event-title-${id}">Event Title</label>
      <input type="text" id="event-title-${id}" class="event-title" required>
    </m3e-form-field>
    <div class="date-field-group">
      <m3e-form-field variant="outlined" class="event-date-field" hide-subscript="always">
        <label slot="label" for="event-date-${id}">Date</label>
        <input type="text" id="event-date-${id}" class="event-date" readonly required>
        <m3e-icon-button slot="suffix" type="button" aria-label="Open calendar">
          <m3e-icon name="calendar_today"></m3e-icon>
          <m3e-datepicker-toggle for="event-picker-${id}"></m3e-datepicker-toggle>
        </m3e-icon-button>
      </m3e-form-field>
      <m3e-datepicker id="event-picker-${id}" class="event-datepicker" variant="auto" min-date="${formatDateKey(new Date())}" clearable></m3e-datepicker>
    </div>
    <m3e-icon-button type="button" class="event-remove-btn" aria-label="Remove event">
      <span class="material-symbols-outlined" aria-hidden="true">close</span>
    </m3e-icon-button>
  `;
  populateSubjectSelect(row.querySelector('.event-subject'), true);
  bindDatePicker(row.querySelector('.event-datepicker'), row.querySelector('.event-date'));
  updateRowFields(row);
  eventRowsContainer.appendChild(row);
}

addEventRowBtn.addEventListener('click', addEventRow);

eventRowsContainer.addEventListener('click', (e) => {
  if (e.target.closest('.event-remove-btn') && eventRowsContainer.querySelectorAll('.event-row').length > 1) {
    e.target.closest('.event-row').remove();
  }
});

addSeriesRowBtn.addEventListener('click', () => {
  const id = ++rowIdCounter;
  const row = document.createElement('div');
  row.className = 'series-row';
  row.innerHTML = `
    <m3e-form-field variant="outlined" class="series-subject-field" hide-subscript="always">
      <label slot="label" for="series-subject-${id}">Subject</label>
      <m3e-select id="series-subject-${id}" class="series-subject" required></m3e-select>
    </m3e-form-field>
    <div class="date-field-group">
      <m3e-form-field variant="outlined" class="series-date-field" hide-subscript="always">
        <label slot="label" for="series-date-${id}">Date</label>
        <input type="text" id="series-date-${id}" class="series-date" readonly required>
        <m3e-icon-button slot="suffix" type="button" aria-label="Open calendar">
          <m3e-icon name="calendar_today"></m3e-icon>
          <m3e-datepicker-toggle for="series-picker-${id}"></m3e-datepicker-toggle>
        </m3e-icon-button>
      </m3e-form-field>
      <m3e-datepicker id="series-picker-${id}" class="series-datepicker" variant="auto" min-date="${formatDateKey(new Date())}" clearable></m3e-datepicker>
    </div>
    <m3e-form-field variant="outlined" class="series-time-field" hide-subscript="always">
      <label slot="label" for="series-time-${id}">Start Time</label>
      <input type="time" id="series-time-${id}" class="series-time" value="09:00">
    </m3e-form-field>
    <m3e-icon-button type="button" class="series-remove-btn" aria-label="Remove series date">
      <span class="material-symbols-outlined" aria-hidden="true">close</span>
    </m3e-icon-button>
  `;
  populateSubjectSelect(row.querySelector('.series-subject'), false);
  bindDatePicker(row.querySelector('.series-datepicker'), row.querySelector('.series-date'));
  seriesRows.appendChild(row);
});

seriesRows.addEventListener('click', (e) => {
  if (e.target.closest('.series-remove-btn') && seriesRows.querySelectorAll('.series-row').length > 1) {
    e.target.closest('.series-row').remove();
  }
});

function getCheckedEventCheckboxes() {
  return Array.from(document.querySelectorAll('.event-checkbox')).filter(cb => cb.checked);
}

function updateDeleteSelectedBtn() {
  const checked = getCheckedEventCheckboxes().length;
  const btn = document.getElementById('deleteSelectedBtn');
  if (btn) btn.style.display = checked > 0 ? 'inline-flex' : 'none';
}

function renderEventsList(events) {
  const listEl = document.getElementById('eventsList');
  const activeEvents = (events || []).filter(e => !isEventExpired(e));
  _cachedEvents = activeEvents;

  const clearAllBtn = document.getElementById('clearAllBtn');
  const deleteSelectedBtn = document.getElementById('deleteSelectedBtn');

  if (activeEvents.length === 0) {
    listEl.innerHTML = '<p class="admin-muted-text">No upcoming events found.</p>';
    if (deleteSelectedBtn) deleteSelectedBtn.style.display = 'none';
    if (clearAllBtn) clearAllBtn.style.display = 'none';
    return;
  }

  if (clearAllBtn) clearAllBtn.style.display = 'inline-flex';
  listEl.innerHTML = '';

  const examTitleCount = {};
  activeEvents.forEach((ev) => {
    if (ev.type === 'exam' && ev.title) {
      examTitleCount[ev.title] = (examTitleCount[ev.title] || 0) + 1;
    }
  });

  const segList = document.createElement('m3e-list');
  segList.setAttribute('variant', 'segmented');
  segList.className = 'admin-segmented-list';

  activeEvents.forEach((ev, idx) => {
    const item = document.createElement('m3e-list-item');
    item.className = 'event-item';
    item.dataset.index = idx;

    const displayTitle = ev.title || ev.subject || 'Untitled';
    const typeLabel = EVENT_TYPE_SHORT_LABELS[ev.type] || (ev.type || '').toUpperCase();
    const isSeries = ev.type === 'exam' && examTitleCount[ev.title] > 1;

    const subtitleParts = [ev.date];
    if (ev.time && isValidTimeKey(ev.time)) {
      subtitleParts.push(fmt(ev.time));
    }
    subtitleParts.push(typeLabel);
    if (ev.subject && ev.subject !== ev.title) {
      subtitleParts.push(ev.subject);
    }

    item.innerHTML = `
      <m3e-checkbox slot="leading" class="event-checkbox" data-index="${idx}" aria-label="Select event ${escapeHtml(displayTitle)}"></m3e-checkbox>
      <span class="event-title-text">${escapeHtml(displayTitle)}</span>
      <div slot="supporting-text" class="event-supporting-wrap">
        <span class="event-subtitle-text">${escapeHtml(subtitleParts.join(' · '))}</span>
        <div class="event-actions-group">
          <m3e-button type="button" variant="text" size="small" class="edit-btn">Edit</m3e-button>
          <m3e-button type="button" variant="text" size="small" class="danger-text-btn delete-event-btn">Delete</m3e-button>
          ${isSeries ? '<m3e-button type="button" variant="tonal" size="small" class="danger-tonal-btn admin-btn-series">Delete All</m3e-button>' : ''}
        </div>
      </div>
    `;

    item.querySelector('.edit-btn').addEventListener('click', () => startEditEvent(idx));
    item.querySelector('.delete-event-btn').addEventListener('click', () => deleteEvent(ev.title, ev.date, ev.subject || ''));
    const seriesBtn = item.querySelector('.admin-btn-series');
    if (seriesBtn) {
      seriesBtn.addEventListener('click', () => deleteSeries(ev.title));
    }
    item.querySelector('.event-checkbox').addEventListener('change', updateDeleteSelectedBtn);
    segList.appendChild(item);
  });

  listEl.appendChild(segList);
  updateDeleteSelectedBtn();
}

function startEditEvent(idx) {
  if (!pwdInput.value) {
    alert('Please enter the Admin Password at the top first to edit events.');
    pwdInput.focus();
    return;
  }

  const ev = _cachedEvents[idx];
  if (!ev) return;

  const item = document.querySelector(`.event-item[data-index="${idx}"]`);
  if (!item) return;

  item.classList.add('editing');

  const isNoSubj = NO_SUBJECT_EVENT_TYPES.includes(ev.type);
  const editPickerId = `edit-picker-${idx}`;
  const editDateId = `edit-date-${idx}`;
  const editTimeId = `edit-time-${idx}`;
  const editTitleId = `edit-title-${idx}`;
  const editTypeId = `edit-type-${idx}`;
  const editSubjId = `edit-subject-${idx}`;

  item.innerHTML = `
    <div class="event-edit-card">
      <div class="event-edit-header">
        <span class="event-edit-title">Editing: <strong>${escapeHtml(ev.title || 'Event')}</strong></span>
      </div>
      <div class="event-edit-fields">
        <m3e-form-field variant="outlined" hide-subscript="always">
          <label slot="label" for="${editTitleId}">Event Name / Title</label>
          <input type="text" id="${editTitleId}" class="edit-title-input" value="${escapeHtml(ev.title || '')}" required>
        </m3e-form-field>
        <div class="event-edit-row">
          <div class="event-edit-col">
            <div class="date-field-group">
              <m3e-form-field variant="outlined" hide-subscript="always">
                <label slot="label" for="${editDateId}">Date</label>
                <input type="text" id="${editDateId}" class="edit-date-input" value="${escapeHtml(ev.date)}" readonly required>
                <m3e-icon-button slot="suffix" type="button" aria-label="Open calendar">
                  <m3e-icon name="calendar_today"></m3e-icon>
                  <m3e-datepicker-toggle for="${editPickerId}"></m3e-datepicker-toggle>
                </m3e-icon-button>
              </m3e-form-field>
              <m3e-datepicker id="${editPickerId}" class="edit-datepicker" variant="auto" date="${escapeHtml(ev.date)}"></m3e-datepicker>
            </div>
          </div>
          <div class="event-edit-col">
            <m3e-form-field variant="outlined" hide-subscript="always">
              <label slot="label" for="${editTimeId}">Start Time (optional)</label>
              <input type="time" id="${editTimeId}" class="edit-time-input" value="${escapeHtml(ev.time || (ev.type === 'exam' ? '09:00' : ''))}">
            </m3e-form-field>
          </div>
          <div class="event-edit-col">
            <m3e-form-field variant="outlined" hide-subscript="always">
              <label slot="label" for="${editTypeId}">Type</label>
              <m3e-select id="${editTypeId}" class="edit-type-select" value="${escapeHtml(ev.type || 'exam')}">
                <m3e-option value="exam" ${ev.type === 'exam' ? 'selected' : ''}>Exam</m3e-option>
                <m3e-option value="test" ${ev.type === 'test' ? 'selected' : ''}>Test</m3e-option>
                <m3e-option value="deadline" ${ev.type === 'deadline' ? 'selected' : ''}>Deadline</m3e-option>
                <m3e-option value="general" ${ev.type === 'general' ? 'selected' : ''}>General</m3e-option>
                <m3e-option value="reminder" ${ev.type === 'reminder' ? 'selected' : ''}>Reminder</m3e-option>
              </m3e-select>
            </m3e-form-field>
          </div>
          <div class="event-edit-col edit-subject-col" style="${isNoSubj ? 'display:none;' : ''}">
            <m3e-form-field variant="outlined" hide-subscript="always">
              <label slot="label" for="${editSubjId}">Subject</label>
              <m3e-select id="${editSubjId}" class="edit-subject-select" value="${escapeHtml(ev.subject || '')}"></m3e-select>
            </m3e-form-field>
          </div>
        </div>
      </div>
      <div class="event-edit-actions">
        <m3e-button type="button" variant="filled" class="save-edit-btn">Save Changes</m3e-button>
        <m3e-button type="button" variant="outlined" class="cancel-edit-btn">Cancel</m3e-button>
      </div>
    </div>
  `;

  populateSubjectSelect(item.querySelector('.edit-subject-select'), true, ev.subject || '');

  item.querySelector('.save-edit-btn').addEventListener('click', () => saveEditEvent(idx));
  item.querySelector('.cancel-edit-btn').addEventListener('click', () => renderEventsList(_cachedEvents));

  const typeSel = item.querySelector('.edit-type-select');
  const subjCol = item.querySelector('.edit-subject-col');
  typeSel.addEventListener('change', () => {
    subjCol.style.display = NO_SUBJECT_EVENT_TYPES.includes(typeSel.value) ? 'none' : '';
  });

  bindDatePicker(item.querySelector('.edit-datepicker'), item.querySelector('.edit-date-input'));
}

function saveEditEvent(idx) {
  if (!pwdInput.value) {
    alert('Please enter the Admin Password at the top first.');
    pwdInput.focus();
    return;
  }

  const ev = _cachedEvents[idx];
  if (!ev) return;

  const item = document.querySelector(`.event-item[data-index="${idx}"]`);
  if (!item) return;

  const titleInp = item.querySelector('.edit-title-input');
  const dateInp = item.querySelector('.edit-date-input');
  const timeInp = item.querySelector('.edit-time-input');
  const typeSel = item.querySelector('.edit-type-select');
  const subjSel = item.querySelector('.edit-subject-select');

  const newTitle = titleInp ? titleInp.value.trim() : '';
  const newDate = dateInp ? dateInp.value : '';
  const newTime = timeInp ? timeInp.value.trim() : '';
  const newType = typeSel ? typeSel.value : 'exam';
  const newSubj = subjSel && !NO_SUBJECT_EVENT_TYPES.includes(newType) ? subjSel.value : '';

  if (!newTitle) {
    alert('Please enter an event name/title.');
    if (titleInp) titleInp.focus();
    return;
  }
  if (!newDate) {
    alert('Please select a date.');
    if (dateInp) dateInp.focus();
    return;
  }

  const updatedEvent = {
    title: newTitle,
    date: newDate,
    type: newType,
  };
  if (newTime && isValidTimeKey(newTime)) {
    updatedEvent.time = newTime;
  }
  if (newSubj) {
    updatedEvent.subject = newSubj;
  }

  sendToAPI({
    password: pwdInput.value,
    action: 'edit',
    targetTitle: ev.title,
    targetDate: ev.date,
    targetSubject: ev.subject,
    updatedEvent,
  });
}

function renderHolidaysList() {
  const listEl = document.getElementById('holidaysList');
  if (_holidays.length === 0) {
    listEl.innerHTML = '<p class="admin-muted-text">No holidays set.</p>';
    return;
  }
  listEl.innerHTML = '';
  const chipSet = document.createElement('m3e-chip-set');
  chipSet.setAttribute('aria-label', 'Holidays');
  [..._holidays].sort().forEach((date) => {
    const chip = document.createElement('m3e-input-chip');
    chip.setAttribute('removable', '');
    chip.setAttribute('remove-label', `Remove holiday ${date}`);
    chip.setAttribute('value', date);
    chip.textContent = date;
    chip.addEventListener('remove', (e) => {
      e.preventDefault();
      removeHoliday(date);
    });
    chipSet.appendChild(chip);
  });
  listEl.appendChild(chipSet);
}

async function sendToAPI(payload) {
  const statusEl = document.getElementById('status');
  statusEl.textContent = 'Updating events...';
  statusEl.style.color = 'var(--md-sys-color-on-surface-variant)';

  try {
    const res = await fetch('/api/admin/events', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const result = await res.json();
    if (res.ok) {
      statusEl.textContent = 'Success! Events updated.';
      statusEl.style.color = 'var(--color-success)';
      if (payload.action === 'add' || payload.action === 'clear_all') {
        document.getElementById('eventRows').querySelectorAll('.event-row').forEach((r, i) => {
          if (i > 0) r.remove();
        });
        const first = document.querySelector('.event-row');
        if (first) {
          const firstType = first.querySelector('.event-type');
          const firstTypeVal = (firstType && firstType.value) || 'test';
          setSelectValue(first.querySelector('.event-subject'), '');
          const firstTitle = first.querySelector('.event-title');
          firstTitle.value = TYPE_LABELS[firstTypeVal] || firstTypeVal;
          notifyFieldState(firstTitle);
          const firstDate = first.querySelector('.event-date');
          firstDate.value = '';
          notifyFieldState(firstDate);
          const firstPicker = first.querySelector('.event-datepicker');
          if (firstPicker) firstPicker.date = null;
          updateRowFields(first);
        }
      }
      if (result && result.data) {
        applyEventsData(result.data);
      } else {
        await loadData();
      }
    } else {
      statusEl.textContent = result.error || 'Authentication failed.';
      statusEl.style.color = 'var(--md-sys-color-error)';
    }
  } catch {
    statusEl.textContent = 'Network error. Check your connection.';
    statusEl.style.color = 'var(--md-sys-color-error)';
  }
}

document.getElementById('submitEventsBtn').addEventListener('click', (e) => {
  e.preventDefault();

  const events = [];

  eventRowsContainer.querySelectorAll('.event-row').forEach((row) => {
    const type = row.querySelector('.event-type').value;
    const subject = row.querySelector('.event-subject').value;
    const title = row.querySelector('.event-title').value.trim();
    const date = row.querySelector('.event-date').value;
    if (title && date) {
      const ev = { title, date, type };
      if (subject && !NO_SUBJECT_EVENT_TYPES.includes(type)) {
        ev.subject = subject;
      }
      events.push(ev);
    }
  });

  const globalName = document.getElementById('seriesGlobalName').value.trim();
  seriesRows.querySelectorAll('.series-row').forEach((row) => {
    const subject = row.querySelector('.series-subject').value;
    const date = row.querySelector('.series-date').value;
    const timeInp = row.querySelector('.series-time');
    const time = timeInp ? timeInp.value.trim() : '';
    if (subject && date) {
      const ev = {
        title: globalName || subject,
        date,
        type: 'exam',
        subject,
      };
      if (time && isValidTimeKey(time)) {
        ev.time = time;
      }
      events.push(ev);
    }
  });

  if (events.length === 0) {
    alert('Please fill in at least one event.');
    return;
  }

  sendToAPI({ password: pwdInput.value, action: 'add', events });
});

function deleteEvent(title, date, subject) {
  if (!pwdInput.value) {
    alert('Please enter the Admin Password at the top to unlock deletion.');
    pwdInput.focus();
    return;
  }
  if (confirm(`Are you sure you want to delete '${title}'?`)) {
    const payload = { password: pwdInput.value, action: 'delete', targetTitle: title, targetDate: date };
    if (subject) payload.targetSubject = subject;
    sendToAPI(payload);
  }
}

function deleteSeries(title) {
  if (!pwdInput.value) {
    alert('Please enter the Admin Password at the top to unlock deletion.');
    pwdInput.focus();
    return;
  }
  if (confirm(`Delete ALL events in the series '${title}'? This cannot be undone.`)) {
    sendToAPI({ password: pwdInput.value, action: 'delete_series', targetTitle: title });
  }
}

document.getElementById('deleteSelectedBtn').addEventListener('click', () => {
  if (!pwdInput.value) {
    alert('Please enter the Admin Password at the top first.');
    pwdInput.focus();
    return;
  }
  const checked = getCheckedEventCheckboxes();
  if (checked.length === 0) return;
  if (confirm(`Delete ${checked.length} selected event(s)?`)) {
    const targets = [];
    checked.forEach((cb) => {
      const idx = parseInt(cb.dataset.index, 10);
      const ev = _cachedEvents[idx];
      if (ev) targets.push({ title: ev.title, date: ev.date, subject: ev.subject });
    });
    if (targets.length > 0) {
      sendToAPI({ password: pwdInput.value, action: 'delete_multiple', targets });
    }
  }
});

document.getElementById('clearAllBtn').addEventListener('click', () => {
  if (!pwdInput.value) {
    alert('Please enter the Admin Password at the top first.');
    return;
  }
  if (confirm('Delete ALL upcoming events? This cannot be undone.')) {
    sendToAPI({ password: pwdInput.value, action: 'clear_all' });
  }
});

document.getElementById('addHolidayBtn').addEventListener('click', () => {
  const date = document.getElementById('holidayDate').value;
  const endDate = document.getElementById('holidayEndDate').value;
  if (!date) {
    alert('Please select a From date.');
    return;
  }
  if (endDate && endDate < date) {
    alert('To date must be on or after From date.');
    return;
  }
  if (!pwdInput.value) {
    alert('Please enter the Admin Password at the top first.');
    return;
  }
  const payload = { password: pwdInput.value, action: 'add_holiday', holidayDate: date };
  if (endDate) payload.holidayEndDate = endDate;
  sendToAPI(payload);
});

function removeHoliday(date) {
  if (!pwdInput.value) {
    alert('Please enter the Admin Password at the top first.');
    return;
  }
  if (confirm(`Remove holiday on ${date}?`)) {
    sendToAPI({ password: pwdInput.value, action: 'remove_holiday', holidayDate: date });
  }
}

function initExamModeToggle() {
  const toggle = document.getElementById('examModeToggle');
  const status = document.getElementById('examModeStatus');
  if (!toggle) return;

  toggle.checked = Boolean(_settings.forceExamMode);
  status.textContent = _settings.forceExamMode
    ? 'Exam mode is currently forced for all users.'
    : 'Auto-detection is active (exams within 24h trigger mode).';

  if (!toggle.dataset.bound) {
    toggle.dataset.bound = 'true';
    toggle.addEventListener('change', () => {
      if (!pwdInput.value) {
        alert('Please enter the Admin Password at the top first.');
        toggle.checked = !toggle.checked;
        return;
      }
      sendToAPI({
        password: pwdInput.value,
        action: 'update_settings',
        settings: { forceExamMode: Boolean(toggle.checked) },
      });
    });
  }
}

const saveSubBtn = document.getElementById('saveSubBtn');
if (saveSubBtn) {
  saveSubBtn.addEventListener('click', () => {
    const date = document.getElementById('subDate').value;
    const periodSel = document.getElementById('subPeriod');
    const startTime = periodSel ? periodSel.value : '';
    const note = document.getElementById('subNote').value.trim();
    const hourSelects = document.querySelectorAll('#subHoursWrap .admin-sub-hour-select');

    if (!date || !startTime) {
      alert('Please select a date and period.');
      return;
    }

    let substitution;
    if (hourSelects.length > 1) {
      const hourSubjects = [];
      hourSelects.forEach((hSel) => {
        if (hSel.value) hourSubjects.push(hSel.value);
      });
      if (hourSubjects.length !== hourSelects.length) {
        alert('Please select a subject for every hour of the lab.');
        return;
      }
      substitution = { date, startTime, hourSubjects, actualSubject: hourSubjects[0], note };
    } else {
      const actualSubject = document.getElementById('subActualSubject').value;
      if (!actualSubject) {
        alert('Please select an actual subject.');
        return;
      }
      substitution = { date, startTime, actualSubject, note };
    }

    if (!pwdInput.value) {
      alert('Please enter the Admin Password at the top first.');
      return;
    }
    _subViewDate = date;
    sendToAPI({
      password: pwdInput.value,
      action: 'upsert_substitution',
      substitution,
    });
  });
}

const subViewDateInput = document.getElementById('subViewDateInput');
const subViewPrevBtn = document.getElementById('subViewPrevBtn');
const subViewNextBtn = document.getElementById('subViewNextBtn');
const subViewTodayBtn = document.getElementById('subViewTodayBtn');

if (subViewDateInput) {
  subViewDateInput.addEventListener('change', () => {
    if (isValidDateKey(subViewDateInput.value)) {
      _subViewDate = subViewDateInput.value;
      renderSubstitutionsList();
    }
  });
}
if (subViewPrevBtn) {
  subViewPrevBtn.addEventListener('click', () => {
    _subViewDate = shiftSubDateKey(_subViewDate, -1);
    renderSubstitutionsList();
  });
}
if (subViewNextBtn) {
  subViewNextBtn.addEventListener('click', () => {
    _subViewDate = shiftSubDateKey(_subViewDate, 1);
    renderSubstitutionsList();
  });
}
if (subViewTodayBtn) {
  subViewTodayBtn.addEventListener('click', () => {
    _subViewDate = formatDateKey(new Date());
    renderSubstitutionsList();
  });
}

const saveRemBtn = document.getElementById('saveRemBtn');
if (saveRemBtn) {
  saveRemBtn.addEventListener('click', () => {
    const date = document.getElementById('remDate').value;
    const subject = document.getElementById('remSubject').value;
    const startTime = document.getElementById('remStartTime').value.trim() || '14:30';
    const endTime = document.getElementById('remEndTime').value.trim() || '15:30';
    const note = document.getElementById('remNote').value.trim();
    if (!date || !subject) {
      alert('Please select a date and subject for the remedial session.');
      return;
    }
    if (!isValidTimeKey(startTime) || !isValidTimeKey(endTime)) {
      alert('Start and end times must be in HH:MM (24-hour) format.');
      return;
    }
    if (!pwdInput.value) {
      alert('Please enter the Admin Password at the top first.');
      return;
    }
    sendToAPI({
      password: pwdInput.value,
      action: 'upsert_remedial',
      remedial: { date, startTime, endTime, subject, weight: 1, note },
    });
  });
}

loadData();
setMinDates();
initInitialDatePickers();
initExamModeToggle();
if (window.M3Shell && typeof window.M3Shell.initDevViewportSwitcher === 'function') {
  window.M3Shell.initDevViewportSwitcher('devAdminPanel');
}
