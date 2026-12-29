import fs from 'node:fs'
import {execFileSync} from 'node:child_process'
import {createHash} from 'node:crypto'
import {fileURLToPath} from 'node:url'
import path from 'node:path'
import {zipSync} from 'fflate'
import {createRequire} from 'node:module'
const require=createRequire(import.meta.url)
process.chdir(fileURLToPath(new URL('.',import.meta.url)))
const run=(cmd,args,options={})=>execFileSync(cmd,args,{stdio:'inherit',...options})
const pkg={name:'sn-super-mart-pos',productName:'SN Super Mart POS',version:'2.2.0',type:'module',main:'main.mjs'}
fs.rmSync('stage',{recursive:true,force:true})
fs.mkdirSync('stage')
for(const f of ['main.mjs','backend.mjs','database.mjs','preload.cjs','../register.js']){
 fs.copyFileSync(f,'stage/'+path.basename(f))
 run(process.execPath,['--check','stage/'+path.basename(f)])
}
fs.copyFileSync(require.resolve('sql.js/dist/sql-asm.js'),'stage/sqlite-asm.cjs')
fs.copyFileSync(path.join(path.dirname(require.resolve('sql.js/dist/sql-asm.js')),'..','LICENSE'),'stage/sqlite-license.txt')
fs.writeFileSync('stage/package.json',JSON.stringify(pkg))
fs.cpSync('../dist','stage/dist',{recursive:true,filter:f=>!f.includes('/windows/')&&!f.endsWith('/windows')})
run(process.execPath,['test.mjs'])
function files(dir,prefix){
 const result={}
 for(const file of fs.readdirSync(dir,{recursive:true})){
  const full=path.join(dir,file)
  if(fs.statSync(full).isFile())result[prefix+file.split(path.sep).join('/')]=fs.readFileSync(full)
 }
 return result
}
const zip=zipSync({...files('stage','app/'),'Install SN POS.cmd':fs.readFileSync('setup.cmd'),'READ-ME.txt':fs.readFileSync('READ-ME.txt')})
const out='../dist/windows/'
fs.mkdirSync(out,{recursive:true})
fs.writeFileSync(out+'SN-POS-Windows.zip',zip)
console.log('Setup ZIP built',zip.length,'bytes')
if(process.platform==='linux'&&process.env.SKIP_WINDOWS!=='1'){
 try{
  await import('./installer.mjs')
 }catch(e){console.warn('Optional standalone installer unavailable',e.message.slice(0,320))}
}
