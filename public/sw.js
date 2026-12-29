const cacheName='sn-shell-dev-version'
const bundle=/*bundle*/[]
self.addEventListener('install',event=>event.waitUntil((async()=>{
 const cache=await caches.open(cacheName)
 if(!bundle.length)throw Error('Use the production build')
 // No activation until every offline dependency is present.
 for(let i=0;i<bundle.length;i+=8){
  await cache.addAll(bundle.slice(i,i+8).map(path=>new Request(path,{cache:'reload'})))
 }
 await self.skipWaiting()
})()))
self.addEventListener('activate',event=>event.waitUntil((async()=>{
 await self.clients.claim()
 for(const key of await caches.keys())if(key.startsWith('sn-shell-')&&key!==cacheName)await caches.delete(key)
})()))
self.addEventListener('message',event=>{
 if(event.data==='offline-check')event.waitUntil((async()=>{
  const cache=await caches.open(cacheName)
  const ok=(await Promise.all(bundle.map(path=>cache.match(path)))).every(Boolean)
  event.ports[0]?.postMessage(ok)
 })())
})
self.addEventListener('fetch',event=>{
 const req=event.request,url=new URL(req.url)
 if(req.method!=='GET')return
 if(url.protocol==='https:'&&['159.bpos.cloud','i0.wp.com','cdn.lakpura.com','cargillsonline.com','www.themealdb.com','onlinekade.lk','kithsaa.lk','images.openfoodfacts.org','upload.wikimedia.org'].includes(url.hostname)&&req.destination==='image'){
  event.respondWith((async()=>{
   const cache=await caches.open('sn-photos')
   const saved=await cache.match(req)
   if(saved)return saved
   const res=await fetch(req)
   if(res.ok||res.type==='opaque')await cache.put(req,res.clone()).catch(()=>{})
   return res
  })())
  return
 }
 if(url.origin!==location.origin)return
 if(req.mode==='navigate'&&['/','/web-print/','/web-print'].includes(url.pathname)){
  // Refresh the HTML online. Keep the last fully installed shell intact
  // until the next worker has cached all of its versioned assets.
  event.respondWith((async()=>{
   try{
    const live=await fetch(req,{cache:'no-store',signal:AbortSignal.timeout(5000)})
    if(live.ok&&live.headers.get('content-type')?.includes('text/html'))return live
   }catch{/* Offline or slow network */}
   const saved=await (await caches.open(cacheName)).match('/')
   return saved||Response.error()
  })())
  return
 }
 if(!bundle.includes(url.pathname))return
 event.respondWith((async()=>{
  const cache=await caches.open(cacheName)
  const hit=await cache.match(url.pathname)
  if(hit)return hit
  const response=await fetch(req)
  if(response.ok)await cache.put(url.pathname,response.clone()).catch(()=>{})
  return response
 })())
})
