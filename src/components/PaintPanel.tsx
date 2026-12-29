import React, { useEffect, useRef, useState } from 'react';
import { ColorPicker } from './ColorPicker';
import {
  ArrowLeftRight,
  Brush,
  Check,
  Download,
  Droplet,
  Copy,
  Clipboard,
  Eraser,
  Fingerprint,
  Grid,
  ImagePlus,
  Info,
  Layers,
  Lasso,
  Lock,
  PenLine,
  Plus,
  Redo2,
  Trash2,
  Eye,
  EyeOff,
  Move3d,
  Maximize2,
  MousePointer2,
  PaintBucket,
  Pipette,
  RotateCcw,
  Ruler,
  FlipHorizontal2,
  SlidersHorizontal,
  Sparkles,
  Shapes,
  Undo2,
  Unlock,
  Upload,
  X,
  BoxSelect,
  FlipVertical2,
  LayoutGrid,
  RotateCw,
  Scissors,
  Waves,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { MaterialNode, MeshData, PaintSettings, SceneObject } from '../engine/types';
import { getSeamEdgeKeys } from '../engine/edgeGroups';
import {
  extractUvIslands,
  hasValidUVs,
  relaxUvMesh,
  repackUvMesh,
  transformUvFaces,
} from '../engine/uvUnwrap';
import { UvEditOverlay, UvSelectMode } from './UvEditOverlay';
import { PaintPresetDock, PaintToolPreset } from './PaintPresetDock';
import { useImageDataBlocks } from '../engine/dataBlocks';
import {
  FRENCH_CURVE_VARIANTS,
  Point2D,
  RULER_SHAPES,
  RulerState,
  applyMultipleRulerClips,
  applyRulerEdgePostAA,
  createRulerState,
  findNearestRulerSnap,
  getFrenchCurveSvgPath,
  getRoundedRectSvgPath,
  getTriangleVertices,
  sampleFrenchCurvePoints,
} from '../engine/paintRuler';
import {
  BRUSH_TEXTURE_MODES,
  BrushDynamicsSettings,
  BrushTextureMode,
  BrushTexturePattern,
  BrushTextureSettings,
  BrushTipShape,
  DEFAULT_BRUSH_DYNAMICS,
  DEFAULT_BRUSH_TEXTURE,
  applyBrushTextureToImageData,
  applyColorJitter,
  ensureTextureGrayBuffer,
  getBuiltinBrushTextures,
  getBuiltinBrushTips,
  getCachedTextureGrayBuffer,
  importBrushTextureFile,
  importPhotoshopBrushFile,
  isParametricRoundTip,
  loadImportedBrushTextures,
  loadImportedBrushTips,
  saveImportedBrushTextures,
  saveImportedBrushTips,
} from '../engine/photoshopBrush';

type PaintLayer = { id: string; name: string; dataUrl: string; visible: boolean; opacity: number; kind?: 'raster' | 'vector'; svgContent?: string };

interface PaintPanelProps {
  activeObject: SceneObject | undefined;
  objects: SceneObject[];
  paintSettings: PaintSettings;
  onUpdatePaintSettings: (patch: Partial<PaintSettings>) => void;
  onAutoUnwrap: (options?: { strictSeamOnly?: boolean }) => void;
  onUpdateObjectMesh?: (objectId: string, nextMesh: MeshData, toastMessage?: string) => void;
  onUndoMesh?: () => void;
  onRedoMesh?: () => void;
  canUndoMesh?: boolean;
  canRedoMesh?: boolean;
  onCommitTexture: (objectId: string, dataUrl: string, imageBlockId?: string) => void;
  onSyncImageBlockData?: (imageBlockId: string, dataUrl: string) => void;
  onCreateImageDatablockForObject?: (objectId: string, block: { id: string; name: string; dataUrl: string }) => void;
  onResetTexture: (objectId: string) => void;
  onDownloadTexture: () => void;
}

function getSurfaceColorImageNode(object: SceneObject | undefined): MaterialNode | undefined {
  if (!object) return undefined;
  const nodes = object.materialNodes ?? [];
  const links = object.materialLinks ?? [];
  const byId = new Map(nodes.map(node => [node.id, node]));
  const output = nodes.find(node => node.type === 'output');
  if (!output) return undefined;
  const surfaceLink = links.find(link => link.toNodeId === output.id && link.toSocket === 'surface');
  const shader = surfaceLink ? byId.get(surfaceLink.fromNodeId) : undefined;
  if (!shader || (shader.type !== 'principled' && shader.type !== 'diffuse')) return undefined;
  const colorSocket = shader.type === 'principled' ? 'baseColor' : 'color';
  const colorLink = links.find(link => link.toNodeId === shader.id && link.toSocket === colorSocket);
  if (!colorLink) return undefined;

  // Resolve only the color branch of the shader that reaches Material Output.
  const visited = new Set<string>();
  const findImage = (nodeId: string): MaterialNode | undefined => {
    if (visited.has(nodeId)) return undefined;
    visited.add(nodeId);
    const node = byId.get(nodeId);
    if (!node) return undefined;
    if (node.type === 'imageTexture') return node;
    for (const link of links.filter(item => item.toNodeId === node.id)) {
      const found = findImage(link.fromNodeId);
      if (found) return found;
    }
    return undefined;
  };
  return findImage(colorLink.fromNodeId);
}

const PAINT_SWATCHES = [
  '#f59e0b', '#ef4444', '#38bdf8', '#22c55e', '#a78bfa', '#ffffff', '#1e293b',
  '#f97316', '#eab308', '#14b8a6', '#0ea5e9', '#6366f1', '#a855f7', '#ec4899',
  '#8b5a2b', '#c4a47b', '#64748b', '#0f172a', '#84cc16', '#f43f5e',
];

export const PaintPanel: React.FC<PaintPanelProps> = ({
  activeObject,
  objects,
  paintSettings,
  onUpdatePaintSettings,
  onAutoUnwrap,
  onUpdateObjectMesh,
  onUndoMesh,
  onRedoMesh,
  canUndoMesh,
  canRedoMesh,
  onCommitTexture,
  onSyncImageBlockData,
  onCreateImageDatablockForObject,
  onResetTexture,
  onDownloadTexture,
}) => {
  const [editorOpen, setEditorOpen] = useState(false);
  const [editorMode, setEditorMode] = useState<'paint' | 'uv'>('paint');
  const [uvSelectMode, setUvSelectMode] = useState<UvSelectMode>('island');
  const [uvSelectedFaceIds, setUvSelectedFaceIds] = useState<Set<number>>(() => new Set());
  const [uvSelectedVertexKeys, setUvSelectedVertexKeys] = useState<Set<string>>(() => new Set());
  const [uvRelaxMode, setUvRelaxMode] = useState<'preserve' | 'laplacian'>('preserve');
  const [uvRelaxStrength, setUvRelaxStrength] = useState(0.65);
  const [uvRelaxIterations, setUvRelaxIterations] = useState(28);
  const [uvRelaxPinBoundary, setUvRelaxPinBoundary] = useState(false);
  const [uvRepackPadding, setUvRepackPadding] = useState(0.02);
  const [uvRepackNormalize, setUvRepackNormalize] = useState(true);
  const [uvRepackRotate, setUvRepackRotate] = useState(true);
  const [uvStrictSeamOnly, setUvStrictSeamOnly] = useState(false);
  const [uvPopover, setUvPopover] = useState<'relax' | 'repack' | 'unwrap' | null>(null);
  const uvStageRef = useRef<HTMLDivElement | null>(null);
  const [openTabs, setOpenTabs] = useState<Array<{ id: string; name: string; layers: PaintLayer[]; selectedLayerId: string }>>([]);
  const [paintSwatches, setPaintSwatches] = useState<string[]>(PAINT_SWATCHES);
  const [selectedSwatchIndex, setSelectedSwatchIndex] = useState<number>(() => {
    const idx = PAINT_SWATCHES.findIndex(hex => hex.toLowerCase() === paintSettings.color.toLowerCase());
    return idx >= 0 ? idx : 0;
  });
  const [pickerPreview, setPickerPreview] = useState<{ color: string; x: number; y: number } | null>(null);
  const pickerDragRef = useRef<{ pointerId: number; color: string | null } | null>(null);
  const pickerSampleCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const [toolSettingsOpen, setToolSettingsOpen] = useState(false);
  const toolHoldTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const toolHoldTriggeredRef = useRef(false);
  const [view, setView] = useState({ scale: 1, x: 0, y: 0 });
  const [activeTool, setActiveTool] = useState<'brush' | 'eraser' | 'smear' | 'blur' | 'fill' | 'new' | 'info' | 'unwrap' | 'reset' | 'select' | 'warp' | 'layers' | 'edit' | 'picker' | 'move' | 'shape' | 'line' | 'ruler'>('brush');
  const [rulers, setRulers] = useState<RulerState[]>(() => [createRulerState('ruler-1', 'Ruler 1')]);
  const [activeRulerId, setActiveRulerId] = useState<string>('ruler-1');
  const [rulersVisible, setRulersVisible] = useState(false);
  const [rulerAA, setRulerAA] = useState(true);
  const [rulerAAWidth, setRulerAAWidth] = useState(1.1);
  const [rulerSettingsOpen, setRulerSettingsOpen] = useState(false);
  const rulerSeqRef = useRef(2);
  const rulersRef = useRef<RulerState[]>(rulers);
  rulersRef.current = rulers;
  const rulersVisibleRef = useRef(rulersVisible);
  rulersVisibleRef.current = rulersVisible;
  const rulerAARef = useRef(rulerAA);
  rulerAARef.current = rulerAA;
  const rulerAAWidthRef = useRef(rulerAAWidth);
  rulerAAWidthRef.current = rulerAAWidth;
  const rulerOrigPatchRef = useRef<HTMLCanvasElement | null>(null);
  const strokeRulerSnapRef = useRef(false);
  const strokeSnapRulerIdRef = useRef<string | null>(null);
  const rulerDragRef = useRef<{
    pointerId: number;
    rulerId: string;
    mode: 'move' | 'rotate' | 'resize-w' | 'resize-h' | 'resize-both' | 'resize-left' | 'resize-right';
    startPointer: Point2D;
    startRuler: RulerState;
    startAngle: number;
    signX: number;
    signY: number;
  } | null>(null);
  const activeRuler = React.useMemo(
    () => rulers.find(r => r.id === activeRulerId) ?? rulers[0] ?? null,
    [rulers, activeRulerId]
  );
  const updateRulerById = (id: string, patch: Partial<RulerState> | ((curr: RulerState) => RulerState)) => {
    setRulers(list =>
      list.map(item =>
        item.id === id ? (typeof patch === 'function' ? patch(item) : { ...item, ...patch }) : item
      )
    );
  };
  const addNewRuler = () => {
    const nextNum = rulerSeqRef.current++;
    const id = `ruler-${nextNum}`;
    const offset = ((nextNum - 1) % 5) * 48;
    const nextShape: RulerState['shape'] = nextNum % 2 === 0 ? 'ellipse' : 'straight';
    const nextRuler = createRulerState(id, `Ruler ${nextNum}`, {
      shape: nextShape,
      cx: Math.min(820, 420 + offset),
      cy: Math.min(820, 420 + offset),
      width: nextShape === 'straight' ? 620 : 340,
      height: nextShape === 'straight' ? 360 : 340,
      rotation: nextShape === 'straight' ? 90 : 0,
    });
    setRulers(list => [...list, nextRuler]);
    setActiveRulerId(id);
    setRulersVisible(true);
  };
  const deleteRulerById = (id: string) => {
    setRulers(list => {
      if (list.length <= 1) return list;
      const filtered = list.filter(r => r.id !== id);
      if (activeRulerId === id && filtered[0]) setActiveRulerId(filtered[0].id);
      return filtered;
    });
  };
  const [lineDraft, setLineDraft] = useState<{start:{x:number;y:number};end:{x:number;y:number};control:{x:number;y:number};stage:1|2|3}|null>(null);
  const lineDragRef = useRef<{pointerId:number}|null>(null);
  const [navigationOnly, setNavigationOnly] = useState(false);
  const [shapeType, setShapeType] = useState<'rectangle' | 'roundedRect' | 'ellipse' | 'line' | 'triangle' | 'polygon' | 'star' | 'arrow'>('rectangle');
  const [shapeMode, setShapeMode] = useState<'vector' | 'raster'>('vector');
  const [shapeFill, setShapeFill] = useState(true);
  const [shapeStroke, setShapeStroke] = useState(true);
  const [shapeFillColor, setShapeFillColor] = useState<string | null>(null);
  const [shapeStrokeColor, setShapeStrokeColor] = useState<string | null>(null);
  const [shapeStrokeWidth, setShapeStrokeWidth] = useState(5);
  const [shapeStrokeDash, setShapeStrokeDash] = useState<'solid' | 'dashed' | 'dotted'>('solid');
  const [shapeCornerRadius, setShapeCornerRadius] = useState(28);
  const [shapeSides, setShapeSides] = useState(6);
  const [shapeInnerRatio, setShapeInnerRatio] = useState(0.45);
  const [shapeLockAspect, setShapeLockAspect] = useState(false);
  const [shapeFromCenter, setShapeFromCenter] = useState(false);
  const shapeDragRef = useRef<{ pointerId: number; anchor: {x:number;y:number}; start: {x:number;y:number}; end: {x:number;y:number} } | null>(null);
  const shapePreviewRef = useRef<HTMLCanvasElement | null>(null);
  const shapePreviewSequenceRef = useRef(0);
  const [pendingShape, setPendingShape] = useState<{ start: {x:number;y:number}; end: {x:number;y:number}; rotation: number } | null>(null);
  const shapeTransformDragRef = useRef<{ pointerId:number; handleIndex:number; bounds:{x:number;y:number;width:number;height:number}; start:{x:number;y:number}; end:{x:number;y:number}; rotation:number; startAngle:number; startPointer:{x:number;y:number} } | null>(null);
  const [smearGroupTool, setSmearGroupTool] = useState<'smear' | 'blur'>('smear');
  const [smearPickerOpen, setSmearPickerOpen] = useState(false);
  const [selectionMode, setSelectionMode] = useState<'freehand' | 'polygon'>('freehand');
  const [selectionModePickerOpen, setSelectionModePickerOpen] = useState(false);
  const [smearStrength, setSmearStrength] = useState(72);
  const [blurStrength, setBlurStrength] = useState(65);
  const [historyState, setHistoryState] = useState({ canUndo: false, canRedo: false });
  const [brushHardness, setBrushHardness] = useState(DEFAULT_BRUSH_DYNAMICS.hardness);
  const [brushFlow, setBrushFlow] = useState(DEFAULT_BRUSH_DYNAMICS.flow);
  const [brushSpacing, setBrushSpacing] = useState(DEFAULT_BRUSH_DYNAMICS.spacing);
  const [brushBlend, setBrushBlend] = useState<GlobalCompositeOperation>(DEFAULT_BRUSH_DYNAMICS.blend);
  const [brushPreset, setBrushPreset] = useState<'hard' | 'soft' | 'airbrush' | 'pencil'>('hard');
  const [activeToolPresetId, setActiveToolPresetId] = useState<string>('hard-round');
  const [brushSettingsTab, setBrushSettingsTab] = useState<'tip' | 'dynamics' | 'scatter' | 'texture'>('tip');
  const [brushTexture, setBrushTexture] = useState<BrushTextureSettings>({ ...DEFAULT_BRUSH_TEXTURE });
  const [builtinBrushTextures] = useState<BrushTexturePattern[]>(() => getBuiltinBrushTextures());
  const [importedBrushTextures, setImportedBrushTextures] = useState<BrushTexturePattern[]>([]);
  const [textureBufferVersion, setTextureBufferVersion] = useState(0);
  const textureImportInputRef = useRef<HTMLInputElement | null>(null);
  const textureRawStrokeRef = useRef<HTMLCanvasElement | null>(null);
  const textureRawCtxRef = useRef<{ canvas: HTMLCanvasElement | null; ctx: CanvasRenderingContext2D | null }>({ canvas: null, ctx: null });
  const textureDabCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const textureAppliedDirtyRef = useRef<{ active: boolean; minX: number; minY: number; maxX: number; maxY: number }>({
    active: false, minX: 0, minY: 0, maxX: 0, maxY: 0,
  });
  const allBrushTextures = React.useMemo(
    () => [...builtinBrushTextures, ...importedBrushTextures],
    [builtinBrushTextures, importedBrushTextures]
  );
  const activeBrushTexture = React.useMemo(
    () => allBrushTextures.find((t) => t.id === brushTexture.patternId) ?? builtinBrushTextures[0],
    [allBrushTextures, brushTexture.patternId, builtinBrushTextures]
  );
  const [brushDynamics, setBrushDynamics] = useState<Omit<BrushDynamicsSettings, 'hardness' | 'flow' | 'spacing' | 'blend'>>({
    roundness: DEFAULT_BRUSH_DYNAMICS.roundness,
    angle: DEFAULT_BRUSH_DYNAMICS.angle,
    flipX: DEFAULT_BRUSH_DYNAMICS.flipX,
    flipY: DEFAULT_BRUSH_DYNAMICS.flipY,
    sizeJitter: DEFAULT_BRUSH_DYNAMICS.sizeJitter,
    angleJitter: DEFAULT_BRUSH_DYNAMICS.angleJitter,
    roundnessJitter: DEFAULT_BRUSH_DYNAMICS.roundnessJitter,
    followStrokeAngle: DEFAULT_BRUSH_DYNAMICS.followStrokeAngle,
    pressureSize: DEFAULT_BRUSH_DYNAMICS.pressureSize,
    pressureOpacity: DEFAULT_BRUSH_DYNAMICS.pressureOpacity,
    scatter: DEFAULT_BRUSH_DYNAMICS.scatter,
    scatterCount: DEFAULT_BRUSH_DYNAMICS.scatterCount,
    hueJitter: DEFAULT_BRUSH_DYNAMICS.hueJitter,
    saturationJitter: DEFAULT_BRUSH_DYNAMICS.saturationJitter,
    brightnessJitter: DEFAULT_BRUSH_DYNAMICS.brightnessJitter,
    smoothing: DEFAULT_BRUSH_DYNAMICS.smoothing,
    wetEdges: DEFAULT_BRUSH_DYNAMICS.wetEdges,
  });
  const [builtinBrushTips] = useState<BrushTipShape[]>(() => getBuiltinBrushTips());
  const [importedBrushTips, setImportedBrushTips] = useState<BrushTipShape[]>([]);
  const [activeBrushTipId, setActiveBrushTipId] = useState<string>('builtin-hard');
  const [brushImportStatus, setBrushImportStatus] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const brushImportInputRef = useRef<HTMLInputElement | null>(null);
  const brushPreviewCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const brushTipImgCacheRef = useRef<Map<string, HTMLImageElement>>(new Map());
  const brushTintCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const brushStrokePressureRef = useRef(1);
  const allBrushTips = React.useMemo(
    () => [...builtinBrushTips, ...importedBrushTips],
    [builtinBrushTips, importedBrushTips]
  );
  const activeBrushTip = React.useMemo(
    () => allBrushTips.find((t) => t.id === activeBrushTipId) ?? builtinBrushTips[0],
    [allBrushTips, activeBrushTipId, builtinBrushTips]
  );
  const activeBrushTipImageRef = useRef<HTMLImageElement | null>(null);
  const [tipImageVersion, setTipImageVersion] = useState(0);

  useEffect(() => {
    let cancelled = false;
    loadImportedBrushTips().then((saved) => {
      if (!cancelled && saved.length > 0) setImportedBrushTips(saved);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!activeBrushTip) {
      activeBrushTipImageRef.current = null;
      return;
    }
    const cached = brushTipImgCacheRef.current.get(activeBrushTip.id);
    if (cached && cached.complete) {
      activeBrushTipImageRef.current = cached;
      return;
    }
    const img = new Image();
    img.onload = () => {
      brushTipImgCacheRef.current.set(activeBrushTip.id, img);
      if (activeBrushTipId === activeBrushTip.id) {
        activeBrushTipImageRef.current = img;
        setTipImageVersion((v) => v + 1);
      }
    };
    img.src = activeBrushTip.dataUrl;
  }, [activeBrushTip, activeBrushTipId]);

  useEffect(() => {
    let cancelled = false;
    loadImportedBrushTextures().then((saved) => {
      if (!cancelled && saved.length > 0) setImportedBrushTextures(saved);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!activeBrushTexture) return;
    if (getCachedTextureGrayBuffer(activeBrushTexture.id)) return;
    let cancelled = false;
    ensureTextureGrayBuffer(activeBrushTexture).then((buf) => {
      if (!cancelled && buf) setTextureBufferVersion((v) => v + 1);
    });
    return () => {
      cancelled = true;
    };
  }, [activeBrushTexture]);

  const updateBrushTexture = (patch: Partial<BrushTextureSettings>) => {
    setBrushTexture((curr) => ({ ...curr, ...patch }));
  };

  const handleImportTextureFile = async (file?: File) => {
    if (!file) return;
    setBrushImportStatus(null);
    try {
      const pattern = await importBrushTextureFile(file);
      const next = [...importedBrushTextures, pattern];
      setImportedBrushTextures(next);
      await saveImportedBrushTextures(next);
      setBrushTexture((curr) => ({ ...curr, enabled: true, patternId: pattern.id }));
      setTextureBufferVersion((v) => v + 1);
      setBrushImportStatus({ kind: 'ok', text: `Texture "${pattern.name}" berhasil diimpor.` });
    } catch (err) {
      setBrushImportStatus({
        kind: 'err',
        text: err instanceof Error ? err.message : 'Gagal mengimpor file texture.',
      });
    }
  };

  const handleDeleteImportedTexture = async (patternId: string) => {
    const next = importedBrushTextures.filter((t) => t.id !== patternId);
    setImportedBrushTextures(next);
    await saveImportedBrushTextures(next);
    if (brushTexture.patternId === patternId) {
      setBrushTexture((curr) => ({ ...curr, patternId: builtinBrushTextures[0]?.id ?? 'tex-paper' }));
    }
  };

  const updateBrushDynamics = (patch: Partial<typeof brushDynamics>) => {
    setBrushDynamics((curr) => ({ ...curr, ...patch }));
  };

  const selectBrushTip = (tip: BrushTipShape) => {
    setActiveBrushTipId(tip.id);
    if (tip.id === 'builtin-hard') setBrushPreset('hard');
    else if (tip.id === 'builtin-soft') setBrushPreset('soft');
    else if (tip.id === 'builtin-airbrush') setBrushPreset('airbrush');
    else if (tip.id === 'builtin-pencil') setBrushPreset('pencil');
    if (tip.defaults) {
      if (typeof tip.defaults.hardness === 'number') setBrushHardness(tip.defaults.hardness);
      if (typeof tip.defaults.flow === 'number') setBrushFlow(tip.defaults.flow);
      if (typeof tip.defaults.spacing === 'number') setBrushSpacing(tip.defaults.spacing);
      if (typeof tip.defaults.size === 'number') onUpdatePaintSettings({ size: tip.defaults.size });
      if (typeof tip.defaults.opacity === 'number') onUpdatePaintSettings({ opacity: tip.defaults.opacity });
      setBrushDynamics((curr) => ({
        ...curr,
        ...(tip.defaults!.roundness !== undefined ? { roundness: tip.defaults!.roundness } : {}),
        ...(tip.defaults!.angle !== undefined ? { angle: tip.defaults!.angle } : {}),
        ...(tip.defaults!.flipX !== undefined ? { flipX: tip.defaults!.flipX } : {}),
        ...(tip.defaults!.flipY !== undefined ? { flipY: tip.defaults!.flipY } : {}),
        ...(tip.defaults!.sizeJitter !== undefined ? { sizeJitter: tip.defaults!.sizeJitter } : {}),
        ...(tip.defaults!.angleJitter !== undefined ? { angleJitter: tip.defaults!.angleJitter } : {}),
        ...(tip.defaults!.roundnessJitter !== undefined ? { roundnessJitter: tip.defaults!.roundnessJitter } : {}),
        ...(tip.defaults!.followStrokeAngle !== undefined ? { followStrokeAngle: tip.defaults!.followStrokeAngle } : {}),
        ...(tip.defaults!.scatter !== undefined ? { scatter: tip.defaults!.scatter } : {}),
        ...(tip.defaults!.scatterCount !== undefined ? { scatterCount: tip.defaults!.scatterCount } : {}),
        ...(tip.defaults!.hueJitter !== undefined ? { hueJitter: tip.defaults!.hueJitter } : {}),
        ...(tip.defaults!.saturationJitter !== undefined ? { saturationJitter: tip.defaults!.saturationJitter } : {}),
        ...(tip.defaults!.brightnessJitter !== undefined ? { brightnessJitter: tip.defaults!.brightnessJitter } : {}),
        ...(tip.defaults!.smoothing !== undefined ? { smoothing: tip.defaults!.smoothing } : {}),
        ...(tip.defaults!.wetEdges !== undefined ? { wetEdges: tip.defaults!.wetEdges } : {}),
      }));
    }
  };

  const handleSelectToolPreset = (preset: PaintToolPreset) => {
    setActiveToolPresetId(preset.id);
    setActiveTool('brush');
    setNavigationOnly(false);
    const matchingTip = builtinBrushTips.find((t) => t.id === preset.tipId);
    if (matchingTip) {
      selectBrushTip(matchingTip);
    } else {
      setActiveBrushTipId(preset.tipId);
    }
    setBrushHardness(preset.hardness);
    setBrushFlow(preset.flow);
    setBrushSpacing(preset.spacing);
    setBrushBlend(preset.blend);
    onUpdatePaintSettings({ size: preset.size, opacity: preset.opacity });
  };

  const handleImportBrushFile = async (file?: File) => {
    if (!file) return;
    setBrushImportStatus(null);
    try {
      const result = await importPhotoshopBrushFile(file);
      const next = [...importedBrushTips, ...result.tips];
      setImportedBrushTips(next);
      await saveImportedBrushTips(next);
      if (result.tips[0]) {
        selectBrushTip(result.tips[0]);
      }
      const warnText = result.warnings.length > 0 ? ` (${result.warnings[0]})` : '';
      setBrushImportStatus({
        kind: 'ok',
        text: `${result.tips.length} brush diimpor dari ${result.formatLabel}${warnText}`,
      });
    } catch (err) {
      setBrushImportStatus({
        kind: 'err',
        text: err instanceof Error ? err.message : 'Gagal mengimpor file brush.',
      });
    }
  };

  const handleDeleteImportedBrush = async (tipId: string) => {
    const next = importedBrushTips.filter((t) => t.id !== tipId);
    setImportedBrushTips(next);
    await saveImportedBrushTips(next);
    brushTipImgCacheRef.current.delete(tipId);
    if (activeBrushTipId === tipId) {
      setActiveBrushTipId('builtin-hard');
      setBrushPreset('hard');
    }
  };
  const [selection, setSelection] = useState<{x:number;y:number}[]>([]);
  const [showTransformControls, setShowTransformControls] = useState(false);
  const [layerTransformBounds, setLayerTransformBounds] = useState<{x:number;y:number;width:number;height:number} | null>(null);
  const transformDragRef = useRef<{pointerId:number;mode:'resize'|'scale'|'rotate';handleIndex:number;startPointer:{x:number;y:number};bounds:{x:number;y:number;width:number;height:number};center:{x:number;y:number};startAngle:number;source:HTMLCanvasElement}|null>(null);
  const moveDragRef = useRef<{pointerId:number;startX:number;startY:number;dx:number;dy:number;source:HTMLCanvasElement;cutout:HTMLCanvasElement;hasSelection:boolean}|null>(null);
  const selectionDraftRef = useRef<{x:number;y:number}[]>([]);
  const polygonLastTapRef = useRef<{ time: number; x: number; y: number } | null>(null);
  const polygonConfirmedRef = useRef(false);
  const [warpPoints, setWarpPoints] = useState<{x:number;y:number}[]>(Array.from({length:25},(_,i)=>({x:(i%5)*256,y:Math.floor(i/5)*256})));
  const [warpBounds, setWarpBounds] = useState({ x: 0, y: 0, width: 1024, height: 1024 });
  const [warpSourceUrl, setWarpSourceUrl] = useState<string | null>(null);
  const warpPreviewRef = useRef<HTMLCanvasElement | null>(null);
  const warpDragRef = useRef<number|null>(null);
  const [layers, setLayers] = useState<PaintLayer[]>([]);
  const [selectedLayerId, setSelectedLayerId] = useState('base');
  const [layersObjectId, setLayersObjectId] = useState<string | null>(null);
  const [imageBlocks, setImageBlocks] = useImageDataBlocks();
  const [clipboardImage, setClipboardImage] = useState<string | null>(null);
  const [selectedImageBlockId, setSelectedImageBlockId] = useState<string | null>(null);
  const importInputRef = useRef<HTMLInputElement | null>(null);
  const touchPointsRef = useRef<Map<number, { x: number; y: number }>>(new Map());
  const pinchRef = useRef<{ distance: number; scale: number; centerX: number; centerY: number; lastCenterX: number; lastCenterY: number } | null>(null);
  // Touch drawing is delayed briefly so a second finger can claim the gesture
  // for viewport navigation before the brush has a chance to mark the texture.
  const touchGestureLockedRef = useRef(false);
  const pendingTouchRef = useRef<{
    pointerId: number;
    startClientX: number;
    startClientY: number;
    lastClientX: number;
    lastClientY: number;
    started: boolean;
    queued: Array<{ x: number; y: number }>;
  } | null>(null);
  const touchDrawTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const strokeSaveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const localStorageSaveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pendingLocalStorageRef = useRef<{ key: string; snapshot: typeof layers } | null>(null);
  const pendingAsyncSaveRef = useRef(false);
  const openTabsRef = useRef(openTabs);
  openTabsRef.current = openTabs;
  const saveSeqRef = useRef(0);
  const isLayerDirtyRef = useRef(false);
  const lastCommittedDataUrlRef = useRef<string | null>(null);
  const layerRevMapRef = useRef<Map<string, number>>(new Map());
  const dataUrlRevCacheRef = useRef<Map<string, { url: string; rev: number }>>(new Map());
  const saveActiveLayerRef = useRef<(immediate?: boolean) => void>(() => {});
  const finishBufferedStrokeRef = useRef<() => void>(() => {});
  const flushLocalStorageSave = () => {
    if (localStorageSaveTimerRef.current) {
      clearTimeout(localStorageSaveTimerRef.current);
      localStorageSaveTimerRef.current = null;
    }
    const pending = pendingLocalStorageRef.current;
    pendingLocalStorageRef.current = null;
    if (!pending) return;
    try {
      localStorage.setItem(pending.key, JSON.stringify(pending.snapshot));
    } catch {
      // Remove any older stale snapshot if storage quota is exceeded so IndexedDB remains authoritative.
      try {
        localStorage.removeItem(pending.key);
      } catch {
        // Ignore storage errors
      }
    }
  };
  const flushPendingLayerSave = () => {
    if (drawingRef.current.active) {
      finishBufferedStrokeRef.current();
    }
    if (isLayerDirtyRef.current || strokeSaveTimerRef.current !== null || pendingAsyncSaveRef.current) {
      saveActiveLayerRef.current(true);
    }
    flushLocalStorageSave();
  };
  const spacePressedRef = useRef(false);
  const panRef = useRef<{ active: boolean; pointerId: number; lastX: number; lastY: number }>({
    active: false, pointerId: -1, lastX: 0, lastY: 0,
  });
  const paintCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const strokePreviewRef = useRef<HTMLCanvasElement | null>(null);
  const paintCtxRef = useRef<{ canvas: HTMLCanvasElement | null; ctx: CanvasRenderingContext2D | null }>({ canvas: null, ctx: null });
  const previewCtxRef = useRef<{ canvas: HTMLCanvasElement | null; ctx: CanvasRenderingContext2D | null }>({ canvas: null, ctx: null });
  const eraserBackupRef = useRef<HTMLCanvasElement | null>(null);
  const eraserBackupDirtyRef = useRef(true);
  // In-memory-only paint undo/redo stack (cleared automatically on program restart)
  const paintHistoryRef = useRef<Array<{ layerId: string; x: number; y: number; w: number; h: number; before: ImageData; after: ImageData }>>([]);
  const paintHistoryIndexRef = useRef(-1);
  const undoSnapshotRef = useRef<HTMLCanvasElement | null>(null);
  const undoSnapshotDirtyRef = useRef(true);
  const pendingHistoryPatchRef = useRef<{ entry: { layerId: string; x: number; y: number; w: number; h: number; before: ImageData; after: ImageData }; mode: 'undo' | 'redo' } | null>(null);
  const undoRedoActionRef = useRef<{ undo: () => void; redo: () => void }>({ undo: () => {}, redo: () => {} });
  // Reusable offscreen buffers for smear & blur brushes
  const effectMaskRef = useRef<{ dim: number; canvas: HTMLCanvasElement } | null>(null);
  const effectPatchRef = useRef<HTMLCanvasElement | null>(null);
  const smearCarryRef = useRef<HTMLCanvasElement | null>(null);
  const blurTempRef = useRef<HTMLCanvasElement | null>(null);
  const brushStampRef = useRef<{ key: string; canvas: HTMLCanvasElement; half: number } | null>(null);
  const canvasRectRef = useRef<{ left: number; top: number; width: number; height: number; canvasW: number; canvasH: number } | null>(null);
  const strokeDirtyRef = useRef<{ active: boolean; minX: number; minY: number; maxX: number; maxY: number }>({
    active: false, minX: 0, minY: 0, maxX: 0, maxY: 0,
  });
  const strokeModeRef = useRef<{
    target: 'direct' | 'buffered' | 'eraser' | 'smear' | 'blur';
    blend: GlobalCompositeOperation;
    opacity: number;
    flowAlpha: number;
    radius: number;
    spacing: number;
    distRemainder: number;
    hasClip: boolean;
    ctxSaved: boolean;
    strokeTexture?: boolean;
  }>({
    target: 'buffered',
    blend: 'source-over',
    opacity: 1,
    flowAlpha: 1,
    radius: 10,
    spacing: 2,
    distRemainder: 0,
    hasClip: false,
    ctxSaved: false,
  });
  const canvasReadyRef = useRef(false);
  const canvasRenderVersionRef = useRef(0);
  const layersBelowRef = useRef<HTMLCanvasElement | null>(null);
  const layersAboveRef = useRef<HTMLCanvasElement | null>(null);
  const uvOverlayRef = useRef<HTMLCanvasElement | null>(null);
  const drawingRef = useRef<{ active: boolean; lastX: number; lastY: number }>({
    active: false,
    lastX: 0,
    lastY: 0,
  });

  const uvReady = activeObject ? hasValidUVs(activeObject.mesh) : false;

  useEffect(() => {
    canvasRectRef.current = null;
  }, [view, editorOpen]);

  useEffect(() => {
    const existing = objects.filter(object => {
      if (!object.textureDataUrl) return false;
      if (editorOpen && object.id === activeObject?.id && object.textureDataUrl === lastCommittedDataUrlRef.current) return false;
      return true;
    });
    if (!existing.length) return;
    setImageBlocks(current => {
      let changed = false;
      const next = [...current];
      existing.forEach(object => {
        const linkedNode = getSurfaceColorImageNode(object);
        const linkedId = linkedNode?.imageBlockId;
        if (linkedId && next.some(block => block.id === linkedId)) {
          return;
        }
        const id = linkedId || ('image-' + object.id);
        const byId = next.findIndex(block => block.id === id);
        if (byId >= 0) {
          if (next[byId].dataUrl !== object.textureDataUrl) {
            next[byId] = { ...next[byId], dataUrl: object.textureDataUrl! };
            changed = true;
          }
        } else if (!next.some(block => block.dataUrl === object.textureDataUrl)) {
          next.push({ id, name: object.name + ' Image', dataUrl: object.textureDataUrl!, width: 1024, height: 1024 });
          changed = true;
        }
      });
      return changed ? next : current;
    });
  }, [objects, editorOpen, activeObject?.id]);

  useEffect(() => {
    if (!editorOpen) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement) return;
      if (event.code === 'Space') {
        spacePressedRef.current = true;
        event.preventDefault();
      }
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'z') {
        event.preventDefault();
        if (event.shiftKey) undoRedoActionRef.current.redo();
        else undoRedoActionRef.current.undo();
        return;
      }
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'y') {
        event.preventDefault();
        undoRedoActionRef.current.redo();
        return;
      }
      if (event.key === 'Escape') {
        flushPendingLayerSave();
        skipNextActiveCanvasRenderRef.current = null;
        setEditorOpen(false);
      }
    };
    const handleKeyUp = (event: KeyboardEvent) => {
      if (event.code === 'Space') spacePressedRef.current = false;
    };
    const handleBlur = () => { spacePressedRef.current = false; };
    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('keyup', handleKeyUp);
    window.addEventListener('blur', handleBlur);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('keyup', handleKeyUp);
      window.removeEventListener('blur', handleBlur);
    };
  }, [editorOpen]);

  const loadLayersFromStorage = (storageKey: string, fallbackUrl: string, legacyKey?: string) => {
    let stored: PaintLayer[] = [];
    try {
      const raw = localStorage.getItem('uv-editor-layers-' + storageKey) ||
        (legacyKey ? localStorage.getItem('uv-editor-layers-' + legacyKey) : null);
      if (raw) stored = JSON.parse(raw);
    } catch { stored = []; }
    const valid = stored.length > 0 && stored.every(item => typeof item.id === 'string' && typeof item.dataUrl === 'string');
    if (fallbackUrl) {
      // Single-layer textures stored in IndexedDB/materialNodes are always newer than quota-limited localStorage.
      if (!valid || (stored.length === 1 && stored[0].dataUrl !== fallbackUrl)) {
        return [{ id: 'base', name: 'Base', dataUrl: fallbackUrl, visible: true, opacity: 1 }];
      }
      return stored;
    }
    return valid ? stored : [];
  };

  const getLinkedBlockInfo = (obj: SceneObject | undefined) => {
    if (!obj) return { blockId: null as string | null, dataUrl: '', name: '' };
    const linkedNode = getSurfaceColorImageNode(obj);
    const dataUrl = linkedNode?.imageDataUrl || '';
    if (!dataUrl && !linkedNode?.imageBlockId) {
      return { blockId: null as string | null, dataUrl: '', name: '' };
    }
    const blockId = linkedNode?.imageBlockId ||
      imageBlocks.find(b => b.dataUrl === dataUrl)?.id ||
      ('image-' + obj.id);
    const name = linkedNode?.imageName ||
      imageBlocks.find(b => b.id === blockId)?.name ||
      (obj.name + ' Image');
    const resolvedUrl = dataUrl || imageBlocks.find(b => b.id === blockId)?.dataUrl || '';
    return { blockId, dataUrl: resolvedUrl, name };
  };

  const isBlockLinkedToActiveObject = (blockId: string | null) => {
    if (!blockId || !activeObject) return false;
    const info = getLinkedBlockInfo(activeObject);
    if (info.blockId === blockId) return true;
    return (activeObject.materialNodes ?? []).some(
      node => node.type === 'imageTexture' && node.imageBlockId === blockId
    );
  };

  const lastInitLinkedRef = useRef<{ objectId: string | null; blockId: string | null }>({ objectId: null, blockId: null });

  useEffect(() => {
    if (!activeObject || !editorOpen) return;
    const info = getLinkedBlockInfo(activeObject);
    if (info.blockId) {
      // Prefer live in-memory tab layers so closing/reopening never overwrites fresh strokes with stale localStorage.
      const existingTab = openTabsRef.current.find(tab => tab.id === info.blockId && tab.layers.length > 0);
      if (existingTab) {
        if (selectedImageBlockId !== existingTab.id || layersObjectId !== existingTab.id) {
          setLayers(existingTab.layers);
          setLayersObjectId(existingTab.id);
          setSelectedLayerId(existingTab.selectedLayerId || existingTab.layers[0]?.id || 'base');
          setSelectedImageBlockId(existingTab.id);
        }
        lastInitLinkedRef.current = { objectId: activeObject.id, blockId: info.blockId };
      } else {
        const blockUrl = imageBlocks.find(b => b.id === info.blockId)?.dataUrl || info.dataUrl;
        if (blockUrl) {
          const initialLayers = loadLayersFromStorage(info.blockId, blockUrl, activeObject.id);
          const initialSelected = initialLayers[0]?.id ?? '';
          setOpenTabs(current => {
            const existing = current.find(tab => tab.id === info.blockId);
            if (existing) return current;
            return [...current, { id: info.blockId!, name: info.name, layers: initialLayers, selectedLayerId: initialSelected }];
          });
          setLayers(initialLayers);
          setLayersObjectId(info.blockId);
          setSelectedLayerId(initialSelected);
          setSelectedImageBlockId(info.blockId);
          lastInitLinkedRef.current = { objectId: activeObject.id, blockId: info.blockId };
        }
      }
    } else {
      // Keep any other datablock tabs the user explicitly opened; otherwise clear workspace.
      lastInitLinkedRef.current = { objectId: activeObject.id, blockId: null };
      setOpenTabs(current => {
        if (current.length > 0) return current;
        setLayers([]);
        setLayersObjectId(null);
        setSelectedLayerId('');
        setSelectedImageBlockId(null);
        return current;
      });
    }
    setSelection([]);
    setWarpPoints(Array.from({length:25},(_,i)=>({x:(i%5)*256,y:Math.floor(i/5)*256})));
  }, [activeObject?.id, editorOpen]);

  useEffect(() => {
    const activeTabKey = selectedImageBlockId || layersObjectId;
    if (!activeTabKey || layersObjectId !== activeTabKey || layers.length === 0) return;
    const key = 'uv-editor-layers-' + activeTabKey;
    const snapshot = layers;
    setOpenTabs(current => {
      const idx = current.findIndex(tab => tab.id === activeTabKey);
      if (idx < 0) return current;
      if (current[idx].layers === snapshot && current[idx].selectedLayerId === selectedLayerId) return current;
      return current.map((tab, i) => i === idx ? { ...tab, layers: snapshot, selectedLayerId } : tab);
    });
    pendingLocalStorageRef.current = { key, snapshot };
    if (localStorageSaveTimerRef.current) clearTimeout(localStorageSaveTimerRef.current);
    localStorageSaveTimerRef.current = setTimeout(() => {
      localStorageSaveTimerRef.current = null;
      if (drawingRef.current.active) return;
      flushLocalStorageSave();
    }, 350);
    return () => {
      if (localStorageSaveTimerRef.current) {
        clearTimeout(localStorageSaveTimerRef.current);
        localStorageSaveTimerRef.current = null;
      }
    };
  }, [layers, layersObjectId, selectedImageBlockId, selectedLayerId]);

  const selectedLayer = layers.find(item => item.id === selectedLayerId);
  useEffect(() => {
    if (!showTransformControls || !selectedLayer?.visible || !selectedLayer.dataUrl) {
      setLayerTransformBounds(null);
      return;
    }
    let cancelled = false;
    const image = new Image();
    image.onload = () => {
      if (cancelled) return;
      const scan = document.createElement('canvas');
      scan.width = scan.height = 1024;
      const ctx = scan.getContext('2d', { willReadFrequently: true });
      if (!ctx) return;
      ctx.clearRect(0, 0, 1024, 1024);
      ctx.drawImage(image, 0, 0, 1024, 1024);
      const pixels = ctx.getImageData(0, 0, 1024, 1024).data;
      let minX = 1024, minY = 1024, maxX = -1, maxY = -1;
      for (let y = 0; y < 1024; y++) {
        for (let x = 0; x < 1024; x++) {
          if (pixels[(y * 1024 + x) * 4 + 3] > 8) {
            if (x < minX) minX = x;
            if (y < minY) minY = y;
            if (x > maxX) maxX = x;
            if (y > maxY) maxY = y;
          }
        }
      }
      if (!cancelled) setLayerTransformBounds(maxX >= minX && maxY >= minY
        ? { x: minX, y: minY, width: maxX - minX + 1, height: maxY - minY + 1 }
        : null);
    };
    image.onerror = () => { if (!cancelled) setLayerTransformBounds(null); };
    image.src = selectedLayer.dataUrl;
    return () => { cancelled = true; image.onload = null; image.onerror = null; };
  }, [showTransformControls, selectedLayerId, selectedLayer?.dataUrl, selectedLayer?.visible]);

  // A brush stroke is already drawn directly onto the active canvas. Skip the
  // image reload caused by persisting that stroke, otherwise the canvas flashes
  // while the data URL is decoded again.
  const skipNextActiveCanvasRenderRef = useRef<string | null>(null);
  useEffect(() => {
    const info = getLinkedBlockInfo(activeObject);
    if (!activeObject || !info.blockId) return;
    // Only auto-open/switch when the active object's linked image block genuinely
    // changed externally — never hijack back when user picks another datablock tab.
    if (
      lastInitLinkedRef.current.objectId === activeObject.id &&
      lastInitLinkedRef.current.blockId === info.blockId
    ) return;
    const block = imageBlocks.find(item => item.id === info.blockId);
    if (!block) return;
    lastInitLinkedRef.current = { objectId: activeObject.id, blockId: block.id };
    const existingLayers = loadLayersFromStorage(block.id, block.dataUrl, activeObject.id);
    const firstLayerId = existingLayers[0]?.id ?? 'base';
    setOpenTabs(current => current.some(t => t.id === block.id)
      ? current
      : [...current, { id: block.id, name: block.name, layers: existingLayers, selectedLayerId: firstLayerId }]);
    setSelectedImageBlockId(block.id);
    setLayers(existingLayers);
    setLayersObjectId(block.id);
    setSelectedLayerId(firstLayerId);
  }, [activeObject?.id, activeObject?.materialNodes, imageBlocks]);
  useEffect(() => {
    if (!editorOpen) {
      skipNextActiveCanvasRenderRef.current = null;
      return;
    }
    const canvas = paintCanvasRef.current;
    if (!canvas) return;
    if (skipNextActiveCanvasRenderRef.current && skipNextActiveCanvasRenderRef.current === selectedLayerId) {
      skipNextActiveCanvasRenderRef.current = null;
      return;
    }
    skipNextActiveCanvasRenderRef.current = null;
    const ctx = canvas.getContext('2d'); if (!ctx) return;
    const renderVersion = ++canvasRenderVersionRef.current;
    canvasReadyRef.current = false;
    eraserBackupDirtyRef.current = true;
    undoSnapshotDirtyRef.current = true;
    isLayerDirtyRef.current = false;
    ctx.clearRect(0, 0, 1024, 1024);
    if (!selectedLayer || !selectedLayer.visible) {
      canvasReadyRef.current = true;
      return;
    }
    const img = new Image();
    img.onload = () => {
      if (renderVersion !== canvasRenderVersionRef.current) return;
      ctx.clearRect(0, 0, 1024, 1024);
      ctx.drawImage(img, 0, 0, 1024, 1024);
      const pending = pendingHistoryPatchRef.current;
      if (pending && pending.entry.layerId === selectedLayerId) {
        const patch = pending.mode === 'undo' ? pending.entry.before : pending.entry.after;
        ctx.putImageData(patch, pending.entry.x, pending.entry.y);
        pendingHistoryPatchRef.current = null;
        isLayerDirtyRef.current = true;
        scheduleActiveLayerSave();
      }
      eraserBackupDirtyRef.current = true;
      undoSnapshotDirtyRef.current = true;
      canvasReadyRef.current = true;
    };
    img.onerror = () => {
      if (renderVersion === canvasRenderVersionRef.current) canvasReadyRef.current = true;
    };
    img.src = selectedLayer.dataUrl;
  }, [selectedLayerId, selectedLayer?.dataUrl, selectedLayer?.visible, editorOpen]);

  const layerStackRenderVersionRef = useRef({ below: 0, above: 0 });
  const selectedLayerIndex = layers.findIndex(item => item.id === selectedLayerId);
  const getDataUrlRev = (layerId: string, url: string) => {
    const cached = dataUrlRevCacheRef.current.get(layerId);
    if (cached && cached.url === url) return cached.rev;
    const nextRev = (layerRevMapRef.current.get(layerId) ?? 0) + 1;
    layerRevMapRef.current.set(layerId, nextRev);
    dataUrlRevCacheRef.current.set(layerId, { url, rev: nextRev });
    return nextRev;
  };
  let surroundingLayerSignature = '';
  for (let i = 0; i < layers.length; i++) {
    if (i === selectedLayerIndex) continue;
    const layer = layers[i];
    surroundingLayerSignature += `${layer.id}:${getDataUrlRev(layer.id, layer.dataUrl)}:${layer.visible ? 1 : 0}:${layer.opacity}|`;
  }
  useEffect(() => {
    const below = layersBelowRef.current, above = layersAboveRef.current;
    if (!below || !above) return;
    const drawStack = (target: HTMLCanvasElement, stack: typeof layers, key: 'below' | 'above') => {
      const ctx = target.getContext('2d');
      if (!ctx) return;
      const version = ++layerStackRenderVersionRef.current[key];
      ctx.clearRect(0, 0, 1024, 1024);
      const visible = stack.filter(layer => layer.visible);
      let index = 0;
      const drawNext = () => {
        if (version !== layerStackRenderVersionRef.current[key]) return;
        const layer = visible[index++];
        if (!layer) return;
        const img = new Image();
        img.onload = () => {
          if (version !== layerStackRenderVersionRef.current[key]) return;
          ctx.globalAlpha = layer.opacity;
          ctx.drawImage(img, 0, 0, 1024, 1024);
          ctx.globalAlpha = 1;
          drawNext();
        };
        img.onerror = drawNext;
        img.src = layer.dataUrl;
      };
      drawNext();
    };
    const index = layers.findIndex(item => item.id === selectedLayerId);
    drawStack(below, index < 0 ? [] : layers.slice(0, index), 'below');
    drawStack(above, index < 0 ? [] : layers.slice(index + 1), 'above');
  }, [surroundingLayerSignature, selectedLayerIndex, selectedLayerId, editorOpen]);

  const switchToTab = (tabId: string, newTab?: { id: string; name: string; layers: PaintLayer[]; selectedLayerId: string }) => {
    flushPendingLayerSave();
    const outgoingId = selectedImageBlockId;
    if (outgoingId && outgoingId !== tabId) {
      setOpenTabs(current => current.map(tab => tab.id === outgoingId ? { ...tab, layers, selectedLayerId } : tab));
    }
    const target = newTab || openTabs.find(tab => tab.id === tabId);
    if (!target) return;
    if (newTab) {
      setOpenTabs(current => current.some(tab => tab.id === newTab.id)
        ? current.map(tab => tab.id === newTab.id ? newTab : tab)
        : [...current, newTab]);
    }
    cancelPendingSave();
    isLayerDirtyRef.current = false;
    eraserBackupDirtyRef.current = true;
    undoSnapshotDirtyRef.current = true;
    setSelectedImageBlockId(target.id);
    setLayers(target.layers);
    setLayersObjectId(target.id);
    setSelectedLayerId(target.selectedLayerId || target.layers[0]?.id || 'base');
    setSelection([]);
    setWarpPoints(Array.from({length:25},(_,i)=>({x:(i%5)*256,y:Math.floor(i/5)*256})));
  };

  const closeTab = (tabId: string) => {
    if (tabId === selectedImageBlockId) {
      flushPendingLayerSave();
    }
    const remaining = openTabs.filter(tab => tab.id !== tabId);
    setOpenTabs(remaining);
    if (selectedImageBlockId !== tabId) return;
    if (remaining.length > 0) {
      const nextTab = remaining[remaining.length - 1];
      cancelPendingSave();
      isLayerDirtyRef.current = false;
      eraserBackupDirtyRef.current = true;
      undoSnapshotDirtyRef.current = true;
      setSelectedImageBlockId(nextTab.id);
      setLayers(nextTab.layers);
      setLayersObjectId(nextTab.id);
      setSelectedLayerId(nextTab.selectedLayerId || nextTab.layers[0]?.id || 'base');
      setSelection([]);
    } else {
      setSelectedImageBlockId(null);
      setLayers([]);
      setLayersObjectId(null);
      setSelectedLayerId('');
      setSelection([]);
    }
  };

  const createNewImageDatablock = (customDataUrl?: string, customName?: string) => {
    if (!activeObject) return;
    flushPendingLayerSave();
    let dataUrl = customDataUrl;
    if (!dataUrl) {
      const canvas = document.createElement('canvas');
      canvas.width = 1024;
      canvas.height = 1024;
      dataUrl = canvas.toDataURL('image/png');
    }
    const id = 'image-' + Date.now();
    const baseName = customName || (activeObject.name + ' Image');
    const name = imageBlocks.some(b => b.name === baseName)
      ? `${baseName} ${imageBlocks.filter(b => b.name.startsWith(baseName)).length + 1}`
      : baseName;
    const block = { id, name, dataUrl, width: 1024, height: 1024 };
    setImageBlocks(current => [...current, block]);
    const initialLayers = [{ id: 'base', name: 'Base', dataUrl, visible: true, opacity: 1 }];
    lastInitLinkedRef.current = { objectId: activeObject.id, blockId: id };
    lastCommittedDataUrlRef.current = dataUrl;
    resetPaintHistory();
    switchToTab(id, { id, name, layers: initialLayers, selectedLayerId: 'base' });
    setActiveTool('brush');
    // Wire new Image Texture node -> Principled BSDF [baseColor] and run Auto Unwrap.
    onCreateImageDatablockForObject?.(activeObject.id, { id, name, dataUrl });
  };

  const commitLayers = (next: typeof layers, imageBlockId?: string) => {
    const blockId = imageBlockId || selectedImageBlockId || (activeObject ? 'image-' + activeObject.id : null);
    if (!blockId) return;
    setLayers(next);
    setLayersObjectId(blockId);
    setOpenTabs(current => current.map(tab => tab.id === blockId ? { ...tab, layers: next } : tab));
    const output = document.createElement('canvas');
    output.width = 1024;
    output.height = 1024;
    const ctx = output.getContext('2d');
    if (!ctx) return;
    const visible = next.filter(item => item.visible);
    let index = 0;
    const draw = () => {
      const layer = visible[index++];
      if (!layer) {
        const dataUrl = output.toDataURL('image/png');
        lastCommittedDataUrlRef.current = dataUrl;
        setImageBlocks(current => {
          const existing = current.find(item => item.id === blockId);
          const record = { id: blockId, name: existing?.name || ((activeObject?.name || 'Image') + ' Image'), dataUrl, width: 1024, height: 1024 };
          return existing ? current.map(item => item.id === blockId ? record : item) : [...current, record];
        });
        setSelectedImageBlockId(blockId);
        if (activeObject && isBlockLinkedToActiveObject(blockId)) {
          onCommitTexture(activeObject.id, dataUrl, blockId);
        } else {
          onSyncImageBlockData?.(blockId, dataUrl);
        }
        return;
      }
      const img = new Image();
      img.onload = () => {
        ctx.globalAlpha = layer.opacity;
        ctx.drawImage(img, 0, 0, 1024, 1024);
        ctx.globalAlpha = 1;
        draw();
      };
      img.onerror = draw;
      img.src = layer.dataUrl;
    };
    draw();
  };

  const importImageFile = (file?: File) => {
    if (!file || !file.type.startsWith('image/')) return;
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const canvas = document.createElement('canvas'); canvas.width = 1024; canvas.height = 1024;
        const ctx = canvas.getContext('2d'); if (!ctx) return;
        const scale = Math.min(1024 / img.width, 1024 / img.height);
        const width = img.width * scale, height = img.height * scale;
        ctx.drawImage(img, (1024 - width) / 2, (1024 - height) / 2, width, height);
        const dataUrl = canvas.toDataURL('image/png');
        const name = file.name.replace(/\.[^.]+$/, '') || 'Imported Image';
        createNewImageDatablock(dataUrl, name);
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  };

  const openImageBlock = (block: {id:string;name:string;dataUrl:string;width:number;height:number}) => {
    if (openTabs.some(tab => tab.id === block.id)) {
      switchToTab(block.id);
      setActiveTool('brush');
      return;
    }
    const blockLayers = loadLayersFromStorage(block.id, block.dataUrl);
    const firstLayerId = blockLayers[0]?.id ?? 'base';
    resetPaintHistory();
    switchToTab(block.id, { id: block.id, name: block.name, layers: blockLayers, selectedLayerId: firstLayerId });
    setActiveTool('brush');
  };

  const applySavedDataUrl = (objectId: string, layerId: string, blockId: string, dataUrl: string, objectName: string, syncLocalStorage = false) => {
    lastCommittedDataUrlRef.current = dataUrl;
    if (paintCanvasRef.current && editorOpen) {
      skipNextActiveCanvasRenderRef.current = layerId;
    } else {
      skipNextActiveCanvasRenderRef.current = null;
    }
    const nextLayers = layers.map(item => item.id === layerId ? { ...item, dataUrl } : item);
    if (nextLayers.length > 0) {
      openTabsRef.current = openTabsRef.current.map(tab =>
        tab.id === blockId ? { ...tab, layers: nextLayers, selectedLayerId: layerId } : tab
      );
    }
    setLayers(current => {
      const updated = current.map(item => item.id === layerId ? { ...item, dataUrl } : item);
      setOpenTabs(tabs => tabs.map(tab => tab.id === blockId ? { ...tab, layers: updated, selectedLayerId: layerId } : tab));
      return updated;
    });
    if (syncLocalStorage && nextLayers.length > 0) {
      pendingLocalStorageRef.current = { key: 'uv-editor-layers-' + blockId, snapshot: nextLayers };
      flushLocalStorageSave();
    }
    setImageBlocks(current => {
      const existing = current.find(block => block.id === blockId);
      const record = { id: blockId, name: existing?.name || objectName + ' Image', dataUrl, width: 1024, height: 1024 };
      return existing
        ? current.map(block => block.id === blockId ? record : block)
        : [...current, record];
    });
    setSelectedImageBlockId(blockId);
    if (isBlockLinkedToActiveObject(blockId)) {
      onCommitTexture(objectId, dataUrl, blockId);
    } else {
      onSyncImageBlockData?.(blockId, dataUrl);
    }
  };

  const saveActiveLayer = (immediate = false) => {
    if (strokeSaveTimerRef.current) {
      clearTimeout(strokeSaveTimerRef.current);
      strokeSaveTimerRef.current = null;
    }
    const canvas = paintCanvasRef.current;
    if (!canvas || !selectedLayerId || !activeObject) return;
    if (!immediate && !isLayerDirtyRef.current) return;
    const seq = ++saveSeqRef.current;
    const objectId = activeObject.id;
    const objectName = activeObject.name;
    const layerId = selectedLayerId;
    const blockId = selectedImageBlockId || 'image-' + objectId;
    if (immediate || typeof canvas.toBlob !== 'function') {
      isLayerDirtyRef.current = false;
      pendingAsyncSaveRef.current = false;
      const dataUrl = canvas.toDataURL('image/png');
      applySavedDataUrl(objectId, layerId, blockId, dataUrl, objectName, immediate);
      return;
    }
    if (drawingRef.current.active) return;
    isLayerDirtyRef.current = false;
    pendingAsyncSaveRef.current = true;
    canvas.toBlob((blob) => {
      if (!blob || seq !== saveSeqRef.current || drawingRef.current.active) {
        if (seq === saveSeqRef.current) {
          pendingAsyncSaveRef.current = false;
          isLayerDirtyRef.current = true;
        }
        return;
      }
      const reader = new FileReader();
      reader.onloadend = () => {
        if (seq !== saveSeqRef.current || drawingRef.current.active) {
          if (seq === saveSeqRef.current) {
            pendingAsyncSaveRef.current = false;
            isLayerDirtyRef.current = true;
          }
          return;
        }
        pendingAsyncSaveRef.current = false;
        if (typeof reader.result === 'string') {
          applySavedDataUrl(objectId, layerId, blockId, reader.result, objectName, false);
        }
      };
      reader.onerror = () => {
        if (seq === saveSeqRef.current) {
          pendingAsyncSaveRef.current = false;
          isLayerDirtyRef.current = true;
        }
      };
      reader.readAsDataURL(blob);
    }, 'image/png');
  };
  saveActiveLayerRef.current = saveActiveLayer;

  useEffect(() => {
    if (!editorOpen) {
      flushPendingLayerSave();
      skipNextActiveCanvasRenderRef.current = null;
    }
  }, [editorOpen]);

  useEffect(() => () => {
    if (touchDrawTimerRef.current) clearTimeout(touchDrawTimerRef.current);
    if (strokeSaveTimerRef.current) {
      clearTimeout(strokeSaveTimerRef.current);
      strokeSaveTimerRef.current = null;
    }
    flushPendingLayerSave();
  }, []);

  // Draw UV wireframe overlay on separate non-exported canvas
  useEffect(() => {
    const canvas = uvOverlayRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, canvas.width, canvas.height);

    if (!activeObject || editorMode === 'uv' || !paintSettings.showUvOverlay || !uvReady) return;

    const w = canvas.width;
    const h = canvas.height;
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.85)';
    ctx.fillStyle = 'rgba(56, 189, 248, 0.08)';
    ctx.lineWidth = 1;

    for (const face of activeObject.mesh.faces) {
      if (!face.uvs || face.uvs.length < 3) continue;
      ctx.beginPath();
      face.uvs.forEach(([u, v], idx) => {
        const px = u * w;
        const py = (1 - v) * h;
        if (idx === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      });
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }
  }, [activeObject, paintSettings.showUvOverlay, uvReady, editorOpen, editorMode]);

  useEffect(() => {
    setUvSelectedFaceIds(new Set());
    setUvSelectedVertexKeys(new Set());
  }, [activeObject?.id]);

  if (!activeObject) {
    return <p className="text-xs text-slate-400">Pilih objek terlebih dahulu.</p>;
  }

  const uvSeamEdgeKeys = getSeamEdgeKeys(activeObject.edgeGroups);
  const uvIslandCount = uvReady ? extractUvIslands(activeObject.mesh).length : 0;

  const commitUvMesh = (nextMesh: MeshData, toastMessage?: string) => {
    if (!onUpdateObjectMesh) return;
    onUpdateObjectMesh(activeObject.id, nextMesh, toastMessage);
  };

  const handleRelaxUv = () => {
    if (!uvReady) return;
    const selected = uvSelectMode !== 'vertex' && uvSelectedFaceIds.size > 0 ? uvSelectedFaceIds : undefined;
    const { mesh: relaxed, islandCount } = relaxUvMesh(activeObject.mesh, {
      mode: uvRelaxMode,
      iterations: uvRelaxIterations,
      strength: uvRelaxStrength,
      pinBoundary: uvRelaxPinBoundary,
      selectedFaceIds: selected,
    });
    commitUvMesh(relaxed, `Relax UV selesai (${islandCount} island)`);
  };

  const handleRepackUv = () => {
    if (!uvReady) return;
    const { mesh: packed, islandCount } = repackUvMesh(activeObject.mesh, {
      padding: uvRepackPadding,
      normalizeTexelDensity: uvRepackNormalize,
      allowRotate: uvRepackRotate,
    });
    commitUvMesh(packed, `Repack UV selesai (${islandCount} island)`);
  };

  const handleQuickUvTransform = (action: 'rotate90' | 'rotateNeg90' | 'flipU' | 'flipV' | 'center') => {
    if (!uvReady) return;
    const selected = uvSelectMode !== 'vertex' && uvSelectedFaceIds.size > 0 ? uvSelectedFaceIds : undefined;
    const next = transformUvFaces(activeObject.mesh, action, selected);
    commitUvMesh(next);
  };

  const getCachedCtx = (
    canvas: HTMLCanvasElement | null,
    slot: React.MutableRefObject<{ canvas: HTMLCanvasElement | null; ctx: CanvasRenderingContext2D | null }>
  ): CanvasRenderingContext2D | null => {
    if (!canvas) return null;
    if (slot.current.canvas === canvas && slot.current.ctx) return slot.current.ctx;
    const ctx = canvas.getContext('2d');
    slot.current = { canvas, ctx };
    return ctx;
  };

  const getPaintRect = () => {
    const el = paintCanvasRef.current ?? uvStageRef.current;
    if (!el) return null;
    const canvasW = el instanceof HTMLCanvasElement ? el.width : 1024;
    const canvasH = el instanceof HTMLCanvasElement ? el.height : 1024;
    const cached = canvasRectRef.current;
    if (cached && cached.canvasW === canvasW && cached.canvasH === canvasH && cached.width > 0 && cached.height > 0) {
      return cached;
    }
    const r = el.getBoundingClientRect();
    const next = { left: r.left, top: r.top, width: r.width || 1, height: r.height || 1, canvasW, canvasH };
    canvasRectRef.current = next;
    return next;
  };

  const clientToCanvas = (clientX: number, clientY: number) => {
    const rect = getPaintRect();
    if (!rect) return { x: 0, y: 0 };
    return {
      x: ((clientX - rect.left) / rect.width) * rect.canvasW,
      y: ((clientY - rect.top) / rect.height) * rect.canvasH,
    };
  };

  const getCanvasPoint = (e: React.PointerEvent<HTMLCanvasElement> | PointerEvent) => {
    return clientToCanvas(e.clientX, e.clientY);
  };

  const getEffectiveHardness = () => (
    isParametricRoundTip(activeBrushTipId) ? brushHardness : 100
  );

  const tintBrushMask = (mask: HTMLImageElement, color: string, dim: number): HTMLCanvasElement => {
    let tc = brushTintCanvasRef.current;
    if (!tc) {
      tc = document.createElement('canvas');
      brushTintCanvasRef.current = tc;
    }
    const size = Math.max(8, Math.ceil(dim));
    if (tc.width !== size || tc.height !== size) {
      tc.width = size;
      tc.height = size;
    }
    const tctx = tc.getContext('2d');
    if (tctx) {
      tctx.clearRect(0, 0, size, size);
      tctx.globalCompositeOperation = 'source-over';
      tctx.drawImage(mask, 0, 0, size, size);
      tctx.globalCompositeOperation = 'source-in';
      tctx.fillStyle = color;
      tctx.fillRect(0, 0, size, size);
      tctx.globalCompositeOperation = 'source-over';
    }
    return tc;
  };

  const getBrushStamp = (size: number, hardness: number, color: string, isEraser: boolean) => {
    const stampColor = isEraser ? '#000000' : color;
    const isRound = isParametricRoundTip(activeBrushTipId);
    const key = `${activeBrushTipId}|${size}|${hardness}|${stampColor}|${isRound ? 'r' : 'm'}`;
    const cached = brushStampRef.current;
    if (cached && cached.key === key) return cached;
    const radius = Math.max(0.5, size * 0.5);
    const pad = 2;
    const dim = Math.max(2, Math.ceil((radius + pad) * 2));
    const half = dim * 0.5;
    const stampCanvas = cached?.canvas ?? document.createElement('canvas');
    if (stampCanvas.width !== dim || stampCanvas.height !== dim) {
      stampCanvas.width = dim;
      stampCanvas.height = dim;
    }
    const sctx = stampCanvas.getContext('2d');
    if (sctx) {
      sctx.clearRect(0, 0, dim, dim);
      const maskImg = activeBrushTipImageRef.current;
      if (!isRound && maskImg && maskImg.complete && maskImg.naturalWidth > 0) {
        sctx.globalCompositeOperation = 'source-over';
        sctx.drawImage(maskImg, pad, pad, radius * 2, radius * 2);
        sctx.globalCompositeOperation = 'source-in';
        sctx.fillStyle = stampColor;
        sctx.fillRect(0, 0, dim, dim);
        sctx.globalCompositeOperation = 'source-over';
      } else {
        sctx.beginPath();
        sctx.arc(half, half, radius, 0, Math.PI * 2);
        if (hardness >= 99) {
          sctx.fillStyle = stampColor;
        } else {
          const gradient = sctx.createRadialGradient(half, half, radius * hardness / 100, half, half, radius);
          gradient.addColorStop(0, stampColor);
          gradient.addColorStop(1, 'rgba(0,0,0,0)');
          sctx.fillStyle = gradient;
        }
        sctx.fill();
      }
    }
    const next = { key, canvas: stampCanvas, half };
    brushStampRef.current = next;
    return next;
  };

  const hasActiveBrushTexture = () =>
    brushTexture.enabled && Boolean(getCachedTextureGrayBuffer(brushTexture.patternId));

  const getTextureRawCanvas = (): HTMLCanvasElement => {
    if (!textureRawStrokeRef.current) {
      const c = document.createElement('canvas');
      c.width = 1024;
      c.height = 1024;
      textureRawStrokeRef.current = c;
    }
    return textureRawStrokeRef.current;
  };

  const hasPhotoshopDynamics = () => (
    brushDynamics.roundness < 99.5 ||
    Math.abs(brushDynamics.angle % 360) > 0.5 ||
    brushDynamics.flipX ||
    brushDynamics.flipY ||
    brushDynamics.sizeJitter > 0 ||
    brushDynamics.angleJitter > 0 ||
    brushDynamics.roundnessJitter > 0 ||
    brushDynamics.followStrokeAngle ||
    brushDynamics.scatter > 0 ||
    brushDynamics.scatterCount > 1 ||
    brushDynamics.hueJitter > 0 ||
    brushDynamics.saturationJitter > 0 ||
    brushDynamics.brightnessJitter > 0 ||
    brushDynamics.wetEdges ||
    (brushTexture.enabled && brushTexture.textureEachTip) ||
    (brushDynamics.pressureSize && brushStrokePressureRef.current < 0.99) ||
    (brushDynamics.pressureOpacity && brushStrokePressureRef.current < 0.99)
  );

  // Live Photoshop-style S-curve stroke preview inside Brush Settings panel
  useEffect(() => {
    if (!toolSettingsOpen || (activeTool !== 'brush' && activeTool !== 'eraser')) return;
    const canvas = brushPreviewCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const w = canvas.width;
    const h = canvas.height;
    ctx.clearRect(0, 0, w, h);

    // Subtle dark checkerboard/grid backdrop
    ctx.fillStyle = '#0f131b';
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = 'rgba(255,255,255,0.04)';
    ctx.lineWidth = 1;
    for (let x = 0; x < w; x += 16) {
      ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, h); ctx.stroke();
    }

    const previewStrokeCanvas = document.createElement('canvas');
    previewStrokeCanvas.width = w;
    previewStrokeCanvas.height = h;
    const pctx = previewStrokeCanvas.getContext('2d')!;
    const texBuf = brushTexture.enabled ? getCachedTextureGrayBuffer(brushTexture.patternId) : null;

    const previewColor = activeTool === 'eraser' ? '#cbd5e1' : paintSettings.color;
    const baseSize = Math.max(4, Math.min(34, paintSettings.size * 0.55));
    const step = Math.max(1.5, baseSize * (brushSpacing / 100));
    const maskImg = activeBrushTipImageRef.current;
    const isRound = isParametricRoundTip(activeBrushTipId);
    const roundHardness = getEffectiveHardness();

    // Sample S-curve points
    const pts: Array<{ x: number; y: number; t: number; ang: number }> = [];
    const samples = 64;
    for (let i = 0; i <= samples; i++) {
      const t = i / samples;
      const x = 22 + t * (w - 44);
      const y = h * 0.5 + Math.sin(t * Math.PI * 2) * (h * 0.24);
      pts.push({ x, y, t, ang: 0 });
    }
    for (let i = 0; i < pts.length; i++) {
      const a = pts[Math.max(0, i - 1)];
      const b = pts[Math.min(pts.length - 1, i + 1)];
      pts[i].ang = Math.atan2(b.y - a.y, b.x - a.x);
    }

    let acc = 0;
    const drawDab = (px: number, py: number, t: number, moveAng: number, seed: number) => {
      const taper = Math.sin(t * Math.PI); // Simulate natural pressure taper along preview curve
      const rand = (n: number) => {
        const v = Math.sin(seed * 127.1 + n * 311.7) * 43758.5453;
        return v - Math.floor(v);
      };
      const sizeScale = (0.35 + 0.65 * taper) * (1 - (brushDynamics.sizeJitter / 100) * rand(1) * 0.85);
      const dSize = Math.max(2, baseSize * sizeScale);
      const roundScale = Math.max(0.08, (brushDynamics.roundness / 100) * (1 - (brushDynamics.roundnessJitter / 100) * rand(2) * 0.8));
      const baseAngleRad = (brushDynamics.angle * Math.PI) / 180;
      const angleRad =
        (brushDynamics.followStrokeAngle ? moveAng : 0) +
        baseAngleRad +
        (rand(3) - 0.5) * Math.PI * 2 * (brushDynamics.angleJitter / 100);
      const scat = (brushDynamics.scatter / 100) * baseSize * 0.45;
      const count = Math.max(1, Math.min(4, brushDynamics.scatterCount));
      const dabAlpha = Math.max(0.06, Math.min(1, paintSettings.opacity * (brushFlow / 100) * (brushDynamics.wetEdges ? 0.68 : 1)));

      for (let c = 0; c < count; c++) {
        const ox = scat > 0 ? (rand(10 + c * 3) - 0.5) * scat * 2 : 0;
        const oy = scat > 0 ? (rand(11 + c * 3) - 0.5) * scat * 2 : 0;
        pctx.save();
        pctx.translate(px + ox, py + oy);
        pctx.rotate(angleRad);
        pctx.scale(brushDynamics.flipX ? -1 : 1, (brushDynamics.flipY ? -1 : 1) * roundScale);
        pctx.globalAlpha = dabAlpha;
        if (!isRound && maskImg && maskImg.complete && maskImg.naturalWidth > 0) {
          pctx.drawImage(tintBrushMask(maskImg, previewColor, Math.max(8, dSize * 2)), -dSize * 0.5, -dSize * 0.5, dSize, dSize);
        } else {
          const r = dSize * 0.5;
          pctx.beginPath();
          pctx.arc(0, 0, r, 0, Math.PI * 2);
          if (roundHardness >= 99) {
            pctx.fillStyle = previewColor;
          } else {
            const g = pctx.createRadialGradient(0, 0, r * (roundHardness / 100), 0, 0, r);
            g.addColorStop(0, previewColor);
            g.addColorStop(1, 'rgba(0,0,0,0)');
            pctx.fillStyle = g;
          }
          pctx.fill();
        }
        pctx.restore();
      }
    };

    drawDab(pts[0].x, pts[0].y, 0, pts[0].ang, 1);
    for (let i = 1; i < pts.length; i++) {
      const d = Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y);
      acc += d;
      if (acc >= step) {
        acc = 0;
        drawDab(pts[i].x, pts[i].y, pts[i].t, pts[i].ang, i + 1);
      }
    }

    if (texBuf) {
      const imgData = pctx.getImageData(0, 0, w, h);
      applyBrushTextureToImageData(
        imgData,
        0,
        0,
        texBuf,
        brushTexture.textureEachTip
          ? { ...brushTexture, scale: Math.max(20, brushTexture.scale * 0.75) }
          : brushTexture
      );
      pctx.putImageData(imgData, 0, 0);
    }
    ctx.drawImage(previewStrokeCanvas, 0, 0);
  }, [
    toolSettingsOpen,
    activeTool,
    brushSettingsTab,
    activeBrushTipId,
    activeBrushTip,
    tipImageVersion,
    paintSettings.size,
    paintSettings.opacity,
    paintSettings.color,
    brushHardness,
    brushFlow,
    brushSpacing,
    brushDynamics,
    brushTexture,
    textureBufferVersion,
  ]);

  const expandDirtyRect = (x: number, y: number, radius: number) => {
    const pad = Math.ceil(radius) + 3;
    const x0 = Math.max(0, Math.floor(x - pad));
    const y0 = Math.max(0, Math.floor(y - pad));
    const x1 = Math.min(1024, Math.ceil(x + pad));
    const y1 = Math.min(1024, Math.ceil(y + pad));
    const dirty = strokeDirtyRef.current;
    if (!dirty.active) {
      dirty.active = true;
      dirty.minX = x0;
      dirty.minY = y0;
      dirty.maxX = x1;
      dirty.maxY = y1;
    } else {
      if (x0 < dirty.minX) dirty.minX = x0;
      if (y0 < dirty.minY) dirty.minY = y0;
      if (x1 > dirty.maxX) dirty.maxX = x1;
      if (y1 > dirty.maxY) dirty.maxY = y1;
    }
    return { x0, y0, x1, y1 };
  };

  const ensureEraserBackup = () => {
    const canvas = paintCanvasRef.current;
    if (!canvas) return null;
    let backup = eraserBackupRef.current;
    if (!backup) {
      backup = document.createElement('canvas');
      backup.width = canvas.width;
      backup.height = canvas.height;
      eraserBackupRef.current = backup;
      eraserBackupDirtyRef.current = true;
    }
    if (eraserBackupDirtyRef.current) {
      const bctx = backup.getContext('2d');
      if (bctx) {
        bctx.clearRect(0, 0, backup.width, backup.height);
        bctx.drawImage(canvas, 0, 0);
      }
      eraserBackupDirtyRef.current = false;
    }
    return backup;
  };

  const cancelPendingSave = () => {
    if (strokeSaveTimerRef.current) {
      clearTimeout(strokeSaveTimerRef.current);
      strokeSaveTimerRef.current = null;
    }
    if (localStorageSaveTimerRef.current) {
      clearTimeout(localStorageSaveTimerRef.current);
      localStorageSaveTimerRef.current = null;
    }
    pendingAsyncSaveRef.current = false;
    saveSeqRef.current++;
  };

  const applySelectionClip = (ctx: CanvasRenderingContext2D) => {
    ctx.beginPath();
    for (let i = 0; i < selection.length; i++) {
      const p = selection[i];
      if (i === 0) ctx.moveTo(p.x, p.y);
      else ctx.lineTo(p.x, p.y);
    }
    ctx.closePath();
    ctx.clip();
  };

  const MAX_PAINT_HISTORY = 40;

  const syncHistoryButtons = () => {
    setHistoryState({
      canUndo: paintHistoryIndexRef.current >= 0,
      canRedo: paintHistoryIndexRef.current < paintHistoryRef.current.length - 1,
    });
  };

  const resetPaintHistory = () => {
    paintHistoryRef.current = [];
    paintHistoryIndexRef.current = -1;
    pendingHistoryPatchRef.current = null;
    undoSnapshotDirtyRef.current = true;
    syncHistoryButtons();
  };

  const ensureUndoSnapshot = () => {
    const canvas = paintCanvasRef.current;
    if (!canvas) return null;
    let snap = undoSnapshotRef.current;
    if (!snap) {
      snap = document.createElement('canvas');
      snap.width = canvas.width;
      snap.height = canvas.height;
      undoSnapshotRef.current = snap;
      undoSnapshotDirtyRef.current = true;
    }
    if (undoSnapshotDirtyRef.current) {
      const sctx = snap.getContext('2d');
      if (sctx) {
        sctx.clearRect(0, 0, snap.width, snap.height);
        sctx.drawImage(canvas, 0, 0);
      }
      undoSnapshotDirtyRef.current = false;
    }
    return snap;
  };

  const pushPaintHistoryRect = (layerId: string, minX: number, minY: number, maxX: number, maxY: number) => {
    if (!layerId) return;
    const canvas = paintCanvasRef.current;
    const pCtx = getCachedCtx(canvas, paintCtxRef);
    const snap = undoSnapshotRef.current;
    const sCtx = snap?.getContext('2d');
    if (!canvas || !pCtx || !snap || !sCtx || undoSnapshotDirtyRef.current) return;
    const x = Math.max(0, Math.floor(minX));
    const y = Math.max(0, Math.floor(minY));
    const x1 = Math.min(canvas.width, Math.ceil(maxX));
    const y1 = Math.min(canvas.height, Math.ceil(maxY));
    const w = x1 - x;
    const h = y1 - y;
    if (w <= 0 || h <= 0) return;
    try {
      const before = sCtx.getImageData(x, y, w, h);
      const after = pCtx.getImageData(x, y, w, h);
      sCtx.putImageData(after, x, y);
      const stack = paintHistoryRef.current;
      if (paintHistoryIndexRef.current < stack.length - 1) {
        stack.length = paintHistoryIndexRef.current + 1;
      }
      stack.push({ layerId, x, y, w, h, before, after });
      if (stack.length > MAX_PAINT_HISTORY) {
        stack.shift();
      }
      paintHistoryIndexRef.current = stack.length - 1;
      syncHistoryButtons();
    } catch { /* Canvas unavailable */ }
  };

  const applyPaintHistory = (mode: 'undo' | 'redo') => {
    cancelBufferedStroke();
    cancelPendingSave();
    const stack = paintHistoryRef.current;
    if (mode === 'undo') {
      if (paintHistoryIndexRef.current < 0) return;
      const entry = stack[paintHistoryIndexRef.current];
      paintHistoryIndexRef.current -= 1;
      syncHistoryButtons();
      if (!entry) return;
      if (entry.layerId === selectedLayerId) {
        const pCtx = getCachedCtx(paintCanvasRef.current, paintCtxRef);
        if (pCtx) pCtx.putImageData(entry.before, entry.x, entry.y);
        const sCtx = undoSnapshotRef.current?.getContext('2d');
        if (sCtx && !undoSnapshotDirtyRef.current) sCtx.putImageData(entry.before, entry.x, entry.y);
        eraserBackupDirtyRef.current = true;
        isLayerDirtyRef.current = true;
        scheduleActiveLayerSave();
      } else if (layers.some(l => l.id === entry.layerId)) {
        if (isLayerDirtyRef.current) saveActiveLayer(true);
        pendingHistoryPatchRef.current = { entry, mode: 'undo' };
        setSelectedLayerId(entry.layerId);
      }
    } else {
      if (paintHistoryIndexRef.current >= stack.length - 1) return;
      paintHistoryIndexRef.current += 1;
      const entry = stack[paintHistoryIndexRef.current];
      syncHistoryButtons();
      if (!entry) return;
      if (entry.layerId === selectedLayerId) {
        const pCtx = getCachedCtx(paintCanvasRef.current, paintCtxRef);
        if (pCtx) pCtx.putImageData(entry.after, entry.x, entry.y);
        const sCtx = undoSnapshotRef.current?.getContext('2d');
        if (sCtx && !undoSnapshotDirtyRef.current) sCtx.putImageData(entry.after, entry.x, entry.y);
        eraserBackupDirtyRef.current = true;
        isLayerDirtyRef.current = true;
        scheduleActiveLayerSave();
      } else if (layers.some(l => l.id === entry.layerId)) {
        if (isLayerDirtyRef.current) saveActiveLayer(true);
        pendingHistoryPatchRef.current = { entry, mode: 'redo' };
        setSelectedLayerId(entry.layerId);
      }
    }
  };
  undoRedoActionRef.current = {
    undo: () => applyPaintHistory('undo'),
    redo: () => applyPaintHistory('redo'),
  };

  const ensureEffectMask = (dim: number) => {
    const cached = effectMaskRef.current;
    if (cached && cached.dim === dim) return cached.canvas;
    const canvas = cached?.canvas ?? document.createElement('canvas');
    canvas.width = dim;
    canvas.height = dim;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      const half = dim * 0.5;
      const g = ctx.createRadialGradient(half, half, 0, half, half, half);
      g.addColorStop(0, 'rgba(255,255,255,1)');
      g.addColorStop(0.55, 'rgba(255,255,255,0.75)');
      g.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.clearRect(0, 0, dim, dim);
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, dim, dim);
    }
    effectMaskRef.current = { dim, canvas };
    return canvas;
  };

  const ensureWorkCanvas = (slot: React.MutableRefObject<HTMLCanvasElement | null>, width: number, height: number) => {
    let c = slot.current;
    if (!c) {
      c = document.createElement('canvas');
      slot.current = c;
    }
    if (c.width !== width || c.height !== height) {
      c.width = width;
      c.height = height;
    }
    return c;
  };

  const initSmearCarry = (x: number, y: number, radius: number) => {
    const paintCanvas = paintCanvasRef.current;
    if (!paintCanvas) return;
    const dim = Math.max(4, Math.ceil(radius * 2));
    const half = dim * 0.5;
    const mask = ensureEffectMask(dim);
    const carry = ensureWorkCanvas(smearCarryRef, dim, dim);
    const cctx = carry.getContext('2d');
    if (!cctx) return;
    cctx.clearRect(0, 0, dim, dim);
    cctx.globalCompositeOperation = 'source-over';
    cctx.globalAlpha = 1;
    cctx.drawImage(paintCanvas, x - half, y - half, dim, dim, 0, 0, dim, dim);
    cctx.globalCompositeOperation = 'destination-in';
    cctx.drawImage(mask, 0, 0);
    cctx.globalCompositeOperation = 'source-over';
  };

  const applySmearDab = (px: number, py: number, radius: number) => {
    const paintCanvas = paintCanvasRef.current;
    const pCtx = getCachedCtx(paintCanvas, paintCtxRef);
    const carry = smearCarryRef.current;
    if (!paintCanvas || !pCtx || !carry) return;
    const dim = carry.width;
    const half = dim * 0.5;
    const mask = ensureEffectMask(dim);
    const patch = ensureWorkCanvas(effectPatchRef, dim, dim);
    const tCtx = patch.getContext('2d');
    const cCtx = carry.getContext('2d');
    if (!tCtx || !cCtx) return;

    // 1. Sample fresh canvas patch under brush
    tCtx.clearRect(0, 0, dim, dim);
    tCtx.globalCompositeOperation = 'source-over';
    tCtx.globalAlpha = 1;
    tCtx.drawImage(paintCanvas, px - half, py - half, dim, dim, 0, 0, dim, dim);
    tCtx.globalCompositeOperation = 'destination-in';
    tCtx.drawImage(mask, 0, 0);
    tCtx.globalCompositeOperation = 'source-over';

    // 2. Deposit carried color onto canvas (blend via soft radial mask)
    pCtx.drawImage(carry, px - half, py - half);

    // 3. Mix a fraction of the fresh canvas into the carry buffer
    const pickRatio = Math.max(0.05, Math.min(0.95, 1 - smearStrength / 100));
    cCtx.save();
    cCtx.globalCompositeOperation = 'source-atop';
    cCtx.globalAlpha = pickRatio;
    cCtx.drawImage(patch, 0, 0);
    cCtx.restore();
    expandDirtyRect(px, py, radius);
  };

  const applyBlurDab = (px: number, py: number, radius: number) => {
    const paintCanvas = paintCanvasRef.current;
    const pCtx = getCachedCtx(paintCanvas, paintCtxRef);
    if (!paintCanvas || !pCtx) return;
    const dim = Math.max(4, Math.ceil(radius * 2));
    const half = dim * 0.5;
    const blurPx = Math.max(1.5, Math.min(8, radius * 0.25));
    const pad = Math.ceil(blurPx * 2);
    const padDim = dim + pad * 2;
    const mask = ensureEffectMask(dim);
    const temp = ensureWorkCanvas(blurTempRef, padDim, padDim);
    const patch = ensureWorkCanvas(effectPatchRef, dim, dim);
    const tempCtx = temp.getContext('2d');
    const patchCtx = patch.getContext('2d');
    if (!tempCtx || !patchCtx) return;

    tempCtx.clearRect(0, 0, padDim, padDim);
    tempCtx.drawImage(paintCanvas, px - half - pad, py - half - pad, padDim, padDim, 0, 0, padDim, padDim);

    patchCtx.save();
    patchCtx.clearRect(0, 0, dim, dim);
    const supportsFilter = typeof patchCtx.filter === 'string';
    if (supportsFilter) {
      patchCtx.filter = `blur(${blurPx.toFixed(1)}px)`;
      patchCtx.drawImage(temp, pad, pad, dim, dim, 0, 0, dim, dim);
      patchCtx.filter = 'none';
    } else {
      // Fast fallback downscale/upscale blur when Canvas2D filter is unavailable.
      const small = Math.max(2, Math.round(dim * 0.25));
      patchCtx.imageSmoothingEnabled = true;
      patchCtx.drawImage(temp, pad, pad, dim, dim, 0, 0, small, small);
      patchCtx.drawImage(patch, 0, 0, small, small, 0, 0, dim, dim);
    }
    patchCtx.globalCompositeOperation = 'destination-in';
    patchCtx.drawImage(mask, 0, 0);
    patchCtx.restore();

    pCtx.save();
    pCtx.globalAlpha = Math.max(0.08, Math.min(1, blurStrength / 100));
    pCtx.drawImage(patch, px - half, py - half);
    pCtx.restore();
    expandDirtyRect(px, py, radius);
  };

  const stampSegment = (x0: number, y0: number, x1: number, y1: number, includeStart: boolean) => {
    const mode = strokeModeRef.current;
    const isSmear = mode.target === 'smear';
    const isBlur = mode.target === 'blur';
    const spacing = mode.spacing;
    const radius = mode.radius;

    if (isSmear || isBlur) {
      if (includeStart) {
        if (isSmear) applySmearDab(x0, y0, radius);
        else applyBlurDab(x0, y0, radius);
        mode.distRemainder = 0;
      }
      const dx = x1 - x0;
      const dy = y1 - y0;
      const dist = Math.hypot(dx, dy);
      if (dist > 0.001) {
        const stepStart = includeStart ? spacing : Math.max(0.001, spacing - mode.distRemainder);
        let d = stepStart;
        if (d <= dist) {
          const inv = 1 / dist;
          const ux = dx * inv;
          const uy = dy * inv;
          while (d <= dist) {
            const px = x0 + ux * d;
            const py = y0 + uy * d;
            if (isSmear) applySmearDab(px, py, radius);
            else applyBlurDab(px, py, radius);
            d += spacing;
          }
          mode.distRemainder = dist - (d - spacing);
        } else {
          mode.distRemainder += dist;
        }
      }
      return;
    }

    const isEraser = mode.target === 'eraser';
    const isDirect = mode.target === 'direct';
    const useStrokeTexture = Boolean(mode.strokeTexture);
    const useRawBuffer = useStrokeTexture;
    const activeTexBuf = brushTexture.enabled ? getCachedTextureGrayBuffer(brushTexture.patternId) : null;
    const useTipTexture = Boolean(activeTexBuf && brushTexture.textureEachTip && !useStrokeTexture);
    const targetCanvas = isDirect
      ? paintCanvasRef.current
      : useRawBuffer
        ? getTextureRawCanvas()
        : strokePreviewRef.current;
    const ctx = isDirect
      ? getCachedCtx(targetCanvas, paintCtxRef)
      : useRawBuffer
        ? getCachedCtx(targetCanvas, textureRawCtxRef)
        : getCachedCtx(targetCanvas, previewCtxRef);
    if (!ctx) return;

    const stamp = brushStampRef.current;
    if (!stamp) return;
    const stampCanvas = stamp.canvas;
    const half = stamp.half;
    const useDynamicDab = hasPhotoshopDynamics();
    const pressure = Math.max(0.05, Math.min(1, brushStrokePressureRef.current));
    const baseSize = paintSettings.size;
    const baseAngleRad = (brushDynamics.angle * Math.PI) / 180;
    const maskImg = activeBrushTipImageRef.current;
    const isRound = isParametricRoundTip(activeBrushTipId);

    const drawBrushDab = (px: number, py: number, moveAngle: number) => {
      if (!useDynamicDab) {
        ctx.drawImage(stampCanvas, px - half, py - half);
        return;
      }
      const count = Math.max(1, Math.min(6, brushDynamics.scatterCount));
      const scatterRange = (brushDynamics.scatter / 100) * baseSize * 0.5;
      const pSizeFactor = brushDynamics.pressureSize ? 0.15 + 0.85 * pressure : 1;
      const pAlphaFactor = brushDynamics.pressureOpacity ? 0.08 + 0.92 * pressure : 1;
      const hasColorJitter =
        !isEraser &&
        (brushDynamics.hueJitter > 0 || brushDynamics.saturationJitter > 0 || brushDynamics.brightnessJitter > 0);
      const baseDabAlpha = ctx.globalAlpha;

      for (let c = 0; c < count; c++) {
        const ox = scatterRange > 0 ? (Math.random() * 2 - 1) * scatterRange : 0;
        const oy = scatterRange > 0 ? (Math.random() * 2 - 1) * scatterRange : 0;
        const sizeRand = brushDynamics.sizeJitter > 0 ? 1 - Math.random() * (brushDynamics.sizeJitter / 100) * 0.9 : 1;
        const dSize = Math.max(1, baseSize * pSizeFactor * sizeRand);
        const roundScale = Math.max(
          0.05,
          (brushDynamics.roundness / 100) *
            (brushDynamics.roundnessJitter > 0 ? 1 - Math.random() * (brushDynamics.roundnessJitter / 100) * 0.85 : 1)
        );
        const angleRand =
          brushDynamics.angleJitter > 0 ? (Math.random() * 2 - 1) * Math.PI * (brushDynamics.angleJitter / 100) : 0;
        const angleRad = (brushDynamics.followStrokeAngle ? moveAngle : 0) + baseAngleRad + angleRand;

        let drawSrc: HTMLCanvasElement = stampCanvas;
        let srcHalf = half;
        let drawDim = half * 2;
        const scaleRatio = dSize / Math.max(1, baseSize);
        if (hasColorJitter) {
          const jitterHex = applyColorJitter(
            paintSettings.color,
            brushDynamics.hueJitter,
            brushDynamics.saturationJitter,
            brushDynamics.brightnessJitter
          );
          if (!isRound && maskImg && maskImg.complete && maskImg.naturalWidth > 0) {
            drawSrc = tintBrushMask(maskImg, jitterHex, Math.max(8, Math.ceil(dSize)));
            drawDim = dSize;
            srcHalf = dSize * 0.5;
          } else {
            const jCanvas = brushTintCanvasRef.current ?? document.createElement('canvas');
            brushTintCanvasRef.current = jCanvas;
            const dim = stampCanvas.width;
            if (jCanvas.width !== dim || jCanvas.height !== dim) {
              jCanvas.width = dim;
              jCanvas.height = dim;
            }
            const jCtx = jCanvas.getContext('2d');
            if (jCtx) {
              jCtx.clearRect(0, 0, dim, dim);
              jCtx.globalCompositeOperation = 'source-over';
              jCtx.drawImage(stampCanvas, 0, 0);
              jCtx.globalCompositeOperation = 'source-in';
              jCtx.fillStyle = jitterHex;
              jCtx.fillRect(0, 0, dim, dim);
              jCtx.globalCompositeOperation = 'source-over';
            }
            drawSrc = jCanvas;
            drawDim = dim * scaleRatio;
            srcHalf = drawDim * 0.5;
          }
        } else {
          drawDim = stampCanvas.width * scaleRatio;
          srcHalf = drawDim * 0.5;
        }

        if (useTipTexture && activeTexBuf) {
          const dabDim = Math.max(4, Math.min(512, Math.ceil(drawDim)));
          const dabCanvas = textureDabCanvasRef.current ?? document.createElement('canvas');
          textureDabCanvasRef.current = dabCanvas;
          if (dabCanvas.width !== dabDim || dabCanvas.height !== dabDim) {
            dabCanvas.width = dabDim;
            dabCanvas.height = dabDim;
          }
          const dctx = dabCanvas.getContext('2d');
          if (dctx) {
            dctx.clearRect(0, 0, dabDim, dabDim);
            dctx.globalCompositeOperation = 'source-over';
            dctx.globalAlpha = 1;
            dctx.drawImage(drawSrc, 0, 0, dabDim, dabDim);
            const imgData = dctx.getImageData(0, 0, dabDim, dabDim);
            const maxDepth = brushTexture.depth;
            const minDepth = Math.min(maxDepth, brushTexture.minimumDepth);
            const jitterAmt = brushTexture.depthJitter / 100;
            const tipDepth =
              jitterAmt > 0
                ? minDepth + (maxDepth - minDepth) * (1 - Math.random() * jitterAmt)
                : maxDepth;
            applyBrushTextureToImageData(
              imgData,
              Math.floor(px + ox - srcHalf),
              Math.floor(py + oy - srcHalf),
              activeTexBuf,
              brushTexture,
              tipDepth
            );
            dctx.putImageData(imgData, 0, 0);
            drawSrc = dabCanvas;
          }
        }

        ctx.save();
        ctx.translate(px + ox, py + oy);
        ctx.rotate(angleRad);
        ctx.scale(brushDynamics.flipX ? -1 : 1, (brushDynamics.flipY ? -1 : 1) * roundScale);
        ctx.globalAlpha = Math.max(0.01, Math.min(1, baseDabAlpha * pAlphaFactor * (brushDynamics.wetEdges ? 0.72 : 1)));
        ctx.drawImage(drawSrc, -srcHalf, -srcHalf, drawDim, drawDim);
        if (brushDynamics.wetEdges && !isEraser) {
          // Subtle outer edge pooling ring to emulate Photoshop Wet Edges
          ctx.globalAlpha = Math.max(0.01, Math.min(1, baseDabAlpha * pAlphaFactor * 0.16));
          ctx.strokeStyle = '#0f172a';
          ctx.lineWidth = Math.max(1, dSize * 0.06);
          ctx.beginPath();
          ctx.arc(0, 0, dSize * 0.44, 0, Math.PI * 2);
          ctx.stroke();
        }
        ctx.restore();

        expandDirtyRect(px + ox, py + oy, dSize * 0.65 + 2);
      }
    };

    let minX = x0;
    let maxX = x0;
    let minY = y0;
    let maxY = y0;
    if (x1 < minX) minX = x1;
    if (x1 > maxX) maxX = x1;
    if (y1 < minY) minY = y1;
    if (y1 > maxY) maxY = y1;

    const segAngle = Math.hypot(x1 - x0, y1 - y0) > 0.001 ? Math.atan2(y1 - y0, x1 - x0) : 0;

    if (includeStart) {
      drawBrushDab(x0, y0, segAngle);
      mode.distRemainder = 0;
    }

    const dx = x1 - x0;
    const dy = y1 - y0;
    const dist = Math.hypot(dx, dy);
    if (dist > 0.001) {
      const stepStart = includeStart ? spacing : Math.max(0.001, spacing - mode.distRemainder);
      let d = stepStart;
      if (d <= dist) {
        const inv = 1 / dist;
        const ux = dx * inv;
        const uy = dy * inv;
        while (d <= dist) {
          drawBrushDab(x0 + ux * d, y0 + uy * d, segAngle);
          d += spacing;
        }
        mode.distRemainder = dist - (d - spacing);
      } else {
        mode.distRemainder += dist;
      }
    }

    const dirtyPadRadius = useDynamicDab ? radius + (brushDynamics.scatter / 100) * baseSize * 0.5 + 4 : radius;
    expandDirtyRect(minX, minY, dirtyPadRadius);
    expandDirtyRect(maxX, maxY, dirtyPadRadius);

    // Composite raw textured stroke buffer into strokePreviewRef
    if (useRawBuffer && activeTexBuf) {
      const pad = Math.ceil(dirtyPadRadius) + 4;
      const rx0 = Math.max(0, Math.floor(minX - pad));
      const ry0 = Math.max(0, Math.floor(minY - pad));
      const rx1 = Math.min(1024, Math.ceil(maxX + pad));
      const ry1 = Math.min(1024, Math.ceil(maxY + pad));
      const rw = rx1 - rx0;
      const rh = ry1 - ry0;
      const rawCanvas = getTextureRawCanvas();
      const rawCtx = getCachedCtx(rawCanvas, textureRawCtxRef);
      const prevCtx = getCachedCtx(strokePreviewRef.current, previewCtxRef);
      if (rw > 0 && rh > 0 && rawCtx && prevCtx) {
        const imgData = rawCtx.getImageData(rx0, ry0, rw, rh);
        applyBrushTextureToImageData(imgData, rx0, ry0, activeTexBuf, brushTexture);
        prevCtx.putImageData(imgData, rx0, ry0);
        const texDirty = textureAppliedDirtyRef.current;
        if (!texDirty.active) {
          texDirty.active = true;
          texDirty.minX = rx0; texDirty.minY = ry0; texDirty.maxX = rx1; texDirty.maxY = ry1;
        } else {
          if (rx0 < texDirty.minX) texDirty.minX = rx0;
          if (ry0 < texDirty.minY) texDirty.minY = ry0;
          if (rx1 > texDirty.maxX) texDirty.maxX = rx1;
          if (ry1 > texDirty.maxY) texDirty.maxY = ry1;
        }
      }
    }

    if (isEraser) {
      const pad = Math.ceil(radius) + 3;
      const rx0 = Math.max(0, Math.floor(minX - pad));
      const ry0 = Math.max(0, Math.floor(minY - pad));
      const rw = Math.min(1024, Math.ceil(maxX + pad)) - rx0;
      const rh = Math.min(1024, Math.ceil(maxY + pad)) - ry0;
      const backup = eraserBackupRef.current;
      const pCtx = getCachedCtx(paintCanvasRef.current, paintCtxRef);
      const preview = strokePreviewRef.current;
      if (rw > 0 && rh > 0 && backup && pCtx && preview) {
        pCtx.save();
        pCtx.clearRect(rx0, ry0, rw, rh);
        pCtx.drawImage(backup, rx0, ry0, rw, rh, rx0, ry0, rw, rh);
        pCtx.globalCompositeOperation = 'destination-out';
        pCtx.drawImage(preview, rx0, ry0, rw, rh, rx0, ry0, rw, rh);
        pCtx.restore();
      }
    }
  };

  const applyManualRulerPostAA = () => {
    const enabledRulers = rulersRef.current.filter(r => r.enabled);
    const canvas = paintCanvasRef.current;
    const ctx = getCachedCtx(canvas, paintCtxRef);
    if (!canvas || !ctx || !canvasReadyRef.current || enabledRulers.length === 0) return;
    ensureUndoSnapshot();
    applyRulerEdgePostAA(ctx, enabledRulers, rulerAAWidthRef.current, undefined, canvas.width);
    if (selectedLayerId) pushPaintHistoryRect(selectedLayerId, 0, 0, canvas.width, canvas.height);
    eraserBackupDirtyRef.current = true;
    isLayerDirtyRef.current = true;
    saveActiveLayer(true);
  };

  const applyStrokeRulerSnap = (rawX: number, rawY: number, isStart: boolean): Point2D => {
    if (!rulersVisibleRef.current) {
      if (isStart) {
        strokeRulerSnapRef.current = false;
        strokeSnapRulerIdRef.current = null;
      }
      return { x: rawX, y: rawY };
    }
    const activeList = rulersRef.current;
    if (isStart) {
      const hit = findNearestRulerSnap({ x: rawX, y: rawY }, activeList);
      if (hit) {
        const matched = activeList.find(r => r.id === hit.rulerId);
        const shouldSnap = Boolean(matched && hit.dist <= matched.snapRadius);
        strokeRulerSnapRef.current = shouldSnap;
        strokeSnapRulerIdRef.current = shouldSnap ? hit.rulerId : null;
        return shouldSnap ? hit.snapped : { x: rawX, y: rawY };
      }
      strokeRulerSnapRef.current = false;
      strokeSnapRulerIdRef.current = null;
      return { x: rawX, y: rawY };
    }
    if (!strokeRulerSnapRef.current || !strokeSnapRulerIdRef.current) return { x: rawX, y: rawY };
    const hit = findNearestRulerSnap({ x: rawX, y: rawY }, activeList, strokeSnapRulerIdRef.current);
    return hit ? hit.snapped : { x: rawX, y: rawY };
  };

  const beginBufferedStroke = (rawX: number, rawY: number): Point2D => {
    cancelPendingSave();
    ensureUndoSnapshot();
    const snappedStart = applyStrokeRulerSnap(rawX, rawY, true);
    const x = snappedStart.x;
    const y = snappedStart.y;
    const enabledRulers = rulersVisibleRef.current ? rulersRef.current.filter(r => r.enabled) : [];
    const hasRulerClip = enabledRulers.length > 0;
    const isEraser = activeTool === 'eraser';
    const isSmear = activeTool === 'smear';
    const isBlur = activeTool === 'blur';
    const hasClip = selection.length >= 3;
    const opacity = paintSettings.opacity;
    const flowAlpha = brushFlow / 100;
    const radius = Math.max(isSmear || isBlur ? 3 : 0.5, paintSettings.size * 0.5);
    const spacing = isSmear
      ? Math.max(2, paintSettings.size * 0.16)
      : isBlur
        ? Math.max(2, paintSettings.size * 0.2)
        : Math.max(1, paintSettings.size * brushSpacing / 100);
    const hardness = getEffectiveHardness();

    strokeDirtyRef.current.active = false;

    if (isSmear || isBlur) {
      const ctx = getCachedCtx(paintCanvasRef.current, paintCtxRef);
      if (ctx) {
        ctx.save();
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.filter = 'none';
        ctx.globalCompositeOperation = 'source-over';
        ctx.globalAlpha = 1;
        if (hasClip) applySelectionClip(ctx);
        if (hasRulerClip) applyMultipleRulerClips(ctx, enabledRulers);
      }
      if (isSmear) initSmearCarry(x, y, radius);
      strokeModeRef.current = {
        target: isSmear ? 'smear' : 'blur',
        blend: 'source-over',
        opacity: 1,
        flowAlpha: 1,
        radius,
        spacing,
        distRemainder: 0,
        hasClip: hasClip || hasRulerClip,
        ctxSaved: !!ctx,
      };
      drawingRef.current = { active: true, lastX: x, lastY: y };
      stampSegment(x, y, x, y, true);
      return snappedStart;
    }

    // Fast path: opaque source-over brush with no lasso/ruler clip, no texture, and no Photoshop dynamics draws directly
    // onto paintCanvas with zero preview blit or clear on pointerup.
    const texActive = hasActiveBrushTexture();
    const useStrokeTexture = texActive && !brushTexture.textureEachTip;
    const useRawBuffer = useStrokeTexture;
    const canDrawDirect =
      !isEraser &&
      !hasClip &&
      !hasRulerClip &&
      !texActive &&
      brushBlend === 'source-over' &&
      opacity >= 0.999 &&
      flowAlpha >= 0.999 &&
      !hasPhotoshopDynamics();
    const target: 'direct' | 'buffered' | 'eraser' = isEraser ? 'eraser' : canDrawDirect ? 'direct' : 'buffered';

    getBrushStamp(paintSettings.size, hardness, paintSettings.color, isEraser);
    textureAppliedDirtyRef.current.active = false;

    const layerOpacity = selectedLayer?.opacity ?? 1;
    const preview = strokePreviewRef.current;
    if (isEraser) {
      ensureEraserBackup();
      if (preview) preview.style.opacity = '0';
      const drawCanvas = useRawBuffer ? getTextureRawCanvas() : preview;
      const drawCtxRef = useRawBuffer ? textureRawCtxRef : previewCtxRef;
      const pCtx = getCachedCtx(drawCanvas, drawCtxRef);
      if (pCtx) {
        if (useRawBuffer) {
          pCtx.setTransform(1, 0, 0, 1, 0, 0);
          pCtx.clearRect(0, 0, 1024, 1024);
        }
        pCtx.save();
        pCtx.setTransform(1, 0, 0, 1, 0, 0);
        pCtx.filter = 'none';
        pCtx.globalCompositeOperation = 'source-over';
        pCtx.globalAlpha = opacity * flowAlpha;
        if (hasClip) applySelectionClip(pCtx);
        if (hasRulerClip) applyMultipleRulerClips(pCtx, enabledRulers);
      }
      strokeModeRef.current = {
        target,
        blend: 'destination-out',
        opacity,
        flowAlpha,
        radius,
        spacing,
        distRemainder: 0,
        hasClip: hasClip || hasRulerClip,
        ctxSaved: !!pCtx,
        strokeTexture: useStrokeTexture,
      };
    } else if (canDrawDirect) {
      const ctx = getCachedCtx(paintCanvasRef.current, paintCtxRef);
      if (ctx) {
        ctx.save();
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.filter = 'none';
        ctx.globalCompositeOperation = 'source-over';
        ctx.globalAlpha = 1;
      }
      strokeModeRef.current = { target, blend: 'source-over', opacity: 1, flowAlpha: 1, radius, spacing, distRemainder: 0, hasClip: false, ctxSaved: !!ctx, strokeTexture: false };
    } else {
      const drawCanvas = useRawBuffer ? getTextureRawCanvas() : preview;
      const drawCtxRef = useRawBuffer ? textureRawCtxRef : previewCtxRef;
      const pCtx = getCachedCtx(drawCanvas, drawCtxRef);
      if (preview) {
        preview.style.opacity = String(brushBlend === 'source-over' ? layerOpacity * opacity : layerOpacity);
      }
      if (pCtx) {
        if (useRawBuffer) {
          pCtx.setTransform(1, 0, 0, 1, 0, 0);
          pCtx.clearRect(0, 0, 1024, 1024);
        }
        pCtx.save();
        pCtx.setTransform(1, 0, 0, 1, 0, 0);
        pCtx.filter = 'none';
        pCtx.globalCompositeOperation = 'source-over';
        pCtx.globalAlpha = brushBlend === 'source-over' ? flowAlpha : opacity * flowAlpha;
        if (hasClip) applySelectionClip(pCtx);
        if (hasRulerClip) applyMultipleRulerClips(pCtx, enabledRulers);
      }
      strokeModeRef.current = {
        target,
        blend: brushBlend,
        opacity,
        flowAlpha,
        radius,
        spacing,
        distRemainder: 0,
        hasClip: hasClip || hasRulerClip,
        ctxSaved: !!pCtx,
        strokeTexture: useStrokeTexture,
      };
    }

    drawingRef.current = { active: true, lastX: x, lastY: y };
    stampSegment(x, y, x, y, true);
    return snappedStart;
  };

  const beginRulerDrag = (
    e: React.PointerEvent<SVGElement>,
    rulerId: string,
    mode: 'move' | 'rotate' | 'resize-w' | 'resize-h' | 'resize-both' | 'resize-left' | 'resize-right',
    signX = 1,
    signY = 1
  ) => {
    const targetRuler = rulersRef.current.find(r => r.id === rulerId);
    if (!targetRuler) return;
    setActiveRulerId(rulerId);
    if (targetRuler.locked) return;
    e.preventDefault();
    e.stopPropagation();
    const pt = clientToCanvas(e.clientX, e.clientY);
    rulerDragRef.current = {
      pointerId: e.pointerId,
      rulerId,
      mode,
      startPointer: pt,
      startRuler: targetRuler,
      startAngle: Math.atan2(pt.y - targetRuler.cy, pt.x - targetRuler.cx),
      signX,
      signY,
    };
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const moveRulerDrag = (e: React.PointerEvent<SVGElement>) => {
    const drag = rulerDragRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;
    e.preventDefault();
    e.stopPropagation();
    const pt = clientToCanvas(e.clientX, e.clientY);
    const s = drag.startRuler;

    if (drag.mode === 'move') {
      const nextCx = Math.max(0, Math.min(1024, s.cx + (pt.x - drag.startPointer.x)));
      const nextCy = Math.max(0, Math.min(1024, s.cy + (pt.y - drag.startPointer.y)));
      updateRulerById(drag.rulerId, { cx: nextCx, cy: nextCy });
      return;
    }

    if (drag.mode === 'rotate') {
      const curAngle = Math.atan2(pt.y - s.cy, pt.x - s.cx);
      let nextRot = s.rotation + ((curAngle - drag.startAngle) * 180) / Math.PI;
      if (e.shiftKey) nextRot = Math.round(nextRot / 15) * 15;
      nextRot = ((nextRot % 360) + 540) % 360 - 180;
      updateRulerById(drag.rulerId, { rotation: nextRot });
      return;
    }

    // Transform pointer delta into ruler's local rotated frame
    const rad = (-s.rotation * Math.PI) / 180;
    const cos = Math.cos(rad);
    const sin = Math.sin(rad);
    const dx = pt.x - s.cx;
    const dy = pt.y - s.cy;
    const lx = dx * cos - dy * sin;
    const ly = dx * sin + dy * cos;
    const lock = s.lockAspect || e.shiftKey;

    if (drag.mode === 'resize-left' || drag.mode === 'resize-right') {
      const nextW = Math.max(120, Math.min(1200, Math.abs(lx) * 2));
      updateRulerById(drag.rulerId, { width: nextW });
      return;
    }

    let nextW = s.width;
    let nextH = s.height;
    if (drag.mode === 'resize-w' || drag.mode === 'resize-both') {
      nextW = Math.max(64, Math.min(980, Math.abs(lx) * 2));
    }
    if (drag.mode === 'resize-h' || drag.mode === 'resize-both') {
      nextH = Math.max(48, Math.min(980, Math.abs(ly) * 2));
    }
    if (lock) {
      if (drag.mode === 'resize-w') nextH = nextW;
      else if (drag.mode === 'resize-h') nextW = nextH;
      else {
        const size = Math.max(nextW, nextH);
        nextW = size;
        nextH = size;
      }
    }
    updateRulerById(drag.rulerId, { width: nextW, height: nextH });
  };

  const endRulerDrag = (e: React.PointerEvent<SVGElement>) => {
    if (rulerDragRef.current?.pointerId === e.pointerId) {
      e.stopPropagation();
      rulerDragRef.current = null;
    }
  };

  const restoreStrokeCtx = () => {
    const mode = strokeModeRef.current;
    if (!mode.ctxSaved) return;
    mode.ctxSaved = false;
    const isDirectPaintTarget = mode.target === 'direct' || mode.target === 'smear' || mode.target === 'blur';
    const ctx = isDirectPaintTarget
      ? getCachedCtx(paintCanvasRef.current, paintCtxRef)
      : mode.strokeTexture
        ? getCachedCtx(getTextureRawCanvas(), textureRawCtxRef)
        : getCachedCtx(strokePreviewRef.current, previewCtxRef);
    ctx?.restore();
  };

  const clearDirtyPreview = () => {
    const dirty = strokeDirtyRef.current;
    const pCtx = getCachedCtx(strokePreviewRef.current, previewCtxRef);
    if (dirty.active && pCtx) {
      const w = dirty.maxX - dirty.minX;
      const h = dirty.maxY - dirty.minY;
      if (w > 0 && h > 0) pCtx.clearRect(dirty.minX, dirty.minY, w, h);
    }
    const texDirty = textureAppliedDirtyRef.current;
    const rawCtx = textureRawStrokeRef.current ? getCachedCtx(textureRawStrokeRef.current, textureRawCtxRef) : null;
    if (texDirty.active && rawCtx) {
      const tw = texDirty.maxX - texDirty.minX;
      const th = texDirty.maxY - texDirty.minY;
      if (tw > 0 && th > 0) rawCtx.clearRect(texDirty.minX, texDirty.minY, tw, th);
    }
    texDirty.active = false;
    dirty.active = false;
    if (strokePreviewRef.current) {
      strokePreviewRef.current.style.opacity = String(selectedLayer?.opacity ?? 1);
    }
  };

  const cancelBufferedStroke = () => {
    if (!drawingRef.current.active) return;
    drawingRef.current.active = false;
    strokeRulerSnapRef.current = false;
    strokeSnapRulerIdRef.current = null;
    const mode = strokeModeRef.current;
    const dirty = strokeDirtyRef.current;
    restoreStrokeCtx();
    const restoreSource = (mode.target === 'eraser' ? eraserBackupRef.current : undoSnapshotRef.current);
    if ((mode.target === 'eraser' || mode.target === 'smear' || mode.target === 'blur' || mode.target === 'direct') && dirty.active && restoreSource) {
      const pCtx = getCachedCtx(paintCanvasRef.current, paintCtxRef);
      const w = dirty.maxX - dirty.minX;
      const h = dirty.maxY - dirty.minY;
      if (pCtx && w > 0 && h > 0) {
        pCtx.clearRect(dirty.minX, dirty.minY, w, h);
        pCtx.drawImage(restoreSource, dirty.minX, dirty.minY, w, h, dirty.minX, dirty.minY, w, h);
      }
    }
    clearDirtyPreview();
  };

  const finishBufferedStroke = () => {
    if (!drawingRef.current.active) return;
    drawingRef.current.active = false;
    strokeRulerSnapRef.current = false;
    strokeSnapRulerIdRef.current = null;
    const mode = strokeModeRef.current;
    const dirty = strokeDirtyRef.current;
    restoreStrokeCtx();

    const enabledRulers = rulersVisibleRef.current ? rulersRef.current.filter(r => r.enabled) : [];
    const applyPostAA = enabledRulers.length > 0 && rulerAARef.current;
    const aaPad = applyPostAA ? Math.ceil(rulerAAWidthRef.current) + 2 : 0;

    let minX = dirty.minX;
    let minY = dirty.minY;
    let maxX = dirty.maxX;
    let maxY = dirty.maxY;
    if (dirty.active && aaPad > 0) {
      minX = Math.max(0, minX - aaPad);
      minY = Math.max(0, minY - aaPad);
      maxX = Math.min(1024, maxX + aaPad);
      maxY = Math.min(1024, maxY + aaPad);
      dirty.minX = minX;
      dirty.minY = minY;
      dirty.maxX = maxX;
      dirty.maxY = maxY;
    }

    const w = dirty.active ? maxX - minX : 0;
    const h = dirty.active ? maxY - minY : 0;
    const paintCanvas = paintCanvasRef.current;
    const pCtx = getCachedCtx(paintCanvas, paintCtxRef);
    const preview = strokePreviewRef.current;
    const prevCtx = getCachedCtx(preview, previewCtxRef);

    if (mode.target === 'buffered' && pCtx && preview && w > 0 && h > 0) {
      if (applyPostAA && prevCtx) {
        applyRulerEdgePostAA(prevCtx, enabledRulers, rulerAAWidthRef.current, { x0: minX, y0: minY, x1: maxX, y1: maxY });
      }
      pCtx.save();
      pCtx.globalCompositeOperation = mode.blend;
      pCtx.globalAlpha = mode.blend === 'source-over' ? mode.opacity : 1;
      pCtx.drawImage(preview, minX, minY, w, h, minX, minY, w, h);
      pCtx.restore();
      eraserBackupDirtyRef.current = true;
      clearDirtyPreview();
    } else if (mode.target === 'eraser' && w > 0 && h > 0) {
      const backup = eraserBackupRef.current;
      if (applyPostAA && prevCtx && pCtx && backup && preview) {
        applyRulerEdgePostAA(prevCtx, enabledRulers, rulerAAWidthRef.current, { x0: minX, y0: minY, x1: maxX, y1: maxY });
        pCtx.save();
        pCtx.clearRect(minX, minY, w, h);
        pCtx.drawImage(backup, minX, minY, w, h, minX, minY, w, h);
        pCtx.globalCompositeOperation = 'destination-out';
        pCtx.drawImage(preview, minX, minY, w, h, minX, minY, w, h);
        pCtx.restore();
      }
      // Patch only the touched region into eraserBackup so consecutive eraser strokes stay instant.
      if (backup && paintCanvas && !eraserBackupDirtyRef.current) {
        const bctx = backup.getContext('2d');
        if (bctx) {
          bctx.clearRect(minX, minY, w, h);
          bctx.drawImage(paintCanvas, minX, minY, w, h, minX, minY, w, h);
        }
      }
      clearDirtyPreview();
    } else if (mode.target === 'direct' || mode.target === 'smear' || mode.target === 'blur') {
      eraserBackupDirtyRef.current = true;
      dirty.active = false;
    }

    if (w > 0 && h > 0 && selectedLayerId) {
      pushPaintHistoryRect(selectedLayerId, minX, minY, maxX, maxY);
    }

    isLayerDirtyRef.current = true;
    scheduleActiveLayerSave();
  };
  finishBufferedStrokeRef.current = finishBufferedStroke;

  const scheduleActiveLayerSave = () => {
    if (strokeSaveTimerRef.current) clearTimeout(strokeSaveTimerRef.current);
    strokeSaveTimerRef.current = setTimeout(() => {
      strokeSaveTimerRef.current = null;
      if (drawingRef.current.active) return;
      saveActiveLayerRef.current(false);
    }, 300);
  };

  const sampleCanvasColor = (pt: { x: number; y: number }): string | null => {
    const sx = Math.max(0, Math.min(1023, Math.floor(pt.x)));
    const sy = Math.max(0, Math.min(1023, Math.floor(pt.y)));
    let sampler = pickerSampleCanvasRef.current;
    if (!sampler) {
      sampler = document.createElement('canvas');
      sampler.width = 1;
      sampler.height = 1;
      pickerSampleCanvasRef.current = sampler;
    }
    const sctx = sampler.getContext('2d', { willReadFrequently: true });
    if (!sctx) return null;
    try {
      sctx.clearRect(0, 0, 1, 1);
      if (layersBelowRef.current) {
        sctx.globalAlpha = 1;
        sctx.drawImage(layersBelowRef.current, sx, sy, 1, 1, 0, 0, 1, 1);
      }
      if (paintCanvasRef.current && selectedLayer?.visible) {
        sctx.globalAlpha = selectedLayer.opacity ?? 1;
        sctx.drawImage(paintCanvasRef.current, sx, sy, 1, 1, 0, 0, 1, 1);
      }
      if (layersAboveRef.current) {
        sctx.globalAlpha = 1;
        sctx.drawImage(layersAboveRef.current, sx, sy, 1, 1, 0, 0, 1, 1);
      }
      sctx.globalAlpha = 1;
      const pixel = sctx.getImageData(0, 0, 1, 1).data;
      if (pixel[3] === 0) return null;
      return '#' + [pixel[0], pixel[1], pixel[2]].map(v => v.toString(16).padStart(2, '0')).join('');
    } catch {
      return null;
    }
  };

  const isStrokeTool = (tool: typeof activeTool) =>
    tool === 'brush' || tool === 'eraser' || tool === 'smear' || tool === 'blur';

  const isLinearShape = (type: typeof shapeType) => type === 'line' || type === 'arrow';
  const resolvedShapeFill = shapeFillColor ?? paintSettings.color;
  const resolvedShapeStroke = shapeStrokeColor ?? paintSettings.color;

  const getShapeDashArray = (): number[] => {
    const w = Math.max(1, shapeStrokeWidth);
    if (shapeStrokeDash === 'dashed') return [w * 3.2, w * 2];
    if (shapeStrokeDash === 'dotted') return [0.01, w * 2.1];
    return [];
  };

  const constrainShapeDrag = (
    anchor: {x:number;y:number},
    pt: {x:number;y:number},
    lockAspect: boolean,
    fromCenter: boolean
  ): { start: {x:number;y:number}; end: {x:number;y:number} } => {
    let dx = pt.x - anchor.x;
    let dy = pt.y - anchor.y;
    if (isLinearShape(shapeType)) {
      if (lockAspect) {
        const len = Math.hypot(dx, dy);
        const angle = Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) * (Math.PI / 4);
        dx = Math.cos(angle) * len;
        dy = Math.sin(angle) * len;
      }
      if (fromCenter) {
        return {
          start: { x: anchor.x - dx, y: anchor.y - dy },
          end: { x: anchor.x + dx, y: anchor.y + dy },
        };
      }
      return { start: anchor, end: { x: anchor.x + dx, y: anchor.y + dy } };
    }
    if (lockAspect) {
      const size = Math.max(Math.abs(dx), Math.abs(dy));
      dx = (dx < 0 ? -1 : 1) * size;
      dy = (dy < 0 ? -1 : 1) * size;
    }
    if (fromCenter) {
      return {
        start: { x: anchor.x - dx, y: anchor.y - dy },
        end: { x: anchor.x + dx, y: anchor.y + dy },
      };
    }
    return { start: anchor, end: { x: anchor.x + dx, y: anchor.y + dy } };
  };

  const getArrowPoints = (start: {x:number;y:number}, end: {x:number;y:number}): [number, number][] => {
    const dx = end.x - start.x;
    const dy = end.y - start.y;
    const len = Math.max(1, Math.hypot(dx, dy));
    const ux = dx / len;
    const uy = dy / len;
    const nx = -uy;
    const ny = ux;
    const baseHead = Math.min(len * 0.55, Math.max(18, shapeStrokeWidth * 3.2));
    const headLen = Math.max(8, baseHead);
    const shaftHalf = Math.min(headLen * 0.34, Math.max(3, shapeStrokeWidth * 0.6 + len * 0.035));
    const headHalf = Math.max(shaftHalf * 1.9, headLen * 0.62);
    const bx = end.x - ux * headLen;
    const by = end.y - uy * headLen;
    return [
      [start.x + nx * shaftHalf, start.y + ny * shaftHalf],
      [bx + nx * shaftHalf, by + ny * shaftHalf],
      [bx + nx * headHalf, by + ny * headHalf],
      [end.x, end.y],
      [bx - nx * headHalf, by - ny * headHalf],
      [bx - nx * shaftHalf, by - ny * shaftHalf],
      [start.x - nx * shaftHalf, start.y - ny * shaftHalf],
    ];
  };

  const getShapePolygonPoints = (start: {x:number;y:number}, end: {x:number;y:number}): [number, number][] => {
    if (shapeType === 'arrow') return getArrowPoints(start, end);
    const left = Math.min(start.x, end.x), right = Math.max(start.x, end.x);
    const top = Math.min(start.y, end.y), bottom = Math.max(start.y, end.y);
    const width = Math.max(0.5, right - left), height = Math.max(0.5, bottom - top);
    const cx = (left + right) / 2, cy = (top + bottom) / 2;
    if (shapeType === 'triangle') {
      return [[cx, top], [right, bottom], [left, bottom]];
    }
    const sides = Math.max(3, Math.min(16, Math.round(shapeSides)));
    if (shapeType === 'star') {
      const inner = Math.max(0.15, Math.min(0.85, shapeInnerRatio));
      return Array.from({ length: sides * 2 }, (_, i) => {
        const a = -Math.PI / 2 + (i * Math.PI) / sides;
        const r = i % 2 === 0 ? 0.5 : 0.5 * inner;
        return [cx + Math.cos(a) * width * r, cy + Math.sin(a) * height * r] as [number, number];
      });
    }
    return Array.from({ length: sides }, (_, i) => {
      const a = -Math.PI / 2 + (i * Math.PI * 2) / sides;
      return [cx + Math.cos(a) * width * 0.5, cy + Math.sin(a) * height * 0.5] as [number, number];
    });
  };

  const getShapeCornerRadius = (width: number, height: number): number => {
    if (shapeType !== 'roundedRect') return 0;
    return Math.max(0, Math.min(shapeCornerRadius, Math.min(width, height) / 2));
  };

  const getShapeGeometry = (start: {x:number;y:number}, end: {x:number;y:number}) => {
    const left = Math.min(start.x, end.x), right = Math.max(start.x, end.x);
    const top = Math.min(start.y, end.y), bottom = Math.max(start.y, end.y);
    const width = Math.max(0.5, right - left), height = Math.max(0.5, bottom - top);
    const cx = (left + right) / 2, cy = (top + bottom) / 2;
    if (shapeType === 'line') {
      return { tag: 'line', attrs: `x1="${start.x}" y1="${start.y}" x2="${end.x}" y2="${end.y}"` };
    }
    if (shapeType === 'rectangle' || shapeType === 'roundedRect') {
      const rx = getShapeCornerRadius(width, height);
      return { tag: 'rect', attrs: `x="${left}" y="${top}" width="${width}" height="${height}" rx="${rx}" ry="${rx}"` };
    }
    if (shapeType === 'ellipse') {
      return { tag: 'ellipse', attrs: `cx="${cx}" cy="${cy}" rx="${width/2}" ry="${height/2}"` };
    }
    const points = getShapePolygonPoints(start, end);
    return { tag: 'polygon', attrs: `points="${points.map(p => `${p[0].toFixed(2)},${p[1].toFixed(2)}`).join(' ')}"` };
  };

  const shapeSvgElement = (start: {x:number;y:number}, end: {x:number;y:number}, rotation = 0) => {
    const geometry = getShapeGeometry(start, end);
    const fill = shapeFill && shapeType !== 'line' ? resolvedShapeFill : 'none';
    const stroke = shapeStroke ? resolvedShapeStroke : 'none';
    const dashArr = getShapeDashArray();
    const dashAttr = dashArr.length ? ` stroke-dasharray="${dashArr.map(v => v.toFixed(2)).join(' ')}"` : '';
    const lineCap = shapeStrokeDash === 'dotted' ? 'round' : 'round';
    const element = `<${geometry.tag} ${geometry.attrs} fill="${fill}" stroke="${stroke}" stroke-width="${shapeStrokeWidth}" stroke-linecap="${lineCap}" stroke-linejoin="round"${dashAttr} opacity="${paintSettings.opacity}"/>`;
    if (!rotation || isLinearShape(shapeType)) return element;
    const cx = (start.x + end.x) / 2, cy = (start.y + end.y) / 2;
    return `<g transform="rotate(${rotation.toFixed(2)} ${cx.toFixed(2)} ${cy.toFixed(2)})">${element}</g>`;
  };

  const renderShapeToCtx = (
    ctx: CanvasRenderingContext2D,
    start: {x:number;y:number},
    end: {x:number;y:number},
    rotation = 0
  ) => {
    const left = Math.min(start.x, end.x), right = Math.max(start.x, end.x);
    const top = Math.min(start.y, end.y), bottom = Math.max(start.y, end.y);
    const width = Math.max(0.5, right - left), height = Math.max(0.5, bottom - top);
    const cx = (left + right) / 2, cy = (top + bottom) / 2;
    const useFill = shapeFill && shapeType !== 'line';
    const useStroke = shapeStroke;
    if (!useFill && !useStroke) return;

    ctx.save();
    ctx.globalAlpha = paintSettings.opacity;
    if (rotation && !isLinearShape(shapeType)) {
      ctx.translate(cx, cy);
      ctx.rotate((rotation * Math.PI) / 180);
      ctx.translate(-cx, -cy);
    }

    ctx.beginPath();
    if (shapeType === 'line') {
      ctx.moveTo(start.x, start.y);
      ctx.lineTo(end.x, end.y);
    } else if (shapeType === 'rectangle' || shapeType === 'roundedRect') {
      const r = getShapeCornerRadius(width, height);
      if (r > 0 && typeof ctx.roundRect === 'function') {
        ctx.roundRect(left, top, width, height, r);
      } else if (r > 0) {
        ctx.moveTo(left + r, top);
        ctx.arcTo(right, top, right, bottom, r);
        ctx.arcTo(right, bottom, left, bottom, r);
        ctx.arcTo(left, bottom, left, top, r);
        ctx.arcTo(left, top, right, top, r);
        ctx.closePath();
      } else {
        ctx.rect(left, top, width, height);
      }
    } else if (shapeType === 'ellipse') {
      ctx.ellipse(cx, cy, width / 2, height / 2, 0, 0, Math.PI * 2);
    } else {
      const pts = getShapePolygonPoints(start, end);
      pts.forEach(([px, py], idx) => (idx === 0 ? ctx.moveTo(px, py) : ctx.lineTo(px, py)));
      ctx.closePath();
    }

    if (useFill) {
      ctx.fillStyle = resolvedShapeFill;
      ctx.fill();
    }
    if (useStroke) {
      ctx.strokeStyle = resolvedShapeStroke;
      ctx.lineWidth = shapeStrokeWidth;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.setLineDash(getShapeDashArray());
      ctx.stroke();
    }
    ctx.restore();
  };

  const drawShapePreview = (start: {x:number;y:number}, end: {x:number;y:number}, rotation = 0) => {
    const canvas = shapePreviewRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    shapePreviewSequenceRef.current++;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    renderShapeToCtx(ctx, start, end, rotation);
  };

  const clearShapePreview = () => {
    shapePreviewSequenceRef.current++;
    const ctx = shapePreviewRef.current?.getContext('2d');
    ctx?.clearRect(0, 0, 1024, 1024);
  };

  useEffect(() => {
    if (activeTool === 'shape' && pendingShape) {
      drawShapePreview(pendingShape.start, pendingShape.end, pendingShape.rotation);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    activeTool,
    pendingShape,
    shapeType,
    shapeFill,
    shapeStroke,
    shapeFillColor,
    shapeStrokeColor,
    shapeStrokeWidth,
    shapeStrokeDash,
    shapeCornerRadius,
    shapeSides,
    shapeInnerRatio,
    paintSettings.color,
    paintSettings.opacity,
  ]);

  const commitShape = (start: {x:number;y:number}, end: {x:number;y:number}, rotation = 0) => {
    const canvas = paintCanvasRef.current;
    if (!canvas || !canvasReadyRef.current || !selectedLayer) return;
    if (Math.hypot(end.x - start.x, end.y - start.y) < 1) return;
    if (!shapeFill && !shapeStroke) return;
    if (shapeMode === 'vector') {
      const element = shapeSvgElement(start, end, rotation);
      const existingVector = selectedLayer.kind === 'vector';
      const id = existingVector ? selectedLayer.id : 'vector-' + Date.now();
      const name = existingVector ? selectedLayer.name : 'Vector Layer';
      const content = (existingVector ? selectedLayer.svgContent || '' : '') + element;
      const svgContent = `<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1024" viewBox="0 0 1024 1024">${content}</svg>`;
      const dataUrl = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svgContent);
      const nextLayer: PaintLayer = { id, name, dataUrl, visible: true, opacity: 1, kind: 'vector', svgContent: content };
      const insertAt = Math.max(0, layers.findIndex(layer => layer.id === selectedLayerId) + 1);
      const next = existingVector
        ? layers.map(layer => layer.id === id ? nextLayer : layer)
        : [...layers.slice(0, insertAt), nextLayer, ...layers.slice(insertAt)];
      if (isLayerDirtyRef.current) saveActiveLayer(true);
      commitLayers(next);
      setSelectedLayerId(id);
      resetPaintHistory();
      return;
    }
    const ctx = getCachedCtx(canvas, paintCtxRef);
    if (!ctx) return;
    ensureUndoSnapshot();
    ctx.save();
    if (selection.length >= 3) applySelectionClip(ctx);
    renderShapeToCtx(ctx, start, end, rotation);
    ctx.restore();
    if (selectedLayerId) {
      const left = Math.min(start.x, end.x), right = Math.max(start.x, end.x);
      const top = Math.min(start.y, end.y), bottom = Math.max(start.y, end.y);
      const cx = (left + right) / 2, cy = (top + bottom) / 2;
      const rad = Math.hypot(right - left, bottom - top) / 2 + shapeStrokeWidth + 6;
      const minX = rotation ? Math.max(0, cx - rad) : Math.max(0, left - shapeStrokeWidth - 4);
      const minY = rotation ? Math.max(0, cy - rad) : Math.max(0, top - shapeStrokeWidth - 4);
      const maxX = rotation ? Math.min(1024, cx + rad) : Math.min(1024, right + shapeStrokeWidth + 4);
      const maxY = rotation ? Math.min(1024, cy + rad) : Math.min(1024, bottom + shapeStrokeWidth + 4);
      pushPaintHistoryRect(selectedLayerId, minX, minY, maxX, maxY);
    }
    eraserBackupDirtyRef.current = true;
    isLayerDirtyRef.current = true;
    if (selectedLayer.kind === 'vector') {
      setLayers(current => current.map(layer => layer.id === selectedLayerId ? { ...layer, kind: 'raster', svgContent: undefined } : layer));
    }
    saveActiveLayer(true);
  };

  useEffect(() => {
    if (activeTool !== 'shape' || !pendingShape) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (e.key === 'Enter') {
        e.preventDefault();
        commitShape(pendingShape.start, pendingShape.end, pendingShape.rotation);
        setPendingShape(null);
        clearShapePreview();
      } else if (e.key === 'Escape') {
        e.preventDefault();
        setPendingShape(null);
        clearShapePreview();
      } else if (e.key === 'ArrowUp' || e.key === 'ArrowDown' || e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
        e.preventDefault();
        const step = e.shiftKey ? 10 : 1;
        const dx = e.key === 'ArrowRight' ? step : e.key === 'ArrowLeft' ? -step : 0;
        const dy = e.key === 'ArrowDown' ? step : e.key === 'ArrowUp' ? -step : 0;
        setPendingShape(curr => curr ? {
          start: { x: curr.start.x + dx, y: curr.start.y + dy },
          end: { x: curr.end.x + dx, y: curr.end.y + dy },
          rotation: curr.rotation,
        } : null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  });

  const lineSvgElement = (d: {start:{x:number;y:number};end:{x:number;y:number};control:{x:number;y:number}}) =>
    `<path d="M ${d.start.x} ${d.start.y} Q ${d.control.x} ${d.control.y} ${d.end.x} ${d.end.y}" fill="none" stroke="${resolvedShapeStroke}" stroke-width="${shapeStrokeWidth}" stroke-linecap="round" stroke-linejoin="round" opacity="${paintSettings.opacity}"/>`;
  const drawLinePreview = (d: {start:{x:number;y:number};end:{x:number;y:number};control:{x:number;y:number}}) => {
    const canvas=shapePreviewRef.current,ctx=canvas?.getContext('2d');if(!canvas||!ctx)return;
    const seq=++shapePreviewSequenceRef.current;
    const svg=`<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1024" viewBox="0 0 1024 1024">${lineSvgElement(d)}<circle cx="${d.start.x}" cy="${d.start.y}" r="5" fill="#38bdf8"/><circle cx="${d.end.x}" cy="${d.end.y}" r="5" fill="#38bdf8"/></svg>`;
    const img=new Image();img.onload=()=>{if(seq!==shapePreviewSequenceRef.current)return;ctx.clearRect(0,0,1024,1024);ctx.drawImage(img,0,0);};img.src='data:image/svg+xml;charset=utf-8,'+encodeURIComponent(svg);
  };
  const commitLine = (d: {start:{x:number;y:number};end:{x:number;y:number};control:{x:number;y:number}}) => {
    const canvas=paintCanvasRef.current;if(!canvas||!canvasReadyRef.current||!selectedLayer)return;
    const element=lineSvgElement(d);
    if(shapeMode==='vector'){
      const existing=selectedLayer.kind==='vector',id=existing?selectedLayer.id:'vector-'+Date.now(),name=existing?selectedLayer.name:'Vector Layer';
      const content=(existing?selectedLayer.svgContent||'':'')+element;
      const svgContent=`<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1024" viewBox="0 0 1024 1024">${content}</svg>`;
      const dataUrl='data:image/svg+xml;charset=utf-8,'+encodeURIComponent(svgContent);
      const layer:PaintLayer={id,name,dataUrl,visible:true,opacity:1,kind:'vector',svgContent:content};
      const i=layers.findIndex(x=>x.id===selectedLayerId);
      const next=existing?layers.map(x=>x.id===id?layer:x):[...layers.slice(0,Math.max(0,i+1)),layer,...layers.slice(Math.max(0,i+1))];
      if(isLayerDirtyRef.current)saveActiveLayer(true);
      commitLayers(next);
      setSelectedLayerId(id);
      resetPaintHistory();
      return;
    }
    const ctx=getCachedCtx(canvas,paintCtxRef);if(!ctx)return;ensureUndoSnapshot();
    const img=new Image(),svg=`<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1024" viewBox="0 0 1024 1024">${element}</svg>`;
    img.onload=()=>{ctx.drawImage(img,0,0);const p=shapeStrokeWidth+2;
      pushPaintHistoryRect(selectedLayerId,Math.max(0,Math.min(d.start.x,d.end.x,d.control.x)-p),Math.max(0,Math.min(d.start.y,d.end.y,d.control.y)-p),Math.min(1024,Math.max(d.start.x,d.end.x,d.control.x)+p),Math.min(1024,Math.max(d.start.y,d.end.y,d.control.y)+p));
      eraserBackupDirtyRef.current=true;isLayerDirtyRef.current=true;
      if(selectedLayer.kind==='vector')setLayers(cur=>cur.map(x=>x.id===selectedLayerId?{...x,kind:'raster',svgContent:undefined}:x));saveActiveLayer(true);
    };img.src='data:image/svg+xml;charset=utf-8,'+encodeURIComponent(svg);
  };

  const beginLayerTransform = (e: React.PointerEvent<SVGElement>, mode: 'resize'|'scale'|'rotate', handleIndex: number) => {
    if (!layerTransformBounds || !paintCanvasRef.current || !canvasReadyRef.current) return;
    e.preventDefault();
    e.stopPropagation();
    const source = document.createElement('canvas');
    source.width = source.height = 1024;
    const sourceCtx = source.getContext('2d');
    if (!sourceCtx) return;
    sourceCtx.drawImage(paintCanvasRef.current, 0, 0);
    if (selectedLayerId) pushPaintHistoryRect(selectedLayerId, 0, 0, 1024, 1024);
    const startPointer = clientToCanvas(e.clientX, e.clientY);
    const center = { x: layerTransformBounds.x + layerTransformBounds.width / 2, y: layerTransformBounds.y + layerTransformBounds.height / 2 };
    transformDragRef.current = { pointerId: e.pointerId, mode, handleIndex, startPointer, bounds: {...layerTransformBounds}, center, startAngle: Math.atan2(startPointer.y-center.y, startPointer.x-center.x), source };
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const updateLayerTransform = (e: React.PointerEvent<SVGElement>) => {
    const drag = transformDragRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;
    e.preventDefault();
    const pt = clientToCanvas(e.clientX, e.clientY);
    const b = drag.bounds;
    const ctx = getCachedCtx(paintCanvasRef.current, paintCtxRef);
    if (!ctx) return;
    ctx.clearRect(0, 0, 1024, 1024);
    if (drag.mode === 'rotate') {
      const angle = Math.atan2(pt.y-drag.center.y, pt.x-drag.center.x) - drag.startAngle;
      ctx.save();
      ctx.translate(drag.center.x, drag.center.y);
      ctx.rotate(angle);
      ctx.translate(-drag.center.x, -drag.center.y);
      ctx.drawImage(drag.source, 0, 0);
      ctx.restore();
      const corners = [[b.x,b.y],[b.x+b.width,b.y],[b.x+b.width,b.y+b.height],[b.x,b.y+b.height]].map(([x,y]) => {
        const dx=x-drag.center.x, dy=y-drag.center.y;
        return {x:drag.center.x+dx*Math.cos(angle)-dy*Math.sin(angle),y:drag.center.y+dx*Math.sin(angle)+dy*Math.cos(angle)};
      });
      const xs=corners.map(p=>p.x), ys=corners.map(p=>p.y);
      setLayerTransformBounds({x:Math.min(...xs),y:Math.min(...ys),width:Math.max(...xs)-Math.min(...xs),height:Math.max(...ys)-Math.min(...ys)});
      return;
    }
    const cornerHandles = [0,2,5,7];
    let sx=1, sy=1, anchorX=drag.center.x, anchorY=drag.center.y;
    if (drag.mode === 'scale' && cornerHandles.includes(drag.handleIndex)) {
      const anchors = [{x:b.x+b.width,y:b.y+b.height},{x:b.x,y:b.y+b.height},{x:b.x+b.width,y:b.y},{x:b.x,y:b.y}];
      const anchor = anchors[[0,2,5,7].indexOf(drag.handleIndex)];
      anchorX=anchor.x; anchorY=anchor.y;
      const startDist=Math.hypot(drag.startPointer.x-anchorX,drag.startPointer.y-anchorY)||1;
      const factor=Math.max(0.02,Math.hypot(pt.x-anchorX,pt.y-anchorY)/startDist);
      sx=sy=factor;
    } else {
      const isLeft=[0,3,5].includes(drag.handleIndex), isRight=[2,4,7].includes(drag.handleIndex);
      const isTop=[0,1,2].includes(drag.handleIndex), isBottom=[5,6,7].includes(drag.handleIndex);
      if(isLeft){anchorX=b.x+b.width;sx=Math.max(0.02,(anchorX-pt.x)/b.width);}
      if(isRight){anchorX=b.x;sx=Math.max(0.02,(pt.x-anchorX)/b.width);}
      if(isTop){anchorY=b.y+b.height;sy=Math.max(0.02,(anchorY-pt.y)/b.height);}
      if(isBottom){anchorY=b.y;sy=Math.max(0.02,(pt.y-anchorY)/b.height);}
    }
    ctx.save();
    ctx.translate(anchorX,anchorY);
    ctx.scale(sx,sy);
    ctx.translate(-anchorX,-anchorY);
    ctx.drawImage(drag.source,0,0);
    ctx.restore();
    const left = drag.mode==='scale' && cornerHandles.includes(drag.handleIndex) ? (drag.handleIndex===0||drag.handleIndex===5 ? b.x+b.width-sx*b.width : b.x) : ([0,3,5].includes(drag.handleIndex)?anchorX-sx*b.width:b.x);
    const top = drag.mode==='scale' && cornerHandles.includes(drag.handleIndex) ? (drag.handleIndex===0||drag.handleIndex===2 ? b.y+b.height-sy*b.height : b.y) : ([0,1,2].includes(drag.handleIndex)?anchorY-sy*b.height:b.y);
    setLayerTransformBounds({x:left,y:top,width:b.width*sx,height:b.height*sy});
  };

  const finishLayerTransform = (e: React.PointerEvent<SVGElement>) => {
    const drag=transformDragRef.current;
    if(!drag || drag.pointerId!==e.pointerId)return;
    transformDragRef.current=null;
    if(e.type==='pointercancel'){
      const ctx=getCachedCtx(paintCanvasRef.current,paintCtxRef);
      if(ctx){ctx.clearRect(0,0,1024,1024);ctx.drawImage(drag.source,0,0);}
      setLayerTransformBounds(drag.bounds);
      return;
    }
    eraserBackupDirtyRef.current=true;
    isLayerDirtyRef.current=true;
    saveActiveLayer(true);
  };

  const handleCanvasPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (touchGestureLockedRef.current || e.pointerType === 'touch' && isStrokeTool(activeTool)) {
      e.preventDefault();
      e.stopPropagation();
      return;
    }
    e.stopPropagation();
    if (smearPickerOpen) {
      setSmearPickerOpen(false);
    }
    if (toolSettingsOpen) {
      setToolSettingsOpen(false);
      drawingRef.current.active = false;
      selectionDraftRef.current = [];
      warpDragRef.current = null;
      pickerDragRef.current = null;
      setPickerPreview(null);
      return;
    }
    canvasRectRef.current = null;
    if (activeTool === 'picker') {
      const pt = getCanvasPoint(e);
      const color = sampleCanvasColor(pt);
      pickerDragRef.current = { pointerId: e.pointerId, color };
      setPickerPreview({ color: color ?? paintSettings.color, x: e.clientX, y: e.clientY });
      e.currentTarget.setPointerCapture(e.pointerId);
      return;
    }
    if(activeTool==='line'){
      e.preventDefault();const pt=getCanvasPoint(e);
      if(!lineDraft){const d={start:pt,end:pt,control:pt,stage:1 as const};setLineDraft(d);drawLinePreview(d);}
      else if(lineDraft.stage===1){const d={...lineDraft,end:pt,control:{x:(lineDraft.start.x+pt.x)/2,y:(lineDraft.start.y+pt.y)/2},stage:2 as const};setLineDraft(d);drawLinePreview(d);}
      else if(lineDraft.stage===2){const d={...lineDraft,control:pt,stage:3 as const};setLineDraft(d);lineDragRef.current={pointerId:e.pointerId};e.currentTarget.setPointerCapture(e.pointerId);drawLinePreview(d);}
      else{commitLine(lineDraft);setLineDraft(null);lineDragRef.current=null;clearShapePreview();}return;
    }
    if (activeTool === 'shape') {
      const pt = getCanvasPoint(e);
      setPendingShape(null);
      shapeDragRef.current = { pointerId: e.pointerId, anchor: pt, start: pt, end: pt };
      e.currentTarget.setPointerCapture(e.pointerId);
      drawShapePreview(pt, pt);
      return;
    }
    if (activeTool === 'move') {
      const pt = getCanvasPoint(e);
      const canvas = paintCanvasRef.current;
      const ctx = getCachedCtx(canvas, paintCtxRef);
      if (!canvas || !ctx || !canvasReadyRef.current) return;
      const source = document.createElement('canvas');
      source.width = source.height = 1024;
      const sourceCtx = source.getContext('2d');
      const cutout = document.createElement('canvas');
      cutout.width = cutout.height = 1024;
      const cutoutCtx = cutout.getContext('2d');
      if (!sourceCtx || !cutoutCtx) return;
      sourceCtx.drawImage(canvas, 0, 0);
      const hasSelection = selection.length >= 3;
      if (hasSelection) {
        cutoutCtx.save();
        applySelectionClip(cutoutCtx);
        cutoutCtx.drawImage(source, 0, 0);
        cutoutCtx.restore();
      } else {
        cutoutCtx.drawImage(source, 0, 0);
      }
      moveDragRef.current = { pointerId: e.pointerId, startX: pt.x, startY: pt.y, dx: 0, dy: 0, source, cutout, hasSelection };
      e.currentTarget.setPointerCapture(e.pointerId);
      return;
    }
    if (activeTool === 'select') {
      const pt = getCanvasPoint(e);
      if (selectionMode === 'polygon') {
        // Once confirmed, the next canvas tap clears the polygon selection.
        if (polygonConfirmedRef.current) {
          polygonConfirmedRef.current = false;
          polygonLastTapRef.current = null;
          selectionDraftRef.current = [];
          setSelection([]);
          return;
        }
        const points = selectionDraftRef.current;
        const now = Date.now();
        const previousTap = polygonLastTapRef.current;
        const isDoubleTap = points.length >= 3 && previousTap !== null &&
          now - previousTap.time <= 420;
        if (isDoubleTap) {
          polygonConfirmedRef.current = true;
          polygonLastTapRef.current = null;
          selectionDraftRef.current = [];
          setSelection([...points]);
          return;
        }
        const next = [...points, pt];
        selectionDraftRef.current = next;
        setSelection(next);
        polygonLastTapRef.current = { time: now, x: pt.x, y: pt.y };
      } else {
        polygonConfirmedRef.current = false;
        polygonLastTapRef.current = null;
        selectionDraftRef.current = [pt];
        setSelection([pt]);
      }
      e.currentTarget.setPointerCapture(e.pointerId);
      return;
    }
    if (activeTool === 'warp') { const pt=getCanvasPoint(e); let nearest=0; for(let i=1;i<warpPoints.length;i++) if(Math.hypot(warpPoints[i].x-pt.x,warpPoints[i].y-pt.y)<Math.hypot(warpPoints[nearest].x-pt.x,warpPoints[nearest].y-pt.y)) nearest=i; if(Math.hypot(warpPoints[nearest].x-pt.x,warpPoints[nearest].y-pt.y)<90){warpDragRef.current=nearest;e.currentTarget.setPointerCapture(e.pointerId);} return; }
    if (navigationOnly || spacePressedRef.current || e.button === 1 || e.pointerType === 'touch' && touchPointsRef.current.size > 1) return;
    const canvas = paintCanvasRef.current;
    if (!canvas || !canvasReadyRef.current) return;
    const activeLayer = layers.find(item => item.id === selectedLayerId);
    if (!activeLayer || !activeLayer.visible) return;

    // Painting never changes mesh UVs implicitly.
    const pt = getCanvasPoint(e);
    if (activeTool === 'fill') {
      const ctx = getCachedCtx(canvas, paintCtxRef);
      if (ctx) {
        ensureUndoSnapshot();
        const enabledRulers = rulersVisibleRef.current ? rulersRef.current.filter(r => r.enabled) : [];
        if (enabledRulers.length > 0 && rulerAARef.current) {
          let fillBuf = rulerOrigPatchRef.current;
          if (!fillBuf) {
            fillBuf = document.createElement('canvas');
            fillBuf.width = 1024;
            fillBuf.height = 1024;
            rulerOrigPatchRef.current = fillBuf;
          }
          const fCtx = fillBuf.getContext('2d');
          if (fCtx) {
            fCtx.save();
            fCtx.clearRect(0, 0, 1024, 1024);
            if (selection.length >= 3) applySelectionClip(fCtx);
            applyMultipleRulerClips(fCtx, enabledRulers);
            fCtx.globalAlpha = paintSettings.opacity;
            fCtx.fillStyle = paintSettings.color;
            fCtx.fillRect(0, 0, 1024, 1024);
            fCtx.restore();
            applyRulerEdgePostAA(fCtx, enabledRulers, rulerAAWidthRef.current, undefined, 1024);
            ctx.save();
            ctx.drawImage(fillBuf, 0, 0);
            ctx.restore();
          }
        } else {
          ctx.save();
          if (selection.length >= 3) applySelectionClip(ctx);
          if (enabledRulers.length > 0) applyMultipleRulerClips(ctx, enabledRulers);
          ctx.globalAlpha = paintSettings.opacity;
          ctx.fillStyle = paintSettings.color;
          ctx.fillRect(0, 0, canvas.width, canvas.height);
          ctx.restore();
        }
        if (selectedLayerId) pushPaintHistoryRect(selectedLayerId, 0, 0, canvas.width, canvas.height);
        eraserBackupDirtyRef.current = true;
        isLayerDirtyRef.current = true;
        saveActiveLayer(true);
      }
      return;
    }

    brushStrokePressureRef.current = e.pointerType === 'pen' && e.pressure > 0 ? e.pressure : 1;
    e.currentTarget.setPointerCapture(e.pointerId);
    beginBufferedStroke(pt.x, pt.y);
  };

  const handleCanvasPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if(activeTool==='line'&&lineDragRef.current?.pointerId===e.pointerId&&lineDraft?.stage===3){const pt=getCanvasPoint(e);const d={...lineDraft,control:pt};setLineDraft(d);drawLinePreview(d);return;}

    if (touchGestureLockedRef.current || e.pointerType === 'touch' && isStrokeTool(activeTool)) return;
    if (activeTool === 'picker' && pickerDragRef.current?.pointerId === e.pointerId) {
      const pt = clientToCanvas(e.clientX, e.clientY);
      const color = sampleCanvasColor(pt);
      if (color) pickerDragRef.current.color = color;
      setPickerPreview({ color: pickerDragRef.current.color ?? paintSettings.color, x: e.clientX, y: e.clientY });
      return;
    }
    if (activeTool === 'shape' && shapeTransformDragRef.current?.pointerId === e.pointerId) {
      const drag = shapeTransformDragRef.current;
      const pt = clientToCanvas(e.clientX, e.clientY);
      const lockAspect = shapeLockAspect || e.shiftKey;
      if (drag.handleIndex === -1) {
        const dx = pt.x - drag.startPointer.x;
        const dy = pt.y - drag.startPointer.y;
        const nextStart = { x: drag.start.x + dx, y: drag.start.y + dy };
        const nextEnd = { x: drag.end.x + dx, y: drag.end.y + dy };
        setPendingShape({ start: nextStart, end: nextEnd, rotation: drag.rotation });
        drawShapePreview(nextStart, nextEnd, drag.rotation);
      } else if (drag.handleIndex === 10 || drag.handleIndex === 11) {
        const other = drag.handleIndex === 10 ? drag.end : drag.start;
        let nx = pt.x, ny = pt.y;
        if (lockAspect) {
          const dx = pt.x - other.x, dy = pt.y - other.y;
          const len = Math.hypot(dx, dy);
          const ang = Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) * (Math.PI / 4);
          nx = other.x + Math.cos(ang) * len;
          ny = other.y + Math.sin(ang) * len;
        }
        const nextStart = drag.handleIndex === 10 ? { x: nx, y: ny } : drag.start;
        const nextEnd = drag.handleIndex === 11 ? { x: nx, y: ny } : drag.end;
        setPendingShape({ start: nextStart, end: nextEnd, rotation: 0 });
        drawShapePreview(nextStart, nextEnd, 0);
      } else if (drag.handleIndex === 8) {
        const cx = drag.bounds.x + drag.bounds.width / 2;
        const cy = drag.bounds.y + drag.bounds.height / 2;
        const angle = Math.atan2(pt.y - cy, pt.x - cx);
        let rotation = drag.rotation + ((angle - drag.startAngle) * 180) / Math.PI;
        if (e.shiftKey) rotation = Math.round(rotation / 15) * 15;
        rotation = ((rotation % 360) + 540) % 360 - 180;
        setPendingShape({ start: drag.start, end: drag.end, rotation });
        drawShapePreview(drag.start, drag.end, rotation);
      } else {
        const origLeft = drag.bounds.x;
        const origTop = drag.bounds.y;
        const origRight = origLeft + drag.bounds.width;
        const origBottom = origTop + drag.bounds.height;
        const origCx = (origLeft + origRight) / 2;
        const origCy = (origTop + origBottom) / 2;
        const rad = (drag.rotation * Math.PI) / 180;
        const cos = Math.cos(rad);
        const sin = Math.sin(rad);
        // Transform pointer into the shape's unrotated local frame around its original center
        const relX = pt.x - origCx;
        const relY = pt.y - origCy;
        const lx = origCx + relX * cos + relY * sin;
        const ly = origCy - relX * sin + relY * cos;

        const cols = [0, 1, 2, 0, 2, 0, 1, 2];
        const rows = [0, 0, 0, 1, 1, 2, 2, 2];
        const col = cols[drag.handleIndex];
        const row = rows[drag.handleIndex];
        let nLeft = col === 0 ? lx : origLeft;
        let nRight = col === 2 ? lx : origRight;
        let nTop = row === 0 ? ly : origTop;
        let nBottom = row === 2 ? ly : origBottom;
        if (nLeft > nRight) [nLeft, nRight] = [nRight, nLeft];
        if (nTop > nBottom) [nTop, nBottom] = [nBottom, nTop];
        if (lockAspect && (col !== 1 && row !== 1)) {
          const w = Math.max(1, nRight - nLeft);
          const h = Math.max(1, nBottom - nTop);
          const side = Math.max(w, h);
          if (col === 0) nLeft = origRight - side;
          else nRight = origLeft + side;
          if (row === 0) nTop = origBottom - side;
          else nBottom = origTop + side;
        }
        const halfW = Math.max(0.5, (nRight - nLeft) / 2);
        const halfH = Math.max(0.5, (nBottom - nTop) / 2);
        const localCx = (nLeft + nRight) / 2 - origCx;
        const localCy = (nTop + nBottom) / 2 - origCy;
        // Rotate new center back into canvas space so the opposite handle stays pinned
        const worldCx = origCx + localCx * cos - localCy * sin;
        const worldCy = origCy + localCx * sin + localCy * cos;
        const nextStart = { x: worldCx - halfW, y: worldCy - halfH };
        const nextEnd = { x: worldCx + halfW, y: worldCy + halfH };
        setPendingShape({ start: nextStart, end: nextEnd, rotation: drag.rotation });
        drawShapePreview(nextStart, nextEnd, drag.rotation);
      }
      return;
    }
    if (activeTool === 'shape' && shapeDragRef.current?.pointerId === e.pointerId) {
      const drag = shapeDragRef.current;
      const pt = getCanvasPoint(e);
      const { start, end } = constrainShapeDrag(
        drag.anchor,
        pt,
        shapeLockAspect || e.shiftKey,
        shapeFromCenter || e.altKey
      );
      drag.start = start;
      drag.end = end;
      drawShapePreview(start, end);
      return;
    }
    if (activeTool === 'move' && moveDragRef.current?.pointerId === e.pointerId) {
      const drag = moveDragRef.current;
      const pt = getCanvasPoint(e);
      drag.dx = pt.x - drag.startX;
      drag.dy = pt.y - drag.startY;
      const ctx = getCachedCtx(paintCanvasRef.current, paintCtxRef);
      if (!ctx) return;
      ctx.clearRect(0, 0, 1024, 1024);
      if (drag.hasSelection) {
        ctx.drawImage(drag.source, 0, 0);
        ctx.save();
        applySelectionClip(ctx);
        ctx.clearRect(0, 0, 1024, 1024);
        ctx.restore();
      }
      ctx.drawImage(drag.cutout, drag.dx, drag.dy);
      return;
    }
    if(activeTool==='select' && selectionMode === 'freehand' && selectionDraftRef.current.length){const pt=getCanvasPoint(e);const next=[...selectionDraftRef.current,pt];selectionDraftRef.current=next;setSelection(next);return;}
    if(activeTool==='warp' && warpDragRef.current!==null){const pt=getCanvasPoint(e);setWarpPoints(current=>current.map((p,i)=>i===warpDragRef.current?pt:p));return;}
    if (!drawingRef.current.active || navigationOnly) return;
    const smoothFactor = 1 - Math.min(0.88, (brushDynamics.smoothing / 100) * 0.88);
    const applyPt = (rawX: number, rawY: number, pressure: number, lx: number, ly: number) => {
      brushStrokePressureRef.current = pressure;
      const snapped = applyStrokeRulerSnap(rawX, rawY, false);
      const sx = strokeRulerSnapRef.current
        ? snapped.x
        : brushDynamics.smoothing > 0 ? lx + (snapped.x - lx) * smoothFactor : snapped.x;
      const sy = strokeRulerSnapRef.current
        ? snapped.y
        : brushDynamics.smoothing > 0 ? ly + (snapped.y - ly) * smoothFactor : snapped.y;
      stampSegment(lx, ly, sx, sy, false);
      return [sx, sy] as const;
    };
    const coalesced = typeof e.nativeEvent.getCoalescedEvents === 'function'
      ? e.nativeEvent.getCoalescedEvents()
      : null;
    if (coalesced && coalesced.length > 0) {
      let lx = drawingRef.current.lastX;
      let ly = drawingRef.current.lastY;
      for (let i = 0; i < coalesced.length; i++) {
        const ce = coalesced[i];
        const pt = clientToCanvas(ce.clientX, ce.clientY);
        const p = ce.pointerType === 'pen' && ce.pressure > 0 ? ce.pressure : 1;
        [lx, ly] = applyPt(pt.x, pt.y, p, lx, ly);
      }
      drawingRef.current.lastX = lx;
      drawingRef.current.lastY = ly;
    } else {
      const pt = clientToCanvas(e.clientX, e.clientY);
      const p = e.pointerType === 'pen' && e.pressure > 0 ? e.pressure : 1;
      const [nx, ny] = applyPt(pt.x, pt.y, p, drawingRef.current.lastX, drawingRef.current.lastY);
      drawingRef.current.lastX = nx;
      drawingRef.current.lastY = ny;
    }
  };

  const handleCanvasPointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if(activeTool==='line'&&lineDragRef.current?.pointerId===e.pointerId){lineDragRef.current=null;return;}

    if (touchGestureLockedRef.current || e.pointerType === 'touch' && isStrokeTool(activeTool)) return;
    if (activeTool === 'shape' && shapeDragRef.current?.pointerId === e.pointerId) {
      const drag = shapeDragRef.current;
      shapeDragRef.current = null;
      if (e.type !== 'pointercancel') {
        const pt = getCanvasPoint(e);
        const { start, end } = constrainShapeDrag(
          drag.anchor,
          pt,
          shapeLockAspect || e.shiftKey,
          shapeFromCenter || e.altKey
        );
        if (Math.hypot(end.x - start.x, end.y - start.y) >= 2) {
          const draft = { start, end, rotation: 0 };
          setPendingShape(draft);
          drawShapePreview(draft.start, draft.end, draft.rotation);
        } else clearShapePreview();
      } else clearShapePreview();
      return;
    }
    if (activeTool === 'shape' && shapeTransformDragRef.current?.pointerId === e.pointerId) {
      shapeTransformDragRef.current = null;
      return;
    }
    if (activeTool === 'picker' && pickerDragRef.current?.pointerId === e.pointerId) {
      const picked = e.type === 'pointercancel' ? null : pickerDragRef.current.color;
      pickerDragRef.current = null;
      setPickerPreview(null);
      if (picked) {
        const targetIndex = Math.max(0, Math.min(paintSwatches.length - 1, selectedSwatchIndex));
        setPaintSwatches(current => current.map((swatch, idx) => idx === targetIndex ? picked : swatch));
        onUpdatePaintSettings({ color: picked });
      }
      return;
    }
    if (activeTool === 'move' && moveDragRef.current?.pointerId === e.pointerId) {
      const drag = moveDragRef.current;
      moveDragRef.current = null;
      if (Math.abs(drag.dx) > 0.01 || Math.abs(drag.dy) > 0.01) {
        if (selectedLayerId) pushPaintHistoryRect(selectedLayerId, 0, 0, 1024, 1024);
        eraserBackupDirtyRef.current = true;
        isLayerDirtyRef.current = true;
        saveActiveLayer(true);
      }
      return;
    }
    if(activeTool==='select' && selectionMode === 'freehand' && selectionDraftRef.current.length){selectionDraftRef.current=[];return;}
    if(activeTool==='warp' && warpDragRef.current!==null){warpDragRef.current=null;return;}
    if (!drawingRef.current.active) return;
    finishBufferedStroke();
  };

  const renderWarp = (source: HTMLCanvasElement, target: HTMLCanvasElement, points: {x:number;y:number}[], bounds: {x:number;y:number;width:number;height:number}, polygon: {x:number;y:number}[]) => {
    const ctx = target.getContext('2d'); if (!ctx) return;
    ctx.clearRect(0, 0, 1024, 1024);
    ctx.drawImage(source, 0, 0);
    if (polygon.length >= 3) {
      ctx.save();
      ctx.beginPath(); polygon.forEach((p, i) => i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)); ctx.closePath();
      ctx.clip(); ctx.clearRect(0, 0, 1024, 1024);
      const triangle = (a:{x:number;y:number}, b:{x:number;y:number}, c:{x:number;y:number}, A:{x:number;y:number}, B:{x:number;y:number}, C:{x:number;y:number}) => {
        const den=a.x*(b.y-c.y)+b.x*(c.y-a.y)+c.x*(a.y-b.y); if(Math.abs(den)<0.001)return;
        const aa=(A.x*(b.y-c.y)+B.x*(c.y-a.y)+C.x*(a.y-b.y))/den;
        const cc=(A.y*(b.y-c.y)+B.y*(c.y-a.y)+C.y*(a.y-b.y))/den;
        const bb=(A.x*(c.x-b.x)+B.x*(a.x-c.x)+C.x*(b.x-a.x))/den;
        const dd=(A.y*(c.x-b.x)+B.y*(a.x-c.x)+C.y*(b.x-a.x))/den;
        const ee=(A.x*(b.x*c.y-c.x*b.y)+B.x*(c.x*a.y-a.x*c.y)+C.x*(a.x*b.y-b.x*a.y))/den;
        const ff=(A.y*(b.x*c.y-c.x*b.y)+B.y*(c.x*a.y-a.x*c.y)+C.y*(a.x*b.y-b.x*a.y))/den;
        ctx.save(); ctx.beginPath(); ctx.moveTo(A.x,A.y); ctx.lineTo(B.x,B.y); ctx.lineTo(C.x,C.y); ctx.closePath(); ctx.clip();
        ctx.transform(aa,cc,bb,dd,ee,ff); ctx.drawImage(source,0,0); ctx.restore();
      };
      for(let y=0;y<4;y++) for(let x=0;x<4;x++) {
        const i=y*5+x;
        const a={x:bounds.x+x*bounds.width/4,y:bounds.y+y*bounds.height/4};
        const b={x:bounds.x+(x+1)*bounds.width/4,y:a.y};
        const cc={x:a.x,y:bounds.y+(y+1)*bounds.height/4};
        const d={x:b.x,y:cc.y};
        triangle(a,b,d,points[i],points[i+1],points[i+6]);
        triangle(a,d,cc,points[i],points[i+6],points[i+5]);
      }
      ctx.restore();
    } else {
      const warped = document.createElement('canvas'); warped.width=1024; warped.height=1024;
      const wctx = warped.getContext('2d'); if (!wctx) return;
      const triangle = (a:{x:number;y:number},b:{x:number;y:number},c:{x:number;y:number},A:{x:number;y:number},B:{x:number;y:number},C:{x:number;y:number}) => {
        const den=a.x*(b.y-c.y)+b.x*(c.y-a.y)+c.x*(a.y-b.y); if(Math.abs(den)<0.001)return;
        const aa=(A.x*(b.y-c.y)+B.x*(c.y-a.y)+C.x*(a.y-b.y))/den, cc=(A.y*(b.y-c.y)+B.y*(c.y-a.y)+C.y*(a.y-b.y))/den;
        const bb=(A.x*(c.x-b.x)+B.x*(a.x-c.x)+C.x*(b.x-a.x))/den, dd=(A.y*(c.x-b.x)+B.y*(a.x-c.x)+C.y*(b.x-a.x))/den;
        const ee=(A.x*(b.x*c.y-c.x*b.y)+B.x*(c.x*a.y-a.x*c.y)+C.x*(a.x*b.y-b.x*a.y))/den, ff=(A.y*(b.x*c.y-c.x*b.y)+B.y*(c.x*a.y-a.x*c.y)+C.y*(a.x*b.y-b.x*a.y))/den;
        wctx.save();wctx.beginPath();wctx.moveTo(A.x,A.y);wctx.lineTo(B.x,B.y);wctx.lineTo(C.x,C.y);wctx.closePath();wctx.clip();wctx.transform(aa,cc,bb,dd,ee,ff);wctx.drawImage(source,0,0);wctx.restore();
      };
      for(let y=0;y<4;y++)for(let x=0;x<4;x++){const i=y*5+x,a={x:x*256,y:y*256},b={x:(x+1)*256,y:y*256},cc={x:x*256,y:(y+1)*256},d={x:(x+1)*256,y:(y+1)*256};triangle(a,b,d,points[i],points[i+1],points[i+6]);triangle(a,d,cc,points[i],points[i+6],points[i+5]);}
      ctx.clearRect(0,0,1024,1024); ctx.drawImage(warped,0,0);
    }
  };

  useEffect(() => {
    if (activeTool !== 'warp' || !warpSourceUrl) return;
    const preview = warpPreviewRef.current; if (!preview) return;
    const source = document.createElement('canvas'); source.width=1024; source.height=1024;
    const img = new Image();
    img.onload = () => {
      source.getContext('2d')?.drawImage(img,0,0,1024,1024);
      renderWarp(source, preview, warpPoints, warpBounds, selection);
    };
    img.src = warpSourceUrl;
  }, [activeTool, warpSourceUrl, warpPoints, warpBounds, selection]);

  const startWarp = () => {
    const canvas = paintCanvasRef.current; if (!canvas) return;
    const polygon = selection.length >= 3 ? selection : [];
    const bounds = polygon.length ? {
      x: Math.max(0, Math.min(...polygon.map(p=>p.x))),
      y: Math.max(0, Math.min(...polygon.map(p=>p.y))),
      width: Math.max(1, Math.min(1024, Math.max(...polygon.map(p=>p.x))) - Math.max(0, Math.min(...polygon.map(p=>p.x)))),
      height: Math.max(1, Math.min(1024, Math.max(...polygon.map(p=>p.y))) - Math.max(0, Math.min(...polygon.map(p=>p.y)))),
    } : { x:0, y:0, width:1024, height:1024 };
    setWarpBounds(bounds);
    setWarpPoints(Array.from({length:25},(_,i)=>({x:bounds.x+(i%5)*bounds.width/4,y:bounds.y+Math.floor(i/5)*bounds.height/4})));
    setWarpSourceUrl(canvas.toDataURL('image/png'));
  };

  const applyWarp = () => {
    const canvas=paintCanvasRef.current, preview=warpPreviewRef.current; if(!canvas || !preview) return;
    const ctx=getCachedCtx(canvas, paintCtxRef); if(!ctx) return;
    ensureUndoSnapshot();
    ctx.clearRect(0,0,1024,1024); ctx.drawImage(preview,0,0);
    if (selectedLayerId) pushPaintHistoryRect(selectedLayerId, 0, 0, 1024, 1024);
    eraserBackupDirtyRef.current = true;
    isLayerDirtyRef.current = true;
    saveActiveLayer(true);
    setWarpSourceUrl(null);
  };

  const handleViewportWheel = (e: React.WheelEvent<HTMLElement>) => {
    e.preventDefault();
    // Wheel zoom is a navigation gesture too: never let an active tool continue.
    cancelBufferedStroke();
    selectionDraftRef.current = [];
    warpDragRef.current = null;
    pendingTouchRef.current = null;
    if (touchDrawTimerRef.current) clearTimeout(touchDrawTimerRef.current);
    touchDrawTimerRef.current = null;
    canvasRectRef.current = null;
    const rect = e.currentTarget.getBoundingClientRect();
    const cursorX = e.clientX - rect.left - rect.width / 2;
    const cursorY = e.clientY - rect.top - rect.height / 2;
    const factor = Math.exp(-e.deltaY * 0.0015);
    setView((current) => {
      const scale = Math.min(8, Math.max(0.2, current.scale * factor));
      const ratio = scale / current.scale;
      return {
        scale,
        x: cursorX - (cursorX - current.x) * ratio,
        y: cursorY - (cursorY - current.y) * ratio,
      };
    });
  };

  const handleViewportPointerDownCapture = (e: React.PointerEvent<HTMLElement>) => {
    if ((e.target as HTMLElement | null)?.closest?.('[data-ruler-ui="true"], [data-brush-ui="true"]')) return;
    const isUvUiTarget = Boolean((e.target as HTMLElement | null)?.closest?.('[data-uv-edit-ui="true"]'));
    if (e.pointerType === 'touch') {
      touchPointsRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (touchPointsRef.current.size >= 2) {
        // A second finger always wins: cancel any pending/in-progress canvas action.
        touchGestureLockedRef.current = true;
        pendingTouchRef.current = null;
        if (touchDrawTimerRef.current) clearTimeout(touchDrawTimerRef.current);
        touchDrawTimerRef.current = null;
        cancelBufferedStroke();
        selectionDraftRef.current = [];
        warpDragRef.current = null;
        pickerDragRef.current = null;
        setPickerPreview(null);
        canvasRectRef.current = null;
        const points = [...touchPointsRef.current.values()].slice(0, 2);
        const centerX = (points[0].x + points[1].x) / 2;
        const centerY = (points[0].y + points[1].y) / 2;
        pinchRef.current = {
          distance: Math.max(1, Math.hypot(points[1].x - points[0].x, points[1].y - points[0].y)),
          scale: view.scale,
          centerX, centerY, lastCenterX: centerX, lastCenterY: centerY,
        };
        drawingRef.current.active = false;
        e.preventDefault();
        e.stopPropagation();
        e.currentTarget.setPointerCapture(e.pointerId);
        return;
      }
      if (editorMode === 'uv') {
        if (isUvUiTarget) return;
        e.preventDefault();
        e.stopPropagation();
        canvasRectRef.current = null;
        panRef.current = { active: true, pointerId: e.pointerId, lastX: e.clientX, lastY: e.clientY };
        e.currentTarget.setPointerCapture(e.pointerId);
        return;
      }
      if (navigationOnly) {
        e.preventDefault();
        e.stopPropagation();
        canvasRectRef.current = null;
        panRef.current = { active: true, pointerId: e.pointerId, lastX: e.clientX, lastY: e.clientY };
        e.currentTarget.setPointerCapture(e.pointerId);
        return;
      }
      if (isStrokeTool(activeTool)) {
        // Cancel any pending background encode immediately so rapid back-to-back
        // strokes never stall on PNG compression or React state commits.
        cancelPendingSave();
        // Refresh cached rect once per touch down; move events never trigger layout reflow.
        canvasRectRef.current = null;
        getPaintRect();
        touchGestureLockedRef.current = false;
        pendingTouchRef.current = {
          pointerId: e.pointerId,
          startClientX: e.clientX,
          startClientY: e.clientY,
          lastClientX: e.clientX,
          lastClientY: e.clientY,
          started: false,
          queued: [],
        };
        e.currentTarget.setPointerCapture(e.pointerId);
        e.preventDefault();
        e.stopPropagation();
        if (touchDrawTimerRef.current) clearTimeout(touchDrawTimerRef.current);
        touchDrawTimerRef.current = setTimeout(() => {
          touchDrawTimerRef.current = null;
          const pending = pendingTouchRef.current;
          if (!pending || pending.pointerId !== e.pointerId || pending.started ||
              touchGestureLockedRef.current || touchPointsRef.current.size !== 1) return;
          const canvas = paintCanvasRef.current;
          const layer = layers.find(item => item.id === selectedLayerId);
          if (!canvas || !canvasReadyRef.current || !layer?.visible) return;
          pending.started = true;
          const startPt = clientToCanvas(pending.startClientX, pending.startClientY);
          const snappedStart = beginBufferedStroke(startPt.x, startPt.y);
          let lx = snappedStart.x;
          let ly = snappedStart.y;
          for (let i = 0; i < pending.queued.length; i++) {
            const q = applyStrokeRulerSnap(pending.queued[i].x, pending.queued[i].y, false);
            stampSegment(lx, ly, q.x, q.y, false);
            lx = q.x;
            ly = q.y;
          }
          drawingRef.current.lastX = lx;
          drawingRef.current.lastY = ly;
          pendingTouchRef.current = null;
        }, 65);
        return;
      }
    }
    const shouldPan = navigationOnly || e.button === 1 || (e.button === 0 && spacePressedRef.current);
    if (!shouldPan) return;
    e.preventDefault();
    e.stopPropagation();
    canvasRectRef.current = null;
    panRef.current = { active: true, pointerId: e.pointerId, lastX: e.clientX, lastY: e.clientY };
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handleViewportPointerMove = (e: React.PointerEvent<HTMLElement>) => {
    if (e.pointerType === 'touch' && pendingTouchRef.current?.pointerId === e.pointerId) {
      const pending = pendingTouchRef.current;
      pending.lastClientX = e.clientX;
      pending.lastClientY = e.clientY;
      const moveDx = e.clientX - pending.startClientX;
      const moveDy = e.clientY - pending.startClientY;
      if (!pending.started && touchPointsRef.current.size === 1 && !touchGestureLockedRef.current) {
        if (moveDx * moveDx + moveDy * moveDy >= 9) {
          // Finger clearly moved into a stroke: start drawing IMMEDIATELY with zero delay!
          if (touchDrawTimerRef.current) clearTimeout(touchDrawTimerRef.current);
          touchDrawTimerRef.current = null;
          const canvas = paintCanvasRef.current;
          const layer = layers.find(item => item.id === selectedLayerId);
          if (canvas && canvasReadyRef.current && layer?.visible) {
            pending.started = true;
            const startPt = clientToCanvas(pending.startClientX, pending.startClientY);
            const snappedStart = beginBufferedStroke(startPt.x, startPt.y);
            let lx = snappedStart.x;
            let ly = snappedStart.y;
            for (let i = 0; i < pending.queued.length; i++) {
              const q = applyStrokeRulerSnap(pending.queued[i].x, pending.queued[i].y, false);
              stampSegment(lx, ly, q.x, q.y, false);
              lx = q.x;
              ly = q.y;
            }
            const coalesced = typeof e.nativeEvent.getCoalescedEvents === 'function'
              ? e.nativeEvent.getCoalescedEvents()
              : null;
            if (coalesced && coalesced.length > 0) {
              for (let i = 0; i < coalesced.length; i++) {
                const rawPt = clientToCanvas(coalesced[i].clientX, coalesced[i].clientY);
                const pt = applyStrokeRulerSnap(rawPt.x, rawPt.y, false);
                stampSegment(lx, ly, pt.x, pt.y, false);
                lx = pt.x;
                ly = pt.y;
              }
            } else {
              const rawPt = clientToCanvas(e.clientX, e.clientY);
              const pt = applyStrokeRulerSnap(rawPt.x, rawPt.y, false);
              stampSegment(lx, ly, pt.x, pt.y, false);
              lx = pt.x;
              ly = pt.y;
            }
            drawingRef.current.lastX = lx;
            drawingRef.current.lastY = ly;
          }
          pendingTouchRef.current = null;
        } else {
          pending.queued.push(clientToCanvas(e.clientX, e.clientY));
        }
      }
      e.preventDefault();
      e.stopPropagation();
      return;
    }
    if (e.pointerType === 'touch' && touchGestureLockedRef.current) {
      if (pinchRef.current && touchPointsRef.current.has(e.pointerId)) {
      touchPointsRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
      const points = [...touchPointsRef.current.values()].slice(0, 2);
      if (points.length === 2) {
        const distance = Math.max(1, Math.hypot(points[1].x - points[0].x, points[1].y - points[0].y));
        const centerX = (points[0].x + points[1].x) / 2;
        const centerY = (points[0].y + points[1].y) / 2;
        const rect = e.currentTarget.getBoundingClientRect();
        const anchorX = pinchRef.current.centerX - rect.left - rect.width / 2;
        const anchorY = pinchRef.current.centerY - rect.top - rect.height / 2;
        const deltaX = centerX - pinchRef.current.lastCenterX;
        const deltaY = centerY - pinchRef.current.lastCenterY;
        pinchRef.current.lastCenterX = centerX;
        pinchRef.current.lastCenterY = centerY;
        const scale = Math.min(8, Math.max(0.2, pinchRef.current.scale * distance / pinchRef.current.distance));
        canvasRectRef.current = null;
        setView((current) => {
          const ratio = scale / current.scale;
          return { scale, x: anchorX - (anchorX - current.x) * ratio + deltaX,
            y: anchorY - (anchorY - current.y) * ratio + deltaY };
        });
      }
      e.preventDefault();
      e.stopPropagation();
      return;
      }
      return;
    }
    if (e.pointerType === 'touch' && drawingRef.current.active) {
      const coalesced = typeof e.nativeEvent.getCoalescedEvents === 'function'
        ? e.nativeEvent.getCoalescedEvents()
        : null;
      if (coalesced && coalesced.length > 0) {
        let lx = drawingRef.current.lastX;
        let ly = drawingRef.current.lastY;
        for (let i = 0; i < coalesced.length; i++) {
          const rawPt = clientToCanvas(coalesced[i].clientX, coalesced[i].clientY);
          const pt = applyStrokeRulerSnap(rawPt.x, rawPt.y, false);
          stampSegment(lx, ly, pt.x, pt.y, false);
          lx = pt.x;
          ly = pt.y;
        }
        drawingRef.current.lastX = lx;
        drawingRef.current.lastY = ly;
      } else {
        const rawPt = clientToCanvas(e.clientX, e.clientY);
        const pt = applyStrokeRulerSnap(rawPt.x, rawPt.y, false);
        stampSegment(drawingRef.current.lastX, drawingRef.current.lastY, pt.x, pt.y, false);
        drawingRef.current.lastX = pt.x;
        drawingRef.current.lastY = pt.y;
      }
      e.preventDefault();
      e.stopPropagation();
      return;
    }
    if (e.pointerType === 'touch' && panRef.current.active && panRef.current.pointerId === e.pointerId) {
      const dx = e.clientX - panRef.current.lastX;
      const dy = e.clientY - panRef.current.lastY;
      panRef.current.lastX = e.clientX;
      panRef.current.lastY = e.clientY;
      canvasRectRef.current = null;
      setView((current) => ({ ...current, x: current.x + dx, y: current.y + dy }));
      e.preventDefault();
      return;
    }
    if (!panRef.current.active || panRef.current.pointerId !== e.pointerId) return;
    const dx = e.clientX - panRef.current.lastX;
    const dy = e.clientY - panRef.current.lastY;
    panRef.current.lastX = e.clientX;
    panRef.current.lastY = e.clientY;
    canvasRectRef.current = null;
    setView((current) => ({ ...current, x: current.x + dx, y: current.y + dy }));
  };

  const handleViewportPointerUp = (e: React.PointerEvent<HTMLElement>) => {
    if (e.pointerType === 'touch') {
      const pending = pendingTouchRef.current;
      if (pending?.pointerId === e.pointerId) {
        if (touchDrawTimerRef.current) clearTimeout(touchDrawTimerRef.current);
        touchDrawTimerRef.current = null;
        pendingTouchRef.current = null;
        // Preserve a deliberate tap or ultra-short flick that lifted before 65ms.
        if (!touchGestureLockedRef.current && touchPointsRef.current.size === 1) {
          const canvas = paintCanvasRef.current;
          const layer = layers.find(item => item.id === selectedLayerId);
          if (canvas && canvasReadyRef.current && layer?.visible) {
            const startPt = clientToCanvas(pending.startClientX, pending.startClientY);
            const snappedStart = beginBufferedStroke(startPt.x, startPt.y);
            let lx = snappedStart.x;
            let ly = snappedStart.y;
            for (let i = 0; i < pending.queued.length; i++) {
              const q = applyStrokeRulerSnap(pending.queued[i].x, pending.queued[i].y, false);
              stampSegment(lx, ly, q.x, q.y, false);
              lx = q.x;
              ly = q.y;
            }
            const rawEnd = clientToCanvas(e.clientX, e.clientY);
            const endPt = applyStrokeRulerSnap(rawEnd.x, rawEnd.y, false);
            if (Math.hypot(endPt.x - lx, endPt.y - ly) > 0.2) {
              stampSegment(lx, ly, endPt.x, endPt.y, false);
            }
            finishBufferedStroke();
          }
        }
      } else if (drawingRef.current.active && !touchGestureLockedRef.current) {
        finishBufferedStroke();
      }
      touchPointsRef.current.delete(e.pointerId);
      if (touchPointsRef.current.size < 2) pinchRef.current = null;
      if (touchPointsRef.current.size === 0) touchGestureLockedRef.current = false;
    }
    if (panRef.current.pointerId === e.pointerId) {
      panRef.current.active = false;
      panRef.current.pointerId = -1;
    }
  };

  const zoomBy = (factor: number) => {
    setView((current) => ({ ...current, scale: Math.min(8, Math.max(0.2, current.scale * factor)) }));
  };

  const resetView = () => setView({ scale: 1, x: 0, y: 0 });

  return (
    <>
      <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
        <div>
          <p className="text-sm font-semibold text-slate-100">UV Image Editor</p>
          <p className="text-xs text-slate-400 mt-0.5">Buka workspace UV layar penuh untuk mengedit texture.</p>
        </div>
        <button type="button" onClick={() => setEditorOpen(true)}
          className="min-h-[44px] px-4 rounded-xl bg-sky-500 hover:bg-sky-400 text-slate-950 text-xs font-bold flex items-center justify-center gap-2">
          <Maximize2 className="w-4 h-4" /> Buka UV Editor
        </button>
      </div>

      {editorOpen && (
        <div className="fixed inset-0 z-[100] w-screen h-[100dvh] bg-[#090b10] text-slate-100 flex flex-col overflow-hidden">
          <header className="h-14 sm:h-16 shrink-0 px-3 sm:px-5 border-b border-white/10 bg-[#11151d] flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${editorMode === 'uv' ? 'bg-amber-500/15 text-amber-300' : 'bg-sky-500/15 text-sky-300'}`}>
                {editorMode === 'uv' ? <LayoutGrid className="w-4 h-4" /> : <Grid className="w-4 h-4" />}
              </div>
              <div className="min-w-0 hidden sm:block">
                <p className="text-sm font-bold leading-tight">UV Image Editor</p>
                <p className="text-[10px] sm:text-xs text-slate-400 truncate">
                  {activeObject.name}
                  {editorMode === 'uv' && uvReady ? ` · ${uvIslandCount} island` : ''}
                </p>
              </div>
              <div className="flex items-center p-0.5 rounded-lg bg-white/5 border border-white/10 shrink-0" role="tablist" aria-label="Mode UV Editor">
                <button
                  type="button"
                  role="tab"
                  aria-selected={editorMode === 'paint'}
                  onClick={() => {
                    setEditorMode('paint');
                    setUvPopover(null);
                  }}
                  className={`h-8 px-2.5 sm:px-3 rounded-md text-xs font-semibold flex items-center gap-1.5 transition-colors ${
                    editorMode === 'paint'
                      ? 'bg-sky-500 text-slate-950'
                      : 'text-slate-300 hover:text-white'
                  }`}
                >
                  <Brush className="w-3.5 h-3.5" />
                  <span>Paint</span>
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={editorMode === 'uv'}
                  onClick={() => {
                    flushPendingLayerSave();
                    cancelBufferedStroke();
                    setToolSettingsOpen(false);
                    setRulerSettingsOpen(false);
                    setUvPopover(null);
                    setEditorMode('uv');
                  }}
                  className={`h-8 px-2.5 sm:px-3 rounded-md text-xs font-semibold flex items-center gap-1.5 transition-colors ${
                    editorMode === 'uv'
                      ? 'bg-amber-500 text-slate-950'
                      : 'text-slate-300 hover:text-white'
                  }`}
                >
                  <LayoutGrid className="w-3.5 h-3.5" />
                  <span>Edit UV</span>
                </button>
              </div>
            </div>
            <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => (editorMode === 'uv' ? onUndoMesh?.() : applyPaintHistory('undo'))}
                  disabled={editorMode === 'uv' ? !canUndoMesh : !historyState.canUndo}
                  title={editorMode === 'uv' ? 'Undo UV (Ctrl+Z)' : 'Undo Paint (Ctrl+Z)'}
                  aria-label={editorMode === 'uv' ? 'Undo UV' : 'Undo Paint'}
                  className="w-9 h-9 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 text-slate-200 flex items-center justify-center disabled:opacity-35 disabled:cursor-not-allowed"
                >
                  <Undo2 className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => (editorMode === 'uv' ? onRedoMesh?.() : applyPaintHistory('redo'))}
                  disabled={editorMode === 'uv' ? !canRedoMesh : !historyState.canRedo}
                  title={editorMode === 'uv' ? 'Redo UV (Ctrl+Y)' : 'Redo Paint (Ctrl+Y)'}
                  aria-label={editorMode === 'uv' ? 'Redo UV' : 'Redo Paint'}
                  className="w-9 h-9 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 text-slate-200 flex items-center justify-center disabled:opacity-35 disabled:cursor-not-allowed"
                >
                  <Redo2 className="w-4 h-4" />
                </button>
              </div>
              {editorMode === 'paint' && (
                <button type="button" onClick={() => onUpdatePaintSettings({ showUvOverlay: !paintSettings.showUvOverlay })}
                  title="Tampilkan UV wireframe" aria-pressed={paintSettings.showUvOverlay}
                  className={`h-9 px-2.5 rounded-lg border text-xs flex items-center gap-1.5 ${paintSettings.showUvOverlay ? 'bg-sky-500/15 border-sky-400/50 text-sky-200' : 'bg-white/5 border-white/10 text-slate-300'}`}>
                  <Grid className="w-4 h-4" /><span className="hidden sm:inline">UV Lines</span>
                </button>
              )}
              <button type="button" onClick={() => {
                  flushPendingLayerSave();
                  const activeBlock = selectedImageBlockId ? imageBlocks.find(b => b.id === selectedImageBlockId) : undefined;
                  if (activeBlock && !isBlockLinkedToActiveObject(activeBlock.id)) {
                    const a = document.createElement('a');
                    a.href = paintCanvasRef.current?.toDataURL('image/png') || activeBlock.dataUrl;
                    a.download = `${activeBlock.name.replace(/\s+/g, '_')}.png`;
                    a.click();
                    return;
                  }
                  onDownloadTexture();
                }} title="Download texture PNG"
                className="h-9 px-2.5 rounded-lg bg-white/5 border border-white/10 text-xs text-slate-200 flex items-center gap-1.5">
                <Download className="w-4 h-4 text-emerald-400" /><span className="hidden sm:inline">Export PNG</span>
              </button>
              <button type="button" onClick={() => {
                  flushPendingLayerSave();
                  skipNextActiveCanvasRenderRef.current = null;
                  setEditorOpen(false);
                }} aria-label="Tutup UV Editor"
                className="w-9 h-9 rounded-lg bg-white/5 hover:bg-red-500/20 border border-white/10 text-slate-300 flex items-center justify-center">
                <X className="w-4 h-4" />
              </button>
            </div>
          </header>

          {openTabs.length > 0 && (
            <div className="h-9 shrink-0 px-2 sm:px-3 bg-[#0d1118] border-b border-white/10 flex items-center gap-1 overflow-x-auto no-scrollbar">
              {openTabs.map(tab => {
                const isActive = tab.id === selectedImageBlockId;
                const block = imageBlocks.find(b => b.id === tab.id);
                const thumb = tab.layers[0]?.dataUrl || block?.dataUrl;
                const linked = isBlockLinkedToActiveObject(tab.id);
                return (
                  <div
                    key={tab.id}
                    className={`h-7 shrink-0 pl-2 pr-1 rounded-md border flex items-center gap-1.5 text-[11px] transition-colors ${
                      isActive
                        ? 'bg-[#1a2230] border-sky-400/60 text-slate-100 font-semibold'
                        : 'bg-white/[0.03] border-white/10 text-slate-400 hover:bg-white/[0.07] hover:text-slate-200'
                    }`}>
                    <button
                      type="button"
                      onClick={() => switchToTab(tab.id)}
                      className="flex items-center gap-1.5 min-w-0">
                      {thumb ? (
                        <img src={thumb} alt="" className="w-4 h-4 rounded-[3px] object-cover bg-black/40 border border-white/15 shrink-0" />
                      ) : (
                        <Grid className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                      )}
                      <span className="truncate max-w-[130px]">{block?.name || tab.name}</span>
                      {linked && (
                        <span
                          title="Terhubung ke objek aktif"
                          className="w-1.5 h-1.5 rounded-full bg-emerald-400 shrink-0"
                        />
                      )}
                    </button>
                    <button
                      type="button"
                      aria-label={`Tutup tab ${block?.name || tab.name}`}
                      onClick={(e) => {
                        e.stopPropagation();
                        closeTab(tab.id);
                      }}
                      className="w-5 h-5 rounded hover:bg-white/10 flex items-center justify-center text-slate-400 hover:text-slate-100 shrink-0">
                      <X className="w-3 h-3" />
                    </button>
                  </div>
                );
              })}
            </div>
          )}

          <main
            className={`flex-1 min-h-0 relative overflow-hidden ${navigationOnly || panRef.current.active ? 'cursor-grab' : 'cursor-crosshair'}`}
            onWheel={handleViewportWheel}
            onPointerDownCapture={handleViewportPointerDownCapture}
            onPointerMove={handleViewportPointerMove}
            onPointerUp={handleViewportPointerUp}
            onPointerCancel={handleViewportPointerUp}
            onAuxClick={(e) => e.preventDefault()}
            style={{ touchAction: 'none',
              backgroundColor: '#090b10',
            }}>
            <div className="absolute inset-0 flex items-center justify-center overflow-visible pointer-events-none">
              {(selectedLayer || editorMode === 'uv') ? <div
                ref={uvStageRef}
                className={`relative w-[min(100%,calc(100dvh-190px))] aspect-square rounded-sm shadow-[0_20px_100px_rgba(0,0,0,0.55)] ${editorMode === 'uv' ? 'overflow-visible bg-[#101622]' : 'overflow-hidden bg-transparent'} pointer-events-auto`}
                style={{ transform: `translate(${view.x}px, ${view.y}px) scale(${view.scale})`, transformOrigin: 'center center' }}>
                <canvas ref={layersBelowRef} width={1024} height={1024} className={`pointer-events-none absolute inset-0 z-0 w-full h-full ${editorMode === 'uv' && !selectedLayer ? 'opacity-0' : ''}`} />
                <canvas ref={paintCanvasRef} width={1024} height={1024}
                  style={{ opacity: selectedLayer ? (editorMode === 'uv' ? (selectedLayer.opacity ?? 1) * 0.85 : (selectedLayer.opacity ?? 1)) : 0, touchAction: 'none' }}
                  onPointerDown={editorMode === 'paint' ? handleCanvasPointerDown : undefined}
                  onPointerMove={editorMode === 'paint' ? handleCanvasPointerMove : undefined}
                  onPointerUp={editorMode === 'paint' ? handleCanvasPointerUp : undefined}
                  onPointerCancel={editorMode === 'paint' ? handleCanvasPointerUp : undefined}
                  className={`relative z-10 w-full h-full block ${editorMode === 'paint' ? 'cursor-crosshair' : 'pointer-events-none'}`} />
                <canvas ref={layersAboveRef} width={1024} height={1024} className={`pointer-events-none absolute inset-0 z-20 w-full h-full ${editorMode === 'uv' && !selectedLayer ? 'opacity-0' : ''}`} />
                <canvas ref={strokePreviewRef} width={1024} height={1024}
                  style={{ opacity: editorMode === 'paint' ? (selectedLayer?.opacity ?? 1) : 0 }}
                  className="pointer-events-none absolute inset-0 z-30 w-full h-full" />
                <canvas ref={shapePreviewRef} width={1024} height={1024} className={`pointer-events-none absolute inset-0 z-[35] w-full h-full ${editorMode === 'uv' ? 'opacity-0' : ''}`} />
                {editorMode === 'paint' && selection.length > 1 && <svg viewBox="0 0 1024 1024" className="pointer-events-none absolute inset-0 z-40 w-full h-full"><polygon points={selection.map(p=>p.x+','+p.y).join(' ')} fill="rgba(56,189,248,0.12)" stroke="#38bdf8" strokeWidth="3" strokeDasharray="10 7" /></svg>}
                {editorMode === 'uv' && (
                  <UvEditOverlay
                    mesh={activeObject.mesh}
                    seamEdgeKeys={uvSeamEdgeKeys}
                    selectMode={uvSelectMode}
                    selectedFaceIds={uvSelectedFaceIds}
                    selectedVertexKeys={uvSelectedVertexKeys}
                    onSelectFaces={setUvSelectedFaceIds}
                    onSelectVertices={setUvSelectedVertexKeys}
                    onCommitMesh={(nextMesh) => commitUvMesh(nextMesh)}
                    onAutoUnwrap={() => onAutoUnwrap({ strictSeamOnly: uvStrictSeamOnly })}
                    hasValidUvs={uvReady}
                    viewScale={view.scale}
                    clientToCanvas={clientToCanvas}
                  />
                )}
                {activeTool === 'line' && lineDraft && <div className="absolute left-3 bottom-16 z-[79] max-w-[min(75%,320px)] rounded-lg border border-sky-400/30 bg-[#11151d]/95 px-3 py-2 text-[11px] text-sky-100 shadow-xl pointer-events-none">{lineDraft.stage===1?'Line: ketuk titik kedua':lineDraft.stage===2?'Line: ketuk lalu seret titik ketiga untuk melengkungkan':'Line: ketuk titik keempat untuk konfirmasi'}</div>}
                {editorMode === 'paint' && activeTool === 'shape' && pendingShape && (() => {
                  const linear = isLinearShape(shapeType);
                  const left = Math.min(pendingShape.start.x, pendingShape.end.x);
                  const right = Math.max(pendingShape.start.x, pendingShape.end.x);
                  const top = Math.min(pendingShape.start.y, pendingShape.end.y);
                  const bottom = Math.max(pendingShape.start.y, pendingShape.end.y);
                  const w = Math.max(1, right - left);
                  const h = Math.max(1, bottom - top);
                  const cx = (left + right) / 2;
                  const cy = (top + bottom) / 2;
                  const beginDrag = (e: React.PointerEvent<SVGElement>, handleIndex: number) => {
                    e.preventDefault();
                    e.stopPropagation();
                    const pt = clientToCanvas(e.clientX, e.clientY);
                    shapeTransformDragRef.current = {
                      pointerId: e.pointerId,
                      handleIndex,
                      bounds: { x: left, y: top, width: w, height: h },
                      start: pendingShape.start,
                      end: pendingShape.end,
                      rotation: pendingShape.rotation,
                      startAngle: Math.atan2(pt.y - cy, pt.x - cx),
                      startPointer: pt,
                    };
                    e.currentTarget.setPointerCapture(e.pointerId);
                  };
                  if (linear) {
                    return (
                      <svg viewBox="0 0 1024 1024" className="absolute inset-0 z-[46] w-full h-full overflow-visible" style={{ touchAction: 'none' }}>
                        <line x1={pendingShape.start.x} y1={pendingShape.start.y} x2={pendingShape.end.x} y2={pendingShape.end.y} stroke="transparent" strokeWidth="28" pointerEvents="stroke" style={{ touchAction: 'none', cursor: 'move' }} onPointerDown={e => beginDrag(e, -1)} onPointerMove={handleCanvasPointerMove as any} onPointerUp={handleCanvasPointerUp as any} onPointerCancel={handleCanvasPointerUp as any} />
                        <line x1={pendingShape.start.x} y1={pendingShape.start.y} x2={pendingShape.end.x} y2={pendingShape.end.y} stroke="#38bdf8" strokeWidth="2" strokeDasharray="7 5" pointerEvents="none" />
                        <circle cx={pendingShape.start.x} cy={pendingShape.start.y} r="11" fill="#fff" stroke="#0ea5e9" strokeWidth="3" pointerEvents="all" style={{ touchAction: 'none', cursor: 'grab' }} onPointerDown={e => beginDrag(e, 10)} onPointerMove={handleCanvasPointerMove as any} onPointerUp={handleCanvasPointerUp as any} onPointerCancel={handleCanvasPointerUp as any} />
                        <circle cx={pendingShape.end.x} cy={pendingShape.end.y} r="11" fill="#f59e0b" stroke="#fff" strokeWidth="3" pointerEvents="all" style={{ touchAction: 'none', cursor: 'grab' }} onPointerDown={e => beginDrag(e, 11)} onPointerMove={handleCanvasPointerMove as any} onPointerUp={handleCanvasPointerUp as any} onPointerCancel={handleCanvasPointerUp as any} />
                      </svg>
                    );
                  }
                  const pts = [[left, top], [cx, top], [right, top], [left, cy], [right, cy], [left, bottom], [cx, bottom], [right, bottom]];
                  const cursors = ['nwse-resize', 'ns-resize', 'nesw-resize', 'ew-resize', 'ew-resize', 'nesw-resize', 'ns-resize', 'nwse-resize'];
                  return (
                    <svg viewBox="0 0 1024 1024" className="absolute inset-0 z-[46] w-full h-full overflow-visible" style={{ touchAction: 'none' }}>
                      <g transform={`rotate(${pendingShape.rotation} ${cx} ${cy})`}>
                        <rect x={left} y={top} width={w} height={h} fill="rgba(56,189,248,0.03)" stroke="#38bdf8" strokeWidth="2.5" strokeDasharray="8 5" pointerEvents="all" style={{ touchAction: 'none', cursor: 'move' }} onPointerDown={e => beginDrag(e, -1)} onPointerMove={handleCanvasPointerMove as any} onPointerUp={handleCanvasPointerUp as any} onPointerCancel={handleCanvasPointerUp as any} />
                        <line x1={cx} y1={top} x2={cx} y2={top - 42} stroke="#38bdf8" strokeWidth="2.5" pointerEvents="none" />
                        <circle cx={cx} cy={top - 52} r="12" fill="#f59e0b" stroke="#fff" strokeWidth="3" pointerEvents="all" style={{ touchAction: 'none', cursor: 'grab' }} onPointerDown={e => beginDrag(e, 8)} onPointerMove={handleCanvasPointerMove as any} onPointerUp={handleCanvasPointerUp as any} onPointerCancel={handleCanvasPointerUp as any} />
                        {pts.map(([x, y], index) => (
                          <rect key={index} x={x - 9} y={y - 9} width="18" height="18" rx="3" fill="#fff" stroke="#0ea5e9" strokeWidth="2.5" style={{ touchAction: 'none', cursor: cursors[index] }} pointerEvents="all" onPointerDown={e => beginDrag(e, index)} onPointerMove={handleCanvasPointerMove as any} onPointerUp={handleCanvasPointerUp as any} onPointerCancel={handleCanvasPointerUp as any} />
                        ))}
                      </g>
                    </svg>
                  );
                })()}
                {activeTool === 'select' && showTransformControls && layerTransformBounds && <svg viewBox="0 0 1024 1024" className="absolute inset-0 z-[45] w-full h-full overflow-visible" style={{touchAction:'none'}}>
                  <rect x={layerTransformBounds.x} y={layerTransformBounds.y} width={layerTransformBounds.width} height={layerTransformBounds.height} fill="rgba(56,189,248,0.025)" stroke="#38bdf8" strokeWidth="2.5" pointerEvents="none" />
                  <line x1={layerTransformBounds.x+layerTransformBounds.width/2} y1={layerTransformBounds.y} x2={layerTransformBounds.x+layerTransformBounds.width/2} y2={layerTransformBounds.y-42} stroke="#38bdf8" strokeWidth="2.5" pointerEvents="none" />
                  <circle cx={layerTransformBounds.x+layerTransformBounds.width/2} cy={layerTransformBounds.y-52} r="13" fill="#f59e0b" stroke="#fff" strokeWidth="3" style={{cursor:'grab',touchAction:'none'}} pointerEvents="all" onPointerDown={e=>beginLayerTransform(e,'rotate',8)} onPointerMove={updateLayerTransform} onPointerUp={finishLayerTransform} onPointerCancel={finishLayerTransform}/>
                  {[
                    [layerTransformBounds.x, layerTransformBounds.y],
                    [layerTransformBounds.x + layerTransformBounds.width / 2, layerTransformBounds.y],
                    [layerTransformBounds.x + layerTransformBounds.width, layerTransformBounds.y],
                    [layerTransformBounds.x, layerTransformBounds.y + layerTransformBounds.height / 2],
                    [layerTransformBounds.x + layerTransformBounds.width, layerTransformBounds.y + layerTransformBounds.height / 2],
                    [layerTransformBounds.x, layerTransformBounds.y + layerTransformBounds.height],
                    [layerTransformBounds.x + layerTransformBounds.width / 2, layerTransformBounds.y + layerTransformBounds.height],
                    [layerTransformBounds.x + layerTransformBounds.width, layerTransformBounds.y + layerTransformBounds.height],
                  ].map(([x,y], index) => <rect key={index} x={x - 10} y={y - 10} width="20" height="20" rx="2" fill="#fff" stroke="#0ea5e9" strokeWidth="2.5" style={{cursor:[0,2,5,7].includes(index)?'nwse-resize':'nesw-resize',touchAction:'none',pointerEvents:'auto'}} pointerEvents="all" onPointerDown={e=>beginLayerTransform(e,[0,2,5,7].includes(index)?'scale':'resize',index)} onPointerMove={updateLayerTransform} onPointerUp={finishLayerTransform} onPointerCancel={finishLayerTransform} />)}
                </svg>}
                {activeTool === 'warp' && <canvas ref={warpPreviewRef} width={1024} height={1024} className="pointer-events-none absolute inset-0 z-50 w-full h-full" />}
                {activeTool === 'warp' && <svg viewBox="0 0 1024 1024" className="pointer-events-none absolute inset-0 z-50 w-full h-full">{Array.from({length:5},(_,y)=><polyline key={'h'+y} points={warpPoints.slice(y*5,y*5+5).map(p=>p.x+','+p.y).join(' ')} fill="none" stroke="#38bdf8" strokeWidth="3"/>)}{Array.from({length:5},(_,x)=><polyline key={'v'+x} points={Array.from({length:5},(_,y)=>warpPoints[y*5+x]).map(p=>p.x+','+p.y).join(' ')} fill="none" stroke="#38bdf8" strokeWidth="3"/>)}{warpPoints.map((p,i)=><circle key={i} cx={p.x} cy={p.y} r="13" fill="#f59e0b" stroke="#fff" strokeWidth="3"/>)}</svg>}
                {editorMode === 'paint' && rulersVisible && rulers.some(r => r.enabled) && (() => {
                  const orderedRulers = [
                    ...rulers.filter(r => r.enabled && r.id !== activeRulerId),
                    ...rulers.filter(r => r.enabled && r.id === activeRulerId),
                  ];
                  const rulerHandlers = {
                    onPointerMove: moveRulerDrag,
                    onPointerUp: endRulerDrag,
                    onPointerCancel: endRulerDrag,
                  };
                  return (
                    <svg
                      viewBox="0 0 1024 1024"
                      data-ruler-ui="true"
                      style={{ touchAction: 'none' }}
                      className="pointer-events-none absolute inset-0 z-[47] w-full h-full overflow-visible"
                    >
                      <defs>
                        <filter id="rulerGlow" x="-20%" y="-20%" width="140%" height="140%">
                          <feDropShadow dx="0" dy="0" stdDeviation="2.5" floodColor="#f59e0b" floodOpacity="0.6" />
                        </filter>
                        <filter id="rulerGlowCyan" x="-20%" y="-20%" width="140%" height="140%">
                          <feDropShadow dx="0" dy="0" stdDeviation="2.5" floodColor="#38bdf8" floodOpacity="0.55" />
                        </filter>
                      </defs>
                      {orderedRulers.map(r => {
                        const isSelected = r.id === activeRulerId;
                        const accent = r.snap ? '#f59e0b' : '#38bdf8';
                        const glowFilter = r.snap ? 'url(#rulerGlow)' : 'url(#rulerGlowCyan)';
                        const bodyFill = isSelected ? 'rgba(15, 23, 42, 0.56)' : 'rgba(15, 23, 42, 0.34)';
                        const blockedTint = isSelected ? 'rgba(15, 23, 42, 0.22)' : 'rgba(15, 23, 42, 0.12)';
                        const hw = Math.max(12, r.width * 0.5);
                        const hh = Math.max(12, r.height * 0.5);
                        const bandH = 74;
                        const rotHandleOffset = r.shape === 'straight' ? (r.flipSide ? -(bandH + 46) : bandH + 46) : -(hh + 52);
                        const rotStemStart = r.shape === 'straight' ? (r.flipSide ? -bandH : bandH) : -hh;
                        const edgeStrokeW = isSelected ? 3.2 : 2.2;
                        const canEdit = isSelected && !r.locked;
                        const canSelectMove = !r.locked;
                        const effectiveOpacity = isSelected ? r.opacity : Math.max(0.28, r.opacity * 0.68);

                        const straightTicks: React.ReactNode[] = [];
                        if (r.shape === 'straight') {
                          const step = 20;
                          const count = Math.floor(hw / step);
                          const dir = r.flipSide ? -1 : 1;
                          for (let i = -count; i <= count; i++) {
                            const tx = i * step;
                            const isMajor = i % 5 === 0;
                            const isMid = i % 2 === 0;
                            const len = isMajor ? 22 : isMid ? 14 : 9;
                            straightTicks.push(
                              <line key={i} x1={tx} y1={0} x2={tx} y2={dir * len} stroke={isMajor ? 'rgba(248,250,252,0.85)' : 'rgba(203,213,225,0.55)'} strokeWidth={isMajor ? 2 : 1.2} />
                            );
                          }
                        }

                        const curvePath = r.shape === 'frenchCurve' ? getFrenchCurveSvgPath(r.width, r.height, r.curveVariant) : '';
                        const curvePts = r.shape === 'frenchCurve' ? sampleFrenchCurvePoints(r.width, r.height, r.curveVariant, 48) : [];
                        const curveRibbonPath = r.shape === 'frenchCurve' && curvePts.length > 1
                          ? (() => {
                              const first = curvePts[0];
                              const last = curvePts[curvePts.length - 1];
                              const off = r.flipSide ? -56 : 56;
                              const fwd = curvePts.map(p => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' L ');
                              const rev = [...curvePts].reverse().map(p => `${p.x.toFixed(1)},${(p.y + off).toFixed(1)}`).join(' L ');
                              return `M -2048 ${first.y} L ${fwd} L 2048 ${last.y} L 2048 ${last.y + off} L ${rev} L -2048 ${first.y + off} Z`;
                            })()
                          : '';
                        const curveFullEdge = r.shape === 'frenchCurve' && curvePts.length > 1
                          ? `M -2048 ${curvePts[0].y} L ${curvePts.map(p => `${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(' L ')} L 2048 ${curvePts[curvePts.length - 1].y}`
                          : '';
                        const curveMidPt = curvePts.length ? curvePts[Math.floor(curvePts.length / 2)] : { x: 0, y: 0 };

                        const triVerts = r.shape === 'triangle' ? getTriangleVertices(r.width, r.height) : null;
                        const rectPath = r.shape === 'rect' ? getRoundedRectSvgPath(r.width, r.height, r.cornerRadius) : '';

                        return (
                          <g
                            key={r.id}
                            transform={`translate(${r.cx} ${r.cy}) rotate(${r.rotation})`}
                            style={{ opacity: effectiveOpacity }}
                          >
                            {r.shape === 'straight' && (
                              <>
                                <rect
                                  x={-hw}
                                  y={r.flipSide ? -bandH : 0}
                                  width={hw * 2}
                                  height={bandH}
                                  rx="8"
                                  fill={bodyFill}
                                  stroke={isSelected ? 'rgba(226,232,240,0.45)' : 'rgba(226,232,240,0.2)'}
                                  strokeWidth="1.5"
                                  pointerEvents={canSelectMove ? 'all' : 'none'}
                                  style={{ cursor: canSelectMove ? 'move' : 'default', touchAction: 'none' }}
                                  onPointerDown={e => beginRulerDrag(e, r.id, 'move')}
                                  {...rulerHandlers}
                                />
                                <line x1={-2048} y1={0} x2={2048} y2={0} stroke={accent} strokeWidth="1.5" strokeDasharray="10 7" opacity="0.55" pointerEvents="none" />
                                <line x1={-hw} y1={0} x2={hw} y2={0} stroke={accent} strokeWidth={edgeStrokeW} filter={glowFilter} pointerEvents="none" />
                                <line
                                  x1={-hw + 12}
                                  y1={r.flipSide ? -bandH + 10 : bandH - 10}
                                  x2={hw - 12}
                                  y2={r.flipSide ? -bandH + 10 : bandH - 10}
                                  stroke="rgba(148,163,184,0.35)"
                                  strokeWidth="1.5"
                                  strokeDasharray="6 6"
                                  pointerEvents="none"
                                />
                                <g pointerEvents="none">{straightTicks}</g>
                                <g transform={`translate(0 ${r.flipSide ? -bandH * 0.56 : bandH * 0.56})`} pointerEvents="none">
                                  <rect x="-42" y="-12" width="84" height="24" rx="12" fill="rgba(15,23,42,0.88)" stroke={accent} strokeWidth="1.2" />
                                  <text x="0" y="4" textAnchor="middle" fill="#f8fafc" fontSize="11" fontWeight="700" fontFamily="monospace">
                                    {r.name.replace('Ruler ', '#')} · {Math.round(r.rotation)}°
                                  </text>
                                </g>
                                {canEdit && (
                                  <>
                                    <rect
                                      x={-hw - 11}
                                      y={(r.flipSide ? -bandH * 0.5 : bandH * 0.5) - 11}
                                      width="22"
                                      height="22"
                                      rx="6"
                                      fill="#ffffff"
                                      stroke={accent}
                                      strokeWidth="2.5"
                                      pointerEvents="all"
                                      style={{ cursor: 'ew-resize', touchAction: 'none' }}
                                      onPointerDown={e => beginRulerDrag(e, r.id, 'resize-left')}
                                      {...rulerHandlers}
                                    />
                                    <rect
                                      x={hw - 11}
                                      y={(r.flipSide ? -bandH * 0.5 : bandH * 0.5) - 11}
                                      width="22"
                                      height="22"
                                      rx="6"
                                      fill="#ffffff"
                                      stroke={accent}
                                      strokeWidth="2.5"
                                      pointerEvents="all"
                                      style={{ cursor: 'ew-resize', touchAction: 'none' }}
                                      onPointerDown={e => beginRulerDrag(e, r.id, 'resize-right')}
                                      {...rulerHandlers}
                                    />
                                  </>
                                )}
                              </>
                            )}

                            {r.shape === 'ellipse' && (
                              <>
                                {!r.flipSide && (
                                  <path
                                    d={`M -2048 -2048 H 2048 V 2048 H -2048 Z M ${hw} 0 A ${hw} ${hh} 0 1 0 ${-hw} 0 A ${hw} ${hh} 0 1 0 ${hw} 0 Z`}
                                    fillRule="evenodd"
                                    fill={blockedTint}
                                    pointerEvents="none"
                                  />
                                )}
                                {r.flipSide && <ellipse cx={0} cy={0} rx={hw} ry={hh} fill={bodyFill} pointerEvents="none" />}
                                <ellipse
                                  cx={0}
                                  cy={0}
                                  rx={hw}
                                  ry={hh}
                                  fill="none"
                                  stroke="transparent"
                                  strokeWidth="26"
                                  pointerEvents={canSelectMove ? 'stroke' : 'none'}
                                  style={{ cursor: canSelectMove ? 'move' : 'default', touchAction: 'none' }}
                                  onPointerDown={e => beginRulerDrag(e, r.id, 'move')}
                                  {...rulerHandlers}
                                />
                                <ellipse cx={0} cy={0} rx={hw} ry={hh} fill="none" stroke={accent} strokeWidth={edgeStrokeW} filter={glowFilter} pointerEvents="none" />
                                <g pointerEvents="none" opacity="0.7">
                                  <line x1={-16} y1={0} x2={16} y2={0} stroke={accent} strokeWidth="1.5" />
                                  <line x1={0} y1={-16} x2={0} y2={16} stroke={accent} strokeWidth="1.5" />
                                  {Array.from({ length: 24 }, (_, idx) => {
                                    const ang = (idx * 15 * Math.PI) / 180;
                                    const isMaj = idx % 3 === 0;
                                    const k1 = isMaj ? 0.91 : 0.95;
                                    return (
                                      <line
                                        key={idx}
                                        x1={Math.cos(ang) * hw * k1}
                                        y1={Math.sin(ang) * hh * k1}
                                        x2={Math.cos(ang) * hw}
                                        y2={Math.sin(ang) * hh}
                                        stroke={isMaj ? '#f8fafc' : '#cbd5e1'}
                                        strokeWidth={isMaj ? 2 : 1.1}
                                      />
                                    );
                                  })}
                                </g>
                                {canEdit && (
                                  <>
                                    <circle cx={0} cy={0} r="13" fill="rgba(15,23,42,0.8)" stroke={accent} strokeWidth="2.5" pointerEvents="all" style={{ cursor: 'move', touchAction: 'none' }} onPointerDown={e => beginRulerDrag(e, r.id, 'move')} {...rulerHandlers} />
                                    <rect x={hw - 10} y={-10} width="20" height="20" rx="5" fill="#fff" stroke={accent} strokeWidth="2.5" pointerEvents="all" style={{ cursor: 'ew-resize', touchAction: 'none' }} onPointerDown={e => beginRulerDrag(e, r.id, 'resize-w')} {...rulerHandlers} />
                                    <rect x={-hw - 10} y={-10} width="20" height="20" rx="5" fill="#fff" stroke={accent} strokeWidth="2.5" pointerEvents="all" style={{ cursor: 'ew-resize', touchAction: 'none' }} onPointerDown={e => beginRulerDrag(e, r.id, 'resize-w')} {...rulerHandlers} />
                                    <rect x={-10} y={hh - 10} width="20" height="20" rx="5" fill="#fff" stroke={accent} strokeWidth="2.5" pointerEvents="all" style={{ cursor: 'ns-resize', touchAction: 'none' }} onPointerDown={e => beginRulerDrag(e, r.id, 'resize-h')} {...rulerHandlers} />
                                    <rect x={hw - 9} y={hh - 9} width="18" height="18" rx="4" fill="#fff" stroke="#0ea5e9" strokeWidth="2.5" pointerEvents="all" style={{ cursor: 'nwse-resize', touchAction: 'none' }} onPointerDown={e => beginRulerDrag(e, r.id, 'resize-both')} {...rulerHandlers} />
                                  </>
                                )}
                              </>
                            )}

                            {r.shape === 'rect' && (
                              <>
                                {!r.flipSide && (
                                  <path
                                    d={`M -2048 -2048 H 2048 V 2048 H -2048 Z ${rectPath}`}
                                    fillRule="evenodd"
                                    fill={blockedTint}
                                    pointerEvents="none"
                                  />
                                )}
                                {r.flipSide && <path d={rectPath} fill={bodyFill} pointerEvents="none" />}
                                <path
                                  d={rectPath}
                                  fill="none"
                                  stroke="transparent"
                                  strokeWidth="26"
                                  pointerEvents={canSelectMove ? 'stroke' : 'none'}
                                  style={{ cursor: canSelectMove ? 'move' : 'default', touchAction: 'none' }}
                                  onPointerDown={e => beginRulerDrag(e, r.id, 'move')}
                                  {...rulerHandlers}
                                />
                                <path d={rectPath} fill="none" stroke={accent} strokeWidth={edgeStrokeW} filter={glowFilter} pointerEvents="none" />
                                <g pointerEvents="none" opacity="0.65">
                                  <line x1={-14} y1={0} x2={14} y2={0} stroke={accent} strokeWidth="1.4" />
                                  <line x1={0} y1={-14} x2={0} y2={14} stroke={accent} strokeWidth="1.4" />
                                </g>
                                {canEdit && (
                                  <>
                                    <circle cx={0} cy={0} r="13" fill="rgba(15,23,42,0.8)" stroke={accent} strokeWidth="2.5" pointerEvents="all" style={{ cursor: 'move', touchAction: 'none' }} onPointerDown={e => beginRulerDrag(e, r.id, 'move')} {...rulerHandlers} />
                                    <rect x={hw - 10} y={-10} width="20" height="20" rx="5" fill="#fff" stroke={accent} strokeWidth="2.5" pointerEvents="all" style={{ cursor: 'ew-resize', touchAction: 'none' }} onPointerDown={e => beginRulerDrag(e, r.id, 'resize-w')} {...rulerHandlers} />
                                    <rect x={-10} y={hh - 10} width="20" height="20" rx="5" fill="#fff" stroke={accent} strokeWidth="2.5" pointerEvents="all" style={{ cursor: 'ns-resize', touchAction: 'none' }} onPointerDown={e => beginRulerDrag(e, r.id, 'resize-h')} {...rulerHandlers} />
                                    <rect x={hw - 9} y={hh - 9} width="18" height="18" rx="4" fill="#fff" stroke="#0ea5e9" strokeWidth="2.5" pointerEvents="all" style={{ cursor: 'nwse-resize', touchAction: 'none' }} onPointerDown={e => beginRulerDrag(e, r.id, 'resize-both')} {...rulerHandlers} />
                                    <rect x={-hw - 9} y={-hh - 9} width="18" height="18" rx="4" fill="#fff" stroke="#0ea5e9" strokeWidth="2.5" pointerEvents="all" style={{ cursor: 'nwse-resize', touchAction: 'none' }} onPointerDown={e => beginRulerDrag(e, r.id, 'resize-both')} {...rulerHandlers} />
                                  </>
                                )}
                              </>
                            )}

                            {r.shape === 'triangle' && triVerts && (() => {
                              const triPath = `M ${triVerts[0].x} ${triVerts[0].y} L ${triVerts[1].x} ${triVerts[1].y} L ${triVerts[2].x} ${triVerts[2].y} Z`;
                              return (
                                <>
                                  {!r.flipSide && (
                                    <path
                                      d={`M -2048 -2048 H 2048 V 2048 H -2048 Z ${triPath}`}
                                      fillRule="evenodd"
                                      fill={blockedTint}
                                      pointerEvents="none"
                                    />
                                  )}
                                  {r.flipSide && <path d={triPath} fill={bodyFill} pointerEvents="none" />}
                                  <path
                                    d={triPath}
                                    fill="none"
                                    stroke="transparent"
                                    strokeWidth="26"
                                    pointerEvents={canSelectMove ? 'stroke' : 'none'}
                                    style={{ cursor: canSelectMove ? 'move' : 'default', touchAction: 'none' }}
                                    onPointerDown={e => beginRulerDrag(e, r.id, 'move')}
                                    {...rulerHandlers}
                                  />
                                  <path d={triPath} fill="none" stroke={accent} strokeWidth={edgeStrokeW} strokeLinejoin="round" filter={glowFilter} pointerEvents="none" />
                                  {canEdit && (
                                    <>
                                      <circle cx={0} cy={hh * 0.25} r="13" fill="rgba(15,23,42,0.8)" stroke={accent} strokeWidth="2.5" pointerEvents="all" style={{ cursor: 'move', touchAction: 'none' }} onPointerDown={e => beginRulerDrag(e, r.id, 'move')} {...rulerHandlers} />
                                      <rect x={hw - 10} y={hh - 10} width="20" height="20" rx="5" fill="#fff" stroke={accent} strokeWidth="2.5" pointerEvents="all" style={{ cursor: 'nwse-resize', touchAction: 'none' }} onPointerDown={e => beginRulerDrag(e, r.id, 'resize-both')} {...rulerHandlers} />
                                      <rect x={-hw - 10} y={hh - 10} width="20" height="20" rx="5" fill="#fff" stroke={accent} strokeWidth="2.5" pointerEvents="all" style={{ cursor: 'nesw-resize', touchAction: 'none' }} onPointerDown={e => beginRulerDrag(e, r.id, 'resize-both')} {...rulerHandlers} />
                                      <rect x={-10} y={-hh - 10} width="20" height="20" rx="5" fill="#fff" stroke={accent} strokeWidth="2.5" pointerEvents="all" style={{ cursor: 'ns-resize', touchAction: 'none' }} onPointerDown={e => beginRulerDrag(e, r.id, 'resize-h')} {...rulerHandlers} />
                                    </>
                                  )}
                                </>
                              );
                            })()}

                            {r.shape === 'frenchCurve' && (
                              <>
                                <path
                                  d={curveRibbonPath}
                                  fill={bodyFill}
                                  stroke="rgba(226,232,240,0.3)"
                                  strokeWidth="1.2"
                                  pointerEvents={canSelectMove ? 'all' : 'none'}
                                  style={{ cursor: canSelectMove ? 'move' : 'default', touchAction: 'none' }}
                                  onPointerDown={e => beginRulerDrag(e, r.id, 'move')}
                                  {...rulerHandlers}
                                />
                                <path d={curveFullEdge} fill="none" stroke={accent} strokeWidth="1.5" strokeDasharray="10 7" opacity="0.55" pointerEvents="none" />
                                <path d={curvePath} fill="none" stroke={accent} strokeWidth={edgeStrokeW} strokeLinecap="round" filter={glowFilter} pointerEvents="none" />
                                {canEdit && (
                                  <>
                                    <circle
                                      cx={curveMidPt.x}
                                      cy={curveMidPt.y + (r.flipSide ? -32 : 32)}
                                      r="13"
                                      fill="rgba(15,23,42,0.88)"
                                      stroke={accent}
                                      strokeWidth="2.5"
                                      pointerEvents="all"
                                      style={{ cursor: 'move', touchAction: 'none' }}
                                      onPointerDown={e => beginRulerDrag(e, r.id, 'move')}
                                      {...rulerHandlers}
                                    />
                                    <rect x={hw - 10} y={-10} width="20" height="20" rx="5" fill="#fff" stroke={accent} strokeWidth="2.5" pointerEvents="all" style={{ cursor: 'ew-resize', touchAction: 'none' }} onPointerDown={e => beginRulerDrag(e, r.id, 'resize-w')} {...rulerHandlers} />
                                    <rect x={-hw - 10} y={-10} width="20" height="20" rx="5" fill="#fff" stroke={accent} strokeWidth="2.5" pointerEvents="all" style={{ cursor: 'ew-resize', touchAction: 'none' }} onPointerDown={e => beginRulerDrag(e, r.id, 'resize-w')} {...rulerHandlers} />
                                    <rect x={-10} y={hh - 10} width="20" height="20" rx="5" fill="#fff" stroke={accent} strokeWidth="2.5" pointerEvents="all" style={{ cursor: 'ns-resize', touchAction: 'none' }} onPointerDown={e => beginRulerDrag(e, r.id, 'resize-h')} {...rulerHandlers} />
                                  </>
                                )}
                              </>
                            )}

                            {canEdit && (
                              <>
                                <line x1={0} y1={rotStemStart} x2={0} y2={rotHandleOffset} stroke={accent} strokeWidth="2" strokeDasharray="4 3" pointerEvents="none" />
                                <circle
                                  cx={0}
                                  cy={rotHandleOffset}
                                  r="14"
                                  fill="#f59e0b"
                                  stroke="#ffffff"
                                  strokeWidth="3"
                                  pointerEvents="all"
                                  style={{ cursor: 'grab', touchAction: 'none' }}
                                  onPointerDown={e => beginRulerDrag(e, r.id, 'rotate')}
                                  {...rulerHandlers}
                                />
                              </>
                            )}
                          </g>
                        );
                      })}
                    </svg>
                  );
                })()}
                <canvas ref={uvOverlayRef} width={1024} height={1024}
                  className={`pointer-events-none absolute inset-0 z-[60] w-full h-full ${editorMode === 'uv' ? 'hidden' : ''}`} />
                {editorMode === 'paint' && !uvReady && <div className="absolute inset-0 pointer-events-none flex items-center justify-center">
                  <span className="px-3 py-2 rounded-lg bg-black/60 border border-white/10 text-xs text-slate-300">UV belum tersedia — gunakan Auto Unwrap</span>
                </div>}
              </div> : <div className="pointer-events-auto flex flex-col items-center justify-center gap-3 px-6 text-center">
                <ImagePlus className="w-10 h-10 text-slate-500" />
                <p className="text-sm font-semibold text-slate-200">No image in this UV workspace</p>
                <p className="text-xs text-slate-500 max-w-xs">Create an image data block or select an existing Image Texture block to start painting.</p>
                <button type="button" onClick={() => createNewImageDatablock()}
                  className="min-h-11 px-4 rounded-xl bg-sky-500 text-slate-950 text-xs font-bold">Add Image to Data Block</button>
              </div>}
            </div>
            {editorMode === 'paint' && activeTool === 'shape' && pendingShape && (() => {
              const w = Math.round(Math.abs(pendingShape.end.x - pendingShape.start.x));
              const h = Math.round(Math.abs(pendingShape.end.y - pendingShape.start.y));
              const rot = Math.round(pendingShape.rotation);
              const len = Math.round(Math.hypot(pendingShape.end.x - pendingShape.start.x, pendingShape.end.y - pendingShape.start.y));
              const canConfirm = shapeFill || shapeStroke;
              return (
                <div className="absolute bottom-4 right-4 z-[80] flex items-center gap-2">
                  <div className="hidden sm:flex items-center gap-2 px-2.5 h-9 rounded-lg border border-white/10 bg-[#11151d]/95 text-[11px] font-mono text-slate-200 shadow-xl">
                    <span>{isLinearShape(shapeType) ? `${len}px` : `${w} × ${h}`}</span>
                    {!isLinearShape(shapeType) && rot !== 0 && (
                      <button
                        type="button"
                        onClick={() => setPendingShape(curr => curr ? { ...curr, rotation: 0 } : null)}
                        className="text-amber-300 hover:text-amber-200"
                        title="Reset rotasi"
                      >
                        {rot}°
                      </button>
                    )}
                  </div>
                  <button type="button" onClick={() => { setPendingShape(null); clearShapePreview(); }} className="h-11 w-11 rounded-full border border-white/15 bg-[#202733] hover:bg-[#2a3342] text-slate-200 shadow-xl flex items-center justify-center" aria-label="Batalkan shape" title="Batalkan (Esc)"><X className="w-5 h-5"/></button>
                  <button type="button" disabled={!canConfirm} onClick={() => { const draft=pendingShape; commitShape(draft.start,draft.end,draft.rotation); setPendingShape(null); clearShapePreview(); }} className="h-12 w-12 rounded-full bg-emerald-500 hover:bg-emerald-400 disabled:opacity-40 text-white shadow-xl flex items-center justify-center border-2 border-white/80" aria-label="Konfirmasi shape" title="Konfirmasi (Enter)"><Check className="w-6 h-6" strokeWidth={3}/></button>
                </div>
              );
            })()}
            {selectedLayer && <div className="absolute left-3 top-3 sm:left-5 sm:top-5 px-2.5 py-1.5 rounded-lg bg-[#11151d]/90 border border-white/10 text-[10px] text-slate-400 pointer-events-none">1024 × 1024 · Texture Canvas</div>}
            <div className="absolute right-3 top-3 sm:right-5 sm:top-5 flex items-center gap-1.5 rounded-lg bg-[#11151d]/95 border border-white/10 p-1.5 shadow-xl">
              <button type="button" onClick={() => zoomBy(0.8)} title="Zoom out" className="w-8 h-8 rounded-md hover:bg-white/10 flex items-center justify-center"><ZoomOut className="w-4 h-4" /></button>
              <button type="button" onClick={resetView} title="Reset view" className="min-w-14 h-8 px-2 rounded-md hover:bg-white/10 text-[11px] font-mono">{Math.round(view.scale * 100)}%</button>
              <button type="button" onClick={() => zoomBy(1.25)} title="Zoom in" className="w-8 h-8 rounded-md hover:bg-white/10 flex items-center justify-center"><ZoomIn className="w-4 h-4" /></button>
            </div>
            <div className="absolute left-3 bottom-3 sm:left-5 sm:bottom-5 px-2.5 py-1.5 rounded-lg bg-[#11151d]/90 border border-white/10 text-[10px] text-slate-400 pointer-events-none">
              Scroll: Zoom · 2 jari: Zoom + Pan · Tool Pan: Geser
            </div>
            {pickerPreview && (
              <div
                className="fixed z-[120] pointer-events-none -translate-x-1/2 flex flex-col items-center gap-1"
                style={{
                  left: Math.max(48, Math.min(window.innerWidth - 48, pickerPreview.x)),
                  top: Math.max(72, pickerPreview.y - 84),
                }}>
                <div
                  className="w-14 h-14 rounded-full border-[3px] border-white shadow-[0_6px_24px_rgba(0,0,0,0.65)] ring-2 ring-black/60"
                  style={{ backgroundColor: pickerPreview.color }}
                />
                <span className="px-2 py-0.5 rounded bg-[#0c1017]/95 border border-white/20 text-[10px] font-mono uppercase text-slate-100 shadow-lg">
                  {pickerPreview.color}
                </span>
              </div>
            )}
                      <button
              type="button"
              onClick={() => {
                setNavigationOnly(enabled => !enabled);
                setToolSettingsOpen(false);
                setSmearPickerOpen(false);
                setSelectionModePickerOpen(false);
              }}
              title={navigationOnly ? 'Aktifkan interaksi tool' : 'Navigasi saja'}
              aria-label={navigationOnly ? 'Aktifkan interaksi tool' : 'Navigasi saja'}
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

            {editorMode === 'paint' && rulersVisible && activeRuler && (
              <div
                data-ruler-ui="true"
                onPointerDown={e => e.stopPropagation()}
                className="absolute top-3 left-1/2 -translate-x-1/2 z-[75] max-w-[calc(100%-24px)] flex flex-col items-center gap-2 pointer-events-auto"
              >
                <div className="flex items-center gap-1 overflow-x-auto no-scrollbar rounded-xl border border-white/15 bg-[#0f141d]/[0.96] px-2 py-1.5 shadow-[0_10px_30px_rgba(0,0,0,0.55)] backdrop-blur-md">
                  {RULER_SHAPES.map(shapeItem => {
                    const active = activeRuler.shape === shapeItem.id;
                    return (
                      <button
                        key={shapeItem.id}
                        type="button"
                        title={shapeItem.label}
                        onClick={() => updateRulerById(activeRuler.id, { shape: shapeItem.id })}
                        className={`h-8 shrink-0 px-2.5 rounded-lg text-[11px] font-semibold border transition-colors ${
                          active
                            ? 'bg-sky-500 text-slate-950 border-sky-300'
                            : 'bg-white/5 text-slate-200 border-white/10 hover:bg-white/10'
                        }`}
                      >
                        {shapeItem.shortLabel}
                      </button>
                    );
                  })}
                  <div className="mx-1 h-5 w-px bg-white/15 shrink-0" />
                  <label
                    className={`h-8 shrink-0 px-2 rounded-lg border flex items-center gap-1.5 text-[11px] font-semibold cursor-pointer select-none transition-colors ${
                      activeRuler.snap
                        ? 'bg-amber-500/20 text-amber-200 border-amber-400/50'
                        : 'bg-white/5 text-slate-300 border-white/10 hover:bg-white/10'
                    }`}
                    title="Snap goresan ke pinggiran ruler"
                  >
                    <input
                      type="checkbox"
                      checked={activeRuler.snap}
                      onChange={e => updateRulerById(activeRuler.id, { snap: e.target.checked })}
                      className="h-3.5 w-3.5 accent-amber-400 cursor-pointer"
                    />
                    <span>Snap</span>
                  </label>
                  <label
                    className={`h-8 shrink-0 px-2 rounded-lg border flex items-center gap-1.5 text-[11px] font-semibold cursor-pointer select-none transition-colors ${
                      rulerAA
                        ? 'bg-cyan-500/20 text-cyan-200 border-cyan-400/50'
                        : 'bg-white/5 text-slate-300 border-white/10 hover:bg-white/10'
                    }`}
                    title="Anti-aliasing halus pada pinggiran goresan yang mengenai ruler"
                  >
                    <input
                      type="checkbox"
                      checked={rulerAA}
                      onChange={e => setRulerAA(e.target.checked)}
                      className="h-3.5 w-3.5 accent-cyan-400 cursor-pointer"
                    />
                    <span>AA</span>
                  </label>
                  <button
                    type="button"
                    title="Tambah ruler baru di kanvas"
                    onClick={addNewRuler}
                    className="h-8 shrink-0 px-2 rounded-lg border border-white/10 bg-white/5 text-slate-200 hover:bg-emerald-500/20 hover:text-emerald-200 hover:border-emerald-400/40 flex items-center gap-1 text-[11px] font-semibold transition-colors"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span className="hidden sm:inline">Ruler</span>
                  </button>
                  <button
                    type="button"
                    title={activeRuler.shape === 'straight' || activeRuler.shape === 'frenchCurve' ? 'Balik sisi aktif ruler' : 'Balik area gambar (Dalam / Luar)'}
                    onClick={() => updateRulerById(activeRuler.id, curr => ({ ...curr, flipSide: !curr.flipSide }))}
                    className={`h-8 w-8 shrink-0 rounded-lg border flex items-center justify-center transition-colors ${
                      activeRuler.flipSide
                        ? 'bg-emerald-500/20 text-emerald-200 border-emerald-400/50'
                        : 'bg-white/5 text-slate-200 border-white/10 hover:bg-white/10'
                    }`}
                  >
                    <FlipHorizontal2 className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    title={activeRuler.locked ? 'Buka kunci posisi ruler' : 'Kunci posisi ruler'}
                    onClick={() => updateRulerById(activeRuler.id, curr => ({ ...curr, locked: !curr.locked }))}
                    className={`h-8 w-8 shrink-0 rounded-lg border flex items-center justify-center transition-colors ${
                      activeRuler.locked
                        ? 'bg-rose-500/25 text-rose-200 border-rose-400/50'
                        : 'bg-white/5 text-slate-200 border-white/10 hover:bg-white/10'
                    }`}
                  >
                    {activeRuler.locked ? <Lock className="w-3.5 h-3.5" /> : <Unlock className="w-3.5 h-3.5" />}
                  </button>
                  <button
                    type="button"
                    title="Pengaturan ruler"
                    onClick={() => setRulerSettingsOpen(v => !v)}
                    className={`h-8 w-8 shrink-0 rounded-lg border flex items-center justify-center transition-colors ${
                      rulerSettingsOpen
                        ? 'bg-sky-500/25 text-sky-200 border-sky-400/50'
                        : 'bg-white/5 text-slate-200 border-white/10 hover:bg-white/10'
                    }`}
                  >
                    <SlidersHorizontal className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    title="Sembunyikan semua ruler"
                    onClick={() => {
                      setRulersVisible(false);
                      setRulerSettingsOpen(false);
                    }}
                    className="h-8 w-8 shrink-0 rounded-lg border border-white/10 bg-white/5 text-slate-300 hover:bg-red-500/20 hover:text-red-200 hover:border-red-400/40 flex items-center justify-center transition-colors"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>

                {rulers.length > 1 && (
                  <div className="flex items-center gap-1 overflow-x-auto no-scrollbar rounded-lg border border-white/10 bg-[#0f141d]/90 px-1.5 py-1 shadow-lg">
                    {rulers.map(r => {
                      const selected = r.id === activeRuler.id;
                      return (
                        <div
                          key={r.id}
                          className={`flex items-center rounded-md border text-[10px] font-semibold overflow-hidden ${
                            selected
                              ? 'bg-sky-500/20 border-sky-400/60 text-sky-100'
                              : 'bg-white/5 border-white/10 text-slate-300'
                          }`}
                        >
                          <button
                            type="button"
                            onClick={() => setActiveRulerId(r.id)}
                            className="h-6 px-2 flex items-center gap-1"
                          >
                            <span className={`w-1.5 h-1.5 rounded-full ${r.enabled ? (r.snap ? 'bg-amber-400' : 'bg-sky-400') : 'bg-slate-600'}`} />
                            <span>{r.name}</span>
                          </button>
                          <button
                            type="button"
                            title={r.enabled ? 'Sembunyikan ruler ini' : 'Tampilkan ruler ini'}
                            onClick={() => updateRulerById(r.id, curr => ({ ...curr, enabled: !curr.enabled }))}
                            className="h-6 px-1 hover:bg-white/10 text-slate-300"
                          >
                            {r.enabled ? <Eye className="w-3 h-3" /> : <EyeOff className="w-3 h-3 text-slate-500" />}
                          </button>
                          <button
                            type="button"
                            title="Hapus ruler ini"
                            onClick={() => deleteRulerById(r.id)}
                            className="h-6 px-1 hover:bg-red-500/25 hover:text-red-200 text-slate-400"
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        </div>
                      );
                    })}
                  </div>
                )}

                {rulerSettingsOpen && (
                  <div className="w-[300px] max-w-full rounded-xl border border-white/15 bg-[#0f141d]/[0.98] p-3 shadow-[0_14px_38px_rgba(0,0,0,0.65)] space-y-2.5 text-xs text-slate-200">
                    <div className="flex items-center justify-between text-[11px] font-semibold text-sky-200 border-b border-white/10 pb-1.5">
                      <span>{activeRuler.name}</span>
                      <span className="text-slate-400 font-normal">
                        {RULER_SHAPES.find(s => s.id === activeRuler.shape)?.label}
                      </span>
                    </div>
                    <div className="space-y-2 rounded-lg bg-white/[0.03] border border-white/10 p-2">
                      <label className="flex items-center justify-between gap-2 text-slate-200 cursor-pointer select-none">
                        <span className="flex flex-col leading-tight">
                          <span>Anti-Aliasing Pinggiran</span>
                          <span className="text-[10px] text-slate-400">Post-processing otomatis setelah goresan</span>
                        </span>
                        <input
                          type="checkbox"
                          checked={rulerAA}
                          onChange={e => setRulerAA(e.target.checked)}
                          className="h-4 w-4 shrink-0 accent-cyan-400 cursor-pointer"
                        />
                      </label>
                      {rulerAA && (
                        <label className="flex items-center gap-2.5">
                          <span className="w-20 shrink-0 text-slate-400 text-[11px]">Kehalusan</span>
                          <input
                            type="range"
                            min={0.5}
                            max={2.6}
                            step={0.1}
                            value={rulerAAWidth}
                            onChange={e => setRulerAAWidth(Number(e.target.value))}
                            className="touch-slider flex-1 min-w-0"
                          />
                          <span className="w-10 text-right font-mono text-[11px]">{rulerAAWidth.toFixed(1)}px</span>
                        </label>
                      )}
                      <button
                        type="button"
                        disabled={!rulers.some(r => r.enabled)}
                        onClick={applyManualRulerPostAA}
                        className="w-full h-7 rounded-md border border-cyan-400/35 bg-cyan-500/15 hover:bg-cyan-500/25 disabled:opacity-40 disabled:cursor-not-allowed text-[11px] font-semibold text-cyan-100 transition-colors"
                      >
                        Haluskan Tepi (AA)
                      </button>
                    </div>
                    {activeRuler.shape === 'frenchCurve' && (
                      <div className="space-y-1">
                        <div className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">Model Kurva</div>
                        <div className="grid grid-cols-3 gap-1.5">
                          {FRENCH_CURVE_VARIANTS.map(v => (
                            <button
                              key={v.id}
                              type="button"
                              onClick={() => updateRulerById(activeRuler.id, { curveVariant: v.id })}
                              className={`h-8 rounded-lg border text-[11px] font-semibold ${
                                activeRuler.curveVariant === v.id
                                  ? 'bg-sky-500 text-slate-950 border-sky-300'
                                  : 'bg-white/5 text-slate-200 border-white/10 hover:bg-white/10'
                              }`}
                            >
                              {v.label}
                            </button>
                          ))}
                        </div>
                      </div>
                    )}
                    {activeRuler.shape === 'rect' && (
                      <label className="flex items-center gap-2.5">
                        <span className="w-20 shrink-0 text-slate-300">Sudut</span>
                        <input
                          type="range"
                          min={0}
                          max={160}
                          step={2}
                          value={activeRuler.cornerRadius}
                          onChange={e => updateRulerById(activeRuler.id, { cornerRadius: Number(e.target.value) })}
                          className="touch-slider flex-1 min-w-0"
                        />
                        <span className="w-10 text-right font-mono text-[11px]">{activeRuler.cornerRadius}</span>
                      </label>
                    )}
                    <label className="flex items-center gap-2.5">
                      <span className="w-20 shrink-0 text-slate-300">Jarak Snap</span>
                      <input
                        type="range"
                        min={16}
                        max={160}
                        step={4}
                        value={activeRuler.snapRadius}
                        onChange={e => updateRulerById(activeRuler.id, { snapRadius: Number(e.target.value) })}
                        className="touch-slider flex-1 min-w-0"
                      />
                      <span className="w-10 text-right font-mono text-[11px]">{activeRuler.snapRadius}px</span>
                    </label>
                    <label className="flex items-center gap-2.5">
                      <span className="w-20 shrink-0 text-slate-300">Opasitas</span>
                      <input
                        type="range"
                        min={25}
                        max={100}
                        step={5}
                        value={Math.round(activeRuler.opacity * 100)}
                        onChange={e => updateRulerById(activeRuler.id, { opacity: Number(e.target.value) / 100 })}
                        className="touch-slider flex-1 min-w-0"
                      />
                      <span className="w-10 text-right font-mono text-[11px]">{Math.round(activeRuler.opacity * 100)}%</span>
                    </label>
                    {(activeRuler.shape === 'ellipse' || activeRuler.shape === 'rect' || activeRuler.shape === 'triangle') && (
                      <label className="flex items-center justify-between gap-2 text-slate-300 cursor-pointer select-none">
                        <span>Kunci rasio (Lingkaran / Persegi)</span>
                        <input
                          type="checkbox"
                          checked={activeRuler.lockAspect}
                          onChange={e => updateRulerById(activeRuler.id, curr => {
                            const nextLock = e.target.checked;
                            const side = Math.max(curr.width, curr.height);
                            return { ...curr, lockAspect: nextLock, width: nextLock ? side : curr.width, height: nextLock ? side : curr.height };
                          })}
                          className="h-4 w-4 accent-sky-400 cursor-pointer"
                        />
                      </label>
                    )}
                    <div className="flex items-center gap-2 pt-1 border-t border-white/10">
                      <button
                        type="button"
                        onClick={() => updateRulerById(activeRuler.id, curr => ({ ...curr, cx: 512, cy: 512, rotation: 0, width: curr.shape === 'straight' ? 680 : 420, height: 360 }))}
                        className="flex-1 h-8 rounded-lg border border-white/10 bg-white/5 hover:bg-white/10 text-[11px] font-semibold text-slate-200"
                      >
                        Reset Posisi
                      </button>
                      <button
                        type="button"
                        onClick={() => updateRulerById(activeRuler.id, curr => ({ ...curr, rotation: Math.round(curr.rotation / 45) * 45 }))}
                        className="h-8 px-2.5 rounded-lg border border-white/10 bg-white/5 hover:bg-white/10 text-[11px] font-semibold text-slate-200"
                      >
                        45°
                      </button>
                      {rulers.length > 1 && (
                        <button
                          type="button"
                          onClick={() => deleteRulerById(activeRuler.id)}
                          title="Hapus ruler ini"
                          className="h-8 w-8 rounded-lg border border-red-400/30 bg-red-500/15 hover:bg-red-500/25 text-red-200 flex items-center justify-center"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                )}
              </div>
            )}

            {editorMode === 'paint' && activeTool === 'brush' && (
              <div
                data-brush-ui="true"
                onPointerDown={e => e.stopPropagation()}
                className={`absolute left-1/2 -translate-x-1/2 z-[74] max-w-[calc(100%-16px)] flex flex-col items-center pointer-events-auto transition-[top] duration-150 ${
                  rulersVisible && activeRuler
                    ? rulers.length > 1
                      ? 'top-[96px]'
                      : 'top-[58px]'
                    : 'top-[52px] sm:top-3'
                }`}
              >
                <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar max-w-full rounded-xl border border-white/15 bg-[#0f141d]/[0.96] px-2.5 py-1.5 shadow-[0_10px_30px_rgba(0,0,0,0.55)] backdrop-blur-md">
                  <label className="flex items-center gap-1.5 shrink-0 text-[11px] font-semibold text-slate-300" title="Ukuran brush (Size)">
                    <span className="text-[10px] uppercase tracking-wide text-slate-400">Size</span>
                    <input
                      type="range"
                      min={1}
                      max={250}
                      step={1}
                      value={paintSettings.size}
                      onChange={e => onUpdatePaintSettings({ size: parseInt(e.target.value, 10) })}
                      aria-label="Brush Size"
                      className="touch-slider w-14 sm:w-20 min-w-0"
                    />
                    <span className="w-8 text-right font-mono text-[10px] text-sky-200">{paintSettings.size}</span>
                  </label>
                  <div className="h-5 w-px bg-white/15 shrink-0" />
                  <label className="flex items-center gap-1.5 shrink-0 text-[11px] font-semibold text-slate-300" title="Aliran cat (Flow)">
                    <span className="text-[10px] uppercase tracking-wide text-slate-400">Flow</span>
                    <input
                      type="range"
                      min={1}
                      max={100}
                      step={1}
                      value={brushFlow}
                      onChange={e => setBrushFlow(Number(e.target.value))}
                      aria-label="Brush Flow"
                      className="touch-slider w-14 sm:w-20 min-w-0"
                    />
                    <span className="w-8 text-right font-mono text-[10px] text-cyan-200">{brushFlow}%</span>
                  </label>
                  <div className="h-5 w-px bg-white/15 shrink-0" />
                  <label className="flex items-center gap-1.5 shrink-0" title="Mode pencampuran (Blending Mode)">
                    <span className="hidden sm:inline text-[10px] font-semibold uppercase tracking-wide text-slate-400">Blend</span>
                    <select
                      value={brushBlend}
                      onChange={e => setBrushBlend(e.target.value as GlobalCompositeOperation)}
                      aria-label="Brush Blending Mode"
                      className="h-7 rounded-lg border border-white/15 bg-[#171d27] px-1.5 text-[11px] font-semibold text-slate-100 focus:outline-none focus:border-sky-400/70"
                    >
                      <option value="source-over">Normal</option>
                      <option value="multiply">Multiply</option>
                      <option value="screen">Screen</option>
                      <option value="overlay">Overlay</option>
                      <option value="darken">Darken</option>
                      <option value="lighten">Lighten</option>
                      <option value="color-dodge">Color Dodge</option>
                      <option value="color-burn">Color Burn</option>
                      <option value="hard-light">Hard Light</option>
                      <option value="soft-light">Soft Light</option>
                      <option value="difference">Difference</option>
                      <option value="exclusion">Exclusion</option>
                    </select>
                  </label>
                  <div className="h-5 w-px bg-white/15 shrink-0" />
                  <button
                    type="button"
                    title="Pengaturan brush lengkap"
                    aria-label="Pengaturan brush lengkap"
                    onClick={() => setToolSettingsOpen(v => !v)}
                    className={`h-7 w-7 shrink-0 rounded-lg border flex items-center justify-center transition-colors ${
                      toolSettingsOpen
                        ? 'bg-sky-500/25 text-sky-200 border-sky-400/50'
                        : 'bg-white/5 text-slate-200 border-white/10 hover:bg-white/10'
                    }`}
                  >
                    <SlidersHorizontal className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            )}

            {editorMode === 'paint' && (
              <PaintPresetDock
                activePresetId={activeToolPresetId}
                onSelectPreset={handleSelectToolPreset}
              />
            )}
</main>

          <div className="shrink-0 w-full bg-[#0c1017] border-t border-white/10 px-2 py-1.5">
            <div className="grid w-full grid-cols-[repeat(auto-fill,34px)] justify-between gap-x-1 gap-y-1.5">
              {paintSwatches.map((hex, index) => {
                const isSelected = index === selectedSwatchIndex;
                return (
                  <ColorPicker
                    key={index}
                    value={hex}
                    onChange={(color) => {
                      setSelectedSwatchIndex(index);
                      setPaintSwatches(current => current.map((swatch, swatchIndex) => swatchIndex === index ? color : swatch));
                      onUpdatePaintSettings({ color });
                    }}
                    onSwatchClick={() => {
                      setSelectedSwatchIndex(index);
                      onUpdatePaintSettings({ color: hex });
                    }}
                    holdToOpen
                    ariaLabel={`Swatch warna ${index + 1}`}
                    title={`Pilih warna ${hex}; tahan untuk mengedit swatch ini`}
                    swatchClassName="!w-[34px] !h-6 !rounded-sm"
                    borderClassName={isSelected ? "!border-2 !border-white !ring-2 !ring-amber-400 !ring-offset-1 !ring-offset-[#0c1017] relative z-10" : "!border !border-white/15"}
                    className="!w-[34px] !h-6 !rounded-sm"
                    presets={paintSwatches}
                  />
                );
              })}
            </div>
          </div>

          {editorMode === 'paint' && toolSettingsOpen && <div className="absolute inset-x-0 bottom-[76px] z-30 max-h-[50dvh] overflow-y-auto overscroll-contain border-t border-white/15 bg-[#0c1017]/[0.98] shadow-[0_-12px_32px_rgba(0,0,0,0.45)]">
            <div className="min-h-[76px] rounded-xl border border-white/10 bg-[#0c1017] p-3">
                          {(activeTool === 'brush' || activeTool === 'eraser') && (
                            <div className="space-y-2.5">
                              {/* Live Photoshop-style stroke preview strip */}
                              <div className="flex items-center gap-2">
                                <canvas
                                  ref={brushPreviewCanvasRef}
                                  width={320}
                                  height={56}
                                  className="w-full h-14 rounded-lg border border-white/10 bg-[#0f131b]"
                                />
                              </div>

                              {/* Section tabs + Import .abr/.pbr */}
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <div className="inline-flex rounded-lg bg-[#141923] border border-white/10 p-0.5 text-[11px] font-semibold">
                                  {([
                                    { id: 'tip', label: 'Tip & Shape' },
                                    { id: 'dynamics', label: 'Dynamics' },
                                    { id: 'scatter', label: 'Scatter & Color' },
                                    { id: 'texture', label: brushTexture.enabled ? 'Texture •' : 'Texture' },
                                  ] as const).map((tab) => (
                                    <button
                                      key={tab.id}
                                      type="button"
                                      onClick={() => setBrushSettingsTab(tab.id)}
                                      className={`h-8 px-2.5 rounded-md transition-colors ${
                                        brushSettingsTab === tab.id
                                          ? 'bg-sky-500 text-slate-950'
                                          : 'text-slate-300 hover:text-white'
                                      }`}
                                    >
                                      {tab.label}
                                    </button>
                                  ))}
                                </div>
                                <div className="flex items-center gap-1.5">
                                  <button
                                    type="button"
                                    onClick={() => brushImportInputRef.current?.click()}
                                    className="h-8 px-2.5 rounded-lg bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-400/50 text-emerald-200 text-[11px] font-semibold flex items-center gap-1.5"
                                    title="Import Photoshop Brush (.abr / .pbr) atau gambar tip PNG/WebP"
                                  >
                                    <Upload className="w-3.5 h-3.5" />
                                    Import .abr / .pbr
                                  </button>
                                  <input
                                    ref={brushImportInputRef}
                                    type="file"
                                    accept=".abr,.pbr,.png,.jpg,.jpeg,.webp,.json"
                                    className="hidden"
                                    onChange={(e) => {
                                      void handleImportBrushFile(e.target.files?.[0]);
                                      e.currentTarget.value = '';
                                    }}
                                  />
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setBrushHardness(DEFAULT_BRUSH_DYNAMICS.hardness);
                                      setBrushFlow(DEFAULT_BRUSH_DYNAMICS.flow);
                                      setBrushSpacing(DEFAULT_BRUSH_DYNAMICS.spacing);
                                      setBrushBlend(DEFAULT_BRUSH_DYNAMICS.blend);
                                      setBrushDynamics({
                                        roundness: DEFAULT_BRUSH_DYNAMICS.roundness,
                                        angle: DEFAULT_BRUSH_DYNAMICS.angle,
                                        flipX: false,
                                        flipY: false,
                                        sizeJitter: 0,
                                        angleJitter: 0,
                                        roundnessJitter: 0,
                                        followStrokeAngle: false,
                                        pressureSize: true,
                                        pressureOpacity: false,
                                        scatter: 0,
                                        scatterCount: 1,
                                        hueJitter: 0,
                                        saturationJitter: 0,
                                        brightnessJitter: 0,
                                        smoothing: 18,
                                        wetEdges: false,
                                      });
                                      setBrushTexture({ ...DEFAULT_BRUSH_TEXTURE });
                                    }}
                                    className="h-8 px-2 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 text-slate-300 text-[10px] flex items-center gap-1"
                                    title="Reset Dynamics"
                                  >
                                    <RotateCcw className="w-3 h-3" />
                                  </button>
                                </div>
                              </div>

                              {brushImportStatus && (
                                <p className={`text-[11px] px-2.5 py-1.5 rounded-lg border ${
                                  brushImportStatus.kind === 'ok'
                                    ? 'bg-emerald-500/10 border-emerald-400/35 text-emerald-200'
                                    : 'bg-red-500/10 border-red-400/35 text-red-200'
                                }`}>
                                  {brushImportStatus.text}
                                </p>
                              )}

                              {brushSettingsTab === 'tip' && (
                                <div className="space-y-2.5">
                                  {/* Brush Tip Library Grid */}
                                  <div className="grid grid-cols-5 sm:grid-cols-8 md:grid-cols-10 gap-1.5 max-h-32 overflow-y-auto pr-1">
                                    {allBrushTips.map((tip) => {
                                      const active = tip.id === activeBrushTipId;
                                      const isImported = tip.source !== 'builtin';
                                      return (
                                        <div key={tip.id} className="relative group">
                                          <button
                                            type="button"
                                            onClick={() => selectBrushTip(tip)}
                                            title={tip.name}
                                            className={`w-full aspect-square rounded-lg border p-1 flex flex-col items-center justify-center gap-0.5 transition-colors ${
                                              active
                                                ? 'bg-sky-500/20 border-sky-400 text-sky-100'
                                                : 'bg-[#151a24] border-white/10 text-slate-300 hover:border-white/25'
                                            }`}
                                          >
                                            <img
                                              src={tip.dataUrl}
                                              alt={tip.name}
                                              className="w-7 h-7 object-contain pointer-events-none"
                                            />
                                            <span className="text-[8px] leading-none truncate w-full text-center">
                                              {tip.name}
                                            </span>
                                          </button>
                                          {isImported && (
                                            <button
                                              type="button"
                                              aria-label={`Hapus ${tip.name}`}
                                              onClick={(e) => {
                                                e.stopPropagation();
                                                void handleDeleteImportedBrush(tip.id);
                                              }}
                                              className="absolute -top-1 -right-1 w-4 h-4 rounded-full bg-red-600 text-white flex items-center justify-center opacity-90 sm:opacity-0 sm:group-hover:opacity-100"
                                            >
                                              <X className="w-2.5 h-2.5" />
                                            </button>
                                          )}
                                        </div>
                                      );
                                    })}
                                  </div>

                                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-8 gap-y-2 border-t border-white/10 pt-2">
                                    <label className="flex items-center gap-3 text-xs text-slate-300">
                                      <span className="w-16 shrink-0">Size</span>
                                      <input type="range" min={1} max={250} step={1} value={paintSettings.size}
                                        onChange={(e) => onUpdatePaintSettings({ size: parseInt(e.target.value, 10) })} className="touch-slider flex-1 min-w-0" />
                                      <span className="w-12 text-right font-mono-num">{paintSettings.size}px</span>
                                    </label>
                                    <label className="flex items-center gap-3 text-xs text-slate-300">
                                      <span className="w-16 shrink-0">Opacity</span>
                                      <input type="range" min={0.05} max={1} step={0.05} value={paintSettings.opacity}
                                        onChange={(e) => onUpdatePaintSettings({ opacity: parseFloat(e.target.value) })} className="touch-slider flex-1 min-w-0" />
                                      <span className="w-12 text-right font-mono-num">{Math.round(paintSettings.opacity * 100)}%</span>
                                    </label>
                                    <label className="flex items-center gap-3 text-xs text-slate-300">
                                      <span className="w-16 shrink-0">Flow</span>
                                      <input type="range" min={1} max={100} step={1} value={brushFlow} onChange={e => setBrushFlow(Number(e.target.value))} className="touch-slider flex-1 min-w-0" />
                                      <span className="w-12 text-right font-mono-num">{brushFlow}%</span>
                                    </label>
                                    <label className={`flex items-center gap-3 text-xs text-slate-300 ${isParametricRoundTip(activeBrushTipId) ? '' : 'opacity-45'}`}>
                                      <span className="w-16 shrink-0">Hardness</span>
                                      <input type="range" min={0} max={100} step={1} value={brushHardness} onChange={e => setBrushHardness(Number(e.target.value))} className="touch-slider flex-1 min-w-0" />
                                      <span className="w-12 text-right font-mono-num">{brushHardness}%</span>
                                    </label>
                                    <label className="flex items-center gap-3 text-xs text-slate-300">
                                      <span className="w-16 shrink-0">Spacing</span>
                                      <input type="range" min={1} max={200} step={1} value={brushSpacing} onChange={e => setBrushSpacing(Number(e.target.value))} className="touch-slider flex-1 min-w-0" />
                                      <span className="w-12 text-right font-mono-num">{brushSpacing}%</span>
                                    </label>
                                    <label className="flex items-center gap-3 text-xs text-slate-300">
                                      <span className="w-16 shrink-0">Roundness</span>
                                      <input type="range" min={5} max={100} step={1} value={brushDynamics.roundness} onChange={e => updateBrushDynamics({ roundness: Number(e.target.value) })} className="touch-slider flex-1 min-w-0" />
                                      <span className="w-12 text-right font-mono-num">{brushDynamics.roundness}%</span>
                                    </label>
                                    <label className="flex items-center gap-3 text-xs text-slate-300">
                                      <span className="w-16 shrink-0">Angle</span>
                                      <input type="range" min={0} max={360} step={1} value={brushDynamics.angle} onChange={e => updateBrushDynamics({ angle: Number(e.target.value) })} className="touch-slider flex-1 min-w-0" />
                                      <span className="w-12 text-right font-mono-num">{brushDynamics.angle}°</span>
                                    </label>
                                    <div className="flex items-center gap-2 text-xs text-slate-300">
                                      <button
                                        type="button"
                                        aria-pressed={brushDynamics.flipX}
                                        onClick={() => updateBrushDynamics({ flipX: !brushDynamics.flipX })}
                                        className={`h-8 px-2.5 rounded-lg border text-[11px] font-semibold ${brushDynamics.flipX ? 'bg-sky-500/25 border-sky-400 text-sky-100' : 'bg-[#171d27] border-white/10 text-slate-300'}`}
                                      >
                                        Flip X
                                      </button>
                                      <button
                                        type="button"
                                        aria-pressed={brushDynamics.flipY}
                                        onClick={() => updateBrushDynamics({ flipY: !brushDynamics.flipY })}
                                        className={`h-8 px-2.5 rounded-lg border text-[11px] font-semibold ${brushDynamics.flipY ? 'bg-sky-500/25 border-sky-400 text-sky-100' : 'bg-[#171d27] border-white/10 text-slate-300'}`}
                                      >
                                        Flip Y
                                      </button>
                                    </div>
                                    <label className="flex items-center gap-2 text-xs text-slate-300 sm:col-span-2">
                                      <span className="w-16 shrink-0">Blend</span>
                                      <select value={brushBlend} onChange={e => setBrushBlend(e.target.value as GlobalCompositeOperation)} className="h-9 flex-1 rounded-lg bg-[#171d27] border border-white/10 px-2">
                                        <option value="source-over">Normal</option><option value="multiply">Multiply</option><option value="screen">Screen</option><option value="overlay">Overlay</option><option value="darken">Darken</option><option value="lighten">Lighten</option><option value="color-dodge">Color Dodge</option><option value="color-burn">Color Burn</option><option value="hard-light">Hard Light</option><option value="soft-light">Soft Light</option><option value="difference">Difference</option><option value="exclusion">Exclusion</option>
                                      </select>
                                    </label>
                                  </div>
                                </div>
                              )}

                              {brushSettingsTab === 'dynamics' && (
                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-8 gap-y-2 border-t border-white/10 pt-2">
                                  <label className="flex items-center gap-3 text-xs text-slate-300">
                                    <span className="w-24 shrink-0">Size Jitter</span>
                                    <input type="range" min={0} max={100} step={1} value={brushDynamics.sizeJitter} onChange={e => updateBrushDynamics({ sizeJitter: Number(e.target.value) })} className="touch-slider flex-1 min-w-0" />
                                    <span className="w-10 text-right font-mono-num">{brushDynamics.sizeJitter}%</span>
                                  </label>
                                  <label className="flex items-center gap-3 text-xs text-slate-300">
                                    <span className="w-24 shrink-0">Angle Jitter</span>
                                    <input type="range" min={0} max={100} step={1} value={brushDynamics.angleJitter} onChange={e => updateBrushDynamics({ angleJitter: Number(e.target.value) })} className="touch-slider flex-1 min-w-0" />
                                    <span className="w-10 text-right font-mono-num">{brushDynamics.angleJitter}%</span>
                                  </label>
                                  <label className="flex items-center gap-3 text-xs text-slate-300">
                                    <span className="w-24 shrink-0">Round Jitter</span>
                                    <input type="range" min={0} max={100} step={1} value={brushDynamics.roundnessJitter} onChange={e => updateBrushDynamics({ roundnessJitter: Number(e.target.value) })} className="touch-slider flex-1 min-w-0" />
                                    <span className="w-10 text-right font-mono-num">{brushDynamics.roundnessJitter}%</span>
                                  </label>
                                  <label className="flex items-center gap-3 text-xs text-slate-300">
                                    <span className="w-24 shrink-0">Smoothing</span>
                                    <input type="range" min={0} max={100} step={1} value={brushDynamics.smoothing} onChange={e => updateBrushDynamics({ smoothing: Number(e.target.value) })} className="touch-slider flex-1 min-w-0" />
                                    <span className="w-10 text-right font-mono-num">{brushDynamics.smoothing}%</span>
                                  </label>
                                  <div className="flex flex-wrap items-center gap-2 sm:col-span-2 pt-1">
                                    <button
                                      type="button"
                                      aria-pressed={brushDynamics.followStrokeAngle}
                                      onClick={() => updateBrushDynamics({ followStrokeAngle: !brushDynamics.followStrokeAngle })}
                                      className={`h-8 px-2.5 rounded-lg border text-[11px] font-semibold ${brushDynamics.followStrokeAngle ? 'bg-sky-500/25 border-sky-400 text-sky-100' : 'bg-[#171d27] border-white/10 text-slate-300'}`}
                                    >
                                      Arah Goresan (Direction)
                                    </button>
                                    <button
                                      type="button"
                                      aria-pressed={brushDynamics.pressureSize}
                                      onClick={() => updateBrushDynamics({ pressureSize: !brushDynamics.pressureSize })}
                                      className={`h-8 px-2.5 rounded-lg border text-[11px] font-semibold ${brushDynamics.pressureSize ? 'bg-sky-500/25 border-sky-400 text-sky-100' : 'bg-[#171d27] border-white/10 text-slate-300'}`}
                                    >
                                      Pen Pressure → Size
                                    </button>
                                    <button
                                      type="button"
                                      aria-pressed={brushDynamics.pressureOpacity}
                                      onClick={() => updateBrushDynamics({ pressureOpacity: !brushDynamics.pressureOpacity })}
                                      className={`h-8 px-2.5 rounded-lg border text-[11px] font-semibold ${brushDynamics.pressureOpacity ? 'bg-sky-500/25 border-sky-400 text-sky-100' : 'bg-[#171d27] border-white/10 text-slate-300'}`}
                                    >
                                      Pen Pressure → Opacity
                                    </button>
                                  </div>
                                </div>
                              )}

                              {brushSettingsTab === 'scatter' && (
                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-8 gap-y-2 border-t border-white/10 pt-2">
                                  <label className="flex items-center gap-3 text-xs text-slate-300">
                                    <span className="w-24 shrink-0">Scatter</span>
                                    <input type="range" min={0} max={400} step={5} value={brushDynamics.scatter} onChange={e => updateBrushDynamics({ scatter: Number(e.target.value) })} className="touch-slider flex-1 min-w-0" />
                                    <span className="w-10 text-right font-mono-num">{brushDynamics.scatter}%</span>
                                  </label>
                                  <label className="flex items-center gap-3 text-xs text-slate-300">
                                    <span className="w-24 shrink-0">Count</span>
                                    <input type="range" min={1} max={6} step={1} value={brushDynamics.scatterCount} onChange={e => updateBrushDynamics({ scatterCount: Number(e.target.value) })} className="touch-slider flex-1 min-w-0" />
                                    <span className="w-10 text-right font-mono-num">{brushDynamics.scatterCount}×</span>
                                  </label>
                                  <label className="flex items-center gap-3 text-xs text-slate-300">
                                    <span className="w-24 shrink-0">Hue Jitter</span>
                                    <input type="range" min={0} max={100} step={1} value={brushDynamics.hueJitter} onChange={e => updateBrushDynamics({ hueJitter: Number(e.target.value) })} className="touch-slider flex-1 min-w-0" />
                                    <span className="w-10 text-right font-mono-num">{brushDynamics.hueJitter}%</span>
                                  </label>
                                  <label className="flex items-center gap-3 text-xs text-slate-300">
                                    <span className="w-24 shrink-0">Sat Jitter</span>
                                    <input type="range" min={0} max={100} step={1} value={brushDynamics.saturationJitter} onChange={e => updateBrushDynamics({ saturationJitter: Number(e.target.value) })} className="touch-slider flex-1 min-w-0" />
                                    <span className="w-10 text-right font-mono-num">{brushDynamics.saturationJitter}%</span>
                                  </label>
                                  <label className="flex items-center gap-3 text-xs text-slate-300">
                                    <span className="w-24 shrink-0">Bright Jitter</span>
                                    <input type="range" min={0} max={100} step={1} value={brushDynamics.brightnessJitter} onChange={e => updateBrushDynamics({ brightnessJitter: Number(e.target.value) })} className="touch-slider flex-1 min-w-0" />
                                    <span className="w-10 text-right font-mono-num">{brushDynamics.brightnessJitter}%</span>
                                  </label>
                                  <div className="flex items-center gap-2">
                                    <button
                                      type="button"
                                      aria-pressed={brushDynamics.wetEdges}
                                      onClick={() => updateBrushDynamics({ wetEdges: !brushDynamics.wetEdges })}
                                      className={`h-8 px-3 rounded-lg border text-[11px] font-semibold ${brushDynamics.wetEdges ? 'bg-violet-500/25 border-violet-400 text-violet-100' : 'bg-[#171d27] border-white/10 text-slate-300'}`}
                                    >
                                      Wet Edges
                                    </button>
                                  </div>
                                </div>
                              )}

                              {brushSettingsTab === 'texture' && (
                                <div className="space-y-2.5 border-t border-white/10 pt-2">
                                  <div className="flex flex-wrap items-center justify-between gap-2">
                                    <div className="flex flex-wrap items-center gap-2">
                                      <label className="inline-flex items-center gap-2 h-8 px-2.5 rounded-lg border border-white/10 bg-[#171d27] text-xs font-semibold text-slate-100 cursor-pointer">
                                        <input
                                          type="checkbox"
                                          checked={brushTexture.enabled}
                                          onChange={(e) => updateBrushTexture({ enabled: e.target.checked })}
                                        />
                                        <span>Aktifkan Texture</span>
                                      </label>
                                      <button
                                        type="button"
                                        aria-pressed={brushTexture.invert}
                                        onClick={() => updateBrushTexture({ invert: !brushTexture.invert })}
                                        className={`h-8 px-2.5 rounded-lg border text-[11px] font-semibold ${brushTexture.invert ? 'bg-sky-500/25 border-sky-400 text-sky-100' : 'bg-[#171d27] border-white/10 text-slate-300'}`}
                                      >
                                        Invert
                                      </button>
                                      <button
                                        type="button"
                                        aria-pressed={brushTexture.textureEachTip}
                                        onClick={() => updateBrushTexture({ textureEachTip: !brushTexture.textureEachTip })}
                                        className={`h-8 px-2.5 rounded-lg border text-[11px] font-semibold ${brushTexture.textureEachTip ? 'bg-violet-500/25 border-violet-400 text-violet-100' : 'bg-[#171d27] border-white/10 text-slate-300'}`}
                                        title="Terapkan texture per ujung kuas (bukan terkunci ke kanvas)"
                                      >
                                        Texture Each Tip
                                      </button>
                                    </div>
                                    <div className="flex items-center gap-1.5">
                                      <button
                                        type="button"
                                        onClick={() => textureImportInputRef.current?.click()}
                                        className="h-8 px-2.5 rounded-lg bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-400/50 text-emerald-200 text-[11px] font-semibold flex items-center gap-1.5"
                                        title="Import gambar pattern texture (PNG/JPG/WebP)"
                                      >
                                        <Upload className="w-3.5 h-3.5" />
                                        Import Pattern
                                      </button>
                                      <input
                                        ref={textureImportInputRef}
                                        type="file"
                                        accept=".png,.jpg,.jpeg,.webp"
                                        className="hidden"
                                        onChange={(e) => {
                                          void handleImportTextureFile(e.target.files?.[0]);
                                          e.currentTarget.value = '';
                                        }}
                                      />
                                    </div>
                                  </div>

                                  {/* Pattern Grid */}
                                  <div className="grid grid-cols-4 sm:grid-cols-8 gap-1.5 max-h-24 overflow-y-auto pr-1">
                                    {allBrushTextures.map((tex) => {
                                      const active = tex.id === brushTexture.patternId;
                                      const isCustom = tex.source === 'custom';
                                      return (
                                        <div key={tex.id} className="relative group">
                                          <button
                                            type="button"
                                            onClick={() => updateBrushTexture({ patternId: tex.id, enabled: true })}
                                            title={tex.name}
                                            className={`w-full rounded-lg border p-1 flex flex-col items-center gap-0.5 transition-colors ${
                                              active
                                                ? 'bg-sky-500/20 border-sky-400 text-sky-100'
                                                : 'bg-[#151a24] border-white/10 text-slate-300 hover:border-white/25'
                                            }`}
                                          >
                                            <img
                                              src={tex.dataUrl}
                                              alt={tex.name}
                                              className="w-full h-9 rounded object-cover pointer-events-none"
                                            />
                                            <span className="text-[9px] leading-none truncate w-full text-center">
                                              {tex.name}
                                            </span>
                                          </button>
                                          {isCustom && (
                                            <button
                                              type="button"
                                              aria-label={`Hapus ${tex.name}`}
                                              onClick={(e) => {
                                                e.stopPropagation();
                                                void handleDeleteImportedTexture(tex.id);
                                              }}
                                              className="absolute -top-1 -right-1 w-4 h-4 rounded-full bg-red-600 text-white flex items-center justify-center opacity-90 sm:opacity-0 sm:group-hover:opacity-100"
                                            >
                                              <X className="w-2.5 h-2.5" />
                                            </button>
                                          )}
                                        </div>
                                      );
                                    })}
                                  </div>

                                  <div className={`grid grid-cols-1 sm:grid-cols-2 gap-x-8 gap-y-2 pt-1 ${brushTexture.enabled ? '' : 'opacity-50'}`}>
                                    <label className="flex items-center gap-3 text-xs text-slate-300 sm:col-span-2">
                                      <span className="w-20 shrink-0">Mode</span>
                                      <select
                                        value={brushTexture.mode}
                                        onChange={(e) => updateBrushTexture({ mode: e.target.value as BrushTextureMode, enabled: true })}
                                        className="h-9 flex-1 rounded-lg bg-[#171d27] border border-white/10 px-2 text-slate-100"
                                      >
                                        {BRUSH_TEXTURE_MODES.map((m) => (
                                          <option key={m.id} value={m.id}>{m.label}</option>
                                        ))}
                                      </select>
                                    </label>
                                    <label className="flex items-center gap-3 text-xs text-slate-300">
                                      <span className="w-20 shrink-0">Scale</span>
                                      <input type="range" min={20} max={400} step={5} value={brushTexture.scale} onChange={(e) => updateBrushTexture({ scale: Number(e.target.value) })} className="touch-slider flex-1 min-w-0" />
                                      <span className="w-11 text-right font-mono-num">{brushTexture.scale}%</span>
                                    </label>
                                    <label className="flex items-center gap-3 text-xs text-slate-300">
                                      <span className="w-20 shrink-0">Depth</span>
                                      <input type="range" min={0} max={100} step={1} value={brushTexture.depth} onChange={(e) => updateBrushTexture({ depth: Number(e.target.value) })} className="touch-slider flex-1 min-w-0" />
                                      <span className="w-11 text-right font-mono-num">{brushTexture.depth}%</span>
                                    </label>
                                    <label className="flex items-center gap-3 text-xs text-slate-300">
                                      <span className="w-20 shrink-0">Brightness</span>
                                      <input type="range" min={-150} max={150} step={1} value={brushTexture.brightness} onChange={(e) => updateBrushTexture({ brightness: Number(e.target.value) })} className="touch-slider flex-1 min-w-0" />
                                      <span className="w-11 text-right font-mono-num">{brushTexture.brightness}</span>
                                    </label>
                                    <label className="flex items-center gap-3 text-xs text-slate-300">
                                      <span className="w-20 shrink-0">Contrast</span>
                                      <input type="range" min={-50} max={100} step={1} value={brushTexture.contrast} onChange={(e) => updateBrushTexture({ contrast: Number(e.target.value) })} className="touch-slider flex-1 min-w-0" />
                                      <span className="w-11 text-right font-mono-num">{brushTexture.contrast}</span>
                                    </label>
                                    {brushTexture.textureEachTip && (
                                      <>
                                        <label className="flex items-center gap-3 text-xs text-slate-300">
                                          <span className="w-20 shrink-0">Min Depth</span>
                                          <input type="range" min={0} max={100} step={1} value={brushTexture.minimumDepth} onChange={(e) => updateBrushTexture({ minimumDepth: Number(e.target.value) })} className="touch-slider flex-1 min-w-0" />
                                          <span className="w-11 text-right font-mono-num">{brushTexture.minimumDepth}%</span>
                                        </label>
                                        <label className="flex items-center gap-3 text-xs text-slate-300">
                                          <span className="w-20 shrink-0">Depth Jitter</span>
                                          <input type="range" min={0} max={100} step={1} value={brushTexture.depthJitter} onChange={(e) => updateBrushTexture({ depthJitter: Number(e.target.value) })} className="touch-slider flex-1 min-w-0" />
                                          <span className="w-11 text-right font-mono-num">{brushTexture.depthJitter}%</span>
                                        </label>
                                      </>
                                    )}
                                  </div>
                                </div>
                              )}
                            </div>
                          )}
                          {activeTool === 'fill' && <div className="flex flex-wrap items-center gap-3 text-xs text-slate-300">
                            <span>Fill seluruh texture dengan warna terpilih.</span>
                            <button type="button" onClick={() => {
                              const canvas = paintCanvasRef.current;
                              const ctx = getCachedCtx(canvas, paintCtxRef);
                              if (!canvas || !ctx) return;
                              ensureUndoSnapshot();
                              ctx.save(); if(selection.length>=3){applySelectionClip(ctx);} ctx.globalAlpha = paintSettings.opacity; ctx.globalCompositeOperation = 'source-over';
                              ctx.fillStyle = paintSettings.color; ctx.fillRect(0, 0, canvas.width, canvas.height); ctx.restore();
                              if (selectedLayerId) pushPaintHistoryRect(selectedLayerId, 0, 0, canvas.width, canvas.height);
                              eraserBackupDirtyRef.current = true;
                              isLayerDirtyRef.current = true;
                              saveActiveLayer(true);
                            }} className="h-9 px-3 rounded-lg bg-amber-500 text-slate-950 font-bold">Apply Fill</button>
                            <ColorPicker
                              value={paintSettings.color}
                              onChange={(color) => onUpdatePaintSettings({ color })}
                              ariaLabel="Fill color"
                              swatchClassName="h-9 w-auto"
                              showHex
                            />
                          </div>}
                          {activeTool === 'picker' && <p className="text-xs text-slate-300">Ketuk pixel pada gambar untuk mengambil warnanya sebagai warna aktif Brush dan Fill.</p>}
                          {activeTool === 'move' && <p className="text-xs text-slate-300">Seret untuk memindahkan area seleksi. Tanpa seleksi, seluruh isi layer aktif akan dipindahkan.</p>}
                          {activeTool === 'select' && <div className="flex flex-col gap-3 text-xs text-slate-300">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <span>{selectionMode === 'polygon' ? (polygonConfirmedRef.current ? 'Polygon terkonfirmasi. Ketuk canvas sekali lagi untuk deselect.' : 'Ketuk untuk menambah titik. Double click untuk confirm polygon.') : 'Gambar area bebas untuk membatasi sapuan Brush dan Eraser.'}</span>
                              <button type="button" onClick={()=>{selectionDraftRef.current=[];polygonLastTapRef.current=null;polygonConfirmedRef.current=false;setSelection([]);}} className="h-9 px-3 rounded-lg bg-white/10">Clear Selection</button>
                            </div>
                            <label className="inline-flex min-h-10 items-center gap-2.5 self-start rounded-lg border border-white/10 bg-white/[0.04] px-3">
                              <input type="checkbox" checked={showTransformControls} onChange={e=>setShowTransformControls(e.target.checked)} className="h-4 w-4 accent-amber-500" />
                              <span>Tampilkan Transform Controls</span>
                            </label>
                          </div>}
                          {activeTool === 'warp' && <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-300"><span>Seret titik kontrol grid untuk mendistorsi gambar seperti mesh warp Live2D.</span><div className="flex gap-2"><button type="button" onClick={()=>setWarpPoints(Array.from({length:25},(_,i)=>({x:warpBounds.x+(i%5)*warpBounds.width/4,y:warpBounds.y+Math.floor(i/5)*warpBounds.height/4})))} className="h-9 px-3 rounded-lg bg-white/10">Reset Mesh</button><button type="button" onClick={applyWarp} className="h-9 px-3 rounded-lg bg-amber-500 text-slate-950 font-bold">Apply Warp</button></div></div>}
                          {activeTool === 'layers' && <div className="space-y-2 text-xs text-slate-300"><div className="flex items-center justify-between"><span className="font-semibold">Texture Layers</span><button type="button" onClick={()=>{if(isLayerDirtyRef.current)saveActiveLayer(true);const id='layer-'+Date.now();const c=document.createElement('canvas');c.width=1024;c.height=1024;const blankUrl=c.toDataURL('image/png');eraserBackupDirtyRef.current=true;isLayerDirtyRef.current=false;setLayers(current=>[...current,{id,name:'Layer '+current.length,dataUrl:blankUrl,visible:true,opacity:1}]);setSelectedLayerId(id);}} className="h-8 px-2.5 rounded-lg bg-sky-500 text-slate-950 font-bold flex items-center gap-1"><Plus className="w-3.5 h-3.5"/> Add Layer</button></div>{layers.slice().reverse().map(layer=><div key={layer.id} className={'flex items-center gap-2 rounded-lg p-2 border '+(selectedLayerId===layer.id?'border-amber-400 bg-amber-500/10':'border-white/10 bg-white/5')}><button type="button" onClick={()=>setLayers(current=>current.map(item=>item.id===layer.id?{...item,visible:!item.visible}:item))} className="p-1">{layer.visible?<Eye className="w-4 h-4"/>:<EyeOff className="w-4 h-4"/>}</button><button type="button" onClick={()=>{if(layer.id!==selectedLayerId&&isLayerDirtyRef.current)saveActiveLayer(true);setSelectedLayerId(layer.id);}} className="flex-1 text-left">{layer.name}</button><input aria-label={'Opacity '+layer.name} type="range" min="0" max="1" step="0.05" value={layer.opacity} onChange={e=>setLayers(current=>current.map(item=>item.id===layer.id?{...item,opacity:Number(e.target.value)}:item))} className="w-20"/><button type="button" disabled={layers.length===1} onClick={()=>{const next=layers.filter(item=>item.id!==layer.id);setLayers(next);if(selectedLayerId===layer.id)setSelectedLayerId(next[0].id);}} className="p-1 text-red-300 disabled:opacity-30"><Trash2 className="w-4 h-4"/></button></div>)}<button type="button" onClick={()=>{if(isLayerDirtyRef.current)saveActiveLayer(true);commitLayers(layers);}} className="h-9 px-3 rounded-lg bg-emerald-500 text-slate-950 font-bold">Apply Layers to Texture</button></div>}
                          {activeTool === 'new' && <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-300">
                            <span>Buat texture PNG transparan baru 1024 × 1024 untuk objek aktif. Texture saat ini akan diganti.</span>
                            <button type="button" onClick={() => importInputRef.current?.click()} className="h-9 px-3 rounded-lg bg-emerald-500 text-slate-950 font-bold">Import Image</button>
                            <input ref={importInputRef} type="file" accept="image/*" className="hidden" onChange={e => { importImageFile(e.target.files?.[0]); e.currentTarget.value=''; }} />
                            <button type="button" onClick={() => {
                              if (!window.confirm('Buat gambar kosong baru dan hubungkan ke Principled BSDF objek aktif (dengan Auto Unwrap)?')) return;
                              createNewImageDatablock();
                            }} className="h-9 px-3 rounded-lg bg-sky-500 text-slate-950 font-bold">Create Image</button>
                          </div>}
                          {activeTool === 'edit' && <div className="flex flex-wrap items-center gap-2 text-xs text-slate-300">
                            <button type="button" onClick={() => {
                              const source=paintCanvasRef.current;if(!source)return;
                              const copy=document.createElement('canvas');copy.width=1024;copy.height=1024;const ctx=copy.getContext('2d');if(!ctx)return;
                              if(selection.length>=3){ctx.beginPath();selection.forEach((p,i)=>i===0?ctx.moveTo(p.x,p.y):ctx.lineTo(p.x,p.y));ctx.closePath();ctx.clip();}
                              ctx.drawImage(source,0,0);setClipboardImage(copy.toDataURL('image/png'));
                            }} className="h-9 px-3 rounded-lg bg-white/10 flex items-center gap-2"><Copy className="w-4 h-4"/> Copy Selection</button>
                            <button type="button" disabled={!clipboardImage} onClick={() => {
                              if(!clipboardImage)return;const img=new Image();img.onload=()=>{const pasted=document.createElement('canvas');pasted.width=1024;pasted.height=1024;const ctx=pasted.getContext('2d');if(!ctx)return;
                                if(selection.length>=3){ctx.beginPath();selection.forEach((p,i)=>i===0?ctx.moveTo(p.x,p.y):ctx.lineTo(p.x,p.y));ctx.closePath();ctx.clip();}
                                ctx.drawImage(img,0,0,1024,1024);const id='layer-paste-'+Date.now();const next=[...layers,{id,name:'Pasted Image',dataUrl:pasted.toDataURL('image/png'),visible:true,opacity:1}];setLayers(next);setSelectedLayerId(id);
                                const output=document.createElement('canvas');output.width=1024;output.height=1024;const out=output.getContext('2d');if(!out)return;let i=0;const draw=()=>{const layer=next.filter(l=>l.visible)[i++];if(!layer){onCommitTexture(activeObject.id,output.toDataURL('image/png'));return;}const image=new Image();image.onload=()=>{out.globalAlpha=layer.opacity;out.drawImage(image,0,0,1024,1024);out.globalAlpha=1;draw();};image.src=layer.dataUrl;};draw();
                              };img.src=clipboardImage;
                            }} className="h-9 px-3 rounded-lg bg-sky-500 text-slate-950 font-bold disabled:opacity-40 flex items-center gap-2"><Clipboard className="w-4 h-4"/> Paste as New Layer</button>
                            <span className="text-slate-500">{selection.length>=3?'Operasi dibatasi area seleksi.':'Belum ada seleksi: operasi menggunakan seluruh gambar.'}</span>
                          </div>}
                          {activeTool === 'shape' && <div className="space-y-3 text-xs text-slate-300">
                <div className="grid grid-cols-4 gap-1.5">
                  {([
                    { id: 'rectangle', label: 'Rect', svg: <rect x="4" y="6" width="16" height="12" stroke="currentColor" strokeWidth="1.8" fill="none" /> },
                    { id: 'roundedRect', label: 'Round', svg: <rect x="4" y="6" width="16" height="12" rx="3.5" stroke="currentColor" strokeWidth="1.8" fill="none" /> },
                    { id: 'ellipse', label: 'Ellipse', svg: <ellipse cx="12" cy="12" rx="8" ry="6" stroke="currentColor" strokeWidth="1.8" fill="none" /> },
                    { id: 'triangle', label: 'Triangle', svg: <polygon points="12,5 20,19 4,19" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" fill="none" /> },
                    { id: 'polygon', label: 'Polygon', svg: <polygon points="12,4 19,8 19,16 12,20 5,16 5,8" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" fill="none" /> },
                    { id: 'star', label: 'Star', svg: <polygon points="12,3.5 14.6,9 20.5,9.7 16,13.8 17.2,19.7 12,16.8 6.8,19.7 8,13.8 3.5,9.7 9.4,9" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" fill="none" /> },
                    { id: 'line', label: 'Line', svg: <line x1="4" y1="19" x2="20" y2="5" stroke="currentColor" strokeWidth="2" strokeLinecap="round" /> },
                    { id: 'arrow', label: 'Arrow', svg: <path d="M4 12h14m0 0l-5-5m5 5l-5 5" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" fill="none" /> },
                  ] as const).map(item => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => setShapeType(item.id)}
                      className={`min-h-12 rounded-lg border flex flex-col items-center justify-center gap-0.5 transition ${shapeType===item.id?'bg-amber-500 text-slate-950 border-amber-400 font-semibold':'bg-white/5 border-white/10 text-slate-200 hover:bg-white/10'}`}
                    >
                      <svg viewBox="0 0 24 24" className="w-5 h-5">{item.svg}</svg>
                      <span className="text-[10px] leading-tight">{item.label}</span>
                    </button>
                  ))}
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  <button type="button" onClick={() => setShapeMode('vector')} className={`h-8 px-2.5 rounded-lg border text-[11px] font-medium ${shapeMode==='vector'?'bg-sky-500 text-slate-950 border-sky-400':'bg-white/5 border-white/10 hover:bg-white/10'}`}>Vector</button>
                  <button type="button" onClick={() => setShapeMode('raster')} className={`h-8 px-2.5 rounded-lg border text-[11px] font-medium ${shapeMode==='raster'?'bg-sky-500 text-slate-950 border-sky-400':'bg-white/5 border-white/10 hover:bg-white/10'}`}>Raster</button>
                  <span className="mx-0.5 h-5 w-px bg-white/10" />
                  <button type="button" onClick={() => setShapeLockAspect(v => !v)} title="Kunci rasio 1:1 / sudut 45° (Shift)" className={`h-8 px-2.5 rounded-lg border text-[11px] flex items-center gap-1 ${shapeLockAspect?'bg-amber-500/20 text-amber-200 border-amber-400/50':'bg-white/5 border-white/10 hover:bg-white/10'}`}>{shapeLockAspect ? <Lock className="w-3.5 h-3.5" /> : <Unlock className="w-3.5 h-3.5" />}<span>1:1</span></button>
                  <button type="button" onClick={() => setShapeFromCenter(v => !v)} title="Gambar dari titik tengah (Alt)" className={`h-8 px-2.5 rounded-lg border text-[11px] ${shapeFromCenter?'bg-amber-500/20 text-amber-200 border-amber-400/50':'bg-white/5 border-white/10 hover:bg-white/10'}`}>Center</button>
                </div>
                <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-2 rounded-lg border border-white/10 bg-white/[0.03] p-2">
                  <div className={`flex items-center gap-2 ${shapeType==='line'?'opacity-40 pointer-events-none':''}`}>
                    <label className="flex items-center gap-1.5 cursor-pointer">
                      <input type="checkbox" checked={shapeFill} onChange={e => setShapeFill(e.target.checked)} />
                      <span>Fill</span>
                    </label>
                    <input
                      type="color"
                      value={resolvedShapeFill}
                      onChange={e => setShapeFillColor(e.target.value)}
                      className="w-7 h-6 rounded border border-white/20 bg-transparent cursor-pointer"
                      aria-label="Warna fill"
                    />
                  </div>
                  <button
                    type="button"
                    title="Tukar warna Fill & Stroke"
                    onClick={() => {
                      const prevF = resolvedShapeFill;
                      const prevS = resolvedShapeStroke;
                      setShapeFillColor(prevS);
                      setShapeStrokeColor(prevF);
                    }}
                    className="h-7 w-7 rounded-md border border-white/10 bg-white/5 hover:bg-white/10 flex items-center justify-center"
                  >
                    <ArrowLeftRight className="w-3.5 h-3.5" />
                  </button>
                  <div className="flex items-center justify-end gap-2">
                    <input
                      type="color"
                      value={resolvedShapeStroke}
                      onChange={e => setShapeStrokeColor(e.target.value)}
                      className="w-7 h-6 rounded border border-white/20 bg-transparent cursor-pointer"
                      aria-label="Warna stroke"
                    />
                    <label className="flex items-center gap-1.5 cursor-pointer">
                      <input type="checkbox" checked={shapeStroke} onChange={e => setShapeStroke(e.target.checked)} />
                      <span>Stroke</span>
                    </label>
                  </div>
                </div>
                {shapeStroke && (
                  <div className="space-y-2">
                    <label className="flex items-center gap-2">
                      <span className="w-14 text-slate-400">Width</span>
                      <input className="touch-slider flex-1" type="range" min="1" max="80" value={shapeStrokeWidth} onChange={e => setShapeStrokeWidth(Number(e.target.value))} />
                      <span className="font-mono w-10 text-right">{shapeStrokeWidth}px</span>
                    </label>
                    <div className="flex items-center gap-1.5">
                      <span className="w-14 text-slate-400">Line</span>
                      {(['solid', 'dashed', 'dotted'] as const).map(style => (
                        <button
                          key={style}
                          type="button"
                          onClick={() => setShapeStrokeDash(style)}
                          className={`flex-1 h-7 rounded border text-[10px] capitalize ${shapeStrokeDash===style?'bg-amber-500/20 text-amber-200 border-amber-400/50':'bg-white/5 border-white/10 hover:bg-white/10'}`}
                        >
                          {style}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
                {shapeType === 'roundedRect' && (
                  <label className="flex items-center gap-2">
                    <span className="w-14 text-slate-400">Radius</span>
                    <input className="touch-slider flex-1" type="range" min="0" max="200" value={shapeCornerRadius} onChange={e => setShapeCornerRadius(Number(e.target.value))} />
                    <span className="font-mono w-10 text-right">{shapeCornerRadius}px</span>
                  </label>
                )}
                {(shapeType === 'polygon' || shapeType === 'star') && (
                  <label className="flex items-center gap-2">
                    <span className="w-14 text-slate-400">{shapeType === 'star' ? 'Points' : 'Sides'}</span>
                    <input className="touch-slider flex-1" type="range" min="3" max="16" value={shapeSides} onChange={e => setShapeSides(Number(e.target.value))} />
                    <span className="font-mono w-10 text-right">{shapeSides}</span>
                  </label>
                )}
                {shapeType === 'star' && (
                  <label className="flex items-center gap-2">
                    <span className="w-14 text-slate-400">Inner</span>
                    <input className="touch-slider flex-1" type="range" min="15" max="85" value={Math.round(shapeInnerRatio * 100)} onChange={e => setShapeInnerRatio(Number(e.target.value) / 100)} />
                    <span className="font-mono w-10 text-right">{Math.round(shapeInnerRatio * 100)}%</span>
                  </label>
                )}
                {!shapeFill && !shapeStroke && (
                  <p className="text-[11px] text-amber-300">Aktifkan minimal Fill atau Stroke agar shape terlihat.</p>
                )}
                <p className="text-[10px] text-slate-500">Seret di dalam kotak untuk geser · Shift: 1:1 / snap 15° · Alt: dari tengah · Enter: konfirmasi · Esc: batal.</p>
              </div>}
              {activeTool === 'info' && <div className="space-y-2 text-xs text-slate-300">
                            <p className="font-semibold text-slate-100">Image Texture nodes yang menggunakan data block ini</p>
                            <p className="font-semibold text-slate-100 pt-2">Image Data Blocks ({imageBlocks.length})</p>
                            <div className="grid grid-cols-1 gap-1.5 max-h-44 overflow-y-auto">
                              {imageBlocks.map(block => {
                                const isOpened = openTabs.some(t => t.id === block.id);
                                return <button key={block.id} type="button" onClick={() => openImageBlock(block)} className={'flex items-center gap-2 rounded-lg border p-2 text-left '+(selectedImageBlockId===block.id?'border-amber-400 bg-amber-500/10':'border-white/10 bg-white/5')}>
                                  <img src={block.dataUrl} alt="" className="w-10 h-10 rounded object-contain bg-black/30"/>
                                  <span className="min-w-0 flex-1">
                                    <span className="flex items-center gap-1.5">
                                      <span className="truncate text-slate-100">{block.name}</span>
                                      {isOpened && <span className="text-[9px] px-1.5 py-0.5 rounded bg-sky-500/20 text-sky-300 shrink-0">Tab</span>}
                                    </span>
                                    <span className="text-[10px] text-slate-500">{block.width} × {block.height}</span>
                                  </span>
                                  <span role="button" aria-label={'Hapus ' + block.name} title="Hapus datablock" onClick={event => { event.stopPropagation(); if (!window.confirm('Hapus image datablock ini?')) return; setImageBlocks(current => current.filter(item => item.id !== block.id)); closeTab(block.id); }} className="p-2 rounded-md text-red-300 hover:bg-red-500/15"><Trash2 className="w-4 h-4"/></span>
                                </button>;
                              })}
                              {!imageBlocks.length && <p className="text-slate-500">Belum ada image data block.</p>}
                            </div>
                            {(() => {
                              const usages = objects.flatMap(object => (object.materialNodes ?? [])
                                .filter(node => node.type === 'imageTexture' && (
                                  (selectedImageBlockId && node.imageBlockId === selectedImageBlockId) ||
                                  (!selectedImageBlockId && selectedLayer && node.imageDataUrl === selectedLayer.dataUrl)
                                ))
                                .map(node => ({ object, node })));
                              return usages.length ? usages.map(({ object, node }) => (
                                <div key={object.id + ':' + node.id} className="flex items-center justify-between gap-2">
                                  <span className="truncate">{object.name} · {node.name}</span>
                                  <span className="text-emerald-300 shrink-0">Image Texture</span>
                                </div>
                              )) : <p className="text-slate-500">Tidak ada Image Texture node yang menggunakan data block ini.</p>;
                            })()}
                          </div>}
                          {activeTool === 'unwrap' && <p className="text-xs text-slate-300">UV map objek aktif dibuat ulang menggunakan Auto Unwrap. Aktifkan UV Lines di header untuk melihat hasilnya.</p>}
                          {activeTool === 'reset' && <p className="text-xs text-slate-300">Reset menghapus texture gambar objek aktif dan kembali menggunakan warna dasar objek.</p>}
                        </div>
          </div>}
          {editorMode === 'paint' && selectionModePickerOpen && (
            <div className="absolute left-3 right-3 sm:left-5 sm:right-auto sm:min-w-[280px] bottom-[72px] z-50 rounded-xl border border-white/15 bg-[#0f141d]/[0.98] p-3 shadow-[0_-12px_32px_rgba(0,0,0,0.55)] space-y-2">
              <div className="text-xs font-bold text-slate-200">Select Tool</div>
              <div className="grid grid-cols-2 gap-2">
                <button type="button" onClick={() => { setSelectionMode('freehand'); setActiveTool('select'); setSelectionModePickerOpen(false); selectionDraftRef.current=[]; setSelection([]); }} className={`h-11 rounded-lg border text-xs font-semibold flex items-center justify-center gap-2 ${selectionMode === 'freehand' ? 'bg-amber-500 text-slate-950 border-amber-400' : 'bg-white/5 text-slate-200 border-white/10'}`}><Lasso className="w-4 h-4"/> Freehand</button>
                <button type="button" onClick={() => { setSelectionMode('polygon'); setActiveTool('select'); setSelectionModePickerOpen(false); selectionDraftRef.current=[]; setSelection([]); }} className={`h-11 rounded-lg border text-xs font-semibold flex items-center justify-center gap-2 ${selectionMode === 'polygon' ? 'bg-amber-500 text-slate-950 border-amber-400' : 'bg-white/5 text-slate-200 border-white/10'}`}><span className="text-base leading-none">⬡</span> Polygon</button>
              </div>
            </div>
          )}
          {editorMode === 'paint' && smearPickerOpen && (
            <div className="absolute left-3 right-3 sm:left-5 sm:right-auto sm:min-w-[320px] bottom-[72px] z-40 rounded-xl border border-white/15 bg-[#0f141d]/[0.98] p-3 shadow-[0_-12px_32px_rgba(0,0,0,0.55)] space-y-2.5">
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setSmearGroupTool('smear');
                    setActiveTool('smear');
                    setSmearPickerOpen(false);
                    setToolSettingsOpen(false);
                  }}
                  aria-pressed={activeTool === 'smear'}
                  className={`h-11 px-3 rounded-lg border text-xs font-bold flex items-center justify-center gap-2 ${
                    activeTool === 'smear'
                      ? 'bg-amber-500 text-slate-950 border-amber-400'
                      : 'bg-white/5 hover:bg-white/10 text-slate-200 border-white/10'
                  }`}>
                  <Fingerprint className="w-4 h-4" />
                  <span>Smear Tool</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setSmearGroupTool('blur');
                    setActiveTool('blur');
                    setSmearPickerOpen(false);
                    setToolSettingsOpen(false);
                  }}
                  aria-pressed={activeTool === 'blur'}
                  className={`h-11 px-3 rounded-lg border text-xs font-bold flex items-center justify-center gap-2 ${
                    activeTool === 'blur'
                      ? 'bg-amber-500 text-slate-950 border-amber-400'
                      : 'bg-white/5 hover:bg-white/10 text-slate-200 border-white/10'
                  }`}>
                  <Droplet className="w-4 h-4" />
                  <span>Blur Tool</span>
                </button>
              </div>
              <div className="space-y-2 border-t border-white/10 pt-2">
                <label className="flex items-center gap-3 text-xs text-slate-300">
                  <span className="w-16 shrink-0">Size</span>
                  <input type="range" min={6} max={64} step={2} value={paintSettings.size}
                    onChange={(e) => onUpdatePaintSettings({ size: parseInt(e.target.value, 10) })} className="touch-slider flex-1 min-w-0" />
                  <span className="w-10 text-right font-mono-num">{paintSettings.size}px</span>
                </label>
                {smearGroupTool === 'smear' ? (
                  <label className="flex items-center gap-3 text-xs text-slate-300">
                    <span className="w-16 shrink-0">Strength</span>
                    <input type="range" min={10} max={95} step={1} value={smearStrength}
                      onChange={(e) => setSmearStrength(parseInt(e.target.value, 10))} className="touch-slider flex-1 min-w-0" />
                    <span className="w-10 text-right font-mono-num">{smearStrength}%</span>
                  </label>
                ) : (
                  <label className="flex items-center gap-3 text-xs text-slate-300">
                    <span className="w-16 shrink-0">Strength</span>
                    <input type="range" min={10} max={100} step={1} value={blurStrength}
                      onChange={(e) => setBlurStrength(parseInt(e.target.value, 10))} className="touch-slider flex-1 min-w-0" />
                    <span className="w-10 text-right font-mono-num">{blurStrength}%</span>
                  </label>
                )}
              </div>
            </div>
          )}
          {editorMode === 'uv' && uvPopover && (
            <div className="shrink-0 bg-[#141a24] border-t border-white/10 px-3 sm:px-5 py-2.5 text-xs text-slate-200">
              {uvPopover === 'relax' && (
                <div className="max-w-2xl mx-auto space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-amber-200 flex items-center gap-1.5">
                      <Waves className="w-3.5 h-3.5" /> Pengaturan Relax UV
                    </span>
                    <button type="button" onClick={() => setUvPopover(null)} className="w-7 h-7 rounded-md bg-white/5 hover:bg-white/10 flex items-center justify-center text-slate-400">
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                  <div className="grid grid-cols-2 gap-1.5">
                    <button
                      type="button"
                      onClick={() => setUvRelaxMode('preserve')}
                      className={`h-8 rounded-lg border text-[11px] font-semibold ${uvRelaxMode === 'preserve' ? 'bg-amber-500 text-slate-950 border-amber-300' : 'bg-white/5 text-slate-300 border-white/10'}`}
                    >
                      Jaga Proporsi 3D
                    </button>
                    <button
                      type="button"
                      onClick={() => setUvRelaxMode('laplacian')}
                      className={`h-8 rounded-lg border text-[11px] font-semibold ${uvRelaxMode === 'laplacian' ? 'bg-amber-500 text-slate-950 border-amber-300' : 'bg-white/5 text-slate-300 border-white/10'}`}
                    >
                      Smooth (Laplacian)
                    </button>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <label className="flex items-center gap-2.5">
                      <span className="w-16 shrink-0 text-slate-400">Strength</span>
                      <input type="range" min={0.1} max={1} step={0.05} value={uvRelaxStrength} onChange={(e) => setUvRelaxStrength(Number(e.target.value))} className="touch-slider flex-1 min-w-0" />
                      <span className="w-10 text-right font-mono-num">{Math.round(uvRelaxStrength * 100)}%</span>
                    </label>
                    <label className="flex items-center gap-2.5">
                      <span className="w-16 shrink-0 text-slate-400">Iterasi</span>
                      <input type="range" min={4} max={80} step={2} value={uvRelaxIterations} onChange={(e) => setUvRelaxIterations(Number(e.target.value))} className="touch-slider flex-1 min-w-0" />
                      <span className="w-10 text-right font-mono-num">{uvRelaxIterations}</span>
                    </label>
                  </div>
                  <div className="flex items-center justify-between gap-2 pt-0.5">
                    <label className="flex items-center gap-2 cursor-pointer select-none">
                      <input type="checkbox" checked={uvRelaxPinBoundary} onChange={(e) => setUvRelaxPinBoundary(e.target.checked)} className="h-4 w-4 accent-amber-400" />
                      <span className="text-slate-300">Kunci pinggiran (Pin Boundary)</span>
                    </label>
                    <button
                      type="button"
                      disabled={!uvReady}
                      onClick={handleRelaxUv}
                      className="h-8 px-3.5 rounded-lg bg-amber-500 hover:bg-amber-400 disabled:opacity-40 text-slate-950 font-bold"
                    >
                      Terapkan Relax
                    </button>
                  </div>
                </div>
              )}
              {uvPopover === 'repack' && (
                <div className="max-w-2xl mx-auto space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-sky-200 flex items-center gap-1.5">
                      <LayoutGrid className="w-3.5 h-3.5" /> Pengaturan Repack UV
                    </span>
                    <button type="button" onClick={() => setUvPopover(null)} className="w-7 h-7 rounded-md bg-white/5 hover:bg-white/10 flex items-center justify-center text-slate-400">
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                  <label className="flex items-center gap-2.5">
                    <span className="w-20 shrink-0 text-slate-400">Padding</span>
                    <input type="range" min={0} max={0.1} step={0.005} value={uvRepackPadding} onChange={(e) => setUvRepackPadding(Number(e.target.value))} className="touch-slider flex-1 min-w-0" />
                    <span className="w-12 text-right font-mono-num">{(uvRepackPadding * 100).toFixed(1)}%</span>
                  </label>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-4">
                      <label className="flex items-center gap-2 cursor-pointer select-none">
                        <input type="checkbox" checked={uvRepackNormalize} onChange={(e) => setUvRepackNormalize(e.target.checked)} className="h-4 w-4 accent-sky-400" />
                        <span className="text-slate-300">Samakan densitas texel</span>
                      </label>
                      <label className="flex items-center gap-2 cursor-pointer select-none">
                        <input type="checkbox" checked={uvRepackRotate} onChange={(e) => setUvRepackRotate(e.target.checked)} className="h-4 w-4 accent-sky-400" />
                        <span className="text-slate-300">Auto rotasi island</span>
                      </label>
                    </div>
                    <button
                      type="button"
                      disabled={!uvReady}
                      onClick={handleRepackUv}
                      className="h-8 px-3.5 rounded-lg bg-sky-500 hover:bg-sky-400 disabled:opacity-40 text-slate-950 font-bold"
                    >
                      Repack Sekarang
                    </button>
                  </div>
                </div>
              )}
              {uvPopover === 'unwrap' && (
                <div className="max-w-2xl mx-auto space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-emerald-200 flex items-center gap-1.5">
                      <Scissors className="w-3.5 h-3.5" /> Opsi Auto Unwrap
                    </span>
                    <button type="button" onClick={() => setUvPopover(null)} className="w-7 h-7 rounded-md bg-white/5 hover:bg-white/10 flex items-center justify-center text-slate-400">
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                  <label className="flex items-start gap-2.5 cursor-pointer select-none rounded-lg bg-white/[0.03] border border-white/10 p-2.5">
                    <input
                      type="checkbox"
                      checked={uvStrictSeamOnly}
                      onChange={(e) => setUvStrictSeamOnly(e.target.checked)}
                      className="h-4 w-4 mt-0.5 shrink-0 accent-emerald-400"
                    />
                    <span className="flex flex-col leading-snug">
                      <span className="text-slate-100 font-semibold">Hanya potong di Seam (tanpa potongan lain)</span>
                      <span className="text-[11px] text-slate-400">
                        Semua edge selain Mark Seam dijaga tetap tersambung (welded). Jika mati, algoritma lama tetap dipakai.
                      </span>
                    </span>
                  </label>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] text-slate-400">
                      {uvSeamEdgeKeys.size > 0
                        ? `${uvSeamEdgeKeys.size} seam aktif terdeteksi`
                        : 'Belum ada Mark Seam di Edge Group'}
                    </span>
                    <button
                      type="button"
                      onClick={() => onAutoUnwrap({ strictSeamOnly: uvStrictSeamOnly })}
                      className="h-8 px-3.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold"
                    >
                      Unwrap Sekarang
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          {editorMode === 'uv' ? (
            <footer className="shrink-0 bg-[#11151d] border-t border-white/10 px-3 sm:px-5 pt-2 pb-[max(10px,env(safe-area-inset-bottom))]">
              <div className="flex items-center gap-1.5 overflow-x-auto overscroll-x-contain whitespace-nowrap no-scrollbar pb-1 touch-pan-x">
                {([
                  { id: 'island', label: 'Island' },
                  { id: 'face', label: 'Face' },
                  { id: 'vertex', label: 'Vertex' },
                ] as { id: UvSelectMode; label: string }[]).map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => {
                      setUvSelectMode(m.id);
                      setUvSelectedFaceIds(new Set());
                      setUvSelectedVertexKeys(new Set());
                    }}
                    aria-pressed={uvSelectMode === m.id}
                    className={`h-10 shrink-0 px-3 rounded-lg text-xs font-semibold flex items-center gap-1.5 border ${
                      uvSelectMode === m.id
                        ? 'bg-amber-500 text-slate-950 border-amber-400'
                        : 'bg-white/5 text-slate-300 border-white/10 hover:bg-white/10'
                    }`}
                  >
                    <BoxSelect className="w-3.5 h-3.5" />
                    <span>{m.label}</span>
                  </button>
                ))}

                <div className="h-6 w-px bg-white/10 shrink-0 mx-0.5" />

                <button
                  type="button"
                  disabled={!uvReady}
                  onClick={() => {
                    if (uvSelectMode === 'vertex') {
                      const next = new Set<string>();
                      for (const isl of extractUvIslands(activeObject.mesh)) {
                        for (const n of isl.nodes) next.add(`n:${isl.id}:${n.id}`);
                      }
                      setUvSelectedVertexKeys(next);
                    } else {
                      setUvSelectedFaceIds(new Set(activeObject.mesh.faces.map((f) => f.id)));
                    }
                  }}
                  className="h-10 shrink-0 px-2.5 rounded-lg text-xs font-semibold border border-white/10 bg-white/5 text-slate-200 hover:bg-white/10 disabled:opacity-40"
                >
                  Semua
                </button>
                <button
                  type="button"
                  disabled={uvSelectedFaceIds.size === 0 && uvSelectedVertexKeys.size === 0}
                  onClick={() => {
                    setUvSelectedFaceIds(new Set());
                    setUvSelectedVertexKeys(new Set());
                  }}
                  className="h-10 shrink-0 px-2.5 rounded-lg text-xs font-semibold border border-white/10 bg-white/5 text-slate-300 hover:bg-white/10 disabled:opacity-40"
                >
                  Batal
                </button>

                <div className="h-6 w-px bg-white/10 shrink-0 mx-0.5" />

                <div className="flex items-center shrink-0 rounded-lg border border-amber-400/40 bg-amber-500/15 overflow-hidden">
                  <button
                    type="button"
                    disabled={!uvReady}
                    onClick={handleRelaxUv}
                    className="h-10 px-3 text-xs font-semibold text-amber-100 hover:bg-amber-500/20 disabled:opacity-40 flex items-center gap-1.5"
                  >
                    <Waves className="w-4 h-4" />
                    <span>Relax UV</span>
                  </button>
                  <button
                    type="button"
                    title="Pengaturan Relax UV"
                    onClick={() => setUvPopover((v) => (v === 'relax' ? null : 'relax'))}
                    className={`h-10 w-8 border-l border-amber-400/30 flex items-center justify-center ${
                      uvPopover === 'relax' ? 'bg-amber-500 text-slate-950' : 'text-amber-200 hover:bg-amber-500/20'
                    }`}
                  >
                    <SlidersHorizontal className="w-3.5 h-3.5" />
                  </button>
                </div>

                <div className="flex items-center shrink-0 rounded-lg border border-sky-400/40 bg-sky-500/15 overflow-hidden">
                  <button
                    type="button"
                    disabled={!uvReady}
                    onClick={handleRepackUv}
                    className="h-10 px-3 text-xs font-semibold text-sky-100 hover:bg-sky-500/20 disabled:opacity-40 flex items-center gap-1.5"
                  >
                    <LayoutGrid className="w-4 h-4" />
                    <span>Repack UV</span>
                  </button>
                  <button
                    type="button"
                    title="Pengaturan Repack UV"
                    onClick={() => setUvPopover((v) => (v === 'repack' ? null : 'repack'))}
                    className={`h-10 w-8 border-l border-sky-400/30 flex items-center justify-center ${
                      uvPopover === 'repack' ? 'bg-sky-500 text-slate-950' : 'text-sky-200 hover:bg-sky-500/20'
                    }`}
                  >
                    <SlidersHorizontal className="w-3.5 h-3.5" />
                  </button>
                </div>

                <div className="flex items-center shrink-0 rounded-lg border border-emerald-400/40 bg-emerald-500/15 overflow-hidden">
                  <button
                    type="button"
                    onClick={() => onAutoUnwrap({ strictSeamOnly: uvStrictSeamOnly })}
                    className="h-10 px-3 text-xs font-semibold text-emerald-100 hover:bg-emerald-500/20 flex items-center gap-1.5"
                  >
                    <Sparkles className="w-4 h-4" />
                    <span>Auto Unwrap</span>
                  </button>
                  <button
                    type="button"
                    title="Opsi Auto Unwrap (Seam Ketat)"
                    onClick={() => setUvPopover((v) => (v === 'unwrap' ? null : 'unwrap'))}
                    className={`h-10 w-8 border-l border-emerald-400/30 flex items-center justify-center ${
                      uvPopover === 'unwrap' ? 'bg-emerald-500 text-slate-950' : 'text-emerald-200 hover:bg-emerald-500/20'
                    }`}
                  >
                    <SlidersHorizontal className="w-3.5 h-3.5" />
                  </button>
                </div>

                <button
                  type="button"
                  onClick={() => setUvStrictSeamOnly((v) => !v)}
                  aria-pressed={uvStrictSeamOnly}
                  title="Jangan potong UV kecuali di bagian Mark Seam"
                  className={`h-10 shrink-0 px-3 rounded-lg text-xs font-semibold border flex items-center gap-1.5 ${
                    uvStrictSeamOnly
                      ? 'bg-rose-500/25 border-rose-400/60 text-rose-100'
                      : 'bg-white/5 border-white/10 text-slate-300 hover:bg-white/10'
                  }`}
                >
                  <Scissors className="w-3.5 h-3.5" />
                  <span>Hanya di Seam</span>
                </button>

                <div className="h-6 w-px bg-white/10 shrink-0 mx-0.5" />

                <button type="button" disabled={!uvReady} onClick={() => handleQuickUvTransform('rotateNeg90')} title="Putar -90°" className="h-10 shrink-0 px-2.5 rounded-lg border border-white/10 bg-white/5 hover:bg-white/10 disabled:opacity-40 text-xs text-slate-200 flex items-center gap-1">
                  <RotateCcw className="w-3.5 h-3.5" /><span>-90°</span>
                </button>
                <button type="button" disabled={!uvReady} onClick={() => handleQuickUvTransform('rotate90')} title="Putar +90°" className="h-10 shrink-0 px-2.5 rounded-lg border border-white/10 bg-white/5 hover:bg-white/10 disabled:opacity-40 text-xs text-slate-200 flex items-center gap-1">
                  <RotateCw className="w-3.5 h-3.5" /><span>+90°</span>
                </button>
                <button type="button" disabled={!uvReady} onClick={() => handleQuickUvTransform('flipU')} title="Balik Horizontal (U)" className="h-10 shrink-0 px-2.5 rounded-lg border border-white/10 bg-white/5 hover:bg-white/10 disabled:opacity-40 text-xs text-slate-200 flex items-center gap-1">
                  <FlipHorizontal2 className="w-3.5 h-3.5" /><span>Flip U</span>
                </button>
                <button type="button" disabled={!uvReady} onClick={() => handleQuickUvTransform('flipV')} title="Balik Vertikal (V)" className="h-10 shrink-0 px-2.5 rounded-lg border border-white/10 bg-white/5 hover:bg-white/10 disabled:opacity-40 text-xs text-slate-200 flex items-center gap-1">
                  <FlipVertical2 className="w-3.5 h-3.5" /><span>Flip V</span>
                </button>
                <button type="button" disabled={!uvReady} onClick={() => handleQuickUvTransform('center')} title="Tengahkan UV" className="h-10 shrink-0 px-2.5 rounded-lg border border-white/10 bg-white/5 hover:bg-white/10 disabled:opacity-40 text-xs text-slate-200">
                  Center
                </button>
              </div>
            </footer>
          ) : (
            <footer className="shrink-0 bg-[#11151d] border-t border-white/10 px-3 sm:px-5 pt-2 pb-[max(10px,env(safe-area-inset-bottom))] space-y-2">
              <div className="flex items-center gap-1.5 overflow-x-auto overscroll-x-contain whitespace-nowrap no-scrollbar pb-1 touch-pan-x">
                {([
                  { id: 'move', label: 'Pilih', icon: <MousePointer2 className="w-4 h-4" /> },
                  { id: 'brush', label: 'Brush', icon: <Brush className="w-4 h-4" /> },
                  { id: 'eraser', label: 'Eraser', icon: <Eraser className="w-4 h-4" /> },
                  { id: 'picker', label: 'Picker', icon: <Pipette className="w-4 h-4" /> },
                  { id: 'fill', label: 'Fill', icon: <PaintBucket className="w-4 h-4" /> },
                  { id: 'select', label: selectionMode === 'polygon' ? 'Polygon Select' : 'Freehand Select', icon: <Lasso className="w-4 h-4" />, isSelectGroup: true },
                  {
                    id: smearGroupTool,
                    label: smearGroupTool === 'blur' ? 'Blur' : 'Smear',
                    icon: smearGroupTool === 'blur' ? <Droplet className="w-4 h-4" /> : <Fingerprint className="w-4 h-4" />,
                    isSmearGroup: true,
                  },
                  { id: 'shape', label: 'Shape', icon: <Shapes className="w-4 h-4" /> },
                  { id: 'line', label: 'Line', icon: <PenLine className="w-4 h-4" /> },
                  { id: 'ruler', label: 'Ruler', icon: <Ruler className="w-4 h-4" /> },
                  { id: 'warp', label: 'Warp', icon: <Move3d className="w-4 h-4" /> },
                  { id: 'layers', label: 'Layers', icon: <Layers className="w-4 h-4" /> },
                  { id: 'new', label: 'New Image', icon: <ImagePlus className="w-4 h-4" /> },
                  { id: 'edit', label: 'Edit', icon: <Copy className="w-4 h-4" /> },
                  { id: 'info', label: 'Info', icon: <Info className="w-4 h-4" /> },
                  { id: 'unwrap', label: 'Auto Unwrap', icon: <Sparkles className="w-4 h-4" /> },
                  { id: 'reset', label: 'Reset', icon: <RotateCcw className="w-4 h-4" /> },
                ] as { id: typeof activeTool; label: string; icon: React.ReactNode; isSmearGroup?: boolean; isSelectGroup?: boolean }[]).map((tool) => {
                  const isActive = tool.id === 'ruler'
                    ? rulersVisible
                    : tool.isSmearGroup
                      ? activeTool === 'smear' || activeTool === 'blur'
                      : activeTool === tool.id;
                  return (
                  <button key={tool.isSmearGroup ? 'smear-group' : tool.id} type="button"
                    title={tool.id === 'ruler' ? 'Tap untuk tampilkan/sembunyikan Ruler, tahan untuk pengaturan' : tool.isSmearGroup ? 'Tap untuk memakai, tahan untuk memilih Smear / Blur' : tool.isSelectGroup ? 'Tap untuk memakai, tahan untuk memilih jenis seleksi' : undefined}
                    onPointerDown={() => {
                      toolHoldTriggeredRef.current = false;
                      if (toolHoldTimerRef.current) clearTimeout(toolHoldTimerRef.current);
                      toolHoldTimerRef.current = setTimeout(() => {
                        toolHoldTriggeredRef.current = true;
                        if (tool.id === 'ruler') {
                          setRulersVisible(true);
                          setRulerSettingsOpen(true);
                        } else if (tool.isSmearGroup) {
                          setToolSettingsOpen(false);
                          setSmearPickerOpen(true);
                        } else if (tool.isSelectGroup) {
                          setToolSettingsOpen(false);
                          setSmearPickerOpen(false);
                          setSelectionModePickerOpen(true);
                        } else {
                          setSmearPickerOpen(false);
                          setActiveTool(tool.id);
                          setToolSettingsOpen(tool.id !== 'line');
                        }
                      }, 400);
                    }}
                    onPointerUp={() => {
                      if (toolHoldTimerRef.current) clearTimeout(toolHoldTimerRef.current);
                      toolHoldTimerRef.current = null;
                    }}
                    onPointerLeave={() => {
                      if (toolHoldTimerRef.current) clearTimeout(toolHoldTimerRef.current);
                      toolHoldTimerRef.current = null;
                    }}
                    onContextMenu={event => event.preventDefault()}
                    onClick={() => {
                      if (toolHoldTriggeredRef.current) {
                        toolHoldTriggeredRef.current = false;
                        return;
                      }
                      if (tool.id === 'ruler') {
                        setSmearPickerOpen(false);
                        setSelectionModePickerOpen(false);
                        setRulersVisible(prev => {
                          const next = !prev;
                          if (!next) setRulerSettingsOpen(false);
                          return next;
                        });
                        return;
                      }
                      setSmearPickerOpen(false);
                      setSelectionModePickerOpen(false);
                      setToolSettingsOpen(false);
                      if(activeTool==='line'&&tool.id!=='line'){setLineDraft(null);lineDragRef.current=null;clearShapePreview();}
                      if(activeTool==='shape'&&tool.id!=='shape'){setPendingShape(null);shapeDragRef.current=null;shapeTransformDragRef.current=null;clearShapePreview();}
                      setActiveTool(tool.id);
                      if (tool.id === 'brush' || tool.id === 'eraser' || tool.id === 'fill') onUpdatePaintSettings({ tool: tool.id });
                      if (tool.id === 'unwrap') onAutoUnwrap({ strictSeamOnly: uvStrictSeamOnly });
                      if (tool.id === 'warp') startWarp();
                      if (tool.id === 'reset' && window.confirm('Reset texture objek ini?')) onResetTexture(activeObject.id);
                    }}
                    aria-pressed={isActive}
                    className={`h-10 shrink-0 px-3 rounded-lg text-xs font-semibold flex items-center gap-1.5 border ${isActive ? 'bg-amber-500 text-slate-950 border-amber-400' : 'bg-white/5 text-slate-300 border-white/10'}`}>
                    {tool.icon}<span>{tool.label}</span>
                  </button>
                  );
                })}
              </div>

            </footer>
          )}
        </div>
      )}
    </>
  );
};
