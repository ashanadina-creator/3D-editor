import React, { useEffect, useRef } from 'react';
import {
  Brush,
  Download,
  Eraser,
  Grid,
  PaintBucket,
  RotateCcw,
  Sparkles,
} from 'lucide-react';
import { PaintBrushTool, PaintSettings, SceneObject } from '../engine/types';
import { hasValidUVs } from '../engine/uvUnwrap';

interface PaintPanelProps {
  activeObject: SceneObject | undefined;
  paintSettings: PaintSettings;
  onUpdatePaintSettings: (patch: Partial<PaintSettings>) => void;
  onAutoUnwrap: () => void;
  onCommitTexture: (objectId: string, dataUrl: string) => void;
  onResetTexture: (objectId: string) => void;
  onDownloadTexture: () => void;
}

const PAINT_SWATCHES = [
  '#f59e0b',
  '#ef4444',
  '#38bdf8',
  '#22c55e',
  '#a78bfa',
  '#ffffff',
  '#1e293b',
];

export const PaintPanel: React.FC<PaintPanelProps> = ({
  activeObject,
  paintSettings,
  onUpdatePaintSettings,
  onAutoUnwrap,
  onCommitTexture,
  onResetTexture,
  onDownloadTexture,
}) => {
  const paintCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const uvOverlayRef = useRef<HTMLCanvasElement | null>(null);
  const drawingRef = useRef<{ active: boolean; lastX: number; lastY: number }>({
    active: false,
    lastX: 0,
    lastY: 0,
  });

  const uvReady = activeObject ? hasValidUVs(activeObject.mesh) : false;

  // Sync 2D paint canvas with activeObject.textureDataUrl
  useEffect(() => {
    const canvas = paintCanvasRef.current;
    if (!canvas || !activeObject) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    if (activeObject.textureDataUrl) {
      const img = new Image();
      img.onload = () => {
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      };
      img.src = activeObject.textureDataUrl;
    } else {
      ctx.fillStyle = activeObject.color;
      ctx.fillRect(0, 0, canvas.width, canvas.height);
    }
  }, [activeObject?.id, activeObject?.textureDataUrl, activeObject?.color]);

  // Draw UV wireframe overlay on separate non-exported canvas
  useEffect(() => {
    const canvas = uvOverlayRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, canvas.width, canvas.height);

    if (!activeObject || !paintSettings.showUvOverlay || !uvReady) return;

    const w = canvas.width;
    const h = canvas.height;
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.85)';
    ctx.fillStyle = 'rgba(56, 189, 248, 0.08)';
    ctx.lineWidth = 1;

    for (const face of activeObject.mesh.faces) {
      if (!face.uvs || face.uvs.length < 3) continue;
      ctx.beginPath();
      face.uvs.forEach(([u, v], idx) => {
        const px = u * w;
        const py = (1 - v) * h;
        if (idx === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      });
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }
  }, [activeObject, paintSettings.showUvOverlay, uvReady]);

  if (!activeObject) {
    return <p className="text-xs text-slate-400">Pilih objek terlebih dahulu.</p>;
  }

  const getCanvasPoint = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = paintCanvasRef.current!;
    const rect = canvas.getBoundingClientRect();
    return {
      x: ((e.clientX - rect.left) / rect.width) * canvas.width,
      y: ((e.clientY - rect.top) / rect.height) * canvas.height,
    };
  };

  const draw2DSegment = (x0: number, y0: number, x1: number, y1: number) => {
    const canvas = paintCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dist = Math.hypot(x1 - x0, y1 - y0);
    const step = Math.max(1, paintSettings.size * 0.22);
    const steps = Math.max(1, Math.ceil(dist / step));
    const r = paintSettings.size * 0.5;

    ctx.save();
    ctx.globalAlpha = paintSettings.opacity;
    ctx.fillStyle =
      paintSettings.tool === 'eraser' ? activeObject.color : paintSettings.color;
    for (let s = 0; s <= steps; s++) {
      const t = s / steps;
      ctx.beginPath();
      ctx.arc(x0 + (x1 - x0) * t, y0 + (y1 - y0) * t, r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  };

  const handleCanvasPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    e.stopPropagation();
    const canvas = paintCanvasRef.current;
    if (!canvas) return;

    if (!uvReady) {
      onAutoUnwrap();
    }

    const pt = getCanvasPoint(e);
    if (paintSettings.tool === 'fill') {
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.save();
        ctx.globalAlpha = paintSettings.opacity;
        ctx.fillStyle = paintSettings.color;
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.restore();
        onCommitTexture(activeObject.id, canvas.toDataURL('image/png'));
      }
      return;
    }

    e.currentTarget.setPointerCapture(e.pointerId);
    drawingRef.current = { active: true, lastX: pt.x, lastY: pt.y };
    draw2DSegment(pt.x, pt.y, pt.x, pt.y);
  };

  const handleCanvasPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!drawingRef.current.active) return;
    const pt = getCanvasPoint(e);
    draw2DSegment(drawingRef.current.lastX, drawingRef.current.lastY, pt.x, pt.y);
    drawingRef.current.lastX = pt.x;
    drawingRef.current.lastY = pt.y;
  };

  const handleCanvasPointerUp = () => {
    if (!drawingRef.current.active) return;
    drawingRef.current.active = false;
    const canvas = paintCanvasRef.current;
    if (canvas) {
      onCommitTexture(activeObject.id, canvas.toDataURL('image/png'));
    }
  };

  return (
    <div className="max-w-3xl mx-auto space-y-3">
      {/* Header Row: 3D Paint Toggle + Auto UV Unwrap + Export */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() =>
              onUpdatePaintSettings({ enabled: !paintSettings.enabled })
            }
            className={`min-h-[40px] px-3.5 rounded-xl text-xs font-semibold flex items-center gap-1.5 transition-colors ${
              paintSettings.enabled
                ? 'bg-amber-500 text-slate-950'
                : 'bg-[#222630] text-slate-200 border border-white/10'
            }`}
          >
            <Brush className="w-4 h-4" />
            <span>{paintSettings.enabled ? 'Paint 3D: ON' : 'Paint 3D: OFF'}</span>
          </button>

          <button
            type="button"
            onClick={onAutoUnwrap}
            className="min-h-[40px] px-3 rounded-xl bg-sky-500 hover:bg-sky-400 text-slate-950 text-xs font-semibold flex items-center gap-1.5 transition-colors"
          >
            <Sparkles className="w-4 h-4" />
            <span>Auto UV Unwrap</span>
          </button>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() =>
              onUpdatePaintSettings({ showUvOverlay: !paintSettings.showUvOverlay })
            }
            title="Tampilkan Wireframe UV"
            className={`min-w-[40px] min-h-[40px] px-2.5 rounded-xl border text-xs font-medium flex items-center gap-1 ${
              paintSettings.showUvOverlay
                ? 'bg-sky-500/20 border-sky-400 text-sky-200'
                : 'bg-[#222630] border-white/10 text-slate-300'
            }`}
          >
            <Grid className="w-4 h-4" />
            <span>UV</span>
          </button>

          <button
            type="button"
            onClick={() => onResetTexture(activeObject.id)}
            title="Reset Texture"
            className="min-w-[40px] min-h-[40px] rounded-xl bg-[#222630] hover:bg-red-500/20 border border-white/10 text-slate-300 hover:text-red-200 flex items-center justify-center"
          >
            <RotateCcw className="w-4 h-4" />
          </button>

          <button
            type="button"
            onClick={onDownloadTexture}
            title="Download Texture PNG"
            className="min-h-[40px] px-3 rounded-xl bg-[#222630] hover:bg-[#2a2f3b] border border-white/10 text-xs font-semibold text-slate-200 flex items-center gap-1.5"
          >
            <Download className="w-4 h-4 text-emerald-400" />
            <span>PNG</span>
          </button>
        </div>
      </div>

      {/* Main Split: Brush Controls + 2D UV Canvas */}
      <div className="flex flex-col sm:flex-row gap-3 items-start">
        {/* Left: Brush Tools, Colors, Sliders */}
        <div className="flex-1 w-full space-y-2.5">
          <div className="flex items-center gap-1.5">
            {(
              [
                { id: 'brush', label: 'Kuas', icon: <Brush className="w-4 h-4" /> },
                { id: 'eraser', label: 'Hapus', icon: <Eraser className="w-4 h-4" /> },
                { id: 'fill', label: 'Isi', icon: <PaintBucket className="w-4 h-4" /> },
              ] as { id: PaintBrushTool; label: string; icon: React.ReactNode }[]
            ).map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => onUpdatePaintSettings({ tool: t.id })}
                className={`flex-1 min-h-[42px] px-3 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors ${
                  paintSettings.tool === t.id
                    ? 'bg-amber-500 text-slate-950'
                    : 'bg-[#222630] text-slate-300 border border-white/10'
                }`}
              >
                {t.icon}
                <span>{t.label}</span>
              </button>
            ))}
          </div>

          {/* Color Palette */}
          <div className="flex items-center gap-1.5 flex-wrap">
            {PAINT_SWATCHES.map((hex) => (
              <button
                key={hex}
                type="button"
                onClick={() =>
                  onUpdatePaintSettings({ color: hex, tool: paintSettings.tool === 'eraser' ? 'brush' : paintSettings.tool })
                }
                aria-label={`Paint color ${hex}`}
                className={`w-8 h-8 rounded-lg border transition-transform ${
                  paintSettings.color.toLowerCase() === hex
                    ? 'border-white scale-110'
                    : 'border-white/20'
                }`}
                style={{ backgroundColor: hex }}
              />
            ))}
            <label
              title="Pilih Warna Kustom"
              className="w-8 h-8 rounded-lg border border-white/25 overflow-hidden cursor-pointer flex items-center justify-center bg-[#222630]"
            >
              <input
                type="color"
                value={paintSettings.color}
                onChange={(e) =>
                  onUpdatePaintSettings({
                    color: e.target.value,
                    tool: paintSettings.tool === 'eraser' ? 'brush' : paintSettings.tool,
                  })
                }
                className="w-10 h-10 cursor-pointer border-0 bg-transparent p-0"
              />
            </label>
          </div>

          {/* Size & Opacity Sliders */}
          <div className="space-y-1">
            <label className="flex items-center gap-2 text-xs text-slate-300">
              <span className="w-16 shrink-0">Ukuran</span>
              <input
                type="range"
                min={4}
                max={64}
                step={2}
                value={paintSettings.size}
                onChange={(e) =>
                  onUpdatePaintSettings({ size: parseInt(e.target.value, 10) })
                }
                className="touch-slider flex-1"
              />
              <span className="w-10 text-right font-mono-num">
                {paintSettings.size}px
              </span>
            </label>

            <label className="flex items-center gap-2 text-xs text-slate-300">
              <span className="w-16 shrink-0">Opacity</span>
              <input
                type="range"
                min={0.1}
                max={1}
                step={0.05}
                value={paintSettings.opacity}
                onChange={(e) =>
                  onUpdatePaintSettings({ opacity: parseFloat(e.target.value) })
                }
                className="touch-slider flex-1"
              />
              <span className="w-10 text-right font-mono-num">
                {Math.round(paintSettings.opacity * 100)}%
              </span>
            </label>
          </div>

          <p className="text-[11px] text-slate-400 leading-snug">
            {uvReady
              ? 'Geser langsung di model 3D atau di kanvas UV 2D untuk melukis texture.'
              : 'Tekan Auto UV Unwrap untuk membentangkan UV sebelum melukis.'}
          </p>
        </div>

        {/* Right: Interactive 2D UV Texture Canvas */}
        <div className="relative w-[176px] h-[176px] sm:w-[192px] sm:h-[192px] shrink-0 rounded-xl overflow-hidden border border-white/15 bg-[#111318] self-center sm:self-start">
          <canvas
            ref={paintCanvasRef}
            width={512}
            height={512}
            onPointerDown={handleCanvasPointerDown}
            onPointerMove={handleCanvasPointerMove}
            onPointerUp={handleCanvasPointerUp}
            onPointerCancel={handleCanvasPointerUp}
            style={{ touchAction: 'none' }}
            className="w-full h-full block cursor-crosshair"
          />
          <canvas
            ref={uvOverlayRef}
            width={512}
            height={512}
            className="pointer-events-none absolute inset-0 w-full h-full"
          />
        </div>
      </div>
    </div>
  );
};
