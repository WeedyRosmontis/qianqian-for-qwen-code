import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import http from 'node:http';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {setTimeout as wait} from 'node:timers/promises';
import {engines} from './src/engines.mjs';
import paths from './src/paths.cjs';
import {build,upstream} from './src/build.mjs';
import favorites from './src/favorites.cjs';
import speech from './src/bridge.cjs';

const host='127.0.0.1',port=Number(process.env.QIANQIAN_PORT||4189);
const publicHost=host+':'+port,origin='http://'+publicHost;
const openWeb=process.argv[2]==='--open';
const workspace=path.resolve(process.argv[openWeb?3:2]||path.join(os.homedir(),'qianqian-workspace'));
fs.mkdirSync(workspace,{recursive:true});
const assets=build();
const mime={'.css':'text/css','.svg':'image/svg+xml','.png':'image/png','.webp':'image/webp','.js':'text/javascript','.bin':'application/octet-stream'};
function send(res,code,data){res.writeHead(code,{'content-type':'application/json','cache-control':'no-store'});res.end(JSON.stringify(data))}
const stars=favorites(path.join(os.homedir(),'.qianqian'),send);
let current,internal,backend;
const privateServers=new Set();
async function launch(id){
 const probe=http.createServer();
 probe.listen(0,host);await once(probe,'listening');
 const next=probe.address().port;
 await new Promise(resolve=>probe.close(resolve));
 const env={...process.env,QWEN_CLI_ENTRY:id==='10'?path.join(import.meta.dirname,'src/preview.cjs'):paths.entry(id)};
 delete env.QIANQIAN_TOKEN_PLAN_KEY;
 const child=spawn(process.execPath,[path.join(upstream,'cli-entry.js'),'serve','--hostname',host,'--port',String(next),'--workspace',workspace,'--no-open'],{env,cwd:workspace,stdio:['ignore','ignore','inherit']});
 privateServers.add(child);
 child.on('exit',code=>{
  privateServers.delete(child);
  if(child===current)process.exit(code??1);
 });
 const address='http://'+host+':'+next;
 for(let i=0;i<100&&child.exitCode===null;i++){
  try{
   if((await fetch(address+'/health',{signal:AbortSignal.timeout(500)})).ok){
    const old=current;
    current=child;internal=next;backend=address;old?.kill();
    return;
   }
  }catch{}
  await wait(180);
 }
 child.kill();
 throw Error('Qwen Code startup failed');
}
const manager=engines(launch);
function allowed(req){
 return req.headers.host===publicHost&&(!req.headers.origin||req.headers.origin===origin)&&
 !['cross-site','same-site'].includes(req.headers['sec-fetch-site'])&&req.url.startsWith('/')&&!req.url.startsWith('//');
}
function headers(req){
 const h={...req.headers,host:host+':'+internal};
 if(h.origin)h.origin=backend;
 if(h.referer)h.referer=backend+'/';
 return h;
}
const server=http.createServer((req,res)=>{
 if(!allowed(req))return send(res,403,{error:'仅限本机同源访问'});
 const url=req.url.split('?')[0];
 if(url.startsWith('/companion/engines/'))return manager.route(req,res,send);
 if(url==='/companion/favorites')return stars(req,res,origin,send);
 if(url.startsWith('/companion/tools/'))return speech.route(req,res,req.headers.origin,send);
 if(assets.has(url)){
  const content=assets.get(url);
  res.setHeader('content-type',mime[path.extname(url)]||'text/html; charset=utf-8');
  res.setHeader('cache-control','no-store');
  res.setHeader('X-Content-Type-Options','nosniff');
  res.setHeader('Content-Security-Policy',"default-src 'self'; script-src 'self' 'unsafe-inline' 'unsafe-eval' 'wasm-unsafe-eval' data:; style-src 'self' 'unsafe-inline' data:; img-src 'self' data: blob:; font-src 'self' data:; media-src 'self' data:; worker-src 'self' blob:; base-uri 'none'; frame-src http: https: blob:; frame-ancestors 'none'; connect-src 'self' https://unpkg.com/@qwen-code/");
  if(Buffer.isBuffer(content))return res.end(content);
  return fs.createReadStream(content).on('error',()=>res.destroy()).pipe(res);
 }
 const proxy=http.request({host,port:internal,path:req.url,method:req.method,headers:headers(req)},r=>{
  res.writeHead(r.statusCode,r.headers);r.pipe(res);
 });
 proxy.on('error',()=>res.destroy());res.on('close',()=>proxy.destroy());req.pipe(proxy);
});
server.on('upgrade',(req,socket,head)=>{
 if(!allowed(req)||req.headers.origin!==origin)return socket.destroy();
 const u=http.request({host,port:internal,path:req.url,headers:headers(req)});
 u.on('upgrade',(response,up,first)=>{
  socket.write('HTTP/1.1 101 Switching Protocols\r\n'+Object.entries(response.headers).map(([k,v])=>k+': '+v).join('\r\n')+'\r\n\r\n');
  up.write(head);socket.write(first);
  up.on('error',()=>socket.destroy());socket.on('error',()=>up.destroy());socket.pipe(up).pipe(socket);
 });
 u.on('error',()=>socket.destroy());u.on('response',()=>socket.destroy());u.end();
});
process.on('exit',()=>{for(const child of privateServers)child.kill()});
for(const s of ['SIGTERM','SIGINT'])process.on(s,()=>process.exit(0));
if(process.send)process.on('disconnect',()=>process.exit(0));
await launch(manager.status().current);
server.listen(port,host,()=>{
 console.log('千千已启动  '+origin+'  ·  Ctrl+C 退出');
 process.send?.({ready:origin});
 if(openWeb){const win=process.platform==='win32';const browser=spawn(win?'rundll32.exe':'xdg-open',win?['url.dll,FileProtocolHandler',origin]:[origin],{stdio:'ignore',detached:true});browser.on('error',()=>console.log(origin));browser.unref()}
 manager.daily();
});
