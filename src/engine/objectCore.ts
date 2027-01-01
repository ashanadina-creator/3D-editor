import { createDefaultMaterialGraph } from './materialGraph';
import {
  computeMeshOrigin,
  createDefaultLaplacianSmooth,
  createDefaultShrinkwrap,
  createDefaultSmoothModifier,
  createDefaultSubdivide,
  getLaplacianSmoothConfig,
  getObjectOrigin,
  getShrinkwrapConfig,
  getSmoothModifierConfig,
  getSubdivideConfig,
} from './meshModifiers';
import { cloneMeshData } from './primitives';
import {
  createDefaultCurveData,
  generateCurveMesh,
  getCurveModifierConfig,
} from './curveEngine';
import { createDefaultCurveSkinData } from './curveSkinEngine';
import {
  ArmatureData,
  CurveData,
  CurveSkinData,
  EmptyDisplayType,
  EmptyIKLink,
  MeshData,
  MirrorConfig,
  ObjectGroup,
  SceneObject,
  Vec3,
} from './types';
import { cloneVertexGroupCollections, cloneVertexGroups } from './vertexGroups';
import { cloneEdgeGroups } from './edgeGroups';
import { cloneFaceGroups } from './faceGroups';

/** Returns true when a SceneObject is a Blender-style Empty controller (no mesh geometry). */
export function isEmptyObject(obj: SceneObject | undefined | null): boolean {
  return Boolean(obj && obj.objectType === 'empty');
}

/** Returns true when a SceneObject is a parametric Curve object. */
export function isCurveObject(obj: SceneObject | undefined | null): boolean {
  return Boolean(obj && obj.objectType === 'curve' && obj.curveData);
}

/** Returns true when a SceneObject is a branching curveSkin skeleton draft object. */
export function isCurveSkinObject(obj: SceneObject | undefined | null): boolean {
  return Boolean(obj && obj.objectType === 'curveSkin' && obj.curveSkinData);
}

/** Returns true when a SceneObject is marked internal (Godot-style child managed by its parent system). */
export function isInternalObject(obj: SceneObject | undefined | null): boolean {
  return Boolean(obj && obj.internal);
}

/** Returns the parent curveSkin SceneObject when `obj` is an internal child mesh owned by a curveSkin. */
export function isInternalCurveSkinChild(
  obj: SceneObject | undefined | null,
  objects: SceneObject[]
): SceneObject | null {
  if (!obj || !obj.internal || !obj.parentId) return null;
  const parent = objects.find((o) => o.id === obj.parentId);
  return parent && isCurveSkinObject(parent) ? parent : null;
}

/** Creates a branching stick-figure CurveSkin SceneObject (Bezier-only network in one object). */
export function createCurveSkinObject(input: {
  id?: string;
  name: string;
  origin?: Vec3;
  curveSkinData?: CurveSkinData;
  color?: string;
  visible?: boolean;
  collectionId?: string;
  groupId?: string;
  parentId?: string;
}): SceneObject {
  const curveSkinData = input.curveSkinData
    ? deepCloneJson(input.curveSkinData)!
    : createDefaultCurveSkinData();
  const origin: Vec3 = input.origin ? ([...input.origin] as Vec3) : [0, 0.25, 0];
  const color = input.color ?? '#f59e0b';
  const defaultMat = createDefaultMaterialGraph(color);
  return {
    id: input.id ?? createUniqueId('curveskin'),
    name: input.name,
    objectType: 'curveSkin',
    curveSkinData,
    mesh: { vertices: [], faces: [], nextVertId: 1, nextFaceId: 1 },
    origin,
    rotation: [0, 0, 0],
    scale: [1, 1, 1],
    color,
    roughness: 0.4,
    metalness: 0.05,
    materialNodes: defaultMat.materialNodes,
    materialLinks: defaultMat.materialLinks,
    opacity: 1,
    mirror: createDefaultMirrorConfig(),
    subdivide: createDefaultSubdivide(),
    smoothMod: createDefaultSmoothModifier(),
    laplacianSmooth: createDefaultLaplacianSmooth(),
    shrinkwrap: createDefaultShrinkwrap(),
    smoothShading: false,
    visible: input.visible ?? true,
    ...(input.collectionId ? { collectionId: input.collectionId } : {}),
    ...(input.groupId ? { groupId: input.groupId } : {}),
    ...(input.parentId ? { parentId: input.parentId } : {}),
  };
}

/** Creates a parametric Curve SceneObject whose mesh is generated from curveData. */
export function createCurveObject(input: {
  id?: string;
  name: string;
  origin?: Vec3;
  curveData?: CurveData;
  color?: string;
  roughness?: number;
  metalness?: number;
  smoothShading?: boolean;
  visible?: boolean;
  collectionId?: string;
  groupId?: string;
  parentId?: string;
}): SceneObject {
  const curveData = input.curveData ? deepCloneJson(input.curveData)! : createDefaultCurveData();
  const origin: Vec3 = input.origin ? ([...input.origin] as Vec3) : [0, 0.5, 0];
  const color = input.color ?? '#38bdf8';
  const defaultMat = createDefaultMaterialGraph(color);
  // Generated curve mesh lives in local space around origin [0,0,0] shifted by origin?
  // Wait: existing SceneObject meshes live in world coordinates around obj.origin!
  // So shifting generated curve mesh vertices by origin keeps pivot rotation/scale & modifiers aligned cleanly!
  const localMesh = generateCurveMesh(curveData);
  const mesh = translateMesh(localMesh, origin);
  return {
    id: input.id ?? createUniqueId('curve'),
    name: input.name,
    objectType: 'curve',
    curveData,
    mesh,
    origin,
    rotation: [0, 0, 0],
    scale: [1, 1, 1],
    color,
    roughness: input.roughness ?? 0.35,
    metalness: input.metalness ?? 0.1,
    materialNodes: defaultMat.materialNodes,
    materialLinks: defaultMat.materialLinks,
    opacity: 1,
    mirror: createDefaultMirrorConfig(),
    subdivide: createDefaultSubdivide(),
    smoothMod: createDefaultSmoothModifier(),
    laplacianSmooth: createDefaultLaplacianSmooth(),
    shrinkwrap: createDefaultShrinkwrap(),
    smoothShading: input.smoothShading ?? true,
    visible: input.visible ?? true,
    ...(input.collectionId ? { collectionId: input.collectionId } : {}),
    ...(input.groupId ? { groupId: input.groupId } : {}),
    ...(input.parentId ? { parentId: input.parentId } : {}),
  };
}

/** Creates a standalone Blender-style Empty SceneObject for driving constraints, drivers, or IK. */
export function createEmptyObject(input: {
  id?: string;
  name: string;
  origin?: Vec3;
  emptyDisplay?: EmptyDisplayType;
  emptySize?: number;
  emptyRotation?: Vec3;
  emptyScale?: Vec3;
  color?: string;
  visible?: boolean;
  groupId?: string;
  collectionId?: string;
  parentId?: string;
  parentArmatureId?: string;
  parentBoneId?: string;
  ikLink?: EmptyIKLink;
}): SceneObject {
  const origin: Vec3 = input.origin ? ([...input.origin] as Vec3) : [0, 0, 0];
  const color = input.color ?? '#f59e0b';
  return {
    id: input.id ?? createUniqueId('empty'),
    name: input.name,
    objectType: 'empty',
    emptyDisplay: input.emptyDisplay ?? 'axes',
    emptySize: input.emptySize ?? 0.35,
    rotation: input.emptyRotation ? ([...input.emptyRotation] as Vec3) : [0, 0, 0],
    scale: input.emptyScale ? ([...input.emptyScale] as Vec3) : [1, 1, 1],
    emptyRotation: input.emptyRotation ? ([...input.emptyRotation] as Vec3) : [0, 0, 0],
    emptyScale: input.emptyScale ? ([...input.emptyScale] as Vec3) : [1, 1, 1],
    ...(input.ikLink ? { ikLink: { ...input.ikLink } } : {}),
    mesh: { vertices: [], faces: [], nextVertId: 0, nextFaceId: 0 },
    origin,
    color,
    roughness: 0.5,
    metalness: 0,
    opacity: 1,
    mirror: createDefaultMirrorConfig(),
    smoothShading: false,
    visible: input.visible ?? true,
    ...(input.groupId ? { groupId: input.groupId } : {}),
    ...(input.collectionId ? { collectionId: input.collectionId } : {}),
    ...(input.parentId ? { parentId: input.parentId } : {}),
    ...(input.parentArmatureId ? { parentArmatureId: input.parentArmatureId } : {}),
    ...(input.parentBoneId ? { parentBoneId: input.parentBoneId } : {}),
  };
}

/**
 * Ensures every IK target and pole across the given armatures is represented by a real
 * Empty SceneObject instead of an unknown handle inside the armature bone object.
 * Also optionally bundles newly linked armature + its IK Empties into an ObjectGroup.
 */
export function ensureIKControllerEmpties(
  armatures: ArmatureData[],
  objects: SceneObject[],
  groups: ObjectGroup[],
  options?: { createGroupIfMissing?: boolean; preferGroupNameByArmId?: Record<string, string>; bindObjectIdByArmId?: Record<string, string> }
): {
  armatures: ArmatureData[];
  objects: SceneObject[];
  groups: ObjectGroup[];
  changed: boolean;
} {
  let changed = false;
  const nextObjects = [...objects];
  const nextGroups = [...groups];
  const objById = new Map(nextObjects.map((o) => [o.id, o]));
  const groupIds = new Set(nextGroups.map((g) => g.id));

  const findEmptyForIK = (armId: string, ikId: string, role: 'target' | 'pole', preferredId?: string | null) => {
    if (preferredId) {
      const hit = objById.get(preferredId);
      if (hit && isEmptyObject(hit)) return hit;
    }
    return nextObjects.find(
      (o) =>
        isEmptyObject(o) &&
        o.ikLink?.armatureId === armId &&
        o.ikLink?.ikId === ikId &&
        o.ikLink?.role === role
    );
  };

  const nextArmatures = armatures.map((arm) => {
    if (arm.ikChains.length === 0) return arm;
    let armChanged = false;
    let targetGroupId = arm.groupId && groupIds.has(arm.groupId) ? arm.groupId : undefined;

    if (options?.createGroupIfMissing && !targetGroupId) {
      const gId = `grp-${arm.id}`;
      if (!groupIds.has(gId)) {
        const gName = options.preferGroupNameByArmId?.[arm.id] ?? `${arm.name} Group`;
        nextGroups.push({
          id: gId,
          name: gName,
          visible: true,
          collapsed: false,
          color: '#f59e0b',
        });
        groupIds.add(gId);
        changed = true;
      }
      targetGroupId = gId;
      armChanged = true;
    }

    const bindObjId = options?.bindObjectIdByArmId?.[arm.id];
    if (bindObjId && targetGroupId) {
      const idx = nextObjects.findIndex((o) => o.id === bindObjId);
      if (idx >= 0 && !nextObjects[idx].groupId) {
        nextObjects[idx] = { ...nextObjects[idx], groupId: targetGroupId };
        objById.set(bindObjId, nextObjects[idx]);
        changed = true;
      }
    }

    const rootBoneId =
      arm.bones.find((b) => !b.parentId)?.id ?? arm.bones[0]?.id;

    const nextChains = arm.ikChains.map((ik) => {
      let targetObj = findEmptyForIK(arm.id, ik.id, 'target', ik.targetObjectId);
      if (!targetObj) {
        const newTarget = createEmptyObject({
          id: `empty-ik-t-${arm.id}-${ik.id}`,
          name: `IK Target · ${ik.name}`,
          origin: [...ik.targetPos] as Vec3,
          emptyDisplay: 'diamond',
          emptySize: 0.085,
          color: '#22d3ee',
          groupId: targetGroupId,
          parentArmatureId: arm.id,
          parentBoneId: rootBoneId,
          ikLink: { armatureId: arm.id, ikId: ik.id, role: 'target' },
        });
        nextObjects.push(newTarget);
        objById.set(newTarget.id, newTarget);
        targetObj = newTarget;
        armChanged = true;
        changed = true;
      } else if (
        (targetGroupId && !targetObj.groupId) ||
        targetObj.parentArmatureId !== arm.id ||
        (rootBoneId && !targetObj.parentBoneId)
      ) {
        const idx = nextObjects.findIndex((o) => o.id === targetObj!.id);
        if (idx >= 0) {
          nextObjects[idx] = {
            ...nextObjects[idx],
            groupId: nextObjects[idx].groupId ?? targetGroupId,
            parentArmatureId: arm.id,
            parentBoneId: nextObjects[idx].parentBoneId ?? rootBoneId,
            ikLink: { armatureId: arm.id, ikId: ik.id, role: 'target' },
          };
          objById.set(targetObj.id, nextObjects[idx]);
          targetObj = nextObjects[idx];
          changed = true;
        }
      }

      let poleObj = ik.polePos
        ? findEmptyForIK(arm.id, ik.id, 'pole', ik.poleObjectId)
        : undefined;
      if (ik.polePos && !poleObj) {
        const newPole = createEmptyObject({
          id: `empty-ik-p-${arm.id}-${ik.id}`,
          name: `IK Pole · ${ik.name}`,
          origin: [...ik.polePos] as Vec3,
          emptyDisplay: 'sphere',
          emptySize: 0.06,
          color: '#f472b6',
          groupId: targetGroupId,
          parentArmatureId: arm.id,
          parentBoneId: rootBoneId,
          ikLink: { armatureId: arm.id, ikId: ik.id, role: 'pole' },
        });
        nextObjects.push(newPole);
        objById.set(newPole.id, newPole);
        poleObj = newPole;
        armChanged = true;
        changed = true;
      } else if (
        poleObj &&
        ((targetGroupId && !poleObj.groupId) ||
          poleObj.parentArmatureId !== arm.id ||
          (rootBoneId && !poleObj.parentBoneId))
      ) {
        const idx = nextObjects.findIndex((o) => o.id === poleObj!.id);
        if (idx >= 0) {
          nextObjects[idx] = {
            ...nextObjects[idx],
            groupId: nextObjects[idx].groupId ?? targetGroupId,
            parentArmatureId: arm.id,
            parentBoneId: nextObjects[idx].parentBoneId ?? rootBoneId,
            ikLink: { armatureId: arm.id, ikId: ik.id, role: 'pole' },
          };
          objById.set(poleObj.id, nextObjects[idx]);
          poleObj = nextObjects[idx];
          changed = true;
        }
      }

      const nextTargetId = targetObj.id;
      const nextPoleId = ik.polePos ? (poleObj?.id ?? null) : null;
      if (ik.targetObjectId !== nextTargetId || ik.poleObjectId !== nextPoleId) {
        armChanged = true;
        changed = true;
        return {
          ...ik,
          targetObjectId: nextTargetId,
          poleObjectId: nextPoleId,
        };
      }
      return ik;
    });

    if (!armChanged) return arm;
    return {
      ...arm,
      groupId: targetGroupId ?? arm.groupId,
      ikChains: nextChains,
    };
  });

  return {
    armatures: changed ? nextArmatures : armatures,
    objects: changed ? nextObjects : objects,
    groups: changed ? nextGroups : groups,
    changed,
  };
}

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
  laplacianSmooth?: SceneObject['laplacianSmooth'];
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
  edgeGroups?: SceneObject['edgeGroups'];
  faceGroups?: SceneObject['faceGroups'];
  parentId?: string;
  internal?: boolean;
  curveSkinBinding?: SceneObject['curveSkinBinding'];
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
    laplacianSmooth: input.laplacianSmooth
      ? { ...input.laplacianSmooth }
      : createDefaultLaplacianSmooth(),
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
    ...(input.edgeGroups ? { edgeGroups: cloneEdgeGroups(input.edgeGroups) } : {}),
    ...(input.faceGroups ? { faceGroups: cloneFaceGroups(input.faceGroups) } : {}),
    ...(input.parentId ? { parentId: input.parentId } : {}),
    ...(input.internal ? { internal: true } : {}),
    ...(input.curveSkinBinding ? { curveSkinBinding: deepCloneJson(input.curveSkinBinding) } : {}),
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
    edgeGroups: cloneEdgeGroups(source.edgeGroups),
    faceGroups: cloneFaceGroups(source.faceGroups),
    vertexGroupCollections: cloneVertexGroupCollections(source.vertexGroupCollections),
    collectionIds: source.collectionIds ? [...source.collectionIds] : undefined,
    ...(source.rotation ? { rotation: [...source.rotation] as Vec3 } : {}),
    ...(source.scale ? { scale: [...source.scale] as Vec3 } : {}),
    ...(source.emptyRotation ? { emptyRotation: [...source.emptyRotation] as Vec3 } : {}),
    ...(source.emptyScale ? { emptyScale: [...source.emptyScale] as Vec3 } : {}),
    ...(source.ikLink ? { ikLink: { ...source.ikLink } } : {}),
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
    laplacianSmooth: getLaplacianSmoothConfig(source),
    shrinkwrap: getShrinkwrapConfig(source),
    ...(source.curveData ? { curveData: deepCloneJson(source.curveData) } : {}),
    ...(source.curveSkinData ? { curveSkinData: deepCloneJson(source.curveSkinData) } : {}),
    ...(source.curveSkinBinding ? { curveSkinBinding: deepCloneJson(source.curveSkinBinding) } : {}),
    ...(source.curveMod ? { curveMod: getCurveModifierConfig(source) } : {}),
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
