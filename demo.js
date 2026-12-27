import {createHmac} from 'node:crypto'
import fs from 'node:fs'
export function sample(key) {
 const derive=purpose=>createHmac('sha256',key).update('demo-only-'+purpose).digest()
 return {email:'demo@example.invalid',password:derive('email').toString('base64url').slice(0,20),pin:String(100000+derive('pin').readUInt32BE()%900000)}
}
if(process.argv.includes('--show')&&process.env.LOCAL_DEMO==='yes')console.log(sample(fs.readFileSync((process.env.DATA_DIR||'data')+'/key','utf8')))
