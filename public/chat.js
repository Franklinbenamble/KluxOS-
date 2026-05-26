// Chat client - HTTP long-polling + roles, status, privileges, hierarchy, custom roles
// When running inside a KluxOS window-iframe, hide our own window chrome so
// the OS-level window is the only frame shown.
if (window.parent !== window) document.documentElement.classList.add('in-os-window');
const params = new URLSearchParams(location.search);
const serverIp = params.get('ip');
const serverPort = params.get('port');
const serverName = params.get('name') || 'Chat Room';
const myUsername = params.get('user');
const myBio = params.get('bio') || '';
const myAvatarUrl = params.get('avatar') || '';
let myStatus = params.get('status') || 'online';

if (!serverIp || !serverPort || !myUsername) {
  alert('Missing parameters - returning to launcher');
  location.href = '/messenger.html';
}

const remoteBase = `http://${serverIp}:${serverPort}`;
document.getElementById('chat-title').textContent = `☣ ${serverName} (${serverIp}:${serverPort})`;

function el(id) { return document.getElementById(id); }
function setStatus(s) { el('status-line').textContent = s; }
function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, c => ({
    '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'
  }[c]));
}

function toggleMaximize(btn) {
  const win = btn.closest('.window');
  if (!win) return;
  const isMax = win.classList.toggle('maximized');
  btn.innerHTML = isMax ? '❐' : '□';
  btn.title = isMax ? 'Restore down' : 'Maximize';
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
    if (r2.ok) {
      const d2 = await r2.json();
      _sounds = (d2 && d2.sounds) || {};
    }
  } catch (e) {}
})();

function playSound(key) {
  const url = _sounds[key];
  if (!url) return;
  try {
    const a = new Audio(url);
    a.volume = 0.6;
    a.play().catch(() => {});  // ignored if browser blocks autoplay
  } catch (e) {}
}

// ===== Boot splash auto-dismiss =====
window.addEventListener('load', () => {
  setTimeout(() => {
    const s = document.getElementById('boot-splash');
    if (s) { s.classList.add('hide'); setTimeout(() => s.remove(), 600); }
  }, 1400);
});

// Ask for notification permission once, on the first real user gesture
window.addEventListener('click', () => { maybeAskToastPermission(); }, { once: true });

// ===== Desktop toast notifications =====
let _toastPermAsked = false;
async function maybeAskToastPermission() {
  if (!('Notification' in window)) return;
  if (Notification.permission !== 'default' || _toastPermAsked) return;
  _toastPermAsked = true;
  try { await Notification.requestPermission(); } catch (e) {}
}
function showDesktopToast(title, body) {
  if (document.visibilityState === 'visible' && document.hasFocus()) return;
  if (!('Notification' in window) || Notification.permission !== 'granted') return;
  try {
    const n = new Notification(title, {
      body: (body || '').slice(0, 140),
      icon: _defaultAvatarUrl || undefined,
      silent: false,
    });
    setTimeout(() => { try { n.close(); } catch (e) {} }, 5000);
  } catch (e) {}
}

function defaultAvatar(name) {
  if (_defaultAvatarUrl) return _defaultAvatarUrl;
  const letter = (name || '?').charAt(0).toUpperCase();
  const hue = ([...(name || '?')].reduce((a, c) => a + c.charCodeAt(0), 0) * 37) % 360;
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

function dotClassFor(user) {
  const status = user.status || 'online';
  if (status === 'invisible') return 'invisible';
  if (status === 'dnd') return 'dnd';
  if (status === 'idle') return 'idle';
  return 'online';
}

function roleSuffix(role) {
  if (role === 'dev') return ' <span class="role-tag dev">[DEV]</span>';
  if (role === 'mod') return ' <span class="role-tag mod">[MOD]</span>';
  if (role === 'owner') return ' <span class="role-tag owner">[OWNER]</span>';
  if (role === 'bot') return ' <span class="role-tag bot">[BOT]</span>';
  return '';
}

// When a user is owner AND dev/mod (e.g. dev inherited ownership), we want
// to show BOTH tags.
function rolesSuffixFor(u) {
  if (!u) return '';
  let s = roleSuffix(u.role);
  if (u.is_owner && u.role !== 'owner') {
    s += ' <span class="role-tag owner">[OWNER]</span>';
  }
  // Flag emoji (defaults to Antarctica if blank)
  if (typeof kluxFlagFromCode === 'function') {
    s += ` <span class="user-flag">${kluxFlagFromCode(u.flag)}</span>`;
  }
  // Pessenger guild affiliation — show [GuildName] in guild color
  const guild = guildForUser(u.username);
  if (guild) {
    const col = guild.color || '#1F70CC';
    s += ` <span class="guild-tag" style="color:${col}; border-color:${col}">${escapeHtml(guild.name)}</span>`;
  }
  return s;
}

// === Pessenger guild cache (refreshed every minute via /api/guild/list) ===
let _guildList = [];
async function refreshGuildList() {
  const u = (() => { try { return JSON.parse(localStorage.getItem('kluxUser') || 'null'); } catch (e) { return null; } })();
  const t = localStorage.getItem('kluxToken') || '';
  if (!u || !t) return;
  try {
    const r = await fetch('/api/guild/list', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ me: u.username, token: t })
    });
    if (r.ok) {
      const d = await r.json();
      _guildList = d.guilds || [];
    }
  } catch (e) {}
}
function guildForUser(username) {
  if (!username) return null;
  for (const g of _guildList) {
    if ((g.members || []).some(m => m.username.toLowerCase() === username.toLowerCase())) {
      return g;
    }
  }
  return null;
}
refreshGuildList();
setInterval(refreshGuildList, 60000);

function customRoleTagsHtml(roles) {
  if (!roles || !roles.length) return '';
  return roles.map(r => `<span class="custom-role-tag">${escapeHtml(r)}</span>`).join('');
}

async function avatarToDataUrl(url) {
  if (!url) return defaultAvatar(myUsername);
  try {
    const r = await fetch(url);
    if (!r.ok) throw 0;
    const blob = await r.blob();
    return await new Promise(res => {
      const fr = new FileReader();
      fr.onload = () => res(fr.result);
      fr.readAsDataURL(blob);
    });
  } catch (e) {
    return defaultAvatar(myUsername);
  }
}

// ===== state =====
let sessionId = null;
let cursor = 0;
let users = [];
let typingTimers = new Map();
let polling = false;
let alive = true;
let myRole = 'user';
let myAvatarData = '';
let myCurrentBio = myBio;
let roomOwner = null;
let hierarchyData = null;
let activeTab = 'buddies';
let hierarchyEnabled = false;  // server-driven flag from /join; off → hide Hierarchy tab + role tags
let selectedTargetUser = null;
let availableRoles = { room_roles: {}, global_roles: {} };
let myFriendData = { friends: [], friendRequestsIn: [], friendRequestsOut: [] };
let myBubbleTheme = localStorage.getItem('kluxBubbleTheme') || '';

// ===== Icon detection (I7) — replace emoji on toolbar / friend "+" / etc =====
let _icons = {};
(async () => {
  try {
    const r = await fetch('/api/icons');
    if (r.ok) _icons = (await r.json()).icons || {};
    applyChatIcons();
  } catch (e) {}
})();
function applyChatIcons() {
  const swap = (id, key) => {
    if (!_icons[key]) return;
    const node = el(id);
    if (!node) return;
    const span = node.querySelector('.tb-icon');
    if (span) span.innerHTML = `<img src="${_icons[key]}" alt="" class="sprite-icon">`;
  };
  swap('tb-theme', 'paint-brush');
  swap('tb-moderation', 'shield');
  swap('tb-friends', 'friends');
}

// Single-login enforcement: the launcher's heartbeat timer dies when we
// navigate here, so we keep the lock alive ourselves with the token left in
// localStorage by the launcher.
const _launcherToken = localStorage.getItem('kluxToken') || '';
let _chatHeartbeatTimer = null;
async function chatHeartbeat() {
  if (!_launcherToken || !myUsername) return;
  try {
    const r = await fetch('/api/heartbeat', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: myUsername, token: _launcherToken })
    });
    if (r.status === 401) {
      // Our slot was taken over by another sign-in elsewhere
      alert('Your account was signed in on another device — leaving this room.');
      alive = false; sessionId = null;
      if (_chatHeartbeatTimer) clearInterval(_chatHeartbeatTimer);
      location.href = '/messenger.html';
    }
  } catch (e) {}
}
chatHeartbeat();
_chatHeartbeatTimer = setInterval(chatHeartbeat, 10000);

async function refreshMyAccount() {
  try {
    const r = await fetch('/api/me?username=' + encodeURIComponent(myUsername));
    if (!r.ok) return;
    const d = await r.json();
    if (d && d.user) {
      myFriendData = {
        friends: d.user.friends || [],
        friendRequestsIn: d.user.friendRequestsIn || [],
        friendRequestsOut: d.user.friendRequestsOut || [],
      };
    }
  } catch (e) {}
}

// ===== join + poll =====
async function join() {
  myAvatarData = await avatarToDataUrl(myAvatarUrl);
  await refreshMyAccount();
  setStatus('Joining ' + remoteBase + '...');
  try {
    const r = await fetch(remoteBase + '/join', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        username: myUsername, bio: myCurrentBio, avatarData: myAvatarData,
        status: myStatus, bubble_theme: myBubbleTheme,
      })
    });
    if (!r.ok) {
      const errData = await r.json().catch(() => ({}));
      throw new Error(errData.error || ('HTTP ' + r.status));
    }
    const data = await r.json();
    sessionId = data.sessionId;
    cursor = data.cursor || 0;
    users = data.users || [];
    myRole = data.role || 'user';
    roomOwner = data.owner || null;
    hierarchyEnabled = !!data.enableHierarchy;
    updateHierarchyTabVisibility();
    renderUsers();
    el('messages').innerHTML = '';
    for (const m of (data.history || [])) renderMessage(m);
    scrollBottom();
    setStatus('Connected to ' + remoteBase);
    if (myRole === 'dev' || myRole === 'mod' || myRole === 'owner') {
      const b = el('chat-dev-btn');
      b.style.display = '';
      b.classList.toggle('dev-btn',  myRole === 'dev');
      b.classList.toggle('mod-btn',  myRole === 'mod');
      b.classList.toggle('host-btn', myRole === 'owner');
      if (myRole === 'dev')   b.textContent = 'DEV CONSOLE';
      else if (myRole === 'mod') b.textContent = 'MOD CONSOLE';
      else                       b.textContent = 'HOST CONSOLE';
    }
    // Owner, dev, mod can manage bots
    if (['owner', 'dev', 'mod'].includes(myRole)) {
      el('add-bot-btn').style.display = '';
    }
    // Toolbar role gating: regular users only see Friends.
    const isPower = ['owner', 'dev', 'mod'].includes(myRole);
    el('tb-theme').style.display      = isPower ? '' : 'none';
    el('tb-moderation').style.display = isPower ? '' : 'none';
    // Friends button is always visible
    // Apply existing room theme (if any) — owner can have set one before we joined
    if (data.theme) applyRoomTheme(data.theme);
    el('chat-status-select').value = myStatus;
    pollLoop();
  } catch (e) {
    setStatus('Failed to join: ' + e.message);
    el('messages').innerHTML = `<div class="msg-entry system"><div class="bubble">Could not join: ${escapeHtml(e.message)}</div></div>`;
  }
}

async function pollLoop() {
  if (polling || !alive || !sessionId) return;
  polling = true;
  while (alive && sessionId) {
    try {
      const r = await fetch(`${remoteBase}/poll?s=${encodeURIComponent(sessionId)}&since=${cursor}`);
      if (!r.ok) throw new Error('HTTP ' + r.status);
      const data = await r.json();
      if (typeof data.cursor === 'number') cursor = data.cursor;
      for (const ev of (data.events || [])) handleEvent(ev);
      setStatus('Connected to ' + remoteBase);
    } catch (e) {
      setStatus('Poll error (' + e.message + ') - reconnecting...');
      await new Promise(r => setTimeout(r, 2000));
    }
  }
  polling = false;
}

function handleEvent(ev) {
  if (ev.type === 'message') {
    renderMessage(ev); scrollBottom();
    // Bell + toast for messages from others (don't ping yourself or your own bots' replies you triggered)
    const fromMe = ev.user && ev.user.username === myUsername;
    if (!fromMe) {
      const mentionsMe = (ev.text || '').toLowerCase().includes('@' + myUsername.toLowerCase());
      playSound(mentionsMe ? 'mention' : 'message');
      showDesktopToast(
        (ev.user && ev.user.username) || 'Klux Chat',
        ev.text || (ev.media ? `[${ev.media.type}]` : '')
      );
    }
  }
  else if (ev.type === 'system') { renderSystem(ev); scrollBottom(); }
  else if (ev.type === 'userlist') {
    users = ev.users || [];
    renderUsers();
    refreshAvatarsInDom();
    if (selectedTargetUser) {
      const fresh = users.find(u => u.username.toLowerCase() === selectedTargetUser.username.toLowerCase());
      if (fresh) { selectedTargetUser = fresh; paintUserProfile(); }
    }
    if (activeTab === 'hierarchy') refreshHierarchy();
    const me = users.find(u => u.username === myUsername);
    if (me) {
      // Owner identity is sticky. If I joined this room as the host, never
      // let a userlist tick demote me — even when the server briefly returns
      // 'user' (which can happen on the first tick after a profile edit or
      // a minimize / refocus that triggered a quick re-resolve). This is the
      // root of the "I'm not the owner anymore after editing bio" bug.
      let nextRole = me.role || 'user';
      if (roomOwner && myUsername === roomOwner) nextRole = 'owner';
      if (nextRole !== myRole) {
        myRole = nextRole;
        const b = el('chat-dev-btn');
        if (b) {
          if (myRole === 'dev' || myRole === 'mod' || myRole === 'owner') {
            b.style.display = '';
            b.classList.toggle('dev-btn',  myRole === 'dev');
            b.classList.toggle('mod-btn',  myRole === 'mod');
            b.classList.toggle('host-btn', myRole === 'owner');
            b.textContent = (myRole === 'dev')   ? 'DEV CONSOLE'
                          : (myRole === 'mod')   ? 'MOD CONSOLE'
                          :                        'HOST CONSOLE';
          } else {
            b.style.display = 'none';
          }
        }
      }
    }
  }
  else if (ev.type === 'typing') {
    if (ev.username === myUsername) return;
    el('typing-name').textContent = `${ev.username} is typing`;
    el('typing-dots').style.display = 'inline-block';
    clearTimeout(typingTimers.get(ev.username));
    typingTimers.set(ev.username, setTimeout(() => {
      el('typing-name').textContent = '';
      el('typing-dots').style.display = 'none';
    }, 1500));
  }
  else if (ev.type === 'force-disconnect') {
    if (ev.username && ev.username.toLowerCase() === myUsername.toLowerCase()) {
      alive = false; sessionId = null;
      alert('You were removed from this server.');
      location.href = '/messenger.html';
    }
  }
  else if (ev.type === 'signal') {
    if (ev.target && ev.target.toLowerCase() === myUsername.toLowerCase()) {
      handleSignal(ev);
    }
  }
  else if (ev.type === 'theme') {
    applyRoomTheme(ev.theme || {});
  }
}


// ===== Sidebar tabs =====
function switchTab(tab) {
  if (tab === 'hierarchy' && !hierarchyEnabled) return;
  activeTab = tab;
  document.querySelectorAll('.sidebar-tab').forEach(t => t.classList.toggle('active', t.dataset.tab === tab));
  el('pane-buddies').classList.toggle('active', tab === 'buddies');
  el('pane-hierarchy').classList.toggle('active', tab === 'hierarchy');
  if (tab === 'hierarchy') refreshHierarchy();
}

function updateHierarchyTabVisibility() {
  const tabBtn = document.querySelector('.sidebar-tab[data-tab="hierarchy"]');
  const pane = el('pane-hierarchy');
  if (!hierarchyEnabled) {
    if (tabBtn) tabBtn.style.display = 'none';
    if (pane) pane.classList.remove('active');
    if (activeTab === 'hierarchy') switchTab('buddies');
  } else {
    if (tabBtn) tabBtn.style.display = '';
  }
}

async function refreshHierarchy() {
  if (!hierarchyEnabled) return;
  try {
    const r = await fetch(remoteBase + '/hierarchy');
    if (!r.ok) return;
    hierarchyData = await r.json();
    renderHierarchy();
  } catch (e) {}
}

function renderHierarchy() {
  const c = el('hierarchy-view');
  if (!hierarchyData) { c.innerHTML = '<div class="subtle" style="padding:8px">Loading...</div>'; return; }
  // NEW order: dev > mod > owner > privileged > user
  const order = ['dev', 'mod', 'owner', 'privileged', 'user'];
  const titles = {
    dev: '✦ Developer (top)',
    mod: '✺ Moderators (global)',
    owner: '★ Owner (this room)',
    privileged: '★ Privileged',
    user: '· Users'
  };
  let html = '';
  for (const role of order) {
    const list = (hierarchyData.buckets && hierarchyData.buckets[role]) || [];
    if (!list.length) continue;
    html += `<div class="hierarchy-section ${role}"><h4>${titles[role]}</h4>`;
    for (const u of list) {
      const av = u.avatar || defaultAvatar(u.username);
      const tag = rolesSuffixFor(u);
      const customs = (u.customRoles && u.customRoles.length) ? ` ${customRoleTagsHtml(u.customRoles)}` : '';
      const priv = (u.privileges || []).length ? ` <span class="user-priv">[${u.privileges.join(' + ')}]</span>` : '';
      html += `<div class="hierarchy-entry"><img src="${av}"><span class="role-name role-${role}">${escapeHtml(u.username)}</span>${tag}${customs}${priv}</div>`;
    }
    html += '</div>';
  }
  if (!html) html = '<div class="subtle" style="padding:8px">No users yet.</div>';
  c.innerHTML = html;
}

function renderUsers() {
  const c = el('userlist');
  c.innerHTML = '';
  const myFriends = (myFriendData.friends || []).map(s => s.toLowerCase());
  const mySent    = (myFriendData.friendRequestsOut || []).map(s => s.toLowerCase());
  for (const u of users) {
    const role = u.role || 'user';
    const row = document.createElement('div');
    row.className = 'user-entry';
    const privText = (hierarchyEnabled && u.privileges && u.privileges.length)
      ? `<div class="user-priv">[Can ${u.privileges.join(' + ')}]</div>` : '';
    const customText = (hierarchyEnabled && u.customRoles && u.customRoles.length)
      ? `<div class="custom-role-row">${customRoleTagsHtml(u.customRoles)}</div>` : '';
    // Friend button visibility
    let friendBtnHtml = '';
    if (u.username !== myUsername && u.role !== 'bot') {
      const lo = u.username.toLowerCase();
      if (myFriends.includes(lo))         friendBtnHtml = `<span class="friend-status" title="Already friends">✓</span>`;
      else if (mySent.includes(lo))       friendBtnHtml = `<span class="friend-status pending" title="Request sent">⏳</span>`;
      else {
        const plusInner = _icons.plus ? `<img src="${_icons.plus}" class="sprite-icon-sm" alt="+">` : '+';
        friendBtnHtml = `<button class="friend-add-btn" title="Send friend request" onclick="event.stopPropagation(); sendFriendRequest('${escapeAttr(u.username)}')">${plusInner}</button>`;
      }
    }
    row.innerHTML = `
      <img src="${u.avatar || defaultAvatar(u.username)}" alt="">
      <div style="flex:1; min-width:0">
        <div><span class="status-dot ${dotClassFor(u)}"></span><span class="uname role-name role-${role}">${escapeHtml(u.username)}</span>${rolesSuffixFor(u)}</div>
        <div class="ubio">${escapeHtml((u.bio || '').slice(0, 30))}</div>
        ${customText}
        ${privText}
      </div>
      ${friendBtnHtml}`;
    row.onclick = () => openUserProfile(u);
    c.appendChild(row);
  }
}

function renderMessage(m) {
  const wrap = document.createElement('div');
  const sender = m.user || {};
  const isSelf = sender.username === myUsername;
  wrap.className = 'msg-entry' + (isSelf ? ' self' : '');
  const time = new Date(m.ts).toLocaleTimeString();
  // Avatar: prefer the *current* avatar from the live userlist so it updates
  // retroactively when someone changes their profile pic.
  const currentUser = users.find(u => u.username === sender.username);
  const liveAvatar = currentUser && currentUser.avatar ? currentUser.avatar
                    : (sender.avatar || defaultAvatar(sender.username || '?'));
  const role = sender.role || 'user';
  const bubbleTheme = sender.bubble_theme || '';
  let mediaHtml = '';
  if (m.image) mediaHtml += `<img class="attachment" src="${m.image}">`;
  const media = m.media;
  if (media && media.url) {
    const sz = typeof media.size === 'number' ? media.size : 0;
    const heavy = sz >= 10 * 1024 * 1024;
    if (media.type === 'video') {
      if (heavy) {
        mediaHtml += renderDownloadCard(media.url, '🎥 Video', sz);
      } else {
        mediaHtml += `<video class="attachment video-attachment" src="${escapeAttrUrl(media.url)}" controls preload="metadata"></video>`;
      }
    } else if (media.type === 'audio') {
      mediaHtml += renderAudioPlayer(media.url);
    } else if (media.type === 'gif' || media.type === 'image') {
      if (heavy) {
        mediaHtml += renderDownloadCard(media.url, media.type === 'gif' ? '🎞️ GIF' : '🖼️ Image', sz);
      } else {
        mediaHtml += `<img class="attachment" src="${escapeAttrUrl(media.url)}" loading="lazy">`;
      }
    }
  }
  const bubbleClass = 'bubble' + (bubbleTheme ? ` bubble-theme-${bubbleTheme}` : '');
  wrap.innerHTML = `
    <img class="avatar" src="${liveAvatar}" data-user="${escapeAttr(sender.username || '')}">
    <div class="${bubbleClass}">
      <div class="meta"><span class="role-name role-${role}">${escapeHtml(sender.username || '?')}</span>${rolesSuffixFor(sender)}<span class="ts">${time}</span></div>
      <div class="text">${m.body_html ? m.body_html : formatMessageText(m.text || '')}</div>
      ${mediaHtml}
    </div>`;
  el('messages').appendChild(wrap);
}

// Render @mentions as colored spans. URLs and HTML are still escaped first.
function formatMessageText(text) {
  let html = escapeHtml(text);
  html = html.replace(/@([A-Za-z0-9_-]{1,32})/g, (m, name) => {
    const lower = name.toLowerCase();
    const isMe  = lower === myUsername.toLowerCase();
    const known = users.some(u => u.username.toLowerCase() === lower);
    const cls = isMe ? 'mention mention-self' : (known ? 'mention' : 'mention mention-unknown');
    return `<span class="${cls}">@${escapeHtml(name)}</span>`;
  });
  return html;
}

// Retro-actively replace avatar imgs in already-rendered messages when the
// userlist event reports new avatar data.
function refreshAvatarsInDom() {
  const byName = new Map();
  for (const u of users) byName.set(u.username, u.avatar || defaultAvatar(u.username));
  document.querySelectorAll('.msg-entry img.avatar[data-user]').forEach(img => {
    const u = img.getAttribute('data-user');
    if (byName.has(u)) img.src = byName.get(u);
  });
  // Also user-strip avatar in the chat composer area (the small one)
}

function renderAudioPlayer(url) {
  // Voice/audio attachment with playback speed buttons
  const sid = 'audio-' + Math.random().toString(36).slice(2, 9);
  return `<div class="audio-attachment">
    <audio id="${sid}" controls preload="metadata" src="${escapeAttrUrl(url)}"></audio>
    <div class="audio-speed">
      <span>speed:</span>
      <button onclick="setAudioRate('${sid}', 1)">1×</button>
      <button onclick="setAudioRate('${sid}', 1.5)">1.5×</button>
      <button onclick="setAudioRate('${sid}', 2)">2×</button>
      <button onclick="setAudioRate('${sid}', 3)">3×</button>
    </div>
  </div>`;
}
function renderDownloadCard(url, label, sizeBytes) {
  const mb = (sizeBytes / 1024 / 1024).toFixed(1);
  return `<a class="download-card" href="${escapeAttrUrl(url)}" download target="_blank" rel="noopener">
    <span class="dl-icon">&#128229;</span>
    <span class="dl-body">
      <span class="dl-title">${escapeHtml(label)}</span>
      <span class="dl-meta">${mb} MB · click to download</span>
    </span>
  </a>`;
}

function setAudioRate(id, r) {
  const a = document.getElementById(id);
  if (a) {
    a.playbackRate = r;
    // Visual highlight
    const row = a.parentElement;
    if (row) row.querySelectorAll('.audio-speed button').forEach(b => {
      b.classList.toggle('active', parseFloat(b.textContent) === r);
    });
  }
}

function escapeAttrUrl(u) {
  return String(u).replace(/"/g, '%22').replace(/'/g, '%27');
}

function renderSystem(ev) {
  // Accept either raw text (legacy) OR a full event object with kind/role/username
  const wrap = document.createElement('div');
  wrap.className = 'msg-entry system';
  let cls = 'sys-plain';
  let text = '';
  if (typeof ev === 'string') {
    text = ev;
  } else {
    const kind = ev.kind || 'plain';
    const role = ev.role || 'user';
    const u = ev.username || '';
    // Color overrides:
    // - role=mod → ALWAYS purple (overrides green/purple/orange)
    // - role=dev → already suppressed server-side (won't reach us)
    // - kind=join → green
    // - kind=leave → purple
    // - kind=afk  → orange
    // - kind=back → orange-ish (lighter)
    if (role === 'mod') cls = 'sys-mod';
    else if (kind === 'join') cls = 'sys-join';
    else if (kind === 'leave') cls = 'sys-leave';
    else if (kind === 'afk') cls = 'sys-afk';
    else if (kind === 'back') cls = 'sys-back';
    text = ev.text || '';
  }
  wrap.innerHTML = `<div class="bubble ${cls}">- ${escapeHtml(text)} -</div>`;
  el('messages').appendChild(wrap);
}

function scrollBottom() {
  const m = el('messages');
  m.scrollTop = m.scrollHeight;
}

async function sendMessage() {
  const input = el('msg-input');
  // msg-input is now a contenteditable div. Read both:
  //   text — fallback for clients that can't render HTML messages
  //   body_html — full rich payload (font, color, jiggle, dance, drunk…)
  const text = (input.textContent || '').trim();
  const body_html = (input.innerHTML || '').trim();
  if (!text || !sessionId) return;
  input.innerHTML = '';
  try {
    const r = await fetch(remoteBase + '/message', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ sessionId, text, body_html })
    });
    if (!r.ok) {
      const d = await r.json().catch(() => ({}));
      setStatus('Send failed: ' + (d.error || r.status));
    }
  } catch (e) { setStatus('Send failed: ' + e.message); }
}

// Rich-text composer helpers — same pattern as Tuning / FoxEmail / Messenger.
// Each character that gets a font / color / style is wrapped in its own span,
// so per-character formatting survives the round trip exactly as typed.
function chatRtCmd(cmd, value) {
  el('msg-input').focus();
  try { document.execCommand(cmd, false, value); } catch (e) {}
}
function chatWrapClass(klass) {
  el('msg-input').focus();
  const sel = window.getSelection();
  if (!sel || sel.isCollapsed) { setStatus('Select some text first.'); return; }
  const range = sel.getRangeAt(0);
  const span = document.createElement('span');
  span.className = klass;
  try {
    span.appendChild(range.extractContents());
    range.insertNode(span);
    sel.removeAllRanges();
  } catch (e) { setStatus('Could not apply ' + klass + ': ' + e.message); }
}

let lastTypingTs = 0;
function onMsgKey(ev) {
  // Mention autocomplete navigation
  if (_mentionOpen && (ev.key === 'ArrowDown' || ev.key === 'ArrowUp')) {
    ev.preventDefault();
    moveMentionCursor(ev.key === 'ArrowDown' ? 1 : -1);
    return;
  }
  if (_mentionOpen && (ev.key === 'Tab' || ev.key === 'Enter')) {
    ev.preventDefault();
    pickMentionSuggestion();
    return;
  }
  if (_mentionOpen && ev.key === 'Escape') {
    closeMentionSuggest();
    return;
  }
  // Enter sends; Shift+Enter inserts a real newline in the contenteditable.
  if (ev.key === 'Enter' && !ev.shiftKey) {
    ev.preventDefault();
    sendMessage();
    return;
  }
  const now = Date.now();
  if (now - lastTypingTs > 1000 && sessionId) {
    lastTypingTs = now;
    fetch(remoteBase + '/typing', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ sessionId })
    }).catch(() => {});
  }
}

// ----- @ mention autocomplete -----
let _mentionOpen = false;
let _mentionMatches = [];
let _mentionCursor = 0;

function onMsgInput(ev) {
  const input = el('msg-input');
  // msg-input is contenteditable now — read textContent + caret offset via
  // the selection API. We only need the trailing "@partial" pattern to drive
  // the mention autocomplete, which lives at the end of typed text.
  const v = input.textContent || '';
  let upto = v;
  try {
    const sel = window.getSelection();
    if (sel && sel.rangeCount > 0 && input.contains(sel.anchorNode)) {
      // Compute the caret as offset from start of innermost text node;
      // for our regex check, the trailing-@ is all that matters, so use
      // the substring up to caret position relative to flattened text.
      const range = sel.getRangeAt(0).cloneRange();
      const pre = range.cloneRange();
      pre.selectNodeContents(input);
      pre.setEnd(range.endContainer, range.endOffset);
      upto = pre.toString();
    }
  } catch (e) {}
  const m = upto.match(/@([A-Za-z0-9_-]{0,32})$/);
  if (!m) { closeMentionSuggest(); return; }
  const q = m[1].toLowerCase();
  _mentionMatches = users
    .filter(u => u.username !== myUsername && u.username.toLowerCase().startsWith(q))
    .slice(0, 6);
  if (!_mentionMatches.length) { closeMentionSuggest(); return; }
  _mentionCursor = 0;
  _mentionOpen = true;
  paintMentionSuggest();
}
function paintMentionSuggest() {
  const c = el('mention-suggest');
  if (!_mentionMatches.length) { c.style.display = 'none'; return; }
  c.style.display = '';
  c.innerHTML = _mentionMatches.map((u, i) =>
    `<div class="mention-suggest-row ${i === _mentionCursor ? 'selected' : ''}"
          onmousedown="event.preventDefault();_mentionCursor=${i};pickMentionSuggestion()">
       <img src="${u.avatar || defaultAvatar(u.username)}">
       <span class="role-name role-${u.role}">${escapeHtml(u.username)}</span>${rolesSuffixFor(u)}
     </div>`).join('');
}
function moveMentionCursor(delta) {
  if (!_mentionMatches.length) return;
  _mentionCursor = (_mentionCursor + delta + _mentionMatches.length) % _mentionMatches.length;
  paintMentionSuggest();
}
function pickMentionSuggestion() {
  if (!_mentionMatches.length) { closeMentionSuggest(); return; }
  const u = _mentionMatches[_mentionCursor];
  const input = el('msg-input');
  input.focus();
  // Walk back from the caret over the @partial we matched in onMsgInput and
  // replace it with @<username> followed by a space, all done at the DOM
  // level so the surrounding rich formatting (font, color, classes) is
  // preserved.
  try {
    const sel = window.getSelection();
    if (sel && sel.rangeCount > 0 && input.contains(sel.anchorNode)) {
      const range = sel.getRangeAt(0);
      const node = range.endContainer;
      if (node.nodeType === Node.TEXT_NODE) {
        const txt = node.textContent || '';
        const m = txt.slice(0, range.endOffset).match(/@([A-Za-z0-9_-]{0,32})$/);
        if (m) {
          const start = range.endOffset - m[0].length;
          node.textContent = txt.slice(0, start) + '@' + u.username + ' ' + txt.slice(range.endOffset);
          const newCaret = start + u.username.length + 2;
          const newRange = document.createRange();
          newRange.setStart(node, newCaret);
          newRange.setEnd(node, newCaret);
          sel.removeAllRanges();
          sel.addRange(newRange);
        }
      }
    }
  } catch (e) {}
  closeMentionSuggest();
}
function closeMentionSuggest() {
  _mentionOpen = false;
  _mentionMatches = [];
  const c = el('mention-suggest');
  if (c) c.style.display = 'none';
}

// ===== Attach menu: image / gif file / video / giphy =====
let _attachKind = 'image';
function toggleAttachMenu(ev) {
  ev.stopPropagation();
  const m = el('attach-menu');
  m.style.display = (m.style.display === 'block') ? 'none' : 'block';
}
document.addEventListener('click', () => { el('attach-menu').style.display = 'none'; });
el('attach-menu').addEventListener('click', e => e.stopPropagation());

function pickFile(kind) {
  _attachKind = kind;
  const input = el('attach-input');
  if (kind === 'image') input.accept = 'image/*';
  else if (kind === 'gif') input.accept = 'image/gif,image/webp,image/apng';
  else if (kind === 'video') input.accept = 'video/*';
  el('attach-menu').style.display = 'none';
  input.value = '';
  input.click();
}

async function onAttachPicked() {
  const f = el('attach-input').files[0];
  if (!f || !sessionId) return;
  const limits = { image: 10_000_000, gif: 30_000_000, video: 500_000_000 };
  const cap = limits[_attachKind];
  if (f.size > cap) {
    alert(`${_attachKind} too large (${(f.size/1024/1024).toFixed(1)} MB; max ${(cap/1024/1024).toFixed(0)} MB)`);
    return;
  }
  setStatus(`Reading ${_attachKind} (${(f.size/1024/1024).toFixed(1)} MB)…`);
  const dataUrl = await new Promise(res => {
    const fr = new FileReader();
    fr.onload = () => res(fr.result);
    fr.readAsDataURL(f);
  });
  showUploadProgress(`Uploading ${_attachKind} (${(f.size/1024/1024).toFixed(1)} MB)…`);
  try {
    const upData = await uploadWithProgress(remoteBase + '/upload',
      JSON.stringify({ sessionId, kind: _attachKind, data: dataUrl }),
      (sent, total) => updateUploadProgress(sent, total),
    );
    hideUploadProgress();
    if (!upData.ok) { setStatus('Upload failed: ' + (upData.error || '?')); return; }
    await sendMediaMessage(_attachKind, upData.url, upData.size);
    setStatus('Connected to ' + remoteBase);
  } catch (e) {
    hideUploadProgress();
    if (e.message !== 'cancelled') setStatus('Upload failed: ' + e.message);
  }
}

let _activeXhr = null;
function showUploadProgress(label) {
  el('upload-progress').style.display = 'flex';
  el('up-label').textContent = label;
  el('up-bar').style.width = '0%';
}
function updateUploadProgress(sent, total) {
  if (!total) return;
  const pct = Math.min(100, (sent / total) * 100);
  el('up-bar').style.width = pct.toFixed(1) + '%';
  el('up-label').textContent = `${(sent/1024/1024).toFixed(1)} / ${(total/1024/1024).toFixed(1)} MB · ${pct.toFixed(0)}%`;
}
function hideUploadProgress() {
  el('upload-progress').style.display = 'none';
  _activeXhr = null;
}
function cancelUpload() {
  if (_activeXhr) try { _activeXhr.abort(); } catch (e) {}
  hideUploadProgress();
  setStatus('Upload cancelled.');
}

function uploadWithProgress(url, body, onProgress) {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    _activeXhr = xhr;
    xhr.open('POST', url);
    xhr.setRequestHeader('Content-Type', 'application/json');
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable && onProgress) onProgress(e.loaded, e.total);
    };
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        try { resolve(JSON.parse(xhr.responseText)); }
        catch (e) { reject(new Error('bad json response')); }
      } else {
        let err = 'HTTP ' + xhr.status;
        try { const j = JSON.parse(xhr.responseText); if (j && j.error) err = j.error; } catch (e) {}
        reject(new Error(err));
      }
    };
    xhr.onerror = () => reject(new Error('network'));
    xhr.onabort = () => reject(new Error('cancelled'));
    xhr.send(body);
  });
}

async function sendMediaMessage(kind, url, size) {
  const media = { type: kind, url };
  if (typeof size === 'number') media.size = size;
  await fetch(remoteBase + '/message', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ sessionId, text: '', media })
  });
}

// ===== Giphy search (proxied through launcher; dev sets the key once) =====
function configureGiphy() {
  el('attach-menu').style.display = 'none';
  alert('The Giphy key is set once by the dev (Avrillen) via the launcher dev console:\n\n    giphy-key <your-giphy-api-key>\n\nIt is then broadcast across the LAN — every device on the network can use Giphy without any per-user setup.');
}
async function openGiphySearch() {
  el('attach-menu').style.display = 'none';
  showModal('giphy-dialog');
  el('giphy-msg').textContent = '';
  el('giphy-results').innerHTML = '';
  el('giphy-q').value = '';
  // Check if the launcher has a key (set by dev, possibly received over LAN)
  try {
    const r = await fetch('/api/giphy/has-key');
    const d = await r.json();
    if (!d.has_key) {
      el('giphy-msg').innerHTML = 'No Giphy key configured yet. The dev (Avrillen) needs to run <code>giphy-key &lt;key&gt;</code> in the launcher dev console — it will be auto-shared with everyone.';
      return;
    }
  } catch (e) {
    el('giphy-msg').textContent = 'Could not reach the launcher: ' + e.message;
    return;
  }
  doGiphyTrending();
}
function closeGiphySearch() { hideModal('giphy-dialog'); }

async function doGiphySearch() {
  const q = el('giphy-q').value.trim();
  if (!q) { return doGiphyTrending(); }
  el('giphy-msg').textContent = 'Searching…';
  try {
    const r = await fetch(`/api/giphy/search?q=${encodeURIComponent(q)}&limit=24&rating=pg-13`);
    const d = await r.json();
    if (!r.ok || !d.data) { el('giphy-msg').textContent = 'Giphy error: ' + (d.error || d.message || r.status); return; }
    renderGiphyResults(d.data);
  } catch (e) { el('giphy-msg').textContent = 'Network: ' + e.message; }
}
async function doGiphyTrending() {
  el('giphy-msg').textContent = 'Loading trending…';
  try {
    const r = await fetch(`/api/giphy/trending?limit=24&rating=pg-13`);
    const d = await r.json();
    if (!r.ok || !d.data) { el('giphy-msg').textContent = 'Giphy error: ' + (d.error || d.message || r.status); return; }
    renderGiphyResults(d.data);
  } catch (e) { el('giphy-msg').textContent = 'Network: ' + e.message; }
}
function renderGiphyResults(items) {
  el('giphy-msg').textContent = items.length + ' result(s) — click one to send';
  const c = el('giphy-results');
  c.innerHTML = '';
  for (const it of items) {
    const url = (it.images && it.images.fixed_width && it.images.fixed_width.url) || it.url;
    const fullUrl = (it.images && it.images.original && it.images.original.url) || url;
    const el2 = document.createElement('img');
    el2.src = url;
    el2.className = 'giphy-thumb';
    el2.title = it.title || '';
    el2.onclick = () => sendGiphy(fullUrl);
    c.appendChild(el2);
  }
}
async function sendGiphy(url) {
  closeGiphySearch();
  await sendMediaMessage('gif', url);
}

async function changeChatStatus(status) {
  myStatus = status;
  if (!sessionId) return;
  try {
    await fetch(remoteBase + '/status', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ sessionId, status })
    });
  } catch (e) {}
}

function leaveChat() {
  alive = false;
  if (sessionId) {
    fetch(remoteBase + '/leave', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ sessionId })
    }).catch(() => {});
  }
  location.href = '/messenger.html';
}

window.addEventListener('beforeunload', () => {
  if (sessionId) {
    navigator.sendBeacon(remoteBase + '/leave',
      new Blob([JSON.stringify({ sessionId })], { type: 'application/json' }));
  }
});

// =========== USER PROFILE / ACTIONS ===========
function rankOf(role) {
  return { dev: 100, mod: 90, owner: 70, privileged: 30, user: 10 }[role] || 0;
}
function canActOn(target) {
  if (!target) return false;
  // Owner trying to act on dev/mod: blocked at UI level (server also returns "get rekt lmao")
  if (myRole === 'owner' && (target.role === 'mod' || target.role === 'dev')) return false;
  return rankOf(myRole) > rankOf(target.role);
}
function canManagePrivs() {
  return myRole === 'owner' || myRole === 'dev';
}

async function openUserProfile(u) {
  selectedTargetUser = u;
  await refreshAvailableRoles();
  paintUserProfile();
  el('user-profile-dialog').style.display = 'flex';
}
function closeUserProfile() {
  selectedTargetUser = null;
  el('user-profile-dialog').style.display = 'none';
}

async function refreshAvailableRoles() {
  try {
    const r = await fetch(remoteBase + '/roles');
    if (r.ok) availableRoles = await r.json();
  } catch (e) {}
}

function paintUserProfile() {
  const u = selectedTargetUser;
  if (!u) return;
  el('up-title').textContent = u.username + "'s profile";
  el('up-avatar').src = u.avatar || defaultAvatar(u.username);
  el('up-name').textContent = u.username;
  el('up-name').className = 'role-name role-' + u.role;
  el('up-tag').outerHTML = `<span id="up-tag">${roleSuffix(u.role)}</span>`;
  el('up-status-dot').outerHTML = `<span id="up-status-dot" class="status-dot ${dotClassFor(u)}" style="margin-left:4px"></span>`;
  el('up-bio').textContent = u.bio || '(no bio)';
  const privs = u.privileges || [];
  const customs = u.customRoles || [];
  let privLine = '';
  if (privs.length) privLine += `[Can ${privs.join(' + ')}]`;
  el('up-priv').textContent = privLine;
  el('up-role-text').innerHTML = customs.length
    ? `Custom role tags: ${customRoleTagsHtml(customs)} <br>` + roleNameTexts(u)
    : roleNameTexts(u);

  // Privileges & roles management visibility
  const isUserTarget = !['owner', 'dev', 'mod'].includes(u.role);
  const isModTarget = u.role === 'mod';
  const showFullManage = canManagePrivs() && isUserTarget;
  // Dev sees the MOD toggle ALSO when target is currently a mod (so they can demote)
  const showModToggle = (myRole === 'dev') && (isUserTarget || isModTarget);
  el('up-privileges-block').style.display = (showFullManage || showModToggle) ? '' : 'none';
  if (showFullManage || showModToggle) {
    // Direct ban/kick only when manageable user
    el('up-priv-ban').parentElement.style.display = showFullManage ? '' : 'none';
    el('up-priv-kick').parentElement.style.display = showFullManage ? '' : 'none';
    el('up-priv-ban').checked = (u.privileges || []).includes('ban');
    el('up-priv-kick').checked = (u.privileges || []).includes('kick');
    // MOD checkbox: dev only, label flips between Promote and Demote
    el('up-mod-label').style.display = showModToggle ? '' : 'none';
    el('up-priv-mod').checked = isModTarget;
    el('up-mod-label').lastChild.nodeValue = isModTarget
      ? ' Demote from authentic [MOD]' : ' Promote to authentic [MOD] (purple, global)';
    // Custom roles for normal targets only
    el('up-roles-list').parentElement.style.display = showFullManage ? '' : 'none';
    if (showFullManage) renderRoleAssignmentsForTarget(u);
  }

  el('up-actions').style.display = canActOn(u) ? '' : 'none';
  // Voice call button: visible for anyone other than self
  el('up-call-row').style.display = (u.username !== myUsername && callState === 'idle') ? '' : 'none';
  el('up-msg').textContent = '';
}

function renderRoleAssignmentsForTarget(u) {
  const c = el('up-roles-list');
  const lines = [];
  // Dev sees both global and room; owner sees only room
  const showGlobal = (myRole === 'dev');
  const showRoom = (myRole === 'owner' || myRole === 'dev');
  if (showGlobal) {
    for (const [name, privs] of Object.entries(availableRoles.global_roles || {})) {
      const assigned = (u.customRoles || []).includes(name);
      lines.push(`<label><input type="checkbox" ${assigned ? 'checked' : ''} onchange="toggleCustomRole('${escapeAttr(name)}', this.checked)"> ${escapeHtml(name)} <span class="role-scope-pill global">global</span> <span class="muted-list">[${(privs || []).join(', ') || 'no privileges'}]</span></label>`);
    }
  }
  if (showRoom) {
    for (const [name, privs] of Object.entries(availableRoles.room_roles || {})) {
      const assigned = (u.customRoles || []).includes(name);
      lines.push(`<label><input type="checkbox" ${assigned ? 'checked' : ''} onchange="toggleCustomRole('${escapeAttr(name)}', this.checked)"> ${escapeHtml(name)} <span class="role-scope-pill room">room</span> <span class="muted-list">[${(privs || []).join(', ') || 'no privileges'}]</span></label>`);
    }
  }
  c.innerHTML = lines.length ? lines.join('') :
    `<div class="muted-list">No custom roles defined. Use the console:<br><code>role create &lt;name&gt; ban,kick</code></div>`;
}

function escapeAttr(s) {
  return String(s).replace(/'/g, "&#39;").replace(/"/g, '&quot;');
}

function roleNameTexts(u) {
  const r = u.role;
  if (r === 'dev') return 'Developer - the top of the hierarchy.';
  if (r === 'mod') return 'Authentic moderator - assigned only by Dev, global authority.';
  if (r === 'owner') return 'Room owner - cannot touch Dev or Mod ("get rekt lmao").';
  if (r === 'privileged') return 'Privileged user - has been granted room-level powers.';
  return 'Regular user.';
}

async function togglePrivilege(priv, checked) {
  if (!selectedTargetUser) return;
  const action = checked ? 'grant' : 'revoke';
  const r = await fetch(remoteBase + '/command', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ sessionId, command: action, args: [selectedTargetUser.username, priv] })
  });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) {
    el('up-msg').textContent = data.error || 'Failed';
    if (priv === 'ban') el('up-priv-ban').checked = !checked;
    if (priv === 'kick') el('up-priv-kick').checked = !checked;
  } else { el('up-msg').textContent = data.output || 'ok'; }
}

async function toggleMod(checked) {
  if (!selectedTargetUser) return;
  const action = checked ? 'mod' : 'unmod';
  const r = await fetch(remoteBase + '/command', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ sessionId, command: action, args: [selectedTargetUser.username] })
  });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) { el('up-msg').textContent = data.error || 'Failed'; el('up-priv-mod').checked = !checked; }
  else { el('up-msg').textContent = data.output || 'ok'; }
}

async function toggleCustomRole(name, checked) {
  if (!selectedTargetUser) return;
  const sub = checked ? 'assign' : 'unassign';
  const r = await fetch(remoteBase + '/command', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ sessionId, command: 'role', args: [sub, selectedTargetUser.username, name] })
  });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) { el('up-msg').textContent = data.error || 'Failed'; }
  else { el('up-msg').textContent = data.output || 'ok'; }
}

async function actionApi(command, args) {
  const r = await fetch(remoteBase + '/command', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ sessionId, command, args })
  });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) el('up-msg').textContent = data.error || 'Failed';
  else el('up-msg').textContent = data.output || 'ok';
}

function doActionKick() {
  if (!selectedTargetUser) return;
  const sec = el('up-kick-sec').value || '60';
  actionApi('kick', [selectedTargetUser.username, sec]);
}
function doActionMute() {
  if (!selectedTargetUser) return;
  const sec = el('up-mute-sec').value || '60';
  actionApi('mute', [selectedTargetUser.username, sec]);
}
function doActionBan() {
  if (!selectedTargetUser) return;
  if (!confirm('Ban ' + selectedTargetUser.username + '?')) return;
  actionApi('ban', [selectedTargetUser.username]);
}
function doActionUnban() {
  if (!selectedTargetUser) return;
  actionApi('unban', [selectedTargetUser.username]);
}

// =========== EDIT MY PROFILE (in-chat) ===========
function openMyProfile() {
  el('my-name').textContent = myUsername;
  el('my-bio').value = myCurrentBio || '';
  el('my-avatar').src = myAvatarData || defaultAvatar(myUsername);
  if (el('my-bubble-theme')) el('my-bubble-theme').value = myBubbleTheme || '';
  el('my-profile-msg').textContent = '';
  showModal('my-profile-dialog');
}
function setMyBubbleTheme(t) {
  myBubbleTheme = t || '';
  localStorage.setItem('kluxBubbleTheme', myBubbleTheme);
  // Push to host so other users in the room see the change on my next message.
  if (sessionId) {
    fetch(remoteBase + '/profile-update', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ sessionId, bubble_theme: myBubbleTheme })
    }).catch(() => {});
  }
}
function closeMyProfile() { el('my-profile-dialog').style.display = 'none'; }

async function saveMyProfile() {
  myCurrentBio = el('my-bio').value.trim();
  // 1. Live update in current chat room
  await fetch(remoteBase + '/profile-update', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ sessionId, bio: myCurrentBio, avatarData: myAvatarData })
  }).catch(() => {});
  // 2. Persist to *this device's* accounts.json and refresh the launcher's
  //    localStorage cache so the value sticks across an app restart.
  try {
    const r = await fetch('/api/profile/bio', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: myUsername, bio: myCurrentBio })
    });
    if (r.ok) {
      const d = await r.json();
      if (d && d.user) {
        // Merge into the launcher's localStorage user blob (chat tab shares
        // localStorage with launcher tab, same origin)
        try {
          const cached = JSON.parse(localStorage.getItem('kluxUser') || 'null') || {};
          localStorage.setItem('kluxUser', JSON.stringify({ ...cached, ...d.user }));
        } catch (e) {}
      }
    }
  } catch (e) {}
  el('my-profile-msg').textContent = 'Saved! (persisted to accounts.json)';
}

function uploadMyAvatar() {
  const f = el('my-avatar-file').files[0];
  if (!f) return;
  if (f.size > 5_000_000) { el('my-profile-msg').textContent = 'File too large (max 5 MB)'; return; }
  const fr = new FileReader();
  fr.onload = async () => {
    myAvatarData = fr.result;
    el('my-avatar').src = myAvatarData;
    // Live update in current room
    fetch(remoteBase + '/profile-update', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ sessionId, avatarData: myAvatarData })
    }).catch(() => {});
    // Persist + refresh the launcher's localStorage so it survives a restart
    try {
      const r = await fetch('/api/profile/avatar', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: myUsername, avatarData: myAvatarData })
      });
      if (r.ok) {
        const d = await r.json();
        if (d && d.user) {
          try {
            const cached = JSON.parse(localStorage.getItem('kluxUser') || 'null') || {};
            localStorage.setItem('kluxUser', JSON.stringify({ ...cached, ...d.user }));
          } catch (e) {}
        }
      }
    } catch (e) {}
    el('my-profile-msg').textContent = 'Picture uploaded + saved permanently!';
  };
  fr.readAsDataURL(f);
}

// =========== DEBUG CONSOLE ===========
function openDebugConsole() {
  if (!['dev', 'mod', 'owner'].includes(myRole)) return;
  const dlg = el('debug-dialog');
  // Host console gets a different colour scheme (white-on-blue) so you can't
  // mistake it for the dev console.
  dlg.classList.toggle('host-mode', myRole === 'owner');
  showModal('debug-dialog');
  el('debug-out').innerHTML = '';
  debugWrite(`Klux ${myRole.toUpperCase()} Console — chat mode`, 'info');
  debugWrite('Type "help" for commands. "clear" to clear.', 'info');
  setTimeout(() => el('debug-input').focus(), 50);
}
function closeDebugConsole() { el('debug-dialog').style.display = 'none'; }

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
    if (myRole === 'owner') {
      debugWrite('HOST commands — room-only authority (this chat room).', 'info');
      debugWrite('  ban <user>                  permanent ban from THIS ROOM');
      debugWrite('  unban <user>');
      debugWrite('  kick <user> <seconds>       temporary kick from THIS ROOM');
      debugWrite('  mute <user> <seconds>       silence in THIS ROOM');
      debugWrite('  unmute <user>');
      debugWrite('  grant <user> ban|kick       give a regular user a privilege');
      debugWrite('  revoke <user> ban|kick');
      debugWrite('  role create <name> ban,kick   make a custom role (room only)');
      debugWrite('  role assign <user> <name>');
      debugWrite('  role unassign <user> <name>');
      debugWrite('  role delete <name>');
      debugWrite('  role list');
      debugWrite('  clear / help');
      debugWrite('Cannot touch DEV or MOD ("get rekt lmao"). Cannot impersonate or assign authentic [MOD] — that is dev-only.', 'info');
      return;
    }
    debugWrite('Moderation (dev/mod = global LAN, owner = room only):', 'info');
    debugWrite('  ban <user>');
    debugWrite('  unban <user>');
    debugWrite('  kick <user> <seconds>');
    debugWrite('  mute <user> <seconds>');
    debugWrite('  unmute <user>');
    debugWrite('Privileges (owner or dev):', 'info');
    debugWrite('  grant <user> ban|kick');
    debugWrite('  revoke <user> ban|kick');
    debugWrite('Custom roles (owner = room, dev = global):', 'info');
    debugWrite('  role create <name> ban,kick');
    debugWrite('  role delete <name>');
    debugWrite('  role assign <user> <name>');
    debugWrite('  role unassign <user> <name>');
    debugWrite('  role list');
    debugWrite('Authentic MOD (DEV ONLY):', 'info');
    debugWrite('  mod <user> / unmod <user>');
    debugWrite('Impersonation (dev/mod only):', 'info');
    debugWrite('  impersonate <user> / unimpersonate');
    if (myRole === 'dev') {
      debugWrite('Dev-only:', 'info');
      debugWrite('  invisible [on|off|toggle]   silently join/leave/act (default ON)');
    }
    return;
  }
  const hostAllowed = ['ban','unban','kick','unkick','mute','unmute','grant','revoke','role','clear','help'];
  const allAllowed  = hostAllowed.concat(['mod','unmod','impersonate','unimpersonate','invisible']);
  const allowed = (myRole === 'owner') ? hostAllowed : allAllowed;
  if (!allowed.includes(cmd)) {
    debugWrite(myRole === 'owner'
      ? `Hosts can't use "${cmd}". Try "help".`
      : `Unknown command: ${cmd}. Try "help".`, 'err');
    return;
  }
  if (!sessionId) { debugWrite('Not connected.', 'err'); return; }

  try {
    const r = await fetch(remoteBase + '/command', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ sessionId, command: cmd, args })
    });
    const data = await r.json();
    if (!r.ok) { debugWrite('Error: ' + (data.error || r.status), 'err'); return; }
    debugWrite(data.output || '(no output)', 'ok');
  } catch (e) { debugWrite('Network error: ' + e.message, 'err'); }
}

window.addEventListener('keydown', (ev) => {
  if (ev.ctrlKey && (ev.key === '`' || ev.key === '~')) openDebugConsole();
});

// =========== ROOM THEME ===========
function applyRoomTheme(theme) {
  const root = document.documentElement;
  const win = document.querySelector('.chat-window');
  if (theme && theme.bg_image) {
    root.style.setProperty('--room-bg', `url(${JSON.stringify(theme.bg_image)})`);
    if (win) win.setAttribute('data-has-bg', '1');
  } else {
    root.style.removeProperty('--room-bg');
    if (win) win.removeAttribute('data-has-bg');
  }
  root.style.setProperty('--room-brightness', `${theme && theme.brightness != null ? theme.brightness : 100}%`);
  root.style.setProperty('--room-opacity', String(theme && theme.opacity != null ? theme.opacity : 1));
  const accent = (theme && theme.accent) || '#1F4F94';
  root.style.setProperty('--room-accent', accent);
  // Also derive a soft tint for hover/highlight surfaces
  root.style.setProperty('--room-accent-soft', accent + '33');  // alpha hex
}
function openThemeDialog() {
  if (!['owner', 'dev', 'mod'].includes(myRole)) return;
  showModal('theme-dialog');
  el('theme-msg').textContent = '';
  // Pre-fill from current theme
  fetch(remoteBase + '/theme').then(r => r.json()).then(d => {
    const t = (d && d.theme) || {};
    el('th-bg').value = t.bg_image || '';
    el('th-brightness').value = t.brightness != null ? t.brightness : 100;
    el('th-brightness-v').textContent = el('th-brightness').value + '%';
    el('th-opacity').value = Math.round((t.opacity != null ? t.opacity : 1) * 100);
    el('th-opacity-v').textContent = el('th-opacity').value + '%';
    el('th-accent').value = t.accent || '#1F4F94';
  }).catch(() => {});
}
function closeThemeDialog() { hideModal('theme-dialog'); }
async function uploadThemeBg() {
  const f = el('th-bg-file').files[0];
  if (!f) return;
  if (f.size > 5_000_000) { el('theme-msg').textContent = 'File too large (max 5 MB)'; return; }
  el('theme-msg').textContent = 'Uploading background...';
  const dataUrl = await new Promise(res => {
    const fr = new FileReader();
    fr.onload = () => res(fr.result);
    fr.readAsDataURL(f);
  });
  try {
    const r = await fetch(remoteBase + '/upload', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ sessionId, kind: 'image', data: dataUrl })
    });
    const d = await r.json();
    if (!r.ok) { el('theme-msg').textContent = 'Upload failed: ' + (d.error || r.status); return; }
    el('th-bg').value = d.url;
    el('theme-msg').textContent = 'Uploaded — click Apply to use this background.';
  } catch (e) { el('theme-msg').textContent = 'Network: ' + e.message; }
}

async function applyThemeFromForm() {
  const theme = {
    bg_image: el('th-bg').value.trim(),
    brightness: parseFloat(el('th-brightness').value),
    opacity: parseFloat(el('th-opacity').value) / 100,
    accent: el('th-accent').value,
  };
  const r = await fetch(remoteBase + '/theme', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ sessionId, theme })
  });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) el('theme-msg').textContent = d.error || 'Failed';
  else el('theme-msg').textContent = 'Theme applied for everyone in this room.';
}
async function resetTheme() {
  const r = await fetch(remoteBase + '/theme', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ sessionId, theme: {} })
  });
  if (r.ok) { el('theme-msg').textContent = 'Theme reset.'; closeThemeDialog(); applyRoomTheme({}); }
}

// =========== MODERATION DIALOG ===========
function openModerationDialog() {
  if (!['owner', 'dev', 'mod'].includes(myRole)) return;
  showModal('moderation-dialog');
  paintModerationList();
}
function closeModerationDialog() { hideModal('moderation-dialog'); }
function paintModerationList() {
  const c = el('moderation-list');
  c.innerHTML = '';
  for (const u of users) {
    if (u.username === myUsername) continue;
    const row = document.createElement('div');
    row.className = 'mod-row';
    row.innerHTML = `
      <img src="${u.avatar || defaultAvatar(u.username)}">
      <span class="role-name role-${u.role}">${escapeHtml(u.username)}</span>
      ${rolesSuffixFor(u)}
      <div style="flex:1"></div>
      <input type="number" min="1" value="60" class="mod-sec" placeholder="sec">
      <button class="btn small" onclick="modAct('kick', '${escapeAttr(u.username)}', this)">Kick</button>
      <button class="btn small" onclick="modAct('mute', '${escapeAttr(u.username)}', this)">Mute</button>
      <button class="btn small danger" onclick="modAct('ban',  '${escapeAttr(u.username)}', null)">Ban</button>
    `;
    c.appendChild(row);
  }
  if (!c.children.length) c.innerHTML = '<div class="subtle">No other users in the room right now.</div>';
}
async function modAct(cmd, username, btnContext) {
  const args = [username];
  if (cmd === 'kick' || cmd === 'mute') {
    const row = btnContext ? btnContext.closest('.mod-row') : null;
    const sec = row ? row.querySelector('.mod-sec').value || '60' : '60';
    args.push(sec);
  }
  try {
    const r = await fetch(remoteBase + '/command', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ sessionId, command: cmd, args })
    });
    const d = await r.json().catch(() => ({}));
    el('moderation-msg').textContent = r.ok ? (d.output || 'ok') : (d.error || 'Failed');
  } catch (e) { el('moderation-msg').textContent = 'Network: ' + e.message; }
}

// =========== FRIENDS DIALOG ===========
function openFriendsDialog() {
  showModal('friends-dialog');
  refreshFriendsUi();
}
function closeFriendsDialog() { hideModal('friends-dialog'); }

async function refreshFriendsUi() {
  await refreshMyAccount();
  // Pending requests (incoming)
  const pending = myFriendData.friendRequestsIn || [];
  const ep = el('friends-pending');
  ep.innerHTML = '';
  if (!pending.length) ep.innerHTML = '<div class="subtle">(none)</div>';
  else {
    for (const r of pending) {
      const div = document.createElement('div');
      div.className = 'friend-pending-row';
      div.innerHTML = `
        <span class="friend-envelope">&#9993;</span>
        <span class="role-name"><b>${escapeHtml(r.from)}</b></span> wants to be your friend
        <div style="flex:1"></div>
        <button class="btn small aero-accept" onclick="acceptFriend('${escapeAttr(r.from)}')">&#10003; Accept</button>
        <button class="btn small aero-decline" onclick="declineFriend('${escapeAttr(r.from)}')">&#10005; Decline</button>`;
      ep.appendChild(div);
    }
  }
  // Friends
  const friends = myFriendData.friends || [];
  const ef = el('friends-list');
  ef.innerHTML = '';
  if (!friends.length) ef.innerHTML = '<div class="subtle">(no friends yet — hit the blue "+" next to someone in the chat)</div>';
  else {
    for (const f of friends) {
      const div = document.createElement('div');
      div.className = 'friend-row';
      div.innerHTML = `
        <span class="role-name"><b>${escapeHtml(f)}</b></span>
        <div style="flex:1"></div>
        <button class="btn tiny" onclick="removeFriend('${escapeAttr(f)}')">Remove</button>`;
      ef.appendChild(div);
    }
  }
  // Outgoing
  const out = myFriendData.friendRequestsOut || [];
  const eo = el('friends-outgoing');
  eo.innerHTML = '';
  if (!out.length) eo.innerHTML = '<div class="subtle">(none)</div>';
  else {
    for (const n of out) {
      const div = document.createElement('div');
      div.className = 'friend-row';
      div.innerHTML = `
        <span>${escapeHtml(n)}</span>
        <span class="subtle">— waiting…</span>
        <div style="flex:1"></div>
        <button class="btn tiny" onclick="declineFriend('${escapeAttr(n)}')">Cancel</button>`;
      eo.appendChild(div);
    }
  }
  // Refresh the userlist so "+" toggles correctly
  renderUsers();
}

async function sendFriendRequest(target) {
  const r = await fetch('/api/friend/request', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ me: myUsername, other: target })
  });
  const d = await r.json().catch(() => ({}));
  if (r.ok) {
    if (d.user) myFriendData = { friends: d.user.friends || [], friendRequestsIn: d.user.friendRequestsIn || [], friendRequestsOut: d.user.friendRequestsOut || [] };
    renderUsers();
    setStatus(`Friend request sent to ${target}.`);
  } else {
    setStatus('Friend request failed: ' + (d.error || r.status));
  }
}
async function acceptFriend(from)  { await friendCall('accept', from); }
async function declineFriend(from) { await friendCall('decline', from); }
async function removeFriend(other) { await friendCall('remove', other); }

async function friendCall(action, other) {
  const r = await fetch('/api/friend/' + action, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ me: myUsername, other })
  });
  const d = await r.json().catch(() => ({}));
  if (r.ok && d.user) {
    myFriendData = { friends: d.user.friends || [], friendRequestsIn: d.user.friendRequestsIn || [], friendRequestsOut: d.user.friendRequestsOut || [] };
  }
  el('friends-msg').textContent = r.ok ? `friend ${action} ok` : (d.error || 'failed');
  refreshFriendsUi();
}

// =========== VOICE MESSAGES (hold-to-record) ===========
let _voiceRecorder = null;
let _voiceChunks = [];
let _voiceStartTs = 0;
let _voiceTimerInt = null;
let _voiceStream = null;
let _voiceMimeType = '';

async function startVoiceRecording(ev) {
  if (ev) ev.preventDefault();
  if (_voiceRecorder) return;          // already recording
  if (!sessionId) return;
  try {
    _voiceStream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
  } catch (e) {
    alert('Microphone permission denied or not available: ' + e.message);
    return;
  }
  // Pick the best available codec
  const candidates = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg'];
  _voiceMimeType = candidates.find(t => window.MediaRecorder && MediaRecorder.isTypeSupported && MediaRecorder.isTypeSupported(t)) || '';
  try {
    _voiceRecorder = _voiceMimeType
      ? new MediaRecorder(_voiceStream, { mimeType: _voiceMimeType })
      : new MediaRecorder(_voiceStream);
  } catch (e) {
    alert('This browser cannot record voice messages: ' + e.message);
    _voiceStream.getTracks().forEach(t => t.stop());
    _voiceStream = null;
    return;
  }
  _voiceChunks = [];
  _voiceRecorder.ondataavailable = (e) => { if (e.data && e.data.size > 0) _voiceChunks.push(e.data); };
  _voiceRecorder.onstop = onVoiceRecordingStopped;
  _voiceRecorder.start();
  _voiceStartTs = Date.now();
  el('mic-hold-btn').classList.add('recording');
  el('voice-rec-indicator').style.display = 'flex';
  _voiceTimerInt = setInterval(() => {
    const sec = Math.floor((Date.now() - _voiceStartTs) / 1000);
    const mm = Math.floor(sec / 60), ss = sec % 60;
    el('rec-time').textContent = mm + ':' + String(ss).padStart(2, '0');
    // 60s safety cap
    if (sec >= 60) stopVoiceRecording();
  }, 250);
}

function stopVoiceRecording() {
  if (!_voiceRecorder) return;
  try { _voiceRecorder.stop(); } catch (e) {}
  if (_voiceStream) { _voiceStream.getTracks().forEach(t => t.stop()); _voiceStream = null; }
  if (_voiceTimerInt) { clearInterval(_voiceTimerInt); _voiceTimerInt = null; }
  el('mic-hold-btn').classList.remove('recording');
  el('voice-rec-indicator').style.display = 'none';
}

async function onVoiceRecordingStopped() {
  const blob = new Blob(_voiceChunks, { type: _voiceRecorder.mimeType || _voiceMimeType || 'audio/webm' });
  const recorder = _voiceRecorder;
  _voiceRecorder = null;
  _voiceChunks = [];
  if (!blob.size || (Date.now() - _voiceStartTs) < 400) {
    setStatus('Voice message too short — hold a bit longer next time.');
    return;
  }
  const dataUrl = await new Promise(res => {
    const fr = new FileReader();
    fr.onload = () => res(fr.result);
    fr.readAsDataURL(blob);
  });
  setStatus('Uploading voice message…');
  try {
    const r = await fetch(remoteBase + '/upload', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ sessionId, kind: 'audio', data: dataUrl })
    });
    const d = await r.json();
    if (!r.ok) { setStatus('Voice upload failed: ' + (d.error || r.status)); return; }
    await sendMediaMessage('audio', d.url);
    setStatus('Voice message sent.');
  } catch (e) {
    setStatus('Voice send failed: ' + e.message);
  }
}

// =========== EMOJI PICKER ===========
let _emojiActiveCat = 'Smileys';
let _emojiRecent = [];
try { _emojiRecent = JSON.parse(localStorage.getItem('kluxEmojiRecent') || '[]'); } catch (e) {}

function toggleEmojiPicker(ev) {
  if (ev) ev.stopPropagation();
  const p = el('emoji-picker');
  if (!p) return;
  if (p.style.display === 'block') { p.style.display = 'none'; return; }
  p.style.display = 'block';
  paintEmojiTabs();
  paintEmojiGrid();
  el('emoji-search').value = '';
  setTimeout(() => el('emoji-search').focus(), 50);
}
document.addEventListener('click', (ev) => {
  const p = el('emoji-picker');
  if (!p || p.style.display !== 'block') return;
  if (p.contains(ev.target) || ev.target.id === 'emoji-btn') return;
  p.style.display = 'none';
});

function paintEmojiTabs() {
  const t = el('emoji-tabs');
  const cats = ['Recent', ...Object.keys(KLUX_EMOJI || {})];
  t.innerHTML = cats.map(c => `<button class="emoji-tab ${c === _emojiActiveCat ? 'active' : ''}" onclick="setEmojiCat('${c}')">${c}</button>`).join('');
}
function setEmojiCat(c) {
  _emojiActiveCat = c;
  paintEmojiTabs();
  paintEmojiGrid();
}
function paintEmojiGrid() {
  const g = el('emoji-grid');
  const q = (el('emoji-search').value || '').trim().toLowerCase();
  let list;
  if (q) {
    const all = [].concat(_emojiRecent, ...Object.values(KLUX_EMOJI || {}));
    list = [...new Set(all)];   // names are unicode; we can't search by text without a names table
                                // so any search just lets the user scroll through everything
  } else if (_emojiActiveCat === 'Recent') {
    list = _emojiRecent;
  } else {
    list = (KLUX_EMOJI || {})[_emojiActiveCat] || [];
  }
  g.innerHTML = list.map(e =>
    `<button class="emoji-cell" onclick="pickEmoji('${e.replace(/'/g, "\\'")}')">${e}</button>`
  ).join('') || '<div class="subtle" style="padding:12px">(empty)</div>';
}
function filterEmoji() { paintEmojiGrid(); }
function pickEmoji(e) {
  // Insert at current caret
  const inp = el('msg-input');
  if (!inp) return;
  const start = inp.selectionStart || inp.value.length;
  const end   = inp.selectionEnd   || inp.value.length;
  inp.value = inp.value.slice(0, start) + e + inp.value.slice(end);
  inp.setSelectionRange(start + e.length, start + e.length);
  inp.focus();
  // Track recent
  _emojiRecent = [e, ..._emojiRecent.filter(x => x !== e)].slice(0, 24);
  localStorage.setItem('kluxEmojiRecent', JSON.stringify(_emojiRecent));
}

// =========== WINDOW: MINIMIZE / TASKBAR ===========
function minimizeWindow(btn) {
  const win = btn.closest('.window');
  if (!win) return;
  win.classList.add('minimized');
  win.style.display = 'none';
  // Add taskbar entry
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
function ensureTaskbar() {
  if (!document.getElementById('taskbar')) {
    const tb = document.createElement('div');
    tb.id = 'taskbar';
    tb.className = 'taskbar';
    document.body.appendChild(tb);
  }
}

// =========== BOTS ===========
const PROVIDER_DEFAULT_MODELS = {
  openai: 'gpt-4o-mini',
  anthropic: 'claude-haiku-4-5',
  gemini: 'gemini-1.5-flash',
  xai: 'grok-2-latest',
  deepseek: 'deepseek-chat',
  openrouter: 'meta-llama/llama-3.2-3b-instruct:free',
};

function showModal(id) {
  const m = el(id); if (!m) return;
  document.body.appendChild(m);
  m.style.display = 'flex';
  m.style.zIndex = '99999';
  const inner = m.querySelector('.window');
  if (inner) { inner.style.animation = 'none'; void inner.offsetWidth; inner.style.animation = ''; }
}
function hideModal(id) { const m = el(id); if (m) m.style.display = 'none'; }

async function openBotDialog() {
  if (!['owner', 'dev', 'mod'].includes(myRole)) return;
  showModal('bot-dialog');
  el('bot-msg').textContent = '';
  el('bot-name').value = '';
  el('bot-bio').value = '';
  el('bot-role').value = '';
  el('bot-apikey').value = '';
  onProviderChange();   // set model placeholder
  onBotTypeChange();    // toggle sections
  await refreshBotList();
}
function closeBotDialog() { hideModal('bot-dialog'); }

function onBotTypeChange() {
  const t = document.querySelector('input[name="bot-type"]:checked').value;
  el('bot-ai-section').style.display = (t === 'ai') ? '' : 'none';
  el('bot-python-section').style.display = (t === 'python') ? '' : 'none';
}
function onProviderChange() {
  const p = el('bot-provider').value;
  el('bot-model').value = PROVIDER_DEFAULT_MODELS[p] || '';
}

async function refreshBotList() {
  if (!sessionId) return;
  try {
    const r = await fetch(remoteBase + '/bot', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ sessionId, action: 'list' })
    });
    const data = await r.json();
    const c = el('existing-bots');
    const bots = data.bots || [];
    if (!bots.length) { c.textContent = 'No bots yet — add one below.'; return; }
    c.innerHTML = bots.map(b => `
      <div class="bot-row">
        <span class="role-name role-bot">@${escapeHtml(b.name)}</span>
        <span class="role-tag bot">[BOT]</span>
        <span class="muted-list">${b.type === 'ai' ? escapeHtml(b.provider + ' / ' + b.model) : 'python'}</span>
        <span class="muted-list">added by ${escapeHtml(b.added_by)}</span>
        <button class="btn tiny danger" onclick="removeBot('${b.id}')">Remove</button>
        <div class="subtle" style="margin-left:4px">${escapeHtml((b.bio || '').slice(0, 80))}</div>
      </div>`).join('');
  } catch (e) {
    el('existing-bots').textContent = 'Could not load bot list: ' + e.message;
  }
}

async function removeBot(id) {
  if (!confirm('Remove this bot?')) return;
  const r = await fetch(remoteBase + '/bot', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ sessionId, action: 'remove', id })
  });
  if (!r.ok) {
    const d = await r.json().catch(() => ({}));
    el('bot-msg').textContent = d.error || 'Remove failed';
    return;
  }
  refreshBotList();
}

async function submitBot() {
  el('bot-msg').textContent = '';
  const name = el('bot-name').value.trim();
  const bio = el('bot-bio').value.trim();
  const role_prompt = el('bot-role').value;
  const type = document.querySelector('input[name="bot-type"]:checked').value;
  if (!name) { el('bot-msg').textContent = 'Name required'; return; }
  const bot = { name, bio, role_prompt, type };
  if (type === 'ai') {
    bot.provider = el('bot-provider').value;
    bot.model = el('bot-model').value.trim();
    bot.api_key = el('bot-apikey').value;
    if (!bot.model || !bot.api_key) {
      el('bot-msg').textContent = 'Model and API key required for AI bots';
      return;
    }
  } else {
    bot.code = el('bot-code').value;
    if (!bot.code.includes('respond')) {
      el('bot-msg').textContent = 'Python code must define respond(message, context)';
      return;
    }
  }
  el('bot-msg').textContent = 'Adding bot…';
  const r = await fetch(remoteBase + '/bot', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ sessionId, action: 'add', bot })
  });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) { el('bot-msg').textContent = data.error || 'Add failed'; return; }
  el('bot-msg').textContent = `Bot "${name}" added! Tag with @${name} to talk to it.`;
  el('bot-apikey').value = '';
  refreshBotList();
}

// Tab key in the Python IDE inserts spaces instead of changing focus
document.addEventListener('keydown', (ev) => {
  if (ev.key === 'Tab' && document.activeElement && document.activeElement.id === 'bot-code') {
    ev.preventDefault();
    const ta = document.activeElement;
    const start = ta.selectionStart, end = ta.selectionEnd;
    ta.value = ta.value.slice(0, start) + '    ' + ta.value.slice(end);
    ta.selectionStart = ta.selectionEnd = start + 4;
  }
});

// =========== VOICE / VIDEO CALL (WebRTC + signaling) ===========
let callState = 'idle';     // 'idle' | 'calling' | 'incoming' | 'active'
let callIsVideo = false;
let callPendingVideo = false;  // chosen at acceptCall/startCall time
let peerConn = null;
let localStream = null;
let peerUsername = null;
let callStartTime = 0;
let callTimerInterval = null;
let pendingIceCandidates = [];
let netStatsTimer = null;

const ICE_CONFIG = {
  // LAN-only: empty list lets host/srflx candidates work directly between peers.
  // Add public STUN if you ever want this to traverse NAT.
  iceServers: []
};

async function sendSignal(to, signal_type, payload) {
  if (!sessionId) return;
  try {
    await fetch(remoteBase + '/signal', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ sessionId, to, signal_type, payload })
    });
  } catch (e) { console.warn('signal send failed', e); }
}

function showCallHud() {
  el('call-hud').style.display = 'block';
  el('call-with').textContent = peerUsername || '?';
  el('video-stage').style.display = callIsVideo ? 'flex' : 'none';
  el('cam-btn').style.display = callIsVideo ? '' : 'none';
  const recLight = el('call-rec-light');
  if (recLight) recLight.style.display = '';   // ← G7 REC indicator on
  el('call-net').textContent = '';
  callStartTime = Date.now();
  if (callTimerInterval) clearInterval(callTimerInterval);
  callTimerInterval = setInterval(() => {
    const sec = Math.floor((Date.now() - callStartTime) / 1000);
    const mm = String(Math.floor(sec / 60)).padStart(2, '0');
    const ss = String(sec % 60).padStart(2, '0');
    el('call-timer').textContent = `${mm}:${ss}`;
  }, 1000);
  if (netStatsTimer) clearInterval(netStatsTimer);
  netStatsTimer = setInterval(updateCallNetStats, 1500);
}
function hideCallHud() {
  el('call-hud').style.display = 'none';
  el('video-stage').style.display = 'none';
  const recLight = el('call-rec-light');
  if (recLight) recLight.style.display = 'none';
  if (callTimerInterval) { clearInterval(callTimerInterval); callTimerInterval = null; }
  if (netStatsTimer) { clearInterval(netStatsTimer); netStatsTimer = null; }
}

async function updateCallNetStats() {
  if (!peerConn) return;
  try {
    const stats = await peerConn.getStats();
    let chosen = null;
    stats.forEach(s => {
      if (s.type === 'candidate-pair' && s.state === 'succeeded' && s.nominated) {
        chosen = s;
      }
    });
    if (!chosen) {
      stats.forEach(s => {
        if (!chosen && s.type === 'candidate-pair' && s.state === 'succeeded') chosen = s;
      });
    }
    if (!chosen) { el('call-net').textContent = 'negotiating ICE...'; return; }
    let local = null, remote = null;
    stats.forEach(s => {
      if (s.id === chosen.localCandidateId) local = s;
      if (s.id === chosen.remoteCandidateId) remote = s;
    });
    const proto = (local && local.protocol) || 'udp';
    const lhost = local ? `${local.address || local.ip}:${local.port}` : '?';
    const rhost = remote ? `${remote.address || remote.ip}:${remote.port}` : '?';
    el('call-net').textContent =
      `${proto.toUpperCase()} · you ${lhost}  →  peer ${rhost}`;
  } catch (e) {
    el('call-net').textContent = 'stats err: ' + e.message;
  }
}
function setCallStateLabel(s) {
  const lab = el('call-state');
  if (lab) lab.textContent = s;
}

async function getMedia(withVideo) {
  if (localStream) return localStream;
  try {
    const constraints = {
      audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
      video: withVideo ? {
        width:  { ideal: 1280 },
        height: { ideal: 720 },
        frameRate: { ideal: 30, max: 60 },
      } : false,
    };
    localStream = await navigator.mediaDevices.getUserMedia(constraints);
    if (withVideo) {
      const lv = el('local-video');
      if (lv) lv.srcObject = localStream;
    }
    return localStream;
  } catch (e) {
    alert((withVideo ? 'Camera/microphone' : 'Microphone') + ' access denied or not available: ' + e.message);
    return null;
  }
}

function createPeer() {
  const pc = new RTCPeerConnection(ICE_CONFIG);
  pc.onicecandidate = (ev) => {
    if (ev.candidate && peerUsername) {
      sendSignal(peerUsername, 'candidate', ev.candidate.toJSON());
    }
  };
  pc.ontrack = (ev) => {
    const stream = ev.streams[0];
    if (ev.track.kind === 'video') {
      const rv = el('remote-video');
      rv.srcObject = stream;
      rv.play().catch(() => {});
    } else {
      const audio = el('remote-audio');
      audio.srcObject = stream;
      audio.play().catch(() => {});
    }
  };
  pc.onconnectionstatechange = () => {
    setCallStateLabel(pc.connectionState);
    if (['failed', 'disconnected', 'closed'].includes(pc.connectionState)) {
      tearDownCall(false);
    }
  };
  return pc;
}

async function startCall(withVideo) {
  if (callState !== 'idle') { alert('You are already in a call.'); return; }
  if (!selectedTargetUser) return;
  if (selectedTargetUser.username === myUsername) return;
  peerUsername = selectedTargetUser.username;
  callState = 'calling';
  callIsVideo = !!withVideo;
  closeUserProfile();
  await sendSignal(peerUsername, 'call-request', { from: myUsername, video: callIsVideo });
  showCallHud();
  setCallStateLabel(callIsVideo ? 'ringing (video)...' : 'ringing...');
  setTimeout(() => {
    if (callState === 'calling') {
      setCallStateLabel('no answer');
      tearDownCall(true);
    }
  }, 30000);
}

async function acceptCall() {
  el('incoming-call-dialog').style.display = 'none';
  if (callState !== 'incoming') return;
  callState = 'active';
  callIsVideo = !!callPendingVideo;
  const m = await getMedia(callIsVideo);
  if (!m) { await sendSignal(peerUsername, 'hangup', {}); tearDownCall(false); return; }
  peerConn = createPeer();
  m.getTracks().forEach(t => peerConn.addTrack(t, m));
  await sendSignal(peerUsername, 'call-accept', { video: callIsVideo });
  showCallHud();
  setCallStateLabel('waiting for offer...');
}

async function declineCall() {
  el('incoming-call-dialog').style.display = 'none';
  if (peerUsername) await sendSignal(peerUsername, 'call-decline', {});
  tearDownCall(false);
}

async function hangupCall() {
  if (peerUsername) await sendSignal(peerUsername, 'hangup', {});
  tearDownCall(false);
}

function toggleMicMute() {
  if (!localStream) return;
  const tracks = localStream.getAudioTracks();
  if (!tracks.length) return;
  const enabled = !tracks[0].enabled;
  tracks.forEach(t => t.enabled = enabled);
  el('mic-btn').textContent = enabled ? '🎤 Mute' : '🚫 Unmute';
}
function toggleCamera() {
  if (!localStream) return;
  const tracks = localStream.getVideoTracks();
  if (!tracks.length) return;
  const enabled = !tracks[0].enabled;
  tracks.forEach(t => t.enabled = enabled);
  el('cam-btn').textContent = enabled ? '📹 Cam off' : '📷 Cam on';
}

function tearDownCall(byMe) {
  callState = 'idle';
  peerUsername = null;
  pendingIceCandidates = [];
  if (peerConn) {
    try { peerConn.close(); } catch (e) {}
    peerConn = null;
  }
  if (localStream) {
    localStream.getTracks().forEach(t => t.stop());
    localStream = null;
  }
  const a = el('remote-audio');
  if (a) a.srcObject = null;
  hideCallHud();
  el('mic-btn').textContent = '🎤 Mute';
}

async function handleSignal(ev) {
  const from = ev.from;
  const t = ev.signal_type;
  const p = ev.payload;

  if (t === 'call-request') {
    if (callState !== 'idle') {
      await sendSignal(from, 'call-decline', { reason: 'busy' });
      return;
    }
    peerUsername = from;
    callState = 'incoming';
    callPendingVideo = !!(p && p.video);
    el('incoming-caller').textContent = from + (callPendingVideo ? ' (📹 video)' : ' (📞 voice)');
    showModal('incoming-call-dialog');
    return;
  }
  if (t === 'call-accept') {
    if (callState !== 'calling') return;
    callState = 'active';
    callIsVideo = callIsVideo || !!(p && p.video);
    const m = await getMedia(callIsVideo);
    if (!m) { await sendSignal(from, 'hangup', {}); tearDownCall(false); return; }
    peerConn = createPeer();
    m.getTracks().forEach(tr => peerConn.addTrack(tr, m));
    showCallHud();   // refresh HUD now that we know video state
    setCallStateLabel('negotiating...');
    const offer = await peerConn.createOffer();
    await peerConn.setLocalDescription(offer);
    await sendSignal(from, 'offer', offer);
    return;
  }
  if (t === 'call-decline') {
    setCallStateLabel('call declined');
    setTimeout(() => tearDownCall(false), 1500);
    return;
  }
  if (t === 'offer') {
    if (!peerConn) return;
    await peerConn.setRemoteDescription(new RTCSessionDescription(p));
    for (const c of pendingIceCandidates) {
      try { await peerConn.addIceCandidate(c); } catch (e) {}
    }
    pendingIceCandidates = [];
    const ans = await peerConn.createAnswer();
    await peerConn.setLocalDescription(ans);
    await sendSignal(from, 'answer', ans);
    return;
  }
  if (t === 'answer') {
    if (!peerConn) return;
    await peerConn.setRemoteDescription(new RTCSessionDescription(p));
    return;
  }
  if (t === 'candidate') {
    if (!peerConn || !peerConn.remoteDescription) {
      pendingIceCandidates.push(p);
    } else {
      try { await peerConn.addIceCandidate(p); } catch (e) { console.warn(e); }
    }
    return;
  }
  if (t === 'hangup') {
    setCallStateLabel('peer hung up');
    setTimeout(() => tearDownCall(false), 800);
    return;
  }
  if (t === 'nudge') {
    receiveNudge(from);
    return;
  }
}

// ===== Nudge =====
let _lastNudgeAt = 0;
async function sendNudge() {
  if (!selectedTargetUser) return;
  if (selectedTargetUser.username === myUsername) return;
  const now = Date.now();
  if (now - _lastNudgeAt < 30_000) {
    el('up-msg').textContent = `Cool it — wait ${Math.ceil((30000 - (now - _lastNudgeAt))/1000)}s before the next nudge.`;
    return;
  }
  _lastNudgeAt = now;
  await sendSignal(selectedTargetUser.username, 'nudge', { from: myUsername });
  // Echo the buzz locally so the sender feels something too (and confirms it sent)
  shakeChatWindow();
  playSound('nudge');
  el('up-msg').textContent = `👊 Nudge sent to ${selectedTargetUser.username}.`;
}
function receiveNudge(from) {
  shakeChatWindow();
  playSound('nudge');
  renderSystem(`👋 ${from} just nudged you!`);
  scrollBottom();
  // Toast even when window is unfocused
  showDesktopToast(from + ' nudged you', '👋 *buzz*');
}
function shakeChatWindow() {
  const target = document.querySelector('.chat-window');
  if (!target) return;
  target.classList.remove('shake');
  // Force reflow so the animation restarts even if it's already running
  void target.offsetWidth;
  target.classList.add('shake');
  setTimeout(() => target.classList.remove('shake'), 800);
}

join();
