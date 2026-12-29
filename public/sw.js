const cacheName='sn-shell-v4'
self.addEventListener('install',event=>event.waitUntil((async()=>{
 const cache=await caches.open(cacheName)
 const response=await fetch('/',{cache:'reload'})
 if(!response.ok)throw Error('Cannot load register')
 const html=await response.clone().text()
 const assets=Array.from(html.matchAll(/(?:src|href)="(\/assets\/[^"]+)"/g),m=>m[1])
 await cache.addAll([...assets,'/icon.svg','/manifest.webmanifest'])
 for(const file of assets.filter(x=>x.endsWith('.css'))){
  const css=await (await cache.match(file)).text()
  const fonts=Array.from(new Set(Array.from(css.matchAll(/url\(["']?(\/assets\/[^"')]+\.woff2)/g),m=>m[1])))
  await cache.addAll(fonts.filter(f=>/sinhala|latin-/.test(f)))
 }
 await cache.put('/',response)
 await self.skipWaiting()
})()))
self.addEventListener('activate',event=>event.waitUntil(self.clients.claim()))
self.addEventListener('fetch',event=>{
 const r=event.request,url=new URL(r.url)
 if(r.method!=='GET'||url.pathname.startsWith('/api/')||url.pathname.startsWith('/windows/'))return
 if(url.origin!==location.origin){
  if(url.origin==='https://cargillsonline.com'&&r.destination==='image'){
   event.respondWith((async()=>{
    const cache=await caches.open(cacheName)
    const past=await cache.match(r)
    if(past)return past
    const response=await fetch(r)
    if(response.ok||response.type==='opaque')await cache.put(r,response.clone()).catch(()=>{})
    return response
   })())
  }
  return
 }
 event.respondWith((async()=>{
  const cache=await caches.open(cacheName)
  const key=r.mode==='navigate'&&url.pathname==='/'?'/':r
  const hit=await cache.match(key)
  if(hit&&url.pathname.startsWith('/assets/'))return hit
  try{
   const res=await fetch(r)
   if(res.ok)await cache.put(key,res.clone()).catch(()=>{})
   if(!res.ok&&hit)return hit
   return res
  }catch{return hit||Response.error()}
 })())
})
