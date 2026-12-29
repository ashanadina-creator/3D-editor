import { cloneMeshData, makeEdgeKey, parseEdgeKey } from './primitives';
import { add3, cross3, dot3, norm3, scale3, sub3 } from './math';
import { invRotateVecByQuat, MirrorQuat, rotateVecByQuat } from './mirrorModifier';
import {
  ActiveBridgeSession,
  ActiveExtrudeSession,
  EdgeKey,
  MeshData,
  MeshFace,
  MeshVertex,
  SelectionMode,
  Vec3,
} from './types';

export interface EdgeInfo {
  key: EdgeKey;
  a: number;
  b: number;
  faceIds: number[];
}

export function getVertMap(mesh: MeshData): Map<number, MeshVertex> {
  const map = new Map<number, MeshVertex>();
  for (const v of mesh.vertices) map.set(v.id, v);
  return map;
}

export function getFaceMap(mesh: MeshData): Map<number, MeshFace> {
  const map = new Map<number, MeshFace>();
  for (const f of mesh.faces) map.set(f.id, f);
  return map;
}

export function findEdgeRingFromEdges(mesh: MeshData, edgeKeys: EdgeKey[]): EdgeKey[] {
  const edgeMap = getEdgeMap(mesh);
  const faceMap = getFaceMap(mesh);
  const ring = new Set<EdgeKey>(edgeKeys.filter((key) => edgeMap.has(key)));
  const queue = Array.from(ring);

  // Walk through quad faces by repeatedly taking the edge opposite the
  // current edge. This produces an edge ring, not an edge loop.
  for (let cursor = 0; cursor < queue.length; cursor++) {
    const current = edgeMap.get(queue[cursor]);
    if (!current) continue;
    for (const faceId of current.faceIds) {
      const face = faceMap.get(faceId);
      if (!face || face.vertIds.length !== 4) continue;
      for (let i = 0; i < 4; i++) {
        const a = face.vertIds[i];
        const b = face.vertIds[(i + 1) % 4];
        if (makeEdgeKey(a, b) !== current.key) continue;
        const opposite = makeEdgeKey(face.vertIds[(i + 2) % 4], face.vertIds[(i + 3) % 4]);
        if (edgeMap.has(opposite) && !ring.has(opposite)) {
          ring.add(opposite);
          queue.push(opposite);
        }
        break;
      }
    }
  }
  return Array.from(ring);
}

export function findEdgeRingFromVertices(mesh: MeshData, vertexIds: number[]): EdgeKey[] {
  const selected = new Set<EdgeKey>();
  const edgeMap = getEdgeMap(mesh);
  const selectedVerts = new Set(vertexIds);
  if (selectedVerts.size === 0) return [];
  // Seed the ring with the edge opposite each selected vertex in adjacent quad faces.
  for (const face of mesh.faces) {
    if (face.vertIds.length !== 4) continue;
    for (let i = 0; i < 4; i++) {
      if (!selectedVerts.has(face.vertIds[i])) continue;
      const a = face.vertIds[(i + 2) % 4];
      const b = face.vertIds[(i + 3) % 4];
      const key = makeEdgeKey(a, b);
      if (edgeMap.has(key)) selected.add(key);
    }
  }
  return Array.from(selected);
}

export function getEdgeMap(mesh: MeshData): Map<EdgeKey, EdgeInfo> {
  const map = new Map<EdgeKey, EdgeInfo>();
  for (const f of mesh.faces) {
    const n = f.vertIds.length;
    for (let i = 0; i < n; i++) {
      const a = f.vertIds[i];
      const b = f.vertIds[(i + 1) % n];
      const key = makeEdgeKey(a, b);
      let info = map.get(key);
      if (!info) {
        info = { key, a: Math.min(a, b), b: Math.max(a, b), faceIds: [] };
        map.set(key, info);
      }
      if (!info.faceIds.includes(f.id)) {
        info.faceIds.push(f.id);
      }
    }
  }
  return map;
}

export const subVec = sub3;
export const addVec = add3;
export const scaleVec = scale3;
export const crossVec = cross3;
export const dotVec = dot3;
export function normalizeVec(v: Vec3): Vec3 {
  return norm3(v);
}

export function computeFaceNormal(face: MeshFace, vertMap: Map<number, MeshVertex>): Vec3 {
  const n = face.vertIds.length;
  if (n < 3) return [0, 1, 0];
  let nx = 0;
  let ny = 0;
  let nz = 0;
  // Newell's method for robust polygon normals
  for (let i = 0; i < n; i++) {
    const curr = vertMap.get(face.vertIds[i])?.pos;
    const next = vertMap.get(face.vertIds[(i + 1) % n])?.pos;
    if (!curr || !next) continue;
    nx += (curr[1] - next[1]) * (curr[2] + next[2]);
    ny += (curr[2] - next[2]) * (curr[0] + next[0]);
    nz += (curr[0] - next[0]) * (curr[1] + next[1]);
  }
  return normalizeVec([nx, ny, nz]);
}

export function computeFaceCentroid(face: MeshFace, vertMap: Map<number, MeshVertex>): Vec3 {
  let x = 0;
  let y = 0;
  let z = 0;
  let count = 0;
  for (const vid of face.vertIds) {
    const v = vertMap.get(vid);
    if (v) {
      x += v.pos[0];
      y += v.pos[1];
      z += v.pos[2];
      count++;
    }
  }
  if (count === 0) return [0, 0, 0];
  return [x / count, y / count, z / count];
}

export function computeAllVertexNormals(mesh: MeshData): Map<number, Vec3> {
  const vertMap = getVertMap(mesh);
  const acc = new Map<number, Vec3>();
  for (const v of mesh.vertices) acc.set(v.id, [0, 0, 0]);

  for (const f of mesh.faces) {
    const fn = computeFaceNormal(f, vertMap);
    for (const vid of f.vertIds) {
      const prev = acc.get(vid) ?? [0, 0, 0];
      acc.set(vid, [prev[0] + fn[0], prev[1] + fn[1], prev[2] + fn[2]]);
    }
  }

  const out = new Map<number, Vec3>();
  for (const [vid, sum] of acc.entries()) {
    out.set(vid, normalizeVec(sum));
  }
  return out;
}

/**
 * Finds an edge loop starting from `startEdgeKey`.
 * - If `startEdgeKey` is a boundary edge (1 adjacent face), walks connected boundary edges.
 * - Otherwise walks across opposite edges of quad faces.
 */
export function findEdgeLoop(mesh: MeshData, startEdgeKey: EdgeKey): EdgeKey[] {
  const edgeMap = getEdgeMap(mesh);
  const faceMap = getFaceMap(mesh);
  const startInfo = edgeMap.get(startEdgeKey);
  if (!startInfo) return [startEdgeKey];

  const visited = new Set<EdgeKey>([startEdgeKey]);

  if (startInfo.faceIds.length === 1) {
    // Boundary edge loop walk
    const boundaryEdgesByVert = new Map<number, EdgeInfo[]>();
    for (const info of edgeMap.values()) {
      if (info.faceIds.length === 1) {
        if (!boundaryEdgesByVert.has(info.a)) boundaryEdgesByVert.set(info.a, []);
        if (!boundaryEdgesByVert.has(info.b)) boundaryEdgesByVert.set(info.b, []);
        boundaryEdgesByVert.get(info.a)!.push(info);
        boundaryEdgesByVert.get(info.b)!.push(info);
      }
    }

    const walkBoundary = (initialVert: number) => {
      let currVert = initialVert;
      let steps = 0;
      while (steps < 500) {
        steps++;
        const candidates = (boundaryEdgesByVert.get(currVert) ?? []).filter(
          (e) => !visited.has(e.key)
        );
        if (candidates.length === 0) break;
        const nextEdge = candidates[0];
        visited.add(nextEdge.key);
        currVert = nextEdge.a === currVert ? nextEdge.b : nextEdge.a;
      }
    };

    walkBoundary(startInfo.a);
    walkBoundary(startInfo.b);
    return Array.from(visited);
  }

  // Interior quad edge loop walk
  const walkQuadLoop = (fromVert: number, currEdge: EdgeInfo) => {
    let v = fromVert;
    let edge = currEdge;
    let steps = 0;
    while (steps < 500) {
      steps++;
      // Find faces sharing vertex `v` that are quads and contain `edge`?
      // Actually we want the edge continuing straight through vertex `v` across the two quads touching `edge`!
      const adjFaces = edge.faceIds
        .map((fid) => faceMap.get(fid))
        .filter((f): f is MeshFace => Boolean(f));

      // Collect faces touching vertex `v` that do NOT contain `edge`
      const edgeOtherVert = edge.a === v ? edge.b : edge.a;
      // In a manifold quad grid, around vertex v there are 4 quads; the two faces touching `edge`
      // each share one other edge at `v`. The continuing loop edge is the edge at `v` shared by the OTHER two quads.
      const vertFaces = mesh.faces.filter((f) => f.vertIds.includes(v));
      if (vertFaces.length !== 4 || !vertFaces.every((f) => f.vertIds.length === 4)) {
        break;
      }
      const otherFaces = vertFaces.filter((f) => !adjFaces.some((af) => af.id === f.id));
      if (otherFaces.length !== 2) break;

      const edgesOfFace = (f: MeshFace): EdgeKey[] => {
        const res: EdgeKey[] = [];
        for (let i = 0; i < f.vertIds.length; i++) {
          res.push(makeEdgeKey(f.vertIds[i], f.vertIds[(i + 1) % f.vertIds.length]));
        }
        return res;
      };

      const e0 = new Set(edgesOfFace(otherFaces[0]));
      const shared = edgesOfFace(otherFaces[1]).filter((ek) => e0.has(ek));
      if (shared.length !== 1) break;
      const nextKey = shared[0];
      if (nextKey === edge.key || visited.has(nextKey)) break;
      const nextInfo = edgeMap.get(nextKey);
      if (!nextInfo) break;
      visited.add(nextKey);
      v = nextInfo.a === v ? nextInfo.b : nextInfo.a;
      if (v === edgeOtherVert) break;
      edge = nextInfo;
    }
  };

  walkQuadLoop(startInfo.a, startInfo);
  walkQuadLoop(startInfo.b, startInfo);
  return Array.from(visited);
}

/**
 * Selects the complete edge loop(s) that pass through one or more selected edges.
 * Each seed is expanded independently, then merged to avoid duplicate edges.
 */
export function findEdgeLoopFromEdges(mesh: MeshData, edgeKeys: EdgeKey[]): EdgeKey[] {
  const edgeMap = getEdgeMap(mesh);
  const loops = new Set<EdgeKey>();
  for (const key of edgeKeys) {
    if (!edgeMap.has(key)) continue;
    for (const loopEdge of findEdgeLoop(mesh, key)) loops.add(loopEdge);
  }
  return Array.from(loops);
}

/**
 * Cleans up vertices not referenced by any face.
 */
export function purgeOrphanVertices(mesh: MeshData): MeshData {
  const used = new Set<number>();
  for (const f of mesh.faces) {
    for (const vid of f.vertIds) used.add(vid);
  }
  return {
    ...mesh,
    vertices: mesh.vertices.filter((v) => used.has(v.id)),
  };
}

/**
 * Begins an interactive Face, Edge, or Vertex Extrude session.
 */
export function startExtrudeSession(
  objectId: string,
  mesh: MeshData,
  mode: SelectionMode,
  selectedVertIds: number[],
  selectedEdgeKeys: EdgeKey[],
  selectedFaceIds: number[],
  initialDistance = 0.45
): {
  session: ActiveExtrudeSession;
  mesh: MeshData;
  nextSelectedVerts: number[];
  nextSelectedEdges: EdgeKey[];
  nextSelectedFaces: number[];
} | null {
  const baseMesh = cloneMeshData(mesh);
  const working = cloneMeshData(mesh);
  const vertMap = getVertMap(working);

  if (mode === 'face' && selectedFaceIds.length > 0) {
    const selSet = new Set(selectedFaceIds);
    const selFaces = working.faces.filter((f) => selSet.has(f.id));
    if (selFaces.length === 0) return null;

    // Count oriented edges inside selected faces to identify region boundary edges
    const orientedEdgeCounts = new Map<string, number>();
    const boundaryDirectedEdges: { u: number; v: number }[] = [];

    for (const f of selFaces) {
      const n = f.vertIds.length;
      for (let i = 0; i < n; i++) {
        const u = f.vertIds[i];
        const v = f.vertIds[(i + 1) % n];
        const revKey = `${v}->${u}`;
        const fwdKey = `${u}->${v}`;
        orientedEdgeCounts.set(fwdKey, (orientedEdgeCounts.get(fwdKey) ?? 0) + 1);
        // Check later
        void revKey;
      }
    }

    for (const f of selFaces) {
      const n = f.vertIds.length;
      for (let i = 0; i < n; i++) {
        const u = f.vertIds[i];
        const v = f.vertIds[(i + 1) % n];
        if (!orientedEdgeCounts.has(`${v}->${u}`)) {
          boundaryDirectedEdges.push({ u, v });
        }
      }
    }

    // Compute per-vertex average normal from selected faces
    const vertNormalAccum = new Map<number, Vec3>();
    for (const f of selFaces) {
      const fn = computeFaceNormal(f, vertMap);
      for (const vid of f.vertIds) {
        const prev = vertNormalAccum.get(vid) ?? [0, 0, 0];
        vertNormalAccum.set(vid, addVec(prev, fn));
      }
    }

    const oldToNewVert = new Map<number, number>();
    const vertNormals: Record<number, Vec3> = {};
    const initialPositions: Record<number, Vec3> = {};
    const extrudedVertIds: number[] = [];

    let cx = 0;
    let cy = 0;
    let cz = 0;

    for (const [oldId, normalSum] of vertNormalAccum.entries()) {
      const oldVert = vertMap.get(oldId);
      if (!oldVert) continue;
      const nrm = normalizeVec(normalSum);
      const newId = working.nextVertId++;
      const initPos: Vec3 = [...oldVert.pos];
      const movedPos = addVec(initPos, scaleVec(nrm, initialDistance));
      working.vertices.push({ id: newId, pos: movedPos });
      oldToNewVert.set(oldId, newId);
      vertNormals[newId] = nrm;
      initialPositions[newId] = initPos;
      extrudedVertIds.push(newId);
      cx += initPos[0];
      cy += initPos[1];
      cz += initPos[2];
    }

    const count = Math.max(1, extrudedVertIds.length);
    const center: Vec3 = [cx / count, cy / count, cz / count];

    // Remap selected faces to new vertices
    for (const f of selFaces) {
      f.vertIds = f.vertIds.map((vid) => oldToNewVert.get(vid) ?? vid);
    }

    // Create side wall quads along boundary edges
    for (const { u, v } of boundaryDirectedEdges) {
      const uNew = oldToNewVert.get(u);
      const vNew = oldToNewVert.get(v);
      if (uNew !== undefined && vNew !== undefined) {
        working.faces.push({
          id: working.nextFaceId++,
          vertIds: [u, v, vNew, uNew],
        });
      }
    }

    const cleaned = purgeOrphanVertices(working);
    return {
      session: {
        objectId,
        baseMesh,
        mode: 'face',
        extrudedVertIds,
        vertNormals,
        initialPositions,
        center,
        distance: initialDistance,
        inset: 0,
      },
      mesh: cleaned,
      nextSelectedVerts: [],
      nextSelectedEdges: [],
      nextSelectedFaces: selFaces.map((f) => f.id),
    };
  }

  if (mode === 'edge' && selectedEdgeKeys.length > 0) {
    const edgeMap = getEdgeMap(working);
    const vertIdsSet = new Set<number>();
    const validEdges: EdgeInfo[] = [];
    for (const ek of selectedEdgeKeys) {
      const info = edgeMap.get(ek);
      if (info) {
        validEdges.push(info);
        vertIdsSet.add(info.a);
        vertIdsSet.add(info.b);
      }
    }
    if (validEdges.length === 0) return null;

    const vertNormalAccum = new Map<number, Vec3>();
    for (const e of validEdges) {
      let dir: Vec3 = [0, 1, 0];
      if (e.faceIds.length > 0) {
        let sum: Vec3 = [0, 0, 0];
        for (const fid of e.faceIds) {
          const f = working.faces.find((face) => face.id === fid);
          if (f) sum = addVec(sum, computeFaceNormal(f, vertMap));
        }
        dir = normalizeVec(sum);
      }
      for (const vid of [e.a, e.b]) {
        const prev = vertNormalAccum.get(vid) ?? [0, 0, 0];
        vertNormalAccum.set(vid, addVec(prev, dir));
      }
    }

    const oldToNew = new Map<number, number>();
    const vertNormals: Record<number, Vec3> = {};
    const initialPositions: Record<number, Vec3> = {};
    const extrudedVertIds: number[] = [];
    let cx = 0;
    let cy = 0;
    let cz = 0;

    for (const vid of vertIdsSet) {
      const oldV = vertMap.get(vid);
      if (!oldV) continue;
      const nrm = normalizeVec(vertNormalAccum.get(vid) ?? [0, 1, 0]);
      const newId = working.nextVertId++;
      const initPos: Vec3 = [...oldV.pos];
      working.vertices.push({
        id: newId,
        pos: addVec(initPos, scaleVec(nrm, initialDistance)),
      });
      oldToNew.set(vid, newId);
      vertNormals[newId] = nrm;
      initialPositions[newId] = initPos;
      extrudedVertIds.push(newId);
      cx += initPos[0];
      cy += initPos[1];
      cz += initPos[2];
    }

    const count = Math.max(1, extrudedVertIds.length);
    const center: Vec3 = [cx / count, cy / count, cz / count];
    const nextSelectedEdges: EdgeKey[] = [];

    for (const e of validEdges) {
      // Check orientation in first adjacent face so normal stays consistent
      let u = e.a;
      let v = e.b;
      if (e.faceIds.length > 0) {
        const f = working.faces.find((face) => face.id === e.faceIds[0]);
        if (f) {
          const idxU = f.vertIds.indexOf(u);
          const idxV = f.vertIds.indexOf(v);
          if ((idxU + 1) % f.vertIds.length === idxV) {
            // Original face went u -> v, so outward new face goes v -> u -> uNew -> vNew
            const tmp = u;
            u = v;
            v = tmp;
          }
        }
      }
      const uNew = oldToNew.get(u)!;
      const vNew = oldToNew.get(v)!;
      working.faces.push({
        id: working.nextFaceId++,
        vertIds: [u, v, vNew, uNew],
      });
      nextSelectedEdges.push(makeEdgeKey(uNew, vNew));
    }

    return {
      session: {
        objectId,
        baseMesh,
        mode: 'edge',
        extrudedVertIds,
        vertNormals,
        initialPositions,
        center,
        distance: initialDistance,
        inset: 0,
      },
      mesh: working,
      nextSelectedVerts: [],
      nextSelectedEdges,
      nextSelectedFaces: [],
    };
  }

  return null;
}

export function updateExtrudeMesh(
  currentMesh: MeshData,
  session: ActiveExtrudeSession,
  distance: number,
  inset: number
): MeshData {
  const next = cloneMeshData(currentMesh);
  const vertMap = getVertMap(next);
  const clampedInset = Math.min(0.85, Math.max(-0.5, inset));

  for (const vid of session.extrudedVertIds) {
    const v = vertMap.get(vid);
    const init = session.initialPositions[vid];
    const nrm = session.vertNormals[vid];
    if (!v || !init || !nrm) continue;

    // Move towards/away from selection center for inset, then translate by normal * distance
    const rel = subVec(init, session.center);
    const scaled = addVec(session.center, scaleVec(rel, 1 - clampedInset));
    v.pos = addVec(scaled, scaleVec(nrm, distance));
  }
  return next;
}

/**
 * Partitions selected edges into connected components and orders each into a vertex loop/chain.
 */
function extractOrderedLoops(selectedEdges: EdgeKey[]): {
  loops: { verts: number[]; closed: boolean; edges: EdgeKey[] }[];
} {
  const remaining = new Set<EdgeKey>(selectedEdges);
  const adj = new Map<number, number[]>();
  for (const ek of selectedEdges) {
    const [a, b] = parseEdgeKey(ek);
    if (!adj.has(a)) adj.set(a, []);
    if (!adj.has(b)) adj.set(b, []);
    adj.get(a)!.push(b);
    adj.get(b)!.push(a);
  }

  // BFS components
  const visitedVerts = new Set<number>();
  const components: EdgeKey[][] = [];

  for (const ek of selectedEdges) {
    if (!remaining.has(ek)) continue;
    const [startA] = parseEdgeKey(ek);
    const queue = [startA];
    const compVerts = new Set<number>([startA]);
    visitedVerts.add(startA);

    while (queue.length > 0) {
      const curr = queue.shift()!;
      for (const nb of adj.get(curr) ?? []) {
        if (!compVerts.has(nb)) {
          compVerts.add(nb);
          visitedVerts.add(nb);
          queue.push(nb);
        }
      }
    }

    const compEdges: EdgeKey[] = [];
    for (const r of Array.from(remaining)) {
      const [a, b] = parseEdgeKey(r);
      if (compVerts.has(a) && compVerts.has(b)) {
        compEdges.push(r);
        remaining.delete(r);
      }
    }
    components.push(compEdges);
  }

  const loops: { verts: number[]; closed: boolean; edges: EdgeKey[] }[] = [];

  for (const compEdges of components) {
    const localAdj = new Map<number, number[]>();
    for (const ek of compEdges) {
      const [a, b] = parseEdgeKey(ek);
      if (!localAdj.has(a)) localAdj.set(a, []);
      if (!localAdj.has(b)) localAdj.set(b, []);
      localAdj.get(a)!.push(b);
      localAdj.get(b)!.push(a);
    }

    // Prefer starting from a degree-1 endpoint if open chain
    let startV = parseEdgeKey(compEdges[0])[0];
    let isClosed = true;
    for (const [v, nbs] of localAdj.entries()) {
      if (nbs.length === 1) {
        startV = v;
        isClosed = false;
        break;
      }
    }

    const orderedVerts: number[] = [startV];
    const usedEdges = new Set<EdgeKey>();
    let curr = startV;

    while (true) {
      const nbs = localAdj.get(curr) ?? [];
      let nextV: number | null = null;
      for (const nb of nbs) {
        const ek = makeEdgeKey(curr, nb);
        if (!usedEdges.has(ek)) {
          usedEdges.add(ek);
          nextV = nb;
          break;
        }
      }
      if (nextV === null) break;
      if (nextV === startV && orderedVerts.length > 2) {
        isClosed = true;
        break;
      }
      if (orderedVerts.includes(nextV)) break;
      orderedVerts.push(nextV);
      curr = nextV;
    }

    loops.push({ verts: orderedVerts, closed: isClosed, edges: compEdges });
  }

  return { loops };
}

function orientLoopAroundAxis(
  vertIds: number[],
  vertMap: Map<number, MeshVertex>,
  axisDir: Vec3
): number[] {
  if (vertIds.length < 3) return [...vertIds];
  let cx = 0;
  let cy = 0;
  let cz = 0;
  for (const id of vertIds) {
    const p = vertMap.get(id)!.pos;
    cx += p[0];
    cy += p[1];
    cz += p[2];
  }
  const c: Vec3 = [cx / vertIds.length, cy / vertIds.length, cz / vertIds.length];
  let signedAreaSum = 0;
  for (let i = 0; i < vertIds.length; i++) {
    const p0 = subVec(vertMap.get(vertIds[i])!.pos, c);
    const p1 = subVec(vertMap.get(vertIds[(i + 1) % vertIds.length])!.pos, c);
    signedAreaSum += dotVec(crossVec(p0, p1), axisDir);
  }
  return signedAreaSum < 0 ? [...vertIds].reverse() : [...vertIds];
}

export function performBridgeEdgeLoops(
  baseMesh: MeshData,
  loopAEdges: EdgeKey[],
  loopBEdges: EdgeKey[],
  segments = 1,
  twist = 0,
  bulge = 0
): { mesh: MeshData; createdFaceIds: number[] } | { error: string } {
  const { loops: loopsA } = extractOrderedLoops(loopAEdges);
  const { loops: loopsB } = extractOrderedLoops(loopBEdges);

  if (loopsA.length === 0 || loopsB.length === 0) {
    return { error: 'Pilih 2 edge loop yang valid untuk dihubungkan.' };
  }

  const loopA = loopsA[0];
  const loopB = loopsB[0];
  if (loopA.verts.length < 2 || loopB.verts.length < 2) {
    return { error: 'Setiap edge loop minimal harus memiliki 2 vertex.' };
  }

  const working = cloneMeshData(baseMesh);
  const vertMap = getVertMap(working);
  const edgeMap = getEdgeMap(working);

  const centroid = (ids: number[]): Vec3 => {
    let x = 0;
    let y = 0;
    let z = 0;
    for (const id of ids) {
      const p = vertMap.get(id)!.pos;
      x += p[0];
      y += p[1];
      z += p[2];
    }
    return [x / ids.length, y / ids.length, z / ids.length];
  };

  const cA = centroid(loopA.verts);
  const cB = centroid(loopB.verts);
  const bridgeVec = subVec(cB, cA);
  const bridgeDir = normalizeVec(bridgeVec);
  const midCenter = scaleVec(addVec(cA, cB), 0.5);

  const orderedA = orientLoopAroundAxis(loopA.verts, vertMap, bridgeDir);
  let orderedB = orientLoopAroundAxis(loopB.verts, vertMap, bridgeDir);

  const nA = orderedA.length;
  const nB = orderedB.length;

  // Align starting index of B when closed loop to minimize total chord distance
  if (loopB.closed) {
    let bestShift = 0;
    let bestDist = Infinity;
    for (let shift = 0; shift < nB; shift++) {
      let sum = 0;
      const sampleCount = Math.max(nA, nB);
      for (let k = 0; k < sampleCount; k++) {
        const iA = Math.floor((k * nA) / sampleCount) % nA;
        const iB = (Math.floor((k * nB) / sampleCount) + shift) % nB;
        const pA = vertMap.get(orderedA[iA])!.pos;
        const pB = vertMap.get(orderedB[iB])!.pos;
        const d = subVec(pA, pB);
        sum += d[0] * d[0] + d[1] * d[1] + d[2] * d[2];
      }
      if (sum < bestDist) {
        bestDist = sum;
        bestShift = shift;
      }
    }
    const finalShift = (((bestShift + twist) % nB) + nB) % nB;
    orderedB = [...orderedB.slice(finalShift), ...orderedB.slice(0, finalShift)];
  } else {
    // Open chain: check whether reversing B gives shorter distance
    const pA0 = vertMap.get(orderedA[0])!.pos;
    const pB0 = vertMap.get(orderedB[0])!.pos;
    const pBLast = vertMap.get(orderedB[nB - 1])!.pos;
    const dSame = Math.hypot(...subVec(pA0, pB0));
    const dRev = Math.hypot(...subVec(pA0, pBLast));
    if (dRev < dSame) orderedB = [...orderedB].reverse();
  }

  // Check if first edge of loopA has an adjacent face to determine desired outward winding
  let flipWinding = false;
  if (orderedA.length >= 2) {
    const testKey = makeEdgeKey(orderedA[0], orderedA[1]);
    const eInfo = edgeMap.get(testKey);
    if (eInfo && eInfo.faceIds.length === 1) {
      const adjFace = working.faces.find((f) => f.id === eInfo.faceIds[0]);
      if (adjFace) {
        const idx0 = adjFace.vertIds.indexOf(orderedA[0]);
        const idx1 = adjFace.vertIds.indexOf(orderedA[1]);
        // If adjFace already goes orderedA[0] -> orderedA[1], our bridge face must go orderedA[1] -> orderedA[0]
        if ((idx0 + 1) % adjFace.vertIds.length === idx1) {
          flipWinding = true;
        }
      }
    } else {
      // Fallback: check outward normal relative to midpoint
      const p0 = vertMap.get(orderedA[0])!.pos;
      const p1 = vertMap.get(orderedA[1])!.pos;
      const pB0 = vertMap.get(orderedB[0])!.pos;
      const nrm = crossVec(subVec(p1, p0), subVec(pB0, p0));
      if (dotVec(nrm, subVec(p0, midCenter)) < 0) {
        flipWinding = true;
      }
    }
  }

  const segCount = Math.max(1, Math.min(12, Math.round(segments)));
  const count = Math.max(nA, nB);
  const createdFaceIds: number[] = [];

  // Build vertex rings: ring[0] = loopA mapped, ring[segCount] = loopB mapped
  const rings: number[][] = [];

  // Map indices for step k in 0..count-1
  const aRing: number[] = [];
  const bRing: number[] = [];
  for (let k = 0; k < count; k++) {
    aRing.push(orderedA[Math.floor((k * nA) / count)]);
    bRing.push(orderedB[Math.floor((k * nB) / count)]);
  }
  rings.push(aRing);

  // Bulge direction: perpendicular outward/upward arch vector
  const archAxis = normalizeVec(
    Math.abs(bridgeDir[1]) < 0.85 ? crossVec(bridgeDir, [1, 0, 0]) : [0, 1, 0]
  );
  // Make arch curve upward (+Y) when possible
  const upDir: Vec3 =
    Math.abs(bridgeDir[1]) < 0.9 ? [0, 1, 0] : archAxis;

  for (let s = 1; s < segCount; s++) {
    const t = s / segCount;
    const bulgeAmt = Math.sin(t * Math.PI) * bulge;
    const ring: number[] = [];
    for (let k = 0; k < count; k++) {
      const pA = vertMap.get(aRing[k])!.pos;
      const pB = vertMap.get(bRing[k])!.pos;
      const pos: Vec3 = [
        pA[0] + (pB[0] - pA[0]) * t + upDir[0] * bulgeAmt,
        pA[1] + (pB[1] - pA[1]) * t + upDir[1] * bulgeAmt,
        pA[2] + (pB[2] - pA[2]) * t + upDir[2] * bulgeAmt,
      ];
      const newId = working.nextVertId++;
      working.vertices.push({ id: newId, pos });
      ring.push(newId);
    }
    rings.push(ring);
  }

  rings.push(bRing);

  const isClosed = loopA.closed && loopB.closed;
  const edgeCount = isClosed ? count : count - 1;

  for (let s = 0; s < segCount; s++) {
    const r0 = rings[s];
    const r1 = rings[s + 1];
    for (let k = 0; k < edgeCount; k++) {
      const nextK = (k + 1) % count;
      const v00 = r0[k];
      const v01 = r0[nextK];
      const v11 = r1[nextK];
      const v10 = r1[k];

      // Deduplicate in case unequal vertex counts collapse an edge into a triangle
      const raw = flipWinding ? [v01, v00, v10, v11] : [v00, v01, v11, v10];
      const unique: number[] = [];
      for (const vid of raw) {
        if (unique[unique.length - 1] !== vid) unique.push(vid);
      }
      if (unique.length > 1 && unique[0] === unique[unique.length - 1]) {
        unique.pop();
      }
      if (unique.length >= 3 && new Set(unique).size >= 3) {
        const fid = working.nextFaceId++;
        working.faces.push({ id: fid, vertIds: unique });
        createdFaceIds.push(fid);
      }
    }
  }

  return { mesh: working, createdFaceIds };
}

export function startBridgeSession(
  objectId: string,
  mesh: MeshData,
  mode: SelectionMode,
  selectedEdgeKeys: EdgeKey[],
  selectedFaceIds: number[]
): { session: ActiveBridgeSession; mesh: MeshData; createdFaceIds: number[] } | { error: string } {
  let workingBase = cloneMeshData(mesh);
  let loopAEdges: EdgeKey[] = [];
  let loopBEdges: EdgeKey[] = [];

  if (mode === 'face' && selectedFaceIds.length === 2) {
    // Convenience: delete the two selected faces and bridge their open rims!
    const f1 = workingBase.faces.find((f) => f.id === selectedFaceIds[0]);
    const f2 = workingBase.faces.find((f) => f.id === selectedFaceIds[1]);
    if (!f1 || !f2) {
      return { error: 'Pilih tepat 2 face atau 2 edge loop untuk di-bridge.' };
    }
    const edgesOf = (f: MeshFace): EdgeKey[] => {
      const res: EdgeKey[] = [];
      for (let i = 0; i < f.vertIds.length; i++) {
        res.push(makeEdgeKey(f.vertIds[i], f.vertIds[(i + 1) % f.vertIds.length]));
      }
      return res;
    };
    loopAEdges = edgesOf(f1);
    loopBEdges = edgesOf(f2);
    const removeSet = new Set(selectedFaceIds);
    workingBase.faces = workingBase.faces.filter((f) => !removeSet.has(f.id));
  } else {
    const { loops } = extractOrderedLoops(selectedEdgeKeys);
    if (loops.length < 2) {
      return {
        error:
          'Pilih 2 edge loop terpisah (aktifkan Loop Select lalu ketuk 2 lubang/ujung, atau pilih 2 face berhadapan).',
      };
    }
    loopAEdges = loops[0].edges;
    loopBEdges = loops[1].edges;
  }

  const res = performBridgeEdgeLoops(workingBase, loopAEdges, loopBEdges, 2, 0, 0);
  if ('error' in res) return res;

  return {
    session: {
      objectId,
      baseMesh: workingBase,
      loopAEdgeKeys: loopAEdges,
      loopBEdgeKeys: loopBEdges,
      segments: 2,
      twist: 0,
      bulge: 0,
    },
    mesh: res.mesh,
    createdFaceIds: res.createdFaceIds,
  };
}

function mergeFacesAcrossEdge(mesh: MeshData, edgeKey: EdgeKey): boolean {
  const edgeInfo = getEdgeMap(mesh).get(edgeKey);
  if (!edgeInfo || edgeInfo.faceIds.length !== 2) return false;
  const faceA = mesh.faces.find((face) => face.id === edgeInfo.faceIds[0]);
  const faceB = mesh.faces.find((face) => face.id === edgeInfo.faceIds[1]);
  if (!faceA || !faceB || faceA.id === faceB.id) return false;
  const [a, b] = parseEdgeKey(edgeKey);
  const directedEdge = (face: MeshFace, from: number, to: number) => {
    for (let i = 0; i < face.vertIds.length; i++) {
      if (face.vertIds[i] === from && face.vertIds[(i + 1) % face.vertIds.length] === to) return i;
    }
    return -1;
  };
  const aForward = directedEdge(faceA, a, b);
  const bForward = directedEdge(faceB, b, a);
  const aReverse = directedEdge(faceA, b, a);
  const bReverse = directedEdge(faceB, a, b);
  let first: MeshFace;
  let second: MeshFace;
  let from: number;
  let to: number;
  if (aForward >= 0 && bForward >= 0) {
    first = faceA; second = faceB; from = a; to = b;
  } else if (aReverse >= 0 && bReverse >= 0) {
    first = faceB; second = faceA; from = a; to = b;
  } else return false;

  const pathFrom = (face: MeshFace, startVertex: number) => {
    const start = face.vertIds.indexOf(startVertex);
    return face.vertIds.map((_, index) => face.vertIds[(start + index) % face.vertIds.length]);
  };
  const firstPath = pathFrom(first, to);
  const secondPath = pathFrom(second, from);
  const mergedVerts = [...secondPath.slice(0, -1), ...firstPath.slice(0, -1)];
  if (mergedVerts.length < 3 || new Set(mergedVerts).size !== mergedVerts.length) return false;

  const uvByVertex = new Map<number, [number, number]>();
  for (const face of [first, second]) {
    if (face.uvs && face.uvs.length === face.vertIds.length) {
      face.vertIds.forEach((id, index) => {
        if (!uvByVertex.has(id)) uvByVertex.set(id, face.uvs![index]);
      });
    }
  }
  const mergedFace: MeshFace = {
    id: first.id,
    vertIds: mergedVerts,
    uvs: mergedVerts.every((id) => uvByVertex.has(id))
      ? mergedVerts.map((id) => uvByVertex.get(id)!)
      : undefined,
  };
  mesh.faces = mesh.faces.filter((face) => face.id !== first.id && face.id !== second.id);
  mesh.faces.push(mergedFace);
  return true;
}

function areCrossingEdgesCollinear(
  mesh: MeshData,
  vertexId: number,
  neighborA: number,
  neighborB: number
): boolean {
  const vMap = getVertMap(mesh);
  const v = vMap.get(vertexId);
  const a = vMap.get(neighborA);
  const b = vMap.get(neighborB);
  if (!v || !a || !b) return false;
  const ax = a.pos[0] - v.pos[0];
  const ay = a.pos[1] - v.pos[1];
  const az = a.pos[2] - v.pos[2];
  const bx = b.pos[0] - v.pos[0];
  const by = b.pos[1] - v.pos[1];
  const bz = b.pos[2] - v.pos[2];
  const lenA = Math.hypot(ax, ay, az);
  const lenB = Math.hypot(bx, by, bz);
  if (lenA < 1e-8 || lenB < 1e-8) return true;
  const dot = (ax * bx + ay * by + az * bz) / (lenA * lenB);
  return dot < -0.5;
}

/**
 * Removes leftover 2-valent vertices created by dissolving edges (matching Blender's
 * Dissolve Edges with Dissolve Vertices enabled) so crossing edges connect cleanly.
 */
function dissolveCrossingVertices(
  mesh: MeshData,
  dissolvedEdgeCounts: Map<number, number>,
  forceAllLoopVertices: boolean
): MeshData {
  const next = cloneMeshData(mesh);
  if (dissolvedEdgeCounts.size === 0) return next;

  const remaining = new Map(dissolvedEdgeCounts);
  let removedAny = true;
  while (removedAny) {
    removedAny = false;
    const edgeMap = getEdgeMap(next);

    for (const [vertexId, dissolvedCount] of remaining.entries()) {
      if (dissolvedCount <= 0) continue;
      const crossingEdges = Array.from(edgeMap.values()).filter(
        (edge) => edge.a === vertexId || edge.b === vertexId
      );
      if (crossingEdges.length !== 2) continue;

      const incidentFaces = next.faces.filter((face) => face.vertIds.includes(vertexId));
      if (incidentFaces.length === 0 || incidentFaces.some((face) => face.vertIds.length <= 3)) {
        continue;
      }

      const [nA, nB] = crossingEdges.map((edge) =>
        edge.a === vertexId ? edge.b : edge.a
      );
      if (nA === nB) continue;

      // Remove vertices left behind on dissolved edge loops regardless of how the loop
      // was selected (Edge Loop button, Loop Select, Loop Cut selection, or manual):
      // - interior loop vertices (incident to >= 2 dissolved edges)
      // - open-loop boundary endpoints (only 1 incident face remaining)
      // - vertices whose two remaining crossing edges run straight through (dot < -0.5)
      // While avoiding collapsing sharp 90° corners when only a single edge is dissolved.
      const isInteriorLoopVert = dissolvedCount >= 2;
      const isBoundaryEndpoint = incidentFaces.length === 1;
      const isCollinear = areCrossingEdgesCollinear(next, vertexId, nA, nB);
      if (!forceAllLoopVertices && !isInteriorLoopVert && !isBoundaryEndpoint && !isCollinear) {
        continue;
      }

      const valid = incidentFaces.every((face) => {
        const keptIds = face.vertIds.filter((id) => id !== vertexId);
        return keptIds.length >= 3 && new Set(keptIds).size === keptIds.length;
      });
      if (!valid) continue;

      next.faces = next.faces.map((face) => {
        if (!face.vertIds.includes(vertexId)) return face;
        const kept = face.vertIds
          .map((id, index) => ({ id, uv: face.uvs?.[index] }))
          .filter((item) => item.id !== vertexId);
        return {
          ...face,
          vertIds: kept.map((item) => item.id),
          uvs: face.uvs ? kept.map((item) => item.uv!) : undefined,
        };
      });
      next.vertices = next.vertices.filter((vertex) => vertex.id !== vertexId);
      remaining.delete(vertexId);
      removedAny = true;
      break;
    }
  }

  return purgeOrphanVertices(next);
}

function mergeFaceComponent(mesh: MeshData, compFaces: MeshFace[]): boolean {
  if (compFaces.length < 2) return false;
  const directedSet = new Set<string>();
  const directedList: { u: number; v: number }[] = [];
  for (const face of compFaces) {
    const n = face.vertIds.length;
    for (let i = 0; i < n; i++) {
      const u = face.vertIds[i];
      const v = face.vertIds[(i + 1) % n];
      const k = `${u}>${v}`;
      if (directedSet.has(k)) return false;
      directedSet.add(k);
      directedList.push({ u, v });
    }
  }
  const boundaryNext = new Map<number, number>();
  const inDegree = new Map<number, number>();
  for (const { u, v } of directedList) {
    if (directedSet.has(`${v}>${u}`)) continue;
    if (boundaryNext.has(u)) return false;
    boundaryNext.set(u, v);
    inDegree.set(v, (inDegree.get(v) ?? 0) + 1);
  }
  if (boundaryNext.size < 3) return false;
  for (const [u] of boundaryNext) {
    if ((inDegree.get(u) ?? 0) !== 1) return false;
  }
  const start = boundaryNext.keys().next().value!;
  const ordered: number[] = [];
  let cur = start;
  while (ordered.length < boundaryNext.size) {
    ordered.push(cur);
    const nxt = boundaryNext.get(cur);
    if (nxt === undefined) return false;
    cur = nxt;
    if (cur === start) break;
  }
  if (cur !== start || ordered.length !== boundaryNext.size || ordered.length < 3) {
    return false;
  }

  const uvByVertex = new Map<number, [number, number]>();
  for (const face of compFaces) {
    if (face.uvs && face.uvs.length === face.vertIds.length) {
      face.vertIds.forEach((id, index) => {
        if (!uvByVertex.has(id)) uvByVertex.set(id, face.uvs![index]);
      });
    }
  }
  const mergedFace: MeshFace = {
    id: compFaces[0].id,
    vertIds: ordered,
    uvs: ordered.every((id) => uvByVertex.has(id))
      ? ordered.map((id) => uvByVertex.get(id)!)
      : undefined,
  };
  const compIds = new Set(compFaces.map((f) => f.id));
  mesh.faces = mesh.faces.filter((f) => !compIds.has(f.id));
  mesh.faces.push(mergedFace);
  return true;
}

/** Dissolves selected manifold edges by joining adjacent faces and collapsing loop crossing vertices. */
export function dissolveEdgesFromMesh(
  mesh: MeshData,
  edgeKeys: EdgeKey[],
  dissolveLoopCrossings = false,
  skipCrossingVertices = false
): MeshData {
  const next = cloneMeshData(mesh);
  const dissolvedEdgeCounts = new Map<number, number>();
  const uniqueEdgeKeys = Array.from(new Set(edgeKeys));
  const edgeMap = getEdgeMap(next);

  // Group faces connected across selected manifold edges so intersecting loops
  // (e.g. a 4-way cross inside a merged face) dissolve cleanly with no leftover seams.
  const selectedManifoldKeys = uniqueEdgeKeys.filter((key) => {
    const info = edgeMap.get(key);
    return Boolean(info && info.faceIds.length === 2 && info.faceIds[0] !== info.faceIds[1]);
  });
  const faceAdjacency = new Map<number, { neighborId: number; edgeKey: EdgeKey }[]>();
  for (const key of selectedManifoldKeys) {
    const [fA, fB] = edgeMap.get(key)!.faceIds;
    if (!faceAdjacency.has(fA)) faceAdjacency.set(fA, []);
    if (!faceAdjacency.has(fB)) faceAdjacency.set(fB, []);
    faceAdjacency.get(fA)!.push({ neighborId: fB, edgeKey: key });
    faceAdjacency.get(fB)!.push({ neighborId: fA, edgeKey: key });
  }

  const visitedFaces = new Set<number>();
  const faceById = new Map(next.faces.map((f) => [f.id, f]));
  const markDissolved = (key: EdgeKey) => {
    const [a, b] = parseEdgeKey(key);
    dissolvedEdgeCounts.set(a, (dissolvedEdgeCounts.get(a) ?? 0) + 1);
    dissolvedEdgeCounts.set(b, (dissolvedEdgeCounts.get(b) ?? 0) + 1);
  };

  for (const startId of faceAdjacency.keys()) {
    if (visitedFaces.has(startId)) continue;
    const queue = [startId];
    const compFaceIds = new Set<number>([startId]);
    const compEdgeKeys = new Set<EdgeKey>();
    visitedFaces.add(startId);
    while (queue.length > 0) {
      const cur = queue.shift()!;
      for (const link of faceAdjacency.get(cur) ?? []) {
        compEdgeKeys.add(link.edgeKey);
        if (!visitedFaces.has(link.neighborId)) {
          visitedFaces.add(link.neighborId);
          compFaceIds.add(link.neighborId);
          queue.push(link.neighborId);
        }
      }
    }
    const compFaces = Array.from(compFaceIds)
      .map((id) => faceById.get(id))
      .filter((f): f is MeshFace => Boolean(f));
    let hasProtectedInternalEdge = false;
    const seenInternalEdges = new Map<EdgeKey, number>();
    for (const f of compFaces) {
      const n = f.vertIds.length;
      for (let i = 0; i < n; i++) {
        const k = makeEdgeKey(f.vertIds[i], f.vertIds[(i + 1) % n]);
        const nextCount = (seenInternalEdges.get(k) ?? 0) + 1;
        seenInternalEdges.set(k, nextCount);
        if (nextCount >= 2 && !compEdgeKeys.has(k)) {
          hasProtectedInternalEdge = true;
          break;
        }
      }
      if (hasProtectedInternalEdge) break;
    }
    if (!hasProtectedInternalEdge && mergeFaceComponent(next, compFaces)) {
      for (const key of compEdgeKeys) markDissolved(key);
    } else {
      for (const key of compEdgeKeys) {
        if (mergeFacesAcrossEdge(next, key)) markDissolved(key);
      }
    }
  }

  if (skipCrossingVertices) {
    return purgeOrphanVertices(next);
  }
  const dissolved = dissolveCrossingVertices(
    next,
    dissolvedEdgeCounts,
    dissolveLoopCrossings
  );
  return purgeOrphanVertices(dissolved);
}

export interface LimitedDissolveOptions {
  /** Maximum dihedral angle (degrees) between adjacent faces for dissolving shared edges. */
  maxAngleDeg: number;
  /** Also collapse flat collinear vertices left along merged boundary/edge loops. */
  dissolveVertices: boolean;
  /** Keep edges marked as UV seam intact. */
  delimitSeam: boolean;
  /** Keep edges marked as crease/sharp intact. */
  delimitCrease: boolean;
  /** Optional seam edge keys (from getSeamEdgeKeys). */
  seamEdgeKeys?: Set<EdgeKey>;
  /** Optional crease edge keys (from getCreaseEdgeWeights). */
  creaseEdgeKeys?: Set<EdgeKey>;
  /** Optional subset of edge keys to restrict dissolving (empty/undefined = entire mesh). */
  scopeEdgeKeys?: Set<EdgeKey>;
  /** Optional subset of vertex IDs to restrict flat vertex cleanup. */
  scopeVertIds?: Set<number>;
}

export interface LimitedDissolveResult {
  mesh: MeshData;
  dissolvedEdges: number;
  dissolvedVertices: number;
  beforeFaces: number;
  afterFaces: number;
}

export const DEFAULT_LIMITED_DISSOLVE_OPTIONS: Pick<
  LimitedDissolveOptions,
  'maxAngleDeg' | 'dissolveVertices' | 'delimitSeam' | 'delimitCrease'
> = {
  maxAngleDeg: 5,
  dissolveVertices: true,
  delimitSeam: false,
  delimitCrease: false,
};

function dissolveFlatCollinearVertices(
  mesh: MeshData,
  maxAngleDeg: number,
  protectedEdges: Set<EdgeKey>,
  scopeVertIds?: Set<number>
): MeshData {
  let next = mesh;
  const maxRad = (Math.max(0.1, Math.min(180, maxAngleDeg)) * Math.PI) / 180;
  const cosMin = Math.cos(maxRad) - 1e-4;

  let removedAny = true;
  let guard = 0;
  while (removedAny && guard < 10000) {
    guard += 1;
    removedAny = false;
    const vertMap = getVertMap(next);
    const incidentMap = new Map<number, MeshFace[]>();
    const neighborsMap = new Map<number, Set<number>>();

    for (const face of next.faces) {
      const len = face.vertIds.length;
      for (let i = 0; i < len; i++) {
        const vId = face.vertIds[i];
        const prevId = face.vertIds[(i - 1 + len) % len];
        const nextId = face.vertIds[(i + 1) % len];
        if (!incidentMap.has(vId)) incidentMap.set(vId, []);
        incidentMap.get(vId)!.push(face);
        if (!neighborsMap.has(vId)) neighborsMap.set(vId, new Set());
        const nSet = neighborsMap.get(vId)!;
        if (prevId !== vId) nSet.add(prevId);
        if (nextId !== vId) nSet.add(nextId);
      }
    }

    for (const [vId, nSet] of neighborsMap.entries()) {
      if (scopeVertIds && scopeVertIds.size > 0 && !scopeVertIds.has(vId)) continue;
      if (nSet.size !== 2) continue;
      const [uId, wId] = Array.from(nSet);
      if (
        protectedEdges.has(makeEdgeKey(vId, uId)) ||
        protectedEdges.has(makeEdgeKey(vId, wId))
      ) {
        continue;
      }

      const incidentFaces = incidentMap.get(vId) ?? [];
      if (incidentFaces.length === 0) continue;
      const canRemove = incidentFaces.every((f) => {
        const kept = f.vertIds.filter((id) => id !== vId);
        return kept.length >= 3 && new Set(kept).size === kept.length;
      });
      if (!canRemove) continue;

      const pU = vertMap.get(uId)?.pos;
      const pV = vertMap.get(vId)?.pos;
      const pW = vertMap.get(wId)?.pos;
      if (!pU || !pV || !pW) continue;

      const d1x = pV[0] - pU[0];
      const d1y = pV[1] - pU[1];
      const d1z = pV[2] - pU[2];
      const l1 = Math.hypot(d1x, d1y, d1z);
      const d2x = pW[0] - pV[0];
      const d2y = pW[1] - pV[1];
      const d2z = pW[2] - pV[2];
      const l2 = Math.hypot(d2x, d2y, d2z);
      if (l1 < 1e-6 || l2 < 1e-6) continue;

      const dot =
        (d1x * d2x + d1y * d2y + d1z * d2z) / (l1 * l2);
      if (dot < cosMin) continue;

      next.faces = next.faces.map((face) => {
        if (!face.vertIds.includes(vId)) return face;
        const kept = face.vertIds
          .map((id, index) => ({ id, uv: face.uvs?.[index] }))
          .filter((item) => item.id !== vId);
        return {
          ...face,
          vertIds: kept.map((item) => item.id),
          uvs: face.uvs ? kept.map((item) => item.uv!) : undefined,
        };
      });
      next.vertices = next.vertices.filter((v) => v.id !== vId);
      removedAny = true;
      break;
    }
  }

  return purgeOrphanVertices(next);
}

/**
 * Blender-style Limited Dissolve: merges adjacent manifold faces whose dihedral
 * angle is at or below `maxAngleDeg`, and optionally collapses flat collinear
 * vertices left behind on merged edge loops while respecting seam/crease borders.
 */
export function limitedDissolveMesh(
  mesh: MeshData,
  options: LimitedDissolveOptions
): LimitedDissolveResult {
  const beforeFaces = mesh.faces.length;
  const beforeVerts = mesh.vertices.length;
  const maxAngleDeg = Math.max(0.1, Math.min(180, options.maxAngleDeg));
  const maxRad = (maxAngleDeg * Math.PI) / 180;
  const cosThreshold = Math.cos(maxRad) - 1e-5;

  const vertMap = getVertMap(mesh);
  const edgeMap = getEdgeMap(mesh);
  const faceNormals = new Map<number, Vec3>();
  for (const face of mesh.faces) {
    faceNormals.set(face.id, computeFaceNormal(face, vertMap));
  }

  const protectedEdges = new Set<EdgeKey>();
  if (options.delimitSeam && options.seamEdgeKeys) {
    for (const k of options.seamEdgeKeys) protectedEdges.add(k);
  }
  if (options.delimitCrease && options.creaseEdgeKeys) {
    for (const k of options.creaseEdgeKeys) protectedEdges.add(k);
  }

  const hasScope = Boolean(options.scopeEdgeKeys && options.scopeEdgeKeys.size > 0);
  const edgesToDissolve: EdgeKey[] = [];

  for (const [key, info] of edgeMap.entries()) {
    if (info.faceIds.length !== 2) continue;
    const [fA, fB] = info.faceIds;
    if (fA === fB) continue;
    if (hasScope && !options.scopeEdgeKeys!.has(key)) continue;
    if (protectedEdges.has(key)) continue;

    const nA = faceNormals.get(fA);
    const nB = faceNormals.get(fB);
    if (!nA || !nB) continue;
    const dot = Math.max(-1, Math.min(1, nA[0] * nB[0] + nA[1] * nB[1] + nA[2] * nB[2]));
    if (dot >= cosThreshold) {
      edgesToDissolve.push(key);
    }
  }

  let next =
    edgesToDissolve.length > 0
      ? dissolveEdgesFromMesh(mesh, edgesToDissolve, false, !options.dissolveVertices)
      : cloneMeshData(mesh);

  if (options.dissolveVertices) {
    next = dissolveFlatCollinearVertices(
      next,
      maxAngleDeg,
      protectedEdges,
      options.scopeVertIds
    );
  }

  const afterFaces = next.faces.length;
  const afterVerts = next.vertices.length;
  return {
    mesh: next,
    dissolvedEdges: edgesToDissolve.length,
    dissolvedVertices: Math.max(0, beforeVerts - afterVerts),
    beforeFaces,
    afterFaces,
  };
}

/** Dissolves selected interior vertices by replacing each incident face fan with its boundary ngon. */
export function dissolveVerticesFromMesh(mesh: MeshData, vertexIds: number[]): MeshData {
  const next = cloneMeshData(mesh);
  for (const vertexId of vertexIds) {
    const incident = next.faces.filter((face) => face.vertIds.includes(vertexId));
    if (incident.length === 0) continue;
    const edgeCounts = new Map<EdgeKey, { a: number; b: number; count: number }>();
    for (const face of incident) {
      for (let i = 0; i < face.vertIds.length; i++) {
        const a = face.vertIds[i];
        const b = face.vertIds[(i + 1) % face.vertIds.length];
        const key = makeEdgeKey(a, b);
        const entry = edgeCounts.get(key);
        if (entry) entry.count++;
        else edgeCounts.set(key, { a, b, count: 1 });
      }
    }
    const boundary = Array.from(edgeCounts.values()).filter((edge) => edge.count === 1);
    const adjacency = new Map<number, number[]>();
    for (const edge of boundary) {
      if (!adjacency.has(edge.a)) adjacency.set(edge.a, []);
      if (!adjacency.has(edge.b)) adjacency.set(edge.b, []);
      adjacency.get(edge.a)!.push(edge.b);
      adjacency.get(edge.b)!.push(edge.a);
    }
    const endpoints = Array.from(adjacency.entries()).filter(([, links]) => links.length === 1);
    const start = endpoints[0]?.[0] ?? adjacency.keys().next().value;
    const ordered: number[] = [];
    if (start !== undefined) {
      let previous: number | null = null;
      let current: number | undefined = start;
      while (current !== undefined && !ordered.includes(current)) {
        ordered.push(current);
        const nextVertex: number | undefined = (adjacency.get(current) ?? []).find((id) => id !== previous && !ordered.includes(id));
        previous = current;
        current = nextVertex;
      }
    }
    const isClosed = ordered.length >= 3 &&
      (adjacency.get(ordered[0]) ?? []).includes(ordered[ordered.length - 1]);
    const boundaryLoop = ordered.filter((id) => id !== vertexId);
    if (isClosed && ordered.length === boundary.length && boundaryLoop.length >= 3) {
      const uvByVertex = new Map<number, [number, number]>();
      for (const face of incident) {
        if (face.uvs && face.uvs.length === face.vertIds.length) {
          face.vertIds.forEach((id, index) => {
            if (!uvByVertex.has(id)) uvByVertex.set(id, face.uvs![index]);
          });
        }
      }
      const merged: MeshFace = {
        id: incident[0].id,
        vertIds: boundaryLoop,
        uvs: boundaryLoop.every((id) => uvByVertex.has(id))
          ? boundaryLoop.map((id) => uvByVertex.get(id)!)
          : undefined,
      };
      const incidentIds = new Set(incident.map((face) => face.id));
      next.faces = next.faces.filter((face) => !incidentIds.has(face.id));
      next.faces.push(merged);
    } else {
      // Boundary/non-manifold fallback: remove the vertex from each affected polygon.
      next.faces = next.faces.flatMap((face) => {
        if (!face.vertIds.includes(vertexId)) return [face];
        const kept = face.vertIds.map((id, index) => ({ id, uv: face.uvs?.[index] }))
          .filter((item) => item.id !== vertexId);
        if (kept.length < 3) return [];
        return [{
          ...face,
          vertIds: kept.map((item) => item.id),
          uvs: face.uvs ? kept.map((item) => item.uv!) : undefined,
        }];
      });
    }
  }
  next.vertices = next.vertices.filter((vertex) => !vertexIds.includes(vertex.id));
  return purgeOrphanVertices(next);
}

export function deleteSelectionFromMesh(
  mesh: MeshData,
  mode: SelectionMode,
  selectedVerts: number[],
  selectedEdges: EdgeKey[],
  selectedFaces: number[]
): MeshData {
  const next = cloneMeshData(mesh);
  if (mode === 'face' && selectedFaces.length > 0) {
    const rem = new Set(selectedFaces);
    next.faces = next.faces.filter((f) => !rem.has(f.id));
    return purgeOrphanVertices(next);
  }
  if (mode === 'edge' && selectedEdges.length > 0) {
    const remEdges = new Set(selectedEdges);
    next.faces = next.faces.filter((f) => {
      for (let i = 0; i < f.vertIds.length; i++) {
        const ek = makeEdgeKey(f.vertIds[i], f.vertIds[(i + 1) % f.vertIds.length]);
        if (remEdges.has(ek)) return false;
      }
      return true;
    });
    return purgeOrphanVertices(next);
  }
  if (mode === 'vertex' && selectedVerts.length > 0) {
    const remVerts = new Set(selectedVerts);
    next.faces = next.faces.filter((f) => !f.vertIds.some((vid) => remVerts.has(vid)));
    return purgeOrphanVertices(next);
  }
  return next;
}

export function subdivideMesh(mesh: MeshData, targetFaceIds?: number[]): MeshData {
  const working = cloneMeshData(mesh);
  const vertMap = getVertMap(working);
  const targetSet =
    targetFaceIds && targetFaceIds.length > 0 ? new Set(targetFaceIds) : null;

  const edgeMidpoints = new Map<EdgeKey, number>();
  const getEdgeMidpoint = (a: number, b: number): number => {
    const ek = makeEdgeKey(a, b);
    const existing = edgeMidpoints.get(ek);
    if (existing !== undefined) return existing;
    const pA = vertMap.get(a)!.pos;
    const pB = vertMap.get(b)!.pos;
    const mid: Vec3 = [(pA[0] + pB[0]) / 2, (pA[1] + pB[1]) / 2, (pA[2] + pB[2]) / 2];
    const id = working.nextVertId++;
    const v = { id, pos: mid };
    working.vertices.push(v);
    vertMap.set(id, v);
    edgeMidpoints.set(ek, id);
    return id;
  };

  const newFaces: MeshFace[] = [];
  for (const f of working.faces) {
    if (targetSet && !targetSet.has(f.id)) {
      // Check if any edge got split to prevent T-junctions? Simple split on targeted faces
      newFaces.push(f);
      continue;
    }
    const n = f.vertIds.length;
    if (n < 3) continue;

    // Face center vertex
    const cPos = computeFaceCentroid(f, vertMap);
    const centerId = working.nextVertId++;
    const centerV = { id: centerId, pos: cPos };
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
      newFaces.push({
        id: working.nextFaceId++,
        vertIds: [prevMid, currV, currMid, centerId],
      });
    }
  }

  working.faces = newFaces;
  return working;
}

export function getSelectedVertexIds(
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
    const faceSet = new Set(selectedFaces);
    for (const f of mesh.faces) {
      if (faceSet.has(f.id)) {
        for (const vid of f.vertIds) out.add(vid);
      }
    }
  } else if (mode === 'object') {
    for (const v of mesh.vertices) out.add(v.id);
  }
  return Array.from(out);
}

export function computeVerticesCentroid(mesh: MeshData, vertIds: number[]): Vec3 {
  const vertMap = getVertMap(mesh);
  let x = 0;
  let y = 0;
  let z = 0;
  let count = 0;
  for (const vid of vertIds) {
    const v = vertMap.get(vid);
    if (v) {
      x += v.pos[0];
      y += v.pos[1];
      z += v.pos[2];
      count++;
    }
  }
  if (count === 0) return [0, 0, 0];
  return [x / count, y / count, z / count];
}

export function exportMeshesToOBJ(
  objects: { name: string; mesh: MeshData }[]
): string {
  const lines: string[] = ['# Forma3D Studio OBJ Export'];
  let vertOffset = 1;
  let uvOffset = 1;

  for (const obj of objects) {
    lines.push(`o ${obj.name.replace(/\s+/g, '_')}`);
    const idToObjIdx = new Map<number, number>();
    obj.mesh.vertices.forEach((v, idx) => {
      lines.push(`v ${v.pos[0].toFixed(5)} ${v.pos[1].toFixed(5)} ${v.pos[2].toFixed(5)}`);
      idToObjIdx.set(v.id, vertOffset + idx);
    });

    const hasUV = obj.mesh.faces.some((f) => f.uvs && f.uvs.length === f.vertIds.length);
    const faceUvIndices = new Map<number, number[]>();

    if (hasUV) {
      for (const f of obj.mesh.faces) {
        if (f.uvs && f.uvs.length === f.vertIds.length) {
          const indices: number[] = [];
          for (const [u, v] of f.uvs) {
            lines.push(`vt ${u.toFixed(5)} ${v.toFixed(5)}`);
            indices.push(uvOffset++);
          }
          faceUvIndices.set(f.id, indices);
        }
      }
    }

    for (const f of obj.mesh.faces) {
      const vRefs = f.vertIds.map((vid) => idToObjIdx.get(vid)).filter(Boolean);
      if (vRefs.length >= 3) {
        const uvRefs = faceUvIndices.get(f.id);
        if (uvRefs && uvRefs.length === vRefs.length) {
          lines.push(
            `f ${vRefs.map((vr, idx) => `${vr}/${uvRefs[idx]}`).join(' ')}`
          );
        } else {
          lines.push(`f ${vRefs.join(' ')}`);
        }
      }
    }
    vertOffset += obj.mesh.vertices.length;
  }

  return lines.join('\n');
}

/**
 * Inserts 1 or more perpendicular loop cuts across the quad edge-ring containing `startEdgeKey`.
 * Preserves UVs via linear interpolation and avoids T-junctions on adjacent border faces.
 */
export function insertLoopCut(
  mesh: MeshData,
  startEdgeKey: EdgeKey,
  slide = 0.5,
  cuts = 1
): { mesh: MeshData; newLoopEdgeKeys: EdgeKey[] } | { error: string } {
  const working = cloneMeshData(mesh);
  const edgeMap = getEdgeMap(working);
  const faceMap = getFaceMap(working);
  const vertMap = getVertMap(working);

  const startInfo = edgeMap.get(startEdgeKey);
  if (!startInfo) {
    return { error: 'Edge tidak ditemukan untuk Loop Cut.' };
  }

  const cutCount = Math.max(1, Math.min(6, Math.round(cuts)));
  const clampedSlide = Math.max(0.08, Math.min(0.92, slide));

  // Directed ring edges: each item stores edgeKey and oriented (u -> v)
  const ringMap = new Map<EdgeKey, { u: number; v: number }>();
  ringMap.set(startInfo.key, { u: startInfo.a, v: startInfo.b });

  const walkRing = (seedKey: EdgeKey, seedU: number, seedV: number, firstFaceId: number) => {
    let currKey = seedKey;
    let currU = seedU;
    let currV = seedV;
    let prevFaceId: number | null = null;
    let targetFaceId: number | undefined = firstFaceId;

    let guard = 0;
    while (targetFaceId !== undefined && guard < 500) {
      guard++;
      const face = faceMap.get(targetFaceId);
      if (!face || face.vertIds.length !== 4) break;

      const idxU = face.vertIds.indexOf(currU);
      const idxV = face.vertIds.indexOf(currV);
      if (idxU === -1 || idxV === -1) break;

      // Determine opposite edge in the quad keeping the u-side vs v-side consistent
      let oppU = -1;
      let oppV = -1;
      if ((idxU + 1) % 4 === idxV) {
        oppU = face.vertIds[(idxU + 3) % 4];
        oppV = face.vertIds[(idxV + 1) % 4];
      } else if ((idxV + 1) % 4 === idxU) {
        oppU = face.vertIds[(idxU + 1) % 4];
        oppV = face.vertIds[(idxV + 3) % 4];
      } else {
        break;
      }

      const oppKey = makeEdgeKey(oppU, oppV);
      if (ringMap.has(oppKey)) break;
      ringMap.set(oppKey, { u: oppU, v: oppV });

      const oppInfo = edgeMap.get(oppKey);
      if (!oppInfo) break;
      prevFaceId = face.id;
      const nextFaceId = oppInfo.faceIds.find((fid) => fid !== prevFaceId);
      currKey = oppKey;
      currU = oppU;
      currV = oppV;
      targetFaceId = nextFaceId;
      void currKey;
    }
  };

  if (startInfo.faceIds.length >= 1) {
    walkRing(startInfo.key, startInfo.a, startInfo.b, startInfo.faceIds[0]);
  }
  if (startInfo.faceIds.length >= 2) {
    walkRing(startInfo.key, startInfo.a, startInfo.b, startInfo.faceIds[1]);
  }

  // Compute t values along (u -> v)
  const tValues: number[] = [];
  if (cutCount === 1) {
    tValues.push(clampedSlide);
  } else {
    const offset = clampedSlide - 0.5;
    for (let c = 1; c <= cutCount; c++) {
      const baseT = c / (cutCount + 1);
      tValues.push(Math.max(0.04, Math.min(0.96, baseT + offset * (1 / (cutCount + 1)))));
    }
  }

  // Create split vertices for every edge in ringMap
  const splitVertsByEdge = new Map<EdgeKey, number[]>();
  for (const [ek, { u, v }] of ringMap.entries()) {
    const pU = vertMap.get(u)!.pos;
    const pV = vertMap.get(v)!.pos;
    const ids: number[] = [];
    for (const t of tValues) {
      const newId = working.nextVertId++;
      const pos: Vec3 = [
        pU[0] + (pV[0] - pU[0]) * t,
        pU[1] + (pV[1] - pU[1]) * t,
        pU[2] + (pV[2] - pU[2]) * t,
      ];
      working.vertices.push({ id: newId, pos });
      ids.push(newId);
    }
    splitVertsByEdge.set(ek, ids);
  }

  const newFaces: MeshFace[] = [];
  const newLoopEdgeKeys: EdgeKey[] = [];

  for (const f of working.faces) {
    if (f.vertIds.length === 4) {
      const edgesOfQuad: { ek: EdgeKey; a: number; b: number; idxA: number; idxB: number }[] = [];
      for (let i = 0; i < 4; i++) {
        const a = f.vertIds[i];
        const b = f.vertIds[(i + 1) % 4];
        edgesOfQuad.push({
          ek: makeEdgeKey(a, b),
          a,
          b,
          idxA: i,
          idxB: (i + 1) % 4,
        });
      }

      const cutSides = edgesOfQuad.filter((e) => ringMap.has(e.ek));
      // Opposite sides of quad: index diff === 2
      if (
        cutSides.length === 2 &&
        Math.abs(edgesOfQuad.indexOf(cutSides[0]) - edgesOfQuad.indexOf(cutSides[1])) === 2
      ) {
        const s0 = cutSides[0];
        const s1 = cutSides[1];
        const r0 = ringMap.get(s0.ek)!;
        const r1 = ringMap.get(s1.ek)!;
        const splits0 = splitVertsByEdge.get(s0.ek)!;
        const splits1 = splitVertsByEdge.get(s1.ek)!;

        // Ensure s0 goes from u-side -> v-side along face winding
        const forward0 = s0.a === r0.u;
        const a0 = forward0 ? s0.a : s0.b;
        const b0 = forward0 ? s0.b : s0.a;
        const idxA0 = forward0 ? s0.idxA : s0.idxB;
        const idxB0 = forward0 ? s0.idxB : s0.idxA;

        const forward1 = s1.a === r1.u;
        const a1 = forward1 ? s1.a : s1.b;
        const b1 = forward1 ? s1.b : s1.a;
        const idxA1 = forward1 ? s1.idxA : s1.idxB;
        const idxB1 = forward1 ? s1.idxB : s1.idxA;

        // Build chain from u-side [a0, a1] through cut strips to v-side [b0, b1]
        const stripChains: { v0: number; v1: number; uv0?: [number, number]; uv1?: [number, number] }[] = [];
        const hasUV = Boolean(f.uvs && f.uvs.length === 4);

        stripChains.push({
          v0: a0,
          v1: a1,
          uv0: hasUV ? f.uvs![idxA0] : undefined,
          uv1: hasUV ? f.uvs![idxA1] : undefined,
        });

        for (let c = 0; c < cutCount; c++) {
          const t = tValues[c];
          const w0 = splits0[c];
          const w1 = splits1[c];
          newLoopEdgeKeys.push(makeEdgeKey(w0, w1));

          const uv0: [number, number] | undefined = hasUV
            ? [
                f.uvs![idxA0][0] + (f.uvs![idxB0][0] - f.uvs![idxA0][0]) * t,
                f.uvs![idxA0][1] + (f.uvs![idxB0][1] - f.uvs![idxA0][1]) * t,
              ]
            : undefined;
          const uv1: [number, number] | undefined = hasUV
            ? [
                f.uvs![idxA1][0] + (f.uvs![idxB1][0] - f.uvs![idxA1][0]) * t,
                f.uvs![idxA1][1] + (f.uvs![idxB1][1] - f.uvs![idxA1][1]) * t,
              ]
            : undefined;

          stripChains.push({ v0: w0, v1: w1, uv0, uv1 });
        }

        stripChains.push({
          v0: b0,
          v1: b1,
          uv0: hasUV ? f.uvs![idxB0] : undefined,
          uv1: hasUV ? f.uvs![idxB1] : undefined,
        });

        for (let k = 0; k < stripChains.length - 1; k++) {
          const c0 = stripChains[k];
          const c1 = stripChains[k + 1];
          // Preserve original face winding
          const vertIds = forward0
            ? [c0.v0, c1.v0, c1.v1, c0.v1]
            : [c0.v1, c1.v1, c1.v0, c0.v0];
          const uvs =
            hasUV && c0.uv0 && c1.uv0 && c1.uv1 && c0.uv1
              ? forward0
                ? [c0.uv0, c1.uv0, c1.uv1, c0.uv1]
                : [c0.uv1, c1.uv1, c1.uv0, c0.uv0]
              : undefined;
          newFaces.push({ id: working.nextFaceId++, vertIds, uvs });
        }
        continue;
      }
    }

    // For non-split faces (e.g. triangles or caps bordering a cut edge), insert split vertices along cut edges to stay watertight
    const updatedVerts: number[] = [];
    const updatedUVs: [number, number][] = [];
    const hasUV = Boolean(f.uvs && f.uvs.length === f.vertIds.length);
    const n = f.vertIds.length;
    for (let i = 0; i < n; i++) {
      const a = f.vertIds[i];
      const b = f.vertIds[(i + 1) % n];
      updatedVerts.push(a);
      if (hasUV) updatedUVs.push(f.uvs![i]);

      const ek = makeEdgeKey(a, b);
      const splits = splitVertsByEdge.get(ek);
      const ringDir = ringMap.get(ek);
      if (splits && ringDir) {
        const isForward = a === ringDir.u;
        const orderedSplits = isForward ? splits : [...splits].reverse();
        const orderedTs = isForward ? tValues : [...tValues].reverse().map((t) => 1 - t);
        orderedSplits.forEach((wid, idx) => {
          updatedVerts.push(wid);
          if (hasUV) {
            const uvA = f.uvs![i];
            const uvB = f.uvs![(i + 1) % n];
            const tt = orderedTs[idx];
            updatedUVs.push([
              uvA[0] + (uvB[0] - uvA[0]) * tt,
              uvA[1] + (uvB[1] - uvA[1]) * tt,
            ]);
          }
        });
      }
    }
    newFaces.push({
      id: f.id,
      vertIds: updatedVerts,
      uvs: hasUV ? updatedUVs : undefined,
    });
  }

  working.faces = newFaces;
  return {
    mesh: working,
    newLoopEdgeKeys: Array.from(new Set(newLoopEdgeKeys)),
  };
}

/**
 * Mirrors all vertices of a mesh across a local axis (0=X, 1=Y, 2=Z) through `pivot`
 * (optionally aligned by `quat`) and reverses face winding so normals stay outward.
 */
export function flipMeshAcrossAxis(
  mesh: MeshData,
  axis: 0 | 1 | 2,
  pivot: Vec3,
  quat?: MirrorQuat
): MeshData {
  const working = cloneMeshData(mesh);
  const flipPoint = (p: Vec3): Vec3 => {
    const rel: Vec3 = [p[0] - pivot[0], p[1] - pivot[1], p[2] - pivot[2]];
    const local = quat ? invRotateVecByQuat(rel, quat) : rel;
    const flipped: Vec3 = [local[0], local[1], local[2]];
    flipped[axis] = -flipped[axis];
    const worldRel = quat ? rotateVecByQuat(flipped, quat) : flipped;
    return [worldRel[0] + pivot[0], worldRel[1] + pivot[1], worldRel[2] + pivot[2]];
  };

  const flipVector = (v: Vec3): Vec3 => {
    const local = quat ? invRotateVecByQuat(v, quat) : ([v[0], v[1], v[2]] as Vec3);
    local[axis] = -local[axis];
    return quat ? rotateVecByQuat(local, quat) : local;
  };

  working.vertices = working.vertices.map((v) => ({
    ...v,
    pos: flipPoint(v.pos),
  }));

  working.faces = working.faces.map((f) => ({
    ...f,
    vertIds: [...f.vertIds].reverse(),
    uvs: f.uvs ? [...f.uvs].reverse() : undefined,
  }));

  if (working.shapeKeys?.length) {
    working.shapeKeys = working.shapeKeys.map((sk) => {
      const nextOffsets: Record<number, Vec3> = {};
      for (const [k, delta] of Object.entries(sk.vertexOffsets)) {
        nextOffsets[Number(k)] = flipVector(delta);
      }
      return { ...sk, vertexOffsets: nextOffsets };
    });
  }

  return working;
}

export interface DuplicateMeshResult {
  mesh: MeshData;
  newVertIds: number[];
  newEdgeKeys: EdgeKey[];
  newFaceIds: number[];
}

/**
 * Duplicates selected faces into a detached island shifted by `offset`.
 */
export function duplicateFacesInMesh(
  mesh: MeshData,
  faceIds: number[],
  offset: Vec3 = [0, 0, 0]
): DuplicateMeshResult {
  const working = cloneMeshData(mesh);
  const targetSet = new Set(faceIds);
  const sourceFaces = working.faces.filter((f) => targetSet.has(f.id));
  if (sourceFaces.length === 0) {
    return { mesh: working, newVertIds: [], newEdgeKeys: [], newFaceIds: [] };
  }

  const vertMap = getVertMap(working);
  const oldToNew = new Map<number, number>();
  const newVertIds: number[] = [];

  for (const f of sourceFaces) {
    for (const vid of f.vertIds) {
      if (oldToNew.has(vid)) continue;
      const src = vertMap.get(vid);
      if (!src) continue;
      const newId = working.nextVertId++;
      working.vertices.push({
        id: newId,
        pos: [
          src.pos[0] + offset[0],
          src.pos[1] + offset[1],
          src.pos[2] + offset[2],
        ],
      });
      oldToNew.set(vid, newId);
      newVertIds.push(newId);
    }
  }

  const newFaceIds: number[] = [];
  const newEdgeSet = new Set<EdgeKey>();

  for (const f of sourceFaces) {
    const mappedIds = f.vertIds.map((vid) => oldToNew.get(vid) ?? vid);
    const newFaceId = working.nextFaceId++;
    working.faces.push({
      id: newFaceId,
      vertIds: mappedIds,
      uvs: f.uvs ? f.uvs.map((uv) => [uv[0], uv[1]] as [number, number]) : undefined,
    });
    newFaceIds.push(newFaceId);
    for (let i = 0; i < mappedIds.length; i++) {
      newEdgeSet.add(makeEdgeKey(mappedIds[i], mappedIds[(i + 1) % mappedIds.length]));
    }
  }

  return {
    mesh: working,
    newVertIds,
    newEdgeKeys: Array.from(newEdgeSet),
    newFaceIds,
  };
}

/**
 * Duplicates vertices of selected edges (plus any face whose edges are all selected).
 */
export function duplicateEdgesInMesh(
  mesh: MeshData,
  edgeKeys: EdgeKey[],
  offset: Vec3 = [0, 0, 0]
): DuplicateMeshResult {
  const working = cloneMeshData(mesh);
  if (edgeKeys.length === 0) {
    return { mesh: working, newVertIds: [], newEdgeKeys: [], newFaceIds: [] };
  }

  const vertMap = getVertMap(working);
  const selectedEdgeSet = new Set<EdgeKey>(edgeKeys);
  const oldToNew = new Map<number, number>();
  const newVertIds: number[] = [];
  const newEdgeSet = new Set<EdgeKey>();

  const ensureCopy = (vid: number): number | undefined => {
    const existing = oldToNew.get(vid);
    if (existing !== undefined) return existing;
    const src = vertMap.get(vid);
    if (!src) return undefined;
    const newId = working.nextVertId++;
    working.vertices.push({
      id: newId,
      pos: [
        src.pos[0] + offset[0],
        src.pos[1] + offset[1],
        src.pos[2] + offset[2],
      ],
    });
    oldToNew.set(vid, newId);
    newVertIds.push(newId);
    return newId;
  };

  for (const ek of edgeKeys) {
    const [a, b] = parseEdgeKey(ek);
    const na = ensureCopy(a);
    const nb = ensureCopy(b);
    if (na !== undefined && nb !== undefined) {
      newEdgeSet.add(makeEdgeKey(na, nb));
    }
  }

  const newFaceIds: number[] = [];
  const originalFaces = [...working.faces];
  for (const f of originalFaces) {
    let allEdgesSelected = f.vertIds.length >= 3;
    for (let i = 0; i < f.vertIds.length; i++) {
      const ek = makeEdgeKey(f.vertIds[i], f.vertIds[(i + 1) % f.vertIds.length]);
      if (!selectedEdgeSet.has(ek)) {
        allEdgesSelected = false;
        break;
      }
    }
    if (!allEdgesSelected) continue;
    const mappedIds = f.vertIds.map((vid) => oldToNew.get(vid) ?? vid);
    const newFaceId = working.nextFaceId++;
    working.faces.push({
      id: newFaceId,
      vertIds: mappedIds,
      uvs: f.uvs ? f.uvs.map((uv) => [uv[0], uv[1]] as [number, number]) : undefined,
    });
    newFaceIds.push(newFaceId);
  }

  return {
    mesh: working,
    newVertIds,
    newEdgeKeys: Array.from(newEdgeSet),
    newFaceIds,
  };
}

/**
 * Duplicates selected vertices (plus any face whose vertices are all selected).
 */
export function duplicateVerticesInMesh(
  mesh: MeshData,
  vertIds: number[],
  offset: Vec3 = [0, 0, 0]
): DuplicateMeshResult {
  const working = cloneMeshData(mesh);
  const uniqueIds = Array.from(new Set(vertIds));
  if (uniqueIds.length === 0) {
    return { mesh: working, newVertIds: [], newEdgeKeys: [], newFaceIds: [] };
  }

  const vertMap = getVertMap(working);
  const selectedVertSet = new Set<number>(uniqueIds);
  const oldToNew = new Map<number, number>();
  const newVertIds: number[] = [];

  for (const vid of uniqueIds) {
    const src = vertMap.get(vid);
    if (!src) continue;
    const newId = working.nextVertId++;
    working.vertices.push({
      id: newId,
      pos: [
        src.pos[0] + offset[0],
        src.pos[1] + offset[1],
        src.pos[2] + offset[2],
      ],
    });
    oldToNew.set(vid, newId);
    newVertIds.push(newId);
  }

  const newFaceIds: number[] = [];
  const newEdgeSet = new Set<EdgeKey>();
  const originalFaces = [...working.faces];

  for (const f of originalFaces) {
    if (f.vertIds.length < 3 || !f.vertIds.every((vid) => selectedVertSet.has(vid))) {
      continue;
    }
    const mappedIds = f.vertIds.map((vid) => oldToNew.get(vid) ?? vid);
    const newFaceId = working.nextFaceId++;
    working.faces.push({
      id: newFaceId,
      vertIds: mappedIds,
      uvs: f.uvs ? f.uvs.map((uv) => [uv[0], uv[1]] as [number, number]) : undefined,
    });
    newFaceIds.push(newFaceId);
    for (let i = 0; i < mappedIds.length; i++) {
      newEdgeSet.add(makeEdgeKey(mappedIds[i], mappedIds[(i + 1) % mappedIds.length]));
    }
  }

  return {
    mesh: working,
    newVertIds,
    newEdgeKeys: Array.from(newEdgeSet),
    newFaceIds,
  };
}

function runDijkstra<T extends string | number>(
  start: T,
  goal: T,
  getNeighbors: (node: T) => { node: T; weight: number }[]
): T[] {
  if (start === goal) return [start];
  const dist = new Map<T, number>([[start, 0]]);
  const prev = new Map<T, T>();
  const visited = new Set<T>();
  const queue: { node: T; dist: number }[] = [{ node: start, dist: 0 }];

  while (queue.length > 0) {
    let bestIdx = 0;
    for (let i = 1; i < queue.length; i++) {
      if (queue[i].dist < queue[bestIdx].dist) bestIdx = i;
    }
    const current = queue.splice(bestIdx, 1)[0];
    if (visited.has(current.node)) continue;
    visited.add(current.node);
    if (current.node === goal) break;

    for (const edge of getNeighbors(current.node)) {
      if (visited.has(edge.node)) continue;
      const alt = current.dist + edge.weight;
      if (alt < (dist.get(edge.node) ?? Infinity)) {
        dist.set(edge.node, alt);
        prev.set(edge.node, current.node);
        queue.push({ node: edge.node, dist: alt });
      }
    }
  }

  if (!prev.has(goal)) return [goal];
  const path: T[] = [];
  let curr: T | undefined = goal;
  while (curr !== undefined) {
    path.push(curr);
    if (curr === start) break;
    curr = prev.get(curr);
  }
  path.reverse();
  return path;
}

function dist3(a: Vec3, b: Vec3): number {
  return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
}

/**
 * Computes the geometrically shortest path of vertices along mesh edges.
 */
export function findShortestVertexPath(
  mesh: MeshData,
  startVertId: number,
  endVertId: number
): number[] {
  const vertMap = getVertMap(mesh);
  if (!vertMap.has(startVertId) || !vertMap.has(endVertId)) return [endVertId];
  const adj = new Map<number, { node: number; weight: number }[]>();
  const edgeMap = getEdgeMap(mesh);
  for (const edge of edgeMap.values()) {
    const pA = vertMap.get(edge.a)?.pos;
    const pB = vertMap.get(edge.b)?.pos;
    if (!pA || !pB) continue;
    const w = dist3(pA, pB);
    if (!adj.has(edge.a)) adj.set(edge.a, []);
    if (!adj.has(edge.b)) adj.set(edge.b, []);
    adj.get(edge.a)!.push({ node: edge.b, weight: w });
    adj.get(edge.b)!.push({ node: edge.a, weight: w });
  }
  return runDijkstra(startVertId, endVertId, (v) => adj.get(v) ?? []);
}

/**
 * Computes the shortest continuous path of edges sharing vertices.
 */
export function findShortestEdgePath(
  mesh: MeshData,
  startEdgeKey: EdgeKey,
  endEdgeKey: EdgeKey
): EdgeKey[] {
  const edgeMap = getEdgeMap(mesh);
  if (!edgeMap.has(startEdgeKey) || !edgeMap.has(endEdgeKey)) return [endEdgeKey];
  const vertMap = getVertMap(mesh);
  const edgesByVert = new Map<number, EdgeKey[]>();
  const midByEdge = new Map<EdgeKey, Vec3>();

  for (const edge of edgeMap.values()) {
    const pA = vertMap.get(edge.a)?.pos;
    const pB = vertMap.get(edge.b)?.pos;
    if (!pA || !pB) continue;
    midByEdge.set(edge.key, [
      (pA[0] + pB[0]) / 2,
      (pA[1] + pB[1]) / 2,
      (pA[2] + pB[2]) / 2,
    ]);
    if (!edgesByVert.has(edge.a)) edgesByVert.set(edge.a, []);
    if (!edgesByVert.has(edge.b)) edgesByVert.set(edge.b, []);
    edgesByVert.get(edge.a)!.push(edge.key);
    edgesByVert.get(edge.b)!.push(edge.key);
  }

  return runDijkstra(startEdgeKey, endEdgeKey, (ek) => {
    const info = edgeMap.get(ek);
    const mA = midByEdge.get(ek);
    if (!info || !mA) return [];
    const seen = new Set<EdgeKey>();
    const neighbors: { node: EdgeKey; weight: number }[] = [];
    for (const v of [info.a, info.b]) {
      for (const nb of edgesByVert.get(v) ?? []) {
        if (nb === ek || seen.has(nb)) continue;
        seen.add(nb);
        const mB = midByEdge.get(nb);
        if (!mB) continue;
        neighbors.push({ node: nb, weight: dist3(mA, mB) });
      }
    }
    return neighbors;
  });
}

/**
 * Computes the shortest path of edge-adjacent faces between two face IDs.
 */
export function findShortestFacePath(
  mesh: MeshData,
  startFaceId: number,
  endFaceId: number
): number[] {
  const faceMap = getFaceMap(mesh);
  if (!faceMap.has(startFaceId) || !faceMap.has(endFaceId)) return [endFaceId];
  const vertMap = getVertMap(mesh);
  const centroidByFace = new Map<number, Vec3>();
  for (const face of mesh.faces) {
    centroidByFace.set(face.id, computeFaceCentroid(face, vertMap));
  }
  const adj = new Map<number, Set<number>>();
  const edgeMap = getEdgeMap(mesh);
  for (const edge of edgeMap.values()) {
    if (edge.faceIds.length < 2) continue;
    for (let i = 0; i < edge.faceIds.length; i++) {
      for (let j = i + 1; j < edge.faceIds.length; j++) {
        const a = edge.faceIds[i];
        const b = edge.faceIds[j];
        if (!adj.has(a)) adj.set(a, new Set());
        if (!adj.has(b)) adj.set(b, new Set());
        adj.get(a)!.add(b);
        adj.get(b)!.add(a);
      }
    }
  }
  return runDijkstra(startFaceId, endFaceId, (fid) => {
    const cA = centroidByFace.get(fid);
    if (!cA) return [];
    const nbs = adj.get(fid);
    if (!nbs) return [];
    const list: { node: number; weight: number }[] = [];
    for (const nb of nbs) {
      const cB = centroidByFace.get(nb);
      if (cB) list.push({ node: nb, weight: dist3(cA, cB) });
    }
    return list;
  });
}


