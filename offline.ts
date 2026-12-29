// Keep credentials and live bearer tokens out of storage. Offline unlock only
// restores a cashier view, never an authenticated server session.
const db = new Promise<IDBDatabase>((resolve,reject)=>{
 const req=indexedDB.open('sn-register',1)
 req.onupgradeneeded=()=>req.result.createObjectStore('local')
 req.onsuccess=()=>resolve(req.result)
 req.onerror=()=>reject(req.error)
})
async function transaction(mode:IDBTransactionMode,run:(s:IDBObjectStore)=>IDBRequest):Promise<any>{
 const conn=await db
 return new Promise((resolve,reject)=>{
  const tx=conn.transaction('local',mode)
  const req=run(tx.objectStore('local'))
  tx.oncomplete=()=>resolve(req.result)
  tx.onabort=()=>reject(tx.error)
 })
}
const get=(k:string)=>transaction('readonly',s=>s.get(k))
const put=(k:string,v:any)=>transaction('readwrite',s=>s.put(v,k))
const remove=(k:string)=>transaction('readwrite',s=>s.delete(k))
const encode=(s:string)=>new TextEncoder().encode(s)
const random=(n:number)=>crypto.getRandomValues(new Uint8Array(n))
async function deviceKey(login:any,salt:Uint8Array<ArrayBuffer>){
 const raw=login.pin?'pin:'+login.pin:JSON.stringify([login.email,login.password])
 const key=await crypto.subtle.importKey('raw',encode(raw),'PBKDF2',false,['deriveKey'])
 return crypto.subtle.deriveKey({name:'PBKDF2',hash:'SHA-256',salt,iterations:600000},key,{name:'AES-GCM',length:256},false,['encrypt','decrypt'])
}
let generation=0,active:any=null,previous='',saving=Promise.resolve()
export function forgetKey(){
 generation++
 active=null
 previous=''
}
export async function prepare(login:any,v:any){
 forgetKey()
 const id=generation,salt=random(16)
 const key=await deviceKey(login,salt)
 if(id!==generation)return
 active={id,key,salt,user:v.me.id,reg:v.reg,mode:login.pin?'pin':'email'}
 await updateCatalog(v)
}
export function updateCatalog(v:any){
 const a=active
 if(!a||a.user!==v.me.id||a.reg!==v.reg||v.offline)return Promise.resolve()
 const {background, ...settings}=v.settings
 const raw=JSON.stringify({hosted:true,reg:v.reg,settings,
  me:{...v.me,role:'USER'},products:v.products.map(({cost,...p})=>p),
  customers:v.customers.map(({name,id,phone})=>({name,id,phone})),history:v.history.filter(e=>e.actor===v.me.id&&e.register===v.reg&&['open','close'].includes(e.type)).slice(-1),draft:{},held:[],
  pending:0,pendingSales:0})
 if(previous===raw)return saving
 previous=raw
 saving=saving.catch(()=>{}).then(async()=>{
  if(a!==active)return
  const iv=random(12)
  const data=await crypto.subtle.encrypt({name:'AES-GCM',iv},a.key,encode(raw))
  if(a!==active)return
  await put('unlock',{salt:a.salt,iv,data})
  localStorage.offlineLogin=a.mode
 }).catch(e=>{if(a===active)previous='';throw e})
 return saving
}
export async function unlock(login:any){
 const saved=await get('unlock')
 if(!saved)throw Error('Sign in online once on this device before using offline checkout.')
 if(Number(localStorage.nextUnlock)>Date.now())throw Error('Please wait before trying again.')
 let v
 try{
  const key=await deviceKey(login,saved.salt)
  const clear=await crypto.subtle.decrypt({name:'AES-GCM',iv:saved.iv},key,saved.data)
  v=JSON.parse(new TextDecoder().decode(clear))
 }catch{
  const n=Number(localStorage.failedUnlocks||0)+1
  localStorage.failedUnlocks=String(n)
  localStorage.nextUnlock=String(Date.now()+(n>=5?30000:1000))
  throw Error('Use the last successful sign-in on this device.')
 }
 if(v.expires&&v.expires<Date.now())throw Error('Sign in online once to update offline checkout.')
 if(v.settings)delete v.settings.background
 localStorage.failedUnlocks='0'
 return v
}
const prefix=v=>'sale/'+encodeURIComponent(v.reg)+'/'+encodeURIComponent(v.me.id)+'/'
export async function pending(v){
 const p=prefix(v)
 return (await transaction('readonly',s=>s.getAll(IDBKeyRange.bound(p,p+'\uffff')))).sort((a,b)=>a.time-b.time)
}
export const acknowledge=(v,id)=>remove(prefix(v)+id)
const money=n=>Math.round((n+Number.EPSILON)*100)/100
export async function enqueue(v,b){
 const shift=v.history.filter(e=>e.actor===v.me.id&&e.register===v.reg&&['open','close'].includes(e.type)).pop()
 if(shift?.type!=='open'||b.shiftId&&shift.id!==b.shiftId)throw Error('Open a shift online before selling.')
 if(b.approval||(b.discount||b.lines?.some(l=>l.unitDiscount))&&v.me.role!=='ADMIN')throw Error('Administrator approval needs a connection.')
 if(!b.lines?.length||b.total<=0||!Number.isFinite(b.received))throw Error('Check payment and quantities.')
 const items=b.lines.map(line=>{
  const {id,count,unitDiscount=0}=line
  const saved=v.products.find(p=>p.id===id)
  if(line.manual&&(saved||!/^manual:[a-f0-9-]{36}$/.test(id)||typeof line.name!=='string'||line.name.length>60||!Number.isFinite(line.price)||line.price<=0||line.price>=1e8||money(line.price)!==line.price))throw Error('Check manual item.')
  const p=line.manual?{...line,unit:'Each',category:'Manual items',mrp:line.price,cost:0}:saved
  if(!p||p.disabled||!Number.isFinite(count)||count<=0||p.unit==='Each'&&!Number.isInteger(count))throw Error('Check the product and quantity.')
  if(!Number.isFinite(unitDiscount)||unitDiscount<0||money(unitDiscount)!==unitDiscount||unitDiscount&&unitDiscount>=p.price)throw Error('Check item discount.')
  const {name,si,category,unit,mrp,cost}=p,price=money(p.price-unitDiscount)
  return {...(p.manual?{manual:true}:{}),id,name,si,category,unit,price,mrp,cost,count,sum:money(price*count),...(unitDiscount?{unitDiscount,originalPrice:p.price}:{})}
 })
 const subtotal=money(items.reduce((n,p)=>n+p.sum,0)),total=b.total
 if(money(subtotal-(b.discount||0))!==total)throw Error('Check the total before continuing.')
 const cash=b.method==='Cash'?total:b.method==='Credit'?b.received:0
 if(b.received<cash||b.method==='Credit'&&(!b.customerId||cash<0||cash>=total))throw Error('Check the amount and customer.')
 const time=Date.now(),invoice='OFF-'+b.request.replaceAll('-','').slice(0,12).toUpperCase()
 const {name,address,phone,footer,logo}=v.settings
 const data={...b,items,invoice,subtotal,cash,credit:b.method==='Credit'?money(total-cash):0,
  change:money(b.received-cash),savings:money(items.reduce((n,p)=>n+p.mrp*p.count,0)-total),
  store:{name,address,phone,footer,logo},provisional:true}
 const event={type:'sale',id:b.request,actor:v.me.id,name:v.me.name,register:v.reg,time,data}
 const payload={shiftId:shift.id,method:b.method,lines:b.lines.map(({id,count,unitDiscount,manual,name,price})=>({id,count,...(manual?{manual:true,name,price}:{}),...(unitDiscount?{unitDiscount}:{})})),discount:b.discount||0,
  customer:b.customer||'',customerId:b.customerId||'',request:b.request,total,received:b.received,offlineTime:time}
 await put(prefix(v)+b.request,{time,payload,event})
 return event
}
export function display(v,rows,offline,error=''){
 const extra=rows.filter(row=>!v.history.some(e=>e.id===row.payload.request)).map(r=>r.event)
 const products=v.products.map(p=>{
  const sold=extra.reduce((n,e)=>n+(e.data.items.find(i=>i.id===p.id)?.count||0),0)
  return {...p,qty:Math.round((p.qty-sold)*1000)/1000}
 })
 return {...v,products,history:[...v.history,...extra],draft:rows.length?{}:v.draft,
  offline,localCount:rows.length,localError:error,pendingSales:v.pendingSales+rows.length,
  sync:offline?'Offline':error?'Sync error':v.sync}
}
