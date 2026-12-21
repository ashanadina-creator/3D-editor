import {
  GeometryLink,
  GeometryNode,
  GeometryNodeGraphData,
  GeometryNodeType,
  GeometrySocketKind,
  MeshData,
  Vec3,
} from './types';
import {
  add3,
  addBranchTube,
  addFoliageCluster,
  addLeafCardTuft,
  addPineTier,
  addWeldedBranchTube,
  clamp01,
  createEmptyMesh,
  createMeshBuilder,
  mergeMeshData,
  mulberry32,
  norm3,
  scale3,
  transformMeshData,
  TubeHandle,
} from './geometryPrimitives';

// ---------- Socket & Node Catalog (UI + Validation) ----------

export interface GeometrySocketDef {
  id: string;
  label: string;
  kind: GeometrySocketKind;
}

export const GEOMETRY_SOCKET_DOT_CLASS: Record<GeometrySocketKind, string> = {
  geometry: 'bg-emerald-400',
  curve: 'bg-cyan-400',
  points: 'bg-amber-300',
  number: 'bg-slate-300',
  vector: 'bg-violet-400',
};

export const GEOMETRY_NODE_OUTPUTS: Record<GeometryNodeType, GeometrySocketDef[]> = {
  groupInput: [
    { id: 'seed', label: 'Seed', kind: 'number' },
    { id: 'height', label: 'Height', kind: 'number' },
    { id: 'radius', label: 'Trunk Radius', kind: 'number' },
    { id: 'rootFlare', label: 'Root Flare', kind: 'number' },
    { id: 'bend', label: 'Bend', kind: 'number' },
    { id: 'twist', label: 'Twist', kind: 'number' },
    { id: 'branchCount', label: 'Branch Count', kind: 'number' },
    { id: 'leafSize', label: 'Leaf Size', kind: 'number' },
    { id: 'leafDensity', label: 'Leaf Density', kind: 'number' },
  ],
  geoValue: [{ id: 'value', label: 'Value', kind: 'number' }],
  geometryInput: [{ id: 'geometry', label: 'Geometry', kind: 'geometry' }],
  curveLine: [{ id: 'curve', label: 'Curve', kind: 'curve' }],
  curveBend: [{ id: 'curve', label: 'Curve', kind: 'curve' }],
  rootButtress: [{ id: 'curve', label: 'Curve', kind: 'curve' }],
  recursiveBranches: [
    { id: 'curve', label: 'Skeleton Curve', kind: 'curve' },
    { id: 'points', label: 'Tip Points', kind: 'points' },
  ],
  curveToMesh: [{ id: 'geometry', label: 'Geometry', kind: 'geometry' }],
  pineTiers: [
    { id: 'geometry', label: 'Tier Mesh', kind: 'geometry' },
    { id: 'points', label: 'Card Points', kind: 'points' },
  ],
  curveToPoints: [{ id: 'points', label: 'Points', kind: 'points' }],
  distributeFoliage: [{ id: 'geometry', label: 'Foliage', kind: 'geometry' }],
  joinGeometry: [{ id: 'geometry', label: 'Geometry', kind: 'geometry' }],
  transformGeometry: [{ id: 'geometry', label: 'Geometry', kind: 'geometry' }],
  geoMath: [{ id: 'value', label: 'Value', kind: 'number' }],
  groupOutput: [],
};

export const GEOMETRY_NODE_INPUTS: Partial<Record<GeometryNodeType, GeometrySocketDef[]>> = {
  curveLine: [
    { id: 'height', label: 'Height', kind: 'number' },
    { id: 'radius', label: 'Base Radius', kind: 'number' },
    { id: 'rootFlare', label: 'Root Flare', kind: 'number' },
  ],
  curveBend: [
    { id: 'curve', label: 'Curve', kind: 'curve' },
    { id: 'bend', label: 'Bend', kind: 'number' },
    { id: 'twist', label: 'Twist', kind: 'number' },
    { id: 'seed', label: 'Seed', kind: 'number' },
  ],
  rootButtress: [
    { id: 'curve', label: 'Spine Curve', kind: 'curve' },
    { id: 'flare', label: 'Flare', kind: 'number' },
    { id: 'seed', label: 'Seed', kind: 'number' },
  ],
  recursiveBranches: [
    { id: 'curve', label: 'Spine Curve', kind: 'curve' },
    { id: 'count', label: 'Branch Count', kind: 'number' },
    { id: 'seed', label: 'Seed', kind: 'number' },
  ],
  curveToMesh: [{ id: 'curve', label: 'Curve', kind: 'curve' }],
  pineTiers: [
    { id: 'curve', label: 'Spine Curve', kind: 'curve' },
    { id: 'tiers', label: 'Tiers', kind: 'number' },
    { id: 'size', label: 'Leaf Size', kind: 'number' },
    { id: 'density', label: 'Leaf Density', kind: 'number' },
    { id: 'seed', label: 'Seed', kind: 'number' },
  ],
  curveToPoints: [
    { id: 'curve', label: 'Curve', kind: 'curve' },
    { id: 'count', label: 'Count', kind: 'number' },
    { id: 'size', label: 'Offset', kind: 'number' },
    { id: 'seed', label: 'Seed', kind: 'number' },
  ],
  distributeFoliage: [
    { id: 'points', label: 'Points', kind: 'points' },
    { id: 'size', label: 'Size', kind: 'number' },
    { id: 'density', label: 'Density', kind: 'number' },
    { id: 'seed', label: 'Seed', kind: 'number' },
  ],
  joinGeometry: [
    { id: 'geometryA', label: 'Geometry A', kind: 'geometry' },
    { id: 'geometryB', label: 'Geometry B', kind: 'geometry' },
  ],
  transformGeometry: [{ id: 'geometry', label: 'Geometry', kind: 'geometry' }],
  geoMath: [
    { id: 'valueA', label: 'Value A', kind: 'number' },
    { id: 'valueB', label: 'Value B', kind: 'number' },
  ],
  groupOutput: [
    { id: 'geometry', label: 'Geometry (Batang)', kind: 'geometry' },
    { id: 'secondary', label: 'Secondary (Daun)', kind: 'geometry' },
  ],
};

export const GEOMETRY_NODE_GROUPS: {
  title: string;
  items: { type: GeometryNodeType; label: string; description: string }[];
}[] = [
  {
    title: 'Input',
    items: [
      { type: 'groupInput', label: 'Group Input', description: 'Parameter utama yang bisa dipakai ulang' },
      { type: 'geoValue', label: 'Value', description: 'Angka skalar (dapat dianimasikan)' },
      { type: 'geometryInput', label: 'Base Geometry', description: 'Mesh dasar objek saat ini' },
    ],
  },
  {
    title: 'Curve',
    items: [
      { type: 'curveLine', label: 'Curve Line', description: 'Garis tulang punggung / batang meruncing' },
      { type: 'curveBend', label: 'Curve Bend & Twist', description: 'Lengkungan & puntiran organik berbasis seed' },
    ],
  },
  {
    title: 'Grow / Branch',
    items: [
      { type: 'rootButtress', label: 'Root Buttress', description: 'Akar menyebar menempel pangkal batang' },
      { type: 'recursiveBranches', label: 'Recursive Branches', description: 'Percabangan rekursif + titik ujung daun' },
    ],
  },
  {
    title: 'Mesh & Foliage',
    items: [
      { type: 'curveToMesh', label: 'Curve to Mesh', description: 'Sweep kurva jadi mesh silinder + UV cabang' },
      { type: 'pineTiers', label: 'Conifer Tiers', description: 'Lapisan daun kerucut bertingkat (pinus/cemara)' },
      { type: 'curveToPoints', label: 'Curve to Points', description: 'Sebar titik sepanjang kurva' },
      { type: 'distributeFoliage', label: 'Distribute Foliage', description: 'Cluster puff / kartu daun UV penuh [0..1]' },
    ],
  },
  {
    title: 'Geometry & Math',
    items: [
      { type: 'joinGeometry', label: 'Join Geometry', description: 'Gabung dua aliran geometry menjadi satu' },
      { type: 'transformGeometry', label: 'Transform', description: 'Geser, putar, dan skala mesh' },
      { type: 'geoMath', label: 'Math', description: 'Tambah, kurang, kali, bagi angka' },
    ],
  },
  {
    title: 'Output',
    items: [
      { type: 'groupOutput', label: 'Group Output', description: 'Output Geometry utama & sekunder' },
    ],
  },
];

export const GEOMETRY_NODE_COLORS: Record<GeometryNodeType, string> = {
  groupInput: 'border-sky-400/55',
  geoValue: 'border-amber-400/50',
  geometryInput: 'border-emerald-400/45',
  curveLine: 'border-cyan-400/55',
  curveBend: 'border-cyan-400/65',
  rootButtress: 'border-orange-400/55',
  recursiveBranches: 'border-orange-400/70',
  curveToMesh: 'border-violet-400/60',
  pineTiers: 'border-teal-400/60',
  curveToPoints: 'border-amber-400/60',
  distributeFoliage: 'border-lime-400/60',
  joinGeometry: 'border-emerald-400/55',
  transformGeometry: 'border-indigo-400/55',
  geoMath: 'border-slate-400/55',
  groupOutput: 'border-emerald-400/75',
};

export function createDefaultGeometryNode(type: GeometryNodeType, id?: string): GeometryNode {
  const nid = id ?? `geo-${type}-${Date.now()}-${Math.floor(Math.random() * 1000)}`;
  switch (type) {
    case 'groupInput':
      return {
        id: nid,
        type,
        name: 'Group Input',
        seed: 1042,
        height: 3.8,
        radius: 0.24,
        rootFlare: 0.65,
        bend: 0.28,
        twist: 0.35,
        count: 5,
        size: 0.68,
        density: 1.0,
      };
    case 'geoValue':
      return { id: nid, type, name: 'Value', value: 1 };
    case 'geometryInput':
      return { id: nid, type, name: 'Base Geometry' };
    case 'curveLine':
      return {
        id: nid,
        type,
        name: 'Curve Line',
        height: 2.75,
        segments: 7,
        radius: 0.24,
        tipRatio: 0.34,
        rootFlare: 0.65,
      };
    case 'curveBend':
      return {
        id: nid,
        type,
        name: 'Curve Bend & Twist',
        bend: 0.28,
        twist: 0.35,
        seed: 1042,
      };
    case 'rootButtress':
      return {
        id: nid,
        type,
        name: 'Root Buttress',
        count: 5,
        rootFlare: 0.65,
        reach: 1.8,
        radialSegments: 5,
        joinMode: 'separate',
        seed: 1042,
      };
    case 'recursiveBranches':
      return {
        id: nid,
        type,
        name: 'Recursive Branches',
        levels: 2,
        count: 5,
        spreadDeg: 52,
        upward: 0.55,
        droop: 0.1,
        lengthRatio: 0.64,
        radiusRatio: 0.68,
        radialSegments: 7,
        joinMode: 'separate',
        height: 3.8,
        density: 1.0,
        size: 0.68,
        includeTip: true,
        droopCards: false,
        seed: 1042,
      };
    case 'curveToMesh':
      return {
        id: nid,
        type,
        name: 'Curve to Mesh',
        radialSegments: 7,
        capBottom: true,
        joinMode: 'separate',
      };
    case 'pineTiers':
      return {
        id: nid,
        type,
        name: 'Conifer Tiers',
        count: 7,
        height: 4.8,
        size: 0.58,
        density: 1.15,
        startT: 0.28,
        endT: 0.94,
        radialSegments: 12,
        seed: 1042,
      };
    case 'curveToPoints':
      return {
        id: nid,
        type,
        name: 'Curve to Points',
        count: 7,
        startT: 0.26,
        endT: 0.94,
        radialOffset: 0.72,
        radialCount: 5,
        size: 0.58,
        includeTip: true,
        seed: 1042,
      };
    case 'distributeFoliage':
      return {
        id: nid,
        type,
        name: 'Distribute Foliage',
        leafStyle: 'clusters',
        size: 0.68,
        density: 1.0,
        droopCards: false,
        seed: 1042,
      };
    case 'joinGeometry':
      return { id: nid, type, name: 'Join Geometry' };
    case 'transformGeometry':
      return {
        id: nid,
        type,
        name: 'Transform',
        location: [0, 0, 0],
        rotation: [0, 0, 0],
        scale: [1, 1, 1],
      };
    case 'geoMath':
      return { id: nid, type, name: 'Math', operation: 'multiply', value: 1, valueB: 1 };
    case 'groupOutput':
      return { id: nid, type, name: 'Group Output' };
  }
}

// ---------- Internal Evaluation Values ----------

export interface ScatterPoint {
  pos: Vec3;
  scale: number;
  sun: number;
  droop?: boolean;
}

interface SpineCurve {
  points: Vec3[];
  radii: number[];
  height: number;
  baseRadius: number;
  rootFlare: number;
  segments: number;
  tipRatio: number;
  isPine: boolean;
}

interface RootSpec {
  count: number;
  flare: number;
  reach: number;
  sides: number;
  joinMode: 'separate' | 'welded';
  seed: number;
  isPine: boolean;
}

interface BranchSpec {
  levels: number;
  count: number;
  spreadDeg: number;
  upward: number;
  droop: number;
  lengthRatio: number;
  radiusRatio: number;
  radialSegments: number;
  joinMode: 'separate' | 'welded';
  fullHeight: number;
  density: number;
  leafSize: number;
  includeTip: boolean;
  droopCards: boolean;
  speciesHint?: string;
  seed: number;
}

interface CurveBundle {
  spine: SpineCurve;
  roots: RootSpec | null;
  branches: BranchSpec | null;
  cachedBuild?: { mesh: MeshData; tips: ScatterPoint[] };
}

type EvalValue =
  | { kind: 'number'; value: number }
  | { kind: 'geometry'; value: MeshData }
  | { kind: 'curve'; value: CurveBundle }
  | { kind: 'points'; value: ScatterPoint[] };

function cloneSpine(s: SpineCurve): SpineCurve {
  return {
    ...s,
    points: s.points.map((p) => [p[0], p[1], p[2]] as Vec3),
    radii: [...s.radii],
  };
}

function cloneBundle(b: CurveBundle): CurveBundle {
  return {
    spine: cloneSpine(b.spine),
    roots: b.roots ? { ...b.roots } : null,
    branches: b.branches ? { ...b.branches } : null,
  };
}

/**
 * Evaluates a CurveBundle into a unified trunk/roots/branches MeshData and matching
 * canopy tip ScatterPoints. Ensures exact parity for both 'separate' (matched tip radii)
 * and 'welded' (Boolean-cut + DP bridge collar, single watertight manifold).
 */
function realizeCurveBundle(bundle: CurveBundle, radSegsOverride?: number, capBottom = true): {
  mesh: MeshData;
  tips: ScatterPoint[];
} {
  if (bundle.cachedBuild && !radSegsOverride) return bundle.cachedBuild;

  const { spine, roots, branches } = bundle;
  const mb = createMeshBuilder();
  const isWelded =
    branches?.joinMode === 'welded' || (!branches && roots?.joinMode === 'welded');
  const radSegs = Math.max(
    5,
    Math.min(10, Math.round(radSegsOverride ?? branches?.radialSegments ?? 7))
  );
  const trunkSegs = Math.max(1, spine.points.length - 1);

  const trunkHandle = addBranchTube(
    mb,
    spine.points,
    spine.radii,
    radSegs,
    0.22,
    0.72,
    capBottom
  );

  // Roots (must claim trunk sockets before primary branches in welded mode)
  if (roots && roots.flare > 0.2) {
    const rRand = mulberry32(Math.floor(roots.seed) || 1042);
    // Advance PRNG once to stay aligned with bendAngle step if needed? Keep independent seed.
    const rootCount = Math.max(2, Math.min(10, Math.round(roots.count)));
    const rWelded = roots.joinMode === 'welded' || isWelded;
    const baseR = Math.max(0.03, spine.baseRadius);
    for (let i = 0; i < rootCount; i++) {
      const ang = (i / rootCount) * Math.PI * 2 + (rRand() - 0.5) * (rWelded ? 0.4 : 0.45);
      const dx = Math.cos(ang);
      const dz = Math.sin(ang);
      const reach =
        baseR *
        ((rWelded ? 2.1 : roots.reach) + roots.flare * (rWelded ? 1.9 : 1.8) + rRand() * 0.4);
      const rPts: Vec3[] = [
        [dx * baseR * (rWelded ? 0.35 : 0.45), baseR * (rWelded ? 0.85 : 0.9), dz * baseR * (rWelded ? 0.35 : 0.45)],
        [dx * reach * (rWelded ? 0.58 : 0.55), baseR * (rWelded ? 0.36 : 0.34), dz * reach * (rWelded ? 0.58 : 0.55)],
        [dx * reach, -0.04, dz * reach],
      ];
      const rRad = [
        baseR * (rWelded ? 0.4 : 0.42),
        baseR * (rWelded ? 0.24 : 0.26),
        baseR * 0.08,
      ];
      const rSides = Math.max(4, Math.min(8, Math.round(roots.sides || 5)));
      if (rWelded && trunkHandle) {
        addWeldedBranchTube(mb, trunkHandle, rPts, rRad, rSides, 0.16, 0.38, 0.28);
      } else {
        addBranchTube(mb, rPts, rRad, rSides, 0.15, 0.38, false);
      }
    }
  }

  const tips: ScatterPoint[] = [];

  if (branches) {
    const bRand = mulberry32((Math.floor(branches.seed) || 1042) + 7919);
    const levels = Math.max(0, Math.min(3, Math.round(branches.levels)));
    const spreadRad = (branches.spreadDeg * Math.PI) / 180;
    const isWillow = branches.droopCards || branches.speciesHint === 'willow_droop';
    const bWelded = branches.joinMode === 'welded';
    const fullH = Math.max(1, branches.fullHeight || spine.height);

    const spawnBranch = (
      parentTube: TubeHandle | null,
      start: Vec3,
      dir: Vec3,
      length: number,
      radius: number,
      level: number
    ) => {
      const segs = bWelded ? (level === 1 ? 5 : 4) : level === 1 ? 4 : 3;
      const pts: Vec3[] = [start];
      const rads: number[] = [radius];
      let cur = start;
      let d = norm3(dir);

      for (let i = 1; i <= segs; i++) {
        const u = i / segs;
        d = norm3([
          d[0] + (bRand() - 0.5) * 0.25,
          d[1] + branches.droop * (isWillow ? u * 1.6 : 1 - u * 0.4),
          d[2] + (bRand() - 0.5) * 0.25,
        ]);
        cur = add3(cur, scale3(d, length / segs));
        pts.push(cur);
        rads.push(radius * (1 - u * 0.62));
      }

      const branchSides = level === 1 ? Math.max(5, radSegs - 1) : 5;
      const childTube =
        bWelded && parentTube
          ? addWeldedBranchTube(mb, parentTube, pts, rads, branchSides, 0.28, 0.78, 0.38)
          : addBranchTube(mb, pts, rads, branchSides, 0.34, 0.76, false);
      if (!childTube) return;

      const endPts = bWelded ? childTube.points : pts;
      const endRads = bWelded ? childTube.radii : rads;
      const endPos = endPts[endPts.length - 1];
      const endSun = clamp01((endPos[1] / fullH) * 0.85 + 0.12);

      if (level >= levels) {
        tips.push({ pos: endPos, scale: 1.0, sun: endSun, droop: isWillow });
        if (branches.density >= 0.85) {
          tips.push({
            pos: add3(endPts[Math.max(1, endPts.length - 2)], [
              (bRand() - 0.5) * 0.25,
              0.12,
              (bRand() - 0.5) * 0.25,
            ]),
            scale: 0.78,
            sun: clamp01(endSun - 0.16),
            droop: isWillow,
          });
        }
        return;
      }

      const subCount = level === 1 ? (branches.count >= 5 ? 3 : 2) : 2;
      for (let c = 0; c < subCount; c++) {
        const anchorIdx = bWelded
          ? Math.min(
              endPts.length - 1,
              c === 0 ? Math.max(1, endPts.length - 2) : Math.max(1, endPts.length - 3)
            )
          : c === 0
          ? endPts.length - 1
          : Math.max(1, endPts.length - 2);
        const isTipAnchor = anchorIdx === endPts.length - 1;
        const az = bRand() * Math.PI * 2;
        const spread =
          spreadRad *
          (!bWelded && isTipAnchor ? 0.35 + bRand() * 0.18 : 0.55 + bRand() * 0.35);
        const childDir = norm3([
          d[0] + Math.cos(az) * Math.sin(spread),
          d[1] + branches.upward * 0.45 + (bRand() - 0.4) * 0.25,
          d[2] + Math.sin(az) * Math.sin(spread),
        ]);
        // Exact matched radius at tip anchor eliminates pagoda steps in 'separate' mode
        const childBaseR =
          !bWelded && isTipAnchor
            ? Math.max(0.012, endRads[anchorIdx])
            : Math.max(0.012, endRads[anchorIdx] * branches.radiusRatio);
        spawnBranch(
          childTube,
          endPts[anchorIdx],
          childDir,
          length * (branches.lengthRatio + bRand() * 0.14),
          childBaseR,
          level + 1
        );
      }
    };

    const primaryCount = Math.max(2, Math.min(8, Math.round(branches.count)));
    const crownStartIdx = Math.max(2, Math.floor(trunkSegs * (bWelded ? 0.46 : 0.48)));
    for (let i = 0; i < primaryCount; i++) {
      const frac = i / Math.max(1, primaryCount - 1);
      const tIdx = Math.min(
        bWelded ? trunkSegs - 1 : trunkSegs,
        crownStartIdx +
          Math.round(frac * ((bWelded ? trunkSegs - 1 : trunkSegs) - crownStartIdx))
      );
      const start = spine.points[tIdx];
      const isTrunkTip = !bWelded && tIdx === trunkSegs;
      const baseR = bWelded
        ? spine.radii[tIdx] * branches.radiusRatio
        : isTrunkTip
        ? Math.max(0.012, spine.radii[tIdx])
        : spine.radii[tIdx] * 0.72;
      const az =
        (i / primaryCount) * Math.PI * 2 + (bRand() - 0.5) * (bWelded ? 0.45 : 0.55);
      const tilt = spreadRad * (isTrunkTip ? 0.42 : 0.72 + (1 - frac) * 0.25);
      const dir = norm3([
        Math.cos(az) * Math.sin(tilt),
        Math.cos(tilt) * 0.65 + branches.upward * 0.55,
        Math.sin(az) * Math.sin(tilt),
      ]);
      const bLen =
        fullH *
        ((bWelded ? 0.4 : 0.38) + (1 - frac) * 0.16) *
        (0.85 + bRand() * 0.25);
      spawnBranch(trunkHandle, start, dir, bLen, baseR, 1);
    }

    if (branches.includeTip) {
      const apexPt = spine.points[spine.points.length - 1];
      tips.push({
        pos: [apexPt[0], apexPt[1] + branches.leafSize * 0.55, apexPt[2]],
        scale: 1.22,
        sun: 0.92,
      });
    }
  }

  const result = { mesh: mb.build(), tips };
  if (!radSegsOverride) bundle.cachedBuild = result;
  return result;
}

// ---------- Graph Evaluator ----------

export interface GeometryEvalResult {
  primary: MeshData;
  secondary: MeshData;
  stats: {
    primaryVerts: number;
    primaryFaces: number;
    secondaryVerts: number;
    secondaryFaces: number;
    nodeCount: number;
    evalMs: number;
  };
}

export function evaluateGeometryNodeGraph(
  nodes: GeometryNode[],
  links: GeometryLink[],
  baseMesh?: MeshData
): GeometryEvalResult {
  const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const nodeMap = new Map<string, GeometryNode>();
  nodes.forEach((n) => nodeMap.set(n.id, n));

  const incoming = new Map<string, GeometryLink>();
  links.forEach((l) => incoming.set(`${l.toNodeId}:${l.toSocket}`, l));

  const cache = new Map<string, EvalValue>();
  const active = new Set<string>();

  const evalSocket = (nodeId: string, socketId: string): EvalValue | undefined => {
    const key = `${nodeId}:${socketId}`;
    if (cache.has(key)) return cache.get(key);
    if (active.has(key)) return undefined;
    const node = nodeMap.get(nodeId);
    if (!node) return undefined;

    active.add(key);
    let result: EvalValue | undefined;

    const getInput = (inSocket: string): EvalValue | undefined => {
      const link = incoming.get(`${nodeId}:${inSocket}`);
      if (!link) return undefined;
      return evalSocket(link.fromNodeId, link.fromSocket);
    };

    const getNum = (inSocket: string, fallback: number): number => {
      const v = getInput(inSocket);
      return v?.kind === 'number' && Number.isFinite(v.value) ? v.value : fallback;
    };

    const getCurve = (inSocket: string): CurveBundle | undefined => {
      const v = getInput(inSocket);
      return v?.kind === 'curve' ? v.value : undefined;
    };

    const getGeo = (inSocket: string): MeshData => {
      const v = getInput(inSocket);
      return v?.kind === 'geometry' ? v.value : createEmptyMesh();
    };

    const getPts = (inSocket: string): ScatterPoint[] => {
      const v = getInput(inSocket);
      return v?.kind === 'points' ? v.value : [];
    };

    switch (node.type) {
      case 'groupInput': {
        const map: Record<string, number> = {
          seed: node.seed ?? 1042,
          height: node.height ?? 3.8,
          radius: node.radius ?? 0.24,
          rootFlare: node.rootFlare ?? 0.65,
          bend: node.bend ?? 0.28,
          twist: node.twist ?? 0.35,
          branchCount: node.count ?? 5,
          leafSize: node.size ?? 0.68,
          leafDensity: node.density ?? 1.0,
        };
        result = { kind: 'number', value: map[socketId] ?? 0 };
        break;
      }
      case 'geoValue':
        result = { kind: 'number', value: node.value ?? 0 };
        break;
      case 'geometryInput':
        result = { kind: 'geometry', value: baseMesh ?? createEmptyMesh() };
        break;
      case 'geoMath': {
        const a = getNum('valueA', node.value ?? 0);
        const b = getNum('valueB', node.valueB ?? 1);
        const op = node.operation ?? 'add';
        const val =
          op === 'subtract'
            ? a - b
            : op === 'multiply'
            ? a * b
            : op === 'divide'
            ? Math.abs(b) > 1e-6
              ? a / b
              : a
            : a + b;
        result = { kind: 'number', value: Number.isFinite(val) ? val : 0 };
        break;
      }
      case 'curveLine': {
        const height = Math.max(0.2, getNum('height', node.height ?? 2.75));
        const segments = Math.max(2, Math.min(20, Math.round(node.segments ?? 7)));
        const baseRadius = Math.max(0.02, getNum('radius', node.radius ?? 0.24));
        const rootFlare = Math.max(0, getNum('rootFlare', node.rootFlare ?? 0.65));
        const tipRatio = clamp01(node.tipRatio ?? 0.34);
        const isPine = node.speciesHint === 'pine_conifer';
        const points: Vec3[] = [];
        const radii: number[] = [];
        for (let i = 0; i <= segments; i++) {
          const t = i / segments;
          const flare = t < 0.25 ? Math.pow(1 - t / 0.25, 2) * rootFlare * baseRadius : 0;
          const r = baseRadius * (1 - t * (1 - tipRatio)) + flare;
          points.push([0, t * height, 0]);
          radii.push(r);
        }
        result = {
          kind: 'curve',
          value: {
            spine: {
              points,
              radii,
              height,
              baseRadius,
              rootFlare,
              segments,
              tipRatio,
              isPine,
            },
            roots: null,
            branches: null,
          },
        };
        break;
      }
      case 'curveBend': {
        const src = getCurve('curve');
        if (!src) {
          result = undefined;
          break;
        }
        const next = cloneBundle(src);
        const bend = getNum('bend', node.bend ?? 0);
        const twist = getNum('twist', node.twist ?? 0);
        const seed = getNum('seed', node.seed ?? 1042);
        const rand = mulberry32(Math.floor(seed) || 1042);
        const bendAngle = rand() * Math.PI * 2;
        const bx = Math.cos(bendAngle);
        const bz = Math.sin(bendAngle);
        const n = next.spine.points.length;
        for (let i = 0; i < n; i++) {
          const t = n > 1 ? i / (n - 1) : 0;
          const sway = Math.sin(t * Math.PI * 1.15) * bend * 0.65 * t;
          const spiral = Math.sin(t * Math.PI * 2) * twist * 0.14 * t;
          next.spine.points[i][0] += bx * sway - bz * spiral;
          next.spine.points[i][2] += bz * sway + bx * spiral;
        }
        result = { kind: 'curve', value: next };
        break;
      }
      case 'rootButtress': {
        const src = getCurve('curve');
        if (!src) {
          result = undefined;
          break;
        }
        const next = cloneBundle(src);
        next.roots = {
          count: Math.max(2, Math.min(10, Math.round(node.count ?? 5))),
          flare: Math.max(0, getNum('flare', node.rootFlare ?? next.spine.rootFlare)),
          reach: Math.max(0.8, node.reach ?? 1.8),
          sides: Math.max(4, Math.min(8, Math.round(node.radialSegments ?? 5))),
          joinMode: node.joinMode === 'welded' ? 'welded' : 'separate',
          seed: getNum('seed', node.seed ?? 1042),
          isPine: next.spine.isPine,
        };
        result = { kind: 'curve', value: next };
        break;
      }
      case 'recursiveBranches': {
        const src = getCurve('curve');
        if (!src) {
          result = undefined;
          break;
        }
        // Cache key per node so both 'curve' and 'points' outputs share the same CurveBundle & _cachedBuild
        const bundleKey = `${nodeId}:__bundle`;
        let bundle = (cache.get(bundleKey) as { kind: 'curve'; value: CurveBundle } | undefined)?.value;
        if (!bundle) {
          bundle = cloneBundle(src);
          bundle.branches = {
            levels: Math.max(0, Math.min(3, Math.round(node.levels ?? 2))),
            count: Math.max(2, Math.min(8, Math.round(getNum('count', node.count ?? 5)))),
            spreadDeg: Math.max(10, Math.min(90, node.spreadDeg ?? 52)),
            upward: node.upward ?? 0.55,
            droop: node.droop ?? 0.1,
            lengthRatio: Math.max(0.3, Math.min(0.95, node.lengthRatio ?? 0.64)),
            radiusRatio: Math.max(0.3, Math.min(0.95, node.radiusRatio ?? 0.68)),
            radialSegments: Math.max(5, Math.min(10, Math.round(node.radialSegments ?? 7))),
            joinMode: node.joinMode === 'welded' ? 'welded' : 'separate',
            fullHeight: Math.max(1, node.height ?? bundle.spine.height / 0.72),
            density: Math.max(0.2, Math.min(2.5, node.density ?? 1.0)),
            leafSize: Math.max(0.15, Math.min(2.0, node.size ?? 0.68)),
            includeTip: node.includeTip !== false,
            droopCards: Boolean(node.droopCards),
            speciesHint: node.speciesHint,
            seed: getNum('seed', node.seed ?? 1042),
          };
          cache.set(bundleKey, { kind: 'curve', value: bundle });
        }
        if (socketId === 'points') {
          const realized = realizeCurveBundle(bundle);
          result = { kind: 'points', value: realized.tips };
        } else {
          result = { kind: 'curve', value: bundle };
        }
        break;
      }
      case 'curveToMesh': {
        const src = getCurve('curve');
        if (!src) {
          result = { kind: 'geometry', value: createEmptyMesh() };
          break;
        }
        const radOverride =
          src.branches && node.radialSegments === src.branches.radialSegments
            ? undefined
            : node.radialSegments;
        const realized = realizeCurveBundle(src, radOverride, node.capBottom !== false);
        result = { kind: 'geometry', value: realized.mesh };
        break;
      }
      case 'pineTiers': {
        const src = getCurve('curve');
        if (!src) {
          result =
            socketId === 'points'
              ? { kind: 'points', value: [] }
              : { kind: 'geometry', value: createEmptyMesh() };
          break;
        }
        const tiers = Math.max(3, Math.min(12, Math.round(getNum('tiers', node.count ?? 7))));
        const size = Math.max(0.15, getNum('size', node.size ?? 0.58));
        const density = Math.max(0.2, getNum('density', node.density ?? 1.15));
        const seed = getNum('seed', node.seed ?? 1042);
        const startT = clamp01(node.startT ?? 0.28);
        const endT = clamp01(node.endT ?? 0.94);
        const fullH = Math.max(1, node.height ?? src.spine.height / 0.96);
        const segs = Math.max(6, Math.round(node.radialSegments ?? 12));
        const trunkPts = src.spine.points;
        const trunkSegs = Math.max(1, trunkPts.length - 1);

        if (socketId === 'points') {
          const pts: ScatterPoint[] = [];
          for (let t = 0; t < tiers; t++) {
            const frac = t / Math.max(1, tiers - 1);
            const yNorm = startT + frac * (endT - startT);
            const idxF = yNorm * trunkSegs;
            const i0 = Math.min(trunkSegs - 1, Math.floor(idxF));
            const f = idxF - i0;
            const cx = trunkPts[i0][0] + (trunkPts[i0 + 1][0] - trunkPts[i0][0]) * f;
            const cy = trunkPts[i0][1] + (trunkPts[i0 + 1][1] - trunkPts[i0][1]) * f;
            const cz = trunkPts[i0][2] + (trunkPts[i0 + 1][2] - trunkPts[i0][2]) * f;
            const ringR = size * (1.25 - frac * 0.92);
            const count = Math.max(3, Math.round(6 - frac * 3));
            for (let i = 0; i < count; i++) {
              const ang = (i / count) * Math.PI * 2 + t * 0.55;
              pts.push({
                pos: [cx + Math.cos(ang) * ringR * 0.72, cy, cz + Math.sin(ang) * ringR * 0.72],
                scale: Math.max(0.52, 1.05 - frac * 0.42),
                sun: 0.25 + frac * 0.68,
              });
            }
          }
          const topPt = trunkPts[trunkPts.length - 1];
          pts.push({ pos: [topPt[0], topPt[1], topPt[2]], scale: 0.72, sun: 0.95 });
          result = { kind: 'points', value: pts };
        } else {
          const mb = createMeshBuilder();
          const rand = mulberry32((Math.floor(seed) || 1042) + 3313);
          for (let t = 0; t < tiers; t++) {
            const frac = t / Math.max(1, tiers - 1);
            const yNorm = startT + frac * (endT - startT);
            const idxF = yNorm * trunkSegs;
            const i0 = Math.min(trunkSegs - 1, Math.floor(idxF));
            const f = idxF - i0;
            const cx = trunkPts[i0][0] + (trunkPts[i0 + 1][0] - trunkPts[i0][0]) * f;
            const cy = trunkPts[i0][1] + (trunkPts[i0 + 1][1] - trunkPts[i0][1]) * f;
            const cz = trunkPts[i0][2] + (trunkPts[i0 + 1][2] - trunkPts[i0][2]) * f;
            const tierRadius = size * (2.15 - frac * 1.48) * (0.85 + density * 0.2);
            const tierH = ((fullH * 0.72) / tiers) * 1.45;
            addPineTier(
              mb,
              [cx, cy, cz],
              Math.max(0.32, tierRadius),
              Math.max(0.45, tierH),
              tierRadius * 0.22,
              segs,
              rand,
              0.25 + frac * 0.62
            );
          }
          result = { kind: 'geometry', value: mb.build() };
        }
        break;
      }
      case 'curveToPoints': {
        const src = getCurve('curve');
        if (!src) {
          result = { kind: 'points', value: [] };
          break;
        }
        const count = Math.max(1, Math.min(24, Math.round(getNum('count', node.count ?? 7))));
        const startT = clamp01(node.startT ?? 0.26);
        const endT = clamp01(node.endT ?? 0.94);
        const radialOffset = Math.max(0, node.radialOffset ?? 0);
        const radialCount = Math.max(1, Math.min(12, Math.round(node.radialCount ?? 1)));
        const size = Math.max(0.1, getNum('size', node.size ?? 0.6));
        const trunkPts = src.spine.points;
        const trunkSegs = Math.max(1, trunkPts.length - 1);
        const pts: ScatterPoint[] = [];
        for (let t = 0; t < count; t++) {
          const frac = count > 1 ? t / (count - 1) : 1;
          const yNorm = startT + frac * (endT - startT);
          const idxF = yNorm * trunkSegs;
          const i0 = Math.min(trunkSegs - 1, Math.floor(idxF));
          const f = idxF - i0;
          const cx = trunkPts[i0][0] + (trunkPts[i0 + 1][0] - trunkPts[i0][0]) * f;
          const cy = trunkPts[i0][1] + (trunkPts[i0 + 1][1] - trunkPts[i0][1]) * f;
          const cz = trunkPts[i0][2] + (trunkPts[i0 + 1][2] - trunkPts[i0][2]) * f;
          if (radialOffset > 0 && radialCount > 1) {
            const ringR = size * (1.25 - frac * 0.92) * radialOffset;
            const nRing = Math.max(2, Math.round(radialCount - frac * (radialCount * 0.45)));
            for (let i = 0; i < nRing; i++) {
              const ang = (i / nRing) * Math.PI * 2 + t * 0.55;
              pts.push({
                pos: [cx + Math.cos(ang) * ringR, cy, cz + Math.sin(ang) * ringR],
                scale: Math.max(0.52, 1.05 - frac * 0.42),
                sun: 0.25 + frac * 0.68,
              });
            }
          } else {
            pts.push({ pos: [cx, cy, cz], scale: 1, sun: 0.25 + frac * 0.68 });
          }
        }
        if (node.includeTip) {
          const topPt = trunkPts[trunkPts.length - 1];
          pts.push({ pos: [topPt[0], topPt[1], topPt[2]], scale: 0.72, sun: 0.95 });
        }
        result = { kind: 'points', value: pts };
        break;
      }
      case 'distributeFoliage': {
        const pts = getPts('points');
        if (pts.length === 0) {
          result = { kind: 'geometry', value: createEmptyMesh() };
          break;
        }
        const leafSize = Math.max(0.12, getNum('size', node.size ?? 0.68));
        const leafDensity = Math.max(0.2, Math.min(2.5, getNum('density', node.density ?? 1.0)));
        const seed = getNum('seed', node.seed ?? 1042);
        const useCards = node.leafStyle === 'cards';
        const mb = createMeshBuilder();
        const rand = mulberry32((Math.floor(seed) || 1042) + 5501);
        const puffMult = Math.max(1, Math.min(3, Math.round(leafDensity * 1.45)));

        for (const tip of pts) {
          const baseR = leafSize * tip.scale;
          const droop = Boolean(tip.droop || node.droopCards);
          if (useCards || droop) {
            const count = Math.max(2, Math.round(puffMult * 2.2));
            for (let i = 0; i < count; i++) {
              const jx = (rand() - 0.5) * baseR * 1.05;
              const jy = droop ? rand() * baseR * 0.28 : (rand() - 0.35) * baseR * 0.55;
              const jz = (rand() - 0.5) * baseR * 1.05;
              addLeafCardTuft(
                mb,
                [tip.pos[0] + jx, tip.pos[1] + jy, tip.pos[2] + jz],
                baseR * (0.78 + rand() * 0.36),
                rand,
                tip.sun,
                droop
              );
            }
          } else {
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
        result = { kind: 'geometry', value: mb.build() };
        break;
      }
      case 'joinGeometry': {
        const a = getGeo('geometryA');
        const b = getGeo('geometryB');
        result = { kind: 'geometry', value: mergeMeshData(a, b) };
        break;
      }
      case 'transformGeometry': {
        const src = getGeo('geometry');
        result = {
          kind: 'geometry',
          value: transformMeshData(
            src,
            node.location ?? [0, 0, 0],
            node.rotation ?? [0, 0, 0],
            node.scale ?? [1, 1, 1]
          ),
        };
        break;
      }
      case 'groupOutput':
        result = { kind: 'geometry', value: getGeo(socketId) };
        break;
    }

    active.delete(key);
    if (result) cache.set(key, result);
    return result;
  };

  const outputNode = nodes.find((n) => n.type === 'groupOutput');
  const primary = outputNode
    ? (() => {
        const v = evalSocket(outputNode.id, 'geometry');
        return v?.kind === 'geometry' ? v.value : createEmptyMesh();
      })()
    : createEmptyMesh();
  const secondary = outputNode
    ? (() => {
        const v = evalSocket(outputNode.id, 'secondary');
        return v?.kind === 'geometry' ? v.value : createEmptyMesh();
      })()
    : createEmptyMesh();

  const t1 = typeof performance !== 'undefined' ? performance.now() : Date.now();
  return {
    primary,
    secondary,
    stats: {
      primaryVerts: primary.vertices.length,
      primaryFaces: primary.faces.length,
      secondaryVerts: secondary.vertices.length,
      secondaryFaces: secondary.faces.length,
      nodeCount: nodes.length,
      evalMs: Math.max(0, t1 - t0),
    },
  };
}

// ---------- Tree Decomposition into General Geometry Nodes ----------

export interface TreeGraphParams {
  species: string;
  leafStyle: 'clusters' | 'cards';
  leafMaterialMode: 'procedural' | 'imageCutout';
  branchJoinMode: 'separate' | 'welded';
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
}

/**
 * Decomposes any procedural Tree preset into a clean, composable Geometry Node graph
 * so every stage (spine curve, bend/twist, roots, recursive branches, tube sweep,
 * pine tiers, foliage puffs / transparent PNG leaf cards) can be fine-tuned directly
 * in the Geometry Node Editor or reused across add-ons.
 */
export function createTreeGeometryNodeGraph(p: TreeGraphParams): GeometryNodeGraphData {
  const isPine = p.species === 'pine_conifer';
  const isWillow = p.species === 'willow_droop';
  const isSakura = p.species === 'sakura_blossom';
  const useCards = p.leafStyle === 'cards' || p.leafMaterialMode === 'imageCutout';
  const trunkTopRatio = isPine ? 0.96 : 0.72;
  const trunkSegs = Math.max(4, Math.min(12, Math.round(p.trunkSegments)));
  const radSegs = Math.max(5, Math.min(10, Math.round(p.radialSegments)));
  const levels = Math.max(0, Math.min(3, Math.round(p.branchLevels)));
  const droopStep = isWillow ? -0.26 : isSakura ? 0.04 : 0.1;

  const nodes: GeometryNode[] = [
    {
      id: 'geo-input',
      type: 'groupInput',
      name: 'Group Input (Tree Params)',
      seed: p.seed,
      height: p.height,
      radius: p.trunkRadius,
      rootFlare: p.rootFlare,
      bend: p.bend,
      twist: p.twist,
      count: p.branchCount,
      size: p.leafSize,
      density: p.leafDensity,
    },
    {
      id: 'geo-trunk-ratio',
      type: 'geoMath',
      name: 'Trunk Height Ratio',
      operation: 'multiply',
      value: p.height,
      valueB: trunkTopRatio,
    },
    {
      id: 'geo-spine',
      type: 'curveLine',
      name: 'Trunk Spine Curve',
      height: p.height * trunkTopRatio,
      segments: trunkSegs,
      radius: p.trunkRadius,
      tipRatio: isPine ? 0.12 : 0.34,
      rootFlare: p.rootFlare,
      speciesHint: p.species,
    },
    {
      id: 'geo-bend',
      type: 'curveBend',
      name: 'Trunk Bend & Twist',
      bend: p.bend,
      twist: p.twist,
      seed: p.seed,
    },
    {
      id: 'geo-roots',
      type: 'rootButtress',
      name: 'Root Buttress',
      count: isPine ? 4 : 5,
      rootFlare: p.rootFlare,
      reach: 1.8,
      radialSegments: 5,
      joinMode: p.branchJoinMode,
      seed: p.seed,
    },
  ];

  const links: GeometryLink[] = [
    { id: 'gl-hr-h', fromNodeId: 'geo-input', fromSocket: 'height', toNodeId: 'geo-trunk-ratio', toSocket: 'valueA' },
    { id: 'gl-sp-h', fromNodeId: 'geo-trunk-ratio', fromSocket: 'value', toNodeId: 'geo-spine', toSocket: 'height' },
    { id: 'gl-sp-r', fromNodeId: 'geo-input', fromSocket: 'radius', toNodeId: 'geo-spine', toSocket: 'radius' },
    { id: 'gl-sp-f', fromNodeId: 'geo-input', fromSocket: 'rootFlare', toNodeId: 'geo-spine', toSocket: 'rootFlare' },
    { id: 'gl-bd-c', fromNodeId: 'geo-spine', fromSocket: 'curve', toNodeId: 'geo-bend', toSocket: 'curve' },
    { id: 'gl-bd-b', fromNodeId: 'geo-input', fromSocket: 'bend', toNodeId: 'geo-bend', toSocket: 'bend' },
    { id: 'gl-bd-t', fromNodeId: 'geo-input', fromSocket: 'twist', toNodeId: 'geo-bend', toSocket: 'twist' },
    { id: 'gl-bd-s', fromNodeId: 'geo-input', fromSocket: 'seed', toNodeId: 'geo-bend', toSocket: 'seed' },
    { id: 'gl-rt-c', fromNodeId: 'geo-bend', fromSocket: 'curve', toNodeId: 'geo-roots', toSocket: 'curve' },
    { id: 'gl-rt-f', fromNodeId: 'geo-input', fromSocket: 'rootFlare', toNodeId: 'geo-roots', toSocket: 'flare' },
    { id: 'gl-rt-s', fromNodeId: 'geo-input', fromSocket: 'seed', toNodeId: 'geo-roots', toSocket: 'seed' },
  ];

  if (isPine) {
    const tiers = Math.max(4, Math.min(8, Math.round(p.branchCount + 1)));
    nodes.push(
      {
        id: 'geo-trunk-mesh',
        type: 'curveToMesh',
        name: 'Curve to Mesh (Batang)',
        radialSegments: radSegs,
        capBottom: true,
        joinMode: p.branchJoinMode,
      },
      {
        id: 'geo-pine-tiers',
        type: 'pineTiers',
        name: 'Conifer Tiers',
        count: tiers,
        height: p.height,
        size: p.leafSize,
        density: p.leafDensity,
        startT: useCards ? 0.26 : 0.28,
        endT: 0.94,
        radialSegments: 12,
        seed: p.seed,
      }
    );
    links.push(
      { id: 'gl-tm-c', fromNodeId: 'geo-roots', fromSocket: 'curve', toNodeId: 'geo-trunk-mesh', toSocket: 'curve' },
      { id: 'gl-pt-c', fromNodeId: 'geo-roots', fromSocket: 'curve', toNodeId: 'geo-pine-tiers', toSocket: 'curve' },
      { id: 'gl-pt-sz', fromNodeId: 'geo-input', fromSocket: 'leafSize', toNodeId: 'geo-pine-tiers', toSocket: 'size' },
      { id: 'gl-pt-dn', fromNodeId: 'geo-input', fromSocket: 'leafDensity', toNodeId: 'geo-pine-tiers', toSocket: 'density' },
      { id: 'gl-pt-sd', fromNodeId: 'geo-input', fromSocket: 'seed', toNodeId: 'geo-pine-tiers', toSocket: 'seed' }
    );

    if (useCards) {
      nodes.push({
        id: 'geo-foliage',
        type: 'distributeFoliage',
        name: 'Distribute Foliage (Kartu Daun)',
        leafStyle: 'cards',
        size: p.leafSize,
        density: p.leafDensity,
        droopCards: false,
        seed: p.seed,
      });
      links.push(
        { id: 'gl-fl-p', fromNodeId: 'geo-pine-tiers', fromSocket: 'points', toNodeId: 'geo-foliage', toSocket: 'points' },
        { id: 'gl-fl-sz', fromNodeId: 'geo-input', fromSocket: 'leafSize', toNodeId: 'geo-foliage', toSocket: 'size' },
        { id: 'gl-fl-dn', fromNodeId: 'geo-input', fromSocket: 'leafDensity', toNodeId: 'geo-foliage', toSocket: 'density' },
        { id: 'gl-fl-sd', fromNodeId: 'geo-input', fromSocket: 'seed', toNodeId: 'geo-foliage', toSocket: 'seed' }
      );
      nodes.push({ id: 'geo-output', type: 'groupOutput', name: 'Group Output' });
      links.push(
        { id: 'gl-out-1', fromNodeId: 'geo-trunk-mesh', fromSocket: 'geometry', toNodeId: 'geo-output', toSocket: 'geometry' },
        { id: 'gl-out-2', fromNodeId: 'geo-foliage', fromSocket: 'geometry', toNodeId: 'geo-output', toSocket: 'secondary' }
      );
    } else {
      nodes.push({ id: 'geo-output', type: 'groupOutput', name: 'Group Output' });
      links.push(
        { id: 'gl-out-1', fromNodeId: 'geo-trunk-mesh', fromSocket: 'geometry', toNodeId: 'geo-output', toSocket: 'geometry' },
        { id: 'gl-out-2', fromNodeId: 'geo-pine-tiers', fromSocket: 'geometry', toNodeId: 'geo-output', toSocket: 'secondary' }
      );
    }
  } else {
    nodes.push(
      {
        id: 'geo-branches',
        type: 'recursiveBranches',
        name: 'Recursive Branches',
        levels,
        count: p.branchCount,
        spreadDeg: p.branchSpreadDeg,
        upward: p.branchUpward,
        droop: droopStep,
        lengthRatio: 0.64,
        radiusRatio: 0.68,
        radialSegments: radSegs,
        joinMode: p.branchJoinMode,
        height: p.height,
        density: p.leafDensity,
        size: p.leafSize,
        includeTip: true,
        droopCards: isWillow,
        speciesHint: p.species,
        seed: p.seed,
      },
      {
        id: 'geo-trunk-mesh',
        type: 'curveToMesh',
        name: 'Curve to Mesh (Batang)',
        radialSegments: radSegs,
        capBottom: true,
        joinMode: p.branchJoinMode,
      },
      {
        id: 'geo-foliage',
        type: 'distributeFoliage',
        name: useCards ? 'Distribute Foliage (Kartu Daun)' : 'Distribute Foliage (Cluster Puff)',
        leafStyle: useCards ? 'cards' : 'clusters',
        size: p.leafSize,
        density: p.leafDensity,
        droopCards: isWillow,
        seed: p.seed,
      },
      { id: 'geo-output', type: 'groupOutput', name: 'Group Output' }
    );
    links.push(
      { id: 'gl-br-c', fromNodeId: 'geo-roots', fromSocket: 'curve', toNodeId: 'geo-branches', toSocket: 'curve' },
      { id: 'gl-br-n', fromNodeId: 'geo-input', fromSocket: 'branchCount', toNodeId: 'geo-branches', toSocket: 'count' },
      { id: 'gl-br-s', fromNodeId: 'geo-input', fromSocket: 'seed', toNodeId: 'geo-branches', toSocket: 'seed' },
      { id: 'gl-tm-c', fromNodeId: 'geo-branches', fromSocket: 'curve', toNodeId: 'geo-trunk-mesh', toSocket: 'curve' },
      { id: 'gl-fl-p', fromNodeId: 'geo-branches', fromSocket: 'points', toNodeId: 'geo-foliage', toSocket: 'points' },
      { id: 'gl-fl-sz', fromNodeId: 'geo-input', fromSocket: 'leafSize', toNodeId: 'geo-foliage', toSocket: 'size' },
      { id: 'gl-fl-dn', fromNodeId: 'geo-input', fromSocket: 'leafDensity', toNodeId: 'geo-foliage', toSocket: 'density' },
      { id: 'gl-fl-sd', fromNodeId: 'geo-input', fromSocket: 'seed', toNodeId: 'geo-foliage', toSocket: 'seed' },
      { id: 'gl-out-1', fromNodeId: 'geo-trunk-mesh', fromSocket: 'geometry', toNodeId: 'geo-output', toSocket: 'geometry' },
      { id: 'gl-out-2', fromNodeId: 'geo-foliage', fromSocket: 'geometry', toNodeId: 'geo-output', toSocket: 'secondary' }
    );
  }

  return {
    nodes,
    links,
    sourceAddonId: 'tree',
    label: `Tree · ${p.species}`,
  };
}

export function createBlankGeometryNodeGraph(): GeometryNodeGraphData {
  return {
    nodes: [
      createDefaultGeometryNode('geometryInput', 'geo-base'),
      createDefaultGeometryNode('transformGeometry', 'geo-transform'),
      createDefaultGeometryNode('groupOutput', 'geo-output'),
    ],
    links: [
      { id: 'gl-b-t', fromNodeId: 'geo-base', fromSocket: 'geometry', toNodeId: 'geo-transform', toSocket: 'geometry' },
      { id: 'gl-t-o', fromNodeId: 'geo-transform', fromSocket: 'geometry', toNodeId: 'geo-output', toSocket: 'geometry' },
    ],
    label: 'Blank Graph',
  };
}
