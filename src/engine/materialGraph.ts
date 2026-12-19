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
  const shader = nodes.find((node) => node.type === 'principled' || node.type === 'diffuse');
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
  const shader = nodes.find((node) => node.type === 'principled' || node.type === 'diffuse');
  const resolveColor = (node?: MaterialNode): { color?: string; map?: string } => {
    if (!node) return { color: object.color };
    if (node.type === 'solidColor') return { color: node.color ?? object.color };
    if (node.type === 'imageTexture') return { map: node.imageDataUrl };
    return { color: object.color };
  };
  const resolveTexture = (node?: MaterialNode) => node?.type === 'imageTexture' ? node.imageDataUrl : undefined;
  if (!shader) {
    return { color: object.color, map: object.textureDataUrl, roughness: object.roughness, metallic: object.metalness, specular: 0.5, alpha: object.alphaMaskDataUrl, bump: object.bumpMapDataUrl, bumpStrength: object.bumpScale ?? 0.08 };
  }
  const base = resolveColor(input(shader, shader.type === 'principled' ? 'baseColor' : 'color'));
  const bumpNode = nodes.find((node) => node.type === 'bump');
  const alphaNode = nodes.find((node) => node.type === 'imageTexture' && links.some((link) => link.fromNodeId === node.id && link.toNodeId === shader.id && link.toSocket === 'alpha'));
  const bumpSource = bumpNode ? input(bumpNode, 'height') : undefined;
  const alphaSource = alphaNode ?? input(shader, 'alpha');
  const bumpStrengthSource = bumpNode ? input(bumpNode, 'strength') : undefined;
  const strength = bumpStrengthSource?.type === 'value' ? bumpStrengthSource.value ?? bumpNode?.strength ?? 0.08 : bumpNode?.strength ?? object.bumpScale ?? 0.08;
  return {
    color: base.color ?? object.color,
    map: base.map ?? (shader.type === 'diffuse' ? object.textureDataUrl : undefined),
    roughness: shader.roughness ?? object.roughness,
    metallic: shader.type === 'principled' ? shader.metallic ?? object.metalness : 0,
    specular: shader.specular ?? 0.5,
    alpha: resolveTexture(alphaSource) ?? object.alphaMaskDataUrl,
    bump: resolveTexture(bumpSource) ?? (bumpNode ? undefined : object.bumpMapDataUrl),
    bumpStrength: strength,
  };
}
