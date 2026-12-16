// PARK GIER TS WISŁA 1932 (scene/park1932.js): skopiowane z makiety design/park-gier/src/crowd.js.
import * as T from 'three';
import {random,yaw} from './bricks.js';
import {TC,TR,TW,STAND_Z,FF,FX,GATE,FG} from './layout.js';

// The opening is cut in the same plank that the onlooker is facing.
// Heights are the eye line above the grass, including the baseplate studs.
// Each opening sits in the middle of a 0.6 plank of the fence (layout.js FX, FF).
export const peepers=[
  [-53.4,-8.1,1.67],[-53.4,-6.3,1.27],[-53.4,12.9,1.56],
  [53.4,6.3,1.66],[53.4,8.1,1.34],[53.4,9.9,1.58],[53.4,-12.3,1.61],
  [-12.9,33,1.58],[-11.1,33,1.27],[16.5,33,1.67]
];
export const climbers=[[-40.7,23.2],[-45.2,-21.2],[40.7,23.2],[46.2,-23.2],[-29.2,29.8]];
const dark=0x241d1c, white=0xfff0d7,red=0x961e28;
const coats=[0x333237,0x44332a,0x344452,0x252631,0x56514a,0x4e4934,0x694937,0x695a4c,0x504434,0x434b50,0x233440,0x35312d];
const fabrics=[0x884234,0x4a6971,0x395a4e,0x794458,0x894834,0x435064,0x946737,0x603649];
const hair=[0x3e2d22,0x271f1a,0x5d3925,0xa96534,0x83512c,0x574034,0x91786a];
const skin=[0xe6a66f,0xe9b084,0xf2bc8e,0xedc299,0xd39872,0xeeb880];
const vec=(x,y,z)=>new T.Vector3(x,y,z);

export function spectators(parent){
  const rnd=random(1910),pick=a=>a[Math.floor(rnd()*a.length)];
  const crowd=new T.Group();
  crowd.name='Mecz • publiczność w strojach z okolic 1910 roku';
  parent.add(crowd);
  const shapes={
    block:new T.BoxGeometry(),round:new T.BoxGeometry() /* (the makieta: a rounded box, 9x the triangles) */,
    button:new T.CylinderGeometry(.5,.5,1,12),skirt:new T.CylinderGeometry(.325,.52,1,8),
    dome:new T.SphereGeometry(.5,12,7),cap:new T.CylinderGeometry(.35,.52,1,10)
  };
  // (bucket: the queue at the gate and the people already in by kickoff are their own meshes: scene/park1932.js
  // setMatchMode shows one or the other)
  const batches=new Map(),up=vec(0,1,0);
  let bucket='';
  let count=0;
  function person(x,y,z,a,scale,pose='stand',child=false){
    const sitting=pose==='sit'||pose==='tree',peek=pose==='peek',walking=pose==='walk';
    const female=!child&&!peek&&rnd()<.22;
    const style=child||peek?0:pick([0,0,1,1,2,2,3,4,5]);
    const suit=pick(coats),tie=pick([red,0x2d3948,0x553535,dark]),sk=pick(skin),locks=pick(hair);
    const bottom=female?pick(fabrics):rnd()<.62?suit:pick(coats);
    const shirt=female?(rnd()<.56?white:bottom):rnd()<.15||child?pick([white,0xd9c8a9,0xc0c6c0]):suit;
    const rot=yaw(a),base=vec(x,y-(sitting?.70*scale:0),z);
    function piece(shape,c,u,v,w,dx,dy,dz,q){
      const offset=vec(u,v,w).multiplyScalar(scale).applyQuaternion(rot).add(base);
      const mat=new T.Matrix4().compose(offset,q?rot.clone().multiply(q):rot,vec(dx,dy,dz).multiplyScalar(scale));
      const key=bucket+shape;
      if(!batches.has(key))batches.set(key,[]);
      batches.get(key).push([mat,c,x,y,z,scale,pose,a]);
    }
    const block=(...p)=>piece('block',...p),soft=(...p)=>piece('round',...p);
    function rod(c,A,B,w,d=w){
      const dir=B.clone().sub(A),mid=A.clone().lerp(B,.5),len=dir.length();
      piece('round',c,...mid.toArray(),w,len+.055,d,new T.Quaternion().setFromUnitVectors(up,dir.normalize()));
    }
    count++;
    const wave=!peek&&!walking&&!sitting&&rnd()<.11,step=0; // (the queue walks in the shader: legs and arms swing)
    for(const s of [-1,1]){
      const knee=sitting?.315:0;
      if(sitting)soft(bottom,s*.134,.797,.145,.255,.195,.51);
      else if(!female)soft(bottom,s*.135,.606,-step*s*.35,.251,.414,.29);
      if(!female||sitting)rod(bottom,vec(s*.135,.155,knee+step*s),vec(s*.135,sitting?.79:.49,knee),.226,.252);
      soft(dark,s*.135,.082,knee+.058+step*s,.253,.164,.385);
    }
    if(female){
      if(!sitting)piece('skirt',bottom,0,.49,0,.81,.74,.72);
      else soft(bottom,0,.76,.14,.56,.27,.54);
    }
    soft(bottom,0,.835,0,.52,.225,.33);
    soft(shirt,0,1.142,0,.554,.544,.36);
    block(bottom,0,.922,0,.563,.066,.372);
    block(white,0,1.33,.183,.21,.159,.022);
    if(female){
      block(tie,0,1.312,.205,.135,.062,.032);
      block(0xf0cd88,0,1.316,.223,.047,.049,.015);
    }else{
      if(style%2)block(tie,0,1.348,.203,.18,.066,.027);
      else block(tie,0,1.255,.204,.062,.228,.029);
      for(const s of [-1,1])rod(suit,vec(.15*s,1.38,.191),vec(.04*s,1.15,.191),.077,.046);
      for(const v of [1.01,1.106])block(0xd0a466,0,v,.19,.031,.034,.02);
    }
    for(const s of [-1,1]){
      const shoulder=vec(s*.332,1.314,0),elbow=vec(s*.363,1.06,.08);
      let hand=vec(s*.34,.87,.13+s*step);
      if(peek){elbow.set(s*.41,1.23,.13);hand.set(s*.343,1.53,.302)}
      else if(sitting){hand.set(s*.218,1.003,.335);elbow.z=.116}
      else if(wave&&s>0){elbow.set(.41,1.53,.032);hand.set(.44,1.811,.146)}
      else if(!walking&&rnd()<.18)hand.set(.185*s,1.22,.32);
      rod(shirt,shoulder,elbow,.188);
      rod(shirt,elbow,hand,.166);
      soft(sk,...hand.toArray(),.169,.184,.174);
    }
    const face=peek?.076:0;
    soft(sk,0,1.661,face,.583,.533,.535);
    soft(locks,0,1.88,face-.019,.615,.164,.576);
    soft(locks,0,1.737,face-.215,.592,.272,.145);
    for(const s of [-1,1]){
      soft(0x231912,s*.122,1.674,face+.266,.054,.083,.024);
      block(white,s*.122-.008,1.69,face+.28,.02,.018,.006);
      soft(locks,s*.265,1.809,face-.05,.069,.162,.384);
    }
    soft(dark,0,1.525,face+.27,.123,.022,.013);
    if(!female&&!child&&rnd()<.29)for(const s of [-1,1])
      rod(locks,vec(.025*s,1.585,face+.274),vec(.108*s,1.562,face+.274),.036,.025);
    if(female||style===2||style===3){
      // Straw boaters and wide ribbon-trimmed hats.
      const hat=female?pick([0xdec493,0xf4daad,bottom,0xd2a568]):0xe0b876;
      piece('button',hat,0,1.955,0,female?.895:.774,.057,.755);
      piece('button',hat,0,2.053,0,.569,.173,.552);
      piece('button',tie,0,2.016,0,.582,.066,.566);
      if(female){
        piece('dome',locks,0,1.63,-.256,.476,.393,.293);
        for(let i=0;i<3;i++)soft(i?red:white,.26,2.047+i*.037,.134-i*.072,.104,.115,.118);
      }
    }else if(style===1||style===4){
      const felt=pick([dark,0x2e2f30,0x463729]);
      piece('button',felt,0,1.934,0,.743,.058,.686);
      if(style===4)piece('button',felt,0,2.075,0,.556,.267,.514);
      else piece('dome',felt,0,1.978,0,.622,.416,.602);
      piece('button',0x584139,0,1.999,0,.62,.06,.584);
    }else if(style===0){
      const tweed=child?pick([0x756047,0x374151,0x5e4936]):pick(coats);
      soft(tweed,0,1.87,face+.236,.464,.06,.265);
      piece('cap',tweed,0,1.949,face+.017,.676,.158,.618,new T.Quaternion().setFromAxisAngle(vec(1,0,0),.15));
    }
  }

  for(let row=0;row<12;row++){
    for(let i=-9;i<=9;i++){
      if(Math.abs(i)===4||rnd()<.052)continue;
      person(i*.99,.64+.48*row,-42.9+STAND_Z-.87*row,-i*.013+rnd()*.16-.08,.882+rnd()*.084,'sit');
    }
    for(const s of [-1,1])for(const [start,n] of [[11.2,6],[18.9,6]])for(let i=0;i<n;i++){
      if(rnd()<.086)continue;
      const x=s*(start+i*.98);
      if(Math.abs(x)>21.3&&row<3)continue;
      person(x,2.306+.36*row,-44.12+STAND_Z-.78*row,-s*(.07+rnd()*.17),.82+rnd()*.08,'sit',rnd()<.065);
    }
  }
  // Visitors gather in clusters, leaving open stretches of rail and the gate clear.
  for(const s of [-1,1]){
    for(let row=0;row<3;row++){
      const n=81+row*3,r0=TR+TW+.97;
      for(let i=0;i<n;i++){
        const angle=Math.PI*(i+.33)/n,r=r0+row*1.04+rnd()*.19;
        const x=s*(TC+r*Math.sin(angle)),z=-r*Math.cos(angle);
        if(z< -r0+3.2||z< -14.2&&s>0||rnd()>.81-row*.21)continue;
        if(climbers.some(([u,v])=>Math.hypot(x-u,z-v)<3.8))continue;
        const kid=!row&&rnd()<.16;
        person(x,.093,z,Math.atan2(-x,-z)+(rnd()-.5)*.51,kid?.68+rnd()*.095:.87+rnd()*.145,'stand',kid);
      }
      for(let i=0;i<18;i++){
        if(rnd()>.91-row*.2||i===7||i===8||i===13)continue;
        const x=s*(.6+1.068*i),kid=!row&&rnd()<.13;
        person(x,.093,r0+.01+row*1.065+rnd()*.155,Math.PI+x*.013+rnd()*.33-.165,kid?.73:.89+rnd()*.137,'stand',kid);
      }
    }
  }
  for(const [x,z,h] of peepers){
    const side=z===FF?0:Math.sign(x);
    const gap=.117+.358*(h-.092)/1.674;
    person(x+side*gap,.092,z+(side?0:gap),side?-side*Math.PI/2:Math.PI,(h-.092)/1.674,'peek',h<1.4);
  }
  for(const [x,z] of climbers){
    for(const s of [-1,1]){
      const u=x+s*1.82,v=z-.81-Math.sign(z)*.195;
      person(u,(s===1?4.44:3.58),v,Math.atan2(-u*.46,-v),.765+s*.042,'tree',true);
    }
  }
  bucket='queue:';
  for(let j=0;j<20;j++){
    const z=FG-22.4+1.78*j;
    if(Math.abs(z-FG)<2.1)continue;
    for(let i=0;i<2+(j%3);i++){
      const x=GATE-.2+(i-1)*1.13+rnd()*.22;
      person(x,.092,z+rnd()*.4,z<FG+.4?0:-.96,.81+rnd()*.22,'walk',i===3);
    }
  }
  // THE MATCH (scene/park1932.js setMatchMode): the queue is in by kickoff and the gate is shut: on the rail
  // by the gate (the stretch the path from the gate keeps clear before the match) and two rows more behind it
  bucket='inside:';
  for(let row=0;row<5;row++){
    const n=81+row*3,r0=TR+TW+.97;
    for(let i=0;i<n;i++){
      const angle=Math.PI*(i+.33)/n,r=r0+row*1.04+rnd()*.19;
      const x=TC+r*Math.sin(angle),z=-r*Math.cos(angle);
      if(z>=-14.2||z< -29.4||x>FX-1.2||rnd()>.86-row*.12)continue;
      if(climbers.some(([u,v])=>Math.hypot(x-u,z-v)<3.8))continue;
      const kid=!row&&rnd()<.16;
      person(x,.093,z,Math.atan2(-x,-z)+(rnd()-.5)*.51,kid?.68+rnd()*.095:.87+rnd()*.145,'stand',kid);
    }
  }
  bucket='';
  const groups={};
  for(const name of ['queue','inside']){
    groups[name]=new T.Group();
    groups[name].name='Kibice • '+(name==='queue'?'kolejka do bramy':'już w środku');
    crowd.add(groups[name]);
  }
  parent.userData.crowdQueue=groups.queue;
  parent.userData.crowdInside=groups.inside;
  // THE CROWD ALIVE (the makieta's film.js, here always): every figure sways and bobs a little round its own feet
  // (crowdPivot: its feet, its scale or -1 for an onlooker at the fence, who moves as a whole), out of step with
  // the next; the queue shuffles on to the gate (crowdWalk: its heading; uQueueT: the film's clock, three places a
  // cycle so the rows repeat); uCheer: up on their toes for the teams. crowd.userData.uniforms (scene/park1932.js).
  const uniforms={uCrowdT:{value:0},uQueueT:{value:0},uCheer:{value:0}};
  crowd.userData.uniforms=uniforms;
  const alive=(material)=>{
    material.onBeforeCompile=(shader)=>{
      Object.assign(shader.uniforms,uniforms);
      shader.vertexShader=['uniform float uCrowdT;','uniform float uQueueT;','uniform float uCheer;','attribute vec4 crowdPivot;','attribute vec2 crowdWalk;',''].join('\n')+
        shader.vertexShader.replace('#include <project_vertex>',`
          vec4 mvPosition=vec4(transformed,1.);
          #ifdef USE_INSTANCING
            mvPosition=instanceMatrix*mvPosition;
          #endif
          float phase=dot(crowdPivot.xz,vec2(4.21,3.55));
          float level=clamp((mvPosition.y-crowdPivot.y)*.71,0.,1.);
          level=mix(level,.39,step(crowdPivot.w,0.));
          float pace=1.+.28*sin(phase*1.7);
          mvPosition.x+=.075*level*sin(uCrowdT*2.7*pace+phase);
          mvPosition.z+=.055*level*cos(uCrowdT*2.23*pace+phase);
          mvPosition.y+=.06*level*max(0.,sin(uCrowdT*4.8*pace+phase*.91))*(1.+3.*uCheer);
          float walking=step(.001,abs(crowdWalk.x)+abs(crowdWalk.y));
          if(walking>0.){
            // a real step: each leg swings from the hip, the arm on its other side from the shoulder, in time
            // with the shuffle to the gate (0.6 m/s, a stride of about 1.1 m); the body rides up over each step
            vec3 centre=crowdPivot.xyz;
            #ifdef USE_INSTANCING
              centre=instanceMatrix[3].xyz;
            #endif
            float s=max(crowdPivot.w,.1);
            vec2 right=vec2(crowdWalk.y,-crowdWalk.x);
            float lat=dot(centre.xz-crowdPivot.xz,right)/s;
            float stride=uQueueT*3.5+phase;
            float swing=.34*sin(stride);
            float leg=abs(lat)<.25?sign(lat)*smoothstep(.03,.1,abs(lat)):0.;
            float arm=abs(lat)>=.25?-sign(lat):0.;
            float hip=crowdPivot.y+.9*s,shoulder=crowdPivot.y+1.31*s;
            float dl=max(0.,hip-mvPosition.y),da=max(0.,shoulder-mvPosition.y);
            float a=leg*swing,b=arm*swing*.8;
            mvPosition.xz+=crowdWalk*(dl*sin(a)+da*sin(b));
            mvPosition.y+=dl*(1.-cos(a))+da*(1.-cos(b));
            mvPosition.y+=.035*s*abs(cos(stride));
          }
          mvPosition.xz+=walking*crowdWalk*mod(uQueueT*.6,5.34);
          mvPosition=modelViewMatrix*mvPosition;
          gl_Position=projectionMatrix*mvPosition;`);
    };
    material.customProgramCacheKey=()=>'park1932-crowd';
    return material;
  };
  for(const [key,parts] of batches){
    const [group,shape]=key.includes(':')?key.split(':'):['',key];
    const mesh=new T.InstancedMesh(shapes[shape].clone(),alive(new T.MeshStandardMaterial({roughness:.43})),parts.length);
    mesh.geometry.setAttribute('crowdPivot',new T.InstancedBufferAttribute(new Float32Array(
      parts.flatMap(([, ,x,y,z,scale,pose])=>[x,y,z,pose==='peek'?-1:scale])
    ),4));
    mesh.geometry.setAttribute('crowdWalk',new T.InstancedBufferAttribute(new Float32Array(
      parts.flatMap(([, , , , , , pose,a])=>pose==='walk'?[Math.sin(a),Math.cos(a)]:[0,0])
    ),2));
    mesh.frustumCulled=false; // (the sway moves them past their bounds a little)
    parts.forEach(([m,c],i)=>{mesh.setMatrixAt(i,m);mesh.setColorAt(i,new T.Color(c))});
    mesh.name='Kibice • '+shape;mesh.castShadow=mesh.receiveShadow=true;(group?groups[group]:crowd).add(mesh);
  }
  for(const g of Object.values(shapes))g.dispose();
  crowd.userData.spectators=count;
}
