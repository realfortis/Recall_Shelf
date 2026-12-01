const cacheName='recall-shelf-20261201-4';
const shell=[
  './index.html','./style.css','./config.js','./app.mjs','./model.mjs','./view.mjs','./icons.mjs','./import.mjs','./storage.mjs','./optimizer.mjs','./manifest.webmanifest',
  './assets/flashcards.jpg','./assets/manrope.woff2','./assets/dm-sans.woff2','./assets/icon-192.png','./assets/icon-512.png','./assets/maskable-512.png','./assets/apple-touch-icon.png',
  './vendor/fsrs.mjs','./vendor/supabase.js','./vendor/fflate.mjs','./vendor/fzstd.mjs','./vendor/sql-wasm.js','./vendor/sql-wasm.wasm'
].map(path=>new URL(path,location.href).href);
self.addEventListener('install',event=>event.waitUntil(caches.open(cacheName).then(cache=>cache.addAll(shell)).then(()=>self.skipWaiting())));
self.addEventListener('activate',event=>event.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(key=>key.startsWith('recall-shelf-')&&key!==cacheName).map(key=>caches.delete(key)))).then(()=>self.clients.claim())));
self.addEventListener('fetch',event=>{
  const request=event.request;
  if(request.method!=='GET'||new URL(request.url).origin!==location.origin)return;
  if(request.mode==='navigate') {
    event.respondWith(fetch(request).catch(()=>caches.match(shell[0])));
    return;
  }
  if(shell.includes(request.url)) {
    if(request.url.endsWith('/config.js')) event.respondWith(fetch(request).catch(()=>caches.match(request)));
    else event.respondWith(caches.match(request).then(hit=>hit||fetch(request)));
  }
});
