const test = require('node:test');
const assert = require('node:assert/strict');
const SwipeNavigator = require('../js/swipe-navigator');

function createMockElement() {
  const listeners = {};
  return {
    style: {},
    classList: {
      add: () => {},
      remove: () => {},
      toggle: () => {},
      contains: () => false,
    },
    children: [],
    offsetWidth: 375,
    offsetHeight: 600,
    offsetTop: 0,
    offsetLeft: 0,
    addEventListener(event, fn) {
      listeners[event] = listeners[event] || [];
      listeners[event].push(fn);
    },
    removeEventListener(event, fn) {
      if (!listeners[event]) return;
      listeners[event] = listeners[event].filter(l => l !== fn);
    },
    _listeners: listeners,
  };
}

test('SwipeNavigator - createTouchSwipeDetector handles horizontal swipes, vertical scroll, and touchcancel', () => {
  const targetEl = createMockElement();
  const swipes = [];
  const moves = [];
  const ends = [];
  const detector = SwipeNavigator.createTouchSwipeDetector({
    targetEl,
    getContext: (e) => ({ inPanels: Boolean(e.inPanels) }),
    onMove: (dx, ctx) => moves.push({ dx, ctx }),
    onEnd: (res, ctx) => ends.push({ res, ctx }),
    onSwipe: (dir, ctx) => swipes.push({ dir, ctx }),
  });

  detector.mount();
  const start = targetEl._listeners['touchstart'][0];
  const move = targetEl._listeners['touchmove'][0];
  const end = targetEl._listeners['touchend'][0];
  const cancel = targetEl._listeners['touchcancel'][0];

  start({ touches: [{ clientX: 300, clientY: 400 }], inPanels: true });
  move({ touches: [{ clientX: 250, clientY: 402 }] });
  move({ touches: [{ clientX: 220, clientY: 403 }] });
  end({ changedTouches: [{ clientX: 200, clientY: 404 }] });
  assert.deepEqual(swipes, [{ dir: 'left', ctx: { inPanels: true } }]);
  assert.deepEqual(moves.map(m => m.dx), [-50, -80]);
  assert.equal(ends[0].res.triggered, true);

  start({ touches: [{ clientX: 200, clientY: 400 }], inPanels: false });
  move({ touches: [{ clientX: 202, clientY: 340 }] });
  end({ changedTouches: [{ clientX: 120, clientY: 280 }] });
  assert.equal(swipes.length, 1);

  start({ touches: [{ clientX: 300, clientY: 400 }], inPanels: false });
  move({ touches: [{ clientX: 250, clientY: 400 }] });
  cancel();
  end({ changedTouches: [{ clientX: 180, clientY: 400 }] });
  assert.equal(swipes.length, 1);
  assert.equal(ends[ends.length - 1].res.triggered, false);

  detector.destroy();
  assert.equal(targetEl._listeners['touchstart'].length, 0);
});

test('SwipeNavigator - attachUnifiedSwipe switches tabs (not days) on horizontal panel swipe and unmounts cleanly', async () => {
  const mainContentEl = createMockElement();
  const panelsEl = createMockElement();
  const panelsTrack = createMockElement();
  panelsTrack.children = [{ offsetHeight: 400 }, { offsetHeight: 500 }];

  let activeView = 'schedule';
  const makeView = (name) => ({
    id: `view-${name}`,
    style: {},
    offsetWidth: 375,
    offsetTop: 0,
    offsetLeft: 0,
    classList: {
      contains: (c) => c === 'm3-view--active' && activeView === name,
    },
  });
  const viewsMap = {
    schedule: makeView('schedule'),
    attendance: makeView('attendance'),
    tasks: makeView('tasks'),
    subjects: makeView('subjects'),
  };
  mainContentEl.querySelectorAll = (sel) => (
    sel === '.m3-view[id^="view-"]' ? Object.values(viewsMap) : []
  );

  let currentDay = 'Monday';
  const selections = [];

  const controller = SwipeNavigator.attachUnifiedSwipe({
    mainContentEl,
    panelsEl,
    panelsTrack,
    days: ['Monday', 'Tuesday'],
    getCurrentDay: () => currentDay,
    selectDay: (day, animate) => {
      currentDay = day;
      selections.push({ day, animate });
    },
    getViewElement: (name) => viewsMap[name] || null,
    setView: (name) => { activeView = name; },
    swipeMs: 20,
  });

  const start = mainContentEl._listeners['touchstart'][0];
  const move = mainContentEl._listeners['touchmove'][0];
  const end = mainContentEl._listeners['touchend'][0];

  start({ touches: [{ clientX: 300, clientY: 200 }], target: { closest: (sel) => sel === '#panels' } });
  move({ touches: [{ clientX: 220, clientY: 201 }] });
  end({ changedTouches: [{ clientX: 180, clientY: 201 }] });

  await new Promise((r) => setTimeout(r, 50));

  assert.equal(currentDay, 'Monday');
  assert.deepEqual(selections, []);
  assert.equal(activeView, 'attendance');

  controller.destroy();
  assert.equal(mainContentEl._listeners['touchstart'].length, 0);
});

test('SwipeNavigator - rapid overlapping view swipes do not leave stale styles or override newer setView', async () => {
  const mainContentEl = createMockElement();
  const panelsEl = createMockElement();
  panelsEl.style.display = 'none';
  const panelsTrack = createMockElement();

  let activeView = 'schedule';
  const makeView = (name) => ({
    style: {},
    offsetWidth: 375,
    offsetTop: 0,
    offsetLeft: 0,
    classList: {
      contains: (c) => c === 'm3-view--active' && activeView === name,
    },
  });
  const viewsMap = {
    schedule: makeView('schedule'),
    attendance: makeView('attendance'),
    tasks: makeView('tasks'),
    subjects: makeView('subjects'),
  };

  const setViewCalls = [];
  const controller = SwipeNavigator.attachUnifiedSwipe({
    mainContentEl,
    panelsEl,
    panelsTrack,
    days: ['Monday', 'Tuesday'],
    getCurrentDay: () => 'Monday',
    selectDay: () => {},
    getViewElement: (name) => viewsMap[name] || null,
    setView: (name) => {
      activeView = name;
      setViewCalls.push(name);
    },
    swipeMs: 80,
  });

  const start = mainContentEl._listeners['touchstart'][0];
  const move = mainContentEl._listeners['touchmove'][0];
  const end = mainContentEl._listeners['touchend'][0];

  // Swipe 1: schedule -> attendance
  start({ touches: [{ clientX: 300, clientY: 100 }], target: {} });
  move({ touches: [{ clientX: 200, clientY: 100 }] });
  end({ changedTouches: [{ clientX: 80, clientY: 100 }] });

  // Immediately start Swipe 2 while Swipe 1 animation timer is still pending!
  start({ touches: [{ clientX: 300, clientY: 100 }], target: {} });
  move({ touches: [{ clientX: 200, clientY: 100 }] });
  end({ changedTouches: [{ clientX: 80, clientY: 100 }] });

  // Wait for timers to settle
  await new Promise((r) => setTimeout(r, 150));

  // Should have cleanly transitioned schedule -> attendance -> tasks with no stale display/transform
  assert.equal(activeView, 'tasks');
  assert.deepEqual(setViewCalls, ['attendance', 'tasks']);
  for (const name of ['schedule', 'attendance', 'tasks', 'subjects']) {
    assert.equal(viewsMap[name].style.display, '', `${name} should not retain inline display`);
    assert.equal(viewsMap[name].style.transform, '', `${name} should not retain inline transform`);
    assert.equal(viewsMap[name].style.position, '', `${name} should not retain inline position`);
  }

  controller.destroy();
});

test('SwipeNavigator - dynamically discovers newly added tabs from DOM in order', async () => {
  const mainContentEl = createMockElement();
  let activeView = 'attendance';
  const makeView = (name) => ({
    id: `view-${name}`,
    style: {},
    offsetWidth: 375,
    offsetTop: 0,
    offsetLeft: 0,
    classList: {
      contains: (c) => c === 'm3-view--active' && activeView === name,
    },
  });
  const viewsMap = {
    schedule: makeView('schedule'),
    attendance: makeView('attendance'),
    custom: makeView('custom'),
    tasks: makeView('tasks'),
    subjects: makeView('subjects'),
  };
  mainContentEl.querySelectorAll = (sel) => (
    sel === '.m3-view[id^="view-"]' ? Object.values(viewsMap) : []
  );

  const controller = SwipeNavigator.attachUnifiedSwipe({
    mainContentEl,
    getViewElement: (name) => viewsMap[name] || null,
    setView: (name) => { activeView = name; },
    swipeMs: 20,
  });

  const start = mainContentEl._listeners['touchstart'][0];
  const move = mainContentEl._listeners['touchmove'][0];
  const end = mainContentEl._listeners['touchend'][0];

  // Swipe left from attendance -> custom (the newly added tab)
  start({ touches: [{ clientX: 300, clientY: 100 }], target: {} });
  move({ touches: [{ clientX: 200, clientY: 100 }] });
  end({ changedTouches: [{ clientX: 80, clientY: 100 }] });

  await new Promise((r) => setTimeout(r, 50));
  assert.equal(activeView, 'custom');

  controller.destroy();
});
