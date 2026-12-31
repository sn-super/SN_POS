import {DurableObject} from 'cloudflare:workers'
import {createRegister} from './register.js'

function database(storage) {
  const sql = storage.sql
  return {
    exec: statement => sql.exec(statement),
    prepare(statement) {
      const execute = (...args) => sql.exec(statement, ...args)
      return {
        get: (...args) => execute(...args).next().value,
        all: (...args) => execute(...args).toArray(),
        iterate: execute,
        run: (...args) => ({changes: execute(...args).rowsWritten})
      }
    },
    transaction: operation => () => storage.transactionSync(operation),
    serialize: () => JSON.stringify({
      version: 1,
      meta: sql.exec('SELECT * FROM meta').toArray(),
      events: sql.exec('SELECT * FROM events ORDER BY rowid').toArray()
    })
  }
}

const headers = {'Cache-Control':'no-store'}
const fail = (error,status) => Response.json({error},{status,headers})

export class Register extends DurableObject {
  constructor(ctx,env) {
    super(ctx,env)
    this.handle = createRegister({
      db: database(ctx.storage), env, key: env.PIN_KEY, reg:'REG-01', hosted:true
    })
  }

  async fetch(request) {
    const action = new URL(request.url).pathname.slice(5)
    const body = await request.json().catch(() => null)
    if (!body || typeof body !== 'object' || Array.isArray(body)) return fail('Invalid request',400)
    let status = 200, response
    await this.handle({
      params:{action}, body, headers:{authorization:request.headers.get('Authorization')}
    }, {
      status(code) { status = code; return this },
      json(value) { response = Response.json(value,{status,headers}) },
      type() { return this },
      send(data) { response = new Response(data,{headers:{...headers,'Content-Type':'application/json'}}) }
    })
    return response
  }
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url)
    if (url.pathname==='/windows/SN-POS-Setup.exe'){
      const asset=name=>env.ASSETS.fetch(new URL('/windows/'+name,url).href)
      const metadata=await asset('installer.json')
      if(!metadata.ok)return Response.redirect(new URL('/windows/SN-POS-Windows.zip',url).href,302)
      const m=await metadata.json()
      const headers={'Content-Type':'application/octet-stream','Content-Disposition':'attachment; filename="SN-POS-Setup.exe"','Cache-Control':'no-store','Content-Length':String(m.size)}
      if(request.method==='HEAD')return new Response(null,{headers})
      const stream=new FixedLengthStream(m.size)
      ctx.waitUntil((async()=>{
        try{
          for(const name of m.parts){
            const part=await asset(name)
            if(!part.ok)throw Error('Missing setup component')
            await part.body.pipeTo(stream.writable,{preventClose:true})
          }
          await stream.writable.close()
        }catch(error){await stream.writable.abort(error)}
      })())
      return new Response(stream.readable,{headers})
    }
    if (!url.pathname.startsWith('/api/')) return env.ASSETS.fetch(request)
    if (!env.ADMIN_EMAIL || !(env.ADMIN_PASSWORD?.length >= 16) || !(env.PIN_KEY?.length >= 32))
      return fail('Cloudflare administrator secrets are not configured.',503)
    if (request.method !== 'POST' || request.headers.get('Origin') !== url.origin ||
        request.headers.get('Content-Type')?.split(';')[0] !== 'application/json')
      return fail('Invalid request',403)
    const length = Number(request.headers.get('Content-Length') ?? Infinity)
    if (length > 1800000) return fail('Request exceeds register storage limit',413)
    try {
      return await env.REGISTERS.getByName('primary').fetch(request)
    } catch (err) {
      // Never expose request data or internal exception details.
      const reason=String(err?.message)
      if (/quota|daily limit|free tier|rows read|rows written/i.test(reason))
        return fail('Cloudflare register usage limit reached.',503)
      if (/memory/i.test(reason)) return fail('Register memory limit reached.',503)
      return fail('Register temporarily unavailable.',503)
    }
  }
}
