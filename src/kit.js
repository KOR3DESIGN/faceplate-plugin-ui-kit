/*! faceplate-plugin-ui-kit 0.1.0 | MIT licence
 * Skinnable web components for audio plugin UIs. No build step, no dependencies.
 * See README.md for the API. Everything lives in this one module so it can be
 * dropped into a plugin's WebView resources as a single file.
 */
const clamp=(v,a=0,b=1)=>Math.min(b,Math.max(a,v));
const TAU=Math.PI*2, A0=.75*Math.PI, SW=1.5*Math.PI;
const reduce=typeof matchMedia!=='undefined'&&matchMedia('(prefers-reduced-motion: reduce)').matches;
const hexA=c=>{const n=parseInt(c.slice(1),16);return[(n>>16)&255,(n>>8)&255,n&255]};
const mix=(a,b,t)=>{const x=hexA(a),y=hexA(b);return'#'+x.map((v,i)=>Math.round(v+(y[i]-v)*t).toString(16).padStart(2,'0')).join('')};
const glc=c=>hexA(c).map(v=>v/255);
const cutHz=v=>20*Math.pow(1000,clamp(v));

/* ---------- shared state ---------- */
let P={}, ids=[];
const val={}, shown={}, vel={}, mods={};
const opt={skin:'studio',motion:reduce?'instant':'spring',idle:!reduce,mod:true,freeze:false};
let T=0, markerHz=null, root=null, adapter=null;
const listeners=new Set(), frameFns=new Set(), drawFns=new Set();
const emit=(k,id,v)=>{for(const f of listeners)f(k,id,v)};
const modOf=id=>(opt.mod&&mods[id]!=null)?mods[id]:-1;
function rr(g,x,y,w,h,r){r=Math.min(r,w/2,h/2);g.beginPath();g.moveTo(x+r,y);g.arcTo(x+w,y,x+w,y+h,r);g.arcTo(x+w,y+h,x,y+h,r);g.arcTo(x,y+h,x,y,r);g.arcTo(x,y,x+w,y,r);g.closePath()}
/* every user gesture goes through here: to the adapter (the plugin) and to listeners */
const host={
  begin(id){if(adapter&&adapter.begin)adapter.begin(id);emit('begin',id)},
  set(id,v){val[id]=clamp(v);if(adapter&&adapter.set)adapter.set(id,val[id]);emit('set',id,val[id])},
  end(id){if(adapter&&adapter.end)adapter.end(id);emit('end',id)}
};
const tap=(id,v)=>{host.begin(id);host.set(id,v);host.end(id)};

/* ---------- skins ---------- */
const SKINS={
  studio:{name:'Studio',mode:'line',acc:'#ff9f43',mod:'#4fd1ff',dim:'#3b4463',track:'#2a3046',body:'#3d4666',fg:'#e9ecf5',hot:'#ff5d5d',ok:'#7be495',well:'#131724',map:['#131724','#2b3a6b','#8a3f7a','#ff9f43','#fff1c9'],
    note:'Flat vector drawing on a 2D canvas. The baseline every other skin is measured against.'},
  machined:{name:'Machined 3D',mode:'line',led:true,knob:'gl3d',acc:'#ff6a3d',mod:'#7fd4ff',dim:'#3a3d44',track:'#0f1012',body:'#5b6069',fg:'#e6e6e6',hot:'#ff3b30',ok:'#9be36b',well:'#111214',map:['#111214','#1f3a2a','#6aa33f','#ff6a3d','#fff0e0'],
    note:'Each knob is ray-marched in a WebGL shader, lit and shadowed in real time. Move the pointer across a knob to shift the camera, and press to push it in.'},
  pixel:{name:'Pixel',mode:'pixel',acc:'#ffcd75',mod:'#41a6f6',dim:'#333c57',track:'#29366f',body:'#566c86',fg:'#f4f4f4',hot:'#ef7d57',ok:'#a7f070',well:'#10111c',map:['#10111c','#29366f','#3b5dc9','#41a6f6','#ffcd75','#f4f4f4'],
    note:'Drawn on a coarse pixel grid with dithered shading, a fixed palette and stepped motion.'},
  splat:{name:'Splat',mode:'blob',knob:'splat',acc:'#ffb86b',mod:'#5ee6ff',dim:'#2c2247',track:'#1a1430',body:'#b44cff',fg:'#efe9ff',hot:'#ff4fa3',ok:'#7af0c8',well:'#06050b',map:['#06050b','#3a1a6e','#b44cff','#ff4fa3','#ffb86b'],
    note:'Each knob is built from about 4,800 soft Gaussian points, layered back to front and lit so it reads as a solid object. They are generated in code, not captured from a scan. Grab one and it bursts apart, then settles.'},
  anime:{name:'Anime',mode:'line',knob:'anime',ink:true,acc:'#ff4f9a',mod:'#19b8ff',dim:'#e3b3cd',track:'#ffd3e6',body:'#ffd84a',fg:'#2a1f4e',hot:'#ff5b5b',ok:'#3ddc97',well:'#ffffff',map:['#ffffff','#ffd3e6','#ff8fc0','#ff4f9a','#7a2cff'],
    note:'Cel-shaded: flat colour, hard shadows, thick ink outlines and a sparkle riding the tip of each value. Fast moves throw speed lines.'},
  gothic:{name:'Gothic',mode:'line',knob:'goth',goth:true,acc:'#d21f3c',mod:'#b9b4d6',dim:'#3b2a2d',track:'#1a1213',body:'#2a2224',fg:'#d8cfc0',hot:'#ff3048',ok:'#8a7f76',well:'#070506',map:['#070506','#2a0d14','#5a1038','#d21f3c','#e8a23a','#f6e7c8'],
    note:'Iron, bone and blood red. Each knob is a rose window: stained-glass panes light up around a turning dagger and an ember that flickers like candlelight. Pill sliders are leaded lancet windows, the meter stacks diamonds and the spectrum grows spires.'}
};

/* ---------- WebGL: ray-marched knob + Gaussian point cloud ---------- */
const VS3='attribute vec2 aP;void main(){gl_Position=vec4(aP,0.,1.);}';
const FS3=`precision highp float;
uniform vec2 uRes,uTilt;uniform float uAng,uVal,uMod,uTime,uHover,uPress,uIdle;uniform vec3 uAcc,uModC;
const float PI=3.14159265;
float knob(vec3 p){float h=.2;p.y-=h+.02-uPress*.035;float a=atan(p.z,p.x);
  float r=.6+.007*cos(a*40.)*smoothstep(.12,.02,p.y);
  vec2 d=vec2(length(p.xz)-r+.045,abs(p.y)-h+.045);
  return min(max(d.x,d.y),0.)+length(max(d,0.))-.045;}
float map(vec3 p){return min(p.y,knob(p));}
vec3 nrm(vec3 p){vec2 e=vec2(.0015,0.);return normalize(vec3(map(p+e.xyy)-map(p-e.xyy),map(p+e.yxy)-map(p-e.yxy),map(p+e.yyx)-map(p-e.yyx)));}
float shadow(vec3 ro,vec3 rd){float res=1.,t=.03;for(int i=0;i<22;i++){float h=map(ro+rd*t);res=min(res,7.*h/t);t+=clamp(h,.015,.16);if(h<.0006||t>2.4)break;}return clamp(res,0.,1.);}
void main(){
  vec2 uv=(gl_FragCoord.xy-.5*uRes)/uRes.y;
  vec3 ta=vec3(0.,.1,.04);
  vec3 ro=vec3(uTilt.x*.9,3.7,1.2+uTilt.y*.9);
  vec3 f=normalize(ta-ro),r=normalize(cross(f,vec3(0.,0.,-1.))),u=cross(r,f);
  vec3 rd=normalize(f*1.72+r*uv.x+u*uv.y);
  float t=0.;bool hit=false;
  for(int i=0;i<70;i++){float d=map(ro+rd*t);if(d<.0008){hit=true;break;}t+=d;if(t>9.)break;}
  vec3 col=vec3(0.);float al=0.;
  if(hit){
    vec3 p=ro+rd*t,n=nrm(p);
    vec3 l=normalize(vec3(-.55+.4*sin(uTime*.6)*uIdle,1.,-.6+.25*cos(uTime*.6)*uIdle));
    float dif=max(dot(n,l),0.),sh=shadow(p+n*.012,l);
    vec3 hv=normalize(l-rd);float spec=pow(max(dot(n,hv),0.),42.);
    if(p.y<.004){
      float rr=length(p.xz),a=atan(p.x,-p.z),nv=(a+.75*PI)/(1.5*PI);
      col=vec3(.118,.122,.136)*(.3+.82*dif*sh);
      col*=mix(.5,1.,smoothstep(.6,.8,rr));
      float band=smoothstep(.75,.77,rr)*(1.-smoothstep(.87,.89,rr));
      float inr=step(0.,nv)*step(nv,1.);
      float fr=fract(nv*31.),seg=smoothstep(.14,.24,fr)*(1.-smoothstep(.76,.86,fr));
      float si=floor(nv*31.)/30.,lit=step(si,uVal+.0005);
      vec3 led=mix(vec3(.045,.047,.055),uAcc*(1.25+.25*uHover),lit);
      if(uMod>=0.&&abs(si-floor(uMod*30.+.5)/30.)<.01)led=uModC*1.3;
      col=mix(col,led,band*inr*seg);
      float glow=inr*lit*exp(-abs(rr-.82)*14.)*.16;col+=uAcc*glow;
      al=1.-smoothstep(.96,1.1,rr);
    }else{
      float top=smoothstep(.75,.97,n.y),a=atan(p.z,p.x);
      float con=pow(abs(cos(a-.9+uTilt.x*.7)),9.)*.5+pow(abs(sin(a+.5-uTilt.y*.6)),22.)*.22;
      col=vec3(.3,.31,.34)*(.22+.85*dif)+spec*.55;
      col+=top*con*.34;
      col+=pow(1.-max(dot(n,-rd),0.),3.)*.14;
      vec2 d=vec2(sin(uAng),-cos(uAng));float along=dot(p.xz,d),across=dot(p.xz,vec2(cos(uAng),sin(uAng)));
      float ptr=top*(1.-smoothstep(.026,.04,abs(across)))*smoothstep(.2,.23,along)*(1.-smoothstep(.5,.53,along));
      col=mix(col,uAcc*1.25,ptr);
      col*=1.+uHover*.14;al=1.;
    }
  }
  col=clamp(col,0.,1.);
  gl_FragColor=vec4(col*al,al);
}`;
const VSS=`attribute vec3 aPos;attribute vec3 aCol;attribute vec4 aMisc;
uniform float uAng,uVal,uMod,uTime,uScat,uIdle,uPx,uHover;uniform vec2 uTilt;uniform vec3 uAcc,uModC;
varying vec4 vCol;varying vec3 vShape;varying float vOp;
void main(){
  vec3 p=aPos;float kind=aMisc.y,sd=aMisc.w;
  vec3 col=aCol;float a=.95,op=.92;
  if(kind<1.5){float c=cos(uAng),s=sin(uAng);p.xz=vec2(c*p.x-s*p.z,s*p.x+c*p.z);
    if(kind<.5){
      bool top=aPos.y>.41;
      vec3 n=top?vec3(0.,1.,0.):normalize(vec3(p.x,0.,p.z));
      float dif=clamp(dot(n,normalize(vec3(-.55,.8,.35))),0.,1.);
      col*=.3+.85*dif;
      if(top){float an=atan(p.z,p.x);col+=vec3(.28,.24,.32)*pow(abs(cos(an-.9+uTilt.x*.7)),10.);}
      col*=1.+uHover*.18;
    }else{a=1.;op=1.;}
  }
  vec3 nz=vec3(sin(sd*91.7+uTime*1.3),sin(sd*47.3+uTime*1.7),sin(sd*13.1+uTime*1.1));
  p+=nz*(.008*uIdle+uScat*.34*fract(sd*7.13));
  if(kind>1.5&&kind<2.5){float lit=step(aMisc.z,uVal+.001);col=mix(vec3(.2,.15,.4),uAcc*1.1,lit);a=mix(.8,.95,lit);op=mix(.85,.3,lit);
    if(uMod>=0.&&abs(aMisc.z-uMod)<.028){col=uModC;a=1.;op=.2;}}
  if(kind>2.5){a=.22;op=0.;}
  float sx=p.x+uTilt.x*p.y*.7;
  float sy=-p.z*.86+p.y*(.5-uTilt.y*.45);
  gl_Position=vec4(sx*1.02,sy*1.02-.14,0.,1.);
  gl_PointSize=aMisc.x*uPx*(1.+uScat*.9);
  float ra=sd*6.283+uTime*.25*uIdle;
  vShape=vec3(cos(ra),sin(ra),1.+1.8*fract(sd*3.7));
  vCol=vec4(col,a);vOp=op;
}`;
const FSS=`precision mediump float;varying vec4 vCol;varying vec3 vShape;varying float vOp;
void main(){vec2 q=gl_PointCoord*2.-1.;q=vec2(vShape.x*q.x-vShape.y*q.y,vShape.y*q.x+vShape.x*q.y);q.y*=vShape.z;
  float g=exp(-dot(q,q)*4.5)*vCol.a;gl_FragColor=vec4(vCol.rgb*g,g*vOp);}`;

function buildSplats(){
  /* draw order is back to front: dust, value ring, side wall, top face, rim, pointer */
  const a=[],R=Math.random,L=(x,y,t)=>x+(y-x)*t,J=()=>(R()-.5)*.14;
  const add=(x,y,z,r,g,b,s,kind,t)=>a.push(x,y,z,r,g,b,s,kind,t,R());
  for(let i=0;i<200;i++){const th=R()*TAU,r=.3+R()*.72;add(Math.cos(th)*r,(R()-.3)*.3,Math.sin(th)*r,.34,.28,.7,3+R()*3,3,0)}
  for(let i=0;i<700;i++){const t=R(),an=(-.75+1.5*t)*Math.PI,r=.82+(R()-.5)*.05;add(Math.sin(an)*r,(R()-.5)*.03,-Math.cos(an)*r,1,.8,.4,4+R()*3,2,t)}
  for(let i=0;i<1800;i++){const th=R()*TAU,y=R()*.4,r=.57+.014*Math.cos(th*18),c=(.55+.45*y/.4)*(.72+.28*Math.cos(th*24)),j=J();add(Math.cos(th)*r,y,Math.sin(th)*r,(.6+j)*c,(.22+j)*c,(.95+j)*c,5+R()*3,0,0)}
  for(let i=0;i<1600;i++){const rr=Math.sqrt(R())*.55,th=R()*TAU,k=rr/.55,c=.86+.14*Math.cos(rr*70),j=J();add(Math.cos(th)*rr,.42,Math.sin(th)*rr,(L(.72,.9,k)+j)*c,(L(.66,.3,k)+j)*c,(L(1,.82,k)+j)*c,5+R()*4,0,0)}
  for(let i=0;i<300;i++){const th=R()*TAU;add(Math.cos(th)*.56,.42,Math.sin(th)*.56,1,.72,.95,3+R()*2,0,0)}
  for(let i=0;i<220;i++){const s=.12+R()*.4;add((R()-.5)*.05,.45,-s,1,.96,.82,4+R()*2.5,1,0)}
  return new Float32Array(a);
}
const G=(()=>{
  try{
    const c=document.createElement('canvas');
    const gl=c.getContext('webgl',{alpha:true,premultipliedAlpha:true,antialias:false});
    if(!gl)return null;
    const sh=(type,src)=>{const s=gl.createShader(type);gl.shaderSource(s,src);gl.compileShader(s);if(!gl.getShaderParameter(s,gl.COMPILE_STATUS)){console.error(gl.getShaderInfoLog(s));return null}return s};
    const prog=(vs,fs)=>{const a=sh(gl.VERTEX_SHADER,vs),b=sh(gl.FRAGMENT_SHADER,fs);if(!a||!b)return null;const p=gl.createProgram();gl.attachShader(p,a);gl.attachShader(p,b);gl.linkProgram(p);
      if(!gl.getProgramParameter(p,gl.LINK_STATUS)){console.error(gl.getProgramInfoLog(p));return null}
      const u={},n=gl.getProgramParameter(p,gl.ACTIVE_UNIFORMS);for(let i=0;i<n;i++){const inf=gl.getActiveUniform(p,i);u[inf.name]=gl.getUniformLocation(p,inf.name)}return{p,u}};
    const p3=prog(VS3,FS3),ps=prog(VSS,FSS);if(!p3||!ps)return null;
    const quad=gl.createBuffer();gl.bindBuffer(gl.ARRAY_BUFFER,quad);gl.bufferData(gl.ARRAY_BUFFER,new Float32Array([-1,-1,1,-1,-1,1,1,1]),gl.STATIC_DRAW);
    const sd=buildSplats(),sbuf=gl.createBuffer();gl.bindBuffer(gl.ARRAY_BUFFER,sbuf);gl.bufferData(gl.ARRAY_BUFFER,sd,gl.STATIC_DRAW);
    const count=sd.length/10;let cur=null;
    function use(kind){
      if(cur===kind)return;cur=kind;
      if(kind==='3d'){gl.useProgram(p3.p);gl.bindBuffer(gl.ARRAY_BUFFER,quad);const l=gl.getAttribLocation(p3.p,'aP');gl.enableVertexAttribArray(l);gl.vertexAttribPointer(l,2,gl.FLOAT,false,0,0);gl.disable(gl.BLEND)}
      else{gl.useProgram(ps.p);gl.bindBuffer(gl.ARRAY_BUFFER,sbuf);[['aPos',3,0],['aCol',3,12],['aMisc',4,24]].forEach(([n,s,o])=>{const l=gl.getAttribLocation(ps.p,n);if(l<0)return;gl.enableVertexAttribArray(l);gl.vertexAttribPointer(l,s,gl.FLOAT,false,40,o)});gl.enable(gl.BLEND);gl.blendFunc(gl.ONE,gl.ONE_MINUS_SRC_ALPHA)}
    }
    return{canvas:c,render(kind,px,U){
      if(c.width!==px||c.height!==px){c.width=px;c.height=px}
      gl.viewport(0,0,px,px);gl.clearColor(0,0,0,0);gl.clear(gl.COLOR_BUFFER_BIT);use(kind);
      const u=(kind==='3d'?p3:ps).u;
      gl.uniform2f(u.uRes,px,px);gl.uniform2f(u.uTilt,U.tx,U.ty);
      gl.uniform1f(u.uAng,U.ang);gl.uniform1f(u.uVal,U.val);gl.uniform1f(u.uMod,U.mod);gl.uniform1f(u.uTime,U.time);
      gl.uniform1f(u.uHover,U.hover);gl.uniform1f(u.uPress,U.press);gl.uniform1f(u.uIdle,U.idle);gl.uniform1f(u.uScat,U.scat);gl.uniform1f(u.uPx,px/100);
      gl.uniform3fv(u.uAcc,U.acc);gl.uniform3fv(u.uModC,U.modc);
      if(kind==='3d')gl.drawArrays(gl.TRIANGLE_STRIP,0,4);else gl.drawArrays(gl.POINTS,0,count);
      return c;
    }};
  }catch(e){console.error(e);return null}
})();

/* ---------- soft sprite for the splat skin's 2D views ---------- */
const sprites={};
function sprite(col){
  if(sprites[col])return sprites[col];
  const c=document.createElement('canvas');c.width=c.height=64;const g=c.getContext('2d');
  const gr=g.createRadialGradient(32,32,0,32,32,32);gr.addColorStop(0,col+'ff');gr.addColorStop(.3,col+'70');gr.addColorStop(1,col+'00');
  g.fillStyle=gr;g.fillRect(0,0,64,64);return sprites[col]=c;
}
function blob(g,x,y,r,col,a){g.globalAlpha=a;g.drawImage(sprite(col),x-r,y-r,r*2,r*2);g.globalAlpha=1}

/* ---------- components ---------- */
const comps=[];
class Base extends HTMLElement{
  connectedCallback(){if(this.cv)return;this.cv=document.createElement('canvas');this.append(this.cv);this.ctx=this.cv.getContext('2d');this.px=3;comps.push(this);this.init&&this.init()}
  size(){const w=this.clientWidth,h=this.clientHeight,d=Math.min(window.devicePixelRatio||1,2),W=Math.round(w*d),H=Math.round(h*d);
    if(this.cv.width!==W||this.cv.height!==H){this.cv.width=W;this.cv.height=H}this.w=w;this.h=h;this.d=d;return w>4&&h>4}
  begin(S){const c=this.ctx;c.setTransform(1,0,0,1,0,0);c.clearRect(0,0,this.cv.width,this.cv.height);
    if(S.mode==='pixel'){const lw=Math.max(4,Math.round(this.w/this.px)),lh=Math.max(4,Math.round(this.h/this.px));
      const lo=this.lo||(this.lo=document.createElement('canvas'));if(lo.width!==lw||lo.height!==lh){lo.width=lw;lo.height=lh}
      const g=lo.getContext('2d');g.clearRect(0,0,lw,lh);return[g,lw,lh]}
    c.setTransform(this.d,0,0,this.d,0,0);return[c,this.w,this.h]}
  end(S){if(S.mode==='pixel'){const c=this.ctx;c.imageSmoothingEnabled=false;c.drawImage(this.lo,0,0,this.cv.width,this.cv.height)}}
}

function slider(el,id){
  el.tabIndex=0;el.setAttribute('role','slider');el.setAttribute('aria-label',P[id].label);
  el.setAttribute('aria-valuemin','0');el.setAttribute('aria-valuemax','1');
  let last=null,raw=0;el.tx=0;el.ty=0;el.over=0;
  el.addEventListener('pointerdown',e=>{el.setPointerCapture(e.pointerId);last=e.clientY;raw=val[id];el.pressed=true;host.begin(id);el.focus({preventScroll:true});e.preventDefault()});
  el.addEventListener('pointermove',e=>{
    const r=el.getBoundingClientRect();el.tx=clamp((e.clientX-r.left)/r.width*2-1,-1,1);el.ty=clamp((e.clientY-r.top)/r.height*2-1,-1,1);
    if(last===null)return;const dy=last-e.clientY;last=e.clientY;
    raw=clamp(raw+dy/(e.shiftKey?900:(el.dragRange?el.dragRange():170)),-.6,1.6);el.over=raw-clamp(raw);
    host.set(id,raw);
  });
  const up=()=>{if(last===null)return;last=null;el.pressed=false;el.over=0;host.end(id)};
  el.addEventListener('pointerup',up);el.addEventListener('pointercancel',up);
  el.addEventListener('pointerenter',()=>{el.hov=true});
  el.addEventListener('pointerleave',()=>{el.hov=false;el.tx=0;el.ty=0});
  el.addEventListener('dblclick',()=>tap(id,P[id].def));
  el.addEventListener('wheel',e=>{if(document.activeElement!==el)return;e.preventDefault();tap(id,val[id]-Math.sign(e.deltaY)*.02)},{passive:false});
  el.addEventListener('keydown',e=>{const st=e.shiftKey?.005:.02;let d=0;
    if(e.key==='ArrowUp'||e.key==='ArrowRight')d=st;else if(e.key==='ArrowDown'||e.key==='ArrowLeft')d=-st;
    else if(e.key==='Home'){tap(id,0);e.preventDefault();return}else if(e.key==='End'){tap(id,1);e.preventDefault();return}
    if(d){tap(id,val[id]+d);e.preventDefault()}});
}

class Knob extends Base{
  init(){this.id=this.getAttribute('param');slider(this,this.id);this.tiltX=0;this.tiltY=0;this.hv=0;this.pr=0;this.sc=0}
  draw(t,dt,S){
    if(!this.size())return;
    const e=1-Math.exp(-dt*10),id=this.id;
    this.hv+=((this.hov?1:0)-this.hv)*e;this.pr+=((this.pressed?1:0)-this.pr)*(1-Math.exp(-dt*18));
    this.tiltX+=(this.tx-this.tiltX)*e;this.tiltY+=(this.ty-this.tiltY)*e;
    this.sc+=((this.pressed?.38:0)+Math.min(.5,Math.abs(vel[id])*.22)-this.sc)*(1-Math.exp(-dt*7));
    const v=shown[id],m=modOf(id);
    const kind=S.knob==='gl3d'?'3d':S.knob==='splat'?'splat':null;
    if(kind&&G){
      const px=Math.max(8,Math.round(Math.min(this.w,this.h)*this.d));
      const img=G.render(kind,px,{ang:(-.75+1.5*v)*Math.PI,val:v,mod:m,time:t,hover:this.hv,press:this.pr,idle:opt.idle?1:0,scat:this.sc,tx:this.tiltX,ty:this.tiltY,acc:glc(S.acc),modc:glc(S.mod)});
      const c=this.ctx;c.setTransform(1,0,0,1,0,0);c.clearRect(0,0,this.cv.width,this.cv.height);
      c.drawImage(img,Math.round((this.cv.width-px)/2),Math.round((this.cv.height-px)/2));return;
    }
    const[g,w,h]=this.begin(S);
    if(S.mode==='pixel')this.pixel(g,w,h,v,m,S,t);else if(S.knob==='anime')this.anime(g,w,h,v,m,S,t);else if(S.knob==='goth')this.goth(g,w,h,v,m,S,t);else this.vector(g,w,h,v,m,S,t);
    this.end(S);
  }
  vector(g,w,h,v,m,S,t){
    const cx=w/2,cy=h/2,R=Math.min(w,h)/2,a=A0+clamp(v,-.03,1.03)*SW;
    g.lineCap='round';g.lineWidth=R*.07;g.strokeStyle=S.track;g.beginPath();g.arc(cx,cy,R*.8,A0,A0+SW);g.stroke();
    const pulse=opt.idle?.5+.5*Math.sin(t*2.2+cx):.3;
    g.strokeStyle=S.acc;g.shadowColor=S.acc;g.shadowBlur=R*(.1+.14*pulse+.1*this.hv);g.beginPath();g.arc(cx,cy,R*.8,A0,Math.max(A0+.001,a));g.stroke();g.shadowBlur=0;
    if(m>=0){const am=A0+m*SW;g.strokeStyle=S.mod;g.lineWidth=R*.035;g.beginPath();g.arc(cx,cy,R*.93,Math.min(a,am),Math.max(a,am)+.001);g.stroke();
      g.fillStyle=S.mod;g.beginPath();g.arc(cx+Math.cos(am)*R*.93,cy+Math.sin(am)*R*.93,R*.045,0,TAU);g.fill()}
    const br=R*.58*(1-.04*this.pr);
    const gr=g.createRadialGradient(cx-br*.35,cy-br*.45,br*.1,cx,cy,br);
    gr.addColorStop(0,mix(S.body,'#ffffff',.22+.12*this.hv));gr.addColorStop(1,mix(S.body,'#000000',.35));
    g.fillStyle=gr;g.beginPath();g.arc(cx,cy,br,0,TAU);g.fill();
    g.lineWidth=1;g.strokeStyle=mix(S.body,'#ffffff',.25);g.stroke();
    g.strokeStyle=S.fg;g.lineWidth=R*.06;g.beginPath();g.moveTo(cx+Math.cos(a)*br*.3,cy+Math.sin(a)*br*.3);g.lineTo(cx+Math.cos(a)*br*.82,cy+Math.sin(a)*br*.82);g.stroke();
  }
  anime(g,w,h,v,m,S,t){
    const cx=w/2,cy=h/2,R=Math.min(w,h)/2,a=A0+clamp(v,-.03,1.03)*SW,ink=S.fg,lw=Math.max(2,R*.045),sp=Math.min(1,Math.abs(vel[this.id])*.5);
    const arc=(r,a0,a1)=>{g.beginPath();g.arc(cx,cy,r,a0,a1);g.stroke()};
    g.lineCap='round';g.lineJoin='round';
    g.strokeStyle=ink;g.lineWidth=R*.15+lw*2;arc(R*.8,A0,A0+SW);
    g.strokeStyle=S.track;g.lineWidth=R*.15;arc(R*.8,A0,A0+SW);
    g.strokeStyle=S.acc;arc(R*.8,A0,Math.max(A0+.001,a));
    g.strokeStyle='#ffffff';g.globalAlpha=.6;g.lineWidth=R*.03;if(a-A0>.2)arc(R*.835,A0+.08,a-.08);g.globalAlpha=1;
    if(sp>.04){g.strokeStyle=ink;g.lineWidth=lw*.6;g.globalAlpha=sp;for(let i=0;i<12;i++){const an=i/12*TAU+t*4;g.beginPath();g.moveTo(cx+Math.cos(an)*R*.58,cy+Math.sin(an)*R*.58);g.lineTo(cx+Math.cos(an)*R*.68,cy+Math.sin(an)*R*.68);g.stroke()}g.globalAlpha=1}
    const br=R*.52*(1-.07*this.pr+.04*this.hv);
    g.save();g.beginPath();g.arc(cx,cy,br,0,TAU);g.clip();
    g.fillStyle=mix(S.body,'#ff5a1f',.5);g.fillRect(cx-br,cy-br,br*2,br*2);
    g.fillStyle=S.body;g.beginPath();g.arc(cx-br*.16,cy-br*.2,br*.96,0,TAU);g.fill();
    g.fillStyle='#ffffff';g.beginPath();g.ellipse(cx-br*.38,cy-br*.45,br*.26,br*.12,-.7,0,TAU);g.fill();
    g.beginPath();g.arc(cx-br*.62,cy-br*.12,br*.06,0,TAU);g.fill();
    g.restore();
    g.strokeStyle=ink;g.lineWidth=lw*1.3;g.beginPath();g.arc(cx,cy,br,0,TAU);g.stroke();
    g.lineWidth=R*.085;g.beginPath();g.moveTo(cx+Math.cos(a)*br*.15,cy+Math.sin(a)*br*.15);g.lineTo(cx+Math.cos(a)*br*.72,cy+Math.sin(a)*br*.72);g.stroke();
    if(m>=0){const am=A0+m*SW;g.fillStyle=S.mod;g.lineWidth=lw;g.beginPath();g.arc(cx+Math.cos(am)*R*.8,cy+Math.sin(am)*R*.8,R*.075,0,TAU);g.fill();g.stroke()}
    const sr=R*.12*(1+(opt.idle?.25*Math.sin(t*5+cx):0)+.5*this.pr),sx=cx+Math.cos(a)*R*.8,sy=cy+Math.sin(a)*R*.8,ro=opt.idle?t*.8:0;
    g.beginPath();for(let i=0;i<8;i++){const q=i%2?sr*.38:sr,an=ro+i*TAU/8,X=sx+Math.cos(an)*q,Y=sy+Math.sin(an)*q;i?g.lineTo(X,Y):g.moveTo(X,Y)}g.closePath();
    g.fillStyle='#ffffff';g.fill();g.lineWidth=lw*.8;g.strokeStyle=ink;g.stroke();
  }
  goth(g,w,h,v,m,S,t){
    const cx=w/2,cy=h/2,R=Math.min(w,h)/2,a=A0+clamp(v,-.03,1.03)*SW;
    const fl=opt.idle?(.78+.14*Math.sin(t*7.3+cx)+.08*Math.sin(t*13.1+cx*2)):.88;
    const pt=(an,r)=>[cx+Math.cos(an)*r,cy+Math.sin(an)*r],glass=['#d21f3c','#e8a23a','#7b2fa8'];
    const N=18,ri=R*.7,ro=R*.9;
    for(let i=0;i<N;i++){const t0=i/N,a0=A0+t0*SW+.012,a1=A0+(i+1)/N*SW-.012,lit=clamp((v-t0)*N);
      g.beginPath();g.arc(cx,cy,ro,a0,a1);g.arc(cx,cy,ri,a1,a0,true);g.closePath();g.fillStyle='#140b10';g.fill();
      if(lit>0){g.globalAlpha=lit*fl;g.fillStyle=glass[i%3];g.shadowColor=glass[i%3];g.shadowBlur=R*.12;g.fill();g.shadowBlur=0;g.globalAlpha=1}
      g.strokeStyle='#050304';g.lineWidth=1.5;g.stroke()}
    for(let i=0;i<=N;i++){const an=A0+i/N*SW,p0=pt(an-.035,ro),p1=pt(an,R*(i%3?.96:1)),p2=pt(an+.035,ro);
      g.beginPath();g.moveTo(p0[0],p0[1]);g.lineTo(p1[0],p1[1]);g.lineTo(p2[0],p2[1]);g.closePath();g.fillStyle=i/N<=v+.001?S.fg:S.dim;g.fill()}
    if(m>=0){const am=A0+m*SW,p0=pt(am,ri),p1=pt(am,ro);g.strokeStyle=S.mod;g.lineWidth=2.5;g.beginPath();g.moveTo(p0[0],p0[1]);g.lineTo(p1[0],p1[1]);g.stroke()}
    const br=R*.62*(1-.03*this.pr);
    const gr=g.createRadialGradient(cx,cy,br*.1,cx,cy,br);gr.addColorStop(0,mix(S.body,'#ffffff',.1));gr.addColorStop(1,'#050304');
    g.fillStyle=gr;g.beginPath();g.arc(cx,cy,br,0,TAU);g.fill();g.strokeStyle=mix(S.body,S.fg,.45);g.lineWidth=1.5;g.stroke();
    g.save();g.translate(cx,cy);g.rotate(opt.idle?-t*.15:0);g.strokeStyle=mix(S.body,S.fg,.25);g.lineWidth=1;
    for(let i=0;i<12;i++){g.rotate(TAU/12);g.beginPath();g.arc(br*.8,0,br*.11,0,TAU);g.stroke()}
    g.restore();
    g.save();g.translate(cx,cy);g.rotate(a);g.strokeStyle=mix(S.body,S.fg,.42+.25*this.hv);g.lineWidth=1;g.fillStyle=S.acc;
    for(let i=0;i<8;i++){g.rotate(TAU/8);g.beginPath();g.moveTo(br*.22,0);g.quadraticCurveTo(br*.44,br*.2,br*.66,0);g.quadraticCurveTo(br*.44,-br*.2,br*.22,0);g.globalAlpha=.14;g.fill();g.globalAlpha=1;g.stroke()}
    g.fillStyle=S.fg;g.beginPath();g.moveTo(br*.98,0);g.lineTo(br*.42,br*.07);g.lineTo(br*.42,-br*.07);g.closePath();g.fill();
    g.fillRect(br*.36,-br*.16,br*.06,br*.32);g.fillRect(br*.2,-br*.035,br*.18,br*.07);
    g.restore();
    const gg=g.createRadialGradient(cx-br*.06,cy-br*.07,0,cx,cy,br*.22);gg.addColorStop(0,'#ffd0d0');gg.addColorStop(.35,S.acc);gg.addColorStop(1,'#3a0610');
    g.fillStyle=gg;g.shadowColor=S.acc;g.shadowBlur=R*(.16+.3*this.pr+.12*this.hv)*fl;g.beginPath();g.arc(cx,cy,br*.2,0,TAU);g.fill();g.shadowBlur=0;
    g.strokeStyle=S.fg;g.lineWidth=1;g.stroke();
  }
  pixel(g,w,h,v,m,S,t){
    const N=Math.min(w,h),cx=(w-1)/2,cy=(h-1)/2,R=N/2,rb=R*.56,tq=Math.floor(t*8),big=N>=34?2:1,o=(big-1)/2;
    const body=this.hov?mix(S.body,'#ffffff',.14):S.body,light=mix(body,'#ffffff',.45),dark=mix(body,'#000000',.45),out=mix(body,'#000000',.78);
    const nd=21,dot=(tt,col)=>{const a=A0+tt*SW;g.fillStyle=col;g.fillRect(Math.round(cx+Math.cos(a)*R*.86-o),Math.round(cy+Math.sin(a)*R*.86-o),big,big)};
    for(let i=0;i<nd;i++){const tt=i/(nd-1);dot(tt,tt<=v+.02?S.acc:S.dim)}
    if(m>=0)dot(Math.round(clamp(m)*(nd-1))/(nd-1),(opt.idle&&tq%2)?S.fg:S.mod);
    const oy=this.pressed?1:0;
    for(let y=0;y<h;y++)for(let x=0;x<w;x++){
      const dx=x-cx,dy=y-cy-oy,r=Math.hypot(dx,dy);if(r>rb)continue;
      const hl=(-dx-dy)/rb,ch=(x+y)&1;let c=body;
      if(r>rb-1.3)c=out;else if(hl>.7||(hl>.35&&ch))c=light;else if(hl<-.7||(hl<-.35&&ch))c=dark;
      g.fillStyle=c;g.fillRect(x,y,1,1);
    }
    const aq=A0+Math.round(clamp(v)*32)/32*SW;g.fillStyle=S.fg;
    for(let s=rb*.25;s<rb*.8;s+=.5)g.fillRect(Math.round(cx+Math.cos(aq)*s-o),Math.round(cy+oy+Math.sin(aq)*s-o),big,big);
    if(opt.idle&&tq%14<2){g.fillStyle='#ffffff';const sx=Math.round(cx-rb*.42),sy=Math.round(cy-rb*.42+oy);g.fillRect(sx,sy,1,1);if(tq%14===0){g.fillRect(sx-1,sy,3,1);g.fillRect(sx,sy-1,1,3)}}
  }
}

class Fader extends Base{
  init(){this.id=this.getAttribute('param');slider(this,this.id);this.dragRange=()=>Math.max(60,this.clientHeight-28)}
  draw(t,dt,S){
    if(!this.size())return;const[g,w,h]=this.begin(S),v=clamp(shown[this.id],-.03,1.03);
    if(S.mode==='pixel'){
      const pad=3,cx=Math.floor(w/2),y=Math.round(h-pad-clamp(v)*(h-2*pad));
      g.fillStyle=S.dim;g.fillRect(cx-1,pad,2,h-2*pad);g.fillStyle=S.acc;g.fillRect(cx-1,y,2,h-pad-y);
      for(let i=0;i<=4;i++){g.fillStyle=S.dim;g.fillRect(cx-6,Math.round(pad+i*(h-2*pad)/4),2,1)}
      const oy=this.pressed?1:0,b=this.hov?mix(S.body,'#ffffff',.14):S.body;
      g.fillStyle=mix(b,'#000000',.78);g.fillRect(cx-5,y-3+oy,10,6);g.fillStyle=b;g.fillRect(cx-4,y-2+oy,8,4);
      g.fillStyle=mix(b,'#ffffff',.45);g.fillRect(cx-4,y-2+oy,8,1);g.fillStyle=S.fg;g.fillRect(cx-3,y+oy,6,1);
    }else if(S.mode==='blob'){
      const pad=14,cx=w/2,y=h-pad-v*(h-2*pad);g.globalCompositeOperation='lighter';
      for(let i=0;i<=16;i++){const yy=h-pad-i/16*(h-2*pad),lit=i/16<=v;blob(g,cx+Math.sin(t*1.3+i)*(opt.idle?1.2:0),yy,lit?9:6,lit?S.body:S.dim,lit?.6:.8)}
      blob(g,cx,y,15+(this.hov?3:0)+(this.pressed?4:0),S.acc,.95);blob(g,cx,y,7,S.fg,.9);g.globalCompositeOperation='source-over';
    }else{
      const pad=14,cx=w/2,y=h-pad-v*(h-2*pad);
      g.lineCap='round';g.lineWidth=6;g.strokeStyle=S.track;g.beginPath();g.moveTo(cx,pad);g.lineTo(cx,h-pad);g.stroke();
      g.strokeStyle=S.acc;g.shadowColor=S.acc;g.shadowBlur=S.led?0:6;g.lineWidth=S.led?2:6;g.beginPath();g.moveTo(cx,h-pad);g.lineTo(cx,y);g.stroke();g.shadowBlur=0;
      const cw=30,ch=16,x0=cx-cw/2,y0=y-ch/2+(this.pressed?1:0);
      const gr=g.createLinearGradient(0,y0,0,y0+ch);gr.addColorStop(0,mix(S.body,'#ffffff',.25+(this.hov?.12:0)));gr.addColorStop(1,mix(S.body,'#000000',.35));
      g.fillStyle=gr;g.beginPath();rr(g,x0,y0,cw,ch,(S.led||S.goth)?2:5);g.fill();if(S.ink){g.strokeStyle=S.fg;g.lineWidth=2;g.stroke()}
      g.fillStyle=S.led?S.acc:S.fg;g.fillRect(x0+5,y0+ch/2-1,cw-10,2);
    }
    this.end(S);
  }
}

class XY extends Base{
  init(){
    this.xp=this.getAttribute('x');this.yp=this.getAttribute('y');this.tabIndex=0;this.setAttribute('role','group');this.setAttribute('aria-label','XY pad. Arrow keys adjust.');
    this.trail=[];let drag=false;
    const set=e=>{const r=this.getBoundingClientRect();host.set(this.xp,(e.clientX-r.left)/r.width);host.set(this.yp,1-(e.clientY-r.top)/r.height)};
    this.addEventListener('pointerdown',e=>{this.setPointerCapture(e.pointerId);drag=true;this.pressed=true;host.begin(this.xp);host.begin(this.yp);set(e);e.preventDefault()});
    this.addEventListener('pointermove',e=>{if(drag)set(e)});
    const up=()=>{if(!drag)return;drag=false;this.pressed=false;host.end(this.xp);host.end(this.yp)};
    this.addEventListener('pointerup',up);this.addEventListener('pointercancel',up);
    this.addEventListener('keydown',e=>{const k={ArrowLeft:[this.xp,-.02],ArrowRight:[this.xp,.02],ArrowUp:[this.yp,.02],ArrowDown:[this.yp,-.02]}[e.key];if(k){tap(k[0],val[k[0]]+k[1]);e.preventDefault()}});
  }
  draw(t,dt,S){
    if(!this.size())return;const[g,w,h]=this.begin(S);
    const x=clamp(shown[this.xp])*(w-1),y=(1-clamp(shown[this.yp]))*(h-1),mvx=modOf(this.xp),mx=clamp(mvx)*(w-1),showMod=mvx>=0;
    this.trail.push([shown[this.xp],shown[this.yp]]);if(this.trail.length>18)this.trail.shift();
    g.fillStyle=S.well;g.fillRect(0,0,w,h);
    if(S.mode==='pixel'){
      g.fillStyle=S.dim;for(let yy=2;yy<h;yy+=5)for(let xx=2;xx<w;xx+=5)g.fillRect(xx,yy,1,1);
      const X=Math.round(x),Y=Math.round(y);g.fillStyle=S.track;g.fillRect(X,0,1,h);g.fillRect(0,Y,w,1);
      this.trail.forEach((p,i)=>{if(i%3)return;g.fillStyle=S.dim;g.fillRect(Math.round(clamp(p[0])*(w-1)),Math.round((1-clamp(p[1]))*(h-1)),1,1)});
      if(showMod){g.fillStyle=S.mod;g.fillRect(Math.round(mx)-1,Y-1,2,2)}
      g.fillStyle=mix(S.acc,'#000000',.7);g.fillRect(X-3,Y-3,6,6);g.fillStyle=S.acc;g.fillRect(X-2,Y-2,4,4);g.fillStyle=S.fg;g.fillRect(X-2,Y-2,2,1);
    }else if(S.mode==='blob'){
      g.globalCompositeOperation='lighter';
      this.trail.forEach((p,i)=>blob(g,clamp(p[0])*w,(1-clamp(p[1]))*h,10+i,S.body,.05+i*.02));
      for(let i=0;i<14;i++){const a=i*2.4+t*(opt.idle?.8:0),r=16+8*Math.sin(i*1.7+t*(opt.idle?1.1:0));blob(g,x+Math.cos(a)*r,y+Math.sin(a)*r,7,i%2?S.hot:S.mod,.35)}
      if(showMod)blob(g,mx,y,12,S.mod,.8);
      blob(g,x,y,22+(this.pressed?8:0),S.acc,.9);blob(g,x,y,8,S.fg,.9);g.globalCompositeOperation='source-over';
    }else{
      g.strokeStyle=S.dim;g.globalAlpha=.45;g.lineWidth=1;g.beginPath();for(let i=1;i<4;i++){g.moveTo(i*w/4,0);g.lineTo(i*w/4,h);g.moveTo(0,i*h/4);g.lineTo(w,i*h/4)}g.stroke();g.globalAlpha=1;
      g.strokeStyle=S.acc;g.globalAlpha=.35;g.beginPath();g.moveTo(x,0);g.lineTo(x,h);g.moveTo(0,y);g.lineTo(w,y);g.stroke();g.globalAlpha=1;
      this.trail.forEach((p,i)=>{g.globalAlpha=i/this.trail.length*.3;g.fillStyle=S.acc;g.beginPath();g.arc(clamp(p[0])*(w-1),(1-clamp(p[1]))*(h-1),2+i*.25,0,TAU);g.fill()});g.globalAlpha=1;
      if(showMod){g.strokeStyle=S.mod;g.lineWidth=2;g.beginPath();g.moveTo(x,y);g.lineTo(mx,y);g.stroke();g.fillStyle=S.mod;g.beginPath();g.arc(mx,y,3.5,0,TAU);g.fill()}
      g.fillStyle=S.acc;g.shadowColor=S.acc;g.shadowBlur=S.led?4:14;g.beginPath();
      if(S.goth){g.moveTo(x,y-10);g.lineTo(x+7,y);g.lineTo(x,y+10);g.lineTo(x-7,y);g.closePath()}else if(S.led)g.rect(x-6,y-6,12,12);else g.arc(x,y,this.pressed?9:7,0,TAU);g.fill();g.shadowBlur=0;
      g.strokeStyle=S.fg;g.lineWidth=1.5;g.stroke();
    }
    this.end(S);
  }
}

/* ---------- signal views ---------- */
const NB=40,spec=new Float32Array(NB),scope=new Float32Array(160),lv=[0,0],pk=[0,0],pkT=[0,0];
const barF=i=>30*Math.pow(600,i/NB);
const lpMag=(f,fc,Q)=>{const x=f/fc;return 1/Math.sqrt((1-x*x)*(1-x*x)+(x/Q)*(x/Q))};

class Scope extends Base{
  draw(t,dt,S){
    if(!this.size())return;const[g,w,h]=this.begin(S),n=scope.length;
    g.fillStyle=S.well;g.fillRect(0,0,w,h);
    if(S.mode==='pixel'){
      g.fillStyle=S.dim;for(let x=0;x<w;x+=3)g.fillRect(x,Math.round(h/2),1,1);
      g.fillStyle=S.ok;let py=0;for(let x=0;x<w;x++){const y=Math.round(h/2-scope[Math.floor(x/(w-1)*(n-1))]*h*.4);if(x)g.fillRect(x,Math.min(y,py),1,Math.abs(y-py)||1);py=y}
    }else if(S.mode==='blob'){
      g.globalCompositeOperation='lighter';
      for(let i=0;i<n;i+=2){const s=scope[i];blob(g,i/(n-1)*w,h/2-s*h*.4,6+Math.abs(s)*9,i%4?S.body:S.mod,.5)}
      g.globalCompositeOperation='source-over';
    }else{
      g.strokeStyle=S.dim;g.lineWidth=1;g.globalAlpha=.5;g.beginPath();g.moveTo(0,h/2);g.lineTo(w,h/2);g.stroke();g.globalAlpha=1;
      g.beginPath();for(let i=0;i<n;i++){const x=i/(n-1)*w,y=h/2-scope[i]*h*.4;i?g.lineTo(x,y):g.moveTo(x,y)}
      g.strokeStyle=S.led?S.ok:S.acc;g.lineWidth=S.led?1.5:2;g.lineJoin='round';g.shadowColor=g.strokeStyle;g.shadowBlur=8;g.stroke();g.shadowBlur=0;
    }
    this.end(S);
  }
}

class Spectrum extends Base{
  draw(t,dt,S){
    if(!this.size())return;const[g,w,h]=this.begin(S);
    g.fillStyle=S.well;g.fillRect(0,0,w,h);
    const cxn=markerHz?clamp(Math.log(markerHz/30)/Math.log(600)):-9,bw=w/NB;
    if(S.mode==='pixel'){
      const b=Math.max(2,Math.floor(w/NB));
      for(let i=0;i<NB;i++){const x=Math.floor(i*w/NB),bh=Math.round(spec[i]*(h-2));
        for(let y=0;y<bh;y+=2){g.fillStyle=y>h*.72?S.hot:y>h*.5?S.acc:S.ok;g.fillRect(x,h-1-y,b-1,1)}}
      g.fillStyle=S.mod;const X=Math.round(cxn*(w-1));for(let y=0;y<h;y+=2)g.fillRect(X,y,1,1);
    }else if(S.mode==='blob'){
      g.globalCompositeOperation='lighter';
      for(let i=0;i<NB;i++){const x=(i+.5)*bw,v=spec[i],y=h-v*(h-10)-4;
        blob(g,x,y,9+v*6,mix(S.body,S.acc,v),.85);blob(g,x,h-v*.62*(h-10),7,S.body,.35);blob(g,x,h-v*.3*(h-10),6,S.dim,.9)}
      blob(g,cxn*w,h*.5,h*.55,S.mod,.22);g.globalCompositeOperation='source-over';
    }else if(S.goth){
      for(let i=0;i<NB;i++){const x=(i+.5)*bw,v=spec[i],y=h-v*(h-6)-1;if(v<.03)continue;
        g.beginPath();g.moveTo(x-bw*.62,h);g.lineTo(x,y);g.lineTo(x+bw*.62,h);g.closePath();g.fillStyle=mix(S.track,S.acc,v);g.fill();
        g.fillStyle=S.fg;g.globalAlpha=v*.8;g.fillRect(x-.5,y-3,1,5);g.fillRect(x-2,y-1.5,4,1);g.globalAlpha=1}
      g.fillStyle=S.mod;g.fillRect(cxn*w-.5,0,1,h);
    }else if(S.led){
      const rows=14,rh=(h-8)/rows;
      for(let i=0;i<NB;i++){const x=i*bw+1,on=Math.round(spec[i]*rows);
        for(let r=0;r<rows;r++){g.fillStyle=r<on?(r>rows*.8?S.hot:r>rows*.55?S.acc:S.ok):S.track;g.fillRect(x,h-4-(r+1)*rh+1,bw-2,rh-2)}}
      g.fillStyle=S.mod;g.fillRect(cxn*w-1,0,2,h);
    }else{
      const gr=g.createLinearGradient(0,0,0,h);gr.addColorStop(0,S.acc+'aa');gr.addColorStop(1,S.acc+'00');
      g.beginPath();g.moveTo(0,h);for(let i=0;i<NB;i++)g.lineTo((i+.5)*bw,h-spec[i]*(h-8)-2);g.lineTo(w,h);g.closePath();g.fillStyle=gr;g.fill();
      g.beginPath();for(let i=0;i<NB;i++){const x=(i+.5)*bw,y=h-spec[i]*(h-8)-2;i?g.lineTo(x,y):g.moveTo(x,y)}g.strokeStyle=S.acc;g.lineWidth=1.5;g.lineJoin='round';g.stroke();
      g.strokeStyle=S.mod;g.setLineDash([3,4]);g.beginPath();g.moveTo(cxn*w,0);g.lineTo(cxn*w,h);g.stroke();g.setLineDash([]);
    }
    this.end(S);
  }
}

class Meter extends Base{
  draw(t,dt,S){
    if(!this.size())return;const[g,w,h]=this.begin(S),px=S.mode==='pixel';
    g.fillStyle=S.well;g.fillRect(0,0,w,h);
    const pad=px?2:6,gap=px?2:4,bw=(w-2*pad-gap)/2,rows=px?Math.floor((h-2*pad)/3):Math.floor((h-2*pad)/7),rh=(h-2*pad)/rows;
    if(S.mode==='blob')g.globalCompositeOperation='lighter';
    for(let c=0;c<2;c++){
      const x=pad+c*(bw+gap),on=Math.round(lv[c]*rows),pr=Math.min(rows-1,Math.round(pk[c]*rows));
      for(let r=0;r<rows;r++){
        const col=r>rows*.85?S.hot:r>rows*.65?S.acc:S.ok,lit=r<on||(r===pr&&pk[c]>.03),y=h-pad-(r+1)*rh;
        if(S.mode==='blob'){blob(g,x+bw/2,y+rh/2,lit?bw*.75:bw*.4,lit?col:S.dim,lit?.9:.8)}
        else if(px){g.fillStyle=lit?col:S.dim;g.fillRect(Math.round(x),Math.round(y),Math.round(bw),Math.max(1,Math.round(rh)-1))}
        else if(S.goth){g.fillStyle=lit?col:S.track;g.beginPath();g.moveTo(x+bw/2,y);g.lineTo(x+bw,y+rh/2);g.lineTo(x+bw/2,y+rh);g.lineTo(x,y+rh/2);g.closePath();g.fill()}
        else{g.fillStyle=lit?col:S.track;g.fillRect(x,y+1,bw,rh-2)}
      }
    }
    g.globalCompositeOperation='source-over';this.end(S);
  }
}
/* ---------- spectral history, spectrogram, waterfall, filter curve ---------- */
const HN=120,hist=[];for(let i=0;i<HN;i++)hist.push(new Float32Array(NB));let histAcc=0;
function pushHist(dt){histAcc+=dt;if(histAcc<.05||opt.freeze)return;histAcc=0;const r=hist.shift();r.set(spec);hist.push(r)}
const LUTS={};
function lut(S){
  if(LUTS[S.name])return LUTS[S.name];const st=S.map,a=[];
  for(let i=0;i<64;i++){const x=i/63*(st.length-1),k=Math.min(st.length-2,Math.floor(x));a.push(S.mode==='pixel'?st[Math.round(x)]:mix(st[k],st[k+1],x-k))}
  return LUTS[S.name]=a;
}
class Spectrogram extends Base{
  draw(t,dt,S){
    if(!this.size())return;const[g,w,h]=this.begin(S),L=lut(S);
    g.fillStyle=S.well;g.fillRect(0,0,w,h);
    if(S.mode==='pixel'){
      for(let x=0;x<w;x++){const c=hist[Math.min(HN-1,Math.floor(x/w*HN))];
        for(let y=0;y<h;y++){const v=c[Math.min(NB-1,Math.floor((1-y/h)*NB))];if(v<.06)continue;
          g.fillStyle=L[Math.round(clamp(v*v+(((x+y)&1)?.07:-.07))*63)];g.fillRect(x,y,1,1)}}
    }else if(S.mode==='blob'){
      g.globalCompositeOperation='lighter';const cw=w/HN;
      for(let i=0;i<HN;i+=2){const c=hist[i];for(let b=0;b<NB;b+=2){const v=Math.max(c[b],c[b+1]);if(v<.1)continue;
        blob(g,(i+1)*cw,h-(b+1)/NB*h,cw*2.6,L[Math.round(v*v*63)],v*.8)}}
      g.globalCompositeOperation='source-over';
    }else if(S.led){
      const cw=w/(HN/2),ch=h/(NB/2);
      for(let i=0;i<HN;i+=2){const c=hist[i];for(let b=0;b<NB;b+=2){const v=Math.max(c[b],c[b+1]);
        g.fillStyle=L[Math.round(v*v*63)];g.fillRect(i/2*cw+.5,h-(b/2+1)*ch+.5,cw-1,ch-1)}}
    }else{
      const cw=w/HN,ch=h/NB;
      for(let i=0;i<HN;i++){const c=hist[i];for(let b=0;b<NB;b++){const v=c[b];if(v<.03)continue;
        g.fillStyle=L[Math.round(v*v*63)];g.fillRect(i*cw,h-(b+1)*ch,cw+.6,ch+.6)}}
    }
    this.end(S);
  }
}
class Ridge extends Base{
  draw(t,dt,S){
    if(!this.size())return;const[g,w,h]=this.begin(S),R=20;
    g.fillStyle=S.well;g.fillRect(0,0,w,h);
    if(S.mode==='blob')g.globalCompositeOperation='lighter';
    for(let r=0;r<R;r++){
      const c=hist[HN-1-(R-1-r)*5],k=r/(R-1),x0=(1-k)*w*.16,x1=w-x0,base=h*.34+k*h*.62,amp=h*(.16+.2*k),col=mix(S.dim,S.acc,k*k);
      if(S.mode==='pixel'){
        for(let x=Math.round(x0);x<x1;x++){const b=Math.min(NB-1,Math.floor((x-x0)/(x1-x0)*NB)),y=Math.round(base-c[b]*amp);
          g.fillStyle=S.well;g.fillRect(x,y,1,Math.max(1,Math.round(base)-y));g.fillStyle=col;g.fillRect(x,y,1,1)}
      }else if(S.mode==='blob'){
        for(let b=0;b<NB;b+=2)blob(g,x0+(b+.5)/NB*(x1-x0),base-c[b]*amp,3+k*5,col,.25+.6*k);
      }else{
        g.beginPath();g.moveTo(x0,base);for(let b=0;b<NB;b++)g.lineTo(x0+(b+.5)/NB*(x1-x0),base-c[b]*amp);g.lineTo(x1,base);
        g.fillStyle=S.well;g.fill();g.strokeStyle=col;g.lineWidth=1+k*.8;g.lineJoin='round';g.globalAlpha=.35+.65*k;g.stroke();g.globalAlpha=1;
      }
    }
    g.globalCompositeOperation='source-over';this.end(S);
  }
}
class Curve extends Base{
  init(){
    this.xp=this.getAttribute('x');this.yp=this.getAttribute('y');this.tabIndex=0;this.setAttribute('role','group');this.setAttribute('aria-label','Filter curve. Arrow keys move the cutoff and resonance node.');
    let drag=false;
    const set=e=>{const r=this.getBoundingClientRect();host.set(this.xp,(e.clientX-r.left)/r.width);
      const dB=(1-(e.clientY-r.top)/r.height)*60-36;host.set(this.yp,(Math.pow(10,dB/20)-.7)/9)};
    this.addEventListener('pointerdown',e=>{this.setPointerCapture(e.pointerId);drag=true;this.pressed=true;host.begin(this.xp);host.begin(this.yp);set(e);e.preventDefault()});
    this.addEventListener('pointermove',e=>{if(drag)set(e)});
    const up=()=>{if(!drag)return;drag=false;this.pressed=false;host.end(this.xp);host.end(this.yp)};
    this.addEventListener('pointerup',up);this.addEventListener('pointercancel',up);
    this.addEventListener('keydown',e=>{const k={ArrowLeft:[this.xp,-.02],ArrowRight:[this.xp,.02],ArrowUp:[this.yp,.02],ArrowDown:[this.yp,-.02]}[e.key];if(k){tap(k[0],val[k[0]]+k[1]);e.preventDefault()}});
  }
  draw(t,dt,S){
    if(!this.size())return;const[g,w,h]=this.begin(S);
    g.fillStyle=S.well;g.fillRect(0,0,w,h);
    const Q=.7+clamp(shown[this.yp])*9,cv=clamp(shown[this.xp]),yOf=dB=>h*(1-(clamp(dB,-36,24)+36)/60);
    const resp=(xn,c)=>yOf(20*Math.log10(lpMag(cutHz(xn),cutHz(c),Q)+1e-6));
    const nx=cv*(w-1),ny=yOf(20*Math.log10(Q)),y0=yOf(0),gx=[.233,.566,.9],mvx=modOf(this.xp),ghost=mvx>=0;
    if(S.mode==='pixel'){
      g.fillStyle=S.dim;for(const f of gx){const X=Math.round(f*(w-1));for(let y=0;y<h;y+=3)g.fillRect(X,y,1,1)}
      for(let x=0;x<w;x+=3)g.fillRect(x,Math.round(y0),1,1);
      if(ghost){g.fillStyle=S.mod;for(let x=0;x<w;x+=2)g.fillRect(x,Math.round(resp(x/(w-1),mvx)),1,1)}
      g.fillStyle=S.acc;let py=0;for(let x=0;x<w;x++){const y=Math.round(resp(x/(w-1),cv));if(x)g.fillRect(x,Math.min(y,py),1,Math.abs(y-py)||1);py=y}
      const X=Math.round(nx),Y=Math.round(ny);g.fillStyle=mix(S.acc,'#000000',.7);g.fillRect(X-3,Y-3,7,7);g.fillStyle=S.fg;g.fillRect(X-2,Y-2,5,5);g.fillStyle=S.acc;g.fillRect(X-1,Y-1,3,3);
    }else if(S.mode==='blob'){
      g.globalCompositeOperation='lighter';
      for(let i=0;i<=60;i++){const xn=i/60;if(ghost)blob(g,xn*w,resp(xn,mvx),5,S.mod,.45);blob(g,xn*w,resp(xn,cv),8,mix(S.body,S.acc,1-Math.min(1,Math.abs(xn-cv)*3)),.6)}
      blob(g,nx,ny,20+(this.pressed?8:0),S.acc,.95);blob(g,nx,ny,8,S.fg,.9);g.globalCompositeOperation='source-over';
    }else{
      g.strokeStyle=S.dim;g.lineWidth=1;g.globalAlpha=.5;g.beginPath();for(const f of gx){g.moveTo(f*w,0);g.lineTo(f*w,h)}g.moveTo(0,y0);g.lineTo(w,y0);g.stroke();g.globalAlpha=1;
      const trace=c=>{g.beginPath();for(let i=0;i<=90;i++){const xn=i/90,y=resp(xn,c);i?g.lineTo(xn*w,y):g.moveTo(xn*w,y)}};
      trace(cv);g.lineTo(w,h);g.lineTo(0,h);g.closePath();const gr=g.createLinearGradient(0,0,0,h);gr.addColorStop(0,S.acc+'88');gr.addColorStop(1,S.acc+'00');g.fillStyle=gr;g.fill();
      if(ghost){trace(mvx);g.strokeStyle=S.mod;g.lineWidth=1.5;g.setLineDash([3,4]);g.stroke();g.setLineDash([])}
      trace(cv);g.strokeStyle=S.acc;g.lineWidth=2;g.lineJoin='round';g.stroke();
      g.fillStyle=S.well;g.strokeStyle=S.fg;g.lineWidth=2;g.shadowColor=S.acc;g.shadowBlur=12;g.beginPath();
      if(S.goth){g.moveTo(nx,ny-10);g.lineTo(nx+7,ny);g.lineTo(nx,ny+10);g.lineTo(nx-7,ny);g.closePath()}else if(S.led)g.rect(nx-6,ny-6,12,12);else g.arc(nx,ny,this.pressed?9:7,0,TAU);g.fill();g.stroke();g.shadowBlur=0;
      g.fillStyle=S.acc;g.beginPath();g.arc(nx,ny,2.5,0,TAU);g.fill();
    }
    this.end(S);
  }
}

/* ---------- pill sliders with animated icons, and sliding switches ---------- */
function icon(g,kind,cx,cy,s,v,t,col){
  const idle=opt.idle?1:0;g.save();g.strokeStyle=col;g.fillStyle=col;g.lineWidth=Math.max(1.5,s*.16);g.lineCap='round';g.lineJoin='round';
  if(kind==='mix'){
    const drop=()=>{g.beginPath();g.moveTo(cx,cy-s);g.bezierCurveTo(cx+s*1.15,cy+s*.1,cx+s*.65,cy+s,cx,cy+s);g.bezierCurveTo(cx-s*.65,cy+s,cx-s*1.15,cy+s*.1,cx,cy-s);g.closePath()};
    drop();g.stroke();g.save();drop();g.clip();const lvl=cy+s-2*s*v+Math.sin(t*3)*s*.06*idle;g.fillRect(cx-s*1.2,lvl,s*2.4,2*s+4);g.restore();
  }else if(kind==='width'){
    const d=s*(.3+.75*v)+Math.sin(t*2.4)*s*.07*idle;g.beginPath();g.arc(cx,cy,s*.14,0,TAU);g.fill();
    g.beginPath();g.moveTo(cx-d+s*.32,cy-s*.5);g.lineTo(cx-d-s*.1,cy);g.lineTo(cx-d+s*.32,cy+s*.5);
    g.moveTo(cx+d-s*.32,cy-s*.5);g.lineTo(cx+d+s*.1,cy);g.lineTo(cx+d-s*.32,cy+s*.5);g.stroke();
  }else{
    const ox=cx-s*.75;g.beginPath();g.arc(ox,cy,s*.18,0,TAU);g.fill();
    for(let n=0;n<3;n++){const a=clamp(v*3-n)*(idle?(.65+.35*Math.sin(t*4-n*1.2)):1);if(a<=.02)continue;g.globalAlpha=a;g.beginPath();g.arc(ox,cy,s*(.55+n*.5),-.85,.85);g.stroke()}
  }
  g.restore();
}
function pixelIcon(g,kind,cx,cy,v,col,back){
  g.fillStyle=col;
  if(kind==='mix'){g.fillRect(cx-2,cy-3,5,7);g.fillStyle=back;g.fillRect(cx-1,cy-2,3,5);g.fillStyle=col;const n=Math.round(clamp(v)*5);g.fillRect(cx-1,cy+3-n,3,n)}
  else if(kind==='width'){const d=1+Math.round(clamp(v)*3);g.fillRect(cx,cy,1,1);
    g.fillRect(cx-d,cy-2,1,5);g.fillRect(cx-d-1,cy-1,1,3);g.fillRect(cx-d-2,cy,1,1);g.fillRect(cx+d,cy-2,1,5);g.fillRect(cx+d+1,cy-1,1,3);g.fillRect(cx+d+2,cy,1,1)}
  else{g.fillRect(cx-5,cy-1,2,2);const n=Math.round(clamp(v)*3);for(let i=0;i<3;i++){g.globalAlpha=i<n?1:.3;g.fillRect(cx-1+i*2,cy-1-i,1,2+i*2)}g.globalAlpha=1}
}
class Pill extends Base{
  init(){this.id=this.getAttribute('param');this.kind=this.getAttribute('icon');slider(this,this.id);this.dragRange=()=>Math.max(60,this.clientHeight-8);this.pr=0;this.ov=0}
  draw(t,dt,S){
    if(!this.size())return;
    this.pr+=((this.pressed?1:0)-this.pr)*(1-Math.exp(-dt*16));this.ov+=((this.over||0)-this.ov)*(1-Math.exp(-dt*14));
    const[g,w,h]=this.begin(S),v=clamp(shown[this.id],-.04,1.04);
    if(S.mode==='pixel'){
      const x0=2,y0=1,pw=w-4,ph=h-2,y1=y0+ph,sh=Math.round(Math.tanh(this.ov*2)*-2);
      g.translate(0,sh);
      g.fillStyle=this.hov||this.pressed?S.fg:S.dim;g.fillRect(x0+2,y0,pw-4,ph);g.fillRect(x0,y0+2,pw,ph-4);g.fillRect(x0+1,y0+1,pw-2,ph-2);
      g.fillStyle=S.well;g.fillRect(x0+2,y0+1,pw-4,ph-2);g.fillRect(x0+1,y0+2,pw-2,ph-4);
      const fh=Math.round(clamp(v)*(ph-4));
      if(fh>0){g.fillStyle=S.acc;g.fillRect(x0+1,y1-2-fh,pw-2,fh);g.fillStyle=mix(S.acc,'#ffffff',.5);g.fillRect(x0+1,y1-2-fh,pw-2,1)}
      const on=fh>12;pixelIcon(g,this.kind,Math.floor(w/2),y1-9,v,on?S.well:S.fg,on?S.acc:S.well);
      g.setTransform(1,0,0,1,0,0);
    }else{
      const st=Math.tanh(this.ov*2)*.07,sc=1+this.pr*.035,m=5,pw=w-2*m,ph=h-2*m,r=S.led?6:pw*.36;
      g.save();g.translate(w/2,h/2-st*h*.5);g.scale(sc*(1-Math.abs(st)*.5),sc*(1+Math.abs(st)));g.translate(-w/2,-h/2);
      const yv=m+ph*(1-clamp(v));
      const shape=()=>{if(S.goth){const ah=pw*.95;g.beginPath();g.moveTo(m,m+ph);g.lineTo(m,m+ah);g.quadraticCurveTo(m,m+ah*.3,m+pw/2,m);g.quadraticCurveTo(m+pw,m+ah*.3,m+pw,m+ah);g.lineTo(m+pw,m+ph);g.closePath()}else rr(g,m,m,pw,ph,r)};
      if(S.mode==='blob'){
        g.globalCompositeOperation='lighter';shape();g.strokeStyle=S.dim;g.lineWidth=1.5;g.stroke();
        for(let i=0;i<=12;i++){const yy=m+ph-(i+.5)/13*ph,lit=(i+.5)/13<=v;blob(g,w/2+Math.sin(t*1.1+i*.9)*(opt.idle?2:0),yy,lit?pw*.55:pw*.22,lit?S.body:S.dim,lit?.5:.7)}
        blob(g,w/2,yv,pw*.7,S.acc,.85);
        g.shadowColor=S.fg;g.shadowBlur=8;icon(g,this.kind,w/2,m+ph-pw*.5,pw*.24,v,t,S.fg);g.shadowBlur=0;g.globalCompositeOperation='source-over';
      }else{
        shape();g.fillStyle=S.track;g.fill();
        g.save();shape();g.clip();
        if(S.led){const rows=14,rh=ph/rows,on=Math.round(clamp(v)*rows);for(let i=0;i<on;i++){g.fillStyle=S.acc;g.fillRect(m+3,m+ph-(i+1)*rh+1.5,pw-6,rh-3)}}
        else{const gr=g.createLinearGradient(0,yv,0,m+ph);gr.addColorStop(0,mix(S.acc,'#ffffff',.3));gr.addColorStop(1,S.acc);g.fillStyle=gr;g.fillRect(m,yv,pw,m+ph-yv)}
        g.restore();
        shape();g.strokeStyle=S.ink?S.fg:S.goth?mix(S.acc,S.fg,this.hov?.6:.25):mix(S.track,'#ffffff',.14+(this.hov?.2:0));g.lineWidth=S.ink?2.5:1;g.stroke();
        if(S.goth){g.strokeStyle='#050304';g.lineWidth=1.5;g.beginPath();g.moveTo(w/2,m+pw*.5);g.lineTo(w/2,m+ph-pw);for(let yy=m+pw*.95;yy<m+ph-pw*.9;yy+=ph*.15){g.moveTo(m,yy);g.lineTo(m+pw,yy)}g.stroke();
          g.beginPath();g.arc(w/2,m+pw*.52,pw*.17,0,TAU);g.fillStyle=v>.93?'#e8a23a':'#140b10';g.fill();g.stroke()}
        icon(g,this.kind,w/2,m+ph-pw*.5,pw*.24,v,t,(!S.led&&v>.2)?S.well:S.fg);
      }
      g.restore();
    }
    this.end(S);
  }
}
class Switch extends Base{
  init(){
    this.id=this.getAttribute('param');this.tabIndex=0;this.setAttribute('role','switch');this.setAttribute('aria-label',P[this.id].label);this.pr=0;
    const sync=()=>this.setAttribute('aria-checked',val[this.id]>.5);sync();
    const flip=()=>{tap(this.id,val[this.id]>.5?0:1);sync()};
    this.addEventListener('click',flip);
    this.addEventListener('keydown',e=>{if(e.key===' '||e.key==='Enter'){flip();e.preventDefault()}});
    this.addEventListener('pointerdown',()=>{this.pressed=true});
    ['pointerup','pointerleave','pointercancel'].forEach(n=>this.addEventListener(n,()=>{this.pressed=false}));
  }
  draw(t,dt,S){
    if(!this.size())return;this.pr+=((this.pressed?1:0)-this.pr)*(1-Math.exp(-dt*16));
    const[g,w,h]=this.begin(S),p=clamp(shown[this.id],-.08,1.08),pc=clamp(p);
    if(S.mode==='pixel'){
      g.fillStyle=mix(S.dim,S.acc,pc>.5?1:0);g.fillRect(1,2,w-2,h-4);g.fillStyle=S.well;g.fillRect(2,3,w-4,h-6);
      g.fillStyle=mix(S.dim,S.acc,pc>.5?1:0);g.fillRect(3,4,w-6,h-8);
      const ts=h-6,tx=Math.round(3+Math.round(pc*4)/4*(w-6-ts));g.fillStyle=mix(S.fg,'#000000',.6);g.fillRect(tx,3,ts,ts);g.fillStyle=S.fg;g.fillRect(tx,3,ts-1,ts-1);
    }else if(S.mode==='blob'){
      g.globalCompositeOperation='lighter';rr(g,2,2,w-4,h-4,(h-4)/2);g.strokeStyle=mix(S.dim,S.acc,pc);g.lineWidth=1.5;g.stroke();blob(g,h/2,h/2,h*.42,S.dim,.9);blob(g,w-h/2,h/2,h*.42,S.dim,.9);
      const x=h/2+p*(w-h);blob(g,x,h/2,h*(.72+.12*this.pr),mix(S.body,S.acc,pc),.95);blob(g,x,h/2,h*.28,S.fg,.9);g.globalCompositeOperation='source-over';
    }else{
      const m=2,th=h-2*m;rr(g,m,m,w-2*m,th,(S.led||S.goth)?4:th/2);g.fillStyle=mix(S.track,S.acc,pc);g.fill();
      g.strokeStyle=S.ink?S.fg:mix(S.track,'#ffffff',.14);g.lineWidth=S.ink?2:1;g.stroke();
      const d=th-6,tw=d*(1+.3*this.pr),x=m+3+p*(w-2*m-6-tw);
      rr(g,x,m+3,tw,d,(S.led||S.goth)?2:d/2);g.fillStyle=S.ink?'#ffffff':S.fg;g.shadowColor='#000000';g.shadowBlur=5;g.shadowOffsetY=1;g.fill();g.shadowBlur=0;g.shadowOffsetY=0;if(S.ink){g.strokeStyle=S.fg;g.lineWidth=2;g.stroke()}
    }
    this.end(S);
  }
}


/* ---------- signal input ---------- */
function setLv(c,x){lv[c]=x>lv[c]?x:lv[c]+(x-lv[c])*.14;if(x>=pk[c]){pk[c]=x;pkT[c]=T}else if(T-pkT[c]>1)pk[c]=Math.max(x,pk[c]-.012)}

/* ---------- styles the kit owns: element sizing and each skin's faceplate ---------- */
const CSS=`
.pk-root{--p-bg:#1b2030;--p-fg:#e9ecf5;--p-dim:#8d96b3;--p-line:#2c3350;background:var(--p-bg);color:var(--p-fg);border:1px solid var(--p-line);border-radius:14px}
.pk-root[data-pk-skin="machined"]{--p-bg:#1c1d20;--p-fg:#e6e6e6;--p-dim:#8c8f96;--p-line:#34363b;border-radius:8px;box-shadow:inset 0 1px 0 #3a3c42}
.pk-root[data-pk-skin="pixel"]{--p-bg:#1a1c2c;--p-fg:#f4f4f4;--p-dim:#94b0c2;--p-line:#333c57;border-radius:0;border:4px solid #333c57;font-family:Silkscreen,ui-monospace,monospace}
.pk-root[data-pk-skin="splat"]{--p-bg:#0a0812;--p-fg:#efe9ff;--p-dim:#8f84b8;--p-line:#221a3a;border-radius:20px}
.pk-root[data-pk-skin="anime"]{--p-bg:#fff3f9;--p-fg:#2a1f4e;--p-dim:#7a5c8a;--p-line:#2a1f4e;border:3px solid #2a1f4e;border-radius:24px;box-shadow:6px 6px 0 #2a1f4e;background:radial-gradient(#ffd3e6 1.3px,transparent 1.5px) 0 0/12px 12px,#fff3f9;font-family:"M PLUS Rounded 1c",system-ui,sans-serif;font-weight:800}
.pk-root[data-pk-skin="gothic"]{--p-bg:#0b090a;--p-fg:#d8cfc0;--p-dim:#9a8d82;--p-line:#3a1a1f;border:1px solid #4a1a22;border-radius:2px;box-shadow:inset 0 0 0 5px #0b090a,inset 0 0 0 6px #3a1a1f,inset 0 0 70px #000000;background:repeating-linear-gradient(45deg,#ffffff07 0 1px,transparent 1px 16px),repeating-linear-gradient(-45deg,#ffffff07 0 1px,transparent 1px 16px),radial-gradient(ellipse at 50% 0%,#24131a,#0b090a 70%);font-family:"Pirata One",Georgia,serif}
.pk-root canvas{position:absolute;inset:0;width:100%;height:100%;display:block}
pk-knob{display:block;position:relative;width:100%;max-width:150px;aspect-ratio:1;touch-action:none;cursor:grab;border-radius:50%}
pk-fader{display:block;position:relative;width:46px;height:170px;touch-action:none;cursor:grab;border-radius:8px}
pk-pill{display:block;position:relative;width:64px;height:156px;touch-action:none;cursor:grab;border-radius:22px}
pk-switch{display:block;position:relative;width:60px;height:34px;cursor:pointer;border-radius:17px}
pk-knob:active,pk-fader:active,pk-pill:active{cursor:grabbing}
pk-xy{display:block;position:relative;width:100%;aspect-ratio:1;touch-action:none;cursor:crosshair}
pk-scope,pk-spectrum,pk-meter{display:block;position:relative;height:124px}
pk-spectrogram,pk-ridge,pk-curve{display:block;position:relative;height:150px}
pk-curve{touch-action:none;cursor:grab}
pk-xy,pk-scope,pk-spectrum,pk-meter,pk-spectrogram,pk-ridge,pk-curve{border-radius:8px;overflow:hidden;border:1px solid var(--p-line)}
:is(pk-knob,pk-fader,pk-xy,pk-pill,pk-switch,pk-curve):focus-visible{outline:2px solid var(--pk-focus,#ff7a3d);outline-offset:3px}
.pk-head{font:500 .72rem/1 ui-monospace,Menlo,Consolas,monospace;letter-spacing:.14em;text-transform:uppercase;color:var(--p-dim)}
.pk-label{font-size:.74rem;letter-spacing:.08em;text-transform:uppercase;color:var(--p-dim)}
.pk-value{font:500 .78rem ui-monospace,Menlo,Consolas,monospace;font-variant-numeric:tabular-nums;color:var(--p-fg);white-space:nowrap}
.pk-root[data-pk-skin="pixel"] :is(pk-xy,pk-scope,pk-spectrum,pk-meter,pk-spectrogram,pk-ridge,pk-curve){border-radius:0}
.pk-root[data-pk-skin="pixel"] .pk-head{font-family:inherit;letter-spacing:.04em}
.pk-root[data-pk-skin="pixel"] .pk-label{font-size:.66rem;letter-spacing:0}
.pk-root[data-pk-skin="pixel"] .pk-value{font-family:inherit;font-size:.62rem}
.pk-root[data-pk-skin="anime"] :is(pk-xy,pk-scope,pk-spectrum,pk-meter,pk-spectrogram,pk-ridge,pk-curve){border-width:2.5px;border-radius:14px}
.pk-root[data-pk-skin="anime"] :is(.pk-head,.pk-label){font-family:inherit;color:var(--p-fg);letter-spacing:.06em}
.pk-root[data-pk-skin="gothic"] :is(pk-xy,pk-scope,pk-spectrum,pk-meter,pk-spectrogram,pk-ridge,pk-curve){border-radius:0}
.pk-root[data-pk-skin="gothic"] :is(.pk-head,.pk-label){font-family:inherit;font-size:1.08rem;letter-spacing:.04em;text-transform:none;color:var(--p-fg)}
`;
function injectCSS(){
  if(document.getElementById('pk-style'))return;
  const st=document.createElement('style');st.id='pk-style';st.textContent=CSS;document.head.prepend(st);
}

/* ---------- frame loop ---------- */
let defined=false, running=false, last=0, readouts=[], readoutAge=99;
function step(dt){
  T+=dt;
  for(const id of ids){
    if(opt.motion==='instant'){shown[id]=val[id];vel[id]=0}
    else if(opt.motion==='smooth'){const p=shown[id];shown[id]+=(val[id]-p)*(1-Math.exp(-dt*12));vel[id]=(shown[id]-p)/dt}
    else{for(let s=0;s<2;s++){const h=dt/2;vel[id]+=((val[id]-shown[id])*260-vel[id]*17)*h;shown[id]+=vel[id]*h}shown[id]=clamp(shown[id],-.06,1.06)}
  }
  for(const f of frameFns)f(dt,T);
  pushHist(dt);
  const S=SKINS[opt.skin]||SKINS.studio;
  for(const c of comps){if(c.dead||!c.isConnected)continue;try{c.draw(T,dt,S)}catch(err){c.dead=true;console.error('[faceplate]',c.tagName,err)}}
  if(++readoutAge>30){readoutAge=0;readouts=[...document.querySelectorAll('[data-pk-value]')]}
  for(const r of readouts){const d=P[r.dataset.pkValue];if(!d)continue;const s=d.fmt(val[r.dataset.pkValue]);if(r.textContent!==s)r.textContent=s}
  for(const f of drawFns)f(dt,T);
}
function loop(now){
  if(!running)return;
  const dt=Math.min(.05,Math.max(.001,(now-last)/1000));last=now;step(dt);requestAnimationFrame(loop);
}

/* ---------- public API ---------- */
const kit={
  /** target value of a parameter, 0..1 */
  get:id=>val[id],
  /** the animated value a control is currently drawing */
  shown:id=>shown[id],
  /** set a parameter as a complete gesture (begin, set, end). Goes to the adapter. */
  set:(id,v)=>tap(id,v),
  /** listen to gestures: fn(kind, id, value) where kind is 'begin' | 'set' | 'end' */
  on(fn){listeners.add(fn);return()=>listeners.delete(fn)},
  /** run fn(dt, time) every frame after values animate and before controls draw */
  onFrame(fn){frameFns.add(fn);return()=>frameFns.delete(fn)},
  /** run fn(dt, time) every frame after controls have drawn */
  onDraw(fn){drawFns.add(fn);return()=>drawFns.delete(fn)},
  setSkin(name){if(!SKINS[name])throw new Error('faceplate: unknown skin "'+name+'"');opt.skin=name;if(root)root.dataset.pkSkin=name},
  get skin(){return opt.skin},
  skins:SKINS,
  /** add a palette skin. See docs/SKINS.md */
  registerSkin(key,def){SKINS[key]={name:key,mode:'line',...def};delete LUTS[SKINS[key].name]},
  /** motion: 'spring' | 'smooth' | 'instant', idle: bool, mod: bool (draw modulation), freeze: bool (hold spectral history) */
  setOptions(o){for(const k of ['motion','idle','mod','freeze'])if(o[k]!=null)opt[k]=o[k]},
  options:opt,
  /** show where modulation has pushed a parameter (0..1), or null to clear */
  setModulation(id,v){if(v==null)delete mods[id];else mods[id]=clamp(v)},
  /** vertical marker on pk-spectrum, in Hz, or null */
  setMarker(hz){markerHz=hz||null},
  /** feed the signal views. spectrum: bands values 0..1, scope: scopeLength samples -1..1, levels: [left,right] 0..1 */
  setSignal({spectrum,scope:sc,levels}={}){if(spectrum)spec.set(spectrum);if(sc)scope.set(sc);if(levels){setLv(0,levels[0]);setLv(1,levels[1])}},
  bands:NB, scopeLength:scope.length,
  /** centre frequency in Hz of spectrum band i (log spaced, 30 Hz to 18 kHz) */
  bandHz:i=>barF(i),
  components:comps,
  hasWebGL:!!G,
  start(){if(running)return;running=true;last=performance.now();requestAnimationFrame(loop)},
  stop(){running=false},
  /** advance one frame by hand (after stop()), for offline rendering and tests */
  step
};

/**
 * init({ params, adapter, root, skin, motion, idle, autoStart })
 * params: { id: { label, default (0..1), format(v) => string } }
 */
export function init(cfg={}){
  injectCSS();
  P={};ids=[];
  for(const [id,d] of Object.entries(cfg.params||{})){
    P[id]={label:d.label||id,def:d.default??.5,fmt:d.format||(v=>v.toFixed(2))};
    ids.push(id);val[id]=shown[id]=P[id].def;vel[id]=0;
  }
  adapter=cfg.adapter||null;
  if(adapter&&adapter.connect)adapter.connect({ids:[...ids],update:(id,v)=>{if(id in val)val[id]=clamp(v)}});
  root=cfg.root||document.body;root.classList.add('pk-root');
  kit.setOptions(cfg);
  kit.setSkin(cfg.skin||'studio');
  if(!defined){
    defined=true;
    const E={'pk-knob':Knob,'pk-fader':Fader,'pk-xy':XY,'pk-pill':Pill,'pk-switch':Switch,'pk-scope':Scope,'pk-spectrum':Spectrum,'pk-meter':Meter,'pk-spectrogram':Spectrogram,'pk-ridge':Ridge,'pk-curve':Curve};
    for(const [tag,cls] of Object.entries(E))customElements.define(tag,cls);
  }
  if(cfg.autoStart!==false)kit.start();
  return kit;
}
export {kit, SKINS as skins};
export default kit;
