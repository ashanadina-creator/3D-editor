import React from 'react';
import { ImagePlus, Link2, Palette, Plus, Trash2, Workflow } from 'lucide-react';
import { createDefaultMaterialGraph, getMaterialColorInput } from '../engine/materialGraph';
import { MaterialLink, MaterialNode, SceneObject } from '../engine/types';

interface MaterialNodeEditorProps {
  object: SceneObject;
  onUpdate: (patch: Partial<SceneObject>) => void;
}

export const MaterialNodeEditor: React.FC<MaterialNodeEditorProps> = ({ object, onUpdate }) => {
  const fallback = createDefaultMaterialGraph(object.color);
  const nodes = object.materialNodes?.length ? object.materialNodes : fallback.materialNodes;
  const links = object.materialLinks ?? fallback.materialLinks;
  const diffuse = nodes.find((node) => node.type === 'diffuse') ?? fallback.materialNodes[1];
  const output = nodes.find((node) => node.type === 'output') ?? fallback.materialNodes[2];
  const input = getMaterialColorInput(nodes, links);
  const updateGraph = (nextNodes: MaterialNode[], nextLinks: MaterialLink[]) =>
    onUpdate({ materialNodes: nextNodes, materialLinks: nextLinks });
  const connect = (source: MaterialNode) => {
    updateGraph(nodes, [
      ...links.filter((link) => !(link.toNodeId === diffuse.id && link.toSocket === 'color')),
      { id: 'color-link-' + Date.now(), fromNodeId: source.id, fromSocket: source.type === 'imageTexture' ? 'color' : 'color', toNodeId: diffuse.id, toSocket: 'color' },
    ]);
  };
  const addColor = () => {
    const node: MaterialNode = { id: 'color-' + Date.now(), type: 'solidColor', name: 'Solid Color', color: '#cbd5e1' };
    const nextNodes = [...nodes.filter((item) => item.type !== 'output' && item.type !== 'diffuse'), node, diffuse, output];
    const nextLinks = [
      ...links.filter((link) => !(link.toNodeId === diffuse.id && link.toSocket === 'color')),
      { id: 'color-link-' + Date.now(), fromNodeId: node.id, fromSocket: 'color', toNodeId: diffuse.id, toSocket: 'color' },
    ];
    updateGraph(nextNodes, nextLinks);
  };
  const addImage = (file: File) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result !== 'string') return;
      const node: MaterialNode = {
        id: 'image-' + Date.now(),
        type: 'imageTexture',
        name: file.name || 'Image Texture',
        imageName: file.name || 'Image Texture',
        imageDataUrl: reader.result,
      };
      const nextNodes = [...nodes.filter((item) => item.type !== 'output' && item.type !== 'diffuse'), node, diffuse, output];
      const nextLinks = [
        ...links.filter((link) => !(link.toNodeId === diffuse.id && link.toSocket === 'color')),
        { id: 'image-link-' + Date.now(), fromNodeId: node.id, fromSocket: 'color', toNodeId: diffuse.id, toSocket: 'color' },
      ];
      updateGraph(nextNodes, nextLinks);
    };
    reader.readAsDataURL(file);
  };
  const removeInput = (nodeId: string) => {
    updateGraph(nodes.filter((node) => node.id !== nodeId), links.filter((link) => link.fromNodeId !== nodeId && link.toNodeId !== nodeId));
  };
  const setNodeColor = (node: MaterialNode, color: string) => {
    const next = nodes.map((item) => item.id === node.id ? { ...item, color } : item);
    updateGraph(next, links);
  };
  const inputNodes = nodes.filter((node) => node.type === 'solidColor' || node.type === 'imageTexture');

  return (
    <div className="w-full space-y-3">
      <div className="flex items-center justify-between gap-2">
        <div>
          <div className="text-sm font-semibold text-slate-100 flex items-center gap-2"><Workflow className="w-4 h-4 text-amber-300" /> Material Nodes</div>
          <div className="text-[11px] text-slate-400">{object.name} · Diffuse surface graph</div>
        </div>
        <span className="text-[10px] rounded-md px-2 py-1 bg-emerald-500/10 text-emerald-300">Live</span>
      </div>

      <div className="flex flex-wrap gap-2">
        <button type="button" onClick={addColor} className="min-h-[40px] px-3 rounded-lg bg-[#29303b] border border-white/10 text-xs text-slate-200 flex items-center gap-1.5"><Palette className="w-3.5 h-3.5" /> Add Color</button>
        <label className="min-h-[40px] px-3 rounded-lg bg-[#29303b] border border-white/10 text-xs text-slate-200 flex items-center gap-1.5 cursor-pointer"><ImagePlus className="w-3.5 h-3.5" /> Add Image<input type="file" accept="image/*" className="hidden" onChange={(event) => { const file = event.target.files?.[0]; if (file) addImage(file); event.currentTarget.value = ''; }} /></label>
      </div>

      <div className="grid grid-cols-1 gap-2">
        {inputNodes.map((node) => {
          const connected = input?.id === node.id;
          return (
            <div key={node.id} className={`rounded-xl border p-3 space-y-2 ${connected ? 'border-amber-400/60 bg-amber-500/5' : 'border-white/10 bg-[#202630]'}`}>
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  {node.type === 'solidColor' ? <Palette className="w-4 h-4 text-amber-300 shrink-0" /> : <ImagePlus className="w-4 h-4 text-sky-300 shrink-0" />}
                  <span className="text-xs font-semibold truncate">{node.name}</span>
                  {connected && <span className="text-[9px] text-emerald-300">CONNECTED</span>}
                </div>
                <button type="button" onClick={() => removeInput(node.id)} aria-label="Remove node" className="w-8 h-8 rounded-lg text-slate-400 hover:text-red-300 hover:bg-red-500/10 flex items-center justify-center"><Trash2 className="w-3.5 h-3.5" /></button>
              </div>
              {node.type === 'solidColor' && (
                <label className="flex items-center justify-between gap-3 text-xs text-slate-300">
                  <span>Color</span>
                  <input type="color" value={node.color ?? '#cbd5e1'} onChange={(event) => setNodeColor(node, event.target.value)} className="w-12 h-9 rounded bg-transparent border border-white/15" />
                </label>
              )}
              {node.type === 'imageTexture' && (
                <div className="flex items-center gap-3">
                  {node.imageDataUrl && <img src={node.imageDataUrl} alt={node.imageName ?? node.name} className="w-12 h-12 rounded-lg object-cover border border-white/10" />}
                  <div className="min-w-0"><div className="text-xs text-slate-200 truncate">{node.imageName ?? node.name}</div><div className="text-[10px] text-slate-500">Image data block</div></div>
                </div>
              )}
              <button type="button" disabled={connected} onClick={() => connect(node)} className="min-h-[36px] w-full rounded-lg bg-[#303947] disabled:opacity-50 text-[11px] font-semibold text-slate-200 flex items-center justify-center gap-1.5"><Link2 className="w-3.5 h-3.5" /> {connected ? 'Connected to Diffuse Color' : 'Connect to Diffuse Color'}</button>
            </div>
          );
        })}
      </div>

      <div className="flex flex-col items-center gap-1 py-1">
        <div className="h-5 w-px bg-amber-400/60" />
        <div className="w-full rounded-xl border border-amber-400/40 bg-[#2b2b2a] p-3">
          <div className="text-xs font-semibold text-amber-200">Diffuse Color</div>
          <div className="text-[10px] text-slate-400 mt-1">Color input: {input?.type === 'imageTexture' ? 'Image Texture' : input?.type === 'solidColor' ? 'Solid Color' : 'Default gray'}</div>
          <div className="mt-2 h-1 rounded-full bg-amber-400/70" />
        </div>
        <div className="h-5 w-px bg-emerald-400/60" />
        <div className="w-full rounded-xl border border-emerald-400/40 bg-[#202c2b] p-3">
          <div className="text-xs font-semibold text-emerald-200">Material Output</div>
          <div className="text-[10px] text-slate-400 mt-1">Surface ← Diffuse Color</div>
        </div>
      </div>
      <p className="text-[10px] text-slate-500">Hubungkan satu input warna ke Diffuse Color. Image Texture memakai UV objek; node yang tidak terhubung tidak memengaruhi material.</p>
    </div>
  );
};
