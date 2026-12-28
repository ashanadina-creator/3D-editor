import {
  addVec,
  computeFaceNormal,
  crossVec,
  dotVec,
  getEdgeMap,
  getVertMap,
  normalizeVec,
  subVec,
} from './meshOps';
import { cloneMeshData, makeEdgeKey } from './primitives';
import { EdgeKey, MeshData, MeshFace, Vec3 } from './types';

export function hasValidUVs(mesh: MeshData): boolean {
  if (mesh.faces.length === 0) return false;
  return mesh.faces.every(
    (f) => Array.isArray(f.uvs) && f.uvs.length === f.vertIds.length
  );
}

export interface AutoUnwrapOptions {
  angleThresholdDeg?: number;
  padding?: number;
  /** Hard seam edges (e.g. from Edge Groups with markSeam enabled). */
  seamEdgeKeys?: Set<EdgeKey>;
  /** When true, UV islands are strictly welded along all non-seam edges and never cut except at marked seams. */
  strictSeamOnly?: boolean;
}

interface UnwrappedIsland {
  faceIds: number[];
  rawUVs: Map<number, [number, number][]>;
  minU: number;
  minV: number;
  width: number;
  height: number;
}

function vecLen(v: Vec3): number {
  return Math.hypot(v[0], v[1], v[2]);
}

function dist3(a: Vec3, b: Vec3): number {
  return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
}

function computePolygonArea3D(face: MeshFace, vertMap: Map<number, { pos: Vec3 }>): number {
  const n = face.vertIds.length;
  if (n < 3) return 0;
  const p0 = vertMap.get(face.vertIds[0])?.pos;
  if (!p0) return 0;
  let area = 0;
  for (let i = 1; i < n - 1; i++) {
    const p1 = vertMap.get(face.vertIds[i])?.pos;
    const p2 = vertMap.get(face.vertIds[i + 1])?.pos;
    if (!p1 || !p2) continue;
    area += 0.5 * vecLen(crossVec(subVec(p1, p0), subVec(p2, p0)));
  }
  return area;
}

function computePolygonSignedArea2D(coords: [number, number][]): number {
  let sum = 0;
  const n = coords.length;
  for (let i = 0; i < n; i++) {
    const [x1, y1] = coords[i];
    const [x2, y2] = coords[(i + 1) % n];
    sum += x1 * y2 - x2 * y1;
  }
  return sum * 0.5;
}

/**
 * Projects a single 3D face onto its own rigid local 2D frame preserving exact edge lengths.
 */
function projectFaceRigid2D(
  face: MeshFace,
  vertMap: Map<number, { pos: Vec3 }>,
  normal: Vec3
): [number, number][] {
  const pts: Vec3[] = face.vertIds.map((vid) => vertMap.get(vid)?.pos ?? [0, 0, 0]);
  if (pts.length < 2) return pts.map(() => [0, 0]);
  const p0 = pts[0];
  let e1 = subVec(pts[1], p0);
  const len1 = vecLen(e1);
  if (len1 < 1e-8) {
    const ref: Vec3 = Math.abs(normal[1]) < 0.88 ? [0, 1, 0] : [1, 0, 0];
    e1 = normalizeVec(crossVec(ref, normal));
  } else {
    e1 = [e1[0] / len1, e1[1] / len1, e1[2] / len1];
  }
  const N = vecLen(normal) > 1e-8 ? normalizeVec(normal) : ([0, 1, 0] as Vec3);
  const e2 = normalizeVec(crossVec(N, e1));
  return pts.map((p) => {
    const d = subVec(p, p0);
    return [dotVec(d, e1), dotVec(d, e2)];
  });
}

/**
 * Fits a 2D similarity transform (rotation + translation, scale = 1) aligning srcA->dstA and srcB->dstB,
 * preserving exact face winding orientation.
 */
function alignRigid2D(
  localPts: [number, number][],
  idxA: number,
  idxB: number,
  dstA: [number, number],
  dstB: [number, number]
): [number, number][] {
  const sA = localPts[idxA];
  const sB = localPts[idxB];
  const sdx = sB[0] - sA[0];
  const sdy = sB[1] - sA[1];
  const sLen = Math.hypot(sdx, sdy);

  const ddx = dstB[0] - dstA[0];
  const ddy = dstB[1] - dstA[1];
  const dLen = Math.hypot(ddx, ddy);

  if (sLen < 1e-8 || dLen < 1e-8) {
    return localPts.map(([x, y]) => [x - sA[0] + dstA[0], y - sA[1] + dstA[1]]);
  }

  // Unit direction vectors -> pure rotation angle (no distortion!)
  const cosS = sdx / sLen;
  const sinS = sdy / sLen;
  const cosD = ddx / dLen;
  const sinD = ddy / dLen;

  const cosR = cosD * cosS + sinD * sinS;
  const sinR = sinD * cosS - cosD * sinS;

  return localPts.map(([x, y]) => {
    const rx = x - sA[0];
    const ry = y - sA[1];
    return [
      dstA[0] + rx * cosR - ry * sinR,
      dstA[1] + rx * sinR + ry * cosR,
    ];
  });
}

/**
 * Computes the bounding box width/height and rotated coordinates at angle theta (radians).
 */
function computeBoundsForAngle(
  rawUVs: Map<number, [number, number][]>,
  theta: number
): { minU: number; minV: number; width: number; height: number } {
  const c = Math.cos(theta);
  const s = Math.sin(theta);
  let minU = Infinity;
  let maxU = -Infinity;
  let minV = Infinity;
  let maxV = -Infinity;
  for (const coords of rawUVs.values()) {
    for (const [u, v] of coords) {
      const ru = u * c - v * s;
      const rv = u * s + v * c;
      if (ru < minU) minU = ru;
      if (ru > maxU) maxU = ru;
      if (rv < minV) minV = rv;
      if (rv > maxV) maxV = rv;
    }
  }
  return {
    minU,
    minV,
    width: Math.max(1e-4, maxU - minU),
    height: Math.max(1e-4, maxV - minV),
  };
}

/**
 * Projects a curved or seam-less closed island onto a cylindrical map along its dominant axis,
 * preventing self-collapse when no vertical seam was marked.
 */
function projectIslandPlanarOrCylindrical(
  islandFaces: MeshFace[],
  vertMap: Map<number, { pos: Vec3 }>,
  avgNormalRaw: Vec3
): Map<number, [number, number][]> {
  const rawUVs = new Map<number, [number, number][]>();
  const avgLen = vecLen(avgNormalRaw) / Math.max(1, islandFaces.length);

  // If the island has a reasonably consistent normal, use clean tangent-plane projection
  if (avgLen >= 0.42) {
    const N = normalizeVec(avgNormalRaw);
    const refAxis: Vec3 = Math.abs(N[1]) < 0.88 ? [0, 1, 0] : [1, 0, 0];
    const T = normalizeVec(crossVec(refAxis, N));
    const B = normalizeVec(crossVec(N, T));
    for (const f of islandFaces) {
      rawUVs.set(
        f.id,
        f.vertIds.map((vid) => {
          const p = vertMap.get(vid)?.pos ?? [0, 0, 0];
          return [dotVec(p, T), dotVec(p, B)];
        })
      );
    }
    return rawUVs;
  }

  // Otherwise choose dominant bounding-box axis for cylindrical unwrap
  let minX = Infinity, maxX = -Infinity;
  let minY = Infinity, maxY = -Infinity;
  let minZ = Infinity, maxZ = -Infinity;
  let cx = 0, cy = 0, cz = 0, cnt = 0;
  for (const f of islandFaces) {
    for (const vid of f.vertIds) {
      const p = vertMap.get(vid)?.pos;
      if (!p) continue;
      minX = Math.min(minX, p[0]); maxX = Math.max(maxX, p[0]);
      minY = Math.min(minY, p[1]); maxY = Math.max(maxY, p[1]);
      minZ = Math.min(minZ, p[2]); maxZ = Math.max(maxZ, p[2]);
      cx += p[0]; cy += p[1]; cz += p[2]; cnt++;
    }
  }
  if (cnt > 0) { cx /= cnt; cy /= cnt; cz /= cnt; }
  const dx = maxX - minX;
  const dy = maxY - minY;
  const dz = maxZ - minZ;

  // Axis = axis with largest span (default Y)
  const axis: 0 | 1 | 2 = dy >= dx && dy >= dz ? 1 : dx >= dz ? 0 : 2;
  let avgRadius = 0;
  let radCnt = 0;
  const getCyl = (p: Vec3): [number, number] => {
    const rx = p[0] - cx;
    const ry = p[1] - cy;
    const rz = p[2] - cz;
    const h = axis === 1 ? ry : axis === 0 ? rx : rz;
    const a = axis === 1 ? rx : axis === 0 ? ry : rx;
    const b = axis === 1 ? rz : axis === 0 ? rz : ry;
    const r = Math.hypot(a, b);
    avgRadius += r;
    radCnt++;
    return [Math.atan2(b, a), h];
  };
  for (const f of islandFaces) {
    for (const vid of f.vertIds) {
      const p = vertMap.get(vid)?.pos;
      if (p) getCyl(p);
    }
  }
  const scaleU = radCnt > 0 ? Math.max(0.05, avgRadius / radCnt) : 1;

  for (const f of islandFaces) {
    const pts = f.vertIds.map((vid) => {
      const p = vertMap.get(vid)?.pos ?? [0, 0, 0];
      const rx = p[0] - cx;
      const ry = p[1] - cy;
      const rz = p[2] - cz;
      const h = axis === 1 ? ry : axis === 0 ? rx : rz;
      const a = axis === 1 ? rx : axis === 0 ? ry : rx;
      const b = axis === 1 ? rz : axis === 0 ? rz : ry;
      return [Math.atan2(b, a), h] as [number, number];
    });
    // Unwrap seam crossing within individual face so faces don't stretch across [-pi, pi]
    const baseAngle = pts[0][0];
    for (let i = 1; i < pts.length; i++) {
      let ang = pts[i][0];
      while (ang - baseAngle > Math.PI) ang -= Math.PI * 2;
      while (ang - baseAngle < -Math.PI) ang += Math.PI * 2;
      pts[i][0] = ang;
    }
    rawUVs.set(
      f.id,
      pts.map(([ang, h]) => [ang * scaleU, h])
    );
  }
  return rawUVs;
}

/**
 * Unfolds a connected island of faces into 2D using rigid BFS hinge unfolding +
 * iterative edge-length spring relaxation so marked seam islands lay out cleanly
 * with minimal distortion. Automatically falls back if heavy triangle inversion occurs.
 */
function unfoldIsland(
  islandFaceIds: number[],
  faceById: Map<number, MeshFace>,
  faceNormals: Map<number, Vec3>,
  vertMap: Map<number, { pos: Vec3 }>,
  islandAdj: Map<number, { nbId: number; ek: EdgeKey; a: number; b: number }[]>,
  avgNormalRaw: Vec3,
  strictSeamOnly = false
): Map<number, [number, number][]> {
  const islandFaces = islandFaceIds.map((fid) => faceById.get(fid)!);
  if (islandFaces.length === 1) {
    const f = islandFaces[0];
    const map = new Map<number, [number, number][]>();
    map.set(f.id, projectFaceRigid2D(f, vertMap, faceNormals.get(f.id)!));
    return map;
  }

  // Pick largest-area face as seed; tie-break by highest non-seam degree inside the island
  // so hub faces (such as the center face of a cube cross net) become the root of the unfold tree.
  let seedFace = islandFaces[0];
  let bestArea = -1;
  let bestDeg = -1;
  let totalArea3D = 0;
  for (const f of islandFaces) {
    const a = computePolygonArea3D(f, vertMap);
    const deg = islandAdj.get(f.id)?.length ?? 0;
    totalArea3D += a;
    if (a > bestArea * 1.01 || (Math.abs(a - bestArea) <= bestArea * 0.01 && deg > bestDeg)) {
      bestArea = a;
      bestDeg = deg;
      seedFace = f;
    }
  }

  // Assign a unique integer corner ID to every (face, cornerIndex) so vertices split
  // cleanly across marked UV seams instead of welding opposite sides of a cut back together.
  const faceCornerOffset = new Map<number, number>();
  let totalCorners = 0;
  for (const f of islandFaces) {
    faceCornerOffset.set(f.id, totalCorners);
    totalCorners += f.vertIds.length;
  }
  const ufParent = new Int32Array(totalCorners);
  for (let i = 0; i < totalCorners; i++) ufParent[i] = i;
  const ufFind = (x: number): number => {
    let r = x;
    while (ufParent[r] !== r) r = ufParent[r];
    let curr = x;
    while (curr !== r) {
      const nxt = ufParent[curr];
      ufParent[curr] = r;
      curr = nxt;
    }
    return r;
  };
  const ufUnion = (a: number, b: number) => {
    const ra = ufFind(a);
    const rb = ufFind(b);
    if (ra !== rb) ufParent[rb] = ra;
  };
  const cornerId = (faceId: number, idx: number): number =>
    faceCornerOffset.get(faceId)! + idx;

  // Rigid BFS spanning-tree unfolding
  const placedFaces = new Set<number>([seedFace.id]);
  const placedFaceCoords = new Map<number, [number, number][]>();
  const seedLocal = projectFaceRigid2D(seedFace, vertMap, faceNormals.get(seedFace.id)!);
  placedFaceCoords.set(seedFace.id, seedLocal);

  let totalEdgeLen = 0;
  let edgeLenCount = 0;
  for (const f of islandFaces) {
    const n = f.vertIds.length;
    for (let i = 0; i < n; i++) {
      const pA = vertMap.get(f.vertIds[i])?.pos;
      const pB = vertMap.get(f.vertIds[(i + 1) % n])?.pos;
      if (pA && pB) {
        totalEdgeLen += dist3(pA, pB);
        edgeLenCount++;
      }
    }
  }
  const avgEdgeLen = edgeLenCount > 0 ? totalEdgeLen / edgeLenCount : 1;
  const weldTol = Math.max(1e-4, avgEdgeLen * 0.12);

  const nonTreeLinks: { fId: number; nbId: number; a: number; b: number }[] = [];
  const queue: number[] = [seedFace.id];
  while (queue.length > 0) {
    const fid = queue.shift()!;
    const f = faceById.get(fid)!;
    const fCoords = placedFaceCoords.get(fid)!;

    for (const link of islandAdj.get(fid) ?? []) {
      const fiA = f.vertIds.indexOf(link.a);
      const fiB = f.vertIds.indexOf(link.b);
      if (fiA < 0 || fiB < 0) continue;

      if (placedFaces.has(link.nbId)) {
        if (fid < link.nbId) {
          nonTreeLinks.push({ fId: fid, nbId: link.nbId, a: link.a, b: link.b });
        }
        continue;
      }

      const nb = faceById.get(link.nbId)!;
      const niA = nb.vertIds.indexOf(link.a);
      const niB = nb.vertIds.indexOf(link.b);
      if (niA < 0 || niB < 0) continue;

      const localNb = projectFaceRigid2D(nb, vertMap, faceNormals.get(nb.id)!);
      const aligned = alignRigid2D(localNb, niA, niB, fCoords[fiA], fCoords[fiB]);

      placedFaces.add(nb.id);
      placedFaceCoords.set(nb.id, aligned);
      // Weld corners strictly across the spanning-tree hinge edge
      ufUnion(cornerId(fid, fiA), cornerId(nb.id, niA));
      ufUnion(cornerId(fid, fiB), cornerId(nb.id, niB));
      queue.push(nb.id);
    }
  }

  // In strictSeamOnly mode, weld EVERY non-seam edge unconditionally so zero internal cuts are created.
  // Otherwise, preserve the existing heuristic: weld non-tree edges only when endpoints already coincide.
  for (const link of nonTreeLinks) {
    const f = faceById.get(link.fId)!;
    const nb = faceById.get(link.nbId)!;
    const fCoords = placedFaceCoords.get(link.fId);
    const nbCoords = placedFaceCoords.get(link.nbId);
    if (!fCoords || !nbCoords) continue;
    const fiA = f.vertIds.indexOf(link.a);
    const fiB = f.vertIds.indexOf(link.b);
    const niA = nb.vertIds.indexOf(link.a);
    const niB = nb.vertIds.indexOf(link.b);
    if (fiA < 0 || fiB < 0 || niA < 0 || niB < 0) continue;
    if (strictSeamOnly) {
      ufUnion(cornerId(link.fId, fiA), cornerId(link.nbId, niA));
      ufUnion(cornerId(link.fId, fiB), cornerId(link.nbId, niB));
    } else {
      const dA = Math.hypot(fCoords[fiA][0] - nbCoords[niA][0], fCoords[fiA][1] - nbCoords[niA][1]);
      const dB = Math.hypot(fCoords[fiB][0] - nbCoords[niB][0], fCoords[fiB][1] - nbCoords[niB][1]);
      if (dA <= weldTol && dB <= weldTol) {
        ufUnion(cornerId(link.fId, fiA), cornerId(link.nbId, niA));
        ufUnion(cornerId(link.fId, fiB), cornerId(link.nbId, niB));
      }
    }
  }

  // Average placed 2D coordinates per UV vertex cluster
  const uvAccum = new Map<number, { sx: number; sy: number; count: number }>();
  for (const f of islandFaces) {
    const coords = placedFaceCoords.get(f.id)!;
    for (let i = 0; i < f.vertIds.length; i++) {
      const root = ufFind(cornerId(f.id, i));
      const acc = uvAccum.get(root);
      if (acc) {
        acc.sx += coords[i][0];
        acc.sy += coords[i][1];
        acc.count += 1;
      } else {
        uvAccum.set(root, { sx: coords[i][0], sy: coords[i][1], count: 1 });
      }
    }
  }
  const vertUv = new Map<number, [number, number]>();
  for (const [root, acc] of uvAccum.entries()) {
    vertUv.set(root, [acc.sx / acc.count, acc.sy / acc.count]);
  }

  // Collect unique edge + quad-diagonal length constraints keyed by UV vertex IDs
  const constraints: { a: number; b: number; restLen: number; weight: number }[] = [];
  const seenPairs = new Set<string>();
  let maxRelErr = 0;
  const addConstraint = (uvA: number, uvB: number, vidA: number, vidB: number, weight: number) => {
    const key = uvA < uvB ? `${uvA}:${uvB}` : `${uvB}:${uvA}`;
    if (seenPairs.has(key)) return;
    const pA = vertMap.get(vidA)?.pos;
    const pB = vertMap.get(vidB)?.pos;
    if (!pA || !pB) return;
    const restLen = dist3(pA, pB);
    if (restLen < 1e-6) return;
    seenPairs.add(key);
    const uA = vertUv.get(uvA);
    const uB = vertUv.get(uvB);
    if (uA && uB) {
      const curLen = Math.hypot(uB[0] - uA[0], uB[1] - uA[1]);
      const relErr = Math.abs(curLen - restLen) / restLen;
      if (relErr > maxRelErr) maxRelErr = relErr;
    }
    constraints.push({ a: uvA, b: uvB, restLen, weight });
  };

  for (const f of islandFaces) {
    const n = f.vertIds.length;
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      addConstraint(
        ufFind(cornerId(f.id, i)),
        ufFind(cornerId(f.id, j)),
        f.vertIds[i],
        f.vertIds[j],
        1.0
      );
    }
    if (n >= 4) {
      addConstraint(
        ufFind(cornerId(f.id, 0)),
        ufFind(cornerId(f.id, 2)),
        f.vertIds[0],
        f.vertIds[2],
        0.65
      );
      addConstraint(
        ufFind(cornerId(f.id, 1)),
        ufFind(cornerId(f.id, 3)),
        f.vertIds[1],
        f.vertIds[3],
        0.65
      );
    }
  }

  // Only relax when the unfold has non-zero stretch (e.g. curved/non-developable surfaces).
  // Rigid developable unfolds (like a cube cross net or cut cylinder) stay 100% exact.
  if (maxRelErr > 1e-4) {
    const iterations = strictSeamOnly
      ? islandFaces.length <= 80 ? 64 : islandFaces.length <= 300 ? 40 : 24
      : islandFaces.length <= 80 ? 36 : islandFaces.length <= 300 ? 22 : 12;
    const damping = strictSeamOnly ? 0.6 : 0.55;
    for (let iter = 0; iter < iterations; iter++) {
      const stiffness = damping * (1 - iter / (iterations * 1.4));
      for (let cIdx = 0; cIdx < constraints.length; cIdx++) {
        const c = constraints[cIdx];
        const uA = vertUv.get(c.a);
        const uB = vertUv.get(c.b);
        if (!uA || !uB) continue;
        const dx = uB[0] - uA[0];
        const dy = uB[1] - uA[1];
        const curLen = Math.hypot(dx, dy);
        if (curLen < 1e-7) continue;
        const corr = ((curLen - c.restLen) / curLen) * 0.5 * stiffness * c.weight;
        const ox = dx * corr;
        const oy = dy * corr;
        uA[0] += ox;
        uA[1] += oy;
        uB[0] -= ox;
        uB[1] -= oy;
      }
    }
  }

  // Assemble per-face UV arrays and check for severe inversion/collapse
  const rawUVs = new Map<number, [number, number][]>();
  let totalAbsArea2D = 0;
  let negativeArea2D = 0;
  for (const f of islandFaces) {
    const coords = f.vertIds.map((_, i): [number, number] => {
      const uv = vertUv.get(ufFind(cornerId(f.id, i)));
      return uv ? [uv[0], uv[1]] : [0, 0];
    });
    const signed = computePolygonSignedArea2D(coords);
    totalAbsArea2D += Math.abs(signed);
    if (signed < 0) negativeArea2D += Math.abs(signed);
    rawUVs.set(f.id, coords);
  }

  // If the majority is inverted, flip V sign cleanly
  if (negativeArea2D > totalAbsArea2D * 0.65) {
    for (const [fid, coords] of rawUVs.entries()) {
      rawUVs.set(
        fid,
        coords.map(([u, v]) => [u, -v])
      );
    }
    negativeArea2D = totalAbsArea2D - negativeArea2D;
  }

  // If collapsed or heavily folded:
  // - In strictSeamOnly mode, project strictly onto a continuous tangent plane preserving every welded UV node (never cylindrical split!).
  // - Otherwise keep existing planar/cylindrical fallback.
  const collapsed = totalArea3D > 1e-6 && totalAbsArea2D < totalArea3D * 0.12;
  const heavilyFolded =
    vertUv.size > 4 && negativeArea2D > totalAbsArea2D * 0.28;
  if (collapsed || heavilyFolded) {
    if (strictSeamOnly) {
      const avgLen = vecLen(avgNormalRaw);
      const N: Vec3 = avgLen > 1e-6 ? normalizeVec(avgNormalRaw) : normalizeVec(faceNormals.get(seedFace.id)!);
      const refAxis: Vec3 = Math.abs(N[1]) < 0.88 ? [0, 1, 0] : [1, 0, 0];
      const T = normalizeVec(crossVec(refAxis, N));
      const B = normalizeVec(crossVec(N, T));
      const nodeProjAccum = new Map<number, { sx: number; sy: number; count: number }>();
      for (const f of islandFaces) {
        for (let i = 0; i < f.vertIds.length; i++) {
          const p = vertMap.get(f.vertIds[i])?.pos ?? [0, 0, 0];
          const root = ufFind(cornerId(f.id, i));
          const u = dotVec(p, T);
          const v = dotVec(p, B);
          const acc = nodeProjAccum.get(root);
          if (acc) {
            acc.sx += u;
            acc.sy += v;
            acc.count += 1;
          } else {
            nodeProjAccum.set(root, { sx: u, sy: v, count: 1 });
          }
        }
      }
      const weldedUv = new Map<number, [number, number]>();
      for (const [root, acc] of nodeProjAccum.entries()) {
        weldedUv.set(root, [acc.sx / acc.count, acc.sy / acc.count]);
      }
      const planarOut = new Map<number, [number, number][]>();
      for (const f of islandFaces) {
        planarOut.set(
          f.id,
          f.vertIds.map((_, i): [number, number] => {
            const uv = weldedUv.get(ufFind(cornerId(f.id, i)));
            return uv ? [uv[0], uv[1]] : [0, 0];
          })
        );
      }
      return planarOut;
    }
    return projectIslandPlanarOrCylindrical(islandFaces, vertMap, avgNormalRaw);
  }

  return rawUVs;
}

function packIslandsShelf(
  islands: UnwrappedIsland[],
  padding: number,
  options?: { allowRotate?: boolean; centerSingle?: boolean }
): void {
  if (islands.length === 0) return;
  const allowRotate = options?.allowRotate ?? true;
  const centerSingle = options?.centerSingle ?? true;

  if (allowRotate && islands.length > 1) {
    for (const isl of islands) {
      if (isl.height > isl.width) {
        const rotated = new Map<number, [number, number][]>();
        for (const [fid, coords] of isl.rawUVs.entries()) {
          rotated.set(fid, coords.map(([u, v]) => [-v, u]));
        }
        isl.rawUVs = rotated;
        const b = computeBoundsForAngle(rotated, 0);
        isl.minU = b.minU;
        isl.minV = b.minV;
        isl.width = b.width;
        isl.height = b.height;
      }
    }
  }

  // Sort islands tallest-first (tie-break widest-first) for tighter shelf packing
  islands.sort((a, b) => b.height - a.height || b.width - a.width);

  let totalArea = 0;
  let maxIslandDim = 0;
  for (const isl of islands) {
    totalArea += isl.width * isl.height;
    maxIslandDim = Math.max(maxIslandDim, isl.width, isl.height);
  }
  const safePadding = Math.max(0, Math.min(0.18, padding));
  const usable = Math.max(0.1, 1 - safePadding * 2);

  const tryPack = (
    scale: number
  ): { placements: { x: number; y: number }[] } | null => {
    const placements: { x: number; y: number }[] = [];
    let cursorX = safePadding;
    let cursorY = safePadding;
    let shelfHeight = 0;

    for (const isl of islands) {
      const w = isl.width * scale;
      const h = isl.height * scale;
      if (w > usable + 1e-6 || h > usable + 1e-6) return null;

      if (cursorX + w > 1 - safePadding + 1e-6) {
        cursorX = safePadding;
        cursorY += shelfHeight + safePadding;
        shelfHeight = 0;
      }
      if (cursorY + h > 1 - safePadding + 1e-6) {
        return null;
      }
      placements.push({ x: cursorX, y: cursorY });
      cursorX += w + safePadding;
      shelfHeight = Math.max(shelfHeight, h);
    }
    return { placements };
  };

  let lo = 0.0005;
  let hi = Math.min(
    usable / Math.max(1e-4, maxIslandDim),
    Math.sqrt((usable * usable) / Math.max(1e-4, totalArea)) * 1.6
  );
  if (hi < lo) hi = lo * 2;

  let bestScale = lo;
  let bestPlacements =
    tryPack(lo)?.placements ?? islands.map(() => ({ x: safePadding, y: safePadding }));

  for (let iter = 0; iter < 24; iter++) {
    const mid = (lo + hi) / 2;
    const packed = tryPack(mid);
    if (packed) {
      bestScale = mid;
      bestPlacements = packed.placements;
      lo = mid;
    } else {
      hi = mid;
    }
  }

  for (let i = 0; i < islands.length; i++) {
    const isl = islands[i];
    const place =
      centerSingle && islands.length === 1
        ? {
            x: (1 - isl.width * bestScale) * 0.5,
            y: (1 - isl.height * bestScale) * 0.5,
          }
        : bestPlacements[i];
    const scaled = new Map<number, [number, number][]>();
    for (const [fid, coords] of isl.rawUVs.entries()) {
      scaled.set(
        fid,
        coords.map(([u, v]) => [
          place.x + (u - isl.minU) * bestScale,
          place.y + (v - isl.minV) * bestScale,
        ])
      );
    }
    isl.rawUVs = scaled;
  }
}

export interface UvNodeRef {
  faceId: number;
  cornerIdx: number;
}

export interface UvVertexNode {
  id: number;
  vertId: number;
  u: number;
  v: number;
  corners: UvNodeRef[];
  isBoundary: boolean;
}

export interface UvIslandInfo {
  id: number;
  faceIds: number[];
  nodes: UvVertexNode[];
  minU: number;
  minV: number;
  maxU: number;
  maxV: number;
  width: number;
  height: number;
}

/**
 * Extracts connected UV islands from an existing mesh by welding corners that share
 * both the same 3D vertex ID and matching UV coordinates (within tolerance).
 * Seam-split corners stay cleanly separated even when they share a 3D vertex.
 */
export function extractUvIslands(mesh: MeshData, eps = 1e-4): UvIslandInfo[] {
  const validFaces = mesh.faces.filter(
    (f) => Array.isArray(f.uvs) && f.uvs.length === f.vertIds.length && f.vertIds.length >= 3
  );
  if (validFaces.length === 0) return [];

  const invEps = 1 / Math.max(1e-6, eps);
  const quantize = (x: number) => Math.round(x * invEps);

  // Build unique UV vertex nodes keyed by (vertId, qU, qV)
  const keyToNodeId = new Map<string, number>();
  const allNodes: UvVertexNode[] = [];
  const faceNodeIds = new Map<number, number[]>();

  for (const f of validFaces) {
    const nIds: number[] = [];
    for (let i = 0; i < f.vertIds.length; i++) {
      const vid = f.vertIds[i];
      const [u, v] = f.uvs![i];
      const key = `${vid}:${quantize(u)}:${quantize(v)}`;
      let nid = keyToNodeId.get(key);
      if (nid === undefined) {
        nid = allNodes.length;
        keyToNodeId.set(key, nid);
        allNodes.push({ id: nid, vertId: vid, u, v, corners: [], isBoundary: false });
      }
      allNodes[nid].corners.push({ faceId: f.id, cornerIdx: i });
      nIds.push(nid);
    }
    faceNodeIds.set(f.id, nIds);
  }

  // Count how many faces touch each undirected UV edge to identify boundary nodes
  const edgeFaceCount = new Map<string, number>();
  const nodeToFaces = new Map<number, number[]>();
  for (const f of validFaces) {
    const nIds = faceNodeIds.get(f.id)!;
    const len = nIds.length;
    for (let i = 0; i < len; i++) {
      const a = nIds[i];
      const b = nIds[(i + 1) % len];
      const ek = a < b ? `${a}:${b}` : `${b}:${a}`;
      edgeFaceCount.set(ek, (edgeFaceCount.get(ek) ?? 0) + 1);
      const list = nodeToFaces.get(a);
      if (list) list.push(f.id);
      else nodeToFaces.set(a, [f.id]);
    }
  }
  for (const [ek, count] of edgeFaceCount.entries()) {
    if (count === 1) {
      const [aStr, bStr] = ek.split(':');
      allNodes[Number(aStr)].isBoundary = true;
      allNodes[Number(bStr)].isBoundary = true;
    }
  }

  // BFS across shared UV vertex nodes (keeps seam-split islands strictly separate)
  const visitedFaces = new Set<number>();
  const islands: UvIslandInfo[] = [];

  for (const startFace of validFaces) {
    if (visitedFaces.has(startFace.id)) continue;
    const queue: number[] = [startFace.id];
    visitedFaces.add(startFace.id);
    const faceIds: number[] = [];
    const nodeIdSet = new Set<number>();

    while (queue.length > 0) {
      const fid = queue.shift()!;
      faceIds.push(fid);
      const nIds = faceNodeIds.get(fid)!;
      for (const nid of nIds) {
        nodeIdSet.add(nid);
        for (const nbFid of nodeToFaces.get(nid) ?? []) {
          if (!visitedFaces.has(nbFid)) {
            visitedFaces.add(nbFid);
            queue.push(nbFid);
          }
        }
      }
    }

    const nodes: UvVertexNode[] = [];
    let minU = Infinity;
    let minV = Infinity;
    let maxU = -Infinity;
    let maxV = -Infinity;
    for (const nid of nodeIdSet) {
      const node = allNodes[nid];
      nodes.push(node);
      if (node.u < minU) minU = node.u;
      if (node.u > maxU) maxU = node.u;
      if (node.v < minV) minV = node.v;
      if (node.v > maxV) maxV = node.v;
    }

    islands.push({
      id: islands.length,
      faceIds,
      nodes,
      minU,
      minV,
      maxU,
      maxV,
      width: Math.max(1e-4, maxU - minU),
      height: Math.max(1e-4, maxV - minV),
    });
  }

  return islands;
}

export interface RelaxUvOptions {
  mode?: 'preserve' | 'laplacian';
  iterations?: number;
  strength?: number; // 0.05..1
  pinBoundary?: boolean;
  selectedFaceIds?: Set<number>;
}

/**
 * Relaxes existing UV islands to reduce stretching and uneven polygon spacing
 * while keeping each island centered at its original UV position and scale.
 */
export function relaxUvMesh(
  mesh: MeshData,
  options: RelaxUvOptions = {}
): { mesh: MeshData; islandCount: number } {
  const mode = options.mode ?? 'preserve';
  const iterations = Math.max(1, Math.min(120, Math.round(options.iterations ?? 28)));
  const strength = Math.max(0.05, Math.min(1, options.strength ?? 0.65));
  const pinBoundary = options.pinBoundary ?? (mode === 'laplacian');
  const selectedFaceIds = options.selectedFaceIds;
  const hasSelection = Boolean(selectedFaceIds && selectedFaceIds.size > 0);

  const working = cloneMeshData(mesh);
  if (!hasValidUVs(working)) return { mesh: working, islandCount: 0 };

  const vertMap = getVertMap(working);
  const faceById = new Map<number, MeshFace>();
  for (const f of working.faces) faceById.set(f.id, f);

  const islands = extractUvIslands(working);
  let touchedCount = 0;

  for (const isl of islands) {
    if (hasSelection && !isl.faceIds.some((fid) => selectedFaceIds!.has(fid))) {
      continue;
    }
    if (isl.nodes.length < 3) continue;
    touchedCount++;

    // Map each node id to its current mutable UV position
    const nodeUv = new Map<number, [number, number]>();
    const nodePinned = new Map<number, boolean>();
    const cornerToNode = new Map<string, number>();

    let origCx = 0;
    let origCy = 0;
    for (const n of isl.nodes) {
      nodeUv.set(n.id, [n.u, n.v]);
      nodePinned.set(n.id, pinBoundary && n.isBoundary);
      origCx += n.u;
      origCy += n.v;
      for (const c of n.corners) {
        cornerToNode.set(`${c.faceId}:${c.cornerIdx}`, n.id);
      }
    }
    origCx /= isl.nodes.length;
    origCy /= isl.nodes.length;

    if (mode === 'laplacian') {
      // Smooth interior nodes toward the average of their UV-edge neighbors
      const neighbors = new Map<number, Set<number>>();
      for (const n of isl.nodes) neighbors.set(n.id, new Set());
      for (const fid of isl.faceIds) {
        const f = faceById.get(fid);
        if (!f) continue;
        const len = f.vertIds.length;
        for (let i = 0; i < len; i++) {
          const a = cornerToNode.get(`${fid}:${i}`);
          const b = cornerToNode.get(`${fid}:${(i + 1) % len}`);
          if (a === undefined || b === undefined || a === b) continue;
          neighbors.get(a)!.add(b);
          neighbors.get(b)!.add(a);
        }
      }

      const step = strength * 0.5;
      for (let iter = 0; iter < iterations; iter++) {
        const nextPos = new Map<number, [number, number]>();
        for (const n of isl.nodes) {
          if (nodePinned.get(n.id)) continue;
          const nbs = neighbors.get(n.id);
          if (!nbs || nbs.size === 0) continue;
          let sx = 0;
          let sy = 0;
          for (const nbId of nbs) {
            const p = nodeUv.get(nbId)!;
            sx += p[0];
            sy += p[1];
          }
          const cur = nodeUv.get(n.id)!;
          const tx = sx / nbs.size;
          const ty = sy / nbs.size;
          nextPos.set(n.id, [cur[0] + (tx - cur[0]) * step, cur[1] + (ty - cur[1]) * step]);
        }
        for (const [nid, p] of nextPos.entries()) {
          nodeUv.set(nid, p);
        }
      }
    } else {
      // Preserve-shape spring relax: match 3D edge & quad-diagonal ratios at the island's current UV scale
      let area3D = 0;
      let area2D = 0;
      for (const fid of isl.faceIds) {
        const f = faceById.get(fid);
        if (!f || !f.uvs) continue;
        area3D += computePolygonArea3D(f, vertMap);
        area2D += Math.abs(computePolygonSignedArea2D(f.uvs));
      }
      const scale3To2 = area3D > 1e-6 && area2D > 1e-6 ? Math.sqrt(area2D / area3D) : 1;

      const constraints: { a: number; b: number; restLen: number; weight: number }[] = [];
      const seen = new Set<string>();
      const addConstraint = (fid: number, iA: number, iB: number, weight: number) => {
        const nA = cornerToNode.get(`${fid}:${iA}`);
        const nB = cornerToNode.get(`${fid}:${iB}`);
        if (nA === undefined || nB === undefined || nA === nB) return;
        const key = nA < nB ? `${nA}:${nB}` : `${nB}:${nA}`;
        if (seen.has(key)) return;
        const f = faceById.get(fid)!;
        const pA = vertMap.get(f.vertIds[iA])?.pos;
        const pB = vertMap.get(f.vertIds[iB])?.pos;
        if (!pA || !pB) return;
        const restLen = dist3(pA, pB) * scale3To2;
        if (restLen < 1e-6) return;
        seen.add(key);
        constraints.push({ a: nA, b: nB, restLen, weight });
      };

      for (const fid of isl.faceIds) {
        const f = faceById.get(fid);
        if (!f) continue;
        const len = f.vertIds.length;
        for (let i = 0; i < len; i++) {
          addConstraint(fid, i, (i + 1) % len, 1.0);
        }
        if (len >= 4) {
          addConstraint(fid, 0, 2, 0.7);
          addConstraint(fid, 1, 3, 0.7);
        }
      }

      for (let iter = 0; iter < iterations; iter++) {
        const stiffness = strength * 0.55 * (1 - iter / (iterations * 1.45));
        for (let ci = 0; ci < constraints.length; ci++) {
          const c = constraints[ci];
          const uA = nodeUv.get(c.a)!;
          const uB = nodeUv.get(c.b)!;
          const pinA = Boolean(nodePinned.get(c.a));
          const pinB = Boolean(nodePinned.get(c.b));
          if (pinA && pinB) continue;
          const dx = uB[0] - uA[0];
          const dy = uB[1] - uA[1];
          const curLen = Math.hypot(dx, dy);
          if (curLen < 1e-7) continue;
          const err = ((curLen - c.restLen) / curLen) * stiffness * c.weight;
          if (!pinA && !pinB) {
            uA[0] += dx * err * 0.5;
            uA[1] += dy * err * 0.5;
            uB[0] -= dx * err * 0.5;
            uB[1] -= dy * err * 0.5;
          } else if (!pinA) {
            uA[0] += dx * err;
            uA[1] += dy * err;
          } else {
            uB[0] -= dx * err;
            uB[1] -= dy * err;
          }
        }
      }
    }

    // Re-center island on its original centroid so Relax doesn't drift off the texture
    let newCx = 0;
    let newCy = 0;
    for (const n of isl.nodes) {
      const p = nodeUv.get(n.id)!;
      newCx += p[0];
      newCy += p[1];
    }
    newCx /= isl.nodes.length;
    newCy /= isl.nodes.length;
    const shiftU = origCx - newCx;
    const shiftV = origCy - newCy;

    for (const n of isl.nodes) {
      const p = nodeUv.get(n.id)!;
      const finalU = Number.isFinite(p[0] + shiftU) ? p[0] + shiftU : n.u;
      const finalV = Number.isFinite(p[1] + shiftV) ? p[1] + shiftV : n.v;
      for (const c of n.corners) {
        const f = faceById.get(c.faceId);
        if (f && f.uvs && f.uvs[c.cornerIdx]) {
          f.uvs[c.cornerIdx] = [finalU, finalV];
        }
      }
    }
  }

  return { mesh: working, islandCount: touchedCount };
}

export interface RepackUvOptions {
  padding?: number;
  normalizeTexelDensity?: boolean;
  allowRotate?: boolean;
}

/**
 * Repacks existing UV islands neatly into [padding, 1 - padding] without re-unwrapping them.
 * Preserves manual UV edits and Relax UV results.
 */
export function repackUvMesh(
  mesh: MeshData,
  options: RepackUvOptions = {}
): { mesh: MeshData; islandCount: number } {
  const padding = options.padding ?? 0.02;
  const normalizeTexelDensity = options.normalizeTexelDensity ?? true;
  const allowRotate = options.allowRotate ?? true;

  const working = cloneMeshData(mesh);
  if (!hasValidUVs(working)) return { mesh: working, islandCount: 0 };

  const vertMap = getVertMap(working);
  const faceById = new Map<number, MeshFace>();
  for (const f of working.faces) faceById.set(f.id, f);

  const uvIslands = extractUvIslands(working);
  if (uvIslands.length === 0) return { mesh: working, islandCount: 0 };

  const packedInputs: UnwrappedIsland[] = [];
  for (const isl of uvIslands) {
    let rawUVs = new Map<number, [number, number][]>();
    let area3D = 0;
    let area2D = 0;
    for (const fid of isl.faceIds) {
      const f = faceById.get(fid)!;
      const coords = f.uvs!.map(([u, v]): [number, number] => [u, v]);
      rawUVs.set(fid, coords);
      area3D += computePolygonArea3D(f, vertMap);
      area2D += Math.abs(computePolygonSignedArea2D(coords));
    }

    if (normalizeTexelDensity && area3D > 1e-6 && area2D > 1e-6) {
      const texelFactor = Math.sqrt(area3D / area2D);
      const scaled = new Map<number, [number, number][]>();
      for (const [fid, coords] of rawUVs.entries()) {
        scaled.set(
          fid,
          coords.map(([u, v]) => [u * texelFactor, v * texelFactor])
        );
      }
      rawUVs = scaled;
    }

    if (allowRotate) {
      let bestAngle = 0;
      let bestScore = Infinity;
      for (let deg = 0; deg < 180; deg += 15) {
        const theta = (deg * Math.PI) / 180;
        const b = computeBoundsForAngle(rawUVs, theta);
        const axisBonus = deg === 0 ? 0.998 : deg === 90 ? 0.999 : 1;
        const score = b.width * b.height * axisBonus;
        if (score < bestScore) {
          bestScore = score;
          bestAngle = theta;
        }
      }
      if (bestAngle !== 0) {
        const c = Math.cos(bestAngle);
        const s = Math.sin(bestAngle);
        const rotated = new Map<number, [number, number][]>();
        for (const [fid, coords] of rawUVs.entries()) {
          rotated.set(
            fid,
            coords.map(([u, v]) => [u * c - v * s, u * s + v * c])
          );
        }
        rawUVs = rotated;
      }
    }

    const bounds = computeBoundsForAngle(rawUVs, 0);
    packedInputs.push({
      faceIds: isl.faceIds,
      rawUVs,
      minU: bounds.minU,
      minV: bounds.minV,
      width: bounds.width,
      height: bounds.height,
    });
  }

  packIslandsShelf(packedInputs, padding, { allowRotate, centerSingle: true });

  for (const isl of packedInputs) {
    for (const fid of isl.faceIds) {
      const f = faceById.get(fid);
      const coords = isl.rawUVs.get(fid);
      if (f && coords) f.uvs = coords;
    }
  }

  return { mesh: working, islandCount: packedInputs.length };
}

/**
 * Applies a quick transform (rotate 90°, flip U/V, center) around the bounding box center
 * of the specified UV faces (or all faces if none specified).
 */
export function transformUvFaces(
  mesh: MeshData,
  action: 'rotate90' | 'rotateNeg90' | 'flipU' | 'flipV' | 'center',
  selectedFaceIds?: Set<number>
): MeshData {
  const working = cloneMeshData(mesh);
  if (!hasValidUVs(working)) return working;
  const hasSelection = Boolean(selectedFaceIds && selectedFaceIds.size > 0);
  const targets = working.faces.filter((f) => !hasSelection || selectedFaceIds!.has(f.id));
  if (targets.length === 0) return working;

  let minU = Infinity;
  let minV = Infinity;
  let maxU = -Infinity;
  let maxV = -Infinity;
  for (const f of targets) {
    for (const [u, v] of f.uvs!) {
      if (u < minU) minU = u;
      if (u > maxU) maxU = u;
      if (v < minV) minV = v;
      if (v > maxV) maxV = v;
    }
  }
  const cu = (minU + maxU) * 0.5;
  const cv = (minV + maxV) * 0.5;

  for (const f of targets) {
    f.uvs = f.uvs!.map(([u, v]): [number, number] => {
      const du = u - cu;
      const dv = v - cv;
      if (action === 'rotate90') return [cu + dv, cv - du];
      if (action === 'rotateNeg90') return [cu - dv, cv + du];
      if (action === 'flipU') return [cu - du, v];
      if (action === 'flipV') return [u, cv - dv];
      return [du + 0.5, dv + 0.5];
    });
  }
  return working;
}

/**
 * UV unwrap supporting explicit Mark Seam edges (from Edge Groups) + improved
 * angle-based automatic seams, rigid BFS unfolding, edge-length relaxation,
 * uniform 3D texel density normalization, minimum-box orientation, and shelf packing.
 */
export function autoUnwrapMesh(
  mesh: MeshData,
  angleThresholdDegOrOptions: number | AutoUnwrapOptions = 58,
  paddingArg = 0.02
): { mesh: MeshData; islandCount: number } {
  const options: AutoUnwrapOptions =
    typeof angleThresholdDegOrOptions === 'number'
      ? { angleThresholdDeg: angleThresholdDegOrOptions, padding: paddingArg }
      : angleThresholdDegOrOptions;

  const angleThresholdDeg = options.angleThresholdDeg ?? 58;
  const padding = options.padding ?? 0.02;
  const seamEdgeKeys = options.seamEdgeKeys;
  const strictSeamOnly = Boolean(options.strictSeamOnly);
  const hasExplicitSeams = Boolean(seamEdgeKeys && seamEdgeKeys.size > 0);
  const respectOnlySeams = strictSeamOnly || hasExplicitSeams;

  const working = cloneMeshData(mesh);
  if (working.faces.length === 0) {
    return { mesh: working, islandCount: 0 };
  }

  const vertMap = getVertMap(working);
  const edgeMap = getEdgeMap(working);
  const faceById = new Map<number, MeshFace>();
  const faceNormals = new Map<number, Vec3>();

  for (const f of working.faces) {
    faceById.set(f.id, f);
    faceNormals.set(f.id, computeFaceNormal(f, vertMap));
  }

  // Build face adjacency graph recording the shared edge key and endpoints
  const faceAdj = new Map<
    number,
    { nbId: number; ek: EdgeKey; a: number; b: number }[]
  >();
  for (const f of working.faces) faceAdj.set(f.id, []);

  for (const f of working.faces) {
    const n = f.vertIds.length;
    for (let i = 0; i < n; i++) {
      const a = f.vertIds[i];
      const b = f.vertIds[(i + 1) % n];
      const ek = makeEdgeKey(a, b);
      if (hasExplicitSeams && seamEdgeKeys!.has(ek)) continue;
      const eInfo = edgeMap.get(ek);
      if (!eInfo || eInfo.faceIds.length !== 2) continue;
      for (const otherId of eInfo.faceIds) {
        if (otherId !== f.id) {
          faceAdj.get(f.id)!.push({ nbId: otherId, ek, a, b });
        }
      }
    }
  }

  const cosThreshold = Math.cos((angleThresholdDeg * Math.PI) / 180);
  const visited = new Set<number>();
  const islands: UnwrappedIsland[] = [];

  for (const startFace of working.faces) {
    if (visited.has(startFace.id)) continue;

    const queue: number[] = [startFace.id];
    visited.add(startFace.id);
    const islandFaceIds: number[] = [];
    const islandFaceSet = new Set<number>([startFace.id]);
    const seedNormal = faceNormals.get(startFace.id)!;
    let avgNormal: Vec3 = [0, 0, 0];

    while (queue.length > 0) {
      const fid = queue.shift()!;
      islandFaceIds.push(fid);
      const fn = faceNormals.get(fid)!;
      avgNormal = addVec(avgNormal, fn);

      for (const link of faceAdj.get(fid) ?? []) {
        if (visited.has(link.nbId)) continue;
        if (respectOnlySeams) {
          visited.add(link.nbId);
          islandFaceSet.add(link.nbId);
          queue.push(link.nbId);
        } else {
          const nbNorm = faceNormals.get(link.nbId)!;
          if (dotVec(fn, nbNorm) >= cosThreshold && dotVec(seedNormal, nbNorm) >= 0.05) {
            visited.add(link.nbId);
            islandFaceSet.add(link.nbId);
            queue.push(link.nbId);
          }
        }
      }
    }

    const islandAdj = new Map<
      number,
      { nbId: number; ek: EdgeKey; a: number; b: number }[]
    >();
    for (const fid of islandFaceIds) {
      islandAdj.set(
        fid,
        (faceAdj.get(fid) ?? []).filter((link) => islandFaceSet.has(link.nbId))
      );
    }

    let rawUVs = unfoldIsland(
      islandFaceIds,
      faceById,
      faceNormals,
      vertMap,
      islandAdj,
      avgNormal,
      strictSeamOnly
    );

    let area3D = 0;
    let area2D = 0;
    for (const fid of islandFaceIds) {
      const f = faceById.get(fid)!;
      area3D += computePolygonArea3D(f, vertMap);
      const coords = rawUVs.get(fid);
      if (coords) area2D += Math.abs(computePolygonSignedArea2D(coords));
    }
    if (area3D > 1e-6 && area2D > 1e-6) {
      const texelFactor = Math.sqrt(area3D / area2D);
      for (const [fid, coords] of rawUVs.entries()) {
        rawUVs.set(
          fid,
          coords.map(([u, v]) => [u * texelFactor, v * texelFactor])
        );
      }
    }

    let bestAngle = 0;
    let bestScore = Infinity;
    for (let deg = 0; deg < 180; deg += 15) {
      const theta = (deg * Math.PI) / 180;
      const b = computeBoundsForAngle(rawUVs, theta);
      const axisBonus = deg === 0 ? 0.998 : deg === 90 ? 0.999 : 1;
      const score = b.width * b.height * axisBonus;
      if (score < bestScore) {
        bestScore = score;
        bestAngle = theta;
      }
    }

    if (bestAngle !== 0) {
      const c = Math.cos(bestAngle);
      const s = Math.sin(bestAngle);
      const rotated = new Map<number, [number, number][]>();
      for (const [fid, coords] of rawUVs.entries()) {
        rotated.set(
          fid,
          coords.map(([u, v]) => [u * c - v * s, u * s + v * c])
        );
      }
      rawUVs = rotated;
    }
    const bounds = computeBoundsForAngle(rawUVs, 0);

    islands.push({
      faceIds: islandFaceIds,
      rawUVs,
      minU: bounds.minU,
      minV: bounds.minV,
      width: bounds.width,
      height: bounds.height,
    });
  }

  packIslandsShelf(islands, padding, { allowRotate: true, centerSingle: true });

  for (const isl of islands) {
    for (const fid of isl.faceIds) {
      const f = faceById.get(fid)!;
      f.uvs = isl.rawUVs.get(fid)!;
    }
  }

  return { mesh: working, islandCount: islands.length };
}
