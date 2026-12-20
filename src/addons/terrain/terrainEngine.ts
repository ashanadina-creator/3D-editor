import { MeshData, MeshFace, MeshVertex, Vec3 } from '../../engine/types';

export type TerrainPresetId = 'valley_cliffs' | 'river_gorge' | 'layered_mesa' | 'cliff_wall';
export type TerrainBrushMode = 'plateau' | 'gorge' | 'cliff' | 'smooth' | 'path' | 'river';

export interface TerrainParams {
  preset: TerrainPresetId;
  resolution: number;
  worldSize: number;
  cliffHeight: number;
  terraceSteps: number;
  cliffSharpness: number;
  riverDepth: number;
  strataContrast: number;
  grassColor: string;
  rockColor: string;
  pathColor: string;
  waterColor: string;
}

export interface TerrainDocument {
  id: string;
  name: string;
  seed: number;
  params: TerrainParams;
  /** Row-major [resolution * resolution] normalized heights in [0..1]. */
  heights: number[];
  /** Row-major [resolution * resolution] dirt path intensity in [0..1]. */
  pathMask: number[];
  /** Row-major [resolution * resolution] river/waterfall water intensity in [0..1]. */
  riverMask: number[];
  /** Optional linked SceneObject ID created/updated by this terrain doc. */
  linkedObjectId?: string;
}

export interface TerrainPresetMeta {
  id: TerrainPresetId;
  label: string;
  desc: string;
}

export const TERRAIN_PRESETS: TerrainPresetMeta[] = [
  { id: 'valley_cliffs', label: 'Lembah Tebing', desc: 'Plateau rumput, jurang sungai & mesa jauh' },
  { id: 'river_gorge', label: 'Jurang Sungai', desc: 'Dinding tebing kembar mengapit sungai' },
  { id: 'layered_mesa', label: 'Mesa Bertingkat', desc: 'Tebing datar berlapis tinggi dramatis' },
  { id: 'cliff_wall', label: 'Dinding Tebing', desc: 'Tebing curam menghadap padang rumput' },
];

export const DEFAULT_TERRAIN_PARAMS: TerrainParams = {
  preset: 'valley_cliffs',
  resolution: 32,
  worldSize: 8,
  cliffHeight: 3.1,
  terraceSteps: 4,
  cliffSharpness: 0.8,
  riverDepth: 0.85,
  strataContrast: 0.72,
  grassColor: '#72ad44',
  rockColor: '#c4a47b',
  pathColor: '#dbb87c',
  waterColor: '#4da7c9',
};

function clamp01(v: number): number {
  return Math.max(0, Math.min(1, v));
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp01((x - edge0) / (edge1 - edge0 || 1e-6));
  return t * t * (3 - 2 * t);
}

function hash2(ix: number, iy: number, seed: number): number {
  let n = Math.imul(ix, 374761393) + Math.imul(iy, 668265263) + Math.imul(seed, 1442695041);
  n = (n ^ (n >>> 13)) >>> 0;
  n = Math.imul(n, 1274126177) >>> 0;
  return ((n ^ (n >>> 16)) >>> 0) / 4294967295;
}

function valueNoise2D(x: number, y: number, seed: number): number {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const ux = fx * fx * (3 - 2 * fx);
  const uy = fy * fy * (3 - 2 * fy);
  const a = hash2(ix, iy, seed);
  const b = hash2(ix + 1, iy, seed);
  const c = hash2(ix, iy + 1, seed);
  const d = hash2(ix + 1, iy + 1, seed);
  return lerp(lerp(a, b, ux), lerp(c, d, ux), uy);
}

function fbm2D(x: number, y: number, seed: number, octaves = 3): number {
  let value = 0;
  let amp = 0.5;
  let freq = 1;
  let norm = 0;
  for (let i = 0; i < octaves; i++) {
    value += amp * valueNoise2D(x * freq, y * freq, seed + i * 31);
    norm += amp;
    amp *= 0.5;
    freq *= 2.02;
  }
  return value / (norm || 1);
}

function hexToRgb(hex: string): [number, number, number] {
  const cleaned = hex.trim().replace('#', '');
  if (cleaned.length === 3) {
    const r = parseInt(cleaned[0] + cleaned[0], 16);
    const g = parseInt(cleaned[1] + cleaned[1], 16);
    const b = parseInt(cleaned[2] + cleaned[2], 16);
    if (Number.isFinite(r) && Number.isFinite(g) && Number.isFinite(b)) return [r, g, b];
  }
  if (cleaned.length === 6) {
    const r = parseInt(cleaned.slice(0, 2), 16);
    const g = parseInt(cleaned.slice(2, 4), 16);
    const b = parseInt(cleaned.slice(4, 6), 16);
    if (Number.isFinite(r) && Number.isFinite(g) && Number.isFinite(b)) return [r, g, b];
  }
  return [180, 160, 130];
}

function mixRgb(a: [number, number, number], b: [number, number, number], t: number): [number, number, number] {
  const k = clamp01(t);
  return [
    Math.round(a[0] + (b[0] - a[0]) * k),
    Math.round(a[1] + (b[1] - a[1]) * k),
    Math.round(a[2] + (b[2] - a[2]) * k),
  ];
}

function shadeRgb(rgb: [number, number, number], factor: number): [number, number, number] {
  return [
    Math.max(0, Math.min(255, Math.round(rgb[0] * factor))),
    Math.max(0, Math.min(255, Math.round(rgb[1] * factor))),
    Math.max(0, Math.min(255, Math.round(rgb[2] * factor))),
  ];
}

/**
 * Generates terraced cliff profiles with flat sunlit grass plateaus and crisp vertical walls.
 */
function terraceHeight(rawH: number, steps: number, sharpness: number): number {
  const safeSteps = Math.max(2, Math.round(steps));
  const scaled = clamp01(rawH) * safeSteps;
  const idx = Math.floor(scaled);
  const frac = scaled - idx;
  const sharp = clamp01(sharpness);
  // Steep S-curve pushed tightly toward the step center for sharp cliff drops
  const bandHalf = lerp(0.45, 0.08, sharp);
  const steppedFrac = smoothstep(0.5 - bandHalf, 0.5 + bandHalf, frac);
  // Blend a little raw slope so plateaus feel gently rolling rather than dead-flat plastic
  const terraced = (idx + steppedFrac) / safeSteps;
  return clamp01(lerp(rawH, terraced, lerp(0.35, 0.94, sharp)));
}

function sampleGridBilinear(grid: number[], res: number, u: number, v: number): number {
  const x = clamp01(u) * (res - 1);
  const y = clamp01(v) * (res - 1);
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const x1 = Math.min(res - 1, x0 + 1);
  const y1 = Math.min(res - 1, y0 + 1);
  const fx = x - x0;
  const fy = y - y0;
  const a = grid[y0 * res + x0] ?? 0;
  const b = grid[y0 * res + x1] ?? 0;
  const c = grid[y1 * res + x0] ?? 0;
  const d = grid[y1 * res + x1] ?? 0;
  return lerp(lerp(a, b, fx), lerp(c, d, fx), fy);
}

/**
 * Evaluates final world height (in scene units) at normalized (u, v) including
 * terracing, cliff sharpness, strata rock bump, and river carving.
 */
export function evaluateTerrainWorldHeight(
  doc: TerrainDocument,
  u: number,
  v: number,
  resOverride?: number
): number {
  const res = resOverride ?? doc.params.resolution;
  const rawH = sampleGridBilinear(doc.heights, doc.params.resolution, u, v);
  const river = sampleGridBilinear(doc.riverMask, doc.params.resolution, u, v);
  const { cliffHeight, terraceSteps, cliffSharpness, riverDepth } = doc.params;

  let h = terraceHeight(rawH, terraceSteps, cliffSharpness);
  // Subtle organic undulation on top of plateaus so grass fields feel alive
  const undul = (fbm2D(u * 4.5, v * 4.5, doc.seed + 7, 2) - 0.5) * 0.045;
  h = clamp01(h + undul * (1 - river * 0.8));

  // Small angular rocky break-up on steep cliff walls
  const edgeOffset = Math.max(0.015, 0.5 / Math.max(8, res));
  const hx = sampleGridBilinear(doc.heights, doc.params.resolution, Math.min(1, u + edgeOffset), v);
  const hz = sampleGridBilinear(doc.heights, doc.params.resolution, u, Math.min(1, v + edgeOffset));
  const roughSlope = Math.hypot(hx - rawH, hz - rawH) / edgeOffset;
  if (roughSlope > 0.35) {
    const strataBreak = (valueNoise2D(u * 14, v * 14, doc.seed + 91) - 0.5) * 0.025 * clamp01(roughSlope);
    h = clamp01(h + strataBreak);
  }

  let y = h * cliffHeight;
  // Carve river gorge below surrounding terrace
  if (river > 0.02) {
    const carve = smoothstep(0.05, 0.85, river) * riverDepth * 0.55;
    y -= carve;
  }
  return y;
}

export function generatePresetTerrain(
  preset: TerrainPresetId,
  paramsPatch?: Partial<TerrainParams>,
  seed = 42
): TerrainDocument {
  const params: TerrainParams = {
    ...DEFAULT_TERRAIN_PARAMS,
    ...paramsPatch,
    preset,
  };
  const res = Math.max(16, Math.min(48, Math.round(params.resolution)));
  params.resolution = res;

  const heights = new Array<number>(res * res).fill(0);
  const pathMask = new Array<number>(res * res).fill(0);
  const riverMask = new Array<number>(res * res).fill(0);

  for (let iy = 0; iy < res; iy++) {
    const v = iy / (res - 1); // v=0 front (+Z), v=1 back (-Z)
    for (let ix = 0; ix < res; ix++) {
      const u = ix / (res - 1); // u=0 left (-X), u=1 right (+X)
      const n = fbm2D(u * 3.1, v * 3.1, seed, 3);
      const nFine = valueNoise2D(u * 7.5, v * 7.5, seed + 17);
      const idx = iy * res + ix;

      let h = 0.25;
      let path = 0;
      let river = 0;

      if (preset === 'valley_cliffs') {
        // Inspired by the stylized fantasy RPG valley cliff scene:
        // - Sunny foreground grass plateau with a dirt trail winding to the center-right bridge
        // - Dramatic left & far-left rock-walled cliff plateaus
        // - Winding turquoise river gorge cutting diagonally from back-center waterfall to front-right
        // - Right grassy cliff terrace overlooking the river gorge
        // - Towering layered distant mesas on back-left and back-right

        // Base valley meadow elevation
        h = 0.26 + n * 0.08;

        // River centerline bends organically from back center (u=0.51, v=1.0) down to front-right (u=0.84, v=0.0)
        const riverCenter =
          0.52 +
          Math.sin(v * Math.PI * 1.35 + 0.4) * 0.09 +
          (1 - v) * 0.26 +
          (n - 0.5) * 0.04;
        const distRiver = Math.abs(u - riverCenter);
        const riverWidth = lerp(0.11, 0.075, v);
        river = 1 - smoothstep(riverWidth * 0.55, riverWidth * 1.25, distRiver);

        // Left cliff terrace rising sharply beside the foreground trail
        const leftWallEdge = 0.29 + Math.sin(v * 3.8 + 0.2) * 0.055 + (nFine - 0.5) * 0.04;
        const leftPlateau = 1 - smoothstep(leftWallEdge - 0.06, leftWallEdge + 0.05, u);
        h = Math.max(h, 0.26 + leftPlateau * (0.34 + 0.1 * n));

        // Back-left towering layered cliff mesa (hero silhouette!)
        const backLeftMesa =
          (1 - smoothstep(0.18, 0.42, u)) * smoothstep(0.46, 0.68, v);
        h = Math.max(h, 0.26 + backLeftMesa * (0.64 + 0.08 * n));

        // Back-right high cliff mesa framing the distant waterfall valley
        const backRightMesa =
          smoothstep(0.56, 0.72, u) * smoothstep(0.54, 0.74, v);
        h = Math.max(h, 0.26 + backRightMesa * (0.58 + 0.1 * n));

        // Mid-right elevated grass ledge overlooking the river gorge
        const rightCliff =
          smoothstep(riverCenter + riverWidth * 0.9, riverCenter + riverWidth * 1.6, u) *
          smoothstep(0.24, 0.46, v);
        h = Math.max(h, 0.24 + rightCliff * (0.28 + 0.08 * n));

        // Distant central waterfall shelf at the far end of the river valley
        const waterfallShelf = smoothstep(0.76, 0.9, v);
        h += waterfallShelf * 0.28;

        // Carve river channel smoothly down so vertical rock banks show clearly
        const gorgeCut = 1 - smoothstep(riverWidth * 0.8, riverWidth * 1.65, distRiver);
        h = h * (1 - gorgeCut * 0.68) + gorgeCut * lerp(0.06, 0.34, smoothstep(0.74, 0.94, v));

        // Main dirt path from foreground center curving left-of-river toward the back portal arch
        const path1Center = 0.45 - Math.sin(v * Math.PI * 1.1) * 0.07 + (nFine - 0.5) * 0.025;
        const p1 = (1 - smoothstep(0.032, 0.075, Math.abs(u - path1Center))) * (1 - smoothstep(0.65, 0.88, v));
        // Secondary branch across the river toward the right grass terrace (bridge zone)
        const path2Y = 0.31 + (u - 0.45) * 0.26;
        const p2 =
          (1 - smoothstep(0.026, 0.06, Math.abs(v - path2Y))) *
          smoothstep(0.38, 0.48, u) *
          (1 - smoothstep(0.86, 0.98, u));
        path = clamp01(Math.max(p1, p2) * (1 - river * 0.85));
      } else if (preset === 'river_gorge') {
        const riverCenter = 0.5 + Math.sin(v * Math.PI * 2.1 + seed * 0.05) * 0.11 + (n - 0.5) * 0.04;
        const dist = Math.abs(u - riverCenter);
        const w = 0.125;
        river = 1 - smoothstep(w * 0.6, w * 1.25, dist);
        const bank = smoothstep(w * 0.9, w * 1.9, dist);
        const upperTier = smoothstep(0.31, 0.44, dist);
        h = 0.08 + bank * 0.42 + upperTier * (0.34 + n * 0.12);
        // Subtle terraced drop along v
        h += smoothstep(0.68, 0.92, v) * 0.12;
        const trail = 1 - smoothstep(0.028, 0.062, Math.abs(dist - 0.26));
        path = clamp01(trail * (1 - river));
      } else if (preset === 'layered_mesa') {
        h = 0.16 + n * 0.08;
        const m1 = 1 - smoothstep(0.16, 0.32, Math.hypot((u - 0.26) * 1.1, v - 0.64));
        const m2 = 1 - smoothstep(0.14, 0.3, Math.hypot((u - 0.72) * 1.05, v - 0.68));
        const m3 = 1 - smoothstep(0.12, 0.25, Math.hypot(u - 0.48, (v - 0.24) * 1.2));
        h = Math.max(h, 0.2 + m1 * 0.68 + nFine * 0.06);
        h = Math.max(h, 0.2 + m2 * 0.62 + nFine * 0.06);
        h = Math.max(h, 0.18 + m3 * 0.34 + nFine * 0.04);
        const streamCenter = 0.5 + Math.cos(v * Math.PI * 1.6) * 0.16;
        river = (1 - smoothstep(0.04, 0.09, Math.abs(u - streamCenter))) * (1 - Math.max(m1, m2));
        if (river > 0.1) h *= 1 - river * 0.45;
        const trailCenter = 0.36 + v * 0.22 + Math.sin(v * 6) * 0.04;
        path = (1 - smoothstep(0.028, 0.06, Math.abs(u - trailCenter))) * (1 - river * 0.8);
      } else {
        // cliff_wall: dramatic towering back wall with lower foreground meadow and stream
        const wallLine = 0.52 + Math.sin(u * Math.PI * 2.2 + 0.6) * 0.08 + (n - 0.5) * 0.08;
        const cliff = smoothstep(wallLine - 0.08, wallLine + 0.08, v);
        const sideCrag = (1 - smoothstep(0.08, 0.28, u)) * 0.22;
        h = 0.18 + n * 0.06 + cliff * (0.62 + nFine * 0.12) + sideCrag;
        const stream = 1 - smoothstep(0.045, 0.1, Math.abs(v - (0.28 + Math.sin(u * 5) * 0.05)));
        river = stream * (1 - cliff);
        h -= river * 0.09;
        const pathDist = Math.abs(u - (0.52 + Math.sin(v * 5) * 0.09));
        path = (1 - smoothstep(0.03, 0.065, pathDist)) * (1 - river) * (1 - smoothstep(0.42, 0.56, v));
      }

      heights[idx] = clamp01(h);
      pathMask[idx] = clamp01(path);
      riverMask[idx] = clamp01(river);
    }
  }

  return {
    id: `terrain-${preset}-${seed}`,
    name: TERRAIN_PRESETS.find((p) => p.id === preset)?.label ?? 'Terrain Tebing',
    seed,
    params,
    heights,
    pathMask,
    riverMask,
  };
}

export function applyTerrainBrush(
  doc: TerrainDocument,
  u: number,
  v: number,
  mode: TerrainBrushMode,
  radius: number,
  strength: number
): TerrainDocument {
  const res = doc.params.resolution;
  const heights = doc.heights.slice();
  const pathMask = doc.pathMask.slice();
  const riverMask = doc.riverMask.slice();
  const r = Math.max(0.05, Math.min(0.45, radius));
  const s = clamp01(strength);

  for (let iy = 0; iy < res; iy++) {
    const gy = iy / (res - 1);
    for (let ix = 0; ix < res; ix++) {
      const gx = ix / (res - 1);
      const dist = Math.hypot(gx - u, gy - v);
      if (dist > r) continue;
      const falloff = 1 - smoothstep(0, r, dist);
      const idx = iy * res + ix;
      const k = falloff * s;

      if (mode === 'plateau') {
        heights[idx] = clamp01(heights[idx] + k * 0.14);
        riverMask[idx] = clamp01(riverMask[idx] - k * 0.45);
      } else if (mode === 'cliff') {
        // Snaps height sharply toward upper terrace steps for crisp rock walls
        const target = Math.min(1, Math.ceil(heights[idx] * 4 + 0.18) / 4);
        heights[idx] = clamp01(lerp(heights[idx], Math.max(target, heights[idx] + 0.16), k * 0.65));
        riverMask[idx] = clamp01(riverMask[idx] - k * 0.5);
      } else if (mode === 'gorge') {
        heights[idx] = clamp01(heights[idx] - k * 0.15);
      } else if (mode === 'river') {
        heights[idx] = clamp01(Math.max(0.03, heights[idx] - k * 0.11));
        riverMask[idx] = clamp01(riverMask[idx] + k * 0.55);
        pathMask[idx] = clamp01(pathMask[idx] - k * 0.6);
      } else if (mode === 'path') {
        pathMask[idx] = clamp01(pathMask[idx] + k * 0.65);
        riverMask[idx] = clamp01(riverMask[idx] - k * 0.5);
      } else if (mode === 'smooth') {
        let sum = 0;
        let cnt = 0;
        for (let oy = -1; oy <= 1; oy++) {
          for (let ox = -1; ox <= 1; ox++) {
            const nx = Math.max(0, Math.min(res - 1, ix + ox));
            const ny = Math.max(0, Math.min(res - 1, iy + oy));
            sum += doc.heights[ny * res + nx];
            cnt++;
          }
        }
        heights[idx] = clamp01(lerp(heights[idx], sum / cnt, k * 0.5));
      }
    }
  }

  return {
    ...doc,
    heights,
    pathMask,
    riverMask,
  };
}

/**
 * Builds a stylized faceted terrain slab MeshData with planar top UVs and vertical cliff skirts.
 */
export function buildTerrainMeshData(doc: TerrainDocument): MeshData {
  const res = doc.params.resolution;
  const size = doc.params.worldSize;
  const half = size * 0.5;
  const baseY = -Math.max(0.4, doc.params.riverDepth * 0.55 + 0.25);

  const vertices: MeshVertex[] = [];
  const faces: MeshFace[] = [];
  let nextVertId = 1;
  let nextFaceId = 1;

  const topIds = new Array<number>(res * res);
  const worldHeights = new Array<number>(res * res);
  for (let iy = 0; iy < res; iy++) {
    const v = iy / (res - 1);
    for (let ix = 0; ix < res; ix++) {
      const u = ix / (res - 1);
      worldHeights[iy * res + ix] = evaluateTerrainWorldHeight(doc, u, v, res);
    }
  }
  for (let iy = 0; iy < res; iy++) {
    const v = iy / (res - 1);
    const z = half - v * size; // v=0 -> +Z (foreground), v=1 -> -Z (distant mesas)
    for (let ix = 0; ix < res; ix++) {
      const u = ix / (res - 1);
      const x = -half + u * size;
      const gIdx = iy * res + ix;
      const y = worldHeights[gIdx];
      // Laplacian concavity: positive when surrounded by higher terrain (crevice), negative on ridges
      let sum = 0;
      let count = 0;
      for (let oy = -1; oy <= 1; oy++) {
        for (let ox = -1; ox <= 1; ox++) {
          if (ox === 0 && oy === 0) continue;
          const nx = ix + ox;
          const ny = iy + oy;
          if (nx < 0 || nx >= res || ny < 0 || ny >= res) continue;
          sum += worldHeights[ny * res + nx];
          count++;
        }
      }
      const avg = count > 0 ? sum / count : y;
      const cavity = clamp01(0.5 + (avg - y) * 1.35);
      const path = clamp01(doc.pathMask[gIdx] ?? 0);
      const river = clamp01(doc.riverMask[gIdx] ?? 0);
      const id = nextVertId++;
      topIds[gIdx] = id;
      vertices.push({ id, pos: [x, y, z], attrs: { path, river, cavity } });
    }
  }

  // Top surface quads — winding CCW when viewed from +Y (right-hand up normal)
  for (let iy = 0; iy < res - 1; iy++) {
    const v0 = iy / (res - 1);
    const v1 = (iy + 1) / (res - 1);
    for (let ix = 0; ix < res - 1; ix++) {
      const u0 = ix / (res - 1);
      const u1 = (ix + 1) / (res - 1);
      const bl = topIds[iy * res + ix];
      const br = topIds[iy * res + ix + 1];
      const tr = topIds[(iy + 1) * res + ix + 1];
      const tl = topIds[(iy + 1) * res + ix];
      faces.push({
        id: nextFaceId++,
        vertIds: [bl, br, tr, tl],
        uvs: [
          [u0, v0],
          [u1, v0],
          [u1, v1],
          [u0, v1],
        ],
      });
    }
  }

  // Solid diorama cliff skirts along all 4 perimeter edges
  const addSkirtStrip = (edgeTopIds: number[], outwardFlip: boolean) => {
    const skirtBottomIds: number[] = [];
    for (const tid of edgeTopIds) {
      const topVert = vertices[tid - 1];
      const bid = nextVertId++;
      skirtBottomIds.push(bid);
      vertices.push({ id: bid, pos: [topVert.pos[0], baseY, topVert.pos[2]] });
    }
    const n = edgeTopIds.length;
    for (let i = 0; i < n - 1; i++) {
      const t0 = edgeTopIds[i];
      const t1 = edgeTopIds[i + 1];
      const b0 = skirtBottomIds[i];
      const b1 = skirtBottomIds[i + 1];
      // Use a tiny warm-rock corner UV band so diorama skirts read as clean cliff stone
      const uvRock: [number, number][] = [
        [0.02, 0.96],
        [0.06, 0.96],
        [0.06, 0.92],
        [0.02, 0.92],
      ];
      faces.push({
        id: nextFaceId++,
        vertIds: outwardFlip ? [t0, t1, b1, b0] : [t0, b0, b1, t1],
        uvs: uvRock,
      });
    }
  };

  // Front (+Z, iy=0), Right (+X, ix=res-1), Back (-Z, iy=res-1), Left (-X, ix=0)
  const front: number[] = [];
  const back: number[] = [];
  const left: number[] = [];
  const right: number[] = [];
  for (let i = 0; i < res; i++) {
    front.push(topIds[i]);
    back.push(topIds[(res - 1) * res + i]);
    left.push(topIds[i * res]);
    right.push(topIds[i * res + (res - 1)]);
  }
  addSkirtStrip(front, false);
  addSkirtStrip(right, false);
  addSkirtStrip(back, true);
  addSkirtStrip(left, true);

  // Subtle base cap so underside isn't open when orbiting low
  const c0 = nextVertId++;
  const c1 = nextVertId++;
  const c2 = nextVertId++;
  const c3 = nextVertId++;
  vertices.push(
    { id: c0, pos: [-half, baseY, half] },
    { id: c1, pos: [half, baseY, half] },
    { id: c2, pos: [half, baseY, -half] },
    { id: c3, pos: [-half, baseY, -half] }
  );
  faces.push({
    id: nextFaceId++,
    vertIds: [c0, c3, c2, c1],
    uvs: [
      [0.02, 0.96],
      [0.02, 0.92],
      [0.06, 0.92],
      [0.06, 0.96],
    ],
  });

  return {
    vertices,
    faces,
    nextVertId,
    nextFaceId,
  };
}

/**
 * Renders the stylized grass/rock/cliff-strata/path/river image onto a 2D canvas.
 * Row py=0 corresponds to v=1 (back mesas), matching Three.js CanvasTexture default flipY=true.
 */
export function renderTerrainTextureToCanvas(
  canvas: HTMLCanvasElement,
  doc: TerrainDocument,
  size: number
): void {
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const img = ctx.createImageData(size, size);
  const data = img.data;

  const grassRgb = hexToRgb(doc.params.grassColor);
  const grassDark = shadeRgb(grassRgb, 0.72);
  const grassLight = shadeRgb(grassRgb, 1.15);
  const rockRgb = hexToRgb(doc.params.rockColor);
  const rockShadow = shadeRgb(rockRgb, 0.56);
  const rockHighlight = shadeRgb(rockRgb, 1.18);
  const pathRgb = hexToRgb(doc.params.pathColor);
  const pathEdge = shadeRgb(pathRgb, 0.78);
  const waterRgb = hexToRgb(doc.params.waterColor);
  const waterDeep = shadeRgb(waterRgb, 0.68);
  const foamRgb: [number, number, number] = [232, 246, 252];

  const eps = 1 / Math.max(48, doc.params.resolution * 2);
  const stepDist = doc.params.worldSize * eps;
  const contrast = clamp01(doc.params.strataContrast);

  for (let py = 0; py < size; py++) {
    // Flip Y so canvas top maps to v=1 (back of terrain) in Three.js
    const v = 1 - py / (size - 1);
    for (let px = 0; px < size; px++) {
      const u = px / (size - 1);
      const h = evaluateTerrainWorldHeight(doc, u, v);
      const hx = evaluateTerrainWorldHeight(doc, Math.min(1, u + eps), v);
      const hz = evaluateTerrainWorldHeight(doc, u, Math.min(1, v + eps));

      const dx = (hx - h) / stepDist;
      const dz = (hz - h) / stepDist;
      const slope = Math.hypot(dx, dz); // > 0.65 => cliff face

      const path = sampleGridBilinear(doc.pathMask, doc.params.resolution, u, v);
      const river = sampleGridBilinear(doc.riverMask, doc.params.resolution, u, v);

      // Base grass coloration with gentle meadow patchiness & blade speckles
      const patch = fbm2D(u * 9, v * 9, doc.seed + 13, 2);
      const speckle = valueNoise2D(u * 42, v * 42, doc.seed + 53);
      let rgb = mixRgb(grassDark, grassLight, patch * 0.75 + speckle * 0.25);

      // Sunny dirt path blending along painted mask
      if (path > 0.08) {
        const pNoise = valueNoise2D(u * 26, v * 26, doc.seed + 109);
        const pColor = mixRgb(pathEdge, pathRgb, 0.45 + pNoise * 0.55);
        const pebble = pNoise > 0.86 ? 0.86 : 1;
        rgb = mixRgb(rgb, shadeRgb(pColor, pebble), smoothstep(0.12, 0.52, path));
      }

      // Crisp warm stratified limestone/sandstone rock cliff walls on steep slopes
      const rockStart = lerp(0.85, 0.42, doc.params.cliffSharpness);
      const rockMask = smoothstep(rockStart, rockStart + 0.34, slope);
      if (rockMask > 0.01) {
        const heightBand = h * (2.6 + doc.params.terraceSteps * 0.45);
        const strataWave = Math.sin(heightBand * Math.PI * 2 + fbm2D(u * 10, v * 10, doc.seed + 37, 2) * 2.2);
        const fissure = valueNoise2D(u * 24 + v * 6, h * 3.2, doc.seed + 71);
        const crackDark = fissure < 0.16 ? 0.72 : 1;
        const strataTone = mixRgb(
          rockShadow,
          rockHighlight,
          clamp01(0.5 + strataWave * 0.38 * contrast + (fissure - 0.5) * 0.28)
        );
        // Subtle darker rim right under the grass lip for strong anime cliff separation
        const overhangShade = rockMask > 0.2 && rockMask < 0.65 ? 0.82 : 1;
        rgb = mixRgb(rgb, shadeRgb(strataTone, crackDark * overhangShade), rockMask);
      }

      // River & waterfall bed with crisp shoreline foam & white rapids on drops
      if (river > 0.15) {
        const waterT = smoothstep(0.22, 0.68, river);
        const ripple = Math.sin(v * 48 + u * 22 + valueNoise2D(u * 14, v * 14, doc.seed + 19) * 4) * 0.5 + 0.5;
        let wRgb = mixRgb(waterDeep, waterRgb, smoothstep(0.22, 0.75, river) * 0.85 + ripple * 0.15);
        // White waterfall foam on steep river drops or narrow bright edge ripples
        const isWaterfall = slope > 0.55;
        const edgeFoam = (river > 0.18 && river < 0.34 && ripple > 0.55) ? 0.72 : 0;
        const rapidFoam = isWaterfall ? clamp01(0.45 + ripple * 0.55) : edgeFoam;
        if (rapidFoam > 0.05) {
          wRgb = mixRgb(wRgb, foamRgb, rapidFoam);
        }
        rgb = mixRgb(rgb, wRgb, waterT);
      }

      // Slight height-based sunlight so towering mesas glow warmly against deeper gorge floors
      const ao = lerp(0.84, 1.07, clamp01(h / (doc.params.cliffHeight || 1)));
      rgb = shadeRgb(rgb, ao);

      const offset = (py * size + px) * 4;
      data[offset] = rgb[0];
      data[offset + 1] = rgb[1];
      data[offset + 2] = rgb[2];
      data[offset + 3] = 255;
    }
  }

  ctx.putImageData(img, 0, 0);
}

/**
 * Generates a stylized PNG Data URL for SceneObject.textureDataUrl.
 * Safe in non-browser environments (returns undefined).
 */
export function generateTerrainTextureDataUrl(doc: TerrainDocument, size = 512): string | undefined {
  if (typeof document === 'undefined') return undefined;
  const canvas = document.createElement('canvas');
  renderTerrainTextureToCanvas(canvas, doc, size);
  return canvas.toDataURL('image/png');
}

export function normalizeTerrainDoc(raw: unknown): TerrainDocument {
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
    const obj = raw as Partial<TerrainDocument>;
    const params: TerrainParams = {
      ...DEFAULT_TERRAIN_PARAMS,
      ...(obj.params ?? {}),
    };
    const res = Math.max(16, Math.min(48, Math.round(params.resolution || 32)));
    params.resolution = res;
    if (
      Array.isArray(obj.heights) &&
      obj.heights.length === res * res &&
      Array.isArray(obj.pathMask) &&
      obj.pathMask.length === res * res &&
      Array.isArray(obj.riverMask) &&
      obj.riverMask.length === res * res
    ) {
      return {
        id: typeof obj.id === 'string' && obj.id ? obj.id : `terrain-${Date.now()}`,
        name: typeof obj.name === 'string' && obj.name ? obj.name : 'Terrain Tebing',
        seed: typeof obj.seed === 'number' ? obj.seed : 42,
        params,
        heights: obj.heights.map((n) => clamp01(Number(n) || 0)),
        pathMask: obj.pathMask.map((n) => clamp01(Number(n) || 0)),
        riverMask: obj.riverMask.map((n) => clamp01(Number(n) || 0)),
        linkedObjectId: typeof obj.linkedObjectId === 'string' ? obj.linkedObjectId : undefined,
      };
    }
  }
  return generatePresetTerrain('valley_cliffs');
}

/** Utility helper to measure bounding stats (useful for verification/smoke tests). */
export function computeTerrainStats(mesh: MeshData): {
  vertices: number;
  faces: number;
  minY: number;
  maxY: number;
  hasNaN: boolean;
  maxEdgeSlope: number;
} {
  let minY = Infinity;
  let maxY = -Infinity;
  let hasNaN = false;
  for (const v of mesh.vertices) {
    const [x, y, z] = v.pos;
    if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) hasNaN = true;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  }
  let maxEdgeSlope = 0;
  for (const f of mesh.faces) {
    for (let i = 0; i < f.vertIds.length; i++) {
      const a = mesh.vertices[f.vertIds[i] - 1]?.pos as Vec3 | undefined;
      const b = mesh.vertices[f.vertIds[(i + 1) % f.vertIds.length] - 1]?.pos as Vec3 | undefined;
      if (!a || !b) continue;
      const horiz = Math.hypot(b[0] - a[0], b[2] - a[2]);
      if (horiz > 0.05) {
        const slope = Math.abs(b[1] - a[1]) / horiz;
        if (slope > maxEdgeSlope) maxEdgeSlope = slope;
      }
    }
  }
  return {
    vertices: mesh.vertices.length,
    faces: mesh.faces.length,
    minY,
    maxY,
    hasNaN,
    maxEdgeSlope,
  };
}
