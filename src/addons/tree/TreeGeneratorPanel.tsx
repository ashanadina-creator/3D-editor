import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Database,
  Plus,
  RefreshCw,
  Shuffle,
  Trash2,
  TreePine,
} from 'lucide-react';
import { AnimatableColor, AnimatableSlider } from '../../components/AnimatableValue';
import { useDataBlockActions, useDataBlocks } from '../../engine/dataBlocks';
import { createTreeMaterialGraph } from '../../engine/materialGraph';
import { EditorAddonContext } from '../types';
import {
  buildTreeMeshData,
  createPresetTreeDoc,
  normalizeTreeDoc,
  TREE_PRESETS,
  TreeDocument,
  TreeLeafStyle,
  TreeParams,
  TreeSpeciesId,
} from './treeEngine';

interface TreeGeneratorPanelProps {
  ctx: EditorAddonContext;
}

export const TreeGeneratorPanel: React.FC<TreeGeneratorPanelProps> = ({ ctx }) => {
  const dataBlockActions = useDataBlockActions();
  const allBlocks = useDataBlocks();
  const savedTreeBlocks = useMemo(
    () => allBlocks.filter((b) => b.type === 'tree'),
    [allBlocks]
  );

  const [doc, setDoc] = useState<TreeDocument>(() =>
    normalizeTreeDoc(ctx.getSettings<{ activeTree?: TreeDocument }>()?.activeTree)
  );
  const [subTab, setSubTab] = useState<'shape' | 'foliage' | 'style' | 'blocks'>('shape');

  const docRef = useRef(doc);
  docRef.current = doc;

  useEffect(() => {
    const t = window.setTimeout(() => {
      ctx.setSettings({ activeTree: doc });
    }, 260);
    return () => window.clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [doc]);

  const updateParam = useCallback(<K extends keyof TreeParams>(key: K, value: TreeParams[K]) => {
    setDoc((prev) => ({
      ...prev,
      params: {
        ...prev.params,
        [key]: value,
      },
    }));
  }, []);

  const handleLoadPreset = useCallback(
    (species: TreeSpeciesId) => {
      setDoc((prev) => {
        const next = createPresetTreeDoc(species, prev.params.seed);
        return {
          ...next,
          linkedObjectId: prev.linkedObjectId,
        };
      });
      const label = TREE_PRESETS.find((p) => p.id === species)?.label ?? species;
      ctx.notify(`Preset pohon "${label}" dimuat`);
    },
    [ctx]
  );

  const handleShuffleSeed = useCallback(() => {
    const nextSeed = Math.floor(Math.random() * 99999) + 1;
    setDoc((prev) => ({
      ...prev,
      params: {
        ...prev.params,
        seed: nextSeed,
      },
    }));
  }, []);

  const commitTreeToScene = useCallback(
    (mode: 'new' | 'update', resetMaterial = false) => {
      const current = docRef.current;
      const mesh = buildTreeMeshData(current);

      const linkedExists =
        mode === 'update' &&
        current.linkedObjectId &&
        ctx.objects.some((o) => o.id === current.linkedObjectId);

      const targetId =
        linkedExists
          ? current.linkedObjectId
          : mode === 'update' && ctx.selectedObject?.name.toLowerCase().includes('tree')
          ? ctx.selectedObject.id
          : undefined;

      const attachGraph = !targetId || resetMaterial;
      const materialGraph = attachGraph
        ? createTreeMaterialGraph({
            barkDark: current.params.barkDark,
            barkLight: current.params.barkLight,
            leafDark: current.params.leafDark,
            leafMid: current.params.leafMid,
            leafTip: current.params.leafTip,
          })
        : undefined;

      const createdId = ctx.createOrUpdateObject({
        targetObjectId: targetId,
        name: targetId
          ? ctx.objects.find((o) => o.id === targetId)?.name || current.name
          : current.name,
        mesh,
        color: '#ffffff',
        roughness: 0.84,
        metalness: 0,
        smoothShading: false,
        textureDataUrl: undefined,
        ...(materialGraph
          ? {
              materialNodes: materialGraph.materialNodes,
              materialLinks: materialGraph.materialLinks,
            }
          : {}),
        selectAfter: true,
        toastMessage: targetId
          ? resetMaterial
            ? `Pohon & Material "${current.name}" diperbarui`
            : `Mesh pohon "${current.name}" diperbarui`
          : `Pohon "${current.name}" ditambahkan ke scene`,
      });

      const updatedDoc: TreeDocument = {
        ...current,
        linkedObjectId: createdId,
      };
      setDoc(updatedDoc);
      ctx.setSettings({ activeTree: updatedDoc });
    },
    [ctx]
  );

  const handleSaveDataBlock = useCallback(async () => {
    const id = doc.id || `tree-${Date.now()}`;
    const saved: TreeDocument = { ...doc, id };
    await dataBlockActions.upsert({
      id,
      name: saved.name,
      type: 'tree',
      data: saved,
    });
    setDoc(saved);
    ctx.notify(`Preset pohon "${saved.name}" disimpan ke Data-Blocks`);
  }, [doc, dataBlockActions, ctx]);

  const handleLoadDataBlock = useCallback(
    (blockId: string, name: string, rawData: unknown) => {
      const loaded = normalizeTreeDoc(rawData);
      setDoc({ ...loaded, id: blockId, name });
      ctx.notify(`Preset pohon "${name}" dimuat`);
    },
    [ctx]
  );

  const p = doc.params;
  const animPrefix = `addon:tree:${doc.id}`;
  const hasLinked = Boolean(
    doc.linkedObjectId && ctx.objects.some((o) => o.id === doc.linkedObjectId)
  );

  return (
    <div className="space-y-3">
      {/* Header + species title */}
      <div className="flex items-center gap-2">
        <div className="w-8 h-8 rounded-lg bg-emerald-500/15 border border-emerald-400/30 text-emerald-300 flex items-center justify-center shrink-0">
          <TreePine className="w-4 h-4" />
        </div>
        <div className="min-w-0 flex-1">
          <input
            aria-label="Nama pohon"
            value={doc.name}
            onChange={(e) => setDoc((prev) => ({ ...prev, name: e.target.value }))}
            className="w-full bg-[#151a22] border border-white/10 rounded-lg px-2 py-1 text-xs font-semibold text-slate-100"
          />
        </div>
        <button
          type="button"
          onClick={handleShuffleSeed}
          title="Acak bentuk pohon"
          className="min-h-[34px] px-2.5 rounded-lg bg-[#232a36] hover:bg-[#2d3646] border border-white/10 text-emerald-200 text-[10px] font-semibold flex items-center gap-1 shrink-0"
        >
          <Shuffle className="w-3.5 h-3.5" />
          <span className="font-mono-num">#{p.seed % 1000}</span>
        </button>
      </div>

      {/* Species preset carousel */}
      <div className="flex gap-1.5 overflow-x-auto pb-1 [scrollbar-width:thin]">
        {TREE_PRESETS.map((preset) => {
          const active = p.species === preset.id;
          return (
            <button
              key={preset.id}
              type="button"
              onClick={() => handleLoadPreset(preset.id)}
              className={`shrink-0 rounded-xl border px-2.5 py-2 text-left transition-colors min-w-[110px] ${
                active
                  ? 'bg-emerald-500/20 border-emerald-400/50 text-emerald-100'
                  : 'bg-[#1c222d] border-white/10 text-slate-300 hover:bg-[#242c3a]'
              }`}
            >
              <div className="flex items-center gap-1.5">
                <span
                  className="w-2.5 h-2.5 rounded-full shrink-0"
                  style={{ backgroundColor: preset.swatch }}
                />
                <span className="text-[11px] font-semibold truncate">{preset.label}</span>
              </div>
              <span className="block text-[9px] text-slate-400 mt-0.5 line-clamp-1">
                {preset.desc}
              </span>
            </button>
          );
        })}
      </div>

      {/* Sub-tabs */}
      <div className="grid grid-cols-4 gap-1 bg-[#151a22] p-1 rounded-xl border border-white/10">
        {(
          [
            { id: 'shape', label: 'Batang' },
            { id: 'foliage', label: 'Cabang/Daun' },
            { id: 'style', label: 'Warna' },
            { id: 'blocks', label: `Preset (${savedTreeBlocks.length})` },
          ] as const
        ).map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setSubTab(tab.id)}
            className={`min-h-[32px] rounded-lg text-[10px] font-semibold transition-colors truncate px-1 ${
              subTab === tab.id
                ? 'bg-emerald-500 text-slate-950'
                : 'text-slate-300 hover:bg-white/5'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* Tab content */}
      {subTab === 'shape' && (
        <div className="rounded-xl border border-white/10 bg-[#1a202a] p-3 space-y-2.5">
          <AnimatableSlider
            id={`${animPrefix}.height`}
            label="Tinggi"
            value={p.height}
            min={1.8}
            max={7.5}
            step={0.1}
            onChangeLive={(v) => updateParam('height', v)}
            formatValue={(v) => `${v.toFixed(1)}m`}
            labelWidthClass="w-16"
            valueWidthClass="w-11"
          />
          <AnimatableSlider
            id={`${animPrefix}.trunkRadius`}
            label="Tebal"
            value={p.trunkRadius}
            min={0.08}
            max={0.5}
            step={0.01}
            onChangeLive={(v) => updateParam('trunkRadius', v)}
            labelWidthClass="w-16"
            valueWidthClass="w-11"
          />
          <AnimatableSlider
            id={`${animPrefix}.rootFlare`}
            label="Akar"
            value={p.rootFlare}
            min={0}
            max={1.2}
            step={0.05}
            onChangeLive={(v) => updateParam('rootFlare', v)}
            labelWidthClass="w-16"
            valueWidthClass="w-11"
          />
          <AnimatableSlider
            id={`${animPrefix}.bend`}
            label="Lengkung"
            value={p.bend}
            min={0}
            max={1.0}
            step={0.02}
            onChangeLive={(v) => updateParam('bend', v)}
            labelWidthClass="w-16"
            valueWidthClass="w-11"
          />
          <AnimatableSlider
            id={`${animPrefix}.twist`}
            label="Twist"
            value={p.twist}
            min={0}
            max={1.2}
            step={0.02}
            onChangeLive={(v) => updateParam('twist', v)}
            labelWidthClass="w-16"
            valueWidthClass="w-11"
          />
          <AnimatableSlider
            id={`${animPrefix}.radialSegments`}
            label="Segmen"
            value={p.radialSegments}
            min={5}
            max={10}
            step={1}
            onChangeLive={(v) => updateParam('radialSegments', Math.round(v))}
            formatValue={(v) => `${Math.round(v)}`}
            labelWidthClass="w-16"
            valueWidthClass="w-11"
          />
        </div>
      )}

      {subTab === 'foliage' && (
        <div className="rounded-xl border border-white/10 bg-[#1a202a] p-3 space-y-2.5">
          {p.species !== 'pine_conifer' && (
            <div className="grid grid-cols-2 gap-1.5 pb-1">
              {(
                [
                  { id: 'clusters', label: 'Cluster Puff (Stylized)' },
                  { id: 'cards', label: 'Kartu Daun (Airy)' },
                ] as { id: TreeLeafStyle; label: string }[]
              ).map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => updateParam('leafStyle', item.id)}
                  className={`min-h-[32px] rounded-lg border text-[10px] font-semibold ${
                    p.leafStyle === item.id
                      ? 'bg-emerald-500/25 border-emerald-400/50 text-emerald-100'
                      : 'bg-[#121720] border-white/10 text-slate-400'
                  }`}
                >
                  {item.label}
                </button>
              ))}
            </div>
          )}

          {p.species !== 'pine_conifer' && (
            <AnimatableSlider
              id={`${animPrefix}.branchLevels`}
              label="Level"
              value={p.branchLevels}
              min={1}
              max={3}
              step={1}
              onChangeLive={(v) => updateParam('branchLevels', Math.round(v))}
              formatValue={(v) => `${Math.round(v)}`}
              labelWidthClass="w-16"
              valueWidthClass="w-11"
            />
          )}
          <AnimatableSlider
            id={`${animPrefix}.branchCount`}
            label={p.species === 'pine_conifer' ? 'Tingkat' : 'Cabang'}
            value={p.branchCount}
            min={2}
            max={8}
            step={1}
            onChangeLive={(v) => updateParam('branchCount', Math.round(v))}
            formatValue={(v) => `${Math.round(v)}`}
            labelWidthClass="w-16"
            valueWidthClass="w-11"
          />
          {p.species !== 'pine_conifer' && (
            <>
              <AnimatableSlider
                id={`${animPrefix}.branchSpreadDeg`}
                label="Sebaran"
                value={p.branchSpreadDeg}
                min={20}
                max={85}
                step={1}
                onChangeLive={(v) => updateParam('branchSpreadDeg', v)}
                formatValue={(v) => `${Math.round(v)}°`}
                labelWidthClass="w-16"
                valueWidthClass="w-11"
              />
              <AnimatableSlider
                id={`${animPrefix}.branchUpward`}
                label="Arah Atas"
                value={p.branchUpward}
                min={-0.3}
                max={1}
                step={0.05}
                onChangeLive={(v) => updateParam('branchUpward', v)}
                labelWidthClass="w-16"
                valueWidthClass="w-11"
              />
            </>
          )}
          <AnimatableSlider
            id={`${animPrefix}.leafDensity`}
            label="Kepadatan"
            value={p.leafDensity}
            min={0.5}
            max={2}
            step={0.05}
            onChangeLive={(v) => updateParam('leafDensity', v)}
            labelWidthClass="w-16"
            valueWidthClass="w-11"
          />
          <AnimatableSlider
            id={`${animPrefix}.leafSize`}
            label="Uk. Daun"
            value={p.leafSize}
            min={0.3}
            max={1.3}
            step={0.02}
            onChangeLive={(v) => updateParam('leafSize', v)}
            labelWidthClass="w-16"
            valueWidthClass="w-11"
          />
        </div>
      )}

      {subTab === 'style' && (
        <div className="rounded-xl border border-white/10 bg-[#1a202a] p-3 space-y-2">
          <p className="text-[10px] text-slate-400 leading-snug">
            Batang dan daun diwarnai otomatis lewat <span className="text-emerald-300 font-semibold">Material Nodes</span> (tanpa membuat gambar PNG baru).
          </p>
          <AnimatableColor
            id={`${animPrefix}.barkDark`}
            label="Batang Gelap"
            value={p.barkDark}
            onChange={(c) => updateParam('barkDark', c)}
            labelWidthClass="w-24"
          />
          <AnimatableColor
            id={`${animPrefix}.barkLight`}
            label="Batang Terang"
            value={p.barkLight}
            onChange={(c) => updateParam('barkLight', c)}
            labelWidthClass="w-24"
          />
          <AnimatableColor
            id={`${animPrefix}.leafDark`}
            label="Daun Gelap"
            value={p.leafDark}
            onChange={(c) => updateParam('leafDark', c)}
            labelWidthClass="w-24"
          />
          <AnimatableColor
            id={`${animPrefix}.leafMid`}
            label="Daun Tengah"
            value={p.leafMid}
            onChange={(c) => updateParam('leafMid', c)}
            labelWidthClass="w-24"
          />
          <AnimatableColor
            id={`${animPrefix}.leafTip`}
            label="Ujung Cahaya"
            value={p.leafTip}
            onChange={(c) => updateParam('leafTip', c)}
            labelWidthClass="w-24"
          />
          {hasLinked && (
            <button
              type="button"
              onClick={() => commitTreeToScene('update', true)}
              className="w-full min-h-[34px] mt-1 rounded-lg bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-400/35 text-emerald-100 text-[10px] font-semibold"
            >
              Terapkan Ulang Warna ke Material Node
            </button>
          )}
        </div>
      )}

      {subTab === 'blocks' && (
        <div className="rounded-xl border border-white/10 bg-[#1a202a] p-3 space-y-2">
          <button
            type="button"
            onClick={() => void handleSaveDataBlock()}
            className="w-full min-h-[36px] rounded-lg bg-sky-500/20 hover:bg-sky-500/30 border border-sky-400/35 text-sky-100 text-[11px] font-semibold flex items-center justify-center gap-1.5"
          >
            <Database className="w-3.5 h-3.5" />
            Simpan ke Data-Blocks
          </button>
          {savedTreeBlocks.length === 0 ? (
            <p className="text-[10px] text-slate-500 text-center py-2">
              Belum ada preset pohon tersimpan.
            </p>
          ) : (
            <div className="space-y-1.5">
              {savedTreeBlocks.map((b) => (
                <div
                  key={b.id}
                  className="flex items-center gap-2 rounded-lg bg-[#141922] border border-white/10 px-2.5 py-1.5"
                >
                  <TreePine className="w-3.5 h-3.5 text-emerald-300 shrink-0" />
                  <span className="text-[11px] text-slate-200 truncate flex-1">{b.name}</span>
                  <button
                    type="button"
                    onClick={() => handleLoadDataBlock(b.id, b.name, b.data)}
                    className="min-h-[28px] px-2 rounded bg-emerald-500/20 text-emerald-200 text-[10px] font-semibold"
                  >
                    Muat
                  </button>
                  <button
                    type="button"
                    onClick={() => void dataBlockActions.remove(b.id)}
                    aria-label={`Hapus ${b.name}`}
                    className="w-7 h-7 rounded hover:bg-red-500/20 text-slate-400 hover:text-red-300 flex items-center justify-center"
                  >
                    <Trash2 className="w-3 h-3" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Action buttons */}
      <div className="flex gap-2">
        {hasLinked && (
          <button
            type="button"
            onClick={() => commitTreeToScene('update', false)}
            className="flex-1 min-h-[40px] rounded-xl bg-[#252d3b] hover:bg-[#303a4c] border border-white/10 text-slate-100 text-xs font-semibold flex items-center justify-center gap-1.5"
          >
            <RefreshCw className="w-3.5 h-3.5 text-emerald-300" />
            Update Mesh
          </button>
        )}
        <button
          type="button"
          onClick={() => commitTreeToScene('new', true)}
          className="flex-1 min-h-[40px] rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-bold flex items-center justify-center gap-1.5"
        >
          <Plus className="w-4 h-4" />
          {hasLinked ? 'Tambah Pohon Baru' : 'Buat Pohon di Scene'}
        </button>
      </div>
    </div>
  );
};
