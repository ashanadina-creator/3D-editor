import React, { useEffect, useRef, useState } from 'react';
import {
  CircleDot,
  Cloud,
  Feather,
  Flame,
  GripHorizontal,
  Leaf,
  Paintbrush,
  Pencil,
  Sparkles,
  SprayCan,
  Star,
  Sun,
} from 'lucide-react';

export interface PaintToolPreset {
  id: string;
  name: string;
  tipId: string;
  accent: string;
  accentBg: string;
  accentBorder: string;
  icon: React.ComponentType<{ className?: string; strokeWidth?: number }>;
  size: number;
  opacity: number;
  hardness: number;
  flow: number;
  spacing: number;
  blend: GlobalCompositeOperation;
}

export const PAINT_TOOL_PRESETS: PaintToolPreset[] = [
  {
    id: 'hard-round',
    name: 'Hard Round',
    tipId: 'builtin-hard',
    accent: 'text-sky-300',
    accentBg: 'bg-sky-500/20',
    accentBorder: 'border-sky-400/70',
    icon: CircleDot,
    size: 14,
    opacity: 1,
    hardness: 96,
    flow: 100,
    spacing: 10,
    blend: 'source-over',
  },
  {
    id: 'soft-round',
    name: 'Soft Round',
    tipId: 'builtin-soft',
    accent: 'text-violet-300',
    accentBg: 'bg-violet-500/20',
    accentBorder: 'border-violet-400/70',
    icon: Sun,
    size: 38,
    opacity: 0.9,
    hardness: 20,
    flow: 60,
    spacing: 10,
    blend: 'source-over',
  },
  {
    id: 'airbrush',
    name: 'Airbrush',
    tipId: 'builtin-airbrush',
    accent: 'text-cyan-300',
    accentBg: 'bg-cyan-500/20',
    accentBorder: 'border-cyan-400/70',
    icon: SprayCan,
    size: 64,
    opacity: 0.75,
    hardness: 5,
    flow: 26,
    spacing: 8,
    blend: 'source-over',
  },
  {
    id: 'pencil',
    name: 'Sketch Pencil',
    tipId: 'builtin-pencil',
    accent: 'text-amber-300',
    accentBg: 'bg-amber-500/20',
    accentBorder: 'border-amber-400/70',
    icon: Pencil,
    size: 6,
    opacity: 0.92,
    hardness: 100,
    flow: 85,
    spacing: 7,
    blend: 'source-over',
  },
  {
    id: 'calligraphy',
    name: 'Calligraphy',
    tipId: 'builtin-calligraphy',
    accent: 'text-pink-300',
    accentBg: 'bg-pink-500/20',
    accentBorder: 'border-pink-400/70',
    icon: Feather,
    size: 22,
    opacity: 1,
    hardness: 100,
    flow: 100,
    spacing: 4,
    blend: 'source-over',
  },
  {
    id: 'charcoal',
    name: 'Charcoal',
    tipId: 'builtin-charcoal',
    accent: 'text-slate-200',
    accentBg: 'bg-slate-400/20',
    accentBorder: 'border-slate-300/70',
    icon: Flame,
    size: 28,
    opacity: 0.9,
    hardness: 70,
    flow: 82,
    spacing: 10,
    blend: 'source-over',
  },
  {
    id: 'bristle',
    name: 'Dry Bristle',
    tipId: 'builtin-bristle',
    accent: 'text-orange-300',
    accentBg: 'bg-orange-500/20',
    accentBorder: 'border-orange-400/70',
    icon: Paintbrush,
    size: 32,
    opacity: 0.95,
    hardness: 80,
    flow: 78,
    spacing: 5,
    blend: 'source-over',
  },
  {
    id: 'spatter',
    name: 'Spatter',
    tipId: 'builtin-spatter',
    accent: 'text-emerald-300',
    accentBg: 'bg-emerald-500/20',
    accentBorder: 'border-emerald-400/70',
    icon: Sparkles,
    size: 44,
    opacity: 0.95,
    hardness: 90,
    flow: 90,
    spacing: 26,
    blend: 'source-over',
  },
  {
    id: 'cloud',
    name: 'Cloud Wash',
    tipId: 'builtin-cloud',
    accent: 'text-blue-300',
    accentBg: 'bg-blue-500/20',
    accentBorder: 'border-blue-400/70',
    icon: Cloud,
    size: 72,
    opacity: 0.55,
    hardness: 10,
    flow: 42,
    spacing: 22,
    blend: 'source-over',
  },
  {
    id: 'foliage',
    name: 'Foliage',
    tipId: 'builtin-leaf',
    accent: 'text-green-300',
    accentBg: 'bg-green-500/20',
    accentBorder: 'border-green-400/70',
    icon: Leaf,
    size: 36,
    opacity: 1,
    hardness: 95,
    flow: 100,
    spacing: 38,
    blend: 'source-over',
  },
];

const DEFAULT_FAVORITE_IDS = ['hard-round', 'soft-round', 'airbrush'];
const FAVORITES_STORAGE_KEY = 'forma3d_paint_fav_presets_v1';

function loadFavoritePresetIds(): string[] {
  if (typeof window === 'undefined') return DEFAULT_FAVORITE_IDS;
  try {
    const raw = window.localStorage.getItem(FAVORITES_STORAGE_KEY);
    if (!raw) return DEFAULT_FAVORITE_IDS;
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return DEFAULT_FAVORITE_IDS;
    const validIds = new Set(PAINT_TOOL_PRESETS.map(p => p.id));
    const normalized = parsed
      .slice(0, 3)
      .map((id, idx) => (typeof id === 'string' && validIds.has(id) ? id : DEFAULT_FAVORITE_IDS[idx]));
    while (normalized.length < 3) {
      normalized.push(DEFAULT_FAVORITE_IDS[normalized.length]);
    }
    return normalized;
  } catch {
    return DEFAULT_FAVORITE_IDS;
  }
}

interface DragState {
  presetId: string;
  x: number;
  y: number;
  hoverSlot: number | null;
}

interface PaintPresetDockProps {
  activePresetId: string;
  onSelectPreset: (preset: PaintToolPreset) => void;
}

export const PaintPresetDock: React.FC<PaintPresetDockProps> = ({
  activePresetId,
  onSelectPreset,
}) => {
  const [favoriteIds, setFavoriteIds] = useState<string[]>(loadFavoritePresetIds);
  const [dragState, setDragState] = useState<DragState | null>(null);
  const [recentlyReplacedSlot, setRecentlyReplacedSlot] = useState<number | null>(null);
  const [toastLabel, setToastLabel] = useState<string | null>(null);
  const [scrollState, setScrollState] = useState<{ canUp: boolean; canDown: boolean }>({
    canUp: false,
    canDown: true,
  });

  const favSlotRefs = useRef<Array<HTMLButtonElement | null>>([null, null, null]);
  const listRef = useRef<HTMLDivElement | null>(null);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const replaceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const pendingDragRef = useRef<{
    presetId: string;
    pointerId: number;
    pointerType: string;
    startX: number;
    startY: number;
    active: boolean;
    cancelled: boolean;
    timer: ReturnType<typeof setTimeout> | null;
  } | null>(null);

  const dragStateRef = useRef<DragState | null>(null);
  dragStateRef.current = dragState;
  const onSelectPresetRef = useRef(onSelectPreset);
  onSelectPresetRef.current = onSelectPreset;

  useEffect(() => {
    try {
      window.localStorage.setItem(FAVORITES_STORAGE_KEY, JSON.stringify(favoriteIds));
    } catch {
      // Ignore storage quota/privacy errors.
    }
  }, [favoriteIds]);

  const updateScrollCue = () => {
    const el = listRef.current;
    if (!el) return;
    setScrollState({
      canUp: el.scrollTop > 2,
      canDown: el.scrollTop + el.clientHeight < el.scrollHeight - 2,
    });
  };

  useEffect(() => {
    updateScrollCue();
  }, []);

  useEffect(() => {
    return () => {
      if (pendingDragRef.current?.timer) clearTimeout(pendingDragRef.current.timer);
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
      if (replaceTimerRef.current) clearTimeout(replaceTimerRef.current);
    };
  }, []);

  const showToast = (text: string) => {
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    setToastLabel(text);
    toastTimerRef.current = setTimeout(() => setToastLabel(null), 1600);
  };

  const hitTestFavoriteSlot = (clientX: number, clientY: number): number | null => {
    const slop = 10;
    for (let i = 0; i < 3; i++) {
      const btn = favSlotRefs.current[i];
      if (!btn) continue;
      const rect = btn.getBoundingClientRect();
      if (
        clientX >= rect.left - slop &&
        clientX <= rect.right + slop &&
        clientY >= rect.top - slop &&
        clientY <= rect.bottom + slop
      ) {
        return i;
      }
    }
    return null;
  };

  const clearPendingDrag = () => {
    if (pendingDragRef.current?.timer) {
      clearTimeout(pendingDragRef.current.timer);
    }
    pendingDragRef.current = null;
  };

  const startDrag = (presetId: string, clientX: number, clientY: number) => {
    const pending = pendingDragRef.current;
    if (!pending || pending.cancelled || pending.active) return;
    pending.active = true;
    if (pending.timer) {
      clearTimeout(pending.timer);
      pending.timer = null;
    }
    try {
      navigator.vibrate?.(12);
    } catch {
      // Haptics optional
    }
    const hoverSlot = hitTestFavoriteSlot(clientX, clientY);
    setDragState({ presetId, x: clientX, y: clientY, hoverSlot });
  };

  useEffect(() => {
    const handlePointerMove = (e: PointerEvent) => {
      const pending = pendingDragRef.current;
      if (!pending || e.pointerId !== pending.pointerId) return;

      if (!pending.active) {
        const dx = e.clientX - pending.startX;
        const dy = e.clientY - pending.startY;
        const dist = Math.hypot(dx, dy);
        if (dist > 8) {
          if (Math.abs(dx) > Math.abs(dy) * 1.15) {
            // Sideways pull initiates drag immediately for touch ergonomics.
            startDrag(pending.presetId, e.clientX, e.clientY);
          } else {
            // Vertical swipe scrolls Section 2 smoothly instead of dragging.
            pending.cancelled = true;
            if (pending.timer) {
              clearTimeout(pending.timer);
              pending.timer = null;
            }
            return;
          }
        }
        return;
      }

      if (e.cancelable) e.preventDefault();
      const hoverSlot = hitTestFavoriteSlot(e.clientX, e.clientY);
      setDragState({
        presetId: pending.presetId,
        x: e.clientX,
        y: e.clientY,
        hoverSlot,
      });
    };

    const handlePointerEnd = (e: PointerEvent) => {
      const pending = pendingDragRef.current;
      if (!pending || e.pointerId !== pending.pointerId) return;

      const wasActive = pending.active;
      const wasCancelled = pending.cancelled;
      const presetId = pending.presetId;
      clearPendingDrag();

      if (wasActive) {
        const dropSlot = hitTestFavoriteSlot(e.clientX, e.clientY);
        if (dropSlot !== null) {
          const preset = PAINT_TOOL_PRESETS.find(p => p.id === presetId);
          setFavoriteIds(prev => {
            const next = [...prev];
            next[dropSlot] = presetId;
            return next;
          });
          setRecentlyReplacedSlot(dropSlot);
          if (replaceTimerRef.current) clearTimeout(replaceTimerRef.current);
          replaceTimerRef.current = setTimeout(() => setRecentlyReplacedSlot(null), 500);
          if (preset) {
            showToast(`${preset.name} → Favorit ${dropSlot + 1}`);
          }
          try {
            navigator.vibrate?.(18);
          } catch {
            // Haptics optional
          }
        }
        setDragState(null);
        return;
      }

      if (!wasCancelled) {
        const preset = PAINT_TOOL_PRESETS.find(p => p.id === presetId);
        if (preset) {
          onSelectPresetRef.current(preset);
        }
      }
    };

    window.addEventListener('pointermove', handlePointerMove, { passive: false });
    window.addEventListener('pointerup', handlePointerEnd);
    window.addEventListener('pointercancel', handlePointerEnd);
    return () => {
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerup', handlePointerEnd);
      window.removeEventListener('pointercancel', handlePointerEnd);
    };
  }, []);

  const handleListItemPointerDown = (e: React.PointerEvent<HTMLButtonElement>, preset: PaintToolPreset) => {
    e.stopPropagation();
    if (e.button !== 0 && e.pointerType === 'mouse') return;

    clearPendingDrag();
    const holdDelay = e.pointerType === 'touch' ? 170 : 120;
    const startX = e.clientX;
    const startY = e.clientY;

    const timer = setTimeout(() => {
      startDrag(preset.id, startX, startY);
    }, holdDelay);

    pendingDragRef.current = {
      presetId: preset.id,
      pointerId: e.pointerId,
      pointerType: e.pointerType,
      startX,
      startY,
      active: false,
      cancelled: false,
      timer,
    };
  };

  const draggedPreset = dragState
    ? PAINT_TOOL_PRESETS.find(p => p.id === dragState.presetId) ?? null
    : null;

  return (
    <>
      <aside
        data-brush-ui="true"
        onPointerDown={e => e.stopPropagation()}
        aria-label="Tool Preset Dock"
        className="absolute left-2 sm:left-3 top-1/2 -translate-y-1/2 z-[70] flex flex-col items-center rounded-2xl border border-white/15 bg-[#0f141d]/[0.96] p-1.5 shadow-[0_12px_34px_rgba(0,0,0,0.62)] select-none"
      >
        {/* Section 1: Favorites (3 slots, 32x32 each) */}
        <div
          className="flex items-center justify-center mb-1"
          title="Favorit (lepas preset di sini untuk mengganti)"
        >
          <Star className="w-2.5 h-2.5 text-amber-400/90 fill-amber-400/40" />
        </div>
        <div className="flex flex-col gap-1.5" role="group" aria-label="Preset Favorit">
          {favoriteIds.map((favId, slotIndex) => {
            const preset = PAINT_TOOL_PRESETS.find(p => p.id === favId) ?? PAINT_TOOL_PRESETS[slotIndex];
            const Icon = preset.icon;
            const isActive = activePresetId === preset.id;
            const isHovered = dragState?.hoverSlot === slotIndex;
            const isReplaced = recentlyReplacedSlot === slotIndex;
            return (
              <button
                key={`fav-slot-${slotIndex}`}
                ref={el => { favSlotRefs.current[slotIndex] = el; }}
                type="button"
                data-fav-slot={slotIndex}
                onClick={() => {
                  onSelectPreset(preset);
                }}
                title={`${preset.name} · Favorit ${slotIndex + 1}`}
                aria-label={`${preset.name} (Favorit ${slotIndex + 1})`}
                aria-pressed={isActive}
                className={`relative w-8 h-8 rounded-lg border flex items-center justify-center transition-all duration-150 ${
                  isHovered
                    ? 'scale-110 bg-amber-500/30 border-amber-300 text-amber-100 ring-2 ring-amber-400/75 shadow-[0_0_16px_rgba(251,191,36,0.45)]'
                    : isReplaced
                      ? 'scale-105 bg-emerald-500/25 border-emerald-300 text-emerald-100 ring-2 ring-emerald-400/60'
                      : isActive
                        ? `${preset.accentBg} ${preset.accentBorder} ${preset.accent} ring-1 ring-white/25 shadow-[0_0_12px_rgba(56,189,248,0.25)]`
                        : 'bg-white/[0.05] border-white/10 text-slate-300 hover:bg-white/10 hover:border-white/25 hover:text-white'
                }`}
              >
                <Icon className="w-4 h-4" strokeWidth={isActive ? 2.2 : 1.85} />
                {isActive && !isHovered && (
                  <span className="absolute -left-[3px] top-1/2 -translate-y-1/2 w-[3px] h-3.5 rounded-full bg-current" />
                )}
              </button>
            );
          })}
        </div>

        {/* Sleek Divider */}
        <div className="my-2 flex items-center justify-center w-full">
          <div className="h-px w-6 bg-gradient-to-r from-transparent via-white/25 to-transparent" />
        </div>

        {/* Section 2: All Presets (32x32 each, max 3 visible, vertically scrollable) */}
        <div
          className="flex items-center justify-center mb-1"
          title="Semua Preset (geser vertikal untuk scroll, tahan & seret ke Favorit)"
        >
          <GripHorizontal className="w-3 h-3 text-slate-400/80" />
        </div>
        <div className="relative">
          {scrollState.canUp && (
            <div className="pointer-events-none absolute top-0 inset-x-0 h-3 z-10 rounded-t-lg bg-gradient-to-b from-[#0f141d] to-transparent" />
          )}
          <div
            ref={listRef}
            onScroll={updateScrollCue}
            role="group"
            aria-label="Semua Preset Brush"
            className="flex flex-col gap-1.5 w-8 h-[108px] max-h-[108px] overflow-y-auto overflow-x-hidden no-scrollbar touch-pan-y"
          >
            {PAINT_TOOL_PRESETS.map(preset => {
              const Icon = preset.icon;
              const isActive = activePresetId === preset.id;
              const isDraggingThis = dragState?.presetId === preset.id;
              const isFavorited = favoriteIds.includes(preset.id);
              return (
                <button
                  key={preset.id}
                  type="button"
                  onPointerDown={e => handleListItemPointerDown(e, preset)}
                  onContextMenu={e => e.preventDefault()}
                  title={`${preset.name} (tahan & seret ke Favorit)`}
                  aria-label={`${preset.name}${isFavorited ? ' (di Favorit)' : ''}`}
                  aria-pressed={isActive}
                  className={`relative shrink-0 w-8 h-8 rounded-lg border flex items-center justify-center transition-all duration-150 ${
                    isDraggingThis
                      ? 'opacity-35 scale-90 border-dashed border-amber-400/70 bg-amber-500/10 text-amber-200'
                      : isActive
                        ? `${preset.accentBg} ${preset.accentBorder} ${preset.accent} shadow-[0_0_10px_rgba(56,189,248,0.2)]`
                        : 'bg-white/[0.04] border-white/10 text-slate-300 hover:bg-white/10 hover:border-white/20 hover:text-white'
                  }`}
                >
                  <Icon className="w-4 h-4" strokeWidth={isActive ? 2.2 : 1.8} />
                  {isFavorited && !isDraggingThis && (
                    <span className="absolute top-[3px] right-[3px] w-1 h-1 rounded-full bg-amber-400/90" />
                  )}
                </button>
              );
            })}
          </div>
          {scrollState.canDown && (
            <div className="pointer-events-none absolute bottom-0 inset-x-0 h-3 z-10 rounded-b-lg bg-gradient-to-t from-[#0f141d] to-transparent" />
          )}
        </div>

        {/* Subtle scroll indicator dots */}
        <div className="mt-1.5 flex items-center gap-0.5 opacity-60 pointer-events-none">
          <span className={`w-1 h-1 rounded-full ${scrollState.canUp ? 'bg-sky-400' : 'bg-white/25'}`} />
          <span className="w-1 h-1 rounded-full bg-white/40" />
          <span className={`w-1 h-1 rounded-full ${scrollState.canDown ? 'bg-sky-400' : 'bg-white/25'}`} />
        </div>

        {/* Compact floating confirmation toast */}
        {toastLabel && (
          <div className="pointer-events-none absolute left-[calc(100%+10px)] top-3 whitespace-nowrap rounded-lg border border-emerald-400/40 bg-[#0f141d]/[0.96] px-2.5 py-1 text-[10px] font-semibold text-emerald-200 shadow-xl">
            {toastLabel}
          </div>
        )}
      </aside>

      {/* Floating drag ghost (offset slightly above pointer so finger never obscures it) */}
      {dragState && draggedPreset && (() => {
        const GhostIcon = draggedPreset.icon;
        return (
          <div
            className="fixed z-[220] pointer-events-none flex flex-col items-center gap-1"
            style={{
              left: dragState.x,
              top: dragState.y,
              transform: 'translate(-50%, -135%)',
            }}
          >
            <div
              className={`w-9 h-9 rounded-xl border-2 flex items-center justify-center shadow-[0_10px_28px_rgba(0,0,0,0.75)] ${
                dragState.hoverSlot !== null
                  ? 'bg-amber-500/35 border-amber-300 text-amber-100 scale-110'
                  : 'bg-[#121926] border-sky-400/90 text-sky-200'
              }`}
            >
              <GhostIcon className="w-4 h-4" strokeWidth={2.2} />
            </div>
            <span className="px-1.5 py-0.5 rounded-md bg-[#0c1017]/95 border border-white/15 text-[9px] font-semibold text-slate-100 whitespace-nowrap shadow-lg">
              {dragState.hoverSlot !== null ? `Ganti Favorit ${dragState.hoverSlot + 1}` : draggedPreset.name}
            </span>
          </div>
        );
      })()}
    </>
  );
};
