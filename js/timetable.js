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

function createEventCard(ev) {
  const card = document.createElement("m3e-card");
  card.className = "card now event-card";
  card.setAttribute("variant", "outlined");

  const subAccent = subjectAccent(ev.subject);
  const accent = subAccent || (_ACCENT && _ACCENT.ACT) || ["var(--act)", "var(--act-soft)"];
  card.style.setProperty("--card-accent", accent[0]);

  card.dataset.eventDate = ev.date;
  card.dataset.eventType = ev.type;

  if (ev.subject && _SUBJECTS) {
    for (const [k, details] of Object.entries(_SUBJECTS)) {
      if (details.name === ev.subject) {
        card.dataset.eventSubjectKey = k;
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
  if (completed) card.classList.add("is-completed");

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
        ? `<m3e-button class="complete-btn completed" variant="tonal" aria-label="Undo completion"><span class="material-symbols-outlined" style="font-size:16px;margin-right:4px;">undo</span>Undo</m3e-button>`
        : `<m3e-button class="complete-btn" variant="outlined" aria-label="Mark as completed"><span class="material-symbols-outlined" style="font-size:16px;margin-right:4px;">check</span>Done</m3e-button>`)
    : "";

  card.innerHTML = `
    <div class="card-main">
      <div class="card-time event-date-col">
        <span class="p-num num">${dateStr}</span>
        <span class="p-time">${shortLabel}</span>
      </div>
      <div class="card-body">
        <div class="card-info">
          <div class="event-top-row">
            <span class="now-tag" style="background:${accent[0]}">${displayTag}</span>
            ${completeBtnHtml}
          </div>
          <p class="subj-name">${mainHeading}</p>
          <div class="progress-wrap">
            <m3e-linear-progress-indicator class="m3-event-progress" value="0" max="100"></m3e-linear-progress-indicator>
            <span class="progress-remaining num"></span>
          </div>
        </div>
      </div>
    </div>
  `;

  if (canComplete) {
    const btn = card.querySelector(".complete-btn");
    if (btn) {
      btn.addEventListener("click", function(e) {
        e.stopPropagation();
        toggleEventComplete(ev);
      });
    }
  }
  return card;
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
    if (ev.type !== "exam" && isEventCompleted(ev)) return false;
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
  const { upcoming, exams } = getFilteredEvents();

  renderUrgentTasksStrip(upcoming);

  // Render Tasks View list with active filter chip
  const container = document.getElementById("upcomingTasks");
  if (container) {
    container.innerHTML = "";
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
      filtered.forEach(ev => container.appendChild(createEventCard(ev)));
    }
  }

  // Render Exams tab inside Schedule View
  const examsPanel = document.querySelector('.day-panel[data-day="Exams"]');
  if (examsPanel) {
    examsPanel.innerHTML = "";
    if (exams.length === 0) {
      examsPanel.innerHTML = `<div class="free-note">No upcoming exams scheduled. You're safe (for now).</div>`;
    } else {
      exams.forEach(ev => examsPanel.appendChild(createEventCard(ev)));
    }
  }
}

/* ---------- Task Filter Chips ---------- */
(function initTaskFilters() {
  const filterWrap = document.getElementById("taskFilterChips");
  if (!filterWrap) return;
  filterWrap.addEventListener("click", (e) => {
    const chip = e.target.closest(".filter-chip[data-filter]");
    if (!chip) return;
    _taskFilter = chip.dataset.filter || "all";
    filterWrap.querySelectorAll(".filter-chip").forEach(c => {
      c.classList.toggle("active", c === chip);
    });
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

    const DAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Exams"];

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
    const panelsEl = document.getElementById("panels");
    panelsEl.innerHTML = "";
    const panelsTrack = document.createElement("div");
    panelsTrack.className = "panels-track";
    panelsEl.appendChild(panelsTrack);

    const indicator = document.createElement("div");
    indicator.className = "tab-indicator";
    indicator.style.transition = "none";
    tabsEl.appendChild(indicator);

    DAYS.forEach((day) => {
      const isToday = day === nowDayName;
      const isClassDay = isClassDayToday(day);
      const isExamsTab = day === "Exams";

      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "tab" + (isToday && !isExamsTab ? " today" : "");
      btn.dataset.day = day;
      btn.setAttribute("aria-label", day);

      const tabLabel = isExamsTab ? "Exams" : day.slice(0, 3);
      btn.innerHTML = `${tabLabel}<span class="dot" aria-hidden="true"></span>`;

      let touchTriggered = false;
      btn.addEventListener("touchstart", (e) => {
        touchTriggered = true;
        e.preventDefault();
        selectDay(day);
      }, { passive: false });

      btn.addEventListener("pointerdown", (e) => {
        if (e.pointerType === "touch") return;
        if (e.button !== 0) return;
        selectDay(day);
      });

      btn.addEventListener("click", () => {
        if (touchTriggered) {
          touchTriggered = false;
          return;
        }
        selectDay(day);
      });
      tabsEl.appendChild(btn);

      const panel = document.createElement("div");
      panel.className = "day-panel";
      panel.dataset.day = day;

      if (isExamsTab) {
        panel.innerHTML = `<div class="free-note">No upcoming exams scheduled.</div>`;
        panelsTrack.appendChild(panel);
        return;
      }

      if (day === "Saturday") {
        const banner = document.createElement("div");
        const bannerInfo = getSaturdayBannerInfo(now);
        banner.className = bannerInfo.className;
        banner.textContent = bannerInfo.message;
        panel.appendChild(banner);
      }

      const rawPeriods = SCHEDULE[day];
      if (!rawPeriods || rawPeriods.length === 0) {
        panel.insertAdjacentHTML("beforeend", `<div class="free-note">No classes scheduled.</div>`);
        panelsTrack.appendChild(panel);
        return;
      }

      const periods = withBreaks(rawPeriods);

      periods.forEach((p) => {
        const [start, end, key, note, subCount] = p;

        if (key === "BREAK") {
          const isBreakNow = isClassDay && nowMinutes >= minutesOf(start) && nowMinutes < minutesOf(end);
          const card = document.createElement("m3e-card");
          card.className = "card break" + (isBreakNow ? " now" : "");
          card.setAttribute("variant", "outlined");
          card.dataset.startMin = minutesOf(start);
          card.dataset.endMin = minutesOf(end);
          card.innerHTML = `
            <div class="card-main">
              <div class="card-time">
                <span class="p-time num">${fmt(start)}<br>${fmt(end)}</span>
              </div>
              <div class="card-body">
                <div class="card-info">
                  ${isBreakNow ? `<span class="now-tag break-now-tag">Ongoing break</span><br>` : ""}
                  <p class="subj-name">Break</p>
                  <p class="subj-sub">${note} free</p>
                  ${isBreakNow ? `<div class="progress-wrap"><m3e-linear-progress-indicator class="m3-period-progress" value="0" max="100"></m3e-linear-progress-indicator><span class="progress-remaining num"></span></div>` : ""}
                </div>
              </div>
            </div>
          `;
          panel.appendChild(card);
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

        const card = document.createElement("m3e-card");
        card.className = "card" + (isNow ? " now" : "");
        card.setAttribute("variant", isNow ? "elevated" : "outlined");
        card.style.setProperty("--card-accent", accent[0]);
        card.dataset.startMin = minutesOf(start);
        card.dataset.endMin = minutesOf(end);
        card.dataset.subjectKey = key;
        card.dataset.dividerCount = dividerCount;

        card.innerHTML = `
          <div class="card-main">
            <div class="card-time">
              <span class="p-time num">${fmt(start)}<br>${fmt(end)}</span>
            </div>
            <div class="card-body">
              <div class="card-info">
                ${isNow ? `<span class="now-tag">Ongoing lecture</span><br>` : ""}
                <p class="subj-name">${subj.name}${extraNote ? ` <span class="subj-note">(${extraNote})</span>` : ""}</p>
                <p class="subj-sub">${subLine}</p>
                ${isNow ? `<div class="progress-wrap"><div class="progress-track-wrap">${dividersHtml}<m3e-linear-progress-indicator class="m3-period-progress" value="0" max="100"></m3e-linear-progress-indicator></div><span class="progress-remaining num"></span></div>` : ""}
              </div>
              <m3e-chip class="fac-chip" style="--chip-accent:${accent[0]}; --chip-soft:${accent[1]};">${chipLabel}</m3e-chip>
            </div>
          </div>
        `;
        panel.appendChild(card);
      });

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

      const allTabs = tabsEl.querySelectorAll(".tab");
      allTabs.forEach((t, i) => t.classList.toggle("active", i === targetIdx));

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
        indicator.style.transition = `transform ${durationMs}ms var(--ease-out), width ${durationMs}ms var(--ease-out)`;
        updateContainerHeight(true, durationMs);
      } else {
        panelsTrack.style.transition = "none";
        indicator.style.transition = "none";
        updateContainerHeight(false);
      }

      panelsTrack.style.transform = `translateX(-${targetIdx * 100}%)`;
      moveIndicator();

      if (animate) {
        animTimer = setTimeout(() => {
          panelsTrack.style.transition = "none";
          panelsEl.style.transition = "none";
          indicator.style.transition = "";
          updateContainerHeight(false);
          panelsTrack.classList.remove("swiping");
          animTimer = null;
        }, durationMs + 20);
      }
    }

    function moveIndicator() {
      const activeTab = tabsEl.querySelector(".tab.active");
      if (!activeTab) return;
      indicator.style.transform = "translateX(" + activeTab.offsetLeft + "px)";
      indicator.style.width = activeTab.offsetWidth + "px";
    }

    window.addEventListener("resize", () => {
      moveIndicator();
      updateContainerHeight(false);
    });

    /* ---------- Swipe / live interactive touch drag to change day ---------- */
    const swipeNav = SwipeNavigator.createSwipeNavigator({
      containerEl: panelsEl,
      trackEl: panelsTrack,
      indicatorEl: indicator,
      tabsEl: tabsEl,
      getItemsCount: () => DAYS.length,
      getCurrentIndex: () => DAYS.indexOf(currentDay),
      onSelect: (targetIdx, animate) => {
        selectDay(DAYS[targetIdx], animate);
      },
    });
    swipeNav.mount();

    /* ---------- Legend (Subjects View) ---------- */
    const legendEl = document.getElementById("legend");
    if (legendEl) {
      legendEl.innerHTML = "";
      data.LEGEND.forEach(([key, name, sub]) => {
        const accent = _ACCENT[key];
        const item = document.createElement("m3e-card");
        item.className = "legend-item";
        item.setAttribute("variant", "outlined");
        item.style.setProperty("--card-accent", accent[0]);
        item.innerHTML = `
          <div class="legend-item-inner">
            <span class="legend-swatch" style="background:${accent[0]}"></span>
            <div class="legend-text">
              <b>${name}</b>
              <span>${sub}</span>
            </div>
          </div>
        `;
        legendEl.appendChild(item);
      });
    }

    selectDay(DAYS.includes(nowDayName) ? nowDayName : "Monday", false);
    requestAnimationFrame(() => {
      indicator.style.transition = "";
      moveIndicator();
      updateContainerHeight(false);
    });
    if (document.fonts && document.fonts.ready) {
      document.fonts.ready.then(() => {
        moveIndicator();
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
          const banner = document.createElement("div");
          banner.className = bannerInfo.className;
          banner.textContent = bannerInfo.message;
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
        const [start, end, key, note] = activePeriod;
        const startMin = minutesOf(start);
        const endMin = minutesOf(end);
        const state = ScheduleEngine.getPeriodState(startMin, endMin, t.getHours() * 60 + t.getMinutes(), t.getSeconds());
        const subjData = _SUBJECTS && _SUBJECTS[key];
        const accent = subjData && _ACCENT ? _ACCENT[subjData.accentKey] : ["var(--md-sys-color-primary)", "var(--md-sys-color-primary-container)"];
        const remainingText = state.remainingMinutes <= 0 ? "Wrapping up" : `${minsToLabel(state.remainingMinutes)} left`;

        hero.style.display = "";
        hero.style.setProperty("--hero-accent", accent[0]);
        hero.innerHTML = `
          <div class="hero-inner">
            <div class="hero-top">
              <span class="hero-pill hero-pill--live"><span class="hero-pulse"></span>Live Now</span>
              <span class="hero-time num">${fmt(start)} – ${fmt(end)}</span>
            </div>
            <div class="hero-subject-row">
              <div>
                <h2 class="hero-title">${subjData ? subjData.name : key}${note ? ` <span class="subj-note">(${note})</span>` : ""}</h2>
                <p class="hero-sub">${subjData ? subjData.subLine : ""}</p>
              </div>
              <m3e-chip class="fac-chip" style="--chip-accent:${accent[0]}; --chip-soft:${accent[1]};">${subjData ? subjData.chipLabel : key}</m3e-chip>
            </div>
            <div class="hero-progress-row">
              <m3e-linear-progress-indicator id="heroProgressBar" value="${state.progressPercent.toFixed(1)}" max="100"></m3e-linear-progress-indicator>
              <span class="hero-remaining num">${remainingText}</span>
            </div>
          </div>
        `;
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
        const todayPanel = panelsEl.querySelector(".day-panel.active");
        if (todayPanel) {
          if (breakActive && !breakTimetableVisible) {
            todayPanel.style.opacity = "0";
            todayPanel.style.pointerEvents = "none";
          } else {
            todayPanel.style.opacity = "";
            todayPanel.style.pointerEvents = "";
          }
        }
        if (!breakActive) breakTimetableVisible = false;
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

  const viewportBtns = panel.querySelectorAll("#devViewportGroup .dev-toggle-btn");
  const currentViewport = ClientStore.getDevViewport() || "auto";

  function setViewport(mode) {
    document.body.classList.remove("dev-mobile-ui", "dev-desktop-ui");
    if (mode === "mobile") {
      document.body.classList.add("dev-mobile-ui");
    } else if (mode === "desktop") {
      document.body.classList.add("dev-desktop-ui");
    }
    viewportBtns.forEach(btn => {
      btn.classList.toggle("active", btn.dataset.viewport === mode);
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
  const dateBtn = document.getElementById("devDateBtn");
  const timeBtn = document.getElementById("devTimeBtn");
  const resetBtn = document.getElementById("devDateReset");
  const label = document.getElementById("devDateLabel");

  const calPopup = document.getElementById("devCalendarPopup");
  const calTitle = document.getElementById("devCalTitle");
  const calGrid = document.getElementById("devCalGrid");
  const calPrev = document.getElementById("devCalPrev");
  const calNext = document.getElementById("devCalNext");
  const calTodayBtn = document.getElementById("devCalTodayBtn");
  const calCloseBtn = document.getElementById("devCalCloseBtn");

  const timePopup = document.getElementById("devTimePopup");
  const timeHourSelect = document.getElementById("devTimeHourSelect");
  const timeMinSelect = document.getElementById("devTimeMinSelect");
  const timeApplyBtn = document.getElementById("devTimeApplyBtn");
  const timeNowBtn = document.getElementById("devTimeNowBtn");
  const timeCloseBtn = document.getElementById("devTimeCloseBtn");
  const timePresetBtns = document.querySelectorAll(".dev-time-preset-btn");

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
  if (stored) {
    const d = new Date(stored);
    dateInput.value = formatLocalDate(d);
    timeInput.value = formatLocalTime(d);
    const diff = Date.now() - Number(sessionStorage.getItem("timetableTestAt"));
    const totalSec = Math.floor(diff / 1000);
    const h = Math.floor(totalSec / 3600);
    const m = Math.floor((totalSec % 3600) / 60);
    const s = totalSec % 60;
    label.textContent = "Virtual time: " + d.toLocaleString() + " (running " + (h ? h + "h " : "") + (m ? m + "m " : "") + s + "s ago)";
  } else {
    const now = new Date();
    dateInput.value = formatLocalDate(now);
    timeInput.value = formatLocalTime(now);
    label.textContent = "Live mode. Set date/time below to test future schedule.";
  }

  let calViewYear = new Date().getFullYear();
  let calViewMonth = new Date().getMonth();

  const monthNames = [
    "January", "February", "March", "April", "May", "June",
    "July", "August", "September", "October", "November", "December",
  ];

  function renderCalendar(year, month) {
    if (!calTitle || !calGrid) return;
    calTitle.textContent = `${monthNames[month]} ${year}`;
    calGrid.innerHTML = "";

    const firstDay = new Date(year, month, 1);
    let startDay = firstDay.getDay() - 1;
    if (startDay === -1) startDay = 6;

    const daysInMonth = new Date(year, month + 1, 0).getDate();
    const todayStr = formatLocalDate(new Date());
    const selectedStr = dateInput.value;

    for (let i = 0; i < startDay; i++) {
      const empty = document.createElement("div");
      empty.className = "dev-cal-day empty";
      calGrid.appendChild(empty);
    }

    for (let d = 1; d <= daysInMonth; d++) {
      const dayBtn = document.createElement("button");
      dayBtn.type = "button";
      dayBtn.className = "dev-cal-day";
      dayBtn.textContent = String(d);

      const dStr = `${year}-${String(month + 1).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
      if (dStr === todayStr) dayBtn.classList.add("today");
      if (dStr === selectedStr) dayBtn.classList.add("selected");

      dayBtn.addEventListener("click", () => {
        dateInput.value = dStr;
        if (calPopup) calPopup.style.display = "none";
        setDevDateTime();
      });

      calGrid.appendChild(dayBtn);
    }
  }

  function toggleCalendar(e) {
    if (e) e.stopPropagation();
    if (!calPopup) return;
    if (timePopup) timePopup.style.display = "none";

    if (calPopup.style.display === "none") {
      const curParts = (dateInput.value || "").split("-").map(Number);
      if (curParts.length === 3 && !isNaN(curParts[0])) {
        calViewYear = curParts[0];
        calViewMonth = curParts[1] - 1;
      } else {
        const now = new Date();
        calViewYear = now.getFullYear();
        calViewMonth = now.getMonth();
      }
      renderCalendar(calViewYear, calViewMonth);
      calPopup.style.display = "block";
    } else {
      calPopup.style.display = "none";
    }
  }

  if (dateInput) dateInput.addEventListener("click", toggleCalendar);
  if (dateBtn) dateBtn.addEventListener("click", toggleCalendar);

  if (calPrev) {
    calPrev.addEventListener("click", (e) => {
      e.stopPropagation();
      calViewMonth--;
      if (calViewMonth < 0) { calViewMonth = 11; calViewYear--; }
      renderCalendar(calViewYear, calViewMonth);
    });
  }

  if (calNext) {
    calNext.addEventListener("click", (e) => {
      e.stopPropagation();
      calViewMonth++;
      if (calViewMonth > 11) { calViewMonth = 0; calViewYear++; }
      renderCalendar(calViewYear, calViewMonth);
    });
  }

  if (calTodayBtn) {
    calTodayBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      dateInput.value = formatLocalDate(new Date());
      if (calPopup) calPopup.style.display = "none";
      setDevDateTime();
    });
  }

  if (calCloseBtn) {
    calCloseBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      if (calPopup) calPopup.style.display = "none";
    });
  }

  if (timeHourSelect && timeMinSelect) {
    timeHourSelect.innerHTML = "";
    for (let h = 0; h < 24; h++) {
      const opt = document.createElement("option");
      const val = String(h).padStart(2, "0");
      opt.value = val;
      opt.textContent = val;
      timeHourSelect.appendChild(opt);
    }

    timeMinSelect.innerHTML = "";
    for (let m = 0; m < 60; m += 5) {
      const opt = document.createElement("option");
      const val = String(m).padStart(2, "0");
      opt.value = val;
      opt.textContent = val;
      timeMinSelect.appendChild(opt);
    }
  }

  function syncTimeSelects() {
    const parts = (timeInput.value || "09:00").split(":");
    if (timeHourSelect && parts[0]) timeHourSelect.value = parts[0];
    if (timeMinSelect && parts[1]) {
      const minNum = Math.round(Number(parts[1]) / 5) * 5;
      const roundedVal = String(minNum >= 60 ? 55 : minNum).padStart(2, "0");
      timeMinSelect.value = roundedVal;
    }
  }

  function toggleTimePicker(e) {
    if (e) e.stopPropagation();
    if (!timePopup) return;
    if (calPopup) calPopup.style.display = "none";

    if (timePopup.style.display === "none") {
      syncTimeSelects();
      timePopup.style.display = "block";
    } else {
      timePopup.style.display = "none";
    }
  }

  if (timeInput) timeInput.addEventListener("click", toggleTimePicker);
  if (timeBtn) timeBtn.addEventListener("click", toggleTimePicker);

  timePresetBtns.forEach(btn => {
    btn.addEventListener("click", (e) => {
      e.stopPropagation();
      const presetTime = btn.dataset.time;
      if (presetTime) {
        timeInput.value = presetTime;
        if (timePopup) timePopup.style.display = "none";
        setDevDateTime();
      }
    });
  });

  if (timeApplyBtn) {
    timeApplyBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      if (timeHourSelect && timeMinSelect) {
        timeInput.value = `${timeHourSelect.value}:${timeMinSelect.value}`;
        if (timePopup) timePopup.style.display = "none";
        setDevDateTime();
      }
    });
  }

  if (timeNowBtn) {
    timeNowBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      timeInput.value = formatLocalTime(new Date());
      if (timePopup) timePopup.style.display = "none";
      setDevDateTime();
    });
  }

  if (timeCloseBtn) {
    timeCloseBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      if (timePopup) timePopup.style.display = "none";
    });
  }

  document.addEventListener("click", (e) => {
    const dateWrap = document.getElementById("devDatePickerWrapper");
    const timeWrap = document.getElementById("devTimePickerWrapper");
    if (calPopup && dateWrap && !dateWrap.contains(e.target)) {
      calPopup.style.display = "none";
    }
    if (timePopup && timeWrap && !timeWrap.contains(e.target)) {
      timePopup.style.display = "none";
    }
  });

  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      if (calPopup) calPopup.style.display = "none";
      if (timePopup) timePopup.style.display = "none";
    }
  });

  if (resetBtn) {
    resetBtn.addEventListener("click", () => {
      ClientStore.clearDevTestDate();
      location.reload();
    });
  }

  function setDevDateTime() {
    if (!dateInput.value || !timeInput.value) return;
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
  const content = document.getElementById("examModeContent");
  if (!banner || !content) return;

  if (active) {
    const reason = manualForce
      ? "Exam mode manually enabled by admin."
      : (examInfo
        ? `${examInfo.title}${examInfo.subject ? " (" + examInfo.subject + ")" : ""} is scheduled ${new Date(examInfo.date).toDateString() === getDevNow().toDateString() ? "today" : "tomorrow"}. Showing exam timetable.`
        : "Exam mode active.");
    banner.textContent = `Exam mode · ${reason}`;

    const examEvents = activeExams.sort((a, b) => new Date(a.date) - new Date(b.date));
    content.innerHTML = "";
    if (examEvents.length === 0) {
      content.innerHTML = `<div class="free-note">No upcoming exams scheduled.</div>`;
    } else {
      examEvents.forEach(ev => content.appendChild(createEventCard(ev)));
    }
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
