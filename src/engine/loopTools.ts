import { EdgeKey, MeshData, SelectionMode, Vec3 } from './types';
import {
  computeFaceNormal,
  getEdgeMap,
  getVertMap,
  normalizeVec,
  performBridgeEdgeLoops,
} from './meshOps';
import { cloneMeshData, makeEdgeKey, parseEdgeKey } from './primitives';

const subVec = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dotVec = (a: Vec3, b: Vec3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const crossVec = (a: Vec3, b: Vec3): Vec3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
const lengthVec = (a: Vec3): number => Math.hypot(a[0], a[1], a[2]);

export type LoopToolsAction =
  | 'circle'
  | 'flatten'
  | 'space'
  | 'relax'
  | 'curve'
  | 'gstretch'
  | 'bridge'
  | 'loft';

export type FillHoleMethod = 'ngon' | 'fan' | 'grid' | 'strip' | 'earclip';

export type FlattenPlaneMode = 'bestFit' | 'normal' | 'x' | 'y' | 'z';

export interface LoopToolsSettings {
  influence: number; // 0..1
  iterations: number; // 1..10 (relax)
  regular: boolean; // even spacing (circle, relax, gstretch)
  flattenCircle: boolean; // project circle onto plane
  flattenPlane: FlattenPlaneMode;
  bridgeSegments: number; // 1..8
  bridgeTwist: number; // -8..8
  fillMethod: FillHoleMethod;
  fillAllHoles: boolean;
}

export const DEFAULT_LOOP_TOOLS_SETTINGS: LoopToolsSettings = {
  influence: 1,
  iterations: 2,
  regular: true,
  flattenCircle: true,
  flattenPlane: 'bestFit',
  bridgeSegments: 1,
  bridgeTwist: 0,
  fillMethod: 'grid',
  fillAllHoles: true,
};

export interface OrderedLoop {
  verts: number[];
  edges: EdgeKey[];
  closed: boolean;
}

export type MeshOpResult =
  | { mesh: MeshData; summary: string; createdFaceIds?: number[]; modifiedVertCount?: number }
  | { error: string };

/** Computes centroid of a set of 3D positions. */
function centroidOfPositions(pts: Vec3[]): Vec3 {
  if (pts.length === 0) return [0, 0, 0];
  let x = 0,
    y = 0,
    z = 0;
  for (const p of pts) {
    x += p[0];
    y += p[1];
    z += p[2];
  }
  const inv = 1 / pts.length;
  return [x * inv, y * inv, z * inv];
}

/** Newell's method normal for a 3D polygon loop (robust even for concave/non-planar loops). */
function computeNewellNormal(pts: Vec3[]): Vec3 {
  let nx = 0,
    ny = 0,
    nz = 0;
  const n = pts.length;
  for (let i = 0; i < n; i++) {
    const cur = pts[i];
    const nxt = pts[(i + 1) % n];
    nx += (cur[1] - nxt[1]) * (cur[2] + nxt[2]);
    ny += (cur[2] - nxt[2]) * (cur[0] + nxt[0]);
    nz += (cur[0] - nxt[0]) * (cur[1] + nxt[1]);
  }
  const len = Math.hypot(nx, ny, nz);
  if (len < 1e-8) return [0, 1, 0];
  return [nx / len, ny / len, nz / len];
}

/** Builds an orthonormal tangent basis (u, v) perpendicular to unit normal n. */
function buildPlaneBasis(normal: Vec3): { u: Vec3; v: Vec3 } {
  const ref: Vec3 = Math.abs(normal[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
  const u = normalizeVec(crossVec(ref, normal));
  const v = normalizeVec(crossVec(normal, u));
  return { u, v };
}

/** Computes smallest-variance plane normal via power/Jacobi eigen decomposition of 3x3 covariance. */
function computeBestFitPlaneNormal(pts: Vec3[], center: Vec3): Vec3 {
  if (pts.length < 3) return [0, 1, 0];
  // Covariance matrix entries
  let cxx = 0,
    cxy = 0,
    cxz = 0,
    cyy = 0,
    cyz = 0,
    czz = 0;
  for (const p of pts) {
    const dx = p[0] - center[0];
    const dy = p[1] - center[1];
    const dz = p[2] - center[2];
    cxx += dx * dx;
    cxy += dx * dy;
    cxz += dx * dz;
    cyy += dy * dy;
    cyz += dy * dz;
    czz += dz * dz;
  }

  // Jacobi diagonalization for symmetric 3x3 matrix
  const a = [
    [cxx, cxy, cxz],
    [cxy, cyy, cyz],
    [cxz, cyz, czz],
  ];
  const v = [
    [1, 0, 0],
    [0, 1, 0],
    [0, 0, 1],
  ];

  for (let iter = 0; iter < 20; iter++) {
    let p = 0,
      q = 1;
    let maxVal = Math.abs(a[0][1]);
    if (Math.abs(a[0][2]) > maxVal) {
      p = 0;
      q = 2;
      maxVal = Math.abs(a[0][2]);
    }
    if (Math.abs(a[1][2]) > maxVal) {
      p = 1;
      q = 2;
      maxVal = Math.abs(a[1][2]);
    }
    if (maxVal < 1e-10) break;

    const app = a[p][p];
    const aqq = a[q][q];
    const apq = a[p][q];
    const phi = 0.5 * Math.atan2(2 * apq, aqq - app);
    const c = Math.cos(phi);
    const s = Math.sin(phi);

    for (let k = 0; k < 3; k++) {
      if (k === p || k === q) continue;
      const akp = a[k][p];
      const akq = a[k][q];
      a[k][p] = a[p][k] = c * akp - s * akq;
      a[k][q] = a[q][k] = s * akp + c * akq;
    }
    a[p][p] = c * c * app - 2 * s * c * apq + s * s * aqq;
    a[q][q] = s * s * app + 2 * s * c * apq + c * c * aqq;
    a[p][q] = a[q][p] = 0;

    for (let k = 0; k < 3; k++) {
      const vkp = v[k][p];
      const vkq = v[k][q];
      v[k][p] = c * vkp - s * vkq;
      v[k][q] = s * vkp + c * vkq;
    }
  }

  // Pick eigenvector with smallest eigenvalue
  let minIdx = 0;
  if (a[1][1] < a[minIdx][minIdx]) minIdx = 1;
  if (a[2][2] < a[minIdx][minIdx]) minIdx = 2;
  return normalizeVec([v[0][minIdx], v[1][minIdx], v[2][minIdx]]);
}

/** Partitions a list of edge keys into ordered connected loops or open chains. */
export function orderEdgesIntoLoops(edgeKeys: EdgeKey[]): OrderedLoop[] {
  const uniqueEdges = Array.from(new Set(edgeKeys));
  if (uniqueEdges.length === 0) return [];

  const remaining = new Set<EdgeKey>(uniqueEdges);
  const adj = new Map<number, number[]>();
  for (const ek of uniqueEdges) {
    const [a, b] = parseEdgeKey(ek);
    if (!adj.has(a)) adj.set(a, []);
    if (!adj.has(b)) adj.set(b, []);
    adj.get(a)!.push(b);
    adj.get(b)!.push(a);
  }

  const loops: OrderedLoop[] = [];
  for (const seed of uniqueEdges) {
    if (!remaining.has(seed)) continue;
    const [startA] = parseEdgeKey(seed);
    const queue = [startA];
    const compVerts = new Set<number>([startA]);
    while (queue.length > 0) {
      const cur = queue.shift()!;
      for (const nb of adj.get(cur) ?? []) {
        if (!compVerts.has(nb)) {
          compVerts.add(nb);
          queue.push(nb);
        }
      }
    }

    const compEdges: EdgeKey[] = [];
    for (const ek of Array.from(remaining)) {
      const [a, b] = parseEdgeKey(ek);
      if (compVerts.has(a) && compVerts.has(b)) {
        compEdges.push(ek);
        remaining.delete(ek);
      }
    }

    const localAdj = new Map<number, number[]>();
    for (const ek of compEdges) {
      const [a, b] = parseEdgeKey(ek);
      if (!localAdj.has(a)) localAdj.set(a, []);
      if (!localAdj.has(b)) localAdj.set(b, []);
      localAdj.get(a)!.push(b);
      localAdj.get(b)!.push(a);
    }

    const endpoints: number[] = [];
    for (const [vid, nbs] of localAdj.entries()) {
      if (nbs.length === 1) endpoints.push(vid);
    }
    const closed = endpoints.length === 0 && compEdges.length >= 3;
    const startVert = endpoints.length > 0 ? endpoints[0] : parseEdgeKey(compEdges[0])[0];

    const verts: number[] = [startVert];
    const visitedEdges = new Set<EdgeKey>();
    let cur = startVert;
    let prev = -1;

    while (true) {
      const nbs = localAdj.get(cur) ?? [];
      let nextVert = -1;
      for (const nb of nbs) {
        const ek = makeEdgeKey(cur, nb);
        if (visitedEdges.has(ek)) continue;
        if (nb === prev && nbs.length > 1) continue;
        nextVert = nb;
        visitedEdges.add(ek);
        break;
      }
      if (nextVert === -1) break;
      if (closed && nextVert === startVert) break;
      verts.push(nextVert);
      prev = cur;
      cur = nextVert;
    }

    if (verts.length >= 2) {
      loops.push({ verts, edges: compEdges, closed });
    }
  }

  return loops;
}

/** Collects ordered loops from current Edit Mode selection (edge, vertex, or face boundary). */
export function extractLoopsFromSelection(
  mesh: MeshData,
  mode: SelectionMode,
  selectedVerts: number[],
  selectedEdges: EdgeKey[],
  selectedFaces: number[]
): OrderedLoop[] {
  if (mode === 'edge' && selectedEdges.length > 0) {
    return orderEdgesIntoLoops(selectedEdges);
  }
  if (mode === 'face' && selectedFaces.length > 0) {
    const fSet = new Set(selectedFaces);
    const oriented = new Map<string, number>();
    const edgeKeys: EdgeKey[] = [];
    for (const f of mesh.faces) {
      if (!fSet.has(f.id)) continue;
      const n = f.vertIds.length;
      for (let i = 0; i < n; i++) {
        const u = f.vertIds[i];
        const v = f.vertIds[(i + 1) % n];
        const fwd = `${u}:${v}`;
        oriented.set(fwd, (oriented.get(fwd) ?? 0) + 1);
      }
    }
    for (const f of mesh.faces) {
      if (!fSet.has(f.id)) continue;
      const n = f.vertIds.length;
      for (let i = 0; i < n; i++) {
        const u = f.vertIds[i];
        const v = f.vertIds[(i + 1) % n];
        if (!oriented.has(`${v}:${u}`)) {
          edgeKeys.push(makeEdgeKey(u, v));
        }
      }
    }
    return orderEdgesIntoLoops(edgeKeys);
  }
  if (selectedVerts.length > 0) {
    const vSet = new Set(selectedVerts);
    const edgeMap = getEdgeMap(mesh);
    const edges: EdgeKey[] = [];
    for (const ek of edgeMap.keys()) {
      const [a, b] = parseEdgeKey(ek);
      if (vSet.has(a) && vSet.has(b)) edges.push(ek);
    }
    if (edges.length > 0) return orderEdgesIntoLoops(edges);
  }
  return [];
}

/** Collects all unique vertex IDs referenced by the current Edit Mode selection. */
function collectSelectionVertIds(
  mesh: MeshData,
  mode: SelectionMode,
  selectedVerts: number[],
  selectedEdges: EdgeKey[],
  selectedFaces: number[]
): number[] {
  const out = new Set<number>();
  if (mode === 'vertex') {
    for (const vid of selectedVerts) out.add(vid);
  } else if (mode === 'edge') {
    for (const ek of selectedEdges) {
      const [a, b] = parseEdgeKey(ek);
      out.add(a);
      out.add(b);
    }
  } else if (mode === 'face') {
    const fSet = new Set(selectedFaces);
    for (const f of mesh.faces) {
      if (!fSet.has(f.id)) continue;
      for (const vid of f.vertIds) out.add(vid);
    }
  }
  return Array.from(out);
}

/** Linear blend helper by influence [0..1]. */
function blendVec(orig: Vec3, target: Vec3, t: number): Vec3 {
  const k = Math.max(0, Math.min(1, t));
  return [
    orig[0] + (target[0] - orig[0]) * k,
    orig[1] + (target[1] - orig[1]) * k,
    orig[2] + (target[2] - orig[2]) * k,
  ];
}

/** Computes average vertex normal from adjacent faces. */
function computeSelectionAverageNormal(mesh: MeshData, vertIds: number[]): Vec3 {
  const vSet = new Set(vertIds);
  const vMap = getVertMap(mesh);
  let nx = 0,
    ny = 0,
    nz = 0;
  for (const f of mesh.faces) {
    if (!f.vertIds.some((id) => vSet.has(id))) continue;
    const n = computeFaceNormal(f, vMap);
    nx += n[0];
    ny += n[1];
    nz += n[2];
  }
  const len = Math.hypot(nx, ny, nz);
  if (len < 1e-6) return [0, 1, 0];
  return [nx / len, ny / len, nz / len];
}

/** Redistributes vertices evenly by arc length along a loop/chain. */
function spacePositionsAlongLoop(pts: Vec3[], closed: boolean): Vec3[] {
  const n = pts.length;
  if (n < 3) return pts.map((p) => [...p] as Vec3);

  const count = closed ? n + 1 : n;
  const cumLen: number[] = [0];
  for (let i = 1; i < count; i++) {
    const a = pts[(i - 1) % n];
    const b = pts[i % n];
    cumLen.push(cumLen[i - 1] + lengthVec(subVec(b, a)));
  }
  const total = cumLen[cumLen.length - 1];
  if (total < 1e-6) return pts.map((p) => [...p] as Vec3);

  const segCount = closed ? n : n - 1;
  const out: Vec3[] = [];
  for (let i = 0; i < n; i++) {
    if (!closed && (i === 0 || i === n - 1)) {
      out.push([...pts[i]] as Vec3);
      continue;
    }
    const targetDist = (total * i) / segCount;
    let seg = 0;
    while (seg < cumLen.length - 2 && cumLen[seg + 1] < targetDist) seg++;
    const d0 = cumLen[seg];
    const d1 = cumLen[seg + 1];
    const frac = d1 - d0 > 1e-8 ? (targetDist - d0) / (d1 - d0) : 0;
    const pA = pts[seg % n];
    const pB = pts[(seg + 1) % n];
    out.push([
      pA[0] + (pB[0] - pA[0]) * frac,
      pA[1] + (pB[1] - pA[1]) * frac,
      pA[2] + (pB[2] - pA[2]) * frac,
    ]);
  }
  return out;
}

/** Catmull-Rom interpolation helper between p1 and p2 given neighbor controls p0 and p3. */
function catmullRom(p0: Vec3, p1: Vec3, p2: Vec3, p3: Vec3, t: number): Vec3 {
  const t2 = t * t;
  const t3 = t2 * t;
  return [
    0.5 * (2 * p1[0] + (-p0[0] + p2[0]) * t + (2 * p0[0] - 5 * p1[0] + 4 * p2[0] - p3[0]) * t2 + (-p0[0] + 3 * p1[0] - 3 * p2[0] + p3[0]) * t3),
    0.5 * (2 * p1[1] + (-p0[1] + p2[1]) * t + (2 * p0[1] - 5 * p1[1] + 4 * p2[1] - p3[1]) * t2 + (-p0[1] + 3 * p1[1] - 3 * p2[1] + p3[1]) * t3),
    0.5 * (2 * p1[2] + (-p0[2] + p2[2]) * t + (2 * p0[2] - 5 * p1[2] + 4 * p2[2] - p3[2]) * t2 + (-p0[2] + 3 * p1[2] - 3 * p2[2] + p3[2]) * t3),
  ];
}

/** Executes a Blender-style LoopTools operation on the current Edit Mode selection. */
export function applyLoopToolsOperation(
  mesh: MeshData,
  action: LoopToolsAction,
  mode: SelectionMode,
  selectedVerts: number[],
  selectedEdges: EdgeKey[],
  selectedFaces: number[],
  settings: LoopToolsSettings
): MeshOpResult {
  const influence = Math.max(0, Math.min(1, settings.influence));

  // --- BRIDGE ---
  if (action === 'bridge') {
    const loops = extractLoopsFromSelection(mesh, mode, selectedVerts, selectedEdges, selectedFaces);
    if (loops.length !== 2) {
      return { error: 'Bridge membutuhkan tepat 2 edge loop yang terpisah.' };
    }
    const res = performBridgeEdgeLoops(
      mesh,
      loops[0].edges,
      loops[1].edges,
      Math.max(1, Math.round(settings.bridgeSegments)),
      Math.round(settings.bridgeTwist),
      0
    );
    if ('error' in res) return res;
    return {
      mesh: res.mesh,
      createdFaceIds: res.createdFaceIds,
      summary: `Bridge: ${res.createdFaceIds.length} face dibuat`,
    };
  }

  // --- LOFT ---
  if (action === 'loft') {
    const loops = extractLoopsFromSelection(mesh, mode, selectedVerts, selectedEdges, selectedFaces);
    if (loops.length < 2) {
      return { error: 'Loft membutuhkan minimal 2 edge loop.' };
    }
    const vMap = getVertMap(mesh);
    const loopCentroids = loops.map((l) =>
      centroidOfPositions(l.verts.map((id) => vMap.get(id)?.pos ?? [0, 0, 0]))
    );
    // Start from an end loop (furthest pair endpoint) for clean ordering
    let startIdx = 0;
    let maxDist = -1;
    for (let i = 0; i < loops.length; i++) {
      for (let j = i + 1; j < loops.length; j++) {
        const d = lengthVec(subVec(loopCentroids[i], loopCentroids[j]));
        if (d > maxDist) {
          maxDist = d;
          startIdx = i;
        }
      }
    }
    const used = new Set<number>([startIdx]);
    const ordered: OrderedLoop[] = [loops[startIdx]];
    let lastCentroid = loopCentroids[startIdx];
    while (ordered.length < loops.length) {
      let bestIdx = -1;
      let bestD = Infinity;
      for (let i = 0; i < loops.length; i++) {
        if (used.has(i)) continue;
        const d = lengthVec(subVec(lastCentroid, loopCentroids[i]));
        if (d < bestD) {
          bestD = d;
          bestIdx = i;
        }
      }
      if (bestIdx === -1) break;
      used.add(bestIdx);
      ordered.push(loops[bestIdx]);
      lastCentroid = loopCentroids[bestIdx];
    }

    let working = cloneMeshData(mesh);
    const allCreated: number[] = [];
    for (let i = 0; i < ordered.length - 1; i++) {
      const res = performBridgeEdgeLoops(
        working,
        ordered[i].edges,
        ordered[i + 1].edges,
        Math.max(1, Math.round(settings.bridgeSegments)),
        Math.round(settings.bridgeTwist),
        0
      );
      if ('error' in res) return res;
      working = res.mesh;
      allCreated.push(...res.createdFaceIds);
    }
    return {
      mesh: working,
      createdFaceIds: allCreated,
      summary: `Loft: ${ordered.length} loop → ${allCreated.length} face`,
    };
  }

  // --- FLATTEN ---
  if (action === 'flatten') {
    const selVertIds = collectSelectionVertIds(mesh, mode, selectedVerts, selectedEdges, selectedFaces);
    if (selVertIds.length < 3) {
      return { error: 'Flatten membutuhkan minimal 3 vertex terpilih.' };
    }
    const working = cloneMeshData(mesh);
    const vMap = getVertMap(working);
    const pts = selVertIds.map((id) => vMap.get(id)!.pos);
    const center = centroidOfPositions(pts);
    let planeNormal: Vec3;
    if (settings.flattenPlane === 'x') planeNormal = [1, 0, 0];
    else if (settings.flattenPlane === 'y') planeNormal = [0, 1, 0];
    else if (settings.flattenPlane === 'z') planeNormal = [0, 0, 1];
    else if (settings.flattenPlane === 'normal') planeNormal = computeSelectionAverageNormal(working, selVertIds);
    else planeNormal = computeBestFitPlaneNormal(pts, center);

    for (const vid of selVertIds) {
      const v = vMap.get(vid);
      if (!v) continue;
      const dist = dotVec(subVec(v.pos, center), planeNormal);
      const target: Vec3 = [
        v.pos[0] - planeNormal[0] * dist,
        v.pos[1] - planeNormal[1] * dist,
        v.pos[2] - planeNormal[2] * dist,
      ];
      v.pos = blendVec(v.pos, target, influence);
    }
    return {
      mesh: working,
      modifiedVertCount: selVertIds.length,
      summary: `Flatten (${settings.flattenPlane}): ${selVertIds.length} vertex`,
    };
  }

  // --- Loop-based operations: circle, space, relax, curve, gstretch ---
  const loops = extractLoopsFromSelection(mesh, mode, selectedVerts, selectedEdges, selectedFaces);
  if (loops.length === 0) {
    return { error: 'Pilih minimal satu edge/vertex loop yang terhubung.' };
  }

  const working = cloneMeshData(mesh);
  const vMap = getVertMap(working);
  let totalVerts = 0;

  for (const loop of loops) {
    const n = loop.verts.length;
    if (n < 3) continue;
    const origPts = loop.verts.map((id) => [...vMap.get(id)!.pos] as Vec3);
    totalVerts += n;

    if (action === 'circle') {
      const center = centroidOfPositions(origPts);
      const normal = computeBestFitPlaneNormal(origPts, center);
      const { u, v } = buildPlaneBasis(normal);
      const projected = origPts.map((p) => {
        const d = subVec(p, center);
        return { x: dotVec(d, u), y: dotVec(d, v), nOff: dotVec(d, normal) };
      });
      const avgRadius =
        projected.reduce((acc, pr) => acc + Math.hypot(pr.x, pr.y), 0) / Math.max(1, n);
      if (avgRadius < 1e-6) continue;

      const angles = projected.map((pr) => Math.atan2(pr.y, pr.x));
      // Sort vertices along circle angle order to avoid self-twisting when regularizing
      const startAngle = angles[0];
      const stepSign =
        n >= 3
          ? (() => {
              let delta = angles[1] - angles[0];
              while (delta > Math.PI) delta -= Math.PI * 2;
              while (delta < -Math.PI) delta += Math.PI * 2;
              return delta >= 0 ? 1 : -1;
            })()
          : 1;

      for (let i = 0; i < n; i++) {
        const ang = settings.regular
          ? startAngle + stepSign * ((2 * Math.PI * i) / (loop.closed ? n : Math.max(1, n - 1)))
          : angles[i];
        const cx = Math.cos(ang) * avgRadius;
        const cy = Math.sin(ang) * avgRadius;
        const nOffset = settings.flattenCircle ? 0 : projected[i].nOff;
        const target: Vec3 = [
          center[0] + u[0] * cx + v[0] * cy + normal[0] * nOffset,
          center[1] + u[1] * cx + v[1] * cy + normal[1] * nOffset,
          center[2] + u[2] * cx + v[2] * cy + normal[2] * nOffset,
        ];
        const vert = vMap.get(loop.verts[i]);
        if (vert) vert.pos = blendVec(origPts[i], target, influence);
      }
      continue;
    }

    if (action === 'space') {
      const spaced = spacePositionsAlongLoop(origPts, loop.closed);
      for (let i = 0; i < n; i++) {
        const vert = vMap.get(loop.verts[i]);
        if (vert) vert.pos = blendVec(origPts[i], spaced[i], influence);
      }
      continue;
    }

    if (action === 'relax') {
      const iters = Math.max(1, Math.min(10, Math.round(settings.iterations)));
      let cur = origPts.map((p) => [...p] as Vec3);
      for (let it = 0; it < iters; it++) {
        const next: Vec3[] = cur.map((p) => [...p] as Vec3);
        for (let i = 0; i < n; i++) {
          if (!loop.closed && (i === 0 || i === n - 1)) continue;
          const prev = cur[(i - 1 + n) % n];
          const nxt = cur[(i + 1) % n];
          const mid: Vec3 = [
            (prev[0] + nxt[0]) * 0.5,
            (prev[1] + nxt[1]) * 0.5,
            (prev[2] + nxt[2]) * 0.5,
          ];
          next[i] = blendVec(cur[i], mid, 0.5);
        }
        cur = settings.regular ? spacePositionsAlongLoop(next, loop.closed) : next;
      }
      for (let i = 0; i < n; i++) {
        const vert = vMap.get(loop.verts[i]);
        if (vert) vert.pos = blendVec(origPts[i], cur[i], influence);
      }
      continue;
    }

    if (action === 'curve') {
      // Smooth Catmull-Rom curve interpolating evenly sampled control anchors
      const targetPts: Vec3[] = origPts.map((p) => [...p] as Vec3);
      const anchorCount = Math.min(n, Math.max(2, Math.round(n / 2)));
      const anchorIndices: number[] = [];
      for (let k = 0; k < anchorCount; k++) {
        anchorIndices.push(
          loop.closed
            ? Math.floor((k * n) / anchorCount)
            : Math.round((k * (n - 1)) / Math.max(1, anchorCount - 1))
        );
      }
      const uniqueAnchors = Array.from(new Set(anchorIndices)).sort((a, b) => a - b);
      const anchors = uniqueAnchors.map((idx) => origPts[idx]);
      const m = anchors.length;
      if (m >= 2) {
        for (let s = 0; s < (loop.closed ? m : m - 1); s++) {
          const idxStart = uniqueAnchors[s];
          const idxEnd = loop.closed ? uniqueAnchors[(s + 1) % m] : uniqueAnchors[s + 1];
          const p0 = anchors[loop.closed ? (s - 1 + m) % m : Math.max(0, s - 1)];
          const p1 = anchors[s];
          const p2 = anchors[(s + 1) % m];
          const p3 = anchors[loop.closed ? (s + 2) % m : Math.min(m - 1, s + 2)];
          const span = loop.closed ? (idxEnd - idxStart + n) % n : idxEnd - idxStart;
          for (let step = 1; step < span; step++) {
            const t = step / span;
            const vi = (idxStart + step) % n;
            targetPts[vi] = catmullRom(p0, p1, p2, p3, t);
          }
        }
      }
      for (let i = 0; i < n; i++) {
        const vert = vMap.get(loop.verts[i]);
        if (vert) vert.pos = blendVec(origPts[i], targetPts[i], influence);
      }
      continue;
    }

    if (action === 'gstretch') {
      let a: Vec3;
      let b: Vec3;
      if (!loop.closed) {
        a = origPts[0];
        b = origPts[n - 1];
      } else {
        // Furthest pair in closed loop defines principal line
        a = origPts[0];
        b = origPts[Math.floor(n / 2)];
      }
      const dir = subVec(b, a);
      const lenSq = dotVec(dir, dir);
      if (lenSq < 1e-8) continue;
      for (let i = 0; i < n; i++) {
        let t: number;
        if (settings.regular) {
          t = n > 1 ? i / (n - 1) : 0;
        } else {
          t = dotVec(subVec(origPts[i], a), dir) / lenSq;
          t = Math.max(0, Math.min(1, t));
        }
        const target: Vec3 = [a[0] + dir[0] * t, a[1] + dir[1] * t, a[2] + dir[2] * t];
        const vert = vMap.get(loop.verts[i]);
        if (vert) vert.pos = blendVec(origPts[i], target, influence);
      }
    }
  }

  const labelMap: Record<LoopToolsAction, string> = {
    circle: 'Circle',
    flatten: 'Flatten',
    space: 'Space',
    relax: 'Relax',
    curve: 'Curve',
    gstretch: 'Gstretch',
    bridge: 'Bridge',
    loft: 'Loft',
  };
  return {
    mesh: working,
    modifiedVertCount: totalVerts,
    summary: `LoopTools ${labelMap[action]}: ${loops.length} loop (${totalVerts} vertex)`,
  };
}

/**
 * Finds all closed boundary loops (edges belonging to exactly 1 face).
 * Returns loops oriented opposite to the adjacent face edge so newly filled faces point outward.
 */
export function findBoundaryLoops(mesh: MeshData, filterEdges?: Set<EdgeKey>): OrderedLoop[] {
  const edgeCount = new Map<EdgeKey, number>();
  const directedRef = new Map<EdgeKey, [number, number]>();

  for (const f of mesh.faces) {
    const n = f.vertIds.length;
    for (let i = 0; i < n; i++) {
      const u = f.vertIds[i];
      const v = f.vertIds[(i + 1) % n];
      const ek = makeEdgeKey(u, v);
      edgeCount.set(ek, (edgeCount.get(ek) ?? 0) + 1);
      directedRef.set(ek, [u, v]);
    }
  }

  const boundaryEdges: EdgeKey[] = [];
  for (const [ek, count] of edgeCount.entries()) {
    if (count !== 1) continue;
    if (filterEdges && filterEdges.size > 0 && !filterEdges.has(ek)) continue;
    boundaryEdges.push(ek);
  }

  const rawLoops = orderEdgesIntoLoops(boundaryEdges).filter(
    (l) => l.closed && l.verts.length >= 3
  );

  // Align winding opposite to the existing adjacent face edge direction
  return rawLoops.map((loop) => {
    if (loop.verts.length < 3) return loop;
    const a = loop.verts[0];
    const b = loop.verts[1];
    const ek = makeEdgeKey(a, b);
    const ref = directedRef.get(ek);
    if (ref && ref[0] === a && ref[1] === b) {
      // Same direction as neighbor face -> reverse so hole cap faces outward
      return { ...loop, verts: [...loop.verts].reverse() };
    }
    return loop;
  });
}

/** 2D signed area of a projected polygon. */
function signedArea2D(pts: [number, number][]): number {
  let sum = 0;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % pts.length];
    sum += a[0] * b[1] - b[0] * a[1];
  }
  return sum * 0.5;
}

/** Robust ear-clipping triangulation on a 2D polygon returning index triples relative to input loop. */
function earClipIndices(pts2d: [number, number][]): [number, number, number][] {
  const n = pts2d.length;
  if (n < 3) return [];
  if (n === 3) return [[0, 1, 2]];

  const ccw = signedArea2D(pts2d) >= 0;
  const indices = Array.from({ length: n }, (_, i) => i);
  const tris: [number, number, number][] = [];

  const cross = (a: [number, number], b: [number, number], c: [number, number]) =>
    (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);

  const pointInTri = (
    p: [number, number],
    a: [number, number],
    b: [number, number],
    c: [number, number]
  ) => {
    const c1 = cross(a, b, p);
    const c2 = cross(b, c, p);
    const c3 = cross(c, a, p);
    return ccw ? c1 >= -1e-7 && c2 >= -1e-7 && c3 >= -1e-7 : c1 <= 1e-7 && c2 <= 1e-7 && c3 <= 1e-7;
  };

  let guard = n * n + 10;
  while (indices.length > 3 && guard-- > 0) {
    let earFound = false;
    const m = indices.length;
    for (let i = 0; i < m; i++) {
      const iPrev = indices[(i - 1 + m) % m];
      const iCur = indices[i];
      const iNext = indices[(i + 1) % m];
      const a = pts2d[iPrev];
      const b = pts2d[iCur];
      const c = pts2d[iNext];
      const cr = cross(a, b, c);
      if (ccw ? cr <= 1e-7 : cr >= -1e-7) continue;

      let containsAny = false;
      for (let j = 0; j < m; j++) {
        const idx = indices[j];
        if (idx === iPrev || idx === iCur || idx === iNext) continue;
        if (pointInTri(pts2d[idx], a, b, c)) {
          containsAny = true;
          break;
        }
      }
      if (containsAny) continue;

      tris.push([iPrev, iCur, iNext]);
      indices.splice(i, 1);
      earFound = true;
      break;
    }
    if (!earFound) {
      // Fallback fan for nearly collinear/degenerate polygons so no hole stays un-capped
      for (let k = 1; k < indices.length - 1; k++) {
        tris.push([indices[0], indices[k], indices[k + 1]]);
      }
      return tris;
    }
  }
  if (indices.length === 3) {
    tris.push([indices[0], indices[1], indices[2]]);
  }
  return tris;
}

/**
 * Fills closed boundary hole(s) using the chosen professional topology method:
 * - `'ngon'`: single N-gon face per hole
 * - `'fan'`: triangle fan with new centroid vertex
 * - `'grid'`: all-quad Coons-patch grid fill (even-sided loops)
 * - `'strip'`: opposite-edge quad strip bridge fill
 * - `'earclip'`: smart planar ear-clipping triangulation (handles concave holes!)
 */
export function fillHolesInMesh(
  mesh: MeshData,
  method: FillHoleMethod,
  selectedEdges: EdgeKey[] = [],
  allHolesIfEmpty = true
): MeshOpResult {
  const working = cloneMeshData(mesh);
  const vMap = getVertMap(working);
  const selSet = new Set(selectedEdges);

  // Try user-selected closed loops first (even if internal, e.g. filling a selected edge ring)
  let loops: OrderedLoop[] = [];
  if (selSet.size >= 3) {
    const boundaryMatches = findBoundaryLoops(working, selSet);
    if (boundaryMatches.length > 0) {
      loops = boundaryMatches;
    } else {
      loops = orderEdgesIntoLoops(Array.from(selSet)).filter(
        (l) => l.closed && l.verts.length >= 3
      );
    }
  } else if (allHolesIfEmpty) {
    loops = findBoundaryLoops(working);
  }

  if (loops.length === 0) {
    return {
      error:
        selSet.size > 0
          ? 'Edge terpilih belum membentuk loop lubang tertutup.'
          : 'Tidak ada lubang (boundary loop) terbuka pada mesh ini.',
    };
  }

  const createdFaceIds: number[] = [];
  let skippedOddGrid = 0;

  const pushFace = (vertIds: number[]) => {
    if (vertIds.length < 3) return;
    if (new Set(vertIds).size < 3) return;
    const fid = working.nextFaceId++;
    working.faces.push({ id: fid, vertIds });
    createdFaceIds.push(fid);
  };

  for (const loop of loops) {
    const verts = loop.verts;
    const n = verts.length;
    if (n < 3) continue;

    if (method === 'ngon' || n === 3) {
      pushFace([...verts]);
      continue;
    }

    if (method === 'fan') {
      const center = centroidOfPositions(verts.map((id) => vMap.get(id)!.pos));
      const cId = working.nextVertId++;
      working.vertices.push({ id: cId, pos: center });
      vMap.set(cId, working.vertices[working.vertices.length - 1]);
      for (let i = 0; i < n; i++) {
        pushFace([verts[i], verts[(i + 1) % n], cId]);
      }
      continue;
    }

    if (method === 'strip') {
      // Zip opposite sides of the boundary loop into clean quads (and 1 cap tri if odd)
      let lo = 0;
      let hi = n - 1;
      while (hi - lo >= 3) {
        pushFace([verts[lo], verts[lo + 1], verts[hi - 1], verts[hi]]);
        lo++;
        hi--;
      }
      if (hi - lo === 2) {
        pushFace([verts[lo], verts[lo + 1], verts[hi]]);
      }
      continue;
    }

    if (method === 'earclip') {
      const pts = verts.map((id) => vMap.get(id)!.pos);
      const center = centroidOfPositions(pts);
      const normal = computeNewellNormal(pts);
      const { u, v } = buildPlaneBasis(normal);
      const pts2d: [number, number][] = pts.map((p) => {
        const d = subVec(p, center);
        return [dotVec(d, u), dotVec(d, v)];
      });
      const tris = earClipIndices(pts2d);
      for (const [a, b, c] of tris) {
        pushFace([verts[a], verts[b], verts[c]]);
      }
      continue;
    }

    if (method === 'grid') {
      if (n % 2 !== 0) {
        skippedOddGrid++;
        continue;
      }
      const half = n / 2;
      // Pick closest-to-square split: rows + cols === half
      const cols = Math.max(1, Math.floor(half / 2));
      const rows = half - cols;

      // Perimeter sides:
      // Bottom: verts[0 .. cols]           (cols + 1 verts, u=0..cols, v=0)
      // Right:  verts[cols .. cols+rows]   (rows + 1 verts, u=cols, v=0..rows)
      // Top:    verts[cols+rows .. 2*cols+rows] reversed (u=0..cols, v=rows)
      // Left:   verts[2*cols+rows .. n] + verts[0] reversed (u=0, v=0..rows)
      const grid: number[][] = Array.from({ length: rows + 1 }, () =>
        new Array<number>(cols + 1).fill(-1)
      );

      for (let u = 0; u <= cols; u++) grid[0][u] = verts[u];
      for (let v = 0; v <= rows; v++) grid[v][cols] = verts[cols + v];
      for (let u = 0; u <= cols; u++) grid[rows][cols - u] = verts[cols + rows + u];
      for (let v = 1; v < rows; v++) grid[rows - v][0] = verts[2 * cols + rows + v];

      // Coons patch bilinear interior vertices
      const p00 = vMap.get(grid[0][0])!.pos;
      const p10 = vMap.get(grid[0][cols])!.pos;
      const p01 = vMap.get(grid[rows][0])!.pos;
      const p11 = vMap.get(grid[rows][cols])!.pos;

      for (let v = 1; v < rows; v++) {
        const tv = v / rows;
        const pL = vMap.get(grid[v][0])!.pos;
        const pR = vMap.get(grid[v][cols])!.pos;
        for (let u = 1; u < cols; u++) {
          const tu = u / cols;
          const pB = vMap.get(grid[0][u])!.pos;
          const pT = vMap.get(grid[rows][u])!.pos;
          const pos: Vec3 = [
            (1 - tu) * pL[0] + tu * pR[0] + (1 - tv) * pB[0] + tv * pT[0]
              - ((1 - tu) * (1 - tv) * p00[0] + tu * (1 - tv) * p10[0] + (1 - tu) * tv * p01[0] + tu * tv * p11[0]),
            (1 - tu) * pL[1] + tu * pR[1] + (1 - tv) * pB[1] + tv * pT[1]
              - ((1 - tu) * (1 - tv) * p00[1] + tu * (1 - tv) * p10[1] + (1 - tu) * tv * p01[1] + tu * tv * p11[1]),
            (1 - tu) * pL[2] + tu * pR[2] + (1 - tv) * pB[2] + tv * pT[2]
              - ((1 - tu) * (1 - tv) * p00[2] + tu * (1 - tv) * p10[2] + (1 - tu) * tv * p01[2] + tu * tv * p11[2]),
          ];
          const vid = working.nextVertId++;
          working.vertices.push({ id: vid, pos });
          vMap.set(vid, working.vertices[working.vertices.length - 1]);
          grid[v][u] = vid;
        }
      }

      for (let v = 0; v < rows; v++) {
        for (let u = 0; u < cols; u++) {
          pushFace([grid[v][u], grid[v][u + 1], grid[v + 1][u + 1], grid[v + 1][u]]);
        }
      }
    }
  }

  if (createdFaceIds.length === 0 && skippedOddGrid > 0) {
    return {
      error: `Grid Fill membutuhkan jumlah edge genap (ditemukan ${skippedOddGrid} lubang ganjil). Gunakan Strip, Ear-Clip, atau Triangle Fan.`,
    };
  }

  const labelMap: Record<FillHoleMethod, string> = {
    ngon: 'N-Gon',
    fan: 'Triangle Fan',
    grid: 'Grid Fill (Quad)',
    strip: 'Strip Fill',
    earclip: 'Ear-Clip (Smart)',
  };
  const suffix = skippedOddGrid > 0 ? ` (${skippedOddGrid} lubang ganjil dilewati)` : '';
  return {
    mesh: working,
    createdFaceIds,
    summary: `Fill ${labelMap[method]}: ${createdFaceIds.length} face baru${suffix}`,
  };
}
