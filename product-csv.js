// Keep unfamiliar labels intact. Only suggest known names with optional pack sizes.
const foods=new Map(Object.entries({
 'chicken':'කුකුල් මස්','whole chicken':'සම්පූර්ණ කුකුළා','fresh chicken':'නැවුම් කුකුල් මස්','chicken breast':'චිකන් බ්‍රෙස්ට්','chicken wings':'චිකන් වින්ග්ස්','chicken legs':'කුකුල් කකුල්','chicken liver':'කුකුල් අක්මා','chicken sausages':'චිකන් සොසේජස්','chicken sausage':'චිකන් සොසේජස්','chicken meat':'කුකුල් මස්','chicken curry':'කුකුල් මස් කරිය','buddy chicken':'බඩී චිකන්','meat':'මස්','fish':'මාළු','pork':'ඌරු මස්','beef':'හරක් මස්','egg':'බිත්තර','eggs':'බිත්තර','white eggs':'සුදු බිත්තර','brown eggs':'දුඹුරු බිත්තර','egg tray':'බිත්තර තැටිය','milk':'කිරි','fresh milk':'නැවුම් කිරි','milk powder':'කිරිපිටි','butter':'බටර්','cheese':'චීස්','yoghurt':'යෝගට්','yogurt':'යෝගට්','curd':'මුදවපු කිරි','rice':'සහල්','white rice':'සුදු සහල්','red rice':'රතු සහල්','samba rice':'සම්බා සහල්','nadu rice':'නාඩු සහල්','sugar':'සීනි','white sugar':'සුදු සීනි','brown sugar':'දුඹුරු සීනි','salt':'ලුණු','flour':'පිටි','wheat flour':'තිරිඟු පිටි','rice flour':'හාල් පිටි','dhal':'පරිප්පු','red lentils':'රතු පරිප්පු','chilli powder':'මිරිස් කුඩු','curry powder':'තුනපහ කුඩු','turmeric powder':'කහ කුඩු','pepper':'ගම්මිරිස්','coconut oil':'පොල් තෙල්','coconut':'පොල්','coconut milk':'පොල් කිරි','bread':'පාන්','tea':'තේ','tea leaves':'තේ කොළ','coffee':'කෝපි','water':'වතුර','drinking water':'පානීය ජලය','onion':'ලූනු','big onion':'ලොකු ලූනු','potato':'අර්තාපල්','carrot':'කැරට්','tomato':'තක්කාලි','banana':'කෙසෙල්','garlic':'සුදු ලූනු','ginger':'ඉඟුරු','biscuits':'බිස්කට්','cream cracker':'ක්‍රීම් ක්‍රැකර්','maliban cream cracker':'මැලිබන් ක්‍රීම් ක්‍රැකර්','munchee cream cracker':'මන්චි ක්‍රීම් ක්‍රැකර්'
}))
export function billName(name,provided=''){
 if(provided.trim())return provided.trim()
 if(/[\u0D80-\u0DFF]/.test(name))return name
 const parts=name.match(/^(.+?)(\s*\(?\d+(?:\.\d+)?\s*(?:kg|g|ml|l|pcs|pack|gms)\)?)?$/i)
 if(!parts)return name
 const label=foods.get(parts[1].trim().toLowerCase().replace(/\s+/g,' '))
 return label?label+(parts[2]?' '+parts[2].trim():''):name
}
export function readProducts(source, existing) {
 const rows=[]
 let row=[],field='',quoted=false,closed=false
 for(const c of source.replace(/^\uFEFF/,'').replace(/\r\n?/g,'\n')+'\n'){
  if(quoted){
   if(c==='"'){quoted=false;closed=true}
   else field+=c
  }else if(c===','||c==='\n'){
   row.push(field.trim())
   field='';closed=false
   if(c==='\n'){if(row.some(Boolean))rows.push(row);row=[]}
  }else if(c==='"'&&(closed||!field)){
   if(closed)field+='"'
   quoted=true;closed=false
  }else if(closed||c==='"')throw Error('Check the CSV quotation marks near record '+(rows.length+1))
  else field+=c
 }
 if(quoted||rows.length<2||source.includes('\uFFFD'))throw Error('Choose a complete UTF-8 product CSV with at least one product.')
 const header=rows.shift().map(v=>v.toLowerCase())
 const sinhala=header.findIndex(v=>['sinhala name','product name (sinhala)','sinhala product name','product name (si)','සිංහල නම'].includes(v))
 const columns=['Barcode','Product Name','Category','Selling Unit','Selling Price (LKR)','Regular Price (LKR)','Cost Price (LKR)','Minimum Stock','Synced Stock on Hand','Active','Product ID']
 const indices=columns.map(k=>{
  const index=header.indexOf(k.toLowerCase())
  if(index<0||header.lastIndexOf(k.toLowerCase())!==index)throw Error('Missing or duplicate column: '+k)
  return index
 })
 const key=v=>String(v||'').trim().replace(/\s+/g,' ').toLowerCase()
 const codes=new Set(existing.map(p=>key(p.barcode))),names=new Set(existing.map(p=>key(p.name))),ids=new Set(existing.map(p=>p.id))
 const products=[],issues=[]
 for(const [i,cells] of rows.entries()){
  const [raw,name,category,u,sale,regular,buy,low,stock,active,id]=indices.map(j=>cells[j]||'')
  const barcode=raw.replace(/^'(?=\d+$)/,'')||(/^[a-z0-9_-]{1,80}$/i.test(id)?'SN-'+id:'')
  try{
   if(cells.length!==header.length)throw Error('Column count')
   if(!barcode||/^\d+(\.\d+)?e[+-]?\d+$/i.test(barcode)||!name)throw Error('Missing name or invalid barcode')
   if(codes.has(key(barcode))||names.has(key(name))||(id&&ids.has(id)))throw Error('Duplicate barcode, name or ID')
   const unit=/^(each|unit|units|ea|pieces?|pcs?|nos?|item|per piece|pack|packet)$/i.test(u)?'Each':/^(kg|kgs|kilograms?|per kg|weight)$/i.test(u)?'kg':/^(l|ltr|litres?|liters?|per litre)$/i.test(u)?'L':''
   if(!unit)throw Error('Unknown unit '+u)
   if(!/^(yes|no|true|false|1|0|active|inactive)$/i.test(active))throw Error('Active status')
   function amount(v,k,precision=2){
    const raw=v.replace(/^(rs\.?|lkr)\s*/i,'')
    const n=Number(raw.replaceAll(',',''))
    if(!/^(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d+)?$/.test(raw)||n>=1e8||Number(n.toFixed(precision))!==n)throw Error(k)
    return n
   }
   const price=amount(sale,'Selling price'),mrp=regular?amount(regular,'Regular price'):price
   if(price<0.01||mrp<price)throw Error('Check selling and regular prices')
   const p={name,si:billName(name,cells[sinhala]),category:category||'General',barcode,aliases:'',image:'',unit,disabled:/^(no|false|0|inactive)$/i.test(active),price,mrp,cost:amount(buy,'Cost price'),qty:amount(stock,'Stock',3),min:amount(low,'Minimum stock',3)}
   products.push(p)
   codes.add(key(barcode));names.add(key(name));if(id)ids.add(id)
  }catch(e){issues.push([i+2,name,barcode,e.message])}
 }
 return {products,issues}
}
