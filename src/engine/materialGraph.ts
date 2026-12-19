import { MaterialLink, MaterialNode } from './types';

export function createDefaultMaterialGraph(color = '#cbd5e1'): {
  materialNodes: MaterialNode[];
  materialLinks: MaterialLink[];
} {
  return {
    materialNodes: [
      { id: 'material-color', type: 'solidColor', name: 'Solid Color', color },
      { id: 'material-diffuse', type: 'diffuse', name: 'Diffuse Color' },
      { id: 'material-output', type: 'output', name: 'Material Output' },
    ],
    materialLinks: [
      { id: 'material-link-color', fromNodeId: 'material-color', fromSocket: 'color', toNodeId: 'material-diffuse', toSocket: 'color' },
      { id: 'material-link-output', fromNodeId: 'material-diffuse', fromSocket: 'surface', toNodeId: 'material-output', toSocket: 'surface' },
    ],
  };
}

export function getMaterialColorInput(nodes: MaterialNode[], links: MaterialLink[]) {
  const diffuse = nodes.find((node) => node.type === 'diffuse');
  if (!diffuse) return undefined;
  const link = links.find((item) => item.toNodeId === diffuse.id && item.toSocket === 'color');
  return link ? nodes.find((node) => node.id === link.fromNodeId) : undefined;
}
