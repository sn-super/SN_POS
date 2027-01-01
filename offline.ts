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
 if(typeof navigator!=='undefined')void navigator.storage?.persist?.().catch(()=>{})
}
export function updateCatalog(v:any){
 const a=active
 if(!a||a.user!==v.me.id||a.reg!==v.reg||v.offline)return Promise.resolve()
 const {background, ...settings}=v.settings
 // Keep the cashier's shift ledger and credit history, without duplicating logos or costs.
 const history=v.history.filter(e=>e.actor===v.me.id&&e.register===v.reg&&
  ['open','close','sale','refund','deposit','withdraw','expense'].includes(e.type)).map(e=>{
   if(!e.data.items)return e
   const {store,items,...rest}=e.data
   return {...e,data:{...rest,items:items.map(({cost,...item})=>item),
    store:store&&{...store,logo:store.logo===settings.logo?undefined:store.logo,shopLogo:!!store.logo&&store.logo===settings.logo}}}
  })
 const raw=JSON.stringify({cashAccess:v.me.role==='ADMIN',hosted:true,reg:v.reg,settings,
  me:{...v.me,role:'USER'},products:v.products.map(({cost,...p})=>p),
  customers:v.customers.map(({name,id,phone})=>({name,id,phone})),history,draft:{},held:[],
  pending:0,pendingSales:0})
 if(previous===raw)return saving
 previous=raw
 saving=saving.catch(()=>{}).then(async()=>{
  if(a!==active)return
  const iv=random(12)
  const data=await crypto.subtle.encrypt({name:'AES-GCM',iv},a.key,encode(raw))
  if(a!==active)return
  // Atomically retain the last complete encrypted snapshot on this device.
  const last=await get('unlock')
  if(a!==active)return
  await transaction('readwrite',s=>{
   if(last&&last.user===a.user&&last.reg===a.reg&&String(last.salt)===String(a.salt))s.put(last,'previousUnlock')
   else s.delete('previousUnlock')
   return s.put({salt:a.salt,iv,data,user:a.user,reg:a.reg,mode:a.mode},'unlock')
  })
  localStorage.offlineLogin=a.mode
 }).catch(e=>{if(a===active)previous='';throw e})
 return saving
}
async function snapshot(){
 const primary=await get('unlock')
 return {saved:primary||await get('previousUnlock'),backup:!primary}
}
export async function offlineStatus(){
 const {saved,backup}=await snapshot()
 return {available:!!saved,backup:!!saved&&backup,mode:saved?.mode||localStorage.offlineLogin}
}
export async function unlock(login:any){
 const {saved,backup}=await snapshot()
 if(!saved)throw Error('No offline copy in this browser. Use the original browser profile or sign in when the register is online.')
 if(Number(localStorage.nextUnlock)>Date.now())throw Error('Please wait before trying again.')
 let v
 try{
  const key=await deviceKey(login,saved.salt)
  const read=async record=>JSON.parse(new TextDecoder().decode(
   await crypto.subtle.decrypt({name:'AES-GCM',iv:record.iv},key,record.data)))
  try{v=await read(saved);if(backup)v.recovered=true}catch{
   if(backup)throw Error('Backup locked')
   // A previous snapshot is usable only with this exact login key.
   const prior=await get('previousUnlock')
   if(!prior||prior.reg!==saved.reg||prior.user!==saved.user)throw Error('No backup')
   v=await read(prior)
   v.recovered=true
  }
 }catch{
  const n=Number(localStorage.failedUnlocks||0)+1
  localStorage.failedUnlocks=String(n)
  localStorage.nextUnlock=String(Date.now()+(n>=5?30000:1000))
  throw Error('Use the last successful sign-in on this device.')
 }
 if(v.expires&&v.expires<Date.now())throw Error('Sign in online once to update offline checkout.')
 if(v.settings)delete v.settings.background
 for(const e of v.history)if(e.data.store?.shopLogo)e.data.store.logo=v.settings.logo
 localStorage.failedUnlocks='0'
 return v
}
const prefix=v=>'sale/'+encodeURIComponent(v.reg)+'/'+encodeURIComponent(v.me.id)+'/'
// Preserve the old sale/ prefix and accept queued sales from earlier releases.
async function deviceCipher(){
 let key=await get('queueKey')
 if(!key){
  const created=await crypto.subtle.generateKey({name:'AES-GCM',length:256},false,['encrypt','decrypt'])
  try{await transaction('readwrite',s=>s.add(created,'queueKey'))}catch{if(!await get('queueKey'))throw Error('Cannot protect local sales')}
  key=await get('queueKey')
 }
 return key
}
async function seal(value,keyName){
 const iv=random(12)
 const encrypted=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:encode(keyName)},await deviceCipher(),encode(JSON.stringify(value)))
 return {iv,encrypted}
}
async function unseal(value,keyName){
 if(!value?.encrypted)return value
 const raw=await crypto.subtle.decrypt({name:'AES-GCM',iv:value.iv,additionalData:encode(keyName)},await deviceCipher(),value.encrypted)
 return JSON.parse(new TextDecoder().decode(raw))
}
export async function pending(v){
 const p=prefix(v)
 const raw=await transaction('readonly',s=>s.getAll(IDBKeyRange.bound(p,p+'\uffff')))
 raw.sort((a,b)=>(a.seq||0)-(b.seq||0)||a.time-b.time)
 return Promise.all(raw.map(async x=>{
  const row=await unseal(x,p+x.id)
  if(row.event.data.store?.shopLogo)row.event.data.store.logo=v.settings.logo
  return row
 }))
}
export const acknowledge=(v,id)=>remove(prefix(v)+id)
async function append(v,payload,event){
 const id=event.id,k=prefix(v)+id,time=event.time
 const store=event.data.store
 const copy=store?.logo&&store.logo===v.settings.logo?
  {...event,data:{...event.data,store:{...store,logo:undefined,shopLogo:true}}}:event
 const saved=await seal({time,payload,event:copy},k)
 // A single transaction orders writes across tabs, even if the clock moves back.
 const conn=await db
 await new Promise<void>((resolve,reject)=>{
  const tx=conn.transaction('local','readwrite',{durability:'strict'}),s=tx.objectStore('local')
  const counter=s.get('nextSequence')
  counter.onsuccess=()=>{
   const seq=(counter.result||0)+1
   s.add({...saved,id,time,seq},k)
   s.put(seq,'nextSequence')
   if(event.type==='sale')s.delete('draft/'+prefix(v))
  }
  tx.oncomplete=()=>resolve()
  tx.onabort=()=>reject(tx.error)
 })
 return event
}
export const latestShift=v=>v.history.findLast(e=>e.actor===v.me.id&&e.register===v.reg&&['open','close'].includes(e.type))
export async function queueAction(v,action,b){
 if(action==='sale')return enqueue(v,b)
 const shift=latestShift(v),open=shift?.type==='open'
 const time=Date.now(),id=b.request||crypto.randomUUID()
 let data:any
 if(action==='customer'){
  const name=String(b.name||'').trim()
  if(!name)throw Error('Enter a customer name.')
  data={name,phone:String(b.phone||'')}
 }else{
  if(!['open','close','deposit','withdraw'].includes(action))throw Error('This action needs a connection.')
  if(open===(action==='open'))throw Error('Check shift status.')
  const amount=b.amount
  if(!Number.isFinite(amount)||amount<0||amount>=1e8||amount!==money(amount))throw Error('Check the amount.')
  data={amount,shiftId:shift?.id||null}
  if(action==='deposit'||action==='withdraw'){
   if(v.me.role!=='ADMIN'&&!v.cashAccess)throw Error('Administrator required.')
   const reason=String(b.reason||'').trim()
   if(!reason||reason.length>160||amount<=0)throw Error('Enter a positive amount and reason.')
   Object.assign(data,{name:reason,reason})
  }else if(action==='close'){
   const rows=v.history.slice(v.history.indexOf(shift)+1).filter(e=>e.actor===v.me.id&&e.register===v.reg)
   data.expected=money(shift.data.amount+rows.reduce((n,e)=>n+(e.type==='sale'?e.data.cash:e.type==='refund'?-e.data.cash:e.type==='deposit'?e.data.amount:['withdraw','expense'].includes(e.type)?-e.data.amount:0),0))
  }
 }
 const event={id,type:action,actor:v.me.id,name:v.me.name,register:v.reg,time,data:{...data,provisional:true}}
 return append(v,{...data,request:id,offlineTime:time},event)
}
const money=n=>Math.round((n+Number.EPSILON)*100)/100
// Prices have two decimal places and weighed quantities have three.
// Multiply integers first so exact half-rupee ties round up.
export const rupees=(price,count)=>Math.round(Math.round(price*100)*Math.round(count*1000)/100000)
export async function enqueue(v,b){
 const shift=v.history.filter(e=>e.actor===v.me.id&&e.register===v.reg&&['open','close'].includes(e.type)).pop()
 if(shift?.type!=='open'||b.shiftId&&shift.id!==b.shiftId)throw Error('Open a shift before selling.')
 if(b.approval||(b.discount||b.lines?.some(l=>l.unitDiscount))&&v.me.role!=='ADMIN')throw Error('Administrator approval needs a connection.')
 if(!/^[a-f0-9-]{36}$/.test(b.request)||!['Cash','Credit','Card','QR','Bank Transfer'].includes(b.method))throw Error('Invalid payment.')
 if(!Number.isFinite(b.total)||b.total>=1e8||!Number.isFinite(b.discount??0)||(b.discount??0)<0||money(b.discount??0)!==(b.discount??0)||money(b.received)!==b.received||b.received>=1e8)throw Error('Check the payment amount.')
 if(b.method==='Credit'&&!v.customers.some(c=>c.id===b.customerId&&c.name===b.customer))throw Error('Choose a saved customer for credit.')
 if(!b.lines?.length||new Set(b.lines.map(l=>l.id)).size!==b.lines.length||b.total<=0||!Number.isFinite(b.received))throw Error('Check payment and quantities.')
 const whole=b.wholeRupees===true
 const items=b.lines.map(line=>{
  const {id,count,unitDiscount=0}=line
  const saved=v.products.find(p=>p.id===id)
  if(line.manual&&(saved||!/^manual:[a-f0-9-]{36}$/.test(id)||typeof line.name!=='string'||line.name.length>60||!Number.isFinite(line.price)||line.price<=0||line.price>=1e8||money(line.price)!==line.price))throw Error('Check manual item.')
  const p=line.manual?{...line,unit:'Each',category:'Manual items',mrp:line.price,cost:0}:saved
  if(!p||p.disabled||!Number.isFinite(count)||count<=0||count>=1e8||Math.round(count*1000)/1000!==count||p.unit==='Each'&&!Number.isInteger(count))throw Error('Check the product and quantity.')
  if(!Number.isFinite(unitDiscount)||unitDiscount<0||money(unitDiscount)!==unitDiscount||unitDiscount&&unitDiscount>=p.price)throw Error('Check item discount.')
  const {name,si,category,unit,mrp,cost}=p,price=money(p.price-unitDiscount)
  return {...(p.manual?{manual:true}:{}),id,name,si,category,unit,price,mrp,cost,count,sum:whole?rupees(price,count):money(price*count),...(whole?{wholeRupees:true}:{}),...(unitDiscount?{unitDiscount,originalPrice:p.price}:{})}
 })
 const subtotal=money(items.reduce((n,p)=>n+p.sum,0)),total=b.total
 if(money(subtotal-(b.discount||0))!==total)throw Error('Check the total before continuing.')
 const cash=b.method==='Cash'?total:b.method==='Credit'?b.received:0
 if(b.received<cash||b.method==='Credit'&&(!b.customerId||cash<0||cash>=total))throw Error('Check the amount and customer.')
 const time=Date.now(),invoice='OFF-'+b.request.replaceAll('-','').slice(0,12).toUpperCase()
 const {name,address,phone,footer,logo}=v.settings
 const data={...b,items,invoice,subtotal,cash,credit:b.method==='Credit'?money(total-cash):0,
  change:money(b.received-cash),savings:money(items.reduce((n,p)=>n+(whole?rupees(p.mrp,p.count):p.mrp*p.count),0)-total),
  store:{name,address,phone,footer,logo},provisional:true}
 const event={type:'sale',id:b.request,actor:v.me.id,name:v.me.name,register:v.reg,time,data}
 const payload={...(whole?{wholeRupees:true}:{}),shiftId:shift.id,method:b.method,lines:b.lines.map(({id,count,unitDiscount,manual,name,price})=>({id,count,...(manual?{manual:true,name,price}:{}),...(unitDiscount?{unitDiscount}:{})})),discount:b.discount||0,
  customer:b.customer||'',customerId:b.customerId||'',request:b.request,total,received:b.received,offlineTime:time}
 return append(v,payload,event)
}
export function display(v,rows,offline,error=''){
 const known=new Set(v.history.map(e=>e.id))
 const extra=rows.filter(row=>!known.has(row.payload.request)).map(r=>r.event)
 const sales=extra.filter(e=>e.type==='sale')
 const customers=[...v.customers,...extra.filter(e=>e.type==='customer'&&!v.customers.some(c=>c.id===e.id)).map(e=>({...e.data,id:e.id}))]
 const quantities=new Map()
 for(const e of sales)for(const line of e.data.items)quantities.set(line.id,(quantities.get(line.id)||0)+line.count)
 const products=v.products.map(p=>{
  const sold=quantities.get(p.id)||0
  return {...p,qty:Math.round((p.qty-sold)*1000)/1000}
 })
 return {...v,products,customers,history:[...v.history,...extra],draft:sales.length?{}:v.draft,
  offline,localCount:rows.length,localError:error||(v.recovered?'Using previous snapshot. Verify stock and shift online.':''),
  localEntries:rows.map(({event:e})=>({id:e.id,type:e.type,time:e.time,reference:e.data.invoice||e.data.reason||e.data.name||'',amount:e.data.total??e.data.amount})),pendingSales:v.pendingSales+sales.length,
  sync:offline?'Offline':error?'Sync error':v.sync}
}

export async function saveLocalDraft(v,cart){
 const k='draft/'+prefix(v)
 await put(k,await seal(cart,k))
}
export async function localDraft(v){
 const k='draft/'+prefix(v)
 return unseal(await get(k),k)
}
export const clearLocalDraft=v=>remove('draft/'+prefix(v))
