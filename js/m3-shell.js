import 'https://esm.sh/@m3e/web@latest/theme';
import 'https://esm.sh/@m3e/web@latest/app-bar';
import 'https://esm.sh/@m3e/web@latest/nav-bar';
import 'https://esm.sh/@m3e/web@latest/nav-rail';
import 'https://esm.sh/@m3e/web@latest/card';
import 'https://esm.sh/@m3e/web@latest/button';
import 'https://esm.sh/@m3e/web@latest/icon-button';
import 'https://esm.sh/@m3e/web@latest/button-group';
import 'https://esm.sh/@m3e/web@latest/chips';
import 'https://esm.sh/@m3e/web@latest/progress-indicator';
import 'https://esm.sh/@m3e/web@latest/switch';
import 'https://esm.sh/@m3e/web@latest/checkbox';
import 'https://esm.sh/@m3e/web@latest/form-field';
import 'https://esm.sh/@m3e/web@latest/divider';
import 'https://esm.sh/@m3e/web@latest/icon';
import 'https://esm.sh/@m3e/web@latest/select';
import 'https://esm.sh/@m3e/web@latest/option';
import 'https://esm.sh/@m3e/web@latest/tabs';
import 'https://esm.sh/@m3e/web@latest/datepicker';
import 'https://esm.sh/@m3e/web@latest/date-input';
import 'https://esm.sh/@m3e/web@latest/timepicker';
import 'https://esm.sh/@m3e/web@latest/dialog';
import 'https://esm.sh/@m3e/web@latest/list';
import 'https://esm.sh/@m3e/web@latest/callout';
import 'https://esm.sh/@m3e/web@latest/gestures/swipe';
import 'https://esm.sh/@m3e/web@latest/gestures/long-press';

const THEME_COLORS = {
  dark: '#121318',
  light: '#f9f9ff',
};

const VIEW_TITLES = {
  schedule: 'S3 CSE Timetable',
  tasks: 'Tasks & Deadlines',
  subjects: 'Subjects & Advisors',
};

const VALID_VIEWS = Object.keys(VIEW_TITLES);

function readSavedTheme() {
  try {
    if (window.ClientStore && typeof window.ClientStore.getTheme === 'function') {
      return window.ClientStore.getTheme('dark');
    }
    return window.localStorage.getItem('timetableTheme') || 'dark';
  } catch (_) {
    return 'dark';
  }
}

function saveTheme(theme) {
  try {
    if (window.ClientStore && typeof window.ClientStore.setTheme === 'function') {
      window.ClientStore.setTheme(theme);
    } else {
      window.localStorage.setItem('timetableTheme', theme);
    }
  } catch (_) {}
}

function normalizeTheme(theme) {
  return theme === 'light' ? 'light' : 'dark';
}

export function syncTheme(theme) {
  const hasExplicit = typeof theme === 'string' && theme.length > 0;
  const resolved = normalizeTheme(hasExplicit ? theme : readSavedTheme());

  if (hasExplicit) {
    saveTheme(resolved);
  }

  document.documentElement.setAttribute('data-theme', resolved);
  document.documentElement.style.colorScheme = resolved;

  const m3Theme = document.getElementById('m3Theme');
  if (m3Theme) {
    m3Theme.setAttribute('scheme', resolved);
    if ('scheme' in m3Theme) {
      m3Theme.scheme = resolved;
    }
  }

  let metaTheme = document.querySelector('meta[name="theme-color"]');
  if (!metaTheme) {
    metaTheme = document.createElement('meta');
    metaTheme.name = 'theme-color';
    document.head.appendChild(metaTheme);
  }
  metaTheme.setAttribute('content', THEME_COLORS[resolved]);

  return resolved;
}

export function setView(viewName) {
  const target = VALID_VIEWS.includes(viewName) ? viewName : 'schedule';

  for (const name of VALID_VIEWS) {
    const viewEl = document.getElementById(`view-${name}`);
    if (viewEl) {
      viewEl.classList.toggle('m3-view--active', name === target);
    }
  }

  const navItems = document.querySelectorAll('m3e-nav-bar [data-nav-view], m3e-nav-rail [data-nav-view]');
  navItems.forEach((item) => {
    const isMatch = item.getAttribute('data-nav-view') === target;
    if (isMatch) {
      item.setAttribute('selected', '');
    } else {
      item.removeAttribute('selected');
    }
    if ('selected' in item) {
      item.selected = isMatch;
    }
  });

  const appBarTitle = document.getElementById('appBarTitle');
  if (appBarTitle && VIEW_TITLES[target]) {
    appBarTitle.textContent = VIEW_TITLES[target];
  }

  document.dispatchEvent(new CustomEvent('m3shell:viewchange', { detail: { view: target } }));
  return target;
}

function bindNavigation() {
  document.addEventListener('click', (event) => {
    const navItem = event.target.closest('[data-nav-view]');
    if (!navItem) return;
    const view = navItem.getAttribute('data-nav-view');
    if (view) {
      setView(view);
    }
  });

  const handleNavChange = (event) => {
    const navContainer = event.currentTarget;
    const selected = navContainer.querySelector('[data-nav-view][selected], [data-nav-view]:state(checked)');
    if (selected) {
      const view = selected.getAttribute('data-nav-view');
      if (view) {
        setView(view);
      }
    }
  };

  document.querySelectorAll('m3e-nav-bar, m3e-nav-rail').forEach((nav) => {
    nav.addEventListener('change', handleNavChange);
  });
}

function bindAdminLongPress() {
  const gesture = document.getElementById('adminLongPress');
  if (!gesture) return;
  gesture.addEventListener('gesture', (event) => {
    const detail = event.detail || {};
    if (detail.phase === 'end') {
      window.location.href = 'admin.html';
    }
  });
}

function initShell() {
  syncTheme();
  bindNavigation();
  bindAdminLongPress();
}

window.M3Shell = {
  syncTheme,
  setView,
};

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', initShell, { once: true });
} else {
  initShell();
}
