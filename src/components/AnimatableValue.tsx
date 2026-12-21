import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  getPropertyTrack,
  hasPropertyKeyframeNear,
  sampleAllPropertyTracks,
} from '../engine/animationEngine';
import {
  AnimatableValue,
  AnimatableValueType,
  SceneAnimationState,
} from '../engine/types';
import { ColorPicker } from './ColorPicker';

export interface AnimationPropertyContextValue {
  animation: SceneAnimationState;
  time: number;
  playing: boolean;
  autoKey: boolean;
  sampledValues: Record<string, AnimatableValue>;
  setKeyframe: (
    propertyId: string,
    label: string,
    value: AnimatableValue,
    valueType: AnimatableValueType
  ) => void;
  toggleKeyframe: (
    propertyId: string,
    label: string,
    value: AnimatableValue,
    valueType: AnimatableValueType
  ) => void;
  clearTrack: (propertyId: string) => void;
}

const AnimationPropertyContext = createContext<AnimationPropertyContextValue | null>(
  null
);

export interface AnimationPropertyProviderProps {
  animation: SceneAnimationState;
  time: number;
  playing: boolean;
  onSetKeyframe: (
    propertyId: string,
    label: string,
    value: AnimatableValue,
    valueType: AnimatableValueType
  ) => void;
  onToggleKeyframe: (
    propertyId: string,
    label: string,
    value: AnimatableValue,
    valueType: AnimatableValueType
  ) => void;
  onClearTrack: (propertyId: string) => void;
  children: React.ReactNode;
}

export const AnimationPropertyProvider: React.FC<AnimationPropertyProviderProps> = ({
  animation,
  time,
  playing,
  onSetKeyframe,
  onToggleKeyframe,
  onClearTrack,
  children,
}) => {
  const sampledValues = useMemo(
    () => sampleAllPropertyTracks(animation, time),
    [animation, time]
  );

  const ctxValue = useMemo<AnimationPropertyContextValue>(
    () => ({
      animation,
      time,
      playing,
      autoKey: animation.autoKey,
      sampledValues,
      setKeyframe: onSetKeyframe,
      toggleKeyframe: onToggleKeyframe,
      clearTrack: onClearTrack,
    }),
    [animation, time, playing, sampledValues, onSetKeyframe, onToggleKeyframe, onClearTrack]
  );

  return (
    <AnimationPropertyContext.Provider value={ctxValue}>
      {children}
    </AnimationPropertyContext.Provider>
  );
};

export function useAnimationPropertyContext(): AnimationPropertyContextValue | null {
  return useContext(AnimationPropertyContext);
}

function valuesEqual(a: AnimatableValue, b: AnimatableValue, type: AnimatableValueType): boolean {
  if (type === 'number') {
    const na = typeof a === 'number' ? a : Number(a);
    const nb = typeof b === 'number' ? b : Number(b);
    if (!Number.isFinite(na) || !Number.isFinite(nb)) return Object.is(a, b);
    return Math.abs(na - nb) < 1e-4;
  }
  return a === b;
}

export interface UseAnimatablePropertyOptions<T extends AnimatableValue> {
  id: string;
  label: string;
  value: T;
  valueType: AnimatableValueType;
  onChange?: (next: T) => void;
  /** Optional hook called only when playback/scrubbing drives a new value */
  onApplyAnimatedValue?: (next: T) => void;
  /** Set false if you only want manual keyframing without auto-driving state during scrub */
  syncFromTimeline?: boolean;
}

export interface AnimatablePropertyBinding<T extends AnimatableValue> {
  value: T;
  isAnimated: boolean;
  isKeyframed: boolean;
  keyframeCount: number;
  time: number;
  autoKey: boolean;
  onChange: (next: T, opts?: { skipAutoKey?: boolean }) => void;
  onToggleKeyframe: () => void;
  onSetKeyframe: (overrideValue?: T) => void;
  onClearTrack: () => void;
}

/**
 * Reusable hook that makes any arbitrary React value (number, text, color, boolean)
 * keyframable and auto-synced with the global Animation Engine timeline.
 */
export function useAnimatableProperty<T extends AnimatableValue>({
  id,
  label,
  value,
  valueType,
  onChange,
  onApplyAnimatedValue,
  syncFromTimeline = true,
}: UseAnimatablePropertyOptions<T>): AnimatablePropertyBinding<T> {
  const ctx = useContext(AnimationPropertyContext);
  const track = ctx ? getPropertyTrack(ctx.animation, id) : undefined;
  const isAnimated = Boolean(track && track.keyframes.length > 0 && !track.muted);
  const isKeyframed = ctx ? hasPropertyKeyframeNear(ctx.animation, id, ctx.time) : false;
  const sampled = ctx?.sampledValues[id];

  const onApplyRef = useRef(onApplyAnimatedValue ?? onChange);
  onApplyRef.current = onApplyAnimatedValue ?? onChange;
  const currentValRef = useRef<T>(value);
  currentValRef.current = value;
  const applyingRef = useRef(false);
  const lastSampledKeyRef = useRef<string>('');
  const lastIdRef = useRef<string>(id);
  const [manualOverride, setManualOverride] = useState<{
    value: T;
    atTime: number;
  } | null>(null);
  const manualOverrideRef = useRef(manualOverride);
  manualOverrideRef.current = manualOverride;

  // Reset cached sync state when the bound property ID changes
  useEffect(() => {
    if (lastIdRef.current !== id) {
      lastIdRef.current = id;
      lastSampledKeyRef.current = '';
      setManualOverride((prev) => (prev === null ? prev : null));
    }
  }, [id]);

  // Clear manual override only when one actually exists and playhead moves or playback starts
  const ctxTime = ctx?.time ?? 0;
  const ctxPlaying = ctx?.playing ?? false;
  useEffect(() => {
    if (!ctx) return;
    setManualOverride((prev) => {
      if (!prev) return prev;
      if (ctxPlaying || Math.abs(prev.atTime - ctxTime) > 1e-4) {
        return null;
      }
      return prev;
    });
  }, [ctx, ctxTime, ctxPlaying]);

  // Drive bound React state when the playhead moves or keyframes are edited
  useEffect(() => {
    if (!ctx || !syncFromTimeline || !isAnimated || sampled === undefined) return;
    const ov = manualOverrideRef.current;
    if (ov && !ctxPlaying && Math.abs(ov.atTime - ctxTime) <= 1e-4) {
      return;
    }
    const sampledKey = `${id}:${ctxTime.toFixed(3)}:${String(sampled)}`;
    if (lastSampledKeyRef.current === sampledKey) return;
    if (valuesEqual(currentValRef.current, sampled, valueType)) {
      lastSampledKeyRef.current = sampledKey;
      return;
    }
    lastSampledKeyRef.current = sampledKey;
    applyingRef.current = true;
    try {
      onApplyRef.current?.(sampled as T);
    } finally {
      applyingRef.current = false;
    }
  }, [id, ctx, ctxTime, ctxPlaying, sampled, isAnimated, syncFromTimeline, valueType]);

  const hasActiveOverride = Boolean(
    manualOverride && ctx && !ctxPlaying && Math.abs(manualOverride.atTime - ctxTime) <= 1e-4
  );
  const effectiveValue = (
    hasActiveOverride
      ? manualOverride!.value
      : isAnimated && sampled !== undefined
      ? sampled
      : value
  ) as T;

  const handleChange = useCallback(
    (next: T, opts?: { skipAutoKey?: boolean }) => {
      onChange?.(next);
      if (ctx && !applyingRef.current) {
        if (ctx.autoKey && !opts?.skipAutoKey) {
          setManualOverride(null);
          ctx.setKeyframe(id, label, next, valueType);
        } else if (isAnimated) {
          setManualOverride({ value: next, atTime: ctx.time });
        }
      }
    },
    [ctx, id, label, onChange, valueType, isAnimated]
  );

  const handleToggleKeyframe = useCallback(() => {
    if (!ctx) return;
    setManualOverride(null);
    ctx.toggleKeyframe(id, label, effectiveValue, valueType);
  }, [ctx, id, label, effectiveValue, valueType]);

  const handleSetKeyframe = useCallback(
    (overrideValue?: T) => {
      if (!ctx) return;
      setManualOverride(null);
      ctx.setKeyframe(id, label, overrideValue ?? effectiveValue, valueType);
    },
    [ctx, id, label, effectiveValue, valueType]
  );

  const handleClearTrack = useCallback(() => {
    setManualOverride(null);
    ctx?.clearTrack(id);
  }, [ctx, id]);

  return {
    value: effectiveValue,
    isAnimated,
    isKeyframed,
    keyframeCount: track?.keyframes.length ?? 0,
    time: ctx?.time ?? 0,
    autoKey: ctx?.autoKey ?? false,
    onChange: handleChange,
    onToggleKeyframe: handleToggleKeyframe,
    onSetKeyframe: handleSetKeyframe,
    onClearTrack: handleClearTrack,
  };
}

export interface KeyframeDiamondButtonProps {
  isAnimated: boolean;
  isKeyframed: boolean;
  keyframeCount?: number;
  label?: string;
  onClick: () => void;
  className?: string;
}

/**
 * Compact Blender-inspired diamond keyframe toggle:
 * - Hollow slate: not animated
 * - Cyan outline/tint: animated track (between keyframes)
 * - Solid amber: keyframe exists at current playhead time
 */
export const KeyframeDiamondButton: React.FC<KeyframeDiamondButtonProps> = ({
  isAnimated,
  isKeyframed,
  keyframeCount = 0,
  label = 'Properti',
  onClick,
  className = '',
}) => {
  const title = isKeyframed
    ? `Hapus keyframe "${label}" di waktu ini`
    : isAnimated
    ? `Tambah/update keyframe "${label}" (${keyframeCount} key)`
    : `Animasikan "${label}" (buat keyframe)`;

  return (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation();
        onClick();
      }}
      title={title}
      aria-label={title}
      aria-pressed={isKeyframed}
      className={`shrink-0 w-6 h-6 rounded-md flex items-center justify-center transition-colors hover:bg-white/10 active:scale-90 ${className}`}
    >
      <span
        className={`w-2.5 h-2.5 rotate-45 border transition-all ${
          isKeyframed
            ? 'bg-amber-400 border-amber-200 scale-110 shadow-[0_0_6px_rgba(251,191,36,0.75)]'
            : isAnimated
            ? 'bg-cyan-400/35 border-cyan-300'
            : 'bg-transparent border-slate-500 hover:border-slate-300'
        }`}
      />
    </button>
  );
};

export interface AnimatablePropertyProps<T extends AnimatableValue>
  extends UseAnimatablePropertyOptions<T> {
  className?: string;
  showKeyframeButton?: boolean;
  children: (binding: AnimatablePropertyBinding<T>) => React.ReactNode;
}

/**
 * Generic render-prop wrapper component for turning ANY input, slider,
 * color picker, or custom React control into an animatable property.
 */
export function AnimatableProperty<T extends AnimatableValue>({
  className = '',
  showKeyframeButton = true,
  children,
  ...options
}: AnimatablePropertyProps<T>) {
  const binding = useAnimatableProperty(options);
  return (
    <div
      className={`flex items-center gap-1.5 min-w-0 ${
        binding.isKeyframed
          ? 'ring-1 ring-amber-400/50 rounded-lg'
          : binding.isAnimated
          ? 'ring-1 ring-cyan-400/35 rounded-lg'
          : ''
      } ${className}`}
    >
      <div className="flex-1 min-w-0">{children(binding)}</div>
      {showKeyframeButton && (
        <KeyframeDiamondButton
          isAnimated={binding.isAnimated}
          isKeyframed={binding.isKeyframed}
          keyframeCount={binding.keyframeCount}
          label={options.label}
          onClick={binding.onToggleKeyframe}
        />
      )}
    </div>
  );
}

export interface AnimatableTextBoxProps {
  id: string;
  label: string;
  value: number | string;
  valueType?: 'number' | 'text';
  onChange: (next: number | string) => void;
  min?: number;
  max?: number;
  step?: number;
  precision?: number;
  placeholder?: string;
  labelWidthClass?: string;
  className?: string;
  inputClassName?: string;
  syncFromTimeline?: boolean;
}

/**
 * Ready-to-use wrapper for any arbitrary numeric or text input box.
 * Supports typing freely while focused, commits on Enter/blur (or live for valid numbers),
 * and includes a diamond keyframe toggle synced with the Animation Engine.
 */
export const AnimatableTextBox: React.FC<AnimatableTextBoxProps> = ({
  id,
  label,
  value,
  valueType = typeof value === 'number' ? 'number' : 'text',
  onChange,
  min,
  max,
  step = 0.1,
  precision = 2,
  placeholder,
  labelWidthClass = 'w-20',
  className = '',
  inputClassName = '',
  syncFromTimeline = true,
}) => {
  const binding = useAnimatableProperty<number | string>({
    id,
    label,
    value,
    valueType,
    onChange,
    syncFromTimeline,
  });

  const [focused, setFocused] = useState(false);
  const [draft, setDraft] = useState<string>(() =>
    valueType === 'number' && typeof binding.value === 'number'
      ? Number.isInteger(step)
        ? String(Math.round(binding.value))
        : binding.value.toFixed(precision)
      : String(binding.value ?? '')
  );

  useEffect(() => {
    if (focused) return;
    const formatted =
      valueType === 'number' && typeof binding.value === 'number'
        ? Number.isInteger(step)
          ? String(Math.round(binding.value))
          : binding.value.toFixed(precision)
        : String(binding.value ?? '');
    setDraft((prev) => (prev === formatted ? prev : formatted));
  }, [binding.value, focused, precision, step, valueType]);

  const commitDraft = (raw: string) => {
    if (valueType === 'number') {
      const parsed = parseFloat(raw);
      if (!Number.isFinite(parsed)) {
        setDraft(
          typeof binding.value === 'number' ? binding.value.toFixed(precision) : String(binding.value)
        );
        return;
      }
      let next = parsed;
      if (min !== undefined) next = Math.max(min, next);
      if (max !== undefined) next = Math.min(max, next);
      binding.onChange(next);
      setDraft(Number.isInteger(step) ? String(Math.round(next)) : next.toFixed(precision));
    } else {
      binding.onChange(raw);
    }
  };

  return (
    <div className={`flex items-center gap-2 text-xs text-slate-200 ${className}`}>
      {label && (
        <span className={`${labelWidthClass} shrink-0 text-slate-300 truncate`}>
          {label}
        </span>
      )}
      <input
        type={valueType === 'number' ? 'number' : 'text'}
        inputMode={valueType === 'number' ? 'decimal' : 'text'}
        min={valueType === 'number' ? min : undefined}
        max={valueType === 'number' ? max : undefined}
        step={valueType === 'number' ? step : undefined}
        placeholder={placeholder}
        value={draft}
        onFocus={() => setFocused(true)}
        onChange={(e) => {
          const raw = e.target.value;
          setDraft(raw);
          if (valueType === 'number') {
            const parsed = parseFloat(raw);
            if (Number.isFinite(parsed)) {
              let next = parsed;
              if (min !== undefined) next = Math.max(min, next);
              if (max !== undefined) next = Math.min(max, next);
              binding.onChange(next);
            }
          } else {
            binding.onChange(raw);
          }
        }}
        onBlur={() => {
          setFocused(false);
          commitDraft(draft);
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            (e.currentTarget as HTMLInputElement).blur();
          }
        }}
        className={`flex-1 min-w-0 h-8 px-2.5 rounded-lg bg-[#181c24] border text-xs outline-none transition-colors ${
          valueType === 'number' ? 'font-mono-num' : ''
        } ${
          binding.isKeyframed
            ? 'border-amber-400 text-amber-100 bg-amber-500/10'
            : binding.isAnimated
            ? 'border-cyan-400/70 text-cyan-100 bg-cyan-500/5'
            : 'border-white/10 text-slate-100 focus:border-sky-400/70'
        } ${inputClassName}`}
      />
      <KeyframeDiamondButton
        isAnimated={binding.isAnimated}
        isKeyframed={binding.isKeyframed}
        keyframeCount={binding.keyframeCount}
        label={label}
        onClick={binding.onToggleKeyframe}
      />
    </div>
  );
};

export interface AnimatableSliderProps {
  id: string;
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  onChangeLive: (next: number) => void;
  onCommit?: (next: number) => void;
  formatValue?: (val: number) => string;
  labelWidthClass?: string;
  valueWidthClass?: string;
  editableValue?: boolean;
  className?: string;
  syncFromTimeline?: boolean;
}

/**
 * Ready-to-use wrapper for any range slider with an inline readout
 * (optionally clickable to type an exact value) and a diamond keyframe toggle.
 */
export const AnimatableSlider: React.FC<AnimatableSliderProps> = ({
  id,
  label,
  value,
  min,
  max,
  step = 0.01,
  onChangeLive,
  onCommit,
  formatValue,
  labelWidthClass = 'w-16',
  valueWidthClass = 'w-12',
  editableValue = true,
  className = '',
  syncFromTimeline = true,
}) => {
  const binding = useAnimatableProperty<number>({
    id,
    label,
    value,
    valueType: 'number',
    onChange: onChangeLive,
    onApplyAnimatedValue: onChangeLive,
    syncFromTimeline,
  });

  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState('');

  const displayText = formatValue
    ? formatValue(binding.value)
    : Number.isInteger(step)
    ? String(Math.round(binding.value))
    : binding.value.toFixed(2);

  const commitText = () => {
    setEditing(false);
    const parsed = parseFloat(draft);
    if (!Number.isFinite(parsed)) return;
    const clamped = Math.max(min, Math.min(max, parsed));
    binding.onChange(clamped);
    onCommit?.(clamped);
  };

  return (
    <div className={`flex items-center gap-2 text-xs text-slate-200 min-w-0 ${className}`}>
      <span className={`${labelWidthClass} shrink-0 text-slate-300 truncate`}>
        {label}
      </span>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={Math.max(min, Math.min(max, binding.value))}
        onChange={(e) => {
          const next = parseFloat(e.target.value);
          binding.onChange(next, { skipAutoKey: true });
        }}
        onPointerUp={(e) => {
          const next = parseFloat((e.target as HTMLInputElement).value);
          onCommit?.(next);
          if (binding.autoKey) {
            binding.onSetKeyframe(next);
          }
        }}
        onTouchEnd={(e) => {
          const next = parseFloat((e.target as HTMLInputElement).value);
          onCommit?.(next);
          if (binding.autoKey) {
            binding.onSetKeyframe(next);
          }
        }}
        className={`touch-slider flex-1 min-w-0 ${
          binding.isKeyframed
            ? 'accent-amber-400'
            : binding.isAnimated
            ? 'accent-cyan-400'
            : ''
        }`}
      />
      {editableValue && editing ? (
        <input
          type="number"
          inputMode="decimal"
          autoFocus
          min={min}
          max={max}
          step={step}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={commitText}
          onKeyDown={(e) => {
            if (e.key === 'Enter') commitText();
            if (e.key === 'Escape') setEditing(false);
          }}
          className={`${valueWidthClass} shrink-0 h-6 px-1 rounded bg-[#111318] border border-sky-400 text-[11px] font-mono-num text-right text-slate-100 outline-none`}
        />
      ) : (
        <button
          type="button"
          onClick={() => {
            if (!editableValue) return;
            setDraft(
              Number.isInteger(step)
                ? String(Math.round(binding.value))
                : binding.value.toFixed(2)
            );
            setEditing(true);
          }}
          title={editableValue ? 'Ketuk untuk mengetik nilai langsung' : undefined}
          className={`${valueWidthClass} shrink-0 text-right font-mono-num rounded px-0.5 transition-colors ${
            editableValue ? 'hover:bg-white/10' : 'cursor-default'
          } ${
            binding.isKeyframed
              ? 'text-amber-300 font-semibold'
              : binding.isAnimated
              ? 'text-cyan-300'
              : 'text-slate-200'
          }`}
        >
          {displayText}
        </button>
      )}
      <KeyframeDiamondButton
        isAnimated={binding.isAnimated}
        isKeyframed={binding.isKeyframed}
        keyframeCount={binding.keyframeCount}
        label={label}
        onClick={binding.onToggleKeyframe}
      />
    </div>
  );
};

export interface AnimatableColorProps {
  id: string;
  label: string;
  value: string;
  onChange: (next: string) => void;
  labelWidthClass?: string;
  className?: string;
  syncFromTimeline?: boolean;
}

/**
 * Ready-to-use wrapper for an animatable color swatch + hex textbox.
 */
export const AnimatableColor: React.FC<AnimatableColorProps> = ({
  id,
  label,
  value,
  onChange,
  labelWidthClass = 'w-16',
  className = '',
  syncFromTimeline = true,
}) => {
  const binding = useAnimatableProperty<string>({
    id,
    label,
    value,
    valueType: 'color',
    onChange,
    syncFromTimeline,
  });

  return (
    <div className={`flex items-center gap-2 text-xs text-slate-200 ${className}`}>
      <span className={`${labelWidthClass} shrink-0 text-slate-300 truncate`}>
        {label}
      </span>
      <ColorPicker
        value={binding.value}
        onChange={binding.onChange}
        ariaLabel={label}
        swatchClassName="w-8 h-7 shrink-0"
        borderClassName={
          binding.isKeyframed
            ? 'border-amber-400'
            : binding.isAnimated
            ? 'border-cyan-400'
            : 'border-white/15'
        }
      />
      <input
        type="text"
        value={binding.value}
        onChange={(e) => binding.onChange(e.target.value)}
        className={`flex-1 min-w-0 h-7 px-2 rounded-lg bg-[#181c24] border text-[11px] font-mono-num uppercase outline-none ${
          binding.isKeyframed
            ? 'border-amber-400 text-amber-100'
            : binding.isAnimated
            ? 'border-cyan-400/70 text-cyan-100'
            : 'border-white/10 text-slate-200'
        }`}
      />
      <KeyframeDiamondButton
        isAnimated={binding.isAnimated}
        isKeyframed={binding.isKeyframed}
        keyframeCount={binding.keyframeCount}
        label={label}
        onClick={binding.onToggleKeyframe}
      />
    </div>
  );
};

export interface AnimatableToggleProps {
  id: string;
  label: string;
  value: boolean;
  onChange: (next: boolean) => void;
  onText?: string;
  offText?: string;
  className?: string;
  syncFromTimeline?: boolean;
}

/**
 * Ready-to-use wrapper for an animatable boolean toggle button.
 */
export const AnimatableToggle: React.FC<AnimatableToggleProps> = ({
  id,
  label,
  value,
  onChange,
  onText = 'ON',
  offText = 'OFF',
  className = '',
  syncFromTimeline = true,
}) => {
  const binding = useAnimatableProperty<boolean>({
    id,
    label,
    value,
    valueType: 'boolean',
    onChange,
    syncFromTimeline,
  });

  return (
    <div className={`flex items-center gap-1.5 ${className}`}>
      <button
        type="button"
        onClick={() => binding.onChange(!binding.value)}
        className={`flex-1 min-h-[38px] px-3 rounded-xl border text-xs font-medium flex items-center justify-between transition-colors ${
          binding.isKeyframed
            ? 'bg-amber-500/15 border-amber-400 text-amber-100'
            : binding.value
            ? 'bg-[#252b38] border-cyan-400/50 text-slate-100'
            : 'bg-[#181c24] border-white/10 text-slate-400'
        }`}
      >
        <span className="truncate">{label}</span>
        <span className="font-semibold ml-2">{binding.value ? onText : offText}</span>
      </button>
      <KeyframeDiamondButton
        isAnimated={binding.isAnimated}
        isKeyframed={binding.isKeyframed}
        keyframeCount={binding.keyframeCount}
        label={label}
        onClick={binding.onToggleKeyframe}
      />
    </div>
  );
};
