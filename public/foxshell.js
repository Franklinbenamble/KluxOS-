// FoxShell — a light, friendly terminal for normal users.
// Mirrors JuhaneliusShell but with limited, practical commands and a
// white-paper theme. Special command: `debugemail <text>` posts a report
// the developer reads in the LobsterJuhanelius_review app.

function el(id) { return document.getElementById(id); }

function foxGetUser() {
  try { return JSON.parse(localStorage.getItem('kluxUser') || 'null'); }
  catch (e) { return null; }
}
function foxGetToken() { return localStorage.getItem('kluxToken') || ''; }

function foxBoot() {
  const u = foxGetUser();
  if (!u) {
    el('fox-locked').style.display = 'flex';
    return;
  }
  el('fox-shell').style.display = 'flex';
  foxWrite('  /\\__/\\   FoxShell v0.1', 'fox');
  foxWrite(' ( o.o  )  Welcome, ' + u.username + '.', 'fox');
  foxWrite('  > ^ <    Type "help" for commands.', 'fox');
  foxWrite('', 'info');
  setTimeout(() => el('fox-input').focus(), 50);
}

function foxWrite(text, cls) {
  const out = el('fox-out');
  const div = document.createElement('div');
  div.className = 'fox-line ' + (cls || '');
  div.textContent = text;
  out.appendChild(div);
  out.scrollTop = out.scrollHeight;
}
function foxWriteHtml(html, cls) {
  const out = el('fox-out');
  const div = document.createElement('div');
  div.className = 'fox-line ' + (cls || '');
  div.innerHTML = html;
  out.appendChild(div);
  out.scrollTop = out.scrollHeight;
}

async function foxApi(path, body) {
  const me = (foxGetUser() || {}).username || '';
  try {
    const r = await fetch(path, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(Object.assign({ me, token: foxGetToken() }, body || {}))
    });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) {
      let err = d.error || ('HTTP ' + r.status);
      if (r.status === 404) {
        err += ' — restart "python app.py" so the launcher reloads new endpoints.';
      }
      return { _err: err, _status: r.status };
    }
    return d;
  } catch (e) { return { _err: e.message }; }
}

function foxHelp() {
  foxWrite('FoxShell commands:', 'info');
  foxWrite('  help               — this list', 'info');
  foxWrite('  clear              — clear the screen', 'info');
  foxWrite('  whoami             — show your account info', 'info');
  foxWrite('  ver                — FoxShell version', 'info');
  foxWrite('  motd               — message of the day', 'info');
  foxWrite('  ip                 — your IPs + the OS hostname', 'info');
  foxWrite('  neofetch           — a tiny system overview', 'info');
  foxWrite('  contacts           — list developer + moderators', 'info');
  foxWrite('  wallpaper <url>    — change desktop wallpaper (or "default")', 'info');
  foxWrite('  taskbar-color <c>  — set taskbar accent color (#5FB7E8, or "default")', 'info');
  foxWrite('  sizeit <on|off>    — let yourself resize desktop icons by drag', 'info');
  foxWrite('  rainbow <on|off>   — rainbow-cycle the taskbar + every icon', 'info');
  foxWrite('  debugemail <text>  — send a bug report to the developer', 'info');
}

function foxRunWhoami() {
  const u = foxGetUser() || {};
  foxWrite('username : ' + (u.username || '?'), 'ok');
  foxWrite('role     : ' + (u.role || 'user'), 'ok');
  foxWrite('flag     : ' + (u.flag || '(none)'), 'ok');
  foxWrite('bio      : ' + (u.bio || '(empty)'), 'ok');
}

function foxRunVer() {
  foxWrite('FoxShell v0.1  ·  KluxOS', 'ok');
}

function foxRunMotd() {
  const msgs = [
    '"Curiosity is a fox in a glass meadow." — Avrillen',
    '"Slow shells make for fast fixes."',
    '"Aero is a state of mind. Also a wallpaper."',
    '"Be kind in chat; the LAN remembers."'
  ];
  foxWrite(msgs[Math.floor(Math.random() * msgs.length)], 'fox');
}

async function foxRunIp() {
  foxWrite('looking up addresses…', 'info');
  try {
    const r = await fetch('/api/myinfo');
    const d = await r.json();
    foxWrite('hostname : ' + (d.hostname || '?'), 'ok');
    foxWrite('IPs      : ' + ((d.ips || []).join(', ') || '(none discovered)'), 'ok');
  } catch (e) {
    foxWrite('lookup failed: ' + e.message, 'err');
  }
}

async function foxRunNeofetch() {
  const u = foxGetUser() || {};
  let host = '?', ips = [];
  try {
    const r = await fetch('/api/myinfo');
    const d = await r.json();
    host = d.hostname || '?';
    ips = d.ips || [];
  } catch (e) {}
  const lines = [
    '   /\\__/\\        ' + (u.username || 'guest') + '@kluxos',
    '  ( o.o  )       ' + '-'.repeat(20),
    '   > ^ <         OS       : KluxOS · Frutiger Aero edition',
    '                 Shell    : FoxShell v0.1',
    '                 Host     : ' + host,
    '                 IPs      : ' + (ips.join(', ') || '(none)'),
    '                 Role     : ' + (u.role || 'user'),
    '                 Wallpaper: ' + (localStorage.getItem('kosWallpaperUrl') ? 'custom' : 'default (sky/water)'),
    '                 Taskbar  : ' + (localStorage.getItem('kosTaskbarAccent') || 'default'),
    '                 Font     : ' + (localStorage.getItem('kosFont') || 'Tahoma'),
  ];
  for (const l of lines) foxWrite(l, 'fox');
}

async function foxRunContacts() {
  foxWrite('looking up dev + mods…', 'info');
  const d = await foxApi('/api/foxshell/contacts');
  if (d._err) { foxWrite('contacts failed: ' + d._err, 'err'); return; }
  if ((d.devs || []).length) {
    foxWrite('Developer(s):', 'info');
    for (const u of d.devs) {
      foxWriteHtml('  <span class="fox-name-dev">' + escapeHtml(u.username) + '</span>'
        + (u.bio ? '  <span class="fox-bio">— ' + escapeHtml(u.bio) + '</span>' : ''), 'ok');
    }
  } else {
    foxWrite('Developer(s): (none registered)', 'info');
  }
  if ((d.mods || []).length) {
    foxWrite('Moderator(s):', 'info');
    for (const u of d.mods) {
      foxWriteHtml('  <span class="fox-name-mod">' + escapeHtml(u.username) + '</span>'
        + (u.bio ? '  <span class="fox-bio">— ' + escapeHtml(u.bio) + '</span>' : ''), 'ok');
    }
  } else {
    foxWrite('Moderator(s): (none registered yet)', 'info');
  }
  foxWrite('Send any of them a DM from FoxEmail or Klux Messenger.', 'info');
}

function foxRunWallpaper(args) {
  if (!args.length) {
    foxWrite('usage: wallpaper <url-or-path>  ·  wallpaper default', 'err');
    return;
  }
  const arg = args.join(' ').trim();
  if (arg.toLowerCase() === 'default' || arg === '-') {
    localStorage.removeItem('kosWallpaperUrl');
    _foxNotifyDesktop({ kind: 'wallpaper' });
    foxWrite('OK — wallpaper reset to the default Frutiger Aero sky.', 'ok');
    return;
  }
  // Accept http(s) URLs, /uploads paths, and data: URIs.
  if (!/^(https?:|\/|data:)/i.test(arg)) {
    foxWrite('Wallpaper must be a URL (https://...) or path (/uploads/...) or data URL.', 'err');
    return;
  }
  localStorage.setItem('kosWallpaperUrl', arg);
  _foxNotifyDesktop({ kind: 'wallpaper' });
  foxWrite('OK — wallpaper updated.', 'ok');
}

function foxRunTaskbarColor(args) {
  if (!args.length) {
    foxWrite('usage: taskbar-color <hex>  ·  taskbar-color default', 'err');
    foxWrite('  example: taskbar-color #5FB7E8', 'info');
    return;
  }
  const arg = args[0].trim();
  if (arg.toLowerCase() === 'default') {
    localStorage.removeItem('kosTaskbarAccent');
    _foxNotifyDesktop({ kind: 'taskbar-accent' });
    foxWrite('OK — taskbar accent reset.', 'ok');
    return;
  }
  if (!/^#?[0-9a-f]{3,8}$/i.test(arg)) {
    foxWrite('Bad color — use a hex code like #5FB7E8.', 'err');
    return;
  }
  const hex = arg.startsWith('#') ? arg : ('#' + arg);
  localStorage.setItem('kosTaskbarAccent', hex);
  _foxNotifyDesktop({ kind: 'taskbar-accent' });
  foxWrite('OK — taskbar accent set to ' + hex + '.', 'ok');
}

function foxRunSizeit(args) {
  const arg = (args[0] || 'toggle').toLowerCase();
  const cur = localStorage.getItem('kosIconSizeable') === '1';
  let next;
  if (['on', '1', 'true'].includes(arg))        next = true;
  else if (['off', '0', 'false'].includes(arg)) next = false;
  else                                           next = !cur;
  localStorage.setItem('kosIconSizeable', next ? '1' : '0');
  _foxNotifyDesktop({ kind: 'icon-sizeable' });
  if (next) {
    foxWrite('sizeit ON — every desktop icon now has a corner grip; drag it to resize.', 'ok');
    foxWrite('Sizes persist per icon. Run "sizeit off" to lock them back down.', 'info');
  } else {
    foxWrite('sizeit OFF — resize grips hidden. Sizes you set are still kept.', 'ok');
  }
}
function foxRunRainbow(args) {
  const arg = (args[0] || 'toggle').toLowerCase();
  const cur = localStorage.getItem('kosRainbow') === '1';
  let next;
  if (['on', '1', 'true'].includes(arg))        next = true;
  else if (['off', '0', 'false'].includes(arg)) next = false;
  else                                           next = !cur;
  localStorage.setItem('kosRainbow', next ? '1' : '0');
  _foxNotifyDesktop({ kind: 'rainbow' });
  foxWrite('rainbow ' + (next ? 'ON — the taskbar and every icon are cycling.' :
                                'OFF — colors back to normal.'), 'ok');
}

async function foxRunDebugMail(args) {
  if (!args.length) {
    foxWrite('usage: debugemail <your message to the developer>', 'err');
    return;
  }
  const text = args.join(' ').trim();
  if (text.length < 4) { foxWrite('Message too short — say a bit more.', 'err'); return; }
  foxWrite('sending debug report…', 'info');
  const r = await foxApi('/api/foxshell/debugmail', { text });
  if (r._err) { foxWrite('failed: ' + r._err, 'err'); return; }
  foxWrite('OK — your report was filed. Thanks for the heads-up.', 'ok');
}

// ---- helpers ----
function escapeHtml(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g,
    c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

// Tell the parent KluxOS window we changed a desktop setting via localStorage.
// Same-origin localStorage 'storage' events fire cross-frame already, but a
// direct postMessage is more reliable when the parent is the active window.
function _foxNotifyDesktop(payload) {
  try {
    if (window.parent && window.parent !== window) {
      window.parent.postMessage({ type: 'kos-desktop-setting', ...payload }, '*');
    }
  } catch (e) {}
}

// ---- Command history (Up / Down arrows recall previous commands) ----
function _foxHistKey() {
  try {
    var u = JSON.parse(localStorage.getItem('kluxUser') || 'null');
    return 'kosFoxHistory:' + ((u && u.username) || 'guest').toLowerCase();
  } catch (e) { return 'kosFoxHistory:guest'; }
}
function _foxLoadHist() {
  try { return JSON.parse(localStorage.getItem(_foxHistKey()) || '[]') || []; }
  catch (e) { return []; }
}
function _foxSaveHist(arr) {
  try { localStorage.setItem(_foxHistKey(), JSON.stringify(arr.slice(-200))); }
  catch (e) {}
}
let _foxHist = null;
let _foxHistIdx = -1;
let _foxHistDraft = '';
function _foxPushHist(cmd) {
  if (!_foxHist) _foxHist = _foxLoadHist();
  if (_foxHist[_foxHist.length - 1] === cmd) return;
  _foxHist.push(cmd);
  _foxSaveHist(_foxHist);
}

function onFoxKey(ev) {
  // Up / Down: walk history
  if (ev.key === 'ArrowUp' || ev.key === 'ArrowDown') {
    if (!_foxHist) _foxHist = _foxLoadHist();
    if (!_foxHist.length) return;
    ev.preventDefault();
    var input = el('fox-input');
    if (_foxHistIdx === -1) _foxHistDraft = input.value;
    if (ev.key === 'ArrowUp') {
      _foxHistIdx = (_foxHistIdx === -1) ? _foxHist.length - 1 : Math.max(0, _foxHistIdx - 1);
    } else {
      _foxHistIdx = (_foxHistIdx === -1) ? -1 : Math.min(_foxHist.length, _foxHistIdx + 1);
    }
    if (_foxHistIdx >= _foxHist.length) { _foxHistIdx = -1; input.value = _foxHistDraft; }
    else                                { input.value = _foxHist[_foxHistIdx] || ''; }
    setTimeout(function () { input.setSelectionRange(input.value.length, input.value.length); }, 0);
    return;
  }
  if (ev.key !== 'Enter') return;
  const input = el('fox-input');
  const raw = input.value.trim();
  input.value = '';
  // Reset history walk after each enter so the next ↑ starts at the latest.
  _foxHistIdx = -1;
  _foxHistDraft = '';
  if (!raw) return;
  _foxPushHist(raw);
  const u = foxGetUser() || {};
  foxWriteHtml('<span class="fox-prompt-echo">'
    + escapeHtml(u.username || 'you') + '@kluxos $ </span>'
    + escapeHtml(raw), 'you');
  const parts = raw.split(/\s+/);
  const cmd = parts[0].toLowerCase();
  const args = parts.slice(1);
  switch (cmd) {
    case 'help':           foxHelp(); break;
    case 'clear':          el('fox-out').innerHTML = ''; break;
    case 'whoami':         foxRunWhoami(); break;
    case 'ver':            foxRunVer(); break;
    case 'motd':           foxRunMotd(); break;
    case 'ip':             foxRunIp(); break;
    case 'neofetch':       foxRunNeofetch(); break;
    case 'contacts':       foxRunContacts(); break;
    case 'wallpaper':      foxRunWallpaper(args); break;
    case 'taskbar-color':  foxRunTaskbarColor(args); break;
    case 'sizeit':         foxRunSizeit(args); break;
    case 'rainbow':        foxRunRainbow(args); break;
    case 'debugemail':     foxRunDebugMail(args); break;
    default:
      foxWrite('Unknown command "' + cmd + '". Try "help".', 'err');
  }
}

window.addEventListener('load', foxBoot);
