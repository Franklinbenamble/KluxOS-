// klux-emoji.js — shared OS-wide emoji picker.
//
// Any chat surface (Messenger compose, FoxEmail compose, Tuning compose,
// even non-chat editors) can call:
//
//   KluxEmoji.open({ editor: <element>, anchor: <button>, kind: 'editor' | 'input' });
//
// The picker lazy-creates a single floating panel attached to <body> and
// reuses it across calls. Per-target state (recent emojis, last category)
// lives in localStorage so it travels with the account.
//
// Depends on emoji-data.js exposing KLUX_EMOJI + KLUX_COUNTRIES.

(function () {
  if (window.KluxEmoji) return;

  // ---- Build the Flags category from ISO codes ----
  function codeToFlag(code) {
    if (!code || code.length !== 2) return '';
    const A = 0x1F1E6;
    return String.fromCodePoint(A + code.charCodeAt(0) - 65)
         + String.fromCodePoint(A + code.charCodeAt(1) - 65);
  }
  function buildFlags() {
    if (typeof KLUX_COUNTRIES === 'undefined') return [];
    return KLUX_COUNTRIES
      .filter(([code]) => code !== 'AQ')      // skip "default Antarctica"
      .map(([code]) => codeToFlag(code))
      .filter(Boolean);
  }

  function fullCategories() {
    const out = {};
    const src = (typeof KLUX_EMOJI !== 'undefined') ? KLUX_EMOJI : {};
    for (const k of Object.keys(src)) out[k] = src[k].slice();
    out['Flags'] = buildFlags();
    return out;
  }

  // ---- Picker DOM (built once, reused) ----
  let panel = null;
  let state = {
    cats: null,
    activeCat: 'Recent',
    recent: [],
    target: null,   // current editor element
    targetKind: 'editor', // 'editor' for contenteditable, 'input' for <input>/<textarea>
  };

  function loadRecent() {
    try { state.recent = JSON.parse(localStorage.getItem('kluxEmojiRecent') || '[]'); }
    catch (e) { state.recent = []; }
  }
  function saveRecent() {
    try { localStorage.setItem('kluxEmojiRecent', JSON.stringify(state.recent.slice(0, 48))); }
    catch (e) {}
  }
  function bumpRecent(em) {
    state.recent = [em, ...state.recent.filter(x => x !== em)].slice(0, 48);
    saveRecent();
  }

  function buildPanel() {
    panel = document.createElement('div');
    panel.id = 'klux-emoji-panel';
    panel.className = 'klux-emoji-panel';
    panel.innerHTML = `
      <div class="klux-emoji-head">
        <input class="klux-emoji-search" placeholder="search emoji…">
        <button class="klux-emoji-close" title="Close">&#10005;</button>
      </div>
      <div class="klux-emoji-cats" id="klux-emoji-cats"></div>
      <div class="klux-emoji-grid" id="klux-emoji-grid"></div>
    `;
    document.body.appendChild(panel);
    panel.querySelector('.klux-emoji-close').onclick = close;
    panel.querySelector('.klux-emoji-search').addEventListener('input', (e) => {
      paintGrid(e.target.value);
    });
    // Click-outside closes
    document.addEventListener('mousedown', (ev) => {
      if (panel.style.display !== 'flex') return;
      if (panel.contains(ev.target)) return;
      // Don't close if the click was on the anchor button that opened it
      if (panel._anchor && panel._anchor.contains(ev.target)) return;
      close();
    });
  }

  function paintCats() {
    const cats = ['Recent', ...Object.keys(state.cats)];
    const c = panel.querySelector('#klux-emoji-cats');
    c.innerHTML = cats.map(cat =>
      `<button data-cat="${cat}" class="${cat === state.activeCat ? 'active' : ''}">${catGlyph(cat)}</button>`).join('');
    c.querySelectorAll('button').forEach(b => {
      b.onclick = () => {
        state.activeCat = b.dataset.cat;
        paintCats();
        paintGrid('');
        panel.querySelector('.klux-emoji-search').value = '';
      };
    });
  }
  function catGlyph(cat) {
    return ({ Recent: '🕘', Smileys: '😀', People: '👋', Animals: '🐾',
              Food: '🍎', Travel: '✈️', Sports: '⚽', Objects: '💡',
              Symbols: '❤️', Flags: '🏳️' })[cat] || cat[0];
  }

  function paintGrid(query) {
    const grid = panel.querySelector('#klux-emoji-grid');
    let list = [];
    const q = (query || '').trim().toLowerCase();
    if (q) {
      // Search across every category — naive name search would need a name
      // map; we can't search by name without one, so glyph search is the
      // emoji itself OR substring across the joined string. Useful for
      // pasting a known glyph; otherwise the user clicks a category.
      const all = [].concat(...Object.values(state.cats));
      list = all.filter(em => em.includes(q));
      if (!list.length) list = all.slice(0, 200);  // fallback: show some
    } else if (state.activeCat === 'Recent') {
      list = state.recent.length ? state.recent : (state.cats.Smileys || []).slice(0, 32);
    } else {
      list = state.cats[state.activeCat] || [];
    }
    grid.innerHTML = list.map(em =>
      `<button class="klux-emoji-cell" data-em="${em}">${em}</button>`).join('');
    grid.querySelectorAll('.klux-emoji-cell').forEach(b => {
      b.onclick = () => pick(b.dataset.em);
    });
  }

  function pick(em) {
    if (!state.target || !em) return;
    bumpRecent(em);
    if (state.targetKind === 'input') {
      const t = state.target;
      const start = t.selectionStart || 0;
      const end   = t.selectionEnd   || 0;
      const before = t.value.slice(0, start);
      const after  = t.value.slice(end);
      t.value = before + em + after;
      const pos = start + em.length;
      t.setSelectionRange(pos, pos);
      t.dispatchEvent(new Event('input', { bubbles: true }));
      t.focus();
    } else {
      // Route through the shared rich-insert helper so the saved caret
      // position (captured when the editor lost focus to the picker panel)
      // is restored before the emoji is written. Falls back to the old
      // execCommand path if the helper isn't loaded yet.
      if (window.KluxRichInsert) {
        window.KluxRichInsert.insertText(state.target, em);
      } else {
        state.target.focus();
        try { document.execCommand('insertText', false, em); }
        catch (e) {
          try { document.execCommand('insertHTML', false, em); }
          catch (e2) { state.target.innerHTML += em; }
        }
      }
    }
  }

  function positionPanel(anchor) {
    panel.style.position = 'fixed';
    if (anchor && anchor.getBoundingClientRect) {
      const r = anchor.getBoundingClientRect();
      // Prefer above the anchor; fall back to below if no room.
      const desiredTop = r.top - 360;
      panel.style.left = Math.max(8, Math.min(window.innerWidth - 348, r.left)) + 'px';
      panel.style.top  = (desiredTop > 8 ? desiredTop : Math.min(window.innerHeight - 360, r.bottom + 6)) + 'px';
    } else {
      panel.style.left = (window.innerWidth - 340) / 2 + 'px';
      panel.style.top = (window.innerHeight - 360) / 2 + 'px';
    }
    panel._anchor = anchor || null;
  }

  function open(opts) {
    opts = opts || {};
    if (!panel) buildPanel();
    state.cats = fullCategories();
    loadRecent();
    state.target = opts.editor || opts.target || document.activeElement;
    state.targetKind = opts.kind
      || (state.target && state.target.tagName === 'TEXTAREA') ? 'input'
      : (state.target && state.target.tagName === 'INPUT') ? 'input'
      : 'editor';
    paintCats();
    paintGrid('');
    panel.style.display = 'flex';
    positionPanel(opts.anchor);
    setTimeout(() => panel.querySelector('.klux-emoji-search').focus(), 30);
  }
  function close() {
    if (panel) panel.style.display = 'none';
  }
  function toggle(opts) {
    if (panel && panel.style.display === 'flex') close();
    else open(opts);
  }

  window.KluxEmoji = { open, close, toggle };
})();
