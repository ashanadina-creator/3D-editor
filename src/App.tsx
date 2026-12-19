import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Focus,
  Lock,
  MousePointer2,
  Unlock,
} from 'lucide-react';
import { BottomDock, ToolSettingsTab } from './components/BottomDock';
import { MaterialNodeEditor } from './components/MaterialNodeEditor';
import { DrawerPanels, DrawerTab } from './components/DrawerPanels';
import { TopBar } from './components/TopBar';
import { ViewportIcon } from './components/ViewportIcon';
import { CameraPreset, Viewport3D, Viewport3DHandle } from './components/Viewport3D';
import { generateSampleBlueprintDataUrl } from './engine/blueprintGenerator';
import {
  deleteSelectionFromMesh,
  dissolveEdgesFromMesh,
  dissolveVerticesFromMesh,
  findEdgeRingFromVertices,
  findEdgeRingFromEdges,
  findEdgeLoopFromEdges,
  exportMeshesToOBJ,
  insertLoopCut,
  performBridgeEdgeLoops,
  startBridgeSession,
  subdivideMesh,
} from './engine/meshOps';
import {
  applyShrinkwrapModifier,
  applySmoothModifier,
  applySubdivideModifier,
  computeMeshOrigin,
  createDefaultShrinkwrap,
  createDefaultSmoothModifier,
  createDefaultSubdivide,
  evaluateObjectModifiers,
  getObjectOrigin,
  getShrinkwrapConfig,
  getSmoothModifierConfig,
  getSubdivideConfig,
} from './engine/meshModifiers';
import { applyMirrorModifier } from './engine/mirrorModifier';
import {
  cloneMeshData,
  createBoxMesh,
  createPrimitiveMesh,
  mergeMeshesIntoOne,
} from './engine/primitives';
import {
  ActiveBridgeSession,
  ActiveLoopCutSession,
  BridgeSettings,
  CameraProjection,
  EdgeKey,
  LoopCutSettings,
  MeshData,
  MirrorConfig,
  PaintSettings,
  ProportionalEditingSettings,
  PrimitiveType,
  ReferenceImage,
  ReferencePlaneType,
  SceneObject,
  SelectionMode,
  SelectionToolMode,
  ShadingMode,
  ShrinkwrapModifierConfig,
  SmearSettings,
  SmoothModifierConfig,
  SubdivideModifierConfig,
  SubdivideToolSettings,
  TransformMode,
  Vec3,
  VertexDisplaySettings,
  VertexGroup,
} from './engine/types';
import { autoUnwrapMesh, hasValidUVs } from './engine/uvUnwrap';
import { bevelEdgesFromMesh, insetFacesFromMesh } from './engine/bevelInset';
import { createDefaultMaterialGraph } from './engine/materialGraph';
import { getDataBlocksSnapshot, isDataBlockStoreReady, replaceDataBlocks, useDataBlocks } from './engine/dataBlocks';

const STORAGE_KEY = 'forma3d_studio_v1';
const VERTEX_DISPLAY_STORAGE_KEY = 'forma3d_vertex_display_v1';
const SELECTION_SETTINGS_STORAGE_KEY = 'forma3d_selection_settings_v1';

const AUTOSAVE_DB_NAME = 'forma3d-project-autosave';
const AUTOSAVE_STORE_NAME = 'projects';
const AUTOSAVE_RECORD_KEY = 'current-project';

function openAutoSaveDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(AUTOSAVE_DB_NAME, 1);
    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains(AUTOSAVE_STORE_NAME)) {
        request.result.createObjectStore(AUTOSAVE_STORE_NAME);
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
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
    const request = indexedDB.open(REFERENCE_IMAGES_DB, 1);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(REFERENCE_IMAGES_STORE)) {
        db.createObjectStore(REFERENCE_IMAGES_STORE);
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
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

function createDefaultMirror(): MirrorConfig {
  return {
    enabled: false,
    axisX: true,
    axisY: false,
    axisZ: false,
    mergeCenter: true,
    mergeThreshold: 0.05,
    bisect: true,
    preventCrossing: true,
    offsetX: 0,
    offsetY: 0,
    offsetZ: 0,
  };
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
      mirror: createDefaultMirror(),
      subdivide: createDefaultSubdivide(),
      smoothMod: createDefaultSmoothModifier(),
      shrinkwrap: createDefaultShrinkwrap(),
      smoothShading: false,
      visible: true,
    },
  ];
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

function assignNewVerticesToNearbyGroups(previous: SceneObject | undefined, next: SceneObject): SceneObject {
  if (!previous || !previous.vertexGroups?.length) return next;
  const previousIds = new Set(previous.mesh.vertices.map((vertex) => vertex.id));
  const added = next.mesh.vertices.filter((vertex) => !previousIds.has(vertex.id));
  if (added.length === 0) return next;
  const groups = (next.vertexGroups ?? previous.vertexGroups).map((group) => ({ ...group, vertexIds: [...group.vertexIds] }));
  const previousGroups = previous.vertexGroups.filter((group) => !group.isDefault && !group.locked && group.vertexIds.length > 0);
  if (previousGroups.length === 0) return next;
  const vertexById = new Map(previous.mesh.vertices.map((vertex) => [vertex.id, vertex]));
  const edgeLengths: number[] = [];
  previous.mesh.faces.forEach((face) => face.vertIds.forEach((id, index) => {
    const a = vertexById.get(id);
    const b = vertexById.get(face.vertIds[(index + 1) % face.vertIds.length]);
    if (a && b) edgeLengths.push(Math.hypot(a.pos[0] - b.pos[0], a.pos[1] - b.pos[1], a.pos[2] - b.pos[2]));
  }));
  const averageEdge = edgeLengths.length ? edgeLengths.reduce((sum, value) => sum + value, 0) / edgeLengths.length : 0;
  const threshold = Math.max(averageEdge * 1.75, 0.0001);
  const defaultGroup = groups.find((group) => group.isDefault);
  added.forEach((vertex) => {
    let bestGroupId: string | null = null;
    let bestDistance = Infinity;
    previousGroups.forEach((group) => group.vertexIds.forEach((id) => {
      const member = vertexById.get(id);
      if (!member) return;
      const distance = Math.hypot(vertex.pos[0] - member.pos[0], vertex.pos[1] - member.pos[1], vertex.pos[2] - member.pos[2]);
      if (distance < bestDistance) { bestDistance = distance; bestGroupId = group.id; }
    }));
    if (bestGroupId && bestDistance <= threshold) {
      const target = groups.find((group) => group.id === bestGroupId);
      if (target) target.vertexIds.push(vertex.id);
    } else if (defaultGroup) defaultGroup.vertexIds.push(vertex.id);
  });
  return { ...next, vertexGroups: groups };
}

function cloneSceneObjects(objs: SceneObject[]): SceneObject[] {
  return objs.map((o) => ({
    ...o,
    mesh: cloneMeshData(o.mesh),
    vertexGroups: o.vertexGroups?.map((g) => ({ ...g, vertexIds: [...g.vertexIds] })),
    origin: getObjectOrigin(o),
    mirror: { ...o.mirror },
    subdivide: getSubdivideConfig(o),
    smoothMod: getSmoothModifierConfig(o),
    shrinkwrap: getShrinkwrapConfig(o),
  }));
}

export default function App() {
  const dataBlocks = useDataBlocks();
  const dataBlocksReady = isDataBlockStoreReady();
  const hasUnsavedChangesRef = useRef(false);
  const savedFingerprintRef = useRef<string | null>(null);
  const lastSavedCameraRef = useRef<string | null>(null);
  const viewportRef = useRef<Viewport3DHandle | null>(null);

  const [objects, setObjects] = useState<SceneObject[]>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved) as { objects?: SceneObject[] };
        if (parsed.objects && parsed.objects.length > 0) {
          return parsed.objects.map((o) => ({
            ...o,
            opacity: typeof o.opacity === 'number' ? Math.max(0, Math.min(1, o.opacity)) : 1,
            bumpScale: typeof o.bumpScale === 'number' ? Math.max(0, Math.min(1, o.bumpScale)) : 0.08,
            origin: o.origin ?? computeMeshOrigin(o.mesh),
          }));
        }
      }
    } catch {
      // Ignore invalid saved state
    }
    return createInitialObjects();
  });

  const [activeObjectId, setActiveObjectId] = useState<string>(() => objects[0]?.id ?? 'obj-1');
  const [selectionMode, setSelectionMode] = useState<SelectionMode>('face');
  const [transformMode, setTransformMode] = useState<TransformMode>('translate');
  const [pendingTransformMode, setPendingTransformMode] = useState<
    'translate' | 'rotate' | 'scale' | null
  >(null);
  const [selectionToolMode, setSelectionToolMode] = useState<SelectionToolMode>(() => {
    try {
      const saved = localStorage.getItem(SELECTION_SETTINGS_STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved) as { selectionToolMode?: SelectionToolMode };
        if (
          parsed.selectionToolMode === 'single' ||
          parsed.selectionToolMode === 'rectangle' ||
          parsed.selectionToolMode === 'brush'
        ) {
          return parsed.selectionToolMode;
        }
      }
    } catch {
      // Ignore invalid selection settings
    }
    return 'single';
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
  const [autoSelectBeforeTransform, setAutoSelectBeforeTransform] = useState(() => {
    try {
      const saved = localStorage.getItem(SELECTION_SETTINGS_STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved) as { autoSelectBeforeTransform?: boolean };
        if (typeof parsed.autoSelectBeforeTransform === 'boolean') {
          return parsed.autoSelectBeforeTransform;
        }
      }
    } catch {
      // Ignore invalid selection settings
    }
    return true;
  });
  const [shadingMode, setShadingMode] = useState<ShadingMode>('solid');
  const [cameraProjection, setCameraProjection] = useState<CameraProjection>('perspective');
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
  const [activeDrawer, setActiveDrawer] = useState<DrawerTab | null>(null);
  const [materialWorkspaceOpen, setMaterialWorkspaceOpen] = useState(false);
  const [referenceImages, setReferenceImages] = useState<ReferenceImage[]>([]);
  const [referenceImagesLoaded, setReferenceImagesLoaded] = useState(false);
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
  });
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
  const [insetAmount, setInsetAmount] = useState(0.15);
  const [vertexDisplay, setVertexDisplay] = useState<VertexDisplaySettings>(() => {
    try {
      const saved = localStorage.getItem(VERTEX_DISPLAY_STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved) as Partial<VertexDisplaySettings>;
        return {
          size: typeof parsed.size === 'number' ? parsed.size : 1,
          constantScreenSize: Boolean(parsed.constantScreenSize),
        };
      }
    } catch {
      // Ignore invalid saved display settings
    }
    return { size: 1, constantScreenSize: false };
  });
  const [openToolSettings, setOpenToolSettings] = useState<ToolSettingsTab | null>(null);

  const [bridgeSession, setBridgeSession] = useState<ActiveBridgeSession | null>(null);
  const [loopCutPickMode, setLoopCutPickMode] = useState<boolean>(false);
  const [loopCutSession, setLoopCutSession] = useState<ActiveLoopCutSession | null>(null);
  const [editMirrorPlane, setEditMirrorPlane] = useState<boolean>(false);

  const [autoSaveReady, setAutoSaveReady] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const edgeLoopSelectionRef = useRef(false);

  // Undo / Redo History
  const [history, setHistory] = useState<SceneObject[][]>(() => [cloneSceneObjects(objects)]);
  const [historyIndex, setHistoryIndex] = useState<number>(0);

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
    if (!referenceImagesLoaded) return;
    saveReferenceImages(referenceImages).catch((error) => {
      console.warn('Could not save reference images:', error);
      showToast('Gambar referensi gagal disimpan. Periksa ruang penyimpanan browser.');
    });
  }, [referenceImages, referenceImagesLoaded, showToast]);


  // Restore the latest complete Zeliya snapshot before enabling autosave.
  useEffect(() => {
    if (!dataBlocksReady || !referenceImagesLoaded) return;
    let cancelled = false;
    readAutoSavedProject().then(async (project) => {
      if (cancelled || !project || project.format !== 'zeliya' || !project.state) return;
      const state = project.state;
      if (Array.isArray(state.objects) && state.objects.length) {
        setObjects(state.objects);
        setActiveObjectId(state.activeObjectId || state.objects[0].id);
        if (Array.isArray(state.history) && state.history.length) {
          setHistory(state.history);
          setHistoryIndex(typeof state.historyIndex === 'number'
            ? Math.max(0, Math.min(state.historyIndex, state.history.length - 1))
            : state.history.length - 1);
        } else {
          setHistory([cloneSceneObjects(state.objects)]);
          setHistoryIndex(0);
        }
      }
      if (state.selectionMode) setSelectionMode(state.selectionMode);
      if (state.transformMode) setTransformMode(state.transformMode);
      if (state.selectionToolMode) setSelectionToolMode(state.selectionToolMode);
      if (typeof state.selectionOnlyVisible === 'boolean') setSelectionOnlyVisible(state.selectionOnlyVisible);
      if (typeof state.autoSelectBeforeTransform === 'boolean') setAutoSelectBeforeTransform(state.autoSelectBeforeTransform);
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
      setActiveDrawer(state.activeDrawer || null);
      setMaterialWorkspaceOpen(Boolean(state.materialWorkspaceOpen));
      if (Array.isArray(state.referenceImages)) setReferenceImages(state.referenceImages);
      if (state.paintSettings) setPaintSettings(state.paintSettings);
      if (state.smearSettings) setSmearSettings(state.smearSettings);
      if (state.proportionalEditing) setProportionalEditing(state.proportionalEditing);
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
      if (!cancelled) setAutoSaveReady(true);
    });
    return () => { cancelled = true; };
  }, [dataBlocksReady, referenceImagesLoaded]);

  // Keep a full Zeliya-format project snapshot in IndexedDB, including live viewport camera state.
  useEffect(() => {
    if (!autoSaveReady) return;
    let writing = false;
    const saveSnapshot = () => {
      if (writing) return;
      writing = true;
      const project = {
        format: 'zeliya',
        version: 1,
        savedAt: new Date().toISOString(),
        application: 'Zeliya',
        state: {
          objects, activeObjectId, selectionMode, transformMode, selectionToolMode,
          selectionOnlyVisible, autoSelectBeforeTransform, shadingMode, cameraProjection,
          camera: viewportRef.current?.getCameraState() ?? null,
          orbitLocked, navigationOnly, deleteBrushMode, pendingTransformMode,
          selectedVerts, selectedEdges, selectedFaces, multiSelect, loopSelect, addIntoActiveMesh,
          drawMode, activeDrawer, materialWorkspaceOpen, referenceImages, paintSettings, smearSettings, proportionalEditing,
          bridgeSettings, loopCutSettings, subdivSettings, bevelAmount, insetAmount, vertexDisplay,
          openToolSettings, bridgeSession, loopCutPickMode, loopCutSession, editMirrorPlane,
          history, historyIndex, dataBlocks: getDataBlocksSnapshot(),
        },
      };
      void writeAutoSavedProject(project).catch((error) => {
        console.warn('Zeliya browser autosave failed:', error);
      }).finally(() => { writing = false; });
    };
    const interval = window.setInterval(saveSnapshot, 900);
    const flush = () => saveSnapshot();
    window.addEventListener('pagehide', flush);
    document.addEventListener('visibilitychange', flush);
    saveSnapshot();
    return () => {
      window.clearInterval(interval);
      window.removeEventListener('pagehide', flush);
      document.removeEventListener('visibilitychange', flush);
    };
  }, [autoSaveReady, objects, activeObjectId, selectionMode, transformMode, selectionToolMode,
    selectionOnlyVisible, autoSelectBeforeTransform, shadingMode, cameraProjection, orbitLocked,
    navigationOnly, deleteBrushMode, pendingTransformMode, selectedVerts, selectedEdges, selectedFaces,
    multiSelect, loopSelect, addIntoActiveMesh, drawMode, activeDrawer, materialWorkspaceOpen,
    referenceImages, paintSettings, smearSettings, proportionalEditing, bridgeSettings, loopCutSettings, subdivSettings,
    bevelAmount, insetAmount, vertexDisplay, openToolSettings, bridgeSession, loopCutPickMode,
    loopCutSession, editMirrorPlane, history, historyIndex, dataBlocks]);

  // Persist scene objects locally (debounced)
  useEffect(() => {
    const t = window.setTimeout(() => {
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify({ objects }));
      } catch {
        // Ignore quota exceeded
      }
    }, 450);
    return () => window.clearTimeout(t);
  }, [objects]);

  useEffect(() => {
    try {
      localStorage.setItem(
        VERTEX_DISPLAY_STORAGE_KEY,
        JSON.stringify(vertexDisplay)
      );
    } catch {
      // Ignore storage errors
    }
  }, [vertexDisplay]);

  useEffect(() => {
    try {
      localStorage.setItem(
        SELECTION_SETTINGS_STORAGE_KEY,
        JSON.stringify({ selectionToolMode, autoSelectBeforeTransform, selectionOnlyVisible })
      );
    } catch {
      // Ignore storage errors
    }
  }, [selectionToolMode, autoSelectBeforeTransform, selectionOnlyVisible]);

  const projectFingerprint = useMemo(() => JSON.stringify({
    objects, activeObjectId, selectionMode, transformMode, selectionToolMode,
    selectionOnlyVisible, autoSelectBeforeTransform, shadingMode, cameraProjection,
    orbitLocked, navigationOnly, deleteBrushMode, pendingTransformMode,
    selectedVerts, selectedEdges, selectedFaces, multiSelect, loopSelect, addIntoActiveMesh,
    drawMode, activeDrawer, materialWorkspaceOpen, referenceImages, paintSettings, smearSettings, proportionalEditing,
    bridgeSettings, loopCutSettings, subdivSettings, bevelAmount, insetAmount, vertexDisplay,
    openToolSettings, bridgeSession, loopCutPickMode, loopCutSession, editMirrorPlane, dataBlocks,
  }), [objects, activeObjectId, selectionMode, transformMode, selectionToolMode, selectionOnlyVisible,
    autoSelectBeforeTransform, shadingMode, cameraProjection, orbitLocked, navigationOnly, deleteBrushMode,
    pendingTransformMode, selectedVerts, selectedEdges, selectedFaces, multiSelect, loopSelect, addIntoActiveMesh,
    drawMode, activeDrawer, materialWorkspaceOpen, referenceImages, paintSettings, smearSettings, proportionalEditing, bridgeSettings,
    loopCutSettings, subdivSettings, bevelAmount, insetAmount, vertexDisplay, openToolSettings, bridgeSession,
    loopCutPickMode, loopCutSession, editMirrorPlane, dataBlocks]);
  useEffect(() => {
    if (!dataBlocksReady) return;
    if (savedFingerprintRef.current === null) savedFingerprintRef.current = projectFingerprint;
    hasUnsavedChangesRef.current = savedFingerprintRef.current !== projectFingerprint;
  }, [projectFingerprint, dataBlocksReady]);
  useEffect(() => {
    const timer = window.setTimeout(() => {
      if (lastSavedCameraRef.current === null) lastSavedCameraRef.current = JSON.stringify(viewportRef.current?.getCameraState() ?? null);
    }, 900);
    return () => window.clearTimeout(timer);
  }, []);

  const activeObject = useMemo(
    () => objects.find((o) => o.id === activeObjectId) ?? objects[0],
    [objects, activeObjectId]
  );

  const pushHistory = useCallback(
    (nextObjects: SceneObject[]) => {
      const normalizedObjects = nextObjects.map((next) => assignNewVerticesToNearbyGroups(objects.find((previous) => previous.id === next.id), next));
      const snap = cloneSceneObjects(normalizedObjects);
      setHistory((prev) => {
        const sliced = prev.slice(0, historyIndex + 1);
        const updated = [...sliced, snap];
        if (updated.length > 40) updated.shift();
        setHistoryIndex(updated.length - 1);
        return updated;
      });
      setObjects(snap);
    },
    [historyIndex, objects]
  );

  const handleUndo = useCallback(() => {
    if (bridgeSession) {
      setBridgeSession(null);
    }
    if (loopCutSession) {
      setLoopCutSession(null);
    }
    setOpenToolSettings(null);
    setLoopCutPickMode(false);
    if (historyIndex <= 0) return;
    const prevIdx = historyIndex - 1;
    const restored = cloneSceneObjects(history[prevIdx]);
    setHistoryIndex(prevIdx);
    setObjects(restored);
    setSelectedVerts([]);
    setSelectedEdges([]);
    setSelectedFaces([]);
  }, [history, historyIndex, bridgeSession, loopCutSession]);

  const handleRedo = useCallback(() => {
    setOpenToolSettings(null);
    if (historyIndex >= history.length - 1) return;
    const nextIdx = historyIndex + 1;
    const restored = cloneSceneObjects(history[nextIdx]);
    setHistoryIndex(nextIdx);
    setObjects(restored);
    setSelectedVerts([]);
    setSelectedEdges([]);
    setSelectedFaces([]);
  }, [history, historyIndex]);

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
      if (pendingTransformMode && hasModeSelection) {
        setTransformMode(pendingTransformMode);
        setPendingTransformMode(null);
      } else if (
        autoSelectBeforeTransform &&
        !hasModeSelection &&
        (transformMode === 'translate' ||
          transformMode === 'rotate' ||
          transformMode === 'scale')
      ) {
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
      autoSelectBeforeTransform,
      transformMode,
    ]
  );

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
      setBridgeSession(null);
      setLoopCutSession(null);
      if (deleteBrushMode) restoreSelectionToolModeAfterDeleteBrush();
      setDeleteBrushMode(false);
      setOpenToolSettings(null);
      setPendingTransformMode(null);
      setLoopCutPickMode(false);
      setEditMirrorPlane(false);
      setPaintSettings((prev) => (prev.enabled ? { ...prev, enabled: false } : prev));
      if (mode === 'object') {
        setTransformMode((current) =>
          current === 'extrude' || current === 'smear' ? 'translate' : current
        );
      } else if (
        autoSelectBeforeTransform &&
        (transformMode === 'translate' ||
          transformMode === 'rotate' ||
          transformMode === 'scale')
      ) {
        setTransformMode('select');
      }
      setSelectionMode(mode);
      setSelectedVerts([]);
      setSelectedEdges([]);
      setSelectedFaces([]);
    },
    [autoSelectBeforeTransform, transformMode, deleteBrushMode, restoreSelectionToolModeAfterDeleteBrush]
  );

  const handleChangeTransformMode = useCallback(
    (mode: TransformMode) => {
      if (deleteBrushMode) restoreSelectionToolModeAfterDeleteBrush();
      setDeleteBrushMode(false);
      const hasComponentSelection =
        selectionMode === 'vertex'
          ? selectedVerts.length > 0
          : selectionMode === 'edge'
          ? selectedEdges.length > 0
          : selectionMode === 'face'
          ? selectedFaces.length > 0
          : true;
      if (
        autoSelectBeforeTransform &&
        selectionMode !== 'object' &&
        !hasComponentSelection &&
        (mode === 'translate' || mode === 'rotate' || mode === 'scale')
      ) {
        setTransformMode('select');
        setPendingTransformMode(mode);
        return;
      }
      setPendingTransformMode(null);
      setLoopCutPickMode(false);
      setEditMirrorPlane(false);
      setPaintSettings((prev) => (prev.enabled ? { ...prev, enabled: false } : prev));
      setTransformMode(mode);
      if (mode === 'extrude') {
        if (selectionMode === 'object' || selectionMode === 'vertex') {
          setSelectionMode('face');
          setSelectedVerts([]);
          setSelectedEdges([]);
          setSelectedFaces([]);
          showToast('Pilih face lalu seret panah gizmo untuk extrude');
        } else if (
          (selectionMode === 'face' && selectedFaces.length === 0) ||
          (selectionMode === 'edge' && selectedEdges.length === 0)
        ) {
          showToast('Ketuk face/edge lalu seret panah gizmo untuk extrude');
        }
      } else if (mode === 'smear') {
        if (selectionMode === 'object') {
          setSelectionMode('vertex');
          setSelectedVerts([]);
          setSelectedEdges([]);
          setSelectedFaces([]);
        }
        showToast('Smear aktif · Tahan lama tombol Smear untuk pengaturan');
      }
    },
    [
      autoSelectBeforeTransform,
      selectionMode,
      selectedVerts.length,
      selectedEdges.length,
      selectedFaces.length,
      showToast,
      deleteBrushMode,
      restoreSelectionToolModeAfterDeleteBrush,
    ]
  );

  const handleLiveMeshChange = useCallback(
    (objectId: string, newMesh: MeshData, newOrigin?: Vec3) => {
      setObjects((prev) =>
        prev.map((o) =>
          o.id === objectId
            ? {
                ...o,
                mesh: newMesh,
                origin: newOrigin ? ([...newOrigin] as Vec3) : o.origin,
              }
            : o
        )
      );
    },
    []
  );

  const handleCommitMeshTransform = useCallback(
    (
      objectId: string,
      _beforeMesh: MeshData,
      afterMesh: MeshData,
      _beforeOrigin?: Vec3,
      afterOrigin?: Vec3
    ) => {
      if (bridgeSession) setBridgeSession(null);
      const next = objects.map((o) =>
        o.id === objectId
          ? {
              ...o,
              mesh: cloneMeshData(afterMesh),
              origin: afterOrigin ? ([...afterOrigin] as Vec3) : getObjectOrigin(o),
            }
          : o
      );
      pushHistory(next);
    },
    [objects, pushHistory, bridgeSession]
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
      setBridgeSession(null);
      showToast('Bridge Edge Loop diterapkan');
      return;
    }
    if (selectionMode !== 'edge' && selectionMode !== 'face') {
      showToast('Pilih 2 edge loop atau 2 face terlebih dahulu');
      return;
    }
    const res = startBridgeSession(
      activeObject.id,
      activeObject.mesh,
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
    const next = objects.map((o) =>
      o.id === activeObject.id ? { ...o, mesh: finalMesh } : o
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
      const next = objects.map((o) =>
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
    setBridgeSession(null);
    setOpenToolSettings(null);
    setEditMirrorPlane(false);
    setPaintSettings((ps) => (ps.enabled ? { ...ps, enabled: false } : ps));

    if (loopCutSession) {
      pushHistory(objects);
      setLoopCutSession(null);
      setLoopCutPickMode(false);
      return;
    }

    if (loopCutPickMode) {
      setLoopCutPickMode(false);
      return;
    }

    if (selectionMode === 'edge' && selectedEdges.length > 0) {
      const ok = commitLoopCutOnEdge(activeObject.id, activeObject.mesh, selectedEdges[0]);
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

  const handleBevel = useCallback(() => {
    if (!activeObject || selectionMode !== 'edge' || !selectedEdges.length) { showToast('Pilih edge terlebih dahulu untuk Bevel'); return; }
    const mesh = bevelEdgesFromMesh(activeObject.mesh, selectedEdges, bevelAmount, bevelSegments);
    pushHistory(objects.map(o => o.id === activeObject.id ? { ...o, mesh } : o));
    setSelectedVerts([]); setSelectedEdges([]); setSelectedFaces([]); setOpenToolSettings(null); showToast('Bevel diterapkan');
  }, [activeObject, selectionMode, selectedEdges, bevelAmount, bevelSegments, objects, pushHistory, showToast]);

  const handleInset = useCallback(() => {
    if (!activeObject || selectionMode !== 'face' || !selectedFaces.length) { showToast('Pilih face terlebih dahulu untuk Inset'); return; }
    const mesh = insetFacesFromMesh(activeObject.mesh, selectedFaces, insetAmount);
    pushHistory(objects.map(o => o.id === activeObject.id ? { ...o, mesh } : o));
    setSelectedVerts([]); setSelectedEdges([]); setSelectedFaces([]); setOpenToolSettings(null); showToast('Inset diterapkan');
  }, [activeObject, selectionMode, selectedFaces, insetAmount, objects, pushHistory, showToast]);

  const handleBevelPinchUpdate = useCallback((deltaPixels: number) => {
    if (bevelGesturePhase === 'width') setBevelAmount((value) => Math.max(0.005, Math.min(0.45, value + deltaPixels * 0.0015)));
    else if (bevelGesturePhase === 'segments') setBevelSegments((value) => Math.max(1, Math.min(16, value + (deltaPixels > 0 ? 1 : -1) * Math.max(1, Math.floor(Math.abs(deltaPixels) / 28)))));
  }, [bevelGesturePhase]);

  const handleBevelGestureStepComplete = useCallback(() => {
    if (bevelGesturePhase === 'width') { setBevelGesturePhase('segments'); showToast('Atur Segments dengan pinch dua jari'); }
    else if (bevelGesturePhase === 'segments') { setBevelGesturePhase('idle'); handleBevel(); }
  }, [bevelGesturePhase, handleBevel, showToast]);

  // Long-press tool settings handler
  const handleOpenToolSettings = useCallback(
    (tab: ToolSettingsTab | null) => {
      if (tab === null) {
        setBevelGesturePhase('idle');
        setOpenToolSettings(null);
        return;
      }

      if (tab === 'bevel') { setBevelGesturePhase('width'); setBevelSegments(1); }
      else setBevelGesturePhase('idle');
      setActiveDrawer(null);
      setEditMirrorPlane(false);
      setLoopCutPickMode(false);
      setPaintSettings((ps) => (ps.enabled ? { ...ps, enabled: false } : ps));

      if (tab === 'select') {
        setTransformMode('select');
        setOpenToolSettings('select');
        return;
      }

      if (tab === 'smear') {
        setTransformMode('smear');
        if (selectionMode === 'object') {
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
        if (selectionMode !== 'vertex') {
          setSelectionMode('vertex');
          setSelectedVerts([]);
          setSelectedEdges([]);
          setSelectedFaces([]);
        }
        setOpenToolSettings('vertex');
        return;
      }

      if (tab === 'delete') {
        setOpenToolSettings('delete');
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
      selectedEdges,
      selectedFaces,
    ]
  );

  const applyMeshDeletion = useCallback((nextMesh: MeshData, message: string) => {
    if (!activeObject) return;
    const next = objects.map((o) => o.id === activeObject.id ? { ...o, mesh: nextMesh } : o);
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
    applyMeshDeletion(
      nextMesh,
      dissolveLoopCrossings
        ? 'Edge Loop di-dissolve dan edge silang disambungkan'
        : 'Edge berhasil di-dissolve'
    );
  }, [activeObject, selectionMode, selectedEdges, applyMeshDeletion]);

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
    if (!activeObject || !deleteBrushMode) return;
    const nextMesh = deleteSelectionFromMesh(activeObject.mesh, selectionMode, verts, edges, faces);
    applyMeshDeletion(nextMesh, 'Elemen pada sapuan brush dihapus');
  }, [activeObject, deleteBrushMode, selectionMode, applyMeshDeletion]);

  const handleDeleteSelected = useCallback(() => {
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
          mirror: createDefaultMirror(),
          subdivide: createDefaultSubdivide(),
          smoothMod: createDefaultSmoothModifier(),
          shrinkwrap: createDefaultShrinkwrap(),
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
    [addIntoActiveMesh, activeObject, objects, pushHistory, showToast]
  );

  const handleDrawObject = useCallback(
    (
      start: Vec3,
      end: Vec3,
      normal: Vec3,
      axisX: Vec3,
      axisZ: Vec3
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
      const height = Math.max(0.2, Math.max(width, depth) * 0.6);
      const center: Vec3 = [
        (start[0] + end[0]) / 2 + normal[0] * height / 2,
        (start[1] + end[1]) / 2 + normal[1] * height / 2,
        (start[2] + end[2]) / 2 + normal[2] * height / 2,
      ];
      const mesh = createBoxMesh(
        width,
        height,
        depth,
        center,
        axisX,
        normal,
        axisZ
      );
      const id = `obj-${Date.now().toString(36)}`;
      const newObj: SceneObject = {
        id,
        name: `Objek Gambar ${objects.length + 1}`,
        mesh,
        origin: computeMeshOrigin(mesh),
        color: '#cbd5e1',
        roughness: 0.45,
        metalness: 0.1,
        ...createDefaultMaterialGraph('#cbd5e1'),
        mirror: createDefaultMirror(),
        subdivide: createDefaultSubdivide(),
        smoothMod: createDefaultSmoothModifier(),
        shrinkwrap: createDefaultShrinkwrap(),
        smoothShading: false,
        visible: true,
      };
      pushHistory([...objects, newObj]);
      setActiveObjectId(id);
      setSelectedVerts([]);
      setSelectedEdges([]);
      setSelectedFaces([]);
      setDrawMode(false);
      showToast('Objek hasil gambar ditambahkan');
    },
    [objects, pushHistory, showToast]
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
    setPaintSettings((ps) => (ps.enabled ? { ...ps, enabled: false } : ps));
    setEditMirrorPlane((prev) => {
      const next = !prev;
      if (next) showToast('Seret panah gizmo untuk menggeser bidang Mirror');
      return next;
    });
  }, [activeObject, showToast]);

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

  const handleApplyAllModifiers = useCallback(() => {
    if (!activeObject) return;
    const evaluated = evaluateObjectModifiers(activeObject, objects).mesh;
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
            shrinkwrap: { ...getShrinkwrapConfig(o), enabled: false },
          }
        : o
    );
    pushHistory(next);
    setSelectedVerts([]);
    setSelectedEdges([]);
    setSelectedFaces([]);
    showToast('Semua modifier diterapkan permanen');
  }, [activeObject, objects, pushHistory, showToast]);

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
      const next = objects.map((o) => (o.id === id ? { ...o, ...patch } : o));
      pushHistory(next);
    },
    [objects, pushHistory]
  );

  const handleDeleteObject = useCallback(
    (id: string) => {
      if (objects.length <= 1) return;
      const next = objects
        .filter((o) => o.id !== id)
        .map((o) => {
          const sw = getShrinkwrapConfig(o);
          if (sw.targetObjectId === id) {
            return { ...o, shrinkwrap: { ...sw, targetObjectId: null } };
          }
          return o;
        });
      pushHistory(next);
      if (activeObjectId === id) {
        setActiveObjectId(next[0].id);
        setSelectedVerts([]);
        setSelectedEdges([]);
        setSelectedFaces([]);
      }
    },
    [objects, activeObjectId, pushHistory]
  );

  const handleAutoUnwrap = useCallback(() => {
    if (!activeObject) return;
    const { mesh: unwrapped, islandCount } = autoUnwrapMesh(activeObject.mesh);
    const next = objects.map((o) =>
      o.id === activeObject.id ? { ...o, mesh: unwrapped } : o
    );
    pushHistory(next);
    showToast(`Auto UV Unwrap selesai (${islandCount} UV island)`);
  }, [activeObject, objects, pushHistory, showToast]);

  useEffect(() => {
    const requestUnwrap = (event: Event) => {
      const detail = (event as CustomEvent<{ objectId?: string }>).detail;
      if (!detail?.objectId) return;
      const target = objects.find((item) => item.id === detail.objectId);
      if (!target) return;
      const { mesh: unwrapped } = autoUnwrapMesh(target.mesh);
      pushHistory(objects.map((item) => item.id === target.id ? { ...item, mesh: unwrapped } : item));
      showToast('UV Wrap selesai');
    };
    window.addEventListener('forma3d-request-uv-unwrap', requestUnwrap);
    return () => window.removeEventListener('forma3d-request-uv-unwrap', requestUnwrap);
  }, [objects, pushHistory, showToast]);

  const handleCommitTexture = useCallback(
    (objectId: string, dataUrl: string, imageBlockId?: string) => {
      const next = objects.map((o) => {
        if (o.id !== objectId) return o;
        const materialNodes = imageBlockId
          ? (o.materialNodes ?? []).map((node) =>
              node.type === 'imageTexture' && node.imageBlockId === imageBlockId
                ? { ...node, imageDataUrl: dataUrl }
                : node
            )
          : o.materialNodes;
        return { ...o, textureDataUrl: dataUrl, materialNodes };
      });
      pushHistory(next);
    },
    [objects, pushHistory]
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

  const handleToggleDrawer = useCallback(
    (tab: DrawerTab) => {
      const nextTab = activeDrawer === tab ? null : tab;
      setActiveDrawer(nextTab);
      if (nextTab) {
        setOpenToolSettings(null);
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
    [activeDrawer, activeObject, objects, pushHistory, showToast]
  );

  const handleResetScene = useCallback(() => {
    const init = createInitialObjects();
    setBridgeSession(null);
    setLoopCutSession(null);
    setLoopCutPickMode(false);
    setEditMirrorPlane(false);
    setPaintSettings((ps) => ({ ...ps, enabled: false }));
    pushHistory(init);
    setActiveObjectId(init[0].id);
    setSelectedVerts([]);
    setSelectedEdges([]);
    setSelectedFaces([3]);
    setReferenceImages([]);
    showToast('Scene di-reset');
  }, [pushHistory, showToast]);

  const handleLoadProjectFile = useCallback(async (file: File) => {
    const currentCamera = JSON.stringify(viewportRef.current?.getCameraState() ?? null);
    const cameraChanged = lastSavedCameraRef.current !== null && lastSavedCameraRef.current !== currentCamera;
    if ((hasUnsavedChangesRef.current || cameraChanged) && !window.confirm('Project memiliki perubahan yang belum disimpan. Overwrite?')) return;
    try {
      const fileText = await file.text();
      const extension = file.name.toLowerCase().split('.').pop();
      if (extension === 'obj') {
        const loaded = parseOBJProject(fileText);
        if (!loaded.length) throw new Error('File OBJ tidak memiliki mesh yang valid.');
        setObjects(loaded); setActiveObjectId(loaded[0].id); setSelectionMode('object');
        setSelectedVerts([]); setSelectedEdges([]); setSelectedFaces([]);
        setHistory([cloneSceneObjects(loaded)]); setHistoryIndex(0);
        setBridgeSession(null); setLoopCutSession(null); setLoopCutPickMode(false); setEditMirrorPlane(false);
        setReferenceImages([]);
        showToast('OBJ berhasil dibuka');
      } else if (extension === 'zeliya') {
        const project = JSON.parse(fileText) as { format?: string; version?: number; state?: Record<string, any> };
        const state = project.state;
        if (project.format !== 'zeliya' || !state || !Array.isArray(state.objects) || state.objects.length === 0) throw new Error('File Zeliya tidak valid atau tidak didukung.');
        const loaded = state.objects as SceneObject[];
        setObjects(loaded); setActiveObjectId(state.activeObjectId || loaded[0].id);
        if (state.selectionMode) setSelectionMode(state.selectionMode);
        if (state.transformMode) setTransformMode(state.transformMode);
        if (state.selectionToolMode) setSelectionToolMode(state.selectionToolMode);
        if (typeof state.selectionOnlyVisible === 'boolean') setSelectionOnlyVisible(state.selectionOnlyVisible);
        if (typeof state.autoSelectBeforeTransform === 'boolean') setAutoSelectBeforeTransform(state.autoSelectBeforeTransform);
        if (state.shadingMode) setShadingMode(state.shadingMode);
        if (state.cameraProjection) setCameraProjection(state.cameraProjection);
        if (typeof state.orbitLocked === 'boolean') setOrbitLocked(state.orbitLocked);
        if (typeof state.navigationOnly === 'boolean') setNavigationOnly(state.navigationOnly);
        if (typeof state.deleteBrushMode === 'boolean') setDeleteBrushMode(state.deleteBrushMode);
        if (state.pendingTransformMode !== undefined) setPendingTransformMode(state.pendingTransformMode);
        setSelectedVerts(state.selectedVerts || []); setSelectedEdges(state.selectedEdges || []); setSelectedFaces(state.selectedFaces || []);
        setMultiSelect(Boolean(state.multiSelect)); setLoopSelect(Boolean(state.loopSelect)); setAddIntoActiveMesh(Boolean(state.addIntoActiveMesh));
        setDrawMode(Boolean(state.drawMode)); setActiveDrawer(state.activeDrawer || null); setMaterialWorkspaceOpen(Boolean(state.materialWorkspaceOpen));
        setReferenceImages(state.referenceImages || []);
        if (state.paintSettings) setPaintSettings(state.paintSettings); if (state.smearSettings) setSmearSettings(state.smearSettings);
        if (state.bridgeSettings) setBridgeSettings(state.bridgeSettings); if (state.loopCutSettings) setLoopCutSettings(state.loopCutSettings);
        if (state.subdivSettings) setSubdivSettings(state.subdivSettings);
        if (typeof state.bevelAmount === 'number') setBevelAmount(state.bevelAmount); if (typeof state.insetAmount === 'number') setInsetAmount(state.insetAmount);
        if (state.vertexDisplay) setVertexDisplay(state.vertexDisplay); setOpenToolSettings(state.openToolSettings || null);
        setBridgeSession(state.bridgeSession || null); setLoopCutPickMode(Boolean(state.loopCutPickMode));
        setLoopCutSession(state.loopCutSession || null); setEditMirrorPlane(Boolean(state.editMirrorPlane));
        const loadedHistory = Array.isArray(state.history) && state.history.length ? state.history : [cloneSceneObjects(loaded)];
        setHistory(loadedHistory); setHistoryIndex(typeof state.historyIndex === 'number' ? Math.min(state.historyIndex, loadedHistory.length - 1) : loadedHistory.length - 1);
        if (Array.isArray(state.dataBlocks)) await replaceDataBlocks(state.dataBlocks);
        if (state.camera) window.setTimeout(() => { viewportRef.current?.setCameraState(state.camera); lastSavedCameraRef.current = JSON.stringify(state.camera); }, 120);
        showToast('Project Zeliya berhasil dibuka');
      } else throw new Error('Format tidak didukung. Pilih file .zeliya atau .obj.');
      if (extension === 'obj') lastSavedCameraRef.current = JSON.stringify(viewportRef.current?.getCameraState() ?? null);
      hasUnsavedChangesRef.current = false; savedFingerprintRef.current = null;
    } catch (error) { showToast(error instanceof Error ? error.message : 'Gagal membuka project'); }
  }, [showToast]);

  const handleSaveZeliya = useCallback(() => {
    const project = {
      format: 'zeliya',
      version: 1,
      savedAt: new Date().toISOString(),
      application: 'Zeliya',
      state: {
        objects, activeObjectId, selectionMode, transformMode, selectionToolMode,
        selectionOnlyVisible, autoSelectBeforeTransform, shadingMode, cameraProjection,
        camera: viewportRef.current?.getCameraState() ?? null,
        orbitLocked, navigationOnly, deleteBrushMode, pendingTransformMode,
        selectedVerts, selectedEdges, selectedFaces,
        multiSelect, loopSelect, addIntoActiveMesh, drawMode, activeDrawer,
        materialWorkspaceOpen, referenceImages, paintSettings, smearSettings,
        bridgeSettings, loopCutSettings, subdivSettings, bevelAmount, insetAmount,
        vertexDisplay, openToolSettings, bridgeSession, loopCutPickMode, loopCutSession, editMirrorPlane,
        history, historyIndex, dataBlocks: getDataBlocksSnapshot(),
      },
    };
    const blob = new Blob([JSON.stringify(project)], { type: 'application/vnd.zeliya.project+json' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = 'untitled.zeliya';
    document.body.appendChild(anchor);
    anchor.click();
    document.body.removeChild(anchor);
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    savedFingerprintRef.current = projectFingerprint;
    lastSavedCameraRef.current = JSON.stringify(project.state.camera);
    hasUnsavedChangesRef.current = false;
    showToast('Project Zeliya berhasil disimpan');
  }, [objects, activeObjectId, selectionMode, transformMode, selectionToolMode, selectionOnlyVisible,
    autoSelectBeforeTransform, shadingMode, cameraProjection, orbitLocked, navigationOnly,
    deleteBrushMode, pendingTransformMode, selectedVerts, selectedEdges, selectedFaces, multiSelect, loopSelect, addIntoActiveMesh,
    drawMode, activeDrawer, materialWorkspaceOpen, referenceImages, paintSettings, smearSettings,
    bridgeSettings, loopCutSettings, subdivSettings, bevelAmount, insetAmount, vertexDisplay,
    openToolSettings, bridgeSession, loopCutPickMode, loopCutSession, editMirrorPlane,
    history, historyIndex, projectFingerprint, showToast]);

  const handleExportObj = useCallback(() => {
    const exportList = objects
      .filter((o) => o.visible)
      .map((o) => ({
        name: o.name,
        mesh: evaluateObjectModifiers(o, objects).mesh,
      }));
    const objContent = exportMeshesToOBJ(exportList);
    const blob = new Blob([objContent], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'forma3d-model.obj';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    showToast('File OBJ berhasil diunduh');
  }, [objects, showToast]);

  const activeModifierCount = useMemo(() => {
    if (!activeObject) return 0;
    return (
      (activeObject.mirror.enabled ? 1 : 0) +
      (getSubdivideConfig(activeObject).enabled ? 1 : 0) +
      (getSmoothModifierConfig(activeObject).enabled ? 1 : 0) +
      (getShrinkwrapConfig(activeObject).enabled ? 1 : 0)
    );
  }, [activeObject]);

  const hasSelection = useMemo(() => {
    if (selectionMode === 'object') return Boolean(activeObject);
    if (selectionMode === 'vertex') return selectedVerts.length > 0;
    if (selectionMode === 'edge') return selectedEdges.length > 0;
    return selectedFaces.length > 0;
  }, [selectionMode, activeObject, selectedVerts, selectedEdges, selectedFaces]);

  const selectionSummary = useMemo(() => {
    if (!activeObject) return '';
    if (selectionMode === 'object') {
      return `${activeObject.name} · ${activeObject.mesh.vertices.length}v ${activeObject.mesh.faces.length}f`;
    }
    if (selectionMode === 'vertex') return `${selectedVerts.length} Vert dipilih`;
    if (selectionMode === 'edge') return `${selectedEdges.length} Edge dipilih`;
    return `${selectedFaces.length} Face dipilih`;
  }, [activeObject, selectionMode, selectedVerts, selectedEdges, selectedFaces]);

  const handleCameraPreset = (preset: CameraPreset) => {
    viewportRef.current?.setCameraPreset(preset);
  };

  return (
    <div className="w-full h-full flex flex-col bg-[#111318] text-slate-100 overflow-hidden">
      <TopBar
        selectionMode={selectionMode}
        shadingMode={shadingMode}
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
      />

      {/* Central Unobstructed 3D Viewport */}
      <main className="relative flex-1 min-h-0 w-full">
        <Viewport3D
          ref={viewportRef}
          objects={objects}
          activeObjectId={activeObject?.id ?? ''}
          selectionMode={selectionMode}
          selectionToolMode={selectionToolMode}
          selectionOnlyVisible={selectionOnlyVisible}
          deleteBrushMode={deleteBrushMode}
          transformMode={transformMode}
          shadingMode={shadingMode}
          cameraProjection={cameraProjection}
          orbitLocked={orbitLocked}
          navigationOnly={navigationOnly}
          loopCutPickMode={loopCutPickMode}
          editMirrorPlane={editMirrorPlane}
          selectedVerts={selectedVerts}
          selectedEdges={selectedEdges}
          selectedFaces={selectedFaces}
          multiSelect={multiSelect}
          loopSelect={loopSelect}
          paintSettings={paintSettings}
          drawMode={drawMode}
          bevelGesturePhase={bevelGesturePhase}
          onBevelPinchUpdate={handleBevelPinchUpdate}
          onBevelGestureStepComplete={handleBevelGestureStepComplete}
          smearSettings={smearSettings}
          proportionalEditing={proportionalEditing}
          vertexDisplay={vertexDisplay}
          referenceImages={referenceImages}
          onSelectObject={(id) => {
            setActiveObjectId(id);
            setSelectedVerts([]);
            setSelectedEdges([]);
            setSelectedFaces([]);
          }}
          onUpdateSelection={handleUpdateSelection}
          onBrushDelete={handleBrushDelete}
          onPickLoopCutEdge={handlePickLoopCutEdge}
          onLiveMeshChange={handleLiveMeshChange}
          onCommitMeshTransform={handleCommitMeshTransform}
          onLiveMirrorOffset={handleLiveMirrorOffset}
          onCommitMirrorOffset={handleCommitMirrorOffset}
          onCommitTexture={handleCommitTexture}
          onDrawObject={handleDrawObject}
        />

        {drawMode && (
          <div className="absolute top-2.5 left-1/2 -translate-x-1/2 z-20 flex items-center gap-3 px-3 py-2 rounded-xl bg-[#161920]/95 border border-amber-500/40 shadow-lg">
            <span className="text-xs font-medium text-amber-100">
              Seret di permukaan objek atau ruang kosong untuk menggambar balok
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
            {editMirrorPlane
              ? 'Geser Bidang Mirror · Seret panah gizmo 3D'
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
              title={cam.label}
              aria-label={`View ${cam.label}`}
              className="w-6 h-6 min-h-0 p-0 m-0 rounded-md flex items-center justify-center text-slate-200 hover:bg-white/10 active:bg-amber-500 active:text-slate-950 transition-colors shrink-0"
            >
              <ViewportIcon pos={cam.id === 'persp' ? 'viewport' : cam.id} size={24} />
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
          className={`absolute bottom-3 left-3 z-20 min-h-[40px] px-3 rounded-xl border flex items-center gap-2 text-xs font-semibold shadow-lg transition-colors ${
            navigationOnly
              ? 'bg-amber-500 text-slate-950 border-amber-300'
              : 'bg-[#161920]/90 text-slate-200 border-white/15 hover:bg-[#222630]'
          }`}
        >
          <MousePointer2 className="w-4 h-4" />
          {navigationOnly ? 'Navigasi saja: ON' : 'Navigasi saja'}
        </button>

        {/* Non-blocking Toast Banner */}
        {toast && (
          <div className="pointer-events-none absolute bottom-3 left-1/2 -translate-x-1/2 z-30 px-4 py-2 rounded-xl bg-[#1c212b] border border-amber-500/40 text-xs font-medium text-slate-100 shadow-lg max-w-[90vw] text-center">
            {toast}
          </div>
        )}
      </main>

      <BottomDock
        selectionMode={selectionMode}
        pendingTransformMode={pendingTransformMode}
        selectionToolMode={selectionToolMode}
        selectionOnlyVisible={selectionOnlyVisible}
        autoSelectBeforeTransform={autoSelectBeforeTransform}
        transformMode={transformMode}
        multiSelect={multiSelect}
        loopSelect={loopSelect}
        activeDrawer={activeDrawer}
        materialWorkspaceOpen={materialWorkspaceOpen}
        onOpenMaterialWorkspace={() => { setActiveDrawer(null); setMaterialWorkspaceOpen(true); setEditMirrorPlane(false); setPaintSettings((ps) => ps.enabled ? { ...ps, enabled: false } : ps); }}
        activeModifierCount={activeModifierCount}
        paintEnabled={paintSettings.enabled}
        refCount={referenceImages.length}
        hasSelection={hasSelection}
        deleteBrushMode={deleteBrushMode}
        canDeleteObject={objects.length > 1 && Boolean(activeObject)}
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
        onUpdateBevelAmount={setBevelAmount}
        onUpdateInsetAmount={setInsetAmount}
        onBevel={handleBevel}
        onInset={handleInset}
        smearSettings={smearSettings}
        proportionalEditing={proportionalEditing}
        onUpdateProportionalEditing={(patch) => setProportionalEditing((prev) => ({ ...prev, ...patch }))}
        vertexDisplay={vertexDisplay}
        vertexGroups={activeObject?.vertexGroups ?? [{ id: 'default', name: 'Default', vertexIds: [], hidden: false, isDefault: true }]}
        selectedVertexCount={selectedVerts.length}
        onCreateVertexGroup={(name, parentGroupId) => {
          if (!activeObject) return;
          const groups = activeObject.vertexGroups ?? [{ id: 'default', name: 'Default', vertexIds: [], hidden: false, isDefault: true }];
          const lockedMemberIds = new Set(groups.filter((g) => g.locked).flatMap((g) => g.vertexIds));
          const assignableIds = selectedVerts.filter((id) => !lockedMemberIds.has(id));
          if (assignableIds.length === 0) {
            showToast('Vertex berada di group terkunci');
            return;
          }
          const group: VertexGroup = { id: 'vg-' + Date.now(), name, vertexIds: assignableIds, hidden: false, locked: false, parentGroupId: parentGroupId || undefined };
          const nextGroups = [...groups.map((g) => g.locked ? g : ({ ...g, vertexIds: g.vertexIds.filter((id) => !assignableIds.includes(id)) })).filter((g) => !g.isDefault), group, { id: 'default', name: 'Default', vertexIds: groups.find((g) => g.isDefault)?.vertexIds ?? [], hidden: groups.find((g) => g.isDefault)?.hidden ?? false, locked: groups.find((g) => g.isDefault)?.locked ?? false, isDefault: true }];
          pushHistory(objects.map((obj) => obj.id === activeObject.id ? { ...obj, vertexGroups: nextGroups } : obj));
          showToast('Vertex Group "' + name + '" dibuat');
        }}
        onToggleVertexGroupVisibility={(groupId) => {
          if (!activeObject) return;
          const groups = activeObject.vertexGroups ?? [{ id: 'default', name: 'Default', vertexIds: [], hidden: false, isDefault: true }];
          pushHistory(objects.map((obj) => obj.id === activeObject.id ? { ...obj, vertexGroups: groups.map((g) => g.id === groupId ? { ...g, hidden: !g.hidden } : g) } : obj));
          setSelectedVerts([]); setSelectedEdges([]); setSelectedFaces([]);
        }}
        onToggleVertexGroupLock={(groupId) => {
          if (!activeObject) return;
          const groups = activeObject.vertexGroups ?? [{ id: 'default', name: 'Default', vertexIds: [], hidden: false, isDefault: true }];
          pushHistory(objects.map((obj) => obj.id === activeObject.id ? { ...obj, vertexGroups: groups.map((g) => g.id === groupId ? { ...g, locked: !g.locked } : g) } : obj));
        }}
        onAssignSelectedToGroup={(groupId) => {
          if (!activeObject || selectedVerts.length === 0) return;
          const groups = activeObject.vertexGroups ?? [{ id: 'default', name: 'Default', vertexIds: [], hidden: false, isDefault: true }];
          const target = groups.find((g) => g.id === groupId);
          if (!target || target.locked) {
            showToast('Group terkunci — buka kunci untuk mengubah anggotanya');
            return;
          }
          const lockedMemberIds = new Set(groups.filter((g) => g.locked).flatMap((g) => g.vertexIds));
          const assignableIds = selectedVerts.filter((id) => !lockedMemberIds.has(id));
          if (assignableIds.length === 0) {
            showToast('Vertex yang dipilih berada di group terkunci');
            return;
          }
          const nextGroups = groups.map((g) => g.locked ? g : ({ ...g, vertexIds: g.id === groupId ? [...new Set([...g.vertexIds, ...assignableIds])] : g.vertexIds.filter((id) => !assignableIds.includes(id)) }));
          pushHistory(objects.map((obj) => obj.id === activeObject.id ? { ...obj, vertexGroups: nextGroups } : obj));
          showToast(assignableIds.length === selectedVerts.length ? 'Vertex dipindahkan ke group' : 'Sebagian vertex dilewati karena group terkunci');
        }}
        onChangeTransformMode={handleChangeTransformMode}
        onChangeSelectionToolMode={(mode) => {
          const nextMode = mode === selectionToolMode && mode !== 'single' ? 'single' : mode;
          if (deleteBrushMode && nextMode !== 'brush') {
            restoreSelectionToolModeAfterDeleteBrush();
            setDeleteBrushMode(false);
          }
          setSelectionToolMode(nextMode);
        }}
        onToggleAutoSelectBeforeTransform={() =>
          setAutoSelectBeforeTransform((enabled) => !enabled)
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
          setEditMirrorPlane(false);
          setPaintSettings((ps) => (ps.enabled ? { ...ps, enabled: false } : ps));
        }}
        onUpdateBridge={handleUpdateBridge}
        onCommitBridge={handleCommitBridge}
        onCancelBridge={handleCancelBridge}
        onUpdateLoopCut={handleUpdateLoopCut}
        onCommitLoopCut={handleCommitLoopCut}
        onCancelLoopCut={handleCancelLoopCut}
      >
        {activeDrawer && (
          <DrawerPanels
            activeTab={activeDrawer}
            activeObject={activeObject}
            objects={objects}
            referenceImages={referenceImages}
            paintSettings={paintSettings}
            addIntoActiveMesh={addIntoActiveMesh}
            editMirrorPlane={editMirrorPlane}
            onToggleAddIntoActiveMesh={() => setAddIntoActiveMesh((v) => !v)}
            onAddPrimitive={handleAddPrimitive}
            onStartDraw={() => {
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
            onUpdateSubdivide={handleUpdateSubdivide}
            onUpdateSubdivideLive={handleUpdateSubdivideLive}
            onApplySubdivide={handleApplySubdivide}
            onUpdateSmoothMod={handleUpdateSmoothMod}
            onUpdateSmoothModLive={handleUpdateSmoothModLive}
            onApplySmoothMod={handleApplySmoothMod}
            onUpdateShrinkwrap={handleUpdateShrinkwrap}
            onUpdateShrinkwrapLive={handleUpdateShrinkwrapLive}
            onApplyShrinkwrap={handleApplyShrinkwrap}
            onApplyAllModifiers={handleApplyAllModifiers}
            onImportReferenceFile={handleImportReferenceFile}
            onAddSampleBlueprint={handleAddSampleBlueprint}
            onUpdateReference={handleUpdateReference}
            onRemoveReference={handleRemoveReference}
            onUpdatePaintSettings={(patch) =>
              setPaintSettings((prev) => ({ ...prev, ...patch }))
            }
            onAutoUnwrap={handleAutoUnwrap}
            onCommitTexture={handleCommitTexture}
            onResetTexture={handleResetTexture}
            onDownloadTexture={handleDownloadTexture}
            onSelectObject={(id) => {
              setActiveObjectId(id);
              setSelectedVerts([]);
              setSelectedEdges([]);
              setSelectedFaces([]);
            }}
            onUpdateObject={handleUpdateObject}
            onDeleteObject={handleDeleteObject}
            onResetScene={handleResetScene}
            vertexDisplay={vertexDisplay}
            onUpdateVertexDisplay={(patch) =>
              setVertexDisplay((prev) => ({ ...prev, ...patch }))
            }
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
        />
      )}
    </div>
  );
}