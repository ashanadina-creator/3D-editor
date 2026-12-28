import React, { useEffect, useRef, useState } from 'react';
import {
  ChevronDown,
  Crosshair,
  Grid3x3,
  Magnet,
  Merge,
  Minus,
  Square,
  Triangle,
} from 'lucide-react';
import { AutoMergeSettings, SnapSettings, SnapTargetMode } from '../engine/types';

interface ViewportSnapBarProps {
  snapSettings: SnapSettings;
  onChangeSnap: (patch: Partial<SnapSettings>) => void;
  autoMergeSettings: AutoMergeSettings;
  onChangeAutoMerge: (patch: Partial<AutoMergeSettings>) => void;
  onManualMergeByDistance: () => void;
  isEditMode: boolean;
  hasActiveMesh: boolean;
}

const TARGET_OPTIONS: {
  id: SnapTargetMode;
  label: string;
  shortLabel: string;
  icon: React.FC<{ className?: string }>;
}[] = [
  { id: 'increment', label: 'Increment / Grid', shortLabel: 'Grid', icon: Grid3x3 },
  { id: 'vertex', label: 'Vertex', shortLabel: 'Vert', icon: Crosshair },
  { id: 'edge', label: 'Edge', shortLabel: 'Edge', icon: Minus },
  { id: 'edgeMid', label: 'Edge Midpoint', shortLabel: 'Mid', icon: Square },
  { id: 'face', label: 'Face Surface', shortLabel: 'Face', icon: Triangle },
];

const INCREMENT_PRESETS = [0.1, 0.25, 0.5, 1];
const ROTATE_PRESETS = [5, 15, 30, 45, 90];
const SCALE_PRESETS = [0.05, 0.1, 0.25, 0.5];
const MERGE_PRESETS = [0.005, 0.02, 0.05, 0.1, 0.25];

const SnapSettingsContent: React.FC<{
  snapSettings: SnapSettings;
  onChangeSnap: (patch: Partial<SnapSettings>) => void;
}> = ({ snapSettings, onChangeSnap }) => (
  <>
    <div className="flex items-center justify-between mb-2">
      <span className="text-[11px] font-bold uppercase tracking-wider text-slate-300">
        Snap System
      </span>
      <button
        type="button"
        onClick={() => onChangeSnap({ enabled: !snapSettings.enabled })}
        className={`px-2 py-0.5 rounded text-[10px] font-bold transition-colors ${
          snapSettings.enabled
            ? 'bg-amber-500 text-slate-950'
            : 'bg-white/10 text-slate-300 hover:bg-white/20'
        }`}
      >
        {snapSettings.enabled ? 'ON' : 'OFF'}
      </button>
    </div>

    <div className="mb-2.5">
      <div className="text-[10px] font-semibold text-slate-400 mb-1.5">Snap Target</div>
      <div className="grid grid-cols-5 gap-1">
        {TARGET_OPTIONS.map((opt) => {
          const Icon = opt.icon;
          const active = snapSettings.target === opt.id;
          return (
            <button
              key={opt.id}
              type="button"
              onClick={() => onChangeSnap({ target: opt.id, enabled: true })}
              title={opt.label}
              className={`flex flex-col items-center justify-center gap-0.5 py-1.5 rounded-lg text-[9.5px] font-semibold border transition-colors ${
                active
                  ? 'bg-amber-500/20 border-amber-400 text-amber-200'
                  : 'bg-white/5 border-white/5 text-slate-300 hover:bg-white/10'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              <span>{opt.shortLabel}</span>
            </button>
          );
        })}
      </div>
    </div>

    {snapSettings.target === 'increment' ? (
      <div className="space-y-2 mb-2.5 pb-2.5 border-b border-white/10">
        <div className="flex items-center justify-between text-[10px]">
          <span className="text-slate-400 font-semibold">Grid / Step Size</span>
          <span className="font-mono text-amber-300">
            {snapSettings.incrementStep.toFixed(2)}
          </span>
        </div>
        <input
          type="range"
          min={0.05}
          max={2}
          step={0.05}
          value={snapSettings.incrementStep}
          onChange={(e) => onChangeSnap({ incrementStep: Number(e.target.value) })}
          className="w-full accent-amber-500 h-1.5"
        />
        <div className="flex gap-1">
          {INCREMENT_PRESETS.map((v) => (
            <button
              key={v}
              type="button"
              onClick={() => onChangeSnap({ incrementStep: v })}
              className={`flex-1 py-0.5 rounded text-[10px] font-mono transition-colors ${
                Math.abs(snapSettings.incrementStep - v) < 1e-4
                  ? 'bg-amber-500 text-slate-950 font-bold'
                  : 'bg-white/10 text-slate-300 hover:bg-white/20'
              }`}
            >
              {v}
            </button>
          ))}
        </div>
        <label className="flex items-center gap-2 text-[11px] text-slate-200 cursor-pointer pt-0.5">
          <input
            type="checkbox"
            checked={snapSettings.absoluteGridSnap}
            onChange={(e) => onChangeSnap({ absoluteGridSnap: e.target.checked })}
            className="accent-amber-500 rounded"
          />
          Absolute Grid Snap
        </label>
      </div>
    ) : (
      <div className="space-y-2 mb-2.5 pb-2.5 border-b border-white/10">
        <div className="flex items-center justify-between text-[10px]">
          <span className="text-slate-400 font-semibold">Radius Deteksi</span>
          <span className="font-mono text-amber-300">{snapSettings.radiusPx}px</span>
        </div>
        <input
          type="range"
          min={24}
          max={120}
          step={4}
          value={snapSettings.radiusPx}
          onChange={(e) => onChangeSnap({ radiusPx: Number(e.target.value) })}
          className="w-full accent-amber-500 h-1.5"
        />
        <label className="flex items-center gap-2 text-[11px] text-slate-200 cursor-pointer">
          <input
            type="checkbox"
            checked={snapSettings.includeSelf}
            onChange={(e) => onChangeSnap({ includeSelf: e.target.checked })}
            className="accent-amber-500 rounded"
          />
          Snap ke geometri objek aktif (Edit)
        </label>
      </div>
    )}

    <div className="space-y-2">
      <div className="text-[10px] font-semibold text-slate-400">Affect</div>
      <div className="grid grid-cols-3 gap-1">
        {(
          [
            { key: 'affectMove', label: 'Move' },
            { key: 'affectRotate', label: 'Rotate' },
            { key: 'affectScale', label: 'Scale' },
          ] as const
        ).map((item) => {
          const active = snapSettings[item.key];
          return (
            <button
              key={item.key}
              type="button"
              onClick={() => onChangeSnap({ [item.key]: !active })}
              className={`py-1 rounded-md text-[10.5px] font-semibold border transition-colors ${
                active
                  ? 'bg-sky-500/20 border-sky-400 text-sky-200'
                  : 'bg-white/5 border-white/5 text-slate-400 hover:bg-white/10'
              }`}
            >
              {item.label}
            </button>
          );
        })}
      </div>

      {snapSettings.affectRotate && (
        <div>
          <div className="flex items-center justify-between text-[10px] mb-1">
            <span className="text-slate-400">Rotate Step</span>
            <span className="font-mono text-sky-300">{snapSettings.rotateStepDeg}°</span>
          </div>
          <div className="flex gap-1">
            {ROTATE_PRESETS.map((deg) => (
              <button
                key={deg}
                type="button"
                onClick={() => onChangeSnap({ rotateStepDeg: deg })}
                className={`flex-1 py-0.5 rounded text-[10px] font-mono transition-colors ${
                  snapSettings.rotateStepDeg === deg
                    ? 'bg-sky-500 text-slate-950 font-bold'
                    : 'bg-white/10 text-slate-300 hover:bg-white/20'
                }`}
              >
                {deg}°
              </button>
            ))}
          </div>
        </div>
      )}

      {snapSettings.affectScale && (
        <div>
          <div className="flex items-center justify-between text-[10px] mb-1">
            <span className="text-slate-400">Scale Step</span>
            <span className="font-mono text-sky-300">{snapSettings.scaleStep}</span>
          </div>
          <div className="flex gap-1">
            {SCALE_PRESETS.map((st) => (
              <button
                key={st}
                type="button"
                onClick={() => onChangeSnap({ scaleStep: st })}
                className={`flex-1 py-0.5 rounded text-[10px] font-mono transition-colors ${
                  Math.abs(snapSettings.scaleStep - st) < 1e-4
                    ? 'bg-sky-500 text-slate-950 font-bold'
                    : 'bg-white/10 text-slate-300 hover:bg-white/20'
                }`}
              >
                {st}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  </>
);

const AutoMergeSettingsContent: React.FC<{
  autoMergeSettings: AutoMergeSettings;
  onChangeAutoMerge: (patch: Partial<AutoMergeSettings>) => void;
  onManualMergeByDistance: () => void;
  isEditMode: boolean;
  hasActiveMesh: boolean;
  onAfterManualMerge: () => void;
}> = ({
  autoMergeSettings,
  onChangeAutoMerge,
  onManualMergeByDistance,
  isEditMode,
  hasActiveMesh,
  onAfterManualMerge,
}) => (
  <>
    <div className="flex items-center justify-between mb-2">
      <span className="text-[11px] font-bold uppercase tracking-wider text-slate-300">
        Auto Merge Vertices
      </span>
      <button
        type="button"
        onClick={() => onChangeAutoMerge({ enabled: !autoMergeSettings.enabled })}
        className={`px-2 py-0.5 rounded text-[10px] font-bold transition-colors ${
          autoMergeSettings.enabled
            ? 'bg-emerald-500 text-slate-950'
            : 'bg-white/10 text-slate-300 hover:bg-white/20'
        }`}
      >
        {autoMergeSettings.enabled ? 'ON' : 'OFF'}
      </button>
    </div>

    <div className="space-y-2 mb-3">
      <div className="flex items-center justify-between text-[10px]">
        <span className="text-slate-400 font-semibold">Threshold Jarak</span>
        <span className="font-mono text-emerald-300">
          {autoMergeSettings.threshold.toFixed(3)}
        </span>
      </div>
      <input
        type="range"
        min={0.005}
        max={0.5}
        step={0.005}
        value={autoMergeSettings.threshold}
        onChange={(e) => onChangeAutoMerge({ threshold: Number(e.target.value) })}
        className="w-full accent-emerald-500 h-1.5"
      />
      <div className="flex gap-1">
        {MERGE_PRESETS.map((v) => (
          <button
            key={v}
            type="button"
            onClick={() => onChangeAutoMerge({ threshold: v })}
            className={`flex-1 py-0.5 rounded text-[9.5px] font-mono transition-colors ${
              Math.abs(autoMergeSettings.threshold - v) < 1e-4
                ? 'bg-emerald-500 text-slate-950 font-bold'
                : 'bg-white/10 text-slate-300 hover:bg-white/20'
            }`}
          >
            {v}
          </button>
        ))}
      </div>
      <label className="flex items-center gap-2 text-[11px] text-slate-200 cursor-pointer pt-0.5">
        <input
          type="checkbox"
          checked={autoMergeSettings.preferStationary}
          onChange={(e) => onChangeAutoMerge({ preferStationary: e.target.checked })}
          className="accent-emerald-500 rounded"
        />
        Utamakan posisi vertex diam
      </label>
    </div>

    <button
      type="button"
      disabled={!isEditMode || !hasActiveMesh}
      onClick={() => {
        onManualMergeByDistance();
        onAfterManualMerge();
      }}
      className={`w-full py-2 px-2.5 rounded-lg text-[11px] font-semibold flex items-center justify-center gap-1.5 transition-colors ${
        isEditMode && hasActiveMesh
          ? 'bg-emerald-500/20 border border-emerald-400/50 text-emerald-200 hover:bg-emerald-500/30'
          : 'bg-white/5 border border-white/10 text-slate-500 cursor-not-allowed'
      }`}
    >
      <Merge className="w-3.5 h-3.5" />
      Merge by Distance Sekarang
    </button>
    {!isEditMode && (
      <p className="mt-1.5 text-[10px] text-slate-400 text-center">
        Masuk Edit Mode (Vertex/Edge/Face) untuk menggabung vertex.
      </p>
    )}
  </>
);

export const ViewportSnapBar: React.FC<ViewportSnapBarProps> = ({
  snapSettings,
  onChangeSnap,
  autoMergeSettings,
  onChangeAutoMerge,
  onManualMergeByDistance,
  isEditMode,
  hasActiveMesh,
}) => {
  const [openMenu, setOpenMenu] = useState<'snap' | 'merge' | 'mobile' | null>(null);
  const [mobileTab, setMobileTab] = useState<'snap' | 'merge'>('snap');
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!openMenu) return;
    const onPointerDown = (e: PointerEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setOpenMenu(null);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpenMenu(null);
    };
    window.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [openMenu]);

  const activeTarget = TARGET_OPTIONS.find((t) => t.id === snapSettings.target) ?? TARGET_OPTIONS[0];
  const anyActive = snapSettings.enabled || autoMergeSettings.enabled;

  return (
    <div ref={rootRef}>
      {/* Mobile Dropdown Button: 40px below top bar, left side */}
      <div className="absolute top-[40px] left-2 z-20 sm:hidden select-none">
        <button
          type="button"
          onClick={() => setOpenMenu((m) => (m === 'mobile' ? null : 'mobile'))}
          aria-expanded={openMenu === 'mobile'}
          aria-label="Snap dan Auto Merge"
          className={`h-8 px-2.5 rounded-lg border shadow-lg flex items-center gap-1.5 text-[11px] font-semibold transition-colors ${
            openMenu === 'mobile'
              ? 'bg-[#232936] border-amber-400/70 text-white'
              : anyActive
              ? 'bg-[#161920]/95 border-amber-500/60 text-amber-200'
              : 'bg-[#161920]/95 border-white/15 text-slate-200'
          }`}
        >
          <Magnet
            className={`w-3.5 h-3.5 ${
              snapSettings.enabled ? 'text-amber-400' : 'text-slate-400'
            }`}
          />
          <Merge
            className={`w-3.5 h-3.5 ${
              autoMergeSettings.enabled ? 'text-emerald-400' : 'text-slate-400'
            }`}
          />
          <span>Snap</span>
          <ChevronDown
            className={`w-3.5 h-3.5 transition-transform ${
              openMenu === 'mobile' ? 'rotate-180' : ''
            }`}
          />
        </button>

        {openMenu === 'mobile' && (
          <div className="absolute left-0 top-9 w-[280px] max-w-[calc(100vw-1rem)] max-h-[68vh] overflow-y-auto rounded-xl bg-[#161920] border border-white/15 shadow-2xl p-2.5 text-slate-100 z-40">
            {/* Compact Tab Switcher */}
            <div className="grid grid-cols-2 gap-1 p-0.5 rounded-lg bg-[#0f1116] border border-white/10 mb-2.5">
              <button
                type="button"
                onClick={() => setMobileTab('snap')}
                className={`h-7 rounded-md text-[11px] font-semibold flex items-center justify-center gap-1 transition-colors ${
                  mobileTab === 'snap'
                    ? 'bg-amber-500 text-slate-950'
                    : 'text-slate-300 hover:bg-white/10'
                }`}
              >
                <Magnet className="w-3.5 h-3.5" />
                Snap {snapSettings.enabled ? '•' : ''}
              </button>
              <button
                type="button"
                onClick={() => setMobileTab('merge')}
                className={`h-7 rounded-md text-[11px] font-semibold flex items-center justify-center gap-1 transition-colors ${
                  mobileTab === 'merge'
                    ? 'bg-emerald-500 text-slate-950'
                    : 'text-slate-300 hover:bg-white/10'
                }`}
              >
                <Merge className="w-3.5 h-3.5" />
                Merge {autoMergeSettings.enabled ? '•' : ''}
              </button>
            </div>

            {mobileTab === 'snap' ? (
              <SnapSettingsContent snapSettings={snapSettings} onChangeSnap={onChangeSnap} />
            ) : (
              <AutoMergeSettingsContent
                autoMergeSettings={autoMergeSettings}
                onChangeAutoMerge={onChangeAutoMerge}
                onManualMergeByDistance={onManualMergeByDistance}
                isEditMode={isEditMode}
                hasActiveMesh={hasActiveMesh}
                onAfterManualMerge={() => setOpenMenu(null)}
              />
            )}
          </div>
        )}
      </div>

      {/* Desktop / Tablet Top-Center Pill Bar */}
      <div className="hidden sm:flex absolute top-2 left-1/2 -translate-x-1/2 z-20 items-center gap-1 select-none">
        {/* Snap Group */}
        <div className="relative flex items-center rounded-lg bg-[#161920]/95 border border-white/10 shadow-lg">
          <button
            type="button"
            onClick={() => onChangeSnap({ enabled: !snapSettings.enabled })}
            title={`Snap ${snapSettings.enabled ? 'Aktif' : 'Nonaktif'} (${activeTarget.label})`}
            aria-pressed={snapSettings.enabled}
            className={`h-7 px-2 rounded-l-lg flex items-center gap-1 text-[11px] font-semibold transition-colors ${
              snapSettings.enabled
                ? 'bg-amber-500 text-slate-950 hover:bg-amber-400'
                : 'text-slate-200 hover:bg-white/10'
            }`}
          >
            <Magnet className="w-3.5 h-3.5 shrink-0" />
            <span>{activeTarget.shortLabel}</span>
          </button>
          <button
            type="button"
            onClick={() => setOpenMenu((m) => (m === 'snap' ? null : 'snap'))}
            title="Pengaturan Snap"
            aria-label="Pengaturan Snap"
            aria-expanded={openMenu === 'snap'}
            className={`h-7 px-1 rounded-r-lg border-l border-white/10 flex items-center justify-center transition-colors ${
              openMenu === 'snap'
                ? 'bg-white/20 text-white'
                : snapSettings.enabled
                ? 'bg-amber-500/85 text-slate-950 hover:bg-amber-400'
                : 'text-slate-400 hover:bg-white/10 hover:text-slate-100'
            }`}
          >
            <ChevronDown className="w-3 h-3" />
          </button>

          {openMenu === 'snap' && (
            <div className="absolute top-9 left-1/2 -translate-x-1/2 w-[276px] rounded-xl bg-[#161920] border border-white/15 shadow-2xl p-3 text-slate-100 z-40">
              <SnapSettingsContent snapSettings={snapSettings} onChangeSnap={onChangeSnap} />
            </div>
          )}
        </div>

        {/* Auto Merge Vertices Group */}
        <div className="relative flex items-center rounded-lg bg-[#161920]/95 border border-white/10 shadow-lg">
          <button
            type="button"
            onClick={() => onChangeAutoMerge({ enabled: !autoMergeSettings.enabled })}
            title={`Auto Merge Vertices ${autoMergeSettings.enabled ? 'Aktif' : 'Nonaktif'} (Threshold ${autoMergeSettings.threshold})`}
            aria-pressed={autoMergeSettings.enabled}
            className={`h-7 px-2 rounded-l-lg flex items-center gap-1 text-[11px] font-semibold transition-colors ${
              autoMergeSettings.enabled
                ? 'bg-emerald-500 text-slate-950 hover:bg-emerald-400'
                : 'text-slate-200 hover:bg-white/10'
            }`}
          >
            <Merge className="w-3.5 h-3.5 shrink-0" />
            <span className="hidden md:inline">Merge</span>
          </button>
          <button
            type="button"
            onClick={() => setOpenMenu((m) => (m === 'merge' ? null : 'merge'))}
            title="Pengaturan Auto Merge Vertices"
            aria-label="Pengaturan Auto Merge Vertices"
            aria-expanded={openMenu === 'merge'}
            className={`h-7 px-1 rounded-r-lg border-l border-white/10 flex items-center justify-center transition-colors ${
              openMenu === 'merge'
                ? 'bg-white/20 text-white'
                : autoMergeSettings.enabled
                ? 'bg-emerald-500/85 text-slate-950 hover:bg-emerald-400'
                : 'text-slate-400 hover:bg-white/10 hover:text-slate-100'
            }`}
          >
            <ChevronDown className="w-3 h-3" />
          </button>

          {openMenu === 'merge' && (
            <div className="absolute top-9 left-1/2 -translate-x-1/2 w-[256px] rounded-xl bg-[#161920] border border-white/15 shadow-2xl p-3 text-slate-100 z-40">
              <AutoMergeSettingsContent
                autoMergeSettings={autoMergeSettings}
                onChangeAutoMerge={onChangeAutoMerge}
                onManualMergeByDistance={onManualMergeByDistance}
                isEditMode={isEditMode}
                hasActiveMesh={hasActiveMesh}
                onAfterManualMerge={() => setOpenMenu(null)}
              />
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
