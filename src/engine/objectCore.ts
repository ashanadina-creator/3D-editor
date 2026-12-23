import { createDefaultMaterialGraph } from './materialGraph';
import {
  computeMeshOrigin,
  createDefaultShrinkwrap,
  createDefaultSmoothModifier,
  createDefaultSubdivide,
  getObjectOrigin,
  getShrinkwrapConfig,
  getSmoothModifierConfig,
  getSubdivideConfig,
} from './meshModifiers';
import { cloneMeshData } from './primitives';
import { MeshData, MirrorConfig, SceneObject, Vec3 } from './types';
import { cloneVertexGroupCollections, cloneVertexGroups } from './vertexGroups';

/** Generates a collision-resistant unique ID with an optional semantic prefix. */
export function createUniqueId(prefix = 'id'): string {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
}

/** Creates the canonical default Mirror Modifier configuration. */
export function createDefaultMirrorConfig(): MirrorConfig {
  return {
    enabled: false,
    axisX: true,
    axisY: false,
    axisZ: false,
    mergeCenter: true,
    mergeThreshold: 0.05,
    bisect: true,
    preventCrossing: true,
    lockMirroredSide: false,
    offsetX: 0,
    offsetY: 0,
    offsetZ: 0,
  };
}

/** Deep-clones a MirrorConfig including optional localRotation/localScale tuples. */
export function cloneMirrorConfig(mirror: MirrorConfig): MirrorConfig {
  return {
    ...mirror,
    localRotation: mirror.localRotation
      ? ([...mirror.localRotation] as [number, number, number, number])
      : undefined,
    localScale: mirror.localScale
      ? ([...mirror.localScale] as [number, number, number])
      : undefined,
  };
}

/** Computes axis-aligned world-space bounding box of a mesh. */
export interface MeshBounds {
  min: Vec3;
  max: Vec3;
  center: Vec3;
  size: Vec3;
}

export function computeMeshBounds(mesh: MeshData): MeshBounds {
  if (mesh.vertices.length === 0) {
    return {
      min: [0, 0, 0],
      max: [0, 0, 0],
      center: [0, 0, 0],
      size: [0, 0, 0],
    };
  }
  let minX = Infinity;
  let minY = Infinity;
  let minZ = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  let maxZ = -Infinity;
  for (const v of mesh.vertices) {
    const [x, y, z] = v.pos;
    if (x < minX) minX = x;
    if (y < minY) minY = y;
    if (z < minZ) minZ = z;
    if (x > maxX) maxX = x;
    if (y > maxY) maxY = y;
    if (z > maxZ) maxZ = z;
  }
  return {
    min: [minX, minY, minZ],
    max: [maxX, maxY, maxZ],
    center: [(minX + maxX) / 2, (minY + maxY) / 2, (minZ + maxZ) / 2],
    size: [maxX - minX, maxY - minY, maxZ - minZ],
  };
}

/** Returns a cloned MeshData shifted by `delta`. */
export function translateMesh(mesh: MeshData, delta: Vec3): MeshData {
  const cloned = cloneMeshData(mesh);
  cloned.vertices = cloned.vertices.map((v) => ({
    ...v,
    pos: [v.pos[0] + delta[0], v.pos[1] + delta[1], v.pos[2] + delta[2]],
  }));
  return cloned;
}

function deepCloneJson<T>(value: T | undefined): T | undefined {
  if (value === undefined) return undefined;
  return JSON.parse(JSON.stringify(value)) as T;
}

export interface CreateSceneObjectInput {
  id?: string;
  name: string;
  mesh: MeshData;
  origin?: Vec3;
  color?: string;
  roughness?: number;
  metalness?: number;
  opacity?: number;
  smoothShading?: boolean;
  visible?: boolean;
  mirror?: Partial<MirrorConfig>;
  subdivide?: SceneObject['subdivide'];
  smoothMod?: SceneObject['smoothMod'];
  shrinkwrap?: SceneObject['shrinkwrap'];
  geometryNodesMod?: SceneObject['geometryNodesMod'];
  geometryNodes?: SceneObject['geometryNodes'];
  geometryLinks?: SceneObject['geometryLinks'];
  geometryNodeBlockId?: SceneObject['geometryNodeBlockId'];
  geometryOutputRole?: SceneObject['geometryOutputRole'];
  materialNodes?: SceneObject['materialNodes'];
  materialLinks?: SceneObject['materialLinks'];
  textureDataUrl?: string;
  alphaMaskDataUrl?: string;
  bumpMapDataUrl?: string;
  bumpScale?: number;
  vertexGroups?: SceneObject['vertexGroups'];
  parentId?: string;
  collectionId?: string;
  collectionIds?: string[];
  allowMultiCollection?: boolean;
  sourceAddonId?: string;
  customProperties?: SceneObject['customProperties'];
}

/** Canonical factory for creating a valid SceneObject with complete defaults. */
export function createSceneObject(input: CreateSceneObjectInput): SceneObject {
  const color = input.color ?? '#cbd5e1';
  const defaultMat = createDefaultMaterialGraph(color);
  return {
    id: input.id ?? createUniqueId('obj'),
    name: input.name,
    mesh: input.mesh,
    origin: input.origin ? ([...input.origin] as Vec3) : computeMeshOrigin(input.mesh),
    color,
    roughness: input.roughness ?? 0.45,
    metalness: input.metalness ?? 0.1,
    materialNodes: input.materialNodes ?? defaultMat.materialNodes,
    materialLinks: input.materialLinks ?? defaultMat.materialLinks,
    opacity: input.opacity ?? 1,
    mirror: input.mirror
      ? cloneMirrorConfig({ ...createDefaultMirrorConfig(), ...input.mirror })
      : createDefaultMirrorConfig(),
    subdivide: input.subdivide ? { ...input.subdivide } : createDefaultSubdivide(),
    smoothMod: input.smoothMod ? { ...input.smoothMod } : createDefaultSmoothModifier(),
    shrinkwrap: input.shrinkwrap ? { ...input.shrinkwrap } : createDefaultShrinkwrap(),
    ...(input.geometryNodesMod ? { geometryNodesMod: { ...input.geometryNodesMod } } : {}),
    ...(input.geometryNodes ? { geometryNodes: input.geometryNodes } : {}),
    ...(input.geometryLinks ? { geometryLinks: input.geometryLinks } : {}),
    ...(input.geometryNodeBlockId ? { geometryNodeBlockId: input.geometryNodeBlockId } : {}),
    ...(input.geometryOutputRole ? { geometryOutputRole: input.geometryOutputRole } : {}),
    ...(input.textureDataUrl ? { textureDataUrl: input.textureDataUrl } : {}),
    ...(input.alphaMaskDataUrl ? { alphaMaskDataUrl: input.alphaMaskDataUrl } : {}),
    ...(input.bumpMapDataUrl ? { bumpMapDataUrl: input.bumpMapDataUrl } : {}),
    ...(input.bumpScale !== undefined ? { bumpScale: input.bumpScale } : {}),
    ...(input.vertexGroups ? { vertexGroups: cloneVertexGroups(input.vertexGroups) } : {}),
    ...(input.parentId ? { parentId: input.parentId } : {}),
    ...(input.collectionId ? { collectionId: input.collectionId } : {}),
    ...(input.collectionIds?.length ? { collectionIds: [...input.collectionIds] } : {}),
    ...(input.allowMultiCollection !== undefined ? { allowMultiCollection: input.allowMultiCollection } : {}),
    ...(input.sourceAddonId ? { sourceAddonId: input.sourceAddonId } : {}),
    ...(input.customProperties ? { customProperties: deepCloneJson(input.customProperties) } : {}),
    smoothShading: input.smoothShading ?? false,
    visible: input.visible ?? true,
  };
}

/** Deep-clones a single SceneObject (optionally assigning a new ID/name/mesh/origin/mirror/offset). */
export function cloneSceneObject(
  source: SceneObject,
  options?: {
    id?: string;
    name?: string;
    mesh?: MeshData;
    origin?: Vec3;
    mirror?: MirrorConfig;
    offset?: Vec3;
    deepCloneGraphs?: boolean;
  }
): SceneObject {
  const baseMesh = options?.mesh ? cloneMeshData(options.mesh) : cloneMeshData(source.mesh);
  const mesh = options?.offset ? translateMesh(baseMesh, options.offset) : baseMesh;
  const baseOrigin = options?.origin ? ([...options.origin] as Vec3) : getObjectOrigin(source);
  const origin: Vec3 = options?.offset
    ? [
        baseOrigin[0] + options.offset[0],
        baseOrigin[1] + options.offset[1],
        baseOrigin[2] + options.offset[2],
      ]
    : baseOrigin;
  const deep = Boolean(options?.deepCloneGraphs);

  return {
    ...source,
    id: options?.id ?? source.id,
    name: options?.name ?? source.name,
    mesh,
    origin,
    mirror: cloneMirrorConfig(options?.mirror ?? source.mirror),
    vertexGroups: cloneVertexGroups(source.vertexGroups),
    vertexGroupCollections: cloneVertexGroupCollections(source.vertexGroupCollections),
    collectionIds: source.collectionIds ? [...source.collectionIds] : undefined,
    geometryNodesMod: source.geometryNodesMod
      ? {
          ...source.geometryNodesMod,
          baseOrigin: source.geometryNodesMod.baseOrigin
            ? ([...source.geometryNodesMod.baseOrigin] as Vec3)
            : undefined,
        }
      : undefined,
    subdivide: getSubdivideConfig(source),
    smoothMod: getSmoothModifierConfig(source),
    shrinkwrap: getShrinkwrapConfig(source),
    armature: source.armature
      ? { ...source.armature, weights: { ...source.armature.weights } }
      : undefined,
    materialNodes: deep ? deepCloneJson(source.materialNodes) : source.materialNodes,
    materialLinks: deep ? deepCloneJson(source.materialLinks) : source.materialLinks,
    geometryNodes: deep ? deepCloneJson(source.geometryNodes) : source.geometryNodes,
    geometryLinks: deep ? deepCloneJson(source.geometryLinks) : source.geometryLinks,
    customProperties: deep ? deepCloneJson(source.customProperties) : source.customProperties,
  };
}

/** Deep-clones an array of SceneObjects for undo/redo snapshots. */
export function cloneSceneObjects(objs: SceneObject[]): SceneObject[] {
  return objs.map((o) => cloneSceneObject(o));
}

/** Recenters an object's logical origin to its current mesh bounding center. */
export function recenterObjectOrigin(obj: SceneObject): SceneObject {
  return {
    ...obj,
    origin: computeMeshBounds(obj.mesh).center,
  };
}
