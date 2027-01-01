import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowUpFromLine,
  Bone,
  Box,
  Brush,
  Check,
  ChevronDown,
  ChevronUp,
  Circle,
  Copy,
  Crosshair,
  Grid3x3,
  Sparkles,
  Film,
  FlipHorizontal2,
  Folder,
  GitBranch,
  GitCompareArrows,
  HelpCircle,
  Image,
  Layers,
  Link2,
  MoreHorizontal,
  Palette,
  Maximize2,
  MinusCircle,
  MousePointer,
  Move,
  MoveHorizontal,
  PenTool,
  PieChart,
  Plus,
  PlusCircle,
  Puzzle,
  RotateCw,
  Route,
  Scissors,
  Settings,
  SquareDashedMousePointer,
  SlidersHorizontal,
  Spline,
  SplitSquareVertical,
  Trash2,
  Terminal,
  Users,
  Lock,
  Unlock,
  Eraser,
  Waves,
  X,
} from 'lucide-react';
import {
  ActiveBridgeSession,
  ActiveLoopCutSession,
  ActivePieSession,
  ArmatureData,
  BasicTransformMode,
  BridgeSettings,
  CursorSelectionSettings,
  CursorTrackingMode,
  EdgeGroup,
  FaceGroup,
  LoopCutSettings,
  ObjectGroup,
  PieToolSettings,
  RigSelection,
  SceneCollection,
  SceneObject,
  SelectionMode,
  SelectionToolMode,
  SmearSettings,
  ProportionalEditingSettings,
  SubdivideToolSettings,
  TransformMode,
  VertexDisplaySettings,
  VertexGroup,
  VertexGroupCollection,
} from '../engine/types';
import { PROPORTIONAL_FALLOFF_META } from '../engine/proportionalEditing';
import {
  DEFAULT_LOOP_TOOLS_SETTINGS,
  FillHoleMethod,
  FlattenPlaneMode,
  LoopToolsAction,
  LoopToolsSettings,
} from '../engine/loopTools';
import { SmoothToolOptions } from '../engine/meshModifiers';
import { BezierPenTool, CurveLoftOptions } from '../engine/curveEngine';
import { CurveSkinPenTool } from '../engine/curveSkinEngine';
import { HideVolumeMode } from '../engine/hideVolume';
import {
  CurveBoundsConfig,
  CurveBoundPickTarget,
  countAssignedBoundCurves,
} from '../engine/curveBounds';
import { CurveBoundsPicker } from './CurveBoundsPicker';
import { CurveLoftSection } from './CurveLoftSection';
import { EditorAddonsState } from '../addons/types';
import { SlideSession } from '../engine/slideTool';
import { SequenceStepEdit } from './SequenceStepEdit';
import { CollectionTreeView } from './CollectionTreeView';
import { VertexGroupsPanel } from './VertexGroupsPanel';
import { EdgeGroupsPanel } from './EdgeGroupsPanel';
import { FaceGroupsPanel } from './FaceGroupsPanel';
import { DrawerTab } from './DrawerPanels';
import { Tabs } from './Tabs';
import { RadioGroup } from './RadioGroup';
import { GestureEditorPanel } from './GestureEditorPanel';
import { GestureTemplate } from '../engine/gestureEngine';
import type { EditorScriptDefinition } from '../scripts/types';

export type ToolSettingsTab = 'transform' | 'select' | 'smear' | 'extrude' | 'bridge' | 'loopCut' | 'subdivide' | 'bevel' | 'inset' | 'slide' | 'pie' | 'gesture' | 'vertex' | 'delete' | 'more';

const LONG_PRESS_MS = 420;
const MOVE_CANCEL_PX = 8;

interface BottomDockProps {
  selectionMode: SelectionMode;
  pendingTransformMode: 'translate' | 'rotate' | 'scale' | 'extrude' | null;
  selectionToolMode: SelectionToolMode;
  cursorSelectionSettings: CursorSelectionSettings;
  selectionOnlyVisible: boolean;
  transformMode: TransformMode;
  comboTransformModes: BasicTransformMode[];
  fixedViewportController: boolean;
  onToggleFixedViewportController: () => void;
  multiSelect: boolean;
  loopSelect: boolean;
  activeDrawer: DrawerTab | null;
  materialWorkspaceOpen: boolean;
  onOpenMaterialWorkspace: () => void;
  geometryWorkspaceOpen?: boolean;
  onOpenGeometryWorkspace?: () => void;
  helpOpen?: boolean;
  onOpenHelp?: () => void;
  activeModifierCount: number;
  activeConstraintCount?: number;
  armatureCount: number;
  animTrackCount: number;
  enabledAddonCount: number;
  paintEnabled: boolean;
  refCount: number;
  hasSelection: boolean;
  deleteBrushMode: boolean;
  canDeleteObject: boolean;
  openToolSettings: ToolSettingsTab | null;
  bridgeSession: ActiveBridgeSession | null;
  bridgeSettings: BridgeSettings;
  loopCutPickMode: boolean;
  loopCutSession: ActiveLoopCutSession | null;
  loopCutSettings: LoopCutSettings;
  subdivSettings: SubdivideToolSettings;
  bevelAmount: number;
  bevelSegments: number;
  bevelGesturePhase: 'idle' | 'width' | 'segments';
  insetAmount: number;
  pieSettings?: PieToolSettings;
  pieSession?: ActivePieSession | null;
  onStartPie?: () => void;
  onUpdatePieSettings?: (patch: Partial<PieToolSettings>) => void;
  onUpdatePieAngle?: (angleDeg: number) => void;
  onCyclePieHinge?: () => void;
  onApplyPie?: () => void;
  onCancelPie?: () => void;
  extrudeCurveBounds?: CurveBoundsConfig;
  onUpdateExtrudeCurveBounds?: (next: CurveBoundsConfig) => void;
  curveBoundPickTarget?: CurveBoundPickTarget | null;
  onStartCurveBoundPick?: (target: CurveBoundPickTarget) => void;
  onCancelCurveBoundPick?: () => void;
  smearSettings: SmearSettings;
  proportionalEditing: ProportionalEditingSettings;
  onUpdateProportionalEditing: (patch: Partial<ProportionalEditingSettings>) => void;
  vertexDisplay: VertexDisplaySettings;
  vertexGroups: VertexGroup[];
  vertexGroupCollections: VertexGroupCollection[];
  activeVertexGroupCollectionId: string | undefined;
  vertexGroupNewVertexTarget: string;
  onVertexGroupNewVertexTargetChange: (targetId: string) => void;
  onActiveVertexGroupCollectionChange: (collectionId: string | undefined) => void;
  onCreateVertexGroupCollection: (name: string, parentCollectionId?: string) => void;
  onToggleVertexGroupCollectionCollapsed: (collectionId: string) => void;
  onDeleteVertexGroupCollection: (collectionId: string) => void;
  onMoveVertexGroupToCollection: (groupId: string, collectionId: string | undefined) => void;
  selectedVertexCount: number;
  selectedEdgeCount: number;
  selectedFaceCount: number;
  onFlipActiveObject: (axis: 'x' | 'y' | 'z', mode: 'flip' | 'mirrorCopy') => void;
  onDuplicateActiveObject: () => void;
  onDuplicateComponents: (kind: 'face' | 'edge' | 'vertex') => void;
  onCreateVertexGroup: (name: string, parentGroupId?: string, collectionId?: string) => void;
  onToggleVertexGroupVisibility: (groupId: string) => void;
  onToggleVertexGroupLock: (groupId: string) => void;
  onToggleVertexGroupExclusive: (groupId: string) => void;
  onAssignSelectedToGroup: (groupId: string) => void;
  edgeGroups?: EdgeGroup[];
  onCreateEdgeGroup?: (name: string, options?: { markSeam?: boolean; markCrease?: boolean }) => void;
  onUpdateEdgeGroup?: (groupId: string, patch: Partial<EdgeGroup>) => void;
  onDeleteEdgeGroup?: (groupId: string) => void;
  onAssignSelectedEdgesToGroup?: (groupId: string) => void;
  onRemoveSelectedEdgesFromGroup?: (groupId: string) => void;
  onSelectEdgeGroupEdges?: (groupId: string) => void;
  faceGroups?: FaceGroup[];
  onCreateFaceGroup?: (name: string, color?: string) => void;
  onUpdateFaceGroup?: (groupId: string, patch: Partial<FaceGroup>) => void;
  onDeleteFaceGroup?: (groupId: string) => void;
  onAssignSelectedFacesToGroup?: (groupId: string) => void;
  onRemoveSelectedFacesFromGroup?: (groupId: string) => void;
  onSelectFaceGroupFaces?: (groupId: string) => void;
  onRunUvUnwrap?: () => void;
  editorScripts: EditorScriptDefinition[];
  onRunEditorScript: (scriptId: string) => void;
  objects: SceneObject[];
  collections: SceneCollection[];
  objectGroups?: ObjectGroup[];
  armatures?: ArmatureData[];
  activeObjectId: string | undefined;
  selectedObjectIds?: string[];
  activeArmatureId?: string | null;
  rigSelection?: RigSelection;
  addonsState: EditorAddonsState;
  onSelectObject: (id: string, options?: { multi?: boolean; fromOutliner?: boolean }) => void;
  onUpdateObject: (id: string, patch: Partial<SceneObject>) => void;
  onDeleteObjectById: (id: string) => void;
  onSelectArmature?: (id: string) => void;
  onSelectBone?: (armatureId: string, boneId: string) => void;
  onToggleArmatureVisibility?: (id: string) => void;
  onDeleteArmature?: (id: string) => void;
  onMoveArmatureToCollection?: (armatureId: string, collectionId: string | undefined) => void;
  onToggleArmatureCollection?: (armatureId: string, collectionId: string) => void;
  onToggleArmatureMultiCollection?: (armatureId: string) => void;
  onSetObjectParent: (childId: string, parentId: string | undefined) => void;
  onMakeSelectedChildren?: () => void;
  onClearSelectedParent?: () => void;
  editTransformPoint?: boolean;
  onToggleEditTransformPoint?: () => void;
  onCenterTransformPoint?: () => void;
  onMoveObjectToCollection: (objectId: string, collectionId: string | undefined) => void;
  onToggleObjectCollection: (objectId: string, collectionId: string) => void;
  onToggleObjectMultiCollection: (objectId: string) => void;
  onCreateCollection: (name: string, parentCollectionId?: string) => void;
  onToggleCollectionVisibility: (collectionId: string) => void;
  onToggleCollectionCollapsed: (collectionId: string) => void;
  onDeleteCollection: (collectionId: string) => void;
  onCreateObjectGroup?: (name: string) => void;
  onToggleObjectGroupVisibility?: (groupId: string) => void;
  onToggleObjectGroupCollapsed?: (groupId: string) => void;
  onDeleteObjectGroup?: (groupId: string) => void;
  selectedGroupId?: string | null;
  onSelectGroup?: (groupId: string) => void;
  onAssignObjectToGroup?: (objectId: string, groupId: string | undefined) => void;
  onAssignArmatureToGroup?: (armatureId: string, groupId: string | undefined) => void;
  onChangeTransformMode: (m: TransformMode) => void;
  onSetComboTransformModes: (modes: BasicTransformMode[], primary?: BasicTransformMode) => void;
  onChangeSelectionToolMode: (mode: SelectionToolMode) => void;
  onUpdateCursorSelectionSettings: (patch: Partial<CursorSelectionSettings>) => void;
  onToggleSelectionOnlyVisible: () => void;
  onOpenToolSettings: (tab: ToolSettingsTab | null) => void;
  onUpdateSmearSettings: (patch: Partial<SmearSettings>) => void;
  onUpdateVertexDisplay: (patch: Partial<VertexDisplaySettings>) => void;
  onUpdateBridgeSettings: (patch: Partial<BridgeSettings>) => void;
  onUpdateLoopCutSettings: (patch: Partial<LoopCutSettings>) => void;
  onUpdateSubdivSettings: (patch: Partial<SubdivideToolSettings>) => void;
  onUpdateBevelAmount: (value: number) => void;
  onUpdateBevelSegments: (value: number) => void;
  onUpdateInsetAmount: (value: number) => void;
  onBevel: () => void;
  onCancelBevel?: () => void;
  onInset: () => void;
  onApplySmoothTool?: (options: SmoothToolOptions) => void;
  slideSession: SlideSession | null;
  onStartSlide: () => void;
  onUpdateSlide: (patch: Partial<Pick<SlideSession, 'factor' | 'clamp' | 'even' | 'railIndex'>>) => void;
  onCommitSlide: () => void;
  onCancelSlide: () => void;
  onToggleMultiSelect: () => void;
  onToggleLoopSelect: () => void;
  onSelectEdgeRing: () => void;
  onSelectEdgeLoop: () => void;
  onStartBridge: () => void;
  onStartLoopCut: () => void;
  onSubdivide: () => void;
  onDeleteSelected: () => void;
  onAddChildBone?: () => void;
  onDissolveVertices: () => void;
  onDissolveEdges: () => void;
  onStartDeleteBrush: () => void;
  onStopDeleteBrush: () => void;
  onDeleteObject: () => void;
  onToggleDrawer: (tab: DrawerTab) => void;
  onCloseDrawer: () => void;
  onUpdateBridge: (segments: number, twist: number, bulge: number) => void;
  onCommitBridge: () => void;
  onCancelBridge: () => void;
  onUpdateLoopCut: (slide: number, cuts: number) => void;
  onCommitLoopCut: () => void;
  onCancelLoopCut: () => void;
  loopToolsSettings?: LoopToolsSettings;
  onUpdateLoopToolsSettings?: (patch: Partial<LoopToolsSettings>) => void;
  onRunLoopTool?: (action: LoopToolsAction) => void;
  onFillHoles?: (method: FillHoleMethod, allHolesIfEmpty: boolean) => void;
  onLimitedDissolve?: (options: {
    maxAngleDeg: number;
    dissolveVertices: boolean;
    delimitSeam: boolean;
    delimitCrease: boolean;
  }) => void;
  onLoftCurves?: (curveIds: string[], options: CurveLoftOptions) => void;
  onStartDrawCurve?: () => void;
  hideVolumeMode?: HideVolumeMode;
  onSetHideVolumeMode?: (mode: HideVolumeMode) => void;
  curveEditActive?: boolean;
  activeCurveType?: 'catmull' | 'bezier' | 'poly';
  bezierPenTool?: BezierPenTool;
  onChangeBezierPenTool?: (tool: BezierPenTool) => void;
  onConvertActiveCurveToBezier?: () => void;
  onExitCurveEdit?: () => void;
  onAddCurveSkin?: () => void;
  curveSkinEditActive?: boolean;
  curveSkinPenTool?: CurveSkinPenTool;
  onChangeCurveSkinPenTool?: (tool: CurveSkinPenTool) => void;
  gestureModeActive?: boolean;
  onToggleGestureMode?: () => void;
  gestureTemplates?: GestureTemplate[];
  gestureSmartSnap?: boolean;
  onToggleGestureSmartSnap?: () => void;
  onSaveGestureTemplate?: (template: GestureTemplate) => void;
  onToggleGestureTemplateEnabled?: (id: string) => void;
  onDeleteGestureTemplate?: (id: string) => void;
  onResetGestureTemplates?: () => void;
  children?: React.ReactNode;
}

export const BottomDock: React.FC<BottomDockProps> = ({
  selectionMode,
  pendingTransformMode,
  selectionToolMode,
  cursorSelectionSettings,
  selectionOnlyVisible,
  transformMode,
  comboTransformModes,
  fixedViewportController,
  onToggleFixedViewportController,
  multiSelect,
  loopSelect,
  activeDrawer,
  materialWorkspaceOpen,
  onOpenMaterialWorkspace,
  geometryWorkspaceOpen = false,
  onOpenGeometryWorkspace,
  helpOpen = false,
  onOpenHelp,
  activeModifierCount,
  activeConstraintCount = 0,
  armatureCount,
  animTrackCount,
  enabledAddonCount,
  paintEnabled,
  refCount,
  hasSelection,
  deleteBrushMode,
  canDeleteObject,
  openToolSettings,
  bridgeSession,
  bridgeSettings,
  loopCutPickMode,
  loopCutSession,
  loopCutSettings,
  subdivSettings,
  bevelAmount,
  bevelSegments,
  bevelGesturePhase,
  insetAmount,
  onUpdateBevelAmount,
  onUpdateBevelSegments,
  onUpdateInsetAmount,
  onBevel,
  onCancelBevel,
  onInset,
  onApplySmoothTool,
  slideSession,
  onStartSlide,
  onUpdateSlide,
  onCommitSlide,
  onCancelSlide,
  pieSettings,
  pieSession,
  onStartPie,
  onUpdatePieSettings,
  onUpdatePieAngle,
  onCyclePieHinge,
  onApplyPie,
  onCancelPie,
  extrudeCurveBounds,
  onUpdateExtrudeCurveBounds,
  curveBoundPickTarget,
  onStartCurveBoundPick,
  onCancelCurveBoundPick,
  smearSettings,
  proportionalEditing,
  onUpdateProportionalEditing,
  vertexDisplay,
  vertexGroups,
  vertexGroupCollections,
  activeVertexGroupCollectionId,
  vertexGroupNewVertexTarget,
  onVertexGroupNewVertexTargetChange,
  onActiveVertexGroupCollectionChange,
  onCreateVertexGroupCollection,
  onToggleVertexGroupCollectionCollapsed,
  onDeleteVertexGroupCollection,
  onMoveVertexGroupToCollection,
  selectedVertexCount,
  selectedEdgeCount,
  selectedFaceCount,
  onFlipActiveObject,
  onDuplicateActiveObject,
  onDuplicateComponents,
  onCreateVertexGroup,
  onToggleVertexGroupVisibility,
  onToggleVertexGroupLock,
  onToggleVertexGroupExclusive,
  onAssignSelectedToGroup,
  edgeGroups = [],
  onCreateEdgeGroup,
  onUpdateEdgeGroup,
  onDeleteEdgeGroup,
  onAssignSelectedEdgesToGroup,
  onRemoveSelectedEdgesFromGroup,
  onSelectEdgeGroupEdges,
  faceGroups = [],
  onCreateFaceGroup,
  onUpdateFaceGroup,
  onDeleteFaceGroup,
  onAssignSelectedFacesToGroup,
  onRemoveSelectedFacesFromGroup,
  onSelectFaceGroupFaces,
  onRunUvUnwrap,
  editorScripts,
  onRunEditorScript,
  objects,
  collections,
  objectGroups,
  armatures,
  activeObjectId,
  selectedObjectIds = [],
  activeArmatureId,
  rigSelection = null,
  addonsState,
  onSelectObject,
  onUpdateObject,
  onDeleteObjectById,
  onSelectArmature,
  onSelectBone,
  onToggleArmatureVisibility,
  onDeleteArmature,
  onMoveArmatureToCollection,
  onToggleArmatureCollection,
  onToggleArmatureMultiCollection,
  onSetObjectParent,
  onMakeSelectedChildren,
  onClearSelectedParent,
  editTransformPoint = false,
  onToggleEditTransformPoint,
  onCenterTransformPoint,
  onMoveObjectToCollection,
  onToggleObjectCollection,
  onToggleObjectMultiCollection,
  onCreateCollection,
  onToggleCollectionVisibility,
  onToggleCollectionCollapsed,
  onDeleteCollection,
  onCreateObjectGroup,
  onToggleObjectGroupVisibility,
  onToggleObjectGroupCollapsed,
  onDeleteObjectGroup,
  selectedGroupId,
  onSelectGroup,
  onAssignObjectToGroup,
  onAssignArmatureToGroup,
  onChangeTransformMode,
  onSetComboTransformModes,
  onChangeSelectionToolMode,
  onUpdateCursorSelectionSettings,
  onToggleSelectionOnlyVisible,
  onOpenToolSettings,
  onUpdateSmearSettings,
  onUpdateVertexDisplay,
  onUpdateBridgeSettings,
  onUpdateLoopCutSettings,
  onUpdateSubdivSettings,
  onToggleMultiSelect,
  onToggleLoopSelect,
  onSelectEdgeRing,
  onSelectEdgeLoop,
  onStartBridge,
  onStartLoopCut,
  onSubdivide,
  onDeleteSelected,
  onAddChildBone,
  onDissolveVertices,
  onDissolveEdges,
  onStartDeleteBrush,
  onStopDeleteBrush,
  onDeleteObject,
  onToggleDrawer,
  onCloseDrawer,
  onUpdateBridge,
  onCommitBridge,
  onCancelBridge,
  onUpdateLoopCut,
  onCommitLoopCut,
  onCancelLoopCut,
  loopToolsSettings = DEFAULT_LOOP_TOOLS_SETTINGS,
  onUpdateLoopToolsSettings,
  onRunLoopTool,
  onFillHoles,
  onLimitedDissolve,
  onLoftCurves,
  onStartDrawCurve,
  hideVolumeMode = 'off',
  onSetHideVolumeMode,
  curveEditActive = false,
  activeCurveType,
  bezierPenTool = 'edit',
  onChangeBezierPenTool,
  onConvertActiveCurveToBezier,
  onExitCurveEdit,
  onAddCurveSkin,
  curveSkinEditActive = false,
  curveSkinPenTool = 'select',
  onChangeCurveSkinPenTool,
  gestureModeActive = false,
  onToggleGestureMode,
  gestureTemplates = [],
  gestureSmartSnap = true,
  onToggleGestureSmartSnap,
  onSaveGestureTemplate,
  onToggleGestureTemplateEnabled,
  onDeleteGestureTemplate,
  onResetGestureTemplates,
  children,
}) => {
  const [consoleOpen, setConsoleOpen] = useState(false);
  const [scriptPanelOpen, setScriptPanelOpen] = useState(false);
  const [consoleEntries, setConsoleEntries] = useState<Array<{ id: number; level: string; message: string; time: string }>>(
    () => ((window as any).__zeliyaConsoleEntries || []).slice(-150)
  );
  useEffect(() => {
    const receive = (event: Event) => {
      const entry = (event as CustomEvent).detail;
      if (entry) setConsoleEntries((previous) => [...previous, entry].slice(-150));
    };
    window.addEventListener('zeliya-console-entry', receive);
    return () => window.removeEventListener('zeliya-console-entry', receive);
  }, []);
  const [limitedDissolveAngle, setLimitedDissolveAngle] = useState(5);
  const [limitedDissolveVerts, setLimitedDissolveVerts] = useState(true);
  const [limitedDissolveSeam, setLimitedDissolveSeam] = useState(false);
  const [limitedDissolveCrease, setLimitedDissolveCrease] = useState(false);
  const [smoothToolMode, setSmoothToolMode] = useState<'standard' | 'laplacian'>('laplacian');
  const [smoothToolFactor, setSmoothToolFactor] = useState(0.5);
  const [smoothToolIterations, setSmoothToolIterations] = useState(3);
  const [smoothToolPreserveVolume, setSmoothToolPreserveVolume] = useState(true);
  const [toolPulseId, setToolPulseId] = useState<string | null>(null);
  const toolPulseTimerRef = useRef<number | null>(null);
  const triggerToolPulse = (id: string) => {
    if (toolPulseTimerRef.current !== null) {
      window.clearTimeout(toolPulseTimerRef.current);
    }
    setToolPulseId(id);
    toolPulseTimerRef.current = window.setTimeout(() => {
      toolPulseTimerRef.current = null;
      setToolPulseId((cur) => (cur === id ? null : cur));
    }, 390);
  };
  useEffect(() => {
    return () => {
      if (toolPulseTimerRef.current !== null) {
        window.clearTimeout(toolPulseTimerRef.current);
      }
    };
  }, []);
  const getToolBtnClass = (
    id: string,
    state: 'inactive' | 'ready' | 'active' | 'setup' | 'danger-active',
    opts?: { customActiveCls?: string; extra?: string }
  ) => {
    const base =
      'relative tool-btn-tap select-none min-h-[48px] px-2.5 rounded-xl border flex flex-col items-center justify-center gap-0.5 shrink-0 disabled:bg-[#1a1e26] disabled:border-white/[0.04] disabled:text-slate-500 disabled:opacity-45 disabled:cursor-not-allowed';
    const pulse = toolPulseId === id ? 'tool-btn-pulse' : '';
    const stateCls =
      state === 'setup'
        ? 'bg-amber-500/20 border-2 border-amber-300 text-amber-100 font-semibold tool-btn-setup'
        : state === 'danger-active'
        ? 'bg-rose-500 border-rose-300 text-white font-semibold shadow-[0_2px_12px_-2px_rgba(244,63,94,0.5)]'
        : state === 'active'
        ? opts?.customActiveCls ??
          'bg-amber-400 border-amber-200 text-slate-950 font-semibold tool-btn-active'
        : state === 'ready'
        ? 'bg-[#252a35] border-white/15 text-slate-100 hover:bg-[#2e3442]'
        : 'bg-[#222630] border-white/[0.07] text-slate-300 hover:bg-[#2b303d] hover:text-slate-100';
    return `${base} ${stateCls} ${pulse} ${opts?.extra ?? ''}`;
  };
  const [collectionSubTab, setCollectionSubTab] = useState<'collections' | 'vertexGroups' | 'edgeGroups' | 'faceGroups'>('collections');
  const canShowVertexGroupSubTab = Boolean(activeObjectId) && selectionMode !== 'bone';
  const canShowEdgeGroupSubTab = Boolean(activeObjectId) && selectionMode !== 'bone';
  const canShowFaceGroupSubTab = Boolean(activeObjectId) && selectionMode !== 'bone';
  const effectiveCollectionSubTab =
    canShowVertexGroupSubTab && collectionSubTab === 'vertexGroups'
      ? 'vertexGroups'
      : canShowEdgeGroupSubTab && collectionSubTab === 'edgeGroups'
      ? 'edgeGroups'
      : canShowFaceGroupSubTab && collectionSubTab === 'faceGroups'
      ? 'faceGroups'
      : 'collections';
  const holdTimerRef = useRef<number | null>(null);
  const holdFiredRef = useRef<boolean>(false);
  const holdMovedRef = useRef<boolean>(false);
  const holdStartRef = useRef<{ x: number; y: number } | null>(null);
  const lastBasicTapRef = useRef<{ tool: BasicTransformMode; time: number; prevModes: BasicTransformMode[] } | null>(null);

  const clearHoldTimer = () => {
    if (holdTimerRef.current !== null) {
      window.clearTimeout(holdTimerRef.current);
      holdTimerRef.current = null;
    }
    holdStartRef.current = null;
  };

  useEffect(() => clearHoldTimer, []);

  const makeHoldHandlers = (onTap: () => void, onHold?: () => void) => {
    if (!onHold) {
      return {
        onClick: () => {
          onOpenToolSettings(null);
          onTap();
        },
      };
    }

    return {
      onPointerDown: (e: React.PointerEvent<HTMLButtonElement>) => {
        clearHoldTimer();
        holdFiredRef.current = false;
        holdMovedRef.current = false;
        if (e.pointerType === 'mouse' && e.button !== 0) return;
        // Do NOT call setPointerCapture here: capturing pointerdown on a button
        // blocks native horizontal touch scrolling in overflow-x-auto toolbars.
        holdStartRef.current = { x: e.clientX, y: e.clientY };
        holdTimerRef.current = window.setTimeout(() => {
          holdTimerRef.current = null;
          holdStartRef.current = null;
          holdFiredRef.current = true;
          if (typeof navigator !== 'undefined' && navigator.vibrate) {
            navigator.vibrate(15);
          }
          onHold();
        }, LONG_PRESS_MS);
      },
      onPointerMove: (e: React.PointerEvent<HTMLButtonElement>) => {
        if (!holdStartRef.current) return;
        const dist = Math.hypot(
          e.clientX - holdStartRef.current.x,
          e.clientY - holdStartRef.current.y
        );
        if (dist > MOVE_CANCEL_PX) {
          holdMovedRef.current = true;
          clearHoldTimer();
        }
      },
      onPointerUp: () => {
        clearHoldTimer();
      },
      onPointerCancel: () => {
        holdMovedRef.current = true;
        clearHoldTimer();
      },
      onContextMenu: (e: React.MouseEvent<HTMLButtonElement>) => {
        e.preventDefault();
      },
      onClick: (e: React.MouseEvent<HTMLButtonElement>) => {
        e.stopPropagation();
        if (holdFiredRef.current || holdMovedRef.current) {
          holdFiredRef.current = false;
          holdMovedRef.current = false;
          return;
        }
        onOpenToolSettings(null);
        onTap();
      },
    };
  };

  const bridgeReady =
    (selectionMode === 'edge' || selectionMode === 'face') && hasSelection;

  const activeBridgeValues = bridgeSession
    ? {
        segments: bridgeSession.segments,
        twist: bridgeSession.twist,
        bulge: bridgeSession.bulge,
      }
    : bridgeSettings;

  const activeLoopCutValues = loopCutSession
    ? {
        cuts: loopCutSession.cuts,
        slide: loopCutSession.slide,
      }
    : loopCutSettings;

  const renderProportionalEditingCard = () => {
    const strength = proportionalEditing.strength ?? 1;
    const connectedOnly = Boolean(proportionalEditing.connectedOnly);
    const projected = Boolean(proportionalEditing.projected);
    const showOverlay = proportionalEditing.showOverlay ?? true;
    return (
      <div className="rounded-xl border border-violet-400/30 bg-violet-500/8 p-2.5 space-y-2">
        <button
          type="button"
          role="switch"
          aria-checked={proportionalEditing.enabled}
          onClick={() => onUpdateProportionalEditing({ enabled: !proportionalEditing.enabled })}
          className={`w-full min-h-[36px] flex items-center justify-between text-xs font-semibold ${
            proportionalEditing.enabled ? 'text-violet-200' : 'text-slate-200'
          }`}
        >
          <span>Proportional Editing</span>
          <span
            className={`w-9 h-5 rounded-full p-0.5 transition-colors ${
              proportionalEditing.enabled ? 'bg-violet-500' : 'bg-slate-600'
            }`}
          >
            <span
              className={`block w-4 h-4 rounded-full bg-white transition-transform ${
                proportionalEditing.enabled ? 'translate-x-4' : ''
              }`}
            />
          </span>
        </button>

        <div className={`space-y-2 ${proportionalEditing.enabled ? '' : 'opacity-45 pointer-events-none'}`}>
          <label className="flex items-center gap-2 text-xs text-slate-200">
            <span className="w-16 shrink-0">Radius</span>
            <input
              type="range"
              min={0.05}
              max={8}
              step={0.05}
              value={proportionalEditing.radius}
              onChange={(e) => onUpdateProportionalEditing({ radius: Number(e.target.value) })}
              className="touch-slider flex-1"
            />
            <span className="w-12 text-right font-mono-num">
              {proportionalEditing.radius.toFixed(2)}
            </span>
          </label>

          <label className="flex items-center gap-2 text-xs text-slate-200">
            <span className="w-16 shrink-0">Strength</span>
            <input
              type="range"
              min={0}
              max={2}
              step={0.05}
              value={strength}
              onChange={(e) => onUpdateProportionalEditing({ strength: Number(e.target.value) })}
              className="touch-slider flex-1"
            />
            <span className="w-12 text-right font-mono-num">
              {Math.round(strength * 100)}%
            </span>
          </label>

          <div className="space-y-1">
            <span className="text-[11px] font-medium text-slate-300">Kurva Falloff</span>
            <div className="grid grid-cols-4 gap-1">
              {PROPORTIONAL_FALLOFF_META.map((item) => {
                const active = proportionalEditing.falloff === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => onUpdateProportionalEditing({ falloff: item.id })}
                    className={`min-h-[42px] px-1 py-1 rounded-lg border flex flex-col items-center justify-center gap-0.5 transition-colors ${
                      active
                        ? 'bg-violet-500/30 border-violet-400 text-violet-100'
                        : 'bg-[#262b38] border-white/10 text-slate-300 hover:bg-[#303746]'
                    }`}
                  >
                    <svg viewBox="0 0 28 18" className="w-7 h-3.5" aria-hidden="true">
                      <line x1="2" y1="15" x2="26" y2="15" stroke="currentColor" strokeOpacity="0.25" strokeWidth="1" />
                      <path
                        d={item.svgPath}
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="1.9"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />
                    </svg>
                    <span className="text-[9px] leading-none font-semibold">{item.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="grid grid-cols-3 gap-1.5">
            <button
              type="button"
              aria-pressed={connectedOnly}
              onClick={() => onUpdateProportionalEditing({ connectedOnly: !connectedOnly })}
              className={`min-h-[34px] px-1.5 rounded-lg border text-[10px] font-semibold transition-colors ${
                connectedOnly
                  ? 'bg-violet-500/25 border-violet-400 text-violet-100'
                  : 'bg-[#262b38] border-white/10 text-slate-300'
              }`}
            >
              Connected
            </button>
            <button
              type="button"
              aria-pressed={projected}
              onClick={() => onUpdateProportionalEditing({ projected: !projected })}
              className={`min-h-[34px] px-1.5 rounded-lg border text-[10px] font-semibold transition-colors ${
                projected
                  ? 'bg-violet-500/25 border-violet-400 text-violet-100'
                  : 'bg-[#262b38] border-white/10 text-slate-300'
              }`}
            >
              Projected 2D
            </button>
            <button
              type="button"
              aria-pressed={showOverlay}
              onClick={() => onUpdateProportionalEditing({ showOverlay: !showOverlay })}
              className={`min-h-[34px] px-1.5 rounded-lg border text-[10px] font-semibold transition-colors ${
                showOverlay
                  ? 'bg-violet-500/25 border-violet-400 text-violet-100'
                  : 'bg-[#262b38] border-white/10 text-slate-300'
              }`}
            >
              Area Overlay
            </button>
          </div>
          <p className="text-[10px] text-slate-400 leading-snug">
            Lingkaran & titik warna di viewport menandai area pengaruh (biru lemah → oranye/kuning kuat).
          </p>
        </div>
      </div>
    );
  };

  return (
    <div className="relative w-full shrink-0 flex flex-col">
      <div
        className={`dock-panel-overlay absolute bottom-full left-0 right-0 ${
          activeDrawer ? 'z-[99996]' : 'z-[99980]'
        } min-h-0 max-h-[calc(100dvh-168px)] overflow-y-auto overscroll-y-contain touch-pan-y`}
      >
      {openToolSettings === 'select' && !activeDrawer && !paintEnabled && (
        <div className="w-full px-3 py-2.5 bg-[#1c212b] border-t border-sky-500/40">
          <div className="max-w-3xl mx-auto space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-sky-300">
                Mode Seleksi
              </span>
              <button
                type="button"
                onClick={() => onOpenToolSettings(null)}
                aria-label="Tutup pengaturan seleksi"
                className="min-w-[34px] min-h-[34px] rounded-lg bg-[#262b38] text-slate-300 flex items-center justify-center"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <RadioGroup<SelectionToolMode>
              ariaLabel="Mode Seleksi"
              value={selectionToolMode}
              onChange={onChangeSelectionToolMode}
              accent="sky"
              columns={3}
              options={[
                { id: 'single', label: 'Satu-satu', icon: <MousePointer className="w-3.5 h-3.5" /> },
                { id: 'rectangle', label: 'Rectangle', icon: <SquareDashedMousePointer className="w-3.5 h-3.5" /> },
                { id: 'brush', label: 'Brush', icon: <Brush className="w-3.5 h-3.5" /> },
                { id: 'shortestPath', label: 'Shortest Path', icon: <Route className="w-3.5 h-3.5" /> },
                { id: 'cursor', label: 'Cursor', icon: <Crosshair className="w-3.5 h-3.5" /> },
              ]}
            />
            {selectionToolMode === 'shortestPath' && (
              <p className="text-[11px] text-sky-300/90 px-1">
                Shortest Path aktif: ketuk titik awal, lalu ketuk titik tujuan untuk memilih jalur terpendek.
              </p>
            )}
            {selectionToolMode === 'cursor' && (
              <div className="rounded-xl border border-sky-400/30 bg-sky-500/5 p-2.5 space-y-2">
                <RadioGroup<CursorTrackingMode>
                  label="Kontrol Virtual Mouse"
                  ariaLabel="Kontrol Virtual Mouse"
                  value={cursorSelectionSettings.trackingMode}
                  onChange={(trackingMode) =>
                    onUpdateCursorSelectionSettings({ trackingMode })
                  }
                  accent="sky"
                  columns={2}
                  options={[
                    {
                      id: 'mouse',
                      label: 'Seperti Mouse',
                      description: 'Gerak relatif (kursor diam saat dilepas)',
                    },
                    {
                      id: 'fixed',
                      label: 'Jarak Tetap',
                      description: 'Jarak mouse & kursor selalu sama',
                    },
                  ]}
                />
                <label className="block space-y-1">
                  <div className="flex items-center justify-between text-[11px] text-slate-300">
                    <span>Radius {cursorSelectionSettings.magnet ? 'Magnet' : 'Seleksi Kursor'}</span>
                    <span className="font-mono text-sky-300">
                      {Math.round(cursorSelectionSettings.radius)} px
                    </span>
                  </div>
                  <input
                    type="range"
                    min={16}
                    max={120}
                    step={2}
                    value={cursorSelectionSettings.radius}
                    onChange={(e) =>
                      onUpdateCursorSelectionSettings({
                        radius: Number(e.target.value),
                      })
                    }
                    className="touch-slider w-full"
                  />
                </label>
                <button
                  type="button"
                  onClick={() =>
                    onUpdateCursorSelectionSettings({
                      magnet: !cursorSelectionSettings.magnet,
                    })
                  }
                  aria-pressed={cursorSelectionSettings.magnet}
                  className={`w-full min-h-[38px] px-3 rounded-lg border text-xs font-semibold flex items-center justify-between gap-2 transition ${
                    cursorSelectionSettings.magnet
                      ? 'border-orange-400/70 bg-orange-500/20 text-orange-100'
                      : 'border-slate-700 bg-slate-900/70 text-slate-300 hover:border-slate-500'
                  }`}
                >
                  <span>Mode Magnet (Snap Elemen)</span>
                  <span
                    className={`px-1.5 py-0.5 rounded text-[10px] font-bold tracking-wide ${
                      cursorSelectionSettings.magnet
                        ? 'bg-orange-500/35 text-orange-200'
                        : 'bg-slate-800 text-slate-400'
                    }`}
                  >
                    {cursorSelectionSettings.magnet ? 'ON' : 'OFF'}
                  </span>
                </button>
                {cursorSelectionSettings.magnet && (
                  <button
                    type="button"
                    onClick={() =>
                      onUpdateCursorSelectionSettings({
                        magnetMultiSelect: !cursorSelectionSettings.magnetMultiSelect,
                      })
                    }
                    aria-pressed={cursorSelectionSettings.magnetMultiSelect}
                    className={`w-full min-h-[36px] px-3 rounded-lg border text-xs font-semibold flex items-center justify-between gap-2 transition ${
                      cursorSelectionSettings.magnetMultiSelect
                        ? 'border-orange-400/70 bg-orange-500/20 text-orange-100'
                        : 'border-slate-700 bg-slate-900/70 text-slate-300 hover:border-slate-500'
                    }`}
                  >
                    <span>Multi-Select Magnet (dalam radius)</span>
                    <span
                      className={`px-1.5 py-0.5 rounded text-[10px] font-bold tracking-wide ${
                        cursorSelectionSettings.magnetMultiSelect
                          ? 'bg-orange-500/35 text-orange-200'
                          : 'bg-slate-800 text-slate-400'
                      }`}
                    >
                      {cursorSelectionSettings.magnetMultiSelect ? 'ON' : 'OFF'}
                    </span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() =>
                    onUpdateCursorSelectionSettings({
                      hideMouse: !cursorSelectionSettings.hideMouse,
                    })
                  }
                  aria-pressed={cursorSelectionSettings.hideMouse}
                  className={`w-full min-h-[38px] px-3 rounded-lg border text-xs font-semibold flex items-center justify-between gap-2 transition ${
                    cursorSelectionSettings.hideMouse
                      ? 'border-sky-400/70 bg-sky-500/20 text-sky-100'
                      : 'border-slate-700 bg-slate-900/70 text-slate-300 hover:border-slate-500'
                  }`}
                >
                  <span>Sembunyikan Virtual Mouse</span>
                  <span
                    className={`px-1.5 py-0.5 rounded text-[10px] font-bold tracking-wide ${
                      cursorSelectionSettings.hideMouse
                        ? 'bg-sky-500/35 text-sky-200'
                        : 'bg-slate-800 text-slate-400'
                    }`}
                  >
                    {cursorSelectionSettings.hideMouse ? 'ON' : 'OFF'}
                  </span>
                </button>
                <p className="text-[10.5px] text-slate-400 leading-snug">
                  Pada mode <strong className="text-sky-300">Seperti Mouse</strong>, sentuh di mana saja untuk menempatkan virtual mouse dan geser untuk mengontrol (berlaku juga pada gizmo biasa &amp; gizmo sederhana). Pada gizmo biasa, kursor disembunyikan dan sumbu <strong>X/Y/Z</strong> otomatis tersnap—ketuk <strong>1×</strong> untuk mengunci sumbu (indikator kunci muncul di atas viewport), geser untuk mentransformasi, dan ketuk <strong>1×</strong> lagi untuk melepas kunci. Ketuk <strong>2×</strong> saat Move/Rotate/Scale untuk melepas seleksi, atau gunakan <strong>2 jari</strong> untuk pan &amp; zoom.
                </p>
              </div>
            )}
            <button
              type="button"
              onClick={onSelectEdgeRing}
              disabled={selectionMode !== 'vertex' && selectionMode !== 'edge'}
              className="w-full min-h-[40px] px-3 rounded-lg border border-amber-500/40 bg-amber-500/10 text-amber-200 disabled:opacity-40 disabled:cursor-not-allowed text-xs font-semibold flex items-center justify-center gap-2"
              title="Pilih edge ring dari vertex atau edge yang sedang dipilih"
            >
              <Spline className="w-4 h-4" />
              Select Edge Ring
            </button>
            <button
              type="button"
              onClick={onSelectEdgeLoop}
              disabled={selectionMode !== 'edge'}
              className="w-full min-h-[40px] px-3 rounded-lg border border-orange-500/40 bg-orange-500/10 text-orange-200 disabled:opacity-40 disabled:cursor-not-allowed text-xs font-semibold flex items-center justify-center gap-2"
              title="Pilih edge loop dari edge yang sedang dipilih"
            >
              <Spline className="w-4 h-4" />
              Edge Loop Selection
            </button>
            {selectionMode !== 'bone' && (
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  aria-pressed={multiSelect}
                  onClick={onToggleMultiSelect}
                  className={`min-h-[40px] px-3 rounded-lg border text-xs font-semibold flex items-center justify-center gap-2 ${
                    multiSelect
                      ? 'bg-amber-500/20 border-amber-500 text-amber-200'
                      : 'bg-[#262b38] border-white/10 text-slate-300'
                  }`}
                >
                  <Plus className="w-4 h-4" /> Multi Select
                </button>
                {selectionMode === 'edge' ? (
                  <button
                    type="button"
                    aria-pressed={loopSelect}
                    onClick={onToggleLoopSelect}
                    className={`min-h-[40px] px-3 rounded-lg border text-xs font-semibold flex items-center justify-center gap-2 ${
                      loopSelect
                        ? 'bg-amber-500/20 border-amber-500 text-amber-200'
                        : 'bg-[#262b38] border-white/10 text-slate-300'
                    }`}
                  >
                    <Spline className="w-4 h-4" /> Loop Select
                  </button>
                ) : (
                  <div className="min-h-[40px]" />
                )}
              </div>
            )}
            <button
              type="button"
              role="switch"
              aria-checked={selectionOnlyVisible}
              onClick={onToggleSelectionOnlyVisible}
              className="w-full min-h-[38px] px-2 flex items-center justify-between text-xs text-slate-200"
            >
              <span>Hanya pilih bagian yang terlihat</span>
              <span
                className={`w-9 h-5 rounded-full p-0.5 transition-colors ${
                  selectionOnlyVisible ? 'bg-sky-500' : 'bg-slate-600'
                }`}
              >
                <span
                  className={`block w-4 h-4 rounded-full bg-white transition-transform ${
                    selectionOnlyVisible ? 'translate-x-4' : ''
                  }`}
                />
              </span>
            </button>
            {renderProportionalEditingCard()}
          </div>
        </div>
      )}
      {openToolSettings === 'delete' && !activeDrawer && !paintEnabled && (
        <div className="w-full px-3 py-2.5 bg-[#1c212b] border-t border-red-500/40">
          <div className="max-w-3xl mx-auto space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-red-300">Delete Tools</span>
              <button type="button" onClick={() => onOpenToolSettings(null)} aria-label="Tutup Delete Tools" className="min-w-[34px] min-h-[34px] rounded-lg bg-[#262b38] text-slate-300 flex items-center justify-center">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <button type="button" disabled={selectionMode !== 'vertex' || !hasSelection} onClick={() => { onOpenToolSettings(null); onDissolveVertices(); }} className="min-h-[44px] px-2 rounded-lg border border-red-500/30 bg-red-500/10 text-red-200 disabled:opacity-35 text-xs font-semibold flex items-center justify-center gap-2">
                <Eraser className="w-4 h-4" /> Dissolve Vertices
              </button>
              <button type="button" disabled={selectionMode !== 'edge' || !hasSelection} onClick={() => { onOpenToolSettings(null); onDissolveEdges(); }} className="min-h-[44px] px-2 rounded-lg border border-red-500/30 bg-red-500/10 text-red-200 disabled:opacity-35 text-xs font-semibold flex items-center justify-center gap-2">
                <Eraser className="w-4 h-4" /> Dissolve Edges
              </button>
              <button
                type="button"
                aria-pressed={deleteBrushMode}
                onClick={() => {
                  if (deleteBrushMode) {
                    onStopDeleteBrush();
                  } else {
                    onStartDeleteBrush();
                  }
                }}
                className={`min-h-[44px] px-2 rounded-lg border text-xs font-semibold flex items-center justify-center gap-2 ${
                  deleteBrushMode
                    ? 'border-orange-400 bg-orange-500 text-slate-950'
                    : 'border-orange-500/30 bg-orange-500/10 text-orange-200'
                }`}
              >
                <Brush className="w-4 h-4" />
                {deleteBrushMode ? 'Disable Delete Brush' : 'Delete in Brush Mode'}
              </button>
            </div>
            <p className="text-[10px] text-slate-400">Dissolve mempertahankan permukaan mesh; Brush menghapus elemen yang tersapu.</p>
          </div>
        </div>
      )}

      {openToolSettings === 'more' && !activeDrawer && !paintEnabled && (
        <div className="w-full px-3 py-2.5 bg-[#1c212b] border-t border-cyan-500/40 max-h-[65vh] overflow-y-auto">
          <div className="max-w-3xl mx-auto space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-cyan-300">
                Lainnya · Smooth, LoopTools, Fill Holes &amp; Duplicate
              </span>
              <button
                type="button"
                onClick={() => onOpenToolSettings(null)}
                aria-label="Tutup panel Lainnya"
                className="min-w-[34px] min-h-[34px] rounded-lg bg-[#262b38] text-slate-300 flex items-center justify-center"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {onToggleEditTransformPoint && (() => {
              const activeObj = activeObjectId
                ? objects.find((o) => o.id === activeObjectId)
                : undefined;
              const origin = activeObj?.origin ?? [0, 0, 0];
              return (
                <div
                  className={`rounded-lg border p-2 space-y-1.5 transition-colors ${
                    editTransformPoint
                      ? 'border-amber-400/60 bg-amber-500/15'
                      : 'border-white/10 bg-[#222630]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <label className="flex items-center gap-2.5 min-h-[36px] flex-1 min-w-0 cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={editTransformPoint}
                        disabled={!activeObj}
                        onChange={onToggleEditTransformPoint}
                        className="w-4 h-4 rounded accent-amber-400 shrink-0"
                      />
                      <span className="flex items-center gap-1.5 text-xs font-semibold text-slate-100 truncate">
                        <Crosshair className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                        <span>Edit Gizmo Transform Point</span>
                      </span>
                    </label>
                    {onCenterTransformPoint && (
                      <button
                        type="button"
                        disabled={!activeObj}
                        onClick={onCenterTransformPoint}
                        title="Kembalikan titik transform ke tengah mesh"
                        className="shrink-0 min-h-[32px] px-2.5 rounded-lg border border-white/15 bg-[#262b38] hover:bg-[#303746] disabled:opacity-35 text-[11px] font-semibold text-amber-200"
                      >
                        Pusat
                      </button>
                    )}
                  </div>
                  <div className="flex items-center justify-between gap-2 text-[10px] text-slate-300/90">
                    <span className="leading-snug">
                      Acuan lokal objek untuk rotasi, skala, mirror modifier, & flip.
                    </span>
                    {activeObj && (
                      <span className="shrink-0 font-mono-num text-amber-200/90">
                        {origin[0].toFixed(2)}, {origin[1].toFixed(2)}, {origin[2].toFixed(2)}
                      </span>
                    )}
                  </div>
                </div>
              );
            })()}

            {onMakeSelectedChildren && (
              <div className="rounded-lg border border-sky-500/30 bg-sky-500/10 p-2 space-y-1.5">
                <div className="flex items-center justify-between gap-2 text-[11px]">
                  <span className="font-semibold text-sky-200 flex items-center gap-1.5">
                    <GitBranch className="w-3.5 h-3.5 text-sky-300" />
                    Parent & Child
                  </span>
                  <span className="text-[10px] text-slate-300 font-mono-num">
                    {selectedObjectIds.length} objek dipilih
                  </span>
                </div>
                {(() => {
                  const primaryObj = selectedObjectIds[0]
                    ? objects.find((o) => o.id === selectedObjectIds[0])
                    : activeObjectId
                      ? objects.find((o) => o.id === activeObjectId)
                      : undefined;
                  const canParent = selectedObjectIds.length >= 2;
                  const canUnparent = selectedObjectIds.some((id) => {
                    const o = objects.find((x) => x.id === id);
                    return Boolean(o?.parentId || o?.parentArmatureId);
                  }) || Boolean(primaryObj?.parentId || primaryObj?.parentArmatureId);
                  return (
                    <>
                      <div className="grid grid-cols-2 gap-1.5">
                        <button
                          type="button"
                          disabled={!canParent}
                          onClick={() => {
                            onMakeSelectedChildren();
                            onOpenToolSettings(null);
                          }}
                          className="min-h-[40px] px-2.5 rounded-lg border border-sky-400/50 bg-sky-500/20 hover:bg-sky-500/30 disabled:opacity-35 text-sky-100 text-xs font-semibold flex items-center justify-center gap-1.5"
                        >
                          <GitBranch className="w-3.5 h-3.5" />
                          <span>Jadikan Anak</span>
                        </button>
                        <button
                          type="button"
                          disabled={!canUnparent || !onClearSelectedParent}
                          onClick={() => {
                            onClearSelectedParent?.();
                            onOpenToolSettings(null);
                          }}
                          className="min-h-[40px] px-2.5 rounded-lg border border-white/15 bg-[#262b38] hover:bg-[#303746] disabled:opacity-35 text-slate-200 text-xs font-semibold flex items-center justify-center gap-1.5"
                        >
                          <Link2 className="w-3.5 h-3.5" />
                          <span>Lepas Parent</span>
                        </button>
                      </div>
                      <p className="text-[10px] text-slate-300/90 leading-snug">
                        {canParent
                          ? `Parent: "${primaryObj?.name ?? 'Objek #1'}" · ${selectedObjectIds.length - 1} objek terpilih lainnya akan menjadi anak.`
                          : 'Pilih minimal 2 objek (aktifkan Multi atau tahan Shift lalu klik) agar pilihan pertama menjadi Parent.'}
                      </p>
                    </>
                  );
                })()}
              </div>
            )}

            <div className="space-y-1.5">
              <div className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-300">
                <FlipHorizontal2 className="w-3.5 h-3.5 text-cyan-400" />
                <span>Flip / Mirror Object</span>
              </div>
              <div className="grid grid-cols-3 gap-1.5">
                {(['x', 'y', 'z'] as const).map((axis) => (
                  <button
                    key={`flip-${axis}`}
                    type="button"
                    disabled={!canDeleteObject}
                    onClick={() => onFlipActiveObject(axis, 'flip')}
                    className="min-h-[40px] px-2 rounded-lg border border-cyan-500/30 bg-cyan-500/10 hover:bg-cyan-500/20 disabled:opacity-35 text-cyan-200 text-xs font-semibold flex items-center justify-center gap-1.5"
                  >
                    <FlipHorizontal2 className="w-3.5 h-3.5" />
                    Flip {axis.toUpperCase()}
                  </button>
                ))}
              </div>
              <div className="grid grid-cols-3 gap-1.5">
                {(['x', 'y', 'z'] as const).map((axis) => (
                  <button
                    key={`mirror-copy-${axis}`}
                    type="button"
                    disabled={!canDeleteObject}
                    onClick={() => {
                      onFlipActiveObject(axis, 'mirrorCopy');
                      onOpenToolSettings(null);
                    }}
                    className="min-h-[40px] px-2 rounded-lg border border-sky-500/30 bg-sky-500/10 hover:bg-sky-500/20 disabled:opacity-35 text-sky-200 text-[11px] font-semibold flex items-center justify-center gap-1"
                  >
                    <Copy className="w-3.5 h-3.5 shrink-0" />
                    <span>Salin {axis.toUpperCase()}</span>
                  </button>
                ))}
              </div>
            </div>

            <div className="border-t border-white/10 pt-2 space-y-1.5">
              <div className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-300">
                <Copy className="w-3.5 h-3.5 text-amber-400" />
                <span>Duplicate</span>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
                <button
                  type="button"
                  disabled={!canDeleteObject}
                  onClick={() => {
                    onDuplicateActiveObject();
                    onOpenToolSettings(null);
                  }}
                  className="min-h-[42px] px-2.5 rounded-lg border border-amber-500/35 bg-amber-500/15 hover:bg-amber-500/25 disabled:opacity-35 text-amber-200 text-xs font-semibold flex flex-col items-center justify-center gap-0.5"
                >
                  <span className="flex items-center gap-1">
                    <Box className="w-3.5 h-3.5" /> Object
                  </span>
                </button>
                <button
                  type="button"
                  disabled={!canDeleteObject || selectedFaceCount === 0}
                  onClick={() => {
                    onDuplicateComponents('face');
                    onOpenToolSettings(null);
                  }}
                  className="min-h-[42px] px-2.5 rounded-lg border border-white/10 bg-[#262b38] hover:bg-[#303746] disabled:opacity-35 text-slate-200 text-xs font-semibold flex flex-col items-center justify-center gap-0.5"
                >
                  <span>Face</span>
                  <span className="text-[10px] text-slate-400 font-mono-num">{selectedFaceCount} dipilih</span>
                </button>
                <button
                  type="button"
                  disabled={!canDeleteObject || selectedEdgeCount === 0}
                  onClick={() => {
                    onDuplicateComponents('edge');
                    onOpenToolSettings(null);
                  }}
                  className="min-h-[42px] px-2.5 rounded-lg border border-white/10 bg-[#262b38] hover:bg-[#303746] disabled:opacity-35 text-slate-200 text-xs font-semibold flex flex-col items-center justify-center gap-0.5"
                >
                  <span>Edge</span>
                  <span className="text-[10px] text-slate-400 font-mono-num">{selectedEdgeCount} dipilih</span>
                </button>
                <button
                  type="button"
                  disabled={!canDeleteObject || selectedVertexCount === 0}
                  onClick={() => {
                    onDuplicateComponents('vertex');
                    onOpenToolSettings(null);
                  }}
                  className="min-h-[42px] px-2.5 rounded-lg border border-white/10 bg-[#262b38] hover:bg-[#303746] disabled:opacity-35 text-slate-200 text-xs font-semibold flex flex-col items-center justify-center gap-0.5"
                >
                  <span>Vert</span>
                  <span className="text-[10px] text-slate-400 font-mono-num">{selectedVertexCount} dipilih</span>
                </button>
              </div>
              <p className="text-[10px] text-slate-400">
                Flip membalik arah normal otomatis. Duplicate Face/Edge/Vert mengaktifkan Geser agar langsung bisa dipindahkan.
              </p>
            </div>

            {/* LoopTools (Blender-style) */}
            {onRunLoopTool && (() => {
              const isEdit =
                selectionMode === 'vertex' ||
                selectionMode === 'edge' ||
                selectionMode === 'face';
              const disabled = !canDeleteObject || !isEdit;
              const ltActions: { id: LoopToolsAction; label: string; hint: string }[] = [
                { id: 'circle', label: 'Circle', hint: 'Bulatkan loop menjadi lingkaran sempurna' },
                { id: 'flatten', label: 'Flatten', hint: 'Ratakan ke bidang terbaik / axis' },
                { id: 'space', label: 'Space', hint: 'Jarak vertex merata sepanjang loop' },
                { id: 'relax', label: 'Relax', hint: 'Haluskan lengkungan loop' },
                { id: 'curve', label: 'Curve', hint: 'Interpolasi kurva Catmull-Rom mulus' },
                { id: 'gstretch', label: 'Gstretch', hint: 'Luruskan loop antara ujung awal & akhir' },
                { id: 'bridge', label: 'Bridge', hint: 'Jembatani tepat 2 edge loop' },
                { id: 'loft', label: 'Loft', hint: 'Hubungkan 2+ edge loop berurutan' },
              ];
              return (
                <div className="border-t border-white/10 pt-2.5 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="flex items-center gap-1.5 text-[11px] font-semibold text-violet-300">
                      <Circle className="w-3.5 h-3.5" />
                      <span>LoopTools</span>
                    </span>
                    <span className="text-[10px] text-slate-400 font-mono-num">
                      {isEdit ? `Influence ${Math.round(loopToolsSettings.influence * 100)}%` : 'Khusus Edit Mode'}
                    </span>
                  </div>

                  <div className="grid grid-cols-4 gap-1.5">
                    {ltActions.map((act) => (
                      <button
                        key={act.id}
                        type="button"
                        disabled={disabled}
                        title={act.hint}
                        onClick={() => onRunLoopTool(act.id)}
                        className="min-h-[38px] px-1.5 rounded-lg border border-violet-500/35 bg-violet-500/15 hover:bg-violet-500/25 disabled:opacity-35 text-violet-100 text-[11px] font-semibold flex items-center justify-center transition-colors"
                      >
                        {act.label}
                      </button>
                    ))}
                  </div>

                  {onUpdateLoopToolsSettings && (
                    <div className="rounded-lg bg-[#222630] border border-white/10 p-2 space-y-2">
                      <div className="grid grid-cols-2 gap-2.5">
                        <label className="space-y-1">
                          <div className="flex justify-between text-[10px]">
                            <span className="text-slate-400">Influence</span>
                            <span className="font-mono text-violet-300">
                              {Math.round(loopToolsSettings.influence * 100)}%
                            </span>
                          </div>
                          <input
                            type="range"
                            min={0.1}
                            max={1}
                            step={0.05}
                            value={loopToolsSettings.influence}
                            onChange={(e) =>
                              onUpdateLoopToolsSettings({ influence: Number(e.target.value) })
                            }
                            className="w-full accent-violet-400 h-1.5"
                          />
                        </label>
                        <label className="space-y-1">
                          <div className="flex justify-between text-[10px]">
                            <span className="text-slate-400">Relax Iterasi</span>
                            <span className="font-mono text-violet-300">
                              {loopToolsSettings.iterations}×
                            </span>
                          </div>
                          <input
                            type="range"
                            min={1}
                            max={10}
                            step={1}
                            value={loopToolsSettings.iterations}
                            onChange={(e) =>
                              onUpdateLoopToolsSettings({ iterations: Number(e.target.value) })
                            }
                            className="w-full accent-violet-400 h-1.5"
                          />
                        </label>
                      </div>

                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-[10.5px] text-slate-200">
                        <label className="flex items-center gap-1.5 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={loopToolsSettings.regular}
                            onChange={(e) =>
                              onUpdateLoopToolsSettings({ regular: e.target.checked })
                            }
                            className="accent-violet-400 rounded"
                          />
                          Regular Spacing
                        </label>
                        <label className="flex items-center gap-1.5 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={loopToolsSettings.flattenCircle}
                            onChange={(e) =>
                              onUpdateLoopToolsSettings({ flattenCircle: e.target.checked })
                            }
                            className="accent-violet-400 rounded"
                          />
                          Flatten Circle
                        </label>
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
                        <div className="flex items-center gap-1">
                          <span className="text-[10px] text-slate-400 mr-1">Flatten:</span>
                          {(['bestFit', 'normal', 'x', 'y', 'z'] as FlattenPlaneMode[]).map((pl) => (
                            <button
                              key={pl}
                              type="button"
                              onClick={() => onUpdateLoopToolsSettings({ flattenPlane: pl })}
                              className={`px-1.5 py-0.5 rounded text-[9.5px] font-semibold border transition-colors ${
                                loopToolsSettings.flattenPlane === pl
                                  ? 'bg-violet-500/30 border-violet-400 text-violet-100'
                                  : 'bg-white/5 border-white/10 text-slate-400 hover:bg-white/10'
                              }`}
                            >
                              {pl === 'bestFit' ? 'Best' : pl === 'normal' ? 'Norm' : pl.toUpperCase()}
                            </button>
                          ))}
                        </div>
                        <div className="flex items-center gap-2 text-[10px] text-slate-300">
                          <label className="flex items-center gap-1">
                            <span>Seg</span>
                            <input
                              type="number"
                              min={1}
                              max={8}
                              value={loopToolsSettings.bridgeSegments}
                              onChange={(e) =>
                                onUpdateLoopToolsSettings({
                                  bridgeSegments: Math.max(1, Math.min(8, Number(e.target.value) || 1)),
                                })
                              }
                              className="w-10 px-1 py-0.5 rounded bg-[#161920] border border-white/15 text-center font-mono"
                            />
                          </label>
                          <label className="flex items-center gap-1">
                            <span>Twist</span>
                            <input
                              type="number"
                              min={-8}
                              max={8}
                              value={loopToolsSettings.bridgeTwist}
                              onChange={(e) =>
                                onUpdateLoopToolsSettings({
                                  bridgeTwist: Math.max(-8, Math.min(8, Number(e.target.value) || 0)),
                                })
                              }
                              className="w-10 px-1 py-0.5 rounded bg-[#161920] border border-white/15 text-center font-mono"
                            />
                          </label>
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              );
            })()}

            {/* Fill Holes (Berbagai Metode) */}
            {onFillHoles && (() => {
              const isEdit =
                selectionMode === 'vertex' ||
                selectionMode === 'edge' ||
                selectionMode === 'face';
              const disabled = !canDeleteObject || !isEdit;
              const methods: { id: FillHoleMethod; label: string; sub: string }[] = [
                { id: 'grid', label: 'Quad Grid', sub: 'Genap (Coons)' },
                { id: 'earclip', label: 'Smart Tri', sub: 'Cekung / Bebas' },
                { id: 'strip', label: 'Strip Fill', sub: 'Bridge sisi' },
                { id: 'fan', label: 'Tri Fan', sub: 'Titik tengah' },
                { id: 'ngon', label: 'N-Gon', sub: '1 Face rata' },
              ];
              return (
                <div className="border-t border-white/10 pt-2.5 space-y-2 pb-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="flex items-center gap-1.5 text-[11px] font-semibold text-emerald-300">
                      <Grid3x3 className="w-3.5 h-3.5" />
                      <span>Fill Holes (Tutup Lubang)</span>
                    </span>
                    <Sparkles className="w-3.5 h-3.5 text-emerald-400/70" />
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-5 gap-1.5">
                    {methods.map((m) => (
                      <button
                        key={m.id}
                        type="button"
                        disabled={disabled}
                        onClick={() => {
                          onUpdateLoopToolsSettings?.({ fillMethod: m.id });
                          onFillHoles(m.id, loopToolsSettings.fillAllHoles);
                        }}
                        className="min-h-[42px] px-2 py-1 rounded-lg border border-emerald-500/35 bg-emerald-500/15 hover:bg-emerald-500/25 disabled:opacity-35 text-emerald-100 flex flex-col items-center justify-center transition-colors"
                      >
                        <span className="text-[11px] font-semibold leading-tight">{m.label}</span>
                        <span className="text-[9px] text-emerald-200/75 leading-tight">{m.sub}</span>
                      </button>
                    ))}
                  </div>

                  <label className="flex items-center gap-2 text-[10.5px] text-slate-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={loopToolsSettings.fillAllHoles}
                      onChange={(e) =>
                        onUpdateLoopToolsSettings?.({ fillAllHoles: e.target.checked })
                      }
                      className="accent-emerald-400 rounded"
                    />
                    Isi semua lubang terbuka otomatis jika tidak ada edge terpilih
                  </label>
                </div>
              );
            })()}

            {onLimitedDissolve && (() => {
              const activeObj = objects.find((o) => o.id === activeObjectId);
              const isMeshTarget = Boolean(
                activeObj &&
                  activeObj.objectType !== 'empty' &&
                  activeObj.objectType !== 'curve' &&
                  selectionMode !== 'bone'
              );
              const scopeLabel =
                selectionMode === 'face' && selectedFaceCount > 0
                  ? `${selectedFaceCount} face terpilih`
                  : selectionMode === 'edge' && selectedEdgeCount > 0
                  ? `${selectedEdgeCount} edge terpilih`
                  : selectionMode === 'vertex' && selectedVertexCount > 0
                  ? `${selectedVertexCount} vertex terpilih`
                  : 'Seluruh mesh';
              return (
                <div className="border-t border-white/10 pt-2.5 space-y-2 pb-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="flex items-center gap-1.5 text-[11px] font-semibold text-amber-300">
                      <Eraser className="w-3.5 h-3.5" />
                      <span>Limited Dissolve</span>
                    </span>
                    <span className="text-[10px] text-slate-400">
                      {scopeLabel}
                    </span>
                  </div>

                  <label className="flex items-center gap-2 text-xs text-slate-200">
                    <span className="w-24 shrink-0 text-[11px]">Max Angle</span>
                    <input
                      type="range"
                      min={1}
                      max={89}
                      step={1}
                      value={limitedDissolveAngle}
                      onChange={(e) => setLimitedDissolveAngle(Number(e.target.value))}
                      className="touch-slider flex-1"
                    />
                    <span className="w-9 text-right font-mono-num text-[11px] text-amber-200">
                      {limitedDissolveAngle}°
                    </span>
                  </label>

                  <div className="grid grid-cols-3 gap-1.5">
                    <button
                      type="button"
                      aria-pressed={limitedDissolveVerts}
                      onClick={() => setLimitedDissolveVerts((v) => !v)}
                      className={`min-h-[34px] px-1.5 rounded-lg border text-[10.5px] font-semibold transition-colors ${
                        limitedDissolveVerts
                          ? 'bg-amber-500/20 border-amber-400/60 text-amber-100'
                          : 'bg-[#222630] border-white/10 text-slate-400'
                      }`}
                    >
                      Vertex Rata
                    </button>
                    <button
                      type="button"
                      aria-pressed={limitedDissolveSeam}
                      onClick={() => setLimitedDissolveSeam((v) => !v)}
                      className={`min-h-[34px] px-1.5 rounded-lg border text-[10.5px] font-semibold transition-colors ${
                        limitedDissolveSeam
                          ? 'bg-rose-500/20 border-rose-400/60 text-rose-100'
                          : 'bg-[#222630] border-white/10 text-slate-400'
                      }`}
                    >
                      Jaga Seam
                    </button>
                    <button
                      type="button"
                      aria-pressed={limitedDissolveCrease}
                      onClick={() => setLimitedDissolveCrease((v) => !v)}
                      className={`min-h-[34px] px-1.5 rounded-lg border text-[10.5px] font-semibold transition-colors ${
                        limitedDissolveCrease
                          ? 'bg-fuchsia-500/20 border-fuchsia-400/60 text-fuchsia-100'
                          : 'bg-[#222630] border-white/10 text-slate-400'
                      }`}
                    >
                      Jaga Crease
                    </button>
                  </div>

                  <button
                    type="button"
                    disabled={!isMeshTarget}
                    onClick={() => {
                      onLimitedDissolve({
                        maxAngleDeg: limitedDissolveAngle,
                        dissolveVertices: limitedDissolveVerts,
                        delimitSeam: limitedDissolveSeam,
                        delimitCrease: limitedDissolveCrease,
                      });
                    }}
                    className="w-full min-h-[42px] px-3 rounded-lg border border-amber-500/45 bg-amber-500/20 hover:bg-amber-500/30 disabled:opacity-35 text-amber-100 text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors"
                  >
                    <Eraser className="w-3.5 h-3.5" />
                    <span>Terapkan Limited Dissolve</span>
                  </button>
                </div>
              );
            })()}

            {onApplySmoothTool && (() => {
              const activeObj = objects.find((o) => o.id === activeObjectId);
              const isMeshTarget = Boolean(
                activeObj &&
                  activeObj.objectType !== 'empty' &&
                  activeObj.objectType !== 'curve' &&
                  selectionMode !== 'bone'
              );
              const scopeLabel =
                selectionMode === 'face' && selectedFaceCount > 0
                  ? `${selectedFaceCount} face terpilih`
                  : selectionMode === 'edge' && selectedEdgeCount > 0
                  ? `${selectedEdgeCount} edge terpilih`
                  : selectionMode === 'vertex' && selectedVertexCount > 0
                  ? `${selectedVertexCount} vertex terpilih`
                  : 'Seluruh mesh';
              return (
                <div className="border-t border-white/10 pt-2.5 space-y-2 pb-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="flex items-center gap-1.5 text-[11px] font-semibold text-amber-300">
                      <Waves className="w-3.5 h-3.5" />
                      <span>Smooth Tool</span>
                    </span>
                    <span className="text-[10px] text-slate-400">{scopeLabel}</span>
                  </div>

                  <div className="grid grid-cols-2 gap-1.5">
                    {([
                      { id: 'laplacian' as const, label: 'Laplacian' },
                      { id: 'standard' as const, label: 'Relax (Taubin)' },
                    ]).map((m) => (
                      <button
                        key={m.id}
                        type="button"
                        aria-pressed={smoothToolMode === m.id}
                        onClick={() => setSmoothToolMode(m.id)}
                        className={`min-h-[36px] px-2 rounded-lg border text-xs font-semibold transition-colors ${
                          smoothToolMode === m.id
                            ? 'bg-amber-400/20 border-amber-300/80 text-amber-100'
                            : 'bg-[#222630] border-white/10 text-slate-300 hover:bg-[#2a2f3b]'
                        }`}
                      >
                        {m.label}
                      </button>
                    ))}
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-1">
                    <label className="flex items-center gap-2 text-xs text-slate-200">
                      <span className="w-16 shrink-0 text-[11px]">Faktor</span>
                      <input
                        type="range"
                        min={0.05}
                        max={1}
                        step={0.05}
                        value={smoothToolFactor}
                        onChange={(e) => setSmoothToolFactor(parseFloat(e.target.value))}
                        className="touch-slider flex-1"
                      />
                      <span className="w-10 text-right font-mono-num text-[11px] text-amber-200">
                        {smoothToolFactor.toFixed(2)}
                      </span>
                    </label>
                    <label className="flex items-center gap-2 text-xs text-slate-200">
                      <span className="w-16 shrink-0 text-[11px]">Iterasi</span>
                      <input
                        type="range"
                        min={1}
                        max={20}
                        step={1}
                        value={smoothToolIterations}
                        onChange={(e) => setSmoothToolIterations(parseInt(e.target.value, 10))}
                        className="touch-slider flex-1"
                      />
                      <span className="w-10 text-right font-mono-num text-[11px] text-amber-200">
                        {smoothToolIterations}×
                      </span>
                    </label>
                  </div>

                  <button
                    type="button"
                    aria-pressed={smoothToolPreserveVolume}
                    onClick={() => setSmoothToolPreserveVolume((v) => !v)}
                    className={`w-full min-h-[36px] px-3 rounded-lg border text-[11px] font-semibold flex items-center justify-between transition-colors ${
                      smoothToolPreserveVolume
                        ? 'bg-[#252b38] border-amber-400/50 text-amber-100'
                        : 'bg-[#181c24] border-white/10 text-slate-400'
                    }`}
                  >
                    <span>Jaga Volume</span>
                    <span>{smoothToolPreserveVolume ? 'ON' : 'OFF'}</span>
                  </button>

                  <button
                    type="button"
                    disabled={!isMeshTarget}
                    onClick={() => {
                      triggerToolPulse('smooth-tool');
                      onApplySmoothTool({
                        mode: smoothToolMode,
                        factor: smoothToolFactor,
                        iterations: smoothToolIterations,
                        preserveVolume: smoothToolPreserveVolume,
                      });
                    }}
                    className={`tool-btn-tap w-full min-h-[42px] px-3 rounded-lg border text-xs font-semibold flex items-center justify-center gap-1.5 disabled:opacity-35 disabled:cursor-not-allowed ${
                      toolPulseId === 'smooth-tool'
                        ? 'bg-amber-400 border-amber-100 text-slate-950 tool-btn-pulse'
                        : 'border-amber-400/60 bg-amber-500/20 hover:bg-amber-500/30 text-amber-100'
                    }`}
                  >
                    <Waves className="w-3.5 h-3.5" />
                    <span>Terapkan Smooth</span>
                  </button>
                </div>
              );
            })()}

            {onLoftCurves && (
              <CurveLoftSection
                objects={objects}
                selectedObjectIds={selectedObjectIds}
                onLoftCurves={onLoftCurves}
                onStartDrawCurve={onStartDrawCurve}
              />
            )}

            {onSetHideVolumeMode && (
              <div className="border-t border-white/10 pt-2.5 space-y-2 pb-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-semibold text-cyan-300">
                    Hide Tool (Potong View 3D)
                  </span>
                  <span className="text-[10px] text-slate-400">
                    {hideVolumeMode === 'off' ? 'Nonaktif' : hideVolumeMode === 'plane' ? 'Plane Aktif' : 'Box Aktif'}
                  </span>
                </div>
                <div className="grid grid-cols-3 gap-1.5">
                  {([
                    { id: 'off' as const, label: 'OFF' },
                    { id: 'plane' as const, label: 'Plane' },
                    { id: 'box' as const, label: 'Box' },
                  ]).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => {
                        onSetHideVolumeMode(opt.id);
                        if (opt.id !== 'off') onOpenToolSettings(null);
                      }}
                      className={`min-h-[36px] px-2 rounded-lg border text-xs font-semibold transition-colors ${
                        hideVolumeMode === opt.id
                          ? opt.id === 'off'
                            ? 'bg-white/10 border-white/25 text-slate-100'
                            : 'bg-cyan-500/25 border-cyan-400 text-cyan-100'
                          : 'bg-[#222630] border-white/10 text-slate-300'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
                <p className="text-[10px] text-slate-400">
                  Sembunyikan sebagian objek dengan Infinite Plane atau Box. Bagian yang tersembunyi tidak bisa dipilih atau diedit.
                </p>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Transform Tool Settings Panel (shown ONLY on long-press hold) */}
      {openToolSettings === 'transform' && !activeDrawer && !paintEnabled && (
        <div className="w-full px-3 py-2.5 bg-[#1c212b] border-t border-sky-500/40">
          <div className="max-w-3xl mx-auto space-y-2.5">
            <div className="flex items-center justify-between gap-3">
              <div className="min-w-0">
                <div className="text-xs font-semibold text-sky-300">Pengaturan Gizmo Transformasi</div>
                <p className="text-[11px] text-slate-400 mt-0.5">Aktif pada tampilan Front, Back, Left, Right, Top, atau Bottom. Rotate: seret titik pusat sekali untuk menetapkan garis 0°, lalu seret melingkar.</p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={onToggleFixedViewportController}
                  aria-pressed={fixedViewportController}
                  className={`min-h-[38px] px-3 rounded-lg border text-xs font-semibold transition-colors ${
                    fixedViewportController
                      ? 'bg-sky-500/20 border-sky-400 text-sky-200'
                      : 'bg-[#262b38] border-white/10 text-slate-300'
                  }`}
                >
                  Gizmo sederhana: {fixedViewportController ? 'ON' : 'OFF'}
                </button>
                <button
                  type="button"
                  onClick={() => onOpenToolSettings(null)}
                  aria-label="Tutup pengaturan gizmo"
                  className="min-w-[36px] min-h-[36px] rounded-lg bg-[#262b38] text-slate-300 flex items-center justify-center"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>
            {selectionMode !== 'object' && selectionMode !== 'group' && selectionMode !== 'bone' && renderProportionalEditingCard()}
          </div>
        </div>
      )}

      {/* Bridge Tool Settings Panel (shown ONLY on long-press hold) */}
      {openToolSettings === 'bridge' && !activeDrawer && !paintEnabled && (
        <div className="w-full px-3 py-2.5 bg-[#1c212b] border-t border-sky-500/40">
          <div className="max-w-3xl mx-auto space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-sky-300">
                Pengaturan Bridge Edge Loop
              </span>
              <div className="flex items-center gap-2">
                {bridgeSession ? (
                  <>
                    <button
                      type="button"
                      onClick={() => {
                        onCancelBridge();
                        onOpenToolSettings(null);
                      }}
                      className="min-h-[36px] px-3 rounded-lg bg-[#262b38] text-xs font-medium text-slate-300"
                    >
                      Batal
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        onCommitBridge();
                        onOpenToolSettings(null);
                      }}
                      className="min-h-[36px] px-4 rounded-lg bg-sky-500 text-slate-950 text-xs font-bold"
                    >
                      Selesai
                    </button>
                  </>
                ) : (
                  <>
                    {bridgeReady && (
                      <button
                        type="button"
                        onClick={() => {
                          onOpenToolSettings(null);
                          onStartBridge();
                        }}
                        className="min-h-[36px] px-3.5 rounded-lg bg-sky-500 text-slate-950 text-xs font-bold"
                      >
                        Terapkan
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => onOpenToolSettings(null)}
                      aria-label="Tutup pengaturan Bridge"
                      className="min-w-[36px] min-h-[36px] rounded-lg bg-[#262b38] text-slate-300 flex items-center justify-center"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </>
                )}
              </div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-x-4 gap-y-1">
              <label className="flex items-center gap-2 text-xs text-slate-200">
                <span className="w-16 shrink-0">Segmen</span>
                <input
                  type="range"
                  min={1}
                  max={10}
                  step={1}
                  value={activeBridgeValues.segments}
                  onChange={(e) => {
                    const seg = parseInt(e.target.value, 10);
                    onUpdateBridgeSettings({ segments: seg });
                    if (bridgeSession) {
                      onUpdateBridge(seg, bridgeSession.twist, bridgeSession.bulge);
                    }
                  }}
                  className="touch-slider flex-1"
                />
                <span className="w-6 text-right font-mono-num">
                  {activeBridgeValues.segments}
                </span>
              </label>
              <label className="flex items-center gap-2 text-xs text-slate-200">
                <span className="w-16 shrink-0">Bulge</span>
                <input
                  type="range"
                  min={-1.5}
                  max={1.5}
                  step={0.05}
                  value={activeBridgeValues.bulge}
                  onChange={(e) => {
                    const bulge = parseFloat(e.target.value);
                    onUpdateBridgeSettings({ bulge });
                    if (bridgeSession) {
                      onUpdateBridge(bridgeSession.segments, bridgeSession.twist, bulge);
                    }
                  }}
                  className="touch-slider flex-1"
                />
                <span className="w-10 text-right font-mono-num">
                  {activeBridgeValues.bulge.toFixed(2)}
                </span>
              </label>
              <label className="flex items-center gap-2 text-xs text-slate-200">
                <span className="w-16 shrink-0">Twist</span>
                <input
                  type="range"
                  min={-4}
                  max={4}
                  step={1}
                  value={activeBridgeValues.twist}
                  onChange={(e) => {
                    const twist = parseInt(e.target.value, 10);
                    onUpdateBridgeSettings({ twist });
                    if (bridgeSession) {
                      onUpdateBridge(bridgeSession.segments, twist, bridgeSession.bulge);
                    }
                  }}
                  className="touch-slider flex-1"
                />
                <span className="w-6 text-right font-mono-num">
                  {activeBridgeValues.twist}
                </span>
              </label>
            </div>
          </div>
        </div>
      )}

      {/* Pie Tool Settings Panel (single-side hinged wedge extrude with Rotate gizmo) */}
      {openToolSettings === 'pie' && !activeDrawer && !paintEnabled && pieSettings && (
        <div className="w-full px-3 py-2.5 bg-[#1c212b] border-t border-fuchsia-500/40">
          <div className="max-w-3xl mx-auto space-y-2">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <span className="text-xs font-semibold text-fuchsia-300 flex items-center gap-1.5">
                <PieChart className="w-3.5 h-3.5" />
                Pie Tool · Extrude 1 Sisi (Putar)
              </span>
              <div className="flex items-center gap-1.5">
                {pieSession && onCyclePieHinge && (
                  <button
                    type="button"
                    onClick={onCyclePieHinge}
                    className="min-h-[34px] px-2.5 rounded-lg bg-[#262b38] hover:bg-[#313849] border border-white/10 text-[11px] font-semibold text-cyan-200"
                    title="Ganti sisi engsel (pivot) pada face"
                  >
                    Engsel #{pieSession.hingeIndex + 1}
                  </button>
                )}
                {pieSession ? (
                  <>
                    <button
                      type="button"
                      onClick={() => {
                        onCancelPie?.();
                        onOpenToolSettings(null);
                      }}
                      className="min-h-[34px] px-2.5 rounded-lg bg-[#262b38] text-xs font-medium text-slate-300"
                    >
                      Batal
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        onApplyPie?.();
                        onOpenToolSettings(null);
                      }}
                      className="min-h-[34px] px-3 rounded-lg bg-fuchsia-400 text-slate-950 text-xs font-bold"
                    >
                      Terapkan
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    onClick={() => onOpenToolSettings(null)}
                    aria-label="Tutup panel Pie Tool"
                    className="min-w-[34px] min-h-[34px] rounded-lg bg-[#262b38] text-slate-300 flex items-center justify-center"
                  >
                    <X className="w-4 h-4" />
                  </button>
                )}
              </div>
            </div>

            {pieSession && (
              <div className="space-y-1.5">
                <label className="flex items-center gap-2 text-xs text-slate-200">
                  <span className="w-28 shrink-0">Sudut Pie</span>
                  <input
                    type="range"
                    min={-180}
                    max={180}
                    step={1}
                    value={Math.round(pieSession.signedAngleDeg)}
                    onChange={(e) => onUpdatePieAngle?.(Number(e.target.value))}
                    className="touch-slider flex-1"
                  />
                  <span className="w-10 text-right font-mono-num">
                    {Math.round(pieSession.angleDeg)}°
                  </span>
                </label>

                <label className="flex items-center gap-2 text-xs text-slate-200">
                  <span className="w-28 shrink-0">Edge Antara</span>
                  <input
                    type="range"
                    min={0}
                    max={24}
                    step={1}
                    value={pieSettings.innerEdges}
                    onChange={(e) =>
                      onUpdatePieSettings?.({ innerEdges: Number(e.target.value) })
                    }
                    className="touch-slider flex-1"
                  />
                  <span className="w-10 text-right font-mono-num">
                    {pieSettings.innerEdges}
                  </span>
                </label>

                <button
                  type="button"
                  role="switch"
                  aria-checked={pieSettings.sideEdgesOnly}
                  onClick={() =>
                    onUpdatePieSettings?.({ sideEdgesOnly: !pieSettings.sideEdgesOnly })
                  }
                  className="w-full min-h-[36px] px-2.5 rounded-lg bg-[#151922] border border-white/10 flex items-center justify-between gap-2 text-xs text-slate-200"
                >
                  <span>Hanya edge sisi samping (bukan atas/bawah)</span>
                  <span
                    className={`w-9 h-5 rounded-full p-0.5 transition-colors shrink-0 ${
                      pieSettings.sideEdgesOnly ? 'bg-fuchsia-400' : 'bg-slate-600'
                    }`}
                  >
                    <span
                      className={`block w-4 h-4 rounded-full bg-white transition-transform ${
                        pieSettings.sideEdgesOnly ? 'translate-x-4' : 'translate-x-0'
                      }`}
                    />
                  </span>
                </button>
                <p className="text-[10px] text-slate-400 leading-snug">
                  Ketuk <strong>Pie</strong> untuk memutar langsung dengan 2 ring gizmo (<strong className="text-red-300">X</strong> / <strong className="text-emerald-300">Y</strong>) di tengah face. Arah putar otomatis menentukan engsel agar pie selalu keluar.
                </p>
              </div>
            )}
            {!pieSession && (
              <p className="text-[11px] text-slate-400">
                Pilih satu <strong className="text-slate-200">Face</strong> di mode Edit lalu ketuk tombol <strong>Pie</strong> untuk membuka irisan 1 sisi langsung di viewport.
              </p>
            )}

            {pieSettings.curveBounds && (
              <CurveBoundsPicker
                value={pieSettings.curveBounds}
                objects={objects}
                accent="fuchsia"
                activePickSlot={
                  curveBoundPickTarget?.owner === 'pie'
                    ? curveBoundPickTarget.slot
                    : null
                }
                onStartPickSlot={
                  onStartCurveBoundPick
                    ? (slot) => onStartCurveBoundPick({ owner: 'pie', slot })
                    : undefined
                }
                onCancelPick={onCancelCurveBoundPick}
                onChange={(nextBounds) =>
                  onUpdatePieSettings?.({ curveBounds: nextBounds })
                }
              />
            )}
          </div>
        </div>
      )}

      {/* Extrude Tool Settings Panel (long-press Extrude button) */}
      {openToolSettings === 'extrude' && !activeDrawer && !paintEnabled && extrudeCurveBounds && onUpdateExtrudeCurveBounds && (
        <div className="w-full px-3 py-2.5 bg-[#1c212b] border-t border-amber-500/40">
          <div className="max-w-3xl mx-auto space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-amber-300 flex items-center gap-1.5">
                <ArrowUpFromLine className="w-3.5 h-3.5" />
                Pengaturan Extrude
              </span>
              <button
                type="button"
                onClick={() => onOpenToolSettings(null)}
                aria-label="Tutup panel Extrude"
                className="min-w-[34px] min-h-[34px] rounded-lg bg-[#262b38] text-slate-300 flex items-center justify-center"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <CurveBoundsPicker
              value={extrudeCurveBounds}
              objects={objects}
              accent="amber"
              activePickSlot={
                curveBoundPickTarget?.owner === 'extrude'
                  ? curveBoundPickTarget.slot
                  : null
              }
              onStartPickSlot={
                onStartCurveBoundPick
                  ? (slot) => onStartCurveBoundPick({ owner: 'extrude', slot })
                  : undefined
              }
              onCancelPick={onCancelCurveBoundPick}
              onChange={onUpdateExtrudeCurveBounds}
            />

            <p className="text-[10px] text-slate-400 leading-snug">
              Pilih face atau edge lalu seret gizmo <strong>Extrude</strong> di viewport. Batas curve akan menskalakan face baru secara otomatis saat ditarik.
            </p>
          </div>
        </div>
      )}

      {/* Loop Cut Tool Settings Panel (shown ONLY on long-press hold) */}
      {openToolSettings === 'loopCut' && !activeDrawer && !paintEnabled && (
        <div className="w-full px-3 py-2.5 bg-[#1c212b] border-t border-emerald-500/40">
          <div className="max-w-3xl mx-auto space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-emerald-300">
                Pengaturan Loop Cut
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    onUpdateLoopCutSettings({ slide: 0.5 });
                    if (loopCutSession) {
                      onUpdateLoopCut(0.5, loopCutSession.cuts);
                    }
                  }}
                  className="min-h-[36px] px-3 rounded-lg bg-[#262b38] text-xs font-medium text-slate-300"
                >
                  Tengah
                </button>
                {loopCutSession ? (
                  <>
                    <button
                      type="button"
                      onClick={() => {
                        onCancelLoopCut();
                        onOpenToolSettings(null);
                      }}
                      className="min-h-[36px] px-3 rounded-lg bg-[#262b38] text-xs font-medium text-slate-300"
                    >
                      Batal
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        onCommitLoopCut();
                        onOpenToolSettings(null);
                      }}
                      className="min-h-[36px] px-4 rounded-lg bg-emerald-500 text-slate-950 text-xs font-bold"
                    >
                      Selesai
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    onClick={() => onOpenToolSettings(null)}
                    aria-label="Tutup pengaturan Loop Cut"
                    className="min-w-[36px] min-h-[36px] rounded-lg bg-[#262b38] text-slate-300 flex items-center justify-center"
                  >
                    <X className="w-4 h-4" />
                  </button>
                )}
              </div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-1">
              <label className="flex items-center gap-2 text-xs text-slate-200">
                <span className="w-20 shrink-0">Jumlah Cut</span>
                <input
                  type="range"
                  min={1}
                  max={6}
                  step={1}
                  value={activeLoopCutValues.cuts}
                  onChange={(e) => {
                    const cuts = parseInt(e.target.value, 10);
                    onUpdateLoopCutSettings({ cuts });
                    if (loopCutSession) {
                      onUpdateLoopCut(loopCutSession.slide, cuts);
                    }
                  }}
                  className="touch-slider flex-1"
                />
                <span className="w-6 text-right font-mono-num">
                  {activeLoopCutValues.cuts}
                </span>
              </label>
              <label className="flex items-center gap-2 text-xs text-slate-200">
                <span className="w-20 shrink-0">Geser</span>
                <input
                  type="range"
                  min={0.08}
                  max={0.92}
                  step={0.02}
                  value={activeLoopCutValues.slide}
                  onChange={(e) => {
                    const slide = parseFloat(e.target.value);
                    onUpdateLoopCutSettings({ slide });
                    if (loopCutSession) {
                      onUpdateLoopCut(slide, loopCutSession.cuts);
                    }
                  }}
                  className="touch-slider flex-1"
                />
                <span className="w-10 text-right font-mono-num">
                  {Math.round(activeLoopCutValues.slide * 100)}%
                </span>
              </label>
            </div>
          </div>
        </div>
      )}

      {/* Smear Tool Settings Panel (shown ONLY on long-press hold) */}
      {openToolSettings === 'smear' && !activeDrawer && !paintEnabled && (
        <div className="w-full px-3 py-2 bg-[#1c212b] border-t border-cyan-500/40">
          <div className="max-w-3xl mx-auto space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-cyan-300">
                Pengaturan Smear Vertex
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() =>
                    onUpdateSmearSettings({
                      affectBackfaces: !smearSettings.affectBackfaces,
                    })
                  }
                  className={`min-h-[34px] px-3 rounded-lg text-[11px] font-semibold border transition-colors whitespace-nowrap ${
                    smearSettings.affectBackfaces
                      ? 'bg-cyan-500/20 border-cyan-400 text-cyan-200'
                      : 'bg-[#262b38] border-white/10 text-slate-300'
                  }`}
                >
                  Tembus: {smearSettings.affectBackfaces ? 'ON' : 'OFF'}
                </button>
                <button
                  type="button"
                  onClick={() => onOpenToolSettings(null)}
                  aria-label="Tutup pengaturan Smear"
                  className="min-w-[34px] min-h-[34px] rounded-lg bg-[#262b38] text-slate-300 flex items-center justify-center"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>
            <button
              type="button"
              onClick={() => onUpdateSmearSettings({ constantScreenSize: !smearSettings.constantScreenSize })}
              aria-pressed={smearSettings.constantScreenSize}
              className={`min-h-[36px] w-full px-3 rounded-lg border text-[11px] font-semibold text-left transition-colors ${smearSettings.constantScreenSize !== false ? 'bg-cyan-500/15 border-cyan-400/50 text-cyan-200' : 'bg-[#262b38] border-white/10 text-slate-300'}`}
            >
              Ukuran tetap saat zoom: {smearSettings.constantScreenSize !== false ? 'ON' : 'OFF'}
            </button>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-1">
              <label className="flex items-center gap-2 text-xs text-slate-200">
                <span className="w-20 shrink-0">Radius</span>
                <input
                  type="range"
                  min={30}
                  max={220}
                  step={5}
                  value={smearSettings.radius}
                  onChange={(e) =>
                    onUpdateSmearSettings({
                      radius: parseInt(e.target.value, 10),
                    })
                  }
                  className="touch-slider flex-1"
                />
                <span className="w-12 text-right font-mono-num">
                  {smearSettings.radius}px
                </span>
              </label>
              <label className="flex items-center gap-2 text-xs text-slate-200">
                <span className="w-20 shrink-0">Kekuatan</span>
                <input
                  type="range"
                  min={0.1}
                  max={1}
                  step={0.05}
                  value={smearSettings.strength}
                  onChange={(e) =>
                    onUpdateSmearSettings({
                      strength: parseFloat(e.target.value),
                    })
                  }
                  className="touch-slider flex-1"
                />
                <span className="w-12 text-right font-mono-num">
                  {Math.round(smearSettings.strength * 100)}%
                </span>
              </label>
            </div>
          </div>
        </div>
      )}

      {/* Subdivide Tool Settings Panel (shown ONLY on long-press hold) */}
      {openToolSettings === 'subdivide' && !activeDrawer && !paintEnabled && (
        <div className="w-full px-3 py-2 bg-[#1c212b] border-t border-amber-500/40">
          <div className="max-w-3xl mx-auto flex items-center justify-between gap-3 flex-wrap">
            <div className="flex items-center gap-2">
              <span className="text-xs font-semibold text-amber-300">
                Pengaturan Subdivide
              </span>
              <div className="flex items-center gap-1">
                {([1, 2] as const).map((lvl) => (
                  <button
                    key={lvl}
                    type="button"
                    onClick={() => onUpdateSubdivSettings({ levels: lvl })}
                    className={`min-w-[44px] min-h-[34px] px-2.5 rounded-lg text-xs font-semibold border transition-colors ${
                      subdivSettings.levels === lvl
                        ? 'bg-amber-500 text-slate-950 border-amber-400'
                        : 'bg-[#262b38] border-white/10 text-slate-300'
                    }`}
                  >
                    {lvl}x
                  </button>
                ))}
              </div>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  onOpenToolSettings(null);
                  onSubdivide();
                }}
                className="min-h-[34px] px-3.5 rounded-lg bg-amber-500 text-slate-950 text-xs font-bold"
              >
                Terapkan
              </button>
              <button
                type="button"
                onClick={() => onOpenToolSettings(null)}
                aria-label="Tutup pengaturan Subdivide"
                className="min-w-[34px] min-h-[34px] rounded-lg bg-[#262b38] text-slate-300 flex items-center justify-center"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>
        </div>
      )}

      {openToolSettings === 'gesture' && !activeDrawer && !paintEnabled && (
        <GestureEditorPanel
          templates={gestureTemplates}
          smartSnapAxis={gestureSmartSnap}
          onToggleSmartSnapAxis={() => onToggleGestureSmartSnap?.()}
          onSaveTemplate={(tpl) => onSaveGestureTemplate?.(tpl)}
          onToggleTemplateEnabled={(id) => onToggleGestureTemplateEnabled?.(id)}
          onDeleteTemplate={(id) => onDeleteGestureTemplate?.(id)}
          onResetDefaults={() => onResetGestureTemplates?.()}
          onStartGestureMode={() => {
            onOpenToolSettings(null);
            if (!gestureModeActive) onToggleGestureMode?.();
          }}
          onClose={() => onOpenToolSettings(null)}
        />
      )}

      {openToolSettings === 'bevel' && !activeDrawer && !paintEnabled && (
        <div className="w-full px-3 py-2.5 bg-[#1c212b] border-t border-orange-500/40">
          <div className="max-w-3xl mx-auto space-y-2">
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="text-xs font-semibold text-orange-300">
                  Bevel · {bevelGesturePhase === 'width' ? 'Tahap 1/2 · Width' : bevelGesturePhase === 'segments' ? 'Tahap 2/2 · Segments' : 'Preview'}
                </div>
                <div className="text-[11px] text-slate-400">
                  {bevelGesturePhase === 'width'
                    ? 'Cubit / renggangkan 2 jari atau geser slider Width'
                    : 'Cubit / renggangkan 2 jari atau geser slider Segments'}
                </div>
              </div>
              <button type="button" onClick={() => (onCancelBevel ? onCancelBevel() : onOpenToolSettings(null))} aria-label="Batalkan Bevel" className="min-w-[34px] min-h-[34px] rounded-lg bg-[#262b38] text-slate-300 flex items-center justify-center shrink-0"><X className="w-4 h-4" /></button>
            </div>
            <label className="flex items-center gap-2 text-xs text-slate-200">
              <span className="w-16 shrink-0">Width</span>
              <input
                type="range"
                min={0.005}
                max={0.48}
                step={0.005}
                value={bevelAmount}
                onChange={(e) => onUpdateBevelAmount(parseFloat(e.target.value))}
                className="touch-slider flex-1"
              />
              <span className="w-12 text-right font-mono-num">{bevelAmount.toFixed(3)}</span>
            </label>
            <label className="flex items-center gap-2 text-xs text-slate-200">
              <span className="w-16 shrink-0">Segments</span>
              <input
                type="range"
                min={1}
                max={12}
                step={1}
                value={bevelSegments}
                onChange={(e) => onUpdateBevelSegments(parseInt(e.target.value, 10))}
                className="touch-slider flex-1"
              />
              <span className="w-12 text-right font-mono-num">{bevelSegments}</span>
            </label>
            <div className="flex gap-2">
              <button type="button" onClick={() => (onCancelBevel ? onCancelBevel() : onOpenToolSettings(null))} className="flex-1 min-h-[38px] rounded-lg bg-[#262b38] text-slate-200 text-xs font-semibold">Batal</button>
              <button type="button" onClick={onBevel} className="flex-1 min-h-[38px] rounded-lg bg-amber-400 text-slate-950 text-xs font-bold">Terapkan Bevel</button>
            </div>
          </div>
        </div>
      )}
      {openToolSettings === 'slide' && !activeDrawer && !paintEnabled && (
        <div className="w-full px-3 py-2.5 bg-[#1c212b] border-t border-teal-500/40">
          <div className="max-w-3xl mx-auto space-y-2">
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="text-xs font-semibold text-teal-300">
                  {slideSession
                    ? slideSession.mode === 'vertex'
                      ? 'Slide Vertex'
                      : 'Slide Edge'
                    : 'Pengaturan Slide'}
                </div>
                <div className="text-[11px] text-slate-400">
                  {slideSession
                    ? 'Geser kiri/kanan di viewport atau atur slider di bawah'
                    : 'Pilih vertex atau edge, lalu ketuk Slide untuk menggeser langsung di viewport.'}
                </div>
              </div>
              <button
                type="button"
                onClick={() => (slideSession ? onCancelSlide() : onOpenToolSettings(null))}
                aria-label={slideSession ? 'Batalkan Slide' : 'Tutup panel Slide'}
                className="min-w-[34px] min-h-[34px] rounded-lg bg-[#262b38] text-slate-300 flex items-center justify-center shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            {slideSession && (
              <>
                <label className="flex items-center gap-2 text-xs text-slate-200">
                  <span className="w-14 shrink-0">Factor</span>
                  <input
                    type="range"
                    min={slideSession.clamp ? -0.98 : -1.5}
                    max={slideSession.clamp ? 0.98 : 1.5}
                    step={0.01}
                    value={slideSession.factor}
                    onChange={(e) => onUpdateSlide({ factor: parseFloat(e.target.value) })}
                    className="touch-slider flex-1"
                  />
                  <span className="w-12 text-right font-mono-num">{Math.round(slideSession.factor * 100)}%</span>
                </label>
                <div className="flex items-center gap-1.5 flex-wrap">
                  <button
                    type="button"
                    onClick={() => onUpdateSlide({ clamp: !slideSession.clamp })}
                    className={`min-h-[32px] px-2.5 rounded-lg text-[11px] font-semibold border ${
                      slideSession.clamp
                        ? 'bg-teal-500/20 border-teal-400 text-teal-200'
                        : 'bg-[#262b38] border-white/10 text-slate-300'
                    }`}
                  >
                    Clamp: {slideSession.clamp ? 'ON' : 'OFF'}
                  </button>
                  <button
                    type="button"
                    onClick={() => onUpdateSlide({ even: !slideSession.even })}
                    className={`min-h-[32px] px-2.5 rounded-lg text-[11px] font-semibold border ${
                      slideSession.even
                        ? 'bg-teal-500/20 border-teal-400 text-teal-200'
                        : 'bg-[#262b38] border-white/10 text-slate-300'
                    }`}
                  >
                    Even: {slideSession.even ? 'ON' : 'OFF'}
                  </button>
                  {slideSession.mode === 'vertex' && slideSession.maxRailCount > 1 && (
                    <button
                      type="button"
                      onClick={() => onUpdateSlide({ railIndex: (slideSession.railIndex + 1) % slideSession.maxRailCount })}
                      className="min-h-[32px] px-2.5 rounded-lg bg-[#262b38] border border-white/10 text-[11px] font-semibold text-amber-200"
                    >
                      Arah Rail {(slideSession.railIndex % slideSession.maxRailCount) + 1}/{slideSession.maxRailCount}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => onUpdateSlide({ factor: 0 })}
                    className="min-h-[32px] px-2.5 rounded-lg bg-[#262b38] text-[11px] font-medium text-slate-300"
                  >
                    0%
                  </button>
                </div>
                <div className="flex gap-2">
                  <button type="button" onClick={onCancelSlide} className="flex-1 min-h-[38px] rounded-lg bg-[#262b38] text-slate-200 text-xs font-semibold">Batal</button>
                  <button type="button" onClick={onCommitSlide} className="flex-1 min-h-[38px] rounded-lg bg-teal-500 text-slate-950 text-xs font-bold">Terapkan Slide</button>
                </div>
              </>
            )}
          </div>
        </div>
      )}
      {openToolSettings === 'inset' && !activeDrawer && !paintEnabled && (
        <div className="w-full px-3 py-2 bg-[#1c212b] border-t border-violet-500/40"><div className="max-w-3xl mx-auto space-y-2">
          <div className="flex items-center justify-between"><span className="text-xs font-semibold text-violet-300">Inset · Face Border</span><button type="button" onClick={() => onOpenToolSettings(null)} className="min-w-[34px] min-h-[34px] rounded-lg bg-[#262b38] text-slate-300 flex items-center justify-center"><X className="w-4 h-4" /></button></div>
          <label className="flex items-center gap-2 text-xs text-slate-200"><span className="w-16">Amount</span><input type="range" min={0.02} max={0.7} step={0.01} value={insetAmount} onChange={e => onUpdateInsetAmount(parseFloat(e.target.value))} className="touch-slider flex-1" /><span className="w-12 text-right font-mono-num">{Math.round(insetAmount*100)}%</span></label>
          <button type="button" onClick={onInset} className="w-full min-h-[40px] rounded-lg bg-violet-500 text-white text-xs font-bold">Apply Inset</button>
        </div></div>
      )}

      {/* Collection & Contextual Vertex Groups Panel */}
      {openToolSettings === 'vertex' && !activeDrawer && !paintEnabled && (
        <div className="w-full px-3 py-2 bg-[#1c212b] border-t border-amber-500/40">
          <div className="max-w-3xl mx-auto">
            <Tabs<'collections' | 'vertexGroups' | 'edgeGroups' | 'faceGroups'>
              ariaLabel="Collection, Vertex Groups, Edge Groups, dan Face Groups"
              value={effectiveCollectionSubTab}
              onChange={(next) => setCollectionSubTab(next)}
              accent="amber"
              surfaceClassName="bg-[#181c24]"
              panelClassName="p-2.5 max-h-[52vh] sm:max-h-[42vh] overflow-y-auto"
              items={[
                { id: 'collections', label: 'Collection', badge: collections.length, icon: <Folder className="w-3.5 h-3.5" /> },
                ...(canShowVertexGroupSubTab
                  ? [{ id: 'vertexGroups' as const, label: 'Vertex Groups', badge: `${selectedVertexCount}v`, icon: <Users className="w-3.5 h-3.5" /> }]
                  : []),
                ...(canShowEdgeGroupSubTab
                  ? [{ id: 'edgeGroups' as const, label: 'Edge Groups', badge: edgeGroups.length > 0 ? edgeGroups.length : `${selectedEdgeCount}e`, icon: <Scissors className="w-3.5 h-3.5" /> }]
                  : []),
                ...(canShowFaceGroupSubTab
                  ? [{ id: 'faceGroups' as const, label: 'Face Groups', badge: faceGroups.length > 0 ? faceGroups.length : `${selectedFaceCount}f`, icon: <Layers className="w-3.5 h-3.5" /> }]
                  : []),
              ]}
              rightSlot={
                <>
                  <button
                    type="button"
                    onClick={() => onOpenToolSettings(null)}
                    aria-label="Tutup panel Collection"
                    className="min-w-[32px] min-h-[32px] rounded-lg bg-[#262b38] text-slate-300 flex items-center justify-center"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </>
              }
            >
              {effectiveCollectionSubTab === 'collections' ? (
                <CollectionTreeView
                  objects={objects}
                  collections={collections}
                  objectGroups={objectGroups}
                  armatures={armatures}
                  activeObjectId={activeObjectId}
                  selectedObjectIds={selectedObjectIds}
                  selectedGroupId={selectedGroupId}
                  activeArmatureId={activeArmatureId}
                  rigSelection={rigSelection}
                  addonsState={addonsState}
                  compact
                  onSelectObject={onSelectObject}
                  onSelectGroup={onSelectGroup}
                  onUpdateObject={onUpdateObject}
                  onDeleteObject={onDeleteObjectById}
                  onSelectArmature={onSelectArmature}
                  onSelectBone={onSelectBone}
                  onToggleArmatureVisibility={onToggleArmatureVisibility}
                  onDeleteArmature={onDeleteArmature}
                  onMoveArmatureToCollection={onMoveArmatureToCollection}
                  onToggleArmatureCollection={onToggleArmatureCollection}
                  onToggleArmatureMultiCollection={onToggleArmatureMultiCollection}
                  onSetObjectParent={onSetObjectParent}
                  onMoveObjectToCollection={onMoveObjectToCollection}
                  onToggleObjectCollection={onToggleObjectCollection}
                  onToggleObjectMultiCollection={onToggleObjectMultiCollection}
                  onCreateCollection={onCreateCollection}
                  onToggleCollectionVisibility={onToggleCollectionVisibility}
                  onToggleCollectionCollapsed={onToggleCollectionCollapsed}
                  onDeleteCollection={onDeleteCollection}
                  onCreateObjectGroup={onCreateObjectGroup}
                  onToggleObjectGroupVisibility={onToggleObjectGroupVisibility}
                  onToggleObjectGroupCollapsed={onToggleObjectGroupCollapsed}
                  onDeleteObjectGroup={onDeleteObjectGroup}
                  onAssignObjectToGroup={onAssignObjectToGroup}
                  onAssignArmatureToGroup={onAssignArmatureToGroup}
                />
              ) : effectiveCollectionSubTab === 'vertexGroups' ? (
                <div className="space-y-3">
                  <VertexGroupsPanel
                    vertexGroups={vertexGroups}
                    vertexGroupCollections={vertexGroupCollections}
                    activeCollectionId={activeVertexGroupCollectionId}
                    vertexGroupNewVertexTarget={vertexGroupNewVertexTarget}
                    selectedVertexCount={selectedVertexCount}
                    onActiveCollectionChange={onActiveVertexGroupCollectionChange}
                    onCreateCollection={onCreateVertexGroupCollection}
                    onToggleCollectionCollapsed={onToggleVertexGroupCollectionCollapsed}
                    onDeleteCollection={onDeleteVertexGroupCollection}
                    onMoveGroupToCollection={onMoveVertexGroupToCollection}
                    onVertexGroupNewVertexTargetChange={onVertexGroupNewVertexTargetChange}
                    onCreateVertexGroup={onCreateVertexGroup}
                    onToggleVertexGroupVisibility={onToggleVertexGroupVisibility}
                    onToggleVertexGroupLock={onToggleVertexGroupLock}
                    onToggleVertexGroupExclusive={onToggleVertexGroupExclusive}
                    onAssignSelectedToGroup={onAssignSelectedToGroup}
                  />
                  <div className="pt-2.5 border-t border-white/10 space-y-2">
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <span className="text-[11px] font-semibold text-slate-200">
                        Tampilan Vertex
                      </span>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() =>
                            onUpdateVertexDisplay({
                              constantScreenSize: !vertexDisplay.constantScreenSize,
                            })
                          }
                          className={`min-h-[30px] px-2.5 rounded-lg text-[11px] font-semibold border transition-colors whitespace-nowrap ${
                            vertexDisplay.constantScreenSize
                              ? 'bg-amber-500/20 border-amber-400 text-amber-200'
                              : 'bg-[#262b38] border-white/10 text-slate-300'
                          }`}
                        >
                          Tetap Zoom: {vertexDisplay.constantScreenSize ? 'ON' : 'OFF'}
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            onUpdateVertexDisplay({ size: 1, constantScreenSize: false })
                          }
                          className="min-h-[30px] px-2.5 rounded-lg bg-[#262b38] border border-white/10 text-[11px] font-medium text-slate-300"
                        >
                          Reset
                        </button>
                      </div>
                    </div>
                    <label className="flex items-center gap-2 text-xs text-slate-200">
                      <span className="w-24 shrink-0">Ukuran Vertex</span>
                      <input
                        type="range"
                        min={0.2}
                        max={1.8}
                        step={0.05}
                        value={vertexDisplay.size}
                        onChange={(e) =>
                          onUpdateVertexDisplay({ size: parseFloat(e.target.value) })
                        }
                        className="touch-slider flex-1"
                      />
                      <span className="w-12 text-right font-mono-num">
                        {Math.round(vertexDisplay.size * 100)}%
                      </span>
                    </label>
                    <label className="flex items-center gap-2 text-xs text-slate-200">
                      <span className="w-24 shrink-0">Ukuran Curve</span>
                      <input
                        type="range"
                        min={0.25}
                        max={2.0}
                        step={0.05}
                        value={vertexDisplay.curvePointSize ?? 1}
                        onChange={(e) =>
                          onUpdateVertexDisplay({ curvePointSize: parseFloat(e.target.value) })
                        }
                        className="touch-slider flex-1"
                      />
                      <span className="w-12 text-right font-mono-num">
                        {Math.round((vertexDisplay.curvePointSize ?? 1) * 100)}%
                      </span>
                    </label>
                    <button
                      type="button"
                      onClick={() =>
                        onUpdateVertexDisplay({
                          curveConstantScreenSize:
                            vertexDisplay.curveConstantScreenSize === false,
                        })
                      }
                      className={`w-full min-h-[30px] px-2.5 rounded-lg text-[11px] font-semibold border transition-colors flex items-center justify-between ${
                        vertexDisplay.curveConstantScreenSize !== false
                          ? 'bg-sky-500/20 border-sky-400 text-sky-200'
                          : 'bg-[#262b38] border-white/10 text-slate-300'
                      }`}
                    >
                      <span>Handle &amp; Point Curve Tetap Zoom</span>
                      <span>
                        {vertexDisplay.curveConstantScreenSize !== false ? 'ON' : 'OFF'}
                      </span>
                    </button>
                  </div>
                </div>
              ) : effectiveCollectionSubTab === 'edgeGroups' ? (
                <EdgeGroupsPanel
                  edgeGroups={edgeGroups}
                  selectedEdgeCount={selectedEdgeCount}
                  onCreateEdgeGroup={(name, opts) => onCreateEdgeGroup?.(name, opts)}
                  onUpdateEdgeGroup={(groupId, patch) => onUpdateEdgeGroup?.(groupId, patch)}
                  onDeleteEdgeGroup={(groupId) => onDeleteEdgeGroup?.(groupId)}
                  onAssignSelectedEdges={(groupId) => onAssignSelectedEdgesToGroup?.(groupId)}
                  onRemoveSelectedEdges={(groupId) => onRemoveSelectedEdgesFromGroup?.(groupId)}
                  onSelectGroupEdges={(groupId) => onSelectEdgeGroupEdges?.(groupId)}
                  onRunUvUnwrap={() => onRunUvUnwrap?.()}
                />
              ) : (
                <FaceGroupsPanel
                  faceGroups={faceGroups}
                  selectedFaceCount={selectedFaceCount}
                  onCreateFaceGroup={(name, color) => onCreateFaceGroup?.(name, color)}
                  onUpdateFaceGroup={(groupId, patch) => onUpdateFaceGroup?.(groupId, patch)}
                  onDeleteFaceGroup={(groupId) => onDeleteFaceGroup?.(groupId)}
                  onAssignSelectedFaces={(groupId) => onAssignSelectedFacesToGroup?.(groupId)}
                  onRemoveSelectedFaces={(groupId) => onRemoveSelectedFacesFromGroup?.(groupId)}
                  onSelectGroupFaces={(groupId) => onSelectFaceGroupFaces?.(groupId)}
                />
              )}
            </Tabs>
          </div>
        </div>
      )}

      {/* Expandable Drawer Content */}
      {activeDrawer && children}

      </div>

      {/* Primary Thumb-Friendly Tool Bar */}
      <div className="relative z-[99975] w-full bg-[#161920] px-2 pb-0.5 pt-0.5 border-t border-white/10">
        <div className="flex items-center gap-1.5 w-full min-w-0 py-2 px-1.5 overflow-x-auto overscroll-x-contain touch-pan-x no-scrollbar max-w-5xl mx-auto">
          {curveSkinEditActive ? (
            <>
              {(
                [
                  {
                    id: 'select' as CurveSkinPenTool,
                    label: 'Select',
                    hint: 'Pilih titik, garis stick, atau geser handle Bezier',
                    icon: <MousePointer className="w-4 h-4" />,
                    activeCls: 'bg-sky-400 text-slate-950 font-semibold',
                  },
                  {
                    id: 'draw' as CurveSkinPenTool,
                    label: 'Draw',
                    hint: 'Gambar cabang Bezier baru (auto-join di titik silang)',
                    icon: <PenTool className="w-4 h-4" />,
                    activeCls: 'bg-amber-400 text-slate-950 font-semibold',
                  },
                  {
                    id: 'add' as CurveSkinPenTool,
                    label: 'Add Point',
                    hint: 'Ketuk garis stick untuk tambah titik kontrol',
                    icon: <PlusCircle className="w-4 h-4" />,
                    activeCls: 'bg-emerald-400 text-slate-950 font-semibold',
                  },
                  {
                    id: 'delete' as CurveSkinPenTool,
                    label: 'Delete',
                    hint: 'Ketuk titik atau garis stick untuk hapus',
                    icon: <MinusCircle className="w-4 h-4" />,
                    activeCls: 'bg-rose-400 text-slate-950 font-semibold',
                  },
                  {
                    id: 'convert' as CurveSkinPenTool,
                    label: 'Convert',
                    hint: 'Ketuk titik: sudut ↔ halus',
                    icon: <Spline className="w-4 h-4" />,
                    activeCls: 'bg-violet-400 text-slate-950 font-semibold',
                  },
                ]
              ).map((tool) => {
                const isActive = curveSkinPenTool === tool.id;
                return (
                  <button
                    key={tool.id}
                    type="button"
                    title={tool.hint}
                    aria-pressed={isActive}
                    onClick={() => onChangeCurveSkinPenTool?.(tool.id)}
                    className={`select-none min-w-[58px] min-h-[48px] px-2.5 rounded-xl flex flex-col items-center justify-center gap-0.5 shrink-0 transition-colors ${
                      isActive
                        ? tool.activeCls
                        : 'bg-[#222630] text-slate-200 hover:bg-[#2a2f3b]'
                    }`}
                  >
                    {tool.icon}
                    <span className="text-[10px] leading-tight whitespace-nowrap">
                      {tool.label}
                    </span>
                  </button>
                );
              })}
            </>
          ) : curveEditActive ? (
            <>
              {activeCurveType === 'bezier' ? (
                (
                  [
                    {
                      id: 'edit' as BezierPenTool,
                      label: 'Edit',
                      hint: 'Geser titik & handle Bezier',
                      icon: <MousePointer className="w-4 h-4" />,
                      activeCls: 'bg-sky-400 text-slate-950 font-semibold',
                    },
                    {
                      id: 'add' as BezierPenTool,
                      label: 'Add Point',
                      hint: 'Ketuk garis curve untuk tambah titik',
                      icon: <PlusCircle className="w-4 h-4" />,
                      activeCls: 'bg-emerald-400 text-slate-950 font-semibold',
                    },
                    {
                      id: 'delete' as BezierPenTool,
                      label: 'Delete Point',
                      hint: 'Ketuk titik untuk hapus',
                      icon: <MinusCircle className="w-4 h-4" />,
                      activeCls: 'bg-rose-400 text-slate-950 font-semibold',
                    },
                    {
                      id: 'convert' as BezierPenTool,
                      label: 'Convert',
                      hint: 'Ketuk titik: sudut ↔ halus · Seret titik/handle: bentuk lengkung / patahkan',
                      icon: <Spline className="w-4 h-4" />,
                      activeCls: 'bg-amber-400 text-slate-950 font-semibold',
                    },
                  ]
                ).map((tool) => {
                  const isActive = bezierPenTool === tool.id;
                  return (
                    <button
                      key={tool.id}
                      type="button"
                      title={tool.hint}
                      aria-pressed={isActive}
                      onClick={() => onChangeBezierPenTool?.(tool.id)}
                      className={`select-none min-w-[58px] min-h-[48px] px-2.5 rounded-xl flex flex-col items-center justify-center gap-0.5 shrink-0 transition-colors ${
                        isActive
                          ? tool.activeCls
                          : 'bg-[#222630] text-slate-200 hover:bg-[#2a2f3b]'
                      }`}
                    >
                      {tool.icon}
                      <span className="text-[10px] leading-tight whitespace-nowrap">
                        {tool.label}
                      </span>
                    </button>
                  );
                })
              ) : (
                <>
                  {onConvertActiveCurveToBezier && (
                    <button
                      type="button"
                      onClick={onConvertActiveCurveToBezier}
                      title="Ubah tipe curve ke Bezier untuk menampilkan handle & Pen Tool"
                      className="select-none min-h-[48px] px-3.5 rounded-xl bg-sky-400 hover:bg-sky-300 text-slate-950 text-xs font-bold flex items-center gap-1.5 shrink-0"
                    >
                      <Spline className="w-4 h-4" />
                      <span>Ubah ke Bezier</span>
                    </button>
                  )}
                  <span className="text-[11px] text-slate-400 px-1.5 whitespace-nowrap">
                    Ubah ke Bezier untuk Pen Tool
                  </span>
                </>
              )}

              {onExitCurveEdit && (
                <>
                  <div className="w-px h-8 bg-white/15 shrink-0 mx-0.5" />
                  <button
                    type="button"
                    onClick={onExitCurveEdit}
                    className="select-none min-w-[54px] min-h-[48px] px-2.5 rounded-xl bg-[#222630] hover:bg-[#2a2f3b] text-emerald-300 flex flex-col items-center justify-center gap-0.5 shrink-0"
                    title="Selesai edit curve"
                  >
                    <Check className="w-4 h-4" />
                    <span className="text-[10px] leading-tight">Selesai</span>
                  </button>
                </>
              )}
            </>
          ) : (
          <>
          {/* Transform Tools (including edit-mode-only Extrude gizmo & Smear brush) */}
          {(
            [
              { id: 'select', label: 'Pilih', icon: <MousePointer className="w-4 h-4" /> },
              { id: 'translate', label: 'Geser', icon: <Move className="w-4 h-4" /> },
              { id: 'rotate', label: 'Putar', icon: <RotateCw className="w-4 h-4" /> },
              { id: 'scale', label: 'Skala', icon: <Maximize2 className="w-4 h-4" /> },
              { id: 'extrude', label: 'Extrude', icon: <ArrowUpFromLine className="w-4 h-4" /> },
              { id: 'smear', label: 'Smear', icon: <Waves className="w-4 h-4" /> },
            ] as const
          ).map((tool) => {
            if (
              (selectionMode === 'object' || selectionMode === 'group') &&
              (tool.id === 'extrude' || tool.id === 'smear')
            ) {
              return null;
            }
            if (selectionMode === 'bone' && tool.id === 'smear') {
              return null;
            }
            const isBasicTool =
              tool.id === 'translate' || tool.id === 'rotate' || tool.id === 'scale';
            const inCombo = isBasicTool && comboTransformModes.includes(tool.id);
            const active =
              transformMode === tool.id || (comboTransformModes.length >= 2 && inCombo);
            const waitingForSelection = pendingTransformMode === tool.id;
            const activeStyle =
              tool.id === 'rotate' && comboTransformModes.length >= 2
                ? 'bg-orange-400 border-orange-200 text-slate-950 font-semibold ring-2 ring-orange-200/60'
                : tool.id === 'scale' && comboTransformModes.length >= 2
                ? 'bg-violet-400 border-violet-200 text-slate-950 font-semibold ring-2 ring-violet-200/60'
                : tool.id === 'translate' && comboTransformModes.length >= 2
                ? 'bg-sky-400 border-sky-200 text-slate-950 font-semibold ring-2 ring-sky-200/60'
                : undefined;
            const handleToolTap = () => {
              if (!isBasicTool) {
                lastBasicTapRef.current = null;
                onSetComboTransformModes([]);
                onChangeTransformMode(active && tool.id !== 'select' ? 'select' : tool.id);
                return;
              }
              const now = performance.now();
              const prevTap = lastBasicTapRef.current;
              const currentBasicModes: BasicTransformMode[] =
                comboTransformModes.length >= 2
                  ? [...comboTransformModes]
                  : transformMode === 'translate' ||
                    transformMode === 'rotate' ||
                    transformMode === 'scale'
                  ? [transformMode]
                  : pendingTransformMode === 'translate' ||
                    pendingTransformMode === 'rotate' ||
                    pendingTransformMode === 'scale'
                  ? [pendingTransformMode]
                  : [];
              if (prevTap && prevTap.tool === tool.id && now - prevTap.time <= 340) {
                lastBasicTapRef.current = null;
                const nextSet = new Set<BasicTransformMode>(prevTap.prevModes);
                if (nextSet.has(tool.id)) nextSet.delete(tool.id);
                else nextSet.add(tool.id);
                const nextList = Array.from(nextSet);
                onSetComboTransformModes(nextList, tool.id);
                return;
              }
              lastBasicTapRef.current = {
                tool: tool.id,
                time: now,
                prevModes: currentBasicModes,
              };
              const isSoleActive =
                comboTransformModes.length < 2 && transformMode === tool.id;
              onSetComboTransformModes(isSoleActive ? [] : [tool.id], tool.id);
            };
            const holdHandlers = makeHoldHandlers(
              handleToolTap,
              isBasicTool
                ? () => onOpenToolSettings('transform')
                : tool.id === 'extrude'
                ? () => onOpenToolSettings('extrude')
                : tool.id === 'smear'
                ? () => onOpenToolSettings('smear')
                : tool.id === 'select'
                ? () => onOpenToolSettings('select')
                : undefined
            );
            const hasExtrudeBounds =
              tool.id === 'extrude' &&
              Boolean(extrudeCurveBounds?.enabled && countAssignedBoundCurves(extrudeCurveBounds) > 0);
            const btnVisualState: 'inactive' | 'active' | 'setup' = waitingForSelection
              ? 'setup'
              : active || (tool.id === 'extrude' && openToolSettings === 'extrude') || (tool.id === 'smear' && openToolSettings === 'smear') || (tool.id === 'select' && openToolSettings === 'select')
              ? 'active'
              : 'inactive';
            const btn = (
              <button
                key={tool.id}
                type="button"
                title={
                  waitingForSelection
                    ? `${tool.label}: pilih komponen untuk mengaktifkan`
                    : tool.id === 'extrude'
                    ? 'Ketuk untuk Extrude · Tahan lama untuk batas curve'
                    : tool.id === 'smear'
                    ? 'Ketuk untuk Smear · Tahan lama untuk pengaturan'
                    : tool.id === 'select'
                    ? 'Ketuk untuk Select · Tahan lama untuk mode seleksi'
                    : isBasicTool
                    ? `Ketuk 1× untuk ${tool.label} · Ketuk 2× untuk gabung/lepas kombo · Tahan lama untuk pengaturan`
                    : undefined
                }
                aria-pressed={active || waitingForSelection}
                {...holdHandlers}
                className={getToolBtnClass(tool.id, btnVisualState, {
                  customActiveCls: activeStyle,
                  extra: 'min-w-[54px]',
                })}
              >
                {comboTransformModes.length >= 2 && inCombo && (
                  <span className="absolute top-1 right-1 w-1.5 h-1.5 rounded-full bg-slate-950/75" />
                )}
                {hasExtrudeBounds && (
                  <span className="absolute top-1 right-1 w-1.5 h-1.5 rounded-full bg-emerald-300" />
                )}
                {tool.icon}
                <span className="text-[10px] leading-tight whitespace-nowrap">
                  {tool.label}
                </span>
              </button>
            );
            if (tool.id === 'extrude' && selectionMode !== 'bone' && onStartPie) {
              const pieActive = Boolean(pieSession || openToolSettings === 'pie');
              const pieReady = selectionMode === 'face' && hasSelection;
              return (
                <React.Fragment key="extrude-pie-pair">
                  {btn}
                  <button
                    type="button"
                    title="Ketuk untuk Pie Tool langsung di viewport · Tahan untuk opsi & batas curve"
                    aria-pressed={pieActive}
                    {...makeHoldHandlers(
                      () => {
                        if (selectionMode !== 'face' || (!hasSelection && !pieSession)) {
                          triggerToolPulse('pie');
                          onOpenToolSettings('pie');
                          return;
                        }
                        triggerToolPulse('pie');
                        onStartPie();
                      },
                      () => onOpenToolSettings('pie')
                    )}
                    className={getToolBtnClass(
                      'pie',
                      pieActive ? 'active' : pieReady ? 'ready' : 'inactive',
                      { extra: 'min-w-[52px]' }
                    )}
                  >
                    {Boolean(pieSettings?.curveBounds?.enabled && countAssignedBoundCurves(pieSettings.curveBounds) > 0) && (
                      <span className="absolute top-1 right-1 w-1.5 h-1.5 rounded-full bg-emerald-300" />
                    )}
                    <PieChart className="w-4 h-4" />
                    <span className="text-[10px] leading-tight whitespace-nowrap">Pie</span>
                  </button>
                </React.Fragment>
              );
            }
            return btn;
          })}

          {selectionMode === 'bone' ? (
            <>
              <div className="w-px h-8 bg-white/10 shrink-0 mx-0.5" />
              {onAddChildBone && (
                <button
                  type="button"
                  title="Tambah child bone pada ujung bone terpilih"
                  disabled={!hasSelection}
                  onClick={() => {
                    triggerToolPulse('add-child-bone');
                    onAddChildBone();
                  }}
                  className={getToolBtnClass('add-child-bone', hasSelection ? 'ready' : 'inactive', {
                    extra: 'min-w-[60px] px-3',
                  })}
                >
                  <Bone className="w-4 h-4" />
                  <span className="text-[10px] leading-tight whitespace-nowrap">+ Child</span>
                </button>
              )}
              <button
                type="button"
                title="Hapus bone terpilih"
                disabled={!hasSelection}
                onClick={() => {
                  triggerToolPulse('delete-bone');
                  onDeleteSelected();
                }}
                className={getToolBtnClass('delete-bone', 'inactive', {
                  extra: 'min-w-[54px] hover:text-rose-200 hover:bg-rose-500/15',
                })}
              >
                <Trash2 className="w-4 h-4" />
                <span className="text-[10px] leading-tight whitespace-nowrap">Hapus</span>
              </button>
            </>
          ) : selectionMode !== 'object' && selectionMode !== 'group' ? (
            <>
              <div className="w-px h-8 bg-white/10 shrink-0 mx-0.5" />

              {/* Bridge Edge Loop Tool (Neutral when inactive · Pulse flash on one-click apply · Long-press for settings) */}
              <button
                type="button"
                title="Ketuk untuk Bridge · Tahan lama untuk pengaturan"
                aria-pressed={Boolean(openToolSettings === 'bridge' || bridgeSession)}
                {...makeHoldHandlers(
                  () => {
                    triggerToolPulse('bridge');
                    if (bridgeSession || openToolSettings === 'bridge') {
                      onStartBridge();
                      onChangeTransformMode('select');
                    } else {
                      onStartBridge();
                    }
                  },
                  () => onOpenToolSettings('bridge')
                )}
                className={getToolBtnClass(
                  'bridge',
                  openToolSettings === 'bridge' || bridgeSession
                    ? 'active'
                    : bridgeReady
                    ? 'ready'
                    : 'inactive',
                  { extra: 'min-w-[58px] px-3' }
                )}
              >
                <GitCompareArrows className="w-4 h-4" />
                <span className="text-[10px] leading-tight whitespace-nowrap">Bridge</span>
              </button>

              {/* Loop Cut Tool (Neutral when inactive · Pulse flash when pre-selected edge cuts immediately · Setup pulse in pick mode) */}
              <button
                type="button"
                title="Ketuk untuk Loop Cut · Ketuk lagi untuk kembali ke Pilih · Tahan lama untuk pengaturan"
                aria-pressed={Boolean(loopCutPickMode || loopCutSession || openToolSettings === 'loopCut')}
                {...makeHoldHandlers(
                  () => {
                    triggerToolPulse('loopCut');
                    if (loopCutPickMode || loopCutSession || openToolSettings === 'loopCut') {
                      onStartLoopCut();
                      onChangeTransformMode('select');
                    } else {
                      onStartLoopCut();
                    }
                  },
                  () => onOpenToolSettings('loopCut')
                )}
                className={getToolBtnClass(
                  'loopCut',
                  loopCutPickMode
                    ? 'setup'
                    : loopCutSession || openToolSettings === 'loopCut'
                    ? 'active'
                    : selectionMode === 'edge' && hasSelection
                    ? 'ready'
                    : 'inactive',
                  { extra: 'min-w-[60px]' }
                )}
              >
                <Scissors className="w-4 h-4" />
                <span className="text-[10px] leading-tight whitespace-nowrap">Loop Cut</span>
              </button>

              {/* Subdivide (Neutral when inactive · Pulse flash on one-click · Long-press for settings) */}
              <button
                type="button"
                title="Ketuk untuk Subdivide · Tahan lama untuk pengaturan"
                aria-pressed={openToolSettings === 'subdivide'}
                {...makeHoldHandlers(
                  () => {
                    triggerToolPulse('subdivide');
                    onSubdivide();
                  },
                  () => onOpenToolSettings('subdivide')
                )}
                className={getToolBtnClass(
                  'subdivide',
                  openToolSettings === 'subdivide' ? 'active' : 'inactive',
                  { extra: 'min-w-[52px]' }
                )}
              >
                <SplitSquareVertical className="w-4 h-4" />
                <span className="text-[10px] leading-tight whitespace-nowrap">Subdiv</span>
              </button>

              {/* Slide */}
              <button
                type="button"
                title="Ketuk untuk Slide langsung di viewport · Tahan untuk pengaturan"
                aria-pressed={Boolean(slideSession || openToolSettings === 'slide')}
                {...makeHoldHandlers(
                  () => {
                    triggerToolPulse('slide');
                    onStartSlide();
                  },
                  () => onOpenToolSettings('slide')
                )}
                disabled={(selectionMode !== 'vertex' && selectionMode !== 'edge') || (!hasSelection && !slideSession)}
                className={getToolBtnClass(
                  'slide',
                  slideSession || openToolSettings === 'slide' ? 'active' : 'inactive',
                  { extra: 'min-w-[54px]' }
                )}
              >
                <MoveHorizontal className="w-4 h-4" />
                <span className="text-[10px] leading-tight whitespace-nowrap">Slide</span>
              </button>

              {/* Bevel (Sequence Step Edit — active animation whenever bevel mode is open!) */}
              <SequenceStepEdit
                active={openToolSettings === 'bevel'}
                variant="tool-button"
                step={bevelGesturePhase === 'segments' ? 2 : 1}
                steps={2}
                title="Bevel"
                instruction=""
              >
                <button
                  type="button"
                  title="Bevel · Pinch untuk Width dan Segments"
                  aria-pressed={openToolSettings === 'bevel'}
                  onClick={() => {
                    onOpenToolSettings('bevel');
                  }}
                  disabled={(selectionMode !== 'edge' || !hasSelection) && openToolSettings !== 'bevel'}
                  className={getToolBtnClass(
                    'bevel',
                    openToolSettings === 'bevel'
                      ? 'setup'
                      : selectionMode === 'edge' && hasSelection
                      ? 'ready'
                      : 'inactive',
                    { extra: 'min-w-[54px]' }
                  )}
                >
                  <Scissors className="w-4 h-4" />
                  <span className="text-[10px] leading-tight whitespace-nowrap">Bevel</span>
                </button>
              </SequenceStepEdit>

              {/* Inset */}
              <button
                type="button"
                title="Ketuk untuk Inset · Tahan untuk mengatur jumlah"
                aria-pressed={openToolSettings === 'inset'}
                {...makeHoldHandlers(
                  () => {
                    triggerToolPulse('inset');
                    onInset();
                  },
                  () => onOpenToolSettings('inset')
                )}
                disabled={selectionMode !== 'face' || !hasSelection}
                className={getToolBtnClass(
                  'inset',
                  openToolSettings === 'inset' ? 'active' : 'inactive',
                  { extra: 'min-w-[54px]' }
                )}
              >
                <SplitSquareVertical className="w-4 h-4" />
                <span className="text-[10px] leading-tight whitespace-nowrap">Inset</span>
              </button>

              {/* Tap to delete · long-press for dissolve/brush tools */}
              <button
                type="button"
                title="Ketuk untuk menghapus · Tahan lama untuk Delete Tools"
                aria-pressed={openToolSettings === 'delete' || deleteBrushMode}
                {...makeHoldHandlers(
                  () => {
                    triggerToolPulse('delete');
                    onDeleteSelected();
                  },
                  () => onOpenToolSettings('delete')
                )}
                className={getToolBtnClass(
                  'delete',
                  openToolSettings === 'delete' || deleteBrushMode ? 'danger-active' : 'inactive',
                  { extra: 'min-w-[52px] hover:text-rose-200 hover:bg-rose-500/15' }
                )}
              >
                <Trash2 className="w-4 h-4" />
                <span className="text-[10px] leading-tight whitespace-nowrap">Hapus</span>
              </button>
            </>
          ) : (
            <>
              <div className="w-px h-8 bg-white/10 shrink-0 mx-0.5" />
              <button
                type="button"
                aria-pressed={multiSelect}
                onClick={onToggleMultiSelect}
                title="Pilih lebih dari satu objek (pilihan #1 menjadi Parent pada Jadikan Anak)"
                className={getToolBtnClass('multi', multiSelect ? 'active' : 'inactive', {
                  extra: 'min-w-[54px]',
                })}
              >
                <Plus className="w-4 h-4" />
                <span className="text-[10px] leading-tight whitespace-nowrap">Multi</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  triggerToolPulse('delete-object');
                  onDeleteObject();
                }}
                disabled={!canDeleteObject}
                className={getToolBtnClass('delete-object', 'inactive', {
                  extra: 'min-w-[64px] hover:text-rose-200 hover:bg-rose-500/15',
                })}
              >
                <Trash2 className="w-4 h-4" />
                <span className="text-[10px] leading-tight whitespace-nowrap">Hapus Objek</span>
              </button>
            </>
          )}
          </>
          )}

          <div className="w-px h-8 bg-white/15 shrink-0 mx-0.5" />
          <button
            type="button"
            title="Ketuk untuk Gesture Tool · Tahan lama untuk Gesture Editor"
            aria-pressed={gestureModeActive || openToolSettings === 'gesture'}
            {...makeHoldHandlers(
              () => {
                onToggleGestureMode?.();
              },
              () => onOpenToolSettings('gesture')
            )}
            className={getToolBtnClass(
              'gesture',
              gestureModeActive
                ? 'setup'
                : openToolSettings === 'gesture'
                ? 'active'
                : 'inactive',
              { extra: 'min-w-[54px]' }
            )}
          >
            <PenTool className="w-4 h-4" />
            <span className="text-[10px] leading-tight whitespace-nowrap">Gesture</span>
          </button>
          <button
            type="button"
            title="Lainnya: Smooth, LoopTools, Flip / Mirror & Duplicate"
            aria-pressed={openToolSettings === 'more'}
            onClick={() => onOpenToolSettings(openToolSettings === 'more' ? null : 'more')}
            className={getToolBtnClass('more', openToolSettings === 'more' ? 'active' : 'inactive', {
              extra: 'min-w-[54px]',
            })}
          >
            <MoreHorizontal className="w-4 h-4" />
            <span className="text-[10px] leading-tight whitespace-nowrap">Lainnya</span>
          </button>
        </div>

        {scriptPanelOpen && (
          <section className="w-full max-w-5xl mx-auto mb-2 rounded-xl border border-sky-500/30 bg-[#0b1017] shadow-2xl overflow-hidden">
            <div className="flex items-center gap-2 px-3 py-2 border-b border-white/10">
              <Terminal className="w-4 h-4 text-sky-300" />
              <div className="flex-1 min-w-0">
                <div className="text-xs font-bold text-sky-200">Script</div>
                <div className="text-[10px] text-slate-500">Contoh script yang tersedia untuk dijalankan</div>
              </div>
              <button type="button" aria-label="Tutup panel script" onClick={() => setScriptPanelOpen(false)} className="min-w-8 min-h-8 rounded-md bg-white/5 text-slate-300">×</button>
            </div>
            <div className="p-3 grid grid-cols-1 gap-2">
              {editorScripts.length === 0 ? (
                <div className="py-5 text-center text-xs text-slate-500">
                  Belum ada script yang terdaftar.
                </div>
              ) : editorScripts.map((script) => (
                <button
                  key={script.id}
                  type="button"
                  onClick={() => onRunEditorScript(script.id)}
                  className="w-full min-h-12 px-3 py-2 rounded-lg border border-sky-400/30 bg-sky-500/10 text-left hover:bg-sky-500/20 active:bg-sky-500/30"
                >
                  <span className="block text-sm font-semibold text-sky-200">{script.name}</span>
                  {script.description && (
                    <span className="block mt-0.5 text-[10px] leading-snug text-slate-400">{script.description}</span>
                  )}
                </button>
              ))}
            </div>
          </section>
        )}

        {consoleOpen && (
          <section className="w-full max-w-5xl mx-auto mb-2 rounded-xl border border-emerald-500/30 bg-[#0b1017] shadow-2xl overflow-hidden">
            <div className="flex items-center gap-2 px-3 py-2 border-b border-white/10">
              <Terminal className="w-4 h-4 text-emerald-300" />
              <div className="flex-1 min-w-0">
                <div className="text-xs font-bold text-emerald-200">Runtime Console</div>
                <div className="text-[10px] text-slate-500">Log, warning, dan error dari sesi editor ini</div>
              </div>
              <button type="button" onClick={() => {
                const report = consoleEntries.map((entry) => `[${entry.time}] [${entry.level}] ${entry.message}`).join('\n');
                void navigator.clipboard?.writeText(report);
              }} className="min-h-8 px-2 rounded-md bg-white/5 text-[10px] text-slate-300">Salin</button>
              <button type="button" onClick={() => {
                setConsoleEntries([]);
                (window as any).__zeliyaConsoleEntries = [];
              }} className="min-h-8 px-2 rounded-md bg-white/5 text-[10px] text-slate-300">Bersihkan</button>
              <button type="button" aria-label="Tutup console" onClick={() => setConsoleOpen(false)} className="min-w-8 min-h-8 rounded-md bg-white/5 text-slate-300">×</button>
            </div>
            <div className="max-h-[min(42vh,320px)] overflow-auto p-2 font-mono text-[10px] sm:text-[11px] space-y-1">
              {consoleEntries.length === 0 ? (
                <div className="py-6 text-center text-slate-500">Belum ada log. Aktivitas runtime akan muncul di sini.</div>
              ) : consoleEntries.map((entry) => (
                <div key={entry.id} className={`rounded-md px-2 py-1.5 break-words whitespace-pre-wrap ${entry.level === 'error' ? 'bg-red-950/40 text-red-200' : entry.level === 'warn' ? 'bg-amber-950/30 text-amber-200' : 'text-slate-300'}`}>
                  <span className="text-slate-500">[{entry.time}]</span> <span className="font-bold uppercase">{entry.level}</span> {entry.message}
                </div>
              ))}
            </div>
          </section>
        )}

        {/* Drawer Tab Row */}
        <div
          className={`flex items-stretch justify-between gap-1 w-full min-w-0 max-w-5xl mx-auto ${
            activeDrawer || openToolSettings === 'vertex'
              ? 'mt-0 pt-0 sm:mt-1.5 sm:pt-1.5 sm:border-t sm:border-white/15'
              : 'mt-1.5 pt-1.5 border-t border-white/10'
          }`}
        >
          <div role="tablist" aria-label="Menu Panel Bawah" className="flex items-stretch flex-1 min-w-0 overflow-x-auto overscroll-x-contain touch-pan-x no-scrollbar pb-0.5">
            {(
              [
                { id: 'properties', label: 'Properties', icon: <SlidersHorizontal className="w-3.5 h-3.5 shrink-0" /> },
                { id: 'shapeKeys', label: 'Shape Keys', icon: <Waves className="w-3.5 h-3.5 shrink-0" /> },
                { id: 'customProperties', label: 'Custom Property', icon: <GitCompareArrows className="w-3.5 h-3.5 shrink-0" /> },
                { id: 'create', label: 'Tambah', icon: <Box className="w-3.5 h-3.5 shrink-0" /> },
                {
                  id: 'modifiers',
                  label: activeModifierCount > 0 ? `Mod · ${activeModifierCount}` : 'Modifier',
                  icon: <SlidersHorizontal className="w-3.5 h-3.5 shrink-0" />,
                },
                {
                  id: 'constraints',
                  label: activeConstraintCount > 0 ? `Constraint · ${activeConstraintCount}` : 'Constraint',
                  icon: <Link2 className="w-3.5 h-3.5 shrink-0" />,
                },
                {
                  id: 'rig',
                  label: armatureCount > 0 ? `Rig · ${armatureCount}` : 'Rig',
                  icon: <Bone className="w-3.5 h-3.5 shrink-0" />,
                },
                {
                  id: 'anim',
                  label: animTrackCount > 0 ? `Action · ${animTrackCount}` : 'Action',
                  icon: <Film className="w-3.5 h-3.5 shrink-0" />,
                },
                {
                  id: 'reference',
                  label: refCount > 0 ? `Ref · ${refCount}` : 'Ref',
                  icon: <Image className="w-3.5 h-3.5 shrink-0" />,
                },
                {
                  id: 'paint',
                  label: paintEnabled ? 'Paint · ON' : 'Paint',
                  icon: <Brush className="w-3.5 h-3.5 shrink-0" />,
                },
                { id: 'material', label: 'Material', icon: <Palette className="w-3.5 h-3.5 shrink-0" /> },
                { id: 'geonodes', label: 'Geo Nodes', icon: <GitBranch className="w-3.5 h-3.5 shrink-0" /> },
                { id: 'scene', label: 'Scene', icon: <Layers className="w-3.5 h-3.5 shrink-0" /> },
                {
                  id: 'addons',
                  label: enabledAddonCount > 0 ? `Add-on · ${enabledAddonCount}` : 'Add-on',
                  icon: <Puzzle className="w-3.5 h-3.5 shrink-0" />,
                },
                {
                  id: 'vertex',
                  label: collections.length > 0 ? `Collection · ${collections.length}` : 'Collection',
                  icon: <Folder className="w-3.5 h-3.5 shrink-0" />,
                },
                { id: 'settings', label: 'Setting', icon: <Settings className="w-3.5 h-3.5 shrink-0" /> },
                { id: 'help', label: 'Help', icon: <HelpCircle className="w-3.5 h-3.5 shrink-0" /> },
              ] as { id: DrawerTab | 'vertex' | 'geonodes' | 'help'; label: string; icon: React.ReactNode }[]
            ).map((tab, idx) => {
              const hasOpenPanel = Boolean(activeDrawer || openToolSettings === 'vertex');
              const isOpen = tab.id === 'vertex'
                ? openToolSettings === 'vertex'
                : tab.id === 'geonodes'
                ? geometryWorkspaceOpen
                : tab.id === 'help'
                ? helpOpen
                : activeDrawer === tab.id || (tab.id === 'material' && materialWorkspaceOpen);
              return (
                <React.Fragment key={tab.id}>
                  {idx > 0 && (
                    <span
                      aria-hidden="true"
                      className={`w-1 shrink-0 ${hasOpenPanel ? 'border-t border-white/15 sm:border-t-0' : ''}`}
                    />
                  )}
                  <button
                    type="button"
                    role="tab"
                    aria-selected={isOpen}
                    onClick={() => {
                      if (tab.id === 'vertex') {
                        onOpenToolSettings(openToolSettings === 'vertex' ? null : 'vertex');
                        onCloseDrawer();
                      } else if (tab.id === 'material') {
                        onOpenMaterialWorkspace();
                      } else if (tab.id === 'geonodes') {
                        onOpenGeometryWorkspace?.();
                      } else if (tab.id === 'help') {
                        onOpenHelp?.();
                      } else {
                        onToggleDrawer(tab.id);
                      }
                    }}
                    className={`shrink-0 sm:flex-1 min-h-[40px] px-2.5 text-xs font-semibold flex items-center justify-center gap-1.5 whitespace-nowrap border rounded-b-lg transition-colors ${
                      isOpen
                        ? 'bg-[#181c24] border-x-white/15 border-t-transparent border-b-2 border-b-amber-400 text-amber-300'
                        : `bg-[#12161e] border-x-white/10 border-b-white/10 text-slate-400 hover:bg-[#191f2a] hover:text-slate-200 ${
                            hasOpenPanel ? 'border-t-white/15 sm:border-t-transparent' : 'border-t-transparent'
                          }`
                    }`}
                  >
                    {tab.icon}
                    <span>{tab.label}</span>
                  </button>
                </React.Fragment>
              );
            })}
            <button
              type="button"
              role="tab"
              aria-selected={scriptPanelOpen}
              onClick={() => {
                setScriptPanelOpen((open) => !open);
                setConsoleOpen(false);
              }}
              title="Buka panel script"
              className={`shrink-0 min-h-[40px] px-2.5 text-xs font-semibold flex items-center justify-center gap-1.5 whitespace-nowrap border rounded-b-lg transition-colors ${
                scriptPanelOpen
                  ? 'bg-[#181c24] border-x-white/15 border-t-transparent border-b-2 border-b-sky-400 text-sky-300'
                  : 'bg-[#12161e] border-x-white/10 border-b-white/10 border-t-transparent text-sky-300 hover:bg-[#191f2a]'
              }`}
            >
              <Terminal className="w-3.5 h-3.5 shrink-0" />
              <span>Script</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={consoleOpen}
              onClick={() => setConsoleOpen((open) => !open)}
              title="Buka console debugging"
              className={`shrink-0 min-h-[40px] px-2.5 text-xs font-semibold flex items-center justify-center gap-1.5 whitespace-nowrap border rounded-b-lg transition-colors ${
                consoleOpen
                  ? 'bg-[#181c24] border-x-white/15 border-t-transparent border-b-2 border-b-emerald-400 text-emerald-300'
                  : 'bg-[#12161e] border-x-white/10 border-b-white/10 border-t-transparent text-emerald-300 hover:bg-[#191f2a]'
              }`}
            >
              <Terminal className="w-3.5 h-3.5 shrink-0" />
              <span>Console</span>
              {consoleEntries.length > 0 && <span className="text-[9px] rounded-full px-1.5 py-0.5 bg-emerald-500/15">{consoleEntries.length}</span>}
            </button>
            <span
              aria-hidden="true"
              className={`flex-1 min-w-[4px] ${
                activeDrawer || openToolSettings === 'vertex' ? 'border-t border-white/15 sm:border-t-0' : ''
              }`}
            />
          </div>

          {activeDrawer && (
            <button
              type="button"
              onClick={onCloseDrawer}
              aria-label="Tutup panel"
              className="min-w-[40px] min-h-[40px] rounded-lg bg-[#222630] text-slate-300 flex items-center justify-center shrink-0"
            >
              <ChevronDown className="w-4 h-4" />
            </button>
          )}
          {!activeDrawer && (
            <button
              type="button"
              onClick={() => onToggleDrawer('modifiers')}
              aria-label="Buka panel"
              className="min-w-[40px] min-h-[40px] rounded-lg text-slate-400 flex items-center justify-center shrink-0"
            >
              <ChevronUp className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
