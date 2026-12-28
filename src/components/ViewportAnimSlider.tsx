import React, { useMemo, useRef } from 'react';
import { Pause, Play, Square } from 'lucide-react';
import { ArmatureData, ObjectAnimationClip } from '../engine/types';

interface ViewportAnimSliderProps {
  clip: ObjectAnimationClip | undefined;
  armatures: ArmatureData[];
  fallbackDuration: number;
  playing: boolean;
  time: number;
  autoKey: boolean;
  onTogglePlay: () => void;
  onStop: () => void;
  onToggleAutoKey: () => void;
  onScrub: (time: number) => void;
}

/**
 * Ultra-thin mobile-first viewport animation scrubber placed right above the bottom tool dock.
 * Strictly displays the active Object Animation clip (never multi-object Actions).
 */
export const ViewportAnimSlider: React.FC<ViewportAnimSliderProps> = ({
  clip,
  armatures,
  fallbackDuration,
  playing,
  time,
  autoKey,
  onTogglePlay,
  onStop,
  onToggleAutoKey,
  onScrub,
}) => {
  const trackRef = useRef<HTMLDivElement>(null);
  const draggingRef = useRef(false);

  const duration = Math.max(0.1, clip?.duration ?? fallbackDuration ?? 2);
  const clampedTime = Math.max(0, Math.min(duration, time));
  const progressPct = (clampedTime / duration) * 100;

  // Collect all unique keyframe timestamps strictly from the selected Animation clip
  // (including referenced skeletal clip keyframes if the clip drives an armature track).
  const keyTimes = useMemo(() => {
    if (!clip) return [];
    const bucket = new Set<number>();
    const addTime = (raw: number) => {
      if (!Number.isFinite(raw)) return;
      const t = Math.max(0, Math.min(duration, raw));
      bucket.add(Math.round(t * 100) / 100);
    };
    for (const tr of clip.tracks) {
      for (const kf of tr.keyframes) {
        addTime(kf.time);
      }
      if (tr.kind === 'armature' && tr.clipId) {
        const arm = armatures.find((a) => a.id === tr.targetId);
        const skelClip = arm?.animations.find((c) => c.id === tr.clipId);
        if (skelClip) {
          const speed = Math.max(0.1, tr.speed ?? 1);
          for (const kf of skelClip.keyframes) {
            addTime(kf.time / speed);
          }
        }
      }
    }
    return Array.from(bucket).sort((a, b) => a - b);
  }, [clip, armatures, duration]);

  const scrubFromClientX = (clientX: number) => {
    const el = trackRef.current;
    if (!el || !clip) return;
    const rect = el.getBoundingClientRect();
    const frac = Math.max(0, Math.min(1, (clientX - rect.left) / Math.max(1, rect.width)));
    onScrub(frac * duration);
  };

  const hasClip = Boolean(clip);

  return (
    <div
      role="region"
      aria-label="Slider Animasi Viewport"
      className="absolute bottom-0 inset-x-0 z-20 h-9 px-2 bg-[#12151c]/95 border-t border-white/10 flex items-center gap-1.5 select-none"
    >
      {/* Play / Pause, Stop & Auto-Key */}
      <div className="flex items-center gap-1 shrink-0">
        <button
          type="button"
          disabled={!hasClip}
          onClick={onTogglePlay}
          aria-label={playing ? 'Pause animasi' : 'Play animasi'}
          title={playing ? 'Pause' : 'Play'}
          className={`w-7 h-6 rounded-md flex items-center justify-center transition-colors disabled:opacity-35 ${
            playing
              ? 'bg-amber-500 text-slate-950 hover:bg-amber-400'
              : 'bg-emerald-500/90 text-slate-950 hover:bg-emerald-400'
          }`}
        >
          {playing ? (
            <Pause className="w-3 h-3 fill-current" />
          ) : (
            <Play className="w-3 h-3 fill-current ml-0.5" />
          )}
        </button>
        <button
          type="button"
          disabled={!hasClip}
          onClick={onStop}
          aria-label="Stop animasi"
          title="Stop & Reset ke 0.00s"
          className="w-6 h-6 rounded-md bg-white/10 hover:bg-white/20 disabled:opacity-35 text-slate-200 flex items-center justify-center transition-colors"
        >
          <Square className="w-2.5 h-2.5 fill-current" />
        </button>
        <button
          type="button"
          onClick={onToggleAutoKey}
          aria-label={autoKey ? 'Matikan Auto-Key' : 'Aktifkan Auto-Key'}
          aria-pressed={autoKey}
          title={
            autoKey
              ? 'Auto-Key ON: geser/rotasi/scale otomatis membuat track & keyframe'
              : 'Auto-Key OFF: tidak merekam animasi otomatis'
          }
          className={`h-6 px-1.5 rounded-md border text-[9.5px] font-semibold flex items-center gap-1 transition-colors ${
            autoKey
              ? 'bg-rose-500/25 border-rose-400 text-rose-200 shadow-[0_0_8px_rgba(244,63,94,0.35)]'
              : 'bg-white/5 border-white/15 text-slate-400 hover:bg-white/10 hover:text-slate-200'
          }`}
        >
          <span
            className={`w-1.5 h-1.5 rounded-full ${
              autoKey ? 'bg-rose-400 animate-pulse' : 'bg-slate-500'
            }`}
          />
          <span className="hidden xs:inline sm:inline">Auto</span>
        </button>
      </div>

      {/* Selected Animation Name */}
      <span
        title={
          clip
            ? clip.name
            : autoKey
            ? 'Auto-Key siap · transform objek akan membuat animasi baru'
            : 'Belum ada animasi terpilih'
        }
        className={`shrink-0 max-w-[68px] sm:max-w-[126px] truncate text-[10px] font-semibold ${
          clip ? 'text-sky-200' : autoKey ? 'text-rose-300/90' : 'text-slate-500 italic'
        }`}
      >
        {clip ? clip.name : autoKey ? 'Auto Siap' : 'No Anim'}
      </span>

      {/* Ultra-thin Scrubber with All Keyframe Diamonds */}
      <div
        ref={trackRef}
        role="slider"
        tabIndex={hasClip ? 0 : -1}
        aria-label="Posisi waktu animasi"
        aria-valuemin={0}
        aria-valuemax={Number(duration.toFixed(2))}
        aria-valuenow={Number(clampedTime.toFixed(2))}
        onPointerDown={(e) => {
          if (!hasClip) return;
          draggingRef.current = true;
          e.currentTarget.setPointerCapture(e.pointerId);
          scrubFromClientX(e.clientX);
        }}
        onPointerMove={(e) => {
          if (!draggingRef.current || !hasClip) return;
          scrubFromClientX(e.clientX);
        }}
        onPointerUp={(e) => {
          draggingRef.current = false;
          if (e.currentTarget.hasPointerCapture(e.pointerId)) {
            e.currentTarget.releasePointerCapture(e.pointerId);
          }
        }}
        onPointerCancel={() => {
          draggingRef.current = false;
        }}
        onKeyDown={(e) => {
          if (!hasClip) return;
          const step = duration / 40;
          if (e.key === 'ArrowRight') {
            e.preventDefault();
            onScrub(Math.min(duration, clampedTime + step));
          } else if (e.key === 'ArrowLeft') {
            e.preventDefault();
            onScrub(Math.max(0, clampedTime - step));
          }
        }}
        className={`relative flex-1 min-w-[70px] h-7 flex items-center touch-none ${
          hasClip ? 'cursor-pointer' : 'opacity-40 pointer-events-none'
        }`}
      >
        {/* Rail */}
        <div className="w-full h-1 rounded-full bg-white/15 relative overflow-visible">
          {/* Progress */}
          <div
            className="absolute inset-y-0 left-0 rounded-full bg-sky-400/90"
            style={{ width: `${progressPct}%` }}
          />
          {/* All Keyframe Diamonds */}
          {keyTimes.map((kt) => {
            const pct = (kt / duration) * 100;
            const atHead = Math.abs(kt - clampedTime) <= Math.max(0.02, duration * 0.015);
            return (
              <span
                key={kt}
                title={`Key ${kt.toFixed(2)}s`}
                style={{ left: `${pct}%` }}
                className={`absolute top-1/2 -translate-x-1/2 -translate-y-1/2 w-[7px] h-[7px] rotate-45 border pointer-events-none transition-colors ${
                  atHead
                    ? 'bg-white border-sky-400 scale-110'
                    : 'bg-amber-400 border-[#12151c]'
                }`}
              />
            );
          })}
          {/* Playhead Handle */}
          <div
            style={{ left: `${progressPct}%` }}
            className="absolute top-1/2 -translate-x-1/2 -translate-y-1/2 w-2.5 h-2.5 rounded-full bg-sky-300 border-[1.5px] border-[#12151c] shadow pointer-events-none"
          />
        </div>
      </div>

      {/* Time Readout */}
      <span className="shrink-0 font-mono text-[9.5px] sm:text-[10px] text-slate-300 tabular-nums whitespace-nowrap">
        {clampedTime.toFixed(2)}
        <span className="hidden sm:inline">s</span>
        <span className="text-slate-500">/</span>
        {duration.toFixed(1)}s
      </span>
    </div>
  );
};
