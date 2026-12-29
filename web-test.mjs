import assert from 'node:assert/strict'
import fs from 'node:fs'
import vm from 'node:vm'
import {DatabaseSync} from 'node:sqlite'
import 'fake-indexeddb/auto'
import {prepare,updateCatalog,forgetKey,unlock,enqueue,pending,acknowledge} from './offline.ts'
import {createRegister} from './register.js'

const listeners={},cache=new Map()
const store={
 async addAll(requests){for(const r of requests)cache.set(r.url,fs.readFileSync('dist'+(r.url==='/'?'/index.html':r.url)))},
 match:path=>cache.get(path)
}
const self={addEventListener:(name,fn)=>listeners[name]=fn,skipWaiting(){},clients:{claim(){}}}
vm.runInNewContext(fs.readFileSync('dist/sw.js','utf8'),{self,caches:{open:()=>store,keys:()=>[]},Request:class{constructor(url){this.url=url}},URL,location:{origin:'https://pos.test'}})
for(const type of ['install','activate'])await new Promise(resolve=>listeners[type]({waitUntil:resolve}))
async function offlineGet(path){
 const result=await new Promise(resolve=>listeners.fetch({request:{url:'https://pos.test'+path,method:'GET'},respondWith:resolve}))
 assert.ok(result.length)
 return result
}
const html=await offlineGet('/?source=android')
for(const [,file] of html.toString().matchAll(/(?:src|href)="(\/[^"]+)"/g))await offlineGet(file)
for(const n of [192,512])assert.equal((await offlineGet('/icon-'+n+'.png')).readUInt32BE(16),n)
console.log('Verified offline launch and Android icons')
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
await call('product',{name:'Tea',si:'තේ',barcode:'007',price:15,cost:10,mrp:20,category:'Test',unit:'Each',qty:20,min:2})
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
await call('lock')
assert.equal((await call('state')).error,'Session locked')
console.log('Verified session restart, manual lock, offline login, updated catalog and queued sale')
