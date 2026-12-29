import * as THREE from 'three';
import { Vec3 } from './types';

export type HideVolumeMode = 'off' | 'plane' | 'box';

export interface HideVolumeConfig {
  mode: HideVolumeMode;
  /** When false: hides negative side of plane / outside of box. When true: flips plane / hides inside of box. */
  invert: boolean;
  /** World-space center position of the plane or box. */
  position: Vec3;
  /** Euler XYZ rotation in degrees. */
  rotation: Vec3;
  /** Full-width half-extents scale for box mode (box total size = scale * 2). */
  scale: Vec3;
}

export const DEFAULT_HIDE_VOLUME_CONFIG: HideVolumeConfig = {
  mode: 'off',
  invert: false,
  position: [0, 0.5, 0],
  rotation: [0, 0, 0],
  scale: [1.0, 1.0, 1.0],
};

const DEG_TO_RAD = Math.PI / 180;

function getVolumeQuaternion(rotationDeg: Vec3): THREE.Quaternion {
  const euler = new THREE.Euler(
    rotationDeg[0] * DEG_TO_RAD,
    rotationDeg[1] * DEG_TO_RAD,
    rotationDeg[2] * DEG_TO_RAD,
    'XYZ'
  );
  return new THREE.Quaternion().setFromEuler(euler);
}

/**
 * Pure check returning true when a world-space point is hidden by the active HideVolumeConfig.
 * Hidden points must not be selectable or editable.
 */
export function isPointHiddenByClip(
  worldPos: Vec3,
  cfg?: HideVolumeConfig | null
): boolean {
  if (!cfg || cfg.mode === 'off') return false;

  const q = getVolumeQuaternion(cfg.rotation);
  const invQ = q.clone().invert();
  const local = new THREE.Vector3(
    worldPos[0] - cfg.position[0],
    worldPos[1] - cfg.position[1],
    worldPos[2] - cfg.position[2]
  ).applyQuaternion(invQ);

  const eps = 1e-4;
  if (cfg.mode === 'plane') {
    // Local +Y is the default visible normal; invert flips which side is hidden.
    const visible = cfg.invert ? local.y <= eps : local.y >= -eps;
    return !visible;
  }

  // Box mode: half-extents = max(0.05, |scale|)
  const hx = Math.max(0.05, Math.abs(cfg.scale[0]));
  const hy = Math.max(0.05, Math.abs(cfg.scale[1]));
  const hz = Math.max(0.05, Math.abs(cfg.scale[2]));
  const inside =
    Math.abs(local.x) <= hx + eps &&
    Math.abs(local.y) <= hy + eps &&
    Math.abs(local.z) <= hz + eps;
  // invert=false => keep inside (hide outside); invert=true => hide inside (cutaway hole)
  return cfg.invert ? inside : !inside;
}

/**
 * Builds Three.js clippingPlanes and clipIntersection flag matching isPointHiddenByClip.
 */
export function buildThreeClippingPlanes(cfg?: HideVolumeConfig | null): {
  planes: THREE.Plane[];
  clipIntersection: boolean;
} {
  if (!cfg || cfg.mode === 'off') {
    return { planes: [], clipIntersection: false };
  }

  const center = new THREE.Vector3(cfg.position[0], cfg.position[1], cfg.position[2]);
  const q = getVolumeQuaternion(cfg.rotation);

  if (cfg.mode === 'plane') {
    const normal = new THREE.Vector3(0, cfg.invert ? -1 : 1, 0).applyQuaternion(q).normalize();
    return {
      planes: [new THREE.Plane().setFromNormalAndCoplanarPoint(normal, center)],
      clipIntersection: false,
    };
  }

  const hx = Math.max(0.05, Math.abs(cfg.scale[0]));
  const hy = Math.max(0.05, Math.abs(cfg.scale[1]));
  const hz = Math.max(0.05, Math.abs(cfg.scale[2]));

  // For invert=false (hide outside = keep inside): normals point INWARD, clipIntersection=false
  // For invert=true (hide inside = cutaway hole): normals point OUTWARD, clipIntersection=true
  const s = cfg.invert ? 1 : -1;
  const defs: Array<{ localNormal: THREE.Vector3; localPoint: THREE.Vector3 }> = [
    { localNormal: new THREE.Vector3(s, 0, 0), localPoint: new THREE.Vector3(hx, 0, 0) },
    { localNormal: new THREE.Vector3(-s, 0, 0), localPoint: new THREE.Vector3(-hx, 0, 0) },
    { localNormal: new THREE.Vector3(0, s, 0), localPoint: new THREE.Vector3(0, hy, 0) },
    { localNormal: new THREE.Vector3(0, -s, 0), localPoint: new THREE.Vector3(0, -hy, 0) },
    { localNormal: new THREE.Vector3(0, 0, s), localPoint: new THREE.Vector3(0, 0, hz) },
    { localNormal: new THREE.Vector3(0, 0, -s), localPoint: new THREE.Vector3(0, 0, -hz) },
  ];

  const planes = defs.map(({ localNormal, localPoint }) => {
    const wn = localNormal.applyQuaternion(q).normalize();
    const wp = localPoint.applyQuaternion(q).add(center);
    return new THREE.Plane().setFromNormalAndCoplanarPoint(wn, wp);
  });

  return { planes, clipIntersection: cfg.invert };
}
