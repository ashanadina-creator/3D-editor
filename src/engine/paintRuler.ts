export type RulerShape = 'straight' | 'ellipse' | 'rect' | 'triangle' | 'frenchCurve';

export type FrenchCurveVariant = 'sCurve' | 'cCurve' | 'wave';

export interface RulerState {
  id: string;
  name: string;
  enabled: boolean;
  shape: RulerShape;
  cx: number;
  cy: number;
  width: number;
  height: number;
  rotation: number; // degrees
  cornerRadius: number;
  flipSide: boolean;
  snap: boolean;
  snapRadius: number; // canvas px
  locked: boolean;
  lockAspect: boolean;
  curveVariant: FrenchCurveVariant;
  opacity: number; // 0.25..1
}

export const RULER_SHAPES: Array<{ id: RulerShape; label: string; shortLabel: string }> = [
  { id: 'straight', label: 'Garis Lurus', shortLabel: 'Lurus' },
  { id: 'ellipse', label: 'Elips / Lingkaran', shortLabel: 'Elips' },
  { id: 'rect', label: 'Persegi / Box', shortLabel: 'Kotak' },
  { id: 'triangle', label: 'Segitiga', shortLabel: 'Segitiga' },
  { id: 'frenchCurve', label: 'Kurva Prancis', shortLabel: 'Kurva' },
];

export const FRENCH_CURVE_VARIANTS: Array<{ id: FrenchCurveVariant; label: string }> = [
  { id: 'sCurve', label: 'Kurva S' },
  { id: 'cCurve', label: 'Kurva C' },
  { id: 'wave', label: 'Gelombang' },
];

export const DEFAULT_RULER_STATE: RulerState = {
  id: 'ruler-1',
  name: 'Ruler 1',
  enabled: true,
  shape: 'straight',
  cx: 512,
  cy: 512,
  width: 680,
  height: 360,
  rotation: 0,
  cornerRadius: 28,
  flipSide: false,
  snap: true,
  snapRadius: 64,
  locked: false,
  lockAspect: false,
  curveVariant: 'sCurve',
  opacity: 0.9,
};

export function createRulerState(
  id: string,
  name: string,
  overrides?: Partial<RulerState>
): RulerState {
  return {
    ...DEFAULT_RULER_STATE,
    ...overrides,
    id,
    name,
    enabled: overrides?.enabled ?? true,
  };
}

export interface Point2D {
  x: number;
  y: number;
}

const WORLD_BOUND = 2560;

export function toRulerLocal(pt: Point2D, ruler: RulerState): Point2D {
  const rad = (-ruler.rotation * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const dx = pt.x - ruler.cx;
  const dy = pt.y - ruler.cy;
  return {
    x: dx * cos - dy * sin,
    y: dx * sin + dy * cos,
  };
}

export function toRulerWorld(localPt: Point2D, ruler: RulerState): Point2D {
  const rad = (ruler.rotation * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  return {
    x: ruler.cx + localPt.x * cos - localPt.y * sin,
    y: ruler.cy + localPt.x * sin + localPt.y * cos,
  };
}

function cubicBezier(p0: Point2D, p1: Point2D, p2: Point2D, p3: Point2D, t: number): Point2D {
  const mt = 1 - t;
  const mt2 = mt * mt;
  const t2 = t * t;
  return {
    x: mt2 * mt * p0.x + 3 * mt2 * t * p1.x + 3 * mt * t2 * p2.x + t2 * t * p3.x,
    y: mt2 * mt * p0.y + 3 * mt2 * t * p1.y + 3 * mt * t2 * p2.y + t2 * t * p3.y,
  };
}

export function getFrenchCurveControlPoints(
  width: number,
  height: number,
  variant: FrenchCurveVariant
): [Point2D, Point2D, Point2D, Point2D] {
  const hw = Math.max(40, width * 0.5);
  const hh = Math.max(24, height * 0.5);
  if (variant === 'cCurve') {
    return [
      { x: -hw, y: hh * 0.55 },
      { x: -hw * 0.35, y: -hh * 1.15 },
      { x: hw * 0.35, y: -hh * 1.15 },
      { x: hw, y: hh * 0.55 },
    ];
  }
  if (variant === 'wave') {
    return [
      { x: -hw, y: hh * 0.15 },
      { x: -hw * 0.35, y: -hh * 0.85 },
      { x: hw * 0.35, y: hh * 0.85 },
      { x: hw, y: -hh * 0.15 },
    ];
  }
  // Classic Sketchbook Pro French S-curve
  return [
    { x: -hw, y: hh * 0.65 },
    { x: -hw * 0.45, y: -hh * 1.25 },
    { x: hw * 0.25, y: hh * 1.05 },
    { x: hw, y: -hh * 0.45 },
  ];
}

export function sampleFrenchCurvePoints(
  width: number,
  height: number,
  variant: FrenchCurveVariant,
  segments = 72
): Point2D[] {
  const [p0, p1, p2, p3] = getFrenchCurveControlPoints(width, height, variant);
  const pts: Point2D[] = [];
  for (let i = 0; i <= segments; i++) {
    pts.push(cubicBezier(p0, p1, p2, p3, i / segments));
  }
  return pts;
}

export function getTriangleVertices(width: number, height: number): [Point2D, Point2D, Point2D] {
  const hw = Math.max(24, width * 0.5);
  const hh = Math.max(24, height * 0.5);
  return [
    { x: 0, y: -hh },
    { x: hw, y: hh },
    { x: -hw, y: hh },
  ];
}

function closestPointOnSegment(p: Point2D, a: Point2D, b: Point2D): { point: Point2D; dist: number } {
  const abx = b.x - a.x;
  const aby = b.y - a.y;
  const lenSq = abx * abx + aby * aby;
  let t = 0;
  if (lenSq > 1e-8) {
    t = ((p.x - a.x) * abx + (p.y - a.y) * aby) / lenSq;
    if (t < 0) t = 0;
    else if (t > 1) t = 1;
  }
  const cx = a.x + abx * t;
  const cy = a.y + aby * t;
  return { point: { x: cx, y: cy }, dist: Math.hypot(p.x - cx, p.y - cy) };
}

function closestPointOnEllipse(localPt: Point2D, rx: number, ry: number): Point2D {
  const a = Math.max(10, rx);
  const b = Math.max(10, ry);
  const sx = localPt.x < 0 ? -1 : 1;
  const sy = localPt.y < 0 ? -1 : 1;
  const px = Math.abs(localPt.x);
  const py = Math.abs(localPt.y);

  if (px < 1e-5 && py < 1e-5) {
    return a <= b ? { x: a, y: 0 } : { x: 0, y: b };
  }

  let t = Math.atan2(a * py, b * px);
  for (let i = 0; i < 6; i++) {
    const cos = Math.cos(t);
    const sin = Math.sin(t);
    const ex = a * cos;
    const ey = b * sin;
    const f = (ex - px) * (-a * sin) + (ey - py) * (b * cos);
    const df =
      (-a * sin) * (-a * sin) +
      (ex - px) * (-a * cos) +
      (b * cos) * (b * cos) +
      (ey - py) * (-b * sin);
    if (Math.abs(df) < 1e-8) break;
    const nextT = t - f / df;
    t = Math.max(0, Math.min(Math.PI * 0.5, nextT));
  }
  return {
    x: sx * a * Math.cos(t),
    y: sy * b * Math.sin(t),
  };
}

function closestPointOnRoundedRect(localPt: Point2D, width: number, height: number, cornerRadius: number): Point2D {
  const hw = Math.max(12, width * 0.5);
  const hh = Math.max(12, height * 0.5);
  const r = Math.max(0, Math.min(cornerRadius, hw, hh));
  const ix = hw - r;
  const iy = hh - r;

  const ax = Math.abs(localPt.x);
  const ay = Math.abs(localPt.y);
  const sx = localPt.x < 0 ? -1 : 1;
  const sy = localPt.y < 0 ? -1 : 1;

  // Inside corner arc quadrant
  if (ax > ix && ay > iy && r > 0) {
    const dx = ax - ix;
    const dy = ay - iy;
    const len = Math.hypot(dx, dy);
    if (len < 1e-6) {
      return { x: sx * (ix + r * Math.SQRT1_2), y: sy * (iy + r * Math.SQRT1_2) };
    }
    return {
      x: sx * (ix + (dx / len) * r),
      y: sy * (iy + (dy / len) * r),
    };
  }

  // Project to nearest straight edge
  const dxEdge = hw - ax;
  const dyEdge = hh - ay;
  if (ax > hw && ay <= iy) {
    return { x: sx * hw, y: localPt.y };
  }
  if (ay > hh && ax <= ix) {
    return { x: localPt.x, y: sy * hh };
  }
  if (Math.abs(dxEdge) <= Math.abs(dyEdge)) {
    return { x: sx * hw, y: Math.max(-iy, Math.min(iy, localPt.y)) };
  }
  return { x: Math.max(-ix, Math.min(ix, localPt.x)), y: sy * hh };
}

export function getRulerDistanceAndSnap(
  worldPt: Point2D,
  ruler: RulerState
): { dist: number; snapped: Point2D } {
  const local = toRulerLocal(worldPt, ruler);
  let bestLocal: Point2D = local;
  let bestDist = Infinity;

  if (ruler.shape === 'straight') {
    bestLocal = { x: local.x, y: 0 };
    bestDist = Math.abs(local.y);
  } else if (ruler.shape === 'ellipse') {
    bestLocal = closestPointOnEllipse(local, ruler.width * 0.5, ruler.height * 0.5);
    bestDist = Math.hypot(local.x - bestLocal.x, local.y - bestLocal.y);
  } else if (ruler.shape === 'rect') {
    bestLocal = closestPointOnRoundedRect(local, ruler.width, ruler.height, ruler.cornerRadius);
    bestDist = Math.hypot(local.x - bestLocal.x, local.y - bestLocal.y);
  } else if (ruler.shape === 'triangle') {
    const verts = getTriangleVertices(ruler.width, ruler.height);
    for (let i = 0; i < 3; i++) {
      const a = verts[i];
      const b = verts[(i + 1) % 3];
      const res = closestPointOnSegment(local, a, b);
      if (res.dist < bestDist) {
        bestDist = res.dist;
        bestLocal = res.point;
      }
    }
  } else if (ruler.shape === 'frenchCurve') {
    const pts = sampleFrenchCurvePoints(ruler.width, ruler.height, ruler.curveVariant, 80);
    // Allow horizontal straight extensions beyond the curve ends so strokes snap seamlessly
    const first = pts[0];
    const last = pts[pts.length - 1];
    if (local.x < first.x) {
      bestLocal = { x: local.x, y: first.y };
      bestDist = Math.abs(local.y - first.y);
    } else if (local.x > last.x) {
      bestLocal = { x: local.x, y: last.y };
      bestDist = Math.abs(local.y - last.y);
    }
    for (let i = 0; i < pts.length - 1; i++) {
      const res = closestPointOnSegment(local, pts[i], pts[i + 1]);
      if (res.dist < bestDist) {
        bestDist = res.dist;
        bestLocal = res.point;
      }
    }
  }

  return {
    dist: bestDist,
    snapped: toRulerWorld(bestLocal, ruler),
  };
}

function traceRoundedRectLocal(ctx: CanvasRenderingContext2D, width: number, height: number, cornerRadius: number) {
  const hw = Math.max(12, width * 0.5);
  const hh = Math.max(12, height * 0.5);
  const r = Math.max(0, Math.min(cornerRadius, hw, hh));
  ctx.moveTo(-hw + r, -hh);
  ctx.lineTo(hw - r, -hh);
  if (r > 0) ctx.arcTo(hw, -hh, hw, -hh + r, r);
  ctx.lineTo(hw, hh - r);
  if (r > 0) ctx.arcTo(hw, hh, hw - r, hh, r);
  ctx.lineTo(-hw + r, hh);
  if (r > 0) ctx.arcTo(-hw, hh, -hw, hh - r, r);
  ctx.lineTo(-hw, -hh + r);
  if (r > 0) ctx.arcTo(-hw, -hh, -hw + r, -hh, r);
  ctx.closePath();
}

export function getRoundedRectSvgPath(width: number, height: number, cornerRadius: number): string {
  const hw = Math.max(12, width * 0.5);
  const hh = Math.max(12, height * 0.5);
  const r = Math.max(0, Math.min(cornerRadius, hw, hh));
  if (r <= 0.1) {
    return `M ${-hw} ${-hh} L ${hw} ${-hh} L ${hw} ${hh} L ${-hw} ${hh} Z`;
  }
  return [
    `M ${-hw + r} ${-hh}`,
    `L ${hw - r} ${-hh}`,
    `A ${r} ${r} 0 0 1 ${hw} ${-hh + r}`,
    `L ${hw} ${hh - r}`,
    `A ${r} ${r} 0 0 1 ${hw - r} ${hh}`,
    `L ${-hw + r} ${hh}`,
    `A ${r} ${r} 0 0 1 ${-hw} ${hh - r}`,
    `L ${-hw} ${-hh + r}`,
    `A ${r} ${r} 0 0 1 ${-hw + r} ${-hh}`,
    'Z',
  ].join(' ');
}

export function getFrenchCurveSvgPath(width: number, height: number, variant: FrenchCurveVariant): string {
  const [p0, p1, p2, p3] = getFrenchCurveControlPoints(width, height, variant);
  return `M ${p0.x} ${p0.y} C ${p1.x} ${p1.y}, ${p2.x} ${p2.y}, ${p3.x} ${p3.y}`;
}

/**
 * Applies a hard Canvas 2D clipping mask matching the active ruler shape.
 * Must be called inside a ctx.save() / ctx.restore() block.
 * Strokes will never cross onto the blocked side of the ruler.
 */
export function applyRulerClip(ctx: CanvasRenderingContext2D, ruler: RulerState) {
  if (!ruler.enabled) return;

  ctx.translate(ruler.cx, ruler.cy);
  ctx.rotate((ruler.rotation * Math.PI) / 180);

  if (ruler.shape === 'straight') {
    ctx.beginPath();
    if (!ruler.flipSide) {
      // Allow drawing above the active edge (y <= 0); ruler body sits below (y >= 0)
      ctx.rect(-WORLD_BOUND, -WORLD_BOUND, WORLD_BOUND * 2, WORLD_BOUND);
    } else {
      // Allow drawing below the active edge (y >= 0); ruler body sits above (y <= 0)
      ctx.rect(-WORLD_BOUND, 0, WORLD_BOUND * 2, WORLD_BOUND);
    }
    ctx.clip();
  } else if (ruler.shape === 'ellipse') {
    const rx = Math.max(10, ruler.width * 0.5);
    const ry = Math.max(10, ruler.height * 0.5);
    ctx.beginPath();
    if (ruler.flipSide) {
      // Paint OUTSIDE the ellipse stencil
      ctx.rect(-WORLD_BOUND, -WORLD_BOUND, WORLD_BOUND * 2, WORLD_BOUND * 2);
      ctx.moveTo(rx, 0);
      ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
      ctx.clip('evenodd');
    } else {
      // Paint INSIDE the ellipse stencil
      ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
      ctx.clip();
    }
  } else if (ruler.shape === 'rect') {
    ctx.beginPath();
    if (ruler.flipSide) {
      ctx.rect(-WORLD_BOUND, -WORLD_BOUND, WORLD_BOUND * 2, WORLD_BOUND * 2);
      traceRoundedRectLocal(ctx, ruler.width, ruler.height, ruler.cornerRadius);
      ctx.clip('evenodd');
    } else {
      traceRoundedRectLocal(ctx, ruler.width, ruler.height, ruler.cornerRadius);
      ctx.clip();
    }
  } else if (ruler.shape === 'triangle') {
    const [v0, v1, v2] = getTriangleVertices(ruler.width, ruler.height);
    ctx.beginPath();
    if (ruler.flipSide) {
      ctx.rect(-WORLD_BOUND, -WORLD_BOUND, WORLD_BOUND * 2, WORLD_BOUND * 2);
      ctx.moveTo(v0.x, v0.y);
      ctx.lineTo(v1.x, v1.y);
      ctx.lineTo(v2.x, v2.y);
      ctx.closePath();
      ctx.clip('evenodd');
    } else {
      ctx.moveTo(v0.x, v0.y);
      ctx.lineTo(v1.x, v1.y);
      ctx.lineTo(v2.x, v2.y);
      ctx.closePath();
      ctx.clip();
    }
  } else if (ruler.shape === 'frenchCurve') {
    const pts = sampleFrenchCurvePoints(ruler.width, ruler.height, ruler.curveVariant, 80);
    const first = pts[0];
    const last = pts[pts.length - 1];
    const farY = ruler.flipSide ? WORLD_BOUND : -WORLD_BOUND;
    ctx.beginPath();
    ctx.moveTo(-WORLD_BOUND, first.y);
    for (let i = 0; i < pts.length; i++) {
      ctx.lineTo(pts[i].x, pts[i].y);
    }
    ctx.lineTo(WORLD_BOUND, last.y);
    ctx.lineTo(WORLD_BOUND, farY);
    ctx.lineTo(-WORLD_BOUND, farY);
    ctx.closePath();
    ctx.clip();
  }

  // Restore transform so subsequent stroke coordinates remain in canvas world space!
  ctx.rotate((-ruler.rotation * Math.PI) / 180);
  ctx.translate(-ruler.cx, -ruler.cy);
}

/**
 * Finds the closest snappable ruler edge among all active rulers.
 * If preferredId is provided, snaps directly to that ruler while dragging.
 */
export function findNearestRulerSnap(
  worldPt: Point2D,
  rulers: RulerState[],
  preferredId?: string | null
): { rulerId: string; dist: number; snapped: Point2D } | null {
  if (preferredId) {
    const target = rulers.find(r => r.id === preferredId && r.enabled && r.snap);
    if (!target) return null;
    const res = getRulerDistanceAndSnap(worldPt, target);
    return { rulerId: target.id, dist: res.dist, snapped: res.snapped };
  }
  let best: { rulerId: string; dist: number; snapped: Point2D } | null = null;
  for (let i = 0; i < rulers.length; i++) {
    const r = rulers[i];
    if (!r.enabled || !r.snap) continue;
    const res = getRulerDistanceAndSnap(worldPt, r);
    if (!best || res.dist < best.dist) {
      best = { rulerId: r.id, dist: res.dist, snapped: res.snapped };
    }
  }
  return best;
}

/**
 * Applies the intersection clip of all enabled rulers in sequence.
 */
export function applyMultipleRulerClips(ctx: CanvasRenderingContext2D, rulers: RulerState[]) {
  for (let i = 0; i < rulers.length; i++) {
    const r = rulers[i];
    if (r.enabled) applyRulerClip(ctx, r);
  }
}

function isPointInsideRoundedRectLocal(lx: number, ly: number, width: number, height: number, cornerRadius: number): boolean {
  const hw = Math.max(12, width * 0.5);
  const hh = Math.max(12, height * 0.5);
  const r = Math.max(0, Math.min(cornerRadius, hw, hh));
  const ax = Math.abs(lx);
  const ay = Math.abs(ly);
  if (ax > hw || ay > hh) return false;
  const ix = hw - r;
  const iy = hh - r;
  if (ax <= ix || ay <= iy) return true;
  const dx = ax - ix;
  const dy = ay - iy;
  return dx * dx + dy * dy <= r * r;
}

function isPointInsideTriangleLocal(lx: number, ly: number, v0: Point2D, v1: Point2D, v2: Point2D): boolean {
  const d1 = (lx - v1.x) * (v0.y - v1.y) - (v0.x - v1.x) * (ly - v1.y);
  const d2 = (lx - v2.x) * (v1.y - v2.y) - (v1.x - v2.x) * (ly - v2.y);
  const d3 = (lx - v0.x) * (v2.y - v0.y) - (v2.x - v0.x) * (ly - v0.y);
  const hasNeg = d1 < 0 || d2 < 0 || d3 < 0;
  const hasPos = d1 > 0 || d2 > 0 || d3 > 0;
  return !(hasNeg && hasPos);
}

interface PreparedRuler {
  ruler: RulerState;
  cosNeg: number;
  sinNeg: number;
  triVerts: [Point2D, Point2D, Point2D] | null;
  curvePts: Point2D[] | null;
}

function prepareRulersForSDF(rulers: RulerState[]): PreparedRuler[] {
  const out: PreparedRuler[] = [];
  for (let i = 0; i < rulers.length; i++) {
    const r = rulers[i];
    if (!r.enabled) continue;
    const rad = (-r.rotation * Math.PI) / 180;
    out.push({
      ruler: r,
      cosNeg: Math.cos(rad),
      sinNeg: Math.sin(rad),
      triVerts: r.shape === 'triangle' ? getTriangleVertices(r.width, r.height) : null,
      curvePts: r.shape === 'frenchCurve' ? sampleFrenchCurvePoints(r.width, r.height, r.curveVariant, 80) : null,
    });
  }
  return out;
}

function getFrenchCurveIntervalAtX(pts: Point2D[], lx: number): { lo: number; y: number } {
  const first = pts[0];
  const last = pts[pts.length - 1];
  if (lx <= first.x) return { lo: 0, y: first.y };
  if (lx >= last.x) return { lo: pts.length - 2, y: last.y };
  // Curve x(t) is monotonically increasing for all three variants.
  let lo = 0;
  let hi = pts.length - 1;
  while (lo + 1 < hi) {
    const mid = (lo + hi) >> 1;
    if (pts[mid].x <= lx) lo = mid;
    else hi = mid;
  }
  const a = pts[lo];
  const b = pts[hi];
  const span = b.x - a.x;
  const t = span > 1e-6 ? (lx - a.x) / span : 0;
  return { lo, y: a.y + (b.y - a.y) * t };
}

/**
 * Computes signed distance (in canvas px) to a prepared ruler edge.
 * Positive = inside allowed drawing region; negative = inside blocked region.
 */
function getPreparedRulerSignedDist(wx: number, wy: number, p: PreparedRuler, bandLimit: number): number {
  const r = p.ruler;
  const dx = wx - r.cx;
  const dy = wy - r.cy;
  const lx = dx * p.cosNeg - dy * p.sinNeg;
  const ly = dx * p.sinNeg + dy * p.cosNeg;

  if (r.shape === 'straight') {
    return r.flipSide ? ly : -ly;
  }

  if (r.shape === 'ellipse') {
    const rx = Math.max(10, r.width * 0.5);
    const ry = Math.max(10, r.height * 0.5);
    const norm = (lx * lx) / (rx * rx) + (ly * ly) / (ry * ry);
    const inside = norm <= 1;
    const closest = closestPointOnEllipse({ x: lx, y: ly }, rx, ry);
    const dist = Math.hypot(lx - closest.x, ly - closest.y);
    const signed = inside ? dist : -dist;
    return r.flipSide ? -signed : signed;
  }

  if (r.shape === 'rect') {
    const inside = isPointInsideRoundedRectLocal(lx, ly, r.width, r.height, r.cornerRadius);
    const closest = closestPointOnRoundedRect({ x: lx, y: ly }, r.width, r.height, r.cornerRadius);
    const dist = Math.hypot(lx - closest.x, ly - closest.y);
    const signed = inside ? dist : -dist;
    return r.flipSide ? -signed : signed;
  }

  if (r.shape === 'triangle' && p.triVerts) {
    const [v0, v1, v2] = p.triVerts;
    const inside = isPointInsideTriangleLocal(lx, ly, v0, v1, v2);
    let bestDist = Infinity;
    for (let i = 0; i < 3; i++) {
      const res = closestPointOnSegment({ x: lx, y: ly }, p.triVerts[i], p.triVerts[(i + 1) % 3]);
      if (res.dist < bestDist) bestDist = res.dist;
    }
    const signed = inside ? bestDist : -bestDist;
    return r.flipSide ? -signed : signed;
  }

  if (r.shape === 'frenchCurve' && p.curvePts) {
    const pts = p.curvePts;
    const { lo, y: curveY } = getFrenchCurveIntervalAtX(pts, lx);
    const inside = r.flipSide ? ly >= curveY : ly <= curveY;
    const first = pts[0];
    const last = pts[pts.length - 1];
    // Beyond curve ends, the boundary extends horizontally at first.y / last.y.
    if (lx < first.x - bandLimit) {
      const d = Math.abs(ly - first.y);
      return inside ? d : -d;
    }
    if (lx > last.x + bandLimit) {
      const d = Math.abs(ly - last.y);
      return inside ? d : -d;
    }

    let bestDist = bandLimit;
    if (lx < first.x) {
      const d = Math.abs(ly - first.y);
      if (d < bestDist) bestDist = d;
    } else if (lx > last.x) {
      const d = Math.abs(ly - last.y);
      if (d < bestDist) bestDist = d;
    }

    const pt = { x: lx, y: ly };
    const maxSegIdx = pts.length - 2;
    // Check segments outward from the binary-searched index while their x-range stays within bestDist.
    for (let i = lo; i >= 0; i--) {
      const a = pts[i];
      const b = pts[i + 1];
      if (lx - b.x > bestDist) break;
      const res = closestPointOnSegment(pt, a, b);
      if (res.dist < bestDist) bestDist = res.dist;
    }
    for (let i = lo + 1; i <= maxSegIdx; i++) {
      const a = pts[i];
      const b = pts[i + 1];
      if (a.x - lx > bestDist) break;
      const res = closestPointOnSegment(pt, a, b);
      if (res.dist < bestDist) bestDist = res.dist;
    }
    return inside ? bestDist : -bestDist;
  }

  return Infinity;
}

/**
 * Computes the intersection signed distance across all enabled rulers.
 * Positive = allowed by every ruler; negative = blocked by at least one ruler.
 */
function getIntersectionSignedDist(wx: number, wy: number, prepared: PreparedRuler[], bandLimit: number): number {
  let minDist = Infinity;
  for (let i = 0; i < prepared.length; i++) {
    const d = getPreparedRulerSignedDist(wx, wy, prepared[i], bandLimit);
    if (d < minDist) minDist = d;
  }
  return minDist;
}

/**
 * Post-processing anti-aliasing along active ruler boundaries using exact signed distance (SDF).
 * Runs purely on pixel data inside `region` with zero `ctx.filter` or offscreen mask canvases,
 * so live drawing stays fast and reliable on all desktop and mobile browsers.
 *
 * - Pixels far from every ruler edge are left 100% untouched (no blur on artwork).
 * - Pixels within `±aaWidth` of an edge receive smoothstep sub-pixel alpha coverage.
 * - Blocked-side boundary pixels (`alpha === 0`) bleed premultiplied RGB/alpha from the nearest
 *   allowed neighbor inside the edge band to eliminate hard clipping stair-steps on both sides.
 */
export function applyRulerEdgePostAA(
  ctx: CanvasRenderingContext2D,
  rulers: RulerState[],
  aaWidth: number,
  region?: { x0: number; y0: number; x1: number; y1: number },
  canvasSize = 1024
) {
  const prepared = prepareRulersForSDF(rulers);
  if (prepared.length === 0) return;

  const halfBand = Math.max(0.5, Math.min(3.0, aaWidth));
  const pad = Math.ceil(halfBand) + 2;
  const x0 = Math.max(0, Math.floor((region?.x0 ?? 0) - pad));
  const y0 = Math.max(0, Math.floor((region?.y0 ?? 0) - pad));
  const x1 = Math.min(canvasSize, Math.ceil((region?.x1 ?? canvasSize) + pad));
  const y1 = Math.min(canvasSize, Math.ceil((region?.y1 ?? canvasSize) + pad));
  const w = x1 - x0;
  const h = y1 - y0;
  if (w <= 0 || h <= 0) return;

  const imgData = ctx.getImageData(x0, y0, w, h);
  const src = new Uint8ClampedArray(imgData.data);
  const dst = imgData.data;
  const invTwoBand = 1 / (2 * halfBand);
  const reach = Math.ceil(halfBand) + 1;
  let changed = false;

  for (let ly = 0; ly < h; ly++) {
    const wy = y0 + ly + 0.5;
    const rowOff = ly * w;
    for (let lx = 0; lx < w; lx++) {
      const wx = x0 + lx + 0.5;
      const sd = getIntersectionSignedDist(wx, wy, prepared, halfBand);
      if (sd >= halfBand || sd <= -halfBand) continue;

      const t = (sd + halfBand) * invTwoBand;
      const cov = t * t * (3 - 2 * t);
      const idx = (rowOff + lx) * 4;
      const srcA = src[idx + 3];

      if (srcA > 0) {
        const nextA = Math.round(srcA * cov);
        if (nextA !== srcA) {
          dst[idx + 3] = nextA;
          changed = true;
        }
      } else if (cov > 0.01) {
        // Blocked-side boundary pixel right on the ruler edge: sample nearest allowed neighbor
        let sumW = 0;
        let sumR = 0;
        let sumG = 0;
        let sumB = 0;
        let sumA = 0;
        for (let oy = -reach; oy <= reach; oy++) {
          const ny = ly + oy;
          if (ny < 0 || ny >= h) continue;
          const nRow = ny * w;
          for (let ox = -reach; ox <= reach; ox++) {
            const nx = lx + ox;
            if (nx < 0 || nx >= w || (ox === 0 && oy === 0)) continue;
            const nIdx = (nRow + nx) * 4;
            const nA = src[nIdx + 3];
            if (nA === 0) continue;
            const distSq = ox * ox + oy * oy;
            if (distSq > reach * reach + 1) continue;
            const wt = 1 / distSq;
            sumW += wt;
            sumR += src[nIdx] * wt * nA;
            sumG += src[nIdx + 1] * wt * nA;
            sumB += src[nIdx + 2] * wt * nA;
            sumA += nA * wt;
          }
        }
        if (sumA > 0 && sumW > 0) {
          const invSumA = 1 / sumA;
          dst[idx] = Math.round(sumR * invSumA);
          dst[idx + 1] = Math.round(sumG * invSumA);
          dst[idx + 2] = Math.round(sumB * invSumA);
          dst[idx + 3] = Math.round((sumA / sumW) * cov);
          changed = true;
        }
      }
    }
  }

  if (changed) {
    ctx.putImageData(imgData, x0, y0);
  }
}


