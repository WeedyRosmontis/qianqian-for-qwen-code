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
