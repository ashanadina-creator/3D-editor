import * as THREE from 'three';
import { cloneMeshData } from './primitives';
import {
  ArmatureData,
  ArmatureModifierConfig,
  BoneData,
  BoneWeightEntry,
  IKChain,
  MeshData,
  MeshFace,
  MeshVertex,
  SceneObject,
  SkeletalAnimationClip,
  SkeletalKeyframe,
  Vec3,
} from './types';

export function createDefaultArmatureModifier(): ArmatureModifierConfig {
  return {
    enabled: false,
    armatureId: null,
    skinningMode: 'linear',
    preserveVolume: false,
    autoWeightFalloff: 2.2,
    weights: undefined,
  };
}

export function getArmatureModifierConfig(
  obj?: Pick<SceneObject, 'armature'>
): ArmatureModifierConfig {
  if (!obj?.armature) return createDefaultArmatureModifier();
  return {
    ...createDefaultArmatureModifier(),
    ...obj.armature,
    weights: obj.armature.weights,
  };
}

export function cloneArmatureData(arm: ArmatureData): ArmatureData {
  return {
    ...arm,
    bones: arm.bones.map((b) => ({
      ...b,
      head: [...b.head] as Vec3,
      tail: [...b.tail] as Vec3,
      poseRotation: [...b.poseRotation] as Vec3,
      posePosition: [...b.posePosition] as Vec3,
      poseScale: [...b.poseScale] as Vec3,
    })),
    ikChains: arm.ikChains.map((ik) => ({
      ...ik,
      targetPos: [...ik.targetPos] as Vec3,
      polePos: ik.polePos ? ([...ik.polePos] as Vec3) : null,
    })),
    animations: arm.animations.map((clip) => ({
      ...clip,
      keyframes: clip.keyframes.map((kf) => ({
        ...kf,
        bones: Object.fromEntries(
          Object.entries(kf.bones).map(([bid, val]) => [
            bid,
            {
              rotation: val.rotation ? ([...val.rotation] as Vec3) : undefined,
              position: val.position ? ([...val.position] as Vec3) : undefined,
            },
          ])
        ),
        ik: kf.ik
          ? Object.fromEntries(
              Object.entries(kf.ik).map(([ikId, val]) => [
                ikId,
                {
                  targetPos: val.targetPos ? ([...val.targetPos] as Vec3) : undefined,
                  polePos:
                    val.polePos === undefined
                      ? undefined
                      : val.polePos
                      ? ([...val.polePos] as Vec3)
                      : null,
                },
              ])
            )
          : undefined,
      })),
    })),
  };
}

export interface EvaluatedBone {
  bone: BoneData;
  head: THREE.Vector3;
  tail: THREE.Vector3;
  restMatrix: THREE.Matrix4;
  restMatrixInv: THREE.Matrix4;
  worldMatrix: THREE.Matrix4;
  skinMatrix: THREE.Matrix4;
  skinQuat: THREE.Quaternion;
  skinDualQuat: [number, number, number, number, number, number, number, number];
}

export interface EvaluatedArmature {
  armatureId: string;
  bonesById: Map<string, EvaluatedBone>;
  orderedBones: EvaluatedBone[];
  ikDebug: {
    ikId: string;
    midJointPos: THREE.Vector3;
    targetPos: THREE.Vector3;
    polePos: THREE.Vector3 | null;
    solvedChainIds: string[];
  }[];
}

function getBoneRestMatrix(head: Vec3, tail: Vec3, out: THREE.Matrix4): THREE.Matrix4 {
  const h = new THREE.Vector3(head[0], head[1], head[2]);
  const t = new THREE.Vector3(tail[0], tail[1], tail[2]);
  const yAxis = t.sub(h);
  const len = yAxis.length();
  if (len < 1e-6) {
    yAxis.set(0, 1, 0);
  } else {
    yAxis.multiplyScalar(1 / len);
  }

  // Build stable orthonormal basis with +Z as preferred forward hint
  const ref = Math.abs(yAxis.z) < 0.9 ? new THREE.Vector3(0, 0, 1) : new THREE.Vector3(1, 0, 0);
  const xAxis = new THREE.Vector3().crossVectors(yAxis, ref).normalize();
  const zAxis = new THREE.Vector3().crossVectors(xAxis, yAxis).normalize();

  out.makeBasis(xAxis, yAxis, zAxis);
  out.setPosition(h);
  return out;
}

function buildTopologicalOrder(bones: BoneData[]): BoneData[] {
  const byId = new Map<string, BoneData>();
  const children = new Map<string | null, BoneData[]>();
  for (const b of bones) {
    byId.set(b.id, b);
    const pid = b.parentId && bones.some((p) => p.id === b.parentId) ? b.parentId : null;
    if (!children.has(pid)) children.set(pid, []);
    children.get(pid)!.push(b);
  }

  const ordered: BoneData[] = [];
  const visited = new Set<string>();
  const visit = (b: BoneData) => {
    if (visited.has(b.id)) return;
    visited.add(b.id);
    ordered.push(b);
    for (const c of children.get(b.id) ?? []) visit(c);
  };
  for (const root of children.get(null) ?? []) visit(root);
  for (const b of bones) visit(b);
  return ordered;
}

function matrixToDualQuat(
  m: THREE.Matrix4
): [number, number, number, number, number, number, number, number] {
  const pos = new THREE.Vector3();
  const quat = new THREE.Quaternion();
  const scale = new THREE.Vector3();
  m.decompose(pos, quat, scale);
  quat.normalize();

  const qx = quat.x;
  const qy = quat.y;
  const qz = quat.z;
  const qw = quat.w;
  const tx = pos.x;
  const ty = pos.y;
  const tz = pos.z;

  // Dual part: 0.5 * (t * q)
  const dx = 0.5 * (tx * qw + ty * qz - tz * qy);
  const dy = 0.5 * (-tx * qz + ty * qw + tz * qx);
  const dz = 0.5 * (tx * qy - ty * qx + tz * qw);
  const dw = -0.5 * (tx * qx + ty * qy + tz * qz);
  return [qx, qy, qz, qw, dx, dy, dz, dw];
}

function getBoneLength(b: BoneData): number {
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
  bonesById: Map<string, EvaluatedBone>,
  effectorBoneId: string,
  chainLength: number
): EvaluatedBone[] {
  const chain: EvaluatedBone[] = [];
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
  rootBone: EvaluatedBone,
  midBone: EvaluatedBone,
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

  const dir = rawDist > 1e-6 ? toTarget.clone().multiplyScalar(1 / rawDist) : new THREE.Vector3(0, -1, 0);

  // Law of cosines for root-to-mid angle
  const cosAngle = Math.max(-1, Math.min(1, (len1 * len1 + dist * dist - len2 * len2) / (2 * len1 * dist)));
  const sinAngle = Math.sqrt(Math.max(0, 1 - cosAngle * cosAngle));

  // Determine bend plane perpendicular axis using pole vector (or current mid joint)
  let bendHint: THREE.Vector3;
  if (poleWorld) {
    bendHint = poleWorld.clone().sub(aPos);
  } else {
    bendHint = bPos.clone().sub(aPos);
  }
  // Project bendHint perpendicular to dir
  const proj = bendHint.dot(dir);
  const bendPerp = bendHint.sub(dir.clone().multiplyScalar(proj));
  if (bendPerp.lengthSq() < 1e-6) {
    // Fallback perpendicular
    const fallback = Math.abs(dir.z) < 0.9 ? new THREE.Vector3(0, 0, 1) : new THREE.Vector3(1, 0, 0);
    bendPerp.copy(fallback).sub(dir.clone().multiplyScalar(fallback.dot(dir)));
  }
  bendPerp.normalize();

  // Solved mid joint and end joint positions in world space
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

  // Apply rotation delta around rootBone.head
  const rotMat1 = new THREE.Matrix4().makeRotationFromQuaternion(qDelta1);
  const newRootWorld = new THREE.Matrix4()
    .makeTranslation(-aPos.x, -aPos.y, -aPos.z)
    .premultiply(rotMat1)
    .premultiply(new THREE.Matrix4().makeTranslation(aPos.x, aPos.y, aPos.z))
    .multiply(rootBone.worldMatrix);
  rootBone.worldMatrix.copy(newRootWorld);
  rootBone.head.copy(aPos);
  const lenRoot = getBoneLength(rootBone.bone);
  rootBone.tail.copy(
    new THREE.Vector3(0, lenRoot, 0).applyMatrix4(rootBone.worldMatrix)
  );

  // Move midBone relative to rotated rootBone (preserving offset if non-connected)
  const localMidInRoot = midBone.restMatrix.clone().premultiply(rootBone.restMatrixInv);
  const midAfterRoot = rootBone.worldMatrix.clone().multiply(localMidInRoot);
  const midOriginAfterRoot = new THREE.Vector3().setFromMatrixPosition(midAfterRoot);
  const midTailAfterRoot = new THREE.Vector3(0, len2, 0).applyMatrix4(midAfterRoot);

  // Rotate midBone toward solvedEnd (or blended target if weight < 1)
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
  midBone.tail.copy(
    new THREE.Vector3(0, len2, 0).applyMatrix4(midBone.worldMatrix)
  );

  return midBone.head.clone();
}

function solveFabrikIK(
  chain: EvaluatedBone[],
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
      // Backward reaching
      points[n].copy(targetWorld);
      for (let i = n - 1; i >= 0; i--) {
        const dir = points[i].clone().sub(points[i + 1]);
        const l = dir.length();
        if (l > 1e-6) {
          points[i].copy(points[i + 1]).addScaledVector(dir, lengths[i] / l);
        }
      }
      // Forward reaching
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

  // Apply solved directions back into bone world matrices
  for (let i = 0; i < n; i++) {
    const eb = chain[i];
    const parent = eb.bone.parentId ? undefined : null;
    void parent;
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

export function evaluateArmaturePose(armature: ArmatureData): EvaluatedArmature {
  const ordered = buildTopologicalOrder(armature.bones);
  const bonesById = new Map<string, EvaluatedBone>();
  const childrenMap = new Map<string, BoneData[]>();

  for (const b of ordered) {
    if (b.parentId) {
      if (!childrenMap.has(b.parentId)) childrenMap.set(b.parentId, []);
      childrenMap.get(b.parentId)!.push(b);
    }
  }

  // 1. Build Rest Matrices
  const restById = new Map<string, { mat: THREE.Matrix4; inv: THREE.Matrix4; len: number }>();
  for (const b of ordered) {
    const mat = new THREE.Matrix4();
    getBoneRestMatrix(b.head, b.tail, mat);
    const inv = mat.clone().invert();
    restById.set(b.id, { mat, inv, len: getBoneLength(b) });
  }

  // 2. Forward Kinematics Pass
  const localPoseMat = new THREE.Matrix4();
  const poseQuat = new THREE.Quaternion();
  const poseEuler = new THREE.Euler(0, 0, 0, 'XYZ');
  const posePos = new THREE.Vector3();
  const poseScale = new THREE.Vector3();

  for (const b of ordered) {
    const rest = restById.get(b.id)!;
    const parentEval = b.parentId ? bonesById.get(b.parentId) : undefined;

    poseEuler.set(b.poseRotation[0], b.poseRotation[1], b.poseRotation[2], 'XYZ');
    poseQuat.setFromEuler(poseEuler);
    posePos.set(b.posePosition[0], b.posePosition[1], b.posePosition[2]);
    poseScale.set(b.poseScale[0] || 1, b.poseScale[1] || 1, b.poseScale[2] || 1);
    localPoseMat.compose(posePos, poseQuat, poseScale);

    let worldMatrix: THREE.Matrix4;
    if (parentEval) {
      const restLocal = rest.mat.clone().premultiply(parentEval.restMatrixInv);
      worldMatrix = parentEval.worldMatrix.clone().multiply(restLocal).multiply(localPoseMat);
    } else {
      worldMatrix = rest.mat.clone().multiply(localPoseMat);
    }

    const head = new THREE.Vector3().setFromMatrixPosition(worldMatrix);
    const tail = new THREE.Vector3(0, rest.len, 0).applyMatrix4(worldMatrix);

    bonesById.set(b.id, {
      bone: b,
      head,
      tail,
      restMatrix: rest.mat,
      restMatrixInv: rest.inv,
      worldMatrix,
      skinMatrix: new THREE.Matrix4(),
      skinQuat: new THREE.Quaternion(),
      skinDualQuat: [0, 0, 0, 1, 0, 0, 0, 0],
    });
  }

  // 3. Re-propagate helper for descendants after IK edits a bone
  const propagateDescendants = (parentId: string) => {
    const parentEval = bonesById.get(parentId);
    if (!parentEval) return;
    for (const child of childrenMap.get(parentId) ?? []) {
      const childEval = bonesById.get(child.id);
      if (!childEval) continue;
      const rest = restById.get(child.id)!;
      const restLocal = rest.mat.clone().premultiply(parentEval.restMatrixInv);

      poseEuler.set(child.poseRotation[0], child.poseRotation[1], child.poseRotation[2], 'XYZ');
      poseQuat.setFromEuler(poseEuler);
      posePos.set(child.posePosition[0], child.posePosition[1], child.posePosition[2]);
      poseScale.set(child.poseScale[0] || 1, child.poseScale[1] || 1, child.poseScale[2] || 1);
      localPoseMat.compose(posePos, poseQuat, poseScale);

      childEval.worldMatrix.copy(parentEval.worldMatrix).multiply(restLocal).multiply(localPoseMat);
      childEval.head.setFromMatrixPosition(childEval.worldMatrix);
      childEval.tail.copy(new THREE.Vector3(0, rest.len, 0).applyMatrix4(childEval.worldMatrix));
      propagateDescendants(child.id);
    }
  };

  // 4. Solve Active IK Chains
  const ikDebug: EvaluatedArmature['ikDebug'] = [];
  for (const ik of armature.ikChains) {
    if (!ik.enabled || ik.weight <= 0.0001) continue;
    const chain = collectBoneChain(bonesById, ik.effectorBoneId, ik.chainLength);
    if (chain.length === 0) continue;

    const targetVec = new THREE.Vector3(ik.targetPos[0], ik.targetPos[1], ik.targetPos[2]);
    const poleVec = ik.polePos
      ? new THREE.Vector3(ik.polePos[0], ik.polePos[1], ik.polePos[2])
      : null;
    const weight = Math.max(0, Math.min(1, ik.weight));

    let midPos: THREE.Vector3;
    if (chain.length === 2) {
      midPos = solveTwoBoneAnalyticIK(chain[0], chain[1], targetVec, poleVec, weight);
    } else {
      midPos = solveFabrikIK(chain, targetVec, weight, ik.iterations);
    }

    // Re-propagate children attached to the effector (e.g. hand/foot/toe)
    propagateDescendants(ik.effectorBoneId);

    ikDebug.push({
      ikId: ik.id,
      midJointPos: midPos,
      targetPos: targetVec,
      polePos: poleVec,
      solvedChainIds: chain.map((c) => c.bone.id),
    });
  }

  // 5. Finalize Skin Matrices & Dual Quaternions
  const orderedBones: EvaluatedBone[] = [];
  for (const b of ordered) {
    const eb = bonesById.get(b.id)!;
    eb.skinMatrix.copy(eb.worldMatrix).multiply(eb.restMatrixInv);
    eb.skinQuat.setFromRotationMatrix(eb.skinMatrix).normalize();
    eb.skinDualQuat = matrixToDualQuat(eb.skinMatrix);
    orderedBones.push(eb);
  }

  return {
    armatureId: armature.id,
    bonesById,
    orderedBones,
    ikDebug,
  };
}

function distToSegment(p: Vec3, a: Vec3, b: Vec3): { dist: number; t: number } {
  const abx = b[0] - a[0];
  const aby = b[1] - a[1];
  const abz = b[2] - a[2];
  const apx = p[0] - a[0];
  const apy = p[1] - a[1];
  const apz = p[2] - a[2];
  const abLenSq = abx * abx + aby * aby + abz * abz;
  const t = abLenSq < 1e-10 ? 0 : Math.max(0, Math.min(1, (apx * abx + apy * aby + apz * abz) / abLenSq));
  const cx = a[0] + abx * t;
  const cy = a[1] + aby * t;
  const cz = a[2] + abz * t;
  return {
    dist: Math.hypot(p[0] - cx, p[1] - cy, p[2] - cz),
    t,
  };
}

/**
 * Computes smooth, normalized per-vertex bone weights (top 4 influences) using
 * distance-to-bone-segment with left/right side awareness so limbs don't bleed.
 */
export function computeAutoSkinWeights(
  mesh: MeshData,
  armature: ArmatureData,
  falloff = 2.2
): Record<number, BoneWeightEntry[]> {
  const weights: Record<number, BoneWeightEntry[]> = {};
  if (armature.bones.length === 0 || mesh.vertices.length === 0) return weights;

  // Estimate mesh horizontal center & width for side awareness
  let minX = Infinity;
  let maxX = -Infinity;
  for (const v of mesh.vertices) {
    if (v.pos[0] < minX) minX = v.pos[0];
    if (v.pos[0] > maxX) maxX = v.pos[0];
  }
  const midX = (minX + maxX) * 0.5;
  const width = Math.max(0.2, maxX - minX);
  const power = Math.max(1.2, Math.min(5.0, falloff * 1.4));
  const eps = 0.015;

  for (const v of mesh.vertices) {
    const px = v.pos[0];
    const relX = (px - midX) / (width * 0.5); // -1 (R) .. +1 (L)
    const scores: BoneWeightEntry[] = [];

    for (const b of armature.bones) {
      const { dist } = distToSegment(v.pos, b.head, b.tail);
      const len = getBoneLength(b);

      // Gentle side penalty so left leg/arm bones don't pull the opposite side
      let sideMul = 1.0;
      if (b.side === 'left' && relX < -0.18) {
        sideMul = 0.08;
      } else if (b.side === 'right' && relX > 0.18) {
        sideMul = 0.08;
      }

      // Bias slightly by bone length so tiny toe/hand bones don't overwhelm thighs/chest
      const effectiveDist = Math.max(eps, dist / Math.max(0.18, Math.pow(len, 0.35)));
      const raw = (1 / Math.pow(effectiveDist, power)) * sideMul;
      if (raw > 1e-6) {
        scores.push({ boneId: b.id, weight: raw });
      }
    }

    if (scores.length === 0) {
      weights[v.id] = [{ boneId: armature.bones[0].id, weight: 1 }];
      continue;
    }

    scores.sort((a, b) => b.weight - a.weight);
    const top = scores.slice(0, 4);
    const sum = top.reduce((acc, e) => acc + e.weight, 0);
    weights[v.id] =
      sum > 1e-9
        ? top
            .map((e) => ({ boneId: e.boneId, weight: e.weight / sum }))
            .filter((e) => e.weight >= 0.01)
        : [{ boneId: top[0].boneId, weight: 1 }];

    // Re-normalize after filtering tiny weights
    const sum2 = weights[v.id].reduce((acc, e) => acc + e.weight, 0);
    if (sum2 > 1e-9) {
      weights[v.id] = weights[v.id].map((e) => ({
        boneId: e.boneId,
        weight: e.weight / sum2,
      }));
    }
  }

  return weights;
}

const _tmpVec = new THREE.Vector3();
const _tmpOut = new THREE.Vector3();

function transformPointByDualQuat(
  p: Vec3,
  dq: [number, number, number, number, number, number, number, number]
): Vec3 {
  const [rx, ry, rz, rw, dx, dy, dz, dw] = dq;
  // Normalize dual quaternion
  const norm = Math.hypot(rx, ry, rz, rw);
  if (norm < 1e-8) return [p[0], p[1], p[2]];
  const inv = 1 / norm;
  const qx = rx * inv;
  const qy = ry * inv;
  const qz = rz * inv;
  const qw = rw * inv;
  const ex = dx * inv;
  const ey = dy * inv;
  const ez = dz * inv;
  const ew = dw * inv;

  // Translation: t = 2 * (d * conj(q))
  const tx = 2 * (-ew * qx + ex * qw - ey * qz + ez * qy);
  const ty = 2 * (-ew * qy + ex * qz + ey * qw - ez * qx);
  const tz = 2 * (-ew * qz - ex * qy + ey * qx + ez * qw);

  // Rotate p by q
  const px = p[0];
  const py = p[1];
  const pz = p[2];
  const ix = qw * px + qy * pz - qz * py;
  const iy = qw * py + qz * px - qx * pz;
  const iz = qw * pz + qx * py - qy * px;
  const iw = -qx * px - qy * py - qz * pz;

  const outX = ix * qw + iw * -qx + iy * -qz - iz * -qy + tx;
  const outY = iy * qw + iw * -qy + iz * -qx - ix * -qz + ty;
  const outZ = iz * qw + iw * -qz + ix * -qy - iy * -qx + tz;
  return [outX, outY, outZ];
}

export function deformPositionsWithArmature(
  basePositions: readonly Vec3[],
  vertexIds: readonly number[],
  evaluated: EvaluatedArmature,
  weightsMap: Record<number, BoneWeightEntry[]> | undefined,
  config: ArmatureModifierConfig
): Vec3[] {
  const out: Vec3[] = new Array(basePositions.length);
  const useDqs = config.skinningMode === 'dualQuaternion' || config.preserveVolume;

  for (let i = 0; i < basePositions.length; i++) {
    const p = basePositions[i];
    const vid = vertexIds[i];
    const entries = weightsMap?.[vid];
    if (!entries || entries.length === 0) {
      out[i] = [p[0], p[1], p[2]];
      continue;
    }

    if (useDqs) {
      let rx = 0, ry = 0, rz = 0, rw = 0;
      let dx = 0, dy = 0, dz = 0, dw = 0;
      let refQ: [number, number, number, number] | null = null;
      let totalW = 0;

      for (const e of entries) {
        const eb = evaluated.bonesById.get(e.boneId);
        if (!eb || e.weight <= 1e-6) continue;
        const dq = eb.skinDualQuat;
        let w = e.weight;
        if (!refQ) {
          refQ = [dq[0], dq[1], dq[2], dq[3]];
        } else if (refQ[0] * dq[0] + refQ[1] * dq[1] + refQ[2] * dq[2] + refQ[3] * dq[3] < 0) {
          w = -w;
        }
        rx += dq[0] * w;
        ry += dq[1] * w;
        rz += dq[2] * w;
        rw += dq[3] * w;
        dx += dq[4] * w;
        dy += dq[5] * w;
        dz += dq[6] * w;
        dw += dq[7] * w;
        totalW += Math.abs(e.weight);
      }

      if (totalW < 1e-6) {
        out[i] = [p[0], p[1], p[2]];
      } else {
        out[i] = transformPointByDualQuat(p, [rx, ry, rz, rw, dx, dy, dz, dw]);
      }
    } else {
      let sx = 0;
      let sy = 0;
      let sz = 0;
      let totalW = 0;
      _tmpVec.set(p[0], p[1], p[2]);
      for (const e of entries) {
        const eb = evaluated.bonesById.get(e.boneId);
        if (!eb || e.weight <= 1e-6) continue;
        _tmpOut.copy(_tmpVec).applyMatrix4(eb.skinMatrix);
        sx += _tmpOut.x * e.weight;
        sy += _tmpOut.y * e.weight;
        sz += _tmpOut.z * e.weight;
        totalW += e.weight;
      }
      if (totalW < 1e-6) {
        out[i] = [p[0], p[1], p[2]];
      } else {
        const inv = 1 / totalW;
        out[i] = [sx * inv, sy * inv, sz * inv];
      }
    }
  }
  return out;
}

export function applyArmatureModifier(
  mesh: MeshData,
  armature: ArmatureData | null | undefined,
  config?: ArmatureModifierConfig
): MeshData {
  if (!config || !config.enabled || !armature || armature.bones.length === 0) {
    return mesh;
  }
  const evaluated = evaluateArmaturePose(armature);
  const weights =
    config.weights && Object.keys(config.weights).length > 0
      ? config.weights
      : computeAutoSkinWeights(mesh, armature, config.autoWeightFalloff);

  const working = cloneMeshData(mesh);
  const basePos = working.vertices.map((v) => v.pos);
  const vertIds = working.vertices.map((v) => v.id);
  const deformed = deformPositionsWithArmature(basePos, vertIds, evaluated, weights, config);
  for (let i = 0; i < working.vertices.length; i++) {
    working.vertices[i].pos = deformed[i];
  }
  return working;
}

export function resetArmaturePose(armature: ArmatureData): ArmatureData {
  const next = cloneArmatureData(armature);
  for (const b of next.bones) {
    b.poseRotation = [0, 0, 0];
    b.posePosition = [0, 0, 0];
    b.poseScale = [1, 1, 1];
  }
  // Reset IK targets to bone rest positions
  const boneMap = new Map(next.bones.map((b) => [b.id, b]));
  for (const ik of next.ikChains) {
    const eff = boneMap.get(ik.effectorBoneId);
    if (eff) {
      ik.targetPos = [...eff.tail] as Vec3;
      const isArm = ik.id.includes('arm');
      ik.polePos = isArm
        ? [eff.head[0], eff.head[1] + 0.05, eff.head[2] - 0.5]
        : [eff.head[0], eff.head[1], eff.head[2] + 0.55];
    }
  }
  return next;
}

export function snapIKTargetsToCurrentPose(armature: ArmatureData): ArmatureData {
  const next = cloneArmatureData(armature);
  const evaluated = evaluateArmaturePose({
    ...next,
    ikChains: next.ikChains.map((ik) => ({ ...ik, enabled: false })),
  });
  for (const ik of next.ikChains) {
    const eb = evaluated.bonesById.get(ik.effectorBoneId);
    if (!eb) continue;
    ik.targetPos = [eb.tail.x, eb.tail.y, eb.tail.z];
    const isArm = ik.id.includes('arm');
    ik.polePos = [
      eb.head.x,
      eb.head.y,
      eb.head.z + (isArm ? -0.45 : 0.45),
    ];
  }
  return next;
}

export function fitArmatureToMesh(armature: ArmatureData, mesh: MeshData): ArmatureData {
  if (mesh.vertices.length === 0) return armature;
  let minX = Infinity, minY = Infinity, minZ = Infinity;
  let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
  for (const v of mesh.vertices) {
    minX = Math.min(minX, v.pos[0]);
    minY = Math.min(minY, v.pos[1]);
    minZ = Math.min(minZ, v.pos[2]);
    maxX = Math.max(maxX, v.pos[0]);
    maxY = Math.max(maxY, v.pos[1]);
    maxZ = Math.max(maxZ, v.pos[2]);
  }
  const meshHeight = Math.max(0.4, maxY - minY);
  const meshCenterX = (minX + maxX) * 0.5;
  const meshCenterZ = (minZ + maxZ) * 0.5;

  // Measure current armature Y bounds
  let aMinY = Infinity, aMaxY = -Infinity;
  for (const b of armature.bones) {
    aMinY = Math.min(aMinY, b.head[1], b.tail[1]);
    aMaxY = Math.max(aMaxY, b.head[1], b.tail[1]);
  }
  const armHeight = Math.max(0.1, aMaxY - aMinY);
  const scale = meshHeight / armHeight;

  const mapPt = (p: Vec3): Vec3 => [
    meshCenterX + p[0] * scale,
    minY + (p[1] - aMinY) * scale,
    meshCenterZ + p[2] * scale,
  ];

  const next = cloneArmatureData(armature);
  for (const b of next.bones) {
    b.head = mapPt(b.head);
    b.tail = mapPt(b.tail);
    b.posePosition = [0, 0, 0];
    b.poseRotation = [0, 0, 0];
    b.poseScale = [1, 1, 1];
  }
  for (const ik of next.ikChains) {
    ik.targetPos = mapPt(ik.targetPos);
    if (ik.polePos) ik.polePos = mapPt(ik.polePos);
  }
  return next;
}

export function createHumanoidPresetAnimations(armature: ArmatureData): SkeletalAnimationClip[] {
  const boneById = new Map(armature.bones.map((b) => [b.id, b]));
  const ikById = new Map(armature.ikChains.map((ik) => [ik.id, ik]));

  const handL = boneById.get('forearm.L')?.tail ?? [0.76, 1.32, 0];
  const handR = boneById.get('forearm.R')?.tail ?? [-0.76, 1.32, 0];
  const footL = boneById.get('shin.L')?.tail ?? [0.11, 0.08, 0];
  const footR = boneById.get('shin.R')?.tail ?? [-0.11, 0.08, 0];
  const legScale = Math.max(0.3, (boneById.get('hips')?.head[1] ?? 0.94) / 0.94);

  const armPoleL = ikById.get('arm_ik_L')?.polePos ?? [0.46, 1.3, -0.45];
  const armPoleR = ikById.get('arm_ik_R')?.polePos ?? [-0.46, 1.3, -0.45];
  const legPoleL = ikById.get('leg_ik_L')?.polePos ?? [0.11, 0.5, 0.55];
  const legPoleR = ikById.get('leg_ik_R')?.polePos ?? [-0.11, 0.5, 0.55];

  const idle: SkeletalAnimationClip = {
    id: 'clip-idle',
    name: 'Idle',
    duration: 2.4,
    loop: true,
    interpolation: 'smooth',
    keyframes: [
      {
        id: 'idle-0',
        time: 0,
        bones: {
          hips: { position: [0, 0, 0], rotation: [0, 0, 0] },
          spine: { rotation: [0.02, 0, 0] },
          chest: { rotation: [0.02, 0, 0] },
          head: { rotation: [0, 0, 0] },
          'upperArm.L': { rotation: [0, 0, -1.05] },
          'upperArm.R': { rotation: [0, 0, 1.05] },
        },
        ik: {
          arm_ik_L: { targetPos: [handL[0] * 0.52, handL[1] - 0.34 * legScale, 0.06], polePos: armPoleL },
          arm_ik_R: { targetPos: [handR[0] * 0.52, handR[1] - 0.34 * legScale, 0.06], polePos: armPoleR },
          leg_ik_L: { targetPos: [...footL] as Vec3, polePos: legPoleL },
          leg_ik_R: { targetPos: [...footR] as Vec3, polePos: legPoleR },
        },
      },
      {
        id: 'idle-1',
        time: 1.2,
        bones: {
          hips: { position: [0, -0.025 * legScale, 0], rotation: [0, 0.03, 0] },
          spine: { rotation: [-0.03, 0, 0] },
          chest: { rotation: [-0.04, 0, 0] },
          head: { rotation: [0.04, -0.04, 0] },
          'upperArm.L': { rotation: [0, 0, -1.0] },
          'upperArm.R': { rotation: [0, 0, 1.0] },
        },
        ik: {
          arm_ik_L: { targetPos: [handL[0] * 0.54, handL[1] - 0.36 * legScale, 0.08], polePos: armPoleL },
          arm_ik_R: { targetPos: [handR[0] * 0.54, handR[1] - 0.36 * legScale, 0.08], polePos: armPoleR },
          leg_ik_L: { targetPos: [...footL] as Vec3, polePos: legPoleL },
          leg_ik_R: { targetPos: [...footR] as Vec3, polePos: legPoleR },
        },
      },
      {
        id: 'idle-2',
        time: 2.4,
        bones: {
          hips: { position: [0, 0, 0], rotation: [0, 0, 0] },
          spine: { rotation: [0.02, 0, 0] },
          chest: { rotation: [0.02, 0, 0] },
          head: { rotation: [0, 0, 0] },
          'upperArm.L': { rotation: [0, 0, -1.05] },
          'upperArm.R': { rotation: [0, 0, 1.05] },
        },
        ik: {
          arm_ik_L: { targetPos: [handL[0] * 0.52, handL[1] - 0.34 * legScale, 0.06], polePos: armPoleL },
          arm_ik_R: { targetPos: [handR[0] * 0.52, handR[1] - 0.34 * legScale, 0.06], polePos: armPoleR },
          leg_ik_L: { targetPos: [...footL] as Vec3, polePos: legPoleL },
          leg_ik_R: { targetPos: [...footR] as Vec3, polePos: legPoleR },
        },
      },
    ],
  };

  const stride = 0.28 * legScale;
  const lift = 0.14 * legScale;
  const walk: SkeletalAnimationClip = {
    id: 'clip-walk',
    name: 'Walk',
    duration: 1.2,
    loop: true,
    interpolation: 'smooth',
    keyframes: [
      {
        id: 'walk-0',
        time: 0,
        bones: {
          hips: { position: [0, -0.02 * legScale, 0], rotation: [0, -0.1, 0.03] },
          chest: { rotation: [0.05, 0.12, 0] },
          head: { rotation: [-0.04, -0.06, 0] },
        },
        ik: {
          leg_ik_L: { targetPos: [footL[0], footL[1], footL[2] + stride], polePos: legPoleL },
          leg_ik_R: { targetPos: [footR[0], footR[1], footR[2] - stride], polePos: legPoleR },
          arm_ik_L: { targetPos: [handL[0] * 0.56, handL[1] - 0.32 * legScale, -stride * 0.8], polePos: armPoleL },
          arm_ik_R: { targetPos: [handR[0] * 0.56, handR[1] - 0.26 * legScale, stride * 0.9], polePos: armPoleR },
        },
      },
      {
        id: 'walk-1',
        time: 0.3,
        bones: {
          hips: { position: [0, 0.03 * legScale, 0], rotation: [0, 0, -0.02] },
          chest: { rotation: [0.04, 0, 0] },
          head: { rotation: [-0.03, 0, 0] },
        },
        ik: {
          leg_ik_L: { targetPos: [footL[0], footL[1], footL[2]], polePos: legPoleL },
          leg_ik_R: { targetPos: [footR[0], footR[1] + lift, footR[2] + 0.04 * legScale], polePos: legPoleR },
          arm_ik_L: { targetPos: [handL[0] * 0.54, handL[1] - 0.35 * legScale, 0], polePos: armPoleL },
          arm_ik_R: { targetPos: [handR[0] * 0.54, handR[1] - 0.35 * legScale, 0], polePos: armPoleR },
        },
      },
      {
        id: 'walk-2',
        time: 0.6,
        bones: {
          hips: { position: [0, -0.02 * legScale, 0], rotation: [0, 0.1, -0.03] },
          chest: { rotation: [0.05, -0.12, 0] },
          head: { rotation: [-0.04, 0.06, 0] },
        },
        ik: {
          leg_ik_L: { targetPos: [footL[0], footL[1], footL[2] - stride], polePos: legPoleL },
          leg_ik_R: { targetPos: [footR[0], footR[1], footR[2] + stride], polePos: legPoleR },
          arm_ik_L: { targetPos: [handL[0] * 0.56, handL[1] - 0.26 * legScale, stride * 0.9], polePos: armPoleL },
          arm_ik_R: { targetPos: [handR[0] * 0.56, handR[1] - 0.32 * legScale, -stride * 0.8], polePos: armPoleR },
        },
      },
      {
        id: 'walk-3',
        time: 0.9,
        bones: {
          hips: { position: [0, 0.03 * legScale, 0], rotation: [0, 0, 0.02] },
          chest: { rotation: [0.04, 0, 0] },
          head: { rotation: [-0.03, 0, 0] },
        },
        ik: {
          leg_ik_L: { targetPos: [footL[0], footL[1] + lift, footL[2] + 0.04 * legScale], polePos: legPoleL },
          leg_ik_R: { targetPos: [footR[0], footR[1], footR[2]], polePos: legPoleR },
          arm_ik_L: { targetPos: [handL[0] * 0.54, handL[1] - 0.35 * legScale, 0], polePos: armPoleL },
          arm_ik_R: { targetPos: [handR[0] * 0.54, handR[1] - 0.35 * legScale, 0], polePos: armPoleR },
        },
      },
      {
        id: 'walk-4',
        time: 1.2,
        bones: {
          hips: { position: [0, -0.02 * legScale, 0], rotation: [0, -0.1, 0.03] },
          chest: { rotation: [0.05, 0.12, 0] },
          head: { rotation: [-0.04, -0.06, 0] },
        },
        ik: {
          leg_ik_L: { targetPos: [footL[0], footL[1], footL[2] + stride], polePos: legPoleL },
          leg_ik_R: { targetPos: [footR[0], footR[1], footR[2] - stride], polePos: legPoleR },
          arm_ik_L: { targetPos: [handL[0] * 0.56, handL[1] - 0.32 * legScale, -stride * 0.8], polePos: armPoleL },
          arm_ik_R: { targetPos: [handR[0] * 0.56, handR[1] - 0.26 * legScale, stride * 0.9], polePos: armPoleR },
        },
      },
    ],
  };

  const wave: SkeletalAnimationClip = {
    id: 'clip-wave',
    name: 'Wave',
    duration: 1.6,
    loop: true,
    interpolation: 'smooth',
    keyframes: [
      {
        id: 'wave-0',
        time: 0,
        bones: {
          hips: { position: [0, 0, 0], rotation: [0, 0, 0] },
          chest: { rotation: [0, -0.08, -0.06] },
          head: { rotation: [-0.05, 0.1, -0.06] },
        },
        ik: {
          arm_ik_R: { targetPos: [handR[0] * 0.86, handR[1] + 0.36 * legScale, 0.18 * legScale], polePos: [armPoleR[0], armPoleR[1] - 0.25 * legScale, armPoleR[2]] },
          arm_ik_L: { targetPos: [handL[0] * 0.52, handL[1] - 0.34 * legScale, 0.06], polePos: armPoleL },
          leg_ik_L: { targetPos: [...footL] as Vec3, polePos: legPoleL },
          leg_ik_R: { targetPos: [...footR] as Vec3, polePos: legPoleR },
        },
      },
      {
        id: 'wave-1',
        time: 0.4,
        bones: {
          hips: { position: [0, -0.015 * legScale, 0], rotation: [0, 0.04, 0] },
          chest: { rotation: [0, -0.1, -0.08] },
          head: { rotation: [-0.05, 0.12, -0.08] },
        },
        ik: {
          arm_ik_R: { targetPos: [handR[0] * 0.52, handR[1] + 0.44 * legScale, 0.2 * legScale], polePos: [armPoleR[0], armPoleR[1] - 0.25 * legScale, armPoleR[2]] },
          arm_ik_L: { targetPos: [handL[0] * 0.52, handL[1] - 0.34 * legScale, 0.06], polePos: armPoleL },
          leg_ik_L: { targetPos: [...footL] as Vec3, polePos: legPoleL },
          leg_ik_R: { targetPos: [...footR] as Vec3, polePos: legPoleR },
        },
      },
      {
        id: 'wave-2',
        time: 0.8,
        bones: {
          hips: { position: [0, 0, 0], rotation: [0, 0, 0] },
          chest: { rotation: [0, -0.08, -0.06] },
          head: { rotation: [-0.05, 0.1, -0.06] },
        },
        ik: {
          arm_ik_R: { targetPos: [handR[0] * 0.86, handR[1] + 0.36 * legScale, 0.18 * legScale], polePos: [armPoleR[0], armPoleR[1] - 0.25 * legScale, armPoleR[2]] },
          arm_ik_L: { targetPos: [handL[0] * 0.52, handL[1] - 0.34 * legScale, 0.06], polePos: armPoleL },
          leg_ik_L: { targetPos: [...footL] as Vec3, polePos: legPoleL },
          leg_ik_R: { targetPos: [...footR] as Vec3, polePos: legPoleR },
        },
      },
      {
        id: 'wave-3',
        time: 1.2,
        bones: {
          hips: { position: [0, -0.015 * legScale, 0], rotation: [0, 0.04, 0] },
          chest: { rotation: [0, -0.1, -0.08] },
          head: { rotation: [-0.05, 0.12, -0.08] },
        },
        ik: {
          arm_ik_R: { targetPos: [handR[0] * 0.52, handR[1] + 0.44 * legScale, 0.2 * legScale], polePos: [armPoleR[0], armPoleR[1] - 0.25 * legScale, armPoleR[2]] },
          arm_ik_L: { targetPos: [handL[0] * 0.52, handL[1] - 0.34 * legScale, 0.06], polePos: armPoleL },
          leg_ik_L: { targetPos: [...footL] as Vec3, polePos: legPoleL },
          leg_ik_R: { targetPos: [...footR] as Vec3, polePos: legPoleR },
        },
      },
      {
        id: 'wave-4',
        time: 1.6,
        bones: {
          hips: { position: [0, 0, 0], rotation: [0, 0, 0] },
          chest: { rotation: [0, -0.08, -0.06] },
          head: { rotation: [-0.05, 0.1, -0.06] },
        },
        ik: {
          arm_ik_R: { targetPos: [handR[0] * 0.86, handR[1] + 0.36 * legScale, 0.18 * legScale], polePos: [armPoleR[0], armPoleR[1] - 0.25 * legScale, armPoleR[2]] },
          arm_ik_L: { targetPos: [handL[0] * 0.52, handL[1] - 0.34 * legScale, 0.06], polePos: armPoleL },
          leg_ik_L: { targetPos: [...footL] as Vec3, polePos: legPoleL },
          leg_ik_R: { targetPos: [...footR] as Vec3, polePos: legPoleR },
        },
      },
    ],
  };

  return [idle, walk, wave];
}

export function createHumanoidArmature(
  id = `rig-${Date.now()}`,
  name = 'Humanoid Rig'
): ArmatureData {
  const mkBone = (
    bid: string,
    bname: string,
    parentId: string | null,
    head: Vec3,
    tail: Vec3,
    side: 'center' | 'left' | 'right' = 'center'
  ): BoneData => ({
    id: bid,
    name: bname,
    parentId,
    head,
    tail,
    side,
    poseRotation: [0, 0, 0],
    posePosition: [0, 0, 0],
    poseScale: [1, 1, 1],
  });

  const bones: BoneData[] = [
    // Spine chain
    mkBone('hips', 'Hips', null, [0, 0.94, 0], [0, 1.08, 0], 'center'),
    mkBone('spine', 'Spine', 'hips', [0, 1.08, 0], [0, 1.24, 0], 'center'),
    mkBone('chest', 'Chest', 'spine', [0, 1.24, 0], [0, 1.44, 0], 'center'),
    mkBone('neck', 'Neck', 'chest', [0, 1.44, 0], [0, 1.54, 0], 'center'),
    mkBone('head', 'Head', 'neck', [0, 1.54, 0], [0, 1.78, 0], 'center'),

    // Left Arm (T-Pose along +X)
    mkBone('shoulder.L', 'Shoulder.L', 'chest', [0.06, 1.4, 0], [0.2, 1.4, 0], 'left'),
    mkBone('upperArm.L', 'UpperArm.L', 'shoulder.L', [0.2, 1.4, 0], [0.48, 1.4, 0], 'left'),
    mkBone('forearm.L', 'Forearm.L', 'upperArm.L', [0.48, 1.4, 0], [0.74, 1.4, 0], 'left'),
    mkBone('hand.L', 'Hand.L', 'forearm.L', [0.74, 1.4, 0], [0.88, 1.4, 0], 'left'),

    // Right Arm (T-Pose along -X)
    mkBone('shoulder.R', 'Shoulder.R', 'chest', [-0.06, 1.4, 0], [-0.2, 1.4, 0], 'right'),
    mkBone('upperArm.R', 'UpperArm.R', 'shoulder.R', [-0.2, 1.4, 0], [-0.48, 1.4, 0], 'right'),
    mkBone('forearm.R', 'Forearm.R', 'upperArm.R', [-0.48, 1.4, 0], [-0.74, 1.4, 0], 'right'),
    mkBone('hand.R', 'Hand.R', 'forearm.R', [-0.74, 1.4, 0], [-0.88, 1.4, 0], 'right'),

    // Left Leg
    mkBone('thigh.L', 'Thigh.L', 'hips', [0.11, 0.94, 0], [0.11, 0.5, 0], 'left'),
    mkBone('shin.L', 'Shin.L', 'thigh.L', [0.11, 0.5, 0], [0.11, 0.08, 0], 'left'),
    mkBone('foot.L', 'Foot.L', 'shin.L', [0.11, 0.08, 0], [0.11, 0.03, 0.14], 'left'),
    mkBone('toe.L', 'Toe.L', 'foot.L', [0.11, 0.03, 0.14], [0.11, 0.02, 0.24], 'left'),

    // Right Leg
    mkBone('thigh.R', 'Thigh.R', 'hips', [-0.11, 0.94, 0], [-0.11, 0.5, 0], 'right'),
    mkBone('shin.R', 'Shin.R', 'thigh.R', [-0.11, 0.5, 0], [-0.11, 0.08, 0], 'right'),
    mkBone('foot.R', 'Foot.R', 'shin.R', [-0.11, 0.08, 0], [-0.11, 0.03, 0.14], 'right'),
    mkBone('toe.R', 'Toe.R', 'foot.R', [-0.11, 0.03, 0.14], [-0.11, 0.02, 0.24], 'right'),
  ];

  const ikChains: IKChain[] = [
    {
      id: 'arm_ik_L',
      name: 'Arm IK (L)',
      enabled: true,
      effectorBoneId: 'forearm.L',
      childBoneId: 'hand.L',
      chainLength: 2,
      targetPos: [0.74, 1.4, 0],
      polePos: [0.48, 1.4, -0.45],
      weight: 1,
      iterations: 10,
    },
    {
      id: 'arm_ik_R',
      name: 'Arm IK (R)',
      enabled: true,
      effectorBoneId: 'forearm.R',
      childBoneId: 'hand.R',
      chainLength: 2,
      targetPos: [-0.74, 1.4, 0],
      polePos: [-0.48, 1.4, -0.45],
      weight: 1,
      iterations: 10,
    },
    {
      id: 'leg_ik_L',
      name: 'Leg IK (L)',
      enabled: true,
      effectorBoneId: 'shin.L',
      childBoneId: 'foot.L',
      chainLength: 2,
      targetPos: [0.11, 0.08, 0],
      polePos: [0.11, 0.5, 0.55],
      weight: 1,
      iterations: 10,
    },
    {
      id: 'leg_ik_R',
      name: 'Leg IK (R)',
      enabled: true,
      effectorBoneId: 'shin.R',
      childBoneId: 'foot.R',
      chainLength: 2,
      targetPos: [-0.11, 0.08, 0],
      polePos: [-0.11, 0.5, 0.55],
      weight: 1,
      iterations: 10,
    },
  ];

  const arm: ArmatureData = {
    id,
    name,
    visible: true,
    xRay: true,
    poseMode: true,
    showWeights: false,
    bones,
    ikChains,
    animations: [],
    activeAnimationId: 'clip-idle',
  };
  arm.animations = createHumanoidPresetAnimations(arm);
  return arm;
}

function easeSmooth(t: number): number {
  return t * t * (3 - 2 * t);
}

function lerpVec3(a: Vec3, b: Vec3, t: number): Vec3 {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
}

function slerpEulerVec3(a: Vec3, b: Vec3, t: number): Vec3 {
  const qa = new THREE.Quaternion().setFromEuler(new THREE.Euler(a[0], a[1], a[2], 'XYZ'));
  const qb = new THREE.Quaternion().setFromEuler(new THREE.Euler(b[0], b[1], b[2], 'XYZ'));
  qa.slerp(qb, t);
  const e = new THREE.Euler().setFromQuaternion(qa, 'XYZ');
  return [e.x, e.y, e.z];
}

export function sampleArmatureAnimation(
  armature: ArmatureData,
  clip: SkeletalAnimationClip | undefined,
  timeSec: number
): ArmatureData {
  if (!clip || clip.keyframes.length === 0) return armature;
  const kfs = [...clip.keyframes].sort((a, b) => a.time - b.time);
  const duration = Math.max(0.05, clip.duration);
  const tRaw = clip.loop
    ? ((timeSec % duration) + duration) % duration
    : Math.max(0, Math.min(duration, timeSec));

  let k0 = kfs[0];
  let k1 = kfs[kfs.length - 1];
  if (tRaw <= kfs[0].time) {
    k0 = k1 = kfs[0];
  } else if (tRaw >= kfs[kfs.length - 1].time) {
    k0 = k1 = kfs[kfs.length - 1];
  } else {
    for (let i = 0; i < kfs.length - 1; i++) {
      if (tRaw >= kfs[i].time && tRaw <= kfs[i + 1].time) {
        k0 = kfs[i];
        k1 = kfs[i + 1];
        break;
      }
    }
  }

  const span = Math.max(1e-6, k1.time - k0.time);
  const alphaRaw = k0 === k1 ? 0 : Math.max(0, Math.min(1, (tRaw - k0.time) / span));
  const alpha = clip.interpolation === 'smooth' ? easeSmooth(alphaRaw) : alphaRaw;

  const next = cloneArmatureData(armature);
  for (const b of next.bones) {
    const v0 = k0.bones[b.id];
    const v1 = k1.bones[b.id];
    if (v0?.rotation || v1?.rotation) {
      b.poseRotation = slerpEulerVec3(
        v0?.rotation ?? [0, 0, 0],
        v1?.rotation ?? v0?.rotation ?? [0, 0, 0],
        alpha
      );
    }
    if (v0?.position || v1?.position) {
      b.posePosition = lerpVec3(
        v0?.position ?? [0, 0, 0],
        v1?.position ?? v0?.position ?? [0, 0, 0],
        alpha
      );
    }
  }

  for (const ik of next.ikChains) {
    const v0 = k0.ik?.[ik.id];
    const v1 = k1.ik?.[ik.id];
    if (v0?.targetPos || v1?.targetPos) {
      ik.targetPos = lerpVec3(
        v0?.targetPos ?? ik.targetPos,
        v1?.targetPos ?? v0?.targetPos ?? ik.targetPos,
        alpha
      );
    }
    if (v0?.polePos || v1?.polePos) {
      const p0 = v0?.polePos ?? ik.polePos;
      const p1 = v1?.polePos ?? p0;
      ik.polePos = p0 && p1 ? lerpVec3(p0, p1, alpha) : p0 ?? p1 ?? null;
    }
  }

  return next;
}

export function captureArmatureKeyframe(
  armature: ArmatureData,
  timeSec: number
): SkeletalKeyframe {
  const bones: SkeletalKeyframe['bones'] = {};
  for (const b of armature.bones) {
    bones[b.id] = {
      rotation: [...b.poseRotation] as Vec3,
      position: [...b.posePosition] as Vec3,
    };
  }
  const ik: NonNullable<SkeletalKeyframe['ik']> = {};
  for (const c of armature.ikChains) {
    ik[c.id] = {
      targetPos: [...c.targetPos] as Vec3,
      polePos: c.polePos ? ([...c.polePos] as Vec3) : null,
    };
  }
  return {
    id: `kf-${Date.now()}-${Math.round(timeSec * 100)}`,
    time: Number(timeSec.toFixed(2)),
    bones,
    ik,
  };
}

/**
 * Generates a clean stylized multi-part low-poly humanoid mannequin mesh in T-pose
 * aligned exactly with `createHumanoidArmature()` for instant 1-tap rig testing.
 */
export function createHumanoidMannequinMesh(): MeshData {
  const vertices: MeshVertex[] = [];
  const faces: MeshFace[] = [];
  let nextVertId = 0;
  let nextFaceId = 0;

  const addBox = (
    cx: number,
    cy: number,
    cz: number,
    sx: number,
    sy: number,
    sz: number,
    segsY = 1,
    segsX = 1
  ) => {
    const hx = sx * 0.5;
    const hy = sy * 0.5;
    const hz = sz * 0.5;

    const addSegmentedBox = (subX: number, subY: number) => {
      const ring: number[][] = [];
      for (let iy = 0; iy <= subY; iy++) {
        const ty = iy / subY;
        const y = cy - hy + ty * sy;
        // Subtle anatomical taper on torso & limbs
        const row: number[] = [];
        const addV = (x: number, z: number) => {
          const id = nextVertId++;
          vertices.push({ id, pos: [x, y, z] });
          return id;
        };
        if (subX <= 1) {
          row.push(
            addV(cx - hx, cz + hz),
            addV(cx + hx, cz + hz),
            addV(cx + hx, cz - hz),
            addV(cx - hx, cz - hz)
          );
        } else {
          for (let ix = 0; ix < subX; ix++) row.push(addV(cx - hx + (ix / subX) * sx, cz + hz));
          row.push(addV(cx + hx, cz + hz));
          row.push(addV(cx + hx, cz - hz));
          for (let ix = subX; ix > 0; ix--) row.push(addV(cx - hx + (ix / subX) * sx, cz - hz));
          row.push(addV(cx - hx, cz - hz));
        }
        ring.push(row);
      }
      const cols = ring[0].length;
      for (let iy = 0; iy < subY; iy++) {
        for (let ic = 0; ic < cols; ic++) {
          const nc = (ic + 1) % cols;
          const a = ring[iy][ic];
          const b = ring[iy][nc];
          const c = ring[iy + 1][nc];
          const d = ring[iy + 1][ic];
          faces.push({ id: nextFaceId++, vertIds: [a, b, c, d] });
        }
      }
      // Bottom & top caps for 4-vert rings
      if (cols === 4) {
        const bRow = ring[0];
        const tRow = ring[subY];
        faces.push({ id: nextFaceId++, vertIds: [bRow[3], bRow[2], bRow[1], bRow[0]] });
        faces.push({ id: nextFaceId++, vertIds: [tRow[0], tRow[1], tRow[2], tRow[3]] });
      }
    };

    addSegmentedBox(segsX, segsY);
  };

  // Pelvis / Hips & Torso
  addBox(0, 0.96, 0, 0.28, 0.18, 0.17, 2, 1);
  addBox(0, 1.15, 0, 0.25, 0.2, 0.15, 2, 1);
  addBox(0, 1.35, 0, 0.34, 0.22, 0.18, 2, 1);

  // Neck & Head
  addBox(0, 1.49, 0, 0.1, 0.1, 0.1, 1, 1);
  addBox(0, 1.66, 0.01, 0.19, 0.24, 0.21, 2, 1);

  // Left & Right Arms (segmented along X using stacked boxes for clean elbow bends)
  const addArm = (sign: 1 | -1) => {
    addBox(sign * 0.26, 1.4, 0, 0.14, 0.11, 0.11, 1, 1);
    addBox(sign * 0.4, 1.4, 0, 0.14, 0.1, 0.1, 1, 1);
    addBox(sign * 0.54, 1.4, 0, 0.14, 0.09, 0.09, 1, 1);
    addBox(sign * 0.67, 1.4, 0, 0.13, 0.085, 0.085, 1, 1);
    addBox(sign * 0.81, 1.4, 0, 0.13, 0.06, 0.1, 1, 1);
  };
  addArm(1);
  addArm(-1);

  // Left & Right Legs (segmented vertically for smooth knee & ankle bends)
  const addLeg = (sign: 1 | -1) => {
    addBox(sign * 0.11, 0.72, 0, 0.135, 0.44, 0.14, 4, 1);
    addBox(sign * 0.11, 0.29, 0, 0.115, 0.42, 0.12, 4, 1);
    addBox(sign * 0.11, 0.055, 0.08, 0.11, 0.085, 0.24, 1, 1);
    addBox(sign * 0.11, 0.03, 0.22, 0.1, 0.05, 0.08, 1, 1);
  };
  addLeg(1);
  addLeg(-1);

  return { vertices, faces, nextVertId, nextFaceId };
}

/**
 * Helper to return RGB heat color [r,g,b] in 0..1 for a bone weight value in 0..1
 */
export function weightToHeatColor(weight: number): [number, number, number] {
  const w = Math.max(0, Math.min(1, weight));
  if (w < 0.25) {
    const t = w / 0.25;
    return [0.1, 0.2 + 0.6 * t, 0.9];
  }
  if (w < 0.5) {
    const t = (w - 0.25) / 0.25;
    return [0.1 + 0.2 * t, 0.8 + 0.15 * t, 0.9 - 0.7 * t];
  }
  if (w < 0.75) {
    const t = (w - 0.5) / 0.25;
    return [0.3 + 0.7 * t, 0.95 - 0.1 * t, 0.2 - 0.15 * t];
  }
  const t = (w - 0.75) / 0.25;
  return [1.0, 0.85 - 0.7 * t, 0.05];
}
