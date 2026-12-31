import * as THREE from 'three';

export interface AnimeBaseMeshOptions {
  toon?: boolean;
  color?: THREE.ColorRepresentation;
  wireframe?: boolean;
}

type Ring = { y:number; rx:number; rz:number; z?:number };

const BODY: Ring[] = [
  {y:.72,rx:.135,rz:.075,z:-.005},{y:.78,rx:.15,rz:.105,z:-.005},
  {y:.85,rx:.14,rz:.09},{y:.91,rx:.115,rz:.075,z:.005},
  {y:.98,rx:.09,rz:.065,z:.01},{y:1.05,rx:.10,rz:.075},
  {y:1.12,rx:.11,rz:.085},{y:1.18,rx:.12,rz:.08},
  {y:1.24,rx:.13,rz:.07},{y:1.28,rx:.13,rz:.065},
  {y:1.31,rx:.055,rz:.045,z:.005},{y:1.34,rx:.037,rz:.035,z:.01},
  {y:1.38,rx:.035,rz:.034,z:.01}
];
const HEAD: Ring[] = [
  {y:1.37,rx:.04,rz:.055,z:.015},{y:1.39,rx:.055,rz:.075,z:.015},
  {y:1.42,rx:.078,rz:.09,z:.01},{y:1.46,rx:.092,rz:.095},
  {y:1.50,rx:.095,rz:.10},{y:1.54,rx:.085,rz:.095,z:-.005},
  {y:1.57,rx:.065,rz:.075,z:-.005},{y:1.59,rx:.035,rz:.04,z:-.005}
];

function latheProfile(profile:Ring[], segments=24, frontDetail=false) {
  const positions:number[]=[];
  const indices:number[]=[];
  for (const p of profile) for(let i=0;i<segments;i++){
    const a=i/segments*Math.PI*2, c=Math.cos(a), s=Math.sin(a);
    let z=(p.z??0)+(c>=0?p.rz:p.rz*.98)*c;
    if(frontDetail && c>.7 && p.y>1.4 && p.y<1.47) z+=.004*Math.pow((c-.7)/.3,2);
    positions.push(p.rx*s,p.y,z);
  }
  for(let j=0;j<profile.length-1;j++) for(let i=0;i<segments;i++){
    const a=j*segments+i,b=j*segments+(i+1)%segments,c=(j+1)*segments+(i+1)%segments,d=(j+1)*segments+i;
    indices.push(a,b,c,a,c,d);
  }
  const g=new THREE.BufferGeometry();
  g.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));
  g.setIndex(indices); g.computeVertexNormals(); return g;
}
function addEllipsoid(g:THREE.BufferGeometry, x:number,y:number,z:number,sx:number,sy:number,sz:number) {
  const e=new THREE.SphereGeometry(1,16,12);
  e.scale(sx,sy,sz); e.translate(x,y,z); g.computeBoundingBox();
  const merged=THREE.BufferGeometryUtils?.mergeGeometries;
  return e;
}
function capsuleBetween(a:THREE.Vector3,b:THREE.Vector3,r:number,radial=10) {
  const d=new THREE.Vector3().subVectors(b,a), len=d.length();
  const g=new THREE.CapsuleGeometry(r,Math.max(.001,len-2*r),4,radial);
  g.quaternion.setFromUnitVectors(new THREE.Vector3(0,1,0),d.normalize());
  g.position.copy(a).add(b).multiplyScalar(.5); return g;
}
function makeGradient() {
  const data=new Uint8Array([138,130,145,255,218,206,208,255,255,252,250,255]);
  const tex=new THREE.DataTexture(data,3,1,THREE.RGBAFormat);
  tex.minFilter=THREE.NearestFilter; tex.magFilter=THREE.NearestFilter; tex.needsUpdate=true; return tex;
}

export function createAnimeBaseGeometry(): THREE.BufferGeometry {
  const geometries:THREE.BufferGeometry[]=[latheProfile(BODY),latheProfile(HEAD,24,true)];
  const sphere=(x:number,y:number,z:number,sx:number,sy:number,sz:number)=>{
    const g=new THREE.SphereGeometry(1,16,12); g.scale(sx,sy,sz); g.position.set(x,y,z); geometries.push(g);
  };
  // Limbs and hands, mirrored around the character's center.
  for(const side of [-1,1]){
    sphere(side*.075,.57,-.005,.052,.22,.055);
    sphere(side*.06,.34,-.01,.041,.16,.043);
    sphere(side*.06,.105,.025,.035,.10,.075);
    sphere(side*.06,.045,.065,.045,.04,.09);
    geometries.push(capsuleBetween(new THREE.Vector3(side*.13,1.24,-.005),new THREE.Vector3(side*.22,1.08,.005),.035));
    geometries.push(capsuleBetween(new THREE.Vector3(side*.22,1.08,.005),new THREE.Vector3(side*.285,.86,.025),.025));
    sphere(side*.29,.82,.025,.022,.035,.025);
    for(let i=0;i<4;i++) geometries.push(capsuleBetween(
      new THREE.Vector3(side*(.29+i*.002),.81,.035-i*.014),
      new THREE.Vector3(side*(.30+i*.002),.755,.035-i*.014),.006));
    sphere(side*.055,.405,-.012,.043,.105,.046);
  }
  // Bust, hip and shoes.
  sphere(-.052,1.12,.035,.052,.05,.05); sphere(.052,1.12,.035,.052,.05,.05);
  sphere(-.06,.04,.045,.045,.04,.09); sphere(.06,.04,.045,.045,.04,.09);
  const merged=THREE.BufferGeometryUtils?.mergeGeometries;
  // BufferGeometryUtils is not part of the core namespace; combine manually.
  const positions:number[]=[], indices:number[]=[]; let offset=0;
  for(const g of geometries){
    const p=g.getAttribute('position'); const idx=g.getIndex();
    for(let i=0;i<p.count;i++) positions.push(p.getX(i),p.getY(i),p.getZ(i));
    if(idx) for(let i=0;i<idx.count;i++) indices.push(idx.getX(i)+offset);
    else for(let i=0;i<p.count;i+=3) indices.push(offset+i,offset+i+1,offset+i+2);
    offset+=p.count; g.dispose();
  }
  const out=new THREE.BufferGeometry();
  out.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));
  out.setIndex(indices); out.computeVertexNormals(); out.computeBoundingBox(); out.computeBoundingSphere();
  return out;
}

export function createAnimeBaseMesh(options:AnimeBaseMeshOptions={}):THREE.Mesh {
  const {toon=true,color=0xf7dacb,wireframe=false}=options;
  const geometry=createAnimeBaseGeometry();
  const material=toon
    ? new THREE.MeshToonMaterial({color,gradientMap:makeGradient(),wireframe})
    : new THREE.MeshStandardMaterial({color,roughness:.65,metalness:0,wireframe});
  const mesh=new THREE.Mesh(geometry,material);
  mesh.name='AnimeGirlBaseMesh'; mesh.castShadow=true; mesh.receiveShadow=true; return mesh;
}
