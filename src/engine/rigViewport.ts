import * as THREE from 'three';
import { EvaluatedArmature, evaluateArmaturePose } from './rigging';
import { ArmatureData, RigSelection } from './types';

export interface RigPickableEntry {
  object: THREE.Object3D;
  selection: NonNullable<RigSelection>;
}

/**
 * Creates a classic Blender-style octahedral bone geometry running along +Y from 0 to 1.
 */
function createOctahedralBoneGeometry(): THREE.BufferGeometry {
  const geo = new THREE.BufferGeometry();
  const w = 0.085;
  const mid = 0.2;
  const verts = new Float32Array([
    // Head pyramid (0,0,0) -> ring at y=mid
    0, 0, 0,   w, mid, w,   -w, mid, w,
    0, 0, 0,   w, mid, -w,   w, mid, w,
    0, 0, 0,  -w, mid, -w,   w, mid, -w,
    0, 0, 0,  -w, mid, w,   -w, mid, -w,
    // Tail pyramid ring at y=mid -> (0,1,0)
    0, 1, 0,  -w, mid, w,    w, mid, w,
    0, 1, 0,   w, mid, w,    w, mid, -w,
    0, 1, 0,   w, mid, -w,  -w, mid, -w,
    0, 1, 0,  -w, mid, -w,  -w, mid, w,
  ]);
  geo.setAttribute('position', new THREE.BufferAttribute(verts, 3));
  geo.computeVertexNormals();
  return geo;
}

export function disposeThreeGroup(group: THREE.Group): void {
  while (group.children.length > 0) {
    const child = group.children[0];
    group.remove(child);
    child.traverse((node) => {
      const m = node as THREE.Mesh;
      if (m.geometry) m.geometry.dispose();
      const mat = m.material;
      if (Array.isArray(mat)) mat.forEach((mm) => mm.dispose());
      else if (mat) mat.dispose();
    });
  }
}

const _upY = new THREE.Vector3(0, 1, 0);
const _dir = new THREE.Vector3();
const _quat = new THREE.Quaternion();

/**
 * Rebuilds the 3D bone visualization, joints, IK targets, and pole handles for all visible armatures.
 */
export function syncRigGroupVisuals(
  rigGroup: THREE.Group,
  armatures: ArmatureData[],
  activeArmatureId: string | null,
  rigSelection: RigSelection,
  rigMode: boolean,
  evaluatedCache?: Map<string, EvaluatedArmature>,
  options?: { useRestPose?: boolean; highlightExtrudeTail?: boolean; selectedGroupId?: string | null; wholeGroupOutline?: boolean }
): { pickables: RigPickableEntry[]; evaluatedById: Map<string, EvaluatedArmature> } {
  disposeThreeGroup(rigGroup);
  const pickables: RigPickableEntry[] = [];
  const evaluatedById = new Map<string, EvaluatedArmature>();
  const useRestPose = Boolean(options?.useRestPose);
  const highlightExtrudeTail = Boolean(options?.highlightExtrudeTail);
  const selectedGroupId = options?.selectedGroupId ?? null;
  const wholeGroupOutline = Boolean(options?.wholeGroupOutline);

  for (const arm of armatures) {
    if (!arm.visible || arm.bones.length === 0) continue;
    const isActiveArm = arm.id === activeArmatureId;
    const isArmSelectedWhole =
      rigSelection?.kind === 'armature' && rigSelection.armatureId === arm.id;
    const isArmInSelectedGroup = Boolean(selectedGroupId && arm.groupId === selectedGroupId);
    const evalArm = evaluatedCache?.get(arm.id) ?? evaluateArmaturePose(arm);
    evaluatedById.set(arm.id, evalArm);

    const depthTest = !arm.xRay;
    const renderOrderBase = arm.xRay ? 20 : 8;

    const ikDrivenSet = new Set<string>();
    if (!useRestPose) {
      for (const dbg of evalArm.ikDebug) {
        dbg.solvedChainIds.forEach((id) => ikDrivenSet.add(id));
      }
    }

    const baseBoneGeo = createOctahedralBoneGeometry();
    const sharedJointGeo = new THREE.SphereGeometry(0.022, 10, 8);
    const sharedTailGeo = new THREE.SphereGeometry(0.032, 12, 10);
    const sharedTargetGeo = new THREE.OctahedronGeometry(0.055, 0);
    const sharedPoleGeo = new THREE.OctahedronGeometry(0.038, 0);

    const armGroup = new THREE.Group();
    armGroup.userData.armatureId = arm.id;

    for (const eb of evalArm.orderedBones) {
      const isBoneSelected =
        rigSelection?.kind === 'bone' &&
        rigSelection.armatureId === arm.id &&
        rigSelection.boneId === eb.bone.id;
      const isSelected = isBoneSelected || isArmSelectedWhole;
      const isGroupHighlighted = isArmInSelectedGroup && !isSelected && (wholeGroupOutline || !isActiveArm);
      const isIkDriven = ikDrivenSet.has(eb.bone.id);

      const boneColor = isArmInSelectedGroup && wholeGroupOutline && !isBoneSelected
        ? 0x22c55e
        : isSelected
        ? 0xf59e0b
        : isGroupHighlighted
        ? 0x22c55e
        : isIkDriven
        ? 0x34d399
        : isActiveArm
        ? 0x60a5fa
        : 0x64748b;

      const opacity = isSelected || (isArmInSelectedGroup && wholeGroupOutline) ? 0.95 : rigMode ? 0.78 : 0.45;
      _dir.subVectors(eb.tail, eb.head);
      const len = Math.max(0.02, _dir.length());
      _dir.multiplyScalar(1 / len);

      const boneMat = new THREE.MeshStandardMaterial({
        color: boneColor,
        roughness: 0.35,
        metalness: 0.15,
        emissive: isArmInSelectedGroup && wholeGroupOutline && !isBoneSelected
          ? 0x14532d
          : isSelected
          ? 0x7c4300
          : isIkDriven || isGroupHighlighted
          ? 0x064e3b
          : 0x0c2747,
        emissiveIntensity: isSelected || (isArmInSelectedGroup && wholeGroupOutline) ? 0.65 : 0.35,
        transparent: true,
        opacity,
        depthTest,
        depthWrite: depthTest,
      });

      const boneMesh = new THREE.Mesh(baseBoneGeo.clone(), boneMat);
      boneMesh.position.copy(eb.head);
      if (_upY.dot(_dir) < -0.9999) {
        _quat.setFromAxisAngle(new THREE.Vector3(1, 0, 0), Math.PI);
      } else {
        _quat.setFromUnitVectors(_upY, _dir);
      }
      boneMesh.quaternion.copy(_quat);
      const thickness = Math.max(0.18, Math.min(0.45, len));
      boneMesh.scale.set(thickness, len, thickness);
      boneMesh.renderOrder = renderOrderBase;
      armGroup.add(boneMesh);

      // Clean wireframe outline on selected / active bones for Blender-like crispness
      const edgeGeo = new THREE.EdgesGeometry(boneMesh.geometry);
      const edgeColor = isArmInSelectedGroup && (wholeGroupOutline || isGroupHighlighted) && !isBoneSelected
        ? 0x4ade80
        : isSelected
        ? 0xfef3c7
        : 0xe2e8f0;
      const edgeLine = new THREE.LineSegments(
        edgeGeo,
        new THREE.LineBasicMaterial({
          color: edgeColor,
          transparent: true,
          opacity: isSelected || isArmInSelectedGroup ? 1.0 : 0.5,
          depthTest,
        })
      );
      edgeLine.position.copy(boneMesh.position);
      edgeLine.quaternion.copy(boneMesh.quaternion);
      edgeLine.scale.copy(boneMesh.scale);
      edgeLine.renderOrder = renderOrderBase + 1;
      armGroup.add(edgeLine);

      // Joint dot at head
      const jointMesh = new THREE.Mesh(
        sharedJointGeo.clone(),
        new THREE.MeshBasicMaterial({
          color: isArmInSelectedGroup && wholeGroupOutline && !isBoneSelected
            ? 0x86efac
            : isSelected
            ? 0xfde68a
            : 0xf1f5f9,
          depthTest,
          transparent: true,
          opacity: rigMode ? 0.95 : 0.6,
        })
      );
      jointMesh.position.copy(eb.head);
      jointMesh.renderOrder = renderOrderBase + 2;
      armGroup.add(jointMesh);

      // Tail joint indicator when editing / extruding a selected bone
      if (isSelected && (useRestPose || highlightExtrudeTail)) {
        const tailMesh = new THREE.Mesh(
          sharedTailGeo.clone(),
          new THREE.MeshBasicMaterial({
            color: highlightExtrudeTail ? 0x22d3ee : 0xfbbf24,
            depthTest: false,
            transparent: true,
            opacity: 0.95,
          })
        );
        tailMesh.position.copy(eb.tail);
        tailMesh.renderOrder = renderOrderBase + 3;
        armGroup.add(tailMesh);
      }

      // Register pickable bone mesh
      pickables.push({
        object: boneMesh,
        selection: { kind: 'bone', armatureId: arm.id, boneId: eb.bone.id },
      });
      pickables.push({
        object: jointMesh,
        selection: { kind: 'bone', armatureId: arm.id, boneId: eb.bone.id },
      });
    }

    // Keep Armature object strictly bones-only: skip internal handles when IK target/pole is a real Empty object.
    for (const ik of arm.ikChains) {
      const hasTargetEmpty = Boolean(ik.targetObjectId);
      const hasPoleEmpty = Boolean(ik.poleObjectId);
      if (!hasTargetEmpty) {
        const targetSelected =
          rigSelection?.kind === 'ikTarget' &&
          rigSelection.armatureId === arm.id &&
          rigSelection.ikId === ik.id;
        const tColor = targetSelected ? 0xf59e0b : ik.enabled ? 0x22d3ee : 0x64748b;
        const targetMesh = new THREE.Mesh(
          sharedTargetGeo.clone(),
          new THREE.MeshBasicMaterial({
            color: tColor,
            depthTest: false,
            transparent: true,
            opacity: ik.enabled ? 0.92 : 0.45,
          })
        );
        targetMesh.position.set(ik.targetPos[0], ik.targetPos[1], ik.targetPos[2]);
        targetMesh.scale.setScalar(targetSelected ? 1.25 : 1.0);
        targetMesh.renderOrder = renderOrderBase + 5;
        armGroup.add(targetMesh);

        const tWire = new THREE.LineSegments(
          new THREE.EdgesGeometry(targetMesh.geometry),
          new THREE.LineBasicMaterial({
            color: targetSelected ? 0xffffff : 0x083344,
            depthTest: false,
          })
        );
        tWire.position.copy(targetMesh.position);
        tWire.scale.copy(targetMesh.scale);
        tWire.renderOrder = renderOrderBase + 6;
        armGroup.add(tWire);

        pickables.push({
          object: targetMesh,
          selection: { kind: 'ikTarget', armatureId: arm.id, ikId: ik.id },
        });
      }

      if (ik.polePos && ik.enabled && !hasPoleEmpty) {
        const poleSelected =
          rigSelection?.kind === 'ikPole' &&
          rigSelection.armatureId === arm.id &&
          rigSelection.ikId === ik.id;
        const pColor = poleSelected ? 0xf59e0b : 0xf472b6;
        const poleMesh = new THREE.Mesh(
          sharedPoleGeo.clone(),
          new THREE.MeshBasicMaterial({
            color: pColor,
            depthTest: false,
            transparent: true,
            opacity: 0.9,
          })
        );
        poleMesh.position.set(ik.polePos[0], ik.polePos[1], ik.polePos[2]);
        poleMesh.scale.setScalar(poleSelected ? 1.25 : 1.0);
        poleMesh.renderOrder = renderOrderBase + 5;
        armGroup.add(poleMesh);

        pickables.push({
          object: poleMesh,
          selection: { kind: 'ikPole', armatureId: arm.id, ikId: ik.id },
        });
      }
    }

    baseBoneGeo.dispose();
    sharedJointGeo.dispose();
    sharedTailGeo.dispose();
    sharedTargetGeo.dispose();
    sharedPoleGeo.dispose();
    rigGroup.add(armGroup);
  }

  return { pickables, evaluatedById };
}
