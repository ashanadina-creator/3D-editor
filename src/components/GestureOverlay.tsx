import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Check, Compass, RotateCcw, X } from 'lucide-react';
import {
  GESTURE_ACTION_META,
  GestureAxisCandidate,
  GestureElementHit,
  GestureMatch,
  GesturePoint,
  GestureSelectTarget,
  GestureStroke,
  GestureTemplate,
  SmartSnapResult,
  computeStrokeCrossings,
  detectSmartSnapAxis,
  formatDurationBadge,
  getGestureStrokeColor,
  rankGestures,
  strokeDurationMs,
  strokeLength,
} from '../engine/gestureEngine';

export interface GestureFaceHit {
  objectId: string;
  faceId: number;
  worldPoint: [number, number, number];
  worldNormal: [number, number, number];
}

interface GestureOverlayProps {
  active: boolean;
  /** When true (e.g. Navigation Only mode), touch passes straight through to viewport without clearing strokes */
  suspended?: boolean;
  templates: GestureTemplate[];
  smartSnapAxis: boolean;
  onToggleSmartSnapAxis: () => void;
  onExit: () => void;
  onHitFaceAtPoint: (clientX: number, clientY: number) => GestureFaceHit | null;
  onHitElementAtPoint: (
    clientX: number,
    clientY: number,
    target: Exclude<GestureSelectTarget, 'none'>
  ) => GestureElementHit | null;
  onHitElementsAlongLine: (
    clientPoints: GesturePoint[],
    target: Exclude<GestureSelectTarget, 'none'>
  ) => GestureElementHit | null;
  onProjectAxisCandidates: (
    worldPoint: [number, number, number],
    worldNormal?: [number, number, number]
  ) => GestureAxisCandidate[];
  onConfirm: (payload: {
    match: GestureMatch;
    strokes: GestureStroke[];
    hitFace: GestureFaceHit | null;
    snapResult: SmartSnapResult | null;
  }) => void;
}

const STROKE_WIDTH = 3.5;

export const GestureOverlay: React.FC<GestureOverlayProps> = ({
  active,
  suspended = false,
  templates,
  smartSnapAxis,
  onToggleSmartSnapAxis,
  onExit,
  onHitFaceAtPoint,
  onHitElementAtPoint,
  onHitElementsAlongLine,
  onProjectAxisCandidates,
  onConfirm,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const drawingRef = useRef(false);
  const pointerIdRef = useRef<number | null>(null);
  const strokeStartTimeRef = useRef<number>(0);
  const currentStrokeRef = useRef<GestureStroke>([]);
  const strokesRef = useRef<GestureStroke[]>([]);

  const [strokes, setStrokes] = useState<GestureStroke[]>([]);
  const [isDrawing, setIsDrawing] = useState(false);
  const [lastTouchUp, setLastTouchUp] = useState<GesturePoint | null>(null);
  const [hitFace, setHitFace] = useState<GestureFaceHit | null>(null);
  const [axisCandidates, setAxisCandidates] = useState<GestureAxisCandidate[]>([]);
  const [liveSnap, setLiveSnap] = useState<SmartSnapResult | null>(null);
  const [selectedTemplateId, setSelectedTemplateId] = useState<string | null>(null);

  const hitFaceRef = useRef<GestureFaceHit | null>(null);
  const axisCandidatesRef = useRef<GestureAxisCandidate[]>([]);
  const liveSnapRef = useRef<SmartSnapResult | null>(null);
  const activeMatchRef = useRef<GestureMatch | null>(null);

  const resetStrokes = useCallback(() => {
    drawingRef.current = false;
    pointerIdRef.current = null;
    currentStrokeRef.current = [];
    strokesRef.current = [];
    hitFaceRef.current = null;
    axisCandidatesRef.current = [];
    liveSnapRef.current = null;
    activeMatchRef.current = null;
    setStrokes([]);
    setIsDrawing(false);
    setLastTouchUp(null);
    setHitFace(null);
    setAxisCandidates([]);
    setLiveSnap(null);
    setSelectedTemplateId(null);
  }, []);

  useEffect(() => {
    if (!active) resetStrokes();
  }, [active, resetStrokes]);

  const toLocalPoint = (clientX: number, clientY: number): GesturePoint => {
    const rect = containerRef.current?.getBoundingClientRect();
    if (!rect) return { x: clientX, y: clientY };
    return { x: clientX - rect.left, y: clientY - rect.top };
  };

  const toClientPoint = useCallback((local: GesturePoint): GesturePoint => {
    const rect = containerRef.current?.getBoundingClientRect();
    if (!rect) return local;
    return { x: local.x + rect.left, y: local.y + rect.top };
  }, []);

  // Precision ranking with Shape/Length/Time/Orientation + explicit Point & Line hit checks!
  const rankedMatches = useMemo(() => {
    if (strokes.length === 0) return [];
    const durations = strokes.map((s) => strokeDurationMs(s));
    return rankGestures(strokes, templates, 0.3, 5, {
      strokeDurationsMs: durations,
      hitPoint: (pt, target) => {
        const cp = toClientPoint(pt);
        return onHitElementAtPoint(cp.x, cp.y, target);
      },
      hitLine: (stroke, target) => {
        const clientPts = stroke.map((p) => toClientPoint(p));
        return onHitElementsAlongLine(clientPts, target);
      },
    });
  }, [strokes, templates, toClientPoint, onHitElementAtPoint, onHitElementsAlongLine]);

  const activeMatch = useMemo(() => {
    if (rankedMatches.length === 0) return null;
    if (selectedTemplateId) {
      const picked = rankedMatches.find((m) => m.template.id === selectedTemplateId);
      if (picked) return picked;
    }
    return rankedMatches[0];
  }, [rankedMatches, selectedTemplateId]);

  useEffect(() => {
    activeMatchRef.current = activeMatch;
  }, [activeMatch]);

  useEffect(() => {
    if (strokes.length === 0 || !smartSnapAxis || axisCandidates.length === 0) {
      liveSnapRef.current = null;
      setLiveSnap(null);
      return;
    }
    const shaftIdx = activeMatch?.shaftStrokeIndex ?? 0;
    const shaft = strokes[shaftIdx] ?? strokes[0];
    if (!shaft || shaft.length < 2) {
      liveSnapRef.current = null;
      setLiveSnap(null);
      return;
    }
    const snapped = detectSmartSnapAxis(shaft[0], shaft[shaft.length - 1], axisCandidates, 24);
    liveSnapRef.current = snapped;
    setLiveSnap(snapped);
  }, [smartSnapAxis, axisCandidates, strokes, activeMatch]);

  const drawCanvas = useCallback(() => {
    const canvas = canvasRef.current;
    const container = containerRef.current;
    if (!canvas || !container) return;

    const rect = container.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const targetW = Math.max(1, Math.round(rect.width * dpr));
    const targetH = Math.max(1, Math.round(rect.height * dpr));
    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
    }
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, rect.width, rect.height);

    const committed = strokesRef.current;
    const current = currentStrokeRef.current;
    const allStrokes = current.length > 0 ? [...committed, current] : committed;
    const snap = liveSnapRef.current;
    const face = hitFaceRef.current;
    const m = activeMatchRef.current;

    const tracePolyline = (pts: GestureStroke) => {
      ctx.beginPath();
      ctx.moveTo(pts[0].x, pts[0].y);
      if (pts.length === 2) {
        ctx.lineTo(pts[1].x, pts[1].y);
      } else {
        for (let i = 1; i < pts.length - 1; i++) {
          const mx = (pts[i].x + pts[i + 1].x) * 0.5;
          const my = (pts[i].y + pts[i + 1].y) * 0.5;
          ctx.quadraticCurveTo(pts[i].x, pts[i].y, mx, my);
        }
        const last = pts[pts.length - 1];
        ctx.lineTo(last.x, last.y);
      }
    };

    // Smart Snap Axis dashed guide
    if (snap && allStrokes.length > 0) {
      const origin = allStrokes[0][0];
      if (origin) {
        const farEnd = {
          x: snap.snappedEnd.x + snap.screenDir[0] * 24,
          y: snap.snappedEnd.y + snap.screenDir[1] * 24,
        };
        const backEnd = {
          x: origin.x - snap.screenDir[0] * 16,
          y: origin.y - snap.screenDir[1] * 16,
        };
        ctx.save();
        ctx.strokeStyle = snap.color;
        ctx.globalAlpha = 0.85;
        ctx.lineWidth = 2;
        ctx.setLineDash([6, 5]);
        ctx.beginPath();
        ctx.moveTo(backEnd.x, backEnd.y);
        ctx.lineTo(farEnd.x, farEnd.y);
        ctx.stroke();
        ctx.setLineDash([]);

        ctx.fillStyle = snap.color;
        ctx.beginPath();
        ctx.arc(snap.snappedEnd.x, snap.snappedEnd.y, 4, 0, Math.PI * 2);
        ctx.fill();

        const bx = snap.snappedEnd.x + snap.screenDir[0] * 20;
        const by = snap.snappedEnd.y + snap.screenDir[1] * 20;
        ctx.font = '700 10px ui-sans-serif, system-ui, sans-serif';
        const bw = ctx.measureText(snap.label).width + 12;
        const bh = 18;
        const rx = Math.max(8, Math.min(rect.width - bw - 8, bx - bw * 0.5));
        const ry = Math.max(46, Math.min(rect.height - bh - 10, by - bh * 0.5));
        ctx.fillStyle = 'rgba(15, 23, 42, 0.9)';
        ctx.strokeStyle = snap.color;
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.roundRect(rx, ry, bw, bh, 5);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = snap.color;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(snap.label, rx + bw * 0.5, ry + bh * 0.5 + 0.5);
        ctx.restore();
      }
    }

    // Render strokes with distinct per-stroke color & active match constraint cues
    allStrokes.forEach((stroke, idx) => {
      if (stroke.length < 2) return;
      const color = getGestureStrokeColor(idx);
      const rule = m?.template.strokeRules?.[idx];
      const shapeNotMatter = m ? !m.template.shapeMatters || (rule && !rule.shapeMatters) : false;
      const lengthMatters = Boolean(rule?.lengthMatters);
      const timeMatters = Boolean(rule?.timeMatters);
      const orientMatters = Boolean(rule?.orientationMatters);

      ctx.save();
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';

      // Dark halo
      tracePolyline(stroke);
      ctx.strokeStyle = 'rgba(10, 12, 18, 0.72)';
      ctx.lineWidth = (lengthMatters ? 8 : STROKE_WIDTH) + 3.5;
      ctx.stroke();

      // Main stroke (dashed if shape does NOT matter)
      tracePolyline(stroke);
      ctx.strokeStyle = color;
      ctx.lineWidth = lengthMatters ? 8 : STROKE_WIDTH;
      if (shapeNotMatter) ctx.setLineDash([8, 6]);
      ctx.stroke();
      ctx.setLineDash([]);

      // Length Matters: dashed center indicator line inside wide stroke
      if (lengthMatters) {
        tracePolyline(stroke);
        ctx.strokeStyle = '#0f131b';
        ctx.lineWidth = 2.2;
        ctx.setLineDash([6, 4]);
        ctx.stroke();
        ctx.setLineDash([]);
      }

      // Time Matters: duration note badge + connector line to marked stroke
      if (timeMatters && stroke.length >= 2) {
        const midIdx = Math.floor(stroke.length * 0.5);
        const mid = stroke[midIdx];
        const prev = stroke[Math.max(0, midIdx - 1)];
        const dx = mid.x - prev.x;
        const dy = mid.y - prev.y;
        const len = Math.hypot(dx, dy) || 1;
        const nx = -dy / len;
        const ny = dx / len;
        const bx = Math.max(36, Math.min(rect.width - 36, mid.x + nx * 36));
        const by = Math.max(48, Math.min(rect.height - 20, mid.y + ny * 36));
        const durText = formatDurationBadge(strokeDurationMs(stroke));

        ctx.strokeStyle = '#fde68a';
        ctx.lineWidth = 1.4;
        ctx.setLineDash([3, 3]);
        ctx.beginPath();
        ctx.moveTo(mid.x, mid.y);
        ctx.lineTo(bx, by);
        ctx.stroke();
        ctx.setLineDash([]);

        ctx.font = '700 10px ui-sans-serif, system-ui, sans-serif';
        const bw = ctx.measureText(durText).width + 12;
        const bh = 18;
        ctx.fillStyle = 'rgba(15, 23, 42, 0.92)';
        ctx.strokeStyle = '#fbbf24';
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.roundRect(bx - bw * 0.5, by - bh * 0.5, bw, bh, 5);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = '#fde68a';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(durText, bx, by + 0.5);
      }

      // Orientation Locked (0° deviation from reference line): dotted violet axis line + end lock ticks
      if (orientMatters && stroke.length >= 2) {
        const a = stroke[0];
        const b = stroke[stroke.length - 1];
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const len = Math.hypot(dx, dy);
        if (len >= 6) {
          const ux = dx / len;
          const uy = dy / len;
          const nx = -uy;
          const ny = ux;
          const x1 = a.x - ux * 14;
          const y1 = a.y - uy * 14;
          const x2 = b.x + ux * 14;
          const y2 = b.y + uy * 14;
          const tick = 6;

          ctx.strokeStyle = '#c4b5fd';
          ctx.lineWidth = 2;
          ctx.setLineDash([2, 5]);
          ctx.beginPath();
          ctx.moveTo(x1, y1);
          ctx.lineTo(x2, y2);
          ctx.stroke();
          ctx.setLineDash([]);

          ctx.strokeStyle = '#a78bfa';
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.moveTo(x1 - nx * tick, y1 - ny * tick);
          ctx.lineTo(x1 + nx * tick, y1 + ny * tick);
          ctx.moveTo(x2 - nx * tick, y2 - ny * tick);
          ctx.lineTo(x2 + nx * tick, y2 + ny * tick);
          ctx.stroke();
        }
      }

      // Start dot
      const start = stroke[0];
      if (idx === 0) {
        ctx.beginPath();
        ctx.arc(start.x, start.y, face ? 8 : 6.5, 0, Math.PI * 2);
        ctx.fillStyle = face ? 'rgba(52, 211, 153, 0.24)' : 'rgba(250, 204, 21, 0.2)';
        ctx.fill();
        ctx.lineWidth = 1.75;
        ctx.strokeStyle = face ? '#34d399' : color;
        ctx.stroke();
      }
      ctx.beginPath();
      ctx.arc(start.x, start.y, 3.5, 0, Math.PI * 2);
      ctx.fillStyle = color;
      ctx.fill();
      ctx.lineWidth = 1.2;
      ctx.strokeStyle = '#0a0c12';
      ctx.stroke();
      ctx.restore();
    });

    // Auto-highlight crossing points between strokes!
    const crossings = computeStrokeCrossings(allStrokes);
    for (const c of crossings) {
      ctx.save();
      ctx.translate(c.x, c.y);
      ctx.rotate(Math.PI * 0.25);
      ctx.fillStyle = 'rgba(251, 113, 133, 0.28)';
      ctx.strokeStyle = '#fb7185';
      ctx.lineWidth = 1.8;
      ctx.fillRect(-6, -6, 12, 12);
      ctx.strokeRect(-6, -6, 12, 12);
      ctx.restore();
    }
  }, []);

  useEffect(() => {
    if (!active) return;
    drawCanvas();
  }, [active, strokes, liveSnap, hitFace, activeMatch, drawCanvas]);

  useEffect(() => {
    if (!active) return;
    const onResize = () => drawCanvas();
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, [active, drawCanvas]);

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!active || suspended) return;
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    e.preventDefault();
    e.stopPropagation();

    strokeStartTimeRef.current = performance.now();
    const pt = toLocalPoint(e.clientX, e.clientY);
    pt.t = 0;
    drawingRef.current = true;
    pointerIdRef.current = e.pointerId;
    currentStrokeRef.current = [pt];
    setIsDrawing(true);

    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Ignore
    }

    if (strokesRef.current.length === 0) {
      const face = onHitFaceAtPoint(e.clientX, e.clientY);
      hitFaceRef.current = face;
      setHitFace(face);
      const refPoint: [number, number, number] = face ? face.worldPoint : [0, 0, 0];
      const candidates = onProjectAxisCandidates(refPoint, face?.worldNormal);
      axisCandidatesRef.current = candidates;
      setAxisCandidates(candidates);
      liveSnapRef.current = null;
      setLiveSnap(null);
    }

    drawCanvas();
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!drawingRef.current || pointerIdRef.current !== e.pointerId) return;
    e.preventDefault();
    e.stopPropagation();

    const pt = toLocalPoint(e.clientX, e.clientY);
    pt.t = Math.max(0, Math.round(performance.now() - strokeStartTimeRef.current));
    const cur = currentStrokeRef.current;
    const prev = cur[cur.length - 1];
    if (prev && Math.hypot(pt.x - prev.x, pt.y - prev.y) < 2.2) return;

    cur.push(pt);

    if (
      strokesRef.current.length === 0 &&
      smartSnapAxis &&
      axisCandidatesRef.current.length > 0 &&
      cur.length >= 2
    ) {
      const snapped = detectSmartSnapAxis(cur[0], pt, axisCandidatesRef.current, 24);
      liveSnapRef.current = snapped;
      setLiveSnap(snapped);
    }

    drawCanvas();
  };

  const finishStroke = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!drawingRef.current || pointerIdRef.current !== e.pointerId) return;
    e.preventDefault();
    e.stopPropagation();

    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // Ignore
    }

    const finished = currentStrokeRef.current;
    if (finished.length > 0) {
      finished[finished.length - 1] = {
        ...finished[finished.length - 1],
        t: Math.max(0, Math.round(performance.now() - strokeStartTimeRef.current)),
      };
    }
    currentStrokeRef.current = [];
    drawingRef.current = false;
    pointerIdRef.current = null;
    setIsDrawing(false);

    if (finished.length >= 2 && strokeLength(finished) >= 8) {
      const next = [...strokesRef.current, finished];
      strokesRef.current = next;
      setStrokes(next);
      setLastTouchUp(finished[finished.length - 1]);
      setSelectedTemplateId(null);
    } else if (strokesRef.current.length === 0) {
      hitFaceRef.current = null;
      axisCandidatesRef.current = [];
      liveSnapRef.current = null;
      setHitFace(null);
      setAxisCandidates([]);
      setLiveSnap(null);
    }
    drawCanvas();
  };

  const handleUndoStroke = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (strokesRef.current.length === 0) return;
    const next = strokesRef.current.slice(0, -1);
    strokesRef.current = next;
    setStrokes(next);
    setSelectedTemplateId(null);
    if (next.length === 0) {
      resetStrokes();
    } else {
      const prevStroke = next[next.length - 1];
      setLastTouchUp(prevStroke[prevStroke.length - 1]);
    }
    drawCanvas();
  };

  const handleConfirmClick = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (!activeMatch || strokesRef.current.length === 0) return;
    const clientStrokes = strokesRef.current.map((s) => s.map((p) => toClientPoint(p)));
    const clientStart = toClientPoint(activeMatch.startPoint);
    const clientEnd = toClientPoint(
      liveSnapRef.current ? liveSnapRef.current.snappedEnd : activeMatch.endPoint
    );
    const payload = {
      match: {
        ...activeMatch,
        startPoint: clientStart,
        endPoint: clientEnd,
      },
      strokes: clientStrokes,
      hitFace: hitFaceRef.current,
      snapResult: liveSnapRef.current
        ? {
            ...liveSnapRef.current,
            snappedEnd: toClientPoint(liveSnapRef.current.snappedEnd),
          }
        : null,
    };

    resetStrokes();
    window.requestAnimationFrame(() => {
      onConfirm(payload);
    });
  };

  if (!active) return null;

  const rect = containerRef.current?.getBoundingClientRect();
  const cw = rect?.width ?? window.innerWidth;
  const ch = rect?.height ?? window.innerHeight;
  const pairW = 56;
  const pairH = 28;
  const pairStyle: React.CSSProperties = (() => {
    if (!lastTouchUp) {
      return {
        left: `${Math.max(8, (cw - pairW) * 0.5)}px`,
        top: `${Math.max(52, ch * 0.5)}px`,
      };
    }
    const desiredLeft = lastTouchUp.x + 8;
    const clampedLeft =
      desiredLeft + pairW > cw - 8
        ? Math.max(8, lastTouchUp.x - pairW - 8)
        : Math.max(8, desiredLeft);
    let desiredTop = lastTouchUp.y - pairH - 10;
    if (desiredTop < 48) {
      desiredTop = lastTouchUp.y + 10;
    }
    const clampedTop = Math.max(48, Math.min(ch - pairH - 10, desiredTop));
    return { left: `${clampedLeft}px`, top: `${clampedTop}px` };
  })();

  const nextColor = getGestureStrokeColor(strokes.length);

  return (
    <div
      ref={containerRef}
      className={`absolute inset-0 z-30 select-none overflow-hidden ${
        suspended ? 'pointer-events-none opacity-65' : ''
      }`}
      style={{ touchAction: suspended ? 'auto' : 'none' }}
    >
      {!suspended && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 ring-2 ring-inset ring-amber-400/30"
        />
      )}

      <canvas ref={canvasRef} className="pointer-events-none absolute inset-0 h-full w-full" />

      {!suspended && (
        <div
          role="application"
          aria-label="Area gambar gesture tool"
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={finishStroke}
          onPointerCancel={finishStroke}
          className="absolute inset-0 cursor-crosshair"
          style={{ touchAction: 'none' }}
        />
      )}

      {/* Minimal top controls */}
      {!suspended && (
      <div className="pointer-events-none absolute top-2 left-2 right-2 z-40 flex items-center justify-between gap-1.5">
        <div className="pointer-events-auto flex items-center gap-1.5 rounded-lg border border-white/15 bg-[#11151e]/85 px-2 py-1 backdrop-blur-sm">
          <span
            className="h-2 w-2 shrink-0 rounded-full"
            style={{ backgroundColor: nextColor }}
          />
          <span className="text-[10px] font-bold text-slate-200 whitespace-nowrap">
            G{strokes.length + 1}
          </span>
          {liveSnap && (
            <span
              className="text-[10px] font-bold whitespace-nowrap"
              style={{ color: liveSnap.color }}
            >
              · {liveSnap.label}
            </span>
          )}
        </div>

        <div className="pointer-events-auto flex shrink-0 items-center gap-1">
          <button
            type="button"
            onClick={onToggleSmartSnapAxis}
            aria-pressed={smartSnapAxis}
            title="Smart Snap Axis Detection"
            className={`flex min-h-[30px] items-center gap-1 rounded-lg border px-2 text-[10px] font-semibold backdrop-blur-sm ${
              smartSnapAxis
                ? 'border-amber-300/80 bg-amber-400/20 text-amber-200'
                : 'border-white/15 bg-[#11151e]/85 text-slate-300'
            }`}
          >
            <Compass className="h-3 w-3 shrink-0" />
            <span>Snap Axis</span>
          </button>
          <button
            type="button"
            onClick={onExit}
            aria-label="Keluar Gesture Mode"
            className="flex h-[30px] w-[30px] items-center justify-center rounded-lg border border-white/15 bg-[#11151e]/85 text-slate-200 backdrop-blur-sm"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>
      )}

      {/* Middle-left compact match list */}
      {!suspended && strokes.length > 0 && !isDrawing && (
        <div className="pointer-events-auto absolute left-2 top-1/2 z-40 flex max-w-[140px] -translate-y-1/2 flex-col overflow-hidden rounded-lg border border-white/15 bg-[#11151e]/88 shadow-lg backdrop-blur-sm">
          {rankedMatches.length > 0 ? (
            rankedMatches.map((m, idx) => {
              const meta = GESTURE_ACTION_META[m.template.action];
              const isSelected = activeMatch?.template.id === m.template.id;
              return (
                <button
                  key={m.template.id}
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setSelectedTemplateId(m.template.id);
                  }}
                  className={`flex items-center justify-between gap-1.5 px-2 py-1 text-left text-[10px] leading-tight transition ${
                    idx > 0 ? 'border-t border-white/[0.06]' : ''
                  } ${
                    isSelected
                      ? 'bg-amber-400/25 text-amber-100 font-bold'
                      : 'text-slate-300 hover:bg-white/5'
                  }`}
                >
                  <span className="flex min-w-0 items-center gap-1">
                    <span
                      className="h-1.5 w-1.5 shrink-0 rounded-full"
                      style={{ backgroundColor: meta.color }}
                    />
                    <span className="truncate">{m.template.name}</span>
                  </span>
                  <span className="shrink-0 font-mono text-[9px] text-slate-400">
                    {Math.round(m.confidence * 100)}%
                  </span>
                </button>
              );
            })
          ) : (
            <div className="px-2 py-1 text-[10px] text-slate-400 whitespace-nowrap">
              Tidak cocok
            </div>
          )}
        </div>
      )}

      {/* Ultra-compact flush [Undo][✓] button pair near touch-up (zero margin, no text) */}
      {!suspended && strokes.length > 0 && !isDrawing && (
        <div
          style={pairStyle}
          className="absolute z-40 inline-flex items-center gap-0 p-0 m-0 overflow-hidden rounded-md border border-white/25 bg-[#151923]/95 shadow-lg"
        >
          <button
            type="button"
            onClick={handleUndoStroke}
            aria-label="Undo"
            title="Undo"
            className="flex h-7 w-7 m-0 p-0 items-center justify-center bg-[#232836] text-slate-200 active:bg-[#31384a]"
          >
            <RotateCcw className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={handleConfirmClick}
            disabled={!activeMatch}
            aria-label="OK"
            title="OK"
            className="flex h-7 w-7 m-0 p-0 items-center justify-center bg-amber-400 text-slate-950 active:bg-amber-300 disabled:bg-[#1a1f2b] disabled:text-slate-500"
          >
            <Check className="h-3.5 w-3.5" strokeWidth={2.75} />
          </button>
        </div>
      )}
    </div>
  );
};
