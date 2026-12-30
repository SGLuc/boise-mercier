// Petit serveur local pour les tests : node serve.mjs
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path';
const root=import.meta.dirname, T={'.html':'text/html','.js':'text/javascript','.css':'text/css','.png':'image/png','.webmanifest':'application/manifest+json'};
http.createServer((q,s)=>{ const n=decodeURIComponent(new URL(q.url,'http://x').pathname), f=path.join(root,n==='/'?'index.html':n);
  if(!f.startsWith(root+path.sep)||!fs.existsSync(f)||!fs.statSync(f).isFile()){s.writeHead(404);return s.end();}
  s.writeHead(200,{'Content-Type':T[path.extname(f)]||'application/octet-stream','Cache-Control':'no-store'}); fs.createReadStream(f).pipe(s);
}).listen(3210,'127.0.0.1');
