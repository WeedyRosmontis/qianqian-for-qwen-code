// Fine ornaments. Merge static parts per joint so the hinges stay independent.
import * as T from 'three';
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js';
export function groupMesh(parent,name,geos,mat) {
  const g=mergeGeometries(geos);
  for(const part of geos)part.dispose();
  const o=new T.Mesh(g,mat);o.name=name;parent.add(o);
  return o;
}
const tau=Math.PI*2;
function wire(points,width,n=24,s=8){
  const c=new T.CatmullRomCurve3(points.map(v=>new T.Vector3(...v)));
  return new T.TubeGeometry(c,n,width,s,false);
}
export function etch(guard,mat,side){
  const parts=[];
  for (let i=0;i<2;i++){
    const s=(i===1?1:-1);
    parts.push(wire([[s*.009,.359,.0054],[s*.015,.616,.0055],[s*.022,.895,.0056],[s*.024,.98,.0055]],.00083,56));
  }
  const pts=[];
  for(let k=0;k<=48;k++){
    const t=k/48;
    pts.push([side*.009*Math.sin(t*tau*1.4),.394+.39*t,.0063]);
  }
  parts.push(wire(pts,.00065,90));
  for(let k=1;k<=9;k++){
    const p=pts[5*k-2],s=(k%2?1:-1)*side;
    const span=.008+k*.00038;
    const [x,y,z]=p;
    parts.push(wire([p,[x+span*.69*s,y+.009,z],[x+span*s,y+.022,z],
      [x+span*.30*s,y+.013,z],p],.00076,28));
  }
  for(const s of [-1,1])parts.push(wire([[0,.932,.006],[s*.014,.96,.006],[0,.988,.006]],.0014));
  groupMesh(guard,'Engraved_vine',parts,mat);
}
export function boss(root,metal,blue){
  const a=[],b=[];
  for(const s of [-1,1]){
    for(let i=0;i<24;i++){
      const angle=tau*i/24;
      a.push(new T.SphereGeometry(.0015,10,8).scale(.95,1.73,1).translate(0,.0267,s*.047).rotateZ(angle));
      if(i%3===0){
        b.push(new T.SphereGeometry(1,18,12).scale(.00245,.0039,.00155).translate(0,.0188,s*.0551).rotateZ(angle));
      }
    }
    for(const off of [0,Math.PI]){
      const pts=[];
      for(let i=0;i<=256;i++){
        const t=i/256*tau,r=.032+.00165*Math.cos(t*22+off);
        pts.push([r*Math.cos(t),r*Math.sin(t),s*(.049+.00086*Math.sin(t*22+off))]);
      }
      a.push(wire(pts,.00074,360,8));
    }
  }
  groupMesh(root,'Twisted_bezel',a,metal);
  groupMesh(root,'Enamel_petals',b,blue);
}
export function threads(drop,gold,silk){
  const wrap=[];
  for(let i=0;i<3;i++){
    const points=[];
    for(let j=0;j<=100;j++){
      const a=tau*(3*j/100+i/3);
      points.push([.0023*Math.cos(a),-.028-.045*j/100,.0023*Math.sin(a)]);
    }
    wrap.push(wire(points,.00135,72,8));
  }
  for(let i=-2;i<=2;i++){
    wrap.push(new T.TorusGeometry(.013,.00085,10,56).rotateX(Math.PI/2).translate(0,-.139+.00165*i,0));
  }
  groupMesh(drop,'Winding',wrap,gold);
  const filaments=[];
  for(let j=0;j<112;j++){
    const a=2.4*j,base=Math.sqrt((j+1)/112),points=[];
    for(let k=0;k<=14;k++){
      const t=k/14,q=a+.30*t;
      const r=base*(.010+.010*t+.002*Math.sin(3*a+t))+.001*Math.sin(4*t+a);
      points.push([r*Math.cos(q)+.007*t*t,-.14-t*(.110+.0039*Math.sin(j*13)+.003*Math.sin(3*a)),r*Math.sin(q)]);
    }
    const g=wire(points,.00119,24,7);
    const cols=[];
    const color=new T.Color([0x535194,0x8181cb,0x6d68c1,0x45408a,0x9a90d9][j%5]);
    for(let i=0;i<g.attributes.position.count;i++)cols.push(...color.toArray());
    g.setAttribute('color',new T.Float32BufferAttribute(cols,3));
    filaments.push(g);
  }
  groupMesh(drop,'Silk_threads',filaments,silk);
}
// Distinguish the pale flowers from the blue wash, lifting the woven motif
// above the fabric. The first and last sample of each pleat stay pinned.
export function loom(pixels){
  if(!pixels)return ()=>0;
  const {data,width,height}=pixels;
  return (u,v)=>{
    const x=Math.round((width-1)*u),y=Math.round((height-1)*(1-v));
    const i=4*(x+width*y);
    const red=data[i]/255,blue=data[i+2]/255;
    return T.MathUtils.smoothstep(v,.15,.5)*T.MathUtils.smoothstep(red,.54,.95)*Math.min(1,1.35+red-blue);
  };
}
