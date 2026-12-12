import {trail} from './trail.mjs';
import * as T from 'three';
import {createFan} from './fan.mjs';
const lerp=T.MathUtils.lerp;
function blend(t,a,b){return T.MathUtils.smoothstep(t,a,b)}
function make(canvas,image){
  const renderer=new T.WebGLRenderer({canvas,alpha:true,antialias:true,preserveDrawingBuffer:true,powerPreference:'low-power'});
  const tex=new T.Texture(image);
  tex.colorSpace=T.SRGBColorSpace;tex.needsUpdate=true;
  tex.anisotropy=Math.min(4,renderer.capabilities.getMaxAnisotropy());
  const scene=new T.Scene(),cam=new T.OrthographicCamera(0,1,1,0,.01,10);
  const study=document.createElement("canvas");study.width=image.naturalWidth;study.height=image.naturalHeight;
  const ctx=study.getContext("2d");ctx.drawImage(image,0,0);
  const fan=createFan(tex,ctx.getImageData(0,0,study.width,study.height)), model=fan.root;
  study.width=1;study.height=1;
  const key=new T.DirectionalLight(0xfff8f3,2.05);
  key.position.set(-4,1.5,4);
  const edge=new T.DirectionalLight(0xf1ecff,1.65);edge.position.set(3,3,-3);
  scene.add(model,new T.HemisphereLight(0xfffaff,0xe4e4ff,1.92),key,edge);
  const decorate=trail(scene);
  let d,w,h;
  function resize(width,height){
    if(w===width&&h===height)return;
    w=width;h=height;d=Math.hypot(w,h);
    const scale=Math.min(window.devicePixelRatio||1,1.6,Math.sqrt(4200000/(w*h)));
    renderer.setSize(Math.round(w*scale),Math.round(h*scale),false);
    cam.right=w;cam.top=h;cam.position.z=d*4;cam.far=d*7;
    cam.updateProjectionMatrix();
  }
  function render(){
    if(renderer.getContext().isContextLost())throw Error('WebGL unavailable');
    renderer.render(scene,cam);
  }
  // At the cut the furthest corner is inside the bound edge, the full
  // inner ring is below the viewport and both guards clear the side edges.
  function draw(width,height,p){
    resize(width,height);
    const enter=blend(p,.015,.245),zoom=blend(p,.18,.499),exit=blend(p,.509,.967);
    const r=Math.min(w*.58,h*.69),full=1.04*Math.hypot(.62*w,h+.64*d);
    const x=lerp(w+r*.75,w*.68,enter);
    const centerX=lerp(x,.62*w,zoom);
    model.scale.setScalar(lerp(r,full,zoom));
    model.position.set(centerX,lerp(h*(1.13-.85*enter),-.64*d,zoom),0);
    model.rotation.set(-.23*(1-zoom),.21*(1-zoom),
      lerp(-1.65,-.38,enter)+.35*zoom,'ZXY');
    fan.setOpen(.12+.88*blend(p,.022,.32)-.915*exit,
                -model.rotation.z+.18*Math.sin(11*p));
    key.position.set(-4+1.6*Math.sin(9*p),1.5,4);
    // A subpixel MSAA gap between two independently pivoted crease edges must
    // never expose the palette behind the cut. Use an opaque silk lining there.
    renderer.setClearColor(0x484689,blend(p,.472,.495)*(1-blend(p,.505,.535)));
    decorate(w,h,p);
    render();
  }
  function studio(width,height,open,yaw=0,pitch=0,sway=0,zoom=1,dx=0,dy=0){
    resize(width,height);
    renderer.setClearColor(0x000000,0);
    decorate(w,h,0);key.position.set(-4,1.5,4);
    model.position.set(w*.5+dx,h*.5+dy-h*.279*zoom,0);
    model.scale.setScalar(Math.min(w*.52,h*.75)*zoom);
    model.rotation.set(pitch,yaw,0,'YXZ');
    fan.setOpen(open,sway);
    render();
  }
  return {draw,studio,canvas,park:()=>resize(1,1)};
}
window.QQFan={make};
