// Default shortcuts use product names, never prices or shop-specific IDs.
export function defaultPriority(p){
 const names=[p.name,p.si].map(s=>(s||'').trim().toLowerCase())
 if(names.some(n=>/^(potatoes|potato|ala|අල|අර්තාපල්)$/.test(n)))return 4
 if(names.some(n=>/^(red lentils?( \(dhal\))?|dhal|dal|parippu|පරිප්පු|රතු පරිප්පු)$/.test(n)))return 3
 if(names.some(n=>/^((white |brown )?sugar|seeni|සීනි|සුදු සීනි|දුඹුරු සීනි)$/.test(n)))return 2
 if(names.some(n=>/^(?:(?:wheat|atta|plain|all.purpose) )?flour\b|^(?:පාන් පිටි|තිරිඟු පිටි|පාන්පිටි|පිටි)(?:\s|$)/.test(n)))return 1
 return /^(vegetables?|fresh vegetables?|එළවළු)$/i.test(p.category.trim())?0:-1
}
export function readPins(key){
 try{
  const v=JSON.parse(localStorage.getItem(key)||'null')
  if(Array.isArray(v?.first)&&Array.isArray(v?.hidden))return v as {first:string[],hidden:string[]}
 }catch{}
 return {first:[] as string[],hidden:[] as string[]}
}
export function pinRanks(active,prefs){
 const ranks=new Map<string,number>(),hidden=new Set(prefs.hidden)
 for(const p of active){
  const rank=defaultPriority(p)
  if(rank>=0&&!hidden.has(p.id))ranks.set(p.id,rank)
 }
 prefs.first.forEach((id,i)=>ranks.set(id,5+prefs.first.length-i))
 return ranks
}
