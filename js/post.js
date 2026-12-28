// Film finish: ambient occlusion, volumetric light, motion blur, depth of field, bloom, colour grade, vignette, grain.
import * as THREE from 'three';
import {BEAM} from './fx.js?v=7';
const vs='varying vec2 v;void main(){v=uv;gl_Position=vec4(position.xy,0.,1.);}';
export class Film{
  constructor(R){this.R=R;this.dof=true;this.blur=0;this.focus=3;this.exposure=1;this.fade=0;this.white=0;
    this.cam=new THREE.OrthographicCamera(-1,1,1,-1,0,1);this.q=new THREE.Mesh(new THREE.PlaneGeometry(2,2));this.q.frustumCulled=false;
    const m=(f,u)=>new THREE.ShaderMaterial({vertexShader:vs,fragmentShader:'varying vec2 v;\n'+f,uniforms:Object.fromEntries(Object.entries(u).map(([k,x])=>[k,{value:x}])),depthTest:false,depthWrite:false});
    const Z='uniform sampler2D d;uniform float near,far;uniform vec2 tn;float Z(vec2 u){float z=texture2D(d,u).x*2.-1.;return 2.*near*far/(far+near-z*(far-near));}float bay(vec2 p){vec2 q=mod(floor(p),4.);vec2 a=mod(q,2.),b=floor(q*.5);return (4.*(a.x*2.+a.y*3.-4.*a.x*a.y)+(b.x*2.+b.y*3.-4.*b.x*b.y)+.5)/16.;}\n';
    // ambient occlusion from the depth buffer: how closed-in is each point
    this.mAo=m(Z+`vec3 P(vec2 u){return vec3((u*2.-1.)*tn,-1.)*Z(u);}
      void main(){vec3 p=P(v);if(-p.z>40.){gl_FragColor=vec4(1.);return;}vec3 n=normalize(cross(dFdx(p),dFdy(p)));float R=.34,sr=R/(-p.z*tn.y*2.);sr=min(sr,.28);float a=0.,ph=bay(gl_FragCoord.xy)*6.2832;
        for(int i=0;i<AOT;i++){float k=(float(i)+.5)/float(AOT),th=ph+float(i)*2.39996;vec2 o=vec2(cos(th)*tn.y/tn.x,sin(th))*sr*k;vec3 q=P(v+o)-p;float l=length(q);a+=max(0.,dot(n,q)/(l+.0001)-.14)*smoothstep(R*1.8,R*.5,l);}
        float o=clamp(1.-a/float(AOT)*2.1,0.,1.);gl_FragColor=vec4(o,-p.z,0.,1.);}`,{d:null,near:.05,far:2000,tn:new THREE.Vector2()});
    this.mAo.defines={AOT:12};
    // light in the air: march through the coach, lamp by lamp, asking the shadow maps what is blocked
    this.mVol=m(Z+BEAM+`uniform vec4 lp[4];uniform sampler2D s0,s1;uniform mat4 m0,m1;uniform vec3 c0,c1,eye;uniform vec2 si;uniform mat4 iv;uniform float T,uS,lit,beam;
      float up(vec4 c){return dot(c,vec4(1.,1./256.,1./65536.,1./16777216.))*255./256.;}
      float vh(vec3 p){return fract(sin(dot(p,vec3(12.71,78.23,37.72)))*43758.5453);}float vn(vec3 p){vec3 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(mix(vh(i),vh(i+vec3(1,0,0)),f.x),mix(vh(i+vec3(0,1,0)),vh(i+vec3(1,1,0)),f.x),f.y),mix(mix(vh(i+vec3(0,0,1)),vh(i+vec3(1,0,1)),f.x),mix(vh(i+vec3(0,1,1)),vh(i+vec3(1,1,1)),f.x),f.y),f.z);}
      float sh(sampler2D s,mat4 m,vec3 p){vec4 q=m*vec4(p,1.);q.xyz/=q.w;if(q.x<0.||q.x>1.||q.y<0.||q.y>1.)return 1.;return step(q.z,up(texture2D(s,q.xy))+.002);}
      float cone(vec3 p,vec3 l,vec3 rd){vec3 e=p-l;float r=length(e);float c=smoothstep(.70,.97,-e.y/r);float mu=dot(e/r,rd);return c*(.35+.65*pow(.5-.5*mu,3.))/(.16+r*r);}
      void main(){vec3 dv=vec3((v*2.-1.)*tn,-1.);vec3 rd=mat3(iv)*dv;float len=length(rd);rd/=len;float mx=min(Z(v)*len,8.);
        vec3 a=(vec3(-1.33,0.,-1e4)-eye)/rd,b=(vec3(1.33,2.27,1e4)-eye)/rd;vec3 f=max(a,b);mx=min(mx,min(f.x,f.y));if(mx<=0.){gl_FragColor=vec4(0.);return;}
        float ds=mx/float(VST),t=ds*bay(gl_FragCoord.xy);vec3 L=vec3(0.);
        for(int i=0;i<VST;i++){vec3 p=eye+rd*t;float den=.85+.3*vn(p*vec3(.7,.9,.7)+vec3(T*.1,-T*.05,T*.04));vec3 q=vec3(0.);
          for(int k=0;k<4;k++)q+=vec3(1.,.58,.27)*lp[k].w*cone(p,lp[k].xyz,rd)*.55;
          #ifdef SHA
          if(si.x>.01)q+=vec3(1.,.62,.32)*si.x*cone(p,c0,rd)*sh(s0,m0,p);if(si.y>.01)q+=vec3(1.,.62,.32)*si.y*cone(p,c1,rd)*sh(s1,m1,p);
          #endif
          q*=.12+.88*lit;
          q+=beams(p,uS)*beam*.55;L+=q*den*ds;t+=ds;}
        gl_FragColor=vec4(L*.022,1.);}`,{d:null,near:.05,far:2000,tn:new THREE.Vector2(),lp:[0,1,2,3].map(()=>new THREE.Vector4()),s0:null,s1:null,m0:new THREE.Matrix4(),m1:new THREE.Matrix4(),c0:new THREE.Vector3(),c1:new THREE.Vector3(),eye:new THREE.Vector3(),si:new THREE.Vector2(),iv:new THREE.Matrix4(),T:0,uS:0,lit:1,beam:1});
    this.mVol.defines={VST:14};
    // put them together, smeared along the way each pixel moved since the last frame
    this.mMix=m(Z+`uniform sampler2D t,ao,vo;uniform mat4 iv,pv;uniform vec3 mv;uniform vec2 pa,pb;uniform float mb,kA,kV;
      vec3 S(vec2 u){vec3 c=texture2D(t,u).rgb;return all(greaterThanEqual(c,vec3(0.)))?min(c,vec3(40.)):vec3(0.);}
      void main(){float z=Z(v);vec2 vel=vec2(0.);
        if(mb>0.){vec4 w=iv*vec4(vec3((v*2.-1.)*tn,-1.)*z,1.);if(abs(w.x)>1.49||w.y<-.9||w.y>3.1)w.xyz+=mv;vec4 q=pv*vec4(w.xyz,1.);vel=(v-(q.xy/q.w*.5+.5))*mb;float l=length(vel);vel*=min(1.,.03/max(l,1e-5));if(l<.0006)vel=vec2(0.);}
        vec3 c=S(v);
        #if MBT > 0
        if(vel!=vec2(0.)){float w=1.;for(int i=0;i<MBT;i++){vec2 u=v+vel*((float(i)+.5)/float(MBT)-.5);float g=smoothstep(.75,.93,Z(u)/z);c+=S(u)*g;w+=g;}c/=w;}
        #endif
        if(kA>0.){float a=0.,w=0.;for(int y=0;y<4;y++)for(int x=0;x<4;x++){vec2 s=texture2D(ao,v+(vec2(x,y)-1.5)*pa).rg;float g=exp(-abs(s.y-z)*9./(.4+z*.4))+.0005;a+=s.x*g;w+=g;}a=mix(1.,a/w,kA);float l=dot(c,vec3(.3,.59,.11));a=mix(a,1.,smoothstep(.5,2.2,l));c*=mix(vec3(a),vec3(1.),vec3(.10,.03,.0)*(1.-a));}
        if(kV>0.){vec3 f=vec3(0.);for(int y=0;y<4;y++)for(int x=0;x<4;x++)f+=texture2D(vo,v+(vec2(x,y)-1.5)*pb).rgb;c+=f/16.*kV;}
        gl_FragColor=vec4(c,1.);}`,{d:null,near:.05,far:2000,tn:new THREE.Vector2(),t:null,ao:null,vo:null,iv:new THREE.Matrix4(),pv:new THREE.Matrix4(),mv:new THREE.Vector3(),pa:new THREE.Vector2(),pb:new THREE.Vector2(),mb:0,kA:1,kV:0});
    this.mMix.defines={MBT:9};this.fx=2;this.vp=new THREE.Matrix4();this.lt=-1;this.air=0;this.smear=1;
    this.mDof=m(`uniform sampler2D t,d;uniform vec2 px;uniform float foc,near,far,amt,blur,maxR;
      vec3 T(vec2 u){vec3 c=texture2D(t,u).rgb;return all(greaterThanEqual(c,vec3(0.)))?min(c,vec3(14.)):vec3(0.);}
      uniform float rot;float Z(vec2 u){float z=texture2D(d,u).x*2.-1.;return 2.*near*far/(far+near-z*(far-near));}
      float coc(float z){return clamp(abs(z-foc)/z*amt*smoothstep(.0,.35,abs(z-foc)),0.,1.);}
      void main(){float zc=Z(v);float c=max(coc(zc),blur);vec3 a=T(v);float w=1.;float R=maxR*(1.+blur*1.4);
        if(max(c,blur)>.0||true){for(int i=1;i<TAPS;i++){float k=float(i);float r=sqrt(k/float(TAPS));float th=k*2.39996+rot;vec2 o=vec2(cos(th),sin(th))*r*R;
          vec2 u=v+o*px;float zs=Z(u);float cs=max(coc(zs),blur);if(zs>zc)cs=min(cs,c*1.6);float s=smoothstep(r-.12,r+.06,cs);vec3 q=T(u);a+=q*s;w+=s;}}
        gl_FragColor=vec4(a/w,1.);}`,{t:null,d:null,px:new THREE.Vector2(),rot:0,foc:3,near:.05,far:2000,amt:.5,blur:0,maxR:12});
    this.mDof.defines={TAPS:30};
    this.mDown=m(`uniform sampler2D t;uniform vec2 px;uniform float first;void main(){vec3 c=vec3(0.);for(int y=-1;y<=1;y++)for(int x=-1;x<=1;x++){float w=(x==0?2.:1.)*(y==0?2.:1.);vec3 s=texture2D(t,v+vec2(x,y)*px).rgb;s=all(greaterThanEqual(s,vec3(0.)))?min(s,vec3(18.)):vec3(0.);if(first>.5){float l=max(s.r,max(s.g,s.b));s*=smoothstep(.75,1.6,l)/(1.+l*.12);}c+=s*w;}gl_FragColor=vec4(c/16.,1.);}`,{t:null,px:new THREE.Vector2(),first:0});
    this.mUp=m(`uniform sampler2D t,b;uniform vec2 px;void main(){vec3 c=vec3(0.);for(int y=-1;y<=1;y++)for(int x=-1;x<=1;x++)c+=texture2D(t,v+vec2(x,y)*px).rgb*(x==0?2.:1.)*(y==0?2.:1.);gl_FragColor=vec4(texture2D(b,v).rgb+c/16.*.92,1.);}`,{t:null,b:null,px:new THREE.Vector2()});
    this.mOut=m(`uniform sampler2D t,b;uniform float T,ex,asp,fade,white,dim,bl;
      vec3 aces(vec3 x){return clamp((x*(2.51*x+.03))/(x*(2.43*x+.59)+.14),0.,1.);}
      float h(vec2 p){return fract(sin(dot(p,vec2(12.9898,78.233)))*43758.5453);}
      void main(){vec2 c=v-.5;float r2=dot(c*vec2(min(asp,1.6)/1.6*1.15,1.),c);vec2 o=c*r2*.007;
        vec3 a=vec3(texture2D(t,v+o).r,texture2D(t,v).g,texture2D(t,v-o).b);if(!all(greaterThanEqual(a,vec3(0.))))a=vec3(0.);vec3 gl=texture2D(b,v).rgb;a+=gl*bl;a+=vec3(.05,.012,.002)*smoothstep(.05,1.5,gl.r)*gl.r*.35;
        a+=vec3(1.,.72,.42)*white*3.;a*=ex*(1.-dim*.62);a=aces(a);
        // grade: lift, gamma and gain, split tone, vibrance, a soft S-curve
        a=pow(max(a+vec3(-.001,.0005,.002),0.),vec3(1.02,1.,.985))*vec3(1.035,1.,.965);float l=dot(a,vec3(.3,.59,.11));
        a=mix(a,a*vec3(.91,1.02,1.06),(1.-smoothstep(0.,.30,l))*.8);a=mix(a,a*vec3(1.07,1.,.90),smoothstep(.22,.85,l));
        float hi=max(a.r,max(a.g,a.b)),lo=min(a.r,min(a.g,a.b));a=mix(vec3(l),a,1.05+.16*(1.-(hi-lo)/(hi+.001)));a=clamp(a,0.,1.);a=mix(a,a*a*(3.-2.*a),.10);
        a*=1.-smoothstep(.12,.62,r2)*.72;a=pow(max(a,0.),vec3(1./2.2));
        a+=(h(gl_FragCoord.xy+fract(T)*91.)-.5)*.004;gl_FragColor=vec4(a*(1.-fade),1.);}`,{t:null,b:null,T:0,ex:1,asp:1,fade:0,white:0,dim:0,bl:.12});
  }
  size(w,h,dpr,msaa){this.w=Math.round(w*dpr);this.h=Math.round(h*dpr);
    [this.A,this.B,this.C,this.X,this.ao,this.vo,...(this.mip||[]),...(this.ups||[])].forEach(x=>x&&x.dispose());
    const o={type:THREE.HalfFloatType,minFilter:THREE.LinearFilter,magFilter:THREE.LinearFilter};
    this.A=new THREE.WebGLRenderTarget(this.w,this.h,{...o,samples:msaa});this.A.depthTexture=new THREE.DepthTexture(this.w,this.h,THREE.UnsignedIntType);
    this.B=new THREE.WebGLRenderTarget(this.w,this.h,{...o,depthBuffer:false});this.C=new THREE.WebGLRenderTarget(this.w,this.h,{...o,depthBuffer:false});this.X=this.ao=this.vo=null;if(this.fx){const k=this.fx>1?2:3;this.X=new THREE.WebGLRenderTarget(this.w,this.h,{...o,depthBuffer:false});this.ao=new THREE.WebGLRenderTarget(this.w>>1,this.h>>1,{...o,depthBuffer:false});this.vo=new THREE.WebGLRenderTarget(this.w/k|0,this.h/k|0,{...o,depthBuffer:false});
      this.mAo.defines.AOT=this.fx>1?12:7;this.mVol.defines={VST:this.fx>1?18:11,...(this.fx>1?{SHA:1}:{})};this.mMix.defines.MBT=this.fx>1?14:7;this.mAo.needsUpdate=this.mVol.needsUpdate=this.mMix.needsUpdate=true}this.lt=-1;this.mip=[];this.ups=[];let a=this.w,b=this.h;
    for(let i=0;i<5;i++){a=Math.max(4,a>>1);b=Math.max(4,b>>1);this.mip.push(new THREE.WebGLRenderTarget(a,b,{...o,depthBuffer:false}));this.ups.push(new THREE.WebGLRenderTarget(a,b,{...o,depthBuffer:false}))}
  }
  pass(m,to){this.q.material=m;this.R.setRenderTarget(to);this.R.render(this.q,this.cam)}
  render(scene,cam,T){const R=this.R,d=this.mDof.uniforms;R.setRenderTarget(this.A);R.clear();R.render(scene,cam);let src=this.A;
    if(this.fx){const A=this.A,dep=A.depthTexture,ty=Math.tan(cam.fov*Math.PI/360),set=u=>{u.d.value=dep;u.near.value=cam.near;u.far.value=cam.far;u.tn.value.set(ty*cam.aspect,ty)},x=this.mMix.uniforms;[this.mAo,this.mVol,this.mMix].forEach(q=>set(q.uniforms));
      this.pass(this.mAo,this.ao);
      if(this.air>.01){const u=this.mVol.uniforms,L=this.lamps;u.iv.value.copy(cam.matrixWorld);u.eye.value.copy(cam.position);u.T.value=T;u.uS.value=this.uS;u.lit.value=this.lit;this.pool.forEach((l,i)=>u.lp.value[i].set(l.position.x,l.position.y+.2,l.position.z,Math.min(1,l.intensity/1.3)));
        if(this.fx>1&&L.on&&L.l.every(l=>l.shadow.map)){[['s0','m0','c0'],['s1','m1','c1']].forEach(([a,b,c],i)=>{const l=L.l[i];u[a].value=l.shadow.map.texture;u[b].value.copy(l.shadow.matrix);u[c].value.copy(l.position)});u.si.value.set(L.w[0],L.w[1])}else u.si.value.set(0,0);this.pass(this.mVol,this.vo)}
      const dt=T-this.lt,ok=this.lt>=0&&dt>0&&dt<.2;x.t.value=A.texture;x.ao.value=this.ao.texture;x.vo.value=this.vo.texture;x.pa.value.set(1/this.ao.width,1/this.ao.height);x.pb.value.set(1/this.vo.width,1/this.vo.height);x.kV.value=this.air>.01?this.air:0;x.iv.value.copy(cam.matrixWorld);x.pv.value.copy(this.vp);x.mv.value.set(0,0,19*dt);x.mb.value=ok?.55*this.smear*Math.min(1.6,.0167/dt+.25):0;
      this.pass(this.mMix,this.X);src=this.X;this.vp.multiplyMatrices(cam.projectionMatrix,cam.matrixWorldInverse);this.lt=T}
    if(this.dof||this.blur>.01){d.t.value=src.texture;d.d.value=this.A.depthTexture;d.px.value.set(1/this.w,1/this.h);d.foc.value=this.focus;d.near.value=cam.near;d.far.value=cam.far;d.amt.value=this.dof?.55:0;d.blur.value=this.blur;d.maxR.value=this.h/72;d.rot.value=0;this.pass(this.mDof,this.B);src=this.B;
      if(this.blur>.01){d.t.value=this.B.texture;d.rot.value=1.1;d.maxR.value*=.22;this.pass(this.mDof,this.C);src=this.C}}
    let p=src;this.mip.forEach((m,i)=>{const u=this.mDown.uniforms;u.t.value=p.texture;u.px.value.set(1/p.width,1/p.height);u.first.value=i?0:1;this.pass(this.mDown,m);p=m});
    for(let i=3;i>=0;i--){const u=this.mUp.uniforms;u.t.value=p.texture;u.b.value=this.mip[i].texture;u.px.value.set(1/p.width,1/p.height);this.pass(this.mUp,this.ups[i]);p=this.ups[i]}
    const o=this.mOut.uniforms;o.t.value=src.texture;o.b.value=p.texture;o.T.value=T;o.ex.value=this.exposure;o.asp.value=this.w/this.h;o.fade.value=this.fade;o.white.value=this.white;o.dim.value=this.blur;this.pass(this.mOut,null);
  }
}
