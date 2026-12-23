import React from 'react';

export interface RadioGroupOption<T extends string = string> {
  id: T;
  label: React.ReactNode;
  description?: React.ReactNode;
  icon?: React.ReactNode;
  disabled?: boolean;
}

export type RadioGroupAccent = 'amber' | 'sky' | 'cyan' | 'emerald';

interface RadioGroupProps<T extends string> {
  label?: string;
  options: readonly RadioGroupOption<T>[];
  value: T;
  onChange: (id: T) => void;
  accent?: RadioGroupAccent;
  columns?: 2 | 3 | 4;
  stack?: boolean;
  showHint?: boolean;
  ariaLabel?: string;
  className?: string;
}

const ACCENT_RING: Record<RadioGroupAccent, string> = {
  amber: 'border-amber-400',
  sky: 'border-sky-400',
  cyan: 'border-cyan-400',
  emerald: 'border-emerald-400',
};

const ACCENT_DOT: Record<RadioGroupAccent, string> = {
  amber: 'bg-amber-400',
  sky: 'bg-sky-400',
  cyan: 'bg-cyan-400',
  emerald: 'bg-emerald-400',
};

const ACCENT_ACTIVE_ITEM: Record<RadioGroupAccent, string> = {
  amber: 'bg-amber-500/15 border-amber-400/60 text-amber-100',
  sky: 'bg-sky-500/15 border-sky-400/60 text-sky-100',
  cyan: 'bg-cyan-500/15 border-cyan-400/60 text-cyan-100',
  emerald: 'bg-emerald-500/15 border-emerald-400/60 text-emerald-100',
};

const GRID_COLS: Record<2 | 3 | 4, string> = {
  2: 'grid-cols-2',
  3: 'grid-cols-3',
  4: 'grid-cols-2 sm:grid-cols-4',
};

/**
 * Shared single-choice RadioGroup component.
 * Wraps mutually exclusive options inside ONE grouped container with visible
 * radio indicators (○ / ◉) so users immediately understand they form a single
 * group where exactly one choice can be active at a time.
 */
export function RadioGroup<T extends string>({
  label,
  options,
  value,
  onChange,
  accent = 'amber',
  columns,
  stack = false,
  showHint = true,
  ariaLabel,
  className = '',
}: RadioGroupProps<T>) {
  const layoutClass = stack
    ? 'flex flex-col gap-1'
    : `grid gap-1 ${GRID_COLS[columns ?? (options.length >= 4 ? 4 : options.length === 3 ? 3 : 2)]}`;

  return (
    <div className={`space-y-1.5 ${className}`}>
      {(label || showHint) && (
        <div className="flex items-center justify-between gap-2 px-0.5">
          {label ? (
            <span className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">
              {label}
            </span>
          ) : (
            <span />
          )}
          {showHint && (
            <span className="text-[9px] font-medium uppercase tracking-wider text-slate-500">
              Pilih 1
            </span>
          )}
        </div>
      )}

      <div
        role="radiogroup"
        aria-label={ariaLabel ?? label}
        className={`rounded-xl border border-white/15 bg-[#12161e] p-1 ${layoutClass}`}
      >
        {options.map((opt) => {
          const isSelected = opt.id === value;
          return (
            <button
              key={opt.id}
              type="button"
              role="radio"
              aria-checked={isSelected}
              disabled={opt.disabled}
              onClick={() => {
                if (!opt.disabled) onChange(opt.id);
              }}
              className={`min-h-[44px] px-2.5 py-2 rounded-lg border text-left flex items-start gap-2 transition-colors disabled:opacity-40 disabled:cursor-not-allowed ${
                isSelected
                  ? ACCENT_ACTIVE_ITEM[accent]
                  : 'border-transparent bg-transparent text-slate-300 hover:bg-white/[0.05] hover:text-slate-100'
              }`}
            >
              {/* Explicit radio circle indicator (○ / ◉) */}
              <span
                aria-hidden="true"
                className={`mt-0.5 w-4 h-4 rounded-full border-2 shrink-0 flex items-center justify-center transition-colors ${
                  isSelected ? ACCENT_RING[accent] : 'border-slate-500'
                }`}
              >
                {isSelected && (
                  <span className={`w-2 h-2 rounded-full ${ACCENT_DOT[accent]}`} />
                )}
              </span>

              <span className="min-w-0 flex-1">
                <span className="flex items-center gap-1.5 text-xs font-semibold leading-tight">
                  {opt.icon && <span className="shrink-0 opacity-85">{opt.icon}</span>}
                  <span className="truncate">{opt.label}</span>
                </span>
                {opt.description && (
                  <span className="block mt-0.5 text-[10px] leading-tight text-slate-400">
                    {opt.description}
                  </span>
                )}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
