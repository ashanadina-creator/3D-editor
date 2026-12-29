import { cloneMeshData } from './primitives';
import { add3, cross3, dot3, norm3, scale3, sub3 } from './math';
import { computeFaceNormal, getVertMap } from './meshOps';
import {
  CurveBoundsConfig,
  applyCurveBoundsToMeshVertices,
  buildCurveBoundPointsCache,
  computeWorldPointsBounds,
  getDominantAxis,
} from './curveBounds';
import { ActivePieSession, MeshData, MeshFace, PieToolSettings, SceneObject, Vec3 } from './types';

export interface PieCurveBoundsOptions {
  config?: CurveBoundsConfig;
  objects?: SceneObject[];
  localToWorld?: (pos: Vec3) => Vec3;
  worldToLocal?: (pos: Vec3) => Vec3;
}

function rotatePointAroundAxis(point: Vec3, pivot: Vec3, unitAxis: Vec3, angleRad: number): Vec3 {
  const vx = point[0] - pivot[0];
  const vy = point[1] - pivot[1];
  const vz = point[2] - pivot[2];
  const c = Math.cos(angleRad);
  const s = Math.sin(angleRad);
  const k = unitAxis;
  const dot = k[0] * vx + k[1] * vy + k[2] * vz;
  const cx = k[1] * vz - k[2] * vy;
  const cy = k[2] * vx - k[0] * vz;
  const cz = k[0] * vy - k[1] * vx;
  const oneMinusC = 1 - c;
  return [
    pivot[0] + vx * c + cx * s + k[0] * dot * oneMinusC,
    pivot[1] + vy * c + cy * s + k[1] * dot * oneMinusC,
    pivot[2] + vz * c + cz * s + k[2] * dot * oneMinusC,
  ];
}

function orientFaceOutward(
  vertIds: number[],
  vertMap: Map<number, { pos: Vec3 }>,
  expectedDir: Vec3
): number[] {
  if (vertIds.length < 3) return vertIds;
  const p0 = vertMap.get(vertIds[0])?.pos;
  const p1 = vertMap.get(vertIds[1])?.pos;
  const p2 = vertMap.get(vertIds[2])?.pos;
  if (!p0 || !p1 || !p2) return vertIds;
  const e1 = sub3(p1, p0);
  const e2 = sub3(p2, p0);
  const n = cross3(e1, e2);
  if (dot3(n, expectedDir) < 0) {
    return [...vertIds].reverse();
  }
  return vertIds;
}

export interface PieHingeGeometry {
  hingeA: Vec3;
  hingeB: Vec3;
  pivot: Vec3;
  axis: Vec3;
  faceNormal: Vec3;
  hingeEdgeCount: number;
  hingeIndex: number;
}

export interface PieFaceFrame {
  center: Vec3;
  normal: Vec3;
  tangent: Vec3;
  bitangent: Vec3;
}

export function computePieFaceFrame(mesh: MeshData, faceId: number): PieFaceFrame | null {
  const face = mesh.faces.find((f) => f.id === faceId);
  if (!face || face.vertIds.length < 3) return null;
  const vertMap = getVertMap(mesh);
  const n = face.vertIds.length;
  let cx = 0;
  let cy = 0;
  let cz = 0;
  let count = 0;
  for (const vid of face.vertIds) {
    const v = vertMap.get(vid);
    if (!v) continue;
    cx += v.pos[0];
    cy += v.pos[1];
    cz += v.pos[2];
    count += 1;
  }
  if (count < 3) return null;
  const center: Vec3 = [cx / count, cy / count, cz / count];
  const normal = norm3(computeFaceNormal(face, vertMap));

  const p0 = vertMap.get(face.vertIds[0])?.pos;
  const p1 = vertMap.get(face.vertIds[1])?.pos;
  let rawTan: Vec3 = p0 && p1 ? sub3(p1, p0) : [1, 0, 0];
  // Project rawTan onto face plane so tangent is strictly orthogonal to normal
  const tanDotN = dot3(rawTan, normal);
  rawTan = sub3(rawTan, scale3(normal, tanDotN));
  if (Math.hypot(rawTan[0], rawTan[1], rawTan[2]) < 1e-5) {
    rawTan = Math.abs(normal[1]) < 0.9 ? cross3([0, 1, 0], normal) : cross3([1, 0, 0], normal);
  }
  const tangent = norm3(rawTan);
  const bitangent = norm3(cross3(normal, tangent));

  return { center, normal, tangent, bitangent };
}

/**
 * Picks the dynamic "door hinge" edge based on which direction the user rotates the face.
 * The edge pushed MOST INWARD (opposite faceNormal) becomes the stationary hinge so the
 * pie wedge ALWAYS opens OUTWARD and never pushes inside the mesh.
 */
export function resolvePieHingeForRotation(
  mesh: MeshData,
  faceId: number,
  frame: PieFaceFrame,
  axisMode: 'x' | 'y',
  signedAngleDeg: number,
  fallbackHingeIndex = 0
): { hinge: PieHingeGeometry; angleDeg: number } | null {
  const face = mesh.faces.find((f) => f.id === faceId);
  if (!face || face.vertIds.length < 3) return null;
  const clampedSigned = Math.max(-180, Math.min(180, signedAngleDeg));
  const absDeg = Math.abs(clampedSigned);

  let chosenIndex = fallbackHingeIndex;
  if (absDeg > 0.01) {
    const vertMap = getVertMap(mesh);
    const n = face.vertIds.length;
    const baseAxis = axisMode === 'y' ? frame.bitangent : frame.tangent;
    const rotDir: Vec3 = clampedSigned >= 0 ? baseAxis : [-baseAxis[0], -baseAxis[1], -baseAxis[2]];

    let minOutwardVel = Infinity;
    for (let i = 0; i < n; i++) {
      const a = vertMap.get(face.vertIds[i])?.pos;
      const b = vertMap.get(face.vertIds[(i + 1) % n])?.pos;
      if (!a || !b) continue;
      const mid: Vec3 = [
        (a[0] + b[0]) * 0.5,
        (a[1] + b[1]) * 0.5,
        (a[2] + b[2]) * 0.5,
      ];
      const lever = sub3(mid, frame.center);
      const outwardVel = dot3(cross3(rotDir, lever), frame.normal);
      if (outwardVel < minOutwardVel) {
        minOutwardVel = outwardVel;
        chosenIndex = i;
      }
    }
  }

  const hinge = computePieHinge(mesh, faceId, chosenIndex);
  if (!hinge) return null;
  return { hinge, angleDeg: absDeg };
}

export function computePieHinge(
  mesh: MeshData,
  faceId: number,
  hingeIndex: number
): PieHingeGeometry | null {
  const face = mesh.faces.find((f) => f.id === faceId);
  if (!face || face.vertIds.length < 3) return null;
  const vertMap = getVertMap(mesh);
  const n = face.vertIds.length;
  const safeHinge = ((hingeIndex % n) + n) % n;
  const aVert = vertMap.get(face.vertIds[safeHinge]);
  const bVert = vertMap.get(face.vertIds[(safeHinge + 1) % n]);
  if (!aVert || !bVert) return null;

  const hingeA: Vec3 = [...aVert.pos] as Vec3;
  const hingeB: Vec3 = [...bVert.pos] as Vec3;
  const pivot: Vec3 = [
    (hingeA[0] + hingeB[0]) * 0.5,
    (hingeA[1] + hingeB[1]) * 0.5,
    (hingeA[2] + hingeB[2]) * 0.5,
  ];
  const rawAxis = sub3(hingeB, hingeA);
  const axisLen = Math.hypot(rawAxis[0], rawAxis[1], rawAxis[2]);
  if (axisLen < 1e-6) return null;
  let axis = scale3(rawAxis, 1 / axisLen);

  const faceNormal = computeFaceNormal(face, vertMap);

  // Average position of non-hinge vertices to orient positive angle outward along faceNormal
  let mx = 0;
  let my = 0;
  let mz = 0;
  let count = 0;
  for (let i = 0; i < n; i++) {
    if (i === safeHinge || i === (safeHinge + 1) % n) continue;
    const v = vertMap.get(face.vertIds[i]);
    if (!v) continue;
    mx += v.pos[0];
    my += v.pos[1];
    mz += v.pos[2];
    count += 1;
  }
  if (count > 0) {
    const mid: Vec3 = [mx / count, my / count, mz / count];
    const lever = sub3(mid, pivot);
    const tangent = cross3(axis, lever);
    if (dot3(tangent, faceNormal) < 0) {
      axis = [-axis[0], -axis[1], -axis[2]];
    }
  }

  return {
    hingeA,
    hingeB,
    pivot,
    axis,
    faceNormal,
    hingeEdgeCount: n,
    hingeIndex: safeHinge,
  };
}

export function createPieSession(
  objectId: string,
  mesh: MeshData,
  faceId: number,
  settings: PieToolSettings,
  hingeIndex = 0,
  initialSignedAngleDeg = 0
): ActivePieSession | null {
  const frame = computePieFaceFrame(mesh, faceId);
  if (!frame) return null;
  const resolved = resolvePieHingeForRotation(
    mesh,
    faceId,
    frame,
    'x',
    initialSignedAngleDeg,
    hingeIndex
  );
  if (!resolved) return null;
  return {
    objectId,
    baseMesh: cloneMeshData(mesh),
    faceId,
    hingeIndex: resolved.hinge.hingeIndex,
    pivot: resolved.hinge.pivot,
    axis: resolved.hinge.axis,
    hingeA: resolved.hinge.hingeA,
    hingeB: resolved.hinge.hingeB,
    faceCenter: frame.center,
    faceNormal: frame.normal,
    faceTangent: frame.tangent,
    faceBitangent: frame.bitangent,
    activeAxisMode: 'x',
    signedAngleDeg: Math.max(-180, Math.min(180, initialSignedAngleDeg)),
    angleDeg: resolved.angleDeg,
    innerEdges: Math.max(0, Math.min(24, Math.round(settings.innerEdges))),
    sideEdgesOnly: Boolean(settings.sideEdgesOnly),
  };
}

/**
 * Builds a single-side hinged pie wedge extrusion from a face of baseMesh.
 * - `innerEdges`: number of intermediate radial edges created between start and end of the pie sweep.
 * - `sideEdgesOnly`: when true, keeps subdivision edges ONLY on the curved outer arc side surface
 *   (the "sisi samping"), omitting internal radial fan edges on the two flat wedge cap faces (top/bottom).
 */
export function buildPieExtrudeMesh(
  session: ActivePieSession,
  curveBoundsOpts?: PieCurveBoundsOptions
): {
  mesh: MeshData;
  endCapFaceId: number | null;
} {
  const mesh = cloneMeshData(session.baseMesh);
  const faceIdx = mesh.faces.findIndex((f) => f.id === session.faceId);
  if (faceIdx < 0) return { mesh, endCapFaceId: null };

  const face = mesh.faces[faceIdx];
  const n = face.vertIds.length;
  if (n < 3) return { mesh, endCapFaceId: null };

  const angleRad = (Math.abs(session.angleDeg) * Math.PI) / 180;
  if (angleRad < 1e-4) {
    return { mesh, endCapFaceId: face.id };
  }

  const hinge = computePieHinge(mesh, session.faceId, session.hingeIndex);
  if (!hinge) return { mesh, endCapFaceId: face.id };

  const vertMap = getVertMap(mesh);
  const h = hinge.hingeIndex;
  const aId = face.vertIds[h];
  const bId = face.vertIds[(h + 1) % n];

  // Collect remaining non-hinge vertex IDs in face winding order: starts adjacent to B, ends adjacent to A
  const chainIds: number[] = [];
  for (let offset = 2; offset < n; offset++) {
    chainIds.push(face.vertIds[(h + offset) % n]);
  }
  const m = chainIds.length;
  if (m === 0) return { mesh, endCapFaceId: face.id };

  const steps = Math.max(1, Math.min(25, Math.round(session.innerEdges) + 1));
  const rings: number[][] = [chainIds];

  // Compute centroid of original face for reliable outward normal orientation
  let fcx = 0;
  let fcy = 0;
  let fcz = 0;
  for (const vid of face.vertIds) {
    const p = vertMap.get(vid)?.pos;
    if (!p) continue;
    fcx += p[0];
    fcy += p[1];
    fcz += p[2];
  }
  const faceCentroid: Vec3 = [fcx / n, fcy / n, fcz / n];

  const boundCache =
    curveBoundsOpts?.config && curveBoundsOpts.objects
      ? buildCurveBoundPointsCache(curveBoundsOpts.config, curveBoundsOpts.objects)
      : null;

  // Build rotated intermediate and end-cap rings
  for (let k = 1; k <= steps; k++) {
    const t = k / steps;
    const stepAngle = angleRad * t;
    const ring: number[] = [];
    const ringRefLocalPts: Vec3[] = [hinge.hingeA, hinge.hingeB];
    let rcx = 0;
    let rcy = 0;
    let rcz = 0;
    for (let j = 0; j < m; j++) {
      const baseV = vertMap.get(chainIds[j])!;
      const pos = rotatePointAroundAxis(baseV.pos, hinge.pivot, hinge.axis, stepAngle);
      rcx += pos[0];
      rcy += pos[1];
      rcz += pos[2];
      ringRefLocalPts.push(pos);
      const id = mesh.nextVertId++;
      mesh.vertices.push({
        id,
        pos,
      });
      vertMap.set(id, mesh.vertices[mesh.vertices.length - 1]);
      ring.push(id);
    }

    if (boundCache && curveBoundsOpts?.config && curveBoundsOpts.objects) {
      const ringCenter: Vec3 = [rcx / m, rcy / m, rcz / m];
      const delta = sub3(ringCenter, faceCentroid);
      const deltaLenSq = delta[0] * delta[0] + delta[1] * delta[1] + delta[2] * delta[2];
      const primaryDir = deltaLenSq > 1e-6 ? delta : hinge.faceNormal;
      const primaryAxis = getDominantAxis(primaryDir);
      const refLocalBounds = computeWorldPointsBounds(ringRefLocalPts);
      applyCurveBoundsToMeshVertices(
        mesh,
        ring,
        primaryAxis,
        curveBoundsOpts.config,
        curveBoundsOpts.objects,
        curveBoundsOpts.localToWorld,
        curveBoundsOpts.worldToLocal,
        refLocalBounds
      );
    }

    rings.push(ring);
  }

  // Approximate interior center of the generated pie wedge for guaranteed outward normals
  const midRing = rings[Math.floor(steps / 2)];
  const midChainPos = vertMap.get(midRing[Math.floor(m / 2)])?.pos ?? faceCentroid;
  const wedgeCenter: Vec3 = [
    (hinge.pivot[0] + faceCentroid[0] + midChainPos[0]) / 3,
    (hinge.pivot[1] + faceCentroid[1] + midChainPos[1]) / 3,
    (hinge.pivot[2] + faceCentroid[2] + midChainPos[2]) / 3,
  ];

  // Remove the original face so the extruded pie stays manifold with the base mesh
  mesh.faces.splice(faceIdx, 1);

  const pushFace = (rawVertIds: number[], normalHint?: Vec3): MeshFace => {
    const uniqueIds = rawVertIds.filter((id, idx) => idx === 0 || id !== rawVertIds[idx - 1]);
    let hint: Vec3 = normalHint ?? [0, 1, 0];
    if (!normalHint) {
      let cx = 0;
      let cy = 0;
      let cz = 0;
      let cnt = 0;
      for (const vid of uniqueIds) {
        const p = vertMap.get(vid)?.pos;
        if (!p) continue;
        cx += p[0];
        cy += p[1];
        cz += p[2];
        cnt += 1;
      }
      if (cnt > 0) {
        hint = norm3(sub3([cx / cnt, cy / cnt, cz / cnt], wedgeCenter));
      }
    }
    const ordered = orientFaceOutward(uniqueIds, vertMap, hint);
    const created: MeshFace = {
      id: mesh.nextFaceId++,
      vertIds: ordered,
    };
    mesh.faces.push(created);
    return created;
  };

  // 1. End cap face (swung face at angle = session.angleDeg)
  const rotatedFaceNormal = rotatePointAroundAxis(
    add3(hinge.pivot, hinge.faceNormal),
    hinge.pivot,
    hinge.axis,
    angleRad
  );
  const endNormalHint = norm3(sub3(rotatedFaceNormal, hinge.pivot));
  const endCapIds = [aId, bId, ...rings[steps]];
  const endCap = pushFace(endCapIds, endNormalHint);

  // 2. Flat radial wedge cap B (hinge vertex bId -> chain index 0)
  const sideBDir = norm3(sub3(hinge.hingeB, hinge.pivot));
  if (session.sideEdgesOnly) {
    // Single continuous n-gon face with NO internal radial fan edges
    const fanIds: number[] = [bId];
    for (let k = 0; k <= steps; k++) {
      fanIds.push(rings[k][0]);
    }
    pushFace(fanIds, sideBDir);
  } else {
    for (let k = 0; k < steps; k++) {
      pushFace([bId, rings[k][0], rings[k + 1][0]], sideBDir);
    }
  }

  // 3. Flat radial wedge cap A (hinge vertex aId -> chain index m-1)
  const sideADir = norm3(sub3(hinge.hingeA, hinge.pivot));
  if (session.sideEdgesOnly) {
    // Single continuous n-gon face with NO internal radial fan edges
    const fanIds: number[] = [aId];
    for (let k = steps; k >= 0; k--) {
      fanIds.push(rings[k][m - 1]);
    }
    pushFace(fanIds, sideADir);
  } else {
    for (let k = 0; k < steps; k++) {
      pushFace([aId, rings[k + 1][m - 1], rings[k][m - 1]], sideADir);
    }
  }

  // 4. Outer/curved arc side surface(s) connecting chain[j] and chain[j+1]
  // Always keeps the cross-edges for every step along the curved pie side
  for (let j = 0; j < m - 1; j++) {
    for (let k = 0; k < steps; k++) {
      const a0 = rings[k][j];
      const a1 = rings[k + 1][j];
      const b1 = rings[k + 1][j + 1];
      const b0 = rings[k][j + 1];
      const pA = vertMap.get(a0)?.pos ?? faceCentroid;
      const pB = vertMap.get(b1)?.pos ?? faceCentroid;
      const qMid: Vec3 = [
        (pA[0] + pB[0]) * 0.5,
        (pA[1] + pB[1]) * 0.5,
        (pA[2] + pB[2]) * 0.5,
      ];
      pushFace([a0, a1, b1, b0], norm3(sub3(qMid, hinge.pivot)));
    }
  }

  return { mesh, endCapFaceId: endCap.id };
}
