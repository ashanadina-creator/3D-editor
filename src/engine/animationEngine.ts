import {
  ActionBlendSpace1D,
  AnimatableValue,
  AnimatableValueType,
  AnimatedCameraPreviewState,
  AnimatedObjectPreviewState,
  AnimationEasing,
  AnimationFramePreview,
  AnimationTrack,
  AnimationTrackKeyframe,
  AnimationTrackKind,
  ArmatureData,
  BlendSpace1DCurve,
  ConstraintDefinition,
  CustomPropertyDefinition,
  DriverTransformChannel,
  ObjectAnimationClip,
  SceneActionClipRef,
  SceneActionItem,
  SceneAnimationState,
  SceneObject,
  Vec3,
} from './types';
import { sampleArmatureAnimation } from './rigging';
import { computeMeshOrigin } from './meshModifiers';
import { evaluateCustomPropertyDrivers } from './driverEngine';
import { evaluateObjectConstraints } from './constraintEngine';

export const ANIMATION_EASINGS: { id: AnimationEasing; label: string; short: string }[] = [
  { id: 'linear', label: 'Linear', short: 'Lin' },
  { id: 'smooth', label: 'Smooth', short: 'Smt' },
  { id: 'easeIn', label: 'Ease In', short: 'In' },
  { id: 'easeOut', label: 'Ease Out', short: 'Out' },
  { id: 'easeInOut', label: 'Ease In-Out', short: 'InOut' },
  { id: 'bounce', label: 'Bounce', short: 'Bnc' },
  { id: 'step', label: 'Step (Hold)', short: 'Step' },
];

export const TRACK_COLORS: Record<AnimationTrackKind, string> = {
  armature: '#f59e0b',
  object: '#38bdf8',
  material: '#c084fc',
  modifier: '#34d399',
  camera: '#fb7185',
  property: '#22d3ee',
};

export function createDefaultSceneAnimation(): SceneAnimationState {
  return {
    duration: 3.0,
    fps: 30,
    loop: true,
    speed: 1.0,
    autoKey: false,
    defaultEasing: 'smooth',
    tracks: [],
    objectClips: [],
    activeClipByObject: {},
    actions: [],
    activeActionId: null,
  };
}

export function evaluateEasing(tRaw: number, easing: AnimationEasing): number {
  const t = Math.max(0, Math.min(1, tRaw));
  switch (easing) {
    case 'linear':
      return t;
    case 'smooth':
      return t * t * (3 - 2 * t);
    case 'easeIn':
      return t * t;
    case 'easeOut':
      return 1 - (1 - t) * (1 - t);
    case 'easeInOut':
      return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
    case 'bounce': {
      const n1 = 7.5625;
      const d1 = 2.75;
      let x = t;
      if (x < 1 / d1) return n1 * x * x;
      if (x < 2 / d1) return n1 * (x -= 1.5 / d1) * x + 0.75;
      if (x < 2.5 / d1) return n1 * (x -= 2.25 / d1) * x + 0.9375;
      return n1 * (x -= 2.625 / d1) * x + 0.984375;
    }
    case 'step':
      return 0;
  }
}

export function buildEasingSvgPath(easing: AnimationEasing, width = 120, height = 56): string {
  const pad = 6;
  const w = width - pad * 2;
  const h = height - pad * 2;
  if (easing === 'step') {
    return `M ${pad} ${height - pad} L ${pad + w} ${height - pad} L ${pad + w} ${pad}`;
  }
  const steps = 28;
  const pts: string[] = [];
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const yVal = evaluateEasing(t, easing);
    const x = pad + t * w;
    const y = height - pad - yVal * h;
    pts.push(`${i === 0 ? 'M' : 'L'} ${x.toFixed(1)} ${y.toFixed(1)}`);
  }
  return pts.join(' ');
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function lerpVec3(a: Vec3, b: Vec3, t: number): Vec3 {
  return [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
}

function parseHexColor(hex: string): [number, number, number] {
  const clean = hex.replace('#', '').trim();
  const full =
    clean.length === 3
      ? clean
          .split('')
          .map((c) => c + c)
          .join('')
      : clean.padEnd(6, '0').slice(0, 6);
  const n = parseInt(full, 16);
  if (Number.isNaN(n)) return [203, 213, 225];
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function lerpHexColor(a: string, b: string, t: number): string {
  const ca = parseHexColor(a);
  const cb = parseHexColor(b);
  const r = Math.round(Math.max(0, Math.min(255, lerp(ca[0], cb[0], t))));
  const g = Math.round(Math.max(0, Math.min(255, lerp(ca[1], cb[1], t))));
  const bl = Math.round(Math.max(0, Math.min(255, lerp(ca[2], cb[2], t))));
  return `#${r.toString(16).padStart(2, '0')}${g.toString(16).padStart(2, '0')}${bl.toString(16).padStart(2, '0')}`;
}

function findBracketKeyframes(
  keyframes: AnimationTrackKeyframe[],
  timeSec: number,
  defaultEasing: AnimationEasing
): { k0: AnimationTrackKeyframe; k1: AnimationTrackKeyframe; alpha: number } | null {
  if (keyframes.length === 0) return null;
  const kfs = [...keyframes].sort((a, b) => a.time - b.time);
  if (timeSec <= kfs[0].time) return { k0: kfs[0], k1: kfs[0], alpha: 0 };
  if (timeSec >= kfs[kfs.length - 1].time) {
    const last = kfs[kfs.length - 1];
    return { k0: last, k1: last, alpha: 0 };
  }
  for (let i = 0; i < kfs.length - 1; i++) {
    const a = kfs[i];
    const b = kfs[i + 1];
    if (timeSec >= a.time && timeSec <= b.time) {
      const span = Math.max(1e-6, b.time - a.time);
      const raw = (timeSec - a.time) / span;
      const easing = a.easing ?? defaultEasing;
      return { k0: a, k1: b, alpha: evaluateEasing(raw, easing) };
    }
  }
  return { k0: kfs[0], k1: kfs[0], alpha: 0 };
}

function interpolatePropertyValue(
  v0: AnimatableValue,
  v1: AnimatableValue,
  valueType: AnimatableValueType,
  alpha: number
): AnimatableValue {
  if (valueType === 'number') {
    const n0 = typeof v0 === 'number' ? v0 : Number(v0) || 0;
    const n1 = typeof v1 === 'number' ? v1 : Number(v1) || n0;
    return lerp(n0, n1, alpha);
  }
  if (valueType === 'color') {
    const c0 = typeof v0 === 'string' ? v0 : '#cbd5e1';
    const c1 = typeof v1 === 'string' ? v1 : c0;
    return lerpHexColor(c0, c1, alpha);
  }
  // Boolean and text values step cleanly when reaching the next keyframe
  return alpha >= 1 ? v1 : v0;
}

export interface EvaluatedSceneAnimation {
  preview: AnimationFramePreview;
  modifierOverrides: Record<string, { smoothFactor?: number; shrinkwrapOffset?: number; subdivideLevels?: number }>;
  properties: Record<string, AnimatableValue>;
  sampledArmatures: ArmatureData[];
}

export function evaluateSceneAnimation(
  state: SceneAnimationState,
  timeSec: number,
  armatures: ArmatureData[],
  _objects: SceneObject[],
  sceneCustomProperties: CustomPropertyDefinition[] = [],
  constraints: ConstraintDefinition[] = []
): EvaluatedSceneAnimation {
  const duration = Math.max(0.1, state.duration);
  const tNorm = state.loop
    ? ((timeSec % duration) + duration) % duration
    : Math.max(0, Math.min(duration, timeSec));

  const objectStates: Record<string, AnimatedObjectPreviewState> = {};
  const modifierOverrides: Record<string, { smoothFactor?: number; shrinkwrapOffset?: number; subdivideLevels?: number }> = {};
  const properties: Record<string, AnimatableValue> = {};
  let cameraState: AnimatedCameraPreviewState | null = null;
  const armMap = new Map<string, ArmatureData>();

  const ensureObjState = (id: string): AnimatedObjectPreviewState => {
    if (!objectStates[id]) {
      objectStates[id] = {
        posOffset: [0, 0, 0],
        rotation: [0, 0, 0],
        scale: [1, 1, 1],
      };
    }
    return objectStates[id];
  };

  // Determine active BlendSpace1D weights per (objectId, refId) when evaluating an Action
  const hasSourceRefs = state.tracks.some((tr) => Boolean(tr.sourceRefId));
  const activeAction = hasSourceRefs ? getActiveSceneAction(state) : undefined;
  const activeOverlaps = activeAction
    ? detectActionOverlaps(activeAction, state.objectClips ?? [], duration).filter(
        (ov) => tNorm >= ov.start - 1e-4 && tNorm <= ov.end + 1e-4
      )
    : [];

  // Map: refId -> normalized BlendSpace1D weight for the currently active overlap(s)
  const weightByRefId = new Map<string, number>();
  const overlapObjIds = new Set<string>();
  for (const ov of activeOverlaps) {
    overlapObjIds.add(ov.objectId);
    const weights = evaluateBlendSpaceWeights(ov.blendSpace, ov.start, ov.end, tNorm);
    for (const [refId, w] of Object.entries(weights)) {
      const prev = weightByRefId.get(refId);
      weightByRefId.set(refId, prev === undefined ? w : prev * w);
    }
  }

  // Per-channel weighted accumulators so overlapping strips blend smoothly instead of overwriting
  type VecAcc = { sum: Vec3; w: number };
  type NumAcc = { sum: number; w: number };
  type ColorSample = { color: string; w: number };
  type BoolSample = { val: boolean; w: number };
  const objBlendAcc = new Map<
    string,
    {
      pos?: VecAcc;
      rot?: VecAcc;
      scale?: VecAcc;
      visible?: BoolSample;
      color?: ColorSample[];
      opacity?: NumAcc;
      roughness?: NumAcc;
      metalness?: NumAcc;
    }
  >();
  const modBlendAcc = new Map<string, { smoothFactor?: NumAcc; shrinkwrapOffset?: NumAcc }>();
  const propBlendAcc = new Map<
    string,
    { valueType: AnimatableValueType; samples: { value: AnimatableValue; w: number }[] }
  >();
  const armBlendAcc = new Map<string, { arm: ArmatureData; w: number }[]>();

  const ensureObjAcc = (id: string) => {
    let acc = objBlendAcc.get(id);
    if (!acc) {
      acc = {};
      objBlendAcc.set(id, acc);
    }
    return acc;
  };
  const addVec = (cur: VecAcc | undefined, v: Vec3, w: number): VecAcc =>
    cur
      ? { sum: [cur.sum[0] + v[0] * w, cur.sum[1] + v[1] * w, cur.sum[2] + v[2] * w], w: cur.w + w }
      : { sum: [v[0] * w, v[1] * w, v[2] * w], w };
  const addNum = (cur: NumAcc | undefined, n: number, w: number): NumAcc =>
    cur ? { sum: cur.sum + n * w, w: cur.w + w } : { sum: n * w, w };

  const getTrackWeight = (track: AnimationTrack): number => {
    if (!track.sourceRefId) return 1;
    const w = weightByRefId.get(track.sourceRefId);
    return w !== undefined ? w : 1;
  };

  for (const track of state.tracks) {
    if (track.muted) continue;

    const hasWindow =
      track.clipStart !== undefined && track.clipEnd !== undefined;
    if (hasWindow) {
      if (tNorm < (track.clipStart as number) - 1e-4 || tNorm > (track.clipEnd as number) + 1e-4) {
        continue;
      }
    }

    const trackWeight = getTrackWeight(track);
    if (trackWeight <= 1e-5 && overlapObjIds.size > 0 && track.sourceRefId && weightByRefId.has(track.sourceRefId)) {
      continue;
    }

    if (track.kind === 'armature') {
      const baseArm = armatures.find((a) => a.id === track.targetId);
      if (!baseArm) continue;
      const clip =
        baseArm.animations.find((c) => c.id === (track.clipId ?? baseArm.activeAnimationId)) ??
        baseArm.animations[0];
      if (!clip || clip.keyframes.length === 0) continue;
      const spd = track.speed ?? 1;
      const localTime = Math.max(0, tNorm - (track.clipStart ?? 0));
      const sampled = sampleArmatureAnimation(baseArm, clip, localTime * spd);
      if (track.sourceRefId && weightByRefId.has(track.sourceRefId)) {
        const list = armBlendAcc.get(sampled.id) ?? [];
        list.push({ arm: sampled, w: trackWeight });
        armBlendAcc.set(sampled.id, list);
      } else {
        armMap.set(sampled.id, sampled);
      }
      continue;
    }

    const bracket = findBracketKeyframes(track.keyframes, tNorm, state.defaultEasing);
    if (!bracket) continue;
    const { k0, k1, alpha } = bracket;
    const isBlendedTrack = Boolean(track.sourceRefId && weightByRefId.has(track.sourceRefId));

    if (track.kind === 'object') {
      const v0 = k0.object;
      const v1 = k1.object;
      if (isBlendedTrack) {
        const acc = ensureObjAcc(track.targetId);
        if (v0?.posOffset || v1?.posOffset) {
          const sampledOffset = lerpVec3(
            v0?.posOffset ?? [0, 0, 0],
            v1?.posOffset ?? v0?.posOffset ?? [0, 0, 0],
            alpha
          );
          const adjusted: Vec3 = track.baseOrigin
            ? (() => {
                const targetObj = _objects.find((item) => item.id === track.targetId);
                const curOrigin = targetObj?.origin ?? track.baseOrigin;
                return [
                  sampledOffset[0] + (track.baseOrigin[0] - curOrigin[0]),
                  sampledOffset[1] + (track.baseOrigin[1] - curOrigin[1]),
                  sampledOffset[2] + (track.baseOrigin[2] - curOrigin[2]),
                ];
              })()
            : sampledOffset;
          acc.pos = addVec(acc.pos, adjusted, trackWeight);
        }
        if (v0?.rotation || v1?.rotation) {
          const rot = lerpVec3(
            v0?.rotation ?? [0, 0, 0],
            v1?.rotation ?? v0?.rotation ?? [0, 0, 0],
            alpha
          );
          acc.rot = addVec(acc.rot, rot, trackWeight);
        }
        if (v0?.scale || v1?.scale) {
          const sc = lerpVec3(
            v0?.scale ?? [1, 1, 1],
            v1?.scale ?? v0?.scale ?? [1, 1, 1],
            alpha
          );
          acc.scale = addVec(acc.scale, sc, trackWeight);
        }
        if (v0?.visible !== undefined) {
          const vis = alpha >= 1 && v1?.visible !== undefined ? v1.visible : v0.visible;
          if (!acc.visible || trackWeight >= acc.visible.w) {
            acc.visible = { val: vis, w: trackWeight };
          }
        }
      } else {
        const st = ensureObjState(track.targetId);
        if (v0?.posOffset || v1?.posOffset) {
          const sampledOffset = lerpVec3(
            v0?.posOffset ?? [0, 0, 0],
            v1?.posOffset ?? v0?.posOffset ?? [0, 0, 0],
            alpha
          );
          if (track.baseOrigin) {
            const targetObj = _objects.find((item) => item.id === track.targetId);
            const curOrigin = targetObj?.origin ?? track.baseOrigin;
            st.posOffset = [
              sampledOffset[0] + (track.baseOrigin[0] - curOrigin[0]),
              sampledOffset[1] + (track.baseOrigin[1] - curOrigin[1]),
              sampledOffset[2] + (track.baseOrigin[2] - curOrigin[2]),
            ];
          } else {
            st.posOffset = sampledOffset;
          }
        }
        if (v0?.rotation || v1?.rotation) {
          st.rotation = lerpVec3(
            v0?.rotation ?? [0, 0, 0],
            v1?.rotation ?? v0?.rotation ?? [0, 0, 0],
            alpha
          );
        }
        if (v0?.scale || v1?.scale) {
          st.scale = lerpVec3(
            v0?.scale ?? [1, 1, 1],
            v1?.scale ?? v0?.scale ?? [1, 1, 1],
            alpha
          );
        }
        if (v0?.visible !== undefined) {
          st.visible = alpha >= 1 && v1?.visible !== undefined ? v1.visible : v0.visible;
        }
      }
    } else if (track.kind === 'material') {
      const v0 = k0.material;
      const v1 = k1.material;
      if (isBlendedTrack) {
        const acc = ensureObjAcc(track.targetId);
        if (v0?.color || v1?.color) {
          const c0 = v0?.color ?? '#cbd5e1';
          const c1 = v1?.color ?? c0;
          acc.color = [...(acc.color ?? []), { color: lerpHexColor(c0, c1, alpha), w: trackWeight }];
        }
        if (v0?.opacity !== undefined || v1?.opacity !== undefined) {
          acc.opacity = addNum(acc.opacity, lerp(v0?.opacity ?? 1, v1?.opacity ?? v0?.opacity ?? 1, alpha), trackWeight);
        }
        if (v0?.roughness !== undefined || v1?.roughness !== undefined) {
          acc.roughness = addNum(
            acc.roughness,
            lerp(v0?.roughness ?? 0.5, v1?.roughness ?? v0?.roughness ?? 0.5, alpha),
            trackWeight
          );
        }
        if (v0?.metalness !== undefined || v1?.metalness !== undefined) {
          acc.metalness = addNum(
            acc.metalness,
            lerp(v0?.metalness ?? 0.1, v1?.metalness ?? v0?.metalness ?? 0.1, alpha),
            trackWeight
          );
        }
      } else {
        const st = ensureObjState(track.targetId);
        if (v0?.color || v1?.color) {
          const c0 = v0?.color ?? '#cbd5e1';
          const c1 = v1?.color ?? c0;
          st.color = lerpHexColor(c0, c1, alpha);
        }
        if (v0?.opacity !== undefined || v1?.opacity !== undefined) {
          st.opacity = lerp(v0?.opacity ?? 1, v1?.opacity ?? v0?.opacity ?? 1, alpha);
        }
        if (v0?.roughness !== undefined || v1?.roughness !== undefined) {
          st.roughness = lerp(v0?.roughness ?? 0.5, v1?.roughness ?? v0?.roughness ?? 0.5, alpha);
        }
        if (v0?.metalness !== undefined || v1?.metalness !== undefined) {
          st.metalness = lerp(v0?.metalness ?? 0.1, v1?.metalness ?? v0?.metalness ?? 0.1, alpha);
        }
      }
    } else if (track.kind === 'modifier') {
      const v0 = k0.modifier;
      const v1 = k1.modifier;
      if (isBlendedTrack) {
        const acc = modBlendAcc.get(track.targetId) ?? {};
        if (v0?.smoothFactor !== undefined || v1?.smoothFactor !== undefined) {
          acc.smoothFactor = addNum(
            acc.smoothFactor,
            lerp(v0?.smoothFactor ?? 0.5, v1?.smoothFactor ?? v0?.smoothFactor ?? 0.5, alpha),
            trackWeight
          );
        }
        if (v0?.shrinkwrapOffset !== undefined || v1?.shrinkwrapOffset !== undefined) {
          acc.shrinkwrapOffset = addNum(
            acc.shrinkwrapOffset,
            lerp(v0?.shrinkwrapOffset ?? 0, v1?.shrinkwrapOffset ?? v0?.shrinkwrapOffset ?? 0, alpha),
            trackWeight
          );
        }
        modBlendAcc.set(track.targetId, acc);
      } else {
        const ov: { smoothFactor?: number; shrinkwrapOffset?: number } = {};
        if (v0?.smoothFactor !== undefined || v1?.smoothFactor !== undefined) {
          ov.smoothFactor = lerp(
            v0?.smoothFactor ?? 0.5,
            v1?.smoothFactor ?? v0?.smoothFactor ?? 0.5,
            alpha
          );
        }
        if (v0?.shrinkwrapOffset !== undefined || v1?.shrinkwrapOffset !== undefined) {
          ov.shrinkwrapOffset = lerp(
            v0?.shrinkwrapOffset ?? 0,
            v1?.shrinkwrapOffset ?? v0?.shrinkwrapOffset ?? 0,
            alpha
          );
        }
        modifierOverrides[track.targetId] = {
          ...modifierOverrides[track.targetId],
          ...ov,
        };
      }
    } else if (track.kind === 'camera') {
      const v0 = k0.camera;
      const v1 = k1.camera;
      if (v0?.position && v0?.target) {
        cameraState = {
          position: lerpVec3(v0.position, v1?.position ?? v0.position, alpha),
          target: lerpVec3(v0.target, v1?.target ?? v0.target, alpha),
        };
      }
    } else if (track.kind === 'property') {
      const p0 = k0.property;
      const p1 = k1.property;
      if (p0) {
        const valueType = p0.valueType ?? track.propertyType ?? 'number';
        const sampledVal = interpolatePropertyValue(
          p0.value,
          p1?.value ?? p0.value,
          valueType,
          alpha
        );
        if (isBlendedTrack) {
          const entry = propBlendAcc.get(track.targetId) ?? { valueType, samples: [] };
          entry.samples.push({ value: sampledVal, w: trackWeight });
          propBlendAcc.set(track.targetId, entry);
        } else {
          properties[track.targetId] = sampledVal;
        }
      }
    }
  }

  // Finalize BlendSpace1D weighted accumulators
  for (const [objId, acc] of objBlendAcc.entries()) {
    const st = ensureObjState(objId);
    if (acc.pos && acc.pos.w > 0) {
      st.posOffset = [acc.pos.sum[0] / acc.pos.w, acc.pos.sum[1] / acc.pos.w, acc.pos.sum[2] / acc.pos.w];
    }
    if (acc.rot && acc.rot.w > 0) {
      st.rotation = [acc.rot.sum[0] / acc.rot.w, acc.rot.sum[1] / acc.rot.w, acc.rot.sum[2] / acc.rot.w];
    }
    if (acc.scale && acc.scale.w > 0) {
      st.scale = [acc.scale.sum[0] / acc.scale.w, acc.scale.sum[1] / acc.scale.w, acc.scale.sum[2] / acc.scale.w];
    }
    if (acc.visible !== undefined) {
      st.visible = acc.visible.val;
    }
    if (acc.color && acc.color.length > 0) {
      let r = 0, g = 0, b = 0, tw = 0;
      for (const s of acc.color) {
        const [cr, cg, cb] = parseHexColor(s.color);
        r += cr * s.w;
        g += cg * s.w;
        b += cb * s.w;
        tw += s.w;
      }
      if (tw > 0) {
        st.color = `#${Math.round(r / tw).toString(16).padStart(2, '0')}${Math.round(g / tw).toString(16).padStart(2, '0')}${Math.round(b / tw).toString(16).padStart(2, '0')}`;
      }
    }
    if (acc.opacity && acc.opacity.w > 0) st.opacity = acc.opacity.sum / acc.opacity.w;
    if (acc.roughness && acc.roughness.w > 0) st.roughness = acc.roughness.sum / acc.roughness.w;
    if (acc.metalness && acc.metalness.w > 0) st.metalness = acc.metalness.sum / acc.metalness.w;
  }

  for (const [objId, acc] of modBlendAcc.entries()) {
    const ov: { smoothFactor?: number; shrinkwrapOffset?: number } = {};
    if (acc.smoothFactor && acc.smoothFactor.w > 0) ov.smoothFactor = acc.smoothFactor.sum / acc.smoothFactor.w;
    if (acc.shrinkwrapOffset && acc.shrinkwrapOffset.w > 0) ov.shrinkwrapOffset = acc.shrinkwrapOffset.sum / acc.shrinkwrapOffset.w;
    modifierOverrides[objId] = { ...modifierOverrides[objId], ...ov };
  }

  for (const [propId, entry] of propBlendAcc.entries()) {
    if (entry.samples.length === 0) continue;
    if (entry.samples.length === 1) {
      properties[propId] = entry.samples[0].value;
      continue;
    }
    if (entry.valueType === 'number') {
      let sum = 0, tw = 0;
      for (const s of entry.samples) {
        sum += Number(s.value) * s.w;
        tw += s.w;
      }
      properties[propId] = tw > 0 ? sum / tw : entry.samples[0].value;
    } else if (entry.valueType === 'color') {
      let r = 0, g = 0, b = 0, tw = 0;
      for (const s of entry.samples) {
        const [cr, cg, cb] = parseHexColor(String(s.value));
        r += cr * s.w;
        g += cg * s.w;
        b += cb * s.w;
        tw += s.w;
      }
      properties[propId] = tw > 0
        ? `#${Math.round(r / tw).toString(16).padStart(2, '0')}${Math.round(g / tw).toString(16).padStart(2, '0')}${Math.round(b / tw).toString(16).padStart(2, '0')}`
        : entry.samples[0].value;
    } else {
      const winner = [...entry.samples].sort((a, b) => b.w - a.w)[0];
      properties[propId] = winner.value;
    }
  }

  for (const [armId, samples] of armBlendAcc.entries()) {
    if (samples.length === 0) continue;
    if (samples.length === 1) {
      armMap.set(armId, samples[0].arm);
      continue;
    }
    const base = samples[0].arm;
    const totalW = samples.reduce((s, item) => s + item.w, 0) || 1;
    const blendedBones = base.bones.map((bone, idx) => {
      let rx = 0, ry = 0, rz = 0;
      let px = 0, py = 0, pz = 0;
      let sx = 0, sy = 0, sz = 0;
      for (const item of samples) {
        const other = item.arm.bones[idx] ?? bone;
        const w = item.w / totalW;
        rx += other.poseRotation[0] * w;
        ry += other.poseRotation[1] * w;
        rz += other.poseRotation[2] * w;
        px += other.posePosition[0] * w;
        py += other.posePosition[1] * w;
        pz += other.posePosition[2] * w;
        sx += other.poseScale[0] * w;
        sy += other.poseScale[1] * w;
        sz += other.poseScale[2] * w;
      }
      return {
        ...bone,
        poseRotation: [rx, ry, rz] as Vec3,
        posePosition: [px, py, pz] as Vec3,
        poseScale: [sx, sy, sz] as Vec3,
      };
    });
    armMap.set(armId, { ...base, bones: blendedBones });
  }

  // Build animated object channel overrides so drivers evaluate deterministically after keyframes:
  // Pipeline order: Base State -> Keyframe Animation -> Drivers -> Preview (non-destructive).
  const objectOverrides: Record<string, Partial<Record<DriverTransformChannel, number>>> = {};
  for (const obj of _objects) {
    const st = objectStates[obj.id];
    const mod = modifierOverrides[obj.id];
    if (!st && !mod) continue;
    const ov: Partial<Record<DriverTransformChannel, number>> = {};
    if (st) {
      ov.locationX = (obj.origin?.[0] ?? 0) + st.posOffset[0];
      ov.locationY = (obj.origin?.[1] ?? 0) + st.posOffset[1];
      ov.locationZ = (obj.origin?.[2] ?? 0) + st.posOffset[2];
      if (st.roughness !== undefined) ov.roughness = st.roughness;
      if (st.metalness !== undefined) ov.metalness = st.metalness;
      if (st.opacity !== undefined) ov.opacity = st.opacity;
      if (st.visible !== undefined) ov.visible = st.visible ? 1 : 0;
    }
    if (mod) {
      if (mod.smoothFactor !== undefined) ov.smoothFactor = mod.smoothFactor;
      if (mod.shrinkwrapOffset !== undefined) ov.shrinkwrapOffset = mod.shrinkwrapOffset;
      if (mod.subdivideLevels !== undefined) ov.subdivideLevels = mod.subdivideLevels;
    }
    objectOverrides[obj.id] = ov;
  }

  const applyDriverTarget = (property: CustomPropertyDefinition, result: number, fallbackObjectId?: string) => {
    const driver = property.driver;
    if (!driver?.enabled || !driver.targetPath) return;
    if (driver.targetPath === 'shapeKeyValue') {
      if (driver.targetObjectId && driver.targetShapeKeyId) {
        properties[getShapeKeyAnimationPropertyId(driver.targetObjectId, driver.targetShapeKeyId)] = result;
      }
      return;
    }
    const targetId = driver.targetObjectId || fallbackObjectId;
    if (!targetId) return;
    const target = _objects.find((item) => item.id === targetId);
    if (!target) return;
    const objState = ensureObjState(targetId);
    const path = driver.targetPath;
    if (path === 'roughness' || path === 'metalness' || path === 'opacity') {
      objState[path] = Math.max(0, Math.min(1, result));
    } else if (path === 'visible') {
      objState.visible = result >= 0.5;
    } else if (path === 'smoothFactor') {
      modifierOverrides[targetId] = { ...modifierOverrides[targetId], smoothFactor: Math.max(0, Math.min(1, result)) };
    } else if (path === 'shrinkwrapOffset') {
      modifierOverrides[targetId] = { ...modifierOverrides[targetId], shrinkwrapOffset: result };
    } else if (path === 'subdivideLevels') {
      modifierOverrides[targetId] = { ...modifierOverrides[targetId], subdivideLevels: Math.max(1, Math.min(6, Math.round(result))) };
    } else if (path === 'locationX' || path === 'locationY' || path === 'locationZ') {
      const axis = path === 'locationX' ? 0 : path === 'locationY' ? 1 : 2;
      objState.posOffset[axis] = result - (target.origin?.[axis] ?? 0);
    }
  };

  // Evaluate both scene-level and object-level custom-property drivers with full object + time context.
  const driverContext = { timeSec: tNorm, fps: state.fps, objectOverrides };

  const allObjectCustomProperties = _objects.flatMap((item) => item.customProperties ?? []);
  if (allObjectCustomProperties.length > 0) {
    const animatedObjectCustomValues: Record<string, number> = {};
    for (const sourceObject of _objects) {
      for (const property of sourceObject.customProperties ?? []) {
        const sampled = properties[`custom:${sourceObject.id}:${property.id}`];
        if (typeof sampled === 'number') animatedObjectCustomValues[property.id] = sampled;
      }
    }
    const drivenObjectProps = evaluateCustomPropertyDrivers(
      allObjectCustomProperties,
      animatedObjectCustomValues,
      _objects,
      driverContext
    );
    for (const sourceObject of _objects) {
      for (const property of sourceObject.customProperties ?? []) {
        const result = drivenObjectProps.values.get(property.id);
        if (result !== undefined) applyDriverTarget(property, result, sourceObject.id);
      }
    }
  }

  if (sceneCustomProperties.length > 0) {
    const animatedSceneValues: Record<string, number> = {};
    for (const property of sceneCustomProperties) {
      const sampled = properties[property.id];
      if (typeof sampled === 'number') animatedSceneValues[property.id] = sampled;
    }
    const drivenSceneProps = evaluateCustomPropertyDrivers(
      sceneCustomProperties,
      animatedSceneValues,
      _objects,
      driverContext
    );
    for (const property of sceneCustomProperties) {
      const result = drivenSceneProps.values.get(property.id);
      if (result !== undefined) {
        properties[property.id] = result;
        applyDriverTarget(property, result);
      }
    }
  }


  // Step 4: Evaluate shared Object Constraints deterministically after Keyframes & Drivers.
  // Pipeline order: Base State -> Keyframe Animation -> Drivers -> Constraints -> Preview.
  const finalObjectStates =
    constraints.length > 0
      ? evaluateObjectConstraints(constraints, _objects, objectStates)
      : objectStates;

  const sampledArmatures = Array.from(armMap.values());
  const hasProps = Object.keys(properties).length > 0;
  return {
    preview: {
      armatures: sampledArmatures,
      objects: Object.keys(finalObjectStates).length > 0 ? finalObjectStates : undefined,
      camera: cameraState,
      properties: hasProps ? properties : undefined,
    },
    modifierOverrides,
    properties,
    sampledArmatures,
  };
}

/** Stable property target ID for a Shape Key Value animation track. */
export function getShapeKeyAnimationPropertyId(objectId: string, shapeKeyId: string): string {
  return 'shapeKey:' + objectId + ':' + shapeKeyId;
}

export function getPropertyTrack(
  state: SceneAnimationState,
  propertyId: string
): AnimationTrack | undefined {
  return state.tracks.find((tr) => tr.kind === 'property' && tr.targetId === propertyId);
}

export function hasPropertyKeyframeNear(
  state: SceneAnimationState,
  propertyId: string,
  timeSec: number,
  tolerance = 0.05
): boolean {
  const track = getPropertyTrack(state, propertyId);
  if (!track) return false;
  return track.keyframes.some((kf) => Math.abs(kf.time - timeSec) <= tolerance);
}

export function sampleAllPropertyTracks(
  state: SceneAnimationState,
  timeSec: number
): Record<string, AnimatableValue> {
  const duration = Math.max(0.1, state.duration);
  const tNorm = state.loop
    ? ((timeSec % duration) + duration) % duration
    : Math.max(0, Math.min(duration, timeSec));
  const out: Record<string, AnimatableValue> = {};
  for (const track of state.tracks) {
    if (track.kind !== 'property' || track.muted) continue;
    const bracket = findBracketKeyframes(track.keyframes, tNorm, state.defaultEasing);
    if (!bracket) continue;
    const p0 = bracket.k0.property;
    const p1 = bracket.k1.property;
    if (!p0) continue;
    const valueType = p0.valueType ?? track.propertyType ?? 'number';
    out[track.targetId] = interpolatePropertyValue(
      p0.value,
      p1?.value ?? p0.value,
      valueType,
      bracket.alpha
    );
  }
  return out;
}

export function samplePropertyValue(
  state: SceneAnimationState,
  propertyId: string,
  timeSec: number
): AnimatableValue | undefined {
  const track = getPropertyTrack(state, propertyId);
  if (!track || track.muted) return undefined;
  const duration = Math.max(0.1, state.duration);
  const tNorm = state.loop
    ? ((timeSec % duration) + duration) % duration
    : Math.max(0, Math.min(duration, timeSec));
  const bracket = findBracketKeyframes(track.keyframes, tNorm, state.defaultEasing);
  if (!bracket || !bracket.k0.property) return undefined;
  const p0 = bracket.k0.property;
  const p1 = bracket.k1.property;
  const valueType = p0.valueType ?? track.propertyType ?? 'number';
  return interpolatePropertyValue(p0.value, p1?.value ?? p0.value, valueType, bracket.alpha);
}

export function upsertPropertyKeyframe(
  state: SceneAnimationState,
  propertyId: string,
  label: string,
  value: AnimatableValue,
  valueType: AnimatableValueType,
  timeSec: number,
  easing?: AnimationEasing
): SceneAnimationState {
  const next = upsertTrackKeyframe(state, 'property', propertyId, label, {
    time: timeSec,
    easing,
    property: { value, valueType },
  });
  return {
    ...next,
    tracks: next.tracks.map((tr) =>
      tr.kind === 'property' && tr.targetId === propertyId
        ? { ...tr, name: label, propertyType: valueType }
        : tr
    ),
  };
}

export function togglePropertyKeyframe(
  state: SceneAnimationState,
  propertyId: string,
  label: string,
  value: AnimatableValue,
  valueType: AnimatableValueType,
  timeSec: number,
  tolerance = 0.05
): { state: SceneAnimationState; action: 'added' | 'removed' } {
  const track = getPropertyTrack(state, propertyId);
  const existing = track?.keyframes.find((kf) => Math.abs(kf.time - timeSec) <= tolerance);
  if (track && existing) {
    return {
      state: deleteTrackKeyframe(state, track.id, existing.id),
      action: 'removed',
    };
  }
  return {
    state: upsertPropertyKeyframe(state, propertyId, label, value, valueType, timeSec),
    action: 'added',
  };
}

export function upsertTrackKeyframe(
  state: SceneAnimationState,
  kind: AnimationTrackKind,
  targetId: string,
  trackName: string,
  keyframe: Omit<AnimationTrackKeyframe, 'id'>
): SceneAnimationState {
  const t = Number(Math.max(0, keyframe.time).toFixed(2));
  const kfWithId: AnimationTrackKeyframe = {
    ...keyframe,
    time: t,
    easing: keyframe.easing ?? state.defaultEasing,
    id: `akf-${Date.now()}-${Math.round(t * 100)}-${Math.floor(Math.random() * 1000)}`,
  };
  const existingIdx = state.tracks.findIndex(
    (tr) => tr.kind === kind && tr.targetId === targetId
  );

  let tracks: AnimationTrack[];
  if (existingIdx >= 0) {
    tracks = state.tracks.map((tr, i) => {
      if (i !== existingIdx) return tr;
      const filtered = tr.keyframes.filter((k) => Math.abs(k.time - t) > 0.03);
      return {
        ...tr,
        keyframes: [...filtered, kfWithId].sort((a, b) => a.time - b.time),
      };
    });
  } else {
    const newTrack: AnimationTrack = {
      id: `trk-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
      name: trackName,
      kind,
      targetId,
      muted: false,
      color: TRACK_COLORS[kind],
      keyframes: [kfWithId],
    };
    tracks = [...state.tracks, newTrack];
  }

  return {
    ...state,
    duration: Math.max(state.duration, t),
    tracks,
  };
}

export function deleteTrackKeyframe(
  state: SceneAnimationState,
  trackId: string,
  keyframeId: string
): SceneAnimationState {
  return {
    ...state,
    tracks: state.tracks
      .map((tr) =>
        tr.id === trackId
          ? { ...tr, keyframes: tr.keyframes.filter((k) => k.id !== keyframeId) }
          : tr
      )
      .filter((tr) => tr.kind === 'armature' || tr.keyframes.length > 0),
  };
}

export function replaceTrackByKindAndTarget(
  state: SceneAnimationState,
  track: AnimationTrack
): SceneAnimationState {
  const without = state.tracks.filter(
    (tr) => !(tr.kind === track.kind && tr.targetId === track.targetId)
  );
  const maxKf = track.keyframes.reduce((m, k) => Math.max(m, k.time), 0);
  return {
    ...state,
    duration: Math.max(state.duration, maxKf),
    tracks: [...without, track],
  };
}

export function createObjectTurntablePreset(
  obj: SceneObject,
  duration = 3.0
): AnimationTrack {
  const d = Math.max(0.5, duration);
  return {
    id: `trk-spin-${Date.now()}`,
    name: `${obj.name} · Turntable`,
    kind: 'object',
    targetId: obj.id,
    muted: false,
    color: TRACK_COLORS.object,
    keyframes: [
      { id: `kf-s0-${Date.now()}`, time: 0, easing: 'linear', object: { rotation: [0, 0, 0], posOffset: [0, 0, 0], scale: [1, 1, 1] } },
      { id: `kf-s1-${Date.now()}`, time: Number((d * 0.5).toFixed(2)), easing: 'linear', object: { rotation: [0, Math.PI, 0], posOffset: [0, 0, 0], scale: [1, 1, 1] } },
      { id: `kf-s2-${Date.now()}`, time: Number(d.toFixed(2)), easing: 'linear', object: { rotation: [0, Math.PI * 2, 0], posOffset: [0, 0, 0], scale: [1, 1, 1] } },
    ],
  };
}

export function createObjectBouncePreset(
  obj: SceneObject,
  duration = 2.0
): AnimationTrack {
  const d = Math.max(0.6, duration);
  return {
    id: `trk-bounce-${Date.now()}`,
    name: `${obj.name} · Bounce`,
    kind: 'object',
    targetId: obj.id,
    muted: false,
    color: TRACK_COLORS.object,
    keyframes: [
      { id: `kf-b0-${Date.now()}`, time: 0, easing: 'easeOut', object: { posOffset: [0, 0, 0], scale: [1.08, 0.9, 1.08] } },
      { id: `kf-b1-${Date.now()}`, time: Number((d * 0.35).toFixed(2)), easing: 'easeIn', object: { posOffset: [0, 0.85, 0], scale: [0.94, 1.1, 0.94] } },
      { id: `kf-b2-${Date.now()}`, time: Number((d * 0.65).toFixed(2)), easing: 'bounce', object: { posOffset: [0, 0, 0], scale: [1.08, 0.9, 1.08] } },
      { id: `kf-b3-${Date.now()}`, time: Number(d.toFixed(2)), easing: 'smooth', object: { posOffset: [0, 0, 0], scale: [1, 1, 1] } },
    ],
  };
}

export function createObjectFloatPreset(
  obj: SceneObject,
  duration = 3.0
): AnimationTrack {
  const d = Math.max(0.8, duration);
  return {
    id: `trk-float-${Date.now()}`,
    name: `${obj.name} · Melayang`,
    kind: 'object',
    targetId: obj.id,
    muted: false,
    color: TRACK_COLORS.object,
    keyframes: [
      { id: `kf-f0-${Date.now()}`, time: 0, easing: 'easeInOut', object: { posOffset: [0, 0, 0], rotation: [0, 0, -0.04] } },
      { id: `kf-f1-${Date.now()}`, time: Number((d * 0.5).toFixed(2)), easing: 'easeInOut', object: { posOffset: [0, 0.35, 0], rotation: [0.05, 0.12, 0.04] } },
      { id: `kf-f2-${Date.now()}`, time: Number(d.toFixed(2)), easing: 'easeInOut', object: { posOffset: [0, 0, 0], rotation: [0, 0, -0.04] } },
    ],
  };
}

export function createCameraOrbitPreset(
  obj: SceneObject | undefined,
  currentCamPos: Vec3 | null,
  duration = 4.0
): AnimationTrack {
  const d = Math.max(1.0, duration);
  const center: Vec3 = obj ? obj.origin ?? computeMeshOrigin(obj.mesh) : [0, 0.8, 0];
  const radius = currentCamPos
    ? Math.max(2.2, Math.hypot(currentCamPos[0] - center[0], currentCamPos[2] - center[2]))
    : 4.5;
  const height = currentCamPos ? Math.max(0.8, currentCamPos[1]) : center[1] + 1.5;
  const startAngle = currentCamPos
    ? Math.atan2(currentCamPos[0] - center[0], currentCamPos[2] - center[2])
    : 0.4;

  const keyframes: AnimationTrackKeyframe[] = [];
  const steps = 4;
  for (let i = 0; i <= steps; i++) {
    const frac = i / steps;
    const ang = startAngle + frac * Math.PI * 2;
    keyframes.push({
      id: `kf-c${i}-${Date.now()}`,
      time: Number((frac * d).toFixed(2)),
      easing: 'linear',
      camera: {
        position: [
          center[0] + Math.sin(ang) * radius,
          height,
          center[2] + Math.cos(ang) * radius,
        ],
        target: [...center] as Vec3,
      },
    });
  }

  return {
    id: `trk-cam-orbit-${Date.now()}`,
    name: 'Kamera · Orbit 360°',
    kind: 'camera',
    targetId: 'active-camera',
    muted: false,
    color: TRACK_COLORS.camera,
    keyframes,
  };
}

export function createMaterialPulsePreset(
  obj: SceneObject,
  duration = 2.4
): AnimationTrack {
  const d = Math.max(0.8, duration);
  return {
    id: `trk-mat-${Date.now()}`,
    name: `${obj.name} · Pulse Material`,
    kind: 'material',
    targetId: obj.id,
    muted: false,
    color: TRACK_COLORS.material,
    keyframes: [
      {
        id: `kf-m0-${Date.now()}`,
        time: 0,
        easing: 'easeInOut',
        material: {
          color: obj.color,
          opacity: obj.opacity ?? 1,
          roughness: obj.roughness,
          metalness: obj.metalness,
        },
      },
      {
        id: `kf-m1-${Date.now()}`,
        time: Number((d * 0.5).toFixed(2)),
        easing: 'easeInOut',
        material: {
          color: '#f59e0b',
          opacity: Math.max(0.45, obj.opacity ?? 1),
          roughness: 0.2,
          metalness: 0.75,
        },
      },
      {
        id: `kf-m2-${Date.now()}`,
        time: Number(d.toFixed(2)),
        easing: 'easeInOut',
        material: {
          color: obj.color,
          opacity: obj.opacity ?? 1,
          roughness: obj.roughness,
          metalness: obj.metalness,
        },
      },
    ],
  };
}

export function createArmatureClipTrack(
  armature: ArmatureData,
  clipId?: string | null
): AnimationTrack {
  return {
    id: `trk-arm-${armature.id}`,
    name: `${armature.name} (Rig)`,
    kind: 'armature',
    targetId: armature.id,
    muted: false,
    color: TRACK_COLORS.armature,
    clipId: clipId ?? armature.activeAnimationId ?? armature.animations[0]?.id ?? null,
    speed: 1,
    keyframes: [],
  };
}

// ---------------------------------------------------------------------------
// Per-Object Animation Clips & Multi-Object Cutscene Actions
// ---------------------------------------------------------------------------

/** Resolves which SceneObject owns a given AnimationTrack (or null for camera/scene tracks). */
export function getTrackOwnerObjectId(
  track: AnimationTrack,
  objects: SceneObject[]
): string | null {
  if (track.kind === 'object' || track.kind === 'material' || track.kind === 'modifier') {
    return objects.some((o) => o.id === track.targetId) ? track.targetId : null;
  }
  if (track.kind === 'armature') {
    const owner = objects.find((o) => o.armature?.armatureId === track.targetId);
    return owner ? owner.id : null;
  }
  if (track.kind === 'property') {
    if (track.targetId.startsWith('shapeKey:')) {
      const rest = track.targetId.slice('shapeKey:'.length);
      const sep = rest.indexOf(':');
      if (sep > 0) {
        const oid = rest.slice(0, sep);
        return objects.some((o) => o.id === oid) ? oid : null;
      }
    }
    if (track.targetId.startsWith('custom:')) {
      const rest = track.targetId.slice('custom:'.length);
      const sep = rest.indexOf(':');
      if (sep > 0) {
        const oid = rest.slice(0, sep);
        return objects.some((o) => o.id === oid) ? oid : null;
      }
    }
  }
  return null;
}

function maxTrackTime(tracks: AnimationTrack[]): number {
  let max = 0;
  for (const tr of tracks) {
    for (const kf of tr.keyframes) {
      if (kf.time > max) max = kf.time;
    }
  }
  return max;
}

/**
 * Ensures `objectClips`, `activeClipByObject`, and `actions` arrays exist.
 * Idempotently migrates legacy `state.tracks` into per-object clips without
 * auto-creating any Action (Actions are created explicitly by the user).
 */
export function ensureActionModel(
  state: SceneAnimationState,
  objects: SceneObject[]
): SceneAnimationState {
  const hasClips = Array.isArray(state.objectClips);
  const hasActions = Array.isArray(state.actions);
  if (hasClips && hasActions && state.activeClipByObject) {
    const actions = state.actions!;
    const activeActionId =
      actions.length > 0 && state.activeActionId && actions.some((a) => a.id === state.activeActionId)
        ? state.activeActionId
        : actions.length > 0
        ? actions[0].id
        : null;
    if (activeActionId === (state.activeActionId ?? null)) return state;
    return { ...state, activeActionId };
  }

  const objectClips: ObjectAnimationClip[] = hasClips ? [...state.objectClips!] : [];
  const activeClipByObject: Record<string, string> = { ...(state.activeClipByObject ?? {}) };

  if (!hasClips && state.tracks.length > 0) {
    const byObj = new Map<string, AnimationTrack[]>();
    for (const tr of state.tracks) {
      const ownerId = getTrackOwnerObjectId(tr, objects);
      if (ownerId) {
        const arr = byObj.get(ownerId) ?? [];
        arr.push(tr);
        byObj.set(ownerId, arr);
      }
    }
    for (const [objId, objTracks] of byObj.entries()) {
      const clipId = `clip-${objId}-1`;
      objectClips.push({
        id: clipId,
        name: 'Anim 1',
        objectId: objId,
        duration: Math.max(state.duration, maxTrackTime(objTracks)),
        tracks: objTracks,
      });
      activeClipByObject[objId] = clipId;
    }
  }

  const actions: SceneActionItem[] = hasActions ? [...state.actions!] : [];
  const activeActionId =
    actions.length > 0 && state.activeActionId && actions.some((a) => a.id === state.activeActionId)
      ? state.activeActionId
      : actions.length > 0
      ? actions[0].id
      : null;

  return {
    ...state,
    objectClips,
    activeClipByObject,
    actions,
    activeActionId,
  };
}

export function getObjectClips(
  state: SceneAnimationState,
  objectId: string
): ObjectAnimationClip[] {
  return (state.objectClips ?? []).filter((c) => c.objectId === objectId);
}

export function getActiveObjectClip(
  state: SceneAnimationState,
  objectId: string
): ObjectAnimationClip | undefined {
  const clips = getObjectClips(state, objectId);
  if (clips.length === 0) return undefined;
  const activeId = state.activeClipByObject?.[objectId];
  return clips.find((c) => c.id === activeId) ?? clips[0];
}

export function getActiveSceneAction(
  state: SceneAnimationState
): SceneActionItem | undefined {
  const actions = state.actions ?? [];
  if (actions.length === 0) return undefined;
  return actions.find((a) => a.id === state.activeActionId) ?? actions[0];
}

/** Computes the effective clip duration in seconds before Action timeScale. */
export function getClipBaseDuration(clip: ObjectAnimationClip, fallback = 3.0): number {
  const fromKeys = maxTrackTime(clip.tracks);
  return Math.max(0.4, clip.duration ?? 0, fromKeys > 0 ? fromKeys : fallback);
}

export interface ActionStripOverlap {
  id: string;
  objectId: string;
  refIds: string[];
  start: number;
  end: number;
  blendSpace: ActionBlendSpace1D;
}

export function getActionStripBounds(
  ref: SceneActionClipRef,
  clips: ObjectAnimationClip[],
  fallbackDuration = 3.0
): { start: number; end: number; scale: number; baseDur: number; clip?: ObjectAnimationClip } {
  const clip = clips.find((c) => c.id === ref.clipId);
  const start = Math.max(0, Number.isFinite(ref.startOffset) ? Number(ref.startOffset) : 0);
  const scale = Math.max(
    0.25,
    Math.min(4.0, Number.isFinite(ref.timeScale) ? Number(ref.timeScale) : 1)
  );
  const baseDur = clip ? getClipBaseDuration(clip, fallbackDuration) : 1;
  const end = Number((start + baseDur * scale).toFixed(2));
  return { start, end, scale, baseDur, clip };
}

export function buildBlendSpaceId(objectId: string, refIds: string[]): string {
  return `${objectId}::${[...refIds].sort().join('|')}`;
}

export function computeDefaultBlendSpace(
  id: string,
  objectId: string,
  refIds: string[],
  minSpace = 0,
  maxSpace = 1
): ActionBlendSpace1D {
  const span = Math.max(0.01, maxSpace - minSpace);
  const points = refIds.map((refId, idx) => ({
    refId,
    position:
      refIds.length <= 1
        ? minSpace
        : Number((minSpace + (span * idx) / (refIds.length - 1)).toFixed(3)),
  }));
  return {
    id,
    objectId,
    refIds,
    mode: 'crossfade',
    curve: 'smooth',
    minSpace,
    maxSpace,
    blendPosition: Number((minSpace + span * 0.5).toFixed(3)),
    points,
    reverse: false,
  };
}

function applyBlendCurve(u: number, curve: BlendSpace1DCurve): number {
  const t = Math.max(0, Math.min(1, u));
  if (curve === 'smooth') return t * t * (3 - 2 * t);
  if (curve === 'easeIn') return t * t;
  if (curve === 'easeOut') return 1 - (1 - t) * (1 - t);
  return t;
}

/** Returns the active 1D BlendSpace cursor value along `[minSpace..maxSpace]` at `tNorm`. */
export function evaluateBlendSpaceCursor(
  bs: ActionBlendSpace1D,
  overlapStart: number,
  overlapEnd: number,
  tNorm: number
): number {
  const minS = Math.min(bs.minSpace, bs.maxSpace - 0.01);
  const maxS = Math.max(bs.maxSpace, minS + 0.01);
  if (bs.mode === 'manual') {
    return Math.max(minS, Math.min(maxS, bs.blendPosition));
  }
  const dur = Math.max(1e-4, overlapEnd - overlapStart);
  const rawU = Math.max(0, Math.min(1, (tNorm - overlapStart) / dur));
  const curved = applyBlendCurve(rawU, bs.curve);
  const finalU = bs.reverse ? 1 - curved : curved;
  return minS + finalU * (maxS - minS);
}

/** Godot-style BlendSpace1D piecewise-linear weight interpolation summing to 1.0. */
export function evaluateBlendSpaceWeights(
  bs: ActionBlendSpace1D,
  overlapStart: number,
  overlapEnd: number,
  tNorm: number
): Record<string, number> {
  const weights: Record<string, number> = {};
  const pts = [...bs.points].sort((a, b) => a.position - b.position);
  if (pts.length === 0) return weights;
  for (const p of pts) weights[p.refId] = 0;
  if (pts.length === 1) {
    weights[pts[0].refId] = 1;
    return weights;
  }

  const x = evaluateBlendSpaceCursor(bs, overlapStart, overlapEnd, tNorm);
  if (x <= pts[0].position) {
    weights[pts[0].refId] = 1;
    return weights;
  }
  const last = pts[pts.length - 1];
  if (x >= last.position) {
    weights[last.refId] = 1;
    return weights;
  }

  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[i];
    const p1 = pts[i + 1];
    if (x >= p0.position && x <= p1.position) {
      const span = p1.position - p0.position;
      if (span <= 1e-5) {
        weights[p0.refId] = 0.5;
        weights[p1.refId] = 0.5;
      } else {
        const t = (x - p0.position) / span;
        weights[p0.refId] = 1 - t;
        weights[p1.refId] = t;
      }
      return weights;
    }
  }
  weights[pts[0].refId] = 1;
  return weights;
}

/**
 * Detects overlapping non-muted animation strips that target the same object within an Action.
 * Each detected overlap automatically receives a Godot-style BlendSpace1D (or its saved config).
 */
export function detectActionOverlaps(
  action: SceneActionItem,
  allClips: ObjectAnimationClip[],
  fallbackDuration = 3.0
): ActionStripOverlap[] {
  const byObject = new Map<
    string,
    { ref: SceneActionClipRef; idx: number; start: number; end: number }[]
  >();
  action.clipRefs.forEach((ref, idx) => {
    if (ref.muted) return;
    const { start, end, clip } = getActionStripBounds(ref, allClips, fallbackDuration);
    if (!clip) return;
    const objId = clip.objectId || ref.objectId;
    const list = byObject.get(objId) ?? [];
    list.push({ ref, idx, start, end });
    byObject.set(objId, list);
  });

  const savedById = new Map((action.blendSpaces ?? []).map((bs) => [bs.id, bs]));
  const overlaps: ActionStripOverlap[] = [];

  for (const [objectId, items] of byObject.entries()) {
    if (items.length < 2) continue;
    for (let i = 0; i < items.length; i++) {
      for (let j = i + 1; j < items.length; j++) {
        const a = items[i];
        const b = items[j];
        const ovStart = Math.max(a.start, b.start);
        const ovEnd = Math.min(a.end, b.end);
        if (ovEnd - ovStart <= 0.01) continue;

        const ordered =
          a.start < b.start || (a.start === b.start && a.idx < b.idx) ? [a, b] : [b, a];
        const refIds = ordered.map((it) => it.ref.id);
        const id = buildBlendSpaceId(objectId, refIds);
        const saved = savedById.get(id);
        const blendSpace =
          saved && saved.points.length === refIds.length && refIds.every((rid) => saved.points.some((p) => p.refId === rid))
            ? saved
            : computeDefaultBlendSpace(id, objectId, refIds);

        overlaps.push({
          id,
          objectId,
          refIds,
          start: Number(ovStart.toFixed(2)),
          end: Number(ovEnd.toFixed(2)),
          blendSpace,
        });
      }
    }
  }
  return overlaps;
}

/**
 * Compiles an Action's linked object clip strips (with startOffset + timeScale)
 * plus shared tracks into a flat AnimationTrack[] suitable for `evaluateSceneAnimation`.
 */
export function compileActionTracks(
  state: SceneAnimationState,
  actionId?: string | null
): { tracks: AnimationTrack[]; duration: number } {
  const actions = state.actions ?? [];
  const action = actions.find((a) => a.id === (actionId ?? state.activeActionId)) ?? actions[0];
  if (!action) {
    return { tracks: [], duration: state.duration };
  }
  const clips = state.objectClips ?? [];
  const compiled: AnimationTrack[] = [];
  let maxEnd = 0;

  for (const ref of action.clipRefs) {
    if (ref.muted) continue;
    const { start: offset, end: stripEnd, scale, clip } = getActionStripBounds(
      ref,
      clips,
      action.duration || state.duration
    );
    if (!clip) continue;
    if (stripEnd > maxEnd) maxEnd = stripEnd;

    for (const tr of clip.tracks) {
      if (tr.kind === 'armature') {
        compiled.push({
          ...tr,
          id: `${tr.id}__${ref.id}`,
          sourceRefId: ref.id,
          clipStart: offset,
          clipEnd: stripEnd,
          speed: Number(((tr.speed ?? 1) / scale).toFixed(3)),
        });
      } else {
        compiled.push({
          ...tr,
          id: `${tr.id}__${ref.id}`,
          sourceRefId: ref.id,
          clipStart: offset,
          clipEnd: stripEnd,
          keyframes: tr.keyframes.map((kf) => ({
            ...kf,
            time: Number(Math.max(0, kf.time * scale + offset).toFixed(2)),
          })),
        });
      }
    }
  }
  for (const shared of action.sharedTracks ?? []) {
    compiled.push(shared);
  }
  const dur = Math.max(action.duration || state.duration, maxTrackTime(compiled), maxEnd);
  return { tracks: compiled, duration: dur };
}

/** Recompiles `state.tracks` from the currently active Action for multi-object cutscene playback. */
export function applyActiveActionToTracks(state: SceneAnimationState): SceneAnimationState {
  const { tracks, duration } = compileActionTracks(state, state.activeActionId);
  return {
    ...state,
    duration: Math.max(0.2, duration),
    tracks,
  };
}

/** Creates a new animation clip owned by `objectId` and selects it as active for that object. */
export function createObjectClip(
  state: SceneAnimationState,
  objects: SceneObject[],
  objectId: string,
  name?: string
): { state: SceneAnimationState; clip: ObjectAnimationClip } {
  const ensured = ensureActionModel(state, objects);
  const existingClips = getObjectClips(ensured, objectId);
  const nextNum = existingClips.length + 1;
  const clip: ObjectAnimationClip = {
    id: `clip-${objectId}-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
    name: name?.trim() || `Anim ${nextNum}`,
    objectId,
    duration: ensured.duration,
    tracks: [],
  };
  const objectClips = [...(ensured.objectClips ?? []), clip];
  const activeClipByObject = {
    ...(ensured.activeClipByObject ?? {}),
    [objectId]: clip.id,
  };
  // Do NOT auto-add newly created animations to any Action; the user picks them manually via Action dropdown.
  const nonObjTracks = ensured.tracks.filter(
    (tr) => getTrackOwnerObjectId(tr, objects) !== objectId
  );
  return {
    clip,
    state: {
      ...ensured,
      objectClips,
      activeClipByObject,
      tracks: nonObjTracks,
    },
  };
}

/** Switches the selected object's active clip and previews its tracks live in `state.tracks`. */
export function selectObjectClip(
  state: SceneAnimationState,
  objects: SceneObject[],
  objectId: string,
  clipId: string
): SceneAnimationState {
  const ensured = ensureActionModel(state, objects);
  const clip = (ensured.objectClips ?? []).find(
    (c) => c.id === clipId && c.objectId === objectId
  );
  if (!clip) return ensured;
  const otherTracks = ensured.tracks.filter(
    (tr) => getTrackOwnerObjectId(tr, objects) !== objectId
  );
  return {
    ...ensured,
    activeClipByObject: {
      ...(ensured.activeClipByObject ?? {}),
      [objectId]: clip.id,
    },
    duration: Math.max(ensured.duration, clip.duration ?? 0, maxTrackTime(clip.tracks)),
    tracks: [...otherTracks, ...clip.tracks],
  };
}

export function renameObjectClip(
  state: SceneAnimationState,
  clipId: string,
  name: string
): SceneAnimationState {
  const trimmed = name.trim();
  if (!trimmed) return state;
  return {
    ...state,
    objectClips: (state.objectClips ?? []).map((c) =>
      c.id === clipId ? { ...c, name: trimmed } : c
    ),
  };
}

export function deleteObjectClip(
  state: SceneAnimationState,
  objects: SceneObject[],
  objectId: string,
  clipId: string
): SceneAnimationState {
  const ensured = ensureActionModel(state, objects);
  const nextClips = (ensured.objectClips ?? []).filter((c) => c.id !== clipId);
  const remainingForObj = nextClips.filter((c) => c.objectId === objectId);
  const nextActiveMap = { ...(ensured.activeClipByObject ?? {}) };
  if (remainingForObj.length > 0) {
    nextActiveMap[objectId] = remainingForObj[0].id;
  } else {
    delete nextActiveMap[objectId];
  }
  const nextActions = (ensured.actions ?? []).map((a) => ({
    ...a,
    clipRefs: a.clipRefs.filter((r) => r.clipId !== clipId),
  }));
  const otherTracks = ensured.tracks.filter(
    (tr) => getTrackOwnerObjectId(tr, objects) !== objectId
  );
  const replacementTracks = remainingForObj.length > 0 ? remainingForObj[0].tracks : [];
  return {
    ...ensured,
    objectClips: nextClips,
    activeClipByObject: nextActiveMap,
    actions: nextActions,
    tracks: [...otherTracks, ...replacementTracks],
  };
}

/**
 * Syncs an updated flat `state.tracks` array back into the active clip of `objectId`
 * (creating a default clip if `objectId` didn't have one yet) so edits made from
 * keyframe buttons, AnimatableValue, Shape Keys, or presets stay cleanly scoped.
 */
export function syncObjectTracksIntoClip(
  state: SceneAnimationState,
  objects: SceneObject[],
  objectId: string,
  updatedFullState: SceneAnimationState
): SceneAnimationState {
  let ensured = ensureActionModel(updatedFullState, objects);
  const objTracks = updatedFullState.tracks.filter(
    (tr) => getTrackOwnerObjectId(tr, objects) === objectId
  );
  const existingClip = getActiveObjectClip(ensured, objectId);
  if (!existingClip) {
    if (objTracks.length === 0) return ensured;
    const clipId = `clip-${objectId}-${Date.now()}-${Math.floor(Math.random() * 1000)}`;
    const newClip: ObjectAnimationClip = {
      id: clipId,
      name: 'Anim 1',
      objectId,
      duration: Math.max(ensured.duration, maxTrackTime(objTracks)),
      tracks: objTracks,
    };
    // Auto-create the object's animation clip, but do NOT auto-add it to any Action.
    return {
      ...ensured,
      objectClips: [...(ensured.objectClips ?? []), newClip],
      activeClipByObject: {
        ...(ensured.activeClipByObject ?? {}),
        [objectId]: clipId,
      },
    };
  }
  const nextDuration = Math.max(existingClip.duration ?? 0, maxTrackTime(objTracks), state.duration);
  ensured = {
    ...ensured,
    objectClips: (ensured.objectClips ?? []).map((c) =>
      c.id === existingClip.id
        ? { ...c, tracks: objTracks, duration: Math.max(c.duration ?? 0, maxTrackTime(objTracks)) }
        : c
    ),
    actions: (ensured.actions ?? []).map((a) =>
      a.clipRefs.some((r) => r.clipId === existingClip.id)
        ? { ...a, duration: Math.max(a.duration, nextDuration) }
        : a
    ),
  };
  return ensured;
}

/** Syncs non-object tracks (camera / scene property / standalone rig) into the active Action. */
export function syncSharedTracksIntoActiveAction(
  state: SceneAnimationState,
  objects: SceneObject[]
): SceneAnimationState {
  const ensured = ensureActionModel(state, objects);
  const shared = ensured.tracks.filter(
    (tr) => getTrackOwnerObjectId(tr, objects) === null
  );
  const activeAction = getActiveSceneAction(ensured);
  if (!activeAction) return ensured;
  return {
    ...ensured,
    actions: (ensured.actions ?? []).map((a) =>
      a.id === activeAction.id
        ? {
            ...a,
            duration: Math.max(a.duration, maxTrackTime(shared)),
            sharedTracks: shared,
          }
        : a
    ),
  };
}

export function createSceneAction(
  state: SceneAnimationState,
  objects: SceneObject[],
  name?: string
): { state: SceneAnimationState; action: SceneActionItem } {
  const ensured = ensureActionModel(state, objects);
  const nextNum = (ensured.actions?.length ?? 0) + 1;
  const action: SceneActionItem = {
    id: `act-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
    name: name?.trim() || `Action ${nextNum}`,
    duration: Math.max(1, ensured.duration),
    clipRefs: [],
    sharedTracks: [],
  };
  const next: SceneAnimationState = {
    ...ensured,
    actions: [...(ensured.actions ?? []), action],
    activeActionId: action.id,
    tracks: [],
  };
  return { state: next, action };
}

export function selectSceneAction(
  state: SceneAnimationState,
  objects: SceneObject[],
  actionId: string
): SceneAnimationState {
  const ensured = ensureActionModel(state, objects);
  if (!(ensured.actions ?? []).some((a) => a.id === actionId)) return ensured;
  return applyActiveActionToTracks({ ...ensured, activeActionId: actionId });
}

export function renameSceneAction(
  state: SceneAnimationState,
  actionId: string,
  name: string
): SceneAnimationState {
  const trimmed = name.trim();
  if (!trimmed) return state;
  return {
    ...state,
    actions: (state.actions ?? []).map((a) =>
      a.id === actionId ? { ...a, name: trimmed } : a
    ),
  };
}

export function deleteSceneAction(
  state: SceneAnimationState,
  objects: SceneObject[],
  actionId: string
): SceneAnimationState {
  const ensured = ensureActionModel(state, objects);
  const remaining = (ensured.actions ?? []).filter((a) => a.id !== actionId);
  if (remaining.length === 0) {
    return {
      ...ensured,
      actions: [],
      activeActionId: null,
      tracks: [],
    };
  }
  const nextActive =
    ensured.activeActionId === actionId ? remaining[0].id : ensured.activeActionId;
  return applyActiveActionToTracks({
    ...ensured,
    actions: remaining,
    activeActionId: nextActive,
  });
}

export function addClipRefToAction(
  state: SceneAnimationState,
  objects: SceneObject[],
  actionId: string,
  objectId: string,
  clipId: string
): SceneAnimationState {
  const ensured = ensureActionModel(state, objects);
  const nextActions = (ensured.actions ?? []).map((a) => {
    if (a.id !== actionId) return a;
    return {
      ...a,
      clipRefs: [
        ...a.clipRefs,
        {
          id: `ref-${clipId}-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
          objectId,
          clipId,
          startOffset: 0,
          timeScale: 1,
          muted: false,
        },
      ],
    };
  });
  return applyActiveActionToTracks({ ...ensured, actions: nextActions });
}

export function updateActionClipRef(
  state: SceneAnimationState,
  objects: SceneObject[],
  actionId: string,
  refId: string,
  patch: Partial<SceneActionClipRef>
): SceneAnimationState {
  const ensured = ensureActionModel(state, objects);
  const nextActions = (ensured.actions ?? []).map((a) =>
    a.id !== actionId
      ? a
      : {
          ...a,
          clipRefs: a.clipRefs.map((r) => (r.id === refId ? { ...r, ...patch } : r)),
        }
  );
  return applyActiveActionToTracks({ ...ensured, actions: nextActions });
}

export function removeClipRefFromAction(
  state: SceneAnimationState,
  objects: SceneObject[],
  actionId: string,
  refId: string
): SceneAnimationState {
  const ensured = ensureActionModel(state, objects);
  const nextActions = (ensured.actions ?? []).map((a) =>
    a.id !== actionId
      ? a
      : {
          ...a,
          clipRefs: a.clipRefs.filter((r) => r.id !== refId),
          blendSpaces: (a.blendSpaces ?? []).filter((bs) => !bs.refIds.includes(refId)),
        }
  );
  return applyActiveActionToTracks({ ...ensured, actions: nextActions });
}

export function upsertActionBlendSpace(
  state: SceneAnimationState,
  objects: SceneObject[],
  actionId: string,
  blendSpace: ActionBlendSpace1D
): SceneAnimationState {
  const ensured = ensureActionModel(state, objects);
  const nextActions = (ensured.actions ?? []).map((a) => {
    if (a.id !== actionId) return a;
    const prev = a.blendSpaces ?? [];
    const exists = prev.some((bs) => bs.id === blendSpace.id);
    const nextBlendSpaces = exists
      ? prev.map((bs) => (bs.id === blendSpace.id ? blendSpace : bs))
      : [...prev, blendSpace];
    return { ...a, blendSpaces: nextBlendSpaces };
  });
  return applyActiveActionToTracks({ ...ensured, actions: nextActions });
}

export function resetActionBlendSpace(
  state: SceneAnimationState,
  objects: SceneObject[],
  actionId: string,
  blendSpaceId: string
): SceneAnimationState {
  const ensured = ensureActionModel(state, objects);
  const nextActions = (ensured.actions ?? []).map((a) =>
    a.id !== actionId
      ? a
      : { ...a, blendSpaces: (a.blendSpaces ?? []).filter((bs) => bs.id !== blendSpaceId) }
  );
  return applyActiveActionToTracks({ ...ensured, actions: nextActions });
}
