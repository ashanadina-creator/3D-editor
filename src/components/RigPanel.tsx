import React, { useState } from 'react';
import {
  Activity,
  Anchor,
  Bone,
  Crosshair,
  Eye,
  EyeOff,
  KeyRound,
  Link2,
  Pause,
  Play,
  Plus,
  RotateCcw,
  Trash2,
  UserPlus,
} from 'lucide-react';
import {
  ArmatureData,
  ConstraintDefinition,
  RigSelection,
  SceneObject,
  SkeletalAnimationClip,
} from '../engine/types';
import { getArmatureModifierConfig } from '../engine/rigging';
import { Tabs } from './Tabs';

interface RigPanelProps {
  armatures: ArmatureData[];
  activeArmature: ArmatureData | undefined;
  activeObject: SceneObject | undefined;
  rigSelection: RigSelection;
  rigPlaying: boolean;
  rigTime: number;
  onSelectArmature: (id: string) => void;
  onCreateHumanoid: (bindToActive: boolean) => void;
  onSpawnRiggedMannequin: () => void;
  onDeleteArmature: (id: string) => void;
  onUpdateArmature: (arm: ArmatureData, commit?: boolean) => void;
  onBindArmatureToActive: (armatureId: string) => void;
  onResetPose: () => void;
  onSnapIKToPose: () => void;
  onSelectRig: (sel: RigSelection) => void;
  onAddChildBone: (parentBoneId: string) => void;
  onTogglePlay: () => void;
  onScrubTime: (time: number) => void;
  onSelectClip: (clipId: string) => void;
  onAddKeyframe: () => void;
  onDeleteKeyframe: (kfId: string) => void;
  onCreateNewClip: () => void;
  onOpenAnimTab?: () => void;
  constraints?: ConstraintDefinition[];
  onUpdateConstraint?: (id: string, patch: Partial<ConstraintDefinition>) => void;
  onOpenConstraintTab?: () => void;
}

type RigSubTab = 'bones' | 'ik' | 'anim';

export const RigPanel: React.FC<RigPanelProps> = ({
  armatures,
  activeArmature,
  activeObject,
  rigSelection,
  rigPlaying,
  rigTime,
  onSelectArmature,
  onCreateHumanoid,
  onSpawnRiggedMannequin,
  onDeleteArmature,
  onUpdateArmature,
  onBindArmatureToActive,
  onResetPose,
  onSnapIKToPose,
  onSelectRig,
  onAddChildBone,
  onTogglePlay,
  onScrubTime,
  onSelectClip,
  onAddKeyframe,
  onDeleteKeyframe,
  onCreateNewClip,
  onOpenAnimTab,
  constraints = [],
  onUpdateConstraint,
  onOpenConstraintTab,
}) => {
  const [subTab, setSubTab] = useState<RigSubTab>('bones');
  const armCfg = getArmatureModifierConfig(activeObject);
  const isActiveBound = Boolean(
    activeArmature && armCfg.enabled && armCfg.armatureId === activeArmature.id
  );

  const selectedBone =
    activeArmature && rigSelection?.kind === 'bone' && rigSelection.armatureId === activeArmature.id
      ? activeArmature.bones.find((b) => b.id === rigSelection.boneId)
      : undefined;

  const activeClip: SkeletalAnimationClip | undefined =
    activeArmature?.animations.find((c) => c.id === activeArmature.activeAnimationId) ??
    activeArmature?.animations[0];

  // Build flat depth-annotated bone list for clean hierarchy indentation
  const boneList = React.useMemo(() => {
    if (!activeArmature) return [];
    const byParent = new Map<string | null, typeof activeArmature.bones>();
    const validIds = new Set(activeArmature.bones.map((b) => b.id));
    for (const b of activeArmature.bones) {
      const pid = b.parentId && validIds.has(b.parentId) ? b.parentId : null;
      if (!byParent.has(pid)) byParent.set(pid, []);
      byParent.get(pid)!.push(b);
    }
    const out: { bone: (typeof activeArmature.bones)[number]; depth: number }[] = [];
    const walk = (pid: string | null, depth: number) => {
      for (const b of byParent.get(pid) ?? []) {
        out.push({ bone: b, depth });
        walk(b.id, Math.min(depth + 1, 5));
      }
    };
    walk(null, 0);
    return out;
  }, [activeArmature]);

  const deg = (rad: number) => Math.round((rad * 180) / Math.PI);
  const rad = (d: number) => (d * Math.PI) / 180;

  return (
    <div className="max-w-3xl mx-auto space-y-3">
      {/* Quick Preset Action Bar */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
        <button
          type="button"
          onClick={onSpawnRiggedMannequin}
          className="min-h-[46px] px-3 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors"
        >
          <UserPlus className="w-4 h-4 shrink-0" />
          <span>Mannequin + Rig (T-Pose)</span>
        </button>
        <button
          type="button"
          onClick={() => onCreateHumanoid(Boolean(activeObject))}
          disabled={!activeObject}
          className="min-h-[46px] px-3 rounded-xl bg-sky-500/20 hover:bg-sky-500/30 border border-sky-400/50 disabled:opacity-40 text-sky-200 text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors"
        >
          <Link2 className="w-4 h-4 shrink-0" />
          <span>Bind Humanoid ke Objek</span>
        </button>
        <button
          type="button"
          onClick={() => onCreateHumanoid(false)}
          className="min-h-[46px] px-3 rounded-xl bg-[#222630] hover:bg-[#2a2f3b] border border-white/10 text-slate-200 text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors"
        >
          <Plus className="w-4 h-4 text-amber-400 shrink-0" />
          <span>Armature Kosong</span>
        </button>
      </div>

      {armatures.length === 0 || !activeArmature ? (
        <div className="py-5 px-4 rounded-xl bg-[#111318] border border-white/10 text-center text-xs text-slate-400 space-y-1">
          <div className="text-slate-200 font-semibold">Belum ada Armature / Rig di scene.</div>
          <div>
            Ketuk <strong className="text-amber-300">Mannequin + Rig (T-Pose)</strong> untuk mesh uji dengan IK, atau{' '}
            <strong className="text-sky-300">Bind Humanoid ke Objek</strong> untuk memasang rig ke objek aktif.
          </div>
        </div>
      ) : (
        <>
          {/* Armature Switcher & Quick Controls */}
          <div className="p-2.5 rounded-xl bg-[#222630] border border-white/10 space-y-2.5">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div className="flex items-center gap-1.5 flex-wrap">
                {armatures.map((arm) => (
                  <button
                    key={arm.id}
                    type="button"
                    onClick={() => onSelectArmature(arm.id)}
                    className={`min-h-[34px] px-3 rounded-lg text-xs font-semibold border transition-colors ${
                      arm.id === activeArmature.id
                        ? 'bg-amber-500/20 border-amber-400 text-amber-200'
                        : 'bg-[#181c24] border-white/10 text-slate-300'
                    }`}
                  >
                    {arm.name}
                  </button>
                ))}
              </div>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  title="Tampilkan / sembunyikan tulang"
                  onClick={() =>
                    onUpdateArmature({ ...activeArmature, visible: !activeArmature.visible }, true)
                  }
                  className="min-w-[34px] min-h-[34px] rounded-lg bg-[#181c24] text-slate-300 flex items-center justify-center"
                >
                  {activeArmature.visible ? <Eye className="w-4 h-4" /> : <EyeOff className="w-4 h-4 text-slate-500" />}
                </button>
                <button
                  type="button"
                  title="Hapus Armature"
                  onClick={() => onDeleteArmature(activeArmature.id)}
                  className="min-w-[34px] min-h-[34px] rounded-lg bg-red-500/15 text-red-300 flex items-center justify-center"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() =>
                  onUpdateArmature({ ...activeArmature, poseMode: !activeArmature.poseMode }, true)
                }
                className={`min-h-[36px] px-3 rounded-lg text-xs font-semibold border ${
                  activeArmature.poseMode
                    ? 'bg-emerald-500/20 border-emerald-400 text-emerald-200'
                    : 'bg-[#181c24] border-white/10 text-slate-300'
                }`}
              >
                Pose Mode: {activeArmature.poseMode ? 'ON' : 'OFF'}
              </button>
              <button
                type="button"
                onClick={() =>
                  onUpdateArmature({ ...activeArmature, xRay: !activeArmature.xRay }, true)
                }
                className={`min-h-[36px] px-3 rounded-lg text-xs font-semibold border ${
                  activeArmature.xRay
                    ? 'bg-sky-500/20 border-sky-400 text-sky-200'
                    : 'bg-[#181c24] border-white/10 text-slate-300'
                }`}
              >
                X-Ray: {activeArmature.xRay ? 'ON' : 'OFF'}
              </button>
              <button
                type="button"
                onClick={() =>
                  onUpdateArmature(
                    { ...activeArmature, showWeights: !activeArmature.showWeights },
                    true
                  )
                }
                className={`min-h-[36px] px-3 rounded-lg text-xs font-semibold border ${
                  activeArmature.showWeights
                    ? 'bg-violet-500/25 border-violet-400 text-violet-200'
                    : 'bg-[#181c24] border-white/10 text-slate-300'
                }`}
              >
                Weight Map: {activeArmature.showWeights ? 'ON' : 'OFF'}
              </button>
              {activeObject && (
                <button
                  type="button"
                  onClick={() => onBindArmatureToActive(activeArmature.id)}
                  className={`min-h-[36px] px-3 rounded-lg text-xs font-semibold flex items-center gap-1.5 border ${
                    isActiveBound
                      ? 'bg-amber-500/20 border-amber-400 text-amber-200'
                      : 'bg-sky-500 text-slate-950 border-sky-400'
                  }`}
                >
                  <Link2 className="w-3.5 h-3.5" />
                  <span>{isActiveBound ? 'Re-bind Auto Weights' : `Bind ke ${activeObject.name}`}</span>
                </button>
              )}
              <button
                type="button"
                onClick={onResetPose}
                className="min-h-[36px] px-2.5 rounded-lg bg-[#181c24] border border-white/10 text-xs text-slate-200 flex items-center gap-1"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>T-Pose</span>
              </button>
              <button
                type="button"
                onClick={onSnapIKToPose}
                className="min-h-[36px] px-2.5 rounded-lg bg-[#181c24] border border-white/10 text-xs text-cyan-200 flex items-center gap-1"
              >
                <Anchor className="w-3.5 h-3.5" />
                <span>Snap IK</span>
              </button>
            </div>
          </div>

          {/* Sub-Tabs: Bones | IK | Animation */}
          <Tabs<RigSubTab>
            ariaLabel="Tab Rig"
            value={subTab}
            onChange={setSubTab}
            accent="amber"
            fullWidth
            surfaceClassName="bg-[#111318]"
            items={[
              { id: 'bones', label: 'Bones', badge: activeArmature.bones.length, icon: <Bone className="w-3.5 h-3.5" /> },
              { id: 'ik', label: 'IK', badge: activeArmature.ikChains.filter((c) => c.enabled).length, icon: <Crosshair className="w-3.5 h-3.5" /> },
              { id: 'anim', label: 'Anim', badge: activeArmature.animations.length, icon: <Activity className="w-3.5 h-3.5" /> },
            ]}
          >

          {/* BONES SUB-TAB */}
          {subTab === 'bones' && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
              <div className="p-2 rounded-xl bg-[#111318] border border-white/10 max-h-[190px] overflow-y-auto space-y-1">
                {boneList.map(({ bone, depth }) => {
                  const isSel =
                    rigSelection?.kind === 'bone' &&
                    rigSelection.armatureId === activeArmature.id &&
                    rigSelection.boneId === bone.id;
                  return (
                    <button
                      key={bone.id}
                      type="button"
                      onClick={() =>
                        onSelectRig({
                          kind: 'bone',
                          armatureId: activeArmature.id,
                          boneId: bone.id,
                        })
                      }
                      style={{ paddingLeft: `${10 + depth * 12}px` }}
                      className={`w-full min-h-[34px] pr-2.5 rounded-lg text-left text-xs flex items-center justify-between transition-colors ${
                        isSel
                          ? 'bg-amber-500/20 text-amber-200 font-semibold border border-amber-400/50'
                          : 'text-slate-300 hover:bg-white/5'
                      }`}
                    >
                      <span className="truncate">{bone.name}</span>
                      {bone.side && bone.side !== 'center' && (
                        <span className="text-[10px] opacity-60 uppercase">{bone.side[0]}</span>
                      )}
                    </button>
                  );
                })}
              </div>

              <div className="p-3 rounded-xl bg-[#222630] border border-white/10 space-y-2.5">
                {!selectedBone ? (
                  <p className="text-xs text-slate-400">
                    Ketuk salah satu tulang di daftar atau langsung di viewport 3D untuk memutar dengan gizmo atau slider.
                  </p>
                ) : (
                  <>
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-amber-200 truncate">
                        {selectedBone.name}
                      </span>
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => onAddChildBone(selectedBone.id)}
                          className="min-h-[30px] px-2 rounded-lg bg-[#181c24] border border-white/10 text-[11px] text-slate-200 flex items-center gap-1"
                        >
                          <Plus className="w-3 h-3" />
                          <span>Child</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            onUpdateArmature(
                              {
                                ...activeArmature,
                                bones: activeArmature.bones.map((b) =>
                                  b.id === selectedBone.id
                                    ? { ...b, poseRotation: [0, 0, 0], posePosition: [0, 0, 0] }
                                    : b
                                ),
                              },
                              true
                            );
                          }}
                          className="min-h-[30px] px-2 rounded-lg bg-[#181c24] border border-white/10 text-[11px] text-slate-300"
                        >
                          Reset
                        </button>
                      </div>
                    </div>

                    {(['X', 'Y', 'Z'] as const).map((axis, idx) => {
                      const valDeg = deg(selectedBone.poseRotation[idx]);
                      return (
                        <label key={axis} className="flex items-center gap-2 text-xs text-slate-300">
                          <span className="w-12 shrink-0">Rot {axis}</span>
                          <input
                            type="range"
                            min={-160}
                            max={160}
                            step={1}
                            value={valDeg}
                            onChange={(e) => {
                              const nextRot: [number, number, number] = [
                                ...selectedBone.poseRotation,
                              ];
                              nextRot[idx] = rad(parseFloat(e.target.value));
                              onUpdateArmature(
                                {
                                  ...activeArmature,
                                  bones: activeArmature.bones.map((b) =>
                                    b.id === selectedBone.id ? { ...b, poseRotation: nextRot } : b
                                  ),
                                },
                                false
                              );
                            }}
                            onPointerUp={() => onUpdateArmature(activeArmature, true)}
                            className="touch-slider flex-1"
                          />
                          <span className="w-10 text-right font-mono-num">{valDeg}°</span>
                        </label>
                      );
                    })}
                  </>
                )}
              </div>
            </div>
          )}

          {/* IK SUB-TAB (Backed by shared Constraint Engine) */}
          {subTab === 'ik' && (
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2 text-[11px] px-2.5 py-2 rounded-xl bg-[#181c24] border border-white/10">
                <span className="text-sky-300 font-semibold">
                  Dikelola oleh Constraint Engine
                </span>
                {onOpenConstraintTab && (
                  <button
                    type="button"
                    onClick={onOpenConstraintTab}
                    className="min-h-[28px] px-2.5 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 text-slate-200 font-semibold"
                  >
                    Kelola di Tab Constraint →
                  </button>
                )}
              </div>
              {(() => {
                const ikConstraints = constraints.filter(
                  (c) =>
                    c.kind === 'ik' &&
                    c.ownerKind === 'bone' &&
                    c.ownerId === activeArmature.id &&
                    c.ik
                );
                if (ikConstraints.length > 0 && onUpdateConstraint) {
                  return ikConstraints.map((c) => {
                    const ik = c.ik!;
                    const targetSel =
                      rigSelection?.kind === 'ikTarget' &&
                      rigSelection.armatureId === activeArmature.id &&
                      rigSelection.ikId === c.id;
                    const poleSel =
                      rigSelection?.kind === 'ikPole' &&
                      rigSelection.armatureId === activeArmature.id &&
                      rigSelection.ikId === c.id;
                    return (
                      <div
                        key={c.id}
                        className="p-2.5 rounded-xl bg-[#222630] border border-white/10 space-y-2"
                      >
                        <div className="flex items-center justify-between gap-2 flex-wrap">
                          <span className="text-xs font-semibold text-slate-100">{c.name}</span>
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <button
                              type="button"
                              onClick={() =>
                                onSelectRig({
                                  kind: 'ikTarget',
                                  armatureId: activeArmature.id,
                                  ikId: c.id,
                                })
                              }
                              className={`min-h-[32px] px-2.5 rounded-lg text-[11px] font-semibold border ${
                                targetSel
                                  ? 'bg-amber-500 text-slate-950 border-amber-400'
                                  : 'bg-cyan-500/15 border-cyan-400/40 text-cyan-200'
                              }`}
                            >
                              Target
                            </button>
                            {ik.polePos && (
                              <button
                                type="button"
                                onClick={() =>
                                  onSelectRig({
                                    kind: 'ikPole',
                                    armatureId: activeArmature.id,
                                    ikId: c.id,
                                  })
                                }
                                className={`min-h-[32px] px-2.5 rounded-lg text-[11px] font-semibold border ${
                                  poleSel
                                    ? 'bg-amber-500 text-slate-950 border-amber-400'
                                    : 'bg-pink-500/15 border-pink-400/40 text-pink-200'
                                }`}
                              >
                                Pole
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => onUpdateConstraint(c.id, { enabled: !c.enabled })}
                              className={`min-h-[32px] px-2.5 rounded-lg text-[11px] font-semibold ${
                                c.enabled
                                  ? 'bg-emerald-500 text-slate-950'
                                  : 'bg-[#181c24] text-slate-400 border border-white/10'
                              }`}
                            >
                              {c.enabled ? 'ON' : 'OFF'}
                            </button>
                          </div>
                        </div>
                        {c.enabled && (
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-1">
                            <label className="flex items-center gap-2 text-xs text-slate-300">
                              <span className="w-16 shrink-0">Influence</span>
                              <input
                                type="range"
                                min={0}
                                max={1}
                                step={0.05}
                                value={c.influence}
                                onChange={(e) =>
                                  onUpdateConstraint(c.id, {
                                    influence: parseFloat(e.target.value),
                                  })
                                }
                                className="touch-slider flex-1"
                              />
                              <span className="w-9 text-right font-mono-num">
                                {Math.round(c.influence * 100)}%
                              </span>
                            </label>
                            <label className="flex items-center gap-2 text-xs text-slate-300">
                              <span className="w-16 shrink-0">Chain</span>
                              <input
                                type="range"
                                min={1}
                                max={6}
                                step={1}
                                value={ik.chainLength}
                                onChange={(e) =>
                                  onUpdateConstraint(c.id, {
                                    ik: { ...ik, chainLength: parseInt(e.target.value, 10) },
                                  })
                                }
                                className="touch-slider flex-1"
                              />
                              <span className="w-9 text-right font-mono-num">{ik.chainLength}</span>
                            </label>
                          </div>
                        )}
                      </div>
                    );
                  });
                }
                return (
                  <div className="py-4 px-3 rounded-xl bg-[#181c24] border border-dashed border-white/10 text-center text-xs text-slate-400">
                    Belum ada IK Constraint pada rig ini. Tambahkan lewat{' '}
                    <strong className="text-amber-300">Tab Constraint → Rig / Bone (IK)</strong>.
                  </div>
                );
              })()}
            </div>
          )}

          {/* ANIMATION SUB-TAB */}
          {subTab === 'anim' && (
            <div className="p-3 rounded-xl bg-[#222630] border border-white/10 space-y-2.5">
              <div className="flex items-center justify-between gap-2 text-[11px] pb-2 border-b border-white/10">
                <span className="text-emerald-300 font-semibold">
                  Sinkron dengan Timeline Scene (preview-only)
                </span>
                {onOpenAnimTab && (
                  <button
                    type="button"
                    onClick={onOpenAnimTab}
                    className="min-h-[26px] px-2 rounded-md bg-white/5 hover:bg-white/10 border border-white/10 text-slate-200 font-semibold"
                  >
                    Buka Timeline →
                  </button>
                )}
              </div>
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <div className="flex items-center gap-1.5 flex-wrap">
                  {activeArmature.animations.map((clip) => (
                    <button
                      key={clip.id}
                      type="button"
                      onClick={() => onSelectClip(clip.id)}
                      className={`min-h-[34px] px-3 rounded-lg text-xs font-semibold border ${
                        activeClip?.id === clip.id
                          ? 'bg-amber-500/20 border-amber-400 text-amber-200'
                          : 'bg-[#181c24] border-white/10 text-slate-300'
                      }`}
                    >
                      {clip.name}
                    </button>
                  ))}
                  <button
                    type="button"
                    onClick={onCreateNewClip}
                    className="min-h-[34px] px-2.5 rounded-lg bg-[#181c24] border border-white/10 text-xs text-slate-200 flex items-center gap-1"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Clip</span>
                  </button>
                </div>

                {activeClip && (
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={onTogglePlay}
                      className={`min-h-[36px] px-3.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 ${
                        rigPlaying
                          ? 'bg-red-500 text-white'
                          : 'bg-emerald-500 text-slate-950'
                      }`}
                    >
                      {rigPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                      <span>{rigPlaying ? 'Pause' : 'Play'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={onAddKeyframe}
                      className="min-h-[36px] px-3 rounded-lg bg-sky-500 hover:bg-sky-400 text-slate-950 text-xs font-semibold flex items-center gap-1.5"
                    >
                      <KeyRound className="w-3.5 h-3.5" />
                      <span>+ Key Pose</span>
                    </button>
                  </div>
                )}
              </div>

              {activeClip && (
                <>
                  {/* Timeline Scrubber with Keyframe Diamonds */}
                  <div className="space-y-1">
                    <div className="flex items-center justify-between text-[11px] text-slate-400 font-mono-num">
                      <span>t = {rigTime.toFixed(2)}s</span>
                      <span>durasi = {activeClip.duration.toFixed(2)}s</span>
                    </div>
                    <div className="relative pt-1 pb-2">
                      <input
                        type="range"
                        min={0}
                        max={activeClip.duration}
                        step={0.02}
                        value={Math.min(activeClip.duration, rigTime)}
                        onChange={(e) => onScrubTime(parseFloat(e.target.value))}
                        className="touch-slider w-full"
                      />
                      <div className="relative h-3 mt-1">
                        {activeClip.keyframes.map((kf) => {
                          const pct = Math.max(
                            0,
                            Math.min(100, (kf.time / Math.max(0.05, activeClip.duration)) * 100)
                          );
                          const isNear = Math.abs(kf.time - rigTime) < 0.04;
                          return (
                            <button
                              key={kf.id}
                              type="button"
                              title={`Keyframe ${kf.time.toFixed(2)}s`}
                              onClick={() => onScrubTime(kf.time)}
                              style={{ left: `${pct}%` }}
                              className={`absolute top-0.5 -translate-x-1/2 w-2.5 h-2.5 rotate-45 border ${
                                isNear
                                  ? 'bg-amber-400 border-white scale-125'
                                  : 'bg-sky-400 border-slate-900'
                              }`}
                            />
                          );
                        })}
                      </div>
                    </div>
                  </div>

                  {/* Loop / Interpolation / Delete nearest keyframe */}
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() =>
                          onUpdateArmature(
                            {
                              ...activeArmature,
                              animations: activeArmature.animations.map((c) =>
                                c.id === activeClip.id ? { ...c, loop: !c.loop } : c
                              ),
                            },
                            true
                          )
                        }
                        className={`min-h-[32px] px-2.5 rounded-lg text-[11px] font-semibold border ${
                          activeClip.loop
                            ? 'bg-amber-500/20 border-amber-400 text-amber-200'
                            : 'bg-[#181c24] border-white/10 text-slate-400'
                        }`}
                      >
                        Loop: {activeClip.loop ? 'ON' : 'OFF'}
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          onUpdateArmature(
                            {
                              ...activeArmature,
                              animations: activeArmature.animations.map((c) =>
                                c.id === activeClip.id
                                  ? {
                                      ...c,
                                      interpolation:
                                        c.interpolation === 'smooth' ? 'linear' : 'smooth',
                                    }
                                  : c
                              ),
                            },
                            true
                          )
                        }
                        className="min-h-[32px] px-2.5 rounded-lg bg-[#181c24] border border-white/10 text-[11px] font-semibold text-slate-200 capitalize"
                      >
                        Interp: {activeClip.interpolation}
                      </button>
                    </div>
                    {(() => {
                      const nearKf = activeClip.keyframes.find(
                        (k) => Math.abs(k.time - rigTime) < 0.06
                      );
                      if (!nearKf) return null;
                      return (
                        <button
                          type="button"
                          onClick={() => onDeleteKeyframe(nearKf.id)}
                          className="min-h-[32px] px-2.5 rounded-lg bg-red-500/15 text-red-300 text-[11px] font-semibold flex items-center gap-1"
                        >
                          <Trash2 className="w-3 h-3" />
                          <span>Hapus Key</span>
                        </button>
                      );
                    })()}
                  </div>
                </>
              )}
            </div>
          )}
          </Tabs>
        </>
      )}
    </div>
  );
};
