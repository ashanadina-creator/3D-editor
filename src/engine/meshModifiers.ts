import { computeFaceCentroid, getEdgeMap, getVertMap } from './meshOps';
import { applyMirrorModifierWithOrigins, MirrorEvalResult } from './mirrorModifier';
import { cloneMeshData, makeEdgeKey } from './primitives';
import {
  EdgeKey,
  MeshData,
  MeshFace,
  MeshVertex,
  SceneObject,
  ShrinkwrapModifierConfig,
  SmoothModifierConfig,
  SubdivideModifierConfig,
  Vec3,
} from './types';

export function createDefaultSubdivide(): SubdivideModifierConfig {
  return {
    enabled: false,
    levels: 1,
    mode: 'catmull',
  };
}

export function createDefaultSmoothModifier(): SmoothModifierConfig {
  return {
    enabled: false,
    factor: 0.5,
    iterations: 2,
    preserveVolume: true,
  };
}

export function createDefaultShrinkwrap(): ShrinkwrapModifierConfig {
  return {
    enabled: false,
    targetObjectId: null,
    mode: 'outside',
    offset: 0.02,
  };
}

export function getSubdivideConfig(obj?: Pick<SceneObject, 'subdivide'>): SubdivideModifierConfig {
  return obj?.subdivide ? { ...createDefaultSubdivide(), ...obj.subdivide } : createDefaultSubdivide();
}

export function getSmoothModifierConfig(obj?: Pick<SceneObject, 'smoothMod'>): SmoothModifierConfig {
  return obj?.smoothMod
    ? { ...createDefaultSmoothModifier(), ...obj.smoothMod }
    : createDefaultSmoothModifier();
}

export function getShrinkwrapConfig(obj?: Pick<SceneObject, 'shrinkwrap'>): ShrinkwrapModifierConfig {
  return obj?.shrinkwrap
    ? { ...createDefaultShrinkwrap(), ...obj.shrinkwrap }
    : createDefaultShrinkwrap();
}

export function computeMeshOrigin(mesh: MeshData): Vec3 {
  if (mesh.vertices.length === 0) return [0, 0.8, 0];
  let sx = 0;
  let sy = 0;
  let sz = 0;
  for (const v of mesh.vertices) {
    sx += v.pos[0];
    sy += v.pos[1];
    sz += v.pos[2];
  }
  const n = mesh.vertices.length;
  return [sx / n, sy / n, sz / n];
}

export function getObjectOrigin(obj?: Pick<SceneObject, 'mesh' | 'origin'>): Vec3 {
  if (!obj) return [0, 0.8, 0];
  if (obj.origin) return [obj.origin[0], obj.origin[1], obj.origin[2]];
  return computeMeshOrigin(obj.mesh);
}

function interpolateFaceUV(
  face: MeshFace,
  cornerIdx: number,
  nextCornerIdx: number
): {
  currUv?: [number, number];
  prevMidUv?: [number, number];
  nextMidUv?: [number, number];
  centerUv?: [number, number];
} {
  if (!face.uvs || face.uvs.length !== face.vertIds.length) return {};
  const n = face.vertIds.length;
  const prevIdx = (cornerIdx - 1 + n) % n;
  const uvCurr = face.uvs[cornerIdx];
  const uvPrev = face.uvs[prevIdx];
  const uvNext = face.uvs[nextCornerIdx];

  let su = 0;
  let sv = 0;
  for (const [u, v] of face.uvs) {
    su += u;
    sv += v;
  }

  return {
    currUv: [uvCurr[0], uvCurr[1]],
    prevMidUv: [(uvPrev[0] + uvCurr[0]) * 0.5, (uvPrev[1] + uvCurr[1]) * 0.5],
    nextMidUv: [(uvCurr[0] + uvNext[0]) * 0.5, (uvCurr[1] + uvNext[1]) * 0.5],
    centerUv: [su / n, sv / n],
  };
}

function subdivideSimpleOnce(mesh: MeshData): MeshData {
  const working = cloneMeshData(mesh);
  const vertMap = getVertMap(working);
  const edgeMidpoints = new Map<EdgeKey, number>();

  const getEdgeMidpoint = (a: number, b: number): number => {
    const ek = makeEdgeKey(a, b);
    const existing = edgeMidpoints.get(ek);
    if (existing !== undefined) return existing;
    const pA = vertMap.get(a)!.pos;
    const pB = vertMap.get(b)!.pos;
    const mid: Vec3 = [(pA[0] + pB[0]) * 0.5, (pA[1] + pB[1]) * 0.5, (pA[2] + pB[2]) * 0.5];
    const id = working.nextVertId++;
    const v: MeshVertex = { id, pos: mid };
    working.vertices.push(v);
    vertMap.set(id, v);
    edgeMidpoints.set(ek, id);
    return id;
  };

  const newFaces: MeshFace[] = [];
  for (const f of working.faces) {
    const n = f.vertIds.length;
    if (n < 3) continue;

    const cPos = computeFaceCentroid(f, vertMap);
    const centerId = working.nextVertId++;
    const centerV: MeshVertex = { id: centerId, pos: cPos };
    working.vertices.push(centerV);
    vertMap.set(centerId, centerV);

    const mids: number[] = [];
    for (let i = 0; i < n; i++) {
      mids.push(getEdgeMidpoint(f.vertIds[i], f.vertIds[(i + 1) % n]));
    }

    for (let i = 0; i < n; i++) {
      const prevMid = mids[(i - 1 + n) % n];
      const currV = f.vertIds[i];
      const currMid = mids[i];
      const uvParts = interpolateFaceUV(f, i, (i + 1) % n);
      const uvs =
        uvParts.prevMidUv && uvParts.currUv && uvParts.nextMidUv && uvParts.centerUv
          ? [uvParts.prevMidUv, uvParts.currUv, uvParts.nextMidUv, uvParts.centerUv]
          : undefined;

      newFaces.push({
        id: working.nextFaceId++,
        vertIds: [prevMid, currV, currMid, centerId],
        uvs,
      });
    }
  }

  working.faces = newFaces;
  return working;
}

function subdivideCatmullClarkOnce(mesh: MeshData): MeshData {
  const working = cloneMeshData(mesh);
  if (working.faces.length === 0 || working.vertices.length === 0) return working;

  const vertMap = getVertMap(working);
  const edgeMap = getEdgeMap(working);

  // 1. Compute Face Points
  const facePoints = new Map<number, Vec3>();
  const faceVertIds = new Map<number, number>();
  const vertIncidentFaces = new Map<number, number[]>();

  for (const v of working.vertices) {
    vertIncidentFaces.set(v.id, []);
  }

  for (const f of working.faces) {
    if (f.vertIds.length < 3) continue;
    const fp = computeFaceCentroid(f, vertMap);
    facePoints.set(f.id, fp);
    const id = working.nextVertId++;
    faceVertIds.set(f.id, id);
    for (const vid of f.vertIds) {
      vertIncidentFaces.get(vid)?.push(f.id);
    }
  }

  // 2. Compute Edge Points & adjacency
  const edgeVertIds = new Map<EdgeKey, number>();
  const edgeMidpoints = new Map<EdgeKey, Vec3>();
  const edgePoints = new Map<EdgeKey, Vec3>();
  const vertIncidentEdges = new Map<number, EdgeKey[]>();
  const vertBoundaryNeighbors = new Map<number, number[]>();

  for (const v of working.vertices) {
    vertIncidentEdges.set(v.id, []);
    vertBoundaryNeighbors.set(v.id, []);
  }

  for (const edge of edgeMap.values()) {
    const vA = vertMap.get(edge.a);
    const vB = vertMap.get(edge.b);
    if (!vA || !vB) continue;

    const mid: Vec3 = [
      (vA.pos[0] + vB.pos[0]) * 0.5,
      (vA.pos[1] + vB.pos[1]) * 0.5,
      (vA.pos[2] + vB.pos[2]) * 0.5,
    ];
    edgeMidpoints.set(edge.key, mid);
    vertIncidentEdges.get(edge.a)?.push(edge.key);
    vertIncidentEdges.get(edge.b)?.push(edge.key);

    let ep: Vec3;
    if (edge.faceIds.length === 2) {
      const f1 = facePoints.get(edge.faceIds[0]);
      const f2 = facePoints.get(edge.faceIds[1]);
      if (f1 && f2) {
        ep = [
          (vA.pos[0] + vB.pos[0] + f1[0] + f2[0]) * 0.25,
          (vA.pos[1] + vB.pos[1] + f1[1] + f2[1]) * 0.25,
          (vA.pos[2] + vB.pos[2] + f1[2] + f2[2]) * 0.25,
        ];
      } else {
        ep = mid;
      }
    } else {
      ep = mid;
      if (edge.faceIds.length === 1) {
        vertBoundaryNeighbors.get(edge.a)?.push(edge.b);
        vertBoundaryNeighbors.get(edge.b)?.push(edge.a);
      }
    }

    edgePoints.set(edge.key, ep);
    edgeVertIds.set(edge.key, working.nextVertId++);
  }

  // 3. Update Original Vertex Positions (Catmull-Clark rule with boundary preservation)
  const outVertices: MeshVertex[] = [];
  for (const v of working.vertices) {
    const bNeighbors = vertBoundaryNeighbors.get(v.id) ?? [];
    let newPos: Vec3 = [v.pos[0], v.pos[1], v.pos[2]];

    if (bNeighbors.length >= 2) {
      // Boundary smoothing rule: 3/4 * V + 1/8 * (N1 + N2)
      let sx = 0;
      let sy = 0;
      let sz = 0;
      for (const nid of bNeighbors) {
        const np = vertMap.get(nid)?.pos;
        if (np) {
          sx += np[0];
          sy += np[1];
          sz += np[2];
        }
      }
      const avgWeight = 0.25 / bNeighbors.length;
      newPos = [
        v.pos[0] * 0.75 + sx * avgWeight,
        v.pos[1] * 0.75 + sy * avgWeight,
        v.pos[2] * 0.75 + sz * avgWeight,
      ];
    } else {
      const incFaces = vertIncidentFaces.get(v.id) ?? [];
      const incEdges = vertIncidentEdges.get(v.id) ?? [];
      const n = incFaces.length;
      const m = incEdges.length;

      if (n >= 3 && m === n) {
        let qx = 0;
        let qy = 0;
        let qz = 0;
        for (const fid of incFaces) {
          const fp = facePoints.get(fid)!;
          qx += fp[0];
          qy += fp[1];
          qz += fp[2];
        }
        qx /= n;
        qy /= n;
        qz /= n;

        let rx = 0;
        let ry = 0;
        let rz = 0;
        for (const ek of incEdges) {
          const mp = edgeMidpoints.get(ek)!;
          rx += mp[0];
          ry += mp[1];
          rz += mp[2];
        }
        rx /= m;
        ry /= m;
        rz /= m;

        newPos = [
          (qx + 2 * rx + (n - 3) * v.pos[0]) / n,
          (qy + 2 * ry + (n - 3) * v.pos[1]) / n,
          (qz + 2 * rz + (n - 3) * v.pos[2]) / n,
        ];
      }
    }

    outVertices.push({ id: v.id, pos: newPos });
  }

  for (const [ek, id] of edgeVertIds.entries()) {
    outVertices.push({ id, pos: edgePoints.get(ek)! });
  }
  for (const [fid, id] of faceVertIds.entries()) {
    outVertices.push({ id, pos: facePoints.get(fid)! });
  }

  // 4. Emit subdivided quad faces
  const newFaces: MeshFace[] = [];
  for (const f of working.faces) {
    const n = f.vertIds.length;
    if (n < 3) continue;
    const centerId = faceVertIds.get(f.id);
    if (centerId === undefined) continue;

    for (let i = 0; i < n; i++) {
      const prevV = f.vertIds[(i - 1 + n) % n];
      const currV = f.vertIds[i];
      const nextV = f.vertIds[(i + 1) % n];

      const prevEdgeId = edgeVertIds.get(makeEdgeKey(prevV, currV));
      const currEdgeId = edgeVertIds.get(makeEdgeKey(currV, nextV));
      if (prevEdgeId === undefined || currEdgeId === undefined) continue;

      const uvParts = interpolateFaceUV(f, i, (i + 1) % n);
      const uvs =
        uvParts.prevMidUv && uvParts.currUv && uvParts.nextMidUv && uvParts.centerUv
          ? [uvParts.prevMidUv, uvParts.currUv, uvParts.nextMidUv, uvParts.centerUv]
          : undefined;

      newFaces.push({
        id: working.nextFaceId++,
        vertIds: [prevEdgeId, currV, currEdgeId, centerId],
        uvs,
      });
    }
  }

  return {
    vertices: outVertices,
    faces: newFaces,
    nextVertId: working.nextVertId,
    nextFaceId: working.nextFaceId,
  };
}

export function applySubdivideModifier(
  mesh: MeshData,
  config?: SubdivideModifierConfig
): MeshData {
  if (!config || !config.enabled || config.levels <= 0) return mesh;
  const levels = Math.max(1, Math.min(3, Math.round(config.levels)));
  let current = cloneMeshData(mesh);

  for (let i = 0; i < levels; i++) {
    // Safety cap to keep real-time mobile WebGL smooth
    if (current.faces.length > 4500) break;
    current =
      config.mode === 'simple'
        ? subdivideSimpleOnce(current)
        : subdivideCatmullClarkOnce(current);
  }
  return current;
}

function laplacianPass(
  positions: Map<number, Vec3>,
  adjacency: Map<number, number[]>,
  boundaryNeighbors: Map<number, number[]>,
  weight: number
): void {
  const nextPositions = new Map<number, Vec3>();

  for (const [vid, pos] of positions.entries()) {
    const bNeigh = boundaryNeighbors.get(vid);
    const neigh = bNeigh && bNeigh.length >= 2 ? bNeigh : adjacency.get(vid);
    if (!neigh || neigh.length === 0) {
      nextPositions.set(vid, pos);
      continue;
    }

    let ax = 0;
    let ay = 0;
    let az = 0;
    for (const nid of neigh) {
      const np = positions.get(nid)!;
      ax += np[0];
      ay += np[1];
      az += np[2];
    }
    const inv = 1 / neigh.length;
    ax *= inv;
    ay *= inv;
    az *= inv;

    nextPositions.set(vid, [
      pos[0] + (ax - pos[0]) * weight,
      pos[1] + (ay - pos[1]) * weight,
      pos[2] + (az - pos[2]) * weight,
    ]);
  }

  for (const [vid, pos] of nextPositions.entries()) {
    positions.set(vid, pos);
  }
}

export function applySmoothModifier(
  mesh: MeshData,
  config?: SmoothModifierConfig
): MeshData {
  if (!config || !config.enabled || config.iterations <= 0 || config.factor <= 0) {
    return mesh;
  }

  const working = cloneMeshData(mesh);
  if (working.vertices.length === 0 || working.faces.length === 0) return working;

  const adjacency = new Map<number, Set<number>>();
  for (const v of working.vertices) adjacency.set(v.id, new Set());

  const edgeMap = getEdgeMap(working);
  const boundaryNeighbors = new Map<number, number[]>();

  for (const edge of edgeMap.values()) {
    adjacency.get(edge.a)?.add(edge.b);
    adjacency.get(edge.b)?.add(edge.a);
    if (edge.faceIds.length === 1) {
      if (!boundaryNeighbors.has(edge.a)) boundaryNeighbors.set(edge.a, []);
      if (!boundaryNeighbors.has(edge.b)) boundaryNeighbors.set(edge.b, []);
      boundaryNeighbors.get(edge.a)!.push(edge.b);
      boundaryNeighbors.get(edge.b)!.push(edge.a);
    }
  }

  const adjArrays = new Map<number, number[]>();
  for (const [vid, set] of adjacency.entries()) {
    adjArrays.set(vid, Array.from(set));
  }

  const positions = new Map<number, Vec3>();
  for (const v of working.vertices) {
    positions.set(v.id, [v.pos[0], v.pos[1], v.pos[2]]);
  }

  const iterations = Math.max(1, Math.min(12, Math.round(config.iterations)));
  const factor = Math.max(0, Math.min(1, config.factor));

  if (config.preserveVolume) {
    // Taubin lambda / mu smoothing: removes jaggies while preserving volume
    const lambda = factor * 0.6;
    const mu = -lambda * 1.03;
    for (let it = 0; it < iterations; it++) {
      laplacianPass(positions, adjArrays, boundaryNeighbors, lambda);
      laplacianPass(positions, adjArrays, boundaryNeighbors, mu);
    }
  } else {
    for (let it = 0; it < iterations; it++) {
      laplacianPass(positions, adjArrays, boundaryNeighbors, factor);
    }
  }

  for (const v of working.vertices) {
    v.pos = positions.get(v.id) ?? v.pos;
  }
  return working;
}

interface ShrinkwrapTriangle {
  ax: number;
  ay: number;
  az: number;
  bx: number;
  by: number;
  bz: number;
  cx: number;
  cy: number;
  cz: number;
  minX: number;
  minY: number;
  minZ: number;
  maxX: number;
  maxY: number;
  maxZ: number;
  idA: number;
  idB: number;
  idC: number;
  nx: number;
  ny: number;
  nz: number;
}

function normalizeVec3Safe(x: number, y: number, z: number): Vec3 {
  const len = Math.hypot(x, y, z);
  if (len < 1e-8) return [0, 1, 0];
  const inv = 1 / len;
  return [x * inv, y * inv, z * inv];
}

function isClosedTriangleSurface(mesh: MeshData): boolean {
  const edgeUse = new Map<EdgeKey, number>();
  for (const face of mesh.faces) {
    for (let i = 0; i < face.vertIds.length; i++) {
      const key = makeEdgeKey(face.vertIds[i], face.vertIds[(i + 1) % face.vertIds.length]);
      edgeUse.set(key, (edgeUse.get(key) ?? 0) + 1);
    }
  }
  return edgeUse.size > 0 && Array.from(edgeUse.values()).every((count) => count === 2);
}

function isPointInsideTriangleSurface(
  point: Vec3,
  triangles: ShrinkwrapTriangle[],
  rayDirection: Vec3
): boolean {
  const [dx, dy, dz] = rayDirection;
  let intersections = 0;
  const epsilon = 1e-9;

  for (const tri of triangles) {
    const e1x = tri.bx - tri.ax;
    const e1y = tri.by - tri.ay;
    const e1z = tri.bz - tri.az;
    const e2x = tri.cx - tri.ax;
    const e2y = tri.cy - tri.ay;
    const e2z = tri.cz - tri.az;
    const hx = dy * e2z - dz * e2y;
    const hy = dz * e2x - dx * e2z;
    const hz = dx * e2y - dy * e2x;
    const determinant = e1x * hx + e1y * hy + e1z * hz;
    if (Math.abs(determinant) < epsilon) continue;

    const invDet = 1 / determinant;
    const sx = point[0] - tri.ax;
    const sy = point[1] - tri.ay;
    const sz = point[2] - tri.az;
    const u = invDet * (sx * hx + sy * hy + sz * hz);
    if (u < -epsilon || u > 1 + epsilon) continue;

    const qx = sy * e1z - sz * e1y;
    const qy = sz * e1x - sx * e1z;
    const qz = sx * e1y - sy * e1x;
    const v = invDet * (dx * qx + dy * qy + dz * qz);
    if (v < -epsilon || u + v > 1 + epsilon) continue;

    const distance = invDet * (e2x * qx + e2y * qy + e2z * qz);
    if (distance > epsilon) intersections++;
  }
  return intersections % 2 === 1;
}

function resolveOutwardNormal(
  point: Vec3,
  normal: Vec3,
  triangles: ShrinkwrapTriangle[],
  closedSurface: boolean
): Vec3 {
  if (!closedSurface) return normal;
  const scale = triangles.reduce((max, tri) => Math.max(
    max,
    tri.maxX - tri.minX,
    tri.maxY - tri.minY,
    tri.maxZ - tri.minZ
  ), 1);
  const epsilon = Math.max(1e-7, scale * 1e-5);
  const plus: Vec3 = [
    point[0] + normal[0] * epsilon,
    point[1] + normal[1] * epsilon,
    point[2] + normal[2] * epsilon,
  ];
  const minus: Vec3 = [
    point[0] - normal[0] * epsilon,
    point[1] - normal[1] * epsilon,
    point[2] - normal[2] * epsilon,
  ];
  const direction: Vec3 = [0.812381, 0.331217, 0.479113];
  const plusInside = isPointInsideTriangleSurface(plus, triangles, direction);
  const minusInside = isPointInsideTriangleSurface(minus, triangles, direction);
  return plusInside && !minusInside
    ? [-normal[0], -normal[1], -normal[2]]
    : normal;
}

export function applyShrinkwrapModifier(
  mesh: MeshData,
  targetMesh: MeshData | null | undefined,
  config?: ShrinkwrapModifierConfig
): MeshData {
  if (!config || !config.enabled || !targetMesh || targetMesh.faces.length === 0) {
    return mesh;
  }

  const targetVerts = getVertMap(targetMesh);
  const triangles: ShrinkwrapTriangle[] = [];
  const vertNormAccum = new Map<number, [number, number, number]>();
  const edgeNormAccum = new Map<EdgeKey, [number, number, number]>();

  const addAccum = <K,>(map: Map<K, [number, number, number]>, key: K, nx: number, ny: number, nz: number) => {
    const existing = map.get(key);
    if (existing) {
      existing[0] += nx;
      existing[1] += ny;
      existing[2] += nz;
    } else {
      map.set(key, [nx, ny, nz]);
    }
  };

  for (const face of targetMesh.faces) {
    const ids = face.vertIds;
    if (ids.length < 3) continue;
    for (let i = 1; i < ids.length - 1; i++) {
      const idA = ids[0];
      const idB = ids[i];
      const idC = ids[i + 1];
      const vA = targetVerts.get(idA);
      const vB = targetVerts.get(idB);
      const vC = targetVerts.get(idC);
      if (!vA || !vB || !vC) continue;

      const ax = vA.pos[0];
      const ay = vA.pos[1];
      const az = vA.pos[2];
      const bx = vB.pos[0];
      const by = vB.pos[1];
      const bz = vB.pos[2];
      const cx = vC.pos[0];
      const cy = vC.pos[1];
      const cz = vC.pos[2];

      const abx = bx - ax;
      const aby = by - ay;
      const abz = bz - az;
      const acx = cx - ax;
      const acy = cy - ay;
      const acz = cz - az;
      const crx = aby * acz - abz * acy;
      const cry = abz * acx - abx * acz;
      const crz = abx * acy - aby * acx;
      const crLen = Math.hypot(crx, cry, crz);
      if (crLen < 1e-8) continue;

      const nx = crx / crLen;
      const ny = cry / crLen;
      const nz = crz / crLen;

      // Angle-weighted vertex pseudo-normals (Baerentzen-Aanaes)
      const [uabx, uaby, uabz] = normalizeVec3Safe(abx, aby, abz);
      const [uacx, uacy, uacz] = normalizeVec3Safe(acx, acy, acz);
      const [ubcx, ubcy, ubcz] = normalizeVec3Safe(cx - bx, cy - by, cz - bz);

      const angleA = Math.acos(
        Math.max(-1, Math.min(1, uabx * uacx + uaby * uacy + uabz * uacz))
      );
      const angleB = Math.acos(
        Math.max(-1, Math.min(1, -uabx * ubcx - uaby * ubcy - uabz * ubcz))
      );
      const angleC = Math.max(0, Math.PI - angleA - angleB);

      addAccum(vertNormAccum, idA, nx * angleA, ny * angleA, nz * angleA);
      addAccum(vertNormAccum, idB, nx * angleB, ny * angleB, nz * angleB);
      addAccum(vertNormAccum, idC, nx * angleC, ny * angleC, nz * angleC);

      addAccum(edgeNormAccum, makeEdgeKey(idA, idB), nx, ny, nz);
      addAccum(edgeNormAccum, makeEdgeKey(idB, idC), nx, ny, nz);
      addAccum(edgeNormAccum, makeEdgeKey(idC, idA), nx, ny, nz);

      triangles.push({
        ax,
        ay,
        az,
        bx,
        by,
        bz,
        cx,
        cy,
        cz,
        minX: Math.min(ax, bx, cx),
        minY: Math.min(ay, by, cy),
        minZ: Math.min(az, bz, cz),
        maxX: Math.max(ax, bx, cx),
        maxY: Math.max(ay, by, cy),
        maxZ: Math.max(az, bz, cz),
        idA,
        idB,
        idC,
        nx,
        ny,
        nz,
      });
    }
  }

  if (triangles.length === 0) return mesh;

  const vertNorms = new Map<number, Vec3>();
  for (const [vid, acc] of vertNormAccum.entries()) {
    vertNorms.set(vid, normalizeVec3Safe(acc[0], acc[1], acc[2]));
  }
  const edgeNorms = new Map<EdgeKey, Vec3>();
  for (const [ek, acc] of edgeNormAccum.entries()) {
    edgeNorms.set(ek, normalizeVec3Safe(acc[0], acc[1], acc[2]));
  }

  const working = cloneMeshData(mesh);
  const offset = Number.isFinite(config.offset) ? config.offset : 0;
  const closedTarget = isClosedTriangleSurface(targetMesh);
  const insideRayDirection = normalizeVec3Safe(0.812381, 0.331217, 0.479113);

  for (const vert of working.vertices) {
    const px = vert.pos[0];
    const py = vert.pos[1];
    const pz = vert.pos[2];

    let bestDistSq = Infinity;
    let bestQx = px;
    let bestQy = py;
    let bestQz = pz;
    let bestNx = 0;
    let bestNy = 1;
    let bestNz = 0;

    for (let tIdx = 0; tIdx < triangles.length; tIdx++) {
      const tri = triangles[tIdx];

      // Fast AABB squared-distance rejection
      const dxBox = px < tri.minX ? tri.minX - px : px > tri.maxX ? px - tri.maxX : 0;
      const dyBox = py < tri.minY ? tri.minY - py : py > tri.maxY ? py - tri.maxY : 0;
      const dzBox = pz < tri.minZ ? tri.minZ - pz : pz > tri.maxZ ? pz - tri.maxZ : 0;
      if (dxBox * dxBox + dyBox * dyBox + dzBox * dzBox >= bestDistSq) {
        continue;
      }

      const abx = tri.bx - tri.ax;
      const aby = tri.by - tri.ay;
      const abz = tri.bz - tri.az;
      const acx = tri.cx - tri.ax;
      const acy = tri.cy - tri.ay;
      const acz = tri.cz - tri.az;

      // Closest point on triangle (Ericson Voronoi region test)
      const apx = px - tri.ax;
      const apy = py - tri.ay;
      const apz = pz - tri.az;
      const d1 = abx * apx + aby * apy + abz * apz;
      const d2 = acx * apx + acy * apy + acz * apz;

      let qx: number;
      let qy: number;
      let qz: number;
      let pNorm: Vec3 | undefined;

      if (d1 <= 0 && d2 <= 0) {
        qx = tri.ax;
        qy = tri.ay;
        qz = tri.az;
        pNorm = vertNorms.get(tri.idA);
      } else {
        const bpx = px - tri.bx;
        const bpy = py - tri.by;
        const bpz = pz - tri.bz;
        const d3 = abx * bpx + aby * bpy + abz * bpz;
        const d4 = acx * bpx + acy * bpy + acz * bpz;

        if (d3 >= 0 && d4 <= d3) {
          qx = tri.bx;
          qy = tri.by;
          qz = tri.bz;
          pNorm = vertNorms.get(tri.idB);
        } else {
          const vc = d1 * d4 - d3 * d2;
          if (vc <= 0 && d1 >= 0 && d3 <= 0) {
            const v = d1 / (d1 - d3);
            qx = tri.ax + v * abx;
            qy = tri.ay + v * aby;
            qz = tri.az + v * abz;
            pNorm = edgeNorms.get(makeEdgeKey(tri.idA, tri.idB));
          } else {
            const cpx = px - tri.cx;
            const cpy = py - tri.cy;
            const cpz = pz - tri.cz;
            const d5 = abx * cpx + aby * cpy + abz * cpz;
            const d6 = acx * cpx + acy * cpy + acz * cpz;

            if (d6 >= 0 && d5 <= d6) {
              qx = tri.cx;
              qy = tri.cy;
              qz = tri.cz;
              pNorm = vertNorms.get(tri.idC);
            } else {
              const vb = d5 * d2 - d1 * d6;
              if (vb <= 0 && d2 >= 0 && d6 <= 0) {
                const w = d2 / (d2 - d6);
                qx = tri.ax + w * acx;
                qy = tri.ay + w * acy;
                qz = tri.az + w * acz;
                pNorm = edgeNorms.get(makeEdgeKey(tri.idC, tri.idA));
              } else {
                const va = d3 * d6 - d5 * d4;
                if (va <= 0 && d4 - d3 >= 0 && d5 - d6 >= 0) {
                  const w = (d4 - d3) / (d4 - d3 + (d5 - d6));
                  qx = tri.bx + w * (tri.cx - tri.bx);
                  qy = tri.by + w * (tri.cy - tri.by);
                  qz = tri.bz + w * (tri.cz - tri.bz);
                  pNorm = edgeNorms.get(makeEdgeKey(tri.idB, tri.idC));
                } else {
                  const denom = 1 / (va + vb + vc);
                  const v = vb * denom;
                  const w = vc * denom;
                  qx = tri.ax + abx * v + acx * w;
                  qy = tri.ay + aby * v + acy * w;
                  qz = tri.az + abz * v + acz * w;
                  pNorm = [tri.nx, tri.ny, tri.nz];
                }
              }
            }
          }
        }
      }

      const dx = px - qx;
      const dy = py - qy;
      const dz = pz - qz;
      const distSq = dx * dx + dy * dy + dz * dz;
      if (distSq < bestDistSq) {
        bestDistSq = distSq;
        bestQx = qx;
        bestQy = qy;
        bestQz = qz;
        const resolved = pNorm ?? [tri.nx, tri.ny, tri.nz];
        bestNx = resolved[0];
        bestNy = resolved[1];
        bestNz = resolved[2];
      }
    }

    if (bestDistSq === Infinity) continue;

    if (config.mode === 'outside') {
      const closestNormal = normalizeVec3Safe(bestNx, bestNy, bestNz);
      const outwardNormal = resolveOutwardNormal(
        [bestQx, bestQy, bestQz],
        closestNormal,
        triangles,
        closedTarget
      );
      const isInside = closedTarget
        ? isPointInsideTriangleSurface([px, py, pz], triangles, insideRayDirection)
        : (px - bestQx) * outwardNormal[0] +
            (py - bestQy) * outwardNormal[1] +
            (pz - bestQz) * outwardNormal[2] < 0;

      // Outside mode is a one-sided collision constraint: vertices already
      // outside remain untouched; vertices inside are pushed to the exterior.
      if (isInside) {
        const clearance = Math.max(0, offset);
        vert.pos = [
          bestQx + outwardNormal[0] * clearance,
          bestQy + outwardNormal[1] * clearance,
          bestQz + outwardNormal[2] * clearance,
        ];
      }
    } else if (config.mode === 'outsideSurface') {
      const d = Math.abs(offset);
      vert.pos = [
        bestQx + bestNx * d,
        bestQy + bestNy * d,
        bestQz + bestNz * d,
      ];
    } else {
      // 'onSurface'
      vert.pos = [
        bestQx + bestNx * offset,
        bestQy + bestNy * offset,
        bestQz + bestNz * offset,
      ];
    }
  }

  return working;
}

export interface EvaluatedModifierStack {
  mesh: MeshData;
  mirrorEval: MirrorEvalResult | null;
  hasMirror: boolean;
  hasSubdivide: boolean;
  hasSmooth: boolean;
  hasShrinkwrap: boolean;
  hasPostMirrorModifiers: boolean;
}

export function evaluateObjectModifiers(
  obj: SceneObject,
  allObjects?: SceneObject[],
  visitedIds?: Set<string>
): EvaluatedModifierStack {
  const hasMirror = Boolean(
    obj.mirror.enabled && (obj.mirror.axisX || obj.mirror.axisY || obj.mirror.axisZ)
  );
  const objOrigin = getObjectOrigin(obj);
  const mirrorEval = hasMirror
    ? applyMirrorModifierWithOrigins(obj.mesh, obj.mirror, objOrigin)
    : null;

  let currentMesh = mirrorEval ? mirrorEval.mesh : obj.mesh;

  const subCfg = getSubdivideConfig(obj);
  const hasSubdivide = subCfg.enabled && subCfg.levels > 0;
  if (hasSubdivide) {
    currentMesh = applySubdivideModifier(currentMesh, subCfg);
  }

  const smoothCfg = getSmoothModifierConfig(obj);
  const hasSmooth = smoothCfg.enabled && smoothCfg.iterations > 0 && smoothCfg.factor > 0;
  if (hasSmooth) {
    currentMesh = applySmoothModifier(currentMesh, smoothCfg);
  }

  const shrinkCfg = getShrinkwrapConfig(obj);
  let hasShrinkwrap = false;
  if (
    shrinkCfg.enabled &&
    shrinkCfg.targetObjectId &&
    shrinkCfg.targetObjectId !== obj.id &&
    allObjects
  ) {
    const visited = visitedIds ?? new Set<string>([obj.id]);
    if (!visited.has(shrinkCfg.targetObjectId)) {
      const targetObj = allObjects.find((o) => o.id === shrinkCfg.targetObjectId);
      if (targetObj) {
        const nextVisited = new Set(visited);
        nextVisited.add(targetObj.id);
        const targetEval = evaluateObjectModifiers(targetObj, allObjects, nextVisited);
        currentMesh = applyShrinkwrapModifier(currentMesh, targetEval.mesh, shrinkCfg);
        hasShrinkwrap = true;
      }
    }
  }

  return {
    mesh: currentMesh,
    mirrorEval,
    hasMirror,
    hasSubdivide,
    hasSmooth,
    hasShrinkwrap,
    hasPostMirrorModifiers: hasSubdivide || hasSmooth || hasShrinkwrap,
  };
}
