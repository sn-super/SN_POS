import React,{useEffect,useState} from 'react'
import './alpine/lock.css'

const zone='Asia/Colombo'
const local=new Intl.DateTimeFormat('en-GB',{timeZone:zone,hour:'2-digit',minute:'2-digit',hourCycle:'h23'})
// Colombo minutes, landscape exposure, cool shade, amber light, fog, cloud, stars, light position.
const sky=[
 [0,.61,.51,.00,.09,.14,1,64],
 [270,.61,.51,.00,.09,.14,1,64],
 [315,.72,.40,.05,.28,.23,.2,54],
 [360,.84,.26,.25,.30,.32,0,47],
 [405,.96,.08,.44,.21,.48,0,43],
 [480,1,.02,.14,.16,.48,0,48],
 [660,1,0,0,.05,.42,0,56],
 [900,1,0,.05,.04,.38,0,63],
 [1050,.96,.04,.28,.08,.42,0,70],
 [1100,.88,.11,.55,.14,.50,0,67],
 [1125,.78,.24,.37,.15,.40,.1,63],
 [1160,.66,.42,.09,.13,.25,.5,60],
 [1200,.61,.51,0,.09,.14,1,58],
 [1440,.61,.51,0,.09,.14,1,64]
]
function lighting(date:Date){
 const [h,m]=local.format(date).split(':').map(Number)
 const minute=h*60+m
 const end=sky.findIndex(row=>row[0]>minute)
 const a=sky[end-1],b=sky[end]
 const t=(minute-a[0])/(b[0]-a[0])
 const [,light,cool,warm,fog,cloud,stars,x]=a.map((v,i)=>v+(b[i]-v)*t)
 return {'--light':light,'--cool':cool,'--warm':warm,'--fog':fog,'--cloud':cloud,'--stars':stars,'--sun-x':x+'%'} as React.CSSProperties
}
const stars=Array.from({length:116},(_,i)=>
 <circle key={i} cx={(i*719)%1600} cy={(i*i*17+41*i)%268} r={.45+(i%6)*.14} fill="white" opacity={.35+(i%7)*.1}/>)

export const Alpine=React.memo(function Alpine({si}:{si:boolean}){
 const [now,update]=useState(()=>new Date())
 const [paused,pause]=useState(document.hidden)
 useEffect(()=>{
  let timer:number
  function refresh(){
   window.clearTimeout(timer)
   pause(document.hidden)
   if(document.hidden)return
   const instant=new Date()
   update(instant)
   timer=window.setTimeout(refresh,60020-instant.getTime()%60000)
  }
  refresh()
  document.addEventListener('visibilitychange',refresh)
  return()=>{window.clearTimeout(timer);document.removeEventListener('visibilitychange',refresh)}
 },[])
 const still=paused||navigator.hardwareConcurrency<=2||(navigator as Navigator & {deviceMemory?:number}).deviceMemory<=2
 const [clock,period]=now.toLocaleTimeString('en-US',{timeZone:zone,hour:'numeric',minute:'2-digit'}).split(' ')
 return <>
  <div aria-hidden="true" className={'alpine'+(still?' still':'')} style={lighting(now)}>
   <div className="ridge"/><div className="shade-blue"/>
   <svg viewBox="0 0 1600 300" preserveAspectRatio="none">{stars}</svg>
   <div className="cirrus"/><div className="valley-fog"/><div className="amber"/><div className="sunlight"/>
  </div>
  <section className="vista">
   <div className="wordmark" aria-hidden="true">SN Super<br/><span>Mart.</span></div>
   <time dateTime={now.toISOString()}>{clock}<small>{period}</small>
    <span>{now.toLocaleDateString(si?'si-LK':'en-GB',{timeZone:zone,weekday:'long',day:'numeric',month:'long'})}</span>
   </time>
  </section>
 </>
})
