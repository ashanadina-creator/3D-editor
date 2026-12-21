import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  Database,
  Eraser,
  Mountain,
  Plus,
  RefreshCw,
  Route,
  Shuffle,
  Sparkles,
  Trash2,
  Waves,
} from 'lucide-react';
import { useDataBlockActions, useDataBlocks } from '../../engine/dataBlocks';
import { createTerrainMaterialGraph } from '../../engine/materialGraph';
import { AnimatableColor, AnimatableSlider } from '../../components/AnimatableValue';
import { SequenceStepEdit } from '../../components/SequenceStepEdit';
import { EditorAddonContext } from '../types';
import { TERRAIN_ADDON_ID } from '../registry';
import {
  applyTerrainBrush,
  buildTerrainMeshData,
  generatePresetTerrain,
  normalizeTerrainDoc,
  renderTerrainTextureToCanvas,
  TERRAIN_PRESETS,
  TerrainBrushMode,
  TerrainDocument,
  TerrainParams,
  TerrainPresetId,
} from './terrainEngine';

interface TerrainEditorPanelProps {
  ctx: EditorAddonContext;
}

const BRUSH_TOOLS: { id: TerrainBrushMode; label: string; icon: React.ReactNode }[] = [
  { id: 'plateau', label: 'Plateau', icon: <Plus className="w-3.5 h-3.5" /> },
  { id: 'cliff', label: 'Tebing', icon: <Mountain className="w-3.5 h-3.5" /> },
  { id: 'gorge', label: 'Jurang', icon: <Eraser className="w-3.5 h-3.5" /> },
  { id: 'river', label: 'Sungai', icon: <Waves className="w-3.5 h-3.5" /> },
  { id: 'path', label: 'Jalan', icon: <Route className="w-3.5 h-3.5" /> },
  { id: 'smooth', label: 'Halus', icon: <Sparkles className="w-3.5 h-3.5" /> },
];

export const TerrainEditorPanel: React.FC<TerrainEditorPanelProps> = ({ ctx }) => {
  const dataBlockActions = useDataBlockActions();
  const allBlocks = useDataBlocks();
  const savedTerrainBlocks = useMemo(
    () => allBlocks.filter((b) => b.type === 'terrain'),
    [allBlocks]
  );

  const [doc, setDoc] = useState<TerrainDocument>(() =>
    normalizeTerrainDoc(ctx.getSettings<{ activeTerrain?: TerrainDocument }>()?.activeTerrain)
  );
  const [brushMode, setBrushMode] = useState<TerrainBrushMode>('cliff');
  const [brushRadius, setBrushRadius] = useState(0.16);
  const [brushStrength, setBrushStrength] = useState(0.65);
  const [guidedPhase, setGuidedPhase] = useState<0 | 1 | 2>(0);
  const [subTab, setSubTab] = useState<'sculpt' | 'style' | 'blocks'>('sculpt');

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const paintingRef = useRef(false);
  const docRef = useRef(doc);
  docRef.current = doc;

  // Keep latest addon settings synced (debounced slightly to avoid autosave spam during brush strokes)
  useEffect(() => {
    const t = window.setTimeout(() => {
      ctx.setSettings({ activeTerrain: doc });
    }, 280);
    return () => window.clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [doc]);

  // Clear viewport guided step if panel unmounts
  useEffect(() => {
    return () => {
      ctx.setGuidedStep(null);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Update shared viewport SequenceStepEdit banner when guided mode changes
  useEffect(() => {
    if (guidedPhase === 0) {
      ctx.setGuidedStep(null);
      return;
    }
    ctx.setGuidedStep({
      addonId: TERRAIN_ADDON_ID,
      step: guidedPhase,
      steps: 2,
      title: 'Terrain Cliff',
      instruction:
        guidedPhase === 1
          ? 'Gambar plateau atau tebing tinggi pada kanvas heightmap, lalu lanjut ke Tahap 2.'
          : 'Gali alur sungai atau gambar jalan tanah di atas plateau, lalu tekan Terapkan ke Scene.',
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [guidedPhase]);

  // Redraw crisp colored preview on the interactive sculpting canvas
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    renderTerrainTextureToCanvas(canvas, doc, 192);
  }, [doc]);

  const updateParam = useCallback(<K extends keyof TerrainParams>(key: K, value: TerrainParams[K]) => {
    setDoc((prev) => ({
      ...prev,
      params: {
        ...prev.params,
        [key]: value,
      },
    }));
  }, []);

  const handleLoadPreset = useCallback((preset: TerrainPresetId, seedOffset = 0) => {
    setDoc((prev) => {
      const nextSeed = seedOffset ? (prev.seed + seedOffset) % 9999 : prev.seed;
      const next = generatePresetTerrain(preset, prev.params, nextSeed);
      return {
        ...next,
        linkedObjectId: prev.linkedObjectId,
      };
    });
    const label = TERRAIN_PRESETS.find((p) => p.id === preset)?.label ?? preset;
    ctx.notify(`Preset "${label}" dimuat`);
  }, [ctx]);

  const applyStrokeAtClientPos = useCallback(
    (clientX: number, clientY: number) => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const rect = canvas.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      const u = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
      // Flip Y so canvas top matches v=1 (back mesas)
      const v = Math.max(0, Math.min(1, 1 - (clientY - rect.top) / rect.height));
      setDoc((prev) => applyTerrainBrush(prev, u, v, brushMode, brushRadius, brushStrength));
    },
    [brushMode, brushRadius, brushStrength]
  );

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    paintingRef.current = true;
    applyStrokeAtClientPos(e.clientX, e.clientY);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!paintingRef.current) return;
    applyStrokeAtClientPos(e.clientX, e.clientY);
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    paintingRef.current = false;
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // Ignore if already released
    }
  };

  const commitTerrainToScene = useCallback(
    (mode: 'new' | 'update', resetMaterial = false) => {
      const current = docRef.current;
      const mesh = buildTerrainMeshData(current);

      const linkedExists =
        mode === 'update' &&
        current.linkedObjectId &&
        ctx.objects.some((o) => o.id === current.linkedObjectId);

      const targetId =
        linkedExists
          ? current.linkedObjectId
          : mode === 'update' && ctx.selectedObject?.name.toLowerCase().includes('terrain')
          ? ctx.selectedObject.id
          : undefined;

      // Build the real procedural node graph (Slope°, Strata, Path, River, Cavity AO)
      // with ZERO generated image Data-Blocks!
      // On update, preserve user's custom Material Node edits unless resetMaterial is requested.
      const attachGraph = !targetId || resetMaterial;
      const materialGraph = attachGraph
        ? createTerrainMaterialGraph({
            grassColor: current.params.grassColor,
            rockColor: current.params.rockColor,
            pathColor: current.params.pathColor,
            waterColor: current.params.waterColor,
            strataContrast: current.params.strataContrast,
            slopeStartDeg: Math.round(40 - current.params.cliffSharpness * 16),
            slopeEndDeg: Math.round(58 - current.params.cliffSharpness * 14),
          })
        : undefined;

      const createdId = ctx.createOrUpdateObject({
        targetObjectId: targetId,
        name: targetId
          ? ctx.objects.find((o) => o.id === targetId)?.name || current.name
          : `${current.name}`,
        mesh,
        color: '#ffffff',
        roughness: 0.88,
        metalness: 0.02,
        smoothShading: false, // Crisp faceted cliff rock planes
        textureDataUrl: undefined,
        ...(materialGraph
          ? {
              materialNodes: materialGraph.materialNodes,
              materialLinks: materialGraph.materialLinks,
            }
          : {}),
        sourceAddonId: TERRAIN_ADDON_ID,
        selectAfter: true,
        toastMessage: targetId
          ? resetMaterial
            ? `Mesh & Material "${current.name}" diperbarui`
            : `Mesh "${current.name}" diperbarui (Material kustom tetap terjaga)`
          : `Terrain "${current.name}" ditambahkan dengan node material`,
      });

      const updatedDoc: TerrainDocument = {
        ...current,
        linkedObjectId: createdId,
      };
      setDoc(updatedDoc);
      ctx.setSettings({ activeTerrain: updatedDoc });
      if (guidedPhase !== 0) setGuidedPhase(0);
    },
    [ctx, guidedPhase]
  );

  const handleSaveDataBlock = useCallback(async () => {
    const id = doc.id || `terrain-${Date.now()}`;
    const saved: TerrainDocument = { ...doc, id };
    await dataBlockActions.upsert({
      id,
      name: saved.name,
      type: 'terrain',
      data: saved,
    });
    setDoc(saved);
    ctx.notify(`Data-block terrain "${saved.name}" tersimpan`);
  }, [doc, dataBlockActions, ctx]);

  const handleLoadDataBlock = useCallback(
    (blockId: string, name: string, rawData: unknown) => {
      const loaded = normalizeTerrainDoc(rawData);
      setDoc({ ...loaded, id: blockId, name });
      ctx.notify(`Data-block "${name}" dimuat`);
    },
    [ctx]
  );

  const startGuidedWorkflow = () => {
    if (guidedPhase === 0) {
      setGuidedPhase(1);
      setBrushMode('cliff');
      setSubTab('sculpt');
    } else if (guidedPhase === 1) {
      setGuidedPhase(2);
      setBrushMode('river');
      setSubTab('sculpt');
    } else {
      void commitTerrainToScene(doc.linkedObjectId ? 'update' : 'new');
    }
  };

  const canUpdateLinked = Boolean(
    (doc.linkedObjectId && ctx.objects.some((o) => o.id === doc.linkedObjectId)) ||
      (ctx.selectedObject && ctx.selectedObject.name.toLowerCase().includes('terrain'))
  );

  return (
    <div className="space-y-3">
      {/* Header + Sub-tabs */}
      <div className="flex items-center gap-1.5 flex-wrap">
        {(
          [
            { id: 'sculpt', label: 'Sculpt & Preset' },
            { id: 'style', label: 'Tebing & Warna' },
            { id: 'blocks', label: `Data-Block (${savedTerrainBlocks.length})` },
          ] as const
        ).map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setSubTab(tab.id)}
            className={`min-h-[32px] px-2.5 rounded-lg text-[11px] font-semibold border transition-colors ${
              subTab === tab.id
                ? 'bg-emerald-500/20 border-emerald-400 text-emerald-200'
                : 'bg-[#222630] border-white/10 text-slate-300'
            }`}
          >
            {tab.label}
          </button>
        ))}

        <div className="ml-auto flex items-center gap-1.5">
          <SequenceStepEdit
            active={guidedPhase > 0}
            variant="tool-button"
            step={guidedPhase || 1}
            steps={2}
            title="Terrain Cliff"
            instruction=""
          >
            <button
              type="button"
              onClick={startGuidedWorkflow}
              className={`min-h-[32px] px-2.5 rounded-lg text-[11px] font-semibold border transition-colors ${
                guidedPhase > 0
                  ? 'bg-amber-500 text-slate-950 border-amber-400'
                  : 'bg-[#222630] border-amber-400/35 text-amber-200'
              }`}
            >
              {guidedPhase === 0
                ? 'Panduan 2-Tahap'
                : guidedPhase === 1
                ? 'Lanjut: Sungai →'
                : 'Selesai & Buat'}
            </button>
          </SequenceStepEdit>
          {guidedPhase > 0 && (
            <button
              type="button"
              onClick={() => setGuidedPhase(0)}
              className="min-h-[32px] px-2 rounded-lg bg-[#222630] border border-white/10 text-[11px] text-slate-300"
            >
              Batal
            </button>
          )}
        </div>
      </div>

      {/* Preset Chips */}
      <div className="flex items-center gap-1.5 overflow-x-auto overscroll-x-contain touch-pan-x no-scrollbar pb-0.5">
        {TERRAIN_PRESETS.map((preset) => (
          <button
            key={preset.id}
            type="button"
            onClick={() => handleLoadPreset(preset.id)}
            title={preset.desc}
            className={`shrink-0 min-h-[34px] px-2.5 rounded-lg border text-[11px] font-semibold whitespace-nowrap transition-colors ${
              doc.params.preset === preset.id
                ? 'bg-emerald-500 text-slate-950 border-emerald-400'
                : 'bg-[#222630] border-white/10 text-slate-200 hover:bg-[#2b303d]'
            }`}
          >
            {preset.label}
          </button>
        ))}
        <button
          type="button"
          onClick={() => handleLoadPreset(doc.params.preset, Math.floor(Math.random() * 500) + 17)}
          className="shrink-0 min-h-[34px] px-2.5 rounded-lg border border-white/10 bg-[#222630] text-[11px] font-medium text-slate-200 flex items-center gap-1"
          title="Acak variasi bentuk tebing"
        >
          <Shuffle className="w-3.5 h-3.5" /> Acak
        </button>
      </div>

      {subTab === 'sculpt' && (
        <div className="grid grid-cols-1 sm:grid-cols-[172px_1fr] gap-3 items-start">
          {/* Touch Heightmap Pad */}
          <div className="space-y-1">
            <div className="relative rounded-xl overflow-hidden border border-emerald-400/35 bg-[#0f1318] aspect-square max-w-[200px] mx-auto sm:mx-0">
              <canvas
                ref={canvasRef}
                onPointerDown={handlePointerDown}
                onPointerMove={handlePointerMove}
                onPointerUp={handlePointerUp}
                onPointerCancel={handlePointerUp}
                className="w-full h-full block touch-none cursor-crosshair"
              />
              <span className="pointer-events-none absolute top-1 left-1.5 px-1.5 py-0.5 rounded bg-black/55 text-[9px] font-semibold text-emerald-200">
                Sentuh untuk Sculpt
              </span>
              <span className="pointer-events-none absolute bottom-1 right-1.5 px-1.5 py-0.5 rounded bg-black/55 text-[9px] text-slate-300">
                Belakang ↑
              </span>
            </div>
          </div>

          {/* Sculpt Brushes & Quick Controls */}
          <div className="space-y-2.5 min-w-0">
            <div className="grid grid-cols-3 gap-1.5">
              {BRUSH_TOOLS.map((tool) => (
                <button
                  key={tool.id}
                  type="button"
                  onClick={() => setBrushMode(tool.id)}
                  className={`min-h-[36px] px-2 rounded-lg border text-[11px] font-semibold flex items-center justify-center gap-1 transition-colors ${
                    brushMode === tool.id
                      ? 'bg-emerald-500 text-slate-950 border-emerald-400'
                      : 'bg-[#222630] border-white/10 text-slate-200'
                  }`}
                >
                  {tool.icon}
                  {tool.label}
                </button>
              ))}
            </div>

            <label className="flex items-center gap-2 text-xs text-slate-200">
              <span className="w-20 shrink-0 text-slate-300">Ukuran Brush</span>
              <input
                type="range"
                min={0.06}
                max={0.35}
                step={0.01}
                value={brushRadius}
                onChange={(e) => setBrushRadius(parseFloat(e.target.value))}
                className="touch-slider flex-1 min-w-0"
              />
              <span className="w-10 text-right font-mono-num">
                {Math.round(brushRadius * 100)}%
              </span>
            </label>

            <label className="flex items-center gap-2 text-xs text-slate-200">
              <span className="w-20 shrink-0 text-slate-300">Kekuatan</span>
              <input
                type="range"
                min={0.15}
                max={1}
                step={0.05}
                value={brushStrength}
                onChange={(e) => setBrushStrength(parseFloat(e.target.value))}
                className="touch-slider flex-1 min-w-0"
              />
              <span className="w-10 text-right font-mono-num">
                {Math.round(brushStrength * 100)}%
              </span>
            </label>

            <AnimatableSlider
              id="addon:terrain.cliffHeight"
              label="Tinggi Tebing"
              value={doc.params.cliffHeight}
              min={0.8}
              max={5.5}
              step={0.1}
              onChangeLive={(v) => updateParam('cliffHeight', v)}
              formatValue={(v) => `${v.toFixed(1)}m`}
              labelWidthClass="w-20"
              valueWidthClass="w-10"
            />
          </div>
        </div>
      )}

      {subTab === 'style' && (
        <div className="space-y-2.5">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-2">
            <AnimatableSlider
              id="addon:terrain.cliffHeight"
              label="Tinggi Tebing"
              value={doc.params.cliffHeight}
              min={0.8}
              max={5.5}
              step={0.1}
              onChangeLive={(v) => updateParam('cliffHeight', v)}
              formatValue={(v) => `${v.toFixed(1)}m`}
              labelWidthClass="w-24"
              valueWidthClass="w-11"
            />
            <AnimatableSlider
              id="addon:terrain.terraceSteps"
              label="Lapisan Undak"
              value={doc.params.terraceSteps}
              min={2}
              max={10}
              step={1}
              onChangeLive={(v) => updateParam('terraceSteps', Math.round(v))}
              formatValue={(v) => `${Math.round(v)}`}
              labelWidthClass="w-24"
              valueWidthClass="w-11"
            />
            <AnimatableSlider
              id="addon:terrain.cliffSharpness"
              label="Ketajaman"
              value={doc.params.cliffSharpness}
              min={0.1}
              max={1}
              step={0.02}
              onChangeLive={(v) => updateParam('cliffSharpness', v)}
              formatValue={(v) => `${Math.round(v * 100)}%`}
              labelWidthClass="w-24"
              valueWidthClass="w-11"
            />
            <AnimatableSlider
              id="addon:terrain.riverDepth"
              label="Dalam Sungai"
              value={doc.params.riverDepth}
              min={0.1}
              max={1.8}
              step={0.05}
              onChangeLive={(v) => updateParam('riverDepth', v)}
              formatValue={(v) => `${v.toFixed(2)}m`}
              labelWidthClass="w-24"
              valueWidthClass="w-11"
            />
            <AnimatableSlider
              id="addon:terrain.strataContrast"
              label="Kontras Batu"
              value={doc.params.strataContrast}
              min={0}
              max={1}
              step={0.05}
              onChangeLive={(v) => updateParam('strataContrast', v)}
              formatValue={(v) => `${Math.round(v * 100)}%`}
              labelWidthClass="w-24"
              valueWidthClass="w-11"
            />
            <label className="flex items-center gap-2 text-xs text-slate-200">
              <span className="w-24 shrink-0 text-slate-300">Detail Grid</span>
              <div className="flex items-center gap-1 flex-1">
                {[24, 32, 40].map((res) => (
                  <button
                    key={res}
                    type="button"
                    onClick={() => {
                      setDoc((prev) =>
                        generatePresetTerrain(prev.params.preset, { ...prev.params, resolution: res }, prev.seed)
                      );
                    }}
                    className={`flex-1 min-h-[28px] rounded-lg border text-[11px] font-semibold ${
                      doc.params.resolution === res
                        ? 'bg-emerald-500 text-slate-950 border-emerald-400'
                        : 'bg-[#222630] border-white/10 text-slate-300'
                    }`}
                  >
                    {res}×{res}
                  </button>
                ))}
              </div>
            </label>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-2 pt-2 border-t border-white/10">
            <AnimatableColor
              id="addon:terrain.grassColor"
              label="Rumput"
              value={doc.params.grassColor}
              onChange={(hex) => updateParam('grassColor', hex)}
              labelWidthClass="w-16"
            />
            <AnimatableColor
              id="addon:terrain.rockColor"
              label="Batu Tebing"
              value={doc.params.rockColor}
              onChange={(hex) => updateParam('rockColor', hex)}
              labelWidthClass="w-16"
            />
            <AnimatableColor
              id="addon:terrain.pathColor"
              label="Jalan Tanah"
              value={doc.params.pathColor}
              onChange={(hex) => updateParam('pathColor', hex)}
              labelWidthClass="w-16"
            />
            <AnimatableColor
              id="addon:terrain.waterColor"
              label="Air Sungai"
              value={doc.params.waterColor}
              onChange={(hex) => updateParam('waterColor', hex)}
              labelWidthClass="w-16"
            />
          </div>
        </div>
      )}

      {subTab === 'blocks' && (
        <div className="space-y-2.5">
          <div className="flex items-center gap-2">
            <input
              type="text"
              value={doc.name}
              onChange={(e) => setDoc((prev) => ({ ...prev, name: e.target.value }))}
              placeholder="Nama preset terrain"
              className="min-w-0 flex-1 h-9 px-3 rounded-lg bg-[#11151d] border border-white/10 text-xs text-slate-100 outline-none focus:border-emerald-400"
            />
            <button
              type="button"
              onClick={() => void handleSaveDataBlock()}
              className="min-h-[36px] px-3 rounded-lg bg-emerald-500 text-slate-950 text-xs font-bold flex items-center gap-1.5 shrink-0"
            >
              <Database className="w-3.5 h-3.5" /> Simpan
            </button>
          </div>
          {savedTerrainBlocks.length === 0 ? (
            <p className="text-[11px] text-slate-400 py-2">
              Belum ada Data-Block terrain tersimpan. Tekan Simpan untuk memakai ulang bentuk tebing di scene lain.
            </p>
          ) : (
            <div className="space-y-1.5 max-h-36 overflow-y-auto">
              {savedTerrainBlocks.map((block) => (
                <div
                  key={block.id}
                  className="flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg bg-[#11151d] border border-white/10"
                >
                  <div className="min-w-0 flex-1">
                    <div className="text-xs font-semibold text-slate-100 truncate">{block.name}</div>
                    <div className="text-[10px] text-slate-400">
                      {new Date(block.updatedAt).toLocaleDateString('id-ID')}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleLoadDataBlock(block.id, block.name, block.data)}
                    className="min-h-[32px] px-2.5 rounded-lg bg-emerald-500/20 border border-emerald-400/40 text-[11px] font-semibold text-emerald-200"
                  >
                    Muat
                  </button>
                  <button
                    type="button"
                    onClick={() => void dataBlockActions.remove(block.id)}
                    aria-label={`Hapus ${block.name}`}
                    className="min-w-[32px] min-h-[32px] rounded-lg bg-red-500/15 text-red-300 flex items-center justify-center"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Commit Actions (single Undo/Redo history step, zero image Data-Blocks created!) */}
      <div className="space-y-1.5 pt-2 border-t border-white/10">
        <div className="flex items-center gap-2">
          {canUpdateLinked && (
            <button
              type="button"
              onClick={() => commitTerrainToScene('update', false)}
              className="flex-1 min-h-[40px] px-3 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-bold flex items-center justify-center gap-1.5"
            >
              <RefreshCw className="w-3.5 h-3.5" /> Update Mesh
            </button>
          )}
          <button
            type="button"
            onClick={() => commitTerrainToScene('new', true)}
            className={`${
              canUpdateLinked
                ? 'flex-1 bg-[#252b38] hover:bg-[#303746] text-emerald-200 border border-emerald-400/35'
                : 'w-full bg-emerald-500 hover:bg-emerald-400 text-slate-950'
            } min-h-[40px] px-3 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5`}
          >
            <Check className="w-4 h-4" /> Buat Terrain Baru
          </button>
        </div>
        {canUpdateLinked && (
          <button
            type="button"
            onClick={() => commitTerrainToScene('update', true)}
            className="w-full min-h-[32px] px-2.5 rounded-lg bg-[#202632] hover:bg-[#2a3140] border border-white/10 text-[10px] font-medium text-slate-300"
          >
            Terapkan Ulang Warna Tebing ke Material Node
          </button>
        )}
      </div>
    </div>
  );
};
