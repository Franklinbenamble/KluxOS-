// FoxCalligraphy — system-wide font picker.

// A curated set of ~100 fonts. Most are bundled with Windows / macOS / common
// installs. Fonts that aren't present fall back to Tahoma automatically.
const FOX_FONTS = [
  // Sans-serif (classic)
  'Tahoma', 'Arial', 'Arial Black', 'Helvetica', 'Verdana', 'Trebuchet MS',
  'Geneva', 'Lucida Sans Unicode', 'Lucida Grande', 'Microsoft Sans Serif',
  'MS Sans Serif', 'MS Reference Sans Serif',
  // Sans-serif (modern Windows)
  'Segoe UI', 'Segoe UI Light', 'Segoe UI Semibold', 'Segoe UI Black',
  'Calibri', 'Calibri Light', 'Candara', 'Corbel', 'Open Sans', 'Roboto',
  'Inter', 'Source Sans Pro', 'Lato', 'Montserrat', 'Noto Sans',
  // Sans-serif (modern Mac/Apple)
  'San Francisco', 'SF Pro Display', '-apple-system', 'BlinkMacSystemFont',
  // Display / fun
  'Impact', 'Bauhaus 93', 'Bell MT', 'Berlin Sans FB', 'Century Gothic',
  'Cooper Black', 'Comic Sans MS', 'Comic Neue', 'Chiller', 'Curlz MT',
  'Forte', 'Freestyle Script', 'Gigi', 'Haettenschweiler', 'Harlow Solid Italic',
  'Harrington', 'Magneto', 'Mistral', 'Modern No. 20', 'Ravie',
  'Snap ITC', 'Stencil', 'Tw Cen MT', 'Tw Cen MT Condensed', 'Wide Latin',
  // Serif (classic books)
  'Times New Roman', 'Times', 'Georgia', 'Cambria', 'Constantia', 'Bookman Old Style',
  'Book Antiqua', 'Palatino', 'Palatino Linotype', 'Garamond', 'Goudy Old Style',
  'Sylfaen', 'Sitka', 'Sitka Text', 'Mongolian Baiti',
  // Serif (modern)
  'Merriweather', 'Playfair Display', 'PT Serif', 'Lora', 'Cormorant',
  // Mono
  'Courier New', 'Courier', 'Consolas', 'Lucida Console', 'Cascadia Code',
  'Cascadia Mono', 'Fira Code', 'JetBrains Mono', 'Source Code Pro',
  'Menlo', 'Monaco', 'OCR A Extended',
  // Handwriting
  'Brush Script MT', 'Edwardian Script ITC', 'French Script MT', 'Kunstler Script',
  'Lucida Handwriting', 'Monotype Corsiva', 'Old English Text MT',
  'Papyrus', 'Pristina', 'Rage Italic', 'Rockwell', 'Script MT Bold',
  'Segoe Print', 'Segoe Script', 'Viner Hand ITC', 'Vivaldi', 'Vladimir Script',
  // System defaults
  'system-ui', 'sans-serif', 'serif', 'monospace', 'cursive', 'fantasy',
];

function el(id) { return document.getElementById(id); }

function currentFont() {
  return localStorage.getItem('kosFont') || 'Tahoma';
}

function renderFonts(filter) {
  const grid = el('fox-grid');
  const q = (filter || '').trim().toLowerCase();
  const cur = currentFont();
  const list = FOX_FONTS.filter(f => !q || f.toLowerCase().includes(q));
  grid.innerHTML = list.map(f => `
    <button class="fox-card${f === cur ? ' active' : ''}" onclick="pickFont('${f.replace(/'/g, "\\'")}')">
      <div class="fox-card-name">${f}</div>
      <div class="fox-card-sample" style="font-family: '${f}', Tahoma, sans-serif">
        The quick brown fox jumps over the lazy dog.<br>
        1234567890 &amp; ABCDEF abcdef ::y2k::
      </div>
    </button>
  `).join('') || '<div class="subtle" style="padding:20px">No fonts match.</div>';
}
function filterFonts() { renderFonts(el('fox-search').value); }

function pickFont(name) {
  localStorage.setItem('kosFont', name);
  el('fox-current').textContent = '(current: ' + name + ')';
  // Apply locally and notify other tabs (same origin) via the storage event.
  applyFontEverywhere(name);
  // If this page is inside an OS window, post a message up to the desktop too.
  if (window.parent && window.parent !== window) {
    try { window.parent.postMessage({ type: 'kos-font-change', font: name }, '*'); } catch (e) {}
  }
  renderFonts(el('fox-search').value);
}
function resetFont() { pickFont('Tahoma'); }

function applyFontEverywhere(name) {
  document.documentElement.style.setProperty('--kos-font', `"${name}", Tahoma, sans-serif`);
}

window.addEventListener('load', () => {
  applyFontEverywhere(currentFont());
  el('fox-current').textContent = '(current: ' + currentFont() + ')';
  renderFonts('');
});
