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
  const barcode=raw.replace(/^'(?=\d+$)/,'')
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
   const p={name,si:name,category:category||'General',barcode,aliases:'',image:'',unit,disabled:/^(no|false|0|inactive)$/i.test(active),price,mrp,cost:amount(buy,'Cost price'),qty:amount(stock,'Stock',3),min:amount(low,'Minimum stock',3)}
   products.push(p)
   codes.add(key(barcode));names.add(key(name));if(id)ids.add(id)
  }catch(e){issues.push([i+2,name,barcode,e.message])}
 }
 return {products,issues}
}
