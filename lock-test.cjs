// Run against an isolated local Wrangler register with test-only ADMIN_EMAIL and ADMIN_PASSWORD.
const {chromium}=require('playwright'),assert=require('node:assert/strict')
const origin='http://localhost:8790'
const email=process.env.ADMIN_EMAIL,password=process.env.ADMIN_PASSWORD
const pin=String(require('node:crypto').randomInt(100000,1000000))
;(async()=>{
 assert.ok(email&&password)
 const b=await chromium.launch({executablePath:process.env.CHROMIUM||'/usr/bin/chromium'})
 try{
 const ctx=await b.newContext({timezoneId:'America/New_York'})
 const p=await ctx.newPage()
 p.setDefaultTimeout(14000)
 const errors=[]
 p.on('pageerror',e=>errors.push(e.message))
 const post=async(path,data,token='')=>{
  const r=await ctx.request.post(origin+'/api/'+path,{headers:{origin,Authorization:token},data})
  assert.ok(r.ok(),path+' '+r.status())
  return r.json()
 }
 const admin=await post('login',{email,password})
 await post('staff',{id:'Admin',name:'Test Admin',active:true,pin},admin.token)
 await p.goto(origin)
 const dots=p.locator('.dots input')
 await dots.waitFor()
 await p.waitForFunction(()=>document.activeElement?.closest('.dots'))
 await p.evaluate(()=>navigator.serviceWorker.ready.then(()=>true))
 for(const [width,height,hour] of [[1024,768,5],[1366,768,12],[1440,900,18],[1920,1080,22]]){
  await p.setViewportSize({width,height})
  await p.clock.setFixedTime(new Date('2026-07-01T'+String(hour).padStart(2,'0')+':20:00+05:30'))
  await p.reload()
  await dots.waitFor()
  await p.evaluate(()=>document.fonts.ready)
  assert.equal(await p.locator('.vista time').evaluate(e=>e.firstChild.textContent),(hour%12||12)+':20')
  assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth&&document.documentElement.scrollHeight<=innerHeight))
  const card=p.locator('.auth')
  assert.equal(await card.locator('.pad button').count(),12)
  assert.ok(await card.evaluate(e=>{
   const style=getComputedStyle(e)
   return style.backdropFilter.includes('blur(')||style.backgroundColor==='rgb(246, 251, 250)'||style.backgroundColor==='rgb(255, 255, 255)'
  }))
  await p.getByText('App saved on device',{exact:false}).waitFor()
  if(process.env.SCREENSHOTS)await p.screenshot({path:process.env.SCREENSHOTS+'/'+width+'.png'})
  console.log('Layout and Colombo clock OK',width,height)
 }
 // Simulate local time changes without waiting for each minute tick.
 const stateAt=async minutes=>{
  await p.clock.setFixedTime(new Date(Date.parse('2026-07-01T00:00:00+05:30')+minutes*60000))
  await p.evaluate(()=>document.dispatchEvent(new Event('visibilitychange')))
  await p.waitForFunction(minute=>document.querySelector('.vista time').dateTime===new Date(minute).toISOString(),Date.parse('2026-07-01T00:00:00+05:30')+minutes*60000)
  return p.locator('.alpine').evaluate(e=>['light','cool','warm','fog','cloud','stars'].map(k=>parseFloat(e.style.getPropertyValue('--'+k))))
 }
 for(const start of [270,360,480,660,900,1050,1125,1200,1440]){
  const before=await stateAt(start-1),after=await stateAt(start)
  assert.ok(before.every((v,i)=>Math.abs(v-after[i])<0.025))
 }
 assert.ok((await stateAt(1100))[2]>(await stateAt(720))[2])
 assert.equal((await stateAt(0))[5],1)
 await p.emulateMedia({reducedMotion:'reduce'})
 assert.equal(await p.locator('.alpine').evaluate(e=>e.getAnimations({subtree:true}).length),0)
 await p.keyboard.press('Shift+Numpad1')
 await p.keyboard.press('2')
 await p.keyboard.press('Backspace')
 assert.equal(await dots.inputValue(),'1')
 await p.keyboard.press('Escape')
 assert.equal(await dots.inputValue(),'')
 await p.keyboard.press('Enter')
 await p.getByText('Enter all six digits.').waitFor()
 await p.keyboard.press('Tab')
 assert.equal(await p.evaluate(()=>document.activeElement.textContent),'1')
 await p.getByText('Email',{exact:true}).click()
 await p.locator('[name=email]').fill(email)
 await p.locator('[name=password]').fill('wrong-password')
 await p.keyboard.press('Enter')
 await p.getByText('Incorrect email or password.').waitFor()
 await p.waitForTimeout(400) // Respect the existing throttle after an invalid password.
 await p.locator('[name=password]').fill(password)
 await p.keyboard.press('Enter')
 await p.locator('.workspace').waitFor()
 await p.waitForFunction(()=>localStorage.offlineLogin==='email')
 await p.keyboard.press('F6')
 await dots.waitFor()
 let submissions=0
 p.on('request',r=>{if(r.url()===origin+'/api/login')submissions++})
 await p.keyboard.type(pin)
 await p.keyboard.press('Enter')
 await p.locator('.workspace').waitFor()
 await p.waitForFunction(()=>localStorage.offlineLogin==='pin')
 assert.equal(submissions,1)
 await p.keyboard.press('F6')
 await dots.waitFor()
 await ctx.setOffline(true)
 await p.reload()
 await dots.waitFor()
 await p.locator('.status').filter({hasText:'Offline'}).waitFor()
 await p.getByLabel('Work offline').check()
 for(const f of ['ridge','mist','jakarta'])assert.ok(await p.evaluate(async f=>(await (await caches.open((await caches.keys()).find(k=>k.startsWith('sn-shell-')))).keys()).some(r=>r.url.includes('/'+f+'-')),f))
 await p.keyboard.type(pin)
 await p.locator('.workspace').waitFor()
 assert.deepEqual(errors,[])
 console.log('Reduced motion, validation, navigation, email, PIN, single submission and cached offline unlock passed')
 }finally{await b.close()}
})()
