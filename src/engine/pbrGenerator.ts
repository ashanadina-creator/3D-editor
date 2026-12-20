import { MaterialLink, MaterialNode } from './types';

export type PbrMapKind = 'height' | 'normal' | 'metallic' | 'roughness' | 'ao' | 'edge';

export interface PbrGeneratorSettings {
  resolution: 256 | 512 | 1024;
  height: {
    contrast: number;
    bias: number;
    detailWeight: number;
    blur: number;
    invert: boolean;
    autoNormalize: boolean;
  };
  normal: {
    strength: number;
    softness: number;
    format: 'opengl' | 'directx';
  };
  metallic: {
    threshold: number;
    smoothness: number;
    baseStrength: number;
    useColorSample: boolean;
    sampleColor: string;
    colorTolerance: number;
    invert: boolean;
  };
  roughness: {
    outputMode: 'roughness' | 'smoothness';
    contrast: number;
    brightness: number;
    heightWeight: number;
    minVal: number;
    maxVal: number;
    invert: boolean;
  };
  ao: {
    strength: number;
    spread: number;
    bias: number;
    contrast: number;
  };
  edge: {
    strength: number;
    radius: number;
    contrast: number;
  };
}

export const DEFAULT_PBR_SETTINGS: PbrGeneratorSettings = {
  resolution: 512,
  height: {
    contrast: 1.25,
    bias: 0,
    detailWeight: 0.45,
    blur: 0,
    invert: false,
    autoNormalize: true,
  },
  normal: {
    strength: 2.8,
    softness: 0.5,
    format: 'opengl',
  },
  metallic: {
    threshold: 0.68,
    smoothness: 0.14,
    baseStrength: 0.85,
    useColorSample: false,
    sampleColor: '#b8bec7',
    colorTolerance: 0.22,
    invert: false,
  },
  roughness: {
    outputMode: 'roughness',
    contrast: 1.15,
    brightness: 0.08,
    heightWeight: 0.35,
    minVal: 0.12,
    maxVal: 0.94,
    invert: false,
  },
  ao: {
    strength: 1.65,
    spread: 6,
    bias: 0.05,
    contrast: 1.15,
  },
  edge: {
    strength: 2.2,
    radius: 2,
    contrast: 1.25,
  },
};

export interface GeneratedPbrPixels {
  width: number;
  height: number;
  heightField: Float32Array;
  maps: Record<PbrMapKind, Uint8ClampedArray>;
}

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const denom = edge1 - edge0;
  if (Math.abs(denom) < 1e-6) return x >= edge1 ? 1 : 0;
  const t = clamp01((x - edge0) / denom);
  return t * t * (3 - 2 * t);
}

function wrap(i: number, max: number): number {
  const m = i % max;
  return m < 0 ? m + max : m;
}

function parseHexRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '').trim();
  const full =
    clean.length === 3
      ? clean
          .split('')
          .map((c) => c + c)
          .join('')
      : clean.padEnd(6, '8').slice(0, 6);
  const n = parseInt(full, 16);
  if (!Number.isFinite(n)) return [0.72, 0.75, 0.78];
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

/**
 * Fast tileable (wrap-around) separable box blur using sliding window sums.
 * Running two passes approximates a smooth Gaussian kernel in O(W * H).
 */
export function tileableBlur(src: Float32Array, w: number, h: number, radius: number): Float32Array {
  const r = Math.max(0, Math.min(28, Math.round(radius)));
  if (r === 0) return new Float32Array(src);
  const size = w * h;
  let a = new Float32Array(src);
  let b = new Float32Array(size);
  const win = 2 * r + 1;
  const inv = 1 / win;

  for (let pass = 0; pass < 2; pass++) {
    // Horizontal pass with wrap-around
    for (let y = 0; y < h; y++) {
      const row = y * w;
      let sum = 0;
      for (let k = -r; k <= r; k++) {
        sum += a[row + wrap(k, w)];
      }
      for (let x = 0; x < w; x++) {
        b[row + x] = sum * inv;
        sum -= a[row + wrap(x - r, w)];
        sum += a[row + wrap(x + r + 1, w)];
      }
    }
    // Vertical pass with wrap-around
    for (let x = 0; x < w; x++) {
      let sum = 0;
      for (let k = -r; k <= r; k++) {
        sum += b[wrap(k, h) * w + x];
      }
      for (let y = 0; y < h; y++) {
        a[y * w + x] = sum * inv;
        sum -= b[wrap(y - r, h) * w + x];
        sum += b[wrap(y + r + 1, h) * w + x];
      }
    }
  }
  return a;
}

function writeGray(out: Uint8ClampedArray, idx: number, v: number) {
  const byte = Math.max(0, Math.min(255, Math.round(v * 255)));
  const o = idx * 4;
  out[o] = byte;
  out[o + 1] = byte;
  out[o + 2] = byte;
  out[o + 3] = 255;
}

/**
 * Pure CPU Materialize-style PBR map generator.
 * Converts an RGBA diffuse buffer into Height, Normal, Metallic, Roughness/Smoothness, AO, and Edge maps.
 */
export function generatePbrPixels(
  diffuseRgba: Uint8ClampedArray,
  width: number,
  height: number,
  settings: PbrGeneratorSettings
): GeneratedPbrPixels {
  const count = width * height;
  const lum = new Float32Array(count);
  const sat = new Float32Array(count);

  for (let i = 0; i < count; i++) {
    const o = i * 4;
    const r = diffuseRgba[o] / 255;
    const g = diffuseRgba[o + 1] / 255;
    const b = diffuseRgba[o + 2] / 255;
    lum[i] = 0.299 * r + 0.587 * g + 0.114 * b;
    const maxC = Math.max(r, g, b);
    const minC = Math.min(r, g, b);
    sat[i] = maxC > 1e-4 ? (maxC - minC) / maxC : 0;
  }

  // 1. Height Map (broad luminance + high-pass micro detail)
  const lowFreq = tileableBlur(lum, width, height, Math.max(3, Math.round(Math.min(width, height) * 0.025)));
  const rawHeight = new Float32Array(count);
  let minH = Infinity;
  let maxH = -Infinity;
  const dw = settings.height.detailWeight;
  for (let i = 0; i < count; i++) {
    const highPass = lum[i] - lowFreq[i];
    let v = lum[i] * (1 - dw * 0.4) + (0.5 + highPass * 1.8) * (dw * 0.4);
    if (settings.height.invert) v = 1 - v;
    rawHeight[i] = v;
    if (v < minH) minH = v;
    if (v > maxH) maxH = v;
  }

  const hFiltered = settings.height.blur > 0
    ? tileableBlur(rawHeight, width, height, settings.height.blur)
    : rawHeight;

  if (settings.height.autoNormalize) {
    minH = Infinity;
    maxH = -Infinity;
    for (let i = 0; i < count; i++) {
      if (hFiltered[i] < minH) minH = hFiltered[i];
      if (hFiltered[i] > maxH) maxH = hFiltered[i];
    }
  }
  const hSpan = settings.height.autoNormalize && maxH - minH > 1e-4 ? maxH - minH : 1;
  const hBase = settings.height.autoNormalize ? minH : 0;
  const heightField = new Float32Array(count);
  const heightRgba = new Uint8ClampedArray(count * 4);
  for (let i = 0; i < count; i++) {
    const n = (hFiltered[i] - hBase) / hSpan;
    const v = clamp01((n - 0.5) * settings.height.contrast + 0.5 + settings.height.bias);
    heightField[i] = v;
    writeGray(heightRgba, i, v);
  }

  // 2. Normal Map (tileable Sobel operator on softened height field)
  const normalSrc = settings.normal.softness > 0.05
    ? tileableBlur(heightField, width, height, settings.normal.softness)
    : heightField;
  const normalRgba = new Uint8ClampedArray(count * 4);
  const nStr = settings.normal.strength;
  const flipY = settings.normal.format === 'directx' ? -1 : 1;
  for (let y = 0; y < height; y++) {
    const y0 = wrap(y - 1, height) * width;
    const y1 = y * width;
    const y2 = wrap(y + 1, height) * width;
    for (let x = 0; x < width; x++) {
      const x0 = wrap(x - 1, width);
      const x1 = x;
      const x2 = wrap(x + 1, width);
      const tl = normalSrc[y0 + x0];
      const tc = normalSrc[y0 + x1];
      const tr = normalSrc[y0 + x2];
      const ml = normalSrc[y1 + x0];
      const mr = normalSrc[y1 + x2];
      const bl = normalSrc[y2 + x0];
      const bc = normalSrc[y2 + x1];
      const br = normalSrc[y2 + x2];

      // Standard OpenGL tangent-space normal: +X right, +Y up (v goes down in canvas rows)
      const dx = (tr + 2 * mr + br - (tl + 2 * ml + bl)) * nStr * 0.25;
      const dy = (bl + 2 * bc + br - (tl + 2 * tc + tr)) * nStr * 0.25 * flipY;
      const nx = -dx;
      const ny = dy;
      const nz = 1.0;
      const len = Math.sqrt(nx * nx + ny * ny + nz * nz) || 1;
      const o = (y1 + x1) * 4;
      normalRgba[o] = Math.round(clamp01((nx / len) * 0.5 + 0.5) * 255);
      normalRgba[o + 1] = Math.round(clamp01((ny / len) * 0.5 + 0.5) * 255);
      normalRgba[o + 2] = Math.round(clamp01((nz / len) * 0.5 + 0.5) * 255);
      normalRgba[o + 3] = 255;
    }
  }

  // 3. Metallic Map (luminance / optional color-sample isolation)
  const metallicRgba = new Uint8ClampedArray(count * 4);
  const [sr, sg, sb] = parseHexRgb(settings.metallic.sampleColor);
  const mSoft = Math.max(0.015, settings.metallic.smoothness);
  const mTol = Math.max(0.04, settings.metallic.colorTolerance);
  for (let i = 0; i < count; i++) {
    let mask: number;
    if (settings.metallic.useColorSample) {
      const o = i * 4;
      const dr = diffuseRgba[o] / 255 - sr;
      const dg = diffuseRgba[o + 1] / 255 - sg;
      const db = diffuseRgba[o + 2] / 255 - sb;
      const dist = Math.sqrt(dr * dr + dg * dg + db * db);
      mask = 1 - smoothstep(mTol * (1 - mSoft * 1.4), mTol * (1 + mSoft * 1.4), dist);
    } else {
      const l = lum[i] * (1 - sat[i] * 0.22);
      mask = smoothstep(settings.metallic.threshold - mSoft, settings.metallic.threshold + mSoft, l);
    }
    if (settings.metallic.invert) mask = 1 - mask;
    writeGray(metallicRgba, i, mask * settings.metallic.baseStrength);
  }

  // 4. Roughness / Smoothness Map
  const roughnessRgba = new Uint8ClampedArray(count * 4);
  const hw = settings.roughness.heightWeight;
  const rMin = Math.min(settings.roughness.minVal, settings.roughness.maxVal);
  const rMax = Math.max(settings.roughness.minVal, settings.roughness.maxVal);
  for (let i = 0; i < count; i++) {
    // Darker crevices & deeper height tend to be rougher; bright polished pixels smoother
    const smoothSource = lum[i] * (1 - hw) + heightField[i] * hw;
    let smoothness = clamp01(
      (smoothSource - 0.5) * settings.roughness.contrast + 0.5 + settings.roughness.brightness
    );
    if (settings.roughness.invert) smoothness = 1 - smoothness;
    const rawOut = settings.roughness.outputMode === 'smoothness' ? smoothness : 1 - smoothness;
    const mapped = rMin + (rMax - rMin) * clamp01(rawOut);
    writeGray(roughnessRgba, i, mapped);
  }

  // 5. Ambient Occlusion Map (multi-radius local height cavity occlusion)
  const aoNear = tileableBlur(heightField, width, height, Math.max(1, Math.round(settings.ao.spread * 0.45)));
  const aoFar = tileableBlur(heightField, width, height, Math.max(2, Math.round(settings.ao.spread)));
  const aoRgba = new Uint8ClampedArray(count * 4);
  for (let i = 0; i < count; i++) {
    const occNear = Math.max(0, aoNear[i] - heightField[i]);
    const occFar = Math.max(0, aoFar[i] - heightField[i]);
    const occ = (occNear * 0.6 + occFar * 0.85) * settings.ao.strength;
    let ao = clamp01(1 - occ + settings.ao.bias);
    ao = clamp01((ao - 0.5) * settings.ao.contrast + 0.5);
    writeGray(aoRgba, i, ao);
  }

  // 6. Edge / Cavity Curvature Map (Difference of Gaussians on height)
  const edgeBlur = tileableBlur(heightField, width, height, Math.max(1, Math.round(settings.edge.radius)));
  const edgeRgba = new Uint8ClampedArray(count * 4);
  for (let i = 0; i < count; i++) {
    const diff = (heightField[i] - edgeBlur[i]) * settings.edge.strength;
    const e = clamp01((diff * settings.edge.contrast) + 0.5);
    writeGray(edgeRgba, i, e);
  }

  return {
    width,
    height,
    heightField,
    maps: {
      height: heightRgba,
      normal: normalRgba,
      metallic: metallicRgba,
      roughness: roughnessRgba,
      ao: aoRgba,
      edge: edgeRgba,
    },
  };
}

/**
 * Loads an image dataUrl onto an offscreen canvas at the target square resolution
 * (preserving aspect ratio when non-square by using width/height proportional to maxDim).
 */
export async function loadImageRgba(
  dataUrl: string,
  maxSize: number
): Promise<{ rgba: Uint8ClampedArray; width: number; height: number }> {
  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error('Gagal memuat gambar sumber.'));
    el.src = dataUrl;
  });
  const natW = img.naturalWidth || img.width || maxSize;
  const natH = img.naturalHeight || img.height || maxSize;
  const scale = Math.min(1, maxSize / Math.max(natW, natH));
  const width = Math.max(32, Math.round(natW * scale));
  const height = Math.max(32, Math.round(natH * scale));
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D tidak tersedia.');
  ctx.drawImage(img, 0, 0, width, height);
  const data = ctx.getImageData(0, 0, width, height);
  return { rgba: data.data, width, height };
}

export function rgbaToDataUrl(rgba: Uint8ClampedArray, width: number, height: number): string {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';
  const img = new ImageData(new Uint8ClampedArray(rgba), width, height);
  ctx.putImageData(img, 0, 0);
  return canvas.toDataURL('image/png');
}

export interface PbrWireMapEntry {
  blockId: string;
  name: string;
  dataUrl: string;
}

export interface BuildPbrGraphOptions {
  currentNodes: MaterialNode[];
  currentLinks: MaterialLink[];
  diffuse: PbrWireMapEntry;
  normal?: PbrWireMapEntry;
  normalStrength?: number;
  roughness?: PbrWireMapEntry;
  metallic?: PbrWireMapEntry;
  ao?: PbrWireMapEntry;
  aoIntensity?: number;
  height?: PbrWireMapEntry;
  displacementScale?: number;
}

/**
 * Wires generated Materialize PBR Data-Blocks into a Blender-style Material Node Graph:
 * - Reuses existing Texture Coordinate + Mapping chain (or creates one if absent).
 * - Connects Base Color, Roughness, Metallic, AO, Height (Displacement), and Normal (via Normal Map node).
 * - Sets scalar roughness/metallic to 1.0 when mapped so Three.js doesn't dim the map values.
 */
export function buildPbrNodeGraphFromMaps(opts: BuildPbrGraphOptions): {
  materialNodes: MaterialNode[];
  materialLinks: MaterialLink[];
} {
  const nodes = [...opts.currentNodes];
  const links = [...opts.currentLinks];

  const coordNode = nodes.find((n) => n.type === 'textureCoordinate');
  let mappingNode = nodes.find((n) => n.type === 'mapping');
  const coordId = coordNode?.id ?? 'pbr-tex-coord';
  if (!coordNode) {
    nodes.unshift({ id: coordId, type: 'textureCoordinate', name: 'Texture Coordinate' });
  }
  if (!mappingNode) {
    mappingNode = {
      id: 'pbr-mapping',
      type: 'mapping',
      name: 'Mapping',
      mappingType: 'point',
      location: [0, 0, 0],
      rotation: [0, 0, 0],
      scale: [1, 1, 1],
    };
    const cIdx = nodes.findIndex((n) => n.id === coordId);
    nodes.splice(Math.max(0, cIdx + 1), 0, mappingNode);
  }
  const mappingId = mappingNode.id;

  const ensureLink = (fromNodeId: string, fromSocket: string, toNodeId: string, toSocket: string) => {
    for (let i = links.length - 1; i >= 0; i--) {
      if (links[i].toNodeId === toNodeId && links[i].toSocket === toSocket) {
        links.splice(i, 1);
      }
    }
    links.push({
      id: `link-${fromNodeId}-${toNodeId}-${toSocket}`,
      fromNodeId,
      fromSocket,
      toNodeId,
      toSocket,
    });
  };

  if (!links.some((l) => l.toNodeId === mappingId && l.toSocket === 'vector')) {
    ensureLink(coordId, 'uv', mappingId, 'vector');
  }

  let outputNode = nodes.find((n) => n.type === 'output');
  if (!outputNode) {
    outputNode = { id: 'material-output', type: 'output', name: 'Material Output' };
    nodes.push(outputNode);
  }
  let bsdfNode = nodes.find((n) => n.type === 'principled');
  if (!bsdfNode) {
    bsdfNode = {
      id: 'material-principled',
      type: 'principled',
      name: 'Principled BSDF',
      roughness: 0.6,
      metallic: 0,
      specular: 0.5,
      aoIntensity: 1,
      displacementScale: 0.04,
    };
    const oIdx = nodes.findIndex((n) => n.id === outputNode!.id);
    nodes.splice(Math.max(0, oIdx), 0, bsdfNode);
  }
  const bsdfId = bsdfNode.id;

  // Update BSDF scalar multipliers so Three.js multiplies maps at full range (1.0)
  const bsdfPatch: Partial<MaterialNode> = {};
  if (opts.roughness) bsdfPatch.roughness = 1;
  if (opts.metallic) bsdfPatch.metallic = 1;
  if (opts.ao) bsdfPatch.aoIntensity = opts.aoIntensity ?? bsdfNode.aoIntensity ?? 1;
  if (opts.height) bsdfPatch.displacementScale = opts.displacementScale ?? bsdfNode.displacementScale ?? 0.04;
  const bIdx = nodes.findIndex((n) => n.id === bsdfId);
  if (bIdx >= 0) nodes[bIdx] = { ...nodes[bIdx], ...bsdfPatch };

  const upsertTexNode = (slotKey: string, label: string, entry: PbrWireMapEntry): string => {
    const id = `pbr-tex-${slotKey}`;
    const existingIdx = nodes.findIndex((n) => n.id === id);
    const texNode: MaterialNode = {
      id,
      type: 'imageTexture',
      name: label,
      imageBlockId: entry.blockId,
      imageName: entry.name,
      imageDataUrl: entry.dataUrl,
    };
    if (existingIdx >= 0) {
      nodes[existingIdx] = { ...nodes[existingIdx], ...texNode };
    } else {
      const insertAt = Math.max(0, nodes.findIndex((n) => n.id === bsdfId));
      nodes.splice(insertAt, 0, texNode);
    }
    ensureLink(mappingId, 'vector', id, 'vector');
    return id;
  };

  // Base Color (Diffuse / Albedo)
  const diffId = upsertTexNode('diffuse', 'Base Color (Diffuse)', opts.diffuse);
  ensureLink(diffId, 'color', bsdfId, 'baseColor');

  if (opts.roughness) {
    const roughId = upsertTexNode('roughness', 'Roughness Map', opts.roughness);
    ensureLink(roughId, 'color', bsdfId, 'roughness');
  }
  if (opts.metallic) {
    const metalId = upsertTexNode('metallic', 'Metallic Map', opts.metallic);
    ensureLink(metalId, 'color', bsdfId, 'metallic');
  }
  if (opts.ao) {
    const aoId = upsertTexNode('ao', 'Ambient Occlusion', opts.ao);
    ensureLink(aoId, 'color', bsdfId, 'ao');
  }
  if (opts.height) {
    const hId = upsertTexNode('height', 'Height / Displacement', opts.height);
    ensureLink(hId, 'color', bsdfId, 'height');
  }
  if (opts.normal) {
    const normTexId = upsertTexNode('normal', 'Normal Map Image', opts.normal);
    const normNodeId = 'pbr-normal-node';
    const existingNorm = nodes.findIndex((n) => n.id === normNodeId);
    const normNode: MaterialNode = {
      id: normNodeId,
      type: 'normalMap',
      name: 'Normal Map',
      strength: opts.normalStrength ?? 1,
    };
    if (existingNorm >= 0) {
      nodes[existingNorm] = { ...nodes[existingNorm], ...normNode };
    } else {
      const insertAt = Math.max(0, nodes.findIndex((n) => n.id === bsdfId));
      nodes.splice(insertAt, 0, normNode);
    }
    ensureLink(normTexId, 'color', normNodeId, 'color');
    ensureLink(normNodeId, 'normal', bsdfId, 'normal');
  }

  ensureLink(bsdfId, 'bsdf', outputNode.id, 'surface');

  return { materialNodes: nodes, materialLinks: links };
}
