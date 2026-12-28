import React, { useState } from 'react';
import {
  Activity,
  Anchor,
  Bone,
  Check,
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
  onSetRestPose: () => void;
  onSnapIKToPose: () => void;
  onSelectRig: (sel: RigSelection) => void;
  onSelectObject?: (id: string) => void;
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
  onSetRestPose,
  onSnapIKToPose,
  onSelectRig,
  onSelectObject,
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
  const boundArmatureId =
    armCfg.enabled && armCfg.armatureId && armatures.some((a) => a.id === armCfg.armatureId)
      ? armCfg.armatureId
      : null;

  const selectedBoneRef =
    rigSelection?.kind === 'bone'
      ? { armatureId: rigSelection.armatureId, boneId: rigSelection.boneId }
      : null;

  // Rig Panel only exposes a rig when a bone/IK handle is selected OR the active object is bound to one.
  const displayArmature = React.useMemo(() => {
    if (rigSelection) {
      return armatures.find((a) => a.id === rigSelection.armatureId) ?? activeArmature;
    }
    if (boundArmatureId) {
      return armatures.find((a) => a.id === boundArmatureId);
    }
    return undefined;
  }, [armatures, activeArmature, rigSelection, boundArmatureId]);

  const isActiveBound = Boolean(
    displayArmature && armCfg.enabled && armCfg.armatureId === displayArmature.id
  );

  const selectedBone =
    displayArmature &&
    selectedBoneRef &&
    selectedBoneRef.armatureId === displayArmature.id
      ? displayArmature.bones.find((b) => b.id === selectedBoneRef.boneId)
      : undefined;

  const parentBone = selectedBone?.parentId && displayArmature
    ? displayArmature.bones.find((b) => b.id === selectedBone.parentId)
    : undefined;

  const activeClip: SkeletalAnimationClip | undefined =
    displayArmature?.animations.find((c) => c.id === displayArmature.activeAnimationId) ??
    displayArmature?.animations[0];

  // Build depth-annotated bone list:
  // - When a bone is selected: show ONLY that bone and its children/descendants.
  // - Otherwise when the active object is bound to a rig: show that bound rig's bones.
  const boneList = React.useMemo(() => {
    if (!displayArmature) return [];
    if (!selectedBone && !isActiveBound && rigSelection?.kind !== 'ikTarget' && rigSelection?.kind !== 'ikPole') {
      return [];
    }
    const byParent = new Map<string | null, typeof displayArmature.bones>();
    const validIds = new Set(displayArmature.bones.map((b) => b.id));
    for (const b of displayArmature.bones) {
      const pid = b.parentId && validIds.has(b.parentId) ? b.parentId : null;
      if (!byParent.has(pid)) byParent.set(pid, []);
      byParent.get(pid)!.push(b);
    }
    const out: { bone: (typeof displayArmature.bones)[number]; depth: number }[] = [];
    const walkBone = (bone: (typeof displayArmature.bones)[number], depth: number) => {
      out.push({ bone, depth });
      for (const child of byParent.get(bone.id) ?? []) {
        walkBone(child, Math.min(depth + 1, 5));
      }
    };
    if (selectedBone) {
      walkBone(selectedBone, 0);
    } else {
      for (const root of byParent.get(null) ?? []) {
        walkBone(root, 0);
      }
    }
    return out;
  }, [displayArmature, selectedBone, isActiveBound, rigSelection]);

  const getBoneRoleInIK = React.useCallback(
    (
      boneId: string,
      ik: { effectorBoneId: string; chainLength: number; childBoneId?: string | null }
    ): 'effector' | 'child' | 'chain' | null => {
      if (ik.effectorBoneId === boneId) return 'effector';
      if (ik.childBoneId && ik.childBoneId === boneId) return 'child';
      if (!displayArmature) return null;
      const boneMap = new Map(displayArmature.bones.map((b) => [b.id, b]));
      const steps = Math.max(1, Math.round(ik.chainLength || 2));
      let cur = boneMap.get(ik.effectorBoneId);
      const visited = new Set<string>();
      for (let i = 0; i < steps && cur; i++) {
        if (visited.has(cur.id)) break;
        visited.add(cur.id);
        if (cur.id === boneId) return i === 0 ? 'effector' : 'chain';
        cur = cur.parentId ? boneMap.get(cur.parentId) : undefined;
      }
      return null;
    },
    [displayArmature]
  );

  const filteredIkConstraints = React.useMemo(() => {
    if (!displayArmature) return [];
    return constraints.filter((c) => {
      if (c.kind !== 'ik' || c.ownerKind !== 'bone' || !c.ik) return false;
      if (c.ownerId !== displayArmature.id) return false;
      if (selectedBone) {
        return (
          getBoneRoleInIK(selectedBone.id, {
            effectorBoneId: c.ownerBoneId ?? '',
            chainLength: c.ik.chainLength,
            childBoneId: c.ik.childBoneId,
          }) !== null
        );
      }
      if (rigSelection?.kind === 'ikTarget' || rigSelection?.kind === 'ikPole') {
        return c.id === rigSelection.ikId;
      }
      if (isActiveBound) return true;
      return false;
    });
  }, [constraints, displayArmature, selectedBone, rigSelection, isActiveBound, getBoneRoleInIK]);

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

      {armatures.length === 0 || !displayArmature ? (
        <div className="py-5 px-4 rounded-xl bg-[#111318] border border-white/10 text-center text-xs text-slate-400 space-y-1.5">
          <div className="text-slate-200 font-semibold">
            {armatures.length === 0
              ? 'Belum ada Armature / Rig di scene.'
              : 'Tidak ada bone terpilih atau objek yang terikat rig.'}
          </div>
          <div>
            {armatures.length === 0 ? (
              <>
                Ketuk <strong className="text-amber-300">Mannequin + Rig (T-Pose)</strong> untuk mesh uji dengan IK, atau{' '}
                <strong className="text-sky-300">Bind Humanoid ke Objek</strong> untuk memasang rig ke objek aktif.
              </>
            ) : (
              <>
                Pilih salah satu <strong className="text-amber-300">bone di viewport</strong> atau pilih objek yang sudah terikat (bind) ke armature.
              </>
            )}
          </div>
        </div>
      ) : (
        <>
          {/* Armature Header & Quick Controls */}
          <div className="p-2.5 rounded-xl bg-[#222630] border border-white/10 space-y-2.5">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div className="flex items-center gap-1.5 flex-wrap">
                <span className="min-h-[34px] px-3 rounded-lg text-xs font-semibold border bg-amber-500/20 border-amber-400 text-amber-200 flex items-center gap-1.5">
                  <Bone className="w-3.5 h-3.5" />
                  <span>{selectedBone ? selectedBone.name : displayArmature.name}</span>
                </span>
                {isActiveBound && activeObject && (
                  <span className="text-[11px] px-2 py-1 rounded-md bg-sky-500/15 border border-sky-400/30 text-sky-200">
                    Bind: {activeObject.name}
                  </span>
                )}
              </div>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  title="Tampilkan / sembunyikan tulang"
                  onClick={() =>
                    onUpdateArmature({ ...displayArmature, visible: !displayArmature.visible }, true)
                  }
                  className="min-w-[34px] min-h-[34px] rounded-lg bg-[#181c24] text-slate-300 flex items-center justify-center"
                >
                  {displayArmature.visible ? <Eye className="w-4 h-4" /> : <EyeOff className="w-4 h-4 text-slate-500" />}
                </button>
                <button
                  type="button"
                  title="Hapus Armature"
                  onClick={() => onDeleteArmature(displayArmature.id)}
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
                  onUpdateArmature({ ...displayArmature, poseMode: !displayArmature.poseMode }, true)
                }
                className={`min-h-[36px] px-3 rounded-lg text-xs font-semibold border ${
                  displayArmature.poseMode
                    ? 'bg-emerald-500/20 border-emerald-400 text-emerald-200'
                    : 'bg-[#181c24] border-white/10 text-slate-300'
                }`}
              >
                Pose Mode: {displayArmature.poseMode ? 'ON' : 'OFF'}
              </button>
              <button
                type="button"
                onClick={() =>
                  onUpdateArmature({ ...displayArmature, xRay: !displayArmature.xRay }, true)
                }
                className={`min-h-[36px] px-3 rounded-lg text-xs font-semibold border ${
                  displayArmature.xRay
                    ? 'bg-sky-500/20 border-sky-400 text-sky-200'
                    : 'bg-[#181c24] border-white/10 text-slate-300'
                }`}
              >
                X-Ray: {displayArmature.xRay ? 'ON' : 'OFF'}
              </button>
              <button
                type="button"
                onClick={() =>
                  onUpdateArmature(
                    { ...displayArmature, showWeights: !displayArmature.showWeights },
                    true
                  )
                }
                className={`min-h-[36px] px-3 rounded-lg text-xs font-semibold border ${
                  displayArmature.showWeights
                    ? 'bg-violet-500/25 border-violet-400 text-violet-200'
                    : 'bg-[#181c24] border-white/10 text-slate-300'
                }`}
              >
                Weight Map: {displayArmature.showWeights ? 'ON' : 'OFF'}
              </button>
              {activeObject && (
                <button
                  type="button"
                  onClick={() => onBindArmatureToActive(displayArmature.id)}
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
                title="Kembalikan tulang ke Rest Pose"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Rest Pose</span>
              </button>
              <button
                type="button"
                onClick={onSetRestPose}
                className="min-h-[36px] px-2.5 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-400/50 text-xs font-semibold text-emerald-200 flex items-center gap-1"
                title="Jadikan pose saat ini sebagai Rest Pose baru"
              >
                <Check className="w-3.5 h-3.5" />
                <span>Set Rest Pose</span>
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
              { id: 'bones', label: 'Bones', badge: boneList.length, icon: <Bone className="w-3.5 h-3.5" /> },
              { id: 'ik', label: 'IK', badge: filteredIkConstraints.filter((c) => c.enabled).length, icon: <Crosshair className="w-3.5 h-3.5" /> },
              { id: 'anim', label: 'Anim', badge: displayArmature.animations.length, icon: <Activity className="w-3.5 h-3.5" /> },
            ]}
          >

          {/* BONES SUB-TAB */}
          {subTab === 'bones' && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
              <div className="p-2 rounded-xl bg-[#111318] border border-white/10 max-h-[190px] overflow-y-auto space-y-1">
                {boneList.length === 0 ? (
                  <p className="text-xs text-slate-400 p-2">
                    Pilih bone di viewport atau bind objek ke rig untuk melihat hierarki bone.
                  </p>
                ) : (
                  boneList.map(({ bone, depth }) => {
                    const isSel =
                      rigSelection?.kind === 'bone' &&
                      rigSelection.armatureId === displayArmature.id &&
                      rigSelection.boneId === bone.id;
                    return (
                      <button
                        key={bone.id}
                        type="button"
                        onClick={() =>
                          onSelectRig({
                            kind: 'bone',
                            armatureId: displayArmature.id,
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
                  })
                )}
              </div>

              <div className="p-3 rounded-xl bg-[#222630] border border-white/10 space-y-2.5">
                {!selectedBone ? (
                  <p className="text-xs text-slate-400">
                    Ketuk salah satu tulang di daftar atau langsung di viewport 3D untuk mengedit bentuk atau memutar bone.
                  </p>
                ) : (
                  <>
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span className="text-xs font-semibold text-amber-200 truncate">
                          {selectedBone.name}
                        </span>
                        {parentBone && (
                          <button
                            type="button"
                            onClick={() =>
                              onSelectRig({
                                kind: 'bone',
                                armatureId: displayArmature.id,
                                boneId: parentBone.id,
                              })
                            }
                            className="min-h-[24px] px-1.5 rounded bg-[#181c24] border border-white/10 text-[10px] text-slate-300 hover:text-amber-200"
                            title={`Pilih parent: ${parentBone.name}`}
                          >
                            ↑ {parentBone.name}
                          </button>
                        )}
                      </div>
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
                                ...displayArmature,
                                bones: displayArmature.bones.map((b) =>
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
                                  ...displayArmature,
                                  bones: displayArmature.bones.map((b) =>
                                    b.id === selectedBone.id ? { ...b, poseRotation: nextRot } : b
                                  ),
                                },
                                false
                              );
                            }}
                            onPointerUp={() => onUpdateArmature(displayArmature, true)}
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
                if (filteredIkConstraints.length > 0 && onUpdateConstraint) {
                  return filteredIkConstraints.map((c) => {
                    const ik = c.ik!;
                    const targetSel =
                      rigSelection?.kind === 'ikTarget' &&
                      rigSelection.armatureId === displayArmature.id &&
                      rigSelection.ikId === c.id;
                    const poleSel =
                      rigSelection?.kind === 'ikPole' &&
                      rigSelection.armatureId === displayArmature.id &&
                      rigSelection.ikId === c.id;
                    const boneRole = selectedBone
                      ? getBoneRoleInIK(selectedBone.id, {
                          effectorBoneId: c.ownerBoneId ?? '',
                          chainLength: ik.chainLength,
                          childBoneId: ik.childBoneId,
                        })
                      : null;
                    return (
                      <div
                        key={c.id}
                        className="p-2.5 rounded-xl bg-[#222630] border border-white/10 space-y-2"
                      >
                        <div className="flex items-center justify-between gap-2 flex-wrap">
                          <div className="flex items-center gap-1.5 min-w-0">
                            <span className="text-xs font-semibold text-slate-100 truncate">
                              {c.name}
                            </span>
                            {boneRole && (
                              <span
                                className={`shrink-0 px-1.5 py-0.5 rounded text-[9px] font-bold uppercase tracking-wide border ${
                                  boneRole === 'effector'
                                    ? 'bg-amber-500/20 border-amber-400/50 text-amber-200'
                                    : boneRole === 'child'
                                    ? 'bg-cyan-500/20 border-cyan-400/50 text-cyan-200'
                                    : 'bg-sky-500/20 border-sky-400/50 text-sky-200'
                                }`}
                              >
                                {boneRole === 'effector'
                                  ? 'Effector'
                                  : boneRole === 'child'
                                  ? 'Child'
                                  : 'Chain'}
                              </span>
                            )}
                          </div>
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <button
                              type="button"
                              onClick={() => {
                                const emptyId = ik.targetObjectId ?? c.targetObjectId;
                                if (emptyId && onSelectObject) {
                                  onSelectObject(emptyId);
                                } else {
                                  onSelectRig({
                                    kind: 'ikTarget',
                                    armatureId: displayArmature.id,
                                    ikId: c.id,
                                  });
                                }
                              }}
                              className={`min-h-[32px] px-2.5 rounded-lg text-[11px] font-semibold border ${
                                targetSel
                                  ? 'bg-amber-500 text-slate-950 border-amber-400'
                                  : 'bg-cyan-500/15 border-cyan-400/40 text-cyan-200'
                              }`}
                            >
                              {ik.targetObjectId ? 'Target Empty' : 'Target'}
                            </button>
                            {ik.polePos && (
                              <button
                                type="button"
                                onClick={() => {
                                  const poleEmptyId = ik.poleObjectId;
                                  if (poleEmptyId && onSelectObject) {
                                    onSelectObject(poleEmptyId);
                                  } else {
                                    onSelectRig({
                                      kind: 'ikPole',
                                      armatureId: displayArmature.id,
                                      ikId: c.id,
                                    });
                                  }
                                }}
                                className={`min-h-[32px] px-2.5 rounded-lg text-[11px] font-semibold border ${
                                  poleSel
                                    ? 'bg-amber-500 text-slate-950 border-amber-400'
                                    : 'bg-pink-500/15 border-pink-400/40 text-pink-200'
                                }`}
                              >
                                {ik.poleObjectId ? 'Pole Empty' : 'Pole'}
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
                  {displayArmature.animations.map((clip) => (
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
                              ...displayArmature,
                              animations: displayArmature.animations.map((c) =>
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
                              ...displayArmature,
                              animations: displayArmature.animations.map((c) =>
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
