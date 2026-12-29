// .NET Framework 4.x. This process accepts bitmap receipts from the production POS only.
using System;
using System.IO;
using System.Text;
using System.Net;
using System.Net.Sockets;
using System.Runtime.InteropServices;
using System.Collections.Generic;

class ReceiptBridge {
 const string Origin="https://sn-pos.hello-snsuper.workers.dev";
 const string Host="127.0.0.1:18781";
 const string Win="winspool.drv";
 [DllImport(Win,CharSet=CharSet.Unicode)] static extern bool GetDefaultPrinter(StringBuilder name,ref int size);
 [DllImport(Win,CharSet=CharSet.Unicode)] static extern bool OpenPrinter(string name,out IntPtr handle,IntPtr defaults);
 [StructLayout(LayoutKind.Sequential,CharSet=CharSet.Unicode)]
 struct Doc {public string name,output,type;}
 [DllImport(Win,CharSet=CharSet.Unicode)] static extern int StartDocPrinter(IntPtr h,int level,ref Doc doc);
 [DllImport(Win)] static extern bool StartPagePrinter(IntPtr h);
 [DllImport(Win)] static extern bool WritePrinter(IntPtr h,byte[] data,int size,out int written);
 [DllImport(Win)] static extern bool EndPagePrinter(IntPtr h);
 [DllImport(Win)] static extern bool EndDocPrinter(IntPtr h);
 [DllImport(Win)] static extern bool AbortPrinter(IntPtr h);
 [DllImport(Win)] static extern bool ClosePrinter(IntPtr h);
 static string Printer(){
  int n=512;var b=new StringBuilder(n);
  if(!GetDefaultPrinter(b,ref n))throw new Exception("Set Xprinter XP-80 as your Windows default printer.");
  string name=b.ToString(),s=name.ToUpperInvariant().Replace(" ","").Replace("-","");
  if(!s.Contains("XPRINTER")&&!s.Contains("XP80"))throw new Exception("The Windows default must be an Xprinter.");
  return name;
 }
 public static byte[] Encode(byte[] data){
  int w=data[0],feed=data[1];
  if((w!=72&&w!=48)||feed>8||data[2]>1||data.Length<=3||(data.Length-3)%w!=0)throw new Exception("Invalid bitmap.");
  var m=new MemoryStream();
  m.WriteByte(27);m.WriteByte(64);
  for(int i=3;i<data.Length;){
   int h=Math.Min(64,(data.Length-i)/w);
   m.Write(new byte[]{29,118,48,0,(byte)w,0,(byte)h,0},0,8);
   m.Write(data,i,h*w);i+=h*w;
  }
  m.Write(new byte[]{27,100,(byte)feed},0,3);
  if(data[2]==1)m.Write(new byte[]{29,86,66,0},0,4);
  return m.ToArray();
 }
 static void Print(string name,byte[] bytes){
  IntPtr h;
  if(!OpenPrinter(name,out h,IntPtr.Zero))throw new Exception("Cannot open Xprinter.");
  try {
   var doc=new Doc{name="SN Farm Shop receipt",type="RAW"};
   if(StartDocPrinter(h,1,ref doc)==0)throw new Exception("Cannot start receipt.");
   int count;
   if(!StartPagePrinter(h)||!WritePrinter(h,bytes,bytes.Length,out count)||count!=bytes.Length||!EndPagePrinter(h)||!EndDocPrinter(h)){
    AbortPrinter(h);throw new Exception("Check Windows print queue before retrying.");
   }
  }finally{ClosePrinter(h);}
 }
 static void Reply(Stream stream,string status,string text){
  byte[] body=Encoding.UTF8.GetBytes(text);
  byte[] header=Encoding.ASCII.GetBytes("HTTP/1.1 "+status+"\r\nConnection: close\r\nCache-Control: no-store\r\nContent-Type: text/plain; charset=utf-8\r\nAccess-Control-Allow-Origin: "+Origin+"\r\nAccess-Control-Allow-Private-Network: true\r\nAccess-Control-Allow-Methods: POST, OPTIONS\r\nAccess-Control-Allow-Headers: Content-Type, X-SN-POS\r\nContent-Length: "+body.Length+"\r\n\r\n");
  stream.Write(header,0,header.Length);stream.Write(body,0,body.Length);
 }
 public static void Serve(Stream stream){
  var header=new StringBuilder();
  while(header.Length<8192){
   int c=stream.ReadByte();if(c<0)return;header.Append((char)c);
   if(c==10&&header.Length>=4&&header.ToString(header.Length-4,4)=="\r\n\r\n")break;
  }
  if(header.Length>=8192)return;
  var lines=header.ToString().Split('\n');
  var headers=new Dictionary<string,string>(StringComparer.OrdinalIgnoreCase);
  foreach(string line in lines){int i=line.IndexOf(':');if(i>0)headers.Add(line.Substring(0,i),line.Substring(i+1).Trim());}
  if(headers["Host"]!=Host||headers["Origin"]!=Origin||headers.ContainsKey("Transfer-Encoding"))return;
  string[] parts=lines[0].Split(' ');
  if(parts[1]!="/print"&&parts[1]!="/status")return;
  if(parts[0]=="OPTIONS"){Reply(stream,"204 No Content","");return;}
  if(parts[0]!="POST"||headers["X-SN-POS"]!="1")return;
  try{
   string name=Printer();
   if(parts[1]=="/print"){
    int n=int.Parse(headers["Content-Length"]);
    if(n<4||n>1500000)throw new Exception("Invalid receipt size.");
    byte[] data=new byte[n];
    for(int i=0;i<n;){int got=stream.Read(data,i,n-i);if(got<=0)return;i+=got;}
    Print(name,Encode(data));
    Console.WriteLine(DateTime.Now+"  Receipt sent to "+name);
   }
   Reply(stream,"200 OK",name);
  }catch(Exception e){Reply(stream,"400 Error",e.Message);}
 }
 static void Main(){
  var listener=new TcpListener(IPAddress.Loopback,18781);
  try{listener.Start();}catch{Console.WriteLine("Port 18781 busy. Check if the helper is already running.");Console.ReadLine();return;}
  Console.WriteLine("SN Farm Shop | XP-80 web print helper\nKeep this window open while printing. Close it to stop.");
  for(;;){
   using(var c=listener.AcceptTcpClient()){
    try{c.ReceiveTimeout=4000;c.SendTimeout=4000;Serve(c.GetStream());}catch(Exception e){Console.WriteLine(e.Message);}
   }
  }
 }
}
