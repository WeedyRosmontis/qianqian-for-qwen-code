import fs from 'node:fs';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import * as T from 'three';
import {PNG} from 'pngjs';
import assert from 'node:assert/strict';
globalThis.self=globalThis;
globalThis.createImageBitmap=async blob=>PNG.sync.read(Buffer.from(await blob.arrayBuffer()));
const {scene,animations}=await new GLTFLoader().parseAsync(new Uint8Array(fs.readFileSync(process.argv[2])).buffer,'');
const map=scene.getObjectByName('Silk').material.map;
let n=0;
scene.traverse(o=>{if(o.isMesh)n+=(o.geometry.index?.count||o.geometry.attributes.position.count)/3});
assert(n===389972 && animations[0].tracks.length===56 && map.image.width>1500);
const mixer=new T.AnimationMixer(scene);
mixer.clipAction(animations[0]).play();
const sides=[];
for(const t of [0,.55,1.5,2.4,3.47]){
 mixer.setTime(t);
 const left=scene.getObjectByName('Rib_0');
 const right=scene.getObjectByName('Rib_18');
 assert(Math.abs(left.rotation.z-Math.PI/3)<.0001);
 sides.push(right.rotation.z.toFixed(4));
}
assert(sides[0]>0 && sides[2]<-1 && sides[4]>0);
console.log(n,animations[0].name,animations[0].tracks.length,map.image.width,map.image.height,sides);
