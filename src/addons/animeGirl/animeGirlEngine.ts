/**
 * Anime girl (dewasa) — satu mesh tersambung, ditulis dalam TypeScript tanpa dependensi.
 * Jalankan:  node --experimental-strip-types animeGirl.ts      (Node 22.6+)
 *      atau:  npx tsx animeGirl.ts
 * Hasil:     anime_girl.glb
 */
import { MeshData } from '../../engine/types';

type V3 = [number, number, number];
type Name = "skin"|"top"|"skirt"|"belt"|"sock"|"shoe"|"sole"|"cuff"|"collar"|"hair"|"ribbon";
interface Part { name: Name; sdf: (x:number,y:number,z:number)=>number; lo: V3; hi: V3; k: number }

const clamp = (v:number,a=0,b=1) => v<a?a:v>b?b:v;
const hyp = Math.hypot;

// ---------- primitif SDF ----------
function ellipsoid(c:V3, r:V3) {
  const sdf = (x:number,y:number,z:number) => {
    const px=x-c[0], py=y-c[1], pz=z-c[2];
    const k0=hyp(px/r[0],py/r[1],pz/r[2]);
    const k1=hyp(px/r[0]**2,py/r[1]**2,pz/r[2]**2);
    return k0*(k0-1)/(k1+1e-9);
  };
  return { sdf, lo: c.map((v,i)=>v-r[i]) as V3, hi: c.map((v,i)=>v+r[i]) as V3 };
}
function cone(a:V3,b:V3,ra:number,rb:number,sx=1,sz=1) {
  const ax=a[0]/sx, ay=a[1], az=a[2]/sz;
  const dx=b[0]/sx-ax, dy=b[1]-ay, dz=b[2]/sz-az, L=dx*dx+dy*dy+dz*dz;
  const m=Math.min(sx,sz,1);
  const sdf = (x:number,y:number,z:number) => {
    const px=x/sx-ax, py=y-ay, pz=z/sz-az;
    const t=clamp((px*dx+py*dy+pz*dz)/L);
    return (hyp(px-t*dx,py-t*dy,pz-t*dz)-(ra+(rb-ra)*t))*m;
  };
  const R:V3=[Math.max(ra,rb)*sx, Math.max(ra,rb), Math.max(ra,rb)*sz];
  return { sdf, lo: a.map((v,i)=>Math.min(v,b[i])-R[i]) as V3, hi: a.map((v,i)=>Math.max(v,b[i])+R[i]) as V3 };
}

export interface AnimeGirlPartMesh { name: string; color: string; mesh: MeshData }

export function generateAnimeGirlParts(): AnimeGirlPartMesh[] {
// ---------- karakter ----------
const parts: Part[] = [];
const add = (name:Name, p:Omit<Part,"name"|"k">, k=.008) => parts.push({name,k,...p});
const chain = (name:Name, pts:V3[], r:number[], k=.008, sx=1, sz=1) => {
  for (let i=0;i<pts.length-1;i++) add(name, cone(pts[i],pts[i+1],r[i],r[i+1],sx,sz), k);
};

// kepala & leher
add("skin", ellipsoid([0,1.552,-.006],[.079,.093,.088]), .02);
add("skin", ellipsoid([0,1.515,.018],[.064,.062,.064]), .025);
add("skin", ellipsoid([0,1.466,.052],[.027,.022,.026]), .03);
add("skin", cone([0,1.522,.082],[0,1.508,.0905],.003,.0022), .009);
for (const s of [-1,1]) add("skin", ellipsoid([s*.077,1.522,-.012],[.009,.019,.012]), .005);
chain("skin", [[0,1.50,-.012],[0,1.385,-.012]], [.033,.036], .015);

// badan
chain("top", [[0,1.34,-.012],[0,1.25,-.004],[0,1.13,-.006],[0,1.04,-.006]], [.096,.098,.074,.081], .03, 1.3, .82);
for (const s of [-1,1]) {
  add("top", cone([s*.02,1.375,-.015],[s*.14,1.338,-.015],.043,.040), .035);
  add("top", ellipsoid([s*.052,1.248,.043],[.050,.047,.046]), .028);
}
add("skirt", ellipsoid([0,.965,-.012],[.124,.085,.092]), .02);
add("belt", cone([0,1.052,-.006],[0,1.030,-.006],.082,.085,1.32,.84), .003);
add("skirt", {                       // rok lipit
  sdf: (x,y,z) => {
    const t=clamp((1.04-y)/.42), a=Math.atan2(x,(z+.01)*1.4);
    const w=.104+.085*t**.85+.007*t*Math.sin(a*18);
    return Math.max((hyp(x,(z+.01)*1.28)-w)*.75, y-1.04, .62-y);
  },
  lo:[-.21,.61,-.18], hi:[.21,1.05,.16],
}, .008);

for (const s of [-1,1]) {
  // kaki
  chain("skin", [[s*.075,.93,-.012],[s*.066,.70,-.006],[s*.060,.49,-.004]], [.075,.052,.036], .015);
  chain("skin", [[s*.060,.49,-.004],[s*.060,.37,-.016],[s*.058,.10,-.012]], [.036,.042,.024], .012);
  chain("sock", [[s*.0595,.40,-.0145],[s*.060,.37,-.016],[s*.058,.10,-.012]], [.0415,.044,.0265], .003);
  chain("shoe", [[s*.058,.125,-.012],[s*.058,.055,-.012]], [.031,.036], .006);
  add("shoe", ellipsoid([s*.060,.040,.030],[.043,.040,.090]), .02);
  add("sole", cone([s*.060,.014,-.022],[s*.061,.014,.082],.035,.037,1.12), .003);
  // lengan & tangan
  const sh:V3=[s*.155,1.335,-.015], el:V3=[s*.225,1.095,-.022], wr:V3=[s*.285,.870,-.004];
  chain("top", [sh,el,wr], [.043,.033,.030], .014);
  add("cuff", cone([s*.278,.896,-.006],[s*.287,.862,-.003],.032,.031), .003);
  chain("skin", [wr,[s*.297,.828,0]], [.021,.020], .006);
  add("skin", ellipsoid([s*.301,.808,.002],[.020,.033,.028]), .012);
  [[.020,.052],[.0065,.062],[-.0075,.058],[-.021,.046]].forEach(([dz,len]) =>
    chain("skin", [[s*.303,.800,dz*.9],[s*.312,.772,dz*1.12],[s*.314,.792-len,dz*1.22]], [.0076,.0068,.0058], .003));
  chain("skin", [[s*.292,.826,.016],[s*.284,.800,.038],[s*.284,.778,.046]], [.011,.0085,.0068], .006);
}
add("collar", cone([0,1.405,-.012],[0,1.385,-.012],.043,.052), .004);

// rambut
const skull=ellipsoid([0,1.562,-.014],[.096,.105,.103]).sdf, faceHole=ellipsoid([0,1.492,.092],[.074,.100,.072]).sdf;
add("hair", { sdf:(x,y,z)=>Math.max(skull(x,y,z), -faceHole(x,y,z), 1.49-y), lo:[-.10,1.48,-.12], hi:[.10,1.67,.09] }, .006);
for (const [x0,x1,y1,r] of [[.012,-.050,1.567,.019],[.012,-.022,1.562,.018],[.014,.006,1.566,.017],
                            [.018,.034,1.564,.018],[.024,.060,1.562,.017],[0,-.068,1.548,.016]])
  chain("hair", [[x0,1.645,.040],[(x0+x1)/2+(x1-x0)*.15,1.608,.083],[x1,y1,.087]], [r,r*.78,.0025], .005, 1, .8);
for (const s of [-1,1]) {
  chain("hair", [[s*.060,1.62,.035],[s*.080,1.545,.052],[s*.082,1.46,.048],[s*.074,1.39,.062],[s*.066,1.335,.078]], [.020,.018,.015,.011,.002], .006);
  chain("hair", [[s*.075,1.59,-.02],[s*.092,1.47,-.035],[s*.105,1.35,-.052],[s*.098,1.22,-.060]], [.030,.033,.027,.003], .015);
}
for (let i=0;i<7;i++) {
  const x=-.075+i*.025, end=1.08+.035*(i%2)+Math.abs(x)*.5;
  chain("hair", [[x*.6,1.60,-.065],[x,1.47,-.092],[x*1.25,1.30,-.100],[x*1.15,end,-.092+Math.abs(x)*.2]], [.034,.031,.028,.003], .018);
}
for (const d of [-1,1]) add("ribbon", cone([.064,1.625,.070],[.064+d*.026,1.625-d*.013,.070-d*.008],.005,.013,1,.6), .003);
add("ribbon", ellipsoid([.064,1.625,.073],[.009,.009,.009]), .002);

// ---------- grid adaptif (rapat di wajah & tangan) ----------
function axis(lo:number, hi:number, coarse:number, fine:[number,number,number][]) {
  const a=[lo];
  while (a[a.length-1]<hi) {
    const p=a[a.length-1];
    let s=coarse;
    for (const [u,v,f] of fine) s=Math.min(s, f+Math.max(u-p,p-v,0)*.25);
    a.push(p+s);
  }
  return Float64Array.from(a);
}
const X=axis(-.42,.42,.0052,[[-.07,.07,.0018],[-.33,-.27,.0032],[.27,.33,.0032]]);
const Y=axis(-.045,1.72,.0055,[[1.465,1.59,.0017],[.73,.84,.0035]]);
const Z=axis(-.19,.19,.005,[[.055,.11,.0022]]);
const nx=X.length, ny=Y.length, nz=Z.length;
const id=(i:number,j:number,k:number)=>(i*ny+j)*nz+k;
const V=new Float32Array(nx*ny*nz).fill(.2);

const lower=(a:Float64Array,v:number)=>{ let i=0; while(i<a.length&&a[i]<v)i++; return i; };
for (const p of parts) {
  const m=p.k+.012;
  const [i0,j0,k0]=[X,Y,Z].map((a,d)=>lower(a,p.lo[d]-m));
  const [i1,j1,k1]=[X,Y,Z].map((a,d)=>lower(a,p.hi[d]+m));
  for (let i=i0;i<i1;i++) for (let j=j0;j<j1;j++) for (let k=k0;k<k1;k++) {
    const n=id(i,j,k), a=V[n], b=p.sdf(X[i],Y[j],Z[k]);
    const h=clamp(.5+.5*(b-a)/p.k);               // smooth union
    V[n]=b+(a-b)*h-p.k*h*(1-h);
  }
}

// ---------- marching tetrahedra (dijamin tertutup / manifold) ----------
const pos:number[]=[], tris:number[]=[];
const cache=new Map<number,number>(), total=nx*ny*nz;
const coord=(n:number):V3=>[X[Math.floor(n/(ny*nz))], Y[Math.floor(n/nz)%ny], Z[n%nz]];
function vert(a:number,b:number) {
  if (a>b) [a,b]=[b,a];
  const key=a*total+b;
  let v=cache.get(key);
  if (v===undefined) {
    const t=clamp(V[a]/(V[a]-V[b]),.02,.98), p=coord(a), q=coord(b);
    v=pos.length/3;
    pos.push(p[0]+(q[0]-p[0])*t, p[1]+(q[1]-p[1])*t, p[2]+(q[2]-p[2])*t);
    cache.set(key,v);
  }
  return v;
}
// segitiga diorientasikan dari titik dalam (inside) ke titik luar (outside)
function tri(a:number,b:number,c:number,inside:number,outside:number) {
  const P=(v:number)=>pos.slice(v*3,v*3+3);
  const [A,B,C]=[P(a),P(b),P(c)], i=coord(inside), o=coord(outside);
  const u=[B[0]-A[0],B[1]-A[1],B[2]-A[2]], w=[C[0]-A[0],C[1]-A[1],C[2]-A[2]];
  const d=(u[1]*w[2]-u[2]*w[1])*(o[0]-i[0])+(u[2]*w[0]-u[0]*w[2])*(o[1]-i[1])+(u[0]*w[1]-u[1]*w[0])*(o[2]-i[2]);
  if (d>0) tris.push(a,b,c); else tris.push(a,c,b);
}
const CORNER:V3[]=[[0,0,0],[1,0,0],[1,1,0],[0,1,0],[0,0,1],[1,0,1],[1,1,1],[0,1,1]];
const TETS=[[0,1,2,6],[0,2,3,6],[0,3,7,6],[0,7,4,6],[0,4,5,6],[0,5,1,6]];
const c=new Array<number>(8);
for (let i=0;i<nx-1;i++) for (let j=0;j<ny-1;j++) for (let k=0;k<nz-1;k++) {
  let neg=0;
  for (let n=0;n<8;n++) { const o=CORNER[n]; c[n]=id(i+o[0],j+o[1],k+o[2]); if (V[c[n]]<0) neg++; }
  if (neg===0||neg===8) continue;
  for (const t of TETS) {
    const q=t.map(n=>c[n]), I=q.filter(n=>V[n]<0), O=q.filter(n=>V[n]>=0);
    if (I.length===1) tri(vert(I[0],O[0]),vert(I[0],O[1]),vert(I[0],O[2]),I[0],O[0]);
    else if (I.length===3) tri(vert(O[0],I[0]),vert(O[0],I[1]),vert(O[0],I[2]),I[0],O[0]);
    else if (I.length===2) {
      const a=vert(I[0],O[0]), b=vert(I[0],O[1]), d=vert(I[1],O[1]), e=vert(I[1],O[0]);
      tri(a,b,d,I[0],O[0]); tri(a,d,e,I[0],O[0]);
    }
  }
}
const nv=pos.length/3, P=Float64Array.from(pos);

// ---------- penghalusan Taubin ----------
const deg=new Float64Array(nv), acc=new Float64Array(nv*3);
for (let it=0;it<12;it++) {
  acc.fill(0); deg.fill(0);
  for (let t=0;t<tris.length;t+=3) for (let e=0;e<3;e++) {
    const a=tris[t+e], b=tris[t+(e+1)%3], d=tris[t+(e+2)%3];
    for (const n of [b,d]) { deg[a]++; for (let x=0;x<3;x++) acc[a*3+x]+=P[n*3+x]; }
  }
  const lam=it%2?-.53:.5;
  for (let v=0;v<nv;v++) for (let x=0;x<3;x++) P[v*3+x]+=lam*(acc[v*3+x]/deg[v]-P[v*3+x]);
}

// ---------- warna & wajah ----------
const hex=(h:string):V3=>[0,2,4].map(i=>parseInt(h.slice(i,i+2),16)/255) as V3;
const PAL:Record<Name,string>={skin:"ffdccb",top:"f4ead8",skirt:"2f3d66",belt:"3a2a22",sock:"26262e",shoe:"6b4030",sole:"33231c",cuff:"e3d3b8",collar:"ffffff",hair:"6a3f38",ribbon:"c9465a"};
const inside=(q:number,soft=.08)=>clamp((1-q)/soft+.5);
const trim:Name[]=["collar","belt","cuff","sock","sole","ribbon"];

function colorAt(x:number,y:number,z:number):V3 {
  let best=9, name:Name="skin";
  for (const p of parts) {
    if (x<p.lo[0]-.03||x>p.hi[0]+.03||y<p.lo[1]-.03||y>p.hi[1]+.03||z<p.lo[2]-.03||z>p.hi[2]+.03) continue;
    const d=p.sdf(x,y,z)-(trim.includes(p.name)?.0025:0);
    if (d<best) { best=d; name=p.name; }
  }
  const torso=Math.abs(x)<.19;
  if (torso && y<=1.040 && y>.66 && ["skin","top","belt"].includes(name)) name="skirt";
  if (name==="belt" || (name==="skirt"&&y>1.022)) name="top";
  if (torso && Math.abs(x)<.13 && y>1.022 && y<1.052 && (name==="top"||name==="skirt")) name="belt";

  const col=hex(PAL[name]);
  const mix=(h:string,a:number)=>{ a=clamp(a); if(a>0){ const t=hex(h); for(let i=0;i<3;i++) col[i]+=(t[i]-col[i])*a; } };
  if (name==="hair") {
    mix("b57a62", .75*Math.exp(-(((y-1.622+.006*Math.sin(x*260))/.009)**2)));
    mix("3c2228", .45*clamp((1.30-y)/.3));
  }
  if (name!=="skin" || z<=.035 || y<=1.43 || y>=1.60) return col;

  for (const s of [-1,1]) {
    const u=x-s*.033, w=y-1.531;
    mix("ff8f8f", .42*Math.exp(-(((x-s*.046)/.014)**2+((y-1.505)/.0065)**2)));
    const eye=inside(hyp(u/.0195,w/.0165));
    mix("fffdfb",eye);
    mix("c9c3d6",eye*clamp((w-.004)/.008));
    const qi=hyp((u+s*.001)/.0125,(w+.0012)/.0162);
    mix("2b1c3f",inside(qi)*eye);
    mix("6b4bb0",inside(qi/.84)*eye);
    mix("b99af2",inside(qi/.84)*eye*clamp(-w/.011));
    mix("24163a",inside(hyp((u+s*.001)/.0058,(w-.0005)/.0082),.15)*eye);
    mix("ffffff",inside(hyp((u+.0050)/.0039,(w-.0062)/.0046),.2));
    mix("ffffff",inside(hyp((u-.0050)/.0021,(w+.0075)/.0021),.3));
    const lash=.0172*Math.sqrt(clamp(1-(u/.0225)**2)), th=.0026+.0012*clamp(s*u/.02);
    if (Math.abs(u)<.0218) mix("2a1719",inside(Math.abs(w-lash)/th,.3));
    if (s*u>.017&&s*u<.0265) mix("2a1719",inside(Math.abs(w-(.0075+(s*u-.0195)*.9))/.0017,.4));
    if (s*u>-.004&&Math.abs(u)<.016) mix("8a524c",inside(Math.abs(w+.0168*Math.sqrt(clamp(1-(u/.022)**2)))/.0009,.5));
    if (Math.abs(u)<.015) mix("b98378",inside(Math.abs(w-(.0235-.004*(u/.02)**2))/.0007,.6));
    if (Math.abs(u)<.019) mix("5a3330",inside(Math.abs(w-(.0335-.005*((u-s*.003)/.022)**2))/.0013,.4));
  }
  mix("e3a090",.7*inside(hyp(x/.0028,(y-1.5055)/.0018),.8));
  if (Math.abs(x)<.0135) mix("b8454f",inside(Math.abs(y-(1.4815+.0045*(x/.014)**2))/.0013,.5));
  mix("f09a9c",.75*inside(hyp(x/.008,(y-1.4782)/.0028),.6));
  return col;
}

const color=new Uint8Array(nv*4);
for (let v=0;v<nv;v++) {
  const rgb=colorAt(P[v*3],P[v*3+1],P[v*3+2]);
  for (let i=0;i<3;i++) color[v*4+i]=Math.round(rgb[i]**2.2*255);   // glTF: warna linear
  color[v*4+3]=255;
}

// ---------- normal & verifikasi ----------
const N=new Float32Array(nv*3);
for (let t=0;t<tris.length;t+=3) {
  const [a,b,d]=[tris[t]*3,tris[t+1]*3,tris[t+2]*3];
  const u=[0,1,2].map(i=>P[b+i]-P[a+i]), w=[0,1,2].map(i=>P[d+i]-P[a+i]);
  const n=[u[1]*w[2]-u[2]*w[1], u[2]*w[0]-u[0]*w[2], u[0]*w[1]-u[1]*w[0]];
  for (const v of [a,b,d]) for (let i=0;i<3;i++) N[v+i]+=n[i];
}
for (let v=0;v<nv*3;v+=3) { const l=hyp(N[v],N[v+1],N[v+2])||1; N[v]/=l; N[v+1]/=l; N[v+2]/=l; }

const root=Int32Array.from({length:nv},(_,i)=>i);
const find=(a:number)=>{ while(root[a]!==a) a=root[a]=root[root[a]]; return a; };
const edges=new Map<number,number>();
for (let t=0;t<tris.length;t+=3) for (let e=0;e<3;e++) {
  const a=tris[t+e], b=tris[t+(e+1)%3];
  root[find(a)]=find(b);
  const key=Math.min(a,b)*nv+Math.max(a,b);
  edges.set(key,(edges.get(key)??0)+1);
}
const comps=new Set(Array.from({length:nv},(_,i)=>find(i))).size;
let bad=0; for (const n of edges.values()) if (n!==2) bad++;
console.log(`vertex ${nv}, segitiga ${tris.length/3}, komponen ${comps}, tepi terbuka/non-manifold ${bad}`);

// Normalize the model so the lowest point rests on the scene ground.
let floor = Infinity;
for (let v = 1; v < nv * 3; v += 3) floor = Math.min(floor, P[v]);

// Convert the generated, smoothed surface into editor-native material-part meshes.
const palette: Record<Name, string> = {
  skin: "#ffdccb", top: "#f4ead8", skirt: "#2f3d66", belt: "#3a2a22",
  sock: "#26262e", shoe: "#6b4030", sole: "#33231c", cuff: "#e3d3b8",
  collar: "#ffffff", hair: "#6a3f38", ribbon: "#c9465a",
};
const buckets = new Map<Name, { vertices: { id: number; pos: V3 }[]; faces: { id: number; vertIds: number[] }[]; map: Map<number, number> }>();
for (const name of Object.keys(palette) as Name[]) buckets.set(name, { vertices: [], faces: [], map: new Map() });
for (let t = 0; t < tris.length; t += 3) {
  const ids = [tris[t], tris[t + 1], tris[t + 2]];
  const x = (P[ids[0]*3] + P[ids[1]*3] + P[ids[2]*3]) / 3;
  const y = (P[ids[0]*3+1] + P[ids[1]*3+1] + P[ids[2]*3+1]) / 3;
  const z = (P[ids[0]*3+2] + P[ids[1]*3+2] + P[ids[2]*3+2]) / 3;
  let best = 9, name: Name = "skin";
  for (const part of parts) {
    if (x < part.lo[0]-.025 || x > part.hi[0]+.025 || y < part.lo[1]-.025 || y > part.hi[1]+.025 || z < part.lo[2]-.025 || z > part.hi[2]+.025) continue;
    const d = part.sdf(x,y,z) - (trim.includes(part.name) ? .0025 : 0);
    if (d < best) { best = d; name = part.name; }
  }
  if (Math.abs(x) < .19 && y <= 1.040 && y > .66 && ["skin","top","belt"].includes(name)) name = "skirt";
  if (name === "belt" || (name === "skirt" && y > 1.022)) name = "top";
  if (Math.abs(x) < .13 && y > 1.022 && y < 1.052 && (name === "top" || name === "skirt")) name = "belt";
  const bucket = buckets.get(name)!;
  const face: number[] = [];
  for (const oldId of ids) {
    let next = bucket.map.get(oldId);
    if (next === undefined) {
      next = bucket.vertices.length;
      bucket.map.set(oldId, next);
      bucket.vertices.push({ id: next, pos: [P[oldId*3], P[oldId*3+1], P[oldId*3+2] - floor] });
    }
    face.push(next);
  }
  bucket.faces.push({ id: bucket.faces.length, vertIds: face });
}
return Array.from(buckets.entries()).filter(([, b]) => b.faces.length).map(([name, b]) => ({
  name, color: palette[name],
  mesh: { vertices: b.vertices, faces: b.faces, nextVertId: b.vertices.length, nextFaceId: b.faces.length },
}));
}
