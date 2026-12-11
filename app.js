/* ==========================================================================
   ISOBAR — Weather Intelligence Platform (app.js)
   Modular structure: Utils, WCode, CacheStore, Store, Api, Sky, Charts, UI, App
   Data: Open-Meteo (no API key required).
========================================================================== */
'use strict';

/* ---------------------------------------------------------------------- */
/* Utils                                                                   */
/* ---------------------------------------------------------------------- */
const Utils = (() => {
  const $ = (sel) => document.querySelector(sel);
  const $all = (sel) => Array.from(document.querySelectorAll(sel));

  function toast(msg) {
    const host = $('#toast-host');
    const t = document.createElement('div');
    t.className = 'toast glass';
    t.textContent = msg;
    host.appendChild(t);
    setTimeout(() => {
      t.style.opacity = '0';
      t.style.transition = 'opacity .3s';
      setTimeout(() => t.remove(), 300);
    }, 2600);
  }

  const cToF = (c) => (c * 9) / 5 + 32;
  const kmhToMph = (k) => k * 0.621371;
  const mmToIn = (m) => m * 0.0393701;
  const kmToMi = (k) => k * 0.621371;

  function escapeHtml(str) {
    return String(str ?? '').replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
  }

  /** Return "YYYY-MM-DDTHH" in the given IANA timezone (e.g. "2026-12-11T18"). */
  function localIsoHour(tz) {
    try {
      const parts = new Intl.DateTimeFormat('en-CA', {
        timeZone: tz || 'UTC', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hour12: false,
      }).formatToParts(new Date());
      const get = (t) => parts.find((p) => p.type === t)?.value || '00';
      const hr = get('hour') === '24' ? '00' : get('hour');
      return `${get('year')}-${get('month')}-${get('day')}T${hr}`;
    } catch (e) {
      return new Date().toISOString().slice(0, 13);
    }
  }

  /** Return "YYYY-MM-DD" in the given timezone offset by `daysOffset` days. */
  function localDateOffset(tz, daysOffset = 0) {
    try {
      const target = new Date(Date.now() + daysOffset * 86400000);
      return new Intl.DateTimeFormat('en-CA', { timeZone: tz || 'UTC', year: 'numeric', month: '2-digit', day: '2-digit' }).format(target);
    } catch (e) {
      return new Date(Date.now() + daysOffset * 86400000).toISOString().slice(0, 10);
    }
  }

  /** Format "YYYY-MM-DDTHH:MM" (already in location's local time) as "6:45 AM". */
  function fmtIsoTime(isoStr) {
    if (!isoStr || !isoStr.includes('T')) return '--';
    const [hh, mm] = isoStr.split('T')[1].split(':').map(Number);
    const ampm = hh >= 12 ? 'PM' : 'AM';
    const h12 = hh % 12 || 12;
    return `${String(h12).padStart(2, '0')}:${String(mm).padStart(2, '0')} ${ampm}`;
  }

  /** Format "YYYY-MM-DDTHH:MM" as "6 PM". */
  function fmtIsoHour(isoStr) {
    if (!isoStr || !isoStr.includes('T')) return '--';
    const hh = parseInt(isoStr.split('T')[1].split(':')[0], 10);
    return `${hh % 12 || 12} ${hh >= 12 ? 'PM' : 'AM'}`;
  }

  /** Parse "YYYY-MM-DD" safely without local-timezone day shifts. */
  function parseIsoDate(dateStr) {
    const [y, m, d] = dateStr.split('-').map(Number);
    return new Date(Date.UTC(y, m - 1, d, 12, 0, 0));
  }

  function degToCompass(deg) {
    const dirs = ['N','NNE','NE','ENE','E','ESE','SE','SSE','S','SSW','SW','WSW','W','WNW','NW','NNW'];
    return dirs[Math.round(deg / 22.5) % 16];
  }

  /** Animate a number node from its current text to a target integer. */
  function animateNumber(el, target, duration = 650) {
    const start = parseFloat(el.dataset.raw || el.textContent) || 0;
    const startTime = performance.now();
    function ease(t) { return 1 - Math.pow(1 - t, 3); }
    function tick(now) {
      const p = Math.min((now - startTime) / duration, 1);
      const val = start + (target - start) * ease(p);
      el.textContent = Math.round(val);
      if (p < 1) requestAnimationFrame(tick);
      else el.dataset.raw = target;
    }
    requestAnimationFrame(tick);
  }

  return { $, $all, toast, cToF, kmhToMph, mmToIn, kmToMi, escapeHtml, localIsoHour, localDateOffset, fmtIsoTime, fmtIsoHour, parseIsoDate, degToCompass, animateNumber };
})();

/* ---------------------------------------------------------------------- */
/* Weather code → label / icon / mood category                            */
/* ---------------------------------------------------------------------- */
const WCode = (() => {
  const MAP = {
    0:{label:'Clear sky', icon:'☀️', cat:'clear'},
    1:{label:'Mainly clear', icon:'🌤️', cat:'clear'},
    2:{label:'Partly cloudy', icon:'⛅', cat:'cloudy'},
    3:{label:'Overcast', icon:'☁️', cat:'cloudy'},
    45:{label:'Fog', icon:'🌫️', cat:'fog'},
    48:{label:'Rime fog', icon:'🌫️', cat:'fog'},
    51:{label:'Light drizzle', icon:'🌦️', cat:'rain'},
    53:{label:'Drizzle', icon:'🌦️', cat:'rain'},
    55:{label:'Dense drizzle', icon:'🌧️', cat:'rain'},
    56:{label:'Freezing drizzle', icon:'🌧️', cat:'rain'},
    57:{label:'Freezing drizzle', icon:'🌧️', cat:'rain'},
    61:{label:'Light rain', icon:'🌦️', cat:'rain'},
    63:{label:'Rain', icon:'🌧️', cat:'rain'},
    65:{label:'Heavy rain', icon:'🌧️', cat:'rain'},
    66:{label:'Freezing rain', icon:'🌧️', cat:'rain'},
    67:{label:'Heavy freezing rain', icon:'🌧️', cat:'rain'},
    71:{label:'Light snow', icon:'🌨️', cat:'snow'},
    73:{label:'Snow', icon:'❄️', cat:'snow'},
    75:{label:'Heavy snow', icon:'❄️', cat:'snow'},
    77:{label:'Snow grains', icon:'❄️', cat:'snow'},
    80:{label:'Rain showers', icon:'🌦️', cat:'rain'},
    81:{label:'Rain showers', icon:'🌧️', cat:'rain'},
    82:{label:'Violent showers', icon:'⛈️', cat:'storm'},
    85:{label:'Snow showers', icon:'🌨️', cat:'snow'},
    86:{label:'Heavy snow showers', icon:'❄️', cat:'snow'},
    95:{label:'Thunderstorm', icon:'⛈️', cat:'storm'},
    96:{label:'Thunderstorm + hail', icon:'⛈️', cat:'storm'},
    99:{label:'Severe thunderstorm', icon:'⛈️', cat:'storm'},
  };
  return { get: (code) => MAP[code] || { label: 'Unknown', icon: '🌡️', cat: 'cloudy' } };
})();

/* ---------------------------------------------------------------------- */
/* CacheStore — offline cache for recently viewed locations               */
/* ---------------------------------------------------------------------- */
const CacheStore = (() => {
  const KEY_PREFIX = 'iso_cache:';
  const MAX_AGE_MS = 1000 * 60 * 60 * 6; // 6h freshness hint (still usable offline beyond this)
  const MAX_ENTRIES = 12;

  function key(place) { return `${KEY_PREFIX}${place.lat.toFixed(2)},${place.lon.toFixed(2)}`; }

  function prune() {
    try {
      const entries = [];
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        if (k && k.startsWith(KEY_PREFIX)) {
          try { entries.push({ k, ts: JSON.parse(localStorage.getItem(k))?.ts || 0 }); } catch (e) { entries.push({ k, ts: 0 }); }
        }
      }
      if (entries.length > MAX_ENTRIES) {
        entries.sort((a, b) => a.ts - b.ts);
        entries.slice(0, entries.length - MAX_ENTRIES).forEach((e) => localStorage.removeItem(e.k));
      }
    } catch (e) { /* ignore */ }
  }

  function set(place, weather, aqi) {
    try {
      localStorage.setItem(key(place), JSON.stringify({ place, weather, aqi, ts: Date.now() }));
      prune();
    } catch (e) { /* storage full or unavailable — fail silently */ }
  }

  function get(place) {
    try {
      const raw = localStorage.getItem(key(place));
      return raw ? JSON.parse(raw) : null;
    } catch (e) { return null; }
  }

  function has(place) { return !!get(place); }

  function isFresh(entry) { return entry && (Date.now() - entry.ts) < MAX_AGE_MS; }

  return { set, get, has, isFresh };
})();

/* ---------------------------------------------------------------------- */
/* Store — favorites / recents / preferences (localStorage)               */
/* ---------------------------------------------------------------------- */
const Store = (() => {
  const state = {
    unit: localStorage.getItem('iso_unit') || 'metric',
    theme: localStorage.getItem('iso_theme') || 'light',
    favorites: JSON.parse(localStorage.getItem('iso_favs') || '[]'),
    recents: JSON.parse(localStorage.getItem('iso_recents') || '[]'),
  };

  function persist() {
    localStorage.setItem('iso_favs', JSON.stringify(state.favorites));
    localStorage.setItem('iso_recents', JSON.stringify(state.recents));
    localStorage.setItem('iso_unit', state.unit);
    localStorage.setItem('iso_theme', state.theme);
  }

  function sameSpot(a, b) { return a.name === b.name && Math.abs(a.lat - b.lat) < 0.01; }

  function addRecent(place) {
    state.recents = state.recents.filter((r) => !sameSpot(r, place));
    state.recents.unshift(place);
    state.recents = state.recents.slice(0, 8);
    persist();
  }

  function isFavorite(place) { return state.favorites.some((f) => sameSpot(f, place)); }

  function toggleFavorite(place) {
    const idx = state.favorites.findIndex((f) => sameSpot(f, place));
    if (idx >= 0) { state.favorites.splice(idx, 1); persist(); return false; }
    state.favorites.push(place); persist(); return true;
  }

  function removeFavorite(i) { state.favorites.splice(i, 1); persist(); }

  return { state, persist, addRecent, isFavorite, toggleFavorite, removeFavorite, sameSpot };
})();

/* ---------------------------------------------------------------------- */
/* Api — Open-Meteo network calls                                         */
/* ---------------------------------------------------------------------- */
const Api = (() => {
  const FORECAST = 'https://api.open-meteo.com/v1/forecast';
  const GEOCODE = 'https://geocoding-api.open-meteo.com/v1/search';
  const AQI = 'https://air-quality-api.open-meteo.com/v1/air-quality';
  const ARCHIVE = 'https://archive-api.open-meteo.com/v1/archive';
  const REVGEO = 'https://api.bigdatacloud.net/data/reverse-geocode-client';

  async function geocodeSearch(q) {
    if (!q || q.length < 2) return [];
    const url = `${GEOCODE}?name=${encodeURIComponent(q)}&count=7&language=en&format=json`;
    const res = await fetch(url);
    const json = await res.json();
    return json.results || [];
  }

  async function fetchWeather(lat, lon) {
    const params = new URLSearchParams({
      latitude: lat, longitude: lon,
      current: 'temperature_2m,relative_humidity_2m,apparent_temperature,is_day,precipitation,weather_code,cloud_cover,pressure_msl,wind_speed_10m,wind_direction_10m,wind_gusts_10m,visibility',
      hourly: 'temperature_2m,apparent_temperature,precipitation_probability,weather_code,wind_speed_10m,wind_direction_10m,uv_index,visibility,relative_humidity_2m',
      daily: 'weather_code,temperature_2m_max,temperature_2m_min,sunrise,sunset,uv_index_max,precipitation_probability_max,precipitation_sum,wind_speed_10m_max,wind_direction_10m_dominant',
      timezone: 'auto',
      forecast_days: '16',
    });
    const res = await fetch(`${FORECAST}?${params}`);
    if (!res.ok) throw new Error('forecast fetch failed');
    return res.json();
  }

  async function fetchAQI(lat, lon) {
    const params = new URLSearchParams({
      latitude: lat, longitude: lon,
      current: 'us_aqi,pm2_5,pm10,ozone,nitrogen_dioxide,carbon_monoxide',
      hourly: 'us_aqi',
      timezone: 'auto',
    });
    try {
      const res = await fetch(`${AQI}?${params}`);
      return res.ok ? res.json() : null;
    } catch (e) { return null; }
  }

  async function fetchYesterday(lat, lon, tz) {
    try {
      const ds = Utils.localDateOffset(tz, -1);
      const params = new URLSearchParams({ latitude: lat, longitude: lon, start_date: ds, end_date: ds, daily: 'temperature_2m_max,temperature_2m_min', timezone: tz || 'auto' });
      const res = await fetch(`${ARCHIVE}?${params}`);
      return res.ok ? (await res.json()).daily : null;
    } catch (e) { return null; }
  }

  async function reverseGeocode(lat, lon) {
    try {
      const res = await fetch(`${REVGEO}?latitude=${lat}&longitude=${lon}&localityLanguage=en`);
      const j = await res.json();
      return { name: j.city || j.locality || j.principalSubdivision || 'Current location', region: j.principalSubdivision || '', country: j.countryName || '' };
    } catch (e) {
      return { name: 'Current location', region: '', country: '' };
    }
  }

  return { geocodeSearch, fetchWeather, fetchAQI, fetchYesterday, reverseGeocode };
})();

/* ---------------------------------------------------------------------- */
/* Sky — animated canvas background, reacts to live weather mood          */
/* ---------------------------------------------------------------------- */
const Sky = (() => {
  let canvas, ctx, w, h;
  let scene = 'clear', isDay = true;
  let particles = [];
  let lastLightning = 0;
  let rafId = null;
  let inView = true;
  const reducedMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  function isStaticScene() {
    return reducedMotion || (scene === 'clear' && isDay);
  }

  function shouldAnimate() {
    return !isStaticScene() && !document.hidden && inView;
  }

  function startLoop() {
    if (rafId == null && shouldAnimate()) {
      rafId = requestAnimationFrame(loop);
    }
  }

  function stopLoop() {
    if (rafId != null) {
      cancelAnimationFrame(rafId);
      rafId = null;
    }
  }

  function init() {
    canvas = document.getElementById('skyCanvas');
    ctx = canvas.getContext('2d');
    resize();
    window.addEventListener('resize', resize);
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) stopLoop();
      else startLoop();
    });
    if ('IntersectionObserver' in window) {
      new IntersectionObserver((entries) => {
        inView = entries[0].isIntersecting;
        if (inView) startLoop();
        else stopLoop();
      }, { threshold: 0.05 }).observe(canvas.parentElement);
    }
    drawFrame(0);
    startLoop();
  }
  function resize() {
    const r = canvas.parentElement.getBoundingClientRect();
    canvas.width = r.width * devicePixelRatio;
    canvas.height = r.height * devicePixelRatio;
    canvas.style.width = r.width + 'px';
    canvas.style.height = r.height + 'px';
    ctx.setTransform(devicePixelRatio, 0, 0, devicePixelRatio, 0, 0);
    w = r.width; h = r.height;
    buildParticles();
    drawFrame(0);
  }
  function buildParticles() {
    particles = [];
    let count = 0, type = 'none';
    if (scene === 'rain') { count = 90; type = 'rain'; }
    else if (scene === 'storm') { count = 140; type = 'rain'; }
    else if (scene === 'snow') { count = 70; type = 'snow'; }
    else if (scene === 'cloudy' || scene === 'fog') { count = 5; type = 'cloud'; }
    else if (scene === 'clear') { count = isDay ? 0 : 90; type = 'star'; }
    for (let i = 0; i < count; i++) {
      if (type === 'rain') particles.push({ x: Math.random()*w, y: Math.random()*h, len: 10+Math.random()*16, spd: 6+Math.random()*6, op: 0.2+Math.random()*0.3 });
      if (type === 'snow') particles.push({ x: Math.random()*w, y: Math.random()*h, r: 1.4+Math.random()*2.4, spd: 0.5+Math.random()*1.2, drift: Math.random()*1.2-0.6, op: 0.5+Math.random()*0.5 });
      if (type === 'star') particles.push({ x: Math.random()*w, y: Math.random()*h*0.7, r: 0.6+Math.random()*1.3, tw: Math.random()*Math.PI*2 });
      if (type === 'cloud') particles.push({ x: Math.random()*w, y: 20+Math.random()*h*0.4, scale: 0.6+Math.random()*0.9, spd: 0.12+Math.random()*0.15, op: 0.18+Math.random()*0.18 });
    }
  }
  function setScene(cat, day) {
    scene = cat; isDay = day;
    buildParticles();
    stopLoop();
    drawFrame(0);
    startLoop();
  }

  function drawCloud(p) {
    ctx.save();
    ctx.globalAlpha = p.op;
    ctx.translate(p.x, p.y);
    ctx.scale(p.scale, p.scale);
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.ellipse(0, 0, 46, 22, 0, 0, Math.PI*2);
    ctx.ellipse(34, 6, 32, 18, 0, 0, Math.PI*2);
    ctx.ellipse(-34, 8, 30, 16, 0, 0, Math.PI*2);
    ctx.fill();
    ctx.restore();
  }

  function drawFrame(t) {
    if (!w || !h) return;
    ctx.clearRect(0, 0, w, h);
    if (scene === 'clear' && isDay) {
      const g = ctx.createRadialGradient(w*0.82, h*0.18, 10, w*0.82, h*0.18, 180);
      g.addColorStop(0, 'rgba(255,210,120,0.85)');
      g.addColorStop(1, 'rgba(255,210,120,0)');
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(w*0.82, h*0.18, 180, 0, Math.PI*2); ctx.fill();
      ctx.fillStyle = '#ffedc2'; ctx.beginPath(); ctx.arc(w*0.82, h*0.18, 44, 0, Math.PI*2); ctx.fill();
    }
    if (scene === 'clear' && !isDay) {
      const my = h*0.2;
      ctx.fillStyle = '#eef3ff';
      ctx.beginPath(); ctx.arc(w*0.83, my, 30, 0, Math.PI*2); ctx.fill();
      ctx.save(); ctx.globalCompositeOperation = 'destination-out';
      ctx.beginPath(); ctx.arc(w*0.83-12, my-8, 26, 0, Math.PI*2); ctx.fill();
      ctx.restore();
      particles.forEach((p) => {
        p.tw += 0.03;
        ctx.globalAlpha = 0.5 + Math.sin(p.tw)*0.5;
        ctx.fillStyle = '#fff';
        ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, Math.PI*2); ctx.fill();
      });
      ctx.globalAlpha = 1;
    }
    if (scene === 'cloudy' || scene === 'fog') {
      particles.forEach((p) => { p.x += p.spd; if (p.x-80>w) p.x=-80; drawCloud(p); });
      if (scene === 'fog') { ctx.fillStyle = 'rgba(255,255,255,0.1)'; ctx.fillRect(0, h*0.5, w, h*0.5); }
    }
    if (scene === 'rain' || scene === 'storm') {
      ctx.strokeStyle = 'rgba(140,180,255,0.5)';
      ctx.lineWidth = 1.4;
      particles.forEach((p) => {
        ctx.globalAlpha = p.op;
        ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(p.x-3, p.y+p.len); ctx.stroke();
        p.y += p.spd*3; p.x -= 0.6;
        if (p.y > h) { p.y = -10; p.x = Math.random()*w; }
      });
      ctx.globalAlpha = 1;
      if (scene === 'storm' && t - lastLightning > (2200 + Math.random()*3000)) {
        lastLightning = t;
        ctx.fillStyle = 'rgba(255,255,255,0.5)';
        ctx.fillRect(0, 0, w, h);
      }
    }
    if (scene === 'snow') {
      particles.forEach((p) => {
        ctx.globalAlpha = p.op; ctx.fillStyle = '#fff';
        ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, Math.PI*2); ctx.fill();
        p.y += p.spd; p.x += p.drift*0.5;
        if (p.y > h) { p.y = -5; p.x = Math.random()*w; }
      });
      ctx.globalAlpha = 1;
    }
  }

  function loop(t) {
    rafId = null;
    if (!shouldAnimate()) return;
    drawFrame(t);
    rafId = requestAnimationFrame(loop);
  }

  return { init, setScene };
})();

/* ---------------------------------------------------------------------- */
/* Charts — Chart.js wrappers (in-place updates, no destroy/recreate)     */
/* ---------------------------------------------------------------------- */
const Charts = (() => {
  const instances = {};
  function theme() {
    const s = getComputedStyle(document.body);
    return {
      text: s.getPropertyValue('--text-secondary').trim() || '#56657f',
      grid: 'rgba(120,150,200,0.14)',
      accent: s.getPropertyValue('--accent').trim() || '#3b7cf0',
    };
  }

  function upsert(key, canvasId, config) {
    if (instances[key]) {
      instances[key].data = config.data;
      instances[key].options = config.options;
      instances[key].update('none');
    } else {
      instances[key] = new Chart(document.getElementById(canvasId), config);
    }
  }

  function renderAll(weather, aqi, unit) {
    if (typeof Chart === 'undefined') return;
    const h = weather.hourly;
    const nowIso = Utils.localIsoHour(weather.timezone);
    let startIdx = h.time.findIndex((t) => t.slice(0, 13) >= nowIso);
    if (startIdx < 0) startIdx = 0;
    const idxs48 = Array.from({ length: 48 }, (_, i) => startIdx + i).filter((i) => i < h.time.length);
    const idxs24 = idxs48.slice(0, 24);
    const th = theme();
    Chart.defaults.color = th.text;
    Chart.defaults.font.family = "'Inter',sans-serif";
    const windLabel = unit === 'imperial' ? 'mph' : 'km/h';

    const labels48 = idxs48.map((i) => Utils.fmtIsoHour(h.time[i]));

    upsert('temp', 'tempChart', {
      type: 'line',
      data: { labels: labels48, datasets: [
        { label: 'Temp', data: idxs48.map((i) => unit==='imperial'?Utils.cToF(h.temperature_2m[i]):h.temperature_2m[i]), borderColor: th.accent, backgroundColor: th.accent+'2a', fill: true, tension: 0.4, pointRadius: 0, borderWidth: 2.4 },
        { label: 'Feels like', data: idxs48.map((i) => unit==='imperial'?Utils.cToF(h.apparent_temperature[i]):h.apparent_temperature[i]), borderColor: '#ff5d7a', borderDash: [5,4], tension: 0.4, pointRadius: 0, borderWidth: 1.6 },
      ]},
      options: { responsive: true, maintainAspectRatio: false, interaction: { mode: 'index', intersect: false },
        plugins: { legend: { labels: { boxWidth: 10, font: { size: 10 }, color: th.text } } },
        scales: { x: { grid: { display: false }, ticks: { maxTicksLimit: 8, color: th.text } }, y: { grid: { color: th.grid }, ticks: { color: th.text } } } }
    });

    upsert('precip', 'precipChart', {
      type: 'bar',
      data: { labels: labels48, datasets: [{ label: 'Precip %', data: idxs48.map((i) => h.precipitation_probability[i]), backgroundColor: th.accent+'aa', borderRadius: 5 }] },
      options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { display: false } },
        scales: { x: { grid: { display: false }, ticks: { maxTicksLimit: 8, color: th.text } }, y: { grid: { color: th.grid }, suggestedMax: 100, ticks: { color: th.text } } } }
    });

    const labels24 = idxs24.map((i) => Utils.fmtIsoHour(h.time[i]));
    upsert('wind', 'windChart', {
      type: 'line',
      data: { labels: labels24, datasets: [{ label: `Wind (${windLabel})`, data: idxs24.map((i) => unit==='imperial'?Utils.kmhToMph(h.wind_speed_10m[i]):h.wind_speed_10m[i]), borderColor: '#33c08a', backgroundColor: '#33c08a2a', fill: true, tension: 0.35, pointRadius: 0, borderWidth: 2.2 }] },
      options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { display: false } },
        scales: { x: { grid: { display: false }, ticks: { maxTicksLimit: 8, color: th.text } }, y: { grid: { color: th.grid }, ticks: { color: th.text } } } }
    });

    if (aqi && aqi.hourly) {
      const ah = aqi.hourly;
      let aStart = ah.time.findIndex((t) => t.slice(0, 13) >= nowIso);
      if (aStart < 0) aStart = 0;
      const aIdx = Array.from({ length: 24 }, (_, i) => aStart + i).filter((i) => i < ah.time.length);
      upsert('aqi', 'aqiChart', {
        type: 'line',
        data: { labels: aIdx.map((i) => Utils.fmtIsoHour(ah.time[i])), datasets: [{ label: 'US AQI', data: aIdx.map((i) => ah.us_aqi[i]), borderColor: '#ffb454', backgroundColor: '#ffb4542a', fill: true, tension: 0.35, pointRadius: 0, borderWidth: 2.2 }] },
        options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { display: false } },
          scales: { x: { grid: { display: false }, ticks: { maxTicksLimit: 8, color: th.text } }, y: { grid: { color: th.grid }, ticks: { color: th.text } } } }
      });
    }
  }

  return { renderAll };
})();

/* ---------------------------------------------------------------------- */
/* Radar — Leaflet + RainViewer live precipitation radar                  */
/* ---------------------------------------------------------------------- */
const Radar = (() => {
  let map = null, marker = null, radarLayer = null;

  async function update(place) {
    const meta = document.getElementById('radarMeta');
    if (typeof L === 'undefined') {
      if (meta) meta.textContent = 'Radar map unavailable offline.';
      return;
    }
    if (!map) {
      map = L.map('radarMap', { zoomControl: true, scrollWheelZoom: false }).setView([place.lat, place.lon], 7);
      L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
        maxZoom: 18,
        attribution: '&copy; OpenStreetMap',
      }).addTo(map);
      marker = L.circleMarker([place.lat, place.lon], {
        radius: 7, color: '#ffffff', weight: 2, fillColor: '#3b7cf0', fillOpacity: 1,
      }).addTo(map);
    } else {
      map.setView([place.lat, place.lon], 7);
      marker.setLatLng([place.lat, place.lon]);
    }

    try {
      const res = await fetch('https://api.rainviewer.com/public/weather-maps.json');
      const data = await res.json();
      const past = data?.radar?.past || [];
      const latest = past[past.length - 1];
      if (latest) {
        if (radarLayer) map.removeLayer(radarLayer);
        radarLayer = L.tileLayer(`${data.host}${latest.path}/256/{z}/{x}/{y}/2/1_1.png`, {
          opacity: 0.62,
          attribution: 'Radar &copy; RainViewer',
        }).addTo(map);
        const ts = new Date(latest.time * 1000).toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' });
        if (meta) meta.innerHTML = `<span>Live precipitation radar · Updated ${ts}</span><span>${place.lat.toFixed(2)}°, ${place.lon.toFixed(2)}°</span>`;
      }
    } catch (e) {
      if (meta) meta.textContent = 'Precipitation radar overlay unavailable offline.';
    }
  }

  return { update };
})();

/* ---------------------------------------------------------------------- */
/* UI — DOM rendering                                                      */
/* ---------------------------------------------------------------------- */
const UI = (() => {
  const { $, $all, animateNumber, degToCompass, escapeHtml, fmtIsoTime, fmtIsoHour, parseIsoDate, localIsoHour } = Utils;

  function fmtTemp(c, unit) {
    if (c === null || c === undefined || isNaN(c)) return '--';
    return Math.round(unit === 'imperial' ? Utils.cToF(c) : c);
  }
  function fmtWind(kmh, unit) {
    const v = unit === 'imperial' ? Utils.kmhToMph(kmh) : kmh;
    return Math.round(v) + (unit === 'imperial' ? ' mph' : ' km/h');
  }
  function fmtPrecip(mm, unit) {
    if (unit === 'imperial') return `${Utils.mmToIn(mm).toFixed(2)} in`;
    return `${(mm ?? 0).toFixed(1)} mm`;
  }

  function applyMood(code, isDay) {
    const cat = WCode.get(code).cat;
    const moodMap = { clear: isDay ? 'wx-clear-day' : 'wx-clear-night', cloudy: isDay ? 'wx-cloudy-day' : 'wx-cloudy-night', fog: 'wx-fog', rain: 'wx-rain', storm: 'wx-storm', snow: 'wx-snow' };
    const cls = moodMap[cat] || 'wx-clear-day';
    document.body.classList.remove(...Array.from(document.body.classList).filter((c) => c.startsWith('wx-')));
    document.body.classList.add(cls);
    Sky.setScene(cat, isDay);
  }

  function renderHero(place, weather, unit, isCached) {
    $('#heroSkeleton').style.display = 'none';
    $('#heroContent').style.display = 'block';
    const cur = weather.current;
    const w = WCode.get(cur.weather_code);

    $('#cityName').textContent = `${place.name}${place.country ? ', ' + place.country : ''}`;
    const now = new Date();
    $('#localTime').textContent = now.toLocaleString('en-US', { weekday: 'short', hour: '2-digit', minute: '2-digit', timeZone: weather.timezone });
    $('#coordText').textContent = `${place.lat.toFixed(2)}°, ${place.lon.toFixed(2)}°`;
    $('#cacheTag').style.display = isCached ? 'inline' : 'none';

    const tempEl = $('#tempNow');
    animateNumber(tempEl, fmtTemp(cur.temperature_2m, unit));
    $('#tempUnitLabel').textContent = unit === 'imperial' ? '°F' : '°C';
    $('#condText').textContent = `${w.icon} ${w.label}`;
    $('#feelsLike').textContent = fmtTemp(cur.apparent_temperature, unit);
    const today = weather.daily;
    $('#hiTemp').textContent = fmtTemp(today.temperature_2m_max[0], unit);
    $('#loTemp').textContent = fmtTemp(today.temperature_2m_min[0], unit);

    applyMood(cur.weather_code, cur.is_day === 1);

    const isFav = Store.isFavorite(place);
    $('#favStar').classList.toggle('is-fav', isFav);
  }

  function renderAlerts(weather, aqi, unit) {
    const host = $('#alertHost');
    host.innerHTML = '';
    const cur = weather.current;
    const h = weather.hourly;
    const alerts = [];
    if (h.precipitation_probability && h.precipitation_probability.slice(0, 6).some((p) => p >= 70)) alerts.push('Heavy rain likely in the next few hours — carry an umbrella.');
    if (cur.wind_gusts_10m >= 50) alerts.push(`Strong wind gusts up to ${fmtWind(cur.wind_gusts_10m, unit)} expected.`);
    if (WCode.get(cur.weather_code).cat === 'storm') alerts.push('Thunderstorm activity detected in current conditions.');
    const maxUv = weather.daily.uv_index_max[0] || 0;
    if (maxUv >= 8) alerts.push(`Extreme UV index (${maxUv.toFixed(0)}) today — limit midday sun exposure.`);
    if (aqi && aqi.current && aqi.current.us_aqi > 150) alerts.push(`Unhealthy air quality (AQI ${Math.round(aqi.current.us_aqi)}) — sensitive groups should stay indoors.`);
    if (WCode.get(cur.weather_code).cat === 'snow') alerts.push('Snowfall in progress — roads may be slippery.');

    alerts.slice(0, 2).forEach((msg) => {
      const div = document.createElement('div');
      div.className = 'alert-banner glass fade-in';
      div.innerHTML = `<span class="dot"></span><span>${escapeHtml(msg)}</span>`;
      host.appendChild(div);
    });
  }

  function renderStats(weather, aqi, unit) {
    const cur = weather.current;
    const daily = weather.daily;
    const srIso = daily.sunrise[0];
    const ssIso = daily.sunset[0];
    const aqiVal = aqi && aqi.current ? Math.round(aqi.current.us_aqi) : null;
    const aqiLabel = aqiVal == null ? '—' : aqiVal <= 50 ? 'Good' : aqiVal <= 100 ? 'Moderate' : aqiVal <= 150 ? 'Unhealthy (SG)' : aqiVal <= 200 ? 'Unhealthy' : 'Hazardous';

    let visVal = '--', visUnit = unit === 'imperial' ? 'mi' : 'km';
    if (cur.visibility != null) {
      const km = cur.visibility / 1000;
      visVal = (unit === 'imperial' ? Utils.kmToMi(km) : km).toFixed(1);
    }

    // Daylight duration & progress
    let daylightStr = '', daylightPct = 0;
    if (srIso && ssIso && srIso.includes('T') && ssIso.includes('T')) {
      const toMins = (iso) => { const [hh, mm] = iso.split('T')[1].split(':').map(Number); return hh * 60 + mm; };
      const srM = toMins(srIso), ssM = toMins(ssIso);
      const dur = Math.max(ssM - srM, 0);
      daylightStr = `${Math.floor(dur / 60)}h ${dur % 60}m daylight`;
      const nowParts = new Intl.DateTimeFormat('en-CA', { timeZone: weather.timezone || 'UTC', hour: '2-digit', minute: '2-digit', hour12: false }).formatToParts(new Date());
      const nowM = (parseInt(nowParts.find((p) => p.type === 'hour')?.value || '0', 10) % 24) * 60 + parseInt(nowParts.find((p) => p.type === 'minute')?.value || '0', 10);
      daylightPct = dur > 0 ? Math.max(0, Math.min(100, ((nowM - srM) / dur) * 100)) : 0;
    }

    const items = [
      { label: 'Humidity', icon: '💧', value: `${cur.relative_humidity_2m}%`, bar: cur.relative_humidity_2m },
      { label: 'Wind', icon: '🍃', value: fmtWind(cur.wind_speed_10m, unit), sub: `${degToCompass(cur.wind_direction_10m)} · gusts ${fmtWind(cur.wind_gusts_10m, unit)}` },
      { label: 'Pressure', icon: '⏲️', value: `${Math.round(cur.pressure_msl)}`, sub: 'hPa' },
      { label: 'Visibility', icon: '👁️', value: visVal, sub: visUnit },
      { label: 'UV Index', icon: '🔆', value: `${(daily.uv_index_max[0] ?? 0).toFixed(1)}`, bar: Math.min((daily.uv_index_max[0] || 0) / 11 * 100, 100) },
      { label: 'Air Quality', icon: '🏭', value: aqiVal != null ? aqiVal : '—', sub: aqiLabel, bar: aqiVal != null ? Math.min(aqiVal / 300 * 100, 100) : 0 },
      { label: 'Cloud cover', icon: '☁️', value: `${cur.cloud_cover}%`, bar: cur.cloud_cover },
      { label: 'Sunrise', icon: '🌅', value: fmtIsoTime(srIso), sub: daylightStr, bar: daylightPct },
      { label: 'Sunset', icon: '🌇', value: fmtIsoTime(ssIso) },
    ];
    $('#statGrid').innerHTML = items.map((it) => `
      <div class="stat-card glass glass-interactive">
        <div class="label">${it.icon} ${it.label}</div>
        <div class="value">${it.value}</div>
        ${it.sub ? `<div class="sub">${escapeHtml(it.sub)}</div>` : ''}
        ${it.bar !== undefined ? `<div class="stat-bar"><i style="width:${it.bar}%"></i></div>` : ''}
      </div>`).join('');

    // Pollutant breakdown strip
    const pStrip = $('#pollutantStrip');
    if (pStrip) {
      const ac = aqi && aqi.current ? aqi.current : null;
      if (ac) {
        const pills = [
          ['PM2.5', ac.pm2_5, 'µg/m³'],
          ['PM10', ac.pm10, 'µg/m³'],
          ['O₃', ac.ozone, 'µg/m³'],
          ['NO₂', ac.nitrogen_dioxide, 'µg/m³'],
          ['CO', ac.carbon_monoxide, 'µg/m³'],
        ].filter(([, v]) => v != null);
        pStrip.innerHTML = pills.map(([k, v, u]) => `<span class="pollutant-pill">${k} <b>${v.toFixed(1)}</b> ${u}</span>`).join('');
      } else {
        pStrip.innerHTML = `<span class="pollutant-pill">Pollutant breakdown unavailable</span>`;
      }
    }
  }

  function renderHourly(weather, unit) {
    const h = weather.hourly;
    const nowIso = localIsoHour(weather.timezone);
    let startIdx = h.time.findIndex((t) => t.slice(0, 13) >= nowIso);
    if (startIdx < 0) startIdx = 0;
    const slice = Array.from({ length: 48 }, (_, i) => startIdx + i).filter((i) => i < h.time.length);
    $('#hourlyScroll').innerHTML = slice.map((i) => {
      const isNow = i === startIdx;
      const label = isNow ? 'Now' : fmtIsoHour(h.time[i]);
      const w = WCode.get(h.weather_code[i]);
      return `<div class="hour-card glass${isNow ? ' now' : ''}">
        <div class="t">${label}</div>
        <div class="ic">${w.icon}</div>
        <div class="tm">${fmtTemp(h.temperature_2m[i], unit)}°</div>
        <div class="pp">${h.precipitation_probability[i] ?? 0}%</div>
      </div>`;
    }).join('');
  }

  function renderDaily(weather, unit, days) {
    const d = weather.daily;
    const n = Math.min(days, d.time.length);
    const gMin = Math.min(...d.temperature_2m_min.slice(0, n));
    const gMax = Math.max(...d.temperature_2m_max.slice(0, n));
    const range = gMax - gMin || 1;
    const chevSvg = `<svg class="chev" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><path d="M6 9l6 6 6-6"/></svg>`;

    $('#dailyList').innerHTML = Array.from({ length: n }, (_, i) => {
      const date = parseIsoDate(d.time[i]);
      const dname = i === 0 ? 'Today' : date.toLocaleDateString('en-US', { weekday: 'short', timeZone: 'UTC' });
      const dsub = date.toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
      const w = WCode.get(d.weather_code[i]);
      const lo = d.temperature_2m_min[i], hi = d.temperature_2m_max[i];
      const leftPct = ((lo - gMin) / range) * 100;
      const widthPct = ((hi - lo) / range) * 100;
      return `<div class="day-row" data-i="${i}" role="button" tabindex="0" aria-expanded="false">
          <div class="dname">${dname}<small>${dsub}</small></div>
          <div class="dicon">${w.icon} <span class="wlabel">${w.label}</span></div>
          <div class="dpop">💧 ${d.precipitation_probability_max[i] ?? 0}%</div>
          <div class="day-temps">
            <span class="lo">${fmtTemp(lo, unit)}°</span>
            <div class="day-temprange"><i style="left:${leftPct}%; width:${widthPct}%;"></i></div>
            <span class="hi">${fmtTemp(hi, unit)}°</span>
            ${chevSvg}
          </div>
        </div>
        <div class="day-detail">
          <div>UV Index<b>${(d.uv_index_max[i] ?? 0).toFixed(1)}</b></div>
          <div>Precipitation<b>${fmtPrecip(d.precipitation_sum[i] ?? 0, unit)}</b></div>
          <div>Max wind<b>${fmtWind(d.wind_speed_10m_max[i] ?? 0, unit)}</b></div>
          <div>Wind dir<b>${degToCompass(d.wind_direction_10m_dominant[i] ?? 0)}</b></div>
          <div>Sunrise<b>${fmtIsoTime(d.sunrise[i])}</b></div>
          <div>Sunset<b>${fmtIsoTime(d.sunset[i])}</b></div>
        </div>`;
    }).join('');

    $all('.day-row').forEach((row) => {
      const toggle = () => {
        const open = row.classList.toggle('open');
        row.setAttribute('aria-expanded', String(open));
      };
      row.addEventListener('click', toggle);
      row.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); toggle(); }
      });
    });
  }

  function renderInsights(place, weather, aqiData, yesterday, unit) {
    const cur = weather.current;
    const daily = weather.daily;
    const aqi = aqiData && aqiData.current ? aqiData.current.us_aqi : null;
    const uv = daily.uv_index_max[0] || 0;
    const cat = WCode.get(cur.weather_code).cat;
    const temp = cur.temperature_2m;
    const wind = cur.wind_speed_10m;
    const humidity = cur.relative_humidity_2m;
    const insights = [];

    let clothing;
    if (cat === 'snow') clothing = 'Bundle up: insulated coat, gloves, and waterproof boots — snow is falling.';
    else if (cat === 'rain' || cat === 'storm') clothing = 'Bring a waterproof jacket or umbrella; avoid open umbrellas if winds exceed 40 km/h.';
    else if (temp <= 5) clothing = 'Heavy coat, layers, and a hat — it is cold out there.';
    else if (temp <= 15) clothing = 'A warm jacket or sweater layer will keep you comfortable.';
    else if (temp <= 25) clothing = 'Light layers work well — comfortable conditions for most outfits.';
    else clothing = 'Light, breathable fabrics recommended — stay hydrated in the heat.';
    insights.push({ ic: '👕', title: 'What to wear', body: clothing });

    let activity;
    if (cat === 'storm') activity = 'Postpone outdoor plans — thunderstorm activity nearby is a safety risk.';
    else if (cat === 'rain') activity = 'Better for indoor activities today, or pack rain gear if heading out.';
    else if (uv >= 8) activity = 'Great for outdoor plans, but seek shade and wear sunscreen during midday UV peak.';
    else if (cat === 'clear' && temp >= 15 && temp <= 28) activity = 'Excellent conditions for hiking, cycling, or a day outdoors.';
    else if (cat === 'snow') activity = 'Good conditions for winter sports — dress warmly and watch for icy patches.';
    else activity = 'Decent conditions for most outdoor activities with light precautions.';
    insights.push({ ic: '🏃', title: 'Outdoor activities', body: activity });

    let health;
    if (aqi != null && aqi > 150) health = `Air quality is unhealthy (AQI ${Math.round(aqi)}) — limit prolonged outdoor exertion, especially for sensitive groups.`;
    else if (aqi != null && aqi > 100) health = `Moderate-to-unhealthy air (AQI ${Math.round(aqi)}) for sensitive groups — consider a mask if you have respiratory issues.`;
    else if (uv >= 8) health = `UV index is high (${uv.toFixed(1)}) — apply SPF 30+ sunscreen and limit midday sun exposure.`;
    else if (humidity >= 85 && temp >= 27) health = 'High heat and humidity — heat index may feel significantly higher; stay hydrated.';
    else health = 'No significant health advisories — conditions are within comfortable ranges.';
    insights.push({ ic: '❤️', title: 'Health advisory', body: health });

    let travel;
    if (cat === 'storm' || wind >= 50) travel = 'Travel disruptions possible — strong winds or storms may affect flights and road conditions.';
    else if (cat === 'snow') travel = 'Roads may be slippery; allow extra travel time and check conditions before driving.';
    else if (cat === 'fog') travel = 'Reduced visibility — drive carefully and allow extra following distance.';
    else travel = 'Conditions look favorable for travel with no major weather-related disruptions expected.';
    insights.push({ ic: '✈️', title: 'Travel suitability', body: travel });

    let garden;
    if (cat === 'rain') garden = 'Natural watering today — hold off on manual irrigation.';
    else if (temp <= 2) garden = 'Frost risk — cover sensitive plants overnight.';
    else if (humidity < 30 && temp > 28) garden = 'Hot and dry — water plants early morning or evening to reduce evaporation loss.';
    else garden = 'Favorable growing conditions — a good day for routine garden maintenance.';
    insights.push({ ic: '🌱', title: 'Garden & farming tip', body: garden });

    const summary = `Today's high of ${fmtTemp(daily.temperature_2m_max[0], unit)}°, low of ${fmtTemp(daily.temperature_2m_min[0], unit)}°, with ${daily.precipitation_probability_max[0] ?? 0}% chance of precipitation.`;
    insights.push({ ic: '📋', title: 'Weather summary', body: summary });

    if (yesterday) {
      const todayHigh = daily.temperature_2m_max[0];
      const yHigh = yesterday.temperature_2m_max[0];
      const diff = todayHigh - yHigh;
      const diffShown = unit === 'imperial' ? diff * 9 / 5 : diff;
      const dir = diff > 0.3 ? 'warmer' : diff < -0.3 ? 'cooler' : 'about the same as';
      insights.push({ ic: '📊', title: 'Historical comparison', body: `Today's high is running ${Math.abs(Math.round(diffShown))}° ${dir} compared to yesterday.` });
    }

    $('#insightGrid').innerHTML = insights.map((i) => `
      <div class="insight-card glass glass-interactive">
        <div class="insight-ic">${i.ic}</div>
        <div><h4>${i.title}</h4><p>${i.body}</p></div>
      </div>`).join('');
  }

  function renderChips(onSelect, unit) {
    const favs = Store.state.favorites, recents = Store.state.recents;
    $('#favChips').innerHTML = favs.length
      ? favs.map((f, i) => `<div class="chip glass glass-interactive" data-fav="${i}"><span>⭐ ${escapeHtml(f.name)}</span><span class="x" data-remove-fav="${i}">✕</span></div>`).join('')
      : `<div class="empty-note">No favorites yet. Tap the star on a location to save it.</div>`;
    $('#recentChips').innerHTML = recents.length
      ? recents.map((r, i) => `<div class="chip glass glass-interactive" data-recent="${i}">${CacheStore.has(r) ? '<span class="cache-dot" title="Available offline"></span>' : '🕘'} ${escapeHtml(r.name)}</div>`).join('')
      : `<div class="empty-note">Your recent searches will appear here.</div>`;

    $all('[data-fav]').forEach((el) => el.addEventListener('click', (e) => {
      if (e.target.dataset.removeFav !== undefined) return;
      onSelect(Store.state.favorites[el.dataset.fav]);
    }));
    $all('[data-remove-fav]').forEach((el) => el.addEventListener('click', (e) => {
      e.stopPropagation();
      Store.removeFavorite(parseInt(el.dataset.removeFav, 10));
      renderChips(onSelect, unit);
    }));
    $all('[data-recent]').forEach((el) => el.addEventListener('click', () => onSelect(Store.state.recents[el.dataset.recent])));

    renderFavCompare(favs, unit || Store.state.unit, onSelect);
  }

  function renderFavCompare(favs, unit, onSelect) {
    const host = $('#favCompare');
    if (!host) return;
    if (!favs || favs.length < 2) {
      host.style.display = 'none';
      host.innerHTML = '';
      return;
    }
    const cards = favs.map((f, i) => {
      const c = CacheStore.get(f);
      if (!c || !c.weather) {
        return `<div class="fav-compare-card" data-cmp="${i}">
          <div class="fc-name">${escapeHtml(f.name)}</div>
          <div class="fc-temp">--°</div>
          <div class="fc-meta">Tap to load</div>
        </div>`;
      }
      const cur = c.weather.current;
      const w = WCode.get(cur.weather_code);
      const aqiVal = c.aqi && c.aqi.current ? Math.round(c.aqi.current.us_aqi) : '—';
      return `<div class="fav-compare-card" data-cmp="${i}">
        <div class="fc-name">${escapeHtml(f.name)}</div>
        <div class="fc-temp">${w.icon} ${fmtTemp(cur.temperature_2m, unit)}°</div>
        <div class="fc-meta">${w.label} · AQI ${aqiVal}</div>
      </div>`;
    });
    host.innerHTML = cards.join('');
    host.style.display = 'grid';
    $all('[data-cmp]').forEach((el) => el.addEventListener('click', () => onSelect(favs[el.dataset.cmp])));
  }

  function renderBanner(type, html) {
    const host = $('#bannerHost');
    const existing = host.querySelector(`[data-banner="${type}"]`);
    if (existing) existing.remove();
    if (!html) return;
    const div = document.createElement('div');
    div.dataset.banner = type;
    div.innerHTML = html;
    host.appendChild(div.firstElementChild);
  }

  return { renderHero, renderAlerts, renderStats, renderHourly, renderDaily, renderInsights, renderChips, renderBanner, fmtTemp, fmtWind };
})();

/* ---------------------------------------------------------------------- */
/* App — orchestration                                                    */
/* ---------------------------------------------------------------------- */
const App = (() => {
  const { $, $all, toast } = Utils;
  const DEFAULT_PLACE = { name: 'Mumbai', region: 'Maharashtra', country: 'India', lat: 19.076, lon: 72.8777 };

  let current = { place: null, weather: null, aqi: null, yesterday: null, isCached: false, dailyDays: 7 };
  let deferredInstallPrompt = null;

  function syncUrl(place) {
    try {
      const url = new URL(window.location.href);
      url.searchParams.set('lat', place.lat.toFixed(4));
      url.searchParams.set('lon', place.lon.toFixed(4));
      url.searchParams.set('name', place.name);
      if (place.country) url.searchParams.set('country', place.country);
      else url.searchParams.delete('country');
      window.history.replaceState({}, '', url);
    } catch (e) { /* ignore in sandboxed iframes */ }
  }

  function placeFromUrl() {
    try {
      const sp = new URLSearchParams(window.location.search);
      const lat = parseFloat(sp.get('lat'));
      const lon = parseFloat(sp.get('lon'));
      const name = sp.get('name');
      if (!isNaN(lat) && !isNaN(lon) && name) {
        return { name, region: sp.get('region') || '', country: sp.get('country') || '', lat, lon };
      }
    } catch (e) { /* ignore */ }
    return null;
  }

  async function loadLocation(place) {
    $('#heroSkeleton').style.display = 'flex';
    $('#heroContent').style.display = 'none';
    let weather, aqi, isCached = false;

    try {
      [weather, aqi] = await Promise.all([Api.fetchWeather(place.lat, place.lon), Api.fetchAQI(place.lat, place.lon)]);
      CacheStore.set(place, weather, aqi);
    } catch (err) {
      const cached = CacheStore.get(place);
      if (cached) {
        weather = cached.weather; aqi = cached.aqi; isCached = true;
        toast(`You're offline — showing cached data from ${new Date(cached.ts).toLocaleTimeString('en-US',{hour:'2-digit',minute:'2-digit'})}`);
      } else {
        toast('Could not load weather data. Check your connection and try again.');
        $('#heroSkeleton').style.display = 'flex';
        return;
      }
    }

    current.place = place; current.weather = weather; current.aqi = aqi; current.isCached = isCached; current.yesterday = null;
    Store.addRecent(place);
    syncUrl(place);

    UI.renderHero(place, weather, Store.state.unit, isCached);
    UI.renderAlerts(weather, aqi, Store.state.unit);
    UI.renderStats(weather, aqi, Store.state.unit);
    UI.renderHourly(weather, Store.state.unit);
    UI.renderDaily(weather, Store.state.unit, current.dailyDays);
    Charts.renderAll(weather, aqi, Store.state.unit);
    UI.renderChips(loadLocation, Store.state.unit);
    Radar.update(place);

    if (!isCached) {
      current.yesterday = await Api.fetchYesterday(place.lat, place.lon, weather.timezone);
      UI.renderInsights(place, weather, aqi, current.yesterday, Store.state.unit);
    } else {
      UI.renderInsights(place, weather, aqi, null, Store.state.unit);
    }

    document.title = `${UI.fmtTemp(weather.current.temperature_2m, Store.state.unit)}° — ${place.name} | Isobar`;
  }

  function refreshDerivedViews() {
    if (!current.weather) return;
    UI.renderHero(current.place, current.weather, Store.state.unit, current.isCached);
    UI.renderAlerts(current.weather, current.aqi, Store.state.unit);
    UI.renderStats(current.weather, current.aqi, Store.state.unit);
    UI.renderHourly(current.weather, Store.state.unit);
    UI.renderDaily(current.weather, Store.state.unit, current.dailyDays);
    Charts.renderAll(current.weather, current.aqi, Store.state.unit);
    UI.renderChips(loadLocation, Store.state.unit);
    UI.renderInsights(current.place, current.weather, current.aqi, current.yesterday, Store.state.unit);
  }

  /* ---- search & autocomplete (with keyboard navigation) ---- */
  function setupSearch() {
    const input = $('#searchInput');
    const wrap = $('#searchWrap');
    const suggBox = $('#suggestions');
    let timer, activeIdx = -1, lastResults = [];

    function selectIndex(idx) {
      const res = lastResults[idx];
      if (!res) return;
      const place = { name: res.name, region: res.admin1 || '', country: res.country || '', lat: res.latitude, lon: res.longitude };
      suggBox.style.display = 'none'; input.value = ''; wrap.classList.remove('has-text');
      activeIdx = -1;
      loadLocation(place);
    }

    function highlightItem() {
      $all('.suggestion-item').forEach((el, i) => el.classList.toggle('active', i === activeIdx));
    }

    input.addEventListener('input', () => {
      wrap.classList.toggle('has-text', input.value.length > 0);
      clearTimeout(timer);
      const q = input.value.trim();
      if (q.length < 2) { suggBox.style.display = 'none'; lastResults = []; return; }
      timer = setTimeout(async () => {
        const results = await Api.geocodeSearch(q);
        lastResults = results;
        activeIdx = -1;
        if (!results.length) { suggBox.style.display = 'none'; return; }
        suggBox.innerHTML = results.map((r, i) => `
          <div class="suggestion-item" role="option" data-i="${i}">
            <div><div class="suggestion-name">${Utils.escapeHtml(r.name)}</div><div class="suggestion-region">${Utils.escapeHtml([r.admin1, r.country].filter(Boolean).join(', '))}</div></div>
            <span style="font-size:0.7rem; opacity:0.6;">select →</span>
          </div>`).join('');
        suggBox.style.display = 'block';
        $all('.suggestion-item').forEach((item) => item.addEventListener('click', () => selectIndex(parseInt(item.dataset.i, 10))));
      }, 300);
    });

    input.addEventListener('keydown', (e) => {
      if (suggBox.style.display === 'none' || !lastResults.length) return;
      if (e.key === 'ArrowDown') { e.preventDefault(); activeIdx = (activeIdx + 1) % lastResults.length; highlightItem(); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); activeIdx = (activeIdx - 1 + lastResults.length) % lastResults.length; highlightItem(); }
      else if (e.key === 'Enter' && activeIdx >= 0) { e.preventDefault(); selectIndex(activeIdx); }
      else if (e.key === 'Escape') { suggBox.style.display = 'none'; activeIdx = -1; }
    });

    document.addEventListener('keydown', (e) => {
      if (e.key === '/' && document.activeElement !== input && !/INPUT|TEXTAREA/.test(document.activeElement?.tagName)) {
        e.preventDefault();
        input.focus();
      }
    });

    $('#searchClear').addEventListener('click', () => { input.value = ''; wrap.classList.remove('has-text'); suggBox.style.display = 'none'; input.focus(); });
    document.addEventListener('click', (e) => { if (!e.target.closest('.search-wrap')) suggBox.style.display = 'none'; });
  }

  /* ---- geolocation ---- */
  function useGeolocation() {
    if (!navigator.geolocation) { toast('Geolocation not supported.'); return; }
    toast('Locating you…');
    navigator.geolocation.getCurrentPosition(async (pos) => {
      const { latitude, longitude } = pos.coords;
      const rg = await Api.reverseGeocode(latitude, longitude);
      loadLocation({ name: rg.name, region: rg.region, country: rg.country, lat: latitude, lon: longitude });
    }, () => { toast('Location access denied. Showing default city.'); loadLocation(DEFAULT_PLACE); });
  }

  /* ---- unit / theme toggles ---- */
  function setupToggles() {
    const unitToggle = $('#unitToggle');
    unitToggle.addEventListener('click', (e) => {
      const btn = e.target.closest('button'); if (!btn) return;
      Store.state.unit = btn.dataset.unit;
      $all('#unitToggle button').forEach((b) => b.classList.toggle('active', b === btn));
      unitToggle.classList.toggle('imperial', btn.dataset.unit === 'imperial');
      Store.persist();
      refreshDerivedViews();
    });

    function applyTheme() {
      document.body.classList.toggle('theme-light', Store.state.theme === 'light');
      document.body.classList.toggle('theme-dark', Store.state.theme === 'dark');
    }
    $('#themeBtn').addEventListener('click', () => {
      Store.state.theme = Store.state.theme === 'dark' ? 'light' : 'dark';
      applyTheme(); Store.persist();
      if (current.weather) Charts.renderAll(current.weather, current.aqi, Store.state.unit);
    });
    applyTheme();
  }

  /* ---- daily tabs ---- */
  function setupTabs() {
    $all('.tab-btn').forEach((btn) => btn.addEventListener('click', () => {
      $all('.tab-btn').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      current.dailyDays = parseInt(btn.dataset.days);
      if (current.weather) UI.renderDaily(current.weather, Store.state.unit, current.dailyDays);
    }));
  }

  /* ---- toolbar ---- */
  function setupToolbar() {
    $('#refreshBtn').addEventListener('click', () => { if (current.place) loadLocation(current.place); });
    $('#reportBtn').addEventListener('click', () => { toast('Opening print dialog — choose "Save as PDF"'); setTimeout(() => window.print(), 350); });
    $('#shareBtn').addEventListener('click', async () => {
      if (!current.place) return;
      const url = window.location.href;
      if (navigator.share) {
        try { await navigator.share({ title: `${current.place.name} Weather — Isobar`, url }); return; } catch (e) { /* cancelled */ }
      }
      try { await navigator.clipboard.writeText(url); toast('Location link copied to clipboard'); }
      catch (e) { toast('Copy the URL from your address bar to share'); }
    });
    $('#geoBtn').addEventListener('click', useGeolocation);
    $('#favStar').addEventListener('click', () => {
      const isFav = Store.toggleFavorite(current.place);
      $('#favStar').classList.toggle('is-fav', isFav);
      UI.renderChips(loadLocation, Store.state.unit);
      toast(isFav ? 'Added to favorites' : 'Removed from favorites');
    });
  }

  /* ---- offline / online detection ---- */
  function setupConnectivity() {
    function update() {
      if (!navigator.onLine) {
        UI.renderBanner('offline', `<div class="banner banner-offline glass"><span class="dot"></span><span>You're offline. Showing the most recent cached data for saved and recently viewed locations.</span></div>`);
      } else {
        UI.renderBanner('offline', null);
      }
    }
    window.addEventListener('online', () => { update(); toast('Back online'); });
    window.addEventListener('offline', update);
    update();
  }

  /* ---- PWA install prompt ---- */
  function setupInstall() {
    const btn = $('#installBtn');
    window.addEventListener('beforeinstallprompt', (e) => {
      e.preventDefault();
      deferredInstallPrompt = e;
      btn.style.display = 'inline-flex';
    });
    btn.addEventListener('click', async () => {
      if (!deferredInstallPrompt) return;
      deferredInstallPrompt.prompt();
      const choice = await deferredInstallPrompt.userChoice;
      if (choice.outcome === 'accepted') toast('Isobar installed');
      deferredInstallPrompt = null;
      btn.style.display = 'none';
    });
    window.addEventListener('appinstalled', () => { btn.style.display = 'none'; toast('Isobar installed'); });
  }

  /* ---- service worker registration ---- */
  function setupServiceWorker() {
    if (!('serviceWorker' in navigator)) return;
    if (location.protocol !== 'http:' && location.protocol !== 'https:') return; // SW requires http(s), not file://
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('sw.js').catch(() => { /* registration may be blocked in sandboxed previews */ });
    });
  }

  function init() {
    Sky.init();
    setupSearch();
    setupToggles();
    setupTabs();
    setupToolbar();
    setupConnectivity();
    setupInstall();
    setupServiceWorker();
    $all('#unitToggle button').forEach((b) => b.classList.toggle('active', b.dataset.unit === Store.state.unit));
    $('#unitToggle').classList.toggle('imperial', Store.state.unit === 'imperial');
    UI.renderChips(loadLocation, Store.state.unit);

    const urlPlace = placeFromUrl();
    if (urlPlace) {
      loadLocation(urlPlace);
    } else if (navigator.geolocation) {
      navigator.geolocation.getCurrentPosition(async (pos) => {
        const { latitude, longitude } = pos.coords;
        const rg = await Api.reverseGeocode(latitude, longitude);
        loadLocation({ name: rg.name, region: rg.region, country: rg.country, lat: latitude, lon: longitude });
      }, () => loadLocation(DEFAULT_PLACE), { timeout: 6000 });
    } else {
      loadLocation(DEFAULT_PLACE);
    }
  }

  return { init };
})();

document.addEventListener('DOMContentLoaded', App.init);
