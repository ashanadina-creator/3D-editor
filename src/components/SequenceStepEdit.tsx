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
      <div className={active ? 'relative shrink-0 rounded-xl ring-2 ring-orange-300 ring-offset-2 ring-offset-[#161920] motion-safe:animate-pulse' : 'contents'}>
        {children}
      </div>
    );
  }

  if (!active) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="pointer-events-none absolute top-12 left-1/2 z-30 w-[min( calc(100%-1.5rem), 24rem)] -translate-x-1/2 rounded-xl border border-orange-400/50 bg-[#171b24]/95 px-3.5 py-3 text-center shadow-xl backdrop-blur-sm"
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
