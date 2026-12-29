import { Euler, Matrix4, Quaternion, Vector3 } from 'three';
import { SceneObject, Vec3 } from './types';

export function getObjectRotation(
  obj?: Pick<SceneObject, 'rotation' | 'emptyRotation'>
): Vec3 {
  if (obj?.rotation) return [obj.rotation[0], obj.rotation[1], obj.rotation[2]];
  if (obj?.emptyRotation) {
    return [obj.emptyRotation[0], obj.emptyRotation[1], obj.emptyRotation[2]];
  }
  return [0, 0, 0];
}

export function getObjectScale(
  obj?: Pick<SceneObject, 'scale' | 'emptyScale'>
): Vec3 {
  if (obj?.scale) return [obj.scale[0], obj.scale[1], obj.scale[2]];
  if (obj?.emptyScale) {
    return [obj.emptyScale[0], obj.emptyScale[1], obj.emptyScale[2]];
  }
  return [1, 1, 1];
}

export function isIdentityObjectTransform(
  rotation?: Vec3,
  scale?: Vec3,
  eps = 1e-4
): boolean {
  const rotOk =
    !rotation ||
    (Math.abs(rotation[0]) <= eps &&
      Math.abs(rotation[1]) <= eps &&
      Math.abs(rotation[2]) <= eps);
  const scaleOk =
    !scale ||
    (Math.abs(scale[0] - 1) <= eps &&
      Math.abs(scale[1] - 1) <= eps &&
      Math.abs(scale[2] - 1) <= eps);
  return rotOk && scaleOk;
}

/**
 * Builds the non-destructive world pivot matrix for an object:
 *   T(origin + posOffset) * R(rotation) * S(scale) * T(-origin)
 * Local mesh geometry remains unrotated and unscaled around `origin`.
 */
export function buildObjectPivotMatrix(
  origin: Vec3,
  rotation: Vec3,
  scale: Vec3,
  posOffset?: Vec3,
  target?: Matrix4
): Matrix4 {
  const out = target ?? new Matrix4();
  const invOrigin = new Matrix4().makeTranslation(-origin[0], -origin[1], -origin[2]);
  const ox = origin[0] + (posOffset ? posOffset[0] : 0);
  const oy = origin[1] + (posOffset ? posOffset[1] : 0);
  const oz = origin[2] + (posOffset ? posOffset[2] : 0);
  const originMat = new Matrix4().makeTranslation(ox, oy, oz);
  const q = new Quaternion().setFromEuler(
    new Euler(rotation[0], rotation[1], rotation[2], 'XYZ')
  );
  const sc = new Vector3(
    Math.max(0.01, scale[0]),
    Math.max(0.01, scale[1]),
    Math.max(0.01, scale[2])
  );
  const trs = new Matrix4().compose(new Vector3(0, 0, 0), q, sc);
  return out.multiplyMatrices(originMat, trs).multiply(invOrigin);
}

/** Composes a world-space delta quaternion onto an existing Euler XYZ rotation. */
export function composeObjectRotation(
  baseRotation: Vec3,
  deltaQuat: [number, number, number, number]
): Vec3 {
  const baseQ = new Quaternion().setFromEuler(
    new Euler(baseRotation[0], baseRotation[1], baseRotation[2], 'XYZ')
  );
  const dq = new Quaternion(deltaQuat[0], deltaQuat[1], deltaQuat[2], deltaQuat[3]);
  const composed = dq.multiply(baseQ).normalize();
  const euler = new Euler().setFromQuaternion(composed, 'XYZ');
  return [euler.x, euler.y, euler.z];
}

/** Multiplies a per-axis scale factor onto an existing object scale vector. */
export function composeObjectScale(baseScale: Vec3, deltaScale: Vec3): Vec3 {
  return [
    Math.max(0.01, baseScale[0] * Math.max(0.01, Math.abs(deltaScale[0] || 1))),
    Math.max(0.01, baseScale[1] * Math.max(0.01, Math.abs(deltaScale[1] || 1))),
    Math.max(0.01, baseScale[2] * Math.max(0.01, Math.abs(deltaScale[2] || 1))),
  ];
}
