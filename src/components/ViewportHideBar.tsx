import React, { useState } from 'react';
import {
  Box,
  ChevronDown,
  ChevronUp,
  Crosshair,
  EyeOff,
  FlipHorizontal2,
  RotateCcw,
  Square,
  X,
} from 'lucide-react';
import {
  DEFAULT_HIDE_VOLUME_CONFIG,
  HideVolumeConfig,
} from '../engine/hideVolume';
import { Vec3 } from '../engine/types';

interface ViewportHideBarProps {
  config: HideVolumeConfig;
  onChange: (patch: Partial<HideVolumeConfig>) => void;
  onCenterOnActive?: () => void;
}

const AXIS_LABELS = ['X', 'Y', 'Z'] as const;
const AXIS_COLORS = ['text-rose-300', 'text-emerald-300', 'text-sky-300'] as const;

export const ViewportHideBar: React.FC<ViewportHideBarProps> = ({
  config,
  onChange,
  onCenterOnActive,
}) => {
  const [expanded, setExpanded] = useState(true);

  if (config.mode === 'off') return null;

  const updateVec = (
    field: 'position' | 'rotation' | 'scale',
    idx: 0 | 1 | 2,
    raw: number
  ) => {
    if (!Number.isFinite(raw)) return;
    const next: Vec3 = [config[field][0], config[field][1], config[field][2]];
    next[idx] = field === 'scale' ? Math.max(0.05, raw) : raw;
    onChange({ [field]: next });
  };

  return (
    <div
      data-hide-ui="true"
      onPointerDown={(e) => e.stopPropagation()}
      onPointerUp={(e) => e.stopPropagation()}
      onClick={(e) => e.stopPropagation()}
      className="pointer-events-auto absolute top-[46px] sm:top-3 left-1/2 -translate-x-1/2 z-[99980] w-[calc(100%-16px)] max-w-[420px] rounded-xl border border-cyan-400/40 bg-[#0f141d]/[0.96] shadow-[0_12px_30px_rgba(0,0,0,0.62)] overflow-hidden"
    >
      {/* Compact Header Row */}
      <div className="flex items-center gap-1 px-2 py-1.5 overflow-x-auto no-scrollbar">
        <div className="flex items-center gap-1 shrink-0 pr-1 text-[11px] font-semibold text-cyan-200">
          <EyeOff className="w-3.5 h-3.5" />
          <span className="whitespace-nowrap">Hide</span>
        </div>

        <button
          type="button"
          onClick={() => onChange({ mode: 'plane' })}
          className={`h-7 px-2 rounded-lg border text-[10px] font-semibold flex items-center gap-1 shrink-0 ${
            config.mode === 'plane'
              ? 'bg-cyan-500 text-slate-950 border-cyan-300'
              : 'bg-white/5 text-slate-300 border-white/10'
          }`}
        >
          <Square className="w-3 h-3" />
          <span>Plane</span>
        </button>

        <button
          type="button"
          onClick={() => onChange({ mode: 'box' })}
          className={`h-7 px-2 rounded-lg border text-[10px] font-semibold flex items-center gap-1 shrink-0 ${
            config.mode === 'box'
              ? 'bg-cyan-500 text-slate-950 border-cyan-300'
              : 'bg-white/5 text-slate-300 border-white/10'
          }`}
        >
          <Box className="w-3 h-3" />
          <span>Box</span>
        </button>

        <button
          type="button"
          onClick={() => onChange({ invert: !config.invert })}
          title={config.mode === 'box' ? 'Balik: sembunyikan dalam / luar box' : 'Balik sisi potongan'}
          className={`h-7 px-2 rounded-lg border text-[10px] font-semibold flex items-center gap-1 shrink-0 ${
            config.invert
              ? 'bg-amber-500/25 border-amber-400/70 text-amber-100'
              : 'bg-white/5 border-white/10 text-slate-300'
          }`}
        >
          <FlipHorizontal2 className="w-3 h-3" />
          <span>{config.mode === 'box' ? (config.invert ? 'Dalam' : 'Luar') : 'Balik'}</span>
        </button>

        {onCenterOnActive && (
          <button
            type="button"
            onClick={onCenterOnActive}
            title="Pusatkan ke objek aktif"
            aria-label="Pusatkan ke objek aktif"
            className="h-7 w-7 rounded-lg border border-white/10 bg-white/5 text-slate-200 flex items-center justify-center shrink-0"
          >
            <Crosshair className="w-3.5 h-3.5" />
          </button>
        )}

        <button
          type="button"
          onClick={() =>
            onChange({
              position: [...DEFAULT_HIDE_VOLUME_CONFIG.position] as Vec3,
              rotation: [...DEFAULT_HIDE_VOLUME_CONFIG.rotation] as Vec3,
              scale: [...DEFAULT_HIDE_VOLUME_CONFIG.scale] as Vec3,
              invert: false,
            })
          }
          title="Reset posisi, rotasi & scale"
          aria-label="Reset hide volume"
          className="h-7 w-7 rounded-lg border border-white/10 bg-white/5 text-slate-300 flex items-center justify-center shrink-0"
        >
          <RotateCcw className="w-3 h-3" />
        </button>

        <div className="flex-1 min-w-[2px]" />

        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          aria-label={expanded ? 'Ciutkan kontrol Hide' : 'Buka kontrol Hide'}
          className="h-7 w-7 rounded-lg border border-white/10 bg-white/5 text-slate-300 flex items-center justify-center shrink-0"
        >
          {expanded ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
        </button>

        <button
          type="button"
          onClick={() => onChange({ mode: 'off' })}
          title="Matikan Hide Tool"
          aria-label="Matikan Hide Tool"
          className="h-7 w-7 rounded-lg border border-red-400/30 bg-red-500/15 text-red-200 flex items-center justify-center shrink-0"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* Expandable Transform Controls */}
      {expanded && (
        <div className="border-t border-white/10 px-2.5 py-2 space-y-2 text-[10px]">
          {/* Position */}
          <div className="space-y-1">
            <div className="text-slate-400 font-semibold uppercase tracking-wide">Posisi</div>
            <div className="grid grid-cols-3 gap-1.5">
              {AXIS_LABELS.map((axis, i) => (
                <label key={axis} className="space-y-0.5 min-w-0">
                  <div className="flex items-center justify-between">
                    <span className={`font-bold ${AXIS_COLORS[i]}`}>{axis}</span>
                    <span className="font-mono text-slate-200">{config.position[i].toFixed(2)}</span>
                  </div>
                  <input
                    type="range"
                    min={-5}
                    max={5}
                    step={0.05}
                    value={config.position[i]}
                    onChange={(e) => updateVec('position', i as 0 | 1 | 2, Number(e.target.value))}
                    className="touch-slider w-full"
                  />
                </label>
              ))}
            </div>
          </div>

          {/* Rotation */}
          <div className="space-y-1">
            <div className="text-slate-400 font-semibold uppercase tracking-wide">Rotasi (°)</div>
            <div className="grid grid-cols-3 gap-1.5">
              {AXIS_LABELS.map((axis, i) => (
                <label key={axis} className="space-y-0.5 min-w-0">
                  <div className="flex items-center justify-between">
                    <span className={`font-bold ${AXIS_COLORS[i]}`}>{axis}°</span>
                    <span className="font-mono text-slate-200">{Math.round(config.rotation[i])}°</span>
                  </div>
                  <input
                    type="range"
                    min={-180}
                    max={180}
                    step={1}
                    value={config.rotation[i]}
                    onChange={(e) => updateVec('rotation', i as 0 | 1 | 2, Number(e.target.value))}
                    className="touch-slider w-full"
                  />
                </label>
              ))}
            </div>
          </div>

          {/* Scale (Box only) */}
          {config.mode === 'box' && (
            <div className="space-y-1">
              <div className="text-slate-400 font-semibold uppercase tracking-wide">Scale Box</div>
              <div className="grid grid-cols-3 gap-1.5">
                {AXIS_LABELS.map((axis, i) => (
                  <label key={axis} className="space-y-0.5 min-w-0">
                    <div className="flex items-center justify-between">
                      <span className={`font-bold ${AXIS_COLORS[i]}`}>{axis}</span>
                      <span className="font-mono text-slate-200">{config.scale[i].toFixed(2)}</span>
                    </div>
                    <input
                      type="range"
                      min={0.1}
                      max={4}
                      step={0.05}
                      value={config.scale[i]}
                      onChange={(e) => updateVec('scale', i as 0 | 1 | 2, Number(e.target.value))}
                      className="touch-slider w-full"
                    />
                  </label>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
