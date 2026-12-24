/* engine.js
   Paper, water and pigment. It knows nothing about who is drawing.

   Four textures live on the GPU, all in half floats:
     W  pigment still floating in water   (one channel per ink pot, four pots)
     D  pigment that has settled and dried (same four channels)
     H  water: x = depth, y = how damp the paper is
     P  the sheet itself: x = height of the grain, y = how thirsty the fibres are
   Each step the brush adds to W and H, then one fluid pass lets water run,
   carry pigment, pool at its own edges and dry. Colour is mixed the way paint
   mixes, with Kubelka-Munk absorption (K) and scattering (S), not by averaging RGB. */
'use strict';
const MB = {};

/* ---------- pigments: K and S per channel, plus grain and lift ----------
   Starting values from the watercolour table in Curtis et al. 1997, then tuned by eye. */
MB.PIGMENTS = {
  lampblack:   { K:[2.75,2.68,2.50], S:[.020,.021,.026], gran:.15, lift:.004 },
  sepia:       { K:[1.05,1.75,2.55], S:[.050,.040,.020], gran:.30, lift:.010 },
  indigo:      { K:[2.35,1.45,.72],  S:[.020,.040,.075], gran:.25, lift:.008 },
  ultramarine: { K:[1.75,1.30,.10],  S:[.010,.012,.140], gran:.95, lift:.030 },
  cerulean:    { K:[1.52,.36,.16],   S:[.060,.260,.420], gran:.80, lift:.030 },
  turquoise:   { K:[1.90,.26,.34],   S:[.010,.090,.090], gran:.20, lift:.012 },
  viridian:    { K:[1.75,.42,.80],   S:[.010,.060,.040], gran:.55, lift:.020 },
  moss:        { K:[1.10,.62,2.10],  S:[.060,.090,.012], gran:.40, lift:.020 },
  lemon:       { K:[.030,.10,1.90],  S:[.420,.620,.012], gran:.10, lift:.020 },
  gamboge:     { K:[.030,.38,2.90],  S:[.500,.360,.010], gran:.10, lift:.020 },
  ochre:       { K:[.22,.72,2.10],   S:[.420,.260,.060], gran:.60, lift:.030 },
  persimmon:   { K:[.050,.95,2.90],  S:[.500,.060,.010], gran:.15, lift:.015 },
  vermilion:   { K:[.060,1.85,2.10], S:[.720,.030,.030], gran:.25, lift:.015 },
  rose:        { K:[.080,1.70,.62],  S:[.180,.010,.050], gran:.05, lift:.012 },
  madder:      { K:[.45,2.20,1.45],  S:[.090,.010,.014], gran:.20, lift:.012 },
  bole:        { K:[.42,1.30,1.75],  S:[.640,.200,.110], gran:.70, lift:.030 },
  violet:      { K:[1.05,1.95,.34],  S:[.030,.010,.090], gran:.40, lift:.015 },
  chalk:       { K:[.008,.010,.016], S:[1.90,1.88,1.80], gran:.50, lift:.050 }
};

MB.PAPERS = {
  'cold press': { type:0, tint:[.942,.933,.907], relief:.052 },
  'laid':       { type:1, tint:[.925,.905,.850], relief:.070 },
  'smooth':     { type:3, tint:[.950,.948,.940], relief:.030 },
  'kraft':      { type:2, tint:[.690,.565,.430], relief:.060 },
  'pink':       { type:0, tint:[.930,.800,.770], relief:.058 },
  'fog':        { type:1, tint:[.800,.825,.835], relief:.070 }
};

/* Reflectance of a layer of one pigment over a ground, for swatches. */
MB.swatch = function (name, x, ground) {
  const p = MB.PIGMENTS[name]; ground = ground || [.93,.92,.89];
  return p.K.map((k, i) => {
    const K = k * x, S = Math.max(p.S[i] * x, 1e-4), a = 1 + K / S, b = Math.sqrt(a * a - 1), q = b * S;
    const sh = 1 - Math.exp(-2 * q), ch = 1 + Math.exp(-2 * q), e = 2 * Math.exp(-q);
    const R = sh / (a * sh + b * ch), T = b * e / (a * sh + b * ch), g = Math.pow(ground[i], 2.2);
    return Math.round(255 * Math.pow(Math.min(1, R + T * T * g / (1 - R * g)), 1 / 2.2));
  });
};

/* ---------- shaders ---------- */
const GLSL_NOISE = `
float hash(vec2 p){ vec3 q=fract(vec3(p.xyx)*.1031); q+=dot(q,q.yzx+33.33); return fract((q.x+q.y)*q.z); }
float vn(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*f*(f*(f*6.-15.)+10.);
  return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),f.x),f.y); }
float fbm(vec2 p){ float a=.5,s=0.; mat2 m=mat2(1.62,1.18,-1.18,1.62); for(int i=0;i<5;i++){ s+=a*vn(p); p=m*p+7.3; a*=.5; } return s/.97; }
`;

const VS_FULL = `#version 300 es
in vec2 q; out vec2 uv; void main(){ uv=q*.5+.5; gl_Position=vec4(q,0.,1.); }`;

const FS_PAPER = `#version 300 es
precision highp float; precision highp sampler2D; in vec2 uv; out vec4 o; uniform float uType,uSeed,uAsp;
${GLSL_NOISE}
void main(){
  vec2 p=vec2(uv.x,uv.y*uAsp)+uSeed*3.17; float h,fib;
  float mott=fbm(p*5.);
  vec2 w=vec2(fbm(p*26.),fbm(p*26.+41.))-.5;
  fib=fbm(vec2(p.x*46.,p.y*150.)+w*9.)*.55+fbm(vec2(p.x*170.,p.y*52.)-w*9.)*.45;
  if(uType<.5){                                   // cold press: felt-pressed pits
    float a=vn(p*230.+w*3.), b=vn(p*mat2(.8,.6,-.6,.8)*410.), c=vn(p*800.);
    h=.50*a+.32*b+.18*c; h=smoothstep(.17,.80,h);
  }else if(uType<1.5){                            // laid: wire lines and chain lines
    float l=.5+.5*sin((p.y+ .0016*fbm(p*18.))*6.2832*215.), ch=smoothstep(.965,1.,.5+.5*cos(p.x*6.2832*10.5));
    h=.25*l+.42*fib+.33*vn(p*330.)-.07*ch; h=smoothstep(.14,.82,h);
  }else if(uType<2.5){                            // kraft: long loose fibres
    float f1=smoothstep(.60,.74,fbm(vec2(p.x*22.,p.y*240.)+w*14.)), f2=smoothstep(.60,.74,fbm(vec2(p.x*230.,p.y*24.)-w*14.));
    h=.40+.25*fib+.18*f1-.16*f2+.17*vn(p*380.);
  }else{                                          // smooth: almost nothing to catch on
    h=.35+.40*vn(p*330.)+.25*vn(p*150.);
  }
  float fleck=smoothstep(.66,.80,fbm(vec2(p.x*150.,p.y*34.)+w*7.))+smoothstep(.66,.80,fbm(vec2(p.x*30.,p.y*160.)+w*7.+9.));
  o=vec4(h,fib,mott,fleck);
}`;

/* One quad per bristle per step. The profile along the stroke is a difference of two
   sigmoids, so consecutive pieces add up to one even line with no beads at the joints. */
const VS_STAMP = `#version 300 es
layout(location=0) in vec2 q; layout(location=1) in vec4 ab; layout(location=2) in vec4 par; layout(location=3) in vec4 pig;
uniform vec2 uSize; out vec2 vP; flat out vec4 vAB; flat out vec4 vPar; flat out vec4 vPig;
void main(){
  vec2 a=ab.xy,b=ab.zw,d=b-a; float L=length(d); vec2 t=L>1e-3?d/L:vec2(1.,0.), n=vec2(-t.y,t.x);
  float r=par.x*2.3+1.5; vec2 c=(a+b)*.5+t*q.x*(L*.5+r)+n*q.y*r;
  vP=c; vAB=ab; vPar=par; vPig=pig;
  gl_Position=vec4(c.x/uSize.x*2.-1.,1.-c.y/uSize.y*2.,0.,1.);
}`;
const FS_STAMP = `#version 300 es
precision highp float; precision highp sampler2D; in vec2 vP; flat in vec4 vAB; flat in vec4 vPar; flat in vec4 vPig;
layout(location=0) out vec4 oW; layout(location=1) out vec4 oH; uniform sampler2D uP; uniform vec2 uSize;
${GLSL_NOISE}
float F(float x){ return .5+.5*tanh(x*1.25); }
void main(){
  vec2 a=vAB.xy,b=vAB.zw,d=b-a; float r=vPar.x,L=length(d); vec2 t=L>1e-3?d/L:vec2(1.,0.),v=vP-a;
  float s=dot(v,t), n=dot(v,vec2(-t.y,t.x)), m; int kind=int(floor(vPar.w)); float seed=fract(vPar.w)*97.;
  if(kind==0){                                    // a bristle dragged from a to b
    float q=n*n/(r*r); m=exp(-q*(.8+.6*q))*(F(s/r)-F((s-L)/r));
  }else if(kind==1){                              // a flung drop, with a lumpy rim
    float cs=clamp(s,0.,L); vec2 e=v-t*cs; float an=atan(e.y,e.x);
    float rr=r*(1.-.45*cs/(L+r))*(1.+.20*sin(an*3.+seed)+.12*sin(an*7.+seed*2.3));
    m=1.-smoothstep(rr*.80,rr*1.05+.6,length(e));
  }else{                                          // the brush resting: ink seeps from the tip
    float q=dot(v,v)/(r*r); m=exp(-q*.9);
  }
  vec2 g=texture(uP,vec2(vP.x/uSize.x,1.-vP.y/uSize.y)).xy;
  float th=1.-vPar.z; float c=smoothstep(th-.16,th+.16,g.x*.86+g.y*.14);
  if(kind==1) c=mix(.55,1.,c);
  m*=c; if(m<.0004) discard;
  oW=vPig*m; oH=vec4(vPar.y*m,m*.25,0.,0.);
}`;

const FS_FLUID = `#version 300 es
precision highp float; precision highp sampler2D; precision highp int; in vec2 uv;
layout(location=0) out vec4 oW; layout(location=1) out vec4 oD; layout(location=2) out vec4 oH;
uniform sampler2D uW,uD,uH,uP; uniform ivec2 uN; uniform int uR,uDiag; uniform float dt,uK,uEvap,uHold,uRel,uG;
uniform vec4 uGran,uLift; uniform vec4 uTip; uniform vec2 uTipV; uniform float uAsp;
bool in_(ivec2 a){ return a.x>=0&&a.y>=0&&a.x<uN.x&&a.y<uN.y; }
vec2 wat(ivec2 a){ return in_(a)?texelFetch(uH,a,0).xy:vec2(0.); }
vec2 pap(ivec2 a){ return texture(uP,(vec2(a)+.5)/vec2(uN)).xy; }
/* how much water crosses from A to B this step; the same number with the sign flipped seen from B, so nothing is lost */
float flow(vec2 A,vec2 B,vec2 pa,vec2 pb,float g){
  float f=(A.x+uRel*pa.x)-(B.x+uRel*pb.x)+g*smoothstep(.25,1.1,max(A.x,B.x));
  bool o=f>0.; float src=o?A.x:B.x, dst=o?B.y:A.y, fib=o?pb.y:pa.y;
  float gate=mix(smoothstep(uHold,uHold+.55,src*(.30+1.5*fib)),1.,smoothstep(.03,.30,dst));
  return clamp(f*uK*gate,-B.x*.22,A.x*.22);
}
float foot(vec2 a){ vec2 q=(a-uTip.xy)*vec2(1.,uAsp); return uTip.w*exp(-dot(q,q)/(uTip.z*uTip.z+1e-7)); }
void main(){
  // texelFetch, not texture: read every step for a minute, a rounding error of a hundredth of a pixel becomes a smear
  ivec2 c=ivec2(gl_FragCoord.xy); vec4 W=texelFetch(uW,c,0),D=texelFetch(uD,c,0); vec2 H=texelFetch(uH,c,0).xy;
  // odd steps look along the axes, even steps along the diagonals, so blots spread round and not as crosses
  ivec2 a1=uDiag==1?ivec2(uR,uR):ivec2(uR,0),a2=uDiag==1?ivec2(-uR,uR):ivec2(0,uR),e=c+a1,w_=c-a1,n=c+a2,s=c-a2;
  float g1=uDiag==1?-uG*.7:0.,g2=uDiag==1?-uG*.7:-uG;
  vec2 He=wat(e),Hw=wat(w_),Hn=wat(n),Hs=wat(s); float near=H.x+He.x+Hw.x+Hn.x+Hs.x;
  if(near<1e-4&&dot(W,vec4(1.))<1e-4){ oW=vec4(0.); oD=D+W; oH=vec4(0.,H.y*(1.-dt*.30),0.,1.); return; }
  vec2 p=pap(c);
  vec4 f=vec4(in_(e)?flow(H,He,p,pap(e),g1):0.,in_(w_)?flow(H,Hw,p,pap(w_),-g1):0.,in_(n)?flow(H,Hn,p,pap(n),g2):0.,in_(s)?flow(H,Hs,p,pap(s),-g2):0.);
  // the hairs push wet paint ahead of them; also a flow between neighbours, so nothing is copied
  vec4 h=vec4(0.); vec2 q=(uv-uTip.xy)*vec2(1.,uAsp);
  if(uTip.w>0.&&dot(q,q)<uTip.z*uTip.z*6.){
    vec2 d1=normalize(vec2(a1))*.20,d2=normalize(vec2(a2))*.20,o1=vec2(a1)*.5/vec2(uN),o2=vec2(a2)*.5/vec2(uN);
    h=vec4(foot(uv+o1)*dot(uTipV,d1),-foot(uv-o1)*dot(uTipV,d1),foot(uv+o2)*dot(uTipV,d2),-foot(uv-o2)*dot(uTipV,d2))*vec4(in_(e),in_(w_),in_(n),in_(s));
    vec4 up=vec4(h.x>0.?H.x:He.x,h.y>0.?H.x:Hw.x,h.z>0.?H.x:Hn.x,h.w>0.?H.x:Hs.x); h*=smoothstep(.05,.40,up); f+=h*up;
  }
  if(near>.0005){
    vec4 We=in_(e)?texelFetch(uW,e,0):vec4(0.),Ww=in_(w_)?texelFetch(uW,w_,0):vec4(0.),Wn=in_(n)?texelFetch(uW,n,0):vec4(0.),Ws=in_(s)?texelFetch(uW,s,0):vec4(0.);
    vec4 k=W/max(H.x,.02),ke=We/max(He.x,.02),kw=Ww/max(Hw.x,.02),kn=Wn/max(Hn.x,.02),ks=Ws/max(Hs.x,.02);
    vec4 dW=f.x*(f.x>0.?k:ke)+f.y*(f.y>0.?k:kw)+f.z*(f.z>0.?k:kn)+f.w*(f.w>0.?k:ks);
    // and it drifts from strong to weak wherever two wet places touch
    dW+=.05*(min(min(H.x,He.x),1.)*(k-ke)+min(min(H.x,Hw.x),1.)*(k-kw)+min(min(H.x,Hn.x),1.)*(k-kn)+min(min(H.x,Hs.x),1.)*(k-ks));
    W=max(W-dW,0.);
  }
  float w=H.x-(f.x+f.y+f.z+f.w);
  // coffee ring: a puddle dries fastest at its rim, so water and pigment creep outward to it
  ivec2 r3=ivec2(uR+2,0); float far=smoothstep(0.,.10,wat(c+r3).x)+smoothstep(0.,.10,wat(c-r3).x)+smoothstep(0.,.10,wat(c+r3.yx).x)+smoothstep(0.,.10,wat(c-r3.yx).x);
  float rim=1.-far*.25;
  w=clamp(w-dt*uEvap*(1.+5.*rim)*step(.0001,w),0.,2.6);
  float settle=dt*(.30+3.2*(1.-smoothstep(0.,.30,w))); settle=w<.012?max(settle,dt*9.):settle;
  vec4 gr=max(vec4(0.),1.+uGran*(.5-p.x)*2.6);
  vec4 dep=W*min(settle*gr,1.);
  vec4 lift=D*uLift*dt*smoothstep(.15,.9,w)*2.;
  W=W-dep+lift; D=D+dep-lift; float thick=dot(D,vec4(1.)),wt=dot(W,vec4(1.)); if(thick+wt>2.6) W*=max(0.,2.6-thick)/max(wt,1e-4);   // paint can only lie so thick
  oW=W; oD=D*min(1.,2.6/max(thick,1e-4));
  float damp=min(1.,max(H.y,smoothstep(0.,.25,w))); damp=mix(damp,smoothstep(0.,.25,w),dt*.30);
  oH=vec4(w,damp,0.,1.);
}`;

const FS_SHOW = `#version 300 es
precision highp float; precision highp sampler2D; in vec2 uv; out vec4 o;
uniform sampler2D uW,uD,uH,uP; uniform vec3 uKs[4],uSs[4],uTint; uniform vec2 uTex,uPt; uniform float uRelief,uGloss,uKraft; uniform vec4 uWin;
float ph(vec2 a){ return texture(uP,a).x; }
void main(){
  vec2 q=uWin.xy+uv*uWin.zw; bool on=q.y>=0.&&q.y<=1.;
  vec4 a=vec4(0.); vec2 h=vec2(0.); vec2 g=vec2(0.);
  if(on){
    a=texture(uD,q)+texture(uW,q)*1.06; h=texture(uH,q).xy;
    vec2 e=uTex*2.2; g=vec2(texture(uH,q+vec2(e.x,0.)).x-texture(uH,q-vec2(e.x,0.)).x,texture(uH,q+vec2(0.,e.y)).x-texture(uH,q-vec2(0.,e.y)).x);
  }
  vec4 pp=texture(uP,q); vec2 t=uPt*1.1;
  vec2 gp=vec2(ph(q+vec2(t.x,0.))-ph(q-vec2(t.x,0.)),ph(q+vec2(0.,t.y))-ph(q-vec2(0.,t.y)));
  float wet=smoothstep(.02,.35,h.x);
  float shade=1.+uRelief*(gp.x*.75-gp.y*.75)*(1.-.75*wet)+uRelief*.22*(pp.x-.5)*(1.-wet);
  vec3 Rg=pow(uTint,vec3(2.2))*(1.+.045*(pp.z-.5))*mix(1.,.93,min(h.y,1.)*.8);
  Rg*=1.-uKraft*(.11*pp.w-.12*(pp.y-.5));
  vec3 K=a.x*uKs[0]+a.y*uKs[1]+a.z*uKs[2]+a.w*uKs[3], S=max(a.x*uSs[0]+a.y*uSs[1]+a.z*uSs[2]+a.w*uSs[3],vec3(1e-4));
  vec3 A=1.+K/S,B=sqrt(max(A*A-1.,1e-6)),Q=min(B*S,vec3(18.)),E2=exp(-2.*Q),sh=1.-E2,ch=1.+E2,den=A*sh+B*ch;
  vec3 R=sh/den,T=B*2.*exp(-Q)/den, c=R+T*T*Rg/(1.-R*Rg);
  c*=shade;
  // the shine on ink that has not dried yet
  vec3 n=normalize(vec3(-(g*1.1+gp*.035),.34)); float spec=pow(max(dot(n,normalize(vec3(-.46,.56,.92))),0.),38.);
  float sky=smoothstep(.55,1.,dot(n,normalize(vec3(-.3,.8,.6))));
  c=pow(clamp(c,0.,1.),vec3(1./2.2)); c+=uGloss*wet*(spec*.42+sky*.05);
  float dn=fract(sin(dot(gl_FragCoord.xy,vec2(12.9898,78.233)))*43758.5453)-.5; o=vec4(c+dn/255.,1.);
}`;

/* ---------- the sheet ---------- */
MB.Sheet = function (canvas) {
  const gl = canvas.getContext('webgl2', { alpha:false, antialias:false, depth:false, stencil:false, preserveDrawingBuffer:false, powerPreference:'high-performance' });
  if (!gl) return null;
  if (!(gl.getExtension('EXT_color_buffer_float') || gl.getExtension('EXT_color_buffer_half_float'))) return null;
  const me = this; me.gl = gl; me.canvas = canvas; me.ASP = 1.25;

  function prog(vs, fs, attribs) {
    const p = gl.createProgram();
    for (const [t, s] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) {
      const sh = gl.createShader(t); gl.shaderSource(sh, s); gl.compileShader(sh);
      if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS) && !gl.isContextLost()) throw new Error(gl.getShaderInfoLog(sh) + s.slice(0, 80));
      gl.attachShader(p, sh);
    }
    if (attribs) attribs.forEach((a, i) => gl.bindAttribLocation(p, i, a));
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS) && !gl.isContextLost()) throw new Error(gl.getProgramInfoLog(p));
    const u = {}, n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS) || 0;
    for (let i = 0; i < n; i++) { const f = gl.getActiveUniform(p, i); u[f.name.replace('[0]', '')] = gl.getUniformLocation(p, f.name); }
    return { p, u };
  }
  const pPaper = prog(VS_FULL, FS_PAPER, ['q']), pStamp = prog(VS_STAMP, FS_STAMP), pFluid = prog(VS_FULL, FS_FLUID, ['q']), pShow = prog(VS_FULL, FS_SHOW, ['q']);

  const quad = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, quad);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1,-1, 1,-1, -1,1, 1,1]), gl.STATIC_DRAW);
  const vaoFull = gl.createVertexArray(); gl.bindVertexArray(vaoFull);
  gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);

  const MAX = 6000, STR = 12, inst = new Float32Array(MAX * STR); let count = 0;
  const instBuf = gl.createBuffer(), vaoStamp = gl.createVertexArray(); gl.bindVertexArray(vaoStamp);
  gl.bindBuffer(gl.ARRAY_BUFFER, quad); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  gl.bindBuffer(gl.ARRAY_BUFFER, instBuf); gl.bufferData(gl.ARRAY_BUFFER, inst.byteLength, gl.DYNAMIC_DRAW);
  for (let i = 0; i < 3; i++) { gl.enableVertexAttribArray(i + 1); gl.vertexAttribPointer(i + 1, 4, gl.FLOAT, false, STR * 4, i * 16); gl.vertexAttribDivisor(i + 1, 1); }
  gl.bindVertexArray(null);

  function tex(w, h, half) {
    const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t);
    if (half) gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, w, h, 0, gl.RGBA, gl.HALF_FLOAT, null);
    else gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    const wrap = half ? gl.CLAMP_TO_EDGE : gl.MIRRORED_REPEAT;
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrap); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, wrap);
    return t;
  }
  function fbo(list) {
    const f = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, f);
    list.forEach((t, i) => gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0 + i, gl.TEXTURE_2D, t, 0));
    gl.drawBuffers(list.map((_, i) => gl.COLOR_ATTACHMENT0 + i));
    return f;
  }
  const bind = (u, unit, t) => { gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, t); gl.uniform1i(u, unit); };
  const full = () => { gl.bindVertexArray(vaoFull); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4); };

  let S = null, tick = 0;                         // the current set of textures
  me.size = function (w, outW) {
    const h = Math.round(w * me.ASP);
    if (S) { [...S.a, ...S.b, S.P].forEach(t => gl.deleteTexture(t)); [S.fa, S.fb, S.sa, S.sb, S.fp].forEach(f => gl.deleteFramebuffer(f)); }
    const pw = Math.min(1600, Math.max(w, outW)), phh = Math.round(pw * me.ASP);
    const a = [0,1,2].map(() => tex(w, h, true)), b = [0,1,2].map(() => tex(w, h, true)), P = tex(pw, phh, false);
    S = { w, h, pw, ph: phh, a, b, P, fa: fbo(a), fb: fbo(b), sa: fbo([a[0], a[2]]), sb: fbo([b[0], b[2]]), fp: fbo([P]) };
    me.w = w; me.h = h; me.out(outW); me.clear(); if (me.paperName) me.setPaper(me.paperName, me.paperSeed);
  };
  me.out = function (w) { canvas.width = w; canvas.height = Math.round(w * me.ASP); };   // size on screen; the painting itself is not touched
  me.clear = function () {
    count = 0;
    for (const f of [S.fa, S.fb]) { gl.bindFramebuffer(gl.FRAMEBUFFER, f); for (let i = 0; i < 3; i++) gl.clearBufferfv(gl.COLOR, i, [0,0,0,0]); }
  };
  me.setPaper = function (name, seed) {
    const p = MB.PAPERS[name] || MB.PAPERS['cold press']; me.paperName = name; me.paperSeed = seed || 0; me.paper = p;
    gl.useProgram(pPaper.p); gl.bindFramebuffer(gl.FRAMEBUFFER, S.fp); gl.viewport(0, 0, S.pw, S.ph); gl.disable(gl.BLEND);
    gl.uniform1f(pPaper.u.uType, p.type); gl.uniform1f(pPaper.u.uSeed, (me.paperSeed % 97) / 97 * 5); gl.uniform1f(pPaper.u.uAsp, me.ASP); full();
  };
  const Kf = new Float32Array(12), Sf = new Float32Array(12), gran = [0,0,0,0], lift = [0,0,0,0];
  me.setInks = function (names) {
    me.inks = names.slice(0, 4);
    me.inks.forEach((n, i) => { const p = MB.PIGMENTS[n] || MB.PIGMENTS.lampblack; Kf.set(p.K, i * 3); Sf.set(p.S, i * 3); gran[i] = p.gran; lift[i] = p.lift; });
  };

  /* a to b in pixels of the sheet, r radius, water, contact 0..1.4, kind 0 hair 1 drop 2 seep, pig = four amounts */
  me.mark = function (ax, ay, bx, by, r, water, contact, kind, seed, p0, p1, p2, p3) {
    if (count >= MAX) flush();
    const o = count++ * STR;
    inst[o] = ax; inst[o+1] = ay; inst[o+2] = bx; inst[o+3] = by; inst[o+4] = r; inst[o+5] = water; inst[o+6] = contact; inst[o+7] = kind + seed * .98 + .01;
    inst[o+8] = p0; inst[o+9] = p1; inst[o+10] = p2; inst[o+11] = p3;
  };
  function flush() {
    if (!count) return;
    gl.useProgram(pStamp.p); gl.bindFramebuffer(gl.FRAMEBUFFER, S.sa); gl.viewport(0, 0, S.w, S.h);
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE); gl.uniform2f(pStamp.u.uSize, S.w, S.h); bind(pStamp.u.uP, 0, S.P);
    gl.bindBuffer(gl.ARRAY_BUFFER, instBuf); gl.bufferSubData(gl.ARRAY_BUFFER, 0, inst.subarray(0, count * STR));
    gl.bindVertexArray(vaoStamp); gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, count); gl.bindVertexArray(null);
    gl.disable(gl.BLEND); count = 0;
  }
  /* tip = {x,y,r (sheet widths), s strength, vx,vy (sheet widths per step)}, tilt = pull of the slope, dry = drying speed */
  me.step = function (dt, tip, tilt, dry) {
    flush();
    const u = pFluid.u; gl.useProgram(pFluid.p); gl.bindFramebuffer(gl.FRAMEBUFFER, S.fb); gl.viewport(0, 0, S.w, S.h);
    bind(u.uW, 0, S.a[0]); bind(u.uD, 1, S.a[1]); bind(u.uH, 2, S.a[2]); bind(u.uP, 3, S.P);
    gl.uniform2i(u.uN, S.w, S.h); tick++; gl.uniform1i(u.uDiag, tick & 1); gl.uniform1i(u.uR, (tick & 2) ? 1 : Math.max(1, Math.round(S.w / 400))); gl.uniform1f(u.dt, dt); gl.uniform1f(u.uK, .20); gl.uniform1f(u.uEvap, .085 * dry); gl.uniform1f(u.uHold, .42); gl.uniform1f(u.uRel, .16);
    gl.uniform1f(u.uG, .30 * tilt); gl.uniform4fv(u.uGran, gran); gl.uniform4fv(u.uLift, lift); gl.uniform1f(u.uAsp, me.ASP);
    if (tip) { gl.uniform4f(u.uTip, tip.x, 1 - tip.y / me.ASP, tip.r, tip.s); const q = Math.hypot(tip.vx, tip.vy), k = q > 1e-6 ? Math.min(1, q * S.w / 2) / q : 0; gl.uniform2f(u.uTipV, tip.vx * k, -tip.vy * k); }
    else gl.uniform4f(u.uTip, 0, 0, .01, 0);
    full();
    let t = S.a; S.a = S.b; S.b = t; t = S.fa; S.fa = S.fb; S.fb = t; t = S.sa; S.sa = S.sb; S.sb = t;
  };
  function show(w, h, y0, ys, gloss) {
    const u = pShow.u; gl.useProgram(pShow.p); gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.viewport(0, 0, w, h);
    bind(u.uW, 0, S.a[0]); bind(u.uD, 1, S.a[1]); bind(u.uH, 2, S.a[2]); bind(u.uP, 3, S.P);
    gl.uniform3fv(u.uKs, Kf); gl.uniform3fv(u.uSs, Sf); gl.uniform3fv(u.uTint, me.paper.tint); gl.uniform1f(u.uRelief, me.paper.relief * 2.6); gl.uniform1f(u.uKraft, me.paper.type === 2 ? 1 : .12);
    gl.uniform2f(u.uTex, 1 / S.w, 1 / S.h); gl.uniform2f(u.uPt, 1 / S.pw, 1 / S.ph); gl.uniform1f(u.uGloss, gloss); gl.uniform4f(u.uWin, 0, y0, 1, ys); full();
  }
  me.draw = function () { flush(); show(canvas.width, canvas.height, 0, 1, 1); };
  /* A dry copy at print size, with a blank margin of the same paper below. Returns a 2D canvas. */
  me.print = function (w, margin) {
    flush();
    const cw = canvas.width, chh = canvas.height, H = Math.round(w * me.ASP * (1 + margin));
    canvas.width = w; canvas.height = H; show(w, H, -margin, 1 + margin, 0);
    const c = document.createElement('canvas'); c.width = w; c.height = H; c.getContext('2d').drawImage(canvas, 0, 0);
    canvas.width = cw; canvas.height = chh; me.draw(); return c;
  };
  return me;
};
