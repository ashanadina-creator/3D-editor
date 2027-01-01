import React from 'react';
import {
  Box,
  Check,
  Magnet,
  Move,
  PenTool,
  Repeat,
  Spline,
  X,
} from 'lucide-react';
import { CurveProfileType } from '../engine/types';

export interface CurveToolSettings {
  surfaceSnap: boolean;
  surfaceOffset: number;
  geometryEnabled: boolean;
  profile: CurveProfileType;
  depth: number;
  extrude?: number;
  resolution?: number;
  cyclic: boolean;
}

interface ViewportCurveBarProps {
  mode: 'draw' | 'edit';
  settings: CurveToolSettings;
  pointCount?: number;
  onUpdateSettings: (patch: Partial<CurveToolSettings>) => void;
  onToggleMode?: (mode: 'draw' | 'edit') => void;
  onDone: () => void;
  onCancel?: () => void;
}

const PROFILES: Array<{ id: CurveProfileType; label: string }> = [
  { id: 'round', label: 'Round' },
  { id: 'plane', label: 'Plane' },
  { id: 'ribbon', label: 'Ribbon' },
  { id: 'flat', label: 'Flat' },
  { id: 'square', label: 'Box' },
];

export const ViewportCurveBar: React.FC<ViewportCurveBarProps> = ({
  mode,
  settings,
  pointCount,
  onUpdateSettings,
  onToggleMode,
  onDone,
  onCancel,
}) => {
  return (
    <div
      data-curve-ui="true"
      onPointerDown={(e) => e.stopPropagation()}
      onPointerUp={(e) => e.stopPropagation()}
      onClick={(e) => e.stopPropagation()}
      className="pointer-events-auto absolute top-[46px] sm:top-3 left-1/2 -translate-x-1/2 z-[99980] w-[calc(100%-16px)] max-w-[580px] flex flex-col gap-1.5"
    >
      {/* Primary compact control row */}
      <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar rounded-xl border border-sky-400/35 bg-[#0f141d]/[0.96] px-2 py-1.5 shadow-[0_10px_30px_rgba(0,0,0,0.6)]">
        <div className="flex items-center gap-1.5 shrink-0 pr-1">
          <Spline className="w-3.5 h-3.5 text-sky-300" />
          <span className="text-[11px] font-semibold text-sky-100 whitespace-nowrap">
            {mode === 'draw' ? 'Gambar Curve' : 'Edit Titik'}
          </span>
          {typeof pointCount === 'number' && pointCount > 0 && (
            <span className="px-1 py-0.5 rounded bg-white/10 text-[9px] font-mono text-slate-300">
              {pointCount}
            </span>
          )}
        </div>

        <div className="h-5 w-px bg-white/15 shrink-0" />

        {onToggleMode && (
          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={() => onToggleMode('draw')}
              title="Gambar bebas di permukaan / ruang 3D"
              className={`h-7 px-2 rounded-lg border text-[10px] font-semibold flex items-center gap-1 transition-colors ${
                mode === 'draw'
                  ? 'bg-sky-500 text-slate-950 border-sky-300'
                  : 'bg-white/5 text-slate-300 border-white/10 hover:bg-white/10'
              }`}
            >
              <PenTool className="w-3 h-3" />
              <span>Draw</span>
            </button>
            <button
              type="button"
              onClick={() => onToggleMode('edit')}
              title="Geser titik kontrol curve"
              className={`h-7 px-2 rounded-lg border text-[10px] font-semibold flex items-center gap-1 transition-colors ${
                mode === 'edit'
                  ? 'bg-amber-400 text-slate-950 border-amber-200'
                  : 'bg-white/5 text-slate-300 border-white/10 hover:bg-white/10'
              }`}
            >
              <Move className="w-3 h-3" />
              <span>Edit</span>
            </button>
          </div>
        )}

        <button
          type="button"
          onClick={() => onUpdateSettings({ surfaceSnap: !settings.surfaceSnap })}
          title="Snap ke permukaan mesh 3D"
          aria-pressed={settings.surfaceSnap}
          className={`h-7 shrink-0 px-2 rounded-lg border text-[10px] font-semibold flex items-center gap-1 transition-colors ${
            settings.surfaceSnap
              ? 'bg-emerald-500/20 text-emerald-200 border-emerald-400/55'
              : 'bg-white/5 text-slate-300 border-white/10 hover:bg-white/10'
          }`}
        >
          <Magnet className="w-3 h-3" />
          <span>Surface</span>
        </button>

        <button
          type="button"
          onClick={() => onUpdateSettings({ geometryEnabled: !settings.geometryEnabled })}
          title="Aktifkan / nonaktifkan geometri 3D pada curve"
          aria-pressed={settings.geometryEnabled}
          className={`h-7 shrink-0 px-2 rounded-lg border text-[10px] font-semibold flex items-center gap-1 transition-colors ${
            settings.geometryEnabled
              ? 'bg-sky-500/25 text-sky-100 border-sky-400/70'
              : 'bg-white/5 text-slate-300 border-white/10 hover:bg-white/10'
          }`}
        >
          <Box className="w-3 h-3" />
          <span>Geo {settings.geometryEnabled ? 'ON' : 'OFF'}</span>
        </button>

        <button
          type="button"
          onClick={() => onUpdateSettings({ cyclic: !settings.cyclic })}
          title="Tutup curve menjadi loop"
          aria-pressed={settings.cyclic}
          className={`h-7 shrink-0 px-2 rounded-lg border text-[10px] font-semibold flex items-center gap-1 transition-colors ${
            settings.cyclic
              ? 'bg-violet-500/25 text-violet-100 border-violet-400/55'
              : 'bg-white/5 text-slate-300 border-white/10 hover:bg-white/10'
          }`}
        >
          <Repeat className="w-3 h-3" />
          <span>Loop</span>
        </button>

        <div className="flex-1 min-w-[4px]" />

        {onCancel && (
          <button
            type="button"
            onClick={onCancel}
            title="Batal"
            aria-label="Batal"
            className="h-7 w-7 shrink-0 rounded-lg border border-white/10 bg-white/5 text-slate-300 hover:bg-red-500/20 hover:text-red-200 flex items-center justify-center"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        )}
        <button
          type="button"
          onClick={onDone}
          title="Selesai"
          className="h-7 shrink-0 px-2.5 rounded-lg bg-sky-500 hover:bg-sky-400 text-slate-950 text-[10px] font-bold flex items-center gap-1"
        >
          <Check className="w-3.5 h-3.5" />
          <span>Selesai</span>
        </button>
      </div>

      {/* Compact geometry quick bar: visible when Geometry is enabled */}
      {settings.geometryEnabled && (
        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar rounded-xl border border-white/10 bg-[#0f141d]/[0.94] px-2 py-1 shadow-lg">
          <div className="flex items-center gap-1 shrink-0">
            {PROFILES.map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => onUpdateSettings({ profile: p.id })}
                className={`h-6 px-2 rounded-md border text-[10px] font-semibold transition-colors ${
                  settings.profile === p.id
                    ? 'bg-sky-500/25 border-sky-400/70 text-sky-100'
                    : 'bg-white/5 border-white/10 text-slate-400 hover:text-slate-200'
                }`}
              >
                {p.label}
              </button>
            ))}
          </div>
          <div className="h-4 w-px bg-white/15 shrink-0" />
          <label className={`flex items-center gap-1.5 flex-1 min-w-[105px] text-[10px] font-semibold ${settings.profile === 'plane' ? 'text-slate-500 opacity-50' : 'text-slate-300'}`}>
            <span className="text-slate-400 shrink-0">Tebal</span>
            <input
              type="range"
              min={0.01}
              max={0.35}
              step={0.005}
              disabled={settings.profile === 'plane'}
              value={settings.profile === 'plane' ? 0 : settings.depth}
              onChange={(e) => onUpdateSettings({ depth: Number(e.target.value) })}
              aria-label="Ketebalan curve"
              className="touch-slider flex-1 min-w-[46px] disabled:cursor-not-allowed"
            />
            <span className="w-8 text-right font-mono text-[10px] text-sky-200 shrink-0">
              {settings.profile === 'plane' ? '0.00' : settings.depth.toFixed(2)}
            </span>
          </label>
          {settings.profile === 'plane' && (
            <label className="flex items-center gap-1.5 flex-1 min-w-[105px] text-[10px] font-semibold text-slate-300">
              <span className="text-slate-400 shrink-0">Lebar</span>
              <input
                type="range"
                min={0.02}
                max={0.6}
                step={0.01}
                value={settings.extrude ?? 0.12}
                onChange={(e) => onUpdateSettings({ extrude: Number(e.target.value) })}
                aria-label="Lebar plane curve"
                className="touch-slider flex-1 min-w-[46px]"
              />
              <span className="w-8 text-right font-mono text-[10px] text-sky-200 shrink-0">
                {(settings.extrude ?? 0.12).toFixed(2)}
              </span>
            </label>
          )}
          <div className="h-4 w-px bg-white/15 shrink-0" />
          <label className="flex items-center gap-1.5 flex-1 min-w-[108px] text-[10px] font-semibold text-slate-300">
            <span className="text-slate-400 shrink-0">Res</span>
            <input
              type="range"
              min={2}
              max={32}
              step={1}
              value={settings.resolution ?? 10}
              onChange={(e) => onUpdateSettings({ resolution: Math.round(Number(e.target.value)) })}
              aria-label="Resolusi curve"
              className="touch-slider flex-1 min-w-[46px]"
            />
            <span className="w-5 text-right font-mono text-[10px] text-sky-200 shrink-0">
              {settings.resolution ?? 10}
            </span>
          </label>
        </div>
      )}
    </div>
  );
};
