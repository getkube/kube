// Only cache the public app shell. Accounts, catalog, audio and sync never go through this cache.
const cacheName='kube-shell-v1';
self.addEventListener('install',event=>event.waitUntil((async()=>{
  const cache=await caches.open(cacheName);
  const page=await fetch('/',{cache:'reload',credentials:'omit'});
  if(!page.ok)throw Error('Could not cache Kube');
  const html=await page.clone().text();
  const assets=Array.from(html.matchAll(/(?:src|href)="\.?\/(assets\/[\w.-]+\.(?:js|css))"/g),m=>'/'+m[1]);
  await cache.addAll([...new Set(assets)]);
  await cache.put('/',page);
  await self.skipWaiting();
})()));
self.addEventListener('activate',event=>event.waitUntil(self.clients.claim()));
self.addEventListener('fetch',event=>{
  const url=new URL(event.request.url);
  if(event.request.method!=='GET'||url.origin!==self.location.origin)return;
  const page=url.pathname==='/'||url.pathname==='/index.html';
  if(!page&&!/^\/(assets\/[\w.-]+\.(js|css|woff2)|logo\.png|icon-[\w-]+\.png|manifest\.webmanifest)$/.test(url.pathname))return;
  event.respondWith((async()=>{
    const cache=await caches.open(cacheName);
    const key=page?'/':url.pathname;
    try{
      const response=await fetch(event.request);
      if(response.ok)await cache.put(key,response.clone()).catch(()=>{});
      return response;
    }catch{
      return await cache.match(key)||Response.error();
    }
  })());
});
