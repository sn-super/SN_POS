import {pinRanks,readPins} from './quick-pins'
import {Dash,People,ShiftPanel,SearchBox} from './Dashboard'
import {rank,personMatch} from './search'
import {Products,ProductEditor} from './Products'
import {readProducts,billName} from './product-csv.js'
import {rupees,prepare,updateCatalog,forgetKey,unlock,offlineStatus,pending,queueAction,acknowledge,display,localDraft,saveLocalDraft,clearLocalDraft} from './offline'
import {choosePrinter,printUsb} from './printer'
/// <reference types="vite/client" />
import React,{useState as state,useEffect as effect,useRef} from 'react'
import {createRoot} from 'react-dom/client'
import {Pin,ShoppingBasket,Monitor,Mail,Grip,Eye,EyeOff,ArrowRight,Lock,LockKeyhole,Delete,ShoppingCart,PauseCircle,History,Users,Clock,LayoutDashboard,Package,Truck,ChartColumn,Settings,Cloud,ShieldCheck,Search,ScanLine,Plus,Minus,Trash2,UserPlus,ShoppingBag,X,Printer,Wifi,ChevronRight,Languages,Keyboard,Wallet,ReceiptText} from 'lucide-react'
import barcode from 'jsbarcode'
import '@fontsource-variable/manrope'
import '@fontsource/noto-sans-sinhala/400.css'
import '@fontsource/noto-sans-sinhala/700.css'
import './style.css'
import './workspace.css'
import './settings.css'
import './theme.css'
import {Alpine} from './Alpine'
const desktop=(window as any).snDesktop
try{localStorage.removeItem('sn.publicWallpaper')}catch{}
let promptInstall:any=null
let shell='Preparing offline app…',catalog=''
const notifySetup=()=>window.dispatchEvent(new Event('pos-setup'))
function catalogStatus(value){if(catalog!==value){catalog=value;notifySetup()}}
if(!desktop){
 const refreshPrint=location.pathname==='/web-print/'||location.pathname==='/web-print'
 if(refreshPrint){
  localStorage.snRoute='system'
  history.replaceState(history.state,'','/'+location.search+location.hash)
 }
 window.addEventListener('beforeinstallprompt',event=>{event.preventDefault();promptInstall=event;notifySetup()})
 window.addEventListener('appinstalled',()=>{promptInstall=null;notifySetup()})
 if('serviceWorker'in navigator){
  async function checkShell(){
   const reg=await navigator.serviceWorker.ready
   const channel=new MessageChannel()
   channel.port1.onmessage=e=>{shell=e.data?'App saved on device':'Reconnect and reload to finish setup';notifySetup();channel.port1.close()}
   reg.active?.postMessage('offline-check',[channel.port2])
  }
  navigator.serviceWorker.addEventListener('controllerchange',checkShell)
  navigator.serviceWorker.register('/sw.js',{updateViaCache:'none'}).then(reg=>{
   if(refreshPrint&&reg.active)void reg.update().catch(()=>{})
   return checkShell()
  }).catch(()=>{shell='Offline setup failed. Reopen online.';notifySetup()})
 }else shell='Offline setup requires a secure browser'
}
function InstallApp(){
 const [,tick]=state(0),[help,showHelp]=state(false)
 effect(()=>{const update=()=>tick(v=>v+1);window.addEventListener('pos-setup',update);update();return()=>window.removeEventListener('pos-setup',update)},[])
 if(desktop)return null
 const installed=window.matchMedia('(display-mode: standalone)').matches
 async function install(){
  navigator.storage?.persist?.().catch(()=>{})
  const event=promptInstall
  if(!event){showHelp(!help);return}
  promptInstall=null
  try{await event.prompt();await event.userChoice}catch{showHelp(true)}
  notifySetup()
 }
 return <div className="install-pos">
  {!installed&&<button type="button" onClick={install}>Install POS</button>}
  <span role="status">{shell}{catalog?' · '+catalog:''}</span>
  {help&&<small>{/Android/i.test(navigator.userAgent)?'In Chrome, tap ⋮ → Add to Home screen → Install.':'Use the install icon in the Chrome or Edge address bar when available.'}</small>}
 </div>
}

let token='',write=Promise.resolve<any>(null)
const recovery=Object.fromEntries(new URLSearchParams(location.hash.slice(1)))
if(recovery.type==='recovery')history.replaceState({},'','/')
let current:any=null,localLogin=false,loading:any=null
class ConnectionError extends Error{}
let manualOffline=false,retryAfter=0
const queuedActions=['sale','open','close','customer','deposit','withdraw']
const synced=(v,row)=>row.event.type==='customer'?v.customers.some(c=>c.id===row.event.id):v.history.some(e=>e.id===row.event.id&&e.actor===v.me.id&&e.type===row.event.type)
async function confirmSaved(v,rows){
 for(const row of rows)if(synced(v,row))await acknowledge(v,row.event.id)
}
let cacheSession=''
async function localWrite(v,a,b,session){
 if(token!==session)throw Error('Session locked')
 const rows=await pending(v)
 const view=display(v,rows,true)
 const blocked=localLogin||manualOffline||!navigator.onLine||Date.now()<retryAfter
 const request=b.request||crypto.randomUUID()
 const existing=rows.find(r=>r.payload.request===request)
 if(existing)return existing.event
 const event=await queueAction(view,a,{...b,request})
 if(blocked||rows.length||session!==token)return event
 const payload=a==='sale'?b:{...event.data,request,offlineTime:event.time}
 try{
  // Keep the normal invoice number for a successful online checkout.
  return await remote(a,payload,session)
 }catch(e){
  if(e instanceof ConnectionError){
   retryAfter=Date.now()+5000
   return event
  }
  // Explicit rejection before a sale was confirmed. Keep the cart for correction.
  if(a==='sale')await saveLocalDraft(v,{lines:b.lines,customer:b.customer,customerId:b.customerId,discount:b.discount})
  await acknowledge(v,request)
  throw e
 }
}

window.addEventListener('online',()=>{retryAfter=0})
const unavailable='No connection. Sales can continue offline. Other changes need internet.'
async function remote(a,b:any={},session=token){
 if(a!=='lock'&&a!=='info'&&manualOffline)throw new ConnectionError(unavailable)
 const controller=new AbortController()
 const timer=setTimeout(()=>controller.abort(),a==='draft'?1800:a==='state'?25000:12000)
 let r,v
 try{
  r=await fetch('/api/'+a,{method:'POST',headers:{'Content-Type':'application/json',Authorization:session},body:JSON.stringify(b),signal:controller.signal})
  if(r.ok&&a==='backup')return r.blob()
  v=await r.json()
  if(a==='state'&&Array.isArray(v?.receiptLogos)){
   for(const row of v.history||[]){
    if(row.data?.offlineTime&&row.data.offlineTime<=row.time+60000){
     row.syncedAt=row.time
     row.time=row.data.offlineTime
    }
    const store=row.data?.store
    if(Number.isInteger(store?.logoIndex)){
     store.logo=v.receiptLogos[store.logoIndex]
     delete store.logoIndex
    }
   }
   delete v.receiptLogos
  }
 }catch{
  throw new ConnectionError(unavailable)
 }finally{clearTimeout(timer)}
 if(r.status===503&&v?.error==='Cloudflare register usage limit reached.')throw new ConnectionError(v.error)
 if(r.status>=500&&!v?.error?.includes('administrator secrets')){
  throw new ConnectionError(unavailable)
 }
 if(!r.ok)throw Error(v.error||'Register request declined')
 return v
}
async function readState(b,session){
 let offline=localLogin,error='',v=current
 if(!localLogin&&current?.hosted&&(manualOffline||!navigator.onLine||Date.now()<retryAfter))offline=true
 if(!offline){
  try{
   // Retry only a read. Never replay a write on a transport failure.
   let response
   try{response=await remote('state',{...b,revision:v?.revision},session)}
   catch(e){
    if(!(e instanceof ConnectionError)||session!==token||manualOffline||!navigator.onLine)throw e
    await new Promise(resolve=>setTimeout(resolve,450))
    if(session!==token)return
    response=await remote('state',{...b,revision:v?.revision},session)
   }
   if(response.unchanged!==true||response.revision!==v?.revision)v=response
   if(session!==token)return
   current=v
  }catch(e){if(!(e instanceof ConnectionError)||!v?.hosted)throw e;offline=true}
 }
 if(!v?.hosted)return v

 let rows=await pending(v)
 if(!offline&&rows.length){
  let sent=false
  for(const row of rows){
   if(synced(v,row))continue
   if(session!==token)return
   try{
    await remote(row.event.type,row.payload,session)
    sent=true
   }catch(e){
    if(e.message==='Session locked')throw e
    if(e instanceof ConnectionError)offline=true
    else error=(row.event.data.invoice||row.event.type)+' · '+e.message
    break
   }
  }
  if(!offline&&sent)try{
   const fresh=await remote('state',b,session)
   if(session!==token)return
   current=v=fresh
   rows=await pending(v)
  }catch(e){if(!(e instanceof ConnectionError))throw e;offline=true}
 }
 if(!offline&&cacheSession===session){
  try{
   await updateCatalog(v)
   if(token!==session)return
   if(rows.length){await confirmSaved(v,rows);rows=await pending(v)}
   catalogStatus('Offline checkout ready · '+v.products.filter(p=>!p.disabled).length+' active')}
  catch{error='Offline snapshot failed. Check device storage.';catalogStatus(error)}
 }
 const view=display(v,rows,offline,error)
 const draft=await localDraft(v)
 if(draft)view.draft=draft
 return view
}
async function api(a,b:any={}){
 if(desktop)return desktop.invoke(a,b,token)
 if(a==='info'){
  const local=await offlineStatus().catch(()=>({available:false,backup:false,mode:'',blocked:true}))
  try{return {...await remote(a,b),local}}catch(e){
   if(!(e instanceof ConnectionError))throw e
   return {hosted:true,enrolled:local.available&&local.mode==='pin',sync:'Offline',local,
    quota:e.message==='Cloudflare register usage limit reached.'}
  }
 }
 if(a==='login'){
  current=null;localLogin=false
  try{return await remote(a,b)}catch(e){
   if(!(e instanceof ConnectionError))throw e
   current=await unlock(b);localLogin=true
   return {token:'offline',name:current.me.name}
  }
 }
 if(a==='state'){
  const session=token
  if(loading?.session===session)return loading.promise
  const promise=readState(b,session).finally(()=>{if(loading?.promise===promise)loading=null})
  loading={session,promise};return promise
 }
 if(a==='lock'){
  forgetKey();cacheSession='';catalogStatus('')
  manualOffline=false;retryAfter=0
  const wasLocal=localLogin
  current=null;localLogin=false
  if(!wasLocal)return remote(a,b)
  return
 }
 const v=current
 if(v?.hosted){
  if(a==='draft')return saveLocalDraft(v,b)
  if(queuedActions.includes(a)){
   const session=token,run=async()=>{
    if(session!==token||current?.me.id!==v.me.id)throw Error('Session locked')
    try{return await localWrite(current,a,b,session)}
    catch(e){if(e instanceof DOMException)throw Error('Local storage error. Check My sales before retrying.');throw e}
   }
   return navigator.locks? navigator.locks.request('sn-local-write',run):run()
  }
  if(localLogin||manualOffline||!navigator.onLine)throw new ConnectionError('This action needs a connection. Offline checkout is available.')
  if(a==='hold'||a==='resume'){
   const result=await remote(a,b)
   await clearLocalDraft(v)
   return result
  }
 }
 return remote(a,b)
}
const round=n=>Math.round((n+Number.EPSILON)*100)/100,fmt=n=>Number(n).toLocaleString('en-US',{minimumFractionDigits:!desktop&&Number.isInteger(n)?0:2,maximumFractionDigits:2}),rs=n=>'Rs. '+fmt(n)
const tz='Asia/Colombo',date=n=>new Date(n).toLocaleString('en-GB',{timeZone:tz,dateStyle:'medium',timeStyle:'short'}),day=n=>new Date(n).toLocaleDateString('sv-SE',{timeZone:tz})
const save=(blob,name)=>{const a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000)}
const sum=(arr,f)=>round(arr.reduce((n,p)=>n+f(p),0))
function Pad({press,pin=false}){return <div className="pad">{[...'123456789',pin?'C':'.','0','←'].map(k=><button type="button" key={k} aria-label={pin&&k==='←'?'Backspace':pin&&k==='C'?'Clear PIN':undefined} onClick={()=>press(k)}>{k==='←'?<Delete/>:k}</button>)}</div>}
function Status({info}){const [online,set]=state(navigator.onLine);effect(()=>{const t=setInterval(()=>set(navigator.onLine),1500);return()=>clearInterval(t)},[])
const label=!online?(desktop?'Local SQLite':'Offline'):info.sync||'Online'
return <div className="status"><i style={{background:({'Offline':'orange','Syncing':'dodgerblue','Sync error':'tomato'})[label]}}/>{label}{!info.dev&&info.pendingSales>0?' · '+info.pendingSales+' pending':''}<em/><Monitor size={17}/>{info.reg||'REG-01'}</div>}
function Login({info,start,si}){
const offlineHint=info.local?.blocked?'Browser storage unavailable. Use your usual browser profile.':
 !info.local?.available?'No offline copy here. Use your original browser profile or retry when online.':
 info.local.backup?'Backup available. Use your last sign-in and verify stock and shift before selling.':
 info.local.mode==='pin'?'Use the last PIN saved in this browser.':info.local.mode==='email'?'Use the last email and password saved for offline access.':'Use your last sign-in on this device.'
const [direct,chooseOffline]=state(false),[keypad,showKeypad]=state(false)
const [pin,tab]=state(!!info.enrolled&&recovery.type!=='recovery'),[digits,set]=state(''),[show,toggle]=state(false),[busy,wait]=state(false),[msg,message]=state(''),[reset,mode]=state(recovery.type==='recovery'?'recover':'')
const submitting=useRef(false),entry=useRef<HTMLInputElement>(null)
effect(()=>{if(pin&&!busy)entry.current?.focus({preventScroll:true})},[pin,busy,direct])
async function login(b){
if(submitting.current)return
submitting.current=true
wait(true);message('')
try{


if(reset){await api(reset,{...b,session:recovery});message(reset==='recover'?'Password changed. Sign in again.':'Check your email for a reset link.');mode('');recovery.type='';return}
manualOffline=direct;const u=await api('login',b);token=u.token
try{await start(u,b)}catch(e){
 if(!(e instanceof ConnectionError)||localLogin||desktop)throw e
 const session=token
 token=''
 remote('lock',{},session).catch(()=>{})
 current=await unlock(b);localLogin=true;token='offline'
 await start({name:current.me.name},b)
}
}catch(e){message(e.message);set('')}finally{submitting.current=false;wait(false)}
}
function changePin(value:string){
 if(submitting.current||!/^\d{0,6}$/.test(value))return
 set(value);message('')
 if(value.length===6)void login({pin:value})
}
function key(k){
 changePin(k==='C'?'':k==='←'?digits.slice(0,-1):digits+k)
 entry.current?.focus({preventScroll:true})
}
effect(()=>{
 if(!pin)return
 function handle(e:KeyboardEvent){
  if(e.altKey||e.ctrlKey||e.metaKey||e.isComposing)return
  if(e.key==='Escape'||e.key==='Backspace'||/^\d$/.test(e.key)){
   e.preventDefault()
   if(!e.repeat)key(e.key==='Escape'?'C':e.key==='Backspace'?'←':e.key)
  }
 }
 window.addEventListener('keydown',handle)
 return()=>window.removeEventListener('keydown',handle)
})
return <main className="login summit">
<Alpine si={si}/>
<div className="lock-top">
 <div className="shop-logo"><ShoppingBasket aria-hidden="true"/>SN SUPER MART <sup>SL</sup></div>
 <Status info={info}/>
</div>
<section className={pin?'auth pin-panel'+(keypad?' expanded':''):'auth'}><form aria-busy={busy} onSubmit={e=>{
 e.preventDefault()
 if(!pin)void login(Object.fromEntries(new FormData(e.currentTarget)))
 else if(digits.length===6)void login({pin:digits})
 else message('Enter all six digits.')
}}>
{pin&&!keypad&&<div className="lock-orb" aria-hidden="true"><Lock/></div>}
<h1>{reset?'Reset password':'Welcome back'}</h1>
<p aria-live="polite">{busy?'Signing in…':info.sync==='Offline'?(info.quota?'Cloudflare daily limit reached. ':'')+offlineHint:reset?'SN Super Mart POS':pin?'Enter your staff PIN':'Sign in to your staff account.'}</p>
{pin?<div className="pin-controls">
 <div className="dots">
  <input ref={entry} aria-label="Six-digit staff PIN" type="password" autoComplete="off" inputMode="numeric" maxLength={6} value={digits} disabled={busy} onChange={e=>changePin(e.target.value)}/>
  {Array.from({length:6},(_,i)=><i aria-hidden="true" key={i} className={digits.length>i?'filled':''}/>)}
 </div>
 <button className="reveal-pad" type="button" aria-expanded={keypad} aria-controls="staff-keypad" disabled={busy} onClick={()=>showKeypad(!keypad)}>
  <Grip/>{keypad?'Hide keypad':'Show keypad'}
 </button>
 <div id="staff-keypad" hidden={!keypad}>{keypad&&<Pad press={key} pin/>}</div>
 <button type="button" className="use-email" disabled={busy} onClick={()=>{tab(false);showKeypad(false);set('');message('')}}><Mail/>Sign in with email</button>
</div>:<>
<div className="tabs" role="group" aria-label="Sign-in method">{['Email','Staff PIN'].map((t,i)=><button key={t} type="button" disabled={busy} aria-pressed={pin===!!i&&!reset} className={pin===!!i&&!reset?'chosen':''} onClick={()=>{tab(!!i);set('');mode('');message('')}}>{i?<Grip/>:<Mail/>}{t}</button>)}</div>
{reset!=='recover'&&<label>Email address<div><input type="email" required name="email" autoComplete="username" placeholder="Enter email address"/></div></label>}
{reset!=='reset'&&<label>{!desktop&&!info.hosted&&!reset&&<button type="button" className="forgot" onClick={()=>{mode('reset');message('')}}>Forgot password?</button>}{reset?'New password':'Password'}<div><input required autoComplete={reset?'new-password':'current-password'} name="password" placeholder="Enter password" type={show?'text':'password'}/><button type="button" aria-label="Show or hide password" onClick={()=>toggle(!show)}>{show?<EyeOff/>:<Eye/>}</button></div></label>}
{!info.hosted&&info.enrolled===false&&!reset&&<label><input required type="checkbox" name="authorize"/> {desktop?'Pair this PC with SN POS and enable offline login':('Authorize '+info.reg+' for offline use')}</label>}</>}
{!desktop&&!reset&&info.local?.available&&<label className="offline-toggle"><input type="checkbox" checked={direct} disabled={busy} onChange={e=>{chooseOffline(e.target.checked);tab(e.target.checked?info.local.mode==='pin':!!info.enrolled);set('');message('')}}/> Work offline</label>}
{msg&&<aside role="alert">{msg}</aside>}<button hidden={pin} type="submit" className="primary" disabled={busy}>{busy?'Please wait…':reset==='reset'?'Send reset link':reset?'Save password':'Sign in'}<ArrowRight/></button>
</form></section><footer className="lock-footer"><InstallApp/></footer></main>}
const thanks='අප සමඟ ගනුදෙනු කළාට ස්තුතියි!'
function receiptFooter(footer=''){
 const tail=footer.replace(/^(?:Thanks for shopping with us!|අප සමඟ ගනුදෙනු කළාට ස්තුතියි!)/i,'').trim()
 return tail?thanks+'\n\n'+tail:thanks
}
const paymentMethods=['Cash','Credit','QR','Card','Bank Transfer']
function Receipt({sale,copy=false}){
 const d=sale.data,s=d.store,ref=useRef(null)
 const stamp=new Date(d.offlineTime||sale.time)
 const printedDate=stamp.toLocaleDateString('en-US',{timeZone:tz,month:'short',day:'numeric',year:'numeric'})+', '+stamp.toLocaleTimeString('en-US',{timeZone:tz,hour:'2-digit',minute:'2-digit',hour12:true})
 effect(()=>{barcode(ref.current,d.invoice,{format:'CODE128',height:84,width:2,margin:0,displayValue:false})},[d.invoice])
 return <article className="receipt">
  <div className="shop-mark">{s.logo?<img src={s.logo}/>:<svg width="44" height="45" viewBox="0 0 44 45" aria-hidden="true">
      <rect width="44" height="45" fill="#fafafa"/>
      <g fill="none" stroke="#161616" strokeWidth="1.8" strokeLinejoin="round">
        <path d="M5 10h5l5 18h17M12 14h23l-3 10H14M13 19h20M17 14l2 10m4-10v10m6-10-2 10"/>
      </g><circle cx="17" cy="33" r="2.3"/><circle cx="29" cy="33" r="2.3"/>
    </svg>}</div>
  <h2>{s.name}</h2>
  {s.address&&<div>{s.address}</div>}
  {s.phone&&<div>දුරකථන: {s.phone}</div>}
  {d.provisional&&<b>OFFLINE · PENDING SYNC</b>}<div>විකුණුම් බිල්පත {copy&&'• COPY'}</div>
  <div className="bill-row stamp"><span>{printedDate}</span><b>අංකය {d.invoice}</b></div>
  {d.offlineRef&&<div>{d.offlineRef}</div>}<div className="customer">පාරිභෝගිකයා: {d.customer||'—'}</div>
  <div className="prices headings"><b>සාමාන්‍ය<br/>මිල</b><b>අපේ මිල</b><b>මුදල</b></div>
  {d.items.map(p=>{
   const ourPrice=p.originalPrice??p.price
   const gross=p.unitDiscount>0?(p.wholeRupees?rupees(ourPrice,p.count):round(ourPrice*p.count)):p.sum
   const special=round(gross-p.sum)
   return <section key={p.id}>
    <b lang="si">{p.manual?p.si:billName(p.name||p.si||"",p.si&&p.si!==p.name?p.si:"")} · {p.unit==='Each'?p.count:p.count.toFixed(3)+' '+p.unit}</b>
    <div className="prices"><span>{p.mrp>ourPrice?fmt(p.mrp):'—'}</span><span>{fmt(ourPrice)}</span><span>{fmt(gross)}</span></div>
    {special>0&&<div className="bill-row">විශේෂ මිල අඩු කිරීම<span>−{fmt(special)}</span></div>}
   </section>
  })}
  <div className="summary">
    {d.discount>0&&<><div className="bill-row">උප එකතුව<span>{fmt(d.subtotal)}</span></div><div className="bill-row">වට්ටම<span>−{fmt(d.discount)}</span></div></>}
    <div className="bill-row grand"><b>එකතුව</b><b>Rs. {fmt(d.total)}</b></div>
    {d.savings>150&&<h3>ඔබට ලැබුණු ලාභය<strong>Rs. {fmt(d.savings)}</strong></h3>}
    {d.method==='Credit'?<>
      <div className="bill-row">ගෙවූ මුදල<span>{rs(d.cash)}</span></div>
      <div className="bill-row"><b>ණය ශේෂය</b><b>{rs(d.credit)}</b></div>
    </>:<>
      <div className="bill-row">{d.method==='Cash'?'මුදල්':d.method}<span>{fmt(d.received+d.total-d.cash)}</span></div>
      {d.method==='Split'&&<div className="bill-row">Cash / Card<span>{fmt(d.cash)} / {fmt(d.total-d.cash)}</span></div>}
      {d.change>0&&<div className="bill-row">ඉතිරි මුදල<span>{fmt(d.change)}</span></div>}
    </>}
    <div className="bill-row">අයිතම<span>{d.items.length}</span></div>
  </div>
  <div className="bill-end">
    <div className="cashier">අයකැමි: {sale.name}</div>
    <svg className="bars" ref={ref} aria-label={d.invoice}/>
    <div>{d.invoice}</div>
    <div className="bill-footer">{receiptFooter(s.footer)}</div>
  </div>
 </article>
}
function near(a,b){
 if(a.length<b.length)return near(b,a)
 let i=0
 while(i<b.length&&a[i]===b[i])i++
 return a.slice(i+1)===b.slice(a.length===b.length?i+1:i)
}
const words={'Bank Transfer':'බැංකු මාරුව','Credit':'ණය','Cash':'මුදල්','Card':'කාඩ්පත','Bank transfer':'බැංකු මාරුව','Split':'මිශ්‍ර','Payment':'ගෙවීම','Discount':'වට්ටම','Customer':'පාරිභෝගිකයා','Quantity':'ප්‍රමාණය','Weight':'බර','Volume':'පරිමාව','Receipt':'බිල්පත','Produce':'එළවළු හා පලතුරු','Pantry':'ආහාර ද්‍රව්‍ය','Bakery':'බේකරි','Dairy':'කිරි නිෂ්පාදන','Drinks':'බීම','Household':'ගෘහ භාණ්ඩ','Gross profit':'දළ ලාභය','Net profit':'ශුද්ධ ලාභය','Stock value':'තොග වටිනාකම','Low stock':'අඩු තොග','Pending sync':'සමමුහුර්ත කිරීමට','Invoices':'බිල්පත්','Average bill':'සාමාන්‍ය බිල්පත','Discounts':'වට්ටම්','Expenses':'වියදම්','Returns':'ආපසු භාරගැනීම්'}
const nav:any[]=[['New Sale',ShoppingCart,'නව විකිණීම'],['Held sales',PauseCircle,'රඳවාගත් බිල්'],['My sales',History,'මගේ විකුණුම්'],['Customers',Users,'පාරිභෝගිකයන්'],['My shift',Clock,'මගේ මුරය'],['Dashboard',LayoutDashboard,'උපකරණ පුවරුව'],['Products',Package,'භාණ්ඩ'],['Suppliers',Truck,'සැපයුම්කරුවන්'],['Expenses',Wallet,'වියදම්'],['Reports',ChartColumn,'වාර්තා'],['Staff',ShieldCheck,'කාර්ය මණ්ඩලය'],['Sync',Cloud,'සමමුහුර්ත'],['Audit',ReceiptText,'විගණනය'],['Settings',Settings,'සැකසුම්']]
function App(){
const [info,update]=state<any>({}),[d,data]=state<any>(null),[si,lang]=state(localStorage.lang==='si'),[note,tell]=state(''),timer=useRef<any>(0)
const notice=m=>{tell(m);clearTimeout(timer.current);timer.current=setTimeout(()=>tell(''),3500)}
async function refresh(){const t=token;if(!t)return;const v=await api('state');if(t===token&&v)data(v);return v}
const lock=()=>{if(token)api('lock').catch(()=>{});token='';data(null);tell('');api('info').then(update).catch(e=>notice(e.message))}
effect(()=>{
 lock()
 const resume=()=>{if(token)refresh().catch(e=>e.message==='Session locked'?lock():notice(e.message))}
 const reconnect=()=>{if(token)resume();else api('info').then(update).catch(()=>{})}
 window.addEventListener('focus',resume);window.addEventListener('online',reconnect);window.addEventListener('offline',resume)
 const timer=setInterval(resume,8000)
 return()=>{clearInterval(timer);window.removeEventListener('focus',resume);window.removeEventListener('online',reconnect);window.removeEventListener('offline',resume)}
},[])
return <>{note&&<div className="toast">{note}</div>}{d?<Workspace {...{d,si,notice,lock,refresh}} toggle={()=>{localStorage.lang=si?'en':'si';lang(!si)}}/>:<Login key={String(info.enrolled)} {...{info,si}} start={async (u,login)=>{const v=await refresh()
if(v?.hosted&&!localLogin){
 catalogStatus('Saving offline catalog…')
 const session=token
 try{
  await prepare(login,current)
  if(session===token){
   cacheSession=session
   const saved=current
   await updateCatalog(saved)
   if(session!==token)return
   const waiting=await pending(saved)
   await confirmSaved(saved,waiting)
   if(waiting.length&&session===token)await refresh()
   catalogStatus('Offline checkout ready · '+current.products.filter(p=>!p.disabled).length+' active')}
 }catch{if(session===token)catalogStatus('Catalog not saved. Check device storage.')}
}
notice(localLogin?'Offline checkout · sign in again when connected':'Welcome, '+u.name)}}/>}</>}
function Stocktake({d,table,exportCSV,send,busy,notice}){
const current=d.countDraft
const [category,choose]=state(''),[counts,set]=state<any>(current?.counts||{}),[reason,why]=state(''),[q,search]=state('')
const cols=['Product','Snapshot','Count','Variance','Cost difference']
const results=d.history.filter(e=>e.type==='stocktake').reverse()
const values=r=>[r.name,r.qty,r.count,r.delta,r.value]
if(!current)return <><div className="row"><select onChange={e=>choose(e.target.value)}><option value="">All products</option>{Array.from(new Set<string>(d.products.map(p=>p.category))).map(c=><option key={c}>{c}</option>)}</select><button className="green" onClick={()=>send('stocktake',{start:true,category})}>Start count</button></div>{results.map(e=><section key={e.id}><div className="spread">{date(e.time)} · {e.name} · {e.data.reason}<button onClick={()=>exportCSV([cols,...e.data.rows.map(values)])}>Export CSV</button></div>{table(cols,e.data.rows.map(values))}</section>)}</>
function submit(options){send('stocktake',{id:current.id,counts,reason,...options})}
return <><p>Count against opening stock. Sales and deliveries since the snapshot remain in inventory. Blank quantities are skipped.</p><div className="row"><input autoFocus placeholder="Scan or find product" value={q} onChange={e=>search(e.target.value)} onKeyDown={e=>{
if(e.key!=='Enter')return
const matches=current.snapshot.filter(p=>p.barcode===q)
if(matches.length>1)return notice('Shared barcode · enter counts for the matching rows below')
const p=matches[0]
if(!p)return notice('No matching barcode')
set({...counts,[p.id]:Number(counts[p.id]||0)+1});search('')
}}/><button onClick={()=>submit({})}>Save draft</button><button onClick={()=>{if(window.confirm('Discard current count?'))submit({cancel:true})}}>Discard</button></div>
{table(cols,current.snapshot.filter(p=>[p.name,p.barcode].join(' ').toLowerCase().includes(q.toLowerCase())).map(p=>{
const n=counts[p.id]??'',delta=round((n-p.qty)*1000)/1000
return [p.name+' / '+p.unit,p.qty,<input type="number" min="0" step="any" value={n} onChange={e=>set({...counts,[p.id]:e.target.value===''?'':Number(e.target.value)})}/>,n===''?'—':delta,n===''?'—':rs(delta*p.cost)]}))}
<div className="row"><input placeholder="Adjustment reason" value={reason} onChange={e=>why(e.target.value)}/><button className="green" disabled={busy||!reason} onClick={()=>submit({approve:true})}>Approve differences</button></div></>}
function ProductImport({products,refresh,table}){
 const picker=useRef<HTMLInputElement>(null),running=useRef(false)
 const [preview,setPreview]=state<any>(null),[message,status]=state(''),[saving,setSaving]=state(false)
 async function choose(file:File){
  if(!file||running.current)return
  setPreview(null);status('')
  try{
   const result=readProducts(await file.text(),products)
   setPreview({...result,file:file.name})
  }catch(e){status(e.message)}
 }
 async function saveProducts(){
  if(running.current)return
  running.current=true;setSaving(true)
  const session=token
  let count=0,skipped=0,inactive=0
  try{
   const current=await refresh()
   if(!current||current.offline)throw Error('Connect and sign in to import products.')
   const key=v=>v.trim().replace(/\s+/g,' ').toLowerCase()
   const codes=new Set(current.products.map(p=>key(p.barcode)))
   for(const p of preview.products){
    if(!session||session!==token)throw Error('Session ended')
    if(codes.has(key(p.barcode))){skipped++;continue}
    status('Saving '+(count+1)+' · '+p.name)
    await api('product',{...p,si:p.si.trim()||p.name})
    count++;if(p.disabled)inactive++
   }
   status('Saved '+count+' · '+(count-inactive)+' available in New Sale · '+inactive+' inactive · '+(skipped+preview.issues.length)+' skipped')
   setPreview(null)
  }catch(e){status(count+' confirmed · '+e.message+' · Refresh and choose the file again to resume.');setPreview(null)}
  finally{
   try{if(token===session)await refresh()}catch{status(v=>v+' · Refresh Products to verify stock.')}
   running.current=false;setSaving(false)
  }
 }
 return <section>
  <input hidden style={{display:'none'}} type="file" accept=".csv,text/csv,application/vnd.ms-excel,text/plain" ref={picker} onChange={e=>{choose(e.target.files[0]);e.target.value=''}}/>
  <div className="row"><button className="green" disabled={saving} onClick={()=>picker.current.click()}>Import CSV · CSV ගොනුව එක් කරන්න</button><span role="status">{message||products.length+' products · '+products.filter(p=>!p.disabled).length+' active'}</span></div>
  {preview&&<>
   <h3>{preview.file} · {preview.products.length} new · {preview.issues.length} skipped</h3>
   <p>Preview only. Tap Add products below to save. Review the bill names. Known foods have Sinhala suggestions. Other names stay as supplied. Existing products stay unchanged. Blank barcodes use SN- plus the product ID.</p>
   {preview.issues.length>0&&<details><summary>Review skipped records</summary>{table(['Record','Name','Barcode','Reason'],preview.issues)}</details>}
   <div style={{maxHeight:'32vh',overflow:'auto'}}>{table(['Product','බිල්පතේ නම · Bill name','Price','Stock','Barcode','Category','Unit','Cost','Regular','Min','Active'],preview.products.map((p,i)=>[p.name,<input lang="si" style={{minWidth:200}} aria-label={'Bill name for '+p.name} disabled={saving} value={p.si} placeholder={p.name} onChange={e=>{const si=e.target.value;setPreview(prev=>({...prev,products:prev.products.map((v,j)=>i===j?{...v,si}:v)}))}}/>,p.price,p.qty,p.barcode,p.category,p.unit,p.cost,p.mrp,p.min,p.disabled?'No':'Yes']))}</div>
   <div className="row"><button className="green" disabled={saving||!preview.products.length} onClick={saveProducts}>Add {preview.products.length} products</button><button disabled={saving} onClick={()=>setPreview(null)}>Cancel</button></div>
  </>}
 </section>
}
function TransactionClock(){
 const [now,setNow]=state(Date.now)
 effect(()=>{
  const timer=setInterval(()=>setNow(Date.now()),1000)
  return ()=>clearInterval(timer)
 },[])
 return <time dateTime={new Date(now).toISOString()}>{date(now)}</time>
}
function Workspace({d,si,notice,lock,refresh,toggle}){
const [paused,pause]=state(false)
function networkMode(value){
 manualOffline=value;pause(value);retryAfter=0
 refresh().catch(e=>notice(e.message))
}
const admin=d.me.role==='ADMIN',t=(en,s)=>si?s:en
const label=v=>si&&words[v]||v;const [page,go]=state(admin?5:0),[draft,setDraft]=state<any>(d.draft),[q,search]=state(''),[cat,category]=state(''),[selected,select]=state(0),[index,highlight]=state(0),[modal,open]=state<any>(null),[form,set]=state<any>({}),[from,since]=state(day(Date.now())),[to,until]=state(day(Date.now())),[busy,wait]=state(false)
const input=useRef<HTMLInputElement>(null),scan=useRef<HTMLInputElement>(null),buffer=useRef(''),clock=useRef(0),saving=useRef(false)
const billList=useRef<HTMLDivElement>(null),scrollTarget=useRef('')
const lineTotal=p=>{
 const price=round(p.price-(p.unitDiscount||0))
 return desktop?round(price*p.count):rupees(price,p.count)
}
const {products,history,me}=d,lines=(draft.lines||[]).filter(l=>l.manual||products.some(p=>p.id===l.id)),cart=lines.map(l=>({...products.find(p=>p.id===l.id),...l})),item=cart[selected],subtotal=sum(cart,lineTotal),total=round(subtotal-(draft.discount||0))
React.useLayoutEffect(()=>{
 const list=billList.current
 if(!list||!scrollTarget.current)return
 const index=cart.findIndex(p=>p.id===scrollTarget.current)
 scrollTarget.current=''
 const row=list.children[index]
 if(!row)return
 if(index===cart.length-1)list.scrollTop=list.scrollHeight
 else{
  const bounds=list.getBoundingClientRect(),box=row.getBoundingClientRect()
  if(box.top<bounds.top||box.bottom>bounds.bottom)list.scrollTop+=box.top-bounds.top-(bounds.height-box.height)/2
 }
},[draft])
const path=i=>{document.querySelector('.panel')?.scrollTo(0,0);go(i);open(null);search('');highlight(0);category('');buffer.current=''}
const show=(title,v={})=>{set(v);open(title);buffer.current=''}
const change=(key,v)=>set(f=>({...f,[key]:v}))
const saveDraft=v=>{const x={lines,...draft,...v};setDraft(x);write=write.then(()=>api('draft',x)).catch(e=>notice(e.message))}
const match=p=>{
const term=q.trim().toLowerCase(),text=[p.name,p.si,p.aliases,p.barcode,p.id].join(' ').toLowerCase()
return rank(p,term)>0||text.includes(term)||/^[a-z]{4,20}$/.test(term)&&text.split(' ').some(w=>Math.abs(w.length-term.length)<=1&&near(w,term))
}
const pinKey='sn.quickPins.v1.'+d.reg
const [pins,setPins]=state(()=>readPins(pinKey))
const active=products.filter(p=>!p.disabled)
const ranks=React.useMemo(()=>desktop?new Map<string,number>():pinRanks(products,pins),[products,pins])
const pinnedTab=':quick-pins:'
const visible=active.filter(p=>(cat===pinnedTab?ranks.has(p.id):!cat||p.category===cat)&&match(p))
 .sort((a,b)=>q?rank(b,q.trim().toLowerCase())-rank(a,q.trim().toLowerCase()):
  ((ranks.get(b.id)??-1)-(ranks.get(a.id)??-1))||Number(!!b.image)-Number(!!a.image))
effect(()=>{document.querySelector('.catalog .cards')?.scrollTo(0,0)},[cat,q])
function togglePin(id){
 const pinned=ranks.has(id)
 const next={first:pins.first.filter(v=>v!==id),hidden:pins.hidden.filter(v=>v!==id)}
 if(pinned)next.hidden.push(id)
 else next.first.unshift(id)
 try{localStorage.setItem(pinKey,JSON.stringify(next))}catch{return notice('Unable to save pins on this device')}
 setPins(next)
 highlight(0)
 notice(pinned?t('Unpinned','ඉවත් කළා'):t('Pinned first on this device','මුලට එක් කළා'))
}
function put(p,n,replace=false){
const idx=lines.findIndex(l=>l.id===p.id),count=Math.round((n+(!replace&&idx>=0?lines[idx].count:0))*1000)/1000
if(!Number.isFinite(count)||count<0||count>=1e8||p.unit==='Each'&&!Number.isInteger(count))return notice('Check quantity')
const next=lines.slice();if(idx<0)next.push(p.manual?{...p,count}:{id:p.id,count});else if(!count)next.splice(idx,1);else next[idx]={...lines[idx],count}
if(count)scrollTarget.current=p.id
saveDraft({lines:next,discount:0});select(Math.max(0,idx<0?next.length-1:Math.min(next.length-1,idx)));open(null)
}
function edit(p,replace=true){if(p)show(p.unit==='Each'?'Quantity':p.unit==='kg'?'Weight':'Volume',{p,replace,value:'',unit:p.unit==='kg'?'g':p.unit==='L'?'ml':'Each'})}
function add(p){
 if(!p)return
 search('');highlight(0)
 if(p.unit==='Each'){
  put(p,1)
  if(!desktop&&window.matchMedia('(pointer:fine)').matches)input.current?.focus({preventScroll:true})
 }else{input.current?.blur();edit(p,false)}
}
function matchesInvoice(e,v){
 return e.data.invoice===v||e.data.offlineRef===v||'OFF-'+e.id.replaceAll('-','').slice(0,12).toUpperCase()===v
}
function manualSubmit(e){
 e.preventDefault()
 const price=Number(form.price),name=form.name.trim()
 if(!Number.isFinite(price)||price<=0||price>=1e8||round(price)!==price)return notice('Enter a positive price with up to two decimals.')
 put({id:'manual:'+crypto.randomUUID(),manual:true,name:name||'Manual item',si:name||'වෙනත් භාණ්ඩ',price,mrp:price,unit:'Each',category:'Manual items',cost:0},1)
}
function code(v){
buffer.current='';if(scan.current)scan.current.value=''
if(v.trim()==='0'){
 search('');highlight(0);return show('Manual item',{price:'',name:''})
}
const options=active.filter(p=>p.barcode===v.trim())
if(options.length>1){input.current?.blur();scan.current?.blur();return show('Choose variation',{barcode:v.trim()})}
const p=options[0]||active.find(p=>p.id===v),e=history.find(e=>e.type==='sale'&&matchesInvoice(e,v))
if(p)add(p);else if(e)show('Receipt',{sale:e,copy:true});else notice('Unknown barcode · '+v)
}
const pay=()=>!opened?show('Open shift'):cart.length&&show('Payment',{method:'Cash',received:'',cash:'',request:crypto.randomUUID()})
const hold=()=>cart.length&&send('hold',draft)
async function send(action,b:any=form,print=false){
if(saving.current)return
saving.current=true;wait(true)
try{
await write
const r=await api(action,b)
if(action==='open')path(0)
if(action==='sale'||action==='hold'){setDraft({});select(0)}
if(action==='sale'){if(r.data.provisional)notice('Saved on this device · waiting to sync');if(print)directPrint(r,false);else show('Receipt',{sale:r})}
else if(action==='resume'){setDraft(r.data);select(0);path(0)}
else{open(null);notice(action==='hold'?'Sale held':'Saved')}
await refresh();return true
}catch(e){notice(e.message);return false}finally{saving.current=false;wait(false)}
}
const cash=form.method==='Cash'?total:form.method==='Credit'?Number(form.received||0):0,received=Number(form.received||0)
const isCredit=form.method==='Credit'
const creditDue=round(total-received)
const invalidPayment=!Number.isFinite(received)||received<0||round(received)!==received||received<cash||
 (isCredit&&(!draft.customerId||creditDue<=0))
function finish(print){
if(invalidPayment)return notice(isCredit&&!draft.customerId?'Select a customer for credit':'Check the amount received')
if(desktop&&!admin&&(draft.discount||lines.some(l=>l.unitDiscount))&&form.approval?.length!==6){if(form.confirm)notice('Enter a six-digit administrator PIN');return change('confirm',true)}
if(!opened)return notice('Open a shift before selling')
send('sale',{...draft,wholeRupees:!desktop,shiftId:shift.id,total,method:form.method,received,cash,request:form.request,approval:form.approval},print)}
const target=modal==='Item discount'?cart.find(p=>p.id===form.lineId):null
const reduction=target?(form.percent?round(target.price*Number(form.value)/100):Number(form.value)):0
function applyItemDiscount(amount){
 if(!target||!Number.isFinite(amount)||amount<0||amount!==round(amount)||amount>=target.price)return notice('Discount must be less than the unit price. Use up to two decimal places.')
 const next=lines.map(l=>l.id===target.id?{...l,unitDiscount:amount}:l)
 const net=round(subtotal-lineTotal(target)+lineTotal({...target,unitDiscount:amount}))
 if(net<=(draft.discount||0))return notice('Reduce the bill discount first.')
 saveDraft({lines:next});open(null)
}
function confirm(){
if(modal==='Item discount'){
 if(!form.value||!Number.isFinite(+form.value)||round(+form.value)!==+form.value)return notice('Enter a discount with up to two decimal places.')
 return applyItemDiscount(reduction)
}
if(modal==='Payment')return finish(true)
if(modal==='Discount'){if(+form.value>=0&&+form.value<subtotal){saveDraft({discount:+form.value});open(null)}return}
if(form.p&&+form.value>0)put(form.p,Number(form.value)/(['g','ml'].includes(form.unit)?1000:1),form.replace)
}
const field=form.confirm?'approval':modal==='Payment'?form.focus||'received':'value'
function press(k){
const v=String(form[field]||'')
if(k==='←')return change(field,v.slice(0,-1))
if(k==='C')return change(field,'')
if((field==='approval'?/^\d{0,6}$/:/^\d{0,8}(\.\d{0,3})?$/).test(v+k))change(field,v+k)}
const android=/Android/i.test(navigator.userAgent)
const [printerList,setPrinterList]=state<any[]>([])
const [printerName,selectPrinter]=state(localStorage.receiptPrinter||'')
const readPrinters=()=>desktop.printers().then(setPrinterList).catch(e=>notice(e.message))
effect(()=>{if(desktop&&modal==='Printer')void readPrinters()},[modal])
const [failedPrint,setFailedPrint]=state<any>(null)
const [systemPrint,setSystemPrint]=state(localStorage.snRoute==='system'||localStorage.snRoute==='windows'||(!localStorage.snRoute&&!android))
const [paper,setPaper]=state(localStorage.paperDots||'576')
const [usbStatus,setUsbStatus]=state('')
const [connecting,setConnecting]=state(false)
const [printJob,queuePrint]=state<any>(null)
const printing=useRef(false)
function directPrint(sale,copy=true){
 if(printing.current){notice('A receipt is already printing.');return}
 printing.current=true
 open(null)
 queuePrint({sale,copy})
}
effect(()=>{
 if(!printJob)return
 let stopped=false
 async function printNow(){
  try{
   await document.fonts.ready
   await Promise.all(Array.from(document.querySelectorAll<HTMLImageElement>('.print-job img')).map(i=>i.decode().catch(()=>{})))
   if(stopped)return
   if(desktop)await desktop.print(localStorage.receiptPrinter||'')
   else if(systemPrint)window.print()
   else await printUsb(document.querySelector('.print-job .receipt')!)
   setFailedPrint(previous=>previous?.sale.data.invoice===printJob.sale.data.invoice?null:previous)
   if(desktop||!systemPrint)notice('Receipt sent · '+printJob.sale.data.invoice)
  }catch(e){
   setFailedPrint({...printJob,reason:e.message||'Printer unavailable'})
   }finally{
   printing.current=false
   queuePrint(null)
   if(!desktop&&!printJob.copy&&['Cash','Credit'].includes(printJob.sale.data.method))show('Payment complete',{sale:printJob.sale})
  }
 }
 const id=requestAnimationFrame(()=>void printNow())
 return()=>{stopped=true;cancelAnimationFrame(id)}
},[printJob])
const testSlip=()=>directPrint({time:Date.now(),name:me.name,data:{invoice:'TEST-001',store:d.settings,customer:'PRINT TEST · NO SALE',method:'Cash',items:[{id:'test',name:'Xprinter test',count:1,unit:'Each',price:0,sum:0}],total:0,received:0,cash:0}},false)
const reprint=()=>{const e=history.findLast(e=>e.type==='sale');if(e)directPrint(e)}
effect(()=>{
function keys(e){
const k=e.key,focus=e.target,prevent=()=>e.preventDefault()
if((e.ctrlKey||e.metaKey)&&k.toLowerCase()==='p'){
 prevent()
 if(!e.repeat){if(modal==='Receipt')directPrint(form.sale,form.copy??false);else if(!modal)reprint()}
 return
}
if(k==='F6'||e.ctrlKey&&k==='l'){prevent();lock();return}
if(k==='Escape'){prevent();if(modal)open(null);else{path(0);focus.blur()}return}
if(modal){
if(focus.closest?.('.people-search'))return
if(modal==='Choose variation'&&!e.altKey&&!e.ctrlKey&&!e.metaKey){
 const choices=Array.from(document.querySelectorAll<HTMLButtonElement>('.variant-list button'))
 const i=choices.indexOf(focus)
 if(choices.length&&['ArrowDown','ArrowRight','ArrowUp','ArrowLeft','Home','End'].includes(k)){
  prevent()
  const step=k==='ArrowDown'||k==='ArrowRight'?1:-1
  const next=k==='Home'?0:k==='End'?choices.length-1:i<0?0:(i+step+choices.length)%choices.length
  choices[next].focus({preventScroll:true})
  choices[next].scrollIntoView({block:'nearest'})
 }else if(k==='Enter'&&i>=0){
  prevent()
  if(!e.repeat)choices[i].click()
 }
 return
}
if(modal==='Receipt'&&k==='F10'){prevent();directPrint(form.sale,form.copy??false)}
if(['Payment','Quantity','Weight','Volume','Discount','Item discount'].includes(modal)){
if(focus.tagName==='SELECT'&&k==='Enter')return
if(/^[\d.]$/.test(k)||k==='Backspace'){prevent();press(k==='Backspace'?'←':k)}
if(k==='F10'||k==='Enter'){prevent();confirm()}}
return}

if(k==='F1'){prevent();show('Shortcuts');return}
if(k==='F2'||e.ctrlKey&&k==='f'){prevent();path(0);setTimeout(()=>input.current?.focus());return}
if(opened&&k==='F3'){prevent();path(0);show('Customer');return}
if(k==='F8'){prevent();path(1);return}
if(k==='F12'){prevent();path(0);return}
if(page===2&&k==='Enter'){
 const bill=saleList.find(e=>matchesInvoice(e,q.trim()))
 if(bill){prevent();show('Receipt',{sale:bill,copy:true})}
}
if(page!==0||!opened)return
const actions={F4:()=>edit(item),F5:()=>edit(item),F7:hold,F9:pay,F11:()=>document.fullscreenElement?document.exitFullscreen():document.documentElement.requestFullscreen()}
if(actions[k]){prevent();actions[k]();return}
if(focus===input.current||focus===scan.current){
if(k==='Enter'){prevent();if(focus===scan.current||focus.value.trim()==='0'||active.some(p=>p.barcode===focus.value))code(focus.value);else add(visible[index])}
if(k==='ArrowDown'||k==='ArrowUp'){prevent();highlight(Math.max(0,Math.min(visible.length-1,index+(k==='ArrowDown'?1:-1))))}
return}
if(e.ctrlKey||e.metaKey||e.altKey)return
if(Date.now()-clock.current>250&&!(buffer.current==='0'&&k==='Enter'))buffer.current=''
clock.current=Date.now()
if(k==='Enter'&&buffer.current){prevent();code(buffer.current);return}
if(k.length===1&&k!==' '&&(!['+','-'].includes(k)||buffer.current)){buffer.current+=k;return}
if(k==='ArrowUp'||k==='ArrowDown'){prevent();select(Math.max(0,Math.min(cart.length-1,selected+(k==='ArrowDown'?1:-1))))}
if(item&&['+','-','Delete'].includes(k)){prevent();put(item,k==='Delete'?0:Math.max(0,item.count+(k==='+'?1:-1)),true)}
}
window.addEventListener('keydown',keys);return()=>window.removeEventListener('keydown',keys)})
const navName=i=>i===6?t('Products','භාණ්ඩ'):i===14?'Physical stock count':i===2&&admin?t('All sales','සියලු විකුණුම්'):nav[i][si?2:0]
const saleList=history.filter(e=>e.type==='sale'),filtered=history.filter(e=>day(e.time)>=from&&day(e.time)<=to),bills=filtered.filter(e=>['sale','refund'].includes(e.type)),net=(f,arr=bills)=>sum(arr,e=>(e.type==='refund'?-1:1)*f(e.data)),sales=net(v=>v.total),gross=round(sales-net(v=>sum(v.items,p=>p.count*p.cost))),expenses=sum(filtered.filter(e=>e.type==='expense'),e=>e.data.amount)
const shift=history.findLast(e=>e.actor===me.id&&e.register===d.reg&&['open','close'].includes(e.type)),opened=shift?.type==='open'
effect(()=>{
 if(!desktop&&page===0&&opened&&!modal&&!printJob&&window.matchMedia('(pointer:fine)').matches)input.current?.focus({preventScroll:true})
},[page,opened,modal,printJob])
const range=<div className="row">From<input type="date" value={from} onChange={e=>since(e.target.value)}/>To<input type="date" value={to} onChange={e=>until(e.target.value)}/></div>
const exportCSV=(rows)=>save(new Blob(['\ufeff'+rows.map(row=>row.map(v=>'"'+String(v).replace(/^[=+@-]/,"'$&").replaceAll('"','""')+'"').join(',')).join('\n')],{type:'text/csv'}),'report.csv')
const table=(headers,rows)=><div className="table"><table><thead><tr>{headers.map(h=><th key={h}>{h}</th>)}</tr></thead><tbody>{rows.map((row,i)=><tr key={i}>{row.map((c,j)=><td key={j}>{c}</td>)}</tr>)}</tbody></table>{!rows.length&&<p>No records yet</p>}</div>
const returns=e=>Object.fromEntries(e.data.items.map(p=>[p.id,Math.round(1000*(p.count-sumReturned(e,p)))/1000]))
function sumReturned(e,p){return history.filter(r=>r.data.original===e.id).reduce((n,r)=>n+(r.data.items.find(i=>i.id===p.id)?.count||0),0)}
const salesTable=arr=>table(['Invoice','Date & time','Cashier','Method','Total',''],arr.map(e=>[e.data.invoice,date(e.data.offlineTime||e.time),e.name,e.data.method,rs(e.data.total),<div className="row"><button onClick={()=>show('Receipt',{sale:e,copy:true})}>Receipt</button><button onClick={()=>directPrint(e)}>Print</button>{Object.values(returns(e)).every(n=>n===0)?'Returned':e.data.provisional?'Pending sync':e.register!==d.reg?'Original register only':<button onClick={()=>show('Refund',{id:e.id,counts:returns(e),request:crypto.randomUUID()})}>Refund</button>}</div>]))
const low=products.filter(p=>p.qty<=p.min)
const person=(type)=>show(type,{name:'',phone:''})
const discounts=v=>round((v.discount||0)+sum(v.items,p=>p.unitDiscount?round((p.wholeRupees?rupees(p.originalPrice,p.count):round(p.originalPrice*p.count))-p.sum):0))
const reportRows=d.staff?.map(u=>{const list=bills.filter(e=>e.actor===u.id),n=list.filter(e=>e.type==='sale').length;return [u.name,n,net(v=>v.total,list),net(v=>v.cash,list),net(v=>v.total-v.cash-(v.credit||0),list),net(discounts,list),list.length-n,n?round(net(v=>v.total,list)/n):0]})
const nBills=bills.filter(e=>e.type==='sale').length
const details=[['Credit issued (net)',rs(net(v=>v.credit||0))],['Invoices',nBills],['Average bill',rs(nBills?sales/nBills:0)],['Cash',rs(net(v=>v.cash))],['Card',rs(net(v=>['Split','Card'].includes(v.method)?v.total-v.cash:0))],['Bank / QR',rs(net(v=>['Bank transfer','Bank Transfer','QR'].includes(v.method)?v.total:0))],['Discounts',rs(net(discounts))],['Returns',rs(sum(bills.filter(e=>e.type==='refund'),e=>e.data.total))],['Expenses',rs(expenses)]]
const filterRows=(...cells)=>cells.join(' ').toLowerCase().includes(q.trim().toLowerCase())
const headers=['Staff','Bills','Net sales','Cash','Other','Discounts','Refunds','Average']
return <div className="app"><nav><ShoppingBasket color="#c4f479"/>{nav.map(([name,Icon],i)=>(admin||i<5)&&<button key={name} title={navName(i)} aria-label={navName(i)} className={page===i?'on':''} onClick={()=>path(i)}><Icon/></button>)}<div style={{flex:1}}/><button title="Shortcuts" onClick={()=>show('Shortcuts')}><Keyboard/></button><button title="Lock F6" onClick={lock}><LockKeyhole/></button></nav>
<div className="workspace"><header><h2>{page===0?t('Create Transaction','නව විකිණීම'):navName(page)}</h2>{!desktop&&page===0&&<TransactionClock/>}<Status info={d}/>{d.hosted&&!localLogin&&<button className="offline-action" onClick={()=>networkMode(!paused)}>{paused?'Go online':'Work offline'}</button>}<button aria-label="Printer settings" title="Printer settings" onClick={()=>show('Printer')}><Printer/></button><button onClick={toggle}><Languages/>{si?'EN':'සිං'}</button><button onClick={lock}>{me.name}<LockKeyhole/></button></header>
{failedPrint&&!printJob&&<div className="offline-note print-warning" role="alert">
 <Printer/><span><b>Check printer · {failedPrint.sale.data.invoice}</b> {failedPrint.reason} Check paper before retrying.</span>
 <button onClick={()=>show('Printer')}>Printer settings</button>
 <button onClick={()=>directPrint(failedPrint.sale,failedPrint.copy)}>Retry print</button>
 <button aria-label="Dismiss printer warning" onClick={()=>setFailedPrint(null)}><X/></button>
</div>}
{(d.offline||d.localCount>0)&&<div className="offline-note"><Cloud/>{d.localCount||0} changes waiting · {d.localError||(localLogin?'Sign in online with the same account to sync':d.offline?'Offline · saved on this device':'Waiting to sync')}
{localLogin?<button onClick={lock}>Sign in</button>:<button onClick={()=>networkMode(false)}>{paused?'Go online':'Retry sync'}</button>}</div>}
{page===0&&!opened?<div className="gate"><div className="ds-box"><Clock size={36}/><h2>Open a shift to start selling</h2><p>{me.name} · {d.reg}</p><p>{d.offline?'Open a shift on this device. Sign in online later to sync.':'Count the opening cash in your drawer and enter the amount.'}</p><button className="primary" onClick={()=>show('Open shift')}>Open shift</button><button onClick={()=>path(4)}>Shift history</button></div></div>:page===0?<div className="sale"><section className="catalog"><div className="row"><label className="search"><Search/><input ref={input} value={q} placeholder={t('Search products… (F2)','භාණ්ඩ සොයන්න')} onChange={e=>{search(e.target.value);highlight(0);category('')}}/></label><label className="search"><ScanLine/><input inputMode="numeric" placeholder="Barcode or SKU" title="Enter 0 for a manual item" ref={scan}/></label><button className="green" onClick={()=>code(scan.current.value)}>Add</button><button onClick={()=>path(1)}><PauseCircle/>{navName(1)}</button></div>
<div className="row scroll">{['',...desktop?[]:[pinnedTab],...new Set<string>(active.map(p=>p.category))].map(c=><button className={c===cat?'chosen':''} key={c} onClick={()=>{category(c);search('');highlight(0)}}>{c===pinnedTab?<><Pin size={14}/>{t('Pinned','මුලට')}</>:label(c)||t('All products','සියලු භාණ්ඩ')}{c===cat&&<b>{visible.length}</b>}</button>)}</div>
<div className="cards">{visible.map((p,i)=>{
const product=<button key={p.id} title={[p.name,p.si,rs(p.price)+' / '+p.unit,p.qty+' '+t('in stock','තොගයේ')].join(' · ')} className={'product '+(q&&i===index?'chosen':'')} onClick={()=>add(p)}><div className="image">{p.image?<img loading="lazy" decoding="async" referrerPolicy="no-referrer" style={{objectFit:"contain",background:"white"}} src={p.image} onError={e=>{if(!e.currentTarget.src.endsWith('/icon.svg'))e.currentTarget.src='/icon.svg'}}/>:<ShoppingBasket size={52}/>}<small className={p.qty<=p.min?'low':''}>{p.qty}</small></div><strong>{si?p.si:p.name}</strong><span>{si?p.name:p.si}</span><b>{rs(p.price)}{p.unit!=='Each'&&' / '+p.unit}</b><div><Plus/>{t('Add to cart','එකතු කරන්න')}</div></button>
if(desktop)return product
const pinned=ranks.has(p.id)
const title=(pinned?t('Unpin','ඉවත් කරන්න'):t('Pin first','මුලට ගන්න'))+' · '+(si?p.si:p.name)
return <div className="quick-product" key={p.id}>{product}
<button type="button" className="quick-pin" aria-pressed={pinned} title={title} aria-label={title} onClick={()=>togglePin(p.id)}><Pin size={15} fill={pinned?'currentColor':'none'}/></button></div>
})}</div>{!visible.length&&<p>{cat===pinnedTab?t('Tap the pin on any product to show it here.','භාණ්ඩයක් මුලට එක් කරන්න.'):products.length?'No matching products':'Add products in Products to start selling.'}</p>}</section>
<section className="cart"><div className="row"><h3>{t('Transaction details','බිල්පත')}</h3><b>{cart.length}</b><button disabled={!cart.length} onClick={hold}><PauseCircle/>{t('Hold','රඳවන්න')}</button></div><button onClick={()=>show('Customer')}><UserPlus/>{draft.customer||t('Add customer','පාරිභෝගිකයා')}<ChevronRight/></button>
<div className="items" ref={billList}>{!cart.length?<center><ShoppingBag size={32}/><h4>{t('Your sale is empty','භාණ්ඩ නැත')}</h4>{t('Scan a barcode or tap any item to ring up a sale','බාර්කෝඩය කියවන්න හෝ භාණ්ඩයක් තෝරන්න')}</center>:cart.map((p,i)=><section key={p.id} onClick={()=>select(i)} className={i===selected?'chosen':''}><div className="spread">{si?p.si:p.name}<strong>{rs(lineTotal(p))}</strong></div>
<button className={'line-off'+(p.unitDiscount?' applied':'')} onClick={()=>show('Item discount',{lineId:p.id,value:'',percent:false})}>
{p.unitDiscount?'−'+rs(p.unitDiscount)+' / '+p.unit+' · '+t('Edit discount','වට්ටම වෙනස් කරන්න'):t('Item discount','භාණ්ඩ වට්ටම')}</button>
<div className="row"><button onClick={()=>put(p,Math.max(0,p.count-1),true)}><Minus/></button><button onClick={()=>edit(p)}>{p.count} {p.unit}</button><button onClick={()=>put(p,1)}><Plus/></button><button onClick={e=>{e.stopPropagation();put(p,0,true)}}><Trash2/></button></div></section>)}</div>
<section><div className="spread">{t('Subtotal','උප එකතුව')}<span>{rs(subtotal)}</span></div><button disabled={!cart.length} onClick={()=>show('Discount',{value:''})}>{t('Discount','වට්ටම')} {rs(draft.discount||0)}</button><h3 className="spread">{t('Total','එකතුව')}<span>{rs(total)}</span></h3></section><button disabled={!total} className="primary" onClick={pay}>{t('Review & pay','ගෙවන්න')} · F9 <ArrowRight/></button></section></div>:
<div className="panel">
{page===1&&<><SearchBox {...{q,search}} placeholder="Find held sale by cashier or customer"/>{table(['Cashier','Held at','Items','Customer',''],d.held.filter(h=>filterRows(h.name,h.data.customer)).map(h=>[h.name,date(h.time),h.data.lines.length,h.data.customer,<div className="row">{me.id===h.actor&&<button onClick={async()=>{if(cart.length&&!await hold())return;send('resume',{id:h.id})}}>Resume</button>}{admin&&<button onClick={()=>show('Transfer',{id:h.id})}>Transfer</button>}</div>]))}</>}
{page===2&&<>{admin&&<button onClick={()=>exportCSV([['Invoice','Time','Type','Cashier','Method','Amount'],...history.filter(e=>['sale','refund'].includes(e.type)).map(e=>[e.data.invoice,date(e.time),e.type,e.name,e.data.method,e.data.total])])}>Export all sales</button>}<SearchBox {...{q,search}} placeholder="Invoice, customer or cashier"/>{salesTable(saleList.filter(e=>matchesInvoice(e,q.trim().toUpperCase())||[e.name,e.data.customer,e.data.invoice,e.data.offlineRef,day(e.time),e.data.method,...e.data.items.flatMap(p=>[p.name,p.si])].join(' ').toLowerCase().includes(q.toLowerCase())).reverse())}</>}
{(page===3||page===7)&&<><SearchBox {...{q,search}} placeholder="Search by name or phone"/><button className="green" onClick={()=>person(page===3?'Customer details':'Supplier')}><Plus/>Add {page===3?'customer':'supplier'}</button>{table(page===3?['Name','Phone',admin?'Credit balance':'Credit on my sales']:['Name','Phone'],(page===3?d.customers:d.suppliers).filter(c=>personMatch(c,q)).map(p=>page===3?[p.name,p.phone,rs(net(v=>v.credit||0,history.filter(e=>['sale','refund'].includes(e.type)&&e.data.customerId===p.id)))]:[p.name,p.phone]))}</>}
{page===7&&<><h3>Goods received</h3>{table(['GRN','Supplier','Reference','Item','Batch','Expiry','Qty','Cost','Paid','Due'],history.filter(e=>e.type==='purchase').reverse().map(e=>[e.id.slice(0,8),e.data.supplier,e.data.reason,e.data.name,e.data.batch,e.data.expiry,e.data.delta,rs(e.data.total),rs(e.data.paid),rs(e.data.balance)]))}</>}
{(page===4||page===11)&&!!d.localEntries?.length&&<details><summary>Waiting to sync ({d.localCount})</summary>
<p>Sync with the same account on this device. Do not enter these transactions again.</p>
{table(['Time','Action','Reference','Amount'],d.localEntries.map(e=>[date(e.time),e.type,e.reference,e.amount==null?'—':rs(e.amount)]))}</details>}
{page===4&&<ShiftPanel {...{d,shift,opened,admin,show,table,date}}/>}
{page===5&&<><Dash {...{d,day,path,opened,show,si}} report={(start,end)=>{since(start);until(end);path(9)}}/>
<div className="spread"><h3>Recent sales</h3><button onClick={()=>path(2)}>All sales <ArrowRight/></button></div>{salesTable(saleList.slice(-6).reverse())}</>}
{page===9&&<><div className="spread"><button className="primary" onClick={()=>path(0)}><ShoppingCart/>{navName(0)}<ArrowRight/></button>{range}</div>
<div className="stats">{[[t('Sales','විකුණුම්'),rs(sales)],['Gross profit',rs(gross)],['Net profit',rs(gross-expenses)],['Stock value',rs(sum(products,p=>p.cost*p.qty))],['Low stock',low.length],['Pending sync',d.pending],...details].map(([k,v])=><section key={k}>{label(k)}<h2>{v}</h2></section>)}</div>
<div className="spread"><h3>Cashier performance</h3><button onClick={()=>exportCSV([headers,...reportRows])}>Export CSV</button></div>{table(headers,reportRows)}
<h3>Products sold</h3>{table(['Product','Quantity','Before bill discounts','Cost'],products.map(p=>{const line=v=>v.items.find(l=>l.id===p.id);return [p.name,net(v=>line(v)?.count||0),rs(net(v=>line(v)?.sum||0)),rs(net(v=>(line(v)?.count||0)*(line(v)?.cost||0)))]}).filter(r=>r[1]))}
<h3>Categories</h3>{table(['Category','Before bill discounts','Cost'],[...new Set(bills.flatMap(e=>e.data.items.map(p=>p.category)))].map(c=>[c,rs(net(v=>sum(v.items.filter(p=>p.category===c),p=>p.sum))),rs(net(v=>sum(v.items.filter(p=>p.category===c),p=>p.cost*p.count)))]))}
<h3>Payment totals</h3>{table(['Method','Amount'],paymentMethods.map(m=>[m,rs(net(v=>{
 if(m==='Cash')return v.cash||0
 if(m==='Credit')return v.credit||0
 if(m==='Card'&&v.method==='Split')return v.total-v.cash
 return (v.method==='Bank transfer'?'Bank Transfer':v.method)===m?v.total:0
}))]))}</>}
{page===6&&admin&&<Products {...{products,show,path,t}}>
<ProductImport {...{products,refresh,table}}/>
<details><summary>Stock movements</summary>{table(['Time','Type','Product','Change','Reference','By'],history.filter(e=>['purchase','count','adjust'].includes(e.type)).reverse().map(e=>[date(e.time),e.type,e.data.name,e.data.delta,[e.data.supplier,e.data.reason].join(' '),e.name]))}</details></Products>}
{page===8&&<><div className="ds-box spread"><div><small>Expenses in period</small><h2>{rs(expenses)}</h2></div>{range}</div><SearchBox {...{q,search}} placeholder="Expense or cashier"/><button className="green" onClick={()=>show('Expense')}>Record expense</button>{table(['Date','Cashier','Expense','Amount'],filtered.filter(e=>e.type==='expense'&&filterRows(e.name,e.data.name)).reverse().map(e=>[date(e.time),e.name,e.data.name,rs(e.data.amount)]))}</>}
{page===10&&<><div className="ds-box spread"><h3>Staff access</h3><b>{d.staff.filter(u=>u.active).length} active · {d.staff.filter(u=>u.pin).length} with PIN</b></div><SearchBox {...{q,search}} placeholder="Staff name or role"/><button className="green" onClick={()=>show('Staff',{active:true})}>New cashier</button>{table(['Staff','Role','Status','PIN',''],d.staff.filter(u=>filterRows(u.name,u.role)).map(u=>[u.name,u.role,u.active?'Active':'Disabled',u.pin?'Set':'Not set',<button onClick={()=>show('Staff',{...u,pin:''})}>Edit / reset PIN</button>]))}</>}
{page===11&&<><h3>{d.dev?'Local development · cloud disabled':d.sync} · {d.hosted?d.localCount:d.pending} pending</h3>{d.error}{d.hosted?<p>IndexedDB on this device · Cloudflare sync</p>:<p>Last sync {d.last?date(+d.last):'—'}</p>}<div className="row">{!d.hosted&&!d.dev&&<button onClick={()=>send('sync')}>Retry sync</button>}<button onClick={()=>api('backup').then(b=>desktop?notice(b.saved?'Backup saved':'Backup canceled'):save(b,d.hosted?'register.json':'register.sqlite')).catch(e=>notice(e.message))}>{d.hosted?'Export register JSON':'Backup SQLite database'}</button></div>{table(['Register','Last contact','Pending','Authorization'],d.devices.map(r=>[r.register,r.seen||'—',r.waiting??d.pending,r.revoked?'Revoked':r.register===d.reg?'This register':desktop?'Cloud managed':<button onClick={()=>send('revoke',{device:r.device})}>Revoke</button>]))}
{table(['Pending event','Type'],d.queue.map(r=>[r.id,history.find(e=>e.id===r.id)?.type]))}</>}
{page===12&&<><SearchBox {...{q,search}} placeholder="Action, cashier, invoice or register"/>{table(['Date','Register','Actor','Action','Record','Approval'],[...history].reverse().filter(e=>filterRows(e.register,e.name,e.type,e.data.invoice,e.data.name)).map(e=>[date(e.time),e.register,e.name,e.type,e.data.invoice||e.data.name||e.id,e.data.approved]))}</>}
{page===14&&admin&&<Stocktake key={d.countDraft?.id||'new'} {...{d,table,exportCSV,send,busy,notice}}/>}
 {page===13&&<div className="sn-settings">
 <section className="sn-top">
  <div className="sn-mark"><ShoppingBasket/></div>
  <div><small>STORE PROFILE · {d.reg}</small><h2>{d.settings.name}</h2><p>{[d.settings.address,d.settings.phone].filter(Boolean).join(' · ')}</p></div>
  <button onClick={()=>show('Settings',d.settings)}>Edit store & receipt <ArrowRight/></button>
 </section>
 <section className="sn-tile">
  <h3><Printer/>Receipt printer</h3>
  <strong>{desktop?printerName||'Windows default':systemPrint?'System printer':localStorage.usbPrinterName||'USB printer'}</strong>
  <p>{desktop?'Windows driver':(systemPrint?'Browser print dialog':'Direct USB')+' · '+(paper==='384'?'58':'80')+' mm'}</p>
  <div><button className="green" onClick={()=>show('Printer')}>Printer settings</button><button onClick={testSlip}>Print test slip</button></div>
 </section>
 <section className="sn-tile">
  <h3><ReceiptText/>Bill details</h3>
  <strong>{d.settings.logo?'Custom logo':'Shop icon'} · Rs. · CODE128</strong>
  <p>{receiptFooter(d.settings.footer)}</p>
  <div><button onClick={()=>show('Settings',d.settings)}>Logo & footer</button><button disabled={!saleList.length} onClick={reprint}>Reprint last bill</button></div>
 </section>
 <section className="sn-tile">
  <h3><Cloud/>Offline & sync</h3>
  <strong>{d.sync} · {d.localCount||0} changes waiting</strong>
  <p>Sign in online once to save the catalog. Keep device data until all sales sync.</p>
  <div><button onClick={()=>path(11)}>Devices & backups</button>{d.hosted&&<button onClick={()=>networkMode(!paused)}>{paused?'Go online':'Work offline'}</button>}</div>
 </section>
 <section className="sn-tile">
  <h3><ShieldCheck/>Access & security</h3>
  <strong>{me.name} · Manual lock</strong>
  <p>Manage cashier PINs and access. Lock the register when leaving the counter.</p>
  <div><button onClick={()=>path(10)}>Manage staff</button><button onClick={()=>path(12)}>Audit log</button><button onClick={lock}>Lock now</button></div>
 </section>
 <section className="sn-tile">
  <h3><Languages/>Language & device</h3>
  <strong>{si?'සිංහල':'English'} · Asia/Colombo</strong>
  <InstallApp/>
  <div><button onClick={toggle}>{si?'Use English':'සිංහල භාවිත කරන්න'}</button></div>
 </section>
 <section className="sn-tile">
  <h3><Package/>Catalog & stock</h3>
  <strong>{products.filter(p=>!p.disabled).length} active products</strong>
  <p>Update bill names, pricing, minimum stock and inventory counts.</p>
  <div><button onClick={()=>path(6)}>Products</button><button onClick={()=>path(14)}>Stock count</button><button onClick={()=>path(7)}>Suppliers</button></div>
 </section>
 </div>}
</div>}</div>
{printJob&&<div className="print-job" data-narrow={!desktop&&paper==='384'}><Receipt {...printJob}/></div>}
{modal&&!printJob&&<div className={modal==='Product'?'shade pd-shade':'shade'}><div className="dialog" role="dialog" ><div className="spread"><h2>{modal==='Product'?(form.id?t('Edit product','භාණ්ඩය සංස්කරණය') : t('New product','නව භාණ්ඩයක්')):label(modal)}</h2><button aria-label="Close" onClick={()=>open(null)}><X/></button></div>
{modal==='Manual item'?<form className="editor" onSubmit={manualSubmit}>
 <label>{t('Price (Rs.)','මිල (රු.)')}<input autoFocus required type="number" inputMode="decimal" min="0.01" max="99999999.99" step="0.01" placeholder="0.00" value={form.price} onChange={e=>change('price',e.target.value)}/></label>
 <label>{t('Product name (optional)','භාණ්ඩයේ නම (අත්‍යවශ්‍ය නැත)')}<input maxLength={60} placeholder={t('Manual item','වෙනත් භාණ්ඩ')} value={form.name} onChange={e=>change('name',e.target.value)}/></label>
 <small>{t('This bill only · No stock changes','මෙම බිලට පමණි · තොගය වෙනස් නොවේ')}</small>
 <button className="primary" type="submit"><Plus/>{t('Add to bill','බිලට එකතු කරන්න')}</button>
</form>:modal==='Item discount'?target?<div className="item-off">
 <b>{si?target.si:target.name}</b>
 <div className="spread"><span>{rs(target.price)} / {target.unit}</span><span>× {target.count}</span></div>
 <div className="row">{[false,true].map(percent=><button key={String(percent)} className={form.percent===percent?'green':''} onClick={()=>set({...form,percent,value:''})}>{percent?'Percent (%)':'Rs. / '+target.unit}</button>)}</div>
 <div className="amount">{form.value||0}{form.percent?'%':' Rs.'}</div>
 <div className="spread"><span>{t('Line total','එකතුව')}</span><b>{reduction<target.price?rs(lineTotal({...target,unitDiscount:reduction})):'—'}</b></div>
 <Pad press={press}/>
 <div className="row">{!!target.unitDiscount&&<button onClick={()=>applyItemDiscount(0)}>Remove discount</button>}<button className="primary" onClick={confirm}>{t('Apply discount','වට්ටම යොදන්න')}</button></div>
</div>:<p>Item unavailable</p>:modal==='Choose variation'?<>
 <p><ScanLine size={16}/> {form.barcode}</p>
 <small>{t('↑ ↓ Move · Enter Select · Esc Cancel','↑ ↓ මාරු කරන්න · Enter තෝරන්න · Esc අවලංගු කරන්න')}</small>
 <div className="variant-list">{active.filter(p=>p.barcode===form.barcode).map((p,i)=>
  <button autoFocus={i===0} key={p.id} onClick={()=>add(p)}><span>{si?p.si:p.name}<small>{p.qty} {p.unit} in stock</small></span><strong>{rs(p.price)}{p.unit!=='Each'?' / '+p.unit:''}</strong></button>)}</div>
</>:modal==='Printer'?<>
 <div className="printer-card"><Printer/><div><b>Thermal receipt printer</b><p>System printer or direct USB</p></div></div>
 {desktop?<div className="windows-print">
  <b>Windows desktop · Silent printing</b>
  <p>Choose the 80 mm Xprinter installed in Windows. Use the test slip before billing.</p>
  <label>Receipt printer<select value={printerName} onChange={e=>{selectPrinter(e.target.value);localStorage.receiptPrinter=e.target.value}}>
   <option value="">Windows default printer</option>
   {printerName&&!printerList.some(p=>p.name===printerName)&&<option value={printerName}>{printerName} (unavailable)</option>}
   {printerList.map(p=><option key={p.name} value={p.name}>{p.label}{p.standard?' (default)':''}</option>)}
  </select></label>
  <button onClick={readPrinters}>Refresh printers</button>
 </div>:<>
   <label>Connection<select value={systemPrint?'system':'usb'} onChange={e=>{localStorage.snRoute=e.target.value;setSystemPrint(e.target.value==='system');setUsbStatus('')}}>
    <option value="system">System printer · Browser</option>
    <option value="usb">Direct USB · WebUSB</option>
   </select></label>
   <div className="sn-grid">
    <label>Paper width<select value={paper} onChange={e=>{localStorage.paperDots=e.target.value;setPaper(e.target.value)}}><option value="576">80 mm · 576 dots</option><option value="384">58 mm · 384 dots</option></select></label>
    {!systemPrint&&<label>Feed after bill<select defaultValue={localStorage.snFeed||5} onChange={e=>localStorage.snFeed=e.target.value}>{[2,3,4,5,6,7,8].map(n=><option key={n} value={n}>{n} lines</option>)}</select></label>}
   </div>
   {systemPrint?<div className="sn-help">
    <b>Print from your browser</b>
    <p>Choose Print test slip, then select your receipt printer and the matching roll size in the print dialog. Set margins to None and turn off headers and footers.</p>
   </div>:<>
   <label className="row"><input type="checkbox" defaultChecked={localStorage.snCut!=='off'} onChange={e=>localStorage.snCut=e.target.checked?'on':'off'}/>Cut paper after printing</label>
   <p>Pair once in Chrome. Use a USB OTG cable on Android. For a printer installed in Windows, choose System printer above.</p>
   <button disabled={connecting} onClick={async()=>{
    setConnecting(true);setUsbStatus('')
    try{setUsbStatus('USB connection verified · '+await choosePrinter())}
    catch(e){setUsbStatus(e.name==='NotFoundError'?'No printer selected. Check power, USB access and the cable.':e.message)}
    finally{setConnecting(false)}
   }}>{connecting?'Checking USB…':'Connect USB printer'}</button>
   </>}
   {usbStatus&&<p role="status">{usbStatus}</p>}
  {!systemPrint&&!usbStatus&&localStorage.usbPrinter&&<p>Saved printer · {localStorage.usbPrinterName||'USB printer'}</p>}
 </>}
 <button className="primary" disabled={connecting} onClick={testSlip}><Printer/>Print test slip</button>
 <button onClick={reprint} disabled={!saleList.length}>Reprint last sale</button>
</>:
modal==='Payment complete'?<>
<p>{form.sale.data.invoice}</p>
<h2 className="spread">{form.sale.data.method==='Credit'?t('Credit balance','ණය ශේෂය'):t('Change due','ඉතිරි මුදල')} <strong>{rs(form.sale.data.method==='Credit'?form.sale.data.credit:form.sale.data.change)}</strong></h2>
<button autoFocus className="primary" onClick={()=>path(0)}>{t('Next sale','ඊළඟ විකිණීම')}</button>
</>:modal==='Receipt'?<><Receipt {...form}/><button className="primary" onClick={()=>directPrint(form.sale,form.copy??false)}><Printer/>{t('Print receipt','බිල්පත මුද්‍රණය කරන්න')}</button><button onClick={()=>path(0)}>{t('Back to sale','විකිණීමට ආපසු')}</button></>:modal==='Customer'?<><button onClick={()=>{saveDraft({customer:'',customerId:''});open(null)}}>Walk-in customer</button>{d.customers.map((c,i)=><button key={i} onClick={()=>{saveDraft({customer:c.name,customerId:c.id});open(null)}}>{c.name} · {c.phone}</button>)}<button onClick={()=>person('Customer details')}>New customer</button></>:modal==='Shortcuts'?table(['Key','Action'],[['F2','Search'],['F3','Customer'],['F4 / F5','Quantity / weight'],['F6','Lock'],['F7 / F8','Hold / retrieve'],['F9 / F10','Payment / print'],['F11 / F12','Fullscreen / POS'],['Ctrl + P','Last receipt'],['+ / − / Delete','Edit selected line'],['Esc','Back']]):
modal==='Payment'?<>
<h2 className="spread">{t('Total','එකතුව')}<span>{rs(total)}</span></h2>
<div className="row payment-methods">{paymentMethods.map(m=><button className={form.method===m?'green':''} key={m} onClick={()=>set({...form,method:m,showPad:false,confirm:false,focus:'received',received:'',cash:''})}>{label(m)}</button>)}</div>
{form.confirm?<h3>Admin PIN · {'●'.repeat(form.approval?.length||0)}</h3>:<>
{isCredit&&<><People people={d.customers} selected={draft.customer} pick={c=>saveDraft({customer:c.name,customerId:c.id})}/>
<div className="row credit-options">
 <button onClick={()=>change('received','')}>{t('Full credit','සම්පූර්ණ ණය')}</button>
 <button onClick={()=>change('received',String(round(total/2)))}>{t('Pay half','අඩක් ගෙවන්න')}</button>
 <b>{creditDue>0?t('Credit balance','ණය ශේෂය')+' '+rs(creditDue):t('Use Cash for full payment','සම්පූර්ණ ගෙවීමට මුදල් තෝරන්න')}</b>
</div></>}
{['Cash','Credit'].includes(form.method)&&<><button className="amount" onClick={()=>set({...form,focus:'received',showPad:!form.showPad})}>{isCredit?t('Paid now','දැන් ගෙවූ මුදල'):t('Received','ලැබුණු මුදල')} {form.received||'0'}</button><div className="row">{form.method==='Cash'&&['Exact',100,200,500,1000,2000,5000,10000].map(n=><button key={n} onClick={()=>change('received',String(n==='Exact'?cash:n))}>{n}</button>)}</div>{form.method==='Cash'&&<b>{received>=cash?t('Change','ඉතිරි මුදල'):'Remaining'} {rs(Math.abs(received-cash))}</b>}</>}</>}
{(form.confirm||form.method==='Cash'||isCredit&&form.showPad)&&<Pad press={press} pin={form.confirm}/>}
<button className="primary" disabled={busy||invalidPayment} onClick={()=>finish(true)}>{t('Complete & print','ගෙවා මුද්‍රණය කරන්න')} · F10</button><button disabled={busy||invalidPayment} onClick={()=>finish(false)}>{t('Complete without print','මුද්‍රණය නොකර අවසන් කරන්න')}</button></>:form.p||modal==='Discount'?<>
<strong>{form.p?.name||'Bill discount (Rs.)'}</strong><div className="amount">{form.value||0} {form.unit}</div>{form.p&&form.unit!=='Each'&&<div className="row">{[form.p.unit,form.p.unit==='kg'?'g':'ml'].map(v=><button className={v===form.unit?'green':''} key={v} onClick={()=>change('unit',v)}>{v}</button>)}</div>}<Pad press={press}/><button className="primary" onClick={confirm}>{t('Confirm','තහවුරු කරන්න')}</button></>:
modal==='Product'?<ProductEditor key={form.id||'new'} {...{form,products,send,busy,t,show}} close={()=>open(null)}/>:<Editor {...{modal,form,change,d,admin,send,busy,notice}}/>}
</div></div>}</div>}
function Editor({modal,form,change,d,admin,send,busy,notice}){


const original=modal==='Refund'&&d.history.find(e=>e.id===form.id); const config={
Staff:'name pin? active',Settings:'name address phone email? footer? logo',Purchase:'supplier amount cost paid? reason batch? expiry?',Count:'amount reason',Adjust:'amount reason',Supplier:'name contact? phone? address? email?', 'Customer details':'name phone?','Cash in':'amount reason','Cash out':'amount reason',Expense:'name amount','Open shift':'amount','Close shift':'amount',Refund:'reason damaged'+(desktop&&!admin?' approval':''),Transfer:'target'}
const labels={si:'Sinhala name',qty:'Opening stock',price:'Selling price',min:'Low stock threshold',mrp:'MRP',pin:'New 6-digit PIN',approval:'Admin PIN',amount:({'Open shift':'Opening cash (Rs.)','Close shift':'Counted cash (Rs.)',Count:'Physical stock',Adjust:'Stock change (+ / −)',Purchase:'Quantity received'})[modal]||'Amount (Rs.)',reason:modal==='Purchase'?'Invoice reference':'Reason'}
const options={unit:['Each','kg','L'],supplier:d.suppliers?.map(s=>s.name),target:d.staff?.filter(u=>u.active).map(u=>u.id)}
const action=({'Cash in':'deposit','Cash out':'withdraw','Customer details':'customer','Open shift':'open','Close shift':'close'})[modal]||modal.toLowerCase()
return <form className="editor" onSubmit={e=>{e.preventDefault();send(action)}}>{['Count','Purchase','Adjust'].includes(modal)&&<b>{form.name} · {form.qty} on hand</b>}
{original&&<><b>Return quantities · {original.data.invoice}</b>{original.data.items.map(p=><label key={p.id}>{p.name} ({p.unit})<input required type="number" min="0" step={p.unit==='Each'?1:0.001} value={form.counts[p.id]} onChange={e=>change('counts',{...form.counts,[p.id]:+e.target.value})}/></label>)}</>}{config[modal].split(' ').map(k=>{
const f=k.replace('?',''),numeric='price mrp qty min cost amount paid'.split(' ').includes(f),secret=['pin','approval'].includes(f)
if(f==='qty'&&form.id||f==='active'&&form.role==='ADMIN')return null
return <label key={k}>{labels[f]||f}
{f==='footer'?<textarea rows={4} value={form[f]??''} onChange={e=>change(f,e.target.value)}/>:options[f]?<select required value={form[f]??''} onChange={e=>change(f,e.target.value)}><option value="">Select {f}</option>{options[f].map(v=><option value={v} key={v}>{f==='target'?d.staff.find(u=>u.id===v).name:v}</option>)}</select>:['image','logo'].includes(f)?<input type="file" accept="image/*" onChange={e=>{const file=e.target.files[0];if(!file)return;if(file.size>1500000)return notice('Choose an image under 1.5 MB');const reader=new FileReader();reader.onload=()=>change(f,reader.result);reader.readAsDataURL(file)}}/>:['active','disabled','damaged'].includes(f)?<input type="checkbox" checked={!!form[f]} onChange={e=>change(f,e.target.checked)}/>:<input required={!k.endsWith('?')} type={numeric?'number':f==='expiry'?'date':secret?'password':'text'} step="any" autoComplete="off" value={form[f]??''} onChange={e=>change(f,numeric&&e.target.value!==''?Number(e.target.value):e.target.value)}/>}</label>})}<button disabled={busy} className="primary">{['Open shift','Close shift','Cash in','Cash out'].includes(modal)?modal:'Save'}</button></form>}
createRoot(document.getElementById('root')).render(<App/>)

