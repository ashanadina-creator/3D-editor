import {
  CurveSkinBinding,
  CurveSkinData,
  CurveSkinLineMode,
  CurveSkinNode,
  CurveSkinPrimitiveType,
  CurveSkinSegment,
  MeshData,
  MeshFace,
  MeshVertex,
  SceneObject,
  Vec3,
} from './types';
import {
  cubicBezier,
  curveLocalToWorld,
  simplifyStrokePoints,
  splitCubicBezier,
} from './curveEngine';
import { cloneMeshData, createBoxMesh, createCylinderMesh, createSphereMesh } from './primitives';

export type CurveSkinPenTool = 'select' | 'draw' | 'add' | 'delete' | 'convert';

export interface CurveSkinSample {
  pos: Vec3;
  tangent: Vec3;
  t: number;
  dist: number;
}

const vAdd = (a: Vec3, b: Vec3): Vec3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const vSub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const vScale = (a: Vec3, s: number): Vec3 => [a[0] * s, a[1] * s, a[2] * s];
const vDot = (a: Vec3, b: Vec3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const vCross = (a: Vec3, b: Vec3): Vec3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
const vLen = (a: Vec3): number => Math.hypot(a[0], a[1], a[2]);
const vDist = (a: Vec3, b: Vec3): number => vLen(vSub(a, b));
const vNorm = (a: Vec3): Vec3 => {
  const l = vLen(a);
  if (l < 1e-6) return [0, 1, 0];
  return [a[0] / l, a[1] / l, a[2] / l];
};
const vLerp = (a: Vec3, b: Vec3, t: number): Vec3 => [
  a[0] + (b[0] - a[0]) * t,
  a[1] + (b[1] - a[1]) * t,
  a[2] + (b[2] - a[2]) * t,
];

let _csIdSeq = 0;
export function makeCurveSkinNodeId(): string {
  _csIdSeq += 1;
  return `csn_${Date.now().toString(36)}_${_csIdSeq}`;
}

export function makeCurveSkinSegmentId(): string {
  _csIdSeq += 1;
  return `css_${Date.now().toString(36)}_${_csIdSeq}`;
}

export function cloneCurveSkinData(data: CurveSkinData): CurveSkinData {
  return {
    resolution: data.resolution,
    ...(data.surfaceOffset !== undefined ? { surfaceOffset: data.surfaceOffset } : {}),
    nodes: data.nodes.map((n) => ({
      id: n.id,
      pos: [n.pos[0], n.pos[1], n.pos[2]],
      ...(n.radius !== undefined ? { radius: n.radius } : {}),
      ...(n.normal ? { normal: [n.normal[0], n.normal[1], n.normal[2]] } : {}),
      ...(n.corner !== undefined ? { corner: n.corner } : {}),
    })),
    segments: data.segments.map((s) => ({
      id: s.id,
      a: s.a,
      b: s.b,
      handleOutA: [s.handleOutA[0], s.handleOutA[1], s.handleOutA[2]],
      handleInB: [s.handleInB[0], s.handleInB[1], s.handleInB[2]],
      ...(s.brokenA !== undefined ? { brokenA: s.brokenA } : {}),
      ...(s.brokenB !== undefined ? { brokenB: s.brokenB } : {}),
      ...(s.lineMode !== undefined ? { lineMode: s.lineMode } : {}),
      ...(s.bridgeLoopCuts !== undefined ? { bridgeLoopCuts: s.bridgeLoopCuts } : {}),
      ...(s.attachedObjectId !== undefined ? { attachedObjectId: s.attachedObjectId } : {}),
      ...(s.skinPrimitive !== undefined ? { skinPrimitive: s.skinPrimitive } : {}),
    })),
  };
}

/** Creates a default stick-man Y-branch starter curveSkin network in local coordinates. */
export function createDefaultCurveSkinData(): CurveSkinData {
  const nHip = makeCurveSkinNodeId();
  const nChest = makeCurveSkinNodeId();
  const nHead = makeCurveSkinNodeId();
  const nArmL = makeCurveSkinNodeId();
  const nArmR = makeCurveSkinNodeId();

  const mkSeg = (a: string, b: string, pa: Vec3, pb: Vec3): CurveSkinSegment => ({
    id: makeCurveSkinSegmentId(),
    a,
    b,
    handleOutA: vLerp(pa, pb, 1 / 3),
    handleInB: vLerp(pa, pb, 2 / 3),
  });

  const pHip: Vec3 = [0, 0, 0];
  const pChest: Vec3 = [0, 0.85, 0];
  const pHead: Vec3 = [0, 1.45, 0];
  const pArmL: Vec3 = [-0.72, 0.62, 0];
  const pArmR: Vec3 = [0.72, 0.62, 0];

  return {
    resolution: 14,
    surfaceOffset: 0.015,
    nodes: [
      { id: nHip, pos: pHip, radius: 0.14 },
      { id: nChest, pos: pChest, radius: 0.13 },
      { id: nHead, pos: pHead, radius: 0.16 },
      { id: nArmL, pos: pArmL, radius: 0.09 },
      { id: nArmR, pos: pArmR, radius: 0.09 },
    ],
    segments: [
      mkSeg(nHip, nChest, pHip, pChest),
      mkSeg(nChest, nHead, pChest, pHead),
      mkSeg(nChest, nArmL, pChest, pArmL),
      mkSeg(nChest, nArmR, pChest, pArmR),
    ],
  };
}

export function getCurveSkinNodeMap(data: CurveSkinData): Map<string, CurveSkinNode> {
  const map = new Map<string, CurveSkinNode>();
  for (const n of data.nodes) map.set(n.id, n);
  return map;
}

export function getCurveSkinNodeDegree(data: CurveSkinData, nodeId: string): number {
  let count = 0;
  for (const s of data.segments) {
    if (s.a === nodeId) count += 1;
    if (s.b === nodeId) count += 1;
  }
  return count;
}

export function getCurveSkinIncidentSegments(
  data: CurveSkinData,
  nodeId: string
): Array<{ segment: CurveSkinSegment; end: 'a' | 'b' }> {
  const out: Array<{ segment: CurveSkinSegment; end: 'a' | 'b' }> = [];
  for (const s of data.segments) {
    if (s.a === nodeId) out.push({ segment: s, end: 'a' });
    if (s.b === nodeId) out.push({ segment: s, end: 'b' });
  }
  return out;
}

export function evaluateCurveSkinSegment(
  data: CurveSkinData,
  seg: CurveSkinSegment,
  t: number
): { pos: Vec3; tangent: Vec3 } | null {
  const nodeMap = getCurveSkinNodeMap(data);
  const na = nodeMap.get(seg.a);
  const nb = nodeMap.get(seg.b);
  if (!na || !nb) return null;
  const u = Math.max(0, Math.min(1, t));
  const pos = cubicBezier(na.pos, seg.handleOutA, seg.handleInB, nb.pos, u);
  const eps = 0.004;
  const pPrev = cubicBezier(na.pos, seg.handleOutA, seg.handleInB, nb.pos, Math.max(0, u - eps));
  const pNext = cubicBezier(na.pos, seg.handleOutA, seg.handleInB, nb.pos, Math.min(1, u + eps));
  const d = vSub(pNext, pPrev);
  const tangent = vLen(d) > 1e-6 ? vNorm(d) : vNorm(vSub(nb.pos, na.pos));
  return { pos, tangent };
}

export function sampleCurveSkinSegment(
  data: CurveSkinData,
  seg: CurveSkinSegment,
  resolution?: number
): CurveSkinSample[] {
  const nodeMap = getCurveSkinNodeMap(data);
  const na = nodeMap.get(seg.a);
  const nb = nodeMap.get(seg.b);
  if (!na || !nb) return [];
  const steps = Math.max(4, Math.min(64, Math.round(resolution ?? data.resolution ?? 14)));
  const pts: Vec3[] = [];
  for (let i = 0; i <= steps; i++) {
    pts.push(cubicBezier(na.pos, seg.handleOutA, seg.handleInB, nb.pos, i / steps));
  }
  const samples: CurveSkinSample[] = [];
  let dist = 0;
  for (let i = 0; i <= steps; i++) {
    if (i > 0) dist += vDist(pts[i - 1], pts[i]);
    const prev = pts[Math.max(0, i - 1)];
    const next = pts[Math.min(steps, i + 1)];
    const d = vSub(next, prev);
    const tangent = vLen(d) > 1e-6 ? vNorm(d) : vNorm(vSub(nb.pos, na.pos));
    samples.push({ pos: pts[i], tangent, t: i / steps, dist });
  }
  return samples;
}

export function getCurveSkinSegmentLength(
  data: CurveSkinData,
  seg: CurveSkinSegment,
  resolution?: number
): number {
  const samples = sampleCurveSkinSegment(data, seg, resolution);
  return samples.length > 0 ? samples[samples.length - 1].dist : 0;
}

/** Closest parameter t on segment to a 3D point (local coords). */
export function findClosestPointOnSegment(
  data: CurveSkinData,
  seg: CurveSkinSegment,
  point: Vec3,
  steps = 24
): { t: number; pos: Vec3; dist: number } | null {
  const nodeMap = getCurveSkinNodeMap(data);
  const na = nodeMap.get(seg.a);
  const nb = nodeMap.get(seg.b);
  if (!na || !nb) return null;

  let bestT = 0;
  let bestPos: Vec3 = na.pos;
  let bestDist = Infinity;
  let prevPos: Vec3 = na.pos;
  let prevT = 0;

  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const p = cubicBezier(na.pos, seg.handleOutA, seg.handleInB, nb.pos, t);
    const d = vDist(p, point);
    if (d < bestDist) {
      bestDist = d;
      bestT = t;
      bestPos = p;
    }
    if (i > 0) {
      const ab = vSub(p, prevPos);
      const abLenSq = vDot(ab, ab);
      if (abLenSq > 1e-8) {
        const localT = Math.max(0, Math.min(1, vDot(vSub(point, prevPos), ab) / abLenSq));
        const proj = vAdd(prevPos, vScale(ab, localT));
        const projDist = vDist(proj, point);
        if (projDist < bestDist) {
          bestDist = projDist;
          bestT = prevT + (t - prevT) * localT;
          bestPos = cubicBezier(na.pos, seg.handleOutA, seg.handleInB, nb.pos, bestT);
        }
      }
    }
    prevPos = p;
    prevT = t;
  }
  return { t: bestT, pos: bestPos, dist: bestDist };
}

/** Exact de Casteljau split of a segment at parameter t ∈ (0, 1). */
export function splitCurveSkinSegment(
  data: CurveSkinData,
  segId: string,
  t: number
): {
  data: CurveSkinData;
  newNodeId: string;
  leftSegId: string;
  rightSegId: string;
} | null {
  const segIndex = data.segments.findIndex((s) => s.id === segId);
  if (segIndex < 0) return null;
  const seg = data.segments[segIndex];
  const nodeMap = getCurveSkinNodeMap(data);
  const na = nodeMap.get(seg.a);
  const nb = nodeMap.get(seg.b);
  if (!na || !nb) return null;

  const u = Math.max(0.02, Math.min(0.98, t));
  const split = splitCubicBezier(na.pos, seg.handleOutA, seg.handleInB, nb.pos, u);
  const radius =
    na.radius !== undefined || nb.radius !== undefined
      ? (na.radius ?? 0.12) * (1 - u) + (nb.radius ?? 0.12) * u
      : 0.12;
  const normal =
    na.normal && nb.normal ? vNorm(vLerp(na.normal, nb.normal, u)) : na.normal ?? nb.normal;

  const next = cloneCurveSkinData(data);
  const newNodeId = makeCurveSkinNodeId();
  const leftSegId = makeCurveSkinSegmentId();
  const rightSegId = makeCurveSkinSegmentId();

  next.nodes.push({
    id: newNodeId,
    pos: split.mid,
    radius,
    ...(normal ? { normal } : {}),
  });

  const leftSeg: CurveSkinSegment = {
    id: leftSegId,
    a: seg.a,
    b: newNodeId,
    handleOutA: split.leftC1,
    handleInB: split.leftC2,
    ...(seg.brokenA ? { brokenA: true } : {}),
  };
  const rightSeg: CurveSkinSegment = {
    id: rightSegId,
    a: newNodeId,
    b: seg.b,
    handleOutA: split.rightC1,
    handleInB: split.rightC2,
    ...(seg.brokenB ? { brokenB: true } : {}),
  };

  next.segments.splice(segIndex, 1, leftSeg, rightSeg);
  return { data: next, newNodeId, leftSegId, rightSegId };
}

/** Closest distance between two 3D line segments p0-p1 and q0-q1. */
function segmentPairClosest(
  p0: Vec3,
  p1: Vec3,
  q0: Vec3,
  q1: Vec3
): { s: number; t: number; dist: number } {
  const u = vSub(p1, p0);
  const v = vSub(q1, q0);
  const w = vSub(p0, q0);
  const a = vDot(u, u);
  const b = vDot(u, v);
  const c = vDot(v, v);
  const d = vDot(u, w);
  const e = vDot(v, w);
  const denom = a * c - b * b;

  let s = 0;
  let t = 0;
  if (denom < 1e-8) {
    s = 0;
    t = c > 1e-8 ? Math.max(0, Math.min(1, e / c)) : 0;
  } else {
    s = (b * e - c * d) / denom;
    t = (a * e - b * d) / denom;
    s = Math.max(0, Math.min(1, s));
    t = Math.max(0, Math.min(1, t));
  }

  // Refine endpoint clamping
  const ptOnU = vAdd(p0, vScale(u, s));
  t = c > 1e-8 ? Math.max(0, Math.min(1, vDot(vSub(ptOnU, q0), v) / c)) : 0;
  const ptOnV = vAdd(q0, vScale(v, t));
  s = a > 1e-8 ? Math.max(0, Math.min(1, vDot(vSub(ptOnV, p0), u) / a)) : 0;

  const pClosest = vAdd(p0, vScale(u, s));
  const qClosest = vAdd(q0, vScale(v, t));
  return { s, t, dist: vDist(pClosest, qClosest) };
}

/** Find closest interior crossing between two cubic Bezier segments. */
function findSegmentCrossing(
  data: CurveSkinData,
  segA: CurveSkinSegment,
  segB: CurveSkinSegment,
  threshold: number
): { tA: number; tB: number; mid: Vec3; dist: number } | null {
  const nodeMap = getCurveSkinNodeMap(data);
  const a0 = nodeMap.get(segA.a);
  const a1 = nodeMap.get(segA.b);
  const b0 = nodeMap.get(segB.a);
  const b1 = nodeMap.get(segB.b);
  if (!a0 || !a1 || !b0 || !b1) return null;

  const shared = new Set<string>();
  if (segA.a === segB.a || segA.a === segB.b) shared.add(segA.a);
  if (segA.b === segB.a || segA.b === segB.b) shared.add(segA.b);

  const steps = 18;
  const ptsA: Vec3[] = [];
  const ptsB: Vec3[] = [];
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    ptsA.push(cubicBezier(a0.pos, segA.handleOutA, segA.handleInB, a1.pos, t));
    ptsB.push(cubicBezier(b0.pos, segB.handleOutA, segB.handleInB, b1.pos, t));
  }

  let best: { tA: number; tB: number; mid: Vec3; dist: number } | null = null;
  const margin = 0.08;

  for (let i = 0; i < steps; i++) {
    for (let j = 0; j < steps; j++) {
      const res = segmentPairClosest(ptsA[i], ptsA[i + 1], ptsB[j], ptsB[j + 1]);
      if (res.dist > threshold) continue;
      const tA = (i + res.s) / steps;
      const tB = (j + res.t) / steps;
      // Avoid splitting immediately next to an already shared endpoint
      if (shared.has(segA.a) && tA < margin * 2) continue;
      if (shared.has(segA.b) && tA > 1 - margin * 2) continue;
      if (shared.has(segB.a) && tB < margin * 2) continue;
      if (shared.has(segB.b) && tB > 1 - margin * 2) continue;
      if (tA < 0.03 || tA > 0.97 || tB < 0.03 || tB > 0.97) continue;

      if (!best || res.dist < best.dist) {
        const pA = cubicBezier(a0.pos, segA.handleOutA, segA.handleInB, a1.pos, tA);
        const pB = cubicBezier(b0.pos, segB.handleOutA, segB.handleInB, b1.pos, tB);
        best = { tA, tB, mid: vLerp(pA, pB, 0.5), dist: res.dist };
      }
    }
  }
  return best;
}

/** Merge node `dropId` into `keepId`, redirecting all incident segments. */
function mergeNodesInPlace(data: CurveSkinData, keepId: string, dropId: string): void {
  if (keepId === dropId) return;
  const keepNode = data.nodes.find((n) => n.id === keepId);
  const dropNode = data.nodes.find((n) => n.id === dropId);
  if (!keepNode || !dropNode) return;

  const avgPos = vLerp(keepNode.pos, dropNode.pos, 0.5);
  const deltaKeep = vSub(avgPos, keepNode.pos);
  const deltaDrop = vSub(avgPos, dropNode.pos);
  keepNode.pos = avgPos;

  for (const seg of data.segments) {
    if (seg.a === keepId) seg.handleOutA = vAdd(seg.handleOutA, deltaKeep);
    if (seg.b === keepId) seg.handleInB = vAdd(seg.handleInB, deltaKeep);
    if (seg.a === dropId) {
      seg.a = keepId;
      seg.handleOutA = vAdd(seg.handleOutA, deltaDrop);
    }
    if (seg.b === dropId) {
      seg.b = keepId;
      seg.handleInB = vAdd(seg.handleInB, deltaDrop);
    }
  }

  data.nodes = data.nodes.filter((n) => n.id !== dropId);
  // Remove self-loop segments produced by merge
  data.segments = data.segments.filter((s) => s.a !== s.b);
}

export interface AppendCurveSkinOptions {
  tolerance?: number;
  nodeSnapDist?: number;
  segmentSnapDist?: number;
  crossingDist?: number;
  defaultRadius?: number;
}

/**
 * Appends a drawn stroke into the SAME CurveSkinData graph:
 * - Converts simplified stroke points into smooth cubic Bezier segments.
 * - Snaps start/end to nearby existing nodes OR splits nearby existing segments (de Casteljau).
 * - Detects near-crossings between new & existing segments, splits BOTH, and joins at a shared node.
 */
export function appendStrokeToCurveSkin(
  data: CurveSkinData,
  localPoints: Array<{ pos: Vec3; normal?: Vec3 }>,
  options?: AppendCurveSkinOptions
): {
  data: CurveSkinData;
  addedNodeIds: string[];
  addedSegmentIds: string[];
  joinCount: number;
} {
  const tolerance = options?.tolerance ?? 0.035;
  const nodeSnapDist = options?.nodeSnapDist ?? 0.16;
  const segmentSnapDist = options?.segmentSnapDist ?? 0.13;
  const crossingDist = options?.crossingDist ?? 0.11;
  const defaultRadius = options?.defaultRadius ?? 0.12;

  const simplified = simplifyStrokePoints(localPoints, tolerance, 28);
  if (simplified.length < 2) {
    return { data: cloneCurveSkinData(data), addedNodeIds: [], addedSegmentIds: [], joinCount: 0 };
  }

  let next = cloneCurveSkinData(data);
  const existingSegIds = new Set(next.segments.map((s) => s.id));
  const addedNodeIds: string[] = [];
  const addedSegmentIds: string[] = [];
  let joinCount = 0;

  // Snap helper for an endpoint: checks existing nodes first, then existing segments.
  const resolveEndpoint = (pt: { pos: Vec3; normal?: Vec3 }): { nodeId: string; joined: boolean } => {
    // 1. Snap to existing node
    let bestNodeId: string | null = null;
    let bestNodeDist = nodeSnapDist;
    for (const n of next.nodes) {
      const d = vDist(n.pos, pt.pos);
      if (d <= bestNodeDist) {
        bestNodeDist = d;
        bestNodeId = n.id;
      }
    }
    if (bestNodeId) {
      return { nodeId: bestNodeId, joined: true };
    }

    // 2. Snap onto existing segment (exact de Casteljau split!)
    let bestSegId: string | null = null;
    let bestSegT = 0.5;
    let bestSegDist = segmentSnapDist;
    for (const seg of next.segments) {
      const hit = findClosestPointOnSegment(next, seg, pt.pos, 24);
      if (hit && hit.dist <= bestSegDist && hit.t > 0.03 && hit.t < 0.97) {
        bestSegDist = hit.dist;
        bestSegId = seg.id;
        bestSegT = hit.t;
      }
    }
    if (bestSegId) {
      const splitRes = splitCurveSkinSegment(next, bestSegId, bestSegT);
      if (splitRes) {
        next = splitRes.data;
        if (existingSegIds.has(bestSegId)) {
          existingSegIds.delete(bestSegId);
          existingSegIds.add(splitRes.leftSegId);
          existingSegIds.add(splitRes.rightSegId);
        }
        return { nodeId: splitRes.newNodeId, joined: true };
      }
    }

    // 3. Otherwise create a new node
    const nodeId = makeCurveSkinNodeId();
    next.nodes.push({
      id: nodeId,
      pos: [pt.pos[0], pt.pos[1], pt.pos[2]],
      radius: defaultRadius,
      ...(pt.normal ? { normal: vNorm(pt.normal) } : {}),
    });
    addedNodeIds.push(nodeId);
    return { nodeId, joined: false };
  };

  // Build node list for stroke (snapping start and end against existing geometry)
  const strokeNodeIds: string[] = [];
  const positions: Vec3[] = [];
  for (let i = 0; i < simplified.length; i++) {
    const pt = simplified[i];
    if (i === 0 || i === simplified.length - 1) {
      // Avoid snapping end back onto start unless it's genuinely a closed loop
      if (i === simplified.length - 1 && vDist(pt.pos, simplified[0].pos) <= nodeSnapDist && simplified.length >= 3) {
        strokeNodeIds.push(strokeNodeIds[0]);
        positions.push(next.nodes.find((n) => n.id === strokeNodeIds[0])!.pos);
        joinCount += 1;
        continue;
      }
      const resolved = resolveEndpoint(pt);
      if (resolved.joined) joinCount += 1;
      strokeNodeIds.push(resolved.nodeId);
      positions.push(next.nodes.find((n) => n.id === resolved.nodeId)!.pos);
    } else {
      const nodeId = makeCurveSkinNodeId();
      next.nodes.push({
        id: nodeId,
        pos: [pt.pos[0], pt.pos[1], pt.pos[2]],
        radius: defaultRadius,
        ...(pt.normal ? { normal: vNorm(pt.normal) } : {}),
      });
      addedNodeIds.push(nodeId);
      strokeNodeIds.push(nodeId);
      positions.push([pt.pos[0], pt.pos[1], pt.pos[2]]);
    }
  }

  // Smooth Catmull-Rom-style cubic Bezier handles along the stroke
  const count = positions.length;
  const newSegQueue: string[] = [];
  for (let i = 0; i < count - 1; i++) {
    const aId = strokeNodeIds[i];
    const bId = strokeNodeIds[i + 1];
    if (aId === bId) continue;
    const p0 = positions[Math.max(0, i - 1)];
    const p1 = positions[i];
    const p2 = positions[i + 1];
    const p3 = positions[Math.min(count - 1, i + 2)];

    const chord = vDist(p1, p2);
    if (chord < 0.015) continue;
    const tOut = i === 0 ? vScale(vSub(p2, p1), 1 / 3) : vScale(vSub(p2, p0), 1 / 6);
    const tIn = i + 1 === count - 1 ? vScale(vSub(p1, p2), 1 / 3) : vScale(vSub(p1, p3), 1 / 6);

    const segId = makeCurveSkinSegmentId();
    next.segments.push({
      id: segId,
      a: aId,
      b: bId,
      handleOutA: vAdd(p1, tOut),
      handleInB: vAdd(p2, tIn),
    });
    addedSegmentIds.push(segId);
    newSegQueue.push(segId);
  }

  // Auto-join crossings between NEW segments and EXISTING segments
  const MAX_SPLITS = 24;
  let splitCount = 0;
  let didSplit = true;
  const newSegSet = new Set(newSegQueue);

  while (didSplit && splitCount < MAX_SPLITS) {
    didSplit = false;
    const oldSegs = next.segments.filter((s) => existingSegIds.has(s.id));
    const newSegs = next.segments.filter((s) => newSegSet.has(s.id));

    outer: for (const nSeg of newSegs) {
      for (const oSeg of oldSegs) {
        const hit = findSegmentCrossing(next, nSeg, oSeg, crossingDist);
        if (!hit) continue;

        const splitNew = splitCurveSkinSegment(next, nSeg.id, hit.tA);
        if (!splitNew) continue;
        next = splitNew.data;
        newSegSet.delete(nSeg.id);
        newSegSet.add(splitNew.leftSegId);
        newSegSet.add(splitNew.rightSegId);

        const splitOld = splitCurveSkinSegment(next, oSeg.id, hit.tB);
        if (!splitOld) continue;
        next = splitOld.data;
        existingSegIds.delete(oSeg.id);
        existingSegIds.add(splitOld.leftSegId);
        existingSegIds.add(splitOld.rightSegId);

        mergeNodesInPlace(next, splitOld.newNodeId, splitNew.newNodeId);
        joinCount += 1;
        splitCount += 1;
        didSplit = true;
        break outer;
      }
    }
  }

  // Prune any ultra-short self-loop segments & keep addedSegmentIds accurate
  const finalSegIds = new Set(next.segments.map((s) => s.id));
  const finalAddedSegIds = Array.from(newSegSet).filter((id) => finalSegIds.has(id));
  const finalNodeIds = new Set(next.nodes.map((n) => n.id));
  const finalAddedNodeIds = addedNodeIds.filter((id) => finalNodeIds.has(id));

  return {
    data: next,
    addedNodeIds: finalAddedNodeIds,
    addedSegmentIds: finalAddedSegIds,
    joinCount,
  };
}

/** Moves a node and shifts all incident Bezier handles by the exact same delta. */
export function moveCurveSkinNode(
  data: CurveSkinData,
  nodeId: string,
  newPos: Vec3
): CurveSkinData {
  const next = cloneCurveSkinData(data);
  const node = next.nodes.find((n) => n.id === nodeId);
  if (!node) return next;
  const delta = vSub(newPos, node.pos);
  node.pos = [newPos[0], newPos[1], newPos[2]];
  for (const seg of next.segments) {
    if (seg.a === nodeId) seg.handleOutA = vAdd(seg.handleOutA, delta);
    if (seg.b === nodeId) seg.handleInB = vAdd(seg.handleInB, delta);
  }
  return next;
}

/**
 * Moves a Bezier handle ('outA' or 'inB') on a segment.
 * For smooth degree-2 nodes (not corner, not broken), mirrors the opposite handle cleanly.
 */
export function moveCurveSkinHandle(
  data: CurveSkinData,
  segId: string,
  which: 'outA' | 'inB',
  newPos: Vec3,
  breakTangent = false
): CurveSkinData {
  const next = cloneCurveSkinData(data);
  const seg = next.segments.find((s) => s.id === segId);
  if (!seg) return next;

  const anchorId = which === 'outA' ? seg.a : seg.b;
  const anchor = next.nodes.find((n) => n.id === anchorId);
  if (!anchor) return next;

  if (which === 'outA') {
    seg.handleOutA = [newPos[0], newPos[1], newPos[2]];
    if (breakTangent) seg.brokenA = true;
  } else {
    seg.handleInB = [newPos[0], newPos[1], newPos[2]];
    if (breakTangent) seg.brokenB = true;
  }

  const isBroken = which === 'outA' ? seg.brokenA : seg.brokenB;
  if (!breakTangent && !anchor.corner && !isBroken) {
    const incident = getCurveSkinIncidentSegments(next, anchorId);
    if (incident.length === 2) {
      const other = incident.find((e) => e.segment.id !== seg.id);
      if (other) {
        const dir = vSub(anchor.pos, newPos);
        const dirLen = vLen(dir);
        if (dirLen > 1e-5) {
          const otherHandle =
            other.end === 'a' ? other.segment.handleOutA : other.segment.handleInB;
          const prevLen = Math.max(0.05, vLen(vSub(otherHandle, anchor.pos)));
          const mirrored = vAdd(anchor.pos, vScale(vNorm(dir), prevLen));
          if (other.end === 'a') other.segment.handleOutA = mirrored;
          else other.segment.handleInB = mirrored;
        }
      }
    }
  }

  return next;
}

/** Deletes a segment and prunes orphaned nodes (degree 0). */
export function deleteCurveSkinSegment(data: CurveSkinData, segId: string): CurveSkinData {
  const next = cloneCurveSkinData(data);
  next.segments = next.segments.filter((s) => s.id !== segId);
  const used = new Set<string>();
  for (const s of next.segments) {
    used.add(s.a);
    used.add(s.b);
  }
  next.nodes = next.nodes.filter((n) => used.has(n.id));
  return next;
}

/**
 * Deletes a node:
 * - If degree === 2 (middle of a chain), smoothly merges the 2 incident segments into 1!
 * - Otherwise removes the node and all incident segments, pruning newly orphaned nodes.
 */
export function deleteCurveSkinNode(data: CurveSkinData, nodeId: string): CurveSkinData {
  const next = cloneCurveSkinData(data);
  const incident = getCurveSkinIncidentSegments(next, nodeId);

  if (incident.length === 2 && incident[0].segment.id !== incident[1].segment.id) {
    const first = incident[0];
    const second = incident[1];
    const aId = first.end === 'b' ? first.segment.a : first.segment.b;
    const bId = second.end === 'a' ? second.segment.b : second.segment.a;
    if (aId !== bId) {
      const handleOutA = first.end === 'b' ? first.segment.handleOutA : first.segment.handleInB;
      const handleInB = second.end === 'a' ? second.segment.handleInB : second.segment.handleOutA;
      next.segments = next.segments.filter(
        (s) => s.id !== first.segment.id && s.id !== second.segment.id
      );
      next.segments.push({
        id: makeCurveSkinSegmentId(),
        a: aId,
        b: bId,
        handleOutA,
        handleInB,
      });
      next.nodes = next.nodes.filter((n) => n.id !== nodeId);
      return next;
    }
  }

  next.segments = next.segments.filter((s) => s.a !== nodeId && s.b !== nodeId);
  next.nodes = next.nodes.filter((n) => n.id !== nodeId);
  const used = new Set<string>();
  for (const s of next.segments) {
    used.add(s.a);
    used.add(s.b);
  }
  next.nodes = next.nodes.filter((n) => used.has(n.id));
  return next;
}

/** Toggles a node between smooth (aligned Bezier) and corner (linear/sharp handles). */
export function convertCurveSkinNode(data: CurveSkinData, nodeId: string): CurveSkinData {
  const next = cloneCurveSkinData(data);
  const node = next.nodes.find((n) => n.id === nodeId);
  if (!node) return next;
  const nodeMap = getCurveSkinNodeMap(next);
  const incident = getCurveSkinIncidentSegments(next, nodeId);

  const makeCorner = !node.corner;
  node.corner = makeCorner;

  if (makeCorner) {
    for (const item of incident) {
      const otherId = item.end === 'a' ? item.segment.b : item.segment.a;
      const other = nodeMap.get(otherId);
      if (!other) continue;
      const h = vLerp(node.pos, other.pos, 1 / 3);
      if (item.end === 'a') {
        item.segment.handleOutA = h;
        item.segment.brokenA = true;
      } else {
        item.segment.handleInB = h;
        item.segment.brokenB = true;
      }
    }
  } else if (incident.length === 2) {
    const o0 = nodeMap.get(incident[0].end === 'a' ? incident[0].segment.b : incident[0].segment.a);
    const o1 = nodeMap.get(incident[1].end === 'a' ? incident[1].segment.b : incident[1].segment.a);
    if (o0 && o1) {
      const dir = vNorm(vSub(o1.pos, o0.pos));
      const l0 = Math.max(0.06, vDist(node.pos, o0.pos) / 3);
      const l1 = Math.max(0.06, vDist(node.pos, o1.pos) / 3);
      const h0 = vAdd(node.pos, vScale(dir, -l0));
      const h1 = vAdd(node.pos, vScale(dir, l1));
      if (incident[0].end === 'a') {
        incident[0].segment.handleOutA = h0;
        incident[0].segment.brokenA = false;
      } else {
        incident[0].segment.handleInB = h0;
        incident[0].segment.brokenB = false;
      }
      if (incident[1].end === 'a') {
        incident[1].segment.handleOutA = h1;
        incident[1].segment.brokenA = false;
      } else {
        incident[1].segment.handleInB = h1;
        incident[1].segment.brokenB = false;
      }
    }
  } else {
    for (const item of incident) {
      if (item.end === 'a') item.segment.brokenA = false;
      else item.segment.brokenB = false;
    }
  }

  return next;
}

/** Builds an orthonormal basis where `axisY` aligns cleanly with `tangent`. */
function buildTangentBasis(tangent: Vec3): { axisX: Vec3; axisY: Vec3; axisZ: Vec3 } {
  const axisY = vNorm(tangent);
  const upRef: Vec3 = Math.abs(axisY[1]) > 0.92 ? [0, 0, 1] : [0, 1, 0];
  const axisX = vNorm(vCross(upRef, axisY));
  const axisZ = vNorm(vCross(axisY, axisX));
  return { axisX, axisY, axisZ };
}

/** Transforms a local-space mesh (where +Y runs along the stick) into world space around `center`. */
function orientMeshToBasis(
  mesh: MeshData,
  center: Vec3,
  axisX: Vec3,
  axisY: Vec3,
  axisZ: Vec3
): MeshData {
  return {
    ...mesh,
    vertices: mesh.vertices.map((v) => ({
      ...v,
      pos: [
        center[0] + axisX[0] * v.pos[0] + axisY[0] * v.pos[1] + axisZ[0] * v.pos[2],
        center[1] + axisX[1] * v.pos[0] + axisY[1] * v.pos[1] + axisZ[1] * v.pos[2],
        center[2] + axisX[2] * v.pos[0] + axisY[2] * v.pos[1] + axisZ[2] * v.pos[2],
      ],
    })),
  };
}

/** Builds a clean tapered cone mesh centered at [0, 0, 0] pointing along +Y. */
function createConeLocalMesh(radius: number, height: number, radialSegments = 12): MeshData {
  const halfH = height / 2;
  const vertices: MeshVertex[] = [];
  const faces: MeshFace[] = [];
  let nextVertId = 1;
  let nextFaceId = 1;

  const apexId = nextVertId++;
  vertices.push({ id: apexId, pos: [0, halfH, 0] });

  const baseIds: number[] = [];
  for (let i = 0; i < radialSegments; i++) {
    const theta = (i / radialSegments) * Math.PI * 2;
    const id = nextVertId++;
    vertices.push({ id, pos: [Math.cos(theta) * radius, -halfH, Math.sin(theta) * radius] });
    baseIds.push(id);
  }

  for (let i = 0; i < radialSegments; i++) {
    const next = (i + 1) % radialSegments;
    faces.push({ id: nextFaceId++, vertIds: [baseIds[next], baseIds[i], apexId] });
  }
  faces.push({ id: nextFaceId++, vertIds: [...baseIds] });
  return { vertices, faces, nextVertId, nextFaceId };
}

/** Builds a clean capsule mesh centered at [0, 0, 0] aligned with +Y. */
function createCapsuleLocalMesh(
  radius: number,
  totalLength: number,
  radialSegments = 12,
  capRings = 3
): MeshData {
  const r = Math.min(radius, totalLength * 0.48);
  const cylHalf = Math.max(0.01, totalLength * 0.5 - r);
  const vertices: MeshVertex[] = [];
  const faces: MeshFace[] = [];
  let nextVertId = 1;
  let nextFaceId = 1;

  const topPoleId = nextVertId++;
  vertices.push({ id: topPoleId, pos: [0, cylHalf + r, 0] });

  const rings: number[][] = [];
  // Top hemisphere rings
  for (let k = 1; k <= capRings; k++) {
    const phi = (k / capRings) * (Math.PI / 2);
    const y = cylHalf + Math.cos(phi) * r;
    const rr = Math.sin(phi) * r;
    const ring: number[] = [];
    for (let i = 0; i < radialSegments; i++) {
      const theta = (i / radialSegments) * Math.PI * 2;
      const id = nextVertId++;
      vertices.push({ id, pos: [Math.cos(theta) * rr, y, Math.sin(theta) * rr] });
      ring.push(id);
    }
    rings.push(ring);
  }
  // Bottom hemisphere rings
  for (let k = 0; k < capRings; k++) {
    const phi = Math.PI / 2 + (k / capRings) * (Math.PI / 2);
    const y = -cylHalf + Math.cos(phi) * r;
    const rr = Math.sin(phi) * r;
    const ring: number[] = [];
    for (let i = 0; i < radialSegments; i++) {
      const theta = (i / radialSegments) * Math.PI * 2;
      const id = nextVertId++;
      vertices.push({ id, pos: [Math.cos(theta) * rr, y, Math.sin(theta) * rr] });
      ring.push(id);
    }
    rings.push(ring);
  }

  const bottomPoleId = nextVertId++;
  vertices.push({ id: bottomPoleId, pos: [0, -cylHalf - r, 0] });

  // Top cap
  for (let i = 0; i < radialSegments; i++) {
    const next = (i + 1) % radialSegments;
    faces.push({ id: nextFaceId++, vertIds: [topPoleId, rings[0][next], rings[0][i]] });
  }
  // Side & hemisphere quads
  for (let rIdx = 0; rIdx < rings.length - 1; rIdx++) {
    const r0 = rings[rIdx];
    const r1 = rings[rIdx + 1];
    for (let i = 0; i < radialSegments; i++) {
      const next = (i + 1) % radialSegments;
      faces.push({ id: nextFaceId++, vertIds: [r0[i], r0[next], r1[next], r1[i]] });
    }
  }
  // Bottom cap
  const lastRing = rings[rings.length - 1];
  for (let i = 0; i < radialSegments; i++) {
    const next = (i + 1) % radialSegments;
    faces.push({ id: nextFaceId++, vertIds: [bottomPoleId, lastRing[i], lastRing[next]] });
  }

  return { vertices, faces, nextVertId, nextFaceId };
}

export const CURVE_SKIN_PRIMITIVE_LABELS: Record<CurveSkinPrimitiveType, string> = {
  cube: 'Kubus',
  cylinder: 'Silinder',
  sphere: 'Bola',
  capsule: 'Kapsul',
  cone: 'Kerucut',
  prism: 'Prisma',
};

/**
 * Generates a world-space primitive mesh centered on a curveSkin segment,
 * aligned along the segment's tangent and scaled smoothly to fit its length & radius.
 */
export function buildSkinPrimitiveMesh(
  primitive: CurveSkinPrimitiveType,
  midPoint: Vec3,
  tangent: Vec3,
  length: number,
  radius = 0.13
): { mesh: MeshData; origin: Vec3 } {
  const safeLen = Math.max(0.14, length * 1.04);
  const safeR = Math.max(0.055, Math.min(0.45, radius));
  const { axisX, axisY, axisZ } = buildTangentBasis(tangent);

  let mesh: MeshData;
  switch (primitive) {
    case 'cube': {
      const w = safeR * 1.85;
      mesh = createBoxMesh(w, safeLen, w, midPoint, axisX, axisY, axisZ);
      break;
    }
    case 'cylinder': {
      const local = createCylinderMesh(safeR, safeLen, 12, false, [0, 0, 0]);
      mesh = orientMeshToBasis(local, midPoint, axisX, axisY, axisZ);
      break;
    }
    case 'sphere': {
      const local = createSphereMesh(1, 14, 10, [0, 0, 0]);
      local.vertices = local.vertices.map((v) => ({
        ...v,
        pos: [v.pos[0] * safeR * 1.25, v.pos[1] * safeLen * 0.54, v.pos[2] * safeR * 1.25],
      }));
      mesh = orientMeshToBasis(local, midPoint, axisX, axisY, axisZ);
      break;
    }
    case 'capsule': {
      const local = createCapsuleLocalMesh(safeR * 1.08, safeLen, 12, 3);
      mesh = orientMeshToBasis(local, midPoint, axisX, axisY, axisZ);
      break;
    }
    case 'cone': {
      const local = createConeLocalMesh(safeR * 1.25, safeLen, 12);
      mesh = orientMeshToBasis(local, midPoint, axisX, axisY, axisZ);
      break;
    }
    case 'prism': {
      const local = createCylinderMesh(safeR * 1.15, safeLen, 6, false, [0, 0, 0]);
      mesh = orientMeshToBasis(local, midPoint, axisX, axisY, axisZ);
      break;
    }
  }

  return { mesh, origin: [midPoint[0], midPoint[1], midPoint[2]] };
}

/** Updates a curveSkin node's radius (used for thickness/scale of bound skin meshes). */
export function setCurveSkinNodeRadius(
  data: CurveSkinData,
  nodeId: string,
  radius: number
): CurveSkinData {
  const safeR = Math.max(0.03, Math.min(0.6, radius));
  const next = cloneCurveSkinData(data);
  const node = next.nodes.find((n) => n.id === nodeId);
  if (node) node.radius = safeR;
  return next;
}

/**
 * Builds a canonical segment-local rest mesh normalized so:
 * - Y spans [-0.5, +0.5] along the stick segment (0 = midpoint)
 * - X and Z are in radius-relative units (1.0 = node radius)
 */
export function buildNormalizedSkinPrimitiveMesh(
  primitive: CurveSkinPrimitiveType
): MeshData {
  let local: MeshData;
  switch (primitive) {
    case 'cube':
      local = createBoxMesh(1.85, 1, 1.85, [0, 0, 0]);
      break;
    case 'cylinder':
      local = createCylinderMesh(1, 1, 12, false, [0, 0, 0]);
      break;
    case 'sphere': {
      local = createSphereMesh(1, 14, 10, [0, 0, 0]);
      local.vertices = local.vertices.map((v) => ({
        ...v,
        pos: [v.pos[0] * 1.25, v.pos[1] * 0.54, v.pos[2] * 1.25],
      }));
      break;
    }
    case 'capsule':
      local = createCapsuleLocalMesh(0.24, 1, 12, 3);
      // Normalize X/Z to radius-relative 1.08 scale while preserving smooth cap shape
      local.vertices = local.vertices.map((v) => ({
        ...v,
        pos: [(v.pos[0] / 0.24) * 1.08, v.pos[1], (v.pos[2] / 0.24) * 1.08],
      }));
      break;
    case 'cone':
      local = createConeLocalMesh(1.25, 1, 12);
      break;
    case 'prism':
      local = createCylinderMesh(1.15, 1, 6, false, [0, 0, 0]);
      break;
  }
  return local;
}

export interface CurveSkinWorldFrame {
  pos: Vec3;
  tangent: Vec3;
  axisX: Vec3;
  axisZ: Vec3;
  t: number;
  arcDist: number;
}

export interface CurveSkinSegmentWorldData {
  mid: Vec3;
  axisX: Vec3;
  axisY: Vec3;
  axisZ: Vec3;
  length: number;
  radiusA: number;
  radiusB: number;
  avgRadius: number;
  frames: CurveSkinWorldFrame[];
}

/**
 * Computes world-space rigid midpoint frame AND parallel-transport frames along a curveSkin segment.
 * Parallel transport prevents sudden twisting/flipping even on vertical or S-curved sticks.
 */
export function getCurveSkinSegmentWorldData(
  skinObj: SceneObject,
  segId: string,
  frameCount = 28
): CurveSkinSegmentWorldData | null {
  const sd = skinObj.curveSkinData;
  if (!sd) return null;
  const seg = sd.segments.find((s) => s.id === segId);
  if (!seg) return null;
  const nodeMap = getCurveSkinNodeMap(sd);
  const na = nodeMap.get(seg.a);
  const nb = nodeMap.get(seg.b);
  if (!na || !nb) return null;

  const steps = Math.max(8, Math.min(64, frameCount));
  const worldPts: Vec3[] = [];
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const localP = cubicBezier(na.pos, seg.handleOutA, seg.handleInB, nb.pos, t);
    worldPts.push(curveLocalToWorld(localP, skinObj));
  }

  let totalLen = 0;
  const cumDist: number[] = [0];
  for (let i = 1; i <= steps; i++) {
    totalLen += vDist(worldPts[i - 1], worldPts[i]);
    cumDist.push(totalLen);
  }
  totalLen = Math.max(1e-4, totalLen);

  // Build rotation-minimizing (parallel transport) frames
  const frames: CurveSkinWorldFrame[] = [];
  let prevTan: Vec3 = [0, 1, 0];
  let prevX: Vec3 = [1, 0, 0];

  for (let i = 0; i <= steps; i++) {
    const pPrev = worldPts[Math.max(0, i - 1)];
    const pNext = worldPts[Math.min(steps, i + 1)];
    const d = vSub(pNext, pPrev);
    const tangent = vLen(d) > 1e-6 ? vNorm(d) : prevTan;

    let axisX: Vec3;
    if (i === 0) {
      const upRef: Vec3 = Math.abs(tangent[1]) > 0.92 ? [0, 0, 1] : [0, 1, 0];
      axisX = vNorm(vCross(upRef, tangent));
    } else {
      // Project previous X perpendicular to new tangent (parallel transport)
      const dot = vDot(prevX, tangent);
      const proj = vSub(prevX, vScale(tangent, dot));
      if (vLen(proj) > 1e-5) {
        axisX = vNorm(proj);
      } else {
        const upRef: Vec3 = Math.abs(tangent[1]) > 0.92 ? [0, 0, 1] : [0, 1, 0];
        axisX = vNorm(vCross(upRef, tangent));
      }
    }
    const axisZ = vNorm(vCross(tangent, axisX));
    prevTan = tangent;
    prevX = axisX;

    frames.push({
      pos: worldPts[i],
      tangent,
      axisX,
      axisZ,
      t: cumDist[i] / totalLen,
      arcDist: cumDist[i],
    });
  }

  // Midpoint rigid bone frame uses chord direction from start to end so rigid skin acts like a true bone!
  const pStart = worldPts[0];
  const pEnd = worldPts[worldPts.length - 1];
  const mid = vLerp(pStart, pEnd, 0.5);
  const chord = vSub(pEnd, pStart);
  const axisY = vLen(chord) > 1e-6 ? vNorm(chord) : frames[Math.floor(frames.length / 2)].tangent;
  const upRef: Vec3 = Math.abs(axisY[1]) > 0.92 ? [0, 0, 1] : [0, 1, 0];
  const axisX = vNorm(vCross(upRef, axisY));
  const axisZ = vNorm(vCross(axisY, axisX));

  const s = skinObj.scale ?? [1, 1, 1];
  const avgScale = Math.max(0.05, (Math.abs(s[0]) + Math.abs(s[1]) + Math.abs(s[2])) / 3);
  const radiusA = Math.max(0.03, (na.radius ?? 0.13) * avgScale);
  const radiusB = Math.max(0.03, (nb.radius ?? 0.13) * avgScale);
  const avgRadius = (radiusA + radiusB) * 0.5;

  return { mid, axisX, axisY, axisZ, length: totalLen, radiusA, radiusB, avgRadius, frames };
}

/**
 * Rigid bone-follow mapping from normalized baseMesh (+Y ∈ [-0.5, +0.5], X/Z radius-relative)
 * onto the current world-space segment frame (moves, rotates, and scales with the line).
 */
export function applyCurveSkinRigidFollow(
  baseMesh: MeshData,
  segData: CurveSkinSegmentWorldData
): { mesh: MeshData; origin: Vec3 } {
  const safeLen = Math.max(0.08, segData.length * 1.04);
  const mesh = cloneMeshData(baseMesh);
  mesh.vertices = mesh.vertices.map((v) => {
    const t = Math.max(0, Math.min(1, v.pos[1] + 0.5));
    const r = segData.radiusA + (segData.radiusB - segData.radiusA) * t;
    const lx = v.pos[0] * r;
    const ly = v.pos[1] * safeLen;
    const lz = v.pos[2] * r;
    return {
      ...v,
      pos: [
        segData.mid[0] + segData.axisX[0] * lx + segData.axisY[0] * ly + segData.axisZ[0] * lz,
        segData.mid[1] + segData.axisX[1] * lx + segData.axisY[1] * ly + segData.axisZ[1] * lz,
        segData.mid[2] + segData.axisX[2] * lx + segData.axisY[2] * ly + segData.axisZ[2] * lz,
      ],
    };
  });
  return { mesh, origin: [segData.mid[0], segData.mid[1], segData.mid[2]] };
}

/** Sample interpolated parallel-transport frame at normalized arc-length parameter t ∈ [0, 1]. */
function sampleFrameAtT(frames: CurveSkinWorldFrame[], t: number): {
  pos: Vec3;
  axisX: Vec3;
  axisZ: Vec3;
} {
  const u = Math.max(0, Math.min(1, t));
  let lo = 0;
  let hi = frames.length - 1;
  while (lo + 1 < hi) {
    const mid = (lo + hi) >> 1;
    if (frames[mid].t <= u) lo = mid;
    else hi = mid;
  }
  const f0 = frames[lo];
  const f1 = frames[hi];
  const span = f1.t - f0.t;
  const alpha = span > 1e-6 ? Math.max(0, Math.min(1, (u - f0.t) / span)) : 0;
  return {
    pos: vLerp(f0.pos, f1.pos, alpha),
    axisX: vNorm(vLerp(f0.axisX, f1.axisX, alpha)),
    axisZ: vNorm(vLerp(f0.axisZ, f1.axisZ, alpha)),
  };
}

/**
 * Non-destructive modifier: bends an already rigid-aligned (and optionally heavily subdivided!)
 * child mesh smoothly along its parent curveSkin Bezier segment using parallel-transport frames.
 */
export function applyCurveSkinBendModifier(
  mesh: MeshData,
  skinObj: SceneObject,
  binding: CurveSkinBinding
): MeshData {
  const segData = getCurveSkinSegmentWorldData(skinObj, binding.segmentId, 32);
  if (!segData || segData.frames.length < 2) return mesh;

  const safeLen = Math.max(0.08, segData.length * 1.04);
  const out = cloneMeshData(mesh);
  out.vertices = out.vertices.map((v) => {
    const rel = vSub(v.pos, segData.mid);
    // Project rigid world vertex back into segment-local coordinates
    const lx = vDot(rel, segData.axisX);
    const ly = vDot(rel, segData.axisY);
    const lz = vDot(rel, segData.axisZ);
    const t = Math.max(0, Math.min(1, ly / safeLen + 0.5));
    const frame = sampleFrameAtT(segData.frames, t);
    return {
      ...v,
      pos: [
        frame.pos[0] + frame.axisX[0] * lx + frame.axisZ[0] * lz,
        frame.pos[1] + frame.axisX[1] * lx + frame.axisZ[1] * lz,
        frame.pos[2] + frame.axisX[2] * lx + frame.axisZ[2] * lz,
      ],
    };
  });
  return out;
}

export interface CurveSkinBridgeNeighbors {
  endA?: { segment: CurveSkinSegment; object: SceneObject };
  endB?: { segment: CurveSkinSegment; object: SceneObject };
}

/** Updates a segment's mode ('mesh' | 'bridge'). */
export function setCurveSkinSegmentMode(
  data: CurveSkinData,
  segId: string,
  lineMode: CurveSkinLineMode
): CurveSkinData {
  const next = cloneCurveSkinData(data);
  const seg = next.segments.find((s) => s.id === segId);
  if (seg) {
    seg.lineMode = lineMode;
    if (lineMode === 'bridge' && seg.bridgeLoopCuts === undefined) {
      seg.bridgeLoopCuts = 2;
    }
  }
  return next;
}

/** Updates a bridge segment's intermediate loop cut count (clamped to [0, 12]). */
export function setCurveSkinBridgeLoopCuts(
  data: CurveSkinData,
  segId: string,
  loopCuts: number
): CurveSkinData {
  const safeCuts = Math.max(0, Math.min(12, Math.round(loopCuts)));
  const next = cloneCurveSkinData(data);
  const seg = next.segments.find((s) => s.id === segId);
  if (seg) {
    seg.bridgeLoopCuts = safeCuts;
  }
  return next;
}

/** Finds the non-bridge bound mesh child objects attached to segments sharing node A and node B. */
export function findCurveSkinBridgeNeighbors(
  objects: SceneObject[],
  skinObj: SceneObject,
  segId: string
): CurveSkinBridgeNeighbors {
  const sd = skinObj.curveSkinData;
  if (!sd) return {};
  const seg = sd.segments.find((s) => s.id === segId);
  if (!seg) return {};

  const pickForNode = (nodeId: string, excludeObjId?: string) => {
    const incident = getCurveSkinIncidentSegments(sd, nodeId);
    for (const item of incident) {
      if (item.segment.id === segId) continue;
      if (item.segment.lineMode === 'bridge') continue;
      const boundObj =
        objects.find(
          (o) =>
            o.curveSkinBinding?.curveSkinId === skinObj.id &&
            o.curveSkinBinding.segmentId === item.segment.id &&
            !o.curveSkinBinding.isBridge &&
            o.mesh.faces.length > 0
        ) ??
        (item.segment.attachedObjectId
          ? objects.find(
              (o) =>
                o.id === item.segment.attachedObjectId &&
                !o.curveSkinBinding?.isBridge &&
                o.mesh.faces.length > 0
            )
          : undefined);
      if (boundObj && boundObj.id !== excludeObjId) {
        return { segment: item.segment, object: boundObj };
      }
    }
    return undefined;
  };

  const endA = pickForNode(seg.a);
  const endB = pickForNode(seg.b, endA?.object.id);
  return { endA, endB };
}

function computeMeshCenter(mesh: MeshData): Vec3 {
  if (mesh.vertices.length === 0) return [0, 0, 0];
  let sx = 0, sy = 0, sz = 0;
  for (const v of mesh.vertices) {
    sx += v.pos[0];
    sy += v.pos[1];
    sz += v.pos[2];
  }
  const n = mesh.vertices.length;
  return [sx / n, sy / n, sz / n];
}

function computeFaceCentroidAndNormal(
  mesh: MeshData,
  vertMap: Map<number, Vec3>,
  face: MeshFace
): { centroid: Vec3; normal: Vec3; points: Vec3[] } | null {
  const pts: Vec3[] = [];
  let sx = 0, sy = 0, sz = 0;
  for (const vid of face.vertIds) {
    const p = vertMap.get(vid);
    if (!p) return null;
    pts.push(p);
    sx += p[0];
    sy += p[1];
    sz += p[2];
  }
  if (pts.length < 3) return null;
  const centroid: Vec3 = [sx / pts.length, sy / pts.length, sz / pts.length];
  // Newell's method for robust polygon normal
  let nx = 0, ny = 0, nz = 0;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % pts.length];
    nx += (a[1] - b[1]) * (a[2] + b[2]);
    ny += (a[2] - b[2]) * (a[0] + b[0]);
    nz += (a[0] - b[0]) * (a[1] + b[1]);
  }
  const nLen = Math.hypot(nx, ny, nz);
  if (nLen < 1e-8) return null;
  return { centroid, normal: [nx / nLen, ny / nLen, nz / nLen], points: pts };
}

function computePolygonNormal(pts: Vec3[]): Vec3 {
  let nx = 0, ny = 0, nz = 0;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % pts.length];
    nx += (a[1] - b[1]) * (a[2] + b[2]);
    ny += (a[2] - b[2]) * (a[0] + b[0]);
    nz += (a[0] - b[0]) * (a[1] + b[1]);
  }
  const l = Math.hypot(nx, ny, nz);
  return l > 1e-8 ? [nx / l, ny / l, nz / l] : [0, 1, 0];
}

function resampleClosedLoop(pts: Vec3[], targetCount: number): Vec3[] {
  if (pts.length === targetCount) return pts.map((p) => [p[0], p[1], p[2]] as Vec3);
  const cum: number[] = [0];
  let total = 0;
  for (let i = 0; i < pts.length; i++) {
    const d = vDist(pts[i], pts[(i + 1) % pts.length]);
    total += d;
    cum.push(total);
  }
  if (total < 1e-6) {
    return Array.from({ length: targetCount }, () => [pts[0][0], pts[0][1], pts[0][2]] as Vec3);
  }
  const out: Vec3[] = [];
  for (let k = 0; k < targetCount; k++) {
    const targetDist = (k / targetCount) * total;
    let edge = 0;
    while (edge < pts.length - 1 && cum[edge + 1] < targetDist) edge += 1;
    const d0 = cum[edge];
    const d1 = cum[edge + 1];
    const alpha = d1 - d0 > 1e-7 ? (targetDist - d0) / (d1 - d0) : 0;
    out.push(vLerp(pts[edge], pts[(edge + 1) % pts.length], alpha));
  }
  return out;
}

function pickBridgeCapFace(
  mesh: MeshData,
  jointPos: Vec3,
  targetTowardBridge: Vec3,
  scaleRef: number
): { faceId: number; centroid: Vec3; points: Vec3[] } | null {
  if (mesh.faces.length === 0) return null;
  const vertMap = new Map<number, Vec3>();
  for (const v of mesh.vertices) vertMap.set(v.id, v.pos);
  const center = computeMeshCenter(mesh);
  const rawDir = vSub(targetTowardBridge, center);
  const outDir = vLen(rawDir) > 1e-5 ? vNorm(rawDir) : [0, 1, 0] as Vec3;
  const safeScale = Math.max(0.2, scaleRef);

  let bestFacing: { faceId: number; centroid: Vec3; points: Vec3[]; score: number } | null = null;
  let bestAny: { faceId: number; centroid: Vec3; points: Vec3[]; align: number } | null = null;

  for (const face of mesh.faces) {
    const info = computeFaceCentroidAndNormal(mesh, vertMap, face);
    if (!info) continue;
    let normal = info.normal;
    // Ensure outward normal even if source mesh has inverted winding
    if (vDot(normal, vSub(info.centroid, center)) < 0) {
      normal = vScale(normal, -1);
    }
    const align = vDot(normal, outDir);
    if (!bestAny || align > bestAny.align) {
      bestAny = { faceId: face.id, centroid: info.centroid, points: info.points, align };
    }
    if (align > 0.1) {
      const dist = vDist(info.centroid, jointPos);
      const score = align * 1.8 - dist / safeScale;
      if (!bestFacing || score > bestFacing.score) {
        bestFacing = { faceId: face.id, centroid: info.centroid, points: info.points, score };
      }
    }
  }
  if (bestFacing) {
    return { faceId: bestFacing.faceId, centroid: bestFacing.centroid, points: bestFacing.points };
  }
  return bestAny
    ? { faceId: bestAny.faceId, centroid: bestAny.centroid, points: bestAny.points }
    : null;
}

export interface CurveSkinBridgeBuildResult {
  mesh: MeshData;
  origin: Vec3;
  removedFaceIdA: number;
  removedFaceIdB: number;
}

/**
 * Generates a procedural quad bridge mesh connecting the facing end caps of `objA` and `objB`
 * along `segData` with `loopCuts` intermediate rings. Returns the bridge mesh plus the face IDs
 * to remove from both endpoint meshes.
 */
export function buildCurveSkinBridgeGeometry(
  meshA: MeshData,
  meshB: MeshData,
  segData: CurveSkinSegmentWorldData,
  loopCuts = 2
): CurveSkinBridgeBuildResult | null {
  const safeCuts = Math.max(0, Math.min(12, Math.round(loopCuts)));
  const frames = segData.frames;
  if (frames.length < 2) return null;
  const pStart = frames[0].pos;
  const pEnd = frames[frames.length - 1].pos;
  const scaleRef = segData.length * 0.6 + segData.avgRadius * 1.5;

  const capA = pickBridgeCapFace(meshA, pStart, segData.mid, scaleRef);
  const capB = pickBridgeCapFace(meshB, pEnd, segData.mid, scaleRef);
  if (!capA || !capB) return null;

  const bridgeAxisRaw = vSub(capB.centroid, capA.centroid);
  const bridgeAxis = vLen(bridgeAxisRaw) > 1e-5 ? vNorm(bridgeAxisRaw) : segData.axisY;

  let loopA = capA.points.map((p) => [p[0], p[1], p[2]] as Vec3);
  let loopB = capB.points.map((p) => [p[0], p[1], p[2]] as Vec3);
  if (vDot(computePolygonNormal(loopA), bridgeAxis) < 0) loopA.reverse();
  if (vDot(computePolygonNormal(loopB), bridgeAxis) < 0) loopB.reverse();

  const N = Math.max(loopA.length, loopB.length, 4);
  if (loopA.length !== N) loopA = resampleClosedLoop(loopA, N);
  if (loopB.length !== N) loopB = resampleClosedLoop(loopB, N);

  // Choose cyclic shift on loopB that minimizes total squared twist distance
  let bestShift = 0;
  let bestCost = Infinity;
  for (let shift = 0; shift < N; shift++) {
    let cost = 0;
    for (let i = 0; i < N; i++) {
      const a = loopA[i];
      const b = loopB[(i + shift) % N];
      const dx = a[0] - b[0];
      const dy = a[1] - b[1];
      const dz = a[2] - b[2];
      cost += dx * dx + dy * dy + dz * dz;
    }
    if (cost < bestCost) {
      bestCost = cost;
      bestShift = shift;
    }
  }
  if (bestShift !== 0) {
    loopB = loopB.map((_, i) => loopB[(i + bestShift) % N]);
  }

  const ringCount = safeCuts + 2;
  const vertices: MeshVertex[] = [];
  const faces: MeshFace[] = [];
  let nextVertId = 1;
  let nextFaceId = 1;

  const ringIds: number[][] = [];
  const ringCenters: Vec3[] = [];
  const ringPoints: Vec3[][] = [];

  for (let r = 0; r < ringCount; r++) {
    const u = r / (ringCount - 1);
    const curvePos = sampleFrameAtT(frames, u).pos;
    const chordPos = vLerp(pStart, pEnd, u);
    const delta = r === 0 || r === ringCount - 1 ? ([0, 0, 0] as Vec3) : vSub(curvePos, chordPos);

    const ids: number[] = [];
    const pts: Vec3[] = [];
    let cx = 0, cy = 0, cz = 0;
    for (let i = 0; i < N; i++) {
      const baseP = vLerp(loopA[i], loopB[i], u);
      const p: Vec3 = [baseP[0] + delta[0], baseP[1] + delta[1], baseP[2] + delta[2]];
      const vid = nextVertId++;
      vertices.push({ id: vid, pos: p });
      ids.push(vid);
      pts.push(p);
      cx += p[0];
      cy += p[1];
      cz += p[2];
    }
    ringIds.push(ids);
    ringPoints.push(pts);
    ringCenters.push([cx / N, cy / N, cz / N]);
  }

  for (let r = 0; r < ringCount - 1; r++) {
    const cMid = vLerp(ringCenters[r], ringCenters[r + 1], 0.5);
    for (let i = 0; i < N; i++) {
      const j = (i + 1) % N;
      const p00 = ringPoints[r][i];
      const p01 = ringPoints[r][j];
      const p10 = ringPoints[r + 1][i];
      const p11 = ringPoints[r + 1][j];
      const fCenter: Vec3 = [
        (p00[0] + p01[0] + p10[0] + p11[0]) * 0.25,
        (p00[1] + p01[1] + p10[1] + p11[1]) * 0.25,
        (p00[2] + p01[2] + p10[2] + p11[2]) * 0.25,
      ];
      const radial = vSub(fCenter, cMid);
      const e1 = vSub(p01, p00);
      const e2 = vSub(p10, p00);
      const nrm = vCross(e1, e2);
      const vertIds =
        vDot(nrm, radial) >= 0
          ? [ringIds[r][i], ringIds[r][j], ringIds[r + 1][j], ringIds[r + 1][i]]
          : [ringIds[r][i], ringIds[r + 1][i], ringIds[r + 1][j], ringIds[r][j]];
      faces.push({ id: nextFaceId++, vertIds });
    }
  }

  return {
    mesh: { vertices, faces, nextVertId, nextFaceId },
    origin: vLerp(capA.centroid, capB.centroid, 0.5),
    removedFaceIdA: capA.faceId,
    removedFaceIdB: capB.faceId,
  };
}

export interface SyncCurveSkinOptions {
  /** Optional factory to materialize newly valid bridge child objects when switching a line to Bridge mode. */
  createBridgeObject?: (input: {
    name: string;
    mesh: MeshData;
    origin: Vec3;
    parentId: string;
    curveSkinBinding: CurveSkinBinding;
  }) => SceneObject;
}

/**
 * Two-pass non-destructive sync for all internal child meshes bound to `curveSkinId`:
 * 1. Rebuilds all regular 'mesh' bound children cleanly from `binding.baseMesh` (restoring faces).
 * 2. Evaluates all 'bridge' segments, generates/updates procedural bridge geometry, and accumulates
 *    facing end-cap face removals on both connected neighbor meshes.
 * 3. Applies the accumulated cap-face removals cleanly without modifying `baseMesh`.
 */
export function syncCurveSkinBoundMeshes(
  objects: SceneObject[],
  curveSkinId: string,
  options?: SyncCurveSkinOptions
): SceneObject[] {
  const skinObj = objects.find((o) => o.id === curveSkinId);
  if (!skinObj || !skinObj.curveSkinData) return objects;
  const sd = skinObj.curveSkinData;

  let changed = false;
  const segCache = new Map<string, CurveSkinSegmentWorldData | null>();
  const getSegData = (segId: string) => {
    if (!segCache.has(segId)) {
      segCache.set(segId, getCurveSkinSegmentWorldData(skinObj, segId, 28));
    }
    return segCache.get(segId) ?? null;
  };

  // Pass 1: Rebuild all regular non-bridge bound meshes cleanly from baseMesh
  let working = objects.map((obj) => {
    const binding = obj.curveSkinBinding;
    if (!binding || binding.curveSkinId !== curveSkinId || binding.isBridge) return obj;
    const segData = getSegData(binding.segmentId);
    if (!segData) return obj;
    const { mesh, origin } = applyCurveSkinRigidFollow(binding.baseMesh, segData);
    changed = true;
    const nextBinding = binding.removedCapFaceIds?.length
      ? { ...binding, removedCapFaceIds: undefined }
      : binding;
    return { ...obj, mesh, origin, curveSkinBinding: nextBinding };
  });

  // Pass 2: Generate/update procedural bridge segments & record cap faces to remove
  const removedFacesByObj = new Map<string, Set<number>>();
  const markRemoved = (objId: string, faceId: number) => {
    let set = removedFacesByObj.get(objId);
    if (!set) {
      set = new Set<number>();
      removedFacesByObj.set(objId, set);
    }
    set.add(faceId);
  };

  const bridgeSegmentUpdates = new Map<string, string | undefined>();
  const appendedObjects: SceneObject[] = [];
  const staleBridgeObjIds = new Set<string>();

  for (const obj of working) {
    const b = obj.curveSkinBinding;
    if (!b || b.curveSkinId !== curveSkinId || !b.isBridge) continue;
    const ownerSeg = sd.segments.find((s) => s.id === b.segmentId);
    if (!ownerSeg || ownerSeg.lineMode !== 'bridge') {
      staleBridgeObjIds.add(obj.id);
      if (ownerSeg) bridgeSegmentUpdates.set(ownerSeg.id, undefined);
      changed = true;
    }
  }

  for (const seg of sd.segments) {
    if (seg.lineMode !== 'bridge') continue;
    const existingBridgeIdx = working.findIndex(
      (o) =>
        o.curveSkinBinding?.curveSkinId === curveSkinId &&
        o.curveSkinBinding.segmentId === seg.id &&
        o.curveSkinBinding.isBridge
    );
    const { endA, endB } = findCurveSkinBridgeNeighbors(working, skinObj, seg.id);
    const segData = getSegData(seg.id);
    const loopCuts = Math.max(0, Math.min(12, Math.round(seg.bridgeLoopCuts ?? 2)));

    if (!endA || !endB || !segData) {
      if (existingBridgeIdx >= 0) {
        staleBridgeObjIds.add(working[existingBridgeIdx].id);
        bridgeSegmentUpdates.set(seg.id, undefined);
        changed = true;
      }
      continue;
    }

    const built = buildCurveSkinBridgeGeometry(
      endA.object.mesh,
      endB.object.mesh,
      segData,
      loopCuts
    );
    if (!built) {
      if (existingBridgeIdx >= 0) {
        staleBridgeObjIds.add(working[existingBridgeIdx].id);
        bridgeSegmentUpdates.set(seg.id, undefined);
        changed = true;
      }
      continue;
    }

    markRemoved(endA.object.id, built.removedFaceIdA);
    markRemoved(endB.object.id, built.removedFaceIdB);

    const nextBinding: CurveSkinBinding = {
      curveSkinId,
      segmentId: seg.id,
      baseMesh: cloneMeshData(built.mesh),
      restLength: segData.length,
      restRadius: segData.avgRadius,
      bendToCurve: false,
      isBridge: true,
      bridgeLoopCuts: loopCuts,
      bridgeSourceSegmentIds: [endA.segment.id, endB.segment.id],
    };

    if (existingBridgeIdx >= 0) {
      const prevBridge = working[existingBridgeIdx];
      working[existingBridgeIdx] = {
        ...prevBridge,
        mesh: built.mesh,
        origin: built.origin,
        curveSkinBinding: nextBinding,
      };
      bridgeSegmentUpdates.set(seg.id, prevBridge.id);
      changed = true;
    } else if (options?.createBridgeObject) {
      const created = options.createBridgeObject({
        name: 'Bridge Skin',
        mesh: built.mesh,
        origin: built.origin,
        parentId: curveSkinId,
        curveSkinBinding: nextBinding,
      });
      appendedObjects.push(created);
      bridgeSegmentUpdates.set(seg.id, created.id);
      changed = true;
    }
  }

  // Pass 3: Apply non-destructive cap face removals on both ends of every valid bridge
  if (removedFacesByObj.size > 0) {
    working = working.map((obj) => {
      const removeSet = removedFacesByObj.get(obj.id);
      if (!removeSet || removeSet.size === 0) return obj;
      const nextFaces = obj.mesh.faces.filter((f) => !removeSet.has(f.id));
      changed = true;
      return {
        ...obj,
        mesh: { ...obj.mesh, faces: nextFaces },
        ...(obj.curveSkinBinding
          ? {
              curveSkinBinding: {
                ...obj.curveSkinBinding,
                removedCapFaceIds: Array.from(removeSet),
              },
            }
          : {}),
      };
    });
  }

  if (staleBridgeObjIds.size > 0) {
    working = working.filter((o) => !staleBridgeObjIds.has(o.id));
  }

  if (bridgeSegmentUpdates.size > 0) {
    working = working.map((o) => {
      if (o.id !== curveSkinId || !o.curveSkinData) return o;
      let segChanged = false;
      const nextSegs = o.curveSkinData.segments.map((s) => {
        if (!bridgeSegmentUpdates.has(s.id)) return s;
        const nextAttached = bridgeSegmentUpdates.get(s.id);
        if (s.attachedObjectId === nextAttached) return s;
        segChanged = true;
        return { ...s, attachedObjectId: nextAttached };
      });
      if (!segChanged) return o;
      changed = true;
      return { ...o, curveSkinData: { ...o.curveSkinData, segments: nextSegs } };
    });
  }

  if (appendedObjects.length > 0) {
    working = [...working, ...appendedObjects];
  }

  return changed ? working : objects;
}
