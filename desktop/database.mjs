import fs from 'node:fs'
import {createRequire} from 'node:module'
const require=createRequire(import.meta.url)

// Prefer the native SQLite engine. Some Electron distributions omit node:sqlite.
export async function openRegister(file,chooseBackup,portable=false){
 let native
 if(!portable){
  try{native=require('node:sqlite')}catch(err){if(err.code!=='ERR_UNKNOWN_BUILTIN_MODULE'&&err.code!=='MODULE_NOT_FOUND')throw err}
 }
 if(native){
  const db=new native.DatabaseSync(file)
  db.exec('PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; PRAGMA busy_timeout=5000')
  return {
   exec:sql=>db.exec(sql), prepare:sql=>db.prepare(sql),
   transaction:fn=>()=>{
    db.exec('BEGIN IMMEDIATE')
    try{const result=fn();db.exec('COMMIT');return result}
    catch(err){db.exec('ROLLBACK');throw err}
   },
   async backup(){
    const dest=await chooseBackup()
    if(!dest)return false
    if(dest.toLowerCase()===file.toLowerCase())throw Error('Choose another backup path')
    await native.backup(db,dest)
    return true
   },
   close:()=>db.close()
  }
 }
 const SQL=await require('./sqlite-asm.cjs')()
 const db=new SQL.Database(fs.existsSync(file)?fs.readFileSync(file):undefined)
 let transaction=false
 function save(){
  const tmp=file+'.new'
  fs.writeFileSync(tmp,db.export(),{flush:true,mode:0o600})
  fs.renameSync(tmp,file)
 }
 function read(sql,args){
  const stmt=db.prepare(sql)
  try{
   stmt.bind(args)
   const rows=[]
   while(stmt.step())rows.push(stmt.getAsObject())
   return rows
  }finally{stmt.free()}
 }
 return {
  exec(sql){db.run(sql);save()},
  prepare(sql){
   const all=(...args)=>read(sql,args)
   return {get:(...args)=>all(...args)[0],all,iterate:all,run(...args){
    db.run(sql,args)
    const changes=db.getRowsModified()
    if(!transaction)save()
    return {changes}
   }}
  },
  transaction:fn=>()=>{
   db.run('BEGIN');transaction=true
   let result
   try{result=fn();db.run('COMMIT')}
   catch(err){db.run('ROLLBACK');throw err}
   finally{transaction=false}
   try{save()}catch(err){
    db.close()
    throw Error('Could not save SQLite. Check free disk space and restart the register.')
   }
   return result
  },
  async backup(){
   const dest=await chooseBackup()
   if(!dest)return false
   if(dest.toLowerCase()===file.toLowerCase())throw Error('Choose another backup path')
   fs.copyFileSync(file,dest)
   return true
  },
  close:()=>db.close()
 }
}
