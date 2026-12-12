import fs from 'node:fs';
import path from 'node:path';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {createHash,randomUUID} from 'node:crypto';
import paths from './paths.cjs';
const {base,config,entry,patterns}=paths;
const exec=promisify(execFile);
const win=process.platform==='win32';
const curl=win?'curl.exe':'curl';
const run=async(cmd,args,cwd=base,timeout=300000)=>(await exec(cmd,args,{cwd,timeout,windowsHide:true,maxBuffer:16*1024*1024})).stdout.trim();
const download=(url,out)=>run(curl,['-q','-fsSL','--proto','=https','--proto-redir','=https','--retry','1','--max-time',out?'180':'20','--max-filesize',out?'300000000':'12000000',...(out?['-o',out]:[]),url]);
const repo='QwenLM/qwen-code';
const rank=v=>v?Number(v.split('.')[2].split('-')[0])*1e6+(v.includes('-')?Number(v.split('.').at(-1)):999999):-1;
const npm=process.env.npm_execpath || path.resolve(path.dirname(process.execPath),win?'node_modules/npm/bin/npm-cli.js':'../lib/node_modules/npm/bin/npm-cli.js');
async function candidate(id,installed){
 if(id==='029'){
  const versions=JSON.parse(await run(process.execPath,[npm,'view','@qwen-code/qwen-code','versions','--json','--registry=https://registry.npmjs.org/']));
  return {version:versions.filter(v=>patterns[id].test(v)).sort((a,b)=>rank(b)-rank(a))[0]};
 }
 if(!['win32','linux'].includes(process.platform)||process.arch!=='x64')throw Error('unsupported');
 const name=win?'qwen-windows-x64.zip':'qwen-linux-x64.tar.gz';
 let all;
 try{all=JSON.parse(await download('https://api.github.com/repos/'+repo+'/releases?per_page=100'))}
 catch(e){
  // GitHub may rate-limit unsigned API calls. Only bootstrap the verified
  // baseline in that case. Never report an existing installation as current.
  if(installed)throw e;
  const version='1.0.0-preview.2';
  return {version,url:'https://github.com/'+repo+'/releases/download/v'+version+'/'+name,
   digest:win?'408a8157b97497db955f9414008555a1a6cb4ec6e55676aa33ac83b0463df3ed':'1543dfc2562b520bc03ba483f09d4acc41843f026b4187ccb76c7ea9f4fe58e8'};
 }
 const choices=all.filter(r=>!r.draft&&r.tag_name.startsWith('v')&&patterns[id].test(r.tag_name.slice(1)))
 .map(r=>({version:r.tag_name.slice(1),asset:r.assets.find(a=>a.name===name)}))
 .filter(r=>r.asset?.digest?.match(/^sha256:[0-9a-f]{64}$/));
 const top=choices.sort((a,b)=>rank(b.version)-rank(a.version))[0];
 if(!top)throw Error('release unavailable');
 const url='https://github.com/'+repo+'/releases/download/v'+top.version+'/'+name;
 if(top.asset.browser_download_url!==url)throw Error('invalid URL');
 return {version:top.version,url,digest:top.asset.digest.slice(7)};
}
async function install(id,{version,url,digest}){
 const target=entry(id,version);
 const stage=fs.mkdtempSync(path.join(base,'install-'));
 try{
  const binary=path.join(stage,path.relative(path.join(base,version),target));
  if(id==='10'){
   const file=path.join(stage,win?'package.zip':'package.tgz');
   await download(url,file);
   if(createHash('sha256').update(fs.readFileSync(file)).digest('hex')!==digest)throw Error('checksum');
   const tar=win?'tar.exe':'tar';
   const item=(await run(tar,['-tf',file])).split(/\r?\n/).find(n=>/^(?:\.\/)?(?:[\w.-]+\/)*qwen(?:\.exe)?$/.test(n)&&!n.includes('..'));
   if(!item)throw Error('archive');
   await run(tar,['-xf',file,'-C',stage,item]);
   if(!fs.lstatSync(path.join(stage,item)).isFile())throw Error('invalid executable');
   if(path.join(stage,item)!==binary)fs.renameSync(path.join(stage,item),binary);
   fs.rmSync(file);
  }else{
   await run(process.execPath,[npm,'install','--prefix',stage,'--registry=https://registry.npmjs.org/','--ignore-scripts','--no-audit','--no-fund','@qwen-code/qwen-code@'+version],stage);
  }
  const output=await run(id==='10'?binary:process.execPath,[...(id==='10'?[]:[binary]),'--version'],stage,30000);
  if(!output.includes(version))throw Error('version mismatch');
  if(!fs.existsSync(target))fs.renameSync(stage,path.join(base,version));
 }finally{fs.rmSync(stage,{recursive:true,force:true})}
}
export function engines(restart){
 fs.mkdirSync(base,{recursive:true,mode:0o700});
 const state={current:'029','10':{},'029':{}};
 try{
  const data=JSON.parse(fs.readFileSync(config));
  for(const id of Object.keys(patterns)){
   const item=data[id];
   state[id].auto=item?.auto===true;
   if(patterns[id].test(item?.version)&&fs.existsSync(entry(id,item.version)))state[id].version=item.version;
  }
  if(data.current==='10'&&state['10'].version)state.current='10';
 }catch{}
 const save=()=>{
  const tmp=config+'.'+randomUUID();
  fs.writeFileSync(tmp,JSON.stringify(state),{mode:0o600});
  fs.renameSync(tmp,config);
 };
 const progress={'10':{},'029':{}};
 function status(){
  return {ok:true,current:state.current,kernels:['029','10'].map(id=>{
   const version=state[id].version||(id==='029'?'0.29.6':'');
   return {id,version,installed:!!version,autoUpdate:!!state[id].auto,short:id==='10'?'预览':'稳定',
    label:'Qwen Code '+(version||'1.0 Preview'),desc:!version?'首次使用请点「检查并更新」安装':id==='10'?'预览通道 · 实验性支持':'稳定通道',...progress[id]};
  })};
 }
 async function update(id){
  const p=progress[id];
  if(p.checking)return;
  Object.assign(p,{checking:true,updateError:false,updateMessage:'正在查询版本…'});
  try{
   const c=await candidate(id,state[id].version);
   if(!c.version)throw Error('no version');
   if(rank(c.version)>rank(state[id].version||(id==='029'?'0.29.6':''))){
    p.updateMessage='正在安装 '+c.version;
    await install(id,c);
    state[id].version=c.version;save();
    p.updateMessage='已安装 '+c.version+'，重启后生效';
   }else p.updateMessage='已是最新版本';
   p.checkedAt=Date.now();
  }catch(e){p.updateError=true;p.updateMessage='更新失败，已保留原版本。请检查网络和运行环境。';console.warn('Kernel update failed',id,e.code||e.name)}
  finally{p.checking=false}
 }
 const daily=()=>{for(const id of Object.keys(patterns))if(state[id].auto)update(id)};
 setInterval(daily,86400000).unref();
 let switching=false;
 async function route(req,res,send){
  if(req.method==='GET'&&req.url==='/companion/engines/status')return send(res,200,status());
  if(req.method!=='POST'||!req.headers.origin||req.headers['content-type']!=='application/json')return send(res,403,{});
  try{
   let text=''; for await(const piece of req){text+=piece;if(text.length>512)return send(res,413,{})}
   const {id,action,enabled}=JSON.parse(text);
   if(!Object.hasOwn(patterns,id)||typeof id!=='string')return send(res,400,{});
   if(req.url==='/companion/engines/switch'){
    if(switching||progress[id].checking||!status().kernels.find(k=>k.id===id).installed)return send(res,409,{});
    switching=true;
    try{await restart(id);state.current=id;save()}finally{switching=false}
   }else if(req.url==='/companion/engines/kernel/update'){
    if(action==='auto'&&typeof enabled==='boolean'){state[id].auto=enabled;save();if(enabled)update(id)}
    else if(action==='update')update(id);
    else return send(res,400,{});
   }else return send(res,404,{});
   send(res,200,status());
  }catch{send(res,400,{ok:false})}
 }
 return {route,status,daily};
}
