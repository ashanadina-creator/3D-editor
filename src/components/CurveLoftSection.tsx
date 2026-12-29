import React, { useEffect, useMemo, useState } from 'react';
import { ChevronDown, ChevronUp, Layers, Plus, Spline } from 'lucide-react';
import {
  CurveLoftOptions,
  DEFAULT_CURVE_LOFT_OPTIONS,
} from '../engine/curveEngine';
import { isCurveObject } from '../engine/objectCore';
import { SceneObject } from '../engine/types';

interface CurveLoftSectionProps {
  objects: SceneObject[];
  selectedObjectIds: string[];
  onLoftCurves: (curveIds: string[], options: CurveLoftOptions) => void;
  onStartDrawCurve?: () => void;
}

export const CurveLoftSection: React.FC<CurveLoftSectionProps> = ({
  objects,
  selectedObjectIds,
  onLoftCurves,
  onStartDrawCurve,
}) => {
  const curves = useMemo(
    () => objects.filter((o) => isCurveObject(o) && (o.curveData?.points.length ?? 0) >= 2),
    [objects]
  );

  const [selectedIds, setSelectedIds] = useState<string[]>(() => {
    const pre = selectedObjectIds.filter((id) => curves.some((c) => c.id === id));
    return pre.length >= 2 ? pre : curves.slice(0, 2).map((c) => c.id);
  });

  const [options, setOptions] = useState<CurveLoftOptions>(DEFAULT_CURVE_LOFT_OPTIONS);

  // Keep selectedIds valid if curves are removed or renamed/reloaded
  useEffect(() => {
    setSelectedIds((prev) => prev.filter((id) => curves.some((c) => c.id === id)));
  }, [curves]);

  // If user multi-selects 2+ curves in the scene, sync them once
  const selectedCurveKey = useMemo(
    () =>
      selectedObjectIds
        .filter((id) => curves.some((c) => c.id === id))
        .join('|'),
    [selectedObjectIds, curves]
  );
  useEffect(() => {
    if (!selectedCurveKey) return;
    const ids = selectedCurveKey.split('|');
    if (ids.length >= 2) setSelectedIds(ids);
  }, [selectedCurveKey]);

  const toggleCurve = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const moveCurve = (idx: number, dir: -1 | 1) => {
    setSelectedIds((prev) => {
      const target = idx + dir;
      if (target < 0 || target >= prev.length) return prev;
      const next = [...prev];
      const [item] = next.splice(idx, 1);
      next.splice(target, 0, item);
      return next;
    });
  };

  const selectedCurves = selectedIds
    .map((id) => curves.find((c) => c.id === id))
    .filter((c): c is SceneObject => Boolean(c));
  const allCyclic =
    selectedCurves.length >= 2 &&
    selectedCurves.every((c) => Boolean(c.curveData?.cyclic && (c.curveData?.points.length ?? 0) >= 3));
  const canLoft = selectedCurves.length >= 2;

  return (
    <div className="border-t border-white/10 pt-2.5 space-y-2 pb-1">
      <div className="flex items-center justify-between gap-2">
        <span className="flex items-center gap-1.5 text-[11px] font-semibold text-sky-300">
          <Spline className="w-3.5 h-3.5" />
          <span>Curve Loft (Surface)</span>
        </span>
        <span className="text-[10px] text-slate-400 font-mono-num">
          {selectedCurves.length}/{curves.length} curve
        </span>
      </div>

      {curves.length < 2 ? (
        <div className="rounded-lg border border-dashed border-sky-400/25 bg-sky-500/5 p-2.5 flex items-center justify-between gap-2">
          <p className="text-[10.5px] text-slate-300 leading-snug">
            Buat minimal 2 objek Curve untuk membentuk surface dengan Loft.
          </p>
          {onStartDrawCurve && (
            <button
              type="button"
              onClick={onStartDrawCurve}
              className="shrink-0 min-h-[34px] px-2.5 rounded-lg bg-sky-500/20 border border-sky-400/45 text-[11px] font-semibold text-sky-100 flex items-center gap-1"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Curve</span>
            </button>
          )}
        </div>
      ) : (
        <div className="rounded-lg bg-[#222630] border border-white/10 p-2 space-y-2">
          {/* Selectable curve list */}
          <div className="space-y-1">
            <div className="text-[10px] text-slate-400">
              Ketuk curve untuk memilih urutan profil loft:
            </div>
            <div className="flex flex-wrap gap-1.5">
              {curves.map((curve) => {
                const orderIdx = selectedIds.indexOf(curve.id);
                const active = orderIdx >= 0;
                return (
                  <button
                    key={curve.id}
                    type="button"
                    onClick={() => toggleCurve(curve.id)}
                    className={`min-h-[32px] px-2.5 rounded-lg border text-[11px] font-medium flex items-center gap-1.5 transition-colors ${
                      active
                        ? 'bg-sky-500/25 border-sky-400/70 text-sky-100'
                        : 'bg-[#171c25] border-white/10 text-slate-300'
                    }`}
                  >
                    {active && (
                      <span className="inline-flex h-4 w-4 items-center justify-center rounded-full bg-sky-400 text-[9px] font-bold text-slate-950">
                        {orderIdx + 1}
                      </span>
                    )}
                    <span className="truncate max-w-[120px]">{curve.name}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Manual reorder strip when Auto-Sort is OFF and 2+ selected */}
          {!options.autoSort && selectedCurves.length >= 2 && (
            <div className="space-y-1 pt-0.5">
              {selectedCurves.map((c, idx) => (
                <div
                  key={c.id}
                  className="flex items-center justify-between gap-2 rounded-md bg-[#171c25] border border-white/5 px-2 py-1 text-[10.5px]"
                >
                  <span className="truncate text-slate-200">
                    <span className="text-sky-300 font-mono mr-1.5">{idx + 1}.</span>
                    {c.name}
                  </span>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      disabled={idx === 0}
                      onClick={() => moveCurve(idx, -1)}
                      aria-label={`Naikkan ${c.name}`}
                      className="h-6 w-6 rounded bg-white/5 disabled:opacity-30 flex items-center justify-center text-slate-200"
                    >
                      <ChevronUp className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      disabled={idx === selectedCurves.length - 1}
                      onClick={() => moveCurve(idx, 1)}
                      aria-label={`Turunkan ${c.name}`}
                      className="h-6 w-6 rounded bg-white/5 disabled:opacity-30 flex items-center justify-center text-slate-200"
                    >
                      <ChevronDown className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}

          {/* Resolution sliders */}
          <div className="grid grid-cols-2 gap-2.5">
            <label className="space-y-0.5">
              <div className="flex justify-between text-[10px]">
                <span className="text-slate-400">Res U</span>
                <span className="font-mono text-sky-200">{options.segmentsU}</span>
              </div>
              <input
                type="range"
                min={4}
                max={48}
                step={1}
                value={options.segmentsU}
                onChange={(e) =>
                  setOptions((prev) => ({ ...prev, segmentsU: Number(e.target.value) }))
                }
                className="touch-slider w-full"
              />
            </label>
            <label className="space-y-0.5">
              <div className="flex justify-between text-[10px]">
                <span className="text-slate-400">Seg V</span>
                <span className="font-mono text-sky-200">{options.segmentsV}</span>
              </div>
              <input
                type="range"
                min={1}
                max={12}
                step={1}
                value={options.segmentsV}
                onChange={(e) =>
                  setOptions((prev) => ({ ...prev, segmentsV: Number(e.target.value) }))
                }
                className="touch-slider w-full"
              />
            </label>
          </div>

          {/* Options row */}
          <div className="flex flex-wrap items-center gap-1.5">
            {[
              { key: 'smoothInterp' as const, label: 'Smooth' },
              { key: 'cyclicV' as const, label: 'Loop V', disabled: selectedCurves.length < 3 },
              { key: 'autoSort' as const, label: 'Auto Urut' },
              { key: 'autoFlip' as const, label: 'Auto Arah' },
              ...(allCyclic && !options.cyclicV
                ? [{ key: 'fillCaps' as const, label: 'Fill Caps' }]
                : []),
            ].map((item) => {
              const active = options[item.key];
              return (
                <button
                  key={item.key}
                  type="button"
                  disabled={'disabled' in item ? item.disabled : false}
                  onClick={() =>
                    setOptions((prev) => ({ ...prev, [item.key]: !prev[item.key] }))
                  }
                  className={`min-h-[30px] px-2.5 rounded-lg border text-[10px] font-semibold disabled:opacity-35 transition-colors ${
                    active
                      ? 'bg-sky-500/25 border-sky-400/70 text-sky-100'
                      : 'bg-[#171c25] border-white/10 text-slate-400'
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </div>

          {/* Create Loft Surface Button */}
          <button
            type="button"
            disabled={!canLoft}
            onClick={() => onLoftCurves(selectedIds, options)}
            className="w-full min-h-[38px] px-3 rounded-lg bg-sky-500 hover:bg-sky-400 disabled:opacity-35 text-slate-950 text-xs font-bold flex items-center justify-center gap-1.5 transition-colors"
          >
            <Layers className="w-4 h-4" />
            <span>Buat Surface (Loft)</span>
          </button>
        </div>
      )}
    </div>
  );
};
