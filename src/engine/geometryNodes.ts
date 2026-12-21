import {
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
  curveDisplace: [{ id: 'curve', label: 'Curve', kind: 'curve' }],
  repeatSplit: [
    { id: 'curve', label: 'Skeleton Curve', kind: 'curve' },
    { id: 'points', label: 'Split Tips', kind: 'points' },
  ],
  radialScatter: [{ id: 'points', label: 'Ring Points', kind: 'points' }],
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
  curveDisplace: [
    { id: 'curve', label: 'Curve', kind: 'curve' },
    { id: 'radius', label: 'Flare / Scale', kind: 'number' },
    { id: 'bend', label: 'Sag / Noise', kind: 'number' },
  ],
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
  meshPrimitive: [
    { id: 'radius', label: 'Radius', kind: 'number' },
    { id: 'height', label: 'Height', kind: 'number' },
    { id: 'seed', label: 'Seed', kind: 'number' },
  ],
  instanceOnPoints: [
    { id: 'points', label: 'Points', kind: 'points' },
    { id: 'geometry', label: 'Instance Mesh', kind: 'geometry' },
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
      { type: 'repeatSplit', label: 'Repeat Split (Branch)', description: 'Pecah & gandakan kurva rekursif umum' },
    ],
  },
  {
    title: 'Points',
    items: [
      { type: 'curveToPoints', label: 'Curve to Points', description: 'Sebar titik sepanjang kurva' },
      { type: 'radialScatter', label: 'Radial Ring Scatter', description: 'Sebar titik melingkar (akar, baut, kolom)' },
    ],
  },
  {
    title: 'Mesh',
    items: [
      { type: 'curveToMesh', label: 'Curve to Mesh', description: 'Sweep kurva jadi mesh silinder + UV cabang' },
      { type: 'meshPrimitive', label: 'Mesh Primitive', description: 'Icosphere, kartu UV, kerucut, silinder, kubus' },
      { type: 'instanceOnPoints', label: 'Instance on Points', description: 'Tempel & sebar mesh di setiap titik' },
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
  curveLine: 'border-cyan-400/55',
  curveBend: 'border-cyan-400/65',
  curveDisplace: 'border-sky-400/60',
  repeatSplit: 'border-orange-300/65',
  radialScatter: 'border-amber-300/65',
  meshPrimitive: 'border-fuchsia-400/60',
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

function instanceMeshAtPoints(
  proto: MeshData,
  pts: ScatterPoint[],
  scaleFactor: number,
  density: number,
  jitter: number,
  seed: number
): MeshData {
  if (!proto.vertices.length || !pts.length) return createEmptyMesh();
  const rand = mulberry32((Math.floor(seed) || 1042) + 4177);
  const keepProb = Math.min(1, Math.max(0.1, density));
  let acc = createEmptyMesh();
  for (const pt of pts) {
    if (keepProb < 0.999 && rand() > keepProb) continue;
    const s = Math.max(0.05, pt.scale * scaleFactor * (1 + (rand() - 0.5) * jitter * 0.45));
    const rotY = rand() * 360 * jitter;
    const rotX = pt.droop ? 32 : (rand() - 0.5) * 18 * jitter;
    const inst = transformMeshData(proto, pt.pos, [rotX, rotY, 0], [s, s, s]);
    acc = mergeMeshData(acc, inst);
  }
  return acc;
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
              seed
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
        const cPrim = findChildNode(node, 'meshPrimitive');
        const cInst = findChildNode(node, 'instanceOnPoints');
        const leafSize = Math.max(0.12, getNum('size', cInst?.size ?? node.size ?? 0.68));
        const leafDensity = Math.max(0.2, Math.min(2.5, getNum('density', cInst?.density ?? node.density ?? 1.0)));
        const seed = getNum('seed', node.seed ?? 1042);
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
    nodes: nodes.map((node) => {
      const child = createChildGraphForParentedNode(node);
      return child ? { ...node, childNodes: child.nodes, childLinks: child.links } : node;
    }),
    links,
    sourceAddonId: TREE_ADDON_ID,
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
