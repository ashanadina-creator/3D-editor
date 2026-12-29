import React from 'react';
import { FlipHorizontal2, Pipette, RotateCcw, Spline, X } from 'lucide-react';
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
  activePickSlot?: CurveBoundSlot | null;
  onStartPickSlot?: (slot: CurveBoundSlot) => void;
  onCancelPick?: () => void;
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
  activePickSlot = null,
  onStartPickSlot,
  onCancelPick,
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
  const pickBtnActive =
    accent === 'fuchsia'
      ? 'bg-fuchsia-400 text-slate-950 ring-2 ring-fuchsia-200/70'
      : 'bg-amber-400 text-slate-950 ring-2 ring-amber-200/70';
  const pickBoxActive =
    accent === 'fuchsia'
      ? 'border-fuchsia-400 bg-fuchsia-500/10'
      : 'border-amber-400 bg-amber-500/10';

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
                    const isPicking = activePickSlot === slot.key;
                    return (
                      <div
                        key={slot.key}
                        className={`flex items-center gap-1 min-h-[38px] pl-2 pr-1 rounded-lg border transition-colors ${
                          isPicking
                            ? pickBoxActive
                            : 'bg-[#1c212b] border-white/10'
                        }`}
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
                          className="flex-1 min-w-0 bg-transparent text-[11px] text-slate-100 focus:outline-none truncate py-1"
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
                        {validSelected && (
                          <button
                            type="button"
                            onClick={() => handleSlotChange(slot.key, '')}
                            aria-label={`Kosongkan batas ${slot.label}`}
                            title="Hapus pilihan"
                            className="w-6 h-6 rounded-md text-slate-400 hover:text-slate-100 hover:bg-white/10 flex items-center justify-center shrink-0"
                          >
                            <X className="w-3 h-3" />
                          </button>
                        )}
                        {onStartPickSlot && (
                          <button
                            type="button"
                            aria-label={`Ambil objek Curve dari viewport untuk ${slot.label}`}
                            aria-pressed={isPicking}
                            title={`Pilih Curve di viewport (${slot.label})`}
                            onClick={() =>
                              isPicking
                                ? onCancelPick?.()
                                : onStartPickSlot(slot.key)
                            }
                            className={`w-7 h-7 rounded-md flex items-center justify-center shrink-0 transition-colors ${
                              isPicking
                                ? pickBtnActive
                                : 'bg-[#262b38] hover:bg-[#32394a] text-slate-200 border border-white/10'
                            }`}
                          >
                            <Pipette className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
              ))}
            </div>
          )}

          <p className="text-[10px] text-slate-400 leading-snug">
            Ketuk ikon <strong className="text-slate-200">pipet</strong> di dalam kotak untuk mengambil objek Curve langsung dari viewport, atau pilih dari daftar.
          </p>
        </div>
      )}
    </div>
  );
};
