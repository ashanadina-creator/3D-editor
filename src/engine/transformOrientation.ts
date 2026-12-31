import * as THREE from 'three';
import {
  BuiltInGizmoOrientation,
  CustomTransformOrientation,
  GizmoOrientation,
  SceneObject,
  Vec3,
} from './types';
import { computeFaceNormal, getVertMap } from './meshOps';
import { getObjectRotation, getObjectScale } from './objectTransform';
import { getMirrorLocalRotation } from './mirrorModifier';

export interface BuiltInOrientationMeta {
  id: BuiltInGizmoOrientation;
  label: string;
  shortLabel: string;
  description: string;
}

export const BUILT_IN_ORIENTATIONS: BuiltInOrientationMeta[] = [
  {
    id: 'default',
    label: 'Default',
    shortLabel: 'Default',
    description: 'Otomatis (Normal saat Extrude, Local saat Rotate/Scale)',
  },
  {
    id: 'world',
    label: 'Global',
    shortLabel: 'Global',
    description: 'Sumbu dunia tetap (X, Y, Z)',
  },
  {
    id: 'local',
    label: 'Local',
    shortLabel: 'Local',
    description: 'Mengikuti rotasi lokal objek aktif',
  },
  {
    id: 'normal',
    label: 'Normal',
    shortLabel: 'Normal',
    description: 'Sumbu Y sejajar normal seleksi',
  },
  {
    id: 'gimbal',
    label: 'Gimbal',
    shortLabel: 'Gimbal',
    description: 'Mengikuti sumbu rotasi Euler objek',
  },
  {
    id: 'view',
    label: 'View',
    shortLabel: 'View',
    description: 'Sejajar dengan arah kamera saat ini',
  },
  {
    id: 'parent',
    label: 'Parent',
    shortLabel: 'Parent',
    description: 'Ruang koordinat relatif parent',
  },
];

export function isCustomOrientation(orientation: GizmoOrientation): boolean {
  return orientation.startsWith('custom:');
}

export function getCustomOrientationId(orientation: GizmoOrientation): string | null {
  return orientation.startsWith('custom:') ? orientation.slice('custom:'.length) : null;
}

export function makeCustomOrientationKey(id: string): GizmoOrientation {
  return `custom:${id}`;
}

export function getOrientationDisplayName(
  orientation: GizmoOrientation,
  customOrientations: CustomTransformOrientation[]
): string {
  const customId = getCustomOrientationId(orientation);
  if (customId) {
    const found = customOrientations.find((o) => o.id === customId);
    return found?.name ?? 'Custom';
  }
  const builtIn = BUILT_IN_ORIENTATIONS.find((b) => b.id === orientation);
  return builtIn?.shortLabel ?? 'Default';
}

/**
 * Builds a right-handed orthonormal basis quaternion where:
 * - Y axis aligns to `normal`
 * - X axis aligns to `tangentHint` projected perpendicular to `normal`
 * - Z axis = X × Y
 */
export function buildBasisQuaternionFromNormalAndTangent(
  normal: Vec3,
  tangentHint?: Vec3
): [number, number, number, number] {
  const y = new THREE.Vector3(normal[0], normal[1], normal[2]);
  if (y.lengthSq() < 1e-10) {
    return [0, 0, 0, 1];
  }
  y.normalize();

  const x = new THREE.Vector3();
  if (tangentHint) {
    x.set(tangentHint[0], tangentHint[1], tangentHint[2]);
    x.addScaledVector(y, -x.dot(y));
  }
  if (x.lengthSq() < 1e-8) {
    const fallback =
      Math.abs(y.y) < 0.9 ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(1, 0, 0);
    x.crossVectors(fallback, y);
  }
  x.normalize();

  const z = new THREE.Vector3().crossVectors(x, y).normalize();
  // Re-orthogonalize X in case of floating-point drift
  x.crossVectors(y, z).normalize();

  const mat = new THREE.Matrix4().makeBasis(x, y, z);
  const q = new THREE.Quaternion().setFromRotationMatrix(mat).normalize();
  return [q.x, q.y, q.z, q.w];
}

/**
 * Computes the world-space orientation quaternion of a SceneObject,
 * matching Viewport3D's object rotation & mirror localRotation convention.
 */
export function computeObjectOrientationQuaternion(
  obj: SceneObject
): [number, number, number, number] {
  const rot = getObjectRotation(obj);
  const hasRot =
    Math.abs(rot[0]) > 1e-5 || Math.abs(rot[1]) > 1e-5 || Math.abs(rot[2]) > 1e-5;
  if (hasRot) {
    const euler = new THREE.Euler(rot[0], rot[1], rot[2], 'XYZ');
    const q = new THREE.Quaternion().setFromEuler(euler).normalize();
    return [q.x, q.y, q.z, q.w];
  }
  if (obj.mirror?.localRotation) {
    const mq = getMirrorLocalRotation(obj.mirror);
    const q = new THREE.Quaternion(mq[0], mq[1], mq[2], mq[3]).normalize();
    return [q.x, q.y, q.z, q.w];
  }
  return [0, 0, 0, 1];
}

/**
 * Computes an orthonormal world-space basis quaternion from one or more faces on `obj`.
 * Y aligns to the averaged outward face normal; X aligns to the primary edge tangent.
 */
export function computeFacesOrientationQuaternion(
  obj: SceneObject,
  faceIds: number[]
): [number, number, number, number] | null {
  if (!faceIds.length || !obj.mesh.faces.length) return null;
  const faceSet = new Set(faceIds);
  const vertMap = getVertMap(obj.mesh);
  const rot = getObjectRotation(obj);
  const scl = getObjectScale(obj);
  const objQuat = new THREE.Quaternion().setFromEuler(
    new THREE.Euler(rot[0], rot[1], rot[2], 'XYZ')
  );
  const invScale = new THREE.Vector3(
    Math.abs(scl[0]) > 1e-5 ? 1 / scl[0] : 1,
    Math.abs(scl[1]) > 1e-5 ? 1 / scl[1] : 1,
    Math.abs(scl[2]) > 1e-5 ? 1 / scl[2] : 1
  );

  let sumN = new THREE.Vector3(0, 0, 0);
  let tangentHint: THREE.Vector3 | null = null;
  let matched = 0;

  for (const f of obj.mesh.faces) {
    if (!faceSet.has(f.id) || f.vertIds.length < 3) continue;
    matched++;
    const fn = computeFaceNormal(f, vertMap);
    // Transform normal cleanly by inverse-transpose scale + object rotation
    const wn = new THREE.Vector3(fn[0] * invScale.x, fn[1] * invScale.y, fn[2] * invScale.z)
      .applyQuaternion(objQuat);
    if (wn.lengthSq() > 1e-10) {
      sumN.add(wn.normalize());
    }
    if (!tangentHint) {
      const v0 = vertMap.get(f.vertIds[0]);
      const v1 = vertMap.get(f.vertIds[1]);
      if (v0 && v1) {
        const edge = new THREE.Vector3(
          (v1.pos[0] - v0.pos[0]) * scl[0],
          (v1.pos[1] - v0.pos[1]) * scl[1],
          (v1.pos[2] - v0.pos[2]) * scl[2]
        ).applyQuaternion(objQuat);
        if (edge.lengthSq() > 1e-10) tangentHint = edge;
      }
    }
  }

  if (matched === 0 || sumN.lengthSq() < 1e-10) return null;
  sumN.normalize();
  return buildBasisQuaternionFromNormalAndTangent(
    [sumN.x, sumN.y, sumN.z],
    tangentHint ? [tangentHint.x, tangentHint.y, tangentHint.z] : undefined
  );
}

/**
 * Computes an orthonormal world-space basis quaternion from a named Face Group on `obj`.
 */
export function computeFaceGroupOrientationQuaternion(
  obj: SceneObject,
  faceGroupId: string
): [number, number, number, number] | null {
  const group = obj.faceGroups?.find((g) => g.id === faceGroupId);
  if (!group || group.faceIds.length === 0) return null;
  return computeFacesOrientationQuaternion(obj, group.faceIds);
}

/**
 * Resolves a custom orientation's active quaternion:
 * - Recomputes live from `source` when `live !== false` and source still exists.
 * - Otherwise falls back cleanly to the saved snapshot `quaternion`.
 */
export function resolveCustomOrientationQuaternion(
  orientation: CustomTransformOrientation,
  objects: SceneObject[]
): [number, number, number, number] {
  if (orientation.live !== false) {
    const src = orientation.source;
    const obj = objects.find((o) => o.id === src.objectId);
    if (obj) {
      if (src.kind === 'object') {
        return computeObjectOrientationQuaternion(obj);
      }
      if (src.kind === 'faces') {
        const q = computeFacesOrientationQuaternion(obj, src.faceIds);
        if (q) return q;
      }
      if (src.kind === 'faceGroup') {
        const q = computeFaceGroupOrientationQuaternion(obj, src.faceGroupId);
        if (q) return q;
      }
    }
  }
  const [x, y, z, w] = orientation.quaternion;
  const q = new THREE.Quaternion(x, y, z, w);
  if (q.lengthSq() < 1e-10) return [0, 0, 0, 1];
  q.normalize();
  return [q.x, q.y, q.z, q.w];
}

export function createCustomOrientationFromObject(
  obj: SceneObject,
  customName?: string
): CustomTransformOrientation {
  const q = computeObjectOrientationQuaternion(obj);
  return {
    id: `ori-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
    name: customName?.trim() || `${obj.name} (Obj)`,
    quaternion: q,
    source: { kind: 'object', objectId: obj.id, objectName: obj.name },
    live: true,
  };
}

export function createCustomOrientationFromFaces(
  obj: SceneObject,
  faceIds: number[],
  customName?: string
): CustomTransformOrientation | null {
  const q = computeFacesOrientationQuaternion(obj, faceIds);
  if (!q) return null;
  const label =
    faceIds.length === 1
      ? `${obj.name} · Face #${faceIds[0]}`
      : `${obj.name} · ${faceIds.length} Faces`;
  return {
    id: `ori-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
    name: customName?.trim() || label,
    quaternion: q,
    source: { kind: 'faces', objectId: obj.id, faceIds: [...faceIds], objectName: obj.name },
    live: true,
  };
}

export function createCustomOrientationFromFaceGroup(
  obj: SceneObject,
  faceGroupId: string,
  customName?: string
): CustomTransformOrientation | null {
  const group = obj.faceGroups?.find((g) => g.id === faceGroupId);
  if (!group) return null;
  const q = computeFaceGroupOrientationQuaternion(obj, faceGroupId);
  if (!q) return null;
  return {
    id: `ori-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
    name: customName?.trim() || `${group.name} (FG)`,
    quaternion: q,
    source: {
      kind: 'faceGroup',
      objectId: obj.id,
      faceGroupId: group.id,
      faceGroupName: group.name,
      objectName: obj.name,
    },
    live: true,
  };
}
