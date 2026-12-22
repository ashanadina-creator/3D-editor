import React, { useState } from 'react';
import { Copy, Plus, Trash2, Waves } from 'lucide-react';
import type { SceneObject } from '../engine/types';
import {
  createShapeKey,
  duplicateShapeKey,
  removeShapeKey,
  renameShapeKey,
  setActiveShapeKey,
  updateShapeKey,
} from '../engine/shapeKeys';

interface ShapeKeysPanelProps {
  object: SceneObject | undefined;
  onUpdateObject: (id: string, patch: Partial<SceneObject>) => void;
  sceneAnimTime: number;
  onKeyframeShapeKey: (objectId: string, shapeKeyId: string, value: number) => void;
}

export const ShapeKeysPanel: React.FC<ShapeKeysPanelProps> = ({ object, onUpdateObject, sceneAnimTime, onKeyframeShapeKey }) => {
  const mesh = object?.mesh;
  const keys = mesh?.shapeKeys ?? [];
  const activeKey = keys.find((key) => key.id === mesh?.activeShapeKeyId) ?? null;
  const [draftValue, setDraftValue] = useState<number | null>(null);
  const [renameDraft, setRenameDraft] = useState('');

  const applyMesh = (nextMesh: typeof mesh) => {
    if (object && nextMesh) onUpdateObject(object.id, { mesh: nextMesh });
  };
  const commitValue = (value: number) => {
    if (!mesh || !activeKey) return;
    applyMesh(updateShapeKey(mesh, activeKey.id, { value }));
    setDraftValue(null);
  };

  if (!object || !mesh) {
    return <div className="mx-auto max-w-3xl p-4 text-center text-xs text-slate-400">Pilih objek mesh untuk mengelola Shape Keys.</div>;
  }

  return (
    <div className="mx-auto max-w-3xl space-y-3">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <Waves className="w-4 h-4 text-amber-300 shrink-0" />
          <div className="min-w-0">
            <div className="text-xs font-semibold text-slate-100">Shape Keys</div>
            <div className="text-[10px] text-slate-400">{object.name} · {keys.length} key</div>
          </div>
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          <button type="button" onClick={() => applyMesh(createShapeKey(mesh, 'Key'))}
            className="min-h-[40px] px-3 rounded-lg bg-amber-500/15 border border-amber-400/40 text-amber-200 text-xs font-semibold flex items-center gap-1.5">
            <Plus className="w-3.5 h-3.5" /> Tambah
          </button>
          <button type="button" disabled={!activeKey} onClick={() => activeKey && applyMesh(duplicateShapeKey(mesh, activeKey.id))}
            className="min-h-[40px] w-10 rounded-lg bg-[#222630] border border-white/10 text-slate-300 flex items-center justify-center disabled:opacity-40" aria-label="Duplikat Shape Key">
            <Copy className="w-4 h-4" />
          </button>
          <button type="button" disabled={!activeKey} onClick={() => activeKey && applyMesh(removeShapeKey(mesh, activeKey.id))}
            className="min-h-[40px] w-10 rounded-lg bg-[#222630] border border-white/10 text-red-300 flex items-center justify-center disabled:opacity-40" aria-label="Hapus Shape Key">
            <Trash2 className="w-4 h-4" />
          </button>
        </div>
      </div>

      <div className="rounded-xl border border-white/10 bg-[#12161d] p-2 space-y-1">
        <div className="flex items-center gap-2 px-2 py-1.5 text-xs text-slate-400">
          <span className="flex-1">Basis</span>
          <span className="text-[10px]">Bentuk dasar mesh</span>
        </div>
        {keys.length === 0 && <div className="px-2 py-3 text-center text-[11px] text-slate-500">Belum ada Shape Key. Tambahkan key untuk membuat variasi bentuk.</div>}
        {keys.map((key, index) => (
          <button key={key.id} type="button" onClick={() => { applyMesh(setActiveShapeKey(mesh, key.id)); setDraftValue(null); }}
            aria-pressed={mesh.activeShapeKeyId === key.id}
            className={`w-full min-h-[42px] px-3 rounded-lg border flex items-center gap-2 text-left text-xs transition-colors ${mesh.activeShapeKeyId === key.id ? 'bg-amber-500/15 border-amber-400/50 text-amber-100' : 'bg-[#202530] border-white/5 text-slate-300'}`}>
            <span className="w-5 text-[10px] text-slate-500">{index + 1}</span>
            <span className="flex-1 truncate">{key.name}</span>
            <span className="text-[10px] tabular-nums text-slate-400">{Math.round(key.value * 100)}%</span>
            {key.mute && <span className="text-[9px] text-amber-300">MUTED</span>}
          </button>
        ))}
      </div>

      {activeKey && (
        <div className="rounded-xl border border-white/10 bg-[#222630] p-3 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <label className="text-[10px] uppercase tracking-wide font-semibold text-slate-400">Nama Shape Key</label>
            <button type="button" onClick={() => applyMesh(updateShapeKey(mesh, activeKey.id, { mute: !activeKey.mute }))}
              aria-pressed={activeKey.mute}
              className={`min-h-[34px] px-3 rounded-lg border text-[10px] font-semibold ${activeKey.mute ? 'bg-amber-500/15 border-amber-400/40 text-amber-200' : 'bg-[#171b23] border-white/10 text-slate-300'}`}>
              {activeKey.mute ? 'Muted' : 'Mute'}
            </button>
          </div>
          <input value={renameDraft || activeKey.name} onFocus={() => setRenameDraft(activeKey.name)}
            onChange={(event) => setRenameDraft(event.target.value)}
            onBlur={() => { if (renameDraft.trim() && renameDraft !== activeKey.name) applyMesh(renameShapeKey(mesh, activeKey.id, renameDraft)); setRenameDraft(''); }}
            onKeyDown={(event) => { if (event.key === 'Enter') event.currentTarget.blur(); }}
            aria-label="Nama Shape Key" className="w-full min-h-[40px] rounded-lg bg-[#171b23] border border-white/10 px-3 text-xs text-slate-100 outline-none focus:border-amber-400/50" />

          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <label className="text-xs font-semibold text-slate-200">Value</label>
              <span className="text-xs font-mono tabular-nums text-amber-200">{(draftValue ?? activeKey.value).toFixed(3)}</span>
            </div>
            <input type="range" min={activeKey.sliderMin} max={activeKey.sliderMax} step="0.001"
              value={draftValue ?? activeKey.value} onChange={(event) => setDraftValue(Number(event.target.value))}
              onPointerUp={(event) => commitValue(Number(event.currentTarget.value))}
              onKeyUp={(event) => commitValue(Number(event.currentTarget.value))}
              className="w-full touch-slider accent-amber-400" />
            <button type="button" onClick={() => onKeyframeShapeKey(object.id, activeKey.id, draftValue ?? activeKey.value)}
              className="w-full min-h-[38px] rounded-lg bg-cyan-500/10 border border-cyan-400/30 text-cyan-200 text-[11px] font-semibold">
              Simpan Keyframe · {sceneAnimTime.toFixed(2)}s
            </button>
            <div className="grid grid-cols-2 gap-2">
              <label className="text-[10px] text-slate-400 space-y-1">Min
                <input type="number" step="0.1" value={activeKey.sliderMin}
                  onChange={(event) => applyMesh(updateShapeKey(mesh, activeKey.id, { sliderMin: Number(event.target.value) }))}
                  className="w-full min-h-[36px] rounded-lg bg-[#171b23] border border-white/10 px-2 text-xs text-slate-100" />
              </label>
              <label className="text-[10px] text-slate-400 space-y-1">Max
                <input type="number" step="0.1" value={activeKey.sliderMax}
                  onChange={(event) => applyMesh(updateShapeKey(mesh, activeKey.id, { sliderMax: Number(event.target.value) }))}
                  className="w-full min-h-[36px] rounded-lg bg-[#171b23] border border-white/10 px-2 text-xs text-slate-100" />
              </label>
            </div>
          </div>

          <label className="block space-y-1.5">
            <span className="text-xs font-semibold text-slate-200">Vertex Group Mask</span>
            <select value={activeKey.vertexGroupId ?? ''} onChange={(event) => applyMesh(updateShapeKey(mesh, activeKey.id, { vertexGroupId: event.target.value || null }))}
              className="w-full min-h-[40px] rounded-lg bg-[#171b23] border border-white/10 px-3 text-xs text-slate-100">
              <option value="">None — seluruh vertex</option>
              {(object.vertexGroups ?? []).filter((group) => !group.isDefault).map((group) => <option key={group.id} value={group.id}>{group.name}</option>)}
            </select>
          </label>
          <p className="text-[10px] leading-relaxed text-slate-500">Edit vertex pada Edit Mode untuk membentuk key aktif. Value mengatur pengaruhnya di Object Mode.</p>
        </div>
      )}
    </div>
  );
};
