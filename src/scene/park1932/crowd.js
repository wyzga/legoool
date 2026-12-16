// PARK GIER TS WISŁA 1932 (scene/park1932.js): the crowd's places from the makieta (design/park-gier/src/crowd.js):
// the benches of the grandstand, the people along the rail, the boys up the trees, the onlookers at the knot holes
// of the fence, the queue at the gate and the people already in by the gate. The figures are the game's own crowd
// (the same Klocuch fans as Reymonta 1979: crowd.js StadiumCrowd on the shared FanKit; park1932.js parkSeats and
// createParkFanLook); the queue walks in the film before the match (park1932/queueFans.js).
import {random} from './bricks.js';
import {standSeats1936} from './stand1936.js';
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

// 1936: the standing crowd follows the outside rail from the straight opposite
// the grandstand round both ends. Stagger whole rows, including at the bends.
function jubileeRail(person, density) {
  const rnd = random(19360524);
  const rows = density === 'low' ? 3 : 5;
  for (let row = 0; row < rows; row++) {
    const r = TR + TW + 1 + row * 0.97;
    const end = TC + r * Math.acos(-23 / r);
    for (let i = -Math.floor(end); i < end; i++) {
      const d = i + (row % 2 ? 0.75 : 0.25) + (rnd() - 0.5) * 0.08;
      const bend = Math.max(0, Math.abs(d) - TC) / r;
      const radius = r + (rnd() - 0.5) * 0.1;
      const x = Math.sign(d) * (Math.min(Math.abs(d), TC) + radius * Math.sin(bend));
      const z = radius * Math.cos(bend);
      if (z < -16 && x > 0 && x < GATE + 3.5) continue;
      if (climbers.some(([u, v]) => Math.hypot(x - u, z - v) < 1.4)) continue;
      const child = !row && rnd() < 0.14;
      const scale = child ? 0.71 : 0.85 + rnd() * 0.09 + row * 0.012;
      person(x, 0.093, z, Math.atan2(-x, -z) + (rnd() - 0.5) * 0.36, scale, 'stand', child);
    }
  }
}

/**
 * Every spectator of the makieta (its metres, the grandstand at -z): { x, y, z, a (yaw, 0 = facing +z), scale (the
 * makieta figure's: ~2 m tall at 1), pose ('sit' | 'tree' | 'stand' | 'peek' | 'walk'), child, group ('' | 'queue' |
 * 'inside') }. y: the seat for 'sit' / 'tree', the feet otherwise.
 */
export function crowdPlaces(venue = 'park1932', density = 'high'){
  const rnd=random(1910);
  const places=[];
  let group='';
  const person=(x,y,z,a,scale,pose='stand',child=false)=>places.push({x,y,z,a,scale,pose,child,group});
  // the grandstand: twelve rows of benches, the aisles left clear
  if(venue === 'park1936') standSeats1936(person);
  else for(let row=0;row<12;row++){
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
  // The earlier derby has scattered groups along the rail.
  if(venue === 'park1936') jubileeRail(person, density);
  else for(const s of [-1,1]){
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
  // the onlookers outside, pressed to their knot holes (facing the plank)
  for(const [x,z,h] of peepers){
    const side=z===FF?0:Math.sign(x);
    person(x+side*.4,.092,z+(side?0:.4),side?-side*Math.PI/2:Math.PI,(h-.092)/1.674,'peek',h<1.4);
  }
  // two boys on the branches of each climbing tree
  for(const [x,z] of climbers){
    for(const s of [-1,1]){
      const u=x+s*1.82,v=z-.81-Math.sign(z)*.195;
      person(u,(s===1?4.44:3.58),v,Math.atan2(-u*.46,-v),.765+s*.042,'tree',true);
    }
  }
  // the queue outside the gate (the film before the match: it walks in)
  group='queue';
  for(let j=0;j<20;j++){
    const z=FG-22.4+1.78*j;
    if(Math.abs(z-FG)<2.1)continue;
    for(let i=0;i<2+(j%3);i++){
      const x=GATE-.2+(i-1)*1.13+rnd()*.22;
      person(x,.092,z+rnd()*.4,z<FG+.4?0:-.96,.81+rnd()*.22,'walk',i===3);
    }
  }
  if(venue === 'park1936') return places; // the bends already reach the gate
  // the people already in, on the rail by the gate (the stretch the path from the gate keeps clear) and behind it
  group='inside';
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
  return places;
}
