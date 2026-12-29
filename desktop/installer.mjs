import fs from 'node:fs'
import {execFileSync} from 'node:child_process'
import path from 'node:path'
import {createHash} from 'node:crypto'
import {unzipSync} from 'fflate'
const out='../dist/windows/'
const sha=b=>createHash('sha256').update(b).digest('hex')
async function get(url){
 const response=await fetch(url,{headers:{'User-Agent':'SN-POS-Windows-build'},signal:AbortSignal.timeout(100000)})
 if(!response.ok)throw Error('HTTP '+response.status+' '+new URL(url).host)
 return response
}
const release=await (await get('https://api.github.com/repos/electron/electron/releases/latest')).json()
const asset=release.assets.find(a=>a.name==='electron-'+release.tag_name+'-win32-x64.zip')
if(!asset?.digest?.startsWith('sha256:'))throw Error('Electron release missing SHA-256 digest')
console.log('Electron runtime',release.tag_name)
const binary=Buffer.from(await (await get(asset.browser_download_url)).arrayBuffer())
if('sha256:'+sha(binary)!==asset.digest)throw Error('Electron download checksum mismatch')
for(const [f,bytes] of Object.entries(unzipSync(binary))){
 if(f.endsWith('/')||f.includes('..')||path.isAbsolute(f))continue
 const dest=path.join('runtime',f)
 fs.mkdirSync(path.dirname(dest),{recursive:true})
 fs.writeFileSync(dest,bytes)
}
const root='https://deb.debian.org/debian/pool/main/n/nsis/'
const index=await (await get(root)).text()
for(const [pkg,arch] of [['nsis-common','all'],['nsis','amd64']]){
 const name=index.split('href="').map(p=>p.split('"')[0]).find(x=>x.startsWith(pkg+'_3.08-')&&x.endsWith('_'+arch+'.deb'))
 if(!name)throw Error('NSIS package not available')
 fs.writeFileSync(pkg+'.deb',Buffer.from(await (await get(root+name)).arrayBuffer()))
 execFileSync('dpkg-deb',['-x',pkg+'.deb','compiler'])
}
const nsis=path.resolve('compiler/usr/share/nsis')
execFileSync('compiler/usr/bin/makensis',['-V2','installer.nsi'],{env:{...process.env,NSISDIR:nsis},stdio:'inherit'})
const exe=fs.readFileSync('SN-POS-Setup.exe')
if(exe.length<40000000||exe.toString('ascii',0,2)!=='MZ')throw Error('Unexpected installer output')
const manifest={name:'SN-POS-Setup.exe',runtime:release.tag_name,sha256:sha(exe),size:exe.length,parts:[]}
for(let start=0;start<exe.length;start+=16000000){
 const name='setup-'+manifest.parts.length+'.bin'
 fs.writeFileSync(out+name,exe.subarray(start,start+16000000))
 manifest.parts.push(name)
}
fs.writeFileSync(out+'installer.json',JSON.stringify(manifest))
console.log('Windows installer built',JSON.stringify(manifest))
