'use strict';
// Shared by the HTTP bridge and standalone MCP process. Node 22.16+.
const fs=require('node:fs'),path=require('node:path'),{DatabaseSync}=require('node:sqlite');
const providers=['plan','luna','deepseek'];
const defaults={enabled:false,deepseek:false,onError:false,limits:{plan:{day:100,month:1000},luna:{day:20,month:200},deepseek:{day:100,month:1000}}};
const DS_MILLI=5; // CNY 0.005 per successful nonempty Search API request.
function integer(n){return Number.isSafeInteger(n)&&n>=0?n:null}
function meter(d){
 const u=d?.usage||{},n=integer(d?.tool_usage?.web_search?.num_requests),c=integer(u.x_tools?.web_search?.count);
 const events=Array.isArray(d?.output)?d.output.filter(x=>x.type==='web_search_call'&&x.status!=='failed').length:null;
 return {input:integer(u.input_tokens),output:integer(u.output_tokens),cached:integer(u.input_tokens_details?.cached_tokens??u.cached_input_tokens),
  searches:n??c??events,searchSource:n!==null?'reported_requests':c!==null?'intent_count':events!==null?'output_events':null};
}
function periods(now){
 const d=new Date(now),day=new Date(d.getFullYear(),d.getMonth(),d.getDate()).getTime(),month=new Date(d.getFullYear(),d.getMonth(),1).getTime();
 return {day,month};
}
function createLedger(dir,clock=Date.now){
 fs.mkdirSync(dir,{recursive:true,mode:0o700});
 const file=path.join(dir,'search-usage.sqlite');
 fs.closeSync(fs.openSync(file,'a',0o600));
 const db=new DatabaseSync(file);
 db.exec('PRAGMA busy_timeout=5000; CREATE TABLE IF NOT EXISTS settings (id INTEGER PRIMARY KEY CHECK(id=1), value TEXT NOT NULL); CREATE TABLE IF NOT EXISTS attempts (id INTEGER PRIMARY KEY, provider TEXT NOT NULL, started INTEGER NOT NULL, ended INTEGER, outcome TEXT NOT NULL, input INTEGER, output INTEGER, cached INTEGER, searches INTEGER, search_source TEXT, charge_milli INTEGER); CREATE INDEX IF NOT EXISTS attempts_provider_started ON attempts(provider,started);');
 const initial=structuredClone(defaults);
 try{initial.enabled=JSON.parse(fs.readFileSync(path.join(dir,'search-luna.json'),'utf8')).enabled===true}catch{}
 db.prepare('INSERT OR IGNORE INTO settings VALUES (1,?)').run(JSON.stringify(initial));
 function transaction(fn){
  db.exec('BEGIN IMMEDIATE');
  try{const result=fn();db.exec('COMMIT');return result}catch(e){db.exec('ROLLBACK');throw e}
 }
 function settings(){return JSON.parse(db.prepare('SELECT value FROM settings WHERE id=1').get().value)}
 function update(patch){
  return transaction(()=>{
   const s=settings();
   for(const k of ['enabled','deepseek','onError'])if(Object.hasOwn(patch,k)){
    if(typeof patch[k]!=='boolean')throw Error('搜索设置无效');s[k]=patch[k];
   }
   if(Object.hasOwn(patch,'limits')){
    const l=patch.limits;
    if(!l||typeof l!=='object'||Array.isArray(l))throw Error('搜索限额无效');
    for(const p of providers)if(Object.hasOwn(l,p)){
     for(const period of ['day','month']){
      const n=l[p]?.[period];
      if(integer(n)===null||n>100000)throw Error('限额须为 0 至 100000 的整数');
      s.limits[p][period]=n;
     }
    }
   }
   db.prepare('UPDATE settings SET value=? WHERE id=1').run(JSON.stringify(s));
   return s;
  });
 }
 function begin(provider){
  if(!providers.includes(provider))throw Error('未知搜索渠道');
  return transaction(()=>{
   const s=settings(),now=clock(),since=periods(now);
   if((provider==='luna'&&!s.enabled)||(provider==='deepseek'&&!s.deepseek))throw Object.assign(Error('备用搜索渠道未开启'),{blocked:true});
   for(const period of ['day','month']){
    const n=db.prepare('SELECT count(*) AS n FROM attempts WHERE provider=? AND started>=?').get(provider,since[period]).n;
    if(n>=s.limits[provider][period])throw Object.assign(Error(provider+' 已达本地'+(period==='day'?'日':'月')+'搜索限额'),{blocked:true});
   }
   return Number(db.prepare("INSERT INTO attempts(provider,started,outcome,charge_milli) VALUES (?,?,'pending',?)").run(provider,now,provider==='deepseek'?DS_MILLI:null).lastInsertRowid);
  });
 }
 function finish(id,outcome,usage={},charge){
  if(!['ok','empty','quota','error','unknown'].includes(outcome))throw Error('未知用量状态');
  const chargeValue=charge===0||charge===DS_MILLI?charge:null;
  const changes=db.prepare("UPDATE attempts SET ended=?,outcome=?,input=?,output=?,cached=?,searches=?,search_source=?,charge_milli=CASE WHEN provider='deepseek' THEN COALESCE(?,charge_milli) ELSE NULL END WHERE id=? AND outcome='pending'").run(clock(),outcome,integer(usage.input),integer(usage.output),integer(usage.cached),integer(usage.searches),['reported_requests','intent_count','output_events','cli_events','direct'].includes(usage.searchSource)?usage.searchSource:null,chargeValue,id).changes;
  if(changes!==1)throw Error('搜索用量结算失败');
 }
 function summary(){
  const since=periods(clock());
  function aggregate(start){
   const rows=db.prepare("SELECT provider,count(*) AS attempts, sum(outcome='ok') AS successes, sum(outcome='pending' OR outcome='unknown') AS uncertain, sum(input) AS input, sum(output) AS output, sum(cached) AS cached, sum(searches) AS searches, sum(input IS NULL OR output IS NULL) AS missing_tokens, sum(CASE WHEN search_source='reported_requests' OR search_source='direct' OR search_source='cli_events' THEN searches ELSE 0 END) AS reported_searches, sum(CASE WHEN search_source='intent_count' OR search_source='output_events' THEN searches ELSE 0 END) AS observed_searches, sum(charge_milli) AS reserved_milli, sum(CASE WHEN outcome='ok' THEN charge_milli ELSE 0 END) AS confirmed_milli FROM attempts WHERE started>=? GROUP BY provider").all(start);
   return Object.fromEntries(providers.map(p=>[p,rows.find(r=>r.provider===p)||{attempts:0,successes:0,uncertain:0,input:null,output:null,cached:null,searches:null,missing_tokens:0,reported_searches:0,observed_searches:0,reserved_milli:p==='deepseek'?0:null,confirmed_milli:p==='deepseek'?0:null}]));
  }
  return {today:aggregate(since.day),month:aggregate(since.month),recent:db.prepare('SELECT id,provider,started,ended,outcome,input,output,cached,searches,search_source,charge_milli FROM attempts ORDER BY id DESC LIMIT 20').all()};
 }
 return {settings,update,begin,finish,summary,close:()=>db.close()};
}
module.exports={createLedger,meter,DS_MILLI,defaults};
