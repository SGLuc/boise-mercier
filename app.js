'use strict';
const $ = id => document.getElementById(id);
// Présent seulement dans l'app iPhone : le GPS et l'alerte y continuent écran verrouillé.
const native = window.webkit?.messageHandlers?.native;
const call = (cmd, data = {}) => native.postMessage({ cmd, ...data }).catch(() => null);
const uid = () => crypto.randomUUID?.() || Date.now().toString(36) + Math.random().toString(36).slice(2);

/* ---------- Stockage local (IndexedDB) ---------- */
const dbReady = new Promise((ok, no) => {
  const r = indexedDB.open('boise-mercier', 1);
  r.onupgradeneeded = () => {
    for (const s of ['trails', 'notes']) r.result.createObjectStore(s, { keyPath: 'id' });
    for (const s of ['lots', 'kv']) r.result.createObjectStore(s);
  };
  r.onsuccess = () => ok(r.result);
  r.onerror = () => no(r.error);
});
async function db(store, mode, fn) {
  const d = await dbReady;
  return new Promise((ok, no) => {
    const t = d.transaction(store, mode), q = fn(t.objectStore(store));
    t.oncomplete = () => ok(q.result);
    t.onerror = t.onabort = () => no(t.error);
  });
}
const get = (s, k) => db(s, 'readonly', o => o.get(k));
const all = s => db(s, 'readonly', o => o.getAll());
const put = (s, v, k) => db(s, 'readwrite', o => k === undefined ? o.put(v) : o.put(v, k));
const del = (s, k) => db(s, 'readwrite', o => o.delete(k));
const saveFail = () => say('Enregistrement impossible sur ce téléphone. Vérifie l’espace libre.', 0);

/* ---------- Messages et feuilles ---------- */
let msgTimer;
function say(text, ms = 5000) {
  clearTimeout(msgTimer);
  $('msg').textContent = text; $('msg').hidden = !text;
  if (text && ms) msgTimer = setTimeout(() => { $('msg').hidden = true; }, ms);
}
document.querySelectorAll('[data-close]').forEach(b => { b.onclick = () => b.closest('dialog').close(); });
document.querySelectorAll('dialog').forEach(d => d.addEventListener('click', e => { if (e.target === d) d.close(); }));
// Supprimer demande un deuxième appui.
function armDelete(btn, action) {
  btn.textContent = 'Supprimer';
  btn.onclick = () => {
    btn.textContent = 'Appuie encore pour supprimer';
    btn.onclick = action;
  };
}
const when = t => new Date(t).toLocaleString('fr-CA', { dateStyle: 'medium', timeStyle: 'short' });
const km = m => (m / 1000).toFixed(2).replace('.', ',') + ' km';
const spent = ms => {
  const m = Math.round(ms / 60000);
  return m < 1 ? 'moins d’une minute' : m < 60 ? m + ' min' : `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')}`;
};
const dur = ms => {
  const s = Math.max(0, Math.floor(ms / 1000)), h = Math.floor(s / 3600), p = n => String(n).padStart(2, '0');
  return (h ? h + ':' + p(Math.floor(s / 60) % 60) : Math.floor(s / 60)) + ':' + p(s % 60);
};

/* ---------- Carte ---------- */
let view = null;
try { view = JSON.parse(localStorage.getItem('view')); } catch { /* vue par défaut */ }
const map = L.map('map', {
  zoomControl: false, attributionControl: false, maxZoom: 21, zoomSnap: 0.25,
  rotate: true, bearing: 0, rotateControl: false, touchRotate: false, shiftKeyRotate: false
});
let HOME = null; // limites de mon boisé, lues dans le fichier importé
const VERTICAL = 81; // rotation qui met le boisé debout, la rue en bas
let vertical = localStorage.getItem('vertical') !== '0', homeShown = false;
// La vue la plus large montre l'ensemble de mes lots, 15 % plus grand, selon l'orientation de la carte.
function homeView() {
  const t = map.getBearing() * Math.PI / 180, c = Math.cos(t), s = Math.sin(t);
  const [[y0, x0], [y1, x1]] = HOME;
  const mine = myLayer.getLayers().flatMap(l => l.getLatLngs().flat(Infinity));
  const p = (mine.length ? mine : [[y0, x0], [y0, x1], [y1, x0], [y1, x1]]).map(q => map.project(q, 0)).map(q => [q.x * c - q.y * s, q.x * s + q.y * c]);
  const xs = p.map(q => q[0]), ys = p.map(q => q[1]), l = Math.min(...xs), r = Math.max(...xs), u = Math.min(...ys), d = Math.max(...ys);
  const x = (l + r) / 2, y = (u + d) / 2, size = map.getSize();
  return { zoom: Math.log2(Math.min(size.x / (r - l), size.y / (d - u)) / 1.15), center: map.unproject([x * c + y * s, y * c - x * s], 0) };
}
function limitZoom() { if (HOME) map.setMinZoom(homeView().zoom); }
function goHome() {
  if (!HOME) return;
  limitZoom();
  map.setView(homeView().center, map.getMinZoom(), { animate: false });
  homeShown = true;
}
function turn() {
  const b = HOME && vertical ? VERTICAL : 0;
  map.setBearing(b); limitZoom();
  $('northBtn').querySelector('svg').style.transform = `rotate(${b}deg)`;
  $('northBtn').setAttribute('aria-label', b ? 'Remettre le nord en haut' : 'Voir le boisé à la verticale');
}
map.on('resize', limitZoom);
map.on('dragstart zoomstart', () => { homeShown = false; });
map.setView(view?.c || [45.4, -73.7], view?.z || 10);
const tiles = (url, attribution, maxNativeZoom) => L.tileLayer(url, { attribution, maxNativeZoom, maxZoom: 21, crossOrigin: 'anonymous' });
const sat = tiles(native ? 'app://boise/tile/sat/{z}/{y}/{x}' : 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', 'Imagerie © Esri, Maxar, Earthstar Geographics', 18).addTo(map);
const plan = tiles(native ? 'app://boise/tile/plan/{z}/{x}/{y}' : 'https://tile.openstreetmap.org/{z}/{x}/{y}.png', '© OpenStreetMap', 19);
// Couches indépendantes : chaque groupe vide sert d'interrupteur dans le menu des couches.
const layerSwitch = { cadastre: L.layerGroup() };
for (const [k, g] of Object.entries(layerSwitch)) if (localStorage.getItem('couche-' + k) !== '0') g.addTo(map);
const isOn = k => map.hasLayer(layerSwitch[k]);
L.control.layers({ 'Satellite': sat, 'Carte': plan }, { 'Lignes de cadastre': layerSwitch.cadastre }, { position: 'topright' }).addTo(map);
L.control.scale({ imperial: false, position: 'topright' }).addTo(map);

/* ---------- Lots du cadastre ---------- */
const LOTS_URL = 'https://geo.environnement.gouv.qc.ca/donnees/rest/services/Reference/Cadastre_allege/MapServer/0/query';
const CZ = 16, LOT_MAX_AGE = 60 * 864e5;
map.createPane('lots', map.getPane('rotatePane')).style.zIndex = 350;
map.getPane('lots').style.pointerEvents = 'none';
const lotCanvas = L.canvas({ pane: 'lots', padding: 0.3 });
// Mes lots viennent d'un fichier importé et restent sur le téléphone, jamais dans le code.
let MERGED = {}; // nom du contour -> numéros des lots réunis
let SHAPES = {}; // lots affichés en partie seulement : tracé fourni par le fichier
let MY_LOTS = new Set(), ACCESS = new Set(); // boisé, et lots voisins où se trouvent les entrées
const myLayer = L.layerGroup().addTo(map);
const lots = new Map(), cells = new Map();

const lng = (x, z) => x / 2 ** z * 360 - 180;
const lat = (y, z) => Math.atan(Math.sinh(Math.PI * (1 - 2 * y / 2 ** z))) * 180 / Math.PI;
const cellOf = p => {
  const n = 2 ** CZ, r = p.lat * Math.PI / 180;
  return [Math.floor((p.lng + 180) / 360 * n), Math.floor((1 - Math.asinh(Math.tan(r)) / Math.PI) / 2 * n)];
};
async function fetchCell(x, y) {
  const out = [];
  for (let offset = 0; ;) {
    const q = new URLSearchParams({
      where: '1=1', geometry: [lng(x, CZ), lat(y + 1, CZ), lng(x + 1, CZ), lat(y, CZ)].join(), geometryType: 'esriGeometryEnvelope',
      inSR: 4326, outSR: 4326, spatialRel: 'esriSpatialRelIntersects', outFields: 'OBJECTID,NO_LOT', geometryPrecision: 6,
      orderByFields: 'OBJECTID', resultOffset: offset, f: 'geojson'
    });
    const r = await fetch(LOTS_URL + '?' + q, { signal: AbortSignal.timeout(25000), credentials: 'omit' });
    const j = await r.json();
    if (!r.ok || !Array.isArray(j.features)) throw new Error('cadastre');
    out.push(...j.features);
    if (!(j.exceededTransferLimit || j.properties?.exceededTransferLimit) || !j.features.length) return out;
    offset += j.features.length;
  }
}
function addLots(features) {
  for (const f of features) {
    const id = f.properties.NO_LOT;
    if (!f.geometry || lots.has(id) || !(MY_LOTS.has(id) || ACCESS.has(id))) continue; // seulement mes lots
    const polys = f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates;
    const access = ACCESS.has(id);
    const layer = L.polygon(polys.map(p => p.map(r => r.map(c => [c[1], c[0]]))), {
      renderer: lotCanvas, pane: 'lots', interactive: false, color: access ? '#5cc8ff' : '#4dff9a', weight: access ? 3 : 4, opacity: .95, fill: true, fillOpacity: .13
    });
    lots.set(id, { id, polys, layer, bounds: layer.getBounds() });
    myLayer.addLayer(layer);
  }
}
async function loadCell(x, y) {
  const k = x + '/' + y;
  if (cells.has(k)) return;
  cells.set(k, 'loading');
  const saved = await get('lots', k).catch(() => null);
  if (saved) addLots(saved.f);
  if (!saved || Date.now() - saved.t > LOT_MAX_AGE) {
    try {
      const f = await fetchCell(x, y);
      addLots(f);
      put('lots', { t: Date.now(), f }, k).catch(() => {});
    } catch {
      if (!saved) { cells.delete(k); say('Lignes de lots non disponibles ici pour le moment.'); return; }
    }
  }
  cells.set(k, 'ok');
}
function refreshLots() {
  isOn('cadastre') ? myLayer.addTo(map) : myLayer.remove();
}
// Mes lots sont chargés d'avance, pour marcher sans réseau.
async function preloadHome() {
  if (!HOME) return;
  const [x0, y0] = cellOf({ lat: HOME[1][0], lng: HOME[0][1] }), [x1, y1] = cellOf({ lat: HOME[0][0], lng: HOME[1][1] });
  for (let x = x0 - 1; x <= x1 + 1; x++) await Promise.all(Array.from({ length: y1 - y0 + 3 }, (_, i) => loadCell(x, y0 - 1 + i)));
  homeShown ? goHome() : limitZoom();
  sendZones();
}
function useMyLots(m) {
  MY_LOTS = new Set(m.ids); ACCESS = new Set(m.access || []); SHAPES = m.shapes || {}; MERGED = m.merged || {}; HOME = m.bounds;
  myLayer.clearLayers();
  lots.clear(); cells.clear();
  addLots(Object.entries(SHAPES).map(([id, coordinates]) => ({ properties: { NO_LOT: id }, geometry: { type: 'MultiPolygon', coordinates } })));
  turn();
}
function ringArea(r) { // m², signé
  const k = Math.PI / 180 * 6371008.8, c = Math.cos(r[0][1] * Math.PI / 180);
  let a = 0;
  for (let i = 0; i < r.length - 1; i++) {
    const x1 = (r[i][0] - r[0][0]) * k * c, y1 = (r[i][1] - r[0][1]) * k, x2 = (r[i + 1][0] - r[0][0]) * k * c, y2 = (r[i + 1][1] - r[0][1]) * k;
    a += x1 * y2 - x2 * y1;
  }
  return a / 2;
}
const lotArea = l => l.polys.reduce((s, p) => s + p.reduce((t, r, i) => t + (i ? -1 : 1) * Math.abs(ringArea(r)), 0), 0);
const inRing = (p, r) => {
  let c = false;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++)
    if ((r[i][1] > p.lat) !== (r[j][1] > p.lat) && p.lng < (r[j][0] - r[i][0]) * (p.lat - r[i][1]) / (r[j][1] - r[i][1]) + r[i][0]) c = !c;
  return c;
};
const inLot = (p, l) => l.bounds.contains(p) && l.polys.some(q => inRing(p, q[0]) && !q.slice(1).some(h => inRing(p, h)));
const lotAt = p => [...lots.values()].filter(l => inLot(p, l)).sort((a, b) => lotArea(a) - lotArea(b))[0];
function paintLotsBtn() { $('lotsBtn').classList.toggle('on', isOn('cadastre')); $('lotsBtn').setAttribute('aria-pressed', isOn('cadastre')); }
$('lotsBtn').onclick = () => {
  isOn('cadastre') ? layerSwitch.cadastre.remove() : layerSwitch.cadastre.addTo(map);
  if (isOn('cadastre') && !HOME) say('Importe d’abord ton fichier de lots : bouton liste, puis Importer.', 8000);
};
map.on('overlayadd overlayremove', () => {
  for (const k in layerSwitch) localStorage.setItem('couche-' + k, isOn(k) ? '1' : '0');
  paintLotsBtn(); refreshLots();
});
map.on('moveend', () => {
  const c = map.getCenter();
  localStorage.setItem('view', JSON.stringify({ c: [c.lat, c.lng], z: map.getZoom() }));
  refreshLots();
});

/* ---------- Position GPS ---------- */
let pos = null, watch = null, follow = false, dot, halo;
function setFollow(v) { follow = v; $('locBtn').classList.toggle('on', v); $('locBtn').setAttribute('aria-pressed', v); }
function startGps() {
  if (native) return void call('gps');
  if (!navigator.geolocation) return say('Ce navigateur ne donne pas accès au GPS.', 0);
  if (watch !== null) navigator.geolocation.clearWatch(watch);
  watch = navigator.geolocation.watchPosition(onFix, e => {
    say(e.code === 1 ? 'Position refusée. Autorise la localisation pour cette app dans les réglages du téléphone.' : 'Signal GPS introuvable. Nouvel essai en cours.', e.code === 1 ? 0 : 5000);
    if (e.code === 1) { watch = null; setFollow(false); }
  }, { enableHighAccuracy: true, maximumAge: 1000, timeout: 20000 });
}
function onFix(g) {
  const first = !dot;
  pos = { lat: g.coords.latitude, lng: g.coords.longitude, acc: g.coords.accuracy, alt: g.coords.altitude, t: g.timestamp };
  if (first) {
    halo = L.circle(pos, { radius: pos.acc, weight: 1, color: '#1a73e8', fillOpacity: .12, interactive: false }).addTo(map);
    dot = L.circleMarker(pos, { radius: 8, color: '#fff', weight: 3, fillColor: '#1a73e8', fillOpacity: 1, interactive: false }).addTo(map);
  }
  halo.setLatLng(pos).setRadius(pos.acc); dot.setLatLng(pos).bringToFront();
  if (follow) map.setView(pos, first ? Math.max(map.getZoom(), 17) : map.getZoom());
  if (rec) { track(); checkExit(); }
}
// L'app iPhone livre ici chaque position, ou d'un coup toutes celles prises écran verrouillé.
window.nativeFixes = list => {
  list.forEach((f, i) => {
    const g = { coords: { latitude: f.lat, longitude: f.lng, accuracy: f.acc, altitude: f.alt }, timestamp: f.t };
    if (i === list.length - 1) return onFix(g);
    pos = { lat: f.lat, lng: f.lng, acc: f.acc, alt: f.alt, t: f.t };
    if (rec) { track(false); checkExit(); }
  });
  return list.length;
};
window.nativeGpsDenied = () => { setFollow(false); say('Position refusée. Autorise la localisation pour cette app dans les réglages du téléphone.', 0); };
$('locBtn').onclick = () => {
  setFollow(true);
  if (pos) map.setView(pos, Math.max(map.getZoom(), 17)); else say('Recherche de ta position…');
  startGps();
};
$('northBtn').onclick = () => {
  if (!HOME) return say('Importe d’abord ton fichier de lots : bouton liste, puis Importer.', 8000);
  vertical = !vertical; localStorage.setItem('vertical', vertical ? '1' : '0');
  const was = homeShown; turn(); if (was) goHome();
};
$('homeBtn').onclick = () => {
  if (!HOME) return say('Importe d’abord ton fichier de lots : bouton liste, puis Importer.', 8000);
  setFollow(false); goHome();
};
map.on('dragstart', () => setFollow(false));

/* ---------- Enregistrement d'une marche ---------- */
const MAX_ACC = 35, MIN_STEP = 4, GAP = 60000;
const trailStyle = { color: '#ff6a2b', weight: 5, opacity: .9 }, recStyle = { color: '#e0208a', weight: 6, opacity: .95 };
const pts = segs => segs.map(s => s.map(p => [p[0], p[1]]));
const length = segs => segs.reduce((d, s) => d + s.reduce((e, p, i) => i ? e + map.distance([p[0], p[1]], [s[i - 1][0], s[i - 1][1]]) : 0, 0), 0);
let pocket = false, rec = null, recLine, lastGood = 0, wake = null;

function track(save = true) {
  if (pos.t <= lastGood) return; // position déjà comptée
  if (pos.acc > MAX_ACC || pos.t < rec.start - 5000) return showStats();
  const p = [+pos.lat.toFixed(6), +pos.lng.toFixed(6), pos.t, pos.alt == null ? null : Math.round(pos.alt)];
  // Un long silence du GPS coupe la ligne au lieu d'inventer un tracé droit.
  if (!rec.segs.length || (lastGood && pos.t - lastGood > GAP)) rec.segs.push([]);
  lastGood = pos.t;
  const s = rec.segs.at(-1), q = s.at(-1);
  if (!q || map.distance([q[0], q[1]], p.slice(0, 2)) >= Math.max(MIN_STEP, pos.acc * .4)) {
    s.push(p);
    if (save) { recLine.setLatLngs(pts(rec.segs)); put('kv', rec, 'rec').catch(saveFail); }
  } else if (save && native) { recLine.setLatLngs(pts(rec.segs)); put('kv', rec, 'rec').catch(saveFail); }
  if (save) showStats();
}
function showStats() {
  if (!rec) return;
  const weak = !pos ? 'En attente du GPS' : pos.acc > MAX_ACC ? `Signal faible (±${Math.round(pos.acc)} m), tracé en attente` : `Précision ±${Math.round(pos.acc)} m`;
  const small = document.createElement('small'); small.textContent = weak;
  const cell = (value, name) => {
    const d = document.createElement('div'), b = document.createElement('b'), s = document.createElement('span');
    b.textContent = value; s.textContent = name; d.append(b, s); return d;
  };
  const nums = document.createElement('div'); nums.className = 'nums';
  nums.append(cell(km(length(rec.segs)), 'parcourus'), cell(dur(Date.now() - rec.start), 'de marche'));
  $('stats').replaceChildren(nums, small);
  if (pocket) $('pocketStats').textContent = `${km(length(rec.segs))} · ${dur(Date.now() - rec.start)}`;
}
setInterval(showStats, 1000);
async function keepAwake() {
  if (native || !rec || document.visibilityState !== 'visible' || (wake && !wake.released)) return;
  try { wake = await navigator.wakeLock.request('screen'); } catch { wake = null; }
}
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') { keepAwake(); if (rec) startGps(); } });
function beginRec(r) {
  rec = r; lastGood = r.segs.at(-1)?.at(-1)?.[2] || 0;
  recLine = L.polyline(pts(r.segs), { ...recStyle, interactive: false }).addTo(map);
  $('pocketBtn').hidden = !!native;
  $('recBtn').textContent = 'Terminer la marche'; $('recBtn').classList.add('live'); $('stats').hidden = false;
  setFollow(true); startGps(); keepAwake(); showStats();
  sendZones();
}
$('recBtn').onclick = async () => {
  resetExit();
  if (!rec) {
    if (native) await call('fresh');
    unlockAudio();
    const r = { id: uid(), start: Date.now(), segs: [] };
    beginRec(r);
    put('kv', r, 'rec').catch(saveFail);
    navigator.storage?.persist?.();
    return say(native ? 'Marche démarrée. Tu peux verrouiller l’écran et mettre le téléphone dans ta poche.' : 'Garde l’app ouverte et l’écran allumé pendant la marche.', 7000);
  }
  const r = rec, segs = r.segs.filter(s => s.length > 1);
  const t = { id: r.id, name: 'Marche du ' + when(r.start), start: r.start, end: Date.now(), segs };
  if (segs.length) { try { await put('trails', t); } catch { return saveFail(); } }
  if (native) call('stop');
  rec = null; recLine.remove(); wake?.release?.(); wake = null;
  $('pocketBtn').hidden = true;
  $('recBtn').textContent = 'Démarrer la marche'; $('recBtn').classList.remove('live'); $('stats').hidden = true;
  await del('kv', 'rec').catch(() => {});
  if (!segs.length) return say('Marche trop courte : aucun tracé enregistré.');
  addTrail(t); openTrail(t); backup();
};

/* ---------- Alerte de sortie des lots ---------- */
const EXIT_MIN = 10; // mètres hors des lots avant d'alerter, ou plus si le GPS est moins précis
let zone = localStorage.getItem('alerte') === 'vert' ? 'vert' : 'tout'; // vert seulement, ou vert et bleu
const zoneIds = () => zone === 'vert' ? [...MY_LOTS] : [...MY_LOTS, ...ACCESS];
// Donne à l'iPhone les contours à surveiller pendant la marche.
function sendZones() {
  if (!native || !rec) return;
  const ids = zoneIds(), ready = ids.length && ids.every(i => lots.has(i));
  call('start', { zones: ready ? ids.flatMap(i => lots.get(i).polys) : [], label: zone === 'vert' ? 'ton boisé' : 'tes lots' });
}
let lastBeep = 0;
let wasIn = false, isOut = false, outFixes = 0, audio = null;
function edgeDistance(p, ids) { // distance en mètres jusqu'au lot le plus proche
  const kx = Math.cos(p.lat * Math.PI / 180) * 111320, ky = 111195;
  let best = Infinity;
  for (const id of ids) for (const poly of lots.get(id).polys) for (const ring of poly)
    for (let i = 1; i < ring.length; i++) {
      const ax = (ring[i - 1][0] - p.lng) * kx, ay = (ring[i - 1][1] - p.lat) * ky, dx = (ring[i][0] - p.lng) * kx - ax, dy = (ring[i][1] - p.lat) * ky - ay;
      const t = Math.max(0, Math.min(1, -(ax * dx + ay * dy) / (dx * dx + dy * dy || 1)));
      best = Math.min(best, Math.hypot(ax + t * dx, ay + t * dy));
    }
  return best;
}
function unlockAudio() {
  try { audio ||= new (window.AudioContext || window.webkitAudioContext)(); audio.resume(); } catch { audio = null; }
}
document.addEventListener('click', () => { if (rec) unlockAudio(); }, true);
function beep() {
  if (!audio) return;
  // Demande à l'iPhone de jouer le son même en mode silencieux, quand il le permet.
  if (navigator.audioSession) {
    try { navigator.audioSession.type = 'playback'; setTimeout(() => { navigator.audioSession.type = 'auto'; }, 2500); } catch { /* non géré */ }
  }
  audio.resume();
  for (let i = 0; i < 3; i++) {
    const o = audio.createOscillator(), g = audio.createGain(), t = audio.currentTime + i * .35;
    o.frequency.value = 880; g.gain.setValueAtTime(.5, t); g.gain.exponentialRampToValueAtTime(.001, t + .28);
    o.connect(g).connect(audio.destination); o.start(t); o.stop(t + .3);
  }
}
function resetExit() { wasIn = isOut = false; outFixes = 0; $('exit').hidden = true; }
function checkExit() {
  const ids = zoneIds();
  // Sans tous les lots en mémoire, ou avec un GPS trop flou, l'alerte serait fausse.
  if (!ids.length || !ids.every(i => lots.has(i)) || pos.acc > MAX_ACC) return;
  if (ids.some(i => inLot(pos, lots.get(i)))) {
    if (isOut) say(zone === 'vert' ? 'De retour dans ton boisé.' : 'De retour dans tes lots.');
    wasIn = true; isOut = false; outFixes = 0; $('exit').hidden = true;
    return;
  }
  if (!wasIn) return;
  const d = edgeDistance(pos, ids);
  if (!isOut) {
    outFixes = d > Math.max(EXIT_MIN, pos.acc) ? outFixes + 1 : 0;
    if (outFixes < 2) return;
    isOut = true; lastBeep = Date.now(); if (!native) { beep(); navigator.vibrate?.([300, 150, 300]); }
  } else if (pocket && Date.now() - lastBeep > 20000) { lastBeep = Date.now(); beep(); } // rappel sonore dans la poche
  $('exit').textContent = `${zone === 'vert' ? 'Tu es sorti de ton boisé' : 'Tu es sorti de tes lots'}, à ${Math.round(d)} m de la limite`;
  $('exit').hidden = false;
}

for (const b of document.querySelectorAll('[name=zone]')) {
  b.checked = b.value === zone;
  b.onchange = () => { zone = b.value; localStorage.setItem('alerte', zone); resetExit(); if (rec && pos) checkExit(); sendZones(); };
}

/* ---------- Mode poche : écran noir, touches bloquées, GPS et bips actifs ---------- */
let holdTimer = null;
async function setPocket(on) {
  pocket = on; $('pocket').hidden = !on; $('map').style.visibility = on ? 'hidden' : '';
  if (!on) return;
  document.querySelectorAll('dialog[open]').forEach(d => d.close());
  unlockAudio(); showStats(); await keepAwake();
  $('pocketWarn').hidden = !!wake && !wake.released;
}
$('pocketBtn').onclick = () => setPocket(true);
const hold = $('pocketHold'), endHold = () => { clearTimeout(holdTimer); holdTimer = null; hold.classList.remove('on'); };
hold.addEventListener('pointerdown', e => {
  if (!e.isPrimary) return endHold();
  hold.classList.add('on'); clearTimeout(holdTimer);
  holdTimer = setTimeout(() => { endHold(); setPocket(false); }, 2000);
});
for (const t of ['pointerup', 'pointercancel', 'pointerleave']) hold.addEventListener(t, endHold);
hold.addEventListener('contextmenu', e => e.preventDefault());
$('pocket').addEventListener('touchmove', e => e.preventDefault(), { passive: false });
$('pocket').addEventListener('touchstart', e => { if (e.touches.length > 1) endHold(); e.preventDefault(); }, { passive: false });
let hiddenAt = 0;
document.addEventListener('visibilitychange', () => {
  if (!rec || native) return;
  if (document.visibilityState === 'hidden') { hiddenAt = Date.now(); return; }
  if (hiddenAt && Date.now() - hiddenAt > 15000) say(`Suivi interrompu pendant ${dur(Date.now() - hiddenAt)} : l’écran s’est éteint ou l’app était fermée.`, 0);
  hiddenAt = 0;
});

/* ---------- Sentiers ---------- */
const trails = new Map();
function addTrail(t) {
  trails.get(t.id)?.line.remove();
  const line = L.polyline(pts(t.segs), trailStyle).addTo(map);
  line.on('click', e => { L.DomEvent.stopPropagation(e); openTrail(t); });
  trails.set(t.id, { t, line });
}
function openTrail(t) {
  $('listDlg').close(); $('calDlg').close();
  $('trailName').value = t.name;
  $('trailInfo').textContent = `${km(length(t.segs))} · ${spent(t.end - t.start)} · ${when(t.start)}`;
  $('trailForm').onsubmit = async e => {
    e.preventDefault(); t.name = $('trailName').value.trim() || t.name;
    await put('trails', t).catch(saveFail); $('trailDlg').close(); backup();
  };
  $('trailGpx').onclick = () => {
    const x = s => s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
    const body = t.segs.map(s => '<trkseg>' + s.map(p => `<trkpt lat="${p[0]}" lon="${p[1]}">${p[3] == null ? '' : `<ele>${p[3]}</ele>`}<time>${new Date(p[2]).toISOString()}</time></trkpt>`).join('') + '</trkseg>').join('');
    share(`<?xml version="1.0" encoding="UTF-8"?>\n<gpx version="1.1" creator="Boise Mercier" xmlns="http://www.topografix.com/GPX/1/1"><trk><name>${x(t.name)}</name>${body}</trk></gpx>`, 'sentier.gpx', 'application/gpx+xml');
  };
  armDelete($('trailDel'), async () => {
    await del('trails', t.id); trails.get(t.id).line.remove(); trails.delete(t.id); $('trailDlg').close(); backup();
  });
  $('trailDlg').showModal();
}

/* ---------- Notes ---------- */
const BASE_TYPES = [['🚪', 'Entrée'], ['🚧', 'Voie obstruée'], ['🌳', 'Arbre tombé'], ['💧', 'Marécage'], ['🧹', 'Nettoyage à faire'], ['⚠️', 'Danger'], ['🦌', 'Faune'], ['📍', 'Point d’intérêt']];
let myTypes = [];
const notes = new Map();
let draft = null;
function addNote(n) {
  notes.get(n.id)?.mk.remove();
  const el = document.createElement('div'); el.textContent = n.icon;
  const mk = L.marker([n.lat, n.lng], { title: n.type, icon: L.divIcon({ className: 'pin' + (n.done ? ' done' : ''), html: el, iconSize: [38, 38] }) }).addTo(map);
  mk.on('click', () => openNote(n));
  notes.set(n.id, { n, mk });
}
function drawTypes() {
  $('types').replaceChildren(...[...BASE_TYPES, ...myTypes].map(([icon, name]) => {
    const b = document.createElement('button'), s = document.createElement('span');
    b.type = 'button'; s.textContent = icon; b.append(s, name);
    b.setAttribute('aria-pressed', draft.type === name);
    b.onclick = () => { draft.icon = icon; draft.type = name; drawTypes(); };
    return b;
  }), (() => {
    const b = document.createElement('button'), s = document.createElement('span');
    b.type = 'button'; s.textContent = '＋'; b.append(s, 'Autre type');
    b.onclick = () => { $('newType').hidden = false; $('ntName').focus(); };
    return b;
  })());
}
$('ntAdd').onclick = async () => {
  const name = $('ntName').value.trim(), icon = $('ntIcon').value.trim() || '📌';
  if (!name) return $('ntName').focus();
  if (![...BASE_TYPES, ...myTypes].some(t => t[1] === name)) { myTypes.push([icon, name]); await put('kv', myTypes, 'types').catch(saveFail); }
  draft.icon = icon; draft.type = name; $('ntName').value = ''; $('newType').hidden = true; drawTypes();
};
function openNote(n, where) {
  const old = notes.has(n.id);
  draft = { ...n }; $('listDlg').close(); $('calDlg').close(); hidePlace();
  $('noteTitle').textContent = old ? 'Note' : 'Nouvelle note';
  $('noteWhere').textContent = old ? when(n.t) : where;
  $('noteText').value = n.text; $('newType').hidden = true; $('noteMore').hidden = !old;
  $('noteDone').textContent = n.done ? 'Rouvrir' : 'Marquer comme réglé';
  $('noteDone').onclick = () => { draft.done = !draft.done; saveNote(); };
  armDelete($('noteDel'), async () => { await del('notes', n.id); notes.get(n.id).mk.remove(); notes.delete(n.id); $('noteDlg').close(); backup(); });
  drawTypes(); $('noteDlg').showModal();
}
async function saveNote() {
  draft.text = $('noteText').value.trim();
  try { await put('notes', draft); } catch { return saveFail(); }
  addNote(draft); $('noteDlg').close(); backup();
}
$('noteForm').onsubmit = e => { e.preventDefault(); saveNote(); };
const newNote = (p, where) => openNote({ id: uid(), lat: p.lat, lng: p.lng, t: Date.now(), icon: BASE_TYPES[1][0], type: BASE_TYPES[1][1], text: '', done: false }, where);
$('noteBtn').onclick = () => {
  if (pos && Date.now() - pos.t < 30000) newNote(pos, `À ta position (±${Math.round(pos.acc)} m)`);
  else newNote(map.getCenter(), 'Au centre de la carte, faute de position GPS récente');
};

/* ---------- Toucher la carte : numéro de lot ---------- */
let spot = null;
const lotName = id => MERGED[id] ? id : MY_LOTS.has(id) ? 'Mon lot ' + id : (SHAPES[id] ? 'Accès, partie du lot ' : 'Accès, lot ') + id;
function hidePlace() { $('place').hidden = true; spot?.remove(); spot = null; }
map.on('click', e => {
  hidePlace();
  const l = lotAt(e.latlng), a = l && lotArea(l);
  spot = L.circleMarker(e.latlng, { radius: 6, color: '#fff', weight: 2, fillColor: '#24583a', fillOpacity: 1, interactive: false }).addTo(map);
  const size = l && (a >= 10000 ? (a / 10000).toFixed(2).replace('.', ',') + ' ha' : Math.round(a) + ' m²');
  $('placeText').textContent = !l ? 'Point choisi' : `${lotName(l.id)} · environ ${size}` + (MERGED[l.id] ? ` · lots ${MERGED[l.id].join(' et ').replace(/(\d) (?=\d)/g, '$1\u00a0')}` : '');
  $('placeNote').onclick = () => newNote(e.latlng, l ? lotName(l.id) : 'Au point choisi');
  $('place').hidden = false;
});
$('placeClose').onclick = hidePlace;

/* ---------- Liste et copie de sécurité ---------- */
function item(icon, title, sub, onclick) {
  const b = document.createElement('button'), i = document.createElement('span'), d = document.createElement('span'), t = document.createElement('b'), s = document.createElement('small');
  i.className = 'ic'; i.textContent = icon; t.textContent = title; s.textContent = sub; d.append(t, s); b.append(i, d); b.onclick = onclick;
  return b;
}
const trailItem = ({ t, line }) => item('🥾', t.name, `${km(length(t.segs))} · ${spent(t.end - t.start)}`, () => { setFollow(false); map.fitBounds(line.getBounds(), { padding: [50, 90], maxZoom: 18 }); openTrail(t); });
const noteItem = ({ n }) => item(n.icon, n.type + (n.done ? ' (réglé)' : ''), n.text || when(n.t), () => { setFollow(false); map.setView([n.lat, n.lng], 18); openNote(n); });
const empty = text => Object.assign(document.createElement('p'), { textContent: text });
$('listBtn').onclick = () => {
  const ts = [...trails.values()].sort((a, b) => b.t.start - a.t.start), ns = [...notes.values()].sort((a, b) => a.n.done - b.n.done || b.n.t - a.n.t);
  $('trailList').replaceChildren(...ts.length ? ts.map(trailItem) : [empty('Aucun sentier. Appuie sur « Démarrer la marche » pour tracer le premier.')]);
  $('noteList').replaceChildren(...ns.length ? ns.map(noteItem) : [empty('Aucune note pour le moment.')]);
  $('listDlg').showModal();
};

/* ---------- Calendrier ---------- */
const dayKey = t => new Date(t).toLocaleDateString('fr-CA');
let month, day;
function drawCal() {
  const walks = Map.groupBy ? Map.groupBy([...trails.values()], x => dayKey(x.t.start)) : [...trails.values()].reduce((m, x) => { const k = dayKey(x.t.start); return m.set(k, [...m.get(k) || [], x]); }, new Map());
  const noted = new Set([...notes.values()].map(x => dayKey(x.n.t)));
  $('calMonth').textContent = month.toLocaleDateString('fr-CA', { month: 'long', year: 'numeric' });
  const y = month.getFullYear(), m = month.getMonth(), cells = [];
  for (const d of ['D', 'L', 'M', 'M', 'J', 'V', 'S']) cells.push(Object.assign(document.createElement('span'), { textContent: d }));
  for (let i = 0; i < month.getDay(); i++) cells.push(document.createElement('i'));
  for (let d = 1; d <= new Date(y, m + 1, 0).getDate(); d++) {
    const date = new Date(y, m, d), k = dayKey(date), b = document.createElement('button'), c = walks.get(k)?.length || 0;
    b.textContent = d; b.classList.toggle('walk', c > 0); b.classList.toggle('noted', noted.has(k)); b.classList.toggle('today', k === dayKey(Date.now()));
    b.setAttribute('aria-pressed', k === day);
    b.setAttribute('aria-label', date.toLocaleDateString('fr-CA', { dateStyle: 'long' }) + (c ? `, ${c} marche${c > 1 ? 's' : ''}` : '') + (noted.has(k) ? ', avec notes' : ''));
    b.onclick = () => { day = k; drawCal(); };
    cells.push(b);
  }
  $('calGrid').replaceChildren(...cells);
  const ts = (walks.get(day) || []).sort((a, b) => a.t.start - b.t.start), ns = [...notes.values()].filter(x => dayKey(x.n.t) === day);
  const [dy, dm, dd] = day.split('-').map(Number);
  $('calDay').textContent = new Date(dy, dm - 1, dd).toLocaleDateString('fr-CA', { weekday: 'long', day: 'numeric', month: 'long' })
    + (ts.length ? ` · ${km(ts.reduce((s, x) => s + length(x.t.segs), 0))} au total` : '');
  $('calItems').replaceChildren(...ts.map(trailItem), ...ns.map(noteItem));
  if (!ts.length && !ns.length) $('calItems').append(empty('Aucune marche ni note ce jour-là.'));
}
const moveMonth = n => { month = new Date(month.getFullYear(), month.getMonth() + n, 1); drawCal(); };
$('calPrev').onclick = () => moveMonth(-1);
$('calNext').onclick = () => moveMonth(1);
$('calBtn').onclick = () => { const d = new Date(); month = new Date(d.getFullYear(), d.getMonth(), 1); day = dayKey(d); drawCal(); $('calDlg').showModal(); };

/* ---------- Partage et copie ---------- */
async function share(text, name, type) {
  if (native) return void call('share', { text, name });
  const f = new File([text], name, { type });
  if (matchMedia('(pointer:coarse)').matches && navigator.canShare?.({ files: [f] })) {
    try { return await navigator.share({ files: [f] }); } catch (e) { if (e.name === 'AbortError') return; }
  }
  const a = document.createElement('a'); a.href = URL.createObjectURL(f); a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
}
const everything = () => JSON.stringify({ app: 'boise-mercier', v: 1, trails: [...trails.values()].map(x => x.t), notes: [...notes.values()].map(x => x.n), types: myTypes, myLots: HOME ? { ids: [...MY_LOTS], access: [...ACCESS], shapes: SHAPES, merged: MERGED, bounds: HOME } : undefined });
// Dans l'app iPhone, une copie est aussi gardée dans les fichiers de l'app à chaque changement.
function backup() { if (native) call('backup', { text: everything() }); }
$('bkOut').onclick = () => share(everything(), `boise-mercier-${new Date().toLocaleDateString('fr-CA')}.json`, 'application/json');
$('bkIn').onclick = () => $('bkFile').click();
$('bkFile').onchange = async e => {
  const file = e.target.files[0]; e.target.value = '';
  if (!file) return;
  $('listDlg').close();
  try {
    await restore(await file.text());
  } catch { say('Ce fichier n’est pas une copie valide de l’app.'); }
};
async function restore(text) {
    const j = JSON.parse(text);
    if (j.app !== 'boise-mercier') throw 0;
    for (const t of j.trails) { await put('trails', t); addTrail(t); }
    for (const n of j.notes) { await put('notes', n); addNote(n); }
    for (const t of j.types) if (!myTypes.some(m => m[1] === t[1])) myTypes.push(t);
    await put('kv', myTypes, 'types');
    if (j.myLots) { await put('kv', j.myLots, 'myLots'); useMyLots(j.myLots); setFollow(false); goHome(); refreshLots(); preloadHome(); }
    const n = ids => ids.reduce((s, i) => s + (MERGED[i]?.length || 1), 0);
    say(`Importé : ${j.trails.length} sentier(s), ${j.notes.length} note(s)${j.myLots ? `, ${n([...MY_LOTS])} lots du boisé, ${n([...ACCESS])} lots d’accès` : ''}.`);
    backup();
}

/* ---------- Démarrage ---------- */
(async () => {
  paintLotsBtn();
  try {
    const m = await get('kv', 'myLots');
    if (m) { useMyLots(m); if (!view) goHome(); }
    refreshLots();
    myTypes = await get('kv', 'types') || [];
    (await all('trails')).forEach(addTrail);
    (await all('notes')).forEach(addNote);
    const r = await get('kv', 'rec');
    if (native && !m && !trails.size && !notes.size) {
      const copy = await call('restore');
      if (copy) await restore(copy);
    }
    if (r && !rec) { beginRec(r); say('Ta marche en cours a été reprise.'); }
  } catch { saveFail(); }
  if (!rec) startGps();
  preloadHome();
  if (native) return void call('ready');
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
})();
