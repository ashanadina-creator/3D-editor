import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Database,
  GitBranch,
  Image as ImageIcon,
  Plus,
  RefreshCw,
  Shuffle,
  Sparkles,
  Trash2,
  TreePine,
  Upload,
} from 'lucide-react';
import { AnimatableColor, AnimatableSlider } from '../../components/AnimatableValue';
import { useGlobalLoading } from '../../components/GlobalLoadingOverlay';
import { useDataBlockActions, useDataBlocks, useImageDataBlocks } from '../../engine/dataBlocks';
import {
  createTreeGeometryNodeGraph,
  evaluateGeometryNodeGraphAsync,
} from '../../engine/geometryNodes';
import {
  createBarkMaterialGraph,
  createLeafCutoutMaterialGraph,
  createLeafProceduralMaterialGraph,
} from '../../engine/materialGraph';
import { computeMeshOrigin } from '../../engine/meshModifiers';
import { AddonObjectPayload, EditorAddonContext } from '../types';
import { TREE_ADDON_ID } from '../registry';
import {
  createPresetTreeDoc,
  generateSampleLeafTextureDataUrl,
  getSampleLeafBlockId,
  getSampleLeafBlockName,
  normalizeTreeDoc,
  TREE_PRESETS,
  TreeBranchJoinMode,
  TreeDocument,
  TreeLeafMaterialMode,
  TreeLeafStyle,
  TreeParams,
  TreeSpeciesId,
} from './treeEngine';

interface TreeGeneratorPanelProps {
  ctx: EditorAddonContext;
}

const CHECKER_STYLE: React.CSSProperties = {
  backgroundImage:
    'linear-gradient(45deg, #273040 25%, transparent 25%), linear-gradient(-45deg, #273040 25%, transparent 25%), linear-gradient(45deg, transparent 75%, #273040 75%), linear-gradient(-45deg, transparent 75%, #273040 75%)',
  backgroundSize: '12px 12px',
  backgroundPosition: '0 0, 0 6px, 6px -6px, -6px 0px',
  backgroundColor: '#171c26',
};

export const TreeGeneratorPanel: React.FC<TreeGeneratorPanelProps> = ({ ctx }) => {
  const { runWithLoading } = useGlobalLoading();
  const dataBlockActions = useDataBlockActions();
  const allBlocks = useDataBlocks();
  const [imageBlocks] = useImageDataBlocks();
  const uploadInputRef = useRef<HTMLInputElement | null>(null);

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

  /**
   * Generates or updates the species' built-in 512x512 transparent RGBA PNG leaf sprig
   * in a deterministic Image Data-Block (no duplicate spam on repeated clicks).
   */
  const ensureSampleLeafImage = useCallback(
    async (
      species: TreeSpeciesId,
      colors?: {
        barkDark?: string;
        leafDark?: string;
        leafMid?: string;
        leafTip?: string;
      },
      forceRegenerate = false
    ): Promise<{ id: string; name: string; dataUrl: string } | null> => {
      const id = getSampleLeafBlockId(species);
      const name = getSampleLeafBlockName(species);
      const existing = imageBlocks.find((img) => img.id === id);
      if (existing?.dataUrl && !forceRegenerate) {
        return { id: existing.id, name: existing.name, dataUrl: existing.dataUrl };
      }
      const dataUrl = generateSampleLeafTextureDataUrl(species, colors);
      if (!dataUrl) return null;
      await dataBlockActions.upsert({
        id,
        name,
        type: 'image',
        data: { dataUrl, width: 512, height: 512 },
      });
      return { id, name, dataUrl };
    },
    [dataBlockActions, imageBlocks]
  );

  const selectedLeafImage = useMemo(() => {
    const id = doc.params.leafImageBlockId;
    if (id) {
      const found = imageBlocks.find((img) => img.id === id);
      if (found) return found;
    }
    const sampleId = getSampleLeafBlockId(doc.params.species);
    return imageBlocks.find((img) => img.id === sampleId) ?? null;
  }, [doc.params.leafImageBlockId, doc.params.species, imageBlocks]);

  const handleLoadPreset = useCallback(
    (species: TreeSpeciesId) => {
      setDoc((prev) => {
        const next = createPresetTreeDoc(species, prev.params.seed);
        return {
          ...next,
          linkedObjectId: prev.linkedObjectId,
          linkedLeavesObjectId: prev.linkedLeavesObjectId,
          params: {
            ...next.params,
            leafMaterialMode: prev.params.leafMaterialMode,
            branchJoinMode: prev.params.branchJoinMode,
            leafImageBlockId:
              prev.params.leafMaterialMode === 'imageCutout'
                ? getSampleLeafBlockId(species)
                : prev.params.leafImageBlockId,
            leafStyle:
              prev.params.leafMaterialMode === 'imageCutout'
                ? 'cards'
                : next.params.leafStyle,
          },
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

  const handleSetLeafMaterialMode = useCallback(
    async (mode: TreeLeafMaterialMode) => {
      const cur = docRef.current;
      if (mode === 'imageCutout') {
        const sample = await ensureSampleLeafImage(cur.params.species, {
          barkDark: cur.params.barkDark,
          leafDark: cur.params.leafDark,
          leafMid: cur.params.leafMid,
          leafTip: cur.params.leafTip,
        });
        setDoc((prev) => ({
          ...prev,
          params: {
            ...prev.params,
            leafMaterialMode: 'imageCutout',
            leafStyle: 'cards',
            leafImageBlockId: sample?.id ?? prev.params.leafImageBlockId,
          },
        }));
        if (sample) {
          ctx.notify(`Contoh PNG transparan "${sample.name}" siap dipakai`);
        }
      } else {
        updateParam('leafMaterialMode', 'procedural');
      }
    },
    [ctx, ensureSampleLeafImage, updateParam]
  );

  const handleRegenerateSampleLeaf = useCallback(async () => {
    const cur = docRef.current;
    const sample = await ensureSampleLeafImage(
      cur.params.species,
      {
        barkDark: cur.params.barkDark,
        leafDark: cur.params.leafDark,
        leafMid: cur.params.leafMid,
        leafTip: cur.params.leafTip,
      },
      true
    );
    if (sample) {
      setDoc((prev) => ({
        ...prev,
        params: {
          ...prev.params,
          leafMaterialMode: 'imageCutout',
          leafStyle: 'cards',
          leafImageBlockId: sample.id,
        },
      }));
      ctx.notify(`Tekstur daun transparan "${sample.name}" diperbarui`);
    }
  }, [ctx, ensureSampleLeafImage]);

  const handleUploadLeafPng = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0];
      e.target.value = '';
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        const dataUrl = typeof reader.result === 'string' ? reader.result : '';
        if (!dataUrl) return;
        const img = new Image();
        img.onload = () => {
          const cleanName = file.name.replace(/\.[^/.]+$/, '') || 'Daun Custom';
          const blockId = `leaf-upload-${Date.now()}`;
          void dataBlockActions
            .upsert({
              id: blockId,
              name: cleanName,
              type: 'image',
              data: {
                dataUrl,
                width: img.naturalWidth || 512,
                height: img.naturalHeight || 512,
              },
            })
            .then(() => {
              setDoc((prev) => ({
                ...prev,
                params: {
                  ...prev.params,
                  leafMaterialMode: 'imageCutout',
                  leafStyle: 'cards',
                  leafImageBlockId: blockId,
                },
              }));
              ctx.notify(`PNG daun "${cleanName}" ditambahkan ke Data-Blocks`);
            });
        };
        img.src = dataUrl;
      };
      reader.readAsDataURL(file);
    },
    [ctx, dataBlockActions]
  );

  const commitTreeToScene = useCallback(
    async (
      mode: 'new' | 'update',
      resetMaterial = false,
      overrideLeafMode?: TreeLeafMaterialMode
    ) => {
      const currentRaw = docRef.current;
      const leafMode = overrideLeafMode ?? currentRaw.params.leafMaterialMode;
      const current: TreeDocument = overrideLeafMode
        ? {
            ...currentRaw,
            params: {
              ...currentRaw.params,
              leafMaterialMode: overrideLeafMode,
              leafStyle:
                overrideLeafMode === 'imageCutout' ? 'cards' : currentRaw.params.leafStyle,
            },
          }
        : currentRaw;

      // Resolve leaf transparent PNG image when using imageCutout mode
      let leafImage: { id: string; name: string; dataUrl: string } | null = null;
      if (leafMode === 'imageCutout') {
        const chosen = current.params.leafImageBlockId
          ? imageBlocks.find((img) => img.id === current.params.leafImageBlockId)
          : null;
        if (chosen?.dataUrl) {
          leafImage = { id: chosen.id, name: chosen.name, dataUrl: chosen.dataUrl };
        } else {
          leafImage = await ensureSampleLeafImage(current.params.species, {
            barkDark: current.params.barkDark,
            leafDark: current.params.leafDark,
            leafMid: current.params.leafMid,
            leafTip: current.params.leafTip,
          });
        }
      }

      const geoGraph = createTreeGeometryNodeGraph(current.params);
      const geoBlockId = mode === 'update' && current.linkedObjectId
        ? ctx.objects.find((o) => o.id === current.linkedObjectId)?.geometryNodeBlockId || `geonodes-${current.id}`
        : `geonodes-${Date.now()}-${Math.floor(Math.random() * 1000)}`;
      const evaluated = await runWithLoading(
        {
          label: 'Evaluasi Geometry Nodes (Pohon)',
          detail: `Menyiapkan ${geoGraph.nodes.length} node…`,
          progress: 10,
        },
        (report) =>
          evaluateGeometryNodeGraphAsync(geoGraph.nodes, geoGraph.links, undefined, {
            onProgress: ({ progress, label, detail }) => report(progress, detail, label),
          })
      );
      const trunkMesh = evaluated.primary;
      const leavesMesh = evaluated.secondary;

      await dataBlockActions.upsert({
        id: geoBlockId,
        name: `${current.name} (Nodes)`,
        type: 'geometryNodes',
        data: { ...geoGraph, label: `${current.name} (Nodes)` },
      });

      const trunkExists =
        mode === 'update' &&
        current.linkedObjectId &&
        ctx.objects.some((o) => o.id === current.linkedObjectId);
      const leavesExists =
        mode === 'update' &&
        current.linkedLeavesObjectId &&
        ctx.objects.some((o) => o.id === current.linkedLeavesObjectId);

      const trunkTargetId = trunkExists ? current.linkedObjectId : undefined;
      const leavesTargetId = leavesExists ? current.linkedLeavesObjectId : undefined;

      const attachTrunkGraph = !trunkTargetId || resetMaterial;
      const attachLeavesGraph = !leavesTargetId || resetMaterial || Boolean(overrideLeafMode);

      const barkGraph = attachTrunkGraph
        ? createBarkMaterialGraph({
            barkDark: current.params.barkDark,
            barkLight: current.params.barkLight,
          })
        : undefined;

      const leavesGraph = attachLeavesGraph
        ? leafMode === 'imageCutout' && leafImage
          ? createLeafCutoutMaterialGraph({
              imageBlockId: leafImage.id,
              imageName: leafImage.name,
              imageDataUrl: leafImage.dataUrl,
            })
          : createLeafProceduralMaterialGraph({
              leafDark: current.params.leafDark,
              leafMid: current.params.leafMid,
              leafTip: current.params.leafTip,
            })
        : undefined;

      const trunkPayload: AddonObjectPayload = {
        targetObjectId: trunkTargetId,
        name: trunkTargetId
          ? ctx.objects.find((o) => o.id === trunkTargetId)?.name || `${current.name} · Batang`
          : `${current.name} · Batang`,
        mesh: trunkMesh,
        color: current.params.barkLight,
        roughness: 0.9,
        metalness: 0,
        smoothShading: false,
        textureDataUrl: undefined,
        ...(barkGraph
          ? {
              materialNodes: barkGraph.materialNodes,
              materialLinks: barkGraph.materialLinks,
            }
          : {}),
        geometryNodes: geoGraph.nodes,
        geometryLinks: geoGraph.links,
        geometryNodeBlockId: geoBlockId,
        geometryOutputRole: 'primary',
        geometryNodesMod: {
          enabled: true,
          blockId: geoBlockId,
          baseOrigin: computeMeshOrigin(trunkMesh),
        },
        sourceAddonId: TREE_ADDON_ID,
        selectAfter: false,
      };

      const leavesPayload: AddonObjectPayload = {
        targetObjectId: leavesTargetId,
        name: leavesTargetId
          ? ctx.objects.find((o) => o.id === leavesTargetId)?.name || `${current.name} · Daun`
          : `${current.name} · Daun`,
        mesh: leavesMesh,
        color: leafMode === 'imageCutout' ? '#ffffff' : current.params.leafMid,
        roughness: leafMode === 'imageCutout' ? 0.72 : 0.78,
        metalness: 0,
        smoothShading: false,
        textureDataUrl: undefined,
        ...(leavesGraph
          ? {
              materialNodes: leavesGraph.materialNodes,
              materialLinks: leavesGraph.materialLinks,
            }
          : {}),
        geometryNodes: geoGraph.nodes,
        geometryLinks: geoGraph.links,
        geometryNodeBlockId: geoBlockId,
        geometryOutputRole: 'secondary',
        geometryNodesMod: {
          enabled: true,
          blockId: geoBlockId,
          baseOrigin: computeMeshOrigin(leavesMesh),
        },
        parentIndex: 0,
        sourceAddonId: TREE_ADDON_ID,
        selectAfter: true,
        toastMessage:
          trunkTargetId || leavesTargetId
            ? resetMaterial || overrideLeafMode
              ? `Pohon & Material "${current.name}" diperbarui (Batang + Daun terpisah)`
              : `Mesh pohon "${current.name}" diperbarui`
            : leafMode === 'imageCutout'
            ? `Pohon "${current.name}" dibuat dengan daun PNG transparan`
            : `Pohon "${current.name}" dibuat (Batang & Daun terpisah)`,
      };

      let trunkId: string;
      let leavesId: string;
      if (ctx.batchCreateOrUpdateObjects) {
        const ids = ctx.batchCreateOrUpdateObjects([trunkPayload, leavesPayload]);
        trunkId = ids[0];
        leavesId = ids[1];
      } else {
        trunkId = ctx.createOrUpdateObject(trunkPayload);
        leavesId = ctx.createOrUpdateObject(leavesPayload);
      }

      const updatedDoc: TreeDocument = {
        ...current,
        linkedObjectId: trunkId,
        linkedLeavesObjectId: leavesId,
        params: {
          ...current.params,
          ...(leafImage ? { leafImageBlockId: leafImage.id } : {}),
        },
      };
      setDoc(updatedDoc);
      ctx.setSettings({ activeTree: updatedDoc });
    },
    [ctx, dataBlockActions, ensureSampleLeafImage, imageBlocks, runWithLoading]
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
  const hasLinkedTrunk = Boolean(
    doc.linkedObjectId && ctx.objects.some((o) => o.id === doc.linkedObjectId)
  );
  const hasLinkedLeaves = Boolean(
    doc.linkedLeavesObjectId && ctx.objects.some((o) => o.id === doc.linkedLeavesObjectId)
  );
  const hasLinked = hasLinkedTrunk || hasLinkedLeaves;

  return (
    <div className="space-y-3">
      {/* Hidden PNG file picker */}
      <input
        ref={uploadInputRef}
        type="file"
        accept="image/png,image/webp,image/*"
        onChange={handleUploadLeafPng}
        className="hidden"
      />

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
            { id: 'style', label: 'Material' },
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
          <div className="space-y-1">
            <span className="text-[10px] font-medium text-slate-400">Sambungan Batang & Cabang</span>
            <div className="grid grid-cols-2 gap-1.5">
              {(
                [
                  { id: 'separate', label: 'Terpisah' },
                  { id: 'welded', label: 'Terhubung (Boolean)' },
                ] as { id: TreeBranchJoinMode; label: string }[]
              ).map((mode) => (
                <button
                  key={mode.id}
                  type="button"
                  onClick={() => updateParam('branchJoinMode', mode.id)}
                  className={`min-h-[32px] rounded-lg border text-[10px] font-semibold transition-colors ${
                    p.branchJoinMode === mode.id
                      ? 'bg-emerald-500/25 border-emerald-400/50 text-emerald-100'
                      : 'bg-[#121720] border-white/10 text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {mode.label}
                </button>
              ))}
            </div>
          </div>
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
          {p.species !== 'pine_conifer' && p.leafMaterialMode !== 'imageCutout' && (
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

          {p.leafMaterialMode === 'imageCutout' && (
            <p className="text-[10px] text-emerald-200/90 bg-emerald-500/10 border border-emerald-400/25 rounded-lg px-2.5 py-1.5 leading-snug">
              Mode <span className="font-semibold">PNG Transparan</span> aktif — daun otomatis menggunakan kartu UV penuh agar tekstur daun terpotong rapi sesuai alpha channel.
            </p>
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
        <div className="rounded-xl border border-white/10 bg-[#1a202a] p-3 space-y-2.5">
          <p className="text-[10px] text-slate-400 leading-snug">
            <span className="text-amber-200 font-semibold">Batang</span> dan{' '}
            <span className="text-emerald-300 font-semibold">Daun</span> kini dipisah menjadi 2 objek berbeda agar masing-masing punya Material Nodes sendiri.
          </p>

          {/* Leaf Material Mode switch */}
          <div className="grid grid-cols-2 gap-1.5">
            <button
              type="button"
              onClick={() => void handleSetLeafMaterialMode('procedural')}
              className={`min-h-[34px] rounded-lg border text-[10px] font-semibold flex items-center justify-center gap-1 ${
                p.leafMaterialMode === 'procedural'
                  ? 'bg-emerald-500/25 border-emerald-400/50 text-emerald-100'
                  : 'bg-[#121720] border-white/10 text-slate-400 hover:text-slate-200'
              }`}
            >
              <Sparkles className="w-3 h-3" />
              Procedural
            </button>
            <button
              type="button"
              onClick={() => void handleSetLeafMaterialMode('imageCutout')}
              className={`min-h-[34px] rounded-lg border text-[10px] font-semibold flex items-center justify-center gap-1 ${
                p.leafMaterialMode === 'imageCutout'
                  ? 'bg-emerald-500/25 border-emerald-400/50 text-emerald-100'
                  : 'bg-[#121720] border-white/10 text-slate-400 hover:text-slate-200'
              }`}
            >
              <ImageIcon className="w-3 h-3" />
              PNG Transparan
            </button>
          </div>

          {p.leafMaterialMode === 'imageCutout' && (
            <div className="rounded-xl border border-emerald-400/25 bg-[#121822] p-2.5 space-y-2">
              <div className="flex items-center gap-2.5">
                <div
                  className="w-16 h-16 rounded-lg border border-white/15 overflow-hidden shrink-0 flex items-center justify-center"
                  style={CHECKER_STYLE}
                >
                  {selectedLeafImage?.dataUrl ? (
                    <img
                      src={selectedLeafImage.dataUrl}
                      alt={selectedLeafImage.name}
                      className="w-full h-full object-contain"
                    />
                  ) : (
                    <ImageIcon className="w-5 h-5 text-slate-500" />
                  )}
                </div>
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="text-[10px] font-semibold text-slate-100 truncate">
                    {selectedLeafImage?.name ?? getSampleLeafBlockName(p.species)}
                  </div>
                  <p className="text-[9px] text-slate-400 leading-tight">
                    Background transparan (RGBA Alpha) terhubung ke{' '}
                    <span className="text-emerald-300">Principled BSDF · Alpha</span>.
                  </p>
                  <div className="flex gap-1.5 pt-0.5">
                    <button
                      type="button"
                      onClick={() => void handleRegenerateSampleLeaf()}
                      className="min-h-[26px] px-2 rounded bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-400/35 text-emerald-100 text-[9px] font-semibold"
                    >
                      Contoh Warna Ini
                    </button>
                    <button
                      type="button"
                      onClick={() => uploadInputRef.current?.click()}
                      className="min-h-[26px] px-2 rounded bg-[#232b38] hover:bg-[#2d3748] border border-white/10 text-slate-200 text-[9px] font-semibold flex items-center gap-1"
                    >
                      <Upload className="w-2.5 h-2.5" />
                      Upload PNG
                    </button>
                  </div>
                </div>
              </div>

              {imageBlocks.length > 0 && (
                <select
                  aria-label="Pilih tekstur daun"
                  value={selectedLeafImage?.id ?? ''}
                  onChange={(e) => {
                    const id = e.target.value;
                    if (id) updateParam('leafImageBlockId', id);
                  }}
                  className="w-full min-h-[32px] rounded-lg bg-[#19202b] border border-white/10 px-2 text-[10px] text-slate-200"
                >
                  {imageBlocks.map((img) => (
                    <option key={img.id} value={img.id}>
                      {img.name} ({img.width}×{img.height})
                    </option>
                  ))}
                </select>
              )}
            </div>
          )}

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
              onClick={() => void commitTreeToScene('update', true)}
              className="w-full min-h-[34px] mt-1 rounded-lg bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-400/35 text-emerald-100 text-[10px] font-semibold"
            >
              Terapkan Ulang Material ke Batang & Daun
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

      {/* One-tap transparent leaf PNG sample button */}
      <button
        type="button"
        onClick={() => void commitTreeToScene(hasLinked ? 'update' : 'new', true, 'imageCutout')}
        className="w-full min-h-[36px] rounded-xl bg-teal-500/15 hover:bg-teal-500/25 border border-teal-400/35 text-teal-100 text-[11px] font-semibold flex items-center justify-center gap-1.5"
      >
        <ImageIcon className="w-3.5 h-3.5" />
        Pasang Contoh Daun Transparan (PNG)
      </button>

      {/* Open tree directly in the general Geometry Node Editor */}
      {hasLinked && ctx.openGeometryNodes && (
        <button
          type="button"
          onClick={() => ctx.openGeometryNodes?.(doc.linkedObjectId || doc.linkedLeavesObjectId)}
          className="w-full min-h-[36px] rounded-xl bg-cyan-500/15 hover:bg-cyan-500/25 border border-cyan-400/35 text-cyan-100 text-[11px] font-semibold flex items-center justify-center gap-1.5"
        >
          <GitBranch className="w-3.5 h-3.5" />
          Fine-tune di Geometry Nodes
        </button>
      )}

      {/* Action buttons */}
      <div className="flex gap-2">
        {hasLinked && (
          <button
            type="button"
            onClick={() => void commitTreeToScene('update', false)}
            className="flex-1 min-h-[40px] rounded-xl bg-[#252d3b] hover:bg-[#303a4c] border border-white/10 text-slate-100 text-xs font-semibold flex items-center justify-center gap-1.5"
          >
            <RefreshCw className="w-3.5 h-3.5 text-emerald-300" />
            Update Mesh
          </button>
        )}
        <button
          type="button"
          onClick={() => void commitTreeToScene('new', true)}
          className="flex-1 min-h-[40px] rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-bold flex items-center justify-center gap-1.5"
        >
          <Plus className="w-4 h-4" />
          {hasLinked ? 'Tambah Pohon Baru' : 'Buat Pohon di Scene'}
        </button>
      </div>
    </div>
  );
};
