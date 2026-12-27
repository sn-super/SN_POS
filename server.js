import {sample} from './demo.js'
import express from 'express'
import SQLite from 'better-sqlite3'
import {createClient} from '@supabase/supabase-js'
import {randomBytes} from 'node:crypto'
import {createRegister} from './register.js'
import fs from 'node:fs'
import {seed} from './seed.js'
const env=process.env,dir=env.DATA_DIR||'data',reg=env.REGISTER||'REG-01',dev=env.LOCAL_DEMO==='yes'
fs.mkdirSync(dir,{recursive:true,mode:0o700})
checkMode()
function checkMode(){
 const mode=dev?'development':'production'
 if(!fs.existsSync(dir+'/mode'))fs.writeFileSync(dir+'/mode',mode)
 if(fs.readFileSync(dir+'/mode','utf8')!==mode)throw Error('Choose a separate DATA_DIR for production')
}
const file=dir+'/register.sqlite', db=new SQLite(file)
db.pragma('journal_mode = WAL');db.pragma('synchronous = FULL')
const secret=()=>randomBytes(32).toString('hex')
if(dev&&!fs.existsSync(dir+'/key'))fs.writeFileSync(dir+'/key',secret(),{mode:0o600})
const key=dev?fs.readFileSync(dir+'/key','utf8'):env.PIN_KEY
const options={auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}}
const cloud=!dev&&env.SUPABASE_URL&&createClient(env.SUPABASE_URL,env.SERVICE_KEY,options)
const auth=()=>createClient(env.SUPABASE_URL,env.PUBLIC_KEY,options).auth
const app=express()
app.use(express.json({limit:'4mb'}))
app.use('/api',(req,res,next)=>{res.set('Cache-Control','no-store');if(!req.is('application/json')||req.headers['sec-fetch-site']==='cross-site')return res.sendStatus(403);next()})
app.post('/api/:action',createRegister({db,env,reg,dev,key,cloud,auth,sample,seed}))
app.use(express.static('dist'))
app.listen(env.PORT||3000,env.HOST||'127.0.0.1',()=>console.log('Register running',reg))
