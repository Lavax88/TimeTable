/**
 * SwipeNavigator
 * Encapsulates touch swipe gesture detection and live finger-following
 * day-track / view-switching transitions.
 */

(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.SwipeNavigator = factory();
  }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  function createTouchSwipeDetector(config) {
    const {
      targetEl,
      shouldIgnore,
      onSwipe,
      onMove,
      onEnd,
      minDistance = 48,
      flickDistance = 28,
      flickVelocity = 0.35,
      axisLockThreshold = 10,
    } = config;

    let startX = 0;
    let startY = 0;
    let startTime = 0;
    let tracking = false;
    let lockedAxis = null;
    let context = null;

    function reset() {
      tracking = false;
      lockedAxis = null;
      context = null;
    }

    function onTouchStart(e) {
      if (!e.touches || e.touches.length !== 1) {
        reset();
        return;
      }
      if (typeof shouldIgnore === 'function' && shouldIgnore(e)) {
        reset();
        return;
      }
      startX = e.touches[0].clientX;
      startY = e.touches[0].clientY;
      startTime = Date.now();
      tracking = true;
      lockedAxis = null;
      context = typeof config.getContext === 'function' ? config.getContext(e) : null;
    }

    function onTouchMove(e) {
      if (!tracking) return;
      if (!e.touches || e.touches.length !== 1) {
        if (lockedAxis === 'x' && typeof onEnd === 'function') {
          onEnd({ triggered: false, dir: null, dx: 0 }, context);
        }
        reset();
        return;
      }
      const dx = e.touches[0].clientX - startX;
      const dy = e.touches[0].clientY - startY;
      if (!lockedAxis) {
        const absX = Math.abs(dx);
        const absY = Math.abs(dy);
        if (Math.max(absX, absY) > axisLockThreshold) {
          if (absY >= absX) {
            reset();
            return;
          }
          lockedAxis = 'x';
        }
      }
      if (lockedAxis === 'x' && typeof onMove === 'function') {
        onMove(dx, context);
      }
    }

    function onTouchEnd(e) {
      if (!tracking) return;
      const wasLockedX = lockedAxis === 'x';
      const savedContext = context;
      reset();
      if (!wasLockedX || !e.changedTouches || e.changedTouches.length === 0) return;

      const dx = e.changedTouches[0].clientX - startX;
      const absX = Math.abs(dx);
      const dt = Math.max(1, Date.now() - startTime);
      const velocity = absX / dt;
      const triggered = absX >= minDistance || (velocity >= flickVelocity && absX >= flickDistance);
      const dir = dx < 0 ? 'left' : 'right';

      if (typeof onEnd === 'function') {
        onEnd({ triggered, dir, dx }, savedContext);
      }
      if (triggered && typeof onSwipe === 'function') {
        onSwipe(dir, savedContext);
      }
    }

    function onTouchCancel() {
      if (!tracking) return;
      const wasLockedX = lockedAxis === 'x';
      const savedContext = context;
      reset();
      if (wasLockedX && typeof onEnd === 'function') {
        onEnd({ triggered: false, dir: null, dx: 0 }, savedContext);
      }
    }

    function mount() {
      targetEl.addEventListener('touchstart', onTouchStart, { passive: true });
      targetEl.addEventListener('touchmove', onTouchMove, { passive: true });
      targetEl.addEventListener('touchend', onTouchEnd, { passive: true });
      targetEl.addEventListener('touchcancel', onTouchCancel, { passive: true });
    }

    function destroy() {
      targetEl.removeEventListener('touchstart', onTouchStart);
      targetEl.removeEventListener('touchmove', onTouchMove);
      targetEl.removeEventListener('touchend', onTouchEnd);
      targetEl.removeEventListener('touchcancel', onTouchCancel);
    }

    return { mount, destroy };
  }

  function attachUnifiedSwipe({
    mainContentEl,
    panelsEl,
    panelsTrack,
    days,
    views = ['schedule', 'tasks', 'subjects'],
    getCurrentDay,
    selectDay,
    isExamMode = () => false,
    getViewElement = (name) => document.getElementById(`view-${name}`),
    setView,
    pageGap = 16,
    swipeMs = 220,
    easing = 'cubic-bezier(0.25, 1, 0.5, 1)',
  }) {
    let dragState = null;
    let viewAnimTimer = null;
    let pendingViewTransition = null;
    let isApplyingSetView = false;

    function clearViewPreviewStyles(curEl, nextEl) {
      [curEl, nextEl].forEach((el) => {
        if (!el) return;
        el.style.transition = '';
        el.style.transform = '';
        el.style.position = '';
        el.style.top = '';
        el.style.left = '';
        el.style.width = '';
        el.style.display = '';
        el.style.pointerEvents = '';
        el.style.willChange = '';
      });
      mainContentEl.style.overflowX = '';
      mainContentEl.style.position = '';
    }

    function clearAllViewPreviewStyles() {
      views.forEach((name) => clearViewPreviewStyles(getViewElement(name), null));
    }

    function finalizePendingViewTransition({ applySetView = true } = {}) {
      if (viewAnimTimer) {
        clearTimeout(viewAnimTimer);
        viewAnimTimer = null;
      }
      const pending = pendingViewTransition;
      pendingViewTransition = null;
      if (!pending) return;

      clearViewPreviewStyles(pending.curViewEl, pending.nextViewEl);
      clearAllViewPreviewStyles();

      if (applySetView && pending.commit && typeof setView === 'function') {
        isApplyingSetView = true;
        try {
          setView(views[pending.targetViewIdx]);
        } finally {
          isApplyingSetView = false;
        }
      }
    }

    function getActiveViewName() {
      return views.find((name) => {
        const el = getViewElement(name);
        return el && el.classList.contains('m3-view--active');
      }) || views[0];
    }

    function resetDayDrag() {
      panelsTrack.classList.remove('swiping');
      panelsTrack.style.transition = '';
      panelsEl.style.transition = '';
      selectDay(getCurrentDay(), false);
    }

    const detector = createTouchSwipeDetector({
      targetEl: mainContentEl,
      shouldIgnore: (e) => Boolean(e.target && e.target.closest && e.target.closest('#devPanel, m3e-dialog, input, select, .tabs')),
      getContext: (e) => ({ inPanels: Boolean(e.target && e.target.closest && e.target.closest('#panels')) }),
      onMove: (dx, ctx) => {
        if (!dragState && pendingViewTransition) {
          finalizePendingViewTransition({ applySetView: true });
        }
        const activeView = getActiveViewName();
        const canSwipeDays = activeView === views[0]
          && ctx && ctx.inPanels
          && !isExamMode()
          && panelsEl.style.display !== 'none';
        const curDayIdx = days.indexOf(getCurrentDay());
        const isSatLeftHandoff = canSwipeDays && curDayIdx === days.length - 1 && dx < 0;
        const mode = (canSwipeDays && !isSatLeftHandoff) ? 'day' : 'view';

        if (dragState && dragState.mode !== mode) {
          if (dragState.mode === 'day') resetDayDrag();
          else clearViewPreviewStyles(dragState.curViewEl, dragState.nextViewEl);
          dragState = null;
        }

        if (mode === 'day') {
          const panelWidth = panelsEl.offsetWidth || (typeof window !== 'undefined' ? window.innerWidth : 375);
          const panelStep = panelWidth + pageGap;
          const isAtStart = curDayIdx === 0 && dx > 0;
          const appliedDx = isAtStart ? dx * 0.28 : dx;
          const targetIdx = dx < 0 ? Math.min(days.length - 1, curDayIdx + 1) : Math.max(0, curDayIdx - 1);
          const panels = panelsTrack.children;
          const curH = panels[curDayIdx] ? panels[curDayIdx].offsetHeight : 0;
          const tgtH = panels[targetIdx] ? panels[targetIdx].offsetHeight : 0;
          const progress = Math.min(1, Math.abs(appliedDx) / Math.max(1, panelWidth));

          panelsTrack.classList.add('swiping');
          panelsTrack.style.transition = 'none';
          panelsEl.style.transition = 'none';
          panelsTrack.style.transform = `translateX(${-curDayIdx * panelStep + appliedDx}px)`;
          if (curH > 0 && tgtH > 0) {
            panelsEl.style.height = `${Math.round(curH + (tgtH - curH) * progress)}px`;
          }
          dragState = { mode: 'day', curDayIdx };
        } else {
          const viewIdx = views.indexOf(activeView);
          const targetViewIdx = dx < 0 ? viewIdx + 1 : viewIdx - 1;
          const hasTarget = targetViewIdx >= 0 && targetViewIdx < views.length;
          const curViewEl = getViewElement(activeView);
          const nextViewEl = hasTarget ? getViewElement(views[targetViewIdx]) : null;
          if (!curViewEl) return;

          if (dragState && dragState.nextViewEl && dragState.nextViewEl !== nextViewEl) {
            clearViewPreviewStyles(null, dragState.nextViewEl);
          }

          const viewWidth = curViewEl.offsetWidth || mainContentEl.offsetWidth || (typeof window !== 'undefined' ? window.innerWidth : 375);
          const viewStep = viewWidth + pageGap;
          const appliedDx = hasTarget ? dx : dx * 0.28;

          mainContentEl.style.overflowX = 'hidden';
          mainContentEl.style.position = 'relative';
          curViewEl.style.transition = 'none';
          curViewEl.style.willChange = 'transform';
          curViewEl.style.transform = `translateX(${appliedDx}px)`;

          if (nextViewEl) {
            nextViewEl.style.position = 'absolute';
            nextViewEl.style.top = `${curViewEl.offsetTop}px`;
            nextViewEl.style.left = `${curViewEl.offsetLeft}px`;
            nextViewEl.style.width = `${viewWidth}px`;
            nextViewEl.style.display = 'block';
            nextViewEl.style.pointerEvents = 'none';
            nextViewEl.style.transition = 'none';
            nextViewEl.style.willChange = 'transform';
            nextViewEl.style.transform = `translateX(${appliedDx + (dx < 0 ? viewStep : -viewStep)}px)`;
          }

          dragState = {
            mode: 'view',
            curViewEl,
            nextViewEl,
            targetViewIdx: hasTarget ? targetViewIdx : -1,
            viewStep,
            dir: dx < 0 ? 'left' : 'right',
          };
        }
      },
      onEnd: ({ triggered, dir }) => {
        const state = dragState;
        dragState = null;
        if (!state) return;

        if (state.mode === 'day') {
          if (triggered) {
            const nextIdx = dir === 'left' ? state.curDayIdx + 1 : state.curDayIdx - 1;
            if (nextIdx >= 0 && nextIdx < days.length) {
              selectDay(days[nextIdx], true);
              return;
            }
          }
          selectDay(getCurrentDay(), true);
          return;
        }

        if (state.mode === 'view') {
          const { curViewEl, nextViewEl, targetViewIdx, viewStep } = state;
          const commit = Boolean(triggered && targetViewIdx !== -1 && nextViewEl);
          const curTargetX = commit ? (dir === 'left' ? -viewStep : viewStep) : 0;
          const nextTargetX = commit ? 0 : (state.dir === 'left' ? viewStep : -viewStep);

          curViewEl.style.transition = `transform ${swipeMs}ms ${easing}`;
          curViewEl.style.transform = `translateX(${curTargetX}px)`;
          if (nextViewEl) {
            nextViewEl.style.transition = `transform ${swipeMs}ms ${easing}`;
            nextViewEl.style.transform = `translateX(${nextTargetX}px)`;
          }

          finalizePendingViewTransition({ applySetView: false });
          pendingViewTransition = { curViewEl, nextViewEl, commit, targetViewIdx };
          viewAnimTimer = setTimeout(() => {
            finalizePendingViewTransition({ applySetView: true });
          }, swipeMs + 15);
        }
      },
    });

    function onExternalViewChange() {
      if (isApplyingSetView) return;
      finalizePendingViewTransition({ applySetView: false });
      if (dragState && dragState.mode === 'view') {
        clearViewPreviewStyles(dragState.curViewEl, dragState.nextViewEl);
        clearAllViewPreviewStyles();
        dragState = null;
      }
    }

    if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
      document.addEventListener('m3shell:viewchange', onExternalViewChange);
    }

    detector.mount();
    return {
      destroy: () => {
        finalizePendingViewTransition({ applySetView: false });
        if (typeof document !== 'undefined' && typeof document.removeEventListener === 'function') {
          document.removeEventListener('m3shell:viewchange', onExternalViewChange);
        }
        detector.destroy();
      },
    };
  }

  return {
    createTouchSwipeDetector,
    attachUnifiedSwipe,
  };
});
