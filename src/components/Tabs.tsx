import React from 'react';

export interface TabItem<T extends string = string> {
  id: T;
  label: React.ReactNode;
  icon?: React.ReactNode;
  badge?: React.ReactNode;
  disabled?: boolean;
}

export type TabAccent = 'amber' | 'sky' | 'cyan';

interface TabsProps<T extends string> {
  items: readonly TabItem<T>[];
  value: T;
  onChange: (id: T) => void;
  accent?: TabAccent;
  surfaceClassName?: string;
  inactiveClassName?: string;
  fullWidth?: boolean;
  rightSlot?: React.ReactNode;
  className?: string;
  panelClassName?: string;
  ariaLabel?: string;
  children: React.ReactNode;
}

const ACCENT_TOP_BORDER: Record<TabAccent, string> = {
  amber: 'border-t-amber-400 text-amber-200',
  sky: 'border-t-sky-400 text-sky-200',
  cyan: 'border-t-cyan-400 text-cyan-200',
};

/**
 * Shared connected tab component.
 * Uses border-b on inactive tabs + trailing baseline and border-t-0 on the
 * panel body (no negative margins required) so the active tab merges
 * seamlessly into the content frame even inside overflow-x-auto containers.
 */
export function Tabs<T extends string>({
  items,
  value,
  onChange,
  accent = 'amber',
  surfaceClassName = 'bg-[#1f2532]',
  inactiveClassName = 'bg-[#12161e] text-slate-400 hover:bg-[#191f2a] hover:text-slate-200',
  fullWidth = false,
  rightSlot,
  className = '',
  panelClassName = 'p-2.5 sm:p-3',
  ariaLabel,
  children,
}: TabsProps<T>) {
  const activeIdx = items.findIndex((item) => item.id === value);

  return (
    <div className={`flex flex-col min-w-0 ${className}`}>
      <div className="flex items-stretch justify-between min-w-0">
        <div
          role="tablist"
          aria-label={ariaLabel}
          className="flex items-stretch min-w-0 flex-1 overflow-x-auto overscroll-x-contain touch-pan-x no-scrollbar"
        >
          {items.map((item, idx) => {
            const isActive = item.id === value;
            return (
              <React.Fragment key={item.id}>
                {idx > 0 && (
                  <span aria-hidden="true" className="w-1 shrink-0 border-b border-white/15" />
                )}
                <button
                  type="button"
                  role="tab"
                  aria-selected={isActive}
                  disabled={item.disabled}
                  onClick={() => {
                    if (!item.disabled) onChange(item.id);
                  }}
                  className={`min-h-[38px] px-3 py-1.5 rounded-t-lg text-xs font-semibold flex items-center justify-center gap-1.5 whitespace-nowrap border transition-colors disabled:opacity-40 disabled:cursor-not-allowed ${
                    fullWidth ? 'flex-1 min-w-fit' : 'shrink-0'
                  } ${
                    isActive
                      ? `${surfaceClassName} border-x-white/15 border-t-2 border-b-transparent ${ACCENT_TOP_BORDER[accent]}`
                      : `border-x-white/10 border-t-white/10 border-b-white/15 ${inactiveClassName}`
                  }`}
                >
                  {item.icon && <span className="shrink-0 flex items-center">{item.icon}</span>}
                  <span>{item.label}</span>
                  {item.badge !== undefined && (
                    <span
                      className={`text-[10px] font-mono-num px-1 py-0.5 rounded leading-none ${
                        isActive ? 'bg-white/10 text-current' : 'bg-white/5 text-slate-400'
                      }`}
                    >
                      {item.badge}
                    </span>
                  )}
                </button>
              </React.Fragment>
            );
          })}
          {/* Trailing baseline extends cleanly across remaining width to panel right edge */}
          <span aria-hidden="true" className="flex-1 min-w-[4px] border-b border-white/15" />
        </div>

        {rightSlot && (
          <div className="flex items-center gap-1.5 pl-2 pb-1 shrink-0 border-b border-white/15">
            {rightSlot}
          </div>
        )}
      </div>

      <div
        role="tabpanel"
        className={`border-x border-b border-white/15 ${surfaceClassName} ${
          activeIdx === 0 && !rightSlot ? 'rounded-b-xl rounded-tr-xl' : 'rounded-b-xl'
        } ${panelClassName}`}
      >
        {children}
      </div>
    </div>
  );
}
