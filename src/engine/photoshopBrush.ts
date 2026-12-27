/**
 * Photoshop-style brush engine, procedural tip library, binary .ABR/.PBR importer,
 * and IndexedDB persistence for imported custom brush tips.
 */

export interface BrushDynamicsSettings {
  hardness: number; // 0..100
  flow: number; // 1..100
  spacing: number; // 1..200 (% of brush size)
  roundness: number; // 5..100 (%)
  angle: number; // 0..360 (deg)
  flipX: boolean;
  flipY: boolean;
  sizeJitter: number; // 0..100 (%)
  angleJitter: number; // 0..100 (%)
  roundnessJitter: number; // 0..100 (%)
  followStrokeAngle: boolean;
  pressureSize: boolean;
  pressureOpacity: boolean;
  scatter: number; // 0..400 (% of brush size)
  scatterCount: number; // 1..6
  hueJitter: number; // 0..100 (%)
  saturationJitter: number; // 0..100 (%)
  brightnessJitter: number; // 0..100 (%)
  smoothing: number; // 0..100 (%)
  wetEdges: boolean;
  blend: GlobalCompositeOperation;
}

export type BrushTextureMode =
  | 'multiply'
  | 'subtract'
  | 'darken'
  | 'overlay'
  | 'colorDodge'
  | 'colorBurn'
  | 'linearBurn'
  | 'hardMix'
  | 'linearHeight'
  | 'height';

export const BRUSH_TEXTURE_MODES: Array<{ id: BrushTextureMode; label: string }> = [
  { id: 'multiply', label: 'Multiply' },
  { id: 'subtract', label: 'Subtract' },
  { id: 'darken', label: 'Darken' },
  { id: 'overlay', label: 'Overlay' },
  { id: 'colorDodge', label: 'Color Dodge' },
  { id: 'colorBurn', label: 'Color Burn' },
  { id: 'linearBurn', label: 'Linear Burn' },
  { id: 'hardMix', label: 'Hard Mix' },
  { id: 'linearHeight', label: 'Linear Height' },
  { id: 'height', label: 'Height' },
];

export interface BrushTextureSettings {
  enabled: boolean;
  patternId: string;
  mode: BrushTextureMode;
  invert: boolean;
  scale: number; // 20..400 (%)
  brightness: number; // -150..150
  contrast: number; // -50..100
  depth: number; // 0..100 (%)
  minimumDepth: number; // 0..100 (%) (used when textureEachTip is on)
  depthJitter: number; // 0..100 (%) (used when textureEachTip is on)
  textureEachTip: boolean;
}

export const DEFAULT_BRUSH_TEXTURE: BrushTextureSettings = {
  enabled: false,
  patternId: 'tex-paper',
  mode: 'height',
  invert: false,
  scale: 100,
  brightness: 0,
  contrast: 0,
  depth: 65,
  minimumDepth: 0,
  depthJitter: 0,
  textureEachTip: false,
};

export interface BrushTexturePattern {
  id: string;
  name: string;
  source: 'builtin' | 'custom';
  dataUrl: string;
  width: number;
  height: number;
}

export const DEFAULT_BRUSH_DYNAMICS: BrushDynamicsSettings = {
  hardness: 85,
  flow: 100,
  spacing: 14,
  roundness: 100,
  angle: 0,
  flipX: false,
  flipY: false,
  sizeJitter: 0,
  angleJitter: 0,
  roundnessJitter: 0,
  followStrokeAngle: false,
  pressureSize: true,
  pressureOpacity: false,
  scatter: 0,
  scatterCount: 1,
  hueJitter: 0,
  saturationJitter: 0,
  brightnessJitter: 0,
  smoothing: 18,
  wetEdges: false,
  blend: 'source-over',
};

export interface BrushTipShape {
  id: string;
  name: string;
  source: 'builtin' | 'abr' | 'image' | 'json';
  /** White-on-transparent PNG data URL representing the alpha mask (used for tinting to any color). */
  dataUrl: string;
  width: number;
  height: number;
  /** Optional preset defaults applied when the user selects this brush tip. */
  defaults?: Partial<BrushDynamicsSettings> & { size?: number; opacity?: number };
}

export interface BrushImportResult {
  tips: BrushTipShape[];
  formatLabel: string;
  warnings: string[];
}

// ---------------------------------------------------------------------------
// Deterministic pseudo-random helper for clean procedural built-in tips
// ---------------------------------------------------------------------------
function makeRng(seed: number) {
  let s = seed | 0;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function createTipCanvas(dim = 128): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const canvas = document.createElement('canvas');
  canvas.width = dim;
  canvas.height = dim;
  const ctx = canvas.getContext('2d')!;
  return [canvas, ctx];
}

let cachedBuiltinTips: BrushTipShape[] | null = null;

/**
 * Generates the built-in Photoshop-inspired brush tip library lazily on the client.
 * Round parametric tips (`hard`, `soft`, `airbrush`, `pencil`) still support dynamic hardness.
 */
export function getBuiltinBrushTips(): BrushTipShape[] {
  if (cachedBuiltinTips) return cachedBuiltinTips;
  if (typeof document === 'undefined') return [];

  const tips: BrushTipShape[] = [];

  // 1. Hard Round
  {
    const [c, ctx] = createTipCanvas(128);
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(64, 64, 58, 0, Math.PI * 2);
    ctx.fill();
    tips.push({
      id: 'builtin-hard',
      name: 'Hard Round',
      source: 'builtin',
      dataUrl: c.toDataURL('image/png'),
      width: 128,
      height: 128,
      defaults: { hardness: 96, flow: 100, spacing: 10, roundness: 100, angle: 0, scatter: 0, scatterCount: 1, sizeJitter: 0, angleJitter: 0, followStrokeAngle: false, wetEdges: false },
    });
  }

  // 2. Soft Round
  {
    const [c, ctx] = createTipCanvas(128);
    const g = ctx.createRadialGradient(64, 64, 6, 64, 64, 60);
    g.addColorStop(0, 'rgba(255,255,255,1)');
    g.addColorStop(0.55, 'rgba(255,255,255,0.55)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 128, 128);
    tips.push({
      id: 'builtin-soft',
      name: 'Soft Round',
      source: 'builtin',
      dataUrl: c.toDataURL('image/png'),
      width: 128,
      height: 128,
      defaults: { hardness: 25, flow: 65, spacing: 10, roundness: 100, angle: 0, scatter: 0, scatterCount: 1, sizeJitter: 0, angleJitter: 0, followStrokeAngle: false, wetEdges: false },
    });
  }

  // 3. Airbrush
  {
    const [c, ctx] = createTipCanvas(128);
    const g = ctx.createRadialGradient(64, 64, 0, 64, 64, 62);
    g.addColorStop(0, 'rgba(255,255,255,0.85)');
    g.addColorStop(0.35, 'rgba(255,255,255,0.32)');
    g.addColorStop(0.75, 'rgba(255,255,255,0.06)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 128, 128);
    tips.push({
      id: 'builtin-airbrush',
      name: 'Airbrush',
      source: 'builtin',
      dataUrl: c.toDataURL('image/png'),
      width: 128,
      height: 128,
      defaults: { hardness: 5, flow: 28, spacing: 8, roundness: 100, angle: 0, scatter: 0, scatterCount: 1, sizeJitter: 0, angleJitter: 0, followStrokeAngle: false, wetEdges: false },
    });
  }

  // 4. Pencil (crisp textured grain core)
  {
    const [c, ctx] = createTipCanvas(128);
    const rng = makeRng(1042);
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(64, 64, 52, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalCompositeOperation = 'destination-out';
    for (let i = 0; i < 420; i++) {
      const a = rng() * Math.PI * 2;
      const r = Math.sqrt(rng()) * 56;
      const x = 64 + Math.cos(a) * r;
      const y = 64 + Math.sin(a) * r;
      ctx.globalAlpha = rng() * 0.55;
      ctx.fillRect(x, y, 2 + rng() * 3, 2 + rng() * 3);
    }
    tips.push({
      id: 'builtin-pencil',
      name: 'Pencil',
      source: 'builtin',
      dataUrl: c.toDataURL('image/png'),
      width: 128,
      height: 128,
      defaults: { hardness: 100, flow: 88, spacing: 7, roundness: 100, angle: 0, angleJitter: 35, scatter: 0, scatterCount: 1, sizeJitter: 0, followStrokeAngle: false, wetEdges: false },
    });
  }

  // 5. Flat Calligraphy
  {
    const [c, ctx] = createTipCanvas(128);
    ctx.save();
    ctx.translate(64, 64);
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.ellipse(0, 0, 58, 16, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    tips.push({
      id: 'builtin-calligraphy',
      name: 'Calligraphy',
      source: 'builtin',
      dataUrl: c.toDataURL('image/png'),
      width: 128,
      height: 128,
      defaults: { hardness: 100, flow: 100, spacing: 4, roundness: 100, angle: 35, followStrokeAngle: false, angleJitter: 0, scatter: 0, scatterCount: 1, sizeJitter: 0, wetEdges: false },
    });
  }

  // 6. Charcoal / Chalk
  {
    const [c, ctx] = createTipCanvas(128);
    const rng = makeRng(3311);
    for (let i = 0; i < 650; i++) {
      const rx = (rng() - 0.5) * 98;
      const ry = (rng() - 0.5) * 76;
      const d = Math.hypot(rx / 49, ry / 38);
      if (d > 1) continue;
      ctx.globalAlpha = (1 - d * d) * (0.25 + rng() * 0.75);
      ctx.fillStyle = '#ffffff';
      const w = 2 + rng() * 7;
      const h = 2 + rng() * 5;
      ctx.fillRect(64 + rx - w / 2, 64 + ry - h / 2, w, h);
    }
    tips.push({
      id: 'builtin-charcoal',
      name: 'Charcoal',
      source: 'builtin',
      dataUrl: c.toDataURL('image/png'),
      width: 128,
      height: 128,
      defaults: { hardness: 70, flow: 85, spacing: 10, roundness: 85, angle: 18, angleJitter: 45, sizeJitter: 12, followStrokeAngle: false, scatter: 0, scatterCount: 1, wetEdges: false },
    });
  }

  // 7. Dry Bristle (painterly streaks)
  {
    const [c, ctx] = createTipCanvas(128);
    const rng = makeRng(7721);
    for (let i = 0; i < 42; i++) {
      const angle = rng() * Math.PI * 2;
      const dist = Math.sqrt(rng()) * 44;
      const x = 64 + Math.cos(angle) * dist;
      const y = 64 + Math.sin(angle) * dist * 0.58;
      const r = 3 + rng() * 7;
      const g = ctx.createRadialGradient(x, y, 0, x, y, r);
      g.addColorStop(0, `rgba(255,255,255,${0.5 + rng() * 0.5})`);
      g.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
    }
    tips.push({
      id: 'builtin-bristle',
      name: 'Dry Bristle',
      source: 'builtin',
      dataUrl: c.toDataURL('image/png'),
      width: 128,
      height: 128,
      defaults: { hardness: 80, flow: 80, spacing: 5, roundness: 100, angle: 0, followStrokeAngle: true, angleJitter: 8, sizeJitter: 5, scatter: 0, scatterCount: 1, wetEdges: true },
    });
  }

  // 8. Spatter / Grain
  {
    const [c, ctx] = createTipCanvas(128);
    const rng = makeRng(9012);
    ctx.fillStyle = '#ffffff';
    for (let i = 0; i < 36; i++) {
      const a = rng() * Math.PI * 2;
      const d = Math.pow(rng(), 0.72) * 56;
      const r = 1.5 + Math.pow(rng(), 2) * 11;
      ctx.globalAlpha = 0.45 + rng() * 0.55;
      ctx.beginPath();
      ctx.ellipse(64 + Math.cos(a) * d, 64 + Math.sin(a) * d, r, r * (0.65 + rng() * 0.35), rng() * Math.PI, 0, Math.PI * 2);
      ctx.fill();
    }
    tips.push({
      id: 'builtin-spatter',
      name: 'Spatter',
      source: 'builtin',
      dataUrl: c.toDataURL('image/png'),
      width: 128,
      height: 128,
      defaults: { hardness: 90, flow: 90, spacing: 26, roundness: 100, angle: 0, angleJitter: 100, sizeJitter: 35, scatter: 65, scatterCount: 2, followStrokeAngle: false, wetEdges: false },
    });
  }

  // 9. Cloud / Smoke
  {
    const [c, ctx] = createTipCanvas(128);
    const rng = makeRng(5588);
    for (let i = 0; i < 18; i++) {
      const a = rng() * Math.PI * 2;
      const d = rng() * 30;
      const x = 64 + Math.cos(a) * d;
      const y = 64 + Math.sin(a) * d * 0.8;
      const r = 18 + rng() * 24;
      const g = ctx.createRadialGradient(x, y, 0, x, y, r);
      g.addColorStop(0, `rgba(255,255,255,${0.14 + rng() * 0.16})`);
      g.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
    }
    tips.push({
      id: 'builtin-cloud',
      name: 'Cloud',
      source: 'builtin',
      dataUrl: c.toDataURL('image/png'),
      width: 128,
      height: 128,
      defaults: { hardness: 10, flow: 45, spacing: 22, roundness: 100, angle: 0, angleJitter: 100, sizeJitter: 30, scatter: 25, scatterCount: 1, followStrokeAngle: false, wetEdges: false },
    });
  }

  // 10. Leaf / Foliage
  {
    const [c, ctx] = createTipCanvas(128);
    ctx.fillStyle = '#ffffff';
    ctx.save();
    ctx.translate(64, 64);
    const leaves = [
      { x: 0, y: -22, rx: 14, ry: 28, r: 0 },
      { x: -24, y: 2, rx: 13, ry: 24, r: -0.95 },
      { x: 24, y: 2, rx: 13, ry: 24, r: 0.95 },
      { x: -16, y: 26, rx: 10, ry: 18, r: -1.6 },
      { x: 16, y: 26, rx: 10, ry: 18, r: 1.6 },
    ];
    leaves.forEach((l) => {
      ctx.save();
      ctx.translate(l.x, l.y);
      ctx.rotate(l.r);
      ctx.beginPath();
      ctx.moveTo(0, -l.ry);
      ctx.bezierCurveTo(l.rx * 1.4, -l.ry * 0.2, l.rx * 1.2, l.ry * 0.7, 0, l.ry);
      ctx.bezierCurveTo(-l.rx * 1.2, l.ry * 0.7, -l.rx * 1.4, -l.ry * 0.2, 0, -l.ry);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    });
    ctx.restore();
    tips.push({
      id: 'builtin-leaf',
      name: 'Foliage',
      source: 'builtin',
      dataUrl: c.toDataURL('image/png'),
      width: 128,
      height: 128,
      defaults: { hardness: 95, flow: 100, spacing: 38, roundness: 100, angle: 0, angleJitter: 100, sizeJitter: 35, scatter: 95, scatterCount: 2, hueJitter: 10, saturationJitter: 12, brightnessJitter: 18, followStrokeAngle: false, wetEdges: false },
    });
  }

  cachedBuiltinTips = tips;
  return tips;
}

export function isParametricRoundTip(tipId: string): boolean {
  return tipId === 'builtin-hard' || tipId === 'builtin-soft' || tipId === 'builtin-airbrush';
}

// ---------------------------------------------------------------------------
// Color jitter helpers (RGB <-> HSL)
// ---------------------------------------------------------------------------
function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '');
  const full = clean.length === 3 ? clean.split('').map((c) => c + c).join('') : clean.padEnd(6, '0');
  const num = parseInt(full.slice(0, 6), 16);
  if (!Number.isFinite(num)) return [255, 255, 255];
  return [(num >> 16) & 255, (num >> 8) & 255, num & 255];
}

function rgbToHsl(r: number, g: number, b: number): [number, number, number] {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const l = (max + min) / 2;
  if (max === min) return [0, 0, l];
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h = 0;
  if (max === rn) h = (gn - bn) / d + (gn < bn ? 6 : 0);
  else if (max === gn) h = (bn - rn) / d + 2;
  else h = (rn - gn) / d + 4;
  return [h / 6, s, l];
}

function hslToRgb(h: number, s: number, l: number): [number, number, number] {
  if (s === 0) {
    const v = Math.round(l * 255);
    return [v, v, v];
  }
  const hue2rgb = (p: number, q: number, t: number) => {
    let tt = t;
    if (tt < 0) tt += 1;
    if (tt > 1) tt -= 1;
    if (tt < 1 / 6) return p + (q - p) * 6 * tt;
    if (tt < 1 / 2) return q;
    if (tt < 2 / 3) return p + (q - p) * (2 / 3 - tt) * 6;
    return p;
  };
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
  const p = 2 * l - q;
  return [
    Math.round(hue2rgb(p, q, h + 1 / 3) * 255),
    Math.round(hue2rgb(p, q, h) * 255),
    Math.round(hue2rgb(p, q, h - 1 / 3) * 255),
  ];
}

function rgbToHex(r: number, g: number, b: number): string {
  const clamp = (v: number) => Math.max(0, Math.min(255, v | 0)).toString(16).padStart(2, '0');
  return `#${clamp(r)}${clamp(g)}${clamp(b)}`;
}

export function applyColorJitter(
  hex: string,
  hueJitter: number,
  satJitter: number,
  briJitter: number
): string {
  if (hueJitter <= 0 && satJitter <= 0 && briJitter <= 0) return hex;
  const [r, g, b] = hexToRgb(hex);
  let [h, s, l] = rgbToHsl(r, g, b);
  if (hueJitter > 0) h = (h + (Math.random() - 0.5) * (hueJitter / 100) + 1) % 1;
  if (satJitter > 0) s = Math.max(0, Math.min(1, s + (Math.random() - 0.5) * (satJitter / 100)));
  if (briJitter > 0) l = Math.max(0, Math.min(1, l + (Math.random() - 0.5) * (briJitter / 100)));
  const [rr, gg, bb] = hslToRgb(h, s, l);
  return rgbToHex(rr, gg, bb);
}

// ---------------------------------------------------------------------------
// PackBits RLE decoder used by Adobe Photoshop .ABR files
// ---------------------------------------------------------------------------
function decodePackBitsRows(
  view: DataView,
  rowOffsetsStart: number,
  height: number,
  width: number,
  depthBytes: number,
  dataEnd: number
): { pixels: Uint8Array; nextOffset: number } | null {
  const expectedRowBytes = width * depthBytes;
  const rowCounts: number[] = new Array(height);
  let cursor = rowOffsetsStart;
  if (cursor + height * 2 > dataEnd) return null;
  for (let y = 0; y < height; y++) {
    rowCounts[y] = view.getUint16(cursor, false);
    cursor += 2;
  }

  const out = new Uint8Array(height * expectedRowBytes);
  for (let y = 0; y < height; y++) {
    const count = rowCounts[y];
    const rowEnd = cursor + count;
    if (rowEnd > dataEnd) return null;
    let dst = y * expectedRowBytes;
    const dstEnd = dst + expectedRowBytes;
    while (cursor < rowEnd && dst < dstEnd) {
      const n = view.getInt8(cursor++);
      if (n >= 0) {
        const lit = n + 1;
        for (let k = 0; k < lit && cursor < rowEnd && dst < dstEnd; k++) {
          out[dst++] = view.getUint8(cursor++);
        }
      } else if (n > -128) {
        const rep = 1 - n;
        if (cursor >= rowEnd) break;
        const val = view.getUint8(cursor++);
        for (let k = 0; k < rep && dst < dstEnd; k++) {
          out[dst++] = val;
        }
      }
      // n === -128 is a no-op in PackBits
    }
    cursor = rowEnd;
  }
  return { pixels: out, nextOffset: cursor };
}

function readAscii(view: DataView, offset: number, length: number): string {
  let s = '';
  for (let i = 0; i < length && offset + i < view.byteLength; i++) {
    s += String.fromCharCode(view.getUint8(offset + i));
  }
  return s;
}

/**
 * Extracts UTF-16BE brush names from an ABR v6+ `desc` section (best-effort; never throws).
 */
function extractDescriptorNames(view: DataView, start: number, end: number): string[] {
  const names: string[] = [];
  let cursor = start;
  const limit = Math.min(end, view.byteLength) - 8;
  while (cursor < limit) {
    // Look for Adobe Descriptor key 'Nm  ' followed by 'TEXT' type marker
    if (
      view.getUint8(cursor) === 0x4e && // N
      view.getUint8(cursor + 1) === 0x6d && // m
      view.getUint8(cursor + 2) === 0x20 && // ' '
      view.getUint8(cursor + 3) === 0x20 && // ' '
      view.getUint8(cursor + 4) === 0x54 && // T
      view.getUint8(cursor + 5) === 0x45 && // E
      view.getUint8(cursor + 6) === 0x58 && // X
      view.getUint8(cursor + 7) === 0x54 // T
    ) {
      const strLenPos = cursor + 8;
      if (strLenPos + 4 <= end) {
        const charCount = view.getUint32(strLenPos, false);
        const bytesStart = strLenPos + 4;
        if (charCount > 0 && charCount < 160 && bytesStart + charCount * 2 <= end) {
          let name = '';
          for (let i = 0; i < charCount; i++) {
            const code = view.getUint16(bytesStart + i * 2, false);
            if (code !== 0) name += String.fromCharCode(code);
          }
          const trimmed = name.trim();
          if (trimmed && trimmed !== 'Brsh') names.push(trimmed);
          cursor = bytesStart + charCount * 2;
          continue;
        }
      }
    }
    cursor++;
  }
  return names;
}

/**
 * Converts a raw grayscale alpha buffer (8-bit or 16-bit big-endian) into a white-on-transparent
 * PNG brush tip mask, capped to `maxDim` pixels for smooth 60fps painting.
 */
function alphaBufferToTip(
  pixels: Uint8Array,
  width: number,
  height: number,
  depth: number,
  name: string,
  source: 'abr' | 'image',
  stampIndex: number
): BrushTipShape | null {
  if (width <= 0 || height <= 0 || width > 8192 || height > 8192) return null;
  const maxDim = 256;
  const srcCanvas = document.createElement('canvas');
  srcCanvas.width = width;
  srcCanvas.height = height;
  const sctx = srcCanvas.getContext('2d');
  if (!sctx) return null;
  const imgData = sctx.createImageData(width, height);
  const data = imgData.data;

  // Compute alpha density & verify non-empty tip
  let maxAlpha = 0;
  let edgeSum = 0;
  let edgeCount = 0;
  const is16 = depth === 16;
  const pxCount = width * height;
  const alphaBuf = new Uint8Array(pxCount);

  for (let i = 0; i < pxCount; i++) {
    let val = 0;
    if (is16) {
      const idx = i * 2;
      if (idx + 1 < pixels.length) {
        val = pixels[idx]; // High byte of 16-bit big-endian sample
      }
    } else if (i < pixels.length) {
      val = pixels[i];
    }
    alphaBuf[i] = val;
    if (val > maxAlpha) maxAlpha = val;
  }
  if (maxAlpha < 4) return null;

  // Sample border pixels: if border is mostly opaque (>200) and center is darker, invert automatically.
  for (let x = 0; x < width; x++) {
    edgeSum += alphaBuf[x] + alphaBuf[(height - 1) * width + x];
    edgeCount += 2;
  }
  const avgEdge = edgeCount > 0 ? edgeSum / edgeCount : 0;
  const invert = avgEdge > 210;

  for (let i = 0; i < pxCount; i++) {
    const a = invert ? 255 - alphaBuf[i] : alphaBuf[i];
    const p = i * 4;
    data[p] = 255;
    data[p + 1] = 255;
    data[p + 2] = 255;
    data[p + 3] = a;
  }
  sctx.putImageData(imgData, 0, 0);

  // Fit inside square canvas preserving aspect ratio so rotation & preview never clip
  const largest = Math.max(width, height);
  const scale = largest > maxDim ? maxDim / largest : 1;
  const outDim = Math.max(32, Math.min(maxDim, Math.ceil(largest * scale)));
  const outCanvas = document.createElement('canvas');
  outCanvas.width = outDim;
  outCanvas.height = outDim;
  const octx = outCanvas.getContext('2d');
  if (!octx) return null;
  const drawW = Math.max(1, width * scale);
  const drawH = Math.max(1, height * scale);
  octx.drawImage(srcCanvas, (outDim - drawW) / 2, (outDim - drawH) / 2, drawW, drawH);

  return {
    id: `abr-${Date.now()}-${stampIndex}-${Math.random().toString(36).slice(2, 6)}`,
    name,
    source,
    dataUrl: outCanvas.toDataURL('image/png'),
    width: outDim,
    height: outDim,
    defaults: {
      hardness: 100,
      flow: 100,
      spacing: 14,
      roundness: 100,
      angle: 0,
    },
  };
}

function parseAbrLegacy(view: DataView, version: number, baseName: string): BrushImportResult {
  const tips: BrushTipShape[] = [];
  const warnings: string[] = [];
  if (view.byteLength < 4) {
    return { tips, formatLabel: `Photoshop ABR v${version}`, warnings: ['File terlalu pendek.'] };
  }
  const count = view.getUint16(2, false);
  let cursor = 4;
  for (let i = 0; i < count && cursor + 6 <= view.byteLength; i++) {
    const brushType = view.getUint16(cursor, false);
    const brushSize = view.getUint32(cursor + 2, false);
    const recordStart = cursor + 6;
    const recordEnd = recordStart + brushSize;
    if (recordEnd > view.byteLength) {
      warnings.push(`Brush #${i + 1} melebihi ukuran file.`);
      break;
    }
    cursor = recordEnd;
    if (brushType !== 2) continue; // 1 = computed round tip, 2 = sampled tip

    let p = recordStart + 4; // misc
    const spacing = p + 2 <= recordEnd ? view.getUint16(p, false) : 14;
    p += 2;
    let tipName = `${baseName} ${tips.length + 1}`;
    if (version === 2) {
      if (p + 4 > recordEnd) continue;
      const nameLen = view.getUint32(p, false);
      p += 4;
      if (nameLen > 0 && nameLen < 200 && p + nameLen * 2 <= recordEnd) {
        let s = '';
        for (let k = 0; k < nameLen; k++) {
          const ch = view.getUint16(p + k * 2, false);
          if (ch) s += String.fromCharCode(ch);
        }
        if (s.trim()) tipName = s.trim();
      }
      p += nameLen * 2;
    }
    if (p + 19 > recordEnd) continue;
    p += 1; // antialiasing
    p += 8; // short bounds
    const top = view.getInt32(p, false);
    const left = view.getInt32(p + 4, false);
    const bottom = view.getInt32(p + 8, false);
    const right = view.getInt32(p + 12, false);
    p += 16;
    if (p + 3 > recordEnd) continue;
    const depth = view.getUint16(p, false);
    const compression = view.getUint8(p + 2);
    p += 3;

    const width = right - left;
    const height = bottom - top;
    if (width <= 0 || height <= 0 || width > 4096 || height > 4096) continue;
    const depthBytes = depth === 16 ? 2 : 1;

    let pixels: Uint8Array | null = null;
    if (compression === 0) {
      const len = width * height * depthBytes;
      if (p + len <= recordEnd) {
        pixels = new Uint8Array(view.buffer, view.byteOffset + p, len);
      }
    } else if (compression === 1) {
      const decoded = decodePackBitsRows(view, p, height, width, depthBytes, recordEnd);
      if (decoded) pixels = decoded.pixels;
    }
    if (!pixels) {
      warnings.push(`Brush "${tipName}" gagal didekode.`);
      continue;
    }
    const tip = alphaBufferToTip(pixels, width, height, depth, tipName, 'abr', tips.length);
    if (tip) {
      if (spacing >= 1 && spacing <= 200) {
        tip.defaults = { ...tip.defaults, spacing };
      }
      tips.push(tip);
    }
  }
  return { tips, formatLabel: `Photoshop ABR v${version}`, warnings };
}

function parseAbrModern(view: DataView, version: number, subVersion: number, baseName: string): BrushImportResult {
  const tips: BrushTipShape[] = [];
  const warnings: string[] = [];
  let cursor = 4;
  let sampleRange: [number, number] | null = null;
  let descNames: string[] = [];

  while (cursor + 12 <= view.byteLength) {
    const sig = readAscii(view, cursor, 4);
    if (sig !== '8BIM') {
      // Advance gently to recover if padding exists
      cursor += 1;
      continue;
    }
    const tag = readAscii(view, cursor + 4, 4);
    const sectionSize = view.getUint32(cursor + 8, false);
    const bodyStart = cursor + 12;
    const bodyEnd = bodyStart + sectionSize;
    if (bodyEnd > view.byteLength) break;

    if (tag === 'samp') {
      sampleRange = [bodyStart, bodyEnd];
    } else if (tag === 'desc') {
      descNames = extractDescriptorNames(view, bodyStart, bodyEnd);
    }
    // Sections are 4-byte aligned in ABR v6+
    const paddedSize = (sectionSize + 3) & ~3;
    cursor = bodyStart + paddedSize;
  }

  if (!sampleRange) {
    warnings.push('Tidak ditemukan data tip "samp" di dalam file brush.');
    return { tips, formatLabel: `Photoshop ABR v${version}.${subVersion}`, warnings };
  }

  let [p, end] = sampleRange;
  let index = 0;
  // Sub-version header offset between sample length and image bounds:
  // v6.1 uses 47 bytes after uuidLen; v6.2+ (CS–CC) uses ~264 bytes after uuidLen.
  const isV61 = version === 6 && subVersion === 1;

  while (p + 4 <= end) {
    const sampleSize = view.getUint32(p, false);
    const recStart = p + 4;
    const recEnd = recStart + sampleSize;
    if (sampleSize === 0 || recEnd > end) break;
    p = recStart + ((sampleSize + 3) & ~3);

    if (recStart + 37 > recEnd) continue;
    const pascalLen = view.getUint8(recStart + 36);
    const afterUuid = recStart + 37 + pascalLen;

    // Candidate header offsets handle v6.1, v6.2, v7, v9, v10 reliably across Photoshop versions.
    const candidateOffsets: number[] = isV61
      ? [recStart + 47, afterUuid + 10, recStart + 37]
      : [recStart + 301, afterUuid + 264, recStart + 302, recStart + 47, afterUuid + 10];

    let extracted = false;
    for (const hdr of candidateOffsets) {
      if (hdr + 19 > recEnd) continue;
      const top = view.getInt32(hdr, false);
      const left = view.getInt32(hdr + 4, false);
      const bottom = view.getInt32(hdr + 8, false);
      const right = view.getInt32(hdr + 12, false);
      const depth = view.getUint16(hdr + 16, false);
      const compression = view.getUint8(hdr + 18);
      const width = right - left;
      const height = bottom - top;
      if (
        width <= 1 ||
        height <= 1 ||
        width > 4096 ||
        height > 4096 ||
        (depth !== 8 && depth !== 16) ||
        (compression !== 0 && compression !== 1)
      ) {
        continue;
      }
      const depthBytes = depth === 16 ? 2 : 1;
      const dataStart = hdr + 19;
      let pixels: Uint8Array | null = null;
      if (compression === 0) {
        const len = width * height * depthBytes;
        if (dataStart + len <= recEnd) {
          pixels = new Uint8Array(view.buffer, view.byteOffset + dataStart, len);
        }
      } else {
        const decoded = decodePackBitsRows(view, dataStart, height, width, depthBytes, recEnd);
        if (decoded) pixels = decoded.pixels;
      }
      if (!pixels) continue;

      const tipName = descNames[index] || `${baseName} ${tips.length + 1}`;
      const tip = alphaBufferToTip(pixels, width, height, depth, tipName, 'abr', tips.length);
      if (tip) {
        tips.push(tip);
        extracted = true;
        break;
      }
    }
    if (!extracted && tips.length === 0 && index > 8) {
      // Avoid flooding warnings on huge packs
      warnings.push('Beberapa tip di dalam file menggunakan format khusus yang belum didukung.');
    }
    index++;
    if (tips.length >= 48) {
      warnings.push('Dibatasi 48 brush pertama agar performa tetap cepat.');
      break;
    }
  }

  return { tips, formatLabel: `Photoshop ABR v${version}.${subVersion}`, warnings };
}

/**
 * Converts an imported raster image (PNG/WebP/JPEG or renamed .pbr/.abr image) into a white-on-transparent brush mask.
 */
async function importImageAsBrushTip(blob: Blob, name: string): Promise<BrushTipShape> {
  const url = URL.createObjectURL(blob);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Gambar tip brush tidak valid.'));
      el.src = url;
    });
    const maxDim = 256;
    const largest = Math.max(img.width, img.height, 1);
    const scale = largest > maxDim ? maxDim / largest : 1;
    const outDim = Math.max(32, Math.min(maxDim, Math.ceil(largest * scale)));
    const canvas = document.createElement('canvas');
    canvas.width = outDim;
    canvas.height = outDim;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas tidak tersedia.');
    const drawW = Math.max(1, img.width * scale);
    const drawH = Math.max(1, img.height * scale);
    ctx.drawImage(img, (outDim - drawW) / 2, (outDim - drawH) / 2, drawW, drawH);

    const imgData = ctx.getImageData(0, 0, outDim, outDim);
    const d = imgData.data;
    let hasTransparency = false;
    for (let i = 3; i < d.length; i += 4) {
      if (d[i] < 245) {
        hasTransparency = true;
        break;
      }
    }
    for (let i = 0; i < d.length; i += 4) {
      const a = hasTransparency
        ? d[i + 3]
        : 255 - Math.round(0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]);
      d[i] = 255;
      d[i + 1] = 255;
      d[i + 2] = 255;
      d[i + 3] = Math.max(0, Math.min(255, a));
    }
    ctx.putImageData(imgData, 0, 0);

    return {
      id: `imgbrush-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      name,
      source: 'image',
      dataUrl: canvas.toDataURL('image/png'),
      width: outDim,
      height: outDim,
      defaults: { hardness: 100, flow: 100, spacing: 14, roundness: 100, angle: 0 },
    };
  } finally {
    URL.revokeObjectURL(url);
  }
}

function isPngMagic(bytes: Uint8Array): boolean {
  return bytes.length >= 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47;
}
function isJpegMagic(bytes: Uint8Array): boolean {
  return bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
}
function isWebpMagic(bytes: Uint8Array): boolean {
  return (
    bytes.length >= 12 &&
    bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46 &&
    bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50
  );
}

/**
 * Imports a Photoshop brush file (`.abr` or `.pbr`), raster tip image (`.png`/`.jpg`/`.webp`),
 * or JSON brush preset into usable BrushTipShape entries.
 */
export async function importPhotoshopBrushFile(file: File): Promise<BrushImportResult> {
  const baseName = file.name.replace(/\.[^.]+$/, '').trim() || 'Imported Brush';
  const buffer = await file.arrayBuffer();
  const bytes = new Uint8Array(buffer);

  if (bytes.length < 4) {
    throw new Error('File brush kosong atau rusak.');
  }

  // 1. Check raster image magic bytes (works even if a PNG/JPG/WebP was renamed to .pbr/.abr)
  if (isPngMagic(bytes) || isJpegMagic(bytes) || isWebpMagic(bytes)) {
    const tip = await importImageAsBrushTip(file, baseName);
    return { tips: [tip], formatLabel: 'Brush Tip Image', warnings: [] };
  }

  // 2. Check JSON brush pack/preset (some .pbr wrappers store JSON)
  const firstNonSpace = bytes.find((b) => b > 32);
  if (firstNonSpace === 0x7b /* { */ || firstNonSpace === 0x5b /* [ */) {
    try {
      const text = new TextDecoder('utf-8').decode(bytes);
      const parsed = JSON.parse(text) as unknown;
      const items = Array.isArray(parsed) ? parsed : [parsed];
      const tips: BrushTipShape[] = [];
      for (let i = 0; i < items.length; i++) {
        const entry = items[i] as Partial<BrushTipShape> | null;
        if (entry && typeof entry.dataUrl === 'string' && entry.dataUrl.startsWith('data:image/')) {
          tips.push({
            id: `jsonbrush-${Date.now()}-${i}-${Math.random().toString(36).slice(2, 6)}`,
            name: typeof entry.name === 'string' && entry.name.trim() ? entry.name.trim() : `${baseName} ${i + 1}`,
            source: 'json',
            dataUrl: entry.dataUrl,
            width: typeof entry.width === 'number' ? entry.width : 128,
            height: typeof entry.height === 'number' ? entry.height : 128,
            defaults: entry.defaults,
          });
        }
      }
      if (tips.length > 0) {
        return { tips, formatLabel: 'JSON Brush Pack', warnings: [] };
      }
    } catch {
      // Not valid JSON, continue to binary ABR check
    }
  }

  // 3. Parse Adobe Photoshop binary ABR format (supports both .abr and .pbr extensions)
  const view = new DataView(buffer);
  const version = view.getUint16(0, false);
  if (version === 1 || version === 2) {
    const result = parseAbrLegacy(view, version, baseName);
    if (result.tips.length === 0) {
      throw new Error('Tidak ditemukan brush tip sampel yang valid di dalam file ABR v' + version + '.');
    }
    return result;
  }
  if (version === 6 || version === 7 || version === 9 || version === 10) {
    const subVersion = view.getUint16(2, false);
    const result = parseAbrModern(view, version, subVersion, baseName);
    if (result.tips.length === 0) {
      throw new Error(
        result.warnings[0] ||
          `File ${result.formatLabel} tidak memiliki tip sampel yang dapat dibaca.`
      );
    }
    return result;
  }

  // 4. ZIP signature check (helpful message if user picked an archive-wrapped brush pack)
  if (bytes[0] === 0x50 && bytes[1] === 0x4b && (bytes[2] === 0x03 || bytes[2] === 0x05)) {
    throw new Error('File ini berupa arsip ZIP. Ekstrak file .abr atau gambar .png tip brush di dalamnya lalu import lagi.');
  }

  throw new Error('Format brush tidak dikenali. Gunakan file Photoshop Brush (.abr / .pbr) atau gambar tip PNG/WebP.');
}

// ---------------------------------------------------------------------------
// IndexedDB persistence for user-imported Photoshop brushes
// (Automatically wiped on Reset Scene because App.tsx deletes all origin DBs.)
// ---------------------------------------------------------------------------
const BRUSH_DB_NAME = 'zeliya-photoshop-brushes';
const BRUSH_STORE_NAME = 'tips';
const BRUSH_KEY = 'imported-tips';

function openBrushDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(BRUSH_DB_NAME, 1);
    req.onupgradeneeded = () => {
      if (!req.result.objectStoreNames.contains(BRUSH_STORE_NAME)) {
        req.result.createObjectStore(BRUSH_STORE_NAME);
      }
    };
    req.onsuccess = () => {
      const db = req.result;
      db.onversionchange = () => db.close();
      resolve(db);
    };
    req.onerror = () => reject(req.error);
  });
}

export async function loadImportedBrushTips(): Promise<BrushTipShape[]> {
  if (typeof indexedDB === 'undefined') return [];
  try {
    const db = await openBrushDb();
    return await new Promise<BrushTipShape[]>((resolve) => {
      const req = db.transaction(BRUSH_STORE_NAME, 'readonly').objectStore(BRUSH_STORE_NAME).get(BRUSH_KEY);
      req.onsuccess = () => {
        db.close();
        resolve(Array.isArray(req.result) ? (req.result as BrushTipShape[]) : []);
      };
      req.onerror = () => {
        db.close();
        resolve([]);
      };
    });
  } catch {
    return [];
  }
}

export async function saveImportedBrushTips(tips: BrushTipShape[]): Promise<void> {
  if (typeof indexedDB === 'undefined') return;
  try {
    const db = await openBrushDb();
    await new Promise<void>((resolve) => {
      const tx = db.transaction(BRUSH_STORE_NAME, 'readwrite');
      tx.objectStore(BRUSH_STORE_NAME).put(tips, BRUSH_KEY);
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        resolve();
      };
      tx.onabort = () => {
        db.close();
        resolve();
      };
    });
  } catch {
    // Ignore storage errors
  }
}

// ---------------------------------------------------------------------------
// Photoshop Brush Texture Engine: seamless procedural patterns, 10-mode math,
// custom image import, and IndexedDB persistence.
// ---------------------------------------------------------------------------

function hash2Periodic(ix: number, iy: number, period: number, seed: number): number {
  const x = ((ix % period) + period) % period;
  const y = ((iy % period) + period) % period;
  let n = Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(seed, 1442695041);
  n = (n ^ (n >>> 13)) | 0;
  n = Math.imul(n, 1274126177);
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}

function periodicValueNoise(u: number, v: number, freq: number, seed: number): number {
  const x = u * freq;
  const y = v * freq;
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const fx = x - x0;
  const fy = y - y0;
  const sx = fx * fx * (3 - 2 * fx);
  const sy = fy * fy * (3 - 2 * fy);
  const n00 = hash2Periodic(x0, y0, freq, seed);
  const n10 = hash2Periodic(x0 + 1, y0, freq, seed);
  const n01 = hash2Periodic(x0, y0 + 1, freq, seed);
  const n11 = hash2Periodic(x0 + 1, y0 + 1, freq, seed);
  const nx0 = n00 + (n10 - n00) * sx;
  const nx1 = n01 + (n11 - n01) * sx;
  return nx0 + (nx1 - nx0) * sy;
}

function periodicFbm(u: number, v: number, baseFreq: number, octaves: number, seed: number): number {
  let sum = 0;
  let amp = 0.5;
  let norm = 0;
  let freq = baseFreq;
  for (let i = 0; i < octaves; i++) {
    sum += periodicValueNoise(u, v, freq, seed + i * 97) * amp;
    norm += amp;
    amp *= 0.5;
    freq *= 2;
  }
  return norm > 0 ? sum / norm : 0.5;
}

let cachedBuiltinTextures: BrushTexturePattern[] | null = null;
const textureGrayCache = new Map<string, { data: Float32Array; width: number; height: number }>();

function buildGrayPattern(
  id: string,
  name: string,
  dim: number,
  sampleFn: (u: number, v: number, x: number, y: number) => number
): BrushTexturePattern {
  const canvas = document.createElement('canvas');
  canvas.width = dim;
  canvas.height = dim;
  const ctx = canvas.getContext('2d')!;
  const img = ctx.createImageData(dim, dim);
  const d = img.data;
  const gray = new Float32Array(dim * dim);
  for (let y = 0; y < dim; y++) {
    const v = y / dim;
    for (let x = 0; x < dim; x++) {
      const u = x / dim;
      const val = Math.max(0, Math.min(1, sampleFn(u, v, x, y)));
      gray[y * dim + x] = val;
      const c = Math.round(val * 255);
      const p = (y * dim + x) * 4;
      d[p] = c;
      d[p + 1] = c;
      d[p + 2] = c;
      d[p + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  textureGrayCache.set(id, { data: gray, width: dim, height: dim });
  return {
    id,
    name,
    source: 'builtin',
    dataUrl: canvas.toDataURL('image/png'),
    width: dim,
    height: dim,
  };
}

/** Lazily generates 8 seamless 256×256 Photoshop-style grayscale brush texture patterns. */
export function getBuiltinBrushTextures(): BrushTexturePattern[] {
  if (cachedBuiltinTextures) return cachedBuiltinTextures;
  if (typeof document === 'undefined') return [];

  const dim = 192;
  const patterns: BrushTexturePattern[] = [
    // 1. Cold-press watercolor paper (great default for Height & Linear Height)
    buildGrayPattern('tex-paper', 'Paper', dim, (u, v) => {
      const coarse = periodicFbm(u, v, 6, 4, 11);
      const tooth = periodicFbm(u, v, 24, 2, 31);
      return coarse * 0.62 + tooth * 0.38;
    }),
    // 2. Woven painter's canvas
    buildGrayPattern('tex-canvas', 'Canvas', dim, (u, v) => {
      const warp = Math.sin(u * Math.PI * 2 * 24) * 0.5 + 0.5;
      const weft = Math.sin(v * Math.PI * 2 * 24) * 0.5 + 0.5;
      const weave = Math.sin(u * Math.PI * 2 * 12 + v * Math.PI * 2 * 12) >= 0 ? warp * 0.8 + weft * 0.2 : weft * 0.8 + warp * 0.2;
      const noise = periodicFbm(u, v, 10, 2, 73);
      return weave * 0.78 + noise * 0.22;
    }),
    // 3. Soft billowing clouds (ideal for topographic Height)
    buildGrayPattern('tex-clouds', 'Clouds', dim, (u, v) => {
      return periodicFbm(u, v, 4, 5, 19);
    }),
    // 4. Dry charcoal tooth
    buildGrayPattern('tex-charcoal', 'Charcoal', dim, (u, v) => {
      const streak = periodicFbm(u * 0.5 + v * 0.5, v, 16, 3, 47);
      const grit = periodicValueNoise(u, v, 64, 89);
      return Math.pow(streak * 0.55 + grit * 0.45, 1.15);
    }),
    // 5. Fine stipple grain / noise
    buildGrayPattern('tex-grain', 'Grain', dim, (u, v) => {
      const n1 = periodicValueNoise(u, v, 48, 131);
      const n2 = periodicValueNoise(u, v, 96, 157);
      return n1 * 0.45 + n2 * 0.55;
    }),
    // 6. Mottled rock / cracks
    buildGrayPattern('tex-rock', 'Rock', dim, (u, v) => {
      const f = periodicFbm(u, v, 6, 4, 211);
      const ridge = 1 - Math.abs(periodicFbm(u, v, 8, 3, 251) * 2 - 1);
      return f * 0.5 + Math.pow(ridge, 2.2) * 0.5;
    }),
    // 7. Halftone comic dot screen
    buildGrayPattern('tex-halftone', 'Halftone', dim, (u, v) => {
      const cells = 12;
      const fx = ((u * cells) % 1 + 1) % 1 - 0.5;
      const fy = ((v * cells) % 1 + 1) % 1 - 0.5;
      const dist = Math.hypot(fx, fy);
      return Math.max(0, Math.min(1, 1 - dist * 2.1));
    }),
    // 8. Crosshatch engraving lines
    buildGrayPattern('tex-hatch', 'Crosshatch', dim, (u, v) => {
      const a = Math.sin((u + v) * Math.PI * 2 * 18) * 0.5 + 0.5;
      const b = Math.sin((u - v) * Math.PI * 2 * 18) * 0.5 + 0.5;
      const n = periodicValueNoise(u, v, 24, 307);
      return Math.min(a, b) * 0.8 + n * 0.2;
    }),
  ];

  cachedBuiltinTextures = patterns;
  return patterns;
}

/** Caches and returns the normalized grayscale [0..1] buffer for any built-in or custom texture pattern. */
export async function ensureTextureGrayBuffer(
  pattern: BrushTexturePattern
): Promise<{ data: Float32Array; width: number; height: number } | null> {
  const cached = textureGrayCache.get(pattern.id);
  if (cached) return cached;
  if (typeof document === 'undefined') return null;

  return await new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      const w = Math.max(16, Math.min(512, img.naturalWidth || pattern.width || 128));
      const h = Math.max(16, Math.min(512, img.naturalHeight || pattern.height || 128));
      const c = document.createElement('canvas');
      c.width = w;
      c.height = h;
      const ctx = c.getContext('2d');
      if (!ctx) return resolve(null);
      ctx.drawImage(img, 0, 0, w, h);
      const px = ctx.getImageData(0, 0, w, h).data;
      const gray = new Float32Array(w * h);
      for (let i = 0; i < w * h; i++) {
        const p = i * 4;
        const lum = (0.299 * px[p] + 0.587 * px[p + 1] + 0.114 * px[p + 2]) / 255;
        gray[i] = lum;
      }
      const entry = { data: gray, width: w, height: h };
      textureGrayCache.set(pattern.id, entry);
      resolve(entry);
    };
    img.onerror = () => resolve(null);
    img.src = pattern.dataUrl;
  });
}

export function getCachedTextureGrayBuffer(patternId: string) {
  return textureGrayCache.get(patternId) ?? null;
}

/**
 * Evaluates Photoshop's Brush Texture blending mode between dab alpha `d` (0..1)
 * and adjusted texture sample `t` (0..1), scaled by `depth` (0..1).
 * Always returns 0 when `d <= 0` so transparent pixels outside the brush never bleed.
 */
export function evaluateBrushTextureMode(
  d: number,
  t: number,
  depth: number,
  mode: BrushTextureMode
): number {
  if (d <= 0.0001 || depth <= 0.0001) return d;
  const dp = depth > 1 ? 1 : depth < 0 ? 0 : depth;
  const tm = 1 - (1 - t) * dp; // Depth-attenuated pattern (at depth=0 -> 1.0 neutral)
  let out = d;

  switch (mode) {
    case 'multiply':
      out = d * tm;
      break;
    case 'subtract':
      out = d - t * dp;
      break;
    case 'darken':
      out = d < tm ? d : tm;
      break;
    case 'overlay':
      out = d < 0.5 ? 2 * d * tm : 1 - 2 * (1 - d) * (1 - tm);
      break;
    case 'colorDodge':
      out = tm >= 0.999 ? 1 : d / (1 - tm);
      break;
    case 'colorBurn':
      out = tm <= 0.001 ? 0 : 1 - (1 - d) / tm;
      break;
    case 'linearBurn':
      out = d + tm - 1;
      break;
    case 'hardMix':
      out = d + tm >= 1 ? 1 : 0;
      break;
    case 'linearHeight': {
      // Paint fills low valleys first and gradually climbs texture peaks linearly with dab alpha.
      const heightAlpha = (d * (1 + dp) - t * dp) * (d * 4 < 1 ? d * 4 : 1);
      out = d + (heightAlpha - d) * dp;
      break;
    }
    case 'height': {
      // Classic Photoshop Height: high-contrast topographic paper-tooth break-up.
      const v = d * (1 + dp * 0.9) - t * dp;
      const ramp = (v - 0.14) / 0.34;
      const clamped = ramp < 0 ? 0 : ramp > 1 ? 1 : ramp;
      const gated = clamped * (d * 6 < 1 ? d * 6 : 1);
      out = d + (gated - d) * dp;
      break;
    }
  }
  return out < 0 ? 0 : out > 1 ? 1 : out;
}

/**
 * Applies Photoshop brush texture modulation in-place to an RGBA ImageData patch
 * anchored at canvas coordinates `(originX, originY)`.
 */
export function applyBrushTextureToImageData(
  imgData: ImageData,
  originX: number,
  originY: number,
  tex: { data: Float32Array; width: number; height: number },
  settings: BrushTextureSettings,
  depthOverride?: number
): void {
  const { width: pw, height: ph, data } = imgData;
  const tw = tex.width;
  const th = tex.height;
  const tData = tex.data;
  const invScale = 100 / Math.max(20, Math.min(400, settings.scale));
  const brightOffset = settings.brightness / 255;
  const cVal = settings.contrast / 100;
  const contrastFactor = cVal >= 0 ? 1 + cVal * 2.5 : 1 + cVal * 0.85;
  const invert = settings.invert;
  const mode = settings.mode;
  const depth = Math.max(0, Math.min(1, (depthOverride ?? settings.depth) / 100));

  for (let py = 0; py < ph; py++) {
    const sy = (((originY + py) * invScale) % th + th) % th;
    const y0 = sy | 0;
    const y1 = y0 + 1 >= th ? 0 : y0 + 1;
    const fy = sy - y0;
    const row0 = y0 * tw;
    const row1 = y1 * tw;

    for (let px = 0; px < pw; px++) {
      const idx = (py * pw + px) * 4;
      const aByte = data[idx + 3];
      if (aByte === 0) continue;

      const sx = (((originX + px) * invScale) % tw + tw) % tw;
      const x0 = sx | 0;
      const x1 = x0 + 1 >= tw ? 0 : x0 + 1;
      const fx = sx - x0;

      // Bilinear sample from seamless grayscale pattern
      const s00 = tData[row0 + x0];
      const s10 = tData[row0 + x1];
      const s01 = tData[row1 + x0];
      const s11 = tData[row1 + x1];
      let t = (s00 + (s10 - s00) * fx) * (1 - fy) + (s01 + (s11 - s01) * fx) * fy;

      if (invert) t = 1 - t;
      if (contrastFactor !== 1 || brightOffset !== 0) {
        t = (t - 0.5) * contrastFactor + 0.5 + brightOffset;
        if (t < 0) t = 0;
        else if (t > 1) t = 1;
      }

      const d = aByte / 255;
      const out = evaluateBrushTextureMode(d, t, depth, mode);
      data[idx + 3] = Math.round(out * 255);
    }
  }
}

/** Imports a user image file (PNG/JPG/WebP) as a reusable grayscale BrushTexturePattern. */
export async function importBrushTextureFile(file: File): Promise<BrushTexturePattern> {
  const name = file.name.replace(/\.[^.]+$/, '').trim() || 'Custom Texture';
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Gambar texture tidak valid.'));
      el.src = url;
    });
    const maxDim = 256;
    const largest = Math.max(img.width, img.height, 1);
    const scale = largest > maxDim ? maxDim / largest : 1;
    const w = Math.max(32, Math.min(maxDim, Math.round(img.width * scale)));
    const h = Math.max(32, Math.min(maxDim, Math.round(img.height * scale)));
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas tidak tersedia.');
    ctx.drawImage(img, 0, 0, w, h);
    const imgData = ctx.getImageData(0, 0, w, h);
    const d = imgData.data;
    const gray = new Float32Array(w * h);
    for (let i = 0; i < w * h; i++) {
      const p = i * 4;
      const lum = (0.299 * d[p] + 0.587 * d[p + 1] + 0.114 * d[p + 2]) / 255;
      gray[i] = lum;
      const c = Math.round(lum * 255);
      d[p] = c;
      d[p + 1] = c;
      d[p + 2] = c;
      d[p + 3] = 255;
    }
    ctx.putImageData(imgData, 0, 0);
    const id = `custom-tex-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    textureGrayCache.set(id, { data: gray, width: w, height: h });
    return {
      id,
      name,
      source: 'custom',
      dataUrl: canvas.toDataURL('image/png'),
      width: w,
      height: h,
    };
  } finally {
    URL.revokeObjectURL(url);
  }
}

const TEX_DB_NAME = 'zeliya-brush-textures';
const TEX_STORE_NAME = 'patterns';
const TEX_KEY = 'imported-textures';

function openTextureDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(TEX_DB_NAME, 1);
    req.onupgradeneeded = () => {
      if (!req.result.objectStoreNames.contains(TEX_STORE_NAME)) {
        req.result.createObjectStore(TEX_STORE_NAME);
      }
    };
    req.onsuccess = () => {
      const db = req.result;
      db.onversionchange = () => db.close();
      resolve(db);
    };
    req.onerror = () => reject(req.error);
  });
}

export async function loadImportedBrushTextures(): Promise<BrushTexturePattern[]> {
  if (typeof indexedDB === 'undefined') return [];
  try {
    const db = await openTextureDb();
    return await new Promise<BrushTexturePattern[]>((resolve) => {
      const req = db.transaction(TEX_STORE_NAME, 'readonly').objectStore(TEX_STORE_NAME).get(TEX_KEY);
      req.onsuccess = () => {
        db.close();
        resolve(Array.isArray(req.result) ? (req.result as BrushTexturePattern[]) : []);
      };
      req.onerror = () => {
        db.close();
        resolve([]);
      };
    });
  } catch {
    return [];
  }
}

export async function saveImportedBrushTextures(patterns: BrushTexturePattern[]): Promise<void> {
  if (typeof indexedDB === 'undefined') return;
  try {
    const db = await openTextureDb();
    await new Promise<void>((resolve) => {
      const tx = db.transaction(TEX_STORE_NAME, 'readwrite');
      tx.objectStore(TEX_STORE_NAME).put(patterns, TEX_KEY);
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        resolve();
      };
      tx.onabort = () => {
        db.close();
        resolve();
      };
    });
  } catch {
    // Ignore storage errors
  }
}
