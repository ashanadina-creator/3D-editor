import { evaluateMaterialGraph, TextureVectorTransform } from '../engine/materialGraph';
import { compileMaterialNodeShader } from '../engine/materialShader';
import React, { useEffect, useImperativeHandle, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { TransformControls } from 'three/addons/controls/TransformControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { LineSegments2 } from 'three/addons/lines/LineSegments2.js';
import { LineSegmentsGeometry } from 'three/addons/lines/LineSegmentsGeometry.js';
import { LineMaterial } from 'three/addons/lines/LineMaterial.js';
import { buildThreeGeometries } from '../engine/geometryBuilder';
import {
  addVec,
  computeFaceNormal,
  computeVerticesCentroid,
  findEdgeLoop,
  findShortestEdgePath,
  findShortestFacePath,
  findShortestVertexPath,
  getEdgeMap,
  getSelectedVertexIds,
  getVertMap,
  normalizeVec,
  startExtrudeSession,
} from '../engine/meshOps';
import {
  buildShrinkwrapSurface,
  clampVertexShrinkwrapOutside,
  evaluateObjectModifiers,
  getObjectOrigin,
  getShrinkwrapConfig,
  ShrinkwrapSurface,
} from '../engine/meshModifiers';
import {
  buildObjectPivotMatrix,
  composeObjectRotation,
  composeObjectScale,
  getObjectRotation,
  getObjectScale,
  isIdentityObjectTransform,
} from '../engine/objectTransform';
import {
  applyMirrorModifierWithOrigins,
  clampVertexMirrorCrossing,
  getMirrorLocalRotation,
  getMirrorLocalScale,
  getMirrorOffsets,
  getMirrorWorldOffsets,
  mirrorLocalToWorld,
  MirrorEvalResult,
  MirrorSign,
  worldDeltaToMirrorLocalDelta,
  worldToMirrorLocal,
} from '../engine/mirrorModifier';
import { cloneMeshData, makeEdgeKey, parseEdgeKey } from '../engine/primitives';
import { filterVisibleFacesMesh, getHiddenVertexIds } from '../engine/vertexGroups';
import { collectHighlightedEdgesByColor } from '../engine/edgeGroups';
import { collectHighlightedFacesByColor } from '../engine/faceGroups';
import {
  buildRestArmatureSnapshot,
  cloneArmatureData,
  computeAutoSkinWeights,
  createExtrudedChildBone,
  deformPositionsWithArmature,
  evaluateArmaturePose,
  EvaluatedArmature,
  getArmatureModifierConfig,
  getBoneDescendantIds,
  weightToHeatColor,
} from '../engine/rigging';
import {
  RigPickableEntry,
  syncRigGroupVisuals,
} from '../engine/rigViewport';
import {
  computeProportionalWeights,
  sampleInfluenceColor,
} from '../engine/proportionalEditing';
import {
  applyAxisLockedSnapPoint,
  computeSnappedPositionIncrement,
  findBestGeometrySnapTarget,
  projectWorldToScreen,
  quantizeDeltaRotation,
  quantizeScaleVec,
  QuatTuple,
} from '../engine/snapMerge';
import {
  AnimationFramePreview,
  ArmatureData,
  ArmatureModifierConfig,
  BasicTransformMode,
  ActivePieSession,
  CameraProjection,
  EdgeKey,
  MeshData,
  MirrorConfig,
  ObjectGroup,
  CursorSelectionSettings,
  PaintSettings,
  ProportionalEditingSettings,
  ReferenceImage,
  ReferenceDisplayMode,
  ReferenceView,
  RigSelection,
  SceneCollection,
  SceneObject,
  SelectionHighlightMode,
  SelectionMode,
  SelectionToolMode,
  ShadingMode,
  SmearSettings,
  SnapSettings,
  TransformMode,
  CustomTransformOrientation,
  GizmoOrientation,
  Vec3,
  VertexDisplaySettings,
} from '../engine/types';
import {
  getCustomOrientationId,
  resolveCustomOrientationQuaternion,
} from '../engine/transformOrientation';
import { getDescendantObjectIds, isObjectEffectivelyVisible } from '../engine/sceneTree';
import { isCurveObject, isCurveSkinObject, isEmptyObject, isInternalObject } from '../engine/objectCore';
import {
  BezierPenTool,
  cubicBezier,
  curveLocalToWorld,
  getAutoBezierHandles,
  sampleCurve,
  simplifyStrokePoints,
  worldToCurveLocal,
} from '../engine/curveEngine';
import {
  CurveSkinPenTool,
  getCurveSkinNodeDegree,
  getCurveSkinNodeMap,
  sampleCurveSkinSegment,
} from '../engine/curveSkinEngine';
import { CurvePoint, CurveProfileType } from '../engine/types';
import {
  buildThreeClippingPlanes,
  HideVolumeConfig,
  isPointHiddenByClip,
} from '../engine/hideVolume';
import {
  applyCurveBoundsToMeshVertices,
  CurveBoundsConfig,
  getDominantAxis,
} from '../engine/curveBounds';

interface SilhouetteEdgeEntry {
  ax: number; ay: number; az: number;
  bx: number; by: number; bz: number;
  mx: number; my: number; mz: number;
  n1x: number; n1y: number; n1z: number;
  hasN2: boolean;
  n2x: number; n2y: number; n2z: number;
}

/**
 * Extracts unique welded edges (by quantized 3D position) with adjacent face normals
 * so flat-shaded meshes like cubes share edges properly and yield exact camera silhouettes.
 */
function buildSilhouetteEdgeData(geo: THREE.BufferGeometry): SilhouetteEdgeEntry[] {
  const posAttr = geo.getAttribute('position');
  if (!posAttr || posAttr.count < 3) return [];
  const index = geo.getIndex();
  const triCount = index ? Math.floor(index.count / 3) : Math.floor(posAttr.count / 3);
  if (triCount <= 0) return [];

  const q = (n: number) => Math.round(n * 10000);
  const posKeyToId = new Map<string, number>();
  const uniquePos: [number, number, number][] = [];
  const vertToUnique = (vi: number): number => {
    const x = posAttr.getX(vi);
    const y = posAttr.getY(vi);
    const z = posAttr.getZ(vi);
    const k = `${q(x)},${q(y)},${q(z)}`;
    let id = posKeyToId.get(k);
    if (id === undefined) {
      id = uniquePos.length;
      posKeyToId.set(k, id);
      uniquePos.push([x, y, z]);
    }
    return id;
  };

  const edges = new Map<string, SilhouetteEdgeEntry>();
  const addEdge = (uA: number, uB: number, nx: number, ny: number, nz: number) => {
    if (uA === uB) return;
    const min = uA < uB ? uA : uB;
    const max = uA < uB ? uB : uA;
    const key = `${min}:${max}`;
    const existing = edges.get(key);
    if (!existing) {
      const a = uniquePos[min];
      const b = uniquePos[max];
      edges.set(key, {
        ax: a[0], ay: a[1], az: a[2],
        bx: b[0], by: b[1], bz: b[2],
        mx: (a[0] + b[0]) * 0.5,
        my: (a[1] + b[1]) * 0.5,
        mz: (a[2] + b[2]) * 0.5,
        n1x: nx, n1y: ny, n1z: nz,
        hasN2: false,
        n2x: 0, n2y: 0, n2z: 0,
      });
    } else if (!existing.hasN2) {
      existing.hasN2 = true;
      existing.n2x = nx;
      existing.n2y = ny;
      existing.n2z = nz;
    }
  };

  for (let t = 0; t < triCount; t++) {
    const i0 = index ? index.getX(t * 3) : t * 3;
    const i1 = index ? index.getX(t * 3 + 1) : t * 3 + 1;
    const i2 = index ? index.getX(t * 3 + 2) : t * 3 + 2;
    const u0 = vertToUnique(i0);
    const u1 = vertToUnique(i1);
    const u2 = vertToUnique(i2);
    if (u0 === u1 || u1 === u2 || u2 === u0) continue;
    const a = uniquePos[u0];
    const b = uniquePos[u1];
    const c = uniquePos[u2];
    const e1x = b[0] - a[0], e1y = b[1] - a[1], e1z = b[2] - a[2];
    const e2x = c[0] - a[0], e2y = c[1] - a[1], e2z = c[2] - a[2];
    const nx = e1y * e2z - e1z * e2y;
    const ny = e1z * e2x - e1x * e2z;
    const nz = e1x * e2y - e1y * e2x;
    const len = Math.hypot(nx, ny, nz);
    if (len < 1e-9) continue;
    const unx = nx / len, uny = ny / len, unz = nz / len;
    addEdge(u0, u1, unx, uny, unz);
    addEdge(u1, u2, unx, uny, unz);
    addEdge(u2, u0, unx, uny, unz);
  }

  return Array.from(edges.values());
}

export type CameraPreset = 'persp' | 'front' | 'back' | 'left' | 'right' | 'top' | 'bottom';

export interface Viewport3DHandle {
  setCameraPreset: (preset: CameraPreset) => void;
  focusActiveObject: () => void;
  captureScreenshot: () => string | null;
  previewArmaturePose: (armature: ArmatureData) => void;
  previewAnimationFrame: (preview: AnimationFramePreview) => void;
  resetAnimationPreview: () => void;
  getCameraState: () => { position: [number, number, number]; target: [number, number, number]; quaternion: [number, number, number, number]; projection: CameraProjection; zoom: number } | null;
  setCameraState: (state: { position: [number, number, number]; target: [number, number, number]; quaternion: [number, number, number, number]; projection: CameraProjection; zoom: number }) => void;
  hitFaceAtScreenPoint: (clientX: number, clientY: number) => {
    objectId: string;
    faceId: number;
    worldPoint: [number, number, number];
    worldNormal: [number, number, number];
  } | null;
  projectAxisCandidates: (
    worldPoint: [number, number, number],
    worldNormal?: [number, number, number]
  ) => Array<{
    id: string;
    label: string;
    color: string;
    worldDir: [number, number, number];
    screenDir: [number, number];
  }>;
  screenDeltaToWorldVector: (
    startClient: { x: number; y: number },
    endClient: { x: number; y: number },
    refWorldPoint: [number, number, number],
    snappedWorldDir?: [number, number, number]
  ) => [number, number, number];
  hitElementAtScreenPoint: (
    clientX: number,
    clientY: number,
    target: 'vertex' | 'edge' | 'face'
  ) => {
    objectId: string;
    target: 'vertex' | 'edge' | 'face';
    vertIds?: number[];
    edgeKeys?: string[];
    faceIds?: number[];
    worldPoint?: [number, number, number];
    worldNormal?: [number, number, number];
  } | null;
  hitElementsAlongScreenLine: (
    points: Array<{ x: number; y: number }>,
    target: 'vertex' | 'edge' | 'face'
  ) => {
    objectId: string;
    target: 'vertex' | 'edge' | 'face';
    vertIds?: number[];
    edgeKeys?: string[];
    faceIds?: number[];
  } | null;
}

interface Viewport3DProps {
  objects: SceneObject[];
  collections?: SceneCollection[];
  activeObjectId: string;
  selectionMode: SelectionMode;
  selectionToolMode: SelectionToolMode;
  cursorSelectionSettings?: CursorSelectionSettings;
  selectionHighlightMode?: SelectionHighlightMode;
  selectionOnlyVisible: boolean;
  deleteBrushMode: boolean;
  transformMode: TransformMode;
  comboTransformModes?: BasicTransformMode[];
  onSwitchComboPrimary?: (mode: BasicTransformMode) => void;
  pendingTransformMode?: 'translate' | 'rotate' | 'scale' | 'extrude' | null;
  onConfirmPendingTransform?: () => void;
  gizmoOrientation: GizmoOrientation;
  customOrientations?: CustomTransformOrientation[];
  shadingMode: ShadingMode;
  cameraProjection: CameraProjection;
  fixedViewportController?: boolean;
  orbitLocked: boolean;
  navigationOnly: boolean;
  loopCutPickMode: boolean;
  editMirrorPlane: boolean;
  editTransformPoint?: boolean;
  smearSettings: SmearSettings;
  proportionalEditing: ProportionalEditingSettings;
  snapSettings?: SnapSettings;
  vertexDisplay: VertexDisplaySettings;
  selectedVerts: number[];
  selectedEdges: EdgeKey[];
  selectedFaces: number[];
  selectedObjectIds?: string[];
  multiSelect: boolean;
  loopSelect: boolean;
  paintSettings: PaintSettings;
  drawMode: boolean;
  drawOrientation: 'camera' | 'world';
  drawModeType: 'free' | 'uniform' | 'sequence';
  drawPrimitiveType: 'cube' | 'cylinder' | 'sphere' | 'torus' | 'plane' | 'archDemo';
  fpsVisible: boolean;
  onDrawSequenceStepChange: (step: number) => void;
  bevelGesturePhase: 'idle' | 'width' | 'segments';
  onBevelPinchUpdate: (deltaPixels: number) => void;
  onBevelGestureStepComplete: () => void;
  slideActive?: boolean;
  onSlideDragDelta?: (deltaFactor: number) => void;
  pieSession?: ActivePieSession | null;
  onLivePieRotate?: (axisMode: 'x' | 'y', signedAngleDeg: number) => void;
  onCommitPieRotate?: (axisMode: 'x' | 'y', signedAngleDeg: number) => void;
  referenceImages: ReferenceImage[];
  onSelectObject: (id: string, options?: { multi?: boolean }) => void;
  onDeselectObject: () => void;
  onUpdateSelection: (verts: number[], edges: EdgeKey[], faces: number[]) => void;
  onBrushDelete: (verts: number[], edges: EdgeKey[], faces: number[]) => void;
  onPickLoopCutEdge: (edgeKey: EdgeKey) => void;
  onLiveMeshChange: (
    objectId: string,
    newMesh: MeshData,
    newOrigin?: Vec3,
    childUpdates?: { id: string; mesh: MeshData; origin: Vec3; rotation?: Vec3; scale?: Vec3; mirror?: MirrorConfig }[],
    nextMirror?: MirrorConfig,
    emptyTransform?: { rotation?: Vec3; scale?: Vec3 }
  ) => void;
  onCommitMeshTransform: (
    objectId: string,
    beforeMesh: MeshData,
    afterMesh: MeshData,
    beforeOrigin?: Vec3,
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
  ) => void;
  objectGroups?: ObjectGroup[];
  selectedGroupId?: string | null;
  onLiveMirrorOffset: (objectId: string, offset: [number, number, number]) => void;
  onCommitMirrorOffset: (
    objectId: string,
    beforeMirror: MirrorConfig,
    afterOffset: [number, number, number]
  ) => void;
  onLiveObjectOrigin?: (objectId: string, origin: Vec3) => void;
  onCommitObjectOrigin?: (objectId: string, origin: Vec3) => void;
  onCommitTexture: (objectId: string, dataUrl: string) => void;
  onDrawObject: (
    start: Vec3,
    end: Vec3,
    normal: Vec3,
    axisX: Vec3,
    axisZ: Vec3,
    heightOverride?: number
  ) => void;
  armatures: ArmatureData[];
  activeArmatureId: string | null;
  rigMode: boolean;
  rigDrawerOpen?: boolean;
  rigSelection: RigSelection;
  onSelectRig: (sel: RigSelection) => void;
  onLiveArmatureChange: (armature: ArmatureData) => void;
  onCommitArmatureChange: (beforeArmature: ArmatureData, afterArmature: ArmatureData) => void;
  curveDrawMode?: boolean;
  curveEditMode?: boolean;
  bezierPenTool?: BezierPenTool;
  curveToolSettings?: {
    surfaceSnap: boolean;
    surfaceOffset: number;
    profile: CurveProfileType;
    depth: number;
    extrude?: number;
    cyclic: boolean;
  };
  onCommitCurveStroke?: (points: CurvePoint[]) => void;
  onLiveMoveCurvePoint?: (objectId: string, pointId: string, localPos: Vec3, localNormal?: Vec3) => void;
  onLiveMoveCurveHandle?: (objectId: string, pointId: string, which: 'in' | 'out', localHandlePos: Vec3, breakTangent?: boolean) => void;
  onLiveConvertCurvePointDrag?: (objectId: string, pointId: string, localHandleOutPos: Vec3) => void;
  onConvertCurvePoint?: (objectId: string, pointId: string) => void;
  onAddCurvePoint?: (objectId: string, segmentIndex: number, t: number) => void;
  onDeleteCurvePoint?: (objectId: string, pointId: string) => void;
  onCommitCurvePointMove?: () => void;
  curveSkinEditMode?: boolean;
  curveSkinPenTool?: CurveSkinPenTool;
  selectedCurveSkinNodeId?: string | null;
  selectedCurveSkinSegmentId?: string | null;
  curveSkinSurfaceSnap?: boolean;
  curveSkinSurfaceOffset?: number;
  onSelectCurveSkinNode?: (objectId: string, nodeId: string | null) => void;
  onSelectCurveSkinSegment?: (objectId: string, segmentId: string | null) => void;
  onCommitCurveSkinStroke?: (objectId: string, worldPoints: Array<{ pos: Vec3; normal?: Vec3 }>) => void;
  onLiveMoveCurveSkinNode?: (objectId: string, nodeId: string, localPos: Vec3) => void;
  onLiveMoveCurveSkinHandle?: (objectId: string, segId: string, which: 'outA' | 'inB', localPos: Vec3, breakTangent?: boolean) => void;
  onCommitCurveSkinMove?: () => void;
  onAddCurveSkinNode?: (objectId: string, segId: string, t: number) => void;
  onDeleteCurveSkinNode?: (objectId: string, nodeId: string) => void;
  onDeleteCurveSkinSegment?: (objectId: string, segId: string) => void;
  onConvertCurveSkinNode?: (objectId: string, nodeId: string) => void;
  hideVolume?: HideVolumeConfig;
  extrudeCurveBounds?: CurveBoundsConfig;
  curveBoundPickActive?: boolean;
  onPickCurveBoundObject?: (curveObjectId: string | null) => void;
  onCameraOrientationChange?: (qx: number, qy: number, qz: number, qw: number) => void;
}

const _vec3A = new THREE.Vector3();
const _vec3B = new THREE.Vector3();
const _vec3C = new THREE.Vector3();
const _vec3D = new THREE.Vector3();
const _mat4A = new THREE.Matrix4();
const _lastEmittedCamQuat = new THREE.Quaternion(NaN, NaN, NaN, NaN);
const _mat4B = new THREE.Matrix4();
const _mat4C = new THREE.Matrix4();
const _quatA = new THREE.Quaternion();
const _quatB = new THREE.Quaternion();
const _planeA = new THREE.Plane();
const _upVec = new THREE.Vector3(0, 1, 0);

/**
 * Recomputes smooth averaged normals for non-indexed geometries using cornerVertIds,
 * avoiding Three.js computeVertexNormals() flattening smooth-shaded rigged meshes.
 */
function recomputeGeometryNormals(
  geom: THREE.BufferGeometry,
  cornerVertIds: number[],
  smoothShading: boolean
): void {
  if (!smoothShading) {
    geom.computeVertexNormals();
    return;
  }
  const posAttr = geom.getAttribute('position') as THREE.BufferAttribute | undefined;
  let normAttr = geom.getAttribute('normal') as THREE.BufferAttribute | undefined;
  if (!posAttr) return;
  const pos = posAttr.array as Float32Array;
  const count = posAttr.count;
  if (!normAttr || normAttr.count !== count) {
    normAttr = new THREE.BufferAttribute(new Float32Array(count * 3), 3);
    geom.setAttribute('normal', normAttr);
  }
  const nArr = normAttr.array as Float32Array;
  const acc = new Map<number, [number, number, number]>();

  const triCount = Math.floor(Math.min(count, cornerVertIds.length) / 3);
  for (let t = 0; t < triCount; t++) {
    const i0 = t * 3;
    const i1 = i0 + 1;
    const i2 = i0 + 2;
    const ax = pos[i0 * 3], ay = pos[i0 * 3 + 1], az = pos[i0 * 3 + 2];
    const e1x = pos[i1 * 3] - ax, e1y = pos[i1 * 3 + 1] - ay, e1z = pos[i1 * 3 + 2] - az;
    const e2x = pos[i2 * 3] - ax, e2y = pos[i2 * 3 + 1] - ay, e2z = pos[i2 * 3 + 2] - az;
    const nx = e1y * e2z - e1z * e2y;
    const ny = e1z * e2x - e1x * e2z;
    const nz = e1x * e2y - e1y * e2x;

    for (let k = 0; k < 3; k++) {
      const vid = cornerVertIds[i0 + k];
      const existing = acc.get(vid);
      if (existing) {
        existing[0] += nx;
        existing[1] += ny;
        existing[2] += nz;
      } else {
        acc.set(vid, [nx, ny, nz]);
      }
    }
  }

  for (const v of acc.values()) {
    const len = Math.hypot(v[0], v[1], v[2]);
    if (len > 1e-8) {
      v[0] /= len;
      v[1] /= len;
      v[2] /= len;
    } else {
      v[0] = 0;
      v[1] = 1;
      v[2] = 0;
    }
  }

  const maxIdx = Math.min(count, cornerVertIds.length);
  for (let i = 0; i < maxIdx; i++) {
    const v = acc.get(cornerVertIds[i]);
    if (v) {
      nArr[i * 3] = v[0];
      nArr[i * 3 + 1] = v[1];
      nArr[i * 3 + 2] = v[2];
    }
  }
  normAttr.needsUpdate = true;
}
const _targetPos = new THREE.Vector3();

const _targetLook = new THREE.Vector3();

function applyTextureProjection(
  geometry: THREE.BufferGeometry,
  mapping: TextureVectorTransform['projection']
) {
  if (mapping === 'uv') return;
  const position = geometry.getAttribute('position') as THREE.BufferAttribute | undefined;
  const normal = geometry.getAttribute('normal') as THREE.BufferAttribute | undefined;
  if (!position || position.count === 0) return;
  geometry.computeBoundingBox();
  const bounds = geometry.boundingBox;
  if (!bounds) return;
  const size = new THREE.Vector3();
  bounds.getSize(size);
  const safe = (value: number) => Math.max(Math.abs(value), 1e-6);
  const uv: number[] = [];
  const center = new THREE.Vector3();
  bounds.getCenter(center);
  for (let i = 0; i < position.count; i += 1) {
    const x = position.getX(i);
    const y = position.getY(i);
    const z = position.getZ(i);
    let u = 0;
    let v = 0;
    if (mapping === 'normal' && normal) {
      u = normal.getX(i) * 0.5 + 0.5;
      v = normal.getY(i) * 0.5 + 0.5;
    } else if (mapping === 'spherical') {
      const dx = x - center.x;
      const dy = y - center.y;
      const dz = z - center.z;
      const length = Math.max(1e-8, Math.hypot(dx, dy, dz));
      u = Math.atan2(dz, dx) / (Math.PI * 2) + 0.5;
      v = Math.asin(THREE.MathUtils.clamp(dy / length, -1, 1)) / Math.PI + 0.5;
    } else {
      let a = x;
      let b = z;
      let minA = bounds.min.x;
      let minB = bounds.min.z;
      let sizeA = safe(size.x);
      let sizeB = safe(size.z);
      if ((mapping === 'cubic' || mapping === 'object') && normal) {
        const nx = Math.abs(normal.getX(i));
        const ny = Math.abs(normal.getY(i));
        const nz = Math.abs(normal.getZ(i));
        if (ny >= nx && ny >= nz) {
          a = x; b = z; minA = bounds.min.x; minB = bounds.min.z; sizeA = safe(size.x); sizeB = safe(size.z);
        } else if (nx >= nz) {
          a = z; b = y; minA = bounds.min.z; minB = bounds.min.y; sizeA = safe(size.z); sizeB = safe(size.y);
        } else {
          a = x; b = y; minA = bounds.min.x; minB = bounds.min.y; sizeA = safe(size.x); sizeB = safe(size.y);
        }
      }
      u = (a - minA) / sizeA;
      v = (b - minB) / sizeB;
    }
    uv.push(u, v);
  }
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
}

function applyTextureVectorTransform(
  tex: THREE.Texture,
  transform: TextureVectorTransform
) {
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  const rawSx = transform.scale[0];
  const rawSy = transform.scale[1];
  const sx = Math.abs(rawSx) < 1e-4 ? (rawSx < 0 ? -1e-4 : 1e-4) : rawSx;
  const sy = Math.abs(rawSy) < 1e-4 ? (rawSy < 0 ? -1e-4 : 1e-4) : rawSy;
  const tx = transform.location[0];
  const ty = transform.location[1];
  const rad = THREE.MathUtils.degToRad(transform.rotation[2] ?? 0);

  if (transform.mappingType === 'texture') {
    tex.center.set(0.5, 0.5);
    tex.repeat.set(1 / sx, 1 / sy);
    tex.rotation = -rad;
    tex.offset.set(-tx / sx, -ty / sy);
  } else if (transform.mappingType === 'vector') {
    tex.center.set(0, 0);
    tex.repeat.set(sx, sy);
    tex.rotation = rad;
    tex.offset.set(0, 0);
  } else {
    // 'point' mode (default Blender Mapping behavior)
    tex.center.set(0.5, 0.5);
    tex.repeat.set(sx, sy);
    tex.rotation = rad;
    tex.offset.set(tx, ty);
  }
  tex.updateMatrix();
}

function isMirroredSign(sign: MirrorSign): boolean {
  return sign[0] === -1 || sign[1] === -1 || sign[2] === -1;
}

function getActiveMirrorSign(sign: MirrorSign, mirror: MirrorConfig): MirrorSign {
  if (!mirror.enabled || mirror.lockMirroredSide) return [1, 1, 1];
  return [
    mirror.axisX ? sign[0] : 1,
    mirror.axisY ? sign[1] : 1,
    mirror.axisZ ? sign[2] : 1,
  ];
}

function buildReflectionMatrix(
  sign: MirrorSign,
  config: MirrorConfig,
  origin: Vec3,
  out: THREE.Matrix4
): THREE.Matrix4 {
  const localOff = getMirrorOffsets(config);
  const localReflect = new THREE.Matrix4().makeScale(sign[0], sign[1], sign[2]);
  const lte = localReflect.elements;
  lte[12] = sign[0] === -1 ? 2 * localOff[0] : 0;
  lte[13] = sign[1] === -1 ? 2 * localOff[1] : 0;
  lte[14] = sign[2] === -1 ? 2 * localOff[2] : 0;

  const q = getMirrorLocalRotation(config);
  const s = getMirrorLocalScale(config);
  const localToWorld = new THREE.Matrix4().compose(
    new THREE.Vector3(origin[0], origin[1], origin[2]),
    new THREE.Quaternion(q[0], q[1], q[2], q[3]),
    new THREE.Vector3(s[0], s[1], s[2])
  );
  const worldToLocal = localToWorld.clone().invert();
  return out.copy(localToWorld).multiply(localReflect).multiply(worldToLocal);
}

function computeSelectionNormal(
  mesh: MeshData,
  mode: SelectionMode,
  selectedEdges: EdgeKey[],
  selectedFaces: number[]
): THREE.Vector3 {
  const vertMap = getVertMap(mesh);
  let sum: [number, number, number] = [0, 0, 0];

  if (mode === 'face' && selectedFaces.length > 0) {
    const faceSet = new Set(selectedFaces);
    for (const f of mesh.faces) {
      if (faceSet.has(f.id)) {
        sum = addVec(sum, computeFaceNormal(f, vertMap));
      }
    }
  } else if (mode === 'edge' && selectedEdges.length > 0) {
    const edgeMap = getEdgeMap(mesh);
    const adjFaceIds = new Set<number>();
    for (const ek of selectedEdges) {
      const info = edgeMap.get(ek);
      if (info) info.faceIds.forEach((fid) => adjFaceIds.add(fid));
    }
    for (const f of mesh.faces) {
      if (adjFaceIds.has(f.id)) {
        sum = addVec(sum, computeFaceNormal(f, vertMap));
      }
    }
  }

  const len = Math.hypot(sum[0], sum[1], sum[2]);
  if (len < 1e-6) return new THREE.Vector3(0, 1, 0);
  const n = normalizeVec(sum);
  return new THREE.Vector3(n[0], n[1], n[2]);
}

function distPointToSegment2D(
  px: number,
  py: number,
  ax: number,
  ay: number,
  bx: number,
  by: number
): number {
  const dx = bx - ax;
  const dy = by - ay;
  const lenSq = dx * dx + dy * dy;
  if (lenSq < 1e-6) return Math.hypot(px - ax, py - ay);
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / lenSq));
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

export const Viewport3D = React.forwardRef<Viewport3DHandle, Viewport3DProps>(
  function Viewport3D(props, ref) {
    const containerRef = useRef<HTMLDivElement | null>(null);
    const smearRingRef = useRef<HTMLDivElement | null>(null);
    const selectionRectRef = useRef<HTMLDivElement | null>(null);
    const brushSelectRingRef = useRef<HTMLDivElement | null>(null);
    const virtualCursorApiRef = useRef<{
      sync: () => void;
      applySelection: () => void;
    } | null>(null);
    const [contextLost, setContextLost] = useState(false);
    const fpsLabelRef = useRef<HTMLSpanElement | null>(null);
    // Shared by the WebGL lifecycle effect and the scene-sync effect.
    const outlineMaskMat = React.useMemo(
      () => new THREE.MeshBasicMaterial({ color: 0xffffff, side: THREE.DoubleSide }),
      []
    );

    // Keep latest props in a ref so the WebGL lifecycle runs once without tearing down
    const propsRef = useRef(props);
    propsRef.current = props;

    // Scene runtime refs
    const runtimeRef = useRef<{
      renderer: THREE.WebGLRenderer;
      scene: THREE.Scene;
      perspCamera: THREE.PerspectiveCamera;
      orthoCamera: THREE.OrthographicCamera;
      activeCamera: THREE.PerspectiveCamera | THREE.OrthographicCamera;
      orbit: OrbitControls;
      transform: TransformControls;
      comboTransforms: [TransformControls, TransformControls];
      anchor: THREE.Object3D;
      objectsGroup: THREE.Group;
      overlayGroup: THREE.Group;
      refGroup: THREE.Group;
      mirrorGuideGroup: THREE.Group;
      rigGroup: THREE.Group;
      rigPickables: RigPickableEntry[];
      rigEvaluatedById: Map<string, EvaluatedArmature>;
      skinnedBindings: {
        armatureId: string;
        solidMesh: THREE.Mesh;
        wireLines: THREE.LineSegments | null;
        cornerVertIds: number[];
        wireVertIds: number[];
        preVertIds: number[];
        preBasePos: Vec3[];
        armConfig: ArmatureModifierConfig;
        smoothShading: boolean;
        preMesh: MeshData;
      }[];
      animatedObjectBindings: Map<
        string,
        {
          solidMesh: THREE.Mesh;
          wireLines: THREE.LineSegments | null;
          origin: Vec3;
          baseMatrix: THREE.Matrix4;
          baseRotation: Vec3;
          baseScale: Vec3;
          previewPos?: Vec3;
          previewRotation?: Vec3;
          previewScale?: Vec3;
          baseColor: string;
          baseOpacity: number;
          baseRoughness: number;
          baseMetalness: number;
          baseTransparent: boolean;
          baseDepthWrite: boolean;
          baseVisible: boolean;
          hasPhysicalMat: boolean;
          isXray: boolean;
        }
      >;
      applyLiveArmaturePreview: (armature: ArmatureData) => void;
      applyLiveAnimationFrame: (preview: AnimationFramePreview) => void;
      resetLiveAnimationPreview: () => void;
      requestRender: () => void;
      resetDrawState: () => void;
      syncReferenceVisibility: () => void;
      updateVertexInstances: (
        cam: THREE.PerspectiveCamera | THREE.OrthographicCamera
      ) => void;
      updateSelectionOutline: (
        cam: THREE.PerspectiveCamera | THREE.OrthographicCamera
      ) => void;
      silhouetteState: {
        line: LineSegments2;
        edges: SilhouetteEdgeEntry[];
        lastCamKey: string;
      } | null;
      secondarySilhouetteStates: {
        line: LineSegments2;
        edges: SilhouetteEdgeEntry[];
        lastCamKey: string;
      }[];
      screenOutlineTargetMesh: THREE.Mesh | null;
      secondaryOutlineTargetMeshes: THREE.Mesh[];
      groupOutlineTargetMeshes: THREE.Mesh[];
      emptyGroupsByObjId: Map<
        string,
        { group: THREE.Group; baseOrigin: Vec3; baseRot: Vec3; baseScale: Vec3 }
      >;
      curveGroupsByObjId: Map<string, THREE.Group>;
      curvePointHits: { mesh: THREE.Mesh; objectId: string; pointId: string; pointIndex: number }[];
      curveHandleHits: { mesh: THREE.Mesh; objectId: string; pointId: string; which: 'in' | 'out' }[];
      curveSkinNodeHits: { mesh: THREE.Mesh; objectId: string; nodeId: string }[];
      curveSkinHandleHits: { mesh: THREE.Mesh; objectId: string; segId: string; which: 'outA' | 'inB' }[];
      curveScaledMarkers: { mesh: THREE.Mesh; parentGroup: THREE.Group; invScale: Vec3 }[];
      lastCurveMarkerKey: string;
      updateCurveMarkerSizes: (
        cam: THREE.PerspectiveCamera | THREE.OrthographicCamera
      ) => void;
      lockedMirrorOutlineMesh: THREE.Mesh | null;
      isSoftwareGl: boolean;
      cameraAnim: { active: boolean; pos: THREE.Vector3; target: THREE.Vector3 };
      activeHitMeshes: Map<string, { mesh: THREE.Mesh; triToFaceId: number[] }>;
      baseHitMeshes: Map<string, { mesh: THREE.Mesh; triToFaceId: number[] }>;
      cageHitMeshes: Map<string, { mesh: THREE.Mesh; triToFaceId: number[] }>;
      cageMeshByObj: Map<string, MeshData>;
      shrinkwrapTargetByObj: Map<string, MeshData>;
      mirrorEvalByObj: Map<string, MirrorEvalResult>;
      mirrorPickSign: MirrorSign;
      vertInstanced: THREE.InstancedMesh | null;
      vertIdByInstance: number[];
      vertRenderMeta: { x: number; y: number; z: number; baseMul: number }[];
      lastVertDisplayKey: string;
      texCache: Map<string, { url: string; tex: THREE.Texture }>;
      paintCanvases: Map<
        string,
        {
          canvas: HTMLCanvasElement;
          ctx: CanvasRenderingContext2D;
          tex: THREE.CanvasTexture;
          syncedUrl: string | undefined;
          baseColor: string;
        }
      >;
      paintState: {
        painting: boolean;
        objectId: string | null;
        lastUv: [number, number] | null;
        pointerId: number | null;
      };
      smearState: {
        active: boolean;
        moved: boolean;
        objectId: string | null;
        pointerId: number | null;
        beforeMesh: MeshData | null;
        workingMesh: MeshData | null;
        lastPx: number;
        lastPy: number;
        dragPlane: THREE.Plane;
        shrinkwrapSurface: ShrinkwrapSurface | null;
        shrinkwrapOffset: number;
      };
      dragState: {
        dragging: boolean;
        kind: 'mesh' | 'mirrorPlane' | 'bone' | 'armature' | 'ikTarget' | 'ikPole' | 'pie';
        isExtrude: boolean;
        isObjectTransform: boolean;
        moved: boolean;
        objectId: string | null;
        beforeDragMesh: MeshData | null;
        startMesh: MeshData | null;
        beforeOrigin: Vec3 | null;
        latestOrigin: Vec3 | null;
        affectedVerts: number[];
        proportionalWeights?: Record<number, number>;
        startAnchorMatInv: THREE.Matrix4;
        startAnchorPos: THREE.Vector3;
        latestMesh: MeshData | null;
        reflectSign: MirrorSign;
        mirrorOffsets: [number, number, number];
        beforeMirror: MirrorConfig | null;
        shrinkwrapSurface: ShrinkwrapSurface | null;
        shrinkwrapOffset: number;
        startMirrorOffset: [number, number, number];
        latestMirrorOffset: [number, number, number] | null;
        pendingSelection: {
          verts: number[];
          edges: EdgeKey[];
          faces: number[];
        } | null;
        beforeArmature?: ArmatureData | null;
        latestArmature?: ArmatureData | null;
        rigBoneId?: string | null;
        rigIkId?: string | null;
        rigEditMode?: 'pose' | 'edit';
        rigTransformMode?: 'translate' | 'rotate' | 'scale' | 'extrude';
        rigBoneStarts?: { id: string; head: Vec3; tail: Vec3 }[];
        rigIkStarts?: { id: string; targetPos: Vec3; polePos?: Vec3 }[];
        rigPrimaryStartHead?: Vec3;
        rigPrimaryStartTail?: Vec3;
        isEmptyTransform?: boolean;
        beforeEmptyRotation?: Vec3;
        latestEmptyRotation?: Vec3;
        beforeEmptyScale?: Vec3;
        latestEmptyScale?: Vec3;
        latestObjectDeltaQuat?: [number, number, number, number];
        latestObjectDeltaScale?: Vec3;
        beforeObjRotation?: Vec3;
        beforeObjScale?: Vec3;
        latestObjRotation?: Vec3;
        latestObjScale?: Vec3;
        startObjPivotMat?: THREE.Matrix4;
        startObjPivotMatInv?: THREE.Matrix4;
        extrudeStartCenter?: Vec3;
        extrudeFaceNormal?: Vec3;
        pieStartAngleDeg?: number;
        pieLatestAngleDeg?: number;
        pieAxis?: Vec3;
        startPrePoseWorldQuatInv?: THREE.Quaternion;
        startBonePosePos?: Vec3;
        startAnchorQuatInv?: THREE.Quaternion;
        startMirrorConfig?: MirrorConfig | null;
        latestMirrorConfig?: MirrorConfig | null;
        startMirrorQuat?: THREE.Quaternion;
        startMirrorScale?: Vec3;
        descendantStarts?: { id: string; startMesh: MeshData; startOrigin: Vec3; startRotation?: Vec3; startScale?: Vec3; startMirror?: MirrorConfig }[];
        latestChildUpdates?: { id: string; mesh: MeshData; origin: Vec3; rotation?: Vec3; scale?: Vec3; mirror?: MirrorConfig }[];
      };
    } | null>(null);

    useImperativeHandle(ref, () => ({
      setCameraPreset(preset: CameraPreset) {
        const rt = runtimeRef.current;
        if (!rt) return;
        const target = rt.orbit.target.clone();
        const dist = Math.max(3.5, rt.activeCamera.position.distanceTo(target));
        const nextPos = new THREE.Vector3();
        if (preset === 'front') nextPos.set(target.x, target.y, target.z + dist);
        else if (preset === 'back') nextPos.set(target.x, target.y, target.z - dist);
        else if (preset === 'left') nextPos.set(target.x - dist, target.y, target.z);
        else if (preset === 'right') nextPos.set(target.x + dist, target.y, target.z);
        else if (preset === 'top') nextPos.set(target.x, target.y + dist, target.z + 0.001);
        else if (preset === 'bottom') nextPos.set(target.x, target.y - dist, target.z + 0.001);
        else nextPos.set(target.x + dist * 0.62, target.y + dist * 0.45, target.z + dist * 0.68);

        if (rt.isSoftwareGl) {
          rt.activeCamera.position.copy(nextPos);
          rt.orbit.update();
          rt.requestRender();
        } else {
          rt.cameraAnim.pos.copy(nextPos);
          rt.cameraAnim.target.copy(target);
          rt.cameraAnim.active = true;
          rt.requestRender();
        }
      },
      focusActiveObject() {
        const rt = runtimeRef.current;
        if (!rt) return;
        const p = propsRef.current;
        const activeObj = p.objects.find((o) => o.id === p.activeObjectId);
        if (!activeObj || activeObj.mesh.vertices.length === 0) return;

        let minX = Infinity,
          minY = Infinity,
          minZ = Infinity;
        let maxX = -Infinity,
          maxY = -Infinity,
          maxZ = -Infinity;
        for (const v of activeObj.mesh.vertices) {
          minX = Math.min(minX, v.pos[0]);
          minY = Math.min(minY, v.pos[1]);
          minZ = Math.min(minZ, v.pos[2]);
          maxX = Math.max(maxX, v.pos[0]);
          maxY = Math.max(maxY, v.pos[1]);
          maxZ = Math.max(maxZ, v.pos[2]);
        }
        const cx = (minX + maxX) / 2;
        const cy = (minY + maxY) / 2;
        const cz = (minZ + maxZ) / 2;
        const radius = Math.max(1.2, Math.hypot(maxX - minX, maxY - minY, maxZ - minZ) * 1.4);

        const dir = rt.activeCamera.position.clone().sub(rt.orbit.target).normalize();
        if (dir.lengthSq() < 0.001) dir.set(0.6, 0.45, 0.65).normalize();

        _targetLook.set(cx, cy, cz);
        _targetPos.copy(_targetLook).addScaledVector(dir, radius * 1.6);

        if (rt.activeCamera === rt.orthoCamera) {
          const baseFrustumH = Math.max(0.1, rt.orthoCamera.top - rt.orthoCamera.bottom);
          rt.orthoCamera.zoom = THREE.MathUtils.clamp(baseFrustumH / (radius * 1.85), 0.25, 12);
          rt.orthoCamera.updateProjectionMatrix();
        }

        if (rt.isSoftwareGl) {
          rt.orbit.target.copy(_targetLook);
          rt.activeCamera.position.copy(_targetPos);
          rt.orbit.update();
          rt.requestRender();
        } else {
          rt.cameraAnim.target.copy(_targetLook);
          rt.cameraAnim.pos.copy(_targetPos);
          rt.cameraAnim.active = true;
          rt.requestRender();
        }
      },
      getCameraState() {
        const rt = runtimeRef.current;
        if (!rt) return null;
        const camera = rt.activeCamera;
        return {
          position: [camera.position.x, camera.position.y, camera.position.z] as [number, number, number],
          target: [rt.orbit.target.x, rt.orbit.target.y, rt.orbit.target.z] as [number, number, number],
          quaternion: [camera.quaternion.x, camera.quaternion.y, camera.quaternion.z, camera.quaternion.w] as [number, number, number, number],
          projection: camera === rt.orthoCamera ? 'orthographic' as const : 'perspective' as const,
          zoom: camera.zoom,
        };
      },
      setCameraState(state) {
        const rt = runtimeRef.current;
        if (!rt) return;
        const camera = state.projection === 'orthographic' ? rt.orthoCamera : rt.perspCamera;
        rt.activeCamera = camera;
        rt.orbit.object = camera;
        rt.transform.camera = camera;
        for (const extra of rt.comboTransforms) {
          extra.camera = camera;
        }
        camera.position.set(...state.position);
        camera.quaternion.set(...state.quaternion);
        camera.zoom = state.zoom;
        camera.updateProjectionMatrix();
        rt.orbit.target.set(...state.target);
        rt.orbit.update();
        rt.cameraAnim.active = false;
        rt.requestRender();
      },
      captureScreenshot() {
        const rt = runtimeRef.current;
        if (!rt) return null;
        rt.updateVertexInstances(rt.activeCamera);
        rt.renderer.render(rt.scene, rt.activeCamera);
        return rt.renderer.domElement.toDataURL('image/png');
      },
      previewArmaturePose(armature: ArmatureData) {
        const rt = runtimeRef.current;
        if (!rt) return;
        rt.applyLiveArmaturePreview(armature);
      },
      previewAnimationFrame(preview: AnimationFramePreview) {
        const rt = runtimeRef.current;
        if (!rt) return;
        rt.applyLiveAnimationFrame(preview);
      },
      resetAnimationPreview() {
        const rt = runtimeRef.current;
        if (!rt) return;
        rt.resetLiveAnimationPreview();
      },
      hitFaceAtScreenPoint(clientX: number, clientY: number) {
        const rt = runtimeRef.current;
        if (!rt) return null;
        const rect = rt.renderer.domElement.getBoundingClientRect();
        if (rect.width < 1 || rect.height < 1) return null;
        const ndc = new THREE.Vector2(
          ((clientX - rect.left) / rect.width) * 2 - 1,
          -((clientY - rect.top) / rect.height) * 2 + 1
        );
        const raycaster = new THREE.Raycaster();
        raycaster.setFromCamera(ndc, rt.activeCamera);

        const candidates: Array<{
          objectId: string;
          entry: { mesh: THREE.Mesh; triToFaceId: number[] };
        }> = [];
        const p = propsRef.current;
        const objById = new Map(p.objects.map((o) => [o.id, o]));
        const sourceMaps = [rt.baseHitMeshes, rt.activeHitMeshes];
        const seenObj = new Set<string>();
        for (const map of sourceMaps) {
          // Check active object first for precision
          const activeEntry = map.get(p.activeObjectId);
          if (activeEntry && !seenObj.has(p.activeObjectId)) {
            candidates.push({ objectId: p.activeObjectId, entry: activeEntry });
            seenObj.add(p.activeObjectId);
          }
          map.forEach((entry, objId) => {
            if (seenObj.has(objId)) return;
            const obj = objById.get(objId);
            if (!obj || obj.visible === false || isCurveObject(obj) || isCurveSkinObject(obj) || isEmptyObject(obj)) return;
            candidates.push({ objectId: objId, entry });
            seenObj.add(objId);
          });
        }

        const meshes = candidates.map((c) => c.entry.mesh);
        if (meshes.length === 0) return null;
        const hits = raycaster.intersectObjects(meshes, false);
        if (hits.length === 0) return null;
        const hit = hits[0];
        const matched = candidates.find((c) => c.entry.mesh === hit.object);
        if (!matched) return null;
        const faceId = matched.entry.triToFaceId[hit.faceIndex ?? -1];
        if (faceId === undefined || faceId === null) return null;

        const worldNormal = new THREE.Vector3(0, 1, 0);
        if (hit.face) {
          worldNormal.copy(hit.face.normal);
          const normalMat = new THREE.Matrix3().getNormalMatrix(hit.object.matrixWorld);
          worldNormal.applyMatrix3(normalMat).normalize();
          if (worldNormal.dot(raycaster.ray.direction) > 0) {
            worldNormal.negate();
          }
        }

        return {
          objectId: matched.objectId,
          faceId,
          worldPoint: [hit.point.x, hit.point.y, hit.point.z] as [number, number, number],
          worldNormal: [worldNormal.x, worldNormal.y, worldNormal.z] as [number, number, number],
        };
      },
      projectAxisCandidates(
        worldPoint: [number, number, number],
        worldNormal?: [number, number, number]
      ) {
        const rt = runtimeRef.current;
        if (!rt) return [];
        const rect = rt.renderer.domElement.getBoundingClientRect();
        if (rect.width < 1 || rect.height < 1) return [];
        const cam = rt.activeCamera;
        cam.updateMatrixWorld();

        const origin = new THREE.Vector3(worldPoint[0], worldPoint[1], worldPoint[2]);
        const projectPt = (v: THREE.Vector3) => {
          const p = v.clone().project(cam);
          return {
            x: (p.x * 0.5 + 0.5) * rect.width,
            y: (-p.y * 0.5 + 0.5) * rect.height,
          };
        };

        const p0 = projectPt(origin);
        const defs: Array<{
          id: string;
          label: string;
          color: string;
          dir: [number, number, number];
        }> = [
          { id: '+X', label: '+X', color: '#ef4444', dir: [1, 0, 0] },
          { id: '-X', label: '-X', color: '#f87171', dir: [-1, 0, 0] },
          { id: '+Y', label: '+Y', color: '#22c55e', dir: [0, 1, 0] },
          { id: '-Y', label: '-Y', color: '#4ade80', dir: [0, -1, 0] },
          { id: '+Z', label: '+Z', color: '#3b82f6', dir: [0, 0, 1] },
          { id: '-Z', label: '-Z', color: '#60a5fa', dir: [0, 0, -1] },
        ];

        if (worldNormal) {
          const nl = Math.hypot(worldNormal[0], worldNormal[1], worldNormal[2]);
          if (nl > 1e-4) {
            const nx = worldNormal[0] / nl;
            const ny = worldNormal[1] / nl;
            const nz = worldNormal[2] / nl;
            defs.unshift({
              id: '+N',
              label: 'Normal',
              color: '#facc15',
              dir: [nx, ny, nz],
            });
            defs.push({
              id: '-N',
              label: '-Normal',
              color: '#eab308',
              dir: [-nx, -ny, -nz],
            });
          }
        }

        const out: Array<{
          id: string;
          label: string;
          color: string;
          worldDir: [number, number, number];
          screenDir: [number, number];
        }> = [];
        for (const d of defs) {
          const p1 = projectPt(
            new THREE.Vector3(
              origin.x + d.dir[0] * 0.5,
              origin.y + d.dir[1] * 0.5,
              origin.z + d.dir[2] * 0.5
            )
          );
          const dx = p1.x - p0.x;
          const dy = p1.y - p0.y;
          const len = Math.hypot(dx, dy);
          if (len < 1.5) continue;
          out.push({
            id: d.id,
            label: d.label,
            color: d.color,
            worldDir: d.dir,
            screenDir: [dx / len, dy / len],
          });
        }
        return out;
      },
      screenDeltaToWorldVector(
        startClient: { x: number; y: number },
        endClient: { x: number; y: number },
        refWorldPoint: [number, number, number],
        snappedWorldDir?: [number, number, number]
      ): [number, number, number] {
        const rt = runtimeRef.current;
        if (!rt) return [0, 0, 0];
        const rect = rt.renderer.domElement.getBoundingClientRect();
        if (rect.width < 1 || rect.height < 1) return [0, 0, 0];
        const cam = rt.activeCamera;
        cam.updateMatrixWorld();

        const origin = new THREE.Vector3(refWorldPoint[0], refWorldPoint[1], refWorldPoint[2]);

        // If a Smart Snap world axis is active, solve the exact world distance along that axis
        // matching the user's screen-space pixel projection so foreshortened axes stay natural.
        if (snappedWorldDir) {
          const dir = new THREE.Vector3(...snappedWorldDir);
          if (dir.lengthSq() > 1e-6) {
            dir.normalize();
            const projectPt = (v: THREE.Vector3) => {
              const p = v.clone().project(cam);
              return {
                x: (p.x * 0.5 + 0.5) * rect.width + rect.left,
                y: (-p.y * 0.5 + 0.5) * rect.height + rect.top,
              };
            };
            const p0 = projectPt(origin);
            const p1 = projectPt(origin.clone().add(dir));
            const sx = p1.x - p0.x;
            const sy = p1.y - p0.y;
            const pxPerUnit = Math.hypot(sx, sy);
            if (pxPerUnit > 4) {
              const ux = sx / pxPerUnit;
              const uy = sy / pxPerUnit;
              const dpx = (endClient.x - startClient.x) * ux + (endClient.y - startClient.y) * uy;
              const worldLen = Math.max(0.02, Math.min(25, dpx / pxPerUnit));
              return [dir.x * worldLen, dir.y * worldLen, dir.z * worldLen];
            }
          }
        }

        // General camera-facing plane unprojection for free-angle extrude gestures
        const camDir = new THREE.Vector3();
        cam.getWorldDirection(camDir);
        const plane = new THREE.Plane().setFromNormalAndCoplanarPoint(camDir, origin);
        const toNdc = (pt: { x: number; y: number }) =>
          new THREE.Vector2(
            ((pt.x - rect.left) / rect.width) * 2 - 1,
            -((pt.y - rect.top) / rect.height) * 2 + 1
          );
        const rc = new THREE.Raycaster();
        rc.setFromCamera(toNdc(startClient), cam);
        const w0 = new THREE.Vector3();
        const ok0 = rc.ray.intersectPlane(plane, w0);
        rc.setFromCamera(toNdc(endClient), cam);
        const w1 = new THREE.Vector3();
        const ok1 = rc.ray.intersectPlane(plane, w1);
        if (!ok0 || !ok1) return [0, 0, 0];
        const delta = w1.sub(w0);
        return [delta.x, delta.y, delta.z];
      },
      hitElementAtScreenPoint(
        clientX: number,
        clientY: number,
        target: 'vertex' | 'edge' | 'face'
      ) {
        const rt = runtimeRef.current;
        if (!rt) return null;
        const rect = rt.renderer.domElement.getBoundingClientRect();
        if (rect.width < 1 || rect.height < 1) return null;

        if (target === 'face') {
          const ndc = new THREE.Vector2(
            ((clientX - rect.left) / rect.width) * 2 - 1,
            -((clientY - rect.top) / rect.height) * 2 + 1
          );
          const rc = new THREE.Raycaster();
          rc.setFromCamera(ndc, rt.activeCamera);
          const p = propsRef.current;
          const objById = new Map(p.objects.map((o) => [o.id, o]));
          const candidates: Array<{ objectId: string; entry: { mesh: THREE.Mesh; triToFaceId: number[] } }> = [];
          const seen = new Set<string>();
          for (const map of [rt.baseHitMeshes, rt.activeHitMeshes]) {
            const activeEntry = map.get(p.activeObjectId);
            if (activeEntry && !seen.has(p.activeObjectId)) {
              candidates.push({ objectId: p.activeObjectId, entry: activeEntry });
              seen.add(p.activeObjectId);
            }
            map.forEach((entry, objId) => {
              if (seen.has(objId)) return;
              const obj = objById.get(objId);
              if (!obj || obj.visible === false || isCurveObject(obj) || isCurveSkinObject(obj) || isEmptyObject(obj)) return;
              candidates.push({ objectId: objId, entry });
              seen.add(objId);
            });
          }
          if (candidates.length === 0) return null;
          const hits = rc.intersectObjects(candidates.map((c) => c.entry.mesh), false);
          if (hits.length === 0) return null;
          const hit = hits[0];
          const matched = candidates.find((c) => c.entry.mesh === hit.object);
          if (!matched) return null;
          const faceId = matched.entry.triToFaceId[hit.faceIndex ?? -1];
          if (faceId === undefined || faceId === null) return null;
          const worldNormal = new THREE.Vector3(0, 1, 0);
          if (hit.face) {
            worldNormal.copy(hit.face.normal);
            const normalMat = new THREE.Matrix3().getNormalMatrix(hit.object.matrixWorld);
            worldNormal.applyMatrix3(normalMat).normalize();
            if (worldNormal.dot(rc.ray.direction) > 0) worldNormal.negate();
          }
          return {
            objectId: matched.objectId,
            target: 'face' as const,
            faceIds: [faceId],
            worldPoint: [hit.point.x, hit.point.y, hit.point.z] as [number, number, number],
            worldNormal: [worldNormal.x, worldNormal.y, worldNormal.z] as [number, number, number],
          };
        }

        const cam = rt.activeCamera;
        cam.updateMatrixWorld();
        const p = propsRef.current;
        const proj = new THREE.Vector3();
        const projectWorld = (pos: [number, number, number]) => {
          proj.set(pos[0], pos[1], pos[2]).project(cam);
          if (proj.z < -1 || proj.z > 1) return null;
          return {
            x: (proj.x * 0.5 + 0.5) * rect.width + rect.left,
            y: (-proj.y * 0.5 + 0.5) * rect.height + rect.top,
            z: proj.z,
          };
        };

        const meshObjs = p.objects.filter(
          (o) => o.visible !== false && !isCurveObject(o) && !isCurveSkinObject(o) && !isEmptyObject(o) && o.mesh.vertices.length > 0
        );
        // Prioritize active object first
        meshObjs.sort((a, b) => (a.id === p.activeObjectId ? -1 : b.id === p.activeObjectId ? 1 : 0));

        if (target === 'vertex') {
          let bestDist = 26;
          let best: { objectId: string; vertId: number; z: number } | null = null;
          for (const obj of meshObjs) {
            for (const v of obj.mesh.vertices) {
              const sp = projectWorld(v.pos);
              if (!sp) continue;
              const d = Math.hypot(sp.x - clientX, sp.y - clientY);
              if (d < bestDist || (Math.abs(d - bestDist) < 2 && best && sp.z < best.z)) {
                bestDist = d;
                best = { objectId: obj.id, vertId: v.id, z: sp.z };
              }
            }
            if (best && obj.id === p.activeObjectId && bestDist < 22) break;
          }
          if (!best) return null;
          return {
            objectId: best.objectId,
            target: 'vertex' as const,
            vertIds: [best.vertId],
          };
        }

        // target === 'edge'
        const pointToSegDist = (
          px: number, py: number,
          ax: number, ay: number,
          bx: number, by: number
        ) => {
          const abx = bx - ax;
          const aby = by - ay;
          const lenSq = abx * abx + aby * aby;
          if (lenSq < 1e-4) return Math.hypot(px - ax, py - ay);
          const t = Math.max(0, Math.min(1, ((px - ax) * abx + (py - ay) * aby) / lenSq));
          return Math.hypot(px - (ax + t * abx), py - (ay + t * aby));
        };

        let bestDist = 26;
        let bestEdge: { objectId: string; edgeKey: string; z: number } | null = null;
        for (const obj of meshObjs) {
          const vMap = getVertMap(obj.mesh);
          const edgeMap = getEdgeMap(obj.mesh);
          edgeMap.forEach((info, ek) => {
            const va = vMap.get(info.a);
            const vb = vMap.get(info.b);
            if (!va || !vb) return;
            const sa = projectWorld(va.pos);
            const sb = projectWorld(vb.pos);
            if (!sa || !sb) return;
            const d = pointToSegDist(clientX, clientY, sa.x, sa.y, sb.x, sb.y);
            const mz = (sa.z + sb.z) * 0.5;
            if (d < bestDist || (Math.abs(d - bestDist) < 2 && bestEdge && mz < bestEdge.z)) {
              bestDist = d;
              bestEdge = { objectId: obj.id, edgeKey: ek, z: mz };
            }
          });
          if (bestEdge && obj.id === p.activeObjectId && bestDist < 22) break;
        }
        const pickedEdge = bestEdge as { objectId: string; edgeKey: string; z: number } | null;
        if (!pickedEdge) return null;
        return {
          objectId: pickedEdge.objectId,
          target: 'edge' as const,
          edgeKeys: [pickedEdge.edgeKey],
        };
      },
      hitElementsAlongScreenLine(
        points: Array<{ x: number; y: number }>,
        target: 'vertex' | 'edge' | 'face'
      ) {
        const rt = runtimeRef.current;
        if (!rt || points.length < 2) return null;
        const rect = rt.renderer.domElement.getBoundingClientRect();
        if (rect.width < 1 || rect.height < 1) return null;
        const p = propsRef.current;

        if (target === 'face') {
          const rc = new THREE.Raycaster();
          const objById = new Map(p.objects.map((o) => [o.id, o]));
          const candidates: Array<{ objectId: string; entry: { mesh: THREE.Mesh; triToFaceId: number[] } }> = [];
          const seen = new Set<string>();
          for (const map of [rt.baseHitMeshes, rt.activeHitMeshes]) {
            map.forEach((entry, objId) => {
              if (seen.has(objId)) return;
              const obj = objById.get(objId);
              if (!obj || obj.visible === false || isCurveObject(obj) || isCurveSkinObject(obj) || isEmptyObject(obj)) return;
              candidates.push({ objectId: objId, entry });
              seen.add(objId);
            });
          }
          if (candidates.length === 0) return null;
          const meshes = candidates.map((c) => c.entry.mesh);
          const hitFaces = new Set<number>();
          let targetObjId: string | null = null;
          const samples = 10;
          for (let s = 0; s <= samples; s++) {
            const idx = Math.min(points.length - 1, Math.round((s / samples) * (points.length - 1)));
            const pt = points[idx];
            const ndc = new THREE.Vector2(
              ((pt.x - rect.left) / rect.width) * 2 - 1,
              -((pt.y - rect.top) / rect.height) * 2 + 1
            );
            rc.setFromCamera(ndc, rt.activeCamera);
            const hits = rc.intersectObjects(meshes, false);
            if (hits.length === 0) continue;
            const matched = candidates.find((c) => c.entry.mesh === hits[0].object);
            if (!matched) continue;
            if (!targetObjId) targetObjId = matched.objectId;
            if (matched.objectId !== targetObjId) continue;
            const fid = matched.entry.triToFaceId[hits[0].faceIndex ?? -1];
            if (fid !== undefined && fid !== null) hitFaces.add(fid);
          }
          if (!targetObjId || hitFaces.size === 0) return null;
          return {
            objectId: targetObjId,
            target: 'face' as const,
            faceIds: Array.from(hitFaces),
          };
        }

        const cam = rt.activeCamera;
        cam.updateMatrixWorld();
        const proj = new THREE.Vector3();
        const projectWorld = (pos: [number, number, number]) => {
          proj.set(pos[0], pos[1], pos[2]).project(cam);
          if (proj.z < -1 || proj.z > 1) return null;
          return {
            x: (proj.x * 0.5 + 0.5) * rect.width + rect.left,
            y: (-proj.y * 0.5 + 0.5) * rect.height + rect.top,
            z: proj.z,
          };
        };

        const meshObjs = p.objects.filter(
          (o) => o.visible !== false && !isCurveObject(o) && !isCurveSkinObject(o) && !isEmptyObject(o) && o.mesh.vertices.length > 0
        );
        meshObjs.sort((a, b) => (a.id === p.activeObjectId ? -1 : b.id === p.activeObjectId ? 1 : 0));

        const segsIntersect = (
          ax: number, ay: number, bx: number, by: number,
          cx: number, cy: number, dx: number, dy: number
        ) => {
          const rx = bx - ax, ry = by - ay;
          const sx = dx - cx, sy = dy - cy;
          const denom = rx * sy - ry * sx;
          if (Math.abs(denom) < 1e-6) return null;
          const qpx = cx - ax, qpy = cy - ay;
          const t = (qpx * sy - qpy * sx) / denom;
          const u = (qpx * ry - qpy * rx) / denom;
          if (t >= 0 && t <= 1 && u >= 0 && u <= 1) {
            return { x: ax + t * rx, y: ay + t * ry };
          }
          return null;
        };

        const pointToSegDist = (
          px: number, py: number,
          ax: number, ay: number,
          bx: number, by: number
        ) => {
          const abx = bx - ax, aby = by - ay;
          const lenSq = abx * abx + aby * aby;
          if (lenSq < 1e-4) return Math.hypot(px - ax, py - ay);
          const t = Math.max(0, Math.min(1, ((px - ax) * abx + (py - ay) * aby) / lenSq));
          return Math.hypot(px - (ax + t * abx), py - (ay + t * aby));
        };

        if (target === 'vertex') {
          for (const obj of meshObjs) {
            const verts: number[] = [];
            for (const v of obj.mesh.vertices) {
              const sp = projectWorld(v.pos);
              if (!sp) continue;
              let minD = Infinity;
              for (let i = 1; i < points.length; i++) {
                minD = Math.min(
                  minD,
                  pointToSegDist(sp.x, sp.y, points[i - 1].x, points[i - 1].y, points[i].x, points[i].y)
                );
              }
              if (minD <= 18) verts.push(v.id);
            }
            if (verts.length > 0) {
              return { objectId: obj.id, target: 'vertex' as const, vertIds: verts };
            }
          }
          return null;
        }

        // target === 'edge' (e.g. Loop Cut slicing cleanly across an edge!)
        const midPt = points[Math.floor(points.length * 0.5)];
        const crossed: Array<{ objectId: string; edgeKey: string; distToMid: number; z: number }> = [];
        for (const obj of meshObjs) {
          const vMap = getVertMap(obj.mesh);
          const edgeMap = getEdgeMap(obj.mesh);
          edgeMap.forEach((info, ek) => {
            const va = vMap.get(info.a);
            const vb = vMap.get(info.b);
            if (!va || !vb) return;
            const sa = projectWorld(va.pos);
            const sb = projectWorld(vb.pos);
            if (!sa || !sb) return;
            for (let i = 1; i < points.length; i++) {
              const ix = segsIntersect(
                points[i - 1].x, points[i - 1].y, points[i].x, points[i].y,
                sa.x, sa.y, sb.x, sb.y
              );
              if (ix) {
                crossed.push({
                  objectId: obj.id,
                  edgeKey: ek,
                  distToMid: Math.hypot(ix.x - midPt.x, ix.y - midPt.y),
                  z: (sa.z + sb.z) * 0.5,
                });
                break;
              }
            }
          });
          if (crossed.length > 0) break;
        }

        if (crossed.length > 0) {
          // Pick closest edge to camera / stroke midpoint
          crossed.sort((a, b) => (Math.abs(a.z - b.z) > 0.025 ? a.z - b.z : a.distToMid - b.distToMid));
          return {
            objectId: crossed[0].objectId,
            target: 'edge' as const,
            edgeKeys: Array.from(new Set(crossed.map((c) => c.edgeKey))),
          };
        }

        // Small tolerance fallback if user drew right next to an edge
        let bestFallback: { objectId: string; edgeKey: string; d: number } | null = null;
        for (const obj of meshObjs) {
          const vMap = getVertMap(obj.mesh);
          const edgeMap = getEdgeMap(obj.mesh);
          edgeMap.forEach((info, ek) => {
            const va = vMap.get(info.a);
            const vb = vMap.get(info.b);
            if (!va || !vb) return;
            const sa = projectWorld(va.pos);
            const sb = projectWorld(vb.pos);
            if (!sa || !sb) return;
            const d = pointToSegDist(midPt.x, midPt.y, sa.x, sa.y, sb.x, sb.y);
            if (d < 16 && (!bestFallback || d < bestFallback.d)) {
              bestFallback = { objectId: obj.id, edgeKey: ek, d };
            }
          });
          if (bestFallback) break;
        }
        const pickedFallback = bestFallback as { objectId: string; edgeKey: string; d: number } | null;
        if (!pickedFallback) return null;
        return {
          objectId: pickedFallback.objectId,
          target: 'edge' as const,
          edgeKeys: [pickedFallback.edgeKey],
        };
      },
    }));

    // 1. Initialize WebGL Scene once
    useEffect(() => {
      const container = containerRef.current;
      if (!container) return;

      const isSoftwareGl = (() => {
        try {
          const gl = document.createElement('canvas').getContext('webgl2');
          if (!gl) return true;
          const ext = gl.getExtension('WEBGL_debug_renderer_info');
          const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
          const gpu = String(gl.getParameter(param));
          gl.getExtension('WEBGL_lose_context')?.loseContext();
          return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
        } catch {
          return true;
        }
      })();

      const renderer = new THREE.WebGLRenderer({
        antialias: !isSoftwareGl,
        powerPreference: 'high-performance',
      });
      renderer.outputColorSpace = THREE.SRGBColorSpace;
      renderer.toneMapping = THREE.ACESFilmicToneMapping;
      renderer.toneMappingExposure = 1.08;
      renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
      renderer.shadowMap.enabled = !isSoftwareGl;
      renderer.shadowMap.type = THREE.PCFSoftShadowMap;
      renderer.localClippingEnabled = true;
      renderer.domElement.style.width = '100%';
      renderer.domElement.style.height = '100%';
      renderer.domElement.style.display = 'block';
      renderer.domElement.style.touchAction = 'none';
      container.appendChild(renderer.domElement);

      const scene = new THREE.Scene();
      scene.background = new THREE.Color('#111318');
      scene.fog = new THREE.Fog('#111318', 18, 46);

      const pmrem = new THREE.PMREMGenerator(renderer);
      scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
      pmrem.dispose();

      const width = container.clientWidth || window.innerWidth;
      const height = container.clientHeight || window.innerHeight;
      const aspect = width / Math.max(1, height);
      const perspCamera = new THREE.PerspectiveCamera(45, aspect, 0.05, 120);
      perspCamera.position.set(3.6, 2.7, 4.1);

      const initialTarget = new THREE.Vector3(0, 0.7, 0);
      const initialDist = perspCamera.position.distanceTo(initialTarget);
      const initialFrustumH =
        2 * initialDist * Math.tan(THREE.MathUtils.degToRad(perspCamera.fov / 2));
      const orthoCamera = new THREE.OrthographicCamera(
        (-initialFrustumH * aspect) / 2,
        (initialFrustumH * aspect) / 2,
        initialFrustumH / 2,
        -initialFrustumH / 2,
        -80,
        150
      );
      orthoCamera.position.copy(perspCamera.position);

      let activeCamera: THREE.PerspectiveCamera | THREE.OrthographicCamera =
        propsRef.current.cameraProjection === 'orthographic' ? orthoCamera : perspCamera;
      renderer.setSize(width, height, false);

      // Studio 3-point lighting
      const hemi = new THREE.HemisphereLight(0xcbd5e1, 0x1e293b, 0.75);
      scene.add(hemi);

      const keyLight = new THREE.DirectionalLight(0xfff7ed, 1.55);
      keyLight.position.set(6, 9, 5);
      if (!isSoftwareGl) {
        keyLight.castShadow = true;
        keyLight.shadow.mapSize.set(1024, 1024);
        keyLight.shadow.camera.left = -6;
        keyLight.shadow.camera.right = 6;
        keyLight.shadow.camera.top = 6;
        keyLight.shadow.camera.bottom = -6;
        keyLight.shadow.bias = -0.0005;
        keyLight.shadow.normalBias = 0.02;
      }
      scene.add(keyLight);

      const rimLight = new THREE.DirectionalLight(0x93c5fd, 0.65);
      rimLight.position.set(-5, 4, -6);
      scene.add(rimLight);

      // Studio Grid & Axis Guide Lines
      const grid = new THREE.GridHelper(16, 16, 0x3b4252, 0x222630);
      const gridMats = Array.isArray(grid.material) ? grid.material : [grid.material];
      gridMats.forEach((m) => {
        m.transparent = true;
        m.opacity = 0.85;
      });
      scene.add(grid);

      // X and Z center axis lines slightly raised to avoid z-fighting
      const axisGeoX = new THREE.BufferGeometry().setFromPoints([
        new THREE.Vector3(-8, 0.002, 0),
        new THREE.Vector3(8, 0.002, 0),
      ]);
      const axisLineX = new THREE.Line(
        axisGeoX,
        new THREE.LineBasicMaterial({ color: 0xef4444, transparent: true, opacity: 0.55 })
      );
      scene.add(axisLineX);

      const axisGeoZ = new THREE.BufferGeometry().setFromPoints([
        new THREE.Vector3(0, 0.002, -8),
        new THREE.Vector3(0, 0.002, 8),
      ]);
      const axisLineZ = new THREE.Line(
        axisGeoZ,
        new THREE.LineBasicMaterial({ color: 0x3b82f6, transparent: true, opacity: 0.55 })
      );
      scene.add(axisLineZ);

      // Contact shadow catcher ground
      const groundGeo = new THREE.PlaneGeometry(24, 24);
      groundGeo.rotateX(-Math.PI / 2);
      const groundMat = new THREE.ShadowMaterial({ opacity: 0.28 });
      const ground = new THREE.Mesh(groundGeo, groundMat);
      ground.position.y = -0.001;
      ground.receiveShadow = !isSoftwareGl;
      scene.add(ground);

      const objectsGroup = new THREE.Group();
      const overlayGroup = new THREE.Group();
      const refGroup = new THREE.Group();
      const mirrorGuideGroup = new THREE.Group();
      const rigGroup = new THREE.Group();
      scene.add(refGroup, objectsGroup, overlayGroup, mirrorGuideGroup, rigGroup);

      // OrbitControls configured for Android touch (1 finger orbit, 2 fingers pinch/pan)
      const orbit = new OrbitControls(activeCamera, renderer.domElement);
      orbit.enableDamping = !isSoftwareGl;
      orbit.dampingFactor = 0.08;
      orbit.target.copy(initialTarget);
      orbit.minDistance = 0.6;
      orbit.maxDistance = 35;
      orbit.minZoom = 0.2;
      orbit.maxZoom = 14;
      orbit.touches = {
        ONE: THREE.TOUCH.ROTATE,
        TWO: THREE.TOUCH.DOLLY_PAN,
      };
      orbit.update();

      // TransformControls for touch-friendly Move / Rotate / Scale
      const anchor = new THREE.Object3D();
      scene.add(anchor);
      const transform = new TransformControls(activeCamera, renderer.domElement);
      transform.setSize(window.innerWidth < 768 ? 1.3 : 1.05);
      const helper = transform.getHelper();
      scene.add(helper);
      const comboTransformA = new TransformControls(activeCamera, renderer.domElement);
      comboTransformA.disconnect();
      const comboHelperA = comboTransformA.getHelper();
      comboHelperA.visible = false;
      scene.add(comboHelperA);
      const comboTransformB = new TransformControls(activeCamera, renderer.domElement);
      comboTransformB.disconnect();
      const comboHelperB = comboTransformB.getHelper();
      comboHelperB.visible = false;
      scene.add(comboHelperB);
      renderer.domElement.style.touchAction = 'none';
      const comboExtras = [
        { ctrl: comboTransformA, helper: comboHelperA },
        { ctrl: comboTransformB, helper: comboHelperB },
      ];

      let frameId = 0;
      let syncFixedGizmoOverlay = () => {};
      let syncVirtualCursorOverlay = () => {};
      let renderBusy = false;
      let renderDirty = false;
      let lastTime = performance.now();
      let fpsWindowStart = lastTime;
      let fpsFrameCount = 0;

      const cameraAnim = {
        active: false,
        pos: new THREE.Vector3(),
        target: new THREE.Vector3(),
      };

      const afterDraw = (cb: () => void) => {
        const gl = renderer.getContext() as WebGL2RenderingContext;
        if (!gl || typeof gl.fenceSync !== 'function') {
          frameId = window.setTimeout(cb, 80);
          return;
        }
        const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
        gl.flush();
        const poll = () => {
          const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
          if (state === gl.UNSIGNALED) {
            frameId = window.setTimeout(poll, 5);
          } else {
            if (sync) gl.deleteSync(sync);
            frameId = window.setTimeout(cb, 80);
          }
        };
        frameId = window.setTimeout(poll, 5);
      };

      const requestRender = () => {
        if (renderBusy) {
          renderDirty = true;
          return;
        }
        renderBusy = true;
        frameId = requestAnimationFrame((now) => {
          renderDirty = false;
          const dt = Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000));
          lastTime = now;

          const cam = runtimeRef.current?.activeCamera ?? activeCamera;
          let needsMoreFrames = false;
          if (cameraAnim.active) {
            const lambda = 11;
            cam.position.x = THREE.MathUtils.damp(
              cam.position.x,
              cameraAnim.pos.x,
              lambda,
              dt
            );
            cam.position.y = THREE.MathUtils.damp(
              cam.position.y,
              cameraAnim.pos.y,
              lambda,
              dt
            );
            cam.position.z = THREE.MathUtils.damp(
              cam.position.z,
              cameraAnim.pos.z,
              lambda,
              dt
            );
            orbit.target.x = THREE.MathUtils.damp(
              orbit.target.x,
              cameraAnim.target.x,
              lambda,
              dt
            );
            orbit.target.y = THREE.MathUtils.damp(
              orbit.target.y,
              cameraAnim.target.y,
              lambda,
              dt
            );
            orbit.target.z = THREE.MathUtils.damp(
              orbit.target.z,
              cameraAnim.target.z,
              lambda,
              dt
            );

            if (
              cam.position.distanceTo(cameraAnim.pos) < 0.015 &&
              orbit.target.distanceTo(cameraAnim.target) < 0.015
            ) {
              cam.position.copy(cameraAnim.pos);
              orbit.target.copy(cameraAnim.target);
              cameraAnim.active = false;
            } else {
              needsMoreFrames = true;
            }
          }

          if (orbit.enableDamping) {
            orbit.update();
          }
          runtimeRef.current?.syncReferenceVisibility();
          runtime.updateVertexInstances(cam);
          runtime.updateCurveMarkerSizes(cam);
          runtime.updateSelectionOutline(cam);
          syncFixedGizmoOverlay();
          syncVirtualCursorOverlay();
          const onCamOrient = propsRef.current.onCameraOrientationChange;
          if (onCamOrient) {
            const q = cam.quaternion;
            const last = _lastEmittedCamQuat;
            const dot = Math.abs(last.x * q.x + last.y * q.y + last.z * q.z + last.w * q.w);
            if (!Number.isFinite(dot) || dot < 0.999999) {
              last.set(q.x, q.y, q.z, q.w);
              onCamOrient(q.x, q.y, q.z, q.w);
            }
          }
          renderer.render(scene, cam);
          if (
            runtime.lockedMirrorOutlineMesh &&
            propsRef.current.activeObjectId
          ) {
            const lockedMesh = runtime.lockedMirrorOutlineMesh;
            const sourceMesh = runtime.activeHitMeshes.get(propsRef.current.activeObjectId)?.mesh;
            if (sourceMesh) {
              sourceMesh.updateWorldMatrix(true, false);
              lockedMesh.matrix.copy(sourceMesh.matrixWorld);
              lockedMesh.matrixWorld.copy(sourceMesh.matrixWorld);
              lockedMesh.matrixWorldNeedsUpdate = false;
              renderer.getDrawingBufferSize(_drawBufSize);
              const dw = Math.max(1, Math.floor(_drawBufSize.x));
              const dh = Math.max(1, Math.floor(_drawBufSize.y));
              if (outlineMaskTarget.width !== dw || outlineMaskTarget.height !== dh) outlineMaskTarget.setSize(dw, dh);
              outlineQuadMat.uniforms.uTexelSize.value.set(1 / dw, 1 / dh);
              outlineMaskMat.map = null;
              outlineMaskMat.alphaMap = null;
              outlineMaskMat.alphaTest = 0;
              outlineMaskMesh.geometry = lockedMesh.geometry;
              outlineMaskMesh.matrix.copy(lockedMesh.matrixWorld);
              outlineMaskMesh.matrixWorld.copy(lockedMesh.matrixWorld);
              outlineMaskMesh.matrixWorldNeedsUpdate = false;
              const prevTarget = renderer.getRenderTarget();
              const prevAutoClear = renderer.autoClear;
              const prevClearColor = renderer.getClearColor(_tmpClearColor);
              const prevClearAlpha = renderer.getClearAlpha();
              renderer.setRenderTarget(outlineMaskTarget);
              renderer.setClearColor(0x000000, 0);
              renderer.clear(true, true, false);
              renderer.render(outlineMaskScene, cam);
              renderer.setRenderTarget(prevTarget);
              renderer.setClearColor(prevClearColor, prevClearAlpha);
              outlineQuadMat.uniforms.uColor.value.set(0xa855f7);
              renderer.autoClear = false;
              renderer.render(outlineQuadScene, outlineQuadCam);
              renderer.autoClear = prevAutoClear;
              outlineQuadMat.uniforms.uColor.value.set(0xffa21a);
            }
          }
          if (
            propsRef.current.selectionHighlightMode === 'screenOutline' &&
            (propsRef.current.selectionMode === 'object' || propsRef.current.selectionMode === 'group') &&
            propsRef.current.transformMode !== 'smear' &&
            (runtime.screenOutlineTargetMesh ||
              runtime.secondaryOutlineTargetMeshes.length > 0 ||
              runtime.groupOutlineTargetMeshes.length > 0)
          ) {
            const renderMaskOutline = (srcMesh: THREE.Mesh, hexColor: number) => {
              renderer.getDrawingBufferSize(_drawBufSize);
              const dw = Math.max(1, Math.floor(_drawBufSize.x));
              const dh = Math.max(1, Math.floor(_drawBufSize.y));
              if (outlineMaskTarget.width !== dw || outlineMaskTarget.height !== dh) {
                outlineMaskTarget.setSize(dw, dh);
              }
              outlineQuadMat.uniforms.uTexelSize.value.set(1 / dw, 1 / dh);

              // Mirror world matrix & geometry (supports animated objects without cloning geometry)
              srcMesh.updateWorldMatrix(true, false);
              outlineMaskMesh.geometry = srcMesh.geometry;
              outlineMaskMesh.matrixAutoUpdate = false;
              outlineMaskMesh.matrix.copy(srcMesh.matrixWorld);
              outlineMaskMesh.matrixWorld.copy(srcMesh.matrixWorld);
              outlineMaskMesh.matrixWorldNeedsUpdate = false;

              // Respect alpha cutout textures (e.g. PNG leaf cards) when present
              const srcMat = srcMesh.material as THREE.MeshStandardMaterial | undefined;
              const useAlphaCutout = Boolean(
                srcMat && !Array.isArray(srcMat) && srcMat.alphaTest > 0 && (srcMat.map || srcMat.alphaMap)
              );
              const nextMap = useAlphaCutout && srcMat ? (srcMat.map ?? null) : null;
              const nextAlphaMap = useAlphaCutout && srcMat ? (srcMat.alphaMap ?? null) : null;
              const nextAlphaTest = useAlphaCutout && srcMat ? srcMat.alphaTest : 0;
              if (
                outlineMaskMat.map !== nextMap ||
                outlineMaskMat.alphaMap !== nextAlphaMap ||
                outlineMaskMat.alphaTest !== nextAlphaTest
              ) {
                outlineMaskMat.map = nextMap;
                outlineMaskMat.alphaMap = nextAlphaMap;
                outlineMaskMat.alphaTest = nextAlphaTest;
                outlineMaskMat.needsUpdate = true;
              }

              const prevTarget = renderer.getRenderTarget();
              const prevAutoClear = renderer.autoClear;
              const prevClearColor = renderer.getClearColor(_tmpClearColor);
              const prevClearAlpha = renderer.getClearAlpha();

              renderer.setRenderTarget(outlineMaskTarget);
              renderer.setClearColor(0x000000, 0);
              renderer.clear(true, true, false);
              renderer.render(outlineMaskScene, cam);

              renderer.setRenderTarget(prevTarget);
              renderer.setClearColor(prevClearColor, prevClearAlpha);
              outlineQuadMat.uniforms.uColor.value.set(hexColor);
              renderer.autoClear = false;
              renderer.render(outlineQuadScene, outlineQuadCam);
              renderer.autoClear = prevAutoClear;
            };

            // Draw selected group members in vivid green, secondary selections in gold, then primary active object on top
            for (const grpMesh of runtime.groupOutlineTargetMeshes) {
              renderMaskOutline(grpMesh, 0x22c55e);
            }
            for (const secMesh of runtime.secondaryOutlineTargetMeshes) {
              renderMaskOutline(secMesh, 0xffd966);
            }
            if (runtime.screenOutlineTargetMesh) {
              renderMaskOutline(runtime.screenOutlineTargetMesh, 0xffa21a);
            }
            outlineQuadMat.uniforms.uColor.value.set(0xffa21a);
          }
          fpsFrameCount += 1;
          const fpsNow = performance.now();
          if (fpsNow - fpsWindowStart >= 500) {
            if (fpsLabelRef.current) {
              const fps = Math.round((fpsFrameCount * 1000) / (fpsNow - fpsWindowStart));
              fpsLabelRef.current.textContent = `${fps} FPS`;
            }
            fpsFrameCount = 0;
            fpsWindowStart = fpsNow;
          }

          const done = () => {
            renderBusy = false;
            if (renderDirty || needsMoreFrames) requestRender();
          };
          if (isSoftwareGl) afterDraw(done);
          else done();
        });
      };

      // Screen-space transform controller used only for exact axis-aligned views.
      const fixedGizmoOverlay = document.createElement('div');
      if (window.getComputedStyle(container).position === 'static') container.style.position = 'relative';
      fixedGizmoOverlay.style.cssText = 'position:absolute;width:92px;height:92px;transform:translate(-50%,-50%);z-index:18;display:none;pointer-events:none;touch-action:none;';
      const fixedGizmoRing = document.createElement('div');
      fixedGizmoRing.style.cssText = 'position:absolute;inset:4px;border:2px dashed #38bdf8;border-radius:9999px;box-sizing:border-box;pointer-events:auto;touch-action:none;';
      const fixedComboRotRing = document.createElement('div');
      fixedComboRotRing.style.cssText = 'position:absolute;left:50%;top:50%;width:132px;height:132px;margin:-66px;border:2.5px dashed #fb923c;border-radius:9999px;box-sizing:border-box;background:rgba(251,146,60,0.06);pointer-events:auto;touch-action:none;display:none;cursor:grab;';
      const fixedComboRotTag = document.createElement('span');
      fixedComboRotTag.textContent = 'R';
      fixedComboRotTag.style.cssText = 'position:absolute;right:-6px;top:50%;transform:translateY(-50%);padding:1px 4px;border-radius:9999px;background:#431407;border:1px solid #fb923c;color:#ffedd5;font-size:8px;font-weight:800;line-height:11px;pointer-events:none;';
      fixedComboRotRing.appendChild(fixedComboRotTag);
      const fixedComboScaleRing = document.createElement('div');
      fixedComboScaleRing.style.cssText = 'position:absolute;left:50%;top:50%;width:88px;height:88px;margin:-44px;border:2px dashed #a78bfa;border-radius:9999px;box-sizing:border-box;background:rgba(167,139,250,0.08);pointer-events:auto;touch-action:none;display:none;cursor:ns-resize;';
      const fixedComboScaleTag = document.createElement('span');
      fixedComboScaleTag.textContent = 'S';
      fixedComboScaleTag.style.cssText = 'position:absolute;left:-6px;top:50%;transform:translateY(-50%);padding:1px 4px;border-radius:9999px;background:#2e1065;border:1px solid #a78bfa;color:#ede9fe;font-size:8px;font-weight:800;line-height:11px;pointer-events:none;';
      fixedComboScaleRing.appendChild(fixedComboScaleTag);
      const fixedGizmoLine = document.createElement('div');
      fixedGizmoLine.style.cssText = 'position:absolute;left:50%;top:50%;width:200vw;height:2px;background:rgba(251,146,60,.95);transform-origin:center;display:none;pointer-events:none;box-shadow:0 0 5px rgba(251,146,60,.45);';
      const fixedGizmoGuide = document.createElement('div');
      fixedGizmoGuide.style.cssText = 'position:absolute;left:50%;top:50%;width:48px;height:2px;transform:translate(-50%,-50%) rotate(45deg);pointer-events:none;display:none;';
      const fixedGizmoDot = document.createElement('button');
      fixedGizmoDot.type = 'button';
      fixedGizmoDot.setAttribute('aria-label','Drag transform gizmo');
      fixedGizmoDot.style.cssText = 'position:absolute;left:50%;top:50%;width:44px;height:44px;margin:-22px;border:0;border-radius:9999px;background:radial-gradient(circle,#0ea5e9 0 9px,rgba(14,165,233,.22) 10px 18px,transparent 19px);padding:0;touch-action:none;pointer-events:auto;color:#f8fafc;font-size:9px;font-weight:800;display:flex;align-items:center;justify-content:center;';
      const fixedGizmoBadge = document.createElement('div');
      fixedGizmoBadge.style.cssText = 'position:absolute;left:50%;top:-12px;transform:translateX(-50%);padding:1px 6px;border-radius:9999px;background:#0f172a;border:1px solid rgba(56,189,248,0.7);color:#bae6fd;font-size:9px;font-weight:700;letter-spacing:0.04em;white-space:nowrap;pointer-events:none;line-height:14px;display:none;';
      fixedGizmoRing.append(fixedGizmoBadge, fixedGizmoGuide, fixedGizmoDot);
      fixedGizmoOverlay.append(fixedGizmoLine, fixedComboRotRing, fixedComboScaleRing, fixedGizmoRing);
      container.appendChild(fixedGizmoOverlay);
      let fixedGizmoOwnsCursorOverlay = false;
      let normalGizmoUsesCursor = false;
      let transformCursorConnected = true;
      let cursorGizmoDragging = false;
      let cursorGizmoLockedAxis: typeof transform.axis = null;
      let cursorGizmoDragOrigin: { clientX: number; clientY: number; localX: number; localY: number } | null = null;
      let lastTransformActiveColor = 0xffff00;
      let comboTwoFingerState: {
        axis: NonNullable<typeof transform.axis>;
        hasRotate: boolean;
        hasScale: boolean;
        startMidX: number;
        startMidY: number;
        startDist: number;
        startAnchorQuaternion: THREE.Quaternion;
        startAnchorScale: THREE.Vector3;
        restoreOrbitEnabled: boolean;
      } | null = null;
      const getActiveComboList = (p: Viewport3DProps): BasicTransformMode[] => {
        if (
          p.transformMode !== 'translate' &&
          p.transformMode !== 'rotate' &&
          p.transformMode !== 'scale'
        ) {
          return [];
        }
        return (p.comboTransformModes ?? []).filter(
          (m): m is BasicTransformMode =>
            m === 'translate' || m === 'rotate' || m === 'scale'
        );
      };
      const getComboPrimaryMode = (
        list: BasicTransformMode[],
        fallback: BasicTransformMode
      ): BasicTransformMode =>
        list.length >= 2
          ? list.includes('translate')
            ? 'translate'
            : list[0]
          : fallback;
      const getStackedGizmoSize = (mode: BasicTransformMode, isMobile: boolean) => {
        if (isMobile) {
          return mode === 'translate' ? 1.32 : mode === 'rotate' ? 1.04 : 0.84;
        }
        return mode === 'translate' ? 1.06 : mode === 'rotate' ? 0.84 : 0.68;
      };
      const syncTransformActiveColor = (isLocked: boolean) => {
        const nextColor = isLocked ? 0xf97316 : 0xffff00;
        if (nextColor !== lastTransformActiveColor) {
          lastTransformActiveColor = nextColor;
          transform.setColors(0xff0000, 0x00ff00, 0x0000ff, nextColor);
        }
        for (const extra of comboExtras) {
          extra.ctrl.setColors(0xff0000, 0x00ff00, 0x0000ff, nextColor);
        }
      };
      const syncComboStackedGizmos = (
        hasAttachedObject: boolean,
        fixedEnabled: boolean
      ) => {
        const p = propsRef.current;
        const isMobile = window.innerWidth < 768;
        const comboList = getActiveComboList(p);
        const showStacked = Boolean(
          hasAttachedObject &&
            transform.object === anchor &&
            !fixedEnabled &&
            comboList.length >= 2 &&
            !p.drawMode &&
            !p.navigationOnly &&
            !p.paintSettings.enabled &&
            !p.editMirrorPlane &&
            !(p.rigMode && p.rigSelection)
        );
        if (!showStacked) {
          transform.setSize(isMobile ? 1.3 : 1.05);
          for (const extra of comboExtras) {
            if (extra.ctrl.object) extra.ctrl.detach();
            extra.helper.visible = false;
          }
          return;
        }
        const primaryMode = getComboPrimaryMode(
          comboList,
          p.transformMode as BasicTransformMode
        );
        if (transform.mode !== primaryMode) {
          transform.setMode(primaryMode);
        }
        transform.setSize(getStackedGizmoSize(primaryMode, isMobile));
        const extraModes = comboList.filter((m) => m !== primaryMode);
        const activeAxis =
          comboTwoFingerState?.axis ??
          (normalGizmoUsesCursor
            ? cursorGizmoLockedAxis ?? transform.axis
            : transform.axis);
        const space = transform.space;
        const cam = runtimeRef.current?.activeCamera ?? activeCamera;
        for (let i = 0; i < comboExtras.length; i++) {
          const extra = comboExtras[i];
          const m = extraModes[i];
          if (!m) {
            if (extra.ctrl.object) extra.ctrl.detach();
            extra.helper.visible = false;
            continue;
          }
          extra.ctrl.camera = cam;
          if (extra.ctrl.object !== anchor) {
            extra.ctrl.attach(anchor);
          }
          if (extra.ctrl.mode !== m) {
            extra.ctrl.setMode(m);
          }
          if (extra.ctrl.space !== space) {
            extra.ctrl.setSpace(space);
          }
          extra.ctrl.setSize(getStackedGizmoSize(m, isMobile));
          extra.ctrl.axis = activeAxis;
          extra.ctrl.enabled = true;
          extra.ctrl.setColors(0xff0000, 0x00ff00, 0x0000ff, lastTransformActiveColor);
          extra.helper.visible = true;
        }
      };
      let ensureCursorInitFn: (w: number, h: number) => void = () => {};
      let getVmPosFn: () => { x: number; y: number } = () => ({ x: 0, y: 0 });
      let drawCursorReticleAtFn: (
        x: number,
        y: number,
        sizePx: number,
        accent: string,
        fill: string,
        cross: string,
        tetherSolid: boolean,
        showTether?: boolean
      ) => void = () => {};
      let hideCursorOverlaysFn: () => void = () => {};
      let hideMagnetOverlaysFn: () => void = () => {};
      let resetCursorCrossStyleFn: () => void = () => {};
      let snapCursorToAnchorFn: () => void = () => {};
      let setCursorAxisBadgeFn: (label: string | null, locked: boolean) => void = () => {};
      let cursorMultiTouchActive = false;
      let lastFixedAnchorScreen: { x: number; y: number } | null = null;
      let rotationZeroAngle: number | null = null;
      let rotationZeroObjectId: string | null = null;
      let fixedDrag: {
        pointerId: number;
        mode: 'translate' | 'rotate' | 'scale' | 'calibrate';
        startX: number;
        startY: number;
        startAnchorPosition: THREE.Vector3;
        startAnchorQuaternion: THREE.Quaternion;
        startAnchorScale: THREE.Vector3;
        startPlanePoint: THREE.Vector3 | null;
        startAngle: number;
        startDist?: number;
        isCombo?: boolean;
        startAnglePending?: boolean;
        previousOrbitEnabled?: boolean;
        moved: boolean;
      } | null = null;
      const fixedRaycaster = new THREE.Raycaster();
      const fixedPointer = new THREE.Vector2();
      const fixedPlane = new THREE.Plane();
      const fixedPlanePoint = new THREE.Vector3();
      const fixedViewAxis = new THREE.Vector3();
      const fixedProjected = new THREE.Vector3();
      const getFixedViewAxis = () => {
        const cam = runtimeRef.current?.activeCamera ?? activeCamera;
        fixedViewAxis.copy(cam.position).sub(orbit.target);
        if (fixedViewAxis.lengthSq() < 1e-8) return null;
        fixedViewAxis.normalize();
        const candidates = [
          new THREE.Vector3(1,0,0), new THREE.Vector3(-1,0,0),
          new THREE.Vector3(0,1,0), new THREE.Vector3(0,-1,0),
          new THREE.Vector3(0,0,1), new THREE.Vector3(0,0,-1),
        ];
        let best = candidates[0];
        let score = -1;
        for (const candidate of candidates) {
          const next = fixedViewAxis.dot(candidate);
          if (next > score) { score = next; best = candidate; }
        }
        return score >= 0.995 ? best.clone() : null;
      };
      const syncFixedGizmo = () => {
        const p = propsRef.current;
        const cam = runtimeRef.current?.activeCamera ?? activeCamera;
        const axis = getFixedViewAxis();
        const mode = p.transformMode;
        const hasAttachedObject = Boolean(transform.object);
        const enabled = Boolean(
          hasAttachedObject &&
          transform.object === anchor &&
          p.fixedViewportController &&
          axis &&
          (mode === 'translate' || mode === 'rotate' || mode === 'scale') &&
          !p.drawMode && !p.navigationOnly && !p.paintSettings.enabled && !p.editMirrorPlane &&
          !(p.rigMode && p.rigSelection)
        );
        helper.visible = hasAttachedObject && !enabled;
        transform.enabled = !p.drawMode && !p.navigationOnly && !enabled;
        const wasOwningCursor = fixedGizmoOwnsCursorOverlay;
        const shouldUseCursorBridge = Boolean(enabled && p.selectionToolMode === 'cursor');
        fixedGizmoOwnsCursorOverlay = shouldUseCursorBridge;
        const shouldUseNormalCursor = Boolean(
          hasAttachedObject &&
          !enabled &&
          p.selectionToolMode === 'cursor' &&
          (mode === 'translate' || mode === 'rotate' || mode === 'scale' || mode === 'extrude') &&
          !p.drawMode && !p.navigationOnly && !p.paintSettings.enabled && !p.editMirrorPlane &&
          !(p.rigMode && p.rigSelection)
        );
        const wasNormalCursor = normalGizmoUsesCursor;
        normalGizmoUsesCursor = shouldUseNormalCursor;
        if (shouldUseNormalCursor && transformCursorConnected) {
          transform.disconnect();
          renderer.domElement.style.touchAction = 'none';
          transformCursorConnected = false;
        } else if (!shouldUseNormalCursor && !transformCursorConnected) {
          if (cursorGizmoDragging) {
            transform.pointerUp(null);
          }
          cursorGizmoDragging = false;
          cursorGizmoLockedAxis = null;
          cursorGizmoDragOrigin = null;
          syncTransformActiveColor(false);
          transform.axis = null;
          transform.connect(renderer.domElement);
          renderer.domElement.style.touchAction = 'none';
          transformCursorConnected = true;
        }
        syncComboStackedGizmos(hasAttachedObject, enabled);
        if (!enabled || !axis) {
          fixedGizmoOverlay.style.display = 'none';
          fixedGizmoBadge.style.display = 'none';
          if (wasOwningCursor) {
            snapCursorToAnchorFn();
            if (!shouldUseNormalCursor) hideCursorOverlaysFn();
          } else if (wasNormalCursor && !shouldUseNormalCursor) {
            hideCursorOverlaysFn();
          }
          return;
        }
        if (rotationZeroObjectId !== p.activeObjectId) {
          rotationZeroObjectId = p.activeObjectId;
          rotationZeroAngle = null;
        }
        const rect = renderer.domElement.getBoundingClientRect();
        const containerRect = container.getBoundingClientRect();
        fixedProjected.copy(anchor.position).project(cam);
        if (fixedProjected.z < -1 || fixedProjected.z > 1) {
          fixedGizmoOverlay.style.display = 'none';
          fixedGizmoBadge.style.display = 'none';
          if (shouldUseCursorBridge) hideCursorOverlaysFn();
          return;
        }
        const anchorScreenX =
          (fixedProjected.x * 0.5 + 0.5) * rect.width + rect.left - containerRect.left;
        const anchorScreenY =
          (-fixedProjected.y * 0.5 + 0.5) * rect.height + rect.top - containerRect.top;
        const comboList = (p.comboTransformModes ?? []).filter(
          (m): m is BasicTransformMode => m === 'translate' || m === 'rotate' || m === 'scale'
        );
        const isComboSimple = comboList.length >= 2;
        const hasComboMove = comboList.includes('translate');
        const hasComboRot = comboList.includes('rotate');
        const hasComboScale = comboList.includes('scale');
        const activeDragMode = fixedDrag && fixedDrag.mode !== 'calibrate' ? fixedDrag.mode : null;
        const effectiveBadgeMode = activeDragMode ?? mode;
        const color = effectiveBadgeMode === 'translate' ? '#38bdf8' : effectiveBadgeMode === 'rotate' ? '#fb923c' : '#a78bfa';
        const fill =
          effectiveBadgeMode === 'translate'
            ? 'rgba(56,189,248,0.12)'
            : effectiveBadgeMode === 'rotate'
            ? 'rgba(251,146,60,0.12)'
            : 'rgba(167,139,250,0.12)';
        const cross =
          effectiveBadgeMode === 'translate' ? '#e0f2fe' : effectiveBadgeMode === 'rotate' ? '#ffedd5' : '#ede9fe';
        const glow =
          effectiveBadgeMode === 'translate'
            ? 'rgba(56,189,248,.22)'
            : effectiveBadgeMode === 'rotate'
            ? 'rgba(251,146,60,.22)'
            : 'rgba(167,139,250,.22)';

        const overlaySize = isComboSimple ? 140 : 92;
        fixedGizmoOverlay.style.width = `${overlaySize}px`;
        fixedGizmoOverlay.style.height = `${overlaySize}px`;
        fixedComboRotRing.style.display = isComboSimple && hasComboRot ? 'block' : 'none';
        fixedComboScaleRing.style.display = isComboSimple && hasComboScale ? 'block' : 'none';
        if (isComboSimple) {
          const rotActive = activeDragMode === 'rotate';
          const scaleActive = activeDragMode === 'scale';
          const moveActive = activeDragMode === 'translate';
          fixedComboRotRing.style.borderStyle = rotActive ? 'solid' : 'dashed';
          fixedComboRotRing.style.borderColor = rotActive ? '#f97316' : 'rgba(251,146,60,0.85)';
          fixedComboRotRing.style.boxShadow = rotActive ? '0 0 18px rgba(249,115,22,0.45)' : 'none';
          fixedComboScaleRing.style.borderStyle = scaleActive ? 'solid' : 'dashed';
          fixedComboScaleRing.style.borderColor = scaleActive ? '#c4b5fd' : 'rgba(167,139,250,0.85)';
          fixedComboScaleRing.style.boxShadow = scaleActive ? '0 0 16px rgba(167,139,250,0.45)' : 'none';
          fixedGizmoRing.style.inset = '48px';
          fixedGizmoRing.style.borderStyle = moveActive || (!hasComboMove && scaleActive) ? 'solid' : 'dashed';
          fixedGizmoRing.style.borderColor = hasComboMove ? '#38bdf8' : '#a78bfa';
          fixedGizmoRing.style.boxShadow =
            moveActive
              ? '0 0 14px rgba(56,189,248,0.48)'
              : !hasComboMove && scaleActive
              ? '0 0 14px rgba(167,139,250,0.48)'
              : 'none';
          fixedGizmoDot.textContent = hasComboMove ? 'M' : 'S';
          fixedGizmoDot.style.background = hasComboMove
            ? 'radial-gradient(circle,#0ea5e9 0 11px,rgba(14,165,233,.28) 12px 19px,transparent 20px)'
            : 'radial-gradient(circle,#8b5cf6 0 11px,rgba(167,139,250,.28) 12px 19px,transparent 20px)';
          fixedGizmoGuide.style.display = 'none';
          fixedGizmoLine.style.display = 'none';
        } else {
          fixedGizmoRing.style.inset = '4px';
          fixedGizmoRing.style.boxShadow = 'none';
          fixedGizmoDot.textContent = '';
          fixedGizmoRing.style.borderColor = color;
          fixedGizmoGuide.style.background = color;
          fixedGizmoGuide.style.display = mode === 'scale' ? 'block' : 'none';
          fixedGizmoDot.style.background = `radial-gradient(circle,${color} 0 9px,${glow} 10px 18px,transparent 19px)`;
          fixedGizmoLine.style.display = mode === 'rotate' && rotationZeroAngle !== null ? 'block' : 'none';
          if (rotationZeroAngle !== null) fixedGizmoLine.style.transform = `translate(-50%,-50%) rotate(${-rotationZeroAngle}rad)`;
          fixedGizmoRing.style.borderStyle = 'dashed';
        }

        const comboShortLabel = comboList
          .map((m) => (m === 'translate' ? 'M' : m === 'rotate' ? 'R' : 'S'))
          .join('+');
        const activeLabel = activeDragMode
          ? activeDragMode === 'translate'
            ? 'GESER'
            : activeDragMode === 'rotate'
            ? 'PUTAR'
            : 'SKALA'
          : isComboSimple
          ? comboShortLabel
          : mode === 'translate'
          ? 'MOVE'
          : mode === 'rotate'
          ? 'ROT'
          : 'SCALE';

        if (shouldUseCursorBridge) {
          hideMagnetOverlaysFn();
          resetCursorCrossStyleFn();
          setCursorAxisBadgeFn(null, false);
          lastFixedAnchorScreen = { x: anchorScreenX, y: anchorScreenY };
          const shouldHideMouse = cursorMultiTouchActive || Boolean(p.cursorSelectionSettings?.hideMouse);
          if (shouldHideMouse) {
            fixedGizmoOverlay.style.display = 'none';
            fixedGizmoBadge.style.display = 'none';
            drawCursorReticleAtFn(anchorScreenX, anchorScreenY, 32, color, fill, cross, true, false);
            return;
          }
          fixedGizmoOverlay.style.display = 'block';
          // Keep the simple gizmo anchored right where the virtual mouse lives so your eye & thumb never lose it.
          ensureCursorInitFn(Math.max(1, rect.width), Math.max(1, rect.height));
          const mp = getVmPosFn();
          fixedGizmoOverlay.style.left = `${mp.x}px`;
          fixedGizmoOverlay.style.top = `${mp.y}px`;
          fixedGizmoBadge.style.display = 'block';
          fixedGizmoBadge.style.top = isComboSimple ? '-56px' : '-12px';
          fixedGizmoBadge.textContent = activeLabel;
          fixedGizmoBadge.style.borderColor = color;
          fixedGizmoBadge.style.color = cross;
          // Place the cursor reticle on the active selection with the same tether style as selection mode.
          const isFixedTracking = (p.cursorSelectionSettings?.trackingMode ?? 'mouse') === 'fixed';
          drawCursorReticleAtFn(anchorScreenX, anchorScreenY, 32, color, fill, cross, isFixedTracking, true);
        } else {
          fixedGizmoOverlay.style.display = 'block';
          fixedGizmoOverlay.style.left = `${anchorScreenX}px`;
          fixedGizmoOverlay.style.top = `${anchorScreenY}px`;
          fixedGizmoBadge.style.display = isComboSimple ? 'block' : 'none';
          if (isComboSimple) {
            fixedGizmoBadge.style.top = '-56px';
            fixedGizmoBadge.textContent = activeLabel;
            fixedGizmoBadge.style.borderColor = color;
            fixedGizmoBadge.style.color = cross;
          }
          if (wasOwningCursor) hideCursorOverlaysFn();
        }
        fixedGizmoRing.title = isComboSimple
          ? 'Inti tengah: Geser · Lingkaran ungu: Skala · Lingkaran luar oranye: Putar'
          : mode === 'rotate'
          ? rotationZeroAngle === null ? 'Seret titik pusat untuk menetapkan arah 0°' : 'Seret pada lingkaran untuk memutar'
          : mode === 'scale' ? 'Seret titik ke kiri-atas untuk mengecilkan, kanan-bawah untuk membesarkan' : 'Seret titik untuk menggeser';
      };
      syncFixedGizmoOverlay = syncFixedGizmo;

      const getFixedPlanePoint = (clientX: number, clientY: number) => {
        const cam = runtimeRef.current?.activeCamera ?? activeCamera;
        const rect = renderer.domElement.getBoundingClientRect();
        fixedPointer.set(
          ((clientX - rect.left) / Math.max(1, rect.width)) * 2 - 1,
          -((clientY - rect.top) / Math.max(1, rect.height)) * 2 + 1
        );
        fixedRaycaster.setFromCamera(fixedPointer, cam);
        const axis = getFixedViewAxis();
        if (!axis) return null;
        fixedPlane.setFromNormalAndCoplanarPoint(axis, anchor.position);
        return fixedRaycaster.ray.intersectPlane(fixedPlane, fixedPlanePoint)?.clone() ?? null;
      };
      const startFixedDragInternal = (
        event: PointerEvent,
        opts: { moveMouseToTouch: boolean; bypassHitCheck: boolean; captureRing: boolean }
      ): boolean => {
        if (fixedDrag || (event.pointerType === 'mouse' && event.button !== 0)) return false;
        if (!opts.bypassHitCheck && fixedGizmoOverlay.style.display === 'none') return false;
        const p = propsRef.current;
        const mode = p.transformMode;
        const comboList = (p.comboTransformModes ?? []).filter(
          (m): m is BasicTransformMode => m === 'translate' || m === 'rotate' || m === 'scale'
        );
        const isComboSimple = comboList.length >= 2;
        if (!isComboSimple && mode !== 'translate' && mode !== 'rotate' && mode !== 'scale') return false;

        const rendererRect = renderer.domElement.getBoundingClientRect();
        const containerRect = container.getBoundingClientRect();
        const w = Math.max(1, rendererRect.width);
        const h = Math.max(1, rendererRect.height);

        let centerX: number;
        let centerY: number;
        let chosenMode: BasicTransformMode = mode === 'rotate' || mode === 'scale' ? mode : 'translate';

        if (opts.moveMouseToTouch) {
          ensureCursorInitFn(w, h);
          const localX = event.clientX - containerRect.left;
          const localY = event.clientY - containerRect.top;
          const mp = getVmPosFn();
          mp.x = Math.max(46, Math.min(Math.max(46, w - 46), localX));
          mp.y = Math.max(46, Math.min(Math.max(46, h - 46), localY));
          centerX = containerRect.left + mp.x;
          centerY = containerRect.top + mp.y;
          if (isComboSimple) {
            chosenMode = comboList.includes('translate')
              ? 'translate'
              : comboList.includes('scale')
              ? 'scale'
              : 'rotate';
          }
          syncFixedGizmo();
        } else {
          const rect = fixedGizmoOverlay.getBoundingClientRect();
          centerX = rect.left + rect.width / 2;
          centerY = rect.top + rect.height / 2;
          const hitRadius = Math.hypot(event.clientX - centerX, event.clientY - centerY);
          if (isComboSimple) {
            if (!opts.bypassHitCheck && hitRadius > 74) return false;
            if (hitRadius <= 25) {
              chosenMode = comboList.includes('translate')
                ? 'translate'
                : comboList.includes('scale')
                ? 'scale'
                : 'rotate';
            } else if (hitRadius <= 47) {
              chosenMode = comboList.includes('scale')
                ? 'scale'
                : comboList.includes('rotate')
                ? 'rotate'
                : 'translate';
            } else {
              chosenMode = comboList.includes('rotate')
                ? 'rotate'
                : comboList.includes('scale')
                ? 'scale'
                : 'translate';
            }
          } else if (!opts.bypassHitCheck) {
            const isDot = event.target === fixedGizmoDot;
            if (mode !== 'rotate' && !isDot) return false;
            if (mode === 'rotate' && rotationZeroAngle === null && !isDot) return false;
            if (mode === 'rotate' && rotationZeroAngle !== null && hitRadius > 48) return false;
          }
        }

        const previousOrbitEnabled = orbit.enabled;
        if (opts.captureRing) {
          const capTarget = (event.currentTarget as HTMLElement | null) ?? fixedGizmoRing;
          capTarget.setPointerCapture(event.pointerId);
        }
        if (!isComboSimple && chosenMode === 'rotate' && rotationZeroAngle === null) {
          fixedDrag = {
            pointerId: event.pointerId,
            mode: 'calibrate',
            startX: opts.moveMouseToTouch ? event.clientX : centerX,
            startY: opts.moveMouseToTouch ? event.clientY : centerY,
            startAnchorPosition: anchor.position.clone(),
            startAnchorQuaternion: anchor.quaternion.clone(),
            startAnchorScale: anchor.scale.clone(),
            startPlanePoint: null,
            startAngle: 0,
            startAnglePending: false,
            previousOrbitEnabled,
            moved: false,
          };
          orbit.enabled = false;
          return true;
        }
        const planePoint = chosenMode === 'translate' ? getFixedPlanePoint(event.clientX, event.clientY) : null;
        const startDist = Math.hypot(event.clientX - centerX, event.clientY - centerY);
        fixedDrag = {
          pointerId: event.pointerId,
          mode: chosenMode,
          startX: event.clientX,
          startY: event.clientY,
          startAnchorPosition: anchor.position.clone(),
          startAnchorQuaternion: anchor.quaternion.clone(),
          startAnchorScale: anchor.scale.clone(),
          startPlanePoint: planePoint,
          startAngle: Math.atan2(-(event.clientY - centerY), event.clientX - centerX),
          startDist,
          isCombo: isComboSimple,
          startAnglePending: chosenMode === 'rotate' && opts.moveMouseToTouch,
          previousOrbitEnabled,
          moved: false,
        };
        orbit.enabled = false;
        anchor.updateMatrixWorld();
        transform.dispatchEvent({ type: 'dragging-changed', value: true });
        return true;
      };

      const applyFixedDragMove = (event: PointerEvent) => {
        const drag = fixedDrag;
        if (!drag || drag.pointerId !== event.pointerId) return false;
        const dx = event.clientX - drag.startX;
        const dy = event.clientY - drag.startY;
        if (drag.mode === 'calibrate') {
          if (Math.hypot(dx, dy) > 10) {
            rotationZeroAngle = Math.atan2(-dy, dx);
            drag.moved = true;
          }
          syncFixedGizmo();
          requestRender();
          return true;
        }
        if (drag.mode === 'translate' && drag.startPlanePoint) {
          const nextPoint = getFixedPlanePoint(event.clientX, event.clientY);
          if (nextPoint) anchor.position.copy(drag.startAnchorPosition).add(nextPoint.sub(drag.startPlanePoint));
        } else if (drag.mode === 'rotate') {
          if (drag.startAnglePending) {
            if (Math.hypot(dx, dy) < 6) return true;
            drag.startAngle = Math.atan2(-dy, dx);
            drag.startAnglePending = false;
            return true;
          }
          const isOverlayVisible = fixedGizmoOverlay.style.display !== 'none';
          const rect = isOverlayVisible ? fixedGizmoOverlay.getBoundingClientRect() : null;
          const containerRect = isOverlayVisible ? null : container.getBoundingClientRect();
          const mp = isOverlayVisible ? null : getVmPosFn();
          const rotCenterX = rect ? rect.left + rect.width / 2 : containerRect!.left + mp!.x;
          const rotCenterY = rect ? rect.top + rect.height / 2 : containerRect!.top + mp!.y;
          const angle = Math.atan2(-(event.clientY - rotCenterY), event.clientX - rotCenterX);
          let delta = angle - drag.startAngle;
          delta = Math.atan2(Math.sin(delta), Math.cos(delta));
          const axis = getFixedViewAxis();
          if (axis) {
            anchor.quaternion.copy(
              new THREE.Quaternion().setFromAxisAngle(axis, delta).multiply(drag.startAnchorQuaternion)
            );
          }
        } else if (drag.mode === 'scale') {
          let factor: number;
          if (drag.isCombo && (drag.startDist ?? 0) > 18) {
            const isOverlayVisible = fixedGizmoOverlay.style.display !== 'none';
            const rect = isOverlayVisible ? fixedGizmoOverlay.getBoundingClientRect() : null;
            const containerRect = isOverlayVisible ? null : container.getBoundingClientRect();
            const mp = isOverlayVisible ? null : getVmPosFn();
            const scCenterX = rect ? rect.left + rect.width / 2 : containerRect!.left + mp!.x;
            const scCenterY = rect ? rect.top + rect.height / 2 : containerRect!.top + mp!.y;
            const curDist = Math.hypot(event.clientX - scCenterX, event.clientY - scCenterY);
            factor = THREE.MathUtils.clamp(curDist / Math.max(12, drag.startDist!), 0.01, 100);
          } else {
            const diagonal = (dx + dy) / Math.SQRT2;
            factor = THREE.MathUtils.clamp(Math.exp(diagonal / 150), 0.001, 1000);
          }
          anchor.scale.copy(drag.startAnchorScale).multiplyScalar(factor);
        }
        drag.moved = drag.moved || Math.hypot(dx, dy) > 0.5;
        anchor.updateMatrixWorld();
        transform.dispatchEvent({ type: 'objectChange' });
        syncFixedGizmo();
        requestRender();
        return true;
      };

      const releaseFixedDrag = (restoreOrbit: boolean) => {
        const drag = fixedDrag;
        if (!drag) return null;
        fixedDrag = null;
        if (drag.mode === 'calibrate') {
          if (!drag.moved) rotationZeroAngle = null;
        } else {
          transform.dispatchEvent({ type: 'dragging-changed', value: false });
        }
        if (restoreOrbit && drag.previousOrbitEnabled !== undefined) {
          orbit.enabled = drag.previousOrbitEnabled;
        }
        return drag;
      };

      const onFixedPointerDown = (event: PointerEvent) => {
        if (fixedGizmoOwnsCursorOverlay) return;
        if (fixedDrag || !event.isPrimary || (event.pointerType === 'mouse' && event.button !== 0)) return;
        if (startFixedDragInternal(event, { moveMouseToTouch: false, bypassHitCheck: false, captureRing: true })) {
          event.preventDefault();
          event.stopPropagation();
        }
      };
      const onFixedPointerMove = (event: PointerEvent) => {
        if (fixedGizmoOwnsCursorOverlay) return;
        if (applyFixedDragMove(event)) {
          event.preventDefault();
          event.stopPropagation();
        }
      };
      const finishFixedPointer = (event: PointerEvent) => {
        if (fixedGizmoOwnsCursorOverlay) return;
        const drag = fixedDrag;
        if (!drag || drag.pointerId !== event.pointerId) return;
        event.preventDefault();
        event.stopPropagation();
        releaseFixedDrag(true);
        syncFixedGizmo();
        requestRender();
      };
      for (const ringEl of [fixedGizmoRing, fixedComboScaleRing, fixedComboRotRing]) {
        ringEl.addEventListener('pointerdown', onFixedPointerDown);
        ringEl.addEventListener('pointermove', onFixedPointerMove);
        ringEl.addEventListener('pointerup', finishFixedPointer);
        ringEl.addEventListener('pointercancel', finishFixedPointer);
      }

      // Virtual mouse & radius cursor overlays for selectionToolMode === 'cursor'
      const virtualCursorTether = document.createElement('div');
      virtualCursorTether.style.cssText = 'position:absolute;height:0;border-top:2px dashed rgba(56,189,248,0.45);transform-origin:0 50%;pointer-events:none;z-index:20;display:none;';

      const virtualCursorOverlay = document.createElement('div');
      virtualCursorOverlay.style.cssText = 'position:absolute;transform:translate(-50%,-50%);border-radius:9999px;border:2px solid #38bdf8;background:rgba(56,189,248,0.12);box-sizing:border-box;pointer-events:none;z-index:21;display:none;';
      const vcCrossH = document.createElement('div');
      vcCrossH.style.cssText = 'position:absolute;left:50%;top:50%;width:16px;height:2px;margin-left:-8px;margin-top:-1px;background:#e0f2fe;border-radius:1px;box-shadow:0 0 4px rgba(14,165,233,0.9);';
      const vcCrossV = document.createElement('div');
      vcCrossV.style.cssText = 'position:absolute;left:50%;top:50%;width:2px;height:16px;margin-left:-1px;margin-top:-8px;background:#e0f2fe;border-radius:1px;box-shadow:0 0 4px rgba(14,165,233,0.9);';
      const vcCenterDot = document.createElement('div');
      vcCenterDot.style.cssText = 'position:absolute;left:50%;top:50%;width:6px;height:6px;margin:-3px;border-radius:9999px;background:#38bdf8;box-shadow:0 0 6px rgba(56,189,248,0.95);';
      const vcAxisBadge = document.createElement('div');
      vcAxisBadge.style.cssText = 'position:absolute;left:50%;top:-20px;transform:translateX(-50%);padding:1px 6px;border-radius:9999px;background:#0f172a;border:1px solid rgba(250,204,21,0.8);color:#fef08a;font-size:9px;font-weight:700;letter-spacing:0.04em;white-space:nowrap;pointer-events:none;line-height:14px;display:none;';
      virtualCursorOverlay.append(vcCrossH, vcCrossV, vcCenterDot, vcAxisBadge);

      // Virtual mouse handle visually styled like "gizmo sederhana"
      const virtualMouseOverlay = document.createElement('div');
      virtualMouseOverlay.style.cssText = 'position:absolute;width:88px;height:88px;transform:translate(-50%,-50%);z-index:22;display:none;pointer-events:none;touch-action:none;';
      const virtualMouseRing = document.createElement('div');
      virtualMouseRing.style.cssText = 'position:absolute;inset:2px;border:2px dashed #38bdf8;border-radius:9999px;box-sizing:border-box;background:rgba(15,23,42,0.42);backdrop-filter:blur(4px);pointer-events:auto;touch-action:none;cursor:grab;';
      const virtualMouseBadge = document.createElement('div');
      virtualMouseBadge.style.cssText = 'position:absolute;left:50%;top:-10px;transform:translateX(-50%);padding:1px 6px;border-radius:9999px;background:#0f172a;border:1px solid rgba(56,189,248,0.65);color:#bae6fd;font-size:9px;font-weight:700;letter-spacing:0.04em;white-space:nowrap;pointer-events:none;line-height:14px;';
      virtualMouseBadge.textContent = 'MOUSE';
      const virtualMouseDot = document.createElement('button');
      virtualMouseDot.type = 'button';
      virtualMouseDot.setAttribute('aria-label', 'Virtual mouse untuk menggerakkan kursor seleksi');
      virtualMouseDot.style.cssText = 'position:absolute;left:50%;top:50%;width:44px;height:44px;margin:-22px;border:0;border-radius:9999px;background:radial-gradient(circle,#38bdf8 0 9px,rgba(56,189,248,0.22) 10px 18px,transparent 19px);padding:0;touch-action:none;pointer-events:auto;cursor:grab;transition:transform 0.08s ease-out;';
      virtualMouseRing.append(virtualMouseBadge, virtualMouseDot);
      virtualMouseOverlay.append(virtualMouseRing);
      // Magnet snap line & orange vertex highlight overlays (no drop-shadow or will-change layer explosion)
      const virtualMagnetLine = document.createElement('div');
      virtualMagnetLine.style.cssText = 'position:absolute;left:0;top:0;height:0;border-top:2px dashed #fb923c;transform-origin:0 50%;pointer-events:none;z-index:21;display:none;';
      const virtualMagnetRing = document.createElement('div');
      virtualMagnetRing.style.cssText = 'position:absolute;left:0;top:0;width:18px;height:18px;border-radius:9999px;border:2.5px solid #f97316;background:rgba(249,115,22,0.22);box-sizing:border-box;pointer-events:none;z-index:22;display:none;';
      const virtualMagnetPoolLayer = document.createElement('div');
      virtualMagnetPoolLayer.style.cssText = 'position:absolute;inset:0;pointer-events:none;z-index:21;overflow:hidden;';
      const MAX_EXTRA_MAGNET_OVERLAYS = 31;
      const magnetPoolItems: Array<{ line: HTMLDivElement; ring: HTMLDivElement }> = [];
      for (let i = 0; i < MAX_EXTRA_MAGNET_OVERLAYS; i++) {
        const line = document.createElement('div');
        line.style.cssText = 'position:absolute;left:0;top:0;height:0;border-top:1.5px dashed rgba(251,146,60,0.85);transform-origin:0 50%;pointer-events:none;display:none;';
        const ring = document.createElement('div');
        ring.style.cssText = 'position:absolute;left:0;top:0;width:16px;height:16px;border-radius:9999px;border:2px solid #f97316;background:rgba(249,115,22,0.18);box-sizing:border-box;pointer-events:none;display:none;';
        virtualMagnetPoolLayer.append(line, ring);
        magnetPoolItems.push({ line, ring });
      }
      // Axis lock status banner (always visible when an axis is locked on the regular 3D gizmo, even if virtual mouse is hidden)
      const axisLockBanner = document.createElement('div');
      axisLockBanner.style.cssText = 'position:absolute;left:50%;top:14px;transform:translateX(-50%);display:none;align-items:center;gap:6px;padding:4px 11px;border-radius:9999px;background:rgba(67,20,7,0.92);border:1.5px solid rgba(249,115,22,0.95);color:#ffedd5;font-size:11px;font-weight:700;letter-spacing:0.04em;white-space:nowrap;pointer-events:none;z-index:25;box-shadow:0 4px 16px rgba(0,0,0,0.45);backdrop-filter:blur(6px);';
      const axisLockIcon = document.createElement('span');
      axisLockIcon.style.cssText = 'display:inline-flex;align-items:center;justify-content:center;width:13px;height:13px;line-height:0;';
      axisLockIcon.innerHTML = '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="11" width="18" height="11" rx="2" ry="2"></rect><path d="M7 11V7a5 5 0 0 1 10 0v4"></path></svg>';
      const axisLockText = document.createElement('span');
      const axisLockHint = document.createElement('span');
      axisLockHint.style.cssText = 'font-size:9px;font-weight:600;opacity:0.78;letter-spacing:0.02em;margin-left:2px;';
      axisLockBanner.append(axisLockIcon, axisLockText, axisLockHint);

      container.append(virtualCursorTether, virtualMagnetPoolLayer, virtualMagnetLine, virtualCursorOverlay, virtualMagnetRing, virtualMouseOverlay, axisLockBanner);

      // 3D Viewport Snap System visual overlays (no backdrop-filter over active WebGL canvas)
      const snapGuideLine = document.createElement('div');
      snapGuideLine.style.cssText = 'position:absolute;left:0;top:0;height:0;border-top:1.5px dashed rgba(251,191,36,0.9);transform-origin:0 50%;pointer-events:none;z-index:23;display:none;';
      const snapTargetMarker = document.createElement('div');
      snapTargetMarker.style.cssText = 'position:absolute;left:0;top:0;width:16px;height:16px;border:2.5px solid #fbbf24;border-radius:9999px;background:rgba(251,191,36,0.18);box-sizing:border-box;pointer-events:none;z-index:24;display:none;transform:translate(-50%,-50%);';
      const snapHudBadge = document.createElement('div');
      snapHudBadge.style.cssText = 'position:absolute;left:0;top:0;padding:2px 7px;border-radius:6px;background:rgba(15,23,42,0.94);border:1px solid rgba(251,191,36,0.75);color:#fef3c7;font-size:10px;font-weight:700;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;white-space:nowrap;pointer-events:none;z-index:24;display:none;transform:translate(-50%,-140%);';
      container.append(snapGuideLine, snapTargetMarker, snapHudBadge);

      const hideSnapOverlays = () => {
        snapGuideLine.style.display = 'none';
        snapTargetMarker.style.display = 'none';
        snapHudBadge.style.display = 'none';
      };
      let lastSnapPointerClient: { x: number; y: number } | null = null;
      const onSnapTrackPointer = (ev: PointerEvent) => {
        lastSnapPointerClient = { x: ev.clientX, y: ev.clientY };
      };
      window.addEventListener('pointermove', onSnapTrackPointer, { passive: true });

      let vmInitialized = false;
      let vmPos = { x: 0, y: 0 };
      let vcPos = { x: 0, y: 0 };
      let vcFixedOffset = { x: 0, y: -110 };
      let prevCursorTrackingMode: 'mouse' | 'fixed' | null = null;
      let vmDrag: {
        pointerId: number;
        lastX: number;
        lastY: number;
        startX: number;
        startY: number;
        previousOrbitEnabled: boolean;
      } | null = null;
      const cursorTouchPointers = new Map<number, { x: number; y: number }>();
      let cursorTwoFingerNav: {
        prevMidX: number;
        prevMidY: number;
        prevDist: number;
        restoreOrbitEnabled: boolean;
      } | null = null;
      let cursorSavedRestoreOrbit = true;
      const _twoFingerRight = new THREE.Vector3();
      const _twoFingerUp = new THREE.Vector3();
      const _twoFingerOffset = new THREE.Vector3();
      const _magnetNdc = new THREE.Vector2();
      const _magnetVpSize = new THREE.Vector2();
      const _magnetVpMat = new THREE.Matrix4();
      const _magnetNormMat = new THREE.Matrix3();
      const _magnetFaceNorm = new THREE.Vector3();
      const _magnetWorld = new THREE.Vector3();

      const hasSelectionNow = (p: Viewport3DProps) =>
        p.selectionMode === 'object' || p.selectionMode === 'group'
          ? Boolean(p.activeObjectId) ||
            (p.selectionMode === 'object' && Boolean(p.selectedGroupId)) ||
            p.rigSelection?.kind === 'armature'
          : p.selectionMode === 'bone'
          ? p.rigSelection?.kind === 'bone'
          : p.selectionMode === 'vertex'
          ? p.selectedVerts.length > 0
          : p.selectionMode === 'edge'
          ? p.selectedEdges.length > 0
          : p.selectedFaces.length > 0;

      const isSelectionTransformMode = (mode: TransformMode) =>
        mode === 'translate' || mode === 'rotate' || mode === 'scale' || mode === 'extrude';

      const canUseSelectionTool = (p: Viewport3DProps) =>
        !p.drawMode &&
        !p.navigationOnly &&
        !p.paintSettings.enabled &&
        !p.editMirrorPlane &&
        !p.loopCutPickMode &&
        !(p.rigMode && p.rigSelection) &&
        (p.transformMode === 'select' ||
          (isSelectionTransformMode(p.transformMode) && !hasSelectionNow(p)));

      const isCursorModeVisible = () => {
        const p = propsRef.current;
        return Boolean(p.selectionToolMode === 'cursor' && canUseSelectionTool(p));
      };

      const ensureCursorPositions = (w: number, h: number) => {
        if (!vmInitialized && w > 20 && h > 20) {
          vmInitialized = true;
          vmPos = {
            x: Math.max(52, Math.min(w - 52, w * 0.68)),
            y: Math.max(52, Math.min(h - 52, h * 0.72)),
          };
          vcPos = {
            x: Math.max(24, Math.min(w - 24, w * 0.5)),
            y: Math.max(24, Math.min(h - 24, h * 0.45)),
          };
          vcFixedOffset = { x: 0, y: -110 };
        }
        // Keep mouse inside viewport on resize
        vmPos.x = Math.max(46, Math.min(Math.max(46, w - 46), vmPos.x));
        vmPos.y = Math.max(46, Math.min(Math.max(46, h - 46), vmPos.y));
        const mode = propsRef.current.cursorSelectionSettings?.trackingMode ?? 'mouse';
        if (mode === 'fixed') {
          vcPos.x = vmPos.x + vcFixedOffset.x;
          vcPos.y = vmPos.y + vcFixedOffset.y;
        } else {
          vcPos.x = Math.max(12, Math.min(Math.max(12, w - 12), vcPos.x));
          vcPos.y = Math.max(12, Math.min(Math.max(12, h - 12), vcPos.y));
        }
      };

      const sameSetSorted = <T extends string | number>(current: T[], next: Set<T>): boolean => {
        if (current.length !== next.size) return false;
        for (let i = 0; i < current.length; i++) {
          if (!next.has(current[i])) return false;
        }
        return true;
      };

      const hideMagnetOverlays = () => {
        virtualMagnetLine.style.display = 'none';
        virtualMagnetRing.style.display = 'none';
        for (let i = 0; i < magnetPoolItems.length; i++) {
          magnetPoolItems[i].line.style.display = 'none';
          magnetPoolItems[i].ring.style.display = 'none';
        }
      };
      hideMagnetOverlaysFn = hideMagnetOverlays;
      resetCursorCrossStyleFn = () => {
        vcCrossH.style.width = '16px';
        vcCrossH.style.marginLeft = '-8px';
        vcCrossH.style.boxShadow = '0 0 4px rgba(14,165,233,0.9)';
        vcCrossV.style.height = '16px';
        vcCrossV.style.marginTop = '-8px';
        vcCrossV.style.boxShadow = '0 0 4px rgba(14,165,233,0.9)';
        vcCenterDot.style.display = 'block';
      };

      type MagnetHit =
        | { kind: 'object'; objectId: string; x: number; y: number; dist: number }
        | { kind: 'vertex'; origVertId: number; x: number; y: number; dist: number; objectId: string }
        | { kind: 'edge'; origEdgeKey: EdgeKey; x: number; y: number; dist: number; objectId: string }
        | { kind: 'face'; origFaceId: number; x: number; y: number; dist: number; objectId: string };

      const magnetVertMapCache = new WeakMap<MeshData, ReturnType<typeof getVertMap>>();
      const magnetEdgeMapCache = new WeakMap<MeshData, Map<EdgeKey, ReturnType<typeof getEdgeMap> extends Map<EdgeKey, infer T> ? T : never>>();
      const getVertMapCached = (mesh: MeshData) => {
        let map = magnetVertMapCache.get(mesh);
        if (!map) {
          map = getVertMap(mesh);
          magnetVertMapCache.set(mesh, map);
        }
        return map;
      };
      const getEdgeMapCached = (mesh: MeshData) => {
        let map = magnetEdgeMapCache.get(mesh);
        if (!map) {
          map = getEdgeMap(mesh);
          magnetEdgeMapCache.set(mesh, map);
        }
        return map;
      };

      const magnetLastVp = new Float32Array(16);
      let magnetLastQuery: {
        mode: SelectionMode;
        objectId: string | null;
        candidateMesh: MeshData | null;
        onlyVisible: boolean;
        px: number;
        py: number;
        radius: number;
        multi: boolean;
        hits: MagnetHit[];
      } | null = null;
      let magnetObjCentroidCache: { objectsRef: SceneObject[]; ids: string[]; centroids: Float32Array; count: number } | null = null;

      const sameLastVp = (elems: ArrayLike<number>): boolean => {
        for (let i = 0; i < 16; i++) {
          if (Math.abs(magnetLastVp[i] - elems[i]) > 1e-5) return false;
        }
        return true;
      };

      const findMagnetTargets = (px: number, py: number, radius: number, multi: boolean): MagnetHit[] => {
        const p = propsRef.current;
        const rt = runtimeRef.current;
        if (!rt) return [];
        const cam = rt.activeCamera ?? activeCamera;
        renderer.getSize(_magnetVpSize);
        const rectW = Math.max(1, _magnetVpSize.x);
        const rectH = Math.max(1, _magnetVpSize.y);
        const halfW = rectW * 0.5;
        const halfH = rectH * 0.5;
        const limit = radius + 0.001;
        const limitSq = limit * limit;

        cam.updateMatrixWorld(false);
        _magnetVpMat.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
        const m = _magnetVpMat.elements;

        if (p.selectionMode === 'object' || p.selectionMode === 'group') {
          const objById = new Map(p.objects.map((o) => [o.id, o]));
          const colById = new Map((p.collections ?? []).map((c) => [c.id, c]));
          const grpById = new Map((p.objectGroups ?? []).map((g) => [g.id, g]));
          if (!magnetObjCentroidCache || magnetObjCentroidCache.objectsRef !== p.objects) {
            const ids: string[] = [];
            const centroids = new Float32Array(p.objects.length * 3);
            let cnt = 0;
            for (const obj of p.objects) {
              const verts = obj.mesh.vertices;
              if (verts.length === 0) continue;
              let sx = 0, sy = 0, sz = 0;
              for (let i = 0; i < verts.length; i++) {
                sx += verts[i].pos[0];
                sy += verts[i].pos[1];
                sz += verts[i].pos[2];
              }
              const invN = 1 / verts.length;
              ids.push(obj.id);
              centroids[cnt * 3] = sx * invN;
              centroids[cnt * 3 + 1] = sy * invN;
              centroids[cnt * 3 + 2] = sz * invN;
              cnt++;
            }
            magnetObjCentroidCache = { objectsRef: p.objects, ids, centroids, count: cnt };
          }
          let bestObj: MagnetHit | null = null;
          let bestObjDistSq = limitSq;
          for (let i = 0; i < magnetObjCentroidCache.count; i++) {
            const objId = magnetObjCentroidCache.ids[i];
            const obj = objById.get(objId);
            if (!obj || !isObjectEffectivelyVisible(obj, objById, colById, grpById)) continue;
            if (p.selectionMode === 'group' && p.selectedGroupId && obj.groupId !== p.selectedGroupId) continue;
            const cx = magnetObjCentroidCache.centroids[i * 3];
            const cy = magnetObjCentroidCache.centroids[i * 3 + 1];
            const cz = magnetObjCentroidCache.centroids[i * 3 + 2];
            const w = m[3] * cx + m[7] * cy + m[11] * cz + m[15];
            if (Math.abs(w) < 1e-7) continue;
            const invW = 1 / w;
            const nz = (m[2] * cx + m[6] * cy + m[10] * cz + m[14]) * invW;
            if (nz < -1 || nz > 1) continue;
            const ox = ((m[0] * cx + m[4] * cy + m[8] * cz + m[12]) * invW + 1) * halfW;
            const oy = (1 - (m[1] * cx + m[5] * cy + m[9] * cz + m[13]) * invW) * halfH;
            const dx = ox - px;
            const dy = oy - py;
            const dSq = dx * dx + dy * dy;
            if (dSq < bestObjDistSq) {
              bestObjDistSq = dSq;
              bestObj = { kind: 'object', objectId: objId, x: ox, y: oy, dist: Math.sqrt(dSq) };
            }
          }
          if (bestObj) return [bestObj];
          _magnetNdc.set((px / rectW) * 2 - 1, -(py / rectH) * 2 + 1);
          raycaster.setFromCamera(_magnetNdc, cam);
          const pickMeshes: THREE.Object3D[] = [];
          for (const obj of p.objects) {
            if (!isObjectEffectivelyVisible(obj, objById, colById, grpById)) continue;
            if (p.selectionMode === 'group' && p.selectedGroupId && obj.groupId !== p.selectedGroupId) continue;
            const entry = rt.cageHitMeshes.get(obj.id) ?? rt.baseHitMeshes.get(obj.id);
            if (entry) pickMeshes.push(entry.mesh);
          }
          const rayHits = pickMeshes.length > 0 ? raycaster.intersectObjects(pickMeshes, false) : [];
          if (rayHits[0]) {
            const hitId = rayHits[0].object.userData.objectId as string | undefined;
            if (hitId) return [{ kind: 'object', objectId: hitId, x: px, y: py, dist: 0 }];
          }
          return [];
        }

        const activeObj = p.objects.find((obj) => obj.id === p.activeObjectId);
        if (!activeObj?.visible) return [];
        const mirrorEval = rt.mirrorEvalByObj.get(activeObj.id);
        const hasMirror = Boolean(
          mirrorEval &&
            activeObj.mirror.enabled &&
            (activeObj.mirror.axisX || activeObj.mirror.axisY || activeObj.mirror.axisZ)
        );
        const candidateMesh: MeshData =
          rt.cageMeshByObj.get(activeObj.id) ??
          (hasMirror && mirrorEval ? mirrorEval.mesh : activeObj.mesh);

        // Deduplicate immediate back-to-back calls (syncVirtualCursor + applyVirtualCursorSelection or idle rAF)
        if (
          magnetLastQuery &&
          magnetLastQuery.mode === p.selectionMode &&
          magnetLastQuery.objectId === activeObj.id &&
          magnetLastQuery.candidateMesh === candidateMesh &&
          magnetLastQuery.onlyVisible === Boolean(p.selectionOnlyVisible) &&
          magnetLastQuery.multi === multi &&
          Math.abs(magnetLastQuery.px - px) < 0.05 &&
          Math.abs(magnetLastQuery.py - py) < 0.05 &&
          Math.abs(magnetLastQuery.radius - radius) < 0.05 &&
          sameLastVp(m)
        ) {
          return magnetLastQuery.hits;
        }

        const occlusionEntry =
          rt.cageHitMeshes.get(activeObj.id) ?? rt.baseHitMeshes.get(activeObj.id);
        const occlusionMesh = occlusionEntry?.mesh;
        const lockMirror = Boolean(activeObj.mirror.lockMirroredSide);

        const isMagnetPointVisible = (
          wx: number,
          wy: number,
          wz: number,
          ndcX: number,
          ndcY: number,
          expectedFaceId?: number
        ) => {
          if (!p.selectionOnlyVisible || !occlusionMesh) return true;
          _magnetNdc.set(ndcX, ndcY);
          raycaster.setFromCamera(_magnetNdc, cam);
          const hits = raycaster.intersectObject(occlusionMesh, false);
          const firstHit = hits[0];
          if (!firstHit || !firstHit.face) return false;
          _magnetNormMat.getNormalMatrix(firstHit.object.matrixWorld);
          _magnetFaceNorm.copy(firstHit.face.normal).applyMatrix3(_magnetNormMat).normalize();
          if (_magnetFaceNorm.dot(raycaster.ray.direction) >= -1e-5) return false;
          if (expectedFaceId !== undefined) {
            const hitFaceId = occlusionEntry?.triToFaceId[firstHit.faceIndex ?? -1];
            return hitFaceId === expectedFaceId;
          }
          _magnetWorld.set(wx, wy, wz);
          const pointDist = raycaster.ray.origin.distanceTo(_magnetWorld);
          return Math.abs(firstHit.distance - pointDist) <= 0.12;
        };

        let result: MagnetHit[];
        let best: MagnetHit | null = null;
        let bestDistSq = limitSq;
        const multiMap = multi ? new Map<string | number, MagnetHit>() : null;
        const pushHit = (key: string | number, hit: MagnetHit, dSq: number) => {
          if (multiMap) {
            const prev = multiMap.get(key);
            if (!prev || hit.dist < prev.dist) multiMap.set(key, hit);
          } else if (dSq < bestDistSq) {
            bestDistSq = dSq;
            best = hit;
          }
        };

        if (p.selectionMode === 'edge') {
          const vertices = getVertMapCached(candidateMesh);
          const originalEdges = getEdgeMapCached(activeObj.mesh);
          for (const edge of getEdgeMapCached(candidateMesh).values()) {
            const va = vertices.get(edge.a);
            const vb = vertices.get(edge.b);
            if (!va || !vb) continue;

            const wa = m[3] * va.pos[0] + m[7] * va.pos[1] + m[11] * va.pos[2] + m[15];
            if (Math.abs(wa) < 1e-7) continue;
            const iwa = 1 / wa;
            const za = (m[2] * va.pos[0] + m[6] * va.pos[1] + m[10] * va.pos[2] + m[14]) * iwa;
            if (za < -1 || za > 1) continue;
            const ax = ((m[0] * va.pos[0] + m[4] * va.pos[1] + m[8] * va.pos[2] + m[12]) * iwa + 1) * halfW;
            const ay = (1 - (m[1] * va.pos[0] + m[5] * va.pos[1] + m[9] * va.pos[2] + m[13]) * iwa) * halfH;

            const wb = m[3] * vb.pos[0] + m[7] * vb.pos[1] + m[11] * vb.pos[2] + m[15];
            if (Math.abs(wb) < 1e-7) continue;
            const iwb = 1 / wb;
            const zb = (m[2] * vb.pos[0] + m[6] * vb.pos[1] + m[10] * vb.pos[2] + m[14]) * iwb;
            if (zb < -1 || zb > 1) continue;
            const bx = ((m[0] * vb.pos[0] + m[4] * vb.pos[1] + m[8] * vb.pos[2] + m[12]) * iwb + 1) * halfW;
            const by = (1 - (m[1] * vb.pos[0] + m[5] * vb.pos[1] + m[9] * vb.pos[2] + m[13]) * iwb) * halfH;

            const abx = bx - ax;
            const aby = by - ay;
            const abLenSq = abx * abx + aby * aby;
            const t = abLenSq > 1e-6 ? Math.max(0, Math.min(1, ((px - ax) * abx + (py - ay) * aby) / abLenSq)) : 0.5;
            const cx = ax + abx * t;
            const cy = ay + aby * t;
            const dx = cx - px;
            const dy = cy - py;
            const dSq = dx * dx + dy * dy;
            if (dSq >= (multi ? limitSq : bestDistSq)) continue;

            let originalKey = edge.key;
            if (hasMirror && mirrorEval) {
              const originA = mirrorEval.vertOrigins.get(edge.a);
              const originB = mirrorEval.vertOrigins.get(edge.b);
              if (
                !originA ||
                !originB ||
                originA.origVertId === null ||
                originB.origVertId === null ||
                (lockMirror && (isMirroredSign(originA.sign) || isMirroredSign(originB.sign)))
              ) {
                continue;
              }
              originalKey = makeEdgeKey(originA.origVertId, originB.origVertId);
            }
            if (!originalEdges.has(originalKey)) continue;

            const mx = (va.pos[0] + vb.pos[0]) * 0.5;
            const my = (va.pos[1] + vb.pos[1]) * 0.5;
            const mz = (va.pos[2] + vb.pos[2]) * 0.5;
            const wm = m[3] * mx + m[7] * my + m[11] * mz + m[15];
            if (Math.abs(wm) < 1e-7) continue;
            const iwm = 1 / wm;
            const zm = (m[2] * mx + m[6] * my + m[10] * mz + m[14]) * iwm;
            if (zm < -1 || zm > 1) continue;
            const ndcX = (m[0] * mx + m[4] * my + m[8] * mz + m[12]) * iwm;
            const ndcY = (m[1] * mx + m[5] * my + m[9] * mz + m[13]) * iwm;
            if (!isMagnetPointVisible(mx, my, mz, ndcX, ndcY)) continue;

            pushHit(originalKey, { kind: 'edge', origEdgeKey: originalKey, x: cx, y: cy, dist: Math.sqrt(dSq), objectId: activeObj.id }, dSq);
          }
          result = multiMap ? Array.from(multiMap.values()).sort((a, b) => a.dist - b.dist) : (best ? [best] : []);
        } else if (p.selectionMode === 'face') {
          const vertices = getVertMapCached(candidateMesh);
          for (const face of candidateMesh.faces) {
            let sumX = 0, sumY = 0, sumZ = 0, count = 0;
            for (const id of face.vertIds) {
              const vertex = vertices.get(id);
              if (!vertex) continue;
              sumX += vertex.pos[0];
              sumY += vertex.pos[1];
              sumZ += vertex.pos[2];
              count++;
            }
            if (count === 0) continue;
            const wx = sumX / count, wy = sumY / count, wz = sumZ / count;
            const w = m[3] * wx + m[7] * wy + m[11] * wz + m[15];
            if (Math.abs(w) < 1e-7) continue;
            const invW = 1 / w;
            const nz = (m[2] * wx + m[6] * wy + m[10] * wz + m[14]) * invW;
            if (nz < -1 || nz > 1) continue;
            const ndcX = (m[0] * wx + m[4] * wy + m[8] * wz + m[12]) * invW;
            const ndcY = (m[1] * wx + m[5] * wy + m[9] * wz + m[13]) * invW;
            const fx = (ndcX + 1) * halfW;
            const fy = (1 - ndcY) * halfH;
            const dx = fx - px;
            const dy = fy - py;
            const dSq = dx * dx + dy * dy;
            if (dSq >= (multi ? limitSq : bestDistSq)) continue;

            const origin = hasMirror && mirrorEval ? mirrorEval.faceOrigins.get(face.id) : undefined;
            if (lockMirror && origin && isMirroredSign(origin.sign)) continue;
            if (!isMagnetPointVisible(wx, wy, wz, ndcX, ndcY, face.id)) continue;

            const origFaceId = origin?.origFaceId ?? face.id;
            pushHit(origFaceId, { kind: 'face', origFaceId, x: fx, y: fy, dist: Math.sqrt(dSq), objectId: activeObj.id }, dSq);
          }
          result = multiMap ? Array.from(multiMap.values()).sort((a, b) => a.dist - b.dist) : (best ? [best] : []);
        } else {
          const verts = candidateMesh.vertices;
          for (let i = 0; i < verts.length; i++) {
            const vertex = verts[i];
            const wx = vertex.pos[0], wy = vertex.pos[1], wz = vertex.pos[2];
            const w = m[3] * wx + m[7] * wy + m[11] * wz + m[15];
            if (Math.abs(w) < 1e-7) continue;
            const invW = 1 / w;
            const nz = (m[2] * wx + m[6] * wy + m[10] * wz + m[14]) * invW;
            if (nz < -1 || nz > 1) continue;
            const ndcX = (m[0] * wx + m[4] * wy + m[8] * wz + m[12]) * invW;
            const ndcY = (m[1] * wx + m[5] * wy + m[9] * wz + m[13]) * invW;
            const sx = (ndcX + 1) * halfW;
            const sy = (1 - ndcY) * halfH;
            const dx = sx - px;
            const dy = sy - py;
            const dSq = dx * dx + dy * dy;
            if (dSq >= (multi ? limitSq : bestDistSq)) continue;

            let originalId = vertex.id;
            if (hasMirror && mirrorEval) {
              const origin = mirrorEval.vertOrigins.get(vertex.id);
              if (!origin || origin.origVertId === null) continue;
              if (lockMirror && isMirroredSign(origin.sign)) continue;
              originalId = origin.origVertId;
            }
            if (!isMagnetPointVisible(wx, wy, wz, ndcX, ndcY)) continue;

            pushHit(originalId, { kind: 'vertex', origVertId: originalId, x: sx, y: sy, dist: Math.sqrt(dSq), objectId: activeObj.id }, dSq);
          }
          result = multiMap ? Array.from(multiMap.values()).sort((a, b) => a.dist - b.dist) : (best ? [best] : []);
        }

        magnetLastVp.set(m);
        magnetLastQuery = {
          mode: p.selectionMode,
          objectId: activeObj.id,
          candidateMesh,
          onlyVisible: Boolean(p.selectionOnlyVisible),
          px,
          py,
          radius,
          multi,
          hits: result,
        };
        return result;
      };

      let skipNextAutoCursorSelect = false;

      const applyVirtualCursorSelection = () => {
        if (!isCursorModeVisible()) return;
        if (skipNextAutoCursorSelect) {
          skipNextAutoCursorSelect = false;
          return;
        }
        const p = propsRef.current;
        const radius = Math.max(16, Math.min(120, p.cursorSelectionSettings?.radius ?? 38));
        const isMagnet = Boolean(p.cursorSelectionSettings?.magnet);

        if (isMagnet) {
          const isMagnetMulti = Boolean(p.cursorSelectionSettings?.magnetMultiSelect);
          const magnetHits = findMagnetTargets(vcPos.x, vcPos.y, radius, isMagnetMulti);
          if (p.selectionMode === 'object' || p.selectionMode === 'group') {
            if (p.curveSkinEditMode) return;
            const primary = magnetHits.find((h) => {
              const o = p.objects.find((cand) => cand.id === h.objectId);
              return o && !isInternalObject(o);
            });
            if (primary) {
              if (p.multiSelect || primary.objectId !== p.activeObjectId) {
                p.onSelectObject(primary.objectId, p.multiSelect ? { multi: true } : undefined);
              }
            } else if (!p.multiSelect && p.activeObjectId) {
              p.onDeselectObject();
            }
            return;
          }
          const nextVerts = p.multiSelect ? new Set(p.selectedVerts) : new Set<number>();
          const nextEdges = p.multiSelect ? new Set(p.selectedEdges) : new Set<EdgeKey>();
          const nextFaces = p.multiSelect ? new Set(p.selectedFaces) : new Set<number>();
          for (const hit of magnetHits) {
            if (hit.kind === 'vertex') nextVerts.add(hit.origVertId);
            else if (hit.kind === 'edge') nextEdges.add(hit.origEdgeKey);
            else if (hit.kind === 'face') nextFaces.add(hit.origFaceId);
          }
          const changed =
            !sameSetSorted(p.selectedVerts, nextVerts) ||
            !sameSetSorted(p.selectedEdges, nextEdges) ||
            !sameSetSorted(p.selectedFaces, nextFaces);
          if (changed) {
            p.onUpdateSelection(Array.from(nextVerts), Array.from(nextEdges), Array.from(nextFaces));
          }
          return;
        }

        const result = collectSelectionArea(vcPos.x, vcPos.y, radius);

        if (p.selectionMode === 'object' || p.selectionMode === 'group') {
          if (p.curveSkinEditMode) return;
          const hitId = Array.from(result.objectIds)
            .filter((oid) => {
              const o = p.objects.find((cand) => cand.id === oid);
              return o && !isInternalObject(o);
            })
            .at(-1);
          if (hitId) {
            if (p.multiSelect || hitId !== p.activeObjectId) {
              p.onSelectObject(hitId, p.multiSelect ? { multi: true } : undefined);
            }
          } else if (!p.multiSelect && p.activeObjectId) {
            p.onDeselectObject();
          }
          return;
        }

        let nextVerts: Set<number>;
        let nextEdges: Set<EdgeKey>;
        let nextFaces: Set<number>;
        if (p.multiSelect) {
          nextVerts = new Set(p.selectedVerts);
          nextEdges = new Set(p.selectedEdges);
          nextFaces = new Set(p.selectedFaces);
          result.verts.forEach((v) => nextVerts.add(v));
          result.edges.forEach((e) => nextEdges.add(e));
          result.faces.forEach((f) => nextFaces.add(f));
        } else {
          // Non-multi mode: only keep elements currently inside the cursor radius (auto-deselect on move away)
          nextVerts = result.verts;
          nextEdges = result.edges;
          nextFaces = result.faces;
        }

        const changed =
          !sameSetSorted(p.selectedVerts, nextVerts) ||
          !sameSetSorted(p.selectedEdges, nextEdges) ||
          !sameSetSorted(p.selectedFaces, nextFaces);
        if (!changed) return;

        p.onUpdateSelection(
          Array.from(nextVerts),
          Array.from(nextEdges),
          Array.from(nextFaces)
        );
      };

      const drawCursorReticleAt = (
        cx: number,
        cy: number,
        diameterPx: number,
        accent: string,
        fill: string,
        cross: string,
        tetherSolid: boolean,
        showTether = true
      ) => {
        virtualCursorOverlay.style.display = 'block';
        virtualCursorOverlay.style.left = `${cx}px`;
        virtualCursorOverlay.style.top = `${cy}px`;
        virtualCursorOverlay.style.width = `${diameterPx}px`;
        virtualCursorOverlay.style.height = `${diameterPx}px`;
        virtualCursorOverlay.style.borderColor = accent;
        virtualCursorOverlay.style.background = fill;
        vcCrossH.style.background = cross;
        vcCrossV.style.background = cross;
        vcCenterDot.style.background = accent;

        if (!showTether) {
          virtualCursorTether.style.display = 'none';
          return;
        }
        const dx = cx - vmPos.x;
        const dy = cy - vmPos.y;
        const len = Math.hypot(dx, dy);
        if (len > 4) {
          const angle = Math.atan2(dy, dx);
          virtualCursorTether.style.display = 'block';
          virtualCursorTether.style.left = `${vmPos.x}px`;
          virtualCursorTether.style.top = `${vmPos.y}px`;
          virtualCursorTether.style.width = `${len}px`;
          virtualCursorTether.style.transform = `rotate(${angle}rad)`;
          virtualCursorTether.style.borderTopColor = tetherSolid
            ? accent
            : 'rgba(56,189,248,0.18)';
          virtualCursorTether.style.borderTopStyle = tetherSolid ? 'solid' : 'dashed';
          virtualCursorTether.style.opacity = tetherSolid ? '0.85' : '0.32';
        } else {
          virtualCursorTether.style.display = 'none';
        }
      };

      const getCursorNdc = (cx: number, cy: number, button = 0) => {
        const rect = renderer.domElement.getBoundingClientRect();
        const containerRect = container.getBoundingClientRect();
        const clientX = containerRect.left + cx;
        const clientY = containerRect.top + cy;
        return {
          x: ((clientX - rect.left) / Math.max(1, rect.width)) * 2 - 1,
          y: -((clientY - rect.top) / Math.max(1, rect.height)) * 2 + 1,
          button,
        } as unknown as PointerEvent;
      };

      const getGizmoCenterScreen = (): { x: number; y: number } | null => {
        if (!transform.object) return null;
        const cam = runtimeRef.current?.activeCamera ?? activeCamera;
        const rect = renderer.domElement.getBoundingClientRect();
        const containerRect = container.getBoundingClientRect();
        const w = Math.max(1, rect.width);
        const h = Math.max(1, rect.height);
        transform.object.getWorldPosition(_axisOrigin);
        _axisEnd.copy(_axisOrigin).project(cam);
        if (_axisEnd.z < -1 || _axisEnd.z > 1) return null;
        return {
          x: (_axisEnd.x * 0.5 + 0.5) * w + (rect.left - containerRect.left),
          y: (-_axisEnd.y * 0.5 + 0.5) * h + (rect.top - containerRect.top),
        };
      };

      const _axisOrigin = new THREE.Vector3();
      const _axisEnd = new THREE.Vector3();
      const _axisDir = new THREE.Vector3();
      const _axisQuat = new THREE.Quaternion();
      const snapNormalGizmoAxis = (cx: number, cy: number): typeof transform.axis => {
        transform.pointerHover(getCursorNdc(cx, cy, 0));
        if (transform.axis) return transform.axis;
        if (!transform.object) return null;
        const cam = runtimeRef.current?.activeCamera ?? activeCamera;
        const rect = renderer.domElement.getBoundingClientRect();
        const containerRect = container.getBoundingClientRect();
        const w = Math.max(1, rect.width);
        const h = Math.max(1, rect.height);
        const offX = rect.left - containerRect.left;
        const offY = rect.top - containerRect.top;
        transform.object.getWorldPosition(_axisOrigin);
        _axisEnd.copy(_axisOrigin).project(cam);
        if (_axisEnd.z < -1 || _axisEnd.z > 1) return null;
        const ox = (_axisEnd.x * 0.5 + 0.5) * w + offX;
        const oy = (-_axisEnd.y * 0.5 + 0.5) * h + offY;
        let dx = cx - ox;
        let dy = cy - oy;
        const dLen = Math.hypot(dx, dy);
        if (dLen < 1e-3) {
          transform.axis = 'X';
          return 'X';
        }
        dx /= dLen;
        dy /= dLen;

        const useLocal = transform.mode === 'scale' || transform.space === 'local';
        if (useLocal) transform.object.getWorldQuaternion(_axisQuat);
        const basis: Array<{ name: 'X' | 'Y' | 'Z'; x: number; y: number; z: number }> = [
          { name: 'X', x: 1, y: 0, z: 0 },
          { name: 'Y', x: 0, y: 1, z: 0 },
          { name: 'Z', x: 0, y: 0, z: 1 },
        ];
        let bestAxis: 'X' | 'Y' | 'Z' = 'X';
        let bestScore = -1;
        for (const item of basis) {
          _axisDir.set(item.x, item.y, item.z);
          if (useLocal) _axisDir.applyQuaternion(_axisQuat);
          _axisEnd.copy(_axisOrigin).addScaledVector(_axisDir, 0.5).project(cam);
          const ax = (_axisEnd.x * 0.5 + 0.5) * w + offX - ox;
          const ay = (-_axisEnd.y * 0.5 + 0.5) * h + offY - oy;
          const aLen = Math.hypot(ax, ay);
          if (aLen < 1e-4) continue;
          const score = Math.abs((ax / aLen) * dx + (ay / aLen) * dy);
          if (score > bestScore) {
            bestScore = score;
            bestAxis = item.name;
          }
        }
        transform.axis = bestAxis;
        return bestAxis;
      };

      const startNormalGizmoAxisDrag = (clientX: number, clientY: number) => {
        if (!cursorGizmoLockedAxis || !transform.object) return;
        const containerRect = container.getBoundingClientRect();
        const localX = clientX - containerRect.left;
        const localY = clientY - containerRect.top;
        transform.axis = cursorGizmoLockedAxis;
        // Ensure TransformControlsPlane aligns to the locked axis before raycasting inside pointerDown.
        transform.getHelper().updateMatrixWorld(true);
        transform.pointerDown(getCursorNdc(localX, localY, 0));
        cursorGizmoDragging = transform.dragging;
        if (cursorGizmoDragging) {
          cursorGizmoDragOrigin = { clientX, clientY, localX, localY };
        }
      };

      const hideAxisLockBanner = () => {
        axisLockBanner.style.display = 'none';
      };

      const updateAxisLockBanner = (
        axis: typeof transform.axis,
        locked: boolean,
        dragging: boolean
      ) => {
        if (!axis || (cursorMultiTouchActive && !comboTwoFingerState)) {
          hideAxisLockBanner();
          return;
        }
        const comboList = getActiveComboList(propsRef.current);
        const isCombo = comboList.length >= 2;
        axisLockBanner.style.display = 'inline-flex';
        axisLockBanner.style.borderColor = locked ? '#f97316' : 'rgba(250,204,21,0.75)';
        axisLockBanner.style.background = locked ? 'rgba(67,20,7,0.92)' : 'rgba(15,23,42,0.88)';
        axisLockBanner.style.color = locked ? '#ffedd5' : '#fef08a';
        axisLockBanner.style.boxShadow = locked
          ? '0 0 18px rgba(249,115,22,0.42), 0 4px 14px rgba(0,0,0,0.45)'
          : '0 4px 14px rgba(0,0,0,0.38)';
        axisLockIcon.style.display = locked ? 'inline-flex' : 'none';
        if (isCombo && (locked || dragging)) {
          const hints: string[] = [];
          if (comboList.includes('translate')) hints.push('1j Geser');
          if (comboList.includes('rotate')) hints.push('Pan Putar');
          if (comboList.includes('scale')) hints.push('Zoom Skala');
          axisLockText.textContent = dragging ? `AKTIF ${axis}` : `${axis} TERKUNCI`;
          axisLockHint.textContent = `• ${hints.join(' · ')}`;
          return;
        }
        if (dragging) {
          axisLockText.textContent = `GESER ${axis}`;
          axisLockHint.textContent = '• 1× lepas kunci';
        } else if (locked) {
          axisLockText.textContent = `${axis} TERKUNCI`;
          axisLockHint.textContent = '• geser / 1× lepas';
        } else {
          axisLockText.textContent = `SUMBU ${axis}`;
          axisLockHint.textContent = '• 1× kunci';
        }
      };

      const setCursorAxisBadge = (label: string | null, locked: boolean) => {
        if (!label) {
          vcAxisBadge.style.display = 'none';
          return;
        }
        vcAxisBadge.style.display = 'block';
        vcAxisBadge.textContent = label;
        vcAxisBadge.style.borderColor = locked
          ? 'rgba(249,115,22,0.95)'
          : 'rgba(250,204,21,0.85)';
        vcAxisBadge.style.color = locked ? '#ffedd5' : '#fef08a';
        vcAxisBadge.style.background = locked ? '#431407' : '#0f172a';
      };
      setCursorAxisBadgeFn = setCursorAxisBadge;

      const hideCursorOverlays = () => {
        virtualMouseOverlay.style.display = 'none';
        virtualCursorOverlay.style.display = 'none';
        virtualCursorTether.style.display = 'none';
        setCursorAxisBadge(null, false);
        hideMagnetOverlays();
        hideAxisLockBanner();
      };

      const snapCursorToAnchor = () => {
        const rect = renderer.domElement.getBoundingClientRect();
        const containerRect = container.getBoundingClientRect();
        const w = Math.max(1, rect.width);
        const h = Math.max(1, rect.height);
        ensureCursorPositions(w, h);
        let target: { x: number; y: number } | null = lastFixedAnchorScreen;
        if (transform.object) {
          const cam = runtimeRef.current?.activeCamera ?? activeCamera;
          fixedProjected.copy(anchor.position).project(cam);
          if (fixedProjected.z >= -1 && fixedProjected.z <= 1) {
            target = {
              x: (fixedProjected.x * 0.5 + 0.5) * rect.width + rect.left - containerRect.left,
              y: (-fixedProjected.y * 0.5 + 0.5) * rect.height + rect.top - containerRect.top,
            };
          }
        }
        if (!target) return;
        vcPos.x = Math.max(12, Math.min(Math.max(12, w - 12), target.x));
        vcPos.y = Math.max(12, Math.min(Math.max(12, h - 12), target.y));
        if ((propsRef.current.cursorSelectionSettings?.trackingMode ?? 'mouse') === 'fixed') {
          const ox = vcPos.x - vmPos.x;
          const oy = vcPos.y - vmPos.y;
          if (Math.hypot(ox, oy) >= 12) {
            vcFixedOffset = { x: ox, y: oy };
          }
        }
      };

      ensureCursorInitFn = ensureCursorPositions;
      getVmPosFn = () => vmPos;
      drawCursorReticleAtFn = drawCursorReticleAt;
      hideCursorOverlaysFn = hideCursorOverlays;
      snapCursorToAnchorFn = snapCursorToAnchor;

      const syncVirtualCursor = () => {
        if (fixedGizmoOwnsCursorOverlay) {
          // Fixed gizmo acts as the virtual mouse at vmPos and draws the cursor reticle on the selection.
          virtualMouseOverlay.style.display = 'none';
          setCursorAxisBadge(null, false);
          return;
        }
        const isSelectCursor = isCursorModeVisible();
        const isNormalGizmoCursor = normalGizmoUsesCursor;
        if (!isSelectCursor && !isNormalGizmoCursor) {
          hideCursorOverlays();
          return;
        }
        const p = propsRef.current;
        renderer.getSize(_magnetVpSize);
        const w = Math.max(1, _magnetVpSize.x);
        const h = Math.max(1, _magnetVpSize.y);
        const trackingMode = p.cursorSelectionSettings?.trackingMode ?? 'mouse';
        const radius = Math.max(16, Math.min(120, p.cursorSelectionSettings?.radius ?? 38));

        if (!vmInitialized) {
          ensureCursorPositions(w, h);
        }
        // Snapshot the current offset whenever switching into fixed-distance mode so distance locks seamlessly
        if (prevCursorTrackingMode !== trackingMode) {
          if (trackingMode === 'fixed' && prevCursorTrackingMode !== null) {
            const ox = vcPos.x - vmPos.x;
            const oy = vcPos.y - vmPos.y;
            const dist = Math.hypot(ox, oy);
            vcFixedOffset = dist >= 24 ? { x: ox, y: oy } : { x: 0, y: -110 };
          }
          prevCursorTrackingMode = trackingMode;
        }
        ensureCursorPositions(w, h);

        const isFixed = trackingMode === 'fixed';
        const shouldHideMouse = cursorMultiTouchActive || Boolean(p.cursorSelectionSettings?.hideMouse);

        if (isNormalGizmoCursor) {
          hideMagnetOverlays();
          resetCursorCrossStyleFn();
          // Hide cursor reticle & tether on regular 3D gizmo; auto-snap straight to nearest X/Y/Z axis.
          virtualCursorOverlay.style.display = 'none';
          virtualCursorTether.style.display = 'none';
          setCursorAxisBadge(null, false);
          if (cursorGizmoLockedAxis && !cursorGizmoDragging && !comboTwoFingerState) {
            transform.axis = cursorGizmoLockedAxis;
          } else if (!cursorGizmoDragging && !comboTwoFingerState) {
            snapNormalGizmoAxis(vcPos.x, vcPos.y);
          }
          const activeAxis = comboTwoFingerState?.axis ?? cursorGizmoLockedAxis ?? transform.axis;
          const isLockedOrDragging = Boolean(
            cursorGizmoLockedAxis || cursorGizmoDragging || comboTwoFingerState
          );
          syncTransformActiveColor(isLockedOrDragging);
          updateAxisLockBanner(
            activeAxis,
            Boolean(cursorGizmoLockedAxis || comboTwoFingerState),
            Boolean(cursorGizmoDragging || comboTwoFingerState)
          );
          syncComboStackedGizmos(Boolean(transform.object), false);
          if (shouldHideMouse) {
            virtualMouseOverlay.style.display = 'none';
            return;
          }
          const mode = p.transformMode;
          const modeColor =
            mode === 'translate'
              ? '#38bdf8'
              : mode === 'rotate'
              ? '#fb923c'
              : mode === 'extrude'
              ? '#f59e0b'
              : '#a78bfa';
          const modeCross =
            mode === 'translate'
              ? '#e0f2fe'
              : mode === 'rotate'
              ? '#ffedd5'
              : mode === 'extrude'
              ? '#fef3c7'
              : '#ede9fe';
          const modeLabel =
            mode === 'translate'
              ? 'MOVE'
              : mode === 'rotate'
              ? 'ROT'
              : mode === 'extrude'
              ? 'EXTRUDE'
              : 'SCALE';
          const axisLabel = activeAxis
            ? cursorGizmoDragging
              ? `GESER ${activeAxis}`
              : cursorGizmoLockedAxis
              ? `LOCK ${activeAxis}`
              : `TAP ${activeAxis}`
            : null;
          const mouseColor = isLockedOrDragging
            ? '#f97316'
            : activeAxis
            ? '#facc15'
            : isFixed
            ? '#a78bfa'
            : modeColor;
          const mouseGlow = isLockedOrDragging
            ? 'rgba(249,115,22,0.38)'
            : activeAxis
            ? 'rgba(250,204,21,0.24)'
            : isFixed
            ? 'rgba(167,139,250,0.24)'
            : 'rgba(56,189,248,0.24)';
          virtualMouseOverlay.style.display = 'block';
          virtualMouseOverlay.style.left = `${vmPos.x}px`;
          virtualMouseOverlay.style.top = `${vmPos.y}px`;
          virtualMouseRing.style.borderColor = mouseColor;
          virtualMouseRing.style.borderStyle = isLockedOrDragging ? 'solid' : 'dashed';
          virtualMouseRing.style.boxShadow = isLockedOrDragging ? '0 0 16px rgba(249,115,22,0.42)' : 'none';
          virtualMouseBadge.textContent = axisLabel ?? modeLabel;
          virtualMouseBadge.style.borderColor = mouseColor;
          virtualMouseBadge.style.background = isLockedOrDragging ? 'rgba(67,20,7,0.92)' : '#0f172a';
          virtualMouseBadge.style.color = isLockedOrDragging ? '#ffedd5' : activeAxis ? '#fef08a' : modeCross;
          virtualMouseDot.style.background = `radial-gradient(circle,${mouseColor} 0 9px,${mouseGlow} 10px 18px,transparent 19px)`;
          return;
        }

        syncTransformActiveColor(false);
        hideAxisLockBanner();
        virtualMouseRing.style.boxShadow = 'none';
        virtualMouseBadge.style.background = '#0f172a';
        setCursorAxisBadge(null, false);
        virtualMouseRing.style.borderStyle = 'dashed';
        const isMagnet = Boolean(p.cursorSelectionSettings?.magnet);
        const isMagnetMulti = isMagnet && Boolean(p.cursorSelectionSettings?.magnetMultiSelect);
        const magnetHits = isMagnet ? findMagnetTargets(vcPos.x, vcPos.y, radius, isMagnetMulti) : [];
        const magnetHit = magnetHits[0] ?? null;
        const mouseAccent = isFixed ? '#a78bfa' : '#38bdf8';
        const mouseGlow = isFixed ? 'rgba(167,139,250,0.24)' : 'rgba(56,189,248,0.24)';
        const cursorAccent = isMagnet
          ? magnetHit
            ? '#fb923c'
            : p.multiSelect
            ? '#f59e0b'
            : '#38bdf8'
          : p.multiSelect
          ? '#f59e0b'
          : '#38bdf8';
        const cursorFill = isMagnet
          ? 'transparent'
          : p.multiSelect
          ? 'rgba(245,158,11,0.14)'
          : 'rgba(56,189,248,0.12)';
        const cursorBorder = isMagnet ? 'transparent' : cursorAccent;
        const cursorCross = isMagnet
          ? magnetHit
            ? '#ffedd5'
            : p.multiSelect
            ? '#fef3c7'
            : '#e0f2fe'
          : p.multiSelect
          ? '#fef3c7'
          : '#e0f2fe';
        const crossLen = isMagnet ? 20 : 16;
        vcCrossH.style.width = `${crossLen}px`;
        vcCrossH.style.marginLeft = `${-crossLen * 0.5}px`;
        vcCrossH.style.boxShadow =
          isMagnet && magnetHit
            ? '0 0 6px rgba(249,115,22,0.95)'
            : '0 0 4px rgba(14,165,233,0.9)';
        vcCrossV.style.height = `${crossLen}px`;
        vcCrossV.style.marginTop = `${-crossLen * 0.5}px`;
        vcCrossV.style.boxShadow =
          isMagnet && magnetHit
            ? '0 0 6px rgba(249,115,22,0.95)'
            : '0 0 4px rgba(14,165,233,0.9)';
        vcCenterDot.style.display = isMagnet ? 'none' : 'block';

        if (isMagnet && magnetHit) {
          virtualMagnetRing.style.display = 'block';
          virtualMagnetRing.style.transform = `translate3d(${magnetHit.x}px,${magnetHit.y}px,0) translate(-50%,-50%)`;
          const mdx = magnetHit.x - vcPos.x;
          const mdy = magnetHit.y - vcPos.y;
          const mlen = Math.hypot(mdx, mdy);
          if (mlen > 2) {
            virtualMagnetLine.style.display = 'block';
            virtualMagnetLine.style.width = `${mlen}px`;
            virtualMagnetLine.style.transform = `translate3d(${vcPos.x}px,${vcPos.y}px,0) rotate(${Math.atan2(mdy, mdx)}rad)`;
          } else {
            virtualMagnetLine.style.display = 'none';
          }
          for (let i = 0; i < magnetPoolItems.length; i++) {
            const extra = magnetHits[i + 1];
            const slot = magnetPoolItems[i];
            if (!extra) {
              if (slot.line.style.display !== 'none') slot.line.style.display = 'none';
              if (slot.ring.style.display !== 'none') slot.ring.style.display = 'none';
              continue;
            }
            slot.ring.style.display = 'block';
            slot.ring.style.transform = `translate3d(${extra.x}px,${extra.y}px,0) translate(-50%,-50%)`;
            const ex = extra.x - vcPos.x;
            const ey = extra.y - vcPos.y;
            const elen = Math.hypot(ex, ey);
            if (elen > 2) {
              slot.line.style.display = 'block';
              slot.line.style.width = `${elen}px`;
              slot.line.style.transform = `translate3d(${vcPos.x}px,${vcPos.y}px,0) rotate(${Math.atan2(ey, ex)}rad)`;
            } else {
              slot.line.style.display = 'none';
            }
          }
        } else {
          hideMagnetOverlays();
        }

        const pending = p.pendingTransformMode;
        const pendingLabel =
          pending === 'translate'
            ? '2× MOVE'
            : pending === 'rotate'
            ? '2× ROT'
            : pending === 'scale'
            ? '2× SCALE'
            : pending === 'extrude'
            ? '2× EXTRUDE'
            : null;
        const pendingColor =
          pending === 'translate'
            ? '#38bdf8'
            : pending === 'rotate'
            ? '#fb923c'
            : pending === 'extrude'
            ? '#f59e0b'
            : '#a78bfa';

        if (shouldHideMouse) {
          virtualMouseOverlay.style.display = 'none';
          drawCursorReticleAt(
            vcPos.x,
            vcPos.y,
            radius * 2,
            cursorBorder,
            cursorFill,
            cursorCross,
            isFixed,
            false
          );
          return;
        }

        virtualMouseOverlay.style.display = 'block';
        virtualMouseOverlay.style.left = `${vmPos.x}px`;
        virtualMouseOverlay.style.top = `${vmPos.y}px`;
        virtualMouseRing.style.borderColor = pending ? pendingColor : mouseAccent;
        virtualMouseBadge.textContent = pendingLabel ?? (isFixed ? 'FIXED' : 'MOUSE');
        virtualMouseBadge.style.borderColor = pending
          ? pendingColor
          : isFixed
          ? 'rgba(167,139,250,0.7)'
          : 'rgba(56,189,248,0.7)';
        virtualMouseBadge.style.color = pending
          ? '#f8fafc'
          : isFixed
          ? '#ddd6fe'
          : '#bae6fd';
        virtualMouseDot.style.background = `radial-gradient(circle,${pending ? pendingColor : mouseAccent} 0 9px,${mouseGlow} 10px 18px,transparent 19px)`;

        drawCursorReticleAt(
          vcPos.x,
          vcPos.y,
          radius * 2,
          cursorBorder,
          cursorFill,
          cursorCross,
          isFixed,
          true
        );
      };
      syncVirtualCursorOverlay = syncVirtualCursor;
      virtualCursorApiRef.current = {
        sync: () => {
          syncFixedGizmo();
          syncVirtualCursor();
        },
        applySelection: applyVirtualCursorSelection,
      };

      let lastVmTapTime = 0;
      let lastFixedTapTime = 0;
      let lastNormalTapTime = 0;

      const releaseVmDrag = (restoreOrbit: boolean) => {
        if (!vmDrag) return null;
        const prev = vmDrag;
        vmDrag = null;
        if (restoreOrbit) {
          orbit.enabled = prev.previousOrbitEnabled;
        }
        virtualMouseDot.style.transform = 'translate(0px, 0px)';
        virtualMouseRing.style.cursor = 'grab';
        virtualMouseDot.style.cursor = 'grab';
        return prev;
      };

      const startVmDrag = (event: PointerEvent, moveMouseToTouch: boolean) => {
        skipNextAutoCursorSelect = false;
        const rect = renderer.domElement.getBoundingClientRect();
        const containerRect = container.getBoundingClientRect();
        const w = Math.max(1, rect.width);
        const h = Math.max(1, rect.height);
        ensureCursorPositions(w, h);
        if (moveMouseToTouch) {
          const localX = event.clientX - containerRect.left;
          const localY = event.clientY - containerRect.top;
          vmPos.x = Math.max(46, Math.min(Math.max(46, w - 46), localX));
          vmPos.y = Math.max(46, Math.min(Math.max(46, h - 46), localY));
        }
        vmDrag = {
          pointerId: event.pointerId,
          lastX: event.clientX,
          lastY: event.clientY,
          startX: event.clientX,
          startY: event.clientY,
          previousOrbitEnabled: orbit.enabled,
        };
        orbit.enabled = false;
        virtualMouseRing.style.cursor = 'grabbing';
        virtualMouseDot.style.cursor = 'grabbing';
        syncVirtualCursor();
        applyVirtualCursorSelection();
      };

      const applyTwoFingerPanZoom = (
        p0: { x: number; y: number },
        p1: { x: number; y: number }
      ) => {
        const nav = cursorTwoFingerNav;
        if (!nav) return;
        const midX = (p0.x + p1.x) * 0.5;
        const midY = (p0.y + p1.y) * 0.5;
        const dist = Math.hypot(p1.x - p0.x, p1.y - p0.y);
        const dx = midX - nav.prevMidX;
        const dy = midY - nav.prevMidY;
        const rect = renderer.domElement.getBoundingClientRect();
        const w = Math.max(1, rect.width);
        const h = Math.max(1, rect.height);
        const cam = runtimeRef.current?.activeCamera ?? activeCamera;
        cam.updateMatrixWorld();

        if (Math.abs(dx) > 0.01 || Math.abs(dy) > 0.01) {
          let panX = 0;
          let panY = 0;
          if ((cam as THREE.PerspectiveCamera).isPerspectiveCamera) {
            const persp = cam as THREE.PerspectiveCamera;
            _twoFingerOffset.copy(persp.position).sub(orbit.target);
            const targetDist =
              _twoFingerOffset.length() *
              Math.tan(THREE.MathUtils.degToRad(persp.fov * 0.5));
            panX = -(2 * dx * targetDist) / h;
            panY = (2 * dy * targetDist) / h;
          } else {
            const ortho = cam as THREE.OrthographicCamera;
            panX = -(dx * (ortho.right - ortho.left)) / (Math.max(0.05, ortho.zoom) * w);
            panY = (dy * (ortho.top - ortho.bottom)) / (Math.max(0.05, ortho.zoom) * h);
          }
          _twoFingerRight.setFromMatrixColumn(cam.matrixWorld, 0).multiplyScalar(panX);
          _twoFingerUp.setFromMatrixColumn(cam.matrixWorld, 1).multiplyScalar(panY);
          _twoFingerOffset.copy(_twoFingerRight).add(_twoFingerUp);
          cam.position.add(_twoFingerOffset);
          orbit.target.add(_twoFingerOffset);
        }

        if (dist > 4 && nav.prevDist > 4) {
          const scale = THREE.MathUtils.clamp(nav.prevDist / dist, 0.5, 2.0);
          if ((cam as THREE.PerspectiveCamera).isPerspectiveCamera) {
            const persp = cam as THREE.PerspectiveCamera;
            _twoFingerOffset.copy(persp.position).sub(orbit.target);
            const nextLen = THREE.MathUtils.clamp(
              _twoFingerOffset.length() * scale,
              orbit.minDistance,
              orbit.maxDistance
            );
            _twoFingerOffset.setLength(nextLen);
            persp.position.copy(orbit.target).add(_twoFingerOffset);
          } else {
            const ortho = cam as THREE.OrthographicCamera;
            ortho.zoom = THREE.MathUtils.clamp(
              ortho.zoom / scale,
              orbit.minZoom,
              orbit.maxZoom
            );
            ortho.updateProjectionMatrix();
          }
        }

        nav.prevMidX = midX;
        nav.prevMidY = midY;
        nav.prevDist = dist;
        orbit.update();
        requestRender();
      };

      const _comboDeltaQuat = new THREE.Quaternion();
      const _comboAxisVec = new THREE.Vector3();
      const getComboRotationAxis = (
        axis: NonNullable<typeof transform.axis>,
        baseQuat: THREE.Quaternion,
        cam: THREE.Camera
      ): THREE.Vector3 => {
        _comboAxisVec.set(0, 0, 0);
        if (axis.includes('X') && !axis.includes('Y') && !axis.includes('Z')) {
          _comboAxisVec.set(1, 0, 0);
        } else if (axis.includes('Y') && !axis.includes('X') && !axis.includes('Z')) {
          _comboAxisVec.set(0, 1, 0);
        } else if (axis.includes('Z') && !axis.includes('X') && !axis.includes('Y')) {
          _comboAxisVec.set(0, 0, 1);
        } else if (axis === 'XY') {
          _comboAxisVec.set(0, 0, 1);
        } else if (axis === 'XZ') {
          _comboAxisVec.set(0, 1, 0);
        } else if (axis === 'YZ') {
          _comboAxisVec.set(1, 0, 0);
        } else {
          cam.getWorldDirection(_comboAxisVec).negate();
          return _comboAxisVec.normalize();
        }
        if (transform.space === 'local') {
          _comboAxisVec.applyQuaternion(baseQuat);
        }
        return _comboAxisVec.normalize();
      };

      const startComboTwoFinger = (
        axis: NonNullable<typeof transform.axis>,
        comboList: BasicTransformMode[],
        p0: { x: number; y: number },
        p1: { x: number; y: number },
        restoreOrbitEnabled: boolean
      ) => {
        comboTwoFingerState = {
          axis,
          hasRotate: comboList.includes('rotate'),
          hasScale: comboList.includes('scale'),
          startMidX: (p0.x + p1.x) * 0.5,
          startMidY: (p0.y + p1.y) * 0.5,
          startDist: Math.hypot(p1.x - p0.x, p1.y - p0.y),
          startAnchorQuaternion: anchor.quaternion.clone(),
          startAnchorScale: anchor.scale.clone(),
          restoreOrbitEnabled,
        };
        orbit.enabled = false;
        transform.axis = axis;
        transform.dispatchEvent({ type: 'dragging-changed', value: true });
        syncTransformActiveColor(true);
        updateAxisLockBanner(axis, true, true);
        syncComboStackedGizmos(Boolean(transform.object), false);
        requestRender();
      };

      const applyComboTwoFingerTransform = (
        p0: { x: number; y: number },
        p1: { x: number; y: number }
      ) => {
        const st = comboTwoFingerState;
        if (!st) return;
        const midX = (p0.x + p1.x) * 0.5;
        const midY = (p0.y + p1.y) * 0.5;
        const dist = Math.hypot(p1.x - p0.x, p1.y - p0.y);
        const cam = runtimeRef.current?.activeCamera ?? activeCamera;

        if (st.hasRotate) {
          const dx = midX - st.startMidX;
          const dy = midY - st.startMidY;
          const angle = (dx - dy) * 0.011;
          getComboRotationAxis(st.axis, st.startAnchorQuaternion, cam);
          _comboDeltaQuat.setFromAxisAngle(_comboAxisVec, angle);
          anchor.quaternion.copy(_comboDeltaQuat).multiply(st.startAnchorQuaternion);
        }

        if (st.hasScale && st.startDist > 8 && dist > 8) {
          const factor = THREE.MathUtils.clamp(dist / st.startDist, 0.08, 12);
          const sx = st.startAnchorScale.x;
          const sy = st.startAnchorScale.y;
          const sz = st.startAnchorScale.z;
          const scaleX =
            st.axis === 'X' ||
            st.axis === 'XY' ||
            st.axis === 'XZ' ||
            st.axis === 'XYZ' ||
            st.axis === 'E' ||
            st.axis === 'XYZE';
          const scaleY =
            st.axis === 'Y' ||
            st.axis === 'XY' ||
            st.axis === 'YZ' ||
            st.axis === 'XYZ' ||
            st.axis === 'E' ||
            st.axis === 'XYZE';
          const scaleZ =
            st.axis === 'Z' ||
            st.axis === 'XZ' ||
            st.axis === 'YZ' ||
            st.axis === 'XYZ' ||
            st.axis === 'E' ||
            st.axis === 'XYZE';
          anchor.scale.set(
            THREE.MathUtils.clamp(scaleX ? sx * factor : sx, 0.01, 100),
            THREE.MathUtils.clamp(scaleY ? sy * factor : sy, 0.01, 100),
            THREE.MathUtils.clamp(scaleZ ? sz * factor : sz, 0.01, 100)
          );
        }

        anchor.updateMatrixWorld();
        transform.dispatchEvent({ type: 'objectChange' });
        syncTransformActiveColor(true);
        updateAxisLockBanner(st.axis, true, true);
        syncComboStackedGizmos(Boolean(transform.object), false);
        requestRender();
      };

      const releaseComboTwoFinger = () => {
        if (!comboTwoFingerState) return false;
        const restore = comboTwoFingerState.restoreOrbitEnabled;
        comboTwoFingerState = null;
        transform.dispatchEvent({ type: 'dragging-changed', value: false });
        orbit.enabled = restore;
        cursorSavedRestoreOrbit = true;
        syncTransformActiveColor(Boolean(cursorGizmoLockedAxis));
        updateAxisLockBanner(
          normalGizmoUsesCursor ? cursorGizmoLockedAxis ?? transform.axis : null,
          Boolean(cursorGizmoLockedAxis),
          false
        );
        syncComboStackedGizmos(Boolean(transform.object), fixedGizmoOwnsCursorOverlay);
        requestRender();
        return true;
      };

      const onCursorContainerPointerDown = (event: PointerEvent) => {
        const isFixedBridge = fixedGizmoOwnsCursorOverlay;
        const isNormalGizmoCursor = normalGizmoUsesCursor;
        const comboList = getActiveComboList(propsRef.current);
        const isDirectStackedCombo = Boolean(
          !isFixedBridge &&
            !isNormalGizmoCursor &&
            transform.object === anchor &&
            comboList.length >= 2 &&
            (comboList.includes('rotate') || comboList.includes('scale')) &&
            !propsRef.current.drawMode &&
            !propsRef.current.navigationOnly &&
            !propsRef.current.paintSettings.enabled &&
            !propsRef.current.editMirrorPlane &&
            !(propsRef.current.rigMode && propsRef.current.rigSelection)
        );
        if (!isCursorModeVisible() && !isFixedBridge && !isNormalGizmoCursor && !isDirectStackedCombo) {
          return;
        }
        const target = event.target as HTMLElement | null;
        const isMouseHandle = !isFixedBridge && (target === virtualMouseRing || target === virtualMouseDot);
        const isFixedHandle =
          isFixedBridge &&
          (target === fixedGizmoRing ||
            target === fixedGizmoDot ||
            target === fixedComboScaleRing ||
            target === fixedComboRotRing);
        const isCanvas = target === renderer.domElement;
        if (!isMouseHandle && !isFixedHandle && !isCanvas) return;
        if (event.pointerType === 'mouse' && event.button !== 0 && cursorTouchPointers.size === 0) {
          return;
        }

        cursorTouchPointers.set(event.pointerId, { x: event.clientX, y: event.clientY });

        // Direct touch stacked combo: let 1-finger drag pass straight through to TransformControls,
        // and only intercept 2 fingers when an axis is actively held/selected.
        if (isDirectStackedCombo) {
          if (cursorTouchPointers.size >= 2) {
            if (comboTwoFingerState) {
              event.preventDefault();
              event.stopPropagation();
              return;
            }
            const directAxis = transform.axis;
            if (directAxis) {
              const pts = Array.from(cursorTouchPointers.values());
              const restoreOrbit = !propsRef.current.orbitLocked;
              if (transform.dragging) {
                transform.pointerUp(null);
              }
              cursorMultiTouchActive = true;
              cursorSavedRestoreOrbit = restoreOrbit;
              startComboTwoFinger(directAxis, comboList, pts[0], pts[1], restoreOrbit);
              event.preventDefault();
              event.stopPropagation();
            }
          }
          return;
        }

        if (cursorTouchPointers.size >= 2) {
          lastVmTapTime = 0;
          lastFixedTapTime = 0;
          lastNormalTapTime = 0;
          cursorMultiTouchActive = true;
          const canCursorComboTwoFinger = Boolean(
            isNormalGizmoCursor &&
              cursorGizmoLockedAxis &&
              comboList.length >= 2 &&
              (comboList.includes('rotate') || comboList.includes('scale'))
          );
          if (comboTwoFingerState) {
            event.preventDefault();
            event.stopPropagation();
            return;
          }
          if (cursorGizmoDragging) {
            transform.pointerUp(null);
            cursorGizmoDragging = false;
            cursorGizmoDragOrigin = null;
          }
          if (canCursorComboTwoFinger && cursorGizmoLockedAxis) {
            const prevDrag = vmDrag ? releaseVmDrag(false) : null;
            const pts = Array.from(cursorTouchPointers.values());
            cursorSavedRestoreOrbit = prevDrag?.previousOrbitEnabled ?? !propsRef.current.orbitLocked;
            startComboTwoFinger(
              cursorGizmoLockedAxis,
              comboList,
              pts[0],
              pts[1],
              cursorSavedRestoreOrbit
            );
            event.preventDefault();
            event.stopPropagation();
            syncFixedGizmo();
            syncVirtualCursor();
            return;
          }
          if (vmDrag) {
            const prevDrag = releaseVmDrag(false);
            const pts = Array.from(cursorTouchPointers.values());
            cursorSavedRestoreOrbit = prevDrag?.previousOrbitEnabled ?? true;
            cursorTwoFingerNav = {
              prevMidX: (pts[0].x + pts[1].x) * 0.5,
              prevMidY: (pts[0].y + pts[1].y) * 0.5,
              prevDist: Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y),
              restoreOrbitEnabled: cursorSavedRestoreOrbit,
            };
            orbit.enabled = false;
            event.preventDefault();
            event.stopPropagation();
          } else if (fixedDrag && isFixedBridge) {
            const prevFixed = releaseFixedDrag(false);
            const pts = Array.from(cursorTouchPointers.values());
            cursorSavedRestoreOrbit = prevFixed?.previousOrbitEnabled ?? true;
            cursorTwoFingerNav = {
              prevMidX: (pts[0].x + pts[1].x) * 0.5,
              prevMidY: (pts[0].y + pts[1].y) * 0.5,
              prevDist: Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y),
              restoreOrbitEnabled: cursorSavedRestoreOrbit,
            };
            orbit.enabled = false;
            event.preventDefault();
            event.stopPropagation();
          } else if (cursorTwoFingerNav) {
            event.preventDefault();
            event.stopPropagation();
          }
          syncFixedGizmo();
          syncVirtualCursor();
          return;
        }

        if (cursorMultiTouchActive) return;
        const trackingMode = propsRef.current.cursorSelectionSettings?.trackingMode ?? 'mouse';
        const isMouseHidden = Boolean(propsRef.current.cursorSelectionSettings?.hideMouse);
        const allowCanvasDrag = trackingMode === 'mouse' || isMouseHidden;
        if (isFixedBridge) {
          if (isFixedHandle && !isMouseHidden) {
            if (startFixedDragInternal(event, { moveMouseToTouch: false, bypassHitCheck: false, captureRing: false })) {
              event.preventDefault();
              event.stopPropagation();
            }
            return;
          }
          if (isCanvas && allowCanvasDrag) {
            if (startFixedDragInternal(event, { moveMouseToTouch: true, bypassHitCheck: true, captureRing: false })) {
              event.preventDefault();
              event.stopPropagation();
            }
          }
          return;
        }
        if (isMouseHandle && !isMouseHidden) {
          event.preventDefault();
          event.stopPropagation();
          startVmDrag(event, false);
          if (isNormalGizmoCursor && cursorGizmoLockedAxis) {
            startNormalGizmoAxisDrag(event.clientX, event.clientY);
            syncVirtualCursor();
            requestRender();
          }
          return;
        }
        if (isCanvas && allowCanvasDrag) {
          event.preventDefault();
          event.stopPropagation();
          startVmDrag(event, trackingMode === 'mouse');
          if (isNormalGizmoCursor && cursorGizmoLockedAxis) {
            startNormalGizmoAxisDrag(event.clientX, event.clientY);
            syncVirtualCursor();
            requestRender();
          }
        }
      };

      const onCursorWindowPointerMove = (event: PointerEvent) => {
        if (cursorTouchPointers.has(event.pointerId)) {
          cursorTouchPointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
        }
        if (cursorMultiTouchActive) {
          if (comboTwoFingerState && cursorTouchPointers.size >= 2) {
            const pts = Array.from(cursorTouchPointers.values());
            applyComboTwoFingerTransform(pts[0], pts[1]);
            event.preventDefault();
            return;
          }
          if (cursorTwoFingerNav && cursorTouchPointers.size >= 2) {
            const pts = Array.from(cursorTouchPointers.values());
            applyTwoFingerPanZoom(pts[0], pts[1]);
            event.preventDefault();
          }
          return;
        }
        if (fixedDrag && fixedGizmoOwnsCursorOverlay && fixedDrag.pointerId === event.pointerId) {
          if (applyFixedDragMove(event)) event.preventDefault();
          return;
        }
        if (!vmDrag || vmDrag.pointerId !== event.pointerId) return;
        const isSelectCursor = isCursorModeVisible();
        const isNormalGizmoCursor = normalGizmoUsesCursor;
        if (!isSelectCursor && !isNormalGizmoCursor) {
          if (cursorGizmoDragging) {
            transform.pointerUp(null);
            cursorGizmoDragging = false;
            cursorGizmoDragOrigin = null;
          }
          releaseVmDrag(true);
          syncVirtualCursor();
          return;
        }
        event.preventDefault();
        const rect = renderer.domElement.getBoundingClientRect();
        const w = Math.max(1, rect.width);
        const h = Math.max(1, rect.height);
        const dx = event.clientX - vmDrag.lastX;
        const dy = event.clientY - vmDrag.lastY;
        vmDrag.lastX = event.clientX;
        vmDrag.lastY = event.clientY;

        const trackingMode = propsRef.current.cursorSelectionSettings?.trackingMode ?? 'mouse';
        if (trackingMode === 'fixed') {
          vmPos.x = Math.max(46, Math.min(Math.max(46, w - 46), vmPos.x + dx));
          vmPos.y = Math.max(46, Math.min(Math.max(46, h - 46), vmPos.y + dy));
          vcPos.x = vmPos.x + vcFixedOffset.x;
          vcPos.y = vmPos.y + vcFixedOffset.y;
          virtualMouseDot.style.transform = 'translate(0px, 0px)';
        } else {
          vcPos.x = Math.max(12, Math.min(Math.max(12, w - 12), vcPos.x + dx));
          vcPos.y = Math.max(12, Math.min(Math.max(12, h - 12), vcPos.y + dy));
          const ox = event.clientX - vmDrag.startX;
          const oy = event.clientY - vmDrag.startY;
          const dist = Math.hypot(ox, oy);
          const maxPull = 20;
          const scale = dist > maxPull ? maxPull / dist : 1;
          virtualMouseDot.style.transform = `translate(${ox * scale}px, ${oy * scale}px)`;
        }
        if (isNormalGizmoCursor) {
          if (cursorGizmoDragging && cursorGizmoDragOrigin) {
            const dragX = cursorGizmoDragOrigin.localX + (event.clientX - cursorGizmoDragOrigin.clientX);
            const dragY = cursorGizmoDragOrigin.localY + (event.clientY - cursorGizmoDragOrigin.clientY);
            // Three.js TransformControls.pointerMove requires pointer.button === -1.
            transform.pointerMove(getCursorNdc(dragX, dragY, -1));
          } else {
            // Keep invisible cursor orbiting close to gizmo center so switching X/Y/Z is effortless.
            if (!cursorGizmoLockedAxis) {
              const center = getGizmoCenterScreen();
              if (center) {
                const gx = vcPos.x - center.x;
                const gy = vcPos.y - center.y;
                const gd = Math.hypot(gx, gy);
                if (gd > 120) {
                  vcPos.x = center.x + (gx / gd) * 120;
                  vcPos.y = center.y + (gy / gd) * 120;
                }
              }
            }
            snapNormalGizmoAxis(vcPos.x, vcPos.y);
          }
          syncVirtualCursor();
          requestRender();
          return;
        }
        syncVirtualCursor();
        applyVirtualCursorSelection();
      };

      const finishCursorPointer = (event: PointerEvent) => {
        const hadPointer = cursorTouchPointers.delete(event.pointerId);
        if (cursorMultiTouchActive) {
          if (cursorTouchPointers.size < 2 && comboTwoFingerState) {
            releaseComboTwoFinger();
          }
          if (cursorTouchPointers.size < 2 && cursorTwoFingerNav) {
            cursorSavedRestoreOrbit = cursorTwoFingerNav.restoreOrbitEnabled;
            cursorTwoFingerNav = null;
          }
          if (cursorTouchPointers.size === 0) {
            cursorMultiTouchActive = false;
            orbit.enabled = cursorSavedRestoreOrbit;
            cursorSavedRestoreOrbit = true;
            syncFixedGizmo();
            syncVirtualCursor();
          }
          if (hadPointer) event.preventDefault();
          return;
        }
        if (fixedDrag && fixedGizmoOwnsCursorOverlay && fixedDrag.pointerId === event.pointerId) {
          event.preventDefault();
          const dragDist = Math.hypot(event.clientX - fixedDrag.startX, event.clientY - fixedDrag.startY);
          releaseFixedDrag(true);
          if (event.type === 'pointerup' && dragDist <= 10) {
            const now = performance.now();
            if (now - lastFixedTapTime <= 340) {
              lastFixedTapTime = 0;
              const p = propsRef.current;
              if (p.selectionMode === 'object' || p.selectionMode === 'group') {
                if (p.activeObjectId) {
                  skipNextAutoCursorSelect = true;
                  p.onDeselectObject();
                }
              } else if (
                p.selectedVerts.length > 0 ||
                p.selectedEdges.length > 0 ||
                p.selectedFaces.length > 0
              ) {
                skipNextAutoCursorSelect = true;
                p.onUpdateSelection([], [], []);
              }
            } else {
              lastFixedTapTime = now;
            }
          } else {
            lastFixedTapTime = 0;
          }
          syncFixedGizmo();
          requestRender();
          return;
        }
        if (!vmDrag || vmDrag.pointerId !== event.pointerId) return;
        event.preventDefault();
        const dragDist = Math.hypot(event.clientX - vmDrag.startX, event.clientY - vmDrag.startY);
        const isNormalGizmoCursor = normalGizmoUsesCursor;
        if (isNormalGizmoCursor) {
          if (cursorGizmoDragging) {
            const endX = cursorGizmoDragOrigin
              ? cursorGizmoDragOrigin.localX + (event.clientX - cursorGizmoDragOrigin.clientX)
              : vcPos.x;
            const endY = cursorGizmoDragOrigin
              ? cursorGizmoDragOrigin.localY + (event.clientY - cursorGizmoDragOrigin.clientY)
              : vcPos.y;
            transform.pointerUp(getCursorNdc(endX, endY, 0));
            cursorGizmoDragging = false;
            cursorGizmoDragOrigin = null;
          }
          releaseVmDrag(true);
          if (event.type === 'pointerup' && dragDist <= 10) {
            const now = performance.now();
            if (now - lastNormalTapTime <= 340) {
              // Double-tap always deselects, even when an axis is auto-snapped or locked.
              lastNormalTapTime = 0;
              cursorGizmoLockedAxis = null;
              const p = propsRef.current;
              if (p.selectionMode === 'object' || p.selectionMode === 'group') {
                if (p.activeObjectId) {
                  skipNextAutoCursorSelect = true;
                  p.onDeselectObject();
                }
              } else if (
                p.selectedVerts.length > 0 ||
                p.selectedEdges.length > 0 ||
                p.selectedFaces.length > 0
              ) {
                skipNextAutoCursorSelect = true;
                p.onUpdateSelection([], [], []);
              }
            } else {
              lastNormalTapTime = now;
              if (cursorGizmoLockedAxis) {
                // Single tap unlocks the axis back to auto-snap mode.
                cursorGizmoLockedAxis = null;
              } else {
                const axisToLock = transform.axis ?? snapNormalGizmoAxis(vcPos.x, vcPos.y);
                if (axisToLock) {
                  cursorGizmoLockedAxis = axisToLock;
                }
              }
            }
          } else {
            lastNormalTapTime = 0;
          }
          syncVirtualCursor();
          requestRender();
          return;
        }
        releaseVmDrag(true);
        if (event.type === 'pointerup' && dragDist <= 10) {
          const now = performance.now();
          if (now - lastVmTapTime <= 340) {
            lastVmTapTime = 0;
            propsRef.current.onConfirmPendingTransform?.();
          } else {
            lastVmTapTime = now;
          }
        } else {
          lastVmTapTime = 0;
        }
        syncVirtualCursor();
      };

      const resetCursorPointers = () => {
        const hadMulti = cursorMultiTouchActive;
        const hadTwoNav = Boolean(cursorTwoFingerNav);
        const hadComboTwo = Boolean(comboTwoFingerState);
        const hadDrag = Boolean(vmDrag);
        const hadFixedDrag = Boolean(fixedDrag && fixedGizmoOwnsCursorOverlay);
        cursorTouchPointers.clear();
        cursorMultiTouchActive = false;
        cursorTwoFingerNav = null;
        if (hadComboTwo) {
          releaseComboTwoFinger();
        }
        lastVmTapTime = 0;
        lastFixedTapTime = 0;
        lastNormalTapTime = 0;
        if (cursorGizmoDragging) {
          transform.pointerUp(null);
          cursorGizmoDragging = false;
          cursorGizmoDragOrigin = null;
        }
        cursorGizmoLockedAxis = null;
        syncTransformActiveColor(false);
        if (hadDrag) {
          releaseVmDrag(true);
        } else if (hadFixedDrag) {
          releaseFixedDrag(true);
        } else if (hadMulti && hadTwoNav) {
          orbit.enabled = cursorSavedRestoreOrbit;
        }
        cursorSavedRestoreOrbit = true;
        syncFixedGizmo();
        syncVirtualCursor();
      };

      container.addEventListener('pointerdown', onCursorContainerPointerDown, true);
      window.addEventListener('pointermove', onCursorWindowPointerMove, { passive: false });
      window.addEventListener('pointerup', finishCursorPointer);
      window.addEventListener('pointercancel', finishCursorPointer);
      window.addEventListener('blur', resetCursorPointers);

      const updateVertexInstances = (
        cam: THREE.PerspectiveCamera | THREE.OrthographicCamera
      ) => {
        const rt = runtimeRef.current;
        if (!rt || !rt.vertInstanced || rt.vertRenderMeta.length === 0) return;

        const vd = propsRef.current.vertexDisplay;
        const sizeMul = THREE.MathUtils.clamp(vd.size, 0.15, 2.5);
        const key = `${sizeMul}:${vd.constantScreenSize ? 1 : 0}`;
        if (!vd.constantScreenSize && rt.lastVertDisplayKey === key) {
          return;
        }
        rt.lastVertDisplayKey = key;

        const isOrtho = (cam as THREE.OrthographicCamera).isOrthographicCamera;
        let orthoWorldH = 3.65;
        let tanHalf = 0;
        let perspZoom = 1;
        if (isOrtho) {
          const ortho = cam as THREE.OrthographicCamera;
          orthoWorldH =
            (ortho.top - ortho.bottom) / Math.max(0.05, ortho.zoom);
        } else {
          const persp = cam as THREE.PerspectiveCamera;
          tanHalf = Math.tan(THREE.MathUtils.degToRad(persp.fov / 2));
          perspZoom = Math.max(0.05, persp.zoom);
          cam.getWorldDirection(_vec3B);
        }

        const metaList = rt.vertRenderMeta;
        const inst = rt.vertInstanced;
        for (let i = 0; i < metaList.length; i++) {
          const m = metaList[i];
          let s = m.baseMul * sizeMul;
          if (vd.constantScreenSize) {
            if (isOrtho) {
              s *= orthoWorldH / 3.65;
            } else {
              const depth = Math.max(
                0.15,
                _vec3A.set(m.x, m.y, m.z).sub(cam.position).dot(_vec3B)
              );
              const worldH = (2 * depth * tanHalf) / perspZoom;
              s *= worldH / 3.65;
            }
          }
          _mat4C.makeScale(s, s, s);
          _mat4C.setPosition(m.x, m.y, m.z);
          inst.setMatrixAt(i, _mat4C);
        }
        inst.instanceMatrix.needsUpdate = true;
      };

      const updateCurveMarkerSizes = (
        cam: THREE.PerspectiveCamera | THREE.OrthographicCamera
      ) => {
        const rt = runtimeRef.current;
        if (!rt || rt.curveScaledMarkers.length === 0) return;

        const vd = propsRef.current.vertexDisplay;
        const constant = vd.curveConstantScreenSize !== false;
        const sizeMul = THREE.MathUtils.clamp(vd.curvePointSize ?? 1, 0.2, 2.5);
        const cp = cam.position;
        const cq = cam.quaternion;
        const isOrtho = (cam as THREE.OrthographicCamera).isOrthographicCamera;
        const camScale = isOrtho
          ? ((cam as THREE.OrthographicCamera).top - (cam as THREE.OrthographicCamera).bottom) /
            Math.max(0.05, (cam as THREE.OrthographicCamera).zoom)
          : (cam as THREE.PerspectiveCamera).zoom;
        const key = constant
          ? `1|${sizeMul.toFixed(2)}|${isOrtho ? 'O' : 'P'}|${cp.x.toFixed(3)},${cp.y.toFixed(3)},${cp.z.toFixed(3)}|${cq.x.toFixed(3)},${cq.y.toFixed(3)},${cq.z.toFixed(3)},${cq.w.toFixed(3)}|${camScale.toFixed(3)}`
          : `0|${sizeMul.toFixed(2)}`;
        if (rt.lastCurveMarkerKey === key) return;
        rt.lastCurveMarkerKey = key;

        if (!constant) {
          for (let i = 0; i < rt.curveScaledMarkers.length; i++) {
            const entry = rt.curveScaledMarkers[i];
            entry.mesh.scale.set(
              sizeMul * entry.invScale[0],
              sizeMul * entry.invScale[1],
              sizeMul * entry.invScale[2]
            );
          }
          return;
        }

        let orthoWorldH = 3.65;
        let tanHalf = 0;
        let perspZoom = 1;
        if (isOrtho) {
          orthoWorldH = camScale;
        } else {
          const persp = cam as THREE.PerspectiveCamera;
          tanHalf = Math.tan(THREE.MathUtils.degToRad(persp.fov / 2));
          perspZoom = Math.max(0.05, persp.zoom);
          cam.getWorldDirection(_vec3B);
        }

        let lastParent: THREE.Group | null = null;
        for (let i = 0; i < rt.curveScaledMarkers.length; i++) {
          const entry = rt.curveScaledMarkers[i];
          if (entry.parentGroup !== lastParent) {
            entry.parentGroup.updateMatrixWorld(true);
            lastParent = entry.parentGroup;
          }
          let s = 1;
          if (isOrtho) {
            s = orthoWorldH / 3.65;
          } else {
            entry.mesh.getWorldPosition(_vec3A);
            const depth = Math.max(0.15, _vec3A.sub(cam.position).dot(_vec3B));
            const worldH = (2 * depth * tanHalf) / perspZoom;
            s = worldH / 3.65;
          }
          s = THREE.MathUtils.clamp(s * sizeMul, 0.02, 50);
          entry.mesh.scale.set(
            s * entry.invScale[0],
            s * entry.invScale[1],
            s * entry.invScale[2]
          );
        }
      };

      const updateSelectionOutline = (
        cam: THREE.PerspectiveCamera | THREE.OrthographicCamera
      ) => {
        const rt = runtimeRef.current;
        if (!rt) return;
        const states: {
          line: LineSegments2;
          edges: SilhouetteEdgeEntry[];
          lastCamKey: string;
        }[] = [];
        if (rt.silhouetteState) states.push(rt.silhouetteState);
        for (const sec of rt.secondarySilhouetteStates) states.push(sec);
        if (states.length === 0) return;

        const isOrtho = cam instanceof THREE.OrthographicCamera;
        const cp = cam.position;
        const cq = cam.quaternion;
        const key = `${isOrtho ? 'O' : 'P'}|${cp.x.toFixed(3)},${cp.y.toFixed(3)},${cp.z.toFixed(3)}|${cq.x.toFixed(3)},${cq.y.toFixed(3)},${cq.z.toFixed(3)},${cq.w.toFixed(3)}`;

        cam.getWorldDirection(_vec3B); // points INTO scene
        const orthoVx = -_vec3B.x;
        const orthoVy = -_vec3B.y;
        const orthoVz = -_vec3B.z;

        for (const st of states) {
          if (st.edges.length === 0 || st.lastCamKey === key) continue;
          st.lastCamKey = key;

          const hasLineMat = !st.line.matrixAutoUpdate;
          let localCamX = cp.x, localCamY = cp.y, localCamZ = cp.z;
          let localOrthoVx = orthoVx, localOrthoVy = orthoVy, localOrthoVz = orthoVz;
          if (hasLineMat) {
            _mat4B.copy(st.line.matrix).invert();
            _vec3C.set(cp.x, cp.y, cp.z).applyMatrix4(_mat4B);
            localCamX = _vec3C.x; localCamY = _vec3C.y; localCamZ = _vec3C.z;
            if (isOrtho) {
              _vec3C.set(orthoVx, orthoVy, orthoVz).transformDirection(_mat4B);
              localOrthoVx = _vec3C.x; localOrthoVy = _vec3C.y; localOrthoVz = _vec3C.z;
            }
          }

          const positions: number[] = [];
          for (let i = 0; i < st.edges.length; i++) {
            const e = st.edges[i];
            let vx: number, vy: number, vz: number, bias: number;
            if (isOrtho) {
              vx = localOrthoVx; vy = localOrthoVy; vz = localOrthoVz;
              bias = 0.004;
            } else {
              const dx = localCamX - e.mx;
              const dy = localCamY - e.my;
              const dz = localCamZ - e.mz;
              const dist = Math.hypot(dx, dy, dz) || 1;
              vx = dx / dist; vy = dy / dist; vz = dz / dist;
              bias = Math.min(0.014, Math.max(0.002, dist * 0.0018));
            }
            let include = !e.hasN2; // Always include open border edges (e.g. leaf cards/planes)
            if (!include) {
              const d1 = e.n1x * vx + e.n1y * vy + e.n1z * vz;
              const d2 = e.n2x * vx + e.n2y * vy + e.n2z * vz;
              // Include silhouette edges where one adjacent face points toward camera & the other away
              include = d1 * d2 <= 0;
            }
            if (include) {
              const bx = vx * bias, by = vy * bias, bz = vz * bias;
              positions.push(
                e.ax + bx, e.ay + by, e.az + bz,
                e.bx + bx, e.by + by, e.bz + bz
              );
            }
          }
          const geo = st.line.geometry as LineSegmentsGeometry;
          if (positions.length === 0) {
            st.line.visible = false;
          } else {
            geo.setPositions(positions);
            st.line.computeLineDistances();
            st.line.visible = true;
          }
        }
      };

      // Offscreen silhouette mask & fullscreen anti-aliased outline pass (Blender-style Screen-Space Outline)
      const _drawBufSize = new THREE.Vector2(1, 1);
      const _tmpClearColor = new THREE.Color();
      const outlineMaskTarget = new THREE.WebGLRenderTarget(1, 1, {
        minFilter: THREE.LinearFilter,
        magFilter: THREE.LinearFilter,
        format: THREE.RGBAFormat,
        depthBuffer: true,
        stencilBuffer: false,
      });
      const outlineMaskScene = new THREE.Scene();
      const outlineMaskMesh = new THREE.Mesh(new THREE.BufferGeometry(), outlineMaskMat);
      outlineMaskMesh.frustumCulled = false;
      outlineMaskScene.add(outlineMaskMesh);

      const outlineQuadScene = new THREE.Scene();
      const outlineQuadCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
      const outlineQuadGeo = new THREE.PlaneGeometry(2, 2);
      const outlineQuadMat = new THREE.ShaderMaterial({
        uniforms: {
          tMask: { value: outlineMaskTarget.texture },
          uTexelSize: { value: new THREE.Vector2(1, 1) },
          uColor: { value: new THREE.Color(0xffa21a) },
          uThickness: { value: 2.2 },
        },
        vertexShader: `
          varying vec2 vUv;
          void main() {
            vUv = uv;
            gl_Position = vec4(position.xy, 0.0, 1.0);
          }
        `,
        fragmentShader: `
          uniform sampler2D tMask;
          uniform vec2 uTexelSize;
          uniform vec3 uColor;
          uniform float uThickness;
          varying vec2 vUv;

          void main() {
            float center = texture2D(tMask, vUv).a;
            if (center > 0.45) discard;

            float maxHit = 0.0;
            // 12 radial directions at outer radius + 8 at half radius for crisp, gap-free corners
            for (int i = 0; i < 12; i++) {
              float angle = float(i) * 0.5235987756; // 2*PI / 12
              vec2 dir = vec2(cos(angle), sin(angle));
              float sOuter = texture2D(tMask, vUv + dir * uTexelSize * uThickness).a;
              maxHit = max(maxHit, sOuter);
              if (i < 8) {
                float aInner = float(i) * 0.7853981634; // 2*PI / 8
                vec2 dirInner = vec2(cos(aInner), sin(aInner));
                float sInner = texture2D(tMask, vUv + dirInner * uTexelSize * (uThickness * 0.5)).a;
                maxHit = max(maxHit, sInner);
              }
            }
            float alpha = smoothstep(0.08, 0.5, maxHit);
            if (alpha <= 0.01) discard;
            gl_FragColor = vec4(uColor, alpha);
          }
        `,
        transparent: true,
        depthTest: false,
        depthWrite: false,
      });
      const outlineQuad = new THREE.Mesh(outlineQuadGeo, outlineQuadMat);
      outlineQuad.frustumCulled = false;
      outlineQuadScene.add(outlineQuad);

      const runtime = {
        renderer,
        scene,
        perspCamera,
        orthoCamera,
        activeCamera,
        orbit,
        transform,
        comboTransforms: [comboTransformA, comboTransformB] as [
          TransformControls,
          TransformControls,
        ],
        anchor,
        objectsGroup,
        overlayGroup,
        refGroup,
        mirrorGuideGroup,
        rigGroup,
        rigPickables: [] as RigPickableEntry[],
        rigEvaluatedById: new Map<string, EvaluatedArmature>(),
        skinnedBindings: [] as {
          armatureId: string;
          solidMesh: THREE.Mesh;
          wireLines: THREE.LineSegments | null;
          cornerVertIds: number[];
          wireVertIds: number[];
          preVertIds: number[];
          preBasePos: Vec3[];
          armConfig: ArmatureModifierConfig;
          smoothShading: boolean;
          preMesh: MeshData;
        }[],
        animatedObjectBindings: new Map<
          string,
          {
            solidMesh: THREE.Mesh;
            wireLines: THREE.LineSegments | null;
            origin: Vec3;
            baseMatrix: THREE.Matrix4;
            baseRotation: Vec3;
            baseScale: Vec3;
            previewPos?: Vec3;
            previewRotation?: Vec3;
            previewScale?: Vec3;
            baseColor: string;
            baseOpacity: number;
            baseRoughness: number;
            baseMetalness: number;
            baseTransparent: boolean;
            baseDepthWrite: boolean;
            baseVisible: boolean;
            hasPhysicalMat: boolean;
            isXray: boolean;
          }
        >(),
        applyLiveArmaturePreview: (armature: ArmatureData) => {
          const rt = runtimeRef.current;
          if (!rt) return;
          const p = propsRef.current;
          const useRest = p.selectionMode === 'bone';

          // Propagate bone world-matrix deltas to bone-parented Empties & linked IK targets in live preview
          let previewArm = armature;
          const beforeArm =
            rt.dragState.dragging &&
            rt.dragState.kind === 'bone' &&
            rt.dragState.beforeArmature?.id === armature.id
              ? rt.dragState.beforeArmature
              : null;
          if (beforeArm) {
            const beforeEval = evaluateArmaturePose(
              useRest ? buildRestArmatureSnapshot(beforeArm) : beforeArm
            );
            const rawAfterEval = evaluateArmaturePose(
              useRest ? buildRestArmatureSnapshot(armature) : armature
            );
            const deltaByBoneId = new Map<string, THREE.Matrix4>();
            for (const b of armature.bones) {
              const bPre = beforeEval.bonesById.get(b.id);
              const bPost = rawAfterEval.bonesById.get(b.id);
              if (!bPre || !bPost) continue;
              const delta = bPost.worldMatrix
                .clone()
                .multiply(bPre.worldMatrix.clone().invert());
              deltaByBoneId.set(b.id, delta);
            }
            const rootBoneId =
              armature.bones.find((b) => !b.parentId)?.id ?? armature.bones[0]?.id;
            const boneKids = p.objects.filter(
              (o) => o.parentArmatureId === armature.id && !o.parentId
            );
            const movedIKByKey = new Map<string, Vec3>();
            const tmpPos = new THREE.Vector3();
            const tmpQuat = new THREE.Quaternion();
            const tmpScale = new THREE.Vector3();
            const baseQuat = new THREE.Quaternion();
            const baseEuler = new THREE.Euler(0, 0, 0, 'XYZ');
            for (const kid of boneKids) {
              const delta =
                (kid.parentBoneId && deltaByBoneId.get(kid.parentBoneId)) ||
                (rootBoneId ? deltaByBoneId.get(rootBoneId) : undefined);
              if (!delta) continue;
              const entry = rt.emptyGroupsByObjId.get(kid.id);
              if (entry) {
                tmpPos
                  .set(entry.baseOrigin[0], entry.baseOrigin[1], entry.baseOrigin[2])
                  .applyMatrix4(delta);
                entry.group.position.copy(tmpPos);
                delta.decompose(new THREE.Vector3(), tmpQuat, tmpScale);
                baseEuler.set(entry.baseRot[0], entry.baseRot[1], entry.baseRot[2], 'XYZ');
                baseQuat.setFromEuler(baseEuler);
                entry.group.quaternion.copy(tmpQuat).multiply(baseQuat);
                if (kid.ikLink && kid.ikLink.armatureId === armature.id) {
                  movedIKByKey.set(`${kid.ikLink.ikId}:${kid.ikLink.role}`, [
                    tmpPos.x,
                    tmpPos.y,
                    tmpPos.z,
                  ]);
                }
              } else if (kid.ikLink && kid.ikLink.armatureId === armature.id && kid.origin) {
                tmpPos.set(kid.origin[0], kid.origin[1], kid.origin[2]).applyMatrix4(delta);
                movedIKByKey.set(`${kid.ikLink.ikId}:${kid.ikLink.role}`, [
                  tmpPos.x,
                  tmpPos.y,
                  tmpPos.z,
                ]);
              }
            }
            if (movedIKByKey.size > 0) {
              previewArm = {
                ...armature,
                ikChains: armature.ikChains.map((ik) => {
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

          const evalArm = evaluateArmaturePose(
            useRest ? buildRestArmatureSnapshot(previewArm) : previewArm
          );
          rt.rigEvaluatedById.set(armature.id, evalArm);

          // Fast in-place vertex & normal update for all meshes bound to this armature
          for (const binding of rt.skinnedBindings) {
            if (binding.armatureId !== armature.id) continue;
            const weights =
              binding.armConfig.weights && Object.keys(binding.armConfig.weights).length > 0
                ? binding.armConfig.weights
                : computeAutoSkinWeights(
                    binding.preMesh,
                    armature,
                    binding.armConfig.autoWeightFalloff
                  );
            const deformed = deformPositionsWithArmature(
              binding.preBasePos,
              binding.preVertIds,
              evalArm,
              weights,
              binding.armConfig
            );
            const posById = new Map<number, Vec3>();
            for (let i = 0; i < binding.preVertIds.length; i++) {
              posById.set(binding.preVertIds[i], deformed[i]);
            }
            const posAttr = binding.solidMesh.geometry.getAttribute('position') as THREE.BufferAttribute;
            if (posAttr) {
              const arr = posAttr.array as Float32Array;
              for (let i = 0; i < binding.cornerVertIds.length; i++) {
                const pt = posById.get(binding.cornerVertIds[i]);
                if (!pt) continue;
                arr[i * 3] = pt[0];
                arr[i * 3 + 1] = pt[1];
                arr[i * 3 + 2] = pt[2];
              }
              posAttr.needsUpdate = true;
              recomputeGeometryNormals(
                binding.solidMesh.geometry,
                binding.cornerVertIds,
                binding.smoothShading
              );
              binding.solidMesh.geometry.computeBoundingSphere();
            }
            if (binding.wireLines) {
              const wAttr = binding.wireLines.geometry.getAttribute('position') as THREE.BufferAttribute;
              if (wAttr) {
                const wArr = wAttr.array as Float32Array;
                for (let i = 0; i < binding.wireVertIds.length; i++) {
                  const pt = posById.get(binding.wireVertIds[i]);
                  if (!pt) continue;
                  wArr[i * 3] = pt[0];
                  wArr[i * 3 + 1] = pt[1];
                  wArr[i * 3 + 2] = pt[2];
                }
                wAttr.needsUpdate = true;
              }
            }
          }

          // Update bone/IK visuals in place
          const nextArmList = p.armatures.map((a) => (a.id === armature.id ? armature : a));
          const evalCache = new Map(rt.rigEvaluatedById);
          evalCache.set(armature.id, evalArm);
          const rigRes = syncRigGroupVisuals(
            rt.rigGroup,
            nextArmList,
            p.activeArmatureId,
            p.rigSelection,
            p.rigMode,
            evalCache,
            {
              useRestPose: useRest,
              highlightExtrudeTail: useRest && p.transformMode === 'extrude',
              selectedGroupId: p.selectedGroupId,
              wholeGroupOutline: p.selectionMode === 'object' && Boolean(p.selectedGroupId),
            }
          );
          rt.rigPickables = rigRes.pickables;
          rt.rigEvaluatedById = rigRes.evaluatedById;
          rt.requestRender();
        },
        applyLiveAnimationFrame: (preview: AnimationFramePreview) => {
          const rt = runtimeRef.current;
          if (!rt) return;

          // 1. Update animated armatures & bound skinned meshes
          if (preview.armatures && preview.armatures.length > 0) {
            const p = propsRef.current;
            const evalCache = new Map(rt.rigEvaluatedById);
            const armOverrideMap = new Map(preview.armatures.map((a) => [a.id, a]));

            for (const arm of preview.armatures) {
              const evalArm = evaluateArmaturePose(arm);
              evalCache.set(arm.id, evalArm);
              for (const binding of rt.skinnedBindings) {
                if (binding.armatureId !== arm.id) continue;
                const weights =
                  binding.armConfig.weights && Object.keys(binding.armConfig.weights).length > 0
                    ? binding.armConfig.weights
                    : computeAutoSkinWeights(
                        binding.preMesh,
                        arm,
                        binding.armConfig.autoWeightFalloff
                      );
                const deformed = deformPositionsWithArmature(
                  binding.preBasePos,
                  binding.preVertIds,
                  evalArm,
                  weights,
                  binding.armConfig
                );
                const posById = new Map<number, Vec3>();
                for (let i = 0; i < binding.preVertIds.length; i++) {
                  posById.set(binding.preVertIds[i], deformed[i]);
                }
                const posAttr = binding.solidMesh.geometry.getAttribute('position') as THREE.BufferAttribute;
                if (posAttr) {
                  const arr = posAttr.array as Float32Array;
                  for (let i = 0; i < binding.cornerVertIds.length; i++) {
                    const pt = posById.get(binding.cornerVertIds[i]);
                    if (!pt) continue;
                    arr[i * 3] = pt[0];
                    arr[i * 3 + 1] = pt[1];
                    arr[i * 3 + 2] = pt[2];
                  }
                  posAttr.needsUpdate = true;
                  recomputeGeometryNormals(
                    binding.solidMesh.geometry,
                    binding.cornerVertIds,
                    binding.smoothShading
                  );
                  binding.solidMesh.geometry.computeBoundingSphere();
                }
                if (binding.wireLines) {
                  const wAttr = binding.wireLines.geometry.getAttribute('position') as THREE.BufferAttribute;
                  if (wAttr) {
                    const wArr = wAttr.array as Float32Array;
                    for (let i = 0; i < binding.wireVertIds.length; i++) {
                      const pt = posById.get(binding.wireVertIds[i]);
                      if (!pt) continue;
                      wArr[i * 3] = pt[0];
                      wArr[i * 3 + 1] = pt[1];
                      wArr[i * 3 + 2] = pt[2];
                    }
                    wAttr.needsUpdate = true;
                  }
                }
              }
            }

            const nextArmList = p.armatures.map((a) => armOverrideMap.get(a.id) ?? a);
            const rigRes = syncRigGroupVisuals(
              rt.rigGroup,
              nextArmList,
              p.activeArmatureId,
              p.rigSelection,
              p.rigMode,
              evalCache,
              {
                selectedGroupId: p.selectedGroupId,
                wholeGroupOutline: p.selectionMode === 'object' && Boolean(p.selectedGroupId),
              }
            );
            rt.rigPickables = rigRes.pickables;
            rt.rigEvaluatedById = rigRes.evaluatedById;
          }

          // 2. Update animated object transforms (pivoted around origin) & material properties
          if (preview.objects) {
            const pivotMat = new THREE.Matrix4();
            const invOriginMat = new THREE.Matrix4();
            const originMat = new THREE.Matrix4();
            const trsMat = new THREE.Matrix4();
            const q = new THREE.Quaternion();
            const euler = new THREE.Euler();
            const sc = new THREE.Vector3();
            const pos = new THREE.Vector3();

            for (const [objId, binding] of rt.animatedObjectBindings.entries()) {
              const st = preview.objects[objId];
              if (!st) continue;
              const [ox, oy, oz] = binding.origin;
              invOriginMat.makeTranslation(-ox, -oy, -oz);
              originMat.makeTranslation(ox + st.posOffset[0], oy + st.posOffset[1], oz + st.posOffset[2]);
              euler.set(st.rotation[0], st.rotation[1], st.rotation[2], 'XYZ');
              q.setFromEuler(euler);
              sc.set(
                Math.max(0.01, st.scale[0]),
                Math.max(0.01, st.scale[1]),
                Math.max(0.01, st.scale[2])
              );
              trsMat.compose(pos.set(0, 0, 0), q, sc);
              pivotMat.multiplyMatrices(originMat, trsMat).multiply(invOriginMat);

              binding.solidMesh.matrixAutoUpdate = false;
              binding.solidMesh.matrix.copy(pivotMat);
              binding.solidMesh.matrixWorldNeedsUpdate = true;
              if (binding.wireLines) {
                binding.wireLines.matrixAutoUpdate = false;
                binding.wireLines.matrix.copy(pivotMat);
                binding.wireLines.matrixWorldNeedsUpdate = true;
              }
              binding.previewPos = [
                ox + st.posOffset[0],
                oy + st.posOffset[1],
                oz + st.posOffset[2],
              ];
              binding.previewRotation = [st.rotation[0], st.rotation[1], st.rotation[2]];
              binding.previewScale = [
                Math.max(0.01, st.scale[0]),
                Math.max(0.01, st.scale[1]),
                Math.max(0.01, st.scale[2]),
              ];

              const vis = st.visible !== undefined ? st.visible : binding.baseVisible;
              binding.solidMesh.visible = vis;
              if (binding.wireLines) binding.wireLines.visible = vis;

              if (binding.hasPhysicalMat) {
                const mat = binding.solidMesh.material as THREE.MeshPhysicalMaterial;
                if (st.color !== undefined) mat.color.set(st.color);
                if (st.opacity !== undefined) {
                  const finalOp = (binding.isXray ? 0.42 : 1.0) * Math.max(0, Math.min(1, st.opacity));
                  mat.opacity = finalOp;
                  mat.transparent = binding.isXray || finalOp < 0.999 || binding.baseTransparent;
                  mat.depthWrite = !mat.transparent && binding.baseDepthWrite;
                }
                if (st.roughness !== undefined) mat.roughness = Math.max(0, Math.min(1, st.roughness));
                if (st.metalness !== undefined) mat.metalness = Math.max(0, Math.min(1, st.metalness));
              }
            }
          }

          // 3. Update animated camera
          if (preview.camera) {
            rt.activeCamera.position.set(
              preview.camera.position[0],
              preview.camera.position[1],
              preview.camera.position[2]
            );
            rt.orbit.target.set(
              preview.camera.target[0],
              preview.camera.target[1],
              preview.camera.target[2]
            );
            rt.cameraAnim.active = false;
            rt.orbit.update();
          }

          rt.requestRender();
        },
        resetLiveAnimationPreview: () => {
          const rt = runtimeRef.current;
          if (!rt) return;
          for (const binding of rt.animatedObjectBindings.values()) {
            binding.solidMesh.matrixAutoUpdate = false;
            binding.solidMesh.matrix.copy(binding.baseMatrix);
            binding.solidMesh.matrixWorldNeedsUpdate = true;
            binding.solidMesh.visible = binding.baseVisible;
            binding.previewPos = undefined;
            binding.previewRotation = undefined;
            binding.previewScale = undefined;
            if (binding.wireLines) {
              binding.wireLines.matrixAutoUpdate = false;
              binding.wireLines.matrix.copy(binding.baseMatrix);
              binding.wireLines.matrixWorldNeedsUpdate = true;
              binding.wireLines.visible = binding.baseVisible;
            }
            if (binding.hasPhysicalMat) {
              const mat = binding.solidMesh.material as THREE.MeshPhysicalMaterial;
              mat.color.set(binding.baseColor);
              mat.opacity = binding.baseOpacity;
              mat.roughness = binding.baseRoughness;
              mat.metalness = binding.baseMetalness;
              mat.transparent = binding.baseTransparent;
              mat.depthWrite = binding.baseDepthWrite;
            }
          }
          rt.requestRender();
        },
        requestRender,
        syncReferenceVisibility: () => {
          const camera = runtimeRef.current?.activeCamera ?? activeCamera;
          const direction = camera.position.clone().sub(orbit.target).normalize();
          const isOrthographic = (
            camera as THREE.OrthographicCamera
          ).isOrthographicCamera;
          const views: { id: ReferenceView; direction: THREE.Vector3 }[] = [
            { id: 'front', direction: new THREE.Vector3(0, 0, 1) },
            { id: 'back', direction: new THREE.Vector3(0, 0, -1) },
            { id: 'right', direction: new THREE.Vector3(1, 0, 0) },
            { id: 'left', direction: new THREE.Vector3(-1, 0, 0) },
            { id: 'top', direction: new THREE.Vector3(0, 1, 0) },
            { id: 'bottom', direction: new THREE.Vector3(0, -1, 0) },
          ];
          const activeView = views.find(
            (candidate) => direction.dot(candidate.direction) > 0.995
          );
          for (const child of refGroup.children) {
            const displayMode = child.userData.displayMode as ReferenceDisplayMode;
            if (displayMode === 'plane') {
              child.visible = true;
              continue;
            }

            const referenceView = views.find(
              (candidate) => candidate.id === child.userData.referenceView
            );
            child.visible = Boolean(
              isOrthographic &&
                activeView &&
                activeView.id === referenceView?.id
            );
          }
        },
        updateVertexInstances,
        updateCurveMarkerSizes,
        isSoftwareGl,
        cameraAnim,
        activeHitMeshes: new Map(),
        baseHitMeshes: new Map(),
        cageHitMeshes: new Map(),
        cageMeshByObj: new Map(),
        shrinkwrapTargetByObj: new Map(),
        mirrorEvalByObj: new Map(),
        mirrorPickSign: [1, 1, 1] as MirrorSign,
        vertInstanced: null as THREE.InstancedMesh | null,
        vertIdByInstance: [] as number[],
        vertRenderMeta: [] as { x: number; y: number; z: number; baseMul: number }[],
        lastVertDisplayKey: '',
        updateSelectionOutline,
        silhouetteState: null as {
          line: LineSegments2;
          edges: SilhouetteEdgeEntry[];
          lastCamKey: string;
        } | null,
        secondarySilhouetteStates: [] as {
          line: LineSegments2;
          edges: SilhouetteEdgeEntry[];
          lastCamKey: string;
        }[],
        screenOutlineTargetMesh: null as THREE.Mesh | null,
        secondaryOutlineTargetMeshes: [] as THREE.Mesh[],
        groupOutlineTargetMeshes: [] as THREE.Mesh[],
        emptyGroupsByObjId: new Map<
          string,
          { group: THREE.Group; baseOrigin: Vec3; baseRot: Vec3; baseScale: Vec3 }
        >(),
        curveGroupsByObjId: new Map<string, THREE.Group>(),
        curvePointHits: [] as { mesh: THREE.Mesh; objectId: string; pointId: string; pointIndex: number }[],
        curveHandleHits: [] as { mesh: THREE.Mesh; objectId: string; pointId: string; which: 'in' | 'out' }[],
        curveSkinNodeHits: [] as { mesh: THREE.Mesh; objectId: string; nodeId: string }[],
        curveSkinHandleHits: [] as { mesh: THREE.Mesh; objectId: string; segId: string; which: 'outA' | 'inB' }[],
        curveScaledMarkers: [] as { mesh: THREE.Mesh; parentGroup: THREE.Group; invScale: Vec3 }[],
        lastCurveMarkerKey: '',
        lockedMirrorOutlineMesh: null as THREE.Mesh | null,
        texCache: new Map(),
        paintCanvases: new Map(),
        paintState: {
          painting: false,
          objectId: null as string | null,
          lastUv: null as [number, number] | null,
          pointerId: null as number | null,
        },
        smearState: {
          active: false,
          moved: false,
          objectId: null as string | null,
          pointerId: null as number | null,
          beforeMesh: null as MeshData | null,
          workingMesh: null as MeshData | null,
          lastPx: 0,
          lastPy: 0,
          dragPlane: new THREE.Plane(),
          shrinkwrapSurface: null as ShrinkwrapSurface | null,
          shrinkwrapOffset: 0,
        },
        dragState: {
          dragging: false,
          kind: 'mesh' as 'mesh' | 'mirrorPlane' | 'bone' | 'armature' | 'ikTarget' | 'ikPole' | 'pie',
          isExtrude: false,
          isObjectTransform: false,
          moved: false,
          objectId: null as string | null,
          beforeDragMesh: null as MeshData | null,
          startMesh: null as MeshData | null,
          beforeOrigin: null as Vec3 | null,
          latestOrigin: null as Vec3 | null,
          affectedVerts: [] as number[],
          proportionalWeights: undefined as Record<number, number> | undefined,
          startAnchorMatInv: new THREE.Matrix4(),
          startAnchorPos: new THREE.Vector3(),
          latestMesh: null as MeshData | null,
          reflectSign: [1, 1, 1] as MirrorSign,
          mirrorOffsets: [0, 0, 0] as [number, number, number],
          beforeMirror: null as MirrorConfig | null,
          shrinkwrapSurface: null as ShrinkwrapSurface | null,
          shrinkwrapOffset: 0,
          startMirrorOffset: [0, 0, 0] as [number, number, number],
          latestMirrorOffset: null as [number, number, number] | null,
          pendingSelection: null as {
            verts: number[];
            edges: EdgeKey[];
            faces: number[];
          } | null,
          beforeArmature: null as ArmatureData | null,
          latestArmature: null as ArmatureData | null,
          rigBoneId: null as string | null,
          rigIkId: null as string | null,
          rigEditMode: 'pose' as 'pose' | 'edit',
          rigTransformMode: 'rotate' as 'translate' | 'rotate' | 'scale' | 'extrude',
          rigBoneStarts: undefined as { id: string; head: Vec3; tail: Vec3 }[] | undefined,
          rigIkStarts: undefined as { id: string; targetPos: Vec3; polePos?: Vec3 }[] | undefined,
          rigPrimaryStartHead: undefined as Vec3 | undefined,
          rigPrimaryStartTail: undefined as Vec3 | undefined,
          isEmptyTransform: false,
          beforeEmptyRotation: undefined as Vec3 | undefined,
          latestEmptyRotation: undefined as Vec3 | undefined,
          beforeEmptyScale: undefined as Vec3 | undefined,
          latestEmptyScale: undefined as Vec3 | undefined,
          latestObjectDeltaQuat: undefined as [number, number, number, number] | undefined,
          latestObjectDeltaScale: undefined as Vec3 | undefined,
          beforeObjRotation: undefined as Vec3 | undefined,
          beforeObjScale: undefined as Vec3 | undefined,
          latestObjRotation: undefined as Vec3 | undefined,
          latestObjScale: undefined as Vec3 | undefined,
          startObjPivotMat: undefined as THREE.Matrix4 | undefined,
          startObjPivotMatInv: undefined as THREE.Matrix4 | undefined,
          extrudeStartCenter: undefined as Vec3 | undefined,
          extrudeFaceNormal: undefined as Vec3 | undefined,
          startPrePoseWorldQuatInv: new THREE.Quaternion(),
          startBonePosePos: [0, 0, 0] as Vec3,
          startAnchorQuatInv: undefined as THREE.Quaternion | undefined,
          startMirrorConfig: null as MirrorConfig | null,
          latestMirrorConfig: null as MirrorConfig | null,
          startMirrorQuat: undefined as THREE.Quaternion | undefined,
          startMirrorScale: undefined as Vec3 | undefined,
          descendantStarts: undefined as
            | { id: string; startMesh: MeshData; startOrigin: Vec3; startRotation?: Vec3; startScale?: Vec3; startMirror?: MirrorConfig }[]
            | undefined,
          latestChildUpdates: undefined as
            | { id: string; mesh: MeshData; origin: Vec3; rotation?: Vec3; scale?: Vec3; mirror?: MirrorConfig }[]
            | undefined,
          pieStartAngleDeg: undefined as number | undefined,
          pieLatestAngleDeg: undefined as number | undefined,
          pieAxis: undefined as Vec3 | undefined,
        },
        resetDrawState: () => {},
      };
      runtimeRef.current = runtime;

      const drawPreview = new THREE.Mesh(
        new THREE.BoxGeometry(1, 1, 1),
        new THREE.MeshBasicMaterial({
          color: 0xf59e0b,
          transparent: true,
          opacity: 0.24,
          depthWrite: false,
        })
      );
      drawPreview.visible = false;
      scene.add(drawPreview);

      // Flat 2D base footprint previews (XZ plane, normal +Y) shown on sequence Step 1
      const baseFillMat = new THREE.MeshBasicMaterial({
        color: 0xf59e0b,
        transparent: true,
        opacity: 0.28,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      const baseLineMat = new THREE.LineBasicMaterial({
        color: 0xfbbf24,
        transparent: true,
        opacity: 0.95,
        depthWrite: false,
      });
      const rectPlaneGeom = new THREE.PlaneGeometry(1, 1);
      rectPlaneGeom.rotateX(-Math.PI / 2);
      const drawBaseRect = new THREE.Mesh(rectPlaneGeom, baseFillMat);
      drawBaseRect.visible = false;
      scene.add(drawBaseRect);

      const rectOutlineGeom = new THREE.BufferGeometry().setFromPoints([
        new THREE.Vector3(-0.5, 0, -0.5),
        new THREE.Vector3(0.5, 0, -0.5),
        new THREE.Vector3(0.5, 0, 0.5),
        new THREE.Vector3(-0.5, 0, 0.5),
      ]);
      const drawBaseRectOutline = new THREE.LineLoop(rectOutlineGeom, baseLineMat);
      drawBaseRectOutline.visible = false;
      scene.add(drawBaseRectOutline);

      const circlePlaneGeom = new THREE.CircleGeometry(0.5, 32);
      circlePlaneGeom.rotateX(-Math.PI / 2);
      const drawBaseCircle = new THREE.Mesh(circlePlaneGeom, baseFillMat);
      drawBaseCircle.visible = false;
      scene.add(drawBaseCircle);

      const circlePts: THREE.Vector3[] = [];
      for (let i = 0; i < 32; i++) {
        const ang = (i / 32) * Math.PI * 2;
        circlePts.push(new THREE.Vector3(Math.cos(ang) * 0.5, 0, Math.sin(ang) * 0.5));
      }
      const circleOutlineGeom = new THREE.BufferGeometry().setFromPoints(circlePts);
      const drawBaseCircleOutline = new THREE.LineLoop(circleOutlineGeom, baseLineMat);
      drawBaseCircleOutline.visible = false;
      scene.add(drawBaseCircleOutline);

      const hideAllDrawPreviews = () => {
        drawPreview.visible = false;
        drawBaseRect.visible = false;
        drawBaseRectOutline.visible = false;
        drawBaseCircle.visible = false;
        drawBaseCircleOutline.visible = false;
      };

      orbit.addEventListener('change', () => {
        runtime.syncReferenceVisibility();
        requestRender();
      });
      orbit.addEventListener('start', () => {
        cameraAnim.active = false;
      });

      let pieDrag: {
        startSignedAngleDeg: number;
        startAxisMode: 'x' | 'y';
        latestSignedAngleDeg: number;
        latestAxisMode: 'x' | 'y';
        faceTangent: Vec3;
        faceBitangent: Vec3;
        startAnchorQuatInv: THREE.Quaternion;
      } | null = null;
      let transformPointDrag: {
        objectId: string;
        startOrigin: Vec3;
        latestOrigin: Vec3;
        moved: boolean;
      } | null = null;

      transform.addEventListener('dragging-changed', (event) => {
        const isDragging = Boolean(event.value);
        orbit.enabled = !isDragging;
        const p = propsRef.current;

        if (isDragging) {
          // Handle Pie Tool Rotate Gizmo Drag Start (2 tangent rings X/Y at face center)
          if (p.pieSession && !p.paintSettings.enabled) {
            anchor.updateMatrixWorld();
            pieDrag = {
              startSignedAngleDeg: p.pieSession.signedAngleDeg,
              startAxisMode: p.pieSession.activeAxisMode,
              latestSignedAngleDeg: p.pieSession.signedAngleDeg,
              latestAxisMode: p.pieSession.activeAxisMode,
              faceTangent: [...p.pieSession.faceTangent] as Vec3,
              faceBitangent: [...p.pieSession.faceBitangent] as Vec3,
              startAnchorQuatInv: anchor.quaternion.clone().invert(),
            };
            runtime.dragState = {
              dragging: true,
              kind: 'pie',
              isExtrude: false,
              isObjectTransform: false,
              moved: false,
              objectId: p.pieSession.objectId,
              beforeDragMesh: null,
              startMesh: null,
              beforeOrigin: null,
              latestOrigin: null,
              affectedVerts: [],
              proportionalWeights: undefined,
              startAnchorMatInv: anchor.matrixWorld.clone().invert(),
              startAnchorPos: anchor.position.clone(),
              latestMesh: null,
              reflectSign: [1, 1, 1],
              mirrorOffsets: [0, 0, 0],
              beforeMirror: null,
              shrinkwrapSurface: null,
              shrinkwrapOffset: 0,
              startMirrorOffset: [0, 0, 0],
              latestMirrorOffset: null,
              pendingSelection: null,
              beforeArmature: null,
              latestArmature: null,
              rigBoneId: null,
              rigIkId: null,
              rigEditMode: 'pose',
              rigTransformMode: 'rotate',
              rigBoneStarts: undefined,
                  rigIkStarts: undefined,
              rigPrimaryStartHead: undefined,
              rigPrimaryStartTail: undefined,
              startPrePoseWorldQuatInv: new THREE.Quaternion(),
              startBonePosePos: [0, 0, 0],
              startAnchorQuatInv: anchor.quaternion.clone().invert(),
              startMirrorConfig: null,
              latestMirrorConfig: null,
              startMirrorQuat: undefined,
              startMirrorScale: undefined,
              descendantStarts: undefined,
              latestChildUpdates: undefined,
              isEmptyTransform: false,
              beforeEmptyRotation: undefined,
              latestEmptyRotation: undefined,
              beforeEmptyScale: undefined,
              latestEmptyScale: undefined,
latestObjectDeltaQuat: undefined,
latestObjectDeltaScale: undefined,
beforeObjRotation: undefined,
beforeObjScale: undefined,
latestObjRotation: undefined,
latestObjScale: undefined,
startObjPivotMat: undefined,
startObjPivotMatInv: undefined,
              extrudeStartCenter: undefined,
              extrudeFaceNormal: undefined,
              pieStartAngleDeg: p.pieSession.angleDeg,
              pieLatestAngleDeg: p.pieSession.angleDeg,
              pieAxis: [...p.pieSession.axis] as Vec3,
            };
            return;
          }

          // Handle Rig Pose / IK Gizmo Drag Start
          const rigSel = p.rigSelection;
          if (p.rigMode && rigSel) {
            const arm = p.armatures.find((a) => a.id === rigSel.armatureId);
            if (arm) {
              const evalArm = runtime.rigEvaluatedById.get(arm.id) ?? evaluateArmaturePose(arm);
              const armSnap = cloneArmatureData(arm);
              anchor.updateMatrixWorld();

              if (rigSel.kind === 'bone') {
                const bone = arm.bones.find((b) => b.id === rigSel.boneId);
                const eb = bone ? evalArm.bonesById.get(bone.id) : undefined;
                if (bone && eb) {
                  // Bone Edit Mode: directly edit bone rest shape (translate / rotate / scale / extrude child)
                  if (p.selectionMode === 'bone') {
                    if (p.transformMode === 'extrude') {
                      const ext = createExtrudedChildBone(armSnap, bone.id, [...bone.tail] as Vec3);
                      if (ext) {
                        runtime.dragState = {
                          dragging: true,
                          kind: 'bone',
                          isExtrude: true,
                          isObjectTransform: false,
                          moved: false,
                          objectId: arm.id,
                          beforeDragMesh: null,
                          startMesh: null,
                          beforeOrigin: null,
                          latestOrigin: null,
                          affectedVerts: [],
                          proportionalWeights: undefined,
                          startAnchorMatInv: anchor.matrixWorld.clone().invert(),
                          startAnchorPos: anchor.position.clone(),
                          latestMesh: null,
                          reflectSign: [1, 1, 1],
                          mirrorOffsets: [0, 0, 0],
                          beforeMirror: null,
                          shrinkwrapSurface: null,
                          shrinkwrapOffset: 0,
                          startMirrorOffset: [0, 0, 0],
                          latestMirrorOffset: null,
                          pendingSelection: null,
                          beforeArmature: armSnap,
                          latestArmature: ext.armature,
                          rigBoneId: ext.newBone.id,
                          rigIkId: null,
                          rigEditMode: 'edit',
                          rigTransformMode: 'extrude',
                          rigBoneStarts: undefined,
                  rigIkStarts: undefined,
                          rigPrimaryStartHead: [...ext.newBone.head] as Vec3,
                          rigPrimaryStartTail: [...ext.newBone.tail] as Vec3,
                          startPrePoseWorldQuatInv: new THREE.Quaternion(),
                          startBonePosePos: [0, 0, 0],
                          startAnchorQuatInv: anchor.quaternion.clone().invert(),
                          startMirrorConfig: null,
                          latestMirrorConfig: null,
                          startMirrorQuat: undefined,
                          startMirrorScale: undefined,
                          descendantStarts: undefined,
                          latestChildUpdates: undefined,
                          isEmptyTransform: false,
                          beforeEmptyRotation: undefined,
                          latestEmptyRotation: undefined,
                          beforeEmptyScale: undefined,
                          latestEmptyScale: undefined,
latestObjectDeltaQuat: undefined,
latestObjectDeltaScale: undefined,
beforeObjRotation: undefined,
beforeObjScale: undefined,
latestObjRotation: undefined,
latestObjScale: undefined,
startObjPivotMat: undefined,
startObjPivotMatInv: undefined,
                          extrudeStartCenter: undefined,
                          extrudeFaceNormal: undefined,
                          pieStartAngleDeg: undefined,
                          pieLatestAngleDeg: undefined,
                          pieAxis: undefined,
                        };
                        return;
                      }
                    }
                    const descIds = getBoneDescendantIds(armSnap, bone.id);
                    const boneStarts = armSnap.bones
                      .filter((b) => b.id === bone.id || descIds.has(b.id))
                      .map((b) => ({
                        id: b.id,
                        head: [...b.head] as Vec3,
                        tail: [...b.tail] as Vec3,
                      }));
                    const rigTMode: 'translate' | 'rotate' | 'scale' =
                      p.transformMode === 'translate'
                        ? 'translate'
                        : p.transformMode === 'scale'
                        ? 'scale'
                        : 'rotate';
                    runtime.dragState = {
                      dragging: true,
                      kind: 'bone',
                      isExtrude: false,
                      isObjectTransform: false,
                      moved: false,
                      objectId: arm.id,
                      beforeDragMesh: null,
                      startMesh: null,
                      beforeOrigin: null,
                      latestOrigin: null,
                      affectedVerts: [],
                      proportionalWeights: undefined,
                      startAnchorMatInv: anchor.matrixWorld.clone().invert(),
                      startAnchorPos: anchor.position.clone(),
                      latestMesh: null,
                      reflectSign: [1, 1, 1],
                      mirrorOffsets: [0, 0, 0],
                      beforeMirror: null,
                      shrinkwrapSurface: null,
                      shrinkwrapOffset: 0,
                      startMirrorOffset: [0, 0, 0],
                      latestMirrorOffset: null,
                      pendingSelection: null,
                      beforeArmature: armSnap,
                      latestArmature: cloneArmatureData(armSnap),
                      rigBoneId: bone.id,
                      rigIkId: null,
                      rigEditMode: 'edit',
                      rigTransformMode: rigTMode,
                      rigBoneStarts: boneStarts,
                      rigIkStarts: undefined,
                      rigPrimaryStartHead: [...bone.head] as Vec3,
                      rigPrimaryStartTail: [...bone.tail] as Vec3,
                      startPrePoseWorldQuatInv: new THREE.Quaternion(),
                      startBonePosePos: [0, 0, 0],
                      startAnchorQuatInv: anchor.quaternion.clone().invert(),
                      startMirrorConfig: null,
                      latestMirrorConfig: null,
                      startMirrorQuat: undefined,
                      startMirrorScale: undefined,
                      descendantStarts: undefined,
                      latestChildUpdates: undefined,
                      isEmptyTransform: false,
                      beforeEmptyRotation: undefined,
                      latestEmptyRotation: undefined,
                      beforeEmptyScale: undefined,
                      latestEmptyScale: undefined,
latestObjectDeltaQuat: undefined,
latestObjectDeltaScale: undefined,
beforeObjRotation: undefined,
beforeObjScale: undefined,
latestObjRotation: undefined,
latestObjScale: undefined,
startObjPivotMat: undefined,
startObjPivotMatInv: undefined,
                      extrudeStartCenter: undefined,
                      extrudeFaceNormal: undefined,
                      pieStartAngleDeg: undefined,
                      pieLatestAngleDeg: undefined,
                      pieAxis: undefined,
                    };
                    return;
                  }

                  const startWorldQuat = new THREE.Quaternion().setFromRotationMatrix(eb.worldMatrix);
                  const startLocalQuat = new THREE.Quaternion().setFromEuler(
                    new THREE.Euler(bone.poseRotation[0], bone.poseRotation[1], bone.poseRotation[2], 'XYZ')
                  );
                  const prePoseWorldQuat = startWorldQuat.clone().multiply(startLocalQuat.clone().invert());
                  runtime.dragState = {
                    dragging: true,
                    kind: 'bone',
                    isExtrude: false,
                    isObjectTransform: false,
                    moved: false,
                    objectId: arm.id,
                    beforeDragMesh: null,
                    startMesh: null,
                    beforeOrigin: null,
                    latestOrigin: null,
                    affectedVerts: [],
                    proportionalWeights: undefined,
                    startAnchorMatInv: anchor.matrixWorld.clone().invert(),
                    startAnchorPos: anchor.position.clone(),
                    latestMesh: null,
                    reflectSign: [1, 1, 1],
                    mirrorOffsets: [0, 0, 0],
                    beforeMirror: null,
                    shrinkwrapSurface: null,
                    shrinkwrapOffset: 0,
                    startMirrorOffset: [0, 0, 0],
                    latestMirrorOffset: null,
                    pendingSelection: null,
                    beforeArmature: armSnap,
                    latestArmature: cloneArmatureData(armSnap),
                    rigBoneId: bone.id,
                    rigIkId: null,
                    rigEditMode: 'pose',
                    rigTransformMode: 'rotate',
                    rigBoneStarts: undefined,
                  rigIkStarts: undefined,
                    rigPrimaryStartHead: undefined,
                    rigPrimaryStartTail: undefined,
                    startPrePoseWorldQuatInv: prePoseWorldQuat.invert(),
                    startBonePosePos: [...bone.posePosition] as Vec3,
                    startAnchorQuatInv: undefined,
                    startMirrorConfig: null,
                    latestMirrorConfig: null,
                    startMirrorQuat: undefined,
                    startMirrorScale: undefined,
                    descendantStarts: undefined,
                    latestChildUpdates: undefined,
                    isEmptyTransform: false,
                    beforeEmptyRotation: undefined,
                    latestEmptyRotation: undefined,
                    beforeEmptyScale: undefined,
                    latestEmptyScale: undefined,
latestObjectDeltaQuat: undefined,
latestObjectDeltaScale: undefined,
beforeObjRotation: undefined,
beforeObjScale: undefined,
latestObjRotation: undefined,
latestObjScale: undefined,
startObjPivotMat: undefined,
startObjPivotMatInv: undefined,
                    extrudeStartCenter: undefined,
                    extrudeFaceNormal: undefined,
                    pieStartAngleDeg: undefined,
                    pieLatestAngleDeg: undefined,
                    pieAxis: undefined,
                  };
                  return;
                }
              } else if (rigSel.kind === 'ikTarget' || rigSel.kind === 'ikPole') {
                const ik = arm.ikChains.find((c) => c.id === rigSel.ikId);
                if (ik) {
                  runtime.dragState = {
                    dragging: true,
                    kind: rigSel.kind,
                    isExtrude: false,
                    isObjectTransform: false,
                    moved: false,
                    objectId: arm.id,
                    beforeDragMesh: null,
                    startMesh: null,
                    beforeOrigin: null,
                    latestOrigin: null,
                    affectedVerts: [],
                    proportionalWeights: undefined,
                    startAnchorMatInv: anchor.matrixWorld.clone().invert(),
                    startAnchorPos: anchor.position.clone(),
                    latestMesh: null,
                    reflectSign: [1, 1, 1],
                    mirrorOffsets: [0, 0, 0],
                    beforeMirror: null,
                    shrinkwrapSurface: null,
                    shrinkwrapOffset: 0,
                    startMirrorOffset: [0, 0, 0],
                    latestMirrorOffset: null,
                    pendingSelection: null,
                    beforeArmature: armSnap,
                    latestArmature: cloneArmatureData(armSnap),
                    rigBoneId: null,
                    rigIkId: ik.id,
                    rigEditMode: 'pose',
                    rigTransformMode: 'translate',
                    rigBoneStarts: undefined,
                  rigIkStarts: undefined,
                    rigPrimaryStartHead: undefined,
                    rigPrimaryStartTail: undefined,
                    startPrePoseWorldQuatInv: new THREE.Quaternion(),
                    startBonePosePos: [0, 0, 0],
                    startAnchorQuatInv: undefined,
                    startMirrorConfig: null,
                    latestMirrorConfig: null,
                    startMirrorQuat: undefined,
                    startMirrorScale: undefined,
                    descendantStarts: undefined,
                    latestChildUpdates: undefined,
                    isEmptyTransform: false,
                    beforeEmptyRotation: undefined,
                    latestEmptyRotation: undefined,
                    beforeEmptyScale: undefined,
                    latestEmptyScale: undefined,
latestObjectDeltaQuat: undefined,
latestObjectDeltaScale: undefined,
beforeObjRotation: undefined,
beforeObjScale: undefined,
latestObjRotation: undefined,
latestObjScale: undefined,
startObjPivotMat: undefined,
startObjPivotMatInv: undefined,
                    extrudeStartCenter: undefined,
                    extrudeFaceNormal: undefined,
                    pieStartAngleDeg: undefined,
                    pieLatestAngleDeg: undefined,
                    pieAxis: undefined,
                  };
                  return;
                }
              } else if (
                rigSel.kind === 'armature' &&
                (p.selectionMode === 'object' || p.selectionMode === 'group')
              ) {
                const rigTMode: 'translate' | 'rotate' | 'scale' =
                  p.transformMode === 'scale'
                    ? 'scale'
                    : p.transformMode === 'rotate'
                    ? 'rotate'
                    : 'translate';
                const boneStarts = armSnap.bones.map((b) => ({
                  id: b.id,
                  head: [...b.head] as Vec3,
                  tail: [...b.tail] as Vec3,
                }));
                const ikStarts = armSnap.ikChains.map((ik) => ({
                  id: ik.id,
                  targetPos: [...ik.targetPos] as Vec3,
                  polePos: ik.polePos ? ([...ik.polePos] as Vec3) : undefined,
                }));
                runtime.dragState = {
                  dragging: true,
                  kind: 'armature',
                  isExtrude: false,
                  isObjectTransform: true,
                  moved: false,
                  objectId: arm.id,
                  beforeDragMesh: null,
                  startMesh: null,
                  beforeOrigin: null,
                  latestOrigin: null,
                  affectedVerts: [],
                  proportionalWeights: undefined,
                  startAnchorMatInv: anchor.matrixWorld.clone().invert(),
                  startAnchorPos: anchor.position.clone(),
                  latestMesh: null,
                  reflectSign: [1, 1, 1],
                  mirrorOffsets: [0, 0, 0],
                  beforeMirror: null,
                  shrinkwrapSurface: null,
                  shrinkwrapOffset: 0,
                  startMirrorOffset: [0, 0, 0],
                  latestMirrorOffset: null,
                  pendingSelection: null,
                  beforeArmature: armSnap,
                  latestArmature: cloneArmatureData(armSnap),
                  rigBoneId: null,
                  rigIkId: null,
                  rigEditMode: 'edit',
                  rigTransformMode: rigTMode,
                  rigBoneStarts: boneStarts,
                  rigIkStarts: ikStarts,
                  rigPrimaryStartHead: undefined,
                  rigPrimaryStartTail: undefined,
                  startPrePoseWorldQuatInv: new THREE.Quaternion(),
                  startBonePosePos: [0, 0, 0],
                  startAnchorQuatInv: anchor.quaternion.clone().invert(),
                  startMirrorConfig: null,
                  latestMirrorConfig: null,
                  startMirrorQuat: undefined,
                  startMirrorScale: undefined,
                  descendantStarts: undefined,
                  latestChildUpdates: undefined,
                  isEmptyTransform: false,
                  beforeEmptyRotation: undefined,
                  latestEmptyRotation: undefined,
                  beforeEmptyScale: undefined,
                  latestEmptyScale: undefined,
latestObjectDeltaQuat: undefined,
latestObjectDeltaScale: undefined,
beforeObjRotation: undefined,
beforeObjScale: undefined,
latestObjRotation: undefined,
latestObjScale: undefined,
startObjPivotMat: undefined,
startObjPivotMatInv: undefined,
                  extrudeStartCenter: undefined,
                  extrudeFaceNormal: undefined,
                  pieStartAngleDeg: undefined,
                  pieLatestAngleDeg: undefined,
                  pieAxis: undefined,
                };
                return;
              }
            }
          }

          const obj = p.objects.find((o) => o.id === p.activeObjectId);
          if (!obj) return;

          const objOrigin = getObjectOrigin(obj);

          if (p.editTransformPoint) {
            transformPointDrag = {
              objectId: obj.id,
              startOrigin: [...objOrigin] as Vec3,
              latestOrigin: [...objOrigin] as Vec3,
              moved: false,
            };
            runtime.dragState.dragging = true;
            runtime.dragState.moved = false;
            runtime.dragState.objectId = obj.id;
            return;
          }

          if (p.editMirrorPlane && obj.mirror.enabled) {
            const startOff = getMirrorOffsets(obj.mirror);
            anchor.updateMatrixWorld();
            runtime.dragState = {
              dragging: true,
              kind: 'mirrorPlane',
              isExtrude: false,
              isObjectTransform: false,
              moved: false,
              objectId: obj.id,
              beforeDragMesh: null,
              startMesh: null,
              beforeOrigin: null,
              latestOrigin: null,
              affectedVerts: [],
              proportionalWeights: undefined,
              startAnchorMatInv: anchor.matrixWorld.clone().invert(),
              startAnchorPos: anchor.position.clone(),
              latestMesh: null,
              reflectSign: [1, 1, 1],
              mirrorOffsets: startOff,
              beforeMirror: { ...obj.mirror },
              shrinkwrapSurface: null,
              shrinkwrapOffset: 0,
              startMirrorOffset: startOff,
              latestMirrorOffset: null,
              pendingSelection: null,
              beforeArmature: null,
              latestArmature: null,
              rigBoneId: null,
              rigIkId: null,
              rigEditMode: 'pose',
              rigTransformMode: 'translate',
              rigBoneStarts: undefined,
                  rigIkStarts: undefined,
              rigPrimaryStartHead: undefined,
              rigPrimaryStartTail: undefined,
              startPrePoseWorldQuatInv: new THREE.Quaternion(),
              startBonePosePos: [0, 0, 0],
              startAnchorQuatInv: undefined,
              startMirrorConfig: null,
              latestMirrorConfig: null,
              startMirrorQuat: undefined,
              startMirrorScale: undefined,
              descendantStarts: undefined,
              latestChildUpdates: undefined,
              isEmptyTransform: false,
              beforeEmptyRotation: undefined,
              latestEmptyRotation: undefined,
              beforeEmptyScale: undefined,
              latestEmptyScale: undefined,
latestObjectDeltaQuat: undefined,
latestObjectDeltaScale: undefined,
beforeObjRotation: undefined,
beforeObjScale: undefined,
latestObjRotation: undefined,
latestObjScale: undefined,
startObjPivotMat: undefined,
startObjPivotMatInv: undefined,
              extrudeStartCenter: undefined,
              extrudeFaceNormal: undefined,
              pieStartAngleDeg: undefined,
              pieLatestAngleDeg: undefined,
              pieAxis: undefined,
            };
            return;
          }

          const isObjectTransform = p.selectionMode === 'object' || p.selectionMode === 'group';
          const reflectSign: MirrorSign = isObjectTransform
            ? [1, 1, 1]
            : getActiveMirrorSign(runtime.mirrorPickSign, obj.mirror);
          const mirrorOffsets = getMirrorWorldOffsets(obj.mirror, objOrigin);
          const shrinkCfg = getShrinkwrapConfig(obj);
          const targetMeshForClamp =
            !isObjectTransform && shrinkCfg.enabled && shrinkCfg.mode === 'outside'
              ? runtime.shrinkwrapTargetByObj.get(obj.id) ?? null
              : null;
          const shrinkwrapSurface = targetMeshForClamp
            ? buildShrinkwrapSurface(targetMeshForClamp)
            : null;
          const shrinkwrapOffset = shrinkCfg.offset;

          if (
            p.transformMode === 'extrude' &&
            (p.selectionMode === 'face' || p.selectionMode === 'edge')
          ) {
            const beforeDragMesh = cloneMeshData(obj.mesh);
            const res = startExtrudeSession(
              obj.id,
              obj.mesh,
              p.selectionMode,
              p.selectedVerts,
              p.selectedEdges,
              p.selectedFaces,
              0
            );
            if (!res) return;

            const startObjRot = getObjectRotation(obj);
            const startObjScl = getObjectScale(obj);
            const startPivotMat = buildObjectPivotMatrix(objOrigin, startObjRot, startObjScl);
            const startPivotMatInv = startPivotMat.clone().invert();
            let enx = 0;
            let eny = 0;
            let enz = 0;
            let enCount = 0;
            for (const vid of res.session.extrudedVertIds) {
              const n = res.session.vertNormals[vid];
              if (!n) continue;
              enx += n[0];
              eny += n[1];
              enz += n[2];
              enCount += 1;
            }
            const extrudeFaceNormal: Vec3 =
              enCount > 0 ? [enx / enCount, eny / enCount, enz / enCount] : [0, 1, 0];
            _vec3A
              .set(
                res.session.center[0],
                res.session.center[1],
                res.session.center[2]
              )
              .applyMatrix4(startPivotMat);
            const extrudeStartCenter: Vec3 = [_vec3A.x, _vec3A.y, _vec3A.z];

            anchor.updateMatrixWorld();
            runtime.dragState = {
              dragging: true,
              kind: 'mesh',
              isExtrude: true,
              isObjectTransform: false,
              moved: false,
              objectId: obj.id,
              beforeDragMesh,
              startMesh: res.mesh,
              beforeOrigin: objOrigin,
              latestOrigin: null,
              affectedVerts: res.session.extrudedVertIds,
              proportionalWeights: undefined,
              startAnchorMatInv: anchor.matrixWorld.clone().invert(),
              startAnchorPos: anchor.position.clone(),
              latestMesh: null,
              reflectSign,
              mirrorOffsets,
              beforeMirror: null,
              shrinkwrapSurface,
              shrinkwrapOffset,
              startMirrorOffset: [0, 0, 0],
              latestMirrorOffset: null,
              startObjPivotMat: startPivotMat,
              startObjPivotMatInv: startPivotMatInv,
              extrudeStartCenter,
              extrudeFaceNormal,
              pendingSelection: {
                verts: res.nextSelectedVerts,
                edges: res.nextSelectedEdges,
                faces: res.nextSelectedFaces,
              },
              beforeArmature: null,
              latestArmature: null,
              rigBoneId: null,
              rigIkId: null,
              rigEditMode: 'pose',
              rigTransformMode: 'translate',
              rigBoneStarts: undefined,
                  rigIkStarts: undefined,
              rigPrimaryStartHead: undefined,
              rigPrimaryStartTail: undefined,
              startPrePoseWorldQuatInv: new THREE.Quaternion(),
              startBonePosePos: [0, 0, 0],
              startAnchorQuatInv: undefined,
              startMirrorConfig: null,
              latestMirrorConfig: null,
              startMirrorQuat: undefined,
              startMirrorScale: undefined,
              descendantStarts: undefined,
              latestChildUpdates: undefined,
              isEmptyTransform: false,
              beforeEmptyRotation: undefined,
              latestEmptyRotation: undefined,
              beforeEmptyScale: undefined,
              latestEmptyScale: undefined,
latestObjectDeltaQuat: undefined,
latestObjectDeltaScale: undefined,
beforeObjRotation: undefined,
beforeObjScale: undefined,
latestObjRotation: undefined,
latestObjScale: undefined,
              pieStartAngleDeg: undefined,
              pieLatestAngleDeg: undefined,
              pieAxis: undefined,
            };
          } else {
            const isEmptyTarget = isEmptyObject(obj) && isObjectTransform;
            const affected = isEmptyTarget
              ? []
              : getSelectedVertexIds(
                  obj.mesh,
                  p.selectionMode,
                  p.selectedVerts,
                  p.selectedEdges,
                  p.selectedFaces
                );
            if (!isEmptyTarget && affected.length === 0) return;

            const descendantStarts = isObjectTransform
              ? (() => {
                  const idSet = new Set(getDescendantObjectIds(p.objects, obj.id));
                  if (p.selectionMode === 'object' && p.selectedGroupId) {
                    for (const member of p.objects) {
                      if (member.groupId === p.selectedGroupId && member.id !== obj.id) {
                        idSet.add(member.id);
                      }
                    }
                  } else if (
                    p.selectionMode === 'object' &&
                    p.selectedObjectIds &&
                    p.selectedObjectIds.length > 1
                  ) {
                    for (const selId of p.selectedObjectIds) {
                      if (selId !== obj.id) {
                        idSet.add(selId);
                      }
                    }
                  }
                  return Array.from(idSet)
                    .map((descId) => p.objects.find((o) => o.id === descId))
                    .filter((o): o is SceneObject => Boolean(o))
                    .map((desc) => ({
                      id: desc.id,
                      startMesh: cloneMeshData(desc.mesh),
                      startOrigin: [...getObjectOrigin(desc)] as Vec3,
                      startRotation: getObjectRotation(desc),
                      startScale: getObjectScale(desc),
                      startMirror: { ...desc.mirror },
                    }));
                })()
              : [];

            anchor.updateMatrixWorld();
            const snap = cloneMeshData(obj.mesh);
            const mq = getMirrorLocalRotation(obj.mirror);
            const ms = getMirrorLocalScale(obj.mirror);
            const liveBinding = isObjectTransform && !isEmptyTarget
              ? runtime.animatedObjectBindings.get(obj.id)
              : undefined;
            const startObjRot = liveBinding?.previewRotation
              ? ([...liveBinding.previewRotation] as Vec3)
              : getObjectRotation(obj);
            const startObjScl = liveBinding?.previewScale
              ? ([...liveBinding.previewScale] as Vec3)
              : getObjectScale(obj);
            const startPivotMat = buildObjectPivotMatrix(objOrigin, startObjRot, startObjScl);
            const startPivotMatInv = startPivotMat.clone().invert();
            runtime.dragState = {
              dragging: true,
              kind: 'mesh',
              isExtrude: false,
              isObjectTransform,
              isEmptyTransform: isEmptyTarget,
              beforeEmptyRotation: isEmptyTarget ? ([...(obj.emptyRotation ?? [0, 0, 0])] as Vec3) : undefined,
              latestEmptyRotation: undefined,
              beforeEmptyScale: isEmptyTarget ? ([...(obj.emptyScale ?? [1, 1, 1])] as Vec3) : undefined,
              latestEmptyScale: undefined,
              latestObjectDeltaQuat: undefined,
              latestObjectDeltaScale: undefined,
              beforeObjRotation: startObjRot,
              beforeObjScale: startObjScl,
              latestObjRotation: startObjRot,
              latestObjScale: startObjScl,
              startObjPivotMat: startPivotMat,
              startObjPivotMatInv: startPivotMatInv,
              moved: false,
              objectId: obj.id,
              beforeDragMesh: snap,
              startMesh: cloneMeshData(snap),
              beforeOrigin: [...objOrigin] as Vec3,
              latestOrigin: null,
              affectedVerts: affected,
              proportionalWeights: !isObjectTransform && p.proportionalEditing.enabled
                ? (() => {
                    const camDir = new THREE.Vector3();
                    activeCamera.getWorldDirection(camDir);
                    return computeProportionalWeights(
                      obj.mesh,
                      affected,
                      p.proportionalEditing,
                      [camDir.x, camDir.y, camDir.z]
                    );
                  })()
                : undefined,
              startAnchorMatInv: anchor.matrixWorld.clone().invert(),
              startAnchorPos: anchor.position.clone(),
              startAnchorQuatInv: anchor.quaternion.clone().invert(),
              startMirrorConfig: isObjectTransform ? { ...obj.mirror } : null,
              latestMirrorConfig: null,
              startMirrorQuat: new THREE.Quaternion(mq[0], mq[1], mq[2], mq[3]),
              startMirrorScale: [...ms] as Vec3,
              latestMesh: null,
              reflectSign,
              mirrorOffsets,
              beforeMirror: null,
              shrinkwrapSurface,
              shrinkwrapOffset,
              startMirrorOffset: [0, 0, 0],
              latestMirrorOffset: null,
              pendingSelection: null,
              beforeArmature: null,
              latestArmature: null,
              rigBoneId: null,
              rigIkId: null,
              rigEditMode: 'pose',
              rigTransformMode: 'translate',
              rigBoneStarts: undefined,
                  rigIkStarts: undefined,
              rigPrimaryStartHead: undefined,
              rigPrimaryStartTail: undefined,
              startPrePoseWorldQuatInv: new THREE.Quaternion(),
              startBonePosePos: [0, 0, 0],
              descendantStarts,
              latestChildUpdates: undefined,
              extrudeStartCenter: undefined,
              extrudeFaceNormal: undefined,
              pieStartAngleDeg: undefined,
              pieLatestAngleDeg: undefined,
              pieAxis: undefined,
            };
          }
        } else {
          if (transformPointDrag) {
            if (transformPointDrag.moved) {
              p.onCommitObjectOrigin?.(
                transformPointDrag.objectId,
                transformPointDrag.latestOrigin
              );
            }
            transformPointDrag = null;
            runtime.dragState.dragging = false;
            runtime.dragState.moved = false;
            runtime.dragState.objectId = null;
            requestRender();
            return;
          }
          const ds = runtime.dragState;
          if (ds.dragging && ds.objectId) {
            if (ds.kind === 'bone' || ds.kind === 'armature' || ds.kind === 'ikTarget' || ds.kind === 'ikPole') {
              if (ds.moved && ds.beforeArmature && ds.latestArmature) {
                p.onCommitArmatureChange(ds.beforeArmature, ds.latestArmature);
                if (ds.kind === 'bone' && ds.isExtrude && ds.rigBoneId) {
                  p.onSelectRig({
                    kind: 'bone',
                    armatureId: ds.latestArmature.id,
                    boneId: ds.rigBoneId,
                  });
                }
              } else if (ds.kind === 'bone' && ds.isExtrude && ds.beforeArmature) {
                runtime.applyLiveArmaturePreview(ds.beforeArmature);
              }
            } else if (ds.kind === 'pie') {
              if (ds.moved && pieDrag) {
                p.onCommitPieRotate?.(pieDrag.latestAxisMode, pieDrag.latestSignedAngleDeg);
              }
              pieDrag = null;
            } else if (ds.kind === 'mirrorPlane') {
              if (ds.moved && ds.beforeMirror && ds.latestMirrorOffset) {
                p.onCommitMirrorOffset(
                  ds.objectId,
                  ds.beforeMirror,
                  ds.latestMirrorOffset
                );
              }
            } else if (ds.isExtrude) {
              if (ds.moved && ds.beforeDragMesh && ds.latestMesh) {
                if (ds.pendingSelection) {
                  p.onUpdateSelection(
                    ds.pendingSelection.verts,
                    ds.pendingSelection.edges,
                    ds.pendingSelection.faces
                  );
                }
                p.onCommitMeshTransform(
                  ds.objectId,
                  ds.beforeDragMesh,
                  ds.latestMesh,
                  ds.beforeOrigin ?? undefined,
                  ds.latestOrigin ?? undefined
                );
              } else if (ds.beforeDragMesh) {
                p.onLiveMeshChange(
                  ds.objectId,
                  ds.beforeDragMesh,
                  ds.beforeOrigin ?? undefined
                );
              }
            } else if (ds.beforeDragMesh && ds.latestMesh && ds.moved) {
              p.onCommitMeshTransform(
                ds.objectId,
                ds.beforeDragMesh,
                ds.latestMesh,
                ds.beforeOrigin ?? undefined,
                ds.latestOrigin ?? undefined,
                ds.latestChildUpdates,
                ds.latestMirrorConfig ?? undefined,
                ds.isEmptyTransform
                  ? {
                      rotation: ds.latestEmptyRotation,
                      scale: ds.latestEmptyScale,
                    }
                  : undefined,
                ds.isObjectTransform && !ds.isEmptyTransform
                  ? {
                      rotation: ds.latestObjRotation,
                      scale: ds.latestObjScale,
                      rotationQuat: ds.latestObjectDeltaQuat,
                      deltaScale: ds.latestObjectDeltaScale,
                      didRotate: Boolean(
                        ds.latestObjectDeltaQuat &&
                          (Math.abs(ds.latestObjectDeltaQuat[0]) > 1e-4 ||
                            Math.abs(ds.latestObjectDeltaQuat[1]) > 1e-4 ||
                            Math.abs(ds.latestObjectDeltaQuat[2]) > 1e-4)
                      ),
                      didScale: Boolean(
                        ds.latestObjectDeltaScale &&
                          (Math.abs(ds.latestObjectDeltaScale[0] - 1) > 1e-4 ||
                            Math.abs(ds.latestObjectDeltaScale[1] - 1) > 1e-4 ||
                            Math.abs(ds.latestObjectDeltaScale[2] - 1) > 1e-4)
                      ),
                      didTranslate: Boolean(
                        ds.beforeOrigin &&
                          ds.latestOrigin &&
                          (Math.abs(ds.latestOrigin[0] - ds.beforeOrigin[0]) > 1e-4 ||
                            Math.abs(ds.latestOrigin[1] - ds.beforeOrigin[1]) > 1e-4 ||
                            Math.abs(ds.latestOrigin[2] - ds.beforeOrigin[2]) > 1e-4)
                      ),
                    }
                  : undefined
              );
            }
          }
          runtime.dragState.dragging = false;
          runtime.dragState.kind = 'mesh';
          runtime.dragState.isExtrude = false;
          runtime.dragState.isObjectTransform = false;
          runtime.dragState.isEmptyTransform = false;
          runtime.dragState.beforeEmptyRotation = undefined;
          runtime.dragState.latestEmptyRotation = undefined;
          runtime.dragState.beforeEmptyScale = undefined;
          runtime.dragState.latestEmptyScale = undefined;
          runtime.dragState.latestObjectDeltaQuat = undefined;
          runtime.dragState.latestObjectDeltaScale = undefined;
          runtime.dragState.beforeObjRotation = undefined;
          runtime.dragState.beforeObjScale = undefined;
          runtime.dragState.latestObjRotation = undefined;
          runtime.dragState.latestObjScale = undefined;
          runtime.dragState.startObjPivotMat = undefined;
          runtime.dragState.startObjPivotMatInv = undefined;
          runtime.dragState.moved = false;
          runtime.dragState.beforeDragMesh = null;
          runtime.dragState.startMesh = null;
          runtime.dragState.descendantStarts = undefined;
          runtime.dragState.latestChildUpdates = undefined;
          runtime.dragState.startMirrorConfig = null;
          runtime.dragState.latestMirrorConfig = null;
          runtime.dragState.beforeOrigin = null;
          runtime.dragState.latestOrigin = null;
          runtime.dragState.latestMesh = null;
          runtime.dragState.beforeMirror = null;
          runtime.dragState.shrinkwrapSurface = null;
          runtime.dragState.shrinkwrapOffset = 0;
          runtime.dragState.proportionalWeights = undefined;
          runtime.dragState.latestMirrorOffset = null;
          runtime.dragState.pendingSelection = null;
          runtime.dragState.beforeArmature = null;
          runtime.dragState.latestArmature = null;
          runtime.dragState.rigIkStarts = undefined;
          runtime.dragState.rigBoneId = null;
          runtime.dragState.rigIkId = null;
          hideSnapOverlays();
        }
        requestRender();
      });

      transform.addEventListener('objectChange', () => {
        if (transformPointDrag) {
          const nextOrigin: Vec3 = [
            Number(anchor.position.x.toFixed(3)),
            Number(anchor.position.y.toFixed(3)),
            Number(anchor.position.z.toFixed(3)),
          ];
          if (
            Math.hypot(
              nextOrigin[0] - transformPointDrag.startOrigin[0],
              nextOrigin[1] - transformPointDrag.startOrigin[1],
              nextOrigin[2] - transformPointDrag.startOrigin[2]
            ) > 0.001
          ) {
            transformPointDrag.moved = true;
            runtime.dragState.moved = true;
          }
          transformPointDrag.latestOrigin = nextOrigin;
          propsRef.current.onLiveObjectOrigin?.(transformPointDrag.objectId, nextOrigin);
          requestRender();
          return;
        }
        const ds = runtime.dragState;
        if (!ds.dragging || !ds.objectId) return;

        if (ds.kind === 'pie' && pieDrag) {
          const activeAxisMode: 'x' | 'y' =
            transform.axis === 'Y'
              ? 'y'
              : transform.axis === 'X'
              ? 'x'
              : pieDrag.latestAxisMode;
          const axisVec =
            activeAxisMode === 'y' ? pieDrag.faceBitangent : pieDrag.faceTangent;
          const deltaQ = anchor.quaternion.clone().multiply(pieDrag.startAnchorQuatInv);
          const sinHalf =
            deltaQ.x * axisVec[0] + deltaQ.y * axisVec[1] + deltaQ.z * axisVec[2];
          let deltaRad = 2 * Math.atan2(sinHalf, deltaQ.w);
          if (deltaRad > Math.PI) deltaRad -= Math.PI * 2;
          if (deltaRad < -Math.PI) deltaRad += Math.PI * 2;
          const baseDeg =
            activeAxisMode === pieDrag.startAxisMode ? pieDrag.startSignedAngleDeg : 0;
          const nextSignedDeg = Math.max(
            -180,
            Math.min(180, Math.round(baseDeg + (deltaRad * 180) / Math.PI))
          );
          if (
            nextSignedDeg !== pieDrag.latestSignedAngleDeg ||
            activeAxisMode !== pieDrag.latestAxisMode
          ) {
            pieDrag.latestSignedAngleDeg = nextSignedDeg;
            pieDrag.latestAxisMode = activeAxisMode;
            ds.moved = true;
            propsRef.current.onLivePieRotate?.(activeAxisMode, nextSignedDeg);
          }
          return;
        }

        if (ds.kind === 'armature' && ds.beforeArmature) {
          const nextArm = cloneArmatureData(ds.beforeArmature);
          const boneStarts = ds.rigBoneStarts ?? [];
          const boneStartMap = new Map(boneStarts.map((s) => [s.id, s]));
          const ikStarts = ds.rigIkStarts ?? [];
          const ikStartMap = new Map(ikStarts.map((s) => [s.id, s]));
          const pivot = ds.startAnchorPos;

          if (ds.rigTransformMode === 'translate') {
            const dx = anchor.position.x - pivot.x;
            const dy = anchor.position.y - pivot.y;
            const dz = anchor.position.z - pivot.z;
            for (const b of nextArm.bones) {
              const s = boneStartMap.get(b.id);
              if (!s) continue;
              b.head = [s.head[0] + dx, s.head[1] + dy, s.head[2] + dz];
              b.tail = [s.tail[0] + dx, s.tail[1] + dy, s.tail[2] + dz];
            }
            for (const ik of nextArm.ikChains) {
              const s = ikStartMap.get(ik.id);
              if (!s) continue;
              ik.targetPos = [s.targetPos[0] + dx, s.targetPos[1] + dy, s.targetPos[2] + dz];
              if (s.polePos) {
                ik.polePos = [s.polePos[0] + dx, s.polePos[1] + dy, s.polePos[2] + dz];
              }
            }
            ds.moved = Math.hypot(dx, dy, dz) > 0.0005 || ds.moved;
          } else if (ds.rigTransformMode === 'rotate') {
            const qInv = ds.startAnchorQuatInv ?? new THREE.Quaternion();
            const deltaQ = anchor.quaternion.clone().multiply(qInv);
            for (const b of nextArm.bones) {
              const s = boneStartMap.get(b.id);
              if (!s) continue;
              _vec3A.set(s.head[0] - pivot.x, s.head[1] - pivot.y, s.head[2] - pivot.z).applyQuaternion(deltaQ);
              _vec3B.set(s.tail[0] - pivot.x, s.tail[1] - pivot.y, s.tail[2] - pivot.z).applyQuaternion(deltaQ);
              b.head = [pivot.x + _vec3A.x, pivot.y + _vec3A.y, pivot.z + _vec3A.z];
              b.tail = [pivot.x + _vec3B.x, pivot.y + _vec3B.y, pivot.z + _vec3B.z];
            }
            for (const ik of nextArm.ikChains) {
              const s = ikStartMap.get(ik.id);
              if (!s) continue;
              _vec3A.set(s.targetPos[0] - pivot.x, s.targetPos[1] - pivot.y, s.targetPos[2] - pivot.z).applyQuaternion(deltaQ);
              ik.targetPos = [pivot.x + _vec3A.x, pivot.y + _vec3A.y, pivot.z + _vec3A.z];
              if (s.polePos) {
                _vec3B.set(s.polePos[0] - pivot.x, s.polePos[1] - pivot.y, s.polePos[2] - pivot.z).applyQuaternion(deltaQ);
                ik.polePos = [pivot.x + _vec3B.x, pivot.y + _vec3B.y, pivot.z + _vec3B.z];
              }
            }
            ds.moved = true;
          } else if (ds.rigTransformMode === 'scale') {
            const sx = Math.max(0.05, Math.abs(anchor.scale.x || 1));
            const sy = Math.max(0.05, Math.abs(anchor.scale.y || 1));
            const sz = Math.max(0.05, Math.abs(anchor.scale.z || 1));
            for (const b of nextArm.bones) {
              const s = boneStartMap.get(b.id);
              if (!s) continue;
              b.head = [
                pivot.x + (s.head[0] - pivot.x) * sx,
                pivot.y + (s.head[1] - pivot.y) * sy,
                pivot.z + (s.head[2] - pivot.z) * sz,
              ];
              b.tail = [
                pivot.x + (s.tail[0] - pivot.x) * sx,
                pivot.y + (s.tail[1] - pivot.y) * sy,
                pivot.z + (s.tail[2] - pivot.z) * sz,
              ];
            }
            for (const ik of nextArm.ikChains) {
              const s = ikStartMap.get(ik.id);
              if (!s) continue;
              ik.targetPos = [
                pivot.x + (s.targetPos[0] - pivot.x) * sx,
                pivot.y + (s.targetPos[1] - pivot.y) * sy,
                pivot.z + (s.targetPos[2] - pivot.z) * sz,
              ];
              if (s.polePos) {
                ik.polePos = [
                  pivot.x + (s.polePos[0] - pivot.x) * sx,
                  pivot.y + (s.polePos[1] - pivot.y) * sy,
                  pivot.z + (s.polePos[2] - pivot.z) * sz,
                ];
              }
            }
            ds.moved = Math.hypot(sx - 1, sy - 1, sz - 1) > 0.001 || ds.moved;
          }

          ds.latestArmature = nextArm;
          runtime.applyLiveArmaturePreview(nextArm);
          return;
        }

        if (ds.kind === 'bone' && ds.beforeArmature && ds.rigBoneId) {
          if (ds.rigEditMode === 'edit') {
            if (ds.isExtrude && ds.latestArmature) {
              const nextArm = cloneArmatureData(ds.latestArmature);
              const newBone = nextArm.bones.find((b) => b.id === ds.rigBoneId);
              if (newBone) {
                const dist = Math.hypot(
                  anchor.position.x - newBone.head[0],
                  anchor.position.y - newBone.head[1],
                  anchor.position.z - newBone.head[2]
                );
                if (dist > 0.02) {
                  newBone.tail = [
                    Number(anchor.position.x.toFixed(4)),
                    Number(anchor.position.y.toFixed(4)),
                    Number(anchor.position.z.toFixed(4)),
                  ];
                  ds.moved = true;
                  ds.latestArmature = nextArm;
                  runtime.applyLiveArmaturePreview(nextArm);
                }
              }
              return;
            }

            const nextArm = cloneArmatureData(ds.beforeArmature);
            const starts = ds.rigBoneStarts ?? [];
            const startMap = new Map(starts.map((s) => [s.id, s]));

            if (ds.rigTransformMode === 'translate') {
              const dx = anchor.position.x - ds.startAnchorPos.x;
              const dy = anchor.position.y - ds.startAnchorPos.y;
              const dz = anchor.position.z - ds.startAnchorPos.z;
              for (const b of nextArm.bones) {
                const s = startMap.get(b.id);
                if (!s) continue;
                b.head = [s.head[0] + dx, s.head[1] + dy, s.head[2] + dz];
                b.tail = [s.tail[0] + dx, s.tail[1] + dy, s.tail[2] + dz];
              }
              ds.moved = Math.hypot(dx, dy, dz) > 0.0005 || ds.moved;
            } else if (ds.rigTransformMode === 'rotate') {
              const qInv = ds.startAnchorQuatInv ?? new THREE.Quaternion();
              const deltaQ = anchor.quaternion.clone().multiply(qInv);
              const pivot = ds.startAnchorPos;
              for (const b of nextArm.bones) {
                const s = startMap.get(b.id);
                if (!s) continue;
                _vec3A
                  .set(s.head[0] - pivot.x, s.head[1] - pivot.y, s.head[2] - pivot.z)
                  .applyQuaternion(deltaQ);
                _vec3B
                  .set(s.tail[0] - pivot.x, s.tail[1] - pivot.y, s.tail[2] - pivot.z)
                  .applyQuaternion(deltaQ);
                b.head = [pivot.x + _vec3A.x, pivot.y + _vec3A.y, pivot.z + _vec3A.z];
                b.tail = [pivot.x + _vec3B.x, pivot.y + _vec3B.y, pivot.z + _vec3B.z];
              }
              ds.moved = true;
            } else if (ds.rigTransformMode === 'scale' && ds.rigPrimaryStartHead && ds.rigPrimaryStartTail) {
              const rawScale =
                Math.abs(anchor.scale.y - 1) > 0.001
                  ? anchor.scale.y
                  : (anchor.scale.x + anchor.scale.y + anchor.scale.z) / 3;
              const factor = Math.max(0.05, rawScale);
              const hx = ds.rigPrimaryStartHead[0];
              const hy = ds.rigPrimaryStartHead[1];
              const hz = ds.rigPrimaryStartHead[2];
              const vx = ds.rigPrimaryStartTail[0] - hx;
              const vy = ds.rigPrimaryStartTail[1] - hy;
              const vz = ds.rigPrimaryStartTail[2] - hz;
              const newTx = hx + vx * factor;
              const newTy = hy + vy * factor;
              const newTz = hz + vz * factor;
              const shiftX = newTx - ds.rigPrimaryStartTail[0];
              const shiftY = newTy - ds.rigPrimaryStartTail[1];
              const shiftZ = newTz - ds.rigPrimaryStartTail[2];
              for (const b of nextArm.bones) {
                const s = startMap.get(b.id);
                if (!s) continue;
                if (b.id === ds.rigBoneId) {
                  b.tail = [newTx, newTy, newTz];
                } else {
                  b.head = [s.head[0] + shiftX, s.head[1] + shiftY, s.head[2] + shiftZ];
                  b.tail = [s.tail[0] + shiftX, s.tail[1] + shiftY, s.tail[2] + shiftZ];
                }
              }
              ds.moved = Math.abs(factor - 1) > 0.001 || ds.moved;
            }

            ds.latestArmature = nextArm;
            runtime.applyLiveArmaturePreview(nextArm);
            return;
          }

          const nextArm = cloneArmatureData(ds.beforeArmature);
          const bone = nextArm.bones.find((b) => b.id === ds.rigBoneId);
          if (bone) {
            const qInv = ds.startPrePoseWorldQuatInv ?? new THREE.Quaternion();
            const newLocalQuat = qInv.clone().multiply(anchor.quaternion);
            const euler = new THREE.Euler().setFromQuaternion(newLocalQuat, 'XYZ');
            bone.poseRotation = [euler.x, euler.y, euler.z];

            const deltaWorld = anchor.position.clone().sub(ds.startAnchorPos);
            if (!bone.parentId && deltaWorld.lengthSq() > 1e-8) {
              const localDelta = deltaWorld.applyQuaternion(qInv);
              const basePos = ds.startBonePosePos ?? [0, 0, 0];
              bone.posePosition = [
                basePos[0] + localDelta.x,
                basePos[1] + localDelta.y,
                basePos[2] + localDelta.z,
              ];
            }
            ds.moved = true;
            ds.latestArmature = nextArm;
            runtime.applyLiveArmaturePreview(nextArm);
          }
          return;
        }

        if ((ds.kind === 'ikTarget' || ds.kind === 'ikPole') && ds.beforeArmature && ds.rigIkId) {
          const nextArm = cloneArmatureData(ds.beforeArmature);
          const ik = nextArm.ikChains.find((c) => c.id === ds.rigIkId);
          if (ik) {
            const pos: Vec3 = [
              Number(anchor.position.x.toFixed(4)),
              Number(anchor.position.y.toFixed(4)),
              Number(anchor.position.z.toFixed(4)),
            ];
            if (ds.kind === 'ikTarget') ik.targetPos = pos;
            else ik.polePos = pos;
            ds.moved = true;
            ds.latestArmature = nextArm;
            runtime.applyLiveArmaturePreview(nextArm);
          }
          return;
        }

        if (ds.kind === 'mirrorPlane') {
          const dx = anchor.position.x - ds.startAnchorPos.x;
          const dy = anchor.position.y - ds.startAnchorPos.y;
          const dz = anchor.position.z - ds.startAnchorPos.z;
          if (!ds.moved && Math.hypot(dx, dy, dz) > 0.001) {
            ds.moved = true;
          }
          const localDelta = ds.beforeMirror
            ? worldDeltaToMirrorLocalDelta([dx, dy, dz], ds.beforeMirror)
            : ([dx, dy, dz] as Vec3);
          const nextOff: [number, number, number] = [
            Number((ds.startMirrorOffset[0] + localDelta[0]).toFixed(3)),
            Number((ds.startMirrorOffset[1] + localDelta[1]).toFixed(3)),
            Number((ds.startMirrorOffset[2] + localDelta[2]).toFixed(3)),
          ];
          ds.latestMirrorOffset = nextOff;
          propsRef.current.onLiveMirrorOffset(ds.objectId, nextOff);
          requestRender();
          return;
        }

        if (!ds.startMesh) return;
        anchor.updateMatrixWorld();

        // --- Professional 3D Viewport Snap System (non-mutating matrix override to prevent gizmo jitter) ---
        const snapCfg = propsRef.current.snapSettings;
        const activeToolMode = propsRef.current.transformMode;
        const activeSnapAxis =
          (normalGizmoUsesCursor ? cursorGizmoLockedAxis ?? transform.axis : transform.axis) ?? null;
        const effectivePos = _vec3B.copy(anchor.position);
        const effectiveQuat = _quatA.copy(anchor.quaternion);
        const effectiveScale = _vec3C.copy(anchor.scale);
        let snapMatrixOverridden = false;
        let snapBadgeShown = false;

        if (snapCfg?.enabled && !ds.isExtrude) {
          const isMoveOp = activeToolMode === 'translate' || activeToolMode === 'select';
          const isRotOp = activeToolMode === 'rotate';
          const isScaleOp = activeToolMode === 'scale';
          const rect = container.getBoundingClientRect();

          if (isMoveOp && snapCfg.affectMove) {
            const startArr: Vec3 = [ds.startAnchorPos.x, ds.startAnchorPos.y, ds.startAnchorPos.z];
            const curArr: Vec3 = [anchor.position.x, anchor.position.y, anchor.position.z];

            if (snapCfg.target === 'increment') {
              const snapped = computeSnappedPositionIncrement(
                startArr,
                curArr,
                snapCfg.incrementStep,
                activeSnapAxis,
                snapCfg.absoluteGridSnap
              );
              effectivePos.set(snapped[0], snapped[1], snapped[2]);
              snapMatrixOverridden = true;
              activeCamera.updateMatrixWorld();
              _mat4C.multiplyMatrices(activeCamera.projectionMatrix, activeCamera.matrixWorldInverse);
              const sp = projectWorldToScreen(snapped, _mat4C.elements, rect.width, rect.height);
              if (sp.visible) {
                snapTargetMarker.style.display = 'none';
                snapGuideLine.style.display = 'none';
                snapHudBadge.style.display = 'block';
                snapHudBadge.style.left = `${sp.x}px`;
                snapHudBadge.style.top = `${sp.y - 12}px`;
                snapHudBadge.textContent = snapCfg.absoluteGridSnap
                  ? `GRID ${snapped[0].toFixed(2)}, ${snapped[1].toFixed(2)}, ${snapped[2].toFixed(2)}`
                  : `STEP ${(snapped[0] - startArr[0]).toFixed(2)}, ${(snapped[1] - startArr[1]).toFixed(2)}, ${(snapped[2] - startArr[2]).toFixed(2)}`;
                snapBadgeShown = true;
              }
            } else {
              activeCamera.updateMatrixWorld();
              _mat4C.multiplyMatrices(activeCamera.projectionMatrix, activeCamera.matrixWorldInverse);
              const pivotScreen = projectWorldToScreen(curArr, _mat4C.elements, rect.width, rect.height);
              const qx = lastSnapPointerClient ? lastSnapPointerClient.x - rect.left : pivotScreen.x;
              const qy = lastSnapPointerClient ? lastSnapPointerClient.y - rect.top : pivotScreen.y;

              const excludeActiveVertIds =
                !ds.isObjectTransform && ds.affectedVerts.length > 0
                  ? new Set(ds.affectedVerts)
                  : undefined;
              const excludeObjectIds = ds.isObjectTransform
                ? new Set([
                    ds.objectId,
                    ...(ds.descendantStarts ? ds.descendantStarts.map((d) => d.id) : []),
                  ])
                : undefined;

              const hit = findBestGeometrySnapTarget(propsRef.current.objects, {
                target: snapCfg.target,
                queryScreenX: qx,
                queryScreenY: qy,
                viewProjElements: _mat4C.elements,
                width: rect.width,
                height: rect.height,
                radiusPx: snapCfg.radiusPx,
                activeObjectId: ds.objectId,
                excludeActiveVertIds,
                includeSelf: !ds.isObjectTransform && snapCfg.includeSelf,
                excludeObjectIds,
              });

              if (hit) {
                const lockedTarget = applyAxisLockedSnapPoint(curArr, hit.point, activeSnapAxis);
                effectivePos.set(lockedTarget[0], lockedTarget[1], lockedTarget[2]);
                snapMatrixOverridden = true;

                // Show crisp target glyph + guide line + compact badge
                const targetColor =
                  hit.kind === 'vertex'
                    ? '#fbbf24'
                    : hit.kind === 'edgeMid'
                    ? '#22d3ee'
                    : hit.kind === 'edge'
                    ? '#38bdf8'
                    : '#34d399';
                snapTargetMarker.style.display = 'block';
                snapTargetMarker.style.left = `${hit.screenX}px`;
                snapTargetMarker.style.top = `${hit.screenY}px`;
                snapTargetMarker.style.borderColor = targetColor;
                snapTargetMarker.style.background =
                  hit.kind === 'vertex'
                    ? 'rgba(251,191,36,0.22)'
                    : hit.kind === 'edgeMid'
                    ? 'rgba(34,211,238,0.22)'
                    : hit.kind === 'edge'
                    ? 'rgba(56,189,248,0.22)'
                    : 'rgba(52,211,153,0.22)';
                snapTargetMarker.style.borderRadius =
                  hit.kind === 'vertex' ? '9999px' : hit.kind === 'face' ? '2px' : '3px';
                snapTargetMarker.style.transform =
                  hit.kind === 'edgeMid'
                    ? 'translate(-50%,-50%) rotate(45deg)'
                    : 'translate(-50%,-50%)';

                if (pivotScreen.visible) {
                  const dxPx = hit.screenX - pivotScreen.x;
                  const dyPx = hit.screenY - pivotScreen.y;
                  const lenPx = Math.hypot(dxPx, dyPx);
                  if (lenPx > 6) {
                    const ang = (Math.atan2(dyPx, dxPx) * 180) / Math.PI;
                    snapGuideLine.style.display = 'block';
                    snapGuideLine.style.left = `${pivotScreen.x}px`;
                    snapGuideLine.style.top = `${pivotScreen.y}px`;
                    snapGuideLine.style.width = `${lenPx}px`;
                    snapGuideLine.style.borderTopColor = targetColor;
                    snapGuideLine.style.transform = `rotate(${ang}deg)`;
                  } else {
                    snapGuideLine.style.display = 'none';
                  }
                } else {
                  snapGuideLine.style.display = 'none';
                }

                snapHudBadge.style.display = 'block';
                snapHudBadge.style.left = `${hit.screenX}px`;
                snapHudBadge.style.top = `${hit.screenY - 12}px`;
                snapHudBadge.style.borderColor = targetColor;
                snapHudBadge.textContent =
                  hit.kind === 'vertex'
                    ? 'SNAP VERTEX'
                    : hit.kind === 'edgeMid'
                    ? 'SNAP MIDPOINT'
                    : hit.kind === 'edge'
                    ? 'SNAP EDGE'
                    : 'SNAP FACE';
                snapBadgeShown = true;
              }
            }
          } else if (isRotOp && snapCfg.affectRotate && ds.startAnchorQuatInv) {
            _quatB.copy(ds.startAnchorQuatInv).invert();
            const startQ: QuatTuple = [_quatB.x, _quatB.y, _quatB.z, _quatB.w];
            const startQInv: QuatTuple = [
              ds.startAnchorQuatInv.x,
              ds.startAnchorQuatInv.y,
              ds.startAnchorQuatInv.z,
              ds.startAnchorQuatInv.w,
            ];
            const curQ: QuatTuple = [
              anchor.quaternion.x,
              anchor.quaternion.y,
              anchor.quaternion.z,
              anchor.quaternion.w,
            ];
            const snapped = quantizeDeltaRotation(startQ, startQInv, curQ, snapCfg.rotateStepDeg);
            effectiveQuat.set(snapped.quat[0], snapped.quat[1], snapped.quat[2], snapped.quat[3]);
            snapMatrixOverridden = true;
            activeCamera.updateMatrixWorld();
            _mat4C.multiplyMatrices(activeCamera.projectionMatrix, activeCamera.matrixWorldInverse);
            const sp = projectWorldToScreen(
              [anchor.position.x, anchor.position.y, anchor.position.z],
              _mat4C.elements,
              rect.width,
              rect.height
            );
            if (sp.visible) {
              snapTargetMarker.style.display = 'none';
              snapGuideLine.style.display = 'none';
              snapHudBadge.style.display = 'block';
              snapHudBadge.style.left = `${sp.x}px`;
              snapHudBadge.style.top = `${sp.y - 20}px`;
              snapHudBadge.style.borderColor = '#38bdf8';
              snapHudBadge.textContent = `ROT ${snapped.angleDeg > 0 ? '+' : ''}${snapped.angleDeg}°`;
              snapBadgeShown = true;
            }
          } else if (isScaleOp && snapCfg.affectScale) {
            const snapped = quantizeScaleVec(
              [anchor.scale.x, anchor.scale.y, anchor.scale.z],
              activeSnapAxis,
              snapCfg.scaleStep
            );
            effectiveScale.set(snapped[0], snapped[1], snapped[2]);
            snapMatrixOverridden = true;
            activeCamera.updateMatrixWorld();
            _mat4C.multiplyMatrices(activeCamera.projectionMatrix, activeCamera.matrixWorldInverse);
            const sp = projectWorldToScreen(
              [anchor.position.x, anchor.position.y, anchor.position.z],
              _mat4C.elements,
              rect.width,
              rect.height
            );
            if (sp.visible) {
              snapTargetMarker.style.display = 'none';
              snapGuideLine.style.display = 'none';
              snapHudBadge.style.display = 'block';
              snapHudBadge.style.left = `${sp.x}px`;
              snapHudBadge.style.top = `${sp.y - 20}px`;
              snapHudBadge.style.borderColor = '#38bdf8';
              snapHudBadge.textContent = `SCL ${snapped[0].toFixed(2)} × ${snapped[1].toFixed(2)} × ${snapped[2].toFixed(2)}`;
              snapBadgeShown = true;
            }
          }
        }
        if (!snapBadgeShown) hideSnapOverlays();

        if (snapMatrixOverridden) {
          _mat4C.compose(effectivePos, effectiveQuat, effectiveScale);
          _mat4A.copy(_mat4C).multiply(ds.startAnchorMatInv);
        } else {
          _mat4A.copy(anchor.matrixWorld).multiply(ds.startAnchorMatInv);
        }

        if (
          ds.reflectSign[0] === -1 ||
          ds.reflectSign[1] === -1 ||
          ds.reflectSign[2] === -1
        ) {
          const reflectObj = propsRef.current.objects.find((o) => o.id === ds.objectId);
          if (reflectObj) {
            buildReflectionMatrix(ds.reflectSign, reflectObj.mirror, getObjectOrigin(reflectObj), _mat4B);
            _mat4A.premultiply(_mat4B).multiply(_mat4B);
          }
        }

        if (
          !ds.moved &&
          (anchor.position.distanceTo(ds.startAnchorPos) > 0.002 ||
            effectivePos.distanceTo(ds.startAnchorPos) > 0.002 ||
            !ds.isExtrude)
        ) {
          ds.moved = true;
        }

        if (ds.isExtrude && ds.moved && ds.pendingSelection) {
          propsRef.current.onUpdateSelection(
            ds.pendingSelection.verts,
            ds.pendingSelection.edges,
            ds.pendingSelection.faces
          );
          ds.pendingSelection = null;
        }

        const curObj = propsRef.current.objects.find((o) => o.id === ds.objectId);
        const curOrigin = curObj ? getObjectOrigin(curObj) : ([0, 0, 0] as Vec3);

        // Compute Object Mode delta quaternion & scale FIRST (used for non-destructive transform)
        let nextMirrorConfig: MirrorConfig | undefined;
        let deltaQuatWorld: THREE.Quaternion | null = null;
        if (ds.isObjectTransform && ds.startAnchorQuatInv) {
          deltaQuatWorld = effectiveQuat.clone().multiply(ds.startAnchorQuatInv);
          ds.latestObjectDeltaQuat = [
            deltaQuatWorld.x,
            deltaQuatWorld.y,
            deltaQuatWorld.z,
            deltaQuatWorld.w,
          ];
          ds.latestObjectDeltaScale = [
            Math.max(0.01, Math.abs(effectiveScale.x || 1)),
            Math.max(0.01, Math.abs(effectiveScale.y || 1)),
            Math.max(0.01, Math.abs(effectiveScale.z || 1)),
          ];
          if (ds.beforeObjRotation) {
            ds.latestObjRotation = composeObjectRotation(
              ds.beforeObjRotation,
              ds.latestObjectDeltaQuat
            );
          }
          if (ds.beforeObjScale) {
            ds.latestObjScale = composeObjectScale(
              ds.beforeObjScale,
              ds.latestObjectDeltaScale
            );
          }
          if (ds.startMirrorConfig && ds.startMirrorQuat && ds.startMirrorScale) {
            const nextQuat = deltaQuatWorld.clone().multiply(ds.startMirrorQuat).normalize();
            const sx = Math.max(1e-4, ds.startMirrorScale[0] * Math.abs(effectiveScale.x || 1));
            const sy = Math.max(1e-4, ds.startMirrorScale[1] * Math.abs(effectiveScale.y || 1));
            const sz = Math.max(1e-4, ds.startMirrorScale[2] * Math.abs(effectiveScale.z || 1));
            nextMirrorConfig = {
              ...ds.startMirrorConfig,
              localRotation: [nextQuat.x, nextQuat.y, nextQuat.z, nextQuat.w],
              localScale: [sx, sy, sz],
            };
            ds.latestMirrorConfig = nextMirrorConfig;
          }
        }

        // Permanent non-destructive Object Mode path for mesh objects:
        // Move/Rotate/Scale update the GPU pivot matrix live at 60fps; local mesh vertices
        // are NEVER rotated or scaled (baked) in Object Mode whether Auto-Key is ON or OFF.
        if (ds.isObjectTransform && !ds.isEmptyTransform && ds.beforeOrigin) {
          _vec3A
            .set(ds.beforeOrigin[0], ds.beforeOrigin[1], ds.beforeOrigin[2])
            .applyMatrix4(_mat4A);
          const nextOrig: Vec3 = [_vec3A.x, _vec3A.y, _vec3A.z];
          ds.latestOrigin = nextOrig;
          const moveDelta: Vec3 = [
            nextOrig[0] - ds.beforeOrigin[0],
            nextOrig[1] - ds.beforeOrigin[1],
            nextOrig[2] - ds.beforeOrigin[2],
          ];
          const liveRot: Vec3 = ds.latestObjRotation ?? ds.beforeObjRotation ?? [0, 0, 0];
          const liveScale: Vec3 = ds.latestObjScale ?? ds.beforeObjScale ?? [1, 1, 1];
          const binding = runtime.animatedObjectBindings.get(ds.objectId);
          if (binding) {
            const liveMat = buildObjectPivotMatrix(
              ds.beforeOrigin,
              liveRot,
              liveScale,
              moveDelta
            );
            binding.solidMesh.matrixAutoUpdate = false;
            binding.solidMesh.matrix.copy(liveMat);
            binding.solidMesh.matrixWorldNeedsUpdate = true;
            if (binding.wireLines) {
              binding.wireLines.matrixAutoUpdate = false;
              binding.wireLines.matrix.copy(liveMat);
              binding.wireLines.matrixWorldNeedsUpdate = true;
            }
          }
          if (ds.descendantStarts && ds.descendantStarts.length > 0 && ds.latestObjectDeltaQuat && ds.latestObjectDeltaScale) {
            const dQuatArr = ds.latestObjectDeltaQuat;
            const dSclArr = ds.latestObjectDeltaScale;
            ds.latestChildUpdates = ds.descendantStarts.map((desc) => {
              _vec3A
                .set(desc.startOrigin[0], desc.startOrigin[1], desc.startOrigin[2])
                .applyMatrix4(_mat4A);
              const cOrig: Vec3 = [_vec3A.x, _vec3A.y, _vec3A.z];
              const cMove: Vec3 = [
                cOrig[0] - desc.startOrigin[0],
                cOrig[1] - desc.startOrigin[1],
                cOrig[2] - desc.startOrigin[2],
              ];
              const cRot = composeObjectRotation(desc.startRotation ?? [0, 0, 0], dQuatArr);
              const cScl = composeObjectScale(desc.startScale ?? [1, 1, 1], dSclArr);
              const cBinding = runtime.animatedObjectBindings.get(desc.id);
              if (cBinding) {
                const cMat = buildObjectPivotMatrix(desc.startOrigin, cRot, cScl, cMove);
                cBinding.solidMesh.matrixAutoUpdate = false;
                cBinding.solidMesh.matrix.copy(cMat);
                cBinding.solidMesh.matrixWorldNeedsUpdate = true;
                if (cBinding.wireLines) {
                  cBinding.wireLines.matrixAutoUpdate = false;
                  cBinding.wireLines.matrix.copy(cMat);
                  cBinding.wireLines.matrixWorldNeedsUpdate = true;
                }
              }
              let childMirror: MirrorConfig | undefined;
              if (desc.startMirror && deltaQuatWorld) {
                const cmq = getMirrorLocalRotation(desc.startMirror);
                const cms = getMirrorLocalScale(desc.startMirror);
                const nextChildQuat = deltaQuatWorld
                  .clone()
                  .multiply(new THREE.Quaternion(cmq[0], cmq[1], cmq[2], cmq[3]))
                  .normalize();
                childMirror = {
                  ...desc.startMirror,
                  localRotation: [nextChildQuat.x, nextChildQuat.y, nextChildQuat.z, nextChildQuat.w],
                  localScale: [
                    Math.max(1e-4, cms[0] * Math.abs(effectiveScale.x || 1)),
                    Math.max(1e-4, cms[1] * Math.abs(effectiveScale.y || 1)),
                    Math.max(1e-4, cms[2] * Math.abs(effectiveScale.z || 1)),
                  ],
                };
              }
              return {
                id: desc.id,
                mesh: desc.startMesh,
                origin: cOrig,
                rotation: cRot,
                scale: cScl,
                ...(childMirror ? { mirror: childMirror } : {}),
              };
            });
          }
          ds.latestMesh = ds.beforeDragMesh;
          requestRender();
          return;
        }

        // Edit Mode / Empty transform path: transform vertices in the object's local rest space
        // when the object has a permanent non-identity rotation or scale.
        let editLocalMat = _mat4A;
        if (!ds.isObjectTransform && ds.startObjPivotMat && ds.startObjPivotMatInv) {
          _mat4B.copy(ds.startObjPivotMatInv).multiply(_mat4A).multiply(ds.startObjPivotMat);
          editLocalMat = _mat4B;
        }

        const nextMesh = cloneMeshData(ds.startMesh);
        const vMap = getVertMap(nextMesh);
        const transformWeights = ds.proportionalWeights;
        const verticesToTransform = transformWeights
          ? Object.keys(transformWeights).map(Number)
          : ds.affectedVerts;
        for (const vid of verticesToTransform) {
          const v = vMap.get(vid);
          if (!v) continue;
          if (!ds.isObjectTransform && propsRef.current.hideVolume && propsRef.current.hideVolume.mode !== 'off') {
            _vec3B.set(v.pos[0], v.pos[1], v.pos[2]);
            if (ds.startObjPivotMat) _vec3B.applyMatrix4(ds.startObjPivotMat);
            if (isPointHiddenByClip([_vec3B.x, _vec3B.y, _vec3B.z], propsRef.current.hideVolume)) continue;
          }
          const original: Vec3 = [...v.pos] as Vec3;
          _vec3A.set(v.pos[0], v.pos[1], v.pos[2]).applyMatrix4(editLocalMat);
          const transformed: Vec3 = [_vec3A.x, _vec3A.y, _vec3A.z];
          const weight = transformWeights ? transformWeights[vid] ?? 0 : 1;
          const candidate: Vec3 = [
            original[0] + (transformed[0] - original[0]) * weight,
            original[1] + (transformed[1] - original[1]) * weight,
            original[2] + (transformed[2] - original[2]) * weight,
          ];
          const shrinkClamped =
            ds.shrinkwrapSurface && !ds.isObjectTransform
              ? clampVertexShrinkwrapOutside(
                  original,
                  candidate,
                  ds.shrinkwrapSurface,
                  ds.shrinkwrapOffset
                )
              : candidate;
          v.pos =
            curObj && !ds.isObjectTransform
              ? clampVertexMirrorCrossing(original, shrinkClamped, curObj.mirror, curOrigin)
              : shrinkClamped;
        }

        if (
          ds.isExtrude &&
          propsRef.current.extrudeCurveBounds?.enabled &&
          verticesToTransform.length > 0 &&
          curObj
        ) {
          const pMat = ds.startObjPivotMat;
          const pMatInv = ds.startObjPivotMatInv;
          const toWorld = pMat
            ? (pos: Vec3): Vec3 => {
                _vec3A.set(pos[0], pos[1], pos[2]).applyMatrix4(pMat);
                return [_vec3A.x, _vec3A.y, _vec3A.z];
              }
            : undefined;
          const toLocal = pMatInv
            ? (pos: Vec3): Vec3 => {
                _vec3A.set(pos[0], pos[1], pos[2]).applyMatrix4(pMatInv);
                return [_vec3A.x, _vec3A.y, _vec3A.z];
              }
            : undefined;

          let cx = 0;
          let cy = 0;
          let cz = 0;
          let cCnt = 0;
          for (const vid of verticesToTransform) {
            const v = vMap.get(vid);
            if (!v) continue;
            const wp = toWorld ? toWorld(v.pos) : v.pos;
            cx += wp[0];
            cy += wp[1];
            cz += wp[2];
            cCnt += 1;
          }
          let primaryDir: Vec3 = ds.extrudeFaceNormal ?? [0, 1, 0];
          if (cCnt > 0 && ds.extrudeStartCenter) {
            const dx = cx / cCnt - ds.extrudeStartCenter[0];
            const dy = cy / cCnt - ds.extrudeStartCenter[1];
            const dz = cz / cCnt - ds.extrudeStartCenter[2];
            if (dx * dx + dy * dy + dz * dz > 1e-6) {
              primaryDir = [dx, dy, dz];
            } else if (ds.extrudeFaceNormal && pMat) {
              _vec3A
                .set(
                  ds.extrudeFaceNormal[0],
                  ds.extrudeFaceNormal[1],
                  ds.extrudeFaceNormal[2]
                )
                .transformDirection(pMat);
              primaryDir = [_vec3A.x, _vec3A.y, _vec3A.z];
            }
          }
          const primaryAxis = getDominantAxis(primaryDir);
          applyCurveBoundsToMeshVertices(
            nextMesh,
            verticesToTransform,
            primaryAxis,
            propsRef.current.extrudeCurveBounds,
            propsRef.current.objects,
            toWorld,
            toLocal
          );
        }

        if (ds.isObjectTransform && ds.beforeOrigin) {
          _vec3A
            .set(ds.beforeOrigin[0], ds.beforeOrigin[1], ds.beforeOrigin[2])
            .applyMatrix4(_mat4A);
          ds.latestOrigin = [_vec3A.x, _vec3A.y, _vec3A.z];
        }

        let childUpdates: { id: string; mesh: MeshData; origin: Vec3; rotation?: Vec3; scale?: Vec3; mirror?: MirrorConfig }[] | undefined;
        if (ds.isObjectTransform && ds.descendantStarts && ds.descendantStarts.length > 0) {
          childUpdates = ds.descendantStarts.map((desc) => {
            _vec3A
              .set(desc.startOrigin[0], desc.startOrigin[1], desc.startOrigin[2])
              .applyMatrix4(_mat4A);
            const cOrig: Vec3 = [_vec3A.x, _vec3A.y, _vec3A.z];
            const cRot = ds.latestObjectDeltaQuat
              ? composeObjectRotation(desc.startRotation ?? [0, 0, 0], ds.latestObjectDeltaQuat)
              : desc.startRotation;
            const cScl = ds.latestObjectDeltaScale
              ? composeObjectScale(desc.startScale ?? [1, 1, 1], ds.latestObjectDeltaScale)
              : desc.startScale;
            let childMirror: MirrorConfig | undefined;
            if (desc.startMirror && deltaQuatWorld) {
              const cmq = getMirrorLocalRotation(desc.startMirror);
              const cms = getMirrorLocalScale(desc.startMirror);
              const nextChildQuat = deltaQuatWorld
                .clone()
                .multiply(new THREE.Quaternion(cmq[0], cmq[1], cmq[2], cmq[3]))
                .normalize();
              childMirror = {
                ...desc.startMirror,
                localRotation: [nextChildQuat.x, nextChildQuat.y, nextChildQuat.z, nextChildQuat.w],
                localScale: [
                  Math.max(1e-4, cms[0] * Math.abs(effectiveScale.x || 1)),
                  Math.max(1e-4, cms[1] * Math.abs(effectiveScale.y || 1)),
                  Math.max(1e-4, cms[2] * Math.abs(effectiveScale.z || 1)),
                ],
              };
            }
            return {
              id: desc.id,
              mesh: desc.startMesh,
              origin: cOrig,
              rotation: cRot,
              scale: cScl,
              ...(childMirror ? { mirror: childMirror } : {}),
            };
          });
          ds.latestChildUpdates = childUpdates;
        }

        let emptyTransformUpdate: { rotation?: Vec3; scale?: Vec3 } | undefined;
        if (ds.isEmptyTransform) {
          const br = ds.beforeEmptyRotation ?? [0, 0, 0];
          const bs = ds.beforeEmptyScale ?? [1, 1, 1];
          const snapEuler = new THREE.Euler().setFromQuaternion(effectiveQuat, anchor.rotation.order);
          const rotVec: Vec3 = [snapEuler.x, snapEuler.y, snapEuler.z];
          const scaleVec: Vec3 = [
            Math.max(0.05, Math.abs(effectiveScale.x || 1) * bs[0]),
            Math.max(0.05, Math.abs(effectiveScale.y || 1) * bs[1]),
            Math.max(0.05, Math.abs(effectiveScale.z || 1) * bs[2]),
          ];
          ds.latestEmptyRotation = rotVec;
          ds.latestEmptyScale = scaleVec;
          emptyTransformUpdate = {
            rotation: rotVec,
            scale: propsRef.current.transformMode === 'scale' ? scaleVec : bs,
          };
          if (curObj?.ikLink && ds.latestOrigin) {
            const targetArm = propsRef.current.armatures.find((a) => a.id === curObj.ikLink!.armatureId);
            if (targetArm) {
              const liveArm = cloneArmatureData(targetArm);
              const ik = liveArm.ikChains.find((c) => c.id === curObj.ikLink!.ikId);
              if (ik) {
                if (curObj.ikLink.role === 'target') {
                  ik.targetPos = [...ds.latestOrigin] as Vec3;
                } else {
                  ik.polePos = [...ds.latestOrigin] as Vec3;
                }
                runtime.applyLiveArmaturePreview(liveArm);
              }
            }
          }
          void br;
        }

        ds.latestMesh = nextMesh;
        propsRef.current.onLiveMeshChange(
          ds.objectId,
          nextMesh,
          ds.latestOrigin ?? undefined,
          childUpdates,
          nextMirrorConfig,
          emptyTransformUpdate
        );
        requestRender();
      });

      // Touch & Pointer Tap Selection (rejects drag/orbit movements)
      let downX = 0;
      let downY = 0;
      let downTime = 0;
      let activePointers = 0;
      let multiTouchOccurred = false;
      const bevelPointers = new Map<number, { x: number; y: number }>();
      let bevelHadTwoPointers = false;
      let bevelPinchLast = 0;
      let bevelSegmentTravel = 0;
      let slidePointer: { id: number; lastX: number } | null = null;
      let selectionGesture: {
        pointerId: number;
        mode: 'rectangle' | 'brush';
        startX: number;
        startY: number;
        previousOrbitEnabled: boolean;
        didApply: boolean;
        verts: Set<number>;
        edges: Set<EdgeKey>;
        faces: Set<number>;
      } | null = null;
      const raycaster = new THREE.Raycaster();
      const pointerNdc = new THREE.Vector2();
      const drawPlane = new THREE.Plane();
      let drawStart: THREE.Vector3 | null = null;
      let drawPointerId: number | null = null;
      let drawSequenceStage: 0 | 1 = 0;
      let drawFootprintEnd: THREE.Vector3 | null = null;
      let drawHeightStart: THREE.Vector3 | null = null;
      const drawNormal = new THREE.Vector3();
      const drawAxisX = new THREE.Vector3();
      const drawAxisZ = new THREE.Vector3();
      const drawBasisQuat = new THREE.Quaternion();
      const drawBasisMat = new THREE.Matrix4();
      const setSequenceHeightPlane = (anchor: THREE.Vector3) => {
        const camDir = runtime.activeCamera.getWorldDirection(_vec3C);
        const planeN = new THREE.Vector3()
          .copy(camDir)
          .addScaledVector(drawNormal, -camDir.dot(drawNormal));
        if (planeN.lengthSq() < 1e-6) {
          planeN.copy(drawAxisZ);
        } else {
          planeN.normalize();
        }
        drawPlane.setFromNormalAndCoplanarPoint(planeN, anchor);
      };
      const resetDrawStateInternal = () => {
        drawStart = null;
        drawFootprintEnd = null;
        drawHeightStart = null;
        drawSequenceStage = 0;
        drawPointerId = null;
        hideAllDrawPreviews();
      };
      // Curve Draw-on-Surface & Control Point Edit state
      let curveDrawPointerId: number | null = null;
      let curveDrawRawPts: Array<{ pos: Vec3; normal?: Vec3 }> = [];
      let curveDrawPreviewLine: THREE.Line | null = null;
      let curveDragPoint: {
        pointerId: number;
        objectId: string;
        pointId: string;
        kind: 'anchor' | 'handle-in' | 'handle-out' | 'convert-drag';
        breakTangent: boolean;
        dragPlane: THREE.Plane;
        startX: number;
        startY: number;
        didMove: boolean;
      } | null = null;
      let curveSkinDrawPointerId: number | null = null;
      let curveSkinDrawObjId: string | null = null;
      let curveSkinDrag: {
        pointerId: number;
        objectId: string;
        kind: 'node' | 'handle-outA' | 'handle-inB';
        nodeId?: string;
        segId?: string;
        dragPlane: THREE.Plane;
        startX: number;
        startY: number;
        didMove: boolean;
      } | null = null;
      const clearCurveDrawPreview = () => {
        if (curveDrawPreviewLine) {
          scene.remove(curveDrawPreviewLine);
          curveDrawPreviewLine.geometry.dispose();
          (curveDrawPreviewLine.material as THREE.Material).dispose();
          curveDrawPreviewLine = null;
        }
      };
      const updateCurveDrawPreview = () => {
        if (curveDrawRawPts.length < 2) return;
        const pts = curveDrawRawPts.map((pt) => new THREE.Vector3(pt.pos[0], pt.pos[1], pt.pos[2]));
        if (propsRef.current.curveToolSettings?.cyclic && pts.length >= 3) {
          pts.push(pts[0].clone());
        }
        if (!curveDrawPreviewLine) {
          const geo = new THREE.BufferGeometry().setFromPoints(pts);
          const mat = new THREE.LineBasicMaterial({
            color: 0x38bdf8,
            transparent: true,
            opacity: 0.98,
            depthTest: false,
          });
          curveDrawPreviewLine = new THREE.Line(geo, mat);
          curveDrawPreviewLine.renderOrder = 40;
          scene.add(curveDrawPreviewLine);
        } else {
          curveDrawPreviewLine.geometry.dispose();
          curveDrawPreviewLine.geometry = new THREE.BufferGeometry().setFromPoints(pts);
        }
      };
      const raycastCurveSurface = (
        clientX: number,
        clientY: number,
        surfaceSnap: boolean,
        surfaceOffset: number,
        fallbackPlane?: THREE.Plane
      ): { pos: Vec3; normal?: Vec3 } | null => {
        const rect = renderer.domElement.getBoundingClientRect();
        pointerNdc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
        pointerNdc.y = -((clientY - rect.top) / rect.height) * 2 + 1;
        raycaster.setFromCamera(pointerNdc, runtime.activeCamera);

        if (surfaceSnap) {
          const nonCurveMeshes: THREE.Object3D[] = [];
          for (const [objId, entry] of runtime.activeHitMeshes.entries()) {
            const obj = propsRef.current.objects.find((o) => o.id === objId);
            if (!obj || isEmptyObject(obj) || isCurveObject(obj) || isCurveSkinObject(obj)) continue;
            nonCurveMeshes.push(entry.mesh);
          }
          if (nonCurveMeshes.length > 0) {
            const hit = raycaster.intersectObjects(nonCurveMeshes, false)[0];
            if (hit) {
              let nrm: Vec3 = [0, 1, 0];
              if (hit.face) {
                const n = hit.face.normal.clone();
                const nMat = new THREE.Matrix3().getNormalMatrix(hit.object.matrixWorld);
                n.applyMatrix3(nMat).normalize();
                if (n.dot(raycaster.ray.direction) > 0) n.negate();
                nrm = [n.x, n.y, n.z];
              }
              const off = Math.max(0, surfaceOffset);
              return {
                pos: [
                  hit.point.x + nrm[0] * off,
                  hit.point.y + nrm[1] * off,
                  hit.point.z + nrm[2] * off,
                ],
                normal: nrm,
              };
            }
          }
        }

        const plane =
          fallbackPlane ??
          (() => {
            const camDir = runtime.activeCamera.getWorldDirection(new THREE.Vector3()).negate();
            return new THREE.Plane().setFromNormalAndCoplanarPoint(camDir, orbit.target);
          })();
        const p = raycaster.ray.intersectPlane(plane, new THREE.Vector3());
        if (!p) return null;
        return {
          pos: [p.x, p.y, p.z],
          normal: [plane.normal.x, plane.normal.y, plane.normal.z],
        };
      };
      runtime.resetDrawState = () => {
        resetDrawStateInternal();
        propsRef.current.onDrawSequenceStepChange(1);
        requestRender();
      };
      const isCircularDrawPrimitive = () => {
        const t = propsRef.current.drawPrimitiveType;
        return t === 'cylinder' || t === 'sphere' || t === 'torus';
      };
      const updateDrawPreview = (point: THREE.Vector3) => {
        if (!drawStart) return;
        const p = propsRef.current;
        const isSeq = p.drawModeType === 'sequence';
        const previewEnd = isSeq && drawFootprintEnd ? drawFootprintEnd : point;
        const footprint = previewEnd.clone().sub(drawStart);
        let width = Math.abs(footprint.dot(drawAxisX));
        let depth = Math.abs(footprint.dot(drawAxisZ));
        if (p.drawModeType === 'uniform') width = depth = Math.max(width, depth);
        const safeW = Math.max(width, 0.12);
        const safeD = Math.max(depth, 0.12);

        drawBasisMat.makeBasis(drawAxisX, drawNormal, drawAxisZ);
        drawBasisQuat.setFromRotationMatrix(drawBasisMat);

        const baseCenter = drawStart.clone().add(previewEnd).multiplyScalar(0.5);
        const circular = isCircularDrawPrimitive();

        // Sequence Step 1 (and Step 2 before dragging height): show ONLY the crisp 2D base footprint!
        const showOnly2DBase =
          p.drawPrimitiveType === 'plane' ||
          (isSeq && (drawSequenceStage === 0 || !drawHeightStart));

        // Position 2D base footprint slightly off the surface to avoid z-fighting
        const liftedBase = baseCenter.clone().addScaledVector(drawNormal, 0.005);
        drawBaseRect.position.copy(liftedBase);
        drawBaseRect.quaternion.copy(drawBasisQuat);
        drawBaseRect.scale.set(safeW, 1, safeD);
        drawBaseRectOutline.position.copy(liftedBase);
        drawBaseRectOutline.quaternion.copy(drawBasisQuat);
        drawBaseRectOutline.scale.set(safeW, 1, safeD);
        drawBaseCircle.position.copy(liftedBase);
        drawBaseCircle.quaternion.copy(drawBasisQuat);
        drawBaseCircle.scale.set(safeW, 1, safeD);
        drawBaseCircleOutline.position.copy(liftedBase);
        drawBaseCircleOutline.quaternion.copy(drawBasisQuat);
        drawBaseCircleOutline.scale.set(safeW, 1, safeD);

        drawBaseRect.visible = !circular;
        drawBaseRectOutline.visible = !circular;
        drawBaseCircle.visible = circular;
        drawBaseCircleOutline.visible = circular;

        if (showOnly2DBase) {
          drawPreview.visible = false;
          return;
        }

        const height = isSeq && drawHeightStart
          ? Math.max(0.05, Math.abs(point.clone().sub(drawHeightStart).dot(drawNormal)))
          : Math.max(0.2, p.drawModeType === 'uniform' ? Math.max(width, depth) : Math.max(width, depth) * 0.6);
        drawPreview.position.copy(baseCenter).addScaledVector(drawNormal, height / 2);
        drawPreview.scale.set(safeW, height, safeD);
        drawPreview.quaternion.copy(drawBasisQuat);
        drawPreview.visible = true;
      };

      const drawBrushSegment = (
        objId: string,
        uvFrom: [number, number],
        uvTo: [number, number]
      ) => {
        const entry = runtime.paintCanvases.get(objId);
        if (!entry) return;
        const p = propsRef.current;
        const { canvas, ctx, tex, baseColor } = entry;
        const w = canvas.width;
        const h = canvas.height;
        const x0 = uvFrom[0] * w;
        const y0 = (1 - uvFrom[1]) * h;
        const x1 = uvTo[0] * w;
        const y1 = (1 - uvTo[1]) * h;

        const distPx = Math.hypot(x1 - x0, y1 - y0);
        // Prevent drawing lines across UV island seams
        if (distPx > w * 0.25) {
          ctx.save();
          ctx.globalAlpha = p.paintSettings.opacity;
          ctx.fillStyle =
            p.paintSettings.tool === 'eraser' ? baseColor : p.paintSettings.color;
          ctx.beginPath();
          ctx.arc(x1, y1, p.paintSettings.size * 0.5, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
          tex.needsUpdate = true;
          return;
        }

        const stepPx = Math.max(1, p.paintSettings.size * 0.22);
        const steps = Math.max(1, Math.ceil(distPx / stepPx));
        ctx.save();
        ctx.globalAlpha = p.paintSettings.opacity;
        ctx.fillStyle =
          p.paintSettings.tool === 'eraser' ? baseColor : p.paintSettings.color;
        const r = p.paintSettings.size * 0.5;
        for (let s = 0; s <= steps; s++) {
          const t = s / steps;
          const cx = x0 + (x1 - x0) * t;
          const cy = y0 + (y1 - y0) * t;
          ctx.beginPath();
          ctx.arc(cx, cy, r, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.restore();
        tex.needsUpdate = true;
      };

      const updateSmearRing = (visible: boolean, px = 0, py = 0) => {
        const ring = smearRingRef.current;
        if (!ring) return;
        const settings = propsRef.current.smearSettings;
        const camera = runtime.activeCamera;
        const zoomScale = camera instanceof THREE.OrthographicCamera
          ? camera.zoom
          : 5 / Math.max(0.1, camera.position.distanceTo(runtime.orbit.target));
        const r = Math.max(12, settings.radius * (settings.constantScreenSize !== false ? 1 : zoomScale));
        if (!visible) {
          ring.style.opacity = '0';
          return;
        }
        ring.style.opacity = '1';
        ring.style.width = `${r * 2}px`;
        ring.style.height = `${r * 2}px`;
        ring.style.transform = `translate3d(${px - r}px, ${py - r}px, 0)`;
      };

      const finishSmearStroke = () => {
        updateSmearRing(false);
        const st = runtime.smearState;
        if (!st.active) return;
        const objId = st.objectId;
        const beforeMesh = st.beforeMesh;
        const workingMesh = st.workingMesh;
        const moved = st.moved;

        st.active = false;
        st.moved = false;
        st.objectId = null;
        st.pointerId = null;
        st.beforeMesh = null;
        st.workingMesh = null;
        st.shrinkwrapSurface = null;
        st.shrinkwrapOffset = 0;

        if (moved && objId && beforeMesh && workingMesh) {
          propsRef.current.onCommitMeshTransform(
            objId,
            beforeMesh,
            cloneMeshData(workingMesh)
          );
        }
      };

      const collectSelectionArea = (
        px: number,
        py: number,
        radius: number,
        bounds?: { left: number; top: number; right: number; bottom: number }
      ) => {
        const p = propsRef.current;
        const result = {
          verts: new Set<number>(),
          edges: new Set<EdgeKey>(),
          faces: new Set<number>(),
          objectIds: new Set<string>(),
        };
        const isInside = (x: number, y: number) =>
          bounds
            ? x >= bounds.left && x <= bounds.right && y >= bounds.top && y <= bounds.bottom
            : Math.hypot(x - px, y - py) <= radius;
        const project = (pos: Vec3) => {
          const projected = new THREE.Vector3(pos[0], pos[1], pos[2]).project(
            runtime.activeCamera
          );
          if (projected.z < -1 || projected.z > 1) return null;
          return {
            x: ((projected.x + 1) / 2) * rectWidth,
            y: ((-projected.y + 1) / 2) * rectHeight,
          };
        };
        const canvasRect = renderer.domElement.getBoundingClientRect();
        const rectWidth = canvasRect.width;
        const rectHeight = canvasRect.height;

        if (p.selectionMode === 'object' || p.selectionMode === 'group') {
          const objById = new Map(p.objects.map((o) => [o.id, o]));
          const colById = new Map((p.collections ?? []).map((c) => [c.id, c]));
          const grpById = new Map((p.objectGroups ?? []).map((g) => [g.id, g]));
          for (const obj of p.objects) {
            if (!isObjectEffectivelyVisible(obj, objById, colById, grpById)) continue;
            if (p.selectionMode === 'group' && p.selectedGroupId && obj.groupId !== p.selectedGroupId) continue;
            const projectedVerts = obj.mesh.vertices
              .map((vertex) => project(vertex.pos))
              .filter((point): point is { x: number; y: number } => point !== null);
            let intersectsBounds = false;
            if (bounds && projectedVerts.length > 0) {
              let minX = Infinity;
              let minY = Infinity;
              let maxX = -Infinity;
              let maxY = -Infinity;
              for (const point of projectedVerts) {
                minX = Math.min(minX, point.x);
                minY = Math.min(minY, point.y);
                maxX = Math.max(maxX, point.x);
                maxY = Math.max(maxY, point.y);
              }
              intersectsBounds =
                maxX >= bounds.left &&
                minX <= bounds.right &&
                maxY >= bounds.top &&
                minY <= bounds.bottom;
            }
            if (
              projectedVerts.some((point) => isInside(point.x, point.y)) ||
              intersectsBounds
            ) {
              result.objectIds.add(obj.id);
            }
          }
          if (!bounds && result.objectIds.size === 0) {
            const pickMeshes: THREE.Object3D[] = [];
            for (const obj of p.objects) {
              if (!isObjectEffectivelyVisible(obj, objById, colById, grpById)) continue;
              if (p.selectionMode === 'group' && p.selectedGroupId && obj.groupId !== p.selectedGroupId) continue;
              const entry = runtime.cageHitMeshes.get(obj.id) ?? runtime.baseHitMeshes.get(obj.id);
              if (entry) pickMeshes.push(entry.mesh);
            }
            if (pickMeshes.length > 0) {
              pointerNdc.x = (px / Math.max(1, rectWidth)) * 2 - 1;
              pointerNdc.y = -(py / Math.max(1, rectHeight)) * 2 + 1;
              raycaster.setFromCamera(pointerNdc, runtime.activeCamera);
              const hits = raycaster
                .intersectObjects(pickMeshes, false)
                .filter((h) => !isPointHiddenByClip([h.point.x, h.point.y, h.point.z], p.hideVolume));
              const hitObjId = hits[0]?.object.userData.objectId as string | undefined;
              if (hitObjId) result.objectIds.add(hitObjId);
            }
          }
          return result;
        }

        const activeObj = p.objects.find((obj) => obj.id === p.activeObjectId);
        if (!activeObj?.visible) return result;
        const mirrorEval = runtime.mirrorEvalByObj.get(activeObj.id);
        const hasMirror = Boolean(
          mirrorEval &&
            activeObj.mirror.enabled &&
            (activeObj.mirror.axisX || activeObj.mirror.axisY || activeObj.mirror.axisZ)
        );
        const candidateMesh: MeshData =
          runtime.cageMeshByObj.get(activeObj.id) ??
          (hasMirror && mirrorEval ? mirrorEval.mesh : activeObj.mesh);
        const originalEdges = getEdgeMap(activeObj.mesh);
        const occlusionEntry = runtime.cageHitMeshes.get(activeObj.id) ??
          (hasMirror ? runtime.baseHitMeshes.get(activeObj.id) : runtime.baseHitMeshes.get(activeObj.id));
        const occlusionMesh = occlusionEntry?.mesh;
        const isVisibleFromCamera = (pos: Vec3, expectedFaceId?: number) => {
          if (!p.selectionOnlyVisible || !occlusionMesh) return true;
          const worldPoint = new THREE.Vector3(pos[0], pos[1], pos[2]);
          const projected = worldPoint.clone().project(runtime.activeCamera);
          if (projected.z < -1 || projected.z > 1) return false;
          raycaster.setFromCamera(new THREE.Vector2(projected.x, projected.y), runtime.activeCamera);
          const hits = raycaster.intersectObject(occlusionMesh, false);
          const firstHit = hits[0];
          if (!firstHit || !firstHit.face) return false;
          const worldNormal = firstHit.face.normal.clone().applyMatrix3(
            new THREE.Matrix3().getNormalMatrix(firstHit.object.matrixWorld)
          ).normalize();
          // With double-sided picking, reject triangles whose outward normal faces away.
          if (worldNormal.dot(raycaster.ray.direction) >= -1e-5) return false;
          if (expectedFaceId !== undefined) {
            const hitFaceId = occlusionEntry?.triToFaceId[firstHit.faceIndex ?? -1];
            if (hitFaceId !== expectedFaceId) return false;
          } else {
            const pointDistance = raycaster.ray.origin.distanceTo(worldPoint);
            if (Math.abs(firstHit.distance - pointDistance) > 0.12) return false;
          }
          return true;
        };

        if (p.selectionMode === 'vertex') {
          for (const vertex of candidateMesh.vertices) {
            if (isPointHiddenByClip(vertex.pos, p.hideVolume)) continue;
            const point = project(vertex.pos);
            if (!point || !isInside(point.x, point.y)) continue;
            if (!isVisibleFromCamera(vertex.pos)) continue;
            let originalId = vertex.id;
            if (hasMirror && mirrorEval) {
              const origin = mirrorEval.vertOrigins.get(vertex.id);
              if (!origin || origin.origVertId === null) continue;
              if (activeObj.mirror.lockMirroredSide && isMirroredSign(origin.sign)) continue;
              originalId = origin.origVertId;
            }
            result.verts.add(originalId);
          }
        } else if (p.selectionMode === 'edge') {
          const vertices = getVertMap(candidateMesh);
          for (const edge of getEdgeMap(candidateMesh).values()) {
            const a = vertices.get(edge.a);
            const b = vertices.get(edge.b);
            if (!a || !b) continue;
            const pointA = project(a.pos);
            const pointB = project(b.pos);
            if (!pointA || !pointB) continue;
            const matches = bounds
              ? isInside((pointA.x + pointB.x) / 2, (pointA.y + pointB.y) / 2)
              : distPointToSegment2D(
                  px,
                  py,
                  pointA.x,
                  pointA.y,
                  pointB.x,
                  pointB.y
                ) <= radius;
            if (!matches) continue;
            const midpoint: Vec3 = [
              (a.pos[0] + b.pos[0]) / 2,
              (a.pos[1] + b.pos[1]) / 2,
              (a.pos[2] + b.pos[2]) / 2,
            ];
            if (isPointHiddenByClip(midpoint, p.hideVolume)) continue;
            if (!isVisibleFromCamera(midpoint)) continue;
            let originalKey = edge.key;
            if (hasMirror && mirrorEval) {
              const originA = mirrorEval.vertOrigins.get(edge.a);
              const originB = mirrorEval.vertOrigins.get(edge.b);
              if (
                !originA ||
                !originB ||
                originA.origVertId === null ||
                originB.origVertId === null ||
                (activeObj.mirror.lockMirroredSide && (isMirroredSign(originA.sign) || isMirroredSign(originB.sign)))
              ) {
                continue;
              }
              originalKey = makeEdgeKey(originA.origVertId, originB.origVertId);
            }
            if (originalEdges.has(originalKey)) {
              result.edges.add(originalKey);
            }
          }
        } else {
          const vertices = getVertMap(candidateMesh);
          for (const face of candidateMesh.faces) {
            const points: Vec3[] = [];
            for (const id of face.vertIds) {
              const vertex = vertices.get(id);
              if (vertex) points.push(vertex.pos);
            }
            if (points.length === 0) continue;
            const center: Vec3 = [
              points.reduce((sum: number, point: Vec3) => sum + point[0], 0) / points.length,
              points.reduce((sum: number, point: Vec3) => sum + point[1], 0) / points.length,
              points.reduce((sum: number, point: Vec3) => sum + point[2], 0) / points.length,
            ];
            if (isPointHiddenByClip(center, p.hideVolume)) continue;
            const screenPoint = project(center);
            if (!screenPoint || !isInside(screenPoint.x, screenPoint.y)) continue;
            if (!isVisibleFromCamera(center, face.id)) continue;
            const origin = hasMirror && mirrorEval
              ? mirrorEval.faceOrigins.get(face.id)
              : undefined;
            if (activeObj.mirror.lockMirroredSide && origin && isMirroredSign(origin.sign)) continue;
            result.faces.add(origin?.origFaceId ?? face.id);
          }
        }
        return result;
      };

      const mergeSelectionArea = (
        gesture: NonNullable<typeof selectionGesture>,
        px: number,
        py: number,
        radius: number,
        bounds?: { left: number; top: number; right: number; bottom: number }
      ) => {
        const p = propsRef.current;
        const result = collectSelectionArea(px, py, radius, bounds);
        if (p.selectionMode === 'object' || p.selectionMode === 'group') {
          if (p.curveSkinEditMode) return;
          const objectId = Array.from(result.objectIds)
            .filter((oid) => {
              const o = p.objects.find((cand) => cand.id === oid);
              return o && !isInternalObject(o);
            })
            .at(-1);
          if (objectId) p.onSelectObject(objectId, p.multiSelect ? { multi: true } : undefined);
          return;
        }
        let changed = !gesture.didApply;
        gesture.didApply = true;
        const addIfMissing = <T,>(set: Set<T>, values: Set<T>) => {
          values.forEach((value) => {
            if (set.has(value)) return;
            set.add(value);
            changed = true;
          });
        };
        addIfMissing(gesture.verts, result.verts);
        addIfMissing(gesture.edges, result.edges);
        addIfMissing(gesture.faces, result.faces);
        if (!changed) return;
        p.onUpdateSelection(
          Array.from(gesture.verts),
          Array.from(gesture.edges),
          Array.from(gesture.faces)
        );
      };

      const onPointerDown = (e: PointerEvent) => {
        activePointers++;
        if (propsRef.current.bevelGesturePhase !== 'idle') {
          e.preventDefault(); bevelPointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
          if (bevelPointers.size >= 2) { const pts=Array.from(bevelPointers.values()); bevelPinchLast=Math.hypot(pts[0].x-pts[1].x,pts[0].y-pts[1].y); bevelSegmentTravel=0; bevelHadTwoPointers=true; orbit.enabled=false; }
          return;
        }
        if (propsRef.current.navigationOnly) return;
        if (activePointers > 1) {
          multiTouchOccurred = true;
          if (slidePointer) {
            slidePointer = null;
            orbit.enabled = true;
          }
          if (runtime.paintState.painting) {
            runtime.paintState.painting = false;
            runtime.paintState.lastUv = null;
            orbit.enabled = true;
          }
          if (runtime.smearState.active) {
            finishSmearStroke();
          }
        } else if (propsRef.current.slideActive && e.isPrimary) {
          slidePointer = { id: e.pointerId, lastX: e.clientX };
          orbit.enabled = false;
          e.preventDefault();
          return;
        }
        if (e.isPrimary) {
          downX = e.clientX;
          downY = e.clientY;
          downTime = performance.now();
          multiTouchOccurred = activePointers > 1;

          const p = propsRef.current;
          if (p.curveSkinEditMode && e.button === 0) {
            const activeSkinObj = p.objects.find(
              (o) => o.id === p.activeObjectId && isCurveSkinObject(o) && o.curveSkinData
            );
            if (activeSkinObj && activeSkinObj.curveSkinData) {
              const skinTool: CurveSkinPenTool = p.curveSkinPenTool ?? 'select';
              const snapSurface = p.curveSkinSurfaceSnap ?? false;
              const snapOffset = p.curveSkinSurfaceOffset ?? 0.015;

              if (skinTool === 'draw') {
                const hit = raycastCurveSurface(e.clientX, e.clientY, snapSurface, snapOffset);
                if (hit) {
                  curveSkinDrawPointerId = e.pointerId;
                  curveSkinDrawObjId = activeSkinObj.id;
                  curveDrawRawPts = [hit];
                  orbit.enabled = false;
                  renderer.domElement.setPointerCapture(e.pointerId);
                  updateCurveDrawPreview();
                  requestRender();
                  e.preventDefault();
                  return;
                }
              }

              const rect = renderer.domElement.getBoundingClientRect();
              const px = e.clientX - rect.left;
              const py = e.clientY - rect.top;
              pointerNdc.x = (px / rect.width) * 2 - 1;
              pointerNdc.y = -(py / rect.height) * 2 + 1;
              raycaster.setFromCamera(pointerNdc, runtime.activeCamera);

              const pickSkinSegment2D = (maxPx = 24): { segId: string; t: number } | null => {
                const sd = activeSkinObj.curveSkinData!;
                const projA = new THREE.Vector3();
                const projB = new THREE.Vector3();
                let bestDist = maxPx;
                let bestSegId: string | null = null;
                let bestT = 0.5;
                for (const seg of sd.segments) {
                  const samples = sampleCurveSkinSegment(sd, seg, 16);
                  for (let i = 0; i < samples.length - 1; i++) {
                    const wa = curveLocalToWorld(samples[i].pos, activeSkinObj);
                    const wb = curveLocalToWorld(samples[i + 1].pos, activeSkinObj);
                    projA.set(wa[0], wa[1], wa[2]).project(runtime.activeCamera);
                    projB.set(wb[0], wb[1], wb[2]).project(runtime.activeCamera);
                    if (projA.z < -1 || projA.z > 1 || projB.z < -1 || projB.z > 1) continue;
                    const ax = (projA.x * 0.5 + 0.5) * rect.width;
                    const ay = (-projA.y * 0.5 + 0.5) * rect.height;
                    const bx = (projB.x * 0.5 + 0.5) * rect.width;
                    const by = (-projB.y * 0.5 + 0.5) * rect.height;
                    const dx = bx - ax;
                    const dy = by - ay;
                    const lenSq = dx * dx + dy * dy;
                    const u = lenSq > 1e-6 ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / lenSq)) : 0;
                    const d = Math.hypot(px - (ax + u * dx), py - (ay + u * dy));
                    if (d < bestDist) {
                      bestDist = d;
                      bestSegId = seg.id;
                      bestT = samples[i].t + (samples[i + 1].t - samples[i].t) * u;
                    }
                  }
                }
                return bestSegId ? { segId: bestSegId, t: bestT } : null;
              };

              if (skinTool === 'delete') {
                if (runtime.curveSkinNodeHits.length > 0) {
                  const nHit = raycaster.intersectObjects(
                    runtime.curveSkinNodeHits.map((h) => h.mesh),
                    false
                  )[0];
                  if (nHit) {
                    const info = runtime.curveSkinNodeHits.find((h) => h.mesh === nHit.object);
                    if (info) {
                      p.onDeleteCurveSkinNode?.(info.objectId, info.nodeId);
                      e.preventDefault();
                      return;
                    }
                  }
                }
                const segHit = pickSkinSegment2D(24);
                if (segHit) {
                  p.onDeleteCurveSkinSegment?.(activeSkinObj.id, segHit.segId);
                  e.preventDefault();
                  return;
                }
              }

              if (skinTool === 'add') {
                const segHit = pickSkinSegment2D(28);
                if (segHit) {
                  p.onAddCurveSkinNode?.(activeSkinObj.id, segHit.segId, segHit.t);
                  e.preventDefault();
                  return;
                }
              }

              if (skinTool === 'convert') {
                if (runtime.curveSkinNodeHits.length > 0) {
                  const nHit = raycaster.intersectObjects(
                    runtime.curveSkinNodeHits.map((h) => h.mesh),
                    false
                  )[0];
                  if (nHit) {
                    const info = runtime.curveSkinNodeHits.find((h) => h.mesh === nHit.object);
                    if (info) {
                      p.onConvertCurveSkinNode?.(info.objectId, info.nodeId);
                      e.preventDefault();
                      return;
                    }
                  }
                }
              }

              if (skinTool === 'select') {
                // 1. Handles first
                if (runtime.curveSkinHandleHits.length > 0) {
                  const hHit = raycaster.intersectObjects(
                    runtime.curveSkinHandleHits.map((h) => h.mesh),
                    false
                  )[0];
                  if (hHit) {
                    const info = runtime.curveSkinHandleHits.find((h) => h.mesh === hHit.object);
                    if (info) {
                      const worldPt = hHit.object.getWorldPosition(new THREE.Vector3());
                      const camDir = runtime.activeCamera.getWorldDirection(new THREE.Vector3()).negate();
                      curveSkinDrag = {
                        pointerId: e.pointerId,
                        objectId: info.objectId,
                        kind: info.which === 'outA' ? 'handle-outA' : 'handle-inB',
                        segId: info.segId,
                        dragPlane: new THREE.Plane().setFromNormalAndCoplanarPoint(camDir, worldPt),
                        startX: e.clientX,
                        startY: e.clientY,
                        didMove: false,
                      };
                      orbit.enabled = false;
                      renderer.domElement.setPointerCapture(e.pointerId);
                      e.preventDefault();
                      return;
                    }
                  }
                }

                // 2. Nodes second
                if (runtime.curveSkinNodeHits.length > 0) {
                  const nHit = raycaster.intersectObjects(
                    runtime.curveSkinNodeHits.map((h) => h.mesh),
                    false
                  )[0];
                  if (nHit) {
                    const info = runtime.curveSkinNodeHits.find((h) => h.mesh === nHit.object);
                    if (info) {
                      p.onSelectCurveSkinNode?.(info.objectId, info.nodeId);
                      const worldPt = nHit.object.getWorldPosition(new THREE.Vector3());
                      const camDir = runtime.activeCamera.getWorldDirection(new THREE.Vector3()).negate();
                      curveSkinDrag = {
                        pointerId: e.pointerId,
                        objectId: info.objectId,
                        kind: 'node',
                        nodeId: info.nodeId,
                        dragPlane: new THREE.Plane().setFromNormalAndCoplanarPoint(camDir, worldPt),
                        startX: e.clientX,
                        startY: e.clientY,
                        didMove: false,
                      };
                      orbit.enabled = false;
                      renderer.domElement.setPointerCapture(e.pointerId);
                      e.preventDefault();
                      return;
                    }
                  }
                }

                // 3. Segments (lines) third! Generous 24px touch target
                const segHit = pickSkinSegment2D(24);
                if (segHit) {
                  p.onSelectCurveSkinSegment?.(activeSkinObj.id, segHit.segId);
                  e.preventDefault();
                  return;
                }
              }
            }
          }
          if (p.curveDrawMode && e.button === 0) {
            const settings = p.curveToolSettings ?? {
              surfaceSnap: true,
              surfaceOffset: 0.015,
              profile: 'round' as const,
              depth: 0.06,
              cyclic: false,
            };
            const hit = raycastCurveSurface(e.clientX, e.clientY, settings.surfaceSnap, settings.surfaceOffset);
            if (hit) {
              curveDrawPointerId = e.pointerId;
              curveDrawRawPts = [hit];
              orbit.enabled = false;
              renderer.domElement.setPointerCapture(e.pointerId);
              updateCurveDrawPreview();
              requestRender();
              e.preventDefault();
              return;
            }
          }
          if (p.curveEditMode && !p.curveDrawMode && e.button === 0) {
            const rect = renderer.domElement.getBoundingClientRect();
            const px = e.clientX - rect.left;
            const py = e.clientY - rect.top;
            pointerNdc.x = (px / rect.width) * 2 - 1;
            pointerNdc.y = -(py / rect.height) * 2 + 1;
            raycaster.setFromCamera(pointerNdc, runtime.activeCamera);
            const activeCurveObj = p.objects.find(
              (o) => o.id === p.activeObjectId && isCurveObject(o) && o.curveData
            );
            const penTool: BezierPenTool =
              activeCurveObj?.curveData?.type === 'bezier'
                ? p.bezierPenTool ?? 'edit'
                : 'edit';

            // 1. Delete Point tool: tap anchor point to delete
            if (penTool === 'delete' && runtime.curvePointHits.length > 0) {
              const cpHit = raycaster.intersectObjects(
                runtime.curvePointHits.map((h) => h.mesh),
                false
              )[0];
              if (cpHit) {
                const info = runtime.curvePointHits.find((h) => h.mesh === cpHit.object);
                if (info) {
                  p.onDeleteCurvePoint?.(info.objectId, info.pointId);
                  e.preventDefault();
                  return;
                }
              }
            }

            // 2. Add Point tool: tap near any curve segment to insert point at exact (segmentIndex, t)
            if (penTool === 'add' && activeCurveObj?.curveData) {
              const cd = activeCurveObj.curveData;
              const pts = cd.points;
              const n = pts.length;
              const cyclic = Boolean(cd.cyclic && n >= 3);
              const spanCount = cyclic ? n : n - 1;
              if (spanCount >= 1) {
                const steps = 20;
                const projA = new THREE.Vector3();
                const projB = new THREE.Vector3();
                let bestDist = 30;
                let bestSeg = -1;
                let bestT = 0.5;
                for (let seg = 0; seg < spanCount; seg++) {
                  const p1 = pts[seg];
                  const p2 = pts[(seg + 1) % n];
                  const h1 = cd.type === 'bezier' ? getAutoBezierHandles(pts, seg, cyclic) : null;
                  const h2 = cd.type === 'bezier' ? getAutoBezierHandles(pts, (seg + 1) % n, cyclic) : null;
                  const c1: Vec3 = h1 ? [p1.pos[0] + h1.handleOut[0], p1.pos[1] + h1.handleOut[1], p1.pos[2] + h1.handleOut[2]] : p1.pos;
                  const c2: Vec3 = h2 ? [p2.pos[0] + h2.handleIn[0], p2.pos[1] + h2.handleIn[1], p2.pos[2] + h2.handleIn[2]] : p2.pos;
                  for (let s = 0; s < steps; s++) {
                    const t0 = s / steps;
                    const t1 = (s + 1) / steps;
                    const localA = cd.type === 'bezier'
                      ? cubicBezier(p1.pos, c1, c2, p2.pos, t0)
                      : ([
                          p1.pos[0] + (p2.pos[0] - p1.pos[0]) * t0,
                          p1.pos[1] + (p2.pos[1] - p1.pos[1]) * t0,
                          p1.pos[2] + (p2.pos[2] - p1.pos[2]) * t0,
                        ] as Vec3);
                    const localB = cd.type === 'bezier'
                      ? cubicBezier(p1.pos, c1, c2, p2.pos, t1)
                      : ([
                          p1.pos[0] + (p2.pos[0] - p1.pos[0]) * t1,
                          p1.pos[1] + (p2.pos[1] - p1.pos[1]) * t1,
                          p1.pos[2] + (p2.pos[2] - p1.pos[2]) * t1,
                        ] as Vec3);
                    const wa = curveLocalToWorld(localA, activeCurveObj);
                    const wb = curveLocalToWorld(localB, activeCurveObj);
                    projA.set(wa[0], wa[1], wa[2]).project(runtime.activeCamera);
                    projB.set(wb[0], wb[1], wb[2]).project(runtime.activeCamera);
                    if (projA.z < -1 || projA.z > 1 || projB.z < -1 || projB.z > 1) continue;
                    const ax = (projA.x * 0.5 + 0.5) * rect.width;
                    const ay = (-projA.y * 0.5 + 0.5) * rect.height;
                    const bx = (projB.x * 0.5 + 0.5) * rect.width;
                    const by = (-projB.y * 0.5 + 0.5) * rect.height;
                    const dx = bx - ax;
                    const dy = by - ay;
                    const lenSq = dx * dx + dy * dy;
                    const u = lenSq > 1e-6 ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / lenSq)) : 0;
                    const d = Math.hypot(px - (ax + u * dx), py - (ay + u * dy));
                    if (d < bestDist) {
                      bestDist = d;
                      bestSeg = seg;
                      bestT = t0 + (t1 - t0) * u;
                    }
                  }
                }
                if (bestSeg >= 0) {
                  p.onAddCurvePoint?.(activeCurveObj.id, bestSeg, bestT);
                  e.preventDefault();
                  return;
                }
              }
            }

            // 3. Bezier handle knob hit (prioritized over anchor points so small knobs are easy to grab on touch!)
            if ((penTool === 'edit' || penTool === 'convert') && runtime.curveHandleHits.length > 0) {
              const handleHit = raycaster.intersectObjects(
                runtime.curveHandleHits.map((h) => h.mesh),
                false
              )[0];
              if (handleHit) {
                const info = runtime.curveHandleHits.find((h) => h.mesh === handleHit.object);
                if (info) {
                  const worldPt = handleHit.object.getWorldPosition(new THREE.Vector3());
                  const camDir = runtime.activeCamera.getWorldDirection(new THREE.Vector3()).negate();
                  curveDragPoint = {
                    pointerId: e.pointerId,
                    objectId: info.objectId,
                    pointId: info.pointId,
                    kind: info.which === 'in' ? 'handle-in' : 'handle-out',
                    breakTangent: penTool === 'convert',
                    dragPlane: new THREE.Plane().setFromNormalAndCoplanarPoint(camDir, worldPt),
                    startX: e.clientX,
                    startY: e.clientY,
                    didMove: false,
                  };
                  orbit.enabled = false;
                  renderer.domElement.setPointerCapture(e.pointerId);
                  e.preventDefault();
                  return;
                }
              }
            }

            // 4. Anchor point hit (Edit moves anchor; Convert toggles smooth/corner on tap or pulls handles on drag)
            if ((penTool === 'edit' || penTool === 'convert') && runtime.curvePointHits.length > 0) {
              const cpHit = raycaster.intersectObjects(
                runtime.curvePointHits.map((h) => h.mesh),
                false
              )[0];
              if (cpHit) {
                const info = runtime.curvePointHits.find((h) => h.mesh === cpHit.object);
                if (info) {
                  const worldPt = cpHit.object.getWorldPosition(new THREE.Vector3());
                  const camDir = runtime.activeCamera.getWorldDirection(new THREE.Vector3()).negate();
                  curveDragPoint = {
                    pointerId: e.pointerId,
                    objectId: info.objectId,
                    pointId: info.pointId,
                    kind: penTool === 'convert' ? 'convert-drag' : 'anchor',
                    breakTangent: false,
                    dragPlane: new THREE.Plane().setFromNormalAndCoplanarPoint(camDir, worldPt),
                    startX: e.clientX,
                    startY: e.clientY,
                    didMove: false,
                  };
                  orbit.enabled = false;
                  renderer.domElement.setPointerCapture(e.pointerId);
                  e.preventDefault();
                  return;
                }
              }
            }
          }
          if (p.drawMode) {
            if (e.button !== 0) return;
            const rect = renderer.domElement.getBoundingClientRect();
            if (p.drawModeType === 'sequence' && drawSequenceStage === 1 && drawStart && drawFootprintEnd) {
              pointerNdc.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
              pointerNdc.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
              raycaster.setFromCamera(pointerNdc, runtime.activeCamera);
              setSequenceHeightPlane(drawFootprintEnd);
              drawHeightStart = raycaster.ray.intersectPlane(drawPlane, new THREE.Vector3()) ?? drawFootprintEnd.clone();
              drawPointerId = e.pointerId;
              renderer.domElement.setPointerCapture(e.pointerId);
              updateDrawPreview(drawHeightStart);
              requestRender();
              return;
            }
            pointerNdc.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
            pointerNdc.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
            raycaster.setFromCamera(pointerNdc, runtime.activeCamera);
            const hitMeshes = Array.from(runtime.activeHitMeshes.values(), (entry) => entry.mesh);
            const surfaceHit = raycaster.intersectObjects(hitMeshes, false)[0];

            if (p.drawModeType === 'sequence' && surfaceHit?.face) {
              // In sequence mode, when drawing on a surface, ALWAYS follow the hit
              // surface's own normal & tangent axes (never forced to world XYZ).
              surfaceHit.object.updateMatrixWorld();
              drawNormal
                .copy(surfaceHit.face.normal)
                .applyMatrix3(
                  new THREE.Matrix3().getNormalMatrix(surfaceHit.object.matrixWorld)
                )
                .normalize();
              runtime.activeCamera.getWorldDirection(_vec3C);
              if (drawNormal.dot(_vec3C) > 0) drawNormal.negate();
              drawPlane.setFromNormalAndCoplanarPoint(drawNormal, surfaceHit.point);

              // Derive surface tangent axes directly from the hit triangle's side edges.
              // On split quads, the shorter edges are the true face sides (longest is diagonal).
              const hitGeom = (surfaceHit.object as THREE.Mesh).geometry;
              const posAttr = hitGeom?.getAttribute?.('position');
              let derivedFromEdge = false;
              if (posAttr) {
                const vA = new THREE.Vector3().fromBufferAttribute(posAttr, surfaceHit.face.a).applyMatrix4(surfaceHit.object.matrixWorld);
                const vB = new THREE.Vector3().fromBufferAttribute(posAttr, surfaceHit.face.b).applyMatrix4(surfaceHit.object.matrixWorld);
                const vC = new THREE.Vector3().fromBufferAttribute(posAttr, surfaceHit.face.c).applyMatrix4(surfaceHit.object.matrixWorld);
                const projectedEdges = [
                  vB.clone().sub(vA),
                  vC.clone().sub(vB),
                  vA.clone().sub(vC),
                ].map((edge) => edge.addScaledVector(drawNormal, -edge.dot(drawNormal)));
                projectedEdges.sort((a, b) => a.lengthSq() - b.lengthSq());
                const sideEdge = projectedEdges.find((edge) => edge.lengthSq() > 1e-8);
                if (sideEdge) {
                  drawAxisX.copy(sideEdge).normalize();
                  drawAxisZ.crossVectors(drawAxisX, drawNormal).normalize();
                  derivedFromEdge = true;
                }
              }
              if (!derivedFromEdge) {
                runtime.activeCamera.updateMatrixWorld();
                drawAxisX.setFromMatrixColumn(runtime.activeCamera.matrixWorld, 0);
                drawAxisX.addScaledVector(drawNormal, -drawAxisX.dot(drawNormal));
                if (drawAxisX.lengthSq() < 1e-8) {
                  const fallbackX = Math.abs(drawNormal.x) < 0.9 ? 1 : 0;
                  drawAxisX.set(fallbackX, 0, 1 - fallbackX);
                  drawAxisX.addScaledVector(drawNormal, -drawAxisX.dot(drawNormal));
                }
                drawAxisX.normalize();
                drawAxisZ.crossVectors(drawAxisX, drawNormal).normalize();
              }
            } else if (p.drawOrientation === 'world') {
              // World mode always sketches directly on the floor plane (y = 0) aligned to global XYZ axes.
              drawNormal.set(0, 1, 0);
              drawPlane.setFromNormalAndCoplanarPoint(
                drawNormal,
                new THREE.Vector3(0, 0, 0)
              );
              drawAxisX.set(1, 0, 0);
              drawAxisZ.set(0, 0, 1);
            } else {
              if (surfaceHit?.face) {
                drawNormal
                  .copy(surfaceHit.face.normal)
                  .applyMatrix3(
                    new THREE.Matrix3().getNormalMatrix(surfaceHit.object.matrixWorld)
                  )
                  .normalize();
                runtime.activeCamera.getWorldDirection(_vec3C);
                if (drawNormal.dot(_vec3C) > 0) drawNormal.negate();
                drawPlane.setFromNormalAndCoplanarPoint(drawNormal, surfaceHit.point);
              } else {
                // Face toward the camera so extrusion comes toward the viewer
                runtime.activeCamera.getWorldDirection(drawNormal).negate();
                drawPlane.setFromNormalAndCoplanarPoint(drawNormal, runtime.orbit.target);
              }
              runtime.activeCamera.updateMatrixWorld();
              drawAxisX.setFromMatrixColumn(runtime.activeCamera.matrixWorld, 0);
              drawAxisX.addScaledVector(drawNormal, -drawAxisX.dot(drawNormal));
              if (drawAxisX.lengthSq() < 1e-8) {
                const fallbackX = Math.abs(drawNormal.x) < 0.9 ? 1 : 0;
                drawAxisX.set(fallbackX, 0, 1 - fallbackX);
                drawAxisX.addScaledVector(drawNormal, -drawAxisX.dot(drawNormal));
              }
              drawAxisX.normalize();
              drawAxisZ.crossVectors(drawAxisX, drawNormal).normalize();
            }
            const point = raycaster.ray.intersectPlane(drawPlane, new THREE.Vector3());
            if (point) {
              drawStart = point.clone();
              drawPointerId = e.pointerId;
              renderer.domElement.setPointerCapture(e.pointerId);
              updateDrawPreview(point);
              requestRender();
            }
            return;
          }
          if (p.paintSettings.enabled && activePointers === 1) {
            const activeObj = p.objects.find((o) => o.id === p.activeObjectId);
            const hitEntry = activeObj ? runtime.activeHitMeshes.get(activeObj.id) : null;
            if (activeObj && hitEntry) {
              const rect = renderer.domElement.getBoundingClientRect();
              pointerNdc.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
              pointerNdc.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
              raycaster.setFromCamera(pointerNdc, runtime.activeCamera);
              const hits = raycaster.intersectObject(hitEntry.mesh, false);
              if (hits.length > 0 && hits[0].uv) {
                orbit.enabled = false;
                const uv: [number, number] = [hits[0].uv.x, hits[0].uv.y];
                const canvasEntry = runtime.paintCanvases.get(activeObj.id);

                if (p.paintSettings.tool === 'fill' && canvasEntry) {
                  canvasEntry.ctx.save();
                  canvasEntry.ctx.globalAlpha = p.paintSettings.opacity;
                  canvasEntry.ctx.fillStyle = p.paintSettings.color;
                  canvasEntry.ctx.fillRect(
                    0,
                    0,
                    canvasEntry.canvas.width,
                    canvasEntry.canvas.height
                  );
                  canvasEntry.ctx.restore();
                  canvasEntry.tex.needsUpdate = true;
                  requestRender();
                  p.onCommitTexture(
                    activeObj.id,
                    canvasEntry.canvas.toDataURL('image/png')
                  );
                  orbit.enabled = true;
                  return;
                }

                runtime.paintState = {
                  painting: true,
                  objectId: activeObj.id,
                  lastUv: uv,
                  pointerId: e.pointerId,
                };
                drawBrushSegment(activeObj.id, uv, uv);
                requestRender();
              }
            }
            return;
          }

          // Smear Tool: works anywhere on the viewport even without hitting the object directly
          if (
            p.transformMode === 'smear' &&
            !p.editMirrorPlane &&
            !p.editTransformPoint &&
            !p.loopCutPickMode &&
            activePointers === 1 &&
            (e.pointerType !== 'mouse' || e.button === 0)
          ) {
            const activeObj = p.objects.find((o) => o.id === p.activeObjectId);
            if (!activeObj || !activeObj.visible) return;

            const rect = renderer.domElement.getBoundingClientRect();
            const px = e.clientX - rect.left;
            const py = e.clientY - rect.top;

            // Choose drag plane perpendicular to camera passing through nearest vertex
            const curCam = runtime.activeCamera;
            curCam.getWorldDirection(_vec3C);

            const mirrorEval = runtime.mirrorEvalByObj.get(activeObj.id);
            const hasMirror = Boolean(
              mirrorEval &&
                activeObj.mirror.enabled &&
                (activeObj.mirror.axisX ||
                  activeObj.mirror.axisY ||
                  activeObj.mirror.axisZ)
            );
            const refVerts =
              runtime.cageMeshByObj.get(activeObj.id)?.vertices ??
              (hasMirror && mirrorEval ? mirrorEval.mesh.vertices : activeObj.mesh.vertices);

            let bestVertDist = Infinity;
            _vec3D.copy(orbit.target);
            for (const v of refVerts) {
              _vec3A.set(v.pos[0], v.pos[1], v.pos[2]);
              _vec3B.copy(_vec3A).project(curCam);
              if (_vec3B.z < -1 || _vec3B.z > 1) continue;
              const sx = ((_vec3B.x + 1) / 2) * rect.width;
              const sy = ((-_vec3B.y + 1) / 2) * rect.height;
              const d = Math.hypot(sx - px, sy - py);
              if (d < bestVertDist) {
                bestVertDist = d;
                _vec3D.copy(_vec3A);
              }
            }

            const smearShrinkCfg = getShrinkwrapConfig(activeObj);
            const smearTargetMesh =
              smearShrinkCfg.enabled && smearShrinkCfg.mode === 'outside'
                ? runtime.shrinkwrapTargetByObj.get(activeObj.id) ?? null
                : null;

            _planeA.setFromNormalAndCoplanarPoint(_vec3C, _vec3D);
            runtime.smearState = {
              active: true,
              moved: false,
              objectId: activeObj.id,
              pointerId: e.pointerId,
              beforeMesh: cloneMeshData(activeObj.mesh),
              workingMesh: cloneMeshData(activeObj.mesh),
              lastPx: px,
              lastPy: py,
              dragPlane: _planeA.clone(),
              shrinkwrapSurface: smearTargetMesh
                ? buildShrinkwrapSurface(smearTargetMesh)
                : null,
              shrinkwrapOffset: smearShrinkCfg.offset,
            };
            updateSmearRing(true, px, py);
          }
        }

        const selectProps = propsRef.current;
        const selectRect = renderer.domElement.getBoundingClientRect();
        const selectX = e.clientX - selectRect.left;
        const selectY = e.clientY - selectRect.top;
        if (
          e.isPrimary &&
          canUseSelectionTool(selectProps) &&
          (selectProps.selectionToolMode === 'rectangle' || selectProps.selectionToolMode === 'brush') &&
          !transform.dragging &&
          activePointers === 1 &&
          (e.pointerType !== 'mouse' || e.button === 0)
        ) {
          const gesture = {
            pointerId: e.pointerId,
            mode: selectProps.selectionToolMode,
            startX: selectX,
            startY: selectY,
            previousOrbitEnabled: orbit.enabled,
            didApply: false,
            verts: new Set(selectProps.multiSelect || e.shiftKey ? selectProps.selectedVerts : []),
            edges: new Set(selectProps.multiSelect || e.shiftKey ? selectProps.selectedEdges : []),
            faces: new Set(selectProps.multiSelect || e.shiftKey ? selectProps.selectedFaces : []),
          };
          selectionGesture = gesture;
          orbit.enabled = false;
          renderer.domElement.setPointerCapture(e.pointerId);
          if (selectProps.selectionToolMode === 'rectangle' && selectionRectRef.current) {
            const rectOverlay = selectionRectRef.current;
            rectOverlay.style.left = `${selectX}px`;
            rectOverlay.style.top = `${selectY}px`;
            rectOverlay.style.width = '0px';
            rectOverlay.style.height = '0px';
            rectOverlay.style.opacity = '1';
          }
          if (selectProps.selectionToolMode === 'brush') {
            const radius = 28;
            if (brushSelectRingRef.current) {
              brushSelectRingRef.current.style.left = `${selectX - radius}px`;
              brushSelectRingRef.current.style.top = `${selectY - radius}px`;
              brushSelectRingRef.current.style.opacity = '1';
            }
            mergeSelectionArea(gesture, selectX, selectY, radius);
          }
          e.preventDefault();
          return;
        }
      };

      const onPointerMove = (e: PointerEvent) => {
        const p = propsRef.current;
        if (p.bevelGesturePhase !== 'idle') {
          if (bevelPointers.has(e.pointerId)) bevelPointers.set(e.pointerId,{x:e.clientX,y:e.clientY});
          if (bevelPointers.size>=2 && bevelHadTwoPointers) {
            const pts=Array.from(bevelPointers.values());
            const distance=Math.hypot(pts[0].x-pts[1].x,pts[0].y-pts[1].y);
            const delta=distance-bevelPinchLast;
            if(p.bevelGesturePhase==='segments'){
              bevelSegmentTravel+=delta;
              while(bevelSegmentTravel>=18){p.onBevelPinchUpdate(18);bevelSegmentTravel-=18;}
              while(bevelSegmentTravel<=-18){p.onBevelPinchUpdate(-18);bevelSegmentTravel+=18;}
            } else if(Math.abs(delta)>=0.15) {
              p.onBevelPinchUpdate(delta);
            }
            bevelPinchLast=distance;
          }
          e.preventDefault(); return;
        }
        if (slidePointer && slidePointer.id === e.pointerId && p.slideActive) {
          const dx = e.clientX - slidePointer.lastX;
          slidePointer.lastX = e.clientX;
          if (Math.abs(dx) > 0.2) {
            p.onSlideDragDelta?.(dx / 220);
          }
          e.preventDefault();
          return;
        }
        if (p.navigationOnly) return;
        const rect = renderer.domElement.getBoundingClientRect();
        const px = e.clientX - rect.left;
        const py = e.clientY - rect.top;

        if (p.selectionToolMode === 'brush' && canUseSelectionTool(p)) {
          const radius = 28;
          if (brushSelectRingRef.current && !selectionGesture) {
            brushSelectRingRef.current.style.left = `${px - radius}px`;
            brushSelectRingRef.current.style.top = `${py - radius}px`;
            brushSelectRingRef.current.style.opacity = '1';
          }
        } else if (brushSelectRingRef.current && !selectionGesture) {
          brushSelectRingRef.current.style.opacity = '0';
        }

        if (curveSkinDrawPointerId === e.pointerId) {
          const snapSurface = p.curveSkinSurfaceSnap ?? false;
          const snapOffset = p.curveSkinSurfaceOffset ?? 0.015;
          const hit = raycastCurveSurface(e.clientX, e.clientY, snapSurface, snapOffset);
          if (hit) {
            const prev = curveDrawRawPts[curveDrawRawPts.length - 1];
            const dist = prev
              ? Math.hypot(hit.pos[0] - prev.pos[0], hit.pos[1] - prev.pos[1], hit.pos[2] - prev.pos[2])
              : 1;
            if (dist >= 0.025) {
              curveDrawRawPts.push(hit);
              updateCurveDrawPreview();
              requestRender();
            }
          }
          e.preventDefault();
          return;
        }
        if (curveSkinDrag && curveSkinDrag.pointerId === e.pointerId) {
          const movedDist = Math.hypot(
            e.clientX - curveSkinDrag.startX,
            e.clientY - curveSkinDrag.startY
          );
          if (movedDist > 3) curveSkinDrag.didMove = true;
          const useSurfaceSnap = curveSkinDrag.kind === 'node' ? Boolean(p.curveSkinSurfaceSnap) : false;
          const hit = raycastCurveSurface(
            e.clientX,
            e.clientY,
            useSurfaceSnap,
            p.curveSkinSurfaceOffset ?? 0.015,
            curveSkinDrag.dragPlane
          );
          const skinObj = p.objects.find((o) => o.id === curveSkinDrag!.objectId);
          if (hit && skinObj) {
            const localPos = worldToCurveLocal(hit.pos, skinObj);
            if (curveSkinDrag.kind === 'node' && curveSkinDrag.nodeId) {
              p.onLiveMoveCurveSkinNode?.(curveSkinDrag.objectId, curveSkinDrag.nodeId, localPos);
            } else if (curveSkinDrag.segId) {
              p.onLiveMoveCurveSkinHandle?.(
                curveSkinDrag.objectId,
                curveSkinDrag.segId,
                curveSkinDrag.kind === 'handle-outA' ? 'outA' : 'inB',
                localPos
              );
            }
          }
          e.preventDefault();
          return;
        }
        if (curveDrawPointerId === e.pointerId) {
          const settings = p.curveToolSettings ?? {
            surfaceSnap: true,
            surfaceOffset: 0.015,
            profile: 'round' as const,
            depth: 0.06,
            cyclic: false,
          };
          const hit = raycastCurveSurface(e.clientX, e.clientY, settings.surfaceSnap, settings.surfaceOffset);
          if (hit) {
            const prev = curveDrawRawPts[curveDrawRawPts.length - 1];
            const dist = prev
              ? Math.hypot(hit.pos[0] - prev.pos[0], hit.pos[1] - prev.pos[1], hit.pos[2] - prev.pos[2])
              : 1;
            if (dist >= 0.025) {
              curveDrawRawPts.push(hit);
              updateCurveDrawPreview();
              requestRender();
            }
          }
          e.preventDefault();
          return;
        }
        if (curveDragPoint && curveDragPoint.pointerId === e.pointerId) {
          const movedDist = Math.hypot(
            e.clientX - curveDragPoint.startX,
            e.clientY - curveDragPoint.startY
          );
          if (movedDist > 4) curveDragPoint.didMove = true;

          const settings = p.curveToolSettings ?? {
            surfaceSnap: true,
            surfaceOffset: 0.015,
            profile: 'round' as const,
            depth: 0.06,
            cyclic: false,
          };
          const useSurfaceSnap = curveDragPoint.kind === 'anchor' ? settings.surfaceSnap : false;
          const hit = raycastCurveSurface(
            e.clientX,
            e.clientY,
            useSurfaceSnap,
            settings.surfaceOffset,
            curveDragPoint.dragPlane
          );
          const curveObj = p.objects.find((o) => o.id === curveDragPoint!.objectId);
          if (hit && curveObj) {
            const localPos = worldToCurveLocal(hit.pos, curveObj);
            if (curveDragPoint.kind === 'anchor') {
              p.onLiveMoveCurvePoint?.(curveDragPoint.objectId, curveDragPoint.pointId, localPos, hit.normal);
            } else if (curveDragPoint.kind === 'handle-in' || curveDragPoint.kind === 'handle-out') {
              p.onLiveMoveCurveHandle?.(
                curveDragPoint.objectId,
                curveDragPoint.pointId,
                curveDragPoint.kind === 'handle-in' ? 'in' : 'out',
                localPos,
                curveDragPoint.breakTangent
              );
            } else if (curveDragPoint.kind === 'convert-drag' && curveDragPoint.didMove) {
              p.onLiveConvertCurvePointDrag?.(curveDragPoint.objectId, curveDragPoint.pointId, localPos);
            }
          }
          e.preventDefault();
          return;
        }
        if (drawPointerId === e.pointerId && drawStart) {
          pointerNdc.x = (px / rect.width) * 2 - 1;
          pointerNdc.y = -(py / rect.height) * 2 + 1;
          raycaster.setFromCamera(pointerNdc, runtime.activeCamera);
          const point = raycaster.ray.intersectPlane(drawPlane, new THREE.Vector3());
          if (point) {
            updateDrawPreview(point);
            requestRender();
          }
          return;
        }

        if (selectionGesture?.pointerId === e.pointerId) {
          const gesture = selectionGesture;
          const dx = px - gesture.startX;
          const dy = py - gesture.startY;
          if (gesture.mode === 'rectangle') {
            const overlay = selectionRectRef.current;
            if (overlay) {
              overlay.style.left = `${Math.min(gesture.startX, px)}px`;
              overlay.style.top = `${Math.min(gesture.startY, py)}px`;
              overlay.style.width = `${Math.abs(dx)}px`;
              overlay.style.height = `${Math.abs(dy)}px`;
            }
          } else {
            const radius = 28;
            if (brushSelectRingRef.current) {
              brushSelectRingRef.current.style.left = `${px - radius}px`;
              brushSelectRingRef.current.style.top = `${py - radius}px`;
              brushSelectRingRef.current.style.opacity = '1';
            }
            mergeSelectionArea(selectionGesture, px, py, radius);
          }
          return;
        }

        if (
          p.transformMode === 'smear' &&
          !p.paintSettings.enabled &&
          !p.editMirrorPlane &&
          !p.editTransformPoint &&
          e.pointerType === 'mouse'
        ) {
          updateSmearRing(true, px, py);
        }

        if (
          runtime.smearState.active &&
          runtime.smearState.pointerId === e.pointerId &&
          runtime.smearState.workingMesh &&
          runtime.smearState.objectId
        ) {
          updateSmearRing(true, px, py);
          const st = runtime.smearState;
          const workingMesh = st.workingMesh;
          const objectId = st.objectId;
          if (!workingMesh || !objectId) return;
          const activeObj = p.objects.find((o) => o.id === objectId);
          if (!activeObj) return;

          const curCam = runtime.activeCamera;
          pointerNdc.x = (st.lastPx / rect.width) * 2 - 1;
          pointerNdc.y = -(st.lastPy / rect.height) * 2 + 1;
          raycaster.setFromCamera(pointerNdc, curCam);
          const hitPrev = raycaster.ray.intersectPlane(st.dragPlane, _vec3C);

          pointerNdc.x = (px / rect.width) * 2 - 1;
          pointerNdc.y = -(py / rect.height) * 2 + 1;
          raycaster.setFromCamera(pointerNdc, curCam);
          const hitCurr = raycaster.ray.intersectPlane(st.dragPlane, _vec3D);

          st.lastPx = px;
          st.lastPy = py;

          if (!hitPrev || !hitCurr) return;
          _vec3D.sub(_vec3C); // worldDelta
          if (_vec3D.lengthSq() < 1e-10) return;

          const activeObjOrigin = getObjectOrigin(activeObj);
          const hasMirror =
            activeObj.mirror.enabled &&
            (activeObj.mirror.axisX ||
              activeObj.mirror.axisY ||
              activeObj.mirror.axisZ);
          const mirrorEval = hasMirror
            ? applyMirrorModifierWithOrigins(
                workingMesh,
                activeObj.mirror,
                activeObjOrigin
              )
            : null;
          const candidateVerts = mirrorEval
            ? mirrorEval.mesh.vertices
            : workingMesh.vertices;

          const cageHit = runtime.cageHitMeshes.get(activeObj.id);
          const activeHit = runtime.activeHitMeshes.get(activeObj.id);
          const baseHit = runtime.baseHitMeshes.get(activeObj.id);
          const pickMesh =
            cageHit?.mesh ?? (hasMirror && activeHit ? activeHit.mesh : baseHit?.mesh ?? activeHit?.mesh);
          const checkOcclusion =
            !p.smearSettings.affectBackfaces &&
            p.shadingMode !== 'xray' &&
            Boolean(pickMesh) &&
            candidateVerts.length <= 1200;

          const cameraZoomScale = curCam instanceof THREE.OrthographicCamera
            ? curCam.zoom
            : 5 / Math.max(0.1, curCam.position.distanceTo(runtime.orbit.target));
          const radius = Math.max(12, p.smearSettings.radius * (p.smearSettings.constantScreenSize !== false ? 1 : cameraZoomScale));
          const strength = p.smearSettings.strength;
          const bestByOrig = new Map<
            number,
            { dPx: number; weight: number; sign: MirrorSign }
          >();

          for (const v of candidateVerts) {
            let origVertId: number | null = v.id;
            let sign: MirrorSign = [1, 1, 1];
            if (mirrorEval) {
              const org = mirrorEval.vertOrigins.get(v.id);
              if (!org || org.origVertId === null) continue;
              origVertId = org.origVertId;
              sign = org.sign;
              if (activeObj.mirror.lockMirroredSide && isMirroredSign(sign)) continue;
            }

            _vec3A.set(v.pos[0], v.pos[1], v.pos[2]);
            _vec3B.copy(_vec3A).project(curCam);
            if (_vec3B.z < -1 || _vec3B.z > 1) continue;

            const sx = ((_vec3B.x + 1) / 2) * rect.width;
            const sy = ((-_vec3B.y + 1) / 2) * rect.height;
            const dPx = Math.hypot(sx - px, sy - py);
            if (dPx > radius) continue;

            if (checkOcclusion && pickMesh) {
              const vNdc = new THREE.Vector2(_vec3B.x, _vec3B.y);
              raycaster.setFromCamera(vNdc, curCam);
              const depthDist = raycaster.ray.origin.distanceTo(_vec3A);
              const occHits = raycaster.intersectObject(pickMesh, false);
              if (occHits.length > 0 && occHits[0].distance < depthDist - 0.08) {
                continue;
              }
            }

            const t = 1 - dPx / radius;
            const weight = t * t * (3 - 2 * t) * strength;
            const prevBest = bestByOrig.get(origVertId);
            if (!prevBest || dPx < prevBest.dPx) {
              bestByOrig.set(origVertId, { dPx, weight, sign });
            }
          }

          if (bestByOrig.size > 0) {
            const vMap = getVertMap(workingMesh);
            const beforeMap = st.beforeMesh ? getVertMap(st.beforeMesh) : vMap;
            let changed = false;
            for (const [origId, info] of bestByOrig.entries()) {
              const v = vMap.get(origId);
              if (!v) continue;
              const beforePos = beforeMap.get(origId)?.pos ?? v.pos;
              const candidatePos: Vec3 = [
                v.pos[0] + _vec3D.x * info.weight * info.sign[0],
                v.pos[1] + _vec3D.y * info.weight * info.sign[1],
                v.pos[2] + _vec3D.z * info.weight * info.sign[2],
              ];
              const shrinkClampedPos = st.shrinkwrapSurface
                ? clampVertexShrinkwrapOutside(
                    v.pos,
                    candidatePos,
                    st.shrinkwrapSurface,
                    st.shrinkwrapOffset
                  )
                : candidatePos;
              const clampedPos = clampVertexMirrorCrossing(
                beforePos,
                shrinkClampedPos,
                activeObj.mirror,
                activeObjOrigin
              );
              if (
                clampedPos[0] !== v.pos[0] ||
                clampedPos[1] !== v.pos[1] ||
                clampedPos[2] !== v.pos[2]
              ) {
                v.pos = clampedPos;
                changed = true;
              }
            }
            if (changed) {
              st.moved = true;
              p.onLiveMeshChange(objectId, cloneMeshData(workingMesh));
              requestRender();
            }
          }
          return;
        }

        if (
          !runtime.paintState.painting ||
          runtime.paintState.pointerId !== e.pointerId ||
          !runtime.paintState.objectId
        ) {
          return;
        }
        const hitEntry = runtime.activeHitMeshes.get(runtime.paintState.objectId);
        if (!hitEntry) return;
        pointerNdc.x = (px / rect.width) * 2 - 1;
        pointerNdc.y = -(py / rect.height) * 2 + 1;
        raycaster.setFromCamera(pointerNdc, runtime.activeCamera);
        const hits = raycaster.intersectObject(hitEntry.mesh, false);
        if (hits.length > 0 && hits[0].uv) {
          const uv: [number, number] = [hits[0].uv.x, hits[0].uv.y];
          const prev = runtime.paintState.lastUv ?? uv;
          drawBrushSegment(runtime.paintState.objectId, prev, uv);
          runtime.paintState.lastUv = uv;
          requestRender();
        } else {
          runtime.paintState.lastUv = null;
        }
      };

      const finishPaintStroke = () => {
        if (!runtime.paintState.painting) return;
        const objId = runtime.paintState.objectId;
        runtime.paintState.painting = false;
        runtime.paintState.lastUv = null;
        runtime.paintState.pointerId = null;
        orbit.enabled = true;
        if (objId) {
          const entry = runtime.paintCanvases.get(objId);
          if (entry) {
            const url = entry.canvas.toDataURL('image/png');
            entry.syncedUrl = url;
            propsRef.current.onCommitTexture(objId, url);
          }
        }
      };

      const onPointerUp = (e: PointerEvent) => {
        activePointers = Math.max(0, activePointers - 1);
        if (propsRef.current.bevelGesturePhase !== 'idle') {
          e.preventDefault(); bevelPointers.delete(e.pointerId);
          if(bevelPointers.size===0){orbit.enabled=true;if(bevelHadTwoPointers)propsRef.current.onBevelGestureStepComplete();bevelHadTwoPointers=false;bevelPinchLast=0;bevelSegmentTravel=0;}
          return;
        }
        if (slidePointer && slidePointer.id === e.pointerId) {
          slidePointer = null;
          orbit.enabled = true;
          return;
        }
        if (propsRef.current.navigationOnly) {
          if (runtime.smearState.active) finishSmearStroke();
          if (runtime.paintState.painting) finishPaintStroke();
          if (selectionGesture) {
            orbit.enabled = selectionGesture.previousOrbitEnabled;
            selectionGesture = null;
          }
          if (drawPointerId === e.pointerId) {
            resetDrawStateInternal();
            propsRef.current.onDrawSequenceStepChange(1);
            requestRender();
          }
          if (selectionRectRef.current) selectionRectRef.current.style.opacity = '0';
          if (brushSelectRingRef.current) brushSelectRingRef.current.style.opacity = '0';
          return;
        }
        if (curveSkinDrawPointerId === e.pointerId) {
          const raw = curveDrawRawPts;
          const targetObjId = curveSkinDrawObjId;
          curveSkinDrawPointerId = null;
          curveSkinDrawObjId = null;
          curveDrawRawPts = [];
          clearCurveDrawPreview();
          orbit.enabled = true;
          if (renderer.domElement.hasPointerCapture(e.pointerId)) {
            renderer.domElement.releasePointerCapture(e.pointerId);
          }
          if (targetObjId && raw.length >= 2) {
            propsRef.current.onCommitCurveSkinStroke?.(targetObjId, raw);
          }
          requestRender();
          return;
        }
        if (curveSkinDrag && curveSkinDrag.pointerId === e.pointerId) {
          const finished = curveSkinDrag;
          curveSkinDrag = null;
          orbit.enabled = true;
          if (renderer.domElement.hasPointerCapture(e.pointerId)) {
            renderer.domElement.releasePointerCapture(e.pointerId);
          }
          if (finished.didMove) {
            propsRef.current.onCommitCurveSkinMove?.();
          }
          requestRender();
          return;
        }
        if (curveDrawPointerId === e.pointerId) {
          const raw = curveDrawRawPts;
          curveDrawPointerId = null;
          curveDrawRawPts = [];
          clearCurveDrawPreview();
          orbit.enabled = true;
          if (renderer.domElement.hasPointerCapture(e.pointerId)) {
            renderer.domElement.releasePointerCapture(e.pointerId);
          }
          if (raw.length >= 2) {
            const simplified = simplifyStrokePoints(raw, 0.035, 32);
            if (simplified.length >= 2) {
              propsRef.current.onCommitCurveStroke?.(simplified);
            }
          }
          requestRender();
          return;
        }
        if (curveDragPoint && curveDragPoint.pointerId === e.pointerId) {
          const finished = curveDragPoint;
          curveDragPoint = null;
          orbit.enabled = true;
          if (renderer.domElement.hasPointerCapture(e.pointerId)) {
            renderer.domElement.releasePointerCapture(e.pointerId);
          }
          if (finished.kind === 'convert-drag' && !finished.didMove) {
            propsRef.current.onConvertCurvePoint?.(finished.objectId, finished.pointId);
          } else {
            propsRef.current.onCommitCurvePointMove?.();
          }
          requestRender();
          return;
        }
        if (drawPointerId === e.pointerId && drawStart) {
          const rect = renderer.domElement.getBoundingClientRect();
          pointerNdc.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
          pointerNdc.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
          raycaster.setFromCamera(pointerNdc, runtime.activeCamera);
          const point = raycaster.ray.intersectPlane(drawPlane, new THREE.Vector3());
          if (propsRef.current.drawModeType === 'sequence' && drawSequenceStage === 0 && point) {
            const delta = point.clone().sub(drawStart);
            if (Math.hypot(delta.dot(drawAxisX), delta.dot(drawAxisZ)) >= 0.12) {
              drawFootprintEnd = point.clone();
              // If drawing a flat plane in sequence mode, finish right after Step 1
              if (propsRef.current.drawPrimitiveType === 'plane') {
                propsRef.current.onDrawObject(
                  [drawStart.x, drawStart.y, drawStart.z],
                  [drawFootprintEnd.x, drawFootprintEnd.y, drawFootprintEnd.z],
                  [drawNormal.x, drawNormal.y, drawNormal.z],
                  [drawAxisX.x, drawAxisX.y, drawAxisX.z],
                  [drawAxisZ.x, drawAxisZ.y, drawAxisZ.z],
                  0.05
                );
                resetDrawStateInternal();
                propsRef.current.onDrawSequenceStepChange(1);
                requestRender();
                return;
              }
              drawSequenceStage = 1;
              drawHeightStart = null;
              setSequenceHeightPlane(drawFootprintEnd);
              propsRef.current.onDrawSequenceStepChange(2);
              drawPointerId = null;
              updateDrawPreview(drawFootprintEnd);
              requestRender();
              return;
            }
          } else if (propsRef.current.drawModeType === 'sequence' && drawSequenceStage === 1 && point && drawFootprintEnd && drawHeightStart) {
            const height = Math.max(0.05, Math.abs(point.clone().sub(drawHeightStart).dot(drawNormal)));
            const footprint = drawFootprintEnd.clone().sub(drawStart);
            propsRef.current.onDrawObject(
              [drawStart.x, drawStart.y, drawStart.z],
              [drawStart.x + footprint.x, drawStart.y + footprint.y, drawStart.z + footprint.z],
              [drawNormal.x, drawNormal.y, drawNormal.z],
              [drawAxisX.x, drawAxisX.y, drawAxisX.z],
              [drawAxisZ.x, drawAxisZ.y, drawAxisZ.z],
              height
            );
          } else if (point) {
            const delta = point.clone().sub(drawStart);
            if (Math.hypot(delta.dot(drawAxisX), delta.dot(drawAxisZ)) >= 0.12) {
              propsRef.current.onDrawObject(
                [drawStart.x, drawStart.y, drawStart.z],
                [point.x, point.y, point.z],
                [drawNormal.x, drawNormal.y, drawNormal.z],
                [drawAxisX.x, drawAxisX.y, drawAxisX.z],
                [drawAxisZ.x, drawAxisZ.y, drawAxisZ.z]
              );
            }
          }
          resetDrawStateInternal();
          propsRef.current.onDrawSequenceStepChange(1);
          requestRender();
          return;
        }
        if (selectionGesture?.pointerId === e.pointerId) {
          const gesture = selectionGesture;
          selectionGesture = null;
          orbit.enabled = gesture.previousOrbitEnabled;
          const canvasRect = renderer.domElement.getBoundingClientRect();
          const endX = e.clientX - canvasRect.left;
          const endY = e.clientY - canvasRect.top;
          const moveDist = Math.hypot(endX - gesture.startX, endY - gesture.startY);
          if (selectionRectRef.current) selectionRectRef.current.style.opacity = '0';
          if (brushSelectRingRef.current) brushSelectRingRef.current.style.opacity = '0';
          if (gesture.mode === 'brush') {
            const currentProps = propsRef.current;
            if (currentProps.deleteBrushMode) {
              currentProps.onBrushDelete(Array.from(gesture.verts), Array.from(gesture.edges), Array.from(gesture.faces));
            }
            return;
          }
          if (moveDist > 6) {
            const left = Math.min(gesture.startX, endX);
            const top = Math.min(gesture.startY, endY);
            const right = Math.max(gesture.startX, endX);
            const bottom = Math.max(gesture.startY, endY);
            mergeSelectionArea(gesture, left, top, 0, { left, top, right, bottom });
            return;
          }
        }
        if (propsRef.current.drawMode) return;
        if (runtime.smearState.active) {
          finishSmearStroke();
          return;
        }
        if (runtime.paintState.painting) {
          finishPaintStroke();
          return;
        }
        if (propsRef.current.paintSettings.enabled) return;
        if (
          propsRef.current.transformMode === 'smear' &&
          !propsRef.current.editMirrorPlane &&
          !propsRef.current.loopCutPickMode &&
          !propsRef.current.curveBoundPickActive
        ) {
          return;
        }
        if (!e.isPrimary || multiTouchOccurred || runtime.dragState.dragging || transform.dragging) {
          return;
        }
        const moveDist = Math.hypot(e.clientX - downX, e.clientY - downY);
        const elapsed = performance.now() - downTime;
        if (moveDist > 10 || elapsed > 450) return;

        const rect = renderer.domElement.getBoundingClientRect();
        const px = e.clientX - rect.left;
        const py = e.clientY - rect.top;
        pointerNdc.x = (px / rect.width) * 2 - 1;
        pointerNdc.y = -(py / rect.height) * 2 + 1;

        const p = propsRef.current;
        const activeObj = p.objects.find((o) => o.id === p.activeObjectId);

        const curCam = runtime.activeCamera;

        // Blender-style eyedropper curve picker: intercept viewport tap to pick any Curve object
        if (p.curveBoundPickActive && p.onPickCurveBoundObject) {
          raycaster.setFromCamera(pointerNdc, curCam);
          const curveMeshes: THREE.Object3D[] = [];
          const meshToCurveId = new Map<THREE.Object3D, string>();
          for (const obj of p.objects) {
            if (!obj.visible || !isCurveObject(obj)) continue;
            const entry = runtime.activeHitMeshes.get(obj.id);
            if (entry) {
              curveMeshes.push(entry.mesh);
              meshToCurveId.set(entry.mesh, obj.id);
            }
          }
          if (curveMeshes.length > 0) {
            const hits = raycaster
              .intersectObjects(curveMeshes, false)
              .filter((h) => !isPointHiddenByClip([h.point.x, h.point.y, h.point.z], p.hideVolume));
            if (hits.length > 0) {
              const hitId = meshToCurveId.get(hits[0].object) ?? null;
              if (hitId) {
                p.onPickCurveBoundObject(hitId);
                return;
              }
            }
          }

          // Fallback: generous 2D screen-space distance to visible curve polylines (works when curve geometry is OFF)
          const projA = new THREE.Vector3();
          const projB = new THREE.Vector3();
          let bestCurveId: string | null = null;
          let bestDistPx = 30;
          for (const obj of p.objects) {
            if (!obj.visible || !isCurveObject(obj) || !obj.curveData) continue;
            const samples = sampleCurve({
              ...obj.curveData,
              resolution: Math.max(obj.curveData.resolution ?? 12, 16),
            });
            if (samples.length === 0) continue;
            const worldPts = samples.map((s) => curveLocalToWorld(s.pos, obj));
            if (obj.curveData.cyclic && worldPts.length > 2) {
              worldPts.push(worldPts[0]);
            }
            for (let i = 0; i < worldPts.length; i++) {
              const wa = worldPts[i];
              if (isPointHiddenByClip(wa, p.hideVolume)) continue;
              projA.set(wa[0], wa[1], wa[2]).project(curCam);
              if (projA.z < -1 || projA.z > 1) continue;
              const ax = (projA.x * 0.5 + 0.5) * rect.width;
              const ay = (-projA.y * 0.5 + 0.5) * rect.height;
              if (i === worldPts.length - 1 || worldPts.length === 1) {
                const d = Math.hypot(px - ax, py - ay);
                if (d < bestDistPx) {
                  bestDistPx = d;
                  bestCurveId = obj.id;
                }
              } else {
                const wb = worldPts[i + 1];
                if (isPointHiddenByClip(wb, p.hideVolume)) continue;
                projB.set(wb[0], wb[1], wb[2]).project(curCam);
                if (projB.z < -1 || projB.z > 1) continue;
                const bx = (projB.x * 0.5 + 0.5) * rect.width;
                const by = (-projB.y * 0.5 + 0.5) * rect.height;
                const dx = bx - ax;
                const dy = by - ay;
                const lenSq = dx * dx + dy * dy;
                const t = lenSq > 1e-6 ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / lenSq)) : 0;
                const d = Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
                if (d < bestDistPx) {
                  bestDistPx = d;
                  bestCurveId = obj.id;
                }
              }
            }
          }
          p.onPickCurveBoundObject(bestCurveId);
          return;
        }

        // Prioritize picking bones & IK handles when Rig is visible in Object/Group/Bone mode (or when Rig drawer is open)
        if (
          p.rigMode &&
          runtime.rigPickables.length > 0 &&
          (p.selectionMode === 'object' ||
            p.selectionMode === 'group' ||
            p.selectionMode === 'bone' ||
            p.rigDrawerOpen)
        ) {
          raycaster.setFromCamera(pointerNdc, curCam);
          const pickObjs = runtime.rigPickables.map((entry) => entry.object);
          const hits = raycaster.intersectObjects(pickObjs, false);
          if (hits.length > 0) {
            // In Object/Group Mode, never select an individual bone; select the whole armature (or its group via App handler).
            const isWholeArmaturePick =
              p.selectionMode === 'object' || p.selectionMode === 'group';
            const ikHit = !isWholeArmaturePick
              ? hits.find((h) => {
                  const entry = runtime.rigPickables.find((rp) => rp.object === h.object);
                  return entry && (entry.selection.kind === 'ikTarget' || entry.selection.kind === 'ikPole');
                })
              : undefined;
            const chosenObj = (ikHit ?? hits[0]).object;
            const chosen = runtime.rigPickables.find((rp) => rp.object === chosenObj);
            if (chosen) {
              if (isWholeArmaturePick && chosen.selection) {
                p.onSelectRig({
                  kind: 'armature',
                  armatureId: chosen.selection.armatureId,
                });
              } else {
                p.onSelectRig(chosen.selection);
              }
              return;
            }
          }
        }
        if (p.selectionMode === 'bone') {
          return;
        }

        if (p.selectionMode === 'object' || p.selectionMode === 'group') {
          // Never exit or switch out of curveSkin edit mode by clicking in the viewport.
          if (p.curveSkinEditMode) {
            return;
          }
          raycaster.setFromCamera(pointerNdc, curCam);
          const targets: THREE.Object3D[] = [];
          const meshToId = new Map<THREE.Object3D, string>();
          for (const [id, entry] of runtime.activeHitMeshes.entries()) {
            const obj = p.objects.find((o) => o.id === id);
            if (!obj || isInternalObject(obj)) continue;
            targets.push(entry.mesh);
            meshToId.set(entry.mesh, id);
          }
          const hits = raycaster
            .intersectObjects(targets, false)
            .filter((h) => !isPointHiddenByClip([h.point.x, h.point.y, h.point.z], p.hideVolume));
          if (hits.length > 0) {
            const hitId = meshToId.get(hits[0].object);
            if (hitId) p.onSelectObject(hitId, e.shiftKey || p.multiSelect ? { multi: true } : undefined);
          } else if (!e.shiftKey && !p.multiSelect) {
            // Empty-space taps clear Object Mode selection; keep other modes untouched.
            p.onDeselectObject();
          }
          return;
        }

        if (!activeObj || !activeObj.visible) return;
        const baseHit = runtime.baseHitMeshes.get(activeObj.id);
        const cageHit = runtime.cageHitMeshes.get(activeObj.id);
        const activeHit = runtime.activeHitMeshes.get(activeObj.id);
        const mirrorEval = runtime.mirrorEvalByObj.get(activeObj.id);
        const hasMirrorEval = Boolean(
          mirrorEval &&
            activeObj.mirror.enabled &&
            (activeObj.mirror.axisX || activeObj.mirror.axisY || activeObj.mirror.axisZ)
        );
        const pickMesh = cageHit?.mesh ?? (hasMirrorEval && activeHit ? activeHit.mesh : baseHit?.mesh);

        if (p.selectionMode === 'face') {
          const hitEntry = cageHit ?? (hasMirrorEval ? activeHit : baseHit);
          if (!hitEntry) return;
          raycaster.setFromCamera(pointerNdc, curCam);
          const hits = raycaster
            .intersectObject(hitEntry.mesh, false)
            .filter((h) => !isPointHiddenByClip([h.point.x, h.point.y, h.point.z], p.hideVolume));
          if (hits.length > 0 && hits[0].faceIndex != null) {
            const rawFaceId = hitEntry.triToFaceId[hits[0].faceIndex];
            if (rawFaceId !== undefined) {
              let fId = rawFaceId;
              let pickedSign: MirrorSign = [1, 1, 1];
              if (hasMirrorEval && mirrorEval) {
                const org = mirrorEval.faceOrigins.get(rawFaceId);
                if (org) {
                  if (activeObj.mirror.lockMirroredSide && isMirroredSign(org.sign)) return;
                  fId = org.origFaceId;
                  pickedSign = [org.sign[0], org.sign[1], org.sign[2]];
                }
              }
              runtime.mirrorPickSign = pickedSign;

              if (p.selectionToolMode === 'shortestPath' && p.selectedFaces.length > 0) {
                const startFace = p.selectedFaces[p.selectedFaces.length - 1];
                const path = findShortestFacePath(activeObj.mesh, startFace, fId);
                const merged = [...p.selectedFaces.filter((id) => !path.includes(id)), ...path];
                p.onUpdateSelection([], [], merged);
              } else if (p.multiSelect || e.shiftKey) {
                const exists = p.selectedFaces.includes(fId);
                const next = exists
                  ? p.selectedFaces.filter((id) => id !== fId)
                  : [...p.selectedFaces, fId];
                p.onUpdateSelection([], [], next);
              } else {
                p.onUpdateSelection([], [], [fId]);
              }
            }
          } else {
            runtime.mirrorPickSign = [1, 1, 1];
            p.onUpdateSelection([], [], []);
          }
          return;
        }

        if (p.selectionMode === 'vertex') {
          // Screen-space touch-friendly picking within 30px radius (supports mirrored halves)
          const thresholdPx = 30;
          let bestVertId: number | null = null;
          let bestSign: MirrorSign = [1, 1, 1];
          let bestScore = Infinity;

          const candidateVerts =
            runtime.cageMeshByObj.get(activeObj.id)?.vertices ??
            (hasMirrorEval && mirrorEval
              ? mirrorEval.mesh.vertices
              : activeObj.mesh.vertices);

          for (const v of candidateVerts) {
            let origVertId: number | null = v.id;
            let vSign: MirrorSign = [1, 1, 1];
            if (hasMirrorEval && mirrorEval) {
              const org = mirrorEval.vertOrigins.get(v.id);
              if (!org || org.origVertId === null) continue;
              if (activeObj.mirror.lockMirroredSide && isMirroredSign(org.sign)) continue;
              origVertId = org.origVertId;
              vSign = org.sign;
            }

            _vec3A.set(v.pos[0], v.pos[1], v.pos[2]);
            if (isPointHiddenByClip([_vec3A.x, _vec3A.y, _vec3A.z], p.hideVolume)) continue;
            _vec3B.copy(_vec3A).project(curCam);
            if (_vec3B.z < -1 || _vec3B.z > 1) continue;
            const sx = ((_vec3B.x + 1) / 2) * rect.width;
            const sy = ((-_vec3B.y + 1) / 2) * rect.height;
            const dPx = Math.hypot(sx - px, sy - py);
            if (dPx <= thresholdPx) {
              if (pickMesh) {
                const vNdc = new THREE.Vector2(_vec3B.x, _vec3B.y);
                raycaster.setFromCamera(vNdc, curCam);
                const depthDist = raycaster.ray.origin.distanceTo(_vec3A);
                if (p.shadingMode !== 'xray') {
                  const occHits = raycaster.intersectObject(pickMesh, false);
                  if (occHits.length > 0 && occHits[0].distance < depthDist - 0.08) {
                    continue;
                  }
                }
              }
              const score = dPx + (_vec3B.z + 1) * 2.5;
              if (score < bestScore) {
                bestScore = score;
                bestVertId = origVertId;
                bestSign = [vSign[0], vSign[1], vSign[2]];
              }
            }
          }

          if (bestVertId !== null) {
            runtime.mirrorPickSign = bestSign;
            if (p.selectionToolMode === 'shortestPath' && p.selectedVerts.length > 0) {
              const startVert = p.selectedVerts[p.selectedVerts.length - 1];
              const path = findShortestVertexPath(activeObj.mesh, startVert, bestVertId);
              const merged = [...p.selectedVerts.filter((id) => !path.includes(id)), ...path];
              p.onUpdateSelection(merged, [], []);
            } else if (p.multiSelect || e.shiftKey) {
              const exists = p.selectedVerts.includes(bestVertId);
              const next = exists
                ? p.selectedVerts.filter((id) => id !== bestVertId)
                : [...p.selectedVerts, bestVertId];
              p.onUpdateSelection(next, [], []);
            } else {
              p.onUpdateSelection([bestVertId], [], []);
            }
          } else {
            runtime.mirrorPickSign = [1, 1, 1];
            p.onUpdateSelection([], [], []);
          }
          return;
        }

        if (p.selectionMode === 'edge') {
          const baseEdgeMap = getEdgeMap(activeObj.mesh);
          const candidateMesh =
            hasMirrorEval && mirrorEval ? mirrorEval.mesh : activeObj.mesh;
          const edgeMap = getEdgeMap(candidateMesh);
          const vertMap = getVertMap(candidateMesh);
          const thresholdPx = 26;
          let bestEdgeKey: EdgeKey | null = null;
          let bestSign: MirrorSign = [1, 1, 1];
          let bestScore = Infinity;

          for (const edge of edgeMap.values()) {
            const vA = vertMap.get(edge.a);
            const vB = vertMap.get(edge.b);
            if (!vA || !vB) continue;

            let origKey = edge.key;
            let eSign: MirrorSign = [1, 1, 1];
            if (hasMirrorEval && mirrorEval) {
              const orgA = mirrorEval.vertOrigins.get(edge.a);
              const orgB = mirrorEval.vertOrigins.get(edge.b);
              if (!orgA || !orgB || orgA.origVertId === null || orgB.origVertId === null ||
                (activeObj.mirror.lockMirroredSide && (isMirroredSign(orgA.sign) || isMirroredSign(orgB.sign)))) {
                continue;
              }
              origKey = makeEdgeKey(orgA.origVertId, orgB.origVertId);
              if (!baseEdgeMap.has(origKey)) continue;
              eSign = [
                orgA.sign[0] !== 1 ? orgA.sign[0] : orgB.sign[0],
                orgA.sign[1] !== 1 ? orgA.sign[1] : orgB.sign[1],
                orgA.sign[2] !== 1 ? orgA.sign[2] : orgB.sign[2],
              ];
            }

            _vec3A.set(vA.pos[0], vA.pos[1], vA.pos[2]).project(curCam);
            _vec3B.set(vB.pos[0], vB.pos[1], vB.pos[2]).project(curCam);
            if (_vec3A.z > 1 && _vec3B.z > 1) continue;

            const ax = ((_vec3A.x + 1) / 2) * rect.width;
            const ay = ((-_vec3A.y + 1) / 2) * rect.height;
            const bx = ((_vec3B.x + 1) / 2) * rect.width;
            const by = ((-_vec3B.y + 1) / 2) * rect.height;

            const dPx = distPointToSegment2D(px, py, ax, ay, bx, by);
            if (dPx <= thresholdPx) {
              const mx = (vA.pos[0] + vB.pos[0]) / 2;
              const my = (vA.pos[1] + vB.pos[1]) / 2;
              const mz = (vA.pos[2] + vB.pos[2]) / 2;
              if (isPointHiddenByClip([mx, my, mz], p.hideVolume)) continue;
              const midWorld = new THREE.Vector3(mx, my, mz);
              const midProj = midWorld.clone().project(curCam);

              if (p.shadingMode !== 'xray' && pickMesh) {
                raycaster.setFromCamera(new THREE.Vector2(midProj.x, midProj.y), curCam);
                const rayDist = raycaster.ray.origin.distanceTo(midWorld);
                const occHits = raycaster.intersectObject(pickMesh, false);
                if (occHits.length > 0 && occHits[0].distance < rayDist - 0.12) {
                  continue;
                }
              }

              const score = dPx + (midProj.z + 1) * 2.0;
              if (score < bestScore) {
                bestScore = score;
                bestEdgeKey = origKey;
                bestSign = [eSign[0], eSign[1], eSign[2]];
              }
            }
          }

          if (bestEdgeKey !== null) {
            runtime.mirrorPickSign = bestSign;
            if (p.loopCutPickMode) {
              p.onPickLoopCutEdge(bestEdgeKey);
              return;
            }
            const pickedEdges = p.loopSelect
              ? findEdgeLoop(activeObj.mesh, bestEdgeKey)
              : [bestEdgeKey];

            if (p.selectionToolMode === 'shortestPath' && p.selectedEdges.length > 0) {
              const startEdge = p.selectedEdges[p.selectedEdges.length - 1];
              const path = findShortestEdgePath(activeObj.mesh, startEdge, bestEdgeKey);
              const merged = [...p.selectedEdges.filter((ek) => !path.includes(ek)), ...path];
              p.onUpdateSelection([], merged, []);
            } else if (p.multiSelect || e.shiftKey) {
              const set = new Set(p.selectedEdges);
              const allPresent = pickedEdges.every((ek) => set.has(ek));
              if (allPresent) {
                pickedEdges.forEach((ek) => set.delete(ek));
              } else {
                pickedEdges.forEach((ek) => set.add(ek));
              }
              p.onUpdateSelection([], Array.from(set), []);
            } else {
              p.onUpdateSelection([], pickedEdges, []);
            }
          } else if (!p.loopCutPickMode) {
            runtime.mirrorPickSign = [1, 1, 1];
            p.onUpdateSelection([], [], []);
          }
        }
      };

      const onPointerCancel = () => {
        activePointers = 0;
        if (propsRef.current.bevelGesturePhase !== 'idle') { bevelPointers.clear(); bevelHadTwoPointers=false; bevelSegmentTravel=0; orbit.enabled=true; return; }
        if (slidePointer) { slidePointer = null; orbit.enabled = true; }
        if (selectionGesture) {
          orbit.enabled = selectionGesture.previousOrbitEnabled;
          selectionGesture = null;
        }
        if (selectionRectRef.current) selectionRectRef.current.style.opacity = '0';
        if (brushSelectRingRef.current) brushSelectRingRef.current.style.opacity = '0';
        resetDrawStateInternal();
        propsRef.current.onDrawSequenceStepChange(1);
        finishPaintStroke();
        finishSmearStroke();
        requestRender();
      };
      const onPointerLeave = () => {
        updateSmearRing(false);
      };

      renderer.domElement.addEventListener('pointerdown', onPointerDown);
      renderer.domElement.addEventListener('pointermove', onPointerMove);
      renderer.domElement.addEventListener('pointerup', onPointerUp);
      renderer.domElement.addEventListener('pointercancel', onPointerCancel);
      renderer.domElement.addEventListener('pointerleave', onPointerLeave);

      const onContextLost = (ev: Event) => {
        ev.preventDefault();
        setContextLost(true);
      };
      const onContextRestored = () => {
        setContextLost(false);
        requestRender();
      };
      renderer.domElement.addEventListener('webglcontextlost', onContextLost);
      renderer.domElement.addEventListener('webglcontextrestored', onContextRestored);

      const resizeObserver = new ResizeObserver(() => {
        const w = container.clientWidth || 1;
        const h = container.clientHeight || 1;
        const nextAspect = w / h;
        perspCamera.aspect = nextAspect;
        perspCamera.updateProjectionMatrix();

        const frustumH = orthoCamera.top - orthoCamera.bottom;
        orthoCamera.left = (-frustumH * nextAspect) / 2;
        orthoCamera.right = (frustumH * nextAspect) / 2;
        orthoCamera.updateProjectionMatrix();

        renderer.setSize(w, h, false);
        transform.setSize(window.innerWidth < 768 ? 1.3 : 1.05);
        requestRender();
      });
      resizeObserver.observe(container);

      if (!isSoftwareGl) {
        renderer.compile(scene, activeCamera);
      }
      requestRender();

      return () => {
        cancelAnimationFrame(frameId);
        clearTimeout(frameId);
        resizeObserver.disconnect();
        clearCurveDrawPreview();
        renderer.domElement.removeEventListener('pointerdown', onPointerDown);
        renderer.domElement.removeEventListener('pointermove', onPointerMove);
        renderer.domElement.removeEventListener('pointerup', onPointerUp);
        renderer.domElement.removeEventListener('pointercancel', onPointerCancel);
        renderer.domElement.removeEventListener('pointerleave', onPointerLeave);
        fixedGizmoOverlay.remove();
        container.removeEventListener('pointerdown', onCursorContainerPointerDown, true);
        window.removeEventListener('pointermove', onCursorWindowPointerMove);
        window.removeEventListener('pointerup', finishCursorPointer);
        window.removeEventListener('pointercancel', finishCursorPointer);
        window.removeEventListener('blur', resetCursorPointers);
        virtualCursorTether.remove();
        virtualMagnetLine.remove();
        virtualCursorOverlay.remove();
        virtualMagnetRing.remove();
        virtualMagnetPoolLayer.remove();
        virtualMouseOverlay.remove();
        axisLockBanner.remove();
        window.removeEventListener('pointermove', onSnapTrackPointer);
        snapGuideLine.remove();
        snapTargetMarker.remove();
        snapHudBadge.remove();
        virtualCursorApiRef.current = null;
        renderer.domElement.removeEventListener('webglcontextlost', onContextLost);
        renderer.domElement.removeEventListener('webglcontextrestored', onContextRestored);
        orbit.dispose();
        transform.dispose();
        comboTransformA.dispose();
        comboTransformB.dispose();
        for (const entry of runtime.texCache.values()) {
          entry.tex.dispose();
        }
        for (const pEntry of runtime.paintCanvases.values()) {
          pEntry.tex.dispose();
        }
        drawPreview.geometry.dispose();
        (drawPreview.material as THREE.Material).dispose();
        rectPlaneGeom.dispose();
        rectOutlineGeom.dispose();
        circlePlaneGeom.dispose();
        circleOutlineGeom.dispose();
        baseFillMat.dispose();
        baseLineMat.dispose();
        outlineMaskTarget.dispose();
        outlineMaskMat.dispose();
        outlineQuadGeo.dispose();
        outlineQuadMat.dispose();
        renderer.dispose();
        if (renderer.domElement.parentNode === container) {
          container.removeChild(renderer.domElement);
        }
        runtimeRef.current = null;
      };
    }, []);

    useEffect(() => {
      const rt = runtimeRef.current;
      if (!rt) return;
      rt.orbit.enabled = props.bevelGesturePhase !== 'idle' ? false : (props.navigationOnly || !props.drawMode);
      rt.transform.enabled = !props.drawMode && !props.navigationOnly;
      if (props.navigationOnly) rt.transform.detach();
      if (!props.drawMode) rt.resetDrawState();
      rt.requestRender();
    }, [props.drawMode, props.drawModeType, props.navigationOnly, props.bevelGesturePhase]);

    // 2. Sync Scene Objects, Selection Overlays, Mirror Planes, and Transform Gizmo
    useEffect(() => {
      const rt = runtimeRef.current;
      if (!rt) return;

      // Clear previous object meshes & overlays cleanly
      const disposeGroup = (grp: THREE.Group) => {
        while (grp.children.length > 0) {
          const child = grp.children[0];
          grp.remove(child);
          child.traverse((node) => {
            if ((node as THREE.Mesh).geometry) {
              (node as THREE.Mesh).geometry.dispose();
            }
            const mat = (node as THREE.Mesh).material;
            if (Array.isArray(mat)) mat.forEach((m) => m.dispose());
            else if (mat) mat.dispose();
          });
        }
      };

      disposeGroup(rt.objectsGroup);
      disposeGroup(rt.overlayGroup);
      disposeGroup(rt.mirrorGuideGroup);
      rt.activeHitMeshes.clear();
      rt.baseHitMeshes.clear();
      rt.cageHitMeshes.clear();
      rt.cageMeshByObj.clear();
      rt.shrinkwrapTargetByObj.clear();
      rt.mirrorEvalByObj.clear();
      rt.skinnedBindings = [];
      rt.animatedObjectBindings.clear();
      rt.vertInstanced = null;
      rt.vertRenderMeta = [];
      rt.lastVertDisplayKey = '';
      rt.silhouetteState = null;
      rt.secondarySilhouetteStates = [];
      rt.screenOutlineTargetMesh = null;
      rt.secondaryOutlineTargetMeshes = [];
      rt.groupOutlineTargetMeshes = [];
      rt.emptyGroupsByObjId.clear();
      rt.curveGroupsByObjId.clear();
      rt.curvePointHits = [];
      rt.curveHandleHits = [];
      rt.curveSkinNodeHits = [];
      rt.curveSkinHandleHits = [];
      rt.curveScaledMarkers = [];
      rt.lastCurveMarkerKey = '';
      if (rt.lockedMirrorOutlineMesh) {
        rt.lockedMirrorOutlineMesh.geometry.dispose();
        rt.lockedMirrorOutlineMesh = null;
      }

      const hideClip = buildThreeClippingPlanes(props.hideVolume);
      if (props.hideVolume && props.hideVolume.mode !== 'off') {
        const hv = props.hideVolume;
        const hvGroup = new THREE.Group();
        hvGroup.position.set(hv.position[0], hv.position[1], hv.position[2]);
        hvGroup.rotation.set(
          (hv.rotation[0] * Math.PI) / 180,
          (hv.rotation[1] * Math.PI) / 180,
          (hv.rotation[2] * Math.PI) / 180,
          'XYZ'
        );
        if (hv.mode === 'plane') {
          const pGeo = new THREE.PlaneGeometry(14, 14, 14, 14);
          pGeo.rotateX(-Math.PI / 2);
          const pMat = new THREE.MeshBasicMaterial({
            color: hv.invert ? 0xf59e0b : 0x22d3ee,
            transparent: true,
            opacity: 0.1,
            side: THREE.DoubleSide,
            depthWrite: false,
          });
          hvGroup.add(new THREE.Mesh(pGeo, pMat));
          const gridGeo = new THREE.EdgesGeometry(new THREE.PlaneGeometry(14, 14).rotateX(-Math.PI / 2));
          hvGroup.add(
            new THREE.LineSegments(
              gridGeo,
              new THREE.LineBasicMaterial({ color: hv.invert ? 0xfbbf24 : 0x67e8f9, transparent: true, opacity: 0.65 })
            )
          );
          const arrowDir = hv.invert ? -1 : 1;
          const arrowPts = [
            new THREE.Vector3(0, 0, 0),
            new THREE.Vector3(0, arrowDir * 0.7, 0),
          ];
          hvGroup.add(
            new THREE.Line(
              new THREE.BufferGeometry().setFromPoints(arrowPts),
              new THREE.LineBasicMaterial({ color: hv.invert ? 0xfbbf24 : 0x22d3ee })
            )
          );
        } else {
          const sx = Math.max(0.1, Math.abs(hv.scale[0]) * 2);
          const sy = Math.max(0.1, Math.abs(hv.scale[1]) * 2);
          const sz = Math.max(0.1, Math.abs(hv.scale[2]) * 2);
          const bGeo = new THREE.BoxGeometry(sx, sy, sz);
          const bMat = new THREE.MeshBasicMaterial({
            color: hv.invert ? 0xf59e0b : 0x22d3ee,
            transparent: true,
            opacity: 0.08,
            side: THREE.DoubleSide,
            depthWrite: false,
          });
          hvGroup.add(new THREE.Mesh(bGeo, bMat));
          const eGeo = new THREE.EdgesGeometry(bGeo);
          hvGroup.add(
            new THREE.LineSegments(
              eGeo,
              new THREE.LineBasicMaterial({ color: hv.invert ? 0xfbbf24 : 0x67e8f9, transparent: true, opacity: 0.85 })
            )
          );
        }
        rt.mirrorGuideGroup.add(hvGroup);
      }

      const objectsById = new Map(props.objects.map((o) => [o.id, o]));
      const collectionsById = new Map((props.collections ?? []).map((c) => [c.id, c]));
      const objectGroupsById = new Map((props.objectGroups ?? []).map((g) => [g.id, g]));
      const selectedObjSet = new Set(
        props.selectedObjectIds && props.selectedObjectIds.length > 0
          ? props.selectedObjectIds
          : props.activeObjectId
            ? [props.activeObjectId]
            : []
      );

      for (const obj of props.objects) {
        if (!isObjectEffectivelyVisible(obj, objectsById, collectionsById, objectGroupsById)) continue;
        const isActive = obj.id === props.activeObjectId;
        const isSecondarySelected = !isActive && selectedObjSet.has(obj.id);

        if (isEmptyObject(obj)) {
          const origin = getObjectOrigin(obj);
          const rot = obj.emptyRotation ?? [0, 0, 0];
          const sc = obj.emptyScale ?? [1, 1, 1];
          const size = Math.max(0.05, obj.emptySize ?? 0.35);
          const display = obj.emptyDisplay ?? 'axes';
          const emptyGroup = new THREE.Group();
          emptyGroup.position.set(origin[0], origin[1], origin[2]);
          emptyGroup.rotation.set(rot[0], rot[1], rot[2]);
          emptyGroup.scale.set(sc[0], sc[1], sc[2]);

          const isInSelectedGroup = Boolean(props.selectedGroupId && obj.groupId === props.selectedGroupId);
          const isGreenGroup =
            isInSelectedGroup &&
            (props.selectionMode === 'object' || (props.selectionMode === 'group' && !isActive));
          const isAnySelected = isActive || isSecondarySelected || isGreenGroup;
          const accentHex = isGreenGroup
            ? 0x22c55e
            : isActive
              ? 0xf59e0b
              : isSecondarySelected
                ? 0xfde68a
                : obj.ikLink?.role === 'target'
                  ? 0x22d3ee
                  : obj.ikLink?.role === 'pole'
                    ? 0xf472b6
                    : new THREE.Color(obj.color || '#cbd5e1').getHex();

          if (display === 'diamond') {
            const dGeo = new THREE.OctahedronGeometry(size, 0);
            const dFill = new THREE.Mesh(
              dGeo,
              new THREE.MeshBasicMaterial({
                color: accentHex,
                transparent: true,
                opacity: isAnySelected ? 0.55 : 0.32,
                depthTest: false,
              })
            );
            dFill.renderOrder = 24;
            emptyGroup.add(dFill);
            const dWire = new THREE.LineSegments(
              new THREE.EdgesGeometry(dGeo),
              new THREE.LineBasicMaterial({
                color: isSecondarySelected ? 0xffffff : isActive ? 0xfef3c7 : accentHex,
                transparent: true,
                opacity: 0.95,
                depthTest: false,
              })
            );
            dWire.renderOrder = 25;
            emptyGroup.add(dWire);
          } else if (display === 'sphere') {
            const segs = 24;
            const ringPts = (plane: 'xy' | 'xz' | 'yz') => {
              const pts: THREE.Vector3[] = [];
              for (let i = 0; i <= segs; i++) {
                const a = (i / segs) * Math.PI * 2;
                const c = Math.cos(a) * size;
                const s = Math.sin(a) * size;
                if (plane === 'xy') pts.push(new THREE.Vector3(c, s, 0));
                else if (plane === 'xz') pts.push(new THREE.Vector3(c, 0, s));
                else pts.push(new THREE.Vector3(0, c, s));
              }
              return pts;
            };
            const ringMat = new THREE.LineBasicMaterial({
              color: isActive ? 0xfef3c7 : accentHex,
              transparent: true,
              opacity: 0.92,
              depthTest: false,
            });
            for (const pl of ['xy', 'xz', 'yz'] as const) {
              const rLine = new THREE.Line(
                new THREE.BufferGeometry().setFromPoints(ringPts(pl)),
                ringMat.clone()
              );
              rLine.renderOrder = 25;
              emptyGroup.add(rLine);
            }
            ringMat.dispose();
            const dot = new THREE.Mesh(
              new THREE.SphereGeometry(Math.max(0.014, size * 0.22), 8, 6),
              new THREE.MeshBasicMaterial({ color: accentHex, depthTest: false })
            );
            dot.renderOrder = 26;
            emptyGroup.add(dot);
          } else {
            // Classic Blender Plain Axes Empty (Red X, Green Y, Blue Z — amber highlight when active)
            const axesMat = new THREE.LineBasicMaterial({
              vertexColors: true,
              transparent: true,
              opacity: isActive ? 1.0 : 0.85,
              depthTest: false,
            });
            const positions = new Float32Array([
              -size, 0, 0,  size, 0, 0,
              0, -size, 0,  0, size, 0,
              0, 0, -size,  0, 0, size,
            ]);
            const rx = isActive ? [0.98, 0.75, 0.14] : [0.94, 0.27, 0.27];
            const gy = isActive ? [0.98, 0.75, 0.14] : [0.2, 0.83, 0.6];
            const bz = isActive ? [0.98, 0.75, 0.14] : [0.38, 0.65, 0.98];
            const colors = new Float32Array([
              ...rx, ...rx,
              ...gy, ...gy,
              ...bz, ...bz,
            ]);
            const axesGeo = new THREE.BufferGeometry();
            axesGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
            axesGeo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
            const axesLines = new THREE.LineSegments(axesGeo, axesMat);
            axesLines.renderOrder = 25;
            emptyGroup.add(axesLines);

            const centerDot = new THREE.Mesh(
              new THREE.SphereGeometry(Math.max(0.016, size * 0.09), 8, 6),
              new THREE.MeshBasicMaterial({
                color: isActive ? 0xf59e0b : 0xf8fafc,
                depthTest: false,
              })
            );
            centerDot.renderOrder = 26;
            emptyGroup.add(centerDot);
          }

          // Invisible hit proxy sphere so Empties are effortless to tap/click on mobile & desktop
          const hitProxy = new THREE.Mesh(
            new THREE.SphereGeometry(Math.max(0.11, size * 0.95), 10, 8),
            new THREE.MeshBasicMaterial({ visible: false })
          );
          emptyGroup.add(hitProxy);
          rt.objectsGroup.add(emptyGroup);
          rt.emptyGroupsByObjId.set(obj.id, {
            group: emptyGroup,
            baseOrigin: [...origin] as Vec3,
            baseRot: [...rot] as Vec3,
            baseScale: [...sc] as Vec3,
          });
          rt.activeHitMeshes.set(obj.id, { mesh: hitProxy, triToFaceId: [] });
          continue;
        }

        if (isCurveSkinObject(obj) && obj.curveSkinData) {
          const sd = obj.curveSkinData;
          const cOrigin = getObjectOrigin(obj);
          const cRot = getObjectRotation(obj);
          const cScale = getObjectScale(obj);
          const skinGroup = new THREE.Group();
          skinGroup.position.set(cOrigin[0], cOrigin[1], cOrigin[2]);
          skinGroup.rotation.set(cRot[0], cRot[1], cRot[2]);
          skinGroup.scale.set(cScale[0], cScale[1], cScale[2]);

          const nodeMap = getCurveSkinNodeMap(sd);
          const showControls = Boolean(isActive && props.curveSkinEditMode);
          const selNodeId = isActive ? props.selectedCurveSkinNodeId : null;
          const selSegId = isActive ? props.selectedCurveSkinSegmentId : null;

          // Render every Bezier branch segment
          for (const seg of sd.segments) {
            const samples = sampleCurveSkinSegment(sd, seg, sd.resolution);
            if (samples.length < 2) continue;
            const isSelSeg = seg.id === selSegId;
            const pts3 = samples.map((s) => new THREE.Vector3(s.pos[0], s.pos[1], s.pos[2]));

            const lineGeo = new THREE.BufferGeometry().setFromPoints(pts3);
            const lineMat = new THREE.LineBasicMaterial({
              color: isSelSeg ? 0xffffff : isActive ? 0xfbbf24 : 0x94a3b8,
              transparent: true,
              opacity: isSelSeg ? 1 : isActive ? 0.92 : 0.65,
              depthTest: !isSelSeg && !showControls,
            });
            const segLine = new THREE.Line(lineGeo, lineMat);
            segLine.renderOrder = isSelSeg ? 28 : 22;
            skinGroup.add(segLine);

            // Bold orange tubular highlight around selected stick line (unmistakable on mobile)
            if (isSelSeg) {
              const curve3 = new THREE.CatmullRomCurve3(pts3);
              const hlGeo = new THREE.TubeGeometry(curve3, Math.max(8, Math.min(36, samples.length)), 0.02, 6, false);
              const hlMat = new THREE.MeshBasicMaterial({
                color: 0xf97316,
                transparent: true,
                opacity: 0.9,
                depthTest: false,
              });
              const hlMesh = new THREE.Mesh(hlGeo, hlMat);
              hlMesh.renderOrder = 26;
              skinGroup.add(hlMesh);
            }

            // Small midpoint emerald dot when segment already has a skin mesh attached
            if (seg.attachedObjectId) {
              const mid = samples[Math.floor(samples.length / 2)].pos;
              const badge = new THREE.Mesh(
                new THREE.SphereGeometry(0.018, 8, 6),
                new THREE.MeshBasicMaterial({ color: 0x34d399, depthTest: false })
              );
              badge.position.set(mid[0], mid[1], mid[2]);
              badge.renderOrder = 27;
              skinGroup.add(badge);
            }
          }

          if (showControls) {
            const ptGeo = new THREE.SphereGeometry(0.032, 10, 8);
            const junctionGeo = new THREE.SphereGeometry(0.042, 12, 8);
            const cornerGeo = new THREE.BoxGeometry(0.056, 0.056, 0.056);
            const hitGeo = new THREE.SphereGeometry(0.095, 8, 6);
            const handleKnobGeo = new THREE.SphereGeometry(0.023, 10, 8);
            const handleHitGeo = new THREE.SphereGeometry(0.08, 8, 6);

            const invScale: Vec3 = [
              1 / Math.max(1e-4, Math.abs(cScale[0])),
              1 / Math.max(1e-4, Math.abs(cScale[1])),
              1 / Math.max(1e-4, Math.abs(cScale[2])),
            ];
            const registerMarker = (mesh: THREE.Mesh) => {
              rt.curveScaledMarkers.push({
                mesh,
                parentGroup: skinGroup,
                invScale,
              });
            };

            // Render Bezier handles for selected node's incident segments or selected segment
            for (const seg of sd.segments) {
              const na = nodeMap.get(seg.a);
              const nb = nodeMap.get(seg.b);
              if (!na || !nb) continue;
              const showOutA = seg.id === selSegId || seg.a === selNodeId;
              const showInB = seg.id === selSegId || seg.b === selNodeId;

              const drawHandle = (anchor: Vec3, handle: Vec3, which: 'outA' | 'inB', broken?: boolean) => {
                const stemColor = broken ? 0xfb7185 : 0x38bdf8;
                const knobColor = broken ? 0xfda4af : 0x7dd3fc;
                const stemGeo = new THREE.BufferGeometry().setFromPoints([
                  new THREE.Vector3(anchor[0], anchor[1], anchor[2]),
                  new THREE.Vector3(handle[0], handle[1], handle[2]),
                ]);
                const stem = new THREE.Line(
                  stemGeo,
                  new THREE.LineBasicMaterial({ color: stemColor, transparent: true, opacity: 0.9, depthTest: false })
                );
                stem.renderOrder = 27;
                skinGroup.add(stem);

                const knob = new THREE.Mesh(
                  handleKnobGeo,
                  new THREE.MeshBasicMaterial({ color: knobColor, depthTest: false })
                );
                knob.position.set(handle[0], handle[1], handle[2]);
                knob.renderOrder = 30;
                skinGroup.add(knob);
                registerMarker(knob);

                const hHit = new THREE.Mesh(handleHitGeo, new THREE.MeshBasicMaterial({ visible: false }));
                hHit.position.set(handle[0], handle[1], handle[2]);
                skinGroup.add(hHit);
                registerMarker(hHit);
                rt.curveSkinHandleHits.push({ mesh: hHit, objectId: obj.id, segId: seg.id, which });
              };

              if (showOutA) drawHandle(na.pos, seg.handleOutA, 'outA', seg.brokenA);
              if (showInB) drawHandle(nb.pos, seg.handleInB, 'inB', seg.brokenB);
            }

            // Render anchor & junction nodes
            for (const node of sd.nodes) {
              const deg = getCurveSkinNodeDegree(sd, node.id);
              const isJunction = deg >= 3;
              const isSel = node.id === selNodeId;
              const color = isSel ? 0x38bdf8 : isJunction ? 0x10b981 : 0xfbbf24;
              const geo = node.corner ? cornerGeo : isJunction ? junctionGeo : ptGeo;
              const marker = new THREE.Mesh(
                geo,
                new THREE.MeshBasicMaterial({ color, depthTest: false })
              );
              marker.position.set(node.pos[0], node.pos[1], node.pos[2]);
              marker.renderOrder = isSel ? 31 : 29;
              skinGroup.add(marker);
              registerMarker(marker);

              const hitMesh = new THREE.Mesh(hitGeo, new THREE.MeshBasicMaterial({ visible: false }));
              hitMesh.position.set(node.pos[0], node.pos[1], node.pos[2]);
              skinGroup.add(hitMesh);
              registerMarker(hitMesh);
              rt.curveSkinNodeHits.push({ mesh: hitMesh, objectId: obj.id, nodeId: node.id });
            }
          }

          rt.objectsGroup.add(skinGroup);
          rt.curveGroupsByObjId.set(obj.id, skinGroup);
          if (rt.curveScaledMarkers.length > 0) {
            rt.lastCurveMarkerKey = '';
            rt.updateCurveMarkerSizes(rt.activeCamera);
          }

          // Invisible proxy hit meshes for object-mode selection
          if (sd.segments.length > 0) {
            const proxyGroup = new THREE.Group();
            for (const seg of sd.segments) {
              const samples = sampleCurveSkinSegment(sd, seg, 8);
              if (samples.length < 2) continue;
              const c3 = new THREE.CatmullRomCurve3(
                samples.map((s) => new THREE.Vector3(s.pos[0], s.pos[1], s.pos[2]))
              );
              const proxyGeo = new THREE.TubeGeometry(c3, Math.min(20, Math.max(6, samples.length)), 0.08, 5, false);
              const proxyMesh = new THREE.Mesh(proxyGeo, new THREE.MeshBasicMaterial({ visible: false }));
              proxyGroup.add(proxyMesh);
            }
            skinGroup.add(proxyGroup);
            const firstMesh = proxyGroup.children[0] as THREE.Mesh | undefined;
            if (firstMesh) {
              rt.activeHitMeshes.set(obj.id, { mesh: firstMesh, triToFaceId: [] });
            }
          }
          continue;
        }

        if (isCurveObject(obj) && obj.curveData) {
          const cOrigin = getObjectOrigin(obj);
          const cRot = getObjectRotation(obj);
          const cScale = getObjectScale(obj);
          const curveGroup = new THREE.Group();
          curveGroup.position.set(cOrigin[0], cOrigin[1], cOrigin[2]);
          curveGroup.rotation.set(cRot[0], cRot[1], cRot[2]);
          curveGroup.scale.set(cScale[0], cScale[1], cScale[2]);

          const samples = sampleCurve(obj.curveData);
          const hasSolidMesh = Boolean(obj.curveData.geometry.enabled && obj.mesh.vertices.length > 0);
          const showControls = Boolean(isActive && (props.curveEditMode || !hasSolidMesh));

          if (samples.length >= 2) {
            const linePts = samples.map((s) => new THREE.Vector3(s.pos[0], s.pos[1], s.pos[2]));
            const lineGeo = new THREE.BufferGeometry().setFromPoints(linePts);
            const lineMat = new THREE.LineBasicMaterial({
              color: isActive ? 0xf59e0b : isSecondarySelected ? 0xfde68a : 0x38bdf8,
              transparent: true,
              opacity: isActive ? 1 : 0.72,
              depthTest: !showControls,
            });
            const splineLine = new THREE.Line(lineGeo, lineMat);
            splineLine.renderOrder = showControls ? 26 : 12;
            curveGroup.add(splineLine);
          }

          if (showControls) {
            const isBezier = obj.curveData.type === 'bezier';
            const pts = obj.curveData.points;
            const cyclic = Boolean(obj.curveData.cyclic && pts.length >= 3);
            const ptGeo = new THREE.SphereGeometry(0.03, 10, 8);
            const cornerGeo = new THREE.BoxGeometry(0.052, 0.052, 0.052);
            const hitGeo = new THREE.SphereGeometry(0.085, 8, 6);
            const handleKnobGeo = new THREE.SphereGeometry(0.022, 10, 8);
            const handleHitGeo = new THREE.SphereGeometry(0.075, 8, 6);

            const invCurveScale: Vec3 = [
              1 / Math.max(1e-4, Math.abs(cScale[0])),
              1 / Math.max(1e-4, Math.abs(cScale[1])),
              1 / Math.max(1e-4, Math.abs(cScale[2])),
            ];
            const registerCurveMarker = (mesh: THREE.Mesh) => {
              rt.curveScaledMarkers.push({
                mesh,
                parentGroup: curveGroup,
                invScale: invCurveScale,
              });
            };

            pts.forEach((pt, idx) => {
              const isFirst = idx === 0;
              const isLast = idx === pts.length - 1;
              const h = isBezier ? getAutoBezierHandles(pts, idx, cyclic) : null;
              const hasIn = Boolean(h && Math.hypot(h.handleIn[0], h.handleIn[1], h.handleIn[2]) > 1e-3);
              const hasOut = Boolean(h && Math.hypot(h.handleOut[0], h.handleOut[1], h.handleOut[2]) > 1e-3);
              const isCorner = isBezier && !hasIn && !hasOut;

              // Photoshop-style Bezier handle bars & round tangent knobs
              if (isBezier && h && props.curveEditMode) {
                const stemColor = pt.handleBroken ? 0xfb7185 : 0x38bdf8;
                const knobColor = pt.handleBroken ? 0xfda4af : 0x7dd3fc;
                const addHandle = (which: 'in' | 'out', offset: Vec3) => {
                  const hx = pt.pos[0] + offset[0];
                  const hy = pt.pos[1] + offset[1];
                  const hz = pt.pos[2] + offset[2];
                  const stemGeo = new THREE.BufferGeometry().setFromPoints([
                    new THREE.Vector3(pt.pos[0], pt.pos[1], pt.pos[2]),
                    new THREE.Vector3(hx, hy, hz),
                  ]);
                  const stemLine = new THREE.Line(
                    stemGeo,
                    new THREE.LineBasicMaterial({
                      color: stemColor,
                      transparent: true,
                      opacity: 0.9,
                      depthTest: false,
                    })
                  );
                  stemLine.renderOrder = 27;
                  curveGroup.add(stemLine);

                  const knob = new THREE.Mesh(
                    handleKnobGeo,
                    new THREE.MeshBasicMaterial({
                      color: knobColor,
                      depthTest: false,
                    })
                  );
                  knob.position.set(hx, hy, hz);
                  knob.renderOrder = 29;
                  curveGroup.add(knob);
                  registerCurveMarker(knob);

                  const hHit = new THREE.Mesh(
                    handleHitGeo,
                    new THREE.MeshBasicMaterial({ visible: false })
                  );
                  hHit.position.set(hx, hy, hz);
                  curveGroup.add(hHit);
                  registerCurveMarker(hHit);
                  rt.curveHandleHits.push({
                    mesh: hHit,
                    objectId: obj.id,
                    pointId: pt.id,
                    which,
                  });
                };
                if (hasIn) addHandle('in', h.handleIn);
                if (hasOut) addHandle('out', h.handleOut);
              }

              const ptMat = new THREE.MeshBasicMaterial({
                color: isFirst ? 0x34d399 : isLast ? 0xf472b6 : 0xfbbf24,
                depthTest: false,
              });
              const anchorMesh = new THREE.Mesh(isCorner ? cornerGeo : ptGeo, ptMat);
              anchorMesh.position.set(pt.pos[0], pt.pos[1], pt.pos[2]);
              anchorMesh.renderOrder = 28;
              curveGroup.add(anchorMesh);
              registerCurveMarker(anchorMesh);

              const hitMesh = new THREE.Mesh(hitGeo, new THREE.MeshBasicMaterial({ visible: false }));
              hitMesh.position.set(pt.pos[0], pt.pos[1], pt.pos[2]);
              curveGroup.add(hitMesh);
              registerCurveMarker(hitMesh);
              rt.curvePointHits.push({ mesh: hitMesh, objectId: obj.id, pointId: pt.id, pointIndex: idx });
            });
          }

          rt.objectsGroup.add(curveGroup);
          rt.curveGroupsByObjId.set(obj.id, curveGroup);
          if (rt.curveScaledMarkers.length > 0) {
            rt.lastCurveMarkerKey = '';
            rt.updateCurveMarkerSizes(rt.activeCamera);
          }

          if (!hasSolidMesh) {
            if (samples.length >= 2) {
              const c3 = new THREE.CatmullRomCurve3(
                samples.map((s) => new THREE.Vector3(s.pos[0], s.pos[1], s.pos[2])),
                Boolean(obj.curveData.cyclic && obj.curveData.points.length >= 3)
              );
              const proxyGeo = new THREE.TubeGeometry(c3, Math.min(48, Math.max(8, samples.length)), 0.08, 6, false);
              const proxyMesh = new THREE.Mesh(proxyGeo, new THREE.MeshBasicMaterial({ visible: false }));
              curveGroup.add(proxyMesh);
              rt.activeHitMeshes.set(obj.id, { mesh: proxyMesh, triToFaceId: [] });
            }
            continue;
          }
        }

        const hiddenVertexIds = getHiddenVertexIds(
          obj.mesh,
          obj.vertexGroups,
          obj.activeVertexGroupCollectionId,
          obj.vertexGroupCollections
        );
        const displayMesh = filterVisibleFacesMesh(
          obj.mesh,
          obj.vertexGroups,
          obj.activeVertexGroupCollectionId,
          obj.vertexGroupCollections
        );
        const displayObject = displayMesh === obj.mesh ? obj : { ...obj, mesh: displayMesh };
        const evalStack = evaluateObjectModifiers(displayObject, props.objects, undefined, props.armatures);
        const hasMirror = evalStack.hasMirror;
        const mirrorEval = evalStack.mirrorEval;
        if (mirrorEval) {
          rt.mirrorEvalByObj.set(obj.id, mirrorEval);
        }

        // Compute selected face/edge IDs across base & mirrored cage
        let displaySelectedFaces: number[] = [];
        let displaySelectedEdges: EdgeKey[] = [];
        if (isActive && props.selectionMode === 'face') {
          if (hasMirror && mirrorEval) {
            const selFaceSet = new Set(props.selectedFaces);
            displaySelectedFaces = mirrorEval.mesh.faces
              .filter((f) => {
                const org = mirrorEval.faceOrigins.get(f.id);
                return org && selFaceSet.has(org.origFaceId) &&
                  !(obj.mirror.lockMirroredSide && isMirroredSign(org.sign));
              })
              .map((f) => f.id);
          } else {
            displaySelectedFaces = props.selectedFaces;
          }
        } else if (isActive && props.selectionMode === 'edge') {
          if (hasMirror && mirrorEval) {
            const selEdgeSet = new Set(props.selectedEdges);
            const dispEdgeMap = getEdgeMap(mirrorEval.mesh);
            for (const edge of dispEdgeMap.values()) {
              const orgA = mirrorEval.vertOrigins.get(edge.a)?.origVertId;
              const orgB = mirrorEval.vertOrigins.get(edge.b)?.origVertId;
              const signA = mirrorEval.vertOrigins.get(edge.a)?.sign;
              const signB = mirrorEval.vertOrigins.get(edge.b)?.sign;
              if (orgA != null && orgB != null &&
                !(obj.mirror.lockMirroredSide && signA && signB && (isMirroredSign(signA) || isMirroredSign(signB)))) {
                const origKey = makeEdgeKey(orgA, orgB);
                if (selEdgeSet.has(origKey)) {
                  displaySelectedEdges.push(edge.key);
                }
              }
            }
          } else {
            displaySelectedEdges = props.selectedEdges;
          }
        }

        // Build base/cage geometry (after Mirror, and Shrinkwrap if active so edit overlays stay outside target)
        const rawCageMesh = mirrorEval ? mirrorEval.mesh : displayMesh;
        const cageMeshData =
          evalStack.hasShrinkwrap && evalStack.shrinkwrapCageMesh
            ? evalStack.shrinkwrapCageMesh
            : rawCageMesh;
        rt.cageMeshByObj.set(obj.id, cageMeshData);
        if (evalStack.hasShrinkwrap && evalStack.shrinkwrapTargetMesh) {
          rt.shrinkwrapTargetByObj.set(obj.id, evalStack.shrinkwrapTargetMesh);
        }
        const cageBuilt = buildThreeGeometries(
          cageMeshData,
          evalStack.hasPostMirrorModifiers ? false : obj.smoothShading,
          isActive && props.selectionMode === 'face' ? displaySelectedFaces : [],
          isActive && props.selectionMode === 'edge' ? displaySelectedEdges : []
        );

        const objOrigin = getObjectOrigin(obj);
        const objRot = getObjectRotation(obj);
        const objScale = getObjectScale(obj);
        const hasObjTransform = !isIdentityObjectTransform(objRot, objScale);
        const objPivotMat = buildObjectPivotMatrix(objOrigin, objRot, objScale);
        const applyObjPivot = (target: THREE.Object3D) => {
          target.matrixAutoUpdate = false;
          target.matrix.copy(objPivotMat);
          target.matrixWorldNeedsUpdate = true;
        };

        const hitMat = new THREE.MeshBasicMaterial({
          visible: false,
          side: THREE.DoubleSide,
        });
        const cageHitMesh = new THREE.Mesh(cageBuilt.solidGeo.clone(), hitMat);
        if (hasObjTransform) applyObjPivot(cageHitMesh);
        rt.overlayGroup.add(cageHitMesh);
        rt.cageHitMeshes.set(obj.id, {
          mesh: cageHitMesh,
          triToFaceId: cageBuilt.triToFaceId,
        });
        rt.baseHitMeshes.set(obj.id, {
          mesh: cageHitMesh,
          triToFaceId: cageBuilt.triToFaceId,
        });

        // Optional Bone Weight Heatmap when rig weight preview is active
        const armCfg = getArmatureModifierConfig(obj);
        const boundArm =
          evalStack.hasArmature && evalStack.armatureId
            ? props.armatures.find((a) => a.id === evalStack.armatureId)
            : undefined;
        let weightColorsByVertId: Map<number, [number, number, number]> | undefined;
        if (
          boundArm &&
          boundArm.showWeights &&
          props.rigSelection?.kind === 'bone' &&
          props.rigSelection.armatureId === boundArm.id
        ) {
          const selBoneId = props.rigSelection.boneId;
          const weightsMap =
            armCfg.weights && Object.keys(armCfg.weights).length > 0
              ? armCfg.weights
              : computeAutoSkinWeights(
                  evalStack.preArmatureMesh,
                  boundArm,
                  armCfg.autoWeightFalloff
                );
          weightColorsByVertId = new Map();
          for (const v of evalStack.preArmatureMesh.vertices) {
            const entry = weightsMap[v.id]?.find((e) => e.boneId === selBoneId);
            weightColorsByVertId.set(v.id, weightToHeatColor(entry?.weight ?? 0));
          }
        }

        // Build final evaluated display geometry (Mirror -> Subdivide -> Smooth -> Shrinkwrap -> Armature)
        const displayBuilt = evalStack.hasPostMirrorModifiers
          ? buildThreeGeometries(evalStack.mesh, obj.smoothShading, [], [], weightColorsByVertId)
          : cageBuilt;

        // Ensure per-object Paint CanvasTexture exists when textureDataUrl is set or painting active
        const needsPaintMap = Boolean(obj.textureDataUrl) || (isActive && props.paintSettings.enabled);
        let paintEntry = rt.paintCanvases.get(obj.id);
        if (needsPaintMap) {
          if (!paintEntry) {
            const canvas = document.createElement('canvas');
            canvas.width = 512;
            canvas.height = 512;
            const ctx = canvas.getContext('2d')!;
            ctx.fillStyle = obj.color;
            ctx.fillRect(0, 0, 512, 512);
            const tex = new THREE.CanvasTexture(canvas);
            tex.colorSpace = THREE.SRGBColorSpace;
            tex.anisotropy = rt.renderer.capabilities.getMaxAnisotropy();
            paintEntry = {
              canvas,
              ctx,
              tex,
              syncedUrl: undefined,
              baseColor: obj.color,
            };
            rt.paintCanvases.set(obj.id, paintEntry);
          }
          paintEntry.baseColor = obj.color;
          if (obj.textureDataUrl && paintEntry.syncedUrl !== obj.textureDataUrl) {
            paintEntry.syncedUrl = obj.textureDataUrl;
            const targetEntry = paintEntry;
            const img = new Image();
            img.onload = () => {
              targetEntry.ctx.clearRect(0, 0, 512, 512);
              targetEntry.ctx.drawImage(img, 0, 0, 512, 512);
              targetEntry.tex.needsUpdate = true;
              rt.requestRender();
            };
            img.src = obj.textureDataUrl;
          } else if (!obj.textureDataUrl && paintEntry.syncedUrl) {
            paintEntry.syncedUrl = undefined;
            paintEntry.ctx.fillStyle = obj.color;
            paintEntry.ctx.fillRect(0, 0, 512, 512);
            paintEntry.tex.needsUpdate = true;
          }
        }

        const useMap = Boolean(obj.textureDataUrl) || (isActive && props.paintSettings.enabled);
        const materialGraph = evaluateMaterialGraph(obj);
        if (
          materialGraph.map ||
          materialGraph.alpha ||
          materialGraph.bump ||
          materialGraph.normalMap ||
          materialGraph.roughnessMap ||
          materialGraph.metalnessMap ||
          materialGraph.aoMap ||
          materialGraph.displacementMap
        ) {
          applyTextureProjection(displayBuilt.solidGeo, materialGraph.uvMapping);
        }
        const textureLoader = new THREE.TextureLoader();
        const nodeColorTexture = materialGraph.map
          ? textureLoader.load(materialGraph.map, () => {
              rt.requestRender();
            })
          : null;
        if (nodeColorTexture) {
          nodeColorTexture.colorSpace = THREE.SRGBColorSpace;
          applyTextureVectorTransform(nodeColorTexture, materialGraph.textureTransform);
        }
        const useMapAlphaCutout = Boolean(
          materialGraph.alphaSourceIsAlphaChannel &&
          nodeColorTexture &&
          materialGraph.alpha &&
          materialGraph.alpha === materialGraph.map
        );
        if (useMapAlphaCutout && nodeColorTexture) {
          nodeColorTexture.wrapS = THREE.ClampToEdgeWrapping;
          nodeColorTexture.wrapT = THREE.ClampToEdgeWrapping;
          nodeColorTexture.needsUpdate = true;
        }
        const alphaMaskTexture =
          materialGraph.alpha && !useMapAlphaCutout
            ? textureLoader.load(materialGraph.alpha)
            : null;
        const bumpMapTexture = materialGraph.bump ? textureLoader.load(materialGraph.bump) : null;
        const normalMapTexture = materialGraph.normalMap ? textureLoader.load(materialGraph.normalMap) : null;
        const roughnessMapTexture = materialGraph.roughnessMap ? textureLoader.load(materialGraph.roughnessMap) : null;
        const metalnessMapTexture = materialGraph.metalnessMap ? textureLoader.load(materialGraph.metalnessMap) : null;
        const aoMapTexture = materialGraph.aoMap ? textureLoader.load(materialGraph.aoMap) : null;
        const displacementMapTexture = materialGraph.displacementMap ? textureLoader.load(materialGraph.displacementMap) : null;
        if (normalMapTexture) {
          normalMapTexture.colorSpace = THREE.NoColorSpace;
          applyTextureVectorTransform(normalMapTexture, materialGraph.normalTransform);
        }
        if (alphaMaskTexture) {
          alphaMaskTexture.colorSpace = THREE.NoColorSpace;
          applyTextureVectorTransform(alphaMaskTexture, materialGraph.alphaTransform);
        }
        if (bumpMapTexture) {
          bumpMapTexture.colorSpace = THREE.NoColorSpace;
          applyTextureVectorTransform(bumpMapTexture, materialGraph.bumpTransform);
        }
        if (roughnessMapTexture) {
          roughnessMapTexture.colorSpace = THREE.NoColorSpace;
          applyTextureVectorTransform(roughnessMapTexture, materialGraph.roughnessTransform);
        }
        if (metalnessMapTexture) {
          metalnessMapTexture.colorSpace = THREE.NoColorSpace;
          applyTextureVectorTransform(metalnessMapTexture, materialGraph.metalnessTransform);
        }
        if (aoMapTexture) {
          aoMapTexture.colorSpace = THREE.NoColorSpace;
          aoMapTexture.channel = 0;
          applyTextureVectorTransform(aoMapTexture, materialGraph.aoTransform);
        }
        if (displacementMapTexture) {
          displacementMapTexture.colorSpace = THREE.NoColorSpace;
          applyTextureVectorTransform(displacementMapTexture, materialGraph.displacementTransform);
        }
        const nodeShader = !weightColorsByVertId ? compileMaterialNodeShader(obj) : null;
        const shaderActive = Boolean(nodeShader && nodeShader.active);
        if (shaderActive && nodeShader) {
          for (const slot of nodeShader.textureSlots) {
            let cached = rt.texCache.get(`node:${slot.dataUrl}`);
            if (!cached || cached.url !== slot.dataUrl) {
              const t = textureLoader.load(slot.dataUrl, () => {
                rt.requestRender();
              });
              t.colorSpace = THREE.SRGBColorSpace;
              t.wrapS = THREE.RepeatWrapping;
              t.wrapT = THREE.RepeatWrapping;
              cached = { url: slot.dataUrl, tex: t };
              rt.texCache.set(`node:${slot.dataUrl}`, cached);
            }
            nodeShader.uniforms[slot.uniformName] = { value: cached.tex };
          }
        }
        const hasAlphaCutout = useMapAlphaCutout || Boolean(alphaMaskTexture);
        const solidMat = new THREE.MeshPhysicalMaterial({
          color: new THREE.Color(
            weightColorsByVertId || shaderActive || nodeColorTexture || (useMap && paintEntry)
              ? '#ffffff'
              : materialGraph.color
          ),
          vertexColors: Boolean(weightColorsByVertId),
          map:
            weightColorsByVertId || shaderActive
              ? null
              : nodeColorTexture ?? (useMap && paintEntry ? paintEntry.tex : null),
          alphaMap: alphaMaskTexture,
          alphaTest: useMapAlphaCutout ? 0.42 : alphaMaskTexture ? 0.001 : 0,
          bumpMap: bumpMapTexture,
          bumpScale: materialGraph.bumpStrength,
          normalMap: normalMapTexture,
          normalScale: new THREE.Vector2(materialGraph.normalStrength, materialGraph.normalStrength),
          roughnessMap: roughnessMapTexture,
          roughness: roughnessMapTexture ? 1.0 : materialGraph.roughness,
          metalnessMap: metalnessMapTexture,
          metalness: metalnessMapTexture ? 1.0 : materialGraph.metallic,
          aoMap: aoMapTexture,
          aoMapIntensity: materialGraph.aoIntensity,
          displacementMap: displacementMapTexture,
          displacementScale: displacementMapTexture ? materialGraph.displacementScale : 0,
          displacementBias: displacementMapTexture ? -materialGraph.displacementScale * 0.5 : 0,
          specularIntensity: materialGraph.specular,
          emissive: new THREE.Color(
            shaderActive && nodeShader?.fragmentEmissiveBody
              ? '#000000'
              : materialGraph.emissive
          ),
          emissiveIntensity:
            shaderActive && nodeShader?.fragmentEmissiveBody
              ? 1.0
              : materialGraph.emissiveIntensity,
          side: THREE.DoubleSide,
          transparent:
            props.shadingMode === 'xray' ||
            (obj.opacity ?? 1) < 1 ||
            (Boolean(alphaMaskTexture) && !useMapAlphaCutout),
          opacity: (props.shadingMode === 'xray' ? 0.42 : 1.0) * (obj.opacity ?? 1),
          depthWrite:
            props.shadingMode !== 'xray' &&
            (obj.opacity ?? 1) >= 1 &&
            (useMapAlphaCutout || !alphaMaskTexture),
          polygonOffset: !hasAlphaCutout,
          polygonOffsetFactor: 1,
          polygonOffsetUnits: 1,
          clippingPlanes: hideClip.planes,
          clipIntersection: hideClip.clipIntersection,
        });
        if (shaderActive && nodeShader) {
          solidMat.customProgramCacheKey = () => nodeShader.cacheKey;
          solidMat.onBeforeCompile = (shader) => {
            Object.assign(shader.uniforms, nodeShader.uniforms);
            shader.vertexShader = shader.vertexShader
              .replace('#include <common>', `#include <common>\n${nodeShader.vertexPars}`)
              .replace('#include <begin_vertex>', `#include <begin_vertex>\n${nodeShader.vertexMain}`);
            shader.fragmentShader = shader.fragmentShader
              .replace('#include <common>', `#include <common>\n${nodeShader.fragmentPars}`)
              .replace('#include <color_fragment>', `#include <color_fragment>\n${nodeShader.fragmentColorBody}`);
            if (nodeShader.fragmentEmissiveBody) {
              shader.fragmentShader = shader.fragmentShader.replace(
                '#include <emissivemap_fragment>',
                `#include <emissivemap_fragment>\n${nodeShader.fragmentEmissiveBody}`
              );
            }
          };
        }

        let activeDisplayMesh: THREE.Mesh;
        if (props.shadingMode !== 'wireframe') {
          const solidMesh = new THREE.Mesh(displayBuilt.solidGeo, solidMat);
          solidMesh.castShadow = !rt.isSoftwareGl && props.shadingMode === 'solid';
          solidMesh.receiveShadow = !rt.isSoftwareGl;
          applyObjPivot(solidMesh);
          rt.objectsGroup.add(solidMesh);
          rt.activeHitMeshes.set(obj.id, {
            mesh: solidMesh,
            triToFaceId: displayBuilt.triToFaceId,
          });
          activeDisplayMesh = solidMesh;
        } else {
          const wfHitMesh = new THREE.Mesh(
            displayBuilt.solidGeo,
            new THREE.MeshBasicMaterial({ visible: false, side: THREE.DoubleSide })
          );
          applyObjPivot(wfHitMesh);
          rt.objectsGroup.add(wfHitMesh);
          rt.activeHitMeshes.set(obj.id, {
            mesh: wfHitMesh,
            triToFaceId: displayBuilt.triToFaceId,
          });
          activeDisplayMesh = wfHitMesh;
          solidMat.dispose();
          alphaMaskTexture?.dispose();
          bumpMapTexture?.dispose();
          normalMapTexture?.dispose();
          roughnessMapTexture?.dispose();
          metalnessMapTexture?.dispose();
          aoMapTexture?.dispose();
          displacementMapTexture?.dispose();
        }

        let activeWireLines: THREE.LineSegments | null = null;
        // Wireframe edges (evaluated surface + control cage overlay when modifiers active)
        const showWire =
          props.shadingMode === 'wireframe' ||
          props.shadingMode === 'xray' ||
          (isActive &&
            props.selectionMode !== 'object' &&
            props.selectionMode !== 'group' &&
            props.selectionMode !== 'bone');
        if (showWire) {
          const wireMat = new THREE.LineBasicMaterial({
            vertexColors: true,
            color: 0xffffff,
            linewidth: 1,
            transparent: true,
            opacity:
              isActive && props.selectionMode === 'edge'
                ? 1
                : props.shadingMode === 'wireframe'
                ? 0.95
                : evalStack.hasPostMirrorModifiers
                ? 0.25
                : 0.65,
            clippingPlanes: hideClip.planes,
            clipIntersection: hideClip.clipIntersection,
          });
          const wireLines = new THREE.LineSegments(
            isActive && props.selectionMode === 'edge' ? cageBuilt.wireGeo : displayBuilt.wireGeo,
            wireMat
          );
          applyObjPivot(wireLines);
          rt.objectsGroup.add(wireLines);
          if (!(isActive && props.selectionMode === 'edge')) {
            activeWireLines = wireLines;
          }

          // Use a dedicated wide-line overlay only for selected edges.
          // Unselected cage edges keep the normal one-pixel wire width.
          if (isActive && props.selectionMode === 'edge' && props.selectedEdges.length > 0) {
            const selectedPositions: number[] = [];
            const selectedEdgeSet = new Set(displaySelectedEdges);
            const selectedMesh = cageMeshData;
            const selectedVertMap = getVertMap(selectedMesh);
            for (const edge of getEdgeMap(selectedMesh).values()) {
              if (!selectedEdgeSet.has(edge.key)) continue;
              const a = selectedVertMap.get(edge.a);
              const b = selectedVertMap.get(edge.b);
              if (!a || !b) continue;
              selectedPositions.push(...a.pos, ...b.pos);
            }
            if (selectedPositions.length > 0) {
              const selectedGeometry = new LineSegmentsGeometry();
              selectedGeometry.setPositions(selectedPositions);
              const size = rt.renderer.getSize(new THREE.Vector2());
              const selectedMaterial = new LineMaterial({
                color: 0xf06e18,
                linewidth: 3,
                transparent: true,
                opacity: 1,
                depthTest: props.shadingMode !== 'xray',
              });
              selectedMaterial.resolution.set(size.x, size.y);
              const selectedLines = new LineSegments2(selectedGeometry, selectedMaterial);
              selectedLines.computeLineDistances();
              selectedLines.renderOrder = 5;
              if (hasObjTransform) applyObjPivot(selectedLines);
              rt.overlayGroup.add(selectedLines);
            }
          }

          if (
            evalStack.hasPostMirrorModifiers &&
            isActive &&
            props.selectionMode !== 'object' &&
            props.selectionMode !== 'group' &&
            props.selectionMode !== 'edge'
          ) {
            const cageLines = new THREE.LineSegments(
              cageBuilt.wireGeo,
              new THREE.LineBasicMaterial({
                color: 0x38bdf8,
                transparent: true,
                opacity: 0.6,
              })
            );
            cageLines.renderOrder = 4;
            if (hasObjTransform) applyObjPivot(cageLines);
            rt.overlayGroup.add(cageLines);
          } else if (evalStack.hasPostMirrorModifiers) {
            cageBuilt.wireGeo.dispose();
          }
        } else {
          displayBuilt.wireGeo.dispose();
          if (evalStack.hasPostMirrorModifiers) {
            cageBuilt.wireGeo.dispose();
          }
        }

        // Edge Group highlights (Mark Seam / Mark Crease / Highlight Edge)
        if (obj.edgeGroups && obj.edgeGroups.length > 0 && obj.visible) {
          const highlightedByColor = collectHighlightedEdgesByColor(obj.edgeGroups);
          if (highlightedByColor.size > 0) {
            const egVertMap = getVertMap(cageMeshData);
            const egSize = rt.renderer.getSize(new THREE.Vector2());
            for (const [colorHex, keySet] of highlightedByColor.entries()) {
              const positions: number[] = [];
              for (const ek of keySet) {
                const [aId, bId] = parseEdgeKey(ek);
                const vA = egVertMap.get(aId);
                const vB = egVertMap.get(bId);
                if (!vA || !vB) continue;
                positions.push(
                  vA.pos[0], vA.pos[1], vA.pos[2],
                  vB.pos[0], vB.pos[1], vB.pos[2]
                );
              }
              if (positions.length > 0) {
                const egGeo = new LineSegmentsGeometry();
                egGeo.setPositions(positions);
                const egMat = new LineMaterial({
                  color: new THREE.Color(colorHex).getHex(),
                  linewidth: isActive ? 3.2 : 2.2,
                  transparent: true,
                  opacity: isActive ? 0.96 : 0.72,
                  depthTest: props.shadingMode !== 'xray',
                });
                egMat.resolution.set(egSize.x, egSize.y);
                const egLines = new LineSegments2(egGeo, egMat);
                egLines.computeLineDistances();
                egLines.renderOrder = 4;
                if (hasObjTransform) applyObjPivot(egLines);
                rt.overlayGroup.add(egLines);
              }
            }
          }
        }

        // Face Group highlights (translucent polygon overlay)
        if (obj.faceGroups && obj.faceGroups.length > 0 && obj.visible) {
          const highlightedFacesByColor = collectHighlightedFacesByColor(obj.faceGroups);
          if (highlightedFacesByColor.size > 0) {
            const fgVertMap = getVertMap(cageMeshData);
            for (const [colorHex, fidSet] of highlightedFacesByColor.entries()) {
              const triPos: number[] = [];
              for (const face of cageMeshData.faces) {
                if (!fidSet.has(face.id) || face.vertIds.length < 3) continue;
                const v0 = fgVertMap.get(face.vertIds[0]);
                if (!v0) continue;
                for (let i = 1; i < face.vertIds.length - 1; i++) {
                  const v1 = fgVertMap.get(face.vertIds[i]);
                  const v2 = fgVertMap.get(face.vertIds[i + 1]);
                  if (!v1 || !v2) continue;
                  triPos.push(
                    v0.pos[0], v0.pos[1], v0.pos[2],
                    v1.pos[0], v1.pos[1], v1.pos[2],
                    v2.pos[0], v2.pos[1], v2.pos[2]
                  );
                }
              }
              if (triPos.length > 0) {
                const fgGeo = new THREE.BufferGeometry();
                fgGeo.setAttribute('position', new THREE.Float32BufferAttribute(triPos, 3));
                fgGeo.computeVertexNormals();
                const fgMat = new THREE.MeshBasicMaterial({
                  color: new THREE.Color(colorHex).getHex(),
                  transparent: true,
                  opacity: isActive ? 0.34 : 0.22,
                  side: THREE.DoubleSide,
                  depthWrite: false,
                  depthTest: props.shadingMode !== 'xray',
                  polygonOffset: true,
                  polygonOffsetFactor: -1,
                  polygonOffsetUnits: -1,
                });
                const fgMesh = new THREE.Mesh(fgGeo, fgMat);
                fgMesh.renderOrder = 3;
                if (hasObjTransform) applyObjPivot(fgMesh);
                rt.overlayGroup.add(fgMesh);
              }
            }
          }
        }

        // Geometry Nodes Curve Viewer (non-destructive debug curve overlay)
        if (evalStack.previewCurves.length > 0 && obj.visible) {
          for (const entry of evalStack.previewCurves) {
            const colorHex = new THREE.Color(entry.color || '#22d3ee').getHex();
            const lineMat = new THREE.LineBasicMaterial({
              color: colorHex,
              transparent: true,
              opacity: 0.96,
              depthTest: !entry.onTop && props.shadingMode !== 'xray',
              depthWrite: false,
            });
            const anchorPositions: number[] = [];
            const handlePositions: number[] = [];

            for (const curve of entry.curves) {
              const samples = sampleCurve(curve);
              if (samples.length >= 2) {
                const linePts: THREE.Vector3[] = [];
                for (let i = 0; i < samples.length; i++) {
                  const p = samples[i].pos;
                  linePts.push(new THREE.Vector3(p[0], p[1], p[2]));
                }
                const lineGeo = new THREE.BufferGeometry().setFromPoints(linePts);
                const lineObj = new THREE.Line(lineGeo, lineMat);
                lineObj.renderOrder = entry.onTop ? 9 : 6;
                if (hasObjTransform) applyObjPivot(lineObj);
                rt.overlayGroup.add(lineObj);
              }
              if (entry.showPoints) {
                for (const pt of curve.points) {
                  anchorPositions.push(pt.pos[0], pt.pos[1], pt.pos[2]);
                }
              }
              if (entry.showHandles && curve.type === 'bezier') {
                for (const pt of curve.points) {
                  if (pt.handleIn && Math.hypot(pt.handleIn[0], pt.handleIn[1], pt.handleIn[2]) > 1e-4) {
                    handlePositions.push(
                      pt.pos[0], pt.pos[1], pt.pos[2],
                      pt.pos[0] + pt.handleIn[0], pt.pos[1] + pt.handleIn[1], pt.pos[2] + pt.handleIn[2]
                    );
                  }
                  if (pt.handleOut && Math.hypot(pt.handleOut[0], pt.handleOut[1], pt.handleOut[2]) > 1e-4) {
                    handlePositions.push(
                      pt.pos[0], pt.pos[1], pt.pos[2],
                      pt.pos[0] + pt.handleOut[0], pt.pos[1] + pt.handleOut[1], pt.pos[2] + pt.handleOut[2]
                    );
                  }
                }
              }
            }

            if (anchorPositions.length > 0) {
              const ptGeo = new THREE.BufferGeometry();
              ptGeo.setAttribute('position', new THREE.Float32BufferAttribute(anchorPositions, 3));
              const ptMat = new THREE.PointsMaterial({
                color: colorHex,
                size: 6,
                sizeAttenuation: false,
                transparent: true,
                opacity: 0.98,
                depthTest: !entry.onTop && props.shadingMode !== 'xray',
                depthWrite: false,
              });
              const ptObj = new THREE.Points(ptGeo, ptMat);
              ptObj.renderOrder = entry.onTop ? 10 : 7;
              if (hasObjTransform) applyObjPivot(ptObj);
              rt.overlayGroup.add(ptObj);
            }

            if (handlePositions.length > 0) {
              const hGeo = new THREE.BufferGeometry();
              hGeo.setAttribute('position', new THREE.Float32BufferAttribute(handlePositions, 3));
              const hMat = new THREE.LineBasicMaterial({
                color: 0xf8fafc,
                transparent: true,
                opacity: 0.65,
                depthTest: !entry.onTop && props.shadingMode !== 'xray',
                depthWrite: false,
              });
              const hObj = new THREE.LineSegments(hGeo, hMat);
              hObj.renderOrder = entry.onTop ? 9 : 6;
              if (hasObjTransform) applyObjPivot(hObj);
              rt.overlayGroup.add(hObj);
            }
          }
        }

        // Object/Group Mode selection highlight:
        // - Members of selectedGroupId use vivid green (0x22c55e) in Object Mode (and non-active members in Group Mode).
        // - Active object uses amber (0xffa21a); 2nd+ selected objects outside a group use gold (0xffd966).
        const isInSelectedGroup = Boolean(props.selectedGroupId && obj.groupId === props.selectedGroupId);
        const showGreenGroupOutline =
          isInSelectedGroup &&
          (props.selectionMode === 'object' || (props.selectionMode === 'group' && !isActive));
        if (
          (isActive || isSecondarySelected || showGreenGroupOutline) &&
          (props.selectionMode === 'object' || props.selectionMode === 'group') &&
          obj.visible &&
          props.transformMode !== 'smear'
        ) {
          const highlightHex = showGreenGroupOutline ? 0x22c55e : isActive ? 0xffa21a : 0xffd966;
          if (props.selectionHighlightMode === 'screenOutline') {
            if (showGreenGroupOutline) {
              rt.groupOutlineTargetMeshes.push(activeDisplayMesh);
            } else if (isActive) {
              rt.screenOutlineTargetMesh = activeDisplayMesh;
            } else {
              rt.secondaryOutlineTargetMeshes.push(activeDisplayMesh);
            }
          } else {
            const viewportSize = rt.renderer.getSize(new THREE.Vector2());
            const outlineMaterial = new LineMaterial({
              color: highlightHex,
              linewidth: props.selectionHighlightMode === 'outline' ? (isActive || showGreenGroupOutline ? 3 : 2.6) : (isActive || showGreenGroupOutline ? 2.5 : 2.2),
              transparent: true,
              opacity: 1,
              depthTest: props.shadingMode !== 'xray',
              depthWrite: false,
            });
            outlineMaterial.resolution.set(viewportSize.x, viewportSize.y);

            if (props.selectionHighlightMode === 'outline') {
              const silEdges = buildSilhouetteEdgeData(displayBuilt.solidGeo);
              if (silEdges.length > 0) {
                const wideGeometry = new LineSegmentsGeometry();
                wideGeometry.setPositions([0, 0, 0, 0, 0, 0]);
                const outline = new LineSegments2(wideGeometry, outlineMaterial);
                outline.visible = false;
                outline.frustumCulled = false;
                outline.renderOrder = showGreenGroupOutline ? 6 : isActive ? 7 : 6;
                if (hasObjTransform) applyObjPivot(outline);
                rt.overlayGroup.add(outline);
                const stateEntry = {
                  line: outline,
                  edges: silEdges,
                  lastCamKey: '',
                };
                if (isActive && !showGreenGroupOutline) {
                  rt.silhouetteState = stateEntry;
                } else {
                  rt.secondarySilhouetteStates.push(stateEntry);
                }
                rt.updateSelectionOutline(rt.activeCamera);
              } else {
                outlineMaterial.dispose();
              }
            } else {
              const outlineGeometry = new THREE.EdgesGeometry(displayBuilt.solidGeo, 1);
              const outlinePositions = outlineGeometry.getAttribute('position');
              if (outlinePositions && outlinePositions.count > 0) {
                const wideGeometry = new LineSegmentsGeometry();
                wideGeometry.setPositions(Array.from(outlinePositions.array as ArrayLike<number>));
                const outline = new LineSegments2(wideGeometry, outlineMaterial);
                outline.computeLineDistances();
                outline.renderOrder = showGreenGroupOutline ? 6 : isActive ? 7 : 6;
                if (hasObjTransform) applyObjPivot(outline);
                rt.overlayGroup.add(outline);
              } else {
                outlineMaterial.dispose();
              }
              outlineGeometry.dispose();
            }
          }
        }

        // Build a dedicated mirrored-side mask geometry for the purple screen-space lock outline.
        if (isActive && hasMirror && mirrorEval && obj.mirror.lockMirroredSide) {
          const vertMap = getVertMap(mirrorEval.mesh);
          const lockedPositions: number[] = [];
          for (const face of mirrorEval.mesh.faces) {
            const origin = mirrorEval.faceOrigins.get(face.id);
            if (!origin || !isMirroredSign(origin.sign)) continue;
            const faceVerts = face.vertIds.map((id) => vertMap.get(id)).filter(Boolean);
            if (faceVerts.length < 3) continue;
            const first = faceVerts[0]!;
            for (let i = 1; i < faceVerts.length - 1; i++) {
              const second = faceVerts[i]!;
              const third = faceVerts[i + 1]!;
              lockedPositions.push(
                first.pos[0], first.pos[1], first.pos[2],
                second.pos[0], second.pos[1], second.pos[2],
                third.pos[0], third.pos[1], third.pos[2]
              );
            }
          }
          if (lockedPositions.length > 0) {
            const lockedGeo = new THREE.BufferGeometry();
            lockedGeo.setAttribute('position', new THREE.Float32BufferAttribute(lockedPositions, 3));
            lockedGeo.computeBoundingSphere();
            rt.lockedMirrorOutlineMesh = new THREE.Mesh(lockedGeo, outlineMaskMat);
            rt.lockedMirrorOutlineMesh.frustumCulled = false;
            rt.lockedMirrorOutlineMesh.matrixAutoUpdate = false;
            activeDisplayMesh.updateWorldMatrix(true, false);
            rt.lockedMirrorOutlineMesh.matrix.copy(activeDisplayMesh.matrixWorld);
            rt.lockedMirrorOutlineMesh.matrixWorld.copy(activeDisplayMesh.matrixWorld);
          }
        }

        // Active Object Overlays (Selected Faces, Selected Edges, Vertices, Mirror Guide)
        if (isActive) {
          if (
            props.selectionMode === 'face' &&
            cageBuilt.selectedFaceGeo.getAttribute('position').count > 0
          ) {
              const selFaceMesh = new THREE.Mesh(
              cageBuilt.selectedFaceGeo,
              new THREE.MeshBasicMaterial({
                color: 0xf59e0b,
                transparent: true,
                opacity: 0.48,
                side: THREE.DoubleSide,
                depthTest: props.shadingMode !== 'xray',
                clippingPlanes: hideClip.planes,
                clipIntersection: hideClip.clipIntersection,
              })
            );
            if (hasObjTransform) applyObjPivot(selFaceMesh);
            rt.overlayGroup.add(selFaceMesh);
          } else {
            cageBuilt.selectedFaceGeo.dispose();
          }

          // Edge selection color is applied directly to the existing cage wire geometry.

          // Vertex points (InstancedMesh) in vertex mode across base, mirrored, & shrinkwrapped cage
          const rawVertSource =
            hasMirror && mirrorEval
              ? cageMeshData.vertices.filter((v) => {
                  const org = mirrorEval.vertOrigins.get(v.id);
                  return org && org.origVertId !== null &&
                    !(obj.mirror.lockMirroredSide && isMirroredSign(org.sign)) &&
                    !hiddenVertexIds.has(org.origVertId);
                })
              : cageMeshData.vertices.filter((vertex) => !hiddenVertexIds.has(vertex.id));
          const vertSource =
            props.hideVolume && props.hideVolume.mode !== 'off'
              ? rawVertSource.filter((v) => {
                  if (hasObjTransform) {
                    _vec3A.set(v.pos[0], v.pos[1], v.pos[2]).applyMatrix4(objPivotMat);
                    return !isPointHiddenByClip([_vec3A.x, _vec3A.y, _vec3A.z], props.hideVolume);
                  }
                  return !isPointHiddenByClip(v.pos, props.hideVolume);
                })
              : rawVertSource;

          if (
            (props.selectionMode === 'vertex' || props.transformMode === 'smear') &&
            vertSource.length > 0
          ) {
            const vSphereGeo = new THREE.SphereGeometry(0.036, 10, 8);
            const vMat = new THREE.MeshBasicMaterial({
              depthTest: props.shadingMode !== 'xray',
            });
            const inst = new THREE.InstancedMesh(vSphereGeo, vMat, vertSource.length);
            inst.frustumCulled = false;
            inst.renderOrder = 6;
            const selVertSet = new Set(props.selectedVerts);
            const color = new THREE.Color();
            const metaList: { x: number; y: number; z: number; baseMul: number }[] = [];

            vertSource.forEach((v, idx) => {
              const origId =
                hasMirror && mirrorEval
                  ? mirrorEval.vertOrigins.get(v.id)?.origVertId ?? v.id
                  : v.id;
              const isSel = selVertSet.has(origId);
              metaList.push({
                x: v.pos[0],
                y: v.pos[1],
                z: v.pos[2],
                baseMul: isSel ? 1.45 : 1.0,
              });
              color.setHex(isSel ? 0xf59e0b : 0x94a3b8);
              inst.setColorAt(idx, color);
            });
            if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
            if (hasObjTransform) applyObjPivot(inst);
            rt.overlayGroup.add(inst);
            rt.vertInstanced = inst;
            rt.vertRenderMeta = metaList;
            rt.lastVertDisplayKey = '';
            rt.updateVertexInstances(rt.activeCamera);
            inst.computeBoundingSphere();
          }

          // Mirror Plane Visual Guides & Origin Pivot anchored at Object Transform Point
          if (obj.mirror.enabled) {
            const objOrigin = getObjectOrigin(obj);
            const [worldX, worldY, worldZ] = getMirrorWorldOffsets(
              obj.mirror,
              objOrigin
            );
            const mq = getMirrorLocalRotation(obj.mirror);
            const guideQuat = new THREE.Quaternion(mq[0], mq[1], mq[2], mq[3]);
            const localEuler = new THREE.Euler();
            const localQ = new THREE.Quaternion();
            const addPlaneGuide = (
              px: number,
              py: number,
              pz: number,
              rotX: number,
              rotY: number,
              colorHex: number
            ) => {
              const planeGeo = new THREE.PlaneGeometry(3.2, 3.2);
              const edgesGeo = new THREE.EdgesGeometry(planeGeo);
              planeGeo.dispose();
              const line = new THREE.LineSegments(
                edgesGeo,
                new THREE.LineBasicMaterial({
                  color: colorHex,
                  transparent: true,
                  opacity: props.editMirrorPlane ? 0.85 : 0.45,
                })
              );
              localEuler.set(rotX, rotY, 0);
              localQ.setFromEuler(localEuler);
              line.quaternion.copy(guideQuat).multiply(localQ);
              line.position.set(px, py, pz);
              rt.mirrorGuideGroup.add(line);
            };
            if (obj.mirror.axisX) addPlaneGuide(worldX, worldY, worldZ, 0, Math.PI / 2, 0xef4444);
            if (obj.mirror.axisY) addPlaneGuide(worldX, worldY, worldZ, Math.PI / 2, 0, 0x22c55e);
            if (obj.mirror.axisZ) addPlaneGuide(worldX, worldY, worldZ, 0, 0, 0x3b82f6);

            // Origin diamond marker at mirror plane pivot (object transform point + mirror offset)
            const pivotGeo = new THREE.OctahedronGeometry(
              props.editMirrorPlane ? 0.08 : 0.055,
              0
            );
            const pivotMat = new THREE.MeshBasicMaterial({
              color: props.editMirrorPlane ? 0xf59e0b : 0x38bdf8,
            });
            const pivotMesh = new THREE.Mesh(pivotGeo, pivotMat);
            pivotMesh.quaternion.copy(guideQuat);
            pivotMesh.position.set(worldX, worldY, worldZ);
            rt.mirrorGuideGroup.add(pivotMesh);
          }
        } else {
          cageBuilt.selectedFaceGeo.dispose();
        }

        if (evalStack.hasPostMirrorModifiers) {
          cageBuilt.solidGeo.dispose();
          displayBuilt.selectedFaceGeo.dispose();
        }
        if (evalStack.hasArmature && evalStack.armatureId) {
          rt.skinnedBindings.push({
            armatureId: evalStack.armatureId,
            solidMesh: activeDisplayMesh,
            wireLines: activeWireLines,
            cornerVertIds: displayBuilt.cornerVertIds,
            wireVertIds: displayBuilt.wireVertIds,
            preVertIds: evalStack.preArmatureMesh.vertices.map((v) => v.id),
            preBasePos: evalStack.preArmatureMesh.vertices.map((v) => [v.pos[0], v.pos[1], v.pos[2]] as Vec3),
            armConfig: getArmatureModifierConfig(obj),
            smoothShading: obj.smoothShading,
            preMesh: evalStack.preArmatureMesh,
          });
        }
        const physMat =
          props.shadingMode !== 'wireframe'
            ? (activeDisplayMesh.material as THREE.MeshPhysicalMaterial)
            : null;
        rt.animatedObjectBindings.set(obj.id, {
          solidMesh: activeDisplayMesh,
          wireLines: activeWireLines,
          origin: objOrigin,
          baseMatrix: objPivotMat.clone(),
          baseRotation: objRot,
          baseScale: objScale,
          baseColor: physMat ? `#${physMat.color.getHexString()}` : obj.color,
          baseOpacity: physMat ? physMat.opacity : obj.opacity ?? 1,
          baseRoughness: physMat ? physMat.roughness : obj.roughness,
          baseMetalness: physMat ? physMat.metalness : obj.metalness,
          baseTransparent: physMat ? physMat.transparent : false,
          baseDepthWrite: physMat ? physMat.depthWrite : true,
          baseVisible: obj.visible,
          hasPhysicalMat: Boolean(physMat),
          isXray: props.shadingMode === 'xray',
        });
      }

      // Sync Armatures / Bones (pure bones; hidden if owning ObjectGroup is hidden)
      const visibleArmatures = props.armatures.filter((a) => {
        if (!a.groupId) return true;
        const grp = objectGroupsById.get(a.groupId);
        return grp ? grp.visible : true;
      });
      const useBoneRestPose = props.selectionMode === 'bone';
      const rigEvalCache = useBoneRestPose
        ? new Map(
            visibleArmatures.map((a) => [
              a.id,
              evaluateArmaturePose(buildRestArmatureSnapshot(a)),
            ])
          )
        : undefined;
      const rigRes = syncRigGroupVisuals(
        rt.rigGroup,
        visibleArmatures,
        props.activeArmatureId,
        props.rigSelection,
        props.rigMode || useBoneRestPose,
        rigEvalCache,
        {
          useRestPose: useBoneRestPose,
          highlightExtrudeTail: useBoneRestPose && props.transformMode === 'extrude',
          selectedGroupId: props.selectedGroupId,
          wholeGroupOutline: props.selectionMode === 'object' && Boolean(props.selectedGroupId),
        }
      );
      rt.rigPickables = rigRes.pickables;
      rt.rigEvaluatedById = rigRes.evaluatedById;

      // Attach or detach TransformControls gizmo (Rig Pose / IK, Bone Edit, Mirror Plane, OR Mesh Edit gizmo)
      const activeObj = props.objects.find((o) => o.id === props.activeObjectId);

      // Compute combined pivot center for a selected group (objects + armatures) or multi-selected objects in Object Mode.
      const computeObjectPivotCenter = (obj: SceneObject): Vec3 => {
        if (!isEmptyObject(obj) && obj.mesh.vertices.length > 0) {
          let minX = Infinity, minY = Infinity, minZ = Infinity;
          let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
          for (const v of obj.mesh.vertices) {
            if (v.pos[0] < minX) minX = v.pos[0];
            if (v.pos[1] < minY) minY = v.pos[1];
            if (v.pos[2] < minZ) minZ = v.pos[2];
            if (v.pos[0] > maxX) maxX = v.pos[0];
            if (v.pos[1] > maxY) maxY = v.pos[1];
            if (v.pos[2] > maxZ) maxZ = v.pos[2];
          }
          return [(minX + maxX) * 0.5, (minY + maxY) * 0.5, (minZ + maxZ) * 0.5];
        }
        return getObjectOrigin(obj);
      };

      const computeGroupOrMultiPivot = (mode: 'group' | 'multi'): Vec3 | null => {
        let sx = 0, sy = 0, sz = 0, count = 0;
        if (mode === 'group' && props.selectedGroupId) {
          for (const obj of props.objects) {
            if (!obj.visible || obj.groupId !== props.selectedGroupId) continue;
            const p = computeObjectPivotCenter(obj);
            sx += p[0]; sy += p[1]; sz += p[2]; count += 1;
          }
          for (const arm of props.armatures) {
            if (!arm.visible || arm.groupId !== props.selectedGroupId) continue;
            const evalArm = rt.rigEvaluatedById.get(arm.id);
            if (!evalArm || evalArm.bonesById.size === 0) continue;
            let bx = 0, by = 0, bz = 0, bc = 0;
            for (const eb of evalArm.bonesById.values()) {
              bx += eb.head.x + eb.tail.x;
              by += eb.head.y + eb.tail.y;
              bz += eb.head.z + eb.tail.z;
              bc += 2;
            }
            if (bc > 0) {
              sx += bx / bc; sy += by / bc; sz += bz / bc; count += 1;
            }
          }
        } else if (mode === 'multi' && props.selectedObjectIds && props.selectedObjectIds.length > 1) {
          const selSet = new Set(props.selectedObjectIds);
          for (const obj of props.objects) {
            if (!obj.visible || !selSet.has(obj.id)) continue;
            const p = computeObjectPivotCenter(obj);
            sx += p[0]; sy += p[1]; sz += p[2]; count += 1;
          }
        }
        return count > 0 ? [sx / count, sy / count, sz / count] : null;
      };

      const rigHandled = (() => {
        if (!props.rigMode || !props.rigSelection || rt.dragState.dragging || props.navigationOnly) {
          return false;
        }
        const arm = props.armatures.find((a) => a.id === props.rigSelection!.armatureId);
        if (!arm || !arm.visible) return false;
        const evalArm = rt.rigEvaluatedById.get(arm.id);
        if (!evalArm) return false;

        if (props.rigSelection.kind === 'bone') {
          const eb = evalArm.bonesById.get(props.rigSelection.boneId);
          if (!eb) return false;
          if (props.selectionMode === 'bone') {
            if (props.transformMode === 'select' || props.transformMode === 'smear') {
              return false;
            }
            if (props.transformMode === 'extrude') {
              rt.anchor.position.copy(eb.tail);
              rt.anchor.rotation.set(0, 0, 0);
              rt.anchor.scale.set(1, 1, 1);
              rt.transform.setSpace('world');
              rt.transform.setMode('translate');
              rt.anchor.updateMatrixWorld();
              rt.transform.attach(rt.anchor);
              return true;
            }
            rt.anchor.position.copy(eb.head);
            rt.anchor.quaternion.setFromRotationMatrix(eb.restMatrix);
            rt.anchor.scale.set(1, 1, 1);
            const gizmoMode =
              props.transformMode === 'translate'
                ? 'translate'
                : props.transformMode === 'scale'
                ? 'scale'
                : 'rotate';
            rt.transform.setSpace(
              gizmoMode === 'translate'
                ? props.gizmoOrientation === 'local'
                  ? 'local'
                  : 'world'
                : 'local'
            );
            rt.transform.setMode(gizmoMode);
            rt.anchor.updateMatrixWorld();
            rt.transform.attach(rt.anchor);
            return true;
          }
          rt.anchor.position.copy(eb.head);
          rt.anchor.quaternion.setFromRotationMatrix(eb.worldMatrix);
          rt.anchor.scale.set(1, 1, 1);
          const isRoot = !eb.bone.parentId;
          const gizmoMode =
            isRoot && props.transformMode === 'translate' ? 'translate' : 'rotate';
          rt.transform.setSpace(gizmoMode === 'rotate' ? 'local' : 'world');
          rt.transform.setMode(gizmoMode);
          rt.anchor.updateMatrixWorld();
          rt.transform.attach(rt.anchor);
          return true;
        }
        const sel = props.rigSelection;
        if (sel && (sel.kind === 'ikTarget' || sel.kind === 'ikPole')) {
          const ik = arm.ikChains.find((c) => c.id === sel.ikId);
          if (!ik) return false;
          const pos = sel.kind === 'ikTarget' ? ik.targetPos : ik.polePos;
          if (!pos) return false;
          rt.anchor.position.set(pos[0], pos[1], pos[2]);
          rt.anchor.rotation.set(0, 0, 0);
          rt.anchor.scale.set(1, 1, 1);
          rt.transform.setSpace('world');
          rt.transform.setMode('translate');
          rt.anchor.updateMatrixWorld();
          rt.transform.attach(rt.anchor);
          return true;
        }
        if (
          sel &&
          sel.kind === 'armature' &&
          (props.selectionMode === 'object' || props.selectionMode === 'group') &&
          props.transformMode !== 'select' &&
          props.transformMode !== 'smear' &&
          props.transformMode !== 'extrude'
        ) {
          const groupPivot =
            props.selectionMode === 'object' && props.selectedGroupId
              ? computeGroupOrMultiPivot('group')
              : null;
          if (groupPivot) {
            rt.anchor.position.set(groupPivot[0], groupPivot[1], groupPivot[2]);
          } else {
            let sx = 0, sy = 0, sz = 0, cnt = 0;
            for (const eb of evalArm.bonesById.values()) {
              sx += eb.head.x + eb.tail.x;
              sy += eb.head.y + eb.tail.y;
              sz += eb.head.z + eb.tail.z;
              cnt += 2;
            }
            if (cnt > 0) {
              rt.anchor.position.set(sx / cnt, sy / cnt, sz / cnt);
            } else {
              rt.anchor.position.set(0, 0, 0);
            }
          }
          rt.anchor.rotation.set(0, 0, 0);
          rt.anchor.scale.set(1, 1, 1);
          const gizmoMode =
            props.transformMode === 'scale'
              ? 'scale'
              : props.transformMode === 'rotate'
              ? 'rotate'
              : 'translate';
          rt.transform.setSpace('world');
          rt.transform.setMode(gizmoMode);
          rt.anchor.updateMatrixWorld();
          rt.transform.attach(rt.anchor);
          return true;
        }
        return false;
      })();

      // Pie Tool: draw cyan hinge axis line and attach Rotate gizmo along the hinge edge
      const pieHandled = (() => {
        const ps = props.pieSession;
        if (!ps || props.navigationOnly || props.paintSettings.enabled) return false;
        const hingeOpacity = Math.abs(ps.angleDeg) > 0.5 ? 0.95 : 0.35;
        const hingeGeo = new THREE.BufferGeometry().setFromPoints([
          new THREE.Vector3(ps.hingeA[0], ps.hingeA[1], ps.hingeA[2]),
          new THREE.Vector3(ps.hingeB[0], ps.hingeB[1], ps.hingeB[2]),
        ]);
        const hingeLine = new THREE.Line(
          hingeGeo,
          new THREE.LineBasicMaterial({
            color: 0x22d3ee,
            depthTest: false,
            transparent: true,
            opacity: hingeOpacity,
          })
        );
        hingeLine.renderOrder = 30;
        rt.overlayGroup.add(hingeLine);

        const dotGeo = new THREE.SphereGeometry(0.032, 10, 8);
        const dotMat = new THREE.MeshBasicMaterial({
          color: 0x22d3ee,
          depthTest: false,
          transparent: true,
          opacity: hingeOpacity,
        });
        const dotA = new THREE.Mesh(dotGeo, dotMat);
        dotA.position.set(ps.hingeA[0], ps.hingeA[1], ps.hingeA[2]);
        dotA.renderOrder = 31;
        const dotB = new THREE.Mesh(dotGeo.clone(), dotMat.clone());
        dotB.position.set(ps.hingeB[0], ps.hingeB[1], ps.hingeB[2]);
        dotB.renderOrder = 31;
        rt.overlayGroup.add(dotA, dotB);

        if (rt.dragState.dragging) return true;

        rt.anchor.position.set(ps.faceCenter[0], ps.faceCenter[1], ps.faceCenter[2]);
        const tx = new THREE.Vector3(
          ps.faceTangent[0],
          ps.faceTangent[1],
          ps.faceTangent[2]
        ).normalize();
        const ty = new THREE.Vector3(
          ps.faceBitangent[0],
          ps.faceBitangent[1],
          ps.faceBitangent[2]
        ).normalize();
        const nz = new THREE.Vector3(
          ps.faceNormal[0],
          ps.faceNormal[1],
          ps.faceNormal[2]
        ).normalize();
        const basis = new THREE.Matrix4().makeBasis(tx, ty, nz);
        const quat = new THREE.Quaternion().setFromRotationMatrix(basis);
        rt.anchor.quaternion.copy(quat);
        rt.anchor.scale.set(1, 1, 1);
        rt.transform.setSpace('local');
        rt.transform.setMode('rotate');
        rt.transform.showX = true;
        rt.transform.showY = true;
        rt.transform.showZ = false;
        rt.anchor.updateMatrixWorld();
        rt.transform.attach(rt.anchor);
        return true;
      })();

      if (!pieHandled) {
        rt.transform.showX = true;
        rt.transform.showY = true;
        rt.transform.showZ = true;
      }

      if (pieHandled) {
        // Rotate gizmo attached directly to Pie Tool hinge axis
      } else if (rigHandled) {
        // Gizmo already attached to selected bone / IK handle
      } else if (
        props.editTransformPoint &&
        activeObj &&
        activeObj.visible &&
        !isInternalObject(activeObj) &&
        !props.paintSettings.enabled &&
        !props.navigationOnly
      ) {
        const origin = getObjectOrigin(activeObj);
        const dotGeo = new THREE.SphereGeometry(0.055, 14, 10);
        const dotMat = new THREE.MeshBasicMaterial({
          color: 0xf59e0b,
          depthTest: false,
          transparent: true,
          opacity: 0.95,
        });
        const dot = new THREE.Mesh(dotGeo, dotMat);
        dot.position.set(origin[0], origin[1], origin[2]);
        dot.renderOrder = 32;
        rt.overlayGroup.add(dot);

        const axisLen = 0.35;
        const axesSpecs: Array<{ dir: [number, number, number]; color: number }> = [
          { dir: [axisLen, 0, 0], color: 0xf87171 },
          { dir: [0, axisLen, 0], color: 0x4ade80 },
          { dir: [0, 0, axisLen], color: 0x60a5fa },
        ];
        for (const spec of axesSpecs) {
          const lineGeo = new THREE.BufferGeometry().setFromPoints([
            new THREE.Vector3(origin[0], origin[1], origin[2]),
            new THREE.Vector3(
              origin[0] + spec.dir[0],
              origin[1] + spec.dir[1],
              origin[2] + spec.dir[2]
            ),
          ]);
          const lineMat = new THREE.LineBasicMaterial({
            color: spec.color,
            depthTest: false,
            transparent: true,
            opacity: 0.9,
          });
          const line = new THREE.Line(lineGeo, lineMat);
          line.renderOrder = 31;
          rt.overlayGroup.add(line);
        }

        if (!rt.dragState.dragging) {
          rt.anchor.position.set(origin[0], origin[1], origin[2]);
          rt.anchor.rotation.set(0, 0, 0);
          rt.anchor.scale.set(1, 1, 1);
          rt.transform.setSpace('world');
          rt.transform.setMode('translate');
          rt.anchor.updateMatrixWorld();
          rt.transform.attach(rt.anchor);
        }
      } else if (
        props.editMirrorPlane &&
        activeObj &&
        activeObj.visible &&
        !isInternalObject(activeObj) &&
        activeObj.mirror.enabled &&
        !props.paintSettings.enabled &&
        !rt.dragState.dragging
      ) {
        const [worldX, worldY, worldZ] = getMirrorWorldOffsets(
          activeObj.mirror,
          getObjectOrigin(activeObj)
        );
        rt.anchor.position.set(worldX, worldY, worldZ);
        rt.anchor.rotation.set(0, 0, 0);
        rt.anchor.scale.set(1, 1, 1);
        rt.transform.setSpace('world');
        rt.transform.setMode('translate');
        rt.anchor.updateMatrixWorld();
        rt.transform.attach(rt.anchor);
      } else {
        const affected = activeObj
          ? getSelectedVertexIds(
              activeObj.mesh,
              props.selectionMode,
              props.selectedVerts,
              props.selectedEdges,
              props.selectedFaces
            )
          : [];

        const isActiveEmpty = Boolean(activeObj && isEmptyObject(activeObj));
        const canAttachExtrude =
          !isActiveEmpty &&
          props.transformMode === 'extrude' &&
          ((props.selectionMode === 'face' && props.selectedFaces.length > 0) ||
            (props.selectionMode === 'edge' && props.selectedEdges.length > 0));

        const isActiveInternal = Boolean(activeObj && isInternalObject(activeObj));
        const isGenericObjectTransform =
          props.selectionMode === 'object' || props.selectionMode === 'group';
        const shouldAttachGizmo =
          props.selectionMode !== 'bone' &&
          !props.editMirrorPlane &&
          !props.editTransformPoint &&
          !props.paintSettings.enabled &&
          !props.navigationOnly &&
          !rt.dragState.dragging &&
          activeObj &&
          activeObj.visible &&
          !(isActiveInternal && isGenericObjectTransform) &&
          (isActiveEmpty
            ? isGenericObjectTransform
            : affected.length > 0) &&
          (props.transformMode === 'extrude'
            ? canAttachExtrude
            : props.transformMode !== 'select' && props.transformMode !== 'smear');

        if (shouldAttachGizmo && activeObj) {
          const objOrigin = getObjectOrigin(activeObj);
          const isObjMode = props.selectionMode === 'object' || props.selectionMode === 'group';
          const activeSign: MirrorSign = isObjMode
            ? [1, 1, 1]
            : getActiveMirrorSign(rt.mirrorPickSign, activeObj.mirror);
          const mirrorOff = getMirrorWorldOffsets(activeObj.mirror, objOrigin);
          const cageForGizmo = rt.cageMeshByObj.get(activeObj.id);
          const mirrorEvalForGizmo = rt.mirrorEvalByObj.get(activeObj.id);
          const affectedForGizmo = (() => {
            if (isObjMode || !cageForGizmo) return affected;
            if (!mirrorEvalForGizmo) return affected;
            const affectedSet = new Set(affected);
            const mapped = cageForGizmo.vertices
              .filter((v) => {
                const org = mirrorEvalForGizmo.vertOrigins.get(v.id);
                return (
                  org &&
                  org.origVertId !== null &&
                  affectedSet.has(org.origVertId) &&
                  org.sign[0] === activeSign[0] &&
                  org.sign[1] === activeSign[1] &&
                  org.sign[2] === activeSign[2]
                );
              })
              .map((v) => v.id);
            return mapped.length > 0 ? mapped : affected;
          })();
          const useCageCentroid =
            !isObjMode && Boolean(cageForGizmo) && (!mirrorEvalForGizmo || affectedForGizmo !== affected);
          const useGroupPivot =
            props.selectionMode === 'object' && Boolean(props.selectedGroupId);
          const useMultiPivot =
            props.selectionMode === 'object' &&
            !props.selectedGroupId &&
            (props.selectedObjectIds?.length ?? 0) > 1;
          const sharedPivot = useGroupPivot
            ? computeGroupOrMultiPivot('group')
            : useMultiPivot
            ? computeGroupOrMultiPivot('multi')
            : null;
          const c = isObjMode
            ? sharedPivot ?? objOrigin
            : useCageCentroid && cageForGizmo
            ? computeVerticesCentroid(cageForGizmo, affectedForGizmo)
            : computeVerticesCentroid(activeObj.mesh, affected);
          const isMirroredSide =
            !useCageCentroid &&
            (activeSign[0] === -1 || activeSign[1] === -1 || activeSign[2] === -1);
          const reflectedC = isMirroredSide
            ? (() => {
                const lc = worldToMirrorLocal(c, objOrigin, activeObj.mirror);
                const lo = getMirrorOffsets(activeObj.mirror);
                const rl: Vec3 = [
                  activeSign[0] === -1 ? 2 * lo[0] - lc[0] : lc[0],
                  activeSign[1] === -1 ? 2 * lo[1] - lc[1] : lc[1],
                  activeSign[2] === -1 ? 2 * lo[2] - lc[2] : lc[2],
                ];
                return mirrorLocalToWorld(rl, objOrigin, activeObj.mirror);
              })()
            : c;
          const activeObjRot = getObjectRotation(activeObj);
          const activeObjScl = getObjectScale(activeObj);
          const activeHasObjTransform = !isIdentityObjectTransform(activeObjRot, activeObjScl);
          const gizmoBaseC = !isObjMode && activeHasObjTransform
            ? (() => {
                const mat = buildObjectPivotMatrix(objOrigin, activeObjRot, activeObjScl);
                const v = new THREE.Vector3(reflectedC[0], reflectedC[1], reflectedC[2]).applyMatrix4(mat);
                return [v.x, v.y, v.z] as Vec3;
              })()
            : reflectedC;
          rt.anchor.position.set(gizmoBaseC[0], gizmoBaseC[1], gizmoBaseC[2]);
          if (isObjMode && !sharedPivot) {
            rt.anchor.rotation.set(activeObjRot[0], activeObjRot[1], activeObjRot[2], 'XYZ');
          } else {
            rt.anchor.rotation.set(0, 0, 0);
          }
          rt.anchor.scale.set(1, 1, 1);

          const selectionNormal = computeSelectionNormal(
            activeObj.mesh,
            props.selectionMode,
            props.selectedEdges,
            props.selectedFaces
          );
          selectionNormal.set(
            selectionNormal.x * activeSign[0],
            selectionNormal.y * activeSign[1],
            selectionNormal.z * activeSign[2]
          ).normalize();

          const localObjQuat = activeObj.mirror.localRotation
            ? getMirrorLocalRotation(activeObj.mirror)
            : null;
          const hasPermanentObjRot =
            Math.abs(activeObjRot[0]) > 1e-4 ||
            Math.abs(activeObjRot[1]) > 1e-4 ||
            Math.abs(activeObjRot[2]) > 1e-4;
          // Default preserves Extrude = Normal, and aligns Object Mode Scale/Rotate
          // to the object's permanent rotation (or mirror basis) so scaling a rotated object never shears.
          const orientation = props.gizmoOrientation === 'default'
            ? props.transformMode === 'extrude'
              ? 'normal'
              : sharedPivot
              ? 'world'
              : isObjMode &&
                (hasPermanentObjRot || localObjQuat) &&
                (props.transformMode === 'scale' || props.transformMode === 'rotate')
              ? 'local'
              : 'world'
            : props.gizmoOrientation;

          const customId = getCustomOrientationId(orientation);
          const customOrientation = customId
            ? (props.customOrientations ?? []).find((o) => o.id === customId)
            : undefined;

          if (customOrientation) {
            const q = resolveCustomOrientationQuaternion(customOrientation, props.objects);
            rt.anchor.quaternion.set(q[0], q[1], q[2], q[3]);
            rt.transform.setSpace('local');
          } else if (orientation === 'normal') {
            if (_upVec.dot(selectionNormal) < -0.9999) {
              rt.anchor.quaternion.setFromAxisAngle(new THREE.Vector3(1, 0, 0), Math.PI);
            } else {
              rt.anchor.quaternion.setFromUnitVectors(_upVec, selectionNormal);
            }
            rt.transform.setSpace('local');
          } else if (orientation === 'view') {
            rt.anchor.quaternion.copy(rt.activeCamera.quaternion);
            rt.transform.setSpace('local');
          } else if (
            isObjMode &&
            !sharedPivot &&
            (hasPermanentObjRot || localObjQuat) &&
            (orientation === 'local' || orientation === 'gimbal')
          ) {
            if (hasPermanentObjRot) {
              rt.anchor.rotation.set(activeObjRot[0], activeObjRot[1], activeObjRot[2], 'XYZ');
            } else if (localObjQuat) {
              rt.anchor.quaternion.set(
                localObjQuat[0],
                localObjQuat[1],
                localObjQuat[2],
                localObjQuat[3]
              );
            }
            rt.transform.setSpace('local');
          } else {
            rt.anchor.quaternion.identity();
            rt.transform.setSpace(orientation === 'world' ? 'world' : 'local');
          }

          if (props.transformMode === 'extrude') {
            rt.transform.setMode('translate');
          } else if (
            props.transformMode === 'translate' ||
            props.transformMode === 'rotate' ||
            props.transformMode === 'scale'
          ) {
            const comboList = (props.comboTransformModes ?? []).filter(
              (m): m is BasicTransformMode =>
                m === 'translate' || m === 'rotate' || m === 'scale'
            );
            const primaryMode =
              comboList.length >= 2
                ? comboList.includes('translate')
                  ? 'translate'
                  : comboList[0]
                : props.transformMode;
            rt.transform.setMode(primaryMode);
          }

          rt.anchor.updateMatrixWorld();
          rt.transform.attach(rt.anchor);
        } else if (!rt.dragState.dragging || props.transformMode === 'select') {
          // Select Mode must never retain the previous transform gizmo/anchor.
          rt.transform.detach();
        }
      }

      // Live Proportional Editing influence overlay (radius ring/sphere + vertex heatmap dots)
      if (
        props.proportionalEditing.enabled &&
        (props.proportionalEditing.showOverlay ?? true) &&
        activeObj &&
        activeObj.visible &&
        !isEmptyObject(activeObj) &&
        props.selectionMode !== 'object' &&
        props.selectionMode !== 'group' &&
        props.selectionMode !== 'bone' &&
        !props.paintSettings.enabled &&
        !props.navigationOnly &&
        !props.editMirrorPlane &&
        !props.editTransformPoint &&
        !props.pieSession
      ) {
        const propAffected = getSelectedVertexIds(
          activeObj.mesh,
          props.selectionMode,
          props.selectedVerts,
          props.selectedEdges,
          props.selectedFaces
        );
        if (propAffected.length > 0) {
          const propCenter = computeVerticesCentroid(activeObj.mesh, propAffected);
          const radius = Math.max(0.05, props.proportionalEditing.radius);
          const camDir = new THREE.Vector3();
          rt.activeCamera.getWorldDirection(camDir);
          const weights = computeProportionalWeights(
            activeObj.mesh,
            propAffected,
            props.proportionalEditing,
            [camDir.x, camDir.y, camDir.z]
          );

          // 1. Radius ring(s): billboarded 2D circle in Projected mode, 3 orthogonal circles in 3D mode
          const ringMat = new THREE.LineBasicMaterial({
            color: 0xc084fc,
            depthTest: false,
            transparent: true,
            opacity: 0.78,
          });
          const makeCirclePoints = (
            axisU: THREE.Vector3,
            axisV: THREE.Vector3,
            segs = 48
          ) => {
            const pts: THREE.Vector3[] = [];
            for (let i = 0; i <= segs; i++) {
              const a = (i / segs) * Math.PI * 2;
              const ca = Math.cos(a) * radius;
              const sa = Math.sin(a) * radius;
              pts.push(
                new THREE.Vector3(
                  propCenter[0] + axisU.x * ca + axisV.x * sa,
                  propCenter[1] + axisU.y * ca + axisV.y * sa,
                  propCenter[2] + axisU.z * ca + axisV.z * sa
                )
              );
            }
            return pts;
          };

          if (props.proportionalEditing.projected) {
            const right = new THREE.Vector3(1, 0, 0).applyQuaternion(rt.activeCamera.quaternion).normalize();
            const up = new THREE.Vector3(0, 1, 0).applyQuaternion(rt.activeCamera.quaternion).normalize();
            const geo = new THREE.BufferGeometry().setFromPoints(makeCirclePoints(right, up, 64));
            const loop = new THREE.Line(geo, ringMat);
            loop.renderOrder = 28;
            rt.overlayGroup.add(loop);
          } else {
            const axX = new THREE.Vector3(1, 0, 0);
            const axY = new THREE.Vector3(0, 1, 0);
            const axZ = new THREE.Vector3(0, 0, 1);
            const pairs: Array<[THREE.Vector3, THREE.Vector3, number]> = [
              [axX, axZ, 0.8],
              [axX, axY, 0.42],
              [axY, axZ, 0.42],
            ];
            pairs.forEach(([u, v, opacity], idx) => {
              const geo = new THREE.BufferGeometry().setFromPoints(makeCirclePoints(u, v, 48));
              const mat = idx === 0
                ? ringMat
                : new THREE.LineBasicMaterial({
                    color: 0xa78bfa,
                    depthTest: false,
                    transparent: true,
                    opacity,
                  });
              const loop = new THREE.Line(geo, mat);
              loop.renderOrder = 28;
              rt.overlayGroup.add(loop);
            });
          }

          // 2. Single batched heatmap point cloud of all influenced vertices
          const selectedSet = new Set(propAffected);
          const posArr: number[] = [];
          const colArr: number[] = [];
          const normDenom = Math.max(0.05, props.proportionalEditing.strength ?? 1);
          for (const vert of activeObj.mesh.vertices) {
            const w = weights[vert.id];
            if (w === undefined || w <= 0.0005) continue;
            posArr.push(vert.pos[0], vert.pos[1], vert.pos[2]);
            if (selectedSet.has(vert.id)) {
              colArr.push(1.0, 0.94, 0.45);
            } else {
              const [r, g, b] = sampleInfluenceColor(Math.min(1, w / normDenom));
              colArr.push(r, g, b);
            }
          }
          if (posArr.length > 0) {
            const ptGeo = new THREE.BufferGeometry();
            ptGeo.setAttribute('position', new THREE.Float32BufferAttribute(posArr, 3));
            ptGeo.setAttribute('color', new THREE.Float32BufferAttribute(colArr, 3));
            const ptMat = new THREE.PointsMaterial({
              size: 9,
              sizeAttenuation: false,
              vertexColors: true,
              depthTest: false,
              transparent: true,
              opacity: 0.92,
            });
            const points = new THREE.Points(ptGeo, ptMat);
            points.renderOrder = 29;
            rt.overlayGroup.add(points);
          }
        }
      }

      rt.requestRender();
    }, [
      props.objects,
      props.collections,
      props.objectGroups,
      props.activeObjectId,
      props.selectedObjectIds,
      props.selectedGroupId,
      props.selectionMode,
      props.selectionHighlightMode,
      props.transformMode,
      props.comboTransformModes,
      props.fixedViewportController,
      props.gizmoOrientation,
      props.customOrientations,
      props.shadingMode,
      props.editMirrorPlane,
      props.editTransformPoint,
      props.proportionalEditing,
      props.selectedVerts,
      props.selectedEdges,
      props.selectedFaces,
      props.paintSettings.enabled,
      props.navigationOnly,
      props.armatures,
      props.activeArmatureId,
      props.rigMode,
      props.rigSelection,
      props.curveEditMode,
      props.curveDrawMode,
      props.curveSkinEditMode,
      props.curveSkinPenTool,
      props.selectedCurveSkinNodeId,
      props.selectedCurveSkinSegmentId,
      props.hideVolume,
      props.pieSession,
    ]);

    // 3. Sync Reference Images
    useEffect(() => {
      const rt = runtimeRef.current;
      if (!rt) return;

      while (rt.refGroup.children.length > 0) {
        const ch = rt.refGroup.children[0] as THREE.Mesh;
        rt.refGroup.remove(ch);
        ch.geometry.dispose();
        (ch.material as THREE.Material).dispose();
      }

      const loader = new THREE.TextureLoader();
      const maxAniso = rt.renderer.capabilities.getMaxAnisotropy();

      for (const refImg of props.referenceImages) {
        if (!refImg.visible) continue;
        const displayMode: ReferenceDisplayMode = refImg.displayMode ?? 'plane';

        let cached = rt.texCache.get(refImg.id);
        if (!cached || cached.url !== refImg.dataUrl) {
          if (cached) cached.tex.dispose();
          const tex = loader.load(refImg.dataUrl, () => {
            rt.requestRender();
          });
          tex.colorSpace = THREE.SRGBColorSpace;
          tex.anisotropy = maxAniso;
          cached = { url: refImg.dataUrl, tex };
          rt.texCache.set(refImg.id, cached);
        }

        const w = refImg.aspect * refImg.scale;
        const h = refImg.scale;
        const geo = new THREE.PlaneGeometry(w, h);
        const mat = new THREE.MeshBasicMaterial({
          map: cached.tex,
          transparent: true,
          opacity: refImg.opacity,
          side: THREE.DoubleSide,
          depthWrite: false,
          depthTest:
            displayMode !== 'overlay' || (refImg.overlayLayer ?? 'behind') === 'behind',
        });
        const planeMesh = new THREE.Mesh(geo, mat);
        planeMesh.renderOrder =
          displayMode === 'overlay' && refImg.overlayLayer === 'front' ? 10 : -2;
        planeMesh.userData.displayMode = displayMode;
        planeMesh.userData.referenceView = refImg.view;
        planeMesh.userData.overlayLayer = refImg.overlayLayer ?? 'behind';
        planeMesh.userData.aspect = refImg.aspect;
        planeMesh.userData.scale = refImg.scale;
        planeMesh.userData.flipX = refImg.flipX;

        if (displayMode === 'overlay') {
          planeMesh.rotation.set(0, 0, 0);
          if (refImg.view === 'back') {
            planeMesh.rotation.y = Math.PI;
          } else if (refImg.view === 'right') {
            planeMesh.rotation.y = Math.PI / 2;
          } else if (refImg.view === 'left') {
            planeMesh.rotation.y = -Math.PI / 2;
          } else if (refImg.view === 'top') {
            planeMesh.rotation.x = -Math.PI / 2;
          } else if (refImg.view === 'bottom') {
            planeMesh.rotation.x = Math.PI / 2;
          }
        } else if (refImg.plane === 'front') {
          planeMesh.rotation.set(0, 0, 0);
        } else if (refImg.plane === 'side') {
          planeMesh.rotation.set(0, Math.PI / 2, 0);
        } else {
          planeMesh.rotation.set(-Math.PI / 2, 0, 0);
        }

        planeMesh.position.set(refImg.offsetX, refImg.offsetY, refImg.offsetZ);
        planeMesh.scale.set(refImg.flipX ? -1 : 1, 1, 1);

        // Subtle border frame so user sees reference boundary clearly
        const borderGeo = new THREE.EdgesGeometry(geo);
        const border = new THREE.LineSegments(
          borderGeo,
          new THREE.LineBasicMaterial({
            color: 0x38bdf8,
            transparent: true,
            opacity: Math.min(0.6, refImg.opacity + 0.15),
            depthTest:
              displayMode !== 'overlay' || (refImg.overlayLayer ?? 'behind') === 'behind',
          })
        );
        planeMesh.add(border);
        rt.refGroup.add(planeMesh);
      }

      rt.syncReferenceVisibility();
      rt.requestRender();
    }, [props.referenceImages]);

    // 4. Sync Camera Projection (Perspective <-> Orthographic)
    useEffect(() => {
      const rt = runtimeRef.current;
      if (!rt) return;

      const wantOrtho = props.cameraProjection === 'orthographic';
      const isOrtho = rt.activeCamera === rt.orthoCamera;
      if (wantOrtho === isOrtho) return;

      rt.cameraAnim.active = false;

      if (wantOrtho) {
        const dist = Math.max(0.5, rt.perspCamera.position.distanceTo(rt.orbit.target));
        const w = rt.renderer.domElement.clientWidth || 1;
        const h = rt.renderer.domElement.clientHeight || 1;
        const aspect = w / h;
        const frustumH =
          2 * dist * Math.tan(THREE.MathUtils.degToRad(rt.perspCamera.fov / 2));

        rt.orthoCamera.left = (-frustumH * aspect) / 2;
        rt.orthoCamera.right = (frustumH * aspect) / 2;
        rt.orthoCamera.top = frustumH / 2;
        rt.orthoCamera.bottom = -frustumH / 2;
        rt.orthoCamera.zoom = 1;
        rt.orthoCamera.position.copy(rt.perspCamera.position);
        rt.orthoCamera.quaternion.copy(rt.perspCamera.quaternion);
        rt.orthoCamera.updateProjectionMatrix();
        rt.activeCamera = rt.orthoCamera;
      } else {
        const frustumH =
          (rt.orthoCamera.top - rt.orthoCamera.bottom) /
          Math.max(0.05, rt.orthoCamera.zoom);
        const dist = THREE.MathUtils.clamp(
          frustumH / 2 / Math.tan(THREE.MathUtils.degToRad(rt.perspCamera.fov / 2)),
          0.8,
          32
        );
        const dir = rt.orthoCamera.position.clone().sub(rt.orbit.target);
        if (dir.lengthSq() < 1e-6) dir.set(0.6, 0.45, 0.65);
        dir.normalize();
        rt.perspCamera.position.copy(rt.orbit.target).addScaledVector(dir, dist);
        rt.perspCamera.updateProjectionMatrix();
        rt.activeCamera = rt.perspCamera;
      }

      rt.orbit.object = rt.activeCamera;
      rt.orbit.update();
      rt.transform.camera = rt.activeCamera;
      for (const extra of rt.comboTransforms) {
        extra.camera = rt.activeCamera;
      }
      rt.requestRender();
    }, [props.cameraProjection]);

    // 5. Disable 1-finger camera orbit when Smear brush is active (2-finger pinch/pan still works)
    useEffect(() => {
      const rt = runtimeRef.current;
      if (!rt) return;
      const smearActive =
        !props.navigationOnly &&
        props.transformMode === 'smear' &&
        !props.paintSettings.enabled &&
        !props.editMirrorPlane &&
        !props.loopCutPickMode;
      rt.orbit.enableRotate =
        !props.orbitLocked && (props.navigationOnly || !smearActive);
      if (!smearActive && smearRingRef.current) {
        smearRingRef.current.style.opacity = '0';
      }
    }, [
      props.transformMode,
      props.orbitLocked,
      props.paintSettings.enabled,
      props.editMirrorPlane,
      props.loopCutPickMode,
      props.navigationOnly,
    ]);

    // 6. Lightweight redraw when vertex display settings (size / constant screen size) change
    useEffect(() => {
      runtimeRef.current?.requestRender();
    }, [props.vertexDisplay]);

    // 7. Keep virtual mouse & cursor reticle synced with cursor selection settings and modes
    useEffect(() => {
      virtualCursorApiRef.current?.sync();
      const canCursorSelect =
        props.selectionToolMode === 'cursor' &&
        (props.transformMode === 'select' ||
          ((props.transformMode === 'translate' ||
            props.transformMode === 'rotate' ||
            props.transformMode === 'scale' ||
            props.transformMode === 'extrude') &&
            (props.selectionMode === 'object' || props.selectionMode === 'group'
              ? !props.activeObjectId &&
                !(props.selectionMode === 'object' && props.selectedGroupId) &&
                props.rigSelection?.kind !== 'armature'
              : props.selectionMode === 'bone'
              ? props.rigSelection?.kind !== 'bone'
              : props.selectionMode === 'vertex'
              ? props.selectedVerts.length === 0
              : props.selectionMode === 'edge'
              ? props.selectedEdges.length === 0
              : props.selectedFaces.length === 0)));
      if (canCursorSelect) {
        virtualCursorApiRef.current?.applySelection();
      }
      runtimeRef.current?.requestRender();
    }, [
      props.selectionToolMode,
      props.cursorSelectionSettings,
      props.fixedViewportController,
      props.transformMode,
      props.comboTransformModes,
      props.pendingTransformMode,
      props.selectionMode,
      props.activeObjectId,
      props.selectedGroupId,
      props.selectedVerts.length,
      props.selectedEdges.length,
      props.selectedFaces.length,
      props.multiSelect,
      props.drawMode,
      props.navigationOnly,
      props.paintSettings.enabled,
      props.editMirrorPlane,
      props.loopCutPickMode,
      props.rigMode,
      props.rigSelection,
    ]);

    return (
      <div className="relative w-full h-full bg-[#111318] overflow-hidden">
        <div ref={containerRef} className="absolute inset-0 z-10 w-full h-full" />
        {props.fpsVisible && (
          <div className="pointer-events-none absolute top-2 right-2 z-40 flex items-center rounded-lg border border-white/10 bg-[#111318]/85 px-2.5 py-1 shadow-lg backdrop-blur-sm">
            <span ref={fpsLabelRef} className="text-[11px] font-mono tabular-nums text-emerald-300">-- FPS</span>
          </div>
        )}
        <div
          ref={selectionRectRef}
          className="pointer-events-none absolute z-30 border border-sky-300 bg-sky-400/15 opacity-0"
        />
        <div
          ref={brushSelectRingRef}
          className={`pointer-events-none absolute z-30 w-14 h-14 rounded-full border-2 opacity-0 ${props.deleteBrushMode ? 'border-red-400 bg-red-400/15' : 'border-sky-300 bg-sky-400/10'}`}
        />
        <div
          ref={smearRingRef}
          className="pointer-events-none absolute top-0 left-0 z-30 rounded-full border-2 border-cyan-400/80 bg-cyan-400/10 opacity-0 transition-opacity duration-75"
        />
        {contextLost && (
          <div className="absolute inset-0 flex flex-col items-center justify-center bg-[#111318]/95 z-50 px-6 text-center">
            <p className="text-base font-semibold text-slate-100">
              WebGL context paused
            </p>
            <p className="text-sm text-slate-400 mt-1">
              Reload or tap the viewport to resume 3D rendering.
            </p>
          </div>
        )}
      </div>
    );
  }
);