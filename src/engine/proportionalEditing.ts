import { MeshData, ProportionalEditingSettings, ProportionalFalloff, Vec3 } from './types';

export interface ProportionalFalloffMeta {
  id: ProportionalFalloff;
  label: string;
  /** Normalized SVG polyline path inside viewBox="0 0 28 18" showing weight from center (left) to radius (right). */
  svgPath: string;
}

export const PROPORTIONAL_FALLOFF_META: ProportionalFalloffMeta[] = [
  { id: 'smooth', label: 'Smooth', svgPath: 'M2,3 C8,3 11,9 14,10 C17,11 20,15 26,15' },
  { id: 'sphere', label: 'Sphere', svgPath: 'M2,3 A24,12 0 0,1 26,15' },
  { id: 'root', label: 'Root', svgPath: 'M2,3 Q16,4 26,15' },
  { id: 'inverseSquare', label: 'Inv Sq', svgPath: 'M2,3 C5,12 12,14.2 26,15' },
  { id: 'sharp', label: 'Sharp', svgPath: 'M2,3 Q8,14 26,15' },
  { id: 'linear', label: 'Linear', svgPath: 'M2,3 L26,15' },
  { id: 'constant', label: 'Const', svgPath: 'M2,3 L26,3 L26,15' },
  { id: 'random', label: 'Random', svgPath: 'M2,3 L6,10 L10,5 L14,13 L18,8 L22,14 L26,15' },
];

/** Deterministic pseudo-random number in [0.15, 1] keyed by vertex ID so Random falloff never flickers mid-drag. */
function deterministicVertexNoise(vertexId: number): number {
  let x = (vertexId * 374761393 + 668265263) | 0;
  x = Math.imul(x ^ (x >>> 13), 1274126177);
  x = x ^ (x >>> 16);
  const norm = (x >>> 0) / 4294967295;
  return 0.15 + norm * 0.85;
}

/**
 * Evaluates normalized falloff curve weight in [0, 1] for normalized distance t in [0, 1].
 */
export function evaluateProportionalFalloff(
  t: number,
  falloff: ProportionalFalloff,
  vertexId = 0
): number {
  const c = Math.max(0, Math.min(1, t));
  if (c >= 1 && falloff !== 'constant') return 0;
  switch (falloff) {
    case 'linear':
      return 1 - c;
    case 'sharp':
      return (1 - c) * (1 - c);
    case 'root':
      return Math.sqrt(Math.max(0, 1 - c));
    case 'sphere':
      return Math.sqrt(Math.max(0, 1 - c * c));
    case 'inverseSquare':
      return (1 - c) / (1 + 3.5 * c);
    case 'constant':
      return c <= 1 ? 1 : 0;
    case 'random':
      return deterministicVertexNoise(vertexId) * (1 - c * c);
    case 'smooth':
    default:
      return 1 - c * c * (3 - 2 * c);
  }
}

/**
 * Computes distance from a -> b, optionally projected onto the plane perpendicular to viewDir.
 */
function measureDistance(a: Vec3, b: Vec3, viewDir?: Vec3): number {
  const dx = a[0] - b[0];
  const dy = a[1] - b[1];
  const dz = a[2] - b[2];
  if (!viewDir) {
    return Math.hypot(dx, dy, dz);
  }
  const along = dx * viewDir[0] + dy * viewDir[1] + dz * viewDir[2];
  const px = dx - along * viewDir[0];
  const py = dy - along * viewDir[1];
  const pz = dz - along * viewDir[2];
  return Math.hypot(px, py, pz);
}

/**
 * Computes geodesic (edge-connected) distances from selected vertices using multi-source Dijkstra,
 * stopping cleanly at `maxRadius`.
 */
function computeConnectedDistances(
  mesh: MeshData,
  selectedIds: number[],
  maxRadius: number,
  viewDir?: Vec3
): Map<number, number> {
  const posById = new Map<number, Vec3>();
  for (const v of mesh.vertices) {
    posById.set(v.id, v.pos);
  }

  // Build adjacency list from face loops
  const adj = new Map<number, number[]>();
  const addEdge = (u: number, w: number) => {
    let listU = adj.get(u);
    if (!listU) {
      listU = [];
      adj.set(u, listU);
    }
    if (!listU.includes(w)) listU.push(w);
    let listW = adj.get(w);
    if (!listW) {
      listW = [];
      adj.set(w, listW);
    }
    if (!listW.includes(u)) listW.push(u);
  };

  for (const face of mesh.faces) {
    const ids = face.vertIds;
    const len = ids.length;
    for (let i = 0; i < len; i++) {
      addEdge(ids[i], ids[(i + 1) % len]);
    }
  }

  const dist = new Map<number, number>();
  // Simple binary min-heap for fast Dijkstra on dense meshes
  const heap: Array<{ id: number; d: number }> = [];
  const push = (id: number, d: number) => {
    heap.push({ id, d });
    let i = heap.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (heap[p].d <= heap[i].d) break;
      const tmp = heap[p];
      heap[p] = heap[i];
      heap[i] = tmp;
      i = p;
    }
  };
  const pop = () => {
    const top = heap[0];
    const last = heap.pop()!;
    if (heap.length > 0) {
      heap[0] = last;
      let i = 0;
      while (true) {
        let smallest = i;
        const l = 2 * i + 1;
        const r = 2 * i + 2;
        if (l < heap.length && heap[l].d < heap[smallest].d) smallest = l;
        if (r < heap.length && heap[r].d < heap[smallest].d) smallest = r;
        if (smallest === i) break;
        const tmp = heap[i];
        heap[i] = heap[smallest];
        heap[smallest] = tmp;
        i = smallest;
      }
    }
    return top;
  };

  for (const sid of selectedIds) {
    if (!posById.has(sid)) continue;
    dist.set(sid, 0);
    push(sid, 0);
  }

  while (heap.length > 0) {
    const cur = pop();
    const recorded = dist.get(cur.id);
    if (recorded === undefined || cur.d > recorded + 1e-9) continue;
    if (cur.d > maxRadius) break;
    const pCur = posById.get(cur.id);
    const neighbors = adj.get(cur.id);
    if (!pCur || !neighbors) continue;
    for (const nid of neighbors) {
      const pN = posById.get(nid);
      if (!pN) continue;
      const step = measureDistance(pCur, pN, viewDir);
      const nextD = cur.d + step;
      if (nextD > maxRadius) continue;
      const prevD = dist.get(nid);
      if (prevD === undefined || nextD < prevD) {
        dist.set(nid, nextD);
        push(nid, nextD);
      }
    }
  }

  return dist;
}

/**
 * Computes proportional editing influence weights keyed by vertex ID.
 * Selected vertices ALWAYS receive weight 1 so the gizmo tracks them accurately.
 * Non-selected influenced vertices receive `evaluateProportionalFalloff(t) * strength`.
 */
export function computeProportionalWeights(
  mesh: MeshData,
  selectedVertIds: number[],
  settings: ProportionalEditingSettings,
  cameraViewDir?: Vec3
): Record<number, number> {
  const weights: Record<number, number> = {};
  if (selectedVertIds.length === 0) return weights;

  const radius = Math.max(0.0001, settings.radius);
  const strength = Math.max(0, Math.min(2, settings.strength ?? 1));
  const selectedSet = new Set(selectedVertIds);
  const viewDir = settings.projected ? cameraViewDir : undefined;

  if (settings.connectedOnly) {
    const distMap = computeConnectedDistances(mesh, selectedVertIds, radius, viewDir);
    distMap.forEach((distance, vid) => {
      if (selectedSet.has(vid)) {
        weights[vid] = 1;
        return;
      }
      if (strength <= 0) return;
      const t = Math.max(0, Math.min(1, distance / radius));
      const w = evaluateProportionalFalloff(t, settings.falloff, vid) * strength;
      if (w > 0.0005) weights[vid] = w;
    });
    // Guarantee every selected vertex keeps weight 1 even if isolated
    for (const sid of selectedVertIds) {
      weights[sid] = 1;
    }
    return weights;
  }

  const selectedPositions: Vec3[] = [];
  for (const v of mesh.vertices) {
    if (selectedSet.has(v.id)) selectedPositions.push(v.pos);
  }
  if (selectedPositions.length === 0) return weights;

  for (const v of mesh.vertices) {
    if (selectedSet.has(v.id)) {
      weights[v.id] = 1;
      continue;
    }
    if (strength <= 0) continue;
    let minDist = Infinity;
    for (const sp of selectedPositions) {
      const d = measureDistance(v.pos, sp, viewDir);
      if (d < minDist) minDist = d;
    }
    if (minDist > radius) continue;
    const t = Math.max(0, Math.min(1, minDist / radius));
    const w = evaluateProportionalFalloff(t, settings.falloff, v.id) * strength;
    if (w > 0.0005) weights[v.id] = w;
  }

  return weights;
}

/**
 * Maps an effective influence factor in [0, 1] to a crisp viewport heatmap RGB color (0..1):
 * blue (low) -> violet/magenta (mid) -> orange (high) -> bright yellow (full / selected).
 */
export function sampleInfluenceColor(factor: number): [number, number, number] {
  const f = Math.max(0, Math.min(1, factor));
  if (f < 0.35) {
    const t = f / 0.35;
    return [
      0.23 + (0.66 - 0.23) * t,
      0.51 + (0.33 - 0.51) * t,
      0.96 + (0.97 - 0.96) * t,
    ];
  }
  if (f < 0.72) {
    const t = (f - 0.35) / 0.37;
    return [
      0.66 + (0.98 - 0.66) * t,
      0.33 + (0.57 - 0.33) * t,
      0.97 + (0.24 - 0.97) * t,
    ];
  }
  const t = (f - 0.72) / 0.28;
  return [
    0.98 + (1.0 - 0.98) * t,
    0.57 + (0.90 - 0.57) * t,
    0.24 + (0.32 - 0.24) * t,
  ];
}
