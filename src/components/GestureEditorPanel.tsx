import React, { useMemo, useRef, useState } from 'react';
import {
  Check,
  Clock,
  Compass,
  Minus,
  Pencil,
  Pentagon,
  Plus,
  RotateCcw,
  Ruler,
  Shapes,
  Trash2,
  X,
} from 'lucide-react';
import {
  GESTURE_ACTION_LIST,
  GESTURE_ACTION_META,
  GesturePoint,
  GesturePointMark,
  GestureSelectTarget,
  GestureStroke,
  GestureStrokeRule,
  GestureTemplate,
  GestureToolAction,
  SELECT_TARGET_META,
  cycleSelectTarget,
  defaultStrokeRule,
  formatDurationBadge,
  getGestureStrokeColor,
  strokeDurationMs,
  strokeLength,
  strokesToNormalizedPreview,
  syncPointMarks,
} from '../engine/gestureEngine';

interface GestureEditorPanelProps {
  templates: GestureTemplate[];
  smartSnapAxis: boolean;
  onToggleSmartSnapAxis: () => void;
  onSaveTemplate: (template: GestureTemplate) => void;
  onToggleTemplateEnabled: (id: string) => void;
  onDeleteTemplate: (id: string) => void;
  onResetDefaults: () => void;
  onStartGestureMode: () => void;
  onClose: () => void;
}

function buildSvgPath(stroke: GestureStroke, size = 100): string {
  if (stroke.length < 2) return '';
  return stroke
    .map((p, i) => `${i === 0 ? 'M' : 'L'} ${(p.x * size).toFixed(1)} ${(p.y * size).toFixed(1)}`)
    .join(' ');
}

function getStrokeMidpointAndNormal(stroke: GestureStroke): {
  mid: { x: number; y: number };
  nx: number;
  ny: number;
} {
  if (stroke.length === 0) return { mid: { x: 0.5, y: 0.5 }, nx: 0, ny: -1 };
  const midIdx = Math.floor(stroke.length * 0.5);
  const a = stroke[Math.max(0, midIdx - 1)];
  const b = stroke[Math.min(stroke.length - 1, midIdx)];
  const mid = { x: (a.x + b.x) * 0.5, y: (a.y + b.y) * 0.5 };
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len = Math.hypot(dx, dy) || 1;
  return { mid, nx: -dy / len, ny: dx / len };
}

/** Compute dotted reference-axis lock guide along stroke start→end with perpendicular end ticks */
function getOrientAxisGuide(
  stroke: GestureStroke,
  w: number,
  h: number,
  extend = 10,
  tickHalf = 6
): { x1: number; y1: number; x2: number; y2: number; nx: number; ny: number; tickHalf: number } | null {
  if (stroke.length < 2) return null;
  const a = stroke[0];
  const b = stroke[stroke.length - 1];
  const ax = a.x * w;
  const ay = a.y * h;
  const bx = b.x * w;
  const by = b.y * h;
  const dx = bx - ax;
  const dy = by - ay;
  const len = Math.hypot(dx, dy);
  if (len < 2) return null;
  const ux = dx / len;
  const uy = dy / len;
  const nx = -uy;
  const ny = ux;
  return {
    x1: ax - ux * extend,
    y1: ay - uy * extend,
    x2: bx + ux * extend,
    y2: by + uy * extend,
    nx,
    ny,
    tickHalf,
  };
}

/** Mini SVG preview inside template list showing shape/length/time/mark cues */
const GesturePreviewSvg: React.FC<{ template: GestureTemplate; size?: number }> = ({
  template,
  size = 48,
}) => {
  const norm = strokesToNormalizedPreview(template.strokes);
  const marks = syncPointMarks(norm, template.pointMarks);
  const anyTimeRule = template.strokeRules.find((r) => r.timeMatters);

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 100 100"
      className="shrink-0 rounded-lg border border-white/10 bg-[#0f131b]"
    >
      {norm.map((stroke, idx) => {
        if (stroke.length < 2) return null;
        const d = buildSvgPath(stroke, 100);
        const color = getGestureStrokeColor(idx);
        const rule = template.strokeRules[idx];
        const shapeMatters = template.shapeMatters && (rule?.shapeMatters ?? true);
        const lengthMatters = rule?.lengthMatters ?? template.lengthMatters;
        const timeMatters = rule?.timeMatters ?? false;
        const orientMatters = rule?.orientationMatters ?? false;
        const orientGuide = orientMatters ? getOrientAxisGuide(stroke, 100, 100, 9, 5.5) : null;
        const { mid, nx, ny } = getStrokeMidpointAndNormal(stroke);
        const noteX = Math.max(22, Math.min(78, (mid.x + nx * 0.24) * 100));
        const noteY = Math.max(14, Math.min(86, (mid.y + ny * 0.24) * 100));

        return (
          <g key={idx}>
            {/* Shape Matters: dashed outline around stroke */}
            {shapeMatters && (
              <path
                d={d}
                fill="none"
                stroke="rgba(255,255,255,0.45)"
                strokeWidth={14}
                strokeDasharray="6 4"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            )}

            {/* Main stroke (dashed when shape does NOT matter!) */}
            <path
              d={d}
              fill="none"
              stroke={color}
              strokeWidth={lengthMatters ? 11 : 7}
              strokeDasharray={shapeMatters ? undefined : '8 6'}
              strokeLinecap="round"
              strokeLinejoin="round"
            />

            {/* Length Matters: dashed center line inside wide stroke */}
            {lengthMatters && (
              <path
                d={d}
                fill="none"
                stroke="#0f131b"
                strokeWidth={2.8}
                strokeDasharray="6 5"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            )}

            {/* Orientation Locked (0° tilt from reference line): dotted violet axis line + end lock ticks */}
            {orientGuide && (
              <g>
                <line
                  x1={orientGuide.x1}
                  y1={orientGuide.y1}
                  x2={orientGuide.x2}
                  y2={orientGuide.y2}
                  stroke="#c4b5fd"
                  strokeWidth={2.2}
                  strokeDasharray="2 4"
                  strokeLinecap="round"
                />
                <line
                  x1={orientGuide.x1 - orientGuide.nx * orientGuide.tickHalf}
                  y1={orientGuide.y1 - orientGuide.ny * orientGuide.tickHalf}
                  x2={orientGuide.x1 + orientGuide.nx * orientGuide.tickHalf}
                  y2={orientGuide.y1 + orientGuide.ny * orientGuide.tickHalf}
                  stroke="#a78bfa"
                  strokeWidth={2.2}
                  strokeLinecap="round"
                />
                <line
                  x1={orientGuide.x2 - orientGuide.nx * orientGuide.tickHalf}
                  y1={orientGuide.y2 - orientGuide.ny * orientGuide.tickHalf}
                  x2={orientGuide.x2 + orientGuide.nx * orientGuide.tickHalf}
                  y2={orientGuide.y2 + orientGuide.ny * orientGuide.tickHalf}
                  stroke="#a78bfa"
                  strokeWidth={2.2}
                  strokeLinecap="round"
                />
              </g>
            )}

            {/* Time Matters: connector line to note badge */}
            {timeMatters && (
              <g>
                <line
                  x1={mid.x * 100}
                  y1={mid.y * 100}
                  x2={noteX}
                  y2={noteY}
                  stroke="#fde68a"
                  strokeWidth={2}
                  strokeDasharray="3 2"
                />
                <rect
                  x={noteX - 18}
                  y={noteY - 7}
                  width={36}
                  height={14}
                  rx={4}
                  fill="#111827"
                  stroke="#fbbf24"
                  strokeWidth={1.5}
                />
                <text
                  x={noteX}
                  y={noteY + 3}
                  textAnchor="middle"
                  fontSize="8"
                  fontWeight="700"
                  fill="#fde68a"
                >
                  {formatDurationBadge(rule?.targetDurationMs)}
                </text>
              </g>
            )}
          </g>
        );
      })}

      {/* Marked points (only show marked ones in compact preview) */}
      {marks
        .filter((m) => m.selectTarget !== 'none')
        .map((m) => {
          const meta = SELECT_TARGET_META[m.selectTarget];
          const cx = m.position.x * 100;
          const cy = m.position.y * 100;
          return (
            <g key={m.id}>
              <circle cx={cx} cy={cy} r={8.5} fill={meta.color} stroke="#0f131b" strokeWidth={2} />
              <text
                x={cx}
                y={cy + 3}
                textAnchor="middle"
                fontSize="8.5"
                fontWeight="800"
                fill="#0b1017"
              >
                {meta.short}
              </text>
            </g>
          );
        })}

      {/* Subtle time dot fallback */}
      {anyTimeRule && null}
    </svg>
  );
};

interface EditingState {
  id: string;
  name: string;
  action: GestureToolAction;
  builtIn: boolean;
  kind?: GestureTemplate['kind'];
  description: string;
  shapeMatters: boolean;
  lengthMatters: boolean;
  timeMatters: boolean;
  orientationMatters: boolean;
  /** Normalized 0..1 strokes */
  strokes: GestureStroke[];
  strokeRules: GestureStrokeRule[];
  pointMarks: GesturePointMark[];
  selectedStrokeIdx: number;
  selectedPointId: string | null;
  padMode: 'draw' | 'line' | 'polygon' | 'mark';
}

export const GestureEditorPanel: React.FC<GestureEditorPanelProps> = ({
  templates,
  smartSnapAxis,
  onToggleSmartSnapAxis,
  onSaveTemplate,
  onToggleTemplateEnabled,
  onDeleteTemplate,
  onResetDefaults,
  onStartGestureMode,
  onClose,
}) => {
  const [editing, setEditing] = useState<EditingState | null>(null);
  const [liveStroke, setLiveStroke] = useState<GestureStroke>([]);
  const [polyDraft, setPolyDraft] = useState<GestureStroke>([]);
  const [polyHover, setPolyHover] = useState<GesturePoint | null>(null);

  const padSvgRef = useRef<SVGSVGElement | null>(null);
  const drawActiveRef = useRef(false);
  const pointerIdRef = useRef<number | null>(null);
  const strokeStartTimeRef = useRef<number>(0);
  const curStrokeRef = useRef<GestureStroke>([]);

  const padSize = useMemo(() => ({ w: 280, h: 170 }), []);

  const openCreateForm = () => {
    setPolyDraft([]);
    setPolyHover(null);
    setLiveStroke([]);
    setEditing({
      id: `custom-${Date.now()}`,
      name: 'Gesture Baru',
      action: 'extrude',
      builtIn: false,
      description: 'Gesture kustom pengguna',
      shapeMatters: true,
      lengthMatters: false,
      timeMatters: false,
      orientationMatters: false,
      strokes: [],
      strokeRules: [],
      pointMarks: [],
      selectedStrokeIdx: 0,
      selectedPointId: null,
      padMode: 'draw',
    });
  };

  const openEditForm = (tpl: GestureTemplate) => {
    setPolyDraft([]);
    setPolyHover(null);
    setLiveStroke([]);
    const norm = strokesToNormalizedPreview(tpl.strokes);
    const rules = norm.map((_, idx) => ({
      ...defaultStrokeRule(),
      ...(tpl.strokeRules[idx] ?? {}),
    }));
    const marks = syncPointMarks(norm, tpl.pointMarks ?? []);
    const anyOrient = rules.some((r) => r.orientationMatters);
    setEditing({
      id: tpl.id,
      name: tpl.name,
      action: tpl.action,
      builtIn: tpl.builtIn,
      kind: tpl.kind,
      description: tpl.description,
      shapeMatters: tpl.shapeMatters ?? true,
      lengthMatters: tpl.lengthMatters ?? false,
      timeMatters: tpl.timeMatters ?? false,
      orientationMatters: anyOrient || (tpl.orientationMatters ?? !tpl.rotationInvariant),
      strokes: norm,
      strokeRules: rules,
      pointMarks: marks,
      selectedStrokeIdx: 0,
      selectedPointId: marks.find((m) => m.kind === 'crossing')?.id ?? marks[0]?.id ?? null,
      padMode: norm.length > 0 ? 'mark' : 'draw',
    });
  };

  const toNormPoint = (e: React.PointerEvent<SVGSVGElement>): GesturePoint => {
    const rect = e.currentTarget.getBoundingClientRect();
    const x = Math.max(0.02, Math.min(0.98, (e.clientX - rect.left) / Math.max(1, rect.width)));
    const y = Math.max(0.02, Math.min(0.98, (e.clientY - rect.top) / Math.max(1, rect.height)));
    const t = Math.max(0, Math.round(performance.now() - strokeStartTimeRef.current));
    return { x, y, t };
  };

  const commitNewStroke = (finished: GestureStroke, rectW: number, rectH: number) => {
    if (finished.length < 2 || strokeLength(finished) < 0.04) return;
    const recordedPx = Math.round(
      finished.reduce((acc, p, i) => {
        if (i === 0) return 0;
        const prev = finished[i - 1];
        return acc + Math.hypot((p.x - prev.x) * rectW, (p.y - prev.y) * rectH);
      }, 0)
    );
    const recordedMs = Math.max(80, Math.round(strokeDurationMs(finished)));

    setEditing((prev) => {
      if (!prev) return null;
      const nextStrokes = [...prev.strokes, finished];
      const nextRule: GestureStrokeRule = {
        ...defaultStrokeRule(),
        shapeMatters: prev.shapeMatters,
        lengthMatters: prev.lengthMatters,
        targetLengthPx: Math.max(24, recordedPx),
        timeMatters: prev.timeMatters,
        targetDurationMs: recordedMs,
        orientationMatters: prev.orientationMatters,
      };
      const nextRules = [...prev.strokeRules, nextRule];
      const nextMarks = syncPointMarks(nextStrokes, prev.pointMarks);
      return {
        ...prev,
        strokes: nextStrokes,
        strokeRules: nextRules,
        pointMarks: nextMarks,
        selectedStrokeIdx: nextStrokes.length - 1,
        selectedPointId: nextMarks.find((m) => m.kind === 'crossing')?.id ?? prev.selectedPointId,
      };
    });
  };

  const commitPolygonDraft = (closeShape: boolean) => {
    if (polyDraft.length < (closeShape ? 3 : 2)) return;
    const rect = padSvgRef.current?.getBoundingClientRect();
    const w = rect?.width ?? padSize.w;
    const h = rect?.height ?? padSize.h;
    const finalPts = closeShape ? [...polyDraft, { ...polyDraft[0], t: (polyDraft[polyDraft.length - 1].t ?? 0) + 120 }] : [...polyDraft];
    commitNewStroke(finalPts, w, h);
    setPolyDraft([]);
    setPolyHover(null);
  };

  const handlePadDown = (e: React.PointerEvent<SVGSVGElement>) => {
    if (!editing || editing.padMode === 'mark') return;
    e.preventDefault();
    e.stopPropagation();

    if (editing.padMode === 'polygon') {
      const pt = toNormPoint(e);
      if (polyDraft.length === 0) {
        strokeStartTimeRef.current = performance.now();
        pt.t = 0;
        setPolyDraft([pt]);
        setPolyHover(pt);
        return;
      }
      // Auto-close polygon when tapping near the first vertex with >= 3 points
      if (polyDraft.length >= 3 && Math.hypot(pt.x - polyDraft[0].x, pt.y - polyDraft[0].y) < 0.075) {
        commitPolygonDraft(true);
        return;
      }
      const next = [...polyDraft, pt];
      setPolyDraft(next);
      setPolyHover(pt);
      return;
    }

    strokeStartTimeRef.current = performance.now();
    const pt = toNormPoint(e);
    drawActiveRef.current = true;
    pointerIdRef.current = e.pointerId;
    curStrokeRef.current = editing.padMode === 'line' ? [pt, pt] : [pt];
    setLiveStroke(editing.padMode === 'line' ? [pt, pt] : [pt]);
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Ignore
    }
  };

  const handlePadMove = (e: React.PointerEvent<SVGSVGElement>) => {
    if (!editing || editing.padMode === 'mark') return;

    if (editing.padMode === 'polygon') {
      if (polyDraft.length > 0) {
        setPolyHover(toNormPoint(e));
      }
      return;
    }

    if (!drawActiveRef.current || pointerIdRef.current !== e.pointerId) return;
    e.preventDefault();
    e.stopPropagation();
    const pt = toNormPoint(e);
    const cur = curStrokeRef.current;

    if (editing.padMode === 'line') {
      curStrokeRef.current = [cur[0], pt];
      setLiveStroke([cur[0], pt]);
      return;
    }

    const prev = cur[cur.length - 1];
    if (prev && Math.hypot(pt.x - prev.x, pt.y - prev.y) < 0.012) return;
    cur.push(pt);
    setLiveStroke([...cur]);
  };

  const handlePadUp = (e: React.PointerEvent<SVGSVGElement>) => {
    if (!editing || editing.padMode === 'polygon' || !drawActiveRef.current || pointerIdRef.current !== e.pointerId) return;
    e.preventDefault();
    e.stopPropagation();
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // Ignore
    }
    const finished = curStrokeRef.current;
    curStrokeRef.current = [];
    drawActiveRef.current = false;
    pointerIdRef.current = null;
    setLiveStroke([]);

    const rect = e.currentTarget.getBoundingClientRect();
    commitNewStroke(finished, rect.width, rect.height);
  };

  const updateStrokeRule = (idx: number, patch: Partial<GestureStrokeRule>) => {
    setEditing((prev) => {
      if (!prev) return null;
      const nextRules = prev.strokeRules.map((r, i) => (i === idx ? { ...r, ...patch } : r));
      // Sync top-level convenience flags
      const anyShape = nextRules.some((r) => r.shapeMatters);
      const anyLen = nextRules.some((r) => r.lengthMatters);
      const anyTime = nextRules.some((r) => r.timeMatters);
      const anyOrient = nextRules.some((r) => r.orientationMatters);
      return {
        ...prev,
        strokeRules: nextRules,
        shapeMatters: patch.shapeMatters !== undefined ? anyShape : prev.shapeMatters,
        lengthMatters: patch.lengthMatters !== undefined ? anyLen : prev.lengthMatters,
        timeMatters: patch.timeMatters !== undefined ? anyTime : prev.timeMatters,
        orientationMatters:
          patch.orientationMatters !== undefined ? anyOrient : prev.orientationMatters,
      };
    });
  };

  const updatePointMark = (id: string, patch: Partial<GesturePointMark>) => {
    setEditing((prev) => {
      if (!prev) return null;
      return {
        ...prev,
        pointMarks: prev.pointMarks.map((m) => (m.id === id ? { ...m, ...patch } : m)),
      };
    });
  };

  const handleSave = () => {
    if (!editing || editing.strokes.length === 0) return;
    const cleanName = editing.name.trim() || GESTURE_ACTION_META[editing.action].label;
    const syncedMarks = syncPointMarks(editing.strokes, editing.pointMarks);
    const anyShape = editing.shapeMatters && editing.strokeRules.some((r) => r.shapeMatters);
    const anyLen = editing.strokeRules.some((r) => r.lengthMatters);
    const anyTime = editing.strokeRules.some((r) => r.timeMatters);
    const anyOrient = editing.strokeRules.some((r) => r.orientationMatters);

    onSaveTemplate({
      id: editing.id,
      name: cleanName,
      action: editing.action,
      enabled: true,
      builtIn: editing.builtIn,
      rotationInvariant: !anyOrient,
      shapeMatters: anyShape,
      lengthMatters: anyLen,
      timeMatters: anyTime,
      orientationMatters: anyOrient,
      kind: editing.builtIn ? editing.kind : undefined,
      description: editing.description || GESTURE_ACTION_META[editing.action].shortHint,
      strokes: editing.strokes,
      strokeRules: editing.strokeRules,
      pointMarks: syncedMarks,
    });
    setPolyDraft([]);
    setPolyHover(null);
    setEditing(null);
  };

  const selectedRule = editing ? editing.strokeRules[editing.selectedStrokeIdx] : null;
  const selectedPoint = editing?.selectedPointId
    ? editing.pointMarks.find((m) => m.id === editing.selectedPointId) ?? null
    : null;

  return (
    <div className="w-full px-3 py-2.5 bg-[#1c212b] border-t border-amber-400/40 max-h-[62vh] overflow-y-auto overscroll-contain">
      <div className="max-w-3xl mx-auto space-y-2.5">
        {/* Header */}
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0">
            <div className="text-xs font-bold text-amber-300">Gesture Editor</div>
            <div className="text-[10px] text-slate-400">
              Atur aturan Shape, Length, Time, Orientation & Mark otomatis
            </div>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={onStartGestureMode}
              className="min-h-[34px] rounded-lg bg-amber-400 px-2.5 text-[11px] font-bold text-slate-950"
            >
              Mulai
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Tutup Gesture Editor"
              className="min-w-[34px] min-h-[34px] rounded-lg bg-[#262b38] text-slate-300 flex items-center justify-center"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Smart Snap Axis Detection Toggle */}
        <div className="flex items-center justify-between gap-2 rounded-xl border border-white/10 bg-[#151923] px-3 py-2">
          <div className="flex items-center gap-2 min-w-0">
            <Compass className="w-4 h-4 text-amber-300 shrink-0" />
            <div className="min-w-0">
              <div className="text-xs font-semibold text-slate-100 truncate">
                Smart Snap Axis Detection
              </div>
              <div className="text-[10px] text-slate-400 truncate">
                Prediksi arah axis X / Y / Z / Normal saat menggambar
              </div>
            </div>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={smartSnapAxis}
            onClick={onToggleSmartSnapAxis}
            className={`relative h-6 w-11 shrink-0 rounded-full transition ${
              smartSnapAxis ? 'bg-amber-400' : 'bg-[#2a3040]'
            }`}
          >
            <span
              className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-all ${
                smartSnapAxis ? 'left-[22px]' : 'left-0.5'
              }`}
            />
          </button>
        </div>

        {editing ? (
          <div className="space-y-2.5 rounded-xl border border-white/10 bg-[#151923] p-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-bold text-slate-100">
                {editing.builtIn ? `Edit · ${editing.name}` : 'Rekam Gesture Baru'}
              </span>
              <button
                type="button"
                onClick={() => setEditing(null)}
                className="text-[11px] font-medium text-slate-400 hover:text-slate-200"
              >
                Batal
              </button>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <label className="space-y-1">
                <span className="text-[10px] font-semibold text-slate-400">Nama</span>
                <input
                  type="text"
                  value={editing.name}
                  onChange={(e) => setEditing((prev) => (prev ? { ...prev, name: e.target.value } : null))}
                  className="w-full min-h-[34px] rounded-lg border border-white/10 bg-[#0f131b] px-2.5 text-xs text-white focus:border-amber-400 focus:outline-none"
                />
              </label>

              <label className="space-y-1">
                <span className="text-[10px] font-semibold text-slate-400">Aksi Tool</span>
                <select
                  value={editing.action}
                  onChange={(e) =>
                    setEditing((prev) =>
                      prev ? { ...prev, action: e.target.value as GestureToolAction } : null
                    )
                  }
                  className="w-full min-h-[34px] rounded-lg border border-white/10 bg-[#0f131b] px-2 text-xs text-white focus:border-amber-400 focus:outline-none"
                >
                  {GESTURE_ACTION_LIST.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.label}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            {/* Global 4 Constraint Toggles: Shape, Length, Time, Orientation */}
            <div className="grid grid-cols-4 gap-1">
              <button
                type="button"
                onClick={() =>
                  setEditing((prev) => {
                    if (!prev) return null;
                    const nextVal = !prev.shapeMatters;
                    return {
                      ...prev,
                      shapeMatters: nextVal,
                      strokeRules: prev.strokeRules.map((r) => ({ ...r, shapeMatters: nextVal })),
                    };
                  })
                }
                className={`flex flex-col items-center justify-center rounded-lg border py-1.5 text-[10px] font-bold transition ${
                  editing.shapeMatters
                    ? 'border-amber-300/80 bg-amber-400/20 text-amber-200'
                    : 'border-white/10 bg-[#0f131b] text-slate-400'
                }`}
              >
                <Shapes className="w-3.5 h-3.5 mb-0.5" />
                <span>Shape</span>
              </button>

              <button
                type="button"
                onClick={() =>
                  setEditing((prev) => {
                    if (!prev) return null;
                    const nextVal = !prev.lengthMatters;
                    return {
                      ...prev,
                      lengthMatters: nextVal,
                      strokeRules: prev.strokeRules.map((r, i) =>
                        i === prev.selectedStrokeIdx ? { ...r, lengthMatters: nextVal } : r
                      ),
                    };
                  })
                }
                className={`flex flex-col items-center justify-center rounded-lg border py-1.5 text-[10px] font-bold transition ${
                  editing.lengthMatters
                    ? 'border-sky-300/80 bg-sky-400/20 text-sky-200'
                    : 'border-white/10 bg-[#0f131b] text-slate-400'
                }`}
              >
                <Ruler className="w-3.5 h-3.5 mb-0.5" />
                <span>Length</span>
              </button>

              <button
                type="button"
                onClick={() =>
                  setEditing((prev) => {
                    if (!prev) return null;
                    const nextVal = !prev.timeMatters;
                    return {
                      ...prev,
                      timeMatters: nextVal,
                      strokeRules: prev.strokeRules.map((r, i) =>
                        i === prev.selectedStrokeIdx ? { ...r, timeMatters: nextVal } : r
                      ),
                    };
                  })
                }
                className={`flex flex-col items-center justify-center rounded-lg border py-1.5 text-[10px] font-bold transition ${
                  editing.timeMatters
                    ? 'border-emerald-300/80 bg-emerald-400/20 text-emerald-200'
                    : 'border-white/10 bg-[#0f131b] text-slate-400'
                }`}
              >
                <Clock className="w-3.5 h-3.5 mb-0.5" />
                <span>Time</span>
              </button>

              <button
                type="button"
                onClick={() =>
                  setEditing((prev) => {
                    if (!prev) return null;
                    const nextVal = !prev.orientationMatters;
                    return {
                      ...prev,
                      orientationMatters: nextVal,
                      strokeRules: prev.strokeRules.map((r) => ({
                        ...r,
                        orientationMatters: nextVal,
                      })),
                    };
                  })
                }
                className={`flex flex-col items-center justify-center rounded-lg border py-1.5 text-[10px] font-bold transition ${
                  editing.orientationMatters
                    ? 'border-violet-300/80 bg-violet-400/20 text-violet-200'
                    : 'border-white/10 bg-[#0f131b] text-slate-400'
                }`}
              >
                <Compass className="w-3.5 h-3.5 mb-0.5" />
                <span>Orient</span>
              </button>
            </div>

            {/* Interactive SVG Pad: Bebas / Garis / Poligon / Mark */}
            <div className="space-y-1.5">
              <div className="flex flex-wrap items-center justify-between gap-1.5">
                <div className="inline-flex rounded-lg border border-white/10 bg-[#0f131b] p-0.5">
                  <button
                    type="button"
                    onClick={() => {
                      setPolyDraft([]);
                      setPolyHover(null);
                      setEditing((p) => (p ? { ...p, padMode: 'draw' } : null));
                    }}
                    className={`flex items-center gap-1 rounded-md px-2 py-1 text-[10px] font-bold ${
                      editing.padMode === 'draw'
                        ? 'bg-amber-400 text-slate-950'
                        : 'text-slate-400'
                    }`}
                  >
                    <Pencil className="w-2.5 h-2.5" />
                    <span>Bebas</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setPolyDraft([]);
                      setPolyHover(null);
                      setEditing((p) => (p ? { ...p, padMode: 'line' } : null));
                    }}
                    className={`flex items-center gap-1 rounded-md px-2 py-1 text-[10px] font-bold ${
                      editing.padMode === 'line'
                        ? 'bg-sky-400 text-slate-950'
                        : 'text-slate-400'
                    }`}
                  >
                    <Minus className="w-2.5 h-2.5" />
                    <span>Garis</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setEditing((p) => (p ? { ...p, padMode: 'polygon' } : null));
                    }}
                    className={`flex items-center gap-1 rounded-md px-2 py-1 text-[10px] font-bold ${
                      editing.padMode === 'polygon'
                        ? 'bg-violet-400 text-slate-950'
                        : 'text-slate-400'
                    }`}
                  >
                    <Pentagon className="w-2.5 h-2.5" />
                    <span>Poligon</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setPolyDraft([]);
                      setPolyHover(null);
                      setEditing((p) => (p ? { ...p, padMode: 'mark' } : null));
                    }}
                    className={`rounded-md px-2 py-1 text-[10px] font-bold ${
                      editing.padMode === 'mark'
                        ? 'bg-emerald-400 text-slate-950'
                        : 'text-slate-400'
                    }`}
                  >
                    Mark
                  </button>
                </div>

                <div className="flex items-center gap-1">
                  {editing.padMode === 'polygon' && polyDraft.length >= 2 && (
                    <>
                      <button
                        type="button"
                        onClick={() => commitPolygonDraft(false)}
                        className="flex min-h-[28px] items-center gap-1 rounded-md bg-violet-400/25 border border-violet-300/60 px-2 text-[10px] font-bold text-violet-100"
                      >
                        <Check className="w-3 h-3" />
                        <span>Selesai</span>
                      </button>
                      {polyDraft.length >= 3 && (
                        <button
                          type="button"
                          onClick={() => commitPolygonDraft(true)}
                          className="flex min-h-[28px] items-center gap-1 rounded-md bg-violet-400 px-2 text-[10px] font-bold text-slate-950"
                        >
                          <span>Tutup</span>
                        </button>
                      )}
                    </>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      if (polyDraft.length > 0) {
                        setPolyDraft((prev) => prev.slice(0, -1));
                        return;
                      }
                      setEditing((prev) => {
                        if (!prev || prev.strokes.length === 0) return prev;
                        const nextStrokes = prev.strokes.slice(0, -1);
                        const nextRules = prev.strokeRules.slice(0, -1);
                        const nextMarks = syncPointMarks(nextStrokes, prev.pointMarks);
                        return {
                          ...prev,
                          strokes: nextStrokes,
                          strokeRules: nextRules,
                          pointMarks: nextMarks,
                          selectedStrokeIdx: Math.max(0, nextStrokes.length - 1),
                          selectedPointId: null,
                        };
                      });
                    }}
                    disabled={editing.strokes.length === 0 && polyDraft.length === 0}
                    className="min-h-[28px] rounded-md bg-[#232836] px-2 text-[10px] font-semibold text-slate-200 disabled:opacity-40"
                  >
                    Undo
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setPolyDraft([]);
                      setPolyHover(null);
                      setEditing((prev) =>
                        prev
                          ? {
                              ...prev,
                              strokes: [],
                              strokeRules: [],
                              pointMarks: [],
                              selectedStrokeIdx: 0,
                              selectedPointId: null,
                              padMode: 'draw',
                            }
                          : null
                      );
                    }}
                    disabled={editing.strokes.length === 0 && polyDraft.length === 0}
                    className="min-h-[28px] rounded-md bg-[#232836] px-2 text-[10px] font-semibold text-rose-300 disabled:opacity-40"
                  >
                    Clear
                  </button>
                </div>
              </div>

              {editing.padMode === 'polygon' && (
                <div className="text-[9.5px] text-violet-200/85">
                  Ketuk beberapa titik untuk membuat poligon ({polyDraft.length} titik). Ketuk titik pertama saat ≥3 titik untuk menutup.
                </div>
              )}

              <svg
                ref={padSvgRef}
                viewBox={`0 0 ${padSize.w} ${padSize.h}`}
                onPointerDown={handlePadDown}
                onPointerMove={handlePadMove}
                onPointerUp={handlePadUp}
                onPointerCancel={handlePadUp}
                style={{ touchAction: 'none' }}
                className={`h-44 w-full rounded-xl border bg-[#0d1118] ${
                  editing.padMode === 'mark'
                    ? 'border-emerald-400/40 cursor-pointer'
                    : editing.padMode === 'polygon'
                    ? 'border-dashed border-violet-400/60 cursor-crosshair'
                    : editing.padMode === 'line'
                    ? 'border-dashed border-sky-400/60 cursor-crosshair'
                    : 'border-dashed border-amber-400/60 cursor-crosshair'
                }`}
              >
                {/* Subtle grid */}
                {[1, 2, 3, 4].map((i) => (
                  <line
                    key={`gx-${i}`}
                    x1={(padSize.w / 5) * i}
                    y1={0}
                    x2={(padSize.w / 5) * i}
                    y2={padSize.h}
                    stroke="rgba(255,255,255,0.045)"
                  />
                ))}
                {[1, 2, 3].map((i) => (
                  <line
                    key={`gy-${i}`}
                    x1={0}
                    y1={(padSize.h / 4) * i}
                    x2={padSize.w}
                    y2={(padSize.h / 4) * i}
                    stroke="rgba(255,255,255,0.045)"
                  />
                ))}

                {/* Committed strokes with Shape / Length / Time visual language */}
                {editing.strokes.map((stroke, idx) => {
                  if (stroke.length < 2) return null;
                  const d = stroke
                    .map(
                      (p, i) =>
                        `${i === 0 ? 'M' : 'L'} ${(p.x * padSize.w).toFixed(1)} ${(p.y * padSize.h).toFixed(1)}`
                    )
                    .join(' ');
                  const color = getGestureStrokeColor(idx);
                  const rule = editing.strokeRules[idx] ?? defaultStrokeRule();
                  const shapeMatters = editing.shapeMatters && rule.shapeMatters;
                  const isSel = editing.selectedStrokeIdx === idx;
                  const { mid, nx, ny } = getStrokeMidpointAndNormal(stroke);
                  const mx = mid.x * padSize.w;
                  const my = mid.y * padSize.h;
                  const noteX = Math.max(36, Math.min(padSize.w - 36, mx + nx * 42));
                  const noteY = Math.max(18, Math.min(padSize.h - 18, my + ny * 38));
                  const orientGuide = rule.orientationMatters
                    ? getOrientAxisGuide(stroke, padSize.w, padSize.h, 16, 7)
                    : null;
                  const lineMeta = SELECT_TARGET_META[rule.selectTarget];

                  return (
                    <g
                      key={idx}
                      onClick={(e) => {
                        if (editing.padMode === 'mark') {
                          e.stopPropagation();
                          setEditing((prev) =>
                            prev ? { ...prev, selectedStrokeIdx: idx } : null
                          );
                        }
                      }}
                    >
                      {/* Dashed Outline when Shape MATTERS */}
                      {shapeMatters && (
                        <path
                          d={d}
                          fill="none"
                          stroke={isSel ? 'rgba(254, 243, 199, 0.72)' : 'rgba(255,255,255,0.38)'}
                          strokeWidth={rule.lengthMatters ? 20 : 14}
                          strokeDasharray="6 5"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                        />
                      )}

                      {/* Main Gesture Line (dashed when Shape does NOT matter!) */}
                      <path
                        d={d}
                        fill="none"
                        stroke={color}
                        strokeWidth={rule.lengthMatters ? 13 : 6}
                        strokeDasharray={shapeMatters ? undefined : '9 7'}
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />

                      {/* Length Matters: dashed center line inside wide gesture line */}
                      {rule.lengthMatters && (
                        <path
                          d={d}
                          fill="none"
                          stroke="#0d1118"
                          strokeWidth={3}
                          strokeDasharray="7 5"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                        />
                      )}

                      {/* Orientation Locked (0° tilt from reference line): dotted violet axis line + lock end ticks */}
                      {orientGuide && (
                        <g>
                          <line
                            x1={orientGuide.x1}
                            y1={orientGuide.y1}
                            x2={orientGuide.x2}
                            y2={orientGuide.y2}
                            stroke="#c4b5fd"
                            strokeWidth={2}
                            strokeDasharray="2 5"
                            strokeLinecap="round"
                          />
                          <line
                            x1={orientGuide.x1 - orientGuide.nx * orientGuide.tickHalf}
                            y1={orientGuide.y1 - orientGuide.ny * orientGuide.tickHalf}
                            x2={orientGuide.x1 + orientGuide.nx * orientGuide.tickHalf}
                            y2={orientGuide.y1 + orientGuide.ny * orientGuide.tickHalf}
                            stroke="#a78bfa"
                            strokeWidth={2}
                            strokeLinecap="round"
                          />
                          <line
                            x1={orientGuide.x2 - orientGuide.nx * orientGuide.tickHalf}
                            y1={orientGuide.y2 - orientGuide.ny * orientGuide.tickHalf}
                            x2={orientGuide.x2 + orientGuide.nx * orientGuide.tickHalf}
                            y2={orientGuide.y2 + orientGuide.ny * orientGuide.tickHalf}
                            stroke="#a78bfa"
                            strokeWidth={2}
                            strokeLinecap="round"
                          />
                        </g>
                      )}

                      {/* Line Mark Badge (when stroke has explicit Face/Edge/Vertex target) */}
                      {rule.selectTarget !== 'none' && (
                        <g>
                          <rect
                            x={mx - 12}
                            y={my - 9}
                            width={24}
                            height={18}
                            rx={5}
                            fill={lineMeta.color}
                            stroke="#0d1118"
                            strokeWidth={1.5}
                          />
                          <text
                            x={mx}
                            y={my + 3.5}
                            textAnchor="middle"
                            fontSize="9"
                            fontWeight="800"
                            fill="#0b1017"
                          >
                            {lineMeta.short}
                          </text>
                        </g>
                      )}

                      {/* Time Matters: duration note + connector line to marked stroke */}
                      {rule.timeMatters && (
                        <g>
                          <line
                            x1={mx}
                            y1={my}
                            x2={noteX}
                            y2={noteY}
                            stroke="#fde68a"
                            strokeWidth={1.6}
                            strokeDasharray="4 3"
                          />
                          <circle cx={mx} cy={my} r={3} fill="#fde68a" />
                          <rect
                            x={noteX - 28}
                            y={noteY - 10}
                            width={56}
                            height={20}
                            rx={6}
                            fill="#111827"
                            stroke="#fbbf24"
                            strokeWidth={1.4}
                          />
                          <text
                            x={noteX}
                            y={noteY + 3.5}
                            textAnchor="middle"
                            fontSize="10"
                            fontWeight="700"
                            fill="#fde68a"
                          >
                            {formatDurationBadge(rule.targetDurationMs)}
                          </text>
                        </g>
                      )}
                    </g>
                  );
                })}

                {/* Active drawing stroke preview (freehand or straight line) */}
                {liveStroke.length >= 2 && (
                  <path
                    d={liveStroke
                      .map(
                        (p, i) =>
                          `${i === 0 ? 'M' : 'L'} ${(p.x * padSize.w).toFixed(1)} ${(p.y * padSize.h).toFixed(1)}`
                      )
                      .join(' ')}
                    fill="none"
                    stroke={getGestureStrokeColor(editing.strokes.length)}
                    strokeWidth={5}
                    strokeDasharray={editing.shapeMatters ? undefined : '8 6'}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                )}

                {/* Active polygon draft preview */}
                {editing.padMode === 'polygon' && polyDraft.length > 0 && (
                  <g>
                    {polyDraft.length >= 2 && (
                      <path
                        d={polyDraft
                          .map(
                            (p, i) =>
                              `${i === 0 ? 'M' : 'L'} ${(p.x * padSize.w).toFixed(1)} ${(p.y * padSize.h).toFixed(1)}`
                          )
                          .join(' ')}
                        fill="none"
                        stroke={getGestureStrokeColor(editing.strokes.length)}
                        strokeWidth={4.5}
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />
                    )}
                    {polyHover && (
                      <line
                        x1={polyDraft[polyDraft.length - 1].x * padSize.w}
                        y1={polyDraft[polyDraft.length - 1].y * padSize.h}
                        x2={polyHover.x * padSize.w}
                        y2={polyHover.y * padSize.h}
                        stroke="#c4b5fd"
                        strokeWidth={2}
                        strokeDasharray="5 4"
                      />
                    )}
                    {polyDraft.map((p, i) => (
                      <g key={`poly-${i}`}>
                        <circle
                          cx={p.x * padSize.w}
                          cy={p.y * padSize.h}
                          r={i === 0 && polyDraft.length >= 3 ? 9 : 5.5}
                          fill={i === 0 ? '#a78bfa' : getGestureStrokeColor(editing.strokes.length)}
                          stroke="#0d1118"
                          strokeWidth={1.6}
                        />
                        {i === 0 && polyDraft.length >= 3 && (
                          <circle
                            cx={p.x * padSize.w}
                            cy={p.y * padSize.h}
                            r={13}
                            fill="none"
                            stroke="#c4b5fd"
                            strokeWidth={1.4}
                            strokeDasharray="3 2"
                          />
                        )}
                      </g>
                    ))}
                  </g>
                )}

                {/* Automatic Point Marks: stroke starts, ends, AND crossing intersections! */}
                {editing.pointMarks.map((m) => {
                  const px = m.position.x * padSize.w;
                  const py = m.position.y * padSize.h;
                  const meta = SELECT_TARGET_META[m.selectTarget];
                  const isSel = editing.selectedPointId === m.id;
                  const isCrossing = m.kind === 'crossing';
                  return (
                    <g
                      key={m.id}
                      onClick={(e) => {
                        e.stopPropagation();
                        setEditing((prev) => {
                          if (!prev) return null;
                          if (prev.selectedPointId === m.id) {
                            const nextTarget = cycleSelectTarget(m.selectTarget);
                            return {
                              ...prev,
                              pointMarks: prev.pointMarks.map((pm) =>
                                pm.id === m.id ? { ...pm, selectTarget: nextTarget } : pm
                              ),
                            };
                          }
                          return { ...prev, selectedPointId: m.id, padMode: 'mark' };
                        });
                      }}
                      className="cursor-pointer"
                    >
                      {isCrossing ? (
                        <polygon
                          points={`${px},${py - 11} ${px + 11},${py} ${px},${py + 11} ${px - 11},${py}`}
                          fill={m.selectTarget === 'none' ? '#1e293b' : meta.color}
                          stroke={isSel ? '#fef08a' : '#ffffff'}
                          strokeWidth={isSel ? 2.4 : 1.5}
                        />
                      ) : (
                        <circle
                          cx={px}
                          cy={py}
                          r={isSel ? 10 : 8}
                          fill={m.selectTarget === 'none' ? '#1e293b' : meta.color}
                          stroke={isSel ? '#fef08a' : getGestureStrokeColor(m.strokeIndex)}
                          strokeWidth={isSel ? 2.4 : 1.6}
                        />
                      )}
                      <text
                        x={px}
                        y={py + 3.2}
                        textAnchor="middle"
                        fontSize="8.5"
                        fontWeight="800"
                        fill={m.selectTarget === 'none' ? '#cbd5e1' : '#0b1017'}
                      >
                        {m.selectTarget === 'none'
                          ? isCrossing
                            ? '×'
                            : m.kind === 'stroke-start'
                            ? 'S'
                            : 'E'
                          : meta.short}
                      </text>
                    </g>
                  );
                })}
              </svg>

              {/* Selected Stroke (Line) Rule Inspector */}
              {editing.strokes.length > 0 && (
                <div className="space-y-1.5 rounded-lg border border-white/10 bg-[#0f131b] p-2">
                  <div className="flex items-center gap-1 overflow-x-auto no-scrollbar">
                    <span className="text-[10px] font-semibold text-slate-400 mr-1 shrink-0">
                      Garis:
                    </span>
                    {editing.strokes.map((_, idx) => (
                      <button
                        key={idx}
                        type="button"
                        onClick={() =>
                          setEditing((prev) =>
                            prev ? { ...prev, selectedStrokeIdx: idx } : null
                          )
                        }
                        className={`flex items-center gap-1 rounded-md border px-2 py-0.5 text-[10px] font-bold shrink-0 ${
                          editing.selectedStrokeIdx === idx
                            ? 'border-amber-300 bg-amber-400/20 text-amber-100'
                            : 'border-white/10 bg-[#1a202c] text-slate-300'
                        }`}
                      >
                        <span
                          className="h-2 w-2 rounded-full"
                          style={{ backgroundColor: getGestureStrokeColor(idx) }}
                        />
                        G{idx + 1}
                      </button>
                    ))}
                  </div>

                  {selectedRule && (
                    <div className="space-y-1.5 pt-1 border-t border-white/[0.06]">
                      <div className="flex flex-wrap items-center gap-1">
                        <button
                          type="button"
                          onClick={() =>
                            updateStrokeRule(editing.selectedStrokeIdx, {
                              shapeMatters: !selectedRule.shapeMatters,
                            })
                          }
                          className={`rounded-md border px-2 py-0.5 text-[10px] font-bold ${
                            selectedRule.shapeMatters
                              ? 'border-amber-300/70 bg-amber-400/15 text-amber-200'
                              : 'border-white/10 bg-[#1a202c] text-slate-400'
                          }`}
                        >
                          Shape: {selectedRule.shapeMatters ? 'Ya' : 'Dash'}
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            updateStrokeRule(editing.selectedStrokeIdx, {
                              lengthMatters: !selectedRule.lengthMatters,
                            })
                          }
                          className={`rounded-md border px-2 py-0.5 text-[10px] font-bold ${
                            selectedRule.lengthMatters
                              ? 'border-sky-300/70 bg-sky-400/15 text-sky-200'
                              : 'border-white/10 bg-[#1a202c] text-slate-400'
                          }`}
                        >
                          Length: {selectedRule.lengthMatters ? 'Ya' : 'Bebas'}
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            updateStrokeRule(editing.selectedStrokeIdx, {
                              timeMatters: !selectedRule.timeMatters,
                            })
                          }
                          className={`rounded-md border px-2 py-0.5 text-[10px] font-bold ${
                            selectedRule.timeMatters
                              ? 'border-emerald-300/70 bg-emerald-400/15 text-emerald-200'
                              : 'border-white/10 bg-[#1a202c] text-slate-400'
                          }`}
                        >
                          Time: {selectedRule.timeMatters ? formatDurationBadge(selectedRule.targetDurationMs) : 'Bebas'}
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            updateStrokeRule(editing.selectedStrokeIdx, {
                              orientationMatters: !selectedRule.orientationMatters,
                            })
                          }
                          className={`rounded-md border px-2 py-0.5 text-[10px] font-bold ${
                            selectedRule.orientationMatters
                              ? 'border-violet-300/70 bg-violet-400/20 text-violet-200'
                              : 'border-white/10 bg-[#1a202c] text-slate-400'
                          }`}
                        >
                          Orient: {selectedRule.orientationMatters ? '0°' : 'Bebas'}
                        </button>
                      </div>

                      {selectedRule.lengthMatters && (
                        <label className="flex items-center gap-2 text-[10px] text-slate-300">
                          <span className="w-16 shrink-0">Panjang</span>
                          <input
                            type="range"
                            min={30}
                            max={280}
                            step={5}
                            value={selectedRule.targetLengthPx ?? 110}
                            onChange={(e) =>
                              updateStrokeRule(editing.selectedStrokeIdx, {
                                targetLengthPx: Number(e.target.value),
                              })
                            }
                            className="touch-slider flex-1"
                          />
                          <span className="w-12 text-right font-mono">
                            {selectedRule.targetLengthPx ?? 110}px
                          </span>
                        </label>
                      )}

                      {selectedRule.timeMatters && (
                        <label className="flex items-center gap-2 text-[10px] text-slate-300">
                          <span className="w-16 shrink-0">Waktu</span>
                          <input
                            type="range"
                            min={100}
                            max={2500}
                            step={50}
                            value={selectedRule.targetDurationMs ?? 400}
                            onChange={(e) =>
                              updateStrokeRule(editing.selectedStrokeIdx, {
                                targetDurationMs: Number(e.target.value),
                              })
                            }
                            className="touch-slider flex-1"
                          />
                          <span className="w-12 text-right font-mono">
                            {formatDurationBadge(selectedRule.targetDurationMs)}
                          </span>
                        </label>
                      )}

                      {selectedRule.orientationMatters && (
                        <div className="flex items-center gap-1.5 text-[9.5px] text-violet-200/90">
                          <span className="inline-block w-5 border-t-2 border-dotted border-violet-300 shrink-0" />
                          <span>Terkunci 0° dari garis referensi (tanpa perubahan kemiringan)</span>
                        </div>
                      )}

                      {/* Explicit Line Mark (e.g., Loop Cut = Edge) */}
                      <div className="flex items-center justify-between gap-2 pt-0.5">
                        <span className="text-[10px] font-semibold text-slate-400">
                          Mark Garis
                        </span>
                        <div className="flex items-center gap-1">
                          {(['none', 'face', 'edge', 'vertex'] as GestureSelectTarget[]).map((t) => {
                            const meta = SELECT_TARGET_META[t];
                            const active = selectedRule.selectTarget === t;
                            return (
                              <button
                                key={t}
                                type="button"
                                onClick={() =>
                                  updateStrokeRule(editing.selectedStrokeIdx, { selectTarget: t })
                                }
                                className={`rounded-md border px-1.5 py-0.5 text-[10px] font-bold ${
                                  active
                                    ? 'text-slate-950 border-white/50'
                                    : 'border-white/10 bg-[#1a202c] text-slate-300'
                                }`}
                                style={active ? { backgroundColor: meta.color } : undefined}
                              >
                                {t === 'none' ? '—' : meta.label}
                              </button>
                            );
                          })}
                          {selectedRule.selectTarget !== 'none' && (
                            <button
                              type="button"
                              onClick={() =>
                                updateStrokeRule(editing.selectedStrokeIdx, {
                                  required: !selectedRule.required,
                                })
                              }
                              className={`rounded-md border px-1.5 py-0.5 text-[10px] font-bold ${
                                selectedRule.required
                                  ? 'border-rose-400 bg-rose-500/25 text-rose-200'
                                  : 'border-white/10 bg-[#1a202c] text-slate-400'
                              }`}
                            >
                              Wajib
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* Selected Point Mark Inspector (includes auto crossing points!) */}
              {selectedPoint && (
                <div className="flex items-center justify-between gap-2 rounded-lg border border-white/10 bg-[#0f131b] px-2 py-1.5">
                  <div className="min-w-0">
                    <div className="text-[10px] font-bold text-slate-100 truncate">
                      {selectedPoint.kind === 'crossing'
                        ? `Titik Silang (G${selectedPoint.strokeIndex + 1}×G${(selectedPoint.secondStrokeIndex ?? 0) + 1})`
                        : selectedPoint.kind === 'stroke-start'
                        ? `Titik Awal G${selectedPoint.strokeIndex + 1}`
                        : `Titik Akhir G${selectedPoint.strokeIndex + 1}`}
                    </div>
                    <div className="text-[9px] text-slate-400">
                      Ketuk titik di kanvas atau pilih target seleksi
                    </div>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    {(['none', 'face', 'edge', 'vertex'] as GestureSelectTarget[]).map((t) => {
                      const meta = SELECT_TARGET_META[t];
                      const active = selectedPoint.selectTarget === t;
                      return (
                        <button
                          key={t}
                          type="button"
                          onClick={() => updatePointMark(selectedPoint.id, { selectTarget: t })}
                          className={`rounded-md border px-1.5 py-0.5 text-[10px] font-bold ${
                            active
                              ? 'text-slate-950 border-white/50'
                              : 'border-white/10 bg-[#1a202c] text-slate-300'
                          }`}
                          style={active ? { backgroundColor: meta.color } : undefined}
                        >
                          {t === 'none' ? '—' : meta.short}
                        </button>
                      );
                    })}
                    {selectedPoint.selectTarget !== 'none' && (
                      <button
                        type="button"
                        onClick={() =>
                          updatePointMark(selectedPoint.id, {
                            required: !selectedPoint.required,
                          })
                        }
                        className={`rounded-md border px-1.5 py-0.5 text-[10px] font-bold ${
                          selectedPoint.required
                            ? 'border-rose-400 bg-rose-500/25 text-rose-200'
                            : 'border-white/10 bg-[#1a202c] text-slate-400'
                        }`}
                      >
                        Wajib
                      </button>
                    )}
                  </div>
                </div>
              )}
            </div>

            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setEditing(null)}
                className="flex-1 min-h-[38px] rounded-lg bg-[#262b38] text-xs font-semibold text-slate-200"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={handleSave}
                disabled={editing.strokes.length === 0}
                className="flex-1 min-h-[38px] rounded-lg bg-amber-400 text-xs font-bold text-slate-950 disabled:opacity-40"
              >
                Simpan Gesture
              </button>
            </div>
          </div>
        ) : (
          /* Template List View */
          <div className="space-y-2">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={openCreateForm}
                className="flex flex-1 min-h-[36px] items-center justify-center gap-1.5 rounded-lg border border-amber-400/50 bg-amber-400/15 text-xs font-semibold text-amber-200"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Tambah Gesture</span>
              </button>
              <button
                type="button"
                onClick={onResetDefaults}
                title="Reset ke template bawaan"
                className="flex min-h-[36px] items-center justify-center gap-1 rounded-lg border border-white/10 bg-[#252a35] px-2.5 text-[11px] font-semibold text-slate-300"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Reset</span>
              </button>
            </div>

            <div className="space-y-1.5">
              {templates.map((tpl) => {
                const meta = GESTURE_ACTION_META[tpl.action];
                const ptMarks = (tpl.pointMarks ?? []).filter((m) => m.selectTarget !== 'none');
                const lnMarks = (tpl.strokeRules ?? []).filter((r) => r.selectTarget !== 'none');
                return (
                  <div
                    key={tpl.id}
                    className={`flex items-center gap-2.5 rounded-xl border p-2 transition ${
                      tpl.enabled
                        ? 'border-white/10 bg-[#151923]'
                        : 'border-white/[0.04] bg-[#12161e] opacity-55'
                    }`}
                  >
                    <GesturePreviewSvg template={tpl} size={46} />

                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <span className="truncate text-xs font-bold text-slate-100">
                          {tpl.name}
                        </span>
                        <span
                          className="shrink-0 rounded px-1.5 py-[1px] text-[9px] font-bold text-slate-950"
                          style={{ backgroundColor: meta.color }}
                        >
                          {meta.label}
                        </span>
                      </div>
                      <div className="mt-1 flex flex-wrap items-center gap-1 text-[9px]">
                        <span
                          className={`rounded px-1 py-[1px] font-semibold ${
                            tpl.shapeMatters
                              ? 'bg-amber-400/20 text-amber-200'
                              : 'bg-slate-700/60 text-slate-300'
                          }`}
                        >
                          {tpl.shapeMatters ? 'Shape' : 'Shape Bebas'}
                        </span>
                        {tpl.lengthMatters && (
                          <span className="rounded bg-sky-400/20 px-1 py-[1px] font-semibold text-sky-200">
                            Length
                          </span>
                        )}
                        {tpl.timeMatters && (
                          <span className="rounded bg-emerald-400/20 px-1 py-[1px] font-semibold text-emerald-200">
                            Time
                          </span>
                        )}
                        <span
                          className={`rounded px-1 py-[1px] font-semibold ${
                            (tpl.strokeRules ?? []).some((r) => r.orientationMatters) ||
                            tpl.orientationMatters
                              ? 'bg-violet-400/20 text-violet-200'
                              : 'bg-white/10 text-slate-300'
                          }`}
                        >
                          {(tpl.strokeRules ?? []).some((r) => r.orientationMatters)
                            ? `Orient (${(tpl.strokeRules ?? []).filter((r) => r.orientationMatters).length})`
                            : tpl.orientationMatters
                            ? 'Orientasi'
                            : 'Arah Bebas'}
                        </span>
                        {ptMarks.map((m) => (
                          <span
                            key={m.id}
                            className="rounded px-1 py-[1px] font-bold text-slate-950"
                            style={{ backgroundColor: SELECT_TARGET_META[m.selectTarget].color }}
                          >
                            {m.kind === 'crossing' ? '×' : m.kind === 'stroke-start' ? 'S' : 'E'}→
                            {SELECT_TARGET_META[m.selectTarget].short}
                          </span>
                        ))}
                        {lnMarks.map((r, i) => (
                          <span
                            key={`ln-${i}`}
                            className="rounded px-1 py-[1px] font-bold text-slate-950"
                            style={{ backgroundColor: SELECT_TARGET_META[r.selectTarget].color }}
                          >
                            L→{SELECT_TARGET_META[r.selectTarget].short}
                          </span>
                        ))}
                      </div>
                    </div>

                    <div className="flex shrink-0 items-center gap-1">
                      <button
                        type="button"
                        onClick={() => onToggleTemplateEnabled(tpl.id)}
                        className={`min-h-[30px] rounded-lg px-2 text-[10px] font-bold ${
                          tpl.enabled
                            ? 'bg-emerald-500/20 text-emerald-300'
                            : 'bg-[#252a35] text-slate-400'
                        }`}
                      >
                        {tpl.enabled ? 'Aktif' : 'Mati'}
                      </button>
                      <button
                        type="button"
                        onClick={() => openEditForm(tpl)}
                        aria-label="Edit gesture"
                        className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#252a35] text-slate-200"
                      >
                        <Pencil className="h-3.5 w-3.5" />
                      </button>
                      {!tpl.builtIn && (
                        <button
                          type="button"
                          onClick={() => onDeleteTemplate(tpl.id)}
                          aria-label="Hapus gesture"
                          className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#252a35] text-rose-300"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
