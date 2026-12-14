<h1 align="center">TimeTable</h1>

<p align="center">
  An offline-first Progressive Web App (PWA) for KTU S4 Computer Science class schedules, live period countdowns, attendance tracking, and academic deadlines.
</p>

<p align="center">
  <img src="https://img.shields.io/badge/tests-43%20passed-success?style=flat-square" alt="Tests">
  <img src="https://img.shields.io/badge/UI-Material%203%20Expressive-indigo?style=flat-square" alt="Material 3 Expressive">
  <img src="https://img.shields.io/badge/architecture-Zero--Build%20ES%20%2B%20UMD-blue?style=flat-square" alt="Architecture">
  <img src="https://img.shields.io/badge/backend-Vercel%20Edge%20Config-black?style=flat-square" alt="Backend">
  <img src="https://img.shields.io/badge/PWA-offline--ready-purple?style=flat-square" alt="PWA">
</p>

---

## Features

- **Live Timetable (`Schedule`)**: Weekday tabs (`Mon`–`Sat`), real-time class progress bars, multi-period split markers for lab sessions, remedial sessions, and auto-scroll to the active period.
- **Break Countdown Overlay**: Circular timer ring tracking remaining break minutes (> 5 min intervals) with an "Up Next" preview of the upcoming class.
- **Saturday Rotation Engine**: Automatically distinguishes 1st, 3rd, and 5th working Saturdays from 2nd and 4th off Saturdays.
- **Attendance Tracker (`Attendance`)**:
  - Tracks eligibility against KTU thresholds (**75%** boys / **73%** girls) with safe-bunk and classes-needed calculations across `Track` and `Progress` sub-tabs.
  - Supports **Present (`P`)**, **Absent (`A`)**, **Duty Leave (`DL`)**, and **Cancelled (`C`)** marks, plus **All present** / **All absent** bulk actions, starting offsets, and JSON backup import/export.
  - Slot-keyed (`YYYY-MM-DD|HH:MM` and per-hour `#i`) storage in `localStorage` so retroactive admin substitutions automatically recalculate subject totals.
  - Splits substituted 3-hour lab sessions into individual 1-hour attendance rows (disabling marks on `CANCELLED`/free hours) and supports personal per-slot overrides.
- **Tasks & Deadlines (`Tasks`)**: Upcoming exams, class tests, assignments, and reminders that expire automatically at **13:30 IST** on their scheduled date, with per-device task completion stored in `localStorage`.
- **Subjects & Advisors (`Subjects`)**: Course directory and faculty metadata derived from `data.json`.
- **Dynamic Tab Swiping**: `SwipeNavigator` discovers top-level `.m3-view` tabs dynamically from the DOM in order, while leaving schedule day tabs and nested `<m3e-tabs>` unaffected by swipes.
- **Holiday & Exam Modes**: Admin-declared holidays (single-day or `from`/`to` ranges) pause class progress and attendance; Exam Mode activates manually or automatically within 24 hours of a scheduled exam and grants 6-hour attendance credit for exam days.
- **Material 3 Expressive Shell**: Adaptive mobile bottom navigation bar and desktop navigation rail, Light/Dark mode with system detection, and a customizable dynamic seed-color theme picker (`@m3e/web`).
- **Admin Dashboard (`admin.html`)**: Password-protected manager for single events, batch exam series, date-range holidays, single-period and per-hour lab substitutions, remedial sessions, and global settings.
- **Developer Tools & Offline PWA**: `?dev=1` time-travel and viewport simulation controls, Service Worker caching (`sw.js`), branch-aware dev icon swapping (`scripts/vercel-build.mjs`), and install prompts.

---

## Architecture

Built as a zero-build web application with decoupled domain engines and Material 3 Expressive web components:

- **UI Layer**: Vanilla ES modules + `@m3e/web` Material 3 Expressive components (`js/m3-shell.js`, `js/timetable.js`, `js/attendance.js`, `js/features.js`, `js/admin.js`) with CSS custom properties (`css/`).
- **Decoupled Modules (UMD)**:
  - `ScheduleEngine` (`js/schedule-engine.js`): Pure domain logic for times, breaks, Saturday working days, holidays, and exam windows.
  - `AttendanceEngine` (`js/attendance-engine.js`): Pure slot-keyed attendance calculations, per-hour lab splitting, remedial merging, KTU eligibility math, and backup payload validation.
  - `SwipeNavigator` (`js/swipe-navigator.js`): Touch swipe gesture detector and dynamic `.m3-view` tab transition controller.
  - `ClientStore` (`js/client-store.js`): `localStorage` persistence for themes, seed colors, task completions, attendance records/offsets/local substitutions, install prompts, and dev overrides.
  - `EventsRepository` (`api/lib/events-repository.js`): Hexagonal data layer supporting Vercel Edge Config and an `InMemoryAdapter` for tests.
- **Backend**: Vercel Serverless Functions (`api/events.js`, `api/admin/events.js`) backed by Vercel Edge Config, with static schedule data in `data.json`.

### What is Needed
- A modern web browser (with ES module support).
- Node.js (v18+) for running the test suite or Vercel CLI.
- Optional: Vercel CLI and Edge Config credentials for running the `/api/*` admin endpoints locally.

### What is NOT Needed
- No bundlers or compilers (no Webpack, Vite, Rollup, Parcel, or Babel).
- No client-side npm install or framework runtime (no React, Vue, Angular, or Svelte).
- No SQL/NoSQL database server.

---

## Getting Started

### Local Static Server
Because there is no build step, serve the repository directly:

```bash
# Python
python -m http.server 3000

# or Node
npx serve .
```

Open `http://localhost:3000/?dev=1` to enable developer time-travel and viewport simulation controls.

### Full-Stack (with Vercel Serverless)

```bash
npm install
npx vercel dev
```

Required environment variables for admin operations:
```env
ADMIN_PASSWORD=your_password
EDGE_CONFIG=https://edge-config.vercel.com/ecfg_xxxx?token=xxxx
EDGE_CONFIG_ID=ecfg_xxxx
VERCEL_API_TOKEN=your_vercel_token
```

---

## Testing

Run the unit test suite using Node's built-in test runner:

```bash
npm test
# or
node --test
```

All **43 tests** across `tests/` (`api-handlers`, `attendance-engine`, `client-store`, `events-repository`, `schedule-engine`, and `swipe-navigator`) verify schedule rules, Saturday rotations, attendance math and lab splitting, storage behavior, swipe navigation, and repository mutations.

---

## Documentation

- [`GLOSSARY.md`](GLOSSARY.md): Domain terminology for periods, breaks, Saturday working days, events, attendance records, substitutions, remedials, and duty leave.
- [`docs/adr/`](docs/adr/): Architecture Decision Records for static edge delivery and personal task completion semantics.

---

## License

Personal and academic use.
