// Light and material effects: planar floor reflection, soft lamp shadows, subsurface scattering,
// worn-surface roughness, floating dust and petals, and a baked HDR night sky.
import * as THREE from 'three';
import {T,rng,clamp} from './util.js';
const NOISE='float fh(vec3 p){return fract(sin(dot(p,vec3(12.71,78.23,37.72)))*43758.5453);}float fn(vec3 p){vec3 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(mix(fh(i),fh(i+vec3(1,0,0)),f.x),mix(fh(i+vec3(0,1,0)),fh(i+vec3(1,1,0)),f.x),f.y),mix(mix(fh(i+vec3(0,0,1)),fh(i+vec3(1,0,1)),f.x),mix(fh(i+vec3(0,1,1)),fh(i+vec3(1,1,1)),f.x),f.y),f.z);}float fbm(vec3 p){return .5*fn(p)+.28*fn(p*2.1+3.1)+.15*fn(p*4.3+7.7)+.07*fn(p*8.9);}\n';
// street lamps slide past outside: which part of their light gets through a window to this point?
export const BEAM=`float slot(float z,float a,float b){return smoothstep(a-.03,a+.05,z)*(1.-smoothstep(b-.05,b+.03,z));}
float glassAt(vec3 h){float z=mod(-h.z-2.4,15.2);float w=slot(z,2.8,4.43)+slot(z,4.57,6.2)+slot(z,7.8,9.43)+slot(z,9.57,11.2)+slot(z,1.45,1.9)+slot(z,2.1,2.55)+slot(z,6.45,6.9)+slot(z,7.1,7.55)+slot(z,11.45,11.9)+slot(z,12.1,12.55);return w*smoothstep(.90,.99,h.y)*(1.-smoothstep(1.76,1.85,h.y));}
vec3 beamL(vec3 p,float s,float S){float z=p.z-mod(p.z+S+(s>0.?0.:14.),28.)+14.;return vec3(s*4.2,3.9,z);}
float beam1(vec3 p,float s,float S){vec3 L=beamL(p,s,S);float k=(s*1.34-p.x)/(L.x-p.x);if(k<0.)return 0.;vec3 h=mix(p,L,k);float dz=L.z-p.z;return glassAt(h)*exp(-dz*dz*.045);}
vec3 beams(vec3 p,float S){return vec3(1.,.86,.60)*beam1(p,1.,S)*1.1+vec3(.62,.88,1.)*beam1(p,-1.,S)*.9;}
`;
let uid=0;
// add to a material without losing what it already does
const extend=(m,f)=>{const old=m.onBeforeCompile,k='fx'+(uid++)+m.uuid+m.uuid+m.uuid+m.uuid+m.uuid+m.uuid+m.uuid+m.uuid+m.uuid+m.uuid+m.uuid;m.onBeforeCompile=(s,r)=>{old&&old.call(m,s,r);f(s)};m.customProgramCacheKey=()=>k;m.needsUpdate=true;return m};
const world=s=>{s.vertexShader='varying vec3 vFx;\n'+s.vertexShader.replace('#include <project_vertex>','#include <project_vertex>\n{vec4 fxw=vec4(transformed,1.);\n#ifdef USE_INSTANCING\nfxw=instanceMatrix*fxw;\n#endif\nvFx=(modelMatrix*fxw).xyz;}');s.fragmentShader='varying vec3 vFx;\n'+NOISE+s.fragmentShader};
// ---- roughness: smears, scuffs and brushed grain instead of one flat value
const RG={
  wall:'float rf=fbm(vFx*vec3(5.,3.,5.));roughnessFactor=clamp(.24+.42*rf+.12*fn(vFx*vec3(40.,9.,40.)),.08,1.);',
  seat:'float rf=fbm(vFx*vec3(7.,7.,9.));roughnessFactor=clamp(.16+.46*rf+.1*fn(vFx*70.),.08,1.);',
  dark:'float rf=fbm(vFx*8.);roughnessFactor=clamp(.3+.5*rf,.1,1.);',
  metal:'float rf=fbm(vFx*vec3(16.,5.,16.));float hand=smoothstep(.7,1.2,vFx.y)*(1.-smoothstep(1.5,1.8,vFx.y));roughnessFactor=clamp(.09+.2*rf+.2*hand*smoothstep(.4,.62,fn(vFx*vec3(30.,18.,30.))),.05,1.);',
  floor:'float lane=1.-smoothstep(.15,.62,abs(vFx.x));float rf=fbm(vFx*vec3(3.2,1.,2.1));float scuff=smoothstep(.56,.7,fn(vFx*vec3(30.,1.,4.)));roughnessFactor=clamp(.26+.16*rf+.04*scuff-.05*lane,.07,1.);'};
export function sweep(ms,U){for(const m of ms)extend(m,s=>{s.uniforms.uSw=U.uS;s.uniforms.uBeam=U.uBeam;s.fragmentShader='uniform float uSw,uBeam;\n'+BEAM+s.fragmentShader.replace('#include <opaque_fragment>',`if(uBeam>0.){vec3 wn=inverseTransformDirection(normal,viewMatrix);vec3 l1=normalize(beamL(vFx,1.,uSw)-vFx),l2=normalize(beamL(vFx,-1.,uSw)-vFx);
  outgoingLight+=uBeam*diffuseColor.rgb*(vec3(1.,.86,.60)*beam1(vFx,1.,uSw)*saturate(dot(wn,l1))*.62+vec3(.62,.88,1.)*beam1(vFx,-1.,uSw)*saturate(dot(wn,l2))*.5);}
#include <opaque_fragment>`)})}
export function roughen(I){for(const k in RG)extend(I[k],s=>{world(s);s.fragmentShader=s.fragmentShader.replace('#include <roughnessmap_fragment>','#include <roughnessmap_fragment>\n{'+RG[k]+'}')})}
// ---- subsurface scattering: light wraps round soft things and glows through thin ones
export function scatter(m,{wrap=.5,tint=[1,.35,.2],thru=1.4,glow=[1,.4,.25],mask='1.',pow=3}={}){const v=a=>`vec3(${a.map(x=>x.toFixed(3))})`;
  return extend(m,s=>{s.fragmentShader=s.fragmentShader.replace('#include <opaque_fragment>',`{vec3 sN=normalize(normal),sV=normalize(vViewPosition),sc=vec3(0.);
#if NUM_POINT_LIGHTS > 0
    for(int i=0;i<NUM_POINT_LIGHTS;i++){vec3 L=pointLights[i].position+vViewPosition;float d=length(L);L/=d;float at=getDistanceAttenuation(d,pointLights[i].distance,pointLights[i].decay),nl=dot(sN,L);
      float w=max(0.,(nl+${wrap.toFixed(2)})/${(1+wrap).toFixed(2)})-max(0.,nl);float t=pow(saturate(dot(sV,-normalize(L+sN*.35))),${pow.toFixed(1)});
      sc+=pointLights[i].color*at*(w*${v(tint)}+t*${thru.toFixed(2)}*${v(glow)});}
#endif
    outgoingLight+=sc*diffuseColor.rgb*.42*(${mask});}
    #include <opaque_fragment>`)})}
// ---- planar reflection: the train again, seen from under the floor
export class Mirror{
  constructor(R,I){this.R=R;this.cam=new THREE.PerspectiveCamera();this.u={tRef:{value:null},mRef:{value:new THREE.Matrix4()},kRef:{value:0}};this.I=I;const u=this.u;
    extend(I.floor,s=>{Object.assign(s.uniforms,u);s.fragmentShader='uniform sampler2D tRef;uniform mat4 mRef;uniform float kRef;\n'+s.fragmentShader.replace('#include <opaque_fragment>',`if(kRef>0.){vec4 q=mRef*vec4(vFx,1.);vec2 uv=q.xy/q.w;float dist=length(vViewPosition),nv=saturate(dot(normalize(vViewPosition),normal));
      vec2 w=(vec2(fn(vFx*vec3(24.,1.,24.)),fn(vFx*vec3(24.,1.,24.)+9.))-.5)*.0006*roughnessFactor;uv+=w;float lod=roughnessFactor*5.2;vec2 px=vec2(exp2(lod))/vec2(textureSize(tRef,0));
      vec3 r=(textureLod(tRef,uv,lod).rgb*2.+textureLod(tRef,uv+px*vec2(.6,.35),lod).rgb+textureLod(tRef,uv+px*vec2(-.6,.35),lod).rgb+textureLod(tRef,uv+px*vec2(.35,-.8),lod).rgb+textureLod(tRef,uv+px*vec2(-.35,-.8),lod).rgb)/6.;
      float f=.06+.94*pow(1.-nv,4.);outgoingLight+=min(r,vec3(6.))*f*(1.-roughnessFactor*.75)*kRef*1.5;}
      #include <opaque_fragment>`)});
    this.pl=new THREE.Plane();this.cp=new THREE.Vector4();this.q=new THREE.Vector4();this.look=new THREE.Vector3();this.bias=new THREE.Matrix4().set(.5,0,0,.5,0,.5,0,.5,0,0,.5,.5,0,0,0,1)}
  size(w,h){if(this.t)this.t.dispose();this.t=w?new THREE.WebGLRenderTarget(w,h,{type:THREE.HalfFloatType,generateMipmaps:true,minFilter:THREE.LinearMipmapLinearFilter,magFilter:THREE.LinearFilter}):null;this.u.tRef.value=this.t&&this.t.texture;if(!w)this.u.kRef.value=0}
  render(scene,cam,hide){if(!this.t||cam.position.y<.05)return;const c=this.cam,p=cam.position,d=cam.getWorldDirection(this.look);
    c.position.set(p.x,-p.y,p.z);c.up.set(0,1,0).applyQuaternion(cam.quaternion);c.up.y*=-1;c.lookAt(p.x+d.x,-p.y-d.y,p.z+d.z);c.near=cam.near;c.far=60;c.updateMatrixWorld();c.projectionMatrix.copy(cam.projectionMatrix);
    this.u.mRef.value.copy(this.bias).multiply(c.projectionMatrix).multiply(c.matrixWorldInverse);
    // nothing under the floor may get into the picture
    this.pl.set(new THREE.Vector3(0,1,0),-.004).applyMatrix4(c.matrixWorldInverse);const cp=this.cp.set(this.pl.normal.x,this.pl.normal.y,this.pl.normal.z,this.pl.constant),e=c.projectionMatrix.elements,q=this.q;
    q.set((Math.sign(cp.x)+e[8])/e[0],(Math.sign(cp.y)+e[9])/e[5],-1,(1+e[10])/e[14]);cp.multiplyScalar(2/cp.dot(q));e[2]=cp.x;e[6]=cp.y;e[10]=cp.z+1;e[14]=cp.w;c.projectionMatrixInverse.copy(c.projectionMatrix).invert();
    const vis=hide.map(o=>o.visible);hide.forEach(o=>o.visible=false);const fv=this.I.floor.visible;this.I.floor.visible=false;const R=this.R;R.setRenderTarget(this.t);R.clear();R.render(scene,c);R.setRenderTarget(null);this.I.floor.visible=fv;hide.forEach((o,i)=>o.visible=vis[i]);this.u.kRef.value=1}
}
// ---- soft shadows: the two nearest ceiling lamps cast them, cross-fading as you walk
export class Lamps{
  constructor(R,scene,anchors){this.a=[...anchors].sort((p,q)=>q.z-p.z);this.R=R;R.shadowMap.enabled=true;R.shadowMap.type=THREE.PCFShadowMap;R.shadowMap.autoUpdate=false;this.n=0;this.w=[0,0];
    this.l=[0,1].map(()=>{const l=new THREE.SpotLight(0xffb678,0,5.2,1.24,.9,1.2);l.castShadow=true;l.shadow.mapSize.set(1024,1024);l.shadow.camera.near=.12;l.shadow.camera.far=5;l.shadow.bias=-.0012;l.shadow.normalBias=.012;l.shadow.radius=4;scene.add(l,l.target);return l})}
  size(n){for(const l of this.l){l.castShadow=n>0;l.shadow.mapSize.set(n||256,n||256);if(l.shadow.map){l.shadow.map.dispose();l.shadow.map=null}}this.on=n>0;this.R.shadowMap.needsUpdate=true}
  update(z,lit){const a=this.a;let i=0;while(i<a.length-2&&a[i+1].z>z)i++;const p=a[i],q=a[i+1],k=clamp((p.z-z)/(p.z-q.z)),even=i%2,L=[this.l[even],this.l[1-even]];
    [[L[0],p,1-k],[L[1],q,k]].forEach(([l,o,w])=>{if(l.o!==o){l.o=o;l.position.set(o.x*.5,2.2,o.z);l.target.position.set(o.x*.5,0,o.z);l.target.updateMatrixWorld()}const e=w*w*(3-2*w);this.w[this.l.indexOf(l)]=e;l.intensity=30*e*(.12+.88*lit)});
    if(this.on&&(this.n++%(this.every||2)===0))this.R.shadowMap.needsUpdate=true}
}
export function shade(roots,I){const recv=new Set([I.wall,I.floor,I.seat,I.dark,I.yellow]),no=new Set([I.wall,I.floor,I.dark,I.yellow]);for(const r of roots)r.traverse(o=>{if(!o.isMesh||!o.material.isMeshStandardMaterial||o.material.transparent)return;o.receiveShadow=recv.has(o.material)||!o.isInstancedMesh;o.castShadow=!no.has(o.material)})}
// ---- particles: dust in the lamplight and a few loose petals
export class Motes{
  constructor(scene,U){const r=rng(77),n=170,p=new Float32Array(n*3),s=new Float32Array(n*4);for(let i=0;i<n;i++){p.set([(r()-.5)*2.4,.05+r()*2.15,r()*14],i*3);s.set([r(),r(),r(),r()],i*4)}
    const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.BufferAttribute(p,3));g.setAttribute('s',new THREE.BufferAttribute(s,4));this.g=g;this.n=n;
    this.u={uT:U.uT,uPx:U.uPx,uLit:U.uLit,cz:{value:0},lp:{value:[0,1,2,3].map(()=>new THREE.Vector4())}};
    this.m=new THREE.Points(g,new THREE.ShaderMaterial({uniforms:this.u,transparent:true,depthWrite:false,blending:THREE.AdditiveBlending,vertexShader:`attribute vec4 s;uniform float uT,uPx,cz,uLit;uniform vec4 lp[4];varying vec3 c;varying float soft;
      void main(){vec3 p=position;p.x+=.16*sin(uT*(.13+.2*s.x)+s.y*40.)+.05*sin(uT*.7+s.z*30.);p.y=mod(p.y+uT*(s.z-.42)*.05+.06*sin(uT*.31+s.x*50.),2.2);p.z=cz-7.+mod(position.z-cz+uT*(s.y-.5)*.09,14.);
      vec4 m=viewMatrix*vec4(p,1.);gl_Position=projectionMatrix*m;float d=-m.z;float r=.003+.004*s.w*s.w;float px=r*uPx/max(d,.12)*2.;soft=smoothstep(8.,40.,px);gl_PointSize=clamp(px,1.5,46.);
      vec3 l=vec3(.05,.035,.02);for(int i=0;i<4;i++){float e=distance(p,lp[i].xyz);l+=vec3(1.,.62,.28)*lp[i].w/(.12+e*e*2.2);}
      float tw=.55+.45*sin(uT*(.8+s.x*2.2)+s.y*60.);c=l*tw*(.16+.5*s.w)*(.2+.8*uLit)*min(1.,px/1.5)*smoothstep(.15,.6,d)*(1.-smoothstep(5.5,7.,d))*mix(.8,.05,soft);}`,
      fragmentShader:'varying vec3 c;varying float soft;void main(){float d=length(gl_PointCoord-.5)*2.;float a=mix(exp(-d*d*4.),smoothstep(1.,.8,d)*(.6+.4*smoothstep(.4,.95,d)),soft);gl_FragColor=vec4(c*a,1.);}'}));
    this.m.frustumCulled=false;this.m.renderOrder=8;scene.add(this.m);
    const k=34,pg=new THREE.PlaneGeometry(1,1.25,3,4),q=pg.attributes.position;for(let i=0;i<q.count;i++){const x=q.getX(i),y=q.getY(i);q.setX(i,x*(1-.55*Math.pow(Math.max(0,-y/.625),2)));q.setZ(i,.35*x*x+.16*y*y)}pg.computeVertexNormals();
    this.pm=scatter(new THREE.MeshStandardMaterial({color:0xc3162c,roughness:.55,side:THREE.DoubleSide,envMapIntensity:.8}),{thru:2.2,glow:[1,.22,.16]});this.pe=new THREE.InstancedMesh(pg,this.pm,k);this.pe.frustumCulled=false;this.pe.castShadow=true;this.k=[...Array(k)].map(()=>[r(),r(),r(),r(),r()]);scene.add(this.pe);
    this.o=new THREE.Object3D();k&&this.k.forEach((v,i)=>this.pe.setColorAt(i,new THREE.Color().setHSL(.95+.07*v[4],.75,.3+.25*v[3])))}
  update(t,cam,pool,lit,show){this.m.visible=this.pe.visible=show;if(!show)return;this.u.cz.value=cam.z;pool.forEach((l,i)=>this.u.lp.value[i].set(l.position.x,l.position.y,l.position.z,Math.min(1,l.intensity/1.3)));const o=this.o;
    this.k.forEach(([a,b,c,d,e],i)=>{const T0=15+b*12,ph=(t/T0+a)%1,y=2.1-ph*2.6,on=y>.012,yy=Math.max(.012,y),z0=Math.floor(t/T0+a),h=n=>{const s=Math.sin((i*17.3+z0*9.1+n)*12.9898)*43758.5;return s-Math.floor(s)};
      const zz=h(2)*12-cam.z,wz=cam.z-6+(zz-Math.floor(zz/12)*12);o.position.set((h(1)-.5)*2+(on?.16*Math.sin(t*1.1+c*9):.16*Math.sin(((2.088/2.6+z0-a)*T0)*1.1+c*9)),yy,wz);if(on)o.rotation.set(t*(.7+c)+a*6,t*(.5+d),Math.sin(t*1.3+e*6)*.9);else o.rotation.set(-Math.PI/2+.12*(c-.5),0,a*6);const s=(.018+.014*d)*Math.min(1,ph*14,(1-ph)*14);o.scale.setScalar(s);o.updateMatrix();this.pe.setMatrixAt(i,o.matrix)});this.pe.instanceMatrix.needsUpdate=true}
}
// ---- an HDR night sky, computed once: moon and its glow, moonlit cloud, stars, city light on the horizon
export const MOON=new THREE.Vector3(-.42,.36,-.83).normalize();
export function hdrSky(R,big){const t=new THREE.WebGLRenderTarget(big?2048:1024,big?1024:512,{type:THREE.HalfFloatType,minFilter:THREE.LinearFilter,magFilter:THREE.LinearFilter,depthBuffer:false});t.texture.wrapS=THREE.RepeatWrapping;
  const m=new THREE.ShaderMaterial({uniforms:{M:{value:MOON}},depthTest:false,vertexShader:'varying vec2 v;void main(){v=uv;gl_Position=vec4(position.xy,0.,1.);}',fragmentShader:NOISE+`varying vec2 v;uniform vec3 M;void main(){float a=(v.x-.5)*6.2831853,b=(v.y-.5)*3.14159265;vec3 d=vec3(cos(b)*sin(a),sin(b),cos(b)*cos(a));float h=max(d.y,0.);
    vec3 c=mix(vec3(.020,.060,.070),vec3(.004,.012,.026),pow(h,.42));c+=vec3(.060,.045,.022)*exp(-h*10.)*(.55+.45*fn(d*5.));
    float ma=max(dot(d,M),0.);vec3 moon=vec3(1.,.95,.84);
    vec3 q=d*vec3(3.,7.,3.)+vec3(4.,0.,2.);float cl=smoothstep(.42,.72,fbm(q+1.4*fbm(q*.7)))*smoothstep(-.02,.16,d.y)*(1.-.45*h)*(1.-.75*smoothstep(.975,.998,dot(d,M)));
    vec3 s=floor(d*210.);float st=step(.9976,fh(s))*(1.-cl);c+=st*mix(vec3(.7,.85,1.),vec3(1.,.85,.65),fh(s+4.))*(.4+3.*pow(fh(s+9.),6.))*smoothstep(.05,.4,d.y);
    float dens=fbm(q*2.3+9.);c=mix(c,vec3(.012,.030,.040)+vec3(.10,.055,.03)*exp(-h*6.)+moon*(.022+.34*pow(ma,16.)+.03*pow(ma,3.))*(1.-.75*dens),cl*.85);
    c+=moon*(.16*pow(ma,60.)+.6*pow(ma,700.));float disc=smoothstep(.99955,.99972,ma);float cr=fbm(d*90.);c=mix(c,moon*(9.+7.*smoothstep(.35,.6,cr)),disc*(1.-cl*.55));gl_FragColor=vec4(c,1.);}`});
  const q=new THREE.Mesh(new THREE.PlaneGeometry(2,2),m);q.frustumCulled=false;R.setRenderTarget(t);R.render(q,new THREE.OrthographicCamera(-1,1,1,-1,0,1));R.setRenderTarget(null);m.dispose();return t.texture}
export const EQ='vec3 sky_(sampler2D t,vec3 d){return textureLod(t,vec2(atan(d.x,d.z)/6.2831853+.5,asin(clamp(d.y,-1.,1.))/3.14159265+.5),0.).rgb;}\n';
