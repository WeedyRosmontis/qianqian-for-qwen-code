'use strict';
// Only salted-by-workspace SHA-256 identifiers and their order belong here.
// Resolve labels in the web shell, with the daemon's existing workspace permissions.
const fs = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const isKey = s => typeof s === 'string' && /^[0-9a-f]{64}$/.test(s);
const entry = e => e && isKey(e.scope) && isKey(e.key);

module.exports = (directory, send) => {
  const file = path.join(directory, 'favorite-chats.json');
  function read() {
    let raw;
    try { raw = fs.readFileSync(file,'utf8'); }
    catch (e) { if (e.code === 'ENOENT') return []; throw e; }
    const stored = JSON.parse(raw);
    if (stored.version !== 1 || !Array.isArray(stored.items) || !stored.items.every(entry)) throw Error('invalid favorites');
    return stored.items;
  }
  function save(items) {
    fs.mkdirSync(directory,{recursive:true,mode:0o700});
    const tmp = path.join(directory,'.chat-stars-'+randomUUID());
    try {
      fs.writeFileSync(tmp,JSON.stringify({version:1,items}),{flag:'wx',mode:0o600,flush:true});
      fs.renameSync(tmp,file);
    } finally {
      try { fs.unlinkSync(tmp); } catch(e) { if(e.code !== 'ENOENT') throw e; }
    }
  }
  return function favorites(req,res,origin) {
    const answer = (status,data) => send(res,status,data,origin);
    const failed = () => answer(500,{ok:false,error:'favorites storage unavailable'});
    if (req.method === 'GET') {
      try { return answer(200,{ok:true,items:read()}); } catch { return failed(); }
    }
    if (req.method !== 'POST') return answer(405,{ok:false});
    if (!/^application\/json(?:\s*;|$)/i.test(req.headers['content-type'] || '')) return answer(415,{ok:false});
    let body = '';
    req.setEncoding('utf8');
    req.on('data',part=>{ if(body.length<=512) body+=part; });
    req.on('end',()=>{
      if(body.length>512) return answer(413,{ok:false});
      let op;
      try { op=JSON.parse(body); } catch { return answer(400,{ok:false}); }
      if(!entry(op)||typeof op.starred!=='boolean') return answer(400,{ok:false});
      try {
        // Synchronous read/modify/rename serializes independent windows without replacing
        // the whole list with a potentially stale copy supplied by a client.
        const items=read();
        const i=items.findIndex(x=>x.key===op.key&&x.scope===op.scope);
        if(!op.starred && i>=0) {items.splice(i,1);save(items);}
        else if(op.starred && i<0) {items.unshift({scope:op.scope,key:op.key});save(items);}
        return answer(200,{ok:true,items});
      } catch { return failed(); }
    });
  };
};
