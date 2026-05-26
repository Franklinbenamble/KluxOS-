// Tuning — Klux's LAN broadcast app.
//
// Receives broadcasts via /api/tuning/list polling. Sends via /api/tuning/send.
// 4 category filters, rich-text compose with per-character font/color/jiggle,
// image + video attachments. UDP LAN propagates between peers transparently.

function el(id) { return document.getElementById(id); }
function escapeHtml(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g,
    c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
function tnUser() { try { return JSON.parse(localStorage.getItem('kluxUser') || 'null'); } catch (e) { return null; } }
function tnToken() { return localStorage.getItem('kluxToken') || ''; }

const TN = {
  filters: { user: true, dev: true, server: true, cooked: true, transfer: true },
  messages: [],
  meta: { devs: [], mods: [] },
  status: { role: 'user', limit: 1, used_today: 0, can_send: true },
  lastTs: 0,
  pollTimer: null,
};

// Per-category visual treatment.
const TN_CAT = {
  user:     { label: 'User',     color: '#1F70CC', icon: '/aero/tuning-bubble.svg' },
  dev:      { label: 'Dev',      color: '#7C3FBF', icon: '/aero/tuning-shield.svg' },
  server:   { label: 'Server',   color: '#2A8E2E', icon: '/aero/tuning-engineering.svg' },
  cooked:   { label: 'Cooked',   color: '#C32616', icon: '/aero/tuning-pan.svg' },
  transfer: { label: 'Transfer', color: '#B8860B', icon: '/aero/golden-key.svg' },
};

async function tnApi(path, body) {
  const me = (tnUser() || {}).username || '';
  try {
    const r = await fetch(path, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(Object.assign({ me, token: tnToken() }, body || {}))
    });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) return { _err: d.error || ('HTTP ' + r.status), _status: r.status, ...d };
    return d;
  } catch (e) { return { _err: e.message }; }
}

function tnToggle(cat) {
  TN.filters[cat] = !TN.filters[cat];
  const btn = document.querySelector(`.tuning-filter[data-cat="${cat}"]`);
  if (btn) btn.classList.toggle('active', TN.filters[cat]);
  tnPaintFeed();
}

async function tnRefresh() {
  if (!tnUser()) {
    el('tuning-feed').innerHTML =
      '<div class="subtle" style="padding:14px">Sign in via KluxOS first.</div>';
    return;
  }
  const d = await tnApi('/api/tuning/list');
  if (d._err) {
    const hint = (d._status === 404)
      ? ' — the broadcast endpoint is missing on the server. Restart <code>python app.py</code> (the launcher needs to reload the new routes).'
      : '';
    el('tuning-feed').innerHTML =
      '<div class="msg">Could not tune in: ' + escapeHtml(d._err) + hint + '</div>';
    return;
  }
  const oldTs = TN.lastTs;
  const myName = ((tnUser() || {}).username || '').toLowerCase();
  TN.messages = d.messages || [];
  TN.meta = d.meta || { devs: [], mods: [] };
  TN.lastTs = Math.max(TN.lastTs, ...(TN.messages.map(m => m.ts || 0)), 0);
  // Notification: every broadcast newer than the last poll that isn't from
  // me bumps the OS-level Tuning counter. Sound default is silent — counter
  // still runs; user flips it on via the toolbar button.
  if (oldTs > 0 && window.KluxNotify) {
    const fresh = TN.messages.filter(m =>
      (m.ts || 0) > oldTs && (m.from || '').toLowerCase() !== myName);
    if (fresh.length > 0) {
      const head = fresh[0];
      KluxNotify.bump('tuning', {
        title: 'Tuning · ' + (fresh.length > 1 ? (fresh.length + ' new broadcasts') : 'new broadcast'),
        text: ((head.from || 'system') + ': ' + (head.html || '').replace(/<[^>]+>/g, '').slice(0, 100)),
      });
    }
  }
  tnPaintOnline();
  tnPaintFeed();
  tnRefreshStatus();
  _tnPaintSoundBtn();
}

function _tnPaintSoundBtn() {
  const lbl = el('tn-sound-label');
  if (!lbl || !window.KluxNotify) return;
  const on = KluxNotify.isSoundOn('tuning');
  lbl.innerHTML = on ? '&#128276; sound on' : '&#128263; silent';
}
function tnToggleNotify() {
  if (!window.KluxNotify) return;
  KluxNotify.toggleSound('tuning');
  _tnPaintSoundBtn();
}

async function tnRefreshStatus() {
  const s = await tnApi('/api/tuning/status');
  if (s && !s._err) TN.status = s;
  const q = el('tuning-quota');
  if (q) {
    if (TN.status.limit >= 1000) {
      q.textContent = '∞ broadcasts (' + TN.status.role + ')';
      q.classList.remove('depleted');
    } else {
      q.textContent = (TN.status.limit - TN.status.used_today) + ' / ' + TN.status.limit + ' today';
      q.classList.toggle('depleted', !TN.status.can_send);
    }
  }
  const sendBtn = el('tuning-send');
  if (sendBtn) sendBtn.disabled = !TN.status.can_send;
}

function tnPaintOnline() {
  const c = el('tuning-online');
  if (!c) return;
  const onlineDevs = (TN.meta.devs || []).filter(d => d.online);
  const onlineMods = (TN.meta.mods || []).filter(d => d.online);
  const allDevs = TN.meta.devs || [];
  const allMods = TN.meta.mods || [];
  const bits = [];
  if (onlineDevs.length) {
    bits.push('<span class="tuning-online-dev">' +
      onlineDevs.map(d => '&#x2727; ' + escapeHtml(d.username)).join(' &middot; ') +
      '</span>');
  } else if (allDevs.length) {
    bits.push('<span class="tuning-online-off">dev: ' + escapeHtml(allDevs[0].username) + ' (off)</span>');
  }
  if (onlineMods.length) {
    bits.push('<span class="tuning-online-mod">' +
      onlineMods.map(m => '&#x2731; ' + escapeHtml(m.username)).join(' &middot; ') +
      '</span>');
  } else if (allMods.length) {
    bits.push('<span class="tuning-online-off">' + allMods.length + ' mod(s) offline</span>');
  }
  c.innerHTML = bits.join(' &nbsp; ') || '<span class="tuning-online-off">no mods/dev yet</span>';
}

function tnPaintFeed() {
  const c = el('tuning-feed');
  const visible = TN.messages.filter(m => TN.filters[m.kind || 'server']);
  if (!visible.length) {
    c.innerHTML = '<div class="subtle" style="padding:14px">No broadcasts in your selected categories.</div>';
    return;
  }
  c.innerHTML = visible.map(m => {
    const cat = TN_CAT[m.kind || 'server'] || TN_CAT.server;
    const ts = m.ts ? new Date(m.ts * 1000).toLocaleString() : '';
    // Build the OS-level profile snapshot the server attached at send time.
    // System events ('server'/'cooked') usually have no avatar — KluxOSInfo
    // handles the missing-field case gracefully.
    const profile = {
      username: m.from || 'system',
      role:     m.from_role || 'user',
      avatar:   m.from_avatar || '',
      bio:      m.from_bio || '',
      flag:     m.from_flag || '',
      guilds:   m.from_guild ? [m.from_guild] : [],
    };
    const isClickable = (m.from && m.from !== 'system' && !m.from_banned);
    const senderInner = (window.KluxOSInfo && m.from && m.from !== 'system')
      ? KluxOSInfo.renderInline(profile)
      : `<span class="tuning-from-red">${escapeHtml(m.from || 'system')}</span>`;
    const senderHtml = isClickable
      ? `<span class="klux-name-clickable" style="cursor:pointer" onclick="event.stopPropagation(); KluxProfile && KluxProfile.open('${escapeHtml(m.from)}')">${senderInner}</span>`
      : senderInner;
    const guildBadge = (window.KluxOSInfo && m.from_guild)
      ? KluxOSInfo.guildBadge(profile) : '';
    // Delete: who's allowed to whack this post.
    //   dev  → any post
    //   mod  → their own + user-kind posts (not dev/system/cooked/transfer)
    //   user → their own only
    const myRole = (TN.status.role || 'user').toLowerCase();
    const myName = ((tnUser() || {}).username || '').toLowerCase();
    const isOwn  = (m.from || '').toLowerCase() === myName;
    const isUserPost = (m.kind === 'user') || ((m.from_role || '') === 'user');
    let canDelete = false;
    if (myRole === 'dev') canDelete = true;
    else if (myRole === 'mod') canDelete = isOwn || isUserPost;
    else canDelete = isOwn;
    const delBtn = canDelete
      ? `<button class="tuning-del" title="Delete this broadcast" onclick="tnDelete('${escapeHtml(m.id)}')">&times;</button>`
      : '';
    // Vote pill
    const myVote = m.my_vote || 0;
    const score = (typeof m.score === 'number') ? m.score : 0;
    const voteHtml = `<div class="tuning-votes">
      <button class="tuning-vote-up ${myVote === 1 ? 'on' : ''}" title="Upvote"
              onclick="tnVote('${escapeHtml(m.id)}', ${myVote === 1 ? 0 : 1})">&#9650;</button>
      <span class="tuning-score${score > 0 ? ' pos' : score < 0 ? ' neg' : ''}">${score}</span>
      <button class="tuning-vote-down ${myVote === -1 ? 'on' : ''}" title="Downvote"
              onclick="tnVote('${escapeHtml(m.id)}', ${myVote === -1 ? 0 : -1})">&#9660;</button>
    </div>`;
    return `<div class="tuning-card cat-${m.kind || 'server'}" style="--cat:${cat.color}">
      ${voteHtml}
      <img class="tuning-card-icon" src="${cat.icon}" alt="${cat.label}">
      <div class="tuning-card-body">
        <div class="tuning-card-meta">
          <span class="tuning-card-cat" style="background:${cat.color}">${cat.label}</span>
          ${senderHtml}
          <span class="tuning-card-ts">${escapeHtml(ts)}</span>
          ${delBtn}
        </div>
        ${guildBadge ? `<div class="tuning-card-guild">${guildBadge}</div>` : ''}
        <div class="tuning-card-html">${m.html || ''}</div>
      </div>
    </div>`;
  }).join('');
}

async function tnDelete(id) {
  if (!confirm('Delete this broadcast?')) return;
  const r = await tnApi('/api/tuning/delete', { id });
  if (r._err) { alert(r._err); return; }
  // Optimistic: drop locally so the next poll already shows it gone.
  TN.messages = TN.messages.filter(m => m.id !== id);
  tnPaintFeed();
}

async function tnVote(id, vote) {
  const r = await tnApi('/api/tuning/vote', { id, vote });
  if (r._err) { alert(r._err); return; }
  // Update the local cache so UI stays snappy until next poll.
  const m = TN.messages.find(x => x.id === id);
  if (m) {
    m.my_vote = (typeof r.my_vote === 'number') ? r.my_vote : vote;
    m.up = r.up; m.down = r.down; m.score = r.score;
  }
  tnPaintFeed();
}

// ---- Compose ----
function tnRtCmd(cmd, value) {
  el('tuning-editor').focus();
  try { document.execCommand(cmd, false, value); } catch (e) {}
}
function tnWrapClass(klass) {
  el('tuning-editor').focus();
  const sel = window.getSelection();
  if (!sel || sel.isCollapsed) {
    el('tuning-msg').textContent = 'Select some text first to apply ' + klass + '.';
    return;
  }
  const range = sel.getRangeAt(0);
  const span = document.createElement('span');
  span.className = klass;
  try {
    span.appendChild(range.extractContents());
    range.insertNode(span);
    sel.removeAllRanges();
    el('tuning-msg').textContent = '';
  } catch (e) {
    el('tuning-msg').textContent = 'Could not apply ' + klass + ': ' + e.message;
  }
}
function tnAttachImage() { el('tuning-image-file').click(); }
function tnAttachVideo() { el('tuning-video-file').click(); }
function _tnInsertHtml(html) {
  const editor = el('tuning-editor');
  if (window.KluxRichInsert) {
    window.KluxRichInsert.insertHTML(editor, html);
    return;
  }
  editor.focus();
  try { document.execCommand('insertHTML', false, html); }
  catch (e) { editor.innerHTML += html; }
}
async function _tnReadFile(f) {
  return new Promise(res => {
    const fr = new FileReader();
    fr.onload = () => res(fr.result);
    fr.readAsDataURL(f);
  });
}
async function _tnUpload(kind, dataUrl) {
  try {
    const r = await fetch('/api/upload', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ me: (tnUser() || {}).username, token: tnToken(), kind, data: dataUrl })
    });
    const d = await r.json();
    if (!r.ok) return { _err: d.error || ('HTTP ' + r.status) };
    return d;
  } catch (e) { return { _err: e.message }; }
}
async function tnOnImagePicked() {
  const f = el('tuning-image-file').files[0];
  if (!f) return;
  if (f.size > 10_000_000) { el('tuning-msg').textContent = 'Image too large (max 10 MB)'; return; }
  el('tuning-msg').textContent = 'Uploading image…';
  const dataUrl = await _tnReadFile(f);
  const d = await _tnUpload('image', dataUrl);
  if (d._err) { el('tuning-msg').textContent = d._err; return; }
  _tnInsertHtml(`<img src="${d.url}" alt="" style="max-width:280px">`);
  el('tuning-msg').textContent = '';
  el('tuning-image-file').value = '';
}
async function tnOnVideoPicked() {
  const f = el('tuning-video-file').files[0];
  if (!f) return;
  if (f.size > 100_000_000) { el('tuning-msg').textContent = 'Video too large (max 100 MB)'; return; }
  el('tuning-msg').textContent = 'Uploading video…';
  const dataUrl = await _tnReadFile(f);
  const d = await _tnUpload('video', dataUrl);
  if (d._err) { el('tuning-msg').textContent = d._err; return; }
  _tnInsertHtml(`<video src="${d.url}" controls style="max-width:320px"></video>`);
  el('tuning-msg').textContent = '';
  el('tuning-video-file').value = '';
}
// ---- Giphy ----
function tnAttachGiphy() {
  const dlg = el('tuning-giphy-dialog');
  document.body.appendChild(dlg);
  dlg.style.display = 'flex';
  el('tuning-giphy-msg').textContent = '';
  el('tuning-giphy-res').innerHTML = '';
  el('tuning-giphy-q').value = '';
  tnGiphyTrending();
}
function tnCloseGiphy() { el('tuning-giphy-dialog').style.display = 'none'; }
async function tnGiphySearch() {
  const q = el('tuning-giphy-q').value.trim();
  if (!q) return tnGiphyTrending();
  el('tuning-giphy-msg').textContent = 'Searching…';
  try {
    const r = await fetch(`/api/giphy/search?q=${encodeURIComponent(q)}&limit=24&rating=pg-13`);
    const d = await r.json();
    if (!r.ok || !d.data) { el('tuning-giphy-msg').textContent = 'Giphy error: ' + (d.error || d.message || r.status); return; }
    _tnPaintGiphy(d.data);
  } catch (e) { el('tuning-giphy-msg').textContent = 'Network: ' + e.message; }
}
async function tnGiphyTrending() {
  el('tuning-giphy-msg').textContent = 'Loading trending…';
  try {
    const r = await fetch('/api/giphy/trending?limit=24&rating=pg-13');
    const d = await r.json();
    if (!r.ok || !d.data) { el('tuning-giphy-msg').textContent = 'Giphy error: ' + (d.error || d.message || r.status); return; }
    _tnPaintGiphy(d.data);
  } catch (e) { el('tuning-giphy-msg').textContent = 'Network: ' + e.message; }
}
function _tnPaintGiphy(items) {
  el('tuning-giphy-msg').textContent = items.length + ' result(s) — click to insert';
  const c = el('tuning-giphy-res');
  c.innerHTML = '';
  for (const it of items) {
    const url = (it.images && it.images.fixed_width && it.images.fixed_width.url) || it.url;
    const fullUrl = (it.images && it.images.original && it.images.original.url) || url;
    const im = document.createElement('img');
    im.src = url; im.className = 'giphy-thumb'; im.title = it.title || '';
    im.onclick = () => {
      _tnInsertHtml(`<img src="${fullUrl}" alt="" style="max-width:280px">`);
      tnCloseGiphy();
    };
    c.appendChild(im);
  }
}

async function tnSend() {
  const html = el('tuning-editor').innerHTML.trim();
  if (!html) { el('tuning-msg').textContent = 'Type a broadcast first.'; return; }
  const role = TN.status.role || 'user';
  // Users only ever post 'user' kind; dev/mod default to 'dev'.
  const kind = (role === 'user') ? 'user' : 'dev';
  el('tuning-msg').textContent = 'Broadcasting…';
  const r = await tnApi('/api/tuning/send', { html, kind });
  if (r._err) {
    el('tuning-msg').textContent = r._err
      + (r._status === 429 && r.day ? ' (resets next day)' : '');
    tnRefreshStatus();
    return;
  }
  el('tuning-editor').innerHTML = '';
  el('tuning-msg').textContent = 'Broadcast out!';
  setTimeout(() => { el('tuning-msg').textContent = ''; }, 1500);
  tnRefresh();
}

window.addEventListener('load', () => {
  tnRefresh();
  // The user is looking at the feed now — clear any unread counter on the
  // desktop badge.
  if (window.KluxNotify) KluxNotify.reset('tuning');
  // Re-poll every 4s while the window is open. This is cheap and keeps the
  // feed live without needing WebSockets. UDP propagation across the LAN is
  // basically instant; the poll just surfaces what the local server now has.
  TN.pollTimer = setInterval(tnRefresh, 4000);
});
window.addEventListener('beforeunload', () => {
  if (TN.pollTimer) clearInterval(TN.pollTimer);
});
