// Weather — Open-Meteo client with pixelated SVG glyphs.
// Auto-detects via navigator.geolocation; falls back to a saved location.
// Dev's stored OpenMeteo override (data/api_keys.json) is honored server-side.

function el(id) { return document.getElementById(id); }
function wxUser()  { try { return JSON.parse(localStorage.getItem('kluxUser')  || 'null'); } catch (e) { return null; } }
function wxToken() { return localStorage.getItem('kluxToken') || ''; }

const WX = { lat: null, lon: null, label: '' };

async function wxApi(path, body) {
  const me = (wxUser() || {}).username || '';
  try {
    const r = await fetch(path, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(Object.assign({ me, token: wxToken() }, body || {}))
    });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) return { _err: d.error || ('HTTP ' + r.status) };
    return d;
  } catch (e) { return { _err: e.message }; }
}

// Map Open-Meteo WMO weather codes to a friendly description + pixel glyph id.
// (See https://open-meteo.com/en/docs — codes 0..99.)
function wxCodeMeta(code) {
  if (code === 0)                             return { name: 'Clear sky',         glyph: 'sun' };
  if ([1, 2].includes(code))                  return { name: 'Mostly clear',      glyph: 'sun-cloud' };
  if (code === 3)                             return { name: 'Overcast',          glyph: 'cloud' };
  if ([45, 48].includes(code))                return { name: 'Fog',               glyph: 'fog' };
  if ([51, 53, 55, 56, 57].includes(code))    return { name: 'Drizzle',           glyph: 'rain' };
  if ([61, 63, 65, 66, 67].includes(code))    return { name: 'Rain',              glyph: 'rain' };
  if ([71, 73, 75, 77].includes(code))        return { name: 'Snow',              glyph: 'snow' };
  if ([80, 81, 82].includes(code))            return { name: 'Rain showers',      glyph: 'rain' };
  if ([85, 86].includes(code))                return { name: 'Snow showers',      glyph: 'snow' };
  if ([95, 96, 99].includes(code))            return { name: 'Thunderstorm',      glyph: 'storm' };
  return { name: 'Weather code ' + code, glyph: 'cloud' };
}

// 16×16 pixel-grid SVGs, scaled up via CSS. Each glyph is a self-contained
// SVG so the .weather-pixel container is just `innerHTML = ...`.
function wxGlyphSvg(glyph) {
  const open = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" shape-rendering="crispEdges" style="image-rendering: pixelated">';
  const close = '</svg>';
  // Helper to paint a row of pixel rects
  function rect(x, y, w, h, fill) {
    return `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${fill}"/>`;
  }
  if (glyph === 'sun') {
    return open
      + rect(7, 1, 2, 1, '#FFD787')
      + rect(7, 14, 2, 1, '#FFD787')
      + rect(1, 7, 1, 2, '#FFD787') + rect(14, 7, 1, 2, '#FFD787')
      + rect(3, 3, 2, 1, '#FFD787') + rect(11, 3, 2, 1, '#FFD787')
      + rect(3, 12, 2, 1, '#FFD787') + rect(11, 12, 2, 1, '#FFD787')
      + rect(5, 4, 6, 1, '#FFEA80')
      + rect(4, 5, 8, 1, '#FFEA80')
      + rect(4, 6, 8, 4, '#FFC93C')
      + rect(4, 10, 8, 1, '#FFEA80')
      + rect(5, 11, 6, 1, '#FFEA80')
      + rect(6, 7, 1, 1, '#FFFFFF') + rect(8, 6, 1, 1, '#FFFFFF')
      + close;
  }
  if (glyph === 'sun-cloud') {
    return open
      + rect(2, 2, 5, 1, '#FFD787')
      + rect(2, 3, 6, 3, '#FFC93C')
      + rect(2, 6, 5, 1, '#FFD787')
      + rect(5, 9, 7, 1, '#9CB3BF')
      + rect(4, 10, 9, 3, '#CFDDE3')
      + rect(5, 13, 7, 1, '#9CB3BF')
      + close;
  }
  if (glyph === 'cloud') {
    return open
      + rect(4, 4, 7, 1, '#9CB3BF')
      + rect(3, 5, 9, 1, '#9CB3BF')
      + rect(2, 6, 11, 4, '#CFDDE3')
      + rect(3, 10, 9, 1, '#9CB3BF')
      + close;
  }
  if (glyph === 'fog') {
    return open
      + rect(2, 4, 11, 1, '#CFDDE3')
      + rect(3, 6, 9, 1, '#A8BCC6')
      + rect(2, 8, 11, 1, '#CFDDE3')
      + rect(3, 10, 9, 1, '#A8BCC6')
      + rect(2, 12, 11, 1, '#CFDDE3')
      + close;
  }
  if (glyph === 'rain') {
    return open
      + rect(3, 3, 9, 1, '#9CB3BF')
      + rect(2, 4, 11, 3, '#CFDDE3')
      + rect(3, 7, 9, 1, '#9CB3BF')
      + rect(4, 9, 1, 2, '#3FA1E8') + rect(7, 9, 1, 2, '#3FA1E8') + rect(10, 9, 1, 2, '#3FA1E8')
      + rect(5, 12, 1, 2, '#3FA1E8') + rect(8, 12, 1, 2, '#3FA1E8') + rect(11, 12, 1, 2, '#3FA1E8')
      + close;
  }
  if (glyph === 'snow') {
    return open
      + rect(3, 3, 9, 1, '#9CB3BF')
      + rect(2, 4, 11, 3, '#CFDDE3')
      + rect(3, 7, 9, 1, '#9CB3BF')
      + rect(4, 9, 1, 1, '#FFFFFF') + rect(7, 9, 1, 1, '#FFFFFF') + rect(10, 9, 1, 1, '#FFFFFF')
      + rect(5, 12, 1, 1, '#FFFFFF') + rect(8, 12, 1, 1, '#FFFFFF') + rect(11, 12, 1, 1, '#FFFFFF')
      + rect(4, 13, 1, 1, '#FFFFFF') + rect(7, 13, 1, 1, '#FFFFFF') + rect(10, 13, 1, 1, '#FFFFFF')
      + close;
  }
  if (glyph === 'storm') {
    return open
      + rect(3, 3, 9, 1, '#3D2E48')
      + rect(2, 4, 11, 3, '#574166')
      + rect(3, 7, 9, 1, '#3D2E48')
      + rect(7, 8, 2, 2, '#FFD787')
      + rect(6, 10, 3, 1, '#FFD787')
      + rect(7, 11, 2, 3, '#FFD787')
      + close;
  }
  return open + rect(0, 0, 16, 16, '#CFDDE3') + close;
}

// ---- Geolocation ----
async function wxAutoLocate() {
  el('wx-msg').textContent = 'Asking the browser for your location…';
  if (!navigator.geolocation) {
    el('wx-msg').textContent = 'Browser does not expose geolocation. Type a place above.';
    return;
  }
  navigator.geolocation.getCurrentPosition(async (pos) => {
    WX.lat = pos.coords.latitude;
    WX.lon = pos.coords.longitude;
    el('wx-lat').value = WX.lat.toFixed(4);
    el('wx-lon').value = WX.lon.toFixed(4);
    el('wx-msg').textContent = '';
    // Try a quick reverse-geocode via Open-Meteo's free geocoding API.
    try {
      const r = await fetch('https://geocoding-api.open-meteo.com/v1/reverse?latitude='
        + WX.lat + '&longitude=' + WX.lon + '&count=1');
      const d = await r.json();
      const hit = (d.results || [])[0];
      if (hit) { WX.label = hit.name + (hit.country ? ', ' + hit.country : ''); }
    } catch (e) {}
    wxSavePref();
    wxFetch();
  }, (err) => {
    el('wx-msg').textContent = 'Location refused (' + err.message + '). Type lat,lon or a place.';
  }, { timeout: 8000 });
}

async function wxResolvePlace(query) {
  // Free open-meteo geocoder — first hit.
  try {
    const r = await fetch('https://geocoding-api.open-meteo.com/v1/search?name='
      + encodeURIComponent(query) + '&count=1&language=en&format=json');
    const d = await r.json();
    const hit = (d.results || [])[0];
    if (!hit) return null;
    return { lat: hit.latitude, lon: hit.longitude,
             label: hit.name + (hit.country ? ', ' + hit.country : '') };
  } catch (e) { return null; }
}

async function wxFetch() {
  // 1) Pick the input source: numeric lat/lon if present, otherwise the
  // text input (which can be "city" or "lat,lon").
  let lat = parseFloat(el('wx-lat').value);
  let lon = parseFloat(el('wx-lon').value);
  const place = (el('wx-place').value || '').trim();
  if ((isNaN(lat) || isNaN(lon)) && place) {
    const llm = place.match(/^\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)\s*$/);
    if (llm) {
      lat = parseFloat(llm[1]); lon = parseFloat(llm[2]);
      WX.label = `${lat.toFixed(2)}, ${lon.toFixed(2)}`;
    } else {
      el('wx-msg').textContent = 'Resolving "' + place + '" via Open-Meteo geocoder…';
      const r = await wxResolvePlace(place);
      if (!r) { el('wx-msg').textContent = 'No match for "' + place + '".'; return; }
      lat = r.lat; lon = r.lon; WX.label = r.label;
      el('wx-lat').value = lat.toFixed(4);
      el('wx-lon').value = lon.toFixed(4);
    }
  }
  if (isNaN(lat) || isNaN(lon)) {
    el('wx-msg').textContent = 'Enter a place or lat/lon.';
    return;
  }
  WX.lat = lat; WX.lon = lon;
  wxSavePref();
  el('wx-msg').textContent = 'Fetching…';
  const d = await wxApi('/api/weather', { lat, lon });
  if (d._err) { el('wx-msg').textContent = 'Weather failed: ' + d._err; return; }
  el('wx-msg').textContent = '';
  wxPaint(d);
}

function wxPaint(d) {
  const cur = d.current_weather || {};
  const meta = wxCodeMeta(cur.weathercode);
  el('wx-icon-now').innerHTML = wxGlyphSvg(meta.glyph);
  el('wx-place-text').textContent = WX.label || (WX.lat.toFixed(2) + ', ' + WX.lon.toFixed(2));
  el('wx-temp').innerHTML = (Math.round(cur.temperature) + '<span class="weather-temp-unit">°C</span>');
  el('wx-desc').textContent = meta.name;
  el('wx-wind').textContent = 'Wind ' + Math.round(cur.windspeed) + ' km/h · '
    + (d.timezone || 'local time');

  // Daily forecast strip
  const daily = d.daily || {};
  const days = (daily.time || []).slice(0, 7);
  const wmax = daily.temperature_2m_max || [];
  const wmin = daily.temperature_2m_min || [];
  const codes = daily.weathercode || [];
  el('wx-daily').innerHTML = days.map((day, i) => {
    const m = wxCodeMeta(codes[i] ?? 0);
    const date = new Date(day);
    const label = i === 0 ? 'Today'
      : date.toLocaleDateString(undefined, { weekday: 'short' });
    return `<div class="weather-day">
      <div class="weather-day-label">${label}</div>
      <div class="weather-day-pixel">${wxGlyphSvg(m.glyph)}</div>
      <div class="weather-day-temp">${Math.round(wmax[i])}°<span class="subtle">/${Math.round(wmin[i])}°</span></div>
    </div>`;
  }).join('');
}

function wxSavePref() {
  try {
    localStorage.setItem('kosWeatherPref', JSON.stringify({
      lat: WX.lat, lon: WX.lon, label: WX.label,
    }));
  } catch (e) {}
}
function wxLoadPref() {
  try {
    const j = JSON.parse(localStorage.getItem('kosWeatherPref') || 'null');
    if (j && typeof j.lat === 'number' && typeof j.lon === 'number') {
      WX.lat = j.lat; WX.lon = j.lon; WX.label = j.label || '';
      el('wx-lat').value = j.lat.toFixed(4);
      el('wx-lon').value = j.lon.toFixed(4);
      return true;
    }
  } catch (e) {}
  return false;
}

window.addEventListener('load', () => {
  if (wxLoadPref())   wxFetch();
  else                wxAutoLocate();
});
