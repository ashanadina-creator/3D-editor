import React from 'react';
import { ArrowDown, ArrowDownToLine, ArrowUp, ArrowUpToLine, ArrowDownUp, Box, Cable, ChevronDown, ChevronRight, CircleDot, ImagePlus, Layers3, Plus, Split, Trash2, X, Upload } from 'lucide-react';
import { createDefaultMaterialGraph } from '../engine/materialGraph';
import { MaterialLink, MaterialNode, MaterialNodeType, SceneObject } from '../engine/types';

interface Props {
  object: SceneObject | undefined;
  objects: SceneObject[];
  onSelectObject: (id: string) => void;
  onUpdate: (id: string, patch: Partial<SceneObject>) => void;
  onClose: () => void;
}

type Socket = { id: string; label: string; kind: 'color' | 'value' | 'shader' | 'normal' };
const outputs: Record<MaterialNodeType, Socket[]> = {
  solidColor: [{ id: 'color', label: 'Color', kind: 'color' }],
  imageTexture: [{ id: 'color', label: 'Color', kind: 'color' }, { id: 'alpha', label: 'Alpha', kind: 'value' }],
  value: [{ id: 'value', label: 'Value', kind: 'value' }],
  diffuse: [{ id: 'bsdf', label: 'BSDF', kind: 'shader' }],
  principled: [{ id: 'bsdf', label: 'BSDF', kind: 'shader' }],
  bump: [{ id: 'normal', label: 'Normal', kind: 'normal' }],
  normalMap: [{ id: 'normal', label: 'Normal', kind: 'normal' }],
  math: [{ id: 'value', label: 'Value', kind: 'value' }],
  output: [],
};
const inputs: Partial<Record<MaterialNodeType, Socket[]>> = {
  diffuse: [{ id: 'color', label: 'Color', kind: 'color' }, { id: 'roughness', label: 'Roughness', kind: 'value' }],
  principled: [{ id: 'baseColor', label: 'Base Color', kind: 'color' }, { id: 'metallic', label: 'Metallic', kind: 'value' }, { id: 'roughness', label: 'Roughness', kind: 'value' }, { id: 'specular', label: 'Specular', kind: 'value' }, { id: 'alpha', label: 'Alpha', kind: 'value' }, { id: 'normal', label: 'Normal', kind: 'normal' }],
  bump: [{ id: 'strength', label: 'Strength', kind: 'value' }, { id: 'distance', label: 'Distance', kind: 'value' }, { id: 'height', label: 'Height', kind: 'value' }, { id: 'normal', label: 'Normal', kind: 'normal' }],
  normalMap: [{ id: 'strength', label: 'Strength', kind: 'value' }, { id: 'color', label: 'Color', kind: 'color' }],
  math: [{ id: 'valueA', label: 'Value A', kind: 'value' }, { id: 'valueB', label: 'Value B', kind: 'value' }],
  output: [{ id: 'surface', label: 'Surface', kind: 'shader' }],
};
const groups: { title: string; items: { type: MaterialNodeType; label: string; description: string }[] }[] = [
  { title: 'Input', items: [{ type: 'imageTexture', label: 'Image Texture', description: 'Image data block' }, { type: 'solidColor', label: 'RGB', description: 'Solid color input' }, { type: 'value', label: 'Value', description: 'Single numeric value' }] },
  { title: 'Shader', items: [{ type: 'principled', label: 'Principled BSDF', description: 'Metallic, roughness, specular' }, { type: 'diffuse', label: 'Diffuse BSDF', description: 'Simple diffuse surface' }] },
  { title: 'Vector', items: [{ type: 'bump', label: 'Bump', description: 'Height to surface relief' }, { type: 'normalMap', label: 'Normal Map', description: 'Normal texture input' }] },
  { title: 'Converter', items: [{ type: 'math', label: 'Math', description: 'Combine numeric values' }] },
  { title: 'Output', items: [{ type: 'output', label: 'Material Output', description: 'Final surface output' }] },
];
const nodeColor: Record<MaterialNodeType, string> = {
  solidColor: 'border-amber-400/50', imageTexture: 'border-sky-400/50', value: 'border-amber-400/50',
  diffuse: 'border-rose-400/50', principled: 'border-rose-400/50', bump: 'border-violet-400/50',
  normalMap: 'border-violet-400/50', math: 'border-emerald-400/50', output: 'border-emerald-400/50',
};
const defaultName: Record<MaterialNodeType, string> = {
  solidColor: 'RGB', imageTexture: 'Image Texture', value: 'Value', diffuse: 'Diffuse BSDF',
  principled: 'Principled BSDF', bump: 'Bump', normalMap: 'Normal Map', math: 'Math', output: 'Material Output',
};

export const MaterialNodeEditor: React.FC<Props> = ({ object, objects, onSelectObject, onUpdate, onClose }) => {
  const fallback = React.useMemo(() => createDefaultMaterialGraph(object?.color), [object?.color]);
  const nodes = object?.materialNodes?.length ? object.materialNodes : fallback.materialNodes;
  const links = object?.materialLinks ?? fallback.materialLinks;
  const [selectedNodeId, setSelectedNodeId] = React.useState<string | null>(null);
  const [insertPlacement, setInsertPlacement] = React.useState<'above' | 'below' | 'join' | 'top' | 'bottom'>('below');
  const [collapsedNodes, setCollapsedNodes] = React.useState<string[]>(() => {
    const initialCollapsed: string[] = [];
    const stackIds = Array.from(new Set(nodes.map((node) => node.stackId).filter((id): id is string => Boolean(id))));
    stackIds.forEach((stackId) => {
      const members = nodes.filter((node) => node.stackId === stackId);
      // Keep the last/topmost stack node expanded and collapse the rest on first open.
      members.slice(0, -1).forEach((node) => initialCollapsed.push(node.id));
    });
    return initialCollapsed;
  });
  const [openSourceKey, setOpenSourceKey] = React.useState<string | null>(null);
  const [addNodePanelOpen, setAddNodePanelOpen] = React.useState(false);
  const [activeAddCategory, setActiveAddCategory] = React.useState<string>(groups[0].title);
  const [imageBlocks, setImageBlocks] = React.useState<{ id: string; name: string; dataUrl: string; width: number; height: number }[]>([]);
  const [imageBlocksLoaded, setImageBlocksLoaded] = React.useState(false);
  React.useEffect(() => {
    try {
      const stored = JSON.parse(localStorage.getItem('uv-editor-image-datablocks') || '[]');
      if (Array.isArray(stored)) setImageBlocks(stored.filter((item) => item && typeof item.id === 'string' && typeof item.name === 'string' && typeof item.dataUrl === 'string'));
    } catch { setImageBlocks([]); }
    setImageBlocksLoaded(true);
  }, []);
  React.useEffect(() => {
    if (!imageBlocksLoaded) return;
    try { localStorage.setItem('uv-editor-image-datablocks', JSON.stringify(imageBlocks)); } catch { /* storage quota */ }
    window.dispatchEvent(new Event('forma3d-image-blocks-changed'));
  }, [imageBlocks, imageBlocksLoaded]);
  React.useEffect(() => {
    const sync = () => {
      try {
        const stored = JSON.parse(localStorage.getItem('uv-editor-image-datablocks') || '[]');
        if (Array.isArray(stored) && JSON.stringify(stored) !== JSON.stringify(imageBlocks)) {
          setImageBlocks(stored.filter(item => item && typeof item.id === 'string' && typeof item.dataUrl === 'string'));
        }
      } catch { /* ignore malformed shared data */ }
    };
    window.addEventListener('forma3d-image-blocks-changed', sync);
    return () => window.removeEventListener('forma3d-image-blocks-changed', sync);
  }, [imageBlocks]);
  const outputIndex = nodes.findIndex((node) => node.type === 'output');
  const maxInsertIndex = outputIndex < 0 ? nodes.length : outputIndex;
  const update = (nextNodes: MaterialNode[], nextLinks: MaterialLink[]) => {
    if (object) onUpdate(object.id, { materialNodes: nextNodes, materialLinks: nextLinks });
  };
  const getInsertionIndex = () => {
    const selectedIndex = nodes.findIndex((item) => item.id === selectedNodeId);
    if (insertPlacement === 'top') return 0;
    if (insertPlacement === 'bottom' || selectedIndex < 0) return maxInsertIndex;
    if (insertPlacement === 'above') return Math.min(selectedIndex, maxInsertIndex);
    return Math.min(selectedIndex + 1, maxInsertIndex);
  };
  const addNode = (type: MaterialNodeType) => {
    if (!object) return;
    if (type === 'output' && nodes.some((node) => node.type === 'output')) return;
    const node: MaterialNode = {
      id: 'mat-' + type + '-' + Date.now(),
      type,
      name: defaultName[type],
      ...(type === 'solidColor' ? { color: '#cbd5e1' } : {}),
      ...(type === 'value' ? { value: 0.5 } : {}),
      ...(type === 'principled' ? { metallic: 0, roughness: 0.5, specular: 0.5 } : {}),
      ...(type === 'diffuse' ? { roughness: 0.5 } : {}),
      ...(type === 'bump' ? { strength: 0.08, distance: 1 } : {}),
      ...(type === 'normalMap' ? { strength: 1 } : {}),
      ...(type === 'math' ? { operation: 'multiply' as const } : {}),
    };
    const targetIndex = getInsertionIndex();
    const selectedForJoin = insertPlacement === 'join' ? nodes.find((item) => item.id === selectedNodeId && item.type !== 'output') : undefined;
    const joinStackId = selectedForJoin ? (selectedForJoin.stackId ?? 'mat-stack-' + Date.now()) : undefined;
    if (joinStackId) node.stackId = joinStackId;
    const preparedNodes = joinStackId
      ? nodes.map((item) => item.id === selectedForJoin?.id ? { ...item, stackId: joinStackId } : item)
      : nodes;
    const nextNodes = type === 'output'
      ? [...preparedNodes.filter((item) => item.type !== 'output'), node]
      : (() => {
          const next = [...preparedNodes];
          next.splice(targetIndex, 0, node);
          return next;
        })();
    update(nextNodes, links);
    if (type !== 'output') setSelectedNodeId(node.id);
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
        setNode(node, { imageBlockId: block.id, imageName: block.name, imageDataUrl: block.dataUrl });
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
    setNode(node, { imageBlockId: block.id, imageName: block.name, imageDataUrl: block.dataUrl });
  };
  const connect = (target: MaterialNode, socket: string, value: string) => {
    const [sourceId, sourceSocket] = value ? value.split('::') : ['', ''];
    const linkedIds = target.linkGroupId
      ? nodes.filter((item) => item.linkGroupId === target.linkGroupId).map((item) => item.id)
      : [target.id];
    const next = links.filter((link) => !(linkedIds.includes(link.toNodeId) && link.toSocket === socket));
    if (sourceId) linkedIds.forEach((targetId) => next.push({ id: 'link-' + targetId + '-' + socket, fromNodeId: sourceId, fromSocket: sourceSocket, toNodeId: targetId, toSocket: socket }));
    update(nodes, next);
  };
  const setNode = (node: MaterialNode, patch: Partial<MaterialNode>) => {
    const linkedIds = node.linkGroupId
      ? new Set(nodes.filter((item) => item.linkGroupId === node.linkGroupId).map((item) => item.id))
      : new Set([node.id]);
    update(nodes.map((item) => linkedIds.has(item.id) ? { ...item, ...patch, id: item.id } : item), links);
  };
  const createUniqueLinkColor = () => {
    const used = new Set(nodes.map((item) => item.linkGroupColor).filter(Boolean));
    // Randomized HSL hues are converted to hex so the stored color is stable across renders.
    for (let attempt = 0; attempt < 360; attempt += 1) {
      const hue = Math.floor(Math.random() * 360);
      const saturation = 62 + Math.floor(Math.random() * 16);
      const lightness = 38 + Math.floor(Math.random() * 10);
      const chroma = (1 - Math.abs(2 * lightness / 100 - 1)) * saturation / 100;
      const x = chroma * (1 - Math.abs((hue / 60) % 2 - 1));
      const m = lightness / 100 - chroma / 2;
      const [r, g, b] = hue < 60 ? [chroma, x, 0] : hue < 120 ? [x, chroma, 0] : hue < 180 ? [0, chroma, x] : hue < 240 ? [0, x, chroma] : hue < 300 ? [x, 0, chroma] : [chroma, 0, x];
      const hex = '#' + [r, g, b].map((v) => Math.round((v + m) * 255).toString(16).padStart(2, '0')).join('');
      if (!used.has(hex)) return hex;
    }
    // A deterministic fallback remains unique even in the extremely unlikely event of exhaustion.
    let fallbackColor = '#7c3aed';
    while (used.has(fallbackColor)) fallbackColor = '#' + Math.floor(Math.random() * 0xffffff).toString(16).padStart(6, '0');
    return fallbackColor;
  };
  const duplicateNode = (node: MaterialNode, linked: boolean) => {
    if (node.type === 'output') return;
    const id = 'mat-' + node.type + '-copy-' + Date.now();
    const existingGroup = node.linkGroupId;
    const linkGroupId = linked ? (existingGroup ?? 'mat-link-group-' + Date.now()) : undefined;
    const linkGroupColor = linked
      ? (nodes.find((item) => item.linkGroupId === existingGroup && item.linkGroupColor)?.linkGroupColor ?? createUniqueLinkColor())
      : undefined;
    const nextNodes = nodes.map((item) => linked && (item.id === node.id || (existingGroup && item.linkGroupId === existingGroup))
      ? { ...item, linkGroupId, linkGroupColor }
      : item);
    const clone: MaterialNode = { ...node, id, name: node.name + (linked ? ' (Linked)' : ' Copy'), linkGroupId, linkGroupColor };
    const nodeIndex = nodes.findIndex((item) => item.id === node.id);
    const next = [...nextNodes];
    next.splice(Math.min(nodeIndex + 1, next.length), 0, clone);
    const clonedInputs = links
      .filter((link) => link.toNodeId === node.id)
      .map((link) => ({ ...link, id: 'link-' + id + '-' + link.toSocket, toNodeId: id }));
    update(next, [...links, ...clonedInputs]);
    setSelectedNodeId(id);
    if (linked) setCollapsedNodes((current) => [...current, id]);
  };
  const moveNode = (node: MaterialNode, direction: -1 | 1) => {
    if (node.type === 'output') return;
    const index = nodes.findIndex((item) => item.id === node.id);
    if (index < 0) return;
    const stackId = node.stackId;
    const moving = stackId ? nodes.filter((item) => item.stackId === stackId) : [node];
    const movingIndices = moving.map((item) => nodes.findIndex((entry) => entry.id === item.id));
    const start = Math.min(...movingIndices);
    const end = Math.max(...movingIndices);
    const targetIndex = direction < 0 ? start - 1 : end + 1;
    if (targetIndex < 0 || targetIndex >= nodes.length) return;
    const neighbor = nodes[targetIndex];
    const neighborStack = neighbor.stackId ? nodes.filter((item) => item.stackId === neighbor.stackId) : [neighbor];
    const next = nodes.filter((item) => !moving.some((entry) => entry.id === item.id));
    const neighborFirstIndex = nodes.findIndex((item) => item.id === neighborStack[0].id);
    const insertion = nodes.slice(0, neighborFirstIndex).filter((item) => !moving.some((entry) => entry.id === item.id)).length;
    next.splice(direction < 0 ? insertion : insertion + neighborStack.length, 0, ...moving);
    update(next, links);
  };
  const joinNode = (node: MaterialNode, direction: -1 | 1) => {
    const index = nodes.findIndex((item) => item.id === node.id);
    const neighbor = nodes[index + direction];
    if (!neighbor || node.type === 'output' || neighbor.type === 'output') return;
    const stackId = node.stackId ?? neighbor.stackId ?? ('mat-stack-' + Date.now());
    const mergeIds = new Set([node.stackId, neighbor.stackId, stackId].filter(Boolean));
    const next = nodes.map((item) => mergeIds.has(item.stackId) || item.id === node.id || item.id === neighbor.id ? { ...item, stackId } : item);
    update(next, links);
    const mergedStackIds = new Set([stackId]);
    const mergedNodeIds = next.filter((item) => item.stackId && mergedStackIds.has(item.stackId)).map((item) => item.id);
    setCollapsedNodes((current) => Array.from(new Set([...current, ...mergedNodeIds])));
  };
  const ungroupNode = (node: MaterialNode) => {
    if (!node.stackId) return;
    update(nodes.map((item) => item.stackId === node.stackId ? { ...item, stackId: undefined } : item), links);
  };
  const removeNode = (node: MaterialNode) => {
    if (node.type === 'output') return;
    const remaining = nodes.filter((item) => item.id !== node.id);
    const remainingGroup = node.linkGroupId ? remaining.filter((item) => item.linkGroupId === node.linkGroupId) : [];
    const normalized = remainingGroup.length < 2
      ? remaining.map((item) => item.linkGroupId === node.linkGroupId ? { ...item, linkGroupId: undefined, linkGroupColor: undefined } : item)
      : remaining;
    update(normalized, links.filter((link) => link.fromNodeId !== node.id && link.toNodeId !== node.id));
    setCollapsedNodes((current) => current.filter((id) => id !== node.id));
  };
  const sourceGroupsFor = (targetIndex: number) => {
    const eligible = nodes.slice(0, targetIndex).filter((node) => node.type !== 'output');
    const consumed = new Set<string>();
    return eligible
      .slice()
      .reverse()
      .flatMap((node) => {
        if (consumed.has(node.id)) return [];
        const members = node.stackId
          ? eligible.filter((item) => item.stackId === node.stackId)
          : [node];
        members.forEach((item) => consumed.add(item.id));
        const nearestIndex = Math.max(...members.map((item) => nodes.findIndex((entry) => entry.id === item.id)));
        const distance = targetIndex - nearestIndex;
        return [{
          distance,
          title: String(distance),
          stacked: members.length > 1,
          nodes: members.slice().reverse().map((member) => ({
            id: member.id,
            name: member.name,
            options: outputs[member.type].map((socket) => ({
              value: member.id + '::' + socket.id,
              label: socket.label,
            })),
          })),
        }];
      })
      .sort((a, b) => a.distance - b.distance);
  };
  const getLink = (node: MaterialNode, socket: string) => links.find((link) => link.toNodeId === node.id && link.toSocket === socket);
  const renderDefault = (node: MaterialNode, socket: Socket) => {
    if (getLink(node, socket.id)) return null;
    if (socket.id === 'baseColor' || socket.id === 'color') {
      if (node.type === 'solidColor') return null;
      if (node.type === 'principled' || node.type === 'diffuse' || node.type === 'normalMap') {
        return <span className="text-[10px] text-slate-500">Default input</span>;
      }
    }
    if (socket.kind === 'value' && ['metallic','roughness','specular','strength','distance','value','valueA','valueB'].includes(socket.id)) {
      const field = socket.id as 'metallic' | 'roughness' | 'specular' | 'strength' | 'distance' | 'value';
      const value = (node[field] as number | undefined) ?? (socket.id === 'roughness' ? 0.5 : socket.id === 'specular' ? 0.5 : socket.id === 'strength' ? 0.08 : socket.id === 'distance' ? 1 : socket.id === 'value' ? 0.5 : 0);
      return <input aria-label={socket.label} type="number" min="0" max={socket.id === 'distance' ? 10 : 1} step="0.01" value={value} onChange={(e) => setNode(node, { [field]: Number(e.target.value) })} className="w-[76px] bg-[#12161d] border border-white/10 rounded-md px-2 py-1 text-[11px] text-slate-200" />;
    }
    return null;
  };

  return (
    <div className="fixed inset-0 z-[120] bg-[#11151c] text-slate-100 flex flex-col">
      <header className="shrink-0 border-b border-white/10 bg-[#181d26] px-3 py-3 sm:px-5 flex items-center gap-3">
        <div className="w-9 h-9 rounded-xl bg-amber-500/15 text-amber-300 flex items-center justify-center"><Layers3 className="w-5 h-5" /></div>
        <div className="min-w-0 flex-1">
          <div className="text-sm font-bold">Material Node Workspace</div>
          <div className="text-[10px] text-slate-400">Node graph · Material shading</div>
        </div>
        <select aria-label="Active object" value={object?.id ?? ''} onChange={(e) => onSelectObject(e.target.value)} className="max-w-[42vw] min-h-[38px] bg-[#252c37] border border-white/10 rounded-lg px-2 text-xs">
          {objects.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
        </select>
        <button type="button" onClick={onClose} aria-label="Close material workspace" className="w-10 h-10 rounded-xl bg-[#272e39] flex items-center justify-center"><X className="w-4 h-4" /></button>
      </header>

      <div className="flex-1 min-h-0 flex flex-col lg:flex-row">
        <aside className="shrink-0 lg:w-60 border-b lg:border-b-0 lg:border-r border-white/10 bg-[#171c24] p-3 overflow-y-auto max-h-[32vh] lg:max-h-none">
          <div className="mb-3">
            <label htmlFor="node-insertion-placement" className="block text-[9px] uppercase tracking-wider text-slate-500 mb-1.5">Add position</label>
            <select id="node-insertion-placement" aria-label="New node placement" value={insertPlacement} onChange={(e) => setInsertPlacement(e.target.value as typeof insertPlacement)} className="w-full min-h-[36px] bg-[#202833] border border-white/10 rounded-lg px-2 text-[11px] text-slate-200">
              <option value="above">Di atas node terpilih</option>
              <option value="below">Di bawah node terpilih</option>
              <option value="join">Join node</option>
              <option value="top">Paling atas</option>
              <option value="bottom">Paling bawah</option>
            </select>
          </div>
          <section className="rounded-lg border border-white/10 bg-[#1d2530] overflow-hidden">
            <button type="button" aria-expanded={addNodePanelOpen} onClick={() => setAddNodePanelOpen((open) => !open)} className="w-full min-h-[42px] px-2.5 flex items-center gap-2 text-left hover:bg-white/5">
              {addNodePanelOpen ? <ChevronDown className="w-4 h-4 text-amber-300" /> : <ChevronRight className="w-4 h-4 text-amber-300" />}
              <span className="text-[10px] font-bold tracking-[0.16em] text-slate-300 uppercase flex-1">Add Node</span>
              <span className="text-[9px] text-slate-500">{groups.reduce((count, group) => count + group.items.length, 0)} types</span>
            </button>
            {addNodePanelOpen && <div className="p-2 border-t border-white/5">
              <div className="mb-2 flex gap-1 overflow-x-auto pb-1 [scrollbar-width:thin]">
                {groups.map((group) => (
                  <button key={group.title} type="button" onClick={() => setActiveAddCategory((current) => current === group.title ? '' : group.title)} aria-expanded={activeAddCategory === group.title} className={`shrink-0 min-h-[32px] rounded-md px-3 text-[9px] font-bold uppercase tracking-wider border transition-colors ${activeAddCategory === group.title ? 'bg-amber-400/15 border-amber-400/30 text-amber-200' : 'bg-[#222a35] border-white/5 text-slate-400 hover:text-slate-200'}`}>
                    {group.title}
                  </button>
                ))}
              </div>
              {groups.filter((group) => group.title === activeAddCategory).map((group) => (
                <section key={group.title} className="mb-2">
                  <div className="grid grid-cols-2 lg:grid-cols-1 gap-1.5">
                    {group.items.map((item) => (
                      <button key={item.type} type="button" onClick={() => addNode(item.type)} disabled={!object || (item.type === 'output' && nodes.some((n) => n.type === 'output'))} className="min-h-[43px] rounded-lg px-2.5 py-2 bg-[#222a35] hover:bg-[#2c3542] disabled:opacity-40 border border-white/5 text-left flex items-center gap-2">
                        <Plus className="w-3.5 h-3.5 text-amber-300 shrink-0" />
                        <span className="min-w-0"><span className="block text-[11px] font-semibold truncate">{item.label}</span><span className="block text-[9px] text-slate-500 truncate">{item.description}</span></span>
                      </button>
                    ))}
                  </div>
                </section>
              ))}
            </div>}
          </section>
        </aside>

        <main className="flex-1 min-h-0 overflow-auto p-3 sm:p-5">
          {!object ? <div className="text-sm text-slate-400">Pilih objek untuk mulai mengedit material.</div> : (
            <>
              <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
                <div><div className="text-sm font-semibold">{object.name}</div><div className="text-[10px] text-slate-500">{nodes.length} nodes · {links.length} connections</div></div>
                <div className="text-[10px] text-emerald-300 flex items-center gap-1"><CircleDot className="w-3 h-3" /> Live preview</div>
              </div>
              <div className="grid grid-cols-1 xl:grid-cols-2 2xl:grid-cols-3 gap-3 items-start">
                {nodes.map((node, nodeIndex) => {
                  const nodeInputs = inputs[node.type] ?? [];
                  const stackMembers = node.stackId ? nodes.filter((item) => item.stackId === node.stackId) : [];
                  const stackPosition = stackMembers.findIndex((item) => item.id === node.id);
                  const isStacked = stackMembers.length > 1;
                  const isLinkedTwin = Boolean(node.linkGroupId && nodes.some((item) => item.id !== node.id && item.linkGroupId === node.linkGroupId));
                  const linkedTwinActive = isLinkedTwin && nodes.some((item) => item.id === selectedNodeId && item.linkGroupId === node.linkGroupId);
                  const stackStart = isStacked ? Math.min(...stackMembers.map((item) => nodes.findIndex((entry) => entry.id === item.id))) : nodeIndex;
                  const stackEnd = isStacked ? Math.max(...stackMembers.map((item) => nodes.findIndex((entry) => entry.id === item.id))) : nodeIndex;
                  return (
                    <article key={node.id} onClick={() => setSelectedNodeId(node.id)} className={`relative rounded-xl border bg-[#1b222c] shadow-lg overflow-visible transition-all duration-300 ${nodeColor[node.type]} ${selectedNodeId === node.id ? 'ring-2 ring-amber-400/70' : ''} ${linkedTwinActive ? 'animate-pulse ring-2 ring-offset-2 ring-offset-[#11151c]' : ''} ${isStacked ? 'col-span-full' : ''}`} style={{ zIndex: openSourceKey?.startsWith(node.id + '::') ? 250 : (isStacked ? (collapsedNodes.includes(node.id) ? 20 + stackPosition : 100 + stackPosition) : undefined), ...(isStacked ? { marginTop: stackPosition > 0 ? '-30px' : '0px', marginLeft: (stackPosition * 6) + 'px', width: 'calc(100% - ' + (stackPosition * 6) + 'px)' } : {}), ...(isLinkedTwin && node.linkGroupColor ? { backgroundColor: 'color-mix(in srgb, ' + node.linkGroupColor + ' 20%, #1b222c)', borderColor: node.linkGroupColor, boxShadow: linkedTwinActive ? '0 0 0 2px ' + node.linkGroupColor + ', 0 0 22px ' + node.linkGroupColor + '88' : undefined } : {}) }}>
                      <div className={`px-2 py-2 flex items-center gap-1.5 ${isStacked ? 'min-h-[42px]' : ''}`} style={isLinkedTwin && node.linkGroupColor ? { backgroundColor: 'color-mix(in srgb, ' + node.linkGroupColor + ' 28%, #252e3a)' } : { backgroundColor: '#252e3a' }}>
                        <button type="button" onClick={() => setCollapsedNodes((current) => {
                          const isCollapsed = current.includes(node.id);
                          if (!isCollapsed) return [...current, node.id];
                          if (!isStacked) return current.filter((id) => id !== node.id);
                          const stackIds = new Set(stackMembers.map((item) => item.id));
                          return [...current.filter((id) => !stackIds.has(id)), ...stackMembers.filter((item) => item.id !== node.id).map((item) => item.id)];
                        })} aria-label={(collapsedNodes.includes(node.id) ? 'Expand ' : 'Collapse ') + node.name} aria-expanded={!collapsedNodes.includes(node.id)} className="w-7 h-7 rounded-md hover:bg-white/5 text-slate-300 flex items-center justify-center shrink-0">{collapsedNodes.includes(node.id) ? <ChevronRight className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}</button>
                        <Box className="w-3.5 h-3.5 text-slate-300" />
                        <span className="text-[11px] font-bold flex-1 truncate">{node.name}</span>
                        {isStacked && <span className="text-[8px] text-violet-300 shrink-0">STACK {stackPosition + 1}/{stackMembers.length}</span>}
                        <div className="flex items-center gap-0.5 shrink-0">
                          <button type="button" onClick={(event) => { event.stopPropagation(); moveNode(node, -1); }} aria-label={'Move ' + node.name + ' up'} disabled={node.type === 'output' || stackStart === 0} className="w-6 h-7 rounded hover:bg-white/10 disabled:opacity-20 flex items-center justify-center"><ArrowUp className="w-3 h-3" /></button>
                          <button type="button" onClick={(event) => { event.stopPropagation(); moveNode(node, 1); }} aria-label={'Move ' + node.name + ' down'} disabled={node.type === 'output' || stackEnd >= nodes.length - 2} className="w-6 h-7 rounded hover:bg-white/10 disabled:opacity-20 flex items-center justify-center"><ArrowDown className="w-3 h-3" /></button>
                          <button type="button" onClick={(event) => { event.stopPropagation(); joinNode(node, -1); }} aria-label={'Join ' + node.name + ' up'} disabled={node.type === 'output' || nodeIndex === 0 || nodes[nodeIndex - 1]?.type === 'output'} className="w-6 h-7 rounded hover:bg-violet-500/15 text-violet-200 disabled:opacity-20 flex items-center justify-center"><ArrowUpToLine className="w-3 h-3" /></button>
                          <button type="button" onClick={(event) => { event.stopPropagation(); joinNode(node, 1); }} aria-label={'Join ' + node.name + ' down'} disabled={node.type === 'output' || nodeIndex === nodes.length - 1 || nodes[nodeIndex + 1]?.type === 'output'} className="w-6 h-7 rounded hover:bg-violet-500/15 text-violet-200 disabled:opacity-20 flex items-center justify-center"><ArrowDownToLine className="w-3 h-3" /></button>
                          {node.type !== 'output' && <>
                            <button type="button" onClick={(event) => { event.stopPropagation(); duplicateNode(node, true); }} aria-label={'Duplicate linked ' + node.name} title="Duplicate-Link · shared value" className="w-6 h-7 rounded hover:bg-sky-500/15 text-sky-200 flex items-center justify-center text-[9px] font-bold">DL</button>
                            <button type="button" onClick={(event) => { event.stopPropagation(); duplicateNode(node, false); }} aria-label={'Duplicate ' + node.name} title="Duplicate · independent copy" className="w-6 h-7 rounded hover:bg-white/10 text-slate-300 flex items-center justify-center"><Plus className="w-3 h-3" /></button>
                          </>}
                          {isStacked && <button type="button" onClick={(event) => { event.stopPropagation(); ungroupNode(node); }} aria-label={'Ungroup ' + node.name} className="w-6 h-7 rounded hover:bg-amber-500/15 text-amber-200 flex items-center justify-center"><Split className="w-3 h-3" /></button>}
                          {node.type !== 'output' && <button type="button" onClick={(event) => { event.stopPropagation(); removeNode(node); }} aria-label={'Remove ' + node.name} className="w-6 h-7 rounded-md hover:bg-red-500/15 text-slate-500 hover:text-red-300 flex items-center justify-center"><Trash2 className="w-3 h-3" /></button>}
                        </div>
                      </div>
                      {!collapsedNodes.includes(node.id) && <div className="p-3 grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)] gap-3">
                        <div className="min-w-0 space-y-2">
                          <div className="text-[9px] uppercase tracking-wider text-slate-500 flex items-center gap-1"><ArrowDownUp className="w-3 h-3" /> Inputs</div>
                          {nodeInputs.length === 0 ? <div className="text-[10px] text-slate-600">No inputs</div> : nodeInputs.map((socket) => {
                            const link = getLink(node, socket.id);
                            const selected = link ? link.fromNodeId + '::' + link.fromSocket : '';
                            return <div key={socket.id} className="space-y-1">
                              <div className="flex items-center gap-1.5"><span className="w-2 h-2 rounded-full bg-sky-300 shrink-0" /><span className="text-[10px] text-slate-300">{socket.label}</span></div>
                              <div className="relative">
                                <button type="button" aria-label={node.name + ' ' + socket.label + ' connection'} aria-expanded={openSourceKey === node.id + '::' + socket.id} onClick={() => setOpenSourceKey((current) => current === node.id + '::' + socket.id ? null : node.id + '::' + socket.id)} className="w-full min-h-[30px] bg-[#111720] border border-white/10 rounded-md px-2 text-[9px] text-slate-300 flex items-center justify-between gap-2 text-left">
                                  <span className="truncate">{selected ? (() => { const [sourceId, sourceSocket] = selected.split('::'); const sourceNode = nodes.find((item) => item.id === sourceId); return sourceNode ? sourceNode.name + ' · ' + (outputs[sourceNode.type].find((item) => item.id === sourceSocket)?.label ?? sourceSocket) : 'Missing source'; })() : 'Choose input source'}</span>
                                  <ChevronDown className="w-3 h-3 shrink-0 text-slate-500" />
                                </button>
                                {openSourceKey === node.id + '::' + socket.id && <div className="absolute left-0 right-0 top-[calc(100%+4px)] z-[150] max-h-64 overflow-y-auto rounded-lg border border-white/10 bg-[#10161f] shadow-2xl p-1.5">
                                  <button type="button" onClick={() => { connect(node, socket.id, ''); setOpenSourceKey(null); }} className={`w-full rounded-md px-2 py-1.5 text-left text-[9px] hover:bg-white/5 ${!selected ? 'text-amber-200 bg-white/5' : 'text-slate-400'}`}>Default / not connected</button>
                                  {sourceGroupsFor(nodeIndex).map((sourceGroup) => {
                                    const availableNodes = sourceGroup.nodes.map((sourceNode) => ({ ...sourceNode, options: sourceNode.options.filter((option) => !option.value.startsWith(node.id + '::')) })).filter((sourceNode) => sourceNode.options.length > 0);
                                    if (!availableNodes.length) return null;
                                    return <section key={sourceGroup.title + '-' + sourceGroup.nodes[0]?.id} className="mt-1.5">
                                      <div className="px-2 py-1 text-[8px] font-bold tracking-[0.14em] text-slate-500 uppercase border-t border-white/5">{sourceGroup.title}{sourceGroup.stacked ? ' · Stack' : ''}</div>
                                      <div className={sourceGroup.stacked ? 'ml-1 border-l border-violet-400/30 pl-1' : ''}>
                                        {availableNodes.map((sourceNode) => <div key={sourceNode.id} className="mb-0.5">
                                          {sourceGroup.stacked && <div className="px-2 pt-1 text-[8px] text-violet-300/80 truncate">{sourceNode.name}</div>}
                                          {sourceNode.options.map((option) => <button key={option.value} type="button" onClick={() => { connect(node, socket.id, option.value); setOpenSourceKey(null); }} className={`w-full rounded-md px-2 py-1.5 text-left text-[9px] flex items-center justify-between gap-2 hover:bg-white/5 ${selected === option.value ? 'bg-amber-400/10 text-amber-200' : 'text-slate-300'}`}>
                                            <span className="truncate">{sourceGroup.stacked ? option.label : sourceNode.name + ' · ' + option.label}</span>
                                            {selected === option.value && <CircleDot className="w-3 h-3 shrink-0" />}
                                          </button>)}
                                        </div>)}
                                      </div>
                                    </section>;
                                  })}
                                </div>}
                              </div>
                              {renderDefault(node, socket)}
                            </div>;
                          })}
                          {node.type === 'value' && <label className="flex items-center justify-between gap-2 text-[10px] text-slate-400">Value<input aria-label="Value output" type="number" step="0.01" value={node.value ?? 0.5} onChange={(e) => setNode(node, { value: Number(e.target.value) })} className="w-[76px] bg-[#111720] border border-white/10 rounded-md px-2 py-1 text-[11px] text-slate-200" /></label>}
                          {node.type === 'solidColor' && <label className="flex items-center justify-between gap-2 text-[10px] text-slate-400">Color<input aria-label="RGB color" type="color" value={node.color ?? '#cbd5e1'} onChange={(e) => setNode(node, { color: e.target.value })} className="w-10 h-8 bg-transparent" /></label>}
                          {node.type === 'imageTexture' && <div className="col-span-2 space-y-2">
                            <div className="flex items-center gap-2">
                              {node.imageDataUrl ? <img src={node.imageDataUrl} alt={node.imageName ?? node.name} className="w-12 h-12 object-contain rounded-md bg-black/30 border border-white/10" /> : <div className="w-12 h-12 rounded-md bg-[#111720] border border-white/10 flex items-center justify-center"><ImagePlus className="w-6 h-6 text-sky-300" /></div>}
                              <div className="min-w-0 flex-1"><div className="text-[10px] font-semibold text-slate-200 truncate">{node.imageName ?? 'No image selected'}</div><div className="text-[9px] text-slate-500">{node.imageDataUrl ? 'Image Data Block' : 'Select or create an image'}</div></div>
                            </div>
                            <select aria-label="Image data block" value={node.imageBlockId ?? imageBlocks.find((item) => item.dataUrl === node.imageDataUrl)?.id ?? ''} onChange={(e) => {
                              const block = imageBlocks.find((item) => item.id === e.target.value);
                              setNode(node, block ? { imageBlockId: block.id, imageName: block.name, imageDataUrl: block.dataUrl } : { imageBlockId: undefined, imageName: undefined, imageDataUrl: undefined });
                            }} className="w-full min-h-[36px] bg-[#111720] border border-white/10 rounded-md px-2 text-[10px] text-slate-200">
                              <option value="">Select Image Data Block</option>
                              {imageBlocks.map((block) => <option key={block.id} value={block.id}>{block.name} · {block.width}×{block.height}</option>)}
                            </select>
                            <div className="grid grid-cols-2 gap-1.5">
                              <label className="min-h-[36px] rounded-md bg-sky-500/10 border border-sky-400/20 text-sky-200 text-[10px] font-semibold flex items-center justify-center gap-1.5 cursor-pointer">
                                <Upload className="w-3.5 h-3.5" /> Import
                                <input type="file" accept="image/*" className="hidden" onChange={(e) => { const file = e.target.files?.[0]; if (file) importImageToBlock(node, file); e.currentTarget.value = ''; }} />
                              </label>
                              <button type="button" onClick={() => createImageBlock(node)} className="min-h-[36px] rounded-md bg-emerald-500/10 border border-emerald-400/20 text-emerald-200 text-[10px] font-semibold flex items-center justify-center gap-1.5"><Plus className="w-3.5 h-3.5" /> New</button>
                            </div>
                            {imageBlocks.length === 0 && <div className="text-[9px] text-slate-500">No image data blocks yet.</div>}
                            <label className="block space-y-1">
                              <span className="text-[9px] uppercase tracking-wider text-slate-500">Texture Coordinates</span>
                              <select aria-label="Texture coordinate mapping" value={node.uvMapping ?? 'uv'} onChange={(e) => {
                                const mapping = e.target.value as MaterialNode['uvMapping'];
                                setNode(node, { uvMapping: mapping });
                                if (mapping === 'uv' && object) {
                                  // Explicit UV Wrap selection is the only node-side unwrap trigger.
                                  window.dispatchEvent(new CustomEvent('forma3d-request-uv-unwrap', { detail: { objectId: object.id } }));
                                }
                              }} className="w-full min-h-[36px] bg-[#111720] border border-white/10 rounded-md px-2 text-[10px] text-slate-200">
                                <option value="uv">UV Wrap (Generate UV)</option>
                                <option value="planar">Planar Projection</option>
                                <option value="cubic">Cubic Projection</option>
                                <option value="spherical">Spherical Projection</option>
                              </select>
                            </label>
                          </div>}
                          {node.type === 'math' && <select aria-label="Math operation" value={node.operation ?? 'multiply'} onChange={(e) => setNode(node, { operation: e.target.value as MaterialNode['operation'] })} className="w-full bg-[#111720] rounded-md p-1.5 text-[10px]"><option value="add">Add</option><option value="subtract">Subtract</option><option value="multiply">Multiply</option><option value="divide">Divide</option></select>}
                        </div>
                        <div className="min-w-0 space-y-2 border-l border-white/5 pl-2">
                          <div className="text-[9px] uppercase tracking-wider text-slate-500 flex items-center gap-1"><Cable className="w-3 h-3" /> Outputs</div>
                          {(outputs[node.type] ?? []).map((socket) => <div key={socket.id} className="flex items-center justify-end gap-1.5"><span className="text-[10px] text-slate-300 text-right">{socket.label}</span><span className="w-2 h-2 rounded-full bg-amber-300 shrink-0" /></div>)}
                          {outputs[node.type].length === 0 && <span className="text-[10px] text-slate-600">No outputs</span>}
                          {node.type === 'imageTexture' && <span className="block text-[9px] text-slate-500">Color + Alpha</span>}
                        </div>
                      </div>}
                      {isStacked && !collapsedNodes.includes(node.id) && <div className="px-3 pb-1 text-[8px] text-violet-300/70">Cascade stack · Split to ungroup</div>}
                    </article>
                  );
                })}
              </div>
              <div className="mt-5 rounded-xl border border-white/10 bg-[#181f28] p-3">
                <div className="text-[10px] uppercase tracking-wider text-slate-500 mb-2">Connections · Socket labels</div>
                {links.length === 0 ? <div className="text-[10px] text-slate-600">No connections yet.</div> : links.map((link) => {
                  const source = nodes.find((n) => n.id === link.fromNodeId);
                  const target = nodes.find((n) => n.id === link.toNodeId);
                  const sourceSocket = source ? outputs[source.type].find((s) => s.id === link.fromSocket)?.label : link.fromSocket;
                  const targetSocket = target ? inputs[target.type]?.find((s) => s.id === link.toSocket)?.label : link.toSocket;
                  return <div key={link.id} className="text-[10px] text-slate-300 py-1 flex flex-wrap items-center gap-1.5"><span className="text-amber-200">{source?.name ?? 'Missing node'}</span><span className="text-slate-500">[{sourceSocket}]</span><span className="text-slate-500">→</span><span className="text-sky-200">{target?.name ?? 'Missing node'}</span><span className="text-slate-500">[{targetSocket}]</span></div>;
                })}
              </div>
            </>
          )}
        </main>
      </div>
    </div>
  );
};
