import html2canvas from 'html2canvas'
let device:any
export async function choosePrinter(){
 const usb=(navigator as any).usb
 if(!usb)throw Error('USB access is unavailable. Use Chrome on Android or select system printing.')
 const selected=await usb.requestDevice({filters:[{classCode:7},{vendorId:0x0483},{vendorId:0x1fc9},{vendorId:0x0456},{vendorId:0x0fe6},{vendorId:0x0416}]})
 device=selected
 localStorage.usbPrinter=JSON.stringify([selected.vendorId,selected.productId,selected.serialNumber||''])
 return selected.productName||'USB printer'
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
export async function printUsb(receipt:HTMLElement){
 const usb=(navigator as any).usb
 if(!usb)throw Error('Use Chrome with USB support or select system printing.')
 if(!device)device=(await usb.getDevices()).find(d=>JSON.stringify([d.vendorId,d.productId,d.serialNumber||''])===localStorage.usbPrinter)
 if(!device)throw Error('Reconnect the printer in Printer settings.')
 const width=Number(localStorage.paperDots)===384?384:576
 const canvas=await html2canvas(receipt,{scale:width/receipt.getBoundingClientRect().width,backgroundColor:'#fff',logging:false,
  onclone:doc=>{const box=doc.querySelector<HTMLElement>('.print-job');if(box)Object.assign(box.style,{position:'static',width:'80mm'})}})
 const ctx=canvas.getContext('2d')!
 try{
  await device.open()
  if(!device.configuration)await device.selectConfiguration(device.configurations[0].configurationValue)
  const iface=device.configuration.interfaces.find(i=>[7,255].includes(i.alternate.interfaceClass)&&i.alternate.endpoints.some(ep=>ep.direction==='out'&&ep.type==='bulk'))
  if(!iface)throw Error('No ESC/POS USB output. Use the system print driver.')
  await device.claimInterface(iface.interfaceNumber)
  const ep=iface.alternate.endpoints.find(e=>e.direction==='out'&&e.type==='bulk')
  async function send(data:Uint8Array){
   const r=await device.transferOut(ep.endpointNumber,data)
   if(r.status!=='ok'||r.bytesWritten!==data.length)throw Error('USB write interrupted. Check paper and cable before reprinting.')
  }
  await send(new Uint8Array([27,64]))
  for(let y=0;y<canvas.height;y+=64){
   await send(raster(ctx.getImageData(0,y,width,Math.min(64,canvas.height-y))))
  }
  await send(new Uint8Array([27,100,5,29,86,66,0]))
 }finally{await device.close().catch(()=>{});device=null}
}
