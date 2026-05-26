// KluxOS Settings — Frutiger Aero. Wallpaper / Taskbar / Icons.
// Writes to localStorage; broadcasts changes to the parent KluxOS window via
// postMessage so the active desktop reflects every change live.

function el(id) { return document.getElementById(id); }

const ST = {
  tab: 'wallpaper',
};

function stSwitch(tab) {
  ST.tab = tab;
  document.querySelectorAll('.settings-tab').forEach(b =>
    b.classList.toggle('active', b.dataset.tab === tab));
  document.querySelectorAll('.settings-pane').forEach(p => p.style.display = 'none');
  el('settings-pane-' + tab).style.display = '';
  el('settings-pane-' + tab).classList.add('active');
}

// Notify parent KluxOS that one of these settings changed; the parent's
// message listener re-applies the relevant CSS variable / class.
function stNotify(kind) {
  try {
    if (window.parent && window.parent !== window) {
      window.parent.postMessage({ type: 'kos-desktop-setting', kind }, '*');
    }
  } catch (e) {}
}

// ============================================================
// WALLPAPER
// ============================================================
function stLoadWallpaperUI() {
  el('st-wp-url').value = localStorage.getItem('kosWallpaperUrl') || '';
  const fit = localStorage.getItem('kosWallpaperFit') || 'cover';
  document.querySelectorAll('#st-wp-fit-row button').forEach(b =>
    b.classList.toggle('active', b.dataset.fit === fit));
  el('st-wp-nausea').checked = localStorage.getItem('kosWallpaperNausea') === '1';
  // Ambient bubbles + fish (default OFF for new accounts)
  const ambEl = el('st-wp-ambient');
  if (ambEl) ambEl.checked = localStorage.getItem('kosAeroAmbient') === '1';
  stPaintPreview();
}
function stApplyAmbient() {
  const on = el('st-wp-ambient').checked;
  localStorage.setItem('kosAeroAmbient', on ? '1' : '0');
  stNotify('aero-ambient');
}

function stApplyWallpaper() {
  const url = (el('st-wp-url').value || '').trim();
  if (url) localStorage.setItem('kosWallpaperUrl', url);
  else     localStorage.removeItem('kosWallpaperUrl');
  el('st-wp-nausea') && localStorage.setItem('kosWallpaperNausea',
    el('st-wp-nausea').checked ? '1' : '0');
  stNotify('wallpaper');
  stPaintPreview();
}
function stResetWallpaper() {
  el('st-wp-url').value = '';
  el('st-wp-nausea').checked = false;
  localStorage.removeItem('kosWallpaperUrl');
  localStorage.setItem('kosWallpaperNausea', '0');
  // Don't blow away the fit setting — user keeps their preference.
  stNotify('wallpaper');
  stPaintPreview();
}

document.addEventListener('click', (ev) => {
  const fitBtn = ev.target.closest('#st-wp-fit-row button');
  if (fitBtn) {
    localStorage.setItem('kosWallpaperFit', fitBtn.dataset.fit);
    document.querySelectorAll('#st-wp-fit-row button').forEach(b =>
      b.classList.toggle('active', b === fitBtn));
    stNotify('wallpaper');
    stPaintPreview();
  }
  const posBtn = ev.target.closest('#st-tb-pos-row button');
  if (posBtn) {
    localStorage.setItem('kosTaskbarPos', posBtn.dataset.pos);
    localStorage.setItem('kosTaskbarPosUserSet', '1');
    document.querySelectorAll('#st-tb-pos-row button').forEach(b =>
      b.classList.toggle('active', b === posBtn));
    stNotify('taskbar-pos');
  }
  const motBtn = ev.target.closest('#st-tb-motion-row button');
  if (motBtn) {
    localStorage.setItem('kosTaskbarMotion', motBtn.dataset.motion);
    document.querySelectorAll('#st-tb-motion-row button').forEach(b =>
      b.classList.toggle('active', b === motBtn));
    stNotify('taskbar-motion');
  }
  const themeBtn = ev.target.closest('#st-icon-themegrid button');
  if (themeBtn) {
    localStorage.setItem('kosIconTheme', themeBtn.dataset.theme);
    document.querySelectorAll('#st-icon-themegrid button').forEach(b =>
      b.classList.toggle('active', b === themeBtn));
    stNotify('icon-theme');
  }
});

el('st-wp-file').addEventListener('change', async () => {
  const f = el('st-wp-file').files[0];
  if (!f) return;
  if (f.size > 10_000_000) { alert('Wallpaper too large (max 10 MB).'); return; }
  const dataUrl = await new Promise(res => {
    const fr = new FileReader(); fr.onload = () => res(fr.result); fr.readAsDataURL(f);
  });
  el('st-wp-url').value = dataUrl;
  stApplyWallpaper();
});

// Re-render the mock-desktop preview so the user can see fit / nausea live.
// Uses the SAME helper the real desktop calls (window.parent.kluxApplyWallpaperFit)
// so preview pixels match desktop pixels modulo the smaller frame size.
function stPaintPreview() {
  const url  = (el('st-wp-url').value || '').trim() || '/aero/wallpaper-aero.svg';
  const wp   = el('st-wp-preview-wp');
  const naus = el('st-wp-nausea').checked;
  wp.style.backgroundImage = `url("${url}")`;
  // Delegate fit math to the parent KluxOS's shared helper so any future
  // tweak there automatically updates the preview too.
  try {
    if (window.parent && window.parent !== window
        && typeof window.parent.kluxApplyWallpaperFit === 'function') {
      window.parent.kluxApplyWallpaperFit(wp);
    } else {
      // Standalone fallback (Settings opened directly, no parent): mirror the
      // same logic locally so the preview still works.
      const fit = localStorage.getItem('kosWallpaperFit') || 'cover';
      wp.style.backgroundRepeat = (fit === 'tile') ? 'repeat' : 'no-repeat';
      wp.style.backgroundPosition = (fit === 'tile') ? 'top left' : 'center';
      wp.style.backgroundSize =
        fit === 'tile' ? 'auto' :
        fit === 'contain' ? 'contain' :
        fit === 'stretch' ? '100% 100%' :
        fit === 'center' ? 'auto' : 'cover';
    }
  } catch (e) {}
  wp.classList.toggle('nausea', naus);
}

// ============================================================
// TASKBAR
// ============================================================
function stLoadTaskbarUI() {
  const pos = localStorage.getItem('kosTaskbarPos') || 'top';
  document.querySelectorAll('#st-tb-pos-row button').forEach(b =>
    b.classList.toggle('active', b.dataset.pos === pos));
  const color = localStorage.getItem('kosTaskbarAccent') || '#5FB7E8';
  try { el('st-tb-color').value = color; } catch (e) {}
  const mot = localStorage.getItem('kosTaskbarMotion') || 'none';
  document.querySelectorAll('#st-tb-motion-row button').forEach(b =>
    b.classList.toggle('active', b.dataset.motion === mot));
}
function stApplyTaskbar() {
  const c = el('st-tb-color').value;
  if (c) localStorage.setItem('kosTaskbarAccent', c);
  stNotify('taskbar-accent');
}
function stTaskbarColorClear() {
  localStorage.removeItem('kosTaskbarAccent');
  stNotify('taskbar-accent');
}

// ============================================================
// ICONS
// ============================================================
function stLoadIconUI() {
  const theme = localStorage.getItem('kosIconTheme') || 'bubble';
  document.querySelectorAll('#st-icon-themegrid button').forEach(b =>
    b.classList.toggle('active', b.dataset.theme === theme));
}

window.addEventListener('load', () => {
  stLoadWallpaperUI();
  stLoadTaskbarUI();
  stLoadIconUI();
});
