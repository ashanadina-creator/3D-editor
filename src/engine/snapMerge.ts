import {
  AutoMergeSettings,
  EdgeGroup,
  EdgeKey,
  MeshData,
  MeshFace,
  SceneObject,
  SnapSettings,
  SnapTargetMode,
  Vec3,
  VertexGroup,
} from './types';
import { getEdgeMap, purgeOrphanVertices } from './meshOps';
import { makeEdgeKey } from './primitives';

export const DEFAULT_SNAP_SETTINGS: SnapSettings = {
  enabled: false,
  target: 'vertex',
  incrementStep: 0.25,
  absoluteGridSnap: false,
  rotateStepDeg: 15,
  scaleStep: 0.1,
  affectMove: true,
  affectRotate: true,
  affectScale: true,
  radiusPx: 56,
  includeSelf: true,
};

export const DEFAULT_AUTO_MERGE_SETTINGS: AutoMergeSettings = {
  enabled: false,
  threshold: 0.05,
  preferStationary: true,
};

export type QuatTuple = [number, number, number, number]; // [x, y, z, w]

export interface SnapCandidateHit {
  point: Vec3;
  kind: SnapTargetMode;
  objectId: string;
  distPx: number;
  screenX: number;
  screenY: number;
}

export interface MergeByDistanceOptions {
  /** Only consider merging vertices in this set (or merging them into neighbors). If omitted, all vertices participate. */
  onlyVertIds?: Set<number>;
  /** Vertices that moved during the latest transform. Used when preferStationary is true. */
  movedVertIds?: Set<number>;
  /** Locked vertices whose positions and IDs must be preserved over unlocked ones. */
  lockedVertIds?: Set<number>;
  /** Keep stationary vertex position when a moved vertex welds onto it. */
  preferStationary?: boolean;
  /** If true and neither vertex is locked/stationary, keep centroid position instead of the lower-ID vertex. */
  averageUnbiased?: boolean;
}

export interface MergeByDistanceResult {
  mesh: MeshData;
  mergedCount: number;
  removedFaceIds: Set<number>;
  idRemap: Map<number, number>;
}

/** Returns true if a TransformControls axis string permits changes on component 0=X, 1=Y, 2=Z. */
export function axisAllowsComponent(axis: string | null | undefined, comp: 0 | 1 | 2): boolean {
  if (!axis || axis === 'XYZ' || axis === 'E' || axis === 'XYZE') return true;
  const ch = comp === 0 ? 'X' : comp === 1 ? 'Y' : 'Z';
  return axis.includes(ch);
}

/** Rounds a scalar value to the nearest positive step increment. */
export function computeIncrementSnapValue(value: number, step: number): number {
  const safeStep = Number.isFinite(step) && step > 1e-6 ? step : 0.25;
  return Math.round(value / safeStep) * safeStep;
}

/** Computes snapped translation position for Increment/Grid mode respecting axis lock. */
export function computeSnappedPositionIncrement(
  startPos: Vec3,
  currentPos: Vec3,
  step: number,
  axis: string | null | undefined,
  absoluteGrid: boolean
): Vec3 {
  const out: Vec3 = [currentPos[0], currentPos[1], currentPos[2]];
  for (let i = 0; i < 3; i++) {
    const c = i as 0 | 1 | 2;
    if (!axisAllowsComponent(axis, c)) continue;
    if (absoluteGrid) {
      out[c] = computeIncrementSnapValue(currentPos[c], step);
    } else {
      out[c] = startPos[c] + computeIncrementSnapValue(currentPos[c] - startPos[c], step);
    }
  }
  return out;
}

/** Applies a geometry snap target point onto currentPos while obeying active gizmo axis locks. */
export function applyAxisLockedSnapPoint(
  currentPos: Vec3,
  targetPoint: Vec3,
  axis: string | null | undefined
): Vec3 {
  return [
    axisAllowsComponent(axis, 0) ? targetPoint[0] : currentPos[0],
    axisAllowsComponent(axis, 1) ? targetPoint[1] : currentPos[1],
    axisAllowsComponent(axis, 2) ? targetPoint[2] : currentPos[2],
  ];
}

function quatNormalize(q: QuatTuple): QuatTuple {
  const len = Math.hypot(q[0], q[1], q[2], q[3]);
  if (len < 1e-12) return [0, 0, 0, 1];
  return [q[0] / len, q[1] / len, q[2] / len, q[3] / len];
}

function quatMultiply(a: QuatTuple, b: QuatTuple): QuatTuple {
  return [
    a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1],
    a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
    a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3],
    a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2],
  ];
}

function quatFromAxisAngle(axis: Vec3, angleRad: number): QuatTuple {
  const half = angleRad * 0.5;
  const s = Math.sin(half);
  const len = Math.hypot(axis[0], axis[1], axis[2]) || 1;
  return [(axis[0] / len) * s, (axis[1] / len) * s, (axis[2] / len) * s, Math.cos(half)];
}

/**
 * Quantizes a drag delta rotation to multiples of `stepDeg` around the delta quaternion's axis.
 * Returns the snapped world quaternion and the snapped signed angle in degrees.
 */
export function quantizeDeltaRotation(
  startQuat: QuatTuple,
  startQuatInv: QuatTuple,
  currentQuat: QuatTuple,
  stepDeg: number
): { quat: QuatTuple; angleDeg: number } {
  const safeStep = Number.isFinite(stepDeg) && stepDeg > 0.01 ? stepDeg : 15;
  const delta = quatNormalize(quatMultiply(currentQuat, startQuatInv));
  const sinHalf = Math.hypot(delta[0], delta[1], delta[2]);
  if (sinHalf < 1e-6) {
    return { quat: [...startQuat] as QuatTuple, angleDeg: 0 };
  }
  const wClamped = Math.max(-1, Math.min(1, delta[3]));
  let angleRad = 2 * Math.atan2(sinHalf, wClamped);
  if (angleRad > Math.PI) angleRad -= Math.PI * 2;
  const rawDeg = (angleRad * 180) / Math.PI;
  const snappedDeg = Math.round(rawDeg / safeStep) * safeStep;
  const snappedRad = (snappedDeg * Math.PI) / 180;
  const axis: Vec3 = [delta[0] / sinHalf, delta[1] / sinHalf, delta[2] / sinHalf];
  const snappedDelta = quatFromAxisAngle(axis, snappedRad);
  const snappedQuat = quatNormalize(quatMultiply(snappedDelta, startQuat));
  return { quat: snappedQuat, angleDeg: snappedDeg };
}

/**
 * Quantizes scale factors relative to `startScale` to multiples of `step`, respecting active axis locks.
 */
export function quantizeScaleVec(
  currentScale: Vec3,
  axis: string | null | undefined,
  step: number
): Vec3 {
  const safeStep = Number.isFinite(step) && step > 1e-4 ? step : 0.1;
  const minMag = 0.01;
  const out: Vec3 = [currentScale[0], currentScale[1], currentScale[2]];
  for (let i = 0; i < 3; i++) {
    const c = i as 0 | 1 | 2;
    if (!axisAllowsComponent(axis, c)) continue;
    const raw = currentScale[c];
    const snapped = Math.round(raw / safeStep) * safeStep;
    const sign = raw < 0 ? -1 : 1;
    out[c] = Math.abs(snapped) < minMag ? sign * minMag : snapped;
  }
  return out;
}

/** Column-major 4x4 projection helper (matches Three.js Matrix4.elements). */
export function projectWorldToScreen(
  p: Vec3,
  viewProjElements: ArrayLike<number>,
  width: number,
  height: number
): { x: number; y: number; ndcZ: number; visible: boolean } {
  const m = viewProjElements;
  const x = m[0] * p[0] + m[4] * p[1] + m[8] * p[2] + m[12];
  const y = m[1] * p[0] + m[5] * p[1] + m[9] * p[2] + m[13];
  const z = m[2] * p[0] + m[6] * p[1] + m[10] * p[2] + m[14];
  const w = m[3] * p[0] + m[7] * p[1] + m[11] * p[2] + m[15];
  if (Math.abs(w) < 1e-6) return { x: 0, y: 0, ndcZ: 2, visible: false };
  const invW = 1 / w;
  const ndcX = x * invW;
  const ndcY = y * invW;
  const ndcZ = z * invW;
  const visible = ndcZ >= -1 && ndcZ <= 1 && w > 0;
  return {
    x: (ndcX * 0.5 + 0.5) * width,
    y: (-ndcY * 0.5 + 0.5) * height,
    ndcZ,
    visible,
  };
}

/** Returns closest point on segment AB to screen point (qx, qy), interpolating 3D point along t in [0,1]. */
function closestPointOnProjectedSegment(
  a: Vec3,
  b: Vec3,
  sa: { x: number; y: number },
  sb: { x: number; y: number },
  qx: number,
  qy: number
): { point: Vec3; screenX: number; screenY: number; distPx: number } {
  const dx = sb.x - sa.x;
  const dy = sb.y - sa.y;
  const lenSq = dx * dx + dy * dy;
  let t = 0;
  if (lenSq > 1e-6) {
    t = ((qx - sa.x) * dx + (qy - sa.y) * dy) / lenSq;
    t = Math.max(0, Math.min(1, t));
  }
  const sx = sa.x + dx * t;
  const sy = sa.y + dy * t;
  return {
    point: [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t],
    screenX: sx,
    screenY: sy,
    distPx: Math.hypot(qx - sx, qy - sy),
  };
}

/** Computes barycentric coordinates of a 2D point relative to projected triangle (p0,p1,p2). */
function pointInProjectedTriangle(
  px: number,
  py: number,
  p0: { x: number; y: number },
  p1: { x: number; y: number },
  p2: { x: number; y: number }
): { inside: boolean; u: number; v: number; w: number } {
  const v0x = p2.x - p0.x;
  const v0y = p2.y - p0.y;
  const v1x = p1.x - p0.x;
  const v1y = p1.y - p0.y;
  const v2x = px - p0.x;
  const v2y = py - p0.y;
  const denom = v0x * v1y - v1x * v0y;
  if (Math.abs(denom) < 1e-6) return { inside: false, u: 0, v: 0, w: 0 };
  const inv = 1 / denom;
  const w = (v2x * v1y - v1x * v2y) * inv;
  const v = (v0x * v2y - v2x * v0y) * inv;
  const u = 1 - v - w;
  return { inside: u >= 0 && v >= 0 && w >= 0, u, v, w };
}

export interface GeometrySnapSearchOptions {
  target: Exclude<SnapTargetMode, 'increment'>;
  queryScreenX: number;
  queryScreenY: number;
  viewProjElements: ArrayLike<number>;
  width: number;
  height: number;
  radiusPx: number;
  activeObjectId?: string | null;
  /** Vertices on the active object that are being dragged (never snap onto self). */
  excludeActiveVertIds?: Set<number>;
  /** Allow snapping to unselected elements of the active object in Edit Mode. */
  includeSelf: boolean;
  /** Optional world-space object transform ignore list (e.g. moving objects in Object Mode). */
  excludeObjectIds?: Set<string>;
}

/**
 * Finds the best geometry snap target (vertex / edge / edgeMid / face) across visible scene objects
 * within `radiusPx` of the screen-space query point.
 */
export function findBestGeometrySnapTarget(
  objects: SceneObject[],
  opts: GeometrySnapSearchOptions
): SnapCandidateHit | null {
  const maxDist = Math.max(12, opts.radiusPx);
  let best: SnapCandidateHit | null = null;
  let bestDepth = Infinity;

  const tryPick = (
    point: Vec3,
    objectId: string,
    screenX: number,
    screenY: number,
    ndcZ: number,
    distPx: number,
    preferDepth = false
  ) => {
    if (distPx > maxDist) return;
    if (!best) {
      best = { point, kind: opts.target, objectId, distPx, screenX, screenY };
      bestDepth = ndcZ;
      return;
    }
    if (preferDepth) {
      if (distPx < best.distPx - 1.5 || (Math.abs(distPx - best.distPx) <= 1.5 && ndcZ < bestDepth)) {
        best = { point, kind: opts.target, objectId, distPx, screenX, screenY };
        bestDepth = ndcZ;
      }
      return;
    }
    if (distPx < best.distPx - 0.5 || (Math.abs(distPx - best.distPx) <= 0.5 && ndcZ < bestDepth)) {
      best = { point, kind: opts.target, objectId, distPx, screenX, screenY };
      bestDepth = ndcZ;
    }
  };

  for (const obj of objects) {
    if (!obj.visible || obj.objectType === 'empty') continue;
    if (opts.excludeObjectIds?.has(obj.id)) continue;
    const isActive = obj.id === opts.activeObjectId;
    if (isActive && !opts.includeSelf) continue;

    const excludeVerts = isActive ? opts.excludeActiveVertIds : undefined;
    const mesh = obj.mesh;
    if (!mesh || mesh.vertices.length === 0) continue;

    const projCache = new Map<number, { x: number; y: number; ndcZ: number; visible: boolean }>();
    const posCache = new Map<number, Vec3>();
    for (const v of mesh.vertices) {
      posCache.set(v.id, v.pos);
      if (excludeVerts?.has(v.id)) continue;
      const pr = projectWorldToScreen(v.pos, opts.viewProjElements, opts.width, opts.height);
      if (pr.visible) projCache.set(v.id, pr);
    }

    if (opts.target === 'vertex') {
      for (const [vid, pr] of projCache.entries()) {
        const d = Math.hypot(opts.queryScreenX - pr.x, opts.queryScreenY - pr.y);
        if (d <= maxDist) {
          const p = posCache.get(vid)!;
          tryPick([p[0], p[1], p[2]], obj.id, pr.x, pr.y, pr.ndcZ, d);
        }
      }
      continue;
    }

    if (opts.target === 'edge' || opts.target === 'edgeMid') {
      const seenEdges = new Set<EdgeKey>();
      for (const f of mesh.faces) {
        const n = f.vertIds.length;
        for (let i = 0; i < n; i++) {
          const aId = f.vertIds[i];
          const bId = f.vertIds[(i + 1) % n];
          if (aId === bId) continue;
          const ek = makeEdgeKey(aId, bId);
          if (seenEdges.has(ek)) continue;
          seenEdges.add(ek);
          if (excludeVerts && (excludeVerts.has(aId) || excludeVerts.has(bId))) continue;
          const pa = posCache.get(aId);
          const pb = posCache.get(bId);
          const sa = projCache.get(aId);
          const sb = projCache.get(bId);
          if (!pa || !pb || !sa || !sb) continue;

          if (opts.target === 'edgeMid') {
            const mid: Vec3 = [
              (pa[0] + pb[0]) * 0.5,
              (pa[1] + pb[1]) * 0.5,
              (pa[2] + pb[2]) * 0.5,
            ];
            const sm = projectWorldToScreen(mid, opts.viewProjElements, opts.width, opts.height);
            if (!sm.visible) continue;
            const d = Math.hypot(opts.queryScreenX - sm.x, opts.queryScreenY - sm.y);
            tryPick(mid, obj.id, sm.x, sm.y, sm.ndcZ, d);
          } else {
            const hit = closestPointOnProjectedSegment(
              pa,
              pb,
              sa,
              sb,
              opts.queryScreenX,
              opts.queryScreenY
            );
            const ndcZ = (sa.ndcZ + sb.ndcZ) * 0.5;
            tryPick(hit.point, obj.id, hit.screenX, hit.screenY, ndcZ, hit.distPx);
          }
        }
      }
      continue;
    }

    if (opts.target === 'face') {
      for (const f of mesh.faces) {
        const n = f.vertIds.length;
        if (n < 3) continue;
        if (excludeVerts && f.vertIds.some((vid) => excludeVerts.has(vid))) continue;

        // Check projected triangle hits first (exact surface point under pointer/pivot)
        let hitFace = false;
        const v0Id = f.vertIds[0];
        const p0 = posCache.get(v0Id);
        const s0 = projCache.get(v0Id);
        if (p0 && s0) {
          for (let i = 1; i < n - 1; i++) {
            const v1Id = f.vertIds[i];
            const v2Id = f.vertIds[i + 1];
            const p1 = posCache.get(v1Id);
            const p2 = posCache.get(v2Id);
            const s1 = projCache.get(v1Id);
            const s2 = projCache.get(v2Id);
            if (!p1 || !p2 || !s1 || !s2) continue;
            const bary = pointInProjectedTriangle(opts.queryScreenX, opts.queryScreenY, s0, s1, s2);
            if (bary.inside) {
              const worldPt: Vec3 = [
                p0[0] * bary.u + p1[0] * bary.v + p2[0] * bary.w,
                p0[1] * bary.u + p1[1] * bary.v + p2[1] * bary.w,
                p0[2] * bary.u + p1[2] * bary.v + p2[2] * bary.w,
              ];
              const ndcZ = s0.ndcZ * bary.u + s1.ndcZ * bary.v + s2.ndcZ * bary.w;
              tryPick(worldPt, obj.id, opts.queryScreenX, opts.queryScreenY, ndcZ, 0, true);
              hitFace = true;
              break;
            }
          }
        }

        // Fallback: face centroid proximity
        if (!hitFace) {
          let cx = 0;
          let cy = 0;
          let cz = 0;
          let validCount = 0;
          for (const vid of f.vertIds) {
            const p = posCache.get(vid);
            if (!p) continue;
            cx += p[0];
            cy += p[1];
            cz += p[2];
            validCount++;
          }
          if (validCount < 3) continue;
          const centroid: Vec3 = [cx / validCount, cy / validCount, cz / validCount];
          const sc = projectWorldToScreen(centroid, opts.viewProjElements, opts.width, opts.height);
          if (!sc.visible) continue;
          const d = Math.hypot(opts.queryScreenX - sc.x, opts.queryScreenY - sc.y);
          tryPick(centroid, obj.id, sc.x, sc.y, sc.ndcZ, d, true);
        }
      }
    }
  }

  return best;
}

/** Finds vertices whose positions changed beyond epsilon between two meshes. */
export function detectMovedVertexIds(
  beforeMesh: MeshData,
  afterMesh: MeshData,
  eps = 1e-5
): Set<number> {
  const beforeMap = new Map<number, Vec3>();
  for (const v of beforeMesh.vertices) beforeMap.set(v.id, v.pos);
  const moved = new Set<number>();
  const epsSq = eps * eps;
  for (const v of afterMesh.vertices) {
    const prev = beforeMap.get(v.id);
    if (!prev) {
      moved.add(v.id);
      continue;
    }
    const dx = v.pos[0] - prev[0];
    const dy = v.pos[1] - prev[1];
    const dz = v.pos[2] - prev[2];
    if (dx * dx + dy * dy + dz * dz > epsSq) {
      moved.add(v.id);
    }
  }
  return moved;
}

/**
 * Merges vertices within `threshold` distance using spatial hashing + Union-Find.
 * Preserves UVs per surviving face corner, removes degenerate/duplicate faces,
 * updates Shape Keys, and purges orphan vertices.
 */
export function mergeVerticesByDistance(
  mesh: MeshData,
  threshold: number,
  options: MergeByDistanceOptions = {}
): MergeByDistanceResult {
  const safeThreshold = Number.isFinite(threshold) ? Math.max(0, threshold) : 0;
  if (safeThreshold <= 1e-7 || mesh.vertices.length < 2) {
    return {
      mesh,
      mergedCount: 0,
      removedFaceIds: new Set(),
      idRemap: new Map(mesh.vertices.map((v) => [v.id, v.id])),
    };
  }

  const thSq = safeThreshold * safeThreshold;
  const cellSize = Math.max(safeThreshold, 1e-4);
  const onlySet = options.onlyVertIds;
  const movedSet = options.movedVertIds;
  const lockedSet = options.lockedVertIds;
  const preferStationary = options.preferStationary ?? true;
  const averageUnbiased = options.averageUnbiased ?? true;

  // Map vertices into spatial hash cells
  const grid = new Map<string, number[]>();
  const byId = new Map<number, { id: number; pos: Vec3 }>();
  const parent = new Map<number, number>();
  const find = (x: number): number => {
    let r = x;
    while (parent.get(r) !== r) r = parent.get(r)!;
    let cur = x;
    while (cur !== r) {
      const next = parent.get(cur)!;
      parent.set(cur, r);
      cur = next;
    }
    return r;
  };
  const union = (a: number, b: number) => {
    const ra = find(a);
    const rb = find(b);
    if (ra === rb) return;
    if (ra < rb) parent.set(rb, ra);
    else parent.set(ra, rb);
  };

  const cellKey = (ix: number, iy: number, iz: number) => `${ix},${iy},${iz}`;

  for (const v of mesh.vertices) {
    parent.set(v.id, v.id);
    byId.set(v.id, { id: v.id, pos: v.pos });
    const ix = Math.floor(v.pos[0] / cellSize);
    const iy = Math.floor(v.pos[1] / cellSize);
    const iz = Math.floor(v.pos[2] / cellSize);
    const key = cellKey(ix, iy, iz);
    let bucket = grid.get(key);
    if (!bucket) {
      bucket = [];
      grid.set(key, bucket);
    }
    bucket.push(v.id);
  }

  for (const v of mesh.vertices) {
    const ix = Math.floor(v.pos[0] / cellSize);
    const iy = Math.floor(v.pos[1] / cellSize);
    const iz = Math.floor(v.pos[2] / cellSize);
    const vInOnly = !onlySet || onlySet.has(v.id);

    for (let dx = -1; dx <= 1; dx++) {
      for (let dy = -1; dy <= 1; dy++) {
        for (let dz = -1; dz <= 1; dz++) {
          const bucket = grid.get(cellKey(ix + dx, iy + dy, iz + dz));
          if (!bucket) continue;
          for (const otherId of bucket) {
            if (otherId <= v.id) continue;
            // Skip pairs where neither vertex belongs to onlyVertIds when scoped
            if (!vInOnly && (!onlySet || !onlySet.has(otherId))) continue;
            const other = byId.get(otherId)!;
            const ddx = v.pos[0] - other.pos[0];
            const ddy = v.pos[1] - other.pos[1];
            const ddz = v.pos[2] - other.pos[2];
            if (ddx * ddx + ddy * ddy + ddz * ddz <= thSq) {
              union(v.id, otherId);
            }
          }
        }
      }
    }
  }

  // Group into clusters
  const clusters = new Map<number, number[]>();
  for (const v of mesh.vertices) {
    const root = find(v.id);
    let list = clusters.get(root);
    if (!list) {
      list = [];
      clusters.set(root, list);
    }
    list.push(v.id);
  }

  const idRemap = new Map<number, number>();
  const survivorPos = new Map<number, Vec3>();
  let mergedCount = 0;

  for (const members of clusters.values()) {
    if (members.length === 1) {
      const id = members[0];
      idRemap.set(id, id);
      continue;
    }

    members.sort((a, b) => a - b);
    const lockedMembers = lockedSet ? members.filter((id) => lockedSet.has(id)) : [];
    const stationaryMembers =
      preferStationary && movedSet ? members.filter((id) => !movedSet.has(id)) : [];

    // Canonical surviving ID priority: locked -> stationary -> lowest ID
    const canonicalId =
      lockedMembers.length > 0
        ? lockedMembers[0]
        : stationaryMembers.length > 0
        ? stationaryMembers[0]
        : members[0];

    let targetPos: Vec3;
    if (lockedMembers.length > 0) {
      const p = byId.get(lockedMembers[0])!.pos;
      targetPos = [p[0], p[1], p[2]];
    } else if (stationaryMembers.length > 0) {
      if (stationaryMembers.length === 1) {
        const p = byId.get(stationaryMembers[0])!.pos;
        targetPos = [p[0], p[1], p[2]];
      } else {
        let sx = 0,
          sy = 0,
          sz = 0;
        for (const sid of stationaryMembers) {
          const p = byId.get(sid)!.pos;
          sx += p[0];
          sy += p[1];
          sz += p[2];
        }
        targetPos = [
          sx / stationaryMembers.length,
          sy / stationaryMembers.length,
          sz / stationaryMembers.length,
        ];
      }
    } else if (averageUnbiased) {
      let sx = 0,
        sy = 0,
        sz = 0;
      for (const id of members) {
        const p = byId.get(id)!.pos;
        sx += p[0];
        sy += p[1];
        sz += p[2];
      }
      targetPos = [sx / members.length, sy / members.length, sz / members.length];
    } else {
      const p = byId.get(canonicalId)!.pos;
      targetPos = [p[0], p[1], p[2]];
    }

    survivorPos.set(canonicalId, targetPos);
    for (const id of members) {
      idRemap.set(id, canonicalId);
    }
    mergedCount += members.length - 1;
  }

  if (mergedCount === 0) {
    return { mesh, mergedCount: 0, removedFaceIds: new Set(), idRemap };
  }

  const nextVertices = mesh.vertices
    .filter((v) => idRemap.get(v.id) === v.id)
    .map((v) => {
      const override = survivorPos.get(v.id);
      return override ? { ...v, pos: override } : { ...v, pos: [...v.pos] as Vec3 };
    });

  // Remap faces while keeping UV alignment per surviving corner
  const removedFaceIds = new Set<number>();
  const seenFaceSigs = new Set<string>();
  const nextFaces: MeshFace[] = [];

  for (const face of mesh.faces) {
    const newVertIds: number[] = [];
    const newUvs: [number, number][] | undefined = face.uvs ? [] : undefined;
    const n = face.vertIds.length;

    for (let i = 0; i < n; i++) {
      const mapped = idRemap.get(face.vertIds[i]) ?? face.vertIds[i];
      if (newVertIds.length > 0 && newVertIds[newVertIds.length - 1] === mapped) {
        continue; // Collapse consecutive duplicates along collapsed edge
      }
      newVertIds.push(mapped);
      if (newUvs && face.uvs && face.uvs[i]) {
        newUvs.push([face.uvs[i][0], face.uvs[i][1]]);
      }
    }

    // Check wrap-around duplicate (last === first)
    if (newVertIds.length > 1 && newVertIds[newVertIds.length - 1] === newVertIds[0]) {
      newVertIds.pop();
      newUvs?.pop();
    }

    // Check unique vertex count (>= 3 required for a valid face)
    const uniqueCount = new Set(newVertIds).size;
    if (newVertIds.length < 3 || uniqueCount < 3) {
      removedFaceIds.add(face.id);
      continue;
    }

    // Deduplicate identical faces produced when an entire bridge/strip collapses
    const sig = [...newVertIds].sort((a, b) => a - b).join(',');
    if (seenFaceSigs.has(sig)) {
      removedFaceIds.add(face.id);
      continue;
    }
    seenFaceSigs.add(sig);

    nextFaces.push({
      ...face,
      vertIds: newVertIds,
      ...(newUvs && newUvs.length === newVertIds.length ? { uvs: newUvs } : { uvs: undefined }),
    });
  }

  // Update shape keys so deleted vertex IDs are dropped cleanly
  const aliveSet = new Set(nextVertices.map((v) => v.id));
  const nextShapeKeys = mesh.shapeKeys?.map((key) => {
    const nextOffsets: Record<number, Vec3> = {};
    for (const [vidStr, off] of Object.entries(key.vertexOffsets)) {
      const vid = Number(vidStr);
      if (aliveSet.has(vid)) {
        nextOffsets[vid] = [off[0], off[1], off[2]];
      }
    }
    return { ...key, vertexOffsets: nextOffsets };
  });

  const mergedMeshRaw: MeshData = {
    ...mesh,
    vertices: nextVertices,
    faces: nextFaces,
    ...(nextShapeKeys ? { shapeKeys: nextShapeKeys } : {}),
  };

  const finalMesh = purgeOrphanVertices(mergedMeshRaw);
  return { mesh: finalMesh, mergedCount, removedFaceIds, idRemap };
}

/** Remaps active Edit Mode selection arrays after a vertex merge while keeping only valid alive elements. */
export function remapSelectionAfterMerge(
  selectedVerts: number[],
  selectedEdges: EdgeKey[],
  selectedFaces: number[],
  idRemap: Map<number, number>,
  removedFaceIds: Set<number>,
  nextMesh: MeshData
): { verts: number[]; edges: EdgeKey[]; faces: number[] } {
  const aliveVerts = new Set(nextMesh.vertices.map((v) => v.id));
  const aliveEdges = getEdgeMap(nextMesh);
  const aliveFaces = new Set(nextMesh.faces.map((f) => f.id));

  const nextVerts = Array.from(
    new Set(
      selectedVerts
        .map((id) => idRemap.get(id) ?? id)
        .filter((id) => aliveVerts.has(id))
    )
  );

  const nextEdges = Array.from(
    new Set(
      selectedEdges
        .map((k) => {
          const [aStr, bStr] = k.split(':');
          const a = idRemap.get(Number(aStr)) ?? Number(aStr);
          const b = idRemap.get(Number(bStr)) ?? Number(bStr);
          if (a === b || Number.isNaN(a) || Number.isNaN(b)) return null;
          return makeEdgeKey(a, b);
        })
        .filter((k): k is EdgeKey => k !== null && aliveEdges.has(k))
    )
  );

  const nextFaces = selectedFaces.filter(
    (fid) => !removedFaceIds.has(fid) && aliveFaces.has(fid)
  );

  return { verts: nextVerts, edges: nextEdges, faces: nextFaces };
}

/** Remaps VertexGroup membership lists after a vertex merge. */
export function remapVertexGroupsAfterMerge(
  groups: VertexGroup[] | undefined,
  idRemap: Map<number, number>,
  nextMesh: MeshData
): VertexGroup[] | undefined {
  if (!groups?.length) return groups;
  const alive = new Set(nextMesh.vertices.map((v) => v.id));
  return groups.map((g) => ({
    ...g,
    vertexIds: Array.from(
      new Set(
        g.vertexIds
          .map((id) => idRemap.get(id) ?? id)
          .filter((id) => alive.has(id))
      )
    ),
  }));
}

/** Remaps EdgeGroup edge keys (including UV seams and creases!) after a vertex merge. */
export function remapEdgeGroupsAfterMerge(
  groups: EdgeGroup[] | undefined,
  idRemap: Map<number, number>,
  nextMesh: MeshData
): EdgeGroup[] | undefined {
  if (!groups?.length) return groups;
  const aliveEdges = getEdgeMap(nextMesh);
  return groups.map((g) => ({
    ...g,
    edgeKeys: Array.from(
      new Set(
        g.edgeKeys
          .map((k) => {
            const [aStr, bStr] = k.split(':');
            const a = idRemap.get(Number(aStr)) ?? Number(aStr);
            const b = idRemap.get(Number(bStr)) ?? Number(bStr);
            if (a === b || Number.isNaN(a) || Number.isNaN(b)) return null;
            return makeEdgeKey(a, b);
          })
          .filter((k): k is EdgeKey => k !== null && aliveEdges.has(k))
      )
    ),
  }));
}
