import {
  addVec,
  computeFaceNormal,
  crossVec,
  dotVec,
  getEdgeMap,
  getVertMap,
  normalizeVec,
} from './meshOps';
import { cloneMeshData, makeEdgeKey } from './primitives';
import { MeshData, MeshFace, Vec3 } from './types';

export function hasValidUVs(mesh: MeshData): boolean {
  if (mesh.faces.length === 0) return false;
  return mesh.faces.every(
    (f) => Array.isArray(f.uvs) && f.uvs.length === f.vertIds.length
  );
}

interface UnwrappedIsland {
  faceIds: number[];
  rawUVs: Map<number, [number, number][]>;
  minU: number;
  minV: number;
  width: number;
  height: number;
}

/**
 * Automatic angle-based UV unwrap + shelf packing into [0, 1] x [0, 1].
 * Groups adjacent faces with similar normals into seamless islands,
 * projects each island onto its local tangent plane, and packs all islands
 * with clean gutter padding so texture painting never bleeds across seams.
 */
export function autoUnwrapMesh(
  mesh: MeshData,
  angleThresholdDeg = 46,
  padding = 0.02
): { mesh: MeshData; islandCount: number } {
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

  // Build face adjacency graph across shared edges
  const faceAdj = new Map<number, number[]>();
  for (const f of working.faces) faceAdj.set(f.id, []);

  for (const f of working.faces) {
    const n = f.vertIds.length;
    for (let i = 0; i < n; i++) {
      const ek = makeEdgeKey(f.vertIds[i], f.vertIds[(i + 1) % n]);
      const eInfo = edgeMap.get(ek);
      if (!eInfo) continue;
      for (const otherId of eInfo.faceIds) {
        if (otherId !== f.id) {
          faceAdj.get(f.id)!.push(otherId);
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
    const seedNormal = faceNormals.get(startFace.id)!;
    let avgNormal: Vec3 = [0, 0, 0];

    while (queue.length > 0) {
      const fid = queue.shift()!;
      islandFaceIds.push(fid);
      const fn = faceNormals.get(fid)!;
      avgNormal = addVec(avgNormal, fn);

      for (const nbId of faceAdj.get(fid) ?? []) {
        if (visited.has(nbId)) continue;
        const nbNorm = faceNormals.get(nbId)!;
        // Stay in same island if normal matches neighbor AND stays within 75 deg of seed
        if (dotVec(fn, nbNorm) >= cosThreshold && dotVec(seedNormal, nbNorm) >= 0.25) {
          visited.add(nbId);
          queue.push(nbId);
        }
      }
    }

    const N = normalizeVec(avgNormal);
    const refAxis: Vec3 = Math.abs(N[1]) < 0.88 ? [0, 1, 0] : [1, 0, 0];
    const T = normalizeVec(crossVec(refAxis, N));
    const B = normalizeVec(crossVec(N, T));

    const rawUVs = new Map<number, [number, number][]>();
    let minU = Infinity;
    let maxU = -Infinity;
    let minV = Infinity;
    let maxV = -Infinity;

    for (const fid of islandFaceIds) {
      const f = faceById.get(fid)!;
      const coords: [number, number][] = [];
      for (const vid of f.vertIds) {
        const v = vertMap.get(vid);
        const p: Vec3 = v ? v.pos : [0, 0, 0];
        const u = dotVec(p, T);
        const vv = dotVec(p, B);
        minU = Math.min(minU, u);
        maxU = Math.max(maxU, u);
        minV = Math.min(minV, vv);
        maxV = Math.max(maxV, vv);
        coords.push([u, vv]);
      }
      rawUVs.set(fid, coords);
    }

    let width = Math.max(1e-4, maxU - minU);
    let height = Math.max(1e-4, maxV - minV);

    // Orient island so width >= height for efficient shelf packing
    if (height > width) {
      for (const [fid, coords] of rawUVs.entries()) {
        rawUVs.set(
          fid,
          coords.map(([u, v]) => [v, -u])
        );
      }
      minU = Infinity;
      maxU = -Infinity;
      minV = Infinity;
      maxV = -Infinity;
      for (const coords of rawUVs.values()) {
        for (const [u, v] of coords) {
          minU = Math.min(minU, u);
          maxU = Math.max(maxU, u);
          minV = Math.min(minV, v);
          maxV = Math.max(maxV, v);
        }
      }
      width = Math.max(1e-4, maxU - minU);
      height = Math.max(1e-4, maxV - minV);
    }

    islands.push({
      faceIds: islandFaceIds,
      rawUVs,
      minU,
      minV,
      width,
      height,
    });
  }

  // Sort islands tallest-first for shelf packing
  islands.sort((a, b) => b.height - a.height);

  // Estimate target atlas scale using total area
  let totalArea = 0;
  let maxIslandDim = 0;
  for (const isl of islands) {
    totalArea += isl.width * isl.height;
    maxIslandDim = Math.max(maxIslandDim, isl.width, isl.height);
  }
  const usable = 1 - padding * 2;

  // Binary search best uniform scale factor so all islands fit in [padding, 1-padding]^2
  const tryPack = (
    scale: number
  ): { placements: { x: number; y: number }[] } | null => {
    const placements: { x: number; y: number }[] = [];
    let cursorX = padding;
    let cursorY = padding;
    let shelfHeight = 0;

    for (const isl of islands) {
      const w = isl.width * scale;
      const h = isl.height * scale;
      if (w > usable + 1e-6 || h > usable + 1e-6) return null;

      if (cursorX + w > 1 - padding + 1e-6) {
        cursorX = padding;
        cursorY += shelfHeight + padding;
        shelfHeight = 0;
      }
      if (cursorY + h > 1 - padding + 1e-6) {
        return null;
      }
      placements.push({ x: cursorX, y: cursorY });
      cursorX += w + padding;
      shelfHeight = Math.max(shelfHeight, h);
    }
    return { placements };
  };

  let lo = 0.001;
  let hi = Math.min(
    usable / Math.max(1e-4, maxIslandDim),
    Math.sqrt((usable * usable) / Math.max(1e-4, totalArea)) * 1.5
  );
  if (hi < lo) hi = lo * 2;

  let bestScale = lo;
  let bestPlacements = tryPack(lo)?.placements ?? islands.map(() => ({ x: padding, y: padding }));

  for (let iter = 0; iter < 22; iter++) {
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

  // Write final normalized UVs onto faces
  for (let i = 0; i < islands.length; i++) {
    const isl = islands[i];
    const place = bestPlacements[i];
    for (const fid of isl.faceIds) {
      const f = faceById.get(fid)!;
      const coords = isl.rawUVs.get(fid)!;
      f.uvs = coords.map(([u, v]) => [
        place.x + (u - isl.minU) * bestScale,
        place.y + (v - isl.minV) * bestScale,
      ]);
    }
  }

  return { mesh: working, islandCount: islands.length };
}
