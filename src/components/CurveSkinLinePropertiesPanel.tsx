import React, { useMemo } from 'react';
import {
  ArrowLeft,
  Box,
  CheckCircle2,
  GitCompareArrows,
  Minus,
  Plus,
  Waypoints,
} from 'lucide-react';
import type { CurveSkinLineMode, SceneObject } from '../engine/types';
import {
  CURVE_SKIN_PRIMITIVE_LABELS,
  findCurveSkinBridgeNeighbors,
  getCurveSkinSegmentWorldData,
} from '../engine/curveSkinEngine';

interface CurveSkinLinePropertiesPanelProps {
  skinObject: SceneObject;
  objects: SceneObject[];
  segmentId: string;
  onSelectSegment: (objectId: string, segId: string | null) => void;
  onBackToCurveSkin: () => void;
  onUpdateNodeRadius?: (objectId: string, nodeId: string, radius: number) => void;
  onChangeLineMode?: (objectId: string, segId: string, mode: CurveSkinLineMode) => void;
  onChangeBridgeLoopCuts?: (objectId: string, segId: string, loopCuts: number) => void;
  onEditBoundMesh?: (childObjId: string) => void;
}

/**
 * Dedicated Properties Panel for a single `curveSkin` line (segment), separated from the
 * parent `curveSkin` object properties panel. Includes the Mesh / Bridge mode switch and
 * bridge loop-cut count controls.
 */
export const CurveSkinLinePropertiesPanel: React.FC<CurveSkinLinePropertiesPanelProps> = ({
  skinObject,
  objects,
  segmentId,
  onSelectSegment,
  onBackToCurveSkin,
  onUpdateNodeRadius,
  onChangeLineMode,
  onChangeBridgeLoopCuts,
  onEditBoundMesh,
}) => {
  const sd = skinObject.curveSkinData;
  const segIndex = useMemo(() => {
    if (!sd) return -1;
    return sd.segments.findIndex((s) => s.id === segmentId);
  }, [sd, segmentId]);

  const seg = sd && segIndex >= 0 ? sd.segments[segIndex] : undefined;

  const segWorld = useMemo(() => {
    if (!seg) return null;
    return getCurveSkinSegmentWorldData(skinObject, seg.id, 24);
  }, [skinObject, seg]);

  const bridgeNeighbors = useMemo(() => {
    if (!seg) return {};
    return findCurveSkinBridgeNeighbors(objects, skinObject, seg.id);
  }, [objects, skinObject, seg]);

  if (!sd || !seg) {
    return (
      <div className="mx-auto w-full max-w-3xl space-y-2.5 p-3 text-center">
        <div className="text-xs text-slate-400">Garis tidak ditemukan pada curveSkin ini.</div>
        <button
          type="button"
          onClick={onBackToCurveSkin}
          className="min-h-[36px] rounded-lg border border-white/10 bg-[#252b36] px-3 text-xs font-semibold text-slate-200"
        >
          Kembali ke {skinObject.name}
        </button>
      </div>
    );
  }

  const nodeMap = new Map(sd.nodes.map((n) => [n.id, n]));
  const nodeA = nodeMap.get(seg.a);
  const nodeB = nodeMap.get(seg.b);
  const lineMode: CurveSkinLineMode = seg.lineMode === 'bridge' ? 'bridge' : 'mesh';
  const loopCuts = Math.max(0, Math.min(12, Math.round(seg.bridgeLoopCuts ?? 2)));

  const boundChild =
    objects.find(
      (o) =>
        o.curveSkinBinding?.curveSkinId === skinObject.id &&
        o.curveSkinBinding.segmentId === seg.id
    ) ??
    (seg.attachedObjectId
      ? objects.find((o) => o.id === seg.attachedObjectId)
      : undefined);

  const regularBoundChild = boundChild && !boundChild.curveSkinBinding?.isBridge ? boundChild : undefined;
  const bridgeChild = boundChild && boundChild.curveSkinBinding?.isBridge ? boundChild : undefined;

  const endALineIndex = bridgeNeighbors.endA
    ? sd.segments.findIndex((s) => s.id === bridgeNeighbors.endA!.segment.id)
    : -1;
  const endBLineIndex = bridgeNeighbors.endB
    ? sd.segments.findIndex((s) => s.id === bridgeNeighbors.endB!.segment.id)
    : -1;

  return (
    <div className="mx-auto w-full max-w-3xl space-y-2.5 pb-2">
      {/* Header */}
      <header className="flex items-center justify-between gap-2">
        <div className="min-w-0 flex items-center gap-2">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-amber-400/35 bg-amber-500/15 text-amber-200">
            <Waypoints className="h-4 w-4" />
          </div>
          <div className="min-w-0">
            <div className="truncate text-sm font-semibold text-slate-100">
              Line {segIndex + 1}
            </div>
            <div className="text-[10px] text-slate-400">
              Line Properties · {skinObject.name}
            </div>
          </div>
        </div>
        <button
          type="button"
          onClick={onBackToCurveSkin}
          className="flex min-h-[34px] shrink-0 items-center gap-1 rounded-lg border border-white/10 bg-[#252b36] px-2.5 text-[11px] font-semibold text-slate-200 active:scale-[0.98]"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          <span className="max-w-[96px] truncate">{skinObject.name}</span>
        </button>
      </header>

      {/* Quick Line Switcher */}
      <div className="flex gap-1.5 overflow-x-auto pb-0.5 no-scrollbar">
        {sd.segments.map((item, idx) => {
          const isSel = item.id === seg.id;
          const isBridgeSeg = item.lineMode === 'bridge';
          const hasBound = objects.some(
            (o) =>
              (o.curveSkinBinding?.curveSkinId === skinObject.id &&
                o.curveSkinBinding.segmentId === item.id) ||
              (item.attachedObjectId && o.id === item.attachedObjectId)
          );
          const dotCls = isBridgeSeg
            ? hasBound
              ? 'bg-cyan-400'
              : 'bg-cyan-400/40'
            : hasBound
              ? 'bg-emerald-400'
              : 'bg-slate-600';
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onSelectSegment(skinObject.id, item.id)}
              className={`flex min-h-[32px] shrink-0 items-center gap-1.5 rounded-lg border px-2.5 text-[11px] font-semibold transition-colors ${
                isSel
                  ? isBridgeSeg
                    ? 'border-cyan-400 bg-cyan-500/20 text-cyan-100'
                    : 'border-amber-400 bg-amber-400/20 text-amber-100'
                  : 'border-white/10 bg-[#171c25] text-slate-300'
              }`}
            >
              <span className={`h-1.5 w-1.5 rounded-full ${dotCls}`} />
              <span>Line {idx + 1}</span>
            </button>
          );
        })}
      </div>

      {/* Mode Switch: Mesh vs Bridge */}
      <section className="space-y-2.5 rounded-xl border border-white/10 bg-[#202530] p-3">
        <div className="flex items-center justify-between gap-2">
          <div className="text-xs font-semibold text-slate-100">Mode Line</div>
          <span
            className={`rounded-md border px-2 py-0.5 text-[10px] font-semibold ${
              lineMode === 'bridge'
                ? 'border-cyan-400/40 bg-cyan-500/15 text-cyan-200'
                : 'border-amber-400/40 bg-amber-500/15 text-amber-200'
            }`}
          >
            {lineMode === 'bridge' ? 'Bridge' : 'Mesh'}
          </span>
        </div>

        <div className="grid grid-cols-2 gap-1.5 rounded-xl border border-white/10 bg-[#11151d] p-1">
          <button
            type="button"
            onClick={() => onChangeLineMode?.(skinObject.id, seg.id, 'mesh')}
            className={`flex min-h-[40px] items-center justify-center gap-1.5 rounded-lg text-xs font-semibold transition-colors ${
              lineMode === 'mesh'
                ? 'bg-amber-400 text-slate-950 shadow-sm'
                : 'text-slate-300 hover:bg-white/5'
            }`}
          >
            <Box className="h-3.5 w-3.5" />
            <span>Mesh</span>
          </button>
          <button
            type="button"
            onClick={() => onChangeLineMode?.(skinObject.id, seg.id, 'bridge')}
            className={`flex min-h-[40px] items-center justify-center gap-1.5 rounded-lg text-xs font-semibold transition-colors ${
              lineMode === 'bridge'
                ? 'bg-cyan-400 text-slate-950 shadow-sm'
                : 'text-slate-300 hover:bg-white/5'
            }`}
          >
            <GitCompareArrows className="h-3.5 w-3.5" />
            <span>Bridge</span>
          </button>
        </div>

        {/* MESH MODE CONTENT */}
        {lineMode === 'mesh' && (
          <div className="space-y-2 pt-0.5">
            <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
              Mesh Ter-Bind
            </div>
            {regularBoundChild ? (
              <div className="flex items-center justify-between gap-2 rounded-lg border border-emerald-400/25 bg-emerald-500/10 px-2.5 py-2">
                <div className="min-w-0">
                  <div className="truncate text-xs font-semibold text-emerald-100">
                    {regularBoundChild.name}
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5 text-[10px] text-emerald-200/80">
                    <span>
                      {regularBoundChild.curveSkinBinding?.primitive
                        ? CURVE_SKIN_PRIMITIVE_LABELS[regularBoundChild.curveSkinBinding.primitive]
                        : seg.skinPrimitive
                          ? CURVE_SKIN_PRIMITIVE_LABELS[seg.skinPrimitive]
                          : 'Mesh'}
                    </span>
                    <span>·</span>
                    <span className="font-mono">{regularBoundChild.mesh.vertices.length} vert</span>
                    {regularBoundChild.curveSkinBinding?.bendToCurve && (
                      <>
                        <span>·</span>
                        <span className="font-semibold text-amber-200">Bend ON</span>
                      </>
                    )}
                    {(regularBoundChild.curveSkinBinding?.removedCapFaceIds?.length ?? 0) > 0 && (
                      <>
                        <span>·</span>
                        <span className="font-semibold text-cyan-200">
                          {regularBoundChild.curveSkinBinding!.removedCapFaceIds!.length} face dibuka
                        </span>
                      </>
                    )}
                  </div>
                </div>
                {onEditBoundMesh && (
                  <button
                    type="button"
                    onClick={() => onEditBoundMesh(regularBoundChild.id)}
                    className="min-h-[34px] shrink-0 rounded-lg border border-emerald-300/40 bg-emerald-400/20 px-2.5 text-[11px] font-semibold text-emerald-100 active:scale-[0.98]"
                  >
                    Edit Mesh
                  </button>
                )}
              </div>
            ) : (
              <div className="rounded-lg border border-dashed border-white/15 bg-[#11151d] px-2.5 py-2.5 text-[11px] text-slate-400">
                Belum ada mesh ter-bind — pilih bentuk dari Shelf Skin di sisi kanan bawah.
              </div>
            )}
          </div>
        )}

        {/* BRIDGE MODE CONTENT */}
        {lineMode === 'bridge' && (
          <div className="space-y-2.5 pt-0.5">
            <div className="grid grid-cols-2 gap-1.5">
              <div
                className={`rounded-lg border px-2.5 py-2 ${
                  bridgeNeighbors.endA
                    ? 'border-emerald-400/30 bg-emerald-500/10'
                    : 'border-amber-400/25 bg-amber-500/10'
                }`}
              >
                <div className="flex items-center gap-1 text-[10px] font-semibold text-slate-300">
                  <span
                    className={`h-1.5 w-1.5 rounded-full ${
                      bridgeNeighbors.endA ? 'bg-emerald-400' : 'bg-amber-400'
                    }`}
                  />
                  <span>Titik A</span>
                </div>
                <div className="mt-0.5 truncate text-[11px] font-semibold text-slate-100">
                  {bridgeNeighbors.endA
                    ? `${bridgeNeighbors.endA.object.name} (L${endALineIndex + 1})`
                    : 'Belum ada mesh'}
                </div>
              </div>
              <div
                className={`rounded-lg border px-2.5 py-2 ${
                  bridgeNeighbors.endB
                    ? 'border-emerald-400/30 bg-emerald-500/10'
                    : 'border-amber-400/25 bg-amber-500/10'
                }`}
              >
                <div className="flex items-center gap-1 text-[10px] font-semibold text-slate-300">
                  <span
                    className={`h-1.5 w-1.5 rounded-full ${
                      bridgeNeighbors.endB ? 'bg-emerald-400' : 'bg-amber-400'
                    }`}
                  />
                  <span>Titik B</span>
                </div>
                <div className="mt-0.5 truncate text-[11px] font-semibold text-slate-100">
                  {bridgeNeighbors.endB
                    ? `${bridgeNeighbors.endB.object.name} (L${endBLineIndex + 1})`
                    : 'Belum ada mesh'}
                </div>
              </div>
            </div>

            {/* Loop Cuts Control */}
            <div className="space-y-1.5 rounded-xl border border-cyan-400/25 bg-[#171c25] p-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-semibold text-cyan-100">
                  Loop Cut Bridge
                </span>
                <span className="font-mono text-xs font-bold text-cyan-300">
                  {loopCuts}
                </span>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() =>
                    onChangeBridgeLoopCuts?.(skinObject.id, seg.id, Math.max(0, loopCuts - 1))
                  }
                  disabled={loopCuts <= 0}
                  aria-label="Kurangi loop cut"
                  className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-white/10 bg-[#202530] text-slate-200 disabled:opacity-35"
                >
                  <Minus className="h-3.5 w-3.5" />
                </button>
                <input
                  type="range"
                  min={0}
                  max={12}
                  step={1}
                  value={loopCuts}
                  onChange={(e) =>
                    onChangeBridgeLoopCuts?.(skinObject.id, seg.id, Number(e.target.value))
                  }
                  className="touch-slider flex-1"
                />
                <button
                  type="button"
                  onClick={() =>
                    onChangeBridgeLoopCuts?.(skinObject.id, seg.id, Math.min(12, loopCuts + 1))
                  }
                  disabled={loopCuts >= 12}
                  aria-label="Tambah loop cut"
                  className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-white/10 bg-[#202530] text-slate-200 disabled:opacity-35"
                >
                  <Plus className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>

            {bridgeChild ? (
              <div className="flex items-center justify-between gap-2 rounded-lg border border-cyan-400/30 bg-cyan-500/10 px-2.5 py-2">
                <div className="flex min-w-0 items-center gap-2">
                  <CheckCircle2 className="h-4 w-4 shrink-0 text-cyan-300" />
                  <div className="min-w-0">
                    <div className="truncate text-xs font-semibold text-cyan-100">
                      Bridge Aktif · Face ujung dihapus otomatis
                    </div>
                    <div className="font-mono text-[10px] text-cyan-200/80">
                      {bridgeChild.mesh.vertices.length} vert · {bridgeChild.mesh.faces.length} face
                    </div>
                  </div>
                </div>
                {onEditBoundMesh && (
                  <button
                    type="button"
                    onClick={() => onEditBoundMesh(bridgeChild.id)}
                    className="min-h-[32px] shrink-0 rounded-lg border border-cyan-300/40 bg-cyan-400/20 px-2.5 text-[11px] font-semibold text-cyan-100 active:scale-[0.98]"
                  >
                    Edit
                  </button>
                )}
              </div>
            ) : (
              <div className="rounded-lg border border-dashed border-amber-400/30 bg-amber-500/5 px-2.5 py-2 text-[11px] leading-snug text-amber-200/90">
                Pasang mesh pada line yang terhubung di <strong>Titik A</strong> dan{' '}
                <strong>Titik B</strong> agar bridge dibuat otomatis dan face ujung keduanya dihapus.
              </div>
            )}
          </div>
        )}
      </section>

      {/* Geometry (Length & Taper Radius A/B) */}
      <section className="space-y-2 rounded-xl border border-white/10 bg-[#202530] p-3">
        <div className="flex items-center justify-between gap-2">
          <div className="text-xs font-semibold text-slate-100">Geometri Line</div>
          <span className="font-mono text-[11px] text-slate-300">
            Panjang {segWorld ? segWorld.length.toFixed(2) : '-'}
          </span>
        </div>
        <div className="space-y-1.5">
          {nodeA && (
            <label className="flex min-h-[32px] items-center gap-2 text-[11px] text-slate-300">
              <span className="w-20 shrink-0">Radius A</span>
              <input
                type="range"
                min={0.03}
                max={0.5}
                step={0.01}
                value={nodeA.radius ?? 0.13}
                onChange={(e) =>
                  onUpdateNodeRadius?.(skinObject.id, nodeA.id, Number(e.target.value))
                }
                className="touch-slider flex-1"
              />
              <span className="w-10 text-right font-mono text-[10px]">
                {(nodeA.radius ?? 0.13).toFixed(2)}
              </span>
            </label>
          )}
          {nodeB && (
            <label className="flex min-h-[32px] items-center gap-2 text-[11px] text-slate-300">
              <span className="w-20 shrink-0">Radius B</span>
              <input
                type="range"
                min={0.03}
                max={0.5}
                step={0.01}
                value={nodeB.radius ?? 0.13}
                onChange={(e) =>
                  onUpdateNodeRadius?.(skinObject.id, nodeB.id, Number(e.target.value))
                }
                className="touch-slider flex-1"
              />
              <span className="w-10 text-right font-mono text-[10px]">
                {(nodeB.radius ?? 0.13).toFixed(2)}
              </span>
            </label>
          )}
        </div>
        <p className="text-[10px] leading-snug text-slate-400">
          Untuk mode Bridge, face ujung yang saling menghadap pada kedua mesh akan dibuka otomatis tanpa merusak mesh aslinya.
        </p>
      </section>
    </div>
  );
};
