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
    },
    children: [],
    offsetWidth: 375,
    offsetHeight: 600,
    addEventListener(event, fn) {
      listeners[event] = listeners[event] || [];
      listeners[event].push(fn);
    },
    removeEventListener(event, fn) {
      if (!listeners[event]) return;
      listeners[event] = listeners[event].filter(l => l !== fn);
    },
    querySelectorAll() {
      return [];
    },
    _listeners: listeners,
  };
}

test('SwipeNavigator - Lifecycle and listener binding', () => {
  const containerEl = createMockElement();
  const trackEl = createMockElement();
  let selected = -1;

  const navigator = SwipeNavigator.createSwipeNavigator({
    containerEl,
    trackEl,
    indicatorEl: null,
    tabsEl: null,
    getItemsCount: () => 5,
    getCurrentIndex: () => 0,
    onSelect: (idx) => { selected = idx; },
  });

  // Mount listeners
  navigator.mount();
  assert.ok(containerEl._listeners['touchstart'].length > 0);
  assert.ok(containerEl._listeners['touchmove'].length > 0);
  assert.ok(containerEl._listeners['touchend'].length > 0);
  assert.ok(containerEl._listeners['wheel'].length > 0);

  // Wheel event navigation
  const wheelHandler = containerEl._listeners['wheel'][0];
  wheelHandler({ deltaX: 50, deltaY: 0 }); // swipe next
  assert.equal(selected, 1);

  // Destroy unbinds all listeners
  navigator.destroy();
  assert.equal(containerEl._listeners['touchstart'].length, 0);
  assert.equal(containerEl._listeners['touchmove'].length, 0);
  assert.equal(containerEl._listeners['touchend'].length, 0);
  assert.equal(containerEl._listeners['wheel'].length, 0);
});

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

  // Horizontal swipe left inside panels
  start({ touches: [{ clientX: 300, clientY: 400 }], inPanels: true });
  move({ touches: [{ clientX: 250, clientY: 402 }] });
  move({ touches: [{ clientX: 220, clientY: 403 }] });
  end({ changedTouches: [{ clientX: 200, clientY: 404 }] });
  assert.deepEqual(swipes, [{ dir: 'left', ctx: { inPanels: true } }]);
  assert.deepEqual(moves.map(m => m.dx), [-50, -80]);
  assert.equal(ends[0].res.triggered, true);

  // Vertical scroll should be ignored
  start({ touches: [{ clientX: 200, clientY: 400 }], inPanels: false });
  move({ touches: [{ clientX: 202, clientY: 340 }] });
  end({ changedTouches: [{ clientX: 120, clientY: 280 }] });
  assert.equal(swipes.length, 1);

  // touchcancel resets cleanly and notifies onEnd({ triggered: false })
  start({ touches: [{ clientX: 300, clientY: 400 }], inPanels: false });
  move({ touches: [{ clientX: 250, clientY: 400 }] });
  cancel();
  end({ changedTouches: [{ clientX: 180, clientY: 400 }] });
  assert.equal(swipes.length, 1);
  assert.equal(ends[ends.length - 1].res.triggered, false);

  detector.destroy();
});
