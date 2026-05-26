// =====================================================================
// KluxOS — desktop / window manager / taskbar / wallpaper / context menus
// =====================================================================

const KOS = {
  windows: [],            // open windows
  nextZ: 100,
  dragState: null,
};

function el(id) { return document.getElementById(id); }

// ---------- Wallpaper ----------
// One single rendering path: the .kos-wallpaper <div> always carries the
// active wallpaper as a background-image (custom URL or the bundled aero
// SVG default). Settings preview uses the same fit math via kluxApplyWallpaperFit
// so what you see in the preview is what the desktop paints.
const KLUX_DEFAULT_WALLPAPER = '/aero/wallpaper-aero.svg';

function loadWallpaper() {
  const w = el('kos-wallpaper');
  if (!w) return;
  const url = (localStorage.getItem('kosWallpaperUrl') || '').trim() || KLUX_DEFAULT_WALLPAPER;
  w.style.backgroundImage = `url("${url.replace(/"/g, '%22')}")`;
  w.classList.toggle('has-image', !!localStorage.getItem('kosWallpaperUrl'));
  applyWallpaperFit();
  document.documentElement.classList.toggle('nausea',
    localStorage.getItem('kosWallpaperNausea') === '1');
}

// Kept for backward callers (FoxShell, Settings) — same effect as loadWallpaper.
function applyWallpaperUrl(url) {
  if (url) localStorage.setItem('kosWallpaperUrl', url);
  else     localStorage.removeItem('kosWallpaperUrl');
  loadWallpaper();
}

// Shared fit applier. Used by both the live desktop and the Settings preview.
// `target` defaults to the desktop's kos-wallpaper element but can be any
// element you want to paint with the same fit math.
function applyWallpaperFit(target) {
  const w = target || el('kos-wallpaper');
  if (!w) return;
  const fit = localStorage.getItem('kosWallpaperFit') || 'cover';
  // Reset
  w.style.backgroundRepeat = 'no-repeat';
  w.style.backgroundPosition = 'center';
  if (fit === 'tile') {
    w.style.backgroundRepeat = 'repeat';
    w.style.backgroundSize = 'auto';
    w.style.backgroundPosition = 'top left';
  } else if (fit === 'contain') {
    w.style.backgroundSize = 'contain';
  } else if (fit === 'stretch') {
    w.style.backgroundSize = '100% 100%';
  } else if (fit === 'center') {
    w.style.backgroundSize = 'auto';
  } else {
    w.style.backgroundSize = 'cover';
  }
}
// Expose for the Settings iframe preview to call directly on its own element.
window.kluxApplyWallpaperFit = applyWallpaperFit;
function openWallpaperDialog() {
  el('wp-url').value = localStorage.getItem('kosWallpaperUrl') || '';
  el('wp-msg').textContent = '';
  document.body.appendChild(el('wallpaper-dialog'));
  el('wallpaper-dialog').style.display = 'flex';
}
function closeWallpaperDialog() { el('wallpaper-dialog').style.display = 'none'; }
async function applyWallpaper() {
  let url = (el('wp-url').value || '').trim();
  const file = el('wp-file').files[0];
  el('wp-msg').textContent = '';
  if (file) {
    if (file.size > 10_000_000) { el('wp-msg').textContent = 'File too large (max 10 MB)'; return; }
    el('wp-msg').textContent = 'Reading file…';
    url = await new Promise((res, rej) => {
      const fr = new FileReader();
      fr.onload = () => res(fr.result);
      fr.onerror = () => rej(new Error('read failed'));
      fr.readAsDataURL(file);
    });
  }
  if (!url) { el('wp-msg').textContent = 'Paste a URL or pick a file.'; return; }
  localStorage.setItem('kosWallpaperUrl', url);
  applyWallpaperUrl(url);
  el('wp-msg').textContent = 'Applied!';
  setTimeout(closeWallpaperDialog, 400);
}
function resetWallpaper() {
  localStorage.removeItem('kosWallpaperUrl');
  applyWallpaperUrl('');
  closeWallpaperDialog();
}

// ---------- Right-click context menus ----------
function closeAllCtxMenus() {
  document.querySelectorAll('.kos-ctxmenu').forEach(m => m.style.display = 'none');
}
function showCtxMenu(menuId, x, y) {
  closeAllCtxMenus();
  const m = el(menuId);
  document.body.appendChild(m);
  m.style.display = 'block';
  // Clamp to viewport
  const rect = m.getBoundingClientRect();
  const maxX = window.innerWidth - rect.width - 4;
  const maxY = window.innerHeight - rect.height - 4;
  m.style.left = Math.min(x, maxX) + 'px';
  m.style.top = Math.min(y, maxY) + 'px';
}
document.addEventListener('contextmenu', (ev) => {
  // Right-click on bare desktop → wallpaper menu
  const inWindow = ev.target.closest('.kos-window');
  const inTaskbar = ev.target.closest('.kos-taskbar');
  const inIcon = ev.target.closest('.kos-icon');
  if (inWindow || inTaskbar || inIcon) return;
  ev.preventDefault();
  showCtxMenu('kos-ctx-desktop', ev.clientX, ev.clientY);
});
function openTaskbarMenu(ev) {
  el('kos-ctx-hide').textContent = el('kos-taskbar').classList.contains('hidden') ? 'Show taskbar' : 'Hide taskbar';
  showCtxMenu('kos-ctx-taskbar', ev.clientX, ev.clientY);
}
document.addEventListener('click', () => closeAllCtxMenus());

// ---------- Taskbar position / hide ----------
// Default for fresh accounts: TOP (Avrillen's call as project ruler).
// Existing accounts that never explicitly chose a position get migrated to
// 'top' the first time they boot the updated build — see restoreTaskbarPrefs.
function setTaskbarPos(pos) {
  if (!['bottom', 'top', 'left', 'right'].includes(pos)) pos = 'top';
  el('kos-taskbar').dataset.pos = pos;
  // Mirror on body so we can offset the icon area too
  document.body.dataset.taskbarPos = pos;
  localStorage.setItem('kosTaskbarPos', pos);
  // Mark that the user has now seen a position (explicit or migrated).
  localStorage.setItem('kosTaskbarPosUserSet', '1');
}
function toggleTaskbarHide() {
  const tb = el('kos-taskbar');
  const peek = el('kos-taskbar-peek');
  const hidden = tb.classList.toggle('hidden');
  localStorage.setItem('kosTaskbarHidden', hidden ? '1' : '0');
  peek.style.display = hidden ? '' : 'none';
}
function showTaskbar() {
  el('kos-taskbar').classList.remove('hidden');
  el('kos-taskbar-peek').style.display = 'none';
  localStorage.setItem('kosTaskbarHidden', '0');
}
function restoreTaskbarPrefs() {
  // First-time-on-this-build migration:
  // Anyone whose localStorage has no kosTaskbarPosUserSet flag — whether
  // they're brand new or an existing user who never touched the setting —
  // gets the new project-default ("top"). After that boot setTaskbarPos
  // writes the flag and subsequent boots respect their choice.
  const saved = localStorage.getItem('kosTaskbarPos');
  const explicit = localStorage.getItem('kosTaskbarPosUserSet') === '1';
  let pos;
  if (explicit && saved) {
    pos = saved;
  } else {
    pos = 'top';
    // Persist so subsequent boots use it AND the flag is now set, so any
    // future drag-from-top-to-bottom via the ctx menu sticks.
  }
  setTaskbarPos(pos);
  if (localStorage.getItem('kosTaskbarHidden') === '1') {
    el('kos-taskbar').classList.add('hidden');
    el('kos-taskbar-peek').style.display = '';
  }
}

// ---------- Clock + Date ----------
const _kosDayNames = ['Sun','Mon','Tue','Wed','Thu','Fri','Sat'];
function _clockPref() {
  try {
    return Object.assign(
      {format: '24', tz: '', mode: 'digital'},
      JSON.parse(localStorage.getItem('kosClock') || '{}')
    );
  } catch (e) { return {format: '24', tz: '', mode: 'digital'}; }
}
function _saveClockPref(p) { localStorage.setItem('kosClock', JSON.stringify(p)); tickClock(); }
function tickClock() {
  const p = _clockPref();
  const opts = { hour: '2-digit', minute: '2-digit', hour12: p.format === '12' };
  if (p.tz) opts.timeZone = p.tz;
  let d;
  try { d = new Date(); }
  catch (e) { return; }
  let timeStr;
  try { timeStr = d.toLocaleTimeString([], opts); }
  catch (e) { timeStr = d.toTimeString().slice(0, 5); }
  const day = _kosDayNames[d.getDay()];
  const dt = String(d.getDate()).padStart(2, '0') + '/' + String(d.getMonth() + 1).padStart(2, '0');
  const cl = el('kos-clock');
  if (!cl) return;
  if (p.mode === 'analog') {
    // Inline SVG analog clock
    const hr = d.getHours() % 12, mn = d.getMinutes(), sc = d.getSeconds();
    const hAng = (hr + mn / 60) * 30;
    const mAng = mn * 6;
    cl.innerHTML = `<svg viewBox="0 0 40 40" class="kos-clock-analog" onclick="openClockSettings()">
      <circle cx="20" cy="20" r="18" fill="white" stroke="#0A246A" stroke-width="1.5"/>
      <line x1="20" y1="20" x2="20" y2="9" stroke="#0A246A" stroke-width="2" stroke-linecap="round" transform="rotate(${hAng} 20 20)"/>
      <line x1="20" y1="20" x2="20" y2="6" stroke="#1F70CC" stroke-width="1.2" stroke-linecap="round" transform="rotate(${mAng} 20 20)"/>
      <circle cx="20" cy="20" r="1.4" fill="#0A246A"/>
    </svg><div class="kos-clock-date">${day} ${dt}</div>`;
    cl.style.cursor = 'pointer';
    cl.onclick = openClockSettings;
  } else {
    cl.innerHTML = `<div class="kos-clock-time">${timeStr}</div><div class="kos-clock-date">${day} ${dt}</div>`;
    cl.style.cursor = 'pointer';
    cl.onclick = openClockSettings;
  }
}

function openClockSettings() {
  const p = _clockPref();
  // Lazy-build the modal if missing
  if (!document.getElementById('kos-clock-dialog')) {
    const div = document.createElement('div');
    div.id = 'kos-clock-dialog';
    div.className = 'modal-backdrop';
    div.innerHTML = `
      <div class="window" style="width: 460px">
        <div class="title-bar">
          <span class="title-text">&#128338; Clock settings</span>
          <div class="title-buttons"><button class="tb-btn close" onclick="closeClockSettings()">&#10005;</button></div>
        </div>
        <div class="window-body">
          <table class="form-table">
            <tr><td>Display mode:</td><td>
              <label><input type="radio" name="kcmode" value="digital" id="kcm-d"> Digital</label>
              &nbsp; <label><input type="radio" name="kcmode" value="analog" id="kcm-a"> Analog (wall clock)</label>
            </td></tr>
            <tr><td>Format:</td><td>
              <label><input type="radio" name="kcfmt" value="24" id="kcf-24"> 24-hour</label>
              &nbsp; <label><input type="radio" name="kcfmt" value="12" id="kcf-12"> AM / PM</label>
            </td></tr>
            <tr><td>Timezone:</td><td><select id="kc-tz" class="input">
              <option value="">System (default)</option>
              <option value="UTC">UTC</option>
              <option value="Europe/London">Europe/London</option>
              <option value="Europe/Paris">Europe/Paris (CET)</option>
              <option value="Europe/Moscow">Europe/Moscow</option>
              <option value="Asia/Dubai">Asia/Dubai</option>
              <option value="Asia/Kolkata">Asia/Kolkata</option>
              <option value="Asia/Jakarta">Asia/Jakarta</option>
              <option value="Asia/Singapore">Asia/Singapore</option>
              <option value="Asia/Tokyo">Asia/Tokyo</option>
              <option value="Asia/Shanghai">Asia/Shanghai</option>
              <option value="Australia/Sydney">Australia/Sydney</option>
              <option value="America/New_York">America/New_York (ET)</option>
              <option value="America/Chicago">America/Chicago (CT)</option>
              <option value="America/Denver">America/Denver (MT)</option>
              <option value="America/Los_Angeles">America/Los_Angeles (PT)</option>
              <option value="America/Sao_Paulo">America/Sao_Paulo</option>
              <option value="Africa/Cairo">Africa/Cairo</option>
              <option value="Africa/Johannesburg">Africa/Johannesburg</option>
              <option value="Pacific/Auckland">Pacific/Auckland</option>
            </select></td></tr>
          </table>
          <div class="btn-row">
            <button class="btn primary" onclick="saveClockSettings()">Apply</button>
            <button class="btn" onclick="closeClockSettings()">Cancel</button>
          </div>
        </div>
      </div>
    `;
    document.body.appendChild(div);
  }
  document.body.appendChild(document.getElementById('kos-clock-dialog'));
  el('kcm-' + (p.mode === 'analog' ? 'a' : 'd')).checked = true;
  el('kcf-' + (p.format === '12' ? '12' : '24')).checked = true;
  el('kc-tz').value = p.tz || '';
  document.getElementById('kos-clock-dialog').style.display = 'flex';
}
function closeClockSettings() {
  const d = document.getElementById('kos-clock-dialog');
  if (d) d.style.display = 'none';
}
function saveClockSettings() {
  const mode = (document.querySelector('input[name="kcmode"]:checked') || {}).value || 'digital';
  const format = (document.querySelector('input[name="kcfmt"]:checked') || {}).value || '24';
  const tz = el('kc-tz').value || '';
  _saveClockPref({mode, format, tz});
  closeClockSettings();
}

// ---------- Draggable desktop icons ----------
// Storage key is versioned. Whenever the icon roster changes (we add a new
// app), bump the version so old positions don't leave new icons floating in
// the grid while dragged ones sit at stale absolute coords — that exact mix
// was the "messy arrangement" symptom.
const KOS_ICON_POS_KEY = 'kosIconPositionsV2';

function loadIconPositions() {
  let pos = {};
  try { pos = JSON.parse(localStorage.getItem(KOS_ICON_POS_KEY) || '{}'); } catch (e) {}
  // Drop the pre-V2 key if it's still there so we don't accidentally fall
  // back to it later.
  try { localStorage.removeItem('kosIconPositions'); } catch (e) {}
  // Collect every current icon id; if any saved entry refers to an icon
  // that no longer exists, drop it.
  const liveIds = new Set();
  document.querySelectorAll('.kos-icon').forEach(icon => {
    const id = icon.id || icon.dataset.app;
    if (id) liveIds.add(id);
  });
  let dirty = false;
  for (const k of Object.keys(pos)) {
    if (!liveIds.has(k)) { delete pos[k]; dirty = true; }
  }
  if (dirty) {
    try { localStorage.setItem(KOS_ICON_POS_KEY, JSON.stringify(pos)); } catch (e) {}
  }
  document.querySelectorAll('.kos-icon').forEach((icon) => {
    const id = icon.id || icon.dataset.app;
    if (!id || !pos[id]) return;
    icon.style.position = 'fixed';
    icon.style.left = pos[id].left;
    icon.style.top  = pos[id].top;
  });
}
function saveIconPosition(icon) {
  const id = icon.id || icon.dataset.app;
  if (!id) return;
  let pos = {};
  try { pos = JSON.parse(localStorage.getItem(KOS_ICON_POS_KEY) || '{}'); } catch (e) {}
  pos[id] = { left: icon.style.left, top: icon.style.top };
  localStorage.setItem(KOS_ICON_POS_KEY, JSON.stringify(pos));
}
// One-shot exposed helper — Settings or FoxShell can call this to reset the
// desktop into a fresh grid layout if it gets out of hand.
function resetIconPositions() {
  try { localStorage.removeItem(KOS_ICON_POS_KEY); } catch (e) {}
  document.querySelectorAll('.kos-icon').forEach(icon => {
    icon.style.position = '';
    icon.style.left = '';
    icon.style.top = '';
    icon.style.zIndex = '';
  });
}
function makeIconDraggable(icon) {
  let st = null;
  icon.addEventListener('mousedown', (e) => {
    if (e.button !== 0) return;
    // If this icon is part of a multi-selection, snapshot the whole group so we
    // move them all by the same delta. Otherwise just this one.
    const isInGroup = icon.classList.contains('selected');
    const group = isInGroup
      ? Array.from(document.querySelectorAll('.kos-icon.selected'))
      : [icon];
    const starts = group.map(it => {
      const r = it.getBoundingClientRect();
      return { el: it, l: r.left, t: r.top };
    });
    st = { x: e.clientX, y: e.clientY, starts, moved: false };
  });
  document.addEventListener('mousemove', (e) => {
    if (!st) return;
    const dx = e.clientX - st.x, dy = e.clientY - st.y;
    if (!st.moved && (Math.abs(dx) + Math.abs(dy) > 4)) {
      st.moved = true;
      st.starts.forEach(s => {
        s.el.style.position = 'fixed';
        s.el.style.zIndex = '4';
      });
    }
    if (st.moved) {
      st.starts.forEach(s => {
        s.el.style.left = (s.l + dx) + 'px';
        s.el.style.top  = (s.t + dy) + 'px';
      });
    }
  });
  document.addEventListener('mouseup', () => {
    if (st && st.moved) {
      st.starts.forEach(s => {
        saveIconPosition(s.el);
        s.el._dragJustEnded = true;
        setTimeout(() => { s.el._dragJustEnded = false; }, 200);
      });
    }
    st = null;
  });
}
function installIconDragging() {
  document.querySelectorAll('.kos-icon').forEach(makeIconDraggable);
  loadIconPositions();
}

// ---------- Frutiger Aero ambient: bubbles + fish ----------
// Default OFF for fresh accounts (per project ruler). Existing users keep
// whatever they last chose. Settings → Wallpaper → Ambient bubbles + fish
// flips the same localStorage flag.
function _aeroReducedMotion() {
  try { return window.matchMedia('(prefers-reduced-motion: reduce)').matches; }
  catch (e) { return false; }
}
function _aeroAmbientOn() {
  return localStorage.getItem('kosAeroAmbient') === '1';
}
function applyAeroAmbient() {
  const host = el('kos-aero-bubbles');
  if (!host) return;
  if (_aeroAmbientOn()) {
    startAeroBubbles();
    startAeroFish();
  } else {
    host.innerHTML = '';
  }
}
function startAeroBubbles() {
  const host = el('kos-aero-bubbles');
  if (!host || !_aeroAmbientOn()) return;
  // Clear any prior content (e.g. live-reload of CSS).
  host.innerHTML = '';
  const reduce = _aeroReducedMotion();
  const count = reduce ? 6 : 14;
  for (let i = 0; i < count; i++) host.appendChild(_makeBubble(reduce));
}
function _makeBubble(reduce) {
  const b = document.createElement('img');
  b.src = '/aero/bubble.svg';
  b.className = 'aero-bubble';
  const size = Math.round(32 + Math.random() * 96);
  const startX = Math.random() * 100;
  const drift = Math.round((Math.random() - 0.5) * 80);
  const dur = Math.round(20 + Math.random() * 40);
  const delay = -Math.round(Math.random() * dur);
  const opacity = 0.25 + Math.random() * 0.35;
  b.style.width = size + 'px';
  b.style.height = size + 'px';
  b.style.left = startX + 'vw';
  b.style.top = '110vh';
  b.style.setProperty('--drift', drift + 'px');
  b.style.setProperty('--o', opacity);
  if (reduce) {
    // Static decoration only — scatter across the screen, no animation.
    b.style.top = (Math.random() * 100) + 'vh';
    b.style.opacity = opacity;
  } else {
    b.style.animation = `aero-rise ${dur}s linear ${delay}s infinite`;
  }
  return b;
}
function startAeroFish() {
  const host = el('kos-aero-bubbles');
  if (!host || !_aeroAmbientOn()) return;
  if (_aeroReducedMotion()) return;  // skip fish if motion-reduced
  for (let i = 0; i < 2; i++) {
    const f = document.createElement('img');
    f.src = '/aero/fish.svg';
    f.className = 'aero-fish';
    const size = 80 + Math.round(Math.random() * 60);
    const dur = 90 + Math.round(Math.random() * 60);
    const delay = -Math.round(Math.random() * dur);
    const yBand = 25 + Math.random() * 50;  // 25–75% of screen height
    const dirRev = Math.random() < 0.5;
    f.style.width = size + 'px';
    f.style.height = 'auto';
    f.style.top = yBand + 'vh';
    f.style.left = '0';
    f.style.animation = `${dirRev ? 'aero-swim-rev' : 'aero-swim'} ${dur}s linear ${delay}s infinite`;
    host.appendChild(f);
  }
}

// ---------- Hide icons that the current role can't launch ----------
function applyDesktopIconVisibility() {
  const u = getKosUser() || {};
  const role = u.role || 'guest';
  // Update both the <html> and <body> data-role attributes so the CSS rule
  // that pre-hides role-gated icons reflects the current sign-in.
  document.documentElement.setAttribute('data-role', role);
  if (document.body) document.body.setAttribute('data-role', role);
  // JS fallback for any icon that has data-role-min but lives in a layout
  // not covered by the html[data-role=...] rule (e.g. dynamic spawns).
  document.querySelectorAll('.kos-icon[data-role-min]').forEach(icon => {
    const need = icon.getAttribute('data-role-min');
    let ok = true;
    if (need === 'dev') ok = role === 'dev';
    else if (need === 'mod') ok = role === 'dev' || role === 'mod';
    icon.style.display = ok ? '' : 'none';
  });
  // After role-gating, re-restore saved icon positions — toggling display
  // doesn't strip absolute positions, but if visibility brought hidden
  // icons back, they need their dragged spot restored too.
  loadIconPositions();
}

// ---------- Aero icon gloss ----------
function installAeroIconGloss() {
  // The CSS already targets .kos-icon-img directly. This is here to also tag
  // any future icon containers (e.g. dynamically spawned task buttons) that
  // need the gloss but aren't selected by the static CSS rules.
  document.querySelectorAll('.kos-icon-img').forEach(n => n.classList.add('aero-icon'));
  document.querySelectorAll('.kos-task-btn .kos-task-btn-icon img')
          .forEach(n => n.classList.add('aero-icon'));
}

// ---------- Marquee (rubber-band) selection ----------
function clearIconSelection() {
  document.querySelectorAll('.kos-icon.selected').forEach(i => i.classList.remove('selected'));
}
function installMarqueeSelection() {
  let box = document.getElementById('kos-marquee');
  if (!box) {
    box = document.createElement('div');
    box.id = 'kos-marquee';
    box.className = 'kos-marquee';
    document.body.appendChild(box);
  }
  let mq = null;
  document.addEventListener('mousedown', (ev) => {
    if (ev.button !== 0) return;
    // Only start the marquee on bare desktop (wallpaper). If the press lands
    // on an icon, a window, the taskbar, or a modal — let the existing handlers
    // own that gesture.
    if (ev.target.closest('.kos-icon, .kos-window, .kos-taskbar, .kos-start-menu, .modal-backdrop, .kos-ctxmenu, #kos-boot-login, .au-spawn, #kos-autistic-spawns, .klux-toast, .klux-toast-stack')) return;
    mq = { x: ev.clientX, y: ev.clientY, active: false };
    // Don't clear selection yet — we only clear if the user actually starts a
    // marquee drag OR releases without moving (treated as a plain click).
  });
  document.addEventListener('mousemove', (ev) => {
    if (!mq) return;
    const dx = ev.clientX - mq.x, dy = ev.clientY - mq.y;
    if (!mq.active && (Math.abs(dx) + Math.abs(dy) > 4)) {
      mq.active = true;
      clearIconSelection();
      box.style.display = 'block';
    }
    if (!mq.active) return;
    const x1 = Math.min(mq.x, ev.clientX), x2 = Math.max(mq.x, ev.clientX);
    const y1 = Math.min(mq.y, ev.clientY), y2 = Math.max(mq.y, ev.clientY);
    box.style.left = x1 + 'px';
    box.style.top  = y1 + 'px';
    box.style.width  = (x2 - x1) + 'px';
    box.style.height = (y2 - y1) + 'px';
    document.querySelectorAll('.kos-icon').forEach(icon => {
      const r = icon.getBoundingClientRect();
      const hit = !(r.right < x1 || r.left > x2 || r.bottom < y1 || r.top > y2);
      icon.classList.toggle('selected', hit);
    });
  });
  document.addEventListener('mouseup', () => {
    if (!mq) return;
    if (mq.active) {
      box.style.display = 'none';
    } else {
      // Plain click on bare desktop — clear any prior selection.
      clearIconSelection();
    }
    mq = null;
  });
  // Esc clears selection too.
  document.addEventListener('keydown', (ev) => {
    if (ev.key === 'Escape') clearIconSelection();
  });
}

// ---------- Window manager ----------
function spawnWindow({ title, url, w, h, icon }) {
  // If already open, just focus
  const existing = KOS.windows.find(win => win.url === url);
  if (existing) { focusWindow(existing.id); return existing; }

  const id = 'kw-' + Math.random().toString(36).slice(2, 9);
  const wrap = document.createElement('div');
  wrap.className = 'kos-window';
  wrap.id = id;
  wrap.style.width = (w || 900) + 'px';
  wrap.style.height = (h || 640) + 'px';
  wrap.style.left = (60 + KOS.windows.length * 32) + 'px';
  wrap.style.top  = (60 + KOS.windows.length * 32) + 'px';
  wrap.style.zIndex = ++KOS.nextZ;
  wrap.innerHTML = `
    <div class="kos-window-titlebar" data-drag>
      <span class="kos-window-icon">${icon || '&#9786;'}</span>
      <span class="kos-window-title">${title || 'Window'}</span>
      <div class="kos-window-buttons">
        <button class="kos-window-btn" title="Minimize" onclick="event.stopPropagation(); minimizeKw('${id}')">_</button>
        <button class="kos-window-btn" title="Maximize" onclick="event.stopPropagation(); maximizeKw('${id}')">&#x25A1;</button>
        <button class="kos-window-btn close" title="Close" onclick="event.stopPropagation(); closeKw('${id}')">&#10005;</button>
      </div>
    </div>
    <iframe class="kos-window-iframe" src="${url}" allow="microphone; camera; clipboard-write; clipboard-read; autoplay"></iframe>
    <div class="kos-window-resize"></div>
  `;
  el('kos-windows').appendChild(wrap);

  const winState = { id, url, title, taskbarBtn: null, maximized: false, prevRect: null };
  KOS.windows.push(winState);

  // Add taskbar button
  const btn = document.createElement('button');
  btn.className = 'kos-task-btn active';
  btn.innerHTML = `<span class="kos-task-btn-icon">${icon || '&#9786;'}</span><span>${title}</span>`;
  btn.onclick = () => {
    if (wrap.classList.contains('minimized')) {
      wrap.classList.remove('minimized');
      focusWindow(id);
    } else if (wrap.style.zIndex == KOS.nextZ) {
      // already on top — minimize
      wrap.classList.add('minimized');
      btn.classList.remove('active');
    } else {
      focusWindow(id);
    }
  };
  el('kos-tasklist').appendChild(btn);
  winState.taskbarBtn = btn;

  // Right-click on the taskbar entry — quick state menu (Fullscreen /
  // Minimize / Windowed / Close) for the corresponding window.
  btn.addEventListener('contextmenu', (ev) => {
    ev.preventDefault();
    ev.stopPropagation();
    showTaskbarItemMenu(id, ev.clientX, ev.clientY);
  });

  // Click-to-focus
  wrap.addEventListener('mousedown', () => focusWindow(id), true);
  // Drag from titlebar
  const bar = wrap.querySelector('.kos-window-titlebar');
  bar.addEventListener('mousedown', (ev) => startDrag(ev, wrap));
  bar.addEventListener('dblclick', () => maximizeKw(id));

  focusWindow(id);
  return winState;
}

function focusWindow(id) {
  const wrap = el(id);
  if (!wrap) return;
  wrap.classList.remove('minimized');
  wrap.style.zIndex = ++KOS.nextZ;
  KOS.windows.forEach(w => {
    if (w.taskbarBtn) w.taskbarBtn.classList.toggle('active', w.id === id);
  });
}

function minimizeKw(id) {
  const wrap = el(id);
  if (!wrap) return;
  wrap.classList.add('minimized');
  const w = KOS.windows.find(x => x.id === id);
  if (w && w.taskbarBtn) w.taskbarBtn.classList.remove('active');
}
function maximizeKw(id) {
  const wrap = el(id);
  if (!wrap) return;
  const w = KOS.windows.find(x => x.id === id);
  if (wrap.classList.contains('maxed')) {
    wrap.classList.remove('maxed');
    if (w && w.prevRect) {
      wrap.style.left = w.prevRect.left;
      wrap.style.top  = w.prevRect.top;
      wrap.style.width  = w.prevRect.width;
      wrap.style.height = w.prevRect.height;
    }
  } else {
    if (w) w.prevRect = {
      left: wrap.style.left, top: wrap.style.top,
      width: wrap.style.width, height: wrap.style.height,
    };
    wrap.classList.add('maxed');
  }
}
function closeKw(id) {
  const wrap = el(id);
  if (!wrap) return;
  const idx = KOS.windows.findIndex(x => x.id === id);
  if (idx >= 0) {
    const w = KOS.windows[idx];
    if (w.taskbarBtn) w.taskbarBtn.remove();
    KOS.windows.splice(idx, 1);
  }
  wrap.remove();
}

// ---- Focused / topmost window resolver ----
// Returns the id of the window with the highest z-index that isn't minimized.
function getFocusedWindowId() {
  let best = null, bestZ = -1;
  for (const w of KOS.windows) {
    const wrap = el(w.id);
    if (!wrap || wrap.classList.contains('minimized')) continue;
    const z = parseInt(wrap.style.zIndex || '0', 10);
    if (z > bestZ) { bestZ = z; best = w.id; }
  }
  return best;
}

// ---- Unified state setter — backs both the taskbar right-click menu and
// the F11 / Esc shortcuts. Three states only: fullscreen (== .maxed),
// minimized, or windowed (neither).
function setKwState(id, state) {
  const wrap = el(id);
  if (!wrap) return;
  const w = KOS.windows.find(x => x.id === id);
  if (state === 'fullscreen') {
    if (!wrap.classList.contains('maxed')) {
      if (w) w.prevRect = {
        left: wrap.style.left, top: wrap.style.top,
        width: wrap.style.width, height: wrap.style.height,
      };
      wrap.classList.add('maxed');
    }
    wrap.classList.remove('minimized');
    focusWindow(id);
  } else if (state === 'minimized') {
    wrap.classList.add('minimized');
    if (w && w.taskbarBtn) w.taskbarBtn.classList.remove('active');
  } else { // windowed
    wrap.classList.remove('minimized');
    if (wrap.classList.contains('maxed')) {
      wrap.classList.remove('maxed');
      if (w && w.prevRect) {
        wrap.style.left = w.prevRect.left;
        wrap.style.top  = w.prevRect.top;
        wrap.style.width  = w.prevRect.width;
        wrap.style.height = w.prevRect.height;
      }
    }
    focusWindow(id);
  }
}

// ---- Taskbar right-click context menu (per-app: Fullscreen / Min / Windowed) ----
function showTaskbarItemMenu(id, x, y) {
  closeAllCtxMenus();
  let m = document.getElementById('kos-ctx-taskitem');
  if (!m) {
    m = document.createElement('div');
    m.id = 'kos-ctx-taskitem';
    m.className = 'kos-ctxmenu';
    document.body.appendChild(m);
  }
  const wrap = el(id);
  const isMax = wrap && wrap.classList.contains('maxed');
  const isMin = wrap && wrap.classList.contains('minimized');
  m.innerHTML =
    '<button data-act="fullscreen">' + (isMax ? '&#10003; ' : '') + '&#9974; Fullscreen</button>' +
    '<button data-act="minimized">' + (isMin ? '&#10003; ' : '') + '_ Minimize</button>' +
    '<button data-act="windowed">'  + (!isMax && !isMin ? '&#10003; ' : '') + '&#9783; Windowed</button>' +
    '<hr>' +
    '<button data-act="close">&#10005; Close</button>';
  m.querySelectorAll('button').forEach(b => {
    b.onclick = () => {
      closeAllCtxMenus();
      const act = b.dataset.act;
      if (act === 'close') closeKw(id);
      else setKwState(id, act);
    };
  });
  m.style.display = 'block';
  // Clamp to viewport
  const rect = m.getBoundingClientRect();
  const maxX = window.innerWidth - rect.width - 4;
  const maxY = window.innerHeight - rect.height - 4;
  m.style.left = Math.min(x, maxX) + 'px';
  m.style.top  = Math.min(y, maxY) + 'px';
}

// ---- F11 / Esc: fullscreen / windowed toggle for the focused window ----
// F11 → put the focused window in fullscreen (.maxed), exactly the same
//       state the maximize button + double-clicked titlebar already use.
// Esc → if the focused window is fullscreen, return it to windowed.
//       Other windows that were already windowed stay windowed — Esc only
//       acts on whatever's currently fullscreen.
// Skips when the user is typing into an input/textarea/contenteditable so
// it doesn't fight with text-editing keystrokes.
function handleKluxKey(key) {
  if (key === 'F11') {
    const id = getFocusedWindowId();
    if (!id) return;
    const wrap = el(id);
    if (!wrap) return;
    setKwState(id, wrap.classList.contains('maxed') ? 'windowed' : 'fullscreen');
  } else if (key === 'Escape') {
    const id = getFocusedWindowId();
    if (!id) return;
    const wrap = el(id);
    if (wrap && wrap.classList.contains('maxed')) {
      setKwState(id, 'windowed');
    }
  }
}
document.addEventListener('keydown', (ev) => {
  const tag = (ev.target && ev.target.tagName || '').toLowerCase();
  if (tag === 'input' || tag === 'textarea' || (ev.target && ev.target.isContentEditable)) {
    if (ev.key !== 'F11') return; // F11 should still work even mid-typing
  }
  if (ev.key === 'F11') { ev.preventDefault(); handleKluxKey('F11'); return; }
  if (ev.key === 'Escape') handleKluxKey('Escape');
});
window.addEventListener('message', (ev) => {
  const d = ev && ev.data;
  if (!d || d.kind !== 'klux-key') return;
  handleKluxKey(d.key);
});

function startDrag(ev, wrap) {
  if (wrap.classList.contains('maxed')) return;
  ev.preventDefault();
  // Lock pointer-events on every open window iframe — otherwise the iframe
  // captures mousemove the second the cursor crosses its bounds, and the drag
  // judders / stops.
  document.body.classList.add('kos-dragging');
  const rect = wrap.getBoundingClientRect();
  const offX = ev.clientX - rect.left;
  const offY = ev.clientY - rect.top;
  let pendingX = rect.left;
  let pendingY = rect.top;
  let rafScheduled = false;

  function onMove(e) {
    pendingX = e.clientX - offX;
    pendingY = e.clientY - offY;
    if (!rafScheduled) {
      rafScheduled = true;
      requestAnimationFrame(() => {
        wrap.style.left = pendingX + 'px';
        wrap.style.top  = pendingY + 'px';
        rafScheduled = false;
      });
    }
  }
  function onUp() {
    document.body.classList.remove('kos-dragging');
    document.removeEventListener('mousemove', onMove);
    document.removeEventListener('mouseup', onUp);
  }
  document.addEventListener('mousemove', onMove);
  document.addEventListener('mouseup', onUp);
}

// ---------- App launchers ----------
function openMessenger() {
  closeStartMenu();
  if (!requireSignedIn()) return;
  spawnWindow({
    title: 'Klux Messenger',
    url: '/messenger.html',
    w: 900, h: 640,
    icon: '<img src="/icons/logo.svg" style="width:16px;height:16px;vertical-align:middle">',
  });
}
function openFoxCalligraphy() {
  closeStartMenu();
  if (!requireSignedIn()) return;
  spawnWindow({
    title: 'FoxCalligraphy',
    url: '/foxcalligraphy.html',
    w: 760, h: 560,
    icon: '<img src="/icons/foxcalligraphy.svg" style="width:16px;height:16px;vertical-align:middle">',
  });
}
function openPessenger() {
  closeStartMenu();
  if (!requireSignedIn()) return;
  spawnWindow({
    title: 'Pessenger',
    url: '/pessenger.html',
    w: 980, h: 660,
    icon: '<img src="/icons/pessenger.svg" style="width:16px;height:16px;vertical-align:middle">',
  });
}
function openJuhanelius() {
  closeStartMenu();
  if (!requireSignedIn()) return;
  const u = getKosUser();
  if (!u || (u.role !== 'dev' && u.role !== 'mod')) {
    alert('JuhaneliusShell is for the developer and moderators only.');
    return;
  }
  spawnWindow({
    title: 'JuhaneliusShell',
    url: '/juhaneliusshell.html',
    w: 720, h: 480,
    icon: '<img src="/icons/juhaneliusshell.svg" style="width:16px;height:16px;vertical-align:middle">',
  });
}
function openUserApp() {
  closeStartMenu();
  if (!requireSignedIn()) return;
  const u = getKosUser();
  el('ua-title-name').textContent = u.username;
  el('ua-username').textContent = u.username;
  el('ua-role').textContent = u.role + (u.bio ? ' · ' + u.bio.slice(0, 60) : '');
  // The bio editor is now a contenteditable div — bios can be plain text
  // (legacy) or rich HTML (with classes from the broadcast sanitizer). Both
  // round-trip through innerHTML.
  el('ua-bio').innerHTML = u.bio || '';
  el('ua-avatar').src = u.avatar || _defaultAvatar(u.username);
  if (typeof kluxFlagFromCode === 'function') {
    el('ua-flag-preview').innerHTML = kluxFlagFromCode(u.flag);
  }
  el('ua-msg').textContent = '';
  document.body.appendChild(el('user-app-dialog'));
  el('user-app-dialog').style.display = 'flex';
}
function closeUserApp() { el('user-app-dialog').style.display = 'none'; }

async function uaSaveBio() {
  const u = getKosUser();
  const bio = (el('ua-bio').innerHTML || '').trim();
  try {
    const r = await fetch('/api/profile/bio', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: u.username, bio })
    });
    const d = await r.json();
    if (!r.ok) { el('ua-msg').textContent = d.error || 'Failed'; return; }
    saveKosUser(d.user);
    el('ua-msg').textContent = 'Bio saved.';
    paintUserAppIcon();
  } catch (e) { el('ua-msg').textContent = 'Network: ' + e.message; }
}
// ---- Bio rich-text helpers (same pattern as Tuning / FoxEmail composers) ----
function uaBioCmd(cmd, value) {
  el('ua-bio').focus();
  try { document.execCommand(cmd, false, value); } catch (e) {}
}
function uaBioWrap(klass) {
  el('ua-bio').focus();
  const sel = window.getSelection();
  if (!sel || sel.isCollapsed) {
    el('ua-msg').textContent = 'Select text first to apply ' + klass + '.';
    return;
  }
  const range = sel.getRangeAt(0);
  const span = document.createElement('span');
  span.className = klass;
  try {
    span.appendChild(range.extractContents());
    range.insertNode(span);
    sel.removeAllRanges();
    el('ua-msg').textContent = '';
  } catch (e) { el('ua-msg').textContent = e.message; }
}
function uaBioEmoji(anchor) {
  if (window.KluxEmoji) {
    KluxEmoji.toggle({ editor: el('ua-bio'), anchor });
  } else {
    el('ua-msg').textContent = 'Emoji picker not loaded — reopen the My account window.';
  }
}
function uaBioGiphy() {
  // Reuse the existing Messenger DM Giphy picker by opening the same modal.
  // It inserts <img> into the current focused contenteditable.
  if (typeof composeAttachGiphy === 'function') {
    // Temporarily point its "insert target" at our bio editor.
    window._uaPrevGiphyTarget = window._uaPrevGiphyTarget || null;
    window._uaBioGiphyMode = true;
    composeAttachGiphy();
    return;
  }
  el('ua-msg').textContent = 'Giphy not available here.';
}
function uaBioImagePicked() {
  const f = el('ua-bio-image').files && el('ua-bio-image').files[0];
  if (!f) return;
  if (f.size > 5_000_000) { el('ua-msg').textContent = 'Image too large (max 5 MB)'; return; }
  const fr = new FileReader();
  fr.onload = () => {
    el('ua-bio').focus();
    try { document.execCommand('insertHTML', false,
      `<img src="${fr.result}" alt="" style="max-width:200px">`); }
    catch (e) { el('ua-bio').innerHTML += `<img src="${fr.result}" style="max-width:200px">`; }
  };
  fr.readAsDataURL(f);
  el('ua-bio-image').value = '';
}

async function uaUploadAvatar() {
  const u = getKosUser();
  const f = el('ua-avatar-file').files[0];
  if (!f) return;
  if (f.size > 5_000_000) { el('ua-msg').textContent = 'File too large (max 5 MB)'; return; }
  el('ua-msg').textContent = 'Uploading…';
  const fr = new FileReader();
  fr.onload = async () => {
    try {
      const r = await fetch('/api/profile/avatar', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: u.username, avatarData: fr.result })
      });
      const d = await r.json();
      if (!r.ok) { el('ua-msg').textContent = d.error || 'Failed'; return; }
      saveKosUser(d.user);
      el('ua-avatar').src = d.user.avatar;
      el('ua-msg').textContent = 'Picture uploaded.';
      paintUserAppIcon();
    } catch (e) { el('ua-msg').textContent = 'Network: ' + e.message; }
  };
  fr.readAsDataURL(f);
}

function uaOpenFlagDialog() {
  showCtxMenuOff();
  document.body.appendChild(el('flag-dialog'));
  el('flag-dialog').style.display = 'flex';
  el('flag-search').value = '';
  paintFlagList('');
  setTimeout(() => el('flag-search').focus(), 50);
}
function closeFlagDialog() { el('flag-dialog').style.display = 'none'; }
function filterFlags() { paintFlagList((el('flag-search').value || '').toLowerCase()); }
function paintFlagList(q) {
  const c = el('flag-list');
  const list = (typeof KLUX_COUNTRIES === 'undefined' ? [] : KLUX_COUNTRIES);
  const filtered = list.filter(([code, name]) =>
    !q || code.toLowerCase().includes(q) || name.toLowerCase().includes(q));
  c.innerHTML = filtered.map(([code, name]) =>
    `<button class="flag-row" onclick="pickUaFlag('${code}')">
       <span class="flag-emoji">${kluxFlagFromCode(code)}</span>
       <span class="flag-name">${_escapeHtml(name)}</span>
       <span class="flag-code">${code}</span>
     </button>`).join('');
}
async function pickUaFlag(code) {
  const u = getKosUser();
  closeFlagDialog();
  try {
    const r = await fetch('/api/profile/flag', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: u.username, flag: code === 'AQ' ? '' : code })
    });
    const d = await r.json();
    if (!r.ok) { el('ua-msg').textContent = d.error || 'Failed'; return; }
    saveKosUser(d.user);
    el('ua-flag-preview').innerHTML = kluxFlagFromCode(d.user.flag);
    el('ua-msg').textContent = 'Flag set.';
  } catch (e) { el('ua-msg').textContent = 'Network: ' + e.message; }
}
function showCtxMenuOff() { closeAllCtxMenus(); }
function _escapeHtml(s) { return String(s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])); }
function _defaultAvatar(name) {
  const letter = (name || '?').charAt(0).toUpperCase();
  const hue = ([...(name||'?')].reduce((a, c) => a + c.charCodeAt(0), 0) * 37) % 360;
  const svg = `<svg xmlns='http://www.w3.org/2000/svg' width='64' height='64'><defs><radialGradient id='g' cx='30%' cy='30%'>
    <stop offset='0%' stop-color='hsl(${hue},90%,80%)'/><stop offset='100%' stop-color='hsl(${hue},80%,45%)'/>
    </radialGradient></defs><circle cx='32' cy='32' r='30' fill='url(#g)' stroke='#1F4F94' stroke-width='2'/>
    <text x='32' y='42' text-anchor='middle' font-family='Tahoma' font-size='28' fill='white' font-weight='bold'>${letter}</text></svg>`;
  return 'data:image/svg+xml;utf8,' + encodeURIComponent(svg);
}

// ---------- OS-level auth ----------
const KOS_APPS = [
  { id: 'messenger',       label: 'Klux Messenger',  icon: '/icons/logo.svg',           launch: openMessenger,      keywords: 'chat lan messenger im' },
  { id: 'pessenger',       label: 'Pessenger',       icon: '/icons/pessenger.svg',      launch: openPessenger,      keywords: 'guild club community pessenger' },
  { id: 'findsomeone',     label: 'FindSomeone',     icon: '/icons/findsomeone.svg',    launch: openFindSomeone,    keywords: 'find user friend search someone' },
  { id: 'foxemail',        label: 'FoxEmail',        icon: '/icons/foxemail.svg',       launch: openFoxEmail,       keywords: 'email inbox mail dm requests invites notifications' },
  { id: 'notepad',         label: 'Notepad',         icon: '/icons/notepad.svg',        launch: openNotepad,        keywords: 'notepad notes text editor' },
  { id: 'foxcalligraphy',  label: 'FoxCalligraphy',  icon: '/icons/foxcalligraphy.svg', launch: openFoxCalligraphy, keywords: 'font typeface' },
  { id: 'juhaneliusshell', label: 'JuhaneliusShell', icon: '/icons/juhaneliusshell.svg',launch: openJuhanelius,     keywords: 'terminal shell dev mod cli ban', modOnly: true },
  { id: 'foxshell',        label: 'FoxShell',        icon: '/icons/juhaneliusshell.svg',launch: openFoxShell,       keywords: 'terminal shell fox user cli wallpaper taskbar debug' },
  { id: 'lobsterjuhanelius', label: 'LobsterJuhanelius_review', icon: '/icons/juhaneliusshell.svg', launch: openLobsterReview, keywords: 'debug report inbox lobster review', modOnly: true },
  { id: 'tuning',          label: 'Tuning',          icon: '/aero/tuning-app.svg',      launch: openTuning,         keywords: 'broadcast tuning radio announce news lan' },
  { id: 'settings',        label: 'Settings',        icon: '/aero/tuning-app.svg',      launch: openSettings,       keywords: 'settings wallpaper taskbar icons theme customize' },
  { id: 'weather',         label: 'Weather',         icon: '/aero/tuning-app.svg',      launch: openWeather,        keywords: 'weather forecast open-meteo temperature rain sun' },
  { id: 'autistic',        label: 'Autistic',        icon: '/aero/tuning-app.svg',      launch: openAutistic,       keywords: 'autistic dance image gallery upload spin meme funny' },
  { id: 'user-profile',    label: 'My account',      icon: '/icons/user-app.svg',       launch: openUserApp,        keywords: 'profile account bio avatar flag' },
];

function openFoxShell() {
  closeStartMenu();
  if (!requireSignedIn()) return;
  spawnWindow({
    title: 'FoxShell',
    url: '/foxshell.html',
    w: 720, h: 480,
    icon: '<img src="/icons/juhaneliusshell.svg" style="width:16px;height:16px;vertical-align:middle">',
  });
}
function openTuning() {
  closeStartMenu();
  if (!requireSignedIn()) return;
  spawnWindow({
    title: 'Tuning',
    url: '/tuning.html',
    w: 760, h: 560,
    icon: '<img src="/aero/tuning-app.svg" style="width:16px;height:16px;vertical-align:middle">',
  });
}
function openSettings() {
  closeStartMenu();
  closeAllCtxMenus();
  if (!requireSignedIn()) return;
  spawnWindow({
    title: 'KluxOS Settings',
    url: '/settings.html',
    w: 880, h: 600,
    icon: '<span style="font-size:14px">&#9881;</span>',
  });
}
function openWeather() {
  closeStartMenu();
  if (!requireSignedIn()) return;
  spawnWindow({
    title: 'Weather',
    url: '/weather.html',
    w: 720, h: 520,
    icon: '<span style="font-size:14px">&#9925;</span>',
  });
}
function openAutistic() {
  closeStartMenu();
  if (!requireSignedIn()) return;
  spawnWindow({
    title: 'Autistic',
    url: '/autistic.html',
    w: 820, h: 580,
    icon: '<span style="font-size:14px">&#127925;</span>',
  });
}

// ---------- Sizeit: resizable desktop icons ----------
// Toggle: body.sizeit-on. When on, each .kos-icon gets a corner resize
// handle. Drag-resize updates --kos-icon-size on the icon; final size is
// persisted per-icon in localStorage.kosIconSizes.
function applyIconSizeable() {
  const on = localStorage.getItem('kosIconSizeable') === '1';
  document.body.classList.toggle('sizeit-on', on);
  // Re-apply any saved positions in case this is being called after a
  // visibility/role change that re-flowed the grid for newly-revealed icons.
  loadIconPositions();
  // Reapply saved per-icon sizes.
  let sizes = {};
  try { sizes = JSON.parse(localStorage.getItem('kosIconSizes') || '{}'); } catch (e) {}
  document.querySelectorAll('.kos-icon').forEach(icon => {
    const id = icon.id || icon.dataset.app;
    if (!id) return;
    const s = sizes[id];
    if (s && typeof s === 'number') {
      icon.style.setProperty('--kos-icon-size', s + 'px');
    } else {
      icon.style.removeProperty('--kos-icon-size');
    }
    // Ensure each icon has exactly one resize handle while sizeit is on.
    let handle = icon.querySelector('.kos-icon-resize');
    if (on && !handle) {
      handle = document.createElement('div');
      handle.className = 'kos-icon-resize';
      handle.title = 'Drag to resize';
      icon.appendChild(handle);
      _wireResizeHandle(icon, handle);
    } else if (!on && handle) {
      handle.remove();
    }
  });
}
function _wireResizeHandle(icon, handle) {
  let st = null;
  handle.addEventListener('mousedown', (e) => {
    e.preventDefault();
    e.stopPropagation();
    const rect = icon.getBoundingClientRect();
    st = {
      startSize: Math.max(rect.width, rect.height),
      startX: e.clientX, startY: e.clientY,
    };
  });
  document.addEventListener('mousemove', (e) => {
    if (!st) return;
    const dx = e.clientX - st.startX;
    const dy = e.clientY - st.startY;
    // Drive size from the *larger* axis the user pulled along.
    const delta = (Math.abs(dx) > Math.abs(dy)) ? dx : dy;
    const next = Math.max(56, Math.min(220, Math.round(st.startSize + delta)));
    icon.style.setProperty('--kos-icon-size', next + 'px');
  });
  document.addEventListener('mouseup', () => {
    if (!st) return;
    st = null;
    const id = icon.id || icon.dataset.app;
    if (!id) return;
    const sz = parseInt(getComputedStyle(icon).getPropertyValue('--kos-icon-size'), 10);
    if (!sz) return;
    let sizes = {};
    try { sizes = JSON.parse(localStorage.getItem('kosIconSizes') || '{}'); } catch (e) {}
    sizes[id] = sz;
    try { localStorage.setItem('kosIconSizes', JSON.stringify(sizes)); } catch (e) {}
  });
}

// ---------- LAN / WAN badge in the taskbar tray ----------
// Click cycles LAN ↔ WAN. WAN switches reload the page so every active
// fetch baseline picks up the new routing.
function paintNetBadge() {
  const b = el('kos-net-badge');
  if (!b || !window.KluxNet) return;
  const m = KluxNet.mode();
  b.textContent = (m === 'wan') ? 'WAN' : 'LAN';
  b.title = (m === 'wan')
    ? 'WAN mode — connected to ' + KluxNet.hub() + '. Click to switch back to LAN.'
    : 'LAN mode — only this Wi-Fi. Click to go global.';
}
function kluxToggleNet() {
  // The badge is read-only. Mode switching only happens through
  // JuhaneliusShell → `sethub <url>` (dev-only). This keeps the surface
  // tight: friends running the .exe can't accidentally leave the hub,
  // and the dev has one canonical place to change it.
  if (!window.KluxNet) return;
  const cur = KluxNet.mode();
  alert('KluxOS is currently in ' + cur.toUpperCase() + ' mode.\n\n'
    + (cur === 'wan' ? ('Hub: ' + KluxNet.hub() + '\n\n') : '')
    + 'To change this, open JuhaneliusShell and run `sethub <url>` '
    + '(or `sethub lan` to go back). Dev-only.');
}

// ---------- Rainbow mode: hue-rotate everything decorative ----------
function applyRainbow() {
  const on = localStorage.getItem('kosRainbow') === '1';
  document.body.classList.toggle('rainbow', on);
}

// ---------- Autistic: free-floating desktop dancers ----------
// Per-account list of dancing spawns at saved (x, y) positions. Each is a
// drag-handle-able free element above the wallpaper but below windows.
function _auSpawnsKey() {
  const u = getKosUser();
  return 'kosAutisticSpawns:' + ((u && u.username) || 'guest');
}
function applyAutisticSpawns() {
  let host = document.getElementById('kos-autistic-spawns');
  if (!host) {
    host = document.createElement('div');
    host.id = 'kos-autistic-spawns';
    host.setAttribute('aria-hidden', 'true');
    document.body.appendChild(host);
  }
  host.innerHTML = '';
  let arr = [];
  try { arr = JSON.parse(localStorage.getItem(_auSpawnsKey()) || '[]') || []; } catch (e) {}
  arr.forEach(spawn => host.appendChild(_makeAutisticSpawn(spawn)));
}
function _makeAutisticSpawn(spawn) {
  const wrap = document.createElement('div');
  wrap.className = 'au-spawn';
  wrap.style.left = (spawn.x || 100) + 'px';
  wrap.style.top  = (spawn.y || 100) + 'px';
  wrap.style.width  = (spawn.size || 120) + 'px';
  wrap.style.height = (spawn.size || 120) + 'px';
  wrap.dataset.id = spawn.id;
  wrap.innerHTML =
    `<img class="au-spawn-img dance-${spawn.move || 'weird'}" src="${spawn.src}" alt="" draggable="false">`
    + `<button class="au-spawn-close" title="Remove this dancer">&#10005;</button>`;
  wrap.querySelector('.au-spawn-close').onclick = (e) => {
    e.stopPropagation();
    _removeAutisticSpawn(spawn.id);
  };
  _wireAutisticSpawnDrag(wrap);
  return wrap;
}
function _wireAutisticSpawnDrag(wrap) {
  let st = null;
  wrap.addEventListener('mousedown', (e) => {
    if (e.button !== 0) return;
    if (e.target.classList.contains('au-spawn-close')) return;
    const r = wrap.getBoundingClientRect();
    st = { startX: e.clientX, startY: e.clientY,
           offX: e.clientX - r.left, offY: e.clientY - r.top };
    wrap.style.zIndex = '5';
  });
  document.addEventListener('mousemove', (e) => {
    if (!st) return;
    wrap.style.left = (e.clientX - st.offX) + 'px';
    wrap.style.top  = (e.clientY - st.offY) + 'px';
  });
  document.addEventListener('mouseup', () => {
    if (!st) return;
    st = null;
    _saveAutisticSpawnPos(wrap);
  });
}
function _saveAutisticSpawnPos(wrap) {
  const id = wrap.dataset.id;
  let arr = [];
  try { arr = JSON.parse(localStorage.getItem(_auSpawnsKey()) || '[]') || []; } catch (e) {}
  const it = arr.find(x => x.id === id);
  if (!it) return;
  it.x = parseInt(wrap.style.left, 10) || 0;
  it.y = parseInt(wrap.style.top, 10) || 0;
  try { localStorage.setItem(_auSpawnsKey(), JSON.stringify(arr)); } catch (e) {}
}
function _removeAutisticSpawn(id) {
  let arr = [];
  try { arr = JSON.parse(localStorage.getItem(_auSpawnsKey()) || '[]') || []; } catch (e) {}
  arr = arr.filter(x => x.id !== id);
  try { localStorage.setItem(_auSpawnsKey(), JSON.stringify(arr)); } catch (e) {}
  applyAutisticSpawns();
}

// Per-account icon override for the Autistic app — read on boot + when
// the Autistic window posts kos-desktop-setting + kind=autistic-icon.
function applyAutisticIcon() {
  const u = getKosUser();
  const key = 'kosAutisticIcon:' + ((u && u.username) || 'guest');
  let p = null;
  try { p = JSON.parse(localStorage.getItem(key) || 'null'); } catch (e) {}
  const icon = document.getElementById('kos-icon-autistic');
  if (!icon) return;
  if (!p || !p.src) {
    icon.removeAttribute('data-au-override');
    icon.style.removeProperty('--au-icon-url');
    icon.style.removeProperty('--au-icon-move');
    return;
  }
  icon.setAttribute('data-au-override', '1');
  icon.style.setProperty('--au-icon-url', `url("${p.src.replace(/"/g, '%22')}")`);
  // Map dance name → keyframe identifier.
  const move = p.move && /^[a-z-]+$/.test(p.move) ? ('au-' + p.move) : 'au-weird';
  icon.style.setProperty('--au-icon-move', move);
}
function openLobsterReview() {
  closeStartMenu();
  if (!requireSignedIn()) return;
  const u = getKosUser();
  if (!u || (u.role !== 'dev' && u.role !== 'mod')) {
    alert('LobsterJuhanelius_review is for the developer and moderators only.');
    return;
  }
  spawnWindow({
    title: 'LobsterJuhanelius_review',
    url: '/lobsterjuhanelius.html',
    w: 880, h: 600,
    icon: '<img src="/icons/juhaneliusshell.svg" style="width:16px;height:16px;vertical-align:middle">',
  });
}

function openFindSomeone() {
  spawnWindow({ title: 'FindSomeone', url: '/findsomeone.html', w: 880, h: 600,
                icon: '<img src="/icons/findsomeone.svg" style="width:16px;height:16px;vertical-align:middle">' });
}
function openFoxEmail() {
  spawnWindow({ title: 'FoxEmail', url: '/foxemail.html', w: 840, h: 620,
                icon: '<img src="/icons/foxemail.svg" style="width:16px;height:16px;vertical-align:middle">' });
}
function openNotepad() {
  spawnWindow({ title: 'Klux Notepad', url: '/notepad.html', w: 720, h: 540,
                icon: '<img src="/icons/notepad.svg" style="width:16px;height:16px;vertical-align:middle">' });
}

function getKosUser() {
  try { return JSON.parse(localStorage.getItem('kluxUser') || 'null'); } catch (e) { return null; }
}
function saveKosUser(u) {
  if (!u) return;
  localStorage.setItem('kluxUser', JSON.stringify(u));
  paintUserAppIcon();
}
function getKosToken() { return localStorage.getItem('kluxToken') || ''; }

function requireSignedIn() {
  const u = getKosUser();
  if (!u) { showBootLogin(); return false; }
  return true;
}

function paintUserAppIcon() {
  const u = getKosUser();
  if (!u) return;
  el('kos-user-icon-label').textContent = u.username;
  const img = el('kos-user-icon-img');
  if (u.avatar) {
    img.src = u.avatar;
  } else {
    img.src = '/icons/user-app.svg';
  }
}

function showBootLogin() {
  const dlg = el('kos-boot-login');
  dlg.style.display = 'flex';
  paintSavedLogins();
  el('kbl-msg').textContent = '';
  setTimeout(() => el('kbl-user').focus(), 60);
}
function hideBootLogin() { el('kos-boot-login').style.display = 'none'; }

function switchBootTab(t) {
  el('kbt-signin').classList.toggle('active', t === 'signin');
  el('kbt-signup').classList.toggle('active', t === 'signup');
  el('kos-boot-signin').style.display = t === 'signin' ? '' : 'none';
  el('kos-boot-signup').style.display = t === 'signup' ? '' : 'none';
}

function rememberSavedLogin(name) {
  if (!name) return;
  let saved = [];
  try { saved = JSON.parse(localStorage.getItem('kluxSavedLogins') || '[]'); } catch (e) {}
  saved = saved.filter(n => n.toLowerCase() !== name.toLowerCase());
  saved.unshift(name);
  saved = saved.slice(0, 8);
  localStorage.setItem('kluxSavedLogins', JSON.stringify(saved));
}
function getSavedLogins() {
  try { return JSON.parse(localStorage.getItem('kluxSavedLogins') || '[]'); } catch (e) { return []; }
}
function paintSavedLogins() {
  const c = el('kos-saved-logins');
  const saved = getSavedLogins();
  if (!saved.length) { c.innerHTML = ''; return; }
  c.innerHTML = '<div class="kos-saved-label">Saved on this device:</div>' + saved.map(n =>
    `<button class="kos-saved-row" onclick="el('kbl-user').value='${n.replace(/'/g,"\\'")}'; el('kbl-pass').focus()">
       <span class="msn-logo" style="width:18px;height:18px;vertical-align:middle"></span>
       <span>${_escapeHtml(n)}</span>
       <button class="kos-saved-x" onclick="event.stopPropagation(); forgetSavedLogin('${n.replace(/'/g,"\\'")}')" title="Forget">&#10005;</button>
     </button>`).join('');
}
function forgetSavedLogin(name) {
  let saved = getSavedLogins().filter(n => n.toLowerCase() !== name.toLowerCase());
  localStorage.setItem('kluxSavedLogins', JSON.stringify(saved));
  paintSavedLogins();
}

async function doKosLogin() {
  const username = el('kbl-user').value.trim();
  const password = el('kbl-pass').value;
  if (!username || !password) { el('kbl-msg').textContent = 'Fill both fields'; return; }
  try {
    const r = await fetch('/api/login', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username, password })
    });
    const d = await r.json();
    if (r.status === 423 && d.locked) {
      if (!confirm(d.error + '\n\nForce sign-out the other session and continue here?')) return;
      const r2 = await fetch('/api/login', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username, password, force: true })
      });
      const d2 = await r2.json();
      if (!r2.ok) { el('kbl-msg').textContent = d2.error || 'Login failed'; return; }
      finishLogin(d2.user, d2.token);
      return;
    }
    if (r.status === 403 && (d.os_ban || d.os_timeout)) {
      // Server refuses the session — show the warning modal and stop here.
      el('kbl-msg').textContent = d.error || 'Account is blocked';
      if (window.kluxShowOsModWarning) window.kluxShowOsModWarning(d);
      return;
    }
    if (!r.ok) { el('kbl-msg').textContent = d.error || 'Login failed'; return; }
    finishLogin(d.user, d.token);
  } catch (e) { el('kbl-msg').textContent = 'Network: ' + e.message; }
}
async function doKosSignup() {
  const username = el('kbs-user').value.trim();
  const password = el('kbs-pass').value;
  const bio = el('kbs-bio').value.trim();
  if (!username || !password) { el('kbs-msg').textContent = 'Screen name and password required'; return; }
  try {
    const r = await fetch('/api/signup', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username, password, bio })
    });
    const d = await r.json();
    if (!r.ok) { el('kbs-msg').textContent = d.error || 'Signup failed'; return; }
    // Auto sign in right after.
    el('kbl-user').value = username;
    el('kbl-pass').value = password;
    await doKosLogin();
  } catch (e) { el('kbs-msg').textContent = 'Network: ' + e.message; }
}
function finishLogin(user, token) {
  saveKosUser(user);
  if (token) localStorage.setItem('kluxToken', token);
  rememberSavedLogin(user.username);
  hideBootLogin();
  paintUserAppIcon();
  paintStartMenu();
  applyDesktopIconVisibility();
  applyAutisticIcon();
  applyAutisticSpawns();
  // Start launcher-style heartbeat to keep the active-login slot warm
  startKosHeartbeat();
  // Tuning is the LAN broadcast app — always-on per the OS spec.
  // Auto-open once per session, after a tiny delay so the desktop has time
  // to render its taskbar / icons first.
  setTimeout(autoOpenTuning, 350);
}

function autoOpenTuning() {
  if (!getKosUser()) return;
  // Don't auto-open more than once per session — re-opening when the user
  // closed it on purpose would be annoying.
  if (sessionStorage.getItem('kluxTuningAutoOpened') === '1') return;
  if (KOS.windows.find(w => (w.url || '').indexOf('/tuning.html') >= 0)) return;
  sessionStorage.setItem('kluxTuningAutoOpened', '1');
  try { openTuning(); } catch (e) {}
}
async function kosSignOut() {
  closeStartMenu();
  const u = getKosUser();
  const t = getKosToken();
  if (u && t) {
    navigator.sendBeacon('/api/logout',
      new Blob([JSON.stringify({ username: u.username, token: t })], { type: 'application/json' }));
  }
  localStorage.removeItem('kluxUser');
  localStorage.removeItem('kluxToken');
  // Close any open windows
  KOS.windows.slice().forEach(w => closeKw(w.id));
  if (_kosHeartbeatT) { clearInterval(_kosHeartbeatT); _kosHeartbeatT = null; }
  applyDesktopIconVisibility();
  showBootLogin();
}

// ---------- Heartbeat (keeps single-login lock alive, refreshes user data) ----------
let _kosHeartbeatT = null;
async function kosHeartbeat() {
  const u = getKosUser(); const t = getKosToken();
  if (!u || !t) return;
  try {
    const r = await fetch('/api/heartbeat', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: u.username, token: t })
    });
    if (r.status === 401) {
      alert('Your account was signed in elsewhere — KluxOS is locking out.');
      kosSignOut();
      return;
    }
    const d = await r.json().catch(() => null);
    if (r.status === 403 && d && (d.os_ban || d.os_timeout)) {
      // Mod just banned / timed-out the active session. Stop the heartbeat,
      // surface the warning modal — its OK button signs out and reloads.
      if (_kosHeartbeatT) { clearInterval(_kosHeartbeatT); _kosHeartbeatT = null; }
      if (window.kluxShowOsModWarning) window.kluxShowOsModWarning(d);
      return;
    }
    if (d && d.user) saveKosUser(d.user);
  } catch (e) {}
}
function startKosHeartbeat() {
  if (_kosHeartbeatT) clearInterval(_kosHeartbeatT);
  kosHeartbeat();
  _kosHeartbeatT = setInterval(kosHeartbeat, 10000);
}

// ---------- Start menu + search ----------
function toggleStartMenu(ev) {
  if (ev) ev.stopPropagation();
  const m = el('kos-start-menu');
  m.style.display = (m.style.display === 'block') ? 'none' : 'block';
  if (m.style.display === 'block') paintStartMenu();
}
function closeStartMenu() { el('kos-start-menu').style.display = 'none'; }
document.addEventListener('click', (e) => {
  if (!e.target.closest('.kos-start-menu') && !e.target.closest('.kos-start') && !e.target.closest('.kos-search'))
    closeStartMenu();
});

function paintStartMenu() {
  const u = getKosUser();
  if (u) {
    el('kos-start-username').textContent = u.username;
    el('kos-start-userrole').textContent = u.role + ((typeof kluxFlagFromCode === 'function') ? ' ' + kluxFlagFromCode(u.flag) : '');
    // Note: setting via textContent loses HTML, switch to innerHTML for flag
    el('kos-start-userrole').innerHTML = u.role + (typeof kluxFlagFromCode === 'function'
      ? ' &nbsp;' + kluxFlagFromCode(u.flag) : '');
  }
  paintStartApps('');
}
function paintStartApps(filter) {
  const q = (filter || '').trim().toLowerCase();
  const u = getKosUser() || {};
  const apps = KOS_APPS.filter(a => (!a.devOnly || u.role === 'dev')
                                 && (!a.modOnly || u.role === 'dev' || u.role === 'mod'))
                       .filter(a => !q || a.label.toLowerCase().includes(q) || a.keywords.includes(q));
  el('kos-start-apps').innerHTML = apps.map(a =>
    `<button class="kos-start-app" onclick="closeStartMenu(); (${a.launch.name})()">
       <img src="${a.icon}" alt="">
       <span>${_escapeHtml(a.label)}</span>
     </button>`).join('') || '<div class="subtle" style="padding:8px">No apps match.</div>';
}
function onKosSearch() { paintStartApps(el('kos-search').value); el('kos-start-menu').style.display = 'block'; }
function onKosSearchKey(ev) {
  if (ev.key === 'Enter') {
    const u = getKosUser() || {};
    const q = el('kos-search').value.trim().toLowerCase();
    const app = KOS_APPS.find(a => (!a.devOnly || u.role === 'dev')
                                && (!a.modOnly || u.role === 'dev' || u.role === 'mod')
                                && (a.label.toLowerCase().includes(q) || a.keywords.includes(q)));
    if (app) { closeStartMenu(); el('kos-search').value = ''; app.launch(); }
  } else if (ev.key === 'Escape') {
    el('kos-search').value = ''; closeStartMenu();
  }
}

// ---------- Font (FoxCalligraphy) sync ----------
function applyKosFont() {
  const f = localStorage.getItem('kosFont') || 'Tahoma';
  document.documentElement.style.setProperty('--kos-font', `"${f}", Tahoma, sans-serif`);
}

// ---------- Taskbar accent (FoxShell taskbar-color) ----------
function applyKosTaskbarAccent() {
  const c = localStorage.getItem('kosTaskbarAccent') || '';
  document.documentElement.style.setProperty('--kos-taskbar-accent', c || 'transparent');
}

window.addEventListener('storage', (e) => {
  if (e.key === 'kosFont') applyKosFont();
  if (e.key === 'kluxUser') paintUserAppIcon();
  if (e.key === 'kosTaskbarAccent') applyKosTaskbarAccent();
  if (e.key === 'kosWallpaperUrl' || e.key === 'kosWallpaperFit'
      || e.key === 'kosWallpaperNausea') loadWallpaper();
  if (e.key === 'kosTaskbarPos') applyTaskbarPosFromStorage();
  if (e.key === 'kosTaskbarMotion') applyTaskbarMotion();
  if (e.key === 'kosIconTheme') applyIconTheme();
  if (e.key && e.key.startsWith('kosAutisticIcon:')) applyAutisticIcon();
  if (e.key && e.key.startsWith('kosAutisticSpawns:')) applyAutisticSpawns();
  if (e.key === 'kosIconSizeable' || e.key === 'kosIconSizes') applyIconSizeable();
  if (e.key === 'kosRainbow') applyRainbow();
  if (e.key === 'kosAeroAmbient') applyAeroAmbient();
});
window.addEventListener('message', (e) => {
  if (!e.data) return;
  if (e.data.type === 'kos-font-change') {
    if (e.data.font) localStorage.setItem('kosFont', e.data.font);
    applyKosFont();
  }
  // FoxShell + Settings send these when a child iframe writes to localStorage:
  // because same-frame writes don't fire the 'storage' event on the
  // window that wrote, the parent receiving postMessage is the reliable
  // signal that something changed.
  if (e.data.type === 'kos-desktop-setting') {
    if (e.data.kind === 'wallpaper')        loadWallpaper();
    if (e.data.kind === 'taskbar-accent')   applyKosTaskbarAccent();
    if (e.data.kind === 'taskbar-pos')      applyTaskbarPosFromStorage();
    if (e.data.kind === 'taskbar-motion')   applyTaskbarMotion();
    if (e.data.kind === 'icon-theme')       applyIconTheme();
    if (e.data.kind === 'autistic-icon')    applyAutisticIcon();
    if (e.data.kind === 'autistic-spawns')  applyAutisticSpawns();
    if (e.data.kind === 'icon-sizeable')    applyIconSizeable();
    if (e.data.kind === 'rainbow')          applyRainbow();
    if (e.data.kind === 'aero-ambient')     applyAeroAmbient();
  }
});

// Apply the taskbar position from localStorage. Used by the Settings app's
// position picker — same path that the ctxmenu uses.
function applyTaskbarPosFromStorage() {
  const pos = localStorage.getItem('kosTaskbarPos') || 'top';
  setTaskbarPos(pos);
}
// Taskbar motion: none | wiggle | dance. Adds a body-level data-* attr
// that the CSS animation rules key off of.
function applyTaskbarMotion() {
  const m = localStorage.getItem('kosTaskbarMotion') || 'none';
  document.body.setAttribute('data-taskbar-motion', m);
}
// Icon theme: bubble | cute-worm | gothic | love | christmas. Same
// attribute lives on both <html> (set early by kos-boot.js) and <body>.
function applyIconTheme() {
  const t = localStorage.getItem('kosIconTheme') || 'bubble';
  document.documentElement.setAttribute('data-icon-theme', t);
  document.body.setAttribute('data-icon-theme', t);
}

// ---------- Boot ----------
window.addEventListener('load', () => {
  loadWallpaper();
  restoreTaskbarPrefs();
  applyKosFont();
  applyKosTaskbarAccent();
  applyTaskbarMotion();
  applyIconTheme();
  applyAutisticIcon();
  applyAutisticSpawns();
  applyIconSizeable();
  applyRainbow();
  paintNetBadge();
  tickClock();
  setInterval(tickClock, 15_000);
  installIconDragging();
  installMarqueeSelection();
  applyAeroAmbient();
  installAeroIconGloss();
  applyDesktopIconVisibility();
  paintUserAppIcon();
  paintStartMenu();
  if (!getKosUser()) showBootLogin();
  else { startKosHeartbeat(); setTimeout(autoOpenTuning, 350); }
});
