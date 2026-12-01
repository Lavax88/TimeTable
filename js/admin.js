const lockScreen = document.getElementById('lockScreen');
const eventBuilder = document.getElementById('eventBuilder');
const pwdInput = document.getElementById('password');
const seriesRows = document.getElementById('seriesRows');
const addSeriesRowBtn = document.getElementById('addSeriesRow');
const eventRowsContainer = document.getElementById('eventRows');
const addEventRowBtn = document.getElementById('addEventRow');
const unlockBtn = document.getElementById('unlockBtn');
const themeToggleBtn = document.getElementById('themeToggle');
const themeToggleIcon = document.getElementById('themeToggleIcon');

function updateThemeToggleIcon(theme) {
  if (!themeToggleIcon) return;
  themeToggleIcon.textContent = theme === 'dark' ? 'light_mode' : 'dark_mode';
}

function applyAdminTheme(theme) {
  const next = theme === 'light' ? 'light' : 'dark';
  if (window.M3Shell && typeof window.M3Shell.syncTheme === 'function') {
    window.M3Shell.syncTheme(next);
  } else {
    try { localStorage.setItem('timetableTheme', next); } catch (_) {}
    document.documentElement.setAttribute('data-theme', next);
    document.documentElement.style.colorScheme = next;
    const m3Theme = document.getElementById('m3Theme');
    if (m3Theme) m3Theme.setAttribute('scheme', next);
  }
  updateThemeToggleIcon(next);
}

updateThemeToggleIcon(document.documentElement.getAttribute('data-theme') || 'dark');

if (themeToggleBtn) {
  themeToggleBtn.addEventListener('click', () => {
    const current = document.documentElement.getAttribute('data-theme') === 'light' ? 'light' : 'dark';
    applyAdminTheme(current === 'dark' ? 'light' : 'dark');
  });
}

async function handleUnlock() {
  const pwd = pwdInput.value.trim();
  if (!pwd) { alert("Please enter a password."); return; }

  unlockBtn.textContent = "Verifying...";
  unlockBtn.disabled = true;

  try {
    const res = await fetch('/api/admin/events', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ password: pwd, action: 'verify' })
    });
    const result = await res.json();

    if (res.ok) {
      lockScreen.style.display = 'none';
      eventBuilder.style.display = 'flex';
      document.getElementById('holidaysSection').style.display = 'block';
      document.getElementById('examToggleSection').style.display = 'block';
    } else {
      alert(result.error || "Incorrect password.");
      unlockBtn.textContent = "Enter dashboard";
      unlockBtn.disabled = false;
    }
  } catch {
    alert("Network error. Check your connection.");
    unlockBtn.textContent = "Enter dashboard";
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

const TYPE_LABELS = {
  exam: 'Exam',
  test: 'Test',
  deadline: 'Deadline',
  general: 'General',
  reminder: 'Reminder'
};

let rowIdCounter = 1;

function formatPickerDate(d) {
  if (!(d instanceof Date) || Number.isNaN(d.getTime())) return '';
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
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
  sel.querySelectorAll('m3e-option').forEach(opt => {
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
    input.value = formatPickerDate(picker.date);
    notifyFieldState(input);
  });
}

function populateSubjectSelect(sel, includeEmpty = true) {
  if (!sel) return;
  sel.innerHTML = '';
  if (includeEmpty) {
    const emptyOpt = document.createElement('m3e-option');
    emptyOpt.setAttribute('value', '');
    emptyOpt.textContent = '(No subject)';
    sel.appendChild(emptyOpt);
  }
  for (const [key, details] of Object.entries(window._subjects || {})) {
    if (key !== "ACT" && key !== "LABCOMBO") {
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
}

function applyEventsData(eventsData) {
  const safe = eventsData || {};
  window._holidays = safe.HOLIDAYS || [];
  window._settings = safe.SETTINGS || {};
  renderEventsList(safe.EVENTS || []);
  renderHolidaysList();
  initExamModeToggle();
}

async function loadData() {
  try {
    const [dataRes, eventsRes] = await Promise.all([
      fetch('/data.json'),
      fetch('/api/events?t=' + Date.now(), { cache: 'no-store' })
    ]);
    const data = await dataRes.json();
    let eventsData = { EVENTS: [], HOLIDAYS: [], SETTINGS: {} };
    if (eventsRes.ok) {
      eventsData = await eventsRes.json();
    }
    window._subjects = data.SUBJECTS;

    document.querySelectorAll('.event-subject').forEach(sel => populateSubjectSelect(sel, true));
    document.querySelectorAll('.series-subject').forEach(sel => populateSubjectSelect(sel, false));

    applyEventsData(eventsData);
  } catch (err) {
    console.error("Failed to load data", err);
  }
}

function getTodayStr() {
  const today = new Date();
  const yyyy = today.getFullYear();
  const mm = String(today.getMonth() + 1).padStart(2, '0');
  const dd = String(today.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

function setMinDates() {
  const min = getTodayStr();
  document.querySelectorAll('.event-datepicker, .series-datepicker, #holidayPicker').forEach(picker => {
    picker.setAttribute('min-date', min);
  });
}

function initInitialDatePickers() {
  document.querySelectorAll('.event-row, .series-row').forEach(row => {
    const picker = row.querySelector('m3e-datepicker');
    const input = row.querySelector('.event-date, .series-date');
    bindDatePicker(picker, input);
  });
  bindDatePicker(document.getElementById('holidayPicker'), document.getElementById('holidayDate'));
}

loadData();
setMinDates();
initInitialDatePickers();

function updateRowFields(row) {
  const typeSel = row.querySelector('.event-type');
  const type = (typeSel && typeSel.value) || 'test';
  const subjectField = row.querySelector('.event-subject-field');
  const subjectSel = row.querySelector('.event-subject');
  const titleInp = row.querySelector('.event-title');
  const noSubjNeeded = ['general', 'reminder'].includes(type);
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

document.addEventListener('change', function(e) {
  if (e.target.matches('.event-type')) {
    updateRowFields(e.target.closest('.event-row'));
  }
  if (e.target.matches('.event-subject')) {
    const row = e.target.closest('.event-row');
    const titleInp = row.querySelector('.event-title');
    const type = (row.querySelector('.event-type').value) || 'test';
    if (e.target.value && e.target.value !== 'General' && !['general', 'reminder'].includes(type)) {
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
      <m3e-datepicker id="event-picker-${id}" class="event-datepicker" variant="auto" min-date="${getTodayStr()}" clearable></m3e-datepicker>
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

eventRowsContainer.addEventListener('click', function(e) {
  if (e.target.closest('.event-remove-btn')) {
    if (eventRowsContainer.querySelectorAll('.event-row').length > 1) {
      e.target.closest('.event-row').remove();
    }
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
      <m3e-datepicker id="series-picker-${id}" class="series-datepicker" variant="auto" min-date="${getTodayStr()}" clearable></m3e-datepicker>
    </div>
    <m3e-icon-button type="button" class="series-remove-btn" aria-label="Remove series date">
      <span class="material-symbols-outlined" aria-hidden="true">close</span>
    </m3e-icon-button>
  `;
  populateSubjectSelect(row.querySelector('.series-subject'), false);
  bindDatePicker(row.querySelector('.series-datepicker'), row.querySelector('.series-date'));
  seriesRows.appendChild(row);
});

seriesRows.addEventListener('click', function(e) {
  if (e.target.closest('.series-remove-btn')) {
    if (seriesRows.querySelectorAll('.series-row').length > 1) {
      e.target.closest('.series-row').remove();
    }
  }
});

const typeShortLabels = {
  exam: 'SERIES',
  test: 'TEST',
  deadline: 'DEADLINE',
  general: 'EVENT',
  reminder: 'REMINDER'
};

function escapeHtml(str) {
  if (str === null || str === undefined) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function isEventExpired(ev) {
  if (!ev || !ev.date) return false;
  const parts = ev.date.split('-').map(Number);
  const expiry = new Date(parts[0], parts[1] - 1, parts[2], 13, 30, 0, 0).getTime();
  return Date.now() >= expiry;
}

function getCheckedEventCheckboxes() {
  return Array.from(document.querySelectorAll('.event-checkbox')).filter(cb => cb.checked);
}

function renderEventsList(events) {
  const listEl = document.getElementById('eventsList');
  const activeEvents = (events || []).filter(e => !isEventExpired(e));
  window._cachedEvents = activeEvents;

  const clearAllBtn = document.getElementById('clearAllBtn');
  const deleteSelectedBtn = document.getElementById('deleteSelectedBtn');

  if (activeEvents.length === 0) {
    listEl.innerHTML = `<p class="admin-muted-text">No upcoming events found.</p>`;
    if (deleteSelectedBtn) deleteSelectedBtn.style.display = 'none';
    if (clearAllBtn) clearAllBtn.style.display = 'none';
    return;
  }

  if (clearAllBtn) clearAllBtn.style.display = 'inline-flex';
  listEl.innerHTML = '';

  const examTitleCount = {};
  activeEvents.forEach(ev => {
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
    const typeLabel = typeShortLabels[ev.type] || (ev.type || '').toUpperCase();
    const isSeries = ev.type === 'exam' && examTitleCount[ev.title] > 1;

    const subtitleParts = [ev.date, typeLabel];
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
          ${isSeries ? `<m3e-button type="button" variant="tonal" size="small" class="danger-tonal-btn admin-btn-series">Delete All</m3e-button>` : ''}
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

function updateDeleteSelectedBtn() {
  const checked = getCheckedEventCheckboxes().length;
  const btn = document.getElementById('deleteSelectedBtn');
  if (btn) btn.style.display = checked > 0 ? 'inline-flex' : 'none';
}

window.startEditEvent = function(idx) {
  if (!pwdInput.value) {
    alert("Please enter the Admin Password at the top first to edit events.");
    pwdInput.focus();
    return;
  }

  const ev = window._cachedEvents[idx];
  if (!ev) return;

  const item = document.querySelector(`.event-item[data-index="${idx}"]`);
  if (!item) return;

  item.classList.add('editing');

  let subjectOptions = '<m3e-option value="">(No subject)</m3e-option>';
  for (const [key, details] of Object.entries(window._subjects || {})) {
    if (key !== "ACT" && key !== "LABCOMBO") {
      const selected = ev.subject === details.name ? 'selected' : '';
      subjectOptions += `<m3e-option value="${escapeHtml(details.name)}" ${selected}>${escapeHtml(details.name)}</m3e-option>`;
    }
  }
  subjectOptions += `<m3e-option value="General" ${ev.subject === 'General' ? 'selected' : ''}>General / Other</m3e-option>`;

  const isNoSubj = ['general', 'reminder'].includes(ev.type);
  const editPickerId = `edit-picker-${idx}`;
  const editDateId = `edit-date-${idx}`;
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
              <m3e-select id="${editSubjId}" class="edit-subject-select" value="${escapeHtml(ev.subject || '')}">
                ${subjectOptions}
              </m3e-select>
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

  item.querySelector('.save-edit-btn').addEventListener('click', () => saveEditEvent(idx));
  item.querySelector('.cancel-edit-btn').addEventListener('click', () => cancelEditEvent(idx));

  const typeSel = item.querySelector('.edit-type-select');
  const subjCol = item.querySelector('.edit-subject-col');
  typeSel.addEventListener('change', () => {
    const hide = ['general', 'reminder'].includes(typeSel.value);
    subjCol.style.display = hide ? 'none' : '';
  });

  bindDatePicker(item.querySelector('.edit-datepicker'), item.querySelector('.edit-date-input'));
};

window.cancelEditEvent = function() {
  renderEventsList(window._cachedEvents);
};

window.saveEditEvent = function(idx) {
  if (!pwdInput.value) {
    alert("Please enter the Admin Password at the top first.");
    pwdInput.focus();
    return;
  }

  const ev = window._cachedEvents[idx];
  if (!ev) return;

  const item = document.querySelector(`.event-item[data-index="${idx}"]`);
  if (!item) return;

  const titleInp = item.querySelector('.edit-title-input');
  const dateInp = item.querySelector('.edit-date-input');
  const typeSel = item.querySelector('.edit-type-select');
  const subjSel = item.querySelector('.edit-subject-select');

  const newTitle = titleInp ? titleInp.value.trim() : '';
  const newDate = dateInp ? dateInp.value : '';
  const newType = typeSel ? typeSel.value : 'exam';
  const newSubj = subjSel && !['general', 'reminder'].includes(newType) ? subjSel.value : '';

  if (!newTitle) {
    alert("Please enter an event name/title.");
    if (titleInp) titleInp.focus();
    return;
  }
  if (!newDate) {
    alert("Please select a date.");
    if (dateInp) dateInp.focus();
    return;
  }

  const updatedEvent = {
    title: newTitle,
    date: newDate,
    type: newType,
  };
  if (newSubj) {
    updatedEvent.subject = newSubj;
  }

  sendToAPI({
    password: pwdInput.value,
    action: 'edit',
    targetTitle: ev.title,
    targetDate: ev.date,
    targetSubject: ev.subject,
    updatedEvent: updatedEvent
  });
};

function renderHolidaysList() {
  const listEl = document.getElementById('holidaysList');
  const holidays = window._holidays || [];
  if (holidays.length === 0) {
    listEl.innerHTML = `<p class="admin-muted-text">No holidays set.</p>`;
    return;
  }
  listEl.innerHTML = '';
  const chipSet = document.createElement('m3e-chip-set');
  chipSet.setAttribute('aria-label', 'Holidays');
  [...holidays].sort().forEach(date => {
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
  statusEl.textContent = "Updating events...";
  statusEl.style.color = "var(--md-sys-color-on-surface-variant, var(--color-muted))";

  try {
    const res = await fetch('/api/admin/events', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    const result = await res.json();
    if (res.ok) {
      statusEl.textContent = "Success! Events updated.";
      statusEl.style.color = "var(--oop, var(--color-success))";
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
      statusEl.textContent = result.error || "Authentication failed.";
      statusEl.style.color = "var(--md-sys-color-error, var(--color-error))";
    }
  } catch (err) {
    statusEl.textContent = "Network error. Check your connection.";
    statusEl.style.color = "var(--md-sys-color-error, var(--color-error))";
  }
}

document.getElementById('submitEventsBtn').addEventListener('click', (e) => {
  e.preventDefault();

  const events = [];

  eventRowsContainer.querySelectorAll('.event-row').forEach(row => {
    const type = row.querySelector('.event-type').value;
    const subject = row.querySelector('.event-subject').value;
    const title = row.querySelector('.event-title').value.trim();
    const date = row.querySelector('.event-date').value;
    if (title && date) {
      const ev = { title: title, date: date, type: type };
      if (subject && !['general', 'reminder'].includes(type)) {
        ev.subject = subject;
      }
      events.push(ev);
    }
  });

  const globalName = document.getElementById('seriesGlobalName').value.trim();
  seriesRows.querySelectorAll('.series-row').forEach(row => {
    const subject = row.querySelector('.series-subject').value;
    const date = row.querySelector('.series-date').value;
    if (subject && date) {
      const title = globalName || subject;
      events.push({ title: title, date: date, type: 'exam', subject: subject });
    }
  });

  if (events.length === 0) {
    alert("Please fill in at least one event.");
    return;
  }

  sendToAPI({ password: pwdInput.value, action: 'add', events: events });
});

window.deleteEvent = function(title, date, subject) {
  if (!pwdInput.value) {
    alert("Please enter the Admin Password at the top to unlock deletion.");
    pwdInput.focus();
    return;
  }
  if (confirm(`Are you sure you want to delete '${title}'?`)) {
    const payload = { password: pwdInput.value, action: 'delete', targetTitle: title, targetDate: date };
    if (subject) payload.targetSubject = subject;
    sendToAPI(payload);
  }
};

window.deleteSeries = function(title) {
  if (!pwdInput.value) {
    alert("Please enter the Admin Password at the top to unlock deletion.");
    pwdInput.focus();
    return;
  }
  if (confirm(`Delete ALL events in the series '${title}'? This cannot be undone.`)) {
    sendToAPI({ password: pwdInput.value, action: 'delete_series', targetTitle: title });
  }
};

document.getElementById('deleteSelectedBtn').addEventListener('click', () => {
  if (!pwdInput.value) { alert("Please enter the Admin Password at the top first."); pwdInput.focus(); return; }
  const checked = getCheckedEventCheckboxes();
  if (checked.length === 0) return;
  if (confirm(`Delete ${checked.length} selected event(s)?`)) {
    const targets = [];
    checked.forEach(cb => {
      const idx = parseInt(cb.dataset.index, 10);
      const ev = window._cachedEvents[idx];
      if (ev) targets.push({ title: ev.title, date: ev.date, subject: ev.subject });
    });
    if (targets.length > 0) {
      sendToAPI({ password: pwdInput.value, action: 'delete_multiple', targets: targets });
    }
  }
});

document.getElementById('clearAllBtn').addEventListener('click', () => {
  if (!pwdInput.value) { alert("Please enter the Admin Password at the top first."); return; }
  if (confirm("Delete ALL upcoming events? This cannot be undone.")) {
    sendToAPI({ password: pwdInput.value, action: 'clear_all' });
  }
});

document.getElementById('addHolidayBtn').addEventListener('click', () => {
  const date = document.getElementById('holidayDate').value;
  if (!date) { alert("Please select a date."); return; }
  if (!pwdInput.value) { alert("Please enter the Admin Password at the top first."); return; }
  sendToAPI({ password: pwdInput.value, action: 'add_holiday', holidayDate: date });
});

window.removeHoliday = function(date) {
  if (!pwdInput.value) { alert("Please enter the Admin Password at the top first."); return; }
  if (confirm(`Remove holiday on ${date}?`)) {
    sendToAPI({ password: pwdInput.value, action: 'remove_holiday', holidayDate: date });
  }
};

/* ---------- Exam Mode Toggle ---------- */
function initExamModeToggle() {
  const toggle = document.getElementById('examModeToggle');
  const status = document.getElementById('examModeStatus');
  if (!toggle) return;

  if (window._settings) {
    toggle.checked = Boolean(window._settings.forceExamMode);
    status.textContent = window._settings.forceExamMode
      ? 'Exam mode is currently forced for all users.'
      : 'Auto-detection is active (exams within 1 day trigger mode).';
  }

  if (!toggle.dataset.bound) {
    toggle.dataset.bound = 'true';
    toggle.addEventListener('change', () => {
      if (!pwdInput.value) {
        alert("Please enter the Admin Password at the top first.");
        toggle.checked = !toggle.checked;
        return;
      }
      sendToAPI({
        password: pwdInput.value,
        action: 'update_settings',
        settings: { forceExamMode: Boolean(toggle.checked) }
      });
    });
  }
}

initExamModeToggle();

/* ---------- Dev Viewport Switcher (DEV-ONLY) ---------- */
(function initAdminDevViewport() {
  const isDev = location.search.includes('dev=1')
    || location.hostname === 'localhost'
    || location.hostname === '127.0.0.1';
  const panel = document.getElementById('devAdminPanel');
  if (!isDev || !panel) return;
  panel.style.display = '';

  const viewportBtns = panel.querySelectorAll('#devViewportGroup m3e-button[data-viewport]');
  const saved = (typeof ClientStore !== 'undefined' && ClientStore.getDevViewport()) || 'auto';

  function setViewport(mode) {
    document.body.classList.remove('dev-mobile-ui', 'dev-desktop-ui');
    if (mode === 'mobile') document.body.classList.add('dev-mobile-ui');
    else if (mode === 'desktop') document.body.classList.add('dev-desktop-ui');

    viewportBtns.forEach((btn) => {
      const isSelected = btn.dataset.viewport === mode;
      btn.classList.toggle('active', isSelected);
      btn.selected = isSelected;
      btn.setAttribute('aria-checked', String(isSelected));
    });
  }

  setViewport(saved);

  viewportBtns.forEach((btn) => {
    btn.addEventListener('click', () => {
      const mode = btn.dataset.viewport;
      if (typeof ClientStore !== 'undefined') {
        ClientStore.setDevViewport(mode === 'auto' ? '' : mode);
      }
      setViewport(mode);
    });
  });
})();
