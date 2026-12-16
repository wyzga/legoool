// PARK GIER TS WISŁA 1932 (scene/park1932.js): skopiowane z makiety design/park-gier/src/stand.js.
import * as T from 'three';
import {Bricks,paint,star,decal} from './bricks.js';
import {STAND_Z,STAND_END,TURRET_X} from './layout.js';

const walnut=0x623a28, oak=0x9d6943, light=0xb68154, dark=0x3e241e, trim=0x75462f;
const slate=0x514142, ridge=0x392e32, copper=0x755446;
const grain=[0x91512e,0x854429,0x99572f,0x945330,0x804127];
const tile=[0x554246,0x604b4a,0x554345,0x604a45,0x574346];
const pick=(b,a)=>a[Math.floor(b.rng()*a.length)];

function railing(b,x1,z1,y1,x2,z2,y2,h=.84){
  const n=Math.ceil(Math.hypot(x1-x2,z1-z2)/.39);
  for(let i=0;i<=n;i++){
    const t=i/n,w=i===0||i===n?.16:.092;
    b.box(x1+t*(x2-x1),z1+t*(z2-z1),w,w,y1+t*(y2-y1),h,trim);
  }
  b.beam([x1,y1+h,z1],[x2,y2+h,z2],.18,.18,oak);
  b.beam([x1,y1+.1,z1],[x2,y2+.1,z2],.14,.14,walnut);
}
function stair(b,x,z,dir,steps=6,w=2.4){
  const [dx,dz]=dir, side=!!dx;
  for(let i=0;i<steps;i++){
    const off=(i+.5)*.48;
    b.box(x+dx*off,z+dz*off,side?.478:w,side?w:.478,0,(steps-i)*.3, i%2?oak:trim);
  }
  for(const s of [-1,1]){
    const a=x+s*dz*w*.48,c=z+s*dx*w*.48;
    railing(b,a,c,steps*.3,a+steps*.48*dx,c+steps*.48*dz,0,.85);
  }
}
function column(b,x,z,h,big){
  const w=big?.66:.36;
  b.box(x,z,w,w,0,h,walnut);
  b.box(x,z,w+.28,w+.28,0,.5,dark);
  b.box(x,z,w+.18,w+.18,.5,.21,oak);
  b.box(x,z,w+.16,w+.16,h-1.6,.24,trim);
  b.box(x,z,w+.28,w+.28,h-.78,.28,oak);
  b.box(x,z,w+.44,w+.34,h-.5,.45,walnut);
  for(const side of [-1,1])
    b.beam([x,h-1.88,z],[x+side*1.35,h-.35,z],big?.23:.14,big?.24:.16,trim);
}
// Each course is built from plates, offset at the joints. The upper course
// overlaps the back row of studs and leaves the outer lip exposed.
function roof(b,x,z,w,d,y,levels,rise,hip,colour=tile){
  for(let i=0;i<levels;i++){
    const W=w-2*hip*i, D=d-1.2*i, Y=y+i*rise;
    if(W<.5||D<.5)break;
    const final=i===levels-1;
    const dep=final?D:.6;
    if(!final)b.box(x,z,W-.02,D-1.2,Y,rise,slate);
    for(const s of final?[0]:[-1,1]){
      const zz=z+s*(D-.6)/2;
      for(let j=0;j<W-.01;){
        const len=Math.min(j===0&&i%2?1.8:3.6,W-j);
        b.box(x-W/2+j+len/2,zz,len-.018,dep-.012,Y,rise-.012,pick(b,colour),true);
        j+=len;
      }
    }
    if(!final&&hip>0){
      for(const s of [-1,1]) for(let j=0;j<Math.round(hip/.6);j++)
        for(let k=1;k<Math.round(D/.6)-1;k++)b.stud(x+s*(W/2-.3-j*.6),Y+rise,z-D/2+.3+k*.6,slate);
    }
  }
}

function wing(b,s){
  // Skrzydło: 3 przęsła po 4,6 od pawilonu (10,8) do STAND_END, przejście ze schodami pośrodku.
  const mid=s*(10.8+STAND_END)/2,len=STAND_END-10.8;
  // Raised timber plinth, front promenade, bench risers and open stair aisle.
  for(let i=0;i<6;i++)b.box(mid,-48,len,10.8,i*.3,.294,pick(b,grain));
  for(let r=0;r<12;r++){
    const y=1.8+.36*r, z=-44.1-r*.78;
    b.box(mid,z,len-.02,.785,1.79,y-1.79+.2,walnut);
    for(const [x,w] of [[13.6,6.2],[21.75,6.1]]){
      const size=w;
      b.box(s*x,z,size-.08,.58,y+.2,.21,pick(b,grain),true,0,1-r*.032);
      b.box(s*x,z+.3,size-.07,.065,y+.32,.105,light,false,0,.76-r*.028);
    }
    b.box(s*17.7,z+.19,2,.39,y,.17,oak);
    b.box(s*17.7,z-.2,2,.39,y+.16,.17,trim);
  }
  b.box(mid,-53.76,len,.18,0,9,dark);
  for(let i=0;i<25;i++)b.box(mid,-53.55,len,.28,i*.36,.35,i<15?dark:trim);
  for(let i=0;i<=3;i++){
    const x=s*(10.8+i*4.6);
    column(b,x,-42.9,7.5,false);
    b.box(x,-53.28,.32,.32,0,8.05,dark);
    b.box(x,-48,.22,11.4,7.15,.28,walnut);
  }
  for(let i=0;i<21;i++)b.box(s*STAND_END,-49.56,.21,7.68,i*.32,.312,trim);
  b.box(mid,-42.75,len,.33,6.82,.22,trim);
  b.box(mid,-48,len+1.2,12.0,7.4,.25,dark);
  b.box(mid,-42.02,len+1.2,.15,7.5,.18,oak);
  roof(b,s*(7.8+TURRET_X)/2,-48,TURRET_X-7.8,12,7.66,10,.3,.6);
  // Fill the valley where the lower roof meets the centre pavilion.
  b.box(s*11.4,-48,3.55,8.4,7.65,1.36,slate);
  b.box(s*12.3,-48,3.1,4.2,9,1.44,slate);
  for(const [l,r] of [[11,16.4],[19,STAND_END-.6]])railing(b,s*l,-42.55,1.8,s*r,-42.55,1.8);
  stair(b,s*17.7,-42.6,[0,1]);
  stair(b,s*10.35,-41.45,[s,0],6,1.95);
  b.box(s*9.86,-41.9,1.05,3,0,1.8,trim,true);
}

function pediment(b){
  // Raised crest with scrolling shoulders and an applied enamel star.
  const path=[[-4.8,10.15],[-3.9,10.2],[-2.65,10.45],[-1.35,10.95],[0,11.48],[1.35,10.95],[2.65,10.45],[3.9,10.2],[4.8,10.15]];
  for(let i=0;i<path.length-1;i++){
    const [x,y]=path[i],[u,v]=path[i+1];
    b.face([[x,9.43,-39.99],[u,9.43,-39.99],[u,v,-39.99],[x,y,-39.99]],walnut);
    b.beam([x,y,-39.96],[u,v,-39.96],.17,.23,oak);
  }
  b.box(0,-40.09,9.75,.34,9.29,.21,dark);
  for(const k of [-1,1])b.box(k*4.78,-40.07,.15,.3,9.43,.79,oak);
  const pts=[];
  for(let i=0;i<10;i++){
    const a=i*Math.PI/5,r=i%2?.32:.77;
    pts.push([r*Math.sin(a),10.32+r*Math.cos(a),-39.89]);
  }
  for(let i=0;i<10;i++)
    b.face([pts[(i+1)%10],pts[i],[0,10.32,-39.57]],i%2?0xfff9e8:0xe9e7da);
  const letters=paint('Monogram TS',512,160,(g,w,h)=>{
    g.font='bold 128px Georgia';g.textAlign='center';g.fillStyle='#fff9e6';
    g.fillText('T',77,120);g.fillText('S',w-77,120);
  });
  decal(b.root,'T ★ S',letters,4.14,1.29,[0,10.13,-39.9]);
}

function centre(b) {
  b.box(0,-53.9,21.6,.18,0,9,dark);
  for(let i=0;i<25;i++)b.box(0,-53.7,21.6,.3,i*.36,.352,walnut);
  // Central box has individual, higher backed seats.
  for(let r=0;r<12;r++){
    const y=.42+r*.48,z=-42.92-r*.87;
    b.box(0,z,19.5,.875,0,y,walnut);
    for(let i=-9;i<=9;i++){
      if(i===-4||i===4)continue;
      const x=i*.99;
      b.box(x,z,.85,.66,y,.22,pick(b,grain));
      b.box(x,z-.29,.85,.16,y+.22,.6,trim);
      b.box(x,z-.29,.83,.18,y+.8,.09,oak);
    }
    for(const s of [-1,1])b.box(s*3.96,z+.22,1,.43,y-.225,.23,oak);
  }
  for(let i=0;i<4;i++){
    const x=[-9.6,-4.2,4.2,9.6][i];
    column(b,x,-40.8,9.4,true);
    b.box(x,-47.1,.35,13.3,8.62,.45,walnut);
    b.beam([x,7.12,-40.8],[x,8.92,-43.1],.3,.3,trim);
  }
  for(let i=-7;i<=7;i++) b.box(i*1.23,-40.8,.15,.27,7.65,1.75,oak);
  b.box(0,-40.8,19.8,.32,7.92,.21,trim);
  for(const [a,c] of [[-9.6,-4.2],[-4.2,-.8],[.8,4.2],[4.2,9.6]])railing(b,a,-40.6,0,c,-40.6,0,.73);
  b.box(0,-47.1,22.8,14.4,9.08,.32,dark);
  b.box(0,-39.96,22.8,.25,9.21,.17,oak);
  roof(b,0,-47.1,22.8,14.4,9.4,9,.48,.6);
  b.box(0,-47.1,10.8,4.8,13.72,.92,walnut);
  for(let i=-4;i<=4;i++) b.box(i*1.2,-44.68,.105,.15,13.72,.91,oak);
  const sign=paint('Napis',768,96,(g,w,h)=>{
    g.fillStyle='#493028';g.fillRect(0,0,w,h);g.fillStyle='#fff9e6';g.font='bold 78px Georgia';
    g.textAlign='center';g.fillText('WISŁA    KRAKÓW',w/2,74);
  });
  decal(b.root,'Wisła Kraków',sign,5.8,.725,[0,14.2,-44.57]);
  // The upper roof is hipped in both directions with a short ridge.
  roof(b,0,-47.1,12,6,14.62,5,.54,1.2);
  b.box(0,-47.1,2.4,.6,17.3,.23,copper,true);
  pediment(b);
}


function oct(b,x,z,r,y,h,col,studs=false) {
  const geo=new T.CylinderGeometry(r/Math.cos(Math.PI/8),r/Math.cos(Math.PI/8),h,8,1,false,Math.PI/8).toNonIndexed();
  geo.computeVertexNormals();
  b.solid(geo,x,y+h/2,z,1,1,1,col);
  geo.dispose();
  if(studs){
    for(let i=0;i<8;i++){
      const a=i*Math.PI/4,n=Math.max(1,Math.floor((r-.32)*.828/.6));
      for(let j=0;j<n;j++){
        const d=(j-(n-1)*.5)*.6;
        b.stud(x+Math.sin(a)*(r-.3)+Math.cos(a)*d,y+h,z+Math.cos(a)*(r-.3)-Math.sin(a)*d,col);
      }
    }
  }
}

function turret(b,x) {
  const z=-42;
  oct(b,x,z,3.8,0,.26,dark,true);
  oct(b,x,z,3.39,1.58,.22,oak,true);
  oct(b,x,z,3.6,7.23,.38,dark);
  const corners=Array.from({length:8},(_,i)=>{
    const a=(i+.5)*Math.PI/4;
    return [x+3.68*Math.sin(a),z+3.68*Math.cos(a)];
  });
  for(let i=0;i<8;i++){
    const [u,v]=corners[i],[u2,v2]=corners[(i+1)%8];
    b.box(u,v,.38,.38,.26,7,walnut);
    for(const y of [.28,1.55,6.65])b.box(u,v,.53,.53,y,.36,trim);
    if(i!==3&&i!==4&&i!==5)railing(b,u,v,1.81,u2,v2,1.81,.92);
    if(i!==7)railing(b,u,v,.24,u2,v2,.24,.8);
    b.beam([u,7.14,v],[u2,7.14,v2],.32,.32,oak);
  }
  // Two flared bell tiers. Thin offsets catch a line of light between plates.
  let y=7.6;
  for(const [r,h,colour,pins] of [
    [4.15,.22,copper,true],[3.57,.34,ridge,false],[3.28,.39,slate,false],[3.02,.46,slate,false],
    [2.78,.6,slate,false],[2.58,.72,slate,false],[2.46,.65,slate,false],[2.7,.2,copper,true],
    [2.12,.33,ridge,false],[1.92,.48,slate,false],[1.7,.56,slate,false],[1.49,.47,slate,false],
    [1.25,.36,slate,false],[.96,.21,copper,true],[.45,.21,ridge,false],
  ]){oct(b,x,z,r,y,h,colour,pins);y+=h;}
  return y;
}

function standard(b,x,z,y,w,h,kind){
  const high=y+(kind==='poland'?4.5:4.15);
  b.box(x,z,.112,.112,y,high-y,0x3e302b);
  b.box(x,z,.205,.205,high,.21,0xc7994e);
  const map=paint(kind,512,320,(g,W,H)=>{
    g.fillStyle=kind==='city'?'#146096':'#cf1026';g.fillRect(0,0,W,H);
    g.fillStyle='#fffbec';
    if(kind==='poland')g.fillRect(0,0,W,H/2);
    if(kind==='wisla')star(g,256,160,119);
    if(kind==='city'){
      g.strokeStyle='#fffbec';g.lineWidth=44;
      g.beginPath();g.moveTo(0,0);g.lineTo(W,H);g.moveTo(W,0);g.lineTo(0,H);g.stroke();
      g.fillStyle='#bf2722';g.fillRect(188,108,136,104);
      for(const i of [-1,0,1])g.fillRect(238+i*49,78+Math.abs(i)*16,36,47);
      g.fillStyle='#ffd377';g.fillRect(227,164,58,50);g.fillRect(209,59,94,12);
      for(const x of [214,249,284])g.fillRect(x,39,13,22);
      g.fillStyle='#322a29';g.fillRect(236,178,40,36);
    }
  });
  const flag=new T.Mesh(new T.PlaneGeometry(w,h,12,4),new T.MeshStandardMaterial({map,side:T.DoubleSide,roughness:.7}));
  flag.position.set(x,high-.12-h/2,z);
  const attr=flag.geometry.attributes.position;
  for(let i=0;i<attr.count;i++){
    const t=.5-attr.getX(i)/w;
    attr.setXYZ(i,-w*t,attr.getY(i)-.23*t+.12*Math.sin(t*7),Math.sin(t*9)*.3*t-.13*t);
  }
  flag.geometry.computeVertexNormals();flag.name=kind;flag.castShadow=true;b.root.add(flag);
}

export function grandstand(parent){
  const b=new Bricks(parent,'Trybuna drewniana');
  for(const s of [-1,1]){
    wing(b,s);
    const y=turret(b,s*TURRET_X);
    standard(b,s*TURRET_X,-42,y,2.4,1.63,s<0?'wisla':'city');
  }
  centre(b);
  standard(b,0,-47.1,17.48,4.35,2.05,'poland');
  // Trybuna stoi tuż za bieżnią, jak przy dawnym dużym boisku.
  const root=b.finish();root.position.z=STAND_Z;return root;
}

export function entrance(b,x,z){
  for(const s of [-1,1]){
    const u=x+s*3.48;
    b.box(u,z,.59,.63,0,5.74,walnut);
    b.box(u,z,.8,.82,0,.57,dark);
    b.box(u,z,.87,.91,5.63,.19,oak);
    b.box(u,z,.61,.62,5.82,.38,trim,true);
    for(let k=0;k<8;k++)b.box(u-s*.23,z+.18+k*.41,.2,.39,0,3.5-.16*k,pick(b,grain));
    b.beam([u-s*.22,3.56,z],[u-s*.22,2.3,z+3.28],.25,.22,walnut);
    b.beam([u,3.07,z],[u-s*1.1,4.25,z],.18,.24,trim);
  }
  b.box(x,z,6.8,.34,4.02,1.61,dark);
  b.box(x,z,7.2,.51,5.52,.16,light,true);
  const panel=paint('Szyld bramy',1024,236,(g,w,h)=>{
    g.fillStyle='#4b2c20';g.fillRect(0,0,w,h);g.textAlign='center';g.fillStyle='#fff4dc';
    g.font='bold 54px Arial';g.fillText('Park Gier Towarzystwa Sportowego',512,65,944);
    g.font='bold 142px Arial';g.fillText('WISŁA',512,206);
    star(g,145,143,69);star(g,879,143,69);
  });
  for(const s of [-1,1])decal(b.root,'Brama Parku Gier',panel,6.37,1.47,[x,4.82,z+.177*s],s===1?0:Math.PI);
}

