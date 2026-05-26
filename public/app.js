// Launcher: login/signup + server list + host + dev tools
// When loaded inside a KluxOS window-iframe, hide our own window chrome.
if (window.parent !== window) document.documentElement.classList.add('in-os-window');
let currentUser = null;
let currentPassword = null;  // kept in memory only, used to auth dev commands
let currentToken = null;     // single-login session token
let refreshTimer = null;
let heartbeatTimer = null;

function el(id) { return document.getElementById(id); }
function show(id) {
  document.querySelectorAll('.screen').forEach(s => s.classList.remove('active'));
  el(id).classList.add('active');
}
function setMsg(id, text, ok) {
  const e = el(id);
  e.textContent = text || '';
  e.classList.toggle('ok', !!ok);
}
function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, c => ({
    '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'
  }[c]));
}

// ---- XP-style window maximize / restore / minimize ----
function toggleMaximize(btn) {
  const win = btn.closest('.window');
  if (!win) return;
  const isMax = win.classList.toggle('maximized');
  btn.innerHTML = isMax ? '❐' : '□';   // restore-down vs maximize
  btn.title = isMax ? 'Restore down' : 'Maximize';
}
function ensureTaskbar() {
  if (!document.getElementById('taskbar')) {
    const tb = document.createElement('div');
    tb.id = 'taskbar';
    tb.className = 'taskbar';
    document.body.appendChild(tb);
  }
}
function minimizeWindow(btn) {
  const win = btn.closest('.window');
  if (!win) return;
  win.classList.add('minimized');
  win.style.display = 'none';
  const title = (win.querySelector('.title-text') || {}).textContent || 'Window';
  ensureTaskbar();
  const id = 'tb-' + Math.random().toString(36).slice(2, 9);
  win.setAttribute('data-tbid', id);
  const item = document.createElement('button');
  item.className = 'taskbar-item';
  item.id = id;
  item.textContent = title.slice(0, 32);
  item.onclick = () => restoreMinimizedWindow(win);
  document.getElementById('taskbar').appendChild(item);
}
function restoreMinimizedWindow(win) {
  win.classList.remove('minimized');
  win.style.display = '';
  const id = win.getAttribute('data-tbid');
  if (id) {
    const it = document.getElementById(id);
    if (it) it.remove();
    win.removeAttribute('data-tbid');
  }
}

// ---- Tabs ----
document.querySelectorAll('.tab').forEach(t => {
  t.addEventListener('click', () => {
    document.querySelectorAll('.tab').forEach(x => x.classList.remove('active'));
    t.classList.add('active');
    const which = t.dataset.tab;
    el('tab-login').style.display = which === 'login' ? '' : 'none';
    el('tab-signup').style.display = which === 'signup' ? '' : 'none';
  });
});

// ---- session ----
function saveSession(user, password, token) {
  currentUser = user;
  if (password !== undefined) currentPassword = password;
  if (token !== undefined) currentToken = token;
  localStorage.setItem('kluxUser', JSON.stringify(user));
  // Token lives in localStorage so it survives navigation to chat.html
  // (sessionStorage is per-tab and gets cleared on page navigation).
  if (token) localStorage.setItem('kluxToken', token);
  // Remember username in the saved-logins list (no passwords stored).
  rememberSavedLogin(user && user.username);
}
function loadSession() {
  try {
    const s = localStorage.getItem('kluxUser');
    if (s) currentUser = JSON.parse(s);
    const t = localStorage.getItem('kluxToken') || sessionStorage.getItem('kluxToken');
    if (t) currentToken = t;
  } catch (e) {}
}

// ---- Saved logins (usernames only) ----
function getSavedLogins() {
  try { return JSON.parse(localStorage.getItem('kluxSavedLogins') || '[]'); }
  catch (e) { return []; }
}
function rememberSavedLogin(username) {
  if (!username) return;
  const list = getSavedLogins().filter(u => u.toLowerCase() !== username.toLowerCase());
  list.unshift(username);
  localStorage.setItem('kluxSavedLogins', JSON.stringify(list.slice(0, 8)));
}
function forgetSavedLogin(username) {
  const list = getSavedLogins().filter(u => u.toLowerCase() !== username.toLowerCase());
  localStorage.setItem('kluxSavedLogins', JSON.stringify(list));
  paintSavedLogins();
}
function paintSavedLogins() {
  const list = getSavedLogins();
  const wrap = el('saved-logins');
  if (!wrap) return;
  if (!list.length) { wrap.innerHTML = ''; wrap.style.display = 'none'; return; }
  wrap.style.display = '';
  wrap.innerHTML = '<div class="saved-logins-title">Saved sign-ins on this PC:</div>' + list.map(u =>
    `<div class="saved-login-row">
       <button class="saved-login-pick" onclick="pickSavedLogin('${escapeAttr(u)}')">&#9786; ${escapeHtml(u)}</button>
       <button class="saved-login-x" title="Forget" onclick="forgetSavedLogin('${escapeAttr(u)}')">&#10005;</button>
     </div>`).join('');
}
function pickSavedLogin(u) {
  el('login-username').value = u;
  el('login-password').focus();
  // Switch to the Sign In tab if user is on Sign Up
  const tab = document.querySelector('.tab[data-tab="login"]');
  if (tab && !tab.classList.contains('active')) tab.click();
}
function clearSession() {
  if (currentUser && currentToken) {
    navigator.sendBeacon('/api/logout',
      new Blob([JSON.stringify({ username: currentUser.username, token: currentToken })],
               { type: 'application/json' }));
  }
  currentUser = null;
  currentPassword = null;
  currentToken = null;
  localStorage.removeItem('kluxUser');
  localStorage.removeItem('kluxToken');
  sessionStorage.removeItem('kluxToken');
  if (heartbeatTimer) { clearInterval(heartbeatTimer); heartbeatTimer = null; }
  paintSavedLogins();
}

async function heartbeat() {
  if (!currentUser || !currentToken) return;
  try {
    const r = await fetch('/api/heartbeat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: currentUser.username, token: currentToken })
    });
    if (r.status === 401) {
      alert('Your account was signed in elsewhere — you have been logged out.');
      clearSession();
      show('screen-login');
      return;
    }
    const data = await r.json().catch(() => null);
    if (r.status === 403 && data && (data.os_ban || data.os_timeout)) {
      // Mod just banned / timed-out us. Stop heartbeat loop, surface modal.
      if (heartbeatTimer) { clearInterval(heartbeatTimer); heartbeatTimer = null; }
      if (window.kluxShowOsModWarning) window.kluxShowOsModWarning(data);
      return;
    }
    if (data && data.user) {
      const before = JSON.stringify(currentUser);
      currentUser = data.user;
      localStorage.setItem('kluxUser', JSON.stringify(currentUser));
      if (JSON.stringify(currentUser) !== before) paintUserStrip();
      // Update unread DM count badge
      const cnt = el('mail-count');
      if (cnt) {
        const n = Number(data.unread_dm || 0);
        if (n > 0) { cnt.textContent = n; cnt.style.display = ''; el('mail-btn').classList.add('has-mail'); }
        else { cnt.style.display = 'none'; el('mail-btn').classList.remove('has-mail'); }
      }
    }
  } catch (e) {}
}
function startHeartbeat() {
  if (heartbeatTimer) clearInterval(heartbeatTimer);
  heartbeatTimer = setInterval(heartbeat, 10000);
}

window.addEventListener('beforeunload', () => {
  // Don't log out when we're just navigating to chat.html — the chat tab
  // is going to take over the heartbeat. Only sign out for "real" closes.
  if (window._kluxNavigatingToChat) return;
  if (currentUser && currentToken) {
    navigator.sendBeacon('/api/logout',
      new Blob([JSON.stringify({ username: currentUser.username, token: currentToken })],
               { type: 'application/json' }));
  }
});

// ---- login / signup ----
async function doLogin(force) {
  setMsg('login-msg', '');
  const username = el('login-username').value.trim();
  const password = el('login-password').value;
  if (!username || !password) { setMsg('login-msg', 'Fill both fields'); return; }
  const r = await fetch('/api/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username, password, force: !!force })
  });
  const data = await r.json();
  if (r.status === 423 && data.locked) {
    // Account is already signed in somewhere
    const msg = data.error || 'Account already logged in';
    if (confirm(msg + '\n\nForce take over and sign the other session out?')) {
      return doLogin(true);
    } else {
      setMsg('login-msg', msg);
      return;
    }
  }
  if (r.status === 403 && (data.os_ban || data.os_timeout)) {
    setMsg('login-msg', data.error || 'Account is blocked');
    if (window.kluxShowOsModWarning) window.kluxShowOsModWarning(data);
    return;
  }
  if (!r.ok) { setMsg('login-msg', data.error || 'Login failed'); return; }
  saveSession(data.user, password, data.token);
  startHeartbeat();
  enterLauncher();
}

async function doSignup() {
  setMsg('signup-msg', '');
  const username = el('signup-username').value.trim();
  const password = el('signup-password').value;
  const bio = el('signup-bio').value.trim();
  if (!username || !password) { setMsg('signup-msg', 'Screen name and password required'); return; }
  if (password.length < 4) { setMsg('signup-msg', 'Password too short (min 4)'); return; }
  const r = await fetch('/api/signup', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username, password, bio })
  });
  const data = await r.json();
  if (!r.ok) { setMsg('signup-msg', data.error || 'Signup failed'); return; }
  // Auto-login (the signup endpoint doesn't track the session itself)
  setMsg('signup-msg', 'Account created — signing in...', true);
  const lr = await fetch('/api/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username, password })
  });
  const ld = await lr.json();
  if (!lr.ok) { setMsg('signup-msg', ld.error || 'Auto-login failed'); return; }
  saveSession(ld.user, password, ld.token);
  startHeartbeat();
  setTimeout(enterLauncher, 200);
}

function logout() {
  clearSession();
  if (refreshTimer) clearInterval(refreshTimer);
  show('screen-login');
  paintSavedLogins();
}

// ---- launcher ----
function enterLauncher() {
  show('screen-servers');
  paintUserStrip();
  el('dev-btn').style.display = (currentUser && currentUser.role === 'dev') ? '' : 'none';
  el('status-select').value = (currentUser && currentUser.status) || 'online';
  refreshServers();
  refreshHostStatus();
  if (refreshTimer) clearInterval(refreshTimer);
  refreshTimer = setInterval(() => { refreshServers(); refreshHostStatus(); }, 3000);
}

function paintUserStrip() {
  if (!currentUser) return;
  el('strip-username').textContent = currentUser.username;
  el('strip-username').className = 'user-name role-name role-' + (currentUser.role || 'user');
  el('strip-bio').textContent = currentUser.bio || '(no bio)';
  const av = el('strip-avatar');
  av.src = currentUser.avatar || defaultAvatar(currentUser.username);
  // Add the flag right after the username
  if (typeof kluxFlagFromCode === 'function') {
    let flagEl = document.getElementById('strip-flag');
    if (!flagEl) {
      flagEl = document.createElement('span');
      flagEl.id = 'strip-flag';
      flagEl.className = 'user-flag';
      el('strip-username').parentNode.insertBefore(flagEl, el('strip-username').nextSibling);
    }
    flagEl.innerHTML = ' ' + kluxFlagFromCode(currentUser.flag);
  }
  // Friend-request envelope badge
  const pending = (currentUser.friendRequestsIn || []).length;
  const envCnt = el('env-count');
  if (pending > 0) {
    envCnt.textContent = pending;
    envCnt.style.display = '';
    el('envelope-btn').classList.add('has-mail');
  } else {
    envCnt.style.display = 'none';
    el('envelope-btn').classList.remove('has-mail');
  }
  // Status dot
  const dot = el('strip-dot');
  dot.className = 'status-dot ' + dotClassFor(currentUser.status);
  // Role tag
  const tag = el('strip-tag');
  if (currentUser.role === 'dev') {
    tag.className = 'role-tag dev';
    tag.textContent = ' [DEV]';
  } else if (currentUser.role === 'mod') {
    tag.className = 'role-tag mod';
    tag.textContent = ' [MOD]';
  } else {
    tag.className = '';
    tag.textContent = '';
  }
}

function dotClassFor(status) {
  // launcher-side: assume "online" while logged in unless invisible/dnd/idle
  if (!status || status === 'online') return 'online';
  if (status === 'idle') return 'idle';
  if (status === 'dnd') return 'dnd';
  if (status === 'invisible') return 'invisible';
  return 'offline';
}

let _defaultAvatarUrl = null;
let _sounds = {};
(async () => {
  try {
    const r = await fetch('/api/defaults');
    if (r.ok) {
      const d = await r.json();
      if (d && d.avatar) _defaultAvatarUrl = d.avatar;
    }
  } catch (e) {}
  try {
    const r2 = await fetch('/api/sounds');
    if (r2.ok) { _sounds = (await r2.json()).sounds || {}; }
  } catch (e) {}
})();
function playSound(key) {
  const url = _sounds[key];
  if (!url) return;
  try {
    const a = new Audio(url);
    a.volume = 0.5;
    a.play().catch(() => {});
  } catch (e) {}
}

// ===== Boot splash =====
window.addEventListener('load', () => {
  setTimeout(() => {
    const s = document.getElementById('boot-splash');
    if (s) { s.classList.add('hide'); setTimeout(() => s.remove(), 600); }
  }, 1400);
});
function defaultAvatar(name) {
  if (_defaultAvatarUrl) return _defaultAvatarUrl;
  const letter = (name || '?').charAt(0).toUpperCase();
  const hue = ([...name].reduce((a, c) => a + c.charCodeAt(0), 0) * 37) % 360;
  const svg = `<svg xmlns='http://www.w3.org/2000/svg' width='64' height='64'>
    <defs><radialGradient id='g' cx='30%' cy='30%'>
      <stop offset='0%' stop-color='hsl(${hue},90%,80%)'/>
      <stop offset='100%' stop-color='hsl(${hue},80%,45%)'/>
    </radialGradient></defs>
    <circle cx='32' cy='32' r='30' fill='url(#g)' stroke='#1F4F94' stroke-width='2'/>
    <text x='32' y='42' text-anchor='middle' font-family='Tahoma' font-size='28' fill='white' font-weight='bold'>${letter}</text>
  </svg>`;
  return 'data:image/svg+xml;utf8,' + encodeURIComponent(svg);
}

// ---- server list ----
let _serverFilter = 'all';   // 'all' | 'guilds'
let _myGuilds = [];

async function refreshMyGuilds() {
  if (!currentUser || !currentToken) return;
  try {
    const r = await fetch('/api/guild/list', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ me: currentUser.username, token: currentToken })
    });
    if (r.ok) {
      const d = await r.json();
      _myGuilds = (d.guilds || []).filter(g => g.my_member);
    }
  } catch (e) {}
}

function setServerFilter(f) {
  _serverFilter = f;
  document.querySelectorAll('.server-filter').forEach(b => b.classList.toggle('active', b.dataset.filter === f));
  refreshServers();
}

async function refreshServers() {
  try {
    const r = await fetch('/api/servers');
    const data = await r.json();
    let servers = data.servers || [];
    if (_serverFilter === 'guilds') {
      await refreshMyGuilds();
      const myGuildNames = new Set(_myGuilds.map(g => g.name.toLowerCase()));
      // A "guild server" is a chat room whose name matches one of MY guild names.
      // Leaders simply name their hosted server after their guild (or check the
      // "host as guild" toggle in the Host dialog — see hostGuild below).
      servers = servers.filter(s => myGuildNames.has((s.name || '').toLowerCase())
                                  || (s.guild_id && _myGuilds.some(g => g.id === s.guild_id)));
    } else {
      // "All" view: hide servers that we know are guild-only (so they don't pollute the regular list)
      await refreshMyGuilds();
      const allGuildNames = new Set((_myGuilds.length ? _myGuilds : []).map(g => g.name.toLowerCase()));
      // We still show them; let the Guilds tab be additive — comment out filtering.
    }
    paintServerList(servers);
  } catch (e) {}
}

function paintServerList(servers) {
  const tbody = el('server-list');
  if (!servers.length) {
    tbody.innerHTML = `<tr><td colspan="5" class="empty">${_serverFilter === 'guilds'
      ? 'None of your guilds are currently hosting a chat room. Open Pessenger to make sure your guild is hosting.'
      : 'No servers found on the LAN. Host one!'}</td></tr>`;
    return;
  }
  tbody.innerHTML = '';
  for (const s of servers) {
    const guild = _myGuilds.find(g => g.name.toLowerCase() === (s.name || '').toLowerCase() || g.id === s.guild_id);
    const tr = document.createElement('tr');
    tr.innerHTML = `
      <td><b style="${guild ? 'color:'+(guild.color||'#1F70CC') : ''}">${escapeHtml(s.name)}</b>${guild ? ' <span class="server-guild-pill" style="border-color:'+(guild.color||'#1F70CC')+'; color:'+(guild.color||'#1F70CC')+'">guild</span>' : ''}</td>
      <td>${escapeHtml(s.host)}</td>
      <td>${s.ip}:${s.port}</td>
      <td>${s.users || 0}</td>
      <td><button class="btn tiny primary">Enter &#8594;</button></td>
    `;
    tr.querySelector('button').onclick = () => joinServer(s);
    tbody.appendChild(tr);
  }
}

function joinServer(s) {
  if (!currentUser) return;
  const params = new URLSearchParams({
    ip: s.ip, port: s.port, name: s.name,
    user: currentUser.username,
    bio: currentUser.bio || '',
    avatar: currentUser.avatar || '',
    role: currentUser.role || 'user',
    status: currentUser.status || 'online',
  });
  // Pass password too if dev, so dev console in chat can work for non-host commands too
  if (currentUser.role === 'dev' && currentPassword) {
    sessionStorage.setItem('kluxDevPwd', currentPassword);
  }
  // Flag so beforeunload doesn't sign us out — we want the chat tab to
  // pick up the heartbeat seamlessly.
  window._kluxNavigatingToChat = true;
  window.location.href = '/chat.html?' + params.toString();
}

// Bulletproof modal show: detach from current parent, append to body, force
// inline z-index, restart pop animation. Guarantees the modal renders above
// any stacking-context shenanigans.
function showModal(id) {
  const m = el(id);
  if (!m) return;
  document.body.appendChild(m);
  m.style.display = 'flex';
  m.style.zIndex = '99999';
  const inner = m.querySelector('.window');
  if (inner) { inner.style.animation = 'none'; void inner.offsetWidth; inner.style.animation = ''; }
}
function hideModal(id) { const m = el(id); if (m) m.style.display = 'none'; }

// ---- hosting ----
function showHostDialog() {
  el('host-name').value = currentUser ? (currentUser.username + "'s Server") : 'My Server';
  setMsg('host-msg', '');
  showModal('host-dialog');
}
function closeHostDialog() { hideModal('host-dialog'); }

function toggleAdvancedHost() {
  const box = el('host-advanced');
  const arrow = el('adv-arrow');
  const open = box.style.display === 'none';
  box.style.display = open ? '' : 'none';
  if (arrow) arrow.innerHTML = open ? '&#9660;' : '&#9654;';
}

async function doHost() {
  const name = el('host-name').value.trim();
  if (!name) { setMsg('host-msg', 'Enter a server name'); return; }
  const port = parseInt(el('host-port') ? el('host-port').value : '4000', 10) || 4000;
  const hierarchyEl = el('host-hierarchy-enabled');
  const enableHierarchy = !!(hierarchyEl && hierarchyEl.checked);
  const r = await fetch('/api/host', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name, host: currentUser ? currentUser.username : 'anonymous', port,
                          enableHierarchy })
  });
  const data = await r.json();
  if (!r.ok) { setMsg('host-msg', data.error || 'Failed to host'); return; }
  setMsg('host-msg', `Hosting on ${data.ip}:${data.port}`, true);
  closeHostDialog();
  refreshHostStatus();
  refreshServers();
}

async function stopHosting() {
  await fetch('/api/stop-host', { method: 'POST' });
  refreshHostStatus();
  refreshServers();
}

async function refreshHostStatus() {
  try {
    const r = await fetch('/api/host-status');
    const data = await r.json();
    el('hosting-indicator').style.display = data.hosting ? '' : 'none';
    el('stop-host-btn').style.display = data.hosting ? '' : 'none';
  } catch (e) {}
}

// ---- profile ----
function showProfile() {
  if (!currentUser) return;
  el('profile-username').textContent = currentUser.username;
  el('profile-bio').value = currentUser.bio || '';
  el('profile-avatar').src = currentUser.avatar || defaultAvatar(currentUser.username);
  setMsg('profile-msg', '');
  const sc = el('sparkle-cursor');
  if (sc) sc.checked = _sparklesOn;
  const fp = el('profile-flag-preview');
  if (fp && typeof kluxFlagFromCode === 'function') {
    fp.innerHTML = kluxFlagFromCode(currentUser.flag);
  }
  showModal('profile-dialog');
}

// ===== Flag picker =====
function openFlagDialog() {
  showModal('flag-dialog');
  el('flag-search').value = '';
  paintFlagList('');
  setTimeout(() => el('flag-search').focus(), 50);
}
function closeFlagDialog() { hideModal('flag-dialog'); }
function filterFlags() { paintFlagList((el('flag-search').value || '').toLowerCase()); }
function paintFlagList(q) {
  const c = el('flag-list');
  const list = (typeof KLUX_COUNTRIES === 'undefined' ? [] : KLUX_COUNTRIES);
  const filtered = list.filter(([code, name]) =>
    !q || code.toLowerCase().includes(q) || name.toLowerCase().includes(q));
  c.innerHTML = filtered.map(([code, name]) =>
    `<button class="flag-row" onclick="pickFlag('${code}')">
       <span class="flag-emoji">${kluxFlagFromCode(code)}</span>
       <span class="flag-name">${escapeHtml(name)}</span>
       <span class="flag-code">${code}</span>
     </button>`).join('');
}
async function pickFlag(code) {
  if (!currentUser) return;
  closeFlagDialog();
  try {
    const r = await fetch('/api/profile/flag', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: currentUser.username, flag: code === 'AQ' ? '' : code })
    });
    const d = await r.json();
    if (!r.ok) { setMsg('profile-msg', d.error || 'Failed'); return; }
    saveSession(d.user);
    if (el('profile-flag-preview')) el('profile-flag-preview').innerHTML = kluxFlagFromCode(d.user.flag);
    setMsg('profile-msg', 'Flag set: ' + d.user.flag, true);
    paintUserStrip();
  } catch (e) { setMsg('profile-msg', 'Network: ' + e.message); }
}
function closeProfile() { hideModal('profile-dialog'); }

async function saveBio() {
  const bio = el('profile-bio').value.trim();
  const r = await fetch('/api/profile/bio', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: currentUser.username, bio })
  });
  const data = await r.json();
  if (!r.ok) { setMsg('profile-msg', data.error || 'Failed'); return; }
  saveSession(data.user);
  paintUserStrip();
  setMsg('profile-msg', 'Saved!', true);
}

// ===== Launcher: friend requests dialog =====
async function refreshLauncherFriendsUi() {
  // Pull fresh account info
  try {
    const r = await fetch('/api/me?username=' + encodeURIComponent(currentUser.username));
    if (r.ok) {
      const d = await r.json();
      if (d && d.user) {
        currentUser = { ...currentUser, ...d.user };
        localStorage.setItem('kluxUser', JSON.stringify(currentUser));
        paintUserStrip();
      }
    }
  } catch (e) {}
  const pending = currentUser.friendRequestsIn || [];
  const lp = el('lf-pending');
  lp.innerHTML = '';
  if (!pending.length) lp.innerHTML = '<div class="subtle">(no pending requests)</div>';
  else {
    for (const r of pending) {
      const div = document.createElement('div');
      div.className = 'friend-pending-row';
      div.innerHTML = `
        <span class="friend-envelope">&#9993;</span>
        <b>${escapeHtml(r.from)}</b> wants to be your friend
        <div style="flex:1"></div>
        <button class="btn small aero-accept" onclick="launcherAcceptFriend('${escapeAttr(r.from)}')">&#10003; Accept</button>
        <button class="btn small aero-decline" onclick="launcherDeclineFriend('${escapeAttr(r.from)}')">&#10005; Decline</button>`;
      lp.appendChild(div);
    }
  }
  const friends = currentUser.friends || [];
  const lf = el('lf-friends');
  lf.innerHTML = '';
  if (!friends.length) lf.innerHTML = '<div class="subtle">(no friends yet)</div>';
  else {
    for (const f of friends) {
      const div = document.createElement('div');
      div.className = 'friend-row';
      div.innerHTML = `<b>${escapeHtml(f)}</b><div style="flex:1"></div><button class="btn tiny" onclick="launcherRemoveFriend('${escapeAttr(f)}')">Remove</button>`;
      lf.appendChild(div);
    }
  }
}
function escapeAttr(s) { return String(s).replace(/'/g, '&#39;').replace(/"/g, '&quot;'); }

function openLauncherFriends()  { showModal('launcher-friends-dialog'); refreshLauncherFriendsUi(); }
function closeLauncherFriends() { hideModal('launcher-friends-dialog'); }
async function launcherAcceptFriend(from)  { await launcherFriendCall('accept',  from); }
async function launcherDeclineFriend(from) { await launcherFriendCall('decline', from); }
async function launcherRemoveFriend(other) { await launcherFriendCall('remove',  other); }
async function launcherFriendCall(action, other) {
  const r = await fetch('/api/friend/' + action, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ me: currentUser.username, other })
  });
  const d = await r.json().catch(() => ({}));
  if (r.ok && d.user) {
    currentUser = { ...currentUser, ...d.user };
    localStorage.setItem('kluxUser', JSON.stringify(currentUser));
    paintUserStrip();
  }
  el('lf-msg').textContent = r.ok ? `friend ${action} ok` : (d.error || 'failed');
  refreshLauncherFriendsUi();
}

async function uploadAvatar() {
  const file = el('avatar-file').files[0];
  if (!file) return;
  if (file.size > 5_000_000) {
    setMsg('profile-msg', 'File too large (max 5 MB)');
    return;
  }
  const fr = new FileReader();
  fr.onload = async () => {
    const r = await fetch('/api/profile/avatar', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: currentUser.username, avatarData: fr.result })
    });
    const data = await r.json();
    if (!r.ok) { setMsg('profile-msg', data.error || 'Failed'); return; }
    saveSession(data.user);
    el('profile-avatar').src = data.avatar;
    paintUserStrip();
    setMsg('profile-msg', 'Picture uploaded!', true);
  };
  fr.readAsDataURL(file);
}

// ---- status ----
async function changeStatus(status) {
  if (!currentUser) return;
  const r = await fetch('/api/status', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: currentUser.username, status })
  });
  const data = await r.json();
  if (r.ok && data.user) {
    saveSession(data.user);
    paintUserStrip();
  }
}

// ---- DEV debug console ----
function openDebugConsole() {
  if (!currentUser || currentUser.role !== 'dev') return;
  showModal('debug-dialog');
  debugWrite('Klux Dev Console - launcher mode', 'info');
  debugWrite('Type "help" for available commands. "clear" to clear.', 'info');
  setTimeout(() => el('debug-input').focus(), 50);
}
function closeDebugConsole() { hideModal('debug-dialog'); }

function debugWrite(text, cls) {
  const out = el('debug-out');
  const span = document.createElement('span');
  if (cls) span.className = cls;
  span.textContent = text + '\n';
  out.appendChild(span);
  out.scrollTop = out.scrollHeight;
}

async function onDebugKey(ev) {
  if (ev.key !== 'Enter') return;
  const input = el('debug-input');
  const raw = input.value.trim();
  if (!raw) return;
  input.value = '';
  debugWrite('> ' + raw, 'you');
  await runDebugCommand(raw);
}

async function runDebugCommand(raw) {
  const parts = raw.split(/\s+/);
  const cmd = parts[0].toLowerCase();
  const args = parts.slice(1);

  if (cmd === 'clear') { el('debug-out').innerHTML = ''; return; }
  if (cmd === 'help') {
    debugWrite('Launcher debug commands:', 'info');
    debugWrite('  help                - show this help');
    debugWrite('  clear               - clear console');
    debugWrite('  syntaxcheck         - parse app.py');
    debugWrite('  debug               - dump runtime info');
    debugWrite('  giphy-key <key>     - set Giphy API key for the whole LAN (once)');
    debugWrite('(Run ban / kick / mute / mod / impersonate from within a chat room.)', 'info');
    return;
  }
  if (cmd === 'syntaxcheck') {
    const r = await devApi('/api/debug/syntaxcheck');
    if (!r) return;
    debugWrite(r.output || '(no output)', r.ok ? 'ok' : 'err');
    return;
  }
  if (cmd === 'debug') {
    const r = await devApi('/api/debug/info');
    if (!r) return;
    debugWrite(r.output || '(no output)', 'ok');
    return;
  }
  if (cmd === 'giphy-key') {
    // "giphy-key show" reports whether the launcher currently has a saved
    // key on disk — quick verification that persistence is working.
    if (args[0] === 'show' || args[0] === 'status') {
      try {
        const r = await fetch('/api/giphy/has-key');
        const d = await r.json();
        debugWrite(d.has_key
          ? 'OK: Giphy key IS saved on this device (data/giphy_config.json).'
          : 'No Giphy key saved yet — run "giphy-key <yourkey>" first.',
          d.has_key ? 'ok' : 'err');
      } catch (e) { debugWrite('Network error: ' + e.message, 'err'); }
      return;
    }
    const key = args.join(' ').trim();
    if (!key) { debugWrite('Usage: giphy-key <your-giphy-api-key>', 'err'); return; }
    if (!currentUser || currentUser.role !== 'dev') {
      debugWrite('Only the developer (Avrillen) can do this.', 'err'); return;
    }
    if (!currentToken) {
      debugWrite('No active session — sign out and sign in again.', 'err'); return;
    }
    try {
      const body = { username: currentUser.username, token: currentToken, api_key: key };
      if (currentPassword) body.password = currentPassword;
      const r = await fetch('/api/giphy/set-key', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body)
      });
      const d = await r.json();
      if (!r.ok) { debugWrite('Error: ' + (d.error || r.status), 'err'); return; }
      debugWrite('Giphy key saved & broadcast over LAN. Everyone can now use Giphy without setup.', 'ok');
    } catch (e) { debugWrite('Network: ' + e.message, 'err'); }
    return;
  }
  debugWrite(`Unknown command: ${cmd}. Try "help".`, 'err');
}

async function devApi(path) {
  if (!currentUser || currentUser.role !== 'dev') {
    debugWrite('Only the developer (Avrillen) can run this.', 'err');
    return null;
  }
  if (!currentToken) {
    debugWrite('No session token — sign out and sign back in.', 'err');
    return null;
  }
  try {
    // Send both — token (preferred) AND password if it happens to be in
    // memory from this session. Server accepts either.
    const body = { username: currentUser.username, token: currentToken };
    if (currentPassword) body.password = currentPassword;
    const r = await fetch(path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    });
    const data = await r.json();
    if (!r.ok) { debugWrite('Error: ' + (data.error || r.status), 'err'); return null; }
    return data;
  } catch (e) {
    debugWrite('Network error: ' + e.message, 'err');
    return null;
  }
}

// Ctrl+` opens debug console for dev
window.addEventListener('keydown', (ev) => {
  if (ev.ctrlKey && (ev.key === '`' || ev.key === '~')) {
    if (currentUser && currentUser.role === 'dev') openDebugConsole();
  }
});

// ============================================================
// DM / INBOX
// ============================================================
let _mail = { inbox: [], sent: [] };
let _mailTab = 'inbox';

function openMail() {
  if (!currentUser || !currentToken) return;
  showModal('mail-dialog');
  refreshMail();
}
function closeMail() { hideModal('mail-dialog'); }

function switchMailTab(t) {
  _mailTab = t;
  document.querySelectorAll('.mail-tab').forEach(x => x.classList.toggle('active', x.id === ('mt-' + t)));
  paintMailList();
}

async function refreshMail() {
  try {
    const r = await fetch('/api/dm/list', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ me: currentUser.username, token: currentToken })
    });
    if (!r.ok) return;
    const d = await r.json();
    _mail = { inbox: d.inbox || [], sent: d.sent || [] };
    paintMailList();
  } catch (e) {}
}

function paintMailList() {
  const c = el('mail-list');
  const list = _mailTab === 'inbox' ? _mail.inbox : _mail.sent;
  if (!list.length) {
    c.innerHTML = `<div class="subtle" style="padding:16px; text-align:center">No messages.</div>`;
    return;
  }
  c.innerHTML = list.map(m => {
    const other = _mailTab === 'inbox' ? m.from : m.to;
    const unread = (_mailTab === 'inbox' && !m.read) ? ' unread' : '';
    const ts = new Date(m.ts * 1000).toLocaleString();
    return `<div class="mail-row${unread}" onclick="openMailMessage('${escapeAttr(m.id)}')">
      <div class="mail-row-from">${_mailTab === 'inbox' ? '&#8676;' : '&#8677;'} ${escapeHtml(other)}</div>
      <div class="mail-row-subject">${escapeHtml(m.subject || '(no subject)')}</div>
      <div class="mail-row-ts">${escapeHtml(ts)}</div>
    </div>`;
  }).join('');
}

async function openMailMessage(id) {
  const list = _mailTab === 'inbox' ? _mail.inbox : _mail.sent;
  const m = list.find(x => x.id === id);
  if (!m) return;
  const c = el('mail-detail');
  const other = _mailTab === 'inbox' ? m.from : m.to;
  const ts = new Date(m.ts * 1000).toLocaleString();
  c.innerHTML = `
    <div class="mail-detail-header">
      <div><b>${_mailTab === 'inbox' ? 'From' : 'To'}:</b> <span class="klux-name-clickable" style="cursor:pointer;text-decoration:underline" onclick="KluxProfile && KluxProfile.open('${escapeAttr(other)}')">${escapeHtml(other)}</span></div>
      <div><b>Subject:</b> ${escapeHtml(m.subject || '(no subject)')}</div>
      <div class="subtle">${escapeHtml(ts)}</div>
      <div class="btn-row" style="margin-top:8px">
        ${_mailTab === 'inbox' ? `<button class="btn small primary" onclick="composeReply('${escapeAttr(m.from)}', ${JSON.stringify(m.subject || '').replace(/"/g,'&quot;')})">&#10148; Reply</button>` : ''}
        <button class="btn small danger" onclick="deleteMail('${escapeAttr(m.id)}')">&#128465; Delete</button>
      </div>
    </div>
    <div class="mail-detail-body">${m.body_html || ''}</div>
  `;
  // Mark read on the server
  if (_mailTab === 'inbox' && !m.read) {
    m.read = true;
    paintMailList();
    try {
      await fetch('/api/dm/read', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ me: currentUser.username, token: currentToken, id })
      });
      // Refresh heartbeat badge soon
      heartbeat();
    } catch (e) {}
  }
}

async function deleteMail(id) {
  if (!confirm('Delete this message?')) return;
  await fetch('/api/dm/delete', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ me: currentUser.username, token: currentToken, id, folder: _mailTab })
  });
  el('mail-detail').innerHTML = '<div class="subtle" style="padding:20px; text-align:center">Deleted.</div>';
  refreshMail();
}

// ----- Compose -----
function openCompose(to, subject) {
  showModal('compose-dialog');
  el('cm-to').value = to || '';
  el('cm-subject').value = subject || '';
  el('cm-body').innerHTML = '';
  el('cm-msg').textContent = '';
}
function closeCompose() { hideModal('compose-dialog'); }
function composeReply(to, subject) {
  closeMail();
  const subj = (subject && subject.toLowerCase().startsWith('re:')) ? subject : 'Re: ' + (subject || '');
  openCompose(to, subj);
}

function rtCmd(cmd, value) {
  el('cm-body').focus();
  try { document.execCommand(cmd, false, value); } catch (e) {}
}

function onComposeToInput() {
  const v = el('cm-to').value.trim().toLowerCase();
  const c = el('cm-to-suggest');
  if (!v) { c.style.display = 'none'; return; }
  // Suggest from saved logins + friends
  const saved = getSavedLogins();
  const friends = (currentUser && currentUser.friends) || [];
  const candidates = [...new Set([...saved, ...friends])]
    .filter(u => u.toLowerCase() !== currentUser.username.toLowerCase()
              && u.toLowerCase().startsWith(v))
    .slice(0, 6);
  if (!candidates.length) { c.style.display = 'none'; return; }
  c.style.display = '';
  c.innerHTML = candidates.map(u =>
    `<div class="mention-suggest-row" onmousedown="event.preventDefault(); el('cm-to').value='${escapeAttr(u)}'; el('cm-to-suggest').style.display='none'; el('cm-subject').focus()">
       <span>&#9786; ${escapeHtml(u)}</span>
     </div>`).join('');
}

async function sendCompose() {
  const to = el('cm-to').value.trim();
  const subject = el('cm-subject').value.trim();
  const body_html = el('cm-body').innerHTML.trim();
  if (!to) { el('cm-msg').textContent = 'Recipient required'; return; }
  if (!body_html) { el('cm-msg').textContent = 'Message body is empty'; return; }
  el('cm-msg').textContent = 'Sending…';
  try {
    const r = await fetch('/api/dm/send', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ me: currentUser.username, token: currentToken, to, subject, body_html })
    });
    const d = await r.json();
    if (!r.ok) { el('cm-msg').textContent = d.error || 'Send failed'; return; }
    el('cm-msg').textContent = 'Sent.';
    setTimeout(() => { closeCompose(); refreshMail(); }, 600);
  } catch (e) { el('cm-msg').textContent = 'Network: ' + e.message; }
}

// ----- Compose: attach image -----
function composeAttachImage() {
  el('cm-image-file').click();
}
async function onComposeImagePicked() {
  const f = el('cm-image-file').files[0];
  if (!f) return;
  if (f.size > 10_000_000) { el('cm-msg').textContent = 'Image too large (max 10 MB)'; return; }
  el('cm-msg').textContent = 'Uploading image…';
  const dataUrl = await new Promise(res => {
    const fr = new FileReader();
    fr.onload = () => res(fr.result);
    fr.readAsDataURL(f);
  });
  try {
    const r = await fetch('/api/upload', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ me: currentUser.username, token: currentToken, kind: 'image', data: dataUrl })
    });
    const d = await r.json();
    if (!r.ok) { el('cm-msg').textContent = d.error || 'Upload failed'; return; }
    insertIntoEditor(`<img src="${d.url}" alt="" style="max-width:320px">`);
    el('cm-msg').textContent = '';
  } catch (e) { el('cm-msg').textContent = 'Network: ' + e.message; }
  el('cm-image-file').value = '';
}

function insertIntoEditor(html) {
  const editor = el('cm-body');
  if (window.KluxRichInsert) {
    window.KluxRichInsert.insertHTML(editor, html);
    return;
  }
  editor.focus();
  try { document.execCommand('insertHTML', false, html); }
  catch (e) { editor.innerHTML += html; }
}

// Wrap the current text selection in <span class="jiggle|dance|nausea-text">
// so each character keeps its own styling. Pure DOM op — no execCommand —
// so it works inside our contenteditable without surprising replacements.
function composeWrapClass(klass) {
  el('cm-body').focus();
  const sel = window.getSelection();
  if (!sel || sel.isCollapsed) {
    setMsg('cm-msg', 'Select some text first to apply ' + klass + '.');
    return;
  }
  const range = sel.getRangeAt(0);
  const span = document.createElement('span');
  span.className = klass;
  try {
    span.appendChild(range.extractContents());
    range.insertNode(span);
    sel.removeAllRanges();
    setMsg('cm-msg', '');
  } catch (e) {
    setMsg('cm-msg', 'Could not apply ' + klass + ': ' + e.message);
  }
}

// ----- Compose: attach Giphy -----
function composeAttachGiphy() {
  showModal('dm-giphy-dialog');
  el('dmgmsg').textContent = '';
  el('dmgres').innerHTML = '';
  el('dmgq').value = '';
  // Auto-load trending
  dmGiphyTrending();
}
function closeDmGiphy() { hideModal('dm-giphy-dialog'); }
async function dmGiphySearch() {
  const q = el('dmgq').value.trim();
  if (!q) return dmGiphyTrending();
  el('dmgmsg').textContent = 'Searching…';
  try {
    const r = await fetch(`/api/giphy/search?q=${encodeURIComponent(q)}&limit=24&rating=pg-13`);
    const d = await r.json();
    if (!r.ok || !d.data) { el('dmgmsg').textContent = 'Giphy error: ' + (d.error || d.message || r.status); return; }
    paintDmGiphy(d.data);
  } catch (e) { el('dmgmsg').textContent = 'Network: ' + e.message; }
}
async function dmGiphyTrending() {
  el('dmgmsg').textContent = 'Loading trending…';
  try {
    const r = await fetch('/api/giphy/trending?limit=24&rating=pg-13');
    const d = await r.json();
    if (!r.ok || !d.data) { el('dmgmsg').textContent = 'Giphy error: ' + (d.error || d.message || r.status); return; }
    paintDmGiphy(d.data);
  } catch (e) { el('dmgmsg').textContent = 'Network: ' + e.message; }
}
function paintDmGiphy(items) {
  el('dmgmsg').textContent = items.length + ' result(s) — click to insert';
  const c = el('dmgres');
  c.innerHTML = '';
  for (const it of items) {
    const url = (it.images && it.images.fixed_width && it.images.fixed_width.url) || it.url;
    const fullUrl = (it.images && it.images.original && it.images.original.url) || url;
    const im = document.createElement('img');
    im.src = url; im.className = 'giphy-thumb'; im.title = it.title || '';
    im.onclick = () => { insertIntoEditor(`<img src="${fullUrl}" alt="" style="max-width:300px">`); closeDmGiphy(); };
    c.appendChild(im);
  }
}

// ===== Icon detection (I7): swap emoji with custom sprites if files exist =====
let _icons = {};
(async () => {
  try {
    const r = await fetch('/api/icons');
    if (r.ok) _icons = (await r.json()).icons || {};
    applyLauncherIcons();
  } catch (e) {}
})();
function applyLauncherIcons() {
  if (_icons.envelope) {
    const ev = el('envelope-btn') && el('envelope-btn').querySelector('.env-icon');
    if (ev) ev.innerHTML = `<img src="${_icons.envelope}" alt="✉" class="sprite-icon">`;
  }
  if (_icons.logo) {
    document.querySelectorAll('.msn-logo').forEach(e => {
      e.innerHTML = `<img src="${_icons.logo}" alt="" style="width:100%; height:100%; border-radius:50%">`;
    });
  }
}

// ===== Visitor counter (G1) =====
(async () => {
  try {
    const r = await fetch('/api/visitor-count', { method: 'POST' });
    if (r.ok) {
      const d = await r.json();
      const e = el('visitor-count');
      if (e) e.textContent = String(d.count).padStart(7, '0');
    }
  } catch (e) {}
})();

// ===== Sparkle cursor (E6) =====
let _sparklesOn = localStorage.getItem('kluxSparkleCursor') === 'on';
function toggleSparkleCursor(on) {
  _sparklesOn = !!on;
  localStorage.setItem('kluxSparkleCursor', _sparklesOn ? 'on' : 'off');
}
let _lastSparkleAt = 0;
window.addEventListener('mousemove', (ev) => {
  if (!_sparklesOn) return;
  const now = performance.now();
  if (now - _lastSparkleAt < 40) return;  // throttle so we don't drown the DOM
  _lastSparkleAt = now;
  const s = document.createElement('div');
  s.className = 'sparkle';
  // Random tiny offset so the trail isn't a single line
  const dx = (Math.random() - 0.5) * 14;
  const dy = (Math.random() - 0.5) * 14;
  s.style.left = (ev.clientX + dx) + 'px';
  s.style.top  = (ev.clientY + dy) + 'px';
  // Random hue from the Y2K palette
  const hues = ['#FFD700', '#FF7AC6', '#7DBCFB', '#B6F0CC', '#FFFFFF'];
  s.style.setProperty('--sparkle-color', hues[Math.floor(Math.random() * hues.length)]);
  document.body.appendChild(s);
  setTimeout(() => s.remove(), 850);
});

// ----- start -----
loadSession();
paintSavedLogins();
if (currentUser && currentToken) {
  heartbeat().then(() => {
    if (currentUser) {
      startHeartbeat();
      enterLauncher();
    } else {
      show('screen-login');
      paintSavedLogins();
    }
  });
} else {
  show('screen-login');
}

el('login-password').addEventListener('keydown', e => { if (e.key === 'Enter') doLogin(); });
el('signup-bio').addEventListener('keydown', e => { if (e.key === 'Enter' && e.ctrlKey) doSignup(); });
