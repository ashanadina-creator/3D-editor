import { MeshData } from '../../engine/types';
import { mergeMeshData } from '../../engine/geometryPrimitives';
import {
  createTreeGeometryNodeGraph,
  evaluateGeometryNodeGraph,
} from '../../engine/geometryNodes';

export type TreeSpeciesId =
  | 'fantasy_oak'
  | 'pine_conifer'
  | 'sakura_blossom'
  | 'birch_slim'
  | 'willow_droop';

export type TreeLeafStyle = 'clusters' | 'cards';
export type TreeLeafMaterialMode = 'procedural' | 'imageCutout';
export type TreeBranchJoinMode = 'separate' | 'welded';

export interface TreeParams {
  species: TreeSpeciesId;
  leafStyle: TreeLeafStyle;
  leafMaterialMode: TreeLeafMaterialMode;
  branchJoinMode: TreeBranchJoinMode;
  leafImageBlockId?: string;
  seed: number;
  height: number;
  trunkRadius: number;
  rootFlare: number;
  bend: number;
  twist: number;
  trunkSegments: number;
  radialSegments: number;
  branchLevels: number;
  branchCount: number;
  branchSpreadDeg: number;
  branchUpward: number;
  leafDensity: number;
  leafSize: number;
  barkDark: string;
  barkLight: string;
  leafDark: string;
  leafMid: string;
  leafTip: string;
}

export interface TreeDocument {
  id: string;
  name: string;
  linkedObjectId?: string;
  linkedLeavesObjectId?: string;
  params: TreeParams;
}

export interface TreePresetMeta {
  id: TreeSpeciesId;
  label: string;
  desc: string;
  swatch: string;
  defaults: Partial<TreeParams>;
}

export const TREE_PRESETS: TreePresetMeta[] = [
  {
    id: 'fantasy_oak',
    label: 'Oak Fantasi',
    desc: 'Batang kokoh, akar melebar & kanopi berlapis hijau cerah',
    swatch: '#5fa33c',
    defaults: {
      leafStyle: 'clusters',
      height: 3.8,
      trunkRadius: 0.24,
      rootFlare: 0.65,
      bend: 0.28,
      twist: 0.35,
      trunkSegments: 7,
      radialSegments: 7,
      branchLevels: 2,
      branchCount: 5,
      branchSpreadDeg: 52,
      branchUpward: 0.55,
      leafDensity: 1.0,
      leafSize: 0.68,
      barkDark: '#4a3525',
      barkLight: '#856242',
      leafDark: '#2f5f29',
      leafMid: '#5fa33c',
      leafTip: '#a8da5d',
    },
  },
  {
    id: 'pine_conifer',
    label: 'Pinus / Cemara',
    desc: 'Tinggi ramping dengan lapisan daun kerucut bertingkat',
    swatch: '#2f6e49',
    defaults: {
      leafStyle: 'clusters',
      height: 4.8,
      trunkRadius: 0.16,
      rootFlare: 0.4,
      bend: 0.08,
      twist: 0.1,
      trunkSegments: 8,
      radialSegments: 6,
      branchLevels: 1,
      branchCount: 6,
      branchSpreadDeg: 68,
      branchUpward: -0.22,
      leafDensity: 1.15,
      leafSize: 0.58,
      barkDark: '#3c2b21',
      barkLight: '#6b4d3b',
      leafDark: '#1b3d2b',
      leafMid: '#2f6e49',
      leafTip: '#64a36e',
    },
  },
  {
    id: 'sakura_blossom',
    label: 'Sakura',
    desc: 'Cabang melengkung anggun dengan kelopak merah muda lembut',
    swatch: '#f29cb8',
    defaults: {
      leafStyle: 'clusters',
      height: 3.4,
      trunkRadius: 0.19,
      rootFlare: 0.55,
      bend: 0.42,
      twist: 0.45,
      trunkSegments: 7,
      radialSegments: 7,
      branchLevels: 2,
      branchCount: 5,
      branchSpreadDeg: 62,
      branchUpward: 0.36,
      leafDensity: 1.05,
      leafSize: 0.62,
      barkDark: '#3f2e32',
      barkLight: '#6e5257',
      leafDark: '#b85c7e',
      leafMid: '#f29cb8',
      leafTip: '#ffe0ea',
    },
  },
  {
    id: 'birch_slim',
    label: 'Birch',
    desc: 'Batang putih ramping dengan dedaunan kuning-hijau segar',
    swatch: '#94be4b',
    defaults: {
      leafStyle: 'cards',
      height: 4.2,
      trunkRadius: 0.13,
      rootFlare: 0.32,
      bend: 0.16,
      twist: 0.18,
      trunkSegments: 8,
      radialSegments: 6,
      branchLevels: 2,
      branchCount: 5,
      branchSpreadDeg: 40,
      branchUpward: 0.72,
      leafDensity: 1.1,
      leafSize: 0.55,
      barkDark: '#4d4a44',
      barkLight: '#dedad0',
      leafDark: '#517a2c',
      leafMid: '#94be4b',
      leafTip: '#d9df6d',
    },
  },
  {
    id: 'willow_droop',
    label: 'Willow',
    desc: 'Tajuk lebar dengan untaian daun menggantung ke bawah',
    swatch: '#6ea352',
    defaults: {
      leafStyle: 'cards',
      height: 3.9,
      trunkRadius: 0.25,
      rootFlare: 0.7,
      bend: 0.24,
      twist: 0.32,
      trunkSegments: 7,
      radialSegments: 7,
      branchLevels: 2,
      branchCount: 6,
      branchSpreadDeg: 70,
      branchUpward: 0.22,
      leafDensity: 1.25,
      leafSize: 0.65,
      barkDark: '#463829',
      barkLight: '#756048',
      leafDark: '#365e2d',
      leafMid: '#6ea352',
      leafTip: '#b7d479',
    },
  },
];

export const DEFAULT_TREE_PARAMS: TreeParams = {
  species: 'fantasy_oak',
  leafStyle: 'clusters',
  leafMaterialMode: 'procedural',
  branchJoinMode: 'separate',
  seed: 1042,
  height: 3.8,
  trunkRadius: 0.24,
  rootFlare: 0.65,
  bend: 0.28,
  twist: 0.35,
  trunkSegments: 7,
  radialSegments: 7,
  branchLevels: 2,
  branchCount: 5,
  branchSpreadDeg: 52,
  branchUpward: 0.55,
  leafDensity: 1.0,
  leafSize: 0.68,
  barkDark: '#4a3525',
  barkLight: '#856242',
  leafDark: '#2f5f29',
  leafMid: '#5fa33c',
  leafTip: '#a8da5d',
};

export function createPresetTreeDoc(species: TreeSpeciesId, seed = 1042): TreeDocument {
  const preset = TREE_PRESETS.find((p) => p.id === species) ?? TREE_PRESETS[0];
  return {
    id: `tree-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
    name: preset.label,
    params: {
      ...DEFAULT_TREE_PARAMS,
      ...preset.defaults,
      species: preset.id,
      seed,
    },
  };
}

export function normalizeTreeDoc(raw: unknown): TreeDocument {
  if (!raw || typeof raw !== 'object') return createPresetTreeDoc('fantasy_oak');
  const obj = raw as Partial<TreeDocument> & { params?: Partial<TreeParams> };
  const species = TREE_PRESETS.some((p) => p.id === obj.params?.species)
    ? (obj.params!.species as TreeSpeciesId)
    : 'fantasy_oak';
  const preset = TREE_PRESETS.find((p) => p.id === species) ?? TREE_PRESETS[0];
  const leafMaterialMode: TreeLeafMaterialMode =
    obj.params?.leafMaterialMode === 'imageCutout' ? 'imageCutout' : 'procedural';
  const branchJoinMode: TreeBranchJoinMode =
    obj.params?.branchJoinMode === 'welded' ? 'welded' : 'separate';
  return {
    id: typeof obj.id === 'string' && obj.id ? obj.id : `tree-${Date.now()}`,
    name: typeof obj.name === 'string' && obj.name ? obj.name : preset.label,
    linkedObjectId: typeof obj.linkedObjectId === 'string' ? obj.linkedObjectId : undefined,
    linkedLeavesObjectId:
      typeof obj.linkedLeavesObjectId === 'string' ? obj.linkedLeavesObjectId : undefined,
    params: {
      ...DEFAULT_TREE_PARAMS,
      ...preset.defaults,
      ...(obj.params ?? {}),
      species,
      leafMaterialMode,
      branchJoinMode,
      leafImageBlockId:
        typeof obj.params?.leafImageBlockId === 'string' ? obj.params.leafImageBlockId : undefined,
    },
  };
}

export interface TreeMeshParts {
  trunkMesh: MeshData;
  leavesMesh: MeshData;
}

/**
 * Generates separate trunk/branches and foliage/leaves meshes by building and evaluating
 * a general Geometry Node graph — ensuring single source of truth between the Tree add-on
 * and the Geometry Node Editor.
 */
export function buildTreeParts(doc: TreeDocument): TreeMeshParts {
  const graph = createTreeGeometryNodeGraph(doc.params);
  const evaluated = evaluateGeometryNodeGraph(graph.nodes, graph.links);
  return {
    trunkMesh: evaluated.primary,
    leavesMesh: evaluated.secondary,
  };
}

/** Combined legacy helper kept for compatibility if anything imports buildTreeMeshData directly. */
export function buildTreeMeshData(doc: TreeDocument): MeshData {
  const { trunkMesh, leavesMesh } = buildTreeParts(doc);
  return mergeMeshData(trunkMesh, leavesMesh);
}

export function getSampleLeafBlockId(species: TreeSpeciesId): string {
  return `sample-leaf-${species}`;
}

export function getSampleLeafBlockName(species: TreeSpeciesId): string {
  const label = TREE_PRESETS.find((pr) => pr.id === species)?.label ?? species;
  return `Daun Transparan (${label})`;
}

/**
 * Generates a built-in 512x512 RGBA PNG leaf sprig texture with a genuinely transparent
 * background (alpha = 0), ready to plug into Image Texture [Color -> Base Color, Alpha -> Alpha].
 */
export function generateSampleLeafTextureDataUrl(
  species: TreeSpeciesId,
  colors?: {
    barkDark?: string;
    leafDark?: string;
    leafMid?: string;
    leafTip?: string;
  }
): string {
  if (typeof document === 'undefined') return '';
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';

  const preset = TREE_PRESETS.find((pr) => pr.id === species) ?? TREE_PRESETS[0];
  const stemColor = colors?.barkDark ?? preset.defaults.barkDark ?? '#4a3525';
  const cDark = colors?.leafDark ?? preset.defaults.leafDark ?? '#2f5f29';
  const cMid = colors?.leafMid ?? preset.defaults.leafMid ?? '#5fa33c';
  const cTip = colors?.leafTip ?? preset.defaults.leafTip ?? '#a8da5d';

  // Ensure completely transparent background (RGBA alpha = 0)
  ctx.clearRect(0, 0, size, size);

  const drawOvalLeaf = (
    x: number,
    y: number,
    len: number,
    wid: number,
    angle: number,
    tone: number,
    serrated = false
  ) => {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(angle);

    const grad = ctx.createLinearGradient(0, 0, 0, -len);
    if (tone < 0.35) {
      grad.addColorStop(0, cDark);
      grad.addColorStop(0.65, cMid);
      grad.addColorStop(1, cMid);
    } else {
      grad.addColorStop(0, cDark);
      grad.addColorStop(0.42, cMid);
      grad.addColorStop(1, cTip);
    }

    ctx.beginPath();
    ctx.moveTo(0, 0);
    if (serrated) {
      // Painterly lobed/oak-like silhouette
      ctx.bezierCurveTo(-wid * 0.9, -len * 0.14, -wid * 1.15, -len * 0.3, -wid * 0.72, -len * 0.42);
      ctx.bezierCurveTo(-wid * 1.18, -len * 0.56, -wid * 0.9, -len * 0.78, -wid * 0.45, -len * 0.85);
      ctx.quadraticCurveTo(-wid * 0.25, -len * 0.98, 0, -len);
      ctx.quadraticCurveTo(wid * 0.25, -len * 0.98, wid * 0.45, -len * 0.85);
      ctx.bezierCurveTo(wid * 0.9, -len * 0.78, wid * 1.18, -len * 0.56, wid * 0.72, -len * 0.42);
      ctx.bezierCurveTo(wid * 1.15, -len * 0.3, wid * 0.9, -len * 0.14, 0, 0);
    } else {
      ctx.bezierCurveTo(-wid, -len * 0.26, -wid * 0.85, -len * 0.75, 0, -len);
      ctx.bezierCurveTo(wid * 0.85, -len * 0.75, wid, -len * 0.26, 0, 0);
    }
    ctx.closePath();
    ctx.fillStyle = grad;
    ctx.fill();

    // Subtle crisp edge shadow for painterly readability
    ctx.strokeStyle = 'rgba(18, 28, 16, 0.24)';
    ctx.lineWidth = 2.5;
    ctx.stroke();

    // Midrib vein
    ctx.beginPath();
    ctx.moveTo(0, -len * 0.04);
    ctx.lineTo(0, -len * 0.84);
    ctx.strokeStyle = 'rgba(255, 255, 230, 0.34)';
    ctx.lineWidth = 2.4;
    ctx.stroke();

    // Side veins
    ctx.lineWidth = 1.4;
    ctx.strokeStyle = 'rgba(255, 255, 230, 0.22)';
    for (let v = 1; v <= 3; v++) {
      const vy = -len * (0.2 + v * 0.18);
      const vw = wid * (0.58 - v * 0.11);
      ctx.beginPath();
      ctx.moveTo(0, vy);
      ctx.lineTo(-vw, vy - len * 0.08);
      ctx.moveTo(0, vy);
      ctx.lineTo(vw, vy - len * 0.08);
      ctx.stroke();
    }

    ctx.restore();
  };

  const drawSakuraFlower = (x: number, y: number, r: number, rot: number) => {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(rot);
    for (let p = 0; p < 5; p++) {
      ctx.save();
      ctx.rotate((p / 5) * Math.PI * 2);
      const grad = ctx.createLinearGradient(0, 0, 0, -r);
      grad.addColorStop(0, cDark);
      grad.addColorStop(0.45, cMid);
      grad.addColorStop(1, cTip);
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.bezierCurveTo(-r * 0.56, -r * 0.25, -r * 0.52, -r * 0.92, -r * 0.14, -r);
      ctx.lineTo(0, -r * 0.84);
      ctx.lineTo(r * 0.14, -r);
      ctx.bezierCurveTo(r * 0.52, -r * 0.92, r * 0.56, -r * 0.25, 0, 0);
      ctx.closePath();
      ctx.fillStyle = grad;
      ctx.fill();
      ctx.restore();
    }
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.18, 0, Math.PI * 2);
    ctx.fillStyle = '#ffe8a3';
    ctx.fill();
    ctx.restore();
  };

  if (species === 'pine_conifer') {
    // Central woody twig
    ctx.strokeStyle = stemColor;
    ctx.lineCap = 'round';
    ctx.lineWidth = 10;
    ctx.beginPath();
    ctx.moveTo(256, 496);
    ctx.quadraticCurveTo(250, 310, 256, 120);
    ctx.stroke();

    // Layered pine needle fans radiating upward and outward
    const needles = 86;
    for (let i = 0; i < needles; i++) {
      const t = i / (needles - 1);
      const baseY = 445 - t * 315;
      const side = i % 2 === 0 ? -1 : 1;
      const spread = (0.35 + (1 - t) * 0.72) * side;
      const len = 95 + (1 - t) * 65 + Math.sin(i * 1.9) * 18;
      ctx.save();
      ctx.translate(256, baseY);
      ctx.rotate(spread);
      const grad = ctx.createLinearGradient(0, 0, 0, -len);
      grad.addColorStop(0, cDark);
      grad.addColorStop(0.55, cMid);
      grad.addColorStop(1, cTip);
      ctx.strokeStyle = grad;
      ctx.lineWidth = 8.5 - t * 2.5;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.quadraticCurveTo(side * 10, -len * 0.55, 0, -len);
      ctx.stroke();
      ctx.restore();
    }
  } else if (species === 'sakura_blossom') {
    // Graceful branching twig
    ctx.strokeStyle = stemColor;
    ctx.lineCap = 'round';
    ctx.lineWidth = 12;
    ctx.beginPath();
    ctx.moveTo(256, 498);
    ctx.quadraticCurveTo(232, 340, 272, 118);
    ctx.stroke();
    ctx.lineWidth = 7;
    ctx.beginPath();
    ctx.moveTo(246, 360);
    ctx.quadraticCurveTo(165, 290, 122, 232);
    ctx.moveTo(256, 310);
    ctx.quadraticCurveTo(342, 250, 392, 186);
    ctx.stroke();

    // Cluster of lush cherry blossoms
    const blooms: [number, number, number, number][] = [
      [148, 256, 62, 0.2],
      [352, 210, 64, 0.6],
      [212, 168, 70, 0.1],
      [310, 134, 58, 0.85],
      [256, 268, 78, 0.4],
      [194, 348, 60, 0.35],
      [326, 336, 62, 0.72],
      [256, 98, 56, 0.5],
      [120, 200, 48, 0.9],
      [392, 278, 52, 0.15],
    ];
    for (const [bx, by, br, rot] of blooms) {
      drawSakuraFlower(bx, by, br, rot);
    }
  } else if (species === 'willow_droop') {
    // Hanging stem starts near bottom UV (v=0) which anchors at branch tip on drooping card
    ctx.strokeStyle = stemColor;
    ctx.lineCap = 'round';
    ctx.lineWidth = 8;
    ctx.beginPath();
    ctx.moveTo(256, 498);
    ctx.quadraticCurveTo(266, 270, 248, 26);
    ctx.stroke();

    const pairs = 8;
    for (let i = 0; i < pairs; i++) {
      const t = i / (pairs - 1);
      const y = 468 - t * 392;
      const len = 105 + Math.sin(t * Math.PI) * 52;
      const wid = 24 - t * 5;
      drawOvalLeaf(256, y, len, wid, -0.78 + t * 0.18, 0.25 + t * 0.65, false);
      drawOvalLeaf(256, y - 10, len, wid, 0.78 - t * 0.18, 0.3 + t * 0.65, false);
    }
    drawOvalLeaf(248, 72, 92, 20, -0.05, 0.95, false);
  } else {
    // Oak / Birch painterly twig sprig with layered serrated or crisp leaves
    const isOak = species === 'fantasy_oak';
    ctx.strokeStyle = stemColor;
    ctx.lineCap = 'round';
    ctx.lineWidth = 11;
    ctx.beginPath();
    ctx.moveTo(256, 500);
    ctx.quadraticCurveTo(250, 320, 258, 128);
    ctx.stroke();

    ctx.lineWidth = 7;
    ctx.beginPath();
    ctx.moveTo(253, 360);
    ctx.lineTo(148, 290);
    ctx.moveTo(255, 342);
    ctx.lineTo(368, 274);
    ctx.moveTo(256, 244);
    ctx.lineTo(166, 178);
    ctx.moveTo(257, 232);
    ctx.lineTo(348, 168);
    ctx.stroke();

    // Back shadow leaves
    drawOvalLeaf(192, 396, 152, isOak ? 68 : 62, -1.08, 0.12, isOak);
    drawOvalLeaf(322, 386, 152, isOak ? 68 : 62, 1.05, 0.16, isOak);
    drawOvalLeaf(158, 286, 146, isOak ? 64 : 58, -0.82, 0.28, isOak);
    drawOvalLeaf(358, 274, 146, isOak ? 64 : 58, 0.8, 0.3, isOak);

    // Mid bright leaves
    drawOvalLeaf(184, 212, 138, isOak ? 62 : 56, -0.58, 0.62, isOak);
    drawOvalLeaf(330, 200, 138, isOak ? 62 : 56, 0.56, 0.66, isOak);
    drawOvalLeaf(244, 336, 122, isOak ? 58 : 52, -0.22, 0.5, isOak);
    drawOvalLeaf(270, 322, 124, isOak ? 58 : 52, 0.28, 0.58, isOak);

    // Sunlit crown tip leaf
    drawOvalLeaf(256, 180, 146, isOak ? 66 : 58, 0.02, 0.96, isOak);
  }

  return canvas.toDataURL('image/png');
}
