import fs from 'node:fs'
import {deflateSync,crc32} from 'node:zlib'
import {createHash} from 'node:crypto'
const u32=n=>{const b=Buffer.alloc(4);b.writeUInt32BE(n);return b}
function chunk(name,data){
 const body=Buffer.concat([Buffer.from(name),data])
 return Buffer.concat([u32(data.length),body,u32(crc32(body))])
}
// Raster equivalents of the basket mark with Android maskable safe margins.
for(const size of [192,512]){
 const raw=Buffer.alloc(size*(size*3+1))
 const lines=[[12,26,52,26],[52,26,47,48],[47,48,17,48],[17,48,12,26],[20,26,28,13],[44,26,36,13],[25,33,25,41],[32,33,32,41],[39,33,39,41]]
 for(let y=0;y<size;y++)for(let x=0;x<size;x++){
  const px=(x+.5)*64/size,py=(y+.5)*64/size
  let dist=100
  for(const [a,b,c,d] of lines){
   const dx=c-a,dy=d-b,t=Math.max(0,Math.min(1,((px-a)*dx+(py-b)*dy)/(dx*dx+dy*dy)))
   dist=Math.min(dist,Math.hypot(px-a-dx*t,py-b-dy*t))
  }
  const f=Math.max(0,Math.min(1,(2-dist)*size/64+.5))
  raw.set([21+176*f,21+222*f,21+99*f],y*(size*3+1)+1+x*3)
 }
 const header=Buffer.concat([u32(size),u32(size),Buffer.from([8,2,0,0,0])])
 fs.writeFileSync('dist/icon-'+size+'.png',Buffer.concat([Buffer.from('89504e470d0a1a0a','hex'),chunk('IHDR',header),chunk('IDAT',deflateSync(raw)),chunk('IEND',Buffer.alloc(0))]))
}
// Older offline workers intercept / even with a query string. Give those
// registers a separate navigation path to load the current app once.
fs.mkdirSync('dist/web-print',{recursive:true})
fs.copyFileSync('dist/index.html','dist/web-print/index.html')
const paths=['/','/icon.svg','/icon-192.png','/icon-512.png','/manifest.webmanifest',...fs.readdirSync('dist/assets').filter(f=>/\.(js|css|woff2?|svg|png|webp)$/.test(f)).map(f=>'/assets/'+f)]
const hash=createHash('sha256')
for(const file of paths)hash.update(fs.readFileSync(file==='/'?'dist/index.html':'dist'+file))
const worker=fs.readFileSync('dist/sw.js','utf8')
fs.writeFileSync('dist/sw.js',worker.replace('/*bundle*/[]',JSON.stringify(paths)).replace('dev-version',hash.update(worker).digest('hex').slice(0,16)))
console.log('Offline assets:',paths.length)
