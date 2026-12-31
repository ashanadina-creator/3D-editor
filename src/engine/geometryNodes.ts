import {
  CurveData,
  CurvePoint,
  CurveType,
  FaceGroup,
  GeometryLink,
  GeometryNode,
  GeometryNodeGraphData,
  GeometryNodeType,
  GeometrySocketKind,
  MeshData,
  RepeatZoneItem,
  SceneObject,
  Vec3,
} from './types';
import { normalizeAddonId, TREE_ADDON_ID } from '../addons/registry';
import {
  createDefaultCurveData,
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
  boolean: 'bg-pink-400',
};

export function getDefaultRepeatItems(): RepeatZoneItem[] {
  return [
    { id: 'geometry', name: 'Geometry', kind: 'geometry' },
  ];
}

export function getRepeatZoneItems(node?: GeometryNode): RepeatZoneItem[] {
  if (!node || node.type !== 'repeatZone') return getDefaultRepeatItems();
  return Array.isArray(node.repeatItems) ? node.repeatItems : getDefaultRepeatItems();
}

export function findParentRepeatZone(
  rootNodes: GeometryNode[],
  childNodeId: string
): GeometryNode | undefined {
  for (const node of rootNodes) {
    if (!Array.isArray(node.childNodes)) continue;
    if (node.type === 'repeatZone' && node.childNodes.some((c) => c.id === childNodeId)) {
      return node;
    }
    const nested = findParentRepeatZone(node.childNodes, childNodeId);
    if (nested) return nested;
  }
  return undefined;
}

export function getCompareInputs(node: GeometryNode): GeometrySocketDef[] {
  const dt = node.compareDataType ?? 'float';
  const op = node.compareOp ?? 'greaterThan';
  if (dt === 'vector') {
    const mode = node.compareVectorMode ?? 'element';
    const sockets: GeometrySocketDef[] = [
      { id: 'vectorA', label: 'A', kind: 'vector' },
      { id: 'vectorB', label: 'B', kind: 'vector' },
    ];
    if (mode === 'dotProduct') {
      sockets.push({ id: 'c', label: 'C', kind: 'number' });
    } else if (mode === 'direction') {
      sockets.push({ id: 'angle', label: 'Angle', kind: 'number' });
    } else if (op === 'equal' || op === 'notEqual') {
      sockets.push({ id: 'epsilon', label: 'Epsilon', kind: 'number' });
    }
    return sockets;
  }
  const sockets: GeometrySocketDef[] = [
    { id: 'a', label: 'A', kind: 'number' },
    { id: 'b', label: 'B', kind: 'number' },
  ];
  if (dt === 'float' && (op === 'equal' || op === 'notEqual')) {
    sockets.push({ id: 'epsilon', label: 'Epsilon', kind: 'number' });
  }
  return sockets;
}

export function getSwitchInputs(node: GeometryNode): GeometrySocketDef[] {
  const dt: GeometrySocketKind = node.switchDataType ?? 'geometry';
  return [
    { id: 'switch', label: 'Switch', kind: 'boolean' },
    { id: 'false', label: 'False', kind: dt },
    { id: 'true', label: 'True', kind: dt },
  ];
}

export function getSwitchOutputs(node: GeometryNode): GeometrySocketDef[] {
  const dt: GeometrySocketKind = node.switchDataType ?? 'geometry';
  return [{ id: 'output', label: 'Output', kind: dt }];
}

export function getRandomValueInputs(node: GeometryNode): GeometrySocketDef[] {
  const dt = node.randomDataType ?? 'float';
  const base: GeometrySocketDef[] = [
    { id: 'id', label: 'ID', kind: 'number' },
    { id: 'seed', label: 'Seed', kind: 'number' },
  ];
  if (dt === 'boolean') {
    return [{ id: 'probability', label: 'Probability', kind: 'number' }, ...base];
  }
  if (dt === 'vector') {
    return [
      { id: 'minVec', label: 'Min', kind: 'vector' },
      { id: 'maxVec', label: 'Max', kind: 'vector' },
      ...base,
    ];
  }
  return [
    { id: 'min', label: 'Min', kind: 'number' },
    { id: 'max', label: 'Max', kind: 'number' },
    ...base,
  ];
}

export function getRandomValueOutputs(node: GeometryNode): GeometrySocketDef[] {
  const dt = node.randomDataType ?? 'float';
  const kind: GeometrySocketKind =
    dt === 'boolean' ? 'boolean' : dt === 'vector' ? 'vector' : 'number';
  return [{ id: 'value', label: 'Value', kind }];
}

export function getGeometryNodeInputs(
  node: GeometryNode,
  parentRepeatZone?: GeometryNode
): GeometrySocketDef[] {
  switch (node.type) {
    case 'compareNode':
      return getCompareInputs(node);
    case 'switchNode':
      return getSwitchInputs(node);
    case 'geoRandomValue':
      return getRandomValueInputs(node);
    case 'repeatZone':
      return [
        { id: 'iterations', label: 'Iterations', kind: 'number' },
        ...getRepeatZoneItems(node).map((item) => ({
          id: item.id,
          label: item.name,
          kind: item.kind,
        })),
      ];
    case 'repeatZoneInput':
      return [];
    case 'repeatZoneOutput': {
      const items = parentRepeatZone ? getRepeatZoneItems(parentRepeatZone) : getDefaultRepeatItems();
      return items.map((item) => ({
        id: item.id,
        label: item.name,
        kind: item.kind,
      }));
    }
    default:
      return GEOMETRY_NODE_INPUTS[node.type] ?? [];
  }
}

export function getGeometryNodeOutputs(
  node: GeometryNode,
  parentRepeatZone?: GeometryNode
): GeometrySocketDef[] {
  switch (node.type) {
    case 'switchNode':
      return getSwitchOutputs(node);
    case 'geoRandomValue':
      return getRandomValueOutputs(node);
    case 'repeatZone':
      return getRepeatZoneItems(node).map((item) => ({
        id: item.id,
        label: item.name,
        kind: item.kind,
      }));
    case 'repeatZoneInput': {
      const items = parentRepeatZone ? getRepeatZoneItems(parentRepeatZone) : getDefaultRepeatItems();
      return [
        { id: 'iteration', label: 'Iteration', kind: 'number' },
        { id: 'iterations', label: 'Iterations', kind: 'number' },
        ...items.map((item) => ({
          id: item.id,
          label: item.name,
          kind: item.kind,
        })),
      ];
    }
    case 'repeatZoneOutput':
      return [];
    default:
      return GEOMETRY_NODE_OUTPUTS[node.type] ?? [];
  }
}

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
  resolveCurveOverlap: [
    { id: 'curve', label: 'Curve', kind: 'curve' },
    { id: 'allCurves', label: 'All Curves', kind: 'curve' },
    { id: 'hasOverlap', label: 'Has Overlap', kind: 'boolean' },
    { id: 'overlapCount', label: 'Overlap Count', kind: 'number' },
  ],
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
  compareNode: [{ id: 'result', label: 'Result', kind: 'boolean' }],
  switchNode: [{ id: 'output', label: 'Output', kind: 'geometry' }],
  repeatZone: [{ id: 'geometry', label: 'Geometry', kind: 'geometry' }],
  repeatZoneInput: [
    { id: 'iteration', label: 'Iteration', kind: 'number' },
    { id: 'iterations', label: 'Iterations', kind: 'number' },
    { id: 'geometry', label: 'Geometry', kind: 'geometry' },
  ],
  repeatZoneOutput: [],
  geoSeed: [{ id: 'seed', label: 'Seed', kind: 'number' }],
  geoRandomValue: [{ id: 'value', label: 'Value', kind: 'number' }],
  wave1D: [
    { id: 'points', label: 'Wave Points', kind: 'points' },
    { id: 'value', label: 'End Value', kind: 'number' },
  ],
  getPointAtIndex: [
    { id: 'point', label: 'Point', kind: 'points' },
    { id: 'position', label: 'Position', kind: 'vector' },
    { id: 'normal', label: 'Normal', kind: 'vector' },
  ],
  surfaceEndPoint: [
    { id: 'endPoint', label: 'End Point', kind: 'points' },
    { id: 'position', label: 'Position', kind: 'vector' },
    { id: 'path', label: 'Guide Path', kind: 'points' },
  ],
  vectorArray: [{ id: 'points', label: 'Points', kind: 'points' }],
  curveFromVectors: [{ id: 'curve', label: 'Curve', kind: 'curve' }],
  duplicateFaces: [{ id: 'geometry', label: 'Geometry', kind: 'geometry' }],
  getCurveAtIndex: [
    { id: 'curve', label: 'Curve', kind: 'curve' },
    { id: 'count', label: 'Count', kind: 'number' },
  ],
  findNearestVertex: [
    { id: 'index', label: 'Index', kind: 'number' },
    { id: 'vertexId', label: 'Vertex ID', kind: 'number' },
    { id: 'position', label: 'Position', kind: 'vector' },
    { id: 'point', label: 'Point', kind: 'points' },
    { id: 'distance', label: 'Distance', kind: 'number' },
  ],
  slideVertex: [
    { id: 'geometry', label: 'Geometry', kind: 'geometry' },
    { id: 'movedPosition', label: 'Moved Pos', kind: 'vector' },
    { id: 'pushedCount', label: 'Pushed Count', kind: 'number' },
  ],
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
  resolveCurveOverlap: [
    { id: 'curve', label: 'Curve', kind: 'curve' },
    { id: 'existingCurves', label: 'Existing Curves', kind: 'curve' },
    { id: 'surface', label: 'Surface', kind: 'geometry' },
    { id: 'clearance', label: 'Clearance', kind: 'number' },
    { id: 'surfaceOffset', label: 'Surface Offset', kind: 'number' },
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
  transformGeometry: [
    { id: 'geometry', label: 'Geometry', kind: 'geometry' },
    { id: 'offsetY', label: 'Offset Y', kind: 'number' },
    { id: 'rotY', label: 'Rot Y°', kind: 'number' },
    { id: 'scale', label: 'Scale', kind: 'number' },
  ],
  setPivot: [{ id: 'geometry', label: 'Geometry', kind: 'geometry' }],
  geoMath: [
    { id: 'valueA', label: 'Value A', kind: 'number' },
    { id: 'valueB', label: 'Value B', kind: 'number' },
  ],
  compareNode: [
    { id: 'a', label: 'A', kind: 'number' },
    { id: 'b', label: 'B', kind: 'number' },
  ],
  switchNode: [
    { id: 'switch', label: 'Switch', kind: 'boolean' },
    { id: 'false', label: 'False', kind: 'geometry' },
    { id: 'true', label: 'True', kind: 'geometry' },
  ],
  repeatZone: [
    { id: 'iterations', label: 'Iterations', kind: 'number' },
    { id: 'geometry', label: 'Geometry', kind: 'geometry' },
  ],
  repeatZoneInput: [],
  repeatZoneOutput: [{ id: 'geometry', label: 'Geometry', kind: 'geometry' }],
  geoRandomValue: [
    { id: 'min', label: 'Min', kind: 'number' },
    { id: 'max', label: 'Max', kind: 'number' },
    { id: 'id', label: 'ID', kind: 'number' },
    { id: 'seed', label: 'Seed', kind: 'number' },
  ],
  wave1D: [
    { id: 'count', label: 'Count', kind: 'number' },
    { id: 'amplitude', label: 'Amplitude', kind: 'number' },
    { id: 'frequency', label: 'Frequency', kind: 'number' },
    { id: 'phase', label: 'Phase', kind: 'number' },
    { id: 'seed', label: 'Seed', kind: 'number' },
  ],
  getPointAtIndex: [
    { id: 'points', label: 'Points', kind: 'points' },
    { id: 'index', label: 'Index', kind: 'number' },
  ],
  surfaceEndPoint: [
    { id: 'startPoint', label: 'Start Point', kind: 'points' },
    { id: 'surface', label: 'Surface (FG)', kind: 'geometry' },
    { id: 'length', label: 'Length', kind: 'number' },
    { id: 'surfaceOffset', label: 'Offset', kind: 'number' },
    { id: 'seed', label: 'Seed', kind: 'number' },
  ],
  vectorArray: [
    { id: 'a', label: 'A (Start / Array)', kind: 'points' },
    { id: 'b', label: 'B (Wave / End)', kind: 'points' },
    { id: 'vector', label: 'Vector', kind: 'vector' },
  ],
  curveFromVectors: [
    { id: 'points', label: 'Points', kind: 'points' },
    { id: 'resolution', label: 'Resolution', kind: 'number' },
  ],
  duplicateFaces: [
    { id: 'geometry', label: 'Geometry', kind: 'geometry' },
    { id: 'scale', label: 'Scale Gap', kind: 'number' },
    { id: 'normalOffset', label: 'Normal Gap', kind: 'number' },
  ],
  getCurveAtIndex: [
    { id: 'curves', label: 'Curves', kind: 'curve' },
    { id: 'index', label: 'Index', kind: 'number' },
  ],
  findNearestVertex: [
    { id: 'geometry', label: 'Geometry', kind: 'geometry' },
    { id: 'position', label: 'Position', kind: 'vector' },
    { id: 'point', label: 'Point', kind: 'points' },
    { id: 'excludePoints', label: 'Exclude', kind: 'points' },
  ],
  slideVertex: [
    { id: 'geometry', label: 'Geometry', kind: 'geometry' },
    { id: 'vertexIndex', label: 'Vertex Index', kind: 'number' },
    { id: 'target', label: 'Target', kind: 'vector' },
    { id: 'point', label: 'Target Point', kind: 'points' },
    { id: 'factor', label: 'Factor', kind: 'number' },
    { id: 'minGap', label: 'Min Gap', kind: 'number' },
    { id: 'surface', label: 'Surface', kind: 'geometry' },
    { id: 'surfaceOffset', label: 'Surface Offset', kind: 'number' },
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
      { type: 'geoSeed', label: 'Seed', description: 'Sumber integer seed terpusat untuk semua node acak' },
      { type: 'geometryInput', label: 'Base Geometry', description: 'Mesh dasar objek saat ini' },
    ],
  },
  {
    title: 'Curve',
    items: [
      { type: 'curveFromVectors', label: 'Bezier Curve (Editor API)', description: 'Buat kurva asli editor dari array titik tanpa geo setup' },
      { type: 'getCurveAtIndex', label: 'Get Curve by Index', description: 'Ambil 1 kurva dari array kurva berdasarkan index (loop)' },
      { type: 'wave1D', label: 'Wave 1D (Random)', description: 'Generator gelombang acak 1 dimensi' },
      { type: 'curveLine', label: 'Curve Line', description: 'Garis tulang punggung / batang meruncing' },
      { type: 'curveBend', label: 'Curve Bend & Twist', description: 'Lengkungan & puntiran organik berbasis seed' },
      { type: 'curveDisplace', label: 'Curve Taper & Displace', description: 'Taper, flare, noise & sag kurva umum' },
      { type: 'curveSurfacePath', label: 'Bezier Surface Path', description: 'Bezier acak dari start-end di atas permukaan' },
      { type: 'curveSpawnFromPoints', label: 'Points to Curves', description: 'Buat banyak kurva Bezier dari titik ke arah vektor' },
      { type: 'shrinkwrapCurve', label: 'Shrinkwrap Curve', description: 'Tempel & alirkan kurva Bezier ke permukaan mesh' },
      { type: 'resolveCurveOverlap', label: 'Curve Non-Overlap', description: 'Pisahkan / cegah tumpang tindih kurva dari sudut pandang face normal' },
      { type: 'curvePreview', label: 'Curve Viewer (Debug)', description: 'Tampilkan kurva langsung di viewport tanpa jadi mesh' },
      { type: 'repeatSplit', label: 'Repeat Split (Branch)', description: 'Pecah & gandakan kurva rekursif umum' },
    ],
  },
  {
    title: 'Points',
    items: [
      { type: 'getPointAtIndex', label: 'Get Point by Index', description: 'Ambil 1 titik dari array berdasarkan index (loop)' },
      { type: 'findNearestVertex', label: 'Find Nearest Vertex', description: 'Cari vertex terdekat pada geometry dari suatu posisi' },
      { type: 'surfaceEndPoint', label: 'Surface End Point', description: 'Tentukan titik akhir di sekitar surface tanpa menembus' },
      { type: 'vectorArray', label: 'Array of Vector', description: 'Gabung titik, wave, & titik akhir jadi array berurutan' },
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
      { type: 'duplicateFaces', label: 'Duplicate Faces', description: 'Duplikasi face/vertex dengan celah scale & normal offset' },
      { type: 'slideVertex', label: 'Slide Vertex (No-Pass)', description: 'Geser vertex ke target tanpa melewati vertex tetangga' },
      { type: 'joinGeometry', label: 'Join Geometry', description: 'Gabung dua aliran geometry menjadi satu' },
      { type: 'transformGeometry', label: 'Transform', description: 'Geser, putar, dan skala mesh' },
      { type: 'geoMath', label: 'Math', description: 'Tambah, kurang, kali, bagi angka' },
    ],
  },
  {
    title: 'Logic & Zones',
    items: [
      { type: 'geoRandomValue', label: 'Random Value', description: 'Nilai acak deterministik Float/Int/Vector/Boolean dari Seed & ID' },
      { type: 'repeatZone', label: 'Repeat Zone', description: 'Ulangi sub-graph N kali (state iteratif seperti Blender)' },
      { type: 'switchNode', label: 'Switch', description: 'Pilih cabang True / False berdasarkan Boolean' },
      { type: 'compareNode', label: 'Compare', description: 'Bandingkan Float, Int, atau Vector → Boolean' },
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
  resolveCurveOverlap: 'border-teal-400/80',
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
  compareNode: 'border-pink-400/65',
  switchNode: 'border-rose-400/65',
  repeatZone: 'border-rose-400/80',
  repeatZoneInput: 'border-rose-300/75',
  repeatZoneOutput: 'border-rose-300/75',
  geoSeed: 'border-amber-300/70',
  geoRandomValue: 'border-amber-400/70',
  wave1D: 'border-sky-300/75',
  getPointAtIndex: 'border-amber-300/70',
  surfaceEndPoint: 'border-teal-300/75',
  vectorArray: 'border-violet-400/70',
  curveFromVectors: 'border-cyan-300/80',
  duplicateFaces: 'border-purple-300/75',
  getCurveAtIndex: 'border-cyan-400/70',
  findNearestVertex: 'border-amber-300/75',
  slideVertex: 'border-teal-300/80',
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
    case 'resolveCurveOverlap':
      return {
        id: nid,
        type,
        name: 'Curve Non-Overlap',
        overlapMode: 'push',
        minDistance: 0.095,
        surfaceOffset: 0.02,
        iterations: 10,
        overlapPinStart: true,
        overlapPinEnd: false,
        overlapNormalDot: 0.15,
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
    case 'compareNode':
      return {
        id: nid,
        type,
        name: 'Compare',
        compareDataType: 'float',
        compareOp: 'greaterThan',
        compareVectorMode: 'element',
        compareEpsilon: 0.001,
        compareC: 0,
        compareAngleDeg: 5,
        value: 0,
        valueB: 0,
        vectorA: [0, 0, 0],
        vectorB: [0, 0, 0],
      };
    case 'switchNode':
      return {
        id: nid,
        type,
        name: 'Switch',
        switchDataType: 'geometry',
        switchValue: false,
        value: 0,
        valueB: 1,
        boolFalse: false,
        boolTrue: true,
        vectorA: [0, 0, 0],
        vectorB: [1, 1, 1],
      };
    case 'repeatZone': {
      const base: GeometryNode = {
        id: nid,
        type,
        name: 'Repeat Zone',
        iterations: 3,
        repeatItems: getDefaultRepeatItems(),
      };
      const child = createChildGraphForParentedNode(base);
      return child ? { ...base, childNodes: child.nodes, childLinks: child.links } : base;
    }
    case 'repeatZoneInput':
      return { id: nid, type, name: 'Repeat Input' };
    case 'repeatZoneOutput':
      return { id: nid, type, name: 'Repeat Output' };
    case 'geoSeed':
      return { id: nid, type, name: 'Seed', seed: 1042 };
    case 'geoRandomValue':
      return {
        id: nid,
        type,
        name: 'Random Value',
        randomDataType: 'float',
        value: 0,
        valueB: 1,
        randomId: 0,
        seed: 1042,
        randomProbability: 0.5,
        vectorA: [0, 0, 0],
        vectorB: [1, 1, 1],
      };
    case 'wave1D':
      return {
        id: nid,
        type,
        name: 'Wave 1D (Random)',
        count: 6,
        waveAxis: 'random',
        waveAmplitude: 0.09,
        waveFrequency: 1.5,
        wavePhase: 0,
        waveOctaves: 2,
        waveEnvelope: 'endsPinned',
        seed: 1042,
      };
    case 'getPointAtIndex':
      return {
        id: nid,
        type,
        name: 'Get Point by Index',
        pointIndex: 0,
        indexWrapMode: 'wrap',
      };
    case 'surfaceEndPoint':
      return {
        id: nid,
        type,
        name: 'Surface End Point',
        direction: [0, -1, 0],
        height: 0.95,
        segments: 8,
        surfaceOffset: 0.02,
        jitter: 0.15,
        seed: 1042,
      };
    case 'vectorArray':
      return {
        id: nid,
        type,
        name: 'Array of Vector',
        vectorArrayMode: 'append',
      };
    case 'curveFromVectors':
      return {
        id: nid,
        type,
        name: 'Bezier Curve (Editor API)',
        editorCurveType: 'bezier',
        curveResolution: 10,
        curveCyclic: false,
      };
    case 'duplicateFaces':
      return {
        id: nid,
        type,
        name: 'Duplicate Faces',
        value: 1.04,
        normalOffset: 0.025,
      };
    case 'getCurveAtIndex':
      return {
        id: nid,
        type,
        name: 'Get Curve by Index',
        pointIndex: 0,
        indexWrapMode: 'wrap',
      };
    case 'findNearestVertex':
      return {
        id: nid,
        type,
        name: 'Find Nearest Vertex',
        vectorA: [0, 0, 0],
      };
    case 'slideVertex':
      return {
        id: nid,
        type,
        name: 'Slide Vertex (No-Pass)',
        pointIndex: 0,
        vectorA: [0, 0, 0],
        slideFactor: 1.0,
        minDistance: 0.025,
        iterations: 6,
        slideConstraint: 'surface',
        surfaceOffset: 0.02,
      };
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

    case 'repeatZone': {
      const items = getRepeatZoneItems(node);
      return {
        nodes: [
          { id: `${pid}-in`, type: 'repeatZoneInput', name: 'Repeat Input' },
          { id: `${pid}-out`, type: 'repeatZoneOutput', name: 'Repeat Output' },
        ],
        links: items.map((item) => ({
          id: `${pid}-pass-${item.id}`,
          fromNodeId: `${pid}-in`,
          fromSocket: item.id,
          toNodeId: `${pid}-out`,
          toSocket: item.id,
        })),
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
  let nextLinks = node.childLinks;
  if (node.type === 'repeatZone' && patch.repeatItems && Array.isArray(node.childLinks)) {
    const validKindById = new Map(patch.repeatItems.map((it) => [it.id, it.kind]));
    const inIds = new Set(
      (node.childNodes ?? []).filter((c) => c.type === 'repeatZoneInput').map((c) => c.id)
    );
    const outIds = new Set(
      (node.childNodes ?? []).filter((c) => c.type === 'repeatZoneOutput').map((c) => c.id)
    );
    const prevKindById = new Map(getRepeatZoneItems(node).map((it) => [it.id, it.kind]));
    nextLinks = node.childLinks.filter((lnk) => {
      if (inIds.has(lnk.fromNodeId) && lnk.fromSocket !== 'iteration' && lnk.fromSocket !== 'iterations') {
        const nextKind = validKindById.get(lnk.fromSocket);
        if (!nextKind) return false;
        if (prevKindById.get(lnk.fromSocket) !== nextKind) return false;
      }
      if (outIds.has(lnk.toNodeId)) {
        const nextKind = validKindById.get(lnk.toSocket);
        if (!nextKind) return false;
        if (prevKindById.get(lnk.toSocket) !== nextKind) return false;
      }
      return true;
    });
  }
  return {
    ...patch,
    childNodes: nextChildren,
    ...(nextLinks !== node.childLinks ? { childLinks: nextLinks } : {}),
  };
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
  /** Optional explicit 1D/3D wave offset carried by wave1D -> vectorArray. */
  waveOffset?: Vec3;
  /** Optional 0-based vertex index carried by findNearestVertex -> excludePoints. */
  vertexIndex?: number;
}

function hashSeedAndId(seed: number, id: number): number {
  const s = Math.floor(seed) | 0;
  const i = Math.floor(id) | 0;
  let h = (s * 374761393 + i * 668265263) ^ 0x9e3779b9;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return (h ^ (h >>> 16)) >>> 0;
}

/** Deterministic 1D random wave generator outputting ordered wave offset points. */
export function computeWave1DPoints(
  count: number,
  amplitude: number,
  frequency: number,
  phase: number,
  octaves: number,
  axis: NonNullable<GeometryNode['waveAxis']>,
  envelope: NonNullable<GeometryNode['waveEnvelope']>,
  seed: number
): { points: ScatterPoint[]; lastValue: number } {
  const n = Math.max(2, Math.min(32, Math.round(count)));
  const amp = Number.isFinite(amplitude) ? amplitude : 0.09;
  const freq = Math.max(0.05, Number.isFinite(frequency) ? frequency : 1.5);
  const oct = Math.max(1, Math.min(4, Math.round(octaves)));
  const rand = mulberry32(hashSeedAndId(seed, 71));

  // Pick a deterministic 1D axis vector
  let dir: Vec3;
  if (axis === 'x') dir = [1, 0, 0];
  else if (axis === 'y') dir = [0, 1, 0];
  else if (axis === 'z') dir = [0, 0, 1];
  else {
    const ang = rand() * Math.PI * 2;
    dir = [Math.cos(ang), (rand() - 0.5) * 0.25, Math.sin(ang)];
    dir = norm3(dir);
  }

  // Randomize harmonic phases & frequencies per seed
  const harmPhases: number[] = [];
  const harmAmps: number[] = [];
  let ampSum = 0;
  for (let k = 0; k < oct; k++) {
    harmPhases.push(phase + rand() * Math.PI * 2);
    const ha = Math.pow(0.5, k);
    harmAmps.push(ha);
    ampSum += ha;
  }

  const points: ScatterPoint[] = [];
  let lastValue = 0;
  for (let i = 0; i < n; i++) {
    const t = n > 1 ? i / (n - 1) : 0;
    let w = 0;
    for (let k = 0; k < oct; k++) {
      w += Math.sin(t * Math.PI * 2 * freq * (k + 1) + harmPhases[k]) * harmAmps[k];
    }
    w = (w / Math.max(1e-6, ampSum)) * amp;
    const env =
      envelope === 'endsPinned'
        ? Math.sin(t * Math.PI)
        : envelope === 'rootPinned'
        ? t
        : 1;
    const val = w * env;
    lastValue = val;
    const offset = scale3(dir, val);
    points.push({
      pos: offset,
      waveOffset: offset,
      scale: 1,
      sun: t,
      dir,
    });
  }
  return { points, lastValue };
}

/**
 * Marches from startPoint along direction (default gravity -Y) around the surface/Face Group
 * without penetrating it. Returns the safe endPoint plus the full surface-hugging guide path.
 */
export function computeSurfaceEndPointAndPath(
  startPt: ScatterPoint,
  surfaceMesh: MeshData,
  direction: Vec3 = [0, -1, 0],
  length = 0.95,
  segments = 8,
  surfaceOffset = 0.02,
  jitter = 0.15,
  seed = 1042
): { endPoint: ScatterPoint; path: ScatterPoint[] } {
  const dirLen = len3(direction);
  const baseDir: Vec3 = dirLen > 1e-5 ? scale3(direction, 1 / dirLen) : [0, -1, 0];
  const lenBase = Math.max(0.05, Number.isFinite(length) ? length : 0.95);
  const segCount = Math.max(2, Math.min(24, Math.round(segments)));
  const off = Math.max(0, Number.isFinite(surfaceOffset) ? surfaceOffset : 0.02);
  const rand = mulberry32(hashSeedAndId(seed, 313));
  const stepLen = lenBase / segCount;

  // Slight parting sway so crown strands drape outward naturally instead of hitting poles
  let sideHint: Vec3 = [0, 0, 0];
  if (startPt.dir && startPt.normal) {
    const side = norm3(cross3(startPt.dir, startPt.normal));
    const sign = rand() < 0.5 ? -1 : 1;
    sideHint = scale3(side, sign * (0.12 + jitter * 0.25));
  } else if (jitter > 0.01) {
    const fallbackAxis: Vec3 = Math.abs(baseDir[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0];
    const ortho = norm3(cross3(baseDir, fallbackAxis));
    sideHint = scale3(ortho, (rand() - 0.5) * jitter * 0.45);
  }

  const tris = buildSurfaceTriangles(surfaceMesh);
  if (tris.length === 0) {
    const path: ScatterPoint[] = [];
    let cur: Vec3 = [startPt.pos[0], startPt.pos[1], startPt.pos[2]];
    for (let i = 0; i <= segCount; i++) {
      const t = i / segCount;
      if (i > 0) {
        const d = norm3(add3(baseDir, scale3(sideHint, 1 - t * 0.8)));
        cur = add3(cur, scale3(d, stepLen));
      }
      path.push({
        pos: [cur[0], cur[1], cur[2]],
        scale: 1,
        sun: t,
        normal: startPt.normal ? [...startPt.normal] as Vec3 : [0, 1, 0],
        dir: baseDir,
      });
    }
    return { endPoint: path[path.length - 1], path };
  }

  const hit0 = findClosestSurfaceHit(tris, startPt.pos);
  let prevPos = add3(hit0.pos, scale3(hit0.normal, off));
  let prevNormal = hit0.normal;
  let lastTangent = projectToTangent(baseDir, prevNormal);
  if (len3(lastTangent) < 1e-4) lastTangent = projectToTangent([0, 0, 1], prevNormal);
  if (len3(lastTangent) < 1e-4) lastTangent = projectToTangent([1, 0, 0], prevNormal);
  lastTangent = norm3(lastTangent);

  const path: ScatterPoint[] = [
    {
      pos: prevPos,
      scale: 1,
      sun: 0,
      normal: prevNormal,
      dir: startPt.dir ? [...startPt.dir] as Vec3 : lastTangent,
    },
  ];

  const surfaceSnapLimit = Math.max(stepLen * 2.2, 0.28);
  for (let i = 1; i <= segCount; i++) {
    const t = i / segCount;
    const desired = norm3(add3(baseDir, scale3(sideHint, 1 - t * 0.8)));
    let tangent = projectToTangent(desired, prevNormal);
    if (len3(tangent) < 0.12) {
      tangent = lastTangent;
    }
    const tangDir = norm3(tangent);
    lastTangent = tangDir;

    const candidate = add3(prevPos, scale3(tangDir, stepLen));
    const hit = findClosestSurfaceHit(tris, candidate);
    const distToHit = Math.sqrt(distSq3(candidate, hit.pos));
    const signed = dot3(sub3(candidate, hit.pos), hit.normal);

    let nextPos: Vec3;
    let nextNormal: Vec3;
    if (distToHit <= surfaceSnapLimit) {
      // Still hugging the face group surface: snap cleanly at clearance offset
      nextPos = add3(hit.pos, scale3(hit.normal, off));
      nextNormal = hit.normal;
    } else if (signed < off) {
      // Past face group edge, but guard against dipping behind/inside the closest face
      const freeCandidate = add3(prevPos, scale3(desired, stepLen));
      const freeHit = findClosestSurfaceHit(tris, freeCandidate);
      const freeSigned = dot3(sub3(freeCandidate, freeHit.pos), freeHit.normal);
      nextPos =
        freeSigned < off
          ? add3(freeCandidate, scale3(freeHit.normal, off - freeSigned))
          : freeCandidate;
      nextNormal = freeHit.normal;
    } else {
      // Free-hanging outside the face group
      nextPos = add3(prevPos, scale3(desired, stepLen));
      nextNormal = prevNormal;
    }

    path.push({
      pos: nextPos,
      scale: 1,
      sun: t,
      normal: nextNormal,
      dir: norm3(sub3(nextPos, prevPos)),
    });
    prevPos = nextPos;
    prevNormal = nextNormal;
  }

  return { endPoint: path[path.length - 1], path };
}

/** Combines point/vector arrays cleanly (append, bridgeEnd with normal arch, or addRelative). */
export function combineVectorArrays(
  a: ScatterPoint[],
  b: ScatterPoint[],
  singleVec: Vec3 | undefined,
  mode: NonNullable<GeometryNode['vectorArrayMode']>
): ScatterPoint[] {
  const clonePt = (pt: ScatterPoint): ScatterPoint => ({
    ...pt,
    pos: [pt.pos[0], pt.pos[1], pt.pos[2]],
    ...(pt.dir ? { dir: [pt.dir[0], pt.dir[1], pt.dir[2]] as Vec3 } : {}),
    ...(pt.normal ? { normal: [pt.normal[0], pt.normal[1], pt.normal[2]] as Vec3 } : {}),
    ...(pt.waveOffset ? { waveOffset: [pt.waveOffset[0], pt.waveOffset[1], pt.waveOffset[2]] as Vec3 } : {}),
  });

  if (mode === 'addRelative') {
    if (a.length === 0) return b.map(clonePt);
    const origin = a[0].pos;
    if (b.length === 0) {
      return a.map((pt) => {
        const res = clonePt(pt);
        if (singleVec) res.pos = add3(res.pos, singleVec);
        return res;
      });
    }
    if (a.length === 1) {
      return b.map((pt) => ({
        ...clonePt(pt),
        pos: add3(origin, pt.waveOffset ?? pt.pos),
        normal: pt.normal ?? a[0].normal,
      }));
    }
    return a.map((pt, i) => {
      const bPt = b[Math.min(i, b.length - 1)];
      return {
        ...clonePt(pt),
        pos: add3(pt.pos, bPt.waveOffset ?? bPt.pos),
      };
    });
  }

  if (mode === 'bridgeEnd') {
    const startPt = a[0];
    const endPt =
      b.length > 0
        ? b[b.length - 1]
        : singleVec
        ? { pos: singleVec, scale: 1, sun: 1 }
        : undefined;
    if (!startPt && !endPt) return [];
    if (!startPt) return [clonePt(endPt!)];
    if (!endPt) return a.map(clonePt);

    // Extract any waveOffset samples stored between Start and End
    const waveSamples = a.slice(1).filter((p) => Boolean(p.waveOffset));
    const midSamples = waveSamples.length > 0 ? waveSamples : a.slice(1);
    const totalCount = Math.max(2, midSamples.length + 2);
    const chord = sub3(endPt.pos, startPt.pos);
    const chordLen = len3(chord);

    // Gentle outward arch using surface normals so bridging crown->ear avoids clipping a round head
    let archNormal: Vec3 = [0, 0, 0];
    let archHeight = 0;
    if (startPt.normal && endPt.normal && chordLen > 1e-4) {
      const avgN = add3(startPt.normal, endPt.normal);
      if (len3(avgN) > 1e-4) {
        archNormal = norm3(avgN);
        const dotN = Math.max(-1, Math.min(1, dot3(startPt.normal, endPt.normal)));
        // Spherical chord sagitta approximation scaled softly for natural drape
        archHeight = chordLen * Math.min(0.32, Math.max(0.06, Math.sqrt(Math.max(0, (1 - dotN) * 0.5)) * 0.36));
      }
    }

    const out: ScatterPoint[] = [];
    for (let i = 0; i < totalCount; i++) {
      const t = i / (totalCount - 1);
      const basePos: Vec3 = [
        startPt.pos[0] + chord[0] * t,
        startPt.pos[1] + chord[1] * t,
        startPt.pos[2] + chord[2] * t,
      ];
      const arched =
        archHeight > 1e-5
          ? add3(basePos, scale3(archNormal, Math.sin(t * Math.PI) * archHeight))
          : basePos;

      if (i === 0) {
        out.push({ ...clonePt(startPt), pos: [startPt.pos[0], startPt.pos[1], startPt.pos[2]], sun: 0 });
      } else if (i === totalCount - 1) {
        out.push({ ...clonePt(endPt), pos: [endPt.pos[0], endPt.pos[1], endPt.pos[2]], sun: 1 });
      } else {
        const sample = midSamples[i - 1];
        const wOff = sample?.waveOffset;
        const finalPos = wOff ? add3(arched, wOff) : arched;
        const nrm =
          startPt.normal && endPt.normal
            ? norm3([
                startPt.normal[0] * (1 - t) + endPt.normal[0] * t,
                startPt.normal[1] * (1 - t) + endPt.normal[1] * t,
                startPt.normal[2] * (1 - t) + endPt.normal[2] * t,
              ])
            : startPt.normal ?? endPt.normal;
        out.push({
          pos: finalPos,
          scale: 1,
          sun: t,
          ...(nrm ? { normal: nrm } : {}),
          ...(wOff ? { waveOffset: [wOff[0], wOff[1], wOff[2]] as Vec3 } : {}),
        });
      }
    }
    return out;
  }

  // 'append': preserve Start pos as anchor so previewing Start+Wave doesn't teleport to origin
  const out: ScatterPoint[] = a.map(clonePt);
  const anchor = out[0]?.pos;
  for (const pt of b) {
    if (pt.waveOffset && anchor) {
      out.push({
        ...clonePt(pt),
        pos: add3(anchor, pt.waveOffset),
      });
    } else {
      out.push(clonePt(pt));
    }
  }
  if (singleVec) {
    out.push({ pos: [singleVec[0], singleVec[1], singleVec[2]], scale: 1, sun: 1 });
  }
  return out;
}

/**
 * Builds a real editor CurveData object via src/engine/curveEngine.ts API
 * with geometry setup explicitly DISABLED (pure curve data block).
 */
export function buildEditorCurveFromPoints(
  points: ScatterPoint[],
  curveType: CurveType = 'bezier',
  resolution = 10,
  cyclic = false
): CurveData {
  const curvePts: CurvePoint[] = points.map((pt) => ({
    id: makeCurvePointId(),
    pos: [pt.pos[0], pt.pos[1], pt.pos[2]],
    ...(pt.normal ? { normal: [pt.normal[0], pt.normal[1], pt.normal[2]] as Vec3 } : {}),
    radius: Math.max(0.05, Number.isFinite(pt.scale) ? pt.scale : 1),
    tilt: 0,
  }));

  const rawCurve = createDefaultCurveData({
    type: curveType,
    points: curvePts,
    cyclic,
    resolution: Math.max(2, Math.min(32, Math.round(resolution))),
    surfaceOffset: 0,
    geometry: {
      ...createDefaultCurveGeometry(),
      enabled: false,
    },
  });

  return curveType === 'bezier' && rawCurve.points.length >= 2
    ? ensureExplicitBezierCurve(rawCurve)
    : rawCurve;
}

export interface CurveOverlapOptions {
  mode: 'push' | 'reject' | 'markOnly';
  minDistance: number;
  surfaceOffset: number;
  iterations: number;
  pinStart: boolean;
  pinEnd: boolean;
  normalDotThreshold: number;
}

export interface CurveOverlapResult {
  curves: CurveData[];
  allCurves: CurveData[];
  hasOverlap: boolean;
  overlapCount: number;
}

interface SampledPolyline {
  points: Vec3[];
  normals: Vec3[];
}

function buildTangentBasis(normal: Vec3): { u: Vec3; v: Vec3 } {
  const n = norm3(normal);
  const ref: Vec3 = Math.abs(n[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
  const u = norm3(cross3(ref, n));
  const v = cross3(n, u);
  return { u, v };
}

function closestPointOnSegmentInPlane(
  p: Vec3,
  a: Vec3,
  b: Vec3,
  normal: Vec3
): { q: Vec3; t: number; dPerp: Vec3; dist: number; segDir: Vec3 } {
  const pa = projectToTangent(sub3(p, a), normal);
  const ab3 = sub3(b, a);
  const ab = projectToTangent(ab3, normal);
  const abLenSq = dot3(ab, ab);
  const t = abLenSq > 1e-10 ? clamp01(dot3(pa, ab) / abLenSq) : 0;
  const q: Vec3 = [a[0] + ab3[0] * t, a[1] + ab3[1] * t, a[2] + ab3[2] * t];
  const dPerp = projectToTangent(sub3(p, q), normal);
  const segLen = Math.sqrt(abLenSq);
  const segDir: Vec3 = segLen > 1e-6 ? [ab[0] / segLen, ab[1] / segLen, ab[2] / segLen] : [0, -1, 0];
  return { q, t, dPerp, dist: len3(dPerp), segDir };
}

function segmentsCrossInPlane(
  a0: Vec3,
  a1: Vec3,
  b0: Vec3,
  b1: Vec3,
  normal: Vec3
): boolean {
  const { u, v } = buildTangentBasis(normal);
  const proj = (p: Vec3): [number, number] => {
    const rel = sub3(p, a0);
    return [dot3(rel, u), dot3(rel, v)];
  };
  const p0 = proj(a0);
  const p1 = proj(a1);
  const q0 = proj(b0);
  const q1 = proj(b1);

  const orient = (o: [number, number], a: [number, number], b: [number, number]) =>
    (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);

  const d1 = orient(q0, q1, p0);
  const d2 = orient(q0, q1, p1);
  const d3 = orient(p0, p1, q0);
  const d4 = orient(p0, p1, q1);
  const eps = 1e-6;
  return (
    ((d1 > eps && d2 < -eps) || (d1 < -eps && d2 > eps)) &&
    ((d3 > eps && d4 < -eps) || (d3 < -eps && d4 > eps))
  );
}

function sampleCurveToPolyline(
  curve: CurveData,
  tris: SurfaceTri[]
): SampledPolyline {
  const samples = sampleCurve(curve);
  const rawPts: Vec3[] =
    samples.length >= 2
      ? samples.map((s) => [s.pos[0], s.pos[1], s.pos[2]] as Vec3)
      : curve.points.map((p) => [p.pos[0], p.pos[1], p.pos[2]] as Vec3);

  const normals: Vec3[] = rawPts.map((pos, idx) => {
    if (tris.length > 0) {
      return findClosestSurfaceHit(tris, pos).normal;
    }
    const fallback = samples[idx]?.normal ?? curve.points[Math.min(idx, curve.points.length - 1)]?.normal;
    return fallback ? norm3(fallback) : [0, 1, 0];
  });
  return { points: rawPts, normals };
}

function countPolylineOverlaps(
  pts: Vec3[],
  normals: Vec3[],
  existing: SampledPolyline[],
  minDistance: number,
  normalDotThreshold: number,
  pinStart: boolean,
  pinEnd: boolean
): number {
  let count = 0;
  const n = pts.length;
  for (let i = 0; i < n; i++) {
    if ((pinStart && i === 0) || (pinEnd && i === n - 1)) continue;
    const p = pts[i];
    const np = normals[i];
    let hitAny = false;
    for (let e = 0; e < existing.length && !hitAny; e++) {
      const ex = existing[e];
      for (let j = 0; j < ex.points.length - 1; j++) {
        const segN = norm3(add3(ex.normals[j], ex.normals[j + 1]));
        if (dot3(np, segN) < normalDotThreshold) continue;
        const cp = closestPointOnSegmentInPlane(p, ex.points[j], ex.points[j + 1], np);
        if (cp.dist < minDistance - 1e-4) {
          hitAny = true;
          break;
        }
      }
    }
    if (hitAny) count++;
  }

  for (let i = 0; i < n - 1; i++) {
    const a0 = pts[i];
    const a1 = pts[i + 1];
    const midN = norm3(add3(normals[i], normals[i + 1]));
    for (let e = 0; e < existing.length; e++) {
      const ex = existing[e];
      for (let j = 0; j < ex.points.length - 1; j++) {
        const segN = norm3(add3(ex.normals[j], ex.normals[j + 1]));
        if (dot3(midN, segN) < normalDotThreshold) continue;
        if (segmentsCrossInPlane(a0, a1, ex.points[j], ex.points[j + 1], midN)) {
          count++;
        }
      }
    }
  }
  return count;
}

/**
 * Ensures curves do not overlap when viewed from each underlying face normal.
 * Projects point-to-segment distances and segment crossings onto the local tangent
 * plane perpendicular to the closest surface face normal, while ignoring opposite-side
 * faces (dot(nP, nQ) < normalDotThreshold).
 */
export function resolveCurvesNonOverlap(
  candidates: CurveData[],
  existing: CurveData[],
  surfaceMesh: MeshData | undefined,
  options: CurveOverlapOptions
): CurveOverlapResult {
  const mode = options.mode ?? 'push';
  const minDistance = Math.max(0.005, Number.isFinite(options.minDistance) ? options.minDistance : 0.095);
  const surfaceOffset = Math.max(0, Number.isFinite(options.surfaceOffset) ? options.surfaceOffset : 0.02);
  const iterations = Math.max(1, Math.min(32, Math.round(options.iterations ?? 10)));
  const pinStart = Boolean(options.pinStart);
  const pinEnd = Boolean(options.pinEnd);
  const normalDotThreshold = Number.isFinite(options.normalDotThreshold) ? options.normalDotThreshold : 0.15;
  const surfaceSnapLimit = Math.max(0.2, surfaceOffset * 8);

  const tris = surfaceMesh && surfaceMesh.faces.length > 0 ? buildSurfaceTriangles(surfaceMesh) : [];
  const existingPolys: SampledPolyline[] = existing
    .filter((c) => c.points.length >= 2)
    .map((c) => sampleCurveToPolyline(c, tris));

  const getNormalAndHit = (pos: Vec3, fallback?: Vec3) => {
    if (tris.length > 0) {
      const hit = findClosestSurfaceHit(tris, pos);
      return { normal: hit.normal, hitPos: hit.pos, dist: Math.sqrt(hit.distSq) };
    }
    return {
      normal: fallback ? norm3(fallback) : ([0, 1, 0] as Vec3),
      hitPos: pos,
      dist: Infinity,
    };
  };

  const accepted: CurveData[] = [];
  let totalOverlaps = 0;

  for (let cIdx = 0; cIdx < candidates.length; cIdx++) {
    const raw = candidates[cIdx];
    if (raw.points.length < 2) {
      accepted.push(raw);
      continue;
    }

    const n = raw.points.length;
    const pos: Vec3[] = raw.points.map((p) => [p.pos[0], p.pos[1], p.pos[2]]);
    const normals: Vec3[] = new Array(n);
    const origDist: number[] = new Array(n);
    const origGap: number[] = new Array(n);

    for (let i = 0; i < n; i++) {
      const nh = getNormalAndHit(pos[i], raw.points[i].normal);
      normals[i] = nh.normal;
      origDist[i] = nh.dist;
      origGap[i] = tris.length > 0 ? dot3(sub3(pos[i], nh.hitPos), nh.normal) : surfaceOffset;
    }

    if (existingPolys.length === 0) {
      const cloned: CurveData = {
        ...raw,
        points: raw.points.map((pt, i) => ({
          ...pt,
          pos: [pos[i][0], pos[i][1], pos[i][2]],
          normal: [normals[i][0], normals[i][1], normals[i][2]],
        })),
      };
      accepted.push(cloned);
      existingPolys.push(sampleCurveToPolyline(cloned, tris));
      continue;
    }

    if (mode === 'markOnly') {
      const ov = countPolylineOverlaps(pos, normals, existingPolys, minDistance, normalDotThreshold, pinStart, pinEnd);
      totalOverlaps += ov;
      accepted.push(raw);
      existingPolys.push(sampleCurveToPolyline(raw, tris));
      continue;
    }

    if (mode === 'reject') {
      const ov = countPolylineOverlaps(pos, normals, existingPolys, minDistance, normalDotThreshold, pinStart, pinEnd);
      if (ov > 0) {
        totalOverlaps += ov;
      } else {
        accepted.push(raw);
        existingPolys.push(sampleCurveToPolyline(raw, tris));
      }
      continue;
    }

    // mode === 'push': choose a consistent lateral push side per existing curve
    // When pinStart/pinEnd is set, anchor the side to the pinned endpoint so the curve
    // never has to cross an existing curve just to leave its pinned root.
    const preferredSide: (1 | -1)[] = existingPolys.map((ex, eIdx) => {
      const signedAtPoint = (i: number): number | null => {
        const p = pos[i];
        const np = normals[i];
        let bestDist = Infinity;
        let bestSigned = 0;
        for (let j = 0; j < ex.points.length - 1; j++) {
          const segN = norm3(add3(ex.normals[j], ex.normals[j + 1]));
          if (dot3(np, segN) < normalDotThreshold) continue;
          const cp = closestPointOnSegmentInPlane(p, ex.points[j], ex.points[j + 1], np);
          if (cp.dist < bestDist) {
            bestDist = cp.dist;
            const sideDir = norm3(cross3(np, cp.segDir));
            bestSigned = dot3(cp.dPerp, sideDir);
          }
        }
        return bestDist < Infinity ? bestSigned : null;
      };

      if (pinStart) {
        const s0 = signedAtPoint(0);
        if (s0 !== null && Math.abs(s0) > 1e-4) return s0 >= 0 ? 1 : -1;
      }
      if (pinEnd) {
        const sEnd = signedAtPoint(n - 1);
        if (sEnd !== null && Math.abs(sEnd) > 1e-4) return sEnd >= 0 ? 1 : -1;
      }

      let signedSum = 0;
      for (let i = 0; i < n; i++) {
        const s = signedAtPoint(i);
        if (s !== null) {
          const weight = i === 0 ? 1.0 : 1.0 - (i / Math.max(1, n - 1)) * 0.5;
          signedSum += s * weight;
        }
      }
      if (Math.abs(signedSum) > 1e-5) return signedSum >= 0 ? 1 : -1;
      return (cIdx + eIdx) % 2 === 0 ? 1 : -1;
    });

    for (let pass = 0; pass < iterations; pass++) {
      const disp: Vec3[] = Array.from({ length: n }, () => [0, 0, 0] as Vec3);
      let anyPush = false;

      // 1) Point-to-segment tangent-plane repulsion (closest segment per existing curve)
      for (let i = 0; i < n; i++) {
        if ((pinStart && i === 0) || (pinEnd && i === n - 1)) continue;
        const p = pos[i];
        const np = normals[i];
        for (let e = 0; e < existingPolys.length; e++) {
          const ex = existingPolys[e];
          const sideSign = preferredSide[e];
          let bestDist = Infinity;
          let bestSigned = 0;
          let bestDPerp: Vec3 = [0, 0, 0];
          let bestSideDir: Vec3 = [1, 0, 0];
          for (let j = 0; j < ex.points.length - 1; j++) {
            const segN = norm3(add3(ex.normals[j], ex.normals[j + 1]));
            if (dot3(np, segN) < normalDotThreshold) continue;
            const cp = closestPointOnSegmentInPlane(p, ex.points[j], ex.points[j + 1], np);
            if (cp.dist < bestDist) {
              bestDist = cp.dist;
              bestDPerp = cp.dPerp;
              bestSideDir = norm3(cross3(np, cp.segDir));
              bestSigned = dot3(cp.dPerp, bestSideDir);
            }
          }
          if (bestDist === Infinity) continue;
          const enforceSideLock = pinStart || pinEnd;
          const wrongSide =
            enforceSideLock && bestSigned * sideSign < -1e-4 && bestDist < minDistance * 2.5;
          if (bestDist < minDistance || wrongSide) {
            const pushDir: Vec3 =
              !wrongSide && bestDist > 1e-5
                ? [bestDPerp[0] / bestDist, bestDPerp[1] / bestDist, bestDPerp[2] / bestDist]
                : scale3(bestSideDir, sideSign);
            const mag = wrongSide
              ? Math.min(minDistance * 1.4, (minDistance + bestDist) * 0.72)
              : (minDistance - bestDist) * 0.85;
            disp[i][0] += pushDir[0] * mag;
            disp[i][1] += pushDir[1] * mag;
            disp[i][2] += pushDir[2] * mag;
            anyPush = true;
          }
        }
      }

      // 1b) Escape sandwiched saddle points where opposing neighbors cancel repulsion
      for (let i = 0; i < n; i++) {
        if ((pinStart && i === 0) || (pinEnd && i === n - 1)) continue;
        const p = pos[i];
        const np = normals[i];
        let minHitDist = Infinity;
        let hitCount = 0;
        let escapeDir: Vec3 = [1, 0, 0];
        for (let e = 0; e < existingPolys.length; e++) {
          const ex = existingPolys[e];
          let exBest = Infinity;
          let exSide: Vec3 = [1, 0, 0];
          for (let j = 0; j < ex.points.length - 1; j++) {
            const segN = norm3(add3(ex.normals[j], ex.normals[j + 1]));
            if (dot3(np, segN) < normalDotThreshold) continue;
            const cp = closestPointOnSegmentInPlane(p, ex.points[j], ex.points[j + 1], np);
            if (cp.dist < exBest) {
              exBest = cp.dist;
              exSide = norm3(cross3(np, cp.segDir));
            }
          }
          if (exBest < minDistance) {
            hitCount++;
            if (exBest < minHitDist) {
              minHitDist = exBest;
              escapeDir = exSide;
            }
          }
        }
        if (hitCount >= 2 && len3(disp[i]) < minDistance * 0.25) {
          // Pick whichever lateral side has more clearance from all existing curves
          const testPos = add3(p, scale3(escapeDir, minDistance * 1.1));
          const testNeg = add3(p, scale3(escapeDir, -minDistance * 1.1));
          const clearanceAt = (candPos: Vec3): number => {
            let best = Infinity;
            for (let e = 0; e < existingPolys.length; e++) {
              const ex = existingPolys[e];
              for (let j = 0; j < ex.points.length - 1; j++) {
                const segN = norm3(add3(ex.normals[j], ex.normals[j + 1]));
                if (dot3(np, segN) < normalDotThreshold) continue;
                const d = closestPointOnSegmentInPlane(candPos, ex.points[j], ex.points[j + 1], np).dist;
                if (d < best) best = d;
              }
            }
            return best;
          };
          const chosenSign = clearanceAt(testPos) >= clearanceAt(testNeg) ? 1 : -1;
          disp[i] = scale3(escapeDir, chosenSign * minDistance * 1.2);
          anyPush = true;
        }
      }

      // 2) Segment-to-segment crossing check in tangent plane
      for (let i = 0; i < n - 1; i++) {
        const midN = norm3(add3(normals[i], normals[i + 1]));
        for (let e = 0; e < existingPolys.length; e++) {
          const ex = existingPolys[e];
          const sideSign = preferredSide[e];
          for (let j = 0; j < ex.points.length - 1; j++) {
            const segN = norm3(add3(ex.normals[j], ex.normals[j + 1]));
            if (dot3(midN, segN) < normalDotThreshold) continue;
            if (segmentsCrossInPlane(pos[i], pos[i + 1], ex.points[j], ex.points[j + 1], midN)) {
              const exDir = norm3(projectToTangent(sub3(ex.points[j + 1], ex.points[j]), midN));
              const pushVec = scale3(norm3(cross3(midN, exDir)), sideSign * minDistance * 0.6);
              if (!(pinStart && i === 0) && !(pinEnd && i === n - 1)) {
                disp[i][0] += pushVec[0];
                disp[i][1] += pushVec[1];
                disp[i][2] += pushVec[2];
                anyPush = true;
              }
              if (!(pinStart && i + 1 === 0) && !(pinEnd && i + 1 === n - 1)) {
                disp[i + 1][0] += pushVec[0];
                disp[i + 1][1] += pushVec[1];
                disp[i + 1][2] += pushVec[2];
                anyPush = true;
              }
            }
          }
        }
      }

      if (!anyPush) break;

      // 3) Smooth displacement along the curve so bends remain organic
      const smooth: Vec3[] = disp.map((d) => [d[0], d[1], d[2]]);
      for (let i = 1; i < n - 1; i++) {
        smooth[i] = [
          disp[i][0] * 0.6 + (disp[i - 1][0] + disp[i + 1][0]) * 0.2,
          disp[i][1] * 0.6 + (disp[i - 1][1] + disp[i + 1][1]) * 0.2,
          disp[i][2] * 0.6 + (disp[i - 1][2] + disp[i + 1][2]) * 0.2,
        ];
      }

      const maxStep = minDistance * 1.4;
      for (let i = 0; i < n; i++) {
        if ((pinStart && i === 0) || (pinEnd && i === n - 1)) continue;
        // Keep purely tangent displacement relative to the underlying face normal
        let step = projectToTangent(smooth[i], normals[i]);
        const stepLen = len3(step);
        if (stepLen > maxStep) {
          step = scale3(step, maxStep / stepLen);
        }
        pos[i] = add3(pos[i], step);

        if (tris.length > 0) {
          const nh = getNormalAndHit(pos[i], normals[i]);
          normals[i] = nh.normal;
          if (origDist[i] <= surfaceSnapLimit) {
            const targetGap = Math.max(surfaceOffset, origGap[i]);
            pos[i] = add3(nh.hitPos, scale3(nh.normal, targetGap));
          } else {
            const signed = dot3(sub3(pos[i], nh.hitPos), nh.normal);
            if (signed < surfaceOffset) {
              pos[i] = add3(pos[i], scale3(nh.normal, surfaceOffset - signed));
            }
          }
        }
      }
    }

    const rem = countPolylineOverlaps(pos, normals, existingPolys, minDistance, normalDotThreshold, pinStart, pinEnd);
    totalOverlaps += rem;

    const updatedRaw: CurveData = {
      ...raw,
      points: raw.points.map((pt, i) => ({
        ...pt,
        pos: [pos[i][0], pos[i][1], pos[i][2]],
        normal: [normals[i][0], normals[i][1], normals[i][2]],
      })),
    };
    const finalCurve =
      updatedRaw.type === 'bezier' && updatedRaw.points.length >= 2
        ? ensureExplicitBezierCurve(updatedRaw)
        : updatedRaw;

    accepted.push(finalCurve);
    existingPolys.push(sampleCurveToPolyline(finalCurve, tris));
  }

  return {
    curves: accepted,
    allCurves: [...existing, ...accepted],
    hasOverlap: totalOverlaps > 0,
    overlapCount: totalOverlaps,
  };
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
  | { kind: 'vector'; value: Vec3; pivot?: PivotSpec }
  | { kind: 'boolean'; value: boolean };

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

function computeSmoothVertexNormalsMap(mesh: MeshData): Vec3[] {
  const n = mesh.vertices.length;
  const normals: Vec3[] = Array.from({ length: n }, () => [0, 0, 0] as Vec3);
  const idToIdx = new Map<number, number>();
  for (let i = 0; i < n; i++) idToIdx.set(mesh.vertices[i].id, i);

  for (const f of mesh.faces) {
    if (f.vertIds.length < 3) continue;
    const i0 = idToIdx.get(f.vertIds[0]);
    if (i0 === undefined) continue;
    const p0 = mesh.vertices[i0].pos;
    for (let k = 1; k < f.vertIds.length - 1; k++) {
      const i1 = idToIdx.get(f.vertIds[k]);
      const i2 = idToIdx.get(f.vertIds[k + 1]);
      if (i1 === undefined || i2 === undefined) continue;
      const fn = cross3(
        sub3(mesh.vertices[i1].pos, p0),
        sub3(mesh.vertices[i2].pos, p0)
      );
      normals[i0] = add3(normals[i0], fn);
      normals[i1] = add3(normals[i1], fn);
      normals[i2] = add3(normals[i2], fn);
    }
  }
  return normals.map((vec) => {
    const l = len3(vec);
    return l > 1e-6 ? scale3(vec, 1 / l) : ([0, 1, 0] as Vec3);
  });
}

/**
 * Duplicates all vertices & faces of `mesh` with fresh vertex/face IDs (never mutating input),
 * optionally expanding around the mesh centroid (`scale`) and/or along smooth vertex normals
 * (`normalOffset`) to create a uniform gap above the source face group.
 */
export function duplicateMeshFaces(
  mesh: MeshData,
  scale = 1.04,
  normalOffset = 0.025
): MeshData {
  if (mesh.vertices.length === 0 || mesh.faces.length === 0) {
    return createEmptyMesh();
  }
  const s = Number.isFinite(scale) ? Math.max(0.05, scale) : 1;
  const off = Number.isFinite(normalOffset) ? normalOffset : 0;

  let cx = 0, cy = 0, cz = 0;
  for (const v of mesh.vertices) {
    cx += v.pos[0];
    cy += v.pos[1];
    cz += v.pos[2];
  }
  cx /= mesh.vertices.length;
  cy /= mesh.vertices.length;
  cz /= mesh.vertices.length;

  const normals = Math.abs(off) > 1e-6 ? computeSmoothVertexNormalsMap(mesh) : null;
  const idRemap = new Map<number, number>();
  const vertices = mesh.vertices.map((v, i) => {
    const nextId = i + 1;
    idRemap.set(v.id, nextId);
    let x = cx + (v.pos[0] - cx) * s;
    let y = cy + (v.pos[1] - cy) * s;
    let z = cz + (v.pos[2] - cz) * s;
    if (normals) {
      x += normals[i][0] * off;
      y += normals[i][1] * off;
      z += normals[i][2] * off;
    }
    return {
      ...v,
      id: nextId,
      pos: [x, y, z] as Vec3,
    };
  });

  const faces = mesh.faces.map((f, i) => ({
    ...f,
    id: i + 1,
    vertIds: f.vertIds
      .map((vid) => idRemap.get(vid))
      .filter((vid): vid is number => vid !== undefined),
    ...(f.uvs ? { uvs: f.uvs.map((uv) => [uv[0], uv[1]] as [number, number]) } : {}),
  })).filter((f) => f.vertIds.length >= 3);

  return {
    vertices,
    faces,
    nextVertId: vertices.length + 1,
    nextFaceId: faces.length + 1,
  };
}

/**
 * Finds the vertex in `mesh` closest to `targetPos`. If `excludedIndices` is provided,
 * skips already-claimed indices first, falling back to any vertex only if all are excluded.
 */
export function findNearestMeshVertex(
  mesh: MeshData,
  targetPos: Vec3,
  excludedIndices?: Set<number>
): { index: number; vertexId: number; pos: Vec3; normal: Vec3; distance: number } {
  const n = mesh.vertices.length;
  if (n === 0) {
    return { index: -1, vertexId: -1, pos: [0, 0, 0], normal: [0, 1, 0], distance: 0 };
  }
  const hasExclusion = Boolean(excludedIndices && excludedIndices.size > 0 && excludedIndices.size < n);
  let bestIdx = -1;
  let bestDistSq = Infinity;
  for (let i = 0; i < n; i++) {
    if (hasExclusion && excludedIndices!.has(i)) continue;
    const d2 = distSq3(mesh.vertices[i].pos, targetPos);
    if (d2 < bestDistSq) {
      bestDistSq = d2;
      bestIdx = i;
    }
  }
  if (bestIdx < 0) {
    bestIdx = 0;
    bestDistSq = distSq3(mesh.vertices[0].pos, targetPos);
  }
  const normals = computeSmoothVertexNormalsMap(mesh);
  const v = mesh.vertices[bestIdx];
  return {
    index: bestIdx,
    vertexId: v.id,
    pos: [v.pos[0], v.pos[1], v.pos[2]],
    normal: normals[bestIdx] ?? [0, 1, 0],
    distance: Math.sqrt(bestDistSq),
  };
}

/**
 * Slides vertex `vertexIndex` toward `targetPos` without passing through surrounding neighbor
 * vertices. Whenever the slide would cross or come closer than `minGap` to a neighbor ahead
 * along the slide direction, that neighbor is pushed forward maintaining `minGap` clearance,
 * cascading across neighbor rings up to `maxPushDepth`.
 */
export function slideMeshVertexNoPass(
  mesh: MeshData,
  vertexIndex: number,
  targetPos: Vec3,
  options?: {
    factor?: number;
    minGap?: number;
    maxPushDepth?: number;
    constraint?: 'surface' | 'free';
    surfaceMesh?: MeshData;
    surfaceOffset?: number;
  }
): { mesh: MeshData; movedPosition: Vec3; pushedCount: number } {
  const n = mesh.vertices.length;
  if (n === 0 || vertexIndex < 0 || vertexIndex >= n) {
    return { mesh, movedPosition: [0, 0, 0], pushedCount: 0 };
  }

  const factor = Math.max(0, Math.min(1, Number.isFinite(options?.factor) ? options!.factor! : 1));
  const minGap = Math.max(0.001, Number.isFinite(options?.minGap) ? options!.minGap! : 0.025);
  const maxPushDepth = Math.max(1, Math.min(12, Math.round(options?.maxPushDepth ?? 6)));
  const constraint = options?.constraint ?? 'surface';
  const surfOff = Math.max(0, Number.isFinite(options?.surfaceOffset) ? options!.surfaceOffset! : 0.02);
  const surfaceTris =
    options?.surfaceMesh && options.surfaceMesh.faces.length > 0
      ? buildSurfaceTriangles(options.surfaceMesh)
      : [];

  const normals = computeSmoothVertexNormalsMap(mesh);
  const idToIdx = new Map<number, number>();
  for (let i = 0; i < n; i++) idToIdx.set(mesh.vertices[i].id, i);

  // Build undirected edge adjacency list
  const adjSets: Set<number>[] = Array.from({ length: n }, () => new Set<number>());
  for (const f of mesh.faces) {
    const len = f.vertIds.length;
    for (let i = 0; i < len; i++) {
      const a = idToIdx.get(f.vertIds[i]);
      const b = idToIdx.get(f.vertIds[(i + 1) % len]);
      if (a === undefined || b === undefined || a === b) continue;
      adjSets[a].add(b);
      adjSets[b].add(a);
    }
  }
  const adj: number[][] = adjSets.map((s) => Array.from(s));

  const positions: Vec3[] = mesh.vertices.map((v) => [v.pos[0], v.pos[1], v.pos[2]]);
  const liftAboveSurface = (pos: Vec3): Vec3 => {
    if (surfaceTris.length === 0) return pos;
    const hit = findClosestSurfaceHit(surfaceTris, pos);
    const signed = dot3(sub3(pos, hit.pos), hit.normal);
    if (signed < surfOff) {
      return add3(pos, scale3(hit.normal, surfOff - signed));
    }
    return pos;
  };

  const oldStart = positions[vertexIndex];
  let rawDelta = scale3(sub3(targetPos, oldStart), factor);
  if (constraint === 'surface') {
    const nrm =
      surfaceTris.length > 0
        ? findClosestSurfaceHit(surfaceTris, oldStart).normal
        : normals[vertexIndex];
    const tang = projectToTangent(rawDelta, nrm);
    if (len3(tang) > 1e-5) {
      rawDelta = tang;
    }
  }

  if (len3(rawDelta) < 1e-5) {
    return {
      mesh,
      movedPosition: [oldStart[0], oldStart[1], oldStart[2]],
      pushedCount: 0,
    };
  }

  const newStart = liftAboveSurface(add3(oldStart, rawDelta));
  positions[vertexIndex] = newStart;
  const startMove = sub3(newStart, oldStart);
  const startMoveLen = len3(startMove);
  if (startMoveLen < 1e-5) {
    return {
      mesh,
      movedPosition: [oldStart[0], oldStart[1], oldStart[2]],
      pushedCount: 0,
    };
  }

  const visited = new Set<number>([vertexIndex]);
  const movedSet = new Set<number>([vertexIndex]);
  const parent = new Map<number, number>();
  const queue: Array<{ idx: number; oldPos: Vec3; dir: Vec3; depth: number }> = [
    { idx: vertexIndex, oldPos: oldStart, dir: scale3(startMove, 1 / startMoveLen), depth: 0 },
  ];
  let pushedCount = 0;

  while (queue.length > 0 && visited.size <= n) {
    const curr = queue.shift()!;
    if (curr.depth >= maxPushDepth) continue;
    const uNew = positions[curr.idx];
    const uDir = curr.dir;

    for (const w of adj[curr.idx]) {
      if (w === parent.get(curr.idx) || visited.has(w)) continue;
      const wOld = positions[w];
      const rOld = sub3(wOld, curr.oldPos);
      const rNew = sub3(wOld, uNew);
      const projOld = dot3(rOld, uDir);
      const projNew = dot3(rNew, uDir);
      const distOldSq = dot3(rOld, rOld);
      const distNewSq = dot3(rNew, rNew);
      const distNew = Math.sqrt(distNewSq);

      const wouldCross = projOld >= -1e-4 && projNew < minGap;
      const tooClose = distNew < minGap && distNewSq < distOldSq;
      if (!wouldCross && !tooClose) continue;

      let pushVec: Vec3;
      if (wouldCross) {
        const pushDist = Math.max(0, minGap - projNew);
        pushVec = scale3(uDir, pushDist);
      } else {
        const outDir: Vec3 = distNew > 1e-5 ? scale3(rNew, 1 / distNew) : uDir;
        pushVec = scale3(outDir, Math.max(0, minGap - distNew));
      }

      if (constraint === 'surface') {
        const wNorm =
          surfaceTris.length > 0
            ? findClosestSurfaceHit(surfaceTris, wOld).normal
            : normals[w];
        const tangPush = projectToTangent(pushVec, wNorm);
        if (len3(tangPush) > 1e-5) pushVec = tangPush;
      }

      let wNew = add3(wOld, pushVec);
      if (wouldCross) {
        const rem = minGap - dot3(sub3(wNew, uNew), uDir);
        if (rem > 1e-4) {
          wNew = add3(wNew, scale3(uDir, rem));
        }
      }
      wNew = liftAboveSurface(wNew);

      const actualMove = sub3(wNew, wOld);
      const actualLen = len3(actualMove);
      if (actualLen < 1e-5) continue;

      positions[w] = wNew;
      visited.add(w);
      movedSet.add(w);
      parent.set(w, curr.idx);
      pushedCount++;
      queue.push({
        idx: w,
        oldPos: wOld,
        dir: scale3(actualMove, 1 / actualLen),
        depth: curr.depth + 1,
      });
    }
  }

  // Stabilization pass: maintain minimum gap on edges touching moved vertices
  const minGapSq = minGap * minGap * 0.85;
  for (let pass = 0; pass < 2; pass++) {
    for (const u of movedSet) {
      const pu = positions[u];
      for (const w of adj[u]) {
        if (w === vertexIndex) continue;
        const pw = positions[w];
        const diff = sub3(pw, pu);
        const d2 = dot3(diff, diff);
        if (d2 >= minGapSq) continue;
        const d = Math.sqrt(d2);
        const dir: Vec3 = d > 1e-5 ? scale3(diff, 1 / d) : normals[u];
        const push = minGap * 0.94 - d;
        positions[w] = liftAboveSurface(add3(pw, scale3(dir, push)));
      }
    }
  }

  const nextVerts = mesh.vertices.map((v, i) =>
    movedSet.has(i) ||
    Math.abs(positions[i][0] - v.pos[0]) > 1e-6 ||
    Math.abs(positions[i][1] - v.pos[1]) > 1e-6 ||
    Math.abs(positions[i][2] - v.pos[2]) > 1e-6
      ? { ...v, pos: positions[i] }
      : v
  );

  return {
    mesh: {
      ...mesh,
      vertices: nextVerts,
    },
    movedPosition: [positions[vertexIndex][0], positions[vertexIndex][1], positions[vertexIndex][2]],
    pushedCount,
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

export type GeometryEvalProgressCallback = (info: {
  progress: number;
  label: string;
  detail?: string;
}) => void;

interface PrecomputedRepeatResult {
  outputs: Record<string, EvalValue | undefined>;
  previewCurves: PreviewCurveEntry[];
}

interface CapturedRepeatZoneInput {
  node: GeometryNode;
  items: RepeatZoneItem[];
  iterations: number;
  runCount: number;
  state: Record<string, EvalValue | undefined>;
}

export interface GeometryEvalContext {
  faceGroups?: FaceGroup[];
  /** Optional progress callback for UI progress bars (0..100). */
  onProgress?: GeometryEvalProgressCallback;
  /** Skip reading/writing the top-level reference evaluation cache. */
  skipCache?: boolean;
  /** Internal Repeat Zone state passed across iterations. */
  repeatState?: Record<string, EvalValue | undefined>;
  repeatIteration?: number;
  repeatTotal?: number;
  repeatOutputItems?: RepeatZoneItem[];
  repeatOutputsCollector?: Record<string, EvalValue | undefined>;
  isRepeatPass?: boolean;
  /** Internal precomputed Repeat Zone outputs used by evaluateGeometryNodeGraphAsync. */
  precomputedRepeatOutputs?: Map<string, PrecomputedRepeatResult>;
  /** Internal pause target so async evaluator can capture upstream Repeat Zone inputs. */
  repeatZonePauseId?: string;
  capturedRepeatInput?: CapturedRepeatZoneInput;
}

interface GeoEvalCacheEntry {
  nodes: GeometryNode[];
  links: GeometryLink[];
  baseMesh: MeshData | undefined;
  faceGroups: FaceGroup[] | undefined;
  result: GeometryEvalResult;
}

const MAX_GEO_EVAL_CACHE = 4;
const topLevelEvalCache: GeoEvalCacheEntry[] = [];

export function getCachedGeometryEval(
  nodes: GeometryNode[],
  links: GeometryLink[],
  baseMesh?: MeshData,
  faceGroups?: FaceGroup[]
): GeometryEvalResult | null {
  for (let i = topLevelEvalCache.length - 1; i >= 0; i--) {
    const entry = topLevelEvalCache[i];
    if (
      entry.nodes === nodes &&
      entry.links === links &&
      entry.baseMesh === baseMesh &&
      entry.faceGroups === faceGroups
    ) {
      return entry.result;
    }
  }
  return null;
}

function storeCachedGeometryEval(
  nodes: GeometryNode[],
  links: GeometryLink[],
  baseMesh: MeshData | undefined,
  faceGroups: FaceGroup[] | undefined,
  result: GeometryEvalResult
): void {
  const existingIdx = topLevelEvalCache.findIndex(
    (entry) =>
      entry.nodes === nodes &&
      entry.links === links &&
      entry.baseMesh === baseMesh &&
      entry.faceGroups === faceGroups
  );
  if (existingIdx >= 0) {
    topLevelEvalCache.splice(existingIdx, 1);
  }
  topLevelEvalCache.push({ nodes, links, baseMesh, faceGroups, result });
  if (topLevelEvalCache.length > MAX_GEO_EVAL_CACHE) {
    topLevelEvalCache.shift();
  }
}

/** Returns true for graphs likely to take noticeable time on mobile devices. */
export function isHeavyGeometryGraph(nodes: GeometryNode[] | undefined): boolean {
  if (!nodes || nodes.length === 0) return false;
  if (nodes.length >= 10) return true;
  for (const n of nodes) {
    if (
      n.type === 'repeatZone' ||
      n.type === 'resolveCurveOverlap' ||
      n.type === 'recursiveBranches' ||
      n.type === 'pineTiers'
    ) {
      return true;
    }
  }
  return false;
}

const MAX_REPEAT_ITERATIONS = 64;
const MAX_REPEAT_VERTS = 150000;

function compareScalarValues(
  a: number,
  b: number,
  op: NonNullable<GeometryNode['compareOp']>,
  epsilon = 0.001
): boolean {
  const eps = Math.max(0, Number.isFinite(epsilon) ? epsilon : 0.001);
  switch (op) {
    case 'lessThan':
      return a < b;
    case 'lessEqual':
      return a <= b;
    case 'greaterThan':
      return a > b;
    case 'greaterEqual':
      return a >= b;
    case 'equal':
      return Math.abs(a - b) <= eps;
    case 'notEqual':
      return Math.abs(a - b) > eps;
  }
}

function compareIntValues(
  a: number,
  b: number,
  op: NonNullable<GeometryNode['compareOp']>
): boolean {
  const ia = Math.round(a);
  const ib = Math.round(b);
  switch (op) {
    case 'lessThan':
      return ia < ib;
    case 'lessEqual':
      return ia <= ib;
    case 'greaterThan':
      return ia > ib;
    case 'greaterEqual':
      return ia >= ib;
    case 'equal':
      return ia === ib;
    case 'notEqual':
      return ia !== ib;
  }
}

function getDefaultValueForKind(kind: GeometrySocketKind): EvalValue | undefined {
  switch (kind) {
    case 'geometry':
      return { kind: 'geometry', value: createEmptyMesh() };
    case 'curve':
      return undefined;
    case 'points':
      return { kind: 'points', value: [] };
    case 'number':
      return { kind: 'number', value: 0 };
    case 'vector':
      return { kind: 'vector', value: [0, 0, 0] };
    case 'boolean':
      return { kind: 'boolean', value: false };
  }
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
  const canUseCache =
    !context?.isRepeatPass &&
    !context?.skipCache &&
    !context?.onProgress &&
    !context?.repeatZonePauseId &&
    !context?.precomputedRepeatOutputs;
  if (canUseCache) {
    const cached = getCachedGeometryEval(nodes, links, baseMesh, context?.faceGroups);
    if (cached) return cached;
  }

  const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const nodeMap = new Map<string, GeometryNode>();
  nodes.forEach((n) => nodeMap.set(n.id, n));

  const incoming = new Map<string, GeometryLink>();
  links.forEach((l) => incoming.set(`${l.toNodeId}:${l.toSocket}`, l));

  const cache = new Map<string, EvalValue>();
  const repeatOutputsMap = new Map<string, Record<string, EvalValue | undefined>>();
  const surfaceEndCache = new Map<string, { endPoint: ScatterPoint; path: ScatterPoint[] }>();
  const nestedPreviewCurves: PreviewCurveEntry[] = [];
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
      if (v?.kind === 'number' && Number.isFinite(v.value)) return v.value;
      if (v?.kind === 'boolean') return v.value ? 1 : 0;
      return fallback;
    };

    const getBool = (inSocket: string, fallback: boolean): boolean => {
      const v = getInput(inSocket);
      if (v?.kind === 'boolean') return v.value;
      if (v?.kind === 'number' && Number.isFinite(v.value)) return Math.abs(v.value) > 1e-6;
      return fallback;
    };

    const getVec = (inSocket: string, fallback: Vec3): Vec3 => {
      const v = getInput(inSocket);
      if (v?.kind === 'vector') return [v.value[0], v.value[1], v.value[2]];
      return [fallback[0], fallback[1], fallback[2]];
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
      case 'geoSeed': {
        result = { kind: 'number', value: Math.round(node.seed ?? 1042) };
        break;
      }
      case 'geoRandomValue': {
        const dt = node.randomDataType ?? 'float';
        const seed = getNum('seed', node.seed ?? 1042);
        const id = getNum('id', node.randomId ?? 0);
        const rand = mulberry32(hashSeedAndId(seed, id));
        if (dt === 'boolean') {
          const prob = clamp01(getNum('probability', node.randomProbability ?? 0.5));
          result = { kind: 'boolean', value: rand() < prob };
        } else if (dt === 'vector') {
          const minV = getVec('minVec', node.vectorA ?? [0, 0, 0]);
          const maxV = getVec('maxVec', node.vectorB ?? [1, 1, 1]);
          result = {
            kind: 'vector',
            value: [
              minV[0] + rand() * (maxV[0] - minV[0]),
              minV[1] + rand() * (maxV[1] - minV[1]),
              minV[2] + rand() * (maxV[2] - minV[2]),
            ],
          };
        } else if (dt === 'int') {
          const lo = Math.round(getNum('min', node.value ?? 0));
          const hi = Math.round(getNum('max', node.valueB ?? 1));
          const a = Math.min(lo, hi);
          const b = Math.max(lo, hi);
          result = { kind: 'number', value: a + Math.floor(rand() * (b - a + 1)) };
        } else {
          const lo = getNum('min', node.value ?? 0);
          const hi = getNum('max', node.valueB ?? 1);
          result = { kind: 'number', value: lo + rand() * (hi - lo) };
        }
        break;
      }
      case 'wave1D': {
        const count = getNum('count', node.count ?? 6);
        const amp = getNum('amplitude', node.waveAmplitude ?? 0.09);
        const freq = getNum('frequency', node.waveFrequency ?? 1.5);
        const phase = getNum('phase', node.wavePhase ?? 0);
        const seed = getNum('seed', node.seed ?? 1042);
        const wave = computeWave1DPoints(
          count,
          amp,
          freq,
          phase,
          node.waveOctaves ?? 2,
          node.waveAxis ?? 'random',
          node.waveEnvelope ?? 'endsPinned',
          seed
        );
        result =
          socketId === 'value'
            ? { kind: 'number', value: wave.lastValue }
            : { kind: 'points', value: wave.points };
        break;
      }
      case 'getPointAtIndex': {
        const pts = getPts('points');
        if (pts.length === 0) {
          result =
            socketId === 'point'
              ? { kind: 'points', value: [] }
              : socketId === 'normal'
              ? { kind: 'vector', value: [0, 1, 0] }
              : { kind: 'vector', value: [0, 0, 0] };
          break;
        }
        const rawIdx = Math.round(getNum('index', node.pointIndex ?? 0));
        const idx =
          (node.indexWrapMode ?? 'wrap') === 'clamp'
            ? Math.max(0, Math.min(pts.length - 1, rawIdx))
            : ((rawIdx % pts.length) + pts.length) % pts.length;
        const picked = pts[idx];
        if (socketId === 'position') {
          result = { kind: 'vector', value: [picked.pos[0], picked.pos[1], picked.pos[2]] };
        } else if (socketId === 'normal') {
          const nrm = picked.normal ?? [0, 1, 0];
          result = { kind: 'vector', value: [nrm[0], nrm[1], nrm[2]] };
        } else {
          result = { kind: 'points', value: [picked] };
        }
        break;
      }
      case 'surfaceEndPoint': {
        const startPts = getPts('startPoint');
        const startPt: ScatterPoint = startPts[0] ?? { pos: [0, 0, 0], scale: 1, sun: 0, normal: [0, 1, 0] };
        const surface = getGeo('surface');
        const length = getNum('length', node.height ?? 0.95);
        const offset = getNum('surfaceOffset', node.surfaceOffset ?? 0.02);
        const seed = getNum('seed', node.seed ?? 1042);
        const cacheKey = `${nodeId}:__surf_end`;
        let computed = surfaceEndCache.get(cacheKey);
        if (!computed) {
          computed = computeSurfaceEndPointAndPath(
            startPt,
            surface,
            node.direction ?? [0, -1, 0],
            length,
            node.segments ?? 8,
            offset,
            node.jitter ?? 0.15,
            seed
          );
          surfaceEndCache.set(cacheKey, computed);
        }
        if (socketId === 'position') {
          result = {
            kind: 'vector',
            value: [
              computed.endPoint.pos[0],
              computed.endPoint.pos[1],
              computed.endPoint.pos[2],
            ],
          };
        } else if (socketId === 'path') {
          result = { kind: 'points', value: computed.path };
        } else {
          result = { kind: 'points', value: [computed.endPoint] };
        }
        break;
      }
      case 'vectorArray': {
        const a = getPts('a');
        const b = getPts('b');
        const vLink = getInput('vector');
        const singleVec = vLink?.kind === 'vector' ? ([vLink.value[0], vLink.value[1], vLink.value[2]] as Vec3) : undefined;
        result = {
          kind: 'points',
          value: combineVectorArrays(a, b, singleVec, node.vectorArrayMode ?? 'append'),
        };
        break;
      }
      case 'curveFromVectors': {
        const pts = getPts('points');
        const res = getNum('resolution', node.curveResolution ?? 10);
        const editorCurve = buildEditorCurveFromPoints(
          pts,
          node.editorCurveType ?? 'bezier',
          res,
          Boolean(node.curveCyclic)
        );
        result = {
          kind: 'curve',
          value: {
            spine: makeEmptySpine(),
            roots: null,
            branches: null,
            curves: [editorCurve],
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
      case 'resolveCurveOverlap': {
        const src = getCurve('curve');
        const existingBundle = getCurve('existingCurves');
        const surface = getGeo('surface');
        const clearance = getNum('clearance', node.minDistance ?? 0.095);
        const surfOff = getNum('surfaceOffset', node.surfaceOffset ?? 0.02);
        const candidates = src?.curves ?? [];
        const existingCurves = existingBundle?.curves ?? [];
        const resolved = resolveCurvesNonOverlap(candidates, existingCurves, surface, {
          mode: node.overlapMode ?? 'push',
          minDistance: clearance,
          surfaceOffset: surfOff,
          iterations: node.iterations ?? 10,
          pinStart: node.overlapPinStart ?? true,
          pinEnd: node.overlapPinEnd ?? false,
          normalDotThreshold: node.overlapNormalDot ?? 0.15,
        });
        if (socketId === 'hasOverlap') {
          result = { kind: 'boolean', value: resolved.hasOverlap };
        } else if (socketId === 'overlapCount') {
          result = { kind: 'number', value: resolved.overlapCount };
        } else if (socketId === 'allCurves') {
          result = {
            kind: 'curve',
            value: {
              spine: existingBundle?.spine ?? src?.spine ?? makeEmptySpine(),
              roots: existingBundle?.roots ?? null,
              branches: existingBundle?.branches ?? null,
              curves: resolved.allCurves,
            },
          };
        } else {
          result = src
            ? {
                kind: 'curve',
                value: {
                  ...cloneBundle(src),
                  curves: resolved.curves,
                },
              }
            : undefined;
        }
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
      case 'compareNode': {
        const dt = node.compareDataType ?? 'float';
        const op = node.compareOp ?? 'greaterThan';
        const eps = getNum('epsilon', node.compareEpsilon ?? 0.001);
        let boolRes = false;
        if (dt === 'float') {
          const a = getNum('a', node.value ?? 0);
          const b = getNum('b', node.valueB ?? 0);
          boolRes = compareScalarValues(a, b, op, eps);
        } else if (dt === 'int') {
          const a = getNum('a', node.value ?? 0);
          const b = getNum('b', node.valueB ?? 0);
          boolRes = compareIntValues(a, b, op);
        } else {
          const mode = node.compareVectorMode ?? 'element';
          const va = getVec('vectorA', node.vectorA ?? [0, 0, 0]);
          const vb = getVec('vectorB', node.vectorB ?? [0, 0, 0]);
          if (mode === 'element') {
            boolRes =
              compareScalarValues(va[0], vb[0], op, eps) &&
              compareScalarValues(va[1], vb[1], op, eps) &&
              compareScalarValues(va[2], vb[2], op, eps);
          } else if (mode === 'length') {
            const la = Math.hypot(va[0], va[1], va[2]);
            const lb = Math.hypot(vb[0], vb[1], vb[2]);
            boolRes = compareScalarValues(la, lb, op, eps);
          } else if (mode === 'average') {
            const aa = (va[0] + va[1] + va[2]) / 3;
            const ab = (vb[0] + vb[1] + vb[2]) / 3;
            boolRes = compareScalarValues(aa, ab, op, eps);
          } else if (mode === 'dotProduct') {
            const dot = va[0] * vb[0] + va[1] * vb[1] + va[2] * vb[2];
            const c = getNum('c', node.compareC ?? 0);
            boolRes = compareScalarValues(dot, c, op, eps);
          } else {
            // direction: compare angle between normalized vectors against threshold (degrees)
            const la = Math.hypot(va[0], va[1], va[2]);
            const lb = Math.hypot(vb[0], vb[1], vb[2]);
            const thresholdRad =
              (Math.max(0, Math.min(180, getNum('angle', node.compareAngleDeg ?? 5))) * Math.PI) /
              180;
            if (la < 1e-8 || lb < 1e-8) {
              boolRes = op === 'notEqual';
            } else {
              const cosAng = Math.max(
                -1,
                Math.min(1, (va[0] * vb[0] + va[1] * vb[1] + va[2] * vb[2]) / (la * lb))
              );
              const ang = Math.acos(cosAng);
              boolRes = compareScalarValues(ang, thresholdRad, op, 1e-5);
            }
          }
        }
        result = { kind: 'boolean', value: boolRes };
        break;
      }
      case 'switchNode': {
        const dt: GeometrySocketKind = node.switchDataType ?? 'geometry';
        const cond = getBool('switch', Boolean(node.switchValue));
        const chosenSocket = cond ? 'true' : 'false';
        const link = incoming.get(`${nodeId}:${chosenSocket}`);
        // Lazy evaluation: only evaluate the active branch (just like Blender Switch!)
        if (link) {
          const branchVal = evalSocket(link.fromNodeId, link.fromSocket);
          if (branchVal) {
            if (dt === 'number' && branchVal.kind === 'boolean') {
              result = { kind: 'number', value: branchVal.value ? 1 : 0 };
            } else if (dt === 'boolean' && branchVal.kind === 'number') {
              result = { kind: 'boolean', value: Math.abs(branchVal.value) > 1e-6 };
            } else if (branchVal.kind === dt) {
              result = branchVal;
            }
          }
        } else {
          if (dt === 'number') {
            result = { kind: 'number', value: cond ? (node.valueB ?? 1) : (node.value ?? 0) };
          } else if (dt === 'boolean') {
            result = { kind: 'boolean', value: cond ? Boolean(node.boolTrue ?? true) : Boolean(node.boolFalse ?? false) };
          } else if (dt === 'vector') {
            const vec = cond ? (node.vectorB ?? [1, 1, 1]) : (node.vectorA ?? [0, 0, 0]);
            result = { kind: 'vector', value: [vec[0], vec[1], vec[2]] };
          } else {
            result = getDefaultValueForKind(dt);
          }
        }
        break;
      }
      case 'repeatZoneInput': {
        if (socketId === 'iteration') {
          result = { kind: 'number', value: context?.repeatIteration ?? 0 };
        } else if (socketId === 'iterations') {
          result = { kind: 'number', value: context?.repeatTotal ?? 0 };
        } else {
          result = context?.repeatState?.[socketId];
        }
        break;
      }
      case 'repeatZoneOutput': {
        result = getInput(socketId);
        break;
      }
      case 'repeatZone': {
        const outCacheKey = `${nodeId}:__repeat_outputs`;
        let cachedOutputs = repeatOutputsMap.get(outCacheKey);
        if (!cachedOutputs) {
          const items = getRepeatZoneItems(node);
          const iterations = Math.max(
            0,
            Math.min(MAX_REPEAT_ITERATIONS, Math.round(getNum('iterations', node.iterations ?? 3)))
          );
          const runCount =
            typeof node.inspectionIndex === 'number' &&
            Number.isFinite(node.inspectionIndex) &&
            node.inspectionIndex >= 0
              ? Math.min(iterations, Math.floor(node.inspectionIndex) + 1)
              : iterations;

          const state: Record<string, EvalValue | undefined> = {};
          for (const item of items) {
            const incomingVal = getInput(item.id);
            if (incomingVal) {
              if (item.kind === 'number' && incomingVal.kind === 'boolean') {
                state[item.id] = { kind: 'number', value: incomingVal.value ? 1 : 0 };
              } else if (item.kind === 'boolean' && incomingVal.kind === 'number') {
                state[item.id] = { kind: 'boolean', value: Math.abs(incomingVal.value) > 1e-6 };
              } else if (incomingVal.kind === item.kind) {
                state[item.id] = incomingVal;
              } else {
                state[item.id] = getDefaultValueForKind(item.kind);
              }
            } else {
              state[item.id] = getDefaultValueForKind(item.kind);
            }
          }

          const childNodes = node.childNodes ?? [];
          const childLinks = node.childLinks ?? [];
          const hasChildOut = childNodes.some((c) => c.type === 'repeatZoneOutput');

          const precomputed = context?.precomputedRepeatOutputs?.get(nodeId);
          if (precomputed) {
            cachedOutputs = precomputed.outputs;
            if (precomputed.previewCurves.length > 0) {
              for (const entry of precomputed.previewCurves) {
                nestedPreviewCurves.push(entry);
              }
            }
            repeatOutputsMap.set(outCacheKey, cachedOutputs);
          } else if (context?.repeatZonePauseId === nodeId) {
            context.capturedRepeatInput = {
              node,
              items,
              iterations,
              runCount,
              state,
            };
            cachedOutputs = {};
            repeatOutputsMap.set(outCacheKey, cachedOutputs);
          } else if (hasChildOut && runCount > 0) {
            for (let iter = 0; iter < runCount; iter++) {
              const collector: Record<string, EvalValue | undefined> = {};
              const passRes = evaluateGeometryNodeGraph(childNodes, childLinks, baseMesh, {
                faceGroups: context?.faceGroups,
                repeatState: state,
                repeatIteration: iter,
                repeatTotal: iterations,
                repeatOutputItems: items,
                repeatOutputsCollector: collector,
                isRepeatPass: true,
              });
              let exceededCap = false;
              for (const item of items) {
                const nextVal = collector[item.id];
                if (nextVal !== undefined) {
                  if (nextVal.kind === 'geometry' && nextVal.value.vertices.length > MAX_REPEAT_VERTS) {
                    exceededCap = true;
                  }
                  state[item.id] = nextVal;
                } else {
                  state[item.id] = getDefaultValueForKind(item.kind);
                }
              }
              // Surface Curve Viewer debug overlays from EVERY iteration with unique IDs
              if (passRes.previewCurves.length > 0) {
                for (const entry of passRes.previewCurves) {
                  nestedPreviewCurves.push({
                    ...entry,
                    nodeId: `${entry.nodeId}__i${iter}`,
                  });
                }
              }
              if (exceededCap) break;
            }
          }

          if (!repeatOutputsMap.has(outCacheKey)) {
            cachedOutputs = state;
            repeatOutputsMap.set(outCacheKey, cachedOutputs);
          }
        }
        result = cachedOutputs![socketId];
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
        const baseLoc = node.location ?? [0, 0, 0];
        const baseRot = node.rotation ?? [0, 0, 0];
        const baseScale = node.scale ?? [1, 1, 1];
        const locY = getNum('offsetY', baseLoc[1]);
        const rotY = getNum('rotY', baseRot[1]);
        const hasScaleLink = incoming.has(`${nodeId}:scale`);
        const scaleVal = hasScaleLink ? Math.max(0.01, getNum('scale', baseScale[0])) : 1;
        const finalScale: [number, number, number] = hasScaleLink
          ? [scaleVal, scaleVal, scaleVal]
          : baseScale;
        result = {
          kind: 'geometry',
          value: transformMeshData(
            src,
            [baseLoc[0], locY, baseLoc[2]],
            [baseRot[0], rotY, baseRot[2]],
            finalScale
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
      case 'duplicateFaces': {
        const src = getGeo('geometry');
        const scale = getNum('scale', node.value ?? 1.04);
        const offset = getNum('normalOffset', node.normalOffset ?? 0.025);
        result = { kind: 'geometry', value: duplicateMeshFaces(src, scale, offset) };
        break;
      }
      case 'getCurveAtIndex': {
        const src = getCurve('curves');
        const list = src?.curves ?? [];
        if (socketId === 'count') {
          result = { kind: 'number', value: list.length };
          break;
        }
        if (list.length === 0) {
          result = {
            kind: 'curve',
            value: { spine: makeEmptySpine(), roots: null, branches: null, curves: [] },
          };
          break;
        }
        const rawIdx = Math.round(getNum('index', node.pointIndex ?? 0));
        const idx =
          (node.indexWrapMode ?? 'wrap') === 'clamp'
            ? Math.max(0, Math.min(list.length - 1, rawIdx))
            : ((rawIdx % list.length) + list.length) % list.length;
        result = {
          kind: 'curve',
          value: {
            spine: makeEmptySpine(),
            roots: null,
            branches: null,
            curves: [list[idx]],
          },
        };
        break;
      }
      case 'findNearestVertex': {
        const mesh = getGeo('geometry');
        const targetPts = getPts('point');
        const targetPos: Vec3 =
          targetPts.length > 0
            ? targetPts[0].pos
            : getVec('position', node.vectorA ?? [0, 0, 0]);
        const excludePts = getPts('excludePoints');
        const excluded = new Set<number>();
        for (const p of excludePts) {
          if (typeof p.vertexIndex === 'number' && p.vertexIndex >= 0) {
            excluded.add(p.vertexIndex);
          }
        }
        const nearest = findNearestMeshVertex(mesh, targetPos, excluded.size > 0 ? excluded : undefined);
        if (socketId === 'index') {
          result = { kind: 'number', value: nearest.index };
        } else if (socketId === 'vertexId') {
          result = { kind: 'number', value: nearest.vertexId };
        } else if (socketId === 'distance') {
          result = { kind: 'number', value: nearest.distance };
        } else if (socketId === 'point') {
          result = {
            kind: 'points',
            value:
              nearest.index >= 0
                ? [
                    {
                      pos: nearest.pos,
                      normal: nearest.normal,
                      scale: 1,
                      sun: 0,
                      vertexIndex: nearest.index,
                    },
                  ]
                : [],
          };
        } else {
          result = { kind: 'vector', value: nearest.pos };
        }
        break;
      }
      case 'slideVertex': {
        const mesh = getGeo('geometry');
        const vIdx = Math.round(getNum('vertexIndex', node.pointIndex ?? 0));
        const targetPts = getPts('point');
        const targetPos: Vec3 =
          targetPts.length > 0
            ? targetPts[0].pos
            : getVec('target', node.vectorA ?? [0, 0, 0]);
        const factor = getNum('factor', node.slideFactor ?? 1.0);
        const minGap = getNum('minGap', node.minDistance ?? 0.025);
        const surface = getGeo('surface');
        const surfOff = getNum('surfaceOffset', node.surfaceOffset ?? 0.02);
        const slid = slideMeshVertexNoPass(mesh, vIdx, targetPos, {
          factor,
          minGap,
          maxPushDepth: node.iterations ?? 6,
          constraint: node.slideConstraint ?? 'surface',
          surfaceMesh: surface.faces.length > 0 ? surface : undefined,
          surfaceOffset: surfOff,
        });
        if (socketId === 'movedPosition') {
          result = { kind: 'vector', value: slid.movedPosition };
        } else if (socketId === 'pushedCount') {
          result = { kind: 'number', value: slid.pushedCount };
        } else {
          result = { kind: 'geometry', value: slid.mesh };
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

  // If evaluating inside a Repeat Zone pass, collect Repeat Output sockets instead of Group Output.
  if (context?.isRepeatPass && context.repeatOutputsCollector) {
    const repeatOutNode = nodes.find((n) => n.type === 'repeatZoneOutput');
    if (repeatOutNode) {
      for (const item of context.repeatOutputItems ?? []) {
        context.repeatOutputsCollector[item.id] = evalSocket(repeatOutNode.id, item.id);
      }
    }
  }

  const outputNode = context?.isRepeatPass ? undefined : nodes.find((n) => n.type === 'groupOutput');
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
  const previewCurves: PreviewCurveEntry[] = [...nestedPreviewCurves];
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
  const evalResult: GeometryEvalResult = {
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
  if (!context?.isRepeatPass && !context?.repeatZonePauseId && !context?.skipCache) {
    storeCachedGeometryEval(nodes, links, baseMesh, context?.faceGroups, evalResult);
  }
  return evalResult;
}

function yieldFrame(): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, 0);
  });
}

/**
 * Asynchronous Geometry Node evaluator that yields to the browser between Repeat Zone
 * iterations, reports real 0..100 progress via `context.onProgress`, and warms the
 * top-level reference cache so subsequent React/Viewport renders are instant.
 */
export async function evaluateGeometryNodeGraphAsync(
  nodes: GeometryNode[],
  links: GeometryLink[],
  baseMesh?: MeshData,
  context?: Omit<GeometryEvalContext, 'precomputedRepeatOutputs' | 'repeatZonePauseId' | 'capturedRepeatInput'>
): Promise<GeometryEvalResult> {
  const onProgress = context?.onProgress;
  if (!context?.skipCache) {
    const cached = getCachedGeometryEval(nodes, links, baseMesh, context?.faceGroups);
    if (cached) {
      onProgress?.({ progress: 100, label: 'Evaluasi selesai', detail: `${cached.stats.primaryVerts} verts` });
      return cached;
    }
  }

  onProgress?.({
    progress: 5,
    label: 'Evaluasi Geometry Nodes',
    detail: `Menyiapkan ${nodes.length} node…`,
  });
  await yieldFrame();

  const repeatZones = nodes.filter((n) => n.type === 'repeatZone');
  const precomputed = new Map<string, PrecomputedRepeatResult>();

  if (repeatZones.length > 0) {
    for (let zIdx = 0; zIdx < repeatZones.length; zIdx++) {
      const rz = repeatZones[zIdx];
      const probeCtx: GeometryEvalContext = {
        faceGroups: context?.faceGroups,
        precomputedRepeatOutputs: precomputed,
        repeatZonePauseId: rz.id,
        skipCache: true,
      };
      evaluateGeometryNodeGraph(nodes, links, baseMesh, probeCtx);

      const captured = probeCtx.capturedRepeatInput;
      if (!captured) continue;

      const { items, iterations, runCount, state } = captured;
      const childNodes = rz.childNodes ?? [];
      const childLinks = rz.childLinks ?? [];
      const hasChildOut = childNodes.some((c) => c.type === 'repeatZoneOutput');
      const rzPreviews: PreviewCurveEntry[] = [];

      const zoneBase = 10 + (80 * zIdx) / repeatZones.length;
      const zoneSpan = 80 / repeatZones.length;

      if (hasChildOut && runCount > 0) {
        for (let iter = 0; iter < runCount; iter++) {
          const iterPct = zoneBase + zoneSpan * ((iter + 1) / runCount);
          onProgress?.({
            progress: iterPct,
            label: 'Evaluasi Geometry Nodes',
            detail: `${rz.name} (${iter + 1}/${runCount})`,
          });
          await yieldFrame();

          const collector: Record<string, EvalValue | undefined> = {};
          const passRes = evaluateGeometryNodeGraph(childNodes, childLinks, baseMesh, {
            faceGroups: context?.faceGroups,
            repeatState: state,
            repeatIteration: iter,
            repeatTotal: iterations,
            repeatOutputItems: items,
            repeatOutputsCollector: collector,
            isRepeatPass: true,
            skipCache: true,
          });
          let exceededCap = false;
          for (const item of items) {
            const nextVal = collector[item.id];
            if (nextVal !== undefined) {
              if (nextVal.kind === 'geometry' && nextVal.value.vertices.length > MAX_REPEAT_VERTS) {
                exceededCap = true;
              }
              state[item.id] = nextVal;
            } else {
              state[item.id] = getDefaultValueForKind(item.kind);
            }
          }
          if (passRes.previewCurves.length > 0) {
            for (const entry of passRes.previewCurves) {
              rzPreviews.push({
                ...entry,
                nodeId: `${entry.nodeId}__i${iter}`,
              });
            }
          }
          if (exceededCap) break;
        }
      }

      precomputed.set(rz.id, { outputs: state, previewCurves: rzPreviews });
    }
  }

  onProgress?.({
    progress: 92,
    label: 'Evaluasi Geometry Nodes',
    detail: 'Menggabungkan mesh akhir…',
  });
  await yieldFrame();

  const finalResult = evaluateGeometryNodeGraph(nodes, links, baseMesh, {
    faceGroups: context?.faceGroups,
    precomputedRepeatOutputs: precomputed.size > 0 ? precomputed : undefined,
    skipCache: context?.skipCache,
  });

  onProgress?.({
    progress: 100,
    label: 'Evaluasi selesai',
    detail: `${finalResult.stats.primaryVerts} verts`,
  });
  return finalResult;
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
  const strandLength = options?.strandLength ?? 0.95;
  const rzId = 'hair-repeat';

  const nodes: GeometryNode[] = [
    {
      id: 'hair-seed',
      type: 'geoSeed',
      name: 'Seed (Global)',
      seed,
    },
    {
      id: 'hair-rand-count',
      type: 'geoRandomValue',
      name: 'Random Count (8–10)',
      randomDataType: 'int',
      value: 8,
      valueB: 10,
      randomId: 0,
      seed,
    },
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
      count: 10,
      startT: 0,
      endT: 1,
      radialOffset: 0,
      radialCount: 1,
      includeTip: false,
    },
    {
      id: rzId,
      type: 'repeatZone',
      name: 'Repeat Zone (Hair Strands)',
      iterations: 9,
      repeatItems: [
        { id: 'geometry', name: 'Geometry', kind: 'geometry' },
        { id: 'startPoints', name: 'Start Points', kind: 'points' },
        { id: 'surface', name: 'Surface (FG)', kind: 'geometry' },
        { id: 'seed', name: 'Seed', kind: 'number' },
        { id: 'curves', name: 'Curves (History)', kind: 'curve' },
      ],
      childNodes: [
        { id: `${rzId}-in`, type: 'repeatZoneInput', name: 'Repeat Input' },
        {
          id: `${rzId}-start`,
          type: 'getPointAtIndex',
          name: 'Get Start Point (Loop Index)',
          pointIndex: 0,
          indexWrapMode: 'wrap',
        },
        {
          id: `${rzId}-rand-seed`,
          type: 'geoRandomValue',
          name: 'Random Strand Seed',
          randomDataType: 'int',
          value: 1,
          valueB: 9999,
          randomId: 0,
          seed,
        },
        {
          id: `${rzId}-wave`,
          type: 'wave1D',
          name: 'Wave 1D (Random)',
          count: 5,
          waveAxis: 'random',
          waveAmplitude: 0.08,
          waveFrequency: 1.4,
          wavePhase: 0,
          waveOctaves: 2,
          waveEnvelope: 'endsPinned',
          seed,
        },
        {
          id: `${rzId}-arr-1`,
          type: 'vectorArray',
          name: 'Array of Vector (Start + Wave)',
          vectorArrayMode: 'append',
        },
        {
          id: `${rzId}-end`,
          type: 'surfaceEndPoint',
          name: 'Surface End Point (No-Clip)',
          direction: [0, -1, 0],
          height: strandLength,
          segments: 8,
          surfaceOffset: 0.02,
          jitter: 0.2,
          seed,
        },
        {
          id: `${rzId}-arr-2`,
          type: 'vectorArray',
          name: 'Array of Vector (+ End Point)',
          vectorArrayMode: 'bridgeEnd',
        },
        {
          id: `${rzId}-curve`,
          type: 'curveFromVectors',
          name: 'Bezier Curve (Editor API)',
          editorCurveType: 'bezier',
          curveResolution: 10,
          curveCyclic: false,
        },
        {
          id: `${rzId}-overlap`,
          type: 'resolveCurveOverlap',
          name: 'Curve Non-Overlap (Face Normal)',
          overlapMode: 'push',
          minDistance: 0.095,
          surfaceOffset: 0.02,
          iterations: 10,
          overlapPinStart: true,
          overlapPinEnd: false,
          overlapNormalDot: 0.15,
        },
        {
          id: `${rzId}-preview`,
          type: 'curvePreview',
          name: 'Viewer: Helai (Kuning)',
          previewColor: '#facc15',
          showPreviewPoints: true,
          showPreviewHandles: false,
          previewEnabled: true,
          previewOnTop: true,
        },
        {
          id: `${rzId}-plane`,
          type: 'curveToMesh',
          name: 'Curve to Mesh (Plane)',
          curveProfile: 'plane',
          curveDepth: 0.02,
          curveExtrude: 0.07,
          curveTaperStart: 0.72,
          curveTaper: 0.1,
          curveResolution: 10,
          radialSegments: 4,
          capBottom: false,
        },
        {
          id: `${rzId}-join`,
          type: 'joinGeometry',
          name: 'Join Geometry (Accumulate)',
        },
        { id: `${rzId}-out`, type: 'repeatZoneOutput', name: 'Repeat Output' },
      ],
      childLinks: [
        { id: 'hr-l1', fromNodeId: `${rzId}-in`, fromSocket: 'startPoints', toNodeId: `${rzId}-start`, toSocket: 'points' },
        { id: 'hr-l2', fromNodeId: `${rzId}-in`, fromSocket: 'iteration', toNodeId: `${rzId}-start`, toSocket: 'index' },
        { id: 'hr-l3', fromNodeId: `${rzId}-in`, fromSocket: 'seed', toNodeId: `${rzId}-rand-seed`, toSocket: 'seed' },
        { id: 'hr-l4', fromNodeId: `${rzId}-in`, fromSocket: 'iteration', toNodeId: `${rzId}-rand-seed`, toSocket: 'id' },
        { id: 'hr-l5', fromNodeId: `${rzId}-rand-seed`, fromSocket: 'value', toNodeId: `${rzId}-wave`, toSocket: 'seed' },
        { id: 'hr-l6', fromNodeId: `${rzId}-start`, fromSocket: 'point', toNodeId: `${rzId}-arr-1`, toSocket: 'a' },
        { id: 'hr-l7', fromNodeId: `${rzId}-wave`, fromSocket: 'points', toNodeId: `${rzId}-arr-1`, toSocket: 'b' },
        { id: 'hr-l8', fromNodeId: `${rzId}-start`, fromSocket: 'point', toNodeId: `${rzId}-end`, toSocket: 'startPoint' },
        { id: 'hr-l9', fromNodeId: `${rzId}-in`, fromSocket: 'surface', toNodeId: `${rzId}-end`, toSocket: 'surface' },
        { id: 'hr-l10', fromNodeId: `${rzId}-rand-seed`, fromSocket: 'value', toNodeId: `${rzId}-end`, toSocket: 'seed' },
        { id: 'hr-l11', fromNodeId: `${rzId}-arr-1`, fromSocket: 'points', toNodeId: `${rzId}-arr-2`, toSocket: 'a' },
        { id: 'hr-l12', fromNodeId: `${rzId}-end`, fromSocket: 'endPoint', toNodeId: `${rzId}-arr-2`, toSocket: 'b' },
        { id: 'hr-l13', fromNodeId: `${rzId}-arr-2`, fromSocket: 'points', toNodeId: `${rzId}-curve`, toSocket: 'points' },
        { id: 'hr-l14', fromNodeId: `${rzId}-curve`, fromSocket: 'curve', toNodeId: `${rzId}-overlap`, toSocket: 'curve' },
        { id: 'hr-l14b', fromNodeId: `${rzId}-in`, fromSocket: 'curves', toNodeId: `${rzId}-overlap`, toSocket: 'existingCurves' },
        { id: 'hr-l14c', fromNodeId: `${rzId}-in`, fromSocket: 'surface', toNodeId: `${rzId}-overlap`, toSocket: 'surface' },
        { id: 'hr-l14d', fromNodeId: `${rzId}-overlap`, fromSocket: 'curve', toNodeId: `${rzId}-preview`, toSocket: 'curve' },
        { id: 'hr-l14e', fromNodeId: `${rzId}-overlap`, fromSocket: 'allCurves', toNodeId: `${rzId}-out`, toSocket: 'curves' },
        { id: 'hr-l15', fromNodeId: `${rzId}-preview`, fromSocket: 'curve', toNodeId: `${rzId}-plane`, toSocket: 'curve' },
        { id: 'hr-l16', fromNodeId: `${rzId}-in`, fromSocket: 'geometry', toNodeId: `${rzId}-join`, toSocket: 'geometryA' },
        { id: 'hr-l17', fromNodeId: `${rzId}-plane`, fromSocket: 'geometry', toNodeId: `${rzId}-join`, toSocket: 'geometryB' },
        { id: 'hr-l18', fromNodeId: `${rzId}-join`, fromSocket: 'geometry', toNodeId: `${rzId}-out`, toSocket: 'geometry' },
        { id: 'hr-l19', fromNodeId: `${rzId}-in`, fromSocket: 'startPoints', toNodeId: `${rzId}-out`, toSocket: 'startPoints' },
        { id: 'hr-l20', fromNodeId: `${rzId}-in`, fromSocket: 'surface', toNodeId: `${rzId}-out`, toSocket: 'surface' },
        { id: 'hr-l21', fromNodeId: `${rzId}-in`, fromSocket: 'seed', toNodeId: `${rzId}-out`, toSocket: 'seed' },
      ],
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
    { id: 'hl-rc-s', fromNodeId: 'hair-seed', fromSocket: 'seed', toNodeId: 'hair-rand-count', toSocket: 'seed' },
    { id: 'hl-fg', fromNodeId: 'hair-base', fromSocket: 'geometry', toNodeId: 'hair-face-group', toSocket: 'geometry' },
    { id: 'hl-pt', fromNodeId: 'hair-face-group', fromSocket: 'geometry', toNodeId: 'hair-parting', toSocket: 'geometry' },
    { id: 'hl-pt-s', fromNodeId: 'hair-seed', fromSocket: 'seed', toNodeId: 'hair-parting', toSocket: 'seed' },
    { id: 'hl-pv-pt', fromNodeId: 'hair-parting', fromSocket: 'curve', toNodeId: 'hair-preview-parting', toSocket: 'curve' },
    { id: 'hl-st', fromNodeId: 'hair-preview-parting', fromSocket: 'curve', toNodeId: 'hair-starts', toSocket: 'curve' },
    { id: 'hl-rz-it', fromNodeId: 'hair-rand-count', fromSocket: 'value', toNodeId: rzId, toSocket: 'iterations' },
    { id: 'hl-rz-sp', fromNodeId: 'hair-starts', fromSocket: 'points', toNodeId: rzId, toSocket: 'startPoints' },
    { id: 'hl-rz-sf', fromNodeId: 'hair-face-group', fromSocket: 'geometry', toNodeId: rzId, toSocket: 'surface' },
    { id: 'hl-rz-sd', fromNodeId: 'hair-seed', fromSocket: 'seed', toNodeId: rzId, toSocket: 'seed' },
    { id: 'hl-jn-a', fromNodeId: 'hair-base', fromSocket: 'geometry', toNodeId: 'hair-join', toSocket: 'geometryA' },
    { id: 'hl-jn-b', fromNodeId: rzId, fromSocket: 'geometry', toNodeId: 'hair-join', toSocket: 'geometryB' },
    { id: 'hl-out-p', fromNodeId: 'hair-join', fromSocket: 'geometry', toNodeId: 'hair-output', toSocket: 'geometry' },
    { id: 'hl-out-s', fromNodeId: rzId, fromSocket: 'geometry', toNodeId: 'hair-output', toSocket: 'secondary' },
  ];

  return {
    nodes,
    links,
    label: 'Prosedural Anime Hair',
  };
}

export function createRepeatLogicDemoGraph(): GeometryNodeGraphData {
  const rzId = 'demo-repeat-zone';
  return {
    nodes: [
      {
        id: rzId,
        type: 'repeatZone',
        name: 'Repeat Zone (Spiral Tower)',
        iterations: 6,
        repeatItems: [{ id: 'geometry', name: 'Geometry', kind: 'geometry' }],
        childNodes: [
          { id: `${rzId}-in`, type: 'repeatZoneInput', name: 'Repeat Input' },
          {
            id: `${rzId}-cmp`,
            type: 'compareNode',
            name: 'Compare (Iter ≥ 3)',
            compareDataType: 'int',
            compareOp: 'greaterEqual',
            compareVectorMode: 'element',
            compareEpsilon: 0.001,
            value: 0,
            valueB: 3,
          },
          {
            id: `${rzId}-cube`,
            type: 'meshPrimitive',
            name: 'Base Cube',
            primitiveShape: 'cube',
            size: 0.72,
            height: 0.56,
            radialSegments: 6,
            noise: 0,
            seed: 101,
          },
          {
            id: `${rzId}-cone`,
            type: 'meshPrimitive',
            name: 'Top Cone Skirt',
            primitiveShape: 'coneSkirt',
            size: 0.62,
            height: 0.78,
            radialSegments: 8,
            noise: 0.06,
            seed: 202,
          },
          {
            id: `${rzId}-switch`,
            type: 'switchNode',
            name: 'Switch (Cube / Cone)',
            switchDataType: 'geometry',
            switchValue: false,
          },
          {
            id: `${rzId}-step-y`,
            type: 'geoMath',
            name: 'Height Step (× 0.66)',
            operation: 'multiply',
            value: 0,
            valueB: 0.66,
          },
          {
            id: `${rzId}-step-rot`,
            type: 'geoMath',
            name: 'Twist Step (× 24°)',
            operation: 'multiply',
            value: 0,
            valueB: 24,
          },
          {
            id: `${rzId}-xf`,
            type: 'transformGeometry',
            name: 'Transform Step',
            location: [0, 0, 0],
            rotation: [0, 0, 0],
            scale: [1, 1, 1],
          },
          {
            id: `${rzId}-join`,
            type: 'joinGeometry',
            name: 'Join Geometry',
          },
          { id: `${rzId}-out`, type: 'repeatZoneOutput', name: 'Repeat Output' },
        ],
        childLinks: [
          { id: 'rd-l1', fromNodeId: `${rzId}-in`, fromSocket: 'iteration', toNodeId: `${rzId}-cmp`, toSocket: 'a' },
          { id: 'rd-l2', fromNodeId: `${rzId}-cmp`, fromSocket: 'result', toNodeId: `${rzId}-switch`, toSocket: 'switch' },
          { id: 'rd-l3', fromNodeId: `${rzId}-cube`, fromSocket: 'geometry', toNodeId: `${rzId}-switch`, toSocket: 'false' },
          { id: 'rd-l4', fromNodeId: `${rzId}-cone`, fromSocket: 'geometry', toNodeId: `${rzId}-switch`, toSocket: 'true' },
          { id: 'rd-l5', fromNodeId: `${rzId}-in`, fromSocket: 'iteration', toNodeId: `${rzId}-step-y`, toSocket: 'valueA' },
          { id: 'rd-l6', fromNodeId: `${rzId}-in`, fromSocket: 'iteration', toNodeId: `${rzId}-step-rot`, toSocket: 'valueA' },
          { id: 'rd-l7', fromNodeId: `${rzId}-switch`, fromSocket: 'output', toNodeId: `${rzId}-xf`, toSocket: 'geometry' },
          { id: 'rd-l8', fromNodeId: `${rzId}-step-y`, fromSocket: 'value', toNodeId: `${rzId}-xf`, toSocket: 'offsetY' },
          { id: 'rd-l9', fromNodeId: `${rzId}-step-rot`, fromSocket: 'value', toNodeId: `${rzId}-xf`, toSocket: 'rotY' },
          { id: 'rd-l10', fromNodeId: `${rzId}-in`, fromSocket: 'geometry', toNodeId: `${rzId}-join`, toSocket: 'geometryA' },
          { id: 'rd-l11', fromNodeId: `${rzId}-xf`, fromSocket: 'geometry', toNodeId: `${rzId}-join`, toSocket: 'geometryB' },
          { id: 'rd-l12', fromNodeId: `${rzId}-join`, fromSocket: 'geometry', toNodeId: `${rzId}-out`, toSocket: 'geometry' },
        ],
      },
      createDefaultGeometryNode('groupOutput', 'demo-out'),
    ],
    links: [
      { id: 'rd-out', fromNodeId: rzId, fromSocket: 'geometry', toNodeId: 'demo-out', toSocket: 'geometry' },
    ],
    label: 'Repeat + Switch + Compare Demo',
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

/**
 * Procedural Anime Hair Preset v2 (no Curve to Mesh):
 * 1. Generate parting curve & 8–10 non-overlapping hair curves (same as v1, curves only).
 * 2. Duplicate the selected Face Group with a uniform gap (scale + normal offset).
 * 3. Outer Repeat Zone iterates through the array of curves (`getCurveAtIndex`).
 * 4. Inner Repeat Zone iterates through ordered points of each curve (`curveToPoints` -> `getPointAtIndex`),
 *    finds the nearest unclaimed vertex (`findNearestVertex`), and slides it toward the point
 *    without crossing surrounding neighbors (`slideVertex` pushes neighbors ahead with `minGap`).
 */
export function createAnimeHairV2GeometryNodeGraph(options?: {
  seed?: number;
  faceGroupId?: string;
  faceGroupName?: string;
  strandLength?: number;
  pointsPerCurve?: number;
}): GeometryNodeGraphData {
  const seed = options?.seed ?? 1042;
  const strandLength = options?.strandLength ?? 0.95;
  const pointsPerCurve = Math.max(2, Math.min(16, Math.round(options?.pointsPerCurve ?? 6)));
  const curveGenRzId = 'hair2-repeat-curves';
  const outerRzId = 'hair2-curve-loop';
  const innerRzId = 'hair2-point-loop';

  const nodes: GeometryNode[] = [
    {
      id: 'hair2-seed',
      type: 'geoSeed',
      name: 'Seed (Global)',
      seed,
    },
    {
      id: 'hair2-rand-count',
      type: 'geoRandomValue',
      name: 'Random Count (8–10)',
      randomDataType: 'int',
      value: 8,
      valueB: 10,
      randomId: 0,
      seed,
    },
    {
      id: 'hair2-base',
      type: 'geometryInput',
      name: 'Base Geometry (Kepala)',
    },
    {
      id: 'hair2-face-group',
      type: 'selectFaceGroup',
      name: 'Select Face Group (Area Rambut)',
      faceGroupId: options?.faceGroupId ?? '',
      faceGroupName: options?.faceGroupName ?? '',
    },
    {
      id: 'hair2-parting',
      type: 'curveSurfacePath',
      name: 'Belahan Rambut (Bezier)',
      seed,
      segments: 5,
      surfaceOffset: 0.015,
      reach: 0.85,
      jitter: 0.3,
    },
    {
      id: 'hair2-preview-parting',
      type: 'curvePreview',
      name: 'Viewer: Belahan (Cyan)',
      previewColor: '#22d3ee',
      showPreviewPoints: true,
      showPreviewHandles: true,
      previewEnabled: true,
      previewOnTop: true,
    },
    {
      id: 'hair2-starts',
      type: 'curveToPoints',
      name: 'Curve to Points (Start Helai)',
      count: 10,
      startT: 0,
      endT: 1,
      radialOffset: 0,
      radialCount: 1,
      includeTip: false,
    },
    {
      id: curveGenRzId,
      type: 'repeatZone',
      name: 'Repeat Zone (Generate Hair Curves)',
      iterations: 9,
      repeatItems: [
        { id: 'startPoints', name: 'Start Points', kind: 'points' },
        { id: 'surface', name: 'Surface (FG)', kind: 'geometry' },
        { id: 'seed', name: 'Seed', kind: 'number' },
        { id: 'curves', name: 'Curves (Array)', kind: 'curve' },
      ],
      childNodes: [
        { id: `${curveGenRzId}-in`, type: 'repeatZoneInput', name: 'Repeat Input' },
        {
          id: `${curveGenRzId}-start`,
          type: 'getPointAtIndex',
          name: 'Get Start Point (Loop Index)',
          pointIndex: 0,
          indexWrapMode: 'wrap',
        },
        {
          id: `${curveGenRzId}-rand-seed`,
          type: 'geoRandomValue',
          name: 'Random Strand Seed',
          randomDataType: 'int',
          value: 1,
          valueB: 9999,
          randomId: 0,
          seed,
        },
        {
          id: `${curveGenRzId}-wave`,
          type: 'wave1D',
          name: 'Wave 1D (Random)',
          count: 5,
          waveAxis: 'random',
          waveAmplitude: 0.08,
          waveFrequency: 1.4,
          wavePhase: 0,
          waveOctaves: 2,
          waveEnvelope: 'endsPinned',
          seed,
        },
        {
          id: `${curveGenRzId}-arr-1`,
          type: 'vectorArray',
          name: 'Array of Vector (Start + Wave)',
          vectorArrayMode: 'append',
        },
        {
          id: `${curveGenRzId}-end`,
          type: 'surfaceEndPoint',
          name: 'Surface End Point (No-Clip)',
          direction: [0, -1, 0],
          height: strandLength,
          segments: 8,
          surfaceOffset: 0.02,
          jitter: 0.2,
          seed,
        },
        {
          id: `${curveGenRzId}-arr-2`,
          type: 'vectorArray',
          name: 'Array of Vector (+ End Point)',
          vectorArrayMode: 'bridgeEnd',
        },
        {
          id: `${curveGenRzId}-curve`,
          type: 'curveFromVectors',
          name: 'Bezier Curve (Editor API)',
          editorCurveType: 'bezier',
          curveResolution: 10,
          curveCyclic: false,
        },
        {
          id: `${curveGenRzId}-overlap`,
          type: 'resolveCurveOverlap',
          name: 'Curve Non-Overlap (Face Normal)',
          overlapMode: 'push',
          minDistance: 0.095,
          surfaceOffset: 0.02,
          iterations: 10,
          overlapPinStart: true,
          overlapPinEnd: false,
          overlapNormalDot: 0.15,
        },
        {
          id: `${curveGenRzId}-preview`,
          type: 'curvePreview',
          name: 'Viewer: Helai (Kuning)',
          previewColor: '#facc15',
          showPreviewPoints: true,
          showPreviewHandles: false,
          previewEnabled: true,
          previewOnTop: true,
        },
        { id: `${curveGenRzId}-out`, type: 'repeatZoneOutput', name: 'Repeat Output' },
      ],
      childLinks: [
        { id: 'h2g-1', fromNodeId: `${curveGenRzId}-in`, fromSocket: 'startPoints', toNodeId: `${curveGenRzId}-start`, toSocket: 'points' },
        { id: 'h2g-2', fromNodeId: `${curveGenRzId}-in`, fromSocket: 'iteration', toNodeId: `${curveGenRzId}-start`, toSocket: 'index' },
        { id: 'h2g-3', fromNodeId: `${curveGenRzId}-in`, fromSocket: 'seed', toNodeId: `${curveGenRzId}-rand-seed`, toSocket: 'seed' },
        { id: 'h2g-4', fromNodeId: `${curveGenRzId}-in`, fromSocket: 'iteration', toNodeId: `${curveGenRzId}-rand-seed`, toSocket: 'id' },
        { id: 'h2g-5', fromNodeId: `${curveGenRzId}-rand-seed`, fromSocket: 'value', toNodeId: `${curveGenRzId}-wave`, toSocket: 'seed' },
        { id: 'h2g-6', fromNodeId: `${curveGenRzId}-start`, fromSocket: 'point', toNodeId: `${curveGenRzId}-arr-1`, toSocket: 'a' },
        { id: 'h2g-7', fromNodeId: `${curveGenRzId}-wave`, fromSocket: 'points', toNodeId: `${curveGenRzId}-arr-1`, toSocket: 'b' },
        { id: 'h2g-8', fromNodeId: `${curveGenRzId}-start`, fromSocket: 'point', toNodeId: `${curveGenRzId}-end`, toSocket: 'startPoint' },
        { id: 'h2g-9', fromNodeId: `${curveGenRzId}-in`, fromSocket: 'surface', toNodeId: `${curveGenRzId}-end`, toSocket: 'surface' },
        { id: 'h2g-10', fromNodeId: `${curveGenRzId}-rand-seed`, fromSocket: 'value', toNodeId: `${curveGenRzId}-end`, toSocket: 'seed' },
        { id: 'h2g-11', fromNodeId: `${curveGenRzId}-arr-1`, fromSocket: 'points', toNodeId: `${curveGenRzId}-arr-2`, toSocket: 'a' },
        { id: 'h2g-12', fromNodeId: `${curveGenRzId}-end`, fromSocket: 'endPoint', toNodeId: `${curveGenRzId}-arr-2`, toSocket: 'b' },
        { id: 'h2g-13', fromNodeId: `${curveGenRzId}-arr-2`, fromSocket: 'points', toNodeId: `${curveGenRzId}-curve`, toSocket: 'points' },
        { id: 'h2g-14', fromNodeId: `${curveGenRzId}-curve`, fromSocket: 'curve', toNodeId: `${curveGenRzId}-overlap`, toSocket: 'curve' },
        { id: 'h2g-15', fromNodeId: `${curveGenRzId}-in`, fromSocket: 'curves', toNodeId: `${curveGenRzId}-overlap`, toSocket: 'existingCurves' },
        { id: 'h2g-16', fromNodeId: `${curveGenRzId}-in`, fromSocket: 'surface', toNodeId: `${curveGenRzId}-overlap`, toSocket: 'surface' },
        { id: 'h2g-17', fromNodeId: `${curveGenRzId}-overlap`, fromSocket: 'curve', toNodeId: `${curveGenRzId}-preview`, toSocket: 'curve' },
        { id: 'h2g-18', fromNodeId: `${curveGenRzId}-overlap`, fromSocket: 'allCurves', toNodeId: `${curveGenRzId}-out`, toSocket: 'curves' },
        { id: 'h2g-19', fromNodeId: `${curveGenRzId}-in`, fromSocket: 'startPoints', toNodeId: `${curveGenRzId}-out`, toSocket: 'startPoints' },
        { id: 'h2g-20', fromNodeId: `${curveGenRzId}-in`, fromSocket: 'surface', toNodeId: `${curveGenRzId}-out`, toSocket: 'surface' },
        { id: 'h2g-21', fromNodeId: `${curveGenRzId}-in`, fromSocket: 'seed', toNodeId: `${curveGenRzId}-out`, toSocket: 'seed' },
      ],
    },
    {
      id: 'hair2-dup-faces',
      type: 'duplicateFaces',
      name: 'Duplicate Face Group (Gap)',
      value: 1.04,
      normalOffset: 0.025,
    },
    {
      id: 'hair2-curve-count',
      type: 'getCurveAtIndex',
      name: 'Curve Array Count',
      pointIndex: 0,
      indexWrapMode: 'clamp',
    },
    {
      id: outerRzId,
      type: 'repeatZone',
      name: 'Repeat Zone (Curves → Shell)',
      iterations: 9,
      repeatItems: [
        { id: 'geometry', name: 'Shell Geometry', kind: 'geometry' },
        { id: 'curves', name: 'Curves (Array)', kind: 'curve' },
        { id: 'surface', name: 'Surface (FG)', kind: 'geometry' },
        { id: 'usedVertices', name: 'Used Vertices', kind: 'points' },
      ],
      childNodes: [
        { id: `${outerRzId}-in`, type: 'repeatZoneInput', name: 'Repeat Input' },
        {
          id: `${outerRzId}-pick`,
          type: 'getCurveAtIndex',
          name: 'Get Curve by Index',
          pointIndex: 0,
          indexWrapMode: 'wrap',
        },
        {
          id: `${outerRzId}-pts`,
          type: 'curveToPoints',
          name: 'Curve to Points (Helai)',
          count: pointsPerCurve,
          startT: 0,
          endT: 1,
          radialOffset: 0,
          radialCount: 1,
          includeTip: false,
        },
        {
          id: innerRzId,
          type: 'repeatZone',
          name: 'Repeat Zone (Curve Points)',
          iterations: pointsPerCurve,
          repeatItems: [
            { id: 'geometry', name: 'Shell Geometry', kind: 'geometry' },
            { id: 'points', name: 'Curve Points', kind: 'points' },
            { id: 'surface', name: 'Surface (FG)', kind: 'geometry' },
            { id: 'usedVertices', name: 'Used Vertices', kind: 'points' },
          ],
          childNodes: [
            { id: `${innerRzId}-in`, type: 'repeatZoneInput', name: 'Repeat Input' },
            {
              id: `${innerRzId}-pt`,
              type: 'getPointAtIndex',
              name: 'Get Point by Index',
              pointIndex: 0,
              indexWrapMode: 'clamp',
            },
            {
              id: `${innerRzId}-nearest`,
              type: 'findNearestVertex',
              name: 'Find Nearest Vertex',
              vectorA: [0, 0, 0],
            },
            {
              id: `${innerRzId}-claim`,
              type: 'vectorArray',
              name: 'Track Used Vertices',
              vectorArrayMode: 'append',
            },
            {
              id: `${innerRzId}-slide`,
              type: 'slideVertex',
              name: 'Slide Vertex (No-Pass)',
              pointIndex: 0,
              vectorA: [0, 0, 0],
              slideFactor: 1.0,
              minDistance: 0.025,
              iterations: 6,
              slideConstraint: 'surface',
              surfaceOffset: 0.02,
            },
            { id: `${innerRzId}-out`, type: 'repeatZoneOutput', name: 'Repeat Output' },
          ],
          childLinks: [
            { id: 'h2p-1', fromNodeId: `${innerRzId}-in`, fromSocket: 'points', toNodeId: `${innerRzId}-pt`, toSocket: 'points' },
            { id: 'h2p-2', fromNodeId: `${innerRzId}-in`, fromSocket: 'iteration', toNodeId: `${innerRzId}-pt`, toSocket: 'index' },
            { id: 'h2p-3', fromNodeId: `${innerRzId}-in`, fromSocket: 'geometry', toNodeId: `${innerRzId}-nearest`, toSocket: 'geometry' },
            { id: 'h2p-4', fromNodeId: `${innerRzId}-pt`, fromSocket: 'position', toNodeId: `${innerRzId}-nearest`, toSocket: 'position' },
            { id: 'h2p-5', fromNodeId: `${innerRzId}-in`, fromSocket: 'usedVertices', toNodeId: `${innerRzId}-nearest`, toSocket: 'excludePoints' },
            { id: 'h2p-6', fromNodeId: `${innerRzId}-in`, fromSocket: 'usedVertices', toNodeId: `${innerRzId}-claim`, toSocket: 'a' },
            { id: 'h2p-7', fromNodeId: `${innerRzId}-nearest`, fromSocket: 'point', toNodeId: `${innerRzId}-claim`, toSocket: 'b' },
            { id: 'h2p-8', fromNodeId: `${innerRzId}-in`, fromSocket: 'geometry', toNodeId: `${innerRzId}-slide`, toSocket: 'geometry' },
            { id: 'h2p-9', fromNodeId: `${innerRzId}-nearest`, fromSocket: 'index', toNodeId: `${innerRzId}-slide`, toSocket: 'vertexIndex' },
            { id: 'h2p-10', fromNodeId: `${innerRzId}-pt`, fromSocket: 'position', toNodeId: `${innerRzId}-slide`, toSocket: 'target' },
            { id: 'h2p-11', fromNodeId: `${innerRzId}-in`, fromSocket: 'surface', toNodeId: `${innerRzId}-slide`, toSocket: 'surface' },
            { id: 'h2p-12', fromNodeId: `${innerRzId}-slide`, fromSocket: 'geometry', toNodeId: `${innerRzId}-out`, toSocket: 'geometry' },
            { id: 'h2p-13', fromNodeId: `${innerRzId}-in`, fromSocket: 'points', toNodeId: `${innerRzId}-out`, toSocket: 'points' },
            { id: 'h2p-14', fromNodeId: `${innerRzId}-in`, fromSocket: 'surface', toNodeId: `${innerRzId}-out`, toSocket: 'surface' },
            { id: 'h2p-15', fromNodeId: `${innerRzId}-claim`, fromSocket: 'points', toNodeId: `${innerRzId}-out`, toSocket: 'usedVertices' },
          ],
        },
        { id: `${outerRzId}-out`, type: 'repeatZoneOutput', name: 'Repeat Output' },
      ],
      childLinks: [
        { id: 'h2c-1', fromNodeId: `${outerRzId}-in`, fromSocket: 'curves', toNodeId: `${outerRzId}-pick`, toSocket: 'curves' },
        { id: 'h2c-2', fromNodeId: `${outerRzId}-in`, fromSocket: 'iteration', toNodeId: `${outerRzId}-pick`, toSocket: 'index' },
        { id: 'h2c-3', fromNodeId: `${outerRzId}-pick`, fromSocket: 'curve', toNodeId: `${outerRzId}-pts`, toSocket: 'curve' },
        { id: 'h2c-4', fromNodeId: `${outerRzId}-in`, fromSocket: 'geometry', toNodeId: innerRzId, toSocket: 'geometry' },
        { id: 'h2c-5', fromNodeId: `${outerRzId}-pts`, fromSocket: 'points', toNodeId: innerRzId, toSocket: 'points' },
        { id: 'h2c-6', fromNodeId: `${outerRzId}-in`, fromSocket: 'surface', toNodeId: innerRzId, toSocket: 'surface' },
        { id: 'h2c-7', fromNodeId: `${outerRzId}-in`, fromSocket: 'usedVertices', toNodeId: innerRzId, toSocket: 'usedVertices' },
        { id: 'h2c-8', fromNodeId: innerRzId, fromSocket: 'geometry', toNodeId: `${outerRzId}-out`, toSocket: 'geometry' },
        { id: 'h2c-9', fromNodeId: `${outerRzId}-in`, fromSocket: 'curves', toNodeId: `${outerRzId}-out`, toSocket: 'curves' },
        { id: 'h2c-10', fromNodeId: `${outerRzId}-in`, fromSocket: 'surface', toNodeId: `${outerRzId}-out`, toSocket: 'surface' },
        { id: 'h2c-11', fromNodeId: innerRzId, fromSocket: 'usedVertices', toNodeId: `${outerRzId}-out`, toSocket: 'usedVertices' },
      ],
    },
    {
      id: 'hair2-join',
      type: 'joinGeometry',
      name: 'Join Geometry (Kepala + Shell Rambut)',
    },
    {
      id: 'hair2-output',
      type: 'groupOutput',
      name: 'Group Output',
    },
  ];

  const links: GeometryLink[] = [
    { id: 'h2l-rc-s', fromNodeId: 'hair2-seed', fromSocket: 'seed', toNodeId: 'hair2-rand-count', toSocket: 'seed' },
    { id: 'h2l-fg', fromNodeId: 'hair2-base', fromSocket: 'geometry', toNodeId: 'hair2-face-group', toSocket: 'geometry' },
    { id: 'h2l-pt', fromNodeId: 'hair2-face-group', fromSocket: 'geometry', toNodeId: 'hair2-parting', toSocket: 'geometry' },
    { id: 'h2l-pt-s', fromNodeId: 'hair2-seed', fromSocket: 'seed', toNodeId: 'hair2-parting', toSocket: 'seed' },
    { id: 'h2l-pv-pt', fromNodeId: 'hair2-parting', fromSocket: 'curve', toNodeId: 'hair2-preview-parting', toSocket: 'curve' },
    { id: 'h2l-st', fromNodeId: 'hair2-preview-parting', fromSocket: 'curve', toNodeId: 'hair2-starts', toSocket: 'curve' },
    { id: 'h2l-cg-it', fromNodeId: 'hair2-rand-count', fromSocket: 'value', toNodeId: curveGenRzId, toSocket: 'iterations' },
    { id: 'h2l-cg-sp', fromNodeId: 'hair2-starts', fromSocket: 'points', toNodeId: curveGenRzId, toSocket: 'startPoints' },
    { id: 'h2l-cg-sf', fromNodeId: 'hair2-face-group', fromSocket: 'geometry', toNodeId: curveGenRzId, toSocket: 'surface' },
    { id: 'h2l-cg-sd', fromNodeId: 'hair2-seed', fromSocket: 'seed', toNodeId: curveGenRzId, toSocket: 'seed' },
    { id: 'h2l-dup', fromNodeId: 'hair2-face-group', fromSocket: 'geometry', toNodeId: 'hair2-dup-faces', toSocket: 'geometry' },
    { id: 'h2l-cc', fromNodeId: curveGenRzId, fromSocket: 'curves', toNodeId: 'hair2-curve-count', toSocket: 'curves' },
    { id: 'h2l-ol-it', fromNodeId: 'hair2-curve-count', fromSocket: 'count', toNodeId: outerRzId, toSocket: 'iterations' },
    { id: 'h2l-ol-g', fromNodeId: 'hair2-dup-faces', fromSocket: 'geometry', toNodeId: outerRzId, toSocket: 'geometry' },
    { id: 'h2l-ol-c', fromNodeId: curveGenRzId, fromSocket: 'curves', toNodeId: outerRzId, toSocket: 'curves' },
    { id: 'h2l-ol-s', fromNodeId: 'hair2-face-group', fromSocket: 'geometry', toNodeId: outerRzId, toSocket: 'surface' },
    { id: 'h2l-jn-a', fromNodeId: 'hair2-base', fromSocket: 'geometry', toNodeId: 'hair2-join', toSocket: 'geometryA' },
    { id: 'h2l-jn-b', fromNodeId: outerRzId, fromSocket: 'geometry', toNodeId: 'hair2-join', toSocket: 'geometryB' },
    { id: 'h2l-out-p', fromNodeId: 'hair2-join', fromSocket: 'geometry', toNodeId: 'hair2-output', toSocket: 'geometry' },
    { id: 'h2l-out-s', fromNodeId: outerRzId, fromSocket: 'geometry', toNodeId: 'hair2-output', toSocket: 'secondary' },
  ];

  return {
    nodes,
    links,
    label: 'Prosedural Anime Hair v2',
  };
}
