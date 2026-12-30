import {
  CurveData,
  CurveDeformAxis,
  CurveGeometryConfig,
  CurveModifierConfig,
  CurvePoint,
  CurveProfileType,
  MeshData,
  MeshFace,
  MeshVertex,
  SceneObject,
  Vec3,
} from './types';
import { getObjectRotation, getObjectScale } from './objectTransform';

export type CurvePresetKind = 'path' | 'circle' | 'arch' | 'spiral';

export interface CurveSample {
  pos: Vec3;
  tangent: Vec3;
  normal: Vec3;
  binormal: Vec3;
  t: number; // 0..1 normalized parameter
  arcLength: number; // cumulative length from start
  radius: number;
  tilt: number;
}

// ---------------------------------------------------------------------------
// Small pure Vec3 helpers (no Three.js dependency so unit tests run anywhere)
// ---------------------------------------------------------------------------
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
const vNorm = (a: Vec3, fallback: Vec3 = [0, 1, 0]): Vec3 => {
  const l = vLen(a);
  return l > 1e-8 ? [a[0] / l, a[1] / l, a[2] / l] : [...fallback];
};
const vLerp = (a: Vec3, b: Vec3, t: number): Vec3 => [
  a[0] + (b[0] - a[0]) * t,
  a[1] + (b[1] - a[1]) * t,
  a[2] + (b[2] - a[2]) * t,
];

function rotateAroundAxis(v: Vec3, axis: Vec3, angle: number): Vec3 {
  if (Math.abs(angle) < 1e-8) return v;
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  const kCrossV = vCross(axis, v);
  const kDotV = vDot(axis, v);
  return [
    v[0] * c + kCrossV[0] * s + axis[0] * kDotV * (1 - c),
    v[1] * c + kCrossV[1] * s + axis[1] * kDotV * (1 - c),
    v[2] * c + kCrossV[2] * s + axis[2] * kDotV * (1 - c),
  ];
}

function projectOntoPlane(v: Vec3, normal: Vec3): Vec3 {
  const d = vDot(v, normal);
  return [v[0] - normal[0] * d, v[1] - normal[1] * d, v[2] - normal[2] * d];
}

function rotateEulerXYZ(v: Vec3, r: Vec3): Vec3 {
  let [x, y, z] = v;
  if (r[0] !== 0) {
    const cx = Math.cos(r[0]);
    const sx = Math.sin(r[0]);
    const ny = y * cx - z * sx;
    const nz = y * sx + z * cx;
    y = ny;
    z = nz;
  }
  if (r[1] !== 0) {
    const cy = Math.cos(r[1]);
    const sy = Math.sin(r[1]);
    const nx = x * cy + z * sy;
    const nz = -x * sy + z * cy;
    x = nx;
    z = nz;
  }
  if (r[2] !== 0) {
    const cz = Math.cos(r[2]);
    const sz = Math.sin(r[2]);
    const nx = x * cz - y * sz;
    const ny = x * sz + y * cz;
    x = nx;
    y = ny;
  }
  return [x, y, z];
}

function inverseRotateEulerXYZ(v: Vec3, r: Vec3): Vec3 {
  let [x, y, z] = v;
  if (r[2] !== 0) {
    const cz = Math.cos(-r[2]);
    const sz = Math.sin(-r[2]);
    const nx = x * cz - y * sz;
    const ny = x * sz + y * cz;
    x = nx;
    y = ny;
  }
  if (r[1] !== 0) {
    const cy = Math.cos(-r[1]);
    const sy = Math.sin(-r[1]);
    const nx = x * cy + z * sy;
    const nz = -x * sy + z * cy;
    x = nx;
    z = nz;
  }
  if (r[0] !== 0) {
    const cx = Math.cos(-r[0]);
    const sx = Math.sin(-r[0]);
    const ny = y * cx - z * sx;
    const nz = y * sx + z * cx;
    y = ny;
    z = nz;
  }
  return [x, y, z];
}

// ---------------------------------------------------------------------------
// Defaults & factories
// ---------------------------------------------------------------------------
let curvePointCounter = 1;
export function makeCurvePointId(): string {
  return `cp_${Date.now().toString(36)}_${(curvePointCounter++).toString(36)}`;
}

export function createDefaultCurveGeometry(): CurveGeometryConfig {
  return {
    enabled: false,
    profile: 'round',
    depth: 0.06,
    extrude: 0.1,
    bevelResolution: 8,
    fillCaps: true,
    taperStart: 1,
    taperEnd: 1,
  };
}

export function createDefaultCurveData(overrides?: Partial<CurveData>): CurveData {
  return {
    type: overrides?.type ?? 'catmull',
    points: overrides?.points ?? [
      { id: makeCurvePointId(), pos: [-1.2, 0, 0], radius: 1, tilt: 0 },
      { id: makeCurvePointId(), pos: [-0.4, 0, 0.55], radius: 1, tilt: 0 },
      { id: makeCurvePointId(), pos: [0.4, 0, -0.55], radius: 1, tilt: 0 },
      { id: makeCurvePointId(), pos: [1.2, 0, 0], radius: 1, tilt: 0 },
    ],
    cyclic: overrides?.cyclic ?? false,
    resolution: overrides?.resolution ?? 12,
    surfaceOffset: overrides?.surfaceOffset ?? 0.015,
    geometry: {
      ...createDefaultCurveGeometry(),
      ...(overrides?.geometry ?? {}),
    },
  };
}

export function createCurvePreset(kind: CurvePresetKind): CurveData {
  if (kind === 'circle') {
    const count = 8;
    const r = 0.9;
    const pts: CurvePoint[] = [];
    for (let i = 0; i < count; i++) {
      const a = (i / count) * Math.PI * 2;
      pts.push({
        id: makeCurvePointId(),
        pos: [Math.cos(a) * r, 0, Math.sin(a) * r],
        normal: [0, 1, 0],
        radius: 1,
        tilt: 0,
      });
    }
    return createDefaultCurveData({
      type: 'catmull',
      points: pts,
      cyclic: true,
      resolution: 10,
      geometry: {
        ...createDefaultCurveGeometry(),
        profile: 'round',
        depth: 0.06,
      },
    });
  }

  if (kind === 'arch') {
    return createDefaultCurveData({
      type: 'catmull',
      cyclic: false,
      resolution: 14,
      points: [
        { id: makeCurvePointId(), pos: [-1.1, 0, 0], normal: [0, 0, 1], radius: 1, tilt: 0 },
        { id: makeCurvePointId(), pos: [-0.75, 0.95, 0], normal: [0, 0, 1], radius: 1, tilt: 0 },
        { id: makeCurvePointId(), pos: [0, 1.35, 0], normal: [0, 0, 1], radius: 1, tilt: 0 },
        { id: makeCurvePointId(), pos: [0.75, 0.95, 0], normal: [0, 0, 1], radius: 1, tilt: 0 },
        { id: makeCurvePointId(), pos: [1.1, 0, 0], normal: [0, 0, 1], radius: 1, tilt: 0 },
      ],
    });
  }

  if (kind === 'spiral') {
    const pts: CurvePoint[] = [];
    const steps = 16;
    const turns = 2.25;
    for (let i = 0; i <= steps; i++) {
      const f = i / steps;
      const a = f * Math.PI * 2 * turns;
      const r = 0.25 + f * 0.75;
      pts.push({
        id: makeCurvePointId(),
        pos: [Math.cos(a) * r, f * 1.4, Math.sin(a) * r],
        radius: 1 - f * 0.4,
        tilt: 0,
      });
    }
    return createDefaultCurveData({
      type: 'catmull',
      cyclic: false,
      resolution: 10,
      points: pts,
      geometry: {
        ...createDefaultCurveGeometry(),
        depth: 0.055,
      },
    });
  }

  // Default 'path'
  return createDefaultCurveData();
}

export function createDefaultCurveModifier(): CurveModifierConfig {
  return {
    enabled: false,
    curveObjectId: null,
    deformAxis: 'x',
    offset: 0,
    fitToCurve: false,
    useRadius: true,
    useTwist: true,
    twistOffset: 0,
  };
}

export function getCurveModifierConfig(
  obj?: Pick<SceneObject, 'curveMod'>
): CurveModifierConfig {
  return obj?.curveMod
    ? { ...createDefaultCurveModifier(), ...obj.curveMod }
    : createDefaultCurveModifier();
}

// ---------------------------------------------------------------------------
// Stroke Simplification (Ramer-Douglas-Peucker in 3D) for Draw-on-Surface
// ---------------------------------------------------------------------------
function pointToSegmentDist3D(p: Vec3, a: Vec3, b: Vec3): number {
  const ab = vSub(b, a);
  const lenSq = vDot(ab, ab);
  if (lenSq < 1e-10) return vLen(vSub(p, a));
  const t = Math.max(0, Math.min(1, vDot(vSub(p, a), ab) / lenSq));
  return vLen(vSub(p, vAdd(a, vScale(ab, t))));
}

export function simplifyStrokePoints(
  rawPoints: Array<{ pos: Vec3; normal?: Vec3 }>,
  tolerance = 0.035,
  maxPoints = 32
): CurvePoint[] {
  if (rawPoints.length === 0) return [];
  if (rawPoints.length <= 2) {
    return rawPoints.map((pt) => ({
      id: makeCurvePointId(),
      pos: [...pt.pos] as Vec3,
      ...(pt.normal ? { normal: vNorm(pt.normal) } : {}),
      radius: 1,
      tilt: 0,
    }));
  }

  // First resample/dedupe points that are virtually identical
  const cleaned: Array<{ pos: Vec3; normal?: Vec3 }> = [rawPoints[0]];
  for (let i = 1; i < rawPoints.length; i++) {
    const prev = cleaned[cleaned.length - 1];
    if (vLen(vSub(rawPoints[i].pos, prev.pos)) > Math.max(0.01, tolerance * 0.4)) {
      cleaned.push(rawPoints[i]);
    }
  }
  if (cleaned.length <= 2) {
    return cleaned.map((pt) => ({
      id: makeCurvePointId(),
      pos: [...pt.pos] as Vec3,
      ...(pt.normal ? { normal: vNorm(pt.normal) } : {}),
      radius: 1,
      tilt: 0,
    }));
  }

  const keep = new Uint8Array(cleaned.length);
  keep[0] = 1;
  keep[cleaned.length - 1] = 1;

  const rdp = (start: number, end: number, eps: number) => {
    if (end - start <= 1) return;
    let maxDist = 0;
    let maxIdx = -1;
    const a = cleaned[start].pos;
    const b = cleaned[end].pos;
    for (let i = start + 1; i < end; i++) {
      const d = pointToSegmentDist3D(cleaned[i].pos, a, b);
      if (d > maxDist) {
        maxDist = d;
        maxIdx = i;
      }
    }
    if (maxDist > eps && maxIdx > start && maxIdx < end) {
      keep[maxIdx] = 1;
      rdp(start, maxIdx, eps);
      rdp(maxIdx, end, eps);
    }
  };

  let eps = tolerance;
  let resultIndices: number[] = [];
  for (let attempt = 0; attempt < 6; attempt++) {
    keep.fill(0);
    keep[0] = 1;
    keep[cleaned.length - 1] = 1;
    rdp(0, cleaned.length - 1, eps);
    resultIndices = [];
    for (let i = 0; i < cleaned.length; i++) {
      if (keep[i]) resultIndices.push(i);
    }
    if (resultIndices.length <= maxPoints) break;
    eps *= 1.45;
  }

  return resultIndices.map((idx) => {
    const pt = cleaned[idx];
    return {
      id: makeCurvePointId(),
      pos: [...pt.pos] as Vec3,
      ...(pt.normal ? { normal: vNorm(pt.normal) } : {}),
      radius: 1,
      tilt: 0,
    };
  });
}

// ---------------------------------------------------------------------------
// Spline Sampling with Rotation-Minimizing Frames (Parallel Transport)
// ---------------------------------------------------------------------------
function catmullRom(p0: Vec3, p1: Vec3, p2: Vec3, p3: Vec3, t: number): Vec3 {
  const t2 = t * t;
  const t3 = t2 * t;
  return [
    0.5 * (2 * p1[0] + (-p0[0] + p2[0]) * t + (2 * p0[0] - 5 * p1[0] + 4 * p2[0] - p3[0]) * t2 + (-p0[0] + 3 * p1[0] - 3 * p2[0] + p3[0]) * t3),
    0.5 * (2 * p1[1] + (-p0[1] + p2[1]) * t + (2 * p0[1] - 5 * p1[1] + 4 * p2[1] - p3[1]) * t2 + (-p0[1] + 3 * p1[1] - 3 * p2[1] + p3[1]) * t3),
    0.5 * (2 * p1[2] + (-p0[2] + p2[2]) * t + (2 * p0[2] - 5 * p1[2] + 4 * p2[2] - p3[2]) * t2 + (-p0[2] + 3 * p1[2] - 3 * p2[2] + p3[2]) * t3),
  ];
}

export function cubicBezier(p0: Vec3, c1: Vec3, c2: Vec3, p3: Vec3, t: number): Vec3 {
  const u = 1 - t;
  const u2 = u * u;
  const u3 = u2 * u;
  const t2 = t * t;
  const t3 = t2 * t;
  return [
    u3 * p0[0] + 3 * u2 * t * c1[0] + 3 * u * t2 * c2[0] + t3 * p3[0],
    u3 * p0[1] + 3 * u2 * t * c1[1] + 3 * u * t2 * c2[1] + t3 * p3[1],
    u3 * p0[2] + 3 * u2 * t * c1[2] + 3 * u * t2 * c2[2] + t3 * p3[2],
  ];
}

export type BezierPenTool = 'edit' | 'add' | 'delete' | 'convert';

export function getAutoBezierHandles(
  points: CurvePoint[],
  index: number,
  cyclic: boolean
): { handleIn: Vec3; handleOut: Vec3 } {
  const n = points.length;
  const curr = points[index];
  const prev = cyclic ? points[(index - 1 + n) % n] : points[Math.max(0, index - 1)];
  const next = cyclic ? points[(index + 1) % n] : points[Math.min(n - 1, index + 1)];
  const dir = vSub(next.pos, prev.pos);
  const scale = 0.25;
  const autoOut: Vec3 = vScale(dir, scale);
  const autoIn: Vec3 = vScale(dir, -scale);
  return {
    handleIn: curr.handleIn ? ([...curr.handleIn] as Vec3) : autoIn,
    handleOut: curr.handleOut ? ([...curr.handleOut] as Vec3) : autoOut,
  };
}

function computeFreshAutoHandles(
  points: CurvePoint[],
  index: number,
  cyclic: boolean
): { handleIn: Vec3; handleOut: Vec3 } {
  const n = points.length;
  const prev = cyclic ? points[(index - 1 + n) % n] : points[Math.max(0, index - 1)];
  const next = cyclic ? points[(index + 1) % n] : points[Math.min(n - 1, index + 1)];
  const dir = vSub(next.pos, prev.pos);
  const len = vLen(dir);
  if (len < 1e-5) {
    return { handleIn: [-0.2, 0, 0], handleOut: [0.2, 0, 0] };
  }
  const scale = 0.25;
  return {
    handleIn: vScale(dir, -scale),
    handleOut: vScale(dir, scale),
  };
}

/** Ensures a curve is of type 'bezier' with explicit handleIn/handleOut offsets on every anchor point. */
export function ensureExplicitBezierCurve(curve: CurveData): CurveData {
  const n = curve.points.length;
  const cyclic = Boolean(curve.cyclic && n >= 3);
  const nextPoints: CurvePoint[] = curve.points.map((pt, idx) => {
    const h = getAutoBezierHandles(curve.points, idx, cyclic);
    return {
      ...pt,
      handleIn: pt.handleIn ? ([...pt.handleIn] as Vec3) : h.handleIn,
      handleOut: pt.handleOut ? ([...pt.handleOut] as Vec3) : h.handleOut,
    };
  });
  return {
    ...curve,
    type: 'bezier',
    points: nextPoints,
  };
}

/** Exact de Casteljau subdivision of a cubic Bezier segment at parameter t in (0, 1). */
export function splitCubicBezier(
  p0: Vec3,
  c1: Vec3,
  c2: Vec3,
  p3: Vec3,
  t: number
): {
  leftC1: Vec3;
  leftC2: Vec3;
  mid: Vec3;
  rightC1: Vec3;
  rightC2: Vec3;
} {
  const u = Math.max(0.01, Math.min(0.99, t));
  const p01 = vLerp(p0, c1, u);
  const p12 = vLerp(c1, c2, u);
  const p23 = vLerp(c2, p3, u);
  const p012 = vLerp(p01, p12, u);
  const p123 = vLerp(p12, p23, u);
  const mid = vLerp(p012, p123, u);
  return {
    leftC1: p01,
    leftC2: p012,
    mid,
    rightC1: p123,
    rightC2: p23,
  };
}

/**
 * Inserts a new anchor point on segment `segmentIndex` at parameter `t` in (0, 1).
 * For Bezier curves, uses exact de Casteljau splitting so the curve shape stays identical.
 */
export function insertCurvePointAtSegment(
  curve: CurveData,
  segmentIndex: number,
  t: number
): { curve: CurveData; newPointId: string } {
  const pts = curve.points;
  const n = pts.length;
  if (n < 2) {
    return { curve, newPointId: '' };
  }
  const cyclic = Boolean(curve.cyclic && n >= 3);
  const maxSeg = cyclic ? n - 1 : n - 2;
  const seg = Math.max(0, Math.min(maxSeg, segmentIndex));
  const i1 = seg;
  const i2 = (seg + 1) % n;
  const u = Math.max(0.02, Math.min(0.98, t));
  const newPointId = makeCurvePointId();

  if (curve.type === 'bezier') {
    const explicit = ensureExplicitBezierCurve(curve);
    const p1 = explicit.points[i1];
    const p2 = explicit.points[i2];
    const c1 = vAdd(p1.pos, p1.handleOut!);
    const c2 = vAdd(p2.pos, p2.handleIn!);
    const split = splitCubicBezier(p1.pos, c1, c2, p2.pos, u);

    const updatedP1: CurvePoint = {
      ...p1,
      handleOut: vSub(split.leftC1, p1.pos),
    };
    const updatedP2: CurvePoint = {
      ...p2,
      handleIn: vSub(split.rightC2, p2.pos),
    };
    const newPt: CurvePoint = {
      id: newPointId,
      pos: split.mid,
      handleIn: vSub(split.leftC2, split.mid),
      handleOut: vSub(split.rightC1, split.mid),
      handleBroken: false,
      radius: (p1.radius ?? 1) + ((p2.radius ?? 1) - (p1.radius ?? 1)) * u,
      tilt: (p1.tilt ?? 0) + ((p2.tilt ?? 0) - (p1.tilt ?? 0)) * u,
      normal:
        p1.normal && p2.normal
          ? vNorm(vLerp(p1.normal, p2.normal, u))
          : p1.normal ?? p2.normal,
    };

    const nextPoints = explicit.points.map((pt, idx) =>
      idx === i1 ? updatedP1 : idx === i2 ? updatedP2 : pt
    );
    nextPoints.splice(seg + 1, 0, newPt);
    return {
      curve: { ...explicit, points: nextPoints },
      newPointId,
    };
  }

  const p1 = pts[i1];
  const p2 = pts[i2];
  const midPos = vLerp(p1.pos, p2.pos, u);
  const newPt: CurvePoint = {
    id: newPointId,
    pos: midPos,
    radius: (p1.radius ?? 1) + ((p2.radius ?? 1) - (p1.radius ?? 1)) * u,
    tilt: (p1.tilt ?? 0) + ((p2.tilt ?? 0) - (p1.tilt ?? 0)) * u,
    normal:
      p1.normal && p2.normal
        ? vNorm(vLerp(p1.normal, p2.normal, u))
        : p1.normal ?? p2.normal,
  };
  const nextPoints = [...pts];
  nextPoints.splice(seg + 1, 0, newPt);
  return {
    curve: { ...curve, points: nextPoints },
    newPointId,
  };
}

/** Deletes an anchor point by ID while ensuring at least 2 points remain. */
export function deleteCurvePointById(
  curve: CurveData,
  pointId: string
): CurveData | null {
  if (curve.points.length <= 2) return null;
  const idx = curve.points.findIndex((p) => p.id === pointId);
  if (idx < 0) return null;
  const nextPoints = curve.points.filter((p) => p.id !== pointId);
  return {
    ...curve,
    points: nextPoints,
    cyclic: curve.cyclic && nextPoints.length >= 3,
  };
}

/**
 * Photoshop Convert Point toggle:
 * - If the anchor point currently has Bezier handles, collapses them into a sharp corner.
 * - If the anchor point is a sharp corner (zero handles), pulls out smooth auto handles.
 */
export function convertCurvePoint(curve: CurveData, pointId: string): CurveData {
  const base = curve.type === 'bezier' ? ensureExplicitBezierCurve(curve) : curve;
  const idx = base.points.findIndex((p) => p.id === pointId);
  if (idx < 0) return base;
  const pt = base.points[idx];
  const cyclic = Boolean(base.cyclic && base.points.length >= 3);
  const hIn = pt.handleIn ?? [0, 0, 0];
  const hOut = pt.handleOut ?? [0, 0, 0];
  const hasHandles = vLen(hIn) > 1e-4 || vLen(hOut) > 1e-4;

  const nextPt: CurvePoint = hasHandles
    ? {
        ...pt,
        handleIn: [0, 0, 0],
        handleOut: [0, 0, 0],
        handleBroken: true,
      }
    : {
        ...pt,
        ...computeFreshAutoHandles(base.points, idx, cyclic),
        handleBroken: false,
      };

  const nextPoints = base.points.map((p, i) => (i === idx ? nextPt : p));
  return { ...base, points: nextPoints };
}

/** Pulls out symmetrical smooth Bezier handles when dragging directly on a point with Convert Point tool. */
export function convertCurvePointWithHandles(
  curve: CurveData,
  pointId: string,
  handleOutOffset: Vec3
): CurveData {
  const base = curve.type === 'bezier' ? ensureExplicitBezierCurve(curve) : curve;
  const idx = base.points.findIndex((p) => p.id === pointId);
  if (idx < 0) return base;
  const nextPoints = base.points.map((p, i) =>
    i === idx
      ? {
          ...p,
          handleOut: [...handleOutOffset] as Vec3,
          handleIn: [-handleOutOffset[0], -handleOutOffset[1], -handleOutOffset[2]] as Vec3,
          handleBroken: false,
        }
      : p
  );
  return { ...base, points: nextPoints };
}

/**
 * Moves either `handleIn` or `handleOut` of a Bezier anchor point.
 * When `breakTangent` is false and the anchor is smooth (`!handleBroken`), keeps the
 * opposite handle aligned in the opposite direction while preserving its length.
 */
export function moveBezierHandle(
  curve: CurveData,
  pointId: string,
  which: 'in' | 'out',
  localHandleWorldPos: Vec3,
  breakTangent = false
): CurveData {
  const base = curve.type === 'bezier' ? ensureExplicitBezierCurve(curve) : curve;
  const idx = base.points.findIndex((p) => p.id === pointId);
  if (idx < 0) return base;
  const pt = base.points[idx];
  const offset = vSub(localHandleWorldPos, pt.pos);
  const offsetLen = vLen(offset);

  const oppKey: 'in' | 'out' = which === 'in' ? 'out' : 'in';
  const curOpp: Vec3 =
    oppKey === 'in' ? ([...(pt.handleIn ?? [0, 0, 0])] as Vec3) : ([...(pt.handleOut ?? [0, 0, 0])] as Vec3);
  const shouldMirror = !breakTangent && !pt.handleBroken;

  let nextOpp: Vec3 = curOpp;
  if (shouldMirror && offsetLen > 1e-5) {
    const oppLen = vLen(curOpp);
    const dir = vScale(offset, -1 / offsetLen);
    nextOpp = vScale(dir, oppLen > 1e-5 ? oppLen : offsetLen);
  }

  const nextPt: CurvePoint = {
    ...pt,
    ...(which === 'in'
      ? { handleIn: offset, handleOut: nextOpp }
      : { handleOut: offset, handleIn: nextOpp }),
    ...(breakTangent ? { handleBroken: true } : {}),
  };

  const nextPoints = base.points.map((p, i) => (i === idx ? nextPt : p));
  return { ...base, points: nextPoints };
}

export function sampleCurve(curve: CurveData): CurveSample[] {
  const pts = curve.points;
  const n = pts.length;
  if (n === 0) return [];
  if (n === 1) {
    const p = pts[0];
    const normal: Vec3 = p.normal ? vNorm(p.normal) : [0, 1, 0];
    const tangent: Vec3 = Math.abs(normal[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
    const binormal = vNorm(vCross(tangent, normal), [0, 0, 1]);
    return [{
      pos: [...p.pos] as Vec3,
      tangent,
      normal,
      binormal,
      t: 0,
      arcLength: 0,
      radius: p.radius ?? 1,
      tilt: p.tilt ?? 0,
    }];
  }

  const cyclic = curve.cyclic && n >= 3;
  const spanCount = cyclic ? n : n - 1;
  const res =
    curve.type === 'poly'
      ? Math.max(1, Math.min(8, Math.round(curve.resolution >= 4 ? 1 : curve.resolution)))
      : Math.max(2, Math.min(48, Math.round(curve.resolution)));

  const raw: Array<{ pos: Vec3; radius: number; tilt: number; surfNormal?: Vec3 }> = [];

  for (let i = 0; i < spanCount; i++) {
    const p1 = pts[i];
    const p2 = pts[(i + 1) % n];
    const p0 = cyclic ? pts[(i - 1 + n) % n] : pts[Math.max(0, i - 1)];
    const p3 = cyclic ? pts[(i + 2) % n] : pts[Math.min(n - 1, i + 2)];

    const h1 = curve.type === 'bezier' ? getAutoBezierHandles(pts, i, cyclic) : null;
    const h2 = curve.type === 'bezier' ? getAutoBezierHandles(pts, (i + 1) % n, cyclic) : null;

    const steps = i === spanCount - 1 && !cyclic ? res : res;
    for (let s = 0; s < steps; s++) {
      const f = s / res;
      let pos: Vec3;
      if (curve.type === 'poly') {
        pos = vLerp(p1.pos, p2.pos, f);
      } else if (curve.type === 'bezier' && h1 && h2) {
        pos = cubicBezier(
          p1.pos,
          vAdd(p1.pos, h1.handleOut),
          vAdd(p2.pos, h2.handleIn),
          p2.pos,
          f
        );
      } else {
        pos = catmullRom(p0.pos, p1.pos, p2.pos, p3.pos, f);
      }
      const radius = (p1.radius ?? 1) + ((p2.radius ?? 1) - (p1.radius ?? 1)) * f;
      const tilt = (p1.tilt ?? 0) + ((p2.tilt ?? 0) - (p1.tilt ?? 0)) * f;
      const surfNormal =
        p1.normal && p2.normal
          ? vNorm(vLerp(p1.normal, p2.normal, f))
          : p1.normal
            ? vNorm(p1.normal)
            : p2.normal
              ? vNorm(p2.normal)
              : undefined;
      raw.push({ pos, radius, tilt, surfNormal });
    }
  }

  // Push exact final endpoint
  const lastPt = cyclic ? pts[0] : pts[n - 1];
  raw.push({
    pos: [...lastPt.pos] as Vec3,
    radius: lastPt.radius ?? 1,
    tilt: lastPt.tilt ?? 0,
    surfNormal: lastPt.normal ? vNorm(lastPt.normal) : undefined,
  });

  // Compute tangents & cumulative arc lengths
  const m = raw.length;
  const arcLengths = new Array<number>(m).fill(0);
  for (let i = 1; i < m; i++) {
    arcLengths[i] = arcLengths[i - 1] + vLen(vSub(raw[i].pos, raw[i - 1].pos));
  }
  const totalLen = Math.max(1e-6, arcLengths[m - 1]);

  const tangents: Vec3[] = new Array(m);
  for (let i = 0; i < m; i++) {
    const prev = i === 0 ? (cyclic ? raw[m - 2].pos : raw[0].pos) : raw[i - 1].pos;
    const next = i === m - 1 ? (cyclic ? raw[1].pos : raw[m - 1].pos) : raw[i + 1].pos;
    tangents[i] = vNorm(vSub(next, prev), [1, 0, 0]);
  }

  // Initial normal: prefer captured surface normal when available, otherwise stable world up
  let prevNormal: Vec3;
  const firstSurfN = raw[0].surfNormal;
  if (firstSurfN) {
    prevNormal = vNorm(projectOntoPlane(firstSurfN, tangents[0]), [0, 1, 0]);
  } else {
    const worldUp: Vec3 = Math.abs(vDot(tangents[0], [0, 1, 0])) < 0.92 ? [0, 1, 0] : [0, 0, 1];
    prevNormal = vNorm(projectOntoPlane(worldUp, tangents[0]), [0, 1, 0]);
  }

  const samples: CurveSample[] = [];
  for (let i = 0; i < m; i++) {
    const tng = tangents[i];
    let nrm: Vec3;
    if (i === 0) {
      nrm = prevNormal;
    } else {
      // Parallel transport previous normal along tangent change (RMF)
      const prevTng = tangents[i - 1];
      const dot = Math.max(-1, Math.min(1, vDot(prevTng, tng)));
      const axis = vCross(prevTng, tng);
      const axisLen = vLen(axis);
      if (axisLen > 1e-6) {
        const angle = Math.acos(dot);
        nrm = vNorm(rotateAroundAxis(prevNormal, vScale(axis, 1 / axisLen), angle), prevNormal);
      } else {
        nrm = prevNormal;
      }
      // Softly blend toward captured surface normal so drawn ribbons/straps hug surfaces cleanly
      if (raw[i].surfNormal) {
        const projSurf = vNorm(projectOntoPlane(raw[i].surfNormal!, tng), nrm);
        if (vDot(projSurf, nrm) > -0.2) {
          nrm = vNorm(vLerp(nrm, projSurf, 0.35), nrm);
        }
      }
      // Re-orthogonalize against tangent
      nrm = vNorm(projectOntoPlane(nrm, tng), prevNormal);
    }
    prevNormal = nrm;

    const tilt = raw[i].tilt;
    const tiltedNormal = Math.abs(tilt) > 1e-6 ? vNorm(rotateAroundAxis(nrm, tng, tilt), nrm) : nrm;
    const binormal = vNorm(vCross(tng, tiltedNormal), [0, 0, 1]);

    samples.push({
      pos: raw[i].pos,
      tangent: tng,
      normal: tiltedNormal,
      binormal,
      t: arcLengths[i] / totalLen,
      arcLength: arcLengths[i],
      radius: raw[i].radius,
      tilt,
    });
  }

  return samples;
}

export function getCurveTotalLength(samples: CurveSample[]): number {
  if (samples.length < 2) return 0;
  return samples[samples.length - 1].arcLength;
}

export function evaluateCurveAtDistance(
  samples: CurveSample[],
  distance: number,
  cyclic: boolean
): CurveSample {
  if (samples.length === 0) {
    return {
      pos: [0, 0, 0],
      tangent: [1, 0, 0],
      normal: [0, 1, 0],
      binormal: [0, 0, 1],
      t: 0,
      arcLength: 0,
      radius: 1,
      tilt: 0,
    };
  }
  if (samples.length === 1) return samples[0];

  const totalLen = Math.max(1e-6, samples[samples.length - 1].arcLength);
  if (cyclic) {
    let d = distance % totalLen;
    if (d < 0) d += totalLen;
    distance = d;
  } else {
    if (distance <= 0) {
      const s0 = samples[0];
      return {
        ...s0,
        pos: vAdd(s0.pos, vScale(s0.tangent, distance)),
        t: distance / totalLen,
        arcLength: distance,
      };
    }
    if (distance >= totalLen) {
      const sL = samples[samples.length - 1];
      return {
        ...sL,
        pos: vAdd(sL.pos, vScale(sL.tangent, distance - totalLen)),
        t: distance / totalLen,
        arcLength: distance,
      };
    }
  }

  // Binary search for segment containing distance
  let lo = 0;
  let hi = samples.length - 1;
  while (lo + 1 < hi) {
    const mid = (lo + hi) >> 1;
    if (samples[mid].arcLength <= distance) lo = mid;
    else hi = mid;
  }

  const a = samples[lo];
  const b = samples[hi];
  const segLen = Math.max(1e-6, b.arcLength - a.arcLength);
  const f = Math.max(0, Math.min(1, (distance - a.arcLength) / segLen));

  const tangent = vNorm(vLerp(a.tangent, b.tangent, f), a.tangent);
  const normal = vNorm(projectOntoPlane(vLerp(a.normal, b.normal, f), tangent), a.normal);
  const binormal = vNorm(vCross(tangent, normal), a.binormal);

  return {
    pos: vLerp(a.pos, b.pos, f),
    tangent,
    normal,
    binormal,
    t: distance / totalLen,
    arcLength: distance,
    radius: a.radius + (b.radius - a.radius) * f,
    tilt: a.tilt + (b.tilt - a.tilt) * f,
  };
}

// ---------------------------------------------------------------------------
// Curve Cross-Section Profiles & Mesh Geometry Generation
// ---------------------------------------------------------------------------
function buildProfilePoints(
  profile: CurveProfileType,
  depth: number,
  extrude: number,
  bevelResolution: number
): Array<[number, number]> {
  // Returns 2D profile coordinates in (binormal, normal) plane
  const d = Math.max(0.002, depth);
  const e = Math.max(0, extrude);

  if (profile === 'plane') {
    const halfW = Math.max(0.02, e > 0.001 ? e : 0.1);
    return [
      [-halfW, 0],
      [halfW, 0],
    ];
  }

  if (profile === 'ribbon') {
    const halfW = d + e;
    const thick = Math.max(0.003, d * 0.12);
    return [
      [-halfW, -thick],
      [halfW, -thick],
      [halfW, thick],
      [-halfW, thick],
    ];
  }

  if (profile === 'flat') {
    const halfW = d + e * 0.85;
    const halfH = Math.max(0.006, d * 0.45);
    const ch = Math.min(halfH * 0.45, halfW * 0.25);
    return [
      [-halfW + ch, -halfH],
      [halfW - ch, -halfH],
      [halfW, -halfH + ch],
      [halfW, halfH - ch],
      [halfW - ch, halfH],
      [-halfW + ch, halfH],
      [-halfW, halfH - ch],
      [-halfW, -halfH + ch],
    ];
  }

  if (profile === 'square') {
    const halfW = d + e * 0.5;
    const halfH = d + e * 0.5;
    return [
      [-halfW, -halfH],
      [halfW, -halfH],
      [halfW, halfH],
      [-halfW, halfH],
    ];
  }

  // 'round' (smooth tube/cable/pipe)
  const sides = Math.max(3, Math.min(24, Math.round(bevelResolution)));
  const out: Array<[number, number]> = [];
  for (let i = 0; i < sides; i++) {
    const a = (i / sides) * Math.PI * 2;
    out.push([Math.cos(a) * d, Math.sin(a) * d]);
  }
  return out;
}

export function generateCurveMesh(curve: CurveData): MeshData {
  const geo = curve.geometry;
  if (!geo.enabled || geo.depth <= 0.001 || curve.points.length < 2) {
    return { vertices: [], faces: [], nextVertId: 0, nextFaceId: 0 };
  }

  const samples = sampleCurve(curve);
  if (samples.length < 2) {
    return { vertices: [], faces: [], nextVertId: 0, nextFaceId: 0 };
  }

  const profile2D = buildProfilePoints(geo.profile, geo.depth, geo.extrude, geo.bevelResolution);
  const ringLen = profile2D.length;
  const cyclic = curve.cyclic && curve.points.length >= 3;
  // For cyclic curves, don't duplicate the closing ring vertices; reuse ring 0 when connecting
  const ringCount = cyclic ? samples.length - 1 : samples.length;
  if (ringCount < 2) {
    return { vertices: [], faces: [], nextVertId: 0, nextFaceId: 0 };
  }

  const totalLen = Math.max(1e-5, getCurveTotalLength(samples));
  const taperStart = Math.max(0.02, Math.min(1, geo.taperStart ?? 1));
  const taperEnd = Math.max(0.02, Math.min(1, geo.taperEnd ?? 1));

  const vertices: MeshVertex[] = [];
  const faces: MeshFace[] = [];
  let nextVertId = 0;
  let nextFaceId = 0;

  const ringStartIds: number[] = [];

  for (let r = 0; r < ringCount; r++) {
    const s = samples[r];
    // Smooth linear taper blend near start and end (leaves middle untouched!)
    let taperFactor = 1;
    if (!cyclic) {
      if (taperStart < 0.999 && s.t < 0.35) {
        const f = s.t / 0.35;
        taperFactor *= taperStart + (1 - taperStart) * f;
      }
      if (taperEnd < 0.999 && s.t > 0.65) {
        const f = (1 - s.t) / 0.35;
        taperFactor *= taperEnd + (1 - taperEnd) * f;
      }
    }
    const scale = Math.max(0.02, s.radius * taperFactor);

    ringStartIds.push(nextVertId);
    for (let k = 0; k < ringLen; k++) {
      const [pu, pv] = profile2D[k];
      const worldOffset = vAdd(
        vScale(s.binormal, pu * scale),
        vScale(s.normal, pv * scale)
      );
      vertices.push({
        id: nextVertId++,
        pos: vAdd(s.pos, worldOffset),
      });
    }
  }

  // Build quad strips between rings with clean arc-length UVs
  const isOpenProfile = geo.profile === 'plane' || ringLen === 2;
  const stripCount = isOpenProfile ? ringLen - 1 : ringLen;
  const segs = cyclic ? ringCount : ringCount - 1;
  for (let r = 0; r < segs; r++) {
    const nextR = (r + 1) % ringCount;
    const baseA = ringStartIds[r];
    const baseB = ringStartIds[nextR];
    const v0 = samples[r].arcLength / totalLen;
    const v1 = (cyclic && nextR === 0 ? totalLen : samples[nextR].arcLength) / totalLen;

    for (let k = 0; k < stripCount; k++) {
      const nk = isOpenProfile ? k + 1 : (k + 1) % ringLen;
      const u0 = k / stripCount;
      const u1 = (k + 1) / stripCount;
      const a = baseA + k;
      const b = baseA + nk;
      const c = baseB + nk;
      const d = baseB + k;
      faces.push({
        id: nextFaceId++,
        vertIds: [a, b, c, d],
        uvs: [
          [u0, v0],
          [u1, v0],
          [u1, v1],
          [u0, v1],
        ],
      });
    }
  }

  // Start & end caps for open curves
  if (!cyclic && geo.fillCaps && ringLen >= 3) {
    const startRing = ringStartIds[0];
    const startVerts: number[] = [];
    const startUvs: Array<[number, number]> = [];
    for (let k = ringLen - 1; k >= 0; k--) {
      startVerts.push(startRing + k);
      const a = (k / ringLen) * Math.PI * 2;
      startUvs.push([0.5 + Math.cos(a) * 0.45, 0.5 + Math.sin(a) * 0.45]);
    }
    faces.push({
      id: nextFaceId++,
      vertIds: startVerts,
      uvs: startUvs,
    });

    const endRing = ringStartIds[ringCount - 1];
    const endVerts: number[] = [];
    const endUvs: Array<[number, number]> = [];
    for (let k = 0; k < ringLen; k++) {
      endVerts.push(endRing + k);
      const a = (k / ringLen) * Math.PI * 2;
      endUvs.push([0.5 + Math.cos(a) * 0.45, 0.5 + Math.sin(a) * 0.45]);
    }
    faces.push({
      id: nextFaceId++,
      vertIds: endVerts,
      uvs: endUvs,
    });
  }

  return { vertices, faces, nextVertId, nextFaceId };
}

// ---------------------------------------------------------------------------
// Curve Modifier (deform any mesh along a target Curve SceneObject)
// ---------------------------------------------------------------------------
function getAxisMapping(axis: CurveDeformAxis): {
  sign: number;
  alongIdx: 0 | 1 | 2;
  uIdx: 0 | 1 | 2;
  vIdx: 0 | 1 | 2;
} {
  switch (axis) {
    case '-x':
      return { sign: -1, alongIdx: 0, uIdx: 2, vIdx: 1 };
    case 'y':
      return { sign: 1, alongIdx: 1, uIdx: 0, vIdx: 2 };
    case '-y':
      return { sign: -1, alongIdx: 1, uIdx: 0, vIdx: 2 };
    case 'z':
      return { sign: 1, alongIdx: 2, uIdx: 0, vIdx: 1 };
    case '-z':
      return { sign: -1, alongIdx: 2, uIdx: 0, vIdx: 1 };
    case 'x':
    default:
      return { sign: 1, alongIdx: 0, uIdx: 2, vIdx: 1 };
  }
}

export function applyCurveModifier(
  mesh: MeshData,
  curveObj: SceneObject,
  cfg: CurveModifierConfig,
  meshOrigin: Vec3 = [0, 0, 0]
): MeshData {
  if (!cfg.enabled || !curveObj.curveData || curveObj.curveData.points.length < 2) {
    return mesh;
  }

  const samples = sampleCurve(curveObj.curveData);
  const totalLen = getCurveTotalLength(samples);
  if (samples.length < 2 || totalLen < 1e-5) {
    return mesh;
  }

  const { sign, alongIdx, uIdx, vIdx } = getAxisMapping(cfg.deformAxis);
  const curveOrigin: Vec3 = curveObj.origin ? [...curveObj.origin] as Vec3 : [0, 0, 0];
  const curveRot = getObjectRotation(curveObj);
  const curveScale = getObjectScale(curveObj);

  // Measure mesh extent along deform axis (centered around meshOrigin)
  let minAlong = Infinity;
  let maxAlong = -Infinity;
  for (const v of mesh.vertices) {
    const val = (v.pos[alongIdx] - meshOrigin[alongIdx]) * sign;
    if (val < minAlong) minAlong = val;
    if (val > maxAlong) maxAlong = val;
  }
  const span = Math.max(1e-5, maxAlong - minAlong);
  const startBase = cfg.fitToCurve ? 0 : minAlong;
  const stretch = cfg.fitToCurve ? totalLen / span : 1;

  const newVertices = mesh.vertices.map((v) => {
    const localX = v.pos[0] - meshOrigin[0];
    const localY = v.pos[1] - meshOrigin[1];
    const localZ = v.pos[2] - meshOrigin[2];
    const localVec: Vec3 = [localX, localY, localZ];

    const alongRaw = localVec[alongIdx] * sign;
    const dist = cfg.fitToCurve
      ? (alongRaw - minAlong) * stretch + cfg.offset
      : (alongRaw - startBase) + cfg.offset;

    const frame = evaluateCurveAtDistance(samples, dist, curveObj.curveData!.cyclic);
    const radiusScale = cfg.useRadius ? Math.max(0.01, frame.radius) : 1;
    const uCoord = localVec[uIdx] * radiusScale;
    const vCoord = localVec[vIdx] * radiusScale;

    let binormal = frame.binormal;
    let normal = frame.normal;
    const extraTwist = cfg.useTwist ? cfg.twistOffset * frame.t : 0;
    if (Math.abs(extraTwist) > 1e-6) {
      binormal = rotateAroundAxis(binormal, frame.tangent, extraTwist);
      normal = rotateAroundAxis(normal, frame.tangent, extraTwist);
    }

    // Position in curve object's local space
    const curveLocalPos = vAdd(
      frame.pos,
      vAdd(vScale(binormal, uCoord), vScale(normal, vCoord))
    );

    // Transform from curve local space -> world space (respect curve scale, rotation, origin!)
    const scaled: Vec3 = [
      curveLocalPos[0] * curveScale[0],
      curveLocalPos[1] * curveScale[1],
      curveLocalPos[2] * curveScale[2],
    ];
    const worldPos = vAdd(curveOrigin, rotateEulerXYZ(scaled, curveRot));

    return {
      ...v,
      pos: worldPos,
    };
  });

  return {
    ...mesh,
    vertices: newVertices,
  };
}

/** Converts a world-space point into a Curve object's local space (inverse origin/rotation/scale). */
export function worldToCurveLocal(worldPos: Vec3, curveObj: Pick<SceneObject, 'origin' | 'rotation' | 'scale'>): Vec3 {
  const origin: Vec3 = curveObj.origin ? [...curveObj.origin] as Vec3 : [0, 0, 0];
  const rot = getObjectRotation(curveObj);
  const sc = getObjectScale(curveObj);
  const rel = vSub(worldPos, origin);
  const unrot = inverseRotateEulerXYZ(rel, rot);
  return [
    Math.abs(sc[0]) > 1e-6 ? unrot[0] / sc[0] : unrot[0],
    Math.abs(sc[1]) > 1e-6 ? unrot[1] / sc[1] : unrot[1],
    Math.abs(sc[2]) > 1e-6 ? unrot[2] / sc[2] : unrot[2],
  ];
}

// ---------------------------------------------------------------------------
// Curve Loft Tool (Blender-style Loft / Skinning across 2+ Curve objects)
// ---------------------------------------------------------------------------
export interface CurveLoftOptions {
  /** Resolution along each curve profile (number of quad segments across U). */
  segmentsU: number;
  /** Subdivisions between each consecutive pair of curves (along V). */
  segmentsV: number;
  /** Smooth Catmull-Rom interpolation across 3+ curves instead of linear skinning. */
  smoothInterp: boolean;
  /** Close loft surface from the last curve back to the first curve. */
  cyclicV: boolean;
  /** Automatically order selected curves sequentially along their main spatial axis. */
  autoSort: boolean;
  /** Automatically flip curve direction (and align cyclic seam) to prevent twisting. */
  autoFlip: boolean;
  /** Close start and end caps when profiles are closed loops and cyclicV is off. */
  fillCaps: boolean;
}

export const DEFAULT_CURVE_LOFT_OPTIONS: CurveLoftOptions = {
  segmentsU: 20,
  segmentsV: 2,
  smoothInterp: true,
  cyclicV: false,
  autoSort: true,
  autoFlip: true,
  fillCaps: false,
};

export function curveLocalToWorld(pos: Vec3, curveObj: Pick<SceneObject, 'origin' | 'rotation' | 'scale'>): Vec3 {
  const origin: Vec3 = curveObj.origin ? ([...curveObj.origin] as Vec3) : [0, 0, 0];
  const rot = getObjectRotation(curveObj);
  const sc = getObjectScale(curveObj);
  const scaled: Vec3 = [pos[0] * sc[0], pos[1] * sc[1], pos[2] * sc[2]];
  return vAdd(origin, rotateEulerXYZ(scaled, rot));
}

function resamplePolylineUniform(
  pts: Vec3[],
  targetCount: number,
  cyclic: boolean
): Vec3[] {
  if (pts.length === 0) return Array.from({ length: targetCount }, () => [0, 0, 0] as Vec3);
  if (pts.length === 1) return Array.from({ length: targetCount }, () => [...pts[0]] as Vec3);

  const closedPts = cyclic ? [...pts, pts[0]] : pts;
  const arc: number[] = [0];
  for (let i = 1; i < closedPts.length; i++) {
    arc.push(arc[i - 1] + vLen(vSub(closedPts[i], closedPts[i - 1])));
  }
  const totalLen = arc[arc.length - 1];
  if (totalLen < 1e-6) {
    return Array.from({ length: targetCount }, () => [...pts[0]] as Vec3);
  }

  const out: Vec3[] = [];
  const denom = cyclic ? targetCount : Math.max(1, targetCount - 1);
  let seg = 0;
  for (let i = 0; i < targetCount; i++) {
    const d = (i / denom) * totalLen;
    while (seg < closedPts.length - 2 && arc[seg + 1] < d) seg++;
    const segLen = Math.max(1e-8, arc[seg + 1] - arc[seg]);
    const f = Math.max(0, Math.min(1, (d - arc[seg]) / segLen));
    out.push(vLerp(closedPts[seg], closedPts[seg + 1], f));
  }
  return out;
}

function computeCentroid(pts: Vec3[]): Vec3 {
  if (pts.length === 0) return [0, 0, 0];
  let x = 0, y = 0, z = 0;
  for (const p of pts) {
    x += p[0];
    y += p[1];
    z += p[2];
  }
  const n = pts.length;
  return [x / n, y / n, z / n];
}

function distSqSum(a: Vec3[], b: Vec3[]): number {
  let sum = 0;
  const n = Math.min(a.length, b.length);
  for (let i = 0; i < n; i++) {
    const dx = a[i][0] - b[i][0];
    const dy = a[i][1] - b[i][1];
    const dz = a[i][2] - b[i][2];
    sum += dx * dx + dy * dy + dz * dz;
  }
  return sum;
}

export type CurveLoftResult =
  | { error: string }
  | { mesh: MeshData; curveCount: number; vertexCount: number; faceCount: number };

/**
 * Generates an all-quad lofted surface mesh spanning 2 or more Curve objects in world space.
 */
export function loftCurvesToMesh(
  curveObjects: SceneObject[],
  options: Partial<CurveLoftOptions> = {}
): CurveLoftResult {
  const opts: CurveLoftOptions = { ...DEFAULT_CURVE_LOFT_OPTIONS, ...options };
  const validCurves = curveObjects.filter(
    (obj) => obj.curveData && obj.curveData.points.length >= 2
  );
  if (validCurves.length < 2) {
    return { error: 'Loft membutuhkan minimal 2 objek Curve.' };
  }

  const segU = Math.max(2, Math.min(64, Math.round(opts.segmentsU)));
  const segV = Math.max(1, Math.min(20, Math.round(opts.segmentsV)));
  const allCyclic = validCurves.every((c) => Boolean(c.curveData!.cyclic && c.curveData!.points.length >= 3));
  const cyclicU = allCyclic;
  const colCount = cyclicU ? segU : segU + 1;

  // 1. Sample every curve in world space and resample uniformly along arc length
  let profiles: Array<{ pts: Vec3[]; centroid: Vec3; name: string }> = validCurves.map((obj) => {
    const cd = obj.curveData!;
    const rawSamples = sampleCurve({ ...cd, resolution: Math.max(cd.resolution, 16) });
    // If cyclic, drop the duplicated closing endpoint before resampling
    const baseSamples =
      cd.cyclic && cd.points.length >= 3 && rawSamples.length > 1
        ? rawSamples.slice(0, -1)
        : rawSamples;
    const worldPts = baseSamples.map((s) => curveLocalToWorld(s.pos, obj));
    const resampled = resamplePolylineUniform(worldPts, colCount, cyclicU);
    return {
      pts: resampled,
      centroid: computeCentroid(resampled),
      name: obj.name,
    };
  });

  // 2. Optional Auto-Sort sequentially along principal axis / nearest neighbor chain
  if (opts.autoSort && profiles.length >= 3) {
    let minX = Infinity, maxX = -Infinity;
    let minY = Infinity, maxY = -Infinity;
    let minZ = Infinity, maxZ = -Infinity;
    for (const pr of profiles) {
      if (pr.centroid[0] < minX) minX = pr.centroid[0];
      if (pr.centroid[0] > maxX) maxX = pr.centroid[0];
      if (pr.centroid[1] < minY) minY = pr.centroid[1];
      if (pr.centroid[1] > maxY) maxY = pr.centroid[1];
      if (pr.centroid[2] < minZ) minZ = pr.centroid[2];
      if (pr.centroid[2] > maxZ) maxZ = pr.centroid[2];
    }
    const spans = [maxX - minX, maxY - minY, maxZ - minZ];
    const axis = spans[0] >= spans[1] && spans[0] >= spans[2] ? 0 : spans[1] >= spans[2] ? 1 : 2;
    let startIdx = 0;
    for (let i = 1; i < profiles.length; i++) {
      if (profiles[i].centroid[axis] < profiles[startIdx].centroid[axis]) startIdx = i;
    }
    const ordered: typeof profiles = [profiles[startIdx]];
    const remaining = profiles.filter((_, idx) => idx !== startIdx);
    while (remaining.length > 0) {
      const last = ordered[ordered.length - 1].centroid;
      let bestIdx = 0;
      let bestDist = Infinity;
      for (let i = 0; i < remaining.length; i++) {
        const d = vLen(vSub(remaining[i].centroid, last));
        if (d < bestDist) {
          bestDist = d;
          bestIdx = i;
        }
      }
      ordered.push(remaining.splice(bestIdx, 1)[0]);
    }
    profiles = ordered;
  }

  // 3. Optional Auto-Flip & cyclic seam alignment to prevent twisting
  if (opts.autoFlip) {
    for (let i = 1; i < profiles.length; i++) {
      const prev = profiles[i - 1].pts;
      const curr = profiles[i].pts;
      const rev = [...curr].reverse();
      if (!cyclicU) {
        if (distSqSum(prev, rev) < distSqSum(prev, curr)) {
          profiles[i].pts = rev;
        }
      } else {
        let bestScore = Infinity;
        let bestPts = curr;
        const n = curr.length;
        for (const candidate of [curr, rev]) {
          for (let shift = 0; shift < n; shift++) {
            const shifted = candidate.map((_, k) => candidate[(k + shift) % n]);
            const score = distSqSum(prev, shifted);
            if (score < bestScore) {
              bestScore = score;
              bestPts = shifted;
            }
          }
        }
        profiles[i].pts = bestPts;
      }
    }
  }

  // 4. Interpolate loft rows across profiles
  const cyclicV = opts.cyclicV && profiles.length >= 3;
  const numProfiles = profiles.length;
  const spanCount = cyclicV ? numProfiles : numProfiles - 1;
  const useSmooth = opts.smoothInterp && numProfiles >= 3;

  const rows: Vec3[][] = [];
  for (let i = 0; i < spanCount; i++) {
    const p1 = profiles[i].pts;
    const p2 = profiles[(i + 1) % numProfiles].pts;
    const p0 = cyclicV ? profiles[(i - 1 + numProfiles) % numProfiles].pts : profiles[Math.max(0, i - 1)].pts;
    const p3 = cyclicV ? profiles[(i + 2) % numProfiles].pts : profiles[Math.min(numProfiles - 1, i + 2)].pts;

    for (let s = 0; s < segV; s++) {
      const t = s / segV;
      if (s === 0) {
        rows.push(p1.map((pt) => [...pt] as Vec3));
      } else if (useSmooth) {
        const row: Vec3[] = [];
        for (let k = 0; k < colCount; k++) {
          row.push(catmullRom(p0[k], p1[k], p2[k], p3[k], t));
        }
        rows.push(row);
      } else {
        const row: Vec3[] = [];
        for (let k = 0; k < colCount; k++) {
          row.push(vLerp(p1[k], p2[k], t));
        }
        rows.push(row);
      }
    }
  }
  if (!cyclicV) {
    rows.push(profiles[numProfiles - 1].pts.map((pt) => [...pt] as Vec3));
  }

  // 5. Emit vertices and quad faces with clean UV coordinates
  const rowCount = rows.length;
  const vertices: MeshVertex[] = [];
  const faces: MeshFace[] = [];
  let nextVertId = 0;
  let nextFaceId = 0;

  for (let r = 0; r < rowCount; r++) {
    for (let c = 0; c < colCount; c++) {
      vertices.push({ id: nextVertId++, pos: rows[r][c] });
    }
  }

  const rowSegs = cyclicV ? rowCount : rowCount - 1;
  const colSegs = cyclicU ? colCount : colCount - 1;
  for (let r = 0; r < rowSegs; r++) {
    const nextR = (r + 1) % rowCount;
    const v0 = r / Math.max(1, rowSegs);
    const v1 = (r + 1) / Math.max(1, rowSegs);
    for (let c = 0; c < colSegs; c++) {
      const nextC = cyclicU ? (c + 1) % colCount : c + 1;
      const u0 = c / Math.max(1, colSegs);
      const u1 = (c + 1) / Math.max(1, colSegs);
      const a = r * colCount + c;
      const b = r * colCount + nextC;
      const cIdx = nextR * colCount + nextC;
      const d = nextR * colCount + c;
      faces.push({
        id: nextFaceId++,
        vertIds: [a, b, cIdx, d],
        uvs: [
          [u0, v0],
          [u1, v0],
          [u1, v1],
          [u0, v1],
        ],
      });
    }
  }

  // 6. Optional end caps for closed profiles when open along V
  if (cyclicU && !cyclicV && opts.fillCaps && colCount >= 3) {
    const startVerts: number[] = [];
    const startUvs: Array<[number, number]> = [];
    for (let c = colCount - 1; c >= 0; c--) {
      startVerts.push(c);
      const a = (c / colCount) * Math.PI * 2;
      startUvs.push([0.5 + Math.cos(a) * 0.45, 0.5 + Math.sin(a) * 0.45]);
    }
    faces.push({ id: nextFaceId++, vertIds: startVerts, uvs: startUvs });

    const endBase = (rowCount - 1) * colCount;
    const endVerts: number[] = [];
    const endUvs: Array<[number, number]> = [];
    for (let c = 0; c < colCount; c++) {
      endVerts.push(endBase + c);
      const a = (c / colCount) * Math.PI * 2;
      endUvs.push([0.5 + Math.cos(a) * 0.45, 0.5 + Math.sin(a) * 0.45]);
    }
    faces.push({ id: nextFaceId++, vertIds: endVerts, uvs: endUvs });
  }

  return {
    mesh: { vertices, faces, nextVertId, nextFaceId },
    curveCount: validCurves.length,
    vertexCount: vertices.length,
    faceCount: faces.length,
  };
}

