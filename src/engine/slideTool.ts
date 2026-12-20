import { cloneMeshData, makeEdgeKey } from './primitives';
import { EdgeKey, MeshData, Vec3 } from './types';
import { getEdgeMap, getVertMap, normalizeVec } from './meshOps';

export interface SlideRailPair {
  vertId: number;
  origin: Vec3;
  posTarget: Vec3 | null; // target when factor > 0
  negTarget: Vec3 | null; // target when factor < 0
  // All neighbor targets for Vertex Slide rail cycling
  allNeighbors: Vec3[];
}

export interface SlideSession {
  objectId: string;
  mode: 'vertex' | 'edge';
  baseMesh: MeshData;
  selectedVerts: number[];
  selectedEdges: EdgeKey[];
  factor: number; // -1 .. +1
  clamp: boolean;
  even: boolean;
  railIndex: number; // Used in vertex mode to cycle edge rails
  rails: SlideRailPair[];
  maxRailCount: number;
}

const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const add = (a: Vec3, b: Vec3): Vec3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const mul = (a: Vec3, s: number): Vec3 => [a[0] * s, a[1] * s, a[2] * s];
const dot = (a: Vec3, b: Vec3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const len = (a: Vec3): number => Math.hypot(a[0], a[1], a[2]);

function buildAdjacencyMap(mesh: MeshData): Map<number, number[]> {
  const adj = new Map<number, Set<number>>();
  const ensure = (id: number) => {
    if (!adj.has(id)) adj.set(id, new Set());
    return adj.get(id)!;
  };
  for (const f of mesh.faces) {
    const n = f.vertIds.length;
    for (let i = 0; i < n; i++) {
      const a = f.vertIds[i];
      const b = f.vertIds[(i + 1) % n];
      ensure(a).add(b);
      ensure(b).add(a);
    }
  }
  const out = new Map<number, number[]>();
  for (const [k, s] of adj.entries()) {
    out.set(k, Array.from(s).sort((x, y) => x - y));
  }
  return out;
}

function buildVertexRails(
  mesh: MeshData,
  vertIds: number[],
  railIndex: number
): { rails: SlideRailPair[]; maxRailCount: number } {
  const vertMap = getVertMap(mesh);
  const adj = buildAdjacencyMap(mesh);
  const rails: SlideRailPair[] = [];
  let maxRailCount = 1;

  for (const vid of vertIds) {
    const v = vertMap.get(vid);
    if (!v) continue;
    const neighborIds = adj.get(vid) ?? [];
    const neighbors = neighborIds
      .map((id) => vertMap.get(id)?.pos)
      .filter((p): p is Vec3 => Boolean(p))
      .map((p) => [...p] as Vec3);

    if (neighbors.length === 0) continue;
    maxRailCount = Math.max(maxRailCount, neighbors.length);

    const idx = ((railIndex % neighbors.length) + neighbors.length) % neighbors.length;
    const posTarget = neighbors[idx];
    const posDir = normalizeVec(sub(posTarget, v.pos));

    // Find the neighbor most opposite to posTarget for smooth negative sliding
    let negTarget: Vec3 | null = null;
    let bestDot = 0.25;
    for (let i = 0; i < neighbors.length; i++) {
      if (i === idx) continue;
      const d = dot(posDir, normalizeVec(sub(neighbors[i], v.pos)));
      if (d < bestDot) {
        bestDot = d;
        negTarget = neighbors[i];
      }
    }
    if (!negTarget && neighbors.length > 1) {
      negTarget = neighbors[(idx + 1) % neighbors.length];
    }

    rails.push({
      vertId: vid,
      origin: [...v.pos] as Vec3,
      posTarget,
      negTarget,
      allNeighbors: neighbors,
    });
  }

  return { rails, maxRailCount };
}

function buildEdgeRails(
  mesh: MeshData,
  edgeKeys: EdgeKey[]
): SlideRailPair[] {
  const vertMap = getVertMap(mesh);
  const edgeMap = getEdgeMap(mesh);
  const selectedSet = new Set(edgeKeys);
  const faceById = new Map(mesh.faces.map((f) => [f.id, f]));

  // Accumulate candidate rail vectors per vertex across all selected edges
  const posCandidates = new Map<number, Vec3[]>();
  const negCandidates = new Map<number, Vec3[]>();
  let refPosDir: Vec3 | null = null;

  const pushCand = (map: Map<number, Vec3[]>, vid: number, pt: Vec3) => {
    const arr = map.get(vid) ?? [];
    arr.push(pt);
    map.set(vid, arr);
  };

  for (const key of edgeKeys) {
    const info = edgeMap.get(key);
    if (!info || info.faceIds.length === 0) continue;
    const [a, b] = key.split(':').map(Number);

    // Find the two endpoint neighbors along each adjacent face (not belonging to this edge)
    const faceRails: { aPt: Vec3 | null; bPt: Vec3 | null; dir: Vec3 }[] = [];
    for (const fid of info.faceIds) {
      const f = faceById.get(fid);
      if (!f || f.vertIds.length < 3) continue;
      const n = f.vertIds.length;

      const findOtherNeighbor = (vid: number, skipId: number): Vec3 | null => {
        const idx = f.vertIds.indexOf(vid);
        if (idx === -1) return null;
        const prev = f.vertIds[(idx - 1 + n) % n];
        const next = f.vertIds[(idx + 1) % n];
        const candId = prev !== skipId ? prev : next !== skipId ? next : -1;
        if (candId === -1 || selectedSet.has(makeEdgeKey(vid, candId))) return null;
        return vertMap.get(candId)?.pos ?? null;
      };

      const aPt = findOtherNeighbor(a, b);
      const bPt = findOtherNeighbor(b, a);
      const va = vertMap.get(a)?.pos;
      const vb = vertMap.get(b)?.pos;
      if (!va || !vb) continue;

      let dir: Vec3 = [0, 0, 0];
      if (aPt) dir = add(dir, sub(aPt, va));
      if (bPt) dir = add(dir, sub(bPt, vb));
      if (len(dir) > 1e-6) {
        faceRails.push({ aPt, bPt, dir: normalizeVec(dir) });
      }
    }

    if (faceRails.length === 0) continue;

    // Align positive/negative side consistently across edge loop!
    let posFace = faceRails[0];
    let negFace = faceRails[1] ?? null;
    if (!refPosDir) {
      refPosDir = posFace.dir;
    } else if (negFace && dot(negFace.dir, refPosDir) > dot(posFace.dir, refPosDir)) {
      const tmp = posFace;
      posFace = negFace;
      negFace = tmp;
    }

    if (posFace.aPt) pushCand(posCandidates, a, posFace.aPt);
    if (posFace.bPt) pushCand(posCandidates, b, posFace.bPt);
    if (negFace?.aPt) pushCand(negCandidates, a, negFace.aPt);
    if (negFace?.bPt) pushCand(negCandidates, b, negFace.bPt);
  }

  const avgPt = (pts: Vec3[] | undefined): Vec3 | null => {
    if (!pts || pts.length === 0) return null;
    const sum = pts.reduce((acc, p) => add(acc, p), [0, 0, 0] as Vec3);
    return mul(sum, 1 / pts.length);
  };

  const vertIds = Array.from(
    new Set([...posCandidates.keys(), ...negCandidates.keys()])
  );

  const rails: SlideRailPair[] = [];
  for (const vid of vertIds) {
    const v = vertMap.get(vid);
    if (!v) continue;
    rails.push({
      vertId: vid,
      origin: [...v.pos] as Vec3,
      posTarget: avgPt(posCandidates.get(vid)),
      negTarget: avgPt(negCandidates.get(vid)),
      allNeighbors: [],
    });
  }

  return rails;
}

export function startSlideSession(
  objectId: string,
  mesh: MeshData,
  mode: 'vertex' | 'edge',
  selectedVerts: number[],
  selectedEdges: EdgeKey[],
  railIndex = 0
): SlideSession | null {
  const baseMesh = cloneMeshData(mesh);
  if (mode === 'vertex') {
    if (selectedVerts.length === 0) return null;
    const { rails, maxRailCount } = buildVertexRails(baseMesh, selectedVerts, railIndex);
    if (rails.length === 0) return null;
    return {
      objectId,
      mode,
      baseMesh,
      selectedVerts: [...selectedVerts],
      selectedEdges: [],
      factor: 0,
      clamp: true,
      even: false,
      railIndex,
      rails,
      maxRailCount,
    };
  }

  if (selectedEdges.length === 0) return null;
  const rails = buildEdgeRails(baseMesh, selectedEdges);
  if (rails.length === 0) return null;
  return {
    objectId,
    mode,
    baseMesh,
    selectedVerts: [],
    selectedEdges: [...selectedEdges],
    factor: 0,
    clamp: true,
    even: false,
    railIndex: 0,
    rails,
    maxRailCount: 1,
  };
}

export function updateSlideSessionParams(
  session: SlideSession,
  patch: Partial<Pick<SlideSession, 'factor' | 'clamp' | 'even' | 'railIndex'>>
): SlideSession {
  const nextRailIdx = patch.railIndex ?? session.railIndex;
  let rails = session.rails;
  let maxRailCount = session.maxRailCount;
  if (session.mode === 'vertex' && patch.railIndex !== undefined && patch.railIndex !== session.railIndex) {
    const rebuilt = buildVertexRails(session.baseMesh, session.selectedVerts, nextRailIdx);
    rails = rebuilt.rails;
    maxRailCount = rebuilt.maxRailCount;
  }
  const rawFactor = patch.factor ?? session.factor;
  const clamp = patch.clamp ?? session.clamp;
  const factor = clamp
    ? Math.max(-0.98, Math.min(0.98, rawFactor))
    : Math.max(-2.0, Math.min(2.0, rawFactor));

  return {
    ...session,
    factor,
    clamp,
    even: patch.even ?? session.even,
    railIndex: nextRailIdx,
    rails,
    maxRailCount,
  };
}

export function applySlideSession(session: SlideSession): MeshData {
  const next = cloneMeshData(session.baseMesh);
  const vertMap = getVertMap(next);
  const f = session.factor;
  if (Math.abs(f) < 1e-5) return next;

  const isPositive = f > 0;
  const mag = Math.abs(f);

  // Compute minimum active rail length for Even (uniform world distance) mode
  let minLen = Infinity;
  if (session.even) {
    for (const r of session.rails) {
      const target = isPositive ? r.posTarget : r.negTarget;
      if (!target) continue;
      const d = len(sub(target, r.origin));
      if (d > 1e-5 && d < minLen) minLen = d;
    }
  }

  for (const r of session.rails) {
    const v = vertMap.get(r.vertId);
    if (!v) continue;

    const target = isPositive ? r.posTarget : r.negTarget;
    if (target) {
      const delta = sub(target, r.origin);
      const d = len(delta);
      if (d < 1e-6) continue;
      let t = mag;
      if (session.even && Number.isFinite(minLen)) {
        t = (mag * minLen) / d;
      }
      if (session.clamp) t = Math.min(0.98, t);
      v.pos = add(r.origin, mul(delta, t));
    } else if (!session.clamp) {
      // Boundary edge/vertex extrapolation when clamp is OFF
      const opp = isPositive ? r.negTarget : r.posTarget;
      if (!opp) continue;
      const delta = mul(sub(r.origin, opp), 1);
      v.pos = add(r.origin, mul(delta, mag));
    }
  }

  return next;
}
