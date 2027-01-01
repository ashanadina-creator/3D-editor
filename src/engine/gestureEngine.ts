export interface GesturePoint {
  x: number;
  y: number;
  /** Optional relative timestamp (ms) from stroke start for time-matters matching */
  t?: number;
}

export type GestureStroke = GesturePoint[];

export type GestureSelectTarget = 'none' | 'vertex' | 'edge' | 'face';

export type GestureToolAction =
  | 'extrude'
  | 'loopCut'
  | 'bevel'
  | 'inset'
  | 'subdivide'
  | 'smooth'
  | 'delete'
  | 'bridge'
  | 'translate'
  | 'rotate'
  | 'scale';

export interface GestureActionMeta {
  id: GestureToolAction;
  label: string;
  shortHint: string;
  color: string;
}

/** Per-stroke matching constraints and explicit geometry selection mark */
export interface GestureStrokeRule {
  /** If false, stroke shape is ignored (drawn as dashed line) */
  shapeMatters: boolean;
  /** If true, stroke length matters (shows dashed indicator in middle of wide line) */
  lengthMatters: boolean;
  /** Recorded reference length in px (used when lengthMatters is true) */
  targetLengthPx?: number;
  /** If true, stroke draw duration matters (shows note + connector line) */
  timeMatters: boolean;
  /** Recorded reference draw duration in ms (used when timeMatters is true) */
  targetDurationMs?: number;
  /** If true, this stroke's orientation is locked (0° deviation from reference line) */
  orientationMatters: boolean;
  /** Explicit auto-selection mark for the line itself (e.g. Loop Cut = 'edge') */
  selectTarget: GestureSelectTarget;
  /** If true, matching is rejected/heavily penalized when line hits no valid target */
  required?: boolean;
}

export interface GesturePointMark {
  id: string;
  kind: 'stroke-start' | 'stroke-end' | 'crossing';
  strokeIndex: number;
  secondStrokeIndex?: number;
  /** Normalized 0..1 template coordinate */
  position: { x: number; y: number };
  selectTarget: GestureSelectTarget;
  required?: boolean;
}

export interface StrokeCrossing {
  x: number;
  y: number;
  strokeA: number;
  strokeB: number;
  segA: number;
  segB: number;
}

export interface GestureTemplate {
  id: string;
  name: string;
  action: GestureToolAction;
  enabled: boolean;
  builtIn: boolean;
  /** Legacy alias kept synced with !orientationMatters */
  rotationInvariant: boolean;
  /** Explicit constraint flags */
  shapeMatters: boolean;
  lengthMatters: boolean;
  timeMatters: boolean;
  orientationMatters: boolean;
  description: string;
  strokes: GestureStroke[];
  /** Per-stroke rules (parallel to strokes array) */
  strokeRules: GestureStrokeRule[];
  /** Explicit point marks (starts, ends, auto-computed crossings) */
  pointMarks: GesturePointMark[];
  /** Optional structural hint for sharper discrimination of built-in shapes */
  kind?: 'arrow' | 'slash' | 'corner' | 'closed' | 'plus' | 'cross' | 'wave' | 'parallel';
}

export interface GestureElementHit {
  objectId: string;
  target: Exclude<GestureSelectTarget, 'none'>;
  vertIds?: number[];
  edgeKeys?: string[];
  faceIds?: number[];
  worldPoint?: [number, number, number];
  worldNormal?: [number, number, number];
}

export interface GestureMatchContext {
  /** Duration of each user stroke in ms */
  strokeDurationsMs?: number[];
  /** Hit-test a single screen point (client coordinates) for explicit point marks */
  hitPoint?: (
    pt: GesturePoint,
    target: Exclude<GestureSelectTarget, 'none'>
  ) => GestureElementHit | null;
  /** Hit-test a screen polyline (client coordinates) for explicit line marks */
  hitLine?: (
    stroke: GestureStroke,
    target: Exclude<GestureSelectTarget, 'none'>
  ) => GestureElementHit | null;
}

export interface GestureMatch {
  template: GestureTemplate;
  confidence: number; // 0..1
  score: number; // 0..1
  startPoint: GesturePoint;
  endPoint: GesturePoint;
  lengthPx: number;
  angleRad: number;
  shaftStrokeIndex: number;
  /** Resolved explicit point/line hits captured during matching */
  pointHits?: Array<{ mark: GesturePointMark; hit: GestureElementHit }>;
  lineHits?: Array<{ strokeIndex: number; target: Exclude<GestureSelectTarget, 'none'>; hit: GestureElementHit }>;
}

export interface GestureAxisCandidate {
  id: string;
  label: string;
  color: string;
  worldDir: [number, number, number];
  screenDir: [number, number];
}

export interface SmartSnapResult {
  axisId: string;
  label: string;
  color: string;
  worldDir: [number, number, number];
  screenDir: [number, number];
  snappedEnd: GesturePoint;
  angleDeg: number;
  lengthPx: number;
}

export const GESTURE_STROKE_COLORS: readonly string[] = [
  '#facc15', // Garis 1: Kuning
  '#38bdf8', // Garis 2: Biru
  '#34d399', // Garis 3: Zamrud
  '#fb7185', // Garis 4: Rose
  '#a78bfa', // Garis 5: Violet
  '#fb923c', // Garis 6: Oranye
];

export const SELECT_TARGET_META: Record<
  GestureSelectTarget,
  { id: GestureSelectTarget; short: string; label: string; color: string }
> = {
  none: { id: 'none', short: '—', label: 'Tidak ada', color: '#64748b' },
  face: { id: 'face', short: 'F', label: 'Face', color: '#34d399' },
  edge: { id: 'edge', short: 'E', label: 'Edge', color: '#38bdf8' },
  vertex: { id: 'vertex', short: 'V', label: 'Vertex', color: '#f59e0b' },
};

export const SELECT_TARGET_ORDER: GestureSelectTarget[] = ['none', 'face', 'edge', 'vertex'];

export function cycleSelectTarget(cur: GestureSelectTarget): GestureSelectTarget {
  const idx = SELECT_TARGET_ORDER.indexOf(cur);
  return SELECT_TARGET_ORDER[(idx + 1) % SELECT_TARGET_ORDER.length];
}

export function getGestureStrokeColor(strokeIndex: number): string {
  return GESTURE_STROKE_COLORS[strokeIndex % GESTURE_STROKE_COLORS.length];
}

export const GESTURE_ACTION_META: Record<GestureToolAction, GestureActionMeta> = {
  extrude: {
    id: 'extrude',
    label: 'Extrude',
    shortHint: 'Garis arah + ujung ">" untuk extrude face',
    color: '#facc15',
  },
  loopCut: {
    id: 'loopCut',
    label: 'Loop Cut',
    shortHint: 'Satu garis lurus memotong edge',
    color: '#38bdf8',
  },
  bevel: {
    id: 'bevel',
    label: 'Bevel',
    shortHint: 'Bentuk sudut "V" pada edge terpilih',
    color: '#fb923c',
  },
  inset: {
    id: 'inset',
    label: 'Inset',
    shortHint: 'Kotak atau loop tertutup',
    color: '#34d399',
  },
  subdivide: {
    id: 'subdivide',
    label: 'Subdivide',
    shortHint: 'Tanda silang tegak "+"',
    color: '#a78bfa',
  },
  smooth: {
    id: 'smooth',
    label: 'Smooth',
    shortHint: 'Garis bergelombang "~"',
    color: '#2dd4bf',
  },
  delete: {
    id: 'delete',
    label: 'Hapus',
    shortHint: 'Tanda silang diagonal "×" (titik silang pilih face)',
    color: '#fb7185',
  },
  bridge: {
    id: 'bridge',
    label: 'Bridge',
    shortHint: 'Dua garis sejajar "="',
    color: '#60a5fa',
  },
  translate: {
    id: 'translate',
    label: 'Geser (Move)',
    shortHint: 'Aktifkan mode Transform Move',
    color: '#f59e0b',
  },
  rotate: {
    id: 'rotate',
    label: 'Putar (Rotate)',
    shortHint: 'Aktifkan mode Transform Rotate',
    color: '#c084fc',
  },
  scale: {
    id: 'scale',
    label: 'Skala (Scale)',
    shortHint: 'Aktifkan mode Transform Scale',
    color: '#4ade80',
  },
};

export const GESTURE_ACTION_LIST: GestureActionMeta[] = Object.values(GESTURE_ACTION_META);

const STORAGE_KEY = 'zeliya_gesture_templates_v1';
const RESAMPLE_COUNT = 32;

function dist(a: GesturePoint, b: GesturePoint): number {
  return Math.hypot(b.x - a.x, b.y - a.y);
}

export function strokeLength(stroke: GestureStroke): number {
  let len = 0;
  for (let i = 1; i < stroke.length; i++) {
    len += dist(stroke[i - 1], stroke[i]);
  }
  return len;
}

export function strokeDurationMs(stroke: GestureStroke): number {
  if (stroke.length < 2) return 0;
  const first = stroke[0].t;
  const last = stroke[stroke.length - 1].t;
  if (typeof first === 'number' && typeof last === 'number' && last >= first) {
    return last - first;
  }
  return 0;
}

export function formatDurationBadge(ms?: number): string {
  const safe = Math.max(0, Math.round(ms ?? 350));
  if (safe >= 1000) return `${(safe / 1000).toFixed(1)}s`;
  return `${safe}ms`;
}

/** Signed angle in degrees (-180..180) from stroke start to end (0=right, 90=down, -90=up) */
export function strokeAngleDeg(stroke: GestureStroke): number {
  if (stroke.length < 2) return 0;
  const first = stroke[0];
  const last = stroke[stroke.length - 1];
  const dx = last.x - first.x;
  const dy = last.y - first.y;
  if (Math.hypot(dx, dy) < 1e-4) return 0;
  return Math.round((Math.atan2(dy, dx) * 180) / Math.PI);
}

/** Shortest circular angle difference in degrees (0..180) */
export function angleDiffDeg(aDeg: number, bDeg: number): number {
  let diff = Math.abs(aDeg - bDeg) % 360;
  if (diff > 180) diff = 360 - diff;
  return diff;
}

export function formatAngleBadge(deg?: number): string {
  const rounded = Math.round(deg ?? 0);
  const norm = ((rounded + 180) % 360 + 360) % 360 - 180;
  return `${norm}°`;
}

export function defaultStrokeRule(): GestureStrokeRule {
  return {
    shapeMatters: true,
    lengthMatters: false,
    targetLengthPx: 110,
    timeMatters: false,
    targetDurationMs: 400,
    orientationMatters: false,
    selectTarget: 'none',
    required: false,
  };
}

/** Compute exact intersection point between segment AB and segment CD if they cross */
function segmentIntersectionPoint(
  a: GesturePoint,
  b: GesturePoint,
  c: GesturePoint,
  d: GesturePoint
): { x: number; y: number } | null {
  const rX = b.x - a.x;
  const rY = b.y - a.y;
  const sX = d.x - c.x;
  const sY = d.y - c.y;
  const denom = rX * sY - rY * sX;
  if (Math.abs(denom) < 1e-7) return null;
  const qpX = c.x - a.x;
  const qpY = c.y - a.y;
  const t = (qpX * sY - qpY * sX) / denom;
  const u = (qpX * rY - qpY * rX) / denom;
  if (t >= 0.02 && t <= 0.98 && u >= 0.02 && u <= 0.98) {
    return { x: a.x + t * rX, y: a.y + t * rY };
  }
  return null;
}

/**
 * Automatically finds all intersection (crossing) points between distinct strokes.
 * Used by Gesture Editor to surface crossing points automatically (e.g., Delete "×")
 * and by the recognition engine to map crossing points to user-drawn strokes.
 */
export function computeStrokeCrossings(strokes: GestureStroke[]): StrokeCrossing[] {
  const crossings: StrokeCrossing[] = [];
  const minDupDist = 0.04;

  for (let i = 0; i < strokes.length; i++) {
    const si = strokes[i];
    if (si.length < 2) continue;
    for (let j = i + 1; j < strokes.length; j++) {
      const sj = strokes[j];
      if (sj.length < 2) continue;
      for (let a = 1; a < si.length; a++) {
        for (let b = 1; b < sj.length; b++) {
          const hit = segmentIntersectionPoint(si[a - 1], si[a], sj[b - 1], sj[b]);
          if (!hit) continue;
          const isDup = crossings.some(
            (c) => c.strokeA === i && c.strokeB === j && Math.hypot(c.x - hit.x, c.y - hit.y) < minDupDist
          );
          if (!isDup) {
            crossings.push({
              x: hit.x,
              y: hit.y,
              strokeA: i,
              strokeB: j,
              segA: a,
              segB: b,
            });
          }
        }
      }
    }
  }
  return crossings;
}

/**
 * Rebuild automatic point marks (stroke starts, stroke ends, and crossing points)
 * while preserving existing user-assigned selectTarget/required flags!
 */
export function syncPointMarks(
  strokes: GestureStroke[],
  existingMarks: GesturePointMark[] = []
): GesturePointMark[] {
  const findPrev = (
    kind: GesturePointMark['kind'],
    strokeIndex: number,
    secondStrokeIndex?: number
  ) =>
    existingMarks.find(
      (m) =>
        m.kind === kind &&
        m.strokeIndex === strokeIndex &&
        (kind !== 'crossing' || m.secondStrokeIndex === secondStrokeIndex)
    );

  const next: GesturePointMark[] = [];

  strokes.forEach((s, idx) => {
    if (s.length < 2) return;
    const prevStart = findPrev('stroke-start', idx);
    next.push({
      id: prevStart?.id ?? `pm-start-${idx}`,
      kind: 'stroke-start',
      strokeIndex: idx,
      position: { x: s[0].x, y: s[0].y },
      selectTarget: prevStart?.selectTarget ?? 'none',
      required: prevStart?.required ?? false,
    });
    const prevEnd = findPrev('stroke-end', idx);
    const last = s[s.length - 1];
    next.push({
      id: prevEnd?.id ?? `pm-end-${idx}`,
      kind: 'stroke-end',
      strokeIndex: idx,
      position: { x: last.x, y: last.y },
      selectTarget: prevEnd?.selectTarget ?? 'none',
      required: prevEnd?.required ?? false,
    });
  });

  const crossings = computeStrokeCrossings(strokes);
  crossings.forEach((c, cIdx) => {
    const prevCross = findPrev('crossing', c.strokeA, c.strokeB);
    next.push({
      id: prevCross?.id ?? `pm-cross-${c.strokeA}-${c.strokeB}-${cIdx}`,
      kind: 'crossing',
      strokeIndex: c.strokeA,
      secondStrokeIndex: c.strokeB,
      position: { x: c.x, y: c.y },
      selectTarget: prevCross?.selectTarget ?? 'none',
      required: prevCross?.required ?? false,
    });
  });

  return next;
}

export function resampleStroke(stroke: GestureStroke, n = RESAMPLE_COUNT): GesturePoint[] {
  if (stroke.length === 0) return [];
  if (stroke.length === 1) return Array.from({ length: n }, () => ({ x: stroke[0].x, y: stroke[0].y }));

  const totalLen = strokeLength(stroke);
  if (totalLen < 1e-6) {
    return Array.from({ length: n }, () => ({ x: stroke[0].x, y: stroke[0].y }));
  }

  const interval = totalLen / (n - 1);
  const pts: GesturePoint[] = [{ x: stroke[0].x, y: stroke[0].y }];
  let dAccum = 0;
  let prev: GesturePoint = { x: stroke[0].x, y: stroke[0].y };
  let idx = 1;

  while (idx < stroke.length && pts.length < n - 1) {
    const cur = stroke[idx];
    const segLen = dist(prev, cur);
    if (dAccum + segLen >= interval) {
      const ratio = segLen > 1e-6 ? (interval - dAccum) / segLen : 0;
      const nx = prev.x + (cur.x - prev.x) * ratio;
      const ny = prev.y + (cur.y - prev.y) * ratio;
      const q = { x: nx, y: ny };
      pts.push(q);
      prev = q;
      dAccum = 0;
    } else {
      dAccum += segLen;
      prev = cur;
      idx++;
    }
  }

  while (pts.length < n) {
    const last = stroke[stroke.length - 1];
    pts.push({ x: last.x, y: last.y });
  }
  return pts;
}

function getBounds(strokes: GestureStroke[]): {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  width: number;
  height: number;
  size: number;
  cx: number;
  cy: number;
} {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const s of strokes) {
    for (const p of s) {
      if (p.x < minX) minX = p.x;
      if (p.y < minY) minY = p.y;
      if (p.x > maxX) maxX = p.x;
      if (p.y > maxY) maxY = p.y;
    }
  }
  if (!Number.isFinite(minX)) {
    return { minX: 0, minY: 0, maxX: 1, maxY: 1, width: 1, height: 1, size: 1, cx: 0.5, cy: 0.5 };
  }
  const width = Math.max(1e-4, maxX - minX);
  const height = Math.max(1e-4, maxY - minY);
  const size = Math.max(width, height, 1e-4);
  return { minX, minY, maxX, maxY, width, height, size, cx: (minX + maxX) * 0.5, cy: (minY + maxY) * 0.5 };
}

function rotatePoint(p: GesturePoint, angle: number): GesturePoint {
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  return { x: p.x * c - p.y * s, y: p.x * s + p.y * c };
}

export function normalizeMultiStrokes(
  strokes: GestureStroke[],
  opts?: { rotationInvariant?: boolean; resampled?: boolean }
): GestureStroke[] {
  const valid = strokes.filter((s) => s.length >= 2);
  if (valid.length === 0) return [];
  const resampled =
    opts?.resampled === false ? valid : valid.map((s) => resampleStroke(s, RESAMPLE_COUNT));

  const bounds = getBounds(resampled);
  const scale = 1 / bounds.size;

  let refAngle = 0;
  if (opts?.rotationInvariant) {
    const first = resampled[0];
    const start = first[0];
    const end = first[first.length - 1];
    const dx = end.x - start.x;
    const dy = end.y - start.y;
    if (Math.hypot(dx, dy) > bounds.size * 0.08) {
      refAngle = -Math.atan2(dy, dx);
    } else {
      refAngle = -Math.atan2(start.y - bounds.cy, start.x - bounds.cx);
    }
  }

  return resampled.map((stroke) =>
    stroke.map((p) => {
      const shifted = { x: (p.x - bounds.cx) * scale, y: (p.y - bounds.cy) * scale };
      return opts?.rotationInvariant ? rotatePoint(shifted, refAngle) : shifted;
    })
  );
}

function avgPointDistance(a: GesturePoint[], b: GesturePoint[]): number {
  const n = Math.min(a.length, b.length);
  if (n === 0) return Infinity;
  let sum = 0;
  for (let i = 0; i < n; i++) {
    sum += dist(a[i], b[i]);
  }
  return sum / n;
}

function strokeStraightness(stroke: GestureStroke): number {
  if (stroke.length < 2) return 0;
  const total = strokeLength(stroke);
  if (total < 1e-4) return 0;
  return Math.min(1, dist(stroke[0], stroke[stroke.length - 1]) / total);
}

function strokeClosureRatio(stroke: GestureStroke): number {
  if (stroke.length < 4) return 1;
  const b = getBounds([stroke]);
  return dist(stroke[0], stroke[stroke.length - 1]) / b.size;
}

function findSharpestTurn(stroke: GestureStroke): {
  index: number;
  turnDeg: number;
  minArmRatio: number;
} {
  const rs = resampleStroke(stroke, 25);
  const start = rs[0];
  const end = rs[rs.length - 1];
  const total = strokeLength(rs);
  if (total < 1e-4) return { index: 0, turnDeg: 0, minArmRatio: 0 };

  let bestIdx = 0;
  let maxDist = -1;
  const lineDx = end.x - start.x;
  const lineDy = end.y - start.y;
  const lineLen = Math.hypot(lineDx, lineDy);

  for (let i = 3; i < rs.length - 3; i++) {
    let d: number;
    if (lineLen < 1e-4) {
      d = dist(start, rs[i]);
    } else {
      d = Math.abs(lineDx * (start.y - rs[i].y) - (start.x - rs[i].x) * lineDy) / lineLen;
    }
    if (d > maxDist) {
      maxDist = d;
      bestIdx = i;
    }
  }

  const apex = rs[bestIdx];
  const v1x = start.x - apex.x;
  const v1y = start.y - apex.y;
  const v2x = end.x - apex.x;
  const v2y = end.y - apex.y;
  const l1 = Math.hypot(v1x, v1y);
  const l2 = Math.hypot(v2x, v2y);
  if (l1 < 1e-4 || l2 < 1e-4) return { index: bestIdx, turnDeg: 0, minArmRatio: 0 };

  const cosA = Math.max(-1, Math.min(1, (v1x * v2x + v1y * v2y) / (l1 * l2)));
  const innerAngleDeg = (Math.acos(cosA) * 180) / Math.PI;
  const turnDeg = 180 - innerAngleDeg;
  const minArmRatio = Math.min(l1, l2) / Math.max(l1, l2);
  return { index: bestIdx, turnDeg, minArmRatio };
}

function countPerpendicularReversals(stroke: GestureStroke): number {
  const rs = resampleStroke(stroke, 36);
  if (rs.length < 6) return 0;
  const start = rs[0];
  const end = rs[rs.length - 1];
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  const axisLen = Math.hypot(dx, dy);
  if (axisLen < 1e-4) return 0;
  const nx = -dy / axisLen;
  const ny = dx / axisLen;

  const offsets = rs.map((p) => (p.x - start.x) * nx + (p.y - start.y) * ny);
  let maxAbs = 0;
  for (const o of offsets) maxAbs = Math.max(maxAbs, Math.abs(o));
  if (maxAbs < axisLen * 0.05) return 0;

  const threshold = Math.max(axisLen * 0.045, maxAbs * 0.25);
  let lastSign = 0;
  let reversals = 0;
  for (let i = 1; i < offsets.length; i++) {
    const delta = offsets[i] - offsets[i - 1];
    if (Math.abs(delta) < threshold * 0.12) continue;
    const sign = delta > 0 ? 1 : -1;
    if (lastSign !== 0 && sign !== lastSign) {
      reversals++;
    }
    lastSign = sign;
  }
  return reversals;
}

function polylineIntersects(s1: GestureStroke, s2: GestureStroke): boolean {
  const a = resampleStroke(s1, 12);
  const b = resampleStroke(s2, 12);
  for (let i = 1; i < a.length; i++) {
    for (let j = 1; j < b.length; j++) {
      if (segmentIntersectionPoint(a[i - 1], a[i], b[j - 1], b[j])) return true;
    }
  }
  return false;
}

function lineAngleRad(stroke: GestureStroke): number {
  const first = stroke[0];
  const last = stroke[stroke.length - 1];
  return Math.atan2(last.y - first.y, last.x - first.x);
}

function acuteAngleDiffDeg(aRad: number, bRad: number): number {
  let diff = Math.abs(aRad - bRad) % Math.PI;
  if (diff > Math.PI * 0.5) diff = Math.PI - diff;
  return (diff * 180) / Math.PI;
}

export interface ExtrudeArrowDetection {
  confidence: number;
  startPoint: GesturePoint;
  endPoint: GesturePoint;
  lengthPx: number;
  angleRad: number;
  shaftStrokeIndex: number;
}

export function detectExtrudeArrow(strokes: GestureStroke[]): ExtrudeArrowDetection | null {
  const valid = strokes.filter((s) => s.length >= 2 && strokeLength(s) >= 8);
  if (valid.length < 2 || valid.length > 3) return null;

  if (valid.length === 2) {
    for (let shaftIdx = 0; shaftIdx < 2; shaftIdx++) {
      const headIdx = shaftIdx === 0 ? 1 : 0;
      const shaft = valid[shaftIdx];
      const head = valid[headIdx];
      const shaftLen = strokeLength(shaft);
      const headLen = strokeLength(head);
      if (shaftLen < 20 || headLen < 12) continue;

      const straight = strokeStraightness(shaft);
      if (straight < 0.8) continue;

      const start = shaft[0];
      const end = shaft[shaft.length - 1];
      const dx = end.x - start.x;
      const dy = end.y - start.y;
      const len = Math.hypot(dx, dy);
      if (len < 16) continue;

      const ux = dx / len;
      const uy = dy / len;

      const headRs = resampleStroke(head, 25);
      let tipIdx = 0;
      let maxProj = -Infinity;
      for (let i = 0; i < headRs.length; i++) {
        const proj = (headRs[i].x - start.x) * ux + (headRs[i].y - start.y) * uy;
        if (proj > maxProj) {
          maxProj = proj;
          tipIdx = i;
        }
      }
      const headApex = headRs[tipIdx];
      const distTip = dist(headApex, end);
      const tipTolerance = Math.max(24, len * 0.48);
      if (distTip > tipTolerance) continue;

      const armA = headRs[0];
      const armB = headRs[headRs.length - 1];
      const vAx = armA.x - headApex.x;
      const vAy = armA.y - headApex.y;
      const vBx = armB.x - headApex.x;
      const vBy = armB.y - headApex.y;
      const lenA = Math.hypot(vAx, vAy);
      const lenB = Math.hypot(vBx, vBy);
      if (lenA < 5 || lenB < 5) continue;

      const backA = -(vAx * ux + vAy * uy) / lenA;
      const backB = -(vBx * ux + vBy * uy) / lenB;
      const perpA = -vAx * uy + vAy * ux;
      const perpB = -vBx * uy + vBy * ux;
      if (backA < 0.15 || backB < 0.15) continue;
      if (perpA * perpB >= 0) continue;

      const cosInner = Math.max(-1, Math.min(1, (vAx * vBx + vAy * vBy) / (lenA * lenB)));
      const innerDeg = (Math.acos(cosInner) * 180) / Math.PI;
      if (innerDeg < 22 || innerDeg > 155) continue;

      const avgArm = (lenA + lenB) * 0.5;
      if (avgArm > len * 1.1 || avgArm < len * 0.08) continue;

      const tipScore = Math.max(0, 1 - distTip / tipTolerance);
      const symScore = Math.min(lenA, lenB) / Math.max(lenA, lenB);
      const angleScore = 1 - Math.abs(innerDeg - 75) / 95;
      const orderBonus = shaftIdx === 0 ? 0.04 : 0;
      const confidence = Math.max(
        0,
        Math.min(0.99, 0.32 * straight + 0.34 * tipScore + 0.18 * symScore + 0.14 * angleScore + orderBonus)
      );
      if (confidence >= 0.52) {
        return {
          confidence,
          startPoint: { x: start.x, y: start.y },
          endPoint: { x: end.x, y: end.y },
          lengthPx: len,
          angleRad: Math.atan2(dy, dx),
          shaftStrokeIndex: shaftIdx,
        };
      }
    }
  }

  if (valid.length === 3) {
    let shaftIdx = 0;
    let bestLen = -1;
    for (let i = 0; i < 3; i++) {
      const l = strokeLength(valid[i]);
      if (l > bestLen) {
        bestLen = l;
        shaftIdx = i;
      }
    }
    const shaft = valid[shaftIdx];
    const wings = valid.filter((_, i) => i !== shaftIdx);
    const straight = strokeStraightness(shaft);
    if (straight >= 0.8) {
      const start = shaft[0];
      const end = shaft[shaft.length - 1];
      const dx = end.x - start.x;
      const dy = end.y - start.y;
      const len = Math.hypot(dx, dy);
      if (len >= 20) {
        const ux = dx / len;
        const uy = dy / len;
        const tol = Math.max(24, len * 0.48);
        const wingInfo = wings.map((w) => {
          const dStart = dist(w[0], end);
          const dEnd = dist(w[w.length - 1], end);
          const near = dStart <= dEnd ? w[0] : w[w.length - 1];
          const far = dStart <= dEnd ? w[w.length - 1] : w[0];
          const dNear = Math.min(dStart, dEnd);
          const vx = far.x - near.x;
          const vy = far.y - near.y;
          const vl = Math.hypot(vx, vy);
          return {
            dNear,
            vl,
            back: vl > 1e-4 ? -(vx * ux + vy * uy) / vl : -1,
            perp: -vx * uy + vy * ux,
          };
        });
        if (
          wingInfo[0].dNear <= tol &&
          wingInfo[1].dNear <= tol &&
          wingInfo[0].back >= 0.15 &&
          wingInfo[1].back >= 0.15 &&
          wingInfo[0].perp * wingInfo[1].perp < 0 &&
          wingInfo[0].vl >= 5 &&
          wingInfo[1].vl >= 5
        ) {
          const tipScore = 1 - Math.max(wingInfo[0].dNear, wingInfo[1].dNear) / tol;
          const confidence = Math.min(0.97, 0.55 + 0.2 * straight + 0.22 * tipScore);
          return {
            confidence,
            startPoint: { x: start.x, y: start.y },
            endPoint: { x: end.x, y: end.y },
            lengthPx: len,
            angleRad: Math.atan2(dy, dx),
            shaftStrokeIndex: shaftIdx,
          };
        }
      }
    }
  }

  return null;
}

function buildPermutations(n: number): number[][] {
  if (n <= 1) return [[0]];
  if (n === 2) return [[0, 1], [1, 0]];
  if (n === 3) {
    return [
      [0, 1, 2],
      [0, 2, 1],
      [1, 0, 2],
      [1, 2, 0],
      [2, 0, 1],
      [2, 1, 0],
    ];
  }
  return [Array.from({ length: n }, (_, i) => i)];
}

function matchGenericMultiStrokePreResampled(
  userResampled: GestureStroke[],
  template: GestureTemplate
): number {
  const k = userResampled.length;
  if (k === 0 || k !== template.strokes.length) return 0;

  // If shape does not matter for the entire template (e.g. free-form animation path),
  // accept stroke-count match with high base score so length/time/mark rules drive precision!
  const anyShapeMatters =
    template.shapeMatters &&
    template.strokeRules.some((r) => r.shapeMatters);
  if (!anyShapeMatters) {
    return 0.78;
  }

  const anyStrokeOrient =
    template.orientationMatters || template.strokeRules.some((r) => r.orientationMatters);
  const rotInv = !anyStrokeOrient;
  const normTpl = normalizeMultiStrokes(template.strokes, {
    rotationInvariant: rotInv,
  });
  if (normTpl.length !== k) return 0;

  const perms = buildPermutations(k);
  const reverseMasks = k <= 2 ? 1 << k : k === 3 ? 4 : 1;
  let bestDist = Infinity;

  for (const perm of perms) {
    const reordered = perm.map((idx) => userResampled[idx]);
    for (let mask = 0; mask < reverseMasks; mask++) {
      const candidate = reordered.map((s, i) => ((mask >> i) & 1 ? [...s].reverse() : s));
      const normUser = normalizeMultiStrokes(candidate, {
        rotationInvariant: rotInv,
        resampled: false,
      });
      if (normUser.length !== k) continue;

      let totalDist = 0;
      let counted = 0;
      for (let i = 0; i < k; i++) {
        const rule = template.strokeRules[i];
        if (rule && !rule.shapeMatters) continue;
        totalDist += avgPointDistance(normUser[i], normTpl[i]);
        counted++;
      }
      if (counted === 0) return 0.78;
      totalDist /= counted;
      if (totalDist < bestDist) bestDist = totalDist;

      if (rotInv) {
        let flipDist = 0;
        let fCount = 0;
        for (let i = 0; i < k; i++) {
          const rule = template.strokeRules[i];
          if (rule && !rule.shapeMatters) continue;
          const flipped = normUser[i].map((p) => ({ x: p.x, y: -p.y }));
          flipDist += avgPointDistance(flipped, normTpl[i]);
          fCount++;
        }
        flipDist /= Math.max(1, fCount);
        if (flipDist < bestDist) bestDist = flipDist;
      }
    }
  }

  return Math.min(1, Math.max(0, 1 - bestDist / 0.56));
}

function matchBuiltInKind(
  userStrokes: GestureStroke[],
  tpl: GestureTemplate
): number | null {
  const count = userStrokes.length;
  switch (tpl.kind) {
    case 'arrow': {
      const det = detectExtrudeArrow(userStrokes);
      return det ? det.confidence : 0;
    }
    case 'slash': {
      if (count !== 1) return 0;
      const straight = strokeStraightness(userStrokes[0]);
      const rev = countPerpendicularReversals(userStrokes[0]);
      if (straight < 0.86 || rev >= 2) return 0;
      return Math.min(0.95, 0.45 + 0.5 * straight);
    }
    case 'corner': {
      if (count !== 1) return 0;
      const s = userStrokes[0];
      const closure = strokeClosureRatio(s);
      if (closure < 0.22) return 0;
      const turn = findSharpestTurn(s);
      const rev = countPerpendicularReversals(s);
      if (rev >= 3) return 0;
      if (turn.turnDeg < 42 || turn.minArmRatio < 0.28) return 0;
      const straight = strokeStraightness(s);
      if (straight > 0.84) return 0;
      const angleScore = Math.min(1, (turn.turnDeg - 35) / 85);
      const symScore = Math.min(1, turn.minArmRatio / 0.8);
      return Math.min(0.96, 0.42 + 0.36 * angleScore + 0.18 * symScore);
    }
    case 'closed': {
      if (count !== 1) return 0;
      const s = userStrokes[0];
      const closure = strokeClosureRatio(s);
      const total = strokeLength(s);
      const b = getBounds([s]);
      if (total < b.size * 2.1) return 0;
      if (closure > 0.38) return 0;
      const closeScore = 1 - closure / 0.38;
      return Math.min(0.97, 0.58 + 0.39 * closeScore);
    }
    case 'wave': {
      if (count !== 1) return 0;
      const s = userStrokes[0];
      const closure = strokeClosureRatio(s);
      if (closure < 0.25) return 0;
      const rev = countPerpendicularReversals(s);
      if (rev < 2) return 0;
      const revScore = Math.min(1, (rev - 1) / 3);
      return Math.min(0.95, 0.55 + 0.4 * revScore);
    }
    case 'plus': {
      if (count !== 2) return 0;
      const [a, b] = userStrokes;
      if (strokeStraightness(a) < 0.78 || strokeStraightness(b) < 0.78) return 0;
      if (!polylineIntersects(a, b)) return 0;
      const angA = lineAngleRad(a);
      const angB = lineAngleRad(b);
      const diff = acuteAngleDiffDeg(angA, angB);
      if (diff < 60) return 0;
      const devA = Math.min(acuteAngleDiffDeg(angA, 0), acuteAngleDiffDeg(angA, Math.PI * 0.5));
      const devB = Math.min(acuteAngleDiffDeg(angB, 0), acuteAngleDiffDeg(angB, Math.PI * 0.5));
      const avgDev = (devA + devB) * 0.5;
      if (avgDev > 24) return 0;
      const perpScore = 1 - Math.abs(90 - diff) / 35;
      const axisScore = 1 - avgDev / 28;
      return Math.min(0.97, 0.52 + 0.25 * perpScore + 0.2 * axisScore);
    }
    case 'cross': {
      if (count !== 2) return 0;
      const [a, b] = userStrokes;
      if (strokeStraightness(a) < 0.78 || strokeStraightness(b) < 0.78) return 0;
      if (!polylineIntersects(a, b)) return 0;
      const angA = lineAngleRad(a);
      const angB = lineAngleRad(b);
      const diff = acuteAngleDiffDeg(angA, angB);
      if (diff < 52) return 0;
      const devA = Math.min(
        acuteAngleDiffDeg(angA, Math.PI * 0.25),
        acuteAngleDiffDeg(angA, -Math.PI * 0.25)
      );
      const devB = Math.min(
        acuteAngleDiffDeg(angB, Math.PI * 0.25),
        acuteAngleDiffDeg(angB, -Math.PI * 0.25)
      );
      const avgDev = (devA + devB) * 0.5;
      if (avgDev > 24) return 0;
      const perpScore = 1 - Math.abs(90 - diff) / 40;
      const diagScore = 1 - avgDev / 28;
      return Math.min(0.97, 0.52 + 0.25 * perpScore + 0.2 * diagScore);
    }
    case 'parallel': {
      if (count !== 2) return 0;
      const [a, b] = userStrokes;
      if (strokeStraightness(a) < 0.78 || strokeStraightness(b) < 0.78) return 0;
      if (polylineIntersects(a, b)) return 0;
      const diff = acuteAngleDiffDeg(lineAngleRad(a), lineAngleRad(b));
      if (diff > 28) return 0;
      const lenA = strokeLength(a);
      const lenB = strokeLength(b);
      const ratio = Math.min(lenA, lenB) / Math.max(lenA, lenB);
      if (ratio < 0.42) return 0;
      const bAll = getBounds([a, b]);
      const midA = a[Math.floor(a.length * 0.5)];
      const midB = b[Math.floor(b.length * 0.5)];
      const sep = dist(midA, midB) / bAll.size;
      if (sep < 0.1) return 0;
      const parScore = 1 - diff / 30;
      return Math.min(0.96, 0.48 + 0.3 * parScore + 0.18 * ratio);
    }
    default:
      return null;
  }
}

function resolveUserPointForMark(
  mark: GesturePointMark,
  strokes: GestureStroke[],
  crossings: StrokeCrossing[]
): GesturePoint | null {
  if (mark.kind === 'stroke-start') {
    const s = strokes[mark.strokeIndex];
    return s && s.length > 0 ? s[0] : null;
  }
  if (mark.kind === 'stroke-end') {
    const s = strokes[mark.strokeIndex];
    return s && s.length > 0 ? s[s.length - 1] : null;
  }
  if (mark.kind === 'crossing') {
    const found =
      crossings.find(
        (c) =>
          (c.strokeA === mark.strokeIndex && c.strokeB === mark.secondStrokeIndex) ||
          (c.strokeB === mark.strokeIndex && c.strokeA === mark.secondStrokeIndex)
      ) ?? crossings[0];
    return found ? { x: found.x, y: found.y } : null;
  }
  return null;
}

export function rankGestures(
  rawStrokes: GestureStroke[],
  templates: GestureTemplate[],
  minConfidence = 0.35,
  maxResults = 5,
  ctx?: GestureMatchContext
): GestureMatch[] {
  const strokes = rawStrokes.filter((s) => s.length >= 2 && strokeLength(s) >= 8);
  if (strokes.length === 0) return [];

  const enabled = templates.filter((t) => t.enabled);
  if (enabled.length === 0) return [];

  const userResampled = strokes.map((s) => resampleStroke(s, RESAMPLE_COUNT));
  const userCrossings = computeStrokeCrossings(strokes);
  const arrowDet = detectExtrudeArrow(strokes);
  const userLengths = strokes.map((s) => strokeLength(s));
  const userDurations = strokes.map((s, i) => ctx?.strokeDurationsMs?.[i] ?? strokeDurationMs(s));
  const results: GestureMatch[] = [];

  for (const tpl of enabled) {
    let score = 0;
    let startPoint = strokes[0][0];
    let endPoint = strokes[0][strokes[0].length - 1];
    let shaftStrokeIndex = 0;

    // 1. Shape matching (skipped when shapeMatters === false!)
    if (!tpl.shapeMatters) {
      score = strokes.length === tpl.strokes.length ? 0.78 : 0;
    } else if (tpl.kind === 'arrow' && arrowDet) {
      score = arrowDet.confidence;
      startPoint = arrowDet.startPoint;
      endPoint = arrowDet.endPoint;
      shaftStrokeIndex = arrowDet.shaftStrokeIndex;
    } else if (tpl.builtIn && tpl.kind) {
      const kindScore = matchBuiltInKind(strokes, tpl);
      score = kindScore !== null ? kindScore : matchGenericMultiStrokePreResampled(userResampled, tpl);
      if (score < 0.4 && tpl.strokes.length === strokes.length && tpl.kind !== 'arrow') {
        const shapeScore = matchGenericMultiStrokePreResampled(userResampled, tpl);
        if (shapeScore > score && tpl.kind !== 'plus' && tpl.kind !== 'cross') {
          score = shapeScore * 0.92;
        }
      }
    } else {
      score = matchGenericMultiStrokePreResampled(userResampled, tpl);
      if (!tpl.builtIn && score >= 0.55) {
        score = Math.min(0.99, score + 0.05);
      }
    }

    if (score <= 0) continue;

    // 2. Length Matters scoring (per-stroke rule check)
    let lengthFactor = 1;
    for (let i = 0; i < Math.min(strokes.length, tpl.strokeRules.length); i++) {
      const rule = tpl.strokeRules[i];
      if (!rule || !rule.lengthMatters) continue;
      const targetLen = Math.max(12, rule.targetLengthPx ?? 110);
      const userLen = userLengths[i] ?? 0;
      const relErr = Math.abs(userLen - targetLen) / targetLen;
      const s = Math.max(0.25, 1 - Math.min(0.75, relErr * 0.65));
      lengthFactor *= s;
    }
    score *= lengthFactor;

    // 3. Time Matters scoring (per-stroke duration check)
    let timeFactor = 1;
    for (let i = 0; i < Math.min(strokes.length, tpl.strokeRules.length); i++) {
      const rule = tpl.strokeRules[i];
      if (!rule || !rule.timeMatters) continue;
      const targetMs = Math.max(80, rule.targetDurationMs ?? 400);
      const userMs = userDurations[i] ?? 0;
      if (userMs > 0) {
        const relErr = Math.abs(userMs - targetMs) / targetMs;
        const s = Math.max(0.2, 1 - Math.min(0.8, relErr * 0.6));
        timeFactor *= s;
      }
    }
    score *= timeFactor;

    // 3b. Per-Stroke Orientation Locked scoring (0° tilt deviation allowed from reference stroke!)
    let orientationFactor = 1;
    for (let i = 0; i < Math.min(strokes.length, tpl.strokeRules.length); i++) {
      const rule = tpl.strokeRules[i];
      if (!rule || !rule.orientationMatters) continue;
      const refStroke = tpl.strokes[i];
      if (!refStroke || refStroke.length < 2) continue;
      const refDeg = strokeAngleDeg(refStroke);
      const userDeg = strokeAngleDeg(strokes[i]);
      const diff = angleDiffDeg(userDeg, refDeg);
      // Zero target deviation: even moderate tilt from reference line is penalized sharply
      const s = Math.max(0.15, 1 - diff / 45);
      orientationFactor *= s;
    }
    score *= orientationFactor;

    // 4. Explicit Point Marks hit validation (auto-selection & precision filtering!)
    const pointHits: Array<{ mark: GesturePointMark; hit: GestureElementHit }> = [];
    let requiredMissed = false;
    if (ctx?.hitPoint && tpl.pointMarks?.length) {
      for (const mark of tpl.pointMarks) {
        if (mark.selectTarget === 'none') continue;
        // Map Extrude shaft mark onto detected shaft stroke index even if drawn second
        const resolvedMark: GesturePointMark =
          tpl.kind === 'arrow' && mark.kind === 'stroke-start' && mark.strokeIndex === 0
            ? { ...mark, strokeIndex: shaftStrokeIndex }
            : mark;
        const pt = resolveUserPointForMark(resolvedMark, strokes, userCrossings);
        if (!pt) {
          if (mark.required) requiredMissed = true;
          continue;
        }
        const hit = ctx.hitPoint(pt, mark.selectTarget);
        if (hit) {
          pointHits.push({ mark: resolvedMark, hit });
          score = Math.min(0.99, score + 0.06);
        } else if (mark.required) {
          requiredMissed = true;
        } else {
          score *= 0.85;
        }
      }
    }

    // 5. Explicit Line Marks hit validation (e.g., Loop Cut requires crossing an edge!)
    const lineHits: Array<{
      strokeIndex: number;
      target: Exclude<GestureSelectTarget, 'none'>;
      hit: GestureElementHit;
    }> = [];
    if (ctx?.hitLine && tpl.strokeRules?.length) {
      for (let i = 0; i < Math.min(strokes.length, tpl.strokeRules.length); i++) {
        const rule = tpl.strokeRules[i];
        if (!rule || rule.selectTarget === 'none') continue;
        const hit = ctx.hitLine(strokes[i], rule.selectTarget);
        if (hit) {
          lineHits.push({ strokeIndex: i, target: rule.selectTarget, hit });
          score = Math.min(0.99, score + 0.07);
        } else if (rule.required) {
          requiredMissed = true;
        } else {
          score *= 0.85;
        }
      }
    }

    // Reject/heavily demote templates whose required explicit mark hit empty space!
    if (requiredMissed) {
      score *= 0.2;
    }

    if (score >= minConfidence) {
      const dx = endPoint.x - startPoint.x;
      const dy = endPoint.y - startPoint.y;
      results.push({
        template: tpl,
        confidence: Math.min(0.99, score),
        score,
        startPoint: { x: startPoint.x, y: startPoint.y },
        endPoint: { x: endPoint.x, y: endPoint.y },
        lengthPx: Math.hypot(dx, dy),
        angleRad: Math.atan2(dy, dx),
        shaftStrokeIndex,
        pointHits,
        lineHits,
      });
    }
  }

  results.sort((a, b) => b.score - a.score);
  return maxResults > 0 ? results.slice(0, maxResults) : results;
}

export function recognizeGesture(
  rawStrokes: GestureStroke[],
  templates: GestureTemplate[],
  minConfidence = 0.45,
  ctx?: GestureMatchContext
): GestureMatch | null {
  return rankGestures(rawStrokes, templates, minConfidence, 1, ctx)[0] ?? null;
}

export function detectSmartSnapAxis(
  start: GesturePoint,
  end: GesturePoint,
  candidates: GestureAxisCandidate[],
  thresholdDeg = 22
): SmartSnapResult | null {
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  const len = Math.hypot(dx, dy);
  if (len < 10 || candidates.length === 0) return null;

  const ux = dx / len;
  const uy = dy / len;

  let best: SmartSnapResult | null = null;
  let bestAngle = thresholdDeg;

  for (const c of candidates) {
    const sl = Math.hypot(c.screenDir[0], c.screenDir[1]);
    if (sl < 0.05) continue;
    const sx = c.screenDir[0] / sl;
    const sy = c.screenDir[1] / sl;
    const dot = Math.max(-1, Math.min(1, ux * sx + uy * sy));
    const angleDeg = (Math.acos(dot) * 180) / Math.PI;
    if (angleDeg <= bestAngle) {
      bestAngle = angleDeg;
      const projLen = Math.max(0, dx * sx + dy * sy);
      best = {
        axisId: c.id,
        label: c.label,
        color: c.color,
        worldDir: c.worldDir,
        screenDir: [sx, sy],
        snappedEnd: {
          x: start.x + sx * projLen,
          y: start.y + sy * projLen,
        },
        angleDeg,
        lengthPx: projLen,
      };
    }
  }

  return best;
}

function makeTemplate(
  base: Omit<GestureTemplate, 'strokeRules' | 'pointMarks' | 'shapeMatters' | 'lengthMatters' | 'timeMatters' | 'orientationMatters'> & {
    shapeMatters?: boolean;
    lengthMatters?: boolean;
    timeMatters?: boolean;
    orientationMatters?: boolean;
    strokeRules?: Partial<GestureStrokeRule>[];
    pointOverrides?: Array<{
      kind: GesturePointMark['kind'];
      strokeIndex: number;
      secondStrokeIndex?: number;
      selectTarget: GestureSelectTarget;
      required?: boolean;
    }>;
  }
): GestureTemplate {
  const shapeMatters = base.shapeMatters ?? true;
  const lengthMatters = base.lengthMatters ?? false;
  const timeMatters = base.timeMatters ?? false;
  const orientationMatters = base.orientationMatters ?? !base.rotationInvariant;

  const strokeRules: GestureStrokeRule[] = base.strokes.map((_, idx) => {
    const ov = base.strokeRules?.[idx];
    return {
      ...defaultStrokeRule(),
      shapeMatters: ov?.shapeMatters ?? shapeMatters,
      lengthMatters: ov?.lengthMatters ?? lengthMatters,
      targetLengthPx: ov?.targetLengthPx ?? 110,
      timeMatters: ov?.timeMatters ?? timeMatters,
      targetDurationMs: ov?.targetDurationMs ?? 400,
      orientationMatters: ov?.orientationMatters ?? orientationMatters,
      selectTarget: ov?.selectTarget ?? 'none',
      required: ov?.required ?? false,
    };
  });

  let pointMarks = syncPointMarks(base.strokes, []);
  if (base.pointOverrides?.length) {
    pointMarks = pointMarks.map((m) => {
      const ov = base.pointOverrides!.find(
        (p) =>
          p.kind === m.kind &&
          p.strokeIndex === m.strokeIndex &&
          (p.kind !== 'crossing' || p.secondStrokeIndex === m.secondStrokeIndex)
      );
      return ov ? { ...m, selectTarget: ov.selectTarget, required: ov.required ?? false } : m;
    });
  }

  return {
    id: base.id,
    name: base.name,
    action: base.action,
    enabled: base.enabled,
    builtIn: base.builtIn,
    rotationInvariant: !orientationMatters,
    shapeMatters,
    lengthMatters,
    timeMatters,
    orientationMatters,
    description: base.description,
    kind: base.kind,
    strokes: base.strokes,
    strokeRules,
    pointMarks,
  };
}

export function createDefaultGestureTemplates(): GestureTemplate[] {
  return [
    makeTemplate({
      id: 'builtin-extrude',
      name: 'Extrude',
      action: 'extrude',
      enabled: true,
      builtIn: true,
      rotationInvariant: true,
      orientationMatters: false,
      lengthMatters: false,
      kind: 'arrow',
      description: 'Titik awal garis 1 otomatis memilih Face (wajib). Panjang garis menentukan jarak extrude.',
      strokes: [
        [
          { x: 0.14, y: 0.5 },
          { x: 0.84, y: 0.5 },
        ],
        [
          { x: 0.64, y: 0.3 },
          { x: 0.86, y: 0.5 },
          { x: 0.64, y: 0.7 },
        ],
      ],
      strokeRules: [
        { shapeMatters: true, lengthMatters: false, selectTarget: 'none' },
        { shapeMatters: true, lengthMatters: false, selectTarget: 'none' },
      ],
      pointOverrides: [
        { kind: 'stroke-start', strokeIndex: 0, selectTarget: 'face', required: true },
      ],
    }),
    makeTemplate({
      id: 'builtin-loop-cut',
      name: 'Loop Cut',
      action: 'loopCut',
      enabled: true,
      builtIn: true,
      rotationInvariant: true,
      orientationMatters: false,
      kind: 'slash',
      description: 'Garis 1 bertanda Edge (wajib): memotong edge yang disentuh garis.',
      strokes: [
        [
          { x: 0.18, y: 0.78 },
          { x: 0.82, y: 0.22 },
        ],
      ],
      strokeRules: [
        { shapeMatters: true, lengthMatters: false, selectTarget: 'edge', required: true },
      ],
    }),
    makeTemplate({
      id: 'builtin-bevel',
      name: 'Bevel',
      action: 'bevel',
      enabled: true,
      builtIn: true,
      rotationInvariant: true,
      orientationMatters: false,
      kind: 'corner',
      description: 'Bentuk sudut "V" pada edge untuk memulai mode Bevel.',
      strokes: [
        [
          { x: 0.2, y: 0.28 },
          { x: 0.5, y: 0.76 },
          { x: 0.8, y: 0.28 },
        ],
      ],
      strokeRules: [
        { shapeMatters: true, lengthMatters: false, selectTarget: 'edge', required: false },
      ],
    }),
    makeTemplate({
      id: 'builtin-inset',
      name: 'Inset',
      action: 'inset',
      enabled: true,
      builtIn: true,
      rotationInvariant: true,
      orientationMatters: false,
      kind: 'closed',
      description: 'Gambar kotak atau loop tertutup pada face untuk Inset.',
      strokes: [
        [
          { x: 0.24, y: 0.24 },
          { x: 0.76, y: 0.24 },
          { x: 0.76, y: 0.76 },
          { x: 0.24, y: 0.76 },
          { x: 0.24, y: 0.24 },
        ],
      ],
      pointOverrides: [
        { kind: 'stroke-start', strokeIndex: 0, selectTarget: 'face', required: false },
      ],
    }),
    makeTemplate({
      id: 'builtin-subdivide',
      name: 'Subdivide',
      action: 'subdivide',
      enabled: true,
      builtIn: true,
      rotationInvariant: false,
      orientationMatters: true,
      kind: 'plus',
      description: 'Garis 1 & 2 membentuk tanda "+" tegak. Titik silang otomatis tersedia.',
      strokes: [
        [
          { x: 0.2, y: 0.5 },
          { x: 0.8, y: 0.5 },
        ],
        [
          { x: 0.5, y: 0.2 },
          { x: 0.5, y: 0.8 },
        ],
      ],
      pointOverrides: [
        { kind: 'crossing', strokeIndex: 0, secondStrokeIndex: 1, selectTarget: 'face', required: false },
      ],
    }),
    makeTemplate({
      id: 'builtin-delete',
      name: 'Hapus',
      action: 'delete',
      enabled: true,
      builtIn: true,
      rotationInvariant: false,
      orientationMatters: true,
      kind: 'cross',
      description: 'Titik silang "×" otomatis memilih Face (wajib) untuk dihapus.',
      strokes: [
        [
          { x: 0.22, y: 0.22 },
          { x: 0.78, y: 0.78 },
        ],
        [
          { x: 0.78, y: 0.22 },
          { x: 0.22, y: 0.78 },
        ],
      ],
      pointOverrides: [
        { kind: 'crossing', strokeIndex: 0, secondStrokeIndex: 1, selectTarget: 'face', required: true },
      ],
    }),
    makeTemplate({
      id: 'builtin-smooth',
      name: 'Smooth',
      action: 'smooth',
      enabled: true,
      builtIn: true,
      rotationInvariant: true,
      orientationMatters: false,
      kind: 'wave',
      description: 'Satu garis bergelombang "~" untuk menghaluskan mesh.',
      strokes: [
        [
          { x: 0.14, y: 0.55 },
          { x: 0.32, y: 0.3 },
          { x: 0.5, y: 0.7 },
          { x: 0.68, y: 0.3 },
          { x: 0.86, y: 0.55 },
        ],
      ],
    }),
    makeTemplate({
      id: 'builtin-bridge',
      name: 'Bridge',
      action: 'bridge',
      enabled: true,
      builtIn: true,
      rotationInvariant: true,
      orientationMatters: false,
      kind: 'parallel',
      description: 'Dua garis sejajar "=" untuk memulai Bridge edge.',
      strokes: [
        [
          { x: 0.2, y: 0.38 },
          { x: 0.8, y: 0.38 },
        ],
        [
          { x: 0.2, y: 0.62 },
          { x: 0.8, y: 0.62 },
        ],
      ],
      strokeRules: [
        { selectTarget: 'edge', required: false },
        { selectTarget: 'edge', required: false },
      ],
    }),
  ];
}

/** Migrate legacy templates saved before explicit marks & constraints were added */
export function normalizeLoadedTemplate(raw: Partial<GestureTemplate>): GestureTemplate {
  const defaults = createDefaultGestureTemplates();
  const builtInFallback = defaults.find((d) => d.id === raw.id);
  const strokes = Array.isArray(raw.strokes) && raw.strokes.length > 0 ? raw.strokes : builtInFallback?.strokes ?? [];
  const orientationMatters =
    typeof raw.orientationMatters === 'boolean'
      ? raw.orientationMatters
      : typeof raw.rotationInvariant === 'boolean'
      ? !raw.rotationInvariant
      : builtInFallback?.orientationMatters ?? false;
  const shapeMatters =
    typeof raw.shapeMatters === 'boolean'
      ? raw.shapeMatters
      : builtInFallback?.shapeMatters ?? true;
  const lengthMatters =
    typeof raw.lengthMatters === 'boolean'
      ? raw.lengthMatters
      : builtInFallback?.lengthMatters ?? false;
  const timeMatters =
    typeof raw.timeMatters === 'boolean'
      ? raw.timeMatters
      : builtInFallback?.timeMatters ?? false;

  const strokeRules: GestureStrokeRule[] = strokes.map((_, idx) => {
    const existing = raw.strokeRules?.[idx];
    const fb = builtInFallback?.strokeRules[idx];
    return {
      shapeMatters: existing?.shapeMatters ?? fb?.shapeMatters ?? shapeMatters,
      lengthMatters: existing?.lengthMatters ?? fb?.lengthMatters ?? lengthMatters,
      targetLengthPx: existing?.targetLengthPx ?? fb?.targetLengthPx ?? 110,
      timeMatters: existing?.timeMatters ?? fb?.timeMatters ?? timeMatters,
      targetDurationMs: existing?.targetDurationMs ?? fb?.targetDurationMs ?? 400,
      orientationMatters:
        existing?.orientationMatters ?? fb?.orientationMatters ?? orientationMatters,
      selectTarget: existing?.selectTarget ?? fb?.selectTarget ?? 'none',
      required: existing?.required ?? fb?.required ?? false,
    };
  });

  const pointMarks = syncPointMarks(
    strokes,
    Array.isArray(raw.pointMarks) && raw.pointMarks.length > 0
      ? raw.pointMarks
      : builtInFallback?.pointMarks ?? []
  );

  const anyOrientationMatters = strokeRules.some((r) => r.orientationMatters);

  return {
    id: raw.id ?? `custom-${Date.now()}`,
    name: raw.name ?? 'Gesture',
    action: raw.action ?? 'extrude',
    enabled: raw.enabled ?? true,
    builtIn: raw.builtIn ?? false,
    rotationInvariant: !anyOrientationMatters,
    shapeMatters,
    lengthMatters,
    timeMatters,
    orientationMatters: anyOrientationMatters,
    description: raw.description ?? builtInFallback?.description ?? '',
    kind: raw.kind ?? builtInFallback?.kind,
    strokes,
    strokeRules,
    pointMarks,
  };
}

export function loadGestureTemplates(): GestureTemplate[] {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return createDefaultGestureTemplates();
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed) || parsed.length === 0) {
      return createDefaultGestureTemplates();
    }
    return parsed.map((item) => normalizeLoadedTemplate(item));
  } catch {
    return createDefaultGestureTemplates();
  }
}

export function saveGestureTemplates(templates: GestureTemplate[]): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(templates));
  } catch {
    // Ignore storage quota errors safely
  }
}

export function strokesToNormalizedPreview(strokes: GestureStroke[]): GestureStroke[] {
  const valid = strokes.filter((s) => s.length >= 2);
  if (valid.length === 0) return [];
  const b = getBounds(valid);
  const pad = 0.16;
  const usable = 1 - pad * 2;
  const scale = usable / b.size;
  return valid.map((s) =>
    s.map((p) => ({
      x: 0.5 + (p.x - b.cx) * scale,
      y: 0.5 + (p.y - b.cy) * scale,
      t: p.t,
    }))
  );
}
