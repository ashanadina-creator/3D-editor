import React from 'react';
import { Box, Circle, Cone, Cylinder, Hexagon, Pill } from 'lucide-react';
import { CurveSkinPrimitiveType } from '../engine/types';
import { CURVE_SKIN_PRIMITIVE_LABELS } from '../engine/curveSkinEngine';

interface CurveSkinMeshShelfProps {
  hasSelectedSegment: boolean;
  activePrimitive?: CurveSkinPrimitiveType;
  onSelectPrimitive: (primitive: CurveSkinPrimitiveType) => void;
}

const SHELF_ITEMS: Array<{
  id: CurveSkinPrimitiveType;
  icon: React.ReactNode;
}> = [
  { id: 'cube', icon: <Box className="w-4 h-4" /> },
  { id: 'cylinder', icon: <Cylinder className="w-4 h-4" /> },
  { id: 'sphere', icon: <Circle className="w-4 h-4" /> },
  { id: 'capsule', icon: <Pill className="w-4 h-4" /> },
  { id: 'cone', icon: <Cone className="w-4 h-4" /> },
  { id: 'prism', icon: <Hexagon className="w-4 h-4" /> },
];

/**
 * Vertical "Shelf of Mesh" docked at bottom-right while editing `curveSkin`.
 * Tapping an item places that primitive centered & aligned along the selected stick segment.
 */
export const CurveSkinMeshShelf: React.FC<CurveSkinMeshShelfProps> = ({
  hasSelectedSegment,
  activePrimitive,
  onSelectPrimitive,
}) => {
  return (
    <div
      data-curveskin-shelf="true"
      onPointerDown={(e) => e.stopPropagation()}
      onPointerUp={(e) => e.stopPropagation()}
      onClick={(e) => e.stopPropagation()}
      className="pointer-events-auto absolute right-2 bottom-[76px] sm:bottom-[84px] z-[99980] flex flex-col items-center gap-1 rounded-2xl border border-amber-400/35 bg-[#0f141d]/[0.95] p-1.5 shadow-[0_12px_32px_rgba(0,0,0,0.62)]"
      aria-label="Shelf of Mesh"
    >
      <div className="text-[8px] font-bold uppercase tracking-wider text-amber-300/90 leading-none py-0.5 select-none">
        Skin
      </div>
      <div className="w-7 h-px bg-white/10" />
      <div className="flex flex-col gap-1">
        {SHELF_ITEMS.map((item) => {
          const isCurrent = activePrimitive === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onSelectPrimitive(item.id)}
              title={
                hasSelectedSegment
                  ? `Pasang ${CURVE_SKIN_PRIMITIVE_LABELS[item.id]} di tengah garis yang dipilih`
                  : `Pilih garis stick lalu pasang ${CURVE_SKIN_PRIMITIVE_LABELS[item.id]}`
              }
              className={`w-[50px] min-h-[44px] px-1 py-1 rounded-xl border flex flex-col items-center justify-center gap-0.5 transition-colors select-none ${
                isCurrent
                  ? 'bg-amber-400 text-slate-950 border-amber-200 font-semibold'
                  : hasSelectedSegment
                  ? 'bg-[#1c212b] text-slate-100 border-white/15 hover:bg-amber-500/20 hover:border-amber-400/50 hover:text-amber-100 active:bg-amber-400/30'
                  : 'bg-[#161a22] text-slate-400 border-white/10 hover:bg-[#1e232d] hover:text-slate-200'
              }`}
            >
              {item.icon}
              <span className="text-[9px] leading-none tracking-tight whitespace-nowrap">
                {CURVE_SKIN_PRIMITIVE_LABELS[item.id]}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
};
