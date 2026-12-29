import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import {randomBytes,randomUUID} from 'node:crypto'
import {openRegister} from './stage/database.mjs'
import {desktopBackend} from './stage/backend.mjs'
import {createRegister} from './stage/register.js'

for(const portable of [false,true]){
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'pos-check-'))
 const password=randomBytes(24).toString('hex'),email='test@example.invalid'
 const db=await openRegister(path.join(dir,'cloud.sqlite'),null,portable)
 const handle=createRegister({db,env:{ADMIN_EMAIL:email,ADMIN_PASSWORD:password},hosted:true,reg:'REG-01',key:randomBytes(32).toString('hex')})
 let online=true,drop=false
 async function request(action,body,token){
  if(!online)throw Error('Offline')
  let data,status=200
  await handle({params:{action},body,headers:{authorization:token}},{json:x=>data=x,status(n){status=n;return this}})
  if(status!==200)throw Error(data.error)
  if(drop&&action==='terminal-sync'&&body.batch.length){drop=false;throw Error('Lost acknowledgement')}
  return data
 }
 const {token}=await request('login',{email,password})
 const item=await request('product',{name:'Milk',si:'Milk',barcode:'001',category:'Dairy',unit:'Each',price:90,mrp:100,cost:50,qty:12,min:2},token)
 const options={directory:dir,request,portable,protection:{isEncryptionAvailable:()=>true,encryptString:s=>Buffer.from(s),decryptString:b=>b.toString()},chooseBackup:async()=>path.join(dir,'backup.sqlite')}
 let pc=desktopBackend(options)
 let login=await pc.invoke('login',{email,password,authorize:true})
 let v=await pc.invoke('state',{},login.token)
 assert.equal(v.products[0].qty,12)
 assert.equal(v.reg,'REG-02')
 assert.equal(v.desktop,true)
 const pin=String(100000+randomBytes(4).readUInt32BE()%900000)
 await pc.invoke('staff',{id:'Cashier1',name:'Teller',pin,active:true},login.token)
 online=false
 const b={request:randomUUID(),method:'Cash',received:200,total:180,lines:[{id:item.data.id,count:2}]}
 await pc.invoke('open',{amount:0},login.token)
 const sale=await pc.invoke('sale',b,login.token)
 assert.equal(sale.data.invoice,'REG02-000001')
 assert.equal((await pc.invoke('sale',b,login.token)).id,sale.id)
 assert.equal((await pc.invoke('backup',{},login.token)).saved,true)
 pc.close()
 pc=desktopBackend(options)
 const cashier=await pc.invoke('login',{pin})
 assert.equal((await pc.invoke('state',{},cashier.token)).products[0].qty,10)
 login=await pc.invoke('login',{email,password})
 assert.equal((await pc.invoke('state',{},login.token)).pendingSales,1)
 online=true;drop=true
 await pc.invoke('sync',{},login.token)
 await pc.invoke('sync',{},login.token)
 assert.equal((await request('state',{},token)).products[0].qty,10)
 assert.equal((await pc.invoke('state',{},login.token)).pendingSales,0)
 await request('open',{amount:0},token)
 await request('sale',{...b,request:randomUUID()},token)
 await pc.invoke('sync',{},login.token)
 assert.equal((await pc.invoke('state',{},login.token)).products[0].qty,8)
 const paired=(await request('state',{},token)).devices.find(d=>d.register==='REG-02')
 await assert.rejects(request('terminal-sync',{terminal:paired.device},'bad'))
 await request('revoke',{device:paired.device},token)
 await pc.invoke('sync',{},login.token)
 await assert.rejects(pc.invoke('state',{},login.token))
 pc.close();db.close()
 fs.rmSync(dir,{recursive:true,force:true})
 console.log('Verified pairing, offline restart, PIN, invoice, backup, replay, two-way sync and revocation, portable='+portable)
}

