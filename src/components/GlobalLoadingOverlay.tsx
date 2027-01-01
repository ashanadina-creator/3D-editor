import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { Loader2 } from 'lucide-react';

export interface GlobalLoadingState {
  active: boolean;
  label: string;
  detail?: string;
  /** Progress from 0 to 100. Use null/undefined for indeterminate shimmer bar. */
  progress: number | null;
}

export interface GlobalLoadingOptions {
  label: string;
  detail?: string;
  /** Initial progress percentage (0..100) or null for indeterminate. */
  progress?: number | null;
  /**
   * Optional delay (ms) before showing the overlay so ultra-fast tasks (<100ms)
   * never flicker the screen. Defaults to 0 (show immediately).
   */
  delayMs?: number;
}

export type GlobalLoadingReporter = (
  progress: number | null,
  detail?: string,
  label?: string
) => void;

export interface GlobalLoadingContextValue {
  state: GlobalLoadingState;
  showLoading: (options: GlobalLoadingOptions) => void;
  updateLoading: (patch: Partial<Omit<GlobalLoadingState, 'active'>>) => void;
  hideLoading: () => void;
  runWithLoading: <T>(
    options: GlobalLoadingOptions,
    task: (report: GlobalLoadingReporter) => Promise<T> | T
  ) => Promise<T>;
}

const DEFAULT_STATE: GlobalLoadingState = {
  active: false,
  label: 'Memproses...',
  detail: undefined,
  progress: null,
};

function clampProgress(value: number | null | undefined): number | null {
  if (typeof value !== 'number' || !Number.isFinite(value)) return null;
  return Math.max(0, Math.min(100, Math.round(value)));
}

function waitForPaint(): Promise<void> {
  return new Promise((resolve) => {
    if (typeof window !== 'undefined' && typeof window.requestAnimationFrame === 'function') {
      window.requestAnimationFrame(() => {
        window.setTimeout(resolve, 0);
      });
    } else {
      setTimeout(resolve, 0);
    }
  });
}

function blockEvent(e: React.SyntheticEvent) {
  e.preventDefault();
  e.stopPropagation();
}

export interface GlobalLoadingOverlayProps {
  state: GlobalLoadingState;
}

/**
 * Reusable full-screen blocking loading overlay with:
 * - Transparent black backdrop that absorbs all touch/pointer/wheel events
 * - Centered spinning loading icon and concise status text
 * - Bottom-docked evaluation progress bar (determinate or indeterminate)
 */
export const GlobalLoadingOverlay: React.FC<GlobalLoadingOverlayProps> = ({ state }) => {
  if (!state.active) return null;
  const pct = clampProgress(state.progress);

  return (
    <div
      className="fixed inset-0 z-[99999] bg-black/55 touch-none select-none cursor-wait pointer-events-auto flex flex-col items-center justify-center"
      role="status"
      aria-live="polite"
      aria-busy="true"
      onPointerDown={blockEvent}
      onPointerMove={blockEvent}
      onPointerUp={blockEvent}
      onPointerCancel={blockEvent}
      onTouchStart={blockEvent}
      onTouchMove={blockEvent}
      onTouchEnd={blockEvent}
      onMouseDown={blockEvent}
      onClick={blockEvent}
      onDoubleClick={blockEvent}
      onContextMenu={blockEvent}
      onWheel={blockEvent}
    >
      {/* Center spinning loader */}
      <div className="flex flex-col items-center gap-3 px-6 py-5 rounded-2xl bg-[#11161f]/90 border border-white/12 shadow-2xl max-w-[82vw]">
        <div className="relative flex items-center justify-center w-14 h-14">
          <div className="absolute inset-0 rounded-full border-2 border-cyan-400/20" />
          <Loader2 className="w-11 h-11 text-cyan-300 animate-spin" />
        </div>
        <div className="text-center space-y-0.5">
          <div className="text-xs font-semibold tracking-wide text-slate-100">
            {state.label}
          </div>
          {state.detail && (
            <div className="text-[11px] text-slate-400 font-mono-num">
              {state.detail}
            </div>
          )}
        </div>
      </div>

      {/* Bottom evaluation progress bar */}
      <div className="fixed inset-x-0 bottom-0 bg-[#0c1017]/95 border-t border-white/12 px-4 pt-2.5 pb-[max(0.75rem,env(safe-area-inset-bottom))] shadow-[0_-8px_24px_rgba(0,0,0,0.45)]">
        <div className="max-w-xl mx-auto space-y-1.5">
          <div className="flex items-center justify-between gap-3 text-[11px]">
            <span className="text-slate-200 font-medium truncate">
              {state.detail ? `${state.label} — ${state.detail}` : state.label}
            </span>
            <span className="text-cyan-300 font-mono-num font-semibold shrink-0">
              {pct !== null ? `${pct}%` : '•••'}
            </span>
          </div>
          <div className="w-full h-2 rounded-full bg-white/10 overflow-hidden relative">
            {pct !== null ? (
              <div
                className="h-full rounded-full bg-gradient-to-r from-cyan-400 via-sky-400 to-emerald-400 transition-[width] duration-150 ease-out"
                style={{ width: `${pct}%` }}
              />
            ) : (
              <div className="global-progress-indeterminate h-full w-2/5 rounded-full bg-gradient-to-r from-transparent via-cyan-300 to-transparent" />
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

const NOOP_CONTEXT: GlobalLoadingContextValue = {
  state: DEFAULT_STATE,
  showLoading: () => undefined,
  updateLoading: () => undefined,
  hideLoading: () => undefined,
  runWithLoading: async (_opts, task) => task(() => undefined),
};

const GlobalLoadingContext = createContext<GlobalLoadingContextValue>(NOOP_CONTEXT);

export const GlobalLoadingProvider: React.FC<{ children: React.ReactNode }> = ({
  children,
}) => {
  const [state, setState] = useState<GlobalLoadingState>(DEFAULT_STATE);
  const depthRef = useRef(0);
  const delayTimerRef = useRef<number | null>(null);
  const pendingStateRef = useRef<GlobalLoadingState | null>(null);

  const clearDelayTimer = useCallback(() => {
    if (delayTimerRef.current !== null && typeof window !== 'undefined') {
      window.clearTimeout(delayTimerRef.current);
      delayTimerRef.current = null;
    }
  }, []);

  useEffect(() => clearDelayTimer, [clearDelayTimer]);

  const showLoading = useCallback(
    (options: GlobalLoadingOptions) => {
      depthRef.current += 1;
      clearDelayTimer();
      const next: GlobalLoadingState = {
        active: true,
        label: options.label,
        detail: options.detail,
        progress: clampProgress(options.progress),
      };
      pendingStateRef.current = next;

      const delay = Math.max(0, options.delayMs ?? 0);
      if (delay > 0 && typeof window !== 'undefined') {
        delayTimerRef.current = window.setTimeout(() => {
          delayTimerRef.current = null;
          if (depthRef.current > 0 && pendingStateRef.current) {
            setState(pendingStateRef.current);
          }
        }, delay);
      } else {
        setState(next);
      }
    },
    [clearDelayTimer]
  );

  const updateLoading = useCallback(
    (patch: Partial<Omit<GlobalLoadingState, 'active'>>) => {
      const prev = pendingStateRef.current ?? DEFAULT_STATE;
      const merged: GlobalLoadingState = {
        active: true,
        label: patch.label ?? prev.label,
        detail: patch.detail !== undefined ? patch.detail : prev.detail,
        progress: patch.progress !== undefined ? clampProgress(patch.progress) : prev.progress,
      };
      pendingStateRef.current = merged;

      // If still waiting on delay timer, only buffer the update; otherwise push live.
      if (delayTimerRef.current === null && depthRef.current > 0) {
        setState(merged);
      }
    },
    []
  );

  const hideLoading = useCallback(() => {
    depthRef.current = Math.max(0, depthRef.current - 1);
    if (depthRef.current === 0) {
      clearDelayTimer();
      pendingStateRef.current = null;
      setState(DEFAULT_STATE);
    }
  }, [clearDelayTimer]);

  const runWithLoading = useCallback(
    async <T,>(
      options: GlobalLoadingOptions,
      task: (report: GlobalLoadingReporter) => Promise<T> | T
    ): Promise<T> => {
      showLoading(options);
      const report: GlobalLoadingReporter = (progress, detail, label) => {
        updateLoading({ progress, detail, label });
      };
      try {
        // Yield a frame before running work so the overlay & spinner paint immediately.
        if ((options.delayMs ?? 0) === 0) {
          await waitForPaint();
        }
        return await task(report);
      } finally {
        hideLoading();
      }
    },
    [showLoading, updateLoading, hideLoading]
  );

  const value = useMemo<GlobalLoadingContextValue>(
    () => ({
      state,
      showLoading,
      updateLoading,
      hideLoading,
      runWithLoading,
    }),
    [state, showLoading, updateLoading, hideLoading, runWithLoading]
  );

  return (
    <GlobalLoadingContext.Provider value={value}>
      {children}
      <GlobalLoadingOverlay state={state} />
    </GlobalLoadingContext.Provider>
  );
};

export function useGlobalLoading(): GlobalLoadingContextValue {
  return useContext(GlobalLoadingContext);
}
