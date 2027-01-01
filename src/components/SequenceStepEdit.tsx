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
          <span
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 z-20 rounded-xl ring-2 ring-inset ring-amber-200/95 seq-step-ring"
          />
        )}
        <div className={active ? 'relative z-10 rounded-xl seq-step-bounce' : 'contents'}>
          {children}
        </div>
        {active && (
          <span
            aria-hidden="true"
            className="pointer-events-none absolute top-0.5 right-0.5 z-30 flex items-center justify-center rounded-md bg-slate-950/90 px-1 py-[1px] text-[8px] font-extrabold leading-none text-amber-200 shadow-sm ring-1 ring-amber-300/80"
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
      className="pointer-events-none absolute top-12 left-1/2 z-[99980] w-[calc(100%-1.5rem)] max-w-sm -translate-x-1/2 rounded-xl border border-amber-400/50 bg-[#171b24]/95 px-3.5 py-3 text-center shadow-xl backdrop-blur-sm"
    >
      <div className="mb-1 flex items-center justify-center gap-2">
        <span className="h-1.5 w-1.5 rounded-full bg-amber-300 motion-safe:animate-ping" />
        <span className="text-[11px] font-bold uppercase tracking-wider text-amber-200">
          {title} · Step {step}/{steps}
        </span>
      </div>
      <p className="text-sm font-medium leading-snug text-white">{instruction}</p>
      <p className="mt-1 text-[10px] text-slate-400">Lepaskan sentuhan untuk lanjut ke tahap berikutnya</p>
    </div>
  );
}
