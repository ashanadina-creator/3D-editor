import {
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
  ConstraintDefinition,
  CustomPropertyDefinition,
  DriverTransformChannel,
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

  for (const track of state.tracks) {
    if (track.muted) continue;

    if (track.kind === 'armature') {
      const baseArm = armatures.find((a) => a.id === track.targetId);
      if (!baseArm) continue;
      const clip =
        baseArm.animations.find((c) => c.id === (track.clipId ?? baseArm.activeAnimationId)) ??
        baseArm.animations[0];
      if (!clip || clip.keyframes.length === 0) continue;
      const spd = track.speed ?? 1;
      const sampled = sampleArmatureAnimation(baseArm, clip, tNorm * spd);
      armMap.set(sampled.id, sampled);
      continue;
    }

    const bracket = findBracketKeyframes(track.keyframes, tNorm, state.defaultEasing);
    if (!bracket) continue;
    const { k0, k1, alpha } = bracket;

    if (track.kind === 'object') {
      const st = ensureObjState(track.targetId);
      const v0 = k0.object;
      const v1 = k1.object;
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
    } else if (track.kind === 'material') {
      const st = ensureObjState(track.targetId);
      const v0 = k0.material;
      const v1 = k1.material;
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
    } else if (track.kind === 'modifier') {
      const v0 = k0.modifier;
      const v1 = k1.modifier;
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
        properties[track.targetId] = interpolatePropertyValue(
          p0.value,
          p1?.value ?? p0.value,
          valueType,
          alpha
        );
      }
    }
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
