import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  Box,
  Crosshair,
  Eye,
  EyeOff,
  Link2,
  Lock,
  Plus,
  RotateCcw,
  Spline,
  Trash2,
  Unlink,
  Waypoints,
} from 'lucide-react';
import type {
  ArmatureData,
  CurveData,
  CurveProfileType,
  CurveSkinLineMode,
  CurveType,
  CustomPropertyDefinition,
  CustomPropertyWidget,
  SceneObject,
  Vec3,
} from '../engine/types';
import { evaluateCustomPropertyDrivers } from '../engine/driverEngine';
import {
  computeMeshBounds,
  isCurveObject,
  isCurveSkinObject,
  isEmptyObject,
} from '../engine/objectCore';
import { getObjectRotation, getObjectScale } from '../engine/objectTransform';
import { getCurveTotalLength, makeCurvePointId, sampleCurve } from '../engine/curveEngine';
import {
  getCurveSkinNodeDegree,
  getCurveSkinSegmentWorldData,
} from '../engine/curveSkinEngine';
import { AnimatableSlider, useAnimationPropertyContext } from './AnimatableValue';
import { CurveSkinLinePropertiesPanel } from './CurveSkinLinePropertiesPanel';
import { Tabs } from './Tabs';

type DriverTargetPath = NonNullable<CustomPropertyDefinition['driver']>['targetPath'];
const customAnimationId = (objectId: string, propertyId: string) => `custom:${objectId}:${propertyId}`;

const COLOR_SWATCHES = [
  '#cbd5e1',
  '#94a3b8',
  '#f59e0b',
  '#38bdf8',
  '#34d399',
  '#f87171',
  '#a78bfa',
];

const RAD_TO_DEG = 180 / Math.PI;
const DEG_TO_RAD = Math.PI / 180;

const roundNum = (val: number, digits = 3): number => {
  if (!Number.isFinite(val)) return 0;
  const p = 10 ** digits;
  const r = Math.round(val * p) / p;
  return Object.is(r, -0) ? 0 : r;
};

interface Props {
  object: SceneObject | undefined;
  objects: SceneObject[];
  armatures?: ArmatureData[];
  sceneCustomProperties?: CustomPropertyDefinition[];
  onUpdateObject: (id: string, patch: Partial<SceneObject>) => void;
  curveEditMode?: boolean;
  onToggleCurveEditMode?: (enabled: boolean) => void;
  onStartDrawCurve?: () => void;
  onUpdateCurveData?: (next: CurveData) => void;
  onUpdateCurveDataLive?: (next: CurveData) => void;
  onConvertCurveToMesh?: () => void;
  selectedCurveSkinSegmentId?: string | null;
  onSelectCurveSkinSegment?: (objectId: string, segId: string | null) => void;
  onUpdateCurveSkinNodeRadius?: (objectId: string, nodeId: string, radius: number) => void;
  onChangeCurveSkinLineMode?: (objectId: string, segId: string, mode: CurveSkinLineMode) => void;
  onChangeCurveSkinBridgeLoopCuts?: (objectId: string, segId: string, loopCuts: number) => void;
  onToggleCurveSkinBendToCurve?: (childObjId: string, bendToCurve: boolean) => void;
  onEditCurveSkinBoundMesh?: (childObjId: string) => void;
  onFocusCurveSkinSegment?: (curveSkinId: string, segId: string) => void;
}

const input =
  'w-full min-h-9 rounded-lg border border-white/10 bg-[#11151d] px-2.5 text-xs text-slate-100 outline-none focus:border-sky-400/60';
const action =
  'min-h-9 px-3 rounded-lg border border-white/10 bg-[#252b36] text-xs font-semibold text-slate-200';
const makeId = () =>
  'cp_' + Date.now().toString(36).replace(/[^a-z0-9]/gi, '') + '_' + Math.random().toString(36).slice(2, 7);

export const PropertiesPanel: React.FC<Props> = ({
  object,
  objects,
  armatures = [],
  sceneCustomProperties = [],
  onUpdateObject,
  curveEditMode,
  onToggleCurveEditMode,
  onStartDrawCurve,
  onUpdateCurveData,
  onUpdateCurveDataLive,
  onConvertCurveToMesh,
  selectedCurveSkinSegmentId,
  onSelectCurveSkinSegment,
  onUpdateCurveSkinNodeRadius,
  onChangeCurveSkinLineMode,
  onChangeCurveSkinBridgeLoopCuts,
  onToggleCurveSkinBendToCurve,
  onEditCurveSkinBoundMesh,
  onFocusCurveSkinSegment,
}) => {
  const [tab, setTab] = useState('General');
  const [name, setName] = useState('');
  const [tabName, setTabName] = useState('General');
  const [section, setSection] = useState('Custom');
  const [showParentSkinProps, setShowParentSkinProps] = useState(false);

  useEffect(() => {
    if (selectedCurveSkinSegmentId) {
      setShowParentSkinProps(false);
    }
  }, [selectedCurveSkinSegmentId, object?.id]);
  const [widget, setWidget] = useState<CustomPropertyWidget>('number');
  const [builder, setBuilder] = useState(false);
  const [driverId, setDriverId] = useState<string | null>(null);
  const [driverSourceId, setDriverSourceId] = useState('');
  const animation = useAnimationPropertyContext();
  const properties = object?.customProperties ?? [];
  const tabs = Array.from(new Set(['General', ...properties.map((p) => p.tab || 'General')]));
  const visible = properties.filter((p) => (p.tab || 'General') === tab);
  const sections = Array.from(new Set(visible.map((p) => p.section || 'Custom')));

  const driverProperties = useMemo(
    () => [
      ...objects.flatMap((item) =>
        (item.customProperties ?? []).map((property) => ({
          ...property,
          ownerId: item.id,
          ownerName: item.name,
        }))
      ),
      ...sceneCustomProperties.map((property) => ({
        ...property,
        ownerId: 'scene',
        ownerName: 'Scene',
      })),
    ],
    [objects, sceneCustomProperties]
  );

  const animatedSources = useMemo(() => {
    const values: Record<string, number> = {};
    if (animation) {
      for (const item of objects) {
        for (const property of item.customProperties ?? []) {
          const sampled = animation.sampledValues[customAnimationId(item.id, property.id)];
          if (typeof sampled === 'number') values[property.id] = sampled;
        }
      }
    }
    return values;
  }, [objects, animation?.sampledValues]);

  const evaluation = useMemo(
    () => evaluateCustomPropertyDrivers(driverProperties, animatedSources),
    [driverProperties, animatedSources]
  );

  useEffect(() => {
    if (!object) return;
    if (
      animation?.animation.tracks.some(
        (track) =>
          track.kind === 'property' &&
          track.targetId.startsWith('custom:') &&
          track.keyframes.length > 0
      )
    )
      return;
    for (const property of properties) {
      const driver = property.driver;
      if (!driver?.enabled || !driver.targetPath) continue;
      const target = objects.find((item) => item.id === (driver.targetObjectId || object.id));
      const result = evaluation.values.get(property.id);
      if (!target || result === undefined) continue;
      const path = driver.targetPath;
      if (path === 'roughness' || path === 'metalness' || path === 'opacity') {
        const current = path === 'opacity' ? (target.opacity ?? 1) : target[path];
        const next = Math.max(0, Math.min(1, result));
        if (Math.abs(current - next) > 1e-6) onUpdateObject(target.id, { [path]: next });
      } else {
        const axis = path === 'locationX' ? 0 : path === 'locationY' ? 1 : 2;
        const origin: Vec3 = [...(target.origin ?? [0, 0, 0])];
        if (Math.abs(origin[axis] - result) > 1e-6) {
          origin[axis] = result;
          onUpdateObject(target.id, { origin });
        }
      }
    }
  }, [object?.id, properties, evaluation, objects, onUpdateObject, animation]);

  const isEmpty = isEmptyObject(object);
  const isCurve = isCurveObject(object);
  const isCurveSkin = isCurveSkinObject(object);
  const skinBinding = object?.curveSkinBinding;
  const skinParentForChild = useMemo(() => {
    if (!skinBinding) return undefined;
    return objects.find((o) => o.id === skinBinding.curveSkinId);
  }, [objects, skinBinding]);

  const meshBounds = useMemo(() => {
    if (!object || isEmpty) return null;
    return computeMeshBounds(object.mesh);
  }, [object, isEmpty]);

  const curveLength = useMemo(() => {
    if (!object || !isCurve || !object.curveData) return 0;
    return getCurveTotalLength(sampleCurve(object.curveData));
  }, [object, isCurve]);

  const save = (next: CustomPropertyDefinition[]) => {
    if (object) onUpdateObject(object.id, { customProperties: next });
  };

  if (!object) {
    return (
      <div className="p-5 text-center text-sm text-slate-400">
        Pilih objek untuk melihat properties.
      </div>
    );
  }

  const update = (id: string, patch: Partial<CustomPropertyDefinition>) =>
    save(properties.map((p) => (p.id === id ? { ...p, ...patch } : p)));

  const create = () => {
    if (!name.trim()) return;
    const value: CustomPropertyDefinition['value'] =
      widget === 'number' || widget === 'slider'
        ? 0
        : widget === 'color'
          ? '#8b75d9'
          : widget === 'checkbox'
            ? false
            : '';
    save([
      ...properties,
      {
        id: makeId(),
        name: name.trim(),
        tab: tabName.trim() || 'General',
        section: section.trim() || 'Custom',
        widget,
        value,
        min: 0,
        max: 1,
        step: 0.01,
      },
    ]);
    setTab(tabName.trim() || 'General');
    setName('');
    setBuilder(false);
  };

  const origin: Vec3 = object.origin ?? [0, 0, 0];
  const rotation: Vec3 = getObjectRotation(object);
  const scale: Vec3 = getObjectScale(object);

  const setRotationAxis = (axis: 0 | 1 | 2, deg: number) => {
    if (!Number.isFinite(deg)) return;
    const next: Vec3 = [rotation[0], rotation[1], rotation[2]];
    next[axis] = deg * DEG_TO_RAD;
    onUpdateObject(
      object.id,
      isEmpty ? { rotation: next, emptyRotation: next } : { rotation: next }
    );
  };

  const setScaleAxis = (axis: 0 | 1 | 2, val: number) => {
    if (!Number.isFinite(val)) return;
    const next: Vec3 = [scale[0], scale[1], scale[2]];
    next[axis] = Math.max(0.01, val);
    onUpdateObject(
      object.id,
      isEmpty ? { scale: next, emptyScale: next } : { scale: next }
    );
  };

  const typeLabel = isEmpty
    ? 'Empty'
    : isCurveSkin
      ? 'curveSkin'
      : isCurve
        ? 'Curve'
        : skinBinding
          ? 'Internal Skin'
          : 'Mesh';
  const typeBadgeClass = isEmpty
    ? 'border-cyan-400/30 bg-cyan-500/15 text-cyan-200'
    : isCurveSkin
      ? 'border-amber-400/35 bg-amber-500/15 text-amber-200'
      : isCurve
        ? 'border-sky-400/30 bg-sky-500/15 text-sky-200'
        : skinBinding
          ? 'border-amber-400/30 bg-amber-500/10 text-amber-200'
          : 'border-amber-400/30 bg-amber-500/15 text-amber-200';
  const TypeIcon = isEmpty ? Crosshair : isCurveSkin ? Waypoints : isCurve ? Spline : Box;

  const axisColors = ['text-rose-300', 'text-emerald-300', 'text-sky-300'] as const;

  const activeSkinSegIndex = useMemo(() => {
    if (!isCurveSkin || !object.curveSkinData) return -1;
    const segs = object.curveSkinData.segments;
    if (segs.length === 0) return -1;
    if (selectedCurveSkinSegmentId) {
      const idx = segs.findIndex((s) => s.id === selectedCurveSkinSegmentId);
      if (idx >= 0) return idx;
    }
    return 0;
  }, [isCurveSkin, object.curveSkinData, selectedCurveSkinSegmentId]);

  const activeSkinSeg =
    isCurveSkin && object.curveSkinData && activeSkinSegIndex >= 0
      ? object.curveSkinData.segments[activeSkinSegIndex]
      : undefined;

  const childSegIndex = useMemo(() => {
    if (!skinBinding || !skinParentForChild?.curveSkinData) return -1;
    return skinParentForChild.curveSkinData.segments.findIndex(
      (s) => s.id === skinBinding.segmentId
    );
  }, [skinBinding, skinParentForChild]);

  const childSegWorld = useMemo(() => {
    if (!skinBinding || !skinParentForChild) return null;
    return getCurveSkinSegmentWorldData(skinParentForChild, skinBinding.segmentId, 24);
  }, [skinBinding, skinParentForChild]);

  // Separate dedicated Line Properties Panel when a curveSkin line is selected
  if (
    isCurveSkin &&
    object.curveSkinData &&
    selectedCurveSkinSegmentId &&
    !showParentSkinProps &&
    object.curveSkinData.segments.some((s) => s.id === selectedCurveSkinSegmentId)
  ) {
    return (
      <CurveSkinLinePropertiesPanel
        skinObject={object}
        objects={objects}
        segmentId={selectedCurveSkinSegmentId}
        onSelectSegment={(objId, segId) => {
          setShowParentSkinProps(false);
          onSelectCurveSkinSegment?.(objId, segId);
        }}
        onBackToCurveSkin={() => setShowParentSkinProps(true)}
        onUpdateNodeRadius={onUpdateCurveSkinNodeRadius}
        onChangeLineMode={onChangeCurveSkinLineMode}
        onChangeBridgeLoopCuts={onChangeCurveSkinBridgeLoopCuts}
        onEditBoundMesh={onEditCurveSkinBoundMesh}
      />
    );
  }

  return (
    <div className="mx-auto w-full max-w-3xl space-y-2.5 pb-2">
      {/* Header */}
      <header className="flex items-center justify-between gap-2">
        <div className="min-w-0 flex items-center gap-2">
          <div className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border ${typeBadgeClass}`}>
            <TypeIcon className="h-4 w-4" />
          </div>
          <div className="min-w-0">
            <div className="truncate text-sm font-semibold text-slate-100">{object.name}</div>
            <div className="text-[10px] text-slate-400">
              {skinBinding ? 'Internal Skin Mesh · Ter-bind ke line' : 'Object Properties'}
            </div>
          </div>
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          <span className={`rounded-md border px-2 py-1 text-[10px] font-semibold ${typeBadgeClass}`}>
            {typeLabel}
          </span>
          <button
            type="button"
            onClick={() => onUpdateObject(object.id, { visible: !object.visible })}
            aria-label={object.visible ? 'Sembunyikan objek' : 'Tampilkan objek'}
            className={`flex h-8 w-8 items-center justify-center rounded-lg border transition-colors ${
              object.visible
                ? 'border-white/10 bg-[#252b36] text-slate-200'
                : 'border-amber-400/40 bg-amber-500/15 text-amber-200'
            }`}
          >
            {object.visible ? <Eye className="h-4 w-4" /> : <EyeOff className="h-4 w-4" />}
          </button>
        </div>
      </header>

      {/* Internal curveSkin Child Properties (Bend to Curve & Bone Binding Info) */}
      {skinBinding && (
        <section className="space-y-2.5 rounded-xl border border-amber-400/30 bg-amber-500/[0.06] p-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-amber-200">
              <Lock className="h-3.5 w-3.5 shrink-0" />
              <span>curveSkin · Internal Skin</span>
            </div>
            {skinParentForChild && onFocusCurveSkinSegment && (
              <button
                type="button"
                onClick={() => onFocusCurveSkinSegment(skinParentForChild.id, skinBinding.segmentId)}
                className="min-h-[30px] rounded-lg border border-amber-400/40 bg-amber-500/15 px-2.5 text-[11px] font-semibold text-amber-100 active:scale-[0.98]"
              >
                Pilih Line Induk
              </button>
            )}
          </div>

          <div className="grid grid-cols-3 gap-1.5">
            <div className="rounded-lg border border-white/5 bg-[#171c25] px-2 py-1.5">
              <div className="text-[10px] text-slate-400">Induk</div>
              <div className="truncate text-[11px] font-semibold text-slate-100">
                {skinParentForChild?.name ?? 'curveSkin'}
              </div>
            </div>
            <div className="rounded-lg border border-white/5 bg-[#171c25] px-2 py-1.5">
              <div className="text-[10px] text-slate-400">Line</div>
              <div className="text-[11px] font-semibold text-amber-200">
                {childSegIndex >= 0 ? `Line ${childSegIndex + 1}` : '-'}
              </div>
            </div>
            <div className="rounded-lg border border-white/5 bg-[#171c25] px-2 py-1.5">
              <div className="text-[10px] text-slate-400">Panjang / R</div>
              <div className="truncate font-mono text-[10px] font-semibold text-slate-100">
                {childSegWorld
                  ? `${childSegWorld.length.toFixed(2)} · ${childSegWorld.radiusA.toFixed(2)}→${childSegWorld.radiusB.toFixed(2)}`
                  : '-'}
              </div>
            </div>
          </div>

          <label className="flex min-h-[44px] cursor-pointer items-start gap-2.5 rounded-xl border border-white/10 bg-[#171c25] px-3 py-2.5 transition-colors active:bg-[#1e2430]">
            <input
              type="checkbox"
              checked={Boolean(skinBinding.bendToCurve)}
              onChange={(e) => onToggleCurveSkinBendToCurve?.(object.id, e.target.checked)}
              className="mt-0.5 h-4 w-4 shrink-0 accent-amber-400"
            />
            <div className="min-w-0 flex-1">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-slate-100">Bend to Curve</span>
                <span
                  className={`rounded px-1.5 py-0.5 text-[9px] font-bold uppercase ${
                    skinBinding.bendToCurve
                      ? 'bg-amber-400 text-slate-950'
                      : 'bg-white/10 text-slate-400'
                  }`}
                >
                  {skinBinding.bendToCurve ? 'ON' : 'OFF'}
                </span>
              </div>
              <p className="mt-0.5 text-[10px] leading-snug text-slate-400">
                Aktifkan bersama modifier Subdivide agar mesh melengkung mulus mengikuti kurva Bezier line induknya.
              </p>
            </div>
          </label>

          <p className="text-[10px] leading-snug text-amber-200/80">
            Transform dikunci otomatis — posisi, rotasi, dan skala selalu mengikuti line induk seperti tulang.
          </p>
        </section>
      )}

      {/* curveSkin Object Overview & Line Launcher (Line has its own separated Properties Panel) */}
      {isCurveSkin &&
        object.curveSkinData &&
        (() => {
          const sd = object.curveSkinData!;
          const junctionCount = sd.nodes.filter(
            (n) => getCurveSkinNodeDegree(sd, n.id) >= 3
          ).length;
          return (
            <section className="space-y-2.5 rounded-xl border border-amber-400/25 bg-[#202530] p-3">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-amber-200">
                  <Waypoints className="h-3.5 w-3.5" />
                  <span>Objek curveSkin</span>
                </div>
                <span className="font-mono text-[10px] text-slate-400">
                  {sd.nodes.length}T · {sd.segments.length}G · {junctionCount}C
                </span>
              </div>

              {sd.segments.length === 0 ? (
                <div className="rounded-lg border border-white/5 bg-[#171c25] px-3 py-2.5 text-[11px] text-slate-400">
                  Belum ada garis. Gunakan tool Draw untuk menggambar stick curveSkin.
                </div>
              ) : (
                <div className="space-y-1.5">
                  <div className="text-[10px] text-slate-400">
                    Ketuk line untuk membuka panel properti line (mode Mesh / Bridge &amp; loop cut).
                  </div>
                  <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-3">
                    {sd.segments.map((seg, idx) => {
                      const isBridge = seg.lineMode === 'bridge';
                      const boundObj =
                        objects.find(
                          (o) =>
                            o.curveSkinBinding?.curveSkinId === object.id &&
                            o.curveSkinBinding.segmentId === seg.id
                        ) ??
                        (seg.attachedObjectId
                          ? objects.find((o) => o.id === seg.attachedObjectId)
                          : undefined);
                      const statusLabel = isBridge
                        ? boundObj
                          ? `Bridge · ${seg.bridgeLoopCuts ?? 2} cut`
                          : 'Bridge (butuh 2)'
                        : boundObj
                          ? boundObj.name
                          : 'Kosong';
                      const dotCls = isBridge
                        ? boundObj
                          ? 'bg-cyan-400'
                          : 'bg-cyan-400/40'
                        : boundObj
                          ? 'bg-emerald-400'
                          : 'bg-slate-600';
                      return (
                        <button
                          key={seg.id}
                          type="button"
                          onClick={() => {
                            setShowParentSkinProps(false);
                            onSelectCurveSkinSegment?.(object.id, seg.id);
                          }}
                          className={`min-h-[42px] rounded-lg border px-2.5 py-1.5 text-left transition-colors active:scale-[0.98] ${
                            activeSkinSeg?.id === seg.id && selectedCurveSkinSegmentId
                              ? isBridge
                                ? 'border-cyan-400/50 bg-cyan-500/10'
                                : 'border-amber-400/50 bg-amber-500/10'
                              : 'border-white/10 bg-[#171c25]'
                          }`}
                        >
                          <div className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-100">
                            <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${dotCls}`} />
                            <span>Line {idx + 1}</span>
                          </div>
                          <div className="truncate pl-3 text-[10px] text-slate-400">
                            {statusLabel}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </section>
          );
        })()}

      {/* Transform Section (hidden/locked for curveSkin internal skin children) */}
      {!skinBinding && (
      <section className="space-y-2.5 rounded-xl border border-white/10 bg-[#202530] p-3">
        <div className="flex items-center justify-between gap-2">
          <div className="text-xs font-semibold text-slate-100">Transform</div>
          <button
            type="button"
            onClick={() =>
              onUpdateObject(
                object.id,
                isEmpty
                  ? {
                      origin: [0, 0, 0],
                      rotation: [0, 0, 0],
                      scale: [1, 1, 1],
                      emptyRotation: [0, 0, 0],
                      emptyScale: [1, 1, 1],
                    }
                  : { origin: [0, 0, 0], rotation: [0, 0, 0], scale: [1, 1, 1] }
              )
            }
            className="flex min-h-[26px] items-center gap-1 rounded-md border border-white/10 bg-[#171c25] px-2 text-[10px] font-medium text-slate-300"
          >
            <RotateCcw className="h-3 w-3" />
            Reset All
          </button>
        </div>

        {/* Location */}
        <div className="space-y-1">
          <div className="flex items-center justify-between">
            <span className="text-[10px] uppercase tracking-wider text-slate-400">Location</span>
            <button
              type="button"
              onClick={() => onUpdateObject(object.id, { origin: [0, 0, 0] })}
              className="text-[10px] text-slate-500 hover:text-slate-300"
            >
              Reset
            </button>
          </div>
          <div className="grid grid-cols-3 gap-1.5">
            {(['X', 'Y', 'Z'] as const).map((axis, i) => (
              <label key={axis} className="min-w-0 flex items-center gap-1 rounded-lg border border-white/10 bg-[#11151d] px-2 min-h-9 focus-within:border-sky-400/60">
                <span className={`text-[10px] font-bold shrink-0 ${axisColors[i]}`}>{axis}</span>
                <input
                  className="w-full min-w-0 bg-transparent text-xs font-mono text-slate-100 outline-none"
                  type="number"
                  step="0.05"
                  value={roundNum(origin[i] ?? 0, 3)}
                  onChange={(e) => {
                    const val = parseFloat(e.target.value);
                    if (!Number.isFinite(val)) return;
                    const next: Vec3 = [origin[0], origin[1], origin[2]];
                    next[i] = val;
                    onUpdateObject(object.id, { origin: next });
                  }}
                />
              </label>
            ))}
          </div>
        </div>

        {/* Rotation */}
        <div className="space-y-1">
          <div className="flex items-center justify-between">
            <span className="text-[10px] uppercase tracking-wider text-slate-400">Rotation (°)</span>
            <button
              type="button"
              onClick={() =>
                onUpdateObject(
                  object.id,
                  isEmpty
                    ? { rotation: [0, 0, 0], emptyRotation: [0, 0, 0] }
                    : { rotation: [0, 0, 0] }
                )
              }
              className="text-[10px] text-slate-500 hover:text-slate-300"
            >
              Reset
            </button>
          </div>
          <div className="grid grid-cols-3 gap-1.5">
            {(['X', 'Y', 'Z'] as const).map((axis, i) => (
              <label key={axis} className="min-w-0 flex items-center gap-1 rounded-lg border border-white/10 bg-[#11151d] px-2 min-h-9 focus-within:border-sky-400/60">
                <span className={`text-[10px] font-bold shrink-0 ${axisColors[i]}`}>{axis}</span>
                <input
                  className="w-full min-w-0 bg-transparent text-xs font-mono text-slate-100 outline-none"
                  type="number"
                  step="1"
                  value={roundNum((rotation[i] ?? 0) * RAD_TO_DEG, 1)}
                  onChange={(e) => setRotationAxis(i as 0 | 1 | 2, parseFloat(e.target.value))}
                />
              </label>
            ))}
          </div>
        </div>

        {/* Scale */}
        <div className="space-y-1">
          <div className="flex items-center justify-between">
            <span className="text-[10px] uppercase tracking-wider text-slate-400">Scale</span>
            <button
              type="button"
              onClick={() =>
                onUpdateObject(
                  object.id,
                  isEmpty
                    ? { scale: [1, 1, 1], emptyScale: [1, 1, 1] }
                    : { scale: [1, 1, 1] }
                )
              }
              className="text-[10px] text-slate-500 hover:text-slate-300"
            >
              Reset
            </button>
          </div>
          <div className="grid grid-cols-3 gap-1.5">
            {(['X', 'Y', 'Z'] as const).map((axis, i) => (
              <label key={axis} className="min-w-0 flex items-center gap-1 rounded-lg border border-white/10 bg-[#11151d] px-2 min-h-9 focus-within:border-sky-400/60">
                <span className={`text-[10px] font-bold shrink-0 ${axisColors[i]}`}>{axis}</span>
                <input
                  className="w-full min-w-0 bg-transparent text-xs font-mono text-slate-100 outline-none"
                  type="number"
                  step="0.05"
                  min="0.01"
                  value={roundNum(scale[i] ?? 1, 3)}
                  onChange={(e) => setScaleAxis(i as 0 | 1 | 2, parseFloat(e.target.value))}
                />
              </label>
            ))}
          </div>
        </div>
      </section>
      )}

      {/* Object Identity & Info */}
      <section className="space-y-2.5 rounded-xl border border-white/10 bg-[#202530] p-3">
        <div className="text-xs font-semibold text-slate-100">Informasi Objek</div>
        <label className="block space-y-1">
          <span className="text-[10px] text-slate-400">Nama</span>
          <input
            className={input}
            value={object.name}
            onChange={(e) => onUpdateObject(object.id, { name: e.target.value })}
          />
        </label>

        {!isEmpty && !isCurve && !isCurveSkin && (
          <div className="grid grid-cols-3 gap-1.5">
            <div className="rounded-lg border border-white/5 bg-[#171c25] px-2 py-1.5 text-center">
              <div className="text-[10px] text-slate-400">Vertices</div>
              <div className="font-mono text-xs font-semibold text-slate-100">
                {object.mesh.vertices.length}
              </div>
            </div>
            <div className="rounded-lg border border-white/5 bg-[#171c25] px-2 py-1.5 text-center">
              <div className="text-[10px] text-slate-400">Faces</div>
              <div className="font-mono text-xs font-semibold text-slate-100">
                {object.mesh.faces.length}
              </div>
            </div>
            <div className="rounded-lg border border-white/5 bg-[#171c25] px-2 py-1.5 text-center">
              <div className="text-[10px] text-slate-400">Dimensi</div>
              <div className="truncate font-mono text-[11px] font-semibold text-slate-100">
                {meshBounds
                  ? `${roundNum(meshBounds.size[0] * scale[0], 1)}×${roundNum(
                      meshBounds.size[1] * scale[1],
                      1
                    )}×${roundNum(meshBounds.size[2] * scale[2], 1)}`
                  : '0×0×0'}
              </div>
            </div>
          </div>
        )}

        {isCurve && object.curveData && (
          <div className="grid grid-cols-3 gap-1.5">
            <div className="rounded-lg border border-white/5 bg-[#171c25] px-2 py-1.5 text-center">
              <div className="text-[10px] text-slate-400">Titik</div>
              <div className="font-mono text-xs font-semibold text-sky-200">
                {object.curveData.points.length}
              </div>
            </div>
            <div className="rounded-lg border border-white/5 bg-[#171c25] px-2 py-1.5 text-center">
              <div className="text-[10px] text-slate-400">Panjang</div>
              <div className="font-mono text-xs font-semibold text-slate-100">
                {curveLength.toFixed(2)}
              </div>
            </div>
            <div className="rounded-lg border border-white/5 bg-[#171c25] px-2 py-1.5 text-center">
              <div className="text-[10px] text-slate-400">Spline</div>
              <div className="text-xs font-semibold capitalize text-slate-100">
                {object.curveData.type === 'catmull' ? 'Smooth' : object.curveData.type}
              </div>
            </div>
          </div>
        )}

        {isEmpty && (
          <div className="space-y-2.5 pt-1">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <span className="text-[11px] font-medium text-slate-300">Tampilan Empty</span>
              <div className="flex items-center gap-1">
                {(['axes', 'diamond', 'sphere'] as const).map((mode) => (
                  <button
                    key={mode}
                    type="button"
                    onClick={() => onUpdateObject(object.id, { emptyDisplay: mode })}
                    className={`min-h-[30px] px-2.5 rounded-lg border text-[11px] font-medium capitalize ${
                      (object.emptyDisplay ?? 'axes') === mode
                        ? 'bg-cyan-500/20 border-cyan-400 text-cyan-100'
                        : 'bg-[#171c25] border-white/10 text-slate-300'
                    }`}
                  >
                    {mode}
                  </button>
                ))}
              </div>
            </div>
            {object.ikLink && (
              <div className="rounded-lg bg-cyan-500/10 border border-cyan-400/25 px-2.5 py-1.5 text-[11px] text-cyan-100">
                Mengontrol {object.ikLink.role === 'target' ? 'IK Target' : 'IK Pole'} pada{' '}
                <strong className="font-semibold">
                  {armatures.find((a) => a.id === object.ikLink?.armatureId)?.name ?? 'Armature'}
                </strong>
              </div>
            )}
            <AnimatableSlider
              id="ui:empty.size"
              label="Ukuran Empty"
              min={0.05}
              max={1.2}
              step={0.02}
              value={object.emptySize ?? 0.35}
              onChangeLive={(v) => onUpdateObject(object.id, { emptySize: v })}
              formatValue={(v) => `${v.toFixed(2)}`}
              labelWidthClass="w-24"
              valueWidthClass="w-11"
            />
          </div>
        )}
      </section>

      {/* Curve Inspector Section (Curve Objects Only) */}
      {isCurve &&
        object.curveData &&
        (() => {
          const cd = object.curveData!;
          const cg = cd.geometry;
          const updateCd = (next: CurveData) => onUpdateCurveData?.(next);
          const updateCdLive = (next: CurveData) => onUpdateCurveDataLive?.(next);
          return (
            <section className="space-y-2.5 rounded-xl border border-sky-400/20 bg-[#202530] p-3">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-sky-200">
                  <Spline className="h-3.5 w-3.5" />
                  <span>Curve Properties</span>
                </div>
                <div className="flex items-center gap-1.5">
                  {onToggleCurveEditMode && (
                    <button
                      type="button"
                      onClick={() => onToggleCurveEditMode(!curveEditMode)}
                      className={`min-h-[30px] px-2.5 rounded-lg border text-[11px] font-semibold ${
                        curveEditMode
                          ? 'bg-amber-400 text-slate-950 border-amber-200'
                          : 'bg-[#171c25] border-white/10 text-slate-200'
                      }`}
                    >
                      {curveEditMode ? 'Edit: ON' : 'Edit Titik'}
                    </button>
                  )}
                  {onStartDrawCurve && (
                    <button
                      type="button"
                      onClick={onStartDrawCurve}
                      className="min-h-[30px] px-2.5 rounded-lg border border-sky-400/35 bg-sky-500/15 text-[11px] font-semibold text-sky-200"
                    >
                      Draw
                    </button>
                  )}
                  {onConvertCurveToMesh && (
                    <button
                      type="button"
                      onClick={onConvertCurveToMesh}
                      disabled={object.mesh.vertices.length === 0}
                      className="min-h-[30px] px-2.5 rounded-lg border border-emerald-400/40 bg-emerald-500/15 disabled:opacity-40 text-[11px] font-semibold text-emerald-200"
                    >
                      Convert Mesh
                    </button>
                  )}
                </div>
              </div>

              {/* Spline Type + Loop */}
              <div className="grid grid-cols-4 gap-1">
                {(['catmull', 'bezier', 'poly'] as CurveType[]).map((t) => (
                  <button
                    key={t}
                    type="button"
                    onClick={() => updateCd({ ...cd, type: t })}
                    className={`h-8 rounded-lg border text-[10px] font-semibold capitalize ${
                      cd.type === t
                        ? 'bg-sky-500/25 border-sky-400 text-sky-100'
                        : 'bg-[#171c25] border-white/10 text-slate-300'
                    }`}
                  >
                    {t === 'catmull' ? 'Smooth' : t}
                  </button>
                ))}
                <button
                  type="button"
                  onClick={() => updateCd({ ...cd, cyclic: !cd.cyclic })}
                  className={`h-8 rounded-lg border text-[10px] font-semibold ${
                    cd.cyclic
                      ? 'bg-violet-500/25 border-violet-400 text-violet-100'
                      : 'bg-[#171c25] border-white/10 text-slate-300'
                  }`}
                >
                  Loop
                </button>
              </div>

              {/* Point Quick Actions */}
              <div className="grid grid-cols-3 gap-1">
                <button
                  type="button"
                  onClick={() => {
                    const last = cd.points[cd.points.length - 1];
                    const prev = cd.points[cd.points.length - 2];
                    const dx = last && prev ? last.pos[0] - prev.pos[0] : 0.5;
                    const dy = last && prev ? last.pos[1] - prev.pos[1] : 0;
                    const dz = last && prev ? last.pos[2] - prev.pos[2] : 0;
                    const len = Math.hypot(dx, dy, dz) || 1;
                    const nextPos: Vec3 = last
                      ? [
                          last.pos[0] + (dx / len) * 0.45,
                          last.pos[1] + (dy / len) * 0.45,
                          last.pos[2] + (dz / len) * 0.45,
                        ]
                      : [0, 0, 0];
                    updateCd({
                      ...cd,
                      points: [
                        ...cd.points,
                        { id: makeCurvePointId(), pos: nextPos, radius: 1, tilt: 0 },
                      ],
                    });
                  }}
                  className="h-8 rounded-lg border border-white/10 bg-[#171c25] text-[10px] font-semibold text-slate-200"
                >
                  + Titik
                </button>
                <button
                  type="button"
                  disabled={cd.points.length <= 2}
                  onClick={() => updateCd({ ...cd, points: cd.points.slice(0, -1) })}
                  className="h-8 rounded-lg border border-white/10 bg-[#171c25] disabled:opacity-40 text-[10px] font-semibold text-slate-200"
                >
                  Hapus Akhir
                </button>
                <button
                  type="button"
                  onClick={() => updateCd({ ...cd, points: [...cd.points].reverse() })}
                  className="h-8 rounded-lg border border-white/10 bg-[#171c25] text-[10px] font-semibold text-slate-200"
                >
                  Balik Arah
                </button>
              </div>

              {/* Geometry Section */}
              <div className="rounded-xl bg-[#171c25] border border-white/10 p-2.5 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-slate-100">Geometri Curve</span>
                  <button
                    type="button"
                    onClick={() =>
                      updateCd({ ...cd, geometry: { ...cg, enabled: !cg.enabled } })
                    }
                    className={`h-7 px-3 rounded-lg text-[10px] font-bold ${
                      cg.enabled
                        ? 'bg-sky-400 text-slate-950'
                        : 'bg-[#202530] text-slate-300 border border-white/10'
                    }`}
                  >
                    {cg.enabled ? 'ON' : 'OFF'}
                  </button>
                </div>
                {cg.enabled && (
                  <div className="space-y-2">
                    <div className="grid grid-cols-5 gap-1">
                      {(['round', 'plane', 'ribbon', 'flat', 'square'] as CurveProfileType[]).map(
                        (prof) => (
                          <button
                            key={prof}
                            type="button"
                            onClick={() =>
                              updateCd({ ...cd, geometry: { ...cg, profile: prof } })
                            }
                            className={`h-7 rounded-lg border text-[10px] font-semibold capitalize ${
                              cg.profile === prof
                                ? 'bg-sky-500/25 border-sky-400 text-sky-100'
                                : 'bg-[#202530] border-white/10 text-slate-300'
                            }`}
                          >
                            {prof === 'square' ? 'Box' : prof}
                          </button>
                        )
                      )}
                    </div>
                    <label className={`flex items-center gap-2 text-[11px] ${cg.profile === 'plane' ? 'text-slate-500 opacity-55' : 'text-slate-300'}`}>
                      <span className="w-16 shrink-0">Tebal</span>
                      <input
                        type="range"
                        min={0.005}
                        max={0.45}
                        step={0.005}
                        disabled={cg.profile === 'plane'}
                        value={cg.profile === 'plane' ? 0 : cg.depth}
                        onChange={(e) =>
                          updateCdLive({
                            ...cd,
                            geometry: { ...cg, depth: Number(e.target.value) },
                          })
                        }
                        onPointerUp={(e) =>
                          updateCd({
                            ...cd,
                            geometry: {
                              ...cg,
                              depth: Number((e.target as HTMLInputElement).value),
                            },
                          })
                        }
                        onTouchEnd={(e) =>
                          updateCd({
                            ...cd,
                            geometry: {
                              ...cg,
                              depth: Number((e.target as HTMLInputElement).value),
                            },
                          })
                        }
                        className="touch-slider flex-1 disabled:cursor-not-allowed"
                      />
                      <span className="w-10 text-right font-mono text-[10px]">
                        {cg.profile === 'plane' ? '0.00' : cg.depth.toFixed(2)}
                      </span>
                    </label>
                    {cg.profile !== 'round' && (
                      <label className="flex items-center gap-2 text-[11px] text-slate-300">
                        <span className="w-16 shrink-0">Lebar</span>
                        <input
                          type="range"
                          min={0}
                          max={0.5}
                          step={0.01}
                          value={cg.extrude}
                          onChange={(e) =>
                            updateCdLive({
                              ...cd,
                              geometry: { ...cg, extrude: Number(e.target.value) },
                            })
                          }
                          onPointerUp={(e) =>
                            updateCd({
                              ...cd,
                              geometry: {
                                ...cg,
                                extrude: Number((e.target as HTMLInputElement).value),
                              },
                            })
                          }
                          onTouchEnd={(e) =>
                            updateCd({
                              ...cd,
                              geometry: {
                                ...cg,
                                extrude: Number((e.target as HTMLInputElement).value),
                              },
                            })
                          }
                          className="touch-slider flex-1"
                        />
                        <span className="w-10 text-right font-mono text-[10px]">
                          {cg.extrude.toFixed(2)}
                        </span>
                      </label>
                    )}
                    {cg.profile === 'round' && (
                      <label className="flex items-center gap-2 text-[11px] text-slate-300">
                        <span className="w-16 shrink-0">Sides</span>
                        <input
                          type="range"
                          min={3}
                          max={20}
                          step={1}
                          value={cg.bevelResolution}
                          onChange={(e) =>
                            updateCdLive({
                              ...cd,
                              geometry: {
                                ...cg,
                                bevelResolution: Number(e.target.value),
                              },
                            })
                          }
                          onPointerUp={(e) =>
                            updateCd({
                              ...cd,
                              geometry: {
                                ...cg,
                                bevelResolution: Number(
                                  (e.target as HTMLInputElement).value
                                ),
                              },
                            })
                          }
                          onTouchEnd={(e) =>
                            updateCd({
                              ...cd,
                              geometry: {
                                ...cg,
                                bevelResolution: Number(
                                  (e.target as HTMLInputElement).value
                                ),
                              },
                            })
                          }
                          className="touch-slider flex-1"
                        />
                        <span className="w-10 text-right font-mono text-[10px]">
                          {cg.bevelResolution}
                        </span>
                      </label>
                    )}
                    <div className="grid grid-cols-2 gap-2">
                      <label className="space-y-0.5 text-[10px] text-slate-300">
                        <span className="flex justify-between">
                          <span>Taper Awal</span>
                          <span className="font-mono">
                            {Math.round(cg.taperStart * 100)}%
                          </span>
                        </span>
                        <input
                          type="range"
                          min={0.05}
                          max={1}
                          step={0.05}
                          value={cg.taperStart}
                          onChange={(e) =>
                            updateCdLive({
                              ...cd,
                              geometry: { ...cg, taperStart: Number(e.target.value) },
                            })
                          }
                          onPointerUp={(e) =>
                            updateCd({
                              ...cd,
                              geometry: {
                                ...cg,
                                taperStart: Number((e.target as HTMLInputElement).value),
                              },
                            })
                          }
                          onTouchEnd={(e) =>
                            updateCd({
                              ...cd,
                              geometry: {
                                ...cg,
                                taperStart: Number((e.target as HTMLInputElement).value),
                              },
                            })
                          }
                          className="touch-slider w-full"
                        />
                      </label>
                      <label className="space-y-0.5 text-[10px] text-slate-300">
                        <span className="flex justify-between">
                          <span>Taper Akhir</span>
                          <span className="font-mono">
                            {Math.round(cg.taperEnd * 100)}%
                          </span>
                        </span>
                        <input
                          type="range"
                          min={0.05}
                          max={1}
                          step={0.05}
                          value={cg.taperEnd}
                          onChange={(e) =>
                            updateCdLive({
                              ...cd,
                              geometry: { ...cg, taperEnd: Number(e.target.value) },
                            })
                          }
                          onPointerUp={(e) =>
                            updateCd({
                              ...cd,
                              geometry: {
                                ...cg,
                                taperEnd: Number((e.target as HTMLInputElement).value),
                              },
                            })
                          }
                          onTouchEnd={(e) =>
                            updateCd({
                              ...cd,
                              geometry: {
                                ...cg,
                                taperEnd: Number((e.target as HTMLInputElement).value),
                              },
                            })
                          }
                          className="touch-slider w-full"
                        />
                      </label>
                    </div>
                    <div className="flex items-center justify-between gap-2 pt-0.5">
                      <label className="flex items-center gap-2 text-[11px] text-slate-300 flex-1">
                        <span className="shrink-0">Res</span>
                        <input
                          type="range"
                          min={2}
                          max={28}
                          step={1}
                          value={cd.resolution}
                          onChange={(e) =>
                            updateCdLive({ ...cd, resolution: Number(e.target.value) })
                          }
                          onPointerUp={(e) =>
                            updateCd({
                              ...cd,
                              resolution: Number((e.target as HTMLInputElement).value),
                            })
                          }
                          onTouchEnd={(e) =>
                            updateCd({
                              ...cd,
                              resolution: Number((e.target as HTMLInputElement).value),
                            })
                          }
                          className="touch-slider flex-1"
                        />
                        <span className="w-6 text-right font-mono text-[10px]">
                          {cd.resolution}
                        </span>
                      </label>
                      {cg.profile !== 'plane' && (
                        <button
                          type="button"
                          onClick={() =>
                            updateCd({ ...cd, geometry: { ...cg, fillCaps: !cg.fillCaps } })
                          }
                          className={`h-7 px-2.5 rounded-lg border text-[10px] font-semibold shrink-0 ${
                            cg.fillCaps
                              ? 'bg-emerald-500/20 border-emerald-400 text-emerald-200'
                              : 'bg-[#202530] border-white/10 text-slate-400'
                          }`}
                        >
                          Fill Caps
                        </button>
                      )}
                    </div>
                  </div>
                )}
              </div>
            </section>
          );
        })()}

      {/* Appearance & Shading (Mesh & Curve) */}
      {!isEmpty && !isCurveSkin && (
        <section className="space-y-2.5 rounded-xl border border-white/10 bg-[#202530] p-3">
          <div className="flex items-center justify-between gap-2">
            <div className="text-xs font-semibold text-slate-100">Tampilan &amp; Shading</div>
            <button
              type="button"
              onClick={() =>
                onUpdateObject(object.id, { smoothShading: !object.smoothShading })
              }
              className={`min-h-[30px] px-2.5 rounded-lg border text-[11px] font-semibold ${
                object.smoothShading
                  ? 'border-sky-400/40 bg-sky-500/15 text-sky-200'
                  : 'border-white/10 bg-[#171c25] text-slate-300'
              }`}
            >
              Shading: {object.smoothShading ? 'Smooth' : 'Flat'}
            </button>
          </div>

          <div className="flex items-center justify-between gap-2 flex-wrap">
            <div className="flex items-center gap-1.5 flex-wrap">
              {COLOR_SWATCHES.map((hex) => (
                <button
                  key={hex}
                  type="button"
                  onClick={() => onUpdateObject(object.id, { color: hex })}
                  aria-label={`Warna ${hex}`}
                  className={`h-7 w-7 rounded-lg border transition-transform ${
                    object.color === hex ? 'border-white scale-110' : 'border-white/20'
                  }`}
                  style={{ backgroundColor: hex }}
                />
              ))}
            </div>
            <label className="flex items-center gap-1.5 rounded-lg border border-white/10 bg-[#171c25] px-2 py-1">
              <input
                type="color"
                value={object.color}
                onChange={(e) => onUpdateObject(object.id, { color: e.target.value })}
                className="h-5 w-6 cursor-pointer rounded border-0 bg-transparent p-0"
                aria-label="Pilih warna kustom"
              />
              <span className="font-mono text-[10px] uppercase text-slate-300">
                {object.color}
              </span>
            </label>
          </div>

          <div className="space-y-1.5 pt-1">
            <label className="flex items-center gap-2 text-[11px] text-slate-300">
              <span className="w-16 shrink-0">Roughness</span>
              <input
                type="range"
                min={0}
                max={1}
                step={0.01}
                value={object.roughness}
                onChange={(e) =>
                  onUpdateObject(object.id, { roughness: Number(e.target.value) })
                }
                className="touch-slider flex-1"
              />
              <span className="w-9 text-right font-mono text-[10px]">
                {object.roughness.toFixed(2)}
              </span>
            </label>
            <label className="flex items-center gap-2 text-[11px] text-slate-300">
              <span className="w-16 shrink-0">Metalness</span>
              <input
                type="range"
                min={0}
                max={1}
                step={0.01}
                value={object.metalness}
                onChange={(e) =>
                  onUpdateObject(object.id, { metalness: Number(e.target.value) })
                }
                className="touch-slider flex-1"
              />
              <span className="w-9 text-right font-mono text-[10px]">
                {object.metalness.toFixed(2)}
              </span>
            </label>
            <label className="flex items-center gap-2 text-[11px] text-slate-300">
              <span className="w-16 shrink-0">Opacity</span>
              <input
                type="range"
                min={0}
                max={1}
                step={0.01}
                value={object.opacity ?? 1}
                onChange={(e) =>
                  onUpdateObject(object.id, { opacity: Number(e.target.value) })
                }
                className="touch-slider flex-1"
              />
              <span className="w-9 text-right font-mono text-[10px]">
                {(object.opacity ?? 1).toFixed(2)}
              </span>
            </label>
          </div>
        </section>
      )}

      {/* Custom Properties Section */}
      <section className="space-y-3 rounded-xl border border-white/10 bg-[#202530] p-3">
        <div className="flex items-center justify-between gap-2">
          <div>
            <div className="text-xs font-semibold">Custom Properties</div>
            <div className="text-[10px] text-slate-500">Tersimpan pada objek ini</div>
          </div>
          <button type="button" className={action} onClick={() => setBuilder((v) => !v)}>
            <Plus className="mr-1 inline h-3.5 w-3.5" />
            Add
          </button>
        </div>
        <Tabs
          ariaLabel="Object Custom Property Tabs"
          value={tab}
          onChange={setTab}
          accent="sky"
          surfaceClassName="bg-[#171c25]"
          panelClassName="p-2.5 space-y-3"
          items={tabs.map((t) => ({ id: t, label: t }))}
        >
          {builder && (
            <div className="space-y-2 rounded-lg border border-sky-400/20 bg-sky-400/5 p-3">
              <div className="text-xs font-semibold text-sky-200">Create property</div>
              <input
                className={input}
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Property name"
              />
              <div className="grid grid-cols-2 gap-2">
                <input
                  className={input}
                  value={tabName}
                  onChange={(e) => setTabName(e.target.value)}
                  placeholder="Tab"
                />
                <input
                  className={input}
                  value={section}
                  onChange={(e) => setSection(e.target.value)}
                  placeholder="Section"
                />
              </div>
              <select
                className={input}
                value={widget}
                onChange={(e) => setWidget(e.target.value as CustomPropertyWidget)}
              >
                <option value="number">Number</option>
                <option value="slider">Slider</option>
                <option value="color">Color picker</option>
                <option value="text">Textbox</option>
                <option value="checkbox">Checkbox</option>
              </select>
              <div className="flex gap-2">
                <button
                  type="button"
                  className={action + ' flex-1'}
                  onClick={() => setBuilder(false)}
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={!name.trim()}
                  className="min-h-9 flex-1 rounded-lg bg-sky-500 text-xs font-bold text-slate-950 disabled:opacity-40"
                  onClick={create}
                >
                  Create
                </button>
              </div>
            </div>
          )}
          {sections.map((s) => (
            <div key={s} className="space-y-2">
              <div className="border-b border-white/5 pb-1 text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                {s}
              </div>
              {visible
                .filter((p) => (p.section || 'Custom') === s)
                .map((p) => {
                  const driven = Boolean(p.driver?.enabled);
                  const result = evaluation.values.get(p.id);
                  const error = evaluation.errors.get(p.id);
                  const animatedValue =
                    animation?.sampledValues[customAnimationId(object.id, p.id)];
                  const baseValue = animatedValue !== undefined ? animatedValue : p.value;
                  const value = driven && result !== undefined ? result : baseValue;
                  return (
                    <div
                      key={p.id}
                      className="space-y-2 rounded-lg border border-white/5 bg-[#171c25] p-2.5"
                    >
                      <div className="flex items-center gap-2">
                        <span className="min-w-0 flex-1 truncate text-xs font-medium">
                          {p.name}
                        </span>
                        <button
                          type="button"
                          className={
                            'flex h-9 w-9 items-center justify-center rounded-lg ' +
                            (driven
                              ? 'bg-violet-500/20 text-violet-200'
                              : 'bg-white/5 text-slate-400')
                          }
                          onClick={() => setDriverId(driverId === p.id ? null : p.id)}
                          aria-label="Driver settings"
                        >
                          <Link2 className="h-4 w-4" />
                        </button>
                        {typeof p.value === 'number' && !driven && animation && (
                          <button
                            type="button"
                            className={
                              'min-h-9 rounded-lg px-2 text-[10px] font-semibold ' +
                              (animation.animation.tracks.some(
                                (track) =>
                                  track.kind === 'property' &&
                                  track.targetId === customAnimationId(object.id, p.id) &&
                                  track.keyframes.length > 0
                              )
                                ? 'bg-cyan-500/20 text-cyan-200'
                                : 'bg-white/5 text-slate-300')
                            }
                            onClick={() =>
                              animation.toggleKeyframe(
                                customAnimationId(object.id, p.id),
                                `${object.name} · ${p.name}`,
                                typeof value === 'number' ? value : (p.value as number),
                                'number'
                              )
                            }
                            aria-label="Toggle property keyframe"
                          >
                            ◇ Key
                          </button>
                        )}
                        <button
                          type="button"
                          className="flex h-9 w-9 items-center justify-center rounded-lg bg-red-500/10 text-red-300"
                          onClick={() => save(properties.filter((item) => item.id !== p.id))}
                          aria-label="Delete property"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                      {p.widget === 'slider' && typeof value === 'number' && (
                        <div className="flex items-center gap-2">
                          <input
                            className="min-w-0 flex-1 accent-sky-500"
                            type="range"
                            min={p.min ?? 0}
                            max={p.max ?? 1}
                            step={p.step ?? 0.01}
                            value={Math.max(p.min ?? 0, Math.min(p.max ?? 1, value))}
                            disabled={driven}
                            onChange={(e) => update(p.id, { value: Number(e.target.value) })}
                          />
                          <span className="w-12 text-right font-mono text-xs">
                            {value.toFixed(2)}
                          </span>
                        </div>
                      )}
                      {p.widget === 'number' && typeof value === 'number' && (
                        <input
                          className={input}
                          type="number"
                          value={value}
                          disabled={driven}
                          onChange={(e) => update(p.id, { value: Number(e.target.value) })}
                        />
                      )}
                      {p.widget === 'color' && typeof value === 'string' && (
                        <input
                          className="h-11 w-full rounded-lg border border-white/10 bg-[#11151d] p-1"
                          type="color"
                          value={value}
                          onChange={(e) => update(p.id, { value: e.target.value })}
                        />
                      )}
                      {p.widget === 'text' && typeof value === 'string' && (
                        <input
                          className={input}
                          value={value}
                          onChange={(e) => update(p.id, { value: e.target.value })}
                        />
                      )}
                      {p.widget === 'checkbox' && typeof value === 'boolean' && (
                        <label className="flex min-h-10 items-center justify-between text-xs">
                          <span>Enabled</span>
                          <input
                            className="h-5 w-5 accent-sky-500"
                            type="checkbox"
                            checked={value}
                            onChange={(e) => update(p.id, { value: e.target.checked })}
                          />
                        </label>
                      )}
                      {driverId === p.id && (
                        <div className="space-y-2 rounded-lg border border-violet-400/20 bg-violet-500/5 p-2.5">
                          <div className="flex items-center gap-2 text-xs font-semibold text-violet-200">
                            {driven ? (
                              <Unlink className="h-3.5 w-3.5" />
                            ) : (
                              <Link2 className="h-3.5 w-3.5" />
                            )}
                            Driver expression
                          </div>
                          <label className="flex min-h-9 items-center justify-between text-xs">
                            <span>Enabled</span>
                            <input
                              type="checkbox"
                              className="h-5 w-5 accent-violet-500"
                              checked={driven}
                              onChange={(e) =>
                                update(p.id, {
                                  driver: {
                                    enabled: e.target.checked,
                                    expression: p.driver?.expression || p.id,
                                  },
                                })
                              }
                            />
                          </label>
                          <input
                            className={input}
                            value={p.driver?.expression ?? p.id}
                            onChange={(e) =>
                              update(p.id, {
                                driver: {
                                  ...p.driver,
                                  enabled: p.driver?.enabled ?? true,
                                  expression: e.target.value,
                                },
                              })
                            }
                            placeholder="custom-property-id * 2"
                          />
                          <div className="grid grid-cols-2 gap-2">
                            <select
                              className={input}
                              value={p.driver?.targetObjectId || object.id}
                              onChange={(e) =>
                                update(p.id, {
                                  driver: {
                                    ...p.driver,
                                    enabled: p.driver?.enabled ?? true,
                                    expression: p.driver?.expression ?? p.id,
                                    targetObjectId: e.target.value,
                                  },
                                })
                              }
                            >
                              <option value={object.id}>This object</option>
                              {objects
                                .filter((item) => item.id !== object.id)
                                .map((item) => (
                                  <option key={item.id} value={item.id}>
                                    {item.name}
                                  </option>
                                ))}
                            </select>
                            <select
                              className={input}
                              value={p.driver?.targetPath || ''}
                              onChange={(e) =>
                                update(p.id, {
                                  driver: {
                                    ...p.driver,
                                    enabled: p.driver?.enabled ?? true,
                                    expression: p.driver?.expression ?? p.id,
                                    targetObjectId: p.driver?.targetObjectId || object.id,
                                    targetPath: (e.target.value ||
                                      undefined) as DriverTargetPath,
                                  },
                                })
                              }
                            >
                              <option value="">No target</option>
                              <option value="roughness">Roughness</option>
                              <option value="metalness">Metalness</option>
                              <option value="opacity">Opacity</option>
                              <option value="locationX">Location X</option>
                              <option value="locationY">Location Y</option>
                              <option value="locationZ">Location Z</option>
                            </select>
                          </div>
                          <p className="text-[10px] text-slate-400">
                            Use these numeric property IDs as variables. Functions: sin, cos,
                            sqrt, abs, min, max, clamp, round, floor, ceil, pow. Constants: pi,
                            e.
                          </p>
                          <div className="space-y-1.5 rounded-lg border border-white/5 bg-black/10 p-2">
                            <div className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">
                              Driver source browser
                            </div>
                            <div className="flex gap-1.5">
                              <select
                                className={input + ' min-w-0 flex-1'}
                                value={driverSourceId}
                                onChange={(e) => setDriverSourceId(e.target.value)}
                              >
                                <option value="">Choose numeric property…</option>
                                {driverProperties
                                  .filter(
                                    (item) =>
                                      typeof item.value === 'number' && item.id !== p.id
                                  )
                                  .map((item) => (
                                    <option
                                      key={`${item.ownerId}:${item.id}`}
                                      value={item.id}
                                    >
                                      {item.ownerName} · {item.name}
                                    </option>
                                  ))}
                              </select>
                              <button
                                type="button"
                                className={action}
                                disabled={!driverSourceId}
                                onClick={() => {
                                  const current = p.driver?.expression || '';
                                  const expression =
                                    !current || current === p.id
                                      ? driverSourceId
                                      : `${current} + ${driverSourceId}`;
                                  update(p.id, {
                                    driver: { ...p.driver, enabled: true, expression },
                                  });
                                }}
                              >
                                Insert
                              </button>
                            </div>
                            <div className="flex flex-wrap gap-1">
                              {[' + ', ' - ', ' * ', ' / ', ' ( ', ' ) '].map((op) => (
                                <button
                                  key={op}
                                  type="button"
                                  className="min-h-8 min-w-8 rounded-md bg-white/5 px-2 text-xs text-slate-200"
                                  onClick={() =>
                                    update(p.id, {
                                      driver: {
                                        ...p.driver,
                                        enabled: true,
                                        expression: (p.driver?.expression || '') + op,
                                      },
                                    })
                                  }
                                >
                                  {op.trim()}
                                </button>
                              ))}
                            </div>
                            <div className="max-h-24 space-y-1 overflow-y-auto">
                              {driverProperties
                                .filter((item) => typeof item.value === 'number')
                                .map((item) => (
                                  <div
                                    key={`${item.ownerId}:${item.id}`}
                                    className="flex items-center justify-between gap-2 text-[10px]"
                                  >
                                    <span className="truncate text-slate-400">
                                      {item.ownerName} · {item.name}
                                    </span>
                                    <code className="shrink-0 text-violet-200">
                                      {item.id}
                                    </code>
                                  </div>
                                ))}
                            </div>
                          </div>
                          {error && (
                            <div className="flex items-start gap-1.5 text-[10px] text-red-300">
                              <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                              {error}
                            </div>
                          )}
                          {driven && result !== undefined && (
                            <div className="text-xs text-violet-200">
                              Evaluated: {result.toFixed(4)}
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
            </div>
          ))}
          {visible.length === 0 && (
            <div className="rounded-lg border border-dashed border-white/10 p-4 text-center text-xs text-slate-500">
              No properties in this tab yet.
            </div>
          )}
        </Tabs>
      </section>
    </div>
  );
};
