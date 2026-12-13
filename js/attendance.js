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
  holidays: [],
  substitutions: [],
  remedials: [],
};

let _selectedDate = '';
let _activeSubSlotKey = '';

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
  const { isOnboarded, profile, threshold } = getProfileAndThreshold();
  const onboarding = document.getElementById('attOnboardingCard');
  const profileBtn = document.getElementById('attProfileBtn');

  if (onboarding) {
    onboarding.style.display = isOnboarded ? 'none' : '';
  }
  if (profileBtn) {
    profileBtn.textContent = profile === 'girls' ? `Girls · ${threshold}%` : `Boys · ${threshold}%`;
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
    offsets: store.getAttendanceOffsets(),
    thresholdPercent: threshold,
  });

  // Overall summary
  const pctEl = document.getElementById('attOverallPct');
  const metaEl = document.getElementById('attOverallMeta');
  const barEl = document.getElementById('attOverallBar');
  const eligEl = document.getElementById('attEligibleCount');
  const riskEl = document.getElementById('attShortageCount');

  if (pctEl) {
    pctEl.textContent = stats.overall.percentage === null ? '—' : `${stats.overall.percentage.toFixed(1)}%`;
  }
  if (metaEl) {
    metaEl.textContent = `${stats.overall.attended} / ${stats.overall.total} hrs logged · Target ${threshold}%`;
  }
  setProgress(barEl, stats.overall.percentage || 0);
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
    card.setAttribute('variant', 'outlined');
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

    const dlBadge = s.dutyLeaveHours > 0 ? `<span class="att-mini-badge">DL: ${s.dutyLeaveHours}h</span>` : '';
    const offsetBadge = s.offset && s.offset.total > 0 ? `<span class="att-mini-badge">Offset: ${s.offset.attended}/${s.offset.total}</span>` : '';

    card.innerHTML = `
      <div class="att-subj-inner">
        <div class="att-subj-top">
          <div class="att-subj-titles">
            <span class="att-subj-code">${escapeHtml(s.chipLabel === 'Lab' ? s.key : s.chipLabel)}</span>
            <h3 class="att-subj-name">${escapeHtml(s.name)}</h3>
          </div>
          <span class="att-subj-pct num">${pctText}</span>
        </div>
        <m3e-linear-progress-indicator class="att-subj-bar" value="${s.percentage === null ? 0 : Math.min(100, s.percentage).toFixed(1)}" max="100"></m3e-linear-progress-indicator>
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
    _data.remedials
  );

  if (dayMeta) {
    if (isHoliday) {
      dayMeta.textContent = `${dayName} · Holiday`;
    } else if (periods.length === 0) {
      dayMeta.textContent = `${dayName} · No tracked classes scheduled`;
    } else {
      dayMeta.textContent = `${dayName} · ${periods.length} period${periods.length === 1 ? '' : 's'}`;
    }
  }

  if (markAllBtn) {
    markAllBtn.disabled = periods.filter(p => !p.isCancelled).length === 0;
  }

  if (periods.length === 0) {
    container.innerHTML = `<p class="att-empty-day">${isHoliday ? 'Holiday — no attendance needed.' : 'No tracked classes on this date.'}</p>`;
    return;
  }

  const records = store.getAttendanceRecords();
  container.innerHTML = '';

  periods.forEach((p) => {
    const currentMark = records[p.slotKey] || '';
    const effSubj = _data.subjects[p.effectiveSubject];
    const effName = p.isCancelled ? 'Cancelled (No Class)' : (effSubj ? effSubj.name : p.effectiveSubject);

    const badges = [];
    if (p.weight > 1) badges.push(`<span class="att-mini-badge num">${p.weight}h</span>`);
    if (p.isRemedial) badges.push('<span class="att-mini-badge att-mini-badge--remedial">Remedial</span>');
    if (p.isSubstituted) {
      const src = p.subSource === 'local' ? 'Personal' : 'Admin';
      badges.push(`<span class="att-mini-badge att-mini-badge--sub">Sub (${src}): ${escapeHtml(p.originalSubject)} → ${escapeHtml(p.effectiveSubject)}</span>`);
    }

    const row = document.createElement('div');
    row.className = `att-period-row${p.isCancelled ? ' att-period-row--cancelled' : ''}`;
    row.style.setProperty('--att-accent', p.isCancelled ? 'var(--md-sys-color-outline)' : getAccentVar(p.effectiveSubject));

    row.innerHTML = `
      <div class="att-period-info">
        <div class="att-period-time num">${SE.fmt(p.start)}–${SE.fmt(p.end)}</div>
        <div class="att-period-name">${escapeHtml(effName)}</div>
        <div class="att-period-badges">${badges.join(' ')}${p.note ? `<span class="att-period-note">${escapeHtml(p.note)}</span>` : ''}</div>
      </div>
      <div class="att-period-controls">
        <div class="att-status-group" role="group" aria-label="Mark attendance for ${escapeHtml(effName)}">
          ${['P', 'A', 'DL', 'C'].map((st) => `
            <button type="button" class="att-status-btn att-status-btn--${st.toLowerCase()}${currentMark === st ? ' is-active' : ''}" data-status="${st}" title="${st === 'P' ? 'Present' : st === 'A' ? 'Absent' : st === 'DL' ? 'Duty Leave' : 'Cancelled'}">${st}</button>
          `).join('')}
        </div>
        <button type="button" class="att-swap-btn" title="Substitute lecture" aria-label="Substitute lecture">
          <span class="material-symbols-outlined" aria-hidden="true">swap_horiz</span>
        </button>
      </div>
    `;

    row.querySelectorAll('.att-status-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const chosen = btn.dataset.status;
        if (currentMark === chosen) {
          store.clearAttendanceRecord(p.slotKey);
        } else {
          store.setAttendanceRecord(p.slotKey, chosen);
        }
        renderStatsAndGrid();
        renderDailyLogger();
      });
    });

    row.querySelector('.att-swap-btn').addEventListener('click', () => {
      openSubDialog(p);
    });

    container.appendChild(row);
  });
}

function openSubDialog(period) {
  _activeSubSlotKey = period.slotKey;
  const info = document.getElementById('attSubDialogInfo');
  const sel = document.getElementById('attSubSubjectSelect');
  const noteInput = document.getElementById('attSubNoteInput');

  if (info) {
    info.textContent = `${period.date} · ${SE.fmt(period.start)}–${SE.fmt(period.end)} (Scheduled: ${period.originalSubject}). Local override takes priority over admin substitutions.`;
  }
  if (sel) {
    sel.innerHTML = '';
    const tracked = AE.getTrackedSubjects(_data.subjects);
    for (const [key, details] of Object.entries(tracked)) {
      const opt = document.createElement('option');
      opt.value = key;
      opt.textContent = `${key} — ${details.name}`;
      sel.appendChild(opt);
    }
    const cancelOpt = document.createElement('option');
    cancelOpt.value = AE.CANCELLED_KEY;
    cancelOpt.textContent = 'CANCELLED (No Class)';
    sel.appendChild(cancelOpt);
    sel.value = period.effectiveSubject;
  }
  if (noteInput) {
    const existingLocal = store.getLocalSubstitutions()[period.slotKey];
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
      <input type="number" min="0" class="att-native-input att-off-att" data-subj="${escapeHtml(key)}" value="${existing.attended}" aria-label="${escapeHtml(key)} attended hours" placeholder="Attended">
      <span class="att-offset-slash">/</span>
      <input type="number" min="0" class="att-native-input att-off-tot" data-subj="${escapeHtml(key)}" value="${existing.total}" aria-label="${escapeHtml(key)} total hours" placeholder="Total">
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
      renderAll();
    });
  }
  if (chooseGirls) {
    chooseGirls.addEventListener('click', () => {
      store.setAttendanceProfile('girls');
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
        _data.remedials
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
      if (_activeSubSlotKey && sel && sel.value) {
        store.setLocalSubstitution(_activeSubSlotKey, {
          actualSubject: sel.value,
          note: noteInput ? noteInput.value.trim() : '',
        });
      }
      closeDialog('attSubDialog');
      renderAll();
    });
  }
  if (subClear) {
    subClear.addEventListener('click', () => {
      if (_activeSubSlotKey) {
        store.clearLocalSubstitution(_activeSubSlotKey);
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
}

function init() {
  _selectedDate = getTodayKey();
  if (window.__timetableData) {
    _data = { ..._data, ...window.__timetableData };
  }
  bindEvents();
  renderAll();
}

init();
