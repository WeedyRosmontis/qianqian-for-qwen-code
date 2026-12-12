import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import fs from 'node:fs';
import {build} from './src/build.mjs';
import bridge from './src/bridge.cjs';
import paths from './src/paths.cjs';
const art=build();
assert.match(String(art.get('/')),/qq-index-type26\.js/);
for(const file of [...fs.readdirSync('src').map(f=>'src/'+f),...fs.readdirSync('theme').map(f=>'theme/'+f),'start.mjs','desktop/main.cjs','desktop/preload.cjs']){
 if(!/\.[cm]?js$/.test(file))continue;
 const result=spawnSync(process.execPath,['--check',file]);
 assert.equal(result.status,0,file+': '+result.stderr);
}
for(const file of ['qq-fan33.js','qq-stars.png','qq-pet.png','qq-gloves-day.png','qq-gloves-night.png','kernel-switch.js'])assert(fs.statSync(art.get('/assets/'+file)).size>0);
assert.throws(()=>paths.entry('10','../bin'));
assert.throws(()=>paths.entry('__proto__','1'));
assert(bridge.quota('insufficient_quota',''));
assert(!bridge.quota('429','rate limit per minute'));
await assert.rejects(bridge.search('  '));
assert.equal((await bridge.search('test',async()=>({output:[{type:'web_search_call'},{type:'message',content:[{text:'ok'}]}]}))).text,'ok');
console.log('Theme, patch hashes, scripts, kernel paths and search tests passed.');

// Exercise the shipped panel effect with a disposable animation canvas as its
// next sibling. The canvas disappears when the shell enters full screen.
const js=art.get('/assets/qq-index-type26.js').toString();
const anchor=js.indexOf('createComment("qq:panel-slot")');
assert(anchor>0);
const start=js.lastIndexOf('const W=_.nextSibling,',anchor);
const end=js.indexOf('},[Jz,Hu,NS]',anchor);
assert(start>0&&end>anchor);
const effect=new Function('_','O','Hu',js.slice(start,end));
for(const keepCanvas of [false,true])for(const keepAnchor of [false,true]){
 const nodes=[];
 const parent={
  ownerDocument:{createComment:()=>({})},
  insertBefore(node,before){
   const i=before===null?nodes.length:nodes.indexOf(before);
   assert(i>=0,'reference node must belong to the same parent');
   nodes.splice(i,0,node);node.parentNode=this;
   node.remove=()=>{if(node.parentNode===this){nodes.splice(nodes.indexOf(node),1);node.parentNode=null}};
  },
  replaceChild(node,ref){this.insertBefore(node,ref);ref.remove()}
 };
 const canvas={},panel={nextSibling:canvas};
 parent.insertBefore(panel,null);parent.insertBefore(canvas,null);
 const restore=effect(panel,parent,{appendChild(node){node.remove()}});
 if(!keepCanvas)canvas.remove();
 if(!keepAnchor)nodes[0].remove();
 restore();
 assert.equal(nodes[0],panel);
 assert.equal(nodes.length,keepCanvas?2:1);
}
console.log('Panel restoration passed with and without animation layers.');
