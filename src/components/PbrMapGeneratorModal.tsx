import React from 'react';
import {
  Check,
  Download,
  Grid2x2,
  ImagePlus,
  Pipette,
  RotateCcw,
  Sparkles,
  Upload,
  X,
} from 'lucide-react';
import { ImageDataBlock } from '../engine/dataBlocks';
import {
  buildPbrNodeGraphFromMaps,
  DEFAULT_PBR_SETTINGS,
  generatePbrPixels,
  GeneratedPbrPixels,
  loadImageRgba,
  PbrGeneratorSettings,
  PbrMapKind,
  rgbaToDataUrl,
} from '../engine/pbrGenerator';
import { MaterialLink, MaterialNode } from '../engine/types';
import { ColorPicker } from './ColorPicker';

interface Props {
  open: boolean;
  initialBlockId?: string;
  imageBlocks: ImageDataBlock[];
  onSaveImageBlocks: (updater: (current: ImageDataBlock[]) => ImageDataBlock[]) => void;
  currentNodes: MaterialNode[];
  currentLinks: MaterialLink[];
  onApplyGraph: (nextNodes: MaterialNode[], nextLinks: MaterialLink[]) => void;
  onClose: () => void;
}

const MAP_TABS: { id: PbrMapKind; label: string; short: string; desc: string }[] = [
  { id: 'height', label: 'Height', short: 'Height', desc: 'Ketinggian permukaan / Displacement' },
  { id: 'normal', label: 'Normal', short: 'Normal', desc: 'Detail relief 3D dari Height (Sobel)' },
  { id: 'roughness', label: 'Roughness', short: 'Rough', desc: 'Kasar vs mengilap (1 - Smoothness)' },
  { id: 'metallic', label: 'Metallic', short: 'Metal', desc: 'Mask area logam vs non-logam' },
  { id: 'ao', label: 'Ambient Occlusion', short: 'AO', desc: 'Bayangan alami di celah & lekukan' },
  { id: 'edge', label: 'Edge / Cavity', short: 'Edge', desc: 'Sorotan tepi tajam & retakan halus' },
];

const WIRE_KEYS: { id: Exclude<PbrMapKind, 'edge'>; label: string }[] = [
  { id: 'normal', label: 'Normal' },
  { id: 'roughness', label: 'Roughness' },
  { id: 'metallic', label: 'Metallic' },
  { id: 'ao', label: 'AO' },
  { id: 'height', label: 'Height' },
];

interface SliderRowProps {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  format?: (v: number) => string;
  onChange: (v: number) => void;
}

const SliderRow: React.FC<SliderRowProps> = ({
  label,
  value,
  min,
  max,
  step,
  format,
  onChange,
}) => (
  <label className="flex items-center gap-2 text-[10px] text-slate-300">
    <span className="w-20 shrink-0 text-slate-400 truncate">{label}</span>
    <input
      type="range"
      min={min}
      max={max}
      step={step}
      value={value}
      onChange={(e) => onChange(parseFloat(e.target.value))}
      className="touch-slider flex-1 min-w-0"
    />
    <span className="w-10 shrink-0 text-right font-mono-num text-[10px] text-slate-200">
      {format ? format(value) : value.toFixed(2)}
    </span>
  </label>
);

export const PbrMapGeneratorModal: React.FC<Props> = ({
  open,
  initialBlockId,
  imageBlocks,
  onSaveImageBlocks,
  currentNodes,
  currentLinks,
  onApplyGraph,
  onClose,
}) => {
  const [sourceBlockId, setSourceBlockId] = React.useState<string>('');
  const [activeTab, setActiveTab] = React.useState<PbrMapKind>('normal');
  const [settings, setSettings] = React.useState<PbrGeneratorSettings>(DEFAULT_PBR_SETTINGS);
  const [tilePreview, setTilePreview] = React.useState(false);
  const [showDiffuse, setShowDiffuse] = React.useState(false);
  const [pickingColor, setPickingColor] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [statusMsg, setStatusMsg] = React.useState<string | null>(null);
  const [wireFlags, setWireFlags] = React.useState<Record<Exclude<PbrMapKind, 'edge'>, boolean>>({
    normal: true,
    roughness: true,
    metallic: true,
    ao: true,
    height: false,
  });

  const [sourceBuf, setSourceBuf] = React.useState<{
    rgba: Uint8ClampedArray;
    width: number;
    height: number;
  } | null>(null);
  const [generated, setGenerated] = React.useState<GeneratedPbrPixels | null>(null);

  const previewCanvasRef = React.useRef<HTMLCanvasElement | null>(null);
  const thumbRefs = React.useRef<Partial<Record<PbrMapKind, HTMLCanvasElement | null>>>({});

  React.useEffect(() => {
    if (!open) return;
    if (initialBlockId && imageBlocks.some((b) => b.id === initialBlockId)) {
      setSourceBlockId(initialBlockId);
    } else if (!sourceBlockId && imageBlocks.length > 0) {
      setSourceBlockId(imageBlocks[0].id);
    }
    setError(null);
    setStatusMsg(null);
  }, [open, initialBlockId, imageBlocks, sourceBlockId]);

  const sourceBlock = React.useMemo(
    () => imageBlocks.find((b) => b.id === sourceBlockId),
    [imageBlocks, sourceBlockId]
  );

  // Load source image pixels at preview resolution (max 256 for snappy mobile slider feedback)
  React.useEffect(() => {
    if (!open || !sourceBlock?.dataUrl) {
      setSourceBuf(null);
      setGenerated(null);
      return;
    }
    let cancelled = false;
    setError(null);
    loadImageRgba(sourceBlock.dataUrl, 256)
      .then((res) => {
        if (!cancelled) setSourceBuf(res);
      })
      .catch(() => {
        if (!cancelled) setError('Gagal membaca gambar sumber.');
      });
    return () => {
      cancelled = true;
    };
  }, [open, sourceBlock?.dataUrl]);

  // Regenerate live preview whenever source or sliders change
  React.useEffect(() => {
    if (!open || !sourceBuf) return;
    const handle = window.setTimeout(() => {
      const result = generatePbrPixels(sourceBuf.rgba, sourceBuf.width, sourceBuf.height, settings);
      setGenerated(result);
    }, 30);
    return () => window.clearTimeout(handle);
  }, [open, sourceBuf, settings]);

  // Paint main preview canvas (supports 1×1 or 2×2 tileable check)
  React.useEffect(() => {
    const canvas = previewCanvasRef.current;
    if (!canvas || !sourceBuf) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const pixels = showDiffuse || !generated ? sourceBuf.rgba : generated.maps[activeTab];
    const w = sourceBuf.width;
    const h = sourceBuf.height;
    const tmp = document.createElement('canvas');
    tmp.width = w;
    tmp.height = h;
    const tCtx = tmp.getContext('2d');
    if (!tCtx) return;
    tCtx.putImageData(new ImageData(new Uint8ClampedArray(pixels), w, h), 0, 0);

    canvas.width = w;
    canvas.height = h;
    ctx.clearRect(0, 0, w, h);
    if (tilePreview) {
      const hw = w / 2;
      const hh = h / 2;
      ctx.drawImage(tmp, 0, 0, hw, hh);
      ctx.drawImage(tmp, hw, 0, hw, hh);
      ctx.drawImage(tmp, 0, hh, hw, hh);
      ctx.drawImage(tmp, hw, hh, hw, hh);
    } else {
      ctx.drawImage(tmp, 0, 0);
    }
  }, [sourceBuf, generated, activeTab, tilePreview, showDiffuse]);

  // Paint small thumbnails strip
  React.useEffect(() => {
    if (!generated) return;
    for (const tab of MAP_TABS) {
      const c = thumbRefs.current[tab.id];
      if (!c) continue;
      c.width = generated.width;
      c.height = generated.height;
      const ctx = c.getContext('2d');
      if (!ctx) continue;
      ctx.putImageData(
        new ImageData(new Uint8ClampedArray(generated.maps[tab.id]), generated.width, generated.height),
        0,
        0
      );
    }
  }, [generated]);

  if (!open) return null;

  const updateGroup = <K extends keyof Omit<PbrGeneratorSettings, 'resolution'>>(
    group: K,
    patch: Partial<PbrGeneratorSettings[K]>
  ) => {
    setSettings((prev) => ({
      ...prev,
      [group]: {
        ...prev[group],
        ...patch,
      },
    }));
  };

  const handleUploadSource = (file?: File) => {
    if (!file || !file.type.startsWith('image/')) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result !== 'string') return;
      const img = new Image();
      img.onload = () => {
        const w = img.naturalWidth || img.width;
        const h = img.naturalHeight || img.height;
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (!ctx) return;
        ctx.drawImage(img, 0, 0, w, h);
        const block: ImageDataBlock = {
          id: 'image-' + Date.now() + '-' + Math.random().toString(36).slice(2, 7),
          name: file.name.replace(/\.[^.]+$/, '') || 'Diffuse',
          dataUrl: canvas.toDataURL('image/png'),
          width: w,
          height: h,
        };
        onSaveImageBlocks((curr) => [...curr, block]);
        setSourceBlockId(block.id);
      };
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
  };

  const handlePreviewClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (!pickingColor || !sourceBuf) return;
    const rect = e.currentTarget.getBoundingClientRect();
    let nx = (e.clientX - rect.left) / Math.max(1, rect.width);
    let ny = (e.clientY - rect.top) / Math.max(1, rect.height);
    if (tilePreview) {
      nx = (nx * 2) % 1;
      ny = (ny * 2) % 1;
    }
    const px = Math.max(0, Math.min(sourceBuf.width - 1, Math.floor(nx * sourceBuf.width)));
    const py = Math.max(0, Math.min(sourceBuf.height - 1, Math.floor(ny * sourceBuf.height)));
    const o = (py * sourceBuf.width + px) * 4;
    const hex =
      '#' +
      [sourceBuf.rgba[o], sourceBuf.rgba[o + 1], sourceBuf.rgba[o + 2]]
        .map((c) => c.toString(16).padStart(2, '0'))
        .join('');
    updateGroup('metallic', { useColorSample: true, sampleColor: hex });
    setPickingColor(false);
    setShowDiffuse(false);
    setStatusMsg(`Warna logam dipilih: ${hex}`);
  };

  const handleDownloadActive = () => {
    if (!generated || !sourceBlock) return;
    const dataUrl = rgbaToDataUrl(generated.maps[activeTab], generated.width, generated.height);
    const a = document.createElement('a');
    a.href = dataUrl;
    a.download = `${sourceBlock.name}_${activeTab}.png`;
    a.click();
  };

  const bakeAndSave = async (applyToNodes: boolean) => {
    if (!sourceBlock) return;
    setBusy(true);
    setError(null);
    setStatusMsg(null);
    try {
      const full = await loadImageRgba(sourceBlock.dataUrl, settings.resolution);
      const res = generatePbrPixels(full.rgba, full.width, full.height, settings);

      const mapKinds: PbrMapKind[] = ['height', 'normal', 'roughness', 'metallic', 'ao', 'edge'];
      const entries = {} as Record<PbrMapKind, ImageDataBlock>;
      const niceLabel: Record<PbrMapKind, string> = {
        height: 'Height',
        normal: 'Normal',
        roughness: settings.roughness.outputMode === 'smoothness' ? 'Smoothness' : 'Roughness',
        metallic: 'Metallic',
        ao: 'AO',
        edge: 'Edge',
      };

      for (const kind of mapKinds) {
        const dataUrl = rgbaToDataUrl(res.maps[kind], res.width, res.height);
        entries[kind] = {
          id: `pbr-${sourceBlock.id}-${kind}`,
          name: `${sourceBlock.name} · ${niceLabel[kind]}`,
          dataUrl,
          width: res.width,
          height: res.height,
        };
      }

      onSaveImageBlocks((curr) => {
        const next = [...curr];
        for (const kind of mapKinds) {
          const item = entries[kind];
          const idx = next.findIndex((b) => b.id === item.id);
          if (idx >= 0) next[idx] = item;
          else next.push(item);
        }
        return next;
      });

      if (applyToNodes) {
        const graph = buildPbrNodeGraphFromMaps({
          currentNodes,
          currentLinks,
          diffuse: {
            blockId: sourceBlock.id,
            name: sourceBlock.name,
            dataUrl: sourceBlock.dataUrl,
          },
          normal: wireFlags.normal
            ? {
                blockId: entries.normal.id,
                name: entries.normal.name,
                dataUrl: entries.normal.dataUrl,
              }
            : undefined,
          roughness: wireFlags.roughness
            ? {
                blockId: entries.roughness.id,
                name: entries.roughness.name,
                dataUrl: entries.roughness.dataUrl,
              }
            : undefined,
          metallic: wireFlags.metallic
            ? {
                blockId: entries.metallic.id,
                name: entries.metallic.name,
                dataUrl: entries.metallic.dataUrl,
              }
            : undefined,
          ao: wireFlags.ao
            ? {
                blockId: entries.ao.id,
                name: entries.ao.name,
                dataUrl: entries.ao.dataUrl,
              }
            : undefined,
          height: wireFlags.height
            ? {
                blockId: entries.height.id,
                name: entries.height.name,
                dataUrl: entries.height.dataUrl,
              }
            : undefined,
        });
        onApplyGraph(graph.materialNodes, graph.materialLinks);
        onClose();
      } else {
        setStatusMsg(`6 PBR maps (${res.width}×${res.height}) disimpan ke Data-Blocks.`);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal membuat PBR maps.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[150] bg-black/75 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4">
      <div className="w-full sm:max-w-3xl max-h-[94vh] bg-[#151a23] border border-white/10 rounded-t-2xl sm:rounded-2xl shadow-2xl flex flex-col overflow-hidden text-slate-100">
        {/* Header */}
        <header className="shrink-0 px-4 py-3 border-b border-white/10 bg-[#1a202b] flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-lg bg-sky-500/20 text-sky-300 flex items-center justify-center shrink-0">
            <Sparkles className="w-4 h-4" />
          </div>
          <div className="min-w-0 flex-1">
            <h2 className="text-sm font-bold leading-tight">PBR Maps Generator</h2>
            <p className="text-[10px] text-slate-400 truncate">
              Diffuse → Height, Normal, Roughness, Metallic, AO &amp; Edge
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup PBR Generator"
            className="w-9 h-9 rounded-lg bg-[#252d3b] hover:bg-[#2f394a] flex items-center justify-center shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </header>

        {/* Scrollable body */}
        <div className="flex-1 min-h-0 overflow-y-auto p-3 sm:p-4 space-y-3">
          {/* Source picker */}
          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="Sumber Diffuse Image"
              value={sourceBlockId}
              onChange={(e) => setSourceBlockId(e.target.value)}
              className="flex-1 min-w-[160px] min-h-[38px] bg-[#10141c] border border-white/10 rounded-lg px-2.5 text-xs text-slate-100"
            >
              <option value="">Pilih gambar Diffuse / Albedo</option>
              {imageBlocks.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name} · {b.width}×{b.height}
                </option>
              ))}
            </select>
            <label className="min-h-[38px] px-3 rounded-lg bg-sky-500/15 hover:bg-sky-500/25 border border-sky-400/30 text-sky-200 text-xs font-semibold flex items-center gap-1.5 cursor-pointer shrink-0">
              <Upload className="w-3.5 h-3.5" />
              Import
              <input
                type="file"
                accept="image/*"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) handleUploadSource(file);
                  e.currentTarget.value = '';
                }}
              />
            </label>
            <select
              aria-label="Resolusi output"
              value={settings.resolution}
              onChange={(e) =>
                setSettings((prev) => ({
                  ...prev,
                  resolution: Number(e.target.value) as 256 | 512 | 1024,
                }))
              }
              className="min-h-[38px] bg-[#10141c] border border-white/10 rounded-lg px-2 text-xs text-slate-200"
            >
              <option value={256}>256 px</option>
              <option value={512}>512 px</option>
              <option value={1024}>1024 px</option>
            </select>
          </div>

          {!sourceBlock ? (
            <div className="rounded-xl border border-dashed border-white/15 bg-[#11161e] py-10 px-4 text-center space-y-2">
              <ImagePlus className="w-8 h-8 text-sky-300/70 mx-auto" />
              <div className="text-xs font-semibold text-slate-200">
                Belum ada gambar Diffuse dipilih
              </div>
              <p className="text-[11px] text-slate-400">
                Pilih Image Data-Block di atas atau tekan <span className="text-sky-300 font-semibold">Import</span> untuk menghasilkan seluruh PBR maps secara otomatis.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-[minmax(0,1fr)_minmax(0,1.05fr)] gap-3">
              {/* Left: Preview */}
              <div className="space-y-2">
                <div className="relative aspect-square w-full max-w-[320px] mx-auto rounded-xl overflow-hidden border border-white/15 bg-[#0c0f14]">
                  <canvas
                    ref={previewCanvasRef}
                    onClick={handlePreviewClick}
                    className={`w-full h-full object-contain ${pickingColor ? 'cursor-crosshair' : ''}`}
                  />
                  {pickingColor && (
                    <div className="absolute inset-x-2 top-2 rounded-md bg-amber-500/90 text-slate-950 px-2 py-1 text-[10px] font-bold text-center">
                      Ketuk area logam pada gambar
                    </div>
                  )}
                  <div className="absolute left-2 bottom-2 rounded bg-black/65 px-2 py-0.5 text-[10px] font-semibold text-slate-100">
                    {showDiffuse ? 'Diffuse (Sumber)' : MAP_TABS.find((t) => t.id === activeTab)?.label}
                    {tilePreview ? ' · 2×2' : ''}
                  </div>
                </div>

                {/* Preview toolbar */}
                <div className="flex items-center justify-center gap-1.5 flex-wrap">
                  <button
                    type="button"
                    onClick={() => setShowDiffuse((v) => !v)}
                    className={`min-h-[32px] px-2.5 rounded-lg border text-[10px] font-semibold ${
                      showDiffuse
                        ? 'bg-amber-500/20 border-amber-400/40 text-amber-200'
                        : 'bg-[#1f2632] border-white/10 text-slate-300'
                    }`}
                  >
                    {showDiffuse ? 'Tampilkan Map' : 'Bandingkan Diffuse'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setTilePreview((v) => !v)}
                    className={`min-h-[32px] px-2.5 rounded-lg border text-[10px] font-semibold flex items-center gap-1 ${
                      tilePreview
                        ? 'bg-violet-500/20 border-violet-400/40 text-violet-200'
                        : 'bg-[#1f2632] border-white/10 text-slate-300'
                    }`}
                  >
                    <Grid2x2 className="w-3 h-3" />
                    Tile 2×2
                  </button>
                  <button
                    type="button"
                    onClick={handleDownloadActive}
                    disabled={!generated}
                    className="min-h-[32px] px-2.5 rounded-lg border border-white/10 bg-[#1f2632] hover:bg-[#2a3342] text-slate-200 text-[10px] font-semibold flex items-center gap-1 disabled:opacity-40"
                  >
                    <Download className="w-3 h-3" />
                    PNG
                  </button>
                </div>

                {/* Map thumbnails strip */}
                <div className="flex gap-1.5 overflow-x-auto pb-1">
                  {MAP_TABS.map((tab) => {
                    const selected = activeTab === tab.id && !showDiffuse;
                    return (
                      <button
                        key={tab.id}
                        type="button"
                        onClick={() => {
                          setActiveTab(tab.id);
                          setShowDiffuse(false);
                        }}
                        className={`shrink-0 w-[62px] p-1 rounded-lg border transition-colors ${
                          selected
                            ? 'border-sky-400 bg-sky-500/15'
                            : 'border-white/10 bg-[#1b222e] hover:bg-[#232c3b]'
                        }`}
                      >
                        <canvas
                          ref={(el) => {
                            thumbRefs.current[tab.id] = el;
                          }}
                          className="w-full aspect-square rounded bg-black/50 object-cover"
                        />
                        <span className="block mt-1 text-[9px] font-semibold text-center truncate text-slate-200">
                          {tab.short}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Right: Controls */}
              <div className="space-y-3">
                <div className="rounded-xl border border-white/10 bg-[#1b222e] p-3 space-y-2.5">
                  <div>
                    <div className="text-xs font-bold text-slate-100">
                      {MAP_TABS.find((t) => t.id === activeTab)?.label}
                    </div>
                    <div className="text-[10px] text-slate-400">
                      {MAP_TABS.find((t) => t.id === activeTab)?.desc}
                    </div>
                  </div>

                  {activeTab === 'height' && (
                    <div className="space-y-2">
                      <SliderRow
                        label="Contrast"
                        value={settings.height.contrast}
                        min={0.2}
                        max={3}
                        step={0.05}
                        onChange={(v) => updateGroup('height', { contrast: v })}
                      />
                      <SliderRow
                        label="Bias"
                        value={settings.height.bias}
                        min={-0.5}
                        max={0.5}
                        step={0.02}
                        onChange={(v) => updateGroup('height', { bias: v })}
                      />
                      <SliderRow
                        label="Micro Detail"
                        value={settings.height.detailWeight}
                        min={0}
                        max={1}
                        step={0.02}
                        onChange={(v) => updateGroup('height', { detailWeight: v })}
                      />
                      <SliderRow
                        label="Blur"
                        value={settings.height.blur}
                        min={0}
                        max={10}
                        step={1}
                        format={(v) => `${Math.round(v)} px`}
                        onChange={(v) => updateGroup('height', { blur: Math.round(v) })}
                      />
                      <div className="flex gap-2 pt-1">
                        <button
                          type="button"
                          onClick={() =>
                            updateGroup('height', { autoNormalize: !settings.height.autoNormalize })
                          }
                          className={`flex-1 min-h-[30px] rounded-md border text-[10px] font-semibold ${
                            settings.height.autoNormalize
                              ? 'bg-sky-500/20 border-sky-400/40 text-sky-200'
                              : 'bg-[#121720] border-white/10 text-slate-400'
                          }`}
                        >
                          Auto Range
                        </button>
                        <button
                          type="button"
                          onClick={() => updateGroup('height', { invert: !settings.height.invert })}
                          className={`flex-1 min-h-[30px] rounded-md border text-[10px] font-semibold ${
                            settings.height.invert
                              ? 'bg-amber-500/20 border-amber-400/40 text-amber-200'
                              : 'bg-[#121720] border-white/10 text-slate-400'
                          }`}
                        >
                          Invert
                        </button>
                      </div>
                    </div>
                  )}

                  {activeTab === 'normal' && (
                    <div className="space-y-2">
                      <SliderRow
                        label="Strength"
                        value={settings.normal.strength}
                        min={0.2}
                        max={12}
                        step={0.1}
                        onChange={(v) => updateGroup('normal', { strength: v })}
                      />
                      <SliderRow
                        label="Softness"
                        value={settings.normal.softness}
                        min={0}
                        max={6}
                        step={0.5}
                        onChange={(v) => updateGroup('normal', { softness: v })}
                      />
                      <div className="grid grid-cols-2 gap-1.5 pt-1">
                        {(['opengl', 'directx'] as const).map((fmt) => (
                          <button
                            key={fmt}
                            type="button"
                            onClick={() => updateGroup('normal', { format: fmt })}
                            className={`min-h-[32px] rounded-md border text-[10px] font-semibold ${
                              settings.normal.format === fmt
                                ? 'bg-indigo-500/25 border-indigo-400/50 text-indigo-100'
                                : 'bg-[#121720] border-white/10 text-slate-400'
                            }`}
                          >
                            {fmt === 'opengl' ? 'OpenGL (Y+)' : 'DirectX (Y-)'}
                          </button>
                        ))}
                      </div>
                      <p className="text-[9px] text-slate-500">
                        Gunakan <span className="text-indigo-300">OpenGL (Y+)</span> untuk Three.js, Blender, dan Unity.
                      </p>
                    </div>
                  )}

                  {activeTab === 'roughness' && (
                    <div className="space-y-2">
                      <div className="grid grid-cols-2 gap-1.5">
                        {(['roughness', 'smoothness'] as const).map((mode) => (
                          <button
                            key={mode}
                            type="button"
                            onClick={() => updateGroup('roughness', { outputMode: mode })}
                            className={`min-h-[30px] rounded-md border text-[10px] font-semibold capitalize ${
                              settings.roughness.outputMode === mode
                                ? 'bg-teal-500/25 border-teal-400/50 text-teal-100'
                                : 'bg-[#121720] border-white/10 text-slate-400'
                            }`}
                          >
                            {mode === 'roughness' ? 'Roughness (PBR)' : 'Smoothness (Matz)'}
                          </button>
                        ))}
                      </div>
                      <SliderRow
                        label="Contrast"
                        value={settings.roughness.contrast}
                        min={0.2}
                        max={3}
                        step={0.05}
                        onChange={(v) => updateGroup('roughness', { contrast: v })}
                      />
                      <SliderRow
                        label="Brightness"
                        value={settings.roughness.brightness}
                        min={-0.6}
                        max={0.6}
                        step={0.02}
                        onChange={(v) => updateGroup('roughness', { brightness: v })}
                      />
                      <SliderRow
                        label="Height Weight"
                        value={settings.roughness.heightWeight}
                        min={0}
                        max={1}
                        step={0.02}
                        onChange={(v) => updateGroup('roughness', { heightWeight: v })}
                      />
                      <SliderRow
                        label="Min Output"
                        value={settings.roughness.minVal}
                        min={0}
                        max={1}
                        step={0.02}
                        onChange={(v) => updateGroup('roughness', { minVal: v })}
                      />
                      <SliderRow
                        label="Max Output"
                        value={settings.roughness.maxVal}
                        min={0}
                        max={1}
                        step={0.02}
                        onChange={(v) => updateGroup('roughness', { maxVal: v })}
                      />
                      <button
                        type="button"
                        onClick={() =>
                          updateGroup('roughness', { invert: !settings.roughness.invert })
                        }
                        className={`w-full min-h-[30px] rounded-md border text-[10px] font-semibold ${
                          settings.roughness.invert
                            ? 'bg-amber-500/20 border-amber-400/40 text-amber-200'
                            : 'bg-[#121720] border-white/10 text-slate-400'
                        }`}
                      >
                        Invert
                      </button>
                    </div>
                  )}

                  {activeTab === 'metallic' && (
                    <div className="space-y-2">
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() =>
                            updateGroup('metallic', {
                              useColorSample: !settings.metallic.useColorSample,
                            })
                          }
                          className={`flex-1 min-h-[30px] rounded-md border text-[10px] font-semibold ${
                            settings.metallic.useColorSample
                              ? 'bg-amber-500/20 border-amber-400/40 text-amber-200'
                              : 'bg-[#121720] border-white/10 text-slate-300'
                          }`}
                        >
                          {settings.metallic.useColorSample ? 'Mode: Color Mask' : 'Mode: Luminance'}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setShowDiffuse(true);
                            setPickingColor(true);
                          }}
                          className="min-h-[30px] px-2.5 rounded-md bg-sky-500/15 border border-sky-400/35 text-sky-200 text-[10px] font-semibold flex items-center gap-1"
                        >
                          <Pipette className="w-3 h-3" />
                          Pick
                        </button>
                      </div>
                      {settings.metallic.useColorSample ? (
                        <>
                          <div className="flex items-center justify-between text-[10px] text-slate-300">
                            <span>Warna Logam</span>
                            <ColorPicker
                              value={settings.metallic.sampleColor}
                              onChange={(sampleColor) =>
                                updateGroup('metallic', { sampleColor })
                              }
                              ariaLabel="Warna Logam"
                              swatchClassName="h-7 w-auto"
                              showHex
                            />
                          </div>
                          <SliderRow
                            label="Tolerance"
                            value={settings.metallic.colorTolerance}
                            min={0.05}
                            max={0.85}
                            step={0.01}
                            onChange={(v) => updateGroup('metallic', { colorTolerance: v })}
                          />
                        </>
                      ) : (
                        <SliderRow
                          label="Threshold"
                          value={settings.metallic.threshold}
                          min={0}
                          max={1}
                          step={0.01}
                          onChange={(v) => updateGroup('metallic', { threshold: v })}
                        />
                      )}
                      <SliderRow
                        label="Smoothness"
                        value={settings.metallic.smoothness}
                        min={0.02}
                        max={0.45}
                        step={0.01}
                        onChange={(v) => updateGroup('metallic', { smoothness: v })}
                      />
                      <SliderRow
                        label="Strength"
                        value={settings.metallic.baseStrength}
                        min={0}
                        max={1}
                        step={0.02}
                        onChange={(v) => updateGroup('metallic', { baseStrength: v })}
                      />
                      <button
                        type="button"
                        onClick={() =>
                          updateGroup('metallic', { invert: !settings.metallic.invert })
                        }
                        className={`w-full min-h-[30px] rounded-md border text-[10px] font-semibold ${
                          settings.metallic.invert
                            ? 'bg-amber-500/20 border-amber-400/40 text-amber-200'
                            : 'bg-[#121720] border-white/10 text-slate-400'
                        }`}
                      >
                        Invert
                      </button>
                    </div>
                  )}

                  {activeTab === 'ao' && (
                    <div className="space-y-2">
                      <SliderRow
                        label="Strength"
                        value={settings.ao.strength}
                        min={0}
                        max={4}
                        step={0.05}
                        onChange={(v) => updateGroup('ao', { strength: v })}
                      />
                      <SliderRow
                        label="Spread"
                        value={settings.ao.spread}
                        min={2}
                        max={20}
                        step={1}
                        format={(v) => `${Math.round(v)} px`}
                        onChange={(v) => updateGroup('ao', { spread: Math.round(v) })}
                      />
                      <SliderRow
                        label="Bias"
                        value={settings.ao.bias}
                        min={-0.3}
                        max={0.4}
                        step={0.02}
                        onChange={(v) => updateGroup('ao', { bias: v })}
                      />
                      <SliderRow
                        label="Contrast"
                        value={settings.ao.contrast}
                        min={0.3}
                        max={3}
                        step={0.05}
                        onChange={(v) => updateGroup('ao', { contrast: v })}
                      />
                    </div>
                  )}

                  {activeTab === 'edge' && (
                    <div className="space-y-2">
                      <SliderRow
                        label="Strength"
                        value={settings.edge.strength}
                        min={0.2}
                        max={6}
                        step={0.1}
                        onChange={(v) => updateGroup('edge', { strength: v })}
                      />
                      <SliderRow
                        label="Radius"
                        value={settings.edge.radius}
                        min={1}
                        max={8}
                        step={1}
                        format={(v) => `${Math.round(v)} px`}
                        onChange={(v) => updateGroup('edge', { radius: Math.round(v) })}
                      />
                      <SliderRow
                        label="Contrast"
                        value={settings.edge.contrast}
                        min={0.4}
                        max={3}
                        step={0.05}
                        onChange={(v) => updateGroup('edge', { contrast: v })}
                      />
                    </div>
                  )}
                </div>

                {/* Which maps to auto-wire */}
                <div className="rounded-xl border border-white/10 bg-[#1b222e] p-3 space-y-2">
                  <div className="text-[10px] uppercase tracking-wider text-slate-400 font-bold">
                    Sambungkan ke Principled BSDF
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {WIRE_KEYS.map((item) => {
                      const active = wireFlags[item.id];
                      return (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() =>
                            setWireFlags((prev) => ({ ...prev, [item.id]: !prev[item.id] }))
                          }
                          className={`min-h-[30px] px-2.5 rounded-md border text-[10px] font-semibold flex items-center gap-1 ${
                            active
                              ? 'bg-emerald-500/20 border-emerald-400/45 text-emerald-100'
                              : 'bg-[#121720] border-white/10 text-slate-400'
                          }`}
                        >
                          {active && <Check className="w-3 h-3" />}
                          {item.label}
                        </button>
                      );
                    })}
                  </div>
                  <p className="text-[9px] text-slate-500">
                    Tips: aktifkan <span className="text-slate-300">Height</span> hanya jika mesh memiliki subdivisi cukup agar displacement terlihat halus.
                  </p>
                </div>

                {error && (
                  <div className="rounded-lg bg-red-500/15 border border-red-400/35 px-3 py-2 text-[11px] text-red-200">
                    {error}
                  </div>
                )}
                {statusMsg && (
                  <div className="rounded-lg bg-emerald-500/15 border border-emerald-400/35 px-3 py-2 text-[11px] text-emerald-200">
                    {statusMsg}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>

        {/* Footer actions */}
        <footer className="shrink-0 border-t border-white/10 bg-[#1a202b] px-3 py-2.5 sm:px-4 flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setSettings(DEFAULT_PBR_SETTINGS)}
            className="min-h-[38px] px-3 rounded-lg bg-[#252d3b] hover:bg-[#2f394a] text-slate-200 text-[11px] font-semibold flex items-center gap-1.5"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Reset
          </button>
          <div className="flex-1" />
          <button
            type="button"
            disabled={!sourceBlock || busy}
            onClick={() => void bakeAndSave(false)}
            className="min-h-[38px] px-3 rounded-lg bg-[#252d3b] hover:bg-[#2f394a] border border-white/10 text-slate-100 text-[11px] font-semibold disabled:opacity-40"
          >
            {busy ? 'Memproses...' : 'Simpan Data-Block'}
          </button>
          <button
            type="button"
            disabled={!sourceBlock || busy}
            onClick={() => void bakeAndSave(true)}
            className="min-h-[38px] px-4 rounded-lg bg-sky-500 hover:bg-sky-400 text-slate-950 text-[11px] font-bold flex items-center gap-1.5 disabled:opacity-40"
          >
            <Sparkles className="w-3.5 h-3.5" />
            {busy ? 'Memproses...' : 'Generate & Pasang ke Node'}
          </button>
        </footer>
      </div>
    </div>
  );
};
