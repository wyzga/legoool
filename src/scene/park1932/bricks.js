// PARK GIER TS WISŁA 1932 (scene/park1932.js): skopiowane z makiety design/park-gier/src/bricks.js.
import * as T from 'three';

export const unit = .6;
const up = new T.Vector3(0,1,0);
const vector = p => new T.Vector3(...p);
export const yaw = a => new T.Quaternion().setFromAxisAngle(up,a);
export function random(seed) {
  return () => (seed = Math.imul(1664525, seed) + 1013904223 >>> 0) / 4294967296;
}

export function paint(name,w,h,draw) {
  const cv = document.createElement('canvas');
  cv.width=w; cv.height=h;
  const g=cv.getContext('2d');
  draw(g,w,h);
  const tex=new T.CanvasTexture(cv);
  tex.name=name; tex.colorSpace=T.SRGBColorSpace; tex.anisotropy=8;
  return tex;
}
export function decal(parent,name,map,w,h,p,rot=0) {
  const mesh=new T.Mesh(new T.PlaneGeometry(w,h),new T.MeshStandardMaterial({map,roughness:.5,alphaTest:.4}));
  mesh.name=name; mesh.position.set(...p); mesh.rotation.y=rot;
  parent.add(mesh);
  return mesh;
}
export function star(g,x,y,r) {
  g.beginPath();
  for(let i=0;i<10;i++){
    const a=i*Math.PI/5-Math.PI/2, d=i%2?r*.41:r;
    g.lineTo(x+d*Math.cos(a),y+d*Math.sin(a));
  }
  g.closePath(); g.fill();
}

// One indexed mesh per architectural part. Small gaps between courses stay
// visible even when the studio's contact shadows are turned off.
export class Bricks {
  constructor(parent,name) {
    this.root=new T.Group();
    this.root.name=name; parent.add(this.root);
    this.pos=[];this.norm=[];this.col=[];this.idx=[];this.studs=[];
    this.cube=new T.BoxGeometry();
    this.rng=random(1906);
    this.low=Boolean(parent.userData?.low); // (the game on a weaker device: no studs)
  }
  solid(geo,x,y,z,w,h,d,color,rot=0,tone=1) {
    const {position,normal}=geo.attributes;
    const q=typeof rot==='number'?yaw(rot):rot;
    const n0=this.pos.length/3, v=new T.Vector3();
    const c=new T.Color(color).multiplyScalar(tone);
    for(let i=0;i<position.count;i++){
      v.fromBufferAttribute(position,i).multiply({x:w,y:h,z:d}).applyQuaternion(q);
      this.pos.push(x+v.x,y+v.y,z+v.z);
      v.fromBufferAttribute(normal,i).applyQuaternion(q);
      this.norm.push(v.x,v.y,v.z);
      this.col.push(c.r,c.g,c.b);
    }
    const ids=geo.index?.array;
    for(let i=0;i<(ids?ids.length:position.count);i++)this.idx.push(n0+(ids?ids[i]:i));
  }
  // Coordinates use the bottom of the brick and the centre of its footprint.
  box(x,z,w,d,y,h,color,stud=false,rot=0,tone=1){
    this.solid(this.cube,x,y+h/2,z,w,h,d,color,rot,tone);
    if(!stud)return;
    const nx=Math.round(w/unit),nz=Math.round(d/unit);
    const ca=Math.cos(rot),sa=Math.sin(rot);
    for(let i=0;i<nx;i++)for(let j=0;j<nz;j++){
      const u=(i-(nx-1)/2)*unit,v=(j-(nz-1)/2)*unit;
      this.stud(x+u*ca+v*sa,y+h,z+v*ca-u*sa,color,tone);
    }
  }
  stud(x,y,z,color,tone=1){
    this.studs.push([x,y,z,new T.Color(color).multiplyScalar(tone)]);
  }
  beam(a,b,w,d,color) {
    const delta=vector(b).sub(vector(a)), len=delta.length();
    const p=vector(a).lerp(vector(b),.5);
    this.solid(this.cube,p.x,p.y,p.z,w,len,d,color,new T.Quaternion().setFromUnitVectors(up,delta.normalize()));
  }
  // Moulded sloped roof tiles and ornamental plates.
  face(vs,color){
    const base=this.pos.length/3;
    const n=new T.Triangle(...vs.slice(0,3).map(vector)).getNormal(new T.Vector3());
    const c=new T.Color(color);
    for(const v of vs){
      this.pos.push(...v);this.norm.push(n.x,n.y,n.z);this.col.push(c.r,c.g,c.b);
    }
    for(let i=1;i<vs.length-1;i++)this.idx.push(base,base+i,base+i+1);
  }
  finish(){
    const geo=new T.BufferGeometry();
    for(const [k,v] of [['position',this.pos],['normal',this.norm],['color',this.col]])
      geo.setAttribute(k,new T.Float32BufferAttribute(v,3));
    geo.setIndex(this.idx);
    geo.computeBoundingSphere();
    const mat=new T.MeshStandardMaterial({vertexColors:true,roughness:.55,side:T.DoubleSide});
    const mesh=new T.Mesh(geo,mat);
    mesh.name=this.root.name+' • klocki';
    mesh.castShadow=mesh.receiveShadow=true;
    this.root.add(mesh);
    this.cube.dispose();
    if(this.studs.length&&!this.low) {
      const pin=new T.CylinderGeometry(.177,.185,.115,6,1,false); // (6 sides in the game: 14 in the makieta)
      const studs=new T.InstancedMesh(pin,new T.MeshStandardMaterial({roughness:.42}),this.studs.length);
      const m=new T.Matrix4();
      this.studs.forEach(([x,y,z,c],i)=>{
        studs.setMatrixAt(i,m.makeTranslation(x,y+.055,z));
        studs.setColorAt(i,c);
      });
      studs.name=this.root.name+' • wypustki';
      studs.receiveShadow=true;studs.castShadow=true;
      this.root.add(studs);
    }
    return this.root;
  }
}

