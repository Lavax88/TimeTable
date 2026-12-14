/**
 * Attendance View Controller
 * Connects AttendanceEngine, ScheduleEngine, ClientStore, and timetable/admin data
 * to the dedicated Attendance section in index.html.
 */

const store = window.ClientStore;
const AE = window.AttendanceEngine;
const SE = window.ScheduleEngine;

let _data = {
  subjects: {},
  schedule: {},
  accent: {},
  events: [],
  holidays: [],
  substitutions: [],
  remedials: [],
};

let _selectedDate = '';
let _activeSubPeriod = null;
let _onboardingPromptShown = false;

function escapeHtml(str) {
  if (str === null || str === undefined) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function getTodayKey() {
  const devDate = store && typeof store.getDevTestDate === 'function' ? store.getDevTestDate() : null;
  const now = devDate || new Date();
  return SE.formatDateKey(now);
}

function shiftDateKey(dateStr, deltaDays) {
  const d = SE.toLocalDate(dateStr, 12, 0, 0) || new Date();
  d.setDate(d.getDate() + deltaDays);
  return SE.formatDateKey(d);
}

function getProfileAndThreshold() {
  const profile = store.getAttendanceProfile();
  const effectiveProfile = profile || 'boys';
  return {
    isOnboarded: profile !== null,
    profile: effectiveProfile,
    threshold: AE.getThresholdForProfile(effectiveProfile),
  };
}

function getAccentVar(subjectKey) {
  const subj = _data.subjects[subjectKey];
  if (subj && subj.accentKey && _data.accent[subj.accentKey]) {
    return _data.accent[subj.accentKey][0];
  }
  return 'var(--md-sys-color-primary)';
}

function setProgress(el, value) {
  if (!el) return;
  const v = Math.max(0, Math.min(100, Number(value) || 0));
  el.value = v;
  el.setAttribute('value', String(v));
}

function openDialog(id) {
  const el = document.getElementById(id);
  if (!el) return;
  if (typeof el.show === 'function') {
    el.show();
  } else {
    el.setAttribute('open', '');
  }
}

function closeDialog(id) {
  const el = document.getElementById(id);
  if (!el) return;
  if (typeof el.hide === 'function') {
    el.hide();
  } else {
    el.removeAttribute('open');
  }
}

function renderOnboardingAndHeader() {
  const { profile, threshold } = getProfileAndThreshold();
  const profileBtn = document.getElementById('attProfileBtn');
  if (profileBtn) {
    profileBtn.textContent = profile === 'girls' ? `Female · ${threshold}%` : `Male · ${threshold}%`;
  }
}

function maybeShowOnboardingPopup() {
  if (_onboardingPromptShown) return;
  const view = document.getElementById('view-attendance');
  if (!view || !view.classList.contains('m3-view--active')) return;
  if (store.getAttendanceProfile() === null) {
    _onboardingPromptShown = true;
    openDialog('attOnboardingDialog');
  }
}

function renderStatsAndGrid() {
  const { threshold } = getProfileAndThreshold();
  const stats = AE.computeSubjectStats({
    subjects: _data.subjects,
    schedule: _data.schedule,
    holidays: _data.holidays,
    records: store.getAttendanceRecords(),
    adminSubs: _data.substitutions,
    localSubs: store.getLocalSubstitutions(),
    remedials: _data.remedials,
    events: _data.events,
    offsets: store.getAttendanceOffsets(),
    thresholdPercent: threshold,
  });

  // Overall summary
  const pctEl = document.getElementById('attOverallPct');
  const metaEl = document.getElementById('attOverallMeta');
  const ringEl = document.getElementById('attOverallRing');
  const eligEl = document.getElementById('attEligibleCount');
  const riskEl = document.getElementById('attShortageCount');

  if (pctEl) {
    pctEl.textContent = stats.overall.percentage === null ? '—' : `${Math.round(stats.overall.percentage)}%`;
  }
  if (metaEl) {
    metaEl.textContent = `${stats.overall.attended} / ${stats.overall.total} hrs logged · Target ${threshold}%`;
  }
  setProgress(ringEl, stats.overall.percentage || 0);
  if (ringEl) {
    ringEl.classList.toggle('is-risk', stats.overall.status === 'shortage');
  }
  if (eligEl) {
    eligEl.textContent = `${stats.overall.eligibleCount} eligible`;
  }
  if (riskEl) {
    riskEl.style.display = stats.overall.shortageCount > 0 ? '' : 'none';
    riskEl.textContent = `${stats.overall.shortageCount} at risk`;
  }

  // Per-subject cards
  const grid = document.getElementById('attSubjectsGrid');
  if (!grid) return;
  grid.innerHTML = '';

  stats.subjects.forEach((s) => {
    const card = document.createElement('m3e-card');
    card.className = `att-subj-card att-subj-card--${s.status}`;
    card.setAttribute('variant', 'filled');
    card.style.setProperty('--att-accent', getAccentVar(s.key));

    const pctText = s.percentage === null ? '—' : `${s.percentage.toFixed(1)}%`;
    let guidanceHtml = '<span class="att-guidance att-guidance--empty">No classes logged yet</span>';
    if (s.status === 'safe') {
      guidanceHtml = s.safeBunks > 0
        ? `<span class="att-guidance att-guidance--safe">Can miss ${s.safeBunks} hr${s.safeBunks === 1 ? '' : 's'}</span>`
        : '<span class="att-guidance att-guidance--safe">On target — don’t miss next</span>';
    } else if (s.status === 'shortage') {
      guidanceHtml = `<span class="att-guidance att-guidance--risk">Need ${s.classesNeeded} more hr${s.classesNeeded === 1 ? '' : 's'}</span>`;
    }

    const dlBadge = s.dutyLeaveHours > 0 ? `<span class="att-mini-badge att-mini-badge--dl">DL ${s.dutyLeaveHours}h</span>` : '';
    const offsetBadge = s.offset && s.offset.total > 0 ? `<span class="att-mini-badge">Offset ${s.offset.attended}/${s.offset.total}</span>` : '';
    const barVal = s.percentage === null ? 0 : Math.min(100, s.percentage).toFixed(1);

    card.innerHTML = `
      <div class="att-subj-inner">
        <div class="att-subj-top">
          <span class="seg-accent att-subj-accent" style="background:var(--att-accent)"></span>
          <div class="att-subj-titles">
            <span class="att-subj-code">${escapeHtml(s.chipLabel === 'Lab' ? s.key : s.chipLabel)}</span>
            <h3 class="att-subj-name">${escapeHtml(s.name)}</h3>
          </div>
          <span class="att-subj-pct num">${pctText}</span>
        </div>
        <div class="att-bar-wrap">
          <m3e-linear-progress-indicator class="att-subj-bar" variant="wavy" value="${barVal}" max="100"></m3e-linear-progress-indicator>
          <span class="att-threshold-tick" style="left:${threshold}%" title="Minimum ${threshold}%"></span>
        </div>
        <div class="att-subj-bottom">
          <span class="att-subj-hrs num">${s.attended} / ${s.total} hrs ${dlBadge} ${offsetBadge}</span>
          ${guidanceHtml}
        </div>
      </div>
    `;
    grid.appendChild(card);
  });
}

function renderDailyLogger() {
  if (!_selectedDate) {
    _selectedDate = getTodayKey();
  }

  const dateInput = document.getElementById('attDateInput');
  if (dateInput && dateInput.value !== _selectedDate) {
    dateInput.value = _selectedDate;
  }

  const dayMeta = document.getElementById('attDayMeta');
  const container = document.getElementById('attDayPeriods');
  const markAllBtn = document.getElementById('attMarkAllPresentBtn');
  const markAllAbsentBtn = document.getElementById('attMarkAllAbsentBtn');
  if (!container) return;

  const dayName = AE.getDayNameForDate(_selectedDate);
  const isHoliday = SE.isHolidayDate(_selectedDate, _data.holidays);
  const periods = AE.getPeriodsForDate(
    _selectedDate,
    _data.schedule,
    _data.subjects,
    _data.holidays,
    _data.substitutions,
    store.getLocalSubstitutions(),
    _data.remedials,
    _data.events
  );

  if (dayMeta) {
    if (isHoliday) {
      dayMeta.textContent = `${dayName} · Holiday`;
    } else if (periods.some(p => p.isExam)) {
      dayMeta.textContent = `${dayName} · Series Exam Day (6 hrs)`;
    } else if (periods.length === 0) {
      dayMeta.textContent = `${dayName} · No tracked classes scheduled`;
    } else {
      dayMeta.textContent = `${dayName} · ${periods.length} period${periods.length === 1 ? '' : 's'}`;
    }
  }

  if (markAllBtn) {
    markAllBtn.disabled = isHoliday || periods.filter(p => !p.isCancelled).length === 0;
  }
  if (markAllAbsentBtn) {
    markAllAbsentBtn.disabled = isHoliday || periods.filter(p => !p.isCancelled).length === 0;
  }

  if (isHoliday) {
    container.innerHTML = `
      <m3e-callout class="att-holiday-callout" variant="secondary" role="status">
        <m3e-icon slot="icon" name="event_busy"></m3e-icon>
        <span slot="label">Holiday</span>
        <span>No classes on ${_selectedDate}. Attendance is paused for this day.</span>
      </m3e-callout>
    `;
    return;
  }

  if (periods.length === 0) {
    container.innerHTML = '<p class="att-empty-day">No tracked classes on this date.</p>';
    return;
  }

  const records = store.getAttendanceRecords();
  container.innerHTML = '';

  periods.forEach((p) => {
    const isSplitHour = Boolean(p.baseSlotKey && p.hourCount > 1);
    const currentMark = records[p.slotKey] || (isSplitHour ? records[p.baseSlotKey] : '') || '';
    const effSubj = _data.subjects[p.effectiveSubject];
    const effName = p.isCancelled
      ? 'Cancelled (No Class)'
      : (effSubj ? effSubj.name : p.effectiveSubject);

    const badges = [];
    if (p.isExam) badges.push('<span class="att-mini-badge att-mini-badge--exam">Series Exam · 6h</span>');
    if (p.isRemedial) badges.push('<span class="att-mini-badge att-mini-badge--remedial">Remedial</span>');
    if (isSplitHour) {
      badges.push(`<span class="att-mini-badge att-mini-badge--hour">Hour ${p.hourIndex + 1}/${p.hourCount}</span>`);
    }
    if (p.isSubstituted) {
      const src = p.subSource === 'local' ? 'Personal' : 'Admin';
      const subTarget = p.effectiveSubject === AE.CANCELLED_KEY ? 'Free' : p.effectiveSubject;
      badges.push(`<span class="att-mini-badge att-mini-badge--sub">Sub (${src}): ${escapeHtml(p.originalSubject)} → ${escapeHtml(subTarget)}</span>`);
    }

    const item = document.createElement('m3e-list-item');
    item.className = `card att-period-item${p.isCancelled ? ' att-period-item--cancelled' : ''}`;
    const accentColor = p.isCancelled ? 'var(--md-sys-color-outline)' : getAccentVar(p.effectiveSubject);
    item.style.setProperty('--att-accent', accentColor);

    const statusButtons = [
      { code: 'P', title: 'Present' },
      { code: 'A', title: 'Absent' },
      { code: 'DL', title: 'Duty Leave' },
      { code: 'C', title: 'Cancelled' },
    ].map(({ code, title }) => {
      const active = !p.isCancelled && currentMark === code;
      return `
      <m3e-button
        variant="${active ? 'filled' : 'outlined'}"
        size="extra-small"
        class="att-status-m3 att-status-m3--${code.toLowerCase()}${active ? ' is-active' : ''}"
        aria-pressed="${active ? 'true' : 'false'}"
        data-status="${code}"
        title="${title}"
        aria-label="${title}"${p.isCancelled ? ' disabled aria-disabled="true"' : ''}
      >${code}</m3e-button>
    `;
    }).join('');

    item.innerHTML = `
      <div slot="leading" class="seg-leading">
        <span class="seg-accent" style="background:${accentColor}"></span>
        <div class="seg-time num">
          <span>${SE.fmt(p.start)}</span>
          <span>${SE.fmt(p.end)}</span>
        </div>
      </div>
      <span class="subj-name">${escapeHtml(effName)}</span>
      <div slot="supporting-text" class="att-period-supporting">
        <div class="att-period-badges">${badges.join(' ')}${p.note ? `<span class="att-period-note">${escapeHtml(p.note)}</span>` : ''}</div>
        <div class="att-period-controls">
          <m3e-button-group variant="standard" size="extra-small" class="att-status-group" aria-label="Mark attendance for ${escapeHtml(effName)}">
            ${statusButtons}
          </m3e-button-group>
          <m3e-icon-button class="att-swap-btn" title="Substitute lecture" aria-label="Substitute lecture">
            <span class="material-symbols-outlined" aria-hidden="true">swap_horiz</span>
          </m3e-icon-button>
        </div>
      </div>
    `;

    item.querySelectorAll('.att-status-m3').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        if (p.isCancelled) return;
        e.stopPropagation();
        const chosen = btn.dataset.status;
        const latestRecords = store.getAttendanceRecords();
        const baseMark = isSplitHour ? (latestRecords[p.baseSlotKey] || '') : '';
        const latestMark = latestRecords[p.slotKey] || baseMark || '';
        const nextMark = latestMark === chosen ? '' : chosen;

        if (isSplitHour && baseMark) {
          // Migrate legacy single-slot mark to sibling hours before overriding this individual hour
          const bulk = { [p.baseSlotKey]: null };
          for (let i = 0; i < p.hourCount; i++) {
            if (Array.isArray(p.hourSubjects) && p.hourSubjects[i] === AE.CANCELLED_KEY) continue;
            const sibKey = AE.makeSlotKey(p.date, p.start, i);
            if (sibKey !== p.slotKey && !latestRecords[sibKey]) {
              bulk[sibKey] = baseMark;
            }
          }
          bulk[p.slotKey] = nextMark || null;
          store.setAttendanceRecordsBulk(bulk);
        } else if (nextMark) {
          store.setAttendanceRecord(p.slotKey, nextMark);
        } else {
          store.clearAttendanceRecord(p.slotKey);
        }

        // Update only this row's buttons in place (controlled variant + aria-pressed, no toggle double-flip)
        item.querySelectorAll('.att-status-m3').forEach((other) => {
          const isActive = other.dataset.status === nextMark;
          other.classList.toggle('is-active', isActive);
          other.setAttribute('variant', isActive ? 'filled' : 'outlined');
          other.variant = isActive ? 'filled' : 'outlined';
          other.setAttribute('aria-pressed', isActive ? 'true' : 'false');
        });

        renderStatsAndGrid();
      });
    });

    item.querySelector('.att-swap-btn').addEventListener('click', (e) => {
      e.stopPropagation();
      openSubDialog(p);
    });

    container.appendChild(item);
  });
}

function populateM3SubjectSelect(sel, selectedValue) {
  if (!sel) return;
  sel.innerHTML = '';
  const tracked = AE.getTrackedSubjects(_data.subjects);
  for (const [key, details] of Object.entries(tracked)) {
    const opt = document.createElement('m3e-option');
    opt.setAttribute('value', key);
    opt.textContent = `${key} — ${details.name}`;
    if (key === selectedValue) opt.setAttribute('selected', '');
    sel.appendChild(opt);
  }
  const cancelOpt = document.createElement('m3e-option');
  cancelOpt.setAttribute('value', AE.CANCELLED_KEY);
  cancelOpt.textContent = 'CANCELLED (No Class)';
  if (selectedValue === AE.CANCELLED_KEY) cancelOpt.setAttribute('selected', '');
  sel.appendChild(cancelOpt);
  sel.value = selectedValue;
  const field = sel.closest && sel.closest('m3e-form-field');
  if (field && typeof field.notifyControlStateChange === 'function') {
    field.notifyControlStateChange();
  }
}

function openSubDialog(period) {
  _activeSubPeriod = period;
  const info = document.getElementById('attSubDialogInfo');
  const singleWrap = document.getElementById('attSubSingleWrap');
  const hoursWrap = document.getElementById('attSubHoursWrap');
  const sel = document.getElementById('attSubSubjectSelect');
  const noteInput = document.getElementById('attSubNoteInput');

  const totalHours = period.hourCount || period.weight;
  const subSlotKey = period.baseSlotKey || period.slotKey;
  const isMultiHour = totalHours > 1;
  if (info) {
    info.textContent = isMultiHour
      ? `${period.date} · ${SE.fmt(period.start)}–${SE.fmt(period.end)} (${period.originalSubject}). Set a subject for each hour if substituted separately.`
      : `${period.date} · ${SE.fmt(period.start)}–${SE.fmt(period.end)} (Scheduled: ${period.originalSubject}). Local override takes priority over admin substitutions.`;
  }

  if (singleWrap && hoursWrap) {
    if (isMultiHour) {
      singleWrap.style.display = 'none';
      hoursWrap.style.display = 'flex';
      hoursWrap.innerHTML = '';
      for (let i = 0; i < totalHours; i++) {
        const currentHourSubj = Array.isArray(period.hourSubjects) && period.hourSubjects[i]
          ? period.hourSubjects[i]
          : period.effectiveSubject;
        const field = document.createElement('m3e-form-field');
        field.setAttribute('variant', 'outlined');
        field.setAttribute('hide-subscript', 'always');
        const label = document.createElement('label');
        label.setAttribute('slot', 'label');
        label.textContent = `Hour ${i + 1}`;
        const hSel = document.createElement('m3e-select');
        hSel.className = 'att-sub-hour-select';
        hSel.dataset.hourIndex = String(i);
        field.appendChild(label);
        field.appendChild(hSel);
        hoursWrap.appendChild(field);
        populateM3SubjectSelect(hSel, currentHourSubj);
      }
    } else {
      singleWrap.style.display = '';
      hoursWrap.style.display = 'none';
      populateM3SubjectSelect(sel, period.effectiveSubject);
    }
  }

  if (noteInput) {
    const existingLocal = store.getLocalSubstitutions()[subSlotKey];
    noteInput.value = (existingLocal && existingLocal.note) || '';
  }
  openDialog('attSubDialog');
}

function openOffsetsDialog() {
  const form = document.getElementById('attOffsetsForm');
  if (!form) return;
  const tracked = AE.getTrackedSubjects(_data.subjects);
  const offsets = store.getAttendanceOffsets();
  form.innerHTML = '';

  for (const [key, details] of Object.entries(tracked)) {
    const existing = offsets[key] || { attended: 0, total: 0 };
    const row = document.createElement('div');
    row.className = 'att-offset-row';
    row.innerHTML = `
      <span class="att-offset-subj" title="${escapeHtml(details.name)}">${escapeHtml(key)}</span>
      <m3e-form-field variant="outlined" hide-subscript="always">
        <label slot="label">Att.</label>
        <input type="number" min="0" max="999" class="att-off-att num" data-subj="${escapeHtml(key)}" value="${existing.attended}" aria-label="${escapeHtml(key)} attended hours">
      </m3e-form-field>
      <span class="att-offset-slash">/</span>
      <m3e-form-field variant="outlined" hide-subscript="always">
        <label slot="label">Total</label>
        <input type="number" min="0" max="999" class="att-off-tot num" data-subj="${escapeHtml(key)}" value="${existing.total}" aria-label="${escapeHtml(key)} total hours">
      </m3e-form-field>
    `;
    form.appendChild(row);
  }
  openDialog('attOffsetsDialog');
}

function renderAll() {
  renderOnboardingAndHeader();
  renderStatsAndGrid();
  renderDailyLogger();
}

function bindEvents() {
  const chooseBoys = document.getElementById('attChooseBoysBtn');
  const chooseGirls = document.getElementById('attChooseGirlsBtn');
  const profileBtn = document.getElementById('attProfileBtn');

  if (chooseBoys) {
    chooseBoys.addEventListener('click', () => {
      store.setAttendanceProfile('boys');
      closeDialog('attOnboardingDialog');
      renderAll();
    });
  }
  if (chooseGirls) {
    chooseGirls.addEventListener('click', () => {
      store.setAttendanceProfile('girls');
      closeDialog('attOnboardingDialog');
      renderAll();
    });
  }
  if (profileBtn) {
    profileBtn.addEventListener('click', () => {
      const { profile } = getProfileAndThreshold();
      store.setAttendanceProfile(profile === 'girls' ? 'boys' : 'girls');
      renderAll();
    });
  }

  // Date navigation
  const dateInput = document.getElementById('attDateInput');
  const prevBtn = document.getElementById('attPrevDayBtn');
  const nextBtn = document.getElementById('attNextDayBtn');
  const todayBtn = document.getElementById('attTodayBtn');
  const markAllBtn = document.getElementById('attMarkAllPresentBtn');
  const markAllAbsentBtn = document.getElementById('attMarkAllAbsentBtn');

  if (dateInput) {
    dateInput.addEventListener('change', () => {
      if (SE.isValidDateKey(dateInput.value)) {
        _selectedDate = dateInput.value;
        renderDailyLogger();
      }
    });
  }
  if (prevBtn) {
    prevBtn.addEventListener('click', () => {
      _selectedDate = shiftDateKey(_selectedDate || getTodayKey(), -1);
      renderDailyLogger();
    });
  }
  if (nextBtn) {
    nextBtn.addEventListener('click', () => {
      _selectedDate = shiftDateKey(_selectedDate || getTodayKey(), 1);
      renderDailyLogger();
    });
  }
  if (todayBtn) {
    todayBtn.addEventListener('click', () => {
      _selectedDate = getTodayKey();
      renderDailyLogger();
    });
  }
  if (markAllBtn) {
    markAllBtn.addEventListener('click', () => {
      const periods = AE.getPeriodsForDate(
        _selectedDate,
        _data.schedule,
        _data.subjects,
        _data.holidays,
        _data.substitutions,
        store.getLocalSubstitutions(),
        _data.remedials,
        _data.events
      );
      const bulk = {};
      periods.forEach((p) => {
        if (!p.isCancelled && AE.isTrackedSubject(p.effectiveSubject)) {
          bulk[p.slotKey] = AE.STATUS.PRESENT;
        }
      });
      store.setAttendanceRecordsBulk(bulk);
      renderStatsAndGrid();
      renderDailyLogger();
    });
  }
  if (markAllAbsentBtn) {
    markAllAbsentBtn.addEventListener('click', () => {
      const periods = AE.getPeriodsForDate(
        _selectedDate,
        _data.schedule,
        _data.subjects,
        _data.holidays,
        _data.substitutions,
        store.getLocalSubstitutions(),
        _data.remedials,
        _data.events
      );
      const bulk = {};
      periods.forEach((p) => {
        if (!p.isCancelled && AE.isTrackedSubject(p.effectiveSubject)) {
          bulk[p.slotKey] = AE.STATUS.ABSENT;
        }
      });
      store.setAttendanceRecordsBulk(bulk);
      renderStatsAndGrid();
      renderDailyLogger();
    });
  }

  // Offsets dialog
  const offsetsBtn = document.getElementById('attOffsetsBtn');
  const offsetsClose = document.getElementById('attOffsetsCloseBtn');
  const offsetsSave = document.getElementById('attOffsetsSaveBtn');
  if (offsetsBtn) offsetsBtn.addEventListener('click', openOffsetsDialog);
  if (offsetsClose) offsetsClose.addEventListener('click', () => closeDialog('attOffsetsDialog'));
  if (offsetsSave) {
    offsetsSave.addEventListener('click', () => {
      document.querySelectorAll('#attOffsetsForm .att-offset-row').forEach((row) => {
        const attInput = row.querySelector('.att-off-att');
        const totInput = row.querySelector('.att-off-tot');
        if (!attInput || !totInput) return;
        store.setAttendanceOffset(attInput.dataset.subj, attInput.value, totInput.value);
      });
      closeDialog('attOffsetsDialog');
      renderStatsAndGrid();
    });
  }

  // Local substitution dialog
  const subSave = document.getElementById('attSubSaveBtn');
  const subClear = document.getElementById('attSubClearBtn');
  if (subSave) {
    subSave.addEventListener('click', () => {
      const sel = document.getElementById('attSubSubjectSelect');
      const noteInput = document.getElementById('attSubNoteInput');
      const note = noteInput ? noteInput.value.trim() : '';
      if (_activeSubPeriod) {
        const subSlotKey = _activeSubPeriod.baseSlotKey || _activeSubPeriod.slotKey;
        const totalHours = _activeSubPeriod.hourCount || _activeSubPeriod.weight;
        if (totalHours > 1) {
          const hourSubjects = [];
          document.querySelectorAll('#attSubHoursWrap .att-sub-hour-select').forEach((hSel) => {
            hourSubjects.push(hSel.value || _activeSubPeriod.originalSubject);
          });
          store.setLocalSubstitution(subSlotKey, {
            hourSubjects,
            actualSubject: hourSubjects[0],
            note,
          });
        } else if (sel && sel.value) {
          store.setLocalSubstitution(subSlotKey, {
            actualSubject: sel.value,
            note,
          });
        }
      }
      closeDialog('attSubDialog');
      renderAll();
    });
  }
  if (subClear) {
    subClear.addEventListener('click', () => {
      if (_activeSubPeriod) {
        store.clearLocalSubstitution(_activeSubPeriod.baseSlotKey || _activeSubPeriod.slotKey);
      }
      closeDialog('attSubDialog');
      renderAll();
    });
  }

  // Backup dialog
  const backupBtn = document.getElementById('attBackupBtn');
  const backupClose = document.getElementById('attBackupCloseBtn');
  const exportBtn = document.getElementById('attExportBtn');
  const importTrigger = document.getElementById('attImportTriggerBtn');
  const importInput = document.getElementById('attImportFileInput');
  const backupStatus = document.getElementById('attBackupStatus');

  if (backupBtn) {
    backupBtn.addEventListener('click', () => {
      if (backupStatus) backupStatus.textContent = '';
      openDialog('attBackupDialog');
    });
  }
  if (backupClose) backupClose.addEventListener('click', () => closeDialog('attBackupDialog'));
  if (exportBtn) {
    exportBtn.addEventListener('click', () => {
      const payload = store.exportAttendanceData();
      const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `attendance-backup-${getTodayKey()}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      if (backupStatus) backupStatus.textContent = 'Backup exported successfully.';
    });
  }
  if (importTrigger && importInput) {
    importTrigger.addEventListener('click', () => importInput.click());
    importInput.addEventListener('change', async () => {
      const file = importInput.files && importInput.files[0];
      if (!file) return;
      try {
        const text = await file.text();
        const parsed = JSON.parse(text);
        const result = store.importAttendanceData(parsed);
        if (!result.ok) {
          if (backupStatus) backupStatus.textContent = `Import failed: ${result.error}`;
          return;
        }
        if (backupStatus) {
          backupStatus.textContent = `Imported ${result.summary.recordCount} marks, ${result.summary.localSubCount} overrides, and ${result.summary.offsetCount} offsets.`;
        }
        renderAll();
      } catch (err) {
        if (backupStatus) backupStatus.textContent = `Invalid JSON file: ${err.message}`;
      } finally {
        importInput.value = '';
      }
    });
  }

  // Listen for timetable/admin data refreshes
  window.addEventListener('timetable:data', (e) => {
    if (e.detail) {
      _data = {
        ..._data,
        ...e.detail,
      };
      renderAll();
    }
  });

  // Trigger first-visit Male/Female popup when Attendance view becomes active
  const attView = document.getElementById('view-attendance');
  if (attView && typeof MutationObserver === 'function') {
    const obs = new MutationObserver(() => maybeShowOnboardingPopup());
    obs.observe(attView, { attributes: true, attributeFilter: ['class'] });
  }
}

function init() {
  _selectedDate = getTodayKey();
  if (window.__timetableData) {
    _data = { ..._data, ...window.__timetableData };
  }
  bindEvents();
  renderAll();
  maybeShowOnboardingPopup();
}

init();
