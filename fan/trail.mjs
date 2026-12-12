import * as T from 'three';
// Curved silk filaments and peach petals carried by the sweep.
export function trail(scene){
  const arc=new T.Mesh(new T.PlaneGeometry(1,1),new T.ShaderMaterial({
    transparent:true,depthWrite:false,uniforms:{t:{value:0},aspect:{value:1}},
    vertexShader:`varying vec2 st;
      void main(){st=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
    fragmentShader:`varying vec2 st;uniform float t,aspect;
      float stripe(float x,float c,float w){
        float d=abs(x-c);
        return 1.-smoothstep(w*.55,w+fwidth(d),d);
      }
      void main(){
        float s=smoothstep(0.,.46,t);
        vec2 p=st-vec2(.03,1.24);
        p.x*=aspect;
        float r=length(p)-mix(1.26*max(1.,aspect),.06,s);
        float halo=exp(-r*r*16.);
        float width=.014+.018*(1.-st.x);
        float line=stripe(r,.067,.00094)+stripe(r,-.062,.00063);
        float light=stripe(r,0.,width)+.53*stripe(r,.04,.005);
        float g=exp(-pow(abs(r-.074)*115.,1.2));
        float a=.17*halo+.26*light+.7*line+.31*g;
        vec3 col=mix(vec3(.68,.67,.99),vec3(1.,.87,.62),min(1.,line+g));
        gl_FragColor=vec4(col,a*smoothstep(0.,.09,t)*(1.-smoothstep(.28,.45,t)));
      }`
  }));
  arc.frustumCulled=false;
  scene.add(arc);
  const pos=[],idx=[],color=[];
  for(let i=0;i<=16;i++)for(let j=0;j<=12;j++){
    const u=i/16,v=(j-6)/6;
    const s=Math.sin(Math.PI*u)**.56;
    pos.push((u-.5)*2-.12*(1-Math.abs(v))*u**5,v*s*.56,.26*v*v*s+.16*Math.sin(u*5));
    color.push(1,.74+.24*u,.89+.1*u);
    const k=i*13+j;
    if(i&&j)idx.push(k-14,k-1,k,k-14,k,k-13);
  }
  const geometry=new T.BufferGeometry();
  geometry.setAttribute('position',new T.Float32BufferAttribute(pos,3));
  geometry.setAttribute('color',new T.Float32BufferAttribute(color,3));
  geometry.setIndex(idx);geometry.computeVertexNormals();
  const petals=new T.InstancedMesh(geometry,new T.MeshStandardMaterial({side:T.DoubleSide,
    vertexColors:true,transparent:true,roughness:.76,metalness:.015,depthWrite:false}),16);
  petals.frustumCulled=false;
  scene.add(petals);
  const one=new T.Object3D();
  return (w,h,p)=>{
    arc.visible=p>0&&p<.46;
    petals.visible=p>0&&p<1;
    if(!petals.visible)return;
    const d=Math.hypot(w,h);
    arc.position.set(w*.5,h*.5,-d*.35);
    arc.scale.set(w,h,1);
    arc.material.uniforms.t.value=p;
    arc.material.uniforms.aspect.value=w/h;
    petals.material.opacity=.82*T.MathUtils.smoothstep(p,.01,.22)*(1-T.MathUtils.smoothstep(p,.81,.998));
    for(let i=0;i<petals.count;i++){
      const t=p*1.3+.61*(i%3);
      const a=13.76*i;
      one.position.set(w*(1.09+.54*Math.sin(a)-p*.95+.08*Math.sin(a+t*4)),
        h*(1.03+.56*Math.cos(i*8.8)-p+.1*Math.sin(a+t*6)),(i%3===0?.34:-.3)*d);
      one.scale.setScalar(d*(.002+.003*(i%4)));
      one.rotation.set(t*5+a,Math.sin(a+4*t),t*3+a);
      one.updateMatrix();petals.setMatrixAt(i,one.matrix);
    }
    petals.instanceMatrix.needsUpdate=true;
  };
}
