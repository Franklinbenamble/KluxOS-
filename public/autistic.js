// Autistic — dancing image gallery.
//
// Drop / pick image files; they become data-URL entries in localStorage,
// keyed per-account (kosDances:<username>). Each entry renders as a tile
// that picks a random dance animation from a fixed pool. "Set as app icon"
// lifts one entry to the desktop and the Autistic icon starts dancing for
// real.

function el(id) { return document.getElementById(id); }
function auUser() { try { return JSON.parse(localStorage.getItem('kluxUser') || 'null'); } catch (e) { return null; } }

const AU = {
  // The seven dance moves. The grid picks one per tile on render; "Re-roll"
  // re-picks them. Chaos mode swaps to the harder pool.
  moves: ['spin', 'wobble', 'jump', 'shake', 'flip', 'bounce', 'weird'],
  movesHard: ['spin-fast', 'flail', 'jump-high', 'weird', 'tilt-a-whirl'],
  items: [],   // [{ id, name, src, ts }]
  rolls: {},   // id -> current dance name
};

function auKey() {
  const u = auUser();
  return 'kosDances:' + ((u && u.username) || 'guest');
}
function auLoad() {
  try { AU.items = JSON.parse(localStorage.getItem(auKey()) || '[]') || []; }
  catch (e) { AU.items = []; }
}
function auSave() {
  try { localStorage.setItem(auKey(), JSON.stringify(AU.items)); }
  catch (e) {
    el('au-msg').textContent = 'Could not save — localStorage is probably full.';
  }
}

function auPickFiles() { el('au-file').click(); }
function auOnPicked() {
  const files = Array.from(el('au-file').files || []);
  auIngest(files);
  el('au-file').value = '';
}
function auOnDrop(ev) {
  ev.preventDefault();
  el('au-dropzone').classList.remove('over');
  const files = Array.from((ev.dataTransfer && ev.dataTransfer.files) || [])
    .filter(f => /^image\//.test(f.type));
  auIngest(files);
}

async function auIngest(files) {
  if (!files.length) return;
  el('au-msg').textContent = 'Loading ' + files.length + ' image(s)…';
  let added = 0;
  for (const f of files) {
    if (f.size > 4_000_000) {
      el('au-msg').textContent = '"' + f.name + '" is too big (max ~4 MB). Skipping.';
      continue;
    }
    try {
      const src = await new Promise((res, rej) => {
        const fr = new FileReader();
        fr.onload = () => res(fr.result);
        fr.onerror = () => rej(new Error('read failed'));
        fr.readAsDataURL(f);
      });
      AU.items.unshift({
        id: 'd' + Math.random().toString(36).slice(2, 9),
        name: f.name,
        src,
        ts: Date.now(),
      });
      added++;
    } catch (e) { /* swallow per-file errors */ }
  }
  // Cap at 60 images per account so localStorage doesn't explode.
  AU.items = AU.items.slice(0, 60);
  auSave();
  auPaint();
  el('au-msg').textContent = added
    ? ('Loaded ' + added + ' image(s). Let them dance.')
    : 'No images were loaded.';
}

function auPickMove(prevId) {
  // Random move from the active pool. Avoid sticking on the same move when
  // re-rolling a single tile.
  const pool = el('au-go-hard') && el('au-go-hard').checked ? AU.movesHard : AU.moves;
  let pick;
  do { pick = pool[Math.floor(Math.random() * pool.length)]; }
  while (pool.length > 1 && AU.rolls[prevId] === pick);
  return pick;
}

function auPaint() {
  const grid = el('au-grid');
  if (!AU.items.length) {
    grid.innerHTML = '';
    el('au-dropzone').style.display = '';
    return;
  }
  el('au-dropzone').style.display = 'none';
  // Assign or keep dance moves.
  for (const it of AU.items) {
    if (!AU.rolls[it.id]) AU.rolls[it.id] = auPickMove(null);
  }
  grid.innerHTML = AU.items.map(it => {
    const move = AU.rolls[it.id];
    return `<div class="au-tile" id="tile-${it.id}">
      <div class="au-stage">
        <img class="au-img dance-${move}" src="${it.src}" alt="">
      </div>
      <div class="au-tile-meta">
        <div class="au-tile-name" title="${it.name.replace(/"/g, '&quot;')}">${it.name}</div>
        <div class="au-tile-move">${move}</div>
      </div>
      <div class="au-tile-actions">
        <button class="btn tiny" onclick="auRerollOne('${it.id}')" title="Re-roll dance">&#127922;</button>
        <button class="btn tiny" onclick="auSpawnOnDesktop('${it.id}')" title="Spawn a dancing copy on the desktop">&#10024;</button>
        <button class="btn tiny" onclick="auUseAsIcon('${it.id}')" title="Replace the Autistic icon with this image">&#128293;</button>
        <button class="btn tiny danger" onclick="auRemove('${it.id}')" title="Remove">&#10005;</button>
      </div>
    </div>`;
  }).join('');
}

function auRerollOne(id) {
  AU.rolls[id] = auPickMove(id);
  auPaint();
}
function auRandomize() {
  AU.rolls = {};
  auPaint();
  el('au-msg').textContent = 'All dances re-rolled.';
}
function auRemove(id) {
  AU.items = AU.items.filter(x => x.id !== id);
  delete AU.rolls[id];
  auSave();
  auPaint();
}
function auClearAll() {
  if (!confirm('Clear every dancing image from this account?')) return;
  AU.items = [];
  AU.rolls = {};
  auSave();
  auPaint();
}

// "Spawn on desktop" — append a free-floating dancing copy to the desktop.
// The spawn list is per-account and persists. The image animates with its
// assigned move; users can drag spawns around (handled by desktop.js).
function auSpawnOnDesktop(id) {
  const it = AU.items.find(x => x.id === id);
  if (!it) return;
  const key = 'kosAutisticSpawns:' + ((auUser() || {}).username || 'guest');
  let arr = [];
  try { arr = JSON.parse(localStorage.getItem(key) || '[]') || []; } catch (e) {}
  if (arr.length >= 16) {
    el('au-msg').textContent = 'Desktop is full — max 16 dancers per account. Remove one first.';
    return;
  }
  // Drop the spawn at a random spot in the inner half of the screen.
  const sw = (window.parent && window.parent.innerWidth)  || window.innerWidth  || 1024;
  const sh = (window.parent && window.parent.innerHeight) || window.innerHeight || 720;
  const size = 96 + Math.round(Math.random() * 80);
  arr.push({
    id: 'sp' + Math.random().toString(36).slice(2, 9),
    src: it.src,
    move: AU.rolls[id] || 'weird',
    x: Math.round(sw * 0.2 + Math.random() * sw * 0.5),
    y: Math.round(sh * 0.2 + Math.random() * sh * 0.5),
    size,
  });
  try { localStorage.setItem(key, JSON.stringify(arr)); }
  catch (e) { el('au-msg').textContent = 'Storage full — couldn\'t spawn.'; return; }
  try {
    if (window.parent && window.parent !== window) {
      window.parent.postMessage({ type: 'kos-desktop-setting', kind: 'autistic-spawns' }, '*');
    }
  } catch (e) {}
  el('au-msg').textContent = '✨ Spawned "' + it.name + '" on the desktop. ('
    + arr.length + ' dancer' + (arr.length === 1 ? '' : 's') + ' total)';
}

// "Use as Autistic app icon" — the chosen image becomes the desktop icon
// for this app, animated. Stored separately so it survives this app being
// reloaded; desktop.js applies it on boot.
function auUseAsIcon(id) {
  const it = AU.items.find(x => x.id === id);
  if (!it) return;
  const payload = { src: it.src, move: AU.rolls[id] || 'spin', ts: Date.now() };
  try {
    localStorage.setItem('kosAutisticIcon:' + ((auUser() || {}).username || 'guest'),
                          JSON.stringify(payload));
  } catch (e) {
    el('au-msg').textContent = 'Could not save icon — storage full?';
    return;
  }
  // Tell the parent KluxOS to refresh the icon.
  try {
    if (window.parent && window.parent !== window) {
      window.parent.postMessage({ type: 'kos-desktop-setting', kind: 'autistic-icon' }, '*');
    }
  } catch (e) {}
  el('au-msg').textContent = 'Now using "' + it.name + '" as the Autistic icon. Back on the desktop, look at it.';
}

function auApplyHardClass() {
  document.body.classList.toggle('chaos', el('au-go-hard').checked);
}

window.addEventListener('load', () => {
  auLoad();
  auPaint();
});
