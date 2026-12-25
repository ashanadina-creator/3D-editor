import React, { useMemo, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Bone,
  Box,
  Crosshair,
  Plus,
  Trash2,
} from 'lucide-react';
import type {
  ArmatureData,
  ConstraintDefinition,
  ConstraintKind,
  ConstraintTrackAxis,
  RigSelection,
  SceneObject,
  Vec3,
} from '../engine/types';
import {
  CONSTRAINT_CATALOG,
  getConstraintCatalogItem,
} from '../engine/constraintEngine';
import { Tabs } from './Tabs';

interface ConstraintPanelProps {
  constraints: ConstraintDefinition[];
  objects: SceneObject[];
  activeObject: SceneObject | undefined;
  armatures: ArmatureData[];
  activeArmature: ArmatureData | undefined;
  rigSelection: RigSelection;
  onSelectArmature: (id: string) => void;
  onSelectRig: (sel: RigSelection) => void;
  onSelectObject?: (id: string) => void;
  onAddConstraint: (
    kind: ConstraintKind,
    ownerKind: 'object' | 'bone',
    ownerId: string,
    ownerBoneId?: string
  ) => void;
  onUpdateConstraint: (id: string, patch: Partial<ConstraintDefinition>) => void;
  onDeleteConstraint: (id: string) => void;
  onReorderConstraint: (id: string, direction: 'up' | 'down') => void;
}

type ConstraintSubTab = 'object' | 'bone';

const AXIS_STYLES = [
  { key: 'useX' as const, label: 'X', activeClass: 'bg-red-500/25 border-red-400 text-red-200' },
  { key: 'useY' as const, label: 'Y', activeClass: 'bg-emerald-500/25 border-emerald-400 text-emerald-200' },
  { key: 'useZ' as const, label: 'Z', activeClass: 'bg-sky-500/25 border-sky-400 text-sky-200' },
];

const TRACK_AXIS_OPTIONS: { value: ConstraintTrackAxis; label: string }[] = [
  { value: 'z', label: '+Z (Depan)' },
  { value: '-z', label: '-Z (Belakang)' },
  { value: 'y', label: '+Y (Atas)' },
  { value: '-y', label: '-Y (Bawah)' },
  { value: 'x', label: '+X (Kanan)' },
  { value: '-x', label: '-X (Kiri)' },
];

export const ConstraintPanel: React.FC<ConstraintPanelProps> = ({
  constraints,
  objects,
  activeObject,
  armatures,
  activeArmature,
  rigSelection,
  onSelectArmature,
  onSelectRig,
  onSelectObject,
  onAddConstraint,
  onUpdateConstraint,
  onDeleteConstraint,
  onReorderConstraint,
}) => {
  const boundArmatureId = useMemo(() => {
    const cfg = activeObject?.armature;
    if (!cfg?.enabled || !cfg.armatureId) return null;
    return armatures.some((a) => a.id === cfg.armatureId) ? cfg.armatureId : null;
  }, [activeObject, armatures]);

  const targetBoneArmature = useMemo(() => {
    if (rigSelection) {
      return armatures.find((a) => a.id === rigSelection.armatureId) ?? undefined;
    }
    if (boundArmatureId) {
      return armatures.find((a) => a.id === boundArmatureId) ?? undefined;
    }
    return undefined;
  }, [rigSelection, boundArmatureId, armatures]);

  const selectedBoneIdFromRig =
    rigSelection?.kind === 'bone' ? rigSelection.boneId : null;

  const [subTab, setSubTab] = useState<ConstraintSubTab>(() =>
    rigSelection ? 'bone' : 'object'
  );
  const [selectedObjectKind, setSelectedObjectKind] = useState<ConstraintKind>('copyLocation');
  const [selectedBoneId, setSelectedBoneId] = useState<string>('');

  const objectCatalog = useMemo(
    () => CONSTRAINT_CATALOG.filter((item) => item.supportedOwners.includes('object')),
    []
  );

  const objectConstraints = useMemo(
    () =>
      activeObject
        ? constraints.filter((c) => c.ownerKind === 'object' && c.ownerId === activeObject.id)
        : [],
    [constraints, activeObject]
  );

  const boneConstraints = useMemo(() => {
    if (!targetBoneArmature) return [];
    return constraints.filter((c) => {
      if (c.ownerKind !== 'bone' || c.ownerId !== targetBoneArmature.id) return false;
      if (selectedBoneIdFromRig) return c.ownerBoneId === selectedBoneIdFromRig;
      if (rigSelection?.kind === 'ikTarget' || rigSelection?.kind === 'ikPole') {
        return c.id === rigSelection.ikId;
      }
      if (boundArmatureId && targetBoneArmature.id === boundArmatureId) return true;
      return false;
    });
  }, [constraints, targetBoneArmature, selectedBoneIdFromRig, rigSelection, boundArmatureId]);

  const activeOwnerReady = subTab === 'object' ? Boolean(activeObject) : Boolean(targetBoneArmature);
  const effectiveBoneId =
    selectedBoneIdFromRig &&
    targetBoneArmature?.bones.some((b) => b.id === selectedBoneIdFromRig)
      ? selectedBoneIdFromRig
      : selectedBoneId && targetBoneArmature?.bones.some((b) => b.id === selectedBoneId)
      ? selectedBoneId
      : targetBoneArmature?.bones[targetBoneArmature.bones.length - 1]?.id ?? '';

  const numInputClass =
    'w-full min-h-[34px] px-2 rounded-lg bg-[#181c24] border border-white/10 text-xs text-slate-100 font-mono-num focus:outline-none focus:border-amber-400';

  const renderNumberAxisRow = (
    values: Vec3,
    onChange: (next: Vec3) => void,
    step = 0.05
  ) => (
    <div className="grid grid-cols-3 gap-2">
      {(['X', 'Y', 'Z'] as const).map((axis, idx) => (
        <label key={axis} className="space-y-1">
          <span className="text-[10px] font-semibold text-slate-400 block">{axis}</span>
          <input
            type="number"
            step={step}
            value={Number(values[idx].toFixed(3))}
            onChange={(e) => {
              const parsed = parseFloat(e.target.value);
              if (Number.isNaN(parsed)) return;
              const next: Vec3 = [...values] as Vec3;
              next[idx] = parsed;
              onChange(next);
            }}
            className={numInputClass}
          />
        </label>
      ))}
    </div>
  );

  const renderCard = (c: ConstraintDefinition, index: number, total: number) => {
    const meta = getConstraintCatalogItem(c.kind);
    const otherObjects = objects.filter((o) =>
      c.ownerKind === 'object' ? o.id !== c.ownerId : true
    );
    const boneName =
      c.kind === 'ik' && targetBoneArmature
        ? targetBoneArmature.bones.find((b) => b.id === c.ownerBoneId)?.name ?? c.ownerBoneId ?? 'Bone'
        : null;
    const isTargetSelected =
      c.kind === 'ik' &&
      rigSelection?.kind === 'ikTarget' &&
      rigSelection.armatureId === c.ownerId &&
      rigSelection.ikId === c.id;
    const isPoleSelected =
      c.kind === 'ik' &&
      rigSelection?.kind === 'ikPole' &&
      rigSelection.armatureId === c.ownerId &&
      rigSelection.ikId === c.id;

    return (
      <div
        key={c.id}
        className="p-3 rounded-xl bg-[#222630] border border-white/10 space-y-2.5"
      >
        {/* Header mirroring Modifier Stack cards */}
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div className="min-w-0">
            <div className="text-sm font-semibold text-slate-100 truncate">
              {index + 1}. {c.name}
            </div>
            <div className="text-[11px] text-slate-400">
              {meta.label}
              {boneName ? ` · Bone: ${boneName}` : ''}
            </div>
          </div>
          <div className="flex items-center gap-1.5 flex-wrap">
            <button
              type="button"
              disabled={index === 0}
              onClick={() => onReorderConstraint(c.id, 'up')}
              aria-label="Naikkan urutan constraint"
              className="min-w-[34px] min-h-[34px] rounded-lg bg-[#181c24] border border-white/10 text-slate-300 disabled:opacity-30 flex items-center justify-center"
            >
              <ArrowUp className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              disabled={index === total - 1}
              onClick={() => onReorderConstraint(c.id, 'down')}
              aria-label="Turunkan urutan constraint"
              className="min-w-[34px] min-h-[34px] rounded-lg bg-[#181c24] border border-white/10 text-slate-300 disabled:opacity-30 flex items-center justify-center"
            >
              <ArrowDown className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => onUpdateConstraint(c.id, { enabled: !c.enabled })}
              className={`min-h-[36px] px-3 rounded-xl text-xs font-semibold transition-colors ${
                c.enabled
                  ? 'bg-amber-500 text-slate-950'
                  : 'bg-[#181c24] text-slate-300 border border-white/10'
              }`}
            >
              {c.enabled ? 'Aktif' : 'Nonaktif'}
            </button>
            <button
              type="button"
              onClick={() => onDeleteConstraint(c.id)}
              aria-label="Hapus constraint"
              className="min-w-[36px] min-h-[36px] rounded-xl bg-red-500/15 hover:bg-red-500/25 text-red-300 flex items-center justify-center"
            >
              <Trash2 className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Body */}
        {c.enabled && (
          <div className="space-y-2.5 pt-1 border-t border-white/5">
            {/* Shared Influence slider */}
            <label className="flex items-center gap-2 text-xs text-slate-300">
              <span className="w-20 shrink-0">Influence</span>
              <input
                type="range"
                min={0}
                max={1}
                step={0.05}
                value={c.influence}
                onChange={(e) =>
                  onUpdateConstraint(c.id, { influence: parseFloat(e.target.value) })
                }
                className="touch-slider flex-1"
              />
              <span className="w-10 text-right font-mono-num">
                {Math.round(c.influence * 100)}%
              </span>
            </label>

            {/* Target object picker for copy/trackTo/floor */}
            {(c.kind === 'copyLocation' ||
              c.kind === 'copyRotation' ||
              c.kind === 'copyScale' ||
              c.kind === 'trackTo' ||
              c.kind === 'floor') && (
              <label className="block space-y-1">
                <span className="text-[11px] text-slate-400">
                  {c.kind === 'floor' ? 'Target Lantai (Opsional)' : 'Target Objek'}
                </span>
                <select
                  value={c.targetObjectId ?? ''}
                  onChange={(e) =>
                    onUpdateConstraint(c.id, {
                      targetObjectId: e.target.value || null,
                    })
                  }
                  className="w-full min-h-[38px] px-2.5 rounded-xl bg-[#181c24] border border-white/10 text-xs text-slate-100 focus:outline-none focus:border-amber-400"
                >
                  <option value="">
                    {c.kind === 'floor' ? 'Bidang Lantai Dunia (Y = 0)' : '— Pilih objek target —'}
                  </option>
                  {otherObjects.map((obj) => (
                    <option key={obj.id} value={obj.id}>
                      {obj.name}
                    </option>
                  ))}
                </select>
              </label>
            )}

            {/* Axis toggles for Copy constraints */}
            {(c.kind === 'copyLocation' ||
              c.kind === 'copyRotation' ||
              c.kind === 'copyScale') && (
              <div className="grid grid-cols-3 gap-2">
                {AXIS_STYLES.map((ax) => {
                  const isOn = c[ax.key] !== false;
                  return (
                    <button
                      key={ax.key}
                      type="button"
                      onClick={() => onUpdateConstraint(c.id, { [ax.key]: !isOn })}
                      className={`min-h-[38px] rounded-xl text-xs font-semibold border transition-colors ${
                        isOn
                          ? ax.activeClass
                          : 'bg-[#181c24] border-white/10 text-slate-400'
                      }`}
                    >
                      Axis {ax.label}
                    </button>
                  );
                })}
              </div>
            )}

            {/* Copy Location offset */}
            {c.kind === 'copyLocation' && (
              <div className="space-y-2">
                <button
                  type="button"
                  onClick={() => onUpdateConstraint(c.id, { useOffset: !c.useOffset })}
                  className={`w-full min-h-[38px] px-3 rounded-xl border text-xs font-medium flex items-center justify-between ${
                    c.useOffset
                      ? 'bg-[#252b38] border-amber-500/50 text-slate-100'
                      : 'bg-[#181c24] border-white/10 text-slate-400'
                  }`}
                >
                  <span>Gunakan Offset</span>
                  <span className="font-semibold">{c.useOffset ? 'ON' : 'OFF'}</span>
                </button>
                {c.useOffset &&
                  renderNumberAxisRow(c.offset ?? [0, 0, 0], (next) =>
                    onUpdateConstraint(c.id, { offset: next })
                  )}
              </div>
            )}

            {/* Limit Location bounds */}
            {c.kind === 'limitLocation' && (
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                {(
                  [
                    { label: 'X', minFlag: 'useMinX', minVal: 'minX', maxFlag: 'useMaxX', maxVal: 'maxX' },
                    { label: 'Y', minFlag: 'useMinY', minVal: 'minY', maxFlag: 'useMaxY', maxVal: 'maxY' },
                    { label: 'Z', minFlag: 'useMinZ', minVal: 'minZ', maxFlag: 'useMaxZ', maxVal: 'maxZ' },
                  ] as const
                ).map((ax) => (
                  <div
                    key={ax.label}
                    className="p-2 rounded-xl bg-[#181c24] border border-white/10 space-y-1.5"
                  >
                    <div className="text-[11px] font-semibold text-slate-300">Axis {ax.label}</div>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => onUpdateConstraint(c.id, { [ax.minFlag]: !c[ax.minFlag] })}
                        className={`min-h-[30px] px-2 rounded-lg text-[10px] font-semibold border shrink-0 ${
                          c[ax.minFlag]
                            ? 'bg-amber-500/20 border-amber-400 text-amber-200'
                            : 'bg-[#222630] border-white/10 text-slate-400'
                        }`}
                      >
                        Min
                      </button>
                      <input
                        type="number"
                        step={0.1}
                        disabled={!c[ax.minFlag]}
                        value={c[ax.minVal] ?? 0}
                        onChange={(e) => {
                          const v = parseFloat(e.target.value);
                          if (!Number.isNaN(v)) onUpdateConstraint(c.id, { [ax.minVal]: v });
                        }}
                        className={`${numInputClass} disabled:opacity-40`}
                      />
                    </div>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => onUpdateConstraint(c.id, { [ax.maxFlag]: !c[ax.maxFlag] })}
                        className={`min-h-[30px] px-2 rounded-lg text-[10px] font-semibold border shrink-0 ${
                          c[ax.maxFlag]
                            ? 'bg-amber-500/20 border-amber-400 text-amber-200'
                            : 'bg-[#222630] border-white/10 text-slate-400'
                        }`}
                      >
                        Max
                      </button>
                      <input
                        type="number"
                        step={0.1}
                        disabled={!c[ax.maxFlag]}
                        value={c[ax.maxVal] ?? 0}
                        onChange={(e) => {
                          const v = parseFloat(e.target.value);
                          if (!Number.isNaN(v)) onUpdateConstraint(c.id, { [ax.maxVal]: v });
                        }}
                        className={`${numInputClass} disabled:opacity-40`}
                      />
                    </div>
                  </div>
                ))}
              </div>
            )}

            {/* Track To axis */}
            {c.kind === 'trackTo' && (
              <label className="block space-y-1">
                <span className="text-[11px] text-slate-400">Sumbu Hadap (Track Axis)</span>
                <select
                  value={c.trackAxis ?? 'z'}
                  onChange={(e) =>
                    onUpdateConstraint(c.id, {
                      trackAxis: e.target.value as ConstraintTrackAxis,
                    })
                  }
                  className="w-full min-h-[38px] px-2.5 rounded-xl bg-[#181c24] border border-white/10 text-xs text-slate-100 focus:outline-none focus:border-amber-400"
                >
                  {TRACK_AXIS_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </label>
            )}

            {/* Floor offset */}
            {c.kind === 'floor' && (
              <label className="flex items-center gap-2 text-xs text-slate-300">
                <span className="w-20 shrink-0">Offset Y</span>
                <input
                  type="range"
                  min={-2}
                  max={4}
                  step={0.05}
                  value={c.floorOffset ?? 0}
                  onChange={(e) =>
                    onUpdateConstraint(c.id, { floorOffset: parseFloat(e.target.value) })
                  }
                  className="touch-slider flex-1"
                />
                <span className="w-12 text-right font-mono-num">
                  {(c.floorOffset ?? 0).toFixed(2)}
                </span>
              </label>
            )}

            {/* Inverse Kinematics (IK) controls moved from Rigging */}
            {c.kind === 'ik' && c.ik && (
              <div className="space-y-2.5">
                <div className="flex items-center gap-1.5 flex-wrap">
                  <button
                    type="button"
                    onClick={() => {
                      const emptyId = c.ik?.targetObjectId ?? c.targetObjectId;
                      if (emptyId && onSelectObject) {
                        onSelectObject(emptyId);
                      } else {
                        onSelectRig({
                          kind: 'ikTarget',
                          armatureId: c.ownerId,
                          ikId: c.id,
                        });
                      }
                    }}
                    className={`min-h-[36px] px-3 rounded-xl text-xs font-semibold border flex items-center gap-1.5 ${
                      isTargetSelected
                        ? 'bg-amber-500 text-slate-950 border-amber-400'
                        : 'bg-cyan-500/15 border-cyan-400/40 text-cyan-200'
                    }`}
                  >
                    <Crosshair className="w-3.5 h-3.5" />
                    <span>{c.ik.targetObjectId ? 'Pilih Target Empty' : 'Pilih Target di Viewport'}</span>
                  </button>
                  {c.ik.polePos && (
                    <button
                      type="button"
                      onClick={() => {
                        const poleEmptyId = c.ik?.poleObjectId;
                        if (poleEmptyId && onSelectObject) {
                          onSelectObject(poleEmptyId);
                        } else {
                          onSelectRig({
                            kind: 'ikPole',
                            armatureId: c.ownerId,
                            ikId: c.id,
                          });
                        }
                      }}
                      className={`min-h-[36px] px-3 rounded-xl text-xs font-semibold border ${
                        isPoleSelected
                          ? 'bg-amber-500 text-slate-950 border-amber-400'
                          : 'bg-pink-500/15 border-pink-400/40 text-pink-200'
                      }`}
                    >
                      {c.ik.poleObjectId ? 'Pilih Pole Empty' : 'Pilih Pole'}
                    </button>
                  )}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-1.5">
                  <label className="flex items-center gap-2 text-xs text-slate-300">
                    <span className="w-20 shrink-0">Chain</span>
                    <input
                      type="range"
                      min={1}
                      max={6}
                      step={1}
                      value={c.ik.chainLength}
                      onChange={(e) =>
                        onUpdateConstraint(c.id, {
                          ik: { ...c.ik!, chainLength: parseInt(e.target.value, 10) },
                        })
                      }
                      className="touch-slider flex-1"
                    />
                    <span className="w-8 text-right font-mono-num">{c.ik.chainLength}</span>
                  </label>
                  <label className="flex items-center gap-2 text-xs text-slate-300">
                    <span className="w-20 shrink-0">Iterasi</span>
                    <input
                      type="range"
                      min={2}
                      max={24}
                      step={1}
                      value={c.ik.iterations}
                      onChange={(e) =>
                        onUpdateConstraint(c.id, {
                          ik: { ...c.ik!, iterations: parseInt(e.target.value, 10) },
                        })
                      }
                      className="touch-slider flex-1"
                    />
                    <span className="w-8 text-right font-mono-num">{c.ik.iterations}</span>
                  </label>
                </div>

                <div className="space-y-1">
                  <div className="text-[11px] text-slate-400">Target Posisi (World)</div>
                  {renderNumberAxisRow(c.ik.targetPos, (next) =>
                    onUpdateConstraint(c.id, { ik: { ...c.ik!, targetPos: next } })
                  )}
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="max-w-3xl mx-auto space-y-3">
      <div className="flex items-center justify-between gap-2 flex-wrap px-0.5">
        <div>
          <div className="text-sm font-semibold text-slate-100">
            Constraint Stack
            {subTab === 'object' && activeObject ? ` · ${activeObject.name}` : ''}
            {subTab === 'bone' && targetBoneArmature
              ? selectedBoneIdFromRig
                ? ` · ${targetBoneArmature.bones.find((b) => b.id === selectedBoneIdFromRig)?.name ?? targetBoneArmature.name}`
                : ` · ${targetBoneArmature.name}`
              : ''}
          </div>
          <div className="text-[11px] text-slate-400">
            Urutan evaluasi: Base → Keyframes → Drivers → Constraints (preview non-destruktif)
          </div>
        </div>
      </div>

      <Tabs<ConstraintSubTab>
        ariaLabel="Kategori Constraint"
        value={subTab}
        onChange={setSubTab}
        panelClassName="p-2.5 sm:p-3 space-y-3"
        items={[
          {
            id: 'object',
            label: 'Objek',
            badge: objectConstraints.length,
            icon: <Box className="w-3.5 h-3.5" />,
          },
          {
            id: 'bone',
            label: 'Rig / Bone (IK)',
            badge: boneConstraints.length,
            icon: <Bone className="w-3.5 h-3.5" />,
          },
        ]}
      >
        {/* Drop-down Add Bar (only adds the selected constraint instead of showing every type upfront) */}
        <div className="p-2.5 rounded-xl bg-[#181c24] border border-white/10 space-y-2">
          {subTab === 'object' ? (
            <div className="flex items-center gap-2 flex-wrap sm:flex-nowrap">
              <select
                aria-label="Pilih jenis constraint objek"
                value={selectedObjectKind}
                onChange={(e) => setSelectedObjectKind(e.target.value as ConstraintKind)}
                className="flex-1 min-w-0 min-h-[40px] px-3 rounded-xl bg-[#222630] border border-white/10 text-xs font-semibold text-slate-100 focus:outline-none focus:border-amber-400"
              >
                <optgroup label="Transform">
                  {objectCatalog
                    .filter((i) => i.category === 'Transform')
                    .map((item) => (
                      <option key={item.kind} value={item.kind}>
                        {item.label}
                      </option>
                    ))}
                </optgroup>
                <optgroup label="Tracking">
                  {objectCatalog
                    .filter((i) => i.category === 'Tracking')
                    .map((item) => (
                      <option key={item.kind} value={item.kind}>
                        {item.label}
                      </option>
                    ))}
                </optgroup>
              </select>
              <button
                type="button"
                disabled={!activeObject}
                onClick={() => {
                  if (!activeObject) return;
                  onAddConstraint(selectedObjectKind, 'object', activeObject.id);
                }}
                className="min-h-[40px] px-4 rounded-xl bg-amber-500 hover:bg-amber-400 disabled:opacity-40 text-slate-950 text-xs font-semibold flex items-center gap-1.5 shrink-0"
              >
                <Plus className="w-4 h-4" />
                <span>Tambah</span>
              </button>
            </div>
          ) : armatures.length === 0 || !targetBoneArmature ? (
            <div className="text-xs text-slate-400 text-center py-1">
              {armatures.length === 0 ? (
                <>
                  Belum ada Armature / Rig di scene. Buat rig di <strong className="text-amber-300">Tab Rig</strong> terlebih dahulu.
                </>
              ) : (
                <>
                  Pilih <strong className="text-amber-300">bone di viewport</strong> atau objek yang sudah terikat (bind) ke rig untuk melihat &amp; menambah IK Constraint.
                </>
              )}
            </div>
          ) : (
            <div className="space-y-2">
              <div className="flex items-center gap-2 flex-wrap sm:flex-nowrap">
                <select
                  aria-label="Pilih jenis constraint tulang"
                  value="ik"
                  disabled
                  className="min-h-[40px] px-3 rounded-xl bg-[#222630] border border-white/10 text-xs font-semibold text-slate-100"
                >
                  <option value="ik">Inverse Kinematics (IK)</option>
                </select>
                <select
                  aria-label="Pilih bone effector"
                  value={effectiveBoneId}
                  disabled={Boolean(selectedBoneIdFromRig)}
                  onChange={(e) => setSelectedBoneId(e.target.value)}
                  className="flex-1 min-w-0 min-h-[40px] px-3 rounded-xl bg-[#222630] border border-white/10 text-xs text-slate-100 disabled:opacity-80 focus:outline-none focus:border-amber-400"
                >
                  {(selectedBoneIdFromRig
                    ? targetBoneArmature.bones.filter((b) => b.id === selectedBoneIdFromRig)
                    : targetBoneArmature.bones
                  ).map((bone) => (
                    <option key={bone.id} value={bone.id}>
                      {bone.name}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  disabled={!effectiveBoneId}
                  onClick={() => {
                    if (!effectiveBoneId) return;
                    onAddConstraint('ik', 'bone', targetBoneArmature.id, effectiveBoneId);
                  }}
                  className="min-h-[40px] px-4 rounded-xl bg-amber-500 hover:bg-amber-400 disabled:opacity-40 text-slate-950 text-xs font-semibold flex items-center gap-1.5 shrink-0"
                >
                  <Plus className="w-4 h-4" />
                  <span>Tambah</span>
                </button>
              </div>
            </div>
          )}

          {subTab === 'object' && (
            <div className="text-[11px] text-slate-400 px-0.5">
              {getConstraintCatalogItem(selectedObjectKind).description}
            </div>
          )}
        </div>

        {/* Stack List */}
        {!activeOwnerReady ? (
          <p className="text-xs text-slate-400 text-center py-4">
            {subTab === 'object'
              ? 'Pilih objek terlebih dahulu untuk menambahkan constraint.'
              : 'Pilih bone di viewport atau objek yang sudah terikat (bind) ke rig untuk mengelola IK Constraint.'}
          </p>
        ) : (subTab === 'object' ? objectConstraints : boneConstraints).length === 0 ? (
          <div className="py-5 px-4 rounded-xl bg-[#181c24] border border-dashed border-white/10 text-center text-xs text-slate-400">
            {subTab === 'bone' && selectedBoneIdFromRig ? (
              'Belum ada constraint pada bone yang dipilih.'
            ) : (
              <>
                Belum ada constraint terpasang. Pilih jenis constraint dari drop-down di atas lalu ketuk{' '}
                <strong className="text-amber-300">Tambah</strong>.
              </>
            )}
          </div>
        ) : (
          <div className="space-y-2.5">
            {(subTab === 'object' ? objectConstraints : boneConstraints).map((c, idx, arr) =>
              renderCard(c, idx, arr.length)
            )}
          </div>
        )}
      </Tabs>
    </div>
  );
};
