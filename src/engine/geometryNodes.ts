import {
  CurveData,
  CurvePoint,
  FaceGroup,
  GeometryLink,
  GeometryNode,
  GeometryNodeGraphData,
  GeometryNodeType,
  GeometrySocketKind,
  MeshData,
  SceneObject,
  Vec3,
} from './types';
import { normalizeAddonId, TREE_ADDON_ID } from '../addons/registry';
import {
  createDefaultCurveGeometry,
  cubicBezier,
  ensureExplicitBezierCurve,
  evaluateCurveAtDistance,
  generateCurveMesh,
  getCurveTotalLength,
  makeCurvePointId,
  sampleCurve,
} from './curveEngine';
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
  selectFaceGroup: [{ id: 'geometry', label: 'Geometry', kind: 'geometry' }],
  curveLine: [{ id: 'curve', label: 'Curve', kind: 'curve' }],
  curveBend: [{ id: 'curve', label: 'Curve', kind: 'curve' }],
  curveDisplace: [{ id: 'curve', label: 'Curve', kind: 'curve' }],
  curveSurfacePath: [{ id: 'curve', label: 'Curve', kind: 'curve' }],
  curveSpawnFromPoints: [{ id: 'curve', label: 'Curves', kind: 'curve' }],
  shrinkwrapCurve: [{ id: 'curve', label: 'Curve', kind: 'curve' }],
  curvePreview: [{ id: 'curve', label: 'Curve', kind: 'curve' }],
  repeatSplit: [
    { id: 'curve', label: 'Skeleton Curve', kind: 'curve' },
    { id: 'points', label: 'Split Tips', kind: 'points' },
  ],
  radialScatter: [{ id: 'points', label: 'Ring Points', kind: 'points' }],
  distributeOnMesh: [{ id: 'points', label: 'Points', kind: 'points' }],
  meshPrimitive: [{ id: 'geometry', label: 'Geometry', kind: 'geometry' }],
  instanceOnPoints: [
    { id: 'geometry', label: 'Instances', kind: 'geometry' },
    { id: 'points', label: 'Points', kind: 'points' },
  ],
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
  setPivot: [
    { id: 'geometry', label: 'Geometry', kind: 'geometry' },
    { id: 'pivot', label: 'Pivot & Axis', kind: 'vector' },
  ],
  geoMath: [{ id: 'value', label: 'Value', kind: 'number' }],
  groupOutput: [],
};

export const GEOMETRY_NODE_INPUTS: Partial<Record<GeometryNodeType, GeometrySocketDef[]>> = {
  selectFaceGroup: [{ id: 'geometry', label: 'Geometry', kind: 'geometry' }],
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
  curveDisplace: [
    { id: 'curve', label: 'Curve', kind: 'curve' },
    { id: 'radius', label: 'Flare / Scale', kind: 'number' },
    { id: 'bend', label: 'Sag / Noise', kind: 'number' },
  ],
  curveSurfacePath: [
    { id: 'geometry', label: 'Surface', kind: 'geometry' },
    { id: 'seed', label: 'Seed', kind: 'number' },
  ],
  curveSpawnFromPoints: [
    { id: 'points', label: 'Points', kind: 'points' },
    { id: 'seed', label: 'Seed', kind: 'number' },
  ],
  shrinkwrapCurve: [
    { id: 'curve', label: 'Curve', kind: 'curve' },
    { id: 'geometry', label: 'Target Surface', kind: 'geometry' },
  ],
  curvePreview: [{ id: 'curve', label: 'Curve', kind: 'curve' }],
  repeatSplit: [
    { id: 'curve', label: 'Spine Curve', kind: 'curve' },
    { id: 'count', label: 'Count', kind: 'number' },
    { id: 'seed', label: 'Seed', kind: 'number' },
  ],
  radialScatter: [
    { id: 'curve', label: 'Anchor Curve', kind: 'curve' },
    { id: 'count', label: 'Count', kind: 'number' },
    { id: 'radius', label: 'Radius', kind: 'number' },
    { id: 'seed', label: 'Seed', kind: 'number' },
  ],
  distributeOnMesh: [
    { id: 'geometry', label: 'Mesh', kind: 'geometry' },
    { id: 'count', label: 'Count', kind: 'number' },
    { id: 'density', label: 'Density', kind: 'number' },
    { id: 'seed', label: 'Seed', kind: 'number' },
  ],
  meshPrimitive: [
    { id: 'radius', label: 'Radius', kind: 'number' },
    { id: 'height', label: 'Height', kind: 'number' },
    { id: 'seed', label: 'Seed', kind: 'number' },
  ],
  instanceOnPoints: [
    { id: 'points', label: 'Points', kind: 'points' },
    { id: 'geometry', label: 'Instance Mesh', kind: 'geometry' },
    { id: 'pivot', label: 'Pivot & Axis', kind: 'vector' },
    { id: 'size', label: 'Scale', kind: 'number' },
    { id: 'density', label: 'Density', kind: 'number' },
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
    { id: 'pivot', label: 'Pivot & Axis', kind: 'vector' },
    { id: 'size', label: 'Size', kind: 'number' },
    { id: 'density', label: 'Density', kind: 'number' },
    { id: 'seed', label: 'Seed', kind: 'number' },
  ],
  joinGeometry: [
    { id: 'geometryA', label: 'Geometry A', kind: 'geometry' },
    { id: 'geometryB', label: 'Geometry B', kind: 'geometry' },
  ],
  transformGeometry: [{ id: 'geometry', label: 'Geometry', kind: 'geometry' }],
  setPivot: [{ id: 'geometry', label: 'Geometry', kind: 'geometry' }],
  geoMath: [
    { id: 'valueA', label: 'Value A', kind: 'number' },
    { id: 'valueB', label: 'Value B', kind: 'number' },
  ],
  groupOutput: [
    { id: 'geometry', label: 'Geometry (Batang)', kind: 'geometry' },
    { id: 'secondary', label: 'Secondary (Daun)', kind: 'geometry' },
  ],
};

export const GEOMETRY_NODE_ADDON_OWNER: Partial<Record<GeometryNodeType, string>> = {
  rootButtress: TREE_ADDON_ID,
  recursiveBranches: TREE_ADDON_ID,
  pineTiers: TREE_ADDON_ID,
  distributeFoliage: TREE_ADDON_ID,
};

export function resolveGraphAddonId(
  nodes: GeometryNode[],
  explicitSourceAddonId?: string
): string | undefined {
  const normalized = normalizeAddonId(explicitSourceAddonId);
  if (normalized) return normalized;
  for (const node of nodes) {
    const owner = GEOMETRY_NODE_ADDON_OWNER[node.type];
    if (owner) return owner;
  }
  return undefined;
}

export function resolveObjectAddonId(obj: SceneObject): string | undefined {
  const explicit = normalizeAddonId(obj.sourceAddonId);
  if (explicit) return explicit;
  if (obj.geometryNodes?.length) {
    return resolveGraphAddonId(obj.geometryNodes);
  }
  return undefined;
}

export const GEOMETRY_NODE_GROUPS: {
  title: string;
  items: { type: GeometryNodeType; label: string; description: string; addonId?: string }[];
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
      { type: 'curveDisplace', label: 'Curve Taper & Displace', description: 'Taper, flare, noise & sag kurva umum' },
      { type: 'curveSurfacePath', label: 'Bezier Surface Path', description: 'Bezier acak dari start-end di atas permukaan' },
      { type: 'curveSpawnFromPoints', label: 'Points to Curves', description: 'Buat banyak kurva Bezier dari titik ke arah vektor' },
      { type: 'shrinkwrapCurve', label: 'Shrinkwrap Curve', description: 'Tempel & alirkan kurva Bezier ke permukaan mesh' },
      { type: 'curvePreview', label: 'Curve Viewer (Debug)', description: 'Tampilkan kurva langsung di viewport tanpa jadi mesh' },
      { type: 'repeatSplit', label: 'Repeat Split (Branch)', description: 'Pecah & gandakan kurva rekursif umum' },
    ],
  },
  {
    title: 'Points',
    items: [
      { type: 'distributeOnMesh', label: 'Distribute on Mesh', description: 'Sebar titik di Face, Vertex, atau Edge' },
      { type: 'curveToPoints', label: 'Curve to Points', description: 'Sebar titik sepanjang kurva' },
      { type: 'radialScatter', label: 'Radial Ring Scatter', description: 'Sebar titik melingkar (akar, baut, kolom)' },
    ],
  },
  {
    title: 'Mesh',
    items: [
      { type: 'curveToMesh', label: 'Curve to Mesh', description: 'Sweep kurva jadi mesh silinder / pita / flat' },
      { type: 'meshPrimitive', label: 'Mesh Primitive', description: 'Icosphere, kartu UV, kerucut, silinder, kubus' },
      { type: 'setPivot', label: 'Set Pivot & Axis', description: 'Pilih titik tempel (X,Y) & arah di gambar UV' },
      { type: 'instanceOnPoints', label: 'Instance on Points', description: 'Tempel & sebar mesh di setiap titik' },
    ],
  },
  {
    title: 'Geometry & Math',
    items: [
      { type: 'selectFaceGroup', label: 'Select Face Group', description: 'Isolasi area face berdasarkan Face Group objek' },
      { type: 'joinGeometry', label: 'Join Geometry', description: 'Gabung dua aliran geometry menjadi satu' },
      { type: 'transformGeometry', label: 'Transform', description: 'Geser, putar, dan skala mesh' },
      { type: 'geoMath', label: 'Math', description: 'Tambah, kurang, kali, bagi angka' },
    ],
  },
  {
    title: 'Add-on Groups',
    items: [
      { type: 'rootButtress', label: 'Root Buttress', description: 'Parented group akar (buka isi)', addonId: TREE_ADDON_ID },
      { type: 'recursiveBranches', label: 'Recursive Branches', description: 'Parented group cabang rekursif (buka isi)', addonId: TREE_ADDON_ID },
      { type: 'pineTiers', label: 'Conifer Tiers', description: 'Parented group tier pinus (buka isi)', addonId: TREE_ADDON_ID },
      { type: 'distributeFoliage', label: 'Distribute Foliage', description: 'Parented group daun/cluster (buka isi)', addonId: TREE_ADDON_ID },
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
  selectFaceGroup: 'border-purple-400/65',
  curveLine: 'border-cyan-400/55',
  curveBend: 'border-cyan-400/65',
  curveDisplace: 'border-sky-400/60',
  curveSurfacePath: 'border-cyan-300/75',
  curveSpawnFromPoints: 'border-sky-300/75',
  shrinkwrapCurve: 'border-teal-300/75',
  curvePreview: 'border-yellow-300/80',
  repeatSplit: 'border-orange-300/65',
  radialScatter: 'border-amber-300/65',
  distributeOnMesh: 'border-amber-400/75',
  meshPrimitive: 'border-fuchsia-400/60',
  setPivot: 'border-rose-400/65',
  instanceOnPoints: 'border-lime-400/65',
  rootButtress: 'border-cyan-300/80',
  recursiveBranches: 'border-cyan-300/80',
  curveToMesh: 'border-violet-400/60',
  pineTiers: 'border-cyan-300/80',
  curveToPoints: 'border-amber-400/60',
  distributeFoliage: 'border-cyan-300/80',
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
    case 'selectFaceGroup':
      return {
        id: nid,
        type,
        name: 'Select Face Group',
        faceGroupId: '',
        faceGroupName: '',
      };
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
    case 'curveDisplace':
      return {
        id: nid,
        type,
        name: 'Curve Taper & Displace',
        rootFlare: 0.65,
        droop: 0.1,
        radialSegments: 6,
        joinMode: 'separate',
        noise: 0.15,
      };
    case 'curveSurfacePath':
      return {
        id: nid,
        type,
        name: 'Bezier Surface Path',
        segments: 5,
        surfaceOffset: 0.015,
        reach: 0.85,
        jitter: 0.3,
        seed: 1042,
      };
    case 'curveSpawnFromPoints':
      return {
        id: nid,
        type,
        name: 'Points to Curves',
        direction: [0, -1, 0],
        height: 0.9,
        segments: 6,
        jitter: 0.25,
        seed: 1042,
      };
    case 'shrinkwrapCurve':
      return {
        id: nid,
        type,
        name: 'Shrinkwrap Curve',
        surfaceOffset: 0.018,
      };
    case 'curvePreview':
      return {
        id: nid,
        type,
        name: 'Curve Viewer',
        previewColor: '#22d3ee',
        showPreviewPoints: true,
        showPreviewHandles: false,
        previewEnabled: true,
        previewOnTop: true,
      };
    case 'repeatSplit':
      return {
        id: nid,
        type,
        name: 'Repeat Split',
        levels: 2,
        count: 5,
        spreadDeg: 52,
        upward: 0.55,
        droop: 0.1,
        lengthRatio: 0.64,
        radiusRatio: 0.68,
        radialSegments: 7,
        joinMode: 'separate',
        includeTip: true,
        seed: 1042,
      };
    case 'radialScatter':
      return {
        id: nid,
        type,
        name: 'Radial Ring Scatter',
        count: 5,
        reach: 1.8,
        height: 0,
        jitter: 0.35,
        seed: 1042,
      };
    case 'distributeOnMesh':
      return {
        id: nid,
        type,
        name: 'Distribute on Mesh',
        distributeMode: 'faces',
        distributeMethod: 'random',
        count: 32,
        density: 1.0,
        minDistance: 0.25,
        normalOffset: 0,
        seed: 1042,
      };
    case 'meshPrimitive':
      return {
        id: nid,
        type,
        name: 'Mesh Primitive',
        primitiveShape: 'icosphere',
        size: 0.65,
        height: 0.85,
        radialSegments: 8,
        noise: 0.18,
        seed: 1042,
      };
    case 'instanceOnPoints':
      return {
        id: nid,
        type,
        name: 'Instance on Points',
        size: 0.68,
        density: 1.0,
        jitter: 0.45,
        droopCards: false,
        seed: 1042,
      };
    case 'rootButtress': {
      const base: GeometryNode = {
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
      const child = createChildGraphForParentedNode(base);
      return child ? { ...base, childNodes: child.nodes, childLinks: child.links } : base;
    }
    case 'recursiveBranches': {
      const base: GeometryNode = {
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
      const child = createChildGraphForParentedNode(base);
      return child ? { ...base, childNodes: child.nodes, childLinks: child.links } : base;
    }
    case 'curveToMesh':
      return {
        id: nid,
        type,
        name: 'Curve to Mesh',
        radialSegments: 7,
        capBottom: true,
        joinMode: 'separate',
      };
    case 'pineTiers': {
      const base: GeometryNode = {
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
      const child = createChildGraphForParentedNode(base);
      return child ? { ...base, childNodes: child.nodes, childLinks: child.links } : base;
    }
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
    case 'distributeFoliage': {
      const base: GeometryNode = {
        id: nid,
        type,
        name: 'Distribute Foliage',
        leafStyle: 'clusters',
        size: 0.68,
        density: 1.0,
        droopCards: false,
        seed: 1042,
      };
      const child = createChildGraphForParentedNode(base);
      return child ? { ...base, childNodes: child.nodes, childLinks: child.links } : base;
    }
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
    case 'setPivot':
      return {
        id: nid,
        type,
        name: 'Set Pivot & Axis',
        pivotU: 0.5,
        pivotV: 0.08,
        axisAngleDeg: 0,
        tiltDeg: 25,
        alignToNormal: true,
        lockPivotOrigin: true,
      };
    case 'geoMath':
      return { id: nid, type, name: 'Math', operation: 'multiply', value: 1, valueB: 1 };
    case 'groupOutput':
      return { id: nid, type, name: 'Group Output' };
  }
}

// ---------- Parented Node Sub-Graph Builders (Tree Add-on -> General Core Primitives) ----------

export function createChildGraphForParentedNode(
  node: GeometryNode
): { nodes: GeometryNode[]; links: GeometryLink[] } | null {
  const pid = node.id;
  switch (node.type) {
    case 'rootButtress':
      return {
        nodes: [
          {
            id: `${pid}-in`,
            type: 'groupInput',
            name: 'Parent Inputs',
            rootFlare: node.rootFlare ?? 0.65,
            seed: node.seed ?? 1042,
          },
          {
            id: `${pid}-scatter`,
            type: 'radialScatter',
            name: 'Radial Ring Scatter',
            count: node.count ?? 5,
            reach: node.reach ?? 1.8,
            height: 0,
            jitter: 0.42,
            seed: node.seed ?? 1042,
          },
          {
            id: `${pid}-displace`,
            type: 'curveDisplace',
            name: 'Curve Taper & Flare',
            rootFlare: node.rootFlare ?? 0.65,
            radialSegments: node.radialSegments ?? 5,
            joinMode: node.joinMode ?? 'separate',
            droop: 0,
            noise: 0.12,
          },
          {
            id: `${pid}-out`,
            type: 'groupOutput',
            name: 'Output Curve',
          },
        ],
        links: [
          { id: `${pid}-l1`, fromNodeId: `${pid}-in`, fromSocket: 'seed', toNodeId: `${pid}-scatter`, toSocket: 'seed' },
          { id: `${pid}-l2`, fromNodeId: `${pid}-in`, fromSocket: 'rootFlare', toNodeId: `${pid}-displace`, toSocket: 'radius' },
        ],
      };

    case 'recursiveBranches':
      return {
        nodes: [
          {
            id: `${pid}-in`,
            type: 'groupInput',
            name: 'Parent Inputs',
            count: node.count ?? 5,
            seed: node.seed ?? 1042,
          },
          {
            id: `${pid}-split`,
            type: 'repeatSplit',
            name: 'Repeat Split (Recursive)',
            levels: node.levels ?? 2,
            count: node.count ?? 5,
            spreadDeg: node.spreadDeg ?? 52,
            upward: node.upward ?? 0.55,
            droop: node.droop ?? 0.1,
            lengthRatio: node.lengthRatio ?? 0.64,
            radiusRatio: node.radiusRatio ?? 0.68,
            radialSegments: node.radialSegments ?? 7,
            joinMode: node.joinMode ?? 'separate',
            includeTip: node.includeTip !== false,
            seed: node.seed ?? 1042,
          },
          {
            id: `${pid}-displace`,
            type: 'curveDisplace',
            name: 'Branch Taper & Sag',
            droop: node.droop ?? 0.1,
            radialSegments: node.radialSegments ?? 7,
            joinMode: node.joinMode ?? 'separate',
            noise: 0.15,
          },
          {
            id: `${pid}-tips`,
            type: 'curveToPoints',
            name: 'Tip Anchor Sampler',
            count: node.count ?? 5,
            includeTip: node.includeTip !== false,
            startT: 0.45,
            endT: 1.0,
            radialCount: 1,
            radialOffset: 0,
            seed: node.seed ?? 1042,
          },
          {
            id: `${pid}-out`,
            type: 'groupOutput',
            name: 'Output Skeleton & Tips',
          },
        ],
        links: [
          { id: `${pid}-l1`, fromNodeId: `${pid}-in`, fromSocket: 'count', toNodeId: `${pid}-split`, toSocket: 'count' },
          { id: `${pid}-l2`, fromNodeId: `${pid}-in`, fromSocket: 'seed', toNodeId: `${pid}-split`, toSocket: 'seed' },
          { id: `${pid}-l3`, fromNodeId: `${pid}-split`, fromSocket: 'curve', toNodeId: `${pid}-displace`, toSocket: 'curve' },
          { id: `${pid}-l4`, fromNodeId: `${pid}-displace`, fromSocket: 'curve', toNodeId: `${pid}-tips`, toSocket: 'curve' },
        ],
      };

    case 'pineTiers':
      return {
        nodes: [
          {
            id: `${pid}-in`,
            type: 'groupInput',
            name: 'Parent Inputs',
            count: node.count ?? 7,
            size: node.size ?? 0.58,
            density: node.density ?? 1.15,
            seed: node.seed ?? 1042,
          },
          {
            id: `${pid}-sample`,
            type: 'curveToPoints',
            name: 'Spine Tier Sampler',
            count: node.count ?? 7,
            startT: node.startT ?? 0.28,
            endT: node.endT ?? 0.94,
            radialOffset: 0.72,
            radialCount: 5,
            size: node.size ?? 0.58,
            includeTip: true,
            seed: node.seed ?? 1042,
          },
          {
            id: `${pid}-prim`,
            type: 'meshPrimitive',
            name: 'Tier Cone Skirt',
            primitiveShape: 'coneSkirt',
            size: node.size ?? 0.58,
            height: node.height ?? 4.8,
            radialSegments: node.radialSegments ?? 12,
            noise: 0.22,
            seed: node.seed ?? 1042,
          },
          {
            id: `${pid}-inst`,
            type: 'instanceOnPoints',
            name: 'Instance Tiers on Spine',
            size: node.size ?? 0.58,
            density: node.density ?? 1.15,
            jitter: 0.25,
            seed: node.seed ?? 1042,
          },
          {
            id: `${pid}-out`,
            type: 'groupOutput',
            name: 'Output Tier Mesh',
          },
        ],
        links: [
          { id: `${pid}-l1`, fromNodeId: `${pid}-in`, fromSocket: 'seed', toNodeId: `${pid}-sample`, toSocket: 'seed' },
          { id: `${pid}-l2`, fromNodeId: `${pid}-sample`, fromSocket: 'points', toNodeId: `${pid}-inst`, toSocket: 'points' },
          { id: `${pid}-l3`, fromNodeId: `${pid}-prim`, fromSocket: 'geometry', toNodeId: `${pid}-inst`, toSocket: 'geometry' },
          { id: `${pid}-l4`, fromNodeId: `${pid}-inst`, fromSocket: 'geometry', toNodeId: `${pid}-out`, toSocket: 'geometry' },
        ],
      };

    case 'distributeFoliage': {
      const useCards = node.leafStyle === 'cards';
      return {
        nodes: [
          {
            id: `${pid}-in`,
            type: 'groupInput',
            name: 'Parent Inputs',
            size: node.size ?? 0.68,
            density: node.density ?? 1.0,
            seed: node.seed ?? 1042,
          },
          {
            id: `${pid}-prim`,
            type: 'meshPrimitive',
            name: useCards ? 'Leaf Card Unit (UV)' : 'Foliage Puff (Icosphere)',
            primitiveShape: useCards ? 'planeCard' : 'icosphere',
            size: node.size ?? 0.68,
            height: node.size ?? 0.68,
            radialSegments: 6,
            noise: useCards ? 0.08 : 0.24,
            seed: node.seed ?? 1042,
          },
          {
            id: `${pid}-inst`,
            type: 'instanceOnPoints',
            name: 'Instance on Points',
            size: node.size ?? 0.68,
            density: node.density ?? 1.0,
            jitter: 0.45,
            droopCards: Boolean(node.droopCards),
            seed: node.seed ?? 1042,
          },
          {
            id: `${pid}-out`,
            type: 'groupOutput',
            name: 'Output Foliage',
          },
        ],
        links: [
          { id: `${pid}-l1`, fromNodeId: `${pid}-prim`, fromSocket: 'geometry', toNodeId: `${pid}-inst`, toSocket: 'geometry' },
          { id: `${pid}-l2`, fromNodeId: `${pid}-in`, fromSocket: 'leafSize', toNodeId: `${pid}-inst`, toSocket: 'size' },
          { id: `${pid}-l3`, fromNodeId: `${pid}-in`, fromSocket: 'leafDensity', toNodeId: `${pid}-inst`, toSocket: 'density' },
          { id: `${pid}-l4`, fromNodeId: `${pid}-in`, fromSocket: 'seed', toNodeId: `${pid}-inst`, toSocket: 'seed' },
          { id: `${pid}-l5`, fromNodeId: `${pid}-inst`, fromSocket: 'geometry', toNodeId: `${pid}-out`, toSocket: 'geometry' },
        ],
      };
    }

    default:
      return null;
  }
}

export function syncParentPatchToChildNodes(
  node: GeometryNode,
  patch: Partial<GeometryNode>
): Partial<GeometryNode> {
  if (!Array.isArray(node.childNodes)) return patch;
  const nextChildren = node.childNodes.map((child) => {
    if (node.type === 'rootButtress') {
      if (child.type === 'radialScatter') {
        return {
          ...child,
          ...(patch.count !== undefined ? { count: patch.count } : {}),
          ...(patch.reach !== undefined ? { reach: patch.reach } : {}),
        };
      }
      if (child.type === 'curveDisplace') {
        return {
          ...child,
          ...(patch.rootFlare !== undefined ? { rootFlare: patch.rootFlare } : {}),
          ...(patch.radialSegments !== undefined ? { radialSegments: patch.radialSegments } : {}),
          ...(patch.joinMode !== undefined ? { joinMode: patch.joinMode } : {}),
        };
      }
    }
    if (node.type === 'recursiveBranches') {
      if (child.type === 'repeatSplit') {
        return {
          ...child,
          ...(patch.levels !== undefined ? { levels: patch.levels } : {}),
          ...(patch.count !== undefined ? { count: patch.count } : {}),
          ...(patch.spreadDeg !== undefined ? { spreadDeg: patch.spreadDeg } : {}),
          ...(patch.upward !== undefined ? { upward: patch.upward } : {}),
          ...(patch.droop !== undefined ? { droop: patch.droop } : {}),
          ...(patch.lengthRatio !== undefined ? { lengthRatio: patch.lengthRatio } : {}),
          ...(patch.radiusRatio !== undefined ? { radiusRatio: patch.radiusRatio } : {}),
          ...(patch.radialSegments !== undefined ? { radialSegments: patch.radialSegments } : {}),
          ...(patch.joinMode !== undefined ? { joinMode: patch.joinMode } : {}),
          ...(patch.includeTip !== undefined ? { includeTip: patch.includeTip } : {}),
        };
      }
      if (child.type === 'curveDisplace') {
        return {
          ...child,
          ...(patch.droop !== undefined ? { droop: patch.droop } : {}),
          ...(patch.radialSegments !== undefined ? { radialSegments: patch.radialSegments } : {}),
          ...(patch.joinMode !== undefined ? { joinMode: patch.joinMode } : {}),
        };
      }
      if (child.type === 'curveToPoints' && patch.includeTip !== undefined) {
        return { ...child, includeTip: patch.includeTip };
      }
    }
    if (node.type === 'pineTiers') {
      if (child.type === 'curveToPoints') {
        return {
          ...child,
          ...(patch.count !== undefined ? { count: patch.count } : {}),
          ...(patch.startT !== undefined ? { startT: patch.startT } : {}),
          ...(patch.endT !== undefined ? { endT: patch.endT } : {}),
        };
      }
      if (child.type === 'meshPrimitive') {
        return {
          ...child,
          ...(patch.radialSegments !== undefined ? { radialSegments: patch.radialSegments } : {}),
          ...(patch.size !== undefined ? { size: patch.size } : {}),
          ...(patch.height !== undefined ? { height: patch.height } : {}),
        };
      }
      if (child.type === 'instanceOnPoints') {
        return {
          ...child,
          ...(patch.size !== undefined ? { size: patch.size } : {}),
          ...(patch.density !== undefined ? { density: patch.density } : {}),
        };
      }
    }
    if (node.type === 'distributeFoliage') {
      if (child.type === 'meshPrimitive' && patch.leafStyle !== undefined) {
        return {
          ...child,
          primitiveShape: (patch.leafStyle === 'cards'
            ? 'planeCard'
            : 'icosphere') as GeometryNode['primitiveShape'],
          name: patch.leafStyle === 'cards' ? 'Leaf Card Unit (UV)' : 'Foliage Puff (Icosphere)',
        };
      }
      if (child.type === 'instanceOnPoints') {
        return {
          ...child,
          ...(patch.size !== undefined ? { size: patch.size } : {}),
          ...(patch.density !== undefined ? { density: patch.density } : {}),
          ...(patch.droopCards !== undefined ? { droopCards: patch.droopCards } : {}),
        };
      }
    }
    return child;
  });
  return { ...patch, childNodes: nextChildren };
}

function findChildNode(parent: GeometryNode, type: GeometryNodeType): GeometryNode | undefined {
  return parent.childNodes?.find((c) => c.type === type);
}

/** Builds a general reusable MeshData primitive with clean UVs. */
function buildMeshPrimitive(
  shape: NonNullable<GeometryNode['primitiveShape']>,
  size: number,
  height: number,
  segments: number,
  noise: number,
  seed: number,
  sun = 0.72
): MeshData {
  const mb = createMeshBuilder();
  const rand = mulberry32((Math.floor(seed) || 1042) + 9127);
  const segs = Math.max(4, Math.min(20, Math.round(segments || 8)));
  const r = Math.max(0.05, size || 0.5);
  const h = Math.max(0.08, height || r * 1.4);
  const nAmp = Math.max(0, Math.min(0.6, noise ?? 0));

  if (shape === 'icosphere') {
    addFoliageCluster(mb, [0, 0, 0], r, r * (0.68 + nAmp * 0.2), r, rand, sun, Math.min(10, Math.max(5, segs)), 4);
    return mb.build();
  }
  if (shape === 'planeCard') {
    addLeafCardTuft(mb, [0, 0, 0], r, rand, sun, false);
    return mb.build();
  }
  if (shape === 'coneSkirt') {
    addPineTier(mb, [0, 0, 0], r, h, r * (0.1 + nAmp * 0.55), segs, rand, sun);
    return mb.build();
  }
  if (shape === 'cylinder') {
    const halfH = h * 0.5;
    const bot: number[] = [];
    const top: number[] = [];
    for (let i = 0; i < segs; i++) {
      const a = (i / segs) * Math.PI * 2;
      const jit = 1 + (rand() - 0.5) * nAmp;
      bot.push(mb.addVert([Math.cos(a) * r * jit, -halfH, Math.sin(a) * r * jit], 0.3, 0, 0.35));
      top.push(mb.addVert([Math.cos(a) * r * jit, halfH, Math.sin(a) * r * jit], sun, 0, 0.35));
    }
    for (let i = 0; i < segs; i++) {
      const n = (i + 1) % segs;
      mb.addFace([bot[i], bot[n], top[n], top[i]], [
        [i / segs, 0],
        [(i + 1) / segs, 0],
        [(i + 1) / segs, 1],
        [i / segs, 1],
      ]);
    }
    mb.addFace(top);
    mb.addFace([...bot].reverse());
    return mb.build();
  }
  // cube
  const s = r * 0.72;
  const pts: Vec3[] = [
    [-s, -s, -s], [s, -s, -s], [s, s, -s], [-s, s, -s],
    [-s, -s, s], [s, -s, s], [s, s, s], [-s, s, s],
  ];
  const ids = pts.map((p) =>
    mb.addVert(
      [
        p[0] * (1 + (rand() - 0.5) * nAmp),
        p[1] * (1 + (rand() - 0.5) * nAmp),
        p[2] * (1 + (rand() - 0.5) * nAmp),
      ],
      sun,
      0,
      0.3
    )
  );
  const quadUV: [number, number][] = [[0, 0], [1, 0], [1, 1], [0, 1]];
  mb.addFace([ids[0], ids[3], ids[2], ids[1]], quadUV);
  mb.addFace([ids[4], ids[5], ids[6], ids[7]], quadUV);
  mb.addFace([ids[0], ids[1], ids[5], ids[4]], quadUV);
  mb.addFace([ids[2], ids[3], ids[7], ids[6]], quadUV);
  mb.addFace([ids[0], ids[4], ids[7], ids[3]], quadUV);
  mb.addFace([ids[1], ids[2], ids[6], ids[5]], quadUV);
  return mb.build();
}

export interface PivotSpec {
  u: number;
  v: number;
  axisAngleDeg: number;
  tiltDeg: number;
  alignToNormal: boolean;
  lockOrigin: boolean;
}

/** Rotate a 3D vector around Z (axis roll), then X (pitch/tilt), then Y (yaw). */
function rotateVecZXY(p: Vec3, rotZDeg: number, rotXDeg: number, rotYDeg: number): Vec3 {
  let x = p[0];
  let y = p[1];
  let z = p[2];
  if (Math.abs(rotZDeg) > 1e-4) {
    const rz = (rotZDeg * Math.PI) / 180;
    const cz = Math.cos(rz);
    const sz = Math.sin(rz);
    const nx = x * cz - y * sz;
    const ny = x * sz + y * cz;
    x = nx;
    y = ny;
  }
  if (Math.abs(rotXDeg) > 1e-4) {
    const rx = (rotXDeg * Math.PI) / 180;
    const cx = Math.cos(rx);
    const sx = Math.sin(rx);
    const ny = y * cx - z * sx;
    const nz = y * sx + z * cx;
    y = ny;
    z = nz;
  }
  if (Math.abs(rotYDeg) > 1e-4) {
    const ry = (rotYDeg * Math.PI) / 180;
    const cy = Math.cos(ry);
    const sy = Math.sin(ry);
    const nx = x * cy + z * sy;
    const nz = -x * sy + z * cy;
    x = nx;
    z = nz;
  }
  return [x, y, z];
}

/** Align local +Y axis onto an arbitrary normalized target direction vector. */
function alignUpToDir(p: Vec3, targetDir: Vec3): Vec3 {
  const dir = norm3(targetDir);
  const upDot = dir[1];
  if (upDot > 0.9999) return p;
  if (upDot < -0.9999) return [p[0], -p[1], -p[2]];
  // Rodrigues rotation from (0,1,0) to dir: axis = up x dir = (dir.z, 0, -dir.x)
  const kx = dir[2];
  const kz = -dir[0];
  const kLen = Math.hypot(kx, kz);
  if (kLen < 1e-6) return p;
  const ax = kx / kLen;
  const az = kz / kLen;
  const cosA = upDot;
  const sinA = kLen;
  // v_rot = v*cosA + (a x v)*sinA + a*(a.v)*(1-cosA)
  const crossX = -az * p[1];
  const crossY = az * p[0] - ax * p[2];
  const crossZ = ax * p[1];
  const dotAV = ax * p[0] + az * p[2];
  return [
    p[0] * cosA + crossX * sinA + ax * dotAV * (1 - cosA),
    p[1] * cosA + crossY * sinA,
    p[2] * cosA + crossZ * sinA + az * dotAV * (1 - cosA),
  ];
}

/**
 * Finds the 3D position corresponding to normalized UV (u, v) on a mesh using exact
 * triangle barycentric coordinates when available, falling back to UV bounding-box interpolation.
 */
function sampleMeshPosAtUv(mesh: MeshData, vertIds: Set<number>, u: number, v: number): Vec3 {
  const posById = new Map(mesh.vertices.map((vt) => [vt.id, vt.pos]));
  let minX = Infinity, maxX = -Infinity;
  let minY = Infinity, maxY = -Infinity;
  let minZ = Infinity, maxZ = -Infinity;
  for (const id of vertIds) {
    const p = posById.get(id);
    if (!p) continue;
    if (p[0] < minX) minX = p[0];
    if (p[0] > maxX) maxX = p[0];
    if (p[1] < minY) minY = p[1];
    if (p[1] > maxY) maxY = p[1];
    if (p[2] < minZ) minZ = p[2];
    if (p[2] > maxZ) maxZ = p[2];
  }
  if (!Number.isFinite(minX)) return [0, 0, 0];

  let bestDist = Infinity;
  let bestPos: Vec3 | null = null;
  for (const face of mesh.faces) {
    if (!face.uvs || face.uvs.length !== face.vertIds.length || face.vertIds.length < 3) continue;
    if (!vertIds.has(face.vertIds[0])) continue;
    const p0 = posById.get(face.vertIds[0]);
    const uv0 = face.uvs[0];
    if (!p0) continue;
    for (let i = 1; i < face.vertIds.length - 1; i++) {
      const p1 = posById.get(face.vertIds[i]);
      const p2 = posById.get(face.vertIds[i + 1]);
      if (!p1 || !p2) continue;
      const uv1 = face.uvs[i];
      const uv2 = face.uvs[i + 1];
      const d = (uv1[1] - uv2[1]) * (uv0[0] - uv2[0]) + (uv2[0] - uv1[0]) * (uv0[1] - uv2[1]);
      if (Math.abs(d) < 1e-7) continue;
      const a = ((uv1[1] - uv2[1]) * (u - uv2[0]) + (uv2[0] - uv1[0]) * (v - uv2[1])) / d;
      const b = ((uv2[1] - uv0[1]) * (u - uv2[0]) + (uv0[0] - uv2[0]) * (v - uv2[1])) / d;
      const c = 1 - a - b;
      const outside = Math.max(0, -a) + Math.max(0, -b) + Math.max(0, -c);
      if (outside < bestDist) {
        bestDist = outside;
        bestPos = [
          p0[0] * a + p1[0] * b + p2[0] * c,
          p0[1] * a + p1[1] * b + p2[1] * c,
          p0[2] * a + p1[2] * b + p2[2] * c,
        ];
        if (outside === 0) return bestPos;
      }
    }
  }
  if (bestPos && bestDist < 0.25) return bestPos;
  return [
    minX + (maxX - minX) * u,
    minY + (maxY - minY) * v,
    (minZ + maxZ) * 0.5,
  ];
}

/**
 * Re-pivots a mesh so the chosen UV point (u, v) sits cleanly at local origin (0,0,0),
 * rotates the picked image growth axis onto +Y, and applies tiltDeg around X.
 * Supports multi-card meshes by pivoting each connected UV island around its own stem point.
 */
function applyUvPivotToMesh(mesh: MeshData, pivot: PivotSpec): MeshData {
  if (!mesh.vertices.length) return createEmptyMesh();
  const u = clamp01(pivot.u);
  const v = clamp01(pivot.v);

  // Group connected vertices into islands (Union-Find over face vertIds)
  const parent = new Map<number, number>();
  const find = (x: number): number => {
    let root = x;
    while (parent.get(root) !== root) root = parent.get(root)!;
    let cur = x;
    while (parent.get(cur) !== root) {
      const next = parent.get(cur)!;
      parent.set(cur, root);
      cur = next;
    }
    return root;
  };
  for (const vt of mesh.vertices) parent.set(vt.id, vt.id);
  for (const f of mesh.faces) {
    for (let i = 1; i < f.vertIds.length; i++) {
      const ra = find(f.vertIds[0]);
      const rb = find(f.vertIds[i]);
      if (ra !== rb) parent.set(rb, ra);
    }
  }
  const islands = new Map<number, Set<number>>();
  for (const vt of mesh.vertices) {
    const r = find(vt.id);
    let set = islands.get(r);
    if (!set) {
      set = new Set();
      islands.set(r, set);
    }
    set.add(vt.id);
  }
  const islandOrigins = new Map<number, Vec3>();
  for (const [root, ids] of islands.entries()) {
    islandOrigins.set(root, sampleMeshPosAtUv(mesh, ids, u, v));
  }

  return {
    ...mesh,
    vertices: mesh.vertices.map((vt) => {
      const origin = islandOrigins.get(find(vt.id)) ?? [0, 0, 0];
      const shifted: Vec3 = [
        vt.pos[0] - origin[0],
        vt.pos[1] - origin[1],
        vt.pos[2] - origin[2],
      ];
      return {
        ...vt,
        pos: rotateVecZXY(shifted, pivot.axisAngleDeg, pivot.tiltDeg, 0),
      };
    }),
  };
}

/**
 * Emits leaf cards anchored EXACTLY at `tip.pos` using the user-picked UV pivot `(u, v)`,
 * rotating the picked image axis onto +Y (or branch tangent when `alignToNormal` is enabled)
 * plus `tiltDeg` pitch so stems actually touch the branch mesh with zero floating gap.
 */
function addPivotedLeafCards(
  mb: ReturnType<typeof createMeshBuilder>,
  tip: ScatterPoint,
  size: number,
  pivot: PivotSpec,
  rand: () => number,
  cardCount: number
) {
  const halfW = size * 0.56;
  const cardH = size * 1.05;
  const px = (clamp01(pivot.u) - 0.5) * 2 * halfW;
  const py = clamp01(pivot.v) * cardH;
  const baseCorners: [Vec3, [number, number]][] = [
    [[-halfW - px, 0 - py, 0], [0, 0]],
    [[halfW - px, 0 - py, 0], [1, 0]],
    [[halfW - px, cardH - py, 0], [1, 1]],
    [[-halfW - px, cardH - py, 0], [0, 1]],
  ];

  const baseDir = pivot.alignToNormal && tip.dir ? norm3(tip.dir) : ([0, 1, 0] as Vec3);

  for (let i = 0; i < cardCount; i++) {
    const yaw = (i / cardCount) * 360 + (rand() - 0.5) * 28;
    const slightSpread = cardCount > 1 ? 14 + (rand() - 0.5) * 16 : 0;
    const localOff: Vec3 = pivot.lockOrigin
      ? [0, 0, 0]
      : [
          (rand() - 0.5) * size * 0.2,
          (rand() - 0.5) * size * 0.14,
          (rand() - 0.5) * size * 0.2,
        ];
    const anchor = add3(tip.pos, localOff);

    const vIds = baseCorners.map(([corner], cIdx) => {
      // 1) Align picked image axis onto local +Y (rotate around Z by axisAngleDeg)
      // 2) Apply pitch/tilt & natural fan spread (rotate around X), then fan yaw (around Y)
      const oriented = rotateVecZXY(
        corner,
        pivot.axisAngleDeg,
        pivot.tiltDeg + slightSpread,
        yaw
      );
      // 3) Optionally align local +Y axis to the branch tangent vector
      const finalRel = pivot.alignToNormal && tip.dir ? alignUpToDir(oriented, baseDir) : oriented;
      const sunVal = cIdx >= 2 ? clamp01(tip.sun + 0.28) : clamp01(tip.sun - 0.14);
      return mb.addVert(add3(anchor, finalRel), 1, sunVal, cIdx >= 2 ? 0.92 : 0.45);
    });

    mb.addFace(
      vIds,
      baseCorners.map(([, uv]) => uv)
    );
  }
}

function instanceMeshAtPoints(
  proto: MeshData,
  pts: ScatterPoint[],
  scaleFactor: number,
  density: number,
  jitter: number,
  seed: number,
  pivot?: PivotSpec,
  alignToNormal = false
): MeshData {
  if (!proto.vertices.length || !pts.length) return createEmptyMesh();
  const rand = mulberry32((Math.floor(seed) || 1042) + 4177);
  const keepProb = Math.min(1, Math.max(0.1, density));
  const preparedProto = pivot ? applyUvPivotToMesh(proto, pivot) : proto;
  const shouldAlign = pivot ? pivot.alignToNormal : alignToNormal;
  let acc = createEmptyMesh();
  for (const pt of pts) {
    if (keepProb < 0.999 && rand() > keepProb) continue;
    const s = Math.max(0.05, pt.scale * scaleFactor * (1 + (rand() - 0.5) * jitter * 0.45));
    const rotY = rand() * 360 * jitter;
    const rotX = shouldAlign || pivot ? 0 : pt.droop ? 32 : (rand() - 0.5) * 18 * jitter;
    let inst = preparedProto;
    if (shouldAlign && pt.dir) {
      inst = {
        ...inst,
        vertices: inst.vertices.map((vt) => {
          const spun = rotateVecZXY(vt.pos, 0, rotX, rotY);
          const aligned = alignUpToDir(spun, pt.dir!);
          return {
            ...vt,
            pos: [
              pt.pos[0] + aligned[0] * s,
              pt.pos[1] + aligned[1] * s,
              pt.pos[2] + aligned[2] * s,
            ] as Vec3,
          };
        }),
      };
    } else {
      inst = transformMeshData(inst, pt.pos, [rotX, rotY, 0], [s, s, s]);
    }
    acc = mergeMeshData(acc, inst);
  }
  return acc;
}

function normVec3Safe(v: Vec3): Vec3 {
  const len = Math.hypot(v[0], v[1], v[2]);
  if (len < 1e-8) return [0, 1, 0];
  return [v[0] / len, v[1] / len, v[2] / len];
}

function distributePointsOnMesh(
  mesh: MeshData,
  mode: 'faces' | 'vertices' | 'edges',
  method: 'random' | 'centers' | 'poisson',
  count: number,
  density: number,
  minDistance: number,
  normalOffset: number,
  seed: number
): ScatterPoint[] {
  if (!mesh.vertices.length) return [];
  const rand = mulberry32((Math.floor(seed) || 1042) + 8191);
  const posById = new Map<number, Vec3>();
  for (const v of mesh.vertices) posById.set(v.id, v.pos);

  const safeDensity = Math.max(0, Math.min(4, density));
  const safeCount = Math.max(1, Math.min(2000, Math.round(count)));
  const minDist = Math.max(0.02, minDistance);
  const minDistSq = minDist * minDist;
  const maxSafety = 5000;

  const pushPoint = (out: ScatterPoint[], p: Vec3, nRaw: Vec3) => {
    const n = normVec3Safe(nRaw);
    out.push({
      pos:
        normalOffset !== 0
          ? [p[0] + n[0] * normalOffset, p[1] + n[1] * normalOffset, p[2] + n[2] * normalOffset]
          : [p[0], p[1], p[2]],
      dir: n,
      scale: 1,
      sun: clamp01(0.45 + n[1] * 0.45),
    });
  };

  // Precompute per-triangle normals/areas and per-vertex smooth normals.
  interface Tri {
    a: Vec3;
    b: Vec3;
    c: Vec3;
    normal: Vec3;
    area: number;
  }
  const tris: Tri[] = [];
  const vertNormalAcc = new Map<number, Vec3>();
  const faceMeta: { center: Vec3; normal: Vec3 }[] = [];
  const edgeMap = new Map<string, { idA: number; idB: number; a: Vec3; b: Vec3; len: number; normalAcc: Vec3 }>();

  const addVertNormal = (id: number, wn: Vec3) => {
    const cur = vertNormalAcc.get(id);
    if (cur) {
      cur[0] += wn[0];
      cur[1] += wn[1];
      cur[2] += wn[2];
    } else {
      vertNormalAcc.set(id, [wn[0], wn[1], wn[2]]);
    }
  };

  for (const face of mesh.faces) {
    const ids = face.vertIds;
    if (!ids || ids.length < 3) continue;
    let cx = 0;
    let cy = 0;
    let cz = 0;
    let validVerts = 0;
    const fNorm: Vec3 = [0, 0, 0];

    for (let i = 0; i < ids.length; i++) {
      const p = posById.get(ids[i]);
      if (p) {
        cx += p[0];
        cy += p[1];
        cz += p[2];
        validVerts++;
      }
    }

    for (let k = 1; k < ids.length - 1; k++) {
      const a = posById.get(ids[0]);
      const b = posById.get(ids[k]);
      const c = posById.get(ids[k + 1]);
      if (!a || !b || !c) continue;
      const e1x = b[0] - a[0], e1y = b[1] - a[1], e1z = b[2] - a[2];
      const e2x = c[0] - a[0], e2y = c[1] - a[1], e2z = c[2] - a[2];
      const nx = e1y * e2z - e1z * e2y;
      const ny = e1z * e2x - e1x * e2z;
      const nz = e1x * e2y - e1y * e2x;
      const area2 = Math.hypot(nx, ny, nz);
      const area = area2 * 0.5;
      if (area < 1e-8) continue;
      const normal: Vec3 = [nx / area2, ny / area2, nz / area2];
      tris.push({ a, b, c, normal, area });
      // Weight vertex & face normals by area (0.5 * cross product).
      const wx = nx * 0.5, wy = ny * 0.5, wz = nz * 0.5;
      fNorm[0] += wx; fNorm[1] += wy; fNorm[2] += wz;
      addVertNormal(ids[0], [wx, wy, wz]);
      addVertNormal(ids[k], [wx, wy, wz]);
      addVertNormal(ids[k + 1], [wx, wy, wz]);
    }

    if (validVerts >= 3) {
      faceMeta.push({
        center: [cx / validVerts, cy / validVerts, cz / validVerts],
        normal: normVec3Safe(fNorm),
      });
    }

    for (let i = 0; i < ids.length; i++) {
      const idA = ids[i];
      const idB = ids[(i + 1) % ids.length];
      if (idA === idB) continue;
      const key = idA < idB ? `${idA}:${idB}` : `${idB}:${idA}`;
      const existing = edgeMap.get(key);
      if (existing) {
        existing.normalAcc[0] += fNorm[0];
        existing.normalAcc[1] += fNorm[1];
        existing.normalAcc[2] += fNorm[2];
      } else {
        const a = posById.get(idA);
        const b = posById.get(idB);
        if (!a || !b) continue;
        const len = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
        if (len < 1e-7) continue;
        edgeMap.set(key, {
          idA,
          idB,
          a,
          b,
          len,
          normalAcc: [fNorm[0], fNorm[1], fNorm[2]],
        });
      }
    }
  }

  const out: ScatterPoint[] = [];

  if (mode === 'vertices') {
    const keepProb = Math.min(1, safeDensity);
    for (const v of mesh.vertices) {
      if (out.length >= maxSafety) break;
      if (keepProb < 0.999 && rand() > keepProb) continue;
      const n = vertNormalAcc.get(v.id) ?? [0, 1, 0];
      pushPoint(out, v.pos, n);
    }
    return out;
  }

  if (mode === 'edges') {
    const edges = Array.from(edgeMap.values());
    if (!edges.length) return out;
    if (method === 'centers') {
      const keepProb = Math.min(1, safeDensity);
      for (const e of edges) {
        if (out.length >= maxSafety) break;
        if (keepProb < 0.999 && rand() > keepProb) continue;
        pushPoint(
          out,
          [(e.a[0] + e.b[0]) * 0.5, (e.a[1] + e.b[1]) * 0.5, (e.a[2] + e.b[2]) * 0.5],
          e.normalAcc
        );
      }
      return out;
    }
    if (method === 'poisson') {
      const keepProb = Math.min(1, safeDensity);
      for (const e of edges) {
        const steps = Math.max(1, Math.floor(e.len / minDist));
        for (let i = 0; i <= steps; i++) {
          if (out.length >= Math.min(safeCount, maxSafety)) return out;
          if (keepProb < 0.999 && rand() > keepProb) continue;
          const t = steps > 0 ? i / steps : 0.5;
          pushPoint(
            out,
            [
              e.a[0] + (e.b[0] - e.a[0]) * t,
              e.a[1] + (e.b[1] - e.a[1]) * t,
              e.a[2] + (e.b[2] - e.a[2]) * t,
            ],
            e.normalAcc
          );
        }
      }
      return out;
    }
    // Random length-weighted along edges
    const cum: number[] = [];
    let totalLen = 0;
    for (const e of edges) {
      totalLen += e.len;
      cum.push(totalLen);
    }
    const target = Math.max(0, Math.min(2000, Math.round(safeCount * safeDensity)));
    for (let i = 0; i < target; i++) {
      const pick = rand() * totalLen;
      let lo = 0, hi = cum.length - 1;
      while (lo < hi) {
        const mid = (lo + hi) >> 1;
        if (cum[mid] < pick) lo = mid + 1;
        else hi = mid;
      }
      const e = edges[lo];
      const t = rand();
      pushPoint(
        out,
        [
          e.a[0] + (e.b[0] - e.a[0]) * t,
          e.a[1] + (e.b[1] - e.a[1]) * t,
          e.a[2] + (e.b[2] - e.a[2]) * t,
        ],
        e.normalAcc
      );
    }
    return out;
  }

  // mode === 'faces'
  if (method === 'centers') {
    const keepProb = Math.min(1, safeDensity);
    for (const fm of faceMeta) {
      if (out.length >= maxSafety) break;
      if (keepProb < 0.999 && rand() > keepProb) continue;
      pushPoint(out, fm.center, fm.normal);
    }
    return out;
  }

  if (!tris.length) return out;
  const cumArea: number[] = [];
  let totalArea = 0;
  for (const t of tris) {
    totalArea += t.area;
    cumArea.push(totalArea);
  }
  if (totalArea < 1e-8) return out;

  const sampleTri = (): { p: Vec3; n: Vec3 } => {
    const pick = rand() * totalArea;
    let lo = 0, hi = cumArea.length - 1;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (cumArea[mid] < pick) lo = mid + 1;
      else hi = mid;
    }
    const tri = tris[lo];
    const r1 = Math.sqrt(rand());
    const r2 = rand();
    const w0 = 1 - r1;
    const w1 = r1 * (1 - r2);
    const w2 = r1 * r2;
    return {
      p: [
        tri.a[0] * w0 + tri.b[0] * w1 + tri.c[0] * w2,
        tri.a[1] * w0 + tri.b[1] * w1 + tri.c[1] * w2,
        tri.a[2] * w0 + tri.b[2] * w1 + tri.c[2] * w2,
      ],
      n: tri.normal,
    };
  };

  const target = Math.max(0, Math.min(2000, Math.round(safeCount * safeDensity)));
  if (method === 'random') {
    for (let i = 0; i < target; i++) {
      const s = sampleTri();
      pushPoint(out, s.p, s.n);
    }
    return out;
  }

  // Poisson-disc sampling using spatial hash grid
  const invCell = 1 / minDist;
  const grid = new Map<string, Vec3[]>();
  const keyOf = (x: number, y: number, z: number) =>
    `${Math.floor(x * invCell)},${Math.floor(y * invCell)},${Math.floor(z * invCell)}`;
  const maxAttempts = Math.min(6000, Math.max(target * 8, 64));

  for (let attempt = 0; attempt < maxAttempts && out.length < target; attempt++) {
    const s = sampleTri();
    const gx = Math.floor(s.p[0] * invCell);
    const gy = Math.floor(s.p[1] * invCell);
    const gz = Math.floor(s.p[2] * invCell);
    let tooClose = false;
    outer: for (let dx = -1; dx <= 1; dx++) {
      for (let dy = -1; dy <= 1; dy++) {
        for (let dz = -1; dz <= 1; dz++) {
          const bucket = grid.get(`${gx + dx},${gy + dy},${gz + dz}`);
          if (!bucket) continue;
          for (const q of bucket) {
            const ddx = s.p[0] - q[0];
            const ddy = s.p[1] - q[1];
            const ddz = s.p[2] - q[2];
            if (ddx * ddx + ddy * ddy + ddz * ddz < minDistSq) {
              tooClose = true;
              break outer;
            }
          }
        }
      }
    }
    if (tooClose) continue;
    const key = keyOf(s.p[0], s.p[1], s.p[2]);
    const list = grid.get(key);
    if (list) list.push(s.p);
    else grid.set(key, [s.p]);
    pushPoint(out, s.p, s.n);
  }
  return out;
}

// ---------- Internal Evaluation Values ----------

export interface ScatterPoint {
  pos: Vec3;
  scale: number;
  sun: number;
  droop?: boolean;
  /** Optional local growth/normal direction (e.g. branch tip tangent or parting curve tangent). */
  dir?: Vec3;
  /** Optional surface normal at this point. */
  normal?: Vec3;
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
  /** Optional list of real Bezier/poly CurveData objects carried by atomic curve nodes. */
  curves?: CurveData[];
  cachedBuild?: { mesh: MeshData; tips: ScatterPoint[] };
}

type EvalValue =
  | { kind: 'number'; value: number }
  | { kind: 'geometry'; value: MeshData }
  | { kind: 'curve'; value: CurveBundle }
  | { kind: 'points'; value: ScatterPoint[] }
  | { kind: 'vector'; value: Vec3; pivot?: PivotSpec };

function cloneSpine(s: SpineCurve): SpineCurve {
  return {
    ...s,
    points: s.points.map((p) => [p[0], p[1], p[2]] as Vec3),
    radii: [...s.radii],
  };
}

function cloneCurveData(c: CurveData): CurveData {
  return {
    ...c,
    points: c.points.map((pt) => ({
      ...pt,
      pos: [pt.pos[0], pt.pos[1], pt.pos[2]] as Vec3,
      ...(pt.normal ? { normal: [pt.normal[0], pt.normal[1], pt.normal[2]] as Vec3 } : {}),
      ...(pt.handleIn ? { handleIn: [pt.handleIn[0], pt.handleIn[1], pt.handleIn[2]] as Vec3 } : {}),
      ...(pt.handleOut ? { handleOut: [pt.handleOut[0], pt.handleOut[1], pt.handleOut[2]] as Vec3 } : {}),
    })),
    geometry: { ...c.geometry },
  };
}

function makeEmptySpine(): SpineCurve {
  return {
    points: [[0, 0, 0]],
    radii: [0.05],
    height: 1,
    baseRadius: 0.05,
    rootFlare: 0,
    segments: 1,
    tipRatio: 1,
    isPine: false,
  };
}

function cloneBundle(b: CurveBundle): CurveBundle {
  return {
    spine: cloneSpine(b.spine),
    roots: b.roots ? { ...b.roots } : null,
    branches: b.branches ? { ...b.branches } : null,
    ...(b.curves ? { curves: b.curves.map(cloneCurveData) } : {}),
  };
}

// ---------- Surface / Face Group / Bezier Strand Atomic Helpers ----------

interface SurfaceTri {
  a: Vec3;
  b: Vec3;
  c: Vec3;
  normal: Vec3;
  area: number;
}

const dot3 = (a: Vec3, b: Vec3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const sub3 = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross3 = (a: Vec3, b: Vec3): Vec3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
const len3 = (a: Vec3): number => Math.hypot(a[0], a[1], a[2]);
const distSq3 = (a: Vec3, b: Vec3): number => {
  const dx = a[0] - b[0];
  const dy = a[1] - b[1];
  const dz = a[2] - b[2];
  return dx * dx + dy * dy + dz * dz;
};

function projectToTangent(v: Vec3, normal: Vec3): Vec3 {
  const d = dot3(v, normal);
  return [v[0] - normal[0] * d, v[1] - normal[1] * d, v[2] - normal[2] * d];
}

function buildSurfaceTriangles(mesh: MeshData): SurfaceTri[] {
  const posById = new Map<number, Vec3>();
  for (const v of mesh.vertices) {
    posById.set(v.id, v.pos);
  }
  const tris: SurfaceTri[] = [];
  for (const face of mesh.faces) {
    const ids = face.vertIds;
    if (ids.length < 3) continue;
    const p0 = posById.get(ids[0]);
    if (!p0) continue;
    for (let i = 1; i < ids.length - 1; i++) {
      const p1 = posById.get(ids[i]);
      const p2 = posById.get(ids[i + 1]);
      if (!p1 || !p2) continue;
      const e1 = sub3(p1, p0);
      const e2 = sub3(p2, p0);
      const c = cross3(e1, e2);
      const cLen = len3(c);
      if (cLen < 1e-8) continue;
      tris.push({
        a: p0,
        b: p1,
        c: p2,
        normal: [c[0] / cLen, c[1] / cLen, c[2] / cLen],
        area: cLen * 0.5,
      });
    }
  }
  return tris;
}

/** Exact closest point on triangle (Ericson, Real-Time Collision Detection). */
function closestPointOnTriangle(p: Vec3, a: Vec3, b: Vec3, c: Vec3): Vec3 {
  const ab = sub3(b, a);
  const ac = sub3(c, a);
  const ap = sub3(p, a);
  const d1 = dot3(ab, ap);
  const d2 = dot3(ac, ap);
  if (d1 <= 0 && d2 <= 0) return [a[0], a[1], a[2]];

  const bp = sub3(p, b);
  const d3 = dot3(ab, bp);
  const d4 = dot3(ac, bp);
  if (d3 >= 0 && d4 <= d3) return [b[0], b[1], b[2]];

  const vc = d1 * d4 - d3 * d2;
  if (vc <= 0 && d1 >= 0 && d3 <= 0) {
    const v = d1 / (d1 - d3);
    return add3(a, scale3(ab, v));
  }

  const cp = sub3(p, c);
  const d5 = dot3(ab, cp);
  const d6 = dot3(ac, cp);
  if (d6 >= 0 && d5 <= d6) return [c[0], c[1], c[2]];

  const vb = d5 * d2 - d1 * d6;
  if (vb <= 0 && d2 >= 0 && d6 <= 0) {
    const w = d2 / (d2 - d6);
    return add3(a, scale3(ac, w));
  }

  const va = d3 * d6 - d5 * d4;
  if (va <= 0 && d4 - d3 >= 0 && d5 - d6 >= 0) {
    const w = (d4 - d3) / (d4 - d3 + (d5 - d6));
    return add3(b, scale3(sub3(c, b), w));
  }

  const denom = 1 / (va + vb + vc);
  const v = vb * denom;
  const w = vc * denom;
  return [
    a[0] + ab[0] * v + ac[0] * w,
    a[1] + ab[1] * v + ac[1] * w,
    a[2] + ab[2] * v + ac[2] * w,
  ];
}

function findClosestSurfaceHit(
  tris: SurfaceTri[],
  p: Vec3
): { pos: Vec3; normal: Vec3; distSq: number } {
  let bestDistSq = Infinity;
  let bestPos: Vec3 = [p[0], p[1], p[2]];
  let bestNormal: Vec3 = [0, 1, 0];
  for (let i = 0; i < tris.length; i++) {
    const t = tris[i];
    const cp = closestPointOnTriangle(p, t.a, t.b, t.c);
    const d2 = distSq3(p, cp);
    if (d2 < bestDistSq) {
      bestDistSq = d2;
      bestPos = cp;
      bestNormal = t.normal;
    }
  }
  return { pos: bestPos, normal: bestNormal, distSq: bestDistSq };
}

function pickRandomPointOnTris(
  tris: SurfaceTri[],
  cumAreas: number[],
  totalArea: number,
  rand: () => number
): { pos: Vec3; normal: Vec3 } {
  const target = rand() * totalArea;
  let lo = 0;
  let hi = cumAreas.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (cumAreas[mid] < target) lo = mid + 1;
    else hi = mid;
  }
  const tri = tris[lo];
  let r1 = Math.sqrt(rand());
  const r2 = rand();
  const u = 1 - r1;
  const v = r1 * (1 - r2);
  const w = r1 * r2;
  return {
    pos: [
      tri.a[0] * u + tri.b[0] * v + tri.c[0] * w,
      tri.a[1] * u + tri.b[1] * v + tri.c[1] * w,
      tri.a[2] * u + tri.b[2] * v + tri.c[2] * w,
    ],
    normal: [tri.normal[0], tri.normal[1], tri.normal[2]],
  };
}

/** Isolates a sub-mesh containing only faces in the matching FaceGroup (or returns full mesh if unset/unmatched). */
export function isolateMeshByFaceGroup(
  mesh: MeshData,
  faceGroups: FaceGroup[] | undefined,
  faceGroupId?: string,
  faceGroupName?: string
): MeshData {
  if (!faceGroups?.length || (!faceGroupId && !faceGroupName)) return mesh;
  const lowerName = faceGroupName?.trim().toLowerCase();
  const group =
    (faceGroupId ? faceGroups.find((g) => g.id === faceGroupId) : undefined) ??
    (lowerName ? faceGroups.find((g) => g.name.trim().toLowerCase() === lowerName) : undefined);
  if (!group || group.faceIds.length === 0) return mesh;

  const allowed = new Set<number>(group.faceIds);
  const faces = mesh.faces.filter((f) => allowed.has(f.id));
  if (faces.length === 0) return mesh;

  const usedVerts = new Set<number>();
  for (const f of faces) {
    for (const vid of f.vertIds) usedVerts.add(vid);
  }
  const vertices = mesh.vertices.filter((v) => usedVerts.has(v.id));
  return {
    vertices,
    faces,
    nextVertId: mesh.nextVertId,
    nextFaceId: mesh.nextFaceId,
  };
}

function fitSurfaceTangentHandles(
  pts: CurvePoint[],
  tris: SurfaceTri[],
  surfaceOffset: number
): CurvePoint[] {
  const n = pts.length;
  if (n < 2) return pts;
  const fitted = pts.map((pt, i) => {
    const prev = pts[Math.max(0, i - 1)];
    const next = pts[Math.min(n - 1, i + 1)];
    const nrm: Vec3 = pt.normal ? norm3(pt.normal) : [0, 1, 0];
    const chord = projectToTangent(sub3(next.pos, prev.pos), nrm);
    const chordLen = len3(chord);
    const tang: Vec3 = chordLen > 1e-5 ? scale3(chord, 1 / chordLen) : [1, 0, 0];
    const lenPrev = i > 0 ? len3(sub3(pt.pos, prev.pos)) : len3(sub3(next.pos, pt.pos));
    const lenNext = i < n - 1 ? len3(sub3(next.pos, pt.pos)) : lenPrev;
    const hInLen = Math.min(lenPrev, lenNext) * 0.3;
    const hOutLen = Math.min(lenPrev, lenNext) * 0.3;
    return {
      ...pt,
      normal: nrm,
      handleIn: i === 0 ? ([0, 0, 0] as Vec3) : scale3(tang, -hInLen),
      handleOut: i === n - 1 ? ([0, 0, 0] as Vec3) : scale3(tang, hOutLen),
      handleBroken: false,
    };
  });

  // Gently push handles outward if a cubic Bezier segment midpoint dips beneath the surface
  if (tris.length > 0) {
    for (let i = 0; i < n - 1; i++) {
      const a = fitted[i];
      const b = fitted[i + 1];
      const c1 = add3(a.pos, a.handleOut ?? [0, 0, 0]);
      const c2 = add3(b.pos, b.handleIn ?? [0, 0, 0]);
      const mid = cubicBezier(a.pos, c1, c2, b.pos, 0.5);
      const hit = findClosestSurfaceHit(tris, mid);
      const signed = dot3(sub3(mid, hit.pos), hit.normal);
      if (signed < surfaceOffset * 0.75) {
        const push = (surfaceOffset - signed) * 1.1;
        const delta = scale3(hit.normal, push);
        if (a.handleOut) a.handleOut = add3(a.handleOut, delta);
        if (b.handleIn) b.handleIn = add3(b.handleIn, delta);
      }
    }
  }
  return fitted;
}

/**
 * Generates a single cubic Bezier parting curve spanning random start and end points
 * sampled across the input mesh surface (typically an isolated Face Group).
 */
export function buildRandomBezierSurfacePath(
  surfaceMesh: MeshData,
  seed: number,
  segments = 5,
  surfaceOffset = 0.015,
  reach = 0.85,
  jitter = 0.3
): CurveData {
  const tris = buildSurfaceTriangles(surfaceMesh);
  if (tris.length === 0) {
    return ensureExplicitBezierCurve({
      type: 'bezier',
      points: [
        { id: makeCurvePointId(), pos: [-0.4, 0, 0], normal: [0, 1, 0], radius: 1, tilt: 0 },
        { id: makeCurvePointId(), pos: [0.4, 0, 0], normal: [0, 1, 0], radius: 1, tilt: 0 },
      ],
      cyclic: false,
      resolution: 10,
      surfaceOffset,
      geometry: createDefaultCurveGeometry(),
    });
  }

  let minX = Infinity, maxX = -Infinity;
  let minY = Infinity, maxY = -Infinity;
  let minZ = Infinity, maxZ = -Infinity;
  const cumAreas: number[] = [];
  let totalArea = 0;
  for (const t of tris) {
    totalArea += t.area;
    cumAreas.push(totalArea);
    for (const v of [t.a, t.b, t.c]) {
      if (v[0] < minX) minX = v[0];
      if (v[0] > maxX) maxX = v[0];
      if (v[1] < minY) minY = v[1];
      if (v[1] > maxY) maxY = v[1];
      if (v[2] < minZ) minZ = v[2];
      if (v[2] > maxZ) maxZ = v[2];
    }
  }
  const bboxDiag = Math.max(1e-4, Math.hypot(maxX - minX, maxY - minY, maxZ - minZ));
  const targetMinDist = bboxDiag * Math.max(0.2, Math.min(0.85, reach * 0.55));
  const rand = mulberry32((Math.floor(seed) || 1042) * 2654435761);

  const startHit = pickRandomPointOnTris(tris, cumAreas, totalArea, rand);
  let endHit = pickRandomPointOnTris(tris, cumAreas, totalArea, rand);
  let bestDistSq = distSq3(startHit.pos, endHit.pos);
  for (let attempt = 0; attempt < 18; attempt++) {
    const cand = pickRandomPointOnTris(tris, cumAreas, totalArea, rand);
    const d2 = distSq3(startHit.pos, cand.pos);
    if (d2 > bestDistSq) {
      bestDistSq = d2;
      endHit = cand;
    }
    if (Math.sqrt(d2) >= targetMinDist) {
      endHit = cand;
      bestDistSq = d2;
      break;
    }
  }

  // Pull end slightly toward target reach if it wandered across the full bbox
  const segCount = Math.max(2, Math.min(16, Math.round(segments)));
  const chord = sub3(endHit.pos, startHit.pos);
  const avgNormal = norm3(add3(startHit.normal, endHit.normal));
  const sideAxis = norm3(cross3(chord, avgNormal));
  const bowAmp = len3(chord) * Math.max(0, Math.min(1, jitter)) * 0.45 * (rand() < 0.5 ? -1 : 1);

  const rawPts: CurvePoint[] = [];
  for (let i = 0; i < segCount; i++) {
    const t = segCount > 1 ? i / (segCount - 1) : 0;
    const base: Vec3 = [
      startHit.pos[0] + chord[0] * t,
      startHit.pos[1] + chord[1] * t,
      startHit.pos[2] + chord[2] * t,
    ];
    const bow = Math.sin(t * Math.PI) * bowAmp;
    const bowed = add3(base, scale3(sideAxis, bow));
    const hit = findClosestSurfaceHit(tris, bowed);
    rawPts.push({
      id: makeCurvePointId(),
      pos: add3(hit.pos, scale3(hit.normal, surfaceOffset)),
      normal: hit.normal,
      radius: 1,
      tilt: 0,
    });
  }

  return ensureExplicitBezierCurve({
    type: 'bezier',
    points: fitSurfaceTangentHandles(rawPts, tris, surfaceOffset),
    cyclic: false,
    resolution: 10,
    surfaceOffset,
    geometry: createDefaultCurveGeometry(),
  });
}

/**
 * Spawns one cubic Bezier curve starting at each input ScatterPoint and flowing along `direction`
 * (default gravity [0, -1, 0]) with optional organic variation.
 */
export function spawnBezierCurvesFromPoints(
  points: ScatterPoint[],
  direction: Vec3 = [0, -1, 0],
  length = 0.9,
  segments = 6,
  jitter = 0.25,
  seed = 1042
): CurveData[] {
  const dirLen = len3(direction);
  const baseDir: Vec3 = dirLen > 1e-5 ? scale3(direction, 1 / dirLen) : [0, -1, 0];
  const segCount = Math.max(2, Math.min(20, Math.round(segments)));
  const lenBase = Math.max(0.05, length);
  const jit = Math.max(0, Math.min(1, jitter));
  const curves: CurveData[] = [];

  for (let i = 0; i < points.length; i++) {
    const pt = points[i];
    const rand = mulberry32((Math.floor(seed) || 1042) + i * 7919 + 31);
    const strandLen = lenBase * (1 + (rand() - 0.5) * jit * 0.35);
    const stepLen = strandLen / (segCount - 1);

    // Slight perpendicular fan along parting tangent so strands starting on the crown part naturally
    let sideHint: Vec3 = [0, 0, 0];
    if (pt.dir && pt.normal) {
      const side = norm3(cross3(pt.dir, pt.normal));
      const sign = i % 2 === 0 ? 1 : -1;
      sideHint = scale3(side, sign * (0.14 + jit * 0.16));
    } else if (jit > 0.01) {
      const fallbackAxis: Vec3 = Math.abs(baseDir[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0];
      const ortho = norm3(cross3(baseDir, fallbackAxis));
      sideHint = scale3(ortho, (rand() - 0.5) * jit * 0.2);
    }

    const pts: CurvePoint[] = [];
    let cur: Vec3 = [pt.pos[0], pt.pos[1], pt.pos[2]];
    for (let s = 0; s < segCount; s++) {
      const t = s / (segCount - 1);
      if (s === 0) {
        pts.push({
          id: makeCurvePointId(),
          pos: [cur[0], cur[1], cur[2]],
          ...(pt.normal ? { normal: [pt.normal[0], pt.normal[1], pt.normal[2]] as Vec3 } : {}),
          radius: 1,
          tilt: 0,
        });
      } else {
        const sway = scale3(sideHint, 1 - t * 0.85);
        const stepDir = norm3(add3(baseDir, sway));
        cur = add3(cur, scale3(stepDir, stepLen));
        pts.push({
          id: makeCurvePointId(),
          pos: [cur[0], cur[1], cur[2]],
          ...(pt.normal ? { normal: [pt.normal[0], pt.normal[1], pt.normal[2]] as Vec3 } : {}),
          radius: 1,
          tilt: 0,
        });
      }
    }

    curves.push(
      ensureExplicitBezierCurve({
        type: 'bezier',
        points: pts,
        cyclic: false,
        resolution: 8,
        surfaceOffset: 0.015,
        geometry: createDefaultCurveGeometry(),
      })
    );
  }

  return curves;
}

/**
 * Projects and drapes cubic Bezier curves along the closest surface triangles of `targetMesh`.
 * Uses tangent-plane marching per step so gravity curves starting near the top of a sphere
 * cascade smoothly over the head instead of collapsing at the crown pole.
 */
export function shrinkwrapBezierCurvesToMesh(
  curves: CurveData[],
  targetMesh: MeshData,
  surfaceOffset = 0.018
): CurveData[] {
  const tris = buildSurfaceTriangles(targetMesh);
  if (tris.length === 0 || curves.length === 0) return curves.map(cloneCurveData);

  return curves.map((curve) => {
    const srcPts = curve.points;
    if (srcPts.length === 0) return cloneCurveData(curve);

    const snapped: CurvePoint[] = [];
    const hit0 = findClosestSurfaceHit(tris, srcPts[0].pos);
    let prevPos = add3(hit0.pos, scale3(hit0.normal, surfaceOffset));
    let prevNormal = hit0.normal;
    snapped.push({
      ...srcPts[0],
      pos: prevPos,
      normal: prevNormal,
    });

    let lastTangent: Vec3 = [0, -1, 0];
    for (let i = 1; i < srcPts.length; i++) {
      const origStep = sub3(srcPts[i].pos, srcPts[i - 1].pos);
      const stepLen = Math.max(0.01, len3(origStep));
      let tangent = projectToTangent(origStep, prevNormal);
      if (len3(tangent) < stepLen * 0.12) {
        // Near a pole where origStep aligns with surface normal: keep outward/previous flow
        const fallback = srcPts[i].normal
          ? projectToTangent(srcPts[i].normal!, prevNormal)
          : lastTangent;
        tangent = len3(fallback) > 1e-4 ? fallback : projectToTangent([0, 0, 1], prevNormal);
        if (len3(tangent) < 1e-4) tangent = projectToTangent([1, 0, 0], prevNormal);
      }
      const tangDir = norm3(tangent);
      lastTangent = tangDir;
      const candidate = add3(prevPos, scale3(tangDir, stepLen));
      const hit = findClosestSurfaceHit(tris, candidate);
      const nextPos = add3(hit.pos, scale3(hit.normal, surfaceOffset));
      snapped.push({
        ...srcPts[i],
        pos: nextPos,
        normal: hit.normal,
      });
      prevPos = nextPos;
      prevNormal = hit.normal;
    }

    return ensureExplicitBezierCurve({
      ...curve,
      type: 'bezier',
      surfaceOffset,
      points: fitSurfaceTangentHandles(snapped, tris, surfaceOffset),
    });
  });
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
        tips.push({ pos: endPos, scale: 1.0, sun: endSun, droop: isWillow, dir: d });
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
            dir: d,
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
        dir: [0, 1, 0],
      });
    }
  }

  const result = { mesh: mb.build(), tips };
  if (!radSegsOverride) bundle.cachedBuild = result;
  return result;
}

// ---------- Graph Evaluator ----------

export interface GeometryEvalContext {
  faceGroups?: FaceGroup[];
}

export interface PreviewCurveEntry {
  nodeId: string;
  label: string;
  color: string;
  showPoints: boolean;
  showHandles: boolean;
  onTop: boolean;
  curves: CurveData[];
}

export interface GeometryEvalResult {
  primary: MeshData;
  secondary: MeshData;
  previewCurves: PreviewCurveEntry[];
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
  baseMesh?: MeshData,
  context?: GeometryEvalContext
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

    const getPivot = (inSocket: string): PivotSpec | undefined => {
      const v = getInput(inSocket);
      if (v?.kind !== 'vector') return undefined;
      if (v.pivot) return v.pivot;
      return {
        u: clamp01(v.value[0]),
        v: clamp01(v.value[1]),
        axisAngleDeg: v.value[2] ?? 0,
        tiltDeg: 0,
        alignToNormal: true,
        lockOrigin: true,
      };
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
      case 'selectFaceGroup': {
        const srcGeo = getGeo('geometry');
        result = {
          kind: 'geometry',
          value: isolateMeshByFaceGroup(
            srcGeo,
            context?.faceGroups,
            node.faceGroupId,
            node.faceGroupName
          ),
        };
        break;
      }
      case 'curveSurfacePath': {
        const surface = getGeo('geometry');
        const seed = getNum('seed', node.seed ?? 1042);
        const pathCurve = buildRandomBezierSurfacePath(
          surface,
          seed,
          node.segments ?? 5,
          node.surfaceOffset ?? 0.015,
          node.reach ?? 0.85,
          node.jitter ?? 0.3
        );
        result = {
          kind: 'curve',
          value: {
            spine: makeEmptySpine(),
            roots: null,
            branches: null,
            curves: [pathCurve],
          },
        };
        break;
      }
      case 'curveSpawnFromPoints': {
        const pts = getPts('points');
        const seed = getNum('seed', node.seed ?? 1042);
        const curves = spawnBezierCurvesFromPoints(
          pts,
          node.direction ?? [0, -1, 0],
          node.height ?? 0.9,
          node.segments ?? 6,
          node.jitter ?? 0.25,
          seed
        );
        result = {
          kind: 'curve',
          value: {
            spine: makeEmptySpine(),
            roots: null,
            branches: null,
            curves,
          },
        };
        break;
      }
      case 'shrinkwrapCurve': {
        const src = getCurve('curve');
        const target = getGeo('geometry');
        if (!src) {
          result = undefined;
          break;
        }
        const next = cloneBundle(src);
        if (next.curves?.length) {
          next.curves = shrinkwrapBezierCurvesToMesh(
            next.curves,
            target,
            node.surfaceOffset ?? 0.018
          );
        }
        result = { kind: 'curve', value: next };
        break;
      }
      case 'curvePreview': {
        const src = getCurve('curve');
        result = src ? { kind: 'curve', value: src } : undefined;
        break;
      }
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
      case 'curveDisplace': {
        const src = getCurve('curve');
        if (!src) {
          result = undefined;
          break;
        }
        const next = cloneBundle(src);
        const flareScale = getNum('radius', node.rootFlare ?? next.spine.rootFlare);
        const sag = getNum('bend', node.droop ?? 0);
        const n = next.spine.points.length;
        for (let i = 0; i < n; i++) {
          const t = n > 1 ? i / (n - 1) : 0;
          const flare = t < 0.25 ? Math.pow(1 - t / 0.25, 2) * flareScale * next.spine.baseRadius : 0;
          next.spine.radii[i] = Math.max(0.015, next.spine.radii[i] + flare * 0.25);
          if (Math.abs(sag) > 1e-4) {
            next.spine.points[i][1] += Math.sin(t * Math.PI) * sag * 0.28;
          }
        }
        result = { kind: 'curve', value: next };
        break;
      }
      case 'radialScatter': {
        const src = getCurve('curve');
        const count = Math.max(2, Math.min(24, Math.round(getNum('count', node.count ?? 5))));
        const radius = Math.max(0.05, getNum('radius', node.reach ?? 1.8));
        const jitter = Math.max(0, Math.min(1, node.jitter ?? 0.35));
        const seed = getNum('seed', node.seed ?? 1042);
        const rand = mulberry32(Math.floor(seed) || 1042);
        const center = src?.spine.points[0] ?? ([0, node.height ?? 0, 0] as Vec3);
        const pts: ScatterPoint[] = [];
        for (let i = 0; i < count; i++) {
          const ang = (i / count) * Math.PI * 2 + (rand() - 0.5) * jitter;
          const r = radius * (1 + (rand() - 0.5) * jitter * 0.3);
          pts.push({
            pos: [center[0] + Math.cos(ang) * r, center[1], center[2] + Math.sin(ang) * r],
            scale: 1,
            sun: 0.6,
          });
        }
        result = { kind: 'points', value: pts };
        break;
      }
      case 'distributeOnMesh': {
        const mesh = getGeo('geometry');
        const mode = node.distributeMode ?? 'faces';
        const method = node.distributeMethod ?? 'random';
        const count = getNum('count', node.count ?? 32);
        const density = getNum('density', node.density ?? 1.0);
        const seed = getNum('seed', node.seed ?? 1042);
        const minDistance = node.minDistance ?? 0.25;
        const normalOffset = node.normalOffset ?? 0;
        result = {
          kind: 'points',
          value: distributePointsOnMesh(
            mesh,
            mode,
            method,
            count,
            density,
            minDistance,
            normalOffset,
            seed
          ),
        };
        break;
      }
      case 'repeatSplit': {
        const src = getCurve('curve');
        if (!src) {
          result = socketId === 'points' ? { kind: 'points', value: [] } : undefined;
          break;
        }
        const bundleKey = `${nodeId}:__split_bundle`;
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
            seed: getNum('seed', node.seed ?? 1042),
          };
          cache.set(bundleKey, { kind: 'curve', value: bundle });
        }
        if (socketId === 'points') {
          result = { kind: 'points', value: realizeCurveBundle(bundle).tips };
        } else {
          result = { kind: 'curve', value: bundle };
        }
        break;
      }
      case 'meshPrimitive': {
        const shape = node.primitiveShape ?? 'icosphere';
        const size = Math.max(0.05, getNum('radius', node.size ?? 0.65));
        const height = Math.max(0.08, getNum('height', node.height ?? 0.85));
        const seed = getNum('seed', node.seed ?? 1042);
        result = {
          kind: 'geometry',
          value: buildMeshPrimitive(
            shape,
            size,
            height,
            node.radialSegments ?? 8,
            node.noise ?? 0.18,
            seed
          ),
        };
        break;
      }
      case 'instanceOnPoints': {
        const pts = getPts('points');
        const proto = getGeo('geometry');
        const pivot = getPivot('pivot');
        const scaleFactor = Math.max(0.05, getNum('size', node.size ?? 1.0));
        const density = Math.max(0.1, Math.min(2.5, getNum('density', node.density ?? 1.0)));
        const seed = getNum('seed', node.seed ?? 1042);
        if (socketId === 'points') {
          result = { kind: 'points', value: pts };
        } else {
          result = {
            kind: 'geometry',
            value: instanceMeshAtPoints(
              proto,
              pts,
              scaleFactor,
              density,
              node.jitter ?? 0.45,
              seed,
              pivot,
              Boolean(node.alignToNormal)
            ),
          };
        }
        break;
      }
      case 'rootButtress': {
        const src = getCurve('curve');
        if (!src) {
          result = undefined;
          break;
        }
        const cScatter = findChildNode(node, 'radialScatter');
        const cDisp = findChildNode(node, 'curveDisplace');
        const next = cloneBundle(src);
        next.roots = {
          count: Math.max(2, Math.min(10, Math.round(cScatter?.count ?? node.count ?? 5))),
          flare: Math.max(0, getNum('flare', cDisp?.rootFlare ?? node.rootFlare ?? next.spine.rootFlare)),
          reach: Math.max(0.8, cScatter?.reach ?? node.reach ?? 1.8),
          sides: Math.max(4, Math.min(8, Math.round(cDisp?.radialSegments ?? node.radialSegments ?? 5))),
          joinMode: (cDisp?.joinMode ?? node.joinMode) === 'welded' ? 'welded' : 'separate',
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
        const cSplit = findChildNode(node, 'repeatSplit');
        const cDisp = findChildNode(node, 'curveDisplace');
        const cTips = findChildNode(node, 'curveToPoints');
        // Cache key per node so both 'curve' and 'points' outputs share the same CurveBundle & _cachedBuild
        const bundleKey = `${nodeId}:__bundle`;
        let bundle = (cache.get(bundleKey) as { kind: 'curve'; value: CurveBundle } | undefined)?.value;
        if (!bundle) {
          bundle = cloneBundle(src);
          bundle.branches = {
            levels: Math.max(0, Math.min(3, Math.round(cSplit?.levels ?? node.levels ?? 2))),
            count: Math.max(2, Math.min(8, Math.round(getNum('count', cSplit?.count ?? node.count ?? 5)))),
            spreadDeg: Math.max(10, Math.min(90, cSplit?.spreadDeg ?? node.spreadDeg ?? 52)),
            upward: cSplit?.upward ?? node.upward ?? 0.55,
            droop: cDisp?.droop ?? cSplit?.droop ?? node.droop ?? 0.1,
            lengthRatio: Math.max(0.3, Math.min(0.95, cSplit?.lengthRatio ?? node.lengthRatio ?? 0.64)),
            radiusRatio: Math.max(0.3, Math.min(0.95, cSplit?.radiusRatio ?? node.radiusRatio ?? 0.68)),
            radialSegments: Math.max(5, Math.min(10, Math.round(cDisp?.radialSegments ?? cSplit?.radialSegments ?? node.radialSegments ?? 7))),
            joinMode: (cDisp?.joinMode ?? cSplit?.joinMode ?? node.joinMode) === 'welded' ? 'welded' : 'separate',
            fullHeight: Math.max(1, node.height ?? bundle.spine.height / 0.72),
            density: Math.max(0.2, Math.min(2.5, node.density ?? 1.0)),
            leafSize: Math.max(0.15, Math.min(2.0, node.size ?? 0.68)),
            includeTip: (cTips?.includeTip ?? cSplit?.includeTip ?? node.includeTip) !== false,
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
        if (src.curves?.length) {
          let merged = createEmptyMesh();
          const profile = node.curveProfile ?? 'flat';
          const depth = Math.max(0.004, node.curveDepth ?? 0.025);
          const extrude = Math.max(0, node.curveExtrude ?? 0.075);
          const bevelRes = Math.max(3, Math.min(16, Math.round(node.radialSegments ?? 6)));
          const taperStart = Math.max(0.02, Math.min(1, node.curveTaperStart ?? 0.72));
          const taperEnd = Math.max(0.02, Math.min(1, node.curveTaper ?? 0.08));
          const resolution = Math.max(2, Math.min(32, Math.round(node.curveResolution ?? 8)));
          const fillCaps = node.capBottom !== false;
          for (const rawCurve of src.curves) {
            if (rawCurve.points.length < 2) continue;
            const prepared: CurveData = {
              ...rawCurve,
              resolution,
              geometry: {
                enabled: true,
                profile,
                depth,
                extrude,
                bevelResolution: bevelRes,
                fillCaps,
                taperStart,
                taperEnd,
              },
            };
            merged = mergeMeshData(merged, generateCurveMesh(prepared));
          }
          result = { kind: 'geometry', value: merged };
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
        const cSample = findChildNode(node, 'curveToPoints');
        const cPrim = findChildNode(node, 'meshPrimitive');
        const cInst = findChildNode(node, 'instanceOnPoints');
        const tiers = Math.max(3, Math.min(12, Math.round(getNum('tiers', cSample?.count ?? node.count ?? 7))));
        const size = Math.max(0.15, getNum('size', cInst?.size ?? cPrim?.size ?? node.size ?? 0.58));
        const density = Math.max(0.2, getNum('density', cInst?.density ?? node.density ?? 1.15));
        const seed = getNum('seed', node.seed ?? 1042);
        const startT = clamp01(cSample?.startT ?? node.startT ?? 0.28);
        const endT = clamp01(cSample?.endT ?? node.endT ?? 0.94);
        const fullH = Math.max(1, cPrim?.height ?? node.height ?? src.spine.height / 0.96);
        const segs = Math.max(6, Math.round(cPrim?.radialSegments ?? node.radialSegments ?? 12));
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
              tierRadius * (cPrim?.noise ?? 0.22),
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
        if (src.curves?.length) {
          const curve = src.curves[0];
          const samples = sampleCurve(curve);
          const totalLen = getCurveTotalLength(samples);
          const count = Math.max(1, Math.min(24, Math.round(getNum('count', node.count ?? 9))));
          const startT = clamp01(node.startT ?? 0);
          const endT = clamp01(node.endT ?? 1);
          const loT = Math.min(startT, endT);
          const hiT = Math.max(startT, endT);
          const pts: ScatterPoint[] = [];
          for (let i = 0; i < count; i++) {
            const frac = count > 1 ? i / (count - 1) : 0.5;
            const t = loT + frac * (hiT - loT);
            const s = evaluateCurveAtDistance(samples, t * totalLen, Boolean(curve.cyclic));
            pts.push({
              pos: [s.pos[0], s.pos[1], s.pos[2]],
              scale: 1,
              sun: 0.75,
              dir: [s.tangent[0], s.tangent[1], s.tangent[2]],
              normal: [s.normal[0], s.normal[1], s.normal[2]],
            });
          }
          result = { kind: 'points', value: pts };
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
        const pivot = getPivot('pivot');
        const cPrim = findChildNode(node, 'meshPrimitive');
        const cInst = findChildNode(node, 'instanceOnPoints');
        const leafSize = Math.max(0.12, getNum('size', cInst?.size ?? node.size ?? 0.68));
        const leafDensity = Math.max(0.2, Math.min(2.5, getNum('density', cInst?.density ?? node.density ?? 1.0)));
        const seed = getNum('seed', node.seed ?? 1042);

        // When a Set Pivot & Axis node is wired in, lock leaf stems strictly at the picked UV point!
        if (pivot) {
          const mb = createMeshBuilder();
          const rand = mulberry32((Math.floor(seed) || 1042) + 5501);
          const cardsPerTip = Math.max(1, Math.min(6, Math.round(leafDensity * 3)));
          for (const tip of pts) {
            const baseR = leafSize * tip.scale;
            addPivotedLeafCards(mb, tip, baseR, pivot, rand, cardsPerTip);
          }
          result = { kind: 'geometry', value: mb.build() };
          break;
        }

        const childShape = cPrim?.primitiveShape;
        const useCustomPrim =
          childShape === 'cube' || childShape === 'cylinder' || childShape === 'coneSkirt';
        if (useCustomPrim) {
          const proto = buildMeshPrimitive(
            childShape,
            leafSize * 0.8,
            cPrim?.height ?? leafSize,
            cPrim?.radialSegments ?? 8,
            cPrim?.noise ?? 0.15,
            seed
          );
          result = {
            kind: 'geometry',
            value: instanceMeshAtPoints(
              proto,
              pts,
              1,
              Math.min(1, leafDensity * 0.9),
              cInst?.jitter ?? 0.45,
              seed
            ),
          };
          break;
        }
        const useCards =
          childShape === 'planeCard' || (!childShape && node.leafStyle === 'cards');
        const mb = createMeshBuilder();
        const rand = mulberry32((Math.floor(seed) || 1042) + 5501);
        const puffMult = Math.max(1, Math.min(3, Math.round(leafDensity * 1.45)));

        for (const tip of pts) {
          const baseR = leafSize * tip.scale;
          const droop = Boolean(tip.droop || cInst?.droopCards || node.droopCards);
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
              Math.min(10, Math.max(4, Math.round(cPrim?.radialSegments ?? 6))),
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
                Math.min(10, Math.max(4, Math.round(cPrim?.radialSegments ?? 6))),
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
      case 'setPivot': {
        const pivotSpec: PivotSpec = {
          u: clamp01(node.pivotU ?? 0.5),
          v: clamp01(node.pivotV ?? 0.08),
          axisAngleDeg: node.axisAngleDeg ?? 0,
          tiltDeg: node.tiltDeg ?? 25,
          alignToNormal: node.alignToNormal !== false,
          lockOrigin: node.lockPivotOrigin !== false,
        };
        if (socketId === 'pivot') {
          result = {
            kind: 'vector',
            value: [pivotSpec.u, pivotSpec.v, pivotSpec.axisAngleDeg],
            pivot: pivotSpec,
          };
        } else {
          const src = getGeo('geometry');
          result = {
            kind: 'geometry',
            value: applyUvPivotToMesh(src, pivotSpec),
          };
        }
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

  // Collect debug Curve Viewer overlays even when wired as standalone side branches.
  const previewCurves: PreviewCurveEntry[] = [];
  for (const node of nodes) {
    if (node.type !== 'curvePreview' || node.previewEnabled === false) continue;
    const link = incoming.get(`${node.id}:curve`);
    if (!link) continue;
    const v = evalSocket(link.fromNodeId, link.fromSocket);
    if (v?.kind !== 'curve') continue;
    let curves: CurveData[] = [];
    if (v.value.curves?.length) {
      curves = v.value.curves;
    } else if (v.value.spine.points.length >= 2) {
      curves = [
        {
          type: 'poly',
          points: v.value.spine.points.map((pos) => ({
            id: makeCurvePointId(),
            pos: [pos[0], pos[1], pos[2]] as Vec3,
            radius: 1,
            tilt: 0,
          })),
          cyclic: false,
          resolution: 4,
          surfaceOffset: 0,
          geometry: createDefaultCurveGeometry(),
        },
      ];
    }
    if (curves.length === 0) continue;
    previewCurves.push({
      nodeId: node.id,
      label: node.name,
      color: node.previewColor || '#22d3ee',
      showPoints: node.showPreviewPoints !== false,
      showHandles: Boolean(node.showPreviewHandles),
      onTop: node.previewOnTop !== false,
      curves,
    });
  }

  const t1 = typeof performance !== 'undefined' ? performance.now() : Date.now();
  return {
    primary,
    secondary,
    previewCurves,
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
    nodes: nodes.map((node) => {
      const child = createChildGraphForParentedNode(node);
      return child ? { ...node, childNodes: child.nodes, childLinks: child.links } : node;
    }),
    links,
    sourceAddonId: TREE_ADDON_ID,
    label: `Tree · ${p.species}`,
  };
}

export function createAnimeHairGeometryNodeGraph(options?: {
  seed?: number;
  faceGroupId?: string;
  faceGroupName?: string;
  strandCount?: number;
  strandLength?: number;
}): GeometryNodeGraphData {
  const seed = options?.seed ?? 1042;
  const strandCount = Math.max(8, Math.min(10, Math.round(options?.strandCount ?? 9)));
  const strandLength = options?.strandLength ?? 0.95;

  const nodes: GeometryNode[] = [
    {
      id: 'hair-base',
      type: 'geometryInput',
      name: 'Base Geometry (Kepala)',
    },
    {
      id: 'hair-face-group',
      type: 'selectFaceGroup',
      name: 'Select Face Group (Area Rambut)',
      faceGroupId: options?.faceGroupId ?? '',
      faceGroupName: options?.faceGroupName ?? '',
    },
    {
      id: 'hair-parting',
      type: 'curveSurfacePath',
      name: 'Belahan Rambut (Bezier)',
      seed,
      segments: 5,
      surfaceOffset: 0.015,
      reach: 0.85,
      jitter: 0.3,
    },
    {
      id: 'hair-preview-parting',
      type: 'curvePreview',
      name: 'Viewer: Belahan (Cyan)',
      previewColor: '#22d3ee',
      showPreviewPoints: true,
      showPreviewHandles: true,
      previewEnabled: true,
      previewOnTop: true,
    },
    {
      id: 'hair-starts',
      type: 'curveToPoints',
      name: 'Curve to Points (Start Helai)',
      count: strandCount,
      startT: 0,
      endT: 1,
      radialOffset: 0,
      radialCount: 1,
      includeTip: false,
    },
    {
      id: 'hair-strands',
      type: 'curveSpawnFromPoints',
      name: 'Points to Curves (Gravity -Y)',
      direction: [0, -1, 0],
      height: strandLength,
      segments: 6,
      jitter: 0.25,
      seed,
    },
    {
      id: 'hair-shrinkwrap',
      type: 'shrinkwrapCurve',
      name: 'Shrinkwrap Curve (Surface)',
      surfaceOffset: 0.02,
    },
    {
      id: 'hair-preview-strands',
      type: 'curvePreview',
      name: 'Viewer: Helai (Kuning)',
      previewColor: '#facc15',
      showPreviewPoints: true,
      showPreviewHandles: false,
      previewEnabled: true,
      previewOnTop: true,
    },
    {
      id: 'hair-mesh',
      type: 'curveToMesh',
      name: 'Curve to Mesh (Helai Anime)',
      curveProfile: 'flat',
      curveDepth: 0.025,
      curveExtrude: 0.07,
      curveTaperStart: 0.72,
      curveTaper: 0.08,
      curveResolution: 8,
      radialSegments: 6,
      capBottom: true,
    },
    {
      id: 'hair-join',
      type: 'joinGeometry',
      name: 'Join Geometry (Kepala + Rambut)',
    },
    {
      id: 'hair-output',
      type: 'groupOutput',
      name: 'Group Output',
    },
  ];

  const links: GeometryLink[] = [
    { id: 'hl-fg', fromNodeId: 'hair-base', fromSocket: 'geometry', toNodeId: 'hair-face-group', toSocket: 'geometry' },
    { id: 'hl-pt', fromNodeId: 'hair-face-group', fromSocket: 'geometry', toNodeId: 'hair-parting', toSocket: 'geometry' },
    { id: 'hl-pv-pt', fromNodeId: 'hair-parting', fromSocket: 'curve', toNodeId: 'hair-preview-parting', toSocket: 'curve' },
    { id: 'hl-st', fromNodeId: 'hair-preview-parting', fromSocket: 'curve', toNodeId: 'hair-starts', toSocket: 'curve' },
    { id: 'hl-sp', fromNodeId: 'hair-starts', fromSocket: 'points', toNodeId: 'hair-strands', toSocket: 'points' },
    { id: 'hl-sw-c', fromNodeId: 'hair-strands', fromSocket: 'curve', toNodeId: 'hair-shrinkwrap', toSocket: 'curve' },
    { id: 'hl-sw-g', fromNodeId: 'hair-base', fromSocket: 'geometry', toNodeId: 'hair-shrinkwrap', toSocket: 'geometry' },
    { id: 'hl-pv-st', fromNodeId: 'hair-shrinkwrap', fromSocket: 'curve', toNodeId: 'hair-preview-strands', toSocket: 'curve' },
    { id: 'hl-cm', fromNodeId: 'hair-preview-strands', fromSocket: 'curve', toNodeId: 'hair-mesh', toSocket: 'curve' },
    { id: 'hl-jn-a', fromNodeId: 'hair-base', fromSocket: 'geometry', toNodeId: 'hair-join', toSocket: 'geometryA' },
    { id: 'hl-jn-b', fromNodeId: 'hair-mesh', fromSocket: 'geometry', toNodeId: 'hair-join', toSocket: 'geometryB' },
    { id: 'hl-out-p', fromNodeId: 'hair-join', fromSocket: 'geometry', toNodeId: 'hair-output', toSocket: 'geometry' },
    { id: 'hl-out-s', fromNodeId: 'hair-mesh', fromSocket: 'geometry', toNodeId: 'hair-output', toSocket: 'secondary' },
  ];

  return {
    nodes,
    links,
    label: 'Prosedural Anime Hair',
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
