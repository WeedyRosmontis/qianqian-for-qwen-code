import {etch,boss,threads,loom} from './detail.mjs';
import * as T from 'three';
const {sin,cos,PI,tan,acos}=Math;
const N=18, spread=PI/3, pleat=spread/N*1.128;
export function createFan(texture=null,pixels=null){
  const relief=loom(pixels);
  const root=new T.Group(); root.name='Moonflower';
  const joints=[],ribs=[],folds=[];
  function pivot(parent,name){
    const g=new T.Group(); g.name=name; parent.add(g); joints.push(g); return g;
  }
  const surface=(name,color,metalness,roughness,opts={})=>new T.MeshStandardMaterial({
    name,color,metalness,roughness,...opts
  });
  const metal=surface('Champagne_lacquer',0xffffff,.32,.33,{vertexColors:true,side:T.DoubleSide});
  const gilt=surface('Gold_inlay',0xffdc92,.3,.29);
  const shadow=surface('Antique_bronze',0x9d6535,.36,.35);
  const cord=surface('Silk_cord',0x433990,.04,.65);
  const glass=surface('Lapis',0x384498,.19,.24);
  const silk=surface('Brocade',0xffffff,.015,.84,{map:texture,side:T.DoubleSide,vertexColors:true});
  const ivory=surface('Pearl',0xfff0d3,.13,.3);
  const hem=surface('Woven_edge',0xffdb93,.20,.41,{side:T.DoubleSide});
  function mesh(parent,g,m,name,x=0,y=0,z=0) {
    const o=new T.Mesh(g,m); o.name=name; parent.add(o); o.position.set(x,y,z); return o;
  }
  function geometry(p,c,idx,uv){
    const g=new T.BufferGeometry();
    const attr=(name,data,n=3)=>g.setAttribute(name,new T.Float32BufferAttribute(data,n));
    attr('position',p); if(c)attr('color',c); if(uv)attr('uv',uv,2);
    g.setIndex(idx);g.computeVertexNormals();return g;
  }
  const ball=new T.SphereGeometry(1,32,20);
  function gem(parent,m,x,y,z,a,b=a,d=a){
    const o=mesh(parent,ball,m,m.name,x,y,z);o.scale.set(a,b,d);return o;
  }
  function ring(parent,m,y,z,r,w){
    return mesh(parent,new T.TorusGeometry(r,w,10,48),m,'Ring',0,y,z);
  }
  // Loft the convex bevels, rolled gold edge and dark return as a closed profile.
  function stave(outer,stack){
    const path=outer?[
      [-.043,.005],[-.038,.014],[-.027,.019],[0,.018],[.07,.013],
      [.31,.014],[.337,.016],[.34,.019],[.35,.019],[.353,.016],
      [.961,.033],[.982,.034],[.991,.033],[.997,.028]
    ]:[[-.026,.004],[-.023,.009],[0,.012],[.055,.007],[.114,.0064],[.315,.0105],[.343,.011],[.349,.009]];
    const outline=[[-1,-.45,0x804527],[-1,.38,0x9b6638],[-.91,.8,0xffce81],[-.78,.91,0xffefbe],
      [-.7,.92,0x9b6039],[-.61,.97,0xdd9e5e],[-.32,1,0xffda91],[.28,1,0xffffd4],
      [.68,.96,0xe8b771],[.80,.91,0xab6630],[.91,.8,0xffdb8b],[1,.35,0x9d5c30],
      [1,-.5,0x814225],[.85,-1,0xd68b46],[0,-1,0xffdf97],[-.85,-1,0xde9e56]];
    const p=[],c=[],idx=[],n=outline.length;
    const stations=[];
    for(let j=1;j<path.length;j++){
      const [a,b]=path[j-1],[y,w]=path[j];
      const count=Math.ceil((y-a)/(outer?.014:.009));
      for(let k=0;k<count;k++){
        const t=k/count;
        stations.push([a+(y-a)*t,b+(w-b)*t+Math.sin(t*PI)*.00018]);
      }
    }
    stations.push(path.at(-1));
    stations.forEach(([y,w],k)=>{
      const z=stack*Math.min(1,Math.max(0,1-y/.345))-(outer?0:.0035);
      const h=outer?.006:.00148;
      outline.forEach(([x,d,tint],l)=>{
        p.push(x*w,y,z+h*d);
        const tint3=new T.Color(tint);
        const f=(k===0||k===stations.length-1||outer&&y===.34)?.55:1;
        c.push(...tint3.multiplyScalar(f).toArray());
        const a=k*n+l,b=k*n+(l+1)%n;
        if(k)idx.push(a-n,b-n,a,b-n,b,a);
      });
    });
    const last=p.length/3-n;
    for(let j=1;j<n-1;j++)idx.push(0,j+1,j,last,last+j,last+j+1);
    return geometry(p,c,idx);
  }
  // A continuous print is divided at the actual crease lines. Each piece is
  // rigid and pivots around the inner edge of its stick. No UV stretching.
  function half(i,s,trim){
    const p=[],c=[],idx=[],uv=[];
    const range=(a,b,n)=>Array.from({length:n+1},(_,j)=>a+(b-a)*j/n);
    const sections=trim?[range(.34,.3424,5),range(.97,.9715,3),range(.987,.995,9)]:[range(.34,.994,90)];
    const steps=range(0,1,30);
    
    const n=steps.length;
    for(const rings of sections){
      rings.forEach((r,k)=>{
        steps.forEach((u,l)=>{
          const a=u*pleat;
          const radius=r*(1+.007*u*u);
          const x=s*radius*sin(a);
          const U=(i+s*u/2)/N,V=(r-.34)/.654;
          const bow=sin(PI*u);
          const height=trim?.00042+.00068*sin(PI*k/(rings.length-1))**2:
            (.00048*relief(U,V)+.000045*sin(PI*4*u+8*V))*bow;
          p.push(x,radius*cos(a),height);
          const value=.99-.24*Math.exp(-u*14)+.245*Math.exp((u-1)*13)-.045*sin(u*PI);
          c.push(value,value,value);
          uv.push(U,V);
          const b=p.length/3-1;
          if(k&&l) {
            if(s>0)idx.push(b-n-1,b-n,b-1,b-1,b-n,b);
            else idx.push(b-1,b-n,b-n-1,b,b-n,b-1);
          }
        });
      });
    }
    return geometry(p,trim?null:c,idx,trim?null:uv);
  }
  const borders=[half(0,-1,true),half(0,1,true)];
  const diamond=new T.OctahedronGeometry(1);
  for(let i=0;i<=N;i++){
    const stick=pivot(root,'Rib_'+i);ribs.push(stick);
    const outer=i===0||i===N;
    mesh(stick,stave(outer,(i-N/2)*.00365),metal,outer?'Guard':'Stick');
    if(outer){
      // Engraved leaves and a lozenge in the outer guards.
      for(let j=0;j<4;j++){
        gem(stick,shadow,j%2?.007:-.007,.828+.031*j,.006,.003,.021,.00065).rotation.z=j%2?-.42:.42;
      }
      etch(stick,shadow,i===0?-1:1);
      const o=mesh(stick,diamond,glass,'Inlay',0,.960,.006);o.scale.set(.01,.021,.0026);
      gem(stick,ivory,0,.916,.006,.0035);
    }
    for(const s of [-1,1]){
      if(i+s<0||i+s>N)continue;
      const hinge=pivot(stick,'Pleat_'+i+(s>0?'_R':'_L'));
      folds.push({hinge,s});
      mesh(hinge,half(i,s,false),silk,'Silk');
      mesh(hinge,borders[+(s>0)],hem,'Selvedge');
    }
  }
  boss(root,gilt,glass);
  const axle=mesh(root,new T.CylinderGeometry(.014,.014,.088,40),shadow,'Axle');
  axle.rotation.x=PI/2;
  for(const side of [-1,1]){
    gem(root,shadow,0,0,.041*side,.036,.036,.006);
    ring(root,gilt,0,.046*side,.031,.0036);
    gem(root,gilt,0,0,.048*side,.024,.024,.012);
    ring(root,shadow,0,.056*side,.014,.002);
    gem(root,ivory,0,0,.057*side,.012,.012,.007);
  }
  // Independently suspended drop; flexible silk threads share a single mesh.
  const drop=pivot(root,'Pendant');drop.position.set(0,-.032,-.01);
  ring(drop,gilt,-.015,0,.014,.0038);
  gem(drop,cord,0,-.052,0,.0025,.031,.0025);
  gem(drop,gilt,0,-.073,0,.007);
  const jewel=mesh(drop,new T.OctahedronGeometry(1,1),glass,'Faceted_drop',0,-.092,0);
  jewel.scale.set(.013,.023,.013);
  gem(drop,gilt,0,-.115,0,.009,.006,.009);
  gem(drop,cord,0,-.131,0,.015,.016,.015);
  threads(drop,gilt,surface('Fringe',0xffffff,.08,.53,{vertexColors:true,side:T.DoubleSide}));
  function setOpen(value,sway=0){
    // The left guard stays in the palm. The other guard leads the close.
    // The two sides of a crease use the same local angle to stay joined.
    const amount=T.MathUtils.clamp(value,.085,1);
    const lag=.67*Math.min(amount-.085,1-amount);
    let angle=spread;
    ribs[0].rotation.z=angle;
    for(let i=0;i<N;i++){
      const half=spread/N*(amount+lag*(1-2*i/(N-1)));
      const bend=acos(tan(half)/tan(pleat));
      folds[2*i].hinge.rotation.y=-bend;
      folds[2*i+1].hinge.rotation.y=bend;
      angle-=2*half;
      ribs[i+1].rotation.z=angle;
    }
    drop.rotation.z=sway;
  }
  setOpen(1);
  return {root,joints,setOpen};
}
