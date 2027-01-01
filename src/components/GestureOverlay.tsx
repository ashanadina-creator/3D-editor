import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Check, Compass, RotateCcw, X } from 'lucide-react';
import {
  GESTURE_ACTION_META,
  GestureAxisCandidate,
  GestureMatch,
  GesturePoint,
  GestureStroke,
  GestureTemplate,
  SmartSnapResult,
  detectSmartSnapAxis,
  getGestureStrokeColor,
  rankGestures,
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
  templates: GestureTemplate[];
  smartSnapAxis: boolean;
  onToggleSmartSnapAxis: () => void;
  onExit: () => void;
  onHitFaceAtPoint: (clientX: number, clientY: number) => GestureFaceHit | null;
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
  templates,
  smartSnapAxis,
  onToggleSmartSnapAxis,
  onExit,
  onHitFaceAtPoint,
  onProjectAxisCandidates,
  onConfirm,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const drawingRef = useRef(false);
  const pointerIdRef = useRef<number | null>(null);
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

  const resetStrokes = useCallback(() => {
    drawingRef.current = false;
    pointerIdRef.current = null;
    currentStrokeRef.current = [];
    strokesRef.current = [];
    hitFaceRef.current = null;
    axisCandidatesRef.current = [];
    liveSnapRef.current = null;
    setStrokes([]);
    setIsDrawing(false);
    setLastTouchUp(null);
    setHitFace(null);
    setAxisCandidates([]);
    setLiveSnap(null);
    setSelectedTemplateId(null);
  }, []);

  useEffect(() => {
    if (!active) {
      resetStrokes();
    }
  }, [active, resetStrokes]);

  const rankedMatches = useMemo(() => {
    if (strokes.length === 0) return [];
    return rankGestures(strokes, templates, 0.3, 5);
  }, [strokes, templates]);

  const activeMatch = useMemo(() => {
    if (rankedMatches.length === 0) return null;
    if (selectedTemplateId) {
      const picked = rankedMatches.find((m) => m.template.id === selectedTemplateId);
      if (picked) return picked;
    }
    return rankedMatches[0];
  }, [rankedMatches, selectedTemplateId]);

  useEffect(() => {
    if (strokes.length === 0) {
      liveSnapRef.current = null;
      setLiveSnap(null);
      return;
    }
    if (!smartSnapAxis || axisCandidates.length === 0) {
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

    const renderPolyline = (pts: GestureStroke, color: string) => {
      if (pts.length < 2) return;
      ctx.save();
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';

      const trace = () => {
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

      trace();
      ctx.strokeStyle = 'rgba(10, 12, 18, 0.72)';
      ctx.lineWidth = STROKE_WIDTH + 3.5;
      ctx.stroke();

      trace();
      ctx.strokeStyle = color;
      ctx.lineWidth = STROKE_WIDTH;
      ctx.stroke();
      ctx.restore();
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

    // Strokes with distinct per-stroke colors
    allStrokes.forEach((stroke, idx) => {
      const color = getGestureStrokeColor(idx);
      renderPolyline(stroke, color);

      if (stroke.length > 0) {
        const start = stroke[0];
        ctx.save();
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
      }
    });
  }, []);

  useEffect(() => {
    if (!active) return;
    drawCanvas();
  }, [active, strokes, liveSnap, hitFace, drawCanvas]);

  useEffect(() => {
    if (!active) return;
    const onResize = () => drawCanvas();
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, [active, drawCanvas]);

  const toLocalPoint = (clientX: number, clientY: number): GesturePoint => {
    const rect = containerRef.current?.getBoundingClientRect();
    if (!rect) return { x: clientX, y: clientY };
    return { x: clientX - rect.left, y: clientY - rect.top };
  };

  const toClientPoint = (local: GesturePoint): GesturePoint => {
    const rect = containerRef.current?.getBoundingClientRect();
    if (!rect) return local;
    return { x: local.x + rect.left, y: local.y + rect.top };
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!active) return;
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    e.preventDefault();
    e.stopPropagation();

    const pt = toLocalPoint(e.clientX, e.clientY);
    drawingRef.current = true;
    pointerIdRef.current = e.pointerId;
    currentStrokeRef.current = [pt];
    setIsDrawing(true);

    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Ignore synthetic capture failures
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

    // Clear strokes immediately so the canvas paints cleanly right away
    resetStrokes();
    // Execute gesture operation smoothly on next frame while keeping Gesture Mode active
    window.requestAnimationFrame(() => {
      onConfirm(payload);
    });
  };

  if (!active) return null;

  // Compact flush [Undo][✓] anchor right near touch-up point (zero margin, zero text)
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
    return {
      left: `${clampedLeft}px`,
      top: `${clampedTop}px`,
    };
  })();

  const nextColor = getGestureStrokeColor(strokes.length);

  return (
    <div
      ref={containerRef}
      className="absolute inset-0 z-30 select-none overflow-hidden"
      style={{ touchAction: 'none' }}
    >
      {/* Subtle active rim */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 ring-2 ring-inset ring-amber-400/30"
      />

      {/* Drawing canvas */}
      <canvas ref={canvasRef} className="pointer-events-none absolute inset-0 h-full w-full" />

      {/* Drawing surface */}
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

      {/* Minimal top controls */}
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

      {/* Match list docked cleanly on the middle-left edge */}
      {strokes.length > 0 && !isDrawing && (
        <div className="pointer-events-auto absolute left-2 top-1/2 z-40 flex max-w-[132px] -translate-y-1/2 flex-col overflow-hidden rounded-lg border border-white/15 bg-[#11151e]/88 shadow-lg backdrop-blur-sm">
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
      {strokes.length > 0 && !isDrawing && (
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
