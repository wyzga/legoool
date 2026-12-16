// PARK GIER TS WISŁA 1932 (scene/park1932.js): teren makiety z design/park-gier/src/park.js w grze.
// Zmiany wobec makiety: boisko z gry (brickPitch.js) leży nad murawą makiety, więc pod nim nie ma wypustek;
// bramki i chorągiewki są z gry; na słabszych urządzeniach murawa w mniejszej rozdzielczości i bez wypustek.
import * as T from 'three';
import {mergeGeometries} from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import {Bricks,random,paint} from './bricks.js';
import {grandstand,entrance} from './stand.js';
import {climbers,peepers,spectators} from './crowd.js';
import {HL,TC,TR,TW,
  STAND_END,TURRET_X,FX,FB,FF,FG,FC,GATE} from './layout.js';

const width=160.2,depth=130.2,cz=-6,cols=267,rows=217;
const TO=TR+TW;  // zewnętrzna krawędź bieżni
const track=(x,z)=>Math.hypot(Math.max(0,Math.abs(x)-TC),z);
// Signed distance to the winding park walk and its two gate approaches.
function paths(x,z){
  const u=Math.abs(x)-46.4,v=Math.abs(z+5)-32.3;
  const oval=Math.hypot(Math.max(0,u),Math.max(0,v))+Math.min(0,Math.max(u,v))-17;
  return Math.min(Math.abs(oval+2.55*Math.cos(x*.089+z*.13))-1.58,
    z< -31.4&&z> -57.2?Math.abs(x-GATE)-2.34:Infinity,
    z< -52.2?Math.abs(x-GATE+(z+52.2)*1.3)-2.8:Infinity,
    z>45.2?Math.abs(x+25.6-(z-45.2)*1.25)-1.77:Infinity,
    x< -61.4?Math.abs(z-10.2+(x+61.4)*.55)-1.48:Infinity);
}
function ground(parent) {
  const b=new Bricks(parent,'Podstawa makiety');
  b.box(0,cz,width-.4,depth-.4,-2.16,.52,0x211c20);
  b.box(0,cz,width,depth,-1.64,.42,0x432829);
  b.box(0,cz,width+.06,depth+.06,-1.22,.13,0xc59148);
  b.box(0,cz,width,depth,-1.09,.97,0x503329);
  b.box(0,cz,width,depth,-.12,.045,0x667033);
  b.finish();
  const rnd=random(1922),px=parent.userData.low?5:parent.userData.compact?10:20;
  const turf=paint('Murawa, mączka i kreda',width*px,depth*px,(g,W,H)=>{
    g.scale(px,px);g.translate(width/2,depth/2-cz);
    for(let i=0;i<cols;i++) for(let j=0;j<rows;j++){
      const x=(i+.5)*.6-width/2,z=(j+.5)*.6-depth/2+cz;
      const r=track(x,z);
      const wear=Math.min(Math.hypot(x,z)*.9,Math.hypot((Math.abs(x)-HL+2.4)*1,z*.9));
      const dirt=Math.sin(x*.73+z*.39)+Math.sin(z*1.35-x*.45)+Math.cos(x*.21-z*.33)+rnd()*2;
      let c=[108,136,63];
      const dry=Math.max(0,Math.min(1,(dirt+2.7-wear*.76)*.23 + Math.max(0,dirt-2.7)*.15));
      const paved=(z<-TO+1.2&&z>FB+3.4&&Math.abs(x)<FC) || (r>TO&&z<-16.2&&z>FG-2.4&&x>FC-.6&&x<GATE+4)
        || paths(x,z)<0 || (r>TO&&r<TO+1.8);
      if(r>=TR&&r<=TO)c=[172,121,83];
      else if(paved)c=[212,181,135];
      else if(r>TO+2.4){
        const k=Math.cos(.18*x+.14*z)*.55+Math.sin(.21*z)*.34+dirt*.18;
        c=[93+19*k,137+12*k,59+5*k];
      }else c=c.map((v,k)=>v+([184,157,94][k]-v)*dry);
      const tone=.925+rnd()*.125+.026*Math.sin(i*.108+j*.075);
      g.fillStyle='rgb('+c.map(v=>Math.round(v*tone)).join(',')+')';
      g.fillRect(x-.3,z-.3,.61,.61);
    }
    // Soft contact darkening below the stands, trees and palisade.
    const shadow=(x,z,w,d,a)=>{
      g.save();g.translate(x,z);g.scale(w,d);
      const fill=g.createRadialGradient(0,0,0,0,0,1);
      fill.addColorStop(0,'rgba(41,21,17,'+a+')');fill.addColorStop(1,'rgba(36,20,16,0)');
      g.fillStyle=fill;g.fillRect(-1,-1,2,2);g.restore();
    };
    for(let i=-STAND_END;i<=STAND_END;i+=3)shadow(i,-46+12.8,5.9,6.6,.64);
    for(const s of [-1,1]){
      shadow(TURRET_X*s,-29.2,6,6,.86);
      shadow(17.7*s,-29.2,3.8,4.4,.46);
      for(let i=FB+5;i<FF;i+=4)shadow((FX+.8)*s,i,4,5,.44);
    }
    for(let i=-FX+2;i<FX+2;i+=4){
      shadow(i,FF+2,6,5,.58);
      shadow(i,FB-2.8,5.7,4.9,.61);
    }
    const oval=(r)=>{
      g.beginPath();g.arc(TC,0,r,-Math.PI/2,Math.PI/2);g.arc(-TC,0,r,Math.PI/2,Math.PI*1.5);g.closePath();
    };
    g.strokeStyle='#e7cda1';g.lineWidth=.07;
    for(let i=0;i<=4;i++){oval(TR+i*1.2);g.stroke()}
    for(const s of [-1,1]) {
      g.fillStyle='#f0d7b3';g.fillRect(16*s,TR*s,.15,TW*s);
      for(let j=0;j<4;j++)g.fillRect((15-j*1.6)*s,(TR+1.2*j)*s,.1,1.2*s);
    }
    // (no pitch markings painted here: the game's pitch has its own; scaled up, these would show double)
  });
  const grass=new T.Mesh(new T.PlaneGeometry(width,depth),new T.MeshStandardMaterial({map:turf,roughness:.82}));
  grass.rotation.x=-Math.PI/2;
  grass.position.z=cz;grass.receiveShadow=true;grass.name='Boisko i bieżnia';parent.add(grass);
  // (the makieta's whole stud plate is left out in the game: a million triangles; the pitch has its own studs)
  if(!parent.userData.low)ringStuds(parent,turf.image,px);
}

// Studs on the ring right around the game's pitch: the grass between the pitch and the track, the cinder
// track and the paved strip by the rail, one 6-sided pin per 0.6 cell in the colour painted under it.
export const RING_STUDS={pitchX:27.45,pitchZ:17.8,outer:TO+2.4};
function ringStuds(parent,canvas,px){
  const {pitchX,pitchZ,outer}=RING_STUDS;
  const data=canvas.getContext('2d').getImageData(0,0,canvas.width,canvas.height).data;
  const cells=[];
  for(let i=0;i<cols;i++) for(let j=0;j<rows;j++){
    const x=(i+.5)*.6-width/2,z=(j+.5)*.6-depth/2+cz;
    if(Math.abs(x)<pitchX&&Math.abs(z)<pitchZ)continue;
    if(track(x,z)>outer)continue;
    const u=Math.round((x+width/2)*px),v=Math.round((z+depth/2-cz)*px);
    const k=(v*canvas.width+u)*4;
    cells.push([x,z,data[k],data[k+1],data[k+2]]);
  }
  // (no bottom cap: nobody sees it; 18 triangles a pin, about 150 thousand for the ring)
  const side=new T.CylinderGeometry(.177,.185,.115,6,1,true),cap=new T.CircleGeometry(.177,6);
  cap.rotateX(-Math.PI/2).rotateY(Math.PI/2).translate(0,.0575,0);
  const pin=mergeGeometries([side,cap]);side.dispose();cap.dispose();
  const studs=new T.InstancedMesh(pin,new T.MeshStandardMaterial({roughness:.74}),cells.length);
  const m=new T.Matrix4(),c=new T.Color();
  cells.forEach(([x,z,r,g,b],n)=>{
    studs.setMatrixAt(n,m.makeTranslation(x,.0575,z));
    studs.setColorAt(n,c.setRGB(r/255*1.04,g/255*1.04,b/255*1.04,T.SRGBColorSpace));
  });
  studs.name='Boisko i bieżnia • wypustki';
  studs.receiveShadow=true;
  parent.add(studs);
  return studs;
}

function field(parent){
  const b=new Bricks(parent,'Barierka bieżni');
  const white=0xfff8db;
  // Low outer rail, broken where the footpath leads to the main entrance.
  const pts=[],R=TO+.3;
  for(const s of [1,-1]){
    for(let i=0;i<16;i++)pts.push([s*(-TC+i*2*TC/16),-s*R]);
    for(let i=0;i<32;i++)pts.push([s*(TC+R*Math.sin(i*Math.PI/32)),-s*R*Math.cos(i*Math.PI/32)]);
  }
  pts.forEach(([x,z],i)=>{
    const [u,v]=pts[(i+1)%pts.length];
    if(z<-.68*R&&x>-TC-6&&x<TC+17.5)return;
    b.box(x,z,.115,.115,0,.85,0xf3ebcd);
    b.beam([x,.81,z],[u,.81,v],.092,.092,white);
  });
  b.finish();
}

function fence(parent){
  const b=new Bricks(parent,'Płot i wejście');
  const run=(x,z,u,v)=>{
    const n=Math.round(Math.hypot(u-x,v-z)/.6),a=Math.atan2(z-v,u-x);
    for(let i=0;i<n;i++){
      const k=(i+.5)/n;
      const px=x+(u-x)*k,pz=z+(v-z)*k,tone=.68+b.rng()*.41;
      const gap=peepers.find(([gx,gz])=>Math.hypot(gx-px,gz-pz)<.05);
      if(gap){
        const h=gap[2];
        b.box(px,pz,.59,.22,0,h-.172,0x81502f,false,a,tone);
        b.box(px,pz,.59,.22,h+.16,2.36-h,0x81502f,false,a,tone);
        for(const s of [-1,1])b.box(px+s*.26*Math.cos(a),pz-s*.26*Math.sin(a),.072,.22,h-.175,.34,0x81502f,false,a,tone);
      }else b.box(px,pz,.59,.22,0,2.51+b.rng()*.08,0x81502f,false,a,tone);
      if(i%6===0)b.box(x+(u-x)*k,z+(v-z)*k,.38,.42,0,2.84,0x59311f,false,a);
    }
    b.beam([x,2.54,z],[u,2.54,v],.14,.28,0x543322);
  };
  run(-FX,FB,FC,FB);run(FC,FB,FC,FG);run(FC,FG,GATE-3.48,FG);
  run(GATE+3.48,FG,FX,FG);run(-FX,FB,-FX,FF);run(FX,FG,FX,FF);run(-FX,FF,FX,FF);
  entrance(b,GATE,FG);
  b.finish();
}


function garden(parent){
  const b=new Bricks(parent,'Zieleń wokół parku'),rnd=random(1906);
  function tree(x,z,h){
    const c=[0x4a772e,0x6a8f31,0x426831,0x769336,0x467742,0x878e30][Math.floor(rnd()*6)];
    b.box(x,z,.85,.82,0,h*.67,0x624129);
    for(const s of [-1,1])b.beam([x,h*.25,z],[x+s*1.52,h*.56,z+.4],.38,.36,0x6d462a);
    for(let i=0;i<5;i++){
      const d=[3.6,4.8,4.2,3,1.8][i],w=d+(rnd()>.5?.6:0);
      b.box(x+(i%2?.3:0),z+(i%3?.3:0),w,d,h*(.36+i*.125),h*.127,c,i===4,0,.68+.13*i);
      if(i===1||i===2)for(const s of [-1,1])b.box(x+s*d*.46,z+.3,1.8,2.4,h*(.32+i*.13),h*.135,c,true,0,.8+rnd()*.38);
    }
  }
  for(let i=0;i<18;i++){
    const x=-51+i*6;
    if(x<GATE-8||x>GATE+8)tree(x,FB-3.6+rnd()*1.8,6+rnd()*7);
    if(i%5!==3)tree(x,FF+3.9+rnd()*.9,6+rnd()*7);
    if(!peepers.some(([u,v])=>v===FF&&Math.abs(u-x)<3.8))
      b.box(x,FF+1.6,5.97,1.8,0,1.5+rnd()*.6,0x537734,true);
  }
  // Luka w rzędzie drzew na wprost podglądaczy przy płocie.
  for(const s of [-1,1])for(let i=-2;i<=12;i++){
    const z=(s<0?-7.2:8.1)+(i-6)*6.4;
    if(z>FB+3&&z<FF&&i%4!==2)tree(s*(FX+2.8),z,6+rnd()*8);
  }
  for(const [x,z] of climbers){
    b.box(x,z,1.12,1.17,0,8.35,0x593721);
    for(const s of [-1,1]){
      const h=s>0?4.44:3.58;
      b.beam([x,1.93,z],[x+s*1.35,h-.26,z-.81],.43,.44,0x75502e);
      b.box(x+s*1.85,z-.81,2.62,.49,h-.42,.42,0x654024);
      b.beam([x+s*2.7,h-.26,z-.81],[x+s*3.46,7.88,z+.21],.36,.42,0x64412a);
      b.box(x+s*3.32,z,3.55,3.53,6.53,1.71,0x43652d,true);
      b.box(x+s*2.7,z+.5,4.14,4.2,8.13,1.92,0x608531,true);
      b.box(x+s*2.4,z+.5,3,3,10,1.08,0x779639,true);
    }
    b.box(x,z,4.8,5.4,7.2,3.36,0x53792f,true);
    b.box(x,z,3.6,4.2,10.56,1.38,0x779636,true);
  }
  // Loosely spaced copses, hedge islands and small flowering plants.
  for(let i=0;i<22;i++)for(let j=0;j<18;j++){
    const x=-75.2+i*7.26+rnd()*1.25,z=-67.2+j*7.29+rnd()*1.32;
    if(Math.abs(x)<FX+8&&Math.abs(z+6)<48.4||paths(x,z)<3.3)continue;
    if(rnd()<.68)tree(x,z,6.8+rnd()*8.6);
  }
  for(let i=0;i<650;i++){
    const x=-78.2+rnd()*156.4,z=-69.2+rnd()*126.4;
    if(Math.abs(x)<FX+.8&&Math.abs(z+6)<40.2||paths(x,z)<1.25)continue;
    const c=rnd()<.5?0x668530:0x426e34;
    b.box(x,z,1.77,1.17,.03,.52,c,true);
    if(rnd()<.56)b.box(x+.27,z,1.15,1.14,.55,.42,0x789836,true);
    else for(const s of [-1,1])b.box(x+s*.43,z+.2*s,.34,.34,.65,.25,rnd()<.5?0xffdb73:0xfff7ce);
  }
  // Round planting beds visible from above, beside the timber stand.
  for(let i=0;i<3;i++){
    const x=[GATE-4.8,GATE+5,GATE+8.8][i],z=FG-5;
    for(let k=0;k<12;k++){
      const a=k*Math.PI/6;
      b.box(x+1.33*Math.cos(a),z+1.33*Math.sin(a),.6,.6,0,.42,0x496d29,true);
    }
    b.box(x,z,1.2,1.2,0,.36,i===1?0xf0dda8:0xa62227,true);
  }
  b.finish();
}

// The gate's two leaves, shut for the match (scene/park1932.js setMatchMode; the film before it has the gate open
// and the queue going in): planks from the middle to the posts (entrance(): posts at GATE ±3.48), ledges and a
// brace on the outside face.
function gateDoors(parent){
  const b=new Bricks(parent,'Wrota bramy');
  for(const s of [-1,1]){
    for(let k=0;k<8;k++)b.box(GATE+s*(.2+k*.39),FG,.37,.14,.06,2.62+(k%2)*.1,0x81502f,false,0,.7+b.rng()*.38);
    for(const y of [.55,2.15])b.box(GATE+s*1.6,FG-.13,3,.1,y,.24,0x543322);
    b.beam([GATE+s*.35,.72,FG-.14],[GATE+s*2.85,2.2,FG-.14],.2,.08,0x543322);
  }
  return b.finish();
}

// Boisko ma wymiary boiska z gry (layout.js), a wszystko wokół jest w skali figurek.
export function parkGier({low=false}={}){
  const park=new T.Group();
  park.userData.compact=true;
  if(low)park.userData.low=true;
  park.name='Park Gier TS Wisła 1932';
  ground(park);field(park);grandstand(park);fence(park);garden(park);spectators(park);
  park.userData.crowdUniforms=park.children.find(c=>c.userData.uniforms)?.userData.uniforms||null;
  park.userData.gateDoors=gateDoors(park);
  return park;
}
