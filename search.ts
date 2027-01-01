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
const common=[[/\bcarrots?\b/,'karat karet kerat carrot'],[/\bpotato(es)?\b|අර්තාපල්/,'ala alaa අල'],[/\bsugar\b/,'seeni sini siini'],[/\brice\b/,'haal sahal'],[/\bonions?\b/,'lunu loonu'],[/\blentils?\b|\bdhal\b/,'parippu paripu dhal dal'],[/\bmilk\b/,'kiri'],[/\bcoconut\b/,'pol'],[/\beggs?\b/,'biththara bittara'],[/\bchill?i/,'miris'],[/\bfish\b/,'maalu malu'],[/\bsalt\b/,'lunu'],[/\btea\b/,'the thee'],[/\bgarlic\b/,'sudu luunu'],[/\bflour\b/,'piti paan piti pan piti flour']] as const
const normalize=(s:string)=>s.normalize('NFC').toLowerCase().replace(/[\u200c\u200d]/g,'').replace(/[^\p{L}\p{M}\p{N}]+/gu,' ').trim()
const words=(s:string)=>s?s.split(/ +/):[]
function buildIndex(p){
 const names=[p.name||'',p.si||''].map(normalize)
 const aliases=normalize(p.aliases||'')
 const extras=normalize(common.filter(([pattern])=>names.some(name=>pattern.test(name))).map(([,alias])=>alias).join(' '))
 const primary=names.flatMap(name=>[name,normalize(roman(name))])
 const secondary=[aliases,normalize(roman(aliases)),extras]
 const primaryWords=new Set(primary.flatMap(words))
 const secondaryWords=new Set(secondary.flatMap(words))
 const allWords=[...new Set([...primaryWords,...secondaryWords])]
 const phonetic=[...new Set(allWords.map(simple))]
 return {primary,primaryWords,secondaryWords,allWords,phonetic}
}
const indexes=new WeakMap<object,ReturnType<typeof buildIndex>>()
function indexFor(p){
 let index=indexes.get(p)
 if(!index){index=buildIndex(p);indexes.set(p,index)}
 return index
}
function oneEdit(a:string,b:string){
 if(Math.abs(a.length-b.length)>1)return false
 if(a.length>b.length)return oneEdit(b,a)
 let i=0
 while(i<a.length&&a[i]===b[i])i++
 if(a.length!==b.length)return a.slice(i)===b.slice(i+1)
 return a.slice(i+1)===b.slice(i+1)||a[i]===b[i+1]&&a[i+1]===b[i]&&a.slice(i+2)===b.slice(i+2)
}
export function productRanker(term:string){
 const raw=term.trim().toLowerCase(),query=normalize(raw)
 if(!raw)return ()=>1
 if(!query)return ()=>0
 const tokens=words(query).map(token=>({token,key:simple(roman(token))}))
 const potato=/^(ala|alaa|අල)$/.test(query)
 return p=>{
  const codes=[p.barcode,p.id].map(value=>String(value||'').toLowerCase())
  if(codes.includes(raw))return 1000
  if(/^\d+$/.test(raw))return codes.some(code=>code.includes(raw))?100:0
  const index=indexFor(p)
  if(potato&&index.primary.some(name=>/^(potatoes?|අර්තාපල්|අල)$/.test(name)))return 900
  if(index.primary.includes(query))return 800
  let score=0
  for(const {token,key} of tokens){
   if(index.primaryWords.has(token))score+=60
   else if(index.secondaryWords.has(token))score+=55
   else if(index.phonetic.includes(key))score+=50
   else if(index.allWords.some(word=>word.startsWith(token)))score+=40
   else if(key.length>=2&&index.phonetic.some(word=>word.startsWith(key)))score+=30
   else if(token.length>=3&&index.allWords.some(word=>word.includes(token)))score+=20
   else if(key.length>=4&&/^[a-z]+$/.test(key)&&index.phonetic.some(word=>word.length>=4&&oneEdit(key,word)))score+=10
   else return 0
  }
  return score/tokens.length
 }
}
export function personMatch(c,q){
 const term=q.trim().toLowerCase(),name=c.name.toLowerCase()
 return !term||name.includes(term)||simple(roman(name)).includes(simple(roman(term)))||(/^[\d +()-]+$/.test(term)&&String(c.phone||'').replace(/\D/g,'').includes(term.replace(/\D/g,'')))
}
