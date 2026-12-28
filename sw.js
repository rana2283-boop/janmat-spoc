const cache='jm-shell-5.16.12';
self.addEventListener('install',event=>event.waitUntil(self.skipWaiting()));
self.addEventListener('activate',event=>event.waitUntil(self.clients.claim()));
self.addEventListener('fetch',event=>{
 const url=new URL(event.request.url);
 if(url.origin!==location.origin||event.request.method!=='GET'||!['/','/candidate','/field','/spoc-ui.js','/spoc.css','/polling-areas.json','/booths.json','/booth-directory.js'].includes(url.pathname))return;
 event.respondWith((async()=>{
 const box=await caches.open(url.pathname==='/field'?cache:cache+'-spoc-profile-v7');
 try{const response=await fetch(event.request);if(response.ok)await box.put(event.request,response.clone());return response}catch{return await box.match(event.request)||Response.error()}
 })())
})
