import {sample} from './demo.js'
import express from 'express'
import SQLite from 'better-sqlite3'
import {createClient} from '@supabase/supabase-js'
import {randomUUID as uuid,randomBytes,scryptSync,timingSafeEqual,createHmac,createCipheriv,createDecipheriv} from 'node:crypto'
import fs from 'node:fs'
import {seed} from './seed.js'
const env=process.env,dir=env.DATA_DIR||'data',reg=env.REGISTER||'REG-01',dev=env.LOCAL_DEMO==='yes'
fs.mkdirSync(dir,{recursive:true,mode:0o700})
checkMode()
function checkMode(){
 const mode=dev?'development':'production'
 if(!fs.existsSync(dir+'/mode'))fs.writeFileSync(dir+'/mode',mode)
 if(fs.readFileSync(dir+'/mode','utf8')!==mode)throw Error('Choose a separate DATA_DIR for production')
}
const file=dir+'/register.sqlite', db=new SQLite(file)
db.pragma('journal_mode = WAL');db.pragma('synchronous = FULL')
db.exec('create table if not exists events(id text primary key, payload text, synced integer default 0);create table if not exists meta(k text primary key,v text)')
const get=k=>db.prepare('select v from meta where k=?').get(k)?.v,set=(k,v)=>db.prepare('insert or replace into meta values(?,?)').run(k,String(v))
const secret=()=>randomBytes(32).toString('hex')
if(!get('device'))set('device',uuid())
const device=get('device')
if(!/^REG-[0-9]{2,6}$/.test(reg)||get('register')&&get('register')!==reg)throw Error('Use a permanent unique REG-01 style register ID')
set('register',reg)
if(dev&&!fs.existsSync(dir+'/key'))fs.writeFileSync(dir+'/key',secret(),{mode:0o600})
const key=dev?fs.readFileSync(dir+'/key','utf8'):env.PIN_KEY
const options={auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}}
const cloud=!dev&&env.SUPABASE_URL&&createClient(env.SUPABASE_URL,env.SERVICE_KEY,options)
const auth=()=>createClient(env.SUPABASE_URL,env.PUBLIC_KEY,options).auth
const check=(v,msg='Access denied')=>{if(!v)throw Error(msg)}
const money=n=>Math.round((n+Number.EPSILON)*100)/100,quantity=n=>Math.round(n*1000)/1000
const number=(v,min=0)=>{check(typeof v==='number'&&Number.isFinite(v)&&v>=min&&v<1e8,'Invalid amount');return v}
const valid=v=>{check(typeof v==='string'&&v.trim(),'Missing value');return v.trim()}
const digest=(pin,salt)=>scryptSync(createHmac('sha256',key).update(pin).digest(),salt,32)
function protect(text){
if(!text)return text
const iv=randomBytes(12),cipher=createCipheriv('aes-256-gcm',createHmac('sha256',key).update('staff').digest(),iv)
return Buffer.concat([iv,cipher.update(text),cipher.final(),cipher.getAuthTag()]).toString('base64')
}
function unprotect(text){
if(!text)return text
const data=Buffer.from(text,'base64'),cipher=createDecipheriv('aes-256-gcm',createHmac('sha256',key).update('staff').digest(),data.subarray(0,12))
cipher.setAuthTag(data.subarray(-16))
return Buffer.concat([cipher.update(data.subarray(12,-16)),cipher.final()]).toString()
}
const hash=pin=>{const salt=secret();return protect(salt+digest(pin,salt).toString('hex'))}
const matches=(pin,encrypted)=>{const h=unprotect(encrypted);return h&&timingSafeEqual(digest(pin,h.slice(0,64)),Buffer.from(h.slice(64),'hex'))}
const sessions=new Map()
let catalog,staff,history,settings,drafts,held,customers,suppliers,devices,revoked
function apply(e){
const {type,data:d,actor,id,register}=e
const move=(p,n)=>p.qty=quantity(p.qty+n)
if(type==='product'){
const old=catalog.get(d.id)
if(!old||old.updated<=e.time)catalog.set(d.id,{...d,updated:e.time,qty:old?.qty??d.qty})
}
if(type==='staff'&&!(staff.get(d.id)?.updated>e.time))staff.set(d.id,{...d,updated:e.time})
if(type==='settings'&&!(settings.updated>e.time))settings={...d,updated:e.time}
if(type==='draft'||type==='hold'||type==='resume'||type==='sale')drafts.set(register+actor,type==='draft'||type==='resume'?d:{})
if(type==='hold')held.set(id,e)
if(type==='resume')held.delete(d.holdId)
if(type==='transfer'&&held.has(d.holdId))held.set(d.holdId,{...held.get(d.holdId),actor:d.target})
if(type==='stocktake')for(const row of d.rows)move(catalog.get(row.id),row.delta)
if(type==='sale'||type==='refund'&&!d.damaged)for(const p of d.items)move(catalog.get(p.id),p.count*(type==='sale'?-1:1))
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
catalog=new Map();staff=new Map();history=[];drafts=new Map();held=new Map();customers=[];suppliers=[];devices=new Map();revoked=new Set()
settings={name:'SN Super Mart',address:'',phone:'',email:'',footer:'Thanks for shopping with us!',minutes:5}
for(const row of db.prepare('select payload from events order by rowid').iterate())apply(JSON.parse(row.payload))
}
replay()
function record(type,data,user={id:'system',name:'System'},id=uuid()){
const e={id,type,data,actor:user.id,name:user.name,time:Date.now(),register:reg,device}
db.prepare('insert into events values(?,?,?)').run(id,JSON.stringify(e),type==='draft'?1:0)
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
const pendingSales=()=>db.prepare("select count(*) n from events where synced=0 and json_extract(payload,'$.type')='sale'").get().n
const pending=()=>db.prepare('select count(*) n from events where synced=0').get().n
async function sync(initial=false){
if(!cloud||busy||(!initial&&!get('ready')))return
busy=true
try{
do{
const rows=db.prepare('select payload from events where synced=0 order by rowid limit 50').all().map(r=>JSON.parse(r.payload))
const {data,error:err}=await cloud.rpc('register_sync',{terminal:device,label:reg,enrolling:initial,batch:rows,after_seq:+get('cursor')||0,waiting:pending()}).abortSignal(AbortSignal.timeout(15000))
if(err){if(err.message.includes('revoked')){set('disabled',1);sessions.clear()}throw err}
db.transaction(()=>{
for(const r of rows)db.prepare('update events set synced=1 where id=?').run(r.id)
for(const {payload:e,seq} of data.changes){
if(db.prepare('insert or ignore into events values(?,?,1)').run(e.id,JSON.stringify(e)).changes)apply(e)
set('cursor',seq)
}
set('devices',JSON.stringify(data.devices));set('last',Date.now())
})()
if(data.changes.length<200&&!pending())break
}while(true)
error='';retry=0;next=Date.now()+10000
}catch(e){replay();error=e.message;next=Date.now()+Math.min(300000,2000*2**retry++);if(initial)throw Error('Enrollment failed. Check cloud settings and register ID.')}
finally{busy=false}
}
setInterval(()=>{if(Date.now()>next)void sync()},2000).unref()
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
const app=express()
app.use(express.json({limit:'4mb'}))
app.use('/api',(req,res,next)=>{res.set('Cache-Control','no-store');if(!req.is('application/json')||req.headers['sec-fetch-site']==='cross-site')return res.sendStatus(403);next()})
const publicInfo=()=>({reg,enrolled:!!get('ready'),background:settings.background,minutes:settings.minutes,dev,sync:busy?'Syncing':error?'Sync error':'Online'})
app.post('/api/:action',async(req,res)=>{
const a=req.params.action,b=req.body,token=req.headers.authorization
try{
if(a==='info')return res.json(publicInfo())
check(!get('disabled')&&!revoked.has(device),'Device revoked')
if(a==='login'){
if(!dev&&b.pin&&get('ready')&&!busy&&Date.now()-Number(get('last')||0)>10000){
await Promise.race([sync(),new Promise(resolve=>setTimeout(resolve,1200))])
check(!get('disabled')&&!revoked.has(device),'Device revoked')
}
attempt()
let u
if(b.pin!==undefined){check(get('ready'),'Sign in by email to enroll this register first.');u=byPin(b.pin)}
else{
check(dev||cloud&&key?.length>=32&&env.ADMIN_ID,'Configure Supabase before signing in.')
if(dev){if(b.email!==sample(key).email||!matches(b.password,get('password'))){failure();throw Error('Incorrect email or password.')}}
else{
const {data,error}=await auth().signInWithPassword({email:b.email,password:b.password})
if(error||data.user?.id!==env.ADMIN_ID){failure();throw Error('Unable to sign in. Check your details and connection.')}
if(!get('ready')){check(!busy,'Enrollment in progress');check(b.authorize,'Authorize this register to continue.');await sync(true);db.transaction(enroll)()}else{await sync();check(!get('disabled')&&!revoked.has(device))}
}
u=staff.get('Admin');check(u?.active);set('fails',0)
}
const t=secret()
sessions.set(t,{id:u.id,version:u.updated,last:Date.now(),online:!b.pin?Date.now():0})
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
check(u?.active&&u.updated===s.version&&(!settings.minutes||Date.now()-s.last<settings.minutes*60000),'Session locked')
if(a!=='state'||b.active)s.last=Date.now()
const admin=u.role==='ADMIN',own=e=>e.actor===u.id,local=e=>e.register===reg
const list=[...catalog.values()]
const safe=p=>{const copy={...p};if(!admin)delete copy.cost;return copy}
const event=e=>({...e,data:{...e.data,items:e.data.items?.map(safe)}})
if(a==='state')return res.json({...publicInfo(),settings,me:{id:u.id,name:u.name,role:u.role},products:list.map(safe),draft:drafts.get(reg+u.id)||{},pendingSales:pendingSales(),held:[...held.values()].filter(e=>local(e)&&(admin||own(e))),customers,history:history.filter(e=>admin||own(e)&&['sale','refund','open','close'].includes(e.type)).map(e=>e.type==='staff'?{...e,data:{name:e.data.name}}:event(e)),pending:pending(),...admin&&{countDraft:JSON.parse(get('countDraft')||'null'),staff:[...staff.values()].map(({id,name,role,active,hash})=>({id,name,role,active,pin:!!hash})),suppliers,error,last:get('last'),devices:JSON.parse(get('devices')||'null')||[...devices.values()],queue:db.prepare('select id from events where synced=0').all()}})
if(a==='lock'){sessions.delete(token);record('lock',{},u);return res.json({})}
if(a==='sync'){check(admin);await sync();return res.json({})}
if(a==='backup'){check(admin);return res.type('application/octet-stream').send(db.serialize())}
let approval
if(!admin&&(a==='refund'||a==='sale'&&b.discount)){
 approval=byPin(b.approval)
 check(approval.role==='ADMIN','Administrator PIN required')
}
const result=db.transaction(()=>{
const write=(type,data,id)=>record(type,data,u,id)
const draft=()=>({lines:b.lines.map(l=>{check(catalog.has(l.id));return {id:l.id,count:number(l.count,0.001)}}),customer:String(b.customer||''),customerId:b.customerId||'',discount:number(b.discount||0)})
if(a==='draft'||a==='hold'){
const v=draft()
if(a==='draft')db.prepare("delete from events where json_extract(payload,'$.type')='draft' and json_extract(payload,'$.actor')=?").run(u.id)
return write(a,v)
}
if(a==='resume'){check(!drafts.get(reg+u.id)?.lines?.length,'Hold the open bill first');const h=held.get(b.id);check(h&&own(h)&&local(h));return write(a,{...h.data,holdId:b.id})}
if(a==='customer')return write(a,{name:valid(b.name),phone:String(b.phone||'')})
if(a==='deposit'||a==='withdraw'){
check(admin)
check(history.findLast(e=>own(e)&&local(e)&&['open','close'].includes(e.type))?.type==='open','Open a shift first')
return write(a,{amount:number(b.amount,0.01),name:valid(b.name)})
}
if(a==='open'||a==='close'){
const last=history.findLast(e=>own(e)&&local(e)&&['open','close'].includes(e.type))
check((last?.type==='open')===(a==='close'),'Check shift status')
const expected=(last?.data.amount||0)+history.slice(history.indexOf(last)+1).filter(e=>own(e)&&local(e)).reduce((n,e)=>n+(['sale','refund'].includes(e.type)?(e.type==='sale'?1:-1)*e.data.cash:e.type==='deposit'?e.data.amount:['withdraw','expense'].includes(e.type)?-e.data.amount:0),0)
return write(a,{amount:number(b.amount),expected:money(expected)})
}
if(a==='sale'||a==='refund'){
check(/^[a-f0-9-]{36}$/.test(b.request))
const prior=db.prepare('select payload from events where id=?').get(b.request)
if(prior){const e=JSON.parse(prior.payload);check(own(e)&&e.type===a);return event(e)}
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
 const sum=money(left*p.price)-money((left-count)*p.price)
 items.push({...p,count,sum:money(sum)})
}
check(items.length,'Nothing to return')
const subtotal=money(items.reduce((n,p)=>n+p.sum,0))
const returned=key=>money(previous.reduce((n,e)=>n+e.data[key],0))
const total=money(source.total-returned('total')-money((source.subtotal-returned('subtotal')-subtotal)*source.total/source.subtotal))
const cash=source.method==='Credit'?money(Math.max(0,total-money(source.credit-returned('credit')))):money(source.cash-returned('cash')-money((source.total-returned('total')-total)*source.cash/source.total))
return event(write(a,{invoice:source.invoice,method:source.method,original:b.id,customerId:source.customerId||'',credit:source.method==='Credit'?money(total-cash):0,items,subtotal,total,discount:money(subtotal-total),cash,damaged:!!b.damaged,reason:valid(b.reason),approved},b.request))
}
const {lines,customer,customerId,discount}=draft();check(discount===money(discount),'Use at most two decimal places')
check(lines.length&&new Set(lines.map(l=>l.id)).size===lines.length,'Invalid cart')
const items=lines.map(({id,count})=>{
const p=catalog.get(id);check(!p.disabled&&quantity(count)===count&&(p.unit!=='Each'||Number.isInteger(count)),'Invalid quantity')
const {name,si,category,unit,price,mrp,cost}=p
return {id,name,si,category,unit,price,mrp,cost,count,sum:money(price*count)}
})
const sum=f=>money(items.reduce((n,p)=>n+f(p),0))
const subtotal=sum(p=>p.sum),total=money(subtotal-discount),savings=money(sum(p=>money(p.mrp*p.count))-total)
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
return event(write(a,{items,customer,customerId,credit,discount,approved,subtotal,total,savings,method,cash,received,change:money(received-cash),invoice:reg.replaceAll('-','')+'-'+String(seq).padStart(6,'0'),store:{name,address,phone,footer,email,logo}},b.request))
}
check(admin)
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
check(dev||Date.now()-s.online<900000&&Date.now()-Number(get('last'))<30000,'Sign in online with admin email first.')
if(a==='revoke'){check(b.device!==device);return write(a,{device:valid(b.device)})}
const old=staff.get(b.id)
if(b.pin)check(/^\d{6}$/.test(b.pin)&&![...staff.values()].some(p=>p.id!==b.id&&matches(b.pin,p.hash)),'Choose a unique six-digit PIN')
const h=b.pin?hash(b.pin):old?.hash
check(h,'Set a PIN first')
write(a,{id:old?.id||uuid(),name:valid(b.name),role:old?.role||'USER',active:old?.role==='ADMIN'||!!b.active,hash:h})
if(old?.id===u.id)s.version=staff.get(u.id).updated
return {}
}
if(a==='transfer'){check(held.has(b.id)&&staff.get(b.target)?.active);return write(a,{holdId:b.id,target:b.target})}
if(a==='settings'){const {address,phone,email,footer,logo,background}=b;return write(a,{name:valid(b.name),address,phone,email,footer,logo,background,minutes:number(b.minutes)})}
if(a==='supplier')return write(a,{name:valid(b.name),phone:b.phone,email:b.email,address:b.address,contact:b.contact})
if(a==='expense')return write(a,{name:valid(b.name),amount:number(b.amount,0.01)})
const p=catalog.get(b.id)
if(a==='product'){
const {name,si,category,barcode,unit,aliases,image,disabled}=b
valid(barcode);check(!list.some(v=>v.id!==b.id&&v.barcode===barcode.trim()),'Barcode already used')
check(['Each','kg','L'].includes(unit)&&number(b.mrp)>=number(b.price,.01),'Check MRP and unit')
return write(a,{id:p?.id||uuid(),name:valid(name),si:valid(si),category:valid(category),barcode:valid(barcode),aliases,image,unit,disabled,price:money(b.price),mrp:money(b.mrp),cost:money(number(b.cost)),qty:p?.qty??number(b.qty),min:number(b.min)})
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
res.json(result)
}catch(e){if(e.code?.startsWith('SQLITE'))replay();res.status(400).json({error:e.message})}
})
app.use(express.static('dist'))
app.listen(env.PORT||3000,env.HOST||'127.0.0.1',()=>console.log('Register running',reg))
