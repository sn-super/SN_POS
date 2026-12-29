const assert=require('node:assert/strict'),{chromium}=require('playwright')
const products=[{name:'Test fruit',si:'පලතුරු',barcode:'TEST-01',price:100,mrp:100,cost:80,category:'Test',qty:100,min:1,unit:'Each'}]
const email=process.env.ADMIN_EMAIL,password=process.env.ADMIN_PASSWORD,origin='http://localhost:8790'
;(async()=>{
const browser=await chromium.launch({executablePath:process.env.CHROMIUM||'/usr/bin/chromium',args:['--no-sandbox']})
const context=await browser.newContext({viewport:{width:1350,height:870}})
const p=await context.newPage()
p.setDefaultTimeout(20000)
p.on('pageerror',e=>console.log('err',e.message))
try{
await p.goto(origin)
const api=async(a,b={})=>p.evaluate(async({a,b})=>{
 const r=await fetch('/api/'+a,{method:'POST',headers:{'Content-Type':'application/json',Authorization:window.user||''},body:JSON.stringify(b)})
 const v=await r.json();if(!r.ok)throw Error(v.error)
 if(v.token)window.user=v.token
 return a==='state'?{n:v.products.length,s:v.history.filter(e=>e.type==='sale').length}:null
},{a,b})
await api('login',{email,password})
if(!(await api('state')).n){
 await api('settings',{name:'Test register',minutes:5,footer:'Thanks for shopping with us!'})
 for(const product of products)await api('product',product)
}
const count=(await api('state')).s
async function login(){
 await p.waitForTimeout(450);if(await p.locator('.dots').count())await p.getByText('Sign in with email',{exact:true}).click()
 await p.locator('[name=email]').fill(email)
 await p.locator('[name=password]').fill(password)
 await p.keyboard.press('Enter')
}
await login()
await p.locator('.panel .stats').waitFor()
await p.waitForFunction(()=>localStorage.offlineLogin)
await p.evaluate(()=>navigator.serviceWorker.ready.then(()=>true))
await p.waitForTimeout(3800)
for(let i=1;i<14;i++){
 await p.locator('nav button').nth(i).click()
 await p.locator('.panel').waitFor()
}
await p.getByTitle('Printer settings').click()
await p.keyboard.press('Escape')
await p.locator('nav button').first().click()
await p.locator('.product').first().click()
await p.waitForTimeout(400)
await p.evaluate(()=>window.print=()=>window.printed=document.querySelector('.print-job').textContent)
await context.setOffline(true)
await p.keyboard.press('F9');await p.getByText('Exact',{exact:true}).click()
await p.getByText('Complete & print').click()
await p.waitForFunction(()=>window.printed?.includes('OFF-'))
console.log('Offline print OK')
await p.reload({waitUntil:'domcontentloaded'})
await login()
await p.locator('.cards').waitFor()
console.log('offline reload ok')
await context.setOffline(false)
await p.locator('.offline-note button').click()
await login()
await p.locator('.panel .stats').waitFor()
await api('login',{email,password})
assert.equal((await api('state')).s,count+1)
console.log('synced exactly once')
await p.locator('nav button').first().click()
await p.locator('.product').first().click()
await p.keyboard.press('F9')
await p.getByText('Exact',{exact:true}).click()
await p.evaluate(()=>window.print=()=>window.didPrint=true)
await p.route('**/api/sale',async route=>{
 const response=await route.fetch()
 assert.equal(response.status(),200)
 await route.abort('failed')
},{times:1})
await p.getByText('Complete & print').click()
await p.waitForFunction(()=>window.didPrint)
await p.waitForTimeout(1200)
assert.equal((await api('state')).s,count+2)
await p.locator('nav button').nth(5).click()
console.log('Lost response OK')

}finally{await browser.close()}
})()
