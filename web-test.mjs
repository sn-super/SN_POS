import assert from 'node:assert/strict'
import fs from 'node:fs'
import vm from 'node:vm'
import {DatabaseSync} from 'node:sqlite'
import 'fake-indexeddb/auto'
import {prepare,updateCatalog,forgetKey,unlock,enqueue,pending,acknowledge} from './offline.ts'
import {createRegister} from './register.js'

let livePage
const listeners={},cache=new Map()
const store={
 async addAll(requests){for(const r of requests)cache.set(r.url,fs.readFileSync('dist'+(r.url==='/'?'/index.html':r.url)))},
 match:path=>cache.get(path)
}
const self={addEventListener:(name,fn)=>listeners[name]=fn,skipWaiting(){},clients:{claim(){}}}
vm.runInNewContext(fs.readFileSync('dist/sw.js','utf8'),{self,AbortSignal,Response,fetch:async(req,options)=>{
 assert.equal(options.cache,'no-store')
 if(!livePage)throw Error('Offline')
 return livePage
},caches:{open:()=>store,keys:()=>[]},Request:class{constructor(url){this.url=url}},URL,location:{origin:'https://pos.test'}})
for(const type of ['install','activate'])await new Promise(resolve=>listeners[type]({waitUntil:resolve}))
async function offlineGet(path){
 const result=await new Promise(resolve=>listeners.fetch({request:{url:'https://pos.test'+path,method:'GET'},respondWith:resolve}))
 assert.ok(result.length)
 return result
}
const html=await offlineGet('/?source=android')
for(const [,file] of html.toString().matchAll(/(?:src|href)="(\/[^"]+)"/g))await offlineGet(file)
for(const n of [192,512])assert.equal((await offlineGet('/icon-'+n+'.png')).readUInt32BE(16),n)
const navigate=path=>new Promise(resolve=>listeners.fetch({request:{url:'https://pos.test'+path,method:'GET',mode:'navigate'},respondWith:resolve}))
assert.deepEqual(fs.readFileSync('dist/web-print/index.html'),html)
for(const path of ['/','/web-print/']){
 livePage=new Response('updated',{headers:{'Content-Type':'text/html; charset=utf-8'}})
 assert.equal(await navigate(path),livePage)
 livePage=new Response('unavailable',{status:503})
 assert.equal(await navigate(path),html)
 livePage=null
 assert.equal(await navigate(path),html)
}
console.log('Verified fresh online navigation, offline fallback and Android icons')
const db=new DatabaseSync(':memory:')
db.transaction=fn=>()=>{db.exec('begin');try{const r=fn();db.exec('commit');return r}catch(e){db.exec('rollback');throw e}}
const credentials={email:'test@example.invalid',password:crypto.randomUUID()}
const config={db,env:{ADMIN_EMAIL:credentials.email,ADMIN_PASSWORD:credentials.password},key:crypto.randomUUID(),hosted:true,reg:'REG-01'}
let handle=createRegister(config),token=''
async function call(action,body={}){
 let value
 await handle({params:{action},headers:{authorization:token},body},{status(){return this},json(v){value=v}})
 return value
}
token=(await call('login',credentials)).token
assert.ok(token)
await call('settings',{name:'Test',minutes:1,background:'remove'})
const before=await call('state')
assert.equal(before.settings.name,'Test')
assert.equal(before.settings.minutes,0)
assert.equal(before.settings.background,undefined)
handle=createRegister(config)
assert.equal((await call('state')).me.id,'Admin')
const real=Date.now
Date.now=()=>real()+2*86400000
assert.equal((await call('state')).me.id,'Admin')
Date.now=real
Object.defineProperty(globalThis,'localStorage',{value:{},configurable:true})
await prepare(credentials,before)
await call('product',{name:'Tea',si:'තේ',barcode:'007',disabled:false,price:15,cost:10,mrp:20,category:'Test',unit:'Each',qty:20,min:2})
const missingShift={request:crypto.randomUUID(),lines:[],method:'Cash'}
assert.match((await call('sale',missingShift)).error,/Open a shift/)
await assert.rejects(enqueue(before,missingShift),/shift/)
assert.ok((await call('deposit',{amount:10,reason:'Float'})).error)
await call('open',{amount:500})
assert.ok((await call('withdraw',{amount:10,reason:'  '})).error)
assert.equal((await call('deposit',{amount:50,reason:'Change'})).data.reason,'Change')
await call('withdraw',{amount:10,reason:'Delivery'})
assert.equal((await call('close',{amount:540})).data.expected,540)
const start=await call('open',{amount:100})
assert.match((await call('sale',{...missingShift,shiftId:'old'})).error,/another shift/)
const after=await call('state')
assert.equal(after.products.length,1)
await updateCatalog(after)
forgetKey()
Date.now=()=>real()+2*86400000
const offline=await unlock(credentials)
Date.now=real
assert.equal(offline.me.role,'USER')
assert.equal(offline.products[0].barcode,'007')
const request=crypto.randomUUID()
await enqueue(offline,{request,lines:[{id:offline.products[0].id,count:1}],discount:0,total:15,received:15,method:'Cash'})
assert.equal((await pending(after)).length,1)
await acknowledge(after,request)
assert.equal((await pending(after)).length,0)
const change={confirm:'REPLACE PRODUCTS',previous:after.products,products:[after.products[0],{...after.products[0],barcode:'008',unit:'kg'}]}
assert.ok((await call('replace-catalog',{...change,products:[after.products[0],after.products[0]]})).error)
assert.equal((await call('state')).products.length,1)
assert.equal((await call('replace-catalog',change)).count,2)
handle=createRegister(config)
assert.deepEqual((await call('state')).products.map(p=>p.barcode),['007','008'])
assert.ok((await call('replace-catalog',change)).error)
{
 const p=(await call('state')).products[0]
 const photo={...p,image:'https://cargillsonline.com/VendorItems/MenuItems/example.jpg'}
 const add=row=>call('product-photos',{photos:[row]})
 assert.equal((await add({...photo,updated:0})).added,0)
 assert.ok((await add({...photo,image:'https://example.org/test'})).error)
 assert.equal((await add({...photo,price:99999})).added,1)
 const saved=(await call('state')).products[0]
 assert.deepEqual(saved,{...photo,updated:saved.updated})
 assert.equal((await add({...saved,image:photo.image+'2'})).added,0)
}
console.log('Verified catalog rollback, replacement, replay and one-time limit')
{
 const base=(await call('state')).products[0]
 const large={...base,id:undefined,name:'Tea · Large',si:'තේ · Large',variation:'Large',price:28,mrp:28,qty:8}
 assert.ok((await call('product',{...large,variation:''})).error)
 assert.equal((await call('product',large)).type,'product')
 assert.ok((await call('product',{...large,variation:' LARGE '})).error)
 handle=createRegister(config)
 const state=await call('state')
 const pair=state.products.filter(p=>p.barcode===base.barcode)
 assert.equal(pair.length,2)
 await prepare(credentials,state)
 const local=await unlock(credentials)
 const sale={lines:pair.map(p=>({id:p.id,count:1})),request:crypto.randomUUID(),total:43,received:43,method:'Cash'}
 const ticket=await enqueue(local,sale)
 assert.deepEqual(ticket.data.items.map(i=>i.price),[15,28])
 const row=(await pending(state)).find(r=>r.payload.request===sale.request)
 const result=await call('sale',row.payload)
 assert.equal(result.type,'sale',result.error)
 assert.equal(result.data.items[1].si,large.si)
 assert.deepEqual((await call('state')).products.filter(p=>p.barcode===base.barcode).map(p=>p.qty),[base.qty-1,7])
 await acknowledge(state,sale.request)
 const discounted={...sale,request:crypto.randomUUID(),lines:[{id:base.id,count:2,unitDiscount:3},{id:pair[1].id,count:1}],discount:2,total:50,received:50}
 await assert.rejects(enqueue(local,discounted),/approval/)
 for(const unitDiscount of [-1,15,3.111]){
  assert.ok((await call('sale',{...discounted,lines:[{id:base.id,count:2,unitDiscount}]})).error)
 }
 assert.equal((await call('hold',discounted)).data.lines[0].unitDiscount,3)
 const saved=await enqueue(state,discounted)
 assert.equal(saved.data.items[0].sum,24)
 const pendingItem=(await pending(state)).find(r=>r.payload.request===discounted.request)
 const paid=await call('sale',pendingItem.payload)
 assert.equal(paid.data.total,50)
 assert.equal(paid.data.items[0].price,12)
 assert.equal(paid.data.items[1].price,28)
 assert.equal(paid.data.items[0].originalPrice,15)
 const refund=await call('refund',{id:paid.id,request:crypto.randomUUID(),reason:'Test',counts:{[base.id]:1}})
 assert.equal(refund.data.subtotal,12)
 const rest=await call('refund',{id:paid.id,request:crypto.randomUUID(),reason:'Test'})
 assert.equal(refund.data.total+rest.data.total,50)
 await acknowledge(state,discounted.request)
 console.log('Verified per-item discounts, held bill, offline approval, sync and partial refunds')
 console.log('Verified same-barcode variations, offline prices, receipt and independent quantities')
}
{
 const before=await call('state')
 const manual=(price,name='Manual item')=>({manual:true,id:'manual:'+crypto.randomUUID(),name,si:name==='Manual item'?'වෙනත් භාණ්ඩ':name,price,count:1})
 const weighed=before.products.find(p=>p.unit==='kg')
 const rounded={wholeRupees:true,request:crypto.randomUUID(),method:'Cash',received:400,total:381,
  lines:[manual(125.25),manual(125.50),manual(125.75),{id:weighed.id,count:0.25,unitDiscount:1}]}
 await assert.rejects(enqueue(before,{...rounded,total:380}),/total/)
 const localBill=await enqueue(before,rounded)
 assert.deepEqual(localBill.data.items.map(p=>p.sum),[125,126,126,4])
 const queued=(await pending(before)).find(r=>r.payload.request===rounded.request)
 const paid=await call('sale',queued.payload)
 assert.equal(paid.data.change,19)
 assert.deepEqual(paid.data.items,localBill.data.items)
 assert.equal(paid.data.savings,localBill.data.savings)
 const partial=await call('refund',{id:paid.id,request:crypto.randomUUID(),reason:'Test',counts:{[weighed.id]:0.125}})
 const rest=await call('refund',{id:paid.id,request:crypto.randomUUID(),reason:'Test'})
 assert.equal(partial.data.total,2)
 assert.equal(partial.data.total+rest.data.total,381)
 await acknowledge(before,rounded.request)
 console.log('Verified whole rupees per web item, discounted weights, offline replay, change and refunds')
 const lines=[manual(123.45),manual(45,'පොල්'),manual(75)]
 for(const invalid of [manual(0),manual(-1),manual(1.123),{...manual(10),id:before.products[0].id}]){
  assert.ok((await call('draft',{lines:[invalid]})).error)
 }
 const held=await call('hold',{lines})
 assert.equal(held.data.lines[0].price,123.45)
 const resumed=await call('resume',{id:held.id})
 assert.equal(resumed.data.lines[1].name,'පොල්')
 const request=crypto.randomUUID()
 const ticket=await enqueue(before,{lines,method:'Cash',total:243.45,received:250,request})
 assert.equal(ticket.data.items[0].si,'වෙනත් භාණ්ඩ')
 const payload=(await pending(before)).find(r=>r.payload.request===request).payload
 const sale=await call('sale',payload)
 assert.equal(sale.data.total,243.45)
 assert.equal(sale.data.items[1].si,'පොල්')
 assert.equal(sale.data.change,6.55)
 await acknowledge(before,request)
 assert.deepEqual((await call('state')).products,before.products)
 const refund=await call('refund',{id:sale.id,request:crypto.randomUUID(),reason:'Test'})
 assert.equal(refund.data.total,243.45)
 assert.deepEqual((await call('state')).products,before.products)
 console.log('Manual items, hold/resume, offline sync, refund and unchanged inventory verified')
}
await call('lock')
assert.equal((await call('state')).error,'Session locked')
console.log('Verified session restart, manual lock, offline login, updated catalog and queued sale')

import {stripTypeScriptTypes} from 'node:module'
import * as storage from './offline.ts'
const ui=fs.readFileSync('main.tsx','utf8')
const apiSource=stripTypeScriptTypes(ui.slice(ui.indexOf('let current:any'),ui.indexOf('const round=n=>')))
let attempts=0
const sandbox={...storage,desktop:false,window:{addEventListener(){}},navigator:{onLine:true},localStorage,AbortController,setTimeout,clearTimeout,DOMException,token:'sample',catalog:'',catalogStatus(){},fetch:async()=>{attempts++;throw Error('Network down')},state:after}
vm.runInNewContext(apiSource+'\ncurrent=state;globalThis.call=api',sandbox)
const payload={lines:[{id:after.products[0].id,count:1}],total:15,received:15,method:'Cash'}
const failed=await sandbox.call('sale',{...payload,request:crypto.randomUUID()})
assert.equal(failed.data.provisional,true)
assert.equal((await sandbox.call('state')).localCount,1)
assert.equal(attempts,1)
vm.runInNewContext('manualOffline=true;retryAfter=0',sandbox)
await sandbox.call('sale',{...payload,request:crypto.randomUUID()})
assert.equal((await sandbox.call('state')).localCount,2)
assert.equal(attempts,1)
console.log('Verified checkout on lost connection and manual offline mode with network indicator online')

// Exercise the complete hosted protocol with an isolated device and a new register.
{
 const isolated=new DatabaseSync(':memory:')
 isolated.transaction=fn=>()=>{isolated.exec('begin');try{const r=fn();isolated.exec('commit');return r}catch(e){isolated.exec('rollback');throw e}}
 handle=createRegister({...config,db:isolated,reg:'REG-02'})
 token=(await call('login',credentials)).token
 await call('product',{name:'Coffee',si:'කෝපි',barcode:'101',disabled:false,price:100,mrp:100,cost:50,category:'Test',unit:'Each',qty:20,min:1})
 const initial=await call('state')
 await prepare(credentials,initial)
 forgetKey()
 const cached=await unlock(credentials)
 const view=async()=>storage.display(cached,await pending(cached),true)
 const stage=async(type,b)=>storage.queueAction(await view(),type,{...b,request:crypto.randomUUID()})
 const start=await stage('open',{amount:100})
 await assert.rejects(stage('open',{amount:10}),/shift/)
 await stage('deposit',{amount:30,reason:'Float'})
 await stage('withdraw',{amount:5,reason:'Transport'})
 const client=await stage('customer',{name:'Customer',phone:'077'})
 const credit={method:'Credit',received:40,total:100,customerId:client.id,customer:'Customer',lines:[{id:cached.products[0].id,count:1}],shiftId:start.id}
 await storage.saveLocalDraft(cached,credit)
 assert.deepEqual(await storage.localDraft(cached),credit)
 const bill=await stage('sale',credit)
 assert.equal(await storage.localDraft(cached),undefined)
 assert.equal(bill.data.credit,60)
 assert.equal((await view()).products[0].qty,19)
 const end=await stage('close',{amount:165})
 assert.equal(end.data.expected,165)
 await assert.rejects(stage('sale',credit),/shift/)
 const queue=await pending(await unlock(credentials))
 assert.deepEqual(queue.map(r=>r.event.type),['open','deposit','withdraw','customer','sale','close'])
 for(const row of queue){
  for(let n=0;n<2;n++){
   const result=await call(row.event.type,row.payload)
   assert.equal(result.id,row.event.id,result.error)
  }
 }
 const synced=await call('state')
 assert.equal(synced.customers.length,1)
 assert.equal(synced.products[0].qty,19)
 assert.equal(synced.history.find(e=>e.id===end.id).data.expected,165)
 assert.equal(storage.display(synced,queue,false).products[0].qty,19)
 assert.equal((await call('open',{...queue[0].payload,request:crypto.randomUUID()})).error.includes('Shift changed'),true)
 await prepare(credentials,synced)
 for(const row of queue)await acknowledge(synced,row.event.id)
 assert.equal((await pending(synced)).length,0)
 const restored=await unlock(credentials)
 assert.equal(restored.history.find(e=>e.id===bill.id).data.credit,60)
 assert.equal(restored.history.find(e=>e.id===bill.id).data.items[0].cost,undefined)
 assert.equal(storage.latestShift(restored).type,'close')
 isolated.close()
 console.log('Verified offline shift, cash movements, draft recovery, new credit customer and idempotent replay')
}

{
 const access=await storage.offlineStatus()
 assert.equal(access.available,true)
 assert.equal(access.mode,'email')
 const database=await new Promise((resolve,reject)=>{
  const request=indexedDB.open('sn-register',1)
  request.onsuccess=()=>resolve(request.result)
  request.onerror=()=>reject(request.error)
 })
 const edit=fn=>new Promise((resolve,reject)=>{
  const tx=database.transaction('local','readwrite')
  tx.oncomplete=resolve
  tx.onabort=()=>reject(tx.error)
  fn(tx.objectStore('local'))
 })
 await edit(s=>{
  const read=s.get('unlock')
  read.onsuccess=()=>{s.put(read.result,'previousUnlock');s.delete('unlock')}
 })
 assert.equal((await storage.offlineStatus()).backup,true)
 const backup=await unlock(credentials)
 assert.equal(backup.recovered,true)
 assert.equal(backup.reg,'REG-02')
 await assert.rejects(unlock({...credentials,password:'not-correct'}),/last successful/)
 await edit(s=>s.delete('previousUnlock'))
 assert.equal((await storage.offlineStatus()).available,false)
 await assert.rejects(unlock(credentials),/No offline copy/)
 database.close()
 console.log('Verified backup-only unlock, wrong password rejection and missing local data')
}
