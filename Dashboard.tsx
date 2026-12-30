import React,{useState} from 'react'
import {ArrowUpRight,ShoppingBag,Users,Wallet,Package,Clock,Keyboard,Search,X,ArrowDownLeft} from 'lucide-react'
import {personMatch} from './search'
const money=n=>'Rs. '+Number(n).toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:2})
const short=n=>Math.abs(n)>=1000?+(n/1000).toFixed(1)+'k':String(+n.toFixed(2))
const colors=['#131313','#b8ef76','#ffe4a3','#a6dfda','#afa4e4']
const methods=['Cash','Credit','QR','Card','Bank Transfer']
const sign=e=>e.type==='refund'?-1:1
const total=(list,f)=>list.reduce((n,e)=>n+sign(e)*f(e.data),0)
export function SearchBox({q,search,placeholder,keys=null}:any){
 return <label className="search person-filter"><Search/><input type="search" inputMode="none" autoComplete="off" aria-label={placeholder} placeholder={placeholder} value={q} onChange={e=>search(e.target.value)} onKeyDown={keys} onBlur={e=>e.currentTarget.inputMode='none'}/>
 {q&&<button type="button" aria-label="Clear filter" onClick={()=>search('')}><X/></button>}
 <button type="button" title="Show keyboard" aria-label="Show keyboard" onClick={e=>{const input=e.currentTarget.parentElement.querySelector('input');input.blur();input.inputMode='text';input.focus()}}><Keyboard/></button></label>
}
export function People({people,selected,pick}){
 const [q,search]=useState(''),[expand,set]=useState(!selected)
 const rows=people.filter(p=>personMatch(p,q))
 return <div className="people-search">
 {expand?<><SearchBox {...{q,search}} placeholder="Customer name or phone" keys={e=>{e.stopPropagation();if(e.key==='Enter'&&rows.length){pick(rows[0]);set(false)}if(e.key==='Escape'){search('');set(!selected)}}}/>
 <div className="contacts">{rows.map(c=><button key={c.id} onClick={()=>{pick(c);set(false)}}><b>{c.name}</b><span>{c.phone}</span></button>)}{!rows.length&&<p>No matching customers</p>}</div></>:<button onClick={()=>set(true)}>{selected} · Change customer</button>}
 </div>
}
export function Dash({d,day,path,opened,show,si,report}){
 const [days,period]=useState(7),[focus,point]=useState(-1)
 const dates=Array.from({length:days},(_,i)=>day(Date.now()-(days-i-1)*86400000))
 const history=d.history.filter(e=>dates.includes(day(e.time)))
 const bills=history.filter(e=>e.type==='sale'||e.type==='refund')
 const sales=bills.filter(e=>e.type==='sale'),revenue=total(bills,v=>v.total)
 const bars=dates.map(date=>({date,income:total(bills.filter(e=>day(e.time)===date),v=>v.total),expense:total(history.filter(e=>e.type==='expense'&&day(e.time)===date),v=>v.amount)}))
 const max=Math.max(1,...bars.flatMap(b=>[Math.abs(b.income),b.expense]))
 const scale=Math.pow(10,Math.floor(Math.log10(max)))
 const ceiling=Math.ceil(max/scale*2)*scale/2
 const parts=methods.map((method,i)=>({method,color:colors[i],amount:total(sales,v=>i===0?v.cash||0:i===1?v.credit||0:v.method===method?v.total:0)}))
 const paid=parts.reduce((n,p)=>n+p.amount,0)
 let angle=0
 const stops=parts.filter(p=>p.amount>0).map(p=>{const start=angle;angle+=180*p.amount/paid;return p.color+' '+start+'deg '+angle+'deg'}).join(',')
 const peak=bars.reduce((high,b,i)=>b.income>bars[high].income?i:high,0)
 const active=focus>=0?focus:peak
 const points=bars.map((b,i)=>[(i+.5)*100/days,100-100*Math.abs(b.income)/ceiling])
 const curve=(from,to)=>points.slice(from,to+1).map(([x,y],j)=>{
  if(!j)return 'M'+x+' '+y
  const [px,py]=points[from+j-1],mid=(px+x)/2
  return 'C'+mid+' '+py+' '+mid+' '+y+' '+x+' '+y
 }).join(' ')
 const hour=Number(new Intl.DateTimeFormat('en-GB',{timeZone:'Asia/Colombo',hour:'2-digit',hourCycle:'h23'}).format(new Date()))
 const items=new Map<string,any>()
 for(const e of bills)for(const p of e.data.items){
  const k=p.manual?'manual:'+p.name:p.id
  const row=items.get(k)||{name:si?p.si:p.name,count:0,unit:p.unit,amount:0,id:k}
  row.count+=sign(e)*p.count;row.amount+=sign(e)*p.sum;items.set(k,row)
 }
 const best=Array.from(items.values()).filter(x=>x.amount>0).sort((a,b)=>b.amount-a.amount).slice(0,5)
 const metrics:any[]=[[ShoppingBag,'Invoices',sales.length,2],[Users,'Customers',new Set(sales.map(e=>e.data.customerId).filter(Boolean)).size,3],[Wallet,'Credit issued',money(total(bills,v=>v.credit||0)),3],[Package,'Low stock now',d.products.filter(p=>!p.disabled&&p.qty<=p.min).length,6]]
 return <div className="dash">
 <div className="ds-toolbar"><div><h3>Hello, {d.me.name} <span aria-hidden="true">👋</span></h3><small>Good {hour<12?'morning':hour<18?'afternoon':'evening'} · {d.settings.name} · {d.reg} · {new Date().toLocaleDateString('en-GB',{timeZone:'Asia/Colombo',day:'numeric',month:'long',year:'numeric'})}</small></div>
 <select aria-label="Dashboard period" value={days} onChange={e=>{period(+e.target.value);point(-1)}}>{[7,14,30].map(n=><option key={n} value={n}>Last {n} days</option>)}</select>
 <button className="primary" onClick={()=>opened?path(0):show('Open shift')}>{opened?<ShoppingBag/>:<Clock/>}{opened?'New sale':'Open shift'}</button></div>
 <div className="ds-grid">
 <section className="ds-box"><div className="spread"><div><small>Net sales</small><h2>{money(revenue)}</h2></div><button onClick={()=>report(dates[0],dates[days-1])}>Reports <ArrowUpRight/></button></div>
 <div className="ds-legend"><span>Sales</span><span>Expenses</span></div>
 <div className="graph">
 {bars.some(b=>b.income!==0)&&<>
 <svg className="ds-trend" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
 <path d={curve(0,active)} stroke="#151515" vectorEffect="non-scaling-stroke"/>
 <path d={curve(active,days-1)} stroke="#b6b6bc" strokeDasharray="4 5" vectorEffect="non-scaling-stroke"/>
 </svg>
 <span className="ds-dot" style={{left:points[active][0]+'%',top:points[active][1]+'%'}}/>
 </>}
 {[1,.75,.5,.25,0].map(n=><div className="axis" key={n} style={{top:(1-n)*100+'%'}}><small>{short(n*ceiling)}</small></div>)}
 {bars.map((b,i)=><button className={active===i?'highlight':''} key={b.date} aria-label={b.date+' Sales '+money(b.income)+' Expenses '+money(b.expense)} onFocus={()=>point(i)} onMouseEnter={()=>point(i)} onMouseLeave={()=>point(-1)} onBlur={()=>point(-1)} onClick={()=>point(i)}>
 <i style={{height:100*Math.abs(b.income)/ceiling+'%',background:b.income<0?'#cd3544':''}}/><i style={{height:100*b.expense/ceiling+'%'}}/>
 {(i%Math.ceil(days/7)===0)&&<small>{b.date.slice(-2)} {new Date(b.date).toLocaleString('en',{month:'short',timeZone:'UTC'})}</small>}
 </button>)}
 {!sales.length&&!bars.some(b=>b.expense||b.income)&&<span className="no-chart">No sales or expenses in this period</span>}
 </div>
 <div className="ds-foot">{focus>=0&&bars[focus]?bars[focus].date+' · Sales '+money(bars[focus].income)+' · Expenses '+money(bars[focus].expense):'Expenses '+money(bars.reduce((n,b)=>n+b.expense,0))+' · '+sales.length+' invoices'}</div></section>
 <section className="ds-box"><div className="spread"><h3>Payment mix</h3><button onClick={()=>report(dates[0],dates[days-1])} aria-label="Payment report"><ArrowUpRight/></button></div>
 <div className="ring" style={{background:stops?'conic-gradient(from 270deg at 50% 100%,'+stops+',transparent 180deg)':'#f1f1f2'}}><div><b>{sales.length}</b><small>Invoices</small></div></div>
 {parts.map(p=><div className="ds-method" key={p.method}><i style={{background:p.color}}/>{p.method}<small>{paid?+(p.amount*100/paid).toFixed(1):0}%</small><b>{money(p.amount)}</b></div>)}</section>
 <section className="ds-box"><h3>Order overview</h3><div className="ds-metrics">{metrics.map(([Icon,title,value,i],j)=><button key={title} onClick={()=>path(i)}><span style={{background:[colors[1],colors[2],colors[3],'#eeeeef'][j]}}><Icon/></span><ArrowUpRight/><small>{title}</small><strong>{value}</strong></button>)}</div></section>
 <section className="ds-box"><div className="spread"><h3>Top selling products</h3><button onClick={()=>report(dates[0],dates[days-1])} aria-label="Sales report"><ArrowUpRight/></button></div>
 {best.map((p,i)=>{const image=d.products.find(x=>x.id===p.id)?.image;return <div className="ds-best" key={p.id}>{image?<img src={image} alt=""/>:<span>{i+1}</span>}<div><b>{p.name}</b><small>{+p.count.toFixed(3)} {p.unit}</small></div><b>{money(p.amount)}</b></div>})}
 {!best.length&&<div className="blank"><Package/>Product rankings appear after checkout.</div>}</section>
 </div></div>
}
export function ShiftPanel({d,shift,opened,admin,show,table,date}){
 const rows=d.history.slice(d.history.indexOf(shift)+1).filter(e=>e.actor===d.me.id&&e.register===d.reg)
 const bills=rows.filter(e=>['sale','refund'].includes(e.type))
 const cash=type=>total(rows.filter(e=>e.type===type),v=>v.amount)
 const expected=(shift?.data.amount||0)+total(bills,v=>v.cash)+cash('deposit')-cash('withdraw')-cash('expense')
 const moves=d.history.filter(e=>['deposit','withdraw'].includes(e.type)).reverse()
 return <><div className="ds-box"><div className="spread"><div><small>{d.me.name} · {d.reg}</small><h2>{opened?'Shift open':'Shift closed'}</h2></div>
 <div className="row">{opened&&admin&&<><button disabled={d.offline} onClick={()=>show('Cash in')}><ArrowDownLeft/>Cash in</button><button disabled={d.offline} onClick={()=>show('Cash out')}><ArrowUpRight/>Cash out</button></>}
 <button disabled={!!d.offline||!!d.localCount} className="primary" onClick={()=>show(opened?'Close shift':'Open shift')}>{opened?'Close shift':'Open shift'}</button></div></div>
 {opened&&<div className="ds-metrics drawer">{[['Opening float',shift.data.amount],['Net sales',total(bills,v=>v.total)],['Cash in',cash('deposit')],['Cash out',cash('withdraw')],['Expenses',cash('expense')],['Expected cash',expected]].map(([k,n])=><div key={k}><small>{k}</small><strong>{money(n)}</strong></div>)}</div>}
 {(d.offline||!!d.localCount)&&<p>Connect and sync pending sales before opening or closing a shift.</p>}</div>
 <h3>Cash movements</h3>{table(['Time','Cashier','Type','Reason','Amount'],moves.map(e=>[date(e.time),e.name,e.type==='deposit'?'Cash in':'Cash out',e.data.reason||e.data.name,money(e.data.amount)]))}
 <h3>Shift history</h3>{table(['Cashier','Register','Time','Shift','Cash','Expected','Variance'],d.history.filter(e=>['open','close'].includes(e.type)).reverse().map(e=>[e.name,e.register,date(e.time),e.type,money(e.data.amount),e.type==='close'?money(e.data.expected):'—',e.type==='close'?money(e.data.amount-e.data.expected):'—']))}</>
}
