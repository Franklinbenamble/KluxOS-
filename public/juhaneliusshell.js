// JuhaneliusShell — dev + mod terminal. OS-level moderation commands here.

function el(id) { return document.getElementById(id); }

function juGetUser() {
  try { return JSON.parse(localStorage.getItem('kluxUser') || 'null'); }
  catch (e) { return null; }
}
function juGetToken() { return localStorage.getItem('kluxToken') || ''; }

function juBoot() {
  const u = juGetUser();
  if (!u || (u.role !== 'dev' && u.role !== 'mod')) {
    el('ju-locked').style.display = 'flex';
    return;
  }
  el('ju-shell').style.display = 'flex';
  juWrite(' _   __         __                __  _              _ ', 'fox');
  juWrite('| | / /_  _____/ /  ___ ____  ___/ /_(_)_ _____ ____/ /', 'fox');
  juWrite('| |/ / // /___/ _ \\/ -_) __/ / _  / -_) // (_-</ -_/ _/ ', 'fox');
  juWrite('|___/\\_, /   /_//_/\\__/_/    \\_,_/\\__/\\_,_/___/\\__/\\__/ ', 'fox');
  juWrite('    /___/                                                ', 'fox');
  juWrite('', 'info');
  juWrite('JuhaneliusShell v0.2  —  Welcome back, ' + u.username + ' (' + u.role.toUpperCase() + ')', 'info');
  juWrite('Type "help" for commands.', 'info');
  juWrite('', 'info');
  setTimeout(() => el('ju-input').focus(), 50);
}

function juWrite(text, cls) {
  const out = el('ju-out');
  const div = document.createElement('div');
  div.className = 'ju-line ' + (cls || '');
  div.textContent = text;
  out.appendChild(div);
  out.scrollTop = out.scrollHeight;
}

async function juApi(path, body) {
  const me = (juGetUser() || {}).username || '';
  try {
    const r = await fetch(path, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(Object.assign({ me, token: juGetToken() }, body || {}))
    });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) {
      let err = d.error || ('HTTP ' + r.status);
      if (r.status === 404) {
        err += ' — restart "python app.py" so the launcher reloads new endpoints.';
      }
      return { _err: err };
    }
    return d;
  } catch (e) { return { _err: e.message }; }
}

// Parse `seconds`, `5m`, `2h`, `1d` into seconds. Returns NaN on bad input.
function juParseDuration(s) {
  const m = String(s || '').trim().match(/^(\d+)\s*([smhd]?)$/i);
  if (!m) return NaN;
  const n = parseInt(m[1], 10);
  const unit = (m[2] || 's').toLowerCase();
  return n * ({ s: 1, m: 60, h: 3600, d: 86400 }[unit] || 1);
}

function juHelp() {
  juWrite('JuhaneliusShell — built-in commands:', 'info');
  juWrite('  help, clear, whoami, ver, motd', 'info');
  juWrite('  debug_mode [on|off|toggle]               — flip the debug flag', 'info');
  juWrite('OS-level moderation (dev or mod only):', 'info');
  juWrite('  ban     <username> <reason...>           — permanent ban', 'info');
  juWrite('  unban   <username>                       — lift the ban', 'info');
  juWrite('  timeout <username> <duration> [reason]   — time-out (1h, 30m, 2d, ...)', 'info');
  juWrite('  untimeout <username>                     — clear timeout', 'info');
  juWrite('  modlist                                  — show current bans + timeouts', 'info');
  juWrite('External APIs (dev or mod only):', 'info');
  juWrite('  setapi  openmeteo|giphy|github <value>   — store (or clear if empty)', 'info');
  juWrite('  checkapi                                 — ping every API + report status', 'info');
  juWrite('Network (dev only):', 'info');
  juWrite('  sethub <url>                             — set the WAN hub address (use "lan" to switch back)', 'info');
  juWrite('  whichhub                                 — show current mode + hub URL', 'info');
  juWrite('  host start                               — expose this device publicly via Cloudflare Tunnel', 'info');
  juWrite('  host stop                                — close the public tunnel', 'info');
  juWrite('  host status                              — show whether the tunnel is up + its URL', 'info');
  juWrite('  host configure <name> <url>              — pin host start to a named tunnel + your domain', 'info');
  juWrite('  host unconfigure                         — go back to quick (random *.trycloudflare.com) tunnels', 'info');
}

// Local debug flag — visible to JuhaneliusShell + any other client code that
// wants to gate verbose logging. Persists across reloads via localStorage.
window.debug_mode_value = (function () {
  try { return parseInt(localStorage.getItem('debug_mode_value') || '0', 10) || 0; }
  catch (e) { return 0; }
})();
function juRunDebugMode(args) {
  const arg = (args[0] || 'toggle').toLowerCase();
  let next;
  if (arg === 'on' || arg === '1' || arg === 'true')        next = 1;
  else if (arg === 'off' || arg === '0' || arg === 'false') next = 0;
  else                                                       next = window.debug_mode_value ? 0 : 1;
  window.debug_mode_value = next;
  try { localStorage.setItem('debug_mode_value', String(next)); } catch (e) {}
  // The user's requested message format. Always emitted in red, so it's
  // easy to spot even when other output is scrolling past.
  juWrite('debug_mode_value set to ' + next, 'err');
}

async function juRunBan(args) {
  if (args.length < 2) { juWrite('usage: ban <username> <reason...>', 'err'); return; }
  const target = args[0];
  const reason = args.slice(1).join(' ');
  juWrite('Banning ' + target + ' ...', 'info');
  const r = await juApi('/api/os-mod/ban', { target, reason });
  if (r._err) { juWrite('ban failed: ' + r._err, 'err'); return; }
  juWrite('OK — ' + target + ' is now ' + r.display_name + ' (banned).', 'ok');
}

async function juRunUnban(args) {
  if (args.length < 1) { juWrite('usage: unban <username>', 'err'); return; }
  const target = args[0];
  const r = await juApi('/api/os-mod/unban', { target });
  if (r._err) { juWrite('unban failed: ' + r._err, 'err'); return; }
  juWrite('OK — ' + target + ' unbanned. Profile restored.', 'ok');
}

async function juRunTimeout(args) {
  if (args.length < 2) {
    juWrite('usage: timeout <username> <duration> [reason...]', 'err');
    juWrite('  duration examples: 300s, 5m, 2h, 1d', 'info');
    return;
  }
  const target = args[0];
  const dur = juParseDuration(args[1]);
  if (!isFinite(dur) || dur < 30) { juWrite('bad duration (min 30s)', 'err'); return; }
  const reason = args.slice(2).join(' ');
  juWrite('Timing out ' + target + ' for ' + args[1] + ' ...', 'info');
  const r = await juApi('/api/os-mod/timeout', { target, duration_sec: dur, reason });
  if (r._err) { juWrite('timeout failed: ' + r._err, 'err'); return; }
  const until = new Date((r.until || 0) * 1000).toLocaleString();
  juWrite('OK — ' + target + ' timed out until ' + until + '.', 'ok');
}

async function juRunUntimeout(args) {
  if (args.length < 1) { juWrite('usage: untimeout <username>', 'err'); return; }
  const target = args[0];
  const r = await juApi('/api/os-mod/untimeout', { target });
  if (r._err) { juWrite('untimeout failed: ' + r._err, 'err'); return; }
  juWrite('OK — ' + target + ' timeout cleared.', 'ok');
}

async function juRunSetApi(args) {
  if (args.length < 1) {
    juWrite('usage: setapi openmeteo|giphy|github <value>', 'err');
    juWrite('  · pass empty <value> to clear', 'info');
    juWrite('  · giphy <key>: the Giphy v1 API key', 'info');
    juWrite('  · github <token>: Personal Access Token (boosts rate limit)', 'info');
    juWrite('  · openmeteo <url>: override the base URL (default is https://api.open-meteo.com)', 'info');
    return;
  }
  const kind = args[0].toLowerCase();
  if (!['openmeteo', 'giphy', 'github'].includes(kind)) {
    juWrite('bad kind: ' + kind, 'err'); return;
  }
  const value = args.slice(1).join(' ').trim();
  const r = await juApi('/api/devapi/set', { kind, value });
  if (r._err) { juWrite('setapi failed: ' + r._err, 'err'); return; }
  if (r.cleared) juWrite('OK — ' + kind + ' cleared.', 'ok');
  else           juWrite('OK — ' + kind + ' updated.', 'ok');
}
async function juRunCheckApi() {
  juWrite('Probing APIs…', 'info');
  const r = await juApi('/api/devapi/check');
  if (r._err) { juWrite('checkapi failed: ' + r._err, 'err'); return; }
  const apis = r.apis || {};
  const lineFor = (name, info) => {
    const cls = info.active ? 'ok' : 'err';
    const flag = info.active ? '[ ACTIVE ]' : '[INACTIVE]';
    let bits = [];
    if (typeof info.status === 'number')   bits.push('HTTP ' + info.status);
    if (info.configured === false)         bits.push('no key set');
    if (info.configured === true && name !== 'openmeteo') bits.push('configured');
    if (typeof info.remaining_calls === 'number')
      bits.push(info.remaining_calls + ' calls left');
    if (info.error)                        bits.push('error: ' + info.error);
    if (info.note)                         bits.push(info.note);
    return { line: '  ' + flag + '  ' + name + '  ·  ' + bits.join(' · '), cls };
  };
  for (const name of ['openmeteo', 'giphy', 'github']) {
    const info = apis[name] || { active: false };
    const { line, cls } = lineFor(name, info);
    juWrite(line, cls);
  }
}

// ---- Network (dev only): set the WAN hub or flip back to LAN ----
async function juRunSetHub(args) {
  const u = juGetUser() || {};
  if (u.role !== 'dev') {
    juWrite('sethub is dev-only.', 'err');
    return;
  }
  if (!args.length) {
    juWrite('usage: sethub <url>     or     sethub lan', 'err');
    juWrite('  · sethub https://kluxos.example.com  → switch to WAN AND bake the', 'info');
    juWrite('     URL into klux-config.js so the next .exe build ships with it.', 'info');
    juWrite('  · sethub lan                          → go back to local LAN mode', 'info');
    return;
  }
  const raw = args.join(' ').trim();
  if (raw.toLowerCase() === 'lan') {
    if (window.KluxNet) KluxNet.set('lan');
    juWrite('OK — switched to LAN mode. Reloading…', 'ok');
    setTimeout(() => { try { if (window.top) window.top.location.reload(); else location.reload(); } catch (e) { location.reload(); } }, 400);
    return;
  }
  let hub = raw;
  if (!/^https?:\/\//i.test(hub)) hub = 'https://' + hub;
  // (a) Per-device override for THIS dev right now.
  if (window.KluxNet) KluxNet.set('wan', hub);
  juWrite('OK — your session is now talking to ' + hub + '.', 'ok');
  // (b) Try to bake it into public/klux-config.js so the next .exe build
  // automatically ships with this hub. Works only when this Juhanelius is
  // running against the source folder (i.e. on your dev machine).
  juWrite('Baking into klux-config.js so every future .exe build uses it…', 'info');
  const r = await juApi('/api/devnet/set-baked-hub', { hub });
  if (r._err) {
    juWrite('Could not bake automatically: ' + r._err, 'err');
    juWrite('That\'s fine — your current session still uses the new hub.', 'info');
    juWrite('If you want every .exe build to use it, edit public/klux-config.js by hand.', 'info');
  } else {
    juWrite('OK — klux-config.js updated. Rebuild .exe to ship the new hub.', 'ok');
  }
  // (c) Reload so iframes also flip to the new hub.
  setTimeout(() => { try { if (window.top) window.top.location.reload(); else location.reload(); } catch (e) { location.reload(); } }, 800);
}
function juRunWhichHub() {
  if (!window.KluxNet) { juWrite('KluxNet not loaded.', 'err'); return; }
  const mode = KluxNet.mode();
  juWrite('Current mode : ' + mode.toUpperCase(), 'ok');
  if (mode === 'wan') juWrite('Hub URL      : ' + KluxNet.hub(), 'ok');
  else                juWrite('(LAN mode — talking to this device\'s local app.py)', 'info');
}

// ---- Cloudflare Tunnel host control (dev-only) ----
// Spawns cloudflared and prints the public *.trycloudflare.com URL friends
// can paste into their `sethub` (or you can bake it into klux-config.js).
async function juRunHost(args) {
  const u = juGetUser() || {};
  if (u.role !== 'dev') { juWrite('host is dev-only.', 'err'); return; }
  const sub = (args[0] || 'status').toLowerCase();
  if (sub === 'start') {
    juWrite('Starting Cloudflare Tunnel… (10–15s)', 'info');
    const r = await juApi('/api/host/start');
    if (r._err) { juWrite('host start failed: ' + r._err, 'err'); return; }
    if (!r.ok)  { juWrite('host start failed: ' + (r.error || 'unknown'), 'err'); return; }
    if (r.already_running) juWrite('Already running.', 'info');
    juWrite('Public URL: ' + r.url, 'ok');
    juWrite('Friends paste this with `sethub <url>` — or bake it into klux-config.js and rebuild.', 'info');
    try {
      await navigator.clipboard.writeText(r.url);
      juWrite('(URL copied to clipboard.)', 'info');
    } catch (e) {}
    return;
  }
  if (sub === 'stop') {
    const r = await juApi('/api/host/stop');
    if (r._err) { juWrite('host stop failed: ' + r._err, 'err'); return; }
    juWrite('Tunnel stopped' + (r.stopped_url ? ' (was: ' + r.stopped_url + ')' : '') + '.', 'ok');
    return;
  }
  if (sub === 'status') {
    const r = await juApi('/api/host/status');
    if (r._err) { juWrite('host status failed: ' + r._err, 'err'); return; }
    juWrite('Running   : ' + (r.running ? 'yes' : 'no'), r.running ? 'ok' : 'info');
    juWrite('Mode      : ' + (r.mode || 'quick'), 'info');
    if (r.configured_tunnel) juWrite('Tunnel    : ' + r.configured_tunnel, 'info');
    if (r.configured_url)    juWrite('Domain    : ' + r.configured_url, 'info');
    if (r.url)        juWrite('Public URL: ' + r.url, 'ok');
    if (r.exe_path)   juWrite('Binary    : ' + r.exe_path, 'info');
    if (r.last_error) juWrite('Last error: ' + r.last_error, 'err');
    return;
  }
  if (sub === 'configure') {
    if (args.length < 3) {
      juWrite('usage: host configure <tunnel-name> <https://your.domain.tld>', 'err');
      juWrite('  Run these in a terminal first (one-time):', 'info');
      juWrite('    cloudflared tunnel login', 'info');
      juWrite('    cloudflared tunnel create <tunnel-name>', 'info');
      juWrite('    cloudflared tunnel route dns <tunnel-name> your.domain.tld', 'info');
      juWrite('  Then in here:', 'info');
      juWrite('    host configure <tunnel-name> https://your.domain.tld', 'info');
      return;
    }
    const r = await juApi('/api/host/configure', { tunnel: args[1], url: args[2] });
    if (r._err) { juWrite('host configure failed: ' + r._err, 'err'); return; }
    if (!r.ok)  { juWrite('host configure failed: ' + (r.error || 'unknown'), 'err'); return; }
    juWrite('OK — host start will now run named tunnel "' + r.tunnel + '" at ' + r.url, 'ok');
    juWrite('Next: bake that URL into public/klux-config.js and rebuild, or paste it via sethub on each .exe.', 'info');
    return;
  }
  if (sub === 'unconfigure') {
    const r = await juApi('/api/host/unconfigure');
    if (r._err) { juWrite('host unconfigure failed: ' + r._err, 'err'); return; }
    juWrite('OK — back to quick (random) tunnels.', 'ok');
    return;
  }
  juWrite('usage: host start | host stop | host status | host configure <name> <url> | host unconfigure', 'err');
}

async function juRunModlist() {
  const r = await juApi('/api/os-mod/list');
  if (r._err) { juWrite('modlist failed: ' + r._err, 'err'); return; }
  juWrite('— Active OS bans —', 'info');
  if (!r.bans || !r.bans.length) juWrite('  (none)', 'info');
  for (const b of (r.bans || [])) {
    juWrite('  ' + b.username + '  →  ' + b.display_name
            + '  · by ' + (b.by_role || '?') + ' ' + (b.by || '?')
            + '  · ' + (b.reason || ''), 'err');
  }
  juWrite('— Active timeouts —', 'info');
  if (!r.timeouts || !r.timeouts.length) juWrite('  (none)', 'info');
  for (const t of (r.timeouts || [])) {
    const mm = Math.floor((t.remaining_sec || 0) / 60);
    const ss = (t.remaining_sec || 0) % 60;
    juWrite('  ' + t.username + '  · by ' + (t.by_role || '?') + ' ' + (t.by || '?')
            + '  · ' + mm + 'm ' + ss + 's left'
            + (t.reason ? '  · ' + t.reason : ''), 'info');
  }
}

// ---- Command history (Up / Down arrows recall previous commands) ----
// Per-user, persisted in localStorage so the dev's recent ban/timeout/setapi
// commands survive a reload. Cap at 200 entries to keep storage tiny.
function _juHistKey() {
  try {
    var u = JSON.parse(localStorage.getItem('kluxUser') || 'null');
    return 'kosJuHistory:' + ((u && u.username) || 'guest').toLowerCase();
  } catch (e) { return 'kosJuHistory:guest'; }
}
function _juLoadHist() {
  try { return JSON.parse(localStorage.getItem(_juHistKey()) || '[]') || []; }
  catch (e) { return []; }
}
function _juSaveHist(arr) {
  try { localStorage.setItem(_juHistKey(), JSON.stringify(arr.slice(-200))); }
  catch (e) {}
}
let _juHist = null;
let _juHistIdx = -1;    // -1 = blank line (live input). 0..n = past entries.
let _juHistDraft = '';  // the in-progress text the user was typing before they hit Up.
function _juPushHist(cmd) {
  if (!_juHist) _juHist = _juLoadHist();
  // Drop consecutive duplicates so spamming the same command doesn't fill it.
  if (_juHist[_juHist.length - 1] === cmd) return;
  _juHist.push(cmd);
  _juSaveHist(_juHist);
}

function onJuKey(ev) {
  // ---- Up / Down: walk command history ----
  if (ev.key === 'ArrowUp' || ev.key === 'ArrowDown') {
    if (!_juHist) _juHist = _juLoadHist();
    if (!_juHist.length) return;
    ev.preventDefault();
    var input = el('ju-input');
    if (_juHistIdx === -1) _juHistDraft = input.value;  // remember what they were typing
    if (ev.key === 'ArrowUp') {
      _juHistIdx = (_juHistIdx === -1) ? _juHist.length - 1 : Math.max(0, _juHistIdx - 1);
    } else {
      _juHistIdx = (_juHistIdx === -1) ? -1 : Math.min(_juHist.length, _juHistIdx + 1);
    }
    if (_juHistIdx >= _juHist.length) { _juHistIdx = -1; input.value = _juHistDraft; }
    else                              { input.value = _juHist[_juHistIdx] || ''; }
    // Move caret to the end for easy editing.
    setTimeout(function () { input.setSelectionRange(input.value.length, input.value.length); }, 0);
    return;
  }
  if (ev.key !== 'Enter') return;
  const input = el('ju-input');
  const raw = input.value.trim();
  input.value = '';
  // Reset the history walk so the next ↑ starts from the latest entry.
  _juHistIdx = -1;
  _juHistDraft = '';
  if (!raw) return;
  _juPushHist(raw);
  juWrite('fox@kluxos $ ' + raw, 'you');
  const parts = raw.split(/\s+/);
  const cmd = parts[0].toLowerCase();
  const args = parts.slice(1);
  switch (cmd) {
    case 'help':    juHelp(); break;
    case 'clear':   el('ju-out').innerHTML = ''; break;
    case 'whoami': {
      const u = juGetUser() || {};
      juWrite((u.username || '?') + ' (' + (u.role || 'user').toUpperCase() + ')', 'ok');
      break;
    }
    case 'ver':     juWrite('JuhaneliusShell v0.2 · KluxOS', 'ok'); break;
    case 'motd':    juWrite('"Inside the shell, the fox is always orange." — Avrillen', 'fox'); break;
    case 'ban':         juRunBan(args); break;
    case 'unban':       juRunUnban(args); break;
    case 'timeout':     juRunTimeout(args); break;
    case 'untimeout':   juRunUntimeout(args); break;
    case 'modlist':     juRunModlist(); break;
    case 'debug_mode':  juRunDebugMode(args); break;
    case 'setapi':      juRunSetApi(args); break;
    case 'checkapi':    juRunCheckApi(); break;
    case 'sethub':      juRunSetHub(args); break;
    case 'whichhub':    juRunWhichHub(); break;
    case 'host':        juRunHost(args); break;
    default:
      juWrite('Command "' + cmd + '" is not yet implemented.', 'err');
  }
}

window.addEventListener('load', juBoot);
