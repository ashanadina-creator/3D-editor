import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { HexColorPicker } from 'react-colorful';
import { X } from 'lucide-react';

const DEFAULT_PRESETS = [
  '#ffffff',
  '#cbd5e1',
  '#64748b',
  '#1e293b',
  '#0f172a',
  '#ef4444',
  '#f97316',
  '#eab308',
  '#22c55e',
  '#14b8a6',
  '#0ea5e9',
  '#6366f1',
  '#a855f7',
  '#ec4899',
  '#8b5a2b',
  '#c4a47b',
];

export function normalizeHexColor(value: string | undefined, fallback = '#cbd5e1'): string {
  if (!value) return fallback;
  const trimmed = value.trim();
  if (/^#[0-9a-fA-F]{6}$/.test(trimmed)) return trimmed.toLowerCase();
  if (/^[0-9a-fA-F]{6}$/.test(trimmed)) return `#${trimmed.toLowerCase()}`;
  const short = trimmed.match(/^#?([0-9a-fA-F])([0-9a-fA-F])([0-9a-fA-F])$/);
  if (short) {
    return `#${short[1]}${short[1]}${short[2]}${short[2]}${short[3]}${short[3]}`.toLowerCase();
  }
  return fallback;
}

export interface ColorPickerProps {
  value: string;
  onChange: (hex: string) => void;
  ariaLabel?: string;
  title?: string;
  className?: string;
  swatchClassName?: string;
  borderClassName?: string;
  showHex?: boolean;
  disabled?: boolean;
  presets?: string[];
  children?: React.ReactNode;
  holdToOpen?: boolean;
  onSwatchClick?: () => void;
}

export const ColorPicker: React.FC<ColorPickerProps> = ({
  value,
  onChange,
  ariaLabel = 'Pilih warna',
  title,
  className = '',
  swatchClassName = 'w-8 h-7',
  borderClassName = 'border-white/15',
  showHex = false,
  disabled = false,
  presets = DEFAULT_PRESETS,
  children,
  holdToOpen = false,
  onSwatchClick,
}) => {
  const safeHex = normalizeHexColor(value);
  const [open, setOpen] = useState(false);
  const [draftHex, setDraftHex] = useState(safeHex);
  const [popoverPos, setPopoverPos] = useState<{ top: number; left: number }>({
    top: 0,
    left: 0,
  });
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const popoverRef = useRef<HTMLDivElement | null>(null);
  const holdTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const heldRef = useRef(false);

  useEffect(() => {
    setDraftHex(safeHex);
  }, [safeHex]);

  const computePosition = () => {
    const trigger = triggerRef.current;
    if (!trigger) return;
    const rect = trigger.getBoundingClientRect();
    const popWidth = 236;
    const popHeight = 296;
    const margin = 10;

    let left = rect.left;
    if (left + popWidth + margin > window.innerWidth) {
      left = rect.right - popWidth;
    }
    left = Math.max(margin, Math.min(window.innerWidth - popWidth - margin, left));

    let top = rect.bottom + 8;
    if (top + popHeight + margin > window.innerHeight) {
      const aboveTop = rect.top - popHeight - 8;
      if (aboveTop >= margin) {
        top = aboveTop;
      } else {
        top = Math.max(margin, window.innerHeight - popHeight - margin);
      }
    }

    setPopoverPos({ top, left });
  };

  useLayoutEffect(() => {
    if (!open) return;
    computePosition();
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const handleOutside = (event: PointerEvent) => {
      const target = event.target as Node | null;
      if (!target) return;
      if (popoverRef.current?.contains(target)) return;
      if (triggerRef.current?.contains(target)) return;
      setOpen(false);
    };
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpen(false);
      }
    };
    const handleReposition = () => {
      computePosition();
    };
    document.addEventListener('pointerdown', handleOutside, true);
    document.addEventListener('keydown', handleKey);
    window.addEventListener('resize', handleReposition);
    window.addEventListener('scroll', handleReposition, true);
    return () => {
      document.removeEventListener('pointerdown', handleOutside, true);
      document.removeEventListener('keydown', handleKey);
      window.removeEventListener('resize', handleReposition);
      window.removeEventListener('scroll', handleReposition, true);
    };
  }, [open]);

  const handleDraftChange = (raw: string) => {
    setDraftHex(raw);
    const trimmed = raw.trim();
    if (/^#?[0-9a-fA-F]{6}$/.test(trimmed)) {
      onChange(normalizeHexColor(trimmed, safeHex));
    }
  };

  const handleDraftBlur = () => {
    const normalized = normalizeHexColor(draftHex, safeHex);
    setDraftHex(normalized);
    if (normalized !== safeHex) {
      onChange(normalized);
    }
  };

  const popover =
    open && typeof document !== 'undefined'
      ? createPortal(
          <div
            ref={popoverRef}
            role="dialog"
            aria-label={ariaLabel}
            style={{ top: popoverPos.top, left: popoverPos.left }}
            onPointerDown={(e) => e.stopPropagation()}
            className="fixed z-[240] w-[236px] rounded-xl border border-white/15 bg-[#0f141d]/98 shadow-2xl shadow-black/70 backdrop-blur-xl p-2.5 space-y-2.5 select-none"
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <span
                  className="w-4 h-4 rounded border border-white/20 shrink-0"
                  style={{ backgroundColor: safeHex }}
                />
                <span className="text-[10px] font-semibold text-slate-200 truncate">
                  {ariaLabel}
                </span>
              </div>
              <button
                type="button"
                onClick={() => setOpen(false)}
                aria-label="Tutup color picker"
                className="w-6 h-6 rounded-md text-slate-400 hover:text-white hover:bg-white/10 flex items-center justify-center shrink-0"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>

            <div className="touch-none [&_.react-colorful]:w-full [&_.react-colorful]:h-[148px] [&_.react-colorful]:gap-2.5 [&_.react-colorful__saturation]:rounded-lg [&_.react-colorful__saturation]:border [&_.react-colorful__saturation]:border-white/10 [&_.react-colorful__hue]:h-3.5 [&_.react-colorful__hue]:rounded-full [&_.react-colorful__hue]:border [&_.react-colorful__hue]:border-white/10 [&_.react-colorful__pointer]:w-4 [&_.react-colorful__pointer]:h-4 [&_.react-colorful__pointer]:border-2 [&_.react-colorful__pointer]:border-white [&_.react-colorful__pointer]:shadow-md">
              <HexColorPicker
                color={safeHex}
                onChange={(nextHex) => {
                  const normalized = normalizeHexColor(nextHex, safeHex);
                  setDraftHex(normalized);
                  onChange(normalized);
                }}
              />
            </div>

            <div className="flex items-center gap-1.5">
              <span
                className="w-7 h-7 rounded-md border border-white/15 shrink-0"
                style={{ backgroundColor: safeHex }}
              />
              <input
                type="text"
                aria-label="Kode hex warna"
                value={draftHex.toUpperCase()}
                onChange={(e) => handleDraftChange(e.target.value)}
                onBlur={handleDraftBlur}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    handleDraftBlur();
                    setOpen(false);
                  }
                }}
                maxLength={7}
                className="flex-1 min-w-0 h-7 px-2 rounded-md bg-[#181f2b] border border-white/10 text-[11px] font-mono-num uppercase text-slate-100 outline-none focus:border-sky-400/60"
              />
            </div>

            {presets.length > 0 && (
              <div className="grid grid-cols-8 gap-1 pt-0.5">
                {presets.map((preset) => {
                  const norm = normalizeHexColor(preset);
                  const active = norm === safeHex;
                  return (
                    <button
                      key={norm}
                      type="button"
                      aria-label={`Preset warna ${norm}`}
                      onClick={() => {
                        setDraftHex(norm);
                        onChange(norm);
                      }}
                      className={`h-5 rounded border transition-transform active:scale-95 ${
                        active
                          ? 'border-white ring-1 ring-sky-400 scale-105'
                          : 'border-white/15 hover:border-white/50'
                      }`}
                      style={{ backgroundColor: norm }}
                    />
                  );
                })}
              </div>
            )}
          </div>,
          document.body
        )
      : null;

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        disabled={disabled}
        title={title ?? `${ariaLabel}: ${safeHex.toUpperCase()}`}
        aria-label={ariaLabel}
        aria-expanded={open}
        aria-haspopup="dialog"
        onPointerDown={() => {
          if (!holdToOpen || disabled) return;
          heldRef.current = false;
          holdTimerRef.current = setTimeout(() => {
            heldRef.current = true;
            setOpen(true);
          }, 500);
        }}
        onPointerUp={() => {
          if (holdTimerRef.current) clearTimeout(holdTimerRef.current);
          holdTimerRef.current = null;
        }}
        onPointerLeave={() => {
          if (holdTimerRef.current) clearTimeout(holdTimerRef.current);
          holdTimerRef.current = null;
        }}
        onContextMenu={(e) => { if (holdToOpen) e.preventDefault(); }}
        onClick={(e) => {
          e.stopPropagation();
          if (disabled) return;
          if (holdToOpen) {
            if (heldRef.current) { heldRef.current = false; return; }
            onSwatchClick?.();
            return;
          }
          setOpen((prev) => !prev);
        }}
        className={`inline-flex items-center gap-1.5 rounded-md border bg-[#121720] hover:brightness-110 transition cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${borderClassName} ${
          showHex ? 'pr-2 p-0.5' : 'overflow-hidden p-0'
        } ${swatchClassName} ${className}`}
      >
        {children ?? (
          <>
            <span
              className={`${showHex ? 'w-5 h-5 rounded-[4px] border border-white/15' : 'w-full h-full'} block shrink-0`}
              style={{ backgroundColor: safeHex }}
            />
            {showHex && (
              <span className="text-[10px] font-mono-num uppercase text-slate-200 truncate">
                {safeHex}
              </span>
            )}
          </>
        )}
      </button>
      {popover}
    </>
  );
};
