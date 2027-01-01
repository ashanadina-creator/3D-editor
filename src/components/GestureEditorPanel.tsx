import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Compass,
  Pencil,
  Plus,
  RotateCcw,
  Trash2,
  X,
} from 'lucide-react';
import {
  GESTURE_ACTION_LIST,
  GESTURE_ACTION_META,
  GesturePoint,
  GestureStroke,
  GestureTemplate,
  GestureToolAction,
  getGestureStrokeColor,
  strokeLength,
  strokesToNormalizedPreview,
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

const GesturePreviewSvg: React.FC<{ strokes: GestureStroke[]; size?: number }> = ({
  strokes,
  size = 44,
}) => {
  const norm = strokesToNormalizedPreview(strokes);
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 100 100"
      className="shrink-0 rounded-lg border border-white/10 bg-[#0f131b]"
    >
      {norm.map((stroke, idx) => {
        if (stroke.length < 2) return null;
        const d = stroke
          .map((p, i) => `${i === 0 ? 'M' : 'L'} ${(p.x * 100).toFixed(1)} ${(p.y * 100).toFixed(1)}`)
          .join(' ');
        const color = getGestureStrokeColor(idx);
        return (
          <g key={idx}>
            <path
              d={d}
              fill="none"
              stroke={color}
              strokeWidth={7}
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            <circle cx={stroke[0].x * 100} cy={stroke[0].y * 100} r={5.5} fill={color} />
          </g>
        );
      })}
    </svg>
  );
};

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
  const [editing, setEditing] = useState<{
    id: string;
    name: string;
    action: GestureToolAction;
    rotationInvariant: boolean;
    builtIn: boolean;
    kind?: GestureTemplate['kind'];
    description: string;
    strokes: GestureStroke[];
  } | null>(null);

  const padRef = useRef<HTMLCanvasElement | null>(null);
  const drawActiveRef = useRef(false);
  const pointerIdRef = useRef<number | null>(null);
  const curStrokeRef = useRef<GestureStroke>([]);

  const renderPad = useCallback((strokesToDraw: GestureStroke[]) => {
    const canvas = padRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    if (rect.width < 1 || rect.height < 1) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.round(rect.width * dpr);
    const h = Math.round(rect.height * dpr);
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, rect.width, rect.height);

    // Subtle grid
    ctx.strokeStyle = 'rgba(255,255,255,0.05)';
    ctx.lineWidth = 1;
    const step = 28;
    for (let x = step; x < rect.width; x += step) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, rect.height);
      ctx.stroke();
    }
    for (let y = step; y < rect.height; y += step) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(rect.width, y);
      ctx.stroke();
    }

    const all =
      curStrokeRef.current.length > 0
        ? [...strokesToDraw, curStrokeRef.current]
        : strokesToDraw;

    all.forEach((stroke, idx) => {
      if (stroke.length < 2) return;
      const color = getGestureStrokeColor(idx);
      ctx.save();
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.strokeStyle = color;
      ctx.lineWidth = 3.5;
      ctx.beginPath();
      ctx.moveTo(stroke[0].x, stroke[0].y);
      for (let i = 1; i < stroke.length; i++) {
        ctx.lineTo(stroke[i].x, stroke[i].y);
      }
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(stroke[0].x, stroke[0].y, 4, 0, Math.PI * 2);
      ctx.fillStyle = color;
      ctx.fill();
      ctx.restore();
    });
  }, []);

  useEffect(() => {
    if (!editing) return;
    renderPad(editing.strokes);
  }, [editing, renderPad]);

  const openCreateForm = () => {
    setEditing({
      id: `custom-${Date.now()}`,
      name: 'Gesture Baru',
      action: 'extrude',
      rotationInvariant: true,
      builtIn: false,
      description: 'Gesture kustom pengguna',
      strokes: [],
    });
  };

  const openEditForm = (tpl: GestureTemplate) => {
    const padRect = padRef.current?.getBoundingClientRect();
    const w = padRect?.width ?? 240;
    const h = padRect?.height ?? 160;
    // Scale normalized template strokes into pad coordinates so preview appears cleanly
    const norm = strokesToNormalizedPreview(tpl.strokes);
    const scaled = norm.map((s) =>
      s.map((p) => ({ x: p.x * Math.min(w, h) + (w - Math.min(w, h)) * 0.5, y: p.y * Math.min(w, h) + (h - Math.min(w, h)) * 0.5 }))
    );
    setEditing({
      id: tpl.id,
      name: tpl.name,
      action: tpl.action,
      rotationInvariant: tpl.rotationInvariant,
      builtIn: tpl.builtIn,
      kind: tpl.kind,
      description: tpl.description,
      strokes: scaled,
    });
  };

  const toPadPoint = (e: React.PointerEvent<HTMLCanvasElement>): GesturePoint => {
    const rect = e.currentTarget.getBoundingClientRect();
    return { x: e.clientX - rect.left, y: e.clientY - rect.top };
  };

  const handlePadDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!editing) return;
    e.preventDefault();
    e.stopPropagation();
    const pt = toPadPoint(e);
    drawActiveRef.current = true;
    pointerIdRef.current = e.pointerId;
    curStrokeRef.current = [pt];
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Ignore
    }
    renderPad(editing.strokes);
  };

  const handlePadMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!editing || !drawActiveRef.current || pointerIdRef.current !== e.pointerId) return;
    e.preventDefault();
    e.stopPropagation();
    const pt = toPadPoint(e);
    const cur = curStrokeRef.current;
    const prev = cur[cur.length - 1];
    if (prev && Math.hypot(pt.x - prev.x, pt.y - prev.y) < 2.2) return;
    cur.push(pt);
    renderPad(editing.strokes);
  };

  const handlePadUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!editing || !drawActiveRef.current || pointerIdRef.current !== e.pointerId) return;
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
    if (finished.length >= 2 && strokeLength(finished) >= 8) {
      setEditing((prev) =>
        prev ? { ...prev, strokes: [...prev.strokes, finished] } : null
      );
    } else {
      renderPad(editing.strokes);
    }
  };

  const handleSave = () => {
    if (!editing) return;
    const cleanName = editing.name.trim() || GESTURE_ACTION_META[editing.action].label;
    if (editing.strokes.length === 0) return;

    const normalized = strokesToNormalizedPreview(editing.strokes);
    onSaveTemplate({
      id: editing.id,
      name: cleanName,
      action: editing.action,
      enabled: true,
      builtIn: editing.builtIn,
      rotationInvariant: editing.rotationInvariant,
      // If user re-recorded strokes for a built-in template, let custom matcher match it directly
      kind: editing.builtIn ? editing.kind : undefined,
      description: editing.description || GESTURE_ACTION_META[editing.action].shortHint,
      strokes: normalized,
    });
    setEditing(null);
  };

  return (
    <div className="w-full px-3 py-2.5 bg-[#1c212b] border-t border-amber-400/40 max-h-[58vh] overflow-y-auto overscroll-contain">
      <div className="max-w-3xl mx-auto space-y-2.5">
        {/* Header */}
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0">
            <div className="text-xs font-bold text-amber-300">Gesture Editor</div>
            <div className="text-[10px] text-slate-400">
              Ketuk tombol Gesture untuk menggambar · Tahan untuk mengedit pola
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
          /* Create / Edit Recording View */
          <div className="space-y-2.5 rounded-xl border border-white/10 bg-[#151923] p-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-bold text-slate-100">
                {editing.builtIn ? 'Edit Gesture Bawaan' : 'Rekam Gesture Baru'}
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
                  className="w-full min-h-[36px] rounded-lg border border-white/10 bg-[#0f131b] px-2.5 text-xs text-white focus:border-amber-400 focus:outline-none"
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
                  className="w-full min-h-[36px] rounded-lg border border-white/10 bg-[#0f131b] px-2 text-xs text-white focus:border-amber-400 focus:outline-none"
                >
                  {GESTURE_ACTION_LIST.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.label}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            <label className="flex items-center justify-between gap-2 rounded-lg border border-white/10 bg-[#0f131b] px-2.5 py-2">
              <div>
                <div className="text-[11px] font-semibold text-slate-200">
                  Arah Bebas (Rotation Invariant)
                </div>
                <div className="text-[10px] text-slate-400">
                  Kenali bentuk walau digambar ke arah berbeda
                </div>
              </div>
              <input
                type="checkbox"
                checked={editing.rotationInvariant}
                onChange={(e) =>
                  setEditing((prev) =>
                    prev ? { ...prev, rotationInvariant: e.target.checked } : null
                  )
                }
                className="h-4 w-4 accent-amber-400"
              />
            </label>

            {/* Interactive Touch Recording Pad */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 text-[10px] text-slate-300">
                  <span
                    className="h-2.5 w-2.5 rounded-full"
                    style={{ backgroundColor: getGestureStrokeColor(editing.strokes.length) }}
                  />
                  <span>
                    Rekam pola ({editing.strokes.length} garis)
                  </span>
                </div>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() =>
                      setEditing((prev) =>
                        prev ? { ...prev, strokes: prev.strokes.slice(0, -1) } : null
                      )
                    }
                    disabled={editing.strokes.length === 0}
                    className="min-h-[30px] rounded-md bg-[#232836] px-2 text-[10px] font-semibold text-slate-200 disabled:opacity-40"
                  >
                    Undo
                  </button>
                  <button
                    type="button"
                    onClick={() => setEditing((prev) => (prev ? { ...prev, strokes: [] } : null))}
                    disabled={editing.strokes.length === 0}
                    className="min-h-[30px] rounded-md bg-[#232836] px-2 text-[10px] font-semibold text-rose-300 disabled:opacity-40"
                  >
                    Clear
                  </button>
                </div>
              </div>

              <canvas
                ref={padRef}
                onPointerDown={handlePadDown}
                onPointerMove={handlePadMove}
                onPointerUp={handlePadUp}
                onPointerCancel={handlePadUp}
                style={{ touchAction: 'none' }}
                className="h-40 w-full rounded-xl border border-dashed border-amber-400/50 bg-[#0d1118] cursor-crosshair"
              />

              {/* Color Legend */}
              <div className="flex flex-wrap items-center gap-1.5 text-[9px] text-slate-400">
                {['Kuning', 'Biru', 'Zamrud', 'Rose'].map((name, i) => (
                  <span key={name} className="flex items-center gap-1">
                    <span
                      className="h-2 w-2 rounded-full"
                      style={{ backgroundColor: getGestureStrokeColor(i) }}
                    />
                    G{i + 1}: {name}
                  </span>
                ))}
              </div>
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
                return (
                  <div
                    key={tpl.id}
                    className={`flex items-center gap-2.5 rounded-xl border p-2 transition ${
                      tpl.enabled
                        ? 'border-white/10 bg-[#151923]'
                        : 'border-white/[0.04] bg-[#12161e] opacity-55'
                    }`}
                  >
                    <GesturePreviewSvg strokes={tpl.strokes} size={42} />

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
                      <div className="mt-0.5 text-[10px] text-slate-400 truncate">
                        {tpl.strokes.length} garis
                        {tpl.rotationInvariant ? ' · Arah bebas' : ' · Orientasi tetap'}
                        {tpl.builtIn ? '' : ' · Kustom'}
                      </div>
                    </div>

                    <div className="flex shrink-0 items-center gap-1">
                      <button
                        type="button"
                        onClick={() => onToggleTemplateEnabled(tpl.id)}
                        aria-label={tpl.enabled ? 'Nonaktifkan gesture' : 'Aktifkan gesture'}
                        className={`min-h-[32px] rounded-lg px-2 text-[10px] font-bold ${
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
