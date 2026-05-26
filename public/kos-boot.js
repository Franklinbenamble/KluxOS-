// Tiny boot snippet that EVERY KluxOS page loads first.
// Applies the FoxCalligraphy-selected OS font (--kos-font) and keeps it in
// sync across tabs/iframes via the storage event.
(function () {
  function apply() {
    var f = localStorage.getItem('kosFont');
    if (f) document.documentElement.style.setProperty('--kos-font', f);
  }
  apply();
  window.addEventListener('storage', function (e) {
    if (e.key === 'kosFont') apply();
  });
})();

// ============================================================
// KluxNet — LAN vs WAN mode router.
// ------------------------------------------------------------
// LAN: every request goes to the local python app.py (same origin).
//      All data persists in JSON files on this computer. Friends on
//      the same Wi-Fi join via UDP discovery (existing behavior).
// WAN: same client, but every /api/* request is rerouted to the
//      public hub (e.g. https://kluxos.yourdomain.com). The hub
//      stores everyone's accounts + data centrally so people from
//      anywhere on the internet share the same world.
//
// Mode is chosen at first boot via the modal in index.html and saved
// in localStorage.kluxNetMode. The user can switch it any time via
// Settings → Network (or by clicking the small badge in the taskbar).
// ============================================================
(function () {
  // The WAN hub URL ships with the build — see public/klux-config.js.
  // The dev edits that one line before running PyInstaller, and every .exe
  // they hand out connects to that same hub when the user picks WAN. No
  // pasting required. If the config still has the placeholder, users get
  // prompted to paste a URL themselves (useful before you've set up a hub).
  var PLACEHOLDER_HUB = 'https://kluxos.example.com';
  var DEFAULT_HUB = (window.KLUX_DEFAULT_HUB || PLACEHOLDER_HUB);
  var HUB_IS_CONFIGURED = (DEFAULT_HUB && DEFAULT_HUB !== PLACEHOLDER_HUB);

  function readMode() {
    try { return localStorage.getItem('kluxNetMode') || ''; }
    catch (e) { return ''; }
  }
  function readHub() {
    try { return localStorage.getItem('kluxNetHub') || DEFAULT_HUB; }
    catch (e) { return DEFAULT_HUB; }
  }
  function setMode(mode, hub) {
    try {
      localStorage.setItem('kluxNetMode', mode);
      if (hub) localStorage.setItem('kluxNetHub', hub);
    } catch (e) {}
    apply();
  }
  // First-boot policy: there is NO picker. LAN is always the default.
  // The dev flips to WAN later via JuhaneliusShell's `sethub` command, and
  // when a hub URL is baked into klux-config.js every fresh install auto-
  // joins that hub on its very first boot so all friends land on the same
  // KluxNet without touching anything.
  //
  // Heal step: an older build may have saved `wan` pointing at the example.com
  // placeholder, which now bricks the launcher with NXDOMAIN. Treat any saved
  // hub that's blank / the placeholder / not a real http(s) URL as "no choice
  // was made", and re-run the first-boot decision. Same heal runs when the
  // dev rebuilds with a new DEFAULT_HUB: existing installs follow the move.
  function isJunkHub(h) {
    if (!h) return true;
    if (h === PLACEHOLDER_HUB) return true;
    if (!/^https?:\/\/.+/i.test(h)) return true;
    return false;
  }
  function autoPickFirstBootMode() {
    var savedMode = readMode();
    var savedHub  = '';
    try { savedHub = localStorage.getItem('kluxNetHub') || ''; } catch (e) {}

    if (savedMode === 'wan' && isJunkHub(savedHub)) {
      try {
        localStorage.removeItem('kluxNetMode');
        localStorage.removeItem('kluxNetHub');
      } catch (e) {}
      savedMode = '';
      savedHub  = '';
    }

    if (savedMode === 'wan' && HUB_IS_CONFIGURED && savedHub !== DEFAULT_HUB) {
      try { localStorage.setItem('kluxNetHub', DEFAULT_HUB); } catch (e) {}
      return;
    }

    if (savedMode) return;

    if (HUB_IS_CONFIGURED) {
      try {
        localStorage.setItem('kluxNetMode', 'wan');
        localStorage.setItem('kluxNetHub', DEFAULT_HUB);
      } catch (e) {}
    } else {
      try { localStorage.setItem('kluxNetMode', 'lan'); } catch (e) {}
    }
  }
  autoPickFirstBootMode();
  function apply() {
    var mode = readMode() || 'lan';
    document.documentElement.setAttribute('data-klux-net', mode);
    if (document.body) document.body.setAttribute('data-klux-net', mode);
  }
  apply();
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', apply);
  }

  // ---- WAN redirect ----
  // If the user picked WAN but we're loading from somewhere else (localhost
  // via the launcher .exe, a friend's laptop, etc.), redirect to the hub.
  // From then on every request, image, iframe, localStorage is naturally
  // hub-origin. The fetch patch below stays as a safety net but is largely
  // a no-op once we're on the hub.
  // Loop-breaker: ?force=lan in the URL forces LAN mode (in case someone
  // accidentally pinned a bad hub URL and can't get back).
  (function maybeRedirectToHub() {
    try {
      var qs = new URLSearchParams(location.search || '');
      if (qs.get('force') === 'lan') {
        try { localStorage.setItem('kluxNetMode', 'lan'); } catch (e) {}
        return;
      }
      if (readMode() !== 'wan') return;
      var hub = readHub();
      if (!hub || !/^https?:\/\//i.test(hub)) return;
      var here = location.origin;
      var there = new URL(hub).origin;
      if (here !== there) {
        // Preserve the path + query so deep links survive the hop.
        location.replace(there + location.pathname + location.search + location.hash);
      }
    } catch (e) { /* if URL parsing fails, fall back to fetch-patching */ }
  })();

  // Patch fetch ONCE. When WAN, rewrite every /api/* + /uploads/* + /ws
  // request to the hub. Same-origin static files (HTML, CSS, JS, SVG
  // sprites) stay local — they're identical on both ends.
  var REROUTABLE = /^(\/api\/|\/uploads\/|\/server-uploads\/|\/ws$|\/poll$|\/info$|\/hierarchy$|\/roles$|\/theme$|\/join$|\/message$|\/status$|\/upload$)/;

  var origFetch = window.fetch.bind(window);
  window.fetch = function (input, init) {
    try {
      var mode = readMode();
      if (mode === 'wan') {
        var hub = readHub();
        if (typeof input === 'string') {
          if (REROUTABLE.test(input)) {
            input = hub.replace(/\/+$/, '') + input;
          }
        } else if (input && input.url && REROUTABLE.test(new URL(input.url).pathname)) {
          // Request object — wrap into a new one pointing at the hub.
          var u = new URL(input.url);
          input = new Request(hub.replace(/\/+$/, '') + u.pathname + u.search, input);
        }
      }
    } catch (e) {}
    return origFetch(input, init);
  };

  // ---- Reachability check ----
  // Pings the active endpoint every ~30s. Tracks last status. Paints the
  // taskbar badge + shows a banner if the hub goes unreachable. Cheap call —
  // /api/myinfo is open and lightweight.
  var REACH = { ok: null, lastOk: 0, lastTry: 0, error: null };
  function checkReachable() {
    REACH.lastTry = Date.now();
    return origFetch('/api/myinfo', { cache: 'no-store' })
      .then(function (r) {
        REACH.ok = r.ok;
        if (r.ok) {
          REACH.lastOk = Date.now();
          REACH.error = null;
          hideHubBanner();
        } else {
          REACH.error = 'HTTP ' + r.status;
          if (readMode() === 'wan') showHubBanner('Hub returned HTTP ' + r.status);
        }
        paintNetBadgeIfPresent();
      })
      .catch(function (e) {
        REACH.ok = false;
        REACH.error = e && e.message || 'network error';
        if (readMode() === 'wan') showHubBanner('Can\'t reach the hub: ' + REACH.error);
        paintNetBadgeIfPresent();
      });
  }
  function paintNetBadgeIfPresent() {
    var b = document.getElementById('kos-net-badge');
    if (!b) return;
    b.classList.toggle('reach-ok',   REACH.ok === true);
    b.classList.toggle('reach-bad',  REACH.ok === false);
    b.classList.toggle('reach-wait', REACH.ok === null);
  }
  function showHubBanner(msg) {
    var bar = document.getElementById('klux-hub-banner');
    if (!bar) {
      bar = document.createElement('div');
      bar.id = 'klux-hub-banner';
      bar.className = 'klux-hub-banner';
      bar.innerHTML =
        '<span class="klux-hub-banner-msg"></span>'
        + '<button class="klux-hub-banner-retry">Try again</button>'
        + '<button class="klux-hub-banner-lan">Switch to LAN</button>';
      var attach = function () { (document.body || document.documentElement).appendChild(bar); };
      if (document.body) attach(); else document.addEventListener('DOMContentLoaded', attach);
      bar.querySelector('.klux-hub-banner-retry').onclick = checkReachable;
      bar.querySelector('.klux-hub-banner-lan').onclick = function () {
        setMode('lan');
        location.href = location.origin + '/?force=lan';
      };
    }
    bar.querySelector('.klux-hub-banner-msg').textContent = '⚠ ' + msg;
    bar.style.display = 'flex';
  }
  function hideHubBanner() {
    var bar = document.getElementById('klux-hub-banner');
    if (bar) bar.style.display = 'none';
  }
  // Start pinging on load. Skip in standalone test pages without a head.
  setTimeout(checkReachable, 800);
  setInterval(checkReachable, 30000);

  window.KluxNet = {
    mode: function () { return readMode() || 'lan'; },
    hub:  readHub,
    set:  setMode,           // KluxNet.set('wan', 'https://klux.yourdomain.com')
    DEFAULT_HUB: DEFAULT_HUB,
    isConfigured: function () { return HUB_IS_CONFIGURED; },
    // Reachability info other apps can read for their own UI
    reach: function () {
      return {
        ok: REACH.ok, error: REACH.error,
        lastOk: REACH.lastOk, lastTry: REACH.lastTry,
      };
    },
    checkNow: checkReachable,
  };
})();

// ============================================================
// F11 / Esc forwarder.
// Apps run inside <iframe>s, and keypresses inside an iframe don't bubble up
// to the parent KluxOS desktop. This shim sends a postMessage('klux-key')
// to the top window so desktop.js can handle F11 (fullscreen) / Esc
// (windowed) regardless of which app currently has focus.
// ============================================================
(function () {
  if (window.top === window) return; // top frame already has its own handler
  document.addEventListener('keydown', function (ev) {
    if (ev.key !== 'F11' && ev.key !== 'Escape') return;
    // Don't steal Esc from text editors / inputs inside the iframe.
    if (ev.key === 'Escape') {
      var tag = (ev.target && ev.target.tagName || '').toLowerCase();
      if (tag === 'input' || tag === 'textarea' ||
          (ev.target && ev.target.isContentEditable)) return;
    }
    if (ev.key === 'F11') ev.preventDefault();
    try {
      window.top.postMessage({ kind: 'klux-key', key: ev.key }, '*');
    } catch (e) {}
  });
})();

// Set body[data-role] + body[data-icon-theme] BEFORE first paint so role-
// gated icons and icon-theme rules can be applied from CSS — prevents the
// "messy first boot" flash where icons render in their grid then jump.
(function () {
  function preflight() {
    try {
      var u = JSON.parse(localStorage.getItem('kluxUser') || 'null');
      var role = (u && u.role) || 'guest';
      document.documentElement.setAttribute('data-role', role);
      if (document.body) document.body.setAttribute('data-role', role);
    } catch (e) {}
    try {
      var theme = localStorage.getItem('kosIconTheme') || 'bubble';
      document.documentElement.setAttribute('data-icon-theme', theme);
      if (document.body) document.body.setAttribute('data-icon-theme', theme);
    } catch (e) {}
  }
  preflight();
  // Re-apply after DOMContentLoaded so we can also tag <body> (which may not
  // exist when this script is parsed inside <head>).
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', preflight);
  }
})();

// ============================================================
// OS-mod warning modal — banned / timed-out notification
// ------------------------------------------------------------
// Exposes window.kluxShowOsModWarning(payload) which lazy-creates
// a blocking modal showing who banned/timed-out the current user
// and the reason. Mods get a purple name tint, devs orange.
// Banned users: full-screen lock, no dismiss, "Sign out" button.
// Timed-out users: countdown until expiry, also locked.
// ============================================================
(function () {
  var ROLE_COLOR = { mod: '#7C3FBF', dev: '#E67A1F' };

  function escapeHtml(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g,
      function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; });
  }

  function fmtRemain(sec) {
    sec = Math.max(0, Math.floor(sec));
    var d = Math.floor(sec / 86400); sec %= 86400;
    var h = Math.floor(sec / 3600);  sec %= 3600;
    var m = Math.floor(sec / 60);    sec %= 60;
    var out = [];
    if (d) out.push(d + 'd');
    if (h || d) out.push(h + 'h');
    out.push(m + 'm');
    out.push(sec + 's');
    return out.join(' ');
  }

  function ensureModal() {
    var m = document.getElementById('klux-osmod-modal');
    if (m) return m;
    m = document.createElement('div');
    m.id = 'klux-osmod-modal';
    m.style.cssText = 'position:fixed;inset:0;z-index:99999;display:none;' +
      'align-items:center;justify-content:center;' +
      'background:radial-gradient(circle at 50% 40%, rgba(20,40,90,0.55), rgba(0,0,20,0.85));' +
      'backdrop-filter:blur(6px);-webkit-backdrop-filter:blur(6px);';
    m.innerHTML =
      '<div style="font-family:Tahoma,sans-serif;width:min(520px,92vw);' +
        'background:linear-gradient(180deg,rgba(255,255,255,0.95),rgba(225,238,252,0.92));' +
        'border:1px solid rgba(255,255,255,0.7);border-radius:12px;' +
        'box-shadow:0 20px 60px rgba(0,20,60,0.55),inset 0 1px 0 rgba(255,255,255,0.8);' +
        'overflow:hidden">' +
        '<div id="klux-osmod-bar" style="padding:10px 14px;color:#fff;font-weight:bold;' +
          'text-shadow:0 1px 1px rgba(0,0,0,0.4);' +
          'background:linear-gradient(180deg,#7a0d0d,#3d0606)"></div>' +
        '<div style="padding:18px 22px 14px;color:#1c1c1c;font-size:13px;line-height:1.55">' +
          '<div id="klux-osmod-headline" style="font-size:15px;font-weight:bold;margin-bottom:10px"></div>' +
          '<div id="klux-osmod-body"></div>' +
          '<div id="klux-osmod-countdown" style="margin-top:10px;font-family:monospace;font-size:12px;color:#3a4a64"></div>' +
        '</div>' +
        '<div style="padding:10px 16px 14px;display:flex;gap:8px;justify-content:flex-end;' +
          'background:linear-gradient(180deg,rgba(225,238,252,0.55),rgba(200,225,245,0.55))">' +
          '<button id="klux-osmod-ok" type="button" style="padding:5px 14px;font-weight:bold;cursor:pointer;' +
            'background:linear-gradient(to bottom,#FFFFFF,#DDEEFF);border:1px solid #4A6E92;border-radius:5px">' +
            'Sign out</button>' +
        '</div>' +
      '</div>';
    document.body.appendChild(m);
    return m;
  }

  function signOutAndReload() {
    try {
      var u = JSON.parse(localStorage.getItem('kluxUser') || 'null');
      var t = localStorage.getItem('kluxToken') || '';
      if (u && t && navigator.sendBeacon) {
        navigator.sendBeacon('/api/logout',
          new Blob([JSON.stringify({ username: u.username, token: t })],
                   { type: 'application/json' }));
      }
    } catch (e) {}
    localStorage.removeItem('kluxUser');
    localStorage.removeItem('kluxToken');
    // Land back on KluxOS desktop boot screen.
    try { window.location.href = '/'; } catch (e) {}
  }

  // ---- public entry point ----
  // payload = { os_ban: {...} } OR { os_timeout: {...} }
  // Each inner dict carries: by, by_role, reason, ts, [until], [display_name]
  window.kluxShowOsModWarning = function (payload) {
    if (!payload) return;
    var ban = payload.os_ban || null;
    var to  = payload.os_timeout || null;
    if (!ban && !to) return;
    var m = ensureModal();
    var bar  = document.getElementById('klux-osmod-bar');
    var head = document.getElementById('klux-osmod-headline');
    var body = document.getElementById('klux-osmod-body');
    var cd   = document.getElementById('klux-osmod-countdown');
    var ok   = document.getElementById('klux-osmod-ok');

    var info = ban || to;
    var role  = (info.by_role || 'mod').toLowerCase();
    var color = ROLE_COLOR[role] || '#7C3FBF';
    var who   = info.by || '?';
    var reason = info.reason || '';

    if (ban) {
      bar.style.background = 'linear-gradient(180deg,#7a0d0d,#3d0606)';
      bar.textContent = '⛔  You have been banned from KluxOS';
      head.innerHTML = 'You can no longer use KluxOS or any of its apps.';
      body.innerHTML =
        '<div>Banned by: <span style="font-weight:bold;color:' + color + ';' +
          'text-transform:uppercase;letter-spacing:0.5px">' + escapeHtml(role) + '</span> ' +
          '<span style="font-weight:bold;color:' + color + '">' + escapeHtml(who) + '</span></div>' +
        '<div style="margin-top:8px">Your profile is now hidden as ' +
          '<span style="font-family:monospace;color:#7a0d0d">' +
          escapeHtml(ban.display_name || '') + '</span>. Your avatar has been removed, ' +
          'and your bio shows the reason below until a moderator unbans you.</div>' +
        '<div style="margin-top:10px;padding:8px 10px;background:rgba(122,13,13,0.08);' +
          'border-left:3px solid #7a0d0d;border-radius:4px;color:#3d0606">' +
          '<b>Reason:</b> ' + escapeHtml(reason || '(no reason given)') + '</div>';
      cd.textContent = '';
      ok.style.display = '';
    } else {
      bar.style.background = 'linear-gradient(180deg,#7a4d0d,#3d2606)';
      bar.textContent = '⏲️  You have been timed out';
      head.innerHTML = 'You can’t use KluxOS until the timeout expires.';
      body.innerHTML =
        '<div>Issued by: <span style="font-weight:bold;color:' + color + ';' +
          'text-transform:uppercase;letter-spacing:0.5px">' + escapeHtml(role) + '</span> ' +
          '<span style="font-weight:bold;color:' + color + '">' + escapeHtml(who) + '</span></div>' +
        '<div style="margin-top:8px">Your username will display ' +
          '<span style="color:#c32616;font-weight:bold">[TIME OUT]</span> ' +
          'next to your name across the OS until expiry.</div>' +
        (reason ? '<div style="margin-top:10px;padding:8px 10px;background:rgba(122,77,13,0.08);' +
          'border-left:3px solid #7a4d0d;border-radius:4px;color:#3d2606">' +
          '<b>Reason:</b> ' + escapeHtml(reason) + '</div>' : '');
      var until = info.until || 0;
      if (until) {
        var tick = function () {
          var rem = until - Date.now() / 1000;
          if (rem <= 0) {
            cd.textContent = 'Timeout expired. You may sign in again.';
            clearInterval(window._kluxOsModTimer);
            return;
          }
          cd.textContent = 'Time remaining: ' + fmtRemain(rem);
        };
        clearInterval(window._kluxOsModTimer);
        window._kluxOsModTimer = setInterval(tick, 1000);
        tick();
      } else {
        cd.textContent = '';
      }
      ok.style.display = '';
    }

    ok.onclick = signOutAndReload;
    m.style.display = 'flex';
  };

  // Convenience: parse a failed-fetch response (status 401/403) for the modal.
  // Callers (heartbeat, login) pass in the parsed JSON. Returns true if shown.
  window.kluxMaybeShowOsModWarning = function (resp) {
    if (!resp) return false;
    if (resp.os_ban || resp.os_timeout) {
      window.kluxShowOsModWarning(resp);
      return true;
    }
    return false;
  };
})();
