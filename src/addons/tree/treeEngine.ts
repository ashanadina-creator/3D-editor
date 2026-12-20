import { MeshData, MeshFace, MeshVertex, Vec3 } from '../../engine/types';

export type TreeSpeciesId =
  | 'fantasy_oak'
  | 'pine_conifer'
  | 'sakura_blossom'
  | 'birch_slim'
  | 'willow_droop';

export type TreeLeafStyle = 'clusters' | 'cards';

export interface TreeParams {
  species: TreeSpeciesId;
  leafStyle: TreeLeafStyle;
  seed: number;
  height: number;
  trunkRadius: number;
  rootFlare: number;
  bend: number;
  twist: number;
  trunkSegments: number;
  radialSegments: number;
  branchLevels: number;
  branchCount: number;
  branchSpreadDeg: number;
  branchUpward: number;
  leafDensity: number;
  leafSize: number;
  barkDark: string;
  barkLight: string;
  leafDark: string;
  leafMid: string;
  leafTip: string;
}

export interface TreeDocument {
  id: string;
  name: string;
  linkedObjectId?: string;
  params: TreeParams;
}

export interface TreePresetMeta {
  id: TreeSpeciesId;
  label: string;
  desc: string;
  swatch: string;
  defaults: Partial<TreeParams>;
}

export const TREE_PRESETS: TreePresetMeta[] = [
  {
    id: 'fantasy_oak',
    label: 'Oak Fantasi',
    desc: 'Batang kokoh, akar melebar & kanopi berlapis hijau cerah',
    swatch: '#5fa33c',
    defaults: {
      leafStyle: 'clusters',
      height: 3.8,
      trunkRadius: 0.24,
      rootFlare: 0.65,
      bend: 0.28,
      twist: 0.35,
      trunkSegments: 7,
      radialSegments: 7,
      branchLevels: 2,
      branchCount: 5,
      branchSpreadDeg: 52,
      branchUpward: 0.55,
      leafDensity: 1.0,
      leafSize: 0.68,
      barkDark: '#4a3525',
      barkLight: '#856242',
      leafDark: '#2f5f29',
      leafMid: '#5fa33c',
      leafTip: '#a8da5d',
    },
  },
  {
    id: 'pine_conifer',
    label: 'Pinus / Cemara',
    desc: 'Tinggi ramping dengan lapisan daun kerucut bertingkat',
    swatch: '#2f6e49',
    defaults: {
      leafStyle: 'clusters',
      height: 4.8,
      trunkRadius: 0.16,
      rootFlare: 0.4,
      bend: 0.08,
      twist: 0.1,
      trunkSegments: 8,
      radialSegments: 6,
      branchLevels: 1,
      branchCount: 6,
      branchSpreadDeg: 68,
      branchUpward: -0.22,
      leafDensity: 1.15,
      leafSize: 0.58,
      barkDark: '#3c2b21',
      barkLight: '#6b4d3b',
      leafDark: '#1b3d2b',
      leafMid: '#2f6e49',
      leafTip: '#64a36e',
    },
  },
  {
    id: 'sakura_blossom',
    label: 'Sakura',
    desc: 'Cabang melengkung anggun dengan kelopak merah muda lembut',
    swatch: '#f29cb8',
    defaults: {
      leafStyle: 'clusters',
      height: 3.4,
      trunkRadius: 0.19,
      rootFlare: 0.55,
      bend: 0.42,
      twist: 0.45,
      trunkSegments: 7,
      radialSegments: 7,
      branchLevels: 2,
      branchCount: 5,
      branchSpreadDeg: 62,
      branchUpward: 0.36,
      leafDensity: 1.05,
      leafSize: 0.62,
      barkDark: '#3f2e32',
      barkLight: '#6e5257',
      leafDark: '#b85c7e',
      leafMid: '#f29cb8',
      leafTip: '#ffe0ea',
    },
  },
  {
    id: 'birch_slim',
    label: 'Birch',
    desc: 'Batang putih ramping dengan dedaunan kuning-hijau segar',
    swatch: '#94be4b',
    defaults: {
      leafStyle: 'cards',
      height: 4.2,
      trunkRadius: 0.13,
      rootFlare: 0.32,
      bend: 0.16,
      twist: 0.18,
      trunkSegments: 8,
      radialSegments: 6,
      branchLevels: 2,
      branchCount: 5,
      branchSpreadDeg: 40,
      branchUpward: 0.72,
      leafDensity: 1.1,
      leafSize: 0.55,
      barkDark: '#4d4a44',
      barkLight: '#dedad0',
      leafDark: '#517a2c',
      leafMid: '#94be4b',
      leafTip: '#d9df6d',
    },
  },
  {
    id: 'willow_droop',
    label: 'Willow',
    desc: 'Tajuk lebar dengan untaian daun menggantung ke bawah',
    swatch: '#6ea352',
    defaults: {
      leafStyle: 'cards',
      height: 3.9,
      trunkRadius: 0.25,
      rootFlare: 0.7,
      bend: 0.24,
      twist: 0.32,
      trunkSegments: 7,
      radialSegments: 7,
      branchLevels: 2,
      branchCount: 6,
      branchSpreadDeg: 70,
      branchUpward: 0.22,
      leafDensity: 1.25,
      leafSize: 0.65,
      barkDark: '#463829',
      barkLight: '#756048',
      leafDark: '#365e2d',
      leafMid: '#6ea352',
      leafTip: '#b7d479',
    },
  },
];

export const DEFAULT_TREE_PARAMS: TreeParams = {
  species: 'fantasy_oak',
  leafStyle: 'clusters',
  seed: 1042,
  height: 3.8,
  trunkRadius: 0.24,
  rootFlare: 0.65,
  bend: 0.28,
  twist: 0.35,
  trunkSegments: 7,
  radialSegments: 7,
  branchLevels: 2,
  branchCount: 5,
  branchSpreadDeg: 52,
  branchUpward: 0.55,
  leafDensity: 1.0,
  leafSize: 0.68,
  barkDark: '#4a3525',
  barkLight: '#856242',
  leafDark: '#2f5f29',
  leafMid: '#5fa33c',
  leafTip: '#a8da5d',
};

export function createPresetTreeDoc(species: TreeSpeciesId, seed = 1042): TreeDocument {
  const preset = TREE_PRESETS.find((p) => p.id === species) ?? TREE_PRESETS[0];
  return {
    id: `tree-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
    name: preset.label,
    params: {
      ...DEFAULT_TREE_PARAMS,
      ...preset.defaults,
      species: preset.id,
      seed,
    },
  };
}

export function normalizeTreeDoc(raw: unknown): TreeDocument {
  if (!raw || typeof raw !== 'object') return createPresetTreeDoc('fantasy_oak');
  const obj = raw as Partial<TreeDocument> & { params?: Partial<TreeParams> };
  const species = TREE_PRESETS.some((p) => p.id === obj.params?.species)
    ? (obj.params!.species as TreeSpeciesId)
    : 'fantasy_oak';
  const preset = TREE_PRESETS.find((p) => p.id === species) ?? TREE_PRESETS[0];
  return {
    id: typeof obj.id === 'string' && obj.id ? obj.id : `tree-${Date.now()}`,
    name: typeof obj.name === 'string' && obj.name ? obj.name : preset.label,
    linkedObjectId: typeof obj.linkedObjectId === 'string' ? obj.linkedObjectId : undefined,
    params: {
      ...DEFAULT_TREE_PARAMS,
      ...preset.defaults,
      ...(obj.params ?? {}),
      species,
    },
  };
}

// ---------- Vector & PRNG helpers ----------

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function add3(a: Vec3, b: Vec3): Vec3 {
  return [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
}

function sub3(a: Vec3, b: Vec3): Vec3 {
  return [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
}

function scale3(a: Vec3, s: number): Vec3 {
  return [a[0] * s, a[1] * s, a[2] * s];
}

function dot3(a: Vec3, b: Vec3): number {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

function cross3(a: Vec3, b: Vec3): Vec3 {
  return [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
  ];
}

function len3(a: Vec3): number {
  return Math.sqrt(a[0] * a[0] + a[1] * a[1] + a[2] * a[2]);
}

function norm3(a: Vec3): Vec3 {
  const l = len3(a);
  return l > 1e-6 ? [a[0] / l, a[1] / l, a[2] / l] : [0, 1, 0];
}

interface MeshBuilder {
  vertices: MeshVertex[];
  faces: MeshFace[];
  nextVertId: number;
  nextFaceId: number;
  addVert: (pos: Vec3, path: number, river: number, cavity: number) => number;
  addFace: (vertIds: number[], uvs?: [number, number][]) => void;
}

function createMeshBuilder(): MeshBuilder {
  const vertices: MeshVertex[] = [];
  const faces: MeshFace[] = [];
  let nextVertId = 1;
  let nextFaceId = 1;
  return {
    vertices,
    faces,
    get nextVertId() {
      return nextVertId;
    },
    get nextFaceId() {
      return nextFaceId;
    },
    addVert(pos, path, river, cavity) {
      const id = nextVertId++;
      vertices.push({
        id,
        pos,
        attrs: {
          path: clamp01(path),
          river: clamp01(river),
          cavity: clamp01(cavity),
        },
      });
      return id;
    },
    addFace(vertIds, uvs) {
      faces.push({
        id: nextFaceId++,
        vertIds,
        ...(uvs ? { uvs } : {}),
      });
    },
  };
}

/**
 * Sweeps a tapered cylindrical tube along a polyline with parallel-transport framing
 * so branches remain twist-free and cleanly capped at tips.
 */
function addBranchTube(
  mb: MeshBuilder,
  points: Vec3[],
  radii: number[],
  sides: number,
  cavityStart = 0.25,
  cavityEnd = 0.78,
  uvVScale = 1
) {
  if (points.length < 2) return;
  const ringCount = points.length;
  const rings: number[][] = [];
  let prevTangent = norm3(sub3(points[1], points[0]));
  let refUp: Vec3 = Math.abs(prevTangent[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0];
  let right = norm3(cross3(prevTangent, refUp));
  let forward = norm3(cross3(right, prevTangent));

  for (let i = 0; i < ringCount; i++) {
    const t = i / (ringCount - 1);
    const tangent =
      i === 0
        ? norm3(sub3(points[1], points[0]))
        : i === ringCount - 1
        ? norm3(sub3(points[i], points[i - 1]))
        : norm3(sub3(points[i + 1], points[i - 1]));

    // Parallel transport frame update
    const axis = cross3(prevTangent, tangent);
    const axisLen = len3(axis);
    if (axisLen > 1e-4) {
      const k = scale3(axis, 1 / axisLen);
      const angle = Math.acos(Math.max(-1, Math.min(1, dot3(prevTangent, tangent))));
      const c = Math.cos(angle);
      const s = Math.sin(angle);
      right = norm3(
        add3(add3(scale3(right, c), scale3(cross3(k, right), s)), scale3(k, dot3(k, right) * (1 - c)))
      );
      forward = norm3(cross3(right, tangent));
    }
    prevTangent = tangent;

    const r = Math.max(0.012, radii[i]);
    const ring: number[] = [];
    const baseCav = cavityStart + (cavityEnd - cavityStart) * t;
    for (let s = 0; s < sides; s++) {
      const ang = (s / sides) * Math.PI * 2;
      const dir = add3(scale3(right, Math.cos(ang)), scale3(forward, Math.sin(ang)));
      const p = add3(points[i], scale3(dir, r));
      // Slightly darken undersides of angled branches for richer volume
      const sideCav = clamp01(baseCav + dir[1] * 0.14);
      ring.push(mb.addVert(p, 0, 0, sideCav));
    }
    rings.push(ring);
  }

  for (let i = 0; i < ringCount - 1; i++) {
    const r0 = rings[i];
    const r1 = rings[i + 1];
    const v0 = (i / (ringCount - 1)) * uvVScale;
    const v1 = ((i + 1) / (ringCount - 1)) * uvVScale;
    for (let s = 0; s < sides; s++) {
      const sn = (s + 1) % sides;
      const u0 = s / sides;
      const u1 = (s + 1) / sides;
      mb.addFace(
        [r0[s], r0[sn], r1[sn], r1[s]],
        [
          [u0, v0],
          [u1, v0],
          [u1, v1],
          [u0, v1],
        ]
      );
    }
  }

  // Cap top tip
  const topRing = rings[ringCount - 1];
  const tipCenter = mb.addVert(points[ringCount - 1], 0, 0, clamp01(cavityEnd + 0.08));
  for (let s = 0; s < sides; s++) {
    const sn = (s + 1) % sides;
    mb.addFace([topRing[s], topRing[sn], tipCenter]);
  }
}

/**
 * Adds a sculpted, slightly flattened low-poly organic foliage cluster puff
 * with top-lit sunlight gradient (river) and underside AO (cavity).
 */
function addFoliageCluster(
  mb: MeshBuilder,
  center: Vec3,
  radiusX: number,
  radiusY: number,
  radiusZ: number,
  rand: () => number,
  sunBase: number,
  segments = 6,
  rings = 4
) {
  const ringIds: number[][] = [];
  const wobblePhase = rand() * Math.PI * 2;
  const topId = mb.addVert(
    [center[0], center[1] + radiusY * (0.94 + rand() * 0.14), center[2]],
    1,
    clamp01(sunBase + 0.36),
    0.96
  );

  for (let r = 1; r < rings; r++) {
    const phi = (r / rings) * Math.PI;
    const sinP = Math.sin(phi);
    const cosP = Math.cos(phi);
    const row: number[] = [];
    for (let s = 0; s < segments; s++) {
      const theta = (s / segments) * Math.PI * 2 + (r % 2) * (Math.PI / segments) * 0.5;
      const lobe = 0.86 + 0.24 * Math.sin(theta * 3 + wobblePhase + r * 1.1) * sinP + (rand() - 0.5) * 0.14;
      const px = center[0] + Math.cos(theta) * sinP * radiusX * lobe;
      const py = center[1] + cosP * radiusY * (cosP > 0 ? 1.02 : 0.82) * (0.92 + (rand() - 0.5) * 0.12);
      const pz = center[2] + Math.sin(theta) * sinP * radiusZ * lobe;
      const sun = clamp01(sunBase + cosP * 0.34 + (rand() - 0.5) * 0.12);
      const cav = clamp01(0.56 + cosP * 0.4);
      row.push(mb.addVert([px, py, pz], 1, sun, cav));
    }
    ringIds.push(row);
  }

  const botId = mb.addVert(
    [center[0], center[1] - radiusY * 0.72, center[2]],
    1,
    clamp01(sunBase - 0.28),
    0.26
  );

  // Top cap
  const first = ringIds[0];
  for (let s = 0; s < segments; s++) {
    const sn = (s + 1) % segments;
    mb.addFace([topId, first[sn], first[s]]);
  }
  // Middle bands
  for (let r = 0; r < ringIds.length - 1; r++) {
    const a = ringIds[r];
    const b = ringIds[r + 1];
    for (let s = 0; s < segments; s++) {
      const sn = (s + 1) % segments;
      mb.addFace([a[s], a[sn], b[sn], b[s]]);
    }
  }
  // Bottom cap
  const last = ringIds[ringIds.length - 1];
  for (let s = 0; s < segments; s++) {
    const sn = (s + 1) % segments;
    mb.addFace([last[s], last[sn], botId]);
  }
}

/**
 * Adds a tiered pine/conifer needle skirt cone around a center point.
 */
function addPineTier(
  mb: MeshBuilder,
  center: Vec3,
  radius: number,
  height: number,
  droop: number,
  segments: number,
  rand: () => number,
  sunBase: number
) {
  const apex = mb.addVert([center[0], center[1] + height, center[2]], 1, clamp01(sunBase + 0.35), 0.94);
  const skirt: number[] = [];
  for (let s = 0; s < segments; s++) {
    const ang = (s / segments) * Math.PI * 2;
    const isTip = s % 2 === 0;
    const r = radius * (isTip ? 1.0 + rand() * 0.16 : 0.76 + rand() * 0.12);
    const yDrop = isTip ? -droop : -droop * 0.35;
    skirt.push(
      mb.addVert(
        [center[0] + Math.cos(ang) * r, center[1] + yDrop, center[2] + Math.sin(ang) * r],
        1,
        clamp01(sunBase + (isTip ? 0.14 : -0.18)),
        isTip ? 0.62 : 0.34
      )
    );
  }
  for (let s = 0; s < segments; s++) {
    const sn = (s + 1) % segments;
    mb.addFace([apex, skirt[sn], skirt[s]]);
  }
  // Underside close so tree looks solid from low camera angles
  const under = mb.addVert([center[0], center[1] - droop * 0.1, center[2]], 1, clamp01(sunBase - 0.3), 0.2);
  for (let s = 0; s < segments; s++) {
    const sn = (s + 1) % segments;
    mb.addFace([under, skirt[s], skirt[sn]]);
  }
}

/**
 * Adds a crossed tuft of leaf cards (or drooping ribbon cards for Willow).
 */
function addLeafCardTuft(
  mb: MeshBuilder,
  center: Vec3,
  size: number,
  rand: () => number,
  sunBase: number,
  droopDown = false
) {
  const count = droopDown ? 3 : 3;
  for (let i = 0; i < count; i++) {
    const yaw = (i / count) * Math.PI + rand() * 0.5;
    const cx = Math.cos(yaw);
    const cz = Math.sin(yaw);
    const w = size * (droopDown ? 0.28 : 0.55);
    const h = size * (droopDown ? 1.25 : 0.72);
    const tilt = droopDown ? -0.12 + (rand() - 0.5) * 0.18 : (rand() - 0.5) * 0.55;
    const off: Vec3 = [cx * size * 0.14 * (rand() - 0.5), (rand() - 0.5) * size * 0.12, cz * size * 0.14 * (rand() - 0.5)];
    const root = add3(center, off);

    const p0: Vec3 = [root[0] - cx * w * 0.18, root[1] + (droopDown ? h * 0.1 : -h * 0.35), root[2] - cz * w * 0.18];
    const p1: Vec3 = [root[0] + cx * w, root[1] + (droopDown ? -h * 0.38 : h * 0.05) + tilt * 0.3, root[2] + cz * w];
    const p2: Vec3 = [root[0] + tilt * 0.25, root[1] + (droopDown ? -h : h * 0.62), root[2] + tilt * 0.25];
    const p3: Vec3 = [root[0] - cx * w, root[1] + (droopDown ? -h * 0.38 : h * 0.05) - tilt * 0.3, root[2] - cz * w];

    const v0 = mb.addVert(p0, 1, clamp01(sunBase + (droopDown ? 0.22 : -0.15)), droopDown ? 0.85 : 0.4);
    const v1 = mb.addVert(p1, 1, clamp01(sunBase + 0.08), 0.72);
    const v2 = mb.addVert(p2, 1, clamp01(sunBase + (droopDown ? -0.25 : 0.38)), droopDown ? 0.42 : 0.96);
    const v3 = mb.addVert(p3, 1, clamp01(sunBase + 0.05), 0.68);
    mb.addFace(
      [v0, v1, v2, v3],
      [
        [0.5, 0],
        [1, 0.5],
        [0.5, 1],
        [0, 0.5],
      ]
    );
  }
}

export function buildTreeMeshData(doc: TreeDocument): MeshData {
  const p = doc.params;
  const rand = mulberry32(Math.floor(p.seed) || 1042);
  const mb = createMeshBuilder();

  const trunkSegs = Math.max(4, Math.min(12, Math.round(p.trunkSegments)));
  const radSegs = Math.max(5, Math.min(10, Math.round(p.radialSegments)));
  const levels = Math.max(0, Math.min(3, Math.round(p.branchLevels)));
  const isPine = p.species === 'pine_conifer';
  const isWillow = p.species === 'willow_droop';

  // 1. Main Trunk curve
  const trunkPts: Vec3[] = [];
  const trunkRadii: number[] = [];
  const bendAngle = rand() * Math.PI * 2;
  const bx = Math.cos(bendAngle);
  const bz = Math.sin(bendAngle);
  const trunkTopRatio = isPine ? 0.96 : 0.72;
  const trunkH = p.height * trunkTopRatio;

  for (let i = 0; i <= trunkSegs; i++) {
    const t = i / trunkSegs;
    const sway = Math.sin(t * Math.PI * 1.15) * p.bend * 0.65 * t;
    const spiral = Math.sin(t * Math.PI * 2) * p.twist * 0.14 * t;
    const x = bx * sway - bz * spiral;
    const z = bz * sway + bx * spiral;
    const y = t * trunkH;
    const flare = t < 0.25 ? Math.pow(1 - t / 0.25, 2) * p.rootFlare * p.trunkRadius : 0;
    const r = p.trunkRadius * (1 - t * (isPine ? 0.88 : 0.66)) + flare;
    trunkPts.push([x, y, z]);
    trunkRadii.push(r);
  }
  addBranchTube(mb, trunkPts, trunkRadii, radSegs, 0.22, 0.72, 3);

  // 2. Sculpted root buttresses radiating at ground level
  if (p.rootFlare > 0.2) {
    const rootCount = isPine ? 4 : 5;
    for (let i = 0; i < rootCount; i++) {
      const ang = (i / rootCount) * Math.PI * 2 + (rand() - 0.5) * 0.45;
      const dx = Math.cos(ang);
      const dz = Math.sin(ang);
      const reach = p.trunkRadius * (1.8 + p.rootFlare * 1.8 + rand() * 0.4);
      const rPts: Vec3[] = [
        [dx * p.trunkRadius * 0.45, p.trunkRadius * 0.9, dz * p.trunkRadius * 0.45],
        [dx * reach * 0.55, p.trunkRadius * 0.34, dz * reach * 0.55],
        [dx * reach, -0.04, dz * reach],
      ];
      const rRad = [p.trunkRadius * 0.42, p.trunkRadius * 0.26, p.trunkRadius * 0.08];
      addBranchTube(mb, rPts, rRad, 5, 0.15, 0.38, 1);
    }
  }

  // Track foliage anchors generated at branch tips
  const canopyTips: { pos: Vec3; scale: number; sun: number; droop?: boolean }[] = [];

  if (isPine) {
    // Tiered drooping pine skirts around upper 72% of trunk
    const tiers = Math.max(4, Math.min(8, Math.round(p.branchCount + 1)));
    for (let t = 0; t < tiers; t++) {
      const frac = t / Math.max(1, tiers - 1);
      const yNorm = 0.28 + frac * 0.66;
      const idxF = yNorm * trunkSegs;
      const i0 = Math.min(trunkSegs - 1, Math.floor(idxF));
      const f = idxF - i0;
      const cx = trunkPts[i0][0] + (trunkPts[i0 + 1][0] - trunkPts[i0][0]) * f;
      const cy = trunkPts[i0][1] + (trunkPts[i0 + 1][1] - trunkPts[i0][1]) * f;
      const cz = trunkPts[i0][2] + (trunkPts[i0 + 1][2] - trunkPts[i0][2]) * f;
      const tierRadius = p.leafSize * (2.15 - frac * 1.48) * (0.85 + p.leafDensity * 0.2);
      const tierH = (p.height * 0.72) / tiers * 1.45;
      addPineTier(
        mb,
        [cx, cy, cz],
        Math.max(0.32, tierRadius),
        Math.max(0.45, tierH),
        tierRadius * 0.22,
        12,
        rand,
        0.25 + frac * 0.62
      );
    }
  } else {
    // Recursive organic branching for Oak, Sakura, Birch, Willow
    const spreadRad = (p.branchSpreadDeg * Math.PI) / 180;

    const spawnBranch = (
      start: Vec3,
      dir: Vec3,
      length: number,
      radius: number,
      level: number
    ) => {
      const segs = level === 1 ? 4 : 3;
      const pts: Vec3[] = [start];
      const rads: number[] = [radius];
      let cur = start;
      let d = norm3(dir);
      const droopStep = isWillow ? -0.26 : p.species === 'sakura_blossom' ? 0.04 : 0.1;

      for (let i = 1; i <= segs; i++) {
        const u = i / segs;
        d = norm3([
          d[0] + (rand() - 0.5) * 0.25,
          d[1] + droopStep * (isWillow ? u * 1.6 : 1 - u * 0.4),
          d[2] + (rand() - 0.5) * 0.25,
        ]);
        cur = add3(cur, scale3(d, length / segs));
        pts.push(cur);
        rads.push(radius * (1 - u * 0.62));
      }

      addBranchTube(mb, pts, rads, level === 1 ? Math.max(5, radSegs - 1) : 5, 0.34, 0.76, 2);

      const endPos = pts[pts.length - 1];
      const endSun = clamp01((endPos[1] / Math.max(1, p.height)) * 0.85 + 0.12);

      if (level >= levels) {
        canopyTips.push({ pos: endPos, scale: 1.0, sun: endSun, droop: isWillow });
        if (p.leafDensity >= 0.85) {
          canopyTips.push({
            pos: add3(pts[Math.max(1, pts.length - 2)], [
              (rand() - 0.5) * 0.25,
              0.12,
              (rand() - 0.5) * 0.25,
            ]),
            scale: 0.78,
            sun: clamp01(endSun - 0.16),
            droop: isWillow,
          });
        }
        return;
      }

      const subCount = level === 1 ? (p.branchCount >= 5 ? 3 : 2) : 2;
      for (let c = 0; c < subCount; c++) {
        const az = rand() * Math.PI * 2;
        const spread = spreadRad * (0.55 + rand() * 0.35);
        const childDir = norm3([
          d[0] + Math.cos(az) * Math.sin(spread),
          d[1] + p.branchUpward * 0.45 + (rand() - 0.4) * 0.25,
          d[2] + Math.sin(az) * Math.sin(spread),
        ]);
        const anchorIdx = c === 0 ? pts.length - 1 : Math.max(1, pts.length - 2);
        spawnBranch(pts[anchorIdx], childDir, length * (0.64 + rand() * 0.14), rads[anchorIdx] * 0.68, level + 1);
      }
    };

    const primaryCount = Math.max(2, Math.min(8, Math.round(p.branchCount)));
    const crownStartIdx = Math.max(2, Math.floor(trunkSegs * 0.48));
    for (let i = 0; i < primaryCount; i++) {
      const frac = i / Math.max(1, primaryCount - 1);
      const tIdx = Math.min(
        trunkSegs,
        crownStartIdx + Math.round(frac * (trunkSegs - crownStartIdx))
      );
      const start = trunkPts[tIdx];
      const baseR = trunkRadii[tIdx] * 0.72;
      const az = (i / primaryCount) * Math.PI * 2 + (rand() - 0.5) * 0.55;
      const tilt = spreadRad * (0.72 + (1 - frac) * 0.25);
      const dir = norm3([
        Math.cos(az) * Math.sin(tilt),
        Math.cos(tilt) * 0.65 + p.branchUpward * 0.55,
        Math.sin(az) * Math.sin(tilt),
      ]);
      const bLen = p.height * (0.38 + (1 - frac) * 0.16) * (0.85 + rand() * 0.25);
      spawnBranch(start, dir, bLen, baseR, 1);
    }

    // Add a central crown leader branch/pad so the silhouette stays full and balanced
    const apexPt = trunkPts[trunkPts.length - 1];
    canopyTips.push({
      pos: [apexPt[0], apexPt[1] + p.leafSize * 0.55, apexPt[2]],
      scale: 1.22,
      sun: 0.92,
    });
  }

  // 3. Populate foliage geometry at all tip anchors
  const puffMult = Math.max(1, Math.min(3, Math.round(p.leafDensity * 1.45)));
  for (const tip of canopyTips) {
    const baseR = p.leafSize * tip.scale;
    if (p.leafStyle === 'cards' || tip.droop) {
      const count = puffMult * (tip.droop ? 3 : 3);
      for (let i = 0; i < count; i++) {
        const jx = (rand() - 0.5) * baseR * 1.15;
        const jy = tip.droop ? rand() * baseR * 0.35 : (rand() - 0.35) * baseR * 0.7;
        const jz = (rand() - 0.5) * baseR * 1.15;
        addLeafCardTuft(
          mb,
          [tip.pos[0] + jx, tip.pos[1] + jy, tip.pos[2] + jz],
          baseR * (0.72 + rand() * 0.4),
          rand,
          tip.sun,
          Boolean(tip.droop)
        );
      }
    } else {
      // Painterly layered foliage puff cluster (like fantasy valley trees!)
      addFoliageCluster(
        mb,
        tip.pos,
        baseR * (0.95 + rand() * 0.25),
        baseR * (0.68 + rand() * 0.16),
        baseR * (0.95 + rand() * 0.25),
        rand,
        tip.sun,
        6,
        4
      );
      for (let k = 1; k < puffMult; k++) {
        const ang = (k / puffMult) * Math.PI * 2 + rand() * 1.2;
        const dist = baseR * (0.55 + rand() * 0.28);
        const subScale = 0.58 + rand() * 0.25;
        addFoliageCluster(
          mb,
          [
            tip.pos[0] + Math.cos(ang) * dist,
            tip.pos[1] + (rand() - 0.45) * baseR * 0.35,
            tip.pos[2] + Math.sin(ang) * dist,
          ],
          baseR * subScale * 1.05,
          baseR * subScale * 0.72,
          baseR * subScale * 1.05,
          rand,
          clamp01(tip.sun + (rand() - 0.5) * 0.18),
          6,
          3
        );
      }
    }
  }

  return {
    vertices: mb.vertices,
    faces: mb.faces,
    nextVertId: mb.nextVertId,
    nextFaceId: mb.nextFaceId,
  };
}
