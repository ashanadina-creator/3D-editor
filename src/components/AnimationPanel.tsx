import React, { useState } from 'react';
import {
  Activity,
  Bone,
  Camera,
  Film,
  Hash,
  KeyRound,
  Palette,
  Pause,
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
  Box,
} from 'lucide-react';
import {
  AnimatableColor,
  AnimatableTextBox,
  AnimatableToggle,
} from './AnimatableValue';
import {
  ANIMATION_EASINGS,
  buildEasingSvgPath,
} from '../engine/animationEngine';
import {
  AnimationEasing,
  AnimationTrack,
  ArmatureData,
  SceneAnimationState,
  SceneObject,
} from '../engine/types';

interface AnimationPanelProps {
  animation: SceneAnimationState;
  playing: boolean;
  time: number;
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
  onApplyPreset: (preset: 'turntable' | 'bounce' | 'float' | 'materialPulse' | 'cameraOrbit' | 'mannequinWalk') => void;
  onDeleteTrack: (trackId: string) => void;
  onDeleteKeyframe: (trackId: string, keyframeId: string) => void;
  onClearAllTracks: () => void;
}

type AnimSubTab = 'timeline' | 'skeletal' | 'presets' | 'curves';

const SPEED_OPTIONS = [0.25, 0.5, 1, 1.5, 2];
const FPS_OPTIONS: (12 | 24 | 30 | 60)[] = [12, 24, 30, 60];

export const AnimationPanel: React.FC<AnimationPanelProps> = ({
  animation,
  playing,
  time,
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
}) => {
  const [subTab, setSubTab] = useState<AnimSubTab>('timeline');
  const [selectedTrackId, setSelectedTrackId] = useState<string | null>(null);
  const [showCustomProp, setShowCustomProp] = useState(false);
  const [customPropName, setCustomPropName] = useState('Nilai Kustom');
  const [customPropType, setCustomPropType] = useState<'number' | 'text' | 'color' | 'boolean'>('number');
  const [customPropNum, setCustomPropNum] = useState<number>(0);
  const [customPropText, setCustomPropText] = useState<string>('Halo');
  const [customPropColor, setCustomPropColor] = useState<string>('#22d3ee');
  const [customPropBool, setCustomPropBool] = useState<boolean>(false);

  const duration = Math.max(0.2, animation.duration);
  const currentFrame = Math.round(time * animation.fps);
  const totalFrames = Math.round(duration * animation.fps);

  const activeArmature =
    armatures.find((a) => a.id === activeArmatureId) ?? armatures[0] ?? null;

  const selectedTrack: AnimationTrack | undefined =
    animation.tracks.find((t) => t.id === selectedTrackId) ?? animation.tracks[0];

  const nearestKfOnSelected = selectedTrack?.keyframes.find(
    (k) => Math.abs(k.time - time) < 0.05
  );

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

  const toggleTrackMute = (trackId: string) => {
    onUpdateAnimation({
      ...animation,
      tracks: animation.tracks.map((tr) =>
        tr.id === trackId ? { ...tr, muted: !tr.muted } : tr
      ),
    });
  };

  const setTrackClipSpeed = (trackId: string, speed: number) => {
    onUpdateAnimation({
      ...animation,
      tracks: animation.tracks.map((tr) =>
        tr.id === trackId ? { ...tr, speed } : tr
      ),
    });
  };

  const applyEasingSelection = (easing: AnimationEasing) => {
    if (selectedTrack && nearestKfOnSelected) {
      onUpdateAnimation({
        ...animation,
        defaultEasing: easing,
        tracks: animation.tracks.map((tr) =>
          tr.id !== selectedTrack.id
            ? tr
            : {
                ...tr,
                keyframes: tr.keyframes.map((k) =>
                  k.id === nearestKfOnSelected.id ? { ...k, easing } : k
                ),
              }
        ),
      });
    } else {
      onUpdateAnimation({ ...animation, defaultEasing: easing });
    }
  };

  const trackIcon = (kind: AnimationTrack['kind']) => {
    switch (kind) {
      case 'armature':
        return <Bone className="w-3.5 h-3.5 shrink-0" />;
      case 'object':
        return <Box className="w-3.5 h-3.5 shrink-0" />;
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

  const rulerMarks = 5;

  return (
    <div className="max-w-3xl mx-auto space-y-2.5">
      {/* Transport Header */}
      <div className="p-2.5 rounded-xl bg-[#222630] border border-white/10 space-y-2">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => onScrubTime(0)}
              aria-label="Ke awal timeline"
              className="min-w-[36px] min-h-[36px] rounded-lg bg-[#181c24] hover:bg-[#2a303d] text-slate-200 flex items-center justify-center"
            >
              <SkipBack className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={onTogglePlay}
              aria-label={playing ? 'Pause animasi' : 'Putar animasi'}
              className={`min-h-[36px] px-4 rounded-lg text-xs font-bold flex items-center gap-1.5 transition-colors ${
                playing
                  ? 'bg-red-500 hover:bg-red-400 text-white'
                  : 'bg-emerald-500 hover:bg-emerald-400 text-slate-950'
              }`}
            >
              {playing ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4" />}
              <span>{playing ? 'Pause' : 'Play'}</span>
            </button>
            <button
              type="button"
              onClick={() => onScrubTime(duration)}
              aria-label="Ke akhir timeline"
              className="min-w-[36px] min-h-[36px] rounded-lg bg-[#181c24] hover:bg-[#2a303d] text-slate-200 flex items-center justify-center"
            >
              <SkipForward className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={onResetPreview}
              title="Kembalikan preview ke pose asal"
              aria-label="Reset preview animasi"
              className="min-w-[36px] min-h-[36px] rounded-lg bg-[#181c24] hover:bg-[#2a303d] text-slate-300 flex items-center justify-center"
            >
              <RotateCcw className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="flex items-center gap-1 flex-wrap">
            <button
              type="button"
              onClick={() => onUpdateAnimation({ ...animation, loop: !animation.loop })}
              className={`min-h-[32px] px-2.5 rounded-lg text-[11px] font-semibold border ${
                animation.loop
                  ? 'bg-amber-500/20 border-amber-400 text-amber-200'
                  : 'bg-[#181c24] border-white/10 text-slate-400'
              }`}
            >
              Loop: {animation.loop ? 'ON' : 'OFF'}
            </button>
            <button
              type="button"
              onClick={cycleSpeed}
              title="Ubah kecepatan playback"
              className="min-h-[32px] px-2.5 rounded-lg bg-[#181c24] border border-white/10 text-[11px] font-semibold font-mono-num text-sky-200"
            >
              {animation.speed}x
            </button>
            <button
              type="button"
              onClick={cycleFps}
              title="Ubah FPS timeline"
              className="min-h-[32px] px-2.5 rounded-lg bg-[#181c24] border border-white/10 text-[11px] font-semibold font-mono-num text-slate-200"
            >
              {animation.fps} fps
            </button>
            <button
              type="button"
              onClick={() => onUpdateAnimation({ ...animation, autoKey: !animation.autoKey })}
              title="Rekam keyframe otomatis saat mengubah pose"
              className={`min-h-[32px] px-2.5 rounded-lg text-[11px] font-semibold border flex items-center gap-1 ${
                animation.autoKey
                  ? 'bg-rose-500/25 border-rose-400 text-rose-200'
                  : 'bg-[#181c24] border-white/10 text-slate-400'
              }`}
            >
              <span
                className={`w-2 h-2 rounded-full ${
                  animation.autoKey ? 'bg-rose-400 animate-pulse' : 'bg-slate-500'
                }`}
              />
              <span>Auto</span>
            </button>
          </div>
        </div>

        {/* Global Playhead Scrubber */}
        <div className="space-y-1">
          <div className="flex items-center justify-between text-[11px] text-slate-300 font-mono-num">
            <span>
              t = {time.toFixed(2)}s · Frame {currentFrame}/{totalFrames}
            </span>
            <label className="flex items-center gap-1.5 text-slate-400">
              <span>Durasi</span>
              <select
                value={duration}
                onChange={(e) =>
                  onUpdateAnimation({
                    ...animation,
                    duration: parseFloat(e.target.value),
                  })
                }
                className="h-6 px-1.5 rounded bg-[#181c24] border border-white/10 text-[11px] text-slate-100"
              >
                {[1.5, 2, 3, 4, 5, 6, 8, 10, 12].map((d) => (
                  <option key={d} value={d}>
                    {d}s
                  </option>
                ))}
              </select>
            </label>
          </div>
          <input
            type="range"
            min={0}
            max={duration}
            step={0.02}
            value={Math.min(duration, time)}
            onChange={(e) => onScrubTime(parseFloat(e.target.value))}
            className="touch-slider w-full"
          />
        </div>
      </div>

      {/* Sub-Tabs */}
      <div className="grid grid-cols-4 gap-1.5">
        {(
          [
            { id: 'timeline', label: 'Timeline', icon: <Film className="w-3.5 h-3.5" /> },
            { id: 'skeletal', label: 'Skeletal', icon: <Bone className="w-3.5 h-3.5" /> },
            { id: 'presets', label: 'Preset', icon: <Sparkles className="w-3.5 h-3.5" /> },
            { id: 'curves', label: 'Kurva', icon: <Activity className="w-3.5 h-3.5" /> },
          ] as { id: AnimSubTab; label: string; icon: React.ReactNode }[]
        ).map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setSubTab(tab.id)}
            className={`min-h-[36px] px-2 rounded-lg text-xs font-semibold flex items-center justify-center gap-1 border transition-colors ${
              subTab === tab.id
                ? 'bg-amber-500/20 border-amber-400 text-amber-200'
                : 'bg-[#181c24] border-white/10 text-slate-300'
            }`}
          >
            {tab.icon}
            <span>{tab.label}</span>
          </button>
        ))}
      </div>

      {/* TIMELINE / DOPE SHEET TAB */}
      {subTab === 'timeline' && (
        <div className="space-y-2.5">
          {/* Quick + Keyframe Bar */}
          <div className="flex items-center gap-1.5 overflow-x-auto overscroll-x-contain touch-pan-x no-scrollbar pb-0.5">
            <button
              type="button"
              onClick={onKeyframeArmature}
              disabled={!activeArmature}
              className="shrink-0 min-h-[34px] px-2.5 rounded-lg bg-amber-500/20 border border-amber-400/50 disabled:opacity-35 text-amber-200 text-[11px] font-semibold flex items-center gap-1"
            >
              <KeyRound className="w-3 h-3" />
              <span>+ Key Pose</span>
            </button>
            <button
              type="button"
              onClick={onKeyframeObject}
              disabled={!activeObject}
              className="shrink-0 min-h-[34px] px-2.5 rounded-lg bg-sky-500/20 border border-sky-400/50 disabled:opacity-35 text-sky-200 text-[11px] font-semibold flex items-center gap-1"
            >
              <KeyRound className="w-3 h-3" />
              <span>+ Key Objek</span>
            </button>
            <button
              type="button"
              onClick={onKeyframeMaterial}
              disabled={!activeObject}
              className="shrink-0 min-h-[34px] px-2.5 rounded-lg bg-purple-500/20 border border-purple-400/50 disabled:opacity-35 text-purple-200 text-[11px] font-semibold flex items-center gap-1"
            >
              <KeyRound className="w-3 h-3" />
              <span>+ Key Material</span>
            </button>
            <button
              type="button"
              onClick={onKeyframeModifier}
              disabled={!activeObject}
              className="shrink-0 min-h-[34px] px-2.5 rounded-lg bg-emerald-500/20 border border-emerald-400/50 disabled:opacity-35 text-emerald-200 text-[11px] font-semibold flex items-center gap-1"
            >
              <KeyRound className="w-3 h-3" />
              <span>+ Key Modifier</span>
            </button>
            <button
              type="button"
              onClick={onKeyframeCamera}
              className="shrink-0 min-h-[34px] px-2.5 rounded-lg bg-rose-500/20 border border-rose-400/50 text-rose-200 text-[11px] font-semibold flex items-center gap-1"
            >
              <KeyRound className="w-3 h-3" />
              <span>+ Key Kamera</span>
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
                    setCustomPropType(e.target.value as 'number' | 'text' | 'color' | 'boolean')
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
                const propId = `custom:${safeName.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`;
                if (customPropType === 'number') {
                  return (
                    <AnimatableTextBox
                      id={propId}
                      label={safeName}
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
                      label={safeName}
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
                      label={safeName}
                      value={customPropColor}
                      onChange={setCustomPropColor}
                    />
                  );
                }
                return (
                  <AnimatableToggle
                    id={propId}
                    label={safeName}
                    value={customPropBool}
                    onChange={setCustomPropBool}
                  />
                );
              })()}
            </div>
          )}

          {/* Dope Sheet Tracks */}
          {animation.tracks.length === 0 ? (
            <div className="p-4 rounded-xl bg-[#111318] border border-white/10 text-center text-xs text-slate-400 space-y-1.5">
              <div className="text-slate-200 font-semibold">Timeline masih kosong.</div>
              <div>
                Ketuk tombol <strong className="text-sky-300">+ Key</strong> di atas untuk merekam
                keyframe manual, atau buka tab <strong className="text-amber-300">Preset</strong>{' '}
                untuk langsung mencoba Turntable, Bounce, Orbit Kamera, atau Mannequin Walk.
              </div>
            </div>
          ) : (
            <div className="p-2.5 rounded-xl bg-[#181c24] border border-white/10 space-y-2">
              {/* Time Ruler */}
              <div className="flex items-center gap-2 text-[10px] font-mono-num text-slate-500">
                <div className="w-28 shrink-0">Track</div>
                <div className="relative flex-1 h-4 flex items-center justify-between">
                  {Array.from({ length: rulerMarks }).map((_, idx) => {
                    const sec = (duration * idx) / (rulerMarks - 1);
                    return <span key={idx}>{sec.toFixed(1)}s</span>;
                  })}
                </div>
                <div className="w-14 shrink-0" />
              </div>

              {animation.tracks.map((track) => {
                const isSelected = selectedTrack?.id === track.id;
                const playheadPct = Math.max(0, Math.min(100, (time / duration) * 100));
                return (
                  <div
                    key={track.id}
                    onClick={() => setSelectedTrackId(track.id)}
                    className={`flex items-center gap-2 p-1.5 rounded-lg border transition-colors ${
                      isSelected
                        ? 'bg-[#252b38] border-white/25'
                        : 'bg-[#12161d] border-white/5'
                    }`}
                  >
                    <div
                      className="w-28 shrink-0 flex items-center gap-1.5 min-w-0 text-[11px] font-medium"
                      style={{ color: track.muted ? '#64748b' : track.color }}
                    >
                      {trackIcon(track.kind)}
                      <span className="truncate">{track.name}</span>
                    </div>

                    <div className="relative flex-1 h-7 rounded bg-[#0e1117] border border-white/5 overflow-hidden">
                      {/* Playhead needle */}
                      <div
                        className="absolute top-0 bottom-0 w-px bg-amber-400/80 pointer-events-none"
                        style={{ left: `${playheadPct}%` }}
                      />

                      {track.kind === 'armature' ? (
                        <div
                          className="absolute inset-y-1 left-0.5 right-0.5 rounded px-2 flex items-center text-[10px] font-semibold truncate"
                          style={{
                            backgroundColor: track.muted ? 'rgba(100,116,139,0.2)' : 'rgba(245,158,11,0.25)',
                            color: track.muted ? '#94a3b8' : '#fde68a',
                          }}
                        >
                          {(() => {
                            const arm = armatures.find((a) => a.id === track.targetId);
                            const clip = arm?.animations.find(
                              (c) => c.id === (track.clipId ?? arm.activeAnimationId)
                            );
                            return clip ? `${clip.name} · ${(track.speed ?? 1).toFixed(1)}x` : 'Rig Clip';
                          })()}
                        </div>
                      ) : (
                        track.keyframes.map((kf) => {
                          const pct = Math.max(2, Math.min(98, (kf.time / duration) * 100));
                          const isNear = Math.abs(kf.time - time) < 0.05;
                          return (
                            <button
                              key={kf.id}
                              type="button"
                              title={`${track.name} @ ${kf.time.toFixed(2)}s${
                                kf.property
                                  ? ` · ${
                                      typeof kf.property.value === 'number'
                                        ? kf.property.value.toFixed(2)
                                        : String(kf.property.value)
                                    }`
                                  : ''
                              } (${kf.easing ?? animation.defaultEasing})`}
                              onClick={(e) => {
                                e.stopPropagation();
                                setSelectedTrackId(track.id);
                                onScrubTime(kf.time);
                              }}
                              style={{
                                left: `${pct}%`,
                                backgroundColor: isNear ? '#fef08a' : track.color,
                              }}
                              className={`absolute top-1/2 -translate-x-1/2 -translate-y-1/2 w-3 h-3 rotate-45 border border-slate-950 transition-transform ${
                                isNear ? 'scale-125' : ''
                              }`}
                            />
                          );
                        })
                      )}
                    </div>

                    <div className="w-14 shrink-0 flex items-center justify-end gap-1">
                      <button
                        type="button"
                        aria-label={track.muted ? 'Aktifkan track' : 'Bisukan track'}
                        onClick={(e) => {
                          e.stopPropagation();
                          toggleTrackMute(track.id);
                        }}
                        className="w-6 h-6 rounded bg-[#1d232e] text-slate-300 flex items-center justify-center"
                      >
                        {track.muted ? (
                          <VolumeX className="w-3 h-3 text-slate-500" />
                        ) : (
                          <Volume2 className="w-3 h-3" />
                        )}
                      </button>
                      <button
                        type="button"
                        aria-label="Hapus track"
                        onClick={(e) => {
                          e.stopPropagation();
                          onDeleteTrack(track.id);
                        }}
                        className="w-6 h-6 rounded bg-red-500/15 text-red-300 flex items-center justify-center"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </div>
                  </div>
                );
              })}

              {selectedTrack && nearestKfOnSelected && (
                <div className="pt-1.5 border-t border-white/10 flex items-center justify-between gap-2 flex-wrap text-[11px]">
                  <span className="text-slate-300">
                    Key @ <strong className="font-mono-num">{nearestKfOnSelected.time.toFixed(2)}s</strong>
                    {nearestKfOnSelected.property && (
                      <>
                        {' '}· Nilai:{' '}
                        <strong className="text-cyan-300 font-mono-num">
                          {typeof nearestKfOnSelected.property.value === 'number'
                            ? nearestKfOnSelected.property.value.toFixed(2)
                            : String(nearestKfOnSelected.property.value)}
                        </strong>
                      </>
                    )}{' '}
                    · Easing: <strong className="text-amber-300 capitalize">{nearestKfOnSelected.easing ?? animation.defaultEasing}</strong>
                  </span>
                  <button
                    type="button"
                    onClick={() => onDeleteKeyframe(selectedTrack.id, nearestKfOnSelected.id)}
                    className="min-h-[28px] px-2.5 rounded-lg bg-red-500/15 text-red-300 font-semibold flex items-center gap-1"
                  >
                    <Trash2 className="w-3 h-3" />
                    <span>Hapus Key</span>
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* SKELETAL TAB */}
      {subTab === 'skeletal' && (
        <div className="p-3 rounded-xl bg-[#222630] border border-white/10 space-y-2.5">
          {armatures.length === 0 ? (
            <div className="text-center py-3 text-xs text-slate-400 space-y-2">
              <div>Belum ada Armature / Rig di scene.</div>
              <div className="flex items-center justify-center gap-2 flex-wrap">
                <button
                  type="button"
                  onClick={() => onApplyPreset('mannequinWalk')}
                  className="min-h-[38px] px-3.5 rounded-lg bg-amber-500 text-slate-950 font-semibold text-xs"
                >
                  Buat Mannequin + Animasi Walk
                </button>
                <button
                  type="button"
                  onClick={onOpenRigTab}
                  className="min-h-[38px] px-3.5 rounded-lg bg-[#181c24] border border-white/10 text-slate-200 font-semibold text-xs"
                >
                  Buka Tab Rig
                </button>
              </div>
            </div>
          ) : (
            <div className="space-y-2.5">
              {armatures.map((arm) => {
                const track = animation.tracks.find(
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

      {/* PRESETS TAB */}
      {subTab === 'presets' && (
        <div className="space-y-2">
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
            <button
              type="button"
              onClick={() => onApplyPreset('mannequinWalk')}
              className="min-h-[48px] px-3 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-bold flex flex-col items-start justify-center"
            >
              <span>Mannequin + Walk</span>
              <span className="text-[10px] font-medium opacity-80">Skeletal IK preset</span>
            </button>
            <button
              type="button"
              disabled={!activeObject}
              onClick={() => onApplyPreset('turntable')}
              className="min-h-[48px] px-3 py-2 rounded-xl bg-sky-500/20 hover:bg-sky-500/30 border border-sky-400/40 disabled:opacity-40 text-sky-200 text-xs font-semibold flex flex-col items-start justify-center"
            >
              <span>Turntable 360°</span>
              <span className="text-[10px] opacity-75">Putar objek aktif</span>
            </button>
            <button
              type="button"
              disabled={!activeObject}
              onClick={() => onApplyPreset('bounce')}
              className="min-h-[48px] px-3 py-2 rounded-xl bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-400/40 disabled:opacity-40 text-emerald-200 text-xs font-semibold flex flex-col items-start justify-center"
            >
              <span>Bounce / Lompat</span>
              <span className="text-[10px] opacity-75">Squash &amp; pantul</span>
            </button>
            <button
              type="button"
              disabled={!activeObject}
              onClick={() => onApplyPreset('float')}
              className="min-h-[48px] px-3 py-2 rounded-xl bg-cyan-500/20 hover:bg-cyan-500/30 border border-cyan-400/40 disabled:opacity-40 text-cyan-200 text-xs font-semibold flex flex-col items-start justify-center"
            >
              <span>Melayang</span>
              <span className="text-[10px] opacity-75">Hover halus + tilt</span>
            </button>
            <button
              type="button"
              disabled={!activeObject}
              onClick={() => onApplyPreset('materialPulse')}
              className="min-h-[48px] px-3 py-2 rounded-xl bg-purple-500/20 hover:bg-purple-500/30 border border-purple-400/40 disabled:opacity-40 text-purple-200 text-xs font-semibold flex flex-col items-start justify-center"
            >
              <span>Pulse Material</span>
              <span className="text-[10px] opacity-75">Warna, rough &amp; metal</span>
            </button>
            <button
              type="button"
              onClick={() => onApplyPreset('cameraOrbit')}
              className="min-h-[48px] px-3 py-2 rounded-xl bg-rose-500/20 hover:bg-rose-500/30 border border-rose-400/40 text-rose-200 text-xs font-semibold flex flex-col items-start justify-center"
            >
              <span>Orbit Kamera 360°</span>
              <span className="text-[10px] opacity-75">Putaran sinematik</span>
            </button>
          </div>

          {animation.tracks.length > 0 && (
            <button
              type="button"
              onClick={onClearAllTracks}
              className="w-full min-h-[38px] rounded-xl bg-red-500/15 hover:bg-red-500/25 border border-red-500/30 text-red-300 text-xs font-semibold flex items-center justify-center gap-1.5"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>Hapus Semua Track Timeline</span>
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
              const current = nearestKfOnSelected?.easing ?? animation.defaultEasing;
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
                  <span className="text-[11px] font-semibold">{ease.label}</span>
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
};
