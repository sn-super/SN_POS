const {contextBridge,ipcRenderer}=require('electron')
async function call(channel,...params){
 const response=await ipcRenderer.invoke(channel,...params)
 if(!response.ok)throw Error(response.error)
 return response.value
}
contextBridge.exposeInMainWorld('snDesktop',{
 invoke:(a,b,t)=>call('register',a,b,t),
 printers:()=>call('printers'),
 print:name=>call('print',name)
})
