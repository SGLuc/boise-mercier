const SHELL='shell-v14', TILES='tiles-v1', MAX_TILES=4000;
const FILES=['./','index.html','style.css','app.js','manifest.webmanifest','splash.jpg','icon-180.png','icon-192.png','icon-512.png',
 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.css','https://unpkg.com/leaflet@1.9.4/dist/leaflet.js','https://unpkg.com/leaflet-rotate@0.6.2/dist/leaflet-rotate.js'];
self.addEventListener('install',e=>e.waitUntil(caches.open(SHELL).then(c=>c.addAll(FILES)).then(()=>self.skipWaiting())));
self.addEventListener('activate',e=>e.waitUntil(caches.keys().then(ks=>Promise.all(ks.filter(k=>k!==SHELL&&k!==TILES).map(k=>caches.delete(k)))).then(()=>self.clients.claim())));
let puts=0;
async function tile(req){
  const c=await caches.open(TILES), hit=await c.match(req.url);
  if(hit) return hit;
  const r=await fetch(req);
  if(r.ok){ await c.put(req.url,r.clone()).catch(()=>{});
    if(++puts%100===0){const k=await c.keys(); for(const x of k.slice(0,Math.max(0,k.length-MAX_TILES))) await c.delete(x);} }
  return r;
}
// Réseau d'abord pour recevoir les mises à jour, copie locale si le bois n'a pas de signal.
async function shell(req){
  const c=await caches.open(SHELL);
  try{ const r=await fetch(req,{signal:AbortSignal.timeout(4000)}); if(r.ok) c.put(req,r.clone()); return r; }
  catch(err){ const hit=await c.match(req,{ignoreSearch:true}); if(hit) return hit; throw err; }
}
self.addEventListener('fetch',e=>{
  if(e.request.method!=='GET') return;
  const u=new URL(e.request.url);
  if(u.host==='server.arcgisonline.com'||u.host==='tile.openstreetmap.org') e.respondWith(tile(e.request));
  else if(u.origin===location.origin) e.respondWith(shell(e.request));
  else if(u.host==='unpkg.com') e.respondWith(caches.match(e.request.url).then(h=>h||fetch(e.request)));
});
