(function () {
  'use strict';

  /* =====================================================================
   *  A2HS (Add to Home Screen) Install Banner
   * ===================================================================== */

  function isAlreadyInstalled() {
    return window.matchMedia('(display-mode: standalone)').matches || Boolean(window.navigator.standalone);
  }

  function isIOS() {
    return /iPad|iPhone|iPod/.test(navigator.userAgent) && !window.MSStream;
  }

  function supportsInstall() {
    return 'onbeforeinstallprompt' in window;
  }

  let deferredPrompt = null;

  function getBanner() {
    return document.getElementById('installBanner');
  }

  function openDialog(banner) {
    if (!banner) return;
    if (typeof banner.show === 'function') {
      banner.show();
    } else {
      banner.open = true;
      banner.setAttribute('open', '');
    }
  }

  function closeDialog(banner) {
    if (!banner) return;
    if (typeof banner.hide === 'function') {
      banner.hide();
    } else if (typeof banner.close === 'function') {
      banner.close();
    } else {
      banner.open = false;
      banner.removeAttribute('open');
    }
  }

  function setInstallMode(mode) {
    const banner = getBanner();
    if (!banner) return;

    const header = document.getElementById('installDialogHeader');
    const titles = {
      chrome: 'Install Timetable',
      ios: 'Install on iPhone',
      unsupported: 'Install not available',
    };
    if (header && titles[mode]) {
      header.textContent = titles[mode];
    }

    ['chrome', 'ios', 'unsupported'].forEach((key) => {
      const body = banner.querySelector('.install-' + key);
      const actions = banner.querySelector('.install-' + key + '-actions');
      const display = key === mode ? '' : 'none';
      if (body) body.style.display = display;
      if (actions) actions.style.display = display;
    });

    openDialog(banner);
  }

  function hideBanner() {
    closeDialog(getBanner());
  }

  function dismissBanner() {
    hideBanner();
    ClientStore.recordInstallDismiss();
  }

  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferredPrompt = e;
  });

  function hideHeaderBtn() {
    const btn = document.getElementById('installHeaderBtn');
    if (btn) btn.style.display = 'none';
  }

  function init() {
    const banner = getBanner();
    if (!banner) return;

    if (isAlreadyInstalled()) {
      hideHeaderBtn();
    }

    const headerBtn = document.getElementById('installHeaderBtn');
    if (headerBtn) {
      headerBtn.addEventListener('click', () => {
        if (isIOS()) setInstallMode('ios');
        else if (supportsInstall()) setInstallMode('chrome');
        else setInstallMode('unsupported');
      });
    }

    banner.addEventListener('cancel', () => {
      ClientStore.recordInstallDismiss();
    });

    ['dismissBtn', 'dismissIOSBtn', 'dismissUnsupportedBtn'].forEach((id) => {
      const el = document.getElementById(id);
      if (el) el.addEventListener('click', dismissBanner);
    });

    const installBtnEl = document.getElementById('installBtn');
    if (installBtnEl) {
      installBtnEl.addEventListener('click', async () => {
        if (!deferredPrompt) {
          installBtnEl.textContent = 'Preparing...';
          for (let i = 0; i < 30; i++) {
            if (deferredPrompt) break;
            await new Promise(r => setTimeout(r, 400));
          }
          installBtnEl.textContent = 'Install App';
          if (!deferredPrompt) return;
        }
        try {
          deferredPrompt.prompt();
          await deferredPrompt.userChoice;
        } catch (_) {}
        deferredPrompt = null;
        hideBanner();
      });
    }

    window.addEventListener('appinstalled', () => {
      hideBanner();
      hideHeaderBtn();
      ClientStore.markAppInstalled();
      deferredPrompt = null;
    });

    if (!ClientStore.shouldShowInstallBanner(isAlreadyInstalled())) return;

    if (isIOS()) {
      setInstallMode('ios');
    } else if (supportsInstall()) {
      setInstallMode('chrome');
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
