/* ---------- Theme ---------- */
const root = document.documentElement;
const themeToggle = document.getElementById("themeToggle");
const prefersDark = window.matchMedia("(prefers-color-scheme: dark)").matches;
let currentTheme = ClientStore.getTheme(prefersDark ? "dark" : "light");
applyTheme(currentTheme);

if (themeToggle) {
  themeToggle.addEventListener("click", () => {
    currentTheme = currentTheme === "dark" ? "light" : "dark";
    applyTheme(currentTheme);
  });
}

function applyTheme(theme) {
  root.setAttribute("data-theme", theme);
  const isDark = theme === "dark";
  if (themeToggle) {
    themeToggle.setAttribute("aria-label", isDark ? "Switch to light mode" : "Switch to dark mode");
  }
  const themeIcon = document.getElementById("themeToggleIcon");
  if (themeIcon) {
    themeIcon.textContent = isDark ? "light_mode" : "dark_mode";
  }
  const m3Theme = document.getElementById("m3Theme");
  if (m3Theme) {
    m3Theme.setAttribute("scheme", theme);
  }
  if (window.M3Shell && typeof window.M3Shell.syncTheme === "function") {
    window.M3Shell.syncTheme(theme);
  }
  ClientStore.setTheme(theme);

  const color = isDark ? "#121318" : "#f9f9ff";
  ["themeColorMeta", "themeColorLight", "themeColorDark"].forEach(id => {
    const el = document.getElementById(id);
    if (el) el.setAttribute("content", color);
  });
  document.querySelectorAll('meta[name="theme-color"]').forEach(m => {
    m.setAttribute("content", color);
  });

  const appleMeta = document.getElementById("appleStatusBarMeta") || document.querySelector('meta[name="apple-mobile-web-app-status-bar-style"]');
  if (appleMeta) {
    appleMeta.setAttribute("content", isDark ? "black-translucent" : "default");
  }
}

/* ---------- Navigation helpers ---------- */
function switchAppView(viewName) {
  if (window.M3Shell && typeof window.M3Shell.setView === "function") {
    window.M3Shell.setView(viewName);
    return;
  }
  const views = ["schedule", "tasks", "subjects"];
  views.forEach(v => {
    const el = document.getElementById("view-" + v);
    if (el) el.classList.toggle("m3-view--active", v === viewName);
  });
  document.querySelectorAll("[data-nav-view]").forEach(item => {
    const active = item.getAttribute("data-nav-view") === viewName;
    if (active) item.setAttribute("selected", "");
    else item.removeAttribute("selected");
  });
  const titleMap = {
    schedule: "S3 CSE Timetable",
    tasks: "Tasks & Deadlines",
    subjects: "Subjects & Advisors",
  };
  const appBarTitle = document.getElementById("appBarTitle");
  if (appBarTitle && titleMap[viewName]) {
    appBarTitle.textContent = titleMap[viewName];
  }
}

document.addEventListener("click", (e) => {
  const adminTrigger = e.target.closest('[data-nav-admin="true"], #adminHeaderLink');
  if (adminTrigger) {
    e.preventDefault();
    window.location.href = "admin.html";
  }
});

/* ---------- Globals ---------- */
let _ACCENT = null;
let _SUBJECTS = null;
let _SCHEDULE = null;
let _events = [];
let _holidays = [];
let _settings = {};
let _lastCheckedDate = new Date().toDateString();
let _lastBadgeMinute = -1;
let _onHolidaysUpdated = null;
let _taskFilter = "all";

/* ---------- Dev date override (DEV-ONLY, hostname-gated) ---------- */
const IS_DEV =
  window.location.hostname === "time-table-git-dev-cseb.vercel.app" ||
  window.location.hostname === "localhost" ||
  window.location.hostname === "127.0.0.1" ||
  window.location.hostname.includes("dev") ||
  window.location.search.includes("dev=1") ||
  window.location.protocol === "file:";

if (IS_DEV) {
  try {
    const storedViewport = ClientStore.getDevViewport();
    if (storedViewport === "mobile") {
      document.body.classList.add("dev-mobile-ui");
    } else if (storedViewport === "desktop") {
      document.body.classList.add("dev-desktop-ui");
    }
  } catch (_) {}
}

function getDevNow() {
  if (!IS_DEV) return new Date();
  return ClientStore.getDevTestDate() || new Date();
}

/* ---------- Event helpers ---------- */
const typeCardLabels = {
  exam: "Upcoming Exam",
  test: "Upcoming Class Test",
  deadline: "Pending Assignment",
  general: "General Event",
  reminder: "Reminder"
};
const typeShortLabels = {
  exam: "SERIES",
  test: "TEST",
  deadline: "DEADLINE",
  general: "EVENT",
  reminder: "REMINDER"
};

function eventKey(ev) { return ev.title + "|" + ev.date; }
function isEventCompleted(ev) {
  return ClientStore.isEventCompleted(eventKey(ev));
}
function toggleEventComplete(ev) {
  ClientStore.toggleEventCompleted(eventKey(ev));
  renderEvents();
}

function subjectAccent(subjectName) {
  if (!subjectName || !_SUBJECTS || !_ACCENT) return null;
  for (const details of Object.values(_SUBJECTS)) {
    if (details.name === subjectName) {
      return _ACCENT[details.accentKey] || null;
    }
  }
  return null;
}

function createEventCard(ev, { showExamDetails = true } = {}) {
  const showDetails = ev.type !== "exam" || showExamDetails;
  const item = document.createElement("m3e-list-item");
  item.className = "card event-card" + (showDetails ? " now" : "");

  const subAccent = subjectAccent(ev.subject);
  const accent = subAccent || (_ACCENT && _ACCENT.ACT) || ["var(--act)", "var(--act-soft)"];
  item.style.setProperty("--card-accent", accent[0]);

  item.dataset.eventDate = ev.date;
  item.dataset.eventType = ev.type;

  if (ev.subject && _SUBJECTS) {
    for (const [k, details] of Object.entries(_SUBJECTS)) {
      if (details.name === ev.subject) {
        item.dataset.eventSubjectKey = k;
        break;
      }
    }
  }

  const d = new Date(ev.date);
  const dateStr = d.toLocaleDateString("en-GB", { day: "numeric", month: "short" });

  const tagLabel = typeCardLabels[ev.type] || "Event";
  const completedLabels = {
    exam: "Completed Exam",
    test: "Completed Class Test",
    deadline: "Completed Assignment",
    general: "Completed Event",
    reminder: "Completed Reminder"
  };
  const canComplete = ev.type !== "exam";
  const completed = canComplete && isEventCompleted(ev);
  if (completed) item.classList.add("is-completed");

  const displayTag = completed ? (completedLabels[ev.type] || tagLabel) : tagLabel;
  const shortLabel = typeShortLabels[ev.type] || ev.type.toUpperCase();

  let subjLabel = "";
  if (ev.subject && _SUBJECTS) {
    for (const details of Object.values(_SUBJECTS)) {
      if (details.name === ev.subject) { subjLabel = details.chipLabel; break; }
    }
  }
  const displayTitle = (ev.type === "exam" && ev.subject) ? ev.subject : ev.title;
  let mainHeading = displayTitle;
  if (subjLabel && !displayTitle.includes("(" + subjLabel + ")") && displayTitle !== subjLabel) {
    mainHeading += " (" + subjLabel + ")";
  }

  const completeBtnHtml = canComplete
    ? (completed
        ? `<m3e-button slot="trailing" class="complete-btn completed" variant="tonal" aria-label="Undo completion"><span class="material-symbols-outlined" style="font-size:16px;margin-right:4px;">undo</span>Undo</m3e-button>`
        : `<m3e-button slot="trailing" class="complete-btn" variant="outlined" aria-label="Mark as completed"><span class="material-symbols-outlined" style="font-size:16px;margin-right:4px;">check</span>Done</m3e-button>`)
    : "";

  const overlineHtml = showDetails
    ? `<span slot="overline" class="now-tag" style="background:${accent[0]}">${displayTag}</span>`
    : "";
  const supportingHtml = showDetails
    ? `<div slot="supporting-text">
      <div class="progress-wrap">
        <m3e-linear-progress-indicator class="m3-event-progress" variant="wavy" value="0" max="100"></m3e-linear-progress-indicator>
        <span class="progress-remaining num"></span>
      </div>
    </div>`
    : (ev.title && ev.title !== displayTitle ? `<span slot="supporting-text">${ev.title}</span>` : "");

  item.innerHTML = `
    <div slot="leading" class="seg-leading">
      <span class="seg-accent" style="background:${accent[0]}"></span>
      <div class="seg-time num">
        <span>${dateStr}</span>
        <span>${shortLabel}</span>
      </div>
    </div>
    ${overlineHtml}
    <span class="subj-name">${mainHeading}</span>
    ${supportingHtml}
    ${completeBtnHtml}
  `;

  if (canComplete) {
    const btn = item.querySelector(".complete-btn");
    if (btn) {
      btn.addEventListener("click", function(e) {
        e.stopPropagation();
        toggleEventComplete(ev);
      });
    }
  }
  return item;
}

function isEventExpired(ev) {
  if (!ev || !ev.date) return false;
  const parts = ev.date.split("-").map(Number);
  const expiry = new Date(parts[0], parts[1] - 1, parts[2], 13, 30, 0, 0).getTime();
  const now = getDevNow().getTime();
  return now >= expiry;
}

function injectCalendarBadges() {
  document.querySelectorAll(".event-calendar-badge").forEach(el => el.remove());

  const now = getDevNow();
  const nowDay = now.getDay();
  const nowMinutes = now.getHours() * 60 + now.getMinutes();
  _lastBadgeMinute = nowMinutes;
  const dayNames = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
  const nowDayName = dayNames[nowDay];

  const { monday, nextMonday } = ScheduleEngine.getWeekRange(now);

  if (!_events || !_events.length) return;

  _events.filter(ev => !isEventExpired(ev)).forEach(ev => {
    if (!ev.subject) return;
    const parts = ev.date.split("-").map(Number);
    const evDate = new Date(parts[0], parts[1] - 1, parts[2]);
    if (evDate < monday || evDate >= nextMonday) return;

    let subjectKey = null;
    for (const [key, details] of Object.entries(_SUBJECTS)) {
      if (details.name === ev.subject) {
        subjectKey = key;
        break;
      }
    }
    if (!subjectKey) return;

    const evDayName = dayNames[evDate.getDay()];
    const panel = document.querySelector('.day-panel[data-day="' + evDayName + '"]');
    if (!panel) return;

    const cards = panel.querySelectorAll('.card[data-subject-key="' + subjectKey + '"]');
    if (!cards.length) return;

    const shortLabel = typeShortLabels[ev.type] || ev.type.toUpperCase();

    cards.forEach(card => {
      if (evDayName === nowDayName) {
        const endMin = Number(card.dataset.endMin);
        if (endMin && nowMinutes >= endMin) return;
      }
      const badge = document.createElement("div");
      badge.className = "event-calendar-badge";
      badge.textContent = shortLabel + ": " + ev.title;
      const subEl = card.querySelector(".subj-sub");
      if (subEl) subEl.after(badge);
    });
  });
}

/* ---------- Events Fetching & Rendering ---------- */
async function loadEvents() {
  try {
    const res = await fetch("/api/events");
    const data = await res.json();
    _events = data.EVENTS || [];
    _holidays = data.HOLIDAYS || [];
    _settings = data.SETTINGS || {};
  } catch (e) {
    console.error("Failed to load events:", e);
    _events = [];
    _holidays = [];
    _settings = {};
  }
  renderEvents();
  checkExamMode();
  if (typeof _onHolidaysUpdated === "function") _onHolidaysUpdated();
}

function getFilteredEvents() {
  const upcoming = _events
    .filter(ev => !isEventExpired(ev))
    .sort((a, b) => new Date(a.date) - new Date(b.date));
  return {
    upcoming,
    exams: upcoming.filter(e => e.type === "exam"),
    deadlines: upcoming.filter(e => e.type !== "exam"),
  };
}

function renderUrgentTasksStrip(upcoming) {
  const strip = document.getElementById("urgentTasksStrip");
  if (!strip) return;

  const now = getDevNow();
  const urgentThresholdMs = 48 * 60 * 60 * 1000;

  const urgent = upcoming.filter(ev => {
    if (ev.type === "exam" || isEventCompleted(ev)) return false;
    const parts = ev.date.split("-").map(Number);
    const dueEnd = new Date(parts[0], parts[1] - 1, parts[2], 23, 59, 59, 0);
    const diff = dueEnd.getTime() - now.getTime();
    return diff >= 0 && diff <= urgentThresholdMs;
  });

  if (urgent.length === 0) {
    strip.style.display = "none";
    return;
  }

  const titleEl = document.getElementById("urgentStripTitle");
  const detailEl = document.getElementById("urgentStripDetail");
  const first = urgent[0];
  const d = new Date(first.date);
  const dateLabel = d.toLocaleDateString("en-GB", { day: "numeric", month: "short" });

  if (titleEl) {
    titleEl.textContent = `${urgent.length} urgent ${urgent.length === 1 ? "task" : "tasks"} due within 48h`;
  }
  if (detailEl) {
    const more = urgent.length > 1 ? ` (+${urgent.length - 1} more)` : "";
    detailEl.textContent = `${first.title} · ${dateLabel}${more}`;
  }
  strip.style.display = "";
}

function renderEvents() {
  const { upcoming } = getFilteredEvents();

  renderUrgentTasksStrip(upcoming);

  // Render Tasks View list with active filter chip
  const container = document.getElementById("upcomingTasks");
  if (container) {
    container.innerHTML = "";
    const firstExam = upcoming.find(e => e.type === "exam") || null;
    const filtered = upcoming.filter(ev => {
      const done = ev.type !== "exam" && isEventCompleted(ev);
      if (_taskFilter === "done") return done;
      if (_taskFilter === "tests") return ev.type === "exam" || ev.type === "test";
      if (_taskFilter === "deadlines") return ev.type === "deadline" || ev.type === "reminder" || ev.type === "general";
      return true;
    });

    if (filtered.length === 0) {
      const emptyMsg = _taskFilter === "done"
        ? "No completed tasks yet."
        : "No upcoming tasks in this category.";
      container.innerHTML = `<div class="free-note">${emptyMsg}</div>`;
    } else {
      const segList = document.createElement("m3e-list");
      segList.setAttribute("variant", "segmented");
      segList.className = "day-segmented-list tasks-segmented-list";
      filtered.forEach(ev => segList.appendChild(createEventCard(ev, { showExamDetails: ev === firstExam })));
      container.appendChild(segList);
    }
  }
}

/* ---------- Task Filter Chips ---------- */
(function initTaskFilters() {
  const filterWrap = document.getElementById("taskFilterChips");
  if (!filterWrap) return;
  filterWrap.addEventListener("change", () => {
    const chips = Array.from(filterWrap.querySelectorAll("m3e-filter-chip"));
    let selectedChip = (Array.isArray(filterWrap.selected) && filterWrap.selected[0])
      || chips.find((chip) => chip.selected);
    if (!selectedChip) {
      const allChip = filterWrap.querySelector('m3e-filter-chip[data-filter="all"]');
      if (allChip) {
        allChip.selected = true;
      }
      selectedChip = allChip;
    }
    _taskFilter = (selectedChip && (selectedChip.dataset.filter || selectedChip.value)) || "all";
    renderEvents();
  });
})();

const urgentViewTasksBtn = document.getElementById("urgentViewTasksBtn");
if (urgentViewTasksBtn) {
  urgentViewTasksBtn.addEventListener("click", () => {
    switchAppView("tasks");
  });
}

/* ---------- Data Fetching & Initialization ---------- */
async function initTimetableApp() {
  try {
    let data = null;
    try {
      const response = await fetch("/data.json?t=" + Date.now());
      data = await response.json();
      ClientStore.setCachedTimetableData(data);
    } catch (e) {
      data = ClientStore.getCachedTimetableData();
    }

    _ACCENT = data.ACCENT;
    _SUBJECTS = data.SUBJECTS;
    _SCHEDULE = data.SCHEDULE;
    const SCHEDULE = data.SCHEDULE;

    const DAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

    const {
      fmt,
      minutesOf,
      minsToLabel,
      withBreaks,
      getSaturdayBannerInfo,
      getDividers,
    } = ScheduleEngine;

    const now = getDevNow();
    const dayNames = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
    const nowDayName = dayNames[now.getDay()];
    const nowMinutes = now.getHours() * 60 + now.getMinutes();

    function isClassDayToday(day) {
      return ScheduleEngine.isClassDay(day, now, _holidays);
    }

    const tabsEl = document.getElementById("tabs");
    tabsEl.innerHTML = "";
    const panelsEl = document.getElementById("panels");
    panelsEl.innerHTML = "";
    const panelsTrack = document.createElement("div");
    panelsTrack.className = "panels-track";
    panelsEl.appendChild(panelsTrack);

    DAYS.forEach((day) => {
      const isToday = day === nowDayName;
      const isClassDay = isClassDayToday(day);

      const btn = document.createElement("m3e-button");
      btn.setAttribute("variant", "tonal");
      btn.setAttribute("toggle", "");
      btn.className = "tab" + (isToday ? " today" : "");
      btn.dataset.day = day;
      btn.setAttribute("aria-label", day);

      const tabLabel = day.slice(0, 3);
      btn.textContent = tabLabel;

      btn.addEventListener("beforeinput", (e) => {
        if (btn.classList.contains("active")) {
          e.preventDefault();
        }
      });

      btn.addEventListener("click", () => {
        selectDay(day);
      });
      tabsEl.appendChild(btn);

      const panel = document.createElement("div");
      panel.className = "day-panel";
      panel.dataset.day = day;

      if (day === "Saturday") {
        const bannerInfo = getSaturdayBannerInfo(now);
        const banner = document.createElement("m3e-callout");
        banner.className = bannerInfo.className;
        banner.setAttribute("variant", "secondary");
        banner.innerHTML = `<m3e-icon slot="icon" name="info"></m3e-icon><span>${bannerInfo.message}</span>`;
        panel.appendChild(banner);
      }

      const rawPeriods = SCHEDULE[day];
      if (!rawPeriods || rawPeriods.length === 0) {
        panel.insertAdjacentHTML("beforeend", `<div class="free-note">No classes scheduled.</div>`);
        panelsTrack.appendChild(panel);
        return;
      }

      const periods = withBreaks(rawPeriods);
      const segList = document.createElement("m3e-list");
      segList.setAttribute("variant", "segmented");
      segList.className = "day-segmented-list";

      periods.forEach((p) => {
        const [start, end, key, note, subCount] = p;

        if (key === "BREAK") {
          const isBreakNow = isClassDay && nowMinutes >= minutesOf(start) && nowMinutes < minutesOf(end);
          const item = document.createElement("m3e-list-item");
          item.className = "card break" + (isBreakNow ? " now" : "");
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
            ${isBreakNow ? `<span slot="overline" class="now-tag break-now-tag">Ongoing break</span>` : ""}
            <span class="subj-name">Break</span>
            <div slot="supporting-text">
              <span class="subj-sub">${note} free</span>
              ${isBreakNow ? `<div class="progress-wrap"><m3e-linear-progress-indicator class="m3-period-progress" variant="wavy" value="0" max="100"></m3e-linear-progress-indicator><span class="progress-remaining num"></span></div>` : ""}
            </div>
          `;
          segList.appendChild(item);
          return;
        }

        const subjData = _SUBJECTS[key];
        const subj = { name: subjData.name };
        const accent = _ACCENT[subjData.accentKey];
        const subLine = subjData.subLine;
        const chipLabel = subjData.chipLabel;
        const extraNote = note || "";

        const isNow = isClassDay && nowMinutes >= minutesOf(start) && nowMinutes < minutesOf(end);
        const dividerCount = key === "LABCOMBO" ? (subCount || 1) : 1;
        const dividersHtml = getDividers(dividerCount).map(pos => {
          return `<div class="progress-divider" data-pos="${pos}" style="left:${pos}%"></div>`;
        }).join("");

        const item = document.createElement("m3e-list-item");
        item.className = "card" + (isNow ? " now" : "");
        item.style.setProperty("--card-accent", accent[0]);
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
          ${isNow ? `<span slot="overline" class="now-tag">Ongoing lecture</span>` : ""}
          <span class="subj-name">${subj.name}${extraNote ? ` <span class="subj-note">(${extraNote})</span>` : ""}</span>
          <div slot="supporting-text">
            <span class="subj-sub">${subLine}</span>
            ${isNow ? `<div class="progress-wrap"><div class="progress-track-wrap">${dividersHtml}<m3e-linear-progress-indicator class="m3-period-progress" variant="wavy" value="0" max="100"></m3e-linear-progress-indicator></div><span class="progress-remaining num"></span></div>` : ""}
          </div>
          <span slot="trailing" class="subj-badge" style="--chip-accent:${accent[0]}; --chip-soft:${accent[1]};">${chipLabel}</span>
        `;
        segList.appendChild(item);
      });

      panel.appendChild(segList);
      panelsTrack.appendChild(panel);
    });

    let currentDay = null;
    let animTimer = null;
    let breakTimetableVisible = false;

    function updateContainerHeight(animate = false, durationMs = 240) {
      const idx = DAYS.indexOf(currentDay);
      if (idx === -1) return;
      const activePanel = panelsTrack.children[idx];
      if (!activePanel) return;
      const h = activePanel.offsetHeight;
      if (h > 0) {
        if (animate) {
          panelsEl.style.transition = `height ${durationMs}ms cubic-bezier(0.25, 1, 0.5, 1)`;
        } else {
          panelsEl.style.transition = "none";
        }
        panelsEl.style.height = h + "px";
      }
    }

    function selectDay(day, animate = true) {
      if (!day) return;
      const targetIdx = DAYS.indexOf(day);
      if (targetIdx === -1) return;

      currentDay = day;

      const allTabs = tabsEl.querySelectorAll("m3e-button.tab");
      allTabs.forEach((t, i) => {
        const isActive = i === targetIdx;
        t.classList.toggle("active", isActive);
        t.toggleAttribute("selected", isActive);
        if ("selected" in t) {
          t.selected = isActive;
        }
      });

      const activeTab = allTabs[targetIdx];
      if (activeTab && typeof activeTab.scrollIntoView === "function") {
        activeTab.scrollIntoView({
          behavior: animate ? "smooth" : "auto",
          inline: "nearest",
          block: "nearest",
        });
      }

      Array.from(panelsTrack.children).forEach((p, i) => {
        p.classList.toggle("active", i === targetIdx);
      });

      const durationMs = animate ? 240 : 0;
      const easing = "cubic-bezier(0.25, 1, 0.5, 1)";

      if (animTimer) {
        clearTimeout(animTimer);
        animTimer = null;
      }

      if (animate) {
        panelsTrack.classList.add("swiping");
        panelsTrack.style.transition = `transform ${durationMs}ms ${easing}`;
        updateContainerHeight(true, durationMs);
      } else {
        panelsTrack.style.transition = "none";
        updateContainerHeight(false);
      }

      panelsTrack.style.transform = `translateX(calc(-${targetIdx * 100}% - ${targetIdx * 16}px))`;

      if (animate) {
        animTimer = setTimeout(() => {
          panelsTrack.style.transition = "none";
          panelsEl.style.transition = "none";
          updateContainerHeight(false);
          panelsTrack.classList.remove("swiping");
          animTimer = null;
        }, durationMs + 20);
      }
    }

    window.addEventListener("resize", () => {
      updateContainerHeight(false);
    });

    /* ---------- Unified Touch Swipe Navigation (Live Day + App Tab Transitions) ---------- */
    const mainContentEl = document.getElementById("mainContent");
    if (mainContentEl && typeof SwipeNavigator !== "undefined" && typeof SwipeNavigator.createTouchSwipeDetector === "function") {
      const APP_VIEWS = ["schedule", "tasks", "subjects"];
      const SWIPE_EASING = "cubic-bezier(0.25, 1, 0.5, 1)";
      const SWIPE_MS = 220;
      const PAGE_GAP = 16;
      let dragState = null;
      let viewAnimTimer = null;

      function clearViewPreviewStyles(curEl, nextEl) {
        if (viewAnimTimer) {
          clearTimeout(viewAnimTimer);
          viewAnimTimer = null;
        }
        [curEl, nextEl].forEach((el) => {
          if (!el) return;
          el.style.transition = "";
          el.style.transform = "";
          el.style.position = "";
          el.style.top = "";
          el.style.left = "";
          el.style.width = "";
          el.style.display = "";
          el.style.pointerEvents = "";
          el.style.willChange = "";
        });
        mainContentEl.style.overflowX = "";
        mainContentEl.style.position = "";
      }

      function getActiveViewName() {
        return APP_VIEWS.find((name) => {
          const el = document.getElementById(`view-${name}`);
          return el && el.classList.contains("m3-view--active");
        }) || "schedule";
      }

      function resetDayDrag() {
        panelsTrack.classList.remove("swiping");
        panelsTrack.style.transition = "";
        panelsEl.style.transition = "";
        selectDay(currentDay, false);
      }

      const touchSwipe = SwipeNavigator.createTouchSwipeDetector({
        targetEl: mainContentEl,
        shouldIgnore: (e) => Boolean(e.target && e.target.closest && e.target.closest("#devPanel, m3e-dialog, input, select, .tabs")),
        getContext: (e) => ({ inPanels: Boolean(e.target && e.target.closest && e.target.closest("#panels")) }),
        onMove: (dx, ctx) => {
          const activeView = getActiveViewName();
          const canSwipeDays = activeView === "schedule"
            && ctx && ctx.inPanels
            && !document.body.classList.contains("exam-mode")
            && panelsEl.style.display !== "none";
          const curDayIdx = DAYS.indexOf(currentDay);
          const isSatLeftHandoff = canSwipeDays && curDayIdx === DAYS.length - 1 && dx < 0;
          const mode = (canSwipeDays && !isSatLeftHandoff) ? "day" : "view";

          if (dragState && dragState.mode !== mode) {
            if (dragState.mode === "day") resetDayDrag();
            else clearViewPreviewStyles(dragState.curViewEl, dragState.nextViewEl);
            dragState = null;
          }

          if (mode === "day") {
            const panelWidth = panelsEl.offsetWidth || window.innerWidth;
            const panelStep = panelWidth + PAGE_GAP;
            const isAtStart = curDayIdx === 0 && dx > 0;
            const appliedDx = isAtStart ? dx * 0.28 : dx;
            const targetIdx = dx < 0 ? Math.min(DAYS.length - 1, curDayIdx + 1) : Math.max(0, curDayIdx - 1);
            const panels = panelsTrack.children;
            const curH = panels[curDayIdx] ? panels[curDayIdx].offsetHeight : 0;
            const tgtH = panels[targetIdx] ? panels[targetIdx].offsetHeight : 0;
            const progress = Math.min(1, Math.abs(appliedDx) / Math.max(1, panelWidth));

            panelsTrack.classList.add("swiping");
            panelsTrack.style.transition = "none";
            panelsEl.style.transition = "none";
            panelsTrack.style.transform = `translateX(${-curDayIdx * panelStep + appliedDx}px)`;
            if (curH > 0 && tgtH > 0) {
              panelsEl.style.height = `${Math.round(curH + (tgtH - curH) * progress)}px`;
            }
            dragState = { mode: "day", curDayIdx };
          } else {
            const viewIdx = APP_VIEWS.indexOf(activeView);
            const targetViewIdx = dx < 0 ? viewIdx + 1 : viewIdx - 1;
            const hasTarget = targetViewIdx >= 0 && targetViewIdx < APP_VIEWS.length;
            const curViewEl = document.getElementById(`view-${activeView}`);
            const nextViewEl = hasTarget ? document.getElementById(`view-${APP_VIEWS[targetViewIdx]}`) : null;
            if (!curViewEl) return;

            if (dragState && dragState.nextViewEl && dragState.nextViewEl !== nextViewEl) {
              clearViewPreviewStyles(null, dragState.nextViewEl);
            }

            const viewWidth = curViewEl.offsetWidth || mainContentEl.offsetWidth || window.innerWidth;
            const viewStep = viewWidth + PAGE_GAP;
            const appliedDx = hasTarget ? dx : dx * 0.28;

            mainContentEl.style.overflowX = "hidden";
            mainContentEl.style.position = "relative";
            curViewEl.style.transition = "none";
            curViewEl.style.willChange = "transform";
            curViewEl.style.transform = `translateX(${appliedDx}px)`;

            if (nextViewEl) {
              nextViewEl.style.position = "absolute";
              nextViewEl.style.top = `${curViewEl.offsetTop}px`;
              nextViewEl.style.left = `${curViewEl.offsetLeft}px`;
              nextViewEl.style.width = `${viewWidth}px`;
              nextViewEl.style.display = "block";
              nextViewEl.style.pointerEvents = "none";
              nextViewEl.style.transition = "none";
              nextViewEl.style.willChange = "transform";
              nextViewEl.style.transform = `translateX(${appliedDx + (dx < 0 ? viewStep : -viewStep)}px)`;
            }

            dragState = { mode: "view", curViewEl, nextViewEl, targetViewIdx: hasTarget ? targetViewIdx : -1, viewStep, dir: dx < 0 ? "left" : "right" };
          }
        },
        onEnd: ({ triggered, dir }) => {
          const state = dragState;
          dragState = null;
          if (!state) return;

          if (state.mode === "day") {
            if (triggered) {
              const nextIdx = dir === "left" ? state.curDayIdx + 1 : state.curDayIdx - 1;
              if (nextIdx >= 0 && nextIdx < DAYS.length) {
                selectDay(DAYS[nextIdx], true);
                return;
              }
            }
            selectDay(currentDay, true);
            return;
          }

          if (state.mode === "view") {
            const { curViewEl, nextViewEl, targetViewIdx, viewStep } = state;
            const commit = Boolean(triggered && targetViewIdx !== -1 && nextViewEl);
            const curTargetX = commit ? (dir === "left" ? -viewStep : viewStep) : 0;
            const nextTargetX = commit ? 0 : (state.dir === "left" ? viewStep : -viewStep);

            curViewEl.style.transition = `transform ${SWIPE_MS}ms ${SWIPE_EASING}`;
            curViewEl.style.transform = `translateX(${curTargetX}px)`;
            if (nextViewEl) {
              nextViewEl.style.transition = `transform ${SWIPE_MS}ms ${SWIPE_EASING}`;
              nextViewEl.style.transform = `translateX(${nextTargetX}px)`;
            }

            viewAnimTimer = setTimeout(() => {
              clearViewPreviewStyles(curViewEl, nextViewEl);
              if (commit && window.M3Shell && typeof window.M3Shell.setView === "function") {
                window.M3Shell.setView(APP_VIEWS[targetViewIdx]);
              }
            }, SWIPE_MS + 15);
          }
        },
      });
      touchSwipe.mount();
    }

    /* ---------- Legend (Subjects View) ---------- */
    const legendEl = document.getElementById("legend");
    if (legendEl) {
      legendEl.innerHTML = "";
      const segList = document.createElement("m3e-list");
      segList.setAttribute("variant", "segmented");
      segList.className = "day-segmented-list subjects-segmented-list";
      data.LEGEND.forEach(([key, name, sub]) => {
        const accent = _ACCENT[key];
        const item = document.createElement("m3e-list-item");
        item.className = "legend-item";
        item.innerHTML = `
          <span slot="leading" class="seg-accent" style="background:${accent[0]}"></span>
          <span class="subj-name">${name}</span>
          <span slot="supporting-text">${sub}</span>
        `;
        segList.appendChild(item);
      });
      legendEl.appendChild(segList);
    }

    selectDay(DAYS.includes(nowDayName) ? nowDayName : "Monday", false);
    requestAnimationFrame(() => {
      updateContainerHeight(false);
    });
    if (document.fonts && document.fonts.ready) {
      document.fonts.ready.then(() => {
        updateContainerHeight(false);
      });
    }

    setTimeout(() => {
      const nowCard = document.querySelector(".day-panel.active .card.now");
      if (nowCard) {
        const rect = nowCard.getBoundingClientRect();
        const inView = rect.top >= 0 && rect.bottom <= window.innerHeight;
        if (!inView) {
          nowCard.scrollIntoView({ behavior: "smooth", block: "center" });
        }
      }
    }, 500);

    /* ---------- LIVE PROGRESS TRACKERS & HERO CARD ---------- */
    function stripClassProgressCards() {
      document.querySelectorAll(".day-panel .card[data-start-min]").forEach(card => {
        card.classList.remove("now");
        const nowTag = card.querySelector(".now-tag");
        if (nowTag) {
          if (nowTag.nextSibling && nowTag.nextSibling.nodeName === "BR") {
            nowTag.nextSibling.remove();
          }
          nowTag.remove();
        }
        const progressWrap = card.querySelector(".progress-wrap");
        if (progressWrap) progressWrap.remove();
      });
    }

    function syncHolidayState() {
      const refNow = getDevNow();
      DAYS.forEach(day => {
        if (day === "Exams") return;
        const panel = document.querySelector(`.day-panel[data-day="${day}"]`);
        if (!panel) return;

        panel.querySelectorAll(".holiday-banner").forEach(el => el.remove());
        panel.querySelectorAll(".caution-banner:not(.holiday-banner)").forEach(el => {
          el.style.display = "";
        });

        const bannerInfo = ScheduleEngine.getHolidayBannerInfo(day, refNow, _holidays);
        if (bannerInfo) {
          panel.querySelectorAll(".caution-banner:not(.holiday-banner)").forEach(el => {
            el.style.display = "none";
          });
          const banner = document.createElement("m3e-callout");
          banner.className = bannerInfo.className;
          banner.setAttribute("variant", "tertiary");
          banner.innerHTML = `<m3e-icon slot="icon" name="event_busy"></m3e-icon><span>${bannerInfo.message}</span>`;
          panel.prepend(banner);
        }
      });

      if (ScheduleEngine.isHolidayDate(refNow, _holidays)) {
        stripClassProgressCards();
      }
      updateContainerHeight(false);
    }

    _onHolidaysUpdated = () => {
      syncHolidayState();
      updateProgressBars();
    };

    function setProgressValue(el, pct) {
      if (!el) return;
      const clamped = Math.max(0, Math.min(100, Math.round(pct * 10) / 10));
      el.value = clamped;
      el.setAttribute("value", String(clamped));
    }

    function updateLiveHeroCard(t, curMinutes, isHolidayToday, breakActive, inExamMode) {
      const hero = document.getElementById("liveHeroCard");
      if (!hero) return;

      if (inExamMode || breakActive) {
        hero.style.display = "none";
        return;
      }

      const dayName = dayNames[t.getDay()];

      if (isHolidayToday) {
        const info = ScheduleEngine.getHolidayBannerInfo(dayName, t, _holidays);
        hero.style.display = "";
        hero.innerHTML = `
          <div class="hero-inner hero-state-calm">
            <div class="hero-top">
              <span class="hero-pill"><span class="material-symbols-outlined">celebration</span>Holiday</span>
            </div>
            <h2 class="hero-title">No Classes Today</h2>
            <p class="hero-sub">${info ? info.message : "Enjoy your day off!"}</p>
          </div>
        `;
        return;
      }

      if (!ScheduleEngine.isClassDay(dayName, t, _holidays)) {
        const msg = dayName === "Saturday"
          ? "2nd / 4th Saturday off — enjoy your weekend."
          : "Sunday — rest and recharge for the week ahead.";
        hero.style.display = "";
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

      const rawPeriods = _SCHEDULE && _SCHEDULE[dayName];
      if (!rawPeriods || rawPeriods.length === 0) {
        hero.style.display = "none";
        return;
      }

      // Check active period
      let activePeriod = null;
      let nextPeriod = null;
      for (const p of rawPeriods) {
        const startMin = minutesOf(p[0]);
        const endMin = minutesOf(p[1]);
        if (curMinutes >= startMin && curMinutes < endMin) {
          activePeriod = p;
          break;
        }
        if (startMin > curMinutes && !nextPeriod) {
          nextPeriod = p;
        }
      }

      if (activePeriod) {
        hero.style.display = "none";
        return;
      }

      if (nextPeriod) {
        const [start, end, key] = nextPeriod;
        const minsUntil = Math.max(1, Math.ceil(minutesOf(start) - curMinutes));
        const subjData = _SUBJECTS && _SUBJECTS[key];
        hero.style.display = "";
        hero.innerHTML = `
          <div class="hero-inner hero-state-calm">
            <div class="hero-top">
              <span class="hero-pill"><span class="material-symbols-outlined">schedule</span>Up Next</span>
              <span class="hero-time num">${fmt(start)} – ${fmt(end)}</span>
            </div>
            <h2 class="hero-title">${subjData ? subjData.name : key}</h2>
            <p class="hero-sub">Starts in ${minsToLabel(minsUntil)} · ${subjData ? subjData.subLine : ""}</p>
          </div>
        `;
        return;
      }

      // After last class
      hero.style.display = "";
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
      const curMinutes = t.getHours() * 60 + t.getMinutes() + t.getSeconds() / 60;
      const isHolidayToday = ScheduleEngine.isHolidayDate(t, _holidays);

      const classCards = document.querySelectorAll(".card.now[data-start-min]");
      if (!isHolidayToday) {
        classCards.forEach(card => {
          const startMin = Number(card.dataset.startMin);
          const endMin = Number(card.dataset.endMin);
          const state = ScheduleEngine.getPeriodState(startMin, endMin, t.getHours() * 60 + t.getMinutes(), t.getSeconds());
          const pct = state.progressPercent;

          const bar = card.querySelector(".m3-period-progress");
          setProgressValue(bar, pct);

          const remainingEl = card.querySelector(".progress-remaining");
          card.querySelectorAll(".progress-divider").forEach(d => {
            const dividerPos = parseFloat(d.dataset.pos);
            d.classList.toggle("passed", pct >= dividerPos);
          });

          if (remainingEl) {
            const minsLeft = state.remainingMinutes;
            remainingEl.textContent = minsLeft <= 0 ? "Wrapping up" : `${minsToLabel(minsLeft)} left`;
          }
        });
      }

      const eventCards = document.querySelectorAll(".card.now[data-event-date]");
      eventCards.forEach(card => {
        const evDate = new Date(card.dataset.eventDate);
        const subjectKey = card.dataset.eventSubjectKey || "";

        if (card.dataset.eventType === "exam") {
          evDate.setHours(9, 0, 0, 0);
        } else if (subjectKey && _SCHEDULE) {
          const evDayName = dayNames[evDate.getDay()];
          const dayPeriods = _SCHEDULE[evDayName] || [];
          let lectureStartMins = null;
          for (const p of dayPeriods) {
            if (p[2] === subjectKey) {
              const [h, m] = p[0].split(":").map(Number);
              lectureStartMins = h * 60 + m;
              break;
            }
          }
          if (lectureStartMins !== null) {
            evDate.setHours(Math.floor(lectureStartMins / 60), lectureStartMins % 60, 0, 0);
          } else {
            evDate.setHours(23, 59, 59, 0);
          }
        } else {
          evDate.setHours(23, 59, 59, 0);
        }

        const diffMs = evDate - t;
        const bar = card.querySelector(".m3-event-progress");
        const remainingEl = card.querySelector(".progress-remaining");

        if (diffMs <= 0) {
          if (remainingEl) remainingEl.textContent = "It's Time!";
          setProgressValue(bar, 100);
        } else {
          const d = Math.floor(diffMs / (1000 * 60 * 60 * 24));
          const h = Math.floor((diffMs / (1000 * 60 * 60)) % 24);
          const m = Math.floor((diffMs / 1000 / 60) % 60);
          const s = Math.floor((diffMs / 1000) % 60);

          if (remainingEl) {
            if (d > 0) remainingEl.textContent = `${d}d ${h}h left`;
            else if (h > 0) remainingEl.textContent = `${h}h ${m}m left`;
            else remainingEl.textContent = `${m}m ${s}s left!`;
          }

          const totalMs = 14 * 24 * 60 * 60 * 1000;
          const pct = Math.max(0, 100 - ((diffMs / totalMs) * 100));
          setProgressValue(bar, Math.min(100, pct));
        }
      });

      const curIntMinute = t.getHours() * 60 + t.getMinutes();
      if (curIntMinute !== _lastBadgeMinute) {
        injectCalendarBadges();
      }

      /* ---------- Break timer overlay ---------- */
      const overlay = document.getElementById("breakOverlay");
      const breakTimeEl = document.getElementById("breakOverlayTime");
      const breakRing = document.getElementById("breakProgressRing");
      const breakNextEl = document.getElementById("breakOverlayNext");
      const inExamMode = document.body.classList.contains("exam-mode");
      let breakActive = false;

      if (!inExamMode && _SCHEDULE) {
        const nowDayNameInner = dayNames[t.getDay()];
        const rawPeriods = _SCHEDULE[nowDayNameInner];
        if (rawPeriods && rawPeriods.length > 0) {
          const hasClass = ScheduleEngine.isClassDay(nowDayNameInner, t, _holidays);
          if (hasClass) {
            for (let i = 0; i < rawPeriods.length - 1; i++) {
              const currentEnd = minutesOf(rawPeriods[i][1]);
              const nextStart = minutesOf(rawPeriods[i + 1][0]);
              const gap = nextStart - currentEnd;
              if (gap > 0 && curMinutes >= currentEnd && curMinutes < nextStart) {
                breakActive = true;
                const gapMins = nextStart - currentEnd;
                const elapsedMins = curMinutes - currentEnd;
                const pct = Math.min(100, Math.max(0, (elapsedMins / gapMins) * 100));
                setProgressValue(breakRing, pct);
                const totalSecs = Math.max(0, Math.round((nextStart - curMinutes) * 60));
                const m = Math.floor(totalSecs / 60);
                const s = totalSecs % 60;
                if (breakTimeEl) breakTimeEl.textContent = `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
                const nextKey = rawPeriods[i + 1][2];
                const nextSubj = _SUBJECTS && _SUBJECTS[nextKey] ? _SUBJECTS[nextKey].name : nextKey;
                if (breakNextEl) breakNextEl.textContent = nextSubj;
                break;
              }
            }
          }
        }
      }

      if (overlay) overlay.style.display = (breakActive && !inExamMode) ? "" : "none";

      updateLiveHeroCard(t, curMinutes, isHolidayToday, breakActive, inExamMode);

      if (!inExamMode) {
        const shouldHidePanels = breakActive && !breakTimetableVisible;
        panelsEl.style.display = shouldHidePanels ? "none" : "";
        const todayPanel = panelsEl.querySelector(".day-panel.active");
        if (todayPanel) {
          todayPanel.style.opacity = "";
          todayPanel.style.pointerEvents = "";
        }
        if (!shouldHidePanels) {
          updateContainerHeight(false);
        }
        if (!breakActive) breakTimetableVisible = false;
      } else {
        panelsEl.style.display = "";
      }

      const viewBtn = document.getElementById("breakViewTimetableBtn");
      if (viewBtn) {
        viewBtn.textContent = breakTimetableVisible ? "Hide Timetable" : "View Timetable";
      }
    }

    updateProgressBars();

    const breakViewBtn = document.getElementById("breakViewTimetableBtn");
    if (breakViewBtn) {
      breakViewBtn.addEventListener("click", () => {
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
    console.error("Failed to load timetable data:", error);
    const panels = document.getElementById("panels");
    if (panels) {
      panels.innerHTML = `<div class="free-note">Error loading schedule. Please check your connection.<br><span style="font-size:12px;color:var(--ds);">${error.message || error}</span></div>`;
    }
  }
}

/* ---------- Dev controls (DEV-ONLY) ---------- */
function setupDevDatePicker() {
  const panel = document.getElementById("devPanel");
  if (!panel) return;
  panel.style.display = "";

  const viewportBtns = panel.querySelectorAll("#devViewportGroup m3e-button[data-viewport]");
  const currentViewport = ClientStore.getDevViewport() || "auto";

  function setViewport(mode) {
    document.body.classList.remove("dev-mobile-ui", "dev-desktop-ui");
    if (mode === "mobile") {
      document.body.classList.add("dev-mobile-ui");
    } else if (mode === "desktop") {
      document.body.classList.add("dev-desktop-ui");
    }
    viewportBtns.forEach(btn => {
      const isSelected = btn.dataset.viewport === mode;
      btn.classList.toggle("active", isSelected);
      btn.selected = isSelected;
      btn.setAttribute("aria-checked", String(isSelected));
    });
    window.dispatchEvent(new Event("resize"));
  }

  setViewport(currentViewport);

  viewportBtns.forEach(btn => {
    btn.addEventListener("click", () => {
      const mode = btn.dataset.viewport;
      ClientStore.setDevViewport(mode === "auto" ? "" : mode);
      setViewport(mode);
    });
  });

  const dateInput = document.getElementById("devDateInput");
  const timeInput = document.getElementById("devTimeInput");
  const datePicker = document.getElementById("devDatePicker");
  const timePicker = document.getElementById("devTimePicker");
  const resetBtn = document.getElementById("devDateReset");
  const label = document.getElementById("devDateLabel");

  function formatLocalDate(d) {
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, "0");
    const day = String(d.getDate()).padStart(2, "0");
    return `${y}-${m}-${day}`;
  }

  function formatLocalTime(d) {
    const h = String(d.getHours()).padStart(2, "0");
    const min = String(d.getMinutes()).padStart(2, "0");
    return `${h}:${min}`;
  }

  const stored = sessionStorage.getItem("timetableTestDate");
  const initialDate = stored ? new Date(stored) : new Date();
  if (dateInput) dateInput.value = formatLocalDate(initialDate);
  if (timeInput) timeInput.value = formatLocalTime(initialDate);
  if (datePicker) {
    datePicker.setAttribute("date", formatLocalDate(initialDate));
    datePicker.date = initialDate;
  }
  if (timePicker) {
    timePicker.date = initialDate;
  }

  if (stored) {
    const diff = Date.now() - Number(sessionStorage.getItem("timetableTestAt"));
    const totalSec = Math.floor(diff / 1000);
    const h = Math.floor(totalSec / 3600);
    const m = Math.floor((totalSec % 3600) / 60);
    const s = totalSec % 60;
    if (label) {
      label.textContent = "Virtual time: " + initialDate.toLocaleString() + " (running " + (h ? h + "h " : "") + (m ? m + "m " : "") + s + "s ago)";
    }
  } else if (label) {
    label.textContent = "Live mode. Set date/time below to test future schedule.";
  }

  if (dateInput && datePicker) {
    dateInput.addEventListener("click", () => {
      if (typeof datePicker.show === "function") {
        datePicker.show(dateInput);
      }
    });
    datePicker.addEventListener("change", () => {
      if (datePicker.date instanceof Date && !isNaN(datePicker.date)) {
        dateInput.value = formatLocalDate(datePicker.date);
        setDevDateTime();
      }
    });
  }

  if (timeInput && timePicker) {
    timeInput.addEventListener("click", () => {
      if (typeof timePicker.show === "function") {
        timePicker.show(timeInput);
      }
    });
    timePicker.addEventListener("change", () => {
      if (timePicker.date instanceof Date && !isNaN(timePicker.date)) {
        timeInput.value = formatLocalTime(timePicker.date);
        setDevDateTime();
      }
    });
  }

  if (resetBtn) {
    resetBtn.addEventListener("click", () => {
      ClientStore.clearDevTestDate();
      location.reload();
    });
  }

  function setDevDateTime() {
    if (!dateInput || !timeInput || !dateInput.value || !timeInput.value) return;
    const iso = dateInput.value + "T" + timeInput.value + ":00";
    ClientStore.setDevTestDate(iso);
    location.reload();
  }
}

/* ---------- Exam Mode ---------- */
function checkExamMode() {
  const manualForce = _settings && _settings.forceExamMode === true;
  let autoActive = false;
  let examInfo = null;

  const activeExams = (_events || []).filter(e => e.type === "exam" && !isEventExpired(e));

  if (!manualForce) {
    const now = getDevNow();
    const today = new Date(now);
    today.setHours(0, 0, 0, 0);
    const tomorrow = new Date(today);
    tomorrow.setDate(tomorrow.getDate() + 1);

    for (const ev of activeExams) {
      const parts = ev.date.split("-").map(Number);
      const evDate = new Date(parts[0], parts[1] - 1, parts[2]);
      evDate.setHours(0, 0, 0, 0);
      if (evDate >= today && evDate <= tomorrow) {
        autoActive = true;
        examInfo = ev;
        break;
      }
    }
  }

  const active = manualForce || autoActive;
  document.body.classList.toggle("exam-mode", active);

  const banner = document.getElementById("examModeBanner");
  const bannerText = document.getElementById("examModeBannerText");
  const content = document.getElementById("examModeContent");
  if (!banner || !content) return;

  if (active) {
    const reason = manualForce
      ? "Exam mode manually enabled by admin."
      : (examInfo
        ? `${examInfo.title}${examInfo.subject ? " (" + examInfo.subject + ")" : ""} is scheduled ${new Date(examInfo.date).toDateString() === getDevNow().toDateString() ? "today" : "tomorrow"}.`
        : "Exam mode active.");
    if (bannerText) {
      bannerText.textContent = reason;
    } else {
      banner.textContent = `Exam mode · ${reason}`;
    }
    banner.style.display = "";

    const examEvents = activeExams.sort((a, b) => new Date(a.date) - new Date(b.date));
    content.innerHTML = "";
    if (examEvents.length === 0) {
      content.innerHTML = `<div class="free-note">No upcoming exams scheduled.</div>`;
    } else {
      const segList = document.createElement("m3e-list");
      segList.setAttribute("variant", "segmented");
      segList.className = "day-segmented-list exam-segmented-list";
      examEvents.forEach((ev, idx) => segList.appendChild(createEventCard(ev, { showExamDetails: idx === 0 })));
      content.appendChild(segList);
    }
  } else {
    banner.style.display = "none";
  }
}

/* ---------- Midnight crossover ---------- */
function checkForDateChange() {
  const today = getDevNow().toDateString();
  if (today !== _lastCheckedDate) {
    _lastCheckedDate = today;
    _lastBadgeMinute = -1;
    renderEvents();
    checkExamMode();
    if (typeof _onHolidaysUpdated === "function") _onHolidaysUpdated();
  }
}

/* ---------- Auto-refresh events ---------- */
document.addEventListener("visibilitychange", () => {
  if (!document.hidden) { updateProgressBars(); checkForDateChange(); }
});

window.checkForDateChange = checkForDateChange;

/* --- Tap title 7 times with 1.5s delay to open admin --- */
let titleClicks = 0;
let clickTimer = null;
const titleEl = document.getElementById("appBarTitle");
if (titleEl) {
  titleEl.addEventListener("click", () => {
    titleClicks++;
    clearTimeout(clickTimer);
    clickTimer = setTimeout(() => { titleClicks = 0; }, 1500);
    if (titleClicks >= 7) {
      titleClicks = 0;
      window.location.href = "admin.html";
    }
  });
}

initTimetableApp();
