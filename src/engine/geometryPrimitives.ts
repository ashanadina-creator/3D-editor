import { MeshData, MeshFace, MeshVertex, Vec3 } from './types';

// ---------- Deterministic PRNG & Vector helpers ----------

export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

export function add3(a: Vec3, b: Vec3): Vec3 {
  return [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
}

export function sub3(a: Vec3, b: Vec3): Vec3 {
  return [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
}

export function scale3(a: Vec3, s: number): Vec3 {
  return [a[0] * s, a[1] * s, a[2] * s];
}

export function dot3(a: Vec3, b: Vec3): number {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

export function cross3(a: Vec3, b: Vec3): Vec3 {
  return [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
  ];
}

export function len3(a: Vec3): number {
  return Math.sqrt(a[0] * a[0] + a[1] * a[1] + a[2] * a[2]);
}

export function norm3(a: Vec3): Vec3 {
  const l = len3(a);
  return l > 1e-6 ? [a[0] / l, a[1] / l, a[2] / l] : [0, 1, 0];
}

// ---------- Mesh Builder ----------

export interface MeshBuilder {
  vertices: MeshVertex[];
  faces: MeshFace[];
  nextVertId: number;
  nextFaceId: number;
  addVert: (pos: Vec3, path: number, river: number, cavity: number) => number;
  getVertPos: (id: number) => Vec3;
  addFace: (vertIds: number[], uvs?: [number, number][]) => number;
  removeFace: (faceId: number) => void;
  isFaceRemoved: (faceId: number) => boolean;
  build: () => MeshData;
}

export function createEmptyMesh(): MeshData {
  return { vertices: [], faces: [], nextVertId: 1, nextFaceId: 1 };
}

export function createMeshBuilder(): MeshBuilder {
  const vertices: MeshVertex[] = [];
  const faces: MeshFace[] = [];
  const removedFaceIds = new Set<number>();
  let nextVertId = 1;
  let nextFaceId = 1;
  return {
    vertices,
    faces,
    get nextVertId() {
      return nextVertId;
    },
    get nextFaceId() {
      return nextFaceId;
    },
    addVert(pos, path, river, cavity) {
      const id = nextVertId++;
      vertices.push({
        id,
        pos,
        attrs: {
          path: clamp01(path),
          river: clamp01(river),
          cavity: clamp01(cavity),
        },
      });
      return id;
    },
    getVertPos(id) {
      return vertices[id - 1].pos;
    },
    addFace(vertIds, uvs) {
      const id = nextFaceId++;
      faces.push({
        id,
        vertIds,
        ...(uvs ? { uvs } : {}),
      });
      return id;
    },
    removeFace(faceId) {
      removedFaceIds.add(faceId);
    },
    isFaceRemoved(faceId) {
      return removedFaceIds.has(faceId);
    },
    build() {
      return {
        vertices,
        faces: removedFaceIds.size > 0 ? faces.filter((f) => !removedFaceIds.has(f.id)) : faces,
        nextVertId,
        nextFaceId,
      };
    },
  };
}

export function mergeMeshData(a: MeshData, b: MeshData): MeshData {
  if (a.vertices.length === 0) return b;
  if (b.vertices.length === 0) return a;
  const offset = a.nextVertId - 1;
  const fOffset = a.nextFaceId - 1;
  return {
    vertices: [
      ...a.vertices,
      ...b.vertices.map((v) => ({
        ...v,
        id: v.id + offset,
        ...(v.attrs ? { attrs: { ...v.attrs } } : {}),
      })),
    ],
    faces: [
      ...a.faces,
      ...b.faces.map((f) => ({
        ...f,
        id: f.id + fOffset,
        vertIds: f.vertIds.map((vid) => vid + offset),
        ...(f.uvs ? { uvs: f.uvs.map((uv) => [uv[0], uv[1]] as [number, number]) } : {}),
      })),
    ],
    nextVertId: offset + b.nextVertId,
    nextFaceId: fOffset + b.nextFaceId,
  };
}

export function transformMeshData(
  mesh: MeshData,
  location: [number, number, number] = [0, 0, 0],
  rotationDeg: [number, number, number] = [0, 0, 0],
  scale: [number, number, number] = [1, 1, 1]
): MeshData {
  if (mesh.vertices.length === 0) return mesh;
  const rx = (rotationDeg[0] * Math.PI) / 180;
  const ry = (rotationDeg[1] * Math.PI) / 180;
  const rz = (rotationDeg[2] * Math.PI) / 180;
  const isIdentity =
    location[0] === 0 &&
    location[1] === 0 &&
    location[2] === 0 &&
    rx === 0 &&
    ry === 0 &&
    rz === 0 &&
    scale[0] === 1 &&
    scale[1] === 1 &&
    scale[2] === 1;
  if (isIdentity) return mesh;

  const cx = Math.cos(rx), sx = Math.sin(rx);
  const cy = Math.cos(ry), sy = Math.sin(ry);
  const cz = Math.cos(rz), sz = Math.sin(rz);

  const vertices = mesh.vertices.map((v) => {
    let x = v.pos[0] * scale[0];
    let y = v.pos[1] * scale[1];
    let z = v.pos[2] * scale[2];
    // Euler XYZ
    if (rx !== 0) {
      const y1 = y * cx - z * sx;
      const z1 = y * sx + z * cx;
      y = y1;
      z = z1;
    }
    if (ry !== 0) {
      const x1 = x * cy + z * sy;
      const z1 = -x * sy + z * cy;
      x = x1;
      z = z1;
    }
    if (rz !== 0) {
      const x1 = x * cz - y * sz;
      const y1 = x * sz + y * cz;
      x = x1;
      y = y1;
    }
    return {
      ...v,
      pos: [x + location[0], y + location[1], z + location[2]] as Vec3,
      ...(v.attrs ? { attrs: { ...v.attrs } } : {}),
    };
  });

  // Flip face winding if negative determinant scale
  const flip = scale[0] * scale[1] * scale[2] < 0;
  const faces = flip
    ? mesh.faces.map((f) => ({
        ...f,
        vertIds: [...f.vertIds].reverse(),
        ...(f.uvs ? { uvs: [...f.uvs].reverse() } : {}),
      }))
    : mesh.faces;

  return { ...mesh, vertices, faces };
}

// ---------- Tube & Welded Boolean-Cut + DP Bridge Collar ----------

export interface TubeFaceSocket {
  faceId: number;
  /** CCW outward winding matching addBranchTube quads: [r0[sn], r0[s], r1[s], r1[sn]]. */
  vertIds: number[];
  center: Vec3;
  normal: Vec3;
  claimed: boolean;
  ringIndex: number;
}

export interface TubeHandle {
  points: Vec3[];
  radii: number[];
  baseRing: number[];
  tipRing: number[];
  sockets: TubeFaceSocket[];
  sides: number;
  vUnitsPerMeter: number;
}

function computeQuadCenterAndNormal(mb: MeshBuilder, vertIds: number[]): { center: Vec3; normal: Vec3 } {
  let cx = 0;
  let cy = 0;
  let cz = 0;
  for (const id of vertIds) {
    const p = mb.getVertPos(id);
    cx += p[0];
    cy += p[1];
    cz += p[2];
  }
  const inv = 1 / vertIds.length;
  const center: Vec3 = [cx * inv, cy * inv, cz * inv];
  let nx = 0;
  let ny = 0;
  let nz = 0;
  for (let i = 0; i < vertIds.length; i++) {
    const a = mb.getVertPos(vertIds[i]);
    const b = mb.getVertPos(vertIds[(i + 1) % vertIds.length]);
    nx += (a[1] - b[1]) * (a[2] + b[2]);
    ny += (a[2] - b[2]) * (a[0] + b[0]);
    nz += (a[0] - b[0]) * (a[1] + b[1]);
  }
  return { center, normal: norm3([nx, ny, nz]) };
}

export function addBottomCap(mb: MeshBuilder, botRing: number[], centerPos: Vec3, cavity = 0.2) {
  const botCenter = mb.addVert(centerPos, 0, 0, clamp01(cavity * 0.8));
  const sides = botRing.length;
  for (let s = 0; s < sides; s++) {
    const sn = (s + 1) % sides;
    const u0 = s / sides;
    const u1 = (s + 1) / sides;
    mb.addFace(
      [botRing[s], botRing[sn], botCenter],
      [
        [u0, 0],
        [u1, 0],
        [(u0 + u1) * 0.5, -0.08],
      ]
    );
  }
}

/**
 * Sweeps a tapered cylindrical tube along a polyline with parallel-transport framing,
 * consistent outward CCW normals, arc-length UVs, and recorded socket quad faces
 * so child branches and roots can be Boolean-cut and welded directly into this tube.
 */
export function addBranchTube(
  mb: MeshBuilder,
  points: Vec3[],
  radii: number[],
  sides: number,
  cavityStart = 0.25,
  cavityEnd = 0.78,
  capBottom = false
): TubeHandle | null {
  if (points.length < 2) return null;
  const ringCount = points.length;
  const rings: number[][] = [];
  let prevTangent = norm3(sub3(points[1], points[0]));
  const refUp: Vec3 = Math.abs(prevTangent[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0];
  let right = norm3(cross3(prevTangent, refUp));
  let forward = norm3(cross3(right, prevTangent));

  for (let i = 0; i < ringCount; i++) {
    const t = i / (ringCount - 1);
    const tangent =
      i === 0
        ? norm3(sub3(points[1], points[0]))
        : i === ringCount - 1
        ? norm3(sub3(points[i], points[i - 1]))
        : norm3(sub3(points[i + 1], points[i - 1]));

    const axis = cross3(prevTangent, tangent);
    const axisLen = len3(axis);
    if (axisLen > 1e-4) {
      const k = scale3(axis, 1 / axisLen);
      const angle = Math.acos(Math.max(-1, Math.min(1, dot3(prevTangent, tangent))));
      const c = Math.cos(angle);
      const s = Math.sin(angle);
      right = norm3(
        add3(add3(scale3(right, c), scale3(cross3(k, right), s)), scale3(k, dot3(k, right) * (1 - c)))
      );
      forward = norm3(cross3(right, tangent));
    }
    prevTangent = tangent;

    const r = Math.max(0.012, radii[i]);
    const ring: number[] = [];
    const baseCav = cavityStart + (cavityEnd - cavityStart) * t;
    for (let s = 0; s < sides; s++) {
      const ang = (s / sides) * Math.PI * 2;
      const dir = add3(scale3(right, Math.cos(ang)), scale3(forward, Math.sin(ang)));
      const p = add3(points[i], scale3(dir, r));
      const sideCav = clamp01(baseCav + dir[1] * 0.14);
      ring.push(mb.addVert(p, 0, 0, sideCav));
    }
    rings.push(ring);
  }

  const arcLens: number[] = [0];
  let radiusSum = 0;
  for (let i = 0; i < ringCount; i++) {
    radiusSum += Math.max(0.012, radii[i]);
    if (i > 0) {
      arcLens.push(arcLens[i - 1] + len3(sub3(points[i], points[i - 1])));
    }
  }
  const avgCircumference = Math.max(0.22, (radiusSum / ringCount) * Math.PI * 2);
  const vUnitsPerMeter = 1 / avgCircumference;

  const sockets: TubeFaceSocket[] = [];
  for (let i = 0; i < ringCount - 1; i++) {
    const r0 = rings[i];
    const r1 = rings[i + 1];
    const v0 = arcLens[i] * vUnitsPerMeter;
    const v1 = arcLens[i + 1] * vUnitsPerMeter;
    for (let s = 0; s < sides; s++) {
      const sn = (s + 1) % sides;
      const u0 = s / sides;
      const u1 = (s + 1) / sides;
      const vertIds = [r0[sn], r0[s], r1[s], r1[sn]];
      const faceId = mb.addFace(vertIds, [
        [u1, v0],
        [u0, v0],
        [u0, v1],
        [u1, v1],
      ]);
      const { center, normal } = computeQuadCenterAndNormal(mb, vertIds);
      sockets.push({ faceId, vertIds, center, normal, claimed: false, ringIndex: i });
    }
  }

  const topRing = rings[ringCount - 1];
  const vEnd = arcLens[ringCount - 1] * vUnitsPerMeter;
  const tipCenter = mb.addVert(points[ringCount - 1], 0, 0, clamp01(cavityEnd + 0.08));
  for (let s = 0; s < sides; s++) {
    const sn = (s + 1) % sides;
    const u0 = s / sides;
    const u1 = (s + 1) / sides;
    mb.addFace(
      [topRing[sn], topRing[s], tipCenter],
      [
        [u1, vEnd],
        [u0, vEnd],
        [(u0 + u1) * 0.5, vEnd + 0.08],
      ]
    );
  }

  if (capBottom) {
    addBottomCap(mb, rings[0], points[0], cavityStart);
  }

  return {
    points,
    radii,
    baseRing: rings[0],
    tipRing: topRing,
    sockets,
    sides,
    vUnitsPerMeter,
  };
}

function distToParentTubeSurface(pos: Vec3, parent: TubeHandle): { signedDist: number; closest: Vec3; radius: number } {
  let bestDist = Infinity;
  let bestClosest: Vec3 = parent.points[0];
  let bestRadius = parent.radii[0];
  for (let i = 0; i < parent.points.length - 1; i++) {
    const a = parent.points[i];
    const b = parent.points[i + 1];
    const ab = sub3(b, a);
    const abLenSq = dot3(ab, ab);
    const t = abLenSq > 1e-8 ? clamp01(dot3(sub3(pos, a), ab) / abLenSq) : 0;
    const q = add3(a, scale3(ab, t));
    const r = parent.radii[i] + (parent.radii[i + 1] - parent.radii[i]) * t;
    const d = len3(sub3(pos, q)) - r;
    if (d < bestDist) {
      bestDist = d;
      bestClosest = q;
      bestRadius = r;
    }
  }
  return { signedDist: bestDist, closest: bestClosest, radius: bestRadius };
}

export function booleanCutBranchAgainstParent(
  points: Vec3[],
  radii: number[],
  parent: TubeHandle,
  collarClearanceScale = 0.42
): { points: Vec3[]; radii: number[] } {
  if (points.length < 2) return { points, radii };
  const sampleCount = 24;
  const totalSegs = points.length - 1;
  const sampleAt = (u: number): { pos: Vec3; rad: number } => {
    const f = clamp01(u) * totalSegs;
    const i0 = Math.min(totalSegs - 1, Math.floor(f));
    const t = f - i0;
    return {
      pos: [
        points[i0][0] + (points[i0 + 1][0] - points[i0][0]) * t,
        points[i0][1] + (points[i0 + 1][1] - points[i0][1]) * t,
        points[i0][2] + (points[i0 + 1][2] - points[i0][2]) * t,
      ],
      rad: radii[i0] + (radii[i0 + 1] - radii[i0]) * t,
    };
  };

  let exitU = -1;
  for (let s = 0; s <= sampleCount; s++) {
    const u = s / sampleCount;
    const sample = sampleAt(u);
    const clearance = Math.max(0.018, sample.rad * collarClearanceScale);
    if (distToParentTubeSurface(sample.pos, parent).signedDist > clearance) {
      exitU = u;
      break;
    }
  }

  if (exitU < 0) {
    const dir = norm3(sub3(points[points.length - 1], points[0]));
    const surf = distToParentTubeSurface(points[0], parent);
    const startDist = Math.max(0.05, surf.radius + Math.max(0.02, radii[0] * collarClearanceScale));
    const start = add3(surf.closest, scale3(dir, startDist));
    const stubLen = Math.max(0.18, radii[0] * 2.2);
    return {
      points: [start, add3(start, scale3(dir, stubLen * 0.5)), add3(start, scale3(dir, stubLen))],
      radii: [radii[0] * 1.12, radii[0] * 0.72, radii[0] * 0.38],
    };
  }

  let hi = exitU;
  let lo = Math.max(0, exitU - 1 / sampleCount);
  if (exitU > 0) {
    for (let it = 0; it < 6; it++) {
      const mid = (lo + hi) * 0.5;
      const sample = sampleAt(mid);
      const clearance = Math.max(0.018, sample.rad * collarClearanceScale);
      if (distToParentTubeSurface(sample.pos, parent).signedDist > clearance) {
        hi = mid;
      } else {
        lo = mid;
      }
    }
  }

  const cutStart = sampleAt(hi);
  const outPts: Vec3[] = [cutStart.pos];
  const outRads: number[] = [cutStart.rad * 1.14];
  const firstIdxAfter = Math.floor(hi * totalSegs) + 1;
  for (let i = firstIdxAfter; i < points.length; i++) {
    outPts.push(points[i]);
    outRads.push(radii[i]);
  }
  if (outPts.length < 2) {
    const dir = norm3(sub3(points[points.length - 1], points[0]));
    const len = Math.max(0.14, cutStart.rad * 2.0);
    outPts.push(add3(cutStart.pos, scale3(dir, len)));
    outRads.push(Math.max(0.012, cutStart.rad * 0.45));
  }
  while (outPts.length < 4) {
    const newPts: Vec3[] = [outPts[0]];
    const newRads: number[] = [outRads[0]];
    for (let i = 0; i < outPts.length - 1; i++) {
      newPts.push([
        (outPts[i][0] + outPts[i + 1][0]) * 0.5,
        (outPts[i][1] + outPts[i + 1][1]) * 0.5,
        (outPts[i][2] + outPts[i + 1][2]) * 0.5,
      ]);
      newRads.push((outRads[i] + outRads[i + 1]) * 0.5);
      newPts.push(outPts[i + 1]);
      newRads.push(outRads[i + 1]);
    }
    outPts.splice(0, outPts.length, ...newPts);
    outRads.splice(0, outRads.length, ...newRads);
  }
  return { points: outPts, radii: outRads };
}

function findBestSocketFace(
  mb: MeshBuilder,
  parent: TubeHandle,
  cutStart: Vec3,
  exitDir: Vec3
): TubeFaceSocket | null {
  let best: TubeFaceSocket | null = null;
  let bestScore = Infinity;
  for (const s of parent.sockets) {
    if (s.claimed || mb.isFaceRemoved(s.faceId)) continue;
    const toBranch = sub3(cutStart, s.center);
    const dist = len3(toBranch);
    const alignDir = dot3(s.normal, exitDir);
    const sideFacing = dist > 1e-5 ? dot3(s.normal, scale3(toBranch, 1 / dist)) : 1;
    const score = dist - Math.max(-0.5, alignDir) * 0.35 - Math.max(-0.5, sideFacing) * 0.25;
    if (score < bestScore) {
      bestScore = score;
      best = s;
    }
  }
  return best;
}

function bridgeSocketToChildRing(
  mb: MeshBuilder,
  socket: TubeFaceSocket,
  child: TubeHandle
): void {
  const pLoop = socket.vertIds;
  const M = pLoop.length;
  const S = child.baseRing.length;
  if (M < 3 || S < 3) return;

  const cBaseRev: number[] = [];
  const cBaseU: number[] = [];
  for (let k = 0; k < S; k++) {
    const srcIdx = (S - k) % S;
    cBaseRev.push(child.baseRing[srcIdx]);
    cBaseU.push(k === 0 ? 1 : (S - k) / S);
  }

  let bestShift = 0;
  let bestShiftCost = Infinity;
  for (let shift = 0; shift < S; shift++) {
    let cost = 0;
    for (let i = 0; i < M; i++) {
      const cIdx = (shift + Math.round((i / M) * S)) % S;
      cost += len3(sub3(mb.getVertPos(pLoop[i]), mb.getVertPos(cBaseRev[cIdx])));
    }
    if (cost < bestShiftCost) {
      bestShiftCost = cost;
      bestShift = shift;
    }
  }

  const cLoop: number[] = [];
  const cU: number[] = [];
  for (let j = 0; j < S; j++) {
    const idx = (bestShift + j) % S;
    cLoop.push(cBaseRev[idx]);
    cU.push(cBaseU[idx]);
  }

  const pAt = (i: number) => pLoop[i % M];
  const cAt = (j: number) => cLoop[j % S];
  const uAt = (j: number) => cU[j % S];

  const rows = M + 1;
  const cols = S + 1;
  const dp: number[][] = Array.from({ length: rows }, () => Array(cols).fill(Infinity));
  const choice: number[][] = Array.from({ length: rows }, () => Array(cols).fill(0));
  dp[0][0] = 0;
  const distPC = (i: number, j: number) => len3(sub3(mb.getVertPos(pAt(i)), mb.getVertPos(cAt(j))));

  for (let i = 0; i <= M; i++) {
    for (let j = 0; j <= S; j++) {
      const cur = dp[i][j];
      if (!Number.isFinite(cur)) continue;
      if (i < M && j < S) {
        const cost = cur + (distPC(i, j) + distPC(i + 1, j + 1)) * 0.5;
        if (cost < dp[i + 1][j + 1]) {
          dp[i + 1][j + 1] = cost;
          choice[i + 1][j + 1] = 1;
        }
      }
      if (i < M) {
        const cost = cur + (distPC(i, j) + distPC(i + 1, j)) * 0.58;
        if (cost < dp[i + 1][j]) {
          dp[i + 1][j] = cost;
          choice[i + 1][j] = 2;
        }
      }
      if (j < S) {
        const cost = cur + (distPC(i, j) + distPC(i, j + 1)) * 0.58;
        if (cost < dp[i][j + 1]) {
          dp[i][j + 1] = cost;
          choice[i][j + 1] = 3;
        }
      }
    }
  }

  mb.removeFace(socket.faceId);
  socket.claimed = true;

  const unwrapPair = (uA: number, uB: number): [number, number] => {
    if (uB - uA > 0.5) return [uA + 1, uB];
    if (uA - uB > 0.5) return [uA, uB + 1];
    return [uA, uB];
  };

  const collarV = -0.22;
  let ci = M;
  let cj = S;
  while (ci > 0 || cj > 0) {
    const ch = choice[ci][cj];
    if (ch === 1) {
      const i = ci - 1;
      const j = cj - 1;
      const [u0, u1] = unwrapPair(uAt(j), uAt(j + 1));
      mb.addFace(
        [pAt(i), pAt(i + 1), cAt(j + 1), cAt(j)],
        [
          [u0, collarV],
          [u1, collarV],
          [u1, 0],
          [u0, 0],
        ]
      );
      ci -= 1;
      cj -= 1;
    } else if (ch === 2) {
      const i = ci - 1;
      const u0 = uAt(cj);
      mb.addFace(
        [pAt(i), pAt(i + 1), cAt(cj)],
        [
          [u0, collarV],
          [u0 + 0.08, collarV],
          [u0, 0],
        ]
      );
      ci -= 1;
    } else {
      const j = cj - 1;
      const [u0, u1] = unwrapPair(uAt(j), uAt(j + 1));
      mb.addFace(
        [pAt(ci), cAt(j + 1), cAt(j)],
        [
          [(u0 + u1) * 0.5, collarV],
          [u1, 0],
          [u0, 0],
        ]
      );
      cj -= 1;
    }
  }
}

export function addWeldedBranchTube(
  mb: MeshBuilder,
  parent: TubeHandle,
  rawPoints: Vec3[],
  rawRadii: number[],
  sides: number,
  cavityStart = 0.28,
  cavityEnd = 0.78,
  collarClearanceScale = 0.42
): TubeHandle | null {
  const cut = booleanCutBranchAgainstParent(rawPoints, rawRadii, parent, collarClearanceScale);
  const exitDir = norm3(sub3(cut.points[1], cut.points[0]));
  const socket = findBestSocketFace(mb, parent, cut.points[0], exitDir);
  if (!socket) {
    return addBranchTube(mb, cut.points, cut.radii, sides, cavityStart, cavityEnd, true);
  }

  const planeOffset = dot3(sub3(cut.points[0], socket.center), socket.normal);
  const minClear = Math.max(0.025, cut.radii[0] * 0.35);
  if (planeOffset < minClear) {
    const push = scale3(socket.normal, minClear - planeOffset);
    cut.points[0] = add3(cut.points[0], push);
  }

  const child = addBranchTube(mb, cut.points, cut.radii, sides, cavityStart, cavityEnd, false);
  if (child) {
    bridgeSocketToChildRing(mb, socket, child);
  }
  return child;
}

// ---------- Foliage & Conifer Primitives ----------

export function addFoliageCluster(
  mb: MeshBuilder,
  center: Vec3,
  radiusX: number,
  radiusY: number,
  radiusZ: number,
  rand: () => number,
  sunBase: number,
  segments = 6,
  rings = 4
) {
  const ringIds: number[][] = [];
  const wobblePhase = rand() * Math.PI * 2;
  const topId = mb.addVert(
    [center[0], center[1] + radiusY * (0.94 + rand() * 0.14), center[2]],
    1,
    clamp01(sunBase + 0.36),
    0.96
  );

  for (let r = 1; r < rings; r++) {
    const phi = (r / rings) * Math.PI;
    const sinP = Math.sin(phi);
    const cosP = Math.cos(phi);
    const row: number[] = [];
    for (let s = 0; s < segments; s++) {
      const theta = (s / segments) * Math.PI * 2 + (r % 2) * (Math.PI / segments) * 0.5;
      const lobe = 0.86 + 0.24 * Math.sin(theta * 3 + wobblePhase + r * 1.1) * sinP + (rand() - 0.5) * 0.14;
      const px = center[0] + Math.cos(theta) * sinP * radiusX * lobe;
      const py = center[1] + cosP * radiusY * (cosP > 0 ? 1.02 : 0.82) * (0.92 + (rand() - 0.5) * 0.12);
      const pz = center[2] + Math.sin(theta) * sinP * radiusZ * lobe;
      const sun = clamp01(sunBase + cosP * 0.34 + (rand() - 0.5) * 0.12);
      const cav = clamp01(0.56 + cosP * 0.4);
      row.push(mb.addVert([px, py, pz], 1, sun, cav));
    }
    ringIds.push(row);
  }

  const botId = mb.addVert(
    [center[0], center[1] - radiusY * 0.72, center[2]],
    1,
    clamp01(sunBase - 0.28),
    0.26
  );

  const first = ringIds[0];
  for (let s = 0; s < segments; s++) {
    const sn = (s + 1) % segments;
    mb.addFace([topId, first[sn], first[s]]);
  }
  for (let r = 0; r < ringIds.length - 1; r++) {
    const a = ringIds[r];
    const b = ringIds[r + 1];
    for (let s = 0; s < segments; s++) {
      const sn = (s + 1) % segments;
      mb.addFace([a[s], a[sn], b[sn], b[s]]);
    }
  }
  const last = ringIds[ringIds.length - 1];
  for (let s = 0; s < segments; s++) {
    const sn = (s + 1) % segments;
    mb.addFace([last[s], last[sn], botId]);
  }
}

export function addPineTier(
  mb: MeshBuilder,
  center: Vec3,
  radius: number,
  height: number,
  droop: number,
  segments: number,
  rand: () => number,
  sunBase: number
) {
  const apex = mb.addVert([center[0], center[1] + height, center[2]], 1, clamp01(sunBase + 0.35), 0.94);
  const skirt: number[] = [];
  for (let s = 0; s < segments; s++) {
    const ang = (s / segments) * Math.PI * 2;
    const isTip = s % 2 === 0;
    const r = radius * (isTip ? 1.0 + rand() * 0.16 : 0.76 + rand() * 0.12);
    const yDrop = isTip ? -droop : -droop * 0.35;
    skirt.push(
      mb.addVert(
        [center[0] + Math.cos(ang) * r, center[1] + yDrop, center[2] + Math.sin(ang) * r],
        1,
        clamp01(sunBase + (isTip ? 0.14 : -0.18)),
        isTip ? 0.62 : 0.34
      )
    );
  }
  for (let s = 0; s < segments; s++) {
    const sn = (s + 1) % segments;
    mb.addFace([apex, skirt[sn], skirt[s]]);
  }
  const under = mb.addVert([center[0], center[1] - droop * 0.1, center[2]], 1, clamp01(sunBase - 0.3), 0.2);
  for (let s = 0; s < segments; s++) {
    const sn = (s + 1) % segments;
    mb.addFace([under, skirt[s], skirt[sn]]);
  }
}

export function addLeafCardTuft(
  mb: MeshBuilder,
  center: Vec3,
  size: number,
  rand: () => number,
  sunBase: number,
  droopDown = false
) {
  const count = 3;
  for (let i = 0; i < count; i++) {
    const yaw = (i / count) * Math.PI + rand() * 0.45;
    const cx = Math.cos(yaw);
    const cz = Math.sin(yaw);
    const nx = -cz;
    const nz = cx;
    const halfW = size * (droopDown ? 0.44 : 0.6);
    const cardH = size * (droopDown ? 1.32 : 1.08);
    const lean = droopDown ? (rand() - 0.5) * 0.16 : 0.24 + (rand() - 0.5) * 0.28;

    const off: Vec3 = [
      (rand() - 0.5) * size * 0.22,
      (rand() - 0.5) * size * 0.16,
      (rand() - 0.5) * size * 0.22,
    ];
    const root = add3(center, off);

    const yBase = droopDown ? root[1] + cardH * 0.12 : root[1] - cardH * 0.18;
    const yTip = droopDown ? root[1] - cardH * 0.88 : root[1] + cardH * 0.82;
    const tipShiftX = nx * cardH * lean * (i % 2 === 0 ? 1 : -1);
    const tipShiftZ = nz * cardH * lean * (i % 2 === 0 ? 1 : -1);

    const pBL: Vec3 = [root[0] - cx * halfW, yBase, root[2] - cz * halfW];
    const pBR: Vec3 = [root[0] + cx * halfW, yBase, root[2] + cz * halfW];
    const pTR: Vec3 = [root[0] + cx * halfW + tipShiftX, yTip, root[2] + cz * halfW + tipShiftZ];
    const pTL: Vec3 = [root[0] - cx * halfW + tipShiftX, yTip, root[2] - cz * halfW + tipShiftZ];

    const vBL = mb.addVert(pBL, 1, clamp01(sunBase + (droopDown ? 0.22 : -0.18)), droopDown ? 0.85 : 0.42);
    const vBR = mb.addVert(pBR, 1, clamp01(sunBase + (droopDown ? 0.2 : -0.14)), droopDown ? 0.82 : 0.45);
    const vTR = mb.addVert(pTR, 1, clamp01(sunBase + (droopDown ? -0.25 : 0.36)), droopDown ? 0.44 : 0.96);
    const vTL = mb.addVert(pTL, 1, clamp01(sunBase + (droopDown ? -0.22 : 0.34)), droopDown ? 0.46 : 0.94);

    mb.addFace(
      [vBL, vBR, vTR, vTL],
      [
        [0, 0],
        [1, 0],
        [1, 1],
        [0, 1],
      ]
    );
  }
}
