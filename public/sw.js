self.addEventListener('fetch',event=>{
const request=event.request
if(request.method!=='GET'||new URL(request.url).origin!==location.origin)return
event.respondWith((async()=>{
const cache=await caches.open('mart')
try{const response=await fetch(request);if(response.ok)await cache.put(request,response.clone());return response}
catch{return await cache.match(request)||Response.error()}
})())
})
