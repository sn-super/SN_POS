import html2canvas from 'html2canvas'
const identity=d=>JSON.stringify([d.vendorId,d.productId,d.serialNumber||''])
export async function choosePrinter(){
 const usb=(navigator as any).usb
 if(!usb)throw Error('USB access is unavailable. Use Chrome with USB OTG.')
 const selected=await usb.requestDevice({filters:[{classCode:7},{vendorId:0x0483},{vendorId:0x1fc9},{vendorId:0x0456},{vendorId:0x0fe6},{vendorId:0x0416}]})
 try{
  await openPrinter(selected)
 }finally{await selected.close().catch(()=>{})}
 localStorage.usbPrinter=identity(selected)
 localStorage.usbPrinterName=selected.productName||'USB printer'
 return selected.productName||'USB printer'
}
async function openPrinter(printer:any){
 try{
  await printer.open()
  if(!printer.configuration)await printer.selectConfiguration(printer.configurations[0].configurationValue)
 }catch{
  throw Error('Cannot open the USB printer. Check the OTG cable and USB permission. A Windows driver may already control this device.')
 }
 const candidates=printer.configuration.interfaces.flatMap(i=>
  (i.alternates?.length?i.alternates:[i.alternate]).map(alt=>({i,alt,ep:alt.endpoints.find(e=>e.direction==='out'&&e.type==='bulk')}))
 ).filter(c=>c.ep)
 const port=candidates.find(c=>c.alt.interfaceClass===7)||candidates.find(c=>c.alt.interfaceClass===255)
 if(!port)throw Error('This device has no supported USB printer output.')
 try{
  await printer.claimInterface(port.i.interfaceNumber)
  if(port.alt.alternateSetting!==port.i.alternate.alternateSetting)
   await printer.selectAlternateInterface(port.i.interfaceNumber,port.alt.alternateSetting)
 }catch{
  throw Error('Could not claim the USB interface. Close other apps using the printer. Windows drivers can block direct USB access.')
 }
 return port.ep
}
export function raster(image:ImageData){
 const {width,height,data}=image,bytes=Math.ceil(width/8)
 const result=new Uint8Array(8+height*bytes)
 result.set([29,118,48,0,bytes&255,bytes>>8,height&255,height>>8])
 for(let y=0;y<height;y++)for(let x=0;x<width;x++){
  const i=(y*width+x)*4
  if(data[i+3]>128&&data[i]*.299+data[i+1]*.587+data[i+2]*.114<165)
   result[8+y*bytes+(x>>3)]|=128>>(x%8)
 }
 return result
}
export async function windowsPrinter(data?:Uint8Array<ArrayBuffer>){
 let res
 try{
  res=await fetch('http://127.0.0.1:18781/'+(data?'print':'status'),{method:'POST',credentials:'omit',redirect:'error',
   headers:{'X-SN-POS':'1','Content-Type':'application/octet-stream'},body:data,signal:AbortSignal.timeout(data?15000:5000)})
 }catch{throw Error('Open SN-Xprinter.exe on this PC and allow local network access for this POS.')}
 const name=await res.text()
 if(!res.ok)throw Error(name||'Check the Windows print queue.')
 return name
}
export async function printUsb(receipt:HTMLElement,windowsDriver=false){
 let device
 if(!windowsDriver){
 const usb=(navigator as any).usb
 if(!usb)throw Error('Direct printing needs Chrome with USB support.')
 if(!localStorage.usbPrinter)throw Error('Select Connect USB printer in Printer settings.')
 const matches=(await usb.getDevices()).filter(d=>identity(d)===localStorage.usbPrinter)
 if(!matches.length)throw Error('Reconnect the Xprinter in Printer settings.')
 if(matches.length>1)throw Error('Disconnect the duplicate USB printer before printing.')
 device=matches[0]
 }
 const width=Number(localStorage.paperDots)===384?384:576
 const canvas=await html2canvas(receipt,{scale:width/receipt.getBoundingClientRect().width,backgroundColor:'#fff',logging:false,
  onclone:doc=>{const box=doc.querySelector<HTMLElement>('.print-job');if(box)Object.assign(box.style,{position:'absolute',left:'0',top:'0',width:'80mm'})}})
 const ctx=canvas.getContext('2d')
 if(!ctx||!canvas.height||!canvas.width)throw Error('Receipt could not be rendered.')
 const feed=Number(localStorage.snFeed)||5,cut=localStorage.snCut!=='off'
 if(windowsDriver){
  const pixels=raster(ctx.getImageData(0,0,width,canvas.height))
  pixels.set([width/8,feed,Number(cut)],5)
  await windowsPrinter(pixels.subarray(5))
  return
 }
 try{
  const ep=await openPrinter(device)
  async function send(data:Uint8Array){
   const r=await device.transferOut(ep.endpointNumber,data)
   if(r.status!=='ok'||r.bytesWritten!==data.length)throw Error('USB write interrupted. Check paper and cable before reprinting.')
  }
  await send(new Uint8Array([27,64]))
  for(let y=0;y<canvas.height;y+=64){
   await send(raster(ctx.getImageData(0,y,width,Math.min(64,canvas.height-y))))
  }
  await send(new Uint8Array([27,100,feed,...(cut?[29,86,66,0]:[])]))
 }finally{await device.close().catch(()=>{})}
}

