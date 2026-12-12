// QV15: animated cubic paths, piecewise-linear gradient meshes and measured motion.
// Units: Beziers use eighths of a stage unit. Mesh vertices use half units.
(()=>{
'use strict';
const clamp=(x,a,b)=>Math.max(a,Math.min(b,x));
async function inflate(bytes){
 const stream=new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate'));
 return new Uint8Array(await new Response(stream).arrayBuffer());
}
async function unpack(bin){
 const [magic,w,h,s,n,packed]=new Uint32Array(bin,0,6);
 if(magic!==0x35315651||s!==6||!n||n>1024||w!==612||h!==1044)throw Error('Unknown performance');
 const nx=w/s+1,ny=h/s+1;
 const list=new Uint32Array(bin,24,2*n);
 let p=24+8*n;
 const frames=[],data=new Uint8Array(bin,p,packed);
 p+=packed;
 for(let i=0;i<n;i++){
  const len=list[i*2+1],t=list[i*2];
  if(!len||(i>0&&t<=frames[i-1].t))throw Error('Invalid keyframe');
  frames.push({t,data:new Uint8Array(bin,p,len)});
  p+=len;
 }
 if(p!==bin.byteLength)throw Error('Incomplete performance');
 const geo=await inflate(data);
 const size=n*nx*ny*5;
 if(geo.length!==size&&geo.length!==size+n*8)throw Error('Invalid surface');
 const drift=geo.length===size?new Int16Array(n*4):new Int16Array(geo.buffer,size,n*4);
 return {w,h,nx,ny,frames,geo,drift,duration:frames[n-1].t+66};
}
async function decode(data){
 const b=await inflate(data);
 const [n,k]=new Uint32Array(b.buffer,0,2);
 if(n>400000||k>n*6||k%3||8+n*5+k>b.length)throw Error('Invalid vector mesh');
 let p=8;
 function read(){
  let a=b[p++];
  if(a<128)return a;
  let q=b[p++];a=(a&127)|((q&127)<<7);
  if(q>=128){q=b[p++];a|=(q&127)<<14;if(q>=128)throw Error('Invalid number')}
  return a;
 }
 function diff(){const a=read();return (a>>>1)^-(a&1)}
 const vertices=new Uint8Array(n*8),coords=new Uint16Array(vertices.buffer);
 const indices=new Uint32Array(k);
 let x=0,y=0,r=0,g=0,l=0;
 for(let i=0;i<n;i++){
   coords[4*i]=x+=diff();coords[4*i+1]=y+=diff();
   vertices[i*8+4]=r+=b[p++];vertices[i*8+5]=g+=b[p++];vertices[i*8+6]=l+=b[p++];
 }
 let q=0;
 for(let i=0;i<k;i+=3){
   indices[i]=q+=read();indices[i+1]=q+read();indices[i+2]=q+read();
 }
 function path(){
  const a=new Path2D();let x=0,y=0,open=false;
  for(;;){
   const code=b[p++];
   if(code===3)a.bezierCurveTo(x+=diff(),y+=diff(),x+=diff(),y+=diff(),x+=diff(),y+=diff());
   else if(code===2){a.lineTo(x+=diff(),y+=diff());a.lineTo(x+=diff(),y+=diff())}
   else if(code===1||code===0){
     if(open)a.closePath();
     if(!code)break;
     a.moveTo(x+=diff(),y+=diff());open=true;
   }else throw Error('Invalid curve');
  }
  return a;
 }
 const paths=[path(),path(),path()];
 if(p!==b.length)throw Error('Incomplete vector');
 return {vertices,coords,indices,paths};
}
const vs=`#version 300 es
precision highp float;
layout(location=0)in vec2 xy;
layout(location=1)in vec3 paint;
uniform vec2 view;
uniform vec2 translation;
uniform float offset;
uniform vec2 bounds;
uniform sampler2D flow;
uniform sampler2D relief;
out vec2 uv;
out vec3 shade;
out float elevation;
vec4 sampleAt(ivec2 p){
 vec4 q=texelFetch(flow,clamp(p,ivec2(0),textureSize(flow,0)-1),0)*255.-128.;
 return q*abs(q)/(12.1*12.1);
}
vec4 motionAt(vec2 v){
 vec2 a=v*vec2(textureSize(flow,0))-.5;
 ivec2 p=ivec2(floor(a));vec2 t=fract(a);
 return mix(mix(sampleAt(p),sampleAt(p+ivec2(1,0)),t.x),
            mix(sampleAt(p+ivec2(0,1)),sampleAt(p+ivec2(1,1)),t.x),t.y);
}
void main(){
 vec2 st=(xy+.5)*.5;
 uv=st/bounds;
 vec2 v=(st/6.+.5)/vec2(textureSize(flow,0));
 vec4 mv=motionAt(v);
 float z=texture(relief,v).r*255.;
 vec2 m=offset>0.?mv.rg:mv.ba;
 vec2 pos=st+(m+translation)*abs(offset);
 float depth=z-91.;
 pos=(pos-bounds*.5)*(1.+depth*.00018*length(view))+bounds*.5+depth*view;
 shade=paint;
 elevation=z;
 gl_Position=vec4(pos/bounds*vec2(2.,-2.)+vec2(-1.,1.),-z/255.,1.);
}`;
const fs=`#version 300 es
precision highp float;
in vec2 uv;
in vec3 shade;
in float elevation;
uniform sampler2D ink;
uniform int mode;
out vec4 outColor;
void main(){
 vec4 m=texture(ink,uv);
 float a=m.a;
 if(a<.002)discard;
 float line=clamp((m.r/a-.50196)*2.,-1.,1.);
 vec3 rgb=shade*(1.+.177*min(0.,line));
 rgb=mix(rgb,vec3(1.,.996,1.),.20*max(0.,line));
 if(mode==1)rgb=mix(vec3(.07,.10,.27),vec3(.94,.80,.62),smoothstep(34.,219.,elevation));
 if(mode==2)rgb=mix(mix(vec3(.71,.76,.97),vec3(.12,.10,.27),max(-line,0.)),vec3(1.),max(line,0.));
 outColor=vec4(rgb*a,a);
}`;
const screenVS=`#version 300 es
out vec2 st;
void main(){
 vec2 p=vec2(gl_VertexID==1?2.:0.,gl_VertexID==2?2.:0.);
 st=p;
 gl_Position=vec4(p*2.-1.,0.,1.);
}`;
const screenFS=`#version 300 es
precision highp float;
uniform sampler2D first;
uniform sampler2D last;
uniform float phase;
uniform vec2 pan;
uniform vec2 bounds;
in vec2 st;
out vec4 outputColor;
float vicinity(sampler2D tex,vec2 p){
 vec2 a=2.0/vec2(textureSize(tex,0)),b=vec2(a.x,0.),c=vec2(0.,a.y);
 return .25*(texture(tex,p+b).a+texture(tex,p-b).a+
              texture(tex,p+c).a+texture(tex,p-c).a);
}
float inShot(vec2 q){
 vec2 edge=min(q,bounds-q);
 return smoothstep(-1.,5.,min(edge.x,edge.y));
}
void main(){
 vec4 a=texture(first,st),b=texture(last,st);
 if(a.a+b.a<=.001){outputColor=vec4(0.);return;}
 float t=phase;
 vec2 xy=vec2(st.x,1.-st.y)*bounds;
 // A cropped-out sample carries no evidence for the background.
 float useA=inShot(xy-t*pan),useB=inShot(xy+(1.-t)*pan);
 float conf=smoothstep(.025,.22,t)*smoothstep(.025,.22,1.-t);
 t=mix(t,clamp(t+(1.-useA)*(1.-t)-(1.-useB)*t,0.,1.),conf);
 float w=smoothstep(.06,.94,t);
 float coverage=mix(a.a,b.a,w);
 if(abs(a.a-b.a)>.01){
   // Interpolate the aligned silhouette level sets. Move the boundary
   // through the narrow band, rather than cross-fading two visible outlines.
   float delta=abs(a.a-b.a);
   float hi=vicinity(first,st),hj=vicinity(last,st);
   float distance=mix(a.a-.5+(hi-.5)*1.85,b.a-.5+(hj-.5)*1.85,t);
   float edge=smoothstep(-.54,.54,distance);
   float strength=smoothstep(.06,.98,delta)*smoothstep(.0,.22,t)*smoothstep(.0,.22,1.-t);
   coverage=mix(coverage,edge,strength);
 }
 vec3 ca=a.rgb/max(.001,a.a),cb=b.rgb/max(.001,b.a);
 float conflict=smoothstep(.035,.20,length(ca-cb));
 // At occlusions, select one set of ink lines. Only reconcile colours
 // that agree after transport, keeping high contrast details intact.
 float use=mix(w,smoothstep(.463,.537,t),conflict);
 if(conflict>.8&&abs(t-.5)<.04)use=t<.5?0.:1.;
 if(a.a<.005)use=1.;else if(b.a<.005)use=0.;
 else use=use*b.a/max(.0001,mix(a.a,b.a,use));
 // Foreground on an exposed crop margin belongs to the still-visible
 // surface. A transparent strip here is a missing sample, never a contour.
 vec2 lostA=xy-phase*pan,lostB=xy+(1.-phase)*pan;
 float marginA=min(min(lostA.x,bounds.x-lostA.x),min(lostA.y,bounds.y-lostA.y));
 float marginB=min(min(lostB.x,bounds.x-lostB.x),min(lostB.y,bounds.y-lostB.y));
 if(abs(a.a-b.a)>.015){
   float margin=clamp(9.+length(pan)*.20,10.,32.);
   float revealed=1.-smoothstep(1.,margin,a.a<b.a?marginA:marginB);
   float avoid=1.-smoothstep(1.,margin,a.a<b.a?marginB:marginA);
   float confA=clamp(revealed-.38*avoid,0.,1.)*smoothstep(.0,.085,phase)*smoothstep(.0,.085,1.-phase);
   if((a.a<b.a?marginA:marginB)<6.&&length(pan)>8.)confA=1.;
   coverage=mix(coverage,max(a.a,b.a),confA);
   use=mix(use,a.a<b.a?1.:0.,confA);
 }
 outputColor=vec4(mix(ca,cb,use)*coverage,coverage);
}`;
function gpu(node,asset){
 const gl=node.getContext('webgl2',{antialias:false,premultipliedAlpha:true,alpha:true,preserveDrawingBuffer:true,powerPreference:'low-power'});
 if(!gl)return null;
 const {w,h,nx,ny,geo}=asset;
 function link(vs,fs){const program=gl.createProgram();
 for(const [type,src] of [[gl.VERTEX_SHADER,vs],[gl.FRAGMENT_SHADER,fs]]){
   const shader=gl.createShader(type);
   gl.shaderSource(shader,src);gl.compileShader(shader);
   if(!gl.getShaderParameter(shader,gl.COMPILE_STATUS))throw Error(gl.getShaderInfoLog(shader));
   gl.attachShader(program,shader);gl.deleteShader(shader);
 }
 gl.linkProgram(program);
 if(!gl.getProgramParameter(program,gl.LINK_STATUS))throw Error(gl.getProgramInfoLog(program));
 return program;}
 const program=link(vs,fs);gl.useProgram(program);
 const uniform=name=>gl.getUniformLocation(program,name);
 const angle=uniform('view'),offset=uniform('offset'),mode=uniform('mode');
 const translation=uniform('translation');
 gl.uniform2f(uniform('bounds'),w,h);
 const count=nx*ny;
 const bank=[0,1].map(()=>{
 const array=gl.createVertexArray();gl.bindVertexArray(array);
 const vao=gl.createBuffer(),idx=gl.createBuffer();
 gl.bindBuffer(gl.ARRAY_BUFFER,vao);gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,idx);
 gl.enableVertexAttribArray(0);gl.vertexAttribPointer(0,2,gl.UNSIGNED_SHORT,false,8,0);
 gl.enableVertexAttribArray(1);gl.vertexAttribPointer(1,3,gl.UNSIGNED_BYTE,true,8,4);
 const textures=['ink','flow','relief'].map((name,i)=>{
   gl.uniform1i(uniform(name),i);
   const tex=gl.createTexture();gl.activeTexture(gl.TEXTURE0+i);gl.bindTexture(gl.TEXTURE_2D,tex);
   for(const wrap of [gl.TEXTURE_WRAP_T,gl.TEXTURE_WRAP_S])gl.texParameteri(gl.TEXTURE_2D,wrap,gl.CLAMP_TO_EDGE);
   gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR);
   gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR);return tex;
 });

 const image=gl.createTexture();
 gl.activeTexture(gl.TEXTURE3);gl.bindTexture(gl.TEXTURE_2D,image);
 gl.texStorage2D(gl.TEXTURE_2D,1,gl.RGBA8,node.width,node.height);
 for(const wrap of [gl.TEXTURE_WRAP_T,gl.TEXTURE_WRAP_S])gl.texParameteri(gl.TEXTURE_2D,wrap,gl.CLAMP_TO_EDGE);
 gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR);
 gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR);
 const fb=gl.createFramebuffer();gl.bindFramebuffer(gl.FRAMEBUFFER,fb);
 gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT0,gl.TEXTURE_2D,image,0);
 if(gl.checkFramebufferStatus(gl.FRAMEBUFFER)!==gl.FRAMEBUFFER_COMPLETE)throw Error('No frame target');
 return {image,fb,textures,vao,idx,array,id:-1};
 });
 const mask=document.createElement('canvas');
 mask.width=node.width;mask.height=node.height;
 const c=mask.getContext('2d');
 c.setTransform(mask.width/(8*w),0,0,mask.height/(8*h),0,0);
 gl.pixelStorei(gl.UNPACK_ALIGNMENT,1);
 const movement=new Uint8Array(4*count);

 function upload(id,frame){

   const {vertices,indices,paths}=frame;
   gl.bufferData(gl.ARRAY_BUFFER,vertices,gl.STREAM_DRAW);
   gl.bufferData(gl.ELEMENT_ARRAY_BUFFER,indices,gl.STREAM_DRAW);
   const start=id*5*count;
   for(let i=0,j=0;i<count;i++){
     movement[j++]=geo[start+count+i];movement[j++]=geo[start+2*count+i];
     movement[j++]=geo[start+3*count+i];movement[j++]=geo[start+4*count+i];
   }
   gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL,false);
   gl.activeTexture(gl.TEXTURE2);
   gl.texImage2D(gl.TEXTURE_2D,0,gl.R8,nx,ny,0,gl.RED,gl.UNSIGNED_BYTE,geo.subarray(start,start+count));
   gl.activeTexture(gl.TEXTURE1);
   gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,nx,ny,0,gl.RGBA,gl.UNSIGNED_BYTE,movement);
   c.globalCompositeOperation='source-over';c.clearRect(0,0,w*8,h*8);
   c.fillStyle='#808080';c.fill(paths[0],'evenodd');
   c.globalCompositeOperation='source-atop';
   c.fillStyle='#000';c.fill(paths[1],'evenodd');
   c.fillStyle='#fff';c.fill(paths[2],'evenodd');
   gl.activeTexture(gl.TEXTURE0);
   gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL,true);
   gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,mask);
 }
 gl.clearColor(0,0,0,0);
 const blank=gl.createVertexArray();
 const combine=link(screenVS,screenFS);
 gl.useProgram(combine);
 const lookup=s=>gl.getUniformLocation(combine,s);
 const phase=lookup('phase'),pan=lookup('pan');
 gl.uniform1i(lookup('first'),3);gl.uniform1i(lookup('last'),4);
 gl.uniform2f(lookup('bounds'),w,h);
 function project(id,frame,t,yaw,pitch,debug){
   const slot=bank[id%2];
   gl.bindVertexArray(slot.array);
   gl.bindBuffer(gl.ARRAY_BUFFER,slot.vao);
   gl.bindFramebuffer(gl.FRAMEBUFFER,slot.fb);
   for(let j=0;j<3;j++){
     gl.activeTexture(gl.TEXTURE0+j);gl.bindTexture(gl.TEXTURE_2D,slot.textures[j]);
   }
   if(slot.id!==id){upload(id,frame);slot.id=id}
   gl.clear(gl.COLOR_BUFFER_BIT);
   gl.uniform2f(angle,yaw,pitch);gl.uniform1i(mode,debug===2?2:debug?1:0);
   gl.uniform1f(offset,t);
   const u=id*4+(t>=0?0:2);gl.uniform2f(translation,asset.drift[u],asset.drift[u+1]);
   gl.drawElements(gl.TRIANGLES,frame.indices.length,gl.UNSIGNED_INT,0);
   return slot.image;
 }
 return {draw(i,a,j,b,t,yaw,pitch,debug){
   if(gl.isContextLost())throw Error('Context lost');
   gl.useProgram(program);gl.viewport(0,0,node.width,node.height);
   // Sample both surfaces on the same display clock. No old colour is kept.
   gl.activeTexture(gl.TEXTURE3);gl.bindTexture(gl.TEXTURE_2D,null);
   gl.activeTexture(gl.TEXTURE4);gl.bindTexture(gl.TEXTURE_2D,null);
   const first=project(i,a,t,yaw,pitch,debug);
   const last=t>0&&i!==j?project(j,b,t-1,yaw,pitch,debug):first;
   gl.bindFramebuffer(gl.FRAMEBUFFER,null);gl.bindVertexArray(blank);
   gl.useProgram(combine);gl.uniform1f(phase,t);
   gl.uniform2f(pan,asset.drift[i*4],asset.drift[i*4+1]);
   gl.activeTexture(gl.TEXTURE3);gl.bindTexture(gl.TEXTURE_2D,first);
   gl.activeTexture(gl.TEXTURE4);gl.bindTexture(gl.TEXTURE_2D,last);
   gl.drawArrays(gl.TRIANGLES,0,3);
 },dispose(){
   for(const {textures,vao,idx,fb,image,array} of bank){
     textures.forEach(tex=>gl.deleteTexture(tex));
     gl.deleteBuffer(vao);gl.deleteBuffer(idx);gl.deleteTexture(image);
     gl.deleteFramebuffer(fb);gl.deleteVertexArray(array);
   }
   gl.deleteVertexArray(blank);gl.deleteProgram(combine);
   gl.deleteProgram(program);mask.width=mask.height=1;
 }};
}
// Software path keeps the same curves and gradient fills without GL.
function software(node,asset){
 const w=node.width,h=node.height,c=node.getContext('2d');
 const image=c.createImageData(w,h),rgba=image.data;
 const ratio=w/asset.w*.5;
 let prev=-1;
 function draw(id,{vertices:v,coords:p,indices:k,paths},t,yaw,pitch,debug){
   if(prev===id*2+(debug===2))return;
   prev=id*2+(debug===2);
   rgba.fill(0);
   if(debug!==2){
    for(let i=0;i<k.length;i+=3){
     const a=k[i]*4,b=k[i+1]*4,d=k[i+2]*4;
     const x0=(p[a]+.5)*ratio-.5,y0=(p[a+1]+.5)*ratio-.5;
     const x1=(p[b]+.5)*ratio-.5,y1=(p[b+1]+.5)*ratio-.5;
     const x2=(p[d]+.5)*ratio-.5,y2=(p[d+1]+.5)*ratio-.5;
     const l=Math.ceil(Math.min(x0,x1,x2)),r=Math.max(x0,x1,x2);
     const top=Math.ceil(Math.min(y0,y1,y2)),end=Math.max(y0,y1,y2);
     if(l>r||top>end)continue;
     const det=(x1-x0)*(y2-y0)-(y1-y0)*(x2-x0);
     const A=2*a+4,B=2*b+4,D=2*d+4;
     for(let y=top;y<=end;y++)for(let x=l;x<=r;x++){
       const u=((x-x0)*(y2-y0)-(y-y0)*(x2-x0))/det;
       const z=((x1-x0)*(y-y0)-(y1-y0)*(x-x0))/det;
       if(u<-.00001||z<-.00001||u+z>1.00001)continue;
       const j=(y*w+x)*4;
       for(let ch=0;ch<3;ch++)rgba[j+ch]=(1-u-z)*v[A+ch]+u*v[B+ch]+z*v[D+ch];
       rgba[j+3]=255;
     }
    }
    c.putImageData(image,0,0);
   }else{
    c.globalCompositeOperation='source-over';c.fillStyle='#b5c1f7';c.fillRect(0,0,w,h);
   }
   c.save();c.scale(ratio*.25,ratio*.25);
   c.globalCompositeOperation='destination-in';c.fillStyle='white';c.fill(paths[0],'evenodd');
   c.globalCompositeOperation='source-atop';
   c.fillStyle=debug===2?'#1e1945':'rgba(0,0,0,.177)';c.fill(paths[1],'evenodd');
   c.fillStyle=debug===2?'white':'rgba(255,255,255,.20)';c.fill(paths[2],'evenodd');
   c.restore();
 }
 return {draw,dispose(){}};
}
async function actor(asset,{scale=1.5,noGL=false}={}){
 const {w,h,frames,duration}=asset;
 scale=clamp(Math.round(scale*12)/12,.5,3);
 const node=document.createElement('canvas');
 node.width=w*scale;node.height=h*scale;node.setAttribute('aria-hidden','true');
 const accel=!noGL&&gpu(node,asset),pipeline=accel||software(node,asset);
 const cache=new Map();let closed=false,revision=0;
 function request(i){
   if(!cache.has(i)){
     const item={};
     item.ready=decode(frames[i].data).then(f=>item.frame=f).catch(()=>null);
     cache.set(i,item);
   }
   return cache.get(i);
 }
 function dispose(){
   if(closed)return;
   closed=true;pipeline.dispose();cache.clear();node.width=node.height=1;
 }
 async function draw(time,yaw=0,pitch=0,debug=false){
   if(closed)return;
   const call=++revision;
   let i=0;
   while(i+1<frames.length&&frames[i+1].t<=time)i++;
   const j=Math.min(i+1,frames.length-1);
   const t=i===j?0:clamp((time-frames[i].t)/(frames[j].t-frames[i].t),0,1);
   const cur=request(i),next=request(j);
   for(let k=j+1;k<=Math.min(j+2,frames.length-1);k++)request(k);
   for(const k of cache.keys())if(k<i-1||k>j+2)cache.delete(k);
   const a=cur.frame||await cur.ready,b=next.frame||await next.ready;
   if(call!==revision||closed)return;
   if(!a||!b)throw Error('Missing vector pose');
   if(accel)pipeline.draw(i,a,j,b,t,clamp(yaw,-.27,.27),clamp(pitch,-.18,.18),debug);
   else pipeline.draw(t<=.5?i:j,t<=.5?a:b,0,0,0,debug);
 }
 try{await draw(0)}catch(e){dispose();throw e}
 return {node,draw,dispose,duration,depth:!!accel,vector:true};
}
window.QQRelief={unpack,actor};
})();
