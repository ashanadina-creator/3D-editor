import React from 'react';
import { ImagePlus, Layers3, Plus, Puzzle, Sparkles, Upload, X } from 'lucide-react';
import {
  createDefaultMaterialGraph,
  createTerrainMaterialGraph,
  migrateLegacyMaterialGraph,
} from '../engine/materialGraph';
import { PbrMapGeneratorModal } from './PbrMapGeneratorModal';
import {
  ClampMode,
  ColorRampStop,
  GradientType,
  MappingVectorType,
  MaterialLink,
  MaterialMathOperation,
  MaterialNode,
  MaterialNodeType,
  MixBlendMode,
  SceneObject,
  VectorMathOperation,
  VertexAttributeName,
  WaveDirection,
} from '../engine/types';
import { useImageDataBlocks } from '../engine/dataBlocks';
import { AnimatableColor, AnimatableSlider } from './AnimatableValue';
import { ColorPicker } from './ColorPicker';
import {
  applyLinkedNodePatch,
  NodeStackEditor,
  SharedNodeCategory,
  SharedNodeSocket,
} from './NodeStackEditor';
import { getAddonLabel, isAddonEnabled, TERRAIN_ADDON_ID } from '../addons/registry';
import { EditorAddonsState } from '../addons/types';
import { resolveObjectAddonId } from '../engine/geometryNodes';

interface Props {
  object: SceneObject | undefined;
  objects: SceneObject[];
  onSelectObject: (id: string) => void;
  onUpdate: (id: string, patch: Partial<SceneObject>) => void;
  onClose: () => void;
  addonsState: EditorAddonsState;
}

type SocketKind = 'color' | 'value' | 'shader' | 'normal' | 'vector';
type Socket = SharedNodeSocket & { kind: SocketKind };

const socketDotClass: Record<SocketKind, string> = {
  color: 'bg-amber-300',
  value: 'bg-slate-300',
  shader: 'bg-emerald-400',
  normal: 'bg-indigo-300',
  vector: 'bg-violet-400',
};

const outputs: Record<MaterialNodeType, Socket[]> = {
  // Input
  geometry: [
    { id: 'slope', label: 'Slope (°)', kind: 'value' },
    { id: 'slopeFactor', label: 'Slope (0–1)', kind: 'value' },
    { id: 'height', label: 'Height (0–1)', kind: 'value' },
    { id: 'worldY', label: 'World Y', kind: 'value' },
    { id: 'cavity', label: 'Cavity', kind: 'value' },
    { id: 'path', label: 'Path Mask', kind: 'value' },
    { id: 'river', label: 'River Mask', kind: 'value' },
    { id: 'normal', label: 'Normal', kind: 'normal' },
    { id: 'position', label: 'Position', kind: 'vector' },
  ],
  textureCoordinate: [
    { id: 'uv', label: 'UV', kind: 'vector' },
    { id: 'generated', label: 'Generated', kind: 'vector' },
    { id: 'object', label: 'Object', kind: 'vector' },
    { id: 'normal', label: 'Normal', kind: 'vector' },
    { id: 'spherical', label: 'Spherical', kind: 'vector' },
  ],
  imageTexture: [
    { id: 'color', label: 'Color', kind: 'color' },
    { id: 'alpha', label: 'Alpha', kind: 'value' },
  ],
  solidColor: [{ id: 'color', label: 'Color', kind: 'color' }],
  value: [{ id: 'value', label: 'Value', kind: 'value' }],
  fresnel: [{ id: 'fac', label: 'Fac', kind: 'value' }],
  vertexColor: [
    { id: 'color', label: 'Color', kind: 'color' },
    { id: 'fac', label: 'Fac', kind: 'value' },
  ],
  // Texture
  noiseTexture: [
    { id: 'fac', label: 'Fac', kind: 'value' },
    { id: 'color', label: 'Color', kind: 'color' },
  ],
  waveTexture: [
    { id: 'fac', label: 'Fac', kind: 'value' },
    { id: 'color', label: 'Color', kind: 'color' },
  ],
  voronoiTexture: [
    { id: 'distance', label: 'Distance', kind: 'value' },
    { id: 'color', label: 'Color', kind: 'color' },
  ],
  checkerTexture: [
    { id: 'color', label: 'Color', kind: 'color' },
    { id: 'fac', label: 'Fac', kind: 'value' },
  ],
  gradientTexture: [
    { id: 'fac', label: 'Fac', kind: 'value' },
    { id: 'color', label: 'Color', kind: 'color' },
  ],
  // Color
  mixColor: [{ id: 'color', label: 'Color', kind: 'color' }],
  hueSaturation: [{ id: 'color', label: 'Color', kind: 'color' }],
  brightContrast: [{ id: 'color', label: 'Color', kind: 'color' }],
  invertColor: [{ id: 'color', label: 'Color', kind: 'color' }],
  // Converter
  mapRange: [{ id: 'result', label: 'Result', kind: 'value' }],
  colorRamp: [
    { id: 'color', label: 'Color', kind: 'color' },
    { id: 'alpha', label: 'Alpha', kind: 'value' },
  ],
  math: [{ id: 'value', label: 'Value', kind: 'value' }],
  clamp: [{ id: 'result', label: 'Result', kind: 'value' }],
  separateColor: [
    { id: 'r', label: 'Red', kind: 'value' },
    { id: 'g', label: 'Green', kind: 'value' },
    { id: 'b', label: 'Blue', kind: 'value' },
  ],
  combineColor: [{ id: 'color', label: 'Color', kind: 'color' }],
  // Vector
  mapping: [{ id: 'vector', label: 'Vector', kind: 'vector' }],
  vectorMath: [
    { id: 'vector', label: 'Vector', kind: 'vector' },
    { id: 'value', label: 'Value', kind: 'value' },
  ],
  bump: [{ id: 'normal', label: 'Normal', kind: 'normal' }],
  normalMap: [{ id: 'normal', label: 'Normal', kind: 'normal' }],
  // Shader
  principled: [{ id: 'bsdf', label: 'BSDF', kind: 'shader' }],
  diffuse: [{ id: 'bsdf', label: 'BSDF', kind: 'shader' }],
  emission: [{ id: 'emission', label: 'Emission', kind: 'shader' }],
  mixShader: [{ id: 'shader', label: 'Shader', kind: 'shader' }],
  // Output
  output: [],
};

const inputs: Partial<Record<MaterialNodeType, Socket[]>> = {
  // Input
  imageTexture: [{ id: 'vector', label: 'Vector', kind: 'vector' }],
  fresnel: [{ id: 'ior', label: 'IOR', kind: 'value' }],
  // Texture
  noiseTexture: [{ id: 'vector', label: 'Vector', kind: 'vector' }],
  waveTexture: [{ id: 'vector', label: 'Vector', kind: 'vector' }],
  voronoiTexture: [{ id: 'vector', label: 'Vector', kind: 'vector' }],
  checkerTexture: [
    { id: 'vector', label: 'Vector', kind: 'vector' },
    { id: 'colorA', label: 'Color 1', kind: 'color' },
    { id: 'colorB', label: 'Color 2', kind: 'color' },
  ],
  gradientTexture: [{ id: 'vector', label: 'Vector', kind: 'vector' }],
  // Color
  mixColor: [
    { id: 'fac', label: 'Factor', kind: 'value' },
    { id: 'colorA', label: 'A', kind: 'color' },
    { id: 'colorB', label: 'B', kind: 'color' },
  ],
  hueSaturation: [
    { id: 'hue', label: 'Hue', kind: 'value' },
    { id: 'saturation', label: 'Saturation', kind: 'value' },
    { id: 'value', label: 'Value', kind: 'value' },
    { id: 'fac', label: 'Fac', kind: 'value' },
    { id: 'color', label: 'Color', kind: 'color' },
  ],
  brightContrast: [
    { id: 'color', label: 'Color', kind: 'color' },
    { id: 'bright', label: 'Bright', kind: 'value' },
    { id: 'contrast', label: 'Contrast', kind: 'value' },
  ],
  invertColor: [
    { id: 'fac', label: 'Fac', kind: 'value' },
    { id: 'color', label: 'Color', kind: 'color' },
  ],
  // Converter
  mapRange: [{ id: 'value', label: 'Value', kind: 'value' }],
  colorRamp: [{ id: 'fac', label: 'Fac', kind: 'value' }],
  math: [
    { id: 'valueA', label: 'Value A', kind: 'value' },
    { id: 'valueB', label: 'Value B', kind: 'value' },
  ],
  clamp: [{ id: 'value', label: 'Value', kind: 'value' }],
  separateColor: [{ id: 'color', label: 'Color', kind: 'color' }],
  combineColor: [
    { id: 'r', label: 'Red', kind: 'value' },
    { id: 'g', label: 'Green', kind: 'value' },
    { id: 'b', label: 'Blue', kind: 'value' },
  ],
  // Vector
  mapping: [{ id: 'vector', label: 'Vector', kind: 'vector' }],
  vectorMath: [
    { id: 'vectorA', label: 'Vector A', kind: 'vector' },
    { id: 'vectorB', label: 'Vector B', kind: 'vector' },
    { id: 'scale', label: 'Scale', kind: 'value' },
  ],
  bump: [
    { id: 'strength', label: 'Strength', kind: 'value' },
    { id: 'distance', label: 'Distance', kind: 'value' },
    { id: 'height', label: 'Height', kind: 'value' },
    { id: 'normal', label: 'Normal', kind: 'normal' },
  ],
  normalMap: [
    { id: 'strength', label: 'Strength', kind: 'value' },
    { id: 'color', label: 'Color', kind: 'color' },
  ],
  // Shader
  principled: [
    { id: 'baseColor', label: 'Base Color', kind: 'color' },
    { id: 'metallic', label: 'Metallic', kind: 'value' },
    { id: 'roughness', label: 'Roughness', kind: 'value' },
    { id: 'specular', label: 'Specular', kind: 'value' },
    { id: 'emission', label: 'Emission', kind: 'color' },
    { id: 'emissionStrength', label: 'Emission Str', kind: 'value' },
    { id: 'ao', label: 'AO', kind: 'value' },
    { id: 'height', label: 'Height / Disp', kind: 'value' },
    { id: 'alpha', label: 'Alpha', kind: 'value' },
    { id: 'normal', label: 'Normal', kind: 'normal' },
  ],
  diffuse: [
    { id: 'color', label: 'Color', kind: 'color' },
    { id: 'roughness', label: 'Roughness', kind: 'value' },
    { id: 'normal', label: 'Normal', kind: 'normal' },
  ],
  emission: [
    { id: 'color', label: 'Color', kind: 'color' },
    { id: 'strength', label: 'Strength', kind: 'value' },
  ],
  mixShader: [
    { id: 'fac', label: 'Fac', kind: 'value' },
    { id: 'shaderA', label: 'Shader A', kind: 'shader' },
    { id: 'shaderB', label: 'Shader B', kind: 'shader' },
  ],
  // Output
  output: [{ id: 'surface', label: 'Surface', kind: 'shader' }],
};

const groups: SharedNodeCategory[] = [
  {
    title: 'Input',
    items: [
      { type: 'geometry', label: 'Geometry', description: 'Slope°, Height, Cavity, Masks' },
      { type: 'textureCoordinate', label: 'Texture Coordinate', description: 'UV, Generated, Object, Normal' },
      { type: 'imageTexture', label: 'Image Texture', description: 'Image data block' },
      { type: 'solidColor', label: 'RGB', description: 'Solid color input' },
      { type: 'value', label: 'Value', description: 'Single numeric value' },
      { type: 'fresnel', label: 'Fresnel', description: 'View-angle edge factor (IOR)' },
      { type: 'vertexColor', label: 'Attribute', description: 'Read mesh vertex attribute' },
    ],
  },
  {
    title: 'Texture',
    items: [
      { type: 'noiseTexture', label: 'Noise Texture', description: 'Procedural 3D FBM noise' },
      { type: 'waveTexture', label: 'Wave / Strata', description: 'Layered rock strata bands' },
      { type: 'voronoiTexture', label: 'Voronoi Texture', description: 'Cellular distance & colors' },
      { type: 'checkerTexture', label: 'Checker Texture', description: '3D checkerboard pattern' },
      { type: 'gradientTexture', label: 'Gradient Texture', description: 'Linear, spherical, radial' },
    ],
  },
  {
    title: 'Color',
    items: [
      { type: 'mixColor', label: 'Mix Color', description: 'Blend A & B by factor/mask' },
      { type: 'hueSaturation', label: 'Hue / Sat / Val', description: 'Adjust color HSV channels' },
      { type: 'brightContrast', label: 'Bright / Contrast', description: 'Shift brightness & contrast' },
      { type: 'invertColor', label: 'Invert Color', description: 'Invert RGB channels' },
    ],
  },
  {
    title: 'Converter',
    items: [
      { type: 'mapRange', label: 'Map Range', description: 'Remap Slope° / Height range' },
      { type: 'colorRamp', label: 'Color Ramp', description: 'Gradient stops palette' },
      { type: 'math', label: 'Math', description: 'Add, mul, sin, power, min/max' },
      { type: 'clamp', label: 'Clamp', description: 'Constrain value to min..max' },
      { type: 'separateColor', label: 'Separate Color', description: 'Split Color into R, G, B' },
      { type: 'combineColor', label: 'Combine Color', description: 'Combine R, G, B into Color' },
    ],
  },
  {
    title: 'Vector',
    items: [
      { type: 'mapping', label: 'Mapping', description: 'Location, Rotation, Scale' },
      { type: 'vectorMath', label: 'Vector Math', description: 'Add, scale, normalize, dot' },
      { type: 'bump', label: 'Bump', description: 'Height to surface relief' },
      { type: 'normalMap', label: 'Normal Map', description: 'Normal texture input' },
    ],
  },
  {
    title: 'Shader',
    items: [
      { type: 'principled', label: 'Principled BSDF', description: 'Metallic, roughness, specular' },
      { type: 'diffuse', label: 'Diffuse BSDF', description: 'Simple diffuse surface' },
      { type: 'emission', label: 'Emission', description: 'Self-lit glowing surface' },
      { type: 'mixShader', label: 'Mix Shader', description: 'Blend two surface shaders' },
    ],
  },
  {
    title: 'Output',
    items: [
      { type: 'output', label: 'Material Output', description: 'Final surface output' },
    ],
  },
];

const nodeColor: Record<MaterialNodeType, string> = {
  // Input
  geometry: 'border-cyan-400/50',
  textureCoordinate: 'border-cyan-400/50',
  imageTexture: 'border-sky-400/50',
  solidColor: 'border-amber-400/50',
  value: 'border-slate-400/50',
  fresnel: 'border-cyan-400/60',
  vertexColor: 'border-cyan-400/55',
  // Texture
  noiseTexture: 'border-orange-400/50',
  waveTexture: 'border-orange-400/60',
  voronoiTexture: 'border-orange-400/55',
  checkerTexture: 'border-orange-400/55',
  gradientTexture: 'border-orange-400/50',
  // Color
  mixColor: 'border-amber-400/60',
  hueSaturation: 'border-amber-400/55',
  brightContrast: 'border-amber-400/55',
  invertColor: 'border-amber-400/50',
  // Converter
  mapRange: 'border-teal-400/50',
  colorRamp: 'border-teal-400/60',
  math: 'border-teal-400/50',
  clamp: 'border-teal-400/50',
  separateColor: 'border-teal-400/55',
  combineColor: 'border-teal-400/55',
  // Vector
  mapping: 'border-violet-400/60',
  vectorMath: 'border-violet-400/55',
  bump: 'border-violet-400/50',
  normalMap: 'border-violet-400/50',
  // Shader
  principled: 'border-rose-400/55',
  diffuse: 'border-rose-400/50',
  emission: 'border-rose-400/65',
  mixShader: 'border-rose-400/60',
  // Output
  output: 'border-emerald-400/60',
};

const defaultName: Record<MaterialNodeType, string> = {
  geometry: 'Geometry',
  textureCoordinate: 'Texture Coordinate',
  imageTexture: 'Image Texture',
  solidColor: 'RGB',
  value: 'Value',
  fresnel: 'Fresnel',
  vertexColor: 'Attribute',
  noiseTexture: 'Noise Texture',
  waveTexture: 'Wave / Strata',
  voronoiTexture: 'Voronoi Texture',
  checkerTexture: 'Checker Texture',
  gradientTexture: 'Gradient Texture',
  mixColor: 'Mix Color',
  hueSaturation: 'Hue / Sat / Val',
  brightContrast: 'Bright / Contrast',
  invertColor: 'Invert Color',
  mapRange: 'Map Range',
  colorRamp: 'Color Ramp',
  math: 'Math',
  clamp: 'Clamp',
  separateColor: 'Separate Color',
  combineColor: 'Combine Color',
  mapping: 'Mapping',
  vectorMath: 'Vector Math',
  bump: 'Bump',
  normalMap: 'Normal Map',
  principled: 'Principled BSDF',
  diffuse: 'Diffuse BSDF',
  emission: 'Emission',
  mixShader: 'Mix Shader',
  output: 'Material Output',
};

export const MaterialNodeEditor: React.FC<Props> = ({
  object,
  objects,
  onSelectObject,
  onUpdate,
  onClose,
  addonsState,
}) => {
  const terrainEnabled = isAddonEnabled(addonsState, TERRAIN_ADDON_ID);
  const fallback = React.useMemo(
    () => createDefaultMaterialGraph(object?.color),
    [object?.color]
  );
  const nodes = object?.materialNodes?.length
    ? object.materialNodes
    : fallback.materialNodes;
  const links = object?.materialLinks ?? fallback.materialLinks;
  const [pbrModalOpen, setPbrModalOpen] = React.useState(false);
  const [pbrInitialBlockId, setPbrInitialBlockId] = React.useState<string | undefined>(
    undefined
  );
  const [imageBlocks, setImageBlocks] = useImageDataBlocks();

  const update = (nextNodes: MaterialNode[], nextLinks: MaterialLink[]) => {
    if (object) {
      onUpdate(object.id, { materialNodes: nextNodes, materialLinks: nextLinks });
    }
  };

  const setNode = (node: MaterialNode, patch: Partial<MaterialNode>) => {
    update(applyLinkedNodePatch(nodes, node, patch), links);
  };

  const createMaterialNode = (rawType: string): MaterialNode => {
    const type = rawType as MaterialNodeType;
    return {
      id: 'mat-' + type + '-' + Date.now(),
      type,
      name: defaultName[type],
      ...(type === 'solidColor' ? { color: '#cbd5e1' } : {}),
      ...(type === 'fresnel' ? { ior: 1.45 } : {}),
      ...(type === 'vertexColor' ? { attributeName: 'cavity' as VertexAttributeName } : {}),
      ...(type === 'mapping'
        ? {
            mappingType: 'point' as const,
            location: [0, 0, 0] as [number, number, number],
            rotation: [0, 0, 0] as [number, number, number],
            scale: [1, 1, 1] as [number, number, number],
          }
        : {}),
      ...(type === 'vectorMath'
        ? {
            vectorOp: 'add' as VectorMathOperation,
            vectorA: [0, 0, 0] as [number, number, number],
            vectorB: [1, 1, 1] as [number, number, number],
            value: 1,
          }
        : {}),
      ...(type === 'mapRange'
        ? {
            fromMin: 0,
            fromMax: 1,
            toMin: 0,
            toMax: 1,
            interpolation: 'smooth' as const,
            clamp: true,
          }
        : {}),
      ...(type === 'clamp'
        ? { clampType: 'minmax' as ClampMode, clampMin: 0, clampMax: 1, value: 0.5 }
        : {}),
      ...(type === 'separateColor' ? { color: '#cbd5e1' } : {}),
      ...(type === 'combineColor' ? { rgbR: 0.5, rgbG: 0.5, rgbB: 0.5 } : {}),
      ...(type === 'noiseTexture' ? { scaleValue: 4, detail: 3 } : {}),
      ...(type === 'waveTexture'
        ? { waveDirection: 'y' as const, scaleValue: 10, distortion: 2.4 }
        : {}),
      ...(type === 'voronoiTexture' ? { scaleValue: 5, randomness: 1 } : {}),
      ...(type === 'checkerTexture'
        ? { scaleValue: 6, colorA: '#e2e8f0', colorB: '#334155' }
        : {}),
      ...(type === 'gradientTexture' ? { gradientType: 'linear' as GradientType } : {}),
      ...(type === 'colorRamp'
        ? {
            rampStops: [
              { pos: 0.15, color: '#537e32' },
              { pos: 0.85, color: '#c4a47b' },
            ],
          }
        : {}),
      ...(type === 'mixColor'
        ? {
            blendMode: 'mix' as const,
            factor: 0.5,
            colorA: '#72ad44',
            colorB: '#c4a47b',
          }
        : {}),
      ...(type === 'hueSaturation'
        ? { color: '#cbd5e1', hue: 0.5, saturation: 1, valueAdjust: 1, factor: 1 }
        : {}),
      ...(type === 'brightContrast'
        ? { color: '#cbd5e1', brightness: 0, contrast: 0 }
        : {}),
      ...(type === 'invertColor' ? { color: '#cbd5e1', invertFactor: 1 } : {}),
      ...(type === 'value' ? { value: 0.5 } : {}),
      ...(type === 'principled'
        ? {
            metallic: 0,
            roughness: 0.5,
            specular: 0.5,
            emissionStrength: 1,
            aoIntensity: 1,
            displacementScale: 0.04,
          }
        : {}),
      ...(type === 'diffuse' ? { roughness: 0.5 } : {}),
      ...(type === 'emission' ? { emissionColor: '#38bdf8', emissionStrength: 1.5 } : {}),
      ...(type === 'mixShader' ? { factor: 0.5 } : {}),
      ...(type === 'bump' ? { strength: 0.08, distance: 1 } : {}),
      ...(type === 'normalMap' ? { strength: 1 } : {}),
      ...(type === 'math' ? { operation: 'multiply' as MaterialMathOperation, valueA: 1, valueB: 1 } : {}),
    };
  };

  const importImageToBlock = (node: MaterialNode, file?: File) => {
    if (!file || !file.type.startsWith('image/')) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result !== 'string') return;
      const img = new Image();
      img.onload = () => {
        const canvas = document.createElement('canvas');
        canvas.width = img.naturalWidth || img.width;
        canvas.height = img.naturalHeight || img.height;
        const context = canvas.getContext('2d');
        if (!context) return;
        context.drawImage(img, 0, 0, canvas.width, canvas.height);
        const block = {
          id: 'image-' + Date.now() + '-' + Math.random().toString(36).slice(2, 7),
          name: file.name.replace(/\\.[^.]+$/, '') || 'Imported Image',
          dataUrl: canvas.toDataURL('image/png'),
          width: canvas.width,
          height: canvas.height,
        };
        setImageBlocks((current) => [...current, block]);
        setNode(node, {
          imageBlockId: block.id,
          imageName: block.name,
          imageDataUrl: block.dataUrl,
        });
      };
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
  };

  const createImageBlock = (node: MaterialNode) => {
    const canvas = document.createElement('canvas');
    canvas.width = 1024;
    canvas.height = 1024;
    const block = {
      id: 'image-' + Date.now() + '-' + Math.random().toString(36).slice(2, 7),
      name: 'Untitled',
      dataUrl: canvas.toDataURL('image/png'),
      width: canvas.width,
      height: canvas.height,
    };
    setImageBlocks((current) => [...current, block]);
    setNode(node, {
      imageBlockId: block.id,
      imageName: block.name,
      imageDataUrl: block.dataUrl,
    });
  };

  const attachCoordAndMapping = (imageNode: MaterialNode) => {
    if (!object) return;
    const idx = nodes.findIndex((n) => n.id === imageNode.id);
    if (idx < 0) return;
    const stamp = Date.now();
    const coordId = 'mat-textureCoordinate-' + stamp;
    const mapId = 'mat-mapping-' + stamp;
    const coordNode: MaterialNode = {
      id: coordId,
      type: 'textureCoordinate',
      name: 'Texture Coordinate',
    };
    const mappingNode: MaterialNode = {
      id: mapId,
      type: 'mapping',
      name: 'Mapping',
      mappingType: 'point',
      location: [0, 0, 0],
      rotation: [0, 0, 0],
      scale: [1, 1, 1],
    };
    const nextNodes = [...nodes];
    nextNodes.splice(idx, 0, coordNode, mappingNode);
    const cleanedLinks = links.filter(
      (link) => !(link.toNodeId === imageNode.id && link.toSocket === 'vector')
    );
    const nextLinks: MaterialLink[] = [
      ...cleanedLinks,
      {
        id: 'link-' + coordId + '-' + mapId,
        fromNodeId: coordId,
        fromSocket: 'uv',
        toNodeId: mapId,
        toSocket: 'vector',
      },
      {
        id: 'link-' + mapId + '-' + imageNode.id,
        fromNodeId: mapId,
        fromSocket: 'vector',
        toNodeId: imageNode.id,
        toSocket: 'vector',
      },
    ];
    update(nextNodes, nextLinks);
  };

  // Automatically migrate legacy inline uvMapping on Image Texture nodes into standalone Texture Coordinate nodes.
  React.useEffect(() => {
    if (!object || !object.materialNodes?.length) return;
    const result = migrateLegacyMaterialGraph(
      object.materialNodes,
      object.materialLinks ?? []
    );
    if (result.migrated) {
      onUpdate(object.id, {
        materialNodes: result.nodes,
        materialLinks: result.links,
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [object?.id]);

  React.useEffect(() => {
    nodes.forEach((node) => {
      if (node.type !== 'imageTexture') return;
      if (!node.imageBlockId && node.imageDataUrl) {
        const existing = imageBlocks.find((item) => item.dataUrl === node.imageDataUrl);
        const block = existing ?? {
          id: 'image-migrated-' + node.id,
          name: node.imageName || 'Image',
          dataUrl: node.imageDataUrl,
          width: 1024,
          height: 1024,
        };
        if (!existing) setImageBlocks((current) => [...current, block]);
        setNode(node, {
          imageBlockId: block.id,
          imageName: block.name,
          imageDataUrl: block.dataUrl,
        });
        return;
      }
      if (!node.imageBlockId) return;
      const block = imageBlocks.find((item) => item.id === node.imageBlockId);
      if (block && (node.imageDataUrl !== block.dataUrl || node.imageName !== block.name)) {
        setNode(node, { imageDataUrl: block.dataUrl, imageName: block.name });
      }
    });
  }, [imageBlocks, nodes]);

  const renderInputDefault = (
    node: MaterialNode,
    socket: SharedNodeSocket,
    hasLink: boolean
  ) => {
    if (hasLink) return null;
    if (socket.kind === 'vector') {
      return <span className="text-[9px] text-violet-300/70">Default: UV</span>;
    }
    if (socket.id === 'baseColor' || socket.id === 'color') {
      if (node.type === 'solidColor') return null;
      if (
        node.type === 'principled' ||
        node.type === 'diffuse' ||
        node.type === 'normalMap'
      ) {
        return <span className="text-[10px] text-slate-500">Default input</span>;
      }
    }
    if (
      socket.kind === 'value' &&
      [
        'metallic',
        'roughness',
        'specular',
        'emissionStrength',
        'strength',
        'distance',
        'value',
        'valueA',
        'valueB',
      ].includes(socket.id)
    ) {
      const field = socket.id as
        | 'metallic'
        | 'roughness'
        | 'specular'
        | 'emissionStrength'
        | 'strength'
        | 'distance'
        | 'value'
        | 'valueA'
        | 'valueB';
      const fallbackVal =
        socket.id === 'roughness'
          ? 0.5
          : socket.id === 'specular'
          ? 0.5
          : socket.id === 'emissionStrength'
          ? node.type === 'emission'
            ? 1.5
            : 1
          : socket.id === 'strength'
          ? 0.08
          : socket.id === 'distance'
          ? 1
          : socket.id === 'value'
          ? 0.5
          : socket.id === 'valueA'
          ? node.value ?? 1
          : socket.id === 'valueB'
          ? 1
          : 0;
      const value = (node[field] as number | undefined) ?? fallbackVal;
      const allowWide = socket.id === 'valueA' || socket.id === 'valueB' || socket.id === 'emissionStrength' || socket.id === 'distance';
      return (
        <input
          aria-label={socket.label}
          type="number"
          min={allowWide ? undefined : 0}
          max={socket.id === 'distance' || socket.id === 'emissionStrength' ? 10 : allowWide ? undefined : 1}
          step="0.01"
          value={value}
          onChange={(e) => setNode(node, { [field]: Number(e.target.value) })}
          className="w-[76px] bg-[#12161d] border border-white/10 rounded-md px-2 py-1 text-[11px] text-slate-200"
        />
      );
    }
    return null;
  };

  return (
    <>
      <NodeStackEditor<MaterialNode, MaterialLink>
        title="Material Node Workspace"
        subtitle="Node graph · Material shading"
        icon={<Layers3 className="w-5 h-5" />}
        iconContainerClassName="bg-amber-500/15 text-amber-300"
        objectSelectAriaLabel="Active object"
        closeAriaLabel="Close material workspace"
        objects={objects}
        activeObject={object}
        onSelectObject={onSelectObject}
        onClose={onClose}
        nodes={nodes}
        links={links}
        onCommitGraph={(nextNodes, nextLinks) => update(nextNodes, nextLinks)}
        createNode={createMaterialNode}
        isOutputNode={(node) => node.type === 'output'}
        singletonOutputType="output"
        stackIdPrefix="mat-stack-"
        linkGroupIdPrefix="mat-link-group-"
        cloneNodeId={(node) => `mat-${node.type}-copy-${Date.now()}`}
        makeLink={(fromNodeId, fromSocket, toNodeId, toSocket) => ({
          id: `link-${toNodeId}-${toSocket}`,
          fromNodeId,
          fromSocket,
          toNodeId,
          toSocket,
        })}
        categories={groups}
        getNodeBorderClass={(node) => nodeColor[node.type]}
        getInputs={(node) => inputs[node.type] ?? []}
        getOutputs={(node) => outputs[node.type] ?? []}
        getSocketDotClass={(kind) => socketDotClass[kind as SocketKind] ?? 'bg-slate-400'}
        getObjectAddonInfo={(obj) => {
          const ownerId = resolveObjectAddonId(obj);
          if (!ownerId) return null;
          return {
            addonId: ownerId,
            name: getAddonLabel(ownerId),
            disabled: !isAddonEnabled(addonsState, ownerId),
          };
        }}
        emptySelectionMessage="Pilih objek untuk mulai mengedit material."
        sidebarExtra={
          <>
            <section className="mt-2.5 rounded-lg border border-sky-400/25 bg-sky-500/10 p-2 space-y-1.5">
              <div className="text-[9px] uppercase tracking-wider text-sky-200 font-bold">
                Materialize Tools
              </div>
              <button
                type="button"
                disabled={!object}
                onClick={() => {
                  setPbrInitialBlockId(undefined);
                  setPbrModalOpen(true);
                }}
                className="w-full min-h-[38px] rounded-md bg-sky-500/25 hover:bg-sky-500/35 border border-sky-400/40 text-sky-100 text-[10px] font-bold flex items-center justify-center gap-1.5 disabled:opacity-40"
              >
                <Sparkles className="w-3.5 h-3.5" />
                PBR Maps Generator
              </button>
            </section>
            {terrainEnabled && (
              <section className="mt-2.5 rounded-lg border border-emerald-400/25 bg-emerald-500/10 p-2 space-y-1.5">
                <div className="text-[9px] uppercase tracking-wider text-emerald-200 font-bold flex items-center gap-1">
                  <Puzzle className="w-3 h-3 shrink-0" />
                  <span>Preset Cepat</span>
                </div>
                <button
                  type="button"
                  disabled={!object}
                  onClick={() => {
                    if (!object) return;
                    const g = createTerrainMaterialGraph();
                    onUpdate(object.id, {
                      materialNodes: g.materialNodes,
                      materialLinks: g.materialLinks,
                      textureDataUrl: undefined,
                    });
                  }}
                  className="w-full min-h-[36px] rounded-md bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-400/35 text-emerald-100 text-[10px] font-semibold flex items-center justify-center gap-1.5 disabled:opacity-40"
                >
                  <Puzzle className="w-3 h-3 shrink-0" />
                  <span>Terrain Tebing (Slope / Strata)</span>
                </button>
              </section>
            )}
          </>
        }
        renderInputDefault={renderInputDefault}
        renderNodeControls={(node, { getLink, patchNode: setNode }) => {
          const animPrefix = `mat:${object?.id ?? 'obj'}:${node.id}`;
          return (
            <>
              {node.type === 'value' && (
                <label className="flex items-center justify-between gap-2 text-[10px] text-slate-400">
                  Value
                  <input
                    aria-label="Value output"
                    type="number"
                    step="0.01"
                    value={node.value ?? 0.5}
                    onChange={(e) => setNode(node, { value: Number(e.target.value) })}
                    className="w-[76px] bg-[#111720] border border-white/10 rounded-md px-2 py-1 text-[11px] text-slate-200"
                  />
                </label>
              )}
              {node.type === 'solidColor' && (
                <div className="flex items-center justify-between gap-2 text-[10px] text-slate-400">
                  <span>Color</span>
                  <ColorPicker
                    ariaLabel="RGB color"
                    value={node.color ?? '#cbd5e1'}
                    onChange={(color) => setNode(node, { color })}
                    swatchClassName="h-7 w-auto"
                    showHex
                  />
                </div>
              )}
              {node.type === 'fresnel' && (
                <div className="space-y-1.5">
                  {!getLink('ior') && (
                    <AnimatableSlider
                      id={`${animPrefix}.ior`}
                      label="IOR"
                      value={node.ior ?? 1.45}
                      min={1}
                      max={3}
                      step={0.01}
                      onChangeLive={(v) => setNode(node, { ior: v })}
                      labelWidthClass="w-8"
                      valueWidthClass="w-10"
                    />
                  )}
                  <p className="text-[9px] text-cyan-200/75 leading-snug">
                    Menghasilkan nilai 0–1 di tepi sudut pandang kamera (rim light / kaca).
                  </p>
                </div>
              )}
              {node.type === 'vertexColor' && (
                <div className="space-y-1.5">
                  <select
                    aria-label="Vertex attribute"
                    value={node.attributeName ?? 'cavity'}
                    onChange={(e) =>
                      setNode(node, {
                        attributeName: e.target.value as VertexAttributeName,
                      })
                    }
                    className="w-full bg-[#111720] border border-white/10 rounded-md p-1.5 text-[10px] text-slate-200"
                  >
                    <option value="cavity">Cavity</option>
                    <option value="path">Path Mask</option>
                    <option value="river">River Mask</option>
                    <option value="height">Height (0–1)</option>
                    <option value="slope">Slope (0–1)</option>
                  </select>
                </div>
              )}
              {node.type === 'geometry' && (
                <p className="text-[9px] text-cyan-200/80 leading-snug">
                  Membaca <span className="font-semibold">Slope (°)</span>,{' '}
                  <span className="font-semibold">Height</span>,{' '}
                  <span className="font-semibold">Cavity</span>,{' '}
                  <span className="font-semibold">Path</span> &amp;{' '}
                  <span className="font-semibold">River Mask</span> langsung dari mesh tanpa
                  membuat gambar baru.
                </p>
              )}
              {node.type === 'mapRange' && (
                <div className="space-y-1.5">
                  <div className="grid grid-cols-2 gap-1">
                    {(['smooth', 'linear'] as const).map((interp) => (
                      <button
                        key={interp}
                        type="button"
                        onClick={() => setNode(node, { interpolation: interp })}
                        className={`min-h-[26px] rounded border text-[9px] font-semibold capitalize ${
                          (node.interpolation ?? 'smooth') === interp
                            ? 'bg-teal-500 text-slate-950 border-teal-400'
                            : 'bg-[#111720] border-white/10 text-slate-300'
                        }`}
                      >
                        {interp}
                      </button>
                    ))}
                  </div>
                  <AnimatableSlider
                    id={`${animPrefix}.fromMin`}
                    label="From"
                    value={node.fromMin ?? 0}
                    min={-10}
                    max={90}
                    step={0.5}
                    onChangeLive={(v) => setNode(node, { fromMin: v })}
                    labelWidthClass="w-10"
                    valueWidthClass="w-10"
                  />
                  <AnimatableSlider
                    id={`${animPrefix}.fromMax`}
                    label="To"
                    value={node.fromMax ?? 1}
                    min={-10}
                    max={90}
                    step={0.5}
                    onChangeLive={(v) => setNode(node, { fromMax: v })}
                    labelWidthClass="w-10"
                    valueWidthClass="w-10"
                  />
                  <AnimatableSlider
                    id={`${animPrefix}.toMin`}
                    label="Out 0"
                    value={node.toMin ?? 0}
                    min={0}
                    max={2}
                    step={0.02}
                    onChangeLive={(v) => setNode(node, { toMin: v })}
                    labelWidthClass="w-10"
                    valueWidthClass="w-10"
                  />
                  <AnimatableSlider
                    id={`${animPrefix}.toMax`}
                    label="Out 1"
                    value={node.toMax ?? 1}
                    min={0}
                    max={2}
                    step={0.02}
                    onChangeLive={(v) => setNode(node, { toMax: v })}
                    labelWidthClass="w-10"
                    valueWidthClass="w-10"
                  />
                </div>
              )}
              {node.type === 'noiseTexture' && (
                <div className="space-y-1.5">
                  <AnimatableSlider
                    id={`${animPrefix}.scale`}
                    label="Scale"
                    value={node.scaleValue ?? 4}
                    min={0.2}
                    max={25}
                    step={0.1}
                    onChangeLive={(v) => setNode(node, { scaleValue: v })}
                    labelWidthClass="w-11"
                    valueWidthClass="w-10"
                  />
                  <AnimatableSlider
                    id={`${animPrefix}.detail`}
                    label="Detail"
                    value={node.detail ?? 3}
                    min={1}
                    max={4}
                    step={1}
                    onChangeLive={(v) => setNode(node, { detail: Math.round(v) })}
                    formatValue={(v) => String(Math.round(v))}
                    labelWidthClass="w-11"
                    valueWidthClass="w-10"
                  />
                </div>
              )}
              {node.type === 'waveTexture' && (
                <div className="space-y-1.5">
                  <div className="grid grid-cols-4 gap-1">
                    {(['y', 'x', 'z', 'diagonal'] as WaveDirection[]).map((dir) => (
                      <button
                        key={dir}
                        type="button"
                        onClick={() => setNode(node, { waveDirection: dir })}
                        className={`min-h-[26px] rounded border text-[9px] font-semibold uppercase ${
                          (node.waveDirection ?? 'y') === dir
                            ? 'bg-orange-500 text-slate-950 border-orange-400'
                            : 'bg-[#111720] border-white/10 text-slate-300'
                        }`}
                      >
                        {dir === 'diagonal' ? 'Diag' : dir}
                      </button>
                    ))}
                  </div>
                  <AnimatableSlider
                    id={`${animPrefix}.scale`}
                    label="Scale"
                    value={node.scaleValue ?? 10}
                    min={1}
                    max={40}
                    step={0.5}
                    onChangeLive={(v) => setNode(node, { scaleValue: v })}
                    labelWidthClass="w-12"
                    valueWidthClass="w-10"
                  />
                  <AnimatableSlider
                    id={`${animPrefix}.dist`}
                    label="Distort"
                    value={node.distortion ?? 2.4}
                    min={0}
                    max={10}
                    step={0.1}
                    onChangeLive={(v) => setNode(node, { distortion: v })}
                    labelWidthClass="w-12"
                    valueWidthClass="w-10"
                  />
                </div>
              )}
              {node.type === 'voronoiTexture' && (
                <div className="space-y-1.5">
                  <AnimatableSlider
                    id={`${animPrefix}.scale`}
                    label="Scale"
                    value={node.scaleValue ?? 5}
                    min={0.5}
                    max={30}
                    step={0.2}
                    onChangeLive={(v) => setNode(node, { scaleValue: v })}
                    labelWidthClass="w-12"
                    valueWidthClass="w-10"
                  />
                  <AnimatableSlider
                    id={`${animPrefix}.randomness`}
                    label="Random"
                    value={node.randomness ?? 1}
                    min={0}
                    max={1}
                    step={0.02}
                    onChangeLive={(v) => setNode(node, { randomness: v })}
                    labelWidthClass="w-12"
                    valueWidthClass="w-10"
                  />
                </div>
              )}
              {node.type === 'checkerTexture' && (
                <div className="space-y-1.5">
                  <AnimatableSlider
                    id={`${animPrefix}.scale`}
                    label="Scale"
                    value={node.scaleValue ?? 6}
                    min={1}
                    max={32}
                    step={0.5}
                    onChangeLive={(v) => setNode(node, { scaleValue: v })}
                    labelWidthClass="w-11"
                    valueWidthClass="w-10"
                  />
                  {!getLink('colorA') && (
                    <AnimatableColor
                      id={`${animPrefix}.colA`}
                      label="C1"
                      value={node.colorA ?? '#e2e8f0'}
                      onChange={(c) => setNode(node, { colorA: c })}
                      labelWidthClass="w-6"
                    />
                  )}
                  {!getLink('colorB') && (
                    <AnimatableColor
                      id={`${animPrefix}.colB`}
                      label="C2"
                      value={node.colorB ?? '#334155'}
                      onChange={(c) => setNode(node, { colorB: c })}
                      labelWidthClass="w-6"
                    />
                  )}
                </div>
              )}
              {node.type === 'gradientTexture' && (
                <div className="grid grid-cols-2 gap-1">
                  {(['linear', 'quadratic', 'spherical', 'radial'] as GradientType[]).map(
                    (gType) => (
                      <button
                        key={gType}
                        type="button"
                        onClick={() => setNode(node, { gradientType: gType })}
                        className={`min-h-[26px] rounded border text-[9px] font-semibold capitalize ${
                          (node.gradientType ?? 'linear') === gType
                            ? 'bg-orange-500 text-slate-950 border-orange-400'
                            : 'bg-[#111720] border-white/10 text-slate-300'
                        }`}
                      >
                        {gType}
                      </button>
                    )
                  )}
                </div>
              )}
              {node.type === 'colorRamp' && (() => {
                const stops: ColorRampStop[] = node.rampStops?.length
                  ? node.rampStops
                  : [
                      { pos: 0, color: '#2d3748' },
                      { pos: 1, color: '#e2e8f0' },
                    ];
                const updateStop = (idx: number, patch: Partial<ColorRampStop>) => {
                  const next = stops.map((s, i) => (i === idx ? { ...s, ...patch } : s));
                  setNode(node, { rampStops: next });
                };
                const gradient = stops
                  .slice()
                  .sort((a, b) => a.pos - b.pos)
                  .map((s) => `${s.color} ${Math.round(s.pos * 100)}%`)
                  .join(', ');
                return (
                  <div className="space-y-1.5">
                    <div
                      className="h-4 w-full rounded border border-white/15"
                      style={{ background: `linear-gradient(90deg, ${gradient})` }}
                    />
                    {stops.map((stop, idx) => (
                      <div key={idx} className="flex items-center gap-1">
                        <ColorPicker
                          value={stop.color}
                          onChange={(color) => updateStop(idx, { color })}
                          ariaLabel={`Stop warna ${idx + 1}`}
                          swatchClassName="w-7 h-6 shrink-0"
                        />
                        <input
                          type="range"
                          min={0}
                          max={1}
                          step={0.01}
                          value={stop.pos}
                          onChange={(e) =>
                            updateStop(idx, { pos: parseFloat(e.target.value) })
                          }
                          className="touch-slider flex-1 min-w-0"
                        />
                        <span className="w-7 text-[9px] font-mono-num text-right text-slate-300">
                          {stop.pos.toFixed(2)}
                        </span>
                        {stops.length > 2 && (
                          <button
                            type="button"
                            onClick={() =>
                              setNode(node, {
                                rampStops: stops.filter((_, i) => i !== idx),
                              })
                            }
                            className="w-5 h-5 rounded text-slate-400 hover:text-red-300 flex items-center justify-center"
                            aria-label="Hapus stop"
                          >
                            <X className="w-3 h-3" />
                          </button>
                        )}
                      </div>
                    ))}
                    {stops.length < 5 && (
                      <button
                        type="button"
                        onClick={() =>
                          setNode(node, {
                            rampStops: [...stops, { pos: 0.5, color: '#a3b18a' }],
                          })
                        }
                        className="w-full min-h-[26px] rounded bg-[#111720] hover:bg-white/10 border border-white/10 text-[9px] font-semibold text-slate-300"
                      >
                        + Stop Warna
                      </button>
                    )}
                  </div>
                );
              })()}
              {node.type === 'mixColor' && (
                <div className="space-y-1.5">
                  <div className="grid grid-cols-3 gap-1">
                    {(['mix', 'multiply', 'add', 'overlay', 'subtract', 'screen'] as MixBlendMode[]).map(
                      (mode) => (
                        <button
                          key={mode}
                          type="button"
                          onClick={() => setNode(node, { blendMode: mode })}
                          className={`min-h-[25px] rounded border text-[9px] font-semibold capitalize ${
                            (node.blendMode ?? 'mix') === mode
                              ? 'bg-amber-500 text-slate-950 border-amber-400'
                              : 'bg-[#111720] border-white/10 text-slate-300'
                          }`}
                        >
                          {mode === 'multiply'
                            ? 'Mul'
                            : mode === 'overlay'
                            ? 'Ovr'
                            : mode === 'subtract'
                            ? 'Sub'
                            : mode}
                        </button>
                      )
                    )}
                  </div>
                  {!getLink('fac') && (
                    <AnimatableSlider
                      id={`${animPrefix}.fac`}
                      label="Fac"
                      value={node.factor ?? 0.5}
                      min={0}
                      max={1}
                      step={0.01}
                      onChangeLive={(v) => setNode(node, { factor: v })}
                      labelWidthClass="w-8"
                      valueWidthClass="w-9"
                    />
                  )}
                  {!getLink('colorA') && (
                    <AnimatableColor
                      id={`${animPrefix}.colA`}
                      label="A"
                      value={node.colorA ?? '#72ad44'}
                      onChange={(c) => setNode(node, { colorA: c })}
                      labelWidthClass="w-5"
                    />
                  )}
                  {!getLink('colorB') && (
                    <AnimatableColor
                      id={`${animPrefix}.colB`}
                      label="B"
                      value={node.colorB ?? '#c4a47b'}
                      onChange={(c) => setNode(node, { colorB: c })}
                      labelWidthClass="w-5"
                    />
                  )}
                </div>
              )}
              {node.type === 'hueSaturation' && (
                <div className="space-y-1.5">
                  {!getLink('hue') && (
                    <AnimatableSlider
                      id={`${animPrefix}.hue`}
                      label="Hue"
                      value={node.hue ?? 0.5}
                      min={0}
                      max={1}
                      step={0.01}
                      onChangeLive={(v) => setNode(node, { hue: v })}
                      labelWidthClass="w-10"
                      valueWidthClass="w-9"
                    />
                  )}
                  {!getLink('saturation') && (
                    <AnimatableSlider
                      id={`${animPrefix}.sat`}
                      label="Sat"
                      value={node.saturation ?? 1}
                      min={0}
                      max={2}
                      step={0.02}
                      onChangeLive={(v) => setNode(node, { saturation: v })}
                      labelWidthClass="w-10"
                      valueWidthClass="w-9"
                    />
                  )}
                  {!getLink('value') && (
                    <AnimatableSlider
                      id={`${animPrefix}.val`}
                      label="Val"
                      value={node.valueAdjust ?? 1}
                      min={0}
                      max={2}
                      step={0.02}
                      onChangeLive={(v) => setNode(node, { valueAdjust: v })}
                      labelWidthClass="w-10"
                      valueWidthClass="w-9"
                    />
                  )}
                  {!getLink('fac') && (
                    <AnimatableSlider
                      id={`${animPrefix}.fac`}
                      label="Fac"
                      value={node.factor ?? 1}
                      min={0}
                      max={1}
                      step={0.01}
                      onChangeLive={(v) => setNode(node, { factor: v })}
                      labelWidthClass="w-10"
                      valueWidthClass="w-9"
                    />
                  )}
                  {!getLink('color') && (
                    <AnimatableColor
                      id={`${animPrefix}.color`}
                      label="Col"
                      value={node.color ?? '#cbd5e1'}
                      onChange={(c) => setNode(node, { color: c })}
                      labelWidthClass="w-7"
                    />
                  )}
                </div>
              )}
              {node.type === 'brightContrast' && (
                <div className="space-y-1.5">
                  {!getLink('bright') && (
                    <AnimatableSlider
                      id={`${animPrefix}.bright`}
                      label="Bright"
                      value={node.brightness ?? 0}
                      min={-1}
                      max={1}
                      step={0.02}
                      onChangeLive={(v) => setNode(node, { brightness: v })}
                      labelWidthClass="w-12"
                      valueWidthClass="w-9"
                    />
                  )}
                  {!getLink('contrast') && (
                    <AnimatableSlider
                      id={`${animPrefix}.contrast`}
                      label="Cntr"
                      value={node.contrast ?? 0}
                      min={-1}
                      max={1}
                      step={0.02}
                      onChangeLive={(v) => setNode(node, { contrast: v })}
                      labelWidthClass="w-12"
                      valueWidthClass="w-9"
                    />
                  )}
                  {!getLink('color') && (
                    <AnimatableColor
                      id={`${animPrefix}.color`}
                      label="Col"
                      value={node.color ?? '#cbd5e1'}
                      onChange={(c) => setNode(node, { color: c })}
                      labelWidthClass="w-7"
                    />
                  )}
                </div>
              )}
              {node.type === 'invertColor' && (
                <div className="space-y-1.5">
                  {!getLink('fac') && (
                    <AnimatableSlider
                      id={`${animPrefix}.fac`}
                      label="Fac"
                      value={node.invertFactor ?? 1}
                      min={0}
                      max={1}
                      step={0.01}
                      onChangeLive={(v) => setNode(node, { invertFactor: v })}
                      labelWidthClass="w-8"
                      valueWidthClass="w-9"
                    />
                  )}
                  {!getLink('color') && (
                    <AnimatableColor
                      id={`${animPrefix}.color`}
                      label="Col"
                      value={node.color ?? '#cbd5e1'}
                      onChange={(c) => setNode(node, { color: c })}
                      labelWidthClass="w-7"
                    />
                  )}
                </div>
              )}
              {node.type === 'clamp' && (
                <div className="space-y-1.5">
                  <div className="grid grid-cols-2 gap-1">
                    {(['minmax', 'range'] as ClampMode[]).map((mode) => (
                      <button
                        key={mode}
                        type="button"
                        onClick={() => setNode(node, { clampType: mode })}
                        className={`min-h-[26px] rounded border text-[9px] font-semibold uppercase ${
                          (node.clampType ?? 'minmax') === mode
                            ? 'bg-teal-500 text-slate-950 border-teal-400'
                            : 'bg-[#111720] border-white/10 text-slate-300'
                        }`}
                      >
                        {mode === 'minmax' ? 'Min Max' : 'Range'}
                      </button>
                    ))}
                  </div>
                  <AnimatableSlider
                    id={`${animPrefix}.min`}
                    label="Min"
                    value={node.clampMin ?? 0}
                    min={-5}
                    max={5}
                    step={0.05}
                    onChangeLive={(v) => setNode(node, { clampMin: v })}
                    labelWidthClass="w-8"
                    valueWidthClass="w-10"
                  />
                  <AnimatableSlider
                    id={`${animPrefix}.max`}
                    label="Max"
                    value={node.clampMax ?? 1}
                    min={-5}
                    max={5}
                    step={0.05}
                    onChangeLive={(v) => setNode(node, { clampMax: v })}
                    labelWidthClass="w-8"
                    valueWidthClass="w-10"
                  />
                </div>
              )}
              {node.type === 'separateColor' && !getLink('color') && (
                <AnimatableColor
                  id={`${animPrefix}.color`}
                  label="Col"
                  value={node.color ?? '#cbd5e1'}
                  onChange={(c) => setNode(node, { color: c })}
                  labelWidthClass="w-7"
                />
              )}
              {node.type === 'combineColor' && (
                <div className="space-y-1.5">
                  {!getLink('r') && (
                    <AnimatableSlider
                      id={`${animPrefix}.r`}
                      label="R"
                      value={node.rgbR ?? 0.5}
                      min={0}
                      max={1}
                      step={0.01}
                      onChangeLive={(v) => setNode(node, { rgbR: v })}
                      labelWidthClass="w-5"
                      valueWidthClass="w-9"
                    />
                  )}
                  {!getLink('g') && (
                    <AnimatableSlider
                      id={`${animPrefix}.g`}
                      label="G"
                      value={node.rgbG ?? 0.5}
                      min={0}
                      max={1}
                      step={0.01}
                      onChangeLive={(v) => setNode(node, { rgbG: v })}
                      labelWidthClass="w-5"
                      valueWidthClass="w-9"
                    />
                  )}
                  {!getLink('b') && (
                    <AnimatableSlider
                      id={`${animPrefix}.b`}
                      label="B"
                      value={node.rgbB ?? 0.5}
                      min={0}
                      max={1}
                      step={0.01}
                      onChangeLive={(v) => setNode(node, { rgbB: v })}
                      labelWidthClass="w-5"
                      valueWidthClass="w-9"
                    />
                  )}
                </div>
              )}
              {node.type === 'vectorMath' && (() => {
                const vb = node.vectorB ?? [1, 1, 1];
                const op = node.vectorOp ?? 'add';
                return (
                  <div className="space-y-1.5">
                    <select
                      aria-label="Vector math operation"
                      value={op}
                      onChange={(e) =>
                        setNode(node, { vectorOp: e.target.value as VectorMathOperation })
                      }
                      className="w-full bg-[#111720] border border-white/10 rounded-md p-1.5 text-[10px] text-slate-200"
                    >
                      <option value="add">Add</option>
                      <option value="subtract">Subtract</option>
                      <option value="multiply">Multiply</option>
                      <option value="scale">Scale</option>
                      <option value="normalize">Normalize</option>
                      <option value="dot">Dot Product</option>
                      <option value="length">Length</option>
                    </select>
                    {op === 'scale' && !getLink('scale') && (
                      <AnimatableSlider
                        id={`${animPrefix}.scale`}
                        label="Scale"
                        value={node.value ?? 1}
                        min={-5}
                        max={5}
                        step={0.05}
                        onChangeLive={(v) => setNode(node, { value: v })}
                        labelWidthClass="w-10"
                        valueWidthClass="w-10"
                      />
                    )}
                    {!getLink('vectorB') &&
                      (op === 'add' || op === 'subtract' || op === 'multiply' || op === 'dot') && (
                        <div className="space-y-1">
                          <AnimatableSlider
                            id={`${animPrefix}.bx`}
                            label="BX"
                            value={vb[0]}
                            min={-4}
                            max={4}
                            step={0.05}
                            onChangeLive={(v) => setNode(node, { vectorB: [v, vb[1], vb[2]] })}
                            labelWidthClass="w-6"
                            valueWidthClass="w-10"
                          />
                          <AnimatableSlider
                            id={`${animPrefix}.by`}
                            label="BY"
                            value={vb[1]}
                            min={-4}
                            max={4}
                            step={0.05}
                            onChangeLive={(v) => setNode(node, { vectorB: [vb[0], v, vb[2]] })}
                            labelWidthClass="w-6"
                            valueWidthClass="w-10"
                          />
                          <AnimatableSlider
                            id={`${animPrefix}.bz`}
                            label="BZ"
                            value={vb[2]}
                            min={-4}
                            max={4}
                            step={0.05}
                            onChangeLive={(v) => setNode(node, { vectorB: [vb[0], vb[1], v] })}
                            labelWidthClass="w-6"
                            valueWidthClass="w-10"
                          />
                        </div>
                      )}
                  </div>
                );
              })()}
              {node.type === 'emission' && (
                <div className="space-y-1.5">
                  {!getLink('color') && (
                    <AnimatableColor
                      id={`${animPrefix}.emColor`}
                      label="Col"
                      value={node.emissionColor ?? '#38bdf8'}
                      onChange={(c) => setNode(node, { emissionColor: c })}
                      labelWidthClass="w-7"
                    />
                  )}
                  {!getLink('strength') && (
                    <AnimatableSlider
                      id={`${animPrefix}.emStr`}
                      label="Str"
                      value={node.emissionStrength ?? 1.5}
                      min={0}
                      max={8}
                      step={0.05}
                      onChangeLive={(v) => setNode(node, { emissionStrength: v })}
                      labelWidthClass="w-7"
                      valueWidthClass="w-10"
                    />
                  )}
                </div>
              )}
              {node.type === 'mixShader' && !getLink('fac') && (
                <AnimatableSlider
                  id={`${animPrefix}.fac`}
                  label="Fac"
                  value={node.factor ?? 0.5}
                  min={0}
                  max={1}
                  step={0.01}
                  onChangeLive={(v) => setNode(node, { factor: v })}
                  labelWidthClass="w-7"
                  valueWidthClass="w-10"
                />
              )}
              {node.type === 'textureCoordinate' && (
                <div className="space-y-2">
                  <p className="text-[9px] text-slate-400 leading-snug">
                    Hubungkan output{' '}
                    <span className="text-violet-300 font-semibold">
                      UV / Generated / Object / Normal / Spherical
                    </span>{' '}
                    ke input <span className="text-violet-300 font-semibold">Vector</span>{' '}
                    pada Mapping atau Image Texture.
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      if (object) {
                        window.dispatchEvent(
                          new CustomEvent('forma3d-request-uv-unwrap', {
                            detail: { objectId: object.id },
                          })
                        );
                      }
                    }}
                    className="w-full min-h-[34px] rounded-md bg-violet-500/15 hover:bg-violet-500/25 border border-violet-400/30 text-violet-200 text-[10px] font-semibold"
                  >
                    Generate UV Wrap
                  </button>
                </div>
              )}
              {node.type === 'mapping' && (() => {
                const loc = node.location ?? [0, 0, 0];
                const rot = node.rotation ?? [0, 0, 0];
                const scl = node.scale ?? [1, 1, 1];
                const mode = node.mappingType ?? 'point';
                return (
                  <div className="space-y-2">
                    <div className="grid grid-cols-3 gap-1">
                      {(['point', 'texture', 'vector'] as MappingVectorType[]).map((m) => (
                        <button
                          key={m}
                          type="button"
                          onClick={() => setNode(node, { mappingType: m })}
                          className={`min-h-[28px] rounded-md border text-[9px] font-semibold capitalize ${
                            mode === m
                              ? 'bg-violet-500 text-slate-950 border-violet-400'
                              : 'bg-[#111720] border-white/10 text-slate-300'
                          }`}
                        >
                          {m}
                        </button>
                      ))}
                    </div>
                    <div className="space-y-1.5">
                      <div className="text-[9px] uppercase tracking-wider text-slate-500">
                        Location
                      </div>
                      <AnimatableSlider
                        id={`${animPrefix}.locX`}
                        label="X"
                        value={loc[0]}
                        min={-2}
                        max={2}
                        step={0.01}
                        onChangeLive={(v) => setNode(node, { location: [v, loc[1], loc[2]] })}
                        labelWidthClass="w-4"
                        valueWidthClass="w-10"
                      />
                      <AnimatableSlider
                        id={`${animPrefix}.locY`}
                        label="Y"
                        value={loc[1]}
                        min={-2}
                        max={2}
                        step={0.01}
                        onChangeLive={(v) => setNode(node, { location: [loc[0], v, loc[2]] })}
                        labelWidthClass="w-4"
                        valueWidthClass="w-10"
                      />
                    </div>
                    <div className="space-y-1.5">
                      <div className="text-[9px] uppercase tracking-wider text-slate-500">
                        Rotation (°)
                      </div>
                      <AnimatableSlider
                        id={`${animPrefix}.rotZ`}
                        label="Z"
                        value={rot[2]}
                        min={-180}
                        max={180}
                        step={1}
                        onChangeLive={(v) => setNode(node, { rotation: [rot[0], rot[1], v] })}
                        formatValue={(v) => `${Math.round(v)}°`}
                        labelWidthClass="w-4"
                        valueWidthClass="w-10"
                      />
                    </div>
                    <div className="space-y-1.5">
                      <div className="text-[9px] uppercase tracking-wider text-slate-500">
                        Scale
                      </div>
                      <AnimatableSlider
                        id={`${animPrefix}.scaleX`}
                        label="X"
                        value={scl[0]}
                        min={0.1}
                        max={8}
                        step={0.05}
                        onChangeLive={(v) => setNode(node, { scale: [v, scl[1], scl[2]] })}
                        labelWidthClass="w-4"
                        valueWidthClass="w-10"
                      />
                      <AnimatableSlider
                        id={`${animPrefix}.scaleY`}
                        label="Y"
                        value={scl[1]}
                        min={0.1}
                        max={8}
                        step={0.05}
                        onChangeLive={(v) => setNode(node, { scale: [scl[0], v, scl[2]] })}
                        labelWidthClass="w-4"
                        valueWidthClass="w-10"
                      />
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        setNode(node, {
                          mappingType: 'point',
                          location: [0, 0, 0],
                          rotation: [0, 0, 0],
                          scale: [1, 1, 1],
                        })
                      }
                      className="w-full min-h-[28px] rounded-md bg-[#111720] hover:bg-white/10 border border-white/10 text-[9px] font-semibold text-slate-300"
                    >
                      Reset Transform
                    </button>
                  </div>
                );
              })()}
              {node.type === 'imageTexture' && (
                <div className="space-y-2">
                  <div className="flex items-center gap-2">
                    {node.imageDataUrl ? (
                      <img
                        src={node.imageDataUrl}
                        alt={node.imageName ?? node.name}
                        className="w-12 h-12 object-contain rounded-md bg-black/30 border border-white/10"
                      />
                    ) : (
                      <div className="w-12 h-12 rounded-md bg-[#111720] border border-white/10 flex items-center justify-center">
                        <ImagePlus className="w-6 h-6 text-sky-300" />
                      </div>
                    )}
                    <div className="min-w-0 flex-1">
                      <div className="text-[10px] font-semibold text-slate-200 truncate">
                        {node.imageName ?? 'No image selected'}
                      </div>
                      <div className="text-[9px] text-slate-500">
                        {node.imageDataUrl ? 'Image Data Block' : 'Select or create an image'}
                      </div>
                    </div>
                  </div>
                  <select
                    aria-label="Image data block"
                    value={
                      node.imageBlockId ??
                      imageBlocks.find((item) => item.dataUrl === node.imageDataUrl)?.id ??
                      ''
                    }
                    onChange={(e) => {
                      const block = imageBlocks.find((item) => item.id === e.target.value);
                      setNode(
                        node,
                        block
                          ? {
                              imageBlockId: block.id,
                              imageName: block.name,
                              imageDataUrl: block.dataUrl,
                            }
                          : {
                              imageBlockId: undefined,
                              imageName: undefined,
                              imageDataUrl: undefined,
                            }
                      );
                    }}
                    className="w-full min-h-[36px] bg-[#111720] border border-white/10 rounded-md px-2 text-[10px] text-slate-200"
                  >
                    <option value="">Select Image Data Block</option>
                    {imageBlocks.map((block) => (
                      <option key={block.id} value={block.id}>
                        {block.name} · {block.width}×{block.height}
                      </option>
                    ))}
                  </select>
                  <div className="grid grid-cols-2 gap-1.5">
                    <label className="min-h-[36px] rounded-md bg-sky-500/10 border border-sky-400/20 text-sky-200 text-[10px] font-semibold flex items-center justify-center gap-1.5 cursor-pointer">
                      <Upload className="w-3.5 h-3.5" /> Import
                      <input
                        type="file"
                        accept="image/*"
                        className="hidden"
                        onChange={(e) => {
                          const file = e.target.files?.[0];
                          if (file) importImageToBlock(node, file);
                          e.currentTarget.value = '';
                        }}
                      />
                    </label>
                    <button
                      type="button"
                      onClick={() => createImageBlock(node)}
                      className="min-h-[36px] rounded-md bg-emerald-500/10 border border-emerald-400/20 text-emerald-200 text-[10px] font-semibold flex items-center justify-center gap-1.5"
                    >
                      <Plus className="w-3.5 h-3.5" /> New
                    </button>
                  </div>
                  {imageBlocks.length === 0 && (
                    <div className="text-[9px] text-slate-500">
                      No image data blocks yet.
                    </div>
                  )}
                  {node.imageDataUrl && (
                    <button
                      type="button"
                      onClick={() => {
                        const bid =
                          node.imageBlockId ??
                          imageBlocks.find((item) => item.dataUrl === node.imageDataUrl)
                            ?.id;
                        setPbrInitialBlockId(bid);
                        setPbrModalOpen(true);
                      }}
                      className="w-full min-h-[32px] rounded-md bg-sky-500/15 hover:bg-sky-500/25 border border-sky-400/35 text-sky-200 text-[9px] font-semibold flex items-center justify-center gap-1"
                    >
                      <Sparkles className="w-3 h-3" />
                      Generate PBR Maps dari Gambar Ini
                    </button>
                  )}
                  {!getLink('vector') && (
                    <button
                      type="button"
                      onClick={() => attachCoordAndMapping(node)}
                      className="w-full min-h-[32px] rounded-md bg-violet-500/15 hover:bg-violet-500/25 border border-violet-400/30 text-violet-200 text-[9px] font-semibold"
                    >
                      + Pasang Texture Coord &amp; Mapping
                    </button>
                  )}
                </div>
              )}
              {node.type === 'principled' && (getLink('ao') || getLink('height')) && (
                <div className="space-y-1.5 pt-1 border-t border-white/5">
                  {getLink('ao') && (
                    <AnimatableSlider
                      id={`${animPrefix}.aoIntensity`}
                      label="AO"
                      value={node.aoIntensity ?? 1}
                      min={0}
                      max={2}
                      step={0.05}
                      onChangeLive={(v) => setNode(node, { aoIntensity: v })}
                      labelWidthClass="w-10"
                      valueWidthClass="w-9"
                    />
                  )}
                  {getLink('height') && (
                    <AnimatableSlider
                      id={`${animPrefix}.displacementScale`}
                      label="Disp"
                      value={node.displacementScale ?? 0.04}
                      min={0}
                      max={0.4}
                      step={0.005}
                      onChangeLive={(v) => setNode(node, { displacementScale: v })}
                      labelWidthClass="w-10"
                      valueWidthClass="w-9"
                    />
                  )}
                </div>
              )}
              {node.type === 'math' && (
                <select
                  aria-label="Math operation"
                  value={node.operation ?? 'multiply'}
                  onChange={(e) =>
                    setNode(node, {
                      operation: e.target.value as MaterialMathOperation,
                    })
                  }
                  className="w-full bg-[#111720] border border-white/10 rounded-md p-1.5 text-[10px] text-slate-200"
                >
                  <option value="add">Add</option>
                  <option value="subtract">Subtract</option>
                  <option value="multiply">Multiply</option>
                  <option value="divide">Divide</option>
                  <option value="power">Power</option>
                  <option value="min">Minimum</option>
                  <option value="max">Maximum</option>
                  <option value="modulo">Modulo</option>
                  <option value="abs">Absolute</option>
                  <option value="sin">Sine</option>
                  <option value="cos">Cosine</option>
                </select>
              )}
            </>
          );
        }}
        renderOutputsExtra={(node) =>
          node.type === 'imageTexture' ? (
            <span className="block text-[9px] text-slate-500">Color + Alpha</span>
          ) : null
        }
      />
      <PbrMapGeneratorModal
        open={pbrModalOpen}
        initialBlockId={pbrInitialBlockId}
        imageBlocks={imageBlocks}
        onSaveImageBlocks={setImageBlocks}
        currentNodes={nodes}
        currentLinks={links}
        onApplyGraph={(nextNodes, nextLinks) => {
          if (object) {
            onUpdate(object.id, { materialNodes: nextNodes, materialLinks: nextLinks });
          }
        }}
        onClose={() => setPbrModalOpen(false)}
      />
    </>
  );
};
