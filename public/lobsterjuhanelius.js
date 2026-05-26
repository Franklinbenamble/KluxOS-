// LobsterJuhanelius_review — dev/mod inbox for FoxShell debug reports.

function el(id) { return document.getElementById(id); }
function escapeHtml(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g,
    c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
function lbUser()  { try { return JSON.parse(localStorage.getItem('kluxUser') || 'null'); } catch (e) { return null; } }
function lbToken() { return localStorage.getItem('kluxToken') || ''; }

const LB = { messages: [], selected: null };

async function lbApi(path, body) {
  const me = (lbUser() || {}).username || '';
  try {
    const r = await fetch(path, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(Object.assign({ me, token: lbToken() }, body || {}))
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

async function lbRefresh() {
  if (!lbUser()) {
    el('lobster-sidebar').innerHTML = '<div class="subtle" style="padding:14px">Sign in via KluxOS first.</div>';
    return;
  }
  const d = await lbApi('/api/lobster/list');
  if (d._err) {
    el('lobster-sidebar').innerHTML = '<div class="msg">Could not load: ' + escapeHtml(d._err) + '</div>';
    return;
  }
  LB.messages = d.messages || [];
  lbPaintSidebar();
  if (LB.selected) {
    const stillThere = LB.messages.find(m => m.id === LB.selected);
    if (stillThere) lbOpen(LB.selected);
    else { LB.selected = null; lbPaintDetailEmpty(); }
  }
}

function lbPaintSidebar() {
  const c = el('lobster-sidebar');
  if (!LB.messages.length) {
    c.innerHTML = '<div class="subtle" style="padding:14px">No debug reports yet. '
      + 'Users send these from FoxShell with "debugemail &lt;text&gt;".</div>';
    return;
  }
  c.innerHTML = '<div style="display:flex;justify-content:space-between;align-items:center;padding:4px 6px 8px">'
    + '<b>Reports (' + LB.messages.length + ')</b>'
    + '<button class="btn small" onclick="lbRefresh()">&#8635; Refresh</button>'
    + '</div>'
    + LB.messages.map(m => {
      const ts = new Date(m.ts * 1000).toLocaleString();
      const cls = 'lobster-row'
        + (!m.read && !m.resolved ? ' unread' : '')
        + (m.resolved ? ' resolved' : '')
        + (LB.selected === m.id ? ' active' : '');
      const badge = m.resolved
        ? ' <span class="lobster-pill-resolved">resolved</span>'
        : (!m.read ? ' <span class="lobster-pill-unread">new</span>' : '');
      return `<button class="${cls}" onclick="lbOpen('${escapeHtml(m.id)}')">
        <div class="lobster-row-from">${escapeHtml(m.from)}${badge}</div>
        <div class="lobster-row-ts">${escapeHtml(ts)}</div>
        <div class="lobster-row-snip">${escapeHtml((m.text || '').slice(0, 80))}</div>
      </button>`;
    }).join('');
}

function lbPaintDetailEmpty() {
  el('lobster-detail').innerHTML =
    '<div class="subtle" style="padding:20px; text-align:center">Pick a report on the left to read it.</div>';
}

async function lbOpen(id) {
  const m = LB.messages.find(x => x.id === id);
  if (!m) return;
  LB.selected = id;
  // Mark as read on open (idempotent).
  if (!m.read) {
    m.read = true;
    lbApi('/api/lobster/mark', { id, status: 'read' });
  }
  lbPaintSidebar();
  const ts = new Date(m.ts * 1000).toLocaleString();
  el('lobster-detail').innerHTML = `
    <div class="lobster-detail-header">
      <div style="flex:1">
        <div style="font-size:14px;font-weight:bold">From: ${escapeHtml(m.from)}</div>
        <div class="subtle">${escapeHtml(ts)}</div>
      </div>
      ${m.resolved
        ? '<span class="lobster-pill-resolved">resolved</span>'
        : '<span class="lobster-pill-unread">open</span>'}
    </div>
    <div class="lobster-detail-text">${escapeHtml(m.text || '')}</div>
    <div class="btn-row" style="margin-top:12px">
      ${m.resolved
        ? `<button class="btn small" onclick="lbMark('${escapeHtml(id)}', 'unresolved')">Reopen</button>`
        : `<button class="btn small aero-accept" onclick="lbMark('${escapeHtml(id)}', 'resolved')">&#10003; Mark resolved</button>`}
      <button class="btn small" onclick="lbMark('${escapeHtml(id)}', 'unread')">Mark unread</button>
      <button class="btn small danger" onclick="lbMark('${escapeHtml(id)}', 'delete')">&#128465; Delete</button>
    </div>
  `;
}

async function lbMark(id, status) {
  const r = await lbApi('/api/lobster/mark', { id, status });
  if (r._err) { alert(r._err); return; }
  if (status === 'delete') LB.selected = null;
  await lbRefresh();
}

window.addEventListener('load', lbRefresh);
// Re-poll every 20s so new reports appear without manual refresh.
setInterval(lbRefresh, 20000);
