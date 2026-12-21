import React, { useCallback, useRef, useState } from 'react';
import { Crosshair, MoveUpRight } from 'lucide-react';

interface PivotImagePickerProps {
  imageUrl?: string;
  pivotU: number;
  pivotV: number;
  axisAngleDeg: number;
  onChange: (patch: { pivotU?: number; pivotV?: number; axisAngleDeg?: number }) => void;
}

const clamp01 = (v: number) => Math.max(0, Math.min(1, v));
const round3 = (v: number) => Math.round(v * 1000) / 1000;

export const PivotImagePicker: React.FC<PivotImagePickerProps> = ({
  imageUrl,
  pivotU,
  pivotV,
  axisAngleDeg,
  onChange,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [mode, setMode] = useState<'pivot' | 'axis'>('pivot');
  const [dragging, setDragging] = useState(false);

  const safeU = clamp01(Number.isFinite(pivotU) ? pivotU : 0.5);
  const safeV = clamp01(Number.isFinite(pivotV) ? pivotV : 0);
  const safeAxis = Number.isFinite(axisAngleDeg) ? axisAngleDeg : 0;

  const updateFromClientPos = useCallback(
    (clientX: number, clientY: number) => {
      const el = containerRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;

      const rx = (clientX - rect.left) / rect.width;
      const ry = (clientY - rect.top) / rect.height;
      const u = clamp01(rx);
      const v = clamp01(1 - ry);

      if (mode === 'pivot') {
        onChange({ pivotU: round3(u), pivotV: round3(v) });
      } else {
        const du = u - safeU;
        const dv = v - safeV;
        if (Math.hypot(du, dv) < 0.015) return;
        const deg = Math.round((Math.atan2(du, dv) * 180) / Math.PI);
        onChange({ axisAngleDeg: deg });
      }
    },
    [mode, onChange, safeU, safeV]
  );

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.stopPropagation();
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    setDragging(true);
    updateFromClientPos(e.clientX, e.clientY);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragging) return;
    e.stopPropagation();
    updateFromClientPos(e.clientX, e.clientY);
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragging) return;
    e.stopPropagation();
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    setDragging(false);
  };

  // Screen coordinates (0..100 SVG viewBox, Y down)
  const px = safeU * 100;
  const py = (1 - safeV) * 100;
  const rad = (safeAxis * Math.PI) / 180;
  const arrowLen = 30;
  const ax = px + Math.sin(rad) * arrowLen;
  const ay = py - Math.cos(rad) * arrowLen;

  // Arrowhead wings
  const wingLen = 7;
  const wingAngle = Math.PI / 6;
  const baseAngle = Math.atan2(ay - py, ax - px);
  const w1x = ax - Math.cos(baseAngle - wingAngle) * wingLen;
  const w1y = ay - Math.sin(baseAngle - wingAngle) * wingLen;
  const w2x = ax - Math.cos(baseAngle + wingAngle) * wingLen;
  const w2y = ay - Math.sin(baseAngle + wingAngle) * wingLen;

  return (
    <div className="flex flex-col gap-1.5 select-none">
      {/* Mode switch */}
      <div className="grid grid-cols-2 gap-1 rounded-md bg-slate-950/70 p-0.5 border border-slate-800/80">
        <button
          type="button"
          onPointerDown={(e) => e.stopPropagation()}
          onClick={(e) => {
            e.stopPropagation();
            setMode('pivot');
          }}
          className={`flex items-center justify-center gap-1 rounded px-1.5 py-1 text-[9px] font-medium transition-colors ${
            mode === 'pivot'
              ? 'bg-cyan-500/20 text-cyan-300 border border-cyan-500/40'
              : 'text-slate-400 hover:text-slate-200 border border-transparent'
          }`}
        >
          <Crosshair className="w-3 h-3" />
          <span>Titik Pivot</span>
        </button>
        <button
          type="button"
          onPointerDown={(e) => e.stopPropagation()}
          onClick={(e) => {
            e.stopPropagation();
            setMode('axis');
          }}
          className={`flex items-center justify-center gap-1 rounded px-1.5 py-1 text-[9px] font-medium transition-colors ${
            mode === 'axis'
              ? 'bg-amber-500/20 text-amber-300 border border-amber-500/40'
              : 'text-slate-400 hover:text-slate-200 border border-transparent'
          }`}
        >
          <MoveUpRight className="w-3 h-3" />
          <span>Arah Axis</span>
        </button>
      </div>

      {/* Interactive image / UV picker canvas */}
      <div
        ref={containerRef}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        className="relative aspect-square w-full overflow-hidden rounded-md border border-slate-700/80 bg-[#0f172a] bg-[linear-gradient(45deg,#1e293b_25%,transparent_25%),linear-gradient(-45deg,#1e293b_25%,transparent_25%),linear-gradient(45deg,transparent_75%,#1e293b_75%),linear-gradient(-45deg,transparent_75%,#1e293b_75%)] bg-[length:14px_14px] bg-[position:0_0,0_7px,7px_-7px,-7px_0px] touch-none cursor-crosshair"
        title={
          mode === 'pivot'
            ? 'Klik / seret untuk menentukan titik pangkal (batang daun)'
            : 'Klik / seret ke arah ujung daun untuk menentukan arah axis'
        }
      >
        {imageUrl ? (
          <img
            src={imageUrl}
            alt="Preview tekstur pivot"
            draggable={false}
            className="pointer-events-none h-full w-full object-fill opacity-95"
          />
        ) : (
          <div className="pointer-events-none flex h-full w-full items-center justify-center p-2 text-center text-[9px] leading-tight text-slate-400/90">
            Pilih gambar daun di atas untuk preview
          </div>
        )}

        <svg
          viewBox="0 0 100 100"
          className="pointer-events-none absolute inset-0 h-full w-full"
        >
          {/* Subtle UV reference grid */}
          <line x1="25" y1="0" x2="25" y2="100" stroke="rgba(148,163,184,0.18)" strokeWidth="0.5" />
          <line x1="50" y1="0" x2="50" y2="100" stroke="rgba(148,163,184,0.28)" strokeWidth="0.6" strokeDasharray="2 2" />
          <line x1="75" y1="0" x2="75" y2="100" stroke="rgba(148,163,184,0.18)" strokeWidth="0.5" />
          <line x1="0" y1="25" x2="100" y2="25" stroke="rgba(148,163,184,0.18)" strokeWidth="0.5" />
          <line x1="0" y1="50" x2="100" y2="50" stroke="rgba(148,163,184,0.28)" strokeWidth="0.6" strokeDasharray="2 2" />
          <line x1="0" y1="75" x2="100" y2="75" stroke="rgba(148,163,184,0.18)" strokeWidth="0.5" />

          {/* Growth axis arrow */}
          <line
            x1={px}
            y1={py}
            x2={ax}
            y2={ay}
            stroke="rgba(15,23,42,0.85)"
            strokeWidth="3.6"
            strokeLinecap="round"
          />
          <line
            x1={px}
            y1={py}
            x2={ax}
            y2={ay}
            stroke="#fbbf24"
            strokeWidth="2"
            strokeLinecap="round"
          />
          <polygon
            points={`${ax},${ay} ${w1x},${w1y} ${w2x},${w2y}`}
            fill="#fbbf24"
            stroke="rgba(15,23,42,0.75)"
            strokeWidth="0.8"
          />

          {/* Pivot crosshair */}
          <line x1={px - 7} y1={py} x2={px + 7} y2={py} stroke="rgba(15,23,42,0.85)" strokeWidth="2.8" />
          <line x1={px} y1={py - 7} x2={px} y2={py + 7} stroke="rgba(15,23,42,0.85)" strokeWidth="2.8" />
          <circle cx={px} cy={py} r="4.2" fill="rgba(6,182,212,0.22)" stroke="rgba(15,23,42,0.9)" strokeWidth="2.2" />
          <circle cx={px} cy={py} r="4.2" fill="none" stroke="#22d3ee" strokeWidth="1.4" />
          <line x1={px - 6.5} y1={py} x2={px + 6.5} y2={py} stroke="#22d3ee" strokeWidth="1.2" />
          <line x1={px} y1={py - 6.5} x2={px} y2={py + 6.5} stroke="#22d3ee" strokeWidth="1.2" />
          <circle cx={px} cy={py} r="1.2" fill="#f8fafc" />
        </svg>
      </div>

      {/* Quick axis direction buttons */}
      <div className="grid grid-cols-4 gap-1">
        {[
          { label: '↑ 0°', val: 0 },
          { label: '→ 90°', val: 90 },
          { label: '↓ 180°', val: 180 },
          { label: '← -90°', val: -90 },
        ].map((preset) => (
          <button
            key={preset.val}
            type="button"
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.stopPropagation();
              onChange({ axisAngleDeg: preset.val });
            }}
            className={`rounded border px-1 py-0.5 text-[9px] font-mono transition-colors ${
              Math.round(safeAxis) === preset.val
                ? 'border-amber-400/60 bg-amber-500/20 text-amber-200'
                : 'border-slate-700/80 bg-slate-900/70 text-slate-400 hover:text-slate-200 hover:border-slate-600'
            }`}
          >
            {preset.label}
          </button>
        ))}
      </div>

      {/* Compact UV + Axis readout */}
      <div className="flex items-center justify-between rounded bg-slate-950/60 px-1.5 py-1 text-[9px] font-mono text-slate-300 border border-slate-800/70">
        <span className="text-cyan-300">U {safeU.toFixed(2)}</span>
        <span className="text-cyan-300">V {safeV.toFixed(2)}</span>
        <span className="text-amber-300">{Math.round(safeAxis)}°</span>
      </div>
    </div>
  );
};
