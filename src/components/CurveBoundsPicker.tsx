import React from 'react';
import { FlipHorizontal2, RotateCcw, Spline } from 'lucide-react';
import { SceneObject } from '../engine/types';
import { isCurveObject } from '../engine/objectCore';
import {
  CurveBoundsConfig,
  CurveBoundSlot,
  DEFAULT_CURVE_BOUNDS_CONFIG,
  countAssignedBoundCurves,
} from '../engine/curveBounds';

interface CurveBoundsPickerProps {
  value: CurveBoundsConfig;
  objects: SceneObject[];
  accent?: 'amber' | 'fuchsia';
  onChange: (next: CurveBoundsConfig) => void;
}

const SLOT_ROWS: {
  axisLabel: string;
  colorClass: string;
  pos: { key: CurveBoundSlot; label: string };
  neg: { key: CurveBoundSlot; label: string };
}[] = [
  {
    axisLabel: 'X',
    colorClass: 'text-red-300',
    pos: { key: 'posX', label: '+X' },
    neg: { key: 'negX', label: '-X' },
  },
  {
    axisLabel: 'Y',
    colorClass: 'text-emerald-300',
    pos: { key: 'posY', label: '+Y' },
    neg: { key: 'negY', label: '-Y' },
  },
  {
    axisLabel: 'Z',
    colorClass: 'text-sky-300',
    pos: { key: 'posZ', label: '+Z' },
    neg: { key: 'negZ', label: '-Z' },
  },
];

export const CurveBoundsPicker: React.FC<CurveBoundsPickerProps> = ({
  value,
  objects,
  accent = 'amber',
  onChange,
}) => {
  const curves = objects.filter(isCurveObject);
  const assignedCount = countAssignedBoundCurves(value);
  const toggleBg =
    accent === 'fuchsia' ? 'bg-fuchsia-400' : 'bg-amber-400';
  const activeBorder =
    accent === 'fuchsia' ? 'border-fuchsia-400/50' : 'border-amber-400/50';
  const activeText =
    accent === 'fuchsia' ? 'text-fuchsia-200' : 'text-amber-200';
  const activeChipBg =
    accent === 'fuchsia'
      ? 'bg-fuchsia-500/15 border-fuchsia-400/40 text-fuchsia-200'
      : 'bg-amber-500/15 border-amber-400/40 text-amber-200';

  const handleSlotChange = (slot: CurveBoundSlot, curveId: string) => {
    onChange({
      ...value,
      enabled: curveId ? true : value.enabled,
      [slot]: curveId || null,
    });
  };

  const handleReset = () => {
    onChange({
      ...DEFAULT_CURVE_BOUNDS_CONFIG,
      enabled: value.enabled,
      mirror: value.mirror,
    });
  };

  return (
    <div
      className={`rounded-xl bg-[#151922] border ${
        value.enabled ? activeBorder : 'border-white/10'
      } p-2.5 space-y-2`}
    >
      {/* Top toggle row */}
      <div className="flex items-center justify-between gap-2">
        <button
          type="button"
          role="switch"
          aria-checked={value.enabled}
          onClick={() => onChange({ ...value, enabled: !value.enabled })}
          className="flex-1 min-h-[36px] flex items-center justify-between gap-2 text-left"
        >
          <span className="flex items-center gap-1.5 text-xs font-semibold text-slate-100">
            <Spline className={`w-3.5 h-3.5 ${value.enabled ? activeText : 'text-slate-400'}`} />
            <span>Batas Curve (6 Sisi)</span>
            {assignedCount > 0 && (
              <span className="text-[10px] font-mono-num text-slate-400">
                {assignedCount}/6
              </span>
            )}
          </span>
          <span
            className={`w-9 h-5 rounded-full p-0.5 transition-colors shrink-0 ${
              value.enabled ? toggleBg : 'bg-slate-600'
            }`}
          >
            <span
              className={`block w-4 h-4 rounded-full bg-white transition-transform ${
                value.enabled ? 'translate-x-4' : 'translate-x-0'
              }`}
            />
          </span>
        </button>

        {assignedCount > 0 && (
          <button
            type="button"
            onClick={handleReset}
            aria-label="Reset semua slot curve"
            className="min-w-[36px] min-h-[36px] rounded-lg bg-[#222630] hover:bg-[#2c313f] text-slate-300 flex items-center justify-center shrink-0"
            title="Kosongkan 6 slot curve"
          >
            <RotateCcw className="w-3.5 h-3.5" />
          </button>
        )}
      </div>

      {value.enabled && (
        <div className="space-y-2 pt-1 border-t border-white/10">
          {/* Mirror side toggle */}
          <button
            type="button"
            role="switch"
            aria-checked={value.mirror}
            onClick={() => onChange({ ...value, mirror: !value.mirror })}
            className={`w-full min-h-[36px] px-2.5 rounded-lg border flex items-center justify-between gap-2 text-[11px] font-medium transition-colors ${
              value.mirror
                ? activeChipBg
                : 'bg-[#1c212b] border-white/10 text-slate-300'
            }`}
          >
            <span className="flex items-center gap-1.5">
              <FlipHorizontal2 className="w-3.5 h-3.5 shrink-0" />
              <span>Mirror Sisi (1 curve → kedua sisi ikut scale)</span>
            </span>
            <span
              className={`w-8 h-4 rounded-full p-0.5 transition-colors shrink-0 ${
                value.mirror ? toggleBg : 'bg-slate-600'
              }`}
            >
              <span
                className={`block w-3 h-3 rounded-full bg-white transition-transform ${
                  value.mirror ? 'translate-x-4' : 'translate-x-0'
                }`}
              />
            </span>
          </button>

          {curves.length === 0 ? (
            <p className="text-[11px] text-amber-300/90 leading-snug bg-amber-500/10 border border-amber-400/20 rounded-lg px-2.5 py-2">
              Belum ada objek Curve di scene. Tambahkan Curve dulu lewat menu Tambah atau gambar curve di viewport.
            </p>
          ) : (
            <div className="space-y-1.5">
              {SLOT_ROWS.map((row) => (
                <div key={row.axisLabel} className="grid grid-cols-2 gap-1.5">
                  {[row.pos, row.neg].map((slot) => {
                    const selectedId = value[slot.key] ?? '';
                    const validSelected = curves.some((c) => c.id === selectedId)
                      ? selectedId
                      : '';
                    return (
                      <label
                        key={slot.key}
                        className="flex items-center gap-1.5 min-h-[38px] px-2 rounded-lg bg-[#1c212b] border border-white/10"
                      >
                        <span
                          className={`text-[11px] font-bold font-mono-num w-5 shrink-0 ${row.colorClass}`}
                        >
                          {slot.label}
                        </span>
                        <select
                          value={validSelected}
                          onChange={(e) => handleSlotChange(slot.key, e.target.value)}
                          aria-label={`Batas curve sisi ${slot.label}`}
                          className="flex-1 min-w-0 bg-transparent text-[11px] text-slate-100 focus:outline-none truncate"
                        >
                          <option value="" className="bg-[#1c212b] text-slate-400">
                            —
                          </option>
                          {curves.map((curve) => (
                            <option
                              key={curve.id}
                              value={curve.id}
                              className="bg-[#1c212b] text-slate-100"
                            >
                              {curve.name}
                            </option>
                          ))}
                        </select>
                      </label>
                    );
                  })}
                </div>
              ))}
            </div>
          )}

          <p className="text-[10px] text-slate-400 leading-snug">
            Contoh: extrude face menghadap <strong className="text-emerald-300">Y</strong> dengan batas curve di <strong className="text-sky-300">+Z</strong> akan menskalakan sisi Z mengikuti bentuk curve. Aktifkan <strong>Mirror</strong> agar sisi <strong className="text-sky-300">-Z</strong> ikut scale simetris.
          </p>
        </div>
      )}
    </div>
  );
};
