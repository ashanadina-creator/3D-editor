import {
  MappingVectorType,
  MaterialLink,
  MaterialNode,
  SceneObject,
  TextureProjection,
} from './types';

export interface TextureVectorTransform {
  projection: TextureProjection;
  mappingType: MappingVectorType;
  location: [number, number, number];
  rotation: [number, number, number];
  scale: [number, number, number];
}

export interface MaterialEvaluation {
  color: string;
  map?: string;
  roughness: number;
  roughnessMap?: string;
  metallic: number;
  metalnessMap?: string;
  specular: number;
  aoMap?: string;
  aoIntensity: number;
  displacementMap?: string;
  displacementScale: number;
  alpha?: string;
  alphaSourceIsAlphaChannel: boolean;
  bump?: string;
  bumpStrength: number;
  normalMap?: string;
  normalStrength: number;
  uvMapping: TextureProjection;
  textureTransform: TextureVectorTransform;
  roughnessTransform: TextureVectorTransform;
  metalnessTransform: TextureVectorTransform;
  aoTransform: TextureVectorTransform;
  displacementTransform: TextureVectorTransform;
  alphaTransform: TextureVectorTransform;
  bumpTransform: TextureVectorTransform;
  normalTransform: TextureVectorTransform;
}

export function createDefaultTextureTransform(
  projection: TextureProjection = 'uv'
): TextureVectorTransform {
  return {
    projection,
    mappingType: 'point',
    location: [0, 0, 0],
    rotation: [0, 0, 0],
    scale: [1, 1, 1],
  };
}

export function createDefaultMaterialGraph(color = '#cbd5e1'): {
  materialNodes: MaterialNode[];
  materialLinks: MaterialLink[];
} {
  return {
    materialNodes: [
      { id: 'material-color', type: 'solidColor', name: 'Solid Color', color },
      { id: 'material-principled', type: 'principled', name: 'Principled BSDF', roughness: 0.5, metallic: 0, specular: 0.5 },
      { id: 'material-output', type: 'output', name: 'Material Output' },
    ],
    materialLinks: [
      { id: 'material-link-color', fromNodeId: 'material-color', fromSocket: 'color', toNodeId: 'material-principled', toSocket: 'baseColor' },
      { id: 'material-link-output', fromNodeId: 'material-principled', fromSocket: 'bsdf', toNodeId: 'material-output', toSocket: 'surface' },
    ],
  };
}

/**
 * Builds a complete Blender-style textured material graph:
 * Texture Coordinate [UV] -> Mapping [Vector] -> Image Texture [Color] -> Principled BSDF [BSDF] -> Material Output.
 */
export function createTexturedMaterialGraph(params: {
  imageBlockId: string;
  imageName: string;
  imageDataUrl: string;
  roughness?: number;
  metallic?: number;
  specular?: number;
  projection?: 'uv' | 'generated' | 'object' | 'normal' | 'spherical';
  scale?: [number, number, number];
  location?: [number, number, number];
  rotation?: [number, number, number];
}): {
  materialNodes: MaterialNode[];
  materialLinks: MaterialLink[];
} {
  const proj = params.projection ?? 'uv';
  const coordId = 'material-tex-coord';
  const mapId = 'material-mapping';
  const texId = 'material-image-tex';
  const bsdfId = 'material-principled';
  const outId = 'material-output';

  return {
    materialNodes: [
      {
        id: coordId,
        type: 'textureCoordinate',
        name: 'Texture Coordinate',
      },
      {
        id: mapId,
        type: 'mapping',
        name: 'Mapping',
        mappingType: 'point',
        location: params.location ?? [0, 0, 0],
        rotation: params.rotation ?? [0, 0, 0],
        scale: params.scale ?? [1, 1, 1],
      },
      {
        id: texId,
        type: 'imageTexture',
        name: 'Image Texture',
        imageBlockId: params.imageBlockId,
        imageName: params.imageName,
        imageDataUrl: params.imageDataUrl,
      },
      {
        id: bsdfId,
        type: 'principled',
        name: 'Principled BSDF',
        roughness: params.roughness ?? 0.85,
        metallic: params.metallic ?? 0.02,
        specular: params.specular ?? 0.35,
      },
      {
        id: outId,
        type: 'output',
        name: 'Material Output',
      },
    ],
    materialLinks: [
      { id: 'link-coord-map', fromNodeId: coordId, fromSocket: proj, toNodeId: mapId, toSocket: 'vector' },
      { id: 'link-map-tex', fromNodeId: mapId, fromSocket: 'vector', toNodeId: texId, toSocket: 'vector' },
      { id: 'link-tex-bsdf', fromNodeId: texId, fromSocket: 'color', toNodeId: bsdfId, toSocket: 'baseColor' },
      { id: 'link-bsdf-out', fromNodeId: bsdfId, fromSocket: 'bsdf', toNodeId: outId, toSocket: 'surface' },
    ],
  };
}

/**
 * Builds a pure procedural Blender-style terrain material graph with ZERO baked image Data-Blocks!
 * Layers:
 * - Grass plateaus (Noise -> Color Ramp)
 * - Stratified cliff limestone walls (Wave Y Strata -> Color Ramp)
 * - Slope angle mask (Geometry [Slope °] -> Map Range 30°..48°) blending Grass <-> Cliff
 * - Dirt path mask (Geometry [Path Mask] -> Mix Color)
 * - River & waterfall foam (Geometry [River Mask] + Slope -> Mix Color)
 * - Subtle Cavity AO shading (Geometry [Cavity] -> Map Range -> Multiply)
 */
export function createTerrainMaterialGraph(colors?: {
  grassColor?: string;
  rockColor?: string;
  pathColor?: string;
  waterColor?: string;
  strataContrast?: number;
  slopeStartDeg?: number;
  slopeEndDeg?: number;
}): {
  materialNodes: MaterialNode[];
  materialLinks: MaterialLink[];
} {
  const grass = colors?.grassColor ?? '#72ad44';
  const rock = colors?.rockColor ?? '#c4a47b';
  const path = colors?.pathColor ?? '#dbb87c';
  const water = colors?.waterColor ?? '#4da7c9';
  const slopeStart = colors?.slopeStartDeg ?? 28;
  const slopeEnd = colors?.slopeEndDeg ?? 46;

  const nodes: MaterialNode[] = [
    { id: 't-geo', type: 'geometry', name: 'Geometry (Terrain Data)' },
    { id: 't-noise', type: 'noiseTexture', name: 'Noise (Grass Variation)', scaleValue: 1.8, detail: 3 },
    {
      id: 't-grass-ramp',
      type: 'colorRamp',
      name: 'Grass Palette',
      rampStops: [
        { pos: 0.2, color: '#4d7f30' },
        { pos: 0.55, color: grass },
        { pos: 0.88, color: '#99c95d' },
      ],
    },
    { id: 't-strata', type: 'waveTexture', name: 'Cliff Strata (Wave Y)', waveDirection: 'y', scaleValue: 11.5, distortion: 2.6 },
    {
      id: 't-rock-ramp',
      type: 'colorRamp',
      name: 'Cliff Rock Palette',
      rampStops: [
        { pos: 0.15, color: '#786048' },
        { pos: 0.52, color: rock },
        { pos: 0.88, color: '#e2cba5' },
      ],
    },
    {
      id: 't-slope-range',
      type: 'mapRange',
      name: 'Slope Cliff Angle (°)',
      fromMin: slopeStart,
      fromMax: slopeEnd,
      toMin: 0,
      toMax: 1,
      interpolation: 'smooth',
      clamp: true,
    },
    { id: 't-mix-cliff', type: 'mixColor', name: 'Mix Grass / Cliff', blendMode: 'mix', factor: 0.5, colorA: grass, colorB: rock },
    { id: 't-mix-path', type: 'mixColor', name: 'Mix Dirt Path', blendMode: 'mix', factor: 0, colorA: grass, colorB: path },
    { id: 't-mix-river', type: 'mixColor', name: 'Mix River Water', blendMode: 'mix', factor: 0, colorA: grass, colorB: water },
    { id: 't-foam-mul', type: 'math', name: 'Waterfall Mask', operation: 'multiply' },
    {
      id: 't-foam-range',
      type: 'mapRange',
      name: 'Foam Threshold',
      fromMin: 0.12,
      fromMax: 0.42,
      toMin: 0,
      toMax: 0.9,
      interpolation: 'smooth',
      clamp: true,
    },
    { id: 't-mix-foam', type: 'mixColor', name: 'Mix Waterfall Foam', blendMode: 'mix', factor: 0, colorA: water, colorB: '#e9f6fc' },
    {
      id: 't-cavity-range',
      type: 'mapRange',
      name: 'Cavity Shadow',
      fromMin: 0,
      fromMax: 1,
      toMin: 1,
      toMax: 0.72,
      interpolation: 'smooth',
      clamp: true,
    },
    { id: 't-mix-ao', type: 'mixColor', name: 'Apply Cavity AO', blendMode: 'multiply', factor: 0.65, colorA: '#ffffff', colorB: '#cbd5e1' },
    { id: 't-bsdf', type: 'principled', name: 'Principled BSDF', roughness: 0.88, metallic: 0.02, specular: 0.35 },
    { id: 't-out', type: 'output', name: 'Material Output' },
  ];

  const links: MaterialLink[] = [
    { id: 'tl-1', fromNodeId: 't-geo', fromSocket: 'position', toNodeId: 't-noise', toSocket: 'vector' },
    { id: 'tl-2', fromNodeId: 't-noise', fromSocket: 'fac', toNodeId: 't-grass-ramp', toSocket: 'fac' },
    { id: 'tl-3', fromNodeId: 't-geo', fromSocket: 'position', toNodeId: 't-strata', toSocket: 'vector' },
    { id: 'tl-4', fromNodeId: 't-strata', fromSocket: 'fac', toNodeId: 't-rock-ramp', toSocket: 'fac' },
    { id: 'tl-5', fromNodeId: 't-geo', fromSocket: 'slope', toNodeId: 't-slope-range', toSocket: 'value' },
    { id: 'tl-6', fromNodeId: 't-slope-range', fromSocket: 'result', toNodeId: 't-mix-cliff', toSocket: 'fac' },
    { id: 'tl-7', fromNodeId: 't-grass-ramp', fromSocket: 'color', toNodeId: 't-mix-cliff', toSocket: 'colorA' },
    { id: 'tl-8', fromNodeId: 't-rock-ramp', fromSocket: 'color', toNodeId: 't-mix-cliff', toSocket: 'colorB' },
    { id: 'tl-9', fromNodeId: 't-geo', fromSocket: 'path', toNodeId: 't-mix-path', toSocket: 'fac' },
    { id: 'tl-10', fromNodeId: 't-mix-cliff', fromSocket: 'color', toNodeId: 't-mix-path', toSocket: 'colorA' },
    { id: 'tl-11', fromNodeId: 't-geo', fromSocket: 'river', toNodeId: 't-mix-river', toSocket: 'fac' },
    { id: 'tl-12', fromNodeId: 't-mix-path', fromSocket: 'color', toNodeId: 't-mix-river', toSocket: 'colorA' },
    { id: 'tl-13', fromNodeId: 't-geo', fromSocket: 'river', toNodeId: 't-foam-mul', toSocket: 'valueA' },
    { id: 'tl-14', fromNodeId: 't-geo', fromSocket: 'slopeFactor', toNodeId: 't-foam-mul', toSocket: 'valueB' },
    { id: 'tl-15', fromNodeId: 't-foam-mul', fromSocket: 'value', toNodeId: 't-foam-range', toSocket: 'value' },
    { id: 'tl-16', fromNodeId: 't-foam-range', fromSocket: 'result', toNodeId: 't-mix-foam', toSocket: 'fac' },
    { id: 'tl-17', fromNodeId: 't-mix-river', fromSocket: 'color', toNodeId: 't-mix-foam', toSocket: 'colorA' },
    { id: 'tl-18', fromNodeId: 't-geo', fromSocket: 'cavity', toNodeId: 't-cavity-range', toSocket: 'value' },
    { id: 'tl-19', fromNodeId: 't-mix-foam', fromSocket: 'color', toNodeId: 't-mix-ao', toSocket: 'colorA' },
    { id: 'tl-20', fromNodeId: 't-cavity-range', fromSocket: 'result', toNodeId: 't-mix-ao', toSocket: 'colorB' },
    { id: 'tl-21', fromNodeId: 't-mix-ao', fromSocket: 'color', toNodeId: 't-bsdf', toSocket: 'baseColor' },
    { id: 'tl-22', fromNodeId: 't-bsdf', fromSocket: 'bsdf', toNodeId: 't-out', toSocket: 'surface' },
  ];

  return { materialNodes: nodes, materialLinks: links };
}

/**
 * Builds a pure procedural Blender-style tree material graph with ZERO baked images.
 * Uses mesh vertex attributes:
 * - Path Mask (0 = wood/bark, 1 = foliage/leaves)
 * - River Mask (0 = shaded inner leaves, 1 = sunlit outer canopy tips)
 * - Cavity (ambient crevice darkening at root flares, branch forks, and leaf undersides)
 */
export function createTreeMaterialGraph(colors?: {
  barkDark?: string;
  barkLight?: string;
  leafDark?: string;
  leafMid?: string;
  leafTip?: string;
  roughness?: number;
}): {
  materialNodes: MaterialNode[];
  materialLinks: MaterialLink[];
} {
  const barkDark = colors?.barkDark ?? '#4a3525';
  const barkLight = colors?.barkLight ?? '#7e5c3e';
  const leafDark = colors?.leafDark ?? '#2d5c28';
  const leafMid = colors?.leafMid ?? '#5fa33c';
  const leafTip = colors?.leafTip ?? '#a6d95b';

  const nodes: MaterialNode[] = [
    { id: 'tr-geo', type: 'geometry', name: 'Geometry (Tree Data)' },
    { id: 'tr-bark-wave', type: 'waveTexture', name: 'Bark Grain (Wave X)', waveDirection: 'x', scaleValue: 18, distortion: 3.4 },
    {
      id: 'tr-bark-ramp',
      type: 'colorRamp',
      name: 'Bark Palette',
      rampStops: [
        { pos: 0.15, color: barkDark },
        { pos: 0.85, color: barkLight },
      ],
    },
    { id: 'tr-leaf-noise', type: 'noiseTexture', name: 'Leaf Variation', scaleValue: 3.2, detail: 3 },
    {
      id: 'tr-leaf-ramp',
      type: 'colorRamp',
      name: 'Foliage Palette',
      rampStops: [
        { pos: 0.2, color: leafDark },
        { pos: 0.6, color: leafMid },
        { pos: 0.92, color: leafTip },
      ],
    },
    { id: 'tr-mix-sun', type: 'mixColor', name: 'Canopy Sun Highlight', blendMode: 'mix', factor: 0.35, colorA: leafMid, colorB: leafTip },
    { id: 'tr-sun-range', type: 'mapRange', name: 'Tip Sunlight', fromMin: 0.25, fromMax: 0.95, toMin: 0, toMax: 0.62, interpolation: 'smooth', clamp: true },
    { id: 'tr-mix-mask', type: 'mixColor', name: 'Mix Bark / Foliage', blendMode: 'mix', factor: 0, colorA: barkLight, colorB: leafMid },
    { id: 'tr-cavity-range', type: 'mapRange', name: 'Cavity Shadow', fromMin: 0, fromMax: 1, toMin: 0.68, toMax: 1, interpolation: 'smooth', clamp: true },
    { id: 'tr-mix-ao', type: 'mixColor', name: 'Apply Cavity AO', blendMode: 'multiply', factor: 0.72, colorA: '#ffffff', colorB: '#cbd5e1' },
    { id: 'tr-bsdf', type: 'principled', name: 'Principled BSDF', roughness: colors?.roughness ?? 0.84, metallic: 0, specular: 0.28 },
    { id: 'tr-out', type: 'output', name: 'Material Output' },
  ];

  const links: MaterialLink[] = [
    { id: 'trl-1', fromNodeId: 'tr-geo', fromSocket: 'position', toNodeId: 'tr-bark-wave', toSocket: 'vector' },
    { id: 'trl-2', fromNodeId: 'tr-bark-wave', fromSocket: 'fac', toNodeId: 'tr-bark-ramp', toSocket: 'fac' },
    { id: 'trl-3', fromNodeId: 'tr-geo', fromSocket: 'position', toNodeId: 'tr-leaf-noise', toSocket: 'vector' },
    { id: 'trl-4', fromNodeId: 'tr-leaf-noise', fromSocket: 'fac', toNodeId: 'tr-leaf-ramp', toSocket: 'fac' },
    { id: 'trl-5', fromNodeId: 'tr-geo', fromSocket: 'river', toNodeId: 'tr-sun-range', toSocket: 'value' },
    { id: 'trl-6', fromNodeId: 'tr-sun-range', fromSocket: 'result', toNodeId: 'tr-mix-sun', toSocket: 'fac' },
    { id: 'trl-7', fromNodeId: 'tr-leaf-ramp', fromSocket: 'color', toNodeId: 'tr-mix-sun', toSocket: 'colorA' },
    { id: 'trl-8', fromNodeId: 'tr-geo', fromSocket: 'path', toNodeId: 'tr-mix-mask', toSocket: 'fac' },
    { id: 'trl-9', fromNodeId: 'tr-bark-ramp', fromSocket: 'color', toNodeId: 'tr-mix-mask', toSocket: 'colorA' },
    { id: 'trl-10', fromNodeId: 'tr-mix-sun', fromSocket: 'color', toNodeId: 'tr-mix-mask', toSocket: 'colorB' },
    { id: 'trl-11', fromNodeId: 'tr-geo', fromSocket: 'cavity', toNodeId: 'tr-cavity-range', toSocket: 'value' },
    { id: 'trl-12', fromNodeId: 'tr-mix-mask', fromSocket: 'color', toNodeId: 'tr-mix-ao', toSocket: 'colorA' },
    { id: 'trl-13', fromNodeId: 'tr-cavity-range', fromSocket: 'result', toNodeId: 'tr-mix-ao', toSocket: 'colorB' },
    { id: 'trl-14', fromNodeId: 'tr-mix-ao', fromSocket: 'color', toNodeId: 'tr-bsdf', toSocket: 'baseColor' },
    { id: 'trl-15', fromNodeId: 'tr-bsdf', fromSocket: 'bsdf', toNodeId: 'tr-out', toSocket: 'surface' },
  ];

  return { materialNodes: nodes, materialLinks: links };
}

/**
 * Dedicated procedural Bark material graph for the separate tree trunk/branches object.
 * Uses Texture Coordinate [UV] -> Mapping -> Wave Texture (X) so bark ridges wrap seamlessly
 * around every tube and follow each branch/root's exact 3D direction instead of staying vertical.
 */
export function createBarkMaterialGraph(colors?: {
  barkDark?: string;
  barkLight?: string;
  roughness?: number;
}): {
  materialNodes: MaterialNode[];
  materialLinks: MaterialLink[];
} {
  const barkDark = colors?.barkDark ?? '#4a3525';
  const barkLight = colors?.barkLight ?? '#856242';
  return {
    materialNodes: [
      { id: 'bk-coord', type: 'textureCoordinate', name: 'Texture Coordinate' },
      {
        id: 'bk-map',
        type: 'mapping',
        name: 'Mapping',
        mappingType: 'point',
        location: [0, 0, 0],
        rotation: [0, 0, 0],
        scale: [1, 1, 1],
      },
      // 6 * 2π = 37.699 gives 6 complete seamless bark ridges wrapping around u=[0..1]
      { id: 'bk-wave', type: 'waveTexture', name: 'Bark Grain (Follow UV)', waveDirection: 'x', scaleValue: 37.7, distortion: 2.2 },
      {
        id: 'bk-ramp',
        type: 'colorRamp',
        name: 'Bark Palette',
        rampStops: [
          { pos: 0.15, color: barkDark },
          { pos: 0.85, color: barkLight },
        ],
      },
      { id: 'bk-geo', type: 'geometry', name: 'Geometry (Cavity)' },
      { id: 'bk-cav', type: 'mapRange', name: 'Cavity Shadow', fromMin: 0, fromMax: 1, toMin: 0.65, toMax: 1, interpolation: 'smooth', clamp: true },
      { id: 'bk-ao', type: 'mixColor', name: 'Apply Cavity AO', blendMode: 'multiply', factor: 0.65, colorA: '#ffffff', colorB: '#cbd5e1' },
      { id: 'bk-bsdf', type: 'principled', name: 'Principled BSDF', roughness: colors?.roughness ?? 0.9, metallic: 0, specular: 0.25 },
      { id: 'bk-out', type: 'output', name: 'Material Output' },
    ],
    materialLinks: [
      { id: 'bkl-coord', fromNodeId: 'bk-coord', fromSocket: 'uv', toNodeId: 'bk-map', toSocket: 'vector' },
      { id: 'bkl-1', fromNodeId: 'bk-map', fromSocket: 'vector', toNodeId: 'bk-wave', toSocket: 'vector' },
      { id: 'bkl-2', fromNodeId: 'bk-wave', fromSocket: 'fac', toNodeId: 'bk-ramp', toSocket: 'fac' },
      { id: 'bkl-3', fromNodeId: 'bk-geo', fromSocket: 'cavity', toNodeId: 'bk-cav', toSocket: 'value' },
      { id: 'bkl-4', fromNodeId: 'bk-ramp', fromSocket: 'color', toNodeId: 'bk-ao', toSocket: 'colorA' },
      { id: 'bkl-5', fromNodeId: 'bk-cav', fromSocket: 'result', toNodeId: 'bk-ao', toSocket: 'colorB' },
      { id: 'bkl-6', fromNodeId: 'bk-ao', fromSocket: 'color', toNodeId: 'bk-bsdf', toSocket: 'baseColor' },
      { id: 'bkl-7', fromNodeId: 'bk-bsdf', fromSocket: 'bsdf', toNodeId: 'bk-out', toSocket: 'surface' },
    ],
  };
}

/** Dedicated procedural Foliage material graph for the separate tree leaves object. */
export function createLeafProceduralMaterialGraph(colors?: {
  leafDark?: string;
  leafMid?: string;
  leafTip?: string;
  roughness?: number;
}): {
  materialNodes: MaterialNode[];
  materialLinks: MaterialLink[];
} {
  const leafDark = colors?.leafDark ?? '#2f5f29';
  const leafMid = colors?.leafMid ?? '#5fa33c';
  const leafTip = colors?.leafTip ?? '#a8da5d';
  return {
    materialNodes: [
      { id: 'lf-geo', type: 'geometry', name: 'Geometry (Leaves)' },
      { id: 'lf-noise', type: 'noiseTexture', name: 'Leaf Variation', scaleValue: 2.8, detail: 3 },
      {
        id: 'lf-ramp',
        type: 'colorRamp',
        name: 'Foliage Palette',
        rampStops: [
          { pos: 0.2, color: leafDark },
          { pos: 0.58, color: leafMid },
          { pos: 0.9, color: leafTip },
        ],
      },
      { id: 'lf-sun-range', type: 'mapRange', name: 'Canopy Sunlight', fromMin: 0.2, fromMax: 0.95, toMin: 0, toMax: 0.55, interpolation: 'smooth', clamp: true },
      { id: 'lf-sun-mix', type: 'mixColor', name: 'Sunlit Tips', blendMode: 'mix', factor: 0.35, colorA: leafMid, colorB: leafTip },
      { id: 'lf-cav', type: 'mapRange', name: 'Leaf Cavity AO', fromMin: 0, fromMax: 1, toMin: 0.68, toMax: 1, interpolation: 'smooth', clamp: true },
      { id: 'lf-ao', type: 'mixColor', name: 'Apply Cavity AO', blendMode: 'multiply', factor: 0.62, colorA: '#ffffff', colorB: '#cbd5e1' },
      { id: 'lf-bsdf', type: 'principled', name: 'Principled BSDF', roughness: colors?.roughness ?? 0.78, metallic: 0, specular: 0.28 },
      { id: 'lf-out', type: 'output', name: 'Material Output' },
    ],
    materialLinks: [
      { id: 'lfl-1', fromNodeId: 'lf-geo', fromSocket: 'position', toNodeId: 'lf-noise', toSocket: 'vector' },
      { id: 'lfl-2', fromNodeId: 'lf-noise', fromSocket: 'fac', toNodeId: 'lf-ramp', toSocket: 'fac' },
      { id: 'lfl-3', fromNodeId: 'lf-geo', fromSocket: 'height', toNodeId: 'lf-sun-range', toSocket: 'value' },
      { id: 'lfl-4', fromNodeId: 'lf-sun-range', fromSocket: 'result', toNodeId: 'lf-sun-mix', toSocket: 'fac' },
      { id: 'lfl-5', fromNodeId: 'lf-ramp', fromSocket: 'color', toNodeId: 'lf-sun-mix', toSocket: 'colorA' },
      { id: 'lfl-6', fromNodeId: 'lf-geo', fromSocket: 'cavity', toNodeId: 'lf-cav', toSocket: 'value' },
      { id: 'lfl-7', fromNodeId: 'lf-sun-mix', fromSocket: 'color', toNodeId: 'lf-ao', toSocket: 'colorA' },
      { id: 'lfl-8', fromNodeId: 'lf-cav', fromSocket: 'result', toNodeId: 'lf-ao', toSocket: 'colorB' },
      { id: 'lfl-9', fromNodeId: 'lf-ao', fromSocket: 'color', toNodeId: 'lf-bsdf', toSocket: 'baseColor' },
      { id: 'lfl-10', fromNodeId: 'lf-bsdf', fromSocket: 'bsdf', toNodeId: 'lf-out', toSocket: 'surface' },
    ],
  };
}

/**
 * Dedicated Blender-style transparent leaf cutout graph:
 * Texture Coordinate [UV] -> Mapping -> Image Texture [Color -> Base Color, Alpha -> Alpha] -> Principled BSDF -> Material Output.
 */
export function createLeafCutoutMaterialGraph(params: {
  imageBlockId: string;
  imageName: string;
  imageDataUrl: string;
  roughness?: number;
}): {
  materialNodes: MaterialNode[];
  materialLinks: MaterialLink[];
} {
  return {
    materialNodes: [
      { id: 'lfc-coord', type: 'textureCoordinate', name: 'Texture Coordinate' },
      {
        id: 'lfc-map',
        type: 'mapping',
        name: 'Mapping',
        mappingType: 'point',
        location: [0, 0, 0],
        rotation: [0, 0, 0],
        scale: [1, 1, 1],
      },
      {
        id: 'lfc-img',
        type: 'imageTexture',
        name: 'Leaf Sprig (PNG Transparan)',
        imageBlockId: params.imageBlockId,
        imageName: params.imageName,
        imageDataUrl: params.imageDataUrl,
      },
      {
        id: 'lfc-bsdf',
        type: 'principled',
        name: 'Principled BSDF',
        roughness: params.roughness ?? 0.72,
        metallic: 0,
        specular: 0.25,
      },
      { id: 'lfc-out', type: 'output', name: 'Material Output' },
    ],
    materialLinks: [
      { id: 'lfcl-1', fromNodeId: 'lfc-coord', fromSocket: 'uv', toNodeId: 'lfc-map', toSocket: 'vector' },
      { id: 'lfcl-2', fromNodeId: 'lfc-map', fromSocket: 'vector', toNodeId: 'lfc-img', toSocket: 'vector' },
      { id: 'lfcl-3', fromNodeId: 'lfc-img', fromSocket: 'color', toNodeId: 'lfc-bsdf', toSocket: 'baseColor' },
      { id: 'lfcl-4', fromNodeId: 'lfc-img', fromSocket: 'alpha', toNodeId: 'lfc-bsdf', toSocket: 'alpha' },
      { id: 'lfcl-5', fromNodeId: 'lfc-bsdf', fromSocket: 'bsdf', toNodeId: 'lfc-out', toSocket: 'surface' },
    ],
  };
}

function legacyUvMappingToSocket(
  mapping: MaterialNode['uvMapping']
): 'uv' | 'generated' | 'object' | 'spherical' {
  if (mapping === 'planar') return 'generated';
  if (mapping === 'cubic') return 'object';
  if (mapping === 'spherical') return 'spherical';
  return 'uv';
}

function coordSocketToProjection(socket: string | undefined): TextureProjection {
  switch (socket) {
    case 'generated':
    case 'planar':
      return 'generated';
    case 'object':
    case 'cubic':
      return 'object';
    case 'normal':
      return 'normal';
    case 'spherical':
      return 'spherical';
    case 'uv':
    default:
      return 'uv';
  }
}

/**
 * Migrates legacy Image Texture nodes that stored `uvMapping` inline into separate
 * Texture Coordinate nodes wired into Image Texture -> Vector.
 * Returns `migrated: false` if no changes are needed.
 */
export function migrateLegacyMaterialGraph(
  nodes: MaterialNode[],
  links: MaterialLink[]
): { nodes: MaterialNode[]; links: MaterialLink[]; migrated: boolean } {
  let nextNodes = nodes;
  let nextLinks = links;
  let migrated = false;

  for (const node of nodes) {
    if (node.type !== 'imageTexture' || !node.uvMapping) continue;
    const hasVectorLink = nextLinks.some(
      (link) => link.toNodeId === node.id && link.toSocket === 'vector'
    );
    const socket = legacyUvMappingToSocket(node.uvMapping);
    const idx = nextNodes.findIndex((n) => n.id === node.id);
    if (idx < 0) continue;

    if (!hasVectorLink && node.uvMapping !== 'uv') {
      const coordId = `mat-texcoord-mig-${node.id}`;
      const coordNode: MaterialNode = {
        id: coordId,
        type: 'textureCoordinate',
        name: 'Texture Coordinate',
      };
      const updated = nextNodes.map((item) => {
        if (item.id !== node.id) return item;
        const { uvMapping: _removed, ...rest } = item;
        return rest;
      });
      updated.splice(idx, 0, coordNode);
      nextNodes = updated;
      nextLinks = [
        ...nextLinks,
        {
          id: `link-${coordId}-${node.id}-vector`,
          fromNodeId: coordId,
          fromSocket: socket,
          toNodeId: node.id,
          toSocket: 'vector',
        },
      ];
      migrated = true;
    } else if (node.uvMapping !== undefined) {
      nextNodes = nextNodes.map((item) => {
        if (item.id !== node.id) return item;
        const { uvMapping: _removed, ...rest } = item;
        return rest;
      });
      migrated = true;
    }
  }

  return { nodes: nextNodes, links: nextLinks, migrated };
}

/**
 * Resolves Blender-style Texture Coordinate -> Mapping -> Image Texture vector transform chain.
 * Supports arbitrary chains of Mapping nodes and guards against cycles.
 */
export function resolveTextureVector(
  imageNode: MaterialNode | undefined,
  byId: Map<string, MaterialNode>,
  links: MaterialLink[]
): TextureVectorTransform {
  if (!imageNode) return createDefaultTextureTransform('uv');

  let projection: TextureProjection = imageNode.uvMapping ?? 'uv';
  let mappingType: MappingVectorType = 'point';
  let locX = 0;
  let locY = 0;
  let locZ = 0;
  let rotX = 0;
  let rotY = 0;
  let rotZ = 0;
  let scaleX = 1;
  let scaleY = 1;
  let scaleZ = 1;
  let foundMapping = false;

  const visited = new Set<string>([imageNode.id]);
  let currentId = imageNode.id;

  // Walk backwards from Image Texture [vector] -> Mapping [vector] -> Texture Coordinate [socket]
  for (let depth = 0; depth < 8; depth++) {
    const link = links.find((item) => item.toNodeId === currentId && item.toSocket === 'vector');
    if (!link || visited.has(link.fromNodeId)) break;
    visited.add(link.fromNodeId);
    const source = byId.get(link.fromNodeId);
    if (!source) break;

    if (source.type === 'textureCoordinate') {
      projection = coordSocketToProjection(link.fromSocket);
      break;
    }

    if (source.type === 'mapping') {
      if (!foundMapping) {
        mappingType = source.mappingType ?? 'point';
        foundMapping = true;
      }
      const loc = source.location ?? [0, 0, 0];
      const rot = source.rotation ?? [0, 0, 0];
      const scl = source.scale ?? [1, 1, 1];
      locX += Number.isFinite(loc[0]) ? loc[0] : 0;
      locY += Number.isFinite(loc[1]) ? loc[1] : 0;
      locZ += Number.isFinite(loc[2]) ? loc[2] : 0;
      rotX += Number.isFinite(rot[0]) ? rot[0] : 0;
      rotY += Number.isFinite(rot[1]) ? rot[1] : 0;
      rotZ += Number.isFinite(rot[2]) ? rot[2] : 0;
      scaleX *= Number.isFinite(scl[0]) ? scl[0] : 1;
      scaleY *= Number.isFinite(scl[1]) ? scl[1] : 1;
      scaleZ *= Number.isFinite(scl[2]) ? scl[2] : 1;
      currentId = source.id;
      continue;
    }

    break;
  }

  return {
    projection,
    mappingType,
    location: [locX, locY, locZ],
    rotation: [rotX, rotY, rotZ],
    scale: [scaleX, scaleY, scaleZ],
  };
}

export function getMaterialColorInput(nodes: MaterialNode[], links: MaterialLink[]) {
  const byId = new Map(nodes.map((node) => [node.id, node]));
  const outputNode = nodes.find((node) => node.type === 'output');
  const surfaceLink = outputNode ? links.find((link) => link.toNodeId === outputNode.id && link.toSocket === 'surface') : undefined;
  const linkedShader = surfaceLink ? byId.get(surfaceLink.fromNodeId) : undefined;
  const shader = linkedShader && (linkedShader.type === 'principled' || linkedShader.type === 'diffuse')
    ? linkedShader
    : nodes.find((node) => node.type === 'principled' || node.type === 'diffuse');
  if (!shader) return undefined;
  const socket = shader.type === 'principled' ? 'baseColor' : 'color';
  const link = links.find((item) => item.toNodeId === shader.id && item.toSocket === socket);
  return link ? nodes.find((node) => node.id === link.fromNodeId) : undefined;
}

export function evaluateMaterialGraph(object: SceneObject): MaterialEvaluation {
  const fallback = createDefaultMaterialGraph(object.color);
  const nodes = object.materialNodes?.length ? object.materialNodes : fallback.materialNodes;
  const links = object.materialLinks ?? fallback.materialLinks;
  const byId = new Map(nodes.map((node) => [node.id, node]));
  const input = (node: MaterialNode, socket: string) => {
    const link = links.find((item) => item.toNodeId === node.id && item.toSocket === socket);
    return link ? byId.get(link.fromNodeId) : undefined;
  };
  const outputNode = nodes.find((node) => node.type === 'output');
  const surfaceLink = outputNode ? links.find((link) => link.toNodeId === outputNode.id && link.toSocket === 'surface') : undefined;
  const linkedShader = surfaceLink ? byId.get(surfaceLink.fromNodeId) : undefined;
  const shader = linkedShader && (linkedShader.type === 'principled' || linkedShader.type === 'diffuse')
    ? linkedShader
    : nodes.find((node) => node.type === 'principled' || node.type === 'diffuse');
  const resolveColor = (node?: MaterialNode): { color?: string; map?: string } => {
    if (!node) return { color: object.color };
    if (node.type === 'solidColor') return { color: node.color ?? object.color };
    if (node.type === 'imageTexture') return { map: node.imageDataUrl };
    return { color: object.color };
  };
  const resolveTexture = (node?: MaterialNode) => (node?.type === 'imageTexture' ? node.imageDataUrl : undefined);
  const resolveNumber = (node: MaterialNode | undefined, fallbackValue: number): number => {
    if (!node) return fallbackValue;
    if (node.type === 'value') return node.value ?? fallbackValue;
    if (node.type === 'math') {
      const a = resolveNumber(input(node, 'valueA'), 0);
      const b = resolveNumber(input(node, 'valueB'), 0);
      if (node.operation === 'add') return a + b;
      if (node.operation === 'subtract') return a - b;
      if (node.operation === 'divide') return Math.abs(b) < 1e-8 ? 0 : a / b;
      return a * b;
    }
    return fallbackValue;
  };
  const defaultTx = createDefaultTextureTransform('uv');
  if (!shader) {
    return {
      color: object.color,
      map: object.textureDataUrl,
      roughness: object.roughness,
      roughnessMap: undefined,
      metallic: object.metalness,
      metalnessMap: undefined,
      specular: 0.5,
      aoMap: undefined,
      aoIntensity: 1,
      displacementMap: undefined,
      displacementScale: 0,
      alpha: object.alphaMaskDataUrl,
      alphaSourceIsAlphaChannel: false,
      bump: object.bumpMapDataUrl,
      bumpStrength: object.bumpScale ?? 0.08,
      normalMap: undefined,
      normalStrength: 1,
      uvMapping: 'uv',
      textureTransform: defaultTx,
      roughnessTransform: defaultTx,
      metalnessTransform: defaultTx,
      aoTransform: defaultTx,
      displacementTransform: defaultTx,
      alphaTransform: defaultTx,
      bumpTransform: defaultTx,
      normalTransform: defaultTx,
    };
  }
  const colorInputNode = input(shader, shader.type === 'principled' ? 'baseColor' : 'color');
  const base = resolveColor(colorInputNode);
  const normalSource = input(shader, 'normal');
  const bumpNode = normalSource?.type === 'bump' ? normalSource : undefined;
  const alphaLink = links.find(
    (link) => link.toNodeId === shader.id && link.toSocket === 'alpha'
  );
  const alphaNode = alphaLink && byId.get(alphaLink.fromNodeId)?.type === 'imageTexture'
    ? byId.get(alphaLink.fromNodeId)
    : undefined;
  const alphaSourceIsAlphaChannel = Boolean(alphaLink && alphaLink.fromSocket === 'alpha' && alphaNode);
  const roughnessInputNode = input(shader, 'roughness');
  const metallicInputNode = shader.type === 'principled' ? input(shader, 'metallic') : undefined;
  const aoInputNode = shader.type === 'principled' ? input(shader, 'ao') : undefined;
  const heightInputNode = shader.type === 'principled' ? input(shader, 'height') : undefined;
  const bumpSource = bumpNode ? input(bumpNode, 'height') : undefined;
  const normalMapNode = normalSource?.type === 'normalMap' ? normalSource : undefined;
  const normalMapSource = normalMapNode ? input(normalMapNode, 'color') : undefined;
  const alphaSource = alphaNode ?? input(shader, 'alpha');
  const bumpStrengthSource = bumpNode ? input(bumpNode, 'strength') : undefined;
  const strength = resolveNumber(bumpStrengthSource, bumpNode?.strength ?? object.bumpScale ?? 0.08);

  const roughnessMap = resolveTexture(roughnessInputNode);
  const metalnessMap = resolveTexture(metallicInputNode);
  const aoMap = resolveTexture(aoInputNode);
  const displacementMap = resolveTexture(heightInputNode);

  const colorTransform = base.map
    ? resolveTextureVector(colorInputNode, byId, links)
    : defaultTx;
  const roughnessTransform = roughnessMap
    ? resolveTextureVector(roughnessInputNode, byId, links)
    : defaultTx;
  const metalnessTransform = metalnessMap
    ? resolveTextureVector(metallicInputNode, byId, links)
    : defaultTx;
  const aoTransform = aoMap
    ? resolveTextureVector(aoInputNode, byId, links)
    : defaultTx;
  const displacementTransform = displacementMap
    ? resolveTextureVector(heightInputNode, byId, links)
    : defaultTx;
  const alphaTransform = alphaSource?.type === 'imageTexture'
    ? resolveTextureVector(alphaSource, byId, links)
    : defaultTx;
  const bumpTransform = bumpSource?.type === 'imageTexture'
    ? resolveTextureVector(bumpSource, byId, links)
    : defaultTx;
  const normalTransform = normalMapSource?.type === 'imageTexture'
    ? resolveTextureVector(normalMapSource, byId, links)
    : defaultTx;

  const uvMapping = base.map
    ? colorTransform.projection
    : normalMapSource?.type === 'imageTexture'
    ? normalTransform.projection
    : roughnessMap
    ? roughnessTransform.projection
    : metalnessMap
    ? metalnessTransform.projection
    : aoMap
    ? aoTransform.projection
    : displacementMap
    ? displacementTransform.projection
    : bumpSource?.type === 'imageTexture'
    ? bumpTransform.projection
    : alphaSource?.type === 'imageTexture'
    ? alphaTransform.projection
    : 'uv';

  return {
    color: base.color ?? object.color,
    map: base.map ?? (shader.type === 'diffuse' ? object.textureDataUrl : undefined),
    roughness: resolveNumber(roughnessInputNode, shader.roughness ?? object.roughness),
    roughnessMap,
    metallic: shader.type === 'principled' ? resolveNumber(metallicInputNode, shader.metallic ?? object.metalness) : 0,
    metalnessMap,
    specular: resolveNumber(input(shader, 'specular'), shader.specular ?? 0.5),
    aoMap,
    aoIntensity: shader.aoIntensity ?? 1,
    displacementMap,
    displacementScale: shader.displacementScale ?? 0.04,
    alpha: resolveTexture(alphaSource) ?? object.alphaMaskDataUrl,
    alphaSourceIsAlphaChannel,
    bump: resolveTexture(bumpSource) ?? (bumpNode ? undefined : object.bumpMapDataUrl),
    bumpStrength: strength * (bumpNode?.distance ?? 1),
    normalMap: resolveTexture(normalMapSource),
    normalStrength: normalMapNode?.strength ?? 1,
    uvMapping,
    textureTransform: colorTransform,
    roughnessTransform,
    metalnessTransform,
    aoTransform,
    displacementTransform,
    alphaTransform,
    bumpTransform,
    normalTransform,
  };
}
