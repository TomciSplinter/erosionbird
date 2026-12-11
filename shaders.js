/* shaders.js: GLSL for the summit. Every material shares COMMON, so the fog and the
   world-fold bend behave the same on snow, fur, rock, cloud and particles. */
window.SH = (() => {

const COMMON = `
uniform float uTime;
uniform vec3 uCamPos;      // camera in the bent world (what is drawn)
uniform vec3 uCamFlat;     // camera in the flat world (what is simulated)
uniform float uFoldK;      // curvature of the fold, 0 = flat
uniform float uFoldX0;     // hinge line of the fold
uniform vec3 uFogColor;
uniform vec3 uSunDir;
uniform vec3 uSunGlow;
uniform float uFogDensity;
const float kPI=3.14159265359;
float hash11(float p){p=fract(p*.1031);p*=p+33.33;p*=p+p;return fract(p);}
float hash21(vec2 p){vec3 q=fract(vec3(p.xyx)*.1031);q+=dot(q,q.yzx+33.33);return fract((q.x+q.y)*q.z);}
float vnoise(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);
  return mix(mix(hash21(i),hash21(i+vec2(1.,0.)),f.x),mix(hash21(i+vec2(0.,1.)),hash21(i+vec2(1.,1.)),f.x),f.y);}
float fbm2(vec2 p){return vnoise(p)*.65+vnoise(p*2.13+vec2(17.1,9.2))*.35;}
float fbm(vec2 p){float a=.5,s=0.;for(int i=0;i<4;i++){s+=a*vnoise(p);p=p*2.03+vec2(17.1,9.2);a*=.5;}return s/.9375;}
// Curl everything past the hinge up and over, like a page being folded.
vec3 bendWorld(vec3 p){
  if(uFoldK<1e-4)return p;
  float d=p.x-uFoldX0;
  if(d<=0.)return p;
  float R=1./uFoldK,th=d*uFoldK;
  if(th<kPI){float h=sin(th*.5);return vec3(uFoldX0+sin(th)*(R-p.y),p.y*cos(th)+2.*R*h*h,p.z);}
  return vec3(uFoldX0-(d-kPI*R),2.*R-p.y,p.z);
}
vec3 bendDir(vec3 n,float x){
  if(uFoldK<1e-4)return n;
  float th=clamp((x-uFoldX0)*uFoldK,0.,kPI),c=cos(th),s=sin(th);
  return vec3(n.x*c-n.y*s,n.x*s+n.y*c,n.z);
}
// rgb = fog colour toward this point, a = how much of it
vec4 fogV(vec3 b,vec3 f){
  vec3 v=b-uCamPos;float d=length(v);
  float n=fbm2(f.xz*.045+vec2(uTime*.025,uTime*.016)+f.y*.07);
  float dens=uFogDensity*(.45+1.1*n)*(1.+.45*clamp(1.-f.y*.15,0.,1.));
  float glow=pow(max(dot(v/max(d,1e-3),uSunDir),0.),5.);
  return vec4(uFogColor+uSunGlow*glow,clamp(1.-exp(-d*dens),0.,1.));
}
`;

/* ---------- snow ground ---------- */
const TERRAIN_VS = COMMON + `
varying vec3 vFlat;varying vec3 vN;varying vec3 vNb;varying vec4 vFog;
void main(){
  vec3 f=position;vec3 b=bendWorld(f);
  vFlat=f;vN=normal;vNb=bendDir(normal,f.x);vFog=fogV(b,f);
  gl_Position=projectionMatrix*viewMatrix*vec4(b,1.);
}`;
const TERRAIN_FS = COMMON + `
uniform vec3 uBlobs[4];
varying vec3 vFlat;varying vec3 vN;varying vec3 vNb;varying vec4 vFog;
void main(){
  vec3 n=normalize(vN);
  float steep=1.-n.y;
  float rk=smoothstep(.30,.52,steep+(vnoise(vFlat.xz*.6)-.5)*.28);
  float streak=fbm2(vec2(vFlat.x*.42+vFlat.z*.12,vFlat.z*1.6));
  vec3 snow=vec3(.925,.945,.98)*(.80+.22*streak+.07*vnoise(vec2(vFlat.x*1.1+vFlat.z*.3,vFlat.z*4.2)));
  vec3 rock=mix(vec3(.12,.13,.15),vec3(.30,.31,.33),vnoise(vFlat.xz*1.9+vFlat.y*1.3));
  vec3 base=mix(snow,rock,rk);
  float gravel=smoothstep(.50,.78,fbm(vec2(vFlat.x*.045,vFlat.z*.21)+7.))*smoothstep(.25,.75,fbm(vFlat.xz*1.1+3.));
  base=mix(base,mix(rock,snow,.38),gravel*.62*(1.-rk));
  float diff=clamp(dot(normalize(vNb),uSunDir)*.5+.5,0.,1.);
  vec3 col=base*mix(vec3(.68,.72,.80),vec3(1.,1.,.98),diff);
  for(int i=0;i<4;i++){float r=uBlobs[i].z;if(r>0.){float d=distance(vFlat.xz,uBlobs[i].xy);col*=1.-.4*smoothstep(r,r*.2,d);}}
  col=mix(col,vFog.rgb,vFog.a);
  gl_FragColor=vec4(col,1.);
}`;

/* ---------- plain lit surface: rock, robe, beak, eyes, penguin ---------- */
const MATTE_VS = COMMON + `
varying vec3 vNb;varying vec3 vN0;varying vec4 vFog;varying vec3 vView;varying vec3 vLocal;varying vec3 vFlat;varying vec2 vUv;
void main(){
  vec4 lp=vec4(position,1.);vec3 n=normal;
  #ifdef USE_INSTANCING
    lp=instanceMatrix*lp;n=mat3(instanceMatrix)*n;
  #endif
  vec4 wp=modelMatrix*lp;
  n=normalize(mat3(modelMatrix)*n);
  vec3 b=bendWorld(wp.xyz);
  vN0=n;vNb=bendDir(n,wp.x);vFog=fogV(b,wp.xyz);
  vView=uCamPos-b;vLocal=position;vFlat=wp.xyz;vUv=uv;
  gl_Position=projectionMatrix*viewMatrix*vec4(b,1.);
}`;
const MATTE_FS = COMMON + `
uniform vec3 uColor;uniform float uSnow;uniform float uSpec;uniform float uDissolve;uniform float uStripe;uniform float uVar;uniform float uEmis;uniform float uForm;uniform float uGlint;
varying vec3 vNb;varying vec3 vN0;varying vec4 vFog;varying vec3 vView;varying vec3 vLocal;varying vec3 vFlat;varying vec2 vUv;
void main(){
  if(uDissolve>0.){if(hash21(floor(gl_FragCoord.xy*.5)+floor(uTime*20.)*7.)<uDissolve)discard;}
  vec3 n=normalize(vNb),v=normalize(vView);
  if(!gl_FrontFacing)n=-n;
  float diff=clamp(dot(n,uSunDir)*.5+.5,0.,1.);
  vec3 base=uColor*(1.-uVar*.5+uVar*vnoise(vLocal.xy*4.+vLocal.z*3.));
  if(uSnow>0.){float cap=smoothstep(.35,.75,vN0.y+(vnoise(vFlat.xz*1.3)-.5)*.6)*uSnow;base=mix(base,vec3(.925,.945,.98),cap);}
  if(uStripe>0.){
    float f=fract(vUv.x*2.);float seam=1.-smoothstep(0.,.07,min(f,1.-f));
    base*=1.-.38*seam*uStripe;
    base*=mix(1.,.86,smoothstep(.45,1.,vUv.y));
    base*=1.+.09*(1.-smoothstep(0.,.07,abs(vUv.x-.25)));
    base*=(.93+.07*vnoise(vec2(vUv.x*46.,vUv.y*5.)))*(.92+.08*vnoise(vec2(vUv.x*3.,vUv.y*30.)));
    base*=mix(.74,1.,smoothstep(.02,.16,vUv.y));
    base+=.05*exp(-pow((vUv.x-.285)/.022,2.))*(1.-.7*vUv.y);
  }
  vec3 col=base*mix(vec3(.70,.72,.78),vec3(1.,1.,.98),diff);
  float nv=max(dot(n,v),0.);
  col*=mix(1.,mix(.46,1.,smoothstep(0.,.85,nv)),uForm);
  float rim=pow(1.-nv,3.);
  col+=vec3(.7,.76,.86)*rim*.14*(1.-uEmis)*(1.-uForm);
  col+=uGlint*pow(max(dot(n,normalize(v+vec3(0.,.8,0.))),0.),220.);
  col+=uSpec*pow(max(dot(n,normalize(v+uSunDir)),0.),48.);
  col=mix(col,uColor,uEmis);
  col=mix(col,vFog.rgb,vFog.a*(1.-uEmis*.5));
  gl_FragColor=vec4(col,1.);
}`;

/* ---------- fur: one instanced ribbon per lock, hung by gravity in the vertex shader ---------- */
const FUR_VS = COMMON + `
attribute vec3 aRoot;
attribute vec3 aNrm;
attribute vec4 aPar;       // length, width, phase, layer
attribute float aHead;     // how much the lock follows the head turn
uniform float uProfY[11];
uniform float uProfR[11];
uniform float uHunch;
uniform vec3 uVelL;
uniform vec3 uWindL;
uniform float uFurTime;
uniform float uOut;
uniform float uLag;
uniform float uHeadYaw;
uniform vec3 uPivot;
uniform float uWidthMul;
varying float vT;varying float vSide;varying float vTone;varying float vSeed;varying vec3 vNb;varying vec3 vView;varying vec4 vFog;
float bodyR(float y){
  float r=uProfR[0];
  for(int i=0;i<10;i++){
    if(y>=uProfY[i])r=mix(uProfR[i],uProfR[i+1],clamp((y-uProfY[i])/(uProfY[i+1]-uProfY[i]),0.,1.));
  }
  return r;
}
vec2 rotY(vec2 v,float a){float c=cos(a),s=sin(a);return vec2(c*v.x+s*v.y,-s*v.x+c*v.y);}
vec2 axisXZ(float y){
  vec2 ax=vec2(0.,uHunch*smoothstep(1.4,3.2,y));
  return uPivot.xz+rotY(ax-uPivot.xz,uHeadYaw*smoothstep(2.55,2.95,y));
}
vec3 strand(float t,vec3 root,vec3 n){
  float L=aPar.x;float ph=aPar.z*6.2831853;
  vec3 nh=normalize(vec3(n.x,0.,n.z)+vec3(1e-4,0.,0.));
  vec3 p=root+n*(uOut*min(1.,L*2.)*(1.-(1.-t)*(1.-t)));
  p.y-=L*t*(.9+.1*t);
  float sw=t*t;
  p+=uWindL*(sw*L*(.16+.10*sin(uFurTime*1.7+ph+root.y*2.)));
  p.xz+=vec2(sin(uFurTime*1.3+ph*1.7),cos(uFurTime*1.1+ph*2.3))*(.03*sw*L);
  p-=uVelL*(uLag*sw*L);
  vec3 tp=vec3(-nh.z,0.,nh.x);
  p+=tp*((sin(t*5.+ph*3.)*.06+sin(t*11.+ph*5.)*.018)*t*L);
  p+=nh*(aPar.w*.09*sin(t*3.1416)*L);
  // drape over the body instead of falling through it
  float yy=max(p.y,0.);
  vec2 ax=axisXZ(yy);
  vec2 rel=p.xz-ax;float rho=length(rel);
  float need=bodyR(yy)+.012+aPar.w*.11*smoothstep(0.,.3,t);
  if(rho<need)p.xz=ax+rel/max(rho,1e-4)*need;
  // pool on the snow
  float g=.015+aPar.w*.05;
  if(p.y<g){float un=g-p.y;p.y=g;p.xz+=nh.xz*(un*.85);}
  return p;
}
void main(){
  float t=position.y,side=position.x;
  vec3 root=aRoot,n=aNrm;
  if(aHead>.001){
    float a=uHeadYaw*aHead;
    vec3 q=root-uPivot;q.xz=rotY(q.xz,a);root=uPivot+q;n.xz=rotY(n.xz,a);
  }
  vec3 p0=strand(t,root,n);
  vec3 p1=strand(t+.07,root,n);
  vec3 w0=(modelMatrix*vec4(p0,1.)).xyz;
  vec3 w1=(modelMatrix*vec4(p1,1.)).xyz;
  vec3 b0=bendWorld(w0),b1=bendWorld(w1);
  vec3 tn=normalize(b1-b0+vec3(0.,-1e-5,0.));
  vec3 sv=normalize(cross(tn,uCamPos-b0));
  float wd=aPar.y*uWidthMul*smoothstep(-.03,.12,t)*(1.-.55*smoothstep(.6,1.,t));
  float tw=(fract(aPar.z*13.7)-.5)*1.3+(fract(aPar.z*5.3)-.5)*2.4*t;
  sv=sv*cos(tw)+normalize(cross(sv,tn))*sin(tw);
  vec3 pos=b0+sv*(side*wd);
  vec3 nW=normalize(mat3(modelMatrix)*n+vec3(0.,.35,0.));
  vNb=bendDir(nW,w0.x)+sv*(side*.5);
  vT=t;vSide=side;vSeed=aPar.z;vTone=(.84+.20*fract(aPar.z*7.13))*mix(.72,1.,smoothstep(0.,1.7,p0.y));
  vView=uCamPos-pos;vFog=fogV(pos,w0);
  gl_Position=projectionMatrix*viewMatrix*vec4(pos,1.);
}`;
const FUR_FS = COMMON + `
uniform vec3 uFurColor;uniform vec3 uFurShadow;uniform vec3 uRim;uniform float uDissolve;
varying float vT;varying float vSide;varying float vTone;varying float vSeed;varying vec3 vNb;varying vec3 vView;varying vec4 vFog;
void main(){
  if(uDissolve>0.){if(hash21(floor(gl_FragCoord.xy*.5)+floor(uTime*20.)*7.)<uDissolve)discard;}
  // far away a lock is one ragged ribbon; up close it resolves into five separate hairs of different lengths
  float hair=vnoise(vec2(vSide*3.2+vSeed*31.,vT*1.1+vSeed*7.))*.6+vnoise(vec2(vSide*8.+vSeed*53.,vT*2.2+vSeed*3.))*.4;
  float al=smoothstep(.22,.36,hair*.8+(1.-abs(vSide))*.75-smoothstep(.2,1.,vT)*.85);
  float hc=(vSide*.5+.5)*8.+(vnoise(vec2(vSeed*91.,vT*2.4))-.5)*1.2;
  float id=floor(hc),f=fract(hc)-.5,fw=fwidth(hc)+1e-4;
  float hr=hash21(vec2(id+vSeed*37.,vSeed*11.+3.));
  float endT=.5+.56*hash21(vec2(id*3.1+vSeed*57.,2.));
  float thick=(.26+.2*hr)*smoothstep(endT,endT-.3,vT);
  float ha=smoothstep(thick+fw,thick-fw,abs(f))*step(.02,thick);
  float lod=1.-smoothstep(.22,.6,fw);
  al=mix(al,ha,lod);
  if(al<.03)discard;
  float tube=mix(1.-vSide*vSide,clamp(1.-(f*f)/max(thick*thick,1e-3),0.,1.),lod);
  float ao=mix(.30,1.,smoothstep(0.,.55,vT));
  vec3 n=normalize(vNb);
  float diff=clamp(dot(n,uSunDir)*.5+.5,0.,1.);
  float lockTone=mix(.62+.6*hair,.70+.44*hr,lod);
  vec3 col=mix(uFurShadow,uFurColor,ao*(.62+.38*tube)*lockTone)*mix(.74,1.06,diff)*vTone;
  float rim=pow(1.-clamp(dot(n,normalize(vView)),0.,1.),2.5);
  col+=uRim*rim*.16;
  col=mix(col,vFog.rgb,vFog.a);
  gl_FragColor=vec4(col,al);
}`;

/* ---------- sea of clouds ---------- */
const CLOUD_VS = COMMON + `
uniform float uY;
varying vec3 vFlat;varying vec3 vBent;
void main(){
  vec3 f=position+vec3(0.,uY,0.);vec3 b=bendWorld(f);
  vFlat=f;vBent=b;
  gl_Position=projectionMatrix*viewMatrix*vec4(b,1.);
}`;
const CLOUD_FS = COMMON + `
uniform float uLayer;
varying vec3 vFlat;varying vec3 vBent;
void main(){
  vec2 q=vFlat.xz*.03+vec2(uTime*.011,uTime*.006)+uLayer*13.7;
  float d=fbm(q)*.78+fbm2(q*3.1+5.)*.22;
  vec3 col=mix(vec3(.70,.75,.84),vec3(.97,.98,1.),smoothstep(.28,.72,d));
  float a=uLayer>.5?smoothstep(.44,.66,d)*.92:1.;
  vec4 fg=fogV(vBent,vFlat);
  col=mix(col,fg.rgb,fg.a);
  gl_FragColor=vec4(col,a);
}`;

/* ---------- horizon: the generated panorama, wrapped around the camera and hazed ---------- */
const BACK_VS = COMMON + `
varying vec3 vDir;
void main(){
  vDir=position;
  vec4 p=projectionMatrix*viewMatrix*vec4(position+uCamPos,1.);
  gl_Position=p.xyww;
}`;
const BACK_FS = COMMON + `
uniform sampler2D tPano;uniform float uHasPano;uniform float uBackHaze;uniform vec3 uPanoMap;
varying vec3 vDir;
void main(){
  vec3 d=normalize(vDir);
  float u=atan(d.z,d.x)/6.2831853+.5+uPanoMap.x;
  float tanEl=d.y/max(length(d.xz),1e-3);
  float v=uPanoMap.z+tanEl*uPanoMap.y;
  vec3 pano=mix(vec3(.84,.87,.91),vec3(.80,.83,.88),smoothstep(-.05,.5,tanEl));
  if(uHasPano>.5){
    vec3 tx=texture2D(tPano,vec2(u,clamp(v,.002,.998))).rgb;tx=(tx-.5)*1.12+.48;
    pano=mix(pano,tx,smoothstep(0.,.10,v)*(1.-smoothstep(.86,1.,v)));
  }
  float glow=pow(max(dot(d,uSunDir),0.),7.);
  vec3 haze=uFogColor+uSunGlow*glow*1.5;
  float hz=clamp(uBackHaze+.22*(fbm2(d.xz*5.+d.y*3.+uTime*.01)-.5),0.,1.);
  hz=max(hz,smoothstep(.55,1.2,abs(tanEl)-.2));
  gl_FragColor=vec4(mix(pano,haze,hz),1.);
}`;

/* ---------- falling (or rising) snow ---------- */
const SNOW_VS = COMMON + `
attribute vec3 aRnd;
uniform float uSnowT;uniform float uPx;uniform vec3 uBox;uniform vec3 uWindW;
varying float vA;
void main(){
  vec3 p=position;
  p.y-=uSnowT*(.9+aRnd.x*1.3);
  p.x+=uWindW.x*uSnowT*(.6+aRnd.y)+sin(uSnowT*.8+aRnd.z*6.283)*.5;
  p.z+=uWindW.z*uSnowT*(.6+aRnd.y)+cos(uSnowT*.6+aRnd.x*6.283)*.5;
  p=mod(p-uCamFlat+.5*uBox,uBox)-.5*uBox+uCamFlat;
  vec3 b=bendWorld(p);
  vec4 mv=viewMatrix*vec4(b,1.);
  gl_Position=projectionMatrix*mv;
  float d=-mv.z;
  gl_PointSize=clamp((.035+.05*aRnd.z)*uPx/max(d,.1),1.,30.);
  vA=smoothstep(.3,1.6,d)*(1.-smoothstep(uBox.x*.34,uBox.x*.5,d))*(.5+.5*aRnd.y);
}`;
const SNOW_FS = `
uniform float uSnowAlpha;
varying float vA;
void main(){
  float r=length(gl_PointCoord-.5);
  gl_FragColor=vec4(vec3(1.),smoothstep(.5,.12,r)*vA*uSnowAlpha);
}`;

/* ---------- drifting fog banks ---------- */
const WISP_VS = COMMON + `
attribute vec3 aCenter;attribute vec2 aSize;attribute float aSeed;
uniform vec3 uCamRight;uniform vec3 uCamUp;uniform float uWispT;
varying vec2 vQ;varying float vSeed;varying float vA;
void main(){
  vec3 c=aCenter;
  c.x=mod(c.x+uWispT*(.5+aSeed*.8)-uCamFlat.x+70.,140.)-70.+uCamFlat.x;
  c.y+=sin(uWispT*.2+aSeed*20.)*.4;
  vec3 b=bendWorld(c);
  vec3 pos=b+uCamRight*(position.x*aSize.x)+uCamUp*(position.y*aSize.y);
  vQ=position.xy;vSeed=aSeed;
  float d=length(pos-uCamPos);
  vA=smoothstep(3.,10.,d)*(1.-smoothstep(55.,80.,d));
  gl_Position=projectionMatrix*viewMatrix*vec4(pos,1.);
}`;
const WISP_FS = COMMON + `
uniform float uWispT;uniform float uWispAlpha;
varying vec2 vQ;varying float vSeed;varying float vA;
void main(){
  float n=fbm2((vQ+.5)*vec2(3.,2.)+vSeed*40.+vec2(uWispT*.05,0.));
  float fall=smoothstep(.5,.08,length(vQ*vec2(1.,1.2)));
  gl_FragColor=vec4(uFogColor*1.03,fall*smoothstep(.2,.8,n)*vA*uWispAlpha);
}`;

/* ---------- footprints ---------- */
const PRINT_VS = COMMON + `
attribute vec4 aP;attribute float aB;
uniform float uNow;
varying vec2 vQ;varying float vA;varying vec4 vFog;
void main(){
  float c=cos(aP.w),s=sin(aP.w);
  vec2 l=position.xz*vec2(.30,.46);
  vec3 f=vec3(aP.x+c*l.x+s*l.y,aP.y+.035,aP.z-s*l.x+c*l.y);
  vec3 b=bendWorld(f);
  vQ=position.xz*2.;
  float age=uNow-aB;
  vA=step(.0001,aB)*smoothstep(0.,.25,age)*(1.-smoothstep(26.,44.,age));
  vFog=fogV(b,f);
  gl_Position=projectionMatrix*viewMatrix*vec4(b,1.);
}`;
const PRINT_FS = `
varying vec2 vQ;varying float vA;varying vec4 vFog;
void main(){
  float a=smoothstep(1.,.25,dot(vQ,vQ))*vA*.42;
  gl_FragColor=vec4(mix(vec3(.50,.56,.68),vFog.rgb,vFog.a),a*(1.-vFog.a));
}`;

/* ---------- where you tapped ---------- */
const MARK_VS = COMMON + `
varying vec2 vQ;
void main(){
  vec3 f=(modelMatrix*vec4(position,1.)).xyz;f.y+=.06;
  vQ=position.xz*2.;
  gl_Position=projectionMatrix*viewMatrix*vec4(bendWorld(f),1.);
}`;
const MARK_FS = `
uniform float uMark;
varying vec2 vQ;
void main(){
  float r=length(vQ);
  float ring=smoothstep(.07,0.,abs(r-.15-uMark*.8))*(1.-uMark);
  float dotc=smoothstep(.12,.04,r)*(1.-uMark);
  gl_FragColor=vec4(vec3(.04,.05,.07),max(ring,dotc)*.75);
}`;

/* ---------- the screen that shows the last frame ---------- */
const PORTAL_VS = COMMON + `
varying vec2 vUv;varying vec4 vFog;
void main(){
  vec4 wp=modelMatrix*vec4(position,1.);
  vec3 b=bendWorld(wp.xyz);
  vUv=uv;vFog=fogV(b,wp.xyz);
  gl_Position=projectionMatrix*viewMatrix*vec4(b,1.);
}`;
const PORTAL_FS = COMMON + `
uniform sampler2D tPrev;uniform sampler2D tStill;uniform float uStillMix;uniform vec2 uStillScale;
varying vec2 vUv;varying vec4 vFog;
void main(){
  vec3 c=texture2D(tPrev,vUv).rgb*vec3(.80,.87,.96);
  vec3 st=texture2D(tStill,(vUv-.5)*uStillScale+.5).rgb;
  c=mix(c,st,uStillMix);
  c*=.965+.035*sin(vUv.y*420.+uTime*9.);
  float e=max(abs(vUv.x-.5),abs(vUv.y-.5))*2.;
  c+=vec3(.5,.6,.72)*smoothstep(.93,1.,e)*.3;
  c=mix(c,vFog.rgb,vFog.a*.4);
  gl_FragColor=vec4(c,1.);
}`;

/* ---------- screen passes ---------- */
const POST_VS = `
varying vec2 vUv;
void main(){vUv=uv;gl_Position=vec4(position.xy,0.,1.);}`;
// A: tear, split colour, bloom, and smear into the previous frame (the "AI video" melt)
const POSTA_FS = `
uniform sampler2D tScene;uniform sampler2D tPrev;uniform vec2 uRes;
uniform float uT;uniform float uGlitch;uniform float uSmear;uniform float uBloom;uniform float uRoll;uniform float uMosh;uniform float uCA;
varying vec2 vUv;
float hash11(float p){p=fract(p*.1031);p*=p+33.33;p*=p+p;return fract(p);}
float hash21(vec2 p){vec3 q=fract(vec3(p.xyx)*.1031);q+=dot(q,q.yzx+33.33);return fract((q.x+q.y)*q.z);}
void main(){
  vec2 uv=vUv;float g=uGlitch;
  float tq=floor(uT*18.);
  float rows=mix(6.,28.,hash11(tq*1.3+.7));
  float row=floor(uv.y*rows);
  float pick=step(1.-.55*g,hash21(vec2(row,tq)));
  uv.x+=(hash21(vec2(row*3.1,tq+7.))-.5)*.22*g*pick;
  uv.x+=(hash21(vec2(floor(uv.y*uRes.y*.5),tq))-.5)*.006*g;
  uv.y=fract(uv.y+uRoll);
  vec2 dir=uv-.5;float ca=uCA+g*.010;
  vec3 col;
  col.r=texture2D(tScene,uv+dir*ca+vec2(ca*.6,0.)).r;
  col.g=texture2D(tScene,uv).g;
  col.b=texture2D(tScene,uv-dir*ca-vec2(ca*.6,0.)).b;
  vec3 glow=textureLod(tScene,uv,4.).rgb*.6+textureLod(tScene,uv,6.).rgb*.4;
  col=mix(col,1.-(1.-col)*(1.-glow),uBloom);
  vec2 blk=floor(vUv*vec2(16.,16.*uRes.y/uRes.x));
  float hold=step(1.-uMosh,hash21(blk+floor(uT*2.5)*13.));
  vec2 mv=(vec2(hash21(blk+1.7),hash21(blk+9.1))-.5)*.012*hold;
  vec3 prev=texture2D(tPrev,vUv+mv).rgb;
  col=mix(col,prev,max(uSmear,hold*.93));
  gl_FragColor=vec4(col,1.);
}`;
// B: grade, flash of "found footage", vignette, grain
const POSTB_FS = `
uniform sampler2D tFb;uniform sampler2D tStill;uniform vec2 uRes;uniform vec2 uStillScale;
uniform float uT;uniform float uFlash;uniform float uInv;uniform float uGrain;uniform float uVig;uniform float uFade;
varying vec2 vUv;
float hash21(vec2 p){vec3 q=fract(vec3(p.xyx)*.1031);q+=dot(q,q.yzx+33.33);return fract((q.x+q.y)*q.z);}
void main(){
  vec3 col=texture2D(tFb,vUv).rgb;
  vec2 suv=(vUv-.5)*uStillScale+.5;
  vec3 st=vec3(texture2D(tStill,suv+vec2(.006,0.)).r,texture2D(tStill,suv).g,texture2D(tStill,suv-vec2(.006,0.)).b);
  col=mix(col,st,uFlash);
  float l=dot(col,vec3(.299,.587,.114));
  col=mix(vec3(l),col,.9)*vec3(.975,.99,1.03);
  vec3 cold=pow(vec3(l)*vec3(.66,.80,.90),vec3(1.5))*1.12;
  col=mix(col,cold,uInv*.82);
  col=smoothstep(vec3(-.07),vec3(1.05),col);
  vec2 q=vUv-.5;col*=1.-uVig*dot(q,q)*1.5;
  col+=(hash21(vUv*uRes+fract(uT)*61.)-.5)*uGrain;
  gl_FragColor=vec4(col*uFade,1.);
}`;

return {COMMON,TERRAIN_VS,TERRAIN_FS,MATTE_VS,MATTE_FS,FUR_VS,FUR_FS,CLOUD_VS,CLOUD_FS,BACK_VS,BACK_FS,
  SNOW_VS,SNOW_FS,WISP_VS,WISP_FS,PRINT_VS,PRINT_FS,MARK_VS,MARK_FS,PORTAL_VS,PORTAL_FS,POST_VS,POSTA_FS,POSTB_FS};
})();
