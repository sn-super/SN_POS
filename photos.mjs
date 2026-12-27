import fs from 'node:fs'
const photos=["1518843875459-f738682238a6","1447175008436-054170c2e979","1518977676601-b53f82aba655","1508747703725-719777637510","1598030343246-eec71cb44231","1598030343246-eec71cb44231","1570586437263-ab629fccc818","1571771894821-ce9b6c11b08e","1517282009859-f000ec3b26fe"]
for(const [i,id] of photos.entries()){
 const file='public/'+['market',0,1,3,4,7,8,10,11][i]+'.jpg'
 if(fs.existsSync(file))continue
 const response=await fetch('https://images.unsplash.com/photo-'+id+(i?'?w=500&q=80':'?w=1600&q=90'))
 if(response.ok&&response.headers.get('content-type')?.startsWith('image/'))fs.writeFileSync(file,new Uint8Array(await response.arrayBuffer()))
 else console.warn('Unavailable',file)
}