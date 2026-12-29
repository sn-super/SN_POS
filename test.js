import {randomInt} from 'node:crypto'
import {sample} from './demo.js'
import {test} from 'node:test'
import assert from 'node:assert/strict'
import {spawn} from 'node:child_process'
import {once} from 'node:events'
import fs from 'node:fs'
import os from 'node:os'
import {chromium} from 'playwright'
import {PGlite} from '@electric-sql/pglite'
const dir=fs.mkdtempSync(os.tmpdir()+'/sn-pos-'),url='http://127.0.0.1:3991'
let server,email,password,pin,token
async function start(){
server=spawn(process.execPath,['server.js'],{env:{...process.env,HOST:'127.0.0.1',PORT:'3991',LOCAL_DEMO:'yes',DATA_DIR:dir},stdio:['ignore','pipe','inherit']})
await once(server.stdout,'data')
;({email,password,pin}=sample(fs.readFileSync(dir+'/key','utf8')))
}
async function stop(){server.kill('SIGKILL');await once(server,'exit')}
async function api(path,b={}){
const r=await fetch(url+'/api/'+path,{method:'POST',headers:{'Content-Type':'application/json',Authorization:token||''},body:JSON.stringify(b)})
const v=await r.json()
if(!r.ok)throw Error(v.error)
return v
}
test('register',async t=>{
await start()
t.after(stop)
await t.test('admin browser checkout',async()=>{
const browser=await chromium.launch({executablePath:process.env.CHROMIUM||'/usr/bin/chromium',args:['--no-sandbox']})
try{
const p=await browser.newPage({viewport:{width:1440,height:900}})
p.setDefaultTimeout(5000)
p.on('pageerror',console.error)
await p.goto(url)
await p.locator('.dots').waitFor()
await p.screenshot({path:'pin.png'})
await p.getByText('Sign in with email',{exact:true}).click()
await p.screenshot({path:'email.png'})
await p.locator('[name=email]').fill(email)
await p.locator('[name=password]').fill(password)
await p.keyboard.press('Enter')
await p.locator('nav [aria-label="My shift"]').click()
await p.getByText('Open shift',{exact:true}).first().click()
await p.locator('.editor input').fill('0')
await p.locator('.editor button.primary').click()
await p.locator('.dialog').waitFor({state:'hidden'})
await p.locator('nav button').first().click()
await p.screenshot({path:'sale.png'})
for(let i=0;i<10;i++){await p.keyboard.type('4790000000106');await p.keyboard.press('Enter')}
await p.getByText('10 Each').waitFor()
await p.keyboard.press('Delete')
await p.keyboard.press('F2')
await p.keyboard.type('seeni')
await p.locator('.product').filter({hasText:'Sugar'}).waitFor()
await p.keyboard.press('Escape')
await p.keyboard.type('4790000000100')
await p.keyboard.press('Enter')
await p.keyboard.type('750')
await p.keyboard.press('Enter')
await p.getByText('0.75 kg').waitFor()
await p.keyboard.press('F9')
await p.keyboard.type('500')
await p.getByText('Change Rs. 140.00').waitFor()
await p.getByText('Complete without print').click()
await p.locator('.receipt').waitFor()
assert.match(await p.locator('.receipt').innerText(),/කැරට් · 0.750 kg/)
assert.equal(await p.locator('.grand b').last().innerText(),'Rs. 360.00')
assert.equal(await p.locator('.receipt .bars rect').count()>1,true)
await p.screenshot({path:'bill.png'})
assert.equal(await p.locator('.receipt h3').count(),0)
assert.equal(await p.locator('.receipt .bars').getAttribute('aria-label'),'REG01-000001')
assert.match(await p.locator('.bill-footer').innerText(),/අප සමඟ ගනුදෙනු කළාට ස්තුතියි!/)
await p.evaluate(()=>{
 window.jobs=[]
 window.print=()=>window.jobs.push({dialog:!!document.querySelector('.dialog'),text:document.querySelector('.print-job').textContent})
})
await p.getByText('Print receipt').click()
await p.waitForFunction(()=>window.jobs.length===1)
assert.equal(await p.evaluate(()=>window.jobs[0].dialog),false)
await p.keyboard.press('F3')
await p.getByText('New customer').click()
await p.locator('.editor input').first().fill('Sample customer')
await p.locator('.editor button.primary').click()
await p.locator('.dialog').waitFor({state:'hidden'})
await p.getByRole('button',{name:/Coconut.*Add to cart/}).first().click()
await p.keyboard.press('F9')
assert.deepEqual(await p.locator('.payment-methods button').allTextContents(),['Cash','Credit','QR','Card','Bank Transfer'])
await p.locator('.payment-methods').getByText('Credit').click()
await p.locator('.people-search input').fill('Sample')
await p.locator('.contacts button').first().click()
await p.getByText('Pay half').click()
await p.getByText('Credit balance Rs. 75.00').waitFor()
await p.getByText('Full credit').click()
await p.getByText('Credit balance Rs. 150.00').waitFor()
await p.keyboard.type('40')
await p.getByText('Credit balance Rs. 110.00').waitFor()
await p.getByText('Complete & print').click()
await p.waitForFunction(()=>window.jobs.length===2)
const job=await p.evaluate(()=>window.jobs[1])
assert.equal(job.dialog,false)
assert.match(job.text,/REG01-000002/)
assert.match(job.text,/Rs\. 40\.00/)
assert.match(job.text,/Rs\. 110\.00/)
await p.keyboard.press('F6')
await p.locator('.dots').waitFor()
await p.keyboard.type(pin)
await p.locator('.panel').waitFor()
}finally{await browser.close()}
})
await t.test('offline sales, retries, role boundaries and crash recovery',async()=>{
token=(await api('login',{pin})).token
const staffPins=new Set([pin])
while(staffPins.size<3)staffPins.add(String(randomInt(100000,1000000)))
const [,firstPin,secondPin]=staffPins
for(const [id,v] of [['Cashier1',firstPin],['Cashier2',secondPin]])await api('staff',{id,name:id,pin:v,active:true})
const sale={lines:[{id:'sku24',count:1},{id:'sku2',count:2}],total:2050,method:'Cash',received:3000,request:crypto.randomUUID()}
if(!(await api('state')).history.some(e=>e.type==='open'&&e.actor==='Admin'))await api('open',{amount:0})
const a=await api('sale',sale)
assert.equal(a.data.savings,240)
assert.equal(a.name,'Admin')
assert.equal((await api('sale',sale)).id,a.id)
token=(await api('login',{pin:firstPin})).token
await assert.rejects(api('count',{id:'sku2',amount:15,reason:'test'}))
await assert.rejects(api('backup'))
assert.equal((await api('state')).products[0].cost,undefined)
await api('draft',sale)
await api('lock')
token=(await api('login',{pin:secondPin})).token
assert.deepEqual((await api('state')).draft,{})
await api('open',{amount:0})
for(let i=0;i<50;i++)await api('sale',{...sale,request:crypto.randomUUID()})
await stop();await start()
token=(await api('login',{pin:firstPin})).token
assert.deepEqual((await api('state')).draft.lines,sale.lines)
token=(await api('login',{pin})).token
const s=await api('state')
assert.equal(s.products[2].qty,-52)
assert.equal(s.history.filter(e=>e.type==='sale'&&e.actor==='Cashier2').length,50)
assert.ok(s.pending>=51)
const buyer=await api('customer',{name:'Test buyer'})
const invoice={...sale,method:'Credit',customer:'Test buyer',customerId:buyer.id,request:crypto.randomUUID(),received:500}
const part=await api('sale',invoice)
assert.equal(part.data.credit,1550)
assert.equal(part.data.cash,500)
assert.equal((await api('sale',{...invoice,received:0,request:crypto.randomUUID()})).data.credit,2050)
await assert.rejects(api('sale',{...invoice,customerId:'',request:crypto.randomUUID()}))
await assert.rejects(api('sale',{...invoice,received:2100,request:crypto.randomUUID()}))
})
})
test('PostgreSQL migration, retries, device cursors and revocation',async()=>{
const db=new PGlite()
try{
await db.exec('create role anon;create role authenticated;create role service_role;'+fs.readFileSync('migration.sql','utf8'))
const terminal=crypto.randomUUID(),second=crypto.randomUUID()
const sync=async (id,label,batch,seq=0)=>(await db.query('select public.register_sync($1,$2,true,$3,$4,0) s',[id,label,JSON.stringify(batch),seq])).rows[0].s
const sales=Array.from({length:50},()=>({id:crypto.randomUUID(),type:'sale',register:'REG-01',device:terminal}))
assert.equal((await sync(terminal,'REG-01',sales)).changes.length,50)
assert.equal((await sync(terminal,'REG-01',sales)).changes.length,50)
assert.equal((await sync(second,'REG-02',[],49)).changes.length,1)
await sync(terminal,'REG-01',[{id:crypto.randomUUID(),device:terminal,register:'REG-01',type:'revoke',data:{device:second}}])
await assert.rejects(sync(second,'REG-02',[]),/revoked/)
}finally{await db.close()}
})

