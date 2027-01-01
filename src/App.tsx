import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Euler, Matrix4, Quaternion, Vector3 } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import {
  Focus,
  Lock,
  MousePointer2,
  Pipette,
  Unlock,
} from 'lucide-react';
import { BottomDock, ToolSettingsTab } from './components/BottomDock';
import { MaterialNodeEditor } from './components/MaterialNodeEditor';
import { GeometryNodeEditor } from './components/GeometryNodeEditor';
import { HelpPanel } from './components/HelpPanel';
import { DrawerPanels, DrawerTab } from './components/DrawerPanels';
import { TopBar } from './components/TopBar';
import { ViewportIcon } from './components/ViewportIcon';
import { WorldAxisGizmo, WorldAxisGizmoHandle } from './components/WorldAxisGizmo';
import { CameraPreset, Viewport3D, Viewport3DHandle } from './components/Viewport3D';
import { ViewportSnapBar } from './components/ViewportSnapBar';
import { ViewportAnimSlider } from './components/ViewportAnimSlider';
import {
  getObjectRotation,
  getObjectScale,
} from './engine/objectTransform';
import { generateSampleBlueprintDataUrl } from './engine/blueprintGenerator';
import {
  deleteSelectionFromMesh,
  dissolveEdgesFromMesh,
  dissolveVerticesFromMesh,
  duplicateEdgesInMesh,
  duplicateFacesInMesh,
  duplicateVerticesInMesh,
  findEdgeRingFromVertices,
  findEdgeRingFromEdges,
  findEdgeLoopFromEdges,
  exportMeshesToOBJ,
  flipMeshAcrossAxis,
  getSelectedVertexIds,
  insertLoopCut,
  limitedDissolveMesh,
  performBridgeEdgeLoops,
  startBridgeSession,
  startExtrudeSession,
  subdivideMesh,
} from './engine/meshOps';
import {
  applyGeometryNodesModifier,
  applyLaplacianSmoothModifier,
  applyShrinkwrapModifier,
  applySmoothModifier,
  applySmoothToolToMesh,
  applySubdivideModifier,
  computeMeshOrigin,
  createDefaultShrinkwrap,
  createDefaultDisplace,
  getDisplaceConfig,
  getLaplacianSmoothConfig,
  applyDisplaceModifier,
  createDefaultSmoothModifier,
  createDefaultSubdivide,
  evaluateObjectModifiers,
  getGeometryNodesModifierConfig,
  getObjectOrigin,
  getShrinkwrapConfig,
  getSmoothModifierConfig,
  getSubdivideConfig,
  graphUsesBaseGeometry,
  SmoothToolOptions,
} from './engine/meshModifiers';
import { applyMirrorModifier } from './engine/mirrorModifier';
import {
  cloneMeshData,
  createPrimitiveMesh,
  makeEdgeKey,
  mergeMeshesIntoOne,
} from './engine/primitives';
import {
  applyArmatureModifier,
  buildRestArmatureSnapshot,
  captureArmatureKeyframe,
  cloneArmatureData,
  computeAutoSkinWeights,
  createHumanoidArmature,
  createHumanoidMannequinMesh,
  createSingleBoneArmature,
  deleteBoneFromArmature,
  evaluateArmaturePose,
  fitArmatureToMesh,
  getArmatureModifierConfig,
  applyPoseAsRestPose,
  resetArmaturePose,
  sampleArmatureAnimation,
  snapIKTargetsToCurrentPose,
} from './engine/rigging';
import {
  createArmatureClipTrack,
  createCameraOrbitPreset,
  createDefaultSceneAnimation,
  createMaterialPulsePreset,
  createObjectBouncePreset,
  createObjectFloatPreset,
  createObjectTurntablePreset,
  deleteTrackKeyframe,
  evaluateSceneAnimation,
  getActiveObjectClip,
  getShapeKeyAnimationPropertyId,
  getTrackOwnerObjectId,
  samplePropertyValue,
  selectObjectClip,
  replaceTrackByKindAndTarget,
  syncObjectTracksIntoClip,
  syncSharedTracksIntoActiveAction,
  togglePropertyKeyframe,
  upsertPropertyKeyframe,
  upsertTrackKeyframe,
} from './engine/animationEngine';
import {
  createDefaultConstraint,
  evaluateObjectConstraints,
  mergeArmatureIKIntoConstraints,
  syncArmatureIKChainsFromConstraints,
  upsertIKConstraintsForArmature,
} from './engine/constraintEngine';
import {
  ActiveBridgeSession,
  ActiveLoopCutSession,
  ActivePieSession,
  AnimatableValue,
  AnimatableValueType,
  ArmatureData,
  ArmatureModifierConfig,
  BasicTransformMode,
  BoneData,
  BridgeSettings,
  CameraProjection,
  ConstraintDefinition,
  ConstraintKind,
  EdgeKey,
  LoopCutSettings,
  MeshData,
  MirrorConfig,
  ObjectGroup,
  PaintSettings,
  PieToolSettings,
  ProportionalEditingSettings,
  PrimitiveType,
  ReferenceImage,
  ReferencePlaneType,
  RigSelection,
  SceneAnimationState,
  SceneCollection,
  SceneObject,
  CustomPropertyDefinition,
  CursorSelectionSettings,
  SelectionHighlightMode,
  SelectionMode,
  SelectionToolMode,
  ShadingMode,
  ShrinkwrapModifierConfig,
  DisplaceModifierConfig,
  CurveData,
  CurveModifierConfig,
  CurvePoint,
  SkeletalAnimationClip,
  SmearSettings,
  LaplacianSmoothModifierConfig,
  SmoothModifierConfig,
  SnapSettings,
  AutoMergeSettings,
  GeometryLink,
  GeometryNode,
  GeometryNodesModifierConfig,
  SubdivideModifierConfig,
  SubdivideToolSettings,
  TransformMode,
  CustomTransformOrientation,
  GizmoOrientation,
  Vec3,
  VertexDisplaySettings,
  VertexGroup,
  VertexGroupCollection,
  EdgeGroup,
  FaceGroup,
} from './engine/types';
import {
  createCustomOrientationFromFaceGroup,
  createCustomOrientationFromFaces,
  createCustomOrientationFromObject,
  getCustomOrientationId,
  makeCustomOrientationKey,
  resolveCustomOrientationQuaternion,
} from './engine/transformOrientation';
import type { CreateCustomOrientationRequest } from './components/TransformOrientationMenu';
import {
  DEFAULT_AUTO_MERGE_SETTINGS,
  DEFAULT_SNAP_SETTINGS,
  detectMovedVertexIds,
  mergeVerticesByDistance,
  remapEdgeGroupsAfterMerge,
  remapSelectionAfterMerge,
  remapVertexGroupsAfterMerge,
} from './engine/snapMerge';
import {
  applyLoopToolsOperation,
  DEFAULT_LOOP_TOOLS_SETTINGS,
  FillHoleMethod,
  fillHolesInMesh,
  LoopToolsAction,
  LoopToolsSettings,
} from './engine/loopTools';
import { autoUnwrapMesh, hasValidUVs } from './engine/uvUnwrap';
import { evaluateCustomPropertyDrivers } from './engine/driverEngine';
import { bevelEdgesFromMesh, insetFacesFromMesh } from './engine/bevelInset';
import { SequenceStepEdit } from './components/SequenceStepEdit';
import { GestureFaceHit, GestureOverlay } from './components/GestureOverlay';
import {
  GestureMatch,
  GestureStroke,
  GestureTemplate,
  SmartSnapResult,
  createDefaultGestureTemplates,
  loadGestureTemplates,
  saveGestureTemplates,
} from './engine/gestureEngine';
import { AnimationPropertyProvider } from './components/AnimatableValue';
import { EDITOR_SCRIPTS } from './scripts';
import { createZeliyaModelingApi } from './zeliya';
import {
  applySlideSession,
  SlideSession,
  startSlideSession,
  updateSlideSessionParams,
} from './engine/slideTool';
import {
  buildPieExtrudeMesh,
  computePieHinge,
  createPieSession,
  resolvePieHingeForRotation,
} from './engine/pieTool';
import { createDefaultMaterialGraph, createTexturedMaterialGraph } from './engine/materialGraph';
import { evaluateShapeKeys } from './engine/shapeKeys';
import {
  createBlankGeometryNodeGraph,
  evaluateGeometryNodeGraph,
  evaluateGeometryNodeGraphAsync,
  isHeavyGeometryGraph,
} from './engine/geometryNodes';
import { useGlobalLoading } from './components/GlobalLoadingOverlay';
import {
  autoHealTreeParentLinks,
  getArmatureCollectionIds,
  getObjectCollectionIds,
  setArmatureCollections,
  setObjectCollections,
  toggleArmatureCollection,
  toggleObjectCollection,
  wouldCreateObjectCycle,
} from './engine/sceneTree';
import {
  cloneMirrorConfig,
  cloneSceneObject,
  cloneSceneObjects,
  createDefaultMirrorConfig,
  createEmptyObject,
  createCurveObject,
  createCurveSkinObject,
  createSceneObject,
  createUniqueId,
  ensureIKControllerEmpties,
  isEmptyObject,
  isCurveObject,
  isCurveSkinObject,
  isInternalCurveSkinChild,
  isInternalObject,
  translateMesh,
} from './engine/objectCore';
import {
  applyCurveModifier,
  createCurvePreset,
  createDefaultCurveData,
  BezierPenTool,
  convertCurvePoint,
  convertCurvePointWithHandles,
  createDefaultCurveGeometry,
  CurveLoftOptions,
  CurvePresetKind,
  curveLocalToWorld,
  deleteCurvePointById,
  ensureExplicitBezierCurve,
  generateCurveMesh,
  getCurveModifierConfig,
  insertCurvePointAtSegment,
  loftCurvesToMesh,
  moveBezierHandle,
  worldToCurveLocal,
} from './engine/curveEngine';
import {
  appendStrokeToCurveSkin,
  applyCurveSkinRigidFollow,
  buildNormalizedSkinPrimitiveMesh,
  convertCurveSkinNode,
  CURVE_SKIN_PRIMITIVE_LABELS,
  CurveSkinPenTool,
  deleteCurveSkinNode,
  deleteCurveSkinSegment,
  getCurveSkinNodeDegree,
  getCurveSkinSegmentWorldData,
  moveCurveSkinHandle,
  moveCurveSkinNode,
  setCurveSkinBridgeLoopCuts,
  setCurveSkinNodeRadius,
  setCurveSkinSegmentMode,
  splitCurveSkinSegment,
  syncCurveSkinBoundMeshes,
} from './engine/curveSkinEngine';
import { CurveToolSettings, ViewportCurveBar } from './components/ViewportCurveBar';
import { CurveSkinEditBar, CurveSkinToolSettings } from './components/CurveSkinEditBar';
import { CurveSkinMeshShelf } from './components/CurveSkinMeshShelf';
import {
  DEFAULT_HIDE_VOLUME_CONFIG,
  HideVolumeConfig,
} from './engine/hideVolume';
import {
  CurveBoundsConfig,
  CurveBoundPickTarget,
  DEFAULT_CURVE_BOUNDS_CONFIG,
  getCurveBoundSlotLabel,
} from './engine/curveBounds';
import { ViewportHideBar } from './components/ViewportHideBar';
import {
  assignNewVerticesToGroups,
  ensureVertexGroups,
  getExclusiveVertexIds,
  getLockedVertexIds,
  getVertexGroupCollectionKey,
  moveVerticesToGroupWithinCollection,
  normalizeVertexGroupCollectionId,
  protectLockedVertexPositions,
  pruneDeletedVertexIdsFromGroups,
} from './engine/vertexGroups';
import {
  getCreaseEdgeWeights,
  getSeamEdgeKeys,
  pruneDeletedEdgesFromGroups,
} from './engine/edgeGroups';
import {
  FACE_GROUP_PALETTE,
  pruneDeletedFacesFromGroups,
} from './engine/faceGroups';
import { clearAndDeleteDataBlockDatabase, getDataBlocksSnapshot, isDataBlockStoreReady, replaceDataBlocks, useDataBlocks } from './engine/dataBlocks';
import { countEnabledAddons, createDefaultAddonsState, mergeAddonsState } from './addons/registry';
import { AddonGuidedStep, AddonObjectPayload, EditorAddonsState } from './addons/types';

const STORAGE_KEY = 'forma3d_studio_v1';
const VERTEX_DISPLAY_STORAGE_KEY = 'forma3d_vertex_display_v1';
const SELECTION_SETTINGS_STORAGE_KEY = 'forma3d_selection_settings_v1';
const SNAP_MERGE_STORAGE_KEY = 'forma3d_snap_merge_v1';
const VIEWPORT_ANIM_SLIDER_STORAGE_KEY = 'forma3d_viewport_anim_slider_v1';
const ADDONS_STORAGE_KEY = 'zeliya_addons_state_v1';

const AUTOSAVE_DB_NAME = 'forma3d-project-autosave';
const AUTOSAVE_STORE_NAME = 'projects';
const AUTOSAVE_RECORD_KEY = 'current-project';

function openAutoSaveDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    let settled = false;
    const timer = window.setTimeout(() => {
      if (settled) return;
      settled = true;
      reject(new Error('Autosave IndexedDB open timed out'));
    }, 3000);
    const request = indexedDB.open(AUTOSAVE_DB_NAME, 1);
    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains(AUTOSAVE_STORE_NAME)) {
        request.result.createObjectStore(AUTOSAVE_STORE_NAME);
      }
    };
    request.onsuccess = () => {
      if (settled) {
        request.result.close();
        return;
      }
      settled = true;
      window.clearTimeout(timer);
      resolve(request.result);
    };
    request.onerror = () => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      reject(request.error);
    };
    request.onblocked = () => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      reject(new Error('Autosave IndexedDB open blocked'));
    };
  });
}

async function readAutoSavedProject(): Promise<Record<string, any> | null> {
  const db = await openAutoSaveDb();
  return new Promise((resolve, reject) => {
    const request = db.transaction(AUTOSAVE_STORE_NAME, 'readonly')
      .objectStore(AUTOSAVE_STORE_NAME).get(AUTOSAVE_RECORD_KEY);
    request.onsuccess = () => {
      db.close();
      resolve(request.result && typeof request.result === 'object' ? request.result : null);
    };
    request.onerror = () => {
      db.close();
      reject(request.error);
    };
  });
}

async function writeAutoSavedProject(project: Record<string, any>): Promise<void> {
  const db = await openAutoSaveDb();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction(AUTOSAVE_STORE_NAME, 'readwrite');
    transaction.objectStore(AUTOSAVE_STORE_NAME).put(project, AUTOSAVE_RECORD_KEY);
    transaction.oncomplete = () => { db.close(); resolve(); };
    transaction.onerror = () => { db.close(); reject(transaction.error); };
    transaction.onabort = () => { db.close(); reject(transaction.error); };
  });
}

const REFERENCE_IMAGES_DB = 'forma3d_reference_images';
const REFERENCE_IMAGES_STORE = 'references';

function openReferenceImagesDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    let settled = false;
    const timer = window.setTimeout(() => {
      if (settled) return;
      settled = true;
      reject(new Error('Reference images IndexedDB open timed out'));
    }, 3000);
    const request = indexedDB.open(REFERENCE_IMAGES_DB, 1);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(REFERENCE_IMAGES_STORE)) {
        db.createObjectStore(REFERENCE_IMAGES_STORE);
      }
    };
    request.onsuccess = () => {
      if (settled) {
        request.result.close();
        return;
      }
      settled = true;
      window.clearTimeout(timer);
      resolve(request.result);
    };
    request.onerror = () => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      reject(request.error);
    };
    request.onblocked = () => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      reject(new Error('Reference images IndexedDB open blocked'));
    };
  });
}

async function loadSavedReferenceImages(): Promise<ReferenceImage[]> {
  const db = await openReferenceImagesDb();
  return new Promise((resolve, reject) => {
    const request = db.transaction(REFERENCE_IMAGES_STORE, 'readonly')
      .objectStore(REFERENCE_IMAGES_STORE).get('all');
    request.onsuccess = () => {
      db.close();
      resolve(Array.isArray(request.result) ? request.result as ReferenceImage[] : []);
    };
    request.onerror = () => {
      db.close();
      reject(request.error);
    };
  });
}

async function saveReferenceImages(images: ReferenceImage[]): Promise<void> {
  const db = await openReferenceImagesDb();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction(REFERENCE_IMAGES_STORE, 'readwrite');
    transaction.objectStore(REFERENCE_IMAGES_STORE).put(images, 'all');
    transaction.oncomplete = () => {
      db.close();
      resolve();
    };
    transaction.onerror = () => {
      db.close();
      reject(transaction.error);
    };
    transaction.onabort = () => {
      db.close();
      reject(transaction.error);
    };
  });
}

function deleteIndexedDatabase(name: string): Promise<void> {
  if (typeof indexedDB === 'undefined') return Promise.resolve();
  return new Promise((resolve) => {
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      resolve();
    };
    const timer = window.setTimeout(finish, 1500);
    try {
      const req = indexedDB.deleteDatabase(name);
      req.onsuccess = finish;
      req.onerror = finish;
      req.onblocked = finish;
    } catch {
      finish();
    }
  });
}

async function clearAllBrowserStorage(): Promise<void> {
  const names = new Set<string>([
    AUTOSAVE_DB_NAME,
    REFERENCE_IMAGES_DB,
  ]);
  await clearAndDeleteDataBlockDatabase();
  if (typeof indexedDB !== 'undefined' && typeof indexedDB.databases === 'function') {
    try {
      const dbs = await indexedDB.databases();
      for (const info of dbs) {
        if (info?.name) names.add(info.name);
      }
    } catch {
      // Ignore browsers that restrict indexedDB.databases()
    }
  }
  await Promise.all(Array.from(names, (name) => deleteIndexedDatabase(name)));
  try {
    localStorage.clear();
  } catch {
    // Ignore storage access errors
  }
  try {
    sessionStorage.clear();
  } catch {
    // Ignore storage access errors
  }
}

function createInitialObjects(): SceneObject[] {
  const cubeMesh = createPrimitiveMesh('cube');
  return [
    {
      id: 'obj-1',
      name: 'Cube 01',
      mesh: cubeMesh,
      origin: computeMeshOrigin(cubeMesh),
      color: '#cbd5e1',
      roughness: 0.45,
      metalness: 0.1,
      ...createDefaultMaterialGraph('#cbd5e1'),
      opacity: 1,
      mirror: createDefaultMirrorConfig(),
      subdivide: createDefaultSubdivide(),
      smoothMod: createDefaultSmoothModifier(),
      shrinkwrap: createDefaultShrinkwrap(),
      displace: createDefaultDisplace(),
      smoothShading: false,
      visible: true,
    },
  ];
}


async function parseGLBProject(buffer: ArrayBuffer): Promise<SceneObject[]> {
  const loader = new GLTFLoader();
  const gltf = await new Promise<any>((resolve, reject) => {
    loader.parse(buffer, '', resolve, reject);
  });
  gltf.scene.updateMatrixWorld(true);

  const template = createInitialObjects()[0];
  const imported: SceneObject[] = [];
  let objectIndex = 0;

  gltf.scene.traverse((node) => {
    const meshNode = node as typeof node & {
      isMesh?: boolean;
      geometry?: import('three').BufferGeometry;
      material?: import('three').Material | import('three').Material[];
      matrixWorld: import('three').Matrix4;
    };
    if (!meshNode.isMesh || !meshNode.geometry) return;

    const geometry = meshNode.geometry;
    const position = geometry.getAttribute('position');
    if (!position || position.count < 3) return;

    const vertices = Array.from({ length: position.count }, (_, index) => {
      const vector = new Vector3(
        position.getX(index), position.getY(index), position.getZ(index)
      ).applyMatrix4(meshNode.matrixWorld);
      return { id: index, pos: [vector.x, vector.y, vector.z] as Vec3 };
    });

    const index = geometry.getIndex();
    const indices = index
      ? Array.from({ length: index.count }, (_, i) => index.getX(i))
      : Array.from({ length: position.count }, (_, i) => i);
    const uvAttribute = geometry.getAttribute('uv');
    const faces = [];
    for (let i = 0; i + 2 < indices.length; i += 3) {
      const vertIds = indices.slice(i, i + 3);
      if (vertIds.some((id) => !Number.isInteger(id) || id < 0 || id >= vertices.length)) continue;
      const uvs: [number, number][] | undefined = uvAttribute
        ? vertIds.map((id) => [uvAttribute.getX(id), uvAttribute.getY(id)] as [number, number])
        : undefined;
      faces.push({ id: faces.length, vertIds, ...(uvs ? { uvs } : {}) });
    }
    if (!faces.length) return;

    const materials = Array.isArray(meshNode.material) ? meshNode.material : [meshNode.material];
    const materialWithColor = materials.find((material) => Boolean((material as any)?.color)) as
      | (import('three').Material & { color?: { getHexString: () => string } })
      | undefined;
    const color = materialWithColor?.color?.getHexString
      ? `#${materialWithColor.color.getHexString()}`
      : template.color;
    const mesh: MeshData = {
      vertices,
      faces,
      nextVertId: vertices.length,
      nextFaceId: faces.length,
    };
    const name = meshNode.name?.trim() || `GLB Mesh ${objectIndex + 1}`;
    imported.push({
      ...template,
      id: `glb-${Date.now()}-${objectIndex++}`,
      name,
      mesh,
      origin: computeMeshOrigin(mesh),
      color,
    });
  });

  return imported;
}


function parseOBJProject(source: string): SceneObject[] {
  const positions: Vec3[] = [];
  const groups: { name: string; faces: number[][] }[] = [];
  let current = { name: 'Object', faces: [] as number[][] };
  groups.push(current);
  source.split(/\r?\n/).forEach((raw) => {
    const line = raw.trim();
    if (!line || line.startsWith('#')) return;
    const parts = line.split(/\s+/);
    if (parts[0] === 'v' && parts.length >= 4) {
      const xyz = parts.slice(1, 4).map(Number);
      if (xyz.every(Number.isFinite)) positions.push([xyz[0], xyz[1], xyz[2]]);
    } else if ((parts[0] === 'o' || parts[0] === 'g') && parts.length > 1) {
      const name = parts.slice(1).join(' ');
      if (current.faces.length === 0 && groups.length === 1 && current.name === 'Object') current.name = name;
      else { current = { name, faces: [] }; groups.push(current); }
    } else if (parts[0] === 'f' && parts.length >= 4) {
      const face = parts.slice(1).map((token) => {
        const index = Number(token.split('/')[0]);
        return index < 0 ? positions.length + index : index - 1;
      }).filter((index) => Number.isInteger(index) && index >= 0 && index < positions.length);
      if (face.length >= 3) current.faces.push(face);
    }
  });
  const template = createInitialObjects()[0];
  return groups.flatMap((group, groupIndex) => {
    const used = [...new Set(group.faces.flat())];
    if (!used.length) return [];
    const remap = new Map(used.map((oldIndex, index) => [oldIndex, index]));
    const mesh: MeshData = {
      vertices: used.map((oldIndex, index) => ({ id: index, pos: positions[oldIndex] })),
      faces: group.faces.map((face, index) => ({ id: index, vertIds: face.map((oldIndex) => remap.get(oldIndex)!).filter((id) => id !== undefined) })),
      nextVertId: used.length, nextFaceId: group.faces.length,
    };
    return [{ ...template, id: 'obj-' + (groupIndex + 1), name: group.name || 'Object ' + (groupIndex + 1), mesh, origin: computeMeshOrigin(mesh) }];
  });
}

export default function App() {
  const { runWithLoading } = useGlobalLoading();
  const dataBlocks = useDataBlocks();
  const dataBlocksReady = isDataBlockStoreReady();
  const [startupEntered, setStartupEntered] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(() => Boolean(document.fullscreenElement));
  useEffect(() => {
    const syncFullscreenState = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', syncFullscreenState);
    return () => document.removeEventListener('fullscreenchange', syncFullscreenState);
  }, []);
  const hasUnsavedChangesRef = useRef(false);
  const savedFingerprintRef = useRef<string | null>(null);
  const lastSavedCameraRef = useRef<string | null>(null);
  const suppressPersistAfterResetRef = useRef(false);
  const resetAwaitingBaselineRef = useRef(false);
  const resetBaselineFingerprintRef = useRef<string | null>(null);
  const [persistSuppressed, setPersistSuppressed] = useState(false);
  const viewportRef = useRef<Viewport3DHandle | null>(null);

  const [objects, setObjects] = useState<SceneObject[]>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved) as { objects?: SceneObject[] };
        if (Array.isArray(parsed.objects)) {
          return autoHealTreeParentLinks(
            parsed.objects.map((o) => ({
              ...o,
              opacity: typeof o.opacity === 'number' ? Math.max(0, Math.min(1, o.opacity)) : 1,
              bumpScale: typeof o.bumpScale === 'number' ? Math.max(0, Math.min(1, o.bumpScale)) : 0.08,
              origin: o.origin ?? computeMeshOrigin(o.mesh),
            }))
          );
        }
      }
    } catch {
      // Ignore invalid saved state
    }
    return createInitialObjects();
  });

  const [collections, setCollections] = useState<SceneCollection[]>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved) as { collections?: SceneCollection[] };
        if (Array.isArray(parsed.collections)) return parsed.collections;
      }
    } catch {
      // Ignore invalid saved state
    }
    return [];
  });

  const [objectGroups, setObjectGroups] = useState<ObjectGroup[]>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved) as { objectGroups?: ObjectGroup[] };
        if (Array.isArray(parsed.objectGroups)) return parsed.objectGroups;
      }
    } catch {
      // Ignore invalid saved state
    }
    return [];
  });

  const [sceneCustomProperties, setSceneCustomProperties] = useState<CustomPropertyDefinition[]>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      const parsed = saved ? JSON.parse(saved) as { sceneCustomProperties?: CustomPropertyDefinition[] } : null;
      return Array.isArray(parsed?.sceneCustomProperties) ? parsed!.sceneCustomProperties! : [];
    } catch { return []; }
  });
  const sceneCustomPropertiesRef = useRef<CustomPropertyDefinition[]>(sceneCustomProperties);
  useEffect(() => {
    sceneCustomPropertiesRef.current = sceneCustomProperties;
  }, [sceneCustomProperties]);

  const [activeObjectId, setActiveObjectId] = useState<string>(() => objects[0]?.id ?? '');
  const [selectedObjectIds, setSelectedObjectIds] = useState<string[]>(() =>
    objects[0]?.id ? [objects[0].id] : []
  );
  const [selectedGroupId, setSelectedGroupId] = useState<string | null>(null);
  const selectedGroupIdRef = useRef<string | null>(selectedGroupId);
  useEffect(() => {
    selectedGroupIdRef.current = selectedGroupId;
  }, [selectedGroupId]);
  const [selectionMode, setSelectionMode] = useState<SelectionMode>('face');
  const selectionModeRef = useRef<SelectionMode>(selectionMode);
  useEffect(() => {
    selectionModeRef.current = selectionMode;
  }, [selectionMode]);
  useEffect(() => {
    setSelectedObjectIds((prev) => {
      const validIds = new Set(objects.map((o) => o.id));
      const filtered = prev.filter((id) => validIds.has(id));
      if (!activeObjectId) {
        return filtered.length === 0 ? prev : [];
      }
      if (!validIds.has(activeObjectId)) {
        return filtered;
      }
      if (filtered[0] === activeObjectId) {
        return filtered.length === prev.length ? prev : filtered;
      }
      return [activeObjectId];
    });
  }, [activeObjectId, objects]);
  const [vertexGroupNewVertexTarget, setVertexGroupNewVertexTarget] = useState('__auto__');
  const [transformMode, setTransformMode] = useState<TransformMode>('translate');
  const [gizmoOrientation, setGizmoOrientation] = useState<GizmoOrientation>('default');
  const [customOrientations, setCustomOrientations] = useState<CustomTransformOrientation[]>([]);
  const [fixedViewportController, setFixedViewportController] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem(SELECTION_SETTINGS_STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved) as { fixedViewportController?: boolean };
        if (typeof parsed.fixedViewportController === 'boolean') return parsed.fixedViewportController;
      }
    } catch { /* Ignore invalid settings */ }
    return true;
  });
  const [pendingTransformMode, setPendingTransformMode] = useState<
    'translate' | 'rotate' | 'scale' | 'extrude' | null
  >(null);
  const [comboTransformModes, setComboTransformModes] = useState<BasicTransformMode[]>([]);
  const [selectionToolMode, setSelectionToolMode] = useState<SelectionToolMode>(() => {
    try {
      const saved = localStorage.getItem(SELECTION_SETTINGS_STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved) as { selectionToolMode?: SelectionToolMode };
        if (
          parsed.selectionToolMode === 'single' ||
          parsed.selectionToolMode === 'rectangle' ||
          parsed.selectionToolMode === 'brush' ||
          parsed.selectionToolMode === 'shortestPath' ||
          parsed.selectionToolMode === 'cursor'
        ) {
          return parsed.selectionToolMode;
        }
      }
    } catch {
      // Ignore invalid selection settings
    }
    return 'single';
  });
  const [cursorSelectionSettings, setCursorSelectionSettings] = useState<CursorSelectionSettings>(() => {
    try {
      const saved = localStorage.getItem(SELECTION_SETTINGS_STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved) as {
          cursorSelectionSettings?: Partial<CursorSelectionSettings>;
        };
        if (parsed.cursorSelectionSettings) {
          const tm = parsed.cursorSelectionSettings.trackingMode;
          const r = parsed.cursorSelectionSettings.radius;
          return {
            trackingMode: tm === 'fixed' ? 'fixed' : 'mouse',
            radius: typeof r === 'number' && Number.isFinite(r) ? Math.max(16, Math.min(120, r)) : 38,
            magnet: Boolean(parsed.cursorSelectionSettings.magnet),
            magnetMultiSelect: Boolean(parsed.cursorSelectionSettings.magnetMultiSelect),
            hideMouse: Boolean(parsed.cursorSelectionSettings.hideMouse),
          };
        }
      }
    } catch {
      // Ignore invalid cursor selection settings
    }
    return { trackingMode: 'mouse', radius: 38, magnet: false, magnetMultiSelect: false, hideMouse: false };
  });
  const [selectionOnlyVisible, setSelectionOnlyVisible] = useState(() => {
    try {
      const saved = localStorage.getItem(SELECTION_SETTINGS_STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved) as { selectionOnlyVisible?: boolean };
        if (typeof parsed.selectionOnlyVisible === 'boolean') return parsed.selectionOnlyVisible;
      }
    } catch {
      // Ignore invalid selection settings
    }
    return false;
  });
  const [selectionHighlightMode, setSelectionHighlightMode] = useState<SelectionHighlightMode>(() => {
    try {
      const saved = localStorage.getItem(SELECTION_SETTINGS_STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved) as { selectionHighlightMode?: SelectionHighlightMode };
        if (
          parsed.selectionHighlightMode === 'edges' ||
          parsed.selectionHighlightMode === 'outline' ||
          parsed.selectionHighlightMode === 'screenOutline'
        ) {
          return parsed.selectionHighlightMode;
        }
      }
    } catch {
      // Ignore invalid selection settings
    }
    return 'edges';
  });
  const [panelOpacity, setPanelOpacity] = useState<number>(() => {
    try {
      const raw = localStorage.getItem('zeliya3d_panel_opacity_v1');
      if (raw !== null) {
        const parsed = parseFloat(raw);
        if (Number.isFinite(parsed)) {
          return Math.max(0.15, Math.min(1, parsed));
        }
      }
    } catch {
      // Ignore invalid saved opacity
    }
    return 1;
  });
  useEffect(() => {
    const clamped = Math.max(0.15, Math.min(1, panelOpacity));
    document.documentElement.style.setProperty('--panel-alpha', String(clamped));
    document.documentElement.style.setProperty('--panel-card-alpha', String(clamped));
    if (suppressPersistAfterResetRef.current || persistSuppressed) return;
    try {
      localStorage.setItem('zeliya3d_panel_opacity_v1', String(clamped));
    } catch {
      // Ignore storage quota errors
    }
  }, [panelOpacity, persistSuppressed]);
  const [shadingMode, setShadingMode] = useState<ShadingMode>('solid');
  const [cameraProjection, setCameraProjection] = useState<CameraProjection>('perspective');
  const worldGizmoRef = useRef<WorldAxisGizmoHandle | null>(null);
  const handleCameraOrientationChange = useCallback(
    (qx: number, qy: number, qz: number, qw: number) => {
      worldGizmoRef.current?.setCameraQuaternion(qx, qy, qz, qw);
    },
    []
  );
  const [orbitLocked, setOrbitLocked] = useState(false);
  const [navigationOnly, setNavigationOnly] = useState(false);
  const [deleteBrushMode, setDeleteBrushMode] = useState(false);
  const selectionToolModeBeforeDeleteBrushRef = useRef<SelectionToolMode | null>(null);
  const restoreSelectionToolModeAfterDeleteBrush = useCallback(() => {
    const previousMode = selectionToolModeBeforeDeleteBrushRef.current;
    if (previousMode) setSelectionToolMode(previousMode);
    selectionToolModeBeforeDeleteBrushRef.current = null;
  }, []);

  const [selectedVerts, setSelectedVerts] = useState<number[]>([]);
  const [selectedEdges, setSelectedEdges] = useState<EdgeKey[]>([]);
  const [selectedFaces, setSelectedFaces] = useState<number[]>([3]); // Start with top face selected for instant extrude

  const [multiSelect, setMultiSelect] = useState<boolean>(false);
  const [loopSelect, setLoopSelect] = useState<boolean>(false);
  const [addIntoActiveMesh, setAddIntoActiveMesh] = useState<boolean>(false);
  const [drawMode, setDrawMode] = useState(false);
  const [drawPrimitiveType, setDrawPrimitiveType] = useState<PrimitiveType>('cube');
  const [drawOrientation, setDrawOrientation] = useState<'camera' | 'world'>('camera');
  const [drawModeType, setDrawModeType] = useState<'free' | 'uniform' | 'sequence'>('free');
  const [drawSequenceStep, setDrawSequenceStep] = useState(1);
  const [curveDrawMode, setCurveDrawMode] = useState(false);
  const [curveEditMode, setCurveEditMode] = useState(false);
  const [bezierPenTool, setBezierPenTool] = useState<BezierPenTool>('edit');
  const [curveToolSettings, setCurveToolSettings] = useState<CurveToolSettings>({
    surfaceSnap: true,
    surfaceOffset: 0.015,
    geometryEnabled: false,
    profile: 'round',
    depth: 0.06,
    extrude: 0.12,
    resolution: 10,
    cyclic: false,
  });
  const [hideVolume, setHideVolume] = useState<HideVolumeConfig>(DEFAULT_HIDE_VOLUME_CONFIG);
  const curveDragBeforeRef = useRef<SceneObject[] | null>(null);
  const [curveSkinEditMode, setCurveSkinEditMode] = useState(false);
  const [curveSkinPenTool, setCurveSkinPenTool] = useState<CurveSkinPenTool>('select');
  const [selectedCurveSkinNodeId, setSelectedCurveSkinNodeId] = useState<string | null>(null);
  const [selectedCurveSkinSegmentId, setSelectedCurveSkinSegmentId] = useState<string | null>(null);
  const [curveSkinSettings, setCurveSkinSettings] = useState<CurveSkinToolSettings>({
    surfaceSnap: false,
    surfaceOffset: 0.015,
    resolution: 14,
  });
  const curveSkinDragBeforeRef = useRef<SceneObject[] | null>(null);
  const [activeDrawer, setActiveDrawer] = useState<DrawerTab | null>(null);
  const [fpsVisible, setFpsVisible] = useState<boolean>(() => {
    try { return localStorage.getItem('zeliya_show_fps') === 'true'; } catch { return false; }
  });
  useEffect(() => {
    if (suppressPersistAfterResetRef.current || persistSuppressed) return;
    try { localStorage.setItem('zeliya_show_fps', String(fpsVisible)); } catch { /* Ignore storage errors */ }
  }, [fpsVisible, persistSuppressed]);
  const [materialWorkspaceOpen, setMaterialWorkspaceOpen] = useState(false);
  const [geometryWorkspaceOpen, setGeometryWorkspaceOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [referenceImages, setReferenceImages] = useState<ReferenceImage[]>([]);
  const [referenceImagesLoaded, setReferenceImagesLoaded] = useState(false);
  const [armatures, setArmatures] = useState<ArmatureData[]>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved) as { armatures?: ArmatureData[] };
        if (Array.isArray(parsed.armatures)) return parsed.armatures;
      }
    } catch {
      // Ignore storage errors
    }
    return [];
  });
  const [activeArmatureId, setActiveArmatureId] = useState<string | null>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved) as {
          activeArmatureId?: string | null;
          armatures?: ArmatureData[];
        };
        if (parsed.activeArmatureId) return parsed.activeArmatureId;
        if (Array.isArray(parsed.armatures) && parsed.armatures.length > 0) {
          return parsed.armatures[0].id;
        }
      }
    } catch {
      // Ignore storage errors
    }
    return null;
  });
  const [rigSelection, setRigSelection] = useState<RigSelection>(null);
  const [constraints, setConstraints] = useState<ConstraintDefinition[]>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved) as {
          constraints?: ConstraintDefinition[];
          armatures?: ArmatureData[];
        };
        const baseList = Array.isArray(parsed.constraints) ? parsed.constraints : [];
        const arms = Array.isArray(parsed.armatures) ? parsed.armatures : [];
        return mergeArmatureIKIntoConstraints(baseList, arms);
      }
    } catch {
      // Ignore storage errors
    }
    return [];
  });
  const constraintsRef = useRef<ConstraintDefinition[]>(constraints);
  useEffect(() => {
    constraintsRef.current = constraints;
  }, [constraints]);
  const armaturesRef = useRef<ArmatureData[]>(armatures);
  useEffect(() => {
    armaturesRef.current = armatures;
  }, [armatures]);
  const objectsRef = useRef<SceneObject[]>(objects);
  useEffect(() => {
    objectsRef.current = objects;
  }, [objects]);
  const [sceneAnimation, setSceneAnimation] = useState<SceneAnimationState>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved) as { sceneAnimation?: SceneAnimationState };
        if (parsed.sceneAnimation && Array.isArray(parsed.sceneAnimation.tracks)) {
          return { ...createDefaultSceneAnimation(), ...parsed.sceneAnimation };
        }
      }
    } catch {
      // Ignore storage errors
    }
    return createDefaultSceneAnimation();
  });
  const [sceneAnimPlaying, setSceneAnimPlaying] = useState(false);
  const [sceneAnimTime, setSceneAnimTime] = useState(0);
  const [showViewportAnimSlider, setShowViewportAnimSlider] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem(VIEWPORT_ANIM_SLIDER_STORAGE_KEY);
      if (saved === '1') return true;
      if (saved === '0') return false;
    } catch {
      // Ignore storage errors
    }
    return false;
  });
  useEffect(() => {
    try {
      localStorage.setItem(VIEWPORT_ANIM_SLIDER_STORAGE_KEY, showViewportAnimSlider ? '1' : '0');
    } catch {
      // Ignore storage errors
    }
  }, [showViewportAnimSlider]);
  const sceneAnimRef = useRef<SceneAnimationState>(sceneAnimation);
  useEffect(() => {
    sceneAnimRef.current = sceneAnimation;
  }, [sceneAnimation]);
  const sceneAnimTimeRef = useRef<number>(sceneAnimTime);
  useEffect(() => {
    sceneAnimTimeRef.current = sceneAnimTime;
  }, [sceneAnimTime]);
  const [paintSettings, setPaintSettings] = useState<PaintSettings>({
    enabled: false,
    tool: 'brush',
    color: '#f59e0b',
    size: 24,
    opacity: 1,
    showUvOverlay: true,
  });
  const [smearSettings, setSmearSettings] = useState<SmearSettings>({
    radius: 85,
    strength: 0.65,
    affectBackfaces: false,
    constantScreenSize: true,
  });
  const [proportionalEditing, setProportionalEditing] = useState<ProportionalEditingSettings>({
    enabled: false,
    radius: 1,
    falloff: 'smooth',
    strength: 1,
    connectedOnly: false,
    projected: false,
    showOverlay: true,
  });
  const [snapSettings, setSnapSettings] = useState<SnapSettings>(() => {
    try {
      const saved = localStorage.getItem(SNAP_MERGE_STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved) as { snap?: Partial<SnapSettings> };
        if (parsed.snap) return { ...DEFAULT_SNAP_SETTINGS, ...parsed.snap };
      }
    } catch {
      // Ignore invalid saved snap settings
    }
    return { ...DEFAULT_SNAP_SETTINGS };
  });
  const [autoMergeSettings, setAutoMergeSettings] = useState<AutoMergeSettings>(() => {
    try {
      const saved = localStorage.getItem(SNAP_MERGE_STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved) as { autoMerge?: Partial<AutoMergeSettings> };
        if (parsed.autoMerge) return { ...DEFAULT_AUTO_MERGE_SETTINGS, ...parsed.autoMerge };
      }
    } catch {
      // Ignore invalid saved auto-merge settings
    }
    return { ...DEFAULT_AUTO_MERGE_SETTINGS };
  });
  const [loopToolsSettings, setLoopToolsSettings] = useState<LoopToolsSettings>(
    DEFAULT_LOOP_TOOLS_SETTINGS
  );
  const [bridgeSettings, setBridgeSettings] = useState<BridgeSettings>({
    segments: 2,
    twist: 0,
    bulge: 0,
  });
  const [loopCutSettings, setLoopCutSettings] = useState<LoopCutSettings>({
    cuts: 1,
    slide: 0.5,
  });
  const [subdivSettings, setSubdivSettings] = useState<SubdivideToolSettings>({
    levels: 1,
  });
  const [bevelAmount, setBevelAmount] = useState(0.12);
  const [bevelSegments, setBevelSegments] = useState(1);
  const [bevelGesturePhase, setBevelGesturePhase] = useState<'idle' | 'width' | 'segments'>('idle');
  const bevelSessionRef = useRef<{ objectId: string; baseMesh: MeshData; edgeKeys: EdgeKey[] } | null>(null);
  const bevelAmountRef = useRef(bevelAmount);
  const bevelSegmentsRef = useRef(bevelSegments);
  useEffect(() => { bevelAmountRef.current = bevelAmount; }, [bevelAmount]);
  useEffect(() => { bevelSegmentsRef.current = bevelSegments; }, [bevelSegments]);
  const [slideSession, setSlideSession] = useState<SlideSession | null>(null);
  const slideSessionRef = useRef<SlideSession | null>(slideSession);
  useEffect(() => { slideSessionRef.current = slideSession; }, [slideSession]);
  const [gestureModeActive, setGestureModeActive] = useState(false);
  const [gestureSmartSnap, setGestureSmartSnap] = useState(true);
  const [gestureTemplates, setGestureTemplates] = useState<GestureTemplate[]>(() =>
    loadGestureTemplates()
  );
  useEffect(() => {
    saveGestureTemplates(gestureTemplates);
  }, [gestureTemplates]);
  const [extrudeCurveBounds, setExtrudeCurveBounds] = useState<CurveBoundsConfig>(() => ({
    ...DEFAULT_CURVE_BOUNDS_CONFIG,
  }));
  const [curveBoundPickTarget, setCurveBoundPickTarget] = useState<CurveBoundPickTarget | null>(null);
  const curveBoundPickTargetRef = useRef<CurveBoundPickTarget | null>(null);
  useEffect(() => { curveBoundPickTargetRef.current = curveBoundPickTarget; }, [curveBoundPickTarget]);
  const [pieSettings, setPieSettings] = useState<PieToolSettings>({
    innerEdges: 4,
    sideEdgesOnly: false,
    curveBounds: { ...DEFAULT_CURVE_BOUNDS_CONFIG },
  });
  const pieSettingsRef = useRef<PieToolSettings>(pieSettings);
  useEffect(() => { pieSettingsRef.current = pieSettings; }, [pieSettings]);
  const [pieSession, setPieSession] = useState<ActivePieSession | null>(null);
  const pieSessionRef = useRef<ActivePieSession | null>(pieSession);
  useEffect(() => { pieSessionRef.current = pieSession; }, [pieSession]);
  const [insetAmount, setInsetAmount] = useState(0.15);
  const [vertexDisplay, setVertexDisplay] = useState<VertexDisplaySettings>(() => {
    try {
      const saved = localStorage.getItem(VERTEX_DISPLAY_STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved) as Partial<VertexDisplaySettings>;
        return {
          size: typeof parsed.size === 'number' ? parsed.size : 1,
          constantScreenSize: Boolean(parsed.constantScreenSize),
          curveConstantScreenSize:
            parsed.curveConstantScreenSize !== undefined
              ? Boolean(parsed.curveConstantScreenSize)
              : true,
          curvePointSize:
            typeof parsed.curvePointSize === 'number' ? parsed.curvePointSize : 1,
        };
      }
    } catch {
      // Ignore invalid saved display settings
    }
    return { size: 1, constantScreenSize: false, curveConstantScreenSize: true, curvePointSize: 1 };
  });
  const [openToolSettings, setOpenToolSettings] = useState<ToolSettingsTab | null>(null);

  const [bridgeSession, setBridgeSession] = useState<ActiveBridgeSession | null>(null);
  const bridgeSessionRef = useRef<ActiveBridgeSession | null>(null);
  useEffect(() => {
    bridgeSessionRef.current = bridgeSession;
  }, [bridgeSession]);
  const [loopCutPickMode, setLoopCutPickMode] = useState<boolean>(false);
  const [loopCutSession, setLoopCutSession] = useState<ActiveLoopCutSession | null>(null);
  const loopCutSessionRef = useRef<ActiveLoopCutSession | null>(null);
  useEffect(() => {
    loopCutSessionRef.current = loopCutSession;
  }, [loopCutSession]);
  const commitActiveToolSessionsRef = useRef<
    (options?: { exclude?: 'bevel' | 'slide' | 'pie' | 'bridge' | 'loopCut'; silent?: boolean }) => SceneObject[] | null
  >(() => null);
  const [editMirrorPlane, setEditMirrorPlane] = useState<boolean>(false);
  const [editTransformPoint, setEditTransformPoint] = useState<boolean>(false);
  const [addonsState, setAddonsState] = useState<EditorAddonsState>(() => {
    try {
      const raw = localStorage.getItem(ADDONS_STORAGE_KEY);
      if (raw) return mergeAddonsState(JSON.parse(raw));
    } catch {
      // Ignore invalid addon cache
    }
    return createDefaultAddonsState();
  });
  const [addonGuidedStep, setAddonGuidedStep] = useState<AddonGuidedStep | null>(null);

  const [autoSaveReady, setAutoSaveReady] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const edgeLoopSelectionRef = useRef(false);

  // Undo / Redo History (synchronized objects + armatures + collections + objectGroups)
  const [history, setHistory] = useState<SceneObject[][]>(() => [cloneSceneObjects(objects)]);
  const [armatureHistory, setArmatureHistory] = useState<ArmatureData[][]>(() => [
    armatures.map((a) => cloneArmatureData(a)),
  ]);
  const [collectionHistory, setCollectionHistory] = useState<SceneCollection[][]>(() => [
    collections.map((c) => ({ ...c })),
  ]);
  const [objectGroupHistory, setObjectGroupHistory] = useState<ObjectGroup[][]>(() => [
    objectGroups.map((g) => ({ ...g })),
  ]);
  const [historyIndex, setHistoryIndex] = useState<number>(0);
  const historyRef = useRef<SceneObject[][]>(history);
  const armatureHistoryRef = useRef<ArmatureData[][]>(armatureHistory);
  const collectionHistoryRef = useRef<SceneCollection[][]>(collectionHistory);
  const objectGroupHistoryRef = useRef<ObjectGroup[][]>(objectGroupHistory);
  const collectionsRef = useRef<SceneCollection[]>(collections);
  const objectGroupsRef = useRef<ObjectGroup[]>(objectGroups);
  const historyIndexRef = useRef<number>(historyIndex);
  useEffect(() => {
    historyRef.current = history;
  }, [history]);
  useEffect(() => {
    armatureHistoryRef.current = armatureHistory;
  }, [armatureHistory]);
  useEffect(() => {
    collectionHistoryRef.current = collectionHistory;
  }, [collectionHistory]);
  useEffect(() => {
    objectGroupHistoryRef.current = objectGroupHistory;
  }, [objectGroupHistory]);
  useEffect(() => {
    collectionsRef.current = collections;
  }, [collections]);
  useEffect(() => {
    objectGroupsRef.current = objectGroups;
  }, [objectGroups]);
  useEffect(() => {
    historyIndexRef.current = historyIndex;
  }, [historyIndex]);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => {
      setToast(null);
    }, 2800);
  }, []);

  // Restore reference images from IndexedDB (supports images larger than localStorage limits).
  useEffect(() => {
    let cancelled = false;
    loadSavedReferenceImages()
      .then((saved) => {
        if (!cancelled) setReferenceImages(saved);
      })
      .catch((error) => {
        console.warn('Could not restore reference images:', error);
      })
      .finally(() => {
        if (!cancelled) setReferenceImagesLoaded(true);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  // Persist reference images, including their source data and placement settings.
  useEffect(() => {
    if (!referenceImagesLoaded || suppressPersistAfterResetRef.current || persistSuppressed) return;
    saveReferenceImages(referenceImages).catch((error) => {
      console.warn('Could not save reference images:', error);
      showToast('Gambar referensi gagal disimpan. Periksa ruang penyimpanan browser.');
    });
  }, [referenceImages, referenceImagesLoaded, persistSuppressed, showToast]);


  // Restore the latest complete Zeliya snapshot before enabling autosave.
  useEffect(() => {
    if (!dataBlocksReady || !referenceImagesLoaded) return;
    let cancelled = false;
    const fallbackTimer = window.setTimeout(() => {
      if (!cancelled) setAutoSaveReady(true);
    }, 4500);
    readAutoSavedProject().then(async (project) => {
      if (cancelled || !project || project.format !== 'zeliya' || !project.state) return;
      const state = project.state;
      if (Array.isArray(state.sceneCustomProperties)) setSceneCustomProperties(state.sceneCustomProperties);
      if (Array.isArray(state.objects)) {
        const healed = autoHealTreeParentLinks(state.objects);
        setObjects(healed);
        setActiveObjectId(state.activeObjectId || healed[0]?.id || '');
        if (Array.isArray(state.history) && state.history.length) {
          const restoredIdx =
            typeof state.historyIndex === 'number'
              ? Math.max(0, Math.min(state.historyIndex, state.history.length - 1))
              : state.history.length - 1;
          setHistory(state.history);
          setHistoryIndex(restoredIdx);
          historyRef.current = state.history;
          historyIndexRef.current = restoredIdx;
          const loadedArmsForHistory = Array.isArray(state.armatures)
            ? (state.armatures as ArmatureData[])
            : [];
          const nextArmHist =
            Array.isArray(state.armatureHistory) && state.armatureHistory.length === state.history.length
              ? (state.armatureHistory as ArmatureData[][])
              : state.history.map(() => loadedArmsForHistory.map((a) => cloneArmatureData(a)));
          setArmatureHistory(nextArmHist);
          armatureHistoryRef.current = nextArmHist;
          const loadedColsForHistory = Array.isArray(state.collections)
            ? (state.collections as SceneCollection[])
            : collectionsRef.current;
          const nextColHist =
            Array.isArray(state.collectionHistory) && state.collectionHistory.length === state.history.length
              ? (state.collectionHistory as SceneCollection[][])
              : state.history.map(() => loadedColsForHistory.map((c) => ({ ...c })));
          setCollectionHistory(nextColHist);
          collectionHistoryRef.current = nextColHist;
          const loadedGrpForHistory = Array.isArray(state.objectGroups)
            ? (state.objectGroups as ObjectGroup[])
            : objectGroupsRef.current;
          const nextGrpHist =
            Array.isArray(state.objectGroupHistory) && state.objectGroupHistory.length === state.history.length
              ? (state.objectGroupHistory as ObjectGroup[][])
              : state.history.map(() => loadedGrpForHistory.map((g) => ({ ...g })));
          setObjectGroupHistory(nextGrpHist);
          objectGroupHistoryRef.current = nextGrpHist;
        } else {
          const initHist = [cloneSceneObjects(healed)];
          setHistory(initHist);
          setHistoryIndex(0);
          historyRef.current = initHist;
          historyIndexRef.current = 0;
          const loadedArmsForHistory = Array.isArray(state.armatures)
            ? (state.armatures as ArmatureData[])
            : [];
          const initArmHist = [loadedArmsForHistory.map((a) => cloneArmatureData(a))];
          setArmatureHistory(initArmHist);
          armatureHistoryRef.current = initArmHist;
          const loadedColsForHistory = Array.isArray(state.collections)
            ? (state.collections as SceneCollection[])
            : collectionsRef.current;
          const initColHist = [loadedColsForHistory.map((c) => ({ ...c }))];
          setCollectionHistory(initColHist);
          collectionHistoryRef.current = initColHist;
          const loadedGrpForHistory = Array.isArray(state.objectGroups)
            ? (state.objectGroups as ObjectGroup[])
            : objectGroupsRef.current;
          const initGrpHist = [loadedGrpForHistory.map((g) => ({ ...g }))];
          setObjectGroupHistory(initGrpHist);
          objectGroupHistoryRef.current = initGrpHist;
        }
      }
      if (state.selectionMode) setSelectionMode(state.selectionMode);
      if (state.transformMode) setTransformMode(state.transformMode);
      if (state.selectionToolMode) setSelectionToolMode(state.selectionToolMode);
      if (typeof state.selectionOnlyVisible === 'boolean') setSelectionOnlyVisible(state.selectionOnlyVisible);
      if (typeof state.fixedViewportController === 'boolean') setFixedViewportController(state.fixedViewportController);
      if (state.shadingMode) setShadingMode(state.shadingMode);
      if (state.cameraProjection) setCameraProjection(state.cameraProjection);
      if (typeof state.orbitLocked === 'boolean') setOrbitLocked(state.orbitLocked);
      if (typeof state.navigationOnly === 'boolean') setNavigationOnly(state.navigationOnly);
      if (typeof state.deleteBrushMode === 'boolean') setDeleteBrushMode(state.deleteBrushMode);
      if (state.pendingTransformMode !== undefined) setPendingTransformMode(state.pendingTransformMode);
      setSelectedVerts(state.selectedVerts || []);
      setSelectedEdges(state.selectedEdges || []);
      setSelectedFaces(state.selectedFaces || []);
      setMultiSelect(Boolean(state.multiSelect));
      setLoopSelect(Boolean(state.loopSelect));
      setAddIntoActiveMesh(Boolean(state.addIntoActiveMesh));
      setDrawMode(Boolean(state.drawMode));
      if (state.drawPrimitiveType) setDrawPrimitiveType(state.drawPrimitiveType);
      if (state.drawOrientation === 'camera' || state.drawOrientation === 'world') setDrawOrientation(state.drawOrientation);
      if (Array.isArray(state.customOrientations)) setCustomOrientations(state.customOrientations);
      if (typeof state.gizmoOrientation === 'string') setGizmoOrientation(state.gizmoOrientation as GizmoOrientation);
      setActiveDrawer(state.activeDrawer || null);
      setMaterialWorkspaceOpen(Boolean(state.materialWorkspaceOpen));
      setGeometryWorkspaceOpen(Boolean(state.geometryWorkspaceOpen));
      if (Array.isArray(state.referenceImages)) setReferenceImages(state.referenceImages);
      if (state.paintSettings) setPaintSettings(state.paintSettings);
      if (state.smearSettings) setSmearSettings(state.smearSettings);
      if (state.proportionalEditing) {
        setProportionalEditing({
          enabled: false,
          radius: 1,
          falloff: 'smooth',
          strength: 1,
          connectedOnly: false,
          projected: false,
          showOverlay: true,
          ...state.proportionalEditing,
        });
      }
      if (state.bridgeSettings) setBridgeSettings(state.bridgeSettings);
      if (state.loopCutSettings) setLoopCutSettings(state.loopCutSettings);
      if (state.subdivSettings) setSubdivSettings(state.subdivSettings);
      if (typeof state.bevelAmount === 'number') setBevelAmount(state.bevelAmount);
      if (typeof state.insetAmount === 'number') setInsetAmount(state.insetAmount);
      if (state.vertexDisplay) setVertexDisplay(state.vertexDisplay);
      setOpenToolSettings(state.openToolSettings || null);
      setBridgeSession(state.bridgeSession || null);
      setLoopCutPickMode(Boolean(state.loopCutPickMode));
      setLoopCutSession(state.loopCutSession || null);
      setEditMirrorPlane(Boolean(state.editMirrorPlane));
      const loadedArms = Array.isArray(state.armatures) ? (state.armatures as ArmatureData[]) : [];
      const loadedGroups = Array.isArray(state.objectGroups) ? (state.objectGroups as ObjectGroup[]) : [];
      if (Array.isArray(state.collections)) {
        const loadedCols = state.collections as SceneCollection[];
        setCollections(loadedCols);
        collectionsRef.current = loadedCols;
      }
      if (Array.isArray(state.objectGroups)) {
        setObjectGroups(loadedGroups);
        objectGroupsRef.current = loadedGroups;
      }
      if (Array.isArray(state.armatures)) {
        setArmatures(loadedArms);
        setActiveArmatureId(
          state.activeArmatureId ?? (loadedArms.length > 0 ? loadedArms[0].id : null)
        );
      }
      if (Array.isArray(state.constraints) || loadedArms.length > 0) {
        const baseCst = Array.isArray(state.constraints) ? (state.constraints as ConstraintDefinition[]) : [];
        setConstraints(mergeArmatureIKIntoConstraints(baseCst, loadedArms));
      }
      if (state.sceneAnimation && Array.isArray(state.sceneAnimation.tracks)) {
        setSceneAnimation({ ...createDefaultSceneAnimation(), ...state.sceneAnimation });
      }
      if (state.addonsState) {
        setAddonsState(mergeAddonsState(state.addonsState));
      }
      if (Array.isArray(state.dataBlocks)) await replaceDataBlocks(state.dataBlocks);
      if (state.camera) {
        // Let the viewport finish mounting before applying the persisted camera.
        await new Promise((resolve) => window.setTimeout(resolve, 350));
        viewportRef.current?.setCameraState(state.camera);
        lastSavedCameraRef.current = JSON.stringify(state.camera);
      }
      savedFingerprintRef.current = null;
      hasUnsavedChangesRef.current = false;
    }).catch((error) => {
      console.warn('Could not restore Zeliya browser autosave:', error);
    }).finally(() => {
      window.clearTimeout(fallbackTimer);
      if (!cancelled) setAutoSaveReady(true);
    });
    return () => {
      cancelled = true;
      window.clearTimeout(fallbackTimer);
    };
  }, [dataBlocksReady, referenceImagesLoaded]);

  // Debounced Zeliya snapshots: never serialize the whole scene on a fixed timer.
  // Camera orbit does not trigger React state updates, so camera state is captured on tab
  // background/page lifecycle events rather than during pointer movement.
  useEffect(() => {
    if (!autoSaveReady || suppressPersistAfterResetRef.current || persistSuppressed) return;
    let writing = false;
    let saveAgain = false;
    let disposed = false;
    const saveSnapshot = () => {
      if (suppressPersistAfterResetRef.current) return;
      if (writing) {
        saveAgain = true;
        return;
      }
      writing = true;
      saveAgain = false;
      const project = {
        format: 'zeliya',
        version: 1,
        savedAt: new Date().toISOString(),
        application: 'Zeliya',
        state: {
          objects, sceneCustomProperties, activeObjectId, selectionMode, transformMode, selectionToolMode,
          selectionOnlyVisible, fixedViewportController, shadingMode, cameraProjection,
          camera: viewportRef.current?.getCameraState() ?? null,
          orbitLocked, navigationOnly, deleteBrushMode, pendingTransformMode,
          selectedVerts, selectedEdges, selectedFaces, multiSelect, loopSelect, addIntoActiveMesh,
          drawMode, drawPrimitiveType, drawOrientation, gizmoOrientation, customOrientations, activeDrawer, materialWorkspaceOpen, geometryWorkspaceOpen, referenceImages, paintSettings, smearSettings, proportionalEditing,
          bridgeSettings, loopCutSettings, subdivSettings, bevelAmount, insetAmount, vertexDisplay,
          openToolSettings, bridgeSession, loopCutPickMode, loopCutSession, editMirrorPlane,
          armatures, activeArmatureId, collections, objectGroups, constraints, sceneAnimation, addonsState,
          history, armatureHistory, collectionHistory, objectGroupHistory, historyIndex, dataBlocks: getDataBlocksSnapshot(),
        },
      };
      void writeAutoSavedProject(project).catch((error) => {
        console.warn('Zeliya browser autosave failed:', error);
      }).finally(() => {
        writing = false;
        if (saveAgain && !disposed) saveSnapshot();
      });
    };
    const timer = window.setTimeout(saveSnapshot, 1600);
    const flush = () => {
      if (document.visibilityState === 'hidden' || !('visibilityState' in document)) {
        saveSnapshot();
      }
    };
    window.addEventListener('pagehide', saveSnapshot);
    document.addEventListener('visibilitychange', flush);
    return () => {
      disposed = true;
      window.clearTimeout(timer);
      window.removeEventListener('pagehide', saveSnapshot);
      document.removeEventListener('visibilitychange', flush);
    };
  }, [autoSaveReady, objects, activeObjectId, selectionMode, transformMode, selectionToolMode,
    selectionOnlyVisible, fixedViewportController, shadingMode, cameraProjection, orbitLocked,
    navigationOnly, deleteBrushMode, pendingTransformMode, selectedVerts, selectedEdges, selectedFaces,
    multiSelect, loopSelect, addIntoActiveMesh, drawMode, drawPrimitiveType, drawOrientation, gizmoOrientation, customOrientations, activeDrawer, materialWorkspaceOpen, geometryWorkspaceOpen,
    referenceImages, paintSettings, smearSettings, proportionalEditing, bridgeSettings, loopCutSettings, subdivSettings,
    bevelAmount, insetAmount, vertexDisplay, openToolSettings, bridgeSession, loopCutPickMode,
    loopCutSession, editMirrorPlane, armatures, activeArmatureId, collections, objectGroups, constraints, sceneAnimation, sceneCustomProperties, addonsState, history, armatureHistory, collectionHistory, objectGroupHistory, historyIndex, dataBlocks, persistSuppressed]);

  // Persist scene objects locally (debounced)
  useEffect(() => {
    if (suppressPersistAfterResetRef.current || persistSuppressed) return;
    const t = window.setTimeout(() => {
      if (suppressPersistAfterResetRef.current) return;
      try {
        localStorage.setItem(
          STORAGE_KEY,
          JSON.stringify({ objects, collections, objectGroups, armatures, activeArmatureId, constraints, sceneAnimation, sceneCustomProperties })
        );
      } catch {
        // Ignore quota exceeded
      }
    }, 450);
    return () => window.clearTimeout(t);
  }, [objects, collections, objectGroups, armatures, activeArmatureId, constraints, sceneAnimation, sceneCustomProperties, persistSuppressed]);

  useEffect(() => {
    if (suppressPersistAfterResetRef.current || persistSuppressed) return;
    try {
      localStorage.setItem(
        VERTEX_DISPLAY_STORAGE_KEY,
        JSON.stringify(vertexDisplay)
      );
    } catch {
      // Ignore storage errors
    }
  }, [vertexDisplay, persistSuppressed]);

  useEffect(() => {
    if (suppressPersistAfterResetRef.current || persistSuppressed) return;
    try {
      localStorage.setItem(
        SNAP_MERGE_STORAGE_KEY,
        JSON.stringify({ snap: snapSettings, autoMerge: autoMergeSettings })
      );
    } catch {
      // Ignore storage errors
    }
  }, [snapSettings, autoMergeSettings, persistSuppressed]);

  useEffect(() => {
    if (suppressPersistAfterResetRef.current || persistSuppressed) return;
    try {
      localStorage.setItem(
        SELECTION_SETTINGS_STORAGE_KEY,
        JSON.stringify({
          selectionToolMode,
          cursorSelectionSettings,
          selectionOnlyVisible,
          selectionHighlightMode,
          fixedViewportController,
        })
      );
    } catch {
      // Ignore storage errors
    }
  }, [selectionToolMode, cursorSelectionSettings, selectionOnlyVisible, selectionHighlightMode, fixedViewportController, persistSuppressed]);

  useEffect(() => {
    if (suppressPersistAfterResetRef.current || persistSuppressed) return;
    try {
      localStorage.setItem(ADDONS_STORAGE_KEY, JSON.stringify(addonsState));
    } catch {
      // Ignore storage errors
    }
  }, [addonsState, persistSuppressed]);

  const projectFingerprint = useMemo(() => JSON.stringify({
    objects, sceneCustomProperties, activeObjectId, selectionMode, transformMode, selectionToolMode,
    selectionOnlyVisible, shadingMode, cameraProjection,
    orbitLocked, navigationOnly, deleteBrushMode, pendingTransformMode,
    selectedVerts, selectedEdges, selectedFaces, multiSelect, loopSelect, addIntoActiveMesh,
    drawMode, drawPrimitiveType, drawOrientation, gizmoOrientation, customOrientations, activeDrawer, materialWorkspaceOpen, geometryWorkspaceOpen, referenceImages, paintSettings, smearSettings, proportionalEditing,
    bridgeSettings, loopCutSettings, subdivSettings, bevelAmount, insetAmount, vertexDisplay,
    openToolSettings, bridgeSession, loopCutPickMode, loopCutSession, editMirrorPlane, armatures, activeArmatureId, constraints, sceneAnimation, addonsState, dataBlocks,
  }), [objects, activeObjectId, selectionMode, transformMode, selectionToolMode, selectionOnlyVisible,
    shadingMode, cameraProjection, orbitLocked, navigationOnly, deleteBrushMode,
    pendingTransformMode, selectedVerts, selectedEdges, selectedFaces, multiSelect, loopSelect, addIntoActiveMesh,
    drawMode, drawPrimitiveType, drawOrientation, gizmoOrientation, customOrientations, activeDrawer, materialWorkspaceOpen, geometryWorkspaceOpen, referenceImages, paintSettings, smearSettings, proportionalEditing, bridgeSettings,
    loopCutSettings, subdivSettings, bevelAmount, insetAmount, vertexDisplay, openToolSettings, bridgeSession,
    loopCutPickMode, loopCutSession, editMirrorPlane, armatures, activeArmatureId, constraints, sceneAnimation, sceneCustomProperties, addonsState, dataBlocks]);
  useEffect(() => {
    if (!dataBlocksReady) return;
    if (resetAwaitingBaselineRef.current) {
      resetAwaitingBaselineRef.current = false;
      resetBaselineFingerprintRef.current = projectFingerprint;
      savedFingerprintRef.current = projectFingerprint;
      hasUnsavedChangesRef.current = false;
      return;
    }
    if (
      suppressPersistAfterResetRef.current &&
      resetBaselineFingerprintRef.current !== null &&
      projectFingerprint !== resetBaselineFingerprintRef.current
    ) {
      suppressPersistAfterResetRef.current = false;
      resetBaselineFingerprintRef.current = null;
      setPersistSuppressed(false);
    }
    if (savedFingerprintRef.current === null) savedFingerprintRef.current = projectFingerprint;
    hasUnsavedChangesRef.current = savedFingerprintRef.current !== projectFingerprint;
  }, [projectFingerprint, dataBlocksReady]);
  useEffect(() => {
    const timer = window.setTimeout(() => {
      if (lastSavedCameraRef.current === null) lastSavedCameraRef.current = JSON.stringify(viewportRef.current?.getCameraState() ?? null);
    }, 900);
    return () => window.clearTimeout(timer);
  }, []);

  // The selected object must be null when the user clears selection.
  // Keep the legacy fallback separately for older operations that still expect an object.
  const selectedObject = useMemo(
    () => objects.find((o) => o.id === activeObjectId),
    [objects, activeObjectId]
  );
  const activeObject = selectedObject ?? objects[0];
  const activeCurveSkinChildParent = useMemo(
    () => isInternalCurveSkinChild(selectedObject, objects),
    [selectedObject, objects]
  );
  const activeCurveSkinParent = useMemo(
    () =>
      selectedObject && isCurveSkinObject(selectedObject)
        ? selectedObject
        : activeCurveSkinChildParent,
    [selectedObject, activeCurveSkinChildParent]
  );

  // The viewport receives evaluated geometry, while the saved mesh always keeps
  // its Basis and relative Shape Key offsets as the editable source of truth.
  const hasEnabledSceneDrivers = useMemo(
    () => sceneCustomProperties.some((p) => p.driver?.enabled),
    [sceneCustomProperties]
  );
  const hasAnimatedShapeKeys = useMemo(
    () =>
      sceneAnimation.tracks.some(
        (tr) => !tr.muted && tr.kind === 'property' && tr.targetId.startsWith('shapeKey:')
      ) ||
      sceneCustomProperties.some(
        (p) => p.driver?.enabled && p.driver.targetPath === 'shapeKeyValue'
      ),
    [sceneAnimation.tracks, sceneCustomProperties]
  );
  const hasMeshRebuildingDrivers = useMemo(
    () =>
      sceneCustomProperties.some(
        (p) =>
          p.driver?.enabled &&
          (p.driver.targetPath === 'shapeKeyValue' ||
            p.driver.targetPath === 'smoothFactor' ||
            p.driver.targetPath === 'shrinkwrapOffset' ||
            p.driver.targetPath === 'subdivideLevels')
      ),
    [sceneCustomProperties]
  );
  // Keep mesh/object references stable during 60fps playback unless shape keys or mesh-modifier drivers read time.
  // Transform & material playback/drivers are applied smoothly in-place by Viewport3D's RAF loop.
  const meshEvalTime =
    hasAnimatedShapeKeys || hasMeshRebuildingDrivers || (hasEnabledSceneDrivers && !sceneAnimPlaying)
      ? sceneAnimTime
      : 0;

  const drivenCustomPropertyValues = useMemo(() => {
    if (!hasEnabledSceneDrivers) return new Map<string, number>();
    const animatedValues: Record<string, number> = {};
    for (const property of sceneCustomProperties) {
      const animated = samplePropertyValue(sceneAnimation, property.id, meshEvalTime);
      if (typeof animated === 'number') animatedValues[property.id] = animated;
    }
    return evaluateCustomPropertyDrivers(sceneCustomProperties, animatedValues, objects, {
      timeSec: meshEvalTime,
      fps: sceneAnimation.fps,
    }).values;
  }, [hasEnabledSceneDrivers, sceneCustomProperties, sceneAnimation, meshEvalTime, objects]);

  const viewportObjects = useMemo(() => {
    const needsActiveShapeKeyPreview =
      selectionMode !== 'object' &&
      Boolean(activeObjectId) &&
      objects.some((o) => o.id === activeObjectId && Boolean(o.mesh.activeShapeKeyId));
    if (!hasEnabledSceneDrivers && !hasAnimatedShapeKeys && !needsActiveShapeKeyPreview) {
      return objects;
    }
    let changed = false;
    const next = objects.map((object) => {
      // Driver targets are applied to evaluated viewport objects only; source scene data stays editable and undo-safe.
      const drivenObject = hasEnabledSceneDrivers
        ? sceneCustomProperties.reduce((current, property) => {
            const driver = property.driver;
            const value = drivenCustomPropertyValues.get(property.id);
            if (!driver?.enabled || driver.targetObjectId !== object.id || typeof value !== 'number') return current;
            if (sceneAnimPlaying && (driver.targetPath === 'roughness' || driver.targetPath === 'metalness' || driver.targetPath === 'opacity' || driver.targetPath === 'visible' || driver.targetPath === 'locationX' || driver.targetPath === 'locationY' || driver.targetPath === 'locationZ')) {
              return current;
            }
            if (driver.targetPath === 'roughness') return { ...current, roughness: Math.max(0, Math.min(1, value)) };
            if (driver.targetPath === 'metalness') return { ...current, metalness: Math.max(0, Math.min(1, value)) };
            if (driver.targetPath === 'opacity') return { ...current, opacity: Math.max(0, Math.min(1, value)) };
            if (driver.targetPath === 'visible') return { ...current, visible: value >= 0.5 };
            if (driver.targetPath === 'smoothFactor') return current.smoothMod ? { ...current, smoothMod: { ...current.smoothMod, factor: Math.max(0, Math.min(1, value)) } } : current;
            if (driver.targetPath === 'shrinkwrapOffset') return current.shrinkwrap ? { ...current, shrinkwrap: { ...current.shrinkwrap, offset: value } } : current;
            if (driver.targetPath === 'subdivideLevels') return current.subdivide ? { ...current, subdivide: { ...current.subdivide, levels: Math.max(1, Math.min(6, Math.round(value))) } } : current;
            if (driver.targetPath === 'locationX' || driver.targetPath === 'locationY' || driver.targetPath === 'locationZ') {
              const axis = driver.targetPath === 'locationX' ? 0 : driver.targetPath === 'locationY' ? 1 : 2;
              const origin: Vec3 = [...(current.origin ?? [0, 0, 0])] as Vec3;
              origin[axis] = value;
              return { ...current, origin };
            }
            return current;
          }, object)
        : object;
      const shapeKeys = drivenObject.mesh.shapeKeys;
      const hasObjShapeKeys = Boolean(shapeKeys && shapeKeys.length > 0);
      if (!hasObjShapeKeys) {
        if (drivenObject !== object) changed = true;
        return drivenObject;
      }
      changed = true;
      const animatedShapeKeys = (shapeKeys ?? []).map((key) => {
        const propertyId = getShapeKeyAnimationPropertyId(object.id, key.id);
        const animatedValue = samplePropertyValue(sceneAnimation, propertyId, meshEvalTime);
        const driverProperty = sceneCustomProperties.find((property) =>
          property.driver?.enabled && property.driver.targetPath === 'shapeKeyValue' &&
          property.driver.targetObjectId === object.id && property.driver.targetShapeKeyId === key.id
        );
        const drivenValue = driverProperty ? drivenCustomPropertyValues.get(driverProperty.id) : undefined;
        const value = typeof drivenValue === 'number' ? drivenValue : animatedValue;
        return typeof value === 'number' ? { ...key, value: Math.max(key.sliderMin, Math.min(key.sliderMax, value)) } : key;
      });
      const animatedMesh = { ...object.mesh, shapeKeys: animatedShapeKeys };
      if (selectionMode !== 'object' && object.id === activeObjectId && animatedMesh.activeShapeKeyId) {
        const editMesh = {
          ...animatedMesh,
          shapeKeys: animatedShapeKeys.map((key) =>
            key.id === animatedMesh.activeShapeKeyId ? { ...key, value: 1, mute: false } : key
          ),
        };
        return { ...drivenObject, mesh: evaluateShapeKeys(editMesh, drivenObject.vertexGroups ?? []) };
      }
      return { ...drivenObject, mesh: evaluateShapeKeys(animatedMesh, drivenObject.vertexGroups ?? []) };
    });
    return changed ? next : objects;
  }, [
    objects,
    selectionMode,
    activeObjectId,
    sceneAnimation,
    meshEvalTime,
    sceneAnimPlaying,
    sceneCustomProperties,
    drivenCustomPropertyValues,
    hasEnabledSceneDrivers,
    hasAnimatedShapeKeys,
  ]);

  const hadObjectConstraintPreviewRef = useRef(false);
  // Apply live non-destructive Object Constraints in Viewport3D whenever idle (animation loop handles playback/scrub).
  useEffect(() => {
    if (sceneAnimPlaying) return;
    const hasObjectConstraint = constraints.some((c) => c.ownerKind === 'object');
    if (!hasObjectConstraint) {
      if (hadObjectConstraintPreviewRef.current) {
        hadObjectConstraintPreviewRef.current = false;
        viewportRef.current?.resetAnimationPreview();
      }
      return;
    }
    const evaluated = evaluateObjectConstraints(constraints, viewportObjects);
    if (hadObjectConstraintPreviewRef.current) {
      viewportRef.current?.resetAnimationPreview();
    }
    if (Object.keys(evaluated).length > 0) {
      hadObjectConstraintPreviewRef.current = true;
      viewportRef.current?.previewAnimationFrame({ objects: evaluated });
    } else {
      hadObjectConstraintPreviewRef.current = false;
    }
  }, [constraints, viewportObjects, sceneAnimPlaying]);

  const pushHistory = useCallback(
    (
      nextObjects: SceneObject[],
      nextArmatures?: ArmatureData[],
      nextCollections?: SceneCollection[],
      nextObjectGroups?: ObjectGroup[]
    ) => {
      // Compare against the last committed history snapshot (not live `objects`),
      // because interactive previews (Extrude, Loop Cut, Bridge, Bevel) mutate `objects`
      // before commit and would otherwise hide newly created vertices.
      const curIdx = historyIndexRef.current;
      const curHist = historyRef.current;
      const baselineObjects = curHist[curIdx] ?? objectsRef.current;
      const normalizedObjects = nextObjects.map((next) => {
        const previous = baselineObjects.find((p) => p.id === next.id);
        if (!previous?.vertexGroups?.length) return next;
        const nextGroups = assignNewVerticesToGroups(
          previous.mesh,
          next.mesh,
          next.vertexGroups ?? previous.vertexGroups,
          vertexGroupNewVertexTarget,
          next.activeVertexGroupCollectionId ?? previous.activeVertexGroupCollectionId,
          next.vertexGroupCollections ?? previous.vertexGroupCollections
        );
        return nextGroups === next.vertexGroups ? next : { ...next, vertexGroups: nextGroups };
      });
      const objSnap = cloneSceneObjects(normalizedObjects);
      const armSnap = (nextArmatures ?? armaturesRef.current).map((a) => cloneArmatureData(a));
      const colSnap = (nextCollections ?? collectionsRef.current).map((c) => ({ ...c }));
      const grpSnap = (nextObjectGroups ?? objectGroupsRef.current).map((g) => ({ ...g }));

      const pad = <T,>(arr: T[][], fallback: T[]): T[][] =>
        arr.length >= curHist.length
          ? arr
          : [...arr, ...Array.from({ length: curHist.length - arr.length }, () => fallback)];

      const slicedObj = curHist.slice(0, curIdx + 1);
      const updatedObj = [...slicedObj, objSnap];
      if (updatedObj.length > 40) updatedObj.shift();

      const updatedArm = [
        ...pad(armatureHistoryRef.current, armaturesRef.current.map((a) => cloneArmatureData(a))).slice(0, curIdx + 1),
        armSnap,
      ];
      if (updatedArm.length > 40) updatedArm.shift();

      const updatedCol = [
        ...pad(collectionHistoryRef.current, collectionsRef.current.map((c) => ({ ...c }))).slice(0, curIdx + 1),
        colSnap,
      ];
      if (updatedCol.length > 40) updatedCol.shift();

      const updatedGrp = [
        ...pad(objectGroupHistoryRef.current, objectGroupsRef.current.map((g) => ({ ...g }))).slice(0, curIdx + 1),
        grpSnap,
      ];
      if (updatedGrp.length > 40) updatedGrp.shift();

      const nextIdx = updatedObj.length - 1;
      historyRef.current = updatedObj;
      armatureHistoryRef.current = updatedArm;
      collectionHistoryRef.current = updatedCol;
      objectGroupHistoryRef.current = updatedGrp;
      historyIndexRef.current = nextIdx;
      setHistory(updatedObj);
      setArmatureHistory(updatedArm);
      setCollectionHistory(updatedCol);
      setObjectGroupHistory(updatedGrp);
      setHistoryIndex(nextIdx);
      objectsRef.current = objSnap;
      setObjects(objSnap);
      if (nextArmatures) {
        armaturesRef.current = armSnap;
        setArmatures(armSnap);
      }
      if (nextCollections) {
        collectionsRef.current = colSnap;
        setCollections(colSnap);
      }
      if (nextObjectGroups) {
        objectGroupsRef.current = grpSnap;
        setObjectGroups(grpSnap);
      }
    },
    [vertexGroupNewVertexTarget]
  );

  const pushArmatureHistory = useCallback(
    (
      nextArmatures: ArmatureData[],
      nextObjects?: SceneObject[],
      nextCollections?: SceneCollection[],
      nextObjectGroups?: ObjectGroup[]
    ) => {
      pushHistory(
        nextObjects ?? objectsRef.current,
        nextArmatures,
        nextCollections,
        nextObjectGroups
      );
    },
    [pushHistory]
  );

  const restoreHistoryEntry = useCallback((targetIdx: number) => {
    const curHist = historyRef.current;
    if (targetIdx < 0 || targetIdx >= curHist.length) return;
    const restoredObjs = cloneSceneObjects(curHist[targetIdx]);
    const armHist = armatureHistoryRef.current;
    const restoredArmsRaw = armHist[targetIdx];
    const restoredArms = restoredArmsRaw
      ? restoredArmsRaw.map((a) => cloneArmatureData(a))
      : null;
    const colHist = collectionHistoryRef.current;
    const restoredCols = colHist[targetIdx]
      ? colHist[targetIdx].map((c) => ({ ...c }))
      : null;
    const grpHist = objectGroupHistoryRef.current;
    const restoredGrps = grpHist[targetIdx]
      ? grpHist[targetIdx].map((g) => ({ ...g }))
      : null;

    historyIndexRef.current = targetIdx;
    setHistoryIndex(targetIdx);
    objectsRef.current = restoredObjs;
    setObjects(restoredObjs);

    if (restoredCols) {
      collectionsRef.current = restoredCols;
      setCollections(restoredCols);
    }
    if (restoredGrps) {
      objectGroupsRef.current = restoredGrps;
      setObjectGroups(restoredGrps);
      setSelectedGroupId((prevGrpId) => {
        if (prevGrpId && restoredGrps.some((g) => g.id === prevGrpId)) return prevGrpId;
        if (selectionModeRef.current === 'group') setSelectionMode('object');
        return null;
      });
    }

    if (restoredArms) {
      armaturesRef.current = restoredArms;
      setArmatures(restoredArms);
      setConstraints((prev) =>
        mergeArmatureIKIntoConstraints(
          prev.filter((c) => c.ownerKind !== 'bone' || restoredArms.some((a) => a.id === c.ownerId)),
          restoredArms
        )
      );
      setActiveArmatureId((prevId) => {
        if (prevId && restoredArms.some((a) => a.id === prevId)) return prevId;
        return restoredArms[0]?.id ?? null;
      });
      setRigSelection((prevSel) => {
        if (!prevSel) return null;
        const arm = restoredArms.find((a) => a.id === prevSel.armatureId);
        if (!arm) return null;
        if (prevSel.kind === 'armature') return prevSel;
        if (prevSel.kind === 'bone') {
          if (arm.bones.some((b) => b.id === prevSel.boneId)) return prevSel;
          return selectionModeRef.current === 'bone' && arm.bones[0]
            ? { kind: 'bone', armatureId: arm.id, boneId: arm.bones[0].id }
            : { kind: 'armature', armatureId: arm.id };
        }
        if (arm.ikChains.some((ik) => ik.id === prevSel.ikId)) return prevSel;
        return null;
      });
      if (restoredArms.length === 0 && selectionModeRef.current === 'bone') {
        setSelectionMode('object');
      }
    }

    setSelectedVerts([]);
    setSelectedEdges([]);
    setSelectedFaces([]);
  }, []);

  const handleUndo = useCallback(() => {
    if (bridgeSession) {
      setBridgeSession(null);
    }
    if (loopCutSession) {
      setLoopCutSession(null);
    }
    bevelSessionRef.current = null;
    setBevelGesturePhase('idle');
    slideSessionRef.current = null;
    setSlideSession(null);
    pieSessionRef.current = null;
    setPieSession(null);
    setOpenToolSettings(null);
    setLoopCutPickMode(false);
    const curIdx = historyIndexRef.current;
    if (curIdx <= 0) return;
    restoreHistoryEntry(curIdx - 1);
  }, [bridgeSession, loopCutSession, restoreHistoryEntry]);

  const handleRedo = useCallback(() => {
    bevelSessionRef.current = null;
    setBevelGesturePhase('idle');
    slideSessionRef.current = null;
    setSlideSession(null);
    pieSessionRef.current = null;
    setPieSession(null);
    setOpenToolSettings(null);
    const curIdx = historyIndexRef.current;
    if (curIdx >= historyRef.current.length - 1) return;
    restoreHistoryEntry(curIdx + 1);
  }, [restoreHistoryEntry]);

  const handleUpdateSelection = useCallback(
    (verts: number[], edges: EdgeKey[], faces: number[]) => {
      edgeLoopSelectionRef.current = false;
      if (bridgeSession) {
        pushHistory(objects);
        setBridgeSession(null);
      }
      if (loopCutSession) {
        pushHistory(objects);
        setLoopCutSession(null);
      }
      if (pieSessionRef.current) {
        pushHistory(objects);
        pieSessionRef.current = null;
        setPieSession(null);
      }
      setSelectedVerts(verts);
      setSelectedEdges(edges);
      setSelectedFaces(faces);
      const hasModeSelection =
        selectionMode === 'vertex'
          ? verts.length > 0
          : selectionMode === 'edge'
          ? edges.length > 0
          : selectionMode === 'face'
          ? faces.length > 0
          : true;
      if (pendingTransformMode && hasModeSelection && selectionToolMode !== 'cursor') {
        setTransformMode(pendingTransformMode);
        setPendingTransformMode(null);
      } else if (
        selectionToolMode === 'cursor' &&
        !hasModeSelection &&
        (transformMode === 'translate' ||
          transformMode === 'rotate' ||
          transformMode === 'scale' ||
          transformMode === 'extrude')
      ) {
        // In cursor mode, let the user finish picking elements with the cursor before re-attaching the gizmo on double-tap.
        setPendingTransformMode(transformMode);
        setTransformMode('select');
      }
    },
    [
      bridgeSession,
      loopCutSession,
      objects,
      pushHistory,
      pendingTransformMode,
      selectionMode,
      selectionToolMode,
      transformMode,
    ]
  );

  const handleConfirmPendingTransform = useCallback(() => {
    if (!pendingTransformMode) return;
    const hasModeSelection =
      selectionMode === 'vertex'
        ? selectedVerts.length > 0
        : selectionMode === 'edge'
        ? selectedEdges.length > 0
        : selectionMode === 'face'
        ? selectedFaces.length > 0
        : Boolean(activeObjectId);
    if (!hasModeSelection) {
      showToast('Arahkan kursor ke elemen terlebih dahulu, lalu ketuk 2× virtual mouse');
      return;
    }
    setTransformMode(pendingTransformMode);
    setPendingTransformMode(null);
  }, [
    pendingTransformMode,
    selectionMode,
    selectedVerts.length,
    selectedEdges.length,
    selectedFaces.length,
    activeObjectId,
    showToast,
  ]);

  const handleSelectEdgeRingFromVertices = useCallback(() => {
    edgeLoopSelectionRef.current = false;
    if (!activeObject) return;
    const ringEdges =
      selectionMode === 'edge'
        ? findEdgeRingFromEdges(activeObject.mesh, selectedEdges)
        : findEdgeRingFromVertices(activeObject.mesh, selectedVerts);
    if (ringEdges.length === 0) {
      showToast(
        selectionMode === 'edge'
          ? 'Pilih edge pada mesh quad terlebih dahulu'
          : 'Pilih minimal satu vertex pada face quad terlebih dahulu'
      );
      return;
    }
    setSelectionMode('edge');
    setSelectedVerts([]);
    setSelectedFaces([]);
    setSelectedEdges(ringEdges);
    setTransformMode('select');
    setPendingTransformMode(null);
    showToast('Edge Ring dipilih (' + ringEdges.length + ' edge)');
  }, [activeObject, selectionMode, selectedEdges, selectedVerts, showToast]);

  const handleSelectEdgeLoop = useCallback(() => {
    edgeLoopSelectionRef.current = false;
    if (!activeObject || selectionMode !== 'edge') return;
    const loopEdges = findEdgeLoopFromEdges(activeObject.mesh, selectedEdges);
    if (loopEdges.length === 0) {
      showToast('Pilih minimal satu edge untuk membuat edge loop');
      return;
    }
    setSelectionMode('edge');
    setSelectedVerts([]);
    setSelectedFaces([]);
    setSelectedEdges(loopEdges);
    edgeLoopSelectionRef.current = true;
    setTransformMode('select');
    setPendingTransformMode(null);
    showToast('Edge Loop dipilih (' + loopEdges.length + ' edge)');
  }, [activeObject, selectionMode, selectedEdges, showToast]);

  const handleChangeSelectionMode = useCallback(
    (mode: SelectionMode) => {
      commitActiveToolSessionsRef.current();
      if (deleteBrushMode) restoreSelectionToolModeAfterDeleteBrush();
      setDeleteBrushMode(false);
      setOpenToolSettings(null);
      setPendingTransformMode(null);
      setLoopCutPickMode(false);
      setEditMirrorPlane(false);
      setPaintSettings((prev) => (prev.enabled ? { ...prev, enabled: false } : prev));
      if (
        activeObject &&
        isEmptyObject(activeObject) &&
        (mode === 'vertex' || mode === 'edge' || mode === 'face')
      ) {
        return;
      }
      if (
        selectedObject &&
        isInternalObject(selectedObject) &&
        !isInternalCurveSkinChild(selectedObject, objects) &&
        (mode === 'vertex' || mode === 'edge' || mode === 'face')
      ) {
        return;
      }
      if (mode === 'bone') {
        const currentArm =
          (rigSelection?.armatureId
            ? armatures.find((a) => a.id === rigSelection.armatureId)
            : null) ??
          armatures.find((a) => a.id === activeArmatureId) ??
          armatures[0] ??
          null;
        setTransformMode((current) => (current === 'smear' ? 'translate' : current));
        setSelectedVerts([]);
        setSelectedEdges([]);
        setSelectedFaces([]);
        setSelectionMode('bone');
        if (currentArm && rigSelection?.kind !== 'bone' && currentArm.bones[0]) {
          setActiveArmatureId(currentArm.id);
          setRigSelection({ kind: 'bone', armatureId: currentArm.id, boneId: currentArm.bones[0].id });
        }
        return;
      }
      if (mode === 'group') {
        const currentArm = armatures.find((a) => a.id === activeArmatureId) ?? armatures[0] ?? null;
        const targetGroupId =
          selectedGroupId ??
          activeObject?.groupId ??
          currentArm?.groupId ??
          null;
        if (!targetGroupId) return;
        setSelectedGroupId(targetGroupId);
        setTransformMode((current) =>
          current === 'extrude' || current === 'smear' ? 'translate' : current
        );
        setSelectedVerts([]);
        setSelectedEdges([]);
        setSelectedFaces([]);
        if (rigSelection?.kind === 'bone') {
          setRigSelection({ kind: 'armature', armatureId: rigSelection.armatureId });
        }
        setSelectionMode('group');
        return;
      }
      if (selectionMode === 'bone' && mode === 'object') {
        setTransformMode((current) =>
          current === 'extrude' || current === 'smear' ? 'translate' : current
        );
        setSelectedVerts([]);
        setSelectedEdges([]);
        setSelectedFaces([]);
        if (rigSelection?.kind === 'bone') {
          const arm = armatures.find((a) => a.id === rigSelection.armatureId);
          if (arm?.groupId) {
            setSelectedGroupId(arm.groupId);
            const grpObjs = objects.filter((o) => o.groupId === arm.groupId);
            setSelectedObjectIds(grpObjs.map((o) => o.id));
            setActiveObjectId(grpObjs[0]?.id ?? '');
            setRigSelection(null);
          } else {
            setRigSelection({ kind: 'armature', armatureId: rigSelection.armatureId });
          }
        }
        setSelectionMode('object');
        return;
      }
      if (mode === 'object') {
        setTransformMode((current) =>
          current === 'extrude' || current === 'smear' ? 'translate' : current
        );
        // Entering Object Mode while an item in a group is active selects the whole group.
        const currentGroupId = selectedGroupId ?? activeObject?.groupId ?? null;
        if (currentGroupId && objectGroups.some((g) => g.id === currentGroupId)) {
          setSelectedGroupId(currentGroupId);
          const grpObjs = objects.filter((o) => o.groupId === currentGroupId);
          if (grpObjs.length > 0) {
            setSelectedObjectIds(grpObjs.map((o) => o.id));
            if (!grpObjs.some((o) => o.id === activeObjectId)) {
              setActiveObjectId(grpObjs[0].id);
            }
          }
          if (rigSelection?.kind === 'bone') {
            setRigSelection(null);
          }
        } else if (rigSelection?.kind === 'bone') {
          setRigSelection({ kind: 'armature', armatureId: rigSelection.armatureId });
        }
      }
      // Convert the current component selection into the destination mode instead
      // of clearing it. This mirrors Blender's selection-mode conversion behavior.
      if (
        mode === 'object' ||
        selectionMode === 'object' ||
        selectionMode === 'group' ||
        selectionMode === 'bone'
      ) {
        setSelectedVerts([]);
        setSelectedEdges([]);
        setSelectedFaces([]);
      } else if (mode === selectionMode) {
        // Keep the current selection unchanged.
      } else {
        const mesh = activeObject?.mesh;
        if (!mesh) {
          setSelectedVerts([]);
          setSelectedEdges([]);
          setSelectedFaces([]);
        } else {
          const edgeKey = (a: number, b: number): EdgeKey =>
            a < b ? `${a}:${b}` : `${b}:${a}`;
          const selectedVertSet = new Set(selectedVerts);
          const selectedEdgeSet = new Set(selectedEdges);
          const selectedFaceSet = new Set(selectedFaces);

          let nextVerts: number[] = [];
          let nextEdges: EdgeKey[] = [];
          let nextFaces: number[] = [];

          if (selectionMode === 'face') {
            const faces = mesh.faces.filter((face) => selectedFaceSet.has(face.id));
            if (mode === 'vertex') {
              nextVerts = [...new Set(faces.flatMap((face) => face.vertIds))];
            } else if (mode === 'edge') {
              nextEdges = [...new Set(faces.flatMap((face) =>
                face.vertIds.map((id, index) =>
                  edgeKey(id, face.vertIds[(index + 1) % face.vertIds.length])
                )
              ))];
            }
          } else if (selectionMode === 'edge') {
            const edges = selectedEdges.map((key) => key.split(':').map(Number) as [number, number]);
            if (mode === 'vertex') {
              nextVerts = [...new Set(edges.flatMap(([a, b]) => [a, b]))];
            } else if (mode === 'face') {
              nextFaces = mesh.faces
                .filter((face) => face.vertIds.length >= 3)
                .filter((face) => face.vertIds.every((id, index) =>
                  selectedEdgeSet.has(edgeKey(id, face.vertIds[(index + 1) % face.vertIds.length]))
                ))
                .map((face) => face.id);
            }
          } else if (selectionMode === 'vertex') {
            if (mode === 'edge') {
              nextEdges = [...new Set(mesh.faces.flatMap((face) =>
                face.vertIds.flatMap((id, index) => {
                  const nextId = face.vertIds[(index + 1) % face.vertIds.length];
                  return selectedVertSet.has(id) && selectedVertSet.has(nextId)
                    ? [edgeKey(id, nextId)]
                    : [];
                })
              ))];
            } else if (mode === 'face') {
              nextFaces = mesh.faces
                .filter((face) => face.vertIds.length >= 3)
                .filter((face) => face.vertIds.every((id) => selectedVertSet.has(id)))
                .map((face) => face.id);
            }
          }

          setSelectedVerts(nextVerts);
          setSelectedEdges(nextEdges);
          setSelectedFaces(nextFaces);
        }
      }
      setSelectionMode(mode);
    },
    [
      deleteBrushMode,
      restoreSelectionToolModeAfterDeleteBrush,
      activeObject,
      selectedObject,
      activeObjectId,
      activeArmatureId,
      armatures,
      objects,
      objectGroups,
      rigSelection,
      selectedGroupId,
      selectionMode,
      selectedVerts,
      selectedEdges,
      selectedFaces,
    ]
  );

  const handleChangeTransformMode = useCallback(
    (mode: TransformMode, opts?: { keepCombo?: boolean }) => {
      commitActiveToolSessionsRef.current();
      if (deleteBrushMode) restoreSelectionToolModeAfterDeleteBrush();
      setDeleteBrushMode(false);
      if (!opts?.keepCombo && (mode === 'select' || mode === 'extrude' || mode === 'smear' || mode === 'translate' || mode === 'rotate' || mode === 'scale')) {
        setComboTransformModes([]);
      }
      if (selectionMode === 'bone' && mode === 'smear') {
        return;
      }
      const hasCurrentSelection =
        selectionMode === 'object'
          ? Boolean(activeObjectId || selectedGroupId || rigSelection?.kind === 'armature')
          : selectionMode === 'group'
          ? Boolean(activeObjectId || rigSelection?.kind === 'armature')
          : selectionMode === 'bone'
          ? rigSelection?.kind === 'bone'
          : selectionMode === 'vertex'
          ? selectedVerts.length > 0
          : selectionMode === 'edge'
          ? selectedEdges.length > 0
          : selectedFaces.length > 0;
      const isSelectionTransform =
        mode === 'translate' || mode === 'rotate' || mode === 'scale' || mode === 'extrude';
      if (selectionToolMode === 'cursor' && isSelectionTransform) {
        if (mode === 'extrude' && (selectionMode === 'object' || selectionMode === 'group' || selectionMode === 'vertex')) {
          setSelectionMode('face');
          setSelectedVerts([]);
          setSelectedEdges([]);
          setSelectedFaces([]);
          setTransformMode('select');
          setPendingTransformMode('extrude');
          showToast('Mode Cursor: arahkan kursor ke face lalu ketuk 2× virtual mouse untuk Extrude');
          return;
        }
        if (!hasCurrentSelection) {
          setTransformMode('select');
          setPendingTransformMode(mode);
          const label =
            mode === 'translate'
              ? 'Move'
              : mode === 'rotate'
              ? 'Rotate'
              : mode === 'scale'
              ? 'Scale'
              : 'Extrude';
          showToast(`Mode Cursor: arahkan kursor lalu ketuk 2× virtual mouse untuk ${label}`);
          return;
        }
      }
      setPendingTransformMode(null);
      setLoopCutPickMode(false);
      setEditMirrorPlane(false);
      setPaintSettings((prev) => (prev.enabled ? { ...prev, enabled: false } : prev));
      setTransformMode(mode);
      if (mode === 'extrude') {
        if (selectionMode === 'bone') {
          showToast('Seret gizmo di ujung bone untuk extrude child bone');
        } else if (selectionMode === 'object' || selectionMode === 'group' || selectionMode === 'vertex') {
          setSelectionMode('face');
          setSelectedVerts([]);
          setSelectedEdges([]);
          setSelectedFaces([]);
          showToast('Pilih face menggunakan mode seleksi aktif lalu seret gizmo untuk extrude');
        } else if (
          (selectionMode === 'face' && selectedFaces.length === 0) ||
          (selectionMode === 'edge' && selectedEdges.length === 0)
        ) {
          showToast('Pilih face/edge menggunakan mode seleksi aktif lalu seret gizmo untuk extrude');
        }
      } else if (mode === 'smear') {
        if (selectionMode === 'object' || selectionMode === 'group') {
          setSelectionMode('vertex');
          setSelectedVerts([]);
          setSelectedEdges([]);
          setSelectedFaces([]);
        }
        showToast('Smear aktif · Tahan lama tombol Smear untuk pengaturan');
      }
    },
    [
      activeObjectId,
      selectionMode,
      rigSelection,
      selectionToolMode,
      selectedVerts.length,
      selectedEdges.length,
      selectedFaces.length,
      showToast,
      deleteBrushMode,
      restoreSelectionToolModeAfterDeleteBrush,
    ]
  );

  const handleSetComboTransformModes = useCallback(
    (modes: BasicTransformMode[], primary?: BasicTransformMode) => {
      const order: BasicTransformMode[] = ['translate', 'rotate', 'scale'];
      const unique = order.filter((m) => modes.includes(m));
      if (unique.length === 0) {
        setComboTransformModes([]);
        handleChangeTransformMode('select', { keepCombo: true });
        return;
      }
      if (unique.length === 1) {
        setComboTransformModes([]);
        handleChangeTransformMode(unique[0], { keepCombo: true });
        return;
      }
      setComboTransformModes(unique);
      const nextPrimary = primary && unique.includes(primary) ? primary : unique[0];
      handleChangeTransformMode(nextPrimary, { keepCombo: true });
      const labels = unique.map((m) => (m === 'translate' ? 'Geser' : m === 'rotate' ? 'Putar' : 'Skala'));
      showToast(`Kombo aktif: ${labels.join(' + ')}`);
    },
    [handleChangeTransformMode, showToast]
  );

  const handleLiveMeshChange = useCallback(
    (
      objectId: string,
      newMesh: MeshData,
      newOrigin?: Vec3,
      childUpdates?: { id: string; mesh: MeshData; origin: Vec3; rotation?: Vec3; scale?: Vec3; mirror?: MirrorConfig }[],
      nextMirror?: MirrorConfig,
      emptyTransform?: { rotation?: Vec3; scale?: Vec3 }
    ) => {
      const childMap = childUpdates?.length
        ? new Map(childUpdates.map((u) => [u.id, u]))
        : null;
      setObjects((prev) =>
        prev.map((o) => {
          if (o.id === objectId) {
            if (isEmptyObject(o)) {
              return {
                ...o,
                origin: newOrigin ? ([...newOrigin] as Vec3) : o.origin,
                ...(emptyTransform?.rotation
                  ? { emptyRotation: [...emptyTransform.rotation] as Vec3 }
                  : {}),
                ...(emptyTransform?.scale
                  ? { emptyScale: [...emptyTransform.scale] as Vec3 }
                  : {}),
              };
            }
            const lockedVertexIds = getLockedVertexIds(
              o.mesh,
              o.vertexGroups,
              o.activeVertexGroupCollectionId,
              o.vertexGroupCollections
            );
            const topologyChanged =
              newMesh.vertices.length !== o.mesh.vertices.length ||
              newMesh.faces.length !== o.mesh.faces.length;
            // In Edit Mode, active Shape Key offsets are updated without changing locked members
            // (skip when topology changes, e.g. Extrude, so new vertices move live during drag).
            const isObjOrGroup = selectionMode === 'object' || selectionMode === 'group';
            if (!isObjOrGroup && o.mesh.activeShapeKeyId && !topologyChanged) {
              const activeKeyId = o.mesh.activeShapeKeyId;
              const edited = {
                ...o.mesh,
                shapeKeys: (o.mesh.shapeKeys ?? []).map((key) => {
                  if (key.id !== activeKeyId) return key;
                  const vertexOffsets = { ...key.vertexOffsets };
                  for (const vertex of newMesh.vertices) {
                    if (lockedVertexIds.has(vertex.id)) continue;
                    const basis = o.mesh.vertices.find((item) => item.id === vertex.id);
                    if (!basis) continue;
                    vertexOffsets[vertex.id] = [
                      vertex.pos[0] - basis.pos[0],
                      vertex.pos[1] - basis.pos[1],
                      vertex.pos[2] - basis.pos[2],
                    ];
                  }
                  return { ...key, vertexOffsets };
                }),
              };
              return { ...o, mesh: edited };
            }
            const nextMesh =
              isObjOrGroup
                ? newMesh
                : protectLockedVertexPositions(
                    newMesh,
                    o.mesh,
                    o.vertexGroups,
                    o.activeVertexGroupCollectionId,
                    o.vertexGroupCollections
                  );
            const updatedObj: SceneObject = {
              ...o,
              mesh: nextMesh,
              origin: newOrigin ? ([...newOrigin] as Vec3) : o.origin,
              mirror: isObjOrGroup && nextMirror
                ? {
                    ...nextMirror,
                    localRotation: nextMirror.localRotation
                      ? ([...nextMirror.localRotation] as [number, number, number, number])
                      : undefined,
                    localScale: nextMirror.localScale
                      ? ([...nextMirror.localScale] as [number, number, number])
                      : undefined,
                  }
                : o.mirror,
            };
            // Immediately assign newly created vertices (e.g. Extrude) to their connected group live.
            if (
              !isObjOrGroup &&
              newMesh.vertices.length > o.mesh.vertices.length &&
              o.vertexGroups?.length
            ) {
              return {
                ...updatedObj,
                vertexGroups: assignNewVerticesToGroups(
                  o.mesh,
                  updatedObj.mesh,
                  updatedObj.vertexGroups ?? o.vertexGroups,
                  vertexGroupNewVertexTarget,
                  updatedObj.activeVertexGroupCollectionId,
                  updatedObj.vertexGroupCollections
                ),
              };
            }
            return updatedObj;
          }
          const cu = childMap?.get(o.id);
          if (cu) {
            return {
              ...o,
              mesh: cu.mesh,
              origin: [...cu.origin] as Vec3,
              mirror: cu.mirror
                ? {
                    ...cu.mirror,
                    localRotation: cu.mirror.localRotation
                      ? ([...cu.mirror.localRotation] as [number, number, number, number])
                      : undefined,
                    localScale: cu.mirror.localScale
                      ? ([...cu.mirror.localScale] as [number, number, number])
                      : undefined,
                  }
                : o.mirror,
            };
          }
          return o;
        })
      );
    },
    [selectionMode, vertexGroupNewVertexTarget]
  );

  const handleCommitMeshTransform = useCallback(
    (
      objectId: string,
      _beforeMesh: MeshData,
      afterMesh: MeshData,
      _beforeOrigin?: Vec3,
      afterOrigin?: Vec3,
      childUpdates?: { id: string; mesh: MeshData; origin: Vec3; rotation?: Vec3; scale?: Vec3; mirror?: MirrorConfig }[],
      nextMirror?: MirrorConfig,
      emptyTransform?: { rotation?: Vec3; scale?: Vec3 },
      objectTransformDelta?: {
        rotation?: Vec3;
        scale?: Vec3;
        rotationQuat?: [number, number, number, number];
        deltaScale?: Vec3;
        didRotate?: boolean;
        didScale?: boolean;
        didTranslate?: boolean;
      }
    ) => {
      if (bridgeSession) setBridgeSession(null);
      const isObjOrGroup = selectionMode === 'object' || selectionMode === 'group';
      const autoKeyActive = Boolean(sceneAnimRef.current.autoKey);
      const targetObjBefore = objects.find((o) => o.id === objectId);
      const isTargetEmpty = targetObjBefore ? isEmptyObject(targetObjBefore) : false;

      const beforeOrigMain: Vec3 = [
        ...(_beforeOrigin ?? targetObjBefore?.origin ?? [0, 0, 0]),
      ] as Vec3;
      const afterOrigMain: Vec3 = [...(afterOrigin ?? beforeOrigMain)] as Vec3;
      const moveDeltaMain: Vec3 = [
        afterOrigMain[0] - beforeOrigMain[0],
        afterOrigMain[1] - beforeOrigMain[1],
        afterOrigMain[2] - beforeOrigMain[2],
      ];
      const didTranslateMain = Boolean(
        objectTransformDelta?.didTranslate ??
          (Math.abs(moveDeltaMain[0]) > 1e-4 ||
            Math.abs(moveDeltaMain[1]) > 1e-4 ||
            Math.abs(moveDeltaMain[2]) > 1e-4)
      );
      const didRotate = Boolean(objectTransformDelta?.didRotate);
      const didScale = Boolean(objectTransformDelta?.didScale);
      const nextObjRotation: Vec3 = objectTransformDelta?.rotation
        ? ([...objectTransformDelta.rotation] as Vec3)
        : getObjectRotation(targetObjBefore);
      const nextObjScale: Vec3 = objectTransformDelta?.scale
        ? ([...objectTransformDelta.scale] as Vec3)
        : getObjectScale(targetObjBefore);

      const childMap = childUpdates?.length
        ? new Map(childUpdates.map((u) => [u.id, u]))
        : null;
      const movedIKLinks: { armatureId: string; ikId: string; role: 'target' | 'pole'; pos: Vec3 }[] = [];
      const next = objects.map((o) => {
        if (o.id === objectId) {
          if (isEmptyObject(o)) {
            const nextOrig = afterOrigin ? ([...afterOrigin] as Vec3) : o.origin;
            if (o.ikLink && nextOrig) {
              movedIKLinks.push({
                armatureId: o.ikLink.armatureId,
                ikId: o.ikLink.ikId,
                role: o.ikLink.role,
                pos: [...nextOrig] as Vec3,
              });
            }
            const nextERot = emptyTransform?.rotation
              ? ([...emptyTransform.rotation] as Vec3)
              : o.emptyRotation;
            const nextEScl = emptyTransform?.scale
              ? ([...emptyTransform.scale] as Vec3)
              : o.emptyScale;
            return {
              ...o,
              origin: nextOrig,
              ...(nextERot ? { rotation: [...nextERot] as Vec3, emptyRotation: [...nextERot] as Vec3 } : {}),
              ...(nextEScl ? { scale: [...nextEScl] as Vec3, emptyScale: [...nextEScl] as Vec3 } : {}),
            };
          }
          // Permanent non-destructive Object Mode transform:
          // Rotation and scale are ALWAYS stored on SceneObject (never baked into vertices).
          // Pure translation shifts vertices & origin together so Edit Mode/Mirror/Snap stay aligned.
          if (isObjOrGroup) {
            const nextMeshObj = didTranslateMain
              ? {
                  ...cloneMeshData(o.mesh),
                  vertices: o.mesh.vertices.map((v) => ({
                    ...v,
                    pos: [
                      v.pos[0] + moveDeltaMain[0],
                      v.pos[1] + moveDeltaMain[1],
                      v.pos[2] + moveDeltaMain[2],
                    ] as Vec3,
                  })),
                }
              : o.mesh;
            return {
              ...o,
              mesh: nextMeshObj,
              origin: [...afterOrigMain] as Vec3,
              rotation: [...nextObjRotation] as Vec3,
              scale: [...nextObjScale] as Vec3,
              mirror: nextMirror
                ? {
                    ...nextMirror,
                    localRotation: nextMirror.localRotation
                      ? ([...nextMirror.localRotation] as [number, number, number, number])
                      : undefined,
                    localScale: nextMirror.localScale
                      ? ([...nextMirror.localScale] as [number, number, number])
                      : undefined,
                  }
                : o.mirror,
            };
          }
          const lockedVertexIds = getLockedVertexIds(
            o.mesh,
            o.vertexGroups,
            o.activeVertexGroupCollectionId,
            o.vertexGroupCollections
          );
          let nextMesh = cloneMeshData(
            isObjOrGroup
              ? afterMesh
              : protectLockedVertexPositions(
                  afterMesh,
                  o.mesh,
                  o.vertexGroups,
                  o.activeVertexGroupCollectionId,
                  o.vertexGroupCollections
                )
          );
          let nextVertexGroups = o.vertexGroups;
          let nextEdgeGroups = o.edgeGroups;
          if (!isObjOrGroup && o.mesh.activeShapeKeyId) {
            const activeKeyId = o.mesh.activeShapeKeyId;
            nextMesh = {
              ...o.mesh,
              shapeKeys: (o.mesh.shapeKeys ?? []).map((key) => {
                if (key.id !== activeKeyId) return key;
                const vertexOffsets = { ...key.vertexOffsets };
                for (const vertex of afterMesh.vertices) {
                  if (lockedVertexIds.has(vertex.id)) continue;
                  const basis = o.mesh.vertices.find((item) => item.id === vertex.id);
                  if (!basis) continue;
                  vertexOffsets[vertex.id] = [
                    vertex.pos[0] - basis.pos[0],
                    vertex.pos[1] - basis.pos[1],
                    vertex.pos[2] - basis.pos[2],
                  ];
                }
                return { ...key, vertexOffsets };
              }),
            };
          } else if (!isObjOrGroup && autoMergeSettings.enabled) {
            const movedVertIds = detectMovedVertexIds(_beforeMesh, nextMesh);
            if (movedVertIds.size > 0) {
              const mergeRes = mergeVerticesByDistance(nextMesh, autoMergeSettings.threshold, {
                onlyVertIds: movedVertIds,
                movedVertIds,
                lockedVertIds: lockedVertexIds,
                preferStationary: autoMergeSettings.preferStationary,
              });
              if (mergeRes.mergedCount > 0) {
                nextMesh = mergeRes.mesh;
                nextVertexGroups = remapVertexGroupsAfterMerge(o.vertexGroups, mergeRes.idRemap, nextMesh);
                nextEdgeGroups = remapEdgeGroupsAfterMerge(o.edgeGroups, mergeRes.idRemap, nextMesh);
                const nextSel = remapSelectionAfterMerge(
                  selectedVerts,
                  selectedEdges,
                  selectedFaces,
                  mergeRes.idRemap,
                  mergeRes.removedFaceIds,
                  nextMesh
                );
                setSelectedVerts(nextSel.verts);
                setSelectedEdges(nextSel.edges);
                setSelectedFaces(nextSel.faces);
                showToast(`Auto Merge: ${mergeRes.mergedCount} vertex digabung`);
              }
            }
          }
          return {
            ...o,
            mesh: nextMesh,
            vertexGroups: nextVertexGroups,
            edgeGroups: nextEdgeGroups,
            origin: isObjOrGroup && afterOrigin
              ? ([...afterOrigin] as Vec3)
              : o.origin,
            mirror: isObjOrGroup && nextMirror
              ? {
                  ...nextMirror,
                  localRotation: nextMirror.localRotation
                    ? ([...nextMirror.localRotation] as [number, number, number, number])
                    : undefined,
                  localScale: nextMirror.localScale
                    ? ([...nextMirror.localScale] as [number, number, number])
                    : undefined,
                }
              : o.mirror,
          };
        }
        const cu = childMap?.get(o.id);
        if (cu) {
          const oldOrig: Vec3 = [...(o.origin ?? [0, 0, 0])] as Vec3;
          const newOrig: Vec3 = [...cu.origin] as Vec3;
          const cDx = newOrig[0] - oldOrig[0];
          const cDy = newOrig[1] - oldOrig[1];
          const cDz = newOrig[2] - oldOrig[2];
          const cMoved =
            Math.abs(cDx) > 1e-4 || Math.abs(cDy) > 1e-4 || Math.abs(cDz) > 1e-4;
          if (isEmptyObject(o)) {
            if (o.ikLink) {
              movedIKLinks.push({
                armatureId: o.ikLink.armatureId,
                ikId: o.ikLink.ikId,
                role: o.ikLink.role,
                pos: [...newOrig] as Vec3,
              });
            }
            const nextCRot = cu.rotation ? ([...cu.rotation] as Vec3) : o.rotation;
            const nextCScl = cu.scale ? ([...cu.scale] as Vec3) : o.scale;
            return {
              ...o,
              origin: newOrig,
              ...(nextCRot ? { rotation: nextCRot, emptyRotation: [...nextCRot] as Vec3 } : {}),
              ...(nextCScl ? { scale: nextCScl, emptyScale: [...nextCScl] as Vec3 } : {}),
            };
          }
          const nextChildMesh = cMoved
            ? {
                ...cloneMeshData(o.mesh),
                vertices: o.mesh.vertices.map((v) => ({
                  ...v,
                  pos: [v.pos[0] + cDx, v.pos[1] + cDy, v.pos[2] + cDz] as Vec3,
                })),
              }
            : o.mesh;
          return {
            ...o,
            mesh: nextChildMesh,
            origin: newOrig,
            ...(cu.rotation ? { rotation: [...cu.rotation] as Vec3 } : {}),
            ...(cu.scale ? { scale: [...cu.scale] as Vec3 } : {}),
            mirror: cu.mirror
              ? {
                  ...cu.mirror,
                  localRotation: cu.mirror.localRotation
                    ? ([...cu.mirror.localRotation] as [number, number, number, number])
                    : undefined,
                  localScale: cu.mirror.localScale
                    ? ([...cu.mirror.localScale] as [number, number, number])
                    : undefined,
                }
              : o.mirror,
          };
        }
        return o;
      });

      // Strict Auto-Key recording (NEVER runs when autoKey is OFF)
      let nextArmsForHistory: ArmatureData[] | null = null;
      let animToPreview: SceneAnimationState | null = null;
      let autoKeyToastMsg: string | null = null;

      if (movedIKLinks.length > 0) {
        let nextArms = armaturesRef.current.map((arm) => {
          const hits = movedIKLinks.filter((h) => h.armatureId === arm.id);
          if (hits.length === 0) return arm;
          return {
            ...arm,
            ikChains: arm.ikChains.map((ik) => {
              const tHit = hits.find((h) => h.ikId === ik.id && h.role === 'target');
              const pHit = hits.find((h) => h.ikId === ik.id && h.role === 'pole');
              if (!tHit && !pHit) return ik;
              return {
                ...ik,
                ...(tHit ? { targetPos: tHit.pos } : {}),
                ...(pHit ? { polePos: pHit.pos } : {}),
              };
            }),
          };
        });

        if (autoKeyActive) {
          const t = sceneAnimTimeRef.current;
          let updatedAnim = sceneAnimRef.current;
          const touchedArmIds = new Set(movedIKLinks.map((h) => h.armatureId));
          nextArms = nextArms.map((arm) => {
            if (!touchedArmIds.has(arm.id)) return arm;
            const clipId = arm.activeAnimationId ?? arm.animations[0]?.id;
            if (!clipId) return arm;
            const kf = captureArmatureKeyframe(arm, t);
            let nextClipDur = kf.time;
            const nextArm: ArmatureData = {
              ...arm,
              animations: arm.animations.map((clip) => {
                if (clip.id !== clipId) return clip;
                const filtered = clip.keyframes.filter((k) => Math.abs(k.time - kf.time) > 0.03);
                nextClipDur = Math.max(clip.duration, kf.time);
                return {
                  ...clip,
                  duration: nextClipDur,
                  keyframes: [...filtered, kf].sort((a, b) => a.time - b.time),
                };
              }),
            };
            const exists = updatedAnim.tracks.some(
              (tr) => tr.kind === 'armature' && tr.targetId === nextArm.id
            );
            const nextTracks = exists
              ? updatedAnim.tracks.map((tr) =>
                  tr.kind === 'armature' && tr.targetId === nextArm.id ? { ...tr, clipId } : tr
                )
              : [...updatedAnim.tracks, createArmatureClipTrack(nextArm, clipId)];
            const rawAnim: SceneAnimationState = {
              ...updatedAnim,
              duration: Math.max(updatedAnim.duration, nextClipDur),
              tracks: nextTracks,
            };
            const boundObj = next.find((o) => o.armature?.armatureId === nextArm.id);
            updatedAnim = boundObj
              ? syncObjectTracksIntoClip(updatedAnim, next, boundObj.id, rawAnim)
              : rawAnim;
            return nextArm;
          });
          sceneAnimRef.current = updatedAnim;
          setSceneAnimation(updatedAnim);
          animToPreview = updatedAnim;
          autoKeyToastMsg = `Auto-Key: IK disimpan @ ${t.toFixed(2)}s`;
        }
        nextArmsForHistory = nextArms;
      }

      if (autoKeyActive && isObjOrGroup && targetObjBefore && !isTargetEmpty) {
        const t = sceneAnimTimeRef.current;
        const baseAnim = sceneAnimRef.current;
        const existingTrack = baseAnim.tracks.find(
          (tr) => tr.kind === 'object' && tr.targetId === targetObjBefore.id
        );
        const baseOrigin: Vec3 = existingTrack?.baseOrigin ?? beforeOrigMain;
        const posOffset: Vec3 = [
          afterOrigMain[0] - baseOrigin[0],
          afterOrigMain[1] - baseOrigin[1],
          afterOrigMain[2] - baseOrigin[2],
        ];

        const rawUpsert = upsertTrackKeyframe(
          baseAnim,
          'object',
          targetObjBefore.id,
          targetObjBefore.name,
          {
            time: t,
            object: {
              posOffset,
              rotation: [...nextObjRotation] as Vec3,
              scale: [...nextObjScale] as Vec3,
              visible: targetObjBefore.visible,
            },
          }
        );
        const withBaseOrigin: SceneAnimationState = existingTrack
          ? rawUpsert
          : {
              ...rawUpsert,
              tracks: rawUpsert.tracks.map((tr) =>
                tr.kind === 'object' && tr.targetId === targetObjBefore.id
                  ? { ...tr, baseOrigin }
                  : tr
              ),
            };
        const synced = syncObjectTracksIntoClip(baseAnim, next, targetObjBefore.id, withBaseOrigin);
        sceneAnimRef.current = synced;
        setSceneAnimation(synced);
        animToPreview = synced;
        const kindLabel = didRotate
          ? 'Rotasi'
          : didScale
          ? 'Scale'
          : 'Posisi';
        autoKeyToastMsg = `Auto-Key: ${kindLabel} "${targetObjBefore.name}" @ ${t.toFixed(2)}s`;
      }

      if (nextArmsForHistory) {
        pushHistory(next, nextArmsForHistory);
        setConstraints((prev) =>
          nextArmsForHistory!.reduce((acc, arm) => upsertIKConstraintsForArmature(acc, arm), prev)
        );
      } else {
        pushHistory(next);
      }

      if (animToPreview) {
        const previewState = animToPreview;
        const previewArms = nextArmsForHistory ?? armaturesRef.current;
        const previewTime = sceneAnimTimeRef.current;
        requestAnimationFrame(() => {
          const evaluated = evaluateSceneAnimation(
            previewState,
            previewTime,
            previewArms,
            next,
            sceneCustomPropertiesRef.current,
            constraintsRef.current
          );
          viewportRef.current?.previewAnimationFrame(evaluated.preview);
        });
      }
      if (autoKeyToastMsg) {
        showToast(autoKeyToastMsg);
      }
    },
    [
      objects,
      pushHistory,
      bridgeSession,
      selectionMode,
      autoMergeSettings,
      selectedVerts,
      selectedEdges,
      selectedFaces,
      showToast,
    ]
  );

  const handleManualMergeByDistance = useCallback(() => {
    if (!activeObjectId || selectionMode === 'object' || selectionMode === 'group' || selectionMode === 'bone') {
      showToast('Masuk Edit Mode terlebih dahulu');
      return;
    }
    const targetObj = objects.find((o) => o.id === activeObjectId);
    if (!targetObj || isEmptyObject(targetObj)) {
      showToast('Pilih objek mesh aktif');
      return;
    }
    const lockedVertexIds = getLockedVertexIds(
      targetObj.mesh,
      targetObj.vertexGroups,
      targetObj.activeVertexGroupCollectionId,
      targetObj.vertexGroupCollections
    );
    const selVertIds = getSelectedVertexIds(
      targetObj.mesh,
      selectionMode,
      selectedVerts,
      selectedEdges,
      selectedFaces
    );
    const onlyVertIds = selVertIds.length > 0 ? new Set(selVertIds) : undefined;
    const mergeRes = mergeVerticesByDistance(targetObj.mesh, autoMergeSettings.threshold, {
      onlyVertIds,
      lockedVertIds: lockedVertexIds,
      preferStationary: autoMergeSettings.preferStationary,
    });
    if (mergeRes.mergedCount === 0) {
      showToast(`Tidak ada vertex dalam jarak ${autoMergeSettings.threshold.toFixed(3)}`);
      return;
    }
    const nextObjects = objects.map((o) => {
      if (o.id !== targetObj.id) return o;
      return {
        ...o,
        mesh: mergeRes.mesh,
        vertexGroups: remapVertexGroupsAfterMerge(o.vertexGroups, mergeRes.idRemap, mergeRes.mesh),
        edgeGroups: remapEdgeGroupsAfterMerge(o.edgeGroups, mergeRes.idRemap, mergeRes.mesh),
      };
    });
    const nextSel = remapSelectionAfterMerge(
      selectedVerts,
      selectedEdges,
      selectedFaces,
      mergeRes.idRemap,
      mergeRes.removedFaceIds,
      mergeRes.mesh
    );
    setSelectedVerts(nextSel.verts);
    setSelectedEdges(nextSel.edges);
    setSelectedFaces(nextSel.faces);
    pushHistory(nextObjects);
    showToast(`Merge by Distance: ${mergeRes.mergedCount} vertex digabung`);
  }, [
    activeObjectId,
    selectionMode,
    objects,
    selectedVerts,
    selectedEdges,
    selectedFaces,
    autoMergeSettings.threshold,
    autoMergeSettings.preferStationary,
    pushHistory,
    showToast,
  ]);

  const handleRunLoopTool = useCallback(
    (action: LoopToolsAction) => {
      if (
        !activeObjectId ||
        (selectionMode !== 'vertex' && selectionMode !== 'edge' && selectionMode !== 'face')
      ) {
        showToast('Masuk Edit Mode (Vertex/Edge/Face) terlebih dahulu');
        return;
      }
      const targetObj = objects.find((o) => o.id === activeObjectId);
      if (!targetObj || isEmptyObject(targetObj)) {
        showToast('Pilih objek mesh aktif');
        return;
      }
      const res = applyLoopToolsOperation(
        targetObj.mesh,
        action,
        selectionMode,
        selectedVerts,
        selectedEdges,
        selectedFaces,
        loopToolsSettings
      );
      if ('error' in res) {
        showToast(res.error);
        return;
      }
      const protectedMesh = protectLockedVertexPositions(
        res.mesh,
        targetObj.mesh,
        targetObj.vertexGroups,
        targetObj.activeVertexGroupCollectionId,
        targetObj.vertexGroupCollections
      );
      const nextObjects = objects.map((o) =>
        o.id === targetObj.id ? { ...o, mesh: protectedMesh } : o
      );
      if (res.createdFaceIds && res.createdFaceIds.length > 0 && selectionMode === 'face') {
        setSelectedFaces(res.createdFaceIds);
      }
      pushHistory(nextObjects);
      showToast(res.summary);
    },
    [
      activeObjectId,
      selectionMode,
      objects,
      selectedVerts,
      selectedEdges,
      selectedFaces,
      loopToolsSettings,
      pushHistory,
      showToast,
    ]
  );

  const handleFillHoles = useCallback(
    (method: FillHoleMethod, allHolesIfEmpty: boolean) => {
      if (
        !activeObjectId ||
        (selectionMode !== 'vertex' && selectionMode !== 'edge' && selectionMode !== 'face')
      ) {
        showToast('Masuk Edit Mode (Vertex/Edge/Face) terlebih dahulu');
        return;
      }
      const targetObj = objects.find((o) => o.id === activeObjectId);
      if (!targetObj || isEmptyObject(targetObj)) {
        showToast('Pilih objek mesh aktif');
        return;
      }
      const edgeScope = selectionMode === 'edge' ? selectedEdges : [];
      const res = fillHolesInMesh(targetObj.mesh, method, edgeScope, allHolesIfEmpty);
      if ('error' in res) {
        showToast(res.error);
        return;
      }
      const nextObjects = objects.map((o) =>
        o.id === targetObj.id ? { ...o, mesh: res.mesh } : o
      );
      if (res.createdFaceIds && res.createdFaceIds.length > 0) {
        setSelectedFaces(res.createdFaceIds);
      }
      pushHistory(nextObjects);
      showToast(res.summary);
    },
    [activeObjectId, selectionMode, objects, selectedEdges, pushHistory, showToast]
  );

  const handleCycleShading = useCallback(() => {
    setShadingMode((prev) => {
      const next = prev === 'solid' ? 'wireframe' : prev === 'wireframe' ? 'xray' : 'solid';
      showToast(`Shading: ${next.toUpperCase()}`);
      return next;
    });
  }, [showToast]);

  // Bridge Edge Loop Tool (direct apply on tap; long-press opens live settings)
  const handleStartBridge = useCallback(() => {
    if (!activeObject) return;
    setOpenToolSettings(null);
    if (bridgeSession) {
      pushHistory(objects);
      bridgeSessionRef.current = null;
      setBridgeSession(null);
      showToast('Bridge Edge Loop diterapkan');
      return;
    }
    const committedObjs = commitActiveToolSessionsRef.current({ exclude: 'bridge' });
    const sourceObjs = committedObjs ?? objects;
    const sourceActive = sourceObjs.find((o) => o.id === activeObject.id) ?? activeObject;
    if (selectionMode !== 'edge' && selectionMode !== 'face') {
      showToast('Pilih 2 edge loop atau 2 face terlebih dahulu');
      return;
    }
    const res = startBridgeSession(
      sourceActive.id,
      sourceActive.mesh,
      selectionMode,
      selectedEdges,
      selectedFaces
    );
    if ('error' in res) {
      showToast(res.error);
      return;
    }
    const customRes = performBridgeEdgeLoops(
      res.session.baseMesh,
      res.session.loopAEdgeKeys,
      res.session.loopBEdgeKeys,
      bridgeSettings.segments,
      bridgeSettings.twist,
      bridgeSettings.bulge
    );
    const finalMesh = 'error' in customRes ? res.mesh : customRes.mesh;
    const finalFaces =
      'error' in customRes ? res.createdFaceIds : customRes.createdFaceIds;
    const next = sourceObjs.map((o) =>
      o.id === sourceActive.id ? { ...o, mesh: finalMesh } : o
    );
    pushHistory(next);
    if (selectionMode === 'face') {
      setSelectedFaces(finalFaces);
    }
    showToast('Bridge Edge Loop diterapkan · Tahan tombol Bridge untuk ubah opsi');
  }, [
    activeObject,
    bridgeSession,
    bridgeSettings,
    objects,
    pushHistory,
    selectionMode,
    selectedEdges,
    selectedFaces,
    showToast,
  ]);

  const handleUpdateBridge = useCallback(
    (segments: number, twist: number, bulge: number) => {
      if (!bridgeSession) return;
      const res = performBridgeEdgeLoops(
        bridgeSession.baseMesh,
        bridgeSession.loopAEdgeKeys,
        bridgeSession.loopBEdgeKeys,
        segments,
        twist,
        bulge
      );
      if ('error' in res) return;
      setBridgeSession({ ...bridgeSession, segments, twist, bulge });
      setObjects((prev) =>
        prev.map((o) =>
          o.id === bridgeSession.objectId ? { ...o, mesh: res.mesh } : o
        )
      );
    },
    [bridgeSession]
  );

  const handleCommitBridge = useCallback(() => {
    if (!bridgeSession) return;
    pushHistory(objects);
    setBridgeSession(null);
    showToast('Bridge Edge Loop selesai');
  }, [bridgeSession, objects, pushHistory, showToast]);

  const handleCancelBridge = useCallback(() => {
    if (!bridgeSession) return;
    setObjects((prev) =>
      prev.map((o) =>
        o.id === bridgeSession.objectId
          ? { ...o, mesh: cloneMeshData(bridgeSession.baseMesh) }
          : o
      )
    );
    setBridgeSession(null);
  }, [bridgeSession]);

  // Loop Cut Tool (direct commit on tap; long-press opens settings)
  const commitLoopCutOnEdge = useCallback(
    (objectId: string, mesh: MeshData, edgeKey: EdgeKey): boolean => {
      const res = insertLoopCut(
        cloneMeshData(mesh),
        edgeKey,
        loopCutSettings.slide,
        loopCutSettings.cuts
      );
      if ('error' in res) {
        showToast(res.error);
        return false;
      }
      const next = objectsRef.current.map((o) =>
        o.id === objectId ? { ...o, mesh: res.mesh } : o
      );
      pushHistory(next);
      setSelectionMode('edge');
      setSelectedVerts([]);
      setSelectedFaces([]);
      setSelectedEdges(res.newLoopEdgeKeys);
      showToast('Loop Cut diterapkan · Tahan tombol Loop Cut untuk ubah opsi');
      return true;
    },
    [loopCutSettings, objects, pushHistory, showToast]
  );

  const handleStartLoopCut = useCallback(() => {
    if (!activeObject) return;
    const committedObjs = commitActiveToolSessionsRef.current({ exclude: 'loopCut' });
    setOpenToolSettings(null);
    setEditMirrorPlane(false);
    setPaintSettings((ps) => (ps.enabled ? { ...ps, enabled: false } : ps));

    if (loopCutSession) {
      pushHistory(objectsRef.current);
      loopCutSessionRef.current = null;
      setLoopCutSession(null);
      setLoopCutPickMode(false);
      showToast('Loop Cut diterapkan');
      return;
    }

    if (loopCutPickMode) {
      setLoopCutPickMode(false);
      return;
    }

    if (selectionMode === 'edge' && selectedEdges.length > 0) {
      const freshActive =
        (committedObjs ?? objectsRef.current).find((o) => o.id === activeObject.id) ?? activeObject;
      const ok = commitLoopCutOnEdge(freshActive.id, freshActive.mesh, selectedEdges[0]);
      if (ok) return;
    }

    setSelectionMode('edge');
    setSelectedVerts([]);
    setSelectedEdges([]);
    setSelectedFaces([]);
    setLoopCutPickMode(true);
    showToast('Ketuk sebuah edge pada model untuk memotong Loop Cut');
  }, [
    activeObject,
    loopCutSession,
    loopCutPickMode,
    selectionMode,
    selectedEdges,
    commitLoopCutOnEdge,
    pushHistory,
    objects,
    showToast,
  ]);

  const handlePickLoopCutEdge = useCallback(
    (edgeKey: EdgeKey) => {
      setLoopCutPickMode(false);
      if (!activeObject) return;
      commitLoopCutOnEdge(activeObject.id, activeObject.mesh, edgeKey);
    },
    [activeObject, commitLoopCutOnEdge]
  );

  const handleUpdateLoopCut = useCallback(
    (slide: number, cuts: number) => {
      if (!loopCutSession) return;
      const res = insertLoopCut(
        loopCutSession.baseMesh,
        loopCutSession.edgeKey,
        slide,
        cuts
      );
      if ('error' in res) return;
      setLoopCutSession({ ...loopCutSession, slide, cuts });
      setObjects((prev) =>
        prev.map((o) =>
          o.id === loopCutSession.objectId ? { ...o, mesh: res.mesh } : o
        )
      );
      setSelectedEdges(res.newLoopEdgeKeys);
    },
    [loopCutSession]
  );

  const handleCommitLoopCut = useCallback(() => {
    if (!loopCutSession) return;
    pushHistory(objects);
    setLoopCutSession(null);
    showToast('Loop Cut diterapkan');
  }, [loopCutSession, objects, pushHistory, showToast]);

  const handleCancelLoopCut = useCallback(() => {
    if (!loopCutSession) return;
    setObjects((prev) =>
      prev.map((o) =>
        o.id === loopCutSession.objectId
          ? { ...o, mesh: cloneMeshData(loopCutSession.baseMesh) }
          : o
      )
    );
    setLoopCutSession(null);
    setSelectedEdges([]);
  }, [loopCutSession]);

  // Subdivide & Delete
  const handleSubdivide = useCallback(() => {
    if (!activeObject) return;
    setOpenToolSettings(null);
    let curTargets =
      selectionMode === 'face' && selectedFaces.length > 0 ? selectedFaces : undefined;
    let curMesh = activeObject.mesh;
    for (let i = 0; i < subdivSettings.levels; i++) {
      const prevNextFaceId = curMesh.nextFaceId;
      curMesh = subdivideMesh(curMesh, curTargets);
      if (curTargets) {
        curTargets = curMesh.faces
          .filter((f) => f.id >= prevNextFaceId)
          .map((f) => f.id);
      }
    }
    const next = objects.map((o) =>
      o.id === activeObject.id ? { ...o, mesh: curMesh } : o
    );
    pushHistory(next);
    setSelectedVerts([]);
    setSelectedEdges([]);
    setSelectedFaces([]);
    showToast(
      subdivSettings.levels > 1
        ? `Mesh di-subdivide (${subdivSettings.levels}x)`
        : 'Mesh di-subdivide'
    );
  }, [
    activeObject,
    selectionMode,
    selectedFaces,
    subdivSettings.levels,
    objects,
    pushHistory,
    showToast,
  ]);

  const restoreBevelSession = useCallback(() => {
    const sess = bevelSessionRef.current;
    if (!sess) return;
    bevelSessionRef.current = null;
    setObjects((prev) =>
      prev.map((o) => (o.id === sess.objectId ? { ...o, mesh: cloneMeshData(sess.baseMesh) } : o))
    );
  }, []);

  const applyBevelPreview = useCallback((width: number, segments: number) => {
    const sess = bevelSessionRef.current;
    if (!sess) return;
    const previewMesh = bevelEdgesFromMesh(sess.baseMesh, sess.edgeKeys, width, segments);
    setObjects((prev) =>
      prev.map((o) => (o.id === sess.objectId ? { ...o, mesh: previewMesh } : o))
    );
  }, []);

  const handleUpdateBevelAmount = useCallback((value: number) => {
    const clamped = Math.max(0.005, Math.min(0.48, value));
    bevelAmountRef.current = clamped;
    setBevelAmount(clamped);
    applyBevelPreview(clamped, bevelSegmentsRef.current);
  }, [applyBevelPreview]);

  const handleUpdateBevelSegments = useCallback((value: number) => {
    const clamped = Math.max(1, Math.min(12, Math.round(value)));
    bevelSegmentsRef.current = clamped;
    setBevelSegments(clamped);
    applyBevelPreview(bevelAmountRef.current, clamped);
  }, [applyBevelPreview]);

  const handleBevel = useCallback(() => {
    const sess = bevelSessionRef.current;
    if (sess) {
      const finalMesh = bevelEdgesFromMesh(
        sess.baseMesh,
        sess.edgeKeys,
        bevelAmountRef.current,
        bevelSegmentsRef.current
      );
      bevelSessionRef.current = null;
      setBevelGesturePhase('idle');
      const next = objects.map((o) =>
        o.id === sess.objectId ? { ...o, mesh: finalMesh } : o
      );
      pushHistory(next);
      setSelectedVerts([]);
      setSelectedEdges([]);
      setSelectedFaces([]);
      setOpenToolSettings(null);
      setTransformMode('select');
      showToast(`Bevel diterapkan (Width ${bevelAmountRef.current.toFixed(3)}, Seg ${bevelSegmentsRef.current})`);
      return;
    }
    if (!activeObject || selectionMode !== 'edge' || !selectedEdges.length) {
      setTransformMode('select');
      showToast('Pilih edge terlebih dahulu untuk Bevel');
      return;
    }
    const mesh = bevelEdgesFromMesh(activeObject.mesh, selectedEdges, bevelAmountRef.current, bevelSegmentsRef.current);
    pushHistory(objects.map((o) => (o.id === activeObject.id ? { ...o, mesh } : o)));
    setSelectedVerts([]);
    setSelectedEdges([]);
    setSelectedFaces([]);
    setOpenToolSettings(null);
    setTransformMode('select');
    showToast('Bevel diterapkan');
  }, [activeObject, selectionMode, selectedEdges, objects, pushHistory, showToast]);

  const handleInset = useCallback(() => {
    if (!activeObject || selectionMode !== 'face' || !selectedFaces.length) {
      setTransformMode('select');
      showToast('Pilih face terlebih dahulu untuk Inset');
      return;
    }
    const mesh = insetFacesFromMesh(activeObject.mesh, selectedFaces, insetAmount);
    pushHistory(objects.map(o => o.id === activeObject.id ? { ...o, mesh } : o));
    setSelectedVerts([]); setSelectedEdges([]); setSelectedFaces([]); setOpenToolSettings(null); showToast('Inset diterapkan');
  }, [activeObject, selectionMode, selectedFaces, insetAmount, objects, pushHistory, showToast]);

  const handleBevelPinchUpdate = useCallback((deltaPixels: number) => {
    if (bevelGesturePhase === 'width') {
      const nextW = Math.max(0.005, Math.min(0.48, bevelAmountRef.current + deltaPixels * 0.0018));
      bevelAmountRef.current = nextW;
      setBevelAmount(nextW);
      applyBevelPreview(nextW, bevelSegmentsRef.current);
    } else if (bevelGesturePhase === 'segments') {
      const step = (deltaPixels > 0 ? 1 : -1) * Math.max(1, Math.round(Math.abs(deltaPixels) / 18));
      const nextS = Math.max(1, Math.min(12, bevelSegmentsRef.current + step));
      if (nextS !== bevelSegmentsRef.current) {
        bevelSegmentsRef.current = nextS;
        setBevelSegments(nextS);
        applyBevelPreview(bevelAmountRef.current, nextS);
      }
    }
  }, [bevelGesturePhase, applyBevelPreview]);

  const handleBevelGestureStepComplete = useCallback(() => {
    if (bevelGesturePhase === 'width') {
      setBevelGesturePhase('segments');
      showToast('Atur Segments dengan pinch/spread dua jari atau tekan Terapkan');
    } else if (bevelGesturePhase === 'segments') {
      setBevelGesturePhase('idle');
      handleBevel();
    }
  }, [bevelGesturePhase, handleBevel, showToast]);

  // Slide Vertex / Edge Tool handlers
  const handleCancelSlide = useCallback(() => {
    const sess = slideSessionRef.current;
    if (sess) {
      setObjects((prev) =>
        prev.map((o) => (o.id === sess.objectId ? { ...o, mesh: cloneMeshData(sess.baseMesh) } : o))
      );
    }
    slideSessionRef.current = null;
    setSlideSession(null);
    setOpenToolSettings((cur) => (cur === 'slide' ? null : cur));
  }, []);

  const handleStartSlide = useCallback(() => {
    const curSlide = slideSessionRef.current;
    if (curSlide) {
      if (Math.abs(curSlide.factor) > 0.001) {
        const finalMesh = applySlideSession(curSlide);
        slideSessionRef.current = null;
        setSlideSession(null);
        setOpenToolSettings((tab) => (tab === 'slide' ? null : tab));
        const next = objects.map((o) =>
          o.id === curSlide.objectId ? { ...o, mesh: finalMesh } : o
        );
        pushHistory(next);
        showToast(
          curSlide.mode === 'vertex'
            ? `Slide Vertex diterapkan (${Math.round(curSlide.factor * 100)}%)`
            : `Slide Edge diterapkan (${Math.round(curSlide.factor * 100)}%)`
        );
      } else {
        handleCancelSlide();
      }
      return;
    }
    if (!activeObject || (selectionMode !== 'vertex' && selectionMode !== 'edge')) {
      setTransformMode('select');
      showToast('Pilih vertex atau edge terlebih dahulu untuk Slide');
      return;
    }
    commitActiveToolSessionsRef.current({ exclude: 'slide' });
    setLoopCutPickMode(false);
    setActiveDrawer(null);
    setPaintSettings((ps) => (ps.enabled ? { ...ps, enabled: false } : ps));
    setTransformMode('select');

    const sess = startSlideSession(
      activeObject.id,
      activeObject.mesh,
      selectionMode,
      selectedVerts,
      selectedEdges,
      0
    );
    if (!sess) {
      showToast(
        selectionMode === 'vertex'
          ? 'Pilih vertex yang terhubung edge untuk Slide'
          : 'Pilih edge yang memiliki face tetangga untuk Slide'
      );
      return;
    }
    slideSessionRef.current = sess;
    setSlideSession(sess);
    setOpenToolSettings((tab) => (tab === 'slide' ? null : tab));
    showToast(
      selectionMode === 'vertex'
        ? 'Slide Vertex aktif · Geser kiri/kanan di viewport · Tahan untuk opsi'
        : 'Slide Edge aktif · Geser kiri/kanan di viewport · Tahan untuk opsi'
    );
  }, [
    activeObject,
    selectionMode,
    selectedVerts,
    selectedEdges,
    objects,
    pushHistory,
    handleCancelSlide,
    restoreBevelSession,
    showToast,
  ]);

  const handleUpdateSlide = useCallback(
    (patch: Partial<Pick<SlideSession, 'factor' | 'clamp' | 'even' | 'railIndex'>>) => {
      const cur = slideSessionRef.current;
      if (!cur) return;
      const updated = updateSlideSessionParams(cur, patch);
      slideSessionRef.current = updated;
      setSlideSession(updated);
      const nextMesh = applySlideSession(updated);
      setObjects((prev) =>
        prev.map((o) => (o.id === updated.objectId ? { ...o, mesh: nextMesh } : o))
      );
    },
    []
  );

  const handleSlideDragDelta = useCallback(
    (deltaFactor: number) => {
      const cur = slideSessionRef.current;
      if (!cur) return;
      handleUpdateSlide({ factor: cur.factor + deltaFactor });
    },
    [handleUpdateSlide]
  );

  const handleCommitSlide = useCallback(() => {
    const sess = slideSessionRef.current;
    if (!sess) return;
    const finalMesh = applySlideSession(sess);
    slideSessionRef.current = null;
    setSlideSession(null);
    setOpenToolSettings(null);
    const next = objects.map((o) =>
      o.id === sess.objectId ? { ...o, mesh: finalMesh } : o
    );
    pushHistory(next);
    showToast(
      sess.mode === 'vertex'
        ? `Slide Vertex diterapkan (${Math.round(sess.factor * 100)}%)`
        : `Slide Edge diterapkan (${Math.round(sess.factor * 100)}%)`
    );
  }, [objects, pushHistory, showToast]);

  // Blender-style eyedropper curve picker for Extrude / Pie 6-sided bounds
  const handleStartCurveBoundPick = useCallback(
    (target: CurveBoundPickTarget) => {
      curveBoundPickTargetRef.current = target;
      setCurveBoundPickTarget(target);
      setOpenToolSettings(null);
      showToast(`Ketuk objek Curve di viewport untuk batas ${getCurveBoundSlotLabel(target.slot)}`);
    },
    [showToast]
  );

  const handleCancelCurveBoundPick = useCallback(() => {
    const prev = curveBoundPickTargetRef.current;
    curveBoundPickTargetRef.current = null;
    setCurveBoundPickTarget(null);
    if (prev) {
      setOpenToolSettings(prev.owner);
    }
  }, []);

  // Pie Tool (single-side hinged wedge extrude) handlers
  const getPieCurveBoundsOpts = useCallback(
    (sess: ActivePieSession) => {
      const cfg = pieSettingsRef.current.curveBounds;
      if (!cfg?.enabled) return undefined;
      const allObjs = objectsRef.current;
      const target = allObjs.find((o) => o.id === sess.objectId);
      if (!target) return { config: cfg, objects: allObjs };
      return {
        config: cfg,
        objects: allObjs,
        localToWorld: (pos: Vec3): Vec3 => curveLocalToWorld(pos, target),
        worldToLocal: (pos: Vec3): Vec3 => worldToCurveLocal(pos, target),
      };
    },
    []
  );

  const applyPiePreview = useCallback((sess: ActivePieSession) => {
    const res = buildPieExtrudeMesh(sess, getPieCurveBoundsOpts(sess));
    setObjects((prev) =>
      prev.map((o) => (o.id === sess.objectId ? { ...o, mesh: res.mesh } : o))
    );
    return res;
  }, [getPieCurveBoundsOpts]);

  const handleCancelPie = useCallback(() => {
    const cur = pieSessionRef.current;
    if (cur) {
      setObjects((prev) =>
        prev.map((o) =>
          o.id === cur.objectId ? { ...o, mesh: cloneMeshData(cur.baseMesh) } : o
        )
      );
    }
    pieSessionRef.current = null;
    setPieSession(null);
    setOpenToolSettings((tab) => (tab === 'pie' ? null : tab));
    setTransformMode((m) => (m === 'pie' ? 'select' : m));
  }, []);

  const handleStartPie = useCallback(() => {
    const curPie = pieSessionRef.current;
    if (curPie) {
      if (Math.abs(curPie.angleDeg) > 0.5) {
        const res = buildPieExtrudeMesh(curPie, getPieCurveBoundsOpts(curPie));
        const next = objects.map((o) =>
          o.id === curPie.objectId ? { ...o, mesh: res.mesh } : o
        );
        pieSessionRef.current = null;
        setPieSession(null);
        setOpenToolSettings((tab) => (tab === 'pie' ? null : tab));
        pushHistory(next);
        if (res.endCapFaceId !== null) {
          setSelectedFaces([res.endCapFaceId]);
        }
        showToast(`Pie diterapkan (${Math.round(curPie.angleDeg)}°)`);
      } else {
        handleCancelPie();
      }
      return;
    }
    if (
      !activeObject ||
      isEmptyObject(activeObject) ||
      selectionMode !== 'face' ||
      selectedFaces.length === 0
    ) {
      setTransformMode('select');
      showToast('Pilih face terlebih dahulu untuk Pie');
      return;
    }
    commitActiveToolSessionsRef.current({ exclude: 'pie' });
    setLoopCutPickMode(false);
    setActiveDrawer(null);
    setEditMirrorPlane(false);
    setPaintSettings((ps) => (ps.enabled ? { ...ps, enabled: false } : ps));

    const sess = createPieSession(
      activeObject.id,
      activeObject.mesh,
      selectedFaces[0],
      pieSettingsRef.current,
      0,
      0
    );
    if (!sess) {
      showToast('Tidak dapat membuat engsel pie pada face ini');
      return;
    }
    pieSessionRef.current = sess;
    setPieSession(sess);
    applyPiePreview(sess);
    setTransformMode('rotate');
    setOpenToolSettings((tab) => (tab === 'pie' ? null : tab));
    showToast('Pie Tool aktif · Putar gizmo X/Y · Engsel otomatis keluar');
  }, [
    activeObject,
    selectionMode,
    selectedFaces,
    objects,
    pushHistory,
    handleCancelPie,
    handleCancelSlide,
    restoreBevelSession,
    applyPiePreview,
    getPieCurveBoundsOpts,
    showToast,
  ]);

  const handlePieRotate = useCallback(
    (axisMode: 'x' | 'y', signedAngleDeg: number) => {
      const cur = pieSessionRef.current;
      if (!cur) return;
      const clampedSigned = Math.max(-180, Math.min(180, signedAngleDeg));
      const resolved = resolvePieHingeForRotation(
        cur.baseMesh,
        cur.faceId,
        {
          center: cur.faceCenter,
          normal: cur.faceNormal,
          tangent: cur.faceTangent,
          bitangent: cur.faceBitangent,
        },
        axisMode,
        clampedSigned,
        cur.hingeIndex
      );
      if (!resolved) return;
      const updated: ActivePieSession = {
        ...cur,
        activeAxisMode: axisMode,
        signedAngleDeg: clampedSigned,
        hingeIndex: resolved.hinge.hingeIndex,
        pivot: resolved.hinge.pivot,
        axis: resolved.hinge.axis,
        hingeA: resolved.hinge.hingeA,
        hingeB: resolved.hinge.hingeB,
        angleDeg: resolved.angleDeg,
      };
      pieSessionRef.current = updated;
      setPieSession(updated);
      applyPiePreview(updated);
    },
    [applyPiePreview]
  );

  const handleUpdatePieAngle = useCallback(
    (signedAngleDeg: number) => {
      const cur = pieSessionRef.current;
      if (!cur) return;
      handlePieRotate(cur.activeAxisMode, signedAngleDeg);
    },
    [handlePieRotate]
  );

  const handleUpdatePieSettings = useCallback(
    (patch: Partial<PieToolSettings>) => {
      const nextSettings: PieToolSettings = {
        innerEdges:
          patch.innerEdges !== undefined
            ? Math.max(0, Math.min(24, Math.round(patch.innerEdges)))
            : pieSettingsRef.current.innerEdges,
        sideEdgesOnly:
          patch.sideEdgesOnly !== undefined
            ? Boolean(patch.sideEdgesOnly)
            : pieSettingsRef.current.sideEdgesOnly,
        curveBounds:
          patch.curveBounds !== undefined
            ? patch.curveBounds
            : pieSettingsRef.current.curveBounds ?? { ...DEFAULT_CURVE_BOUNDS_CONFIG },
      };
      pieSettingsRef.current = nextSettings;
      setPieSettings(nextSettings);

      const cur = pieSessionRef.current;
      if (!cur) return;
      const updated: ActivePieSession = {
        ...cur,
        innerEdges: nextSettings.innerEdges,
        sideEdgesOnly: nextSettings.sideEdgesOnly,
      };
      pieSessionRef.current = updated;
      setPieSession(updated);
      applyPiePreview(updated);
    },
    [applyPiePreview]
  );

  const handlePickCurveBoundObject = useCallback(
    (curveObjectId: string | null) => {
      const target = curveBoundPickTargetRef.current;
      if (!target) return;
      if (!curveObjectId) {
        showToast('Bukan objek Curve — ketuk garis atau mesh Curve di viewport');
        return;
      }
      const pickedObj = objectsRef.current.find((o) => o.id === curveObjectId);
      if (!pickedObj || !isCurveObject(pickedObj)) {
        showToast('Objek yang diketuk bukan Curve');
        return;
      }
      if (target.owner === 'extrude') {
        setExtrudeCurveBounds((prev) => ({
          ...prev,
          enabled: true,
          [target.slot]: pickedObj.id,
        }));
      } else {
        const curBounds = pieSettingsRef.current.curveBounds ?? {
          ...DEFAULT_CURVE_BOUNDS_CONFIG,
        };
        handleUpdatePieSettings({
          curveBounds: {
            ...curBounds,
            enabled: true,
            [target.slot]: pickedObj.id,
          },
        });
      }
      curveBoundPickTargetRef.current = null;
      setCurveBoundPickTarget(null);
      setOpenToolSettings(target.owner);
      showToast(`Batas ${getCurveBoundSlotLabel(target.slot)}: ${pickedObj.name}`);
    },
    [handleUpdatePieSettings, showToast]
  );

  const handleCyclePieHinge = useCallback(() => {
    const cur = pieSessionRef.current;
    if (!cur) return;
    const nextIdx = cur.hingeIndex + 1;
    const hinge = computePieHinge(cur.baseMesh, cur.faceId, nextIdx);
    if (!hinge) return;
    const updated: ActivePieSession = {
      ...cur,
      hingeIndex: hinge.hingeIndex,
      pivot: hinge.pivot,
      axis: hinge.axis,
      hingeA: hinge.hingeA,
      hingeB: hinge.hingeB,
    };
    pieSessionRef.current = updated;
    setPieSession(updated);
    applyPiePreview(updated);
  }, [applyPiePreview]);

  const handleApplyPie = useCallback(() => {
    const cur = pieSessionRef.current;
    if (!cur) return;
    const res = buildPieExtrudeMesh(cur, getPieCurveBoundsOpts(cur));
    const next = objects.map((o) =>
      o.id === cur.objectId ? { ...o, mesh: res.mesh } : o
    );
    pieSessionRef.current = null;
    setPieSession(null);
    setOpenToolSettings(null);
    pushHistory(next);
    if (res.endCapFaceId !== null) {
      setSelectedFaces([res.endCapFaceId]);
    }
    showToast(`Pie diterapkan (${Math.round(cur.angleDeg)}°)`);
  }, [objects, pushHistory, getPieCurveBoundsOpts, showToast]);

  const handleCancelBevel = useCallback(() => {
    restoreBevelSession();
    setBevelGesturePhase('idle');
    setOpenToolSettings((cur) => (cur === 'bevel' ? null : cur));
  }, [restoreBevelSession]);

  const handleApplySmoothTool = useCallback(
    (options: SmoothToolOptions) => {
      if (!activeObject || isEmptyObject(activeObject) || isCurveObject(activeObject) || isCurveSkinObject(activeObject)) {
        showToast('Pilih objek mesh terlebih dahulu untuk Smooth');
        return;
      }
      const committedObjs = commitActiveToolSessionsRef.current({ silent: true });
      const baseObjs = committedObjs ?? objectsRef.current;
      const targetObj = baseObjs.find((o) => o.id === activeObject.id) ?? activeObject;
      let targetVerts: Set<number> | undefined;
      if (selectionMode === 'vertex' && selectedVerts.length > 0) {
        targetVerts = new Set(selectedVerts);
      } else if (selectionMode === 'edge' && selectedEdges.length > 0) {
        const s = new Set<number>();
        const edgeKeys = new Set(selectedEdges);
        for (const f of targetObj.mesh.faces) {
          const ids = f.vertIds;
          for (let i = 0; i < ids.length; i++) {
            const a = ids[i];
            const b = ids[(i + 1) % ids.length];
            if (edgeKeys.has(makeEdgeKey(a, b))) {
              s.add(a);
              s.add(b);
            }
          }
        }
        if (s.size > 0) targetVerts = s;
      } else if (selectionMode === 'face' && selectedFaces.length > 0) {
        const s = new Set<number>();
        const faceSet = new Set(selectedFaces);
        for (const f of targetObj.mesh.faces) {
          if (faceSet.has(f.id)) {
            for (const vid of f.vertIds) s.add(vid);
          }
        }
        if (s.size > 0) targetVerts = s;
      }
      const nextMesh = applySmoothToolToMesh(targetObj.mesh, options, targetVerts);
      const next = baseObjs.map((o) =>
        o.id === targetObj.id ? { ...o, mesh: nextMesh } : o
      );
      pushHistory(next);
      const modeLabel = options.mode === 'laplacian' ? 'Laplacian Smooth' : 'Relax Smooth';
      showToast(
        targetVerts
          ? `${modeLabel} diterapkan pada ${targetVerts.size} vertex`
          : `${modeLabel} diterapkan pada seluruh mesh`
      );
    },
    [activeObject, selectionMode, selectedVerts, selectedEdges, selectedFaces, pushHistory, showToast]
  );

  // Commits all pending live-preview edit sessions immediately when switching tools or modes
  const commitActiveToolSessions = useCallback(
    (options?: {
      exclude?: 'bevel' | 'slide' | 'pie' | 'bridge' | 'loopCut';
      silent?: boolean;
    }): SceneObject[] | null => {
      const exclude = options?.exclude;
      let nextObjects = objectsRef.current;
      let changed = false;
      const messages: string[] = [];

      if (exclude !== 'bevel' && bevelSessionRef.current) {
        const sess = bevelSessionRef.current;
        const finalMesh = bevelEdgesFromMesh(
          sess.baseMesh,
          sess.edgeKeys,
          bevelAmountRef.current,
          bevelSegmentsRef.current
        );
        bevelSessionRef.current = null;
        setBevelGesturePhase('idle');
        nextObjects = nextObjects.map((o) =>
          o.id === sess.objectId ? { ...o, mesh: finalMesh } : o
        );
        setSelectedVerts([]);
        setSelectedEdges([]);
        setSelectedFaces([]);
        changed = true;
        messages.push('Bevel');
      }

      if (exclude !== 'slide' && slideSessionRef.current) {
        const sess = slideSessionRef.current;
        slideSessionRef.current = null;
        setSlideSession(null);
        if (Math.abs(sess.factor) > 0.001) {
          const finalMesh = applySlideSession(sess);
          nextObjects = nextObjects.map((o) =>
            o.id === sess.objectId ? { ...o, mesh: finalMesh } : o
          );
          changed = true;
          messages.push('Slide');
        } else {
          nextObjects = nextObjects.map((o) =>
            o.id === sess.objectId ? { ...o, mesh: cloneMeshData(sess.baseMesh) } : o
          );
          setObjects(nextObjects);
        }
      }

      if (exclude !== 'pie' && pieSessionRef.current) {
        const sess = pieSessionRef.current;
        pieSessionRef.current = null;
        setPieSession(null);
        if (Math.abs(sess.angleDeg) > 0.5) {
          const res = buildPieExtrudeMesh(sess, getPieCurveBoundsOpts(sess));
          nextObjects = nextObjects.map((o) =>
            o.id === sess.objectId ? { ...o, mesh: res.mesh } : o
          );
          if (res.endCapFaceId !== null) {
            setSelectedFaces([res.endCapFaceId]);
          }
          changed = true;
          messages.push('Pie');
        } else {
          nextObjects = nextObjects.map((o) =>
            o.id === sess.objectId ? { ...o, mesh: cloneMeshData(sess.baseMesh) } : o
          );
          setObjects(nextObjects);
        }
      }

      if (exclude !== 'bridge' && bridgeSessionRef.current) {
        bridgeSessionRef.current = null;
        setBridgeSession(null);
        changed = true;
        messages.push('Bridge');
      }

      if (exclude !== 'loopCut' && loopCutSessionRef.current) {
        loopCutSessionRef.current = null;
        setLoopCutSession(null);
        setLoopCutPickMode(false);
        changed = true;
        messages.push('Loop Cut');
      }

      if (changed) {
        objectsRef.current = nextObjects;
        pushHistory(nextObjects);
        if (!options?.silent && messages.length > 0) {
          showToast(`${messages.join(' & ')} dikonfirmasi`);
        }
        return nextObjects;
      }
      return null;
    },
    [pushHistory, getPieCurveBoundsOpts, showToast]
  );

  useEffect(() => {
    commitActiveToolSessionsRef.current = commitActiveToolSessions;
  }, [commitActiveToolSessions]);

  const handleToggleGestureMode = useCallback(() => {
    setGestureModeActive((prev) => {
      const next = !prev;
      if (next) {
        commitActiveToolSessionsRef.current();
        setOpenToolSettings(null);
        setActiveDrawer(null);
        setEditMirrorPlane(false);
        setLoopCutPickMode(false);
        setPaintSettings((ps) => (ps.enabled ? { ...ps, enabled: false } : ps));
        showToast('Mode Gesture aktif · Gambar garis lalu tekan Confirm');
      }
      return next;
    });
  }, [showToast]);

  const handleSaveGestureTemplate = useCallback((tpl: GestureTemplate) => {
    setGestureTemplates((prev) => {
      const idx = prev.findIndex((t) => t.id === tpl.id);
      if (idx >= 0) {
        const copy = [...prev];
        copy[idx] = tpl;
        return copy;
      }
      return [...prev, tpl];
    });
    showToast(`Gesture "${tpl.name}" disimpan`);
  }, [showToast]);

  const handleToggleGestureTemplateEnabled = useCallback((id: string) => {
    setGestureTemplates((prev) =>
      prev.map((t) => (t.id === id ? { ...t, enabled: !t.enabled } : t))
    );
  }, []);

  const handleDeleteGestureTemplate = useCallback((id: string) => {
    setGestureTemplates((prev) => prev.filter((t) => t.id !== id));
    showToast('Gesture dihapus');
  }, [showToast]);

  const handleResetGestureTemplates = useCallback(() => {
    setGestureTemplates(createDefaultGestureTemplates());
    showToast('Template gesture dikembalikan ke default');
  }, [showToast]);

  const handleDeleteSelectedRef = useRef<() => void>(() => {});
  const handleConfirmGesture = useCallback(
    (payload: {
      match: GestureMatch;
      strokes: GestureStroke[];
      hitFace: GestureFaceHit | null;
      snapResult: SmartSnapResult | null;
    }) => {
      const { match, hitFace, snapResult } = payload;
      const action = match.template.action;
      const vp = viewportRef.current;
      const allObjs = objectsRef.current;

      // Resolve explicit auto-selection hit from pointHits or lineHits
      const primaryHit =
        match.pointHits?.[0]?.hit ?? match.lineHits?.[0]?.hit ?? null;
      const hitObj = primaryHit
        ? allObjs.find(
            (o) => o.id === primaryHit.objectId && !isCurveObject(o) && !isCurveSkinObject(o) && !isEmptyObject(o)
          )
        : undefined;

      if (action === 'extrude') {
        const facePointHit = match.pointHits?.find((p) => p.hit.target === 'face')?.hit;
        const resolvedObjectId = facePointHit?.objectId ?? hitFace?.objectId;
        const resolvedFaceId = facePointHit?.faceIds?.[0] ?? hitFace?.faceId;
        const resolvedWorldPoint = facePointHit?.worldPoint ?? hitFace?.worldPoint;
        const resolvedWorldNormal = facePointHit?.worldNormal ?? hitFace?.worldNormal;

        let targetObj = resolvedObjectId
          ? allObjs.find((o) => o.id === resolvedObjectId && !isCurveObject(o) && !isCurveSkinObject(o) && !isEmptyObject(o))
          : undefined;
        let faceIds: number[] = [];
        let refPoint: [number, number, number] = [0, 0, 0];

        if (targetObj && resolvedFaceId !== undefined) {
          const exists = targetObj.mesh.faces.some((f) => f.id === resolvedFaceId);
          if (exists) {
            faceIds = [resolvedFaceId];
            refPoint = resolvedWorldPoint ?? [0, 0, 0];
          }
        }

        // Fallback to currently selected face(s) if no explicit hit occurred
        if (faceIds.length === 0 && activeObject && !isEmptyObject(activeObject) && !isCurveObject(activeObject) && selectedFaces.length > 0) {
          targetObj = activeObject;
          faceIds = [...selectedFaces];
          const f = targetObj.mesh.faces.find((face) => face.id === faceIds[0]);
          if (f) {
            const vMap = new Map(targetObj.mesh.vertices.map((vert) => [vert.id, vert]));
            let sx = 0, sy = 0, sz = 0, cnt = 0;
            for (const vid of f.vertIds) {
              const v = vMap.get(vid);
              if (v) { sx += v.pos[0]; sy += v.pos[1]; sz += v.pos[2]; cnt++; }
            }
            if (cnt > 0) refPoint = [sx / cnt, sy / cnt, sz / cnt];
          }
        }

        if (!targetObj || faceIds.length === 0) {
          showToast('Titik awal garis 1 harus mengenai face yang valid untuk Extrude');
          return;
        }

        const startRes = startExtrudeSession(
          targetObj.id,
          targetObj.mesh,
          'face',
          [],
          [],
          faceIds,
          0
        );
        if (!startRes) {
          showToast('Gagal memulai extrude pada face tersebut');
          return;
        }

        const deltaVec = vp
          ? vp.screenDeltaToWorldVector(
              match.startPoint,
              match.endPoint,
              refPoint,
              snapResult?.worldDir
            )
          : ([0, 0.5, 0] as [number, number, number]);

        const dLen = Math.hypot(deltaVec[0], deltaVec[1], deltaVec[2]);
        const finalDelta: [number, number, number] =
          dLen < 0.02
            ? resolvedWorldNormal
              ? [resolvedWorldNormal[0] * 0.35, resolvedWorldNormal[1] * 0.35, resolvedWorldNormal[2] * 0.35]
              : [0, 0.35, 0]
            : deltaVec;

        const extrudedSet = new Set(startRes.session.extrudedVertIds);
        const nextMesh = startRes.mesh;
        for (const v of nextMesh.vertices) {
          if (extrudedSet.has(v.id)) {
            const basePos = startRes.session.initialPositions[v.id] ?? v.pos;
            v.pos = [
              basePos[0] + finalDelta[0],
              basePos[1] + finalDelta[1],
              basePos[2] + finalDelta[2],
            ];
          }
        }

        const nextObjects = allObjs.map((o) =>
          o.id === targetObj!.id ? { ...o, mesh: nextMesh } : o
        );
        setActiveObjectId(targetObj.id);
        setSelectionMode('face');
        setSelectedVerts(startRes.nextSelectedVerts);
        setSelectedEdges(startRes.nextSelectedEdges);
        setSelectedFaces(startRes.nextSelectedFaces);
        pushHistory(nextObjects);
        const distVal = Math.hypot(finalDelta[0], finalDelta[1], finalDelta[2]);
        showToast(
          `Extrude ${distVal.toFixed(2)}m${snapResult ? ` · Snap ${snapResult.label}` : ''}`
        );
        return;
      }

      // Loop Cut: execute directly on the edge intersected by the marked line!
      if (action === 'loopCut') {
        const edgeHit =
          match.lineHits?.find((l) => l.hit.target === 'edge' && l.hit.edgeKeys?.length)?.hit ??
          match.pointHits?.find((p) => p.hit.target === 'edge' && p.hit.edgeKeys?.length)?.hit;
        if (edgeHit && edgeHit.edgeKeys?.length) {
          const targetObj = allObjs.find(
            (o) => o.id === edgeHit.objectId && !isCurveObject(o) && !isCurveSkinObject(o) && !isEmptyObject(o)
          );
          if (targetObj) {
            const ok = commitLoopCutOnEdge(targetObj.id, targetObj.mesh, edgeHit.edgeKeys[0]);
            if (ok) return;
          }
        }
        handleStartLoopCut();
        return;
      }

      // Delete: use explicit crossing / point / line mark (e.g. "×" crossing selects exact face!)
      if (action === 'delete') {
        if (primaryHit && hitObj) {
          const delVerts = primaryHit.target === 'vertex' ? primaryHit.vertIds ?? [] : [];
          const delEdges = primaryHit.target === 'edge' ? primaryHit.edgeKeys ?? [] : [];
          const delFaces = primaryHit.target === 'face' ? primaryHit.faceIds ?? [] : [];
          if (delVerts.length || delEdges.length || delFaces.length) {
            const nextMesh = deleteSelectionFromMesh(
              hitObj.mesh,
              primaryHit.target,
              delVerts,
              delEdges,
              delFaces
            );
            const next = allObjs.map((o) =>
              o.id === hitObj.id
                ? {
                    ...o,
                    mesh: nextMesh,
                    vertexGroups: pruneDeletedVertexIdsFromGroups(nextMesh, o.vertexGroups),
                  }
                : o
            );
            setActiveObjectId(hitObj.id);
            setSelectionMode(primaryHit.target);
            setSelectedVerts([]);
            setSelectedEdges([]);
            setSelectedFaces([]);
            pushHistory(next);
            showToast(`Elemen (${primaryHit.target}) dihapus via gesture`);
            return;
          }
        }
        handleDeleteSelectedRef.current();
        return;
      }

      // Inset: apply directly to explicitly hit face if present
      if (action === 'inset') {
        const faceHit =
          match.pointHits?.find((p) => p.hit.target === 'face' && p.hit.faceIds?.length)?.hit ??
          match.lineHits?.find((l) => l.hit.target === 'face' && l.hit.faceIds?.length)?.hit;
        if (faceHit && faceHit.faceIds?.length) {
          const targetObj = allObjs.find(
            (o) => o.id === faceHit.objectId && !isCurveObject(o) && !isCurveSkinObject(o) && !isEmptyObject(o)
          );
          if (targetObj) {
            const mesh = insetFacesFromMesh(targetObj.mesh, faceHit.faceIds, insetAmount);
            pushHistory(allObjs.map((o) => (o.id === targetObj.id ? { ...o, mesh } : o)));
            setActiveObjectId(targetObj.id);
            setSelectionMode('face');
            setSelectedVerts([]);
            setSelectedEdges([]);
            setSelectedFaces([]);
            showToast('Inset diterapkan via gesture');
            return;
          }
        }
        handleInset();
        return;
      }

      // Apply explicit selection before invoking remaining tools (if a mark hit)
      if (primaryHit && hitObj) {
        setActiveObjectId(hitObj.id);
        setSelectionMode(primaryHit.target);
        if (primaryHit.target === 'vertex' && primaryHit.vertIds?.length) {
          setSelectedVerts(primaryHit.vertIds);
          setSelectedEdges([]);
          setSelectedFaces([]);
        } else if (primaryHit.target === 'edge' && primaryHit.edgeKeys?.length) {
          setSelectedVerts([]);
          setSelectedEdges(primaryHit.edgeKeys);
          setSelectedFaces([]);
        } else if (primaryHit.target === 'face' && primaryHit.faceIds?.length) {
          setSelectedVerts([]);
          setSelectedEdges([]);
          setSelectedFaces(primaryHit.faceIds);
        }
      }

      // Keep Gesture Mode active so user can chain multiple operations seamlessly
      switch (action) {
        case 'bevel':
          handleOpenToolSettings('bevel');
          break;
        case 'subdivide':
          handleSubdivide();
          break;
        case 'smooth':
          handleApplySmoothTool({
            mode: 'laplacian',
            factor: 0.5,
            iterations: 3,
            preserveVolume: true,
          });
          break;
        case 'bridge':
          handleStartBridge();
          break;
        case 'translate':
          handleChangeTransformMode('translate');
          break;
        case 'rotate':
          handleChangeTransformMode('rotate');
          break;
        case 'scale':
          handleChangeTransformMode('scale');
          break;
      }
    },
    [
      activeObject,
      selectedFaces,
      insetAmount,
      pushHistory,
      showToast,
      commitLoopCutOnEdge,
      handleStartLoopCut,
      handleInset,
      handleSubdivide,
      handleApplySmoothTool,
      handleStartBridge,
      handleChangeTransformMode,
    ]
  );

  // Long-press tool settings handler
  const handleOpenToolSettings = useCallback(
    (tab: ToolSettingsTab | null) => {
      if (tab === null) {
        commitActiveToolSessions();
        setOpenToolSettings(null);
        return;
      }

      if (tab === 'bevel') {
        if (openToolSettings === 'bevel' && bevelSessionRef.current) {
          commitActiveToolSessions();
          setOpenToolSettings(null);
          return;
        }
        if (!activeObject || selectionMode !== 'edge' || !selectedEdges.length) {
          setTransformMode('select');
          showToast('Pilih edge terlebih dahulu untuk Bevel');
          return;
        }
        commitActiveToolSessions({ exclude: 'bevel' });
        if (!bevelSessionRef.current) {
          bevelSessionRef.current = {
            objectId: activeObject.id,
            baseMesh: cloneMeshData(activeObject.mesh),
            edgeKeys: [...selectedEdges],
          };
        }
        bevelSegmentsRef.current = 1;
        setBevelSegments(1);
        setBevelGesturePhase('width');
        applyBevelPreview(bevelAmountRef.current, 1);
      } else {
        const excludeTab =
          tab === 'slide' || tab === 'pie' || tab === 'bridge' || tab === 'loopCut'
            ? tab
            : undefined;
        commitActiveToolSessions({ exclude: excludeTab });
      }
      setActiveDrawer(null);
      setEditMirrorPlane(false);
      setLoopCutPickMode(false);
      setPaintSettings((ps) => (ps.enabled ? { ...ps, enabled: false } : ps));

      if (tab === 'select') {
        setTransformMode('select');
        setOpenToolSettings('select');
        return;
      }

      if (tab === 'transform') {
        setOpenToolSettings('transform');
        return;
      }

      if (tab === 'extrude') {
        setOpenToolSettings('extrude');
        return;
      }

      if (tab === 'smear') {
        setTransformMode('smear');
        if (selectionMode === 'object' || selectionMode === 'group') {
          setSelectionMode('vertex');
          setSelectedVerts([]);
          setSelectedEdges([]);
          setSelectedFaces([]);
        }
        setOpenToolSettings('smear');
        return;
      }

      if (tab === 'bridge') {
        if (!bridgeSession && activeObject && (selectionMode === 'edge' || selectionMode === 'face')) {
          const res = startBridgeSession(
            activeObject.id,
            activeObject.mesh,
            selectionMode,
            selectedEdges,
            selectedFaces
          );
          if (!('error' in res)) {
            const customRes = performBridgeEdgeLoops(
              res.session.baseMesh,
              res.session.loopAEdgeKeys,
              res.session.loopBEdgeKeys,
              bridgeSettings.segments,
              bridgeSettings.twist,
              bridgeSettings.bulge
            );
            const finalMesh = 'error' in customRes ? res.mesh : customRes.mesh;
            const finalFaces =
              'error' in customRes ? res.createdFaceIds : customRes.createdFaceIds;
            setBridgeSession({
              ...res.session,
              segments: bridgeSettings.segments,
              twist: bridgeSettings.twist,
              bulge: bridgeSettings.bulge,
            });
            setObjects((prev) =>
              prev.map((o) =>
                o.id === activeObject.id ? { ...o, mesh: finalMesh } : o
              )
            );
            if (selectionMode === 'face') {
              setSelectedFaces(finalFaces);
            }
          }
        }
        setOpenToolSettings('bridge');
        return;
      }

      if (tab === 'loopCut') {
        if (
          !loopCutSession &&
          activeObject &&
          selectionMode === 'edge' &&
          selectedEdges.length > 0
        ) {
          const baseMesh = cloneMeshData(activeObject.mesh);
          const res = insertLoopCut(
            baseMesh,
            selectedEdges[0],
            loopCutSettings.slide,
            loopCutSettings.cuts
          );
          if (!('error' in res)) {
            setLoopCutSession({
              objectId: activeObject.id,
              baseMesh,
              edgeKey: selectedEdges[0],
              slide: loopCutSettings.slide,
              cuts: loopCutSettings.cuts,
            });
            setObjects((prev) =>
              prev.map((o) =>
                o.id === activeObject.id ? { ...o, mesh: res.mesh } : o
              )
            );
            setSelectedEdges(res.newLoopEdgeKeys);
          }
        }
        setOpenToolSettings('loopCut');
        return;
      }

      if (tab === 'vertex') {
        setOpenToolSettings('vertex');
        return;
      }

      if (tab === 'delete') {
        setOpenToolSettings('delete');
        return;
      }

      if (tab === 'more') {
        setOpenToolSettings('more');
        return;
      }

      if (tab === 'pie') {
        if (
          !pieSessionRef.current &&
          activeObject &&
          !isEmptyObject(activeObject) &&
          selectionMode === 'face' &&
          selectedFaces.length > 0
        ) {
          const sess = createPieSession(
            activeObject.id,
            activeObject.mesh,
            selectedFaces[0],
            pieSettingsRef.current,
            0,
            0
          );
          if (sess) {
            pieSessionRef.current = sess;
            setPieSession(sess);
            applyPiePreview(sess);
            setTransformMode('rotate');
          }
        }
        setOpenToolSettings('pie');
        return;
      }

      if (tab === 'slide') {
        if (
          !slideSessionRef.current &&
          activeObject &&
          (selectionMode === 'vertex' || selectionMode === 'edge')
        ) {
          const sess = startSlideSession(
            activeObject.id,
            activeObject.mesh,
            selectionMode,
            selectedVerts,
            selectedEdges,
            0
          );
          if (sess) {
            slideSessionRef.current = sess;
            setSlideSession(sess);
            setTransformMode('select');
          }
        }
        setOpenToolSettings('slide');
        return;
      }

      if (tab === 'gesture') {
        setOpenToolSettings('gesture');
        return;
      }

      if (tab === 'subdivide') {
        setOpenToolSettings('subdivide');
      }
    },
    [
      activeObject,
      bridgeSession,
      bridgeSettings,
      loopCutSession,
      loopCutSettings,
      selectionMode,
      selectedVerts,
      selectedEdges,
      selectedFaces,
      openToolSettings,
      commitActiveToolSessions,
      applyBevelPreview,
      applyPiePreview,
      showToast,
    ]
  );

  const applyMeshDeletion = useCallback((nextMesh: MeshData, message: string) => {
    if (!activeObject) return;
    const next = objects.map((o) =>
      o.id === activeObject.id
        ? {
            ...o,
            mesh: nextMesh,
            vertexGroups: pruneDeletedVertexIdsFromGroups(nextMesh, o.vertexGroups),
            edgeGroups: pruneDeletedEdgesFromGroups(nextMesh, o.edgeGroups),
            faceGroups: pruneDeletedFacesFromGroups(nextMesh, o.faceGroups),
          }
        : o
    );
    pushHistory(next);
    setSelectedVerts([]);
    setSelectedEdges([]);
    setSelectedFaces([]);
    showToast(message);
  }, [activeObject, objects, pushHistory, showToast]);

  const handleDissolveVertices = useCallback(() => {
    if (!activeObject || selectionMode !== 'vertex' || selectedVerts.length === 0) return;
    applyMeshDeletion(dissolveVerticesFromMesh(activeObject.mesh, selectedVerts), 'Vertex berhasil di-dissolve');
  }, [activeObject, selectionMode, selectedVerts, applyMeshDeletion]);

  const handleDissolveEdges = useCallback(() => {
    if (!activeObject || selectionMode !== 'edge' || selectedEdges.length === 0) return;
    const dissolveLoopCrossings = edgeLoopSelectionRef.current;
    edgeLoopSelectionRef.current = false;
    const nextMesh = dissolveEdgesFromMesh(
      activeObject.mesh,
      selectedEdges,
      dissolveLoopCrossings
    );
    const removedVerts = activeObject.mesh.vertices.length - nextMesh.vertices.length;
    applyMeshDeletion(
      nextMesh,
      removedVerts > 0
        ? 'Edge Loop di-dissolve dan vertex silang dihubungkan'
        : 'Edge berhasil di-dissolve'
    );
  }, [activeObject, selectionMode, selectedEdges, applyMeshDeletion]);

  const handleLimitedDissolve = useCallback(
    (opts: {
      maxAngleDeg: number;
      dissolveVertices: boolean;
      delimitSeam: boolean;
      delimitCrease: boolean;
    }) => {
      if (!activeObject || isEmptyObject(activeObject) || isCurveObject(activeObject) || isCurveSkinObject(activeObject)) {
        showToast('Pilih objek mesh terlebih dahulu');
        return;
      }

      let scopeEdgeKeys: Set<EdgeKey> | undefined;
      let scopeVertIds: Set<number> | undefined;

      if (selectionMode === 'edge' && selectedEdges.length > 0) {
        scopeEdgeKeys = new Set(selectedEdges);
        const vSet = new Set<number>();
        for (const k of selectedEdges) {
          const [a, b] = k.split(':').map(Number);
          if (Number.isFinite(a)) vSet.add(a);
          if (Number.isFinite(b)) vSet.add(b);
        }
        scopeVertIds = vSet;
      } else if (selectionMode === 'face' && selectedFaces.length > 0) {
        const selectedFaceSet = new Set(selectedFaces);
        const edgeCounts = new Map<EdgeKey, number>();
        const vSet = new Set<number>();
        for (const f of activeObject.mesh.faces) {
          if (!selectedFaceSet.has(f.id)) continue;
          const n = f.vertIds.length;
          for (let i = 0; i < n; i++) {
            const a = f.vertIds[i];
            const b = f.vertIds[(i + 1) % n];
            vSet.add(a);
            const k = makeEdgeKey(a, b);
            edgeCounts.set(k, (edgeCounts.get(k) ?? 0) + 1);
          }
        }
        const innerEdges = new Set<EdgeKey>();
        for (const [k, cnt] of edgeCounts.entries()) {
          if (cnt >= 2) innerEdges.add(k);
        }
        if (innerEdges.size > 0) scopeEdgeKeys = innerEdges;
        scopeVertIds = vSet;
      } else if (selectionMode === 'vertex' && selectedVerts.length > 0) {
        const vSet = new Set(selectedVerts);
        scopeVertIds = vSet;
        const eSet = new Set<EdgeKey>();
        for (const f of activeObject.mesh.faces) {
          const n = f.vertIds.length;
          for (let i = 0; i < n; i++) {
            const a = f.vertIds[i];
            const b = f.vertIds[(i + 1) % n];
            if (vSet.has(a) && vSet.has(b)) eSet.add(makeEdgeKey(a, b));
          }
        }
        if (eSet.size > 0) scopeEdgeKeys = eSet;
      }

      const seamEdgeKeys = opts.delimitSeam
        ? getSeamEdgeKeys(activeObject.edgeGroups)
        : undefined;
      const creaseEdgeKeys = opts.delimitCrease
        ? new Set(getCreaseEdgeWeights(activeObject.edgeGroups).keys())
        : undefined;

      const result = limitedDissolveMesh(activeObject.mesh, {
        maxAngleDeg: opts.maxAngleDeg,
        dissolveVertices: opts.dissolveVertices,
        delimitSeam: opts.delimitSeam,
        delimitCrease: opts.delimitCrease,
        seamEdgeKeys,
        creaseEdgeKeys,
        scopeEdgeKeys,
        scopeVertIds,
      });

      if (result.dissolvedEdges === 0 && result.dissolvedVertices === 0) {
        showToast(`Tidak ada edge/vertex di bawah sudut ${opts.maxAngleDeg}°`);
        return;
      }

      setOpenToolSettings(null);
      applyMeshDeletion(
        result.mesh,
        `Limited Dissolve: ${result.dissolvedEdges} edge, ${result.dissolvedVertices} vertex dihapus (${result.beforeFaces} → ${result.afterFaces} face)`
      );
    },
    [
      activeObject,
      selectionMode,
      selectedEdges,
      selectedFaces,
      selectedVerts,
      applyMeshDeletion,
      showToast,
    ]
  );

  const handleStartDeleteBrush = useCallback(() => {
    if (!deleteBrushMode) selectionToolModeBeforeDeleteBrushRef.current = selectionToolMode;
    setDeleteBrushMode(true);
    setSelectionToolMode('brush');
    setTransformMode('select');
    setPendingTransformMode(null);
    setSelectedVerts([]);
    setSelectedEdges([]);
    setSelectedFaces([]);
    showToast('Delete Brush aktif · sapukan pada mesh untuk menghapus');
  }, [showToast, deleteBrushMode, selectionToolMode]);

  const handleStopDeleteBrush = useCallback(() => {
    restoreSelectionToolModeAfterDeleteBrush();
    setDeleteBrushMode(false);
    setOpenToolSettings(null);
    showToast('Delete Brush dinonaktifkan');
  }, [showToast, restoreSelectionToolModeAfterDeleteBrush]);

  const handleBrushDelete = useCallback((verts: number[], edges: EdgeKey[], faces: number[]) => {
    if (!activeObject || !deleteBrushMode || selectionMode === 'bone') return;
    const nextMesh = deleteSelectionFromMesh(activeObject.mesh, selectionMode, verts, edges, faces);
    applyMeshDeletion(nextMesh, 'Elemen pada sapuan brush dihapus');
  }, [activeObject, deleteBrushMode, selectionMode, applyMeshDeletion]);

  const handleDeleteSelected = useCallback(() => {
    if (selectionMode === 'bone') {
      if (rigSelection?.kind !== 'bone') return;
      const targetArm = armatures.find((a) => a.id === rigSelection.armatureId);
      if (!targetArm) return;
      const deletedBone = targetArm.bones.find((b) => b.id === rigSelection.boneId);
      const nextArm = deleteBoneFromArmature(targetArm, rigSelection.boneId);
      if (!nextArm) {
        const armId = targetArm.id;
        setSceneAnimPlaying(false);
        const nextArms = armaturesRef.current.filter((a) => a.id !== armId);
        if (activeArmatureId === armId) {
          setActiveArmatureId(nextArms[0]?.id ?? null);
        }
        setSceneAnimation((prev) => ({
          ...prev,
          tracks: prev.tracks.filter((tr) => !(tr.kind === 'armature' && tr.targetId === armId)),
        }));
        setConstraints((prev) => prev.filter((c) => !(c.ownerKind === 'bone' && c.ownerId === armId)));
        const touchesObject = objects.some((o) => o.armature?.armatureId === armId);
        const nextObjs = touchesObject
          ? objects.map((o) =>
              o.armature?.armatureId === armId
                ? { ...o, armature: { ...o.armature, enabled: false, armatureId: null } }
                : o
            )
          : objects;
        pushArmatureHistory(nextArms, nextObjs);
        setRigSelection(null);
        setSelectionMode('object');
        showToast('Bone dihapus');
        return;
      }
      const nextArms = armaturesRef.current.map((a) => (a.id === nextArm.id ? nextArm : a));
      pushArmatureHistory(nextArms);
      setConstraints((prev) =>
        prev.filter(
          (c) =>
            !(
              c.ownerKind === 'bone' &&
              c.ownerId === targetArm.id &&
              c.ownerBoneId === rigSelection.boneId
            )
        )
      );
      if (deletedBone?.parentId) {
        setRigSelection({
          kind: 'bone',
          armatureId: nextArm.id,
          boneId: deletedBone.parentId,
        });
      } else {
        setRigSelection(null);
      }
      showToast('Bone dihapus');
      return;
    }
    if (!activeObject) return;
    const hasDeletableSelection = selectionMode === 'vertex'
      ? selectedVerts.length > 0
      : selectionMode === 'edge'
      ? selectedEdges.length > 0
      : selectionMode === 'face' && selectedFaces.length > 0;
    if (!hasDeletableSelection) return;
    if (deleteBrushMode) restoreSelectionToolModeAfterDeleteBrush();
    setDeleteBrushMode(false);
    const nextMesh = deleteSelectionFromMesh(
      activeObject.mesh,
      selectionMode,
      selectedVerts,
      selectedEdges,
      selectedFaces
    );
    const next = objects.map((o) =>
      o.id === activeObject.id ? { ...o, mesh: nextMesh } : o
    );
    pushHistory(next);
    setSelectedVerts([]);
    setSelectedEdges([]);
    setSelectedFaces([]);
    showToast('Elemen dihapus');
  }, [
    activeObject,
    activeArmatureId,
    armatures,
    rigSelection,
    selectionMode,
    selectedVerts,
    selectedEdges,
    selectedFaces,
    objects,
    pushHistory,
    showToast,
    deleteBrushMode,
    restoreSelectionToolModeAfterDeleteBrush,
  ]);
  useEffect(() => {
    handleDeleteSelectedRef.current = handleDeleteSelected;
  }, [handleDeleteSelected]);

  // Primitives
  const handleAddPrimitive = useCallback(
    (type: PrimitiveType) => {
      const primMesh = createPrimitiveMesh(type);
      const labels: Record<PrimitiveType, string> = {
        cube: 'Cube',
        cylinder: 'Cylinder',
        sphere: 'Sphere',
        torus: 'Torus',
        plane: 'Plane',
        archDemo: 'Twin Tubes',
      };

      if (addIntoActiveMesh && activeObject) {
        const merged = mergeMeshesIntoOne(activeObject.mesh, primMesh);
        const next = objects.map((o) =>
          o.id === activeObject.id ? { ...o, mesh: merged } : o
        );
        pushHistory(next);
        showToast(`${labels[type]} digabung ke ${activeObject.name}`);
      } else {
        const id = `obj-${Date.now().toString(36)}`;
        const newObj: SceneObject = {
          id,
          name: `${labels[type]} ${objects.length + 1}`,
          mesh: primMesh,
          origin: computeMeshOrigin(primMesh),
          color: '#cbd5e1',
          roughness: 0.45,
          metalness: 0.1,
          ...createDefaultMaterialGraph('#cbd5e1'),
          mirror: createDefaultMirrorConfig(),
          subdivide: createDefaultSubdivide(),
          smoothMod: createDefaultSmoothModifier(),
          shrinkwrap: createDefaultShrinkwrap(),
          displace: createDefaultDisplace(),
          smoothShading: type === 'sphere' || type === 'torus',
          visible: true,
        };
        const next = [...objects, newObj];
        pushHistory(next);
        setActiveObjectId(id);
        setSelectedVerts([]);
        setSelectedEdges([]);
        setSelectedFaces([]);
        if (type === 'archDemo') {
          setSelectionMode('edge');
          setLoopSelect(true);
          showToast('Twin Tubes ditambahkan! Ketuk 2 ujung atas lalu tekan Bridge.');
        } else {
          showToast(`${labels[type]} ditambahkan`);
        }
      }
      setActiveDrawer(null);
    },
    [addIntoActiveMesh, activeObject, drawModeType, objects, pushHistory, showToast]
  );

  // Scripts are statically discovered from src/scripts/*.script.ts at build time.
  // Each script is compiled into the app and receives only this explicit editor context.
  const handleRunEditorScript = useCallback((scriptId: string) => {
    const script = EDITOR_SCRIPTS.find((item) => item.id === scriptId);
    if (!script) {
      showToast(`Script tidak ditemukan: ${scriptId}`);
      return;
    }

    try {
      const scriptContext = {
        objects,
        pushHistory,
        setActiveObjectId,
        setSelectedObjectIds,
        setSelectionMode,
        setSelectedVerts,
        setSelectedEdges,
        setSelectedFaces,
        setActiveDrawer,
        showToast,
      };
      script.run({ ...scriptContext, zeliya: createZeliyaModelingApi(scriptContext) });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      console.error(`Script "${script.name}" gagal:`, error);
      showToast(`Script gagal: ${message}`);
    }
  }, [
    objects,
    pushHistory,
    setActiveObjectId,
    setSelectedObjectIds,
    setSelectionMode,
    setSelectedVerts,
    setSelectedEdges,
    setSelectedFaces,
    setActiveDrawer,
    showToast,
  ]);

  const handleDrawObject = useCallback(
    (
      start: Vec3,
      end: Vec3,
      normal: Vec3,
      axisX: Vec3,
      axisZ: Vec3,
      heightOverride?: number
    ) => {
      const delta: Vec3 = [
        end[0] - start[0],
        end[1] - start[1],
        end[2] - start[2],
      ];
      const width = Math.max(
        0.12,
        Math.abs(delta[0] * axisX[0] + delta[1] * axisX[1] + delta[2] * axisX[2])
      );
      const depth = Math.max(
        0.12,
        Math.abs(delta[0] * axisZ[0] + delta[1] * axisZ[1] + delta[2] * axisZ[2])
      );
      const drawWidth = drawModeType === 'uniform' ? Math.max(width, depth) : width;
      const drawDepth = drawModeType === 'uniform' ? Math.max(width, depth) : depth;
      const height = heightOverride !== undefined
        ? Math.max(0.05, heightOverride)
        : Math.max(0.2, drawModeType === 'uniform' ? Math.max(width, depth) : Math.max(width, depth) * 0.6);
      const normalOffset = drawPrimitiveType === 'plane' ? 0 : height / 2;
      const center: Vec3 = [
        (start[0] + end[0]) / 2 + normal[0] * normalOffset,
        (start[1] + end[1]) / 2 + normal[1] * normalOffset,
        (start[2] + end[2]) / 2 + normal[2] * normalOffset,
      ];
      const primitiveMesh = createPrimitiveMesh(drawPrimitiveType);
      const bounds = primitiveMesh.vertices.reduce(
        (acc, vertex) => ({
          min: acc.min.map((value, i) => Math.min(value, vertex.pos[i])) as Vec3,
          max: acc.max.map((value, i) => Math.max(value, vertex.pos[i])) as Vec3,
        }),
        { min: [Infinity, Infinity, Infinity] as Vec3, max: [-Infinity, -Infinity, -Infinity] as Vec3 }
      );
      const spans = bounds.max.map((value, i) => Math.max(1e-6, value - bounds.min[i])) as Vec3;
      const mesh: MeshData = {
        ...primitiveMesh,
        vertices: primitiveMesh.vertices.map((vertex) => {
          const local: Vec3 = [
            (vertex.pos[0] - (bounds.min[0] + bounds.max[0]) / 2) / spans[0] * drawWidth,
            (vertex.pos[1] - (bounds.min[1] + bounds.max[1]) / 2) / spans[1] * height,
            (vertex.pos[2] - (bounds.min[2] + bounds.max[2]) / 2) / spans[2] * drawDepth,
          ];
          return {
            ...vertex,
            id: vertex.id,
            pos: [
              center[0] + axisX[0] * local[0] + normal[0] * local[1] + axisZ[0] * local[2],
              center[1] + axisX[1] * local[0] + normal[1] * local[1] + axisZ[1] * local[2],
              center[2] + axisX[2] * local[0] + normal[2] * local[1] + axisZ[2] * local[2],
            ],
          };
        }),
      };
      if (addIntoActiveMesh && activeObject) {
        const merged = mergeMeshesIntoOne(activeObject.mesh, mesh);
        pushHistory(objects.map((object) => object.id === activeObject.id
          ? { ...object, mesh: merged }
          : object));
        setActiveObjectId(activeObject.id);
        showToast(`${drawPrimitiveType} digambar ke ${activeObject.name}`);
      } else {
        const id = `obj-${Date.now().toString(36)}`;
        const labels: Record<PrimitiveType, string> = {
          cube: 'Cube', cylinder: 'Cylinder', sphere: 'Sphere',
          torus: 'Torus', plane: 'Plane', archDemo: 'Twin Tubes',
        };
        const newObj: SceneObject = {
          id,
          name: `${labels[drawPrimitiveType]} ${objects.length + 1}`,
          mesh,
          origin: computeMeshOrigin(mesh),
          color: '#cbd5e1',
          roughness: 0.45,
          metalness: 0.1,
          ...createDefaultMaterialGraph('#cbd5e1'),
          mirror: createDefaultMirrorConfig(),
          subdivide: createDefaultSubdivide(),
          smoothMod: createDefaultSmoothModifier(),
          shrinkwrap: createDefaultShrinkwrap(),
          smoothShading: drawPrimitiveType === 'sphere' || drawPrimitiveType === 'torus',
          visible: true,
        };
        pushHistory([...objects, newObj]);
        setActiveObjectId(id);
        showToast(`${labels[drawPrimitiveType]} hasil gambar ditambahkan`);
      }
      setSelectedVerts([]);
      setSelectedEdges([]);
      setSelectedFaces([]);
      setDrawMode(false);
    },
    [addIntoActiveMesh, activeObject, drawModeType, drawPrimitiveType, objects, pushHistory, showToast]
  );

  // Mirror Modifier
  const handleUpdateMirror = useCallback(
    (patch: Partial<MirrorConfig>) => {
      if (!activeObject) return;
      if (patch.enabled === false) {
        setEditMirrorPlane(false);
      }
      const next = objects.map((o) =>
        o.id === activeObject.id ? { ...o, mirror: { ...o.mirror, ...patch } } : o
      );
      pushHistory(next);
    },
    [activeObject, objects, pushHistory]
  );

  const handleUpdateMirrorLive = useCallback(
    (patch: Partial<MirrorConfig>) => {
      if (!activeObject) return;
      setObjects((prev) =>
        prev.map((o) =>
          o.id === activeObject.id ? { ...o, mirror: { ...o.mirror, ...patch } } : o
        )
      );
    },
    [activeObject]
  );

  const handleToggleEditMirrorPlane = useCallback(() => {
    if (!activeObject || !activeObject.mirror.enabled) return;
    setLoopCutPickMode(false);
    setEditTransformPoint(false);
    setPaintSettings((ps) => (ps.enabled ? { ...ps, enabled: false } : ps));
    setEditMirrorPlane((prev) => {
      const next = !prev;
      if (next) showToast('Seret panah gizmo untuk menggeser bidang Mirror');
      return next;
    });
  }, [activeObject, showToast]);

  const handleToggleEditTransformPoint = useCallback(() => {
    if (!activeObject) return;
    setEditTransformPoint((prev) => {
      const next = !prev;
      if (next) {
        setEditMirrorPlane(false);
        setLoopCutPickMode(false);
        setPaintSettings((ps) => (ps.enabled ? { ...ps, enabled: false } : ps));
        handleCancelSlide();
        handleCancelPie();
        showToast('Edit Transform Point aktif · Seret panah gizmo untuk memindah origin');
      }
      return next;
    });
  }, [activeObject, handleCancelSlide, handleCancelPie, showToast]);

  const handleLiveObjectOrigin = useCallback((objectId: string, origin: Vec3) => {
    setObjects((prev) => {
      const updated = prev.map((o) =>
        o.id === objectId ? { ...o, origin: [...origin] as Vec3 } : o
      );
      const target = updated.find((o) => o.id === objectId);
      return target && isCurveSkinObject(target)
        ? syncCurveSkinBoundMeshes(updated, objectId)
        : updated;
    });
  }, []);

  const handleCommitObjectOrigin = useCallback(
    (objectId: string, origin: Vec3) => {
      const target = objects.find((o) => o.id === objectId);
      let next = objects.map((o) =>
        o.id === objectId ? { ...o, origin: [...origin] as Vec3 } : o
      );
      if (target && isCurveSkinObject(target)) {
        next = syncCurveSkinBoundMeshes(next, objectId);
      }
      pushHistory(next);
    },
    [objects, pushHistory]
  );

  const handleCenterTransformPoint = useCallback(() => {
    if (!activeObject) return;
    const centered = computeMeshOrigin(activeObject.mesh);
    const next = objects.map((o) =>
      o.id === activeObject.id ? { ...o, origin: [...centered] as Vec3 } : o
    );
    pushHistory(next);
    showToast('Transform Point dikembalikan ke tengah mesh');
  }, [activeObject, objects, pushHistory, showToast]);

  const handleLiveMirrorOffset = useCallback(
    (objectId: string, offset: [number, number, number]) => {
      setObjects((prev) =>
        prev.map((o) =>
          o.id === objectId
            ? {
                ...o,
                mirror: {
                  ...o.mirror,
                  offsetX: offset[0],
                  offsetY: offset[1],
                  offsetZ: offset[2],
                },
              }
            : o
        )
      );
    },
    []
  );

  const handleCommitMirrorOffset = useCallback(
    (
      objectId: string,
      _beforeMirror: MirrorConfig,
      afterOffset: [number, number, number]
    ) => {
      const next = objects.map((o) =>
        o.id === objectId
          ? {
              ...o,
              mirror: {
                ...o.mirror,
                offsetX: afterOffset[0],
                offsetY: afterOffset[1],
                offsetZ: afterOffset[2],
              },
            }
          : o
      );
      pushHistory(next);
    },
    [objects, pushHistory]
  );

  const handleApplyMirror = useCallback(() => {
    if (!activeObject) return;
    const baked = applyMirrorModifier(
      activeObject.mesh,
      activeObject.mirror,
      getObjectOrigin(activeObject)
    );
    setEditMirrorPlane(false);
    const next = objects.map((o) =>
      o.id === activeObject.id
        ? {
            ...o,
            mesh: baked,
            mirror: {
              ...o.mirror,
              enabled: false,
              offsetX: 0,
              offsetY: 0,
              offsetZ: 0,
              localRotation: undefined,
              localScale: undefined,
            },
          }
        : o
    );
    pushHistory(next);
    setSelectedVerts([]);
    setSelectedEdges([]);
    setSelectedFaces([]);
    showToast('Mirror Modifier diterapkan permanen');
  }, [activeObject, objects, pushHistory, showToast]);

  // Subdivide Modifier
  const handleUpdateSubdivide = useCallback(
    (patch: Partial<SubdivideModifierConfig>) => {
      if (!activeObject) return;
      const curr = getSubdivideConfig(activeObject);
      const next = objects.map((o) =>
        o.id === activeObject.id ? { ...o, subdivide: { ...curr, ...patch } } : o
      );
      pushHistory(next);
    },
    [activeObject, objects, pushHistory]
  );

  const handleUpdateSubdivideLive = useCallback(
    (patch: Partial<SubdivideModifierConfig>) => {
      if (!activeObject) return;
      setObjects((prev) =>
        prev.map((o) => {
          if (o.id !== activeObject.id) return o;
          const curr = getSubdivideConfig(o);
          return { ...o, subdivide: { ...curr, ...patch } };
        })
      );
    },
    [activeObject]
  );

  const handleApplySubdivide = useCallback(() => {
    if (!activeObject) return;
    const subCfg = getSubdivideConfig(activeObject);
    if (!subCfg.enabled) return;
    const baked = applySubdivideModifier(activeObject.mesh, subCfg);
    const next = objects.map((o) =>
      o.id === activeObject.id
        ? {
            ...o,
            mesh: baked,
            subdivide: { ...subCfg, enabled: false },
          }
        : o
    );
    pushHistory(next);
    setSelectedVerts([]);
    setSelectedEdges([]);
    setSelectedFaces([]);
    showToast('Subdivide Modifier diterapkan permanen');
  }, [activeObject, objects, pushHistory, showToast]);

  // Smooth Modifier
  const handleUpdateSmoothMod = useCallback(
    (patch: Partial<SmoothModifierConfig>) => {
      if (!activeObject) return;
      const curr = getSmoothModifierConfig(activeObject);
      const next = objects.map((o) =>
        o.id === activeObject.id ? { ...o, smoothMod: { ...curr, ...patch } } : o
      );
      pushHistory(next);
    },
    [activeObject, objects, pushHistory]
  );

  const handleUpdateSmoothModLive = useCallback(
    (patch: Partial<SmoothModifierConfig>) => {
      if (!activeObject) return;
      setObjects((prev) =>
        prev.map((o) => {
          if (o.id !== activeObject.id) return o;
          const curr = getSmoothModifierConfig(o);
          return { ...o, smoothMod: { ...curr, ...patch } };
        })
      );
    },
    [activeObject]
  );

  const handleApplySmoothMod = useCallback(() => {
    if (!activeObject) return;
    const subCfg = getSubdivideConfig(activeObject);
    const smoothCfg = getSmoothModifierConfig(activeObject);
    if (!smoothCfg.enabled) return;
    const baseInput = subCfg.enabled
      ? applySubdivideModifier(activeObject.mesh, subCfg)
      : activeObject.mesh;
    const baked = applySmoothModifier(baseInput, smoothCfg);
    const next = objects.map((o) =>
      o.id === activeObject.id
        ? {
            ...o,
            mesh: baked,
            subdivide: subCfg.enabled ? { ...subCfg, enabled: false } : o.subdivide,
            smoothMod: { ...smoothCfg, enabled: false },
          }
        : o
    );
    pushHistory(next);
    setSelectedVerts([]);
    setSelectedEdges([]);
    setSelectedFaces([]);
    showToast('Smooth Modifier diterapkan permanen');
  }, [activeObject, objects, pushHistory, showToast]);

  // Laplacian Smooth Modifier
  const handleUpdateLaplacianSmooth = useCallback(
    (patch: Partial<LaplacianSmoothModifierConfig>) => {
      if (!activeObject) return;
      const curr = getLaplacianSmoothConfig(activeObject);
      const next = objects.map((o) =>
        o.id === activeObject.id
          ? { ...o, laplacianSmooth: { ...curr, ...patch } }
          : o
      );
      pushHistory(next);
    },
    [activeObject, objects, pushHistory]
  );

  const handleUpdateLaplacianSmoothLive = useCallback(
    (patch: Partial<LaplacianSmoothModifierConfig>) => {
      if (!activeObject) return;
      setObjects((prev) =>
        prev.map((o) => {
          if (o.id !== activeObject.id) return o;
          const curr = getLaplacianSmoothConfig(o);
          return { ...o, laplacianSmooth: { ...curr, ...patch } };
        })
      );
    },
    [activeObject]
  );

  const handleApplyLaplacianSmooth = useCallback(() => {
    if (!activeObject) return;
    const subCfg = getSubdivideConfig(activeObject);
    const smoothCfg = getSmoothModifierConfig(activeObject);
    const lapCfg = getLaplacianSmoothConfig(activeObject);
    if (!lapCfg.enabled) return;
    let baseInput = subCfg.enabled
      ? applySubdivideModifier(activeObject.mesh, subCfg)
      : activeObject.mesh;
    if (smoothCfg.enabled) {
      baseInput = applySmoothModifier(baseInput, smoothCfg);
    }
    const baked = applyLaplacianSmoothModifier(baseInput, lapCfg);
    const next = objects.map((o) =>
      o.id === activeObject.id
        ? {
            ...o,
            mesh: baked,
            subdivide: subCfg.enabled ? { ...subCfg, enabled: false } : o.subdivide,
            smoothMod: smoothCfg.enabled ? { ...smoothCfg, enabled: false } : o.smoothMod,
            laplacianSmooth: { ...lapCfg, enabled: false },
          }
        : o
    );
    pushHistory(next);
    setSelectedVerts([]);
    setSelectedEdges([]);
    setSelectedFaces([]);
    showToast('Laplacian Smooth Modifier diterapkan permanen');
  }, [activeObject, objects, pushHistory, showToast]);

  // Shrinkwrap Modifier
  const handleUpdateShrinkwrap = useCallback(
    (patch: Partial<ShrinkwrapModifierConfig>) => {
      if (!activeObject) return;
      const curr = getShrinkwrapConfig(activeObject);
      const next = objects.map((o) =>
        o.id === activeObject.id ? { ...o, shrinkwrap: { ...curr, ...patch } } : o
      );
      pushHistory(next);
    },
    [activeObject, objects, pushHistory]
  );

  const handleUpdateShrinkwrapLive = useCallback(
    (patch: Partial<ShrinkwrapModifierConfig>) => {
      if (!activeObject) return;
      setObjects((prev) =>
        prev.map((o) => {
          if (o.id !== activeObject.id) return o;
          const curr = getShrinkwrapConfig(o);
          return { ...o, shrinkwrap: { ...curr, ...patch } };
        })
      );
    },
    [activeObject]
  );

  const handleApplyShrinkwrap = useCallback(() => {
    if (!activeObject) return;
    const shrinkCfg = getShrinkwrapConfig(activeObject);
    if (!shrinkCfg.enabled || !shrinkCfg.targetObjectId) return;
    const targetObj = objects.find((o) => o.id === shrinkCfg.targetObjectId);
    if (!targetObj || targetObj.id === activeObject.id) return;

    const targetEval = evaluateObjectModifiers(targetObj, objects);
    const baked = applyShrinkwrapModifier(
      activeObject.mesh,
      targetEval.mesh,
      shrinkCfg
    );
    const next = objects.map((o) =>
      o.id === activeObject.id
        ? {
            ...o,
            mesh: baked,
            shrinkwrap: { ...shrinkCfg, enabled: false },
          }
        : o
    );
    pushHistory(next);
    showToast('Shrinkwrap Modifier diterapkan permanen');
  }, [activeObject, objects, pushHistory, showToast]);

  // Displace Modifier
  const handleUpdateDisplace = useCallback((patch: Partial<DisplaceModifierConfig>) => {
    if (!activeObject) return;
    const curr = getDisplaceConfig(activeObject);
    pushHistory(objects.map((o) => o.id === activeObject.id ? { ...o, displace: { ...curr, ...patch } } : o));
  }, [activeObject, objects, pushHistory]);

  const handleUpdateDisplaceLive = useCallback((patch: Partial<DisplaceModifierConfig>) => {
    if (!activeObject) return;
    setObjects((prev) => prev.map((o) => o.id === activeObject.id
      ? { ...o, displace: { ...getDisplaceConfig(o), ...patch } }
      : o));
  }, [activeObject]);

  const handleApplyDisplace = useCallback(() => {
    if (!activeObject) return;
    const config = getDisplaceConfig(activeObject);
    if (!config.enabled) return;
    const source = {
      ...activeObject,
      displace: { ...config, enabled: false },
      armature: activeObject.armature ? { ...activeObject.armature, enabled: false } : undefined,
    };
    const base = evaluateObjectModifiers(source, objects, undefined, armatures).mesh;
    const baked = applyDisplaceModifier(base, config);
    pushHistory(objects.map((o) => o.id === activeObject.id ? {
      ...o,
      mesh: baked,
      mirror: { ...o.mirror, enabled: false, offsetX: 0, offsetY: 0, offsetZ: 0 },
      // Upstream geometry is now baked into the source mesh; prevent a second evaluation.
      geometryNodesMod: { ...getGeometryNodesModifierConfig(o), enabled: false },
      geometryNodeBlockId: undefined,
      geometryOutputRole: undefined,
      subdivide: { ...getSubdivideConfig(o), enabled: false },
      smoothMod: { ...getSmoothModifierConfig(o), enabled: false },
      shrinkwrap: { ...getShrinkwrapConfig(o), enabled: false },
      displace: { ...config, enabled: false },
    } : o));
    setSelectedVerts([]); setSelectedEdges([]); setSelectedFaces([]);
    showToast('Displace Modifier diterapkan permanen (modifier sebelumnya ikut dibake)');
  }, [activeObject, objects, armatures, pushHistory, showToast]);

  const handleApplyAllModifiers = useCallback(() => {
    if (!activeObject) return;
    setSceneAnimPlaying(false);
    const evaluated = evaluateObjectModifiers(activeObject, objects, undefined, armatures).mesh;
    setEditMirrorPlane(false);
    const next = objects.map((o) =>
      o.id === activeObject.id
        ? {
            ...o,
            mesh: evaluated,
            mirror: {
              ...o.mirror,
              enabled: false,
              offsetX: 0,
              offsetY: 0,
              offsetZ: 0,
            },
            subdivide: { ...getSubdivideConfig(o), enabled: false },
            smoothMod: { ...getSmoothModifierConfig(o), enabled: false },
            laplacianSmooth: { ...getLaplacianSmoothConfig(o), enabled: false },
            shrinkwrap: { ...getShrinkwrapConfig(o), enabled: false },
            displace: { ...getDisplaceConfig(o), enabled: false },
            armature: o.armature ? { ...o.armature, enabled: false } : undefined,
            ...(o.geometryNodes?.length || o.geometryNodesMod
              ? {
                  geometryNodesMod: {
                    ...getGeometryNodesModifierConfig(o),
                    enabled: false,
                  },
                  geometryNodeBlockId: undefined,
                  geometryOutputRole: undefined,
                }
              : {}),
          }
        : o
    );
    pushHistory(next);
    setSelectedVerts([]);
    setSelectedEdges([]);
    setSelectedFaces([]);
    showToast('Semua modifier diterapkan permanen');
  }, [activeObject, objects, armatures, pushHistory, showToast]);

  // Reference Images
  const handleImportReferenceFile = useCallback(
    (file: File, plane: ReferencePlaneType) => {
      const reader = new FileReader();
      reader.onload = () => {
        const dataUrl = String(reader.result || '');
        if (!dataUrl) return;
        const img = new Image();
        img.onload = () => {
          const aspect = img.width > 0 && img.height > 0 ? img.width / img.height : 1;
          const newRef: ReferenceImage = {
            id: `ref-${Date.now().toString(36)}`,
            name: file.name,
            dataUrl,
            plane,
            displayMode: 'plane',
            view: plane === 'side' ? 'right' : plane,
            overlayLayer: 'behind',
            opacity: 0.65,
            scale: 2.6,
            offsetX: 0,
            offsetY: 1.3,
            offsetZ: plane === 'front' ? -1.4 : 0,
            flipX: false,
            visible: true,
            locked: false,
            aspect,
          };
          setReferenceImages((prev) => [...prev, newRef]);
          showToast(`Referensi "${file.name}" dimuat di bidang ${plane}`);
        };
        img.src = dataUrl;
      };
      reader.readAsDataURL(file);
    },
    [showToast]
  );

  const handleAddSampleBlueprint = useCallback(() => {
    const { dataUrl, aspect } = generateSampleBlueprintDataUrl();
    if (!dataUrl) return;
    const newRef: ReferenceImage = {
      id: `ref-${Date.now().toString(36)}`,
      name: 'Blueprint_Symmetry.png',
      dataUrl,
      plane: 'front',
      displayMode: 'plane',
      view: 'front',
      overlayLayer: 'behind',
      opacity: 0.7,
      scale: 2.8,
      offsetX: 0,
      offsetY: 1.4,
      offsetZ: -1.4,
      flipX: false,
      visible: true,
      locked: false,
      aspect,
    };
    setReferenceImages((prev) => [...prev, newRef]);
    showToast('Contoh blueprint referensi ditambahkan');
  }, [showToast]);

  const handleUpdateReference = useCallback(
    (id: string, patch: Partial<ReferenceImage>) => {
      setReferenceImages((prev) =>
        prev.map((r) => (r.id === id ? { ...r, ...patch } : r))
      );
    },
    []
  );

  const handleRemoveReference = useCallback((id: string) => {
    setReferenceImages((prev) => prev.filter((r) => r.id !== id));
  }, []);

  // Scene & Export
  const handleUpdateObject = useCallback(
    (id: string, patch: Partial<SceneObject>) => {
      const target = objects.find((o) => o.id === id);
      let next = objects.map((o) => (o.id === id ? { ...o, ...patch } : o));
      if (
        target &&
        isCurveSkinObject(target) &&
        (patch.origin !== undefined || patch.rotation !== undefined || patch.scale !== undefined)
      ) {
        next = syncCurveSkinBoundMeshes(next, id);
      }
      pushHistory(next);
      if (target && isEmptyObject(target) && target.ikLink && patch.origin) {
        const { armatureId, ikId, role } = target.ikLink;
        const pos = [...patch.origin] as Vec3;
        const nextArms = armaturesRef.current.map((arm) =>
          arm.id !== armatureId
            ? arm
            : {
                ...arm,
                ikChains: arm.ikChains.map((ik) =>
                  ik.id !== ikId
                    ? ik
                    : role === 'target'
                    ? { ...ik, targetPos: pos }
                    : { ...ik, polePos: pos }
                ),
              }
        );
        setArmatures(nextArms);
        const touched = nextArms.find((a) => a.id === armatureId);
        if (touched) setConstraints((prev) => upsertIKConstraintsForArmature(prev, touched));
      }
    },
    [objects, pushHistory]
  );

  const handleDeleteObject = useCallback(
    (id: string) => {
      const target = objects.find((o) => o.id === id);
      if (target && isInternalObject(target)) {
        showToast(`"${target.name}" adalah objek internal (dikelola oleh induknya)`);
        return;
      }
      const fallbackParentId = target?.parentId;
      const next = objects
        .filter((o) => o.id !== id)
        .map((o) => {
          let updated = o;
          if (updated.parentId === id) {
            updated = {
              ...updated,
              parentId:
                fallbackParentId && fallbackParentId !== updated.id
                  ? fallbackParentId
                  : undefined,
            };
          }
          const sw = getShrinkwrapConfig(updated);
          if (sw.targetObjectId === id) {
            updated = { ...updated, shrinkwrap: { ...sw, targetObjectId: null } };
          }
          return updated;
        });
      pushHistory(next);
      if (target && isEmptyObject(target) && target.ikLink) {
        const { armatureId, ikId, role } = target.ikLink;
        setArmatures((prev) =>
          prev.map((arm) =>
            arm.id !== armatureId
              ? arm
              : {
                  ...arm,
                  ikChains: arm.ikChains.map((ik) =>
                    ik.id !== ikId
                      ? ik
                      : role === 'target'
                      ? { ...ik, targetObjectId: null }
                      : { ...ik, poleObjectId: null, polePos: null }
                  ),
                }
          )
        );
      }
      setConstraints((prev) =>
        prev
          .filter((c) => !(c.ownerKind === 'object' && c.ownerId === id))
          .map((c) => (c.targetObjectId === id ? { ...c, targetObjectId: null } : c))
      );
      if (activeObjectId === id) {
        setActiveObjectId(next[0]?.id ?? '');
        setSelectedVerts([]);
        setSelectedEdges([]);
        setSelectedFaces([]);
      }
      if (target) {
        showToast(next.length === 0 ? `"${target.name}" dihapus (scene kosong)` : `"${target.name}" dihapus`);
      }
    },
    [objects, activeObjectId, pushHistory, showToast]
  );

  const handleFlipActiveObject = useCallback(
    (axis: 'x' | 'y' | 'z', mode: 'flip' | 'mirrorCopy') => {
      if (!activeObject) return;
      const axisIdx: 0 | 1 | 2 = axis === 'x' ? 0 : axis === 'y' ? 1 : 2;
      const pivot = getObjectOrigin(activeObject);
      const localQuat = activeObject.mirror.localRotation;
      const flippedMesh = flipMeshAcrossAxis(activeObject.mesh, axisIdx, pivot, localQuat);
      const nextMirror: MirrorConfig = cloneMirrorConfig({
        ...activeObject.mirror,
        offsetX: axis === 'x' ? -(activeObject.mirror.offsetX ?? 0) : activeObject.mirror.offsetX,
        offsetY: axis === 'y' ? -(activeObject.mirror.offsetY ?? 0) : activeObject.mirror.offsetY,
        offsetZ: axis === 'z' ? -(activeObject.mirror.offsetZ ?? 0) : activeObject.mirror.offsetZ,
      });

      if (mode === 'flip') {
        const next = objects.map((o) =>
          o.id === activeObject.id
            ? { ...o, mesh: flippedMesh, mirror: o.mirror.enabled ? nextMirror : o.mirror }
            : o
        );
        pushHistory(next);
        showToast(`"${activeObject.name}" di-flip pada sumbu ${axis.toUpperCase()}`);
        return;
      }

      const newId = createUniqueId('obj');
      const copy = cloneSceneObject(activeObject, {
        id: newId,
        name: `${activeObject.name} (Mirror ${axis.toUpperCase()})`,
        mesh: flippedMesh,
        origin: pivot,
        mirror: activeObject.mirror.enabled ? nextMirror : activeObject.mirror,
        deepCloneGraphs: true,
      });
      pushHistory([...objects, copy]);
      setActiveObjectId(newId);
      setSelectedVerts([]);
      setSelectedEdges([]);
      setSelectedFaces([]);
      showToast(`Salinan cermin ${axis.toUpperCase()} dibuat`);
    },
    [activeObject, objects, pushHistory, showToast]
  );

  const handleDuplicateActiveObject = useCallback(() => {
    if (!activeObject) return;
    const newId = createUniqueId('obj');
    const copy = cloneSceneObject(activeObject, {
      id: newId,
      name: `${activeObject.name} Copy`,
      offset: [0.35, 0, 0],
      deepCloneGraphs: true,
    });
    pushHistory([...objects, copy]);
    setActiveObjectId(newId);
    setSelectedVerts([]);
    setSelectedEdges([]);
    setSelectedFaces([]);
    setSelectionMode('object');
    setTransformMode('translate');
    showToast(`"${activeObject.name}" diduplikasi`);
  }, [activeObject, objects, pushHistory, showToast]);

  const handleDuplicateComponents = useCallback(
    (kind: 'face' | 'edge' | 'vertex') => {
      if (!activeObject) return;
      if (kind === 'face') {
        if (selectedFaces.length === 0) {
          showToast('Pilih face terlebih dahulu untuk diduplikasi');
          return;
        }
        const res = duplicateFacesInMesh(activeObject.mesh, selectedFaces, [0, 0, 0]);
        const next = objects.map((o) =>
          o.id === activeObject.id ? { ...o, mesh: res.mesh } : o
        );
        pushHistory(next);
        setSelectionMode('face');
        setSelectedVerts([]);
        setSelectedEdges([]);
        setSelectedFaces(res.newFaceIds);
        setTransformMode('translate');
        showToast(`${res.newFaceIds.length} face diduplikasi — siap digeser`);
        return;
      }

      if (kind === 'edge') {
        if (selectedEdges.length === 0) {
          showToast('Pilih edge terlebih dahulu untuk diduplikasi');
          return;
        }
        const res = duplicateEdgesInMesh(activeObject.mesh, selectedEdges, [0, 0, 0]);
        const next = objects.map((o) =>
          o.id === activeObject.id ? { ...o, mesh: res.mesh } : o
        );
        pushHistory(next);
        if (res.newFaceIds.length > 0) {
          setSelectionMode('edge');
          setSelectedVerts([]);
          setSelectedFaces([]);
          setSelectedEdges(res.newEdgeKeys);
          showToast(`${selectedEdges.length} edge & ${res.newFaceIds.length} face diduplikasi`);
        } else {
          setSelectionMode('vertex');
          setSelectedEdges([]);
          setSelectedFaces([]);
          setSelectedVerts(res.newVertIds);
          showToast(`${res.newVertIds.length} vertex dari edge diduplikasi — siap digeser`);
        }
        setTransformMode('translate');
        return;
      }

      if (selectedVerts.length === 0) {
        showToast('Pilih vertex terlebih dahulu untuk diduplikasi');
        return;
      }
      const res = duplicateVerticesInMesh(activeObject.mesh, selectedVerts, [0, 0, 0]);
      const next = objects.map((o) =>
        o.id === activeObject.id ? { ...o, mesh: res.mesh } : o
      );
      pushHistory(next);
      setSelectionMode('vertex');
      setSelectedEdges([]);
      setSelectedFaces([]);
      setSelectedVerts(res.newVertIds);
      setTransformMode('translate');
      showToast(`${res.newVertIds.length} vertex diduplikasi — siap digeser`);
    },
    [activeObject, objects, pushHistory, selectedEdges, selectedFaces, selectedVerts, showToast]
  );

  const handleSelectGroup = useCallback(
    (groupId: string) => {
      const targetGroup = objectGroups.find((g) => g.id === groupId);
      if (!targetGroup) return;
      const memberObjs = objects.filter((o) => o.groupId === groupId);
      const memberArms = armatures.filter((a) => a.groupId === groupId);
      setSelectedGroupId(groupId);
      setSelectedObjectIds(memberObjs.map((o) => o.id));
      setActiveObjectId(memberObjs[0]?.id ?? '');
      if (memberArms[0]) {
        setActiveArmatureId(memberArms[0].id);
      }
      setRigSelection(null);
      if (selectionMode === 'bone' || selectionMode === 'vertex' || selectionMode === 'edge' || selectionMode === 'face') {
        setSelectionMode('object');
      }
      setTransformMode((current) =>
        current === 'extrude' || current === 'smear' ? 'translate' : current
      );
      setSelectedVerts([]);
      setSelectedEdges([]);
      setSelectedFaces([]);
    },
    [objectGroups, objects, armatures, selectionMode]
  );

  const handleSelectObject = useCallback(
    (id: string, options?: { multi?: boolean; fromOutliner?: boolean }) => {
      const targetObj = objects.find((o) => o.id === id);
      if (!targetObj) return;

      // Internal objects (Godot-style children) are never selectable via generic viewport picking.
      // Only explicit Scene-tree selection allows their owning system to handle them.
      if (isInternalObject(targetObj)) {
        if (!options?.fromOutliner) return;
        const ownerCurveSkin = isInternalCurveSkinChild(targetObj, objects);
        if (!ownerCurveSkin) {
          showToast(`"${targetObj.name}" adalah objek internal`);
          return;
        }
        setSelectedGroupId(null);
        setSelectedObjectIds([id]);
        setActiveObjectId(id);
        setRigSelection(null);
        setCurveSkinEditMode(false);
        setCurveDrawMode(false);
        setCurveEditMode(false);
        setSelectionMode('object');
        setSelectedVerts([]);
        setSelectedEdges([]);
        setSelectedFaces([]);
        setTransformMode('select');
        return;
      }

      // While actively editing a curveSkin, do not exit edit mode from generic viewport selection.
      if (curveSkinEditMode && !options?.fromOutliner) {
        return;
      }

      // In Object Mode, selecting any member of a group MUST select the whole group.
      if (selectionMode === 'object' && targetObj.groupId && objectGroups.some((g) => g.id === targetObj.groupId)) {
        handleSelectGroup(targetObj.groupId);
        return;
      }

      // In Group Mode, only allow selecting members inside the currently selected group.
      if (selectionMode === 'group' && selectedGroupId && targetObj.groupId !== selectedGroupId) {
        return;
      }

      if (selectionMode !== 'group') {
        setSelectedGroupId(null);
      }

      const isMulti = Boolean(options?.multi || multiSelect);
      if (isMulti && selectedObjectIds.length > 0 && selectionMode !== 'group') {
        setSelectedObjectIds((prev) => {
          const valid = prev.filter((x) => objects.some((o) => o.id === x));
          const existsIdx = valid.indexOf(id);
          if (existsIdx >= 0) {
            if (valid.length <= 1) return valid;
            const next = valid.filter((x) => x !== id);
            if (existsIdx === 0) {
              setActiveObjectId(next[0] ?? '');
            }
            return next;
          }
          const next = [...valid, id];
          // Keep the first selected object as activeObjectId (#1 Parent)
          setActiveObjectId(next[0]);
          return next;
        });
      } else {
        setSelectedObjectIds([id]);
        setActiveObjectId(id);
      }
      setRigSelection(null);
      if (selectionMode === 'bone' || (isEmptyObject(targetObj) && selectionMode !== 'group')) {
        setSelectionMode('object');
        setTransformMode((current) =>
          current === 'extrude' || current === 'smear' ? 'translate' : current
        );
      }
      setSelectedVerts([]);
      setSelectedEdges([]);
      setSelectedFaces([]);
      if (pendingTransformMode && selectionToolMode !== 'cursor') {
        setTransformMode(pendingTransformMode);
        setPendingTransformMode(null);
      }
    },
    [
      objects,
      objectGroups,
      selectedGroupId,
      multiSelect,
      selectedObjectIds.length,
      selectionMode,
      pendingTransformMode,
      selectionToolMode,
      curveSkinEditMode,
      handleSelectGroup,
      showToast,
    ]
  );

  const handleDeselectObject = useCallback(() => {
    if (curveSkinEditMode) return;
    setActiveObjectId('');
    setSelectedObjectIds([]);
    if (selectionMode === 'object') {
      setSelectedGroupId(null);
      setRigSelection(null);
    } else if (selectionMode === 'group') {
      setRigSelection(null);
    }
    setSelectedVerts([]);
    setSelectedEdges([]);
    setSelectedFaces([]);
    if (
      selectionToolMode === 'cursor' &&
      (transformMode === 'translate' || transformMode === 'rotate' || transformMode === 'scale')
    ) {
      setPendingTransformMode(transformMode);
      setTransformMode('select');
    }
  }, [curveSkinEditMode, selectionMode, selectionToolMode, transformMode]);

  const handleSetObjectParent = useCallback(
    (childId: string, parentId: string | undefined) => {
      if (wouldCreateObjectCycle(objects, childId, parentId)) {
        showToast('Tidak bisa menjadikan child sebagai parent (mencegah loop)');
        return;
      }
      const next = objects.map((o) =>
        o.id === childId
          ? {
              ...o,
              parentId,
              ...(parentId ? { parentArmatureId: undefined, parentBoneId: undefined } : {}),
            }
          : o
      );
      pushHistory(next);
    },
    [objects, pushHistory, showToast]
  );

  const handleMakeSelectedChildren = useCallback(() => {
    if (selectedObjectIds.length < 2) {
      showToast('Pilih minimal 2 objek terlebih dahulu');
      return;
    }
    const parentId = selectedObjectIds[0];
    const parentObj = objects.find((o) => o.id === parentId);
    if (!parentObj) return;
    const childIds = new Set(selectedObjectIds.slice(1));
    let skipped = 0;
    let applied = 0;
    const next = objects.map((o) => {
      if (!childIds.has(o.id)) return o;
      if (wouldCreateObjectCycle(objects, o.id, parentId)) {
        skipped += 1;
        return o;
      }
      applied += 1;
      return {
        ...o,
        parentId,
        parentArmatureId: undefined,
        parentBoneId: undefined,
      };
    });
    if (applied === 0) {
      showToast('Tidak bisa menjadikan anak (mencegah loop parent-child)');
      return;
    }
    pushHistory(next);
    showToast(
      skipped > 0
        ? `${applied} objek menjadi anak "${parentObj.name}" (${skipped} dilewati)`
        : `${applied} objek dijadikan anak "${parentObj.name}"`
    );
  }, [selectedObjectIds, objects, pushHistory, showToast]);

  const handleClearSelectedParent = useCallback(() => {
    const targetIds = new Set(
      selectedObjectIds.length > 0
        ? selectedObjectIds
        : activeObjectId
          ? [activeObjectId]
          : []
    );
    if (targetIds.size === 0) return;
    let cleared = 0;
    const next = objects.map((o) => {
      if (!targetIds.has(o.id)) return o;
      if (!o.parentId && !o.parentArmatureId && !o.parentBoneId) return o;
      cleared += 1;
      return {
        ...o,
        parentId: undefined,
        parentArmatureId: undefined,
        parentBoneId: undefined,
      };
    });
    if (cleared === 0) return;
    pushHistory(next);
    showToast(`Parent dilepas dari ${cleared} objek`);
  }, [selectedObjectIds, activeObjectId, objects, pushHistory, showToast]);

  const handleMoveObjectToCollection = useCallback(
    (objectId: string, collectionId: string | undefined) => {
      const next = objects.map((o) =>
        o.id === objectId
          ? setObjectCollections(o, collectionId ? [collectionId] : [])
          : o
      );
      pushHistory(next);
    },
    [objects, pushHistory]
  );

  const handleToggleObjectCollection = useCallback(
    (objectId: string, collectionId: string) => {
      const next = objects.map((o) =>
        o.id === objectId ? toggleObjectCollection(o, collectionId) : o
      );
      pushHistory(next);
    },
    [objects, pushHistory]
  );

  const handleToggleObjectMultiCollection = useCallback(
    (objectId: string) => {
      const target = objects.find((o) => o.id === objectId);
      if (!target) return;
      const nextEnabled = !target.allowMultiCollection;
      const next = objects.map((o) => {
        if (o.id !== objectId) return o;
        if (nextEnabled) {
          const synced = setObjectCollections(o, getObjectCollectionIds(o));
          return { ...synced, allowMultiCollection: true };
        }
        const primaryOnly = getObjectCollectionIds(o).slice(0, 1);
        return { ...setObjectCollections(o, primaryOnly), allowMultiCollection: false };
      });
      pushHistory(next);
      showToast(
        nextEnabled
          ? `"${target.name}" di-mark Opt-In — buka ikon cabang untuk memilih banyak folder (checkbox)`
          : `"${target.name}" kembali ke 1 folder collection`
      );
    },
    [objects, pushHistory, showToast]
  );

  const handleCreateCollection = useCallback(
    (name: string, parentCollectionId?: string) => {
      const col: SceneCollection = {
        id: `col-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
        name,
        visible: true,
        collapsed: false,
        parentCollectionId: parentCollectionId || undefined,
      };
      const nextCols = [...collectionsRef.current, col];
      pushHistory(objectsRef.current, undefined, nextCols);
      showToast(`Collection "${name}" dibuat`);
    },
    [pushHistory, showToast]
  );

  const handleToggleCollectionVisibility = useCallback((collectionId: string) => {
    const nextCols = collectionsRef.current.map((c) =>
      c.id === collectionId ? { ...c, visible: !c.visible } : c
    );
    pushHistory(objectsRef.current, undefined, nextCols);
  }, [pushHistory]);

  const handleToggleCollectionCollapsed = useCallback((collectionId: string) => {
    const nextCols = collectionsRef.current.map((c) =>
      c.id === collectionId ? { ...c, collapsed: !c.collapsed } : c
    );
    setCollections(nextCols);
    collectionsRef.current = nextCols;
  }, []);

  const handleDeleteCollection = useCallback(
    (collectionId: string) => {
      const target = collectionsRef.current.find((c) => c.id === collectionId);
      const nextCols = collectionsRef.current
        .filter((c) => c.id !== collectionId)
        .map((c) =>
          c.parentCollectionId === collectionId
            ? { ...c, parentCollectionId: target?.parentCollectionId }
            : c
        );
      const nextObjs = objectsRef.current.map((o) => {
        const currentIds = getObjectCollectionIds(o);
        if (!currentIds.includes(collectionId)) return o;
        return setObjectCollections(
          o,
          currentIds.filter((id) => id !== collectionId)
        );
      });
      const nextArms = armaturesRef.current.map((a) => {
        const currentIds = getArmatureCollectionIds(a);
        if (!currentIds.includes(collectionId)) return a;
        return setArmatureCollections(
          a,
          currentIds.filter((id) => id !== collectionId)
        );
      });
      setArmatures(nextArms);
      armaturesRef.current = nextArms;
      pushHistory(nextObjs, undefined, nextCols);
      if (target) showToast(`Collection "${target.name}" dihapus`);
    },
    [pushHistory, showToast]
  );

  const handleCreateObjectGroup = useCallback(
    (name: string) => {
      const grp: ObjectGroup = {
        id: `grp-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
        name,
        visible: true,
        collapsed: false,
        color: '#10b981',
      };
      const nextGrps = [...objectGroupsRef.current, grp];
      pushHistory(objectsRef.current, undefined, undefined, nextGrps);
      showToast(`Objek Group "${name}" dibuat`);
    },
    [pushHistory, showToast]
  );

  const handleToggleObjectGroupVisibility = useCallback((groupId: string) => {
    const nextGrps = objectGroupsRef.current.map((g) =>
      g.id === groupId ? { ...g, visible: !g.visible } : g
    );
    pushHistory(objectsRef.current, undefined, undefined, nextGrps);
  }, [pushHistory]);

  const handleToggleObjectGroupCollapsed = useCallback((groupId: string) => {
    const nextGrps = objectGroupsRef.current.map((g) =>
      g.id === groupId ? { ...g, collapsed: !g.collapsed } : g
    );
    setObjectGroups(nextGrps);
    objectGroupsRef.current = nextGrps;
  }, []);

  const handleDeleteObjectGroup = useCallback(
    (groupId: string) => {
      const target = objectGroupsRef.current.find((g) => g.id === groupId);
      const nextGrps = objectGroupsRef.current.filter((g) => g.id !== groupId);
      const nextObjs = objectsRef.current.map((o) =>
        o.groupId === groupId ? { ...o, groupId: undefined } : o
      );
      const nextArms = armaturesRef.current.map((a) =>
        a.groupId === groupId ? { ...a, groupId: undefined } : a
      );
      pushHistory(nextObjs, nextArms, undefined, nextGrps);
      if (selectedGroupId === groupId) {
        setSelectedGroupId(null);
        if (selectionMode === 'group') setSelectionMode('object');
      }
      if (target) showToast(`Objek Group "${target.name}" dihapus (objek tetap aman)`);
    },
    [pushHistory, selectedGroupId, selectionMode, showToast]
  );

  const handleAssignObjectToGroup = useCallback(
    (objectId: string, groupId: string | undefined) => {
      const nextObjs = objectsRef.current.map((o) =>
        o.id === objectId ? { ...o, groupId: groupId || undefined } : o
      );
      pushHistory(nextObjs);
    },
    [pushHistory]
  );

  const handleAssignArmatureToGroup = useCallback(
    (armatureId: string, groupId: string | undefined) => {
      const nextArms = armaturesRef.current.map((a) =>
        a.id === armatureId ? { ...a, groupId: groupId || undefined } : a
      );
      pushArmatureHistory(nextArms);
    },
    [pushArmatureHistory]
  );

  const handleToggleArmatureVisibility = useCallback((armatureId: string) => {
    setArmatures((prev) =>
      prev.map((a) => (a.id === armatureId ? { ...a, visible: !a.visible } : a))
    );
  }, []);

  const handleMoveArmatureToCollection = useCallback(
    (armatureId: string, collectionId: string | undefined) => {
      const nextArms = armaturesRef.current.map((a) =>
        a.id === armatureId ? setArmatureCollections(a, collectionId ? [collectionId] : []) : a
      );
      pushArmatureHistory(nextArms);
    },
    [pushArmatureHistory]
  );

  const handleToggleArmatureCollection = useCallback(
    (armatureId: string, collectionId: string) => {
      const nextArms = armaturesRef.current.map((a) =>
        a.id === armatureId ? toggleArmatureCollection(a, collectionId) : a
      );
      pushArmatureHistory(nextArms);
    },
    [pushArmatureHistory]
  );

  const handleToggleArmatureMultiCollection = useCallback(
    (armatureId: string) => {
      const nextArms = armaturesRef.current.map((a) =>
        a.id === armatureId ? { ...a, allowMultiCollection: !a.allowMultiCollection } : a
      );
      pushArmatureHistory(nextArms);
    },
    [pushArmatureHistory]
  );

  const handleSelectBoneFromTree = useCallback(
    (armatureId: string, boneId: string) => {
      setSceneAnimPlaying(false);
      setSelectedGroupId(null);
      setActiveObjectId('');
      setSelectedObjectIds([]);
      setActiveArmatureId(armatureId);
      setSelectionMode('bone');
      setRigSelection({ kind: 'bone', armatureId, boneId });
    },
    []
  );

  const handleAddEmpty = useCallback(() => {
    const emptyCount = objects.filter((o) => isEmptyObject(o)).length;
    const emptyObj = createEmptyObject({
      name: emptyCount === 0 ? 'Empty' : `Empty ${emptyCount + 1}`,
      origin: [0, 0.5, 0],
      emptyDisplay: 'axes',
      emptySize: 0.35,
      color: '#f59e0b',
    });
    pushHistory([...objects, emptyObj]);
    setActiveObjectId(emptyObj.id);
    setRigSelection(null);
    setSelectedVerts([]);
    setSelectedEdges([]);
    setSelectedFaces([]);
    setSelectionMode('object');
    setTransformMode('translate');
    setPendingTransformMode(null);
    setPaintSettings((prev) => (prev.enabled ? { ...prev, enabled: false } : prev));
    setActiveDrawer(null);
    showToast(`"${emptyObj.name}" ditambahkan`);
  }, [objects, pushHistory, showToast]);

  const handleAddCurvePreset = useCallback((preset: CurvePresetKind) => {
    const curveCount = objects.filter((o) => isCurveObject(o)).length;
    const presetLabel = preset.charAt(0).toUpperCase() + preset.slice(1);
    const curveData = createCurvePreset(preset);
    const curveObj = createCurveObject({
      name: curveCount === 0 ? `Curve ${presetLabel}` : `Curve ${presetLabel} ${curveCount + 1}`,
      origin: [0, 0.4, 0],
      curveData,
      color: '#38bdf8',
    });
    pushHistory([...objects, curveObj]);
    setActiveObjectId(curveObj.id);
    setRigSelection(null);
    setSelectedVerts([]);
    setSelectedEdges([]);
    setSelectedFaces([]);
    setSelectionMode('object');
    setTransformMode('translate');
    setCurveDrawMode(false);
    setCurveEditMode(true);
    setCurveToolSettings((prev) => ({
      ...prev,
      geometryEnabled: curveData.geometry.enabled,
      profile: curveData.geometry.profile,
      depth: curveData.geometry.depth,
      extrude: curveData.geometry.extrude,
      resolution: curveData.resolution ?? 10,
      cyclic: curveData.cyclic,
    }));
    setActiveDrawer(null);
    showToast(`"${curveObj.name}" ditambahkan`);
  }, [objects, pushHistory, showToast]);

  const handleStartDrawCurve = useCallback(() => {
    setDrawMode(false);
    setEditMirrorPlane(false);
    setPaintSettings((prev) => (prev.enabled ? { ...prev, enabled: false } : prev));
    setRigSelection(null);
    setCurveEditMode(false);
    setCurveDrawMode(true);
    setActiveDrawer(null);
    showToast('Tarik pada permukaan 3D untuk menggambar curve');
  }, [showToast]);

  const handleCommitCurveStroke = useCallback((worldPoints: CurvePoint[]) => {
    if (worldPoints.length < 2) return;
    let sx = 0, sy = 0, sz = 0;
    for (const p of worldPoints) {
      sx += p.pos[0];
      sy += p.pos[1];
      sz += p.pos[2];
    }
    const n = worldPoints.length;
    const origin: Vec3 = [sx / n, sy / n, sz / n];
    const localPoints: CurvePoint[] = worldPoints.map((p) => ({
      ...p,
      pos: [p.pos[0] - origin[0], p.pos[1] - origin[1], p.pos[2] - origin[2]],
    }));
    const curveData = createDefaultCurveData({
      type: 'catmull',
      points: localPoints,
      cyclic: curveToolSettings.cyclic,
      resolution: curveToolSettings.resolution ?? 10,
      surfaceOffset: curveToolSettings.surfaceOffset,
      geometry: {
        ...createDefaultCurveGeometry(),
        enabled: curveToolSettings.geometryEnabled,
        profile: curveToolSettings.profile,
        depth: curveToolSettings.depth,
        extrude:
          curveToolSettings.profile === 'plane'
            ? curveToolSettings.extrude ?? 0.12
            : curveToolSettings.profile === 'ribbon'
              ? curveToolSettings.depth * 2.2
              : curveToolSettings.depth * 1.4,
      },
    });
    const curveCount = objects.filter((o) => isCurveObject(o)).length;
    const curveObj = createCurveObject({
      name: curveCount === 0 ? 'Curve' : `Curve ${curveCount + 1}`,
      origin,
      curveData,
      color: '#38bdf8',
    });
    pushHistory([...objects, curveObj]);
    setActiveObjectId(curveObj.id);
    setSelectedVerts([]);
    setSelectedEdges([]);
    setSelectedFaces([]);
    setSelectionMode('object');
    showToast(`Curve dibuat (${localPoints.length} titik)`);
  }, [curveToolSettings, objects, pushHistory, showToast]);

  const handleUpdateCurveData = useCallback((nextData: CurveData) => {
    if (!activeObject || !isCurveObject(activeObject)) return;
    const origin = getObjectOrigin(activeObject);
    const nextMesh = translateMesh(generateCurveMesh(nextData), origin);
    pushHistory(objects.map((o) => o.id === activeObject.id
      ? { ...o, curveData: nextData, mesh: nextMesh }
      : o));
  }, [activeObject, objects, pushHistory]);

  const handleUpdateCurveDataLive = useCallback((nextData: CurveData) => {
    if (!activeObject || !isCurveObject(activeObject)) return;
    const origin = getObjectOrigin(activeObject);
    const nextMesh = translateMesh(generateCurveMesh(nextData), origin);
    setObjects((prev) => prev.map((o) => o.id === activeObject.id
      ? { ...o, curveData: nextData, mesh: nextMesh }
      : o));
  }, [activeObject]);

  const handleLiveMoveCurvePoint = useCallback((objectId: string, pointId: string, localPos: Vec3, localNormal?: Vec3) => {
    setObjects((prev) => {
      if (!curveDragBeforeRef.current) {
        curveDragBeforeRef.current = cloneSceneObjects(prev);
      }
      return prev.map((o) => {
        if (o.id !== objectId || !isCurveObject(o) || !o.curveData) return o;
        const nextPoints = o.curveData.points.map((pt) =>
          pt.id === pointId
            ? { ...pt, pos: localPos, ...(localNormal ? { normal: localNormal } : {}) }
            : pt
        );
        const nextData: CurveData = { ...o.curveData, points: nextPoints };
        const origin = getObjectOrigin(o);
        return {
          ...o,
          curveData: nextData,
          mesh: translateMesh(generateCurveMesh(nextData), origin),
        };
      });
    });
  }, []);

  const handleCommitCurvePointMove = useCallback(() => {
    if (curveDragBeforeRef.current) {
      curveDragBeforeRef.current = null;
      pushHistory(objects);
    }
  }, [objects, pushHistory]);

  const handleLiveMoveCurveHandle = useCallback(
    (objectId: string, pointId: string, which: 'in' | 'out', localHandlePos: Vec3, breakTangent = false) => {
      setObjects((prev) => {
        if (!curveDragBeforeRef.current) {
          curveDragBeforeRef.current = cloneSceneObjects(prev);
        }
        return prev.map((o) => {
          if (o.id !== objectId || !isCurveObject(o) || !o.curveData) return o;
          const nextData = moveBezierHandle(o.curveData, pointId, which, localHandlePos, breakTangent);
          const origin = getObjectOrigin(o);
          return {
            ...o,
            curveData: nextData,
            mesh: translateMesh(generateCurveMesh(nextData), origin),
          };
        });
      });
    },
    []
  );

  const handleLiveConvertCurvePointDrag = useCallback(
    (objectId: string, pointId: string, localHandleOutWorldPos: Vec3) => {
      setObjects((prev) => {
        if (!curveDragBeforeRef.current) {
          curveDragBeforeRef.current = cloneSceneObjects(prev);
        }
        return prev.map((o) => {
          if (o.id !== objectId || !isCurveObject(o) || !o.curveData) return o;
          const pt = o.curveData.points.find((p) => p.id === pointId);
          if (!pt) return o;
          const offset: Vec3 = [
            localHandleOutWorldPos[0] - pt.pos[0],
            localHandleOutWorldPos[1] - pt.pos[1],
            localHandleOutWorldPos[2] - pt.pos[2],
          ];
          const nextData = convertCurvePointWithHandles(o.curveData, pointId, offset);
          const origin = getObjectOrigin(o);
          return {
            ...o,
            curveData: nextData,
            mesh: translateMesh(generateCurveMesh(nextData), origin),
          };
        });
      });
    },
    []
  );

  const handleConvertCurvePoint = useCallback(
    (objectId: string, pointId: string) => {
      const target = objectsRef.current.find((o) => o.id === objectId);
      if (!target || !isCurveObject(target) || !target.curveData) return;
      const nextData = convertCurvePoint(target.curveData, pointId);
      const origin = getObjectOrigin(target);
      const nextMesh = translateMesh(generateCurveMesh(nextData), origin);
      const nextObjects = objectsRef.current.map((o) =>
        o.id === objectId ? { ...o, curveData: nextData, mesh: nextMesh } : o
      );
      pushHistory(nextObjects);
      const pt = nextData.points.find((p) => p.id === pointId);
      const isSharp = pt?.handleIn && pt.handleOut
        ? Math.hypot(pt.handleIn[0], pt.handleIn[1], pt.handleIn[2]) < 1e-4 &&
          Math.hypot(pt.handleOut[0], pt.handleOut[1], pt.handleOut[2]) < 1e-4
        : false;
      showToast(isSharp ? 'Titik diubah ke Sudut Tajam (Corner)' : 'Titik diubah ke Halus (Smooth)');
    },
    [pushHistory, showToast]
  );

  const handleAddCurvePoint = useCallback(
    (objectId: string, segmentIndex: number, t: number) => {
      const target = objectsRef.current.find((o) => o.id === objectId);
      if (!target || !isCurveObject(target) || !target.curveData) return;
      const { curve: nextData, newPointId } = insertCurvePointAtSegment(
        target.curveData,
        segmentIndex,
        t
      );
      if (!newPointId) return;
      const origin = getObjectOrigin(target);
      const nextMesh = translateMesh(generateCurveMesh(nextData), origin);
      const nextObjects = objectsRef.current.map((o) =>
        o.id === objectId ? { ...o, curveData: nextData, mesh: nextMesh } : o
      );
      pushHistory(nextObjects);
      showToast('Titik Bezier ditambahkan');
    },
    [pushHistory, showToast]
  );

  const handleDeleteCurvePoint = useCallback(
    (objectId: string, pointId: string) => {
      const target = objectsRef.current.find((o) => o.id === objectId);
      if (!target || !isCurveObject(target) || !target.curveData) return;
      const nextData = deleteCurvePointById(target.curveData, pointId);
      if (!nextData) {
        showToast('Curve minimal harus memiliki 2 titik');
        return;
      }
      const origin = getObjectOrigin(target);
      const nextMesh = translateMesh(generateCurveMesh(nextData), origin);
      const nextObjects = objectsRef.current.map((o) =>
        o.id === objectId ? { ...o, curveData: nextData, mesh: nextMesh } : o
      );
      pushHistory(nextObjects);
      showToast('Titik Bezier dihapus');
    },
    [pushHistory, showToast]
  );

  const handleConvertActiveCurveToBezier = useCallback(() => {
    if (!activeObject || !isCurveObject(activeObject) || !activeObject.curveData) return;
    const nextData = ensureExplicitBezierCurve(activeObject.curveData);
    const origin = getObjectOrigin(activeObject);
    const nextMesh = translateMesh(generateCurveMesh(nextData), origin);
    pushHistory(
      objects.map((o) =>
        o.id === activeObject.id ? { ...o, curveData: nextData, mesh: nextMesh } : o
      )
    );
    setBezierPenTool('edit');
    showToast(`"${activeObject.name}" diubah ke Bezier (handle aktif)`);
  }, [activeObject, objects, pushHistory, showToast]);

  const handleConvertCurveToMesh = useCallback(() => {
    if (!activeObject || !isCurveObject(activeObject)) return;
    pushHistory(objects.map((o) => o.id === activeObject.id
      ? { ...o, objectType: 'mesh' as const, curveData: undefined }
      : o));
    setCurveEditMode(false);
    setCurveDrawMode(false);
    showToast(`"${activeObject.name}" dikonversi ke Mesh`);
  }, [activeObject, objects, pushHistory, showToast]);

  const handleAddCurveSkin = useCallback(() => {
    const count = objects.filter((o) => isCurveSkinObject(o)).length;
    const obj = createCurveSkinObject({
      name: `curveSkin ${count + 1}`,
      origin: [0, 0.2, 0],
    });
    const firstSegId = obj.curveSkinData?.segments[0]?.id ?? null;
    pushHistory([...objects, obj]);
    setActiveObjectId(obj.id);
    setSelectedObjectIds([obj.id]);
    setSelectionMode('object');
    setCurveDrawMode(false);
    setCurveEditMode(false);
    setCurveSkinEditMode(true);
    setCurveSkinPenTool('select');
    setSelectedCurveSkinNodeId(null);
    setSelectedCurveSkinSegmentId(firstSegId);
    setActiveDrawer(null);
    showToast(`"${obj.name}" siap · pilih garis lalu ketuk Shelf Skin atau Draw cabang baru`);
  }, [objects, pushHistory, showToast]);

  const handleSelectCurveSkinNode = useCallback((objectId: string, nodeId: string | null) => {
    setActiveObjectId(objectId);
    setSelectedCurveSkinNodeId(nodeId);
    setSelectedCurveSkinSegmentId(null);
  }, []);

  const handleSelectCurveSkinSegment = useCallback((objectId: string, segId: string | null) => {
    setActiveObjectId(objectId);
    setSelectedCurveSkinSegmentId(segId);
    setSelectedCurveSkinNodeId(null);
  }, []);

  const handleCommitCurveSkinStroke = useCallback(
    (objectId: string, worldPoints: Array<{ pos: Vec3; normal?: Vec3 }>) => {
      if (worldPoints.length < 2) return;
      const target = objects.find((o) => o.id === objectId && isCurveSkinObject(o) && o.curveSkinData);
      if (!target || !target.curveSkinData) return;
      const localPoints = worldPoints.map((pt) => ({
        pos: worldToCurveLocal(pt.pos, target),
        normal: pt.normal,
      }));
      const res = appendStrokeToCurveSkin(target.curveSkinData, localPoints);
      if (res.addedSegmentIds.length === 0) return;
      pushHistory(
        objects.map((o) => (o.id === objectId ? { ...o, curveSkinData: res.data } : o))
      );
      setSelectedCurveSkinSegmentId(res.addedSegmentIds[res.addedSegmentIds.length - 1] ?? null);
      setSelectedCurveSkinNodeId(null);
      if (res.joinCount > 0) {
        showToast(`Cabang ditambahkan · terhubung di ${res.joinCount} titik silang`);
      } else {
        showToast('Garis Bezier ditambahkan ke curveSkin yang sama');
      }
    },
    [objects, pushHistory, showToast]
  );

  const handleLiveMoveCurveSkinNode = useCallback(
    (objectId: string, nodeId: string, localPos: Vec3) => {
      if (!curveSkinDragBeforeRef.current) {
        curveSkinDragBeforeRef.current = objects;
      }
      setObjects((prev) => {
        const updated = prev.map((o) => {
          if (o.id !== objectId || !isCurveSkinObject(o) || !o.curveSkinData) return o;
          return { ...o, curveSkinData: moveCurveSkinNode(o.curveSkinData, nodeId, localPos) };
        });
        return syncCurveSkinBoundMeshes(updated, objectId);
      });
    },
    [objects]
  );

  const handleLiveMoveCurveSkinHandle = useCallback(
    (objectId: string, segId: string, which: 'outA' | 'inB', localPos: Vec3, breakTangent?: boolean) => {
      if (!curveSkinDragBeforeRef.current) {
        curveSkinDragBeforeRef.current = objects;
      }
      setObjects((prev) => {
        const updated = prev.map((o) => {
          if (o.id !== objectId || !isCurveSkinObject(o) || !o.curveSkinData) return o;
          return {
            ...o,
            curveSkinData: moveCurveSkinHandle(o.curveSkinData, segId, which, localPos, breakTangent),
          };
        });
        return syncCurveSkinBoundMeshes(updated, objectId);
      });
    },
    [objects]
  );

  const handleCommitCurveSkinMove = useCallback(() => {
    if (curveSkinDragBeforeRef.current) {
      curveSkinDragBeforeRef.current = null;
      pushHistory(objectsRef.current);
    }
  }, [pushHistory]);

  const handleAddCurveSkinNode = useCallback(
    (objectId: string, segId: string, t: number) => {
      const target = objects.find((o) => o.id === objectId && isCurveSkinObject(o) && o.curveSkinData);
      if (!target || !target.curveSkinData) return;
      const splitRes = splitCurveSkinSegment(target.curveSkinData, segId, t);
      if (!splitRes) return;
      const updated = objects.map((o) =>
        o.id === objectId ? { ...o, curveSkinData: splitRes.data } : o
      );
      pushHistory(syncCurveSkinBoundMeshes(updated, objectId));
      setSelectedCurveSkinNodeId(splitRes.newNodeId);
      setSelectedCurveSkinSegmentId(null);
      showToast('Titik ditambahkan di garis stick');
    },
    [objects, pushHistory, showToast]
  );

  const handleDeleteCurveSkinNode = useCallback(
    (objectId: string, nodeId: string) => {
      const target = objects.find((o) => o.id === objectId && isCurveSkinObject(o) && o.curveSkinData);
      if (!target || !target.curveSkinData) return;
      const nextData = deleteCurveSkinNode(target.curveSkinData, nodeId);
      const validSegIds = new Set(nextData.segments.map((s) => s.id));
      const updated = objects
        .filter((o) => {
          const b = o.curveSkinBinding;
          return !(b && b.curveSkinId === objectId && !validSegIds.has(b.segmentId));
        })
        .map((o) => (o.id === objectId ? { ...o, curveSkinData: nextData } : o));
      pushHistory(syncCurveSkinBoundMeshes(updated, objectId));
      if (selectedCurveSkinNodeId === nodeId) setSelectedCurveSkinNodeId(null);
      if (selectedCurveSkinSegmentId && !validSegIds.has(selectedCurveSkinSegmentId)) {
        setSelectedCurveSkinSegmentId(null);
      }
      showToast('Titik curveSkin dihapus');
    },
    [objects, pushHistory, selectedCurveSkinNodeId, selectedCurveSkinSegmentId, showToast]
  );

  const handleDeleteCurveSkinSegment = useCallback(
    (objectId: string, segId: string) => {
      const target = objects.find((o) => o.id === objectId && isCurveSkinObject(o) && o.curveSkinData);
      if (!target || !target.curveSkinData) return;
      const nextData = deleteCurveSkinSegment(target.curveSkinData, segId);
      const updated = objects
        .filter((o) => {
          const b = o.curveSkinBinding;
          return !(b && b.curveSkinId === objectId && b.segmentId === segId);
        })
        .map((o) => (o.id === objectId ? { ...o, curveSkinData: nextData } : o));
      pushHistory(syncCurveSkinBoundMeshes(updated, objectId));
      if (selectedCurveSkinSegmentId === segId) setSelectedCurveSkinSegmentId(null);
      showToast('Garis stick dihapus');
    },
    [objects, pushHistory, selectedCurveSkinSegmentId, showToast]
  );

  const handleConvertCurveSkinNode = useCallback(
    (objectId: string, nodeId: string) => {
      const target = objects.find((o) => o.id === objectId && isCurveSkinObject(o) && o.curveSkinData);
      if (!target || !target.curveSkinData) return;
      const nextData = convertCurveSkinNode(target.curveSkinData, nodeId);
      const updatedNode = nextData.nodes.find((n) => n.id === nodeId);
      const updated = objects.map((o) =>
        o.id === objectId ? { ...o, curveSkinData: nextData } : o
      );
      pushHistory(syncCurveSkinBoundMeshes(updated, objectId));
      showToast(updatedNode?.corner ? 'Titik menjadi sudut' : 'Titik menjadi halus');
    },
    [objects, pushHistory, showToast]
  );

  const handleUpdateCurveSkinSettings = useCallback(
    (patch: Partial<CurveSkinToolSettings>) => {
      setCurveSkinSettings((prev) => ({ ...prev, ...patch }));
      if (patch.resolution !== undefined && selectedObject && isCurveSkinObject(selectedObject) && selectedObject.curveSkinData) {
        const res = patch.resolution;
        setObjects((prev) => {
          const updated = prev.map((o) =>
            o.id === selectedObject.id && o.curveSkinData
              ? { ...o, curveSkinData: { ...o.curveSkinData, resolution: res } }
              : o
          );
          return syncCurveSkinBoundMeshes(updated, selectedObject.id);
        });
      }
    },
    [selectedObject]
  );

  const curveSkinSyncOptions = useMemo(
    () => ({
      createBridgeObject: (input: {
        name: string;
        mesh: MeshData;
        origin: Vec3;
        parentId: string;
        curveSkinBinding: NonNullable<SceneObject['curveSkinBinding']>;
      }) =>
        createSceneObject({
          name: input.name,
          mesh: input.mesh,
          origin: input.origin,
          color: '#7dd3fc',
          parentId: input.parentId,
          internal: true,
          smoothShading: false,
          curveSkinBinding: input.curveSkinBinding,
        }),
    }),
    []
  );

  const handleUpdateCurveSkinNodeRadius = useCallback(
    (objectId: string, nodeId: string, radius: number) => {
      setObjects((prev) => {
        const updated = prev.map((o) => {
          if (o.id !== objectId || !isCurveSkinObject(o) || !o.curveSkinData) return o;
          return {
            ...o,
            curveSkinData: setCurveSkinNodeRadius(o.curveSkinData, nodeId, radius),
          };
        });
        return syncCurveSkinBoundMeshes(updated, objectId, curveSkinSyncOptions);
      });
    },
    [curveSkinSyncOptions]
  );

  const handleChangeCurveSkinLineMode = useCallback(
    (objectId: string, segId: string, mode: import('./engine/types').CurveSkinLineMode) => {
      const target = objects.find((o) => o.id === objectId && isCurveSkinObject(o) && o.curveSkinData);
      if (!target || !target.curveSkinData) return;
      const nextData = setCurveSkinSegmentMode(target.curveSkinData, segId, mode);
      const clearedSegData = {
        ...nextData,
        segments: nextData.segments.map((s) =>
          s.id === segId ? { ...s, attachedObjectId: undefined } : s
        ),
      };
      // Remove previous bound object on this segment (regular mesh when switching to bridge, or bridge when switching to mesh)
      const withoutOldChild = objects.filter((o) => {
        const b = o.curveSkinBinding;
        return !(b && b.curveSkinId === objectId && b.segmentId === segId);
      });
      const updated = withoutOldChild.map((o) =>
        o.id === objectId ? { ...o, curveSkinData: clearedSegData } : o
      );
      const synced = syncCurveSkinBoundMeshes(updated, objectId, curveSkinSyncOptions);
      pushHistory(synced);
      const hasBridgeObj = synced.some(
        (o) =>
          o.curveSkinBinding?.curveSkinId === objectId &&
          o.curveSkinBinding.segmentId === segId &&
          o.curveSkinBinding.isBridge
      );
      if (mode === 'bridge') {
        showToast(
          hasBridgeObj
            ? 'Mode Bridge aktif · face ujung kedua mesh dibuka & dihubungkan'
            : 'Mode Bridge aktif · pasang mesh di kedua titik ujung (A & B)'
        );
      } else {
        showToast('Mode Mesh aktif · face ujung mesh tetangga dikembalikan utuh');
      }
    },
    [curveSkinSyncOptions, objects, pushHistory, showToast]
  );

  const handleChangeCurveSkinBridgeLoopCuts = useCallback(
    (objectId: string, segId: string, loopCuts: number) => {
      setObjects((prev) => {
        const updated = prev.map((o) => {
          if (o.id !== objectId || !isCurveSkinObject(o) || !o.curveSkinData) return o;
          return {
            ...o,
            curveSkinData: setCurveSkinBridgeLoopCuts(o.curveSkinData, segId, loopCuts),
          };
        });
        return syncCurveSkinBoundMeshes(updated, objectId, curveSkinSyncOptions);
      });
    },
    [curveSkinSyncOptions]
  );

  const handleToggleCurveSkinBendToCurve = useCallback(
    (childObjId: string, bendToCurve: boolean) => {
      const next = objects.map((o) =>
        o.id === childObjId && o.curveSkinBinding
          ? { ...o, curveSkinBinding: { ...o.curveSkinBinding, bendToCurve } }
          : o
      );
      pushHistory(next);
      showToast(
        bendToCurve
          ? 'Bend to Curve aktif — cocok dipadukan dengan Subdivide'
          : 'Bend to Curve nonaktif (rigid bone follow)'
      );
    },
    [objects, pushHistory, showToast]
  );

  const handleFocusCurveSkinSegment = useCallback((curveSkinId: string, segId: string) => {
    setSelectedGroupId(null);
    setActiveObjectId(curveSkinId);
    setSelectedObjectIds([curveSkinId]);
    setSelectionMode('object');
    setCurveDrawMode(false);
    setCurveEditMode(false);
    setCurveSkinEditMode(true);
    setCurveSkinPenTool('select');
    setSelectedCurveSkinSegmentId(segId);
    setSelectedCurveSkinNodeId(null);
  }, []);

  const handleEditCurveSkinBoundMesh = useCallback(
    (childObjId: string) => {
      handleSelectObject(childObjId, { fromOutliner: true });
    },
    [handleSelectObject]
  );

  const handlePlaceCurveSkinPrimitive = useCallback(
    (primitive: import('./engine/types').CurveSkinPrimitiveType) => {
      if (!selectedObject || !isCurveSkinObject(selectedObject) || !selectedObject.curveSkinData) {
        showToast('Pilih objek curveSkin terlebih dahulu');
        return;
      }
      const sd = selectedObject.curveSkinData;
      const seg =
        (selectedCurveSkinSegmentId
          ? sd.segments.find((s) => s.id === selectedCurveSkinSegmentId)
          : undefined) ?? sd.segments[sd.segments.length - 1];
      if (!seg) {
        showToast('Gambar garis stick terlebih dahulu');
        return;
      }
      const segData = getCurveSkinSegmentWorldData(selectedObject, seg.id, 28);
      if (!segData) return;

      const baseMesh = buildNormalizedSkinPrimitiveMesh(primitive);
      const { mesh, origin } = applyCurveSkinRigidFollow(baseMesh, segData);
      const prevAttachedObj = seg.attachedObjectId
        ? objects.find((o) => o.id === seg.attachedObjectId)
        : undefined;
      const prevBend = prevAttachedObj?.curveSkinBinding?.bendToCurve ?? false;
      const prevAttachedId = seg.attachedObjectId;
      const label = CURVE_SKIN_PRIMITIVE_LABELS[primitive];
      const skinMeshObj = createSceneObject({
        name: `${label} Skin`,
        mesh,
        origin,
        color: prevAttachedObj?.color ?? '#cbd5e1',
        parentId: selectedObject.id,
        internal: true,
        smoothShading: primitive === 'sphere' || primitive === 'cylinder' || primitive === 'capsule',
        curveSkinBinding: {
          curveSkinId: selectedObject.id,
          segmentId: seg.id,
          baseMesh,
          restLength: segData.length,
          restRadius: segData.avgRadius,
          bendToCurve: prevBend,
          primitive,
        },
      });

      const nextSkinData = {
        ...sd,
        segments: sd.segments.map((s) =>
          s.id === seg.id
            ? { ...s, lineMode: 'mesh' as const, attachedObjectId: skinMeshObj.id, skinPrimitive: primitive }
            : s
        ),
      };

      const filtered = prevAttachedId
        ? objects.filter((o) => o.id !== prevAttachedId)
        : objects;
      const nextObjects = [
        ...filtered.map((o) =>
          o.id === selectedObject.id ? { ...o, curveSkinData: nextSkinData } : o
        ),
        skinMeshObj,
      ];
      pushHistory(syncCurveSkinBoundMeshes(nextObjects, selectedObject.id, curveSkinSyncOptions));
      setSelectedCurveSkinSegmentId(seg.id);
      showToast(`${label} dipasang & ter-bind ke garis stick`);
    },
    [curveSkinSyncOptions, objects, pushHistory, selectedCurveSkinSegmentId, selectedObject, showToast]
  );

  const handleLoftCurves = useCallback((curveIds: string[], options: CurveLoftOptions) => {
    const selectedCurves = curveIds
      .map((id) => objects.find((o) => o.id === id && isCurveObject(o)))
      .filter((o): o is SceneObject => Boolean(o));
    const res = loftCurvesToMesh(selectedCurves, options);
    if ('error' in res) {
      showToast(res.error);
      return;
    }
    const id = `obj-${Date.now().toString(36)}`;
    const loftCount = objects.filter((o) => o.name.startsWith('Loft Surface')).length;
    const newObj: SceneObject = {
      id,
      name: loftCount === 0 ? 'Loft Surface' : `Loft Surface ${loftCount + 1}`,
      mesh: res.mesh,
      origin: computeMeshOrigin(res.mesh),
      color: '#cbd5e1',
      roughness: 0.4,
      metalness: 0.08,
      ...createDefaultMaterialGraph('#cbd5e1'),
      mirror: createDefaultMirrorConfig(),
      subdivide: createDefaultSubdivide(),
      smoothMod: createDefaultSmoothModifier(),
      shrinkwrap: createDefaultShrinkwrap(),
      displace: createDefaultDisplace(),
      smoothShading: true,
      visible: true,
    };
    pushHistory([...objects, newObj]);
    setActiveObjectId(id);
    setSelectedObjectIds([id]);
    setSelectedVerts([]);
    setSelectedEdges([]);
    setSelectedFaces([]);
    setSelectionMode('object');
    setOpenToolSettings(null);
    showToast(`Loft Surface dibuat dari ${res.curveCount} curve (${res.faceCount} face)`);
  }, [objects, pushHistory, showToast]);

  const handleUpdateCurveToolSettings = useCallback((patch: Partial<CurveToolSettings>) => {
    setCurveToolSettings((prev) => {
      const next = { ...prev, ...patch };
      if (curveEditMode && activeObject && isCurveObject(activeObject) && activeObject.curveData) {
        const cd = activeObject.curveData;
        const nextCd: CurveData = {
          ...cd,
          cyclic: next.cyclic,
          resolution: next.resolution ?? cd.resolution,
          surfaceOffset: next.surfaceOffset,
          geometry: {
            ...cd.geometry,
            enabled: next.geometryEnabled,
            profile: next.profile,
            depth: next.depth,
            extrude:
              next.extrude !== undefined
                ? next.extrude
                : next.profile === 'plane' && cd.geometry.extrude < 0.02
                  ? 0.12
                  : cd.geometry.extrude,
          },
        };
        const origin = getObjectOrigin(activeObject);
        const nextMesh = translateMesh(generateCurveMesh(nextCd), origin);
        setObjects((curr) => curr.map((o) => o.id === activeObject.id
          ? { ...o, curveData: nextCd, mesh: nextMesh }
          : o));
      }
      return next;
    });
  }, [activeObject, curveEditMode]);

  const handleUpdateCurveMod = useCallback((patch: Partial<CurveModifierConfig>) => {
    if (!activeObject) return;
    const curr = getCurveModifierConfig(activeObject);
    pushHistory(objects.map((o) => o.id === activeObject.id ? { ...o, curveMod: { ...curr, ...patch } } : o));
  }, [activeObject, objects, pushHistory]);

  const handleUpdateCurveModLive = useCallback((patch: Partial<CurveModifierConfig>) => {
    if (!activeObject) return;
    setObjects((prev) => prev.map((o) => o.id === activeObject.id
      ? { ...o, curveMod: { ...getCurveModifierConfig(o), ...patch } }
      : o));
  }, [activeObject]);

  const handleApplyCurveMod = useCallback(() => {
    if (!activeObject) return;
    const config = getCurveModifierConfig(activeObject);
    if (!config.enabled || !config.curveObjectId) return;
    const curveObj = objects.find((o) => o.id === config.curveObjectId);
    if (!curveObj || !isCurveObject(curveObj)) return;
    const source = {
      ...activeObject,
      curveMod: { ...config, enabled: false },
      armature: activeObject.armature ? { ...activeObject.armature, enabled: false } : undefined,
    };
    const base = evaluateObjectModifiers(source, objects, undefined, armatures).mesh;
    const baked = applyCurveModifier(base, curveObj, config, getObjectOrigin(activeObject));
    pushHistory(objects.map((o) => o.id === activeObject.id ? {
      ...o,
      mesh: baked,
      curveMod: { ...config, enabled: false },
      mirror: { ...o.mirror, enabled: false, offsetX: 0, offsetY: 0, offsetZ: 0 },
      subdivide: { ...getSubdivideConfig(o), enabled: false },
      smoothMod: { ...getSmoothModifierConfig(o), enabled: false },
      shrinkwrap: { ...getShrinkwrapConfig(o), enabled: false },
      displace: { ...getDisplaceConfig(o), enabled: false },
      origin: getObjectOrigin({ ...o, mesh: baked }),
    } : o));
    showToast('Curve Modifier diterapkan ke mesh');
  }, [activeObject, armatures, objects, pushHistory, showToast]);

  const handleAutoUnwrap = useCallback((options?: { strictSeamOnly?: boolean }) => {
    if (!activeObject) return;
    const seamEdgeKeys = getSeamEdgeKeys(activeObject.edgeGroups);
    const strictSeamOnly = Boolean(options?.strictSeamOnly);
    const { mesh: unwrapped, islandCount } = autoUnwrapMesh(activeObject.mesh, {
      seamEdgeKeys,
      strictSeamOnly,
    });
    const next = objects.map((o) =>
      o.id === activeObject.id ? { ...o, mesh: unwrapped } : o
    );
    pushHistory(next);
    showToast(
      strictSeamOnly
        ? `UV Wrap (Seam Ketat) selesai — ${islandCount} island (${seamEdgeKeys.size} seam)`
        : seamEdgeKeys.size > 0
          ? `UV Wrap (Seam) selesai — ${islandCount} island (${seamEdgeKeys.size} seam)`
          : `Auto UV Unwrap selesai (${islandCount} UV island)`
    );
  }, [activeObject, objects, pushHistory, showToast]);

  const handleUpdateObjectMesh = useCallback((objectId: string, nextMesh: MeshData, toastMessage?: string) => {
    const next = objects.map((o) =>
      o.id === objectId ? { ...o, mesh: nextMesh } : o
    );
    pushHistory(next);
    if (toastMessage) showToast(toastMessage);
  }, [objects, pushHistory, showToast]);

  useEffect(() => {
    const requestUnwrap = (event: Event) => {
      const detail = (event as CustomEvent<{ objectId?: string }>).detail;
      if (!detail?.objectId) return;
      const target = objects.find((item) => item.id === detail.objectId);
      if (!target) return;
      const seamEdgeKeys = getSeamEdgeKeys(target.edgeGroups);
      const { mesh: unwrapped, islandCount } = autoUnwrapMesh(target.mesh, {
        seamEdgeKeys,
      });
      pushHistory(objects.map((item) => item.id === target.id ? { ...item, mesh: unwrapped } : item));
      showToast(
        seamEdgeKeys.size > 0
          ? `UV Wrap (Seam) selesai — ${islandCount} island`
          : `UV Wrap selesai (${islandCount} island)`
      );
    };
    window.addEventListener('forma3d-request-uv-unwrap', requestUnwrap);
    return () => window.removeEventListener('forma3d-request-uv-unwrap', requestUnwrap);
  }, [objects, pushHistory, showToast]);

  const handleCommitTexture = useCallback(
    (objectId: string, dataUrl: string, imageBlockId?: string) => {
      // Texture painting is a frequent, large-data update. Apply it directly
      // instead of routing it through pushHistory, which deep-clones the whole
      // scene and normalizes vertex groups before the viewport can refresh.
      setObjects((current) =>
        current.map((object) => {
          if (object.id !== objectId) return object;
          const materialNodes = imageBlockId
            ? (object.materialNodes ?? []).map((node) =>
                node.type === 'imageTexture' && node.imageBlockId === imageBlockId
                  ? { ...node, imageDataUrl: dataUrl }
                  : node
              )
            : object.materialNodes;
          return { ...object, textureDataUrl: dataUrl, materialNodes };
        })
      );
    },
    []
  );

  const handleSyncImageBlockData = useCallback((imageBlockId: string, dataUrl: string) => {
    setObjects((current) => {
      let changed = false;
      const next = current.map((object) => {
        const nodes = object.materialNodes;
        if (!nodes || !nodes.some((n) => n.type === 'imageTexture' && n.imageBlockId === imageBlockId)) {
          return object;
        }
        changed = true;
        const materialNodes = nodes.map((node) =>
          node.type === 'imageTexture' && node.imageBlockId === imageBlockId
            ? { ...node, imageDataUrl: dataUrl }
            : node
        );
        return { ...object, materialNodes };
      });
      return changed ? next : current;
    });
  }, []);

  const handleCreateImageDatablockForObject = useCallback(
    (objectId: string, block: { id: string; name: string; dataUrl: string }) => {
      const next = objects.map((o) => {
        if (o.id !== objectId) return o;
        const { mesh: unwrapped } = autoUnwrapMesh(o.mesh, {
          seamEdgeKeys: getSeamEdgeKeys(o.edgeGroups),
        });
        const existingNodes = o.materialNodes ?? [];
        const existingLinks = o.materialLinks ?? [];
        const hasOnlyDefaultGraph =
          existingNodes.length === 0 ||
          existingNodes.every(
            (n) => n.type === 'solidColor' || n.type === 'principled' || n.type === 'output'
          );
        const existingPrincipled = existingNodes.find((n) => n.type === 'principled');

        if (hasOnlyDefaultGraph) {
          const textured = createTexturedMaterialGraph({
            imageBlockId: block.id,
            imageName: block.name || 'Image Texture',
            imageDataUrl: block.dataUrl,
            roughness: existingPrincipled?.roughness ?? 0.5,
            metallic: existingPrincipled?.metallic ?? 0,
            specular: existingPrincipled?.specular ?? 0.5,
            projection: 'uv',
          });
          return {
            ...o,
            mesh: unwrapped,
            textureDataUrl: block.dataUrl,
            materialNodes: textured.materialNodes,
            materialLinks: textured.materialLinks,
          };
        }

        const stamp = Date.now();
        let nodes = [...existingNodes];
        let links = [...existingLinks];

        let outputNode = nodes.find((n) => n.type === 'output');
        if (!outputNode) {
          outputNode = { id: 'material-output', type: 'output', name: 'Material Output' };
          nodes.push(outputNode);
        }
        let principledNode = nodes.find((n) => n.type === 'principled');
        if (!principledNode) {
          principledNode = {
            id: 'material-principled',
            type: 'principled',
            name: 'Principled BSDF',
            roughness: 0.5,
            metallic: 0,
            specular: 0.5,
          };
          nodes.push(principledNode);
        }
        let coordNode = nodes.find((n) => n.type === 'textureCoordinate');
        if (!coordNode) {
          coordNode = {
            id: `material-tex-coord-${stamp}`,
            type: 'textureCoordinate',
            name: 'Texture Coordinate',
          };
          nodes.push(coordNode);
        }
        let mappingNode = nodes.find((n) => n.type === 'mapping');
        if (!mappingNode) {
          mappingNode = {
            id: `material-mapping-${stamp}`,
            type: 'mapping',
            name: 'Mapping',
            mappingType: 'point',
            location: [0, 0, 0],
            rotation: [0, 0, 0],
            scale: [1, 1, 1],
          };
          nodes.push(mappingNode);
        }

        const imgNodeId = `material-image-${stamp}`;
        const imgNode: NonNullable<SceneObject['materialNodes']>[number] = {
          id: imgNodeId,
          type: 'imageTexture',
          name: block.name || 'Image Texture',
          imageBlockId: block.id,
          imageName: block.name,
          imageDataUrl: block.dataUrl,
        };

        // Keep exact Blender-style order: Texture Coordinate -> Mapping -> Image Texture -> ... -> Principled BSDF -> Material Output
        const orderedIds = new Set([coordNode.id, mappingNode.id, imgNodeId, principledNode.id, outputNode.id]);
        const middleNodes = nodes.filter((n) => !orderedIds.has(n.id));
        nodes = [coordNode, mappingNode, imgNode, ...middleNodes, principledNode, outputNode];

        const hasCoordToMap = links.some(
          (l) => l.fromNodeId === coordNode!.id && l.toNodeId === mappingNode!.id && l.toSocket === 'vector'
        );
        if (!hasCoordToMap) {
          links = [
            ...links.filter((l) => !(l.toNodeId === mappingNode!.id && l.toSocket === 'vector')),
            {
              id: `link-coord-map-${stamp}`,
              fromNodeId: coordNode.id,
              fromSocket: 'uv',
              toNodeId: mappingNode.id,
              toSocket: 'vector',
            },
          ];
        }

        links = [
          ...links.filter((l) => !(l.toNodeId === principledNode!.id && l.toSocket === 'baseColor')),
          {
            id: `link-map-img-${stamp}`,
            fromNodeId: mappingNode.id,
            fromSocket: 'vector',
            toNodeId: imgNodeId,
            toSocket: 'vector',
          },
          {
            id: `link-img-bsdf-${stamp}`,
            fromNodeId: imgNodeId,
            fromSocket: 'color',
            toNodeId: principledNode.id,
            toSocket: 'baseColor',
          },
        ];

        const hasSurfaceLink = links.some(
          (l) =>
            l.fromNodeId === principledNode!.id &&
            l.toNodeId === outputNode!.id &&
            l.toSocket === 'surface'
        );
        if (!hasSurfaceLink) {
          links = [
            ...links.filter((l) => !(l.toNodeId === outputNode!.id && l.toSocket === 'surface')),
            {
              id: `link-bsdf-out-${stamp}`,
              fromNodeId: principledNode.id,
              fromSocket: 'bsdf',
              toNodeId: outputNode.id,
              toSocket: 'surface',
            },
          ];
        }

        return {
          ...o,
          mesh: unwrapped,
          textureDataUrl: block.dataUrl,
          materialNodes: nodes,
          materialLinks: links,
        };
      });
      pushHistory(next);
      showToast(`Image "${block.name}" terhubung: Texture Coordinate → Mapping → Image Texture → Principled BSDF → Material Output`);
    },
    [objects, pushHistory, showToast]
  );

  const handleResetTexture = useCallback(
    (objectId: string) => {
      const next = objects.map((o) =>
        o.id === objectId ? { ...o, textureDataUrl: undefined } : o
      );
      pushHistory(next);
      showToast('Texture di-reset ke warna dasar');
    },
    [objects, pushHistory, showToast]
  );

  const handleDownloadTexture = useCallback(() => {
    if (!activeObject) return;
    let url = activeObject.textureDataUrl;
    if (!url) {
      const c = document.createElement('canvas');
      c.width = 512;
      c.height = 512;
      const ctx = c.getContext('2d');
      if (ctx) {
        ctx.fillStyle = activeObject.color;
        ctx.fillRect(0, 0, 512, 512);
      }
      url = c.toDataURL('image/png');
    }
    const a = document.createElement('a');
    a.href = url;
    a.download = `${activeObject.name.toLowerCase().replace(/\s+/g, '-')}-texture.png`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    showToast('Texture PNG berhasil diunduh');
  }, [activeObject, showToast]);

  const activeArmature = useMemo(
    () => armatures.find((a) => a.id === activeArmatureId) ?? armatures[0] ?? null,
    [armatures, activeArmatureId]
  );

  // Playback is owned solely by the unified Scene Animation Engine (preview-only, never mutates base pose).

  const handleUpdateArmature = useCallback((nextArm: ArmatureData, commit = true) => {
    if (!commit) {
      viewportRef.current?.previewArmaturePose(nextArm);
      return;
    }
    const nextArms = armaturesRef.current.map((a) => (a.id === nextArm.id ? nextArm : a));
    pushArmatureHistory(nextArms);
    setConstraints((prev) => upsertIKConstraintsForArmature(prev, nextArm));
  }, [pushArmatureHistory]);

  const handleLiveArmatureChange = useCallback((nextArm: ArmatureData) => {
    viewportRef.current?.previewArmaturePose(nextArm);
  }, []);

  const handleCommitArmatureChange = useCallback(
    (_beforeArm: ArmatureData, afterArm: ArmatureData) => {
      let committed = afterArm;
      if (sceneAnimRef.current.autoKey) {
        const clipId = afterArm.activeAnimationId ?? afterArm.animations[0]?.id;
        if (clipId) {
          const kf = captureArmatureKeyframe(afterArm, sceneAnimTimeRef.current);
          let nextClipDuration = kf.time;
          committed = {
            ...afterArm,
            animations: afterArm.animations.map((clip) => {
              if (clip.id !== clipId) return clip;
              const filtered = clip.keyframes.filter((k) => Math.abs(k.time - kf.time) > 0.03);
              nextClipDuration = Math.max(clip.duration, kf.time);
              return {
                ...clip,
                duration: nextClipDuration,
                keyframes: [...filtered, kf].sort((a, b) => a.time - b.time),
              };
            }),
          };
          setSceneAnimation((prev) => {
            const exists = prev.tracks.some((tr) => tr.kind === 'armature' && tr.targetId === committed.id);
            const nextTracks = exists
              ? prev.tracks.map((tr) =>
                  tr.kind === 'armature' && tr.targetId === committed.id ? { ...tr, clipId } : tr
                )
              : [...prev.tracks, createArmatureClipTrack(committed, clipId)];
            const rawAnim: SceneAnimationState = {
              ...prev,
              duration: Math.max(prev.duration, nextClipDuration),
              tracks: nextTracks,
            };
            const boundObj = objectsRef.current.find((o) => o.armature?.armatureId === committed.id);
            const synced = boundObj
              ? syncObjectTracksIntoClip(prev, objectsRef.current, boundObj.id, rawAnim)
              : rawAnim;
            sceneAnimRef.current = synced;
            return synced;
          });
        }
      }
      // Propagate bone world-matrix deltas to bone-parented children (e.g. IK Empties) and linked IK targets
      let finalArm = committed;
      const curObjects = objectsRef.current;
      const boneKids = curObjects.filter(
        (o) => o.parentArmatureId === committed.id && !o.parentId
      );
      if (boneKids.length > 0) {
        const useRest = selectionModeRef.current === 'bone';
        const preEval = evaluateArmaturePose(
          useRest ? buildRestArmatureSnapshot(_beforeArm) : _beforeArm
        );
        const postEval = evaluateArmaturePose(
          useRest ? buildRestArmatureSnapshot(committed) : committed
        );
        const deltaByBoneId = new Map<string, Matrix4>();
        for (const b of committed.bones) {
          const bPre = preEval.bonesById.get(b.id);
          const bPost = postEval.bonesById.get(b.id);
          if (!bPre || !bPost) continue;
          const delta = bPost.worldMatrix
            .clone()
            .multiply(bPre.worldMatrix.clone().invert());
          let differs = false;
          const e = delta.elements;
          const id = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
          for (let i = 0; i < 16; i++) {
            if (Math.abs(e[i] - id[i]) > 1e-5) {
              differs = true;
              break;
            }
          }
          if (differs) deltaByBoneId.set(b.id, delta);
        }
        if (deltaByBoneId.size > 0) {
          const rootBoneId =
            committed.bones.find((b) => !b.parentId)?.id ?? committed.bones[0]?.id;
          const movedObjDelta = new Map<string, Matrix4>();
          const movedIKByKey = new Map<string, Vec3>();
          const tmpPos = new Vector3();
          const tmpQuat = new Quaternion();
          const tmpScale = new Vector3();
          const zeroPos = new Vector3();
          const baseQuat = new Quaternion();
          const baseEuler = new Euler(0, 0, 0, 'XYZ');
          const outEuler = new Euler(0, 0, 0, 'XYZ');

          for (const kid of boneKids) {
            const delta =
              (kid.parentBoneId && deltaByBoneId.get(kid.parentBoneId)) ||
              (rootBoneId ? deltaByBoneId.get(rootBoneId) : undefined);
            if (!delta) continue;
            movedObjDelta.set(kid.id, delta);
          }

          if (movedObjDelta.size > 0) {
            const nextObjects = curObjects.map((o) => {
              const delta = movedObjDelta.get(o.id);
              if (!delta) return o;
              const orig = o.origin ?? [0, 0, 0];
              tmpPos.set(orig[0], orig[1], orig[2]).applyMatrix4(delta);
              const nextOrigin: Vec3 = [tmpPos.x, tmpPos.y, tmpPos.z];
              if (o.ikLink && o.ikLink.armatureId === committed.id) {
                movedIKByKey.set(`${o.ikLink.ikId}:${o.ikLink.role}`, [...nextOrigin] as Vec3);
              }
              if (isEmptyObject(o)) {
                delta.decompose(zeroPos, tmpQuat, tmpScale);
                const br = o.emptyRotation ?? [0, 0, 0];
                baseEuler.set(br[0], br[1], br[2], 'XYZ');
                baseQuat.setFromEuler(baseEuler);
                outEuler.setFromQuaternion(tmpQuat.multiply(baseQuat), 'XYZ');
                return {
                  ...o,
                  origin: nextOrigin,
                  emptyRotation: [outEuler.x, outEuler.y, outEuler.z] as Vec3,
                };
              }
              const nextMesh = cloneMeshData(o.mesh);
              for (const v of nextMesh.vertices) {
                tmpPos.set(v.pos[0], v.pos[1], v.pos[2]).applyMatrix4(delta);
                v.pos = [tmpPos.x, tmpPos.y, tmpPos.z];
              }
              return {
                ...o,
                origin: nextOrigin,
                mesh: nextMesh,
              };
            });
            setObjects(nextObjects);
            if (movedIKByKey.size > 0) {
              finalArm = {
                ...committed,
                ikChains: committed.ikChains.map((ik) => {
                  const tPos = movedIKByKey.get(`${ik.id}:target`);
                  const pPos = movedIKByKey.get(`${ik.id}:pole`);
                  if (!tPos && !pPos) return ik;
                  return {
                    ...ik,
                    targetPos: tPos ?? ik.targetPos,
                    polePos: pPos ?? ik.polePos,
                  };
                }),
              };
            }
          }
        }
      }

      const nextArms = armaturesRef.current.map((a) => (a.id === finalArm.id ? finalArm : a));
      pushArmatureHistory(nextArms);
      setConstraints((prev) => upsertIKConstraintsForArmature(prev, finalArm));
    },
    [pushArmatureHistory]
  );

  const handleBindArmatureToActive = useCallback(
    (armatureId: string) => {
      if (!activeObject) return;
      const arm = armatures.find((a) => a.id === armatureId);
      if (!arm) return;
      const preEval = evaluateObjectModifiers(activeObject, objects);
      const prevCfg = getArmatureModifierConfig(activeObject);
      const weights = computeAutoSkinWeights(preEval.mesh, arm, prevCfg.autoWeightFalloff);
      const nextCfg: ArmatureModifierConfig = {
        ...prevCfg,
        enabled: true,
        armatureId: arm.id,
        weights,
      };
      pushHistory(
        objects.map((o) => (o.id === activeObject.id ? { ...o, armature: nextCfg } : o))
      );
      setActiveArmatureId(arm.id);
      showToast(`"${activeObject.name}" terikat ke ${arm.name} (Auto Weights)`);
    },
    [activeObject, armatures, objects, pushHistory, showToast]
  );

  const handleCreateHumanoid = useCallback(
    (bindToActive: boolean) => {
      setSceneAnimPlaying(false);
      let newArm = createHumanoidArmature(
        `rig-${Date.now()}`,
        `Humanoid ${armatures.length + 1}`
      );
      if (bindToActive && activeObject) {
        const preEval = evaluateObjectModifiers(activeObject, objects);
        newArm = fitArmatureToMesh(newArm, preEval.mesh);
        const weights = computeAutoSkinWeights(preEval.mesh, newArm, 2.2);
        const nextCfg: ArmatureModifierConfig = {
          enabled: true,
          armatureId: newArm.id,
          skinningMode: 'linear',
          preserveVolume: false,
          autoWeightFalloff: 2.2,
          weights,
        };
        const boundObjects = objects.map((o) =>
          o.id === activeObject.id ? { ...o, armature: nextCfg } : o
        );
        const synced = ensureIKControllerEmpties(
          [newArm],
          boundObjects,
          objectGroups,
          {
            createGroupIfMissing: true,
            preferGroupNameByArmId: { [newArm.id]: `${activeObject.name} Rig` },
            bindObjectIdByArmId: { [newArm.id]: activeObject.id },
          }
        );
        const nextArms = [...armaturesRef.current, ...synced.armatures];
        setConstraints((prev) => mergeArmatureIKIntoConstraints(prev, synced.armatures));
        setActiveArmatureId(newArm.id);
        setRigSelection(
          selectionModeRef.current === 'bone'
            ? { kind: 'bone', armatureId: newArm.id, boneId: 'hips' }
            : { kind: 'armature', armatureId: newArm.id }
        );
        pushArmatureHistory(nextArms, synced.objects, undefined, synced.groups);
        setActiveDrawer('rig');
        setEditMirrorPlane(false);
        setPaintSettings((ps) => (ps.enabled ? { ...ps, enabled: false } : ps));
        showToast(`Humanoid Rig + IK Empty dibuat & digrup ke "${activeObject.name}"`);
      } else {
        const nextArms = [...armaturesRef.current, newArm];
        pushArmatureHistory(nextArms, objects, undefined, objectGroups);
        setConstraints((prev) => mergeArmatureIKIntoConstraints(prev, [newArm]));
        setActiveArmatureId(newArm.id);
        setRigSelection(
          selectionModeRef.current === 'bone'
            ? { kind: 'bone', armatureId: newArm.id, boneId: 'hips' }
            : { kind: 'armature', armatureId: newArm.id }
        );
        setActiveDrawer('rig');
        setEditMirrorPlane(false);
        setPaintSettings((ps) => (ps.enabled ? { ...ps, enabled: false } : ps));
        showToast('Preset Humanoid Skeleton ditambahkan');
      }
      setSceneAnimTime(0);
    },
    [armatures.length, activeObject, objects, objectGroups, pushArmatureHistory, showToast]
  );

  const handleSpawnRiggedMannequin = useCallback(() => {
    setSceneAnimPlaying(false);
    const id = `obj-mannequin-${Date.now()}`;
    const arm = createHumanoidArmature(`rig-${Date.now()}`, `Humanoid Rig ${armatures.length + 1}`);
    const mesh = createHumanoidMannequinMesh();
    const weights = computeAutoSkinWeights(mesh, arm, 2.2);
    const newObj: SceneObject = {
      id,
      name: `Mannequin ${objects.length + 1}`,
      color: '#cbd5e1',
      visible: true,
      roughness: 0.55,
      metalness: 0.08,
      opacity: 1,
      smoothShading: true,
      mirror: {
        enabled: false,
        axisX: true,
        axisY: false,
        axisZ: false,
        mergeCenter: true,
        mergeThreshold: 0.01,
        bisect: false,
        preventCrossing: true,
        offsetX: 0,
        offsetY: 0,
        offsetZ: 0,
      },
      armature: {
        enabled: true,
        armatureId: arm.id,
        skinningMode: 'linear',
        preserveVolume: false,
        autoWeightFalloff: 2.2,
        weights,
      },
      origin: computeMeshOrigin(mesh),
      mesh,
    };
    const synced = ensureIKControllerEmpties(
      [arm],
      [...objects, newObj],
      objectGroups,
      {
        createGroupIfMissing: true,
        preferGroupNameByArmId: { [arm.id]: newObj.name },
        bindObjectIdByArmId: { [arm.id]: id },
      }
    );
    const nextArms = [...armaturesRef.current, ...synced.armatures];
    setConstraints((prev) => mergeArmatureIKIntoConstraints(prev, synced.armatures));
    setActiveArmatureId(arm.id);
    setRigSelection(null);
    setSceneAnimTime(0);
    pushArmatureHistory(nextArms, synced.objects, undefined, synced.groups);
    const createdGrpId = synced.objects.find((o) => o.id === id)?.groupId ?? null;
    if (createdGrpId) {
      setSelectedGroupId(createdGrpId);
      setSelectedObjectIds(synced.objects.filter((o) => o.groupId === createdGrpId).map((o) => o.id));
    }
    setActiveObjectId(id);
    setSelectionMode('object');
    setSelectedVerts([]);
    setSelectedEdges([]);
    setSelectedFaces([]);
    setActiveDrawer('rig');
    setEditMirrorPlane(false);
    setPaintSettings((ps) => (ps.enabled ? { ...ps, enabled: false } : ps));
    window.setTimeout(() => viewportRef.current?.focusActiveObject(), 80);
    showToast('Mannequin + Bone + IK Empty siap dalam 1 Objek Group!');
  }, [armatures.length, objects, objectGroups, pushArmatureHistory, showToast]);

  const handleDeleteArmature = useCallback(
    (id: string) => {
      setSceneAnimPlaying(false);
      const nextArms = armaturesRef.current.filter((a) => a.id !== id);
      if (activeArmatureId === id) {
        setActiveArmatureId(nextArms[0]?.id ?? null);
        setRigSelection(null);
      }
      setSceneAnimation((prev) => ({
        ...prev,
        tracks: prev.tracks.filter((tr) => !(tr.kind === 'armature' && tr.targetId === id)),
      }));
      setConstraints((prev) => prev.filter((c) => !(c.ownerKind === 'bone' && c.ownerId === id)));
      const touchesObject = objects.some(
        (o) =>
          o.armature?.armatureId === id ||
          (isEmptyObject(o) && o.ikLink?.armatureId === id)
      );
      const nextObjs = touchesObject
        ? objects
            .filter((o) => !(isEmptyObject(o) && o.ikLink?.armatureId === id))
            .map((o) =>
              o.armature?.armatureId === id
                ? { ...o, armature: { ...o.armature, enabled: false, armatureId: null } }
                : o
            )
        : objects;
      pushArmatureHistory(nextArms, nextObjs);
      showToast('Armature dihapus');
    },
    [activeArmatureId, objects, pushArmatureHistory, showToast]
  );

  const handleUpdateArmatureMod = useCallback(
    (patch: Partial<ArmatureModifierConfig>) => {
      if (!activeObject) return;
      const prevCfg = getArmatureModifierConfig(activeObject);
      const nextCfg: ArmatureModifierConfig = { ...prevCfg, ...patch };
      if (nextCfg.enabled && !nextCfg.armatureId) {
        if (activeArmature) {
          const preEval = evaluateObjectModifiers(activeObject, objects);
          nextCfg.armatureId = activeArmature.id;
          nextCfg.weights = computeAutoSkinWeights(
            preEval.mesh,
            activeArmature,
            nextCfg.autoWeightFalloff
          );
        } else {
          // Auto-create and fit humanoid skeleton when enabling Armature Modifier with no rig yet
          const preEval = evaluateObjectModifiers(activeObject, objects);
          const fitted = fitArmatureToMesh(
            createHumanoidArmature(`rig-${Date.now()}`, 'Humanoid Rig'),
            preEval.mesh
          );
          const weights = computeAutoSkinWeights(preEval.mesh, fitted, nextCfg.autoWeightFalloff);
          const nextArms = [...armaturesRef.current, fitted];
          setActiveArmatureId(fitted.id);
          setRigSelection(
            selectionModeRef.current === 'bone'
              ? { kind: 'bone', armatureId: fitted.id, boneId: 'hips' }
              : { kind: 'armature', armatureId: fitted.id }
          );
          nextCfg.armatureId = fitted.id;
          nextCfg.weights = weights;
          pushArmatureHistory(
            nextArms,
            objects.map((o) => (o.id === activeObject.id ? { ...o, armature: nextCfg } : o))
          );
          showToast('Humanoid Rig otomatis dibuat & di-bind');
          return;
        }
      }
      pushHistory(
        objects.map((o) => (o.id === activeObject.id ? { ...o, armature: nextCfg } : o))
      );
    },
    [activeObject, activeArmature, objects, pushHistory, pushArmatureHistory, showToast]
  );

  const handleApplyArmatureMod = useCallback(() => {
    if (!activeObject) return;
    const cfg = getArmatureModifierConfig(activeObject);
    if (!cfg.enabled || !cfg.armatureId) return;
    const arm = armatures.find((a) => a.id === cfg.armatureId);
    if (!arm) return;
    setSceneAnimPlaying(false);
    const baked = applyArmatureModifier(activeObject.mesh, arm, cfg);
    pushHistory(
      objects.map((o) =>
        o.id === activeObject.id
          ? { ...o, mesh: baked, armature: { ...cfg, enabled: false } }
          : o
      )
    );
    showToast('Armature Modifier diterapkan permanen');
  }, [activeObject, armatures, objects, pushHistory, showToast]);

  const handleResetPose = useCallback(() => {
    if (!activeArmature) return;
    setSceneAnimPlaying(false);
    const reset = resetArmaturePose(activeArmature);
    const nextArms = armaturesRef.current.map((a) => (a.id === reset.id ? reset : a));
    pushArmatureHistory(nextArms);
    showToast('Pose di-reset ke Rest Pose');
  }, [activeArmature, pushArmatureHistory, showToast]);

  const handleSetRestPose = useCallback(() => {
    if (!activeArmature) return;
    setSceneAnimPlaying(false);
    const nextArm = applyPoseAsRestPose(activeArmature, constraints);
    const boundObjects = objects.filter((o) => {
      const cfg = getArmatureModifierConfig(o);
      return cfg.enabled && cfg.armatureId === activeArmature.id;
    });
    const nextObjs = boundObjects.length > 0
      ? objects.map((o) => {
          const cfg = getArmatureModifierConfig(o);
          if (!cfg.enabled || cfg.armatureId !== activeArmature.id) return o;
          return {
            ...o,
            mesh: applyArmatureModifier(o.mesh, activeArmature, cfg),
          };
        })
      : objects;
    const nextArms = armaturesRef.current.map((a) => (a.id === nextArm.id ? nextArm : a));
    pushArmatureHistory(nextArms, nextObjs);
    setConstraints((prev) => upsertIKConstraintsForArmature(prev, nextArm));
    showToast(
      boundObjects.length > 0
        ? `Rest Pose baru disimpan (${boundObjects.length} mesh ikut disesuaikan)`
        : 'Rest Pose baru disimpan'
    );
  }, [activeArmature, constraints, objects, pushArmatureHistory, showToast]);

  const handleSnapIKToPose = useCallback(() => {
    if (!activeArmature) return;
    const snapped = snapIKTargetsToCurrentPose(activeArmature);
    const nextArms = armaturesRef.current.map((a) => (a.id === snapped.id ? snapped : a));
    // Keep linked IK Empty objects synchronized with the snapped target/pole positions
    const nextObjs = objects.map((o) => {
      if (!isEmptyObject(o) || o.ikLink?.armatureId !== snapped.id) return o;
      const ik = snapped.ikChains.find((c) => c.id === o.ikLink!.ikId);
      if (!ik) return o;
      if (o.ikLink.role === 'target') return { ...o, origin: [...ik.targetPos] as Vec3 };
      if (ik.polePos) return { ...o, origin: [...ik.polePos] as Vec3 };
      return o;
    });
    pushArmatureHistory(nextArms, nextObjs);
    setConstraints((prev) => upsertIKConstraintsForArmature(prev, snapped));
    showToast('Target IK & Empty diselaraskan ke pose saat ini');
  }, [activeArmature, objects, pushArmatureHistory, showToast]);

  // Unified Constraint Engine handlers (shared by Object constraints & Rigging IK constraints)
  const handleAddConstraint = useCallback(
    (
      kind: ConstraintKind,
      ownerKind: 'object' | 'bone',
      ownerId: string,
      ownerBoneId?: string
    ) => {
      const targetArm =
        ownerKind === 'bone' ? armaturesRef.current.find((a) => a.id === ownerId) : undefined;
      const targetBone =
        targetArm && ownerBoneId
          ? targetArm.bones.find((b) => b.id === ownerBoneId)
          : undefined;
      const created = createDefaultConstraint(kind, ownerKind, ownerId, {
        ownerBoneId,
        name:
          kind === 'ik' && targetBone
            ? `IK · ${targetBone.name}`
            : undefined,
        targetPos: targetBone ? ([...targetBone.tail] as Vec3) : undefined,
        targetObjectId:
          ownerKind === 'object'
            ? objects.find((o) => o.id !== ownerId)?.id ?? null
            : null,
      });
      setConstraints((prev) => {
        const next = [...prev, created];
        if (ownerKind === 'bone' && kind === 'ik') {
          setArmatures((arms) =>
            arms.map((a) =>
              a.id === ownerId ? syncArmatureIKChainsFromConstraints(a, next) : a
            )
          );
          setRigSelection({ kind: 'ikTarget', armatureId: ownerId, ikId: created.id });
        }
        return next;
      });
      showToast(`Constraint "${created.name}" ditambahkan`);
    },
    [objects, showToast]
  );

  const handleUpdateConstraint = useCallback(
    (id: string, patch: Partial<ConstraintDefinition>) => {
      setConstraints((prev) => {
        const next = prev.map((c) => (c.id === id ? { ...c, ...patch } : c));
        const updated = next.find((c) => c.id === id);
        if (updated && updated.ownerKind === 'bone' && updated.kind === 'ik') {
          setArmatures((arms) =>
            arms.map((a) =>
              a.id === updated.ownerId ? syncArmatureIKChainsFromConstraints(a, next) : a
            )
          );
          if (updated.ik) {
            const targetEmptyId = updated.ik.targetObjectId ?? updated.targetObjectId;
            const poleEmptyId = updated.ik.poleObjectId;
            setObjects((objs) =>
              objs.map((o) => {
                if (targetEmptyId && o.id === targetEmptyId) {
                  return { ...o, origin: [...updated.ik!.targetPos] as Vec3 };
                }
                if (poleEmptyId && updated.ik!.polePos && o.id === poleEmptyId) {
                  return { ...o, origin: [...updated.ik!.polePos] as Vec3 };
                }
                return o;
              })
            );
          }
        }
        return next;
      });
    },
    []
  );

  const handleDeleteConstraint = useCallback(
    (id: string) => {
      setConstraints((prev) => {
        const target = prev.find((c) => c.id === id);
        const next = prev.filter((c) => c.id !== id);
        if (target && target.ownerKind === 'bone' && target.kind === 'ik') {
          setArmatures((arms) =>
            arms.map((a) =>
              a.id === target.ownerId ? syncArmatureIKChainsFromConstraints(a, next) : a
            )
          );
          if (
            rigSelection &&
            (rigSelection.kind === 'ikTarget' || rigSelection.kind === 'ikPole') &&
            rigSelection.ikId === id
          ) {
            setRigSelection(null);
          }
        }
        if (target && target.ownerKind === 'object') {
          viewportRef.current?.resetAnimationPreview();
        }
        return next;
      });
      showToast('Constraint dihapus');
    },
    [rigSelection, showToast]
  );

  const handleReorderConstraint = useCallback(
    (id: string, direction: 'up' | 'down') => {
      setConstraints((prev) => {
        const target = prev.find((c) => c.id === id);
        if (!target) return prev;
        const peers = prev.filter(
          (c) => c.ownerKind === target.ownerKind && c.ownerId === target.ownerId
        );
        const peerIdx = peers.findIndex((c) => c.id === id);
        const swapIdx = direction === 'up' ? peerIdx - 1 : peerIdx + 1;
        if (peerIdx < 0 || swapIdx < 0 || swapIdx >= peers.length) return prev;
        const swapTarget = peers[swapIdx];
        const next = [...prev];
        const iA = next.findIndex((c) => c.id === target.id);
        const iB = next.findIndex((c) => c.id === swapTarget.id);
        [next[iA], next[iB]] = [next[iB], next[iA]];
        if (target.ownerKind === 'bone' && target.kind === 'ik') {
          setArmatures((arms) =>
            arms.map((a) =>
              a.id === target.ownerId ? syncArmatureIKChainsFromConstraints(a, next) : a
            )
          );
        }
        return next;
      });
    },
    []
  );

  const handleSelectRig = useCallback((sel: RigSelection) => {
    if (!sel) {
      setRigSelection(null);
      return;
    }
    const arm = armaturesRef.current.find((a) => a.id === sel.armatureId);
    const curMode = selectionModeRef.current;

    // In Object Mode, bones must NOT be selected individually:
    // select the whole group if grouped, otherwise select the whole armature.
    if (curMode === 'object' && (sel.kind === 'bone' || sel.kind === 'armature')) {
      if (arm?.groupId && objectGroups.some((g) => g.id === arm.groupId)) {
        handleSelectGroup(arm.groupId);
        return;
      }
      setSelectedGroupId(null);
      setActiveObjectId('');
      setSelectedObjectIds([]);
      setActiveArmatureId(sel.armatureId);
      setRigSelection({ kind: 'armature', armatureId: sel.armatureId });
      return;
    }

    // In Group Mode, only allow selecting armatures inside the selected group (as a whole armature).
    if (curMode === 'group') {
      if (selectedGroupIdRef.current && arm?.groupId !== selectedGroupIdRef.current) {
        return;
      }
      setActiveObjectId('');
      setSelectedObjectIds([]);
      setActiveArmatureId(sel.armatureId);
      setRigSelection(
        sel.kind === 'bone'
          ? { kind: 'armature', armatureId: sel.armatureId }
          : sel
      );
      return;
    }

    setRigSelection(sel);
    setActiveArmatureId(sel.armatureId);
  }, [objectGroups, handleSelectGroup]);

  const handleAddBone = useCallback(() => {
    setSceneAnimPlaying(false);
    const index = armatures.length + 1;
    const newArm = createSingleBoneArmature(
      `rig-bone-${Date.now()}`,
      index === 1 ? 'Bone' : `Bone ${index}`
    );
    const rootBone = newArm.bones[0];
    const nextArms = [...armaturesRef.current, newArm];
    pushArmatureHistory(nextArms);
    setActiveArmatureId(newArm.id);
    setRigSelection({ kind: 'bone', armatureId: newArm.id, boneId: rootBone.id });
    setSelectedGroupId(null);
    setSelectedVerts([]);
    setSelectedEdges([]);
    setSelectedFaces([]);
    setSelectionMode('bone');
    setTransformMode('translate');
    setPendingTransformMode(null);
    setPaintSettings((prev) => (prev.enabled ? { ...prev, enabled: false } : prev));
    setActiveDrawer(null);
    showToast('Bone baru ditambahkan');
  }, [armatures.length, pushArmatureHistory, showToast]);

  const handleAddChildBone = useCallback(
    (parentBoneId: string) => {
      const targetArm =
        (rigSelection?.armatureId
          ? armatures.find((a) => a.id === rigSelection.armatureId)
          : null) ?? activeArmature;
      if (!targetArm) return;
      const parent = targetArm.bones.find((b) => b.id === parentBoneId);
      if (!parent) return;
      const dx = parent.tail[0] - parent.head[0];
      const dy = parent.tail[1] - parent.head[1];
      const dz = parent.tail[2] - parent.head[2];
      const len = Math.max(0.08, Math.hypot(dx, dy, dz) * 0.75);
      const inv = 1 / Math.max(1e-5, Math.hypot(dx, dy, dz));
      const newBone: BoneData = {
        id: `bone-${Date.now()}`,
        name: `Bone ${targetArm.bones.length + 1}`,
        parentId: parent.id,
        head: [...parent.tail] as Vec3,
        tail: [
          parent.tail[0] + dx * inv * len,
          parent.tail[1] + dy * inv * len,
          parent.tail[2] + dz * inv * len,
        ],
        side: parent.side,
        poseRotation: [0, 0, 0],
        posePosition: [0, 0, 0],
        poseScale: [1, 1, 1],
      };
      const nextArm: ArmatureData = {
        ...targetArm,
        bones: [...targetArm.bones, newBone],
      };
      const nextArms = armaturesRef.current.map((a) => (a.id === nextArm.id ? nextArm : a));
      pushArmatureHistory(nextArms);
      setActiveArmatureId(nextArm.id);
      setRigSelection({ kind: 'bone', armatureId: nextArm.id, boneId: newBone.id });
      showToast(`Bone "${newBone.name}" ditambahkan`);
    },
    [activeArmature, armatures, rigSelection, pushArmatureHistory, showToast]
  );

  const handleAddChildBoneFromDock = useCallback(() => {
    if (rigSelection?.kind === 'bone') {
      handleAddChildBone(rigSelection.boneId);
    }
  }, [rigSelection, handleAddChildBone]);

  const handleToggleRigPlay = useCallback(() => {
    if (activeArmature) {
      const clip =
        activeArmature.animations.find((c) => c.id === activeArmature.activeAnimationId) ??
        activeArmature.animations[0];
      if (clip && clip.keyframes.length > 0) {
        const exists = sceneAnimRef.current.tracks.some(
          (tr) => tr.kind === 'armature' && tr.targetId === activeArmature.id
        );
        if (!exists) {
          const hasOtherTracks = sceneAnimRef.current.tracks.length > 0;
          const nextAnim: SceneAnimationState = {
            ...sceneAnimRef.current,
            duration: hasOtherTracks
              ? Math.max(sceneAnimRef.current.duration, clip.duration)
              : clip.duration,
            tracks: [...sceneAnimRef.current.tracks, createArmatureClipTrack(activeArmature, clip.id)],
          };
          sceneAnimRef.current = nextAnim;
          setSceneAnimation(nextAnim);
        }
      }
    }
    setSceneAnimPlaying((p) => !p);
  }, [activeArmature]);

  const handleScrubRigTime = useCallback(
    (time: number) => {
      setSceneAnimPlaying(false);
      setSceneAnimTime(time);
      let evalAnim = sceneAnimRef.current;
      if (
        activeArmature &&
        !evalAnim.tracks.some((tr) => tr.kind === 'armature' && tr.targetId === activeArmature.id)
      ) {
        const clip =
          activeArmature.animations.find((c) => c.id === activeArmature.activeAnimationId) ??
          activeArmature.animations[0];
        if (clip && clip.keyframes.length > 0) {
          const sampled = sampleArmatureAnimation(activeArmature, clip, time);
          viewportRef.current?.previewArmaturePose(sampled);
          return;
        }
      }
      const evaluated = evaluateSceneAnimation(
        evalAnim,
        time,
        armaturesRef.current,
        objects,
        sceneCustomPropertiesRef.current,
        constraintsRef.current
      );
      viewportRef.current?.previewAnimationFrame(evaluated.preview);
    },
    [activeArmature, objects]
  );

  // Strictly scoped to the selected Object Animation Clip (never multi-object Actions)
  const activeViewportAnimClip = useMemo(() => {
    if (!activeObjectId) return undefined;
    return getActiveObjectClip(sceneAnimation, activeObjectId);
  }, [sceneAnimation, activeObjectId]);

  const ensureSelectedAnimationLoaded = useCallback(() => {
    if (!activeObjectId || !activeViewportAnimClip) return null;
    const nextAnim = selectObjectClip(
      sceneAnimRef.current,
      objectsRef.current,
      activeObjectId,
      activeViewportAnimClip.id
    );
    sceneAnimRef.current = nextAnim;
    setSceneAnimation(nextAnim);
    return nextAnim;
  }, [activeObjectId, activeViewportAnimClip]);

  const handleViewportAnimTogglePlay = useCallback(() => {
    if (!activeViewportAnimClip) return;
    if (!sceneAnimPlaying) {
      ensureSelectedAnimationLoaded();
    }
    setSceneAnimPlaying((p) => !p);
  }, [activeViewportAnimClip, sceneAnimPlaying, ensureSelectedAnimationLoaded]);

  const handleViewportAnimStop = useCallback(() => {
    setSceneAnimPlaying(false);
    setSceneAnimTime(0);
    const loaded = ensureSelectedAnimationLoaded() ?? sceneAnimRef.current;
    const evaluated = evaluateSceneAnimation(
      loaded,
      0,
      armaturesRef.current,
      objectsRef.current,
      sceneCustomPropertiesRef.current,
      constraintsRef.current
    );
    viewportRef.current?.previewAnimationFrame(evaluated.preview);
  }, [ensureSelectedAnimationLoaded]);

  const handleViewportAnimScrub = useCallback(
    (t: number) => {
      if (!activeViewportAnimClip) return;
      ensureSelectedAnimationLoaded();
      handleScrubRigTime(t);
    },
    [activeViewportAnimClip, ensureSelectedAnimationLoaded, handleScrubRigTime]
  );

  const handleToggleAutoKey = useCallback(() => {
    const nextAuto = !sceneAnimRef.current.autoKey;
    const nextAnim: SceneAnimationState = {
      ...sceneAnimRef.current,
      autoKey: nextAuto,
    };
    sceneAnimRef.current = nextAnim;
    setSceneAnimation(nextAnim);
    showToast(
      nextAuto
        ? 'Auto-Key ON · pindah/rotasi/scale otomatis merekam key'
        : 'Auto-Key OFF · perekaman otomatis nonaktif'
    );
  }, [showToast]);

  const handleSelectRigClip = useCallback(
    (clipId: string) => {
      if (!activeArmature) return;
      setSceneAnimPlaying(false);
      setSceneAnimTime(0);
      const clip = activeArmature.animations.find((c) => c.id === clipId);
      const updated: ArmatureData = { ...activeArmature, activeAnimationId: clipId };
      setArmatures((prev) => prev.map((a) => (a.id === updated.id ? updated : a)));
      setSceneAnimation((prev) => {
        const exists = prev.tracks.some((tr) => tr.kind === 'armature' && tr.targetId === updated.id);
        const hasOtherTracks = prev.tracks.some(
          (tr) => !(tr.kind === 'armature' && tr.targetId === updated.id)
        );
        const tracks = exists
          ? prev.tracks.map((tr) =>
              tr.kind === 'armature' && tr.targetId === updated.id ? { ...tr, clipId } : tr
            )
          : [...prev.tracks, createArmatureClipTrack(updated, clipId)];
        return {
          ...prev,
          duration:
            !hasOtherTracks && clip?.duration
              ? clip.duration
              : Math.max(prev.duration, clip?.duration ?? 0),
          tracks,
        };
      });
      if (clip && clip.keyframes.length > 0) {
        viewportRef.current?.previewArmaturePose(sampleArmatureAnimation(updated, clip, 0));
      }
    },
    [activeArmature]
  );

  const handleAddRigKeyframe = useCallback(() => {
    if (!activeArmature) return;
    setSceneAnimPlaying(false);
    const clipId = activeArmature.activeAnimationId ?? activeArmature.animations[0]?.id;
    if (!clipId) return;
    const kf = captureArmatureKeyframe(activeArmature, sceneAnimTime);
    let nextClipDuration = kf.time;
    const nextArm: ArmatureData = {
      ...activeArmature,
      animations: activeArmature.animations.map((clip) => {
        if (clip.id !== clipId) return clip;
        const filtered = clip.keyframes.filter((existing) => Math.abs(existing.time - kf.time) > 0.03);
        const keyframes = [...filtered, kf].sort((a, b) => a.time - b.time);
        nextClipDuration = Math.max(clip.duration, kf.time);
        return { ...clip, duration: nextClipDuration, keyframes };
      }),
    };
    const nextArms = armaturesRef.current.map((a) => (a.id === nextArm.id ? nextArm : a));
    pushArmatureHistory(nextArms);
    setSceneAnimation((prev) => {
      const exists = prev.tracks.some((tr) => tr.kind === 'armature' && tr.targetId === nextArm.id);
      const tracks = exists
        ? prev.tracks.map((tr) =>
            tr.kind === 'armature' && tr.targetId === nextArm.id ? { ...tr, clipId } : tr
          )
        : [...prev.tracks, createArmatureClipTrack(nextArm, clipId)];
      return {
        ...prev,
        duration: Math.max(prev.duration, nextClipDuration),
        tracks,
      };
    });
    showToast(`Keyframe pose ${nextArm.name} disimpan @ ${kf.time.toFixed(2)}s`);
  }, [activeArmature, sceneAnimTime, pushArmatureHistory, showToast]);

  const handleDeleteRigKeyframe = useCallback(
    (kfId: string) => {
      if (!activeArmature) return;
      const clipId = activeArmature.activeAnimationId ?? activeArmature.animations[0]?.id;
      if (!clipId) return;
      const nextArm: ArmatureData = {
        ...activeArmature,
        animations: activeArmature.animations.map((clip) =>
          clip.id === clipId
            ? { ...clip, keyframes: clip.keyframes.filter((k) => k.id !== kfId) }
            : clip
        ),
      };
      const nextArms = armaturesRef.current.map((a) => (a.id === nextArm.id ? nextArm : a));
      pushArmatureHistory(nextArms);
      showToast('Keyframe dihapus');
    },
    [activeArmature, pushArmatureHistory, showToast]
  );

  const handleCreateNewRigClip = useCallback(() => {
    if (!activeArmature) return;
    setSceneAnimPlaying(false);
    const newClip: SkeletalAnimationClip = {
      id: `clip-${Date.now()}`,
      name: `Anim ${activeArmature.animations.length + 1}`,
      duration: 2.0,
      loop: true,
      interpolation: 'smooth',
      keyframes: [captureArmatureKeyframe(activeArmature, 0)],
    };
    const nextArm: ArmatureData = {
      ...activeArmature,
      animations: [...activeArmature.animations, newClip],
      activeAnimationId: newClip.id,
    };
    setSceneAnimTime(0);
    const nextArms = armaturesRef.current.map((a) => (a.id === nextArm.id ? nextArm : a));
    pushArmatureHistory(nextArms);
    setSceneAnimation((prev) => {
      const exists = prev.tracks.some((tr) => tr.kind === 'armature' && tr.targetId === nextArm.id);
      const tracks = exists
        ? prev.tracks.map((tr) =>
            tr.kind === 'armature' && tr.targetId === nextArm.id ? { ...tr, clipId: newClip.id } : tr
          )
        : [...prev.tracks, createArmatureClipTrack(nextArm, newClip.id)];
      return {
        ...prev,
        duration: Math.max(prev.duration, newClip.duration),
        tracks,
      };
    });
    showToast(`Clip "${newClip.name}" dibuat`);
  }, [activeArmature, pushArmatureHistory, showToast]);

  // Unified 60fps Scene Animation Engine playback loop (skeletal + object + material + modifier + camera)
  useEffect(() => {
    if (!sceneAnimPlaying) return;
    const baseAnim = sceneAnimRef.current;
    const baseArms = armaturesRef.current.map((a) => cloneArmatureData(a));
    const duration = Math.max(0.1, baseAnim.duration);
    const startWall = performance.now();
    const startTime = sceneAnimTimeRef.current >= duration && !baseAnim.loop ? 0 : sceneAnimTimeRef.current;
    let rafId = 0;
    let lastUiUpdate = 0;
    let stopped = false;

    const tick = (now: number) => {
      if (stopped) return;
      const curAnim = sceneAnimRef.current;
      const curDuration = Math.max(0.1, curAnim.duration);
      const elapsed = ((now - startWall) / 1000) * Math.max(0.1, curAnim.speed);
      const rawT = startTime + elapsed;
      const t = curAnim.loop
        ? ((rawT % curDuration) + curDuration) % curDuration
        : Math.min(curDuration, rawT);

      const evaluated = evaluateSceneAnimation(
        curAnim,
        t,
        baseArms,
        objectsRef.current,
        sceneCustomPropertiesRef.current,
        constraintsRef.current
      );
      viewportRef.current?.previewAnimationFrame(evaluated.preview);

      if (now - lastUiUpdate > 65) {
        lastUiUpdate = now;
        setSceneAnimTime(t);
      }

      if (!curAnim.loop && rawT >= curDuration) {
        setSceneAnimTime(curDuration);
        setSceneAnimPlaying(false);
        return;
      }
      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => {
      stopped = true;
      cancelAnimationFrame(rafId);
    };
  }, [sceneAnimPlaying]);

  const handleToggleSceneAnimPlay = useCallback(() => {
    setSceneAnimPlaying((p) => !p);
  }, []);

  const handleScrubSceneAnimTime = useCallback(
    (time: number) => {
      setSceneAnimPlaying(false);
      setSceneAnimTime(time);
      const evaluated = evaluateSceneAnimation(
        sceneAnimRef.current,
        time,
        armaturesRef.current,
        objects,
        sceneCustomPropertiesRef.current,
        constraintsRef.current
      );
      viewportRef.current?.previewAnimationFrame(evaluated.preview);
    },
    [objects]
  );

  const handleResetSceneAnimPreview = useCallback(() => {
    setSceneAnimPlaying(false);
    setSceneAnimTime(0);
    viewportRef.current?.resetAnimationPreview();
    if (activeArmature) {
      viewportRef.current?.previewArmaturePose(activeArmature);
    }
    showToast('Preview animasi dikembalikan ke posisi asal');
  }, [activeArmature, showToast]);

  const handleKeyframeObject = useCallback(() => {
    if (!activeObject) return;
    setSceneAnimPlaying(false);
    const t = sceneAnimTime;
    const currentOrigin: Vec3 = [...(activeObject.origin ?? [0, 0, 0])] as Vec3;
    const existingTrack = sceneAnimation.tracks.find(
      (tr) => tr.kind === 'object' && tr.targetId === activeObject.id
    );
    const baseOrigin: Vec3 | undefined = existingTrack ? existingTrack.baseOrigin : currentOrigin;
    const posOffset: Vec3 = baseOrigin
      ? [
          currentOrigin[0] - baseOrigin[0],
          currentOrigin[1] - baseOrigin[1],
          currentOrigin[2] - baseOrigin[2],
        ]
      : [0, 0, 0];
    const nextRaw = upsertTrackKeyframe(
      sceneAnimation,
      'object',
      activeObject.id,
      activeObject.name,
      {
        time: t,
        object: {
          posOffset,
          rotation: getObjectRotation(activeObject),
          scale: getObjectScale(activeObject),
          visible: activeObject.visible,
        },
      }
    );
    const nextRaw2: SceneAnimationState = existingTrack
      ? nextRaw
      : {
          ...nextRaw,
          tracks: nextRaw.tracks.map((tr) =>
            tr.kind === 'object' && tr.targetId === activeObject.id
              ? { ...tr, baseOrigin }
              : tr
          ),
        };
    const next = syncObjectTracksIntoClip(sceneAnimation, objectsRef.current, activeObject.id, nextRaw2);
    setSceneAnimation(next);
    showToast(`Keyframe transform "${activeObject.name}" disimpan @ ${t.toFixed(2)}s`);
  }, [activeObject, sceneAnimation, sceneAnimTime, showToast]);

  const handleKeyframeMaterial = useCallback(() => {
    if (!activeObject) return;
    setSceneAnimPlaying(false);
    const t = sceneAnimTime;
    const raw = upsertTrackKeyframe(
      sceneAnimation,
      'material',
      activeObject.id,
      `${activeObject.name} (Mat)`,
      {
        time: t,
        material: {
          color: activeObject.color,
          opacity: activeObject.opacity ?? 1,
          roughness: activeObject.roughness,
          metalness: activeObject.metalness,
        },
      }
    );
    setSceneAnimation(syncObjectTracksIntoClip(sceneAnimation, objectsRef.current, activeObject.id, raw));
    showToast(`Keyframe material disimpan @ ${t.toFixed(2)}s`);
  }, [activeObject, sceneAnimation, sceneAnimTime, showToast]);

  const handleKeyframeModifier = useCallback(() => {
    if (!activeObject) return;
    setSceneAnimPlaying(false);
    const t = sceneAnimTime;
    const raw = upsertTrackKeyframe(
      sceneAnimation,
      'modifier',
      activeObject.id,
      `${activeObject.name} (Mod)`,
      {
        time: t,
        modifier: {
          smoothFactor: getSmoothModifierConfig(activeObject).factor,
          shrinkwrapOffset: getShrinkwrapConfig(activeObject).offset,
        },
      }
    );
    setSceneAnimation(syncObjectTracksIntoClip(sceneAnimation, objectsRef.current, activeObject.id, raw));
    showToast(`Keyframe modifier disimpan @ ${t.toFixed(2)}s`);
  }, [activeObject, sceneAnimation, sceneAnimTime, showToast]);

  const handleKeyframeCamera = useCallback(() => {
    setSceneAnimPlaying(false);
    const cam = viewportRef.current?.getCameraState();
    if (!cam) return;
    const t = sceneAnimTime;
    const raw = upsertTrackKeyframe(
      sceneAnimation,
      'camera',
      'active-camera',
      'Kamera',
      {
        time: t,
        camera: {
          position: [...cam.position] as Vec3,
          target: [...cam.target] as Vec3,
        },
      }
    );
    setSceneAnimation(syncSharedTracksIntoActiveAction(raw, objectsRef.current));
    showToast(`Keyframe kamera disimpan @ ${t.toFixed(2)}s`);
  }, [sceneAnimation, sceneAnimTime, showToast]);

  const handleKeyframeShapeKey = useCallback((objectId: string, shapeKeyId: string, value: number) => {
    const target = objects.find((item) => item.id === objectId);
    const shapeKey = target?.mesh.shapeKeys?.find((key) => key.id === shapeKeyId);
    if (!target || !shapeKey) return;
    setSceneAnimPlaying(false);
    const raw = upsertPropertyKeyframe(
      sceneAnimation,
      getShapeKeyAnimationPropertyId(objectId, shapeKeyId),
      target.name + ' · ' + shapeKey.name + ' Value',
      value,
      'number',
      sceneAnimTime
    );
    setSceneAnimation(syncObjectTracksIntoClip(sceneAnimation, objectsRef.current, objectId, raw));
    showToast('Keyframe Shape Key "' + shapeKey.name + '" disimpan @ ' + sceneAnimTime.toFixed(2) + 's');
  }, [objects, sceneAnimation, sceneAnimTime, showToast]);

  const handleKeyframeArmature = handleAddRigKeyframe;

  const handleSelectAnimRigClip = useCallback(
    (armatureId: string, clipId: string) => {
      setArmatures((prev) =>
        prev.map((a) => (a.id === armatureId ? { ...a, activeAnimationId: clipId } : a))
      );
      setSceneAnimation((prev) => {
        const exists = prev.tracks.some((t) => t.kind === 'armature' && t.targetId === armatureId);
        if (exists) {
          return {
            ...prev,
            tracks: prev.tracks.map((t) =>
              t.kind === 'armature' && t.targetId === armatureId ? { ...t, clipId } : t
            ),
          };
        }
        const arm = armaturesRef.current.find((a) => a.id === armatureId);
        if (!arm) return prev;
        return { ...prev, tracks: [...prev.tracks, createArmatureClipTrack(arm, clipId)] };
      });
      setSceneAnimTime(0);
    },
    []
  );

  const handleAddArmatureTrack = useCallback((armatureId: string) => {
    const arm = armaturesRef.current.find((a) => a.id === armatureId);
    if (!arm) return;
    setSceneAnimation((prev) =>
      prev.tracks.some((t) => t.kind === 'armature' && t.targetId === armatureId)
        ? prev
        : { ...prev, tracks: [...prev.tracks, createArmatureClipTrack(arm)] }
    );
    showToast(`Track "${arm.name}" ditambahkan ke timeline`);
  }, [showToast]);

  const handleApplyAnimPreset = useCallback(
    (preset: 'turntable' | 'bounce' | 'float' | 'materialPulse' | 'cameraOrbit' | 'mannequinWalk') => {
      setSceneAnimPlaying(false);
      if (preset === 'mannequinWalk') {
        const existingArm = armaturesRef.current[0];
        if (existingArm) {
          const walkClip = existingArm.animations.find((c) => c.name.toLowerCase().includes('walk')) ?? existingArm.animations[0];
          const clipId = walkClip?.id ?? null;
          setArmatures((prev) =>
            prev.map((a) => (a.id === existingArm.id ? { ...a, activeAnimationId: clipId } : a))
          );
          setSceneAnimation((prev) => {
            const hasOtherTracks = prev.tracks.some(
              (t) => !(t.kind === 'armature' && t.targetId === existingArm.id)
            );
            const clipDur = walkClip?.duration ?? 1.2;
            return {
              ...prev,
              loop: true,
              duration: hasOtherTracks ? Math.max(prev.duration, clipDur) : clipDur,
              tracks: [
                ...prev.tracks.filter((t) => !(t.kind === 'armature' && t.targetId === existingArm.id)),
                createArmatureClipTrack(existingArm, clipId),
              ],
            };
          });
          setSceneAnimTime(0);
          setSceneAnimPlaying(true);
          showToast(`Memutar animasi ${walkClip?.name ?? 'Walk'}`);
          return;
        }
        // Spawn a fresh mannequin + walk animation right away!
        const id = `obj-mannequin-${Date.now()}`;
        const arm = createHumanoidArmature(`rig-${Date.now()}`, 'Humanoid Rig 1');
        const walkClip = arm.animations.find((c) => c.name.toLowerCase().includes('walk')) ?? arm.animations[0];
        arm.activeAnimationId = walkClip?.id ?? null;
        const mesh = createHumanoidMannequinMesh();
        const weights = computeAutoSkinWeights(mesh, arm, 2.2);
        const newObj: SceneObject = {
          id,
          name: `Mannequin ${objects.length + 1}`,
          color: '#cbd5e1',
          visible: true,
          roughness: 0.55,
          metalness: 0.08,
          opacity: 1,
          smoothShading: true,
          mirror: {
            enabled: false,
            axisX: true,
            axisY: false,
            axisZ: false,
            mergeCenter: true,
            mergeThreshold: 0.01,
            bisect: false,
            preventCrossing: true,
            offsetX: 0,
            offsetY: 0,
            offsetZ: 0,
          },
          armature: {
            enabled: true,
            armatureId: arm.id,
            skinningMode: 'linear',
            preserveVolume: false,
            autoWeightFalloff: 2.2,
            weights,
          },
          origin: computeMeshOrigin(mesh),
          mesh,
        };
        setArmatures((prev) => [...prev, arm]);
        setConstraints((prev) => mergeArmatureIKIntoConstraints(prev, [arm]));
        setActiveArmatureId(arm.id);
        pushHistory([...objects, newObj]);
        setActiveObjectId(id);
        setSelectionMode('object');
        setSceneAnimation((prev) => {
          const clipDur = walkClip?.duration ?? 1.2;
          return {
            ...prev,
            loop: true,
            duration: prev.tracks.length > 0 ? Math.max(prev.duration, clipDur) : clipDur,
            tracks: [...prev.tracks, createArmatureClipTrack(arm, arm.activeAnimationId)],
          };
        });
        setSceneAnimTime(0);
        window.setTimeout(() => {
          viewportRef.current?.focusActiveObject();
          setSceneAnimPlaying(true);
        }, 120);
        showToast('Mannequin + Animasi Walk aktif!');
        return;
      }

      if (preset === 'cameraOrbit') {
        const cam = viewportRef.current?.getCameraState();
        const track = createCameraOrbitPreset(activeObject, cam?.position ?? null, Math.max(3, sceneAnimation.duration));
        setSceneAnimation((prev) =>
          syncSharedTracksIntoActiveAction(
            replaceTrackByKindAndTarget(prev, track),
            objectsRef.current
          )
        );
        setSceneAnimTime(0);
        setSceneAnimPlaying(true);
        showToast('Preset Orbit Kamera 360° aktif');
        return;
      }

      if (!activeObject) return;
      const track =
        preset === 'turntable'
          ? createObjectTurntablePreset(activeObject, sceneAnimation.duration)
          : preset === 'bounce'
          ? createObjectBouncePreset(activeObject, 2.0)
          : preset === 'float'
          ? createObjectFloatPreset(activeObject, 3.0)
          : createMaterialPulsePreset(activeObject, 2.4);

      setSceneAnimation((prev) => {
        const raw = replaceTrackByKindAndTarget(prev, track);
        return syncObjectTracksIntoClip(prev, objectsRef.current, activeObject.id, raw);
      });
      setSceneAnimTime(0);
      setSceneAnimPlaying(true);
      showToast(`Preset "${track.name}" aktif`);
    },
    [activeObject, objects, pushHistory, sceneAnimation.duration, showToast]
  );

  const handleDeleteAnimTrack = useCallback((trackId: string) => {
    setSceneAnimPlaying(false);
    setSceneAnimation((prev) => {
      const removed = prev.tracks.find((t) => t.id === trackId);
      const raw: SceneAnimationState = {
        ...prev,
        tracks: prev.tracks.filter((t) => t.id !== trackId),
      };
      if (!removed) return raw;
      const ownerId = getTrackOwnerObjectId(removed, objectsRef.current);
      if (ownerId) {
        return syncObjectTracksIntoClip(prev, objectsRef.current, ownerId, raw);
      }
      return syncSharedTracksIntoActiveAction(raw, objectsRef.current);
    });
    viewportRef.current?.resetAnimationPreview();
    showToast('Channel animasi dihapus');
  }, [showToast]);

  const handleDeleteAnimKeyframe = useCallback((trackId: string, keyframeId: string) => {
    setSceneAnimation((prev) => {
      const target = prev.tracks.find((t) => t.id === trackId);
      const raw = deleteTrackKeyframe(prev, trackId, keyframeId);
      if (!target) return raw;
      const ownerId = getTrackOwnerObjectId(target, objectsRef.current);
      if (ownerId) {
        return syncObjectTracksIntoClip(prev, objectsRef.current, ownerId, raw);
      }
      return syncSharedTracksIntoActiveAction(raw, objectsRef.current);
    });
    showToast('Keyframe dihapus');
  }, [showToast]);

  const handleClearAllAnimTracks = useCallback(() => {
    setSceneAnimPlaying(false);
    setSceneAnimTime(0);
    if (activeObject) {
      setSceneAnimation((prev) => {
        const raw: SceneAnimationState = {
          ...prev,
          tracks: prev.tracks.filter(
            (t) => getTrackOwnerObjectId(t, objectsRef.current) !== activeObject.id
          ),
        };
        return syncObjectTracksIntoClip(prev, objectsRef.current, activeObject.id, raw);
      });
      viewportRef.current?.resetAnimationPreview();
      showToast(`Semua keyframe "${activeObject.name}" dihapus`);
      return;
    }
    setSceneAnimation((prev) =>
      syncSharedTracksIntoActiveAction({ ...prev, tracks: [] }, objectsRef.current)
    );
    viewportRef.current?.resetAnimationPreview();
    showToast('Semua track timeline dihapus');
  }, [activeObject, showToast]);

  const handleSetPropertyKeyframe = useCallback(
    (
      propertyId: string,
      label: string,
      value: AnimatableValue,
      valueType: AnimatableValueType
    ) => {
      setSceneAnimPlaying(false);
      const t = sceneAnimTimeRef.current;
      setSceneAnimation((prev) => {
        const raw = upsertPropertyKeyframe(prev, propertyId, label, value, valueType, t);
        const ownerTrack = raw.tracks.find((tr) => tr.kind === 'property' && tr.targetId === propertyId);
        const ownerId = ownerTrack ? getTrackOwnerObjectId(ownerTrack, objectsRef.current) : null;
        if (ownerId) {
          return syncObjectTracksIntoClip(prev, objectsRef.current, ownerId, raw);
        }
        return syncSharedTracksIntoActiveAction(raw, objectsRef.current);
      });
    },
    []
  );

  const handleTogglePropertyKeyframe = useCallback(
    (
      propertyId: string,
      label: string,
      value: AnimatableValue,
      valueType: AnimatableValueType
    ) => {
      setSceneAnimPlaying(false);
      const t = sceneAnimTimeRef.current;
      const res = togglePropertyKeyframe(sceneAnimRef.current, propertyId, label, value, valueType, t);
      const ownerTrack =
        res.state.tracks.find((tr) => tr.kind === 'property' && tr.targetId === propertyId) ??
        sceneAnimRef.current.tracks.find((tr) => tr.kind === 'property' && tr.targetId === propertyId);
      const ownerId = ownerTrack ? getTrackOwnerObjectId(ownerTrack, objectsRef.current) : null;
      const synced = ownerId
        ? syncObjectTracksIntoClip(sceneAnimRef.current, objectsRef.current, ownerId, res.state)
        : syncSharedTracksIntoActiveAction(res.state, objectsRef.current);
      sceneAnimRef.current = synced;
      setSceneAnimation(synced);
      showToast(
        res.action === 'added'
          ? `Keyframe "${label}" disimpan @ ${t.toFixed(2)}s`
          : `Keyframe "${label}" dihapus @ ${t.toFixed(2)}s`
      );
    },
    [showToast]
  );

  const handleClearPropertyTrack = useCallback(
    (propertyId: string) => {
      setSceneAnimation((prev) => ({
        ...prev,
        tracks: prev.tracks.filter(
          (tr) => !(tr.kind === 'property' && tr.targetId === propertyId)
        ),
      }));
    },
    []
  );

  const handleToggleDrawer = useCallback(
    (tab: DrawerTab) => {
      const nextTab = activeDrawer === tab ? null : tab;
      setActiveDrawer(nextTab);
      if (nextTab) {
        setOpenToolSettings(null);
      }
      if (nextTab !== 'rig' && nextTab !== 'anim') {
        setSceneAnimPlaying(false);
      }
      if (nextTab === 'paint' && activeObject) {
        // Opening the UV editor is a view-only action; UVs are generated only on explicit request.
        setEditMirrorPlane(false);
        setPaintSettings((ps) => ({ ...ps, enabled: true }));
      } else {
        setPaintSettings((ps) => (ps.enabled ? { ...ps, enabled: false } : ps));
      }
      if (nextTab !== 'modifiers') {
        setEditMirrorPlane(false);
      }
    },
    [activeDrawer, activeObject]
  );

  const handleResetScene = useCallback(async () => {
    // Block all persistence effects synchronously so nothing writes back to DB/localStorage during reset.
    suppressPersistAfterResetRef.current = true;
    resetAwaitingBaselineRef.current = true;
    resetBaselineFingerprintRef.current = null;
    setPersistSuppressed(true);

    const init = createInitialObjects();
    setObjects(init);
    const initHist = [cloneSceneObjects(init)];
    setHistory(initHist);
    historyRef.current = initHist;
    setArmatureHistory([[]]);
    armatureHistoryRef.current = [[]];
    setCollectionHistory([[]]);
    collectionHistoryRef.current = [[]];
    setObjectGroupHistory([[]]);
    objectGroupHistoryRef.current = [[]];
    setHistoryIndex(0);
    historyIndexRef.current = 0;
    setActiveObjectId(init[0].id);
    setSelectedObjectIds([init[0].id]);
    setSelectedGroupId(null);
    setCollections([]);
    collectionsRef.current = [];
    setObjectGroups([]);
    objectGroupsRef.current = [];
    setSceneCustomProperties([]);
    setArmatures([]);
    armaturesRef.current = [];
    setActiveArmatureId(null);
    setRigSelection(null);
    setConstraints([]);
    setSceneAnimPlaying(false);
    setSceneAnimTime(0);
    setSceneAnimation(createDefaultSceneAnimation());
    viewportRef.current?.resetAnimationPreview();

    setSelectionMode('face');
    setTransformMode('translate');
    setGizmoOrientation('default');
    setCustomOrientations([]);
    setFixedViewportController(true);
    setPendingTransformMode(null);
    setComboTransformModes([]);
    setSelectionToolMode('single');
    setCursorSelectionSettings({
      trackingMode: 'mouse',
      radius: 38,
      magnet: false,
      magnetMultiSelect: false,
      hideMouse: false,
    });
    setSelectionOnlyVisible(false);
    setSelectionHighlightMode('edges');
    setPanelOpacity(1);
    document.documentElement.style.setProperty('--panel-alpha', '1');
    document.documentElement.style.setProperty('--panel-card-alpha', '1');
    setShadingMode('solid');
    setCameraProjection('perspective');
    setOrbitLocked(false);
    setNavigationOnly(false);
    setDeleteBrushMode(false);
    selectionToolModeBeforeDeleteBrushRef.current = null;
    setSelectedVerts([]);
    setSelectedEdges([]);
    setSelectedFaces([3]);
    setMultiSelect(false);
    setLoopSelect(false);
    setAddIntoActiveMesh(false);
    setDrawMode(false);
    setDrawPrimitiveType('cube');
    setDrawOrientation('camera');
    setDrawModeType('free');
    setDrawSequenceStep(1);
    setFpsVisible(false);
    setActiveDrawer(null);
    setMaterialWorkspaceOpen(false);
    setGeometryWorkspaceOpen(false);
    setHelpOpen(false);
    setReferenceImages([]);
    setPaintSettings({
      enabled: false,
      tool: 'brush',
      color: '#f59e0b',
      size: 24,
      opacity: 1,
      showUvOverlay: true,
    });
    setSmearSettings({
      radius: 85,
      strength: 0.65,
      affectBackfaces: false,
      constantScreenSize: true,
    });
    setProportionalEditing({
      enabled: false,
      radius: 1,
      falloff: 'smooth',
      strength: 1,
      connectedOnly: false,
      projected: false,
      showOverlay: true,
    });
    setBridgeSettings({ segments: 2, twist: 0, bulge: 0 });
    setLoopCutSettings({ cuts: 1, slide: 0.5 });
    setSubdivSettings({ levels: 1 });
    setBevelAmount(0.12);
    setBevelSegments(1);
    setBevelGesturePhase('idle');
    bevelSessionRef.current = null;
    setSlideSession(null);
    slideSessionRef.current = null;
    setPieSettings({ innerEdges: 4, sideEdgesOnly: false });
    setPieSession(null);
    pieSessionRef.current = null;
    setInsetAmount(0.15);
    setVertexDisplay({ size: 1, constantScreenSize: false });
    setOpenToolSettings(null);
    setBridgeSession(null);
    setLoopCutPickMode(false);
    setLoopCutSession(null);
    setEditMirrorPlane(false);
    setEditTransformPoint(false);
    setVertexGroupNewVertexTarget('__auto__');
    setAddonsState(createDefaultAddonsState());
    setAddonGuidedStep(null);

    hasUnsavedChangesRef.current = false;
    savedFingerprintRef.current = null;
    lastSavedCameraRef.current = null;

    await clearAllBrowserStorage();
    showToast('Scene, data block & DB browser berhasil di-reset');
  }, [showToast]);

  const handleLoadProjectFile = useCallback(async (file: File) => {
    const currentCamera = JSON.stringify(viewportRef.current?.getCameraState() ?? null);
    const cameraChanged = lastSavedCameraRef.current !== null && lastSavedCameraRef.current !== currentCamera;
    if ((hasUnsavedChangesRef.current || cameraChanged) && !window.confirm('Project memiliki perubahan yang belum disimpan. Overwrite?')) return;
    try {
      const extension = file.name.toLowerCase().split('.').pop();
      if (extension === 'glb') {
        const loaded = await parseGLBProject(await file.arrayBuffer());
        if (!loaded.length) throw new Error('File GLB tidak memiliki mesh yang dapat diimpor.');
        setObjects(loaded); setActiveObjectId(loaded[0].id); setSelectionMode('object');
        setSelectedVerts([]); setSelectedEdges([]); setSelectedFaces([]);
        const glbHist = [cloneSceneObjects(loaded)];
        setHistory(glbHist); historyRef.current = glbHist;
        setArmatureHistory([[]]); armatureHistoryRef.current = [[]];
        setCollectionHistory([[]]); collectionHistoryRef.current = [[]];
        setObjectGroupHistory([[]]); objectGroupHistoryRef.current = [[]];
        setCollections([]); collectionsRef.current = [];
        setObjectGroups([]); objectGroupsRef.current = [];
        setHistoryIndex(0); historyIndexRef.current = 0;
        setSelectedGroupId(null);
        setBridgeSession(null); setLoopCutSession(null); setLoopCutPickMode(false); setEditMirrorPlane(false);
        setReferenceImages([]);
        setArmatures([]); armaturesRef.current = []; setConstraints([]); setActiveArmatureId(null); setRigSelection(null);
        setSceneAnimPlaying(false); setSceneAnimTime(0); setSceneAnimation(createDefaultSceneAnimation());
        showToast('GLB berhasil dibuka');
      } else if (extension === 'obj') {
        const fileText = await file.text();
        const loaded = parseOBJProject(fileText);
        if (!loaded.length) throw new Error('File OBJ tidak memiliki mesh yang valid.');
        setObjects(loaded); setActiveObjectId(loaded[0].id); setSelectionMode('object');
        setSelectedVerts([]); setSelectedEdges([]); setSelectedFaces([]);
        const objHist = [cloneSceneObjects(loaded)];
        setHistory(objHist); historyRef.current = objHist;
        setArmatureHistory([[]]); armatureHistoryRef.current = [[]];
        setCollectionHistory([[]]); collectionHistoryRef.current = [[]];
        setObjectGroupHistory([[]]); objectGroupHistoryRef.current = [[]];
        setCollections([]); collectionsRef.current = [];
        setObjectGroups([]); objectGroupsRef.current = [];
        setHistoryIndex(0); historyIndexRef.current = 0;
        setSelectedGroupId(null);
        setBridgeSession(null); setLoopCutSession(null); setLoopCutPickMode(false); setEditMirrorPlane(false);
        setReferenceImages([]);
        setArmatures([]); armaturesRef.current = []; setConstraints([]); setActiveArmatureId(null); setRigSelection(null);
        setSceneAnimPlaying(false); setSceneAnimTime(0); setSceneAnimation(createDefaultSceneAnimation());
        showToast('OBJ berhasil dibuka');
      } else if (extension === 'zeliya') {
        const fileText = await file.text();
        const project = JSON.parse(fileText) as { format?: string; version?: number; state?: Record<string, any> };
        const state = project.state;
        if (project.format !== 'zeliya' || !state || !Array.isArray(state.objects) || state.objects.length === 0) throw new Error('File Zeliya tidak valid atau tidak didukung.');
        const loaded = state.objects as SceneObject[];
        setObjects(loaded); setActiveObjectId(state.activeObjectId || loaded[0].id);
        if (state.selectionMode) setSelectionMode(state.selectionMode);
        if (state.transformMode) setTransformMode(state.transformMode);
        if (state.selectionToolMode) setSelectionToolMode(state.selectionToolMode);
        if (typeof state.selectionOnlyVisible === 'boolean') setSelectionOnlyVisible(state.selectionOnlyVisible);
        if (state.shadingMode) setShadingMode(state.shadingMode);
        if (state.cameraProjection) setCameraProjection(state.cameraProjection);
        if (typeof state.orbitLocked === 'boolean') setOrbitLocked(state.orbitLocked);
        if (typeof state.navigationOnly === 'boolean') setNavigationOnly(state.navigationOnly);
        if (typeof state.deleteBrushMode === 'boolean') setDeleteBrushMode(state.deleteBrushMode);
        if (state.pendingTransformMode !== undefined) setPendingTransformMode(state.pendingTransformMode);
        setSelectedVerts(state.selectedVerts || []); setSelectedEdges(state.selectedEdges || []); setSelectedFaces(state.selectedFaces || []);
        setMultiSelect(Boolean(state.multiSelect)); setLoopSelect(Boolean(state.loopSelect)); setAddIntoActiveMesh(Boolean(state.addIntoActiveMesh));
        setDrawMode(Boolean(state.drawMode));
         if (state.drawOrientation === 'camera' || state.drawOrientation === 'world') setDrawOrientation(state.drawOrientation);
         if (Array.isArray(state.customOrientations)) setCustomOrientations(state.customOrientations);
         if (typeof state.gizmoOrientation === 'string') setGizmoOrientation(state.gizmoOrientation as GizmoOrientation);
         if (state.drawPrimitiveType) setDrawPrimitiveType(state.drawPrimitiveType);
         setActiveDrawer(state.activeDrawer || null); setMaterialWorkspaceOpen(Boolean(state.materialWorkspaceOpen)); setGeometryWorkspaceOpen(Boolean(state.geometryWorkspaceOpen));
        setReferenceImages(state.referenceImages || []);
        if (state.paintSettings) setPaintSettings(state.paintSettings); if (state.smearSettings) setSmearSettings(state.smearSettings);
        if (state.bridgeSettings) setBridgeSettings(state.bridgeSettings); if (state.loopCutSettings) setLoopCutSettings(state.loopCutSettings);
        if (state.subdivSettings) setSubdivSettings(state.subdivSettings);
        if (typeof state.bevelAmount === 'number') setBevelAmount(state.bevelAmount); if (typeof state.insetAmount === 'number') setInsetAmount(state.insetAmount);
        if (state.vertexDisplay) setVertexDisplay(state.vertexDisplay); setOpenToolSettings(state.openToolSettings || null);
        setBridgeSession(state.bridgeSession || null); setLoopCutPickMode(Boolean(state.loopCutPickMode));
        setLoopCutSession(state.loopCutSession || null); setEditMirrorPlane(Boolean(state.editMirrorPlane));
        setRigSelection(null);
        const loadedArms = Array.isArray(state.armatures) ? (state.armatures as ArmatureData[]) : [];
        const loadedGroups = Array.isArray(state.objectGroups) ? (state.objectGroups as ObjectGroup[]) : [];
        setObjectGroups(loadedGroups);
        if (Array.isArray(state.armatures)) {
          setArmatures(loadedArms);
          setActiveArmatureId(
            state.activeArmatureId ?? (loadedArms.length > 0 ? loadedArms[0].id : null)
          );
        } else {
          setArmatures([]);
          setActiveArmatureId(null);
        }
        const loadedCst = Array.isArray(state.constraints) ? (state.constraints as ConstraintDefinition[]) : [];
        setConstraints(mergeArmatureIKIntoConstraints(loadedCst, loadedArms));
        setSceneAnimPlaying(false); setSceneAnimTime(0);
        if (state.sceneAnimation && Array.isArray(state.sceneAnimation.tracks)) {
          setSceneAnimation({ ...createDefaultSceneAnimation(), ...state.sceneAnimation });
        } else {
          setSceneAnimation(createDefaultSceneAnimation());
        }
        setAddonsState(mergeAddonsState(state.addonsState));
        const loadedHistory = Array.isArray(state.history) && state.history.length ? state.history : [cloneSceneObjects(loaded)];
        const loadedIdx = typeof state.historyIndex === 'number' ? Math.min(state.historyIndex, loadedHistory.length - 1) : loadedHistory.length - 1;
        const loadedArmHistory =
          Array.isArray(state.armatureHistory) && state.armatureHistory.length === loadedHistory.length
            ? (state.armatureHistory as ArmatureData[][])
            : loadedHistory.map(() => loadedArms.map((a) => cloneArmatureData(a)));
        const loadedCols = Array.isArray(state.collections) ? (state.collections as SceneCollection[]) : [];
        setCollections(loadedCols);
        collectionsRef.current = loadedCols;
        const loadedColHistory =
          Array.isArray(state.collectionHistory) && state.collectionHistory.length === loadedHistory.length
            ? (state.collectionHistory as SceneCollection[][])
            : loadedHistory.map(() => loadedCols.map((c) => ({ ...c })));
        const loadedGrpHistory =
          Array.isArray(state.objectGroupHistory) && state.objectGroupHistory.length === loadedHistory.length
            ? (state.objectGroupHistory as ObjectGroup[][])
            : loadedHistory.map(() => loadedGroups.map((g) => ({ ...g })));
        setHistory(loadedHistory);
        historyRef.current = loadedHistory;
        setArmatureHistory(loadedArmHistory);
        armatureHistoryRef.current = loadedArmHistory;
        setCollectionHistory(loadedColHistory);
        collectionHistoryRef.current = loadedColHistory;
        setObjectGroupHistory(loadedGrpHistory);
        objectGroupHistoryRef.current = loadedGrpHistory;
        setHistoryIndex(loadedIdx);
        historyIndexRef.current = loadedIdx;
        if (Array.isArray(state.dataBlocks)) await replaceDataBlocks(state.dataBlocks);
        if (state.camera) window.setTimeout(() => { viewportRef.current?.setCameraState(state.camera); lastSavedCameraRef.current = JSON.stringify(state.camera); }, 120);
        showToast('Project Zeliya berhasil dibuka');
      } else throw new Error('Format tidak didukung. Pilih file .glb, .zeliya, atau .obj.');
      if (extension === 'obj') lastSavedCameraRef.current = JSON.stringify(viewportRef.current?.getCameraState() ?? null);
      hasUnsavedChangesRef.current = false; savedFingerprintRef.current = null;
    } catch (error) { showToast(error instanceof Error ? error.message : 'Gagal membuka project'); }
  }, [showToast]);

  const handleSaveZeliya = useCallback((fileName: string) => {
    const project = {
      format: 'zeliya',
      version: 1,
      savedAt: new Date().toISOString(),
      application: 'Zeliya',
      state: {
        objects, activeObjectId, selectionMode, transformMode, selectionToolMode,
        selectionOnlyVisible, shadingMode, cameraProjection,
        camera: viewportRef.current?.getCameraState() ?? null,
        orbitLocked, navigationOnly, deleteBrushMode, pendingTransformMode,
        selectedVerts, selectedEdges, selectedFaces,
        multiSelect, loopSelect, addIntoActiveMesh, drawMode, drawPrimitiveType, drawOrientation, gizmoOrientation, customOrientations, activeDrawer,
        materialWorkspaceOpen, geometryWorkspaceOpen, referenceImages, paintSettings, smearSettings,
        bridgeSettings, loopCutSettings, subdivSettings, bevelAmount, insetAmount,
        vertexDisplay, openToolSettings, bridgeSession, loopCutPickMode, loopCutSession, editMirrorPlane,
        armatures, activeArmatureId, collections, objectGroups, constraints, sceneAnimation, addonsState,
        history, armatureHistory, collectionHistory, objectGroupHistory, historyIndex, dataBlocks: getDataBlocksSnapshot(),
      },
    };
    const blob = new Blob([JSON.stringify(project)], { type: 'application/vnd.zeliya.project+json' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `${fileName || 'untitled'}.zeliya`;
    document.body.appendChild(anchor);
    anchor.click();
    document.body.removeChild(anchor);
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    savedFingerprintRef.current = projectFingerprint;
    lastSavedCameraRef.current = JSON.stringify(project.state.camera);
    hasUnsavedChangesRef.current = false;
    showToast('Project Zeliya berhasil disimpan');
  }, [objects, activeObjectId, selectionMode, transformMode, selectionToolMode, selectionOnlyVisible,
    shadingMode, cameraProjection, orbitLocked, navigationOnly,
    deleteBrushMode, pendingTransformMode, selectedVerts, selectedEdges, selectedFaces, multiSelect, loopSelect, addIntoActiveMesh,
    drawMode, drawPrimitiveType, drawOrientation, gizmoOrientation, customOrientations, activeDrawer, materialWorkspaceOpen, geometryWorkspaceOpen, referenceImages, paintSettings, smearSettings,
    bridgeSettings, loopCutSettings, subdivSettings, bevelAmount, insetAmount, vertexDisplay,
    openToolSettings, bridgeSession, loopCutPickMode, loopCutSession, editMirrorPlane,
    armatures, activeArmatureId, constraints, sceneAnimation, addonsState, history, historyIndex, projectFingerprint, showToast]);

  const handleToggleAddon = useCallback((addonId: string, enabled: boolean) => {
    setAddonsState((prev) => ({
      ...prev,
      [addonId]: {
        ...(prev[addonId] ?? {}),
        enabled,
      },
    }));
    showToast(enabled ? 'Add-on diaktifkan' : 'Add-on dinonaktifkan');
  }, [showToast]);

  const handleUpdateAddonSettings = useCallback((addonId: string, settings: Record<string, unknown>) => {
    setAddonsState((prev) => ({
      ...prev,
      [addonId]: {
        enabled: prev[addonId]?.enabled ?? true,
        settings,
      },
    }));
  }, []);

  const handleAddonCreateOrUpdateObject = useCallback((payload: AddonObjectPayload): string => {
    const existing = payload.targetObjectId
      ? objects.find((o) => o.id === payload.targetObjectId)
      : undefined;
    const baseColor = payload.color ?? existing?.color ?? '#ffffff';

    if (existing) {
      const updated: SceneObject = {
        ...existing,
        name: payload.name,
        mesh: payload.mesh,
        origin: computeMeshOrigin(payload.mesh),
        color: baseColor,
        roughness: payload.roughness ?? existing.roughness,
        metalness: payload.metalness ?? existing.metalness,
        smoothShading: payload.smoothShading ?? existing.smoothShading,
        textureDataUrl: 'textureDataUrl' in payload ? payload.textureDataUrl : existing.textureDataUrl,
        ...(payload.materialNodes ? { materialNodes: payload.materialNodes } : {}),
        ...(payload.materialLinks ? { materialLinks: payload.materialLinks } : {}),
        ...(payload.geometryNodes ? { geometryNodes: payload.geometryNodes } : {}),
        ...(payload.geometryLinks ? { geometryLinks: payload.geometryLinks } : {}),
        ...(payload.geometryNodeBlockId ? { geometryNodeBlockId: payload.geometryNodeBlockId } : {}),
        ...(payload.geometryOutputRole ? { geometryOutputRole: payload.geometryOutputRole } : {}),
        ...(payload.geometryNodesMod ? { geometryNodesMod: payload.geometryNodesMod } : {}),
        ...(payload.sourceAddonId ? { sourceAddonId: payload.sourceAddonId } : {}),
      };
      pushHistory(objects.map((o) => (o.id === existing.id ? updated : o)));
      if (payload.selectAfter !== false) {
        setActiveObjectId(existing.id);
        setSelectionMode('object');
        setSelectedVerts([]);
        setSelectedEdges([]);
        setSelectedFaces([]);
      }
      if (payload.toastMessage) showToast(payload.toastMessage);
      return existing.id;
    }

    const newId = `obj-${Date.now()}-${Math.floor(Math.random() * 1000)}`;
    const defaultMat = createDefaultMaterialGraph(baseColor);
    const newObj: SceneObject = {
      id: newId,
      name: payload.name,
      mesh: payload.mesh,
      origin: computeMeshOrigin(payload.mesh),
      color: baseColor,
      roughness: payload.roughness ?? 0.85,
      metalness: payload.metalness ?? 0.02,
      materialNodes: payload.materialNodes ?? defaultMat.materialNodes,
      materialLinks: payload.materialLinks ?? defaultMat.materialLinks,
      ...(payload.geometryNodes ? { geometryNodes: payload.geometryNodes } : {}),
      ...(payload.geometryLinks ? { geometryLinks: payload.geometryLinks } : {}),
      ...(payload.geometryNodeBlockId ? { geometryNodeBlockId: payload.geometryNodeBlockId } : {}),
      ...(payload.geometryOutputRole ? { geometryOutputRole: payload.geometryOutputRole } : {}),
      ...(payload.geometryNodesMod ? { geometryNodesMod: payload.geometryNodesMod } : {}),
      ...(payload.sourceAddonId ? { sourceAddonId: payload.sourceAddonId } : {}),
      opacity: 1,
      mirror: createDefaultMirrorConfig(),
      subdivide: createDefaultSubdivide(),
      smoothMod: createDefaultSmoothModifier(),
      shrinkwrap: createDefaultShrinkwrap(),
      smoothShading: payload.smoothShading ?? false,
      visible: true,
      textureDataUrl: payload.textureDataUrl,
    };
    pushHistory([...objects, newObj]);
    if (payload.selectAfter !== false) {
      setActiveObjectId(newId);
      setSelectionMode('object');
      setSelectedVerts([]);
      setSelectedEdges([]);
      setSelectedFaces([]);
    }
    if (payload.toastMessage) showToast(payload.toastMessage);
    return newId;
  }, [objects, pushHistory, showToast]);

  const handleAddonBatchCreateOrUpdateObjects = useCallback((payloads: AddonObjectPayload[]): string[] => {
    if (payloads.length === 0) return [];
    let nextObjects = [...objects];
    const resultIds: string[] = [];
    let selectId: string | undefined;
    let lastToast: string | undefined;

    payloads.forEach((payload, idx) => {
      const existingIdx = payload.targetObjectId
        ? nextObjects.findIndex((o) => o.id === payload.targetObjectId)
        : -1;
      const existing = existingIdx >= 0 ? nextObjects[existingIdx] : undefined;
      const baseColor = payload.color ?? existing?.color ?? '#ffffff';

      const resolvedParentId =
        payload.parentId !== undefined
          ? payload.parentId
          : payload.parentIndex !== undefined && payload.parentIndex >= 0 && payload.parentIndex < resultIds.length
          ? resultIds[payload.parentIndex]
          : undefined;

      if (existing) {
        const updated: SceneObject = {
          ...existing,
          name: payload.name,
          mesh: payload.mesh,
          origin: computeMeshOrigin(payload.mesh),
          color: baseColor,
          roughness: payload.roughness ?? existing.roughness,
          metalness: payload.metalness ?? existing.metalness,
          smoothShading: payload.smoothShading ?? existing.smoothShading,
          textureDataUrl: 'textureDataUrl' in payload ? payload.textureDataUrl : existing.textureDataUrl,
          ...(payload.materialNodes ? { materialNodes: payload.materialNodes } : {}),
          ...(payload.materialLinks ? { materialLinks: payload.materialLinks } : {}),
          ...(payload.geometryNodes ? { geometryNodes: payload.geometryNodes } : {}),
          ...(payload.geometryLinks ? { geometryLinks: payload.geometryLinks } : {}),
          ...(payload.geometryNodeBlockId ? { geometryNodeBlockId: payload.geometryNodeBlockId } : {}),
          ...(payload.geometryOutputRole ? { geometryOutputRole: payload.geometryOutputRole } : {}),
          ...(payload.geometryNodesMod ? { geometryNodesMod: payload.geometryNodesMod } : {}),
          ...(resolvedParentId && resolvedParentId !== existing.id ? { parentId: resolvedParentId } : {}),
          ...(payload.collectionId !== undefined ? { collectionId: payload.collectionId } : {}),
          ...(payload.sourceAddonId ? { sourceAddonId: payload.sourceAddonId } : {}),
        };
        nextObjects = nextObjects.map((o, i) => (i === existingIdx ? updated : o));
        resultIds.push(existing.id);
        if (payload.selectAfter !== false) selectId = existing.id;
      } else {
        const newId = `obj-${Date.now()}-${idx}-${Math.floor(Math.random() * 1000)}`;
        const defaultMat = createDefaultMaterialGraph(baseColor);
        const newObj: SceneObject = {
          id: newId,
          name: payload.name,
          mesh: payload.mesh,
          origin: computeMeshOrigin(payload.mesh),
          color: baseColor,
          roughness: payload.roughness ?? 0.85,
          metalness: payload.metalness ?? 0.02,
          materialNodes: payload.materialNodes ?? defaultMat.materialNodes,
          materialLinks: payload.materialLinks ?? defaultMat.materialLinks,
          ...(payload.geometryNodes ? { geometryNodes: payload.geometryNodes } : {}),
          ...(payload.geometryLinks ? { geometryLinks: payload.geometryLinks } : {}),
          ...(payload.geometryNodeBlockId ? { geometryNodeBlockId: payload.geometryNodeBlockId } : {}),
          ...(payload.geometryOutputRole ? { geometryOutputRole: payload.geometryOutputRole } : {}),
          ...(payload.geometryNodesMod ? { geometryNodesMod: payload.geometryNodesMod } : {}),
          ...(resolvedParentId && resolvedParentId !== newId ? { parentId: resolvedParentId } : {}),
          ...(payload.collectionId !== undefined ? { collectionId: payload.collectionId } : {}),
          ...(payload.sourceAddonId ? { sourceAddonId: payload.sourceAddonId } : {}),
          opacity: 1,
          mirror: createDefaultMirrorConfig(),
          subdivide: createDefaultSubdivide(),
          smoothMod: createDefaultSmoothModifier(),
          shrinkwrap: createDefaultShrinkwrap(),
          smoothShading: payload.smoothShading ?? false,
          visible: true,
          textureDataUrl: payload.textureDataUrl,
        };
        nextObjects.push(newObj);
        resultIds.push(newId);
        if (payload.selectAfter !== false) selectId = newId;
      }
      if (payload.toastMessage) lastToast = payload.toastMessage;
    });

    pushHistory(nextObjects);
    if (selectId) {
      setActiveObjectId(selectId);
      setSelectionMode('object');
      setSelectedVerts([]);
      setSelectedEdges([]);
      setSelectedFaces([]);
    }
    if (lastToast) showToast(lastToast);
    return resultIds;
  }, [objects, pushHistory, showToast]);

  const handleCommitGeometryGraph = useCallback((
    targetObjectId: string,
    nodes: GeometryNode[],
    links: GeometryLink[],
    options?: {
      blockId?: string;
      applyToSharedBlock?: boolean;
      toastMessage?: string;
    }
  ) => {
    const targetObj = objects.find((o) => o.id === targetObjectId);
    if (!targetObj) return;
    const sharedBlockId = options?.blockId ?? targetObj.geometryNodeBlockId;
    const syncAll = Boolean(options?.applyToSharedBlock && sharedBlockId);
    const usesBase = graphUsesBaseGeometry(nodes);
    const evaluated = !usesBase
      ? evaluateGeometryNodeGraph(nodes, links, targetObj.mesh, { faceGroups: targetObj.faceGroups })
      : null;

    // Non-destructive modifier update: store graph & enable modifier without overwriting base mesh.
    const nextObjects = objects.map((obj) => {
      const shouldUpdate = syncAll
        ? obj.geometryNodeBlockId === sharedBlockId
        : obj.id === targetObjectId;
      if (!shouldUpdate) return obj;
      const prevCfg = getGeometryNodesModifierConfig(obj);
      const role = obj.geometryOutputRole ?? 'primary';
      const evalMesh = evaluated
        ? role === 'secondary'
          ? evaluated.secondary
          : evaluated.primary
        : null;
      const nextBaseOrigin = !usesBase
        ? prevCfg.baseOrigin ??
          (evalMesh && evalMesh.vertices.length > 0
            ? computeMeshOrigin(evalMesh)
            : getObjectOrigin(obj))
        : undefined;
      const nextMod: GeometryNodesModifierConfig = {
        enabled: true,
        ...(sharedBlockId ? { blockId: sharedBlockId } : {}),
        ...(nextBaseOrigin ? { baseOrigin: nextBaseOrigin } : {}),
      };
      return {
        ...obj,
        geometryNodes: nodes,
        geometryLinks: links,
        geometryNodesMod: nextMod,
        ...(sharedBlockId ? { geometryNodeBlockId: sharedBlockId } : {}),
      };
    });

    pushHistory(nextObjects);
    if (options?.toastMessage) showToast(options.toastMessage);
  }, [objects, pushHistory, showToast]);

  const handleUpdateGeometryNodesMod = useCallback(
    (patch: Partial<GeometryNodesModifierConfig>, targetObjectId?: string) => {
      const targetId = targetObjectId ?? activeObject?.id;
      if (!targetId) return;
      const targetObj = objects.find((o) => o.id === targetId);
      if (!targetObj) return;
      const curr = getGeometryNodesModifierConfig(targetObj);
      const nextEnabled = patch.enabled ?? curr.enabled;

      // Turning on a modifier on an object without a graph initializes a blank non-destructive graph.
      if (nextEnabled && (!targetObj.geometryNodes || targetObj.geometryNodes.length === 0)) {
        const blank = createBlankGeometryNodeGraph();
        const next = objects.map((o) =>
          o.id === targetId
            ? {
                ...o,
                geometryNodes: blank.nodes,
                geometryLinks: blank.links,
                geometryNodesMod: { ...curr, ...patch, enabled: true },
              }
            : o
        );
        pushHistory(next);
        showToast('Geometry Nodes Modifier ditambahkan');
        return;
      }

      const next = objects.map((o) => {
        if (o.id !== targetId) return o;
        const prevCfg = getGeometryNodesModifierConfig(o);
        const usesBase = graphUsesBaseGeometry(o.geometryNodes);
        const fallbackBaseOrigin =
          !usesBase && !prevCfg.baseOrigin && !patch.baseOrigin
            ? getObjectOrigin(o)
            : prevCfg.baseOrigin;
        return {
          ...o,
          geometryNodesMod: {
            ...prevCfg,
            ...patch,
            ...(fallbackBaseOrigin ? { baseOrigin: fallbackBaseOrigin } : {}),
          },
        };
      });
      pushHistory(next);
    },
    [activeObject, objects, pushHistory, showToast]
  );

  const handleApplyGeometryNodesMod = useCallback(
    (targetObjectId?: string) => {
      const targetId = targetObjectId ?? activeObject?.id;
      if (!targetId) return;
      const targetObj = objects.find((o) => o.id === targetId);
      if (!targetObj || !targetObj.geometryNodes?.length) return;
      const currCfg = getGeometryNodesModifierConfig(targetObj);
      if (!currCfg.enabled) return;

      const bakeMirror = Boolean(
        targetObj.mirror.enabled &&
          (targetObj.mirror.axisX || targetObj.mirror.axisY || targetObj.mirror.axisZ)
      );
      const origin = getObjectOrigin(targetObj);
      const baseInput = bakeMirror
        ? applyMirrorModifier(targetObj.mesh, targetObj.mirror, origin)
        : targetObj.mesh;
      const geoNodes = targetObj.geometryNodes;
      const geoLinks = targetObj.geometryLinks ?? [];
      const heavy = isHeavyGeometryGraph(geoNodes);

      void runWithLoading(
        {
          label: 'Menerapkan Geometry Nodes',
          detail: `Menyiapkan ${geoNodes.length} node…`,
          progress: 5,
          delayMs: heavy ? 0 : 120,
        },
        async (report) => {
          await evaluateGeometryNodeGraphAsync(geoNodes, geoLinks, baseInput, {
            faceGroups: targetObj.faceGroups,
            onProgress: ({ progress, label, detail }) => report(progress, detail, label),
          });
          const baked = applyGeometryNodesModifier(
            baseInput,
            geoNodes,
            geoLinks,
            targetObj.geometryOutputRole ?? 'primary',
            origin,
            currCfg.baseOrigin,
            targetObj.faceGroups
          );
          if (!baked || baked.vertices.length === 0) {
            showToast('Output Geometry Nodes kosong — sambungkan ke Group Output');
            return;
          }

          const next = objects.map((o) =>
            o.id === targetId
              ? {
                  ...o,
                  mesh: baked,
                  origin: computeMeshOrigin(baked),
                  ...(bakeMirror
                    ? {
                        mirror: {
                          ...o.mirror,
                          enabled: false,
                          offsetX: 0,
                          offsetY: 0,
                          offsetZ: 0,
                        },
                      }
                    : {}),
                  geometryNodesMod: { enabled: false },
                  geometryNodeBlockId: undefined,
                  geometryOutputRole: undefined,
                }
              : o
          );
          pushHistory(next);
          setSelectedVerts([]);
          setSelectedEdges([]);
          setSelectedFaces([]);
          showToast('Geometry Nodes Modifier diterapkan permanen');
        }
      );
    },
    [activeObject, objects, pushHistory, runWithLoading, showToast]
  );

  const handleRemoveGeometryNodesMod = useCallback(
    (targetObjectId?: string) => {
      const targetId = targetObjectId ?? activeObject?.id;
      if (!targetId) return;
      const next = objects.map((o) =>
        o.id === targetId
          ? {
              ...o,
              geometryNodes: undefined,
              geometryLinks: undefined,
              geometryNodesMod: undefined,
              geometryNodeBlockId: undefined,
              geometryOutputRole: undefined,
            }
          : o
      );
      pushHistory(next);
      showToast('Geometry Nodes Modifier dihapus (mesh dasar tetap utuh)');
    },
    [activeObject, objects, pushHistory, showToast]
  );

  const handleOpenGeometryNodes = useCallback((objectId?: string) => {
    if (objectId && objects.some((o) => o.id === objectId)) {
      setActiveObjectId(objectId);
      setSelectionMode('object');
      setSelectedVerts([]);
      setSelectedEdges([]);
      setSelectedFaces([]);
    }
    setActiveDrawer(null);
    setMaterialWorkspaceOpen(false);
    setGeometryWorkspaceOpen(true);
    setEditMirrorPlane(false);
    setPaintSettings((ps) => (ps.enabled ? { ...ps, enabled: false } : ps));
  }, [objects]);

  const handleExportObj = useCallback((fileName: string) => {
    const exportList = objects
      .filter((o) => o.visible)
      .map((o) => ({
        name: o.name,
        mesh: evaluateObjectModifiers(o, objects, undefined, armatures).mesh,
      }));
    const objContent = exportMeshesToOBJ(exportList);
    const blob = new Blob([objContent], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${fileName || 'forma3d-model'}.obj`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    showToast('File OBJ berhasil diunduh');
  }, [objects, armatures, showToast]);

  // Keep the editor hidden until every persisted project source has finished restoring.
  const startupReady = dataBlocksReady && referenceImagesLoaded && autoSaveReady;
  const startupProgress = !dataBlocksReady ? 18
    : !referenceImagesLoaded ? 42
    : !autoSaveReady ? 76
    : 100;
  const startupLabel = !dataBlocksReady ? 'Memuat data blocks...'
    : !referenceImagesLoaded ? 'Memuat gambar referensi...'
    : !autoSaveReady ? 'Memulihkan project terakhir...'
    : 'Menyiapkan viewport...';

  const activeModifierCount = useMemo(() => {
    if (!activeObject) return 0;
    return (
      (activeObject.mirror.enabled ? 1 : 0) +
      (getGeometryNodesModifierConfig(activeObject).enabled ? 1 : 0) +
      (getSubdivideConfig(activeObject).enabled ? 1 : 0) +
      (getSmoothModifierConfig(activeObject).enabled ? 1 : 0) +
      (getLaplacianSmoothConfig(activeObject).enabled ? 1 : 0) +
      (getShrinkwrapConfig(activeObject).enabled ? 1 : 0) +
      (getCurveModifierConfig(activeObject).enabled && getCurveModifierConfig(activeObject).curveObjectId ? 1 : 0) +
      (getArmatureModifierConfig(activeObject).enabled ? 1 : 0)
    );
  }, [activeObject]);

  const hasSelection = useMemo(() => {
    if (selectionMode === 'bone') return rigSelection?.kind === 'bone';
    if (selectionMode === 'object') {
      return Boolean(selectedGroupId || selectedObject || rigSelection?.kind === 'armature');
    }
    if (selectionMode === 'group') {
      return Boolean(selectedObject || rigSelection?.kind === 'armature');
    }
    if (selectionMode === 'vertex') return selectedVerts.length > 0;
    if (selectionMode === 'edge') return selectedEdges.length > 0;
    return selectedFaces.length > 0;
  }, [selectionMode, rigSelection, selectedGroupId, selectedObject, selectedVerts, selectedEdges, selectedFaces]);

  const selectionSummary = useMemo(() => {
    if (selectionMode === 'bone') {
      if (rigSelection?.kind !== 'bone') return 'Pilih bone';
      const arm = armatures.find((a) => a.id === rigSelection.armatureId);
      const bone = arm?.bones.find((b) => b.id === rigSelection.boneId);
      return bone ? `Bone: ${bone.name}` : 'Bone dipilih';
    }
    if (selectionMode === 'object' && selectedGroupId) {
      const grp = objectGroups.find((g) => g.id === selectedGroupId);
      const count =
        objects.filter((o) => o.groupId === selectedGroupId).length +
        armatures.filter((a) => a.groupId === selectedGroupId).length;
      return grp ? `Group: ${grp.name} (${count} item)` : 'Group dipilih';
    }
    if (selectionMode === 'object' && rigSelection?.kind === 'armature') {
      const arm = armatures.find((a) => a.id === rigSelection.armatureId);
      return arm ? `Armature: ${arm.name}` : 'Armature dipilih';
    }
    if (selectionMode === 'group') {
      const grp = objectGroups.find((g) => g.id === selectedGroupId);
      if (rigSelection?.kind === 'armature') {
        const arm = armatures.find((a) => a.id === rigSelection.armatureId);
        return grp && arm ? `${grp.name} › ${arm.name}` : 'Armature dipilih';
      }
      if (selectedObject) {
        return grp ? `${grp.name} › ${selectedObject.name}` : selectedObject.name;
      }
      return grp ? `Group: ${grp.name} · Pilih isi` : 'Pilih isi group';
    }
    if (!selectedObject) return '';
    if (selectionMode === 'object') {
      if (isEmptyObject(selectedObject)) {
        return `${selectedObject.name} · ${selectedObject.ikLink ? 'IK Empty' : 'Empty'}`;
      }
      return `${selectedObject.name} · ${selectedObject.mesh.vertices.length}v ${selectedObject.mesh.faces.length}f`;
    }
    if (selectionMode === 'vertex') return `${selectedVerts.length} Vert dipilih`;
    if (selectionMode === 'edge') return `${selectedEdges.length} Edge dipilih`;
    return `${selectedFaces.length} Face dipilih`;
  }, [selectedObject, selectedGroupId, objectGroups, objects, selectionMode, rigSelection, armatures, selectedVerts, selectedEdges, selectedFaces]);

  const handleCameraPreset = (preset: CameraPreset) => {
    viewportRef.current?.setCameraPreset(preset);
  };

  const handleToggleFullscreen = async () => {
    try {
      if (document.fullscreenElement) {
        await document.exitFullscreen();
      } else if (document.documentElement.requestFullscreen) {
        await document.documentElement.requestFullscreen({ navigationUI: 'hide' });
      }
    } catch {
      // Fullscreen can be restricted by the browser or installed-app mode.
    }
  };

  const handleEnterEditor = async () => {
    await handleToggleFullscreen();
    setStartupEntered(true);
  };

  const handleEnterEditorWithoutFullscreen = () => {
    setStartupEntered(true);
  };

  const handleForceResetFromLoading = async () => {
    suppressPersistAfterResetRef.current = true;
    await clearAllBrowserStorage();
    window.location.reload();
  };

  if (!startupReady) {
    return (
      <div
        className="fixed inset-0 z-[99999] flex min-h-[100dvh] items-center justify-center bg-[#111318] px-7 text-slate-100"
        role="status"
        aria-live="polite"
        aria-label="Memuat Zeliya3D"
      >
        <div className="w-full max-w-xs">
          <div className="mb-8 flex items-center justify-center">
            <div className="flex h-16 w-16 items-center justify-center rounded-2xl border border-orange-400/30 bg-orange-500/10 text-3xl font-bold text-orange-400">
              Z
            </div>
          </div>
          <div className="mb-2 flex items-center justify-between text-sm">
            <span className="font-semibold tracking-wide">Zeliya3D</span>
            <span className="font-mono text-xs text-slate-400">{startupProgress}%</span>
          </div>
          <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-700/70">
            <div
              className="h-full rounded-full bg-orange-500 transition-[width] duration-500 ease-out"
              style={{ width: `${startupProgress}%` }}
            />
          </div>
          <p className="mt-3 text-center text-xs text-slate-400">{startupLabel}</p>
          <button
            type="button"
            onClick={() => void handleForceResetFromLoading()}
            className="mt-6 flex min-h-[42px] w-full items-center justify-center rounded-xl border border-white/10 bg-[#1b2029] px-4 text-xs font-semibold text-slate-300 transition hover:bg-[#252c38] hover:text-white active:scale-[0.98]"
          >
            Reset Scene
          </button>
        </div>
      </div>
    );
  }

  if (startupReady && !startupEntered) {
    return (
      <div
        className="fixed inset-0 z-[99999] flex min-h-[100dvh] items-center justify-center bg-[#111318] px-7 text-slate-100"
        role="dialog"
        aria-modal="true"
        aria-label="Siap membuka Zeliya3D"
      >
        <div className="w-full max-w-xs text-center">
          <div className="mb-7 flex items-center justify-center">
            <div className="flex h-20 w-20 items-center justify-center rounded-3xl border border-orange-400/30 bg-orange-500/10 text-4xl font-bold text-orange-400">
              Z
            </div>
          </div>
          <h1 className="text-xl font-semibold tracking-wide">Zeliya3D siap</h1>
          <p className="mt-3 text-sm leading-relaxed text-slate-400">
            Project berhasil dimuat. Pilih cara membuka editor.
          </p>
          <button
            type="button"
            onClick={handleEnterEditor}
            className="mt-8 flex min-h-14 w-full items-center justify-center gap-3 rounded-xl bg-orange-500 px-5 py-4 text-base font-bold text-white shadow-lg shadow-orange-950/30 transition active:scale-[0.98] hover:bg-orange-400"
          >
            <span>⛶</span>
            Enter Full Screen
          </button>
          <button
            type="button"
            onClick={handleEnterEditorWithoutFullscreen}
            className="mt-3 flex min-h-12 w-full items-center justify-center rounded-xl border border-white/15 bg-white/5 px-5 py-3 text-sm font-semibold text-slate-200 transition active:scale-[0.98] hover:bg-white/10"
          >
            Enter tanpa Full Screen
          </button>
          <p className="mt-4 text-[11px] text-slate-500">
            Full Screen bisa diubah kapan saja melalui tombol di top bar editor.
          </p>
        </div>
      </div>
    );
  }

  return (
    <AnimationPropertyProvider
      animation={sceneAnimation}
      time={sceneAnimTime}
      playing={sceneAnimPlaying}
      onSetKeyframe={handleSetPropertyKeyframe}
      onToggleKeyframe={handleTogglePropertyKeyframe}
      onClearTrack={handleClearPropertyTrack}
    >
      <div className="w-full h-full flex flex-col bg-[#111318] text-slate-100 overflow-hidden">
      <TopBar
        selectionMode={selectionMode}
        boneModeActive={
          rigSelection?.kind === 'armature' ||
          rigSelection?.kind === 'bone' ||
          selectionMode === 'bone'
        }
        groupModeActive={Boolean(selectedGroupId) || selectionMode === 'group'}
        emptyModeActive={Boolean(selectedObject && isEmptyObject(selectedObject))}
        curveModeActive={Boolean(selectedObject && isCurveObject(selectedObject))}
        curveEditActive={Boolean(curveEditMode && selectedObject && isCurveObject(selectedObject))}
        curveDrawActive={curveDrawMode}
        onCurveModeAction={(mode) => {
          if (mode === 'object') {
            setCurveDrawMode(false);
            setCurveEditMode(false);
            setSelectionMode('object');
          } else if (mode === 'edit') {
            const nextEdit = !curveEditMode || curveDrawMode;
            setCurveDrawMode(false);
            setCurveEditMode(nextEdit);
            if (nextEdit && selectedObject?.curveData) {
              setCurveToolSettings((prev) => ({
                ...prev,
                geometryEnabled: selectedObject.curveData!.geometry.enabled,
                profile: selectedObject.curveData!.geometry.profile,
                depth: selectedObject.curveData!.geometry.depth,
                extrude: selectedObject.curveData!.geometry.extrude,
                resolution: selectedObject.curveData!.resolution ?? 10,
                cyclic: selectedObject.curveData!.cyclic,
              }));
            }
          } else if (mode === 'draw') {
            handleStartDrawCurve();
          }
        }}
        curveSkinModeActive={Boolean(activeCurveSkinParent)}
        curveSkinEditActive={Boolean(curveSkinEditMode && selectedObject && isCurveSkinObject(selectedObject))}
        curveSkinDrawActive={Boolean(curveSkinEditMode && curveSkinPenTool === 'draw' && selectedObject && isCurveSkinObject(selectedObject))}
        curveSkinChildMeshEditActive={Boolean(activeCurveSkinChildParent)}
        onCurveSkinModeAction={(mode) => {
          if (activeCurveSkinChildParent) {
            setActiveObjectId(activeCurveSkinChildParent.id);
            setSelectedObjectIds([activeCurveSkinChildParent.id]);
            setSelectedVerts([]);
            setSelectedEdges([]);
            setSelectedFaces([]);
          }
          if (mode === 'object') {
            setCurveSkinEditMode(false);
            setSelectionMode('object');
          } else if (mode === 'edit') {
            setSelectionMode('object');
            setCurveSkinEditMode(true);
            setCurveSkinPenTool('select');
          } else if (mode === 'draw') {
            setSelectionMode('object');
            setCurveSkinEditMode(true);
            setCurveSkinPenTool('draw');
          }
        }}
        shadingMode={shadingMode}
        gizmoOrientation={gizmoOrientation}
        customOrientations={customOrientations}
        activeObject={activeObject}
        selectedFaces={selectedFaces}
        onChangeGizmoOrientation={setGizmoOrientation}
        onCreateCustomOrientation={(req: CreateCustomOrientationRequest) => {
          const targetObj = objects.find((o) => o.id === req.objectId);
          if (!targetObj) return;
          let created: CustomTransformOrientation | null = null;
          if (req.kind === 'object') {
            created = createCustomOrientationFromObject(targetObj, req.name);
          } else if (req.kind === 'faces') {
            created = createCustomOrientationFromFaces(targetObj, req.faceIds, req.name);
          } else if (req.kind === 'faceGroup') {
            created = createCustomOrientationFromFaceGroup(targetObj, req.faceGroupId, req.name);
          }
          if (!created) {
            showToast('Gagal membuat Transform Orientation dari sumber yang dipilih');
            return;
          }
          setCustomOrientations((prev) => [...prev, created!]);
          setGizmoOrientation(makeCustomOrientationKey(created.id));
          showToast(`Orientasi "${created.name}" dibuat & diaktifkan`);
        }}
        onDeleteCustomOrientation={(id: string) => {
          setCustomOrientations((prev) => prev.filter((o) => o.id !== id));
          if (getCustomOrientationId(gizmoOrientation) === id) {
            setGizmoOrientation('default');
          }
          showToast('Transform Orientation dihapus');
        }}
        onRenameCustomOrientation={(id: string, name: string) => {
          setCustomOrientations((prev) =>
            prev.map((o) => (o.id === id ? { ...o, name } : o))
          );
        }}
        onToggleCustomOrientationLive={(id: string) => {
          setCustomOrientations((prev) =>
            prev.map((o) => {
              if (o.id !== id) return o;
              const nextLive = o.live === false;
              const snapshot = nextLive
                ? o.quaternion
                : resolveCustomOrientationQuaternion(o, objects);
              return { ...o, live: nextLive, quaternion: snapshot };
            })
          );
        }}
        canUndo={historyIndex > 0}
        canRedo={historyIndex < history.length - 1}
        onChangeSelectionMode={handleChangeSelectionMode}
        onOpenVertexSettings={() => handleOpenToolSettings('vertex')}
        onCycleShading={handleCycleShading}
        onUndo={handleUndo}
        onRedo={handleRedo}
        onExportObj={handleExportObj}
        onSaveZeliya={handleSaveZeliya}
        onLoadFile={handleLoadProjectFile}
        isFullscreen={isFullscreen}
        onToggleFullscreen={handleToggleFullscreen}
      />

      {/* Central Unobstructed 3D Viewport */}
      <main className="relative flex-1 min-h-0 w-full">
        <Viewport3D
          ref={viewportRef}
          objects={viewportObjects}
          activeObjectId={activeObjectId}
          selectedObjectIds={selectedObjectIds}
          selectedGroupId={selectedGroupId}
          selectionMode={selectionMode}
          selectionToolMode={selectionToolMode}
          cursorSelectionSettings={cursorSelectionSettings}
          selectionOnlyVisible={selectionOnlyVisible}
          deleteBrushMode={deleteBrushMode}
          transformMode={transformMode}
          comboTransformModes={comboTransformModes}
          onSwitchComboPrimary={(mode) => handleChangeTransformMode(mode, { keepCombo: true })}
          pendingTransformMode={pendingTransformMode}
          onConfirmPendingTransform={handleConfirmPendingTransform}
          gizmoOrientation={gizmoOrientation}
          customOrientations={customOrientations}
          shadingMode={shadingMode}
          cameraProjection={cameraProjection}
          fixedViewportController={fixedViewportController}
          orbitLocked={orbitLocked}
          navigationOnly={navigationOnly}
          loopCutPickMode={loopCutPickMode}
          editMirrorPlane={editMirrorPlane}
          editTransformPoint={editTransformPoint}
          selectedVerts={selectedVerts}
          selectedEdges={selectedEdges}
          selectedFaces={selectedFaces}
          multiSelect={multiSelect}
          loopSelect={loopSelect}
          paintSettings={paintSettings}
          drawMode={drawMode}
          drawOrientation={drawOrientation}
          drawModeType={drawModeType}
          drawPrimitiveType={drawPrimitiveType}
          fpsVisible={fpsVisible}
          collections={collections}
          selectionHighlightMode={selectionHighlightMode}
          onDrawSequenceStepChange={setDrawSequenceStep}
          bevelGesturePhase={bevelGesturePhase}
          onBevelPinchUpdate={handleBevelPinchUpdate}
          onBevelGestureStepComplete={handleBevelGestureStepComplete}
          slideActive={Boolean(slideSession)}
          onSlideDragDelta={handleSlideDragDelta}
          pieSession={pieSession}
          onLivePieRotate={handlePieRotate}
          onCommitPieRotate={handlePieRotate}
          smearSettings={smearSettings}
          proportionalEditing={proportionalEditing}
          snapSettings={snapSettings}
          vertexDisplay={vertexDisplay}
          referenceImages={referenceImages}
          onSelectObject={handleSelectObject}
          onDeselectObject={handleDeselectObject}
          onUpdateSelection={handleUpdateSelection}
          onBrushDelete={handleBrushDelete}
          onPickLoopCutEdge={handlePickLoopCutEdge}
          onLiveMeshChange={handleLiveMeshChange}
          onCommitMeshTransform={handleCommitMeshTransform}
          onLiveMirrorOffset={handleLiveMirrorOffset}
          onCommitMirrorOffset={handleCommitMirrorOffset}
          onLiveObjectOrigin={handleLiveObjectOrigin}
          onCommitObjectOrigin={handleCommitObjectOrigin}
          onCommitTexture={handleCommitTexture}
          onDrawObject={handleDrawObject}
          armatures={armatures}
          objectGroups={objectGroups}
          activeArmatureId={activeArmatureId}
          rigMode={armatures.length > 0 && !paintSettings.enabled && !drawMode}
          rigDrawerOpen={activeDrawer === 'rig'}
          rigSelection={rigSelection}
          onSelectRig={handleSelectRig}
          onLiveArmatureChange={handleLiveArmatureChange}
          onCommitArmatureChange={handleCommitArmatureChange}
          curveDrawMode={curveDrawMode}
          curveEditMode={curveEditMode && isCurveObject(selectedObject)}
          bezierPenTool={bezierPenTool}
          curveToolSettings={curveToolSettings}
          onCommitCurveStroke={handleCommitCurveStroke}
          onLiveMoveCurvePoint={handleLiveMoveCurvePoint}
          onLiveMoveCurveHandle={handleLiveMoveCurveHandle}
          onLiveConvertCurvePointDrag={handleLiveConvertCurvePointDrag}
          onConvertCurvePoint={handleConvertCurvePoint}
          onAddCurvePoint={handleAddCurvePoint}
          onDeleteCurvePoint={handleDeleteCurvePoint}
          onCommitCurvePointMove={handleCommitCurvePointMove}
          curveSkinEditMode={Boolean(curveSkinEditMode && selectedObject && isCurveSkinObject(selectedObject))}
          curveSkinPenTool={curveSkinPenTool}
          selectedCurveSkinNodeId={selectedCurveSkinNodeId}
          selectedCurveSkinSegmentId={selectedCurveSkinSegmentId}
          curveSkinSurfaceSnap={curveSkinSettings.surfaceSnap}
          curveSkinSurfaceOffset={curveSkinSettings.surfaceOffset}
          onSelectCurveSkinNode={handleSelectCurveSkinNode}
          onSelectCurveSkinSegment={handleSelectCurveSkinSegment}
          onCommitCurveSkinStroke={handleCommitCurveSkinStroke}
          onLiveMoveCurveSkinNode={handleLiveMoveCurveSkinNode}
          onLiveMoveCurveSkinHandle={handleLiveMoveCurveSkinHandle}
          onCommitCurveSkinMove={handleCommitCurveSkinMove}
          onAddCurveSkinNode={handleAddCurveSkinNode}
          onDeleteCurveSkinNode={handleDeleteCurveSkinNode}
          onDeleteCurveSkinSegment={handleDeleteCurveSkinSegment}
          onConvertCurveSkinNode={handleConvertCurveSkinNode}
          hideVolume={hideVolume}
          extrudeCurveBounds={extrudeCurveBounds}
          curveBoundPickActive={Boolean(curveBoundPickTarget)}
          onPickCurveBoundObject={handlePickCurveBoundObject}
          onCameraOrientationChange={handleCameraOrientationChange}
        />

        {curveBoundPickTarget && (
          <div className="pointer-events-auto absolute top-14 left-1/2 -translate-x-1/2 z-[99980] max-w-[calc(100vw-24px)]">
            <div
              className={`flex items-center gap-2 pl-3 pr-1.5 py-1.5 rounded-full bg-[#181c24]/95 border shadow-xl backdrop-blur-md ${
                curveBoundPickTarget.owner === 'pie'
                  ? 'border-fuchsia-400/70 text-fuchsia-100'
                  : 'border-amber-400/70 text-amber-100'
              }`}
            >
              <Pipette className="w-4 h-4 shrink-0" />
              <span className="text-xs font-semibold whitespace-nowrap">
                Ketuk Curve · {getCurveBoundSlotLabel(curveBoundPickTarget.slot)}
                <span className="ml-1.5 text-[10px] font-normal text-slate-300">
                  ({curveBoundPickTarget.owner === 'pie' ? 'Pie' : 'Extrude'})
                </span>
              </span>
              <button
                type="button"
                onClick={handleCancelCurveBoundPick}
                className="min-h-[30px] px-2.5 rounded-full bg-white/10 hover:bg-white/20 text-[11px] font-semibold text-white shrink-0"
              >
                Batal
              </button>
            </div>
          </div>
        )}

        {hideVolume.mode !== 'off' && !curveDrawMode && !curveEditMode && (
          <ViewportHideBar
            config={hideVolume}
            onChange={(patch) => setHideVolume((prev) => ({ ...prev, ...patch }))}
            onCenterOnActive={
              selectedObject
                ? () => {
                    const o = getObjectOrigin(selectedObject);
                    setHideVolume((prev) => ({
                      ...prev,
                      position: [o[0], o[1], o[2]],
                    }));
                  }
                : undefined
            }
          />
        )}

        {(curveSkinEditMode && selectedObject && isCurveSkinObject(selectedObject) && selectedObject.curveSkinData) && (
          <>
            <CurveSkinEditBar
              mode={curveSkinPenTool === 'draw' ? 'draw' : 'edit'}
              settings={{
                ...curveSkinSettings,
                resolution: selectedObject.curveSkinData.resolution ?? curveSkinSettings.resolution,
              }}
              nodeCount={selectedObject.curveSkinData.nodes.length}
              segmentCount={selectedObject.curveSkinData.segments.length}
              junctionCount={
                selectedObject.curveSkinData.nodes.filter(
                  (n) => getCurveSkinNodeDegree(selectedObject.curveSkinData!, n.id) >= 3
                ).length
              }
              selectedSegmentActive={Boolean(selectedCurveSkinSegmentId)}
              onUpdateSettings={handleUpdateCurveSkinSettings}
              onToggleMode={(m) => setCurveSkinPenTool(m === 'draw' ? 'draw' : 'select')}
            />
            <CurveSkinMeshShelf
              hasSelectedSegment={Boolean(selectedCurveSkinSegmentId)}
              activePrimitive={
                selectedCurveSkinSegmentId
                  ? selectedObject.curveSkinData.segments.find((s) => s.id === selectedCurveSkinSegmentId)?.skinPrimitive
                  : undefined
              }
              onSelectPrimitive={handlePlaceCurveSkinPrimitive}
            />
          </>
        )}

        {(curveDrawMode || (curveEditMode && isCurveObject(selectedObject))) && (
          <ViewportCurveBar
            mode={curveDrawMode ? 'draw' : 'edit'}
            settings={curveToolSettings}
            pointCount={isCurveObject(selectedObject) ? selectedObject?.curveData?.points.length : undefined}
            onUpdateSettings={handleUpdateCurveToolSettings}
            onToggleMode={
              isCurveObject(selectedObject)
                ? (m) => {
                    setCurveDrawMode(m === 'draw');
                    setCurveEditMode(m === 'edit');
                  }
                : undefined
            }
            onDone={() => {
              setCurveDrawMode(false);
              setCurveEditMode(false);
            }}
            onCancel={
              curveDrawMode
                ? () => {
                    setCurveDrawMode(false);
                  }
                : undefined
            }
          />
        )}

        <SequenceStepEdit active={drawMode && drawModeType === 'sequence'} variant="viewport" step={drawSequenceStep} steps={2} title="Draw" instruction={drawSequenceStep === 1 ? "Seret untuk menentukan lebar dan panjang alas objek." : "Seret ke atas atau bawah untuk menentukan tinggi objek."} />
        <SequenceStepEdit active={openToolSettings === 'bevel'} variant="viewport" step={bevelGesturePhase === 'segments' ? 2 : 1} steps={2} title="Bevel" instruction={bevelGesturePhase === 'segments' ? 'Cubit atau renggangkan dua jari untuk mengatur jumlah segmen.' : 'Cubit atau renggangkan dua jari untuk mengatur lebar bevel.'} />
        <SequenceStepEdit active={Boolean(addonGuidedStep)} variant="viewport" step={addonGuidedStep?.step ?? 1} steps={addonGuidedStep?.steps ?? 2} title={addonGuidedStep?.title ?? ''} instruction={addonGuidedStep?.instruction ?? ''} />

        <GestureOverlay
          active={gestureModeActive && openToolSettings !== 'gesture'}
          suspended={navigationOnly}
          templates={gestureTemplates}
          smartSnapAxis={gestureSmartSnap}
          onToggleSmartSnapAxis={() => setGestureSmartSnap((v) => !v)}
          onExit={() => setGestureModeActive(false)}
          onHitFaceAtPoint={(x, y) => viewportRef.current?.hitFaceAtScreenPoint(x, y) ?? null}
          onHitElementAtPoint={(x, y, target) =>
            viewportRef.current?.hitElementAtScreenPoint(x, y, target) ?? null
          }
          onHitElementsAlongLine={(pts, target) =>
            viewportRef.current?.hitElementsAlongScreenLine(pts, target) ?? null
          }
          onProjectAxisCandidates={(pt, normal) =>
            viewportRef.current?.projectAxisCandidates(pt, normal) ?? []
          }
          onConfirm={handleConfirmGesture}
        />

        {!drawMode && !paintSettings.enabled && !curveDrawMode && !curveEditMode && !(curveSkinEditMode && isCurveSkinObject(selectedObject)) && !gestureModeActive && (
          <ViewportSnapBar
            snapSettings={snapSettings}
            onChangeSnap={(patch) => setSnapSettings((prev) => ({ ...prev, ...patch }))}
            autoMergeSettings={autoMergeSettings}
            onChangeAutoMerge={(patch) =>
              setAutoMergeSettings((prev) => ({ ...prev, ...patch }))
            }
            onManualMergeByDistance={handleManualMergeByDistance}
            isEditMode={
              selectionMode === 'vertex' ||
              selectionMode === 'edge' ||
              selectionMode === 'face'
            }
            hasActiveMesh={Boolean(activeObject && !isEmptyObject(activeObject))}
          />
        )}

        {drawMode && (
          <div className="absolute top-2.5 left-1/2 -translate-x-1/2 z-20 flex items-center gap-3 px-3 py-2 rounded-xl bg-[#161920]/95 border border-amber-500/40 shadow-lg">
            <span className="text-xs font-medium text-amber-100">
              {drawModeType === 'sequence'
                ? `Step ${drawSequenceStep}/2 · ${drawSequenceStep === 1 ? 'Gambar alas 2D' : 'Tentukan tinggi'} · Surface/Camera`
                : `Seret untuk menggambar ${drawPrimitiveType} · ${drawOrientation === 'world' ? 'World Axis' : 'Camera'}`}{' '}
              {addIntoActiveMesh && activeObject ? `ke ${activeObject.name}` : 'sebagai objek baru'}
            </span>
            <button
              type="button"
              onClick={() => setDrawMode(false)}
              className="min-h-[32px] px-2.5 rounded-lg text-xs font-semibold bg-white/10 hover:bg-white/20 text-slate-100"
            >
              Batal
            </button>
          </div>
        )}

        {/* Quiet top-left selection readout */}
        {selectionSummary && (
          <div className="pointer-events-none absolute top-2.5 left-3 z-10 text-xs font-medium text-slate-300 font-mono-num">
            {editTransformPoint
              ? 'Edit Transform Point · Seret panah gizmo untuk memindah origin lokal'
              : editMirrorPlane
              ? 'Geser Bidang Mirror · Seret panah gizmo 3D'
              : pieSession
              ? `Pie Tool · ${Math.round(pieSession.angleDeg)}° · Engsel #${pieSession.hingeIndex + 1}`
              : slideSession
              ? `${slideSession.mode === 'vertex' ? 'Slide Vertex' : 'Slide Edge'} · ${Math.round(slideSession.factor * 100)}%`
              : bevelGesturePhase !== 'idle'
              ? `Bevel Live · Width ${bevelAmount.toFixed(3)} · Seg ${bevelSegments}`
              : activeDrawer === 'rig'
              ? activeArmature
                ? rigSelection?.kind === 'bone'
                  ? `Rig Pose · Bone: ${activeArmature.bones.find((b) => b.id === rigSelection.boneId)?.name ?? rigSelection.boneId}`
                  : rigSelection?.kind === 'ikTarget'
                  ? `Rig IK · Target: ${activeArmature.ikChains.find((c) => c.id === rigSelection.ikId)?.name ?? rigSelection.ikId}`
                  : rigSelection?.kind === 'ikPole'
                  ? `Rig IK · Pole: ${activeArmature.ikChains.find((c) => c.id === rigSelection.ikId)?.name ?? rigSelection.ikId}`
                  : `Rig Mode · ${activeArmature.name} · Ketuk bone/IK`
                : 'Rig Mode · Buat Humanoid Preset atau Mannequin'
              : activeDrawer === 'anim'
              ? `${sceneAnimPlaying ? '▶ Action Berjalan' : 'Action Timeline'} · ${sceneAnimTime.toFixed(2)}s / ${sceneAnimation.duration.toFixed(1)}s`
              : loopCutPickMode
              ? 'Loop Cut · Ketuk Edge yang ingin dipotong'
              : paintSettings.enabled
              ? `Paint 3D Aktif · ${activeObject?.name ?? ''}`
              : transformMode === 'smear'
              ? `Smear Aktif · ${activeObject?.name ?? ''} · ${smearSettings.radius}px`
              : selectionSummary}
          </div>
        )}

        {/* Top-Right Compact Touch Camera Presets & Projection Toggle */}
        <div className="absolute top-2 right-2 z-20 flex max-w-[calc(100%-1rem)] items-center gap-0.5 overflow-x-auto no-scrollbar bg-[#161920]/90 border border-white/10 rounded-lg p-0">
          {(
            [
              { id: 'persp', label: 'Perspektif' },
              { id: 'front', label: 'Depan' },
              { id: 'back', label: 'Belakang' },
              { id: 'left', label: 'Kiri' },
              { id: 'right', label: 'Kanan' },
              { id: 'top', label: 'Atas' },
              { id: 'bottom', label: 'Bawah' },
            ] as { id: CameraPreset; label: string }[]
          ).map((cam) => (
              <button
                key={cam.id}
                type="button"
                onClick={() => handleCameraPreset(cam.id)}
                title={cam.id === 'persp' ? 'World Gizmo / Perspektif' : cam.label}
                aria-label={cam.id === 'persp' ? 'World Gizmo / View Perspektif' : `View ${cam.label}`}
                className={`${
                  cam.id === 'persp' ? 'w-7 h-7' : 'w-6 h-6'
                } min-h-0 p-0 m-0 rounded-md flex items-center justify-center text-slate-200 hover:bg-white/10 active:bg-amber-500 active:text-slate-950 transition-colors shrink-0`}
              >
                {cam.id === 'persp' ? (
                  <WorldAxisGizmo ref={worldGizmoRef} size={26} />
                ) : (
                  <ViewportIcon pos={cam.id} size={24} />
                )}
              </button>
          ))}
          <div className="w-px h-4 bg-white/10 mx-0" />
          <button
            type="button"
            onClick={() => {
              const nextProj: CameraProjection =
                cameraProjection === 'perspective' ? 'orthographic' : 'perspective';
              setCameraProjection(nextProj);
              showToast(
                nextProj === 'orthographic'
                  ? 'Kamera: Orthogonal (Ortho)'
                  : 'Kamera: Perspektif (Persp)'
              );
            }}
            title="Ubah Perspektif / Orthogonal"
            className={`min-h-[34px] px-2.5 rounded-lg text-[11px] font-semibold transition-colors whitespace-nowrap ${
              cameraProjection === 'orthographic'
                ? 'bg-amber-500 text-slate-950'
                : 'bg-[#222630] text-slate-200 hover:bg-white/10'
            }`}
          >
            {cameraProjection === 'orthographic' ? 'Ortho' : 'Persp'}
          </button>
          <button
            type="button"
            onClick={() => {
              setOrbitLocked((locked) => !locked);
              showToast(orbitLocked ? 'Orbit kamera dibuka' : 'Orbit kamera dikunci');
            }}
            title={orbitLocked ? 'Buka kunci orbit kamera' : 'Kunci orbit kamera'}
            aria-label={orbitLocked ? 'Buka kunci orbit kamera' : 'Kunci orbit kamera'}
            aria-pressed={orbitLocked}
            className={`min-w-[36px] min-h-[36px] rounded-lg flex items-center justify-center transition-colors shrink-0 ${
              orbitLocked
                ? 'bg-amber-500 text-slate-950'
                : 'text-slate-200 hover:bg-white/10'
            }`}
          >
            {orbitLocked ? <Lock className="w-4 h-4" /> : <Unlock className="w-4 h-4" />}
          </button>
          <button
            type="button"
            onClick={() => viewportRef.current?.focusActiveObject()}
            title="Fokus Objek"
            aria-label="Fokus Objek"
            className="min-w-[34px] min-h-[34px] rounded-lg text-slate-200 hover:bg-white/10 flex items-center justify-center"
          >
            <Focus className="w-3.5 h-3.5" />
          </button>
        </div>

        {/* Bright orange edge around the entire screen when Navigation Only mode is active */}
        {navigationOnly && (
          <div
            aria-hidden="true"
            className="pointer-events-none fixed inset-0 z-[99985] border-[3px] border-orange-500 shadow-[inset_0_0_26px_rgba(249,115,22,0.6),inset_0_0_6px_rgba(255,159,64,0.85)]"
          />
        )}

        <button
          type="button"
          onClick={() => {
            setNavigationOnly((enabled) => !enabled);
            showToast(
              navigationOnly
                ? 'Interaksi tool viewport aktif'
                : 'Mode navigasi viewport · tool dinonaktifkan'
            );
          }}
          title={navigationOnly ? 'Aktifkan interaksi tool viewport' : 'Navigasi saja'}
          aria-label={navigationOnly ? 'Aktifkan interaksi tool viewport' : 'Navigasi saja'}
          aria-pressed={navigationOnly}
          className={`absolute ${
            showViewportAnimSlider && !drawMode && !paintSettings.enabled ? 'bottom-12' : 'bottom-3'
          } left-3 z-[99990] h-10 w-10 rounded-xl border flex items-center justify-center shadow-lg transition-colors ${
            navigationOnly
              ? 'bg-orange-500 text-slate-950 border-orange-300 shadow-[0_0_16px_rgba(249,115,22,0.7)]'
              : 'bg-[#161920]/90 text-slate-200 border-white/15 hover:bg-[#222630]'
          }`}
        >
          <MousePointer2 className="w-4 h-4" />
        </button>

        {/* Non-blocking Toast Banner */}
        {toast && (
          <div
            className={`pointer-events-none absolute ${
              showViewportAnimSlider && !drawMode && !paintSettings.enabled ? 'bottom-12' : 'bottom-3'
            } left-1/2 -translate-x-1/2 z-30 px-4 py-2 rounded-xl bg-[#1c212b] border border-amber-500/40 text-xs font-medium text-slate-100 shadow-lg max-w-[90vw] text-center`}
          >
            {toast}
          </div>
        )}

        {/* Ultra-thin Viewport Animation Slider (Animation Clips ONLY, never Actions) */}
        {showViewportAnimSlider && !drawMode && !paintSettings.enabled && (
          <ViewportAnimSlider
            clip={activeViewportAnimClip}
            armatures={armatures}
            fallbackDuration={sceneAnimation.duration}
            playing={sceneAnimPlaying}
            time={sceneAnimTime}
            autoKey={sceneAnimation.autoKey}
            onTogglePlay={handleViewportAnimTogglePlay}
            onStop={handleViewportAnimStop}
            onToggleAutoKey={handleToggleAutoKey}
            onScrub={handleViewportAnimScrub}
          />
        )}
      </main>

      <BottomDock
        selectionMode={selectionMode}
        pendingTransformMode={pendingTransformMode}
        selectionToolMode={selectionToolMode}
        cursorSelectionSettings={cursorSelectionSettings}
        selectionOnlyVisible={selectionOnlyVisible}
        transformMode={transformMode}
        comboTransformModes={comboTransformModes}
        onSetComboTransformModes={handleSetComboTransformModes}
        fixedViewportController={fixedViewportController}
        onToggleFixedViewportController={() => setFixedViewportController((enabled) => !enabled)}
        multiSelect={multiSelect}
        loopSelect={loopSelect}
        activeDrawer={activeDrawer}
        materialWorkspaceOpen={materialWorkspaceOpen}
        onOpenMaterialWorkspace={() => { setActiveDrawer(null); setGeometryWorkspaceOpen(false); setHelpOpen(false); setMaterialWorkspaceOpen(true); setEditMirrorPlane(false); setPaintSettings((ps) => ps.enabled ? { ...ps, enabled: false } : ps); }}
        geometryWorkspaceOpen={geometryWorkspaceOpen}
        onOpenGeometryWorkspace={() => { setHelpOpen(false); handleOpenGeometryNodes(); }}
        helpOpen={helpOpen}
        onOpenHelp={() => { setActiveDrawer(null); setMaterialWorkspaceOpen(false); setGeometryWorkspaceOpen(false); setHelpOpen((open) => !open); }}
        activeModifierCount={activeModifierCount}
        activeConstraintCount={constraints.filter((c) => c.enabled).length}
        armatureCount={armatures.length}
        animTrackCount={sceneAnimation.tracks.length}
        enabledAddonCount={countEnabledAddons(addonsState)}
        paintEnabled={paintSettings.enabled}
        refCount={referenceImages.length}
        hasSelection={hasSelection}
        deleteBrushMode={deleteBrushMode}
        canDeleteObject={Boolean(activeObject)}
        openToolSettings={openToolSettings}
        bridgeSession={bridgeSession}
        bridgeSettings={bridgeSettings}
        loopCutPickMode={loopCutPickMode}
        loopCutSession={loopCutSession}
        loopCutSettings={loopCutSettings}
        subdivSettings={subdivSettings}
        bevelAmount={bevelAmount}
        bevelSegments={bevelSegments}
        bevelGesturePhase={bevelGesturePhase}
        insetAmount={insetAmount}
        onUpdateBevelAmount={handleUpdateBevelAmount}
        onUpdateBevelSegments={handleUpdateBevelSegments}
        onUpdateInsetAmount={setInsetAmount}
        onBevel={handleBevel}
        onCancelBevel={handleCancelBevel}
        onInset={handleInset}
        onApplySmoothTool={handleApplySmoothTool}
        slideSession={slideSession}
        onStartSlide={handleStartSlide}
        onUpdateSlide={handleUpdateSlide}
        onCommitSlide={handleCommitSlide}
        onCancelSlide={handleCancelSlide}
        pieSettings={pieSettings}
        pieSession={pieSession}
        onStartPie={handleStartPie}
        onUpdatePieSettings={handleUpdatePieSettings}
        onUpdatePieAngle={handleUpdatePieAngle}
        onCyclePieHinge={handleCyclePieHinge}
        onApplyPie={handleApplyPie}
        onCancelPie={handleCancelPie}
        extrudeCurveBounds={extrudeCurveBounds}
        onUpdateExtrudeCurveBounds={setExtrudeCurveBounds}
        curveBoundPickTarget={curveBoundPickTarget}
        onStartCurveBoundPick={handleStartCurveBoundPick}
        onCancelCurveBoundPick={handleCancelCurveBoundPick}
        curveEditActive={Boolean(curveEditMode && selectedObject && isCurveObject(selectedObject))}
        activeCurveType={
          selectedObject && isCurveObject(selectedObject)
            ? selectedObject.curveData?.type
            : undefined
        }
        bezierPenTool={bezierPenTool}
        onChangeBezierPenTool={setBezierPenTool}
        onConvertActiveCurveToBezier={handleConvertActiveCurveToBezier}
        onExitCurveEdit={() => {
          setCurveEditMode(false);
          setCurveDrawMode(false);
          setBezierPenTool('edit');
        }}
        onAddCurveSkin={handleAddCurveSkin}
        curveSkinEditActive={Boolean(curveSkinEditMode && selectedObject && isCurveSkinObject(selectedObject))}
        curveSkinPenTool={curveSkinPenTool}
        onChangeCurveSkinPenTool={setCurveSkinPenTool}
        smearSettings={smearSettings}
        proportionalEditing={proportionalEditing}
        onUpdateProportionalEditing={(patch) => setProportionalEditing((prev) => ({ ...prev, ...patch }))}
        vertexDisplay={vertexDisplay}
        vertexGroups={activeObject?.vertexGroups ?? [{ id: 'default', name: 'Default', vertexIds: [], hidden: false, isDefault: true }]}
        vertexGroupCollections={activeObject?.vertexGroupCollections ?? []}
        activeVertexGroupCollectionId={activeObject?.activeVertexGroupCollectionId}
        vertexGroupNewVertexTarget={vertexGroupNewVertexTarget}
        onVertexGroupNewVertexTargetChange={setVertexGroupNewVertexTarget}
        onActiveVertexGroupCollectionChange={(collectionId) => {
          if (!activeObject) return;
          const cols = activeObject.vertexGroupCollections ?? [];
          const nextId = collectionId && cols.some((c) => c.id === collectionId) ? collectionId : undefined;
          pushHistory(
            objects.map((obj) =>
              obj.id === activeObject.id
                ? { ...obj, activeVertexGroupCollectionId: nextId }
                : obj
            )
          );
          setSelectedVerts([]); setSelectedEdges([]); setSelectedFaces([]);
          const label = nextId ? cols.find((c) => c.id === nextId)?.name ?? 'Collection' : 'Default (Root)';
          showToast(`For Editing Case: ${label}`);
        }}
        onCreateVertexGroupCollection={(name, parentCollectionId) => {
          if (!activeObject) return;
          const cols = activeObject.vertexGroupCollections ?? [];
          const newCol: VertexGroupCollection = {
            id: createUniqueId('vgc'),
            name,
            collapsed: false,
            parentCollectionId: parentCollectionId || undefined,
          };
          pushHistory(
            objects.map((obj) =>
              obj.id === activeObject.id
                ? {
                    ...obj,
                    vertexGroupCollections: [...cols, newCol],
                    activeVertexGroupCollectionId: newCol.id,
                  }
                : obj
            )
          );
          showToast(`Collection Vertex Group "${name}" dibuat`);
        }}
        onToggleVertexGroupCollectionCollapsed={(collectionId) => {
          if (!activeObject) return;
          const cols = activeObject.vertexGroupCollections ?? [];
          setObjects((prev) =>
            prev.map((obj) =>
              obj.id === activeObject.id
                ? {
                    ...obj,
                    vertexGroupCollections: cols.map((c) =>
                      c.id === collectionId ? { ...c, collapsed: !c.collapsed } : c
                    ),
                  }
                : obj
            )
          );
        }}
        onDeleteVertexGroupCollection={(collectionId) => {
          if (!activeObject) return;
          const cols = activeObject.vertexGroupCollections ?? [];
          const target = cols.find((c) => c.id === collectionId);
          const nextCols = cols
            .filter((c) => c.id !== collectionId)
            .map((c) =>
              c.parentCollectionId === collectionId
                ? { ...c, parentCollectionId: target?.parentCollectionId }
                : c
            );
          const nextGroups = ensureVertexGroups(activeObject.vertexGroups).map((g) =>
            g.collectionId === collectionId ? { ...g, collectionId: undefined } : g
          );
          const nextActive =
            activeObject.activeVertexGroupCollectionId === collectionId
              ? undefined
              : activeObject.activeVertexGroupCollectionId;
          pushHistory(
            objects.map((obj) =>
              obj.id === activeObject.id
                ? {
                    ...obj,
                    vertexGroupCollections: nextCols,
                    vertexGroups: nextGroups,
                    activeVertexGroupCollectionId: nextActive,
                  }
                : obj
            )
          );
          if (target) showToast(`Collection "${target.name}" dihapus (group dipindah ke Root)`);
        }}
        onMoveVertexGroupToCollection={(groupId, collectionId) => {
          if (!activeObject) return;
          const groups = ensureVertexGroups(activeObject.vertexGroups);
          pushHistory(
            objects.map((obj) =>
              obj.id === activeObject.id
                ? {
                    ...obj,
                    vertexGroups: groups.map((g) =>
                      g.id === groupId ? { ...g, collectionId: collectionId || undefined } : g
                    ),
                  }
                : obj
            )
          );
        }}
        selectedVertexCount={selectedVerts.length}
        selectedEdgeCount={selectedEdges.length}
        selectedFaceCount={selectedFaces.length}
        onFlipActiveObject={handleFlipActiveObject}
        onDuplicateActiveObject={handleDuplicateActiveObject}
        onDuplicateComponents={handleDuplicateComponents}
        loopToolsSettings={loopToolsSettings}
        onUpdateLoopToolsSettings={(patch) =>
          setLoopToolsSettings((prev) => ({ ...prev, ...patch }))
        }
        onRunLoopTool={handleRunLoopTool}
        onFillHoles={handleFillHoles}
        onLimitedDissolve={handleLimitedDissolve}
        onLoftCurves={handleLoftCurves}
        onStartDrawCurve={() => {
          setOpenToolSettings(null);
          handleStartDrawCurve();
        }}
        hideVolumeMode={hideVolume.mode}
        onSetHideVolumeMode={(mode) => {
          setHideVolume((prev) => ({
            ...prev,
            mode,
            ...(mode !== 'off' && prev.mode === 'off' && selectedObject
              ? { position: [...getObjectOrigin(selectedObject)] as Vec3 }
              : {}),
          }));
        }}
        onCreateVertexGroup={(name, parentGroupId, collectionId) => {
          if (!activeObject) return;
          const cols = activeObject.vertexGroupCollections ?? [];
          const groups = ensureVertexGroups(activeObject.vertexGroups);
          const targetColKey = normalizeVertexGroupCollectionId(
            collectionId ?? activeObject.activeVertexGroupCollectionId,
            cols
          );
          // Locks only apply within the SAME collection!
          const lockedMemberIds = new Set(
            groups
              .filter(
                (g) =>
                  g.locked &&
                  !g.isDefault &&
                  getVertexGroupCollectionKey(g, cols) === targetColKey
              )
              .flatMap((g) => g.vertexIds)
          );
          // Opt-Out (exclusive) groups in OTHER collections block their vertices.
          const exclusiveBlockedIds = getExclusiveVertexIds(groups, undefined, targetColKey, cols);
          const assignableIds = selectedVerts.filter(
            (id) => !lockedMemberIds.has(id) && !exclusiveBlockedIds.has(id)
          );
          if (selectedVerts.length > 0 && assignableIds.length === 0) {
            showToast('Vertex berada di group terkunci atau bertanda Opt-Out di collection lain');
            return;
          }
          const assignableSet = new Set(assignableIds);
          const group: VertexGroup = {
            id: createUniqueId('vg'),
            name,
            vertexIds: assignableIds,
            hidden: false,
            locked: false,
            exclusive: false,
            collectionId: targetColKey || undefined,
            parentGroupId: parentGroupId && parentGroupId !== '__auto__' ? parentGroupId : undefined,
          };
          // Single-group exclusivity INSIDE the same collection (other collections untouched!).
          const named = groups
            .filter((g) => !g.isDefault)
            .map((g) => {
              if (g.locked) return g;
              if (getVertexGroupCollectionKey(g, cols) !== targetColKey) return g;
              return { ...g, vertexIds: g.vertexIds.filter((id) => !assignableSet.has(id)) };
            });
          const def = groups.find((g) => g.isDefault) ?? { id: 'default', name: 'Default', vertexIds: [], hidden: false, isDefault: true };
          const nextGroups = [...named, group, def];
          pushHistory(objects.map((obj) => obj.id === activeObject.id ? { ...obj, vertexGroups: nextGroups } : obj));
          const skippedCount = selectedVerts.length - assignableIds.length;
          showToast(
            skippedCount > 0
              ? `Vertex Group "${name}" dibuat (${skippedCount} vertex dilewati: terkunci/Opt-Out)`
              : `Vertex Group "${name}" dibuat`
          );
        }}
        onToggleVertexGroupVisibility={(groupId) => {
          if (!activeObject) return;
          const groups = ensureVertexGroups(activeObject.vertexGroups);
          pushHistory(objects.map((obj) => obj.id === activeObject.id ? { ...obj, vertexGroups: groups.map((g) => g.id === groupId ? { ...g, hidden: !g.hidden } : g) } : obj));
          setSelectedVerts([]); setSelectedEdges([]); setSelectedFaces([]);
        }}
        onToggleVertexGroupLock={(groupId) => {
          if (!activeObject) return;
          const groups = ensureVertexGroups(activeObject.vertexGroups);
          pushHistory(objects.map((obj) => obj.id === activeObject.id ? { ...obj, vertexGroups: groups.map((g) => g.id === groupId ? { ...g, locked: !g.locked } : g) } : obj));
        }}
        onToggleVertexGroupExclusive={(groupId) => {
          if (!activeObject) return;
          const groups = ensureVertexGroups(activeObject.vertexGroups);
          const target = groups.find((g) => g.id === groupId);
          if (!target || target.isDefault) return;
          const nextExclusive = !target.exclusive;
          pushHistory(
            objects.map((obj) =>
              obj.id === activeObject.id
                ? { ...obj, vertexGroups: groups.map((g) => g.id === groupId ? { ...g, exclusive: nextExclusive } : g) }
                : obj
            )
          );
          showToast(
            nextExclusive
              ? `Opt-Out aktif pada "${target.name}" — vertex tidak boleh dikoleksi collection lain`
              : `Opt-Out dilepas dari "${target.name}"`
          );
        }}
        onAssignSelectedToGroup={(groupId) => {
          if (!activeObject || selectedVerts.length === 0) return;
          const cols = activeObject.vertexGroupCollections ?? [];
          const groups = ensureVertexGroups(activeObject.vertexGroups);
          const target = groups.find((g) => g.id === groupId);
          if (!target || target.locked) {
            showToast('Group terkunci — buka kunci untuk mengubah anggotanya');
            return;
          }
          const result = moveVerticesToGroupWithinCollection(groups, groupId, selectedVerts, cols);
          if (result.movedCount === 0) {
            if (result.skippedExclusiveCount > 0) {
              showToast('Vertex berada di group Opt-Out pada collection lain');
            } else if (result.skippedLockedCount > 0) {
              showToast('Vertex yang dipilih berada di group terkunci');
            }
            return;
          }
          pushHistory(objects.map((obj) => obj.id === activeObject.id ? { ...obj, vertexGroups: result.groups } : obj));
          if (result.skippedExclusiveCount > 0) {
            showToast(`${result.movedCount} vertex dipindahkan (${result.skippedExclusiveCount} dilewati: Opt-Out)`);
          } else if (result.skippedLockedCount > 0) {
            showToast(`${result.movedCount} vertex dipindahkan (${result.skippedLockedCount} dilewati: terkunci)`);
          } else {
            showToast('Vertex dipindahkan ke group');
          }
        }}
        edgeGroups={activeObject?.edgeGroups ?? []}
        onCreateEdgeGroup={(name, opts) => {
          if (!activeObject) return;
          const existing = activeObject.edgeGroups ?? [];
          const newGroup: EdgeGroup = {
            id: createUniqueId('eg'),
            name,
            edgeKeys: Array.from(new Set(selectedEdges)),
            highlight: true,
            markSeam: Boolean(opts?.markSeam),
            markCrease: Boolean(opts?.markCrease),
            creaseWeight: 1,
          };
          pushHistory(
            objects.map((obj) =>
              obj.id === activeObject.id
                ? { ...obj, edgeGroups: [...existing, newGroup] }
                : obj
            )
          );
          showToast(
            selectedEdges.length > 0
              ? `Edge Group "${name}" dibuat (${selectedEdges.length} edge)`
              : `Edge Group "${name}" dibuat`
          );
        }}
        onUpdateEdgeGroup={(groupId, patch) => {
          if (!activeObject) return;
          const existing = activeObject.edgeGroups ?? [];
          pushHistory(
            objects.map((obj) =>
              obj.id === activeObject.id
                ? {
                    ...obj,
                    edgeGroups: existing.map((g) =>
                      g.id === groupId ? { ...g, ...patch } : g
                    ),
                  }
                : obj
            )
          );
        }}
        onDeleteEdgeGroup={(groupId) => {
          if (!activeObject) return;
          const existing = activeObject.edgeGroups ?? [];
          const target = existing.find((g) => g.id === groupId);
          pushHistory(
            objects.map((obj) =>
              obj.id === activeObject.id
                ? { ...obj, edgeGroups: existing.filter((g) => g.id !== groupId) }
                : obj
            )
          );
          if (target) showToast(`Edge Group "${target.name}" dihapus`);
        }}
        onAssignSelectedEdgesToGroup={(groupId) => {
          if (!activeObject || selectedEdges.length === 0) return;
          const existing = activeObject.edgeGroups ?? [];
          const target = existing.find((g) => g.id === groupId);
          if (!target || target.locked) {
            showToast('Edge group terkunci');
            return;
          }
          const merged = Array.from(new Set([...target.edgeKeys, ...selectedEdges]));
          pushHistory(
            objects.map((obj) =>
              obj.id === activeObject.id
                ? {
                    ...obj,
                    edgeGroups: existing.map((g) =>
                      g.id === groupId ? { ...g, edgeKeys: merged } : g
                    ),
                  }
                : obj
            )
          );
          showToast(`${selectedEdges.length} edge ditambahkan ke "${target.name}"`);
        }}
        onRemoveSelectedEdgesFromGroup={(groupId) => {
          if (!activeObject || selectedEdges.length === 0) return;
          const existing = activeObject.edgeGroups ?? [];
          const target = existing.find((g) => g.id === groupId);
          if (!target || target.locked) {
            showToast('Edge group terkunci');
            return;
          }
          const rem = new Set(selectedEdges);
          const filtered = target.edgeKeys.filter((k) => !rem.has(k));
          pushHistory(
            objects.map((obj) =>
              obj.id === activeObject.id
                ? {
                    ...obj,
                    edgeGroups: existing.map((g) =>
                      g.id === groupId ? { ...g, edgeKeys: filtered } : g
                    ),
                  }
                : obj
            )
          );
          showToast(`Edge terpilih dihapus dari "${target.name}"`);
        }}
        onSelectEdgeGroupEdges={(groupId) => {
          if (!activeObject) return;
          const target = (activeObject.edgeGroups ?? []).find((g) => g.id === groupId);
          if (!target) return;
          setSelectionMode('edge');
          setSelectedVerts([]);
          setSelectedFaces([]);
          setSelectedEdges([...target.edgeKeys]);
          showToast(`${target.edgeKeys.length} edge dipilih dari "${target.name}"`);
        }}
        faceGroups={activeObject?.faceGroups ?? []}
        onCreateFaceGroup={(name, color) => {
          if (!activeObject) return;
          const existing = activeObject.faceGroups ?? [];
          const newGroup: FaceGroup = {
            id: createUniqueId('fg'),
            name,
            faceIds: Array.from(new Set(selectedFaces)),
            highlight: true,
            color: color ?? FACE_GROUP_PALETTE[existing.length % FACE_GROUP_PALETTE.length],
          };
          pushHistory(
            objects.map((obj) =>
              obj.id === activeObject.id
                ? { ...obj, faceGroups: [...existing, newGroup] }
                : obj
            )
          );
          showToast(
            selectedFaces.length > 0
              ? `Face Group "${name}" dibuat (${selectedFaces.length} face)`
              : `Face Group "${name}" dibuat`
          );
        }}
        onUpdateFaceGroup={(groupId, patch) => {
          if (!activeObject) return;
          const existing = activeObject.faceGroups ?? [];
          pushHistory(
            objects.map((obj) =>
              obj.id === activeObject.id
                ? {
                    ...obj,
                    faceGroups: existing.map((g) =>
                      g.id === groupId ? { ...g, ...patch } : g
                    ),
                  }
                : obj
            )
          );
        }}
        onDeleteFaceGroup={(groupId) => {
          if (!activeObject) return;
          const existing = activeObject.faceGroups ?? [];
          const target = existing.find((g) => g.id === groupId);
          pushHistory(
            objects.map((obj) =>
              obj.id === activeObject.id
                ? { ...obj, faceGroups: existing.filter((g) => g.id !== groupId) }
                : obj
            )
          );
          if (target) showToast(`Face Group "${target.name}" dihapus`);
        }}
        onAssignSelectedFacesToGroup={(groupId) => {
          if (!activeObject || selectedFaces.length === 0) return;
          const existing = activeObject.faceGroups ?? [];
          const target = existing.find((g) => g.id === groupId);
          if (!target || target.locked) {
            showToast('Face group terkunci');
            return;
          }
          const merged = Array.from(new Set([...target.faceIds, ...selectedFaces]));
          pushHistory(
            objects.map((obj) =>
              obj.id === activeObject.id
                ? {
                    ...obj,
                    faceGroups: existing.map((g) =>
                      g.id === groupId ? { ...g, faceIds: merged } : g
                    ),
                  }
                : obj
            )
          );
          showToast(`${selectedFaces.length} face ditambahkan ke "${target.name}"`);
        }}
        onRemoveSelectedFacesFromGroup={(groupId) => {
          if (!activeObject || selectedFaces.length === 0) return;
          const existing = activeObject.faceGroups ?? [];
          const target = existing.find((g) => g.id === groupId);
          if (!target || target.locked) {
            showToast('Face group terkunci');
            return;
          }
          const rem = new Set(selectedFaces);
          const filtered = target.faceIds.filter((id) => !rem.has(id));
          pushHistory(
            objects.map((obj) =>
              obj.id === activeObject.id
                ? {
                    ...obj,
                    faceGroups: existing.map((g) =>
                      g.id === groupId ? { ...g, faceIds: filtered } : g
                    ),
                  }
                : obj
            )
          );
          showToast(`Face terpilih dihapus dari "${target.name}"`);
        }}
        onSelectFaceGroupFaces={(groupId) => {
          if (!activeObject) return;
          const target = (activeObject.faceGroups ?? []).find((g) => g.id === groupId);
          if (!target) return;
          setSelectionMode('face');
          setSelectedVerts([]);
          setSelectedEdges([]);
          setSelectedFaces([...target.faceIds]);
          showToast(`${target.faceIds.length} face dipilih dari "${target.name}"`);
        }}
        onRunUvUnwrap={handleAutoUnwrap}
        editorScripts={EDITOR_SCRIPTS}
        onRunEditorScript={handleRunEditorScript}
        objects={objects}
        collections={collections}
        objectGroups={objectGroups}
        armatures={armatures}
        activeObjectId={activeObject?.id}
        selectedObjectIds={selectedObjectIds}
        selectedGroupId={selectedGroupId}
        activeArmatureId={activeArmatureId}
        addonsState={addonsState}
        onSelectObject={handleSelectObject}
        onSelectGroup={handleSelectGroup}
        onMakeSelectedChildren={handleMakeSelectedChildren}
        onClearSelectedParent={handleClearSelectedParent}
        editTransformPoint={editTransformPoint}
        onToggleEditTransformPoint={handleToggleEditTransformPoint}
        onCenterTransformPoint={handleCenterTransformPoint}
        onUpdateObject={handleUpdateObject}
        onDeleteObjectById={handleDeleteObject}
        onSelectArmature={(id) => {
          const arm = armatures.find((a) => a.id === id);
          setSceneAnimPlaying(false);
          if (selectionMode === 'object' && arm?.groupId && objectGroups.some((g) => g.id === arm.groupId)) {
            handleSelectGroup(arm.groupId);
            return;
          }
          setActiveArmatureId(id);
          if (selectionMode === 'bone' && arm?.bones[0]) {
            setRigSelection({ kind: 'bone', armatureId: id, boneId: arm.bones[0].id });
          } else {
            if (selectionMode !== 'group') setSelectedGroupId(null);
            setActiveObjectId('');
            setSelectedObjectIds([]);
            setRigSelection({ kind: 'armature', armatureId: id });
          }
        }}
        rigSelection={rigSelection}
        onSelectBone={handleSelectBoneFromTree}
        onToggleArmatureVisibility={handleToggleArmatureVisibility}
        onDeleteArmature={handleDeleteArmature}
        onMoveArmatureToCollection={handleMoveArmatureToCollection}
        onToggleArmatureCollection={handleToggleArmatureCollection}
        onToggleArmatureMultiCollection={handleToggleArmatureMultiCollection}
        onSetObjectParent={handleSetObjectParent}
        onMoveObjectToCollection={handleMoveObjectToCollection}
        onToggleObjectCollection={handleToggleObjectCollection}
        onToggleObjectMultiCollection={handleToggleObjectMultiCollection}
        onCreateCollection={handleCreateCollection}
        onToggleCollectionVisibility={handleToggleCollectionVisibility}
        onToggleCollectionCollapsed={handleToggleCollectionCollapsed}
        onDeleteCollection={handleDeleteCollection}
        onCreateObjectGroup={handleCreateObjectGroup}
        onToggleObjectGroupVisibility={handleToggleObjectGroupVisibility}
        onToggleObjectGroupCollapsed={handleToggleObjectGroupCollapsed}
        onDeleteObjectGroup={handleDeleteObjectGroup}
        onAssignObjectToGroup={handleAssignObjectToGroup}
        onAssignArmatureToGroup={handleAssignArmatureToGroup}
        onChangeTransformMode={handleChangeTransformMode}
        onChangeSelectionToolMode={(mode) => {
          const nextMode = mode === selectionToolMode && mode !== 'single' ? 'single' : mode;
          if (deleteBrushMode && nextMode !== 'brush') {
            restoreSelectionToolModeAfterDeleteBrush();
            setDeleteBrushMode(false);
          }
          setSelectionToolMode(nextMode);
          if (nextMode === 'cursor') {
            showToast('Mode Cursor: seret virtual mouse untuk mengarahkan kursor seleksi');
          } else if (nextMode === 'shortestPath') {
            showToast('Shortest Path: ketuk elemen awal lalu elemen tujuan');
          }
        }}
        onUpdateCursorSelectionSettings={(patch) =>
          setCursorSelectionSettings((prev) => ({ ...prev, ...patch }))
        }
        onToggleSelectionOnlyVisible={() =>
          setSelectionOnlyVisible((enabled) => !enabled)
        }
        onOpenToolSettings={handleOpenToolSettings}
        onUpdateSmearSettings={(patch) =>
          setSmearSettings((prev) => ({ ...prev, ...patch }))
        }
        onUpdateVertexDisplay={(patch) =>
          setVertexDisplay((prev) => ({ ...prev, ...patch }))
        }
        onUpdateBridgeSettings={(patch) =>
          setBridgeSettings((prev) => ({ ...prev, ...patch }))
        }
        onUpdateLoopCutSettings={(patch) =>
          setLoopCutSettings((prev) => ({ ...prev, ...patch }))
        }
        onUpdateSubdivSettings={(patch) =>
          setSubdivSettings((prev) => ({ ...prev, ...patch }))
        }
        onToggleMultiSelect={() => setMultiSelect((v) => !v)}
        onToggleLoopSelect={() => setLoopSelect((v) => !v)}
        onSelectEdgeRing={handleSelectEdgeRingFromVertices}
        onSelectEdgeLoop={handleSelectEdgeLoop}
        onStartBridge={handleStartBridge}
        onStartLoopCut={handleStartLoopCut}
        onSubdivide={handleSubdivide}
        onDeleteSelected={handleDeleteSelected}
        onAddChildBone={selectionMode === 'bone' ? handleAddChildBoneFromDock : undefined}
        onDissolveVertices={handleDissolveVertices}
        onDissolveEdges={handleDissolveEdges}
        onStartDeleteBrush={handleStartDeleteBrush}
        onStopDeleteBrush={handleStopDeleteBrush}
        onDeleteObject={() => {
          if (activeObject) handleDeleteObject(activeObject.id);
        }}
        onToggleDrawer={handleToggleDrawer}
        onCloseDrawer={() => {
          setActiveDrawer(null);
          setSceneAnimPlaying(false);
          setEditMirrorPlane(false);
          setPaintSettings((ps) => (ps.enabled ? { ...ps, enabled: false } : ps));
        }}
        onUpdateBridge={handleUpdateBridge}
        onCommitBridge={handleCommitBridge}
        onCancelBridge={handleCancelBridge}
        onUpdateLoopCut={handleUpdateLoopCut}
        onCommitLoopCut={handleCommitLoopCut}
        onCancelLoopCut={handleCancelLoopCut}
        gestureModeActive={gestureModeActive}
        onToggleGestureMode={handleToggleGestureMode}
        gestureTemplates={gestureTemplates}
        gestureSmartSnap={gestureSmartSnap}
        onToggleGestureSmartSnap={() => setGestureSmartSnap((v) => !v)}
        onSaveGestureTemplate={handleSaveGestureTemplate}
        onToggleGestureTemplateEnabled={handleToggleGestureTemplateEnabled}
        onDeleteGestureTemplate={handleDeleteGestureTemplate}
        onResetGestureTemplates={handleResetGestureTemplates}
      >
        {activeDrawer && (
          <DrawerPanels
            activeTab={activeDrawer}
            activeObject={selectedObject}
            objects={objects}
            sceneCustomProperties={sceneCustomProperties}
            onUpdateSceneCustomProperties={setSceneCustomProperties}
            referenceImages={referenceImages}
            paintSettings={paintSettings}
            addIntoActiveMesh={addIntoActiveMesh}
            editMirrorPlane={editMirrorPlane}
            onToggleAddIntoActiveMesh={() => setAddIntoActiveMesh((v) => !v)}
            onAddPrimitive={handleAddPrimitive}
            onAddEmpty={handleAddEmpty}
            onAddBone={handleAddBone}
            onAddCurvePreset={handleAddCurvePreset}
            onStartDrawCurve={handleStartDrawCurve}
            onAddCurveSkin={handleAddCurveSkin}
            selectedCurveSkinSegmentId={selectedCurveSkinSegmentId}
            onSelectCurveSkinSegment={handleSelectCurveSkinSegment}
            onUpdateCurveSkinNodeRadius={handleUpdateCurveSkinNodeRadius}
            onChangeCurveSkinLineMode={handleChangeCurveSkinLineMode}
            onChangeCurveSkinBridgeLoopCuts={handleChangeCurveSkinBridgeLoopCuts}
            onToggleCurveSkinBendToCurve={handleToggleCurveSkinBendToCurve}
            onEditCurveSkinBoundMesh={handleEditCurveSkinBoundMesh}
            onFocusCurveSkinSegment={handleFocusCurveSkinSegment}
            curveEditMode={curveEditMode}
            onToggleCurveEditMode={(enabled) => {
              setCurveDrawMode(false);
              setCurveEditMode(enabled);
              if (enabled && selectedObject?.curveData) {
                setCurveToolSettings((prev) => ({
                  ...prev,
                  geometryEnabled: selectedObject.curveData!.geometry.enabled,
                  profile: selectedObject.curveData!.geometry.profile,
                  depth: selectedObject.curveData!.geometry.depth,
                  extrude: selectedObject.curveData!.geometry.extrude,
                  resolution: selectedObject.curveData!.resolution ?? 10,
                  cyclic: selectedObject.curveData!.cyclic,
                }));
              }
            }}
            onUpdateCurveData={handleUpdateCurveData}
            onUpdateCurveDataLive={handleUpdateCurveDataLive}
            onConvertCurveToMesh={handleConvertCurveToMesh}
            onUpdateCurveMod={handleUpdateCurveMod}
            onUpdateCurveModLive={handleUpdateCurveModLive}
            onApplyCurveMod={handleApplyCurveMod}
            drawPrimitiveType={drawPrimitiveType}
            drawOrientation={drawOrientation}
            drawModeType={drawModeType}
            onChangeDrawModeType={(mode) => { setDrawModeType(mode); setDrawSequenceStep(1); }}
            onChangeDrawOrientation={setDrawOrientation}
            onChangeDrawPrimitive={setDrawPrimitiveType}
            onStartDraw={(type) => {
              setDrawPrimitiveType(type);
              setDrawSequenceStep(1);
              setDrawMode(true);
              setActiveDrawer(null);
              setPaintSettings((settings) =>
                settings.enabled ? { ...settings, enabled: false } : settings
              );
              setEditMirrorPlane(false);
            }}
            onUpdateMirror={handleUpdateMirror}
            onUpdateMirrorLive={handleUpdateMirrorLive}
            onToggleEditMirrorPlane={handleToggleEditMirrorPlane}
            onApplyMirror={handleApplyMirror}
            onUpdateGeometryNodesMod={(patch) => handleUpdateGeometryNodesMod(patch)}
            onApplyGeometryNodesMod={() => handleApplyGeometryNodesMod()}
            onRemoveGeometryNodesMod={() => handleRemoveGeometryNodesMod()}
            onUpdateSubdivide={handleUpdateSubdivide}
            onUpdateSubdivideLive={handleUpdateSubdivideLive}
            onApplySubdivide={handleApplySubdivide}
            onUpdateSmoothMod={handleUpdateSmoothMod}
            onUpdateSmoothModLive={handleUpdateSmoothModLive}
            onApplySmoothMod={handleApplySmoothMod}
            onUpdateLaplacianSmooth={handleUpdateLaplacianSmooth}
            onUpdateLaplacianSmoothLive={handleUpdateLaplacianSmoothLive}
            onApplyLaplacianSmooth={handleApplyLaplacianSmooth}
            onUpdateShrinkwrap={handleUpdateShrinkwrap}
            onUpdateShrinkwrapLive={handleUpdateShrinkwrapLive}
            onApplyShrinkwrap={handleApplyShrinkwrap}
            onUpdateDisplace={handleUpdateDisplace}
            onUpdateDisplaceLive={handleUpdateDisplaceLive}
            onApplyDisplace={handleApplyDisplace}
            onApplyAllModifiers={handleApplyAllModifiers}
            onImportReferenceFile={handleImportReferenceFile}
            onAddSampleBlueprint={handleAddSampleBlueprint}
            onUpdateReference={handleUpdateReference}
            onRemoveReference={handleRemoveReference}
            onUpdatePaintSettings={(patch) =>
              setPaintSettings((prev) => ({ ...prev, ...patch }))
            }
            onAutoUnwrap={handleAutoUnwrap}
            onUpdateObjectMesh={handleUpdateObjectMesh}
            onUndoMesh={handleUndo}
            onRedoMesh={handleRedo}
            canUndoMesh={historyIndex > 0}
            canRedoMesh={historyIndex < history.length - 1}
            onCommitTexture={handleCommitTexture}
            onSyncImageBlockData={handleSyncImageBlockData}
            onCreateImageDatablockForObject={handleCreateImageDatablockForObject}
            onResetTexture={handleResetTexture}
            onDownloadTexture={handleDownloadTexture}
            selectedObjectIds={selectedObjectIds}
            selectedGroupId={selectedGroupId}
            onSelectObject={handleSelectObject}
            onSelectGroup={handleSelectGroup}
            onUpdateObject={handleUpdateObject}
            onDeleteObject={handleDeleteObject}
            onResetScene={handleResetScene}
            collections={collections}
            objectGroups={objectGroups}
            onSetObjectParent={handleSetObjectParent}
            onMoveObjectToCollection={handleMoveObjectToCollection}
            onToggleObjectCollection={handleToggleObjectCollection}
            onToggleObjectMultiCollection={handleToggleObjectMultiCollection}
            onCreateCollection={handleCreateCollection}
            onToggleCollectionVisibility={handleToggleCollectionVisibility}
            onToggleCollectionCollapsed={handleToggleCollectionCollapsed}
            onDeleteCollection={handleDeleteCollection}
            onCreateObjectGroup={handleCreateObjectGroup}
            onToggleObjectGroupVisibility={handleToggleObjectGroupVisibility}
            onToggleObjectGroupCollapsed={handleToggleObjectGroupCollapsed}
            onDeleteObjectGroup={handleDeleteObjectGroup}
            onAssignObjectToGroup={handleAssignObjectToGroup}
            onAssignArmatureToGroup={handleAssignArmatureToGroup}
            onToggleArmatureVisibility={handleToggleArmatureVisibility}
            onMoveArmatureToCollection={handleMoveArmatureToCollection}
            onToggleArmatureCollection={handleToggleArmatureCollection}
            onToggleArmatureMultiCollection={handleToggleArmatureMultiCollection}
            onSelectBone={handleSelectBoneFromTree}
            vertexDisplay={vertexDisplay}
            onUpdateVertexDisplay={(patch) =>
              setVertexDisplay((prev) => ({ ...prev, ...patch }))
            }
            armatures={armatures}
            activeArmatureId={activeArmatureId}
            rigSelection={rigSelection}
            rigPlaying={sceneAnimPlaying}
            rigTime={sceneAnimTime}
            onUpdateArmatureMod={handleUpdateArmatureMod}
            onApplyArmatureMod={handleApplyArmatureMod}
            onSelectArmature={(id) => {
              const arm = armatures.find((a) => a.id === id);
              setSceneAnimPlaying(false);
              if (selectionMode === 'object' && arm?.groupId && objectGroups.some((g) => g.id === arm.groupId)) {
                handleSelectGroup(arm.groupId);
                return;
              }
              setActiveArmatureId(id);
              if (selectionMode === 'bone' && arm?.bones[0]) {
                setRigSelection({ kind: 'bone', armatureId: id, boneId: arm.bones[0].id });
              } else {
                if (selectionMode !== 'group') setSelectedGroupId(null);
                setActiveObjectId('');
                setSelectedObjectIds([]);
                setRigSelection({ kind: 'armature', armatureId: id });
              }
            }}
            onCreateHumanoid={handleCreateHumanoid}
            onSpawnRiggedMannequin={handleSpawnRiggedMannequin}
            onDeleteArmature={handleDeleteArmature}
            onUpdateArmature={handleUpdateArmature}
            onBindArmatureToActive={handleBindArmatureToActive}
            onResetPose={handleResetPose}
            onSetRestPose={handleSetRestPose}
            onSnapIKToPose={handleSnapIKToPose}
            onSelectRig={handleSelectRig}
            onAddChildBone={handleAddChildBone}
            onToggleRigPlay={handleToggleRigPlay}
            onScrubRigTime={handleScrubRigTime}
            onSelectRigClip={handleSelectRigClip}
            onAddRigKeyframe={handleAddRigKeyframe}
            onDeleteRigKeyframe={handleDeleteRigKeyframe}
            onCreateNewRigClip={handleCreateNewRigClip}
            sceneAnimation={sceneAnimation}
            sceneAnimPlaying={sceneAnimPlaying}
            sceneAnimTime={sceneAnimTime}
            onUpdateSceneAnimation={setSceneAnimation}
            onToggleSceneAnimPlay={handleToggleSceneAnimPlay}
            onScrubSceneAnimTime={handleScrubSceneAnimTime}
            onResetSceneAnimPreview={handleResetSceneAnimPreview}
            showViewportAnimSlider={showViewportAnimSlider}
            onToggleViewportAnimSlider={setShowViewportAnimSlider}
            onKeyframeObject={handleKeyframeObject}
            onKeyframeMaterial={handleKeyframeMaterial}
            onKeyframeModifier={handleKeyframeModifier}
            onKeyframeCamera={handleKeyframeCamera}
            onKeyframeArmature={handleKeyframeArmature}
            onKeyframeShapeKey={handleKeyframeShapeKey}
            onSelectAnimRigClip={handleSelectAnimRigClip}
            onAddArmatureTrack={handleAddArmatureTrack}
            onOpenRigTabFromAnim={() => {
              setActiveDrawer('rig');
            }}
            onOpenAnimTabFromRig={() => {
              setActiveDrawer('anim');
            }}
            onOpenConstraintTabFromRig={() => {
              setActiveDrawer('constraints');
            }}
            constraints={constraints}
            onAddConstraint={handleAddConstraint}
            onUpdateConstraint={handleUpdateConstraint}
            onDeleteConstraint={handleDeleteConstraint}
            onReorderConstraint={handleReorderConstraint}
            onApplyAnimPreset={handleApplyAnimPreset}
            onDeleteAnimTrack={handleDeleteAnimTrack}
            onDeleteAnimKeyframe={handleDeleteAnimKeyframe}
            onClearAllAnimTracks={handleClearAllAnimTracks}
            addonsState={addonsState}
            fallbackActiveObject={activeObject}
            onToggleAddon={handleToggleAddon}
            onUpdateAddonSettings={handleUpdateAddonSettings}
            onAddonCreateOrUpdateObject={handleAddonCreateOrUpdateObject}
            onAddonBatchCreateOrUpdateObjects={handleAddonBatchCreateOrUpdateObjects}
            onOpenGeometryNodes={handleOpenGeometryNodes}
            onAddonNotify={showToast}
            onSetAddonGuidedStep={setAddonGuidedStep}
            fpsVisible={fpsVisible}
            onToggleFps={() => setFpsVisible((visible) => !visible)}
            selectionHighlightMode={selectionHighlightMode}
            onChangeSelectionHighlightMode={setSelectionHighlightMode}
            panelOpacity={panelOpacity}
            onChangePanelOpacity={setPanelOpacity}
          />
        )}
      </BottomDock>
      {materialWorkspaceOpen && (
        <MaterialNodeEditor
          object={activeObject}
          objects={objects}
          onSelectObject={(id) => {
            setActiveObjectId(id);
            setSelectedVerts([]);
            setSelectedEdges([]);
            setSelectedFaces([]);
          }}
          onUpdate={handleUpdateObject}
          onClose={() => setMaterialWorkspaceOpen(false)}
          addonsState={addonsState}
        />
      )}
      {geometryWorkspaceOpen && (
        <GeometryNodeEditor
          object={activeObject}
          objects={objects}
          onSelectObject={(id) => {
            setActiveObjectId(id);
            setSelectedVerts([]);
            setSelectedEdges([]);
            setSelectedFaces([]);
          }}
          onCommitGraph={handleCommitGeometryGraph}
          onToggleModifier={(enabled) => handleUpdateGeometryNodesMod({ enabled })}
          onApplyModifier={() => handleApplyGeometryNodesMod()}
          onClose={() => setGeometryWorkspaceOpen(false)}
          onNotify={showToast}
          addonsState={addonsState}
        />
      )}
      {helpOpen && (
        <HelpPanel onClose={() => setHelpOpen(false)} />
      )}
      </div>
    </AnimationPropertyProvider>
  );
}