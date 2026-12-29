import { MeshData, SceneObject, Vec3 } from './types';
import { isCurveObject } from './objectCore';
import { curveLocalToWorld, sampleCurve } from './curveEngine';

export type CurveBoundSlot = 'posX' | 'negX' | 'posY' | 'negY' | 'posZ' | 'negZ';

export interface CurveBoundPickTarget {
  owner: 'extrude' | 'pie';
  slot: CurveBoundSlot;
}

export function getCurveBoundSlotLabel(slot: CurveBoundSlot): string {
  switch (slot) {
    case 'posX': return '+X';
    case 'negX': return '-X';
    case 'posY': return '+Y';
    case 'negY': return '-Y';
    case 'posZ': return '+Z';
    case 'negZ': return '-Z';
  }
}

export interface CurveBoundsConfig {
  enabled: boolean;
  /** When true and only one side of an axis has a guide curve, mirror the exact same scale/distance to the opposite side. */
  mirror: boolean;
  posX: string | null;
  negX: string | null;
  posY: string | null;
  negY: string | null;
  posZ: string | null;
  negZ: string | null;
}

export const DEFAULT_CURVE_BOUNDS_CONFIG: CurveBoundsConfig = {
  enabled: false,
  mirror: true,
  posX: null,
  negX: null,
  posY: null,
  negY: null,
  posZ: null,
  negZ: null,
};

export const CURVE_BOUND_SLOTS: {
  key: CurveBoundSlot;
  axis: 0 | 1 | 2;
  sign: 1 | -1;
  label: string;
}[] = [
  { key: 'posX', axis: 0, sign: 1, label: '+X' },
  { key: 'negX', axis: 0, sign: -1, label: '-X' },
  { key: 'posY', axis: 1, sign: 1, label: '+Y' },
  { key: 'negY', axis: 1, sign: -1, label: '-Y' },
  { key: 'posZ', axis: 2, sign: 1, label: '+Z' },
  { key: 'negZ', axis: 2, sign: -1, label: '-Z' },
];

const AXIS_SLOTS: Record<0 | 1 | 2, { pos: CurveBoundSlot; neg: CurveBoundSlot }> = {
  0: { pos: 'posX', neg: 'negX' },
  1: { pos: 'posY', neg: 'negY' },
  2: { pos: 'posZ', neg: 'negZ' },
};

export function hasAnyBoundCurve(cfg?: CurveBoundsConfig | null): boolean {
  if (!cfg) return false;
  return Boolean(
    cfg.posX || cfg.negX || cfg.posY || cfg.negY || cfg.posZ || cfg.negZ
  );
}

export function countAssignedBoundCurves(cfg?: CurveBoundsConfig | null): number {
  if (!cfg) return 0;
  let count = 0;
  for (const slot of CURVE_BOUND_SLOTS) {
    if (cfg[slot.key]) count += 1;
  }
  return count;
}

/**
 * Samples a curve object into dense world-space polyline points respecting its
 * origin, rotation, and scale.
 */
export function sampleCurveObjectWorldPoints(
  curveObj: SceneObject | undefined,
  minResolution = 24
): Vec3[] | null {
  if (!curveObj || !isCurveObject(curveObj) || !curveObj.curveData) return null;
  const cd = curveObj.curveData;
  const raw = sampleCurve({
    ...cd,
    resolution: Math.max(cd.resolution ?? 12, minResolution),
  });
  if (raw.length === 0) return null;
  return raw.map((s) => curveLocalToWorld(s.pos, curveObj));
}

/**
 * Evaluates a world-space curve polyline to find its boundary coordinate along
 * `targetAxis` at the given `primaryCoord` along `primaryAxis`.
 *
 * - Prefers exact segment intersections crossing `primaryCoord`.
 * - If multiple intersections exist, picks the extreme matching `preferredSign`
 *   (+1 picks max, -1 picks min).
 * - If `primaryCoord` is outside the curve's span along `primaryAxis`, smoothly
 *   clamps to the nearest endpoint along `primaryAxis`.
 */
export function sampleCurveBoundAt(
  worldPts: Vec3[],
  targetAxis: 0 | 1 | 2,
  primaryAxis: 0 | 1 | 2,
  primaryCoord: number,
  preferredSign: 1 | -1
): number | null {
  if (worldPts.length === 0) return null;
  if (worldPts.length === 1) return worldPts[0][targetAxis];

  const eps = 1e-6;
  let foundCrossing = false;
  let bestCrossVal = 0;

  for (let i = 0; i < worldPts.length - 1; i++) {
    const a = worldPts[i];
    const b = worldPts[i + 1];
    const pa = a[primaryAxis];
    const pb = b[primaryAxis];
    const minP = Math.min(pa, pb);
    const maxP = Math.max(pa, pb);

    if (primaryCoord < minP - eps || primaryCoord > maxP + eps) continue;

    const span = pb - pa;
    let val: number;
    if (Math.abs(span) < eps) {
      val =
        preferredSign > 0
          ? Math.max(a[targetAxis], b[targetAxis])
          : Math.min(a[targetAxis], b[targetAxis]);
    } else {
      const t = Math.max(0, Math.min(1, (primaryCoord - pa) / span));
      val = a[targetAxis] + (b[targetAxis] - a[targetAxis]) * t;
    }

    if (!foundCrossing) {
      foundCrossing = true;
      bestCrossVal = val;
    } else if (preferredSign > 0 ? val > bestCrossVal : val < bestCrossVal) {
      bestCrossVal = val;
    }
  }

  if (foundCrossing) return bestCrossVal;

  // Fallback: clamp to nearest point along primaryAxis (tie-break by preferredSign)
  let bestDist = Infinity;
  let bestVal = worldPts[0][targetAxis];
  for (let i = 0; i < worldPts.length; i++) {
    const p = worldPts[i];
    const d = Math.abs(p[primaryAxis] - primaryCoord);
    if (d < bestDist - eps) {
      bestDist = d;
      bestVal = p[targetAxis];
    } else if (Math.abs(d - bestDist) <= eps) {
      if (preferredSign > 0 ? p[targetAxis] > bestVal : p[targetAxis] < bestVal) {
        bestVal = p[targetAxis];
      }
    }
  }
  return bestVal;
}

/**
 * Evaluates a curve boundary along the SAME axis as the primary extrusion/sweep
 * (used when the user assigns a ceiling/floor curve along the movement direction,
 * e.g. +Y / -Y during a Y extrude). Matches by closest distance on the two
 * perpendicular axes.
 */
function samplePrimaryAxisCapBound(
  worldPts: Vec3[],
  primaryAxis: 0 | 1 | 2,
  pos: Vec3
): number | null {
  if (worldPts.length === 0) return null;
  const o1 = ((primaryAxis + 1) % 3) as 0 | 1 | 2;
  const o2 = ((primaryAxis + 2) % 3) as 0 | 1 | 2;

  let bestD2 = Infinity;
  let bestVal = worldPts[0][primaryAxis];
  for (let i = 0; i < worldPts.length; i++) {
    const p = worldPts[i];
    const d1 = p[o1] - pos[o1];
    const d2 = p[o2] - pos[o2];
    const d2Sq = d1 * d1 + d2 * d2;
    if (d2Sq < bestD2) {
      bestD2 = d2Sq;
      bestVal = p[primaryAxis];
    }
  }
  return bestVal;
}

/** Returns the dominant Cartesian axis index (0=X, 1=Y, 2=Z) for a direction vector. */
export function getDominantAxis(vec: Vec3): 0 | 1 | 2 {
  const ax = Math.abs(vec[0]);
  const ay = Math.abs(vec[1]);
  const az = Math.abs(vec[2]);
  if (ax >= ay && ax >= az) return 0;
  if (ay >= ax && ay >= az) return 1;
  return 2;
}

export interface AxisBoundRange {
  min: number | null;
  max: number | null;
}

export interface CurveBoundPointsCache {
  posX: Vec3[] | null;
  negX: Vec3[] | null;
  posY: Vec3[] | null;
  negY: Vec3[] | null;
  posZ: Vec3[] | null;
  negZ: Vec3[] | null;
}

export function buildCurveBoundPointsCache(
  cfg: CurveBoundsConfig | null | undefined,
  objects: SceneObject[]
): CurveBoundPointsCache | null {
  if (!cfg || !cfg.enabled || !hasAnyBoundCurve(cfg)) return null;
  const byId = new Map<string, SceneObject>();
  for (const obj of objects) {
    if (isCurveObject(obj)) byId.set(obj.id, obj);
  }
  const cache: CurveBoundPointsCache = {
    posX: cfg.posX ? sampleCurveObjectWorldPoints(byId.get(cfg.posX)) : null,
    negX: cfg.negX ? sampleCurveObjectWorldPoints(byId.get(cfg.negX)) : null,
    posY: cfg.posY ? sampleCurveObjectWorldPoints(byId.get(cfg.posY)) : null,
    negY: cfg.negY ? sampleCurveObjectWorldPoints(byId.get(cfg.negY)) : null,
    posZ: cfg.posZ ? sampleCurveObjectWorldPoints(byId.get(cfg.posZ)) : null,
    negZ: cfg.negZ ? sampleCurveObjectWorldPoints(byId.get(cfg.negZ)) : null,
  };
  if (
    !cache.posX &&
    !cache.negX &&
    !cache.posY &&
    !cache.negY &&
    !cache.posZ &&
    !cache.negZ
  ) {
    return null;
  }
  return cache;
}

/**
 * Evaluates the effective `{ min, max }` boundary along a perpendicular axis
 * at `primaryCoord`, honoring `mirror` when only one side has a curve.
 */
export function evaluateCurveBoundAxis(
  cache: CurveBoundPointsCache,
  targetAxis: 0 | 1 | 2,
  primaryAxis: 0 | 1 | 2,
  primaryCoord: number,
  centerCoord: number,
  mirror: boolean
): AxisBoundRange {
  const slots = AXIS_SLOTS[targetAxis];
  const posPts = cache[slots.pos];
  const negPts = cache[slots.neg];

  let maxVal = posPts
    ? sampleCurveBoundAt(posPts, targetAxis, primaryAxis, primaryCoord, 1)
    : null;
  let minVal = negPts
    ? sampleCurveBoundAt(negPts, targetAxis, primaryAxis, primaryCoord, -1)
    : null;

  if (mirror) {
    if (maxVal !== null && minVal === null) {
      const half = Math.max(0.001, Math.abs(maxVal - centerCoord));
      maxVal = centerCoord + half;
      minVal = centerCoord - half;
    } else if (minVal !== null && maxVal === null) {
      const half = Math.max(0.001, Math.abs(centerCoord - minVal));
      minVal = centerCoord - half;
      maxVal = centerCoord + half;
    }
  }

  return { min: minVal, max: maxVal };
}

/**
 * Computes world-space axis bounding box `[min, max]` and center of a set of points.
 */
export function computeWorldPointsBounds(pts: Vec3[]): {
  min: Vec3;
  max: Vec3;
  center: Vec3;
} {
  const min: Vec3 = [Infinity, Infinity, Infinity];
  const max: Vec3 = [-Infinity, -Infinity, -Infinity];
  for (const p of pts) {
    if (p[0] < min[0]) min[0] = p[0];
    if (p[1] < min[1]) min[1] = p[1];
    if (p[2] < min[2]) min[2] = p[2];
    if (p[0] > max[0]) max[0] = p[0];
    if (p[1] > max[1]) max[1] = p[1];
    if (p[2] > max[2]) max[2] = p[2];
  }
  if (!Number.isFinite(min[0])) {
    return { min: [0, 0, 0], max: [0, 0, 0], center: [0, 0, 0] };
  }
  return {
    min,
    max,
    center: [
      (min[0] + max[0]) * 0.5,
      (min[1] + max[1]) * 0.5,
      (min[2] + max[2]) * 0.5,
    ],
  };
}

/**
 * Scales/clamps an array of world-space vertices to fit inside the assigned
 * 6-sided guide curves relative to their pre-bound bounding box (`refBounds`).
 *
 * Behavior on each perpendicular axis (`axis !== primaryAxis`):
 * - Both sides constrained (both curves assigned, OR one curve + `mirror: true`):
 *   linearly remaps `[refMin, refMax] -> [boundMin, boundMax]`, cleanly handling
 *   symmetric flare/taper as well as asymmetric curved bends.
 * - Only one side constrained and `mirror: false`:
 *   scales vertices on the constrained half from `refCenter` so the outer edge
 *   hugs the curve, while leaving vertices on the unconstrained opposite half
 *   completely untouched.
 *
 * Behavior on the primary axis (`axis === primaryAxis`):
 * - Clamps vertex coordinate to `pos`/`neg` stop curve if assigned.
 */
export function applyCurveBoundsToWorldPoints(
  points: Vec3[],
  primaryAxis: 0 | 1 | 2,
  cfg: CurveBoundsConfig | null | undefined,
  cache: CurveBoundPointsCache | null,
  refBounds?: { min: Vec3; max: Vec3; center: Vec3 }
): Vec3[] {
  if (!cfg || !cfg.enabled || !cache || points.length === 0) return points;

  const bounds = refBounds ?? computeWorldPointsBounds(points);
  const eps = 1e-5;

  return points.map((p) => {
    const out: Vec3 = [p[0], p[1], p[2]];

    // Clamp primary axis against optional ceiling/floor stop curves
    const pSlots = AXIS_SLOTS[primaryAxis];
    const pPosPts = cache[pSlots.pos];
    const pNegPts = cache[pSlots.neg];
    if (pPosPts) {
      const capMax = samplePrimaryAxisCapBound(pPosPts, primaryAxis, p);
      if (capMax !== null && out[primaryAxis] > capMax) {
        out[primaryAxis] = capMax;
      }
    }
    if (pNegPts) {
      const capMin = samplePrimaryAxisCapBound(pNegPts, primaryAxis, p);
      if (capMin !== null && out[primaryAxis] < capMin) {
        out[primaryAxis] = capMin;
      }
    }

    const primaryCoord = out[primaryAxis];

    // Auto-scale perpendicular axes to follow guide curves
    for (let axis = 0 as 0 | 1 | 2; axis < 3; axis = (axis + 1) as 0 | 1 | 2) {
      if (axis === primaryAxis) continue;
      const range = evaluateCurveBoundAxis(
        cache,
        axis,
        primaryAxis,
        primaryCoord,
        bounds.center[axis],
        cfg.mirror
      );
      if (range.min === null && range.max === null) continue;

      const refMin = bounds.min[axis];
      const refMax = bounds.max[axis];
      const refCenter = bounds.center[axis];
      const refSpan = refMax - refMin;
      if (refSpan < eps) continue;

      if (range.min !== null && range.max !== null) {
        const t = (p[axis] - refMin) / refSpan;
        out[axis] = range.min + t * (range.max - range.min);
      } else if (range.max !== null) {
        const posHalf = refMax - refCenter;
        if (posHalf > eps && p[axis] > refCenter) {
          const d = (p[axis] - refCenter) / posHalf;
          const nextHalf = Math.max(0.001, range.max - refCenter);
          out[axis] = refCenter + d * nextHalf;
        }
      } else if (range.min !== null) {
        const negHalf = refCenter - refMin;
        if (negHalf > eps && p[axis] < refCenter) {
          const d = (refCenter - p[axis]) / negHalf;
          const nextHalf = Math.max(0.001, refCenter - range.min);
          out[axis] = refCenter - d * nextHalf;
        }
      }
    }

    return out;
  });
}

/**
 * Convenience helper to apply curve bounds in-place to a set of vertex IDs on a
 * mesh, using optional local->world and world->local transform callbacks.
 */
export function applyCurveBoundsToMeshVertices(
  mesh: MeshData,
  vertIds: number[],
  primaryAxis: 0 | 1 | 2,
  cfg: CurveBoundsConfig | null | undefined,
  objects: SceneObject[],
  localToWorld?: (pos: Vec3) => Vec3,
  worldToLocal?: (pos: Vec3) => Vec3,
  refLocalBounds?: { min: Vec3; max: Vec3; center: Vec3 }
): void {
  if (!cfg || !cfg.enabled || vertIds.length === 0) return;
  const cache = buildCurveBoundPointsCache(cfg, objects);
  if (!cache) return;

  const vertMap = new Map(mesh.vertices.map((v) => [v.id, v]));
  const activeVerts: { v: { id: number; pos: Vec3 }; worldPos: Vec3 }[] = [];
  for (const id of vertIds) {
    const v = vertMap.get(id);
    if (!v) continue;
    const worldPos = localToWorld ? localToWorld(v.pos) : ([...v.pos] as Vec3);
    activeVerts.push({ v, worldPos });
  }
  if (activeVerts.length === 0) return;

  const worldPoints = activeVerts.map((item) => item.worldPos);
  let worldRefBounds: { min: Vec3; max: Vec3; center: Vec3 } | undefined;
  if (refLocalBounds && localToWorld) {
    const corners: Vec3[] = [];
    for (const x of [refLocalBounds.min[0], refLocalBounds.max[0]]) {
      for (const y of [refLocalBounds.min[1], refLocalBounds.max[1]]) {
        for (const z of [refLocalBounds.min[2], refLocalBounds.max[2]]) {
          corners.push(localToWorld([x, y, z]));
        }
      }
    }
    worldRefBounds = computeWorldPointsBounds(corners);
  } else if (refLocalBounds) {
    worldRefBounds = refLocalBounds;
  }

  const bounded = applyCurveBoundsToWorldPoints(
    worldPoints,
    primaryAxis,
    cfg,
    cache,
    worldRefBounds
  );

  for (let i = 0; i < activeVerts.length; i++) {
    const nextWorld = bounded[i];
    activeVerts[i].v.pos = worldToLocal
      ? worldToLocal(nextWorld)
      : nextWorld;
  }
}
