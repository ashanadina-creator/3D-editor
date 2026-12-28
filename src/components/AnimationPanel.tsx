import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  ArrowLeftRight,
  Bone,
  Camera,
  Check,
  ChevronDown,
  ChevronRight,
  Clapperboard,
  Film,
  Hash,
  KeyRound,
  Layers,
  Move3d,
  Palette,
  Pause,
  Pencil,
  Play,
  Plus,
  RotateCcw,
  SkipBack,
  SkipForward,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import {
  AnimatableColor,
  AnimatableTextBox,
  AnimatableToggle,
} from './AnimatableValue';
import { Tabs } from './Tabs';
import {
  ANIMATION_EASINGS,
  ActionStripOverlap,
  addClipRefToAction,
  applyActiveActionToTracks,
  buildEasingSvgPath,
  createObjectClip,
  createSceneAction,
  deleteObjectClip,
  deleteSceneAction,
  detectActionOverlaps,
  ensureActionModel,
  evaluateBlendSpaceCursor,
  evaluateBlendSpaceWeights,
  getActiveObjectClip,
  getActiveSceneAction,
  getClipBaseDuration,
  getObjectClips,
  getTrackOwnerObjectId,
  removeClipRefFromAction,
  renameObjectClip,
  renameSceneAction,
  resetActionBlendSpace,
  selectObjectClip,
  selectSceneAction,
  updateActionClipRef,
  upsertActionBlendSpace,
} from '../engine/animationEngine';
import {
  ActionBlendSpace1D,
  AnimationEasing,
  AnimationTrack,
  ArmatureData,
  BlendSpace1DCurve,
  ObjectAnimationClip,
  SceneActionClipRef,
  SceneActionItem,
  SceneAnimationState,
  SceneObject,
} from '../engine/types';

interface AnimationPanelProps {
  animation: SceneAnimationState;
  playing: boolean;
  time: number;
  objects: SceneObject[];
  activeObject: SceneObject | undefined;
  armatures: ArmatureData[];
  activeArmatureId: string | null;
  onUpdateAnimation: (next: SceneAnimationState) => void;
  onTogglePlay: () => void;
  onScrubTime: (time: number) => void;
  onResetPreview: () => void;
  onKeyframeObject: () => void;
  onKeyframeMaterial: () => void;
  onKeyframeModifier: () => void;
  onKeyframeCamera: () => void;
  onKeyframeArmature: () => void;
  onSelectRigClip: (armatureId: string, clipId: string) => void;
  onAddArmatureTrack: (armatureId: string) => void;
  onOpenRigTab: () => void;
  onApplyPreset: (
    preset:
      | 'turntable'
      | 'bounce'
      | 'float'
      | 'materialPulse'
      | 'cameraOrbit'
      | 'mannequinWalk'
  ) => void;
  onDeleteTrack: (trackId: string) => void;
  onDeleteKeyframe: (trackId: string, keyframeId: string) => void;
  onClearAllTracks: () => void;
  showViewportAnimSlider?: boolean;
  onToggleViewportAnimSlider?: (show: boolean) => void;
}

type MainTab = 'action' | 'animasi';
type AnimSubTab = 'timeline' | 'skeletal' | 'presets' | 'curves';

const SPEED_OPTIONS = [0.25, 0.5, 1, 1.5, 2];
const FPS_OPTIONS: (12 | 24 | 30 | 60)[] = [12, 24, 30, 60];
const DURATION_OPTIONS = [1.5, 2, 3, 4, 5, 6, 8, 10, 12, 16, 20];

const trackIcon = (kind: AnimationTrack['kind']) => {
  switch (kind) {
    case 'armature':
      return <Bone className="w-3.5 h-3.5 shrink-0" />;
    case 'object':
      return <Move3d className="w-3.5 h-3.5 shrink-0" />;
    case 'material':
      return <Palette className="w-3.5 h-3.5 shrink-0" />;
    case 'modifier':
      return <SlidersHorizontal className="w-3.5 h-3.5 shrink-0" />;
    case 'camera':
      return <Camera className="w-3.5 h-3.5 shrink-0" />;
    case 'property':
      return <Hash className="w-3.5 h-3.5 shrink-0" />;
  }
};

const shortTrackLabel = (track: AnimationTrack, isObjectScoped: boolean) => {
  if (!isObjectScoped) return track.name;
  switch (track.kind) {
    case 'object':
      return 'Transform';
    case 'material':
      return 'Material';
    case 'modifier':
      return 'Modifier';
    case 'armature':
      return 'Pose / Rig';
    case 'camera':
      return 'Kamera';
    case 'property':
      return track.name.includes('·')
        ? track.name.split('·').slice(1).join('·').trim()
        : track.name;
  }
};

interface TrackChannelKeyPoint {
  id: string;
  time: number;
  valueText: string;
  changed: boolean;
}

interface TrackChannelRow {
  id: string;
  label: string;
  color: string;
  currentValue: string;
  keys: TrackChannelKeyPoint[];
}

const RAD_TO_DEG = 180 / Math.PI;

const fmtNum = (n: number | undefined, digits = 2): string =>
  n !== undefined && Number.isFinite(n) ? n.toFixed(digits) : '—';

const fmtDeg = (rad: number | undefined): string =>
  rad !== undefined && Number.isFinite(rad) ? `${(rad * RAD_TO_DEG).toFixed(0)}°` : '—';

function getNearestValueAtTime<T>(
  samples: { time: number; val: T }[],
  time: number,
  interpolate?: (a: T, b: T, alpha: number) => T
): T | undefined {
  if (samples.length === 0) return undefined;
  if (time <= samples[0].time) return samples[0].val;
  const last = samples[samples.length - 1];
  if (time >= last.time) return last.val;
  for (let i = 0; i < samples.length - 1; i++) {
    const a = samples[i];
    const b = samples[i + 1];
    if (time >= a.time && time <= b.time) {
      if (interpolate) {
        const span = Math.max(1e-6, b.time - a.time);
        return interpolate(a.val, b.val, (time - a.time) / span);
      }
      return Math.abs(time - a.time) <= Math.abs(b.time - time) ? a.val : b.val;
    }
  }
  return last.val;
}

function getTrackChannelRows(
  tr: AnimationTrack,
  armatures: ArmatureData[],
  time: number
): TrackChannelRow[] {
  const sortedKfs = [...tr.keyframes].sort((a, b) => a.time - b.time);

  const buildNumericRow = (
    id: string,
    label: string,
    color: string,
    extract: (kf: AnimationTrack['keyframes'][number]) => number | undefined,
    format: (v: number) => string,
    tol = 1e-3
  ): TrackChannelRow | null => {
    const samples: { id: string; time: number; val: number }[] = [];
    for (const kf of sortedKfs) {
      const v = extract(kf);
      if (v !== undefined && Number.isFinite(v)) {
        samples.push({ id: kf.id, time: kf.time, val: v });
      }
    }
    if (samples.length === 0) return null;
    const keys: TrackChannelKeyPoint[] = samples.map((s, idx) => ({
      id: `${id}-${s.id}`,
      time: s.time,
      valueText: format(s.val),
      changed: idx === 0 ? true : Math.abs(s.val - samples[idx - 1].val) > tol,
    }));
    const cur = getNearestValueAtTime(samples, time, (a, b, alpha) => a + (b - a) * alpha);
    return { id, label, color, currentValue: cur !== undefined ? format(cur) : '—', keys };
  };

  const rows: TrackChannelRow[] = [];

  if (tr.kind === 'object') {
    const add = (r: TrackChannelRow | null) => {
      if (r) rows.push(r);
    };
    add(buildNumericRow('pos-x', 'Pos X', '#f87171', (k) => k.object?.posOffset?.[0], (v) => fmtNum(v)));
    add(buildNumericRow('pos-y', 'Pos Y', '#4ade80', (k) => k.object?.posOffset?.[1], (v) => fmtNum(v)));
    add(buildNumericRow('pos-z', 'Pos Z', '#60a5fa', (k) => k.object?.posOffset?.[2], (v) => fmtNum(v)));
    add(buildNumericRow('rot-x', 'Rot X', '#fb7185', (k) => k.object?.rotation?.[0], fmtDeg, 1e-3));
    add(buildNumericRow('rot-y', 'Rot Y', '#34d399', (k) => k.object?.rotation?.[1], fmtDeg, 1e-3));
    add(buildNumericRow('rot-z', 'Rot Z', '#38bdf8', (k) => k.object?.rotation?.[2], fmtDeg, 1e-3));
    add(buildNumericRow('scl-x', 'Scale X', '#fca5a5', (k) => k.object?.scale?.[0], (v) => fmtNum(v)));
    add(buildNumericRow('scl-y', 'Scale Y', '#86efac', (k) => k.object?.scale?.[1], (v) => fmtNum(v)));
    add(buildNumericRow('scl-z', 'Scale Z', '#93c5fd', (k) => k.object?.scale?.[2], (v) => fmtNum(v)));

    const visSamples = sortedKfs
      .filter((k) => k.object?.visible !== undefined)
      .map((k) => ({ id: k.id, time: k.time, val: Boolean(k.object?.visible) }));
    if (visSamples.length > 0) {
      const curVis = getNearestValueAtTime(visSamples, time);
      rows.push({
        id: 'vis',
        label: 'Visible',
        color: '#e2e8f0',
        currentValue: curVis === undefined ? '—' : curVis ? 'ON' : 'OFF',
        keys: visSamples.map((s, idx) => ({
          id: `vis-${s.id}`,
          time: s.time,
          valueText: s.val ? 'ON' : 'OFF',
          changed: idx === 0 ? true : s.val !== visSamples[idx - 1].val,
        })),
      });
    }
    return rows;
  }

  if (tr.kind === 'material') {
    const colorSamples = sortedKfs
      .filter((k) => Boolean(k.material?.color))
      .map((k) => ({ id: k.id, time: k.time, val: k.material!.color! }));
    if (colorSamples.length > 0) {
      const curCol = getNearestValueAtTime(colorSamples, time);
      rows.push({
        id: 'mat-color',
        label: 'Color',
        color: curCol ?? '#c084fc',
        currentValue: curCol ?? '—',
        keys: colorSamples.map((s, idx) => ({
          id: `col-${s.id}`,
          time: s.time,
          valueText: s.val,
          changed: idx === 0 ? true : s.val !== colorSamples[idx - 1].val,
        })),
      });
    }
    const rOp = buildNumericRow('mat-op', 'Opacity', '#e879f9', (k) => k.material?.opacity, (v) => fmtNum(v));
    const rRg = buildNumericRow('mat-rg', 'Roughness', '#c084fc', (k) => k.material?.roughness, (v) => fmtNum(v));
    const rMt = buildNumericRow('mat-mt', 'Metalness', '#a78bfa', (k) => k.material?.metalness, (v) => fmtNum(v));
    if (rOp) rows.push(rOp);
    if (rRg) rows.push(rRg);
    if (rMt) rows.push(rMt);
    return rows;
  }

  if (tr.kind === 'modifier') {
    const rSm = buildNumericRow('mod-sm', 'Smooth', '#34d399', (k) => k.modifier?.smoothFactor, (v) => fmtNum(v));
    const rSw = buildNumericRow('mod-sw', 'Shrinkwrap', '#2dd4bf', (k) => k.modifier?.shrinkwrapOffset, (v) => fmtNum(v));
    if (rSm) rows.push(rSm);
    if (rSw) rows.push(rSw);
    return rows;
  }

  if (tr.kind === 'camera') {
    const add = (r: TrackChannelRow | null) => {
      if (r) rows.push(r);
    };
    add(buildNumericRow('cam-px', 'Pos X', '#f87171', (k) => k.camera?.position?.[0], (v) => fmtNum(v)));
    add(buildNumericRow('cam-py', 'Pos Y', '#4ade80', (k) => k.camera?.position?.[1], (v) => fmtNum(v)));
    add(buildNumericRow('cam-pz', 'Pos Z', '#60a5fa', (k) => k.camera?.position?.[2], (v) => fmtNum(v)));
    add(buildNumericRow('cam-tx', 'Target X', '#fda4af', (k) => k.camera?.target?.[0], (v) => fmtNum(v)));
    add(buildNumericRow('cam-ty', 'Target Y', '#bef264', (k) => k.camera?.target?.[1], (v) => fmtNum(v)));
    add(buildNumericRow('cam-tz', 'Target Z', '#7dd3fc', (k) => k.camera?.target?.[2], (v) => fmtNum(v)));
    return rows;
  }

  if (tr.kind === 'armature') {
    const arm = armatures.find((a) => a.id === tr.targetId);
    const clip = arm?.animations.find((c) => c.id === (tr.clipId ?? arm.activeAnimationId));
    if (!arm || !clip) return rows;
    const speed = Math.max(0.1, tr.speed ?? 1);
    const sortedSkel = [...clip.keyframes].sort((a, b) => a.time - b.time);
    const boneIds = new Set<string>();
    for (const sk of sortedSkel) {
      for (const bId of Object.keys(sk.bones ?? {})) {
        boneIds.add(bId);
      }
    }
    for (const bId of boneIds) {
      const bone = arm.bones.find((b) => b.id === bId);
      const bLabel = bone?.name ?? bId;
      const samples = sortedSkel
        .filter((sk) => Boolean(sk.bones?.[bId]))
        .map((sk) => {
          const bv = sk.bones[bId];
          const rot = bv.rotation;
          const pos = bv.position;
          const txt = rot
            ? `${fmtDeg(rot[0])} ${fmtDeg(rot[1])} ${fmtDeg(rot[2])}`
            : pos
            ? `${fmtNum(pos[0], 1)},${fmtNum(pos[1], 1)},${fmtNum(pos[2], 1)}`
            : 'Pose';
          return { id: sk.id, time: sk.time / speed, val: txt };
        });
      if (samples.length === 0) continue;
      const cur = getNearestValueAtTime(samples, time);
      rows.push({
        id: `bone-${bId}`,
        label: bLabel,
        color: '#fbbf24',
        currentValue: cur ?? '—',
        keys: samples.map((s, idx) => ({
          id: `bone-${bId}-${s.id}`,
          time: s.time,
          valueText: s.val,
          changed: idx === 0 ? true : s.val !== samples[idx - 1].val,
        })),
      });
    }
    return rows;
  }

  // Generic property track
  const propSamples = sortedKfs
    .filter((k) => k.property !== undefined)
    .map((k) => {
      const v = k.property!.value;
      const txt =
        typeof v === 'number'
          ? fmtNum(v)
          : typeof v === 'boolean'
          ? v
            ? 'ON'
            : 'OFF'
          : String(v);
      return { id: k.id, time: k.time, val: txt };
    });
  if (propSamples.length > 0) {
    const cur = getNearestValueAtTime(propSamples, time);
    rows.push({
      id: 'prop-val',
      label: 'Nilai',
      color: tr.color,
      currentValue: cur ?? '—',
      keys: propSamples.map((s, idx) => ({
        id: `prop-${s.id}`,
        time: s.time,
        valueText: s.val,
        changed: idx === 0 ? true : s.val !== propSamples[idx - 1].val,
      })),
    });
  }
  return rows;
}

interface TransportHeaderProps {
  animation: SceneAnimationState;
  playing: boolean;
  time: number;
  duration: number;
  showAutoKey?: boolean;
  onUpdateAnimation: (next: SceneAnimationState) => void;
  onTogglePlay: () => void;
  onScrubTime: (t: number) => void;
  onResetPreview: () => void;
  onDurationChange: (dur: number) => void;
}

const TransportHeader: React.FC<TransportHeaderProps> = ({
  animation,
  playing,
  time,
  duration,
  showAutoKey = true,
  onUpdateAnimation,
  onTogglePlay,
  onScrubTime,
  onResetPreview,
  onDurationChange,
}) => {
  const cycleSpeed = () => {
    const idx = SPEED_OPTIONS.indexOf(animation.speed);
    const next = SPEED_OPTIONS[(idx + 1) % SPEED_OPTIONS.length];
    onUpdateAnimation({ ...animation, speed: next });
  };

  const cycleFps = () => {
    const idx = FPS_OPTIONS.indexOf(animation.fps);
    const next = FPS_OPTIONS[(idx + 1) % FPS_OPTIONS.length];
    onUpdateAnimation({ ...animation, fps: next });
  };

  return (
    <div className="p-2 rounded-xl bg-[#20242e] border border-white/10 flex items-center justify-between gap-2 flex-wrap">
      <div className="flex items-center gap-1">
        <button
          type="button"
          onClick={() => onScrubTime(0)}
          aria-label="Ke awal timeline"
          className="min-w-[34px] min-h-[34px] rounded-lg bg-[#151820] hover:bg-[#2a303d] text-slate-200 flex items-center justify-center"
        >
          <SkipBack className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          onClick={onTogglePlay}
          aria-label={playing ? 'Pause' : 'Play'}
          className={`min-h-[34px] px-3.5 rounded-lg text-xs font-bold flex items-center gap-1.5 transition-colors ${
            playing
              ? 'bg-red-500 hover:bg-red-400 text-white'
              : 'bg-emerald-500 hover:bg-emerald-400 text-slate-950'
          }`}
        >
          {playing ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
          <span>{playing ? 'Pause' : 'Play'}</span>
        </button>
        <button
          type="button"
          onClick={() => onScrubTime(duration)}
          aria-label="Ke akhir timeline"
          className="min-w-[34px] min-h-[34px] rounded-lg bg-[#151820] hover:bg-[#2a303d] text-slate-200 flex items-center justify-center"
        >
          <SkipForward className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          onClick={onResetPreview}
          title="Kembalikan preview ke pose asal"
          aria-label="Reset preview"
          className="min-w-[34px] min-h-[34px] rounded-lg bg-[#151820] hover:bg-[#2a303d] text-slate-300 flex items-center justify-center"
        >
          <RotateCcw className="w-3.5 h-3.5" />
        </button>
      </div>

      <div className="flex items-center gap-1 flex-wrap">
        <button
          type="button"
          onClick={() => onUpdateAnimation({ ...animation, loop: !animation.loop })}
          className={`min-h-[30px] px-2 rounded-lg text-[11px] font-semibold border ${
            animation.loop
              ? 'bg-amber-500/20 border-amber-400/70 text-amber-200'
              : 'bg-[#151820] border-white/10 text-slate-400'
          }`}
        >
          Loop: {animation.loop ? 'ON' : 'OFF'}
        </button>
        <button
          type="button"
          onClick={cycleSpeed}
          title="Ubah kecepatan playback"
          className="min-h-[30px] px-2 rounded-lg bg-[#151820] border border-white/10 text-[11px] font-semibold font-mono-num text-sky-200"
        >
          {animation.speed}x
        </button>
        <button
          type="button"
          onClick={cycleFps}
          title="Ubah FPS"
          className="min-h-[30px] px-2 rounded-lg bg-[#151820] border border-white/10 text-[11px] font-semibold font-mono-num text-slate-200"
        >
          {animation.fps} fps
        </button>
        {showAutoKey && (
          <button
            type="button"
            onClick={() => onUpdateAnimation({ ...animation, autoKey: !animation.autoKey })}
            title="Rekam keyframe otomatis"
            className={`min-h-[30px] px-2 rounded-lg text-[11px] font-semibold border flex items-center gap-1 ${
              animation.autoKey
                ? 'bg-rose-500/25 border-rose-400 text-rose-200'
                : 'bg-[#151820] border-white/10 text-slate-400'
            }`}
          >
            <span
              className={`w-1.5 h-1.5 rounded-full ${
                animation.autoKey ? 'bg-rose-400 animate-pulse' : 'bg-slate-500'
              }`}
            />
            <span>Auto</span>
          </button>
        )}
        <select
          aria-label="Durasi"
          value={DURATION_OPTIONS.includes(duration) ? duration : Math.round(duration)}
          onChange={(e) => onDurationChange(parseFloat(e.target.value))}
          className="h-[30px] px-1.5 rounded-lg bg-[#151820] border border-white/10 text-[11px] font-mono-num text-slate-100"
        >
          {Array.from(new Set([...DURATION_OPTIONS, Number(duration.toFixed(1))]))
            .sort((a, b) => a - b)
            .map((d) => (
              <option key={d} value={d}>
                {d}s
              </option>
            ))}
        </select>
      </div>
    </div>
  );
};

interface UnifiedTimelineScrubberProps {
  tracks: AnimationTrack[];
  duration: number;
  fps: number;
  time: number;
  defaultEasing: AnimationEasing;
  armatures: ArmatureData[];
  selectedTrackId: string | null;
  isObjectScoped: boolean;
  emptyHint: string;
  onSelectTrack: (trackId: string) => void;
  onScrubTime: (time: number) => void;
  onToggleMute?: (trackId: string) => void;
  onDeleteTrack?: (trackId: string) => void;
  onDeleteKeyframe?: (trackId: string, kfId: string) => void;
}

/**
 * Single unified, tall Blender-style timeline slider & dope sheet.
 * Combines frame/time ruler, summary keyframe row, gridded per-channel keyframe lanes,
 * and direct pointer-capture scrubbing in one cohesive control.
 */
const UnifiedTimelineScrubber: React.FC<UnifiedTimelineScrubberProps> = ({
  tracks,
  duration,
  fps,
  time,
  defaultEasing,
  armatures,
  selectedTrackId,
  isObjectScoped,
  emptyHint,
  onSelectTrack,
  onScrubTime,
  onToggleMute,
  onDeleteTrack,
  onDeleteKeyframe,
}) => {
  const trackAreaRef = useRef<HTMLDivElement | null>(null);
  const draggingRef = useRef(false);
  const [expandedTrackIds, setExpandedTrackIds] = useState<Set<string>>(() => new Set());

  const toggleExpandTrack = (trackId: string) => {
    setExpandedTrackIds((prev) => {
      const next = new Set(prev);
      if (next.has(trackId)) next.delete(trackId);
      else next.add(trackId);
      return next;
    });
  };

  const trackChannelMap = useMemo(() => {
    const map = new Map<string, TrackChannelRow[]>();
    for (const tr of tracks) {
      if (expandedTrackIds.has(tr.id)) {
        map.set(tr.id, getTrackChannelRows(tr, armatures, time));
      }
    }
    return map;
  }, [tracks, armatures, time, expandedTrackIds]);

  const safeDur = Math.max(0.2, duration);
  const playheadPct = Math.max(0, Math.min(100, (time / safeDur) * 100));
  const currentFrame = Math.round(time * fps);
  const totalFrames = Math.round(safeDur * fps);

  const majorTicks = useMemo(() => {
    const count = 6;
    return Array.from({ length: count }).map((_, i) => {
      const pct = (i / (count - 1)) * 100;
      const sec = (safeDur * i) / (count - 1);
      const frm = Math.round(sec * fps);
      return { pct, sec, frm };
    });
  }, [safeDur, fps]);

  const minorTicks = useMemo(() => {
    const count = 24;
    return Array.from({ length: count + 1 }).map((_, i) => (i / count) * 100);
  }, []);

  // Deduplicated summary keyframe positions across all visible tracks (Blender summary bar)
  const summaryKeys = useMemo(() => {
    const map = new Map<number, { time: number; color: string; count: number }>();
    for (const tr of tracks) {
      if (tr.muted) continue;
      for (const kf of tr.keyframes) {
        const bucket = Math.round(kf.time * 25);
        const existing = map.get(bucket);
        if (existing) {
          existing.count += 1;
        } else {
          map.set(bucket, { time: kf.time, color: tr.color, count: 1 });
        }
      }
    }
    return Array.from(map.values());
  }, [tracks]);

  const scrubFromClientX = (clientX: number) => {
    const el = trackAreaRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    if (rect.width <= 1) return;
    const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    onScrubTime(Number((ratio * safeDur).toFixed(2)));
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest('button[data-kf="1"]')) return;
    draggingRef.current = true;
    e.currentTarget.setPointerCapture(e.pointerId);
    scrubFromClientX(e.clientX);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!draggingRef.current) return;
    scrubFromClientX(e.clientX);
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!draggingRef.current) return;
    draggingRef.current = false;
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // ignore if already released
    }
  };

  const selectedTrack = tracks.find((t) => t.id === selectedTrackId) ?? tracks[0];
  const nearestKfOnSelected = selectedTrack?.keyframes.find(
    (k) => Math.abs(k.time - time) < 0.05
  );

  // Reserve a generous Blender-like height so all key types feel roomy inside one single slider
  const bodyMinHeight = Math.max(168, Math.min(260, tracks.length * 36 + 52));

  return (
    <div className="rounded-xl bg-[#101319] border border-white/15 overflow-hidden select-none shadow-inner">
      {/* Top Status Strip */}
      <div className="px-2.5 py-1.5 bg-[#191d26] border-b border-white/10 flex items-center justify-between text-[11px] font-mono-num">
        <div className="flex items-center gap-2 text-slate-200">
          <span className="px-1.5 py-0.5 rounded bg-amber-500/20 border border-amber-400/50 text-amber-200 font-bold">
            f {currentFrame}
          </span>
          <span className="text-slate-400">/ {totalFrames}f</span>
          <span className="text-sky-300 font-semibold">{time.toFixed(2)}s</span>
        </div>
        <div className="text-[10px] text-slate-400 font-sans">
          {tracks.length} channel · seret untuk scrub
        </div>
      </div>

      {/* Unified Tall Timeline Body */}
      <div className="flex items-stretch">
        {/* Left Channel Labels Column */}
        <div className="w-[106px] sm:w-[132px] shrink-0 bg-[#151922] border-r border-white/10 flex flex-col">
          {/* Ruler corner */}
          <div className="h-9 px-2 border-b border-white/10 flex items-center text-[10px] font-semibold uppercase tracking-wider text-slate-500">
            Channel
          </div>
          {/* Summary row label */}
          <div className="h-7 px-2 border-b border-white/10 bg-[#1b202b] flex items-center gap-1.5 text-[10px] font-semibold text-amber-200/90">
            <Layers className="w-3 h-3 shrink-0 text-amber-400" />
            <span className="truncate">Semua Key</span>
          </div>
          {/* Channel rows */}
          <div className="flex-1 flex flex-col">
            {tracks.length === 0 ? (
              <div className="flex-1 px-2 py-4 text-[10px] text-slate-500 italic flex items-center">
                Kosong
              </div>
            ) : (
              tracks.map((tr) => {
                const isSel = selectedTrack?.id === tr.id;
                const isExpanded = expandedTrackIds.has(tr.id);
                const subRows = isExpanded ? trackChannelMap.get(tr.id) ?? [] : [];
                return (
                  <React.Fragment key={tr.id}>
                    <div
                      onClick={() => onSelectTrack(tr.id)}
                      className={`h-9 px-1 border-b border-white/5 flex items-center justify-between gap-0.5 cursor-pointer transition-colors ${
                        isSel ? 'bg-white/10' : 'hover:bg-white/5'
                      }`}
                    >
                      <div
                        className="flex items-center gap-0.5 min-w-0 text-[10.5px] font-medium"
                        style={{ color: tr.muted ? '#64748b' : tr.color }}
                      >
                        <button
                          type="button"
                          aria-label={isExpanded ? 'Tutup detail channel' : 'Buka detail channel'}
                          aria-expanded={isExpanded}
                          title={isExpanded ? 'Tutup detail' : 'Expand detail key'}
                          onClick={(e) => {
                            e.stopPropagation();
                            toggleExpandTrack(tr.id);
                          }}
                          className="w-4 h-5 rounded hover:bg-white/15 text-slate-300 flex items-center justify-center shrink-0"
                        >
                          {isExpanded ? (
                            <ChevronDown className="w-3 h-3" />
                          ) : (
                            <ChevronRight className="w-3 h-3" />
                          )}
                        </button>
                        {trackIcon(tr.kind)}
                        <span className="truncate ml-0.5">
                          {shortTrackLabel(tr, isObjectScoped)}
                        </span>
                      </div>
                      <div className="flex items-center gap-0.5 shrink-0">
                        {onToggleMute && (
                          <button
                            type="button"
                            aria-label={tr.muted ? 'Aktifkan' : 'Bisukan'}
                            onClick={(e) => {
                              e.stopPropagation();
                              onToggleMute(tr.id);
                            }}
                            className="w-4 h-5 rounded hover:bg-white/10 text-slate-400 flex items-center justify-center"
                          >
                            {tr.muted ? (
                              <VolumeX className="w-2.5 h-2.5 text-slate-600" />
                            ) : (
                              <Volume2 className="w-2.5 h-2.5" />
                            )}
                          </button>
                        )}
                        {onDeleteTrack && (
                          <button
                            type="button"
                            aria-label="Hapus channel"
                            onClick={(e) => {
                              e.stopPropagation();
                              onDeleteTrack(tr.id);
                            }}
                            className="w-4 h-5 rounded hover:bg-red-500/20 text-red-400/80 flex items-center justify-center"
                          >
                            <Trash2 className="w-2.5 h-2.5" />
                          </button>
                        )}
                      </div>
                    </div>
                    {isExpanded &&
                      subRows.map((sub) => (
                        <div
                          key={`${tr.id}-lbl-${sub.id}`}
                          className="h-7 pl-5 pr-1.5 border-b border-white/[0.04] bg-[#11151d] flex items-center justify-between gap-1 text-[9.5px]"
                        >
                          <span
                            className="truncate font-medium"
                            style={{ color: tr.muted ? '#64748b' : sub.color }}
                          >
                            {sub.label}
                          </span>
                          <span className="shrink-0 font-mono-num text-[9px] text-slate-300 tabular-nums">
                            {sub.currentValue}
                          </span>
                        </div>
                      ))}
                  </React.Fragment>
                );
              })
            )}
          </div>
        </div>

        {/* Right Interactive Scrubbable Canvas */}
        <div
          ref={trackAreaRef}
          role="slider"
          aria-label="Timeline animasi"
          aria-valuemin={0}
          aria-valuemax={safeDur}
          aria-valuenow={Number(time.toFixed(2))}
          tabIndex={0}
          onKeyDown={(e) => {
            if (e.key === 'ArrowLeft') {
              onScrubTime(Math.max(0, Number((time - 1 / fps).toFixed(2))));
            } else if (e.key === 'ArrowRight') {
              onScrubTime(Math.min(safeDur, Number((time + 1 / fps).toFixed(2))));
            }
          }}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
          style={{ minHeight: bodyMinHeight }}
          className="relative flex-1 flex flex-col cursor-ew-resize touch-none overflow-hidden bg-gradient-to-b from-[#0e1118] via-[#10141d] to-[#0c0f15]"
        >
          {/* Ruler Header */}
          <div className="relative h-9 bg-[#1a1f2a] border-b border-white/10 shrink-0">
            {minorTicks.map((pct, i) => (
              <div
                key={`mn-${i}`}
                style={{ left: `${pct}%` }}
                className={`absolute bottom-0 w-px ${
                  i % 4 === 0 ? 'h-3 bg-slate-400/60' : 'h-1.5 bg-slate-600/45'
                }`}
              />
            ))}
            {majorTicks.map((tk, i) => (
              <div
                key={`mj-${i}`}
                style={{
                  left: `${tk.pct}%`,
                  transform:
                    i === 0
                      ? 'translateX(2px)'
                      : i === majorTicks.length - 1
                      ? 'translateX(calc(-100% - 2px))'
                      : 'translateX(-50%)',
                }}
                className="absolute top-1 flex flex-col items-center leading-none pointer-events-none"
              >
                <span className="text-[10px] font-bold font-mono-num text-slate-200">
                  {tk.frm}f
                </span>
                <span className="text-[9px] font-mono-num text-slate-500">
                  {tk.sec.toFixed(1)}s
                </span>
              </div>
            ))}
          </div>

          {/* Summary Keyframes Lane (Blender top diamond row) */}
          <div className="relative h-7 bg-[#151923] border-b border-white/10 shrink-0">
            {summaryKeys.map((sk, idx) => {
              const pct = Math.max(1.5, Math.min(98.5, (sk.time / safeDur) * 100));
              const isNear = Math.abs(sk.time - time) < 0.05;
              return (
                <div
                  key={`sum-${idx}`}
                  style={{
                    left: `${pct}%`,
                    backgroundColor: isNear ? '#fef08a' : sk.count > 1 ? '#fbbf24' : sk.color,
                  }}
                  className={`absolute top-1/2 -translate-x-1/2 -translate-y-1/2 w-2.5 h-2.5 rotate-45 border border-slate-950 pointer-events-none transition-transform ${
                    isNear ? 'scale-125 shadow-[0_0_8px_rgba(254,240,138,0.8)]' : ''
                  }`}
                />
              );
            })}
          </div>

          {/* Vertical Grid Lines + Channel Lanes */}
          <div className="relative flex-1 flex flex-col">
            {/* Subtle vertical grid */}
            <div className="absolute inset-0 pointer-events-none">
              {minorTicks.map((pct, i) => (
                <div
                  key={`grid-${i}`}
                  style={{ left: `${pct}%` }}
                  className={`absolute top-0 bottom-0 w-px ${
                    i % 4 === 0 ? 'bg-white/[0.08]' : 'bg-white/[0.03]'
                  }`}
                />
              ))}
            </div>

            {tracks.length === 0 ? (
              <div className="relative flex-1 flex items-center justify-center px-4 text-center text-[11px] text-slate-400">
                {emptyHint}
              </div>
            ) : (
              tracks.map((tr) => {
                const isSel = selectedTrack?.id === tr.id;
                const isExpanded = expandedTrackIds.has(tr.id);
                const subRows = isExpanded ? trackChannelMap.get(tr.id) ?? [] : [];
                return (
                  <React.Fragment key={tr.id}>
                    <div
                      className={`relative h-9 border-b border-white/5 shrink-0 ${
                        isSel ? 'bg-white/[0.06]' : ''
                      }`}
                    >
                      {/* Active span highlight bar between first & last keyframe */}
                      {tr.kind !== 'armature' && tr.keyframes.length >= 2 && (() => {
                        const sorted = [...tr.keyframes].sort((a, b) => a.time - b.time);
                        const startPct = Math.max(0, Math.min(100, (sorted[0].time / safeDur) * 100));
                        const endPct = Math.max(
                          startPct,
                          Math.min(100, (sorted[sorted.length - 1].time / safeDur) * 100)
                        );
                        return (
                          <div
                            style={{
                              left: `${startPct}%`,
                              width: `${Math.max(1, endPct - startPct)}%`,
                              backgroundColor: tr.muted ? 'rgba(100,116,139,0.16)' : `${tr.color}22`,
                              borderColor: tr.muted ? 'rgba(100,116,139,0.3)' : `${tr.color}55`,
                            }}
                            className="absolute top-1/2 -translate-y-1/2 h-4 rounded-sm border pointer-events-none"
                          />
                        );
                      })()}

                      {tr.kind === 'armature' ? (
                        <div
                          className="absolute inset-y-1.5 left-1 right-1 rounded px-2 flex items-center text-[10px] font-semibold truncate border pointer-events-none"
                          style={{
                            backgroundColor: tr.muted
                              ? 'rgba(100,116,139,0.18)'
                              : 'rgba(245,158,11,0.22)',
                            borderColor: tr.muted
                              ? 'rgba(100,116,139,0.35)'
                              : 'rgba(245,158,11,0.55)',
                            color: tr.muted ? '#94a3b8' : '#fde68a',
                          }}
                        >
                          {(() => {
                            const arm = armatures.find((a) => a.id === tr.targetId);
                            const clip = arm?.animations.find(
                              (c) => c.id === (tr.clipId ?? arm.activeAnimationId)
                            );
                            return clip
                              ? `${clip.name} · ${(tr.speed ?? 1).toFixed(1)}x`
                              : 'Rig Clip';
                          })()}
                        </div>
                      ) : (
                        tr.keyframes.map((kf) => {
                          const pct = Math.max(2, Math.min(98, (kf.time / safeDur) * 100));
                          const isNear = Math.abs(kf.time - time) < 0.05;
                          return (
                            <button
                              key={kf.id}
                              data-kf="1"
                              type="button"
                              title={`${tr.name} @ ${kf.time.toFixed(2)}s (${
                                kf.easing ?? defaultEasing
                              })`}
                              onClick={(e) => {
                                e.stopPropagation();
                                onSelectTrack(tr.id);
                                onScrubTime(kf.time);
                              }}
                              style={{
                                left: `${pct}%`,
                                backgroundColor: isNear ? '#fef08a' : tr.muted ? '#64748b' : tr.color,
                              }}
                              className={`absolute top-1/2 -translate-x-1/2 -translate-y-1/2 w-3.5 h-3.5 rotate-45 border border-slate-950 transition-transform ${
                                isNear
                                  ? 'scale-125 ring-2 ring-amber-300/70 z-10'
                                  : 'hover:scale-110'
                              }`}
                            />
                          );
                        })
                      )}
                    </div>
                    {isExpanded &&
                      subRows.map((sub) => (
                        <div
                          key={`${tr.id}-lane-${sub.id}`}
                          className="relative h-7 border-b border-white/[0.04] bg-[#0b0e14]/80 shrink-0"
                        >
                          <div
                            className="absolute inset-x-0 top-1/2 -translate-y-1/2 h-px pointer-events-none"
                            style={{ backgroundColor: `${sub.color}22` }}
                          />
                          {sub.keys.map((kf) => {
                            const pct = Math.max(2, Math.min(98, (kf.time / safeDur) * 100));
                            const isNear = Math.abs(kf.time - time) < 0.05;
                            return (
                              <button
                                key={kf.id}
                                data-kf="1"
                                type="button"
                                title={`${sub.label}: ${kf.valueText} @ ${kf.time.toFixed(2)}s`}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  onSelectTrack(tr.id);
                                  onScrubTime(kf.time);
                                }}
                                style={{
                                  left: `${pct}%`,
                                  backgroundColor: isNear
                                    ? '#fef08a'
                                    : tr.muted
                                    ? '#64748b'
                                    : kf.changed
                                    ? sub.color
                                    : '#1e293b',
                                  borderColor: kf.changed || isNear ? '#020617' : sub.color,
                                }}
                                className={`absolute top-1/2 -translate-x-1/2 -translate-y-1/2 w-2.5 h-2.5 rotate-45 border transition-transform ${
                                  isNear
                                    ? 'scale-125 ring-1 ring-amber-300/80 z-10'
                                    : 'hover:scale-110'
                                }`}
                              />
                            );
                          })}
                        </div>
                      ))}
                  </React.Fragment>
                );
              })
            )}

            {/* Empty vertical filler lines so the tall slider feels full like Blender */}
            <div className="flex-1" />
          </div>

          {/* Full-Height Glowing Playhead Needle & Top Handle */}
          <div
            style={{ left: `${playheadPct}%` }}
            className="absolute top-0 bottom-0 -translate-x-1/2 pointer-events-none z-20 flex flex-col items-center"
          >
            <div className="px-1.5 py-0.5 rounded-b bg-amber-400 text-slate-950 text-[9px] font-extrabold font-mono-num leading-none shadow-md">
              {currentFrame}
            </div>
            <div className="w-[2px] flex-1 bg-amber-400 shadow-[0_0_8px_rgba(251,191,36,0.75)]" />
          </div>
        </div>
      </div>

      {/* Selected Keyframe Inspector Strip */}
      {selectedTrack && nearestKfOnSelected && onDeleteKeyframe && (
        <div className="px-2.5 py-1.5 bg-[#181c24] border-t border-white/10 flex items-center justify-between gap-2 flex-wrap text-[11px]">
          <span className="text-slate-300">
            <strong style={{ color: selectedTrack.color }}>
              {shortTrackLabel(selectedTrack, isObjectScoped)}
            </strong>{' '}
            @ <strong className="font-mono-num">{nearestKfOnSelected.time.toFixed(2)}s</strong>
            {nearestKfOnSelected.property && (
              <>
                {' '}
                · Nilai:{' '}
                <strong className="text-cyan-300 font-mono-num">
                  {typeof nearestKfOnSelected.property.value === 'number'
                    ? nearestKfOnSelected.property.value.toFixed(2)
                    : String(nearestKfOnSelected.property.value)}
                </strong>
              </>
            )}{' '}
            · Easing:{' '}
            <strong className="text-amber-300 capitalize">
              {nearestKfOnSelected.easing ?? defaultEasing}
            </strong>
          </span>
          <button
            type="button"
            onClick={() => onDeleteKeyframe(selectedTrack.id, nearestKfOnSelected.id)}
            className="min-h-[26px] px-2.5 rounded-lg bg-red-500/15 hover:bg-red-500/25 text-red-300 font-semibold flex items-center gap-1"
          >
            <Trash2 className="w-3 h-3" />
            <span>Hapus Key</span>
          </button>
        </div>
      )}
    </div>
  );
};

const STRIP_COLORS = [
  { bg: 'bg-sky-500/25', border: 'border-sky-400/70', active: 'ring-2 ring-sky-300', badge: 'bg-sky-500/20 text-sky-200', handle: 'bg-sky-300/80' },
  { bg: 'bg-emerald-500/25', border: 'border-emerald-400/70', active: 'ring-2 ring-emerald-300', badge: 'bg-emerald-500/20 text-emerald-200', handle: 'bg-emerald-300/80' },
  { bg: 'bg-amber-500/25', border: 'border-amber-400/70', active: 'ring-2 ring-amber-300', badge: 'bg-amber-500/20 text-amber-200', handle: 'bg-amber-300/80' },
  { bg: 'bg-violet-500/25', border: 'border-violet-400/70', active: 'ring-2 ring-violet-300', badge: 'bg-violet-500/20 text-violet-200', handle: 'bg-violet-300/80' },
  { bg: 'bg-cyan-500/25', border: 'border-cyan-400/70', active: 'ring-2 ring-cyan-300', badge: 'bg-cyan-500/20 text-cyan-200', handle: 'bg-cyan-300/80' },
  { bg: 'bg-rose-500/25', border: 'border-rose-400/70', active: 'ring-2 ring-rose-300', badge: 'bg-rose-500/20 text-rose-200', handle: 'bg-rose-300/80' },
];

function getStripColor(seed: string) {
  let hash = 0;
  for (let i = 0; i < seed.length; i++) {
    hash = (hash * 31 + seed.charCodeAt(i)) | 0;
  }
  return STRIP_COLORS[Math.abs(hash) % STRIP_COLORS.length];
}

interface ActionStripTimelineProps {
  action: SceneActionItem;
  duration: number;
  fps: number;
  time: number;
  objects: SceneObject[];
  allClips: ObjectAnimationClip[];
  autoSort: boolean;
  onToggleAutoSort: () => void;
  overlaps: ActionStripOverlap[];
  selectedRefId: string | null;
  selectedOverlapId: string | null;
  onSelectRef: (refId: string | null) => void;
  onSelectOverlap: (overlapId: string | null) => void;
  onScrubTime: (time: number) => void;
  onUpdateRef: (refId: string, patch: Partial<SceneActionClipRef>) => void;
  onRemoveRef: (refId: string) => void;
  onDeleteSharedTrack: (trackId: string) => void;
}

type StripDragState = {
  refId: string;
  mode: 'move' | 'left' | 'right';
  startX: number;
  width: number;
  initialStart: number;
  initialScale: number;
  baseDur: number;
};

const ActionStripTimeline: React.FC<ActionStripTimelineProps> = ({
  action,
  duration,
  fps,
  time,
  objects,
  allClips,
  autoSort,
  onToggleAutoSort,
  overlaps,
  selectedRefId,
  selectedOverlapId,
  onSelectRef,
  onSelectOverlap,
  onScrubTime,
  onUpdateRef,
  onRemoveRef,
  onDeleteSharedTrack,
}) => {
  const rulerRef = useRef<HTMLDivElement>(null);
  const scrubbingRef = useRef(false);
  const stripDragRef = useRef<StripDragState | null>(null);
  const livePatchRef = useRef<{ refId: string; patch: Partial<SceneActionClipRef> } | null>(null);
  const [livePatch, setLivePatch] = useState<{
    refId: string;
    startOffset: number;
    timeScale: number;
  } | null>(null);

  const safeDur = Math.max(0.5, duration);
  const clipById = useMemo(() => new Map(allClips.map((c) => [c.id, c])), [allClips]);
  const objectById = useMemo(() => new Map(objects.map((o) => [o.id, o])), [objects]);

  const orderedRefs = useMemo(() => {
    if (!autoSort) return action.clipRefs;
    return [...action.clipRefs].sort((a, b) => (a.startOffset ?? 0) - (b.startOffset ?? 0));
  }, [action.clipRefs, autoSort]);

  // Recompute overlaps live while dragging/scaling so the orange highlight moves smoothly
  const liveOverlaps = useMemo(() => {
    if (!livePatch) return overlaps;
    const patchedAction: SceneActionItem = {
      ...action,
      clipRefs: action.clipRefs.map((r) =>
        r.id === livePatch.refId
          ? { ...r, startOffset: livePatch.startOffset, timeScale: livePatch.timeScale }
          : r
      ),
    };
    return detectActionOverlaps(patchedAction, allClips, safeDur);
  }, [livePatch, overlaps, action, allClips, safeDur]);

  const overlapsByRefId = useMemo(() => {
    const map = new Map<string, ActionStripOverlap[]>();
    for (const ov of liveOverlaps) {
      for (const rid of ov.refIds) {
        const list = map.get(rid) ?? [];
        list.push(ov);
        map.set(rid, list);
      }
    }
    return map;
  }, [liveOverlaps]);

  const sharedTracks = action.sharedTracks ?? [];

  const toPct = (t: number) => Math.max(0, Math.min(100, (t / safeDur) * 100));

  const scrubFromClientX = (clientX: number) => {
    const el = rulerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const frac = Math.max(0, Math.min(1, (clientX - rect.left) / Math.max(1, rect.width)));
    onScrubTime(Number((frac * safeDur).toFixed(3)));
  };

  const handleRulerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    scrubbingRef.current = true;
    scrubFromClientX(e.clientX);
  };

  const handleRulerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!scrubbingRef.current) return;
    scrubFromClientX(e.clientX);
  };

  const handleRulerUp = () => {
    scrubbingRef.current = false;
  };

  const beginStripDrag = (
    e: React.PointerEvent<HTMLElement>,
    refItem: SceneActionClipRef,
    mode: 'move' | 'left' | 'right',
    baseDur: number
  ) => {
    e.stopPropagation();
    const trackEl = (e.currentTarget.closest('[data-strip-lane="true"]') as HTMLElement | null) ?? rulerRef.current;
    const width = Math.max(1, trackEl?.getBoundingClientRect().width ?? 300);
    e.currentTarget.setPointerCapture(e.pointerId);
    onSelectRef(refItem.id);
    const initialScale = Math.max(0.25, Math.min(4, refItem.timeScale ?? 1));
    stripDragRef.current = {
      refId: refItem.id,
      mode,
      startX: e.clientX,
      width,
      initialStart: Math.max(0, refItem.startOffset ?? 0),
      initialScale,
      baseDur: Math.max(0.2, baseDur),
    };
    const nextPatch = { startOffset: Math.max(0, refItem.startOffset ?? 0), timeScale: initialScale };
    livePatchRef.current = { refId: refItem.id, patch: nextPatch };
    setLivePatch({ refId: refItem.id, ...nextPatch });
  };

  const moveStripDrag = (e: React.PointerEvent<HTMLElement>) => {
    const drag = stripDragRef.current;
    if (!drag) return;
    e.stopPropagation();
    const deltaSec = ((e.clientX - drag.startX) / drag.width) * safeDur;
    let nextStart = drag.initialStart;
    let nextScale = drag.initialScale;

    if (drag.mode === 'move') {
      nextStart = Math.max(0, Number((drag.initialStart + deltaSec).toFixed(2)));
    } else if (drag.mode === 'right') {
      const initScaledDur = drag.baseDur * drag.initialScale;
      const targetDur = Math.max(drag.baseDur * 0.25, Math.min(drag.baseDur * 4, initScaledDur + deltaSec));
      nextScale = Math.max(0.25, Math.min(4, Number((targetDur / drag.baseDur).toFixed(2))));
    } else {
      const initEnd = drag.initialStart + drag.baseDur * drag.initialScale;
      const minStart = Math.max(0, initEnd - drag.baseDur * 4);
      const maxStart = Math.max(minStart, initEnd - drag.baseDur * 0.25);
      nextStart = Math.max(minStart, Math.min(maxStart, Number((drag.initialStart + deltaSec).toFixed(2))));
      nextScale = Math.max(0.25, Math.min(4, Number(((initEnd - nextStart) / drag.baseDur).toFixed(2))));
    }

    livePatchRef.current = {
      refId: drag.refId,
      patch: { startOffset: nextStart, timeScale: nextScale },
    };
    setLivePatch({ refId: drag.refId, startOffset: nextStart, timeScale: nextScale });
  };

  const endStripDrag = (e: React.PointerEvent<HTMLElement>) => {
    const drag = stripDragRef.current;
    if (!drag) return;
    e.stopPropagation();
    const committed = livePatchRef.current;
    stripDragRef.current = null;
    livePatchRef.current = null;
    setLivePatch(null);
    if (committed && committed.refId === drag.refId) {
      onUpdateRef(drag.refId, committed.patch);
    }
  };

  const tickCount = safeDur <= 4 ? 4 : safeDur <= 8 ? 6 : 8;
  const ticks = Array.from({ length: tickCount + 1 }, (_, i) => (safeDur * i) / tickCount);

  const selectedRef = selectedRefId
    ? action.clipRefs.find((r) => r.id === selectedRefId) ?? null
    : null;
  const selectedClip = selectedRef ? clipById.get(selectedRef.clipId) : undefined;
  const selectedObj = selectedClip ? objectById.get(selectedClip.objectId) : undefined;

  return (
    <div className="p-2.5 rounded-xl bg-[#101319] border border-white/10 space-y-2 select-none">
      {/* Timeline Option Bar (Auto Sort Toggle + Overlap Count) */}
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <button
          type="button"
          onClick={onToggleAutoSort}
          className={`min-h-[26px] px-2.5 rounded-lg border text-[10px] font-semibold flex items-center gap-1.5 transition-colors ${
            autoSort
              ? 'bg-amber-500/20 border-amber-400/60 text-amber-200'
              : 'bg-[#181c24] border-white/10 text-slate-400 hover:text-slate-200 hover:border-white/25'
          }`}
          title="Urutkan track berdasarkan waktu mulai paling awal"
        >
          <span>Auto Sort: {autoSort ? 'Aktif' : 'Mati'}</span>
        </button>

        {liveOverlaps.length > 0 && (
          <span className="text-[10px] font-semibold text-orange-300 flex items-center gap-1">
            <span className="w-2 h-2 rounded-full bg-orange-400" />
            {liveOverlaps.length} overlap · klik area orange untuk BlendSpace1D
          </span>
        )}
      </div>

      {/* Top Ruler */}
      <div className="flex items-stretch gap-2">
        <div className="w-[96px] shrink-0 flex items-center justify-between text-[10px] font-semibold uppercase tracking-wide text-slate-400 px-1">
          <span>Track</span>
          <span className="font-mono text-amber-300/90">{Math.round(time * fps)}f</span>
        </div>
        <div
          ref={rulerRef}
          onPointerDown={handleRulerDown}
          onPointerMove={handleRulerMove}
          onPointerUp={handleRulerUp}
          onPointerCancel={handleRulerUp}
          className="relative flex-1 h-7 rounded-lg bg-[#181c24] border border-white/10 cursor-ew-resize touch-none overflow-hidden"
        >
          {ticks.map((t, idx) => (
            <div
              key={idx}
              className="absolute top-0 bottom-0 border-l border-white/10 pointer-events-none"
              style={{ left: `${(t / safeDur) * 100}%` }}
            >
              <span className="block pl-1 pt-0.5 text-[9px] font-mono text-slate-400">
                {t.toFixed(1)}s
              </span>
            </div>
          ))}
          <div
            className="absolute top-0 bottom-0 w-0.5 bg-amber-400 pointer-events-none z-10"
            style={{ left: `${toPct(time)}%` }}
          >
            <div className="w-2.5 h-2.5 -ml-[4px] rounded-b-sm bg-amber-400" />
          </div>
        </div>
      </div>

      {/* Strip Lanes */}
      {orderedRefs.length === 0 && sharedTracks.length === 0 ? (
        <div className="py-5 px-3 rounded-lg border border-dashed border-white/10 bg-[#141821] text-center space-y-1">
          <p className="text-[11px] font-semibold text-slate-300">Timeline Action masih kosong</p>
          <p className="text-[10px] text-slate-500">
            Pilih animasi objek dari dropdown di bawah lalu klik <span className="text-amber-300">Tambah</span> untuk mulai menggabungkan &amp; mem-blend track.
          </p>
        </div>
      ) : (
        <div className="space-y-1.5 max-h-[220px] overflow-y-auto pr-0.5">
          {orderedRefs.map((refItem) => {
            const clip = clipById.get(refItem.clipId);
            const obj = clip ? objectById.get(clip.objectId) : undefined;
            const baseDur = clip ? getClipBaseDuration(clip, safeDur) : 1;
            const activeLive = livePatch?.refId === refItem.id ? livePatch : null;
            const start = Math.max(0, activeLive ? activeLive.startOffset : refItem.startOffset ?? 0);
            const scale = Math.max(0.25, Math.min(4, activeLive ? activeLive.timeScale : refItem.timeScale ?? 1));
            const scaledDur = baseDur * scale;
            const leftPct = Math.max(0, Math.min(99, (start / safeDur) * 100));
            const widthPct = Math.max(4, Math.min(100 - leftPct, (scaledDur / safeDur) * 100));
            const palette = getStripColor(clip?.objectId ?? refItem.clipId);
            const isSelected = selectedRefId === refItem.id;
            const refOverlaps = overlapsByRefId.get(refItem.id) ?? [];

            return (
              <div key={refItem.id} className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => onSelectRef(refItem.id)}
                  className={`w-[96px] shrink-0 h-10 px-1.5 rounded-lg border text-left transition-colors ${
                    isSelected
                      ? 'bg-amber-500/15 border-amber-400/60 text-amber-100'
                      : refOverlaps.length > 0
                        ? 'bg-orange-500/10 border-orange-400/50 text-orange-100'
                        : 'bg-[#181c24] border-white/10 text-slate-300 hover:border-white/25'
                  }`}
                >
                  <div className="text-[10px] font-semibold truncate">
                    {clip?.name ?? 'Anim dihapus'}
                  </div>
                  <div className="text-[9px] text-slate-400 truncate flex items-center gap-1">
                    <span className="truncate">{obj?.name ?? '—'}</span>
                  </div>
                </button>

                <div
                  data-strip-lane="true"
                  onClick={() => onSelectRef(refItem.id)}
                  className="relative flex-1 h-10 rounded-lg bg-[#151922] border border-white/5 overflow-hidden"
                >
                  {ticks.map((t, idx) => (
                    <div
                      key={idx}
                      className="absolute top-0 bottom-0 border-l border-white/[0.04] pointer-events-none"
                      style={{ left: `${(t / safeDur) * 100}%` }}
                    />
                  ))}

                  {/* Playhead guide */}
                  <div
                    className="absolute top-0 bottom-0 w-px bg-amber-400/65 pointer-events-none z-10"
                    style={{ left: `${toPct(time)}%` }}
                  />

                  {/* Draggable & Scalable Animation Strip */}
                  <div
                    onPointerDown={(e) => beginStripDrag(e, refItem, 'move', baseDur)}
                    onPointerMove={moveStripDrag}
                    onPointerUp={endStripDrag}
                    onPointerCancel={endStripDrag}
                    style={{ left: `${leftPct}%`, width: `${widthPct}%` }}
                    className={`absolute top-1 bottom-1 rounded-md border ${palette.bg} ${palette.border} ${
                      isSelected ? palette.active : ''
                    } ${refItem.muted ? 'opacity-40 grayscale' : ''} cursor-grab active:cursor-grabbing touch-none flex items-center overflow-hidden z-20`}
                    title={`${clip?.name ?? 'Anim'} · mulai ${start.toFixed(2)}s · skala ${scale.toFixed(2)}x`}
                  >
                    {/* Left Scale Handle */}
                    <div
                      onPointerDown={(e) => beginStripDrag(e, refItem, 'left', baseDur)}
                      onPointerMove={moveStripDrag}
                      onPointerUp={endStripDrag}
                      onPointerCancel={endStripDrag}
                      className="w-2.5 h-full shrink-0 flex items-center justify-center cursor-ew-resize hover:bg-white/20"
                      title="Tarik kiri untuk geser & skala"
                    >
                      <span className={`w-0.5 h-4 rounded-full ${palette.handle}`} />
                    </div>

                    <div className="flex-1 min-w-0 px-1 flex items-center justify-between gap-1 pointer-events-none">
                      <span className="text-[10px] font-bold text-white truncate">
                        {clip?.name ?? 'Hilang'}
                      </span>
                      <span className="text-[9px] font-mono text-white/85 shrink-0">
                        {scale !== 1 ? `${scale.toFixed(2)}x` : `${scaledDur.toFixed(1)}s`}
                      </span>
                    </div>

                    {/* Right Scale Handle */}
                    <div
                      onPointerDown={(e) => beginStripDrag(e, refItem, 'right', baseDur)}
                      onPointerMove={moveStripDrag}
                      onPointerUp={endStripDrag}
                      onPointerCancel={endStripDrag}
                      className="w-2.5 h-full shrink-0 flex items-center justify-center cursor-ew-resize hover:bg-white/20"
                      title="Tarik kanan untuk skala durasi"
                    >
                      <span className={`w-0.5 h-4 rounded-full ${palette.handle}`} />
                    </div>
                  </div>

                  {/* Clickable Orange BlendSpace1D Overlap Highlights */}
                  {refOverlaps.map((ov) => {
                    const ovLeft = Math.max(0, Math.min(99, (ov.start / safeDur) * 100));
                    const ovWidth = Math.max(2.5, Math.min(100 - ovLeft, ((ov.end - ov.start) / safeDur) * 100));
                    const isOvSelected = selectedOverlapId === ov.id;
                    return (
                      <button
                        key={ov.id}
                        type="button"
                        onPointerDown={(e) => e.stopPropagation()}
                        onClick={(e) => {
                          e.stopPropagation();
                          onSelectOverlap(isOvSelected ? null : ov.id);
                        }}
                        style={{ left: `${ovLeft}%`, width: `${ovWidth}%` }}
                        className={`absolute top-0 bottom-0 z-30 border-x border-orange-300 transition-colors flex items-end justify-center pb-0.5 cursor-pointer ${
                          isOvSelected
                            ? 'bg-orange-500/55 ring-2 ring-inset ring-orange-200'
                            : 'bg-orange-500/40 hover:bg-orange-500/55'
                        }`}
                        title={`BlendSpace1D (${ov.start.toFixed(2)}s – ${ov.end.toFixed(2)}s) · Klik untuk edit`}
                      >
                        <span className="px-1 rounded-sm bg-orange-950/90 text-[8px] font-bold text-orange-200 leading-tight truncate max-w-full pointer-events-none">
                          {ovWidth >= 11 ? 'BS1D' : '●'}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            );
          })}

          {sharedTracks.map((track) => (
            <div key={track.id} className="flex items-center gap-2">
              <div className="w-[96px] shrink-0 h-8 px-1.5 rounded-lg bg-rose-500/10 border border-rose-400/35 flex items-center justify-between gap-1">
                <span className="text-[10px] font-semibold text-rose-200 truncate">
                  {track.name}
                </span>
                <button
                  type="button"
                  onClick={() => onDeleteSharedTrack(track.id)}
                  className="p-0.5 rounded text-rose-300/80 hover:text-rose-200 hover:bg-rose-500/20"
                  title="Hapus track kamera"
                >
                  <Trash2 className="w-3 h-3" />
                </button>
              </div>
              <div className="relative flex-1 h-8 rounded-lg bg-[#151922] border border-white/5 overflow-hidden">
                <div
                  className="absolute top-0 bottom-0 w-px bg-amber-400/65 pointer-events-none"
                  style={{ left: `${toPct(time)}%` }}
                />
                {track.keyframes.map((kf) => (
                  <div
                    key={kf.id}
                    style={{ left: `${toPct(kf.time)}%` }}
                    className="absolute top-1/2 -translate-x-1/2 -translate-y-1/2 w-2.5 h-2.5 rotate-45 bg-rose-400 border border-white/80 pointer-events-none"
                    title={`${kf.time.toFixed(2)}s`}
                  />
                ))}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Quick Clickable BlendSpace1D Overlap Chips */}
      {liveOverlaps.length > 0 && (
        <div className="pt-1.5 border-t border-white/5 flex flex-wrap items-center gap-1.5">
          {liveOverlaps.map((ov) => {
            const obj = objectById.get(ov.objectId);
            const names = ov.refIds
              .map((rid) => {
                const r = action.clipRefs.find((item) => item.id === rid);
                return r ? clipById.get(r.clipId)?.name ?? 'Anim' : 'Anim';
              })
              .join(' ↔ ');
            const active = selectedOverlapId === ov.id;
            return (
              <button
                key={ov.id}
                type="button"
                onClick={() => onSelectOverlap(active ? null : ov.id)}
                className={`min-h-[24px] px-2 rounded-md border text-[10px] font-semibold flex items-center gap-1.5 transition-colors ${
                  active
                    ? 'bg-orange-500/35 border-orange-300 text-orange-100 ring-1 ring-orange-300/70'
                    : 'bg-orange-500/15 border-orange-400/50 text-orange-200 hover:bg-orange-500/25'
                }`}
              >
                <span className="w-1.5 h-1.5 rounded-full bg-orange-400" />
                <span>{obj?.name ?? 'Objek'}: {names}</span>
                <span className="font-mono text-orange-300/80">
                  {ov.start.toFixed(1)}–{ov.end.toFixed(1)}s
                </span>
              </button>
            );
          })}
        </div>
      )}

      {/* Selected Strip Precision Controls */}
      {selectedRef && (
        <div className="pt-2 border-t border-white/10 flex flex-wrap items-center justify-between gap-1.5 text-[10px]">
          <div className="min-w-0 flex items-center gap-1.5">
            <span className="font-bold text-amber-200 truncate max-w-[140px]">
              {selectedClip?.name ?? 'Anim dihapus'}
            </span>
            {selectedObj && (
              <span className="px-1.5 py-0.5 rounded bg-white/5 text-slate-300 truncate max-w-[90px]">
                {selectedObj.name}
              </span>
            )}
            <span className="font-mono text-slate-400">
              {(selectedRef.startOffset ?? 0).toFixed(2)}s · {(selectedRef.timeScale ?? 1).toFixed(2)}x
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-1">
            <button
              type="button"
              onClick={() =>
                onUpdateRef(selectedRef.id, {
                  startOffset: Math.max(0, Number(((selectedRef.startOffset ?? 0) - 0.2).toFixed(2))),
                })
              }
              className="min-h-[26px] px-2 rounded-md bg-[#1b202b] hover:bg-[#242b3a] border border-white/10 text-slate-200 font-semibold"
            >
              -0.2s
            </button>
            <button
              type="button"
              onClick={() =>
                onUpdateRef(selectedRef.id, {
                  startOffset: Number(((selectedRef.startOffset ?? 0) + 0.2).toFixed(2)),
                })
              }
              className="min-h-[26px] px-2 rounded-md bg-[#1b202b] hover:bg-[#242b3a] border border-white/10 text-slate-200 font-semibold"
            >
              +0.2s
            </button>
            <button
              type="button"
              onClick={() =>
                onUpdateRef(selectedRef.id, {
                  timeScale: Math.max(0.25, Number(((selectedRef.timeScale ?? 1) - 0.25).toFixed(2))),
                })
              }
              className="min-h-[26px] px-2 rounded-md bg-[#1b202b] hover:bg-[#242b3a] border border-white/10 text-sky-200 font-semibold"
            >
              -Skala
            </button>
            <button
              type="button"
              onClick={() => onUpdateRef(selectedRef.id, { timeScale: 1 })}
              className="min-h-[26px] px-2 rounded-md bg-[#1b202b] hover:bg-[#242b3a] border border-white/10 text-slate-300 font-mono"
            >
              1.0x
            </button>
            <button
              type="button"
              onClick={() =>
                onUpdateRef(selectedRef.id, {
                  timeScale: Math.min(4, Number(((selectedRef.timeScale ?? 1) + 0.25).toFixed(2))),
                })
              }
              className="min-h-[26px] px-2 rounded-md bg-[#1b202b] hover:bg-[#242b3a] border border-white/10 text-sky-200 font-semibold"
            >
              +Skala
            </button>
            <button
              type="button"
              onClick={() => onUpdateRef(selectedRef.id, { muted: !selectedRef.muted })}
              className={`min-h-[26px] px-2 rounded-md border flex items-center gap-1 font-semibold ${
                selectedRef.muted
                  ? 'bg-amber-500/20 border-amber-400/50 text-amber-200'
                  : 'bg-[#1b202b] border-white/10 text-slate-300 hover:bg-[#242b3a]'
              }`}
              title={selectedRef.muted ? 'Aktifkan strip' : 'Bisukan strip'}
            >
              {selectedRef.muted ? <VolumeX className="w-3 h-3" /> : <Volume2 className="w-3 h-3" />}
            </button>
            <button
              type="button"
              onClick={() => onRemoveRef(selectedRef.id)}
              className="min-h-[26px] px-2 rounded-md bg-red-500/15 hover:bg-red-500/25 border border-red-400/30 text-red-300 font-semibold flex items-center gap-1"
              title="Hapus strip dari Action"
            >
              <Trash2 className="w-3 h-3" />
            </button>
          </div>
        </div>
      )}
    </div>
  );
};

interface BlendSpace1DEditorProps {
  overlap: ActionStripOverlap;
  action: SceneActionItem;
  objects: SceneObject[];
  allClips: ObjectAnimationClip[];
  time: number;
  onChange: (next: ActionBlendSpace1D) => void;
  onReset: () => void;
  onClose: () => void;
}

const BLEND_CURVES: { id: BlendSpace1DCurve; label: string }[] = [
  { id: 'linear', label: 'Linear' },
  { id: 'smooth', label: 'Smooth' },
  { id: 'easeIn', label: 'Ease In' },
  { id: 'easeOut', label: 'Ease Out' },
];

const BlendSpace1DEditor: React.FC<BlendSpace1DEditorProps> = ({
  overlap,
  action,
  objects,
  allClips,
  time,
  onChange,
  onReset,
  onClose,
}) => {
  const axisRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<{ type: 'cursor' | 'point'; refId?: string } | null>(null);
  const bs = overlap.blendSpace;
  const minS = Math.min(bs.minSpace, bs.maxSpace - 0.01);
  const maxS = Math.max(bs.maxSpace, minS + 0.01);
  const span = maxS - minS;

  const obj = objects.find((o) => o.id === overlap.objectId);
  const getClipLabel = (refId: string) => {
    const r = action.clipRefs.find((it) => it.id === refId);
    const clip = r ? allClips.find((c) => c.id === r.clipId) : undefined;
    return clip?.name ?? 'Anim';
  };

  const cursorValue = evaluateBlendSpaceCursor(bs, overlap.start, overlap.end, time);
  const weights = evaluateBlendSpaceWeights(bs, overlap.start, overlap.end, time);
  const toAxisPct = (v: number) => Math.max(0, Math.min(100, ((v - minS) / span) * 100));

  const valueFromClientX = (clientX: number) => {
    const el = axisRef.current;
    if (!el) return minS;
    const rect = el.getBoundingClientRect();
    const frac = Math.max(0, Math.min(1, (clientX - rect.left) / Math.max(1, rect.width)));
    return Number((minS + frac * span).toFixed(2));
  };

  const handleAxisDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    dragRef.current = { type: 'cursor' };
    const nextVal = valueFromClientX(e.clientX);
    onChange({ ...bs, mode: 'manual', blendPosition: nextVal });
  };

  const handlePointDown = (e: React.PointerEvent<HTMLButtonElement>, refId: string) => {
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    dragRef.current = { type: 'point', refId };
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLElement>) => {
    const drag = dragRef.current;
    if (!drag) return;
    e.stopPropagation();
    const nextVal = valueFromClientX(e.clientX);
    if (drag.type === 'cursor') {
      onChange({ ...bs, mode: 'manual', blendPosition: nextVal });
    } else if (drag.refId) {
      onChange({
        ...bs,
        points: bs.points.map((p) => (p.refId === drag.refId ? { ...p, position: nextVal } : p)),
      });
    }
  };

  const handlePointerUp = () => {
    dragRef.current = null;
  };

  const ticks = [0, 0.25, 0.5, 0.75, 1].map((f) => minS + f * span);

  return (
    <div className="p-2.5 rounded-xl bg-[#19130d] border border-orange-400/55 space-y-2.5 select-none">
      {/* Header */}
      <div className="flex items-center justify-between gap-2">
        <div className="min-w-0">
          <div className="flex items-center gap-1.5">
            <span className="w-2 h-2 rounded-full bg-orange-400 shrink-0" />
            <span className="text-xs font-bold text-orange-200 truncate">
              BlendSpace1D · {obj?.name ?? 'Objek'}
            </span>
          </div>
          <div className="text-[10px] text-orange-200/70 font-mono">
            {overlap.refIds.map(getClipLabel).join(' ↔ ')} · {overlap.start.toFixed(2)}s – {overlap.end.toFixed(2)}s
          </div>
        </div>
        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={onReset}
            className="min-h-[26px] px-2 rounded-md bg-white/5 hover:bg-white/10 border border-white/10 text-[10px] text-slate-300 font-semibold"
            title="Reset BlendSpace1D ke default"
          >
            <RotateCcw className="w-3 h-3" />
          </button>
          <button
            type="button"
            onClick={onClose}
            className="min-h-[26px] px-2 rounded-md bg-white/5 hover:bg-white/10 border border-white/10 text-[10px] text-slate-300 font-semibold"
            title="Tutup editor"
          >
            <X className="w-3 h-3" />
          </button>
        </div>
      </div>

      {/* Mode Switch */}
      <div className="flex items-center gap-1.5 flex-wrap">
        <button
          type="button"
          onClick={() => onChange({ ...bs, mode: 'crossfade' })}
          className={`min-h-[28px] px-2.5 rounded-lg border text-[10px] font-bold transition-colors ${
            bs.mode === 'crossfade'
              ? 'bg-orange-500 text-slate-950 border-orange-300'
              : 'bg-[#120e0a] text-orange-200/80 border-orange-400/30 hover:bg-orange-500/15'
          }`}
        >
          Auto Crossfade
        </button>
        <button
          type="button"
          onClick={() => onChange({ ...bs, mode: 'manual', blendPosition: cursorValue })}
          className={`min-h-[28px] px-2.5 rounded-lg border text-[10px] font-bold transition-colors ${
            bs.mode === 'manual'
              ? 'bg-orange-500 text-slate-950 border-orange-300'
              : 'bg-[#120e0a] text-orange-200/80 border-orange-400/30 hover:bg-orange-500/15'
          }`}
        >
          Manual 1D
        </button>
        {bs.mode === 'crossfade' && (
          <button
            type="button"
            onClick={() => onChange({ ...bs, reverse: !bs.reverse })}
            className={`min-h-[28px] px-2 rounded-lg border text-[10px] font-semibold flex items-center gap-1 ${
              bs.reverse
                ? 'bg-amber-500/20 border-amber-400/60 text-amber-200'
                : 'bg-[#120e0a] border-white/10 text-slate-300 hover:bg-white/5'
            }`}
            title="Balik arah transisi"
          >
            <ArrowLeftRight className="w-3 h-3" />
            <span>Balik</span>
          </button>
        )}
        <span className="ml-auto text-[10px] font-mono text-orange-300">
          pos: {cursorValue.toFixed(2)}
        </span>
      </div>

      {/* Godot-style Interactive 1D Blend Space Axis */}
      <div className="space-y-1">
        <div
          ref={axisRef}
          onPointerDown={handleAxisDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
          className="relative h-14 rounded-lg bg-[#100d0a] border border-orange-400/35 cursor-ew-resize touch-none px-2 overflow-visible"
        >
          {/* Grid ticks */}
          {ticks.map((tv, i) => (
            <div
              key={i}
              className="absolute top-2 bottom-2 border-l border-white/10 pointer-events-none"
              style={{ left: `${toAxisPct(tv)}%` }}
            >
              <span className="absolute -bottom-0.5 -translate-x-1/2 text-[8px] font-mono text-slate-500">
                {tv.toFixed(2)}
              </span>
            </div>
          ))}

          {/* Main 1D Horizontal Line */}
          <div className="absolute left-0 right-0 top-1/2 h-0.5 -translate-y-1/2 bg-orange-300/40 pointer-events-none" />

          {/* Active Blend Cursor */}
          <div
            style={{ left: `${toAxisPct(cursorValue)}%` }}
            className="absolute top-1 bottom-1 w-0.5 -translate-x-1/2 bg-orange-400 pointer-events-none z-20"
          >
            <div className="absolute -top-0.5 left-1/2 -translate-x-1/2 w-3 h-3 rotate-45 rounded-[2px] bg-orange-400 border border-white shadow" />
          </div>

          {/* Draggable Blend Points (Godot-style diamonds/markers) */}
          {bs.points.map((pt, idx) => {
            const label = getClipLabel(pt.refId);
            const pct = Math.round((weights[pt.refId] ?? 0) * 100);
            const palette = idx === 0
              ? 'bg-sky-400 border-sky-100 text-sky-950'
              : 'bg-emerald-400 border-emerald-100 text-emerald-950';
            return (
              <button
                key={pt.refId}
                type="button"
                onPointerDown={(e) => handlePointDown(e, pt.refId)}
                onPointerMove={handlePointerMove}
                onPointerUp={handlePointerUp}
                onPointerCancel={handlePointerUp}
                style={{ left: `${toAxisPct(pt.position)}%` }}
                className="absolute top-1/2 -translate-x-1/2 -translate-y-1/2 z-30 flex flex-col items-center cursor-ew-resize group"
                title={`${label} @ ${pt.position.toFixed(2)} (${pct}%) — geser untuk memindahkan titik`}
              >
                <span className="mb-1 px-1 py-0.5 rounded bg-black/80 text-[8px] font-bold text-white whitespace-nowrap pointer-events-none">
                  {label} {pct}%
                </span>
                <span
                  className={`w-3.5 h-3.5 rotate-45 rounded-[2px] border shadow-sm group-hover:scale-110 transition-transform ${palette}`}
                />
              </button>
            );
          })}
        </div>
        <div className="flex items-center justify-between text-[9px] text-orange-200/60">
          <span>Geser garis untuk atur posisi blend, geser titik untuk memindah animasi</span>
        </div>
      </div>

      {/* Curve Selector (for Auto Crossfade) & Range Controls */}
      <div className="flex items-center justify-between gap-2 flex-wrap">
        {bs.mode === 'crossfade' ? (
          <div className="flex items-center gap-1 flex-wrap">
            {BLEND_CURVES.map((c) => (
              <button
                key={c.id}
                type="button"
                onClick={() => onChange({ ...bs, curve: c.id })}
                className={`min-h-[24px] px-2 rounded-md border text-[10px] font-semibold ${
                  bs.curve === c.id
                    ? 'bg-orange-400/25 border-orange-300 text-orange-100'
                    : 'bg-[#120e0a] border-white/10 text-slate-400 hover:text-slate-200'
                }`}
              >
                {c.label}
              </button>
            ))}
          </div>
        ) : (
          <div className="flex items-center gap-1.5 flex-1 min-w-[140px]">
            <input
              type="range"
              min={minS}
              max={maxS}
              step={0.01}
              value={cursorValue}
              onChange={(e) =>
                onChange({ ...bs, mode: 'manual', blendPosition: Number(e.target.value) })
              }
              className="flex-1 accent-orange-400"
            />
          </div>
        )}

        <div className="flex items-center gap-1.5 text-[10px] font-mono">
          <label className="flex items-center gap-1 text-slate-400">
            Min
            <input
              type="number"
              step={0.5}
              value={bs.minSpace}
              onChange={(e) => {
                const nextMin = Number(e.target.value);
                if (!Number.isFinite(nextMin) || nextMin >= bs.maxSpace) return;
                onChange({ ...bs, minSpace: nextMin });
              }}
              className="w-12 h-[24px] px-1 rounded bg-[#100d0a] border border-white/15 text-slate-200 text-center"
            />
          </label>
          <label className="flex items-center gap-1 text-slate-400">
            Max
            <input
              type="number"
              step={0.5}
              value={bs.maxSpace}
              onChange={(e) => {
                const nextMax = Number(e.target.value);
                if (!Number.isFinite(nextMax) || nextMax <= bs.minSpace) return;
                onChange({ ...bs, maxSpace: nextMax });
              }}
              className="w-12 h-[24px] px-1 rounded bg-[#100d0a] border border-white/15 text-slate-200 text-center"
            />
          </label>
        </div>
      </div>

      {/* Live Weight Summary Bars */}
      <div className="grid grid-cols-2 gap-1.5">
        {bs.points.map((pt, idx) => {
          const pct = Math.round((weights[pt.refId] ?? 0) * 100);
          return (
            <div key={pt.refId} className="px-2 py-1 rounded-md bg-[#120e0a] border border-white/10 space-y-1">
              <div className="flex items-center justify-between text-[10px]">
                <span className="font-semibold text-slate-200 truncate">{getClipLabel(pt.refId)}</span>
                <span className="font-mono text-orange-300">{pct}%</span>
              </div>
              <div className="h-1.5 rounded-full bg-white/10 overflow-hidden">
                <div
                  className={idx === 0 ? 'h-full bg-sky-400' : 'h-full bg-emerald-400'}
                  style={{ width: `${pct}%` }}
                />
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};

export const AnimationPanel: React.FC<AnimationPanelProps> = ({
  animation: rawAnimation,
  playing,
  time,
  objects,
  activeObject,
  armatures,
  activeArmatureId,
  onUpdateAnimation,
  onTogglePlay,
  onScrubTime,
  onResetPreview,
  onKeyframeObject,
  onKeyframeMaterial,
  onKeyframeModifier,
  onKeyframeCamera,
  onKeyframeArmature,
  onSelectRigClip,
  onAddArmatureTrack,
  onOpenRigTab,
  onApplyPreset,
  onDeleteTrack,
  onDeleteKeyframe,
  onClearAllTracks,
  showViewportAnimSlider = false,
  onToggleViewportAnimSlider,
}) => {
  const [mainTab, setMainTab] = useState<MainTab>('action');
  const [subTab, setSubTab] = useState<AnimSubTab>('timeline');
  const [selectedTrackId, setSelectedTrackId] = useState<string | null>(null);
  const [selectedClipRefId, setSelectedClipRefId] = useState<string | null>(null);
  const [pickerClipId, setPickerClipId] = useState<string>('');
  const [editingClipId, setEditingClipId] = useState<string | null>(null);
  const [editingClipName, setEditingClipName] = useState('');
  const [editingActionId, setEditingActionId] = useState<string | null>(null);
  const [editingActionName, setEditingActionName] = useState('');
  const [autoSortTracks, setAutoSortTracks] = useState(false);
  const [selectedOverlapId, setSelectedOverlapId] = useState<string | null>(null);
  const [showCustomProp, setShowCustomProp] = useState(false);
  const [customPropName, setCustomPropName] = useState('Nilai Kustom');
  const [customPropType, setCustomPropType] = useState<
    'number' | 'text' | 'color' | 'boolean'
  >('number');
  const [customPropNum, setCustomPropNum] = useState<number>(0);
  const [customPropText, setCustomPropText] = useState<string>('Halo');
  const [customPropColor, setCustomPropColor] = useState<string>('#22d3ee');
  const [customPropBool, setCustomPropBool] = useState<boolean>(false);

  // Ensure the action/clip hierarchy is populated cleanly for legacy states
  const animation = useMemo(
    () => ensureActionModel(rawAnimation, objects),
    [rawAnimation, objects]
  );

  const actions = animation.actions ?? [];
  const activeAction = getActiveSceneAction(animation);
  const allClips = animation.objectClips ?? [];

  const activeObjId = activeObject?.id ?? null;
  const activeObjectClips = useMemo(
    () => (activeObjId ? getObjectClips(animation, activeObjId) : []),
    [animation, activeObjId]
  );
  const activeObjectClip = activeObjId
    ? getActiveObjectClip(animation, activeObjId)
    : undefined;

  // Tracks strictly belonging to the currently selected object
  const activeObjectTracks = useMemo(() => {
    if (!activeObjId) return [];
    return animation.tracks.filter(
      (tr) => getTrackOwnerObjectId(tr, objects) === activeObjId
    );
  }, [animation.tracks, activeObjId, objects]);

  // Armatures linked to the selected object (for Skeletal tab inside Animasi)
  const objectArmatures = useMemo(() => {
    if (!activeObject?.armature?.armatureId) return [];
    return armatures.filter((a) => a.id === activeObject.armature?.armatureId);
  }, [activeObject, armatures]);

  const activeObjectArmature =
    objectArmatures[0] ??
    armatures.find((a) => a.id === activeArmatureId && a.id === activeObject?.armature?.armatureId) ??
    null;

  // Keep selectedTrackId valid when switching objects or tabs
  useEffect(() => {
    const scopeTracks = mainTab === 'animasi' ? activeObjectTracks : animation.tracks;
    if (selectedTrackId && scopeTracks.some((t) => t.id === selectedTrackId)) return;
    setSelectedTrackId(scopeTracks[0]?.id ?? null);
  }, [mainTab, activeObjectTracks, animation.tracks, selectedTrackId]);

  const handleMainTabChange = (nextTab: MainTab) => {
    setMainTab(nextTab);
    if (nextTab === 'action') {
      onUpdateAnimation(applyActiveActionToTracks(animation));
    } else if (activeObjId && activeObjectClip) {
      onUpdateAnimation(
        selectObjectClip(animation, objects, activeObjId, activeObjectClip.id)
      );
    }
  };

  const duration = Math.max(
    0.2,
    mainTab === 'action'
      ? activeAction?.duration ?? animation.duration
      : activeObjectClip?.duration ?? animation.duration
  );

  const selectedTrack: AnimationTrack | undefined =
    (mainTab === 'animasi' ? activeObjectTracks : animation.tracks).find(
      (t) => t.id === selectedTrackId
    ) ?? (mainTab === 'animasi' ? activeObjectTracks[0] : animation.tracks[0]);

  const nearestKfOnSelected = selectedTrack?.keyframes.find(
    (k) => Math.abs(k.time - time) < 0.05
  );

  const toggleTrackMute = (trackId: string) => {
    const nextTracks = animation.tracks.map((tr) =>
      tr.id === trackId ? { ...tr, muted: !tr.muted } : tr
    );
    const updatedClips = activeObjectClip
      ? (animation.objectClips ?? []).map((c) =>
          c.id === activeObjectClip.id
            ? {
                ...c,
                tracks: c.tracks.map((tr) =>
                  tr.id === trackId ? { ...tr, muted: !tr.muted } : tr
                ),
              }
            : c
        )
      : animation.objectClips;
    onUpdateAnimation({
      ...animation,
      tracks: nextTracks,
      objectClips: updatedClips,
    });
  };

  const setTrackClipSpeed = (trackId: string, speed: number) => {
    const nextTracks = animation.tracks.map((tr) =>
      tr.id === trackId ? { ...tr, speed } : tr
    );
    onUpdateAnimation({ ...animation, tracks: nextTracks });
  };

  const applyEasingSelection = (easing: AnimationEasing) => {
    if (selectedTrack && nearestKfOnSelected) {
      const patchTracks = (trs: AnimationTrack[]) =>
        trs.map((tr) =>
          tr.id !== selectedTrack.id
            ? tr
            : {
                ...tr,
                keyframes: tr.keyframes.map((k) =>
                  k.id === nearestKfOnSelected.id ? { ...k, easing } : k
                ),
              }
        );
      onUpdateAnimation({
        ...animation,
        defaultEasing: easing,
        tracks: patchTracks(animation.tracks),
        objectClips: (animation.objectClips ?? []).map((c) => ({
          ...c,
          tracks: patchTracks(c.tracks),
        })),
      });
    } else {
      onUpdateAnimation({ ...animation, defaultEasing: easing });
    }
  };

  // --- Object Clip handlers ---
  const handleCreateObjectClip = () => {
    if (!activeObjId) return;
    const { state } = createObjectClip(animation, objects, activeObjId);
    onUpdateAnimation(state);
    onScrubTime(0);
  };

  const handleSelectObjectClip = (clipId: string) => {
    if (!activeObjId) return;
    onUpdateAnimation(selectObjectClip(animation, objects, activeObjId, clipId));
    onScrubTime(0);
  };

  const handleCommitRenameClip = () => {
    if (editingClipId && editingClipName.trim()) {
      onUpdateAnimation(renameObjectClip(animation, editingClipId, editingClipName));
    }
    setEditingClipId(null);
  };

  const handleDeleteObjectClip = (clipId: string) => {
    if (!activeObjId) return;
    onUpdateAnimation(deleteObjectClip(animation, objects, activeObjId, clipId));
  };

  // --- Scene Action (Cutscene) handlers ---
  const handleCreateAction = () => {
    const { state } = createSceneAction(animation, objects);
    onUpdateAnimation(state);
    onScrubTime(0);
  };

  const handleSelectAction = (actionId: string) => {
    onUpdateAnimation(selectSceneAction(animation, objects, actionId));
    onScrubTime(0);
  };

  const handleCommitRenameAction = () => {
    if (editingActionId && editingActionName.trim()) {
      onUpdateAnimation(renameSceneAction(animation, editingActionId, editingActionName));
    }
    setEditingActionId(null);
  };

  const handleDeleteAction = (actionId: string) => {
    onUpdateAnimation(deleteSceneAction(animation, objects, actionId));
  };

  const handleActionDurationChange = (nextDur: number) => {
    if (!activeAction) {
      onUpdateAnimation({ ...animation, duration: nextDur });
      return;
    }
    onUpdateAnimation({
      ...animation,
      duration: nextDur,
      actions: actions.map((a) =>
        a.id === activeAction.id ? { ...a, duration: nextDur } : a
      ),
    });
  };

  const handleObjectDurationChange = (nextDur: number) => {
    onUpdateAnimation({
      ...animation,
      duration: nextDur,
      objectClips: activeObjectClip
        ? allClips.map((c) =>
            c.id === activeObjectClip.id ? { ...c, duration: nextDur } : c
          )
        : allClips,
    });
  };

  // Keep selected clip in dropdown valid when object clips change
  useEffect(() => {
    if (allClips.length === 0) {
      if (pickerClipId !== '') setPickerClipId('');
      return;
    }
    if (!allClips.some((c) => c.id === pickerClipId)) {
      setPickerClipId(allClips[0].id);
    }
  }, [allClips, pickerClipId]);

  // Keep selected strip valid inside active Action
  useEffect(() => {
    if (!activeAction) {
      if (selectedClipRefId !== null) setSelectedClipRefId(null);
      return;
    }
    if (
      selectedClipRefId &&
      activeAction.clipRefs.some((r) => r.id === selectedClipRefId)
    ) {
      return;
    }
    setSelectedClipRefId(activeAction.clipRefs[0]?.id ?? null);
  }, [activeAction, selectedClipRefId]);

  const handleAddPickedClipToAction = () => {
    if (!activeAction || !pickerClipId) return;
    const clip = allClips.find((c) => c.id === pickerClipId);
    if (!clip) return;
    const next = addClipRefToAction(
      animation,
      objects,
      activeAction.id,
      clip.objectId,
      clip.id
    );
    onUpdateAnimation(next);
    const updatedAction = getActiveSceneAction(next);
    const newestRef = updatedAction?.clipRefs[updatedAction.clipRefs.length - 1];
    if (newestRef) setSelectedClipRefId(newestRef.id);
  };

  const actionOverlaps = useMemo(() => {
    if (!activeAction) return [];
    return detectActionOverlaps(activeAction, allClips, duration);
  }, [activeAction, allClips, duration]);

  useEffect(() => {
    if (selectedOverlapId && !actionOverlaps.some((ov) => ov.id === selectedOverlapId)) {
      setSelectedOverlapId(null);
    }
  }, [actionOverlaps, selectedOverlapId]);

  const selectedOverlap = selectedOverlapId
    ? actionOverlaps.find((ov) => ov.id === selectedOverlapId) ?? null
    : null;

  return (
    <div className="max-w-3xl mx-auto space-y-2.5">
      {/* Top-Level Action Panel Tabs: Action (Multi-Object Cutscene) | Animasi (Selected Object) */}
      <Tabs<MainTab>
        ariaLabel="Panel Action"
        value={mainTab}
        onChange={handleMainTabChange}
        accent="amber"
        fullWidth
        surfaceClassName="bg-[#181c24]"
        items={[
          {
            id: 'action',
            label: `Action (${actions.length})`,
            icon: <Clapperboard className="w-3.5 h-3.5" />,
          },
          {
            id: 'animasi',
            label: activeObject ? `Animasi · ${activeObject.name}` : 'Animasi',
            icon: <Film className="w-3.5 h-3.5" />,
          },
        ]}
      >
        {/* ================================================================ */}
        {/* ACTION TAB — Multi-Object NLA / Cutscene Sequencer               */}
        {/* ================================================================ */}
        {mainTab === 'action' && (
          <div className="space-y-2.5">
            {/* Action Switcher Row (+ Action button + buttons for each created Action) */}
            <div className="flex items-center gap-1.5 overflow-x-auto overscroll-x-contain touch-pan-x no-scrollbar pb-0.5">
              <button
                type="button"
                onClick={handleCreateAction}
                title="Buat Action cutscene baru"
                className="shrink-0 min-h-[34px] px-2.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-bold flex items-center gap-1"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Action</span>
              </button>
              {actions.map((act) => {
                const isActive = activeAction?.id === act.id;
                if (editingActionId === act.id) {
                  return (
                    <div
                      key={act.id}
                      className="shrink-0 flex items-center gap-1 bg-[#181c24] border border-amber-400 rounded-lg px-1.5 h-[34px]"
                    >
                      <input
                        autoFocus
                        type="text"
                        value={editingActionName}
                        onChange={(e) => setEditingActionName(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') handleCommitRenameAction();
                          if (e.key === 'Escape') setEditingActionId(null);
                        }}
                        className="w-24 bg-transparent text-xs text-slate-100 outline-none"
                      />
                      <button
                        type="button"
                        onClick={handleCommitRenameAction}
                        className="text-emerald-300"
                      >
                        <Check className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setEditingActionId(null)}
                        className="text-slate-400"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  );
                }
                return (
                  <button
                    key={act.id}
                    type="button"
                    onClick={() => handleSelectAction(act.id)}
                    className={`shrink-0 min-h-[34px] px-3 rounded-lg text-xs font-semibold border transition-colors flex items-center gap-1.5 ${
                      isActive
                        ? 'bg-amber-500/20 border-amber-400 text-amber-100'
                        : 'bg-[#181c24] border-white/10 text-slate-300 hover:bg-[#222836]'
                    }`}
                  >
                    <span>{act.name}</span>
                    <span className="text-[10px] opacity-70 font-mono-num">
                      {act.clipRefs.length}
                    </span>
                  </button>
                );
              })}
              {activeAction && editingActionId !== activeAction.id && (
                <div className="shrink-0 flex items-center gap-1 ml-auto pl-1">
                  <button
                    type="button"
                    aria-label="Ubah nama Action"
                    onClick={() => {
                      setEditingActionId(activeAction.id);
                      setEditingActionName(activeAction.name);
                    }}
                    className="w-8 h-8 rounded-lg bg-[#181c24] border border-white/10 text-slate-300 flex items-center justify-center"
                  >
                    <Pencil className="w-3 h-3" />
                  </button>
                  <button
                    type="button"
                    aria-label="Hapus Action"
                    onClick={() => handleDeleteAction(activeAction.id)}
                    className="w-8 h-8 rounded-lg bg-red-500/15 border border-red-400/30 text-red-300 flex items-center justify-center"
                  >
                    <Trash2 className="w-3 h-3" />
                  </button>
                </div>
              )}
            </div>

            {!activeAction ? (
              <div className="p-6 rounded-xl bg-[#181c24] border border-dashed border-white/15 text-center space-y-2.5">
                <div className="text-xs font-semibold text-slate-200">
                  Belum ada Action
                </div>
                <div className="text-[11px] text-slate-400 max-w-sm mx-auto">
                  Action tidak dibuat otomatis. Ketuk <strong className="text-amber-300">+ Action</strong> untuk membuat cutscene, lalu pilih animasi objek dari dropdown untuk digabungkan, digeser, dan discale.
                </div>
                <button
                  type="button"
                  onClick={handleCreateAction}
                  className="inline-flex items-center gap-1.5 min-h-[36px] px-4 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-bold"
                >
                  <Plus className="w-4 h-4" />
                  <span>Buat Action Baru</span>
                </button>
              </div>
            ) : (
              <>
                {/* Action Cutscene Transport */}
                <TransportHeader
                  animation={animation}
                  playing={playing}
                  time={time}
                  duration={duration}
                  showAutoKey={false}
                  onUpdateAnimation={onUpdateAnimation}
                  onTogglePlay={onTogglePlay}
                  onScrubTime={onScrubTime}
                  onResetPreview={onResetPreview}
                  onDurationChange={handleActionDurationChange}
                />

                {/* Dedicated NLA / Animation Strip Timeline (drag to shift, resize edges to scale) */}
                <ActionStripTimeline
                  action={activeAction}
                  duration={duration}
                  fps={animation.fps}
                  time={time}
                  objects={objects}
                  allClips={allClips}
                  autoSort={autoSortTracks}
                  onToggleAutoSort={() => setAutoSortTracks((v) => !v)}
                  overlaps={actionOverlaps}
                  selectedRefId={selectedClipRefId}
                  selectedOverlapId={selectedOverlapId}
                  onSelectRef={setSelectedClipRefId}
                  onSelectOverlap={setSelectedOverlapId}
                  onScrubTime={onScrubTime}
                  onUpdateRef={(refId, patch) =>
                    onUpdateAnimation(
                      updateActionClipRef(animation, objects, activeAction.id, refId, patch)
                    )
                  }
                  onRemoveRef={(refId) =>
                    onUpdateAnimation(
                      removeClipRefFromAction(animation, objects, activeAction.id, refId)
                    )
                  }
                  onDeleteSharedTrack={onDeleteTrack}
                />

                {/* Godot-style BlendSpace1D Editor when clicking an orange overlap region */}
                {selectedOverlap && (
                  <BlendSpace1DEditor
                    overlap={selectedOverlap}
                    action={activeAction}
                    objects={objects}
                    allClips={allClips}
                    time={time}
                    onChange={(nextBs) =>
                      onUpdateAnimation(
                        upsertActionBlendSpace(animation, objects, activeAction.id, nextBs)
                      )
                    }
                    onReset={() =>
                      onUpdateAnimation(
                        resetActionBlendSpace(animation, objects, activeAction.id, selectedOverlap.id)
                      )
                    }
                    onClose={() => setSelectedOverlapId(null)}
                  />
                )}

                {/* Dropdown Picker to Add Object Animation into Action + Cutscene Camera Controls */}
                <div className="p-2.5 rounded-xl bg-[#181c24] border border-white/10 space-y-2">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <select
                      aria-label="Pilih animasi objek untuk ditambahkan ke Action"
                      value={pickerClipId}
                      onChange={(e) => setPickerClipId(e.target.value)}
                      disabled={allClips.length === 0}
                      className="flex-1 min-w-[160px] h-[34px] px-2.5 rounded-lg bg-[#101319] border border-white/15 text-xs text-slate-100 outline-none focus:border-amber-400 disabled:opacity-45"
                    >
                      {allClips.length === 0 ? (
                        <option value="">Belum ada animasi objek</option>
                      ) : (
                        allClips.map((clip) => {
                          const obj = objects.find((o) => o.id === clip.objectId);
                          const dur = getClipBaseDuration(clip, animation.duration);
                          return (
                            <option key={clip.id} value={clip.id}>
                              {obj?.name ?? 'Objek'} · {clip.name} ({dur.toFixed(1)}s)
                            </option>
                          );
                        })
                      )}
                    </select>
                    <button
                      type="button"
                      disabled={!pickerClipId || allClips.length === 0}
                      onClick={handleAddPickedClipToAction}
                      className="shrink-0 min-h-[34px] px-3 rounded-lg bg-amber-500 hover:bg-amber-400 disabled:opacity-35 text-slate-950 text-xs font-bold flex items-center gap-1"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>Tambah</span>
                    </button>
                  </div>

                  <div className="flex items-center gap-1.5 flex-wrap pt-1 border-t border-white/5">
                    <button
                      type="button"
                      onClick={onKeyframeCamera}
                      className="min-h-[32px] px-2.5 rounded-lg bg-rose-500/20 border border-rose-400/50 text-rose-200 text-[11px] font-semibold flex items-center gap-1.5"
                    >
                      <Camera className="w-3.5 h-3.5" />
                      <span>+ Key Kamera</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => onApplyPreset('cameraOrbit')}
                      className="min-h-[32px] px-2.5 rounded-lg bg-[#101319] border border-rose-400/35 text-rose-200 text-[11px] font-semibold flex items-center gap-1.5"
                    >
                      <Sparkles className="w-3.5 h-3.5" />
                      <span>Orbit Kamera 360°</span>
                    </button>
                  </div>
                </div>
              </>
            )}
          </div>
        )}

        {/* ================================================================ */}
        {/* ANIMASI TAB — Strictly Scoped to the Selected Object             */}
        {/* ================================================================ */}
        {mainTab === 'animasi' && (
          <div className="space-y-2.5">
            {onToggleViewportAnimSlider && (
              <label className="flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg bg-[#181c24] border border-white/10 cursor-pointer select-none">
                <span className="flex items-center gap-2 min-w-0">
                  <Film className="w-3.5 h-3.5 text-sky-400 shrink-0" />
                  <span className="text-xs font-medium text-slate-200 truncate">
                    Tampilkan Slider di Viewport
                  </span>
                </span>
                <input
                  type="checkbox"
                  checked={showViewportAnimSlider}
                  onChange={(e) => onToggleViewportAnimSlider(e.target.checked)}
                  className="w-4 h-4 rounded accent-sky-400 shrink-0"
                />
              </label>
            )}
            {!activeObject ? (
              <div className="p-5 rounded-xl bg-[#181c24] border border-white/10 text-center text-xs text-slate-300 space-y-1">
                <div className="font-semibold text-slate-100">
                  Belum ada objek yang dipilih
                </div>
                <div className="text-slate-400">
                  Pilih satu objek di viewport terlebih dahulu. Isi tab Animasi selalu mengikuti objek yang terpilih.
                </div>
              </div>
            ) : (
              <Tabs<AnimSubTab>
                ariaLabel="Tab Animasi Objek"
                value={subTab}
                onChange={setSubTab}
                accent="sky"
                fullWidth
                surfaceClassName="bg-[#181c24]"
                items={[
                  {
                    id: 'timeline',
                    label: 'Timeline',
                    icon: <Film className="w-3.5 h-3.5" />,
                  },
                  {
                    id: 'skeletal',
                    label: 'Skeletal',
                    icon: <Bone className="w-3.5 h-3.5" />,
                  },
                  {
                    id: 'presets',
                    label: 'Preset',
                    icon: <Sparkles className="w-3.5 h-3.5" />,
                  },
                  {
                    id: 'curves',
                    label: 'Kurva',
                    icon: <Activity className="w-3.5 h-3.5" />,
                  },
                ]}
              >
                {/* TIMELINE TAB (Header Transport moved inside here!) */}
                {subTab === 'timeline' && (
                  <div className="space-y-2.5">
                    {/* Object Animation Clip Bar: [+] button + created clip buttons right beside it */}
                    <div className="flex items-center gap-1.5 overflow-x-auto overscroll-x-contain touch-pan-x no-scrollbar pb-0.5">
                      <button
                        type="button"
                        onClick={handleCreateObjectClip}
                        title={`Buat animasi baru untuk ${activeObject.name}`}
                        aria-label="Buat animasi baru"
                        className="shrink-0 min-h-[34px] px-2.5 rounded-lg bg-sky-500 hover:bg-sky-400 text-slate-950 text-xs font-bold flex items-center gap-1"
                      >
                        <Plus className="w-4 h-4" />
                        <span>Baru</span>
                      </button>

                      {activeObjectClips.map((clip) => {
                        const isActive = activeObjectClip?.id === clip.id;
                        if (editingClipId === clip.id) {
                          return (
                            <div
                              key={clip.id}
                              className="shrink-0 flex items-center gap-1 bg-[#181c24] border border-sky-400 rounded-lg px-1.5 h-[34px]"
                            >
                              <input
                                autoFocus
                                type="text"
                                value={editingClipName}
                                onChange={(e) => setEditingClipName(e.target.value)}
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter') handleCommitRenameClip();
                                  if (e.key === 'Escape') setEditingClipId(null);
                                }}
                                className="w-20 bg-transparent text-xs text-slate-100 outline-none"
                              />
                              <button
                                type="button"
                                onClick={handleCommitRenameClip}
                                className="text-emerald-300"
                              >
                                <Check className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => setEditingClipId(null)}
                                className="text-slate-400"
                              >
                                <X className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          );
                        }
                        return (
                          <button
                            key={clip.id}
                            type="button"
                            onClick={() => handleSelectObjectClip(clip.id)}
                            className={`shrink-0 min-h-[34px] px-3 rounded-lg text-xs font-semibold border transition-colors ${
                              isActive
                                ? 'bg-sky-500/25 border-sky-400 text-sky-100'
                                : 'bg-[#181c24] border-white/10 text-slate-300 hover:bg-[#222836]'
                            }`}
                          >
                            {clip.name}
                          </button>
                        );
                      })}

                      {activeObjectClip && editingClipId !== activeObjectClip.id && (
                        <div className="shrink-0 flex items-center gap-1 ml-auto pl-1">
                          <button
                            type="button"
                            aria-label="Ubah nama animasi"
                            onClick={() => {
                              setEditingClipId(activeObjectClip.id);
                              setEditingClipName(activeObjectClip.name);
                            }}
                            className="w-8 h-8 rounded-lg bg-[#181c24] border border-white/10 text-slate-300 flex items-center justify-center"
                          >
                            <Pencil className="w-3 h-3" />
                          </button>
                          <button
                            type="button"
                            aria-label="Hapus animasi"
                            onClick={() => handleDeleteObjectClip(activeObjectClip.id)}
                            className="w-8 h-8 rounded-lg bg-red-500/15 border border-red-400/30 text-red-300 flex items-center justify-center"
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        </div>
                      )}
                    </div>

                    {/* Header Transport (moved INSIDE Timeline tab) */}
                    <TransportHeader
                      animation={animation}
                      playing={playing}
                      time={time}
                      duration={duration}
                      showAutoKey
                      onUpdateAnimation={onUpdateAnimation}
                      onTogglePlay={onTogglePlay}
                      onScrubTime={onScrubTime}
                      onResetPreview={onResetPreview}
                      onDurationChange={handleObjectDurationChange}
                    />

                    {/* Single Tall Rich Blender-Style Timeline Slider (Selected Object Only) */}
                    <UnifiedTimelineScrubber
                      tracks={activeObjectTracks}
                      duration={duration}
                      fps={animation.fps}
                      time={time}
                      defaultEasing={animation.defaultEasing}
                      armatures={armatures}
                      selectedTrackId={selectedTrackId}
                      isObjectScoped
                      emptyHint={`Belum ada keyframe untuk ${activeObject.name}. Ketuk "+ Key Transform" atau tombol key lain di bawah.`}
                      onSelectTrack={setSelectedTrackId}
                      onScrubTime={onScrubTime}
                      onToggleMute={toggleTrackMute}
                      onDeleteTrack={onDeleteTrack}
                      onDeleteKeyframe={onDeleteKeyframe}
                    />

                    {/* Quick + Keyframe Bar (Transform replaces Objek!) */}
                    <div className="flex items-center gap-1.5 overflow-x-auto overscroll-x-contain touch-pan-x no-scrollbar pb-0.5">
                      <button
                        type="button"
                        onClick={onKeyframeObject}
                        className="shrink-0 min-h-[34px] px-2.5 rounded-lg bg-sky-500/20 border border-sky-400/50 text-sky-200 text-[11px] font-semibold flex items-center gap-1"
                      >
                        <KeyRound className="w-3 h-3" />
                        <span>+ Key Transform</span>
                      </button>
                      {activeObjectArmature && (
                        <button
                          type="button"
                          onClick={onKeyframeArmature}
                          className="shrink-0 min-h-[34px] px-2.5 rounded-lg bg-amber-500/20 border border-amber-400/50 text-amber-200 text-[11px] font-semibold flex items-center gap-1"
                        >
                          <KeyRound className="w-3 h-3" />
                          <span>+ Key Pose</span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={onKeyframeMaterial}
                        className="shrink-0 min-h-[34px] px-2.5 rounded-lg bg-purple-500/20 border border-purple-400/50 text-purple-200 text-[11px] font-semibold flex items-center gap-1"
                      >
                        <KeyRound className="w-3 h-3" />
                        <span>+ Key Material</span>
                      </button>
                      <button
                        type="button"
                        onClick={onKeyframeModifier}
                        className="shrink-0 min-h-[34px] px-2.5 rounded-lg bg-emerald-500/20 border border-emerald-400/50 text-emerald-200 text-[11px] font-semibold flex items-center gap-1"
                      >
                        <KeyRound className="w-3 h-3" />
                        <span>+ Key Modifier</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setShowCustomProp((v) => !v)}
                        className={`shrink-0 min-h-[34px] px-2.5 rounded-lg border text-[11px] font-semibold flex items-center gap-1 ${
                          showCustomProp
                            ? 'bg-cyan-500/25 border-cyan-300 text-cyan-100'
                            : 'bg-cyan-500/15 border-cyan-400/40 text-cyan-200'
                        }`}
                      >
                        <Hash className="w-3 h-3" />
                        <span>Nilai Kustom</span>
                      </button>
                    </div>

                    {showCustomProp && (
                      <div className="p-2.5 rounded-xl bg-[#181c24] border border-cyan-400/30 space-y-2">
                        <div className="flex items-center gap-2 flex-wrap">
                          <input
                            type="text"
                            value={customPropName}
                            onChange={(e) => setCustomPropName(e.target.value)}
                            placeholder="Nama properti"
                            className="flex-1 min-w-[120px] h-8 px-2.5 rounded-lg bg-[#111318] border border-white/10 text-xs text-slate-100 outline-none focus:border-cyan-400"
                          />
                          <select
                            value={customPropType}
                            onChange={(e) =>
                              setCustomPropType(
                                e.target.value as 'number' | 'text' | 'color' | 'boolean'
                              )
                            }
                            className="h-8 px-2 rounded-lg bg-[#111318] border border-white/10 text-xs text-slate-200"
                          >
                            <option value="number">Angka</option>
                            <option value="text">Teks</option>
                            <option value="color">Warna</option>
                            <option value="boolean">Toggle</option>
                          </select>
                        </div>
                        {(() => {
                          const safeName = customPropName.trim() || 'Nilai Kustom';
                          const propId = `custom:${activeObject.id}:${safeName
                            .toLowerCase()
                            .replace(/[^a-z0-9]+/g, '-')}`;
                          if (customPropType === 'number') {
                            return (
                              <AnimatableTextBox
                                id={propId}
                                label={`${activeObject.name} · ${safeName}`}
                                value={customPropNum}
                                valueType="number"
                                step={0.1}
                                precision={2}
                                onChange={(v) => setCustomPropNum(Number(v) || 0)}
                              />
                            );
                          }
                          if (customPropType === 'text') {
                            return (
                              <AnimatableTextBox
                                id={propId}
                                label={`${activeObject.name} · ${safeName}`}
                                value={customPropText}
                                valueType="text"
                                onChange={(v) => setCustomPropText(String(v))}
                              />
                            );
                          }
                          if (customPropType === 'color') {
                            return (
                              <AnimatableColor
                                id={propId}
                                label={`${activeObject.name} · ${safeName}`}
                                value={customPropColor}
                                onChange={setCustomPropColor}
                              />
                            );
                          }
                          return (
                            <AnimatableToggle
                              id={propId}
                              label={`${activeObject.name} · ${safeName}`}
                              value={customPropBool}
                              onChange={setCustomPropBool}
                            />
                          );
                        })()}
                      </div>
                    )}
                  </div>
                )}

                {/* SKELETAL TAB (Scoped to Selected Object's Armature) */}
                {subTab === 'skeletal' && (
                  <div className="p-3 rounded-xl bg-[#222630] border border-white/10 space-y-2.5">
                    {objectArmatures.length === 0 ? (
                      <div className="text-center py-3 text-xs text-slate-400 space-y-2">
                        <div>
                          {activeObject.name} belum terhubung dengan Armature / Rig.
                        </div>
                        <div className="flex items-center justify-center gap-2 flex-wrap">
                          <button
                            type="button"
                            onClick={onOpenRigTab}
                            className="min-h-[38px] px-3.5 rounded-lg bg-amber-500 text-slate-950 font-semibold text-xs"
                          >
                            Buka Tab Rig
                          </button>
                          <button
                            type="button"
                            onClick={() => onApplyPreset('mannequinWalk')}
                            className="min-h-[38px] px-3.5 rounded-lg bg-[#181c24] border border-white/10 text-slate-200 font-semibold text-xs"
                          >
                            Muat Mannequin Walk
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div className="space-y-2.5">
                        {objectArmatures.map((arm) => {
                          const track = activeObjectTracks.find(
                            (t) => t.kind === 'armature' && t.targetId === arm.id
                          );
                          return (
                            <div
                              key={arm.id}
                              className="p-2.5 rounded-lg bg-[#181c24] border border-white/10 space-y-2"
                            >
                              <div className="flex items-center justify-between gap-2">
                                <span className="text-xs font-semibold text-amber-300 flex items-center gap-1.5">
                                  <Bone className="w-3.5 h-3.5" />
                                  {arm.name}
                                </span>
                                <div className="flex items-center gap-1">
                                  {!track && (
                                    <button
                                      type="button"
                                      onClick={() => onAddArmatureTrack(arm.id)}
                                      className="min-h-[28px] px-2 rounded bg-amber-500/20 text-amber-200 text-[11px] font-semibold flex items-center gap-1"
                                    >
                                      <Plus className="w-3 h-3" />
                                      <span>Ke Timeline</span>
                                    </button>
                                  )}
                                  <button
                                    type="button"
                                    onClick={onOpenRigTab}
                                    className="min-h-[28px] px-2 rounded bg-[#262b38] text-slate-200 text-[11px] font-semibold"
                                  >
                                    Pose
                                  </button>
                                </div>
                              </div>

                              <div className="flex items-center gap-1.5 flex-wrap">
                                {arm.animations.map((clip) => {
                                  const isActive =
                                    (track?.clipId ?? arm.activeAnimationId) === clip.id;
                                  return (
                                    <button
                                      key={clip.id}
                                      type="button"
                                      onClick={() => onSelectRigClip(arm.id, clip.id)}
                                      className={`min-h-[32px] px-2.5 rounded-lg text-xs font-semibold border ${
                                        isActive
                                          ? 'bg-amber-500 text-slate-950 border-amber-400'
                                          : 'bg-[#111318] border-white/10 text-slate-300'
                                      }`}
                                    >
                                      {clip.name}
                                    </button>
                                  );
                                })}
                              </div>

                              {track && (
                                <label className="flex items-center gap-2 text-xs text-slate-300">
                                  <span className="w-20 shrink-0">Kecepatan</span>
                                  <input
                                    type="range"
                                    min={0.25}
                                    max={2.5}
                                    step={0.05}
                                    value={track.speed ?? 1}
                                    onChange={(e) =>
                                      setTrackClipSpeed(track.id, parseFloat(e.target.value))
                                    }
                                    className="touch-slider flex-1"
                                  />
                                  <span className="w-10 text-right font-mono-num">
                                    {(track.speed ?? 1).toFixed(2)}x
                                  </span>
                                </label>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                )}

                {/* PRESETS TAB (Object-Scoped) */}
                {subTab === 'presets' && (
                  <div className="space-y-2">
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                      <button
                        type="button"
                        onClick={() => onApplyPreset('turntable')}
                        className="min-h-[48px] px-3 py-2 rounded-xl bg-sky-500/20 hover:bg-sky-500/30 border border-sky-400/40 text-sky-200 text-xs font-semibold flex flex-col items-start justify-center"
                      >
                        <span>Turntable 360°</span>
                        <span className="text-[10px] opacity-75">
                          Putar {activeObject.name}
                        </span>
                      </button>
                      <button
                        type="button"
                        onClick={() => onApplyPreset('bounce')}
                        className="min-h-[48px] px-3 py-2 rounded-xl bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-400/40 text-emerald-200 text-xs font-semibold flex flex-col items-start justify-center"
                      >
                        <span>Bounce / Lompat</span>
                        <span className="text-[10px] opacity-75">Squash &amp; pantul</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => onApplyPreset('float')}
                        className="min-h-[48px] px-3 py-2 rounded-xl bg-cyan-500/20 hover:bg-cyan-500/30 border border-cyan-400/40 text-cyan-200 text-xs font-semibold flex flex-col items-start justify-center"
                      >
                        <span>Melayang</span>
                        <span className="text-[10px] opacity-75">Hover halus + tilt</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => onApplyPreset('materialPulse')}
                        className="min-h-[48px] px-3 py-2 rounded-xl bg-purple-500/20 hover:bg-purple-500/30 border border-purple-400/40 text-purple-200 text-xs font-semibold flex flex-col items-start justify-center"
                      >
                        <span>Pulse Material</span>
                        <span className="text-[10px] opacity-75">
                          Warna, rough &amp; metal
                        </span>
                      </button>
                      <button
                        type="button"
                        onClick={() => onApplyPreset('mannequinWalk')}
                        className="min-h-[48px] px-3 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-bold flex flex-col items-start justify-center"
                      >
                        <span>Mannequin + Walk</span>
                        <span className="text-[10px] font-medium opacity-80">
                          Skeletal IK preset
                        </span>
                      </button>
                    </div>

                    {activeObjectTracks.length > 0 && (
                      <button
                        type="button"
                        onClick={onClearAllTracks}
                        className="w-full min-h-[38px] rounded-xl bg-red-500/15 hover:bg-red-500/25 border border-red-500/30 text-red-300 text-xs font-semibold flex items-center justify-center gap-1.5"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>Hapus Semua Key {activeObject.name}</span>
                      </button>
                    )}
                  </div>
                )}

                {/* EASING CURVES TAB */}
                {subTab === 'curves' && (
                  <div className="p-3 rounded-xl bg-[#222630] border border-white/10 space-y-2">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-semibold text-slate-200">
                        {selectedTrack && nearestKfOnSelected
                          ? `Kurva Keyframe (${nearestKfOnSelected.time.toFixed(2)}s)`
                          : 'Kurva Default Keyframe Baru'}
                      </span>
                      <span className="text-amber-300 font-semibold capitalize">
                        {nearestKfOnSelected?.easing ?? animation.defaultEasing}
                      </span>
                    </div>
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                      {ANIMATION_EASINGS.map((ease) => {
                        const current =
                          nearestKfOnSelected?.easing ?? animation.defaultEasing;
                        const active = current === ease.id;
                        return (
                          <button
                            key={ease.id}
                            type="button"
                            onClick={() => applyEasingSelection(ease.id)}
                            className={`p-2 rounded-xl border flex flex-col items-center gap-1 transition-colors ${
                              active
                                ? 'bg-amber-500/20 border-amber-400 text-amber-200'
                                : 'bg-[#181c24] border-white/10 text-slate-300'
                            }`}
                          >
                            <svg viewBox="0 0 120 56" className="w-full h-10">
                              <path
                                d={buildEasingSvgPath(ease.id, 120, 56)}
                                fill="none"
                                stroke={active ? '#fbbf24' : '#38bdf8'}
                                strokeWidth={3}
                                strokeLinecap="round"
                                strokeLinejoin="round"
                              />
                            </svg>
                            <span className="text-[11px] font-semibold">
                              {ease.label}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
              </Tabs>
            )}
          </div>
        )}
      </Tabs>
    </div>
  );
};
