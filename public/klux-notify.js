// klux-notify.js — OS-LEVEL NOTIFICATIONS.
//
// One single notification surface shared by Tuning, FoxEmail, Klux Messenger,
// FindSomeone, Pessenger. Apps call:
//
//   KluxNotify.bump('tuning', { text, title, onClick })   // +1 counter, maybe toast
//   KluxNotify.reset('tuning')                            // mark all read
//   KluxNotify.getCount('tuning')                         // -> number
//   KluxNotify.toggleSound('tuning')                      // flip silent/audible
//   KluxNotify.isSoundOn('tuning')                        // -> bool
//
// Per-app sound defaults (set at first use, then user-tunable):
//   tuning  → OFF (silent counter still runs)
//   foxemail → ON
//   findsomeone / pessenger / messenger → ON
//
// Counts live in localStorage per (user, appId). Desktop badges read them.

(function () {
  if (window.KluxNotify) return;

  const DEFAULT_SOUND = {
    tuning:      false,    // user-requested: default silent, counter runs
    foxemail:    true,     // default ON, can be turned off
    messenger:   true,
    findsomeone: true,
    pessenger:   true,
  };

  function _doc() { return (window.parent && window.parent !== window) ? window.parent.document : document; }
  function _userKey() {
    try {
      const u = JSON.parse(localStorage.getItem('kluxUser') || 'null');
      return (u && u.username || 'guest').toLowerCase();
    } catch (e) { return 'guest'; }
  }
  function _countKey(appId) { return 'kosNotifyCount:' + _userKey() + ':' + appId; }
  function _soundKey(appId) { return 'kosNotifySound:' + _userKey() + ':' + appId; }

  function getCount(appId) {
    try { return parseInt(localStorage.getItem(_countKey(appId)) || '0', 10) || 0; }
    catch (e) { return 0; }
  }
  function setCount(appId, n) {
    n = Math.max(0, parseInt(n, 10) || 0);
    try { localStorage.setItem(_countKey(appId), String(n)); } catch (e) {}
    _paintBadge(appId, n);
  }

  function isSoundOn(appId) {
    const stored = localStorage.getItem(_soundKey(appId));
    if (stored === '1') return true;
    if (stored === '0') return false;
    return !!DEFAULT_SOUND[appId];
  }
  function setSound(appId, on) {
    try { localStorage.setItem(_soundKey(appId), on ? '1' : '0'); } catch (e) {}
  }
  function toggleSound(appId) {
    const next = !isSoundOn(appId);
    setSound(appId, next);
    return next;
  }

  // ---- desktop badge ----
  function _paintBadge(appId, count) {
    const doc = _doc();
    const icon = doc.querySelector('.kos-icon[data-app="' + appId + '"]');
    if (!icon) return;
    let badge = icon.querySelector('.klux-notify-badge');
    if (count > 0) {
      if (!badge) {
        badge = doc.createElement('div');
        badge.className = 'klux-notify-badge';
        icon.appendChild(badge);
      }
      badge.textContent = (count > 99) ? '99+' : String(count);
    } else if (badge) {
      badge.remove();
    }
  }
  function repaintAllBadges() {
    const doc = _doc();
    doc.querySelectorAll('.kos-icon[data-app]').forEach(icon => {
      const appId = icon.getAttribute('data-app');
      if (!appId) return;
      _paintBadge(appId, getCount(appId));
    });
  }

  // ---- right-edge toast stack ----
  function _ensureStack() {
    const doc = _doc();
    let stack = doc.getElementById('klux-toast-stack');
    if (stack) return stack;
    stack = doc.createElement('div');
    stack.id = 'klux-toast-stack';
    stack.className = 'klux-toast-stack';
    doc.body.appendChild(stack);
    return stack;
  }
  function toast(opts) {
    opts = opts || {};
    const stack = _ensureStack();
    const doc = _doc();
    const card = doc.createElement('div');
    card.className = 'klux-toast' + (opts.appId ? ' app-' + opts.appId : '');
    card.innerHTML =
      '<div class="klux-toast-head"><span class="klux-toast-title"></span>'
      + '<button class="klux-toast-close" title="Dismiss">&times;</button></div>'
      + '<div class="klux-toast-body"></div>';
    card.querySelector('.klux-toast-title').textContent = opts.title || 'KluxOS';
    card.querySelector('.klux-toast-body').textContent  = (opts.text || '').slice(0, 200);
    card.querySelector('.klux-toast-close').onclick = (e) => {
      e.stopPropagation();
      _dismiss(card);
    };
    if (typeof opts.onClick === 'function') {
      card.style.cursor = 'pointer';
      card.addEventListener('click', () => { try { opts.onClick(); } catch (e) {} _dismiss(card); });
    }
    stack.appendChild(card);
    // Slide in
    requestAnimationFrame(() => card.classList.add('show'));
    // Auto-dismiss
    const ttl = (typeof opts.ttl === 'number') ? opts.ttl : 5000;
    setTimeout(() => _dismiss(card), ttl);
  }
  function _dismiss(card) {
    if (!card || card._dismissed) return;
    card._dismissed = true;
    card.classList.remove('show');
    card.classList.add('out');
    setTimeout(() => { if (card.parentNode) card.parentNode.removeChild(card); }, 320);
  }

  // ---- bump: the main entry point apps call ----
  function bump(appId, opts) {
    opts = opts || {};
    const next = getCount(appId) + (typeof opts.by === 'number' ? opts.by : 1);
    setCount(appId, next);
    // Suppress visible toast if the app explicitly wants silent counting,
    // OR if the user has muted this app entirely.
    if (opts.silent === true) return next;
    if (isSoundOn(appId)) {
      toast({
        appId,
        title: opts.title || (_titleFor(appId)),
        text:  opts.text  || '',
        onClick: opts.onClick,
        ttl: opts.ttl,
      });
    }
    return next;
  }
  function reset(appId) { setCount(appId, 0); }
  function _titleFor(appId) {
    return ({
      tuning: 'Tuning', foxemail: 'FoxEmail', messenger: 'Klux Messenger',
      findsomeone: 'FindSomeone', pessenger: 'Pessenger',
    })[appId] || appId;
  }

  // Repaint badges whenever the desktop window posts that login changed
  // (so a fresh sign-in shows the new user's counters).
  window.addEventListener('storage', (e) => {
    if (!e.key) return;
    if (e.key.startsWith('kosNotifyCount:') || e.key === 'kluxUser') {
      repaintAllBadges();
    }
  });

  window.KluxNotify = {
    bump, reset, getCount, setCount,
    toast, isSoundOn, toggleSound, setSound,
    repaintAllBadges,
  };

  // Initial paint after DOM load.
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', repaintAllBadges);
  } else {
    setTimeout(repaintAllBadges, 0);
  }
})();
