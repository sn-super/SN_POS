// Serve dist on localhost:5189 and run node direct-test.cjs Android or Windows.
const {chromium}=require('playwright'),assert=require('node:assert/strict')
;(async()=>{
const b=await chromium.launch({executablePath:process.env.CHROMIUM_PATH})
try{
const p=await b.newPage({userAgent:process.argv[2]||"Android",viewport:{width:1024,height:768}})
p.setDefaultTimeout(13000)
p.on('pageerror',e=>console.log('page',e.message))
const products=Array.from({length:483},(_,i)=>({name:i?'Product '+i:'Leeks',si:i?'Product '+i:'ලීක්ස්',id:'p'+i,category:'Vegetables',aliases:'',price:800,mrp:900,cost:500,qty:i%12,min:2,updated:10000-i,unit:'kg',disabled:i>466,barcode:String(10002+i)}))
let saved
await p.route('**/api/*',async r=>{
 const action=r.request().url().split('/').pop()
 if(action==='product'){saved=r.request().postDataJSON();products[0]=saved}
 await r.fulfill({json:action==='login'?{token:'fake',name:'Admin'}:action==='state'?{products,reg:'REG-01',history:[],me:{role:'ADMIN',id:'Admin',name:'Admin'},customers:[],draft:{},held:[],staff:[],settings:{},pending:0}: {hosted:true,enrolled:false}})
})
await p.addInitScript(()=>{
 localStorage.printMethod='system'
 window.previews=0;window.print=()=>window.previews++
 window.dones=0;window.blocks=[];window.picker=0;window.attached=true
 const dev={vendorId:123,productId:456,productName:'Mock printer',configuration:{interfaces:[{interfaceNumber:0,alternate:{interfaceClass:7,endpoints:[{type:'bulk',direction:'out',endpointNumber:1}]}}]},open:async()=>{},claimInterface:async()=>{},close:async()=>{},transferOut:async(id,a)=>{if(a[0]===29&&a[1]===118)window.blocks.push([a[4],a.slice(8).some(Boolean)]);else if(a[0]===27&&a[1]===100)window.dones++;return {status:'ok',bytesWritten:a.length}}}
 Object.defineProperty(navigator,'usb',{value:{requestDevice:async()=>{window.picker++;return dev},getDevices:async()=>window.attached?[dev]:[]}})
})
await p.goto('http://localhost:5189')
await p.getByPlaceholder('Enter email address').fill('test@example.org');await p.getByPlaceholder('Enter password').fill('notarealcredential');await p.locator('.auth .primary').click()
const settings=()=>p.locator('header [aria-label="Printer settings"]').click()
const print=()=>p.getByText('Print test slip',{exact:true}).click()
if(process.argv[2]==='Windows'){
 await p.emulateMedia({media:'print'})
 await p.evaluate(()=>{
  window.print=()=>{
   const receipt=document.querySelector('.print-job .receipt')
   window.slip={
    invoice:receipt.textContent.includes('TEST-001'),
    width:Math.round(receipt.getBoundingClientRect().width*25.4/96),
    screen:!!document.querySelector('.workspace').offsetWidth,
    dialog:!!document.querySelector('.dialog')
   }
   window.previews++
  }
 })
 for(const [index,width] of [70,48].entries()){
  await p.emulateMedia({media:'screen'})
  await settings()
  assert.equal(await p.getByLabel('Connection').inputValue(),'system')
  assert.equal(await p.locator('a[download]').count(),0)
  if(index)await p.getByLabel('Paper width').selectOption('384')
  await p.emulateMedia({media:'print'})
  await p.getByText('Print test slip',{exact:true}).evaluate(button=>button.click())
  await p.waitForFunction(n=>window.previews===n,index+1)
  assert.deepEqual(await p.evaluate(()=>window.slip),{invoice:true,width,screen:false,dialog:false})
  assert.equal(await p.locator('.print-job').count(),0)
 }
 assert.equal(await p.evaluate(()=>window.picker),0)
 assert.equal(p.context().pages().length,1)
 console.log('Windows browser printed only the receipt for both roll sizes')
 return
}
await settings();await print()
await p.locator('.print-warning').waitFor()
assert.equal(await p.locator('[role=dialog]').count(),0)
await settings()
await p.getByText('Connect USB printer',{exact:true}).click()
await p.getByText(/USB connection verified/).waitFor()
await print()
await p.waitForFunction(()=>window.dones===1)
await p.evaluate(()=>window.attached=false)
await settings();await print()
await p.locator('.print-warning').waitFor()
await p.evaluate(()=>window.attached=true)
await p.getByText('Retry print',{exact:true}).click()
await p.waitForFunction(()=>window.dones===2)
const result=await p.evaluate(()=>[previews,picker,dones,blocks.every(([n])=>n===72),blocks.some(([,ink])=>ink)])
console.log(process.argv[2],result)
assert.deepEqual(result,[0,1,2,true,true])
assert.equal(p.context().pages().length,1)
}finally{await b.close()}
})()
