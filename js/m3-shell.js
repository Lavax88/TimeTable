import 'https://esm.sh/@m3e/web@latest/theme';
import 'https://esm.sh/@m3e/web@latest/app-bar';
import 'https://esm.sh/@m3e/web@latest/nav-bar';
import 'https://esm.sh/@m3e/web@latest/nav-rail';
import 'https://esm.sh/@m3e/web@latest/badge';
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
import 'https://esm.sh/@m3e/web@latest/gestures/long-press';

const THEME_COLORS = {
  dark: '#121318',
  light: '#f9f9ff',
};

const DEFAULT_SEED_COLOR = '#4F46E5';
const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;

const VIEW_TITLES = {
  schedule: 'S4 CSE Timetable',
  attendance: 'Attendance',
  tasks: 'Tasks & Deadlines',
  subjects: 'Subjects & Advisors',
};

function getAvailableViews() {
  const views = [];
  document.querySelectorAll('.m3-view[id^="view-"]').forEach((el) => {
    const name = el.id.slice('view-'.length);
    if (name && !views.includes(name)) views.push(name);
  });
  return views.length > 0 ? views : Object.keys(VIEW_TITLES);
}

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

export function isDevEnvironment() {
  return (
    window.location.hostname === 'time-table-git-dev-cseb.vercel.app' ||
    window.location.hostname === 'localhost' ||
    window.location.hostname === '127.0.0.1' ||
    window.location.search.includes('dev=1') ||
    window.location.protocol === 'file:'
  );
}

export function syncTheme(theme) {
  const hasExplicit = typeof theme === 'string' && theme.length > 0;
  const resolved = normalizeTheme(hasExplicit ? theme : readSavedTheme());

  if (hasExplicit) {
    saveTheme(resolved);
  }

  const isDark = resolved === 'dark';
  document.documentElement.setAttribute('data-theme', resolved);
  document.documentElement.style.colorScheme = resolved;

  const themeToggle = document.getElementById('themeToggle');
  if (themeToggle) {
    themeToggle.setAttribute('aria-label', isDark ? 'Switch to light mode' : 'Switch to dark mode');
  }
  const themeIcon = document.getElementById('themeToggleIcon');
  if (themeIcon) {
    themeIcon.textContent = isDark ? 'light_mode' : 'dark_mode';
  }

  const m3Theme = document.getElementById('m3Theme');
  if (m3Theme) {
    m3Theme.setAttribute('scheme', resolved);
    if ('scheme' in m3Theme) {
      m3Theme.scheme = resolved;
    }
  }

  const color = THEME_COLORS[resolved];
  ['themeColorMeta', 'themeColorLight', 'themeColorDark'].forEach((id) => {
    const el = document.getElementById(id);
    if (el) el.setAttribute('content', color);
  });
  document.querySelectorAll('meta[name="theme-color"]').forEach((m) => {
    m.setAttribute('content', color);
  });

  const appleMeta = document.getElementById('appleStatusBarMeta')
    || document.querySelector('meta[name="apple-mobile-web-app-status-bar-style"]');
  if (appleMeta) {
    appleMeta.setAttribute('content', isDark ? 'black-translucent' : 'default');
  }

  syncSeedColor();
  return resolved;
}

function detectBrowserAccentColor() {
  try {
    if (typeof CSS === 'undefined' || !CSS.supports || !CSS.supports('color', 'AccentColor')) {
      return null;
    }
    const host = document.body || document.documentElement;
    if (!host) return null;
    const probe = document.createElement('span');
    probe.style.color = 'AccentColor';
    probe.style.display = 'none';
    host.appendChild(probe);
    const computed = window.getComputedStyle(probe).color;
    probe.remove();

    const match = /^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/i.exec(computed || '');
    if (!match) return null;
    const r = Number(match[1]);
    const g = Number(match[2]);
    const b = Number(match[3]);
    if (Math.max(r, g, b) - Math.min(r, g, b) < 12) return null;

    const toHex = (n) => n.toString(16).padStart(2, '0').toUpperCase();
    return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
  } catch (_) {
    return null;
  }
}

function readExplicitSeedColor() {
  try {
    if (window.ClientStore && typeof window.ClientStore.getSeedColor === 'function') {
      return window.ClientStore.getSeedColor(null);
    }
    const saved = window.localStorage.getItem('timetableSeedColor');
    return saved && HEX_COLOR_RE.test(saved) ? saved.toUpperCase() : null;
  } catch (_) {
    return null;
  }
}

function readSavedSeedColor() {
  const explicit = readExplicitSeedColor();
  if (explicit) return explicit;
  return detectBrowserAccentColor() || DEFAULT_SEED_COLOR;
}

function saveSeedColor(hex) {
  try {
    if (window.ClientStore && typeof window.ClientStore.setSeedColor === 'function') {
      window.ClientStore.setSeedColor(hex);
    } else if (typeof hex === 'string' && HEX_COLOR_RE.test(hex.trim())) {
      window.localStorage.setItem('timetableSeedColor', hex.trim().toUpperCase());
    } else {
      window.localStorage.removeItem('timetableSeedColor');
    }
  } catch (_) {}
}

const SEED_TOKEN_KEYS = [
  '--md-sys-color-surface',
  '--md-sys-color-surface-dim',
  '--md-sys-color-surface-bright',
  '--md-sys-color-surface-container-lowest',
  '--md-sys-color-surface-container-low',
  '--md-sys-color-surface-container',
  '--md-sys-color-surface-container-high',
  '--md-sys-color-surface-container-highest',
  '--md-sys-color-background',
  '--md-sys-color-primary',
  '--md-sys-color-on-primary',
  '--md-sys-color-primary-container',
  '--md-sys-color-on-primary-container',
  '--md-sys-color-inverse-primary',
  '--md-sys-color-secondary',
  '--md-sys-color-on-secondary',
  '--md-sys-color-secondary-container',
  '--md-sys-color-on-secondary-container',
];

function hexToHsl(hex) {
  const r = parseInt(hex.slice(1, 3), 16) / 255;
  const g = parseInt(hex.slice(3, 5), 16) / 255;
  const b = parseInt(hex.slice(5, 7), 16) / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  if (max === min) return { h: 0, s: 0, l: Math.round(l * 100) };
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h = 0;
  if (max === r) h = ((g - b) / d + (g < b ? 6 : 0)) / 6;
  else if (max === g) h = ((b - r) / d + 2) / 6;
  else h = ((r - g) / d + 4) / 6;
  return { h: Math.round(h * 360), s: Math.round(s * 100), l: Math.round(l * 100) };
}

function applySeedPalette(hex, scheme) {
  const targets = [document.documentElement, document.getElementById('m3Theme')].filter(Boolean);
  if (!hex || hex.toUpperCase() === DEFAULT_SEED_COLOR) {
    targets.forEach((el) => {
      SEED_TOKEN_KEYS.forEach((key) => el.style.removeProperty(key));
    });
    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme) {
      metaTheme.setAttribute('content', THEME_COLORS[scheme === 'light' ? 'light' : 'dark']);
    }
    return;
  }

  const { h, s } = hexToHsl(hex);
  const sat = Math.max(50, Math.min(85, s));
  const isDark = scheme !== 'light';
  const tokens = isDark
    ? {
        '--md-sys-color-surface': `hsl(${h} 14% 7%)`,
        '--md-sys-color-background': `hsl(${h} 14% 7%)`,
        '--md-sys-color-surface-dim': `hsl(${h} 14% 7%)`,
        '--md-sys-color-surface-bright': `hsl(${h} 14% 23%)`,
        '--md-sys-color-surface-container-lowest': `hsl(${h} 14% 5%)`,
        '--md-sys-color-surface-container-low': `hsl(${h} 14% 11%)`,
        '--md-sys-color-surface-container': `hsl(${h} 14% 14%)`,
        '--md-sys-color-surface-container-high': `hsl(${h} 14% 17%)`,
        '--md-sys-color-surface-container-highest': `hsl(${h} 14% 21%)`,
        '--md-sys-color-primary': `hsl(${h} ${sat}% 78%)`,
        '--md-sys-color-on-primary': `hsl(${h} ${sat}% 18%)`,
        '--md-sys-color-primary-container': `hsl(${h} ${Math.max(40, sat - 10)}% 28%)`,
        '--md-sys-color-on-primary-container': `hsl(${h} ${Math.min(90, sat + 5)}% 90%)`,
        '--md-sys-color-inverse-primary': `hsl(${h} ${sat}% 40%)`,
        '--md-sys-color-secondary': `hsl(${h} 25% 78%)`,
        '--md-sys-color-on-secondary': `hsl(${h} 25% 22%)`,
        '--md-sys-color-secondary-container': `hsl(${h} 25% 30%)`,
        '--md-sys-color-on-secondary-container': `hsl(${h} 30% 90%)`,
      }
    : {
        '--md-sys-color-surface': `hsl(${h} 25% 98%)`,
        '--md-sys-color-background': `hsl(${h} 25% 98%)`,
        '--md-sys-color-surface-dim': `hsl(${h} 18% 87%)`,
        '--md-sys-color-surface-bright': `hsl(${h} 25% 98%)`,
        '--md-sys-color-surface-container-lowest': '#ffffff',
        '--md-sys-color-surface-container-low': `hsl(${h} 22% 96%)`,
        '--md-sys-color-surface-container': `hsl(${h} 22% 94%)`,
        '--md-sys-color-surface-container-high': `hsl(${h} 22% 91%)`,
        '--md-sys-color-surface-container-highest': `hsl(${h} 22% 88%)`,
        '--md-sys-color-primary': `hsl(${h} ${sat}% 38%)`,
        '--md-sys-color-on-primary': '#ffffff',
        '--md-sys-color-primary-container': `hsl(${h} ${Math.min(90, sat + 5)}% 90%)`,
        '--md-sys-color-on-primary-container': `hsl(${h} ${sat}% 15%)`,
        '--md-sys-color-inverse-primary': `hsl(${h} ${sat}% 78%)`,
        '--md-sys-color-secondary': `hsl(${h} 22% 40%)`,
        '--md-sys-color-on-secondary': '#ffffff',
        '--md-sys-color-secondary-container': `hsl(${h} 30% 90%)`,
        '--md-sys-color-on-secondary-container': `hsl(${h} 25% 16%)`,
      };

  targets.forEach((el) => {
    Object.entries(tokens).forEach(([k, v]) => el.style.setProperty(k, v));
  });

  const metaTheme = document.querySelector('meta[name="theme-color"]');
  if (metaTheme) {
    metaTheme.setAttribute('content', tokens['--md-sys-color-surface']);
  }
}

export function syncSeedColor(hex) {
  if (hex === null || hex === '') {
    saveSeedColor(null);
  } else if (typeof hex === 'string' && HEX_COLOR_RE.test(hex.trim())) {
    saveSeedColor(hex.trim().toUpperCase());
  }

  const resolved = readSavedSeedColor();
  const m3Theme = document.getElementById('m3Theme');
  if (m3Theme) {
    m3Theme.setAttribute('color', resolved);
    if ('color' in m3Theme) {
      m3Theme.color = resolved;
    }
  }
  const activeScheme = document.documentElement.getAttribute('data-theme') || readSavedTheme();
  applySeedPalette(resolved, activeScheme);

  const customInput = document.getElementById('customSeedColorInput');
  if (customInput) customInput.value = resolved;
  const hexLabel = document.getElementById('customSeedHexLabel');
  if (hexLabel) hexLabel.textContent = resolved;

  const hintEl = document.getElementById('colorAutoStatus');
  if (hintEl) {
    const explicit = readExplicitSeedColor();
    if (explicit) {
      hintEl.textContent = `Custom color active (${resolved}).`;
    } else {
      const browserAccent = detectBrowserAccentColor();
      hintEl.textContent = browserAccent
        ? `Auto: using browser accent (${browserAccent}).`
        : `Auto: using stock fallback (${DEFAULT_SEED_COLOR}).`;
    }
  }

  document.querySelectorAll('.color-swatch[data-seed-color]').forEach((btn) => {
    const isMatch = btn.dataset.seedColor.toUpperCase() === resolved;
    btn.classList.toggle('active', isMatch);
    btn.setAttribute('aria-checked', String(isMatch));
  });

  return resolved;
}

function bindSeedColorPicker() {
  const dialog = document.getElementById('themeColorDialog');
  if (!dialog) return;

  dialog.querySelectorAll('.color-swatch[data-seed-color]').forEach((btn) => {
    btn.addEventListener('click', () => {
      syncSeedColor(btn.dataset.seedColor);
    });
  });

  const customInput = document.getElementById('customSeedColorInput');
  if (customInput) {
    customInput.addEventListener('input', () => {
      syncSeedColor(customInput.value);
    });
  }

  const resetBtn = document.getElementById('resetSeedColorBtn');
  if (resetBtn) {
    resetBtn.addEventListener('click', () => {
      syncSeedColor(null);
    });
  }

  const closeBtn = document.getElementById('closeSeedColorBtn');
  if (closeBtn) {
    closeBtn.addEventListener('click', () => {
      dialog.open = false;
    });
  }
}

export function setView(viewName) {
  const availableViews = getAvailableViews();
  const target = availableViews.includes(viewName) ? viewName : (availableViews[0] || 'schedule');

  for (const name of availableViews) {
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
  if (appBarTitle) {
    const viewEl = document.getElementById(`view-${target}`);
    appBarTitle.textContent = VIEW_TITLES[target]
      || (viewEl && (viewEl.getAttribute('data-view-title') || viewEl.getAttribute('aria-label')))
      || target;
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
    let selected = null;
    try {
      selected = navContainer.querySelector('[data-nav-view]:state(checked)');
    } catch (_) {}
    if (!selected) {
      selected = (event.target && event.target.closest && event.target.closest('[data-nav-view]'))
        || navContainer.querySelector('[data-nav-view][selected]');
    }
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

function bindThemeToggle() {
  const themeToggle = document.getElementById('themeToggle');
  if (!themeToggle || themeToggle.dataset.bound) return;
  themeToggle.dataset.bound = 'true';
  themeToggle.addEventListener('click', () => {
    const current = document.documentElement.getAttribute('data-theme') === 'light' ? 'light' : 'dark';
    syncTheme(current === 'dark' ? 'light' : 'dark');
  });
}

function bindAdminEntry() {
  const gesture = document.getElementById('adminLongPress');
  if (gesture) {
    gesture.addEventListener('gesture', (event) => {
      const detail = event.detail || {};
      if (detail.phase === 'end') {
        window.location.href = 'admin.html';
      }
    });
  }

  const titleEl = document.getElementById('appBarTitle');
  if (titleEl && document.body.dataset.page !== 'admin') {
    let titleClicks = 0;
    let clickTimer = null;
    titleEl.addEventListener('click', () => {
      titleClicks++;
      clearTimeout(clickTimer);
      clickTimer = setTimeout(() => { titleClicks = 0; }, 1500);
      if (titleClicks >= 7) {
        titleClicks = 0;
        window.location.href = 'admin.html';
      }
    });
  }
}

export function initDevViewportSwitcher(panelId) {
  if (!isDevEnvironment()) return false;
  const panel = document.getElementById(panelId);
  if (!panel) return false;
  panel.style.display = '';

  const viewportBtns = panel.querySelectorAll('#devViewportGroup m3e-button[data-viewport]');
  const saved = (window.ClientStore && window.ClientStore.getDevViewport()) || 'auto';

  function applyViewport(mode) {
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

  applyViewport(saved);

  viewportBtns.forEach((btn) => {
    btn.addEventListener('click', () => {
      const mode = btn.dataset.viewport;
      if (window.ClientStore) {
        window.ClientStore.setDevViewport(mode === 'auto' ? '' : mode);
      }
      applyViewport(mode);
    });
  });

  return true;
}

function applyInitialDevViewport() {
  if (!isDevEnvironment() || !window.ClientStore) return;
  const saved = window.ClientStore.getDevViewport();
  if (saved === 'mobile') document.body.classList.add('dev-mobile-ui');
  else if (saved === 'desktop') document.body.classList.add('dev-desktop-ui');
}

function syncDevBrandIcons() {
  if (!isDevEnvironment()) return;
  document.querySelectorAll('link[rel="icon"], link[rel="apple-touch-icon"]').forEach((link) => {
    const href = link.getAttribute('href');
    if (href && href.startsWith('icons/')) {
      link.setAttribute('href', `icons-dev/${href.slice('icons/'.length)}`);
    }
  });
}

function disableNestedTabSwipes() {
  document.querySelectorAll('.m3-view m3e-tabs').forEach((tabsEl) => {
    tabsEl.setAttribute('disable-swipe', '');
    if ('disableSwipe' in tabsEl) {
      tabsEl.disableSwipe = true;
    }
  });
}

function initShell() {
  applyInitialDevViewport();
  syncDevBrandIcons();
  syncTheme();
  disableNestedTabSwipes();
  bindThemeToggle();
  bindNavigation();
  bindAdminEntry();
  bindSeedColorPicker();
}

window.M3Shell = {
  isDevEnvironment,
  syncTheme,
  syncSeedColor,
  DEFAULT_SEED_COLOR,
  setView,
  initDevViewportSwitcher,
};

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', initShell, { once: true });
} else {
  initShell();
}
