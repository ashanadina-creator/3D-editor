import { MaterialLink, MaterialNode, SceneObject } from './types';

export interface MaterialEvaluation {
  color: string;
  map?: string;
  roughness: number;
  metallic: number;
  specular: number;
  alpha?: string;
  bump?: string;
  bumpStrength: number;
  normalMap?: string;
  normalStrength: number;
  uvMapping: 'uv' | 'planar' | 'cubic' | 'spherical';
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
  const resolveTexture = (node?: MaterialNode) => node?.type === 'imageTexture' ? node.imageDataUrl : undefined;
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
  if (!shader) {
    return { color: object.color, map: object.textureDataUrl, roughness: object.roughness, metallic: object.metalness, specular: 0.5, alpha: object.alphaMaskDataUrl, bump: object.bumpMapDataUrl, bumpStrength: object.bumpScale ?? 0.08, normalMap: undefined, normalStrength: 1, uvMapping: 'uv' };
  }
  const base = resolveColor(input(shader, shader.type === 'principled' ? 'baseColor' : 'color'));
  const normalSource = input(shader, 'normal');
  const bumpNode = normalSource?.type === 'bump' ? normalSource : undefined;
  const alphaNode = nodes.find((node) => node.type === 'imageTexture' && links.some((link) => link.fromNodeId === node.id && link.toNodeId === shader.id && link.toSocket === 'alpha'));
  const bumpSource = bumpNode ? input(bumpNode, 'height') : undefined;
  const normalMapNode = normalSource?.type === 'normalMap' ? normalSource : undefined;
  const normalMapSource = normalMapNode ? input(normalMapNode, 'color') : undefined;
  const alphaSource = alphaNode ?? input(shader, 'alpha');
  const bumpStrengthSource = bumpNode ? input(bumpNode, 'strength') : undefined;
  const strength = resolveNumber(bumpStrengthSource, bumpNode?.strength ?? object.bumpScale ?? 0.08);
  return {
    color: base.color ?? object.color,
    map: base.map ?? (shader.type === 'diffuse' ? object.textureDataUrl : undefined),
    roughness: resolveNumber(input(shader, 'roughness'), shader.roughness ?? object.roughness),
    metallic: shader.type === 'principled' ? resolveNumber(input(shader, 'metallic'), shader.metallic ?? object.metalness) : 0,
    specular: resolveNumber(input(shader, 'specular'), shader.specular ?? 0.5),
    alpha: resolveTexture(alphaSource) ?? object.alphaMaskDataUrl,
    bump: resolveTexture(bumpSource) ?? (bumpNode ? undefined : object.bumpMapDataUrl),
    bumpStrength: strength * (bumpNode?.distance ?? 1),
    normalMap: resolveTexture(normalMapSource),
    normalStrength: normalMapNode?.strength ?? 1,
    uvMapping: (base.map ? input(shader, shader.type === 'principled' ? 'baseColor' : 'color')?.uvMapping : undefined) ?? 'uv',
  };
}
