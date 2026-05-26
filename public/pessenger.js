// Pessenger — guilds + clubs across the LAN.

function el(id) { return document.getElementById(id); }
function esc(s) { return String(s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])); }
function escAttr(s) { return String(s).replace(/"/g, '&quot;'); }
function getUser() { try { return JSON.parse(localStorage.getItem('kluxUser') || 'null'); } catch (e) { return null; } }
function getToken() { return localStorage.getItem('kluxToken') || ''; }

const PE = {
  tab: 'mine',
  guilds: [],
  users: [],
  selectedGuildId: null,
  editingGuild: null,    // when set in create modal, we're editing existing
  drawingLogo: null,     // data URL when paint canvas has output
  pendingJoinRequests: new Set(),  // guild ids we've sent a join-request to this session
};

async function api(path, body) {
  const me = (getUser() || {}).username;
  const tok = getToken();
  try {
    const r = await fetch(path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(Object.assign({ me, token: tok }, body || {}))
    });
    const d = await r.json();
    if (!r.ok) { throw new Error(d.error || ('HTTP ' + r.status)); }
    return d;
  } catch (e) {
    return { _err: e.message };
  }
}

async function refresh() {
  const u = getUser();
  if (!u) {
    el('pe-list').innerHTML = '<div class="subtle" style="padding:14px">Sign in via KluxOS first.</div>';
    return;
  }
  const [g, p] = await Promise.all([
    api('/api/guild/list'),
    api('/api/guild/users'),
  ]);
  PE.guilds = (g && g.guilds) || [];
  PE.users  = (p && p.users) || [];
  paintList();
  if (PE.selectedGuildId) {
    const g2 = PE.guilds.find(x => x.id === PE.selectedGuildId);
    if (g2) paintDetail(g2);
  }
}

function peSwitchTab(t) {
  PE.tab = t;
  document.querySelectorAll('.pe-tab').forEach(b => b.classList.toggle('active', b.dataset.tab === t));
  paintList();
}

function paintList() {
  const c = el('pe-list');
  const me = (getUser() || {}).username || '';
  if (PE.tab === 'people') {
    if (!PE.users.length) { c.innerHTML = '<div class="subtle" style="padding:14px">No users known yet.</div>'; return; }
    c.innerHTML = PE.users.map(u => {
      const tag = u.os_ban
        ? '<span class="os-banned-tag">[BANNED]</span>'
        : (u.os_timeout ? '<span class="os-timeout-tag">[TIME OUT]</span>' : '');
      const roleTag = (window.KluxOSInfo) ? KluxOSInfo.roleTag(u.role) : '';
      const avatarUrl = (window.KluxOSInfo)
        ? KluxOSInfo.avatarUrl(u) : (u.avatar || '/icons/user-app.svg');
      return `
      <button class="pe-user-row${u.os_ban ? ' os-banned' : ''}" onclick="peShowUser('${escAttr(u.username)}')">
        <img class="pe-avatar" src="${avatarUrl}">
        <div style="flex:1; min-width:0">
          <div class="pe-user-name klux-name-${esc((u.role||'user').toLowerCase())}">${esc(u.username)} ${roleTag} ${(typeof kluxFlagFromCode === 'function') ? kluxFlagFromCode(u.flag) : ''} ${tag}</div>
          <div class="pe-user-bio">${esc(((u.bio || '').replace(/<[^>]+>/g,'')).slice(0, 60))}</div>
          ${(u.guilds || []).length
            ? '<div class="pe-user-guilds">' + u.guilds.map(g =>
                `<span class="pe-user-guildtag" style="border-color:${g.color || '#1F70CC'}; color:${g.color || '#1F70CC'}">${esc(g.name)} &middot; ${esc(g.role || 'Member')}</span>`).join('') + '</div>'
            : '<div class="pe-user-noguild subtle">no guilds yet</div>'}
        </div>
      </button>
    `;}).join('');
    return;
  }
  let list = PE.guilds;
  if (PE.tab === 'mine') list = PE.guilds.filter(g => g.my_member);
  if (!list.length) {
    c.innerHTML = PE.tab === 'mine'
      ? `<div class="subtle" style="padding:14px">You're not in any guild yet. Click <b>Create guild</b> or check <b>All Guilds</b> for ones to join.</div>`
      : `<div class="subtle" style="padding:14px">No guilds on the LAN yet.</div>`;
    return;
  }
  c.innerHTML = list.map(g => `
    <button class="pe-guild-row${g.id === PE.selectedGuildId ? ' active' : ''}" onclick="peShowGuild('${escAttr(g.id)}')" style="border-left-color:${g.color || '#1F70CC'}">
      <img class="pe-guild-logo" src="${g.logo || '/icons/pessenger.svg'}" onerror="this.src='/icons/pessenger.svg'">
      <div style="flex:1; min-width:0">
        <div class="pe-guild-name" style="color:${g.color || '#1F70CC'}">${esc(g.name)}</div>
        <div class="pe-guild-meta">
          <b>${(g.members || []).length}</b> member${(g.members || []).length === 1 ? '' : 's'}
          ${g.my_member ? ` &middot; <span class="pe-mine-tag">you · ${esc(g.my_role || 'Member')}</span>` : ''}
        </div>
      </div>
    </button>
  `).join('');
}

function peShowGuild(gid) {
  PE.selectedGuildId = gid;
  paintList();
  const g = PE.guilds.find(x => x.id === gid);
  if (g) paintDetail(g);
}
function peShowUser(uname) {
  const u = PE.users.find(x => x.username.toLowerCase() === uname.toLowerCase());
  if (!u) return;
  const me = (getUser() || {}).username || '';
  const isSelf = u.username.toLowerCase() === me.toLowerCase();
  // Any guild the viewer is currently a member of, where the target isn't
  // already in, is invitable. Server enforces the same rule.
  const targetGuildIds = new Set((u.guilds || []).map(g => g.id));
  const invitable = isSelf ? [] : PE.guilds.filter(g => {
    if (targetGuildIds.has(g.id)) return false;
    return (g.members || []).some(m => m.username.toLowerCase() === me.toLowerCase());
  });
  const _modTag = u.os_ban
    ? '<span class="os-banned-tag" style="margin-left:8px">[BANNED]</span>'
    : (u.os_timeout ? '<span class="os-timeout-tag" style="margin-left:8px">[TIME OUT]</span>' : '');
  const _roleTag = (window.KluxOSInfo) ? KluxOSInfo.roleTag(u.role) : '';
  const _avatarUrl = (window.KluxOSInfo)
    ? KluxOSInfo.avatarUrl(u) : (u.avatar || '/icons/user-app.svg');
  el('pe-detail').innerHTML = `
    <div class="pe-detail-header${u.os_ban ? ' os-banned' : ''}">
      <img class="pe-detail-logo" src="${_avatarUrl}">
      <div>
        <div class="pe-detail-title klux-name-${esc((u.role||'user').toLowerCase())}">${esc(u.username)} ${_roleTag} ${(typeof kluxFlagFromCode === 'function') ? kluxFlagFromCode(u.flag) : ''}${_modTag}</div>
        <div class="pe-detail-sub klux-bio-rich">${u.bio || ''}</div>
      </div>
    </div>
    <h3>Guilds</h3>
    ${(u.guilds || []).length === 0
      ? '<div class="subtle">No guilds yet.</div>'
      : `<div class="pe-user-guilds">${u.guilds.map(g =>
            `<button class="pe-user-guildtag clickable" style="border-color:${g.color || '#1F70CC'}; color:${g.color || '#1F70CC'}" onclick="peShowGuild('${escAttr(g.id)}')">
               ${esc(g.name)} &middot; ${esc(g.role || 'Member')} &middot; Token ${g.token ?? '?'}
             </button>`).join('')}</div>`}
    ${invitable.length === 0 ? '' : `
      <h3>Invite to my guild</h3>
      <div class="pe-user-guilds">
        ${invitable.map(g =>
          `<button class="btn small primary" style="border-color:${g.color || '#1F70CC'}"
                   onclick="peAddMember('${escAttr(g.id)}','${escAttr(u.username)}')">
             &#10148; Invite to ${esc(g.name)}
           </button>`).join('')}
      </div>
      <div class="subtle" style="margin-top:4px">
        The invite arrives in ${esc(u.username)}'s FoxEmail &rarr; Guild invites. They choose Accept or Decline.
      </div>`}
  `;
}

function paintDetail(g) {
  const me = (getUser() || {}).username || '';
  const canManage = (g.creator || '').toLowerCase() === me.toLowerCase()
    || ((g.members || []).find(m => m.username.toLowerCase() === me.toLowerCase()) || {}).token >= 100;
  const isCreator = (g.creator || '').toLowerCase() === me.toLowerCase();
  const memberRow = (g.members || []).find(m => m.username.toLowerCase() === me.toLowerCase());
  const styleColor = g.color || '#1F70CC';

  el('pe-detail').innerHTML = `
    <div class="pe-detail-header" style="border-bottom-color:${styleColor}">
      <img class="pe-detail-logo" src="${g.logo || '/icons/pessenger.svg'}" onerror="this.src='/icons/pessenger.svg'">
      <div style="flex:1">
        <div class="pe-detail-title" style="color:${styleColor}">${esc(g.name)}</div>
        <div class="pe-detail-sub">Founded by <b>${esc(g.creator || '?')}</b> &middot; ${(g.members || []).length} member(s)</div>
      </div>
      <div style="display:flex; gap:6px; flex-direction: column; align-items: flex-end;">
        ${canManage ? `<button class="btn small" onclick="peOpenEdit('${escAttr(g.id)}')">&#9998; Edit</button>` : ''}
        <button class="btn small pe-key-btn" onclick="peOpenRanking('${escAttr(g.id)}')"
                title="View members ranked by token (golden key → transfer ownership)">
          <img src="/aero/golden-key.svg" class="pe-key-icon" alt="key">
          Rankings
        </button>
        ${memberRow && !isCreator ? `<button class="btn small" onclick="peLeaveGuild('${escAttr(g.id)}')">&#9001; Leave</button>` : ''}
        ${isCreator ? `<button class="btn small danger" onclick="peDeleteGuild('${escAttr(g.id)}')">&#128465; Disband</button>` : ''}
        ${!memberRow && !isCreator ? (
          (PE.pendingJoinRequests && PE.pendingJoinRequests.has(g.id))
            ? `<button class="btn small" disabled>&#9203; Request pending</button>`
            : `<button class="btn small primary" onclick="peRequestJoin('${escAttr(g.id)}')">&#10004; Request to join</button>`
        ) : ''}
      </div>
    </div>

    <h3>Members</h3>
    ${canManage ? `
      <div class="pe-max-token-row">
        <label>Token cap for this guild:</label>
        <input type="number" id="pe-max-token-${esc(g.id)}" class="input" min="1" max="1000000"
               value="${parseInt(g.max_token || 100, 10)}" style="width:100px"
               onblur="peSetMaxToken('${escAttr(g.id)}', this.value)">
        <span class="subtle">(no upper limit — set as high as you want)</span>
      </div>` : ''}
    <div class="pe-members">
      ${(g.members || []).sort((a,b) => (b.token||0)-(a.token||0)).map(m => {
        const cap = parseInt(g.max_token || 100, 10);
        return `
        <div class="pe-member-row" style="border-left-color:${styleColor}">
          <img class="pe-avatar" src="${(PE.users.find(u => u.username.toLowerCase() === m.username.toLowerCase()) || {}).avatar || '/icons/user-app.svg'}">
          <div style="flex:1; min-width:0">
            <div class="pe-member-name"><span class="klux-name-clickable" style="cursor:pointer;text-decoration:underline" onclick="event.stopPropagation(); window.KluxProfile && KluxProfile.open('${escAttr(m.username)}')">${esc(m.username)}</span> ${m.username.toLowerCase() === (g.creator||'').toLowerCase() ? '<span class="pe-creator-tag">creator</span>' : ''}</div>
            <div class="pe-member-role" style="color:${styleColor}">${esc(m.role || 'Member')}</div>
          </div>
          <div class="pe-token-cell">
            <div class="pe-token-label">Token <b>${m.token ?? 0}</b>/${cap}</div>
            ${canManage && m.username.toLowerCase() !== (g.creator||'').toLowerCase()
              ? `<input type="number" min="0" max="${cap}" step="1" value="${m.token || 0}" class="pe-token-input"
                       onchange="peSetToken('${escAttr(g.id)}','${escAttr(m.username)}', this.value)">`
              : ''}
          </div>
          ${canManage && m.username.toLowerCase() !== (g.creator||'').toLowerCase()
            ? `<button class="btn tiny danger" onclick="peKick('${escAttr(g.id)}','${escAttr(m.username)}')">Kick</button>`
            : ''}
        </div>`;
      }).join('')}
    </div>

    ${canManage ? `
      <div class="subtle" style="margin-top:8px">
        To invite people, open their profile on the <b>People</b> tab and click <i>Invite to my guild</i>.
        Non-members can also send a <i>Request to join</i> from this page; you'll see it in FoxEmail &rarr; Guild invites.
      </div>` : ''}

    <h3>Roles (Token thresholds)</h3>
    <div class="pe-roles-grid" id="pe-roles-grid-${esc(g.id)}">
      ${(g.roles || []).map((r,i) => `
        <div class="pe-role-card" style="border-color:${r.color || styleColor}">
          ${canManage ? `
            <input class="pe-role-name-input" data-gid="${esc(g.id)}" data-idx="${i}" data-field="name"
                   value="${esc(r.name)}" maxlength="32" style="color:${r.color || styleColor}"
                   onblur="peAutoSaveRoles('${esc(g.id)}')"
                   onkeydown="if(event.key==='Enter'){event.preventDefault();this.blur();}">
            <div class="pe-role-min">Token &ge;
              <input type="number" min="0" max="${parseInt(g.max_token || 100, 10)}" class="pe-role-min-input"
                     data-gid="${esc(g.id)}" data-idx="${i}" data-field="min_token"
                     value="${r.min_token}" style="width:72px"
                     onblur="peAutoSaveRoles('${esc(g.id)}')">
            </div>
            <input type="color" class="pe-role-color-input"
                   data-gid="${esc(g.id)}" data-idx="${i}" data-field="color"
                   value="${r.color || styleColor}" title="Role color"
                   onchange="peAutoSaveRoles('${esc(g.id)}')">
            <button class="btn tiny danger" onclick="peDeleteRole('${esc(g.id)}', ${i})">&times;</button>
          ` : `
            <div class="pe-role-name" style="color:${r.color || styleColor}">${esc(r.name)}</div>
            <div class="pe-role-min">Token &ge; ${r.min_token}</div>
          `}
        </div>
      `).join('')}
      ${canManage ? `
        <button class="pe-role-add" onclick="peAddRole('${esc(g.id)}')">+ Add role</button>
      ` : ''}
    </div>
    ${canManage ? `
      <div class="btn-row" style="margin-top:8px">
        <button class="btn small primary" onclick="peSaveRoles('${esc(g.id)}')">&#128190; Save role list</button>
      </div>` : ''}
    <div class="subtle" style="margin-top:6px">
      Token is the modern way to express <b>delegation</b> &mdash; who is more responsible, not "who's the boss".
      Members are auto-assigned to the highest role whose <em>Token &ge;</em> threshold they meet.
    </div>

    <h3>Guild chat server</h3>
    <div class="pe-host-row">
      ${isCreator ? `
        <button class="btn small primary" onclick="peHostGuild('${esc(g.id)}')">&#9788; Host this guild's chat server</button>
        <button class="btn small" onclick="peStopHostGuild()">&#9899; Stop hosting</button>
        <span class="subtle">When you host, members will see the guild server in Klux Messenger&rsquo;s "My Guilds" tab.</span>
      ` : `
        <span class="subtle">Only the founder (<b>${esc(g.creator)}</b>) can host this guild's chat server. When they're online, look in Klux Messenger &rarr; My Guilds.</span>
      `}
    </div>
  `;
}

// ===== role editor helpers =====
function peCollectRoles(gid) {
  const grid = document.getElementById('pe-roles-grid-' + gid);
  if (!grid) return null;
  const cards = grid.querySelectorAll('.pe-role-card');
  const g = PE.guilds.find(x => x.id === gid);
  const cap = g ? parseInt(g.max_token || 100, 10) : 100;
  const out = [];
  cards.forEach(card => {
    const ni = card.querySelector('.pe-role-name-input');
    const mi = card.querySelector('.pe-role-min-input');
    const ci = card.querySelector('.pe-role-color-input');
    if (!ni || !mi) return;
    out.push({
      // Server allows 32 chars; match it client-side so users can use full
      // role names. The old 24-char client clamp was the silent culprit
      // making short role-name edits "look like they didn't save".
      name: (ni.value || 'Role').slice(0, 32),
      min_token: Math.max(0, Math.min(cap, parseInt(mi.value, 10) || 0)),
      color: (ci && ci.value) || '#888',
    });
  });
  return out;
}
async function peSaveRoles(gid) {
  const roles = peCollectRoles(gid);
  if (!roles) return;
  // Sort descending by min_token so the highest tier comes first
  roles.sort((a, b) => b.min_token - a.min_token);
  const r = await api('/api/guild/update', { id: gid, roles });
  if (r._err) { alert(r._err); return; }
  await refresh();
  peShowGuild(gid);
}
// Auto-save: triggered on blur of any role input so the user doesn't have
// to remember to hit "Save role list". Silent — no alerts unless there's
// an actual error.
let _peSaveTimer = null;
function peAutoSaveRoles(gid) {
  clearTimeout(_peSaveTimer);
  _peSaveTimer = setTimeout(async () => {
    const roles = peCollectRoles(gid);
    if (!roles) return;
    roles.sort((a, b) => b.min_token - a.min_token);
    const r = await api('/api/guild/update', { id: gid, roles });
    if (r._err) { alert(r._err); return; }
    // Update PE.guilds in place without a full repaint (would steal focus
    // from any input the user is still typing in).
    if (r.guild) {
      const idx = PE.guilds.findIndex(x => x.id === gid);
      if (idx >= 0) PE.guilds[idx] = r.guild;
    }
  }, 250);
}
async function peSetMaxToken(gid, raw) {
  const n = parseInt(raw, 10);
  if (!isFinite(n) || n < 1) return;
  const r = await api('/api/guild/update', { id: gid, max_token: n });
  if (r._err) { alert(r._err); return; }
  await refresh();
  peShowGuild(gid);
}
function peAddRole(gid) {
  const g = PE.guilds.find(x => x.id === gid);
  if (!g) return;
  g.roles = g.roles || [];
  g.roles.push({ name: 'New role', min_token: 25, color: g.color || '#1F70CC' });
  paintDetail(g);
}
function peDeleteRole(gid, idx) {
  const g = PE.guilds.find(x => x.id === gid);
  if (!g || !g.roles) return;
  if (g.roles.length <= 1) { alert('A guild needs at least one role.'); return; }
  g.roles.splice(idx, 1);
  paintDetail(g);
}

// ===== host guild server =====
async function peHostGuild(gid) {
  const g = PE.guilds.find(x => x.id === gid);
  if (!g) return;
  // Check if we're already hosting something
  try {
    const s = await fetch('/api/host-status').then(r => r.json());
    if (s.hosting) {
      if (!confirm('You are already hosting another room. Stop it and host this guild instead?')) return;
      await fetch('/api/stop-host', { method: 'POST' });
    }
  } catch (e) {}
  const me = getUser() || {};
  try {
    const r = await fetch('/api/host', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: g.name, host: me.username || 'host', guild_id: g.id })
    });
    const d = await r.json();
    if (!r.ok) { alert(d.error || 'Failed to host'); return; }
    alert('Now hosting "' + g.name + '" on port ' + d.port + '. Members can join via Klux Messenger → My Guilds.');
  } catch (e) { alert(e.message); }
}
async function peStopHostGuild() {
  await fetch('/api/stop-host', { method: 'POST' });
  alert('Guild chat server stopped.');
}

// ===== CREATE / EDIT =====
function peOpenCreate() {
  PE.editingGuild = null;
  PE.drawingLogo = null;
  el('pe-create-title').innerHTML = '&#10010; Create guild';
  el('pe-name').value = '';
  el('pe-color').value = '#1F8AC8';
  el('pe-logo-preview').src = '/icons/pessenger.svg';
  el('pe-logo-file').value = '';
  el('pe-create-msg').textContent = '';
  el('pe-draw-row').style.display = 'none';
  showModal('pe-create-dialog');
}
function peOpenEdit(gid) {
  const g = PE.guilds.find(x => x.id === gid);
  if (!g) return;
  PE.editingGuild = gid;
  PE.drawingLogo = null;
  el('pe-create-title').innerHTML = '&#9998; Edit ' + esc(g.name);
  el('pe-name').value = g.name;
  el('pe-color').value = g.color || '#1F8AC8';
  el('pe-logo-preview').src = g.logo || '/icons/pessenger.svg';
  el('pe-logo-file').value = '';
  el('pe-create-msg').textContent = '';
  el('pe-draw-row').style.display = 'none';
  showModal('pe-create-dialog');
}
function peCloseCreate() { hideModal('pe-create-dialog'); }

async function peSubmitCreate() {
  const name = el('pe-name').value.trim();
  const color = el('pe-color').value;
  const logoSrc = el('pe-logo-preview').src;
  // Only forward logo if it's a data URL or an /uploads path — not the default icon
  const logo = (logoSrc.startsWith('data:') || logoSrc.startsWith('/uploads')) ? logoSrc : '';
  if (!name) { el('pe-create-msg').textContent = 'Name is required'; return; }
  el('pe-create-msg').textContent = 'Working…';
  let r;
  if (PE.editingGuild) {
    r = await api('/api/guild/update', { id: PE.editingGuild, name, color, logo });
  } else {
    r = await api('/api/guild/create', { name, color, logo });
  }
  if (r._err) { el('pe-create-msg').textContent = r._err; return; }
  el('pe-create-msg').textContent = 'Saved!';
  peCloseCreate();
  await refresh();
  if (r.guild) peShowGuild(r.guild.id);
}

// Member ops
async function peSetToken(gid, target, val) {
  const r = await api('/api/guild/member/set-token', { id: gid, target, token_value: val });
  if (r._err) alert(r._err);
  refresh();
}
async function peKick(gid, target) {
  if (!confirm('Remove ' + target + ' from this guild?')) return;
  const r = await api('/api/guild/member/remove', { id: gid, target });
  if (r._err) alert(r._err);
  refresh();
}
async function peAddMember(gid, target) {
  // Used by the profile-based "Invite to my guild" buttons.
  if (!target) return;
  const r = await api('/api/guild/member/add', { id: gid, target });
  if (r._err) { alert(r._err); return; }
  alert('✉ Invite sent to ' + target + '. They\'ll see it in FoxEmail (Guild invites tab) and can accept or decline.');
  refresh();
}
// ===== Golden-key: member ranking + ownership transfer =====
function peOpenRanking(gid) {
  const g = PE.guilds.find(x => x.id === gid);
  if (!g) return;
  const me = (getUser() || {}).username || '';
  const isCreator = (g.creator || '').toLowerCase() === me.toLowerCase();
  // Sort by token desc, then by joined_at asc.
  const members = (g.members || []).slice().sort((a, b) =>
    ((b.token || 0) - (a.token || 0)) || ((a.joined_at || 0) - (b.joined_at || 0)));
  const cap = parseInt(g.max_token || 100, 10);
  // Build / replace modal each time so it reflects current data.
  let dlg = document.getElementById('pe-ranking-dialog');
  if (!dlg) {
    dlg = document.createElement('div');
    dlg.id = 'pe-ranking-dialog';
    dlg.className = 'modal-backdrop';
    document.body.appendChild(dlg);
  }
  dlg.innerHTML = `
    <div class="window" style="width: 520px; max-height: 86vh; overflow:auto;">
      <div class="title-bar">
        <span class="title-text">
          <img src="/aero/golden-key.svg" class="pe-key-icon" alt="">
          &nbsp;${esc(g.name)} — rankings
        </span>
        <div class="title-buttons">
          <button class="tb-btn close" onclick="peCloseRanking()">&#10005;</button>
        </div>
      </div>
      <div class="window-body">
        <div class="subtle" style="margin-bottom:10px">
          Members sorted from highest token to lowest. ${isCreator
            ? 'As the creator, you can transfer ownership to anyone else here.'
            : 'Only the current creator can transfer ownership.'}
        </div>
        <div class="pe-ranking-list">
          ${members.map((m, i) => {
            const isCurCreator = m.username.toLowerCase() === (g.creator||'').toLowerCase();
            const user = PE.users.find(u => u.username.toLowerCase() === m.username.toLowerCase()) || {};
            const av = user.avatar || '/icons/user-app.svg';
            return `
              <div class="pe-ranking-row${isCurCreator ? ' is-creator' : ''}">
                <div class="pe-ranking-rank">${i + 1}</div>
                <img class="pe-ranking-avatar" src="${av}">
                <div style="flex:1; min-width:0">
                  <div class="pe-ranking-name">${esc(m.username)}
                    ${isCurCreator ? '<span class="pe-creator-tag">creator</span>' : ''}
                  </div>
                  <div class="pe-ranking-role" style="color:${esc(g.color || '#1F70CC')}">
                    ${esc(m.role || 'Member')}
                  </div>
                </div>
                <div class="pe-ranking-token">
                  <span class="pe-ranking-token-num">${m.token ?? 0}</span>
                  <span class="subtle">/ ${cap}</span>
                </div>
                ${isCreator && !isCurCreator
                  ? `<button class="btn small pe-key-btn"
                             onclick="peTransferOwnership('${escAttr(g.id)}','${escAttr(m.username)}')"
                             title="Transfer the 'creator' title to this person">
                       <img src="/aero/golden-key.svg" class="pe-key-icon" alt="key">
                       Make creator
                     </button>`
                  : ''}
              </div>`;
          }).join('')}
        </div>
      </div>
    </div>
  `;
  dlg.style.display = 'flex';
}
function peCloseRanking() {
  const dlg = document.getElementById('pe-ranking-dialog');
  if (dlg) dlg.style.display = 'none';
}
async function peTransferOwnership(gid, newCreator) {
  const g = PE.guilds.find(x => x.id === gid);
  if (!g) return;
  const confirmed = confirm(
    'Transfer ownership of "' + g.name + '" to ' + newCreator + '?\n\n' +
    'You will stop being the creator. This cannot be undone except by ' +
    'asking ' + newCreator + ' to transfer it back.');
  if (!confirmed) return;
  const r = await api('/api/guild/transfer-ownership', { id: gid, new_creator: newCreator });
  if (r._err) { alert(r._err); return; }
  alert('Ownership transferred. ' + newCreator + ' is now the creator of "' + g.name + '".');
  peCloseRanking();
  await refresh();
  peShowGuild(gid);
}

async function peRequestJoin(gid) {
  const r = await api('/api/guild/request-join', { id: gid });
  if (r._err) { alert(r._err); return; }
  PE.pendingJoinRequests.add(gid);
  alert('✉ Join request sent. The founder will see it in FoxEmail → Guild invites.');
  const g = PE.guilds.find(x => x.id === gid);
  if (g) paintDetail(g);
}
async function peLeaveGuild(gid) {
  const me = (getUser() || {}).username;
  if (!confirm('Leave this guild?')) return;
  const r = await api('/api/guild/member/remove', { id: gid, target: me });
  if (r._err) alert(r._err);
  PE.selectedGuildId = null;
  refresh();
}
async function peDeleteGuild(gid) {
  if (!confirm('Disband this guild forever? This cannot be undone.')) return;
  const r = await api('/api/guild/delete', { id: gid });
  if (r._err) alert(r._err);
  PE.selectedGuildId = null;
  refresh();
}

// Logo upload (file)
function peLogoUpload() {
  const f = el('pe-logo-file').files[0];
  if (!f) return;
  if (f.size > 1_000_000) { el('pe-create-msg').textContent = 'Logo too large (max 1 MB)'; return; }
  const fr = new FileReader();
  fr.onload = () => { el('pe-logo-preview').src = fr.result; };
  fr.readAsDataURL(f);
}
function peClearLogo() { el('pe-logo-preview').src = '/icons/pessenger.svg'; }

// ===== Mini paint canvas =====
let _peCtx = null, _peDrawing = false, _peBrush = '#003B6F', _peSize = 8;
function peToggleDraw() {
  const row = el('pe-draw-row');
  if (row.style.display === 'none') {
    row.style.display = '';
    const cvs = el('pe-draw-canvas');
    _peCtx = cvs.getContext('2d');
    _peCtx.fillStyle = '#FFFFFF';
    _peCtx.fillRect(0, 0, cvs.width, cvs.height);
    cvs.onmousedown = (e) => { _peDrawing = true; peDrawPoint(e); };
    cvs.onmousemove = (e) => { if (_peDrawing) peDrawPoint(e); };
    cvs.onmouseup   = () => _peDrawing = false;
    cvs.onmouseleave = () => _peDrawing = false;
  } else {
    row.style.display = 'none';
  }
}
function peSetBrush(c) { _peBrush = c; }
function peSetSize(s) { _peSize = s; }
function peDrawPoint(e) {
  if (!_peCtx) return;
  const rect = e.target.getBoundingClientRect();
  const x = (e.clientX - rect.left) * (e.target.width / rect.width);
  const y = (e.clientY - rect.top) * (e.target.height / rect.height);
  _peCtx.fillStyle = _peBrush;
  _peCtx.beginPath();
  _peCtx.arc(x, y, _peSize / 2, 0, Math.PI * 2);
  _peCtx.fill();
}
function peDrawClear() {
  if (!_peCtx) return;
  const cvs = el('pe-draw-canvas');
  _peCtx.fillStyle = '#FFFFFF';
  _peCtx.fillRect(0, 0, cvs.width, cvs.height);
}
function peApplyDrawing() {
  const cvs = el('pe-draw-canvas');
  const dataUrl = cvs.toDataURL('image/png');
  el('pe-logo-preview').src = dataUrl;
  el('pe-draw-row').style.display = 'none';
}

// ===== modal helpers (mirror desktop helpers) =====
function showModal(id) {
  const m = el(id); if (!m) return;
  document.body.appendChild(m);
  m.style.display = 'flex';
  m.style.zIndex = '99999';
}
function hideModal(id) { const m = el(id); if (m) m.style.display = 'none'; }

window.addEventListener('load', refresh);
window.addEventListener('storage', (e) => {
  if (e.key === 'kluxUser' || e.key === 'kluxToken') refresh();
});
