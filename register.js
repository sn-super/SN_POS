import {randomUUID as uuid,randomBytes,scryptSync,timingSafeEqual,createHmac,createCipheriv,createDecipheriv} from 'node:crypto'
import {Buffer} from 'node:buffer'

// Both runtimes use the same event log, inventory rules and checkout transactions.
export function createRegister({db,env,reg,dev=false,key,cloud,auth,sample,seed,hosted=false,desktop=false}){
db.exec('create table if not exists events(id text primary key, payload text, synced integer default 0);create table if not exists meta(k text primary key,v text)')
const get=k=>db.prepare('select v from meta where k=?').get(k)?.v,set=(k,v)=>db.prepare('insert or replace into meta values(?,?)').run(k,String(v))
const secret=()=>randomBytes(32).toString('hex')
if(!get('device'))set('device',uuid())
const device=get('device')
if(!/^REG-[0-9]{2,6}$/.test(reg)||get('register')&&get('register')!==reg)throw Error('Use a permanent unique REG-01 style register ID')
set('register',reg)
const check=(v,msg='Access denied')=>{if(!v)throw Error(msg)}
// Prices have two decimal places and weighed quantities have three.
// Multiply integers first so exact half-rupee ties round up.
const rupees=(price,count)=>Math.round(Math.round(price*100)*Math.round(count*1000)/100000)
const money=n=>Math.round((n+Number.EPSILON)*100)/100,quantity=n=>Math.round(n*1000)/1000
const number=(v,min=0)=>{check(typeof v==='number'&&Number.isFinite(v)&&v>=min&&v<1e8,'Invalid amount');return v}
// A shared barcode has at most one original and distinct, explicitly named variations.
function validateVariation(id,barcode,value){
 const variation=value==null?'':validOrEmpty(value)
 const key=v=>(v||'').normalize('NFC').trim().replace(/\s+/g,' ').toLowerCase()
 const others=[...catalog.values()].filter(p=>p.id!==id&&p.barcode===barcode)
 if(others.length){
  check(variation||catalog.get(id)?.barcode===barcode&&!catalog.get(id)?.variation,'Barcode already used. Enter a variation name.')
  check(!others.some(p=>key(p.variation)===key(variation)),'Variation already exists for this barcode')
 }
 return variation
}
function validOrEmpty(v){
 check(typeof v==='string'&&v.trim().length<=60,'Check variation name')
 return v.trim()
}
const manualId=id=>typeof id==='string'&&/^manual:[a-f0-9-]{36}$/.test(id)
function manualItem(line){
 check(manualId(line.id)&&!catalog.has(line.id),'Invalid manual item')
 const price=number(line.price,0.01)
 check(price===money(price)&&Number.isInteger(line.count),'Check manual price and quantity')
 const name=(line.name??'').trim()
 check(name.length<=60,'Use up to 60 characters for the item name')
 return {manual:true,name:name||'Manual item',si:!name||name==='Manual item'?'වෙනත් භාණ්ඩ':name,price,mrp:price,category:'Manual items',unit:'Each',cost:0}
}
const valid=v=>{check(typeof v==='string'&&v.trim(),'Missing value');return v.trim()}
const digest=(pin,salt)=>scryptSync(createHmac('sha256',key).update(pin).digest(),salt,32)
function protect(text){
if(!text)return text
const iv=randomBytes(12),cipher=createCipheriv('aes-256-gcm',createHmac('sha256',key).update('staff').digest(),iv)
return Buffer.concat([iv,cipher.update(Buffer.from(text)),cipher.final(),cipher.getAuthTag()]).toString('base64')
}
function unprotect(text){
if(!text)return text
const data=Buffer.from(text,'base64'),cipher=createDecipheriv('aes-256-gcm',createHmac('sha256',key).update('staff').digest(),data.subarray(0,12))
cipher.setAuthTag(data.subarray(-16))
return Buffer.concat([cipher.update(data.subarray(12,-16)),cipher.final()]).toString()
}
const hash=pin=>{const salt=secret();return protect(salt+digest(pin,salt).toString('hex'))}
const matches=(pin,encrypted)=>{const h=unprotect(encrypted);return h&&timingSafeEqual(digest(pin,h.slice(0,64)),Buffer.from(h.slice(64),'hex'))}
// Only store keyed session digests, outside register history and backups.
const sessionId=t=>createHmac('sha256',key).update('session:'+t).digest('hex')
if(hosted){
 db.exec('create table if not exists web_sessions(id text primary key, user text, data text)')
 if(!get('wallpaperRemoved')){
  db.transaction(()=>{
   db.prepare("update events set payload=json_remove(payload,'$.data.background') where json_extract(payload,'$.type')='settings' and json_type(payload,'$.data.background') is not null").run()
   set('wallpaperRemoved',1)
  })()
 }
}
const sessions=hosted?{
 set(t,s){
  db.prepare('insert into web_sessions values(?,?,?)').run(sessionId(t),s.id,JSON.stringify(s))
  db.prepare('delete from web_sessions where user=? and rowid not in (select rowid from web_sessions where user=? order by rowid desc limit 32)').run(s.id,s.id)
 },
 get(t){return typeof t==='string'&&/^[a-f0-9]{64}$/.test(t)?JSON.parse(db.prepare('select data from web_sessions where id=?').get(sessionId(t))?.data||'null'):null},
 delete(t){db.prepare('delete from web_sessions where id=?').run(sessionId(t))},
 clear(){db.exec('delete from web_sessions')}
}:new Map()
let catalog,staff,history,settings,drafts,held,customers,suppliers,devices,revoked
// A fresh object or replay must never match a browser's cached state.
let revision=null
// Retain one copy of each receipt logo during replay. Stored events stay intact.
const logos=new Map()
function apply(e){
revision=null
const {type,data:d,actor,id,register}=e
if(hosted&&(type==='sale'||type==='refund')&&typeof d.store?.logo==='string'&&d.store.logo){
 const logo=d.store.logo
 if(!logos.has(logo))logos.set(logo,logo)
 d.store.logo=logos.get(logo)
}
const move=(p,n)=>p.qty=quantity(p.qty+n)
if(type==='catalog-reset'){
 catalog.clear()
 for(const p of d.products)catalog.set(p.id,{...p,updated:e.time})
 for(const [key,cart] of drafts)if(cart.lines?.length)drafts.delete(key)
 held.clear()
 history.push({...e,data:{name:'Replaced catalog · '+d.products.length+' products'}})
 return
}
if(type==='product'){
const old=catalog.get(d.id)
if(!old||old.updated<=e.time)catalog.set(d.id,{...d,updated:e.time,qty:old?.qty??d.qty})
}
if(type==='staff'&&!(staff.get(d.id)?.updated>e.time))staff.set(d.id,{...d,updated:e.time})
if(type==='settings'){delete d.background;d.minutes=0;if(!(settings.updated>e.time))settings={...d,updated:e.time}}
if(type==='draft'||type==='hold'||type==='resume'||type==='sale')drafts.set(register+actor,type==='draft'||type==='resume'?d:{})
if(type==='hold')held.set(id,e)
if(type==='resume')held.delete(d.holdId)
if(type==='transfer'&&held.has(d.holdId))held.set(d.holdId,{...held.get(d.holdId),actor:d.target})
if(type==='stocktake')for(const row of d.rows)move(catalog.get(row.id),row.delta)
if(type==='sale'||type==='refund'&&!d.damaged)for(const p of d.items)if(catalog.has(p.id))move(catalog.get(p.id),p.count*(type==='sale'?-1:1))
if(['purchase','count','adjust'].includes(type)){
const p=catalog.get(d.id);move(p,d.delta)
if(type==='purchase'&&p.updated<=e.time){p.cost=d.cost;p.updated=e.time}
}
if(type==='customer')customers.push({...d,id})
if(type==='supplier')suppliers.push(d)
if(type==='enroll')devices.set(d.device,d)
if(type==='revoke')revoked.add(d.device)
if(type!=='draft')history.push(e)
}
function replay(){
logos.clear()
catalog=new Map();staff=new Map();history=[];drafts=new Map();held=new Map();customers=[];suppliers=[];devices=new Map();revoked=new Set()
settings={name:'SN Super Mart',address:'',phone:'',email:'',footer:'අප සමඟ ගනුදෙනු කළාට ස්තුතියි!',minutes:0}
for(const row of db.prepare('select payload from events order by rowid').iterate())apply(JSON.parse(row.payload))
}
replay()

// Only a register explicitly enrolled by the shop administrator may replicate.
// Passwords, staff PINs, approval logs, drafts and held carts stay on their own device.
const shared=new Set(['product','customer','supplier','settings','sale','refund','purchase','count','adjust','stocktake','expense','deposit','withdraw','open','close'])
const deviceHash=value=>createHmac('sha256',key).update('terminal:'+value).digest('hex')
function pair(b){
 check(typeof b.terminal==='string'&&/^[a-f0-9-]{36}$/.test(b.terminal)&&typeof b.deviceKey==='string'&&/^[a-f0-9]{64}$/.test(b.deviceKey))
 check(!revoked.has(b.terminal)&&b.terminal!==device)
 const previous=devices.get(b.terminal)
 if(previous){
  check(get('terminal:'+b.terminal)===deviceHash(b.deviceKey))
  return {register:previous.register}
 }
 let n=2
 while([...devices.values()].some(d=>d.register==='REG-'+String(n).padStart(2,'0')))n++
 const label='REG-'+String(n).padStart(2,'0')
 db.transaction(()=>{
  set('terminal:'+b.terminal,deviceHash(b.deviceKey))
  record('enroll',{device:b.terminal,register:label,name:'Windows '+label})
 })()
 return {register:label}
}
function replicate(b,credential){
 const id=b.terminal
 check(typeof id==='string'&&devices.has(id)&&id!==device&&typeof credential==='string'&&credential.length===64)
 const expected=get('terminal:'+id)
 check(expected&&timingSafeEqual(Buffer.from(expected),Buffer.from(deviceHash(credential))))
 check(!revoked.has(id),'Register revoked')
 const label=devices.get(id).register
 check(b.label===label&&Number.isSafeInteger(b.after_seq)&&b.after_seq>=0&&Array.isArray(b.batch)&&b.batch.length<=25)
 // Apply trusted terminal events under their original IDs. A retried batch is idempotent.
 try{
  db.transaction(()=>{
   for(const e of b.batch){
    check(e&&shared.has(e.type)&&e.device===id&&e.register===label&&typeof e.id==='string'&&/^[a-f0-9-]{36}$/.test(e.id))
    check(typeof e.actor==='string'&&typeof e.name==='string'&&Number.isSafeInteger(e.time)&&e.data&&typeof e.data==='object')
    const d=e.data
    if(e.type==='sale'||e.type==='refund'){
     check(typeof d.invoice==='string'&&d.invoice.startsWith(label.replace('-','')+'-')&&Array.isArray(d.items)&&d.items.length)
     for(const line of d.items)check((catalog.has(line.id)||line.manual===true&&manualId(line.id)&&line.unit==='Each'&&Number.isFinite(line.price)&&line.price>0)&&Number.isFinite(line.count)&&line.count>0)
     check(Number.isFinite(d.total)&&Number.isFinite(d.cash))
    }
    if(e.type==='product'){
     valid(d.name);valid(d.id);valid(d.barcode);number(d.price);number(d.cost);number(d.mrp)
     validateVariation(d.id,d.barcode,d.variation)
    }
    if(e.type==='settings'){valid(d.name);delete d.background;d.minutes=0}
    if(['count','purchase','adjust'].includes(e.type))check(catalog.has(d.id)&&Number.isFinite(d.delta))
    if(e.type==='stocktake')check(Array.isArray(d.rows)&&d.rows.every(p=>catalog.has(p.id)&&Number.isFinite(p.delta)))
    if(db.prepare('insert or ignore into events values(?,?,1)').run(e.id,JSON.stringify(e)).changes)apply(e)
   }
  })()
 }catch(err){replay();throw err}
 const rows=db.prepare('select rowid as seq,payload from events where rowid>? order by rowid limit 25').all(b.after_seq)
 const changes=rows.map(({seq,payload})=>({seq,payload:JSON.parse(payload)})).filter(r=>shared.has(r.payload.type)||r.payload.type==='catalog-reset')
 return {changes,cursor:rows.at(-1)?.seq??b.after_seq,more:rows.length===25,devices:[...devices.values()].map(d=>({...d,revoked:revoked.has(d.device)}))}
}
function record(type,data,user={id:'system',name:'System'},id=uuid()){
const e={id,type,data,actor:user.id,name:user.name,time:Date.now(),register:reg,device}
db.prepare('insert into events values(?,?,?)').run(id,JSON.stringify(e),hosted||type==='draft'||desktop&&!shared.has(type)?1:0)
apply(e);return e
}
function enroll(){
record('enroll',{device,register:reg,name:env.DEVICE_NAME||reg})
if(!staff.size)for(const name of ['Admin','Cashier1','Cashier2'])record('staff',{name,id:name,role:name==='Admin'?'ADMIN':'USER',active:name==='Admin'})
set('ready',1)
}
if(dev&&!get('ready')){
const {password,pin}=sample(key)
db.transaction(()=>{enroll();set('password',hash(password));record('staff',{...staff.get('Admin'),hash:hash(pin)});for(const p of seed)record('product',p)})()
}
let busy=false,error='',retry=0,next=0
const pendingSales=()=>hosted?0:db.prepare("select count(*) n from events where synced=0 and json_extract(payload,'$.type')='sale'").get().n
const pending=()=>hosted?0:db.prepare('select count(*) n from events where synced=0').get().n
async function sync(initial=false){
if(!cloud||busy||(!initial&&!get('ready')))return
busy=true
try{
do{
const rows=db.prepare(desktop?'select payload from events where synced=0 order by rowid limit 1':'select payload from events where synced=0 order by rowid limit 50').all().map(r=>JSON.parse(r.payload))
const {data,error:err}=await cloud.rpc('register_sync',{terminal:device,label:reg,enrolling:initial,batch:rows,after_seq:+get('cursor')||0,waiting:pending()}).abortSignal(AbortSignal.timeout(15000))
if(err){if(err.message.includes('revoked')){set('disabled',1);sessions.clear()}throw err}
db.transaction(()=>{
for(const r of rows)db.prepare('update events set synced=1 where id=?').run(r.id)
for(const {payload:e,seq} of data.changes){
if(db.prepare('insert or ignore into events values(?,?,1)').run(e.id,JSON.stringify(e)).changes)apply(e)
set('cursor',seq)
}
if(desktop)set('cursor',data.cursor)
set('devices',JSON.stringify(data.devices));set('last',Date.now())
})()
if((desktop?!data.more:data.changes.length<200)&&!pending())break
}while(true)
error='';retry=0;next=Date.now()+10000
}catch(e){replay();error=e.message;next=Date.now()+Math.min(300000,2000*2**retry++);if(initial)throw Error('Enrollment failed. Check cloud settings and register ID.')}
finally{busy=false}
}
if(cloud){
 const interval=setInterval(()=>{if(Date.now()>next)void sync()},2000)
 interval.unref()
 if(desktop)db.stopSync=()=>clearInterval(interval)
}
function attempt(){
check(Date.now()>=Number(get('until')||0),'Too many attempts. Please wait and try again.')
}
function failure(){
const n=Number(get('fails')||0)+1;set('fails',n);set('until',Date.now()+(n>=5?30000:300*n));record('failed login',{})
}
function byPin(pin){
attempt()
const u=/^\d{6}$/.test(pin)&&[...staff.values()].find(u=>u.active&&matches(pin,u.hash))
if(!u){failure();throw Error('Incorrect PIN. Please try again.')}
set('fails',0);return u
}
const publicInfo=()=>({reg,enrolled:!!get('ready'),minutes:0,hosted,desktop,dev,sync:busy?'Syncing':error?'Sync error':'Online'})
return async function handle(req,res){
const a=req.params.action,b=req.body,token=req.headers.authorization
try{
if(a==='info')return res.json(publicInfo())
// Stocktake drafts can also change without an event.
if(hosted&&a!=='state')revision=null
check(!get('disabled')&&!revoked.has(device),'Device revoked')
if(hosted&&a==='terminal-sync')return res.json(replicate(b,token))
if(a==='login'){
if(!desktop&&cloud&&b.pin&&get('ready')&&!busy&&Date.now()-Number(get('last')||0)>10000){
await Promise.race([sync(),new Promise(resolve=>setTimeout(resolve,1200))])
check(!get('disabled')&&!revoked.has(device),'Device revoked')
}
attempt()
let u
if(b.pin!==undefined){check(get('ready'),'Sign in by email to enroll this register first.');u=byPin(b.pin)}
else{
if(desktop){
 if(!get('ready')){
  check(b.authorize&&typeof b.password==='string'&&b.password.length>=16,'Sign in online with the shop administrator and authorize this register.')
  await sync(true)
  db.transaction(()=>{set('adminEmail',valid(b.email));set('adminPassword',hash(b.password));enroll()})()
 }else if(b.email!==get('adminEmail')||typeof b.password!=='string'||!matches(b.password,get('adminPassword'))){
  failure();throw Error('Incorrect local administrator email or password.')
 }
}else if(hosted){
 const mac=value=>createHmac('sha256',key).update(value).digest()
 if(typeof b.password!=='string'||!timingSafeEqual(mac(b.password),mac(env.ADMIN_PASSWORD))||b.email!==env.ADMIN_EMAIL){
 failure();throw Error('Incorrect email or password.')
 }
 if(!get('ready'))db.transaction(enroll)()
}else{
check(dev||cloud&&key?.length>=32&&env.ADMIN_ID,'Configure Supabase before signing in.')
if(dev){if(b.email!==sample(key).email||!matches(b.password,get('password'))){failure();throw Error('Incorrect email or password.')}}
else{
const {data,error}=await auth().signInWithPassword({email:b.email,password:b.password})
if(error||data.user?.id!==env.ADMIN_ID){failure();throw Error('Unable to sign in. Check your details and connection.')}
if(!get('ready')){check(!busy,'Enrollment in progress');check(b.authorize,'Authorize this register to continue.');await sync(true);db.transaction(enroll)()}else{await sync();check(!get('disabled')&&!revoked.has(device))}
}
}
u=staff.get('Admin');check(u?.active);set('fails',0)
}
const t=secret()
sessions.set(t,{id:u.id,version:u.updated,online:!b.pin?Date.now():0})
record('login',{},u);return res.json({token:t,name:u.name,role:u.role})
}
if(a==='reset'){
attempt();check(cloud,'Password recovery requires Supabase. Contact the register administrator.')
set('until',Date.now()+5000)
const {error}=await auth().resetPasswordForEmail(valid(b.email),{redirectTo:env.APP_URL})
check(!error,'Could not send reset email.');return res.json({})
}
if(a==='recover'){
check(cloud&&b.password?.length>=10,'Use at least 10 characters.')
const client=auth(),{data,error}=await client.setSession(b.session)
check(!error&&data.user?.id===env.ADMIN_ID)
check(!(await client.updateUser({password:b.password})).error);sessions.clear();return res.json({})
}
const s=sessions.get(token),u=staff.get(s?.id)
check(u?.active&&u.updated===s.version,'Session locked')

const admin=u.role==='ADMIN',own=e=>e.actor===u.id,local=e=>e.register===reg
if(hosted&&a==='pair-terminal'){check(admin&&s.online&&Date.now()-s.online<300000);return res.json(pair(b))}
const list=[...catalog.values()]
const safe=p=>{const copy={...p};if(!admin)delete copy.cost;return copy}
const event=e=>({...e,data:{...e.data,items:e.data.items?.map(safe)}})
if(hosted&&a==='state'){
 revision??=uuid()
 if(b.revision===revision)return res.json({unchanged:true,revision})
}
// Only include logos from the authenticated user's visible receipts.
const receiptLogos=[],indices=new Map()
function historyEntry(e){
 if(e.type==='staff')return {...e,data:{name:e.data.name}}
 const row=event(e)
 const logo=row.data.store?.logo
 if(hosted&&logo&&(e.type==='sale'||e.type==='refund')){
  if(!indices.has(logo))indices.set(logo,receiptLogos.push(logo)-1)
  row.data.store={...row.data.store,logo:undefined,logoIndex:indices.get(logo)}
 }
 return row
}
if(a==='state')return res.json({...publicInfo(),revision,settings,me:{id:u.id,name:u.name,role:u.role},products:list.map(safe),draft:drafts.get(reg+u.id)||{},pendingSales:pendingSales(),held:[...held.values()].filter(e=>local(e)&&(admin||own(e))),customers,history:history.filter(e=>admin||own(e)&&['sale','refund','open','close'].includes(e.type)).map(historyEntry),receiptLogos,pending:pending(),...admin&&{countDraft:JSON.parse(get('countDraft')||'null'),staff:[...staff.values()].map(({id,name,role,active,hash})=>({id,name,role,active,pin:!!hash})),suppliers,error,last:get('last'),devices:JSON.parse(get('devices')||'null')||[...devices.values()],queue:hosted?[]:db.prepare('select id from events where synced=0').all()}})
if(a==='lock'){sessions.delete(token);record('lock',{},u);return res.json({})}
if(a==='sync'){check(admin);await sync();return res.json({})}
if(a==='backup'){check(admin);if(desktop)return res.json({saved:await db.backup()});return res.type('application/octet-stream').send(db.serialize())}
let approval
if(desktop&&!admin&&(a==='refund'||a==='sale'&&(b.discount||b.lines?.some(l=>l.unitDiscount)))){
 approval=byPin(b.approval)
 check(approval.role==='ADMIN','Administrator PIN required')
}
let result
try{result=db.transaction(()=>{
const queued=hosted&&['open','close','deposit','withdraw','customer'].includes(a)&&b.request!==undefined
if(queued){
 check(typeof b.request==='string'&&/^[a-f0-9-]{36}$/.test(b.request)&&Number.isSafeInteger(b.offlineTime)&&b.offlineTime>0)
 if(a==='deposit'||a==='withdraw')check(admin)
 const prior=db.prepare('select payload from events where id=?').get(b.request)
 if(prior){
  const e=JSON.parse(prior.payload)
  check(own(e)&&local(e)&&e.type===a)
  return e
 }
 if(a!=='customer'){
  const last=history.findLast(e=>own(e)&&local(e)&&['open','close'].includes(e.type))
  check((last?.id??null)===b.shiftId,'Shift changed on another device. Review pending entries.')
 }
}
const write=(type,data,id)=>queued?record(type,{...data,offlineTime:b.offlineTime},u,b.request):record(type,data,u,id)
const draft=()=>({lines:b.lines.map(l=>{const p=l.manual===true?manualItem(l):catalog.get(l.id);check(p)
 const unitDiscount=number(l.unitDiscount??0)
 check(unitDiscount===money(unitDiscount)&&(!unitDiscount||unitDiscount<p.price),'Check item discount')
 return {...(p.manual?p:{}),id:l.id,count:number(l.count,0.001),...(unitDiscount?{unitDiscount}:{})}}),customer:String(b.customer||''),customerId:b.customerId||'',discount:number(b.discount||0)})
if(a==='draft'||a==='hold'){
const v=draft()
if(a==='draft'&&hosted){
 const k='draftRow:'+u.id,old=get(k)
 if(old)db.prepare('delete from events where id=?').run(old)
 const e=write(a,v)
 set(k,e.id)
 return e
}
if(a==='draft')db.prepare("delete from events where json_extract(payload,'$.type')='draft' and json_extract(payload,'$.actor')=?").run(u.id)
return write(a,v)
}
if(a==='resume'){check(!drafts.get(reg+u.id)?.lines?.length,'Hold the open bill first');const h=held.get(b.id);check(h&&own(h)&&local(h));return write(a,{...h.data,holdId:b.id})}
if(a==='customer')return write(a,{name:valid(b.name),phone:String(b.phone||'')})
if(a==='deposit'||a==='withdraw'){
check(admin)
check(history.findLast(e=>own(e)&&local(e)&&['open','close'].includes(e.type))?.type==='open','Open a shift first')
const reason=valid(b.reason||b.name),amount=number(b.amount,0.01)
check(reason.length<=160&&amount===money(amount),'Check reason and amount')
return write(a,{amount,reason,name:reason})
}
if(a==='open'||a==='close'){
const last=history.findLast(e=>own(e)&&local(e)&&['open','close'].includes(e.type))
check((last?.type==='open')===(a==='close'),'Check shift status')
const expected=(last?.data.amount||0)+history.slice(history.indexOf(last)+1).filter(e=>own(e)&&local(e)).reduce((n,e)=>n+(['sale','refund'].includes(e.type)?(e.type==='sale'?1:-1)*e.data.cash:e.type==='deposit'?e.data.amount:['withdraw','expense'].includes(e.type)?-e.data.amount:0),0)
check(number(b.amount)===money(b.amount),'Use at most two decimal places');return write(a,{amount:b.amount,expected:money(expected)})
}
if(a==='sale'||a==='refund'){
check(/^[a-f0-9-]{36}$/.test(b.request))
const prior=db.prepare('select payload from events where id=?').get(b.request)
if(prior){const e=JSON.parse(prior.payload);check(own(e)&&e.type===a);return event(e)}
const shift=history.findLast(e=>own(e)&&local(e)&&['open','close'].includes(e.type))
if(a==='sale'){
 check(shift?.type==='open','Open a shift before selling')
 check(!b.shiftId||b.shiftId===shift.id,'This bill belongs to another shift. Check My shift.')
}
const approved=approval?.name||u.name
if(a==='refund'){
const original=history.find(e=>e.type==='sale'&&e.id===b.id&&(admin||own(e)))
check(original&&local(original),'Return at the original register')
const source=original.data,previous=history.filter(e=>e.type==='refund'&&e.data.original===b.id)
const remaining=p=>quantity(p.count-previous.reduce((n,e)=>n+(e.data.items.find(l=>l.id===p.id)?.count||0),0))
const items=[]
for(const p of source.items){
 const left=remaining(p),count=quantity(number(b.counts?b.counts[p.id]??0:left))
 if(!count)continue
 check(count<=left&&(p.unit!=='Each'||Number.isInteger(count)),'Invalid return quantity')
 const value=q=>p.wholeRupees?rupees(p.price,q):money(q*p.price)
 const sum=value(left)-value(quantity(left-count))
 items.push({...p,count,sum:money(sum)})
}
check(items.length,'Nothing to return')
const subtotal=money(items.reduce((n,p)=>n+p.sum,0))
const returned=key=>money(previous.reduce((n,e)=>n+e.data[key],0))
const allocate=source.items.every(p=>p.wholeRupees)&&Number.isInteger(source.total)?Math.round:money
const total=money(source.total-returned('total')-allocate((source.subtotal-returned('subtotal')-subtotal)*source.total/source.subtotal))
const cash=source.method==='Credit'?money(Math.max(0,total-money(source.credit-returned('credit')))):money(source.cash-returned('cash')-money((source.total-returned('total')-total)*source.cash/source.total))
return event(write(a,{invoice:source.invoice,method:source.method,original:b.id,customerId:source.customerId||'',credit:source.method==='Credit'?money(total-cash):0,items,subtotal,total,discount:money(subtotal-total),cash,damaged:!!b.damaged,reason:valid(b.reason),approved},b.request))
}
const {lines,customer,customerId,discount}=draft();check(discount===money(discount),'Use at most two decimal places')
check(lines.length&&new Set(lines.map(l=>l.id)).size===lines.length,'Invalid cart')
// Unmarked sales include older offline queues and Windows registers.
const whole=!desktop&&b.wholeRupees===true
const items=lines.map(line=>{
const {id,count,unitDiscount=0}=line
const p=line.manual?line:catalog.get(id);check(!p.disabled&&quantity(count)===count&&(p.unit!=='Each'||Number.isInteger(count)),'Invalid quantity')
const {name,si,category,unit,mrp,cost}=p,price=money(p.price-unitDiscount)
return {...(p.manual?{manual:true}:{}),id,name,si,category,unit,price,mrp,cost,count,sum:whole?rupees(price,count):money(price*count),...(whole?{wholeRupees:true}:{}),...(unitDiscount?{unitDiscount,originalPrice:p.price}:{})}
})
const sum=f=>money(items.reduce((n,p)=>n+f(p),0))
const subtotal=sum(p=>p.sum),total=money(subtotal-discount),savings=money(sum(p=>whole?rupees(p.mrp,p.count):money(p.mrp*p.count))-total)
check(total>0&&total===b.total,'Check prices and discount')
const method=b.method;check(['Cash','Credit','QR','Card','Bank Transfer'].includes(method))
const account=customers.find(c=>c.id===customerId)
if(method==='Credit')check(account&&account.name===customer,'Choose a saved customer for credit')
const cash=method==='Cash'?total:method==='Credit'?money(number(b.received)):0
const credit=method==='Credit'?money(total-cash):0
if(method==='Credit')check(credit>0&&cash===b.received,'Enter a payment below the total, or select Cash')
const received=cash?money(number(b.received)):0
check(cash<=total&&received>=cash,'Insufficient payment')
const seq=Number(get('seq')||0)+1;set('seq',seq)
const {name,address,phone,footer,email,logo}=settings
if(b.offlineTime!==undefined)check(Number.isSafeInteger(b.offlineTime)&&b.offlineTime>0,'Invalid offline sale time')
const offlineRef=b.offlineTime?'OFF-'+b.request.replaceAll('-','').slice(0,12).toUpperCase():undefined
return event(write(a,{offlineRef,offlineTime:b.offlineTime,shiftId:shift.id,items,customer,customerId,credit,discount,approved,subtotal,total,savings,method,cash,received,change:money(received-cash),invoice:reg.replaceAll('-','')+'-'+String(seq).padStart(6,'0'),store:{name,address,phone,footer,email,logo}},b.request))
}
check(admin)
if(a==='product-photos'){
 check(hosted&&s.online&&Date.now()-s.online<300000,'Fresh administrator login required')
 check(Array.isArray(b.photos)&&b.photos.length>0&&b.photos.length<=50,'Send 1–50 photos')
 let added=0
 for(const row of b.photos){
  const p=catalog.get(row.id)
  if(!p||p.image||p.updated!==row.updated||p.barcode!==row.barcode)continue
  check(typeof row.image==='string'&&row.image.length<=1024)
  const url=new URL(row.image)
  check(url.protocol==='https:'&&!url.username&&!url.password&&!url.port&&['159.bpos.cloud','i0.wp.com','cdn.lakpura.com','cargillsonline.com','www.themealdb.com','onlinekade.lk','kithsaa.lk','images.openfoodfacts.org','upload.wikimedia.org'].includes(url.hostname),'Invalid photo source')
  const {updated,...product}=p
  write('product',{...product,image:row.image})
  added++
 }
 return {added}
}
if(a==='replace-catalog'){
 check(hosted&&s.online&&Date.now()-s.online<300000&&!get('catalogMigrated'),'Requires fresh administrator sign-in and unused migration')
 check(!get('countDraft')||get('countDraft')==='null','Finish inventory count first')
 check(b.confirm==='REPLACE PRODUCTS'&&Array.isArray(b.previous)&&b.previous.length===list.length&&list.every((p,i)=>p.id===b.previous[i].id&&p.qty===b.previous[i].qty&&p.updated===b.previous[i].updated),'Inventory changed')
 check(Array.isArray(b.products)&&b.products.length>0&&b.products.length<=1000)
 const seen=new Set()
 const products=b.products.map(p=>{
  const barcode=valid(p.barcode)
  check(!seen.has(barcode)&&['Each','kg','L'].includes(p.unit)&&number(p.mrp)>=number(p.price,.01)&&typeof p.disabled==='boolean','Check replacement rows')
  seen.add(barcode)
  return {id:uuid(),barcode,name:valid(p.name),si:valid(p.si),category:valid(p.category),unit:p.unit,price:money(p.price),mrp:money(p.mrp),qty:quantity(number(p.qty)),min:quantity(number(p.min)),cost:money(number(p.cost)),disabled:p.disabled,aliases:'',image:''}
 })
 check(Buffer.byteLength(JSON.stringify(products))<1500000)
 const event=write('catalog-reset',{products})
 set('catalogMigrated',event.id)
 return {count:products.length}
}
if(a==='stocktake'){
const current=JSON.parse(get('countDraft')||'null')
if(!current){
check(b.start,'Count already closed')
const snapshot=list.filter(p=>!b.category||p.category===b.category).map(p=>({id:p.id,name:p.name,qty:p.qty,cost:p.cost,unit:p.unit,barcode:p.barcode}))
check(snapshot.length,'No products in category')
set('countDraft',JSON.stringify({id:uuid(),snapshot,counts:{}}))
return {}
}
check(current.id===b.id,'Refresh count first')
if(b.cancel){set('countDraft','null');return write('count cancelled',{id:b.id})}
const rows=[]
for(const p of current.snapshot){
const count=b.counts[p.id]
if(count==null||count==='')continue
number(count);check(p.unit!=='Each'||Number.isInteger(count),'Use whole numbers for packaged goods')
const delta=quantity(count-p.qty)
rows.push({...p,count,delta,value:money(delta*p.cost)})
}
if(!b.approve){set('countDraft',JSON.stringify({...current,counts:b.counts}));return {}}
check(rows.length,'Enter counted quantities first')
set('countDraft','null')
return write(a,{rows,reason:valid(b.reason)},current.id)
}
if(a==='staff'||a==='revoke'){
check(dev||Date.now()-s.online<900000&&(desktop||hosted||Date.now()-Number(get('last'))<30000),'Sign in online with admin email first.')
if(a==='revoke'){check(!desktop,'Revoke a Windows register from the online POS.');check(b.device!==device);return write(a,{device:valid(b.device)})}
const old=staff.get(b.id)
if(b.pin)check(/^\d{6}$/.test(b.pin)&&![...staff.values()].some(p=>p.id!==b.id&&matches(b.pin,p.hash)),'Choose a unique six-digit PIN')
const h=b.pin?hash(b.pin):old?.hash
check(h,'Set a PIN first')
write(a,{id:old?.id||uuid(),name:valid(b.name),role:old?.role||'USER',active:old?.role==='ADMIN'||!!b.active,hash:h})
if(old?.id===u.id)s.version=staff.get(u.id).updated
return {}
}
if(a==='transfer'){check(held.has(b.id)&&staff.get(b.target)?.active);return write(a,{holdId:b.id,target:b.target})}
if(a==='settings'){const {address,phone,email,footer,logo}=b;return write(a,{name:valid(b.name),address,phone,email,footer,logo,minutes:0})}
if(a==='supplier')return write(a,{name:valid(b.name),phone:b.phone,email:b.email,address:b.address,contact:b.contact})
if(a==='expense')return write(a,{name:valid(b.name),amount:number(b.amount,0.01)})
const p=catalog.get(b.id)
if(a==='product'){
if(b.id)check(p&&(!b.updated||p.updated===b.updated),'This product changed. Reopen it before saving.')
const {name,si,category,barcode,unit,aliases,image,disabled}=b
const variation=validateVariation(b.id,valid(barcode),b.variation??p?.variation)
check(['Each','kg','L'].includes(unit)&&number(b.mrp)>=number(b.price,.01),'Check MRP and unit')
return write(a,{id:p?.id||uuid(),name:valid(name),si:valid(si),category:valid(category),barcode:valid(barcode),variation,aliases,image,unit,disabled,price:money(b.price),mrp:money(b.mrp),cost:money(number(b.cost)),qty:p?.qty??number(b.qty),min:number(b.min)})
}
if(['purchase','count','adjust'].includes(a)){
check(p)
const delta=quantity(number(b.amount,a==='adjust'?-1e7:0)-(a==='count'?p.qty:0))
if(a==='purchase'){
check(delta>0&&valid(b.supplier))
const total=money(delta*number(b.cost)),paid=number(b.paid||0)
check(paid<=total,'Payment exceeds purchase amount')
return write(a,{id:p.id,name:p.name,delta,before:p.qty,cost:b.cost,supplier:b.supplier,reason:valid(b.reason),batch:b.batch,expiry:b.expiry,paid,total,balance:money(total-paid)})
}
return write(a,{id:p.id,name:p.name,delta,before:p.qty,cost:a==='purchase'?number(b.cost):p.cost,supplier:b.supplier,reason:valid(b.reason)})
}
throw Error('Unknown action')
})()
}catch(e){if(hosted||desktop)replay();throw e}
res.json(result)
}catch(e){if(e.code?.startsWith('SQLITE'))replay();res.status(400).json({error:e.message})}
}
}

