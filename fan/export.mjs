import fs from 'node:fs';
import {PNG} from 'pngjs';
import * as T from 'three';
import {GLTFExporter} from 'three/addons/exporters/GLTFExporter.js';
import {createFan} from './fan.mjs';
globalThis.FileReader=class {
  readAsArrayBuffer(blob){blob.arrayBuffer().then(result=>{this.result=result;this.onloadend?.({target:this})})}
};
const image=fs.readFileSync(process.argv[2]||'qq-brocade.png');
const {root,joints,setOpen}=createFan(null,PNG.sync.read(image));
const time=[],values=joints.map(()=>[]);
const ease=(t,a,b)=>T.MathUtils.smoothstep(t,a,b);
for(let i=0;i<=216;i++){
  const t=i/60;
  const open=.085+.915*(ease(t,.05,1.30)-ease(t,2.13,3.48));
  setOpen(open,.19*Math.sin(7.7*t)*Math.sin(Math.PI*t/3.6)**2);
  time.push(t);
  joints.forEach((j,n)=>values[n].push(...j.quaternion.toArray()));
}
setOpen(1);
const anim=new T.AnimationClip('Unfurl',3.6,joints.map((j,i)=>
  new T.QuaternionKeyframeTrack(j.name+'.quaternion',time,values[i])));
let triangles=0;
root.traverse(o=>{
  if(!o.isMesh)return;
  const g=o.geometry;
  triangles+=(g.index?.count||g.attributes.position.count)/3;
  if(o.material.name==='Brocade'){
    const uv=g.attributes.uv;
    for(let i=0;i<uv.count;i++)uv.setY(i,1-uv.getY(i));
  }
});
const glb=Buffer.from(await new GLTFExporter().parseAsync(root,{binary:true,animations:[anim]}));
const n=glb.readUInt32LE(12);
const json=JSON.parse(glb.subarray(20,20+n));
const bin=glb.subarray(28+n);
json.images=[{mimeType:'image/png',bufferView:json.bufferViews.length}];
json.textures=[{source:0}];
json.materials.find(x=>x.name==='Brocade').pbrMetallicRoughness.baseColorTexture={index:0};
json.bufferViews.push({buffer:0,byteOffset:bin.length,byteLength:image.length});
const pad=(b,x=0)=>Buffer.concat([b,Buffer.alloc((4-b.length%4)%4,x)]);
const data=pad(Buffer.concat([bin,image]));
json.buffers[0].byteLength=data.length;
const text=pad(Buffer.from(JSON.stringify(json)),32);
const word=n=>{const b=Buffer.alloc(4);b.writeUInt32LE(n);return b;};
const packed=Buffer.concat([Buffer.from('glTF'),word(2),word(28+text.length+data.length),
  word(text.length),Buffer.from('JSON'),text,word(data.length),Buffer.from('BIN\0'),data]);
fs.writeFileSync(process.argv[3]||'Moonflower.glb',packed);
console.log({triangles,joints:joints.length,frames:time.length,bytes:packed.length});
