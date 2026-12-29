import {createRegister} from './register.js'
import {openRegister} from './database.mjs'
import {randomBytes,randomUUID} from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'

const origin='https://sn-pos.hello-snsuper.workers.dev'
async function post(action,body,token='',signal=AbortSignal.timeout(20000)){
 let response
 try{
  response=await fetch(origin+'/api/'+action,{
   method:'POST',redirect:'error',signal,
   headers:{'Content-Type':'application/json',Origin:origin,Authorization:token},
   body:JSON.stringify(body)
  })
 }catch{throw Error('Cloud offline. Check internet access and retry.')}
 const data=await response.json().catch(()=>null)
 if(!response.ok||!data)throw Error(data?.error||'Cloud unavailable ('+response.status+')')
 return data
}

export function desktopBackend({directory,protection,chooseBackup,request=post,portable=false}){
 const config=path.join(directory,'register.config')
 const file=path.join(directory,'register.sqlite')
 const secret=()=>randomBytes(32).toString('hex')
 let handle,db,starting,configData
 function save(value){
  fs.writeFileSync(config+'.new',protection.encryptString(JSON.stringify(value)),{flush:true,mode:0o600})
  fs.renameSync(config+'.new',config)
 }
 async function connect(body){
  if(!protection.isEncryptionAvailable())throw Error('Windows account encryption is unavailable.')
  if(fs.existsSync(file)&&!fs.existsSync(config))throw Error('Restore the matching register.config file before opening this database.')
  const cfg=fs.existsSync(config)?JSON.parse(protection.decryptString(fs.readFileSync(config))):{terminal:randomUUID(),deviceKey:secret(),pinKey:secret()}
  if(cfg.register&&!fs.existsSync(file)&&cfg.activated)throw Error('Database missing. Restore the matching SQLite backup. Do not start a new invoice sequence.')
  if(!cfg.register||!cfg.activated){
   if(!body?.authorize||!body.email||!body.password)throw Error('Authorize the PC with your online shop administrator account.')
   save(cfg)
   const login=await request('login',{email:body.email,password:body.password})
   try{
    const pair=await request('pair-terminal',{terminal:cfg.terminal,deviceKey:cfg.deviceKey},login.token)
    cfg.register=pair.register
    save(cfg)
   }finally{await request('lock',{},login.token).catch(()=>{})}
  }
  configData=cfg
  db=await openRegister(file,chooseBackup,portable)
  db.exec('CREATE TABLE IF NOT EXISTS meta(k TEXT PRIMARY KEY,v TEXT)')
  db.prepare('INSERT OR IGNORE INTO meta VALUES(?,?)').run('device',cfg.terminal)
  if(db.prepare('SELECT v FROM meta WHERE k=?').get('device').v!==cfg.terminal)throw Error('This database belongs to another register.')
  const cloud={rpc:(_,body)=>({abortSignal:async signal=>{
   try{return {data:await request('terminal-sync',body,cfg.deviceKey,signal)}}
   catch(error){return {error}}
  }})}
  handle=createRegister({db,env:{DEVICE_NAME:'Windows POS'},reg:cfg.register,key:cfg.pinKey,desktop:true,cloud})
 }
 async function invoke(action,body={},token=''){
  if(!handle){
   if(!fs.existsSync(config)||!fs.existsSync(file)||!JSON.parse(protection.decryptString(fs.readFileSync(config))).activated){
    if(action==='info')return {desktop:true,reg:'Windows',enrolled:false,sync:'Setup'}
    if(action!=='login'||!body.authorize)throw Error('Use the administrator email to activate this PC.')
   }
   if(!starting)starting=connect(body).finally(()=>{starting=null})
   await starting
  }
  let status=200,data
  await handle({params:{action},body,headers:{authorization:token}},{
   status(n){status=n;return this},json(v){data=v}
  })
  if(status!==200){
   if(!configData.activated){handle=null;db.stopSync?.();db.close();db=null}
   throw Error(data?.error||'Operation failed')
  }
  if(action==='login'&&!configData.activated){configData.activated=true;save(configData)}
  return data
 }
 return {invoke,close:()=>{db?.stopSync?.();db?.close()}}
}
