import React from 'react';
import { GitBranch, Magnet, Move, PenTool, Spline } from 'lucide-react';

export interface CurveSkinToolSettings {
  surfaceSnap: boolean;
  surfaceOffset: number;
  resolution: number;
}

interface CurveSkinEditBarProps {
  mode: 'draw' | 'edit';
  settings: CurveSkinToolSettings;
  nodeCount?: number;
  segmentCount?: number;
  junctionCount?: number;
  selectedSegmentActive?: boolean;
  onUpdateSettings: (patch: Partial<CurveSkinToolSettings>) => void;
  onToggleMode?: (mode: 'draw' | 'edit') => void;
}

/**
 * Copied from ViewportCurveBar.tsx specifically for `curveSkin` objects.
 * Bezier-only branching stick-man draft bar — intentionally omits the "Selesai" button.
 */
export const CurveSkinEditBar: React.FC<CurveSkinEditBarProps> = ({
  mode,
  settings,
  nodeCount,
  segmentCount,
  junctionCount,
  selectedSegmentActive,
  onUpdateSettings,
  onToggleMode,
}) => {
  return (
    <div
      data-curveskin-ui="true"
      onPointerDown={(e) => e.stopPropagation()}
      onPointerUp={(e) => e.stopPropagation()}
      onClick={(e) => e.stopPropagation()}
      className="pointer-events-auto absolute top-[46px] sm:top-3 left-1/2 -translate-x-1/2 z-[99980] w-[calc(100%-16px)] max-w-[540px] flex flex-col gap-1.5"
    >
      <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar rounded-xl border border-amber-400/40 bg-[#0f141d]/[0.96] px-2 py-1.5 shadow-[0_10px_30px_rgba(0,0,0,0.6)]">
        <div className="flex items-center gap-1.5 shrink-0 pr-1">
          <Spline className="w-3.5 h-3.5 text-amber-300" />
          <span className="text-[11px] font-semibold text-amber-100 whitespace-nowrap">
            {mode === 'draw' ? 'Draw curveSkin' : 'curveSkin'}
          </span>
          {typeof nodeCount === 'number' && (
            <span className="px-1 py-0.5 rounded bg-white/10 text-[9px] font-mono text-slate-300">
              {nodeCount}T
            </span>
          )}
          {typeof segmentCount === 'number' && (
            <span className="px-1 py-0.5 rounded bg-white/10 text-[9px] font-mono text-slate-300">
              {segmentCount}G
            </span>
          )}
          {typeof junctionCount === 'number' && junctionCount > 0 && (
            <span
              className="px-1 py-0.5 rounded bg-emerald-500/20 border border-emerald-400/35 text-[9px] font-mono text-emerald-200 flex items-center gap-0.5"
              title="Titik percabangan aktif"
            >
              <GitBranch className="w-2.5 h-2.5" />
              {junctionCount}
            </span>
          )}
        </div>

        <div className="h-5 w-px bg-white/15 shrink-0" />

        {onToggleMode && (
          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={() => onToggleMode('draw')}
              title="Gambar cabang Bezier baru di objek curveSkin yang sama"
              className={`h-7 px-2 rounded-lg border text-[10px] font-semibold flex items-center gap-1 transition-colors ${
                mode === 'draw'
                  ? 'bg-amber-400 text-slate-950 border-amber-200'
                  : 'bg-white/5 text-slate-300 border-white/10 hover:bg-white/10'
              }`}
            >
              <PenTool className="w-3 h-3" />
              <span>Draw</span>
            </button>
            <button
              type="button"
              onClick={() => onToggleMode('edit')}
              title="Pilih titik, garis stick, atau geser handle Bezier"
              className={`h-7 px-2 rounded-lg border text-[10px] font-semibold flex items-center gap-1 transition-colors ${
                mode === 'edit'
                  ? 'bg-sky-400 text-slate-950 border-sky-200'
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
          title="Snap gambar curve ke permukaan mesh 3D"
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

        <div className="h-4 w-px bg-white/15 shrink-0" />

        <label className="flex items-center gap-1.5 min-w-[96px] text-[10px] font-semibold text-slate-300 shrink-0">
          <span className="text-slate-400">Res</span>
          <input
            type="range"
            min={4}
            max={32}
            step={1}
            value={settings.resolution}
            onChange={(e) =>
              onUpdateSettings({ resolution: Math.round(Number(e.target.value)) })
            }
            aria-label="Resolusi curveSkin"
            className="touch-slider w-12"
          />
          <span className="w-4 text-right font-mono text-[10px] text-amber-200">
            {settings.resolution}
          </span>
        </label>

        {selectedSegmentActive && (
          <span className="ml-auto shrink-0 px-1.5 py-0.5 rounded bg-orange-500/20 border border-orange-400/45 text-[9px] font-semibold text-orange-200 whitespace-nowrap">
            Garis dipilih
          </span>
        )}
      </div>
    </div>
  );
};
