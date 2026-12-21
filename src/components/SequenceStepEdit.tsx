import React from 'react';

type SequenceStepEditProps = {
  active: boolean;
  variant: 'viewport' | 'tool-button';
  step: number;
  steps: number;
  title: string;
  instruction: string;
  children?: React.ReactNode;
};

export function SequenceStepEdit({
  active,
  variant,
  step,
  steps,
  title,
  instruction,
  children,
}: SequenceStepEditProps) {
  if (variant === 'tool-button') {
    return (
      <div className={active ? 'relative shrink-0 rounded-xl' : 'contents'}>
        {active && (
          <>
            <span
              aria-hidden="true"
              className="pointer-events-none absolute -inset-0.5 rounded-xl bg-orange-400/50 blur-[4px] seq-step-glow"
            />
            <span
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 z-10 rounded-xl ring-2 ring-orange-200 seq-step-ring"
            />
          </>
        )}
        <div className={active ? 'relative z-10 rounded-xl seq-step-bounce' : 'contents'}>
          {children}
        </div>
        {active && (
          <span
            aria-hidden="true"
            className="pointer-events-none absolute -top-1.5 -right-1.5 z-20 flex items-center justify-center rounded-full bg-white px-1.5 py-0.5 text-[9px] font-extrabold leading-none text-orange-600 shadow-md ring-1 ring-orange-400 animate-bounce"
          >
            {step}/{steps}
          </span>
        )}
      </div>
    );
  }

  if (!active) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="pointer-events-none absolute top-12 left-1/2 z-30 w-[calc(100%-1.5rem)] max-w-sm -translate-x-1/2 rounded-xl border border-orange-400/50 bg-[#171b24]/95 px-3.5 py-3 text-center shadow-xl backdrop-blur-sm"
    >
      <div className="mb-1 flex items-center justify-center gap-2">
        <span className="h-1.5 w-1.5 rounded-full bg-orange-300 motion-safe:animate-ping" />
        <span className="text-[11px] font-bold uppercase tracking-wider text-orange-200">
          {title} · Step {step}/{steps}
        </span>
      </div>
      <p className="text-sm font-medium leading-snug text-white">{instruction}</p>
      <p className="mt-1 text-[10px] text-slate-400">Lepaskan sentuhan untuk lanjut ke tahap berikutnya</p>
    </div>
  );
}
