import { cloneMeshData, makeEdgeKey } from './primitives';
import { EdgeKey, MeshData, MeshFace, MeshVertex, Vec3 } from './types';
import { getEdgeMap, getVertMap, computeFaceNormal, normalizeVec } from './meshOps';
const mix=(a:Vec3,b:Vec3,t:number):Vec3=>[a[0]+(b[0]-a[0])*t,a[1]+(b[1]-a[1])*t,a[2]+(b[2]-a[2])*t];
export function bevelEdgesFromMesh(mesh:MeshData,edgeKeys:EdgeKey[],amount:number,segments=1):MeshData{
 const selected=new Set(edgeKeys),edgeMap=getEdgeMap(mesh),valid=Array.from(selected).filter(k=>edgeMap.has(k));
 if(!valid.length)return cloneMeshData(mesh);
 const source=cloneMeshData(mesh),originalVerts=getVertMap(source),faceCornerPoints=new Map<number,Map<number,{incoming?:number;outgoing?:number}>>(),nextFaces:MeshFace[]=[],vertexCaps=new Map<number,number[]>(),clamped=Math.max(.005,Math.min(.45,amount)),segmentCount=Math.max(1,Math.min(16,Math.round(segments)));
 for(const face of source.faces){
  const n=face.vertIds.length,corners=new Map<number,{incoming?:number;outgoing?:number}>(),polygon:number[]=[];
  for(let i=0;i<n;i++){
   const prev=face.vertIds[(i+n-1)%n],current=face.vertIds[i],next=face.vertIds[(i+1)%n],v=originalVerts.get(current),pv=originalVerts.get(prev),nv=originalVerts.get(next);
   if(!v||!pv||!nv)continue;
   const corner:{incoming?:number;outgoing?:number}={};
   const incomingSelected=selected.has(makeEdgeKey(prev,current));
   const outgoingSelected=selected.has(makeEdgeKey(current,next));
   if(incomingSelected){
    const id=source.nextVertId++;
    source.vertices.push({id,pos:mix(v.pos,pv.pos,clamped)});
    corner.incoming=id;
    polygon.push(id);
   }else{
    polygon.push(current);
   }
   if(outgoingSelected){
    const id=source.nextVertId++;
    source.vertices.push({id,pos:mix(v.pos,nv.pos,clamped)});
    corner.outgoing=id;
    polygon.push(id);
   }else if(incomingSelected){
    // Keep the original corner for the untouched outgoing edge.
    // Without this vertex the neighboring face loses its shared edge.
    polygon.push(current);
   }
   corners.set(current,corner);
   const ids=vertexCaps.get(current)??[];if(corner.incoming!==undefined)ids.push(corner.incoming);if(corner.outgoing!==undefined)ids.push(corner.outgoing);if(ids.length)vertexCaps.set(current,ids);
  }
  const clean=polygon.filter((id,i)=>polygon.indexOf(id)===i);if(clean.length>=3)nextFaces.push({...face,vertIds:clean});
  faceCornerPoints.set(face.id,corners);
 }
 for(const key of valid){
  const info=edgeMap.get(key)!;if(info.faceIds.length!==2)continue;
  const [fa,fb]=info.faceIds,cA=faceCornerPoints.get(fa),cB=faceCornerPoints.get(fb),fA=mesh.faces.find(f=>f.id===fa),fB=mesh.faces.find(f=>f.id===fb);
  if(!cA||!cB||!fA||!fB)continue;
  const [a,b]=key.split(':').map(Number);
  const point=(corners:Map<number,{incoming?:number;outgoing?:number}>,face:MeshFace,v:number,other:number)=>{const c=corners.get(v),i=face.vertIds.indexOf(v);return face.vertIds[(i+1)%face.vertIds.length]===other?c?.outgoing:c?.incoming;};
  const aa=point(cA,fA,a,b),ba=point(cA,fA,b,a),ab=point(cB,fB,a,b),bb=point(cB,fB,b,a);
  if(aa!==undefined&&ba!==undefined&&ab!==undefined&&bb!==undefined){
   const rows:{a:number;b:number}[]=[{a:aa,b:ab}];
   const pa=source.vertices.find(v=>v.id===aa)?.pos,pb=source.vertices.find(v=>v.id===ab)?.pos,qa=source.vertices.find(v=>v.id===ba)?.pos,qb=source.vertices.find(v=>v.id===bb)?.pos;
   if(pa&&pb&&qa&&qb)for(let step=1;step<segmentCount;step++){
    const t=step/segmentCount,aId=source.nextVertId++,bId=source.nextVertId++;
    source.vertices.push({id:aId,pos:mix(pa,pb,t)},{id:bId,pos:mix(qa,qb,t)});
    rows.push({a:aId,b:bId});
    const capA=vertexCaps.get(a)??[];capA.push(aId);vertexCaps.set(a,capA);
    const capB=vertexCaps.get(b)??[];capB.push(bId);vertexCaps.set(b,capB);
   }
   rows.push({a:ba,b:bb});
   for(let step=0;step<rows.length-1;step++)source.faces.push({id:source.nextFaceId++,vertIds:[rows[step].a,rows[step+1].a,rows[step+1].b,rows[step].b]});
  }
 }
 for(const [vertexId,raw] of vertexCaps){
  const ids=Array.from(new Set(raw));
  const selectedDegree=valid.filter(key=>key.split(':').includes(String(vertexId))).length;
  if(selectedDegree===1&&ids.length===2)ids.push(vertexId);
  if(ids.length<3)continue;
  const center=originalVerts.get(vertexId)?.pos;if(!center)continue;
  const points=ids.map(id=>source.vertices.find(v=>v.id===id)).filter((v):v is MeshVertex=>Boolean(v));if(points.length<3)continue;
  const normal=normalizeVec(source.faces.filter(f=>f.vertIds.includes(vertexId)).reduce((s,f)=>{const n=computeFaceNormal(f,originalVerts);return [s[0]+n[0],s[1]+n[1],s[2]+n[2]] as Vec3;},[0,0,0] as Vec3));
  const axis:Vec3=Math.abs(normal[0])<.8?[1,0,0]:[0,1,0],u=normalizeVec([normal[1]*axis[2]-normal[2]*axis[1],normal[2]*axis[0]-normal[0]*axis[2],normal[0]*axis[1]-normal[1]*axis[0]]),v:Vec3=[normal[1]*u[2]-normal[2]*u[1],normal[2]*u[0]-normal[0]*u[2],normal[0]*u[1]-normal[1]*u[0]];
  const c:Vec3=points.reduce((s,p)=>[s[0]+p.pos[0]/points.length,s[1]+p.pos[1]/points.length,s[2]+p.pos[2]/points.length] as Vec3,[0,0,0] as Vec3);
  points.sort((p,q)=>{const angle=(p0:Vec3)=>Math.atan2((p0[0]-c[0])*v[0]+(p0[1]-c[1])*v[1]+(p0[2]-c[2])*v[2],(p0[0]-c[0])*u[0]+(p0[1]-c[1])*u[1]+(p0[2]-c[2])*u[2]);return angle(p.pos)-angle(q.pos);});
  source.faces.push({id:source.nextFaceId++,vertIds:points.map(p=>p.id)});
 }
 source.faces=nextFaces.concat(source.faces.filter(f=>f.id>=mesh.nextFaceId));const used=new Set(source.faces.flatMap(f=>f.vertIds));source.vertices=source.vertices.filter(v=>used.has(v.id));return source;
}
export function insetFacesFromMesh(mesh:MeshData,faceIds:number[],amount:number):MeshData{
 const source=cloneMeshData(mesh),selected=new Set(faceIds);if(!selected.size)return source;const factor=Math.max(.02,Math.min(.85,amount)),kept:MeshFace[]=[],added:MeshFace[]=[];
 for(const face of source.faces){
  if(!selected.has(face.id)||face.vertIds.length<3){kept.push(face);continue;}
  const points=face.vertIds.map(id=>source.vertices.find(v=>v.id===id)?.pos);if(points.some(p=>!p)){kept.push(face);continue;}
  const ps=points as Vec3[],center:Vec3=ps.reduce((s,p)=>[s[0]+p[0]/ps.length,s[1]+p[1]/ps.length,s[2]+p[2]/ps.length] as Vec3,[0,0,0] as Vec3);
  const inner=ps.map(p=>{const id=source.nextVertId++;source.vertices.push({id,pos:mix(p,center,factor)});return id;});
  for(let i=0;i<face.vertIds.length;i++){const j=(i+1)%face.vertIds.length;added.push({id:source.nextFaceId++,vertIds:[face.vertIds[i],face.vertIds[j],inner[j],inner[i]]});}
  kept.push({...face,vertIds:inner});
 }
 source.faces=kept.concat(added);return source;
}