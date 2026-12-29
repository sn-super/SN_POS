const consonants=Object.fromEntries('ක:k ඛ:kh ග:g ඝ:gh ඟ:ng ච:ch ඡ:ch ජ:j ඣ:j ඤ:ny ඥ:gn ඦ:nj ට:t ඨ:th ඩ:d ඪ:dh ණ:n ඬ:nd ත:th ථ:th ද:d ධ:dh න:n ඳ:nd ප:p ඵ:ph බ:b භ:bh ම:m ඹ:mb ය:y ර:r ල:l ව:w ශ:sh ෂ:sh ස:s හ:h ළ:l ෆ:f'.split(' ').map(x=>x.split(':')))
const vowels={'අ':'a','ආ':'aa','ඇ':'ae','ඈ':'ae','ඉ':'i','ඊ':'ee','උ':'u','ඌ':'uu','එ':'e','ඒ':'e','ඔ':'o','ඕ':'o','ඓ':'ai','ඖ':'au','ං':'n','ඃ':'h'}
const signs={'්':'','ා':'aa','ැ':'ae','ෑ':'ae','ි':'i','ී':'ee','ු':'u','ූ':'uu','ෙ':'e','ේ':'e','ො':'o','ෝ':'o','ෛ':'ai','ෞ':'au','ෘ':'ru'}
function roman(input){
 const s=input.normalize('NFC').replace(/[\u200c\u200d]/g,'').toLowerCase()
 let out=''
 for(let i=0;i<s.length;i++){
  const c=s[i]
  out+=consonants[c]?consonants[c]+(s[i+1] in signs?signs[s[++i]]:'a'):(vowels[c]||c)
 }
 return out
}
const simple=s=>s.replace(/aa/g,'a').replace(/ee|ii/g,'i').replace(/oo|uu/g,'u').replace(/ae/g,'e').replace(/v/g,'w').replace(/([tdkbpg])h/g,'$1').replace(/([a-z])\1/g,'$1')
const common=[[/\bpotato(es)?\b|අර්තාපල්/,'ala alaa අල'],[/\bsugar\b/,'seeni sini'],[/\brice\b/,'haal sahal'],[/\bonions?\b/,'lunu loonu'],[/\blentils?\b|\bdhal\b/,'parippu'],[/\bmilk\b/,'kiri'],[/\bcoconut\b/,'pol'],[/\beggs?\b/,'biththara bittara'],[/\bchill?i/,'miris'],[/\bfish\b/,'maalu malu'],[/\bsalt\b/,'lunu'],[/\btea\b/,'the thee'],[/\bgarlic\b/,'sudu luunu'],[/\bflour\b/,'piti']] as const
const cache=new Map<string,string>()
function keywords(p){
 const text=[p.name,p.si,p.aliases,p.barcode].join(' ').toLowerCase()
 if(!cache.has(text)){
  const extra=common.filter(([re])=>re.test(text)).map(x=>x[1]).join(' ')
  const latin=roman(text+' '+extra)
  cache.set(text,[text,extra,latin,simple(latin)].join(' '))
 }
 return cache.get(text)!
}
export function rank(p,term){
 if(!term)return 1
 if(p.barcode===term)return 5
 const text=keywords(p),query=term.toLowerCase(),key=simple(roman(query))
 if(query==='ala'||query==='අල'){
  if(/\bpotato(es)?\b/.test(text)&&!text.includes('sweet'))return 5
 }
 if(text.split(/[\s,;/]+/).includes(query))return 4
 if(text.includes(query))return 3
 return key.length>1&&text.includes(key)?2:0
}
export function personMatch(c,q){
 const term=q.trim().toLowerCase(),name=c.name.toLowerCase()
 return !term||name.includes(term)||simple(roman(name)).includes(simple(roman(term)))||(/^[\d +()-]+$/.test(term)&&String(c.phone||'').replace(/\D/g,'').includes(term.replace(/\D/g,'')))
}
