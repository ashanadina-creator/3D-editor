import React from 'react';
import { ArrowDownUp, Box, Cable, ChevronDown, ChevronRight, CircleDot, ImagePlus, Layers3, Plus, Trash2, X } from 'lucide-react';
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
  const [activeInsertIndex, setActiveInsertIndex] = React.useState<number | null>(null);
  const [collapsedNodes, setCollapsedNodes] = React.useState<string[]>([]);
  const outputIndex = nodes.findIndex((node) => node.type === 'output');
  const maxInsertIndex = outputIndex < 0 ? nodes.length : outputIndex;
  const defaultInsertIndex = Math.max(0, maxInsertIndex);
  const insertIndex = Math.min(activeInsertIndex ?? defaultInsertIndex, maxInsertIndex);
  const update = (nextNodes: MaterialNode[], nextLinks: MaterialLink[]) => {
    if (object) onUpdate(object.id, { materialNodes: nextNodes, materialLinks: nextLinks });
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
    const nextNodes = type === 'output'
      ? [...nodes.filter((item) => item.type !== 'output'), node]
      : (() => {
          const next = [...nodes];
          const outputIndex = next.findIndex((item) => item.type === 'output');
          const targetIndex = Math.min(insertIndex, outputIndex < 0 ? next.length : outputIndex);
          next.splice(targetIndex, 0, node);
          return next;
        })();
    update(nextNodes, links);
    if (type !== 'output') setActiveInsertIndex(Math.min(insertIndex + 1, nextNodes.length));
  };
  const addImage = (file: File) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result !== 'string' || !object) return;
      const node: MaterialNode = { id: 'mat-image-' + Date.now(), type: 'imageTexture', name: file.name || 'Image Texture', imageName: file.name, imageDataUrl: reader.result };
      const next = [...nodes];
      const outputIndex = next.findIndex((item) => item.type === 'output');
      const targetIndex = Math.min(insertIndex, outputIndex < 0 ? next.length : outputIndex);
      next.splice(targetIndex, 0, node);
      update(next, links);
      setActiveInsertIndex(Math.min(targetIndex + 1, next.length));
    };
    reader.readAsDataURL(file);
  };
  const connect = (target: MaterialNode, socket: string, value: string) => {
    const [sourceId, sourceSocket] = value ? value.split('::') : ['', ''];
    const next = links.filter((link) => !(link.toNodeId === target.id && link.toSocket === socket));
    if (sourceId) next.push({ id: 'link-' + target.id + '-' + socket, fromNodeId: sourceId, fromSocket: sourceSocket, toNodeId: target.id, toSocket: socket });
    update(nodes, next);
  };
  const setNode = (node: MaterialNode, patch: Partial<MaterialNode>) =>
    update(nodes.map((item) => item.id === node.id ? { ...item, ...patch } : item), links);
  const removeNode = (node: MaterialNode) => {
    if (node.type === 'output') return;
    update(nodes.filter((item) => item.id !== node.id), links.filter((link) => link.fromNodeId !== node.id && link.toNodeId !== node.id));
    setCollapsedNodes((current) => current.filter((id) => id !== node.id));
  };
  const renderInsertSlot = (index: number) => index > maxInsertIndex ? null : (
    <button
      key={'insert-slot-' + index}
      type="button"
      onClick={() => setActiveInsertIndex(index)}
      aria-label={'Set new node position ' + (index + 1)}
      aria-pressed={insertIndex === index}
      className={`col-span-full w-full min-h-[42px] rounded-xl border-2 border-dotted flex items-center justify-center gap-2 text-[10px] font-semibold transition-colors ${insertIndex === index ? 'border-amber-400 bg-amber-400/10 text-amber-200' : 'border-white/15 text-slate-500 hover:border-amber-400/50 hover:text-slate-300'}`}
    >
      <Plus className="w-3.5 h-3.5" />
      {insertIndex === index ? 'New nodes will be added here' : 'Select insertion position'}
    </button>
  );
  const sourceOptions = nodes.filter((node) => node.type !== 'output').flatMap((node) =>
    outputs[node.type].map((socket) => ({ value: node.id + '::' + socket.id, label: node.name + ' · ' + socket.label }))
  );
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
          <div className="text-[10px] font-bold tracking-[0.16em] text-slate-500 uppercase mb-3">Add Node</div>
          {groups.map((group) => (
            <section key={group.title} className="mb-3">
              <div className="text-[10px] text-slate-500 uppercase tracking-wider mb-1.5">{group.title}</div>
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
          <label className="min-h-[43px] rounded-lg px-2.5 py-2 bg-sky-500/10 border border-sky-400/20 text-sky-200 text-[11px] font-semibold flex items-center gap-2 cursor-pointer">
            <ImagePlus className="w-4 h-4" /> Import Image Data Block
            <input type="file" accept="image/*" className="hidden" onChange={(e) => { const file = e.target.files?.[0]; if (file) addImage(file); e.currentTarget.value = ''; }} />
          </label>
        </aside>

        <main className="flex-1 min-h-0 overflow-auto p-3 sm:p-5">
          {!object ? <div className="text-sm text-slate-400">Pilih objek untuk mulai mengedit material.</div> : (
            <>
              <div className="flex items-center justify-between gap-3 mb-4">
                <div><div className="text-sm font-semibold">{object.name}</div><div className="text-[10px] text-slate-500">{nodes.length} nodes · {links.length} connections</div></div>
                <div className="text-[10px] text-emerald-300 flex items-center gap-1"><CircleDot className="w-3 h-3" /> Live preview</div>
              </div>
              <div className="grid grid-cols-1 xl:grid-cols-2 2xl:grid-cols-3 gap-3 items-start">
                {renderInsertSlot(0)}
                {nodes.map((node) => {
                  const nodeInputs = inputs[node.type] ?? [];
                  return (
                    <article key={node.id} className={`rounded-xl border bg-[#1b222c] shadow-lg overflow-hidden ${nodeColor[node.type]}`}>
                      <div className="px-3 py-2.5 bg-[#252e3a] flex items-center gap-2">
                        <button type="button" onClick={() => setCollapsedNodes((current) => current.includes(node.id) ? current.filter((id) => id !== node.id) : [...current, node.id])} aria-label={(collapsedNodes.includes(node.id) ? 'Expand ' : 'Collapse ') + node.name} aria-expanded={!collapsedNodes.includes(node.id)} className="w-7 h-7 rounded-md hover:bg-white/5 text-slate-300 flex items-center justify-center shrink-0">{collapsedNodes.includes(node.id) ? <ChevronRight className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}</button>
                        <Box className="w-3.5 h-3.5 text-slate-300" />
                        <span className="text-xs font-bold flex-1 truncate">{node.name}</span>
                        <span className="text-[9px] uppercase tracking-wider text-slate-500">{node.type}</span>
                        {node.type !== 'output' && <button type="button" onClick={() => removeNode(node)} aria-label={'Remove ' + node.name} className="w-7 h-7 rounded-md hover:bg-red-500/15 text-slate-500 hover:text-red-300 flex items-center justify-center"><Trash2 className="w-3.5 h-3.5" /></button>}
                      </div>
                      {!collapsedNodes.includes(node.id) && <div className="p-3 grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)] gap-3">
                        <div className="min-w-0 space-y-2">
                          <div className="text-[9px] uppercase tracking-wider text-slate-500 flex items-center gap-1"><ArrowDownUp className="w-3 h-3" /> Inputs</div>
                          {nodeInputs.length === 0 ? <div className="text-[10px] text-slate-600">No inputs</div> : nodeInputs.map((socket) => {
                            const link = getLink(node, socket.id);
                            const selected = link ? link.fromNodeId + '::' + link.fromSocket : '';
                            return <div key={socket.id} className="space-y-1">
                              <div className="flex items-center gap-1.5"><span className="w-2 h-2 rounded-full bg-sky-300 shrink-0" /><span className="text-[10px] text-slate-300">{socket.label}</span></div>
                              <select aria-label={node.name + ' ' + socket.label + ' connection'} value={selected} onChange={(e) => connect(node, socket.id, e.target.value)} className="w-full min-h-[32px] bg-[#111720] border border-white/10 rounded-md px-1.5 text-[9px] text-slate-300">
                                <option value="">Default / not connected</option>
                                {sourceOptions.filter((option) => !option.value.startsWith(node.id + '::')).map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
                              </select>
                              {renderDefault(node, socket)}
                            </div>;
                          })}
                          {node.type === 'value' && <label className="flex items-center justify-between gap-2 text-[10px] text-slate-400">Value<input aria-label="Value output" type="number" step="0.01" value={node.value ?? 0.5} onChange={(e) => setNode(node, { value: Number(e.target.value) })} className="w-[76px] bg-[#111720] border border-white/10 rounded-md px-2 py-1 text-[11px] text-slate-200" /></label>}
                          {node.type === 'solidColor' && <label className="flex items-center justify-between gap-2 text-[10px] text-slate-400">Color<input aria-label="RGB color" type="color" value={node.color ?? '#cbd5e1'} onChange={(e) => setNode(node, { color: e.target.value })} className="w-10 h-8 bg-transparent" /></label>}
                          {node.type === 'imageTexture' && <div className="flex items-center gap-2">{node.imageDataUrl ? <img src={node.imageDataUrl} alt={node.imageName ?? node.name} className="w-10 h-10 object-cover rounded-md" /> : <ImagePlus className="w-7 h-7 text-sky-300" />}<span className="text-[9px] text-slate-400 break-all">{node.imageName ?? 'No image'}</span></div>}
                          {node.type === 'math' && <select aria-label="Math operation" value={node.operation ?? 'multiply'} onChange={(e) => setNode(node, { operation: e.target.value as MaterialNode['operation'] })} className="w-full bg-[#111720] rounded-md p-1.5 text-[10px]"><option value="add">Add</option><option value="subtract">Subtract</option><option value="multiply">Multiply</option><option value="divide">Divide</option></select>}
                        </div>
                        <div className="min-w-0 space-y-2 border-l border-white/5 pl-2">
                          <div className="text-[9px] uppercase tracking-wider text-slate-500 flex items-center gap-1"><Cable className="w-3 h-3" /> Outputs</div>
                          {(outputs[node.type] ?? []).map((socket) => <div key={socket.id} className="flex items-center justify-end gap-1.5"><span className="text-[10px] text-slate-300 text-right">{socket.label}</span><span className="w-2 h-2 rounded-full bg-amber-300 shrink-0" /></div>)}
                          {outputs[node.type].length === 0 && <span className="text-[10px] text-slate-600">No outputs</span>}
                          {node.type === 'imageTexture' && <span className="block text-[9px] text-slate-500">Color + Alpha</span>}
                        </div>
                      </div>}
                    </article>
                  );
                }).flatMap((nodeElement, index) => [nodeElement, renderInsertSlot(index + 1)])}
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
