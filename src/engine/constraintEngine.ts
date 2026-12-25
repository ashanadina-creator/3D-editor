import * as THREE from 'three';
import type {
  AnimatedObjectPreviewState,
  ArmatureData,
  BoneData,
  ConstraintDefinition,
  ConstraintKind,
  ConstraintOwnerKind,
  ConstraintTrackAxis,
  IKChain,
  SceneObject,
  Vec3,
} from './types';

export interface ConstraintCatalogItem {
  kind: ConstraintKind;
  label: string;
  category: 'Transform' | 'Tracking' | 'Rigging';
  description: string;
  supportedOwners: ConstraintOwnerKind[];
}

export const CONSTRAINT_CATALOG: ConstraintCatalogItem[] = [
  {
    kind: 'copyLocation',
    label: 'Copy Location',
    category: 'Transform',
    description: 'Menyalin posisi dari objek target (per sumbu X/Y/Z).',
    supportedOwners: ['object'],
  },
  {
    kind: 'copyRotation',
    label: 'Copy Rotation',
    category: 'Transform',
    description: 'Menyalin rotasi dari objek target (per sumbu X/Y/Z).',
    supportedOwners: ['object'],
  },
  {
    kind: 'copyScale',
    label: 'Copy Scale',
    category: 'Transform',
    description: 'Menyalin skala dari objek target (per sumbu X/Y/Z).',
    supportedOwners: ['object'],
  },
  {
    kind: 'limitLocation',
    label: 'Limit Location',
    category: 'Transform',
    description: 'Membatasi rentang posisi objek pada sumbu Min/Max.',
    supportedOwners: ['object'],
  },
  {
    kind: 'floor',
    label: 'Floor',
    category: 'Transform',
    description: 'Menahan objek agar tidak menembus batas lantai/plane Y.',
    supportedOwners: ['object'],
  },
  {
    kind: 'trackTo',
    label: 'Track To (Look At)',
    category: 'Tracking',
    description: 'Mengarahkan sumbu objek agar selalu menghadap ke target.',
    supportedOwners: ['object'],
  },
  {
    kind: 'ik',
    label: 'Inverse Kinematics (IK)',
    category: 'Rigging',
    description: 'Menyelesaikan rantai tulang menuju target posisi (2-Bone / FABRIK).',
    supportedOwners: ['bone'],
  },
];

export function getConstraintCatalogItem(kind: ConstraintKind): ConstraintCatalogItem {
  return CONSTRAINT_CATALOG.find((item) => item.kind === kind) ?? CONSTRAINT_CATALOG[0];
}

export function createDefaultConstraint(
  kind: ConstraintKind,
  ownerKind: ConstraintOwnerKind,
  ownerId: string,
  options?: {
    ownerBoneId?: string;
    name?: string;
    targetObjectId?: string | null;
    targetPos?: Vec3;
    polePos?: Vec3 | null;
  }
): ConstraintDefinition {
  const catalog = getConstraintCatalogItem(kind);
  const id = `cst-${kind}-${Date.now()}-${Math.floor(Math.random() * 1000)}`;
  const base: ConstraintDefinition = {
    id,
    name: options?.name ?? catalog.label,
    kind,
    enabled: true,
    influence: 1.0,
    ownerKind,
    ownerId,
    targetObjectId: options?.targetObjectId ?? null,
  };

  switch (kind) {
    case 'copyLocation':
      return {
        ...base,
        useX: true,
        useY: true,
        useZ: true,
        useOffset: false,
        offset: [0, 0, 0],
      };
    case 'copyRotation':
    case 'copyScale':
      return {
        ...base,
        useX: true,
        useY: true,
        useZ: true,
      };
    case 'limitLocation':
      return {
        ...base,
        useMinX: false,
        minX: -2,
        useMaxX: false,
        maxX: 2,
        useMinY: true,
        minY: 0,
        useMaxY: false,
        maxY: 4,
        useMinZ: false,
        minZ: -2,
        useMaxZ: false,
        maxZ: 2,
      };
    case 'floor':
      return {
        ...base,
        floorOffset: 0,
      };
    case 'trackTo':
      return {
        ...base,
        trackAxis: 'z',
      };
    case 'ik':
      return {
        ...base,
        ownerKind: 'bone',
        ownerBoneId: options?.ownerBoneId,
        ik: {
          childBoneId: null,
          chainLength: 2,
          targetPos: options?.targetPos ? ([...options.targetPos] as Vec3) : [0.5, 1.0, 0.3],
          polePos: options?.polePos ? ([...options.polePos] as Vec3) : null,
          iterations: 10,
        },
      };
  }
}

// ============================================================================
// Pure Conversion / Sync Helpers (Single Source of Truth with Armature IK)
// ============================================================================

export function ikChainToConstraint(armatureId: string, ik: IKChain): ConstraintDefinition {
  return {
    id: ik.id,
    name: ik.name,
    kind: 'ik',
    enabled: ik.enabled,
    influence: Math.max(0, Math.min(1, ik.weight)),
    ownerKind: 'bone',
    ownerId: armatureId,
    ownerBoneId: ik.effectorBoneId,
    targetObjectId: ik.targetObjectId ?? null,
    ik: {
      childBoneId: ik.childBoneId ?? null,
      chainLength: ik.chainLength,
      targetPos: [...ik.targetPos] as Vec3,
      polePos: ik.polePos ? ([...ik.polePos] as Vec3) : null,
      targetObjectId: ik.targetObjectId ?? null,
      poleObjectId: ik.poleObjectId ?? null,
      iterations: ik.iterations,
    },
  };
}

export function constraintToIKChain(c: ConstraintDefinition): IKChain | null {
  if (c.kind !== 'ik' || !c.ownerBoneId || !c.ik) return null;
  return {
    id: c.id,
    name: c.name,
    enabled: c.enabled,
    effectorBoneId: c.ownerBoneId,
    childBoneId: c.ik.childBoneId ?? null,
    chainLength: c.ik.chainLength,
    targetPos: [...c.ik.targetPos] as Vec3,
    polePos: c.ik.polePos ? ([...c.ik.polePos] as Vec3) : null,
    targetObjectId: c.ik.targetObjectId ?? c.targetObjectId ?? null,
    poleObjectId: c.ik.poleObjectId ?? null,
    weight: Math.max(0, Math.min(1, c.influence)),
    iterations: c.ik.iterations,
  };
}

export function extractIKConstraintsFromArmatures(armatures: ArmatureData[]): ConstraintDefinition[] {
  const out: ConstraintDefinition[] = [];
  for (const arm of armatures) {
    for (const ik of arm.ikChains) {
      out.push(ikChainToConstraint(arm.id, ik));
    }
  }
  return out;
}

export function mergeArmatureIKIntoConstraints(
  existingConstraints: ConstraintDefinition[],
  armatures: ArmatureData[]
): ConstraintDefinition[] {
  const existingKeys = new Set(
    existingConstraints
      .filter((c) => c.kind === 'ik')
      .map((c) => `${c.ownerId}::${c.id}`)
  );
  const additions: ConstraintDefinition[] = [];
  for (const arm of armatures) {
    for (const ik of arm.ikChains) {
      const key = `${arm.id}::${ik.id}`;
      if (!existingKeys.has(key)) {
        additions.push(ikChainToConstraint(arm.id, ik));
      }
    }
  }
  return additions.length > 0 ? [...existingConstraints, ...additions] : existingConstraints;
}

export function upsertIKConstraintsForArmature(
  existingConstraints: ConstraintDefinition[],
  armature: ArmatureData
): ConstraintDefinition[] {
  const others = existingConstraints.filter(
    (c) => !(c.kind === 'ik' && c.ownerId === armature.id)
  );
  const nextIK = armature.ikChains.map((ik) => ikChainToConstraint(armature.id, ik));
  return [...others, ...nextIK];
}

export function syncArmatureIKChainsFromConstraints(
  armature: ArmatureData,
  constraints: ConstraintDefinition[]
): ArmatureData {
  const ikChains = constraints
    .filter((c) => c.kind === 'ik' && c.ownerKind === 'bone' && c.ownerId === armature.id)
    .map(constraintToIKChain)
    .filter((x): x is IKChain => x !== null);
  return { ...armature, ikChains };
}

// ============================================================================
// Bone IK Constraint Solver (Moved from rigging.ts into shared ConstraintEngine)
// ============================================================================

export interface SolvableBoneNode {
  bone: BoneData;
  restMatrix: THREE.Matrix4;
  restMatrixInv: THREE.Matrix4;
  worldMatrix: THREE.Matrix4;
  head: THREE.Vector3;
  tail: THREE.Vector3;
}

export interface IKDebugEntry {
  ikId: string;
  midJointPos: THREE.Vector3;
  targetPos: THREE.Vector3;
  polePos: THREE.Vector3 | null;
  solvedChainIds: string[];
}

function getBoneLen(b: BoneData): number {
  return Math.max(
    1e-4,
    Math.hypot(b.tail[0] - b.head[0], b.tail[1] - b.head[1], b.tail[2] - b.head[2])
  );
}

function getWorldRotationOffsetForDirection(
  fromDir: THREE.Vector3,
  toDir: THREE.Vector3
): THREE.Quaternion {
  const f = fromDir.clone().normalize();
  const t = toDir.clone().normalize();
  const dot = Math.max(-1, Math.min(1, f.dot(t)));
  if (dot > 0.99999) return new THREE.Quaternion();
  if (dot < -0.99999) {
    const ortho = Math.abs(f.x) < 0.9 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0);
    const axis = ortho.cross(f).normalize();
    return new THREE.Quaternion().setFromAxisAngle(axis, Math.PI);
  }
  return new THREE.Quaternion().setFromUnitVectors(f, t);
}

function collectBoneChain(
  bonesById: Map<string, SolvableBoneNode>,
  effectorBoneId: string,
  chainLength: number
): SolvableBoneNode[] {
  const chain: SolvableBoneNode[] = [];
  let cur = bonesById.get(effectorBoneId);
  const count = Math.max(1, Math.min(8, Math.round(chainLength)));
  while (cur && chain.length < count) {
    chain.unshift(cur);
    if (!cur.bone.parentId) break;
    cur = bonesById.get(cur.bone.parentId);
  }
  return chain;
}

function solveTwoBoneAnalyticIK(
  rootBone: SolvableBoneNode,
  midBone: SolvableBoneNode,
  targetWorld: THREE.Vector3,
  poleWorld: THREE.Vector3 | null,
  weight: number
): THREE.Vector3 {
  const aPos = rootBone.head.clone();
  const bPos = midBone.head.clone();
  const cPos = midBone.tail.clone();

  const len1 = Math.max(1e-4, aPos.distanceTo(bPos));
  const len2 = Math.max(1e-4, bPos.distanceTo(cPos));
  const toTarget = targetWorld.clone().sub(aPos);
  const rawDist = toTarget.length();
  const maxReach = Math.max(1e-4, len1 + len2 - 1e-4);
  const minReach = Math.max(1e-4, Math.abs(len1 - len2) + 1e-4);
  const dist = Math.max(minReach, Math.min(maxReach, rawDist));

  const dir =
    rawDist > 1e-6 ? toTarget.clone().multiplyScalar(1 / rawDist) : new THREE.Vector3(0, -1, 0);

  const cosAngle = Math.max(
    -1,
    Math.min(1, (len1 * len1 + dist * dist - len2 * len2) / (2 * len1 * dist))
  );
  const sinAngle = Math.sqrt(Math.max(0, 1 - cosAngle * cosAngle));

  let bendHint: THREE.Vector3;
  if (poleWorld) {
    bendHint = poleWorld.clone().sub(aPos);
  } else {
    bendHint = bPos.clone().sub(aPos);
  }
  const proj = bendHint.dot(dir);
  const bendPerp = bendHint.sub(dir.clone().multiplyScalar(proj));
  if (bendPerp.lengthSq() < 1e-6) {
    const fallback = Math.abs(dir.z) < 0.9 ? new THREE.Vector3(0, 0, 1) : new THREE.Vector3(1, 0, 0);
    bendPerp.copy(fallback).sub(dir.clone().multiplyScalar(fallback.dot(dir)));
  }
  bendPerp.normalize();

  const solvedMid = aPos
    .clone()
    .addScaledVector(dir, len1 * cosAngle)
    .addScaledVector(bendPerp, len1 * sinAngle);
  const solvedEnd = aPos.clone().addScaledVector(dir, dist);

  const curDir1 = bPos.clone().sub(aPos).normalize();
  const newDir1 = solvedMid.clone().sub(aPos).normalize();
  const qDelta1 = getWorldRotationOffsetForDirection(curDir1, newDir1);
  if (weight < 1) {
    qDelta1.slerp(new THREE.Quaternion(), 1 - weight);
  }

  const rotMat1 = new THREE.Matrix4().makeRotationFromQuaternion(qDelta1);
  const newRootWorld = new THREE.Matrix4()
    .makeTranslation(-aPos.x, -aPos.y, -aPos.z)
    .premultiply(rotMat1)
    .premultiply(new THREE.Matrix4().makeTranslation(aPos.x, aPos.y, aPos.z))
    .multiply(rootBone.worldMatrix);
  rootBone.worldMatrix.copy(newRootWorld);
  rootBone.head.copy(aPos);
  rootBone.tail.copy(new THREE.Vector3(0, getBoneLen(rootBone.bone), 0).applyMatrix4(rootBone.worldMatrix));

  const localMidInRoot = midBone.restMatrix.clone().premultiply(rootBone.restMatrixInv);
  const midAfterRoot = rootBone.worldMatrix.clone().multiply(localMidInRoot);
  const midOriginAfterRoot = new THREE.Vector3().setFromMatrixPosition(midAfterRoot);
  const midTailAfterRoot = new THREE.Vector3(0, len2, 0).applyMatrix4(midAfterRoot);

  const curDir2 = midTailAfterRoot.clone().sub(midOriginAfterRoot).normalize();
  const targetForMid = solvedEnd.clone().lerp(midTailAfterRoot, 1 - weight);
  const desiredDir2 = targetForMid.sub(midOriginAfterRoot);
  if (desiredDir2.lengthSq() > 1e-8) {
    desiredDir2.normalize();
    const qDelta2 = getWorldRotationOffsetForDirection(curDir2, desiredDir2);
    const rotMat2 = new THREE.Matrix4().makeRotationFromQuaternion(qDelta2);
    const newMidWorld = new THREE.Matrix4()
      .makeTranslation(-midOriginAfterRoot.x, -midOriginAfterRoot.y, -midOriginAfterRoot.z)
      .premultiply(rotMat2)
      .premultiply(
        new THREE.Matrix4().makeTranslation(
          midOriginAfterRoot.x,
          midOriginAfterRoot.y,
          midOriginAfterRoot.z
        )
      )
      .multiply(midAfterRoot);
    midBone.worldMatrix.copy(newMidWorld);
  } else {
    midBone.worldMatrix.copy(midAfterRoot);
  }
  midBone.head.setFromMatrixPosition(midBone.worldMatrix);
  midBone.tail.copy(new THREE.Vector3(0, len2, 0).applyMatrix4(midBone.worldMatrix));

  return midBone.head.clone();
}

function solveFabrikIK(
  chain: SolvableBoneNode[],
  targetWorld: THREE.Vector3,
  weight: number,
  iterations: number
): THREE.Vector3 {
  if (chain.length === 0) return new THREE.Vector3();
  const n = chain.length;
  const points: THREE.Vector3[] = chain.map((eb) => eb.head.clone());
  points.push(chain[n - 1].tail.clone());
  const lengths: number[] = chain.map((eb) => Math.max(1e-4, eb.head.distanceTo(eb.tail)));
  const rootFixed = points[0].clone();

  const totalLen = lengths.reduce((a, b) => a + b, 0);
  const distToTarget = rootFixed.distanceTo(targetWorld);
  const iters = Math.max(2, Math.min(24, Math.round(iterations || 8)));

  if (distToTarget >= totalLen - 1e-4) {
    const dir = targetWorld.clone().sub(rootFixed).normalize();
    for (let i = 0; i < n; i++) {
      points[i + 1].copy(points[i]).addScaledVector(dir, lengths[i]);
    }
  } else {
    for (let it = 0; it < iters; it++) {
      points[n].copy(targetWorld);
      for (let i = n - 1; i >= 0; i--) {
        const dir = points[i].clone().sub(points[i + 1]);
        const l = dir.length();
        if (l > 1e-6) {
          points[i].copy(points[i + 1]).addScaledVector(dir, lengths[i] / l);
        }
      }
      points[0].copy(rootFixed);
      for (let i = 0; i < n; i++) {
        const dir = points[i + 1].clone().sub(points[i]);
        const l = dir.length();
        if (l > 1e-6) {
          points[i + 1].copy(points[i]).addScaledVector(dir, lengths[i] / l);
        }
      }
      if (points[n].distanceTo(targetWorld) < 1e-3) break;
    }
  }

  for (let i = 0; i < n; i++) {
    const eb = chain[i];
    const startHead = eb.head.clone();
    const curDir = eb.tail.clone().sub(startHead).normalize();
    const solvedDir = points[i + 1].clone().sub(points[i]).normalize();
    const qDelta = getWorldRotationOffsetForDirection(curDir, solvedDir);
    if (weight < 1) {
      qDelta.slerp(new THREE.Quaternion(), 1 - weight);
    }
    const targetHead = i === 0 ? startHead : chain[i - 1].tail.clone();
    const rotMat = new THREE.Matrix4().makeRotationFromQuaternion(qDelta);
    const shifted = new THREE.Matrix4()
      .makeTranslation(-startHead.x, -startHead.y, -startHead.z)
      .premultiply(rotMat)
      .premultiply(new THREE.Matrix4().makeTranslation(targetHead.x, targetHead.y, targetHead.z))
      .multiply(eb.worldMatrix);
    eb.worldMatrix.copy(shifted);
    eb.head.setFromMatrixPosition(eb.worldMatrix);
    eb.tail.copy(new THREE.Vector3(0, lengths[i], 0).applyMatrix4(eb.worldMatrix));
  }

  return chain[Math.floor(n / 2)].head.clone();
}

export function solveIKConstraintsForArmature(
  bonesById: Map<string, SolvableBoneNode>,
  armature: ArmatureData,
  propagateDescendants: (parentId: string) => void,
  externalConstraints?: ConstraintDefinition[]
): IKDebugEntry[] {
  const ikList: IKChain[] = externalConstraints
    ? externalConstraints
        .filter((c) => c.kind === 'ik' && c.ownerKind === 'bone' && c.ownerId === armature.id)
        .map(constraintToIKChain)
        .filter((x): x is IKChain => x !== null)
    : armature.ikChains;

  const ikDebug: IKDebugEntry[] = [];
  for (const ik of ikList) {
    if (!ik.enabled || ik.weight <= 0.0001) continue;
    const chain = collectBoneChain(bonesById, ik.effectorBoneId, ik.chainLength);
    if (chain.length === 0) continue;

    const targetVec = new THREE.Vector3(ik.targetPos[0], ik.targetPos[1], ik.targetPos[2]);
    const poleVec = ik.polePos
      ? new THREE.Vector3(ik.polePos[0], ik.polePos[1], ik.polePos[2])
      : null;
    const weight = Math.max(0, Math.min(1, ik.weight));

    const midPos =
      chain.length === 2
        ? solveTwoBoneAnalyticIK(chain[0], chain[1], targetVec, poleVec, weight)
        : solveFabrikIK(chain, targetVec, weight, ik.iterations);

    propagateDescendants(ik.effectorBoneId);

    ikDebug.push({
      ikId: ik.id,
      midJointPos: midPos,
      targetPos: targetVec,
      polePos: poleVec,
      solvedChainIds: chain.map((c) => c.bone.id),
    });
  }

  return ikDebug;
}

// ============================================================================
// Object Constraint Evaluation (Non-destructive transform preview)
// ============================================================================

function getLocalAxisVector(axis: ConstraintTrackAxis): THREE.Vector3 {
  switch (axis) {
    case 'z':
      return new THREE.Vector3(0, 0, 1);
    case '-z':
      return new THREE.Vector3(0, 0, -1);
    case 'y':
      return new THREE.Vector3(0, 1, 0);
    case '-y':
      return new THREE.Vector3(0, -1, 0);
    case 'x':
      return new THREE.Vector3(1, 0, 0);
    case '-x':
      return new THREE.Vector3(-1, 0, 0);
  }
}

export function evaluateObjectConstraints(
  constraints: ConstraintDefinition[],
  objects: SceneObject[],
  baseStates: Record<string, AnimatedObjectPreviewState> = {}
): Record<string, AnimatedObjectPreviewState> {
  const objectConstraints = constraints.filter(
    (c) => c.enabled && c.ownerKind === 'object' && c.influence > 0.0001
  );
  if (objectConstraints.length === 0) return baseStates;

  const result: Record<string, AnimatedObjectPreviewState> = {};
  for (const [id, st] of Object.entries(baseStates)) {
    result[id] = {
      ...st,
      posOffset: [...st.posOffset] as Vec3,
      rotation: [...st.rotation] as Vec3,
      scale: [...st.scale] as Vec3,
    };
  }

  const objById = new Map(objects.map((o) => [o.id, o]));
  const ensureState = (id: string): AnimatedObjectPreviewState => {
    if (!result[id]) {
      result[id] = {
        posOffset: [0, 0, 0],
        rotation: [0, 0, 0],
        scale: [1, 1, 1],
      };
    }
    return result[id];
  };

  for (const c of objectConstraints) {
    const owner = objById.get(c.ownerId);
    if (!owner) continue;
    const st = ensureState(owner.id);
    const w = Math.max(0, Math.min(1, c.influence));
    const ownerBaseOrigin: Vec3 = owner.origin ?? [0, 0, 0];
    const ownerWorldPos: Vec3 = [
      ownerBaseOrigin[0] + st.posOffset[0],
      ownerBaseOrigin[1] + st.posOffset[1],
      ownerBaseOrigin[2] + st.posOffset[2],
    ];

    if (c.kind === 'copyLocation') {
      if (!c.targetObjectId || c.targetObjectId === owner.id) continue;
      const target = objById.get(c.targetObjectId);
      if (!target) continue;
      const targetSt = result[target.id];
      const targetBase: Vec3 = target.origin ?? [0, 0, 0];
      const targetPos: Vec3 = [
        targetBase[0] + (targetSt?.posOffset[0] ?? 0),
        targetBase[1] + (targetSt?.posOffset[1] ?? 0),
        targetBase[2] + (targetSt?.posOffset[2] ?? 0),
      ];
      const off: Vec3 = c.useOffset && c.offset ? c.offset : [0, 0, 0];
      if (c.useX !== false) {
        const desired = targetPos[0] + off[0];
        const next = ownerWorldPos[0] + (desired - ownerWorldPos[0]) * w;
        st.posOffset[0] = next - ownerBaseOrigin[0];
      }
      if (c.useY !== false) {
        const desired = targetPos[1] + off[1];
        const next = ownerWorldPos[1] + (desired - ownerWorldPos[1]) * w;
        st.posOffset[1] = next - ownerBaseOrigin[1];
      }
      if (c.useZ !== false) {
        const desired = targetPos[2] + off[2];
        const next = ownerWorldPos[2] + (desired - ownerWorldPos[2]) * w;
        st.posOffset[2] = next - ownerBaseOrigin[2];
      }
    } else if (c.kind === 'copyRotation') {
      if (!c.targetObjectId || c.targetObjectId === owner.id) continue;
      const target = objById.get(c.targetObjectId);
      if (!target) continue;
      const targetSt = result[target.id];
      const tRot: Vec3 = targetSt?.rotation ?? [0, 0, 0];
      if (c.useX !== false) st.rotation[0] = st.rotation[0] + (tRot[0] - st.rotation[0]) * w;
      if (c.useY !== false) st.rotation[1] = st.rotation[1] + (tRot[1] - st.rotation[1]) * w;
      if (c.useZ !== false) st.rotation[2] = st.rotation[2] + (tRot[2] - st.rotation[2]) * w;
    } else if (c.kind === 'copyScale') {
      if (!c.targetObjectId || c.targetObjectId === owner.id) continue;
      const target = objById.get(c.targetObjectId);
      if (!target) continue;
      const targetSt = result[target.id];
      const tScale: Vec3 = targetSt?.scale ?? [1, 1, 1];
      if (c.useX !== false) st.scale[0] = Math.max(0.01, st.scale[0] + (tScale[0] - st.scale[0]) * w);
      if (c.useY !== false) st.scale[1] = Math.max(0.01, st.scale[1] + (tScale[1] - st.scale[1]) * w);
      if (c.useZ !== false) st.scale[2] = Math.max(0.01, st.scale[2] + (tScale[2] - st.scale[2]) * w);
    } else if (c.kind === 'limitLocation') {
      let [x, y, z] = ownerWorldPos;
      if (c.useMinX && typeof c.minX === 'number' && x < c.minX) x = c.minX;
      if (c.useMaxX && typeof c.maxX === 'number' && x > c.maxX) x = c.maxX;
      if (c.useMinY && typeof c.minY === 'number' && y < c.minY) y = c.minY;
      if (c.useMaxY && typeof c.maxY === 'number' && y > c.maxY) y = c.maxY;
      if (c.useMinZ && typeof c.minZ === 'number' && z < c.minZ) z = c.minZ;
      if (c.useMaxZ && typeof c.maxZ === 'number' && z > c.maxZ) z = c.maxZ;
      st.posOffset[0] = ownerWorldPos[0] + (x - ownerWorldPos[0]) * w - ownerBaseOrigin[0];
      st.posOffset[1] = ownerWorldPos[1] + (y - ownerWorldPos[1]) * w - ownerBaseOrigin[1];
      st.posOffset[2] = ownerWorldPos[2] + (z - ownerWorldPos[2]) * w - ownerBaseOrigin[2];
    } else if (c.kind === 'floor') {
      let floorY = 0;
      if (c.targetObjectId && c.targetObjectId !== owner.id) {
        const target = objById.get(c.targetObjectId);
        if (target) {
          const targetSt = result[target.id];
          floorY = (target.origin?.[1] ?? 0) + (targetSt?.posOffset[1] ?? 0);
        }
      }
      const minY = floorY + (c.floorOffset ?? 0);
      if (ownerWorldPos[1] < minY) {
        const nextY = ownerWorldPos[1] + (minY - ownerWorldPos[1]) * w;
        st.posOffset[1] = nextY - ownerBaseOrigin[1];
      }
    } else if (c.kind === 'trackTo') {
      if (!c.targetObjectId || c.targetObjectId === owner.id) continue;
      const target = objById.get(c.targetObjectId);
      if (!target) continue;
      const targetSt = result[target.id];
      const targetBase: Vec3 = target.origin ?? [0, 0, 0];
      const targetPos = new THREE.Vector3(
        targetBase[0] + (targetSt?.posOffset[0] ?? 0),
        targetBase[1] + (targetSt?.posOffset[1] ?? 0),
        targetBase[2] + (targetSt?.posOffset[2] ?? 0)
      );
      const fromPos = new THREE.Vector3(ownerWorldPos[0], ownerWorldPos[1], ownerWorldPos[2]);
      const dir = targetPos.sub(fromPos);
      if (dir.lengthSq() < 1e-8) continue;
      dir.normalize();
      const axisVec = getLocalAxisVector(c.trackAxis ?? 'z');
      const targetQuat = new THREE.Quaternion().setFromUnitVectors(axisVec, dir);
      const curQuat = new THREE.Quaternion().setFromEuler(
        new THREE.Euler(st.rotation[0], st.rotation[1], st.rotation[2], 'XYZ')
      );
      curQuat.slerp(targetQuat, w);
      const outEuler = new THREE.Euler().setFromQuaternion(curQuat, 'XYZ');
      st.rotation = [outEuler.x, outEuler.y, outEuler.z];
    }
  }

  return result;
}
