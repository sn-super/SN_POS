import {productRanker} from './search'
import React,{useState,useRef} from 'react'
import {Package,Search,Plus,Pencil,ChevronLeft,ChevronRight,EyeOff,TriangleAlert,PackageX,ImagePlus,Check,X,ClipboardList,ArrowUpDown} from 'lucide-react'
import './products.css'

const money=n=>'Rs. '+Number(n).toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:2})
const categories=products=>Array.from(new Set<string>(products.map(p=>p.category))).sort()
const status=p=>p.disabled?3:p.qty<=0?2:p.qty<=p.min?1:0
const unit=p=>p.unit==='Each'?'each':p.unit
function Thumbnail({p}){
 const [broken,fail]=useState('')
 return <span className="pd-thumb">{p.image&&broken!==p.image?<img loading="lazy" alt="" src={p.image} onError={()=>fail(p.image)}/>:<Package/>}</span>
}

export function Products({products,show,path,t,children}){
 const [q,search]=useState(''),[category,choose]=useState(''),[filter,select]=useState(0),[page,go]=useState(0),[sort,order]=useState('updated')
 const top=useRef<HTMLDivElement>(null)
 const term=q.trim().toLowerCase()
 const {matches,rows}=React.useMemo(()=>{
  const score=productRanker(term)
  const results=products.filter(p=>!category||p.category===category)
   .map(product=>({product,score:score(product)})).filter(result=>result.score>0)
  const matches=results.map(result=>result.product)
  const rows=results.filter(({product})=>!filter||filter===status(product))
   .sort((a,b)=>b.score-a.score||(sort==='name'?a.product.name.localeCompare(b.product.name):sort==='qty'?a.product.qty-b.product.qty:sort==='price'?a.product.price-b.product.price:b.product.updated-a.product.updated||a.product.name.localeCompare(b.product.name)))
   .map(result=>result.product)
  return {matches,rows}
 },[products,category,term,filter,sort])
 const size=24,pages=Math.max(1,Math.ceil(rows.length/size)),current=Math.min(page,pages-1),start=current*size
 const labels=[t('All products','සියලු භාණ්ඩ'),t('Low stock','තොග අඩුයි'),t('Out of stock','තොග අවසන්'),t('Inactive','අක්‍රිය')]
 const flip=n=>{go(n);top.current?.scrollIntoView({block:'start'})}
 return <div className="pd" ref={top}>
  <div className="pd-tools"><label className="pd-find"><Search size={19}/><input aria-label="Search products" placeholder={t('Product, Sinhala name or barcode','නම හෝ බාර්කෝඩ්')} value={q} onChange={e=>{search(e.target.value);go(0)}}/>{q&&<button aria-label="Clear search" onClick={()=>{search('');go(0)}}><X/></button>}</label>
   <select aria-label="Category" value={category} onChange={e=>{choose(e.target.value);go(0)}}><option value="">{t('All categories','සියලු කාණ්ඩ')}</option>{categories(products).map(c=><option key={c}>{c}</option>)}</select>
   <button className="pd-new" onClick={()=>show('Product',{unit:'Each',qty:0,min:5,category:category||'General',cost:0})}><Plus/>{t('New product','නව භාණ්ඩයක්')}</button>
  </div>
  <div className="pd-stats">{[Package,TriangleAlert,PackageX,EyeOff].map((Icon,i)=><button key={i} aria-pressed={i===filter} onClick={()=>{select(i===filter?0:i);go(0)}}><Icon/><span>{labels[i]}</span><strong>{i?matches.filter(p=>status(p)===i).length:matches.length}</strong></button>)}</div>
  <div className="pd-bar"><b>{rows.length?start+1:0}–{Math.min(start+size,rows.length)} / {rows.length}</b>
   <label><ArrowUpDown size={16}/><select aria-label="Sort products" value={sort} onChange={e=>{order(e.target.value);go(0)}}><option value="updated">Recently updated</option><option value="name">Name A–Z</option><option value="qty">Lowest stock</option><option value="price">Highest price</option></select></label>
   <button onClick={()=>path(14)}><ClipboardList/>Stock count</button></div>
  <div className="pd-list">
   <div className="pd-row pd-head"><span>Product / Barcode</span><span>Category</span><span>Stock</span><span>Price</span><span>Actions</span></div>
   {rows.slice(start,start+size).map(p=><div className="pd-row" key={p.id}>
    <button className="pd-item" onClick={()=>show('Product',p)}><Thumbnail p={p}/><span><strong>{p.name}</strong>{p.si!==p.name&&<small lang="si">{p.si}</small>}<code>{p.barcode}</code></span></button>
    <span className="pd-cat">{p.category}</span>
    <span className={'pd-qty pd-q'+status(p)}>{p.disabled?labels[3]:p.qty+' '+unit(p)}</span>
    <strong className="pd-price">{money(p.price)}</strong>
    <div className="pd-actions"><button onClick={()=>show('Product',p)} aria-label={'Edit '+p.name}><Pencil/>{t('Edit','සකසන්න')}</button>
     <select aria-label={'Stock actions for '+p.name} value="" onChange={e=>{if(e.target.value)show(e.target.value,{id:p.id,cost:p.cost,name:p.name,qty:p.qty})}}><option disabled value="">Stock</option>{['Purchase','Count','Adjust'].map(a=><option key={a}>{a}</option>)}</select></div>
   </div>)}
   {!rows.length&&<div className="pd-empty">No matching products<button onClick={()=>{choose('');select(0);search('');go(0)}}>Clear filters</button></div>}
  </div>
  <div className="pd-pages"><button disabled={!current} aria-label="Previous page" onClick={()=>flip(current-1)}><ChevronLeft/></button>{current+1} / {pages}<button disabled={current>=pages-1} aria-label="Next page" onClick={()=>flip(current+1)}><ChevronRight/></button></div>
  {children}
 </div>
}

export function ProductEditor({form,products,send,busy,close,t,show}){
 const suffix=form.variation?' · '+form.variation:''
 const base=v=>suffix&&v?.endsWith(suffix)?v.slice(0,-suffix.length):v
 const [p,set]=useState<any>({...form,name:base(form.name),si:base(form.si)}),[error,warn]=useState(''),[loading,wait]=useState(false)
 const siblings=products.filter(v=>v.id!==p.id&&v.barcode===p.barcode?.trim())
 const original=products.find(v=>v.id===form.id)
 const change=(k,v)=>{warn('');set(old=>({...old,[k]:v}))}
 const field=(k,label,numeric=false,optional=false)=><label>{label}<input type={numeric?'number':'text'} inputMode={numeric?'decimal':undefined} required={!optional} step={numeric?(k==='min'||k==='qty'?(p.unit==='Each'?1:.001):.01):undefined} min={numeric?k==='price'?0.01:0:undefined} value={p[k]??''} list={k==='category'?'product-categories':undefined} onChange={e=>change(k,e.target.value)}/></label>
 const mrp=p.mrp==null||p.mrp===''?Number(p.price):Number(p.mrp)
 const stale=form.id&&(!original||original.updated!==form.updated)
 async function photo(file){
  if(!file)return
  wait(true)
  const src=URL.createObjectURL(file)
  try{
   const img=new Image();img.src=src;await img.decode()
   const c=document.createElement('canvas'),scale=Math.min(1,600/Math.max(img.width,img.height))
   c.width=Math.max(1,Math.round(img.width*scale));c.height=Math.max(1,Math.round(img.height*scale))
   const ctx=c.getContext('2d');ctx.fillStyle='white';ctx.fillRect(0,0,c.width,c.height);ctx.drawImage(img,0,0,c.width,c.height)
   change('image',c.toDataURL('image/jpeg',.84))
  }catch{warn('Choose a valid product photo.')}finally{URL.revokeObjectURL(src);wait(false)}
 }
 function submit(e){
  e.preventDefault()
  if(stale||loading||busy)return
  const name=p.name.trim(),barcode=p.barcode.trim()
  if(!name||!barcode||!p.category.trim())return warn('Enter a name, category and barcode.')
  const variation=(p.variation||'').trim()
  const key=v=>(v||'').normalize('NFC').trim().replace(/\s+/g,' ').toLowerCase()
  if(siblings.length&&!variation&&(!original||original.barcode!==barcode||original.variation))return warn('Enter a variation name for this shared barcode.')
  if(siblings.some(v=>key(v.variation)===key(variation)))return warn('This variation already exists for this barcode.')
  const tag=variation?' · '+variation:''
  if(mrp<Number(p.price))return warn('Regular price must be at least the selling price.')
  send('product',{...p,variation,name:name+tag,barcode,si:(p.si?.trim()||name)+tag,disabled:!!p.disabled,price:Number(p.price),cost:Number(p.cost),min:Number(p.min),qty:Number(p.qty),mrp})
 }
 return <form className="pd-form" onSubmit={submit}>
  <div className="pd-body">
   <div className="pd-photo"><Thumbnail p={p}/><div><label className="pd-upload"><ImagePlus size={18}/>{loading?'Loading…':p.image?'Change photo':'Add photo'}<input type="file" accept="image/*" disabled={loading} onChange={e=>{photo(e.target.files[0]);e.target.value=''}}/></label>{p.image&&<button type="button" onClick={()=>change('image','')}>Remove photo</button>}</div>
    <label className="pd-active"><input type="checkbox" checked={!p.disabled} onChange={e=>change('disabled',!e.target.checked)}/>{p.disabled?'Inactive':'Active'}</label></div>
   <h4>Product details</h4>
   <div className="pd-fields">{field('name','Product name')}{field('si','සිංහල නම · Bill name',false,true)}{field('barcode','Barcode')}{field('category','Category')}
   <datalist id="product-categories">{categories(products).map(c=><option key={c} value={c}/>)}</datalist>
   {field('aliases','Search keywords',false,true)}<label>Selling unit<select value={p.unit} onChange={e=>change('unit',e.target.value)}><option value="Each">Each</option><option value="kg">Kilogram (kg)</option><option value="L">Litre (L)</option></select></label></div>
   <div className="variant-panel">
    <div className="spread"><h4>Variations</h4>{original&&<button type="button" disabled={busy||loading||stale} onClick={()=>{
     if((JSON.stringify(p)!==JSON.stringify({...form,name:base(form.name),si:base(form.si)}))&&!confirm('Discard unsaved edits and add a variation?'))return
     show('Product',{...original,name:base(original.name),si:base(original.si),id:undefined,updated:undefined,price:'',mrp:'',variation:'',qty:0,disabled:false})
    }}><Plus/>Add variation</button>}</div>
    <label>Variation name<input maxLength={60} value={p.variation||''} placeholder="e.g. Small, 500 g, Premium" onChange={e=>change('variation',e.target.value)}/></label>
    <small>Same barcode, separate price and stock. The variation appears on the bill.</small>
    {siblings.map(v=><div className="spread" key={v.id}><span>{v.name}{v.disabled?' (inactive)':''}</span><b>{money(v.price)}</b></div>)}
   </div>
   <h4>Pricing · Rs.</h4><div className="pd-fields pd-pricing">{field('cost','Cost',true)}{field('price','Selling price',true)}{field('mrp','Regular price',true,true)}</div>
   <div className="pd-info">Profit per {unit(p)} <b>{Number(p.cost)>0?money(Number(p.price||0)-Number(p.cost)):"Enter cost"}</b></div>
   <h4>Inventory</h4><div className="pd-fields">{form.id?<label>Current stock<output>{original?.qty} {unit(original||p)}</output></label>:field('qty','Opening stock',true)}{field('min','Low stock alert',true)}</div>
   {form.id&&<small>Use Stock → Count or Adjust in the product list to change quantity.</small>}
  </div>
  <div className="pd-save">{(stale||error)&&<div role="alert">{stale?'This product changed. Reopen it before saving.':error}</div>}
   <button type="button" disabled={busy} onClick={close}>Cancel</button><button className="green" disabled={loading||busy||!!stale}><Check/>{busy?'Saving…':t('Save product','සුරකින්න')}</button></div>
 </form>
}
