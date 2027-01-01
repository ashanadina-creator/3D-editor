import React, { useRef } from 'react';
import {
  Bone,
  Check,
  Crosshair,
  Eye,
  EyeOff,
  FlipHorizontal2,
  GitBranch,
  ImagePlus,
  Move,
  Pencil,
  Plus,
  Puzzle,
  RotateCcw,
  Settings,
  Sparkles,
  Spline,
  Trash2,
} from 'lucide-react';
import {
  getGeometryNodesModifierConfig,
  getShrinkwrapConfig,
  getDisplaceConfig,
  getLaplacianSmoothConfig,
  getSmoothModifierConfig,
  getSubdivideConfig,
} from '../engine/meshModifiers';
import { getArmatureModifierConfig } from '../engine/rigging';
import { isCurveObject } from '../engine/objectCore';
import { CurvePresetKind, getCurveModifierConfig } from '../engine/curveEngine';
import { AnimatableSlider } from './AnimatableValue';
import {
  ArmatureData,
  ArmatureModifierConfig,
  ConstraintDefinition,
  ConstraintKind,
  GeometryNodesModifierConfig,
  MirrorConfig,
  ObjectGroup,
  PaintSettings,
  PrimitiveType,
  MeshData,
  ReferenceImage,
  ReferenceDisplayMode,
  ReferencePlaneType,
  ReferenceOverlayLayer,
  ReferenceView,
  RigSelection,
  SceneAnimationState,
  SceneCollection,
  SceneObject,
  CustomPropertyDefinition,
  SelectionHighlightMode,
  ShrinkwrapModifierConfig,
  DisplaceModifierConfig,
  LaplacianSmoothModifierConfig,
  SmoothModifierConfig,
  SubdivideModifierConfig,
  CurveData,
  CurveDeformAxis,
  CurveModifierConfig,
  CurveSkinLineMode,
  VertexDisplaySettings,
} from '../engine/types';
import { AnimationPanel } from './AnimationPanel';
import { ConstraintPanel } from './ConstraintPanel';
import { PropertiesPanel } from './PropertiesPanel';
import { SceneCustomPropertiesPanel } from './SceneCustomPropertiesPanel';
import { AddonsPanel } from './AddonsPanel';
import { CollectionTreeView } from './CollectionTreeView';
import { PaintPanel } from './PaintPanel';
import { RigPanel } from './RigPanel';
import { ShapeKeysPanel } from './ShapeKeysPanel';
import { RadioGroup } from './RadioGroup';
import { AddonGuidedStep, AddonObjectPayload, EditorAddonsState } from '../addons/types';

export type DrawerTab = 'customProperties' | 'properties' | 'create' | 'modifiers' | 'constraints' | 'rig' | 'anim' | 'reference' | 'paint' | 'material' | 'scene' | 'addons' | 'settings' | 'shapeKeys';

interface DrawerPanelsProps {
  activeTab: DrawerTab;
  activeObject: SceneObject | undefined;
  objects: SceneObject[];
  sceneCustomProperties: CustomPropertyDefinition[];
  onUpdateSceneCustomProperties: (properties: CustomPropertyDefinition[]) => void;
  referenceImages: ReferenceImage[];
  paintSettings: PaintSettings;
  addIntoActiveMesh: boolean;
  drawPrimitiveType: PrimitiveType;
  drawOrientation: 'camera' | 'world';
  drawModeType: 'free' | 'uniform' | 'sequence';
  editMirrorPlane: boolean;
  onToggleAddIntoActiveMesh: () => void;
  onAddPrimitive: (type: PrimitiveType) => void;
  onAddEmpty?: () => void;
  onAddBone?: () => void;
  onAddCurvePreset?: (preset: CurvePresetKind) => void;
  onStartDrawCurve?: () => void;
  onAddCurveSkin?: () => void;
  selectedCurveSkinSegmentId?: string | null;
  onSelectCurveSkinSegment?: (objectId: string, segId: string | null) => void;
  onUpdateCurveSkinNodeRadius?: (objectId: string, nodeId: string, radius: number) => void;
  onChangeCurveSkinLineMode?: (objectId: string, segId: string, mode: CurveSkinLineMode) => void;
  onChangeCurveSkinBridgeLoopCuts?: (objectId: string, segId: string, loopCuts: number) => void;
  onToggleCurveSkinBendToCurve?: (childObjId: string, bendToCurve: boolean) => void;
  onEditCurveSkinBoundMesh?: (childObjId: string) => void;
  onFocusCurveSkinSegment?: (curveSkinId: string, segId: string) => void;
  curveEditMode?: boolean;
  onToggleCurveEditMode?: (enabled: boolean) => void;
  onUpdateCurveData?: (next: CurveData) => void;
  onUpdateCurveDataLive?: (next: CurveData) => void;
  onConvertCurveToMesh?: () => void;
  onUpdateCurveMod?: (patch: Partial<CurveModifierConfig>) => void;
  onUpdateCurveModLive?: (patch: Partial<CurveModifierConfig>) => void;
  onApplyCurveMod?: () => void;
  onChangeDrawPrimitive: (type: PrimitiveType) => void;
  onChangeDrawOrientation: (orientation: 'camera' | 'world') => void;
  onChangeDrawModeType: (mode: 'free' | 'uniform' | 'sequence') => void;
  onStartDraw: (type: PrimitiveType) => void;
  onUpdateMirror: (patch: Partial<MirrorConfig>) => void;
  onUpdateMirrorLive: (patch: Partial<MirrorConfig>) => void;
  onToggleEditMirrorPlane: () => void;
  onApplyMirror: () => void;
  onUpdateGeometryNodesMod: (patch: Partial<GeometryNodesModifierConfig>) => void;
  onApplyGeometryNodesMod: () => void;
  onRemoveGeometryNodesMod: () => void;
  onUpdateSubdivide: (patch: Partial<SubdivideModifierConfig>) => void;
  onUpdateSubdivideLive: (patch: Partial<SubdivideModifierConfig>) => void;
  onApplySubdivide: () => void;
  onUpdateSmoothMod: (patch: Partial<SmoothModifierConfig>) => void;
  onUpdateSmoothModLive: (patch: Partial<SmoothModifierConfig>) => void;
  onApplySmoothMod: () => void;
  onUpdateLaplacianSmooth: (patch: Partial<LaplacianSmoothModifierConfig>) => void;
  onUpdateLaplacianSmoothLive: (patch: Partial<LaplacianSmoothModifierConfig>) => void;
  onApplyLaplacianSmooth: () => void;
  onUpdateShrinkwrap: (patch: Partial<ShrinkwrapModifierConfig>) => void;
  onUpdateShrinkwrapLive: (patch: Partial<ShrinkwrapModifierConfig>) => void;
  onApplyShrinkwrap: () => void;
  onUpdateDisplace: (patch: Partial<DisplaceModifierConfig>) => void;
  onUpdateDisplaceLive: (patch: Partial<DisplaceModifierConfig>) => void;
  onApplyDisplace: () => void;
  onApplyAllModifiers: () => void;
  onImportReferenceFile: (file: File, plane: ReferencePlaneType) => void;
  onAddSampleBlueprint: () => void;
  onUpdateReference: (id: string, patch: Partial<ReferenceImage>) => void;
  onRemoveReference: (id: string) => void;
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
  selectedObjectIds?: string[];
  onSelectObject: (id: string, options?: { multi?: boolean; fromOutliner?: boolean }) => void;
  onUpdateObject: (id: string, patch: Partial<SceneObject>) => void;
  onDeleteObject: (id: string) => void;
  onResetScene: () => void;
  collections: SceneCollection[];
  objectGroups?: ObjectGroup[];
  onSetObjectParent: (childId: string, parentId: string | undefined) => void;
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
  onToggleArmatureVisibility?: (armatureId: string) => void;
  onMoveArmatureToCollection?: (armatureId: string, collectionId: string | undefined) => void;
  onToggleArmatureCollection?: (armatureId: string, collectionId: string) => void;
  onToggleArmatureMultiCollection?: (armatureId: string) => void;
  onSelectBone?: (armatureId: string, boneId: string) => void;
  vertexDisplay: VertexDisplaySettings;
  onUpdateVertexDisplay: (patch: Partial<VertexDisplaySettings>) => void;
  armatures: ArmatureData[];
  activeArmatureId: string | null;
  rigSelection: RigSelection;
  rigPlaying: boolean;
  rigTime: number;
  onUpdateArmatureMod: (patch: Partial<ArmatureModifierConfig>) => void;
  onApplyArmatureMod: () => void;
  onSelectArmature: (id: string) => void;
  onCreateHumanoid: (bindToActive: boolean) => void;
  onSpawnRiggedMannequin: () => void;
  onDeleteArmature: (id: string) => void;
  onUpdateArmature: (arm: ArmatureData, commit?: boolean) => void;
  onBindArmatureToActive: (armatureId: string) => void;
  onResetPose: () => void;
  onSetRestPose: () => void;
  onSnapIKToPose: () => void;
  onSelectRig: (sel: RigSelection) => void;
  onAddChildBone: (parentBoneId: string) => void;
  onToggleRigPlay: () => void;
  onScrubRigTime: (time: number) => void;
  onSelectRigClip: (clipId: string) => void;
  onAddRigKeyframe: () => void;
  onDeleteRigKeyframe: (kfId: string) => void;
  onCreateNewRigClip: () => void;
  sceneAnimation: SceneAnimationState;
  sceneAnimPlaying: boolean;
  sceneAnimTime: number;
  onUpdateSceneAnimation: (next: SceneAnimationState) => void;
  onToggleSceneAnimPlay: () => void;
  onScrubSceneAnimTime: (time: number) => void;
  onResetSceneAnimPreview: () => void;
  showViewportAnimSlider?: boolean;
  onToggleViewportAnimSlider?: (show: boolean) => void;
  onKeyframeObject: () => void;
  onKeyframeMaterial: () => void;
  onKeyframeModifier: () => void;
  onKeyframeCamera: () => void;
  onKeyframeArmature: () => void;
  onKeyframeShapeKey: (objectId: string, shapeKeyId: string, value: number) => void;
  onSelectAnimRigClip: (armatureId: string, clipId: string) => void;
  onAddArmatureTrack: (armatureId: string) => void;
  onOpenRigTabFromAnim: () => void;
  onOpenAnimTabFromRig?: () => void;
  onOpenConstraintTabFromRig?: () => void;
  constraints: ConstraintDefinition[];
  onAddConstraint: (
    kind: ConstraintKind,
    ownerKind: 'object' | 'bone',
    ownerId: string,
    ownerBoneId?: string
  ) => void;
  onUpdateConstraint: (id: string, patch: Partial<ConstraintDefinition>) => void;
  onDeleteConstraint: (id: string) => void;
  onReorderConstraint: (id: string, direction: 'up' | 'down') => void;
  onApplyAnimPreset: (preset: 'turntable' | 'bounce' | 'float' | 'materialPulse' | 'cameraOrbit' | 'mannequinWalk') => void;
  onDeleteAnimTrack: (trackId: string) => void;
  onDeleteAnimKeyframe: (trackId: string, keyframeId: string) => void;
  onClearAllAnimTracks: () => void;
  addonsState: EditorAddonsState;
  fallbackActiveObject: SceneObject | undefined;
  onToggleAddon: (addonId: string, enabled: boolean) => void;
  onUpdateAddonSettings: (addonId: string, settings: Record<string, unknown>) => void;
  onAddonCreateOrUpdateObject: (payload: AddonObjectPayload) => string;
  onAddonBatchCreateOrUpdateObjects?: (payloads: AddonObjectPayload[]) => string[];
  onOpenGeometryNodes?: (objectId?: string) => void;
  onAddonNotify: (message: string) => void;
  onSetAddonGuidedStep: (step: AddonGuidedStep | null) => void;
  fpsVisible: boolean;
  onToggleFps: () => void;
  selectionHighlightMode: SelectionHighlightMode;
  onChangeSelectionHighlightMode: (mode: SelectionHighlightMode) => void;
  panelOpacity: number;
  onChangePanelOpacity: (opacity: number) => void;
}

const PRIMITIVES: { id: PrimitiveType; label: string; desc: string }[] = [
  { id: 'cube', label: 'Cube', desc: '6 quad faces' },
  { id: 'cylinder', label: 'Cylinder', desc: '12 radial segs' },
  { id: 'sphere', label: 'Sphere', desc: 'Quad UV sphere' },
  { id: 'torus', label: 'Torus', desc: 'Ring mesh' },
  { id: 'plane', label: 'Plane', desc: 'Single quad' },
  { id: 'archDemo', label: 'Twin Tubes', desc: 'Siap di-Bridge' },
];

export const DrawerPanels: React.FC<DrawerPanelsProps> = ({
  activeTab,
  activeObject,
  objects,
  sceneCustomProperties,
  onUpdateSceneCustomProperties,
  referenceImages,
  paintSettings,
  addIntoActiveMesh,
  drawPrimitiveType,
  drawOrientation,
  drawModeType,
  editMirrorPlane,
  onToggleAddIntoActiveMesh,
  onAddPrimitive,
  onAddEmpty,
  onAddBone,
  onAddCurvePreset,
  onStartDrawCurve,
  onAddCurveSkin,
  selectedCurveSkinSegmentId,
  onSelectCurveSkinSegment,
  onUpdateCurveSkinNodeRadius,
  onChangeCurveSkinLineMode,
  onChangeCurveSkinBridgeLoopCuts,
  onToggleCurveSkinBendToCurve,
  onEditCurveSkinBoundMesh,
  onFocusCurveSkinSegment,
  curveEditMode,
  onToggleCurveEditMode,
  onUpdateCurveData,
  onUpdateCurveDataLive,
  onConvertCurveToMesh,
  onUpdateCurveMod,
  onUpdateCurveModLive,
  onApplyCurveMod,
  onChangeDrawPrimitive,
  onChangeDrawOrientation,
  onChangeDrawModeType,
  onStartDraw,
  onUpdateMirror,
  onUpdateMirrorLive,
  onToggleEditMirrorPlane,
  onApplyMirror,
  onUpdateGeometryNodesMod,
  onApplyGeometryNodesMod,
  onRemoveGeometryNodesMod,
  onUpdateSubdivide,
  onUpdateSubdivideLive,
  onApplySubdivide,
  onUpdateSmoothMod,
  onUpdateSmoothModLive,
  onApplySmoothMod,
  onUpdateLaplacianSmooth,
  onUpdateLaplacianSmoothLive,
  onApplyLaplacianSmooth,
  onUpdateShrinkwrap,
  onUpdateShrinkwrapLive,
  onApplyShrinkwrap,
  onUpdateDisplace,
  onUpdateDisplaceLive,
  onApplyDisplace,
  onApplyAllModifiers,
  onImportReferenceFile,
  onAddSampleBlueprint,
  onUpdateReference,
  onRemoveReference,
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
  selectedObjectIds,
  onSelectObject,
  onUpdateObject,
  onDeleteObject,
  onResetScene,
  collections,
  objectGroups,
  onSetObjectParent,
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
  onToggleArmatureVisibility,
  onMoveArmatureToCollection,
  onToggleArmatureCollection,
  onToggleArmatureMultiCollection,
  onSelectBone,
  vertexDisplay,
  onUpdateVertexDisplay,
  armatures,
  activeArmatureId,
  rigSelection,
  rigPlaying,
  rigTime,
  onUpdateArmatureMod,
  onApplyArmatureMod,
  onSelectArmature,
  onCreateHumanoid,
  onSpawnRiggedMannequin,
  onDeleteArmature,
  onUpdateArmature,
  onBindArmatureToActive,
  onResetPose,
  onSetRestPose,
  onSnapIKToPose,
  onSelectRig,
  onAddChildBone,
  onToggleRigPlay,
  onScrubRigTime,
  onSelectRigClip,
  onAddRigKeyframe,
  onDeleteRigKeyframe,
  onCreateNewRigClip,
  sceneAnimation,
  sceneAnimPlaying,
  sceneAnimTime,
  onUpdateSceneAnimation,
  onToggleSceneAnimPlay,
  onScrubSceneAnimTime,
  onResetSceneAnimPreview,
  showViewportAnimSlider,
  onToggleViewportAnimSlider,
  onKeyframeObject,
  onKeyframeMaterial,
  onKeyframeModifier,
  onKeyframeCamera,
  onKeyframeArmature,
  onKeyframeShapeKey,
  onSelectAnimRigClip,
  onAddArmatureTrack,
  onOpenRigTabFromAnim,
  onOpenAnimTabFromRig,
  onOpenConstraintTabFromRig,
  constraints,
  onAddConstraint,
  onUpdateConstraint,
  onDeleteConstraint,
  onReorderConstraint,
  onApplyAnimPreset,
  onDeleteAnimTrack,
  onDeleteAnimKeyframe,
  onClearAllAnimTracks,
  addonsState,
  fallbackActiveObject,
  onToggleAddon,
  onUpdateAddonSettings,
  onAddonCreateOrUpdateObject,
  onAddonBatchCreateOrUpdateObjects,
  onOpenGeometryNodes,
  onAddonNotify,
  onSetAddonGuidedStep,
  fpsVisible,
  onToggleFps,
  selectionHighlightMode,
  onChangeSelectionHighlightMode,
  panelOpacity,
  onChangePanelOpacity,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [importPlane, setImportPlane] = React.useState<ReferencePlaneType>('front');
  const [confirmingReset, setConfirmingReset] = React.useState(false);
  React.useEffect(() => {
    if (!confirmingReset) return;
    const t = window.setTimeout(() => setConfirmingReset(false), 5000);
    return () => window.clearTimeout(t);
  }, [confirmingReset]);
  React.useEffect(() => {
    if (activeTab !== 'scene') setConfirmingReset(false);
  }, [activeTab]);
  const geoModCfg = getGeometryNodesModifierConfig(activeObject);
  const hasGeoGraph = Boolean(activeObject?.geometryNodes && activeObject.geometryNodes.length > 0);
  const geoSharedCount = activeObject?.geometryNodeBlockId
    ? objects.filter((o) => o.geometryNodeBlockId === activeObject.geometryNodeBlockId).length
    : 0;
  const subCfg = getSubdivideConfig(activeObject);
  const smoothCfg = getSmoothModifierConfig(activeObject);
  const laplacianCfg = getLaplacianSmoothConfig(activeObject);
  const shrinkCfg = getShrinkwrapConfig(activeObject);
  const displaceCfg = getDisplaceConfig(activeObject);
  const curveModCfg = getCurveModifierConfig(activeObject);
  const curveObjects = objects.filter((o) => isCurveObject(o) && o.id !== activeObject?.id);
  const armCfg = getArmatureModifierConfig(activeObject);
  const activeArmature = armatures.find((a) => a.id === activeArmatureId) ?? armatures[0];
  const otherObjects = activeObject
    ? objects.filter((o) => o.id !== activeObject.id)
    : [];
  const activeModCount =
    (activeObject?.mirror.enabled ? 1 : 0) +
    (geoModCfg.enabled && hasGeoGraph ? 1 : 0) +
    (subCfg.enabled ? 1 : 0) +
    (smoothCfg.enabled ? 1 : 0) +
    (laplacianCfg.enabled ? 1 : 0) +
    (shrinkCfg.enabled ? 1 : 0) +
    (displaceCfg.enabled ? 1 : 0) +
    (curveModCfg.enabled && curveModCfg.curveObjectId ? 1 : 0) +
    (armCfg.enabled && armCfg.armatureId ? 1 : 0);

  return (
    <div className="w-full max-h-[56vh] sm:max-h-[42vh] overflow-y-auto px-3 py-3 bg-[#181c24] border-t border-white/10 text-slate-100">
      {activeTab === 'customProperties' && <SceneCustomPropertiesPanel properties={sceneCustomProperties} objects={objects} onChange={onUpdateSceneCustomProperties} />}
      {activeTab === 'properties' && (
        <PropertiesPanel
          object={activeObject}
          objects={objects}
          armatures={armatures}
          sceneCustomProperties={sceneCustomProperties}
          onUpdateObject={onUpdateObject}
          curveEditMode={curveEditMode}
          onToggleCurveEditMode={onToggleCurveEditMode}
          onStartDrawCurve={onStartDrawCurve}
          onUpdateCurveData={onUpdateCurveData}
          onUpdateCurveDataLive={onUpdateCurveDataLive}
          onConvertCurveToMesh={onConvertCurveToMesh}
          selectedCurveSkinSegmentId={selectedCurveSkinSegmentId}
          onSelectCurveSkinSegment={onSelectCurveSkinSegment}
          onUpdateCurveSkinNodeRadius={onUpdateCurveSkinNodeRadius}
          onChangeCurveSkinLineMode={onChangeCurveSkinLineMode}
          onChangeCurveSkinBridgeLoopCuts={onChangeCurveSkinBridgeLoopCuts}
          onToggleCurveSkinBendToCurve={onToggleCurveSkinBendToCurve}
          onEditCurveSkinBoundMesh={onEditCurveSkinBoundMesh}
          onFocusCurveSkinSegment={onFocusCurveSkinSegment}
        />
      )}
      {activeTab === 'shapeKeys' && <ShapeKeysPanel object={activeObject} onUpdateObject={onUpdateObject} sceneAnimTime={sceneAnimTime} onKeyframeShapeKey={onKeyframeShapeKey} />}

      {activeTab === 'create' && (
        <div className="max-w-3xl mx-auto space-y-3">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-slate-300">
              Tambah Primitif 3D
            </span>
            <button
              type="button"
              onClick={onToggleAddIntoActiveMesh}
              className={`min-h-[36px] px-3 rounded-lg text-xs font-medium border transition-colors ${
                addIntoActiveMesh
                  ? 'bg-amber-500/20 border-amber-500/50 text-amber-300'
                  : 'bg-[#222630] border-white/10 text-slate-300'
              }`}
            >
              {addIntoActiveMesh ? 'Gabung ke Objek Aktif' : 'Sebagai Objek Baru'}
            </button>
          </div>
          <RadioGroup<'camera' | 'world'>
            label="Orientasi gambar"
            value={drawOrientation}
            onChange={onChangeDrawOrientation}
            accent="amber"
            columns={2}
            options={[
              { id: 'camera', label: 'By Camera' },
              { id: 'world', label: 'By World Axis' },
            ]}
          />
          <RadioGroup<'free' | 'uniform' | 'sequence'>
            label="Mode Draw"
            value={drawModeType}
            onChange={onChangeDrawModeType}
            accent="amber"
            columns={3}
            options={[
              { id: 'free', label: 'Free', description: 'Bebas' },
              { id: 'uniform', label: 'Uniform', description: 'Semua sisi sama' },
              { id: 'sequence', label: 'Sequence', description: 'Lebar lalu tinggi' },
            ]}
          />
          <button
            type="button"
            onClick={() => onStartDraw(drawPrimitiveType)}
            className="w-full min-h-[52px] px-3 py-2 rounded-xl bg-amber-500/10 hover:bg-amber-500/20 border border-amber-500/30 flex items-center justify-between text-left transition-colors"
          >
            <div>
              <div className="text-sm font-semibold text-amber-200">Aktifkan Gambar</div>
              <div className="text-[11px] text-slate-400">
                Gambar {PRIMITIVES.find((item) => item.id === drawPrimitiveType)?.label ?? 'Cube'}{' '}
                {addIntoActiveMesh ? 'pada objek aktif' : 'sebagai objek baru'}
              </div>
            </div>
            <Pencil className="w-4 h-4 text-amber-400 shrink-0" />
          </button>
          <div className="space-y-1.5">
            <div className="px-0.5 text-[10px] font-semibold uppercase tracking-wide text-slate-400">Jenis objek gambar</div>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
              {PRIMITIVES.filter((prim) => prim.id !== 'archDemo').map((prim) => (
                <div key={prim.id} className="flex min-w-0 items-stretch gap-1.5">
                  <button
                    type="button"
                    aria-pressed={drawPrimitiveType === prim.id}
                    onClick={() => onChangeDrawPrimitive(prim.id)}
                    className={`flex-1 min-w-0 min-h-[48px] px-2 py-2 rounded-xl border text-left transition-colors ${
                      drawPrimitiveType === prim.id
                        ? 'bg-amber-500/15 border-amber-400/50 text-amber-100'
                        : 'bg-[#222630] hover:bg-[#2a2f3b] border-white/10 text-slate-100'
                    }`}
                  >
                    <div className="text-xs font-semibold truncate">{prim.label}</div>
                    <div className="text-[10px] text-slate-400 truncate">{prim.desc}</div>
                  </button>
                  <button
                    type="button"
                    aria-label={`Tambah ${prim.label} sebagai objek baru`}
                    title={`Tambah ${prim.label} sebagai objek baru`}
                    onClick={() => onAddPrimitive(prim.id)}
                    className="min-w-[42px] min-h-[48px] rounded-xl bg-[#222630] hover:bg-[#2a2f3b] border border-white/10 text-amber-400 flex items-center justify-center"
                  >
                    <Plus className="w-4 h-4" />
                  </button>
                </div>
              ))}
            </div>
          </div>
          {(onAddEmpty || onAddBone) && (
            <div className="space-y-1.5 pt-1">
              <div className="px-0.5 text-[10px] font-semibold uppercase tracking-wide text-slate-400">Controller &amp; Rig</div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {onAddEmpty && (
                  <button
                    type="button"
                    onClick={onAddEmpty}
                    className="w-full min-h-[48px] px-3 py-2 rounded-xl bg-[#222630] hover:bg-[#2a2f3b] border border-cyan-500/30 flex items-center justify-between text-left transition-colors"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <Crosshair className="w-4 h-4 text-cyan-300 shrink-0" />
                      <div className="min-w-0">
                        <div className="text-xs font-semibold text-cyan-100 truncate">Empty</div>
                        <div className="text-[10px] text-slate-400 truncate">Kontrol driver / constraint</div>
                      </div>
                    </div>
                    <Plus className="w-4 h-4 text-cyan-300 shrink-0" />
                  </button>
                )}
                {onAddBone && (
                  <button
                    type="button"
                    onClick={onAddBone}
                    className="w-full min-h-[48px] px-3 py-2 rounded-xl bg-[#222630] hover:bg-[#2a2f3b] border border-amber-500/30 flex items-center justify-between text-left transition-colors"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <Bone className="w-4 h-4 text-amber-400 shrink-0" />
                      <div className="min-w-0">
                        <div className="text-xs font-semibold text-amber-100 truncate">Bone</div>
                        <div className="text-[10px] text-slate-400 truncate">Tambah 1 bone baru</div>
                      </div>
                    </div>
                    <Plus className="w-4 h-4 text-amber-400 shrink-0" />
                  </button>
                )}
              </div>
            </div>
          )}
          {(onStartDrawCurve || onAddCurvePreset || onAddCurveSkin) && (
            <div className="space-y-1.5 pt-1">
              <div className="px-0.5 text-[10px] font-semibold uppercase tracking-wide text-slate-400">Curve &amp; Spline</div>
              <div className="space-y-2">
                {onAddCurveSkin && (
                  <button
                    type="button"
                    onClick={onAddCurveSkin}
                    className="w-full min-h-[48px] px-3 py-2 rounded-xl bg-amber-500/15 hover:bg-amber-500/25 border border-amber-400/50 flex items-center justify-between text-left transition-colors"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <Spline className="w-4 h-4 text-amber-300 shrink-0" />
                      <div className="min-w-0">
                        <div className="text-xs font-semibold text-amber-100 truncate">curveSkin (Stick Draft)</div>
                        <div className="text-[10px] text-amber-200/75 truncate">Jaringan curve bercabang + shelf primitif skin</div>
                      </div>
                    </div>
                    <Plus className="w-4 h-4 text-amber-300 shrink-0" />
                  </button>
                )}
                {onStartDrawCurve && (
                  <button
                    type="button"
                    onClick={onStartDrawCurve}
                    className="w-full min-h-[48px] px-3 py-2 rounded-xl bg-sky-500/15 hover:bg-sky-500/25 border border-sky-400/50 flex items-center justify-between text-left transition-colors"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <Spline className="w-4 h-4 text-sky-300 shrink-0" />
                      <div className="min-w-0">
                        <div className="text-xs font-semibold text-sky-100 truncate">Gambar Curve di Surface</div>
                        <div className="text-[10px] text-sky-200/75 truncate">Tarik bebas mengikuti permukaan mesh 3D</div>
                      </div>
                    </div>
                    <Pencil className="w-4 h-4 text-sky-300 shrink-0" />
                  </button>
                )}
                {onAddCurvePreset && (
                  <div className="grid grid-cols-4 gap-1.5">
                    {([
                      { id: 'path', label: 'Path' },
                      { id: 'circle', label: 'Circle' },
                      { id: 'arch', label: 'Arch' },
                      { id: 'spiral', label: 'Spiral' },
                    ] as const).map((preset) => (
                      <button
                        key={preset.id}
                        type="button"
                        onClick={() => onAddCurvePreset(preset.id)}
                        className="min-h-[40px] px-2 rounded-xl bg-[#222630] hover:bg-[#2a2f3b] border border-white/10 text-[11px] font-semibold text-slate-200 flex items-center justify-center gap-1"
                      >
                        <Plus className="w-3 h-3 text-sky-300 shrink-0" />
                        <span>{preset.label}</span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      )}

      {activeTab === 'modifiers' && (
        <div className="max-w-3xl mx-auto space-y-3">
          {!activeObject ? (
            <p className="text-xs text-slate-400">Pilih objek terlebih dahulu.</p>
          ) : (
            <>
              <div className="flex items-center justify-between gap-2 flex-wrap px-0.5">
                <div>
                  <div className="text-sm font-semibold text-slate-100">
                    Modifier Stack · {activeObject.name}
                  </div>
                  <div className="text-[11px] text-slate-400">
                    Urutan evaluasi: Mirror → Geometry Nodes → Subdivide → Smooth → Shrinkwrap → Displace → Armature
                  </div>
                </div>
                {activeModCount > 1 && (
                  <button
                    type="button"
                    onClick={onApplyAllModifiers}
                    className="min-h-[40px] px-3.5 rounded-xl bg-sky-500 hover:bg-sky-400 text-slate-950 text-xs font-semibold flex items-center gap-1.5"
                  >
                    <Check className="w-4 h-4" />
                    <span>Apply Semua ({activeModCount})</span>
                  </button>
                )}
              </div>

              {/* 1. Mirror Modifier */}
              <div className="p-3 rounded-xl bg-[#222630] border border-white/10 space-y-2.5">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <div>
                    <div className="text-sm font-semibold text-slate-100">
                      1. Mirror Modifier
                    </div>
                    <div className="text-[11px] text-slate-400">
                      Simetri editable (sisi asli & cermin bisa langsung diedit)
                    </div>
                  </div>
                  <div className="flex items-center gap-2 flex-wrap">
                    <button
                      type="button"
                      onClick={() =>
                        onUpdateMirror({ enabled: !activeObject.mirror.enabled })
                      }
                      className={`min-h-[40px] px-4 rounded-xl text-xs font-semibold transition-colors ${
                        activeObject.mirror.enabled
                          ? 'bg-amber-500 text-slate-950'
                          : 'bg-[#181c24] text-slate-300 border border-white/10'
                      }`}
                    >
                      {activeObject.mirror.enabled ? 'Aktif' : 'Nonaktif'}
                    </button>
                    {activeObject.mirror.enabled && (
                      <>
                        <button
                          type="button"
                          onClick={onToggleEditMirrorPlane}
                          className={`min-h-[40px] px-3 rounded-xl text-xs font-semibold flex items-center gap-1.5 border transition-colors ${
                            editMirrorPlane
                              ? 'bg-amber-500/25 border-amber-400 text-amber-200'
                              : 'bg-[#181c24] border-white/10 text-slate-200 hover:bg-[#2a2f3b]'
                          }`}
                        >
                          <Move className="w-3.5 h-3.5" />
                          <span>Geser Bidang</span>
                        </button>
                        <button
                          type="button"
                          onClick={onApplyMirror}
                          className="min-h-[40px] px-3 rounded-xl bg-sky-500 hover:bg-sky-400 text-slate-950 text-xs font-semibold flex items-center gap-1.5"
                        >
                          <Check className="w-4 h-4" />
                          <span>Apply</span>
                        </button>
                      </>
                    )}
                  </div>
                </div>

                {activeObject.mirror.enabled && (
                  <>
                    <button
                      type="button"
                      onClick={() => onUpdateMirror({ lockMirroredSide: !(activeObject.mirror.lockMirroredSide ?? false) })}
                      aria-pressed={activeObject.mirror.lockMirroredSide ?? false}
                      className={`w-full min-h-[44px] px-3 rounded-xl border text-xs font-medium flex items-center justify-between gap-2 ${(activeObject.mirror.lockMirroredSide ?? false) ? 'bg-amber-500/15 border-amber-500/50 text-amber-200' : 'bg-[#181c24] border-white/10 text-slate-300'}`}
                    >
                      <span className="text-left">Kunci Sisi Hasil Mirror</span>
                      <span className="font-semibold shrink-0">{(activeObject.mirror.lockMirroredSide ?? false) ? 'ON' : 'OFF'}</span>
                    </button>
                    <div className="grid grid-cols-3 gap-2">
                      {(
                        [
                          { key: 'axisX', label: 'Axis X', activeClass: 'bg-red-500/25 border-red-400 text-red-200' },
                          { key: 'axisY', label: 'Axis Y', activeClass: 'bg-emerald-500/25 border-emerald-400 text-emerald-200' },
                          { key: 'axisZ', label: 'Axis Z', activeClass: 'bg-sky-500/25 border-sky-400 text-sky-200' },
                        ] as const
                      ).map((ax) => {
                        const isOn = activeObject.mirror[ax.key];
                        return (
                          <button
                            key={ax.key}
                            type="button"
                            onClick={() => onUpdateMirror({ [ax.key]: !isOn, enabled: true })}
                            className={`min-h-[44px] rounded-xl text-xs font-semibold border transition-colors ${
                              isOn
                                ? ax.activeClass
                                : 'bg-[#181c24] border-white/10 text-slate-300'
                            }`}
                          >
                            {ax.label}
                          </button>
                        );
                      })}
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                      <button
                        type="button"
                        onClick={() =>
                          onUpdateMirror({ mergeCenter: !activeObject.mirror.mergeCenter })
                        }
                        className={`min-h-[44px] px-3 rounded-xl border text-xs font-medium flex items-center justify-between gap-2 ${
                          activeObject.mirror.mergeCenter
                            ? 'bg-[#252b38] border-amber-500/50 text-slate-100'
                            : 'bg-[#181c24] border-white/10 text-slate-400'
                        }`}
                      >
                        <span className="text-left">Merge Center</span>
                        <span className="font-semibold shrink-0">
                          {activeObject.mirror.mergeCenter ? 'ON' : 'OFF'}
                        </span>
                      </button>

                      <button
                        type="button"
                        onClick={() =>
                          onUpdateMirror({
                            clipping: !activeObject.mirror.clipping,
                          })
                        }
                        title="Kunci vertex tengah di bidang mirror agar kedua sisi tidak bisa terlepas"
                        className={`min-h-[44px] px-3 rounded-xl border text-xs font-medium flex items-center justify-between gap-2 ${
                          activeObject.mirror.clipping
                            ? 'bg-sky-500/20 border-sky-400/70 text-sky-100'
                            : 'bg-[#181c24] border-white/10 text-slate-400'
                        }`}
                      >
                        <span className="text-left">Clipping (Kunci)</span>
                        <span className="font-semibold shrink-0">
                          {activeObject.mirror.clipping ? 'ON' : 'OFF'}
                        </span>
                      </button>

                      <button
                        type="button"
                        onClick={() =>
                          onUpdateMirror({
                            preventCrossing: !(activeObject.mirror.preventCrossing ?? true),
                          })
                        }
                        className={`min-h-[44px] px-3 rounded-xl border text-xs font-medium flex items-center justify-between gap-2 ${
                          (activeObject.mirror.preventCrossing ?? true)
                            ? 'bg-[#252b38] border-amber-500/50 text-slate-100'
                            : 'bg-[#181c24] border-white/10 text-slate-400'
                        }`}
                      >
                        <span className="text-left">Cegah Lewati Sisi</span>
                        <span className="font-semibold shrink-0">
                          {(activeObject.mirror.preventCrossing ?? true) ? 'ON' : 'OFF'}
                        </span>
                      </button>

                      <button
                        type="button"
                        onClick={() => onUpdateMirror({ bisect: !activeObject.mirror.bisect })}
                        className={`min-h-[44px] px-3 rounded-xl border text-xs font-medium flex items-center justify-between gap-2 ${
                          activeObject.mirror.bisect
                            ? 'bg-[#252b38] border-amber-500/50 text-slate-100'
                            : 'bg-[#181c24] border-white/10 text-slate-400'
                        }`}
                      >
                        <span className="text-left">Bisect (Potong)</span>
                        <span className="font-semibold shrink-0">
                          {activeObject.mirror.bisect ? 'ON' : 'OFF'}
                        </span>
                      </button>
                    </div>

                    {activeObject.mirror.mergeCenter && (
                      <div className="flex items-center gap-3 px-1">
                        <span className="text-xs text-slate-400 whitespace-nowrap">
                          Merge Threshold
                        </span>
                        <input
                          type="range"
                          min={0.000001}
                          max={0.25}
                          step={0.000001}
                          value={activeObject.mirror.mergeThreshold}
                          onChange={(e) =>
                            onUpdateMirrorLive({ mergeThreshold: parseFloat(e.target.value) })
                          }
                          onPointerUp={(e) =>
                            onUpdateMirror({
                              mergeThreshold: parseFloat((e.target as HTMLInputElement).value),
                            })
                          }
                          className="touch-slider flex-1"
                        />
                        <span className="text-xs font-mono-num text-slate-200 w-10 text-right">
                          {activeObject.mirror.mergeThreshold.toFixed(6)}
                        </span>
                      </div>
                    )}

                    <div className="pt-2 border-t border-white/10 space-y-2">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-semibold text-slate-200">
                          Posisi Bidang Mirror (Offset)
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            onUpdateMirror({ offsetX: 0, offsetY: 0, offsetZ: 0 })
                          }
                          className="min-h-[32px] px-2.5 rounded-lg bg-[#181c24] text-[11px] font-medium text-slate-300 hover:text-white flex items-center gap-1"
                        >
                          <RotateCcw className="w-3 h-3" />
                          <span>Reset (0)</span>
                        </button>
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-x-3 gap-y-1">
                        {(
                          [
                            { key: 'offsetX', label: 'Offset X' },
                            { key: 'offsetY', label: 'Offset Y' },
                            { key: 'offsetZ', label: 'Offset Z' },
                          ] as const
                        ).map((item) => {
                          const val = activeObject.mirror[item.key] ?? 0;
                          return (
                            <label
                              key={item.key}
                              className="flex items-center gap-2 text-xs text-slate-300"
                            >
                              <span className="w-14 shrink-0">{item.label}</span>
                              <input
                                type="range"
                                min={-4}
                                max={4}
                                step={0.05}
                                value={val}
                                onChange={(e) =>
                                  onUpdateMirrorLive({
                                    [item.key]: parseFloat(e.target.value),
                                  })
                                }
                                onPointerUp={(e) =>
                                  onUpdateMirror({
                                    [item.key]: parseFloat(
                                      (e.target as HTMLInputElement).value
                                    ),
                                  })
                                }
                                className="touch-slider flex-1"
                              />
                              <span className="w-10 text-right font-mono-num">
                                {val.toFixed(2)}
                              </span>
                            </label>
                          );
                        })}
                      </div>
                    </div>
                  </>
                )}
              </div>

              {/* 2. Geometry Nodes Modifier */}
              <div className="p-3 rounded-xl bg-[#222630] border border-white/10 space-y-2.5">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <div>
                    <div className="text-sm font-semibold text-slate-100 flex items-center gap-1.5">
                      <span>2. Geometry Nodes</span>
                      {hasGeoGraph && activeObject.geometryOutputRole && (
                        <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-cyan-500/15 border border-cyan-400/30 text-cyan-200">
                          {activeObject.geometryOutputRole === 'secondary' ? 'Secondary' : 'Primary'}
                        </span>
                      )}
                    </div>
                    <div className="text-[11px] text-slate-400">
                      {hasGeoGraph
                        ? `Non-destruktif · ${activeObject.geometryNodes?.length ?? 0} node${
                            geoSharedCount > 1 ? ` · dipakai ${geoSharedCount} objek` : ''
                          }`
                        : 'Modifikasi prosedural non-destruktif (mesh dasar tetap utuh)'}
                    </div>
                  </div>
                  <div className="flex items-center gap-2 flex-wrap">
                    <button
                      type="button"
                      onClick={() => onUpdateGeometryNodesMod({ enabled: !geoModCfg.enabled })}
                      className={`min-h-[40px] px-4 rounded-xl text-xs font-semibold transition-colors ${
                        geoModCfg.enabled && hasGeoGraph
                          ? 'bg-cyan-400 text-slate-950'
                          : 'bg-[#181c24] text-slate-300 border border-white/10'
                      }`}
                    >
                      {geoModCfg.enabled && hasGeoGraph
                        ? 'Aktif'
                        : hasGeoGraph
                        ? 'Nonaktif'
                        : '+ Aktifkan'}
                    </button>
                    <button
                      type="button"
                      onClick={() => onOpenGeometryNodes?.(activeObject.id)}
                      className="min-h-[40px] px-3 rounded-xl bg-[#181c24] hover:bg-[#2a2f3b] border border-white/10 text-cyan-200 text-xs font-semibold flex items-center gap-1.5"
                    >
                      <GitBranch className="w-3.5 h-3.5" />
                      <span>{hasGeoGraph ? 'Edit Node' : 'Buka Node'}</span>
                    </button>
                    {geoModCfg.enabled && hasGeoGraph && (
                      <button
                        type="button"
                        onClick={onApplyGeometryNodesMod}
                        className="min-h-[40px] px-3 rounded-xl bg-sky-500 hover:bg-sky-400 text-slate-950 text-xs font-semibold flex items-center gap-1.5"
                      >
                        <Check className="w-4 h-4" />
                        <span>Apply</span>
                      </button>
                    )}
                    {hasGeoGraph && (
                      <button
                        type="button"
                        onClick={onRemoveGeometryNodesMod}
                        title="Hapus Geometry Nodes Modifier"
                        aria-label="Hapus Geometry Nodes Modifier"
                        className="min-h-[40px] px-2.5 rounded-xl bg-[#181c24] hover:bg-red-500/20 border border-white/10 text-slate-400 hover:text-red-300 flex items-center justify-center"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>
                {hasGeoGraph && !geoModCfg.enabled && (
                  <div className="text-[11px] text-amber-200/80 bg-amber-500/10 border border-amber-400/25 rounded-lg px-2.5 py-1.5">
                    Modifier nonaktif — viewport menampilkan mesh dasar tanpa perubahan node.
                  </div>
                )}
              </div>

              {/* 3. Subdivide Modifier */}
              <div className="p-3 rounded-xl bg-[#222630] border border-white/10 space-y-2.5">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <div>
                    <div className="text-sm font-semibold text-slate-100">
                      3. Subdivide Modifier
                    </div>
                    <div className="text-[11px] text-slate-400">
                      Membagi & menghaluskan poligon secara non-destruktif
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => onUpdateSubdivide({ enabled: !subCfg.enabled })}
                      className={`min-h-[40px] px-4 rounded-xl text-xs font-semibold transition-colors ${
                        subCfg.enabled
                          ? 'bg-emerald-500 text-slate-950'
                          : 'bg-[#181c24] text-slate-300 border border-white/10'
                      }`}
                    >
                      {subCfg.enabled ? 'Aktif' : 'Nonaktif'}
                    </button>
                    {subCfg.enabled && (
                      <button
                        type="button"
                        onClick={onApplySubdivide}
                        className="min-h-[40px] px-3 rounded-xl bg-sky-500 hover:bg-sky-400 text-slate-950 text-xs font-semibold flex items-center gap-1.5"
                      >
                        <Check className="w-4 h-4" />
                        <span>Apply</span>
                      </button>
                    )}
                  </div>
                </div>

                {subCfg.enabled && (
                  <div className="space-y-2.5 pt-1">
                    <div className="grid grid-cols-2 gap-2">
                      {(
                        [
                          { id: 'catmull', label: 'Catmull-Clark (Lengkung)' },
                          { id: 'simple', label: 'Simple (Datar)' },
                        ] as const
                      ).map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => onUpdateSubdivide({ mode: opt.id })}
                          className={`min-h-[42px] px-3 rounded-xl text-xs font-semibold border transition-colors ${
                            subCfg.mode === opt.id
                              ? 'bg-emerald-500/20 border-emerald-400 text-emerald-200'
                              : 'bg-[#181c24] border-white/10 text-slate-300'
                          }`}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>

                    <label className="flex items-center gap-3 text-xs text-slate-200 px-1">
                      <span className="w-20 shrink-0 text-slate-300">Level</span>
                      <input
                        type="range"
                        min={1}
                        max={3}
                        step={1}
                        value={subCfg.levels}
                        onChange={(e) =>
                          onUpdateSubdivideLive({
                            levels: parseInt(e.target.value, 10),
                          })
                        }
                        onPointerUp={(e) =>
                          onUpdateSubdivide({
                            levels: parseInt((e.target as HTMLInputElement).value, 10),
                          })
                        }
                        className="touch-slider flex-1"
                      />
                      <span className="w-10 text-right font-mono-num font-semibold">
                        Lv {subCfg.levels}
                      </span>
                    </label>
                  </div>
                )}
              </div>

              {/* 4. Smooth Modifier */}
              <div className="p-3 rounded-xl bg-[#222630] border border-white/10 space-y-2.5">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <div>
                    <div className="text-sm font-semibold text-slate-100">
                      4. Smooth Modifier
                    </div>
                    <div className="text-[11px] text-slate-400">
                      Meratakan sudut tajam & merelaksasi posisi vertex
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => onUpdateSmoothMod({ enabled: !smoothCfg.enabled })}
                      className={`min-h-[40px] px-4 rounded-xl text-xs font-semibold transition-colors ${
                        smoothCfg.enabled
                          ? 'bg-cyan-400 text-slate-950'
                          : 'bg-[#181c24] text-slate-300 border border-white/10'
                      }`}
                    >
                      {smoothCfg.enabled ? 'Aktif' : 'Nonaktif'}
                    </button>
                    {smoothCfg.enabled && (
                      <button
                        type="button"
                        onClick={onApplySmoothMod}
                        className="min-h-[40px] px-3 rounded-xl bg-sky-500 hover:bg-sky-400 text-slate-950 text-xs font-semibold flex items-center gap-1.5"
                      >
                        <Check className="w-4 h-4" />
                        <span>Apply</span>
                      </button>
                    )}
                  </div>
                </div>

                {smoothCfg.enabled && (
                  <div className="space-y-2 pt-1">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-1.5">
                      <AnimatableSlider
                        id={`obj:${activeObject.id}:smooth.factor`}
                        label="Faktor"
                        min={0.05}
                        max={1}
                        step={0.05}
                        value={smoothCfg.factor}
                        onChangeLive={(v) => onUpdateSmoothModLive({ factor: v })}
                        onCommit={(v) => onUpdateSmoothMod({ factor: v })}
                        formatValue={(v) => v.toFixed(2)}
                        valueWidthClass="w-10"
                      />

                      <AnimatableSlider
                        id={`obj:${activeObject.id}:smooth.iterations`}
                        label="Iterasi"
                        min={1}
                        max={12}
                        step={1}
                        value={smoothCfg.iterations}
                        onChangeLive={(v) =>
                          onUpdateSmoothModLive({ iterations: Math.round(v) })
                        }
                        onCommit={(v) =>
                          onUpdateSmoothMod({ iterations: Math.round(v) })
                        }
                        formatValue={(v) => `${Math.round(v)}x`}
                        valueWidthClass="w-10"
                      />
                    </div>

                    <button
                      type="button"
                      onClick={() =>
                        onUpdateSmoothMod({
                          preserveVolume: !smoothCfg.preserveVolume,
                        })
                      }
                      className={`w-full min-h-[42px] px-3 rounded-xl border text-xs font-medium flex items-center justify-between ${
                        smoothCfg.preserveVolume
                          ? 'bg-[#252b38] border-cyan-400/50 text-slate-100'
                          : 'bg-[#181c24] border-white/10 text-slate-400'
                      }`}
                    >
                      <span>Jaga Volume (Taubin Fairing)</span>
                      <span className="font-semibold">
                        {smoothCfg.preserveVolume ? 'ON' : 'OFF'}
                      </span>
                    </button>
                  </div>
                )}
              </div>

              {/* 4b. Laplacian Smooth Modifier */}
              <div className="p-3 rounded-xl bg-[#222630] border border-white/10 space-y-2.5">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <div>
                    <div className="text-sm font-semibold text-slate-100">
                      Laplacian Smooth Modifier
                    </div>
                    <div className="text-[11px] text-slate-400">
                      Menghaluskan permukaan secara halus dengan menjaga bentuk &amp; volume
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => onUpdateLaplacianSmooth({ enabled: !laplacianCfg.enabled })}
                      className={`min-h-[40px] px-4 rounded-xl text-xs font-semibold transition-colors ${
                        laplacianCfg.enabled
                          ? 'bg-amber-400 text-slate-950'
                          : 'bg-[#181c24] text-slate-300 border border-white/10'
                      }`}
                    >
                      {laplacianCfg.enabled ? 'Aktif' : 'Nonaktif'}
                    </button>
                    {laplacianCfg.enabled && (
                      <button
                        type="button"
                        onClick={onApplyLaplacianSmooth}
                        className="min-h-[40px] px-3 rounded-xl bg-sky-500 hover:bg-sky-400 text-slate-950 text-xs font-semibold flex items-center gap-1.5"
                      >
                        <Check className="w-4 h-4" />
                        <span>Apply</span>
                      </button>
                    )}
                  </div>
                </div>

                {laplacianCfg.enabled && (
                  <div className="space-y-2 pt-1">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-1.5">
                      <label className="flex items-center gap-2 text-xs text-slate-200">
                        <span className="w-24 shrink-0">Lambda Factor</span>
                        <input
                          type="range"
                          min={0}
                          max={5}
                          step={0.05}
                          value={laplacianCfg.lambdaFactor}
                          onChange={(e) =>
                            onUpdateLaplacianSmoothLive({
                              lambdaFactor: parseFloat(e.target.value),
                            })
                          }
                          onPointerUp={(e) =>
                            onUpdateLaplacianSmooth({
                              lambdaFactor: parseFloat((e.target as HTMLInputElement).value),
                            })
                          }
                          onTouchEnd={(e) =>
                            onUpdateLaplacianSmooth({
                              lambdaFactor: parseFloat((e.target as HTMLInputElement).value),
                            })
                          }
                          className="touch-slider flex-1"
                        />
                        <span className="w-10 text-right font-mono-num">
                          {laplacianCfg.lambdaFactor.toFixed(2)}
                        </span>
                      </label>

                      <label className="flex items-center gap-2 text-xs text-slate-200">
                        <span className="w-24 shrink-0">Lambda Border</span>
                        <input
                          type="range"
                          min={0}
                          max={5}
                          step={0.05}
                          value={laplacianCfg.lambdaBorder}
                          onChange={(e) =>
                            onUpdateLaplacianSmoothLive({
                              lambdaBorder: parseFloat(e.target.value),
                            })
                          }
                          onPointerUp={(e) =>
                            onUpdateLaplacianSmooth({
                              lambdaBorder: parseFloat((e.target as HTMLInputElement).value),
                            })
                          }
                          onTouchEnd={(e) =>
                            onUpdateLaplacianSmooth({
                              lambdaBorder: parseFloat((e.target as HTMLInputElement).value),
                            })
                          }
                          className="touch-slider flex-1"
                        />
                        <span className="w-10 text-right font-mono-num">
                          {laplacianCfg.lambdaBorder.toFixed(2)}
                        </span>
                      </label>
                    </div>

                    <label className="flex items-center gap-2 text-xs text-slate-200">
                      <span className="w-24 shrink-0">Iterasi</span>
                      <input
                        type="range"
                        min={1}
                        max={20}
                        step={1}
                        value={laplacianCfg.iterations}
                        onChange={(e) =>
                          onUpdateLaplacianSmoothLive({
                            iterations: Math.round(parseFloat(e.target.value)),
                          })
                        }
                        onPointerUp={(e) =>
                          onUpdateLaplacianSmooth({
                            iterations: Math.round(
                              parseFloat((e.target as HTMLInputElement).value)
                            ),
                          })
                        }
                        onTouchEnd={(e) =>
                          onUpdateLaplacianSmooth({
                            iterations: Math.round(
                              parseFloat((e.target as HTMLInputElement).value)
                            ),
                          })
                        }
                        className="touch-slider flex-1"
                      />
                      <span className="w-10 text-right font-mono-num">
                        {Math.round(laplacianCfg.iterations)}x
                      </span>
                    </label>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                      <button
                        type="button"
                        onClick={() =>
                          onUpdateLaplacianSmooth({
                            preserveVolume: !laplacianCfg.preserveVolume,
                          })
                        }
                        className={`w-full min-h-[40px] px-3 rounded-xl border text-xs font-medium flex items-center justify-between ${
                          laplacianCfg.preserveVolume
                            ? 'bg-[#252b38] border-amber-400/50 text-slate-100'
                            : 'bg-[#181c24] border-white/10 text-slate-400'
                        }`}
                      >
                        <span>Jaga Volume</span>
                        <span className="font-semibold">
                          {laplacianCfg.preserveVolume ? 'ON' : 'OFF'}
                        </span>
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          onUpdateLaplacianSmooth({
                            normalized: !laplacianCfg.normalized,
                          })
                        }
                        className={`w-full min-h-[40px] px-3 rounded-xl border text-xs font-medium flex items-center justify-between ${
                          laplacianCfg.normalized
                            ? 'bg-[#252b38] border-amber-400/50 text-slate-100'
                            : 'bg-[#181c24] border-white/10 text-slate-400'
                        }`}
                      >
                        <span>Normalized (Cotan)</span>
                        <span className="font-semibold">
                          {laplacianCfg.normalized ? 'ON' : 'OFF'}
                        </span>
                      </button>
                    </div>
                  </div>
                )}
              </div>

              {/* 5. Shrinkwrap Modifier */}
              <div className="p-3 rounded-xl bg-[#222630] border border-white/10 space-y-2.5">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <div>
                    <div className="text-sm font-semibold text-slate-100">
                      5. Shrinkwrap Modifier
                    </div>
                    <div className="text-[11px] text-slate-400">
                      Menempelkan atau menahan permukaan di luar objek target
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        const nextEnabled = !shrinkCfg.enabled;
                        const autoTarget =
                          shrinkCfg.targetObjectId &&
                          otherObjects.some((o) => o.id === shrinkCfg.targetObjectId)
                            ? shrinkCfg.targetObjectId
                            : otherObjects[0]?.id ?? null;
                        onUpdateShrinkwrap({
                          enabled: nextEnabled,
                          targetObjectId: autoTarget,
                        });
                      }}
                      className={`min-h-[40px] px-4 rounded-xl text-xs font-semibold transition-colors ${
                        shrinkCfg.enabled
                          ? 'bg-violet-400 text-slate-950'
                          : 'bg-[#181c24] text-slate-300 border border-white/10'
                      }`}
                    >
                      {shrinkCfg.enabled ? 'Aktif' : 'Nonaktif'}
                    </button>
                    {shrinkCfg.enabled && shrinkCfg.targetObjectId && (
                      <button
                        type="button"
                        onClick={onApplyShrinkwrap}
                        className="min-h-[40px] px-3 rounded-xl bg-sky-500 hover:bg-sky-400 text-slate-950 text-xs font-semibold flex items-center gap-1.5"
                      >
                        <Check className="w-4 h-4" />
                        <span>Apply</span>
                      </button>
                    )}
                  </div>
                </div>

                {shrinkCfg.enabled && (
                  <div className="space-y-2.5 pt-1">
                    {/* Target Object Picker */}
                    <div className="space-y-1.5">
                      <span className="text-xs font-medium text-slate-300 block">
                        Objek Target
                      </span>
                      {otherObjects.length === 0 ? (
                        <div className="px-3 py-2 rounded-xl bg-[#181c24] border border-white/10 text-xs text-slate-400">
                          Tambah objek lain terlebih dahulu sebagai target Shrinkwrap.
                        </div>
                      ) : (
                        <div className="flex flex-wrap gap-1.5">
                          {otherObjects.map((target) => {
                            const selected = shrinkCfg.targetObjectId === target.id;
                            return (
                              <button
                                key={target.id}
                                type="button"
                                onClick={() =>
                                  onUpdateShrinkwrap({ targetObjectId: target.id })
                                }
                                className={`min-h-[38px] px-3 rounded-xl text-xs font-semibold border transition-colors ${
                                  selected
                                    ? 'bg-violet-400/20 border-violet-400 text-violet-200'
                                    : 'bg-[#181c24] border-white/10 text-slate-300 hover:bg-[#2a2f3b]'
                                }`}
                              >
                                {target.name}
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </div>

                    {/* Wrap Mode Picker */}
                    <div className="space-y-1.5">
                      <span className="text-xs font-medium text-slate-300 block">
                        Mode
                      </span>
                      <div className="grid grid-cols-3 gap-1.5">
                        {(
                          [
                            { id: 'outside', label: 'Outside' },
                            { id: 'outsideSurface', label: 'Outside Surface' },
                            { id: 'onSurface', label: 'On Surface' },
                          ] as const
                        ).map((m) => (
                          <button
                            key={m.id}
                            type="button"
                            onClick={() =>
                              onUpdateShrinkwrap({
                                mode: m.id,
                                offset:
                                  m.id !== 'onSurface' && shrinkCfg.offset < 0
                                    ? Math.abs(shrinkCfg.offset)
                                    : shrinkCfg.offset,
                              })
                            }
                            className={`min-h-[42px] px-2 rounded-xl text-[11px] font-semibold border transition-colors ${
                              shrinkCfg.mode === m.id
                                ? 'bg-violet-400/20 border-violet-400 text-violet-200'
                                : 'bg-[#181c24] border-white/10 text-slate-300'
                            }`}
                          >
                            {m.label}
                          </button>
                        ))}
                      </div>
                    </div>

                    {/* Offset Slider */}
                    <AnimatableSlider
                      id={`obj:${activeObject.id}:shrinkwrap.offset`}
                      label="Offset"
                      min={shrinkCfg.mode === 'onSurface' ? -0.5 : 0}
                      max={1}
                      step={0.01}
                      value={shrinkCfg.offset}
                      onChangeLive={(v) => onUpdateShrinkwrapLive({ offset: v })}
                      onCommit={(v) => onUpdateShrinkwrap({ offset: v })}
                      formatValue={(v) => v.toFixed(2)}
                      className="px-1"
                    />
                  </div>
                )}
              </div>


              {/* 6. Displace Modifier */}
              <div className="p-3 rounded-xl bg-[#222630] border border-white/10 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-sm font-semibold text-slate-100">6. Displace Modifier</div>
                    <div className="text-[11px] text-slate-400">Menggeser vertex memakai tekstur prosedural</div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button type="button" onClick={() => onUpdateDisplace({ enabled: !displaceCfg.enabled })} className={`min-h-[40px] px-4 rounded-xl text-xs font-semibold ${displaceCfg.enabled ? 'bg-fuchsia-400 text-slate-950' : 'bg-[#181c24] text-slate-300 border border-white/10'}`}>
                      {displaceCfg.enabled ? 'Aktif' : 'Nonaktif'}
                    </button>
                    {displaceCfg.enabled && <button type="button" onClick={onApplyDisplace} className="min-h-[40px] px-3 rounded-xl bg-sky-500 text-slate-950 text-xs font-semibold flex items-center gap-1"><Check className="w-4 h-4"/>Apply</button>}
                  </div>
                </div>
                {displaceCfg.enabled && (
                  <div className="space-y-3 pt-1">
                    <div className="rounded-xl border border-white/10 bg-[#181c24] p-2.5 space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <div className="min-w-0"><div className="text-xs font-semibold text-slate-100">Height Map</div><div className="text-[10px] text-slate-400 truncate">{displaceCfg.heightMapName || 'Belum ada gambar'}</div></div>
                        <label className="min-h-[38px] px-3 rounded-lg bg-fuchsia-400/15 border border-fuchsia-400/40 text-fuchsia-200 text-[11px] font-semibold flex items-center gap-1.5 cursor-pointer shrink-0">
                          <ImagePlus className="w-4 h-4"/>Pilih gambar
                          <input type="file" accept="image/png,image/jpeg,image/webp" className="hidden" onChange={e => {
                            const file = e.target.files?.[0]; e.currentTarget.value = '';
                            if (!file) return;
                            const reader = new FileReader();
                            reader.onload = () => {
                              const image = new Image();
                              image.onload = () => {
                                const maxSide = 1024, factor = Math.min(1, maxSide / Math.max(image.width, image.height));
                                const width = Math.max(1, Math.round(image.width * factor)), height = Math.max(1, Math.round(image.height * factor));
                                const canvas = document.createElement('canvas'); canvas.width = width; canvas.height = height;
                                const context = canvas.getContext('2d', { willReadFrequently: true });
                                if (!context) return;
                                context.drawImage(image, 0, 0, width, height);
                                const rgba = context.getImageData(0, 0, width, height).data;
                                const gray = new Uint8Array(width * height); let binary = '';
                                for (let i = 0; i < gray.length; i++) {
                                  gray[i] = Math.round((rgba[i * 4] * 0.2126 + rgba[i * 4 + 1] * 0.7152 + rgba[i * 4 + 2] * 0.0722));
                                }
                                for (let i = 0; i < gray.length; i += 0x8000) binary += String.fromCharCode(...gray.subarray(i, Math.min(i + 0x8000, gray.length)));
                                onUpdateDisplace({ heightMapData: btoa(binary), heightMapWidth: width, heightMapHeight: height, heightMapName: file.name, mapping: 'uv', textureType: 'noise' });
                              };
                              image.src = String(reader.result || '');
                            };
                            reader.readAsDataURL(file);
                          }}/>
                        </label>
                      </div>
                      {displaceCfg.heightMapData && <>
                        <div className="grid grid-cols-2 gap-2">
                          {([{id:'uv',label:'UV Map'},{id:'generated',label:'Generated'}] as const).map(item => <button key={item.id} type="button" onClick={() => onUpdateDisplace({mapping:item.id})} className={`min-h-[36px] rounded-lg border text-[11px] font-semibold ${ (displaceCfg.mapping ?? 'uv')===item.id ? 'bg-fuchsia-400/20 border-fuchsia-400 text-fuchsia-200' : 'bg-[#222630] border-white/10 text-slate-300'}`}>{item.label}</button>)}
                        </div>
                        <div className="grid grid-cols-2 gap-2">
                          {([{id:'repeat',label:'Repeat'},{id:'extend',label:'Extend'}] as const).map(item => <button key={item.id} type="button" onClick={() => onUpdateDisplace({extension:item.id})} className={`min-h-[36px] rounded-lg border text-[11px] font-semibold ${(displaceCfg.extension ?? 'repeat')===item.id ? 'bg-fuchsia-400/20 border-fuchsia-400 text-fuchsia-200' : 'bg-[#222630] border-white/10 text-slate-300'}`}>{item.label}</button>)}
                        </div>
                        <button type="button" onClick={() => onUpdateDisplace({heightMapData:undefined,heightMapWidth:undefined,heightMapHeight:undefined,heightMapName:undefined})} className="min-h-[34px] px-3 rounded-lg border border-rose-400/30 text-rose-300 text-[11px]">Hapus Height Map</button>
                      </>}
                    </div>
                    {!displaceCfg.heightMapData && <div className="grid grid-cols-3 gap-2">
                      {([{id:'noise',label:'Noise'},{id:'clouds',label:'Clouds'},{id:'wave',label:'Wave'}] as const).map(item => (
                        <button key={item.id} type="button" onClick={() => onUpdateDisplace({textureType:item.id})} className={`min-h-[40px] rounded-lg border text-xs font-semibold ${displaceCfg.textureType===item.id ? 'bg-fuchsia-400/20 border-fuchsia-400 text-fuchsia-200' : 'bg-[#181c24] border-white/10 text-slate-300'}`}>{item.label}</button>
                      ))}
                    </div>}
                    <div className="grid grid-cols-2 gap-2">
                      {([{id:'normal',label:'Normal'},{id:'x',label:'Axis X'},{id:'y',label:'Axis Y'},{id:'z',label:'Axis Z'}] as const).map(item => (
                        <button key={item.id} type="button" onClick={() => onUpdateDisplace({direction:item.id})} className={`min-h-[40px] rounded-lg border text-xs font-semibold ${displaceCfg.direction===item.id ? 'bg-fuchsia-400/20 border-fuchsia-400 text-fuchsia-200' : 'bg-[#181c24] border-white/10 text-slate-300'}`}>{item.label}</button>
                      ))}
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-2">
                      {([
                        {key:'strength',label:'Strength',min:-2,max:2,step:0.01,fmt:(v:number)=>v.toFixed(2)},
                        {key:'midlevel',label:'Midlevel',min:0,max:1,step:0.01,fmt:(v:number)=>v.toFixed(2)},
                        ...(!displaceCfg.heightMapData ? [{key:'scale',label:'Texture Scale',min:0.1,max:12,step:0.1,fmt:(v:number)=>v.toFixed(1)},{key:'detail',label:'Detail',min:1,max:6,step:1,fmt:(v:number)=>String(Math.round(v))}] : []),
                      ] as const).map(item => (
                        <label key={item.key} className="min-w-0 space-y-1">
                          <span className="flex justify-between text-[11px] text-slate-300"><span>{item.label}</span><span className="font-mono-num">{item.fmt(displaceCfg[item.key])}</span></span>
                          <input type="range" min={item.min} max={item.max} step={item.step} value={displaceCfg[item.key]} onChange={e => onUpdateDisplaceLive({[item.key]:Number(e.target.value)})} onPointerUp={e => onUpdateDisplace({[item.key]:Number((e.target as HTMLInputElement).value)})} onTouchEnd={e => onUpdateDisplace({[item.key]:Number((e.target as HTMLInputElement).value)})} className="touch-slider w-full"/>
                        </label>
                      ))}
                    </div>
                    <p className="text-[10px] text-slate-500">Hasil mengikuti kepadatan vertex mesh. Tambahkan Subdivide sebelum Displace untuk detail permukaan lebih halus.</p>
                  </div>
                )}
              </div>

              {/* 7. Curve Modifier */}
              <div className="p-3 rounded-xl bg-[#222630] border border-white/10 space-y-2.5">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <div className="min-w-0">
                    <div className="text-sm font-semibold text-slate-100 flex items-center gap-1.5">
                      <Spline className="w-4 h-4 text-sky-300 shrink-0" />
                      <span>7. Curve Modifier</span>
                    </div>
                    <div className="text-[11px] text-slate-400">
                      Melengkungkan mesh mengikuti objek Curve
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => {
                        const nextEnabled = !curveModCfg.enabled;
                        const autoCurveId =
                          curveModCfg.curveObjectId && curveObjects.some((c) => c.id === curveModCfg.curveObjectId)
                            ? curveModCfg.curveObjectId
                            : curveObjects[0]?.id ?? null;
                        onUpdateCurveMod?.({ enabled: nextEnabled, curveObjectId: autoCurveId });
                      }}
                      className={`min-h-[40px] px-4 rounded-xl text-xs font-semibold ${
                        curveModCfg.enabled
                          ? 'bg-sky-400 text-slate-950'
                          : 'bg-[#181c24] text-slate-300 border border-white/10'
                      }`}
                    >
                      {curveModCfg.enabled ? 'Aktif' : 'Nonaktif'}
                    </button>
                    {curveModCfg.enabled && curveModCfg.curveObjectId && onApplyCurveMod && (
                      <button
                        type="button"
                        onClick={onApplyCurveMod}
                        className="min-h-[40px] px-3 rounded-xl bg-emerald-500 text-slate-950 text-xs font-semibold flex items-center gap-1"
                      >
                        <Check className="w-4 h-4" />
                        Apply
                      </button>
                    )}
                  </div>
                </div>
                {curveModCfg.enabled && (
                  <div className="space-y-2.5 pt-1">
                    {curveObjects.length === 0 ? (
                      <div className="rounded-lg bg-amber-500/10 border border-amber-400/30 px-2.5 py-2 text-[11px] text-amber-200 flex items-center justify-between gap-2">
                        <span>Belum ada objek Curve di scene.</span>
                        {onStartDrawCurve && (
                          <button
                            type="button"
                            onClick={onStartDrawCurve}
                            className="px-2.5 py-1 rounded-lg bg-sky-500 text-slate-950 text-[10px] font-bold shrink-0"
                          >
                            Gambar Curve
                          </button>
                        )}
                      </div>
                    ) : (
                      <>
                        <label className="block space-y-1">
                          <span className="text-[11px] text-slate-400">Target Curve</span>
                          <select
                            value={curveModCfg.curveObjectId ?? ''}
                            onChange={(e) => onUpdateCurveMod?.({ curveObjectId: e.target.value || null })}
                            className="w-full h-10 rounded-lg bg-[#181c24] border border-white/15 px-2.5 text-xs font-semibold text-slate-100"
                          >
                            <option value="">-- Pilih Curve --</option>
                            {curveObjects.map((c) => (
                              <option key={c.id} value={c.id}>{c.name}</option>
                            ))}
                          </select>
                        </label>
                        <div className="space-y-1">
                          <span className="text-[11px] text-slate-400">Deform Axis</span>
                          <div className="grid grid-cols-6 gap-1">
                            {(['x', 'y', 'z', '-x', '-y', '-z'] as CurveDeformAxis[]).map((axis) => (
                              <button
                                key={axis}
                                type="button"
                                onClick={() => onUpdateCurveMod?.({ deformAxis: axis })}
                                className={`h-9 rounded-lg border text-[11px] font-bold uppercase ${
                                  curveModCfg.deformAxis === axis
                                    ? 'bg-sky-400/25 border-sky-400 text-sky-100'
                                    : 'bg-[#181c24] border-white/10 text-slate-300'
                                }`}
                              >
                                {axis}
                              </button>
                            ))}
                          </div>
                        </div>
                        <AnimatableSlider
                          id={`obj:${activeObject.id}:curveMod.offset`}
                          label="Offset"
                          min={-4}
                          max={4}
                          step={0.02}
                          value={curveModCfg.offset}
                          onChangeLive={(v) => onUpdateCurveModLive?.({ offset: v })}
                          onCommit={(v) => onUpdateCurveMod?.({ offset: v })}
                          formatValue={(v) => v.toFixed(2)}
                          className="px-0.5"
                        />
                        <div className="grid grid-cols-3 gap-1.5">
                          <button
                            type="button"
                            onClick={() => onUpdateCurveMod?.({ fitToCurve: !curveModCfg.fitToCurve })}
                            className={`h-9 rounded-lg border text-[10px] font-semibold ${
                              curveModCfg.fitToCurve
                                ? 'bg-sky-400/25 border-sky-400 text-sky-100'
                                : 'bg-[#181c24] border-white/10 text-slate-300'
                            }`}
                          >
                            Fit to Curve
                          </button>
                          <button
                            type="button"
                            onClick={() => onUpdateCurveMod?.({ useRadius: !curveModCfg.useRadius })}
                            className={`h-9 rounded-lg border text-[10px] font-semibold ${
                              curveModCfg.useRadius
                                ? 'bg-sky-400/25 border-sky-400 text-sky-100'
                                : 'bg-[#181c24] border-white/10 text-slate-300'
                            }`}
                          >
                            Radius
                          </button>
                          <button
                            type="button"
                            onClick={() => onUpdateCurveMod?.({ useTwist: !curveModCfg.useTwist })}
                            className={`h-9 rounded-lg border text-[10px] font-semibold ${
                              curveModCfg.useTwist
                                ? 'bg-sky-400/25 border-sky-400 text-sky-100'
                                : 'bg-[#181c24] border-white/10 text-slate-300'
                            }`}
                          >
                            Twist
                          </button>
                        </div>
                        {curveModCfg.useTwist && (
                          <label className="block space-y-1">
                            <span className="flex justify-between text-[11px] text-slate-300">
                              <span>Twist Offset</span>
                              <span className="font-mono-num">{Math.round((curveModCfg.twistOffset * 180) / Math.PI)}°</span>
                            </span>
                            <input
                              type="range"
                              min={-Math.PI * 2}
                              max={Math.PI * 2}
                              step={0.05}
                              value={curveModCfg.twistOffset}
                              onChange={(e) => onUpdateCurveModLive?.({ twistOffset: Number(e.target.value) })}
                              onPointerUp={(e) => onUpdateCurveMod?.({ twistOffset: Number((e.target as HTMLInputElement).value) })}
                              onTouchEnd={(e) => onUpdateCurveMod?.({ twistOffset: Number((e.target as HTMLInputElement).value) })}
                              className="touch-slider w-full"
                            />
                          </label>
                        )}
                      </>
                    )}
                  </div>
                )}
              </div>

              {/* 8. Armature Modifier */}
              <div className="p-3 rounded-xl bg-[#222630] border border-white/10 space-y-2.5">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <div>
                    <div className="text-sm font-semibold text-slate-100">
                      8. Armature Modifier
                    </div>
                    <div className="text-[11px] text-slate-400">
                      Rigging &amp; skinning skeletal animation dengan dukungan IK
                    </div>
                  </div>
                  <div className="flex items-center gap-2 flex-wrap">
                    <button
                      type="button"
                      onClick={() => {
                        const nextEnabled = !armCfg.enabled;
                        const autoRigId =
                          armCfg.armatureId && armatures.some((a) => a.id === armCfg.armatureId)
                            ? armCfg.armatureId
                            : armatures[0]?.id ?? null;
                        if (nextEnabled && !autoRigId) {
                          onCreateHumanoid(true);
                          return;
                        }
                        onUpdateArmatureMod({ enabled: nextEnabled, armatureId: autoRigId });
                      }}
                      className={`min-h-[40px] px-4 rounded-xl text-xs font-semibold transition-colors ${
                        armCfg.enabled
                          ? 'bg-emerald-400 text-slate-950'
                          : 'bg-[#181c24] text-slate-300 border border-white/10'
                      }`}
                    >
                      {armCfg.enabled ? 'Aktif' : armatures.length === 0 ? '+ Humanoid' : 'Nonaktif'}
                    </button>
                    {armCfg.enabled && armCfg.armatureId && (
                      <button
                        type="button"
                        onClick={onApplyArmatureMod}
                        className="min-h-[40px] px-3 rounded-xl bg-sky-500 hover:bg-sky-400 text-slate-950 text-xs font-semibold flex items-center gap-1.5"
                      >
                        <Check className="w-4 h-4" />
                        <span>Apply</span>
                      </button>
                    )}
                  </div>
                </div>

                {armCfg.enabled && (
                  <div className="space-y-2.5 pt-1">
                    {armatures.length > 0 && (
                      <div className="space-y-1.5">
                        <span className="text-xs font-medium text-slate-300 block">Target Armature</span>
                        <div className="flex flex-wrap gap-1.5">
                          {armatures.map((arm) => (
                            <button
                              key={arm.id}
                              type="button"
                              onClick={() => onBindArmatureToActive(arm.id)}
                              className={`min-h-[36px] px-3 rounded-xl text-xs font-semibold border transition-colors ${
                                armCfg.armatureId === arm.id
                                  ? 'bg-emerald-400/20 border-emerald-400 text-emerald-200'
                                  : 'bg-[#181c24] border-white/10 text-slate-300'
                              }`}
                            >
                              {arm.name}
                            </button>
                          ))}
                        </div>
                      </div>
                    )}

                    <div className="grid grid-cols-2 gap-1.5">
                      <button
                        type="button"
                        onClick={() =>
                          onUpdateArmatureMod({ skinningMode: 'linear', preserveVolume: false })
                        }
                        className={`min-h-[40px] px-2 rounded-xl text-[11px] font-semibold border ${
                          armCfg.skinningMode !== 'dualQuaternion' && !armCfg.preserveVolume
                            ? 'bg-emerald-400/20 border-emerald-400 text-emerald-200'
                            : 'bg-[#181c24] border-white/10 text-slate-300'
                        }`}
                      >
                        Linear (Cepat)
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          onUpdateArmatureMod({ skinningMode: 'dualQuaternion', preserveVolume: true })
                        }
                        className={`min-h-[40px] px-2 rounded-xl text-[11px] font-semibold border ${
                          armCfg.skinningMode === 'dualQuaternion' || armCfg.preserveVolume
                            ? 'bg-emerald-400/20 border-emerald-400 text-emerald-200'
                            : 'bg-[#181c24] border-white/10 text-slate-300'
                        }`}
                      >
                        Jaga Volume (DQS)
                      </button>
                    </div>

                    {armCfg.armatureId && (
                      <button
                        type="button"
                        onClick={() => onBindArmatureToActive(armCfg.armatureId!)}
                        className="w-full min-h-[38px] px-3 rounded-xl bg-[#181c24] hover:bg-[#2a2f3b] border border-white/10 text-xs font-semibold text-amber-200"
                      >
                        Hitung Ulang Auto Skin Weights
                      </button>
                    )}
                  </div>
                )}
              </div>
            </>
          )}
        </div>
      )}

      {activeTab === 'constraints' && (
        <ConstraintPanel
          constraints={constraints}
          objects={objects}
          activeObject={activeObject}
          armatures={armatures}
          activeArmature={activeArmature}
          rigSelection={rigSelection}
          onSelectArmature={onSelectArmature}
          onSelectRig={onSelectRig}
          onSelectObject={onSelectObject}
          onAddConstraint={onAddConstraint}
          onUpdateConstraint={onUpdateConstraint}
          onDeleteConstraint={onDeleteConstraint}
          onReorderConstraint={onReorderConstraint}
        />
      )}

      {activeTab === 'rig' && (
        <RigPanel
          armatures={armatures}
          activeArmature={activeArmature}
          activeObject={activeObject}
          rigSelection={rigSelection}
          rigPlaying={rigPlaying}
          rigTime={rigTime}
          constraints={constraints}
          onUpdateConstraint={onUpdateConstraint}
          onOpenConstraintTab={onOpenConstraintTabFromRig}
          onSelectArmature={onSelectArmature}
          onCreateHumanoid={onCreateHumanoid}
          onSpawnRiggedMannequin={onSpawnRiggedMannequin}
          onDeleteArmature={onDeleteArmature}
          onUpdateArmature={onUpdateArmature}
          onBindArmatureToActive={onBindArmatureToActive}
          onResetPose={onResetPose}
          onSetRestPose={onSetRestPose}
          onSnapIKToPose={onSnapIKToPose}
          onSelectRig={onSelectRig}
          onSelectObject={onSelectObject}
          onAddChildBone={onAddChildBone}
          onTogglePlay={onToggleRigPlay}
          onScrubTime={onScrubRigTime}
          onSelectClip={onSelectRigClip}
          onAddKeyframe={onAddRigKeyframe}
          onDeleteKeyframe={onDeleteRigKeyframe}
          onCreateNewClip={onCreateNewRigClip}
          onOpenAnimTab={onOpenAnimTabFromRig}
        />
      )}

      {activeTab === 'anim' && (
        <AnimationPanel
          animation={sceneAnimation}
          playing={sceneAnimPlaying}
          time={sceneAnimTime}
          objects={objects}
          activeObject={activeObject}
          armatures={armatures}
          activeArmatureId={activeArmatureId}
          onUpdateAnimation={onUpdateSceneAnimation}
          onTogglePlay={onToggleSceneAnimPlay}
          onScrubTime={onScrubSceneAnimTime}
          onResetPreview={onResetSceneAnimPreview}
          onKeyframeObject={onKeyframeObject}
          onKeyframeMaterial={onKeyframeMaterial}
          onKeyframeModifier={onKeyframeModifier}
          onKeyframeCamera={onKeyframeCamera}
          onKeyframeArmature={onKeyframeArmature}
          onSelectRigClip={onSelectAnimRigClip}
          onAddArmatureTrack={onAddArmatureTrack}
          onOpenRigTab={onOpenRigTabFromAnim}
          onApplyPreset={onApplyAnimPreset}
          onDeleteTrack={onDeleteAnimTrack}
          onDeleteKeyframe={onDeleteAnimKeyframe}
          onClearAllTracks={onClearAllAnimTracks}
          showViewportAnimSlider={showViewportAnimSlider}
          onToggleViewportAnimSlider={onToggleViewportAnimSlider}
        />
      )}

      {activeTab === 'reference' && (
        <div className="max-w-3xl mx-auto space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1 bg-[#111318] p-1 rounded-xl border border-white/10">
              {(['front', 'side', 'top'] as ReferencePlaneType[]).map((pl) => (
                <button
                  key={pl}
                  type="button"
                  onClick={() => setImportPlane(pl)}
                  className={`min-h-[36px] px-3 rounded-lg text-xs font-semibold capitalize ${
                    importPlane === pl
                      ? 'bg-sky-500 text-slate-950'
                      : 'text-slate-300 hover:bg-white/5'
                  }`}
                >
                  {pl}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-2">
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) {
                    onImportReferenceFile(file, importPlane);
                    e.target.value = '';
                  }
                }}
              />
              <button
                type="button"
                onClick={onAddSampleBlueprint}
                className="min-h-[42px] px-3 rounded-xl bg-[#222630] hover:bg-[#2a2f3b] border border-white/10 text-xs font-medium text-slate-200 flex items-center gap-1.5"
              >
                <Sparkles className="w-4 h-4 text-amber-400" />
                <span>Contoh Blueprint</span>
              </button>
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="min-h-[42px] px-3.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-semibold flex items-center gap-1.5"
              >
                <ImagePlus className="w-4 h-4" />
                <span>Import Gambar</span>
              </button>
            </div>
          </div>

          {referenceImages.length === 0 ? (
            <div className="py-4 px-3 rounded-xl bg-[#111318] border border-white/10 text-center text-xs text-slate-400">
              Belum ada gambar referensi. Ketuk <strong className="text-slate-200">Import Gambar</strong> untuk memuat foto/sketsa dari galeri Android Anda.
            </div>
          ) : (
            <div className="space-y-2.5">
              {referenceImages.map((refImg) => (
                <div
                  key={refImg.id}
                  className="p-3 rounded-xl bg-[#222630] border border-white/10 space-y-2.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <img
                        src={refImg.dataUrl}
                        alt={refImg.name}
                        className="w-9 h-9 rounded-lg object-cover bg-black/40 shrink-0"
                      />
                      <div className="min-w-0">
                        <div className="text-xs font-semibold text-slate-100 truncate">
                          {refImg.name}
                        </div>
                        <div className="text-[11px] text-slate-400 capitalize">
                          {refImg.displayMode === 'plane'
                            ? `Plane · ${refImg.plane} · semua view`
                            : `View plane 3D · ${refImg.view} · ${refImg.overlayLayer}`}
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                      {(['plane', 'overlay'] as ReferenceDisplayMode[]).map((mode) => (
                        <button
                          key={mode}
                          type="button"
                          onClick={() =>
                            onUpdateReference(refImg.id, { displayMode: mode })
                          }
                          className={`min-h-[34px] px-2 rounded-lg text-[11px] font-semibold capitalize ${
                            refImg.displayMode === mode
                              ? 'bg-sky-500 text-slate-950'
                              : 'bg-[#181c24] text-slate-300'
                          }`}
                        >
                          {mode === 'overlay' ? 'View plane' : 'Plane'}
                        </button>
                      ))}
                      {refImg.displayMode === 'plane' &&
                        (['front', 'side', 'top'] as ReferencePlaneType[]).map((pl) => (
                          <button
                            key={pl}
                            type="button"
                            onClick={() => onUpdateReference(refImg.id, { plane: pl })}
                            className={`min-h-[34px] px-2 rounded-lg text-[11px] font-semibold capitalize ${
                              refImg.plane === pl
                                ? 'bg-sky-500 text-slate-950'
                                : 'bg-[#181c24] text-slate-300'
                            }`}
                          >
                            {pl[0].toUpperCase()}
                          </button>
                        ))}
                      <button
                        type="button"
                        onClick={() =>
                          onUpdateReference(refImg.id, { flipX: !refImg.flipX })
                        }
                        title="Flip Horizontal"
                        className={`min-w-[36px] min-h-[36px] rounded-lg flex items-center justify-center ${
                          refImg.flipX
                            ? 'bg-amber-500/25 text-amber-300'
                            : 'bg-[#181c24] text-slate-300'
                        }`}
                      >
                        <FlipHorizontal2 className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          onUpdateReference(refImg.id, { visible: !refImg.visible })
                        }
                        title="Show/Hide"
                        className="min-w-[36px] min-h-[36px] rounded-lg bg-[#181c24] text-slate-300 flex items-center justify-center"
                      >
                        {refImg.visible ? (
                          <Eye className="w-4 h-4" />
                        ) : (
                          <EyeOff className="w-4 h-4 text-slate-500" />
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={() => onRemoveReference(refImg.id)}
                        title="Hapus Referensi"
                        className="min-w-[36px] min-h-[36px] rounded-lg bg-red-500/15 text-red-300 flex items-center justify-center"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>

                  {refImg.displayMode === 'overlay' && (
                    <>
                      <label className="flex items-center gap-2 text-xs text-slate-300">
                        <span className="w-14 shrink-0">Viewport</span>
                        <select
                          value={refImg.view}
                          onChange={(e) => {
                            const view = e.target.value;
                            if (
                              view === 'front' ||
                              view === 'back' ||
                              view === 'right' ||
                              view === 'left' ||
                              view === 'top' ||
                              view === 'bottom'
                            ) {
                              onUpdateReference(refImg.id, { view });
                            }
                          }}
                          className="min-h-[36px] flex-1 px-2 rounded-lg bg-[#181c24] border border-white/10 text-slate-200"
                        >
                          {([
                            ['front', 'Depan'],
                            ['back', 'Belakang'],
                            ['right', 'Kanan'],
                            ['left', 'Kiri'],
                            ['top', 'Atas'],
                            ['bottom', 'Bawah'],
                          ] as [ReferenceView, string][]).map(([view, label]) => (
                            <option key={view} value={view}>
                              {label}
                            </option>
                          ))}
                        </select>
                      </label>
                      <div className="flex items-center gap-2 text-xs text-slate-300">
                        <span className="w-14 shrink-0">Lapisan</span>
                        {([
                          ['behind', 'Di belakang model'],
                          ['front', 'Di depan model'],
                        ] as [ReferenceOverlayLayer, string][]).map(([layer, label]) => (
                          <button
                            key={layer}
                            type="button"
                            onClick={() =>
                              onUpdateReference(refImg.id, { overlayLayer: layer })
                            }
                            aria-pressed={refImg.overlayLayer === layer}
                            className={`min-h-[34px] px-2 rounded-lg text-[11px] font-semibold ${
                              refImg.overlayLayer === layer
                                ? 'bg-sky-500 text-slate-950'
                                : 'bg-[#181c24] text-slate-300'
                            }`}
                          >
                            {label}
                          </button>
                        ))}
                      </div>
                    </>
                  )}

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-1">
                    <label className="flex items-center gap-2 text-xs text-slate-300">
                      <span className="w-14 shrink-0">Opacity</span>
                      <input
                        type="range"
                        min={0.1}
                        max={1}
                        step={0.05}
                        value={refImg.opacity}
                        onChange={(e) =>
                          onUpdateReference(refImg.id, {
                            opacity: parseFloat(e.target.value),
                          })
                        }
                        className="touch-slider flex-1"
                      />
                      <span className="w-9 text-right font-mono-num">
                        {Math.round(refImg.opacity * 100)}%
                      </span>
                    </label>

                    <label className="flex items-center gap-2 text-xs text-slate-300">
                      <span className="w-14 shrink-0">Scale</span>
                      <input
                        type="range"
                        min={0.5}
                        max={8}
                        step={0.1}
                        value={refImg.scale}
                        onChange={(e) =>
                          onUpdateReference(refImg.id, {
                            scale: parseFloat(e.target.value),
                          })
                        }
                        className="touch-slider flex-1"
                      />
                      <span className="w-9 text-right font-mono-num">
                        {refImg.scale.toFixed(1)}
                      </span>
                    </label>

                    <label className="flex items-center gap-2 text-xs text-slate-300">
                      <span className="w-14 shrink-0">Offset X</span>
                      <input
                        type="range"
                        min={-5}
                        max={5}
                        step={0.1}
                        value={refImg.offsetX}
                        onChange={(e) =>
                          onUpdateReference(refImg.id, {
                            offsetX: parseFloat(e.target.value),
                          })
                        }
                        className="touch-slider flex-1"
                      />
                      <span className="w-9 text-right font-mono-num">
                        {refImg.offsetX.toFixed(1)}
                      </span>
                    </label>

                    <label className="flex items-center gap-2 text-xs text-slate-300">
                      <span className="w-14 shrink-0">Offset Y</span>
                      <input
                        type="range"
                        min={-3}
                        max={5}
                        step={0.1}
                        value={refImg.offsetY}
                        onChange={(e) =>
                          onUpdateReference(refImg.id, {
                            offsetY: parseFloat(e.target.value),
                          })
                        }
                        className="touch-slider flex-1"
                      />
                      <span className="w-9 text-right font-mono-num">
                        {refImg.offsetY.toFixed(1)}
                      </span>
                    </label>

                    <label className="flex items-center gap-2 text-xs text-slate-300 sm:col-span-2">
                      <span className="w-14 shrink-0">Offset Z</span>
                      <input
                        type="range"
                        min={-5}
                        max={5}
                        step={0.1}
                        value={refImg.offsetZ}
                        onChange={(e) =>
                          onUpdateReference(refImg.id, {
                            offsetZ: parseFloat(e.target.value),
                          })
                        }
                        className="touch-slider flex-1"
                      />
                      <span className="w-9 text-right font-mono-num">
                        {refImg.offsetZ.toFixed(1)}
                      </span>
                    </label>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}


      {activeTab === 'scene' && (
        <div className="max-w-3xl mx-auto space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-300">
              Objek Scene ({objects.length + armatures.length})
            </span>
            {confirmingReset ? (
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setConfirmingReset(false)}
                  className="min-h-[36px] px-2.5 rounded-lg bg-[#222630] hover:bg-[#2b3140] text-xs text-slate-300 border border-white/10"
                >
                  Batal
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setConfirmingReset(false);
                    onResetScene();
                  }}
                  className="min-h-[36px] px-3 rounded-lg bg-red-600 hover:bg-red-500 text-xs font-semibold text-white border border-red-400/50"
                >
                  Hapus Semua DB?
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setConfirmingReset(true)}
                className="min-h-[36px] px-3 rounded-lg bg-[#222630] hover:bg-red-500/20 text-xs text-slate-300 hover:text-red-200 border border-white/10"
              >
                Reset Scene
              </button>
            )}
          </div>

          <CollectionTreeView
            objects={objects}
            collections={collections}
            objectGroups={objectGroups}
            armatures={armatures}
            activeObjectId={activeObject?.id}
            selectedObjectIds={selectedObjectIds}
            selectedGroupId={selectedGroupId}
            activeArmatureId={activeArmatureId}
            rigSelection={rigSelection}
            addonsState={addonsState}
            onSelectObject={onSelectObject}
            onSelectGroup={onSelectGroup}
            onUpdateObject={onUpdateObject}
            onDeleteObject={onDeleteObject}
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
        </div>
      )}

      {activeTab === 'paint' && (
        <PaintPanel
          activeObject={activeObject}
          objects={objects}
          paintSettings={paintSettings}
          onUpdatePaintSettings={onUpdatePaintSettings}
          onAutoUnwrap={onAutoUnwrap}
          onUpdateObjectMesh={onUpdateObjectMesh}
          onUndoMesh={onUndoMesh}
          onRedoMesh={onRedoMesh}
          canUndoMesh={canUndoMesh}
          canRedoMesh={canRedoMesh}
          onCommitTexture={onCommitTexture}
          onSyncImageBlockData={onSyncImageBlockData}
          onCreateImageDatablockForObject={onCreateImageDatablockForObject}
          onResetTexture={onResetTexture}
          onDownloadTexture={onDownloadTexture}
        />
      )}

      {activeTab === 'addons' && (
        <AddonsPanel
          addonsState={addonsState}
          onToggleAddon={onToggleAddon}
          onUpdateAddonSettings={onUpdateAddonSettings}
          objects={objects}
          selectedObject={activeObject}
          activeObject={fallbackActiveObject}
          onCreateOrUpdateObject={onAddonCreateOrUpdateObject}
          onBatchCreateOrUpdateObjects={onAddonBatchCreateOrUpdateObjects}
          onOpenGeometryNodes={onOpenGeometryNodes}
          onNotify={onAddonNotify}
          onSetGuidedStep={onSetAddonGuidedStep}
        />
      )}

      {activeTab === 'settings' && (
        <div className="space-y-3">
          <div className="flex items-center gap-2 text-xs font-semibold text-slate-200">
            <Settings className="w-4 h-4 text-amber-400" />
            <span>Setting</span>
          </div>
          <div className="p-3 rounded-xl bg-[#222630] border border-white/10 flex items-center justify-between gap-3">
            <div className="min-w-0">
              <div className="text-sm font-semibold text-slate-100">
                Tampilkan FPS
              </div>
              <div className="text-[11px] text-slate-400">
                Menampilkan penghitung frame rate di pojok kanan atas viewport
              </div>
            </div>
            <button
              type="button"
              onClick={onToggleFps}
              aria-label={fpsVisible ? 'Sembunyikan FPS counter' : 'Tampilkan FPS counter'}
              aria-pressed={fpsVisible}
              className={`shrink-0 min-h-[40px] px-4 rounded-xl border text-xs font-semibold transition-colors ${
                fpsVisible
                  ? 'bg-emerald-500/20 border-emerald-400 text-emerald-200'
                  : 'bg-[#181c24] border-white/10 text-slate-300'
              }`}
            >
              FPS {fpsVisible ? 'ON' : 'OFF'}
            </button>
          </div>

          <div className="p-3 rounded-xl bg-[#222630] border border-white/10 space-y-2.5">
            <div className="min-w-0">
              <div className="text-sm font-semibold text-slate-100">
                Highlight Objek Terpilih
              </div>
              <div className="text-[11px] text-slate-400">
                Pilih sorotan seluruh edge, siluet edge dari kamera, atau outline screen-space penuh ala Blender
              </div>
            </div>
            <div className="grid grid-cols-3 gap-1.5">
              <button
                type="button"
                onClick={() => onChangeSelectionHighlightMode('edges')}
                aria-pressed={selectionHighlightMode === 'edges'}
                className={`min-h-[38px] px-2 rounded-xl border text-[11px] font-semibold transition-colors ${
                  selectionHighlightMode === 'edges'
                    ? 'bg-amber-500/20 border-amber-400 text-amber-200'
                    : 'bg-[#181c24] border-white/10 text-slate-300'
                }`}
              >
                Semua Edge
              </button>
              <button
                type="button"
                onClick={() => onChangeSelectionHighlightMode('outline')}
                aria-pressed={selectionHighlightMode === 'outline'}
                className={`min-h-[38px] px-2 rounded-xl border text-[11px] font-semibold transition-colors ${
                  selectionHighlightMode === 'outline'
                    ? 'bg-amber-500/20 border-amber-400 text-amber-200'
                    : 'bg-[#181c24] border-white/10 text-slate-300'
                }`}
              >
                Outline Edge
              </button>
              <button
                type="button"
                onClick={() => onChangeSelectionHighlightMode('screenOutline')}
                aria-pressed={selectionHighlightMode === 'screenOutline'}
                className={`min-h-[38px] px-2 rounded-xl border text-[11px] font-semibold transition-colors ${
                  selectionHighlightMode === 'screenOutline'
                    ? 'bg-amber-500/20 border-amber-400 text-amber-200'
                    : 'bg-[#181c24] border-white/10 text-slate-300'
                }`}
              >
                Screen-Space
              </button>
            </div>
          </div>

          <div className="p-3 rounded-xl bg-[#222630] border border-white/10 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="text-sm font-semibold text-slate-100">
                  Transparansi Panel
                </div>
                <div className="text-[11px] text-slate-400">
                  Atur kepekatan panel bottom dock agar objek di viewport tetap terlihat
                </div>
              </div>
              <span className="shrink-0 text-xs font-mono-num font-semibold text-amber-300">
                {Math.round(panelOpacity * 100)}%
              </span>
            </div>
            <input
              type="range"
              min={0.15}
              max={1}
              step={0.05}
              value={panelOpacity}
              aria-label="Opasitas panel"
              onChange={(e) => onChangePanelOpacity(parseFloat(e.target.value))}
              className="touch-slider w-full"
            />
            <div className="grid grid-cols-4 gap-1.5">
              {[
                { label: 'Solid', value: 1 },
                { label: '70%', value: 0.7 },
                { label: '45%', value: 0.45 },
                { label: '20%', value: 0.2 },
              ].map((preset) => {
                const active = Math.abs(panelOpacity - preset.value) < 0.03;
                return (
                  <button
                    key={preset.label}
                    type="button"
                    onClick={() => onChangePanelOpacity(preset.value)}
                    aria-pressed={active}
                    className={`min-h-[34px] px-2 rounded-lg border text-[11px] font-semibold transition-colors ${
                      active
                        ? 'bg-amber-500/20 border-amber-400 text-amber-200'
                        : 'bg-[#181c24] border-white/10 text-slate-300'
                    }`}
                  >
                    {preset.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="p-3 rounded-xl bg-[#222630] border border-white/10 space-y-2.5">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div className="min-w-0">
                <div className="text-sm font-semibold text-slate-100">
                  Tampilan Vertex &amp; Curve
                </div>
                <div className="text-[11px] text-slate-400">
                  Atur ukuran titik vertex saat edit mesh &amp; titik/handle curve
                </div>
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() =>
                    onUpdateVertexDisplay({
                      constantScreenSize: !vertexDisplay.constantScreenSize,
                    })
                  }
                  className={`min-h-[34px] px-2.5 rounded-lg border text-[11px] font-semibold transition-colors whitespace-nowrap ${
                    vertexDisplay.constantScreenSize
                      ? 'bg-amber-500/20 border-amber-400 text-amber-200'
                      : 'bg-[#181c24] border-white/10 text-slate-300'
                  }`}
                >
                  Tetap Zoom: {vertexDisplay.constantScreenSize ? 'ON' : 'OFF'}
                </button>
                <button
                  type="button"
                  onClick={() =>
                    onUpdateVertexDisplay({
                      size: 1,
                      constantScreenSize: false,
                      curveConstantScreenSize: true,
                      curvePointSize: 1,
                    })
                  }
                  className="min-h-[34px] px-2.5 rounded-lg bg-[#181c24] border border-white/10 text-[11px] font-medium text-slate-300"
                >
                  Reset
                </button>
              </div>
            </div>
            <AnimatableSlider
              id="ui:vertex.size"
              label="Ukuran Vertex"
              min={0.2}
              max={1.8}
              step={0.05}
              value={vertexDisplay.size}
              onChangeLive={(v) => onUpdateVertexDisplay({ size: v })}
              formatValue={(v) => `${Math.round(v * 100)}%`}
              labelWidthClass="w-24"
              valueWidthClass="w-11"
            />
            <div className="pt-2 border-t border-white/10 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-xs font-semibold text-slate-200">
                    Handle &amp; Point Curve Tetap Zoom
                  </div>
                  <div className="text-[10.5px] text-slate-400 leading-snug">
                    Ukuran handle &amp; titik kontrol curve selalu sama saat di-zoom
                  </div>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={vertexDisplay.curveConstantScreenSize !== false}
                  onClick={() =>
                    onUpdateVertexDisplay({
                      curveConstantScreenSize:
                        vertexDisplay.curveConstantScreenSize === false,
                    })
                  }
                  className={`shrink-0 min-h-[34px] px-2.5 rounded-lg border text-[11px] font-semibold transition-colors whitespace-nowrap ${
                    vertexDisplay.curveConstantScreenSize !== false
                      ? 'bg-sky-500/20 border-sky-400 text-sky-200'
                      : 'bg-[#181c24] border-white/10 text-slate-300'
                  }`}
                >
                  {vertexDisplay.curveConstantScreenSize !== false ? 'ON' : 'OFF'}
                </button>
              </div>
              <AnimatableSlider
                id="ui:curve.pointSize"
                label="Ukuran Curve"
                min={0.25}
                max={2.0}
                step={0.05}
                value={vertexDisplay.curvePointSize ?? 1}
                onChangeLive={(v) => onUpdateVertexDisplay({ curvePointSize: v })}
                formatValue={(v) => `${Math.round(v * 100)}%`}
                labelWidthClass="w-24"
                valueWidthClass="w-11"
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
