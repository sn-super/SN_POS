import {app,BrowserWindow,dialog,ipcMain,protocol,session,safeStorage,net} from 'electron'
import path from 'node:path'
import fs from 'node:fs'
import {fileURLToPath,pathToFileURL} from 'node:url'
import {desktopBackend} from './backend.mjs'
const root=path.dirname(fileURLToPath(import.meta.url))
const folder=path.join(app.getPath('appData'),'SN-Mart-Register')
app.setPath('userData',folder)
app.setName('SN Super Mart POS')
protocol.registerSchemesAsPrivileged([{scheme:'snpos',privileges:{standard:true,secure:true,supportFetchAPI:true}}])
let win,backend,printing=false
if(!app.requestSingleInstanceLock())app.quit()
else{
 app.on('second-instance',()=>{if(win?.isMinimized())win.restore();win?.focus()})
 app.on('window-all-closed',()=>app.quit())
 app.on('will-quit',()=>backend?.close())
 app.whenReady().then(async()=>{
  fs.mkdirSync(folder,{recursive:true})
  const site=path.join(root,'dist')
  protocol.handle('snpos',async request=>{
   const url=new URL(request.url)
   if(url.hostname!=='register'||request.method!=='GET')return new Response('',{status:403})
   const name=url.pathname==='/'?'index.html':url.pathname.slice(1)
   if(!/^(?:index\.html|icon\.svg|manifest\.webmanifest|market\.jpg|[0-9]+\.jpg|assets\/[a-zA-Z0-9._-]+)$/.test(name))return new Response('',{status:404})
   const res=await net.fetch(pathToFileURL(path.join(site,name)).href)
   const headers=new Headers(res.headers)
   headers.set('Content-Security-Policy',"default-src 'self'; img-src 'self' data: https: blob:; style-src 'self' 'unsafe-inline'; object-src 'none'; frame-src 'none'; base-uri 'none'; form-action 'none'")
   return new Response(res.body,{headers,status:res.status})
  })
  session.defaultSession.setPermissionRequestHandler((_wc,_permission,callback)=>callback(false))
  backend=desktopBackend({directory:folder,protection:safeStorage,chooseBackup:async()=>{
   const choice=await dialog.showSaveDialog(win,{title:'Save register backup',defaultPath:'SN-POS-'+new Date().toISOString().slice(0,10)+'.sqlite',filters:[{name:'SQLite',extensions:['sqlite']}]})
   return choice.canceled?null:choice.filePath
  }})
  win=new BrowserWindow({width:1440,height:900,minWidth:920,minHeight:650,autoHideMenuBar:true,backgroundColor:'#151515',
   webPreferences:{preload:path.join(root,'preload.cjs'),nodeIntegration:false,contextIsolation:true,sandbox:true,webSecurity:true}})
  const wc=win.webContents
  wc.setWindowOpenHandler(()=>({action:'deny'}))
  wc.on('will-navigate',e=>e.preventDefault())
  function handle(name,fn){
   ipcMain.handle(name,async(event,...args)=>{
    if(event.sender!==wc||event.senderFrame!==wc.mainFrame||event.senderFrame.url!=='snpos://register/')throw Error('Invalid window')
    try{return {ok:true,value:await fn(...args)}}catch(e){return {ok:false,error:e.message}}
   })
  }
  handle('register',(action,body,token)=>backend.invoke(action,body,token))
  handle('printers',async()=> (await wc.getPrintersAsync()).map(p=>({name:p.name,label:p.displayName||p.name,standard:p.isDefault})))
  handle('print',async name=>{
   if(printing)throw Error('A receipt is already printing.')
   printing=true
   try{
    const printers=await wc.getPrintersAsync()
    const printer=name?printers.find(p=>p.name===name):printers.find(p=>p.isDefault)
    if(!printer)throw Error('Choose your installed Xprinter in Printer settings.')
    const height=await wc.executeJavaScript("document.querySelector('.print-job .receipt')?.getBoundingClientRect().height")
    if(!height)throw Error('No receipt is ready.')
    const options={silent:true,deviceName:printer.name,printBackground:true,copies:1,margins:{marginType:'none'},pageSize:{width:80000,height:Math.ceil(height*25400/96)+11000}}
    await new Promise((resolve,reject)=>wc.print(options,(ok,reason)=>ok?resolve():reject(Error(reason||'Windows rejected the print job.'))))
    return printer.name
   }finally{printing=false}
  })
  win.maximize()
  await win.loadURL('snpos://register/')
 }).catch(err=>{dialog.showErrorBox('SN POS failed to start',err.message);app.quit()})
}
