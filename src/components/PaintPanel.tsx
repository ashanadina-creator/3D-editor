import React, { useEffect, useRef, useState } from 'react';
import { ColorPicker } from './ColorPicker';
import {
  Brush,
  Download,
  Copy,
  Clipboard,
  Eraser,
  Grid,
  ImagePlus,
  Info,
  Layers,
  Lasso,
  Plus,
  Trash2,
  Eye,
  EyeOff,
  Move3d,
  Maximize2,
  Move,
  PaintBucket,
  Pipette,
  RotateCcw,
  Sparkles,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { MaterialNode, PaintSettings, SceneObject } from '../engine/types';
import { hasValidUVs } from '../engine/uvUnwrap';
import { useImageDataBlocks } from '../engine/dataBlocks';

interface PaintPanelProps {
  activeObject: SceneObject | undefined;
  objects: SceneObject[];
  paintSettings: PaintSettings;
  onUpdatePaintSettings: (patch: Partial<PaintSettings>) => void;
  onAutoUnwrap: () => void;
  onCommitTexture: (objectId: string, dataUrl: string, imageBlockId?: string) => void;
  onResetTexture: (objectId: string) => void;
  onDownloadTexture: () => void;
}

function getSurfaceColorImageNode(object: SceneObject | undefined): MaterialNode | undefined {
  if (!object) return undefined;
  const nodes = object.materialNodes ?? [];
  const links = object.materialLinks ?? [];
  const byId = new Map(nodes.map(node => [node.id, node]));
  const output = nodes.find(node => node.type === 'output');
  if (!output) return undefined;
  const surfaceLink = links.find(link => link.toNodeId === output.id && link.toSocket === 'surface');
  const shader = surfaceLink ? byId.get(surfaceLink.fromNodeId) : undefined;
  if (!shader || (shader.type !== 'principled' && shader.type !== 'diffuse')) return undefined;
  const colorSocket = shader.type === 'principled' ? 'baseColor' : 'color';
  const colorLink = links.find(link => link.toNodeId === shader.id && link.toSocket === colorSocket);
  if (!colorLink) return undefined;

  // Resolve only the color branch of the shader that reaches Material Output.
  const visited = new Set<string>();
  const findImage = (nodeId: string): MaterialNode | undefined => {
    if (visited.has(nodeId)) return undefined;
    visited.add(nodeId);
    const node = byId.get(nodeId);
    if (!node) return undefined;
    if (node.type === 'imageTexture') return node;
    for (const link of links.filter(item => item.toNodeId === node.id)) {
      const found = findImage(link.fromNodeId);
      if (found) return found;
    }
    return undefined;
  };
  return findImage(colorLink.fromNodeId);
}

const PAINT_SWATCHES = [
  '#f59e0b', '#ef4444', '#38bdf8', '#22c55e', '#a78bfa', '#ffffff', '#1e293b',
  '#f97316', '#eab308', '#14b8a6', '#0ea5e9', '#6366f1', '#a855f7', '#ec4899',
  '#8b5a2b', '#c4a47b', '#64748b', '#0f172a', '#84cc16', '#f43f5e',
];

export const PaintPanel: React.FC<PaintPanelProps> = ({
  activeObject,
  objects,
  paintSettings,
  onUpdatePaintSettings,
  onAutoUnwrap,
  onCommitTexture,
  onResetTexture,
  onDownloadTexture,
}) => {
  const [editorOpen, setEditorOpen] = useState(false);
  const [paintSwatches, setPaintSwatches] = useState<string[]>(PAINT_SWATCHES);
  const [toolSettingsOpen, setToolSettingsOpen] = useState(false);
  const toolHoldTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const toolHoldTriggeredRef = useRef(false);
  const [view, setView] = useState({ scale: 1, x: 0, y: 0 });
  const [activeTool, setActiveTool] = useState<'brush' | 'eraser' | 'fill' | 'pan' | 'new' | 'info' | 'unwrap' | 'reset' | 'select' | 'warp' | 'layers' | 'edit' | 'picker' | 'move'>('brush');
  const [brushHardness, setBrushHardness] = useState(85);
  const [brushFlow, setBrushFlow] = useState(100);
  const [brushSpacing, setBrushSpacing] = useState(18);
  const [brushBlend, setBrushBlend] = useState<GlobalCompositeOperation>('source-over');
  const [brushPreset, setBrushPreset] = useState<'hard' | 'soft' | 'airbrush' | 'pencil'>('hard');
  const [selection, setSelection] = useState<{x:number;y:number}[]>([]);
  const moveDragRef = useRef<{pointerId:number;startX:number;startY:number;dx:number;dy:number;source:HTMLCanvasElement;cutout:HTMLCanvasElement;hasSelection:boolean}|null>(null);
  const selectionDraftRef = useRef<{x:number;y:number}[]>([]);
  const [warpPoints, setWarpPoints] = useState<{x:number;y:number}[]>(Array.from({length:25},(_,i)=>({x:(i%5)*256,y:Math.floor(i/5)*256})));
  const [warpBounds, setWarpBounds] = useState({ x: 0, y: 0, width: 1024, height: 1024 });
  const [warpSourceUrl, setWarpSourceUrl] = useState<string | null>(null);
  const warpPreviewRef = useRef<HTMLCanvasElement | null>(null);
  const warpDragRef = useRef<number|null>(null);
  const [layers, setLayers] = useState<{id:string;name:string;dataUrl:string;visible:boolean;opacity:number}[]>([]);
  const [selectedLayerId, setSelectedLayerId] = useState('base');
  const [layersObjectId, setLayersObjectId] = useState<string | null>(null);
  const [imageBlocks, setImageBlocks] = useImageDataBlocks();
  const [clipboardImage, setClipboardImage] = useState<string | null>(null);
  const [selectedImageBlockId, setSelectedImageBlockId] = useState<string | null>(null);
  const importInputRef = useRef<HTMLInputElement | null>(null);
  const touchPointsRef = useRef<Map<number, { x: number; y: number }>>(new Map());
  const pinchRef = useRef<{ distance: number; scale: number; centerX: number; centerY: number; lastCenterX: number; lastCenterY: number } | null>(null);
  // Touch drawing is delayed briefly so a second finger can claim the gesture
  // for viewport navigation before the brush has a chance to mark the texture.
  const touchGestureLockedRef = useRef(false);
  const pendingTouchRef = useRef<{ pointerId: number; x: number; y: number } | null>(null);
  const touchDrawTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const strokeSaveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const spacePressedRef = useRef(false);
  const panRef = useRef<{ active: boolean; pointerId: number; lastX: number; lastY: number }>({
    active: false, pointerId: -1, lastX: 0, lastY: 0,
  });
  const paintCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const strokePreviewRef = useRef<HTMLCanvasElement | null>(null);
  const canvasReadyRef = useRef(false);
  const canvasRenderVersionRef = useRef(0);
  const layersBelowRef = useRef<HTMLCanvasElement | null>(null);
  const layersAboveRef = useRef<HTMLCanvasElement | null>(null);
  const uvOverlayRef = useRef<HTMLCanvasElement | null>(null);
  const drawingRef = useRef<{ active: boolean; lastX: number; lastY: number }>({
    active: false,
    lastX: 0,
    lastY: 0,
  });

  const uvReady = activeObject ? hasValidUVs(activeObject.mesh) : false;

  useEffect(() => {
    const existing = objects.filter(object => !!object.textureDataUrl);
    if (!existing.length) return;
    setImageBlocks(current => {
      let changed = false;
      const next = [...current];
      existing.forEach(object => {
        const id = 'image-' + object.id;
        const byId = next.findIndex(block => block.id === id);
        if (byId >= 0) {
          if (next[byId].dataUrl !== object.textureDataUrl) {
            next[byId] = { ...next[byId], dataUrl: object.textureDataUrl! };
            changed = true;
          }
        } else if (!next.some(block => block.dataUrl === object.textureDataUrl)) {
          next.push({ id, name: object.name + ' Image', dataUrl: object.textureDataUrl!, width: 1024, height: 1024 });
          changed = true;
        }
      });
      return changed ? next : current;
    });
  }, [objects]);

  useEffect(() => {
    if (!editorOpen) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.code === 'Space' && !(event.target instanceof HTMLInputElement)) {
        spacePressedRef.current = true;
        event.preventDefault();
      }
      if (event.key === 'Escape') setEditorOpen(false);
    };
    const handleKeyUp = (event: KeyboardEvent) => {
      if (event.code === 'Space') spacePressedRef.current = false;
    };
    const handleBlur = () => { spacePressedRef.current = false; };
    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('keyup', handleKeyUp);
    window.addEventListener('blur', handleBlur);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('keyup', handleKeyUp);
      window.removeEventListener('blur', handleBlur);
    };
  }, [editorOpen]);

  useEffect(() => {
    if (!activeObject) return;
    const linkedImage = getSurfaceColorImageNode(activeObject);
    const initial = linkedImage?.imageDataUrl || '';
    let stored: typeof layers = [];
    try {
      const raw = localStorage.getItem('uv-editor-layers-' + activeObject.id);
      if (raw) stored = JSON.parse(raw);
    } catch { stored = []; }
    const valid = stored.length > 0 && stored.every(item => typeof item.id === 'string' && typeof item.dataUrl === 'string');
    const initialLayers = initial
      ? (valid ? stored : [{ id: 'base', name: 'Base', dataUrl: initial, visible: true, opacity: 1 }])
      : [];
    setLayers(initialLayers); setLayersObjectId(activeObject.id);
    setSelectedLayerId(initialLayers[0]?.id ?? ''); setSelectedImageBlockId(
      imageBlocks.find(block => block.dataUrl === initial)?.id ?? null
    ); setSelection([]);
    setWarpPoints(Array.from({length:25},(_,i)=>({x:(i%5)*256,y:Math.floor(i/5)*256})));
  }, [activeObject?.id, editorOpen]);

  useEffect(() => {
    if (!activeObject || layersObjectId !== activeObject.id || layers.length === 0) return;
    try { localStorage.setItem('uv-editor-layers-' + activeObject.id, JSON.stringify(layers)); } catch { /* storage quota */ }
  }, [layers, layersObjectId, activeObject?.id]);

  const selectedLayer = layers.find(item => item.id === selectedLayerId);
  // A brush stroke is already drawn directly onto the active canvas. Skip the
  // image reload caused by persisting that stroke, otherwise the canvas flashes
  // while the data URL is decoded again.
  const skipNextActiveCanvasRenderRef = useRef(false);
  useEffect(() => {
    const linkedNode = getSurfaceColorImageNode(activeObject);
    if (!linkedNode?.imageBlockId || !imageBlocks.some(block => block.id === linkedNode.imageBlockId)) return;
    if (!linkedNode?.imageBlockId || linkedNode.imageBlockId === selectedImageBlockId) return;
    const block = imageBlocks.find(item => item.id === linkedNode.imageBlockId);
    if (!block) return;
    setSelectedImageBlockId(block.id);
    setLayers([{ id: 'base', name: 'Base', dataUrl: block.dataUrl, visible: true, opacity: 1 }]);
    setLayersObjectId(activeObject?.id ?? null);
    setSelectedLayerId('base');
  }, [activeObject?.id, activeObject?.materialNodes, imageBlocks, selectedImageBlockId]);
  useEffect(() => {
    if (skipNextActiveCanvasRenderRef.current) {
      skipNextActiveCanvasRenderRef.current = false;
      return;
    }
    const canvas = paintCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d'); if (!ctx) return;
    const renderVersion = ++canvasRenderVersionRef.current;
    canvasReadyRef.current = false;
    ctx.clearRect(0, 0, 1024, 1024);
    if (!selectedLayer || !selectedLayer.visible) {
      canvasReadyRef.current = true;
      return;
    }
    const img = new Image();
    img.onload = () => {
      if (renderVersion !== canvasRenderVersionRef.current) return;
      ctx.clearRect(0, 0, 1024, 1024);
      ctx.drawImage(img, 0, 0, 1024, 1024);
      canvasReadyRef.current = true;
    };
    img.onerror = () => {
      if (renderVersion === canvasRenderVersionRef.current) canvasReadyRef.current = true;
    };
    img.src = selectedLayer.dataUrl;
  }, [selectedLayerId, selectedLayer?.dataUrl, selectedLayer?.visible, editorOpen]);

  const layerStackRenderVersionRef = useRef({ below: 0, above: 0 });
  const selectedLayerIndex = layers.findIndex(item => item.id === selectedLayerId);
  const surroundingLayerSignature = JSON.stringify(
    layers.filter((_, index) => index !== selectedLayerIndex)
      .map(layer => [layer.id, layer.dataUrl, layer.visible, layer.opacity])
  );
  useEffect(() => {
    const below = layersBelowRef.current, above = layersAboveRef.current;
    if (!below || !above) return;
    const drawStack = (target: HTMLCanvasElement, stack: typeof layers, key: 'below' | 'above') => {
      const ctx = target.getContext('2d');
      if (!ctx) return;
      const version = ++layerStackRenderVersionRef.current[key];
      ctx.clearRect(0, 0, 1024, 1024);
      const visible = stack.filter(layer => layer.visible);
      let index = 0;
      const drawNext = () => {
        if (version !== layerStackRenderVersionRef.current[key]) return;
        const layer = visible[index++];
        if (!layer) return;
        const img = new Image();
        img.onload = () => {
          if (version !== layerStackRenderVersionRef.current[key]) return;
          ctx.globalAlpha = layer.opacity;
          ctx.drawImage(img, 0, 0, 1024, 1024);
          ctx.globalAlpha = 1;
          drawNext();
        };
        img.onerror = drawNext;
        img.src = layer.dataUrl;
      };
      drawNext();
    };
    const index = layers.findIndex(item => item.id === selectedLayerId);
    drawStack(below, index < 0 ? [] : layers.slice(0, index), 'below');
    drawStack(above, index < 0 ? [] : layers.slice(index + 1), 'above');
  }, [surroundingLayerSignature, selectedLayerIndex, selectedLayerId, editorOpen]);

  const commitLayers = (next: typeof layers, imageBlockId?: string) => {
    if (!activeObject) return;
    setLayers(next);
    const blockId = imageBlockId || selectedImageBlockId || 'image-' + activeObject.id;
    const output = document.createElement('canvas');
    output.width = 1024;
    output.height = 1024;
    const ctx = output.getContext('2d');
    if (!ctx) return;
    const visible = next.filter(item => item.visible);
    let index = 0;
    const draw = () => {
      const layer = visible[index++];
      if (!layer) {
        const dataUrl = output.toDataURL('image/png');
        setImageBlocks(current => {
          const existing = current.find(item => item.id === blockId);
          const record = { id: blockId, name: existing?.name || activeObject.name + ' Image', dataUrl, width: 1024, height: 1024 };
          return existing ? current.map(item => item.id === blockId ? record : item) : [...current, record];
        });
        setSelectedImageBlockId(blockId);
        onCommitTexture(activeObject.id, dataUrl, blockId);
        return;
      }
      const img = new Image();
      img.onload = () => {
        ctx.globalAlpha = layer.opacity;
        ctx.drawImage(img, 0, 0, 1024, 1024);
        ctx.globalAlpha = 1;
        draw();
      };
      img.onerror = draw;
      img.src = layer.dataUrl;
    };
    draw();
  };
  const importImageFile = (file?: File) => {
    if (!file || !file.type.startsWith('image/')) return;
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const canvas = document.createElement('canvas'); canvas.width = 1024; canvas.height = 1024;
        const ctx = canvas.getContext('2d'); if (!ctx) return;
        const scale = Math.min(1024 / img.width, 1024 / img.height);
        const width = img.width * scale, height = img.height * scale;
        ctx.drawImage(img, (1024 - width) / 2, (1024 - height) / 2, width, height);
        const dataUrl = canvas.toDataURL('image/png');
        const id = 'image-' + Date.now();
        const name = file.name.replace(/\.[^.]+$/, '') || 'Imported Image';
        setImageBlocks(current => [...current, { id, name, dataUrl, width: 1024, height: 1024 }]);
        setSelectedImageBlockId(id);
        commitLayers([{ id: 'base', name: 'Base', dataUrl, visible: true, opacity: 1 }], id);
        setSelectedLayerId('base'); setActiveTool('brush');
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  };
  const openImageBlock = (block: {id:string;name:string;dataUrl:string;width:number;height:number}) => {
    setSelectedImageBlockId(block.id);
    commitLayers([{ id: 'base', name: 'Base', dataUrl: block.dataUrl, visible: true, opacity: 1 }], block.id);
    setSelectedLayerId('base');
    setActiveTool('brush');
  };

  const saveActiveLayer = () => {
    if (strokeSaveTimerRef.current) {
      clearTimeout(strokeSaveTimerRef.current);
      strokeSaveTimerRef.current = null;
    }
    const canvas = paintCanvasRef.current;
    if (!canvas || !selectedLayerId || !activeObject) return;
    const dataUrl = canvas.toDataURL('image/png');
    skipNextActiveCanvasRenderRef.current = true;
    setLayers(current => {
      const next = current.map(item => item.id === selectedLayerId ? { ...item, dataUrl } : item);
      return next;
    });
    const blockId = selectedImageBlockId || 'image-' + activeObject.id;
    setImageBlocks(current => {
      const existing = current.find(block => block.id === blockId);
      const record = { id: blockId, name: existing?.name || activeObject.name + ' Image', dataUrl, width: 1024, height: 1024 };
      return existing
        ? current.map(block => block.id === blockId ? record : block)
        : [...current, record];
    });
    setSelectedImageBlockId(blockId);
    onCommitTexture(activeObject.id, dataUrl, blockId);
  };

  // Draw UV wireframe overlay on separate non-exported canvas
  useEffect(() => {
    const canvas = uvOverlayRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, canvas.width, canvas.height);

    if (!activeObject || !paintSettings.showUvOverlay || !uvReady) return;

    const w = canvas.width;
    const h = canvas.height;
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.85)';
    ctx.fillStyle = 'rgba(56, 189, 248, 0.08)';
    ctx.lineWidth = 1;

    for (const face of activeObject.mesh.faces) {
      if (!face.uvs || face.uvs.length < 3) continue;
      ctx.beginPath();
      face.uvs.forEach(([u, v], idx) => {
        const px = u * w;
        const py = (1 - v) * h;
        if (idx === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      });
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }
  }, [activeObject, paintSettings.showUvOverlay, uvReady, editorOpen]);

  if (!activeObject) {
    return <p className="text-xs text-slate-400">Pilih objek terlebih dahulu.</p>;
  }

  const getCanvasPoint = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = paintCanvasRef.current!;
    const rect = canvas.getBoundingClientRect();
    return {
      x: ((e.clientX - rect.left) / rect.width) * canvas.width,
      y: ((e.clientY - rect.top) / rect.height) * canvas.height,
    };
  };

  const draw2DSegment = (x0: number, y0: number, x1: number, y1: number, target: HTMLCanvasElement | null = paintCanvasRef.current) => {
    const canvas = target;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dist = Math.hypot(x1 - x0, y1 - y0);
    const spacing = Math.max(1, paintSettings.size * brushSpacing / 100);
    const steps = Math.max(1, Math.ceil(dist / spacing));
    const radius = Math.max(0.5, paintSettings.size * 0.5);
    const hardness = brushPreset === 'hard' ? Math.max(brushHardness, 92) : brushPreset === 'soft' ? Math.min(brushHardness, 45) : brushPreset === 'airbrush' ? Math.min(brushHardness, 12) : 100;

    ctx.save();
    ctx.globalAlpha = paintSettings.opacity * brushFlow / 100;
    ctx.globalCompositeOperation = activeTool === 'eraser' ? 'destination-out' : brushBlend;
    if (selection.length >= 3) { ctx.beginPath(); selection.forEach((p,i)=>i===0?ctx.moveTo(p.x,p.y):ctx.lineTo(p.x,p.y)); ctx.closePath(); ctx.clip(); }
    for (let s = 0; s <= steps; s++) {
      const t = s / steps;
      const px = x0 + (x1 - x0) * t;
      const py = y0 + (y1 - y0) * t;
      ctx.beginPath();
      ctx.arc(px, py, radius, 0, Math.PI * 2);
      if (hardness >= 99 || brushPreset === 'pencil') {
        ctx.fillStyle = paintSettings.color;
      } else {
        const gradient = ctx.createRadialGradient(px, py, radius * hardness / 100, px, py, radius);
        gradient.addColorStop(0, paintSettings.color);
        gradient.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = gradient;
      }
      ctx.fill();
    }
    ctx.restore();
  };

  const beginBufferedStroke = (x: number, y: number) => {
    const preview = strokePreviewRef.current;
    if (!preview) return;
    const previewContext = preview.getContext('2d');
    if (!previewContext) return;
    previewContext.clearRect(0, 0, preview.width, preview.height);
    // Erasing needs a copy of the current layer so destination-out affects
    // the existing pixels, not just an empty transparent preview.
    if (activeTool === 'eraser' && paintCanvasRef.current) {
      previewContext.drawImage(paintCanvasRef.current, 0, 0);
    }
    drawingRef.current = { active: true, lastX: x, lastY: y };
    draw2DSegment(x, y, x, y, preview);
  };

  const cancelBufferedStroke = () => {
    drawingRef.current.active = false;
    const preview = strokePreviewRef.current;
    preview?.getContext('2d')?.clearRect(0, 0, preview.width, preview.height);
  };

  const finishBufferedStroke = () => {
    if (!drawingRef.current.active) return;
    drawingRef.current.active = false;
    const canvas = paintCanvasRef.current;
    const preview = strokePreviewRef.current;
    if (canvas && preview) {
      const context = canvas.getContext('2d');
      if (context) {
        if (activeTool === 'eraser') context.clearRect(0, 0, canvas.width, canvas.height);
        context.drawImage(preview, 0, 0);
      }
      preview.getContext('2d')?.clearRect(0, 0, preview.width, preview.height);
    }
    scheduleActiveLayerSave();
  };

  const scheduleActiveLayerSave = () => {
    if (strokeSaveTimerRef.current) clearTimeout(strokeSaveTimerRef.current);
    strokeSaveTimerRef.current = setTimeout(() => {
      strokeSaveTimerRef.current = null;
      saveActiveLayer();
    }, 350);
  };

  const handleCanvasPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (touchGestureLockedRef.current || e.pointerType === 'touch' && (activeTool === 'brush' || activeTool === 'eraser')) {
      e.preventDefault();
      e.stopPropagation();
      return;
    }
    e.stopPropagation();
    if (toolSettingsOpen) {
      setToolSettingsOpen(false);
      drawingRef.current.active = false;
      selectionDraftRef.current = [];
      warpDragRef.current = null;
      return;
    }
    if (activeTool === 'picker') {
      const pt = getCanvasPoint(e);
      const ctx = paintCanvasRef.current?.getContext('2d', { willReadFrequently: true });
      if (ctx) {
        try {
          const pixel = ctx.getImageData(Math.max(0, Math.min(1023, Math.floor(pt.x))), Math.max(0, Math.min(1023, Math.floor(pt.y))), 1, 1).data;
          if (pixel[3] > 0) {
            const hex = '#' + Array.from(pixel.slice(0, 3)).map(value => value.toString(16).padStart(2, '0')).join('');
            onUpdatePaintSettings({ color: hex });
          }
        } catch { /* Canvas may be unavailable or tainted. */ }
      }
      return;
    }
    if (activeTool === 'move') {
      const pt = getCanvasPoint(e);
      const canvas = paintCanvasRef.current;
      const ctx = canvas?.getContext('2d');
      if (!canvas || !ctx || !canvasReadyRef.current) return;
      const source = document.createElement('canvas');
      source.width = source.height = 1024;
      const sourceCtx = source.getContext('2d');
      const cutout = document.createElement('canvas');
      cutout.width = cutout.height = 1024;
      const cutoutCtx = cutout.getContext('2d');
      if (!sourceCtx || !cutoutCtx) return;
      sourceCtx.drawImage(canvas, 0, 0);
      const hasSelection = selection.length >= 3;
      if (hasSelection) {
        cutoutCtx.save();
        cutoutCtx.beginPath();
        selection.forEach((point, index) => index === 0 ? cutoutCtx.moveTo(point.x, point.y) : cutoutCtx.lineTo(point.x, point.y));
        cutoutCtx.closePath();
        cutoutCtx.clip();
        cutoutCtx.drawImage(source, 0, 0);
        cutoutCtx.restore();
      } else {
        cutoutCtx.drawImage(source, 0, 0);
      }
      moveDragRef.current = { pointerId: e.pointerId, startX: pt.x, startY: pt.y, dx: 0, dy: 0, source, cutout, hasSelection };
      e.currentTarget.setPointerCapture(e.pointerId);
      return;
    }
    if (activeTool === 'select') { const pt=getCanvasPoint(e); selectionDraftRef.current=[pt]; setSelection([pt]); e.currentTarget.setPointerCapture(e.pointerId); return; }
    if (activeTool === 'warp') { const pt=getCanvasPoint(e); let nearest=0; for(let i=1;i<warpPoints.length;i++) if(Math.hypot(warpPoints[i].x-pt.x,warpPoints[i].y-pt.y)<Math.hypot(warpPoints[nearest].x-pt.x,warpPoints[nearest].y-pt.y)) nearest=i; if(Math.hypot(warpPoints[nearest].x-pt.x,warpPoints[nearest].y-pt.y)<90){warpDragRef.current=nearest;e.currentTarget.setPointerCapture(e.pointerId);} return; }
    if (activeTool === 'pan' || spacePressedRef.current || e.button === 1 || e.pointerType === 'touch' && touchPointsRef.current.size > 1) return;
    const canvas = paintCanvasRef.current;
    if (!canvas || !canvasReadyRef.current) return;
    const activeLayer = layers.find(item => item.id === selectedLayerId);
    if (!activeLayer || !activeLayer.visible) return;

    // Painting never changes mesh UVs implicitly.
    const pt = getCanvasPoint(e);
    if (activeTool === 'fill') {
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.save();
        ctx.save();
        if(selection.length>=3){ctx.beginPath();selection.forEach((p,i)=>i===0?ctx.moveTo(p.x,p.y):ctx.lineTo(p.x,p.y));ctx.closePath();ctx.clip();}
        ctx.globalAlpha = paintSettings.opacity; ctx.fillStyle = paintSettings.color; ctx.fillRect(0,0,canvas.width,canvas.height); ctx.restore();
        ctx.restore();
        saveActiveLayer();
      }
      return;
    }

    e.currentTarget.setPointerCapture(e.pointerId);
    beginBufferedStroke(pt.x, pt.y);
  };

  const handleCanvasPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (touchGestureLockedRef.current || e.pointerType === 'touch' && (activeTool === 'brush' || activeTool === 'eraser')) return;
    if (activeTool === 'move' && moveDragRef.current?.pointerId === e.pointerId) {
      const drag = moveDragRef.current;
      const pt = getCanvasPoint(e);
      drag.dx = pt.x - drag.startX;
      drag.dy = pt.y - drag.startY;
      const canvas = paintCanvasRef.current;
      const ctx = canvas?.getContext('2d');
      if (!ctx) return;
      ctx.clearRect(0, 0, 1024, 1024);
      if (drag.hasSelection) {
        ctx.drawImage(drag.source, 0, 0);
        ctx.save();
        ctx.beginPath();
        selection.forEach((point, index) => index === 0 ? ctx.moveTo(point.x, point.y) : ctx.lineTo(point.x, point.y));
        ctx.closePath();
        ctx.clip();
        ctx.clearRect(0, 0, 1024, 1024);
        ctx.restore();
      }
      ctx.drawImage(drag.cutout, drag.dx, drag.dy);
      return;
    }
    if(activeTool==='select' && selectionDraftRef.current.length){const pt=getCanvasPoint(e);const next=[...selectionDraftRef.current,pt];selectionDraftRef.current=next;setSelection(next);return;}
    if(activeTool==='warp' && warpDragRef.current!==null){const pt=getCanvasPoint(e);setWarpPoints(current=>current.map((p,i)=>i===warpDragRef.current?pt:p));return;}
    if (!drawingRef.current.active || activeTool === 'pan') return;
    const pt = getCanvasPoint(e);
    draw2DSegment(drawingRef.current.lastX, drawingRef.current.lastY, pt.x, pt.y, strokePreviewRef.current);
    drawingRef.current.lastX = pt.x;
    drawingRef.current.lastY = pt.y;
  };

  const handleCanvasPointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (touchGestureLockedRef.current || e.pointerType === 'touch' && (activeTool === 'brush' || activeTool === 'eraser')) return;
    if (activeTool === 'move' && moveDragRef.current?.pointerId === e.pointerId) {
      const drag = moveDragRef.current;
      moveDragRef.current = null;
      if (Math.abs(drag.dx) > 0.01 || Math.abs(drag.dy) > 0.01) saveActiveLayer();
      return;
    }
    if(activeTool==='select' && selectionDraftRef.current.length){selectionDraftRef.current=[];return;}
    if(activeTool==='warp' && warpDragRef.current!==null){warpDragRef.current=null;return;}
    if (!drawingRef.current.active) return;
    finishBufferedStroke();
  };

  const renderWarp = (source: HTMLCanvasElement, target: HTMLCanvasElement, points: {x:number;y:number}[], bounds: {x:number;y:number;width:number;height:number}, polygon: {x:number;y:number}[]) => {
    const ctx = target.getContext('2d'); if (!ctx) return;
    ctx.clearRect(0, 0, 1024, 1024);
    ctx.drawImage(source, 0, 0);
    if (polygon.length >= 3) {
      ctx.save();
      ctx.beginPath(); polygon.forEach((p, i) => i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)); ctx.closePath();
      ctx.clip(); ctx.clearRect(0, 0, 1024, 1024);
      const triangle = (a:{x:number;y:number}, b:{x:number;y:number}, c:{x:number;y:number}, A:{x:number;y:number}, B:{x:number;y:number}, C:{x:number;y:number}) => {
        const den=a.x*(b.y-c.y)+b.x*(c.y-a.y)+c.x*(a.y-b.y); if(Math.abs(den)<0.001)return;
        const aa=(A.x*(b.y-c.y)+B.x*(c.y-a.y)+C.x*(a.y-b.y))/den;
        const cc=(A.y*(b.y-c.y)+B.y*(c.y-a.y)+C.y*(a.y-b.y))/den;
        const bb=(A.x*(c.x-b.x)+B.x*(a.x-c.x)+C.x*(b.x-a.x))/den;
        const dd=(A.y*(c.x-b.x)+B.y*(a.x-c.x)+C.y*(b.x-a.x))/den;
        const ee=(A.x*(b.x*c.y-c.x*b.y)+B.x*(c.x*a.y-a.x*c.y)+C.x*(a.x*b.y-b.x*a.y))/den;
        const ff=(A.y*(b.x*c.y-c.x*b.y)+B.y*(c.x*a.y-a.x*c.y)+C.y*(a.x*b.y-b.x*a.y))/den;
        ctx.save(); ctx.beginPath(); ctx.moveTo(A.x,A.y); ctx.lineTo(B.x,B.y); ctx.lineTo(C.x,C.y); ctx.closePath(); ctx.clip();
        ctx.transform(aa,cc,bb,dd,ee,ff); ctx.drawImage(source,0,0); ctx.restore();
      };
      for(let y=0;y<4;y++) for(let x=0;x<4;x++) {
        const i=y*5+x;
        const a={x:bounds.x+x*bounds.width/4,y:bounds.y+y*bounds.height/4};
        const b={x:bounds.x+(x+1)*bounds.width/4,y:a.y};
        const cc={x:a.x,y:bounds.y+(y+1)*bounds.height/4};
        const d={x:b.x,y:cc.y};
        triangle(a,b,d,points[i],points[i+1],points[i+6]);
        triangle(a,d,cc,points[i],points[i+6],points[i+5]);
      }
      ctx.restore();
    } else {
      const warped = document.createElement('canvas'); warped.width=1024; warped.height=1024;
      const wctx = warped.getContext('2d'); if (!wctx) return;
      const triangle = (a:{x:number;y:number},b:{x:number;y:number},c:{x:number;y:number},A:{x:number;y:number},B:{x:number;y:number},C:{x:number;y:number}) => {
        const den=a.x*(b.y-c.y)+b.x*(c.y-a.y)+c.x*(a.y-b.y); if(Math.abs(den)<0.001)return;
        const aa=(A.x*(b.y-c.y)+B.x*(c.y-a.y)+C.x*(a.y-b.y))/den, cc=(A.y*(b.y-c.y)+B.y*(c.y-a.y)+C.y*(a.y-b.y))/den;
        const bb=(A.x*(c.x-b.x)+B.x*(a.x-c.x)+C.x*(b.x-a.x))/den, dd=(A.y*(c.x-b.x)+B.y*(a.x-c.x)+C.y*(b.x-a.x))/den;
        const ee=(A.x*(b.x*c.y-c.x*b.y)+B.x*(c.x*a.y-a.x*c.y)+C.x*(a.x*b.y-b.x*a.y))/den, ff=(A.y*(b.x*c.y-c.x*b.y)+B.y*(c.x*a.y-a.x*c.y)+C.y*(a.x*b.y-b.x*a.y))/den;
        wctx.save();wctx.beginPath();wctx.moveTo(A.x,A.y);wctx.lineTo(B.x,B.y);wctx.lineTo(C.x,C.y);wctx.closePath();wctx.clip();wctx.transform(aa,cc,bb,dd,ee,ff);wctx.drawImage(source,0,0);wctx.restore();
      };
      for(let y=0;y<4;y++)for(let x=0;x<4;x++){const i=y*5+x,a={x:x*256,y:y*256},b={x:(x+1)*256,y:y*256},cc={x:x*256,y:(y+1)*256},d={x:(x+1)*256,y:(y+1)*256};triangle(a,b,d,points[i],points[i+1],points[i+6]);triangle(a,d,cc,points[i],points[i+6],points[i+5]);}
      ctx.clearRect(0,0,1024,1024); ctx.drawImage(warped,0,0);
    }
  };

  useEffect(() => {
    if (activeTool !== 'warp' || !warpSourceUrl) return;
    const preview = warpPreviewRef.current; if (!preview) return;
    const source = document.createElement('canvas'); source.width=1024; source.height=1024;
    const img = new Image();
    img.onload = () => {
      source.getContext('2d')?.drawImage(img,0,0,1024,1024);
      renderWarp(source, preview, warpPoints, warpBounds, selection);
    };
    img.src = warpSourceUrl;
  }, [activeTool, warpSourceUrl, warpPoints, warpBounds, selection]);

  const startWarp = () => {
    const canvas = paintCanvasRef.current; if (!canvas) return;
    const polygon = selection.length >= 3 ? selection : [];
    const bounds = polygon.length ? {
      x: Math.max(0, Math.min(...polygon.map(p=>p.x))),
      y: Math.max(0, Math.min(...polygon.map(p=>p.y))),
      width: Math.max(1, Math.min(1024, Math.max(...polygon.map(p=>p.x))) - Math.max(0, Math.min(...polygon.map(p=>p.x)))),
      height: Math.max(1, Math.min(1024, Math.max(...polygon.map(p=>p.y))) - Math.max(0, Math.min(...polygon.map(p=>p.y)))),
    } : { x:0, y:0, width:1024, height:1024 };
    setWarpBounds(bounds);
    setWarpPoints(Array.from({length:25},(_,i)=>({x:bounds.x+(i%5)*bounds.width/4,y:bounds.y+Math.floor(i/5)*bounds.height/4})));
    setWarpSourceUrl(canvas.toDataURL('image/png'));
  };

  const applyWarp = () => {
    const canvas=paintCanvasRef.current, preview=warpPreviewRef.current; if(!canvas || !preview) return;
    const ctx=canvas.getContext('2d'); if(!ctx) return;
    ctx.clearRect(0,0,1024,1024); ctx.drawImage(preview,0,0);
    saveActiveLayer();
    setWarpSourceUrl(null);
  };

  const handleViewportWheel = (e: React.WheelEvent<HTMLElement>) => {
    e.preventDefault();
    // Wheel zoom is a navigation gesture too: never let an active tool continue.
    cancelBufferedStroke();
    selectionDraftRef.current = [];
    warpDragRef.current = null;
    pendingTouchRef.current = null;
    if (touchDrawTimerRef.current) clearTimeout(touchDrawTimerRef.current);
    touchDrawTimerRef.current = null;
    const rect = e.currentTarget.getBoundingClientRect();
    const cursorX = e.clientX - rect.left - rect.width / 2;
    const cursorY = e.clientY - rect.top - rect.height / 2;
    const factor = Math.exp(-e.deltaY * 0.0015);
    setView((current) => {
      const scale = Math.min(8, Math.max(0.2, current.scale * factor));
      const ratio = scale / current.scale;
      return {
        scale,
        x: cursorX - (cursorX - current.x) * ratio,
        y: cursorY - (cursorY - current.y) * ratio,
      };
    });
  };

  const handleViewportPointerDownCapture = (e: React.PointerEvent<HTMLElement>) => {
    if (e.pointerType === 'touch') {
      touchPointsRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (touchPointsRef.current.size >= 2) {
        // A second finger always wins: cancel any pending/in-progress canvas action.
        touchGestureLockedRef.current = true;
        pendingTouchRef.current = null;
        if (touchDrawTimerRef.current) clearTimeout(touchDrawTimerRef.current);
        touchDrawTimerRef.current = null;
        cancelBufferedStroke();
        selectionDraftRef.current = [];
        warpDragRef.current = null;
        const points = [...touchPointsRef.current.values()].slice(0, 2);
        const centerX = (points[0].x + points[1].x) / 2;
        const centerY = (points[0].y + points[1].y) / 2;
        pinchRef.current = {
          distance: Math.max(1, Math.hypot(points[1].x - points[0].x, points[1].y - points[0].y)),
          scale: view.scale,
          centerX, centerY, lastCenterX: centerX, lastCenterY: centerY,
        };
        drawingRef.current.active = false;
        e.preventDefault();
        e.stopPropagation();
        e.currentTarget.setPointerCapture(e.pointerId);
        return;
      }
      if (activeTool === 'pan') {
        e.preventDefault();
        e.stopPropagation();
        panRef.current = { active: true, pointerId: e.pointerId, lastX: e.clientX, lastY: e.clientY };
        e.currentTarget.setPointerCapture(e.pointerId);
        return;
      }
      if (activeTool === 'brush' || activeTool === 'eraser') {
        // Do not forward the first touch to the paint canvas yet. A pinch may
        // begin a few milliseconds later, and must never leave an accidental dot.
        touchGestureLockedRef.current = false;
        pendingTouchRef.current = { pointerId: e.pointerId, x: e.clientX, y: e.clientY };
        e.currentTarget.setPointerCapture(e.pointerId);
        e.preventDefault();
        e.stopPropagation();
        if (touchDrawTimerRef.current) clearTimeout(touchDrawTimerRef.current);
        touchDrawTimerRef.current = setTimeout(() => {
          const pending = pendingTouchRef.current;
          if (!pending || pending.pointerId !== e.pointerId ||
              touchGestureLockedRef.current || touchPointsRef.current.size !== 1) return;
          const canvas = paintCanvasRef.current;
          const layer = layers.find(item => item.id === selectedLayerId);
          if (!canvas || !canvasReadyRef.current || !layer?.visible) return;
          const rect = canvas.getBoundingClientRect();
          const x = ((pending.x - rect.left) / rect.width) * canvas.width;
          const y = ((pending.y - rect.top) / rect.height) * canvas.height;
          pendingTouchRef.current = null;
          beginBufferedStroke(x, y);
        }, 120);
        return;
      }
    }
    const shouldPan = e.button === 1 || (e.button === 0 && spacePressedRef.current);
    if (!shouldPan) return;
    e.preventDefault();
    e.stopPropagation();
    panRef.current = { active: true, pointerId: e.pointerId, lastX: e.clientX, lastY: e.clientY };
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handleViewportPointerMove = (e: React.PointerEvent<HTMLElement>) => {
    if (e.pointerType === 'touch' && pendingTouchRef.current?.pointerId === e.pointerId) {
      pendingTouchRef.current.x = e.clientX;
      pendingTouchRef.current.y = e.clientY;
      e.preventDefault();
      e.stopPropagation();
      return;
    }
    if (e.pointerType === 'touch' && touchGestureLockedRef.current) {
      if (pinchRef.current && touchPointsRef.current.has(e.pointerId)) {
      touchPointsRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
      const points = [...touchPointsRef.current.values()].slice(0, 2);
      if (points.length === 2) {
        const distance = Math.max(1, Math.hypot(points[1].x - points[0].x, points[1].y - points[0].y));
        const centerX = (points[0].x + points[1].x) / 2;
        const centerY = (points[0].y + points[1].y) / 2;
        const rect = e.currentTarget.getBoundingClientRect();
        const anchorX = pinchRef.current.centerX - rect.left - rect.width / 2;
        const anchorY = pinchRef.current.centerY - rect.top - rect.height / 2;
        const deltaX = centerX - pinchRef.current.lastCenterX;
        const deltaY = centerY - pinchRef.current.lastCenterY;
        pinchRef.current.lastCenterX = centerX;
        pinchRef.current.lastCenterY = centerY;
        const scale = Math.min(8, Math.max(0.2, pinchRef.current.scale * distance / pinchRef.current.distance));
        setView((current) => {
          const ratio = scale / current.scale;
          return { scale, x: anchorX - (anchorX - current.x) * ratio + deltaX,
            y: anchorY - (anchorY - current.y) * ratio + deltaY };
        });
      }
      e.preventDefault();
      e.stopPropagation();
      return;
      }
      return;
    }
    if (e.pointerType === 'touch' && drawingRef.current.active) {
      const canvas = paintCanvasRef.current;
      if (!canvas) return;
      const rect = canvas.getBoundingClientRect();
      const x = ((e.clientX - rect.left) / rect.width) * canvas.width;
      const y = ((e.clientY - rect.top) / rect.height) * canvas.height;
      draw2DSegment(drawingRef.current.lastX, drawingRef.current.lastY, x, y, strokePreviewRef.current);
      drawingRef.current.lastX = x;
      drawingRef.current.lastY = y;
      e.preventDefault();
      e.stopPropagation();
      return;
    }
    if (e.pointerType === 'touch' && panRef.current.active && panRef.current.pointerId === e.pointerId) {
      const dx = e.clientX - panRef.current.lastX;
      const dy = e.clientY - panRef.current.lastY;
      panRef.current.lastX = e.clientX;
      panRef.current.lastY = e.clientY;
      setView((current) => ({ ...current, x: current.x + dx, y: current.y + dy }));
      e.preventDefault();
      return;
    }
    if (!panRef.current.active || panRef.current.pointerId !== e.pointerId) return;
    const dx = e.clientX - panRef.current.lastX;
    const dy = e.clientY - panRef.current.lastY;
    panRef.current.lastX = e.clientX;
    panRef.current.lastY = e.clientY;
    setView((current) => ({ ...current, x: current.x + dx, y: current.y + dy }));
  };

  const handleViewportPointerUp = (e: React.PointerEvent<HTMLElement>) => {
    if (e.pointerType === 'touch') {
      const pending = pendingTouchRef.current;
      if (pending?.pointerId === e.pointerId) {
        if (touchDrawTimerRef.current) clearTimeout(touchDrawTimerRef.current);
        touchDrawTimerRef.current = null;
        pendingTouchRef.current = null;
        // Preserve a deliberate tap as a single brush dab.
        if (!touchGestureLockedRef.current && touchPointsRef.current.size === 1) {
          const canvas = paintCanvasRef.current;
          const layer = layers.find(item => item.id === selectedLayerId);
          if (canvas && canvasReadyRef.current && layer?.visible) {
            const rect = canvas.getBoundingClientRect();
            const x = ((e.clientX - rect.left) / rect.width) * canvas.width;
            const y = ((e.clientY - rect.top) / rect.height) * canvas.height;
            beginBufferedStroke(x, y);
            finishBufferedStroke();
          }
        }
      } else if (drawingRef.current.active && !touchGestureLockedRef.current) {
        finishBufferedStroke();
      }
      touchPointsRef.current.delete(e.pointerId);
      if (touchPointsRef.current.size < 2) pinchRef.current = null;
      if (touchPointsRef.current.size === 0) touchGestureLockedRef.current = false;
    }
    if (panRef.current.pointerId === e.pointerId) {
      panRef.current.active = false;
      panRef.current.pointerId = -1;
    }
  };

  const zoomBy = (factor: number) => {
    setView((current) => ({ ...current, scale: Math.min(8, Math.max(0.2, current.scale * factor)) }));
  };

  const resetView = () => setView({ scale: 1, x: 0, y: 0 });

  return (
    <>
      <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
        <div>
          <p className="text-sm font-semibold text-slate-100">UV Image Editor</p>
          <p className="text-xs text-slate-400 mt-0.5">Buka workspace UV layar penuh untuk mengedit texture.</p>
        </div>
        <button type="button" onClick={() => setEditorOpen(true)}
          className="min-h-[44px] px-4 rounded-xl bg-sky-500 hover:bg-sky-400 text-slate-950 text-xs font-bold flex items-center justify-center gap-2">
          <Maximize2 className="w-4 h-4" /> Buka UV Editor
        </button>
      </div>

      {editorOpen && (
        <div className="fixed inset-0 z-[100] w-screen h-[100dvh] bg-[#090b10] text-slate-100 flex flex-col overflow-hidden">
          <header className="h-14 sm:h-16 shrink-0 px-3 sm:px-5 border-b border-white/10 bg-[#11151d] flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-8 h-8 rounded-lg bg-sky-500/15 text-sky-300 flex items-center justify-center"><Grid className="w-4 h-4" /></div>
              <div className="min-w-0">
                <p className="text-sm font-bold leading-tight">UV Image Editor</p>
                <p className="text-[10px] sm:text-xs text-slate-400 truncate">{activeObject.name}</p>
              </div>
            </div>
            <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
              <button type="button" onClick={() => onUpdatePaintSettings({ showUvOverlay: !paintSettings.showUvOverlay })}
                title="Tampilkan UV wireframe" aria-pressed={paintSettings.showUvOverlay}
                className={`h-9 px-2.5 rounded-lg border text-xs flex items-center gap-1.5 ${paintSettings.showUvOverlay ? 'bg-sky-500/15 border-sky-400/50 text-sky-200' : 'bg-white/5 border-white/10 text-slate-300'}`}>
                <Grid className="w-4 h-4" /><span className="hidden sm:inline">UV Lines</span>
              </button>
              <button type="button" onClick={onDownloadTexture} title="Download texture PNG"
                className="h-9 px-2.5 rounded-lg bg-white/5 border border-white/10 text-xs text-slate-200 flex items-center gap-1.5">
                <Download className="w-4 h-4 text-emerald-400" /><span className="hidden sm:inline">Export PNG</span>
              </button>
              <button type="button" onClick={() => setEditorOpen(false)} aria-label="Tutup UV Editor"
                className="w-9 h-9 rounded-lg bg-white/5 hover:bg-red-500/20 border border-white/10 text-slate-300 flex items-center justify-center">
                <X className="w-4 h-4" />
              </button>
            </div>
          </header>

          <main
            className={`flex-1 min-h-0 relative overflow-hidden ${activeTool === 'pan' || panRef.current.active ? 'cursor-grab' : 'cursor-crosshair'}`}
            onWheel={handleViewportWheel}
            onPointerDownCapture={handleViewportPointerDownCapture}
            onPointerMove={handleViewportPointerMove}
            onPointerUp={handleViewportPointerUp}
            onPointerCancel={handleViewportPointerUp}
            onAuxClick={(e) => e.preventDefault()}
            style={{ touchAction: 'none',
              backgroundColor: '#090b10',
            }}>
            <div className="absolute inset-0 flex items-center justify-center overflow-visible pointer-events-none">
              {selectedLayer ? <div
                className="relative w-[min(100%,calc(100dvh-190px))] aspect-square rounded-sm shadow-[0_20px_100px_rgba(0,0,0,0.55)] overflow-hidden bg-transparent pointer-events-auto"
                style={{ transform: `translate(${view.x}px, ${view.y}px) scale(${view.scale})`, transformOrigin: 'center center' }}>
                <canvas ref={layersBelowRef} width={1024} height={1024} className="pointer-events-none absolute inset-0 z-0 w-full h-full" />
                <canvas ref={paintCanvasRef} width={1024} height={1024}
                  style={{ opacity: selectedLayer?.opacity ?? 1, touchAction: 'none' }}
                  onPointerDown={handleCanvasPointerDown} onPointerMove={handleCanvasPointerMove}
                  onPointerUp={handleCanvasPointerUp} onPointerCancel={handleCanvasPointerUp}
                  className="relative z-10 w-full h-full block cursor-crosshair" />
                <canvas ref={layersAboveRef} width={1024} height={1024} className="pointer-events-none absolute inset-0 z-20 w-full h-full" />
                <canvas ref={strokePreviewRef} width={1024} height={1024}
                  style={{ opacity: selectedLayer?.opacity ?? 1 }}
                  className="pointer-events-none absolute inset-0 z-30 w-full h-full" />
                {selection.length > 1 && <svg viewBox="0 0 1024 1024" className="pointer-events-none absolute inset-0 w-full h-full"><polygon points={selection.map(p=>p.x+','+p.y).join(' ')} fill="rgba(56,189,248,0.12)" stroke="#38bdf8" strokeWidth="3" strokeDasharray="10 7" /></svg>}
                {activeTool === 'warp' && <canvas ref={warpPreviewRef} width={1024} height={1024} className="pointer-events-none absolute inset-0 w-full h-full" />}
                {activeTool === 'warp' && <svg viewBox="0 0 1024 1024" className="pointer-events-none absolute inset-0 w-full h-full">{Array.from({length:5},(_,y)=><polyline key={'h'+y} points={warpPoints.slice(y*5,y*5+5).map(p=>p.x+','+p.y).join(' ')} fill="none" stroke="#38bdf8" strokeWidth="3"/>)}{Array.from({length:5},(_,x)=><polyline key={'v'+x} points={Array.from({length:5},(_,y)=>warpPoints[y*5+x]).map(p=>p.x+','+p.y).join(' ')} fill="none" stroke="#38bdf8" strokeWidth="3"/>)}{warpPoints.map((p,i)=><circle key={i} cx={p.x} cy={p.y} r="13" fill="#f59e0b" stroke="#fff" strokeWidth="3"/>)}</svg>}
                <canvas ref={uvOverlayRef} width={1024} height={1024}
                  className="pointer-events-none absolute inset-0 w-full h-full" />
                {!uvReady && <div className="absolute inset-0 pointer-events-none flex items-center justify-center">
                  <span className="px-3 py-2 rounded-lg bg-black/60 border border-white/10 text-xs text-slate-300">UV belum tersedia — gunakan Auto Unwrap</span>
                </div>}
              </div> : <div className="pointer-events-auto flex flex-col items-center justify-center gap-3 px-6 text-center">
                <ImagePlus className="w-10 h-10 text-slate-500" />
                <p className="text-sm font-semibold text-slate-200">No image in this UV workspace</p>
                <p className="text-xs text-slate-500 max-w-xs">Create an image data block or select an existing Image Texture block to start painting.</p>
                <button type="button" onClick={() => {
                  const canvas = document.createElement('canvas'); canvas.width = 1024; canvas.height = 1024;
                  const dataUrl = canvas.toDataURL('image/png');
                  const id = 'image-' + Date.now();
                  const block = { id, name: activeObject.name + ' Image', dataUrl, width: 1024, height: 1024 };
                  setImageBlocks(current => [...current, block]);
                  setSelectedImageBlockId(id);
                  setLayers([{ id: 'base', name: 'Base', dataUrl, visible: true, opacity: 1 }]);
                  setSelectedLayerId('base'); setActiveTool('brush');
                }} className="min-h-11 px-4 rounded-xl bg-sky-500 text-slate-950 text-xs font-bold">Add Image to Data Block</button>
              </div>}
            </div>
            {selectedLayer && <div className="absolute left-3 top-3 sm:left-5 sm:top-5 px-2.5 py-1.5 rounded-lg bg-[#11151d]/90 border border-white/10 text-[10px] text-slate-400 pointer-events-none">1024 × 1024 · Texture Canvas</div>}
            <div className="absolute right-3 top-3 sm:right-5 sm:top-5 flex items-center gap-1.5 rounded-lg bg-[#11151d]/95 border border-white/10 p-1.5 shadow-xl">
              <button type="button" onClick={() => zoomBy(0.8)} title="Zoom out" className="w-8 h-8 rounded-md hover:bg-white/10 flex items-center justify-center"><ZoomOut className="w-4 h-4" /></button>
              <button type="button" onClick={resetView} title="Reset view" className="min-w-14 h-8 px-2 rounded-md hover:bg-white/10 text-[11px] font-mono">{Math.round(view.scale * 100)}%</button>
              <button type="button" onClick={() => zoomBy(1.25)} title="Zoom in" className="w-8 h-8 rounded-md hover:bg-white/10 flex items-center justify-center"><ZoomIn className="w-4 h-4" /></button>
            </div>
            <div className="absolute left-3 bottom-3 sm:left-5 sm:bottom-5 px-2.5 py-1.5 rounded-lg bg-[#11151d]/90 border border-white/10 text-[10px] text-slate-400 pointer-events-none">
              Scroll: Zoom · 2 jari: Zoom + Pan · Tool Pan: Geser
            </div>
          </main>

          <div className="shrink-0 w-full bg-[#0c1017] border-t border-white/10 px-2 py-1.5">
            <div className="grid w-full grid-cols-[repeat(auto-fill,34px)] justify-between gap-x-1 gap-y-1.5">
              {paintSwatches.map((hex, index) => (
                <ColorPicker
                  key={index}
                  value={hex}
                  onChange={(color) => {
                    setPaintSwatches(current => current.map((swatch, swatchIndex) => swatchIndex === index ? color : swatch));
                    onUpdatePaintSettings({ color });
                  }}
                  onSwatchClick={() => onUpdatePaintSettings({ color: hex })}
                  holdToOpen
                  ariaLabel={`Swatch warna ${index + 1}`}
                  title={`Pilih warna ${hex}; tahan untuk mengedit swatch ini`}
                  swatchClassName="!w-[34px] !h-6 !rounded-sm !border-0"
                  borderClassName={paintSettings.color.toLowerCase() === hex.toLowerCase() ? "ring-inset ring-2 ring-white" : "border-0"}
                  className="!w-[34px] !h-6 !rounded-sm !border !border-white/10"
                  presets={paintSwatches}
                />
              ))}
            </div>
          </div>

          {toolSettingsOpen && <div className="absolute inset-x-0 bottom-[76px] z-30 max-h-[50dvh] overflow-y-auto overscroll-contain border-t border-white/15 bg-[#0c1017]/[0.98] shadow-[0_-12px_32px_rgba(0,0,0,0.45)]">
            <div className="min-h-[76px] rounded-xl border border-white/10 bg-[#0c1017] p-3">
                          {(activeTool === 'brush' || activeTool === 'eraser') && (
                            <div className="space-y-2.5">
                              <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-8 gap-y-2">
                                <label className="flex items-center gap-3 text-xs text-slate-300">
                                  <span className="w-14 shrink-0">Size</span>
                                  <input type="range" min={4} max={64} step={2} value={paintSettings.size}
                                    onChange={(e) => onUpdatePaintSettings({ size: parseInt(e.target.value, 10) })} className="touch-slider flex-1 min-w-0" />
                                  <span className="w-10 text-right font-mono-num">{paintSettings.size}px</span>
                                </label>
                                <label className="flex items-center gap-3 text-xs text-slate-300">
                                  <span className="w-14 shrink-0">Opacity</span>
                                  <input type="range" min={0.1} max={1} step={0.05} value={paintSettings.opacity}
                                    onChange={(e) => onUpdatePaintSettings({ opacity: parseFloat(e.target.value) })} className="touch-slider flex-1 min-w-0" />
                                  <span className="w-10 text-right font-mono-num">{Math.round(paintSettings.opacity * 100)}%</span>
                                </label>
                              </div>
                              <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-8 gap-y-2 border-t border-white/10 pt-2">
                                <label className="flex items-center gap-3 text-xs text-slate-300">
                                  <span className="w-14 shrink-0">Hardness</span>
                                  <input type="range" min={0} max={100} step={1} value={brushHardness} onChange={e => setBrushHardness(Number(e.target.value))} className="touch-slider flex-1 min-w-0" />
                                  <span className="w-10 text-right font-mono-num">{brushHardness}%</span>
                                </label>
                                <label className="flex items-center gap-3 text-xs text-slate-300">
                                  <span className="w-14 shrink-0">Flow</span>
                                  <input type="range" min={1} max={100} step={1} value={brushFlow} onChange={e => setBrushFlow(Number(e.target.value))} className="touch-slider flex-1 min-w-0" />
                                  <span className="w-10 text-right font-mono-num">{brushFlow}%</span>
                                </label>
                                <label className="flex items-center gap-3 text-xs text-slate-300">
                                  <span className="w-14 shrink-0">Spacing</span>
                                  <input type="range" min={1} max={100} step={1} value={brushSpacing} onChange={e => setBrushSpacing(Number(e.target.value))} className="touch-slider flex-1 min-w-0" />
                                  <span className="w-10 text-right font-mono-num">{brushSpacing}%</span>
                                </label>
                                <label className="flex items-center gap-2 text-xs text-slate-300 min-w-0">
                                  <span className="shrink-0">Preset</span>
                                  <select value={brushPreset} onChange={e => setBrushPreset(e.target.value as typeof brushPreset)} className="min-w-0 flex-1 h-9 rounded-lg bg-[#171d27] border border-white/10 px-2">
                                    <option value="hard">Hard Round</option><option value="soft">Soft Brush</option><option value="airbrush">Airbrush</option><option value="pencil">Pencil</option>
                                  </select>
                                </label>
                                <label className="flex items-center gap-2 text-xs text-slate-300 sm:col-span-2">
                                  <span className="shrink-0">Blend</span>
                                  <select value={brushBlend} onChange={e => setBrushBlend(e.target.value as GlobalCompositeOperation)} className="h-9 flex-1 rounded-lg bg-[#171d27] border border-white/10 px-2">
                                    <option value="source-over">Normal</option><option value="multiply">Multiply</option><option value="screen">Screen</option><option value="overlay">Overlay</option><option value="darken">Darken</option><option value="lighten">Lighten</option><option value="color-dodge">Color Dodge</option><option value="color-burn">Color Burn</option><option value="hard-light">Hard Light</option><option value="soft-light">Soft Light</option><option value="difference">Difference</option><option value="exclusion">Exclusion</option>
                                  </select>
                                </label>
                              </div>
                            </div>
                          )}
                          {activeTool === 'fill' && <div className="flex flex-wrap items-center gap-3 text-xs text-slate-300">
                            <span>Fill seluruh texture dengan warna terpilih.</span>
                            <button type="button" onClick={() => {
                              const canvas = paintCanvasRef.current;
                              const ctx = canvas?.getContext('2d');
                              if (!canvas || !ctx) return;
                              ctx.save(); if(selection.length>=3){ctx.beginPath();selection.forEach((p,i)=>i===0?ctx.moveTo(p.x,p.y):ctx.lineTo(p.x,p.y));ctx.closePath();ctx.clip();} ctx.globalAlpha = paintSettings.opacity; ctx.globalCompositeOperation = 'source-over';
                              ctx.fillStyle = paintSettings.color; ctx.fillRect(0, 0, canvas.width, canvas.height); ctx.restore();
                              saveActiveLayer();
                            }} className="h-9 px-3 rounded-lg bg-amber-500 text-slate-950 font-bold">Apply Fill</button>
                            <ColorPicker
                              value={paintSettings.color}
                              onChange={(color) => onUpdatePaintSettings({ color })}
                              ariaLabel="Fill color"
                              swatchClassName="h-9 w-auto"
                              showHex
                            />
                          </div>}
                          {activeTool === 'picker' && <p className="text-xs text-slate-300">Ketuk pixel pada gambar untuk mengambil warnanya sebagai warna aktif Brush dan Fill.</p>}
                          {activeTool === 'move' && <p className="text-xs text-slate-300">Seret untuk memindahkan area seleksi. Tanpa seleksi, seluruh isi layer aktif akan dipindahkan.</p>}
                          {activeTool === 'select' && <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-300"><span>Gambar area bebas untuk membatasi sapuan Brush dan Eraser.</span><button type="button" onClick={()=>setSelection([])} className="h-9 px-3 rounded-lg bg-white/10">Clear Selection</button></div>}
                          {activeTool === 'warp' && <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-300"><span>Seret titik kontrol grid untuk mendistorsi gambar seperti mesh warp Live2D.</span><div className="flex gap-2"><button type="button" onClick={()=>setWarpPoints(Array.from({length:25},(_,i)=>({x:warpBounds.x+(i%5)*warpBounds.width/4,y:warpBounds.y+Math.floor(i/5)*warpBounds.height/4})))} className="h-9 px-3 rounded-lg bg-white/10">Reset Mesh</button><button type="button" onClick={applyWarp} className="h-9 px-3 rounded-lg bg-amber-500 text-slate-950 font-bold">Apply Warp</button></div></div>}
                          {activeTool === 'layers' && <div className="space-y-2 text-xs text-slate-300"><div className="flex items-center justify-between"><span className="font-semibold">Texture Layers</span><button type="button" onClick={()=>{saveActiveLayer();const id='layer-'+Date.now();const c=document.createElement('canvas');c.width=1024;c.height=1024;setLayers(current=>[...current,{id,name:'Layer '+current.length,dataUrl:c.toDataURL('image/png'),visible:true,opacity:1}]);setSelectedLayerId(id);}} className="h-8 px-2.5 rounded-lg bg-sky-500 text-slate-950 font-bold flex items-center gap-1"><Plus className="w-3.5 h-3.5"/> Add Layer</button></div>{layers.slice().reverse().map(layer=><div key={layer.id} className={'flex items-center gap-2 rounded-lg p-2 border '+(selectedLayerId===layer.id?'border-amber-400 bg-amber-500/10':'border-white/10 bg-white/5')}><button type="button" onClick={()=>setLayers(current=>current.map(item=>item.id===layer.id?{...item,visible:!item.visible}:item))} className="p-1">{layer.visible?<Eye className="w-4 h-4"/>:<EyeOff className="w-4 h-4"/>}</button><button type="button" onClick={()=>setSelectedLayerId(layer.id)} className="flex-1 text-left">{layer.name}</button><input aria-label={'Opacity '+layer.name} type="range" min="0" max="1" step="0.05" value={layer.opacity} onChange={e=>setLayers(current=>current.map(item=>item.id===layer.id?{...item,opacity:Number(e.target.value)}:item))} className="w-20"/><button type="button" disabled={layers.length===1} onClick={()=>{const next=layers.filter(item=>item.id!==layer.id);setLayers(next);if(selectedLayerId===layer.id)setSelectedLayerId(next[0].id);}} className="p-1 text-red-300 disabled:opacity-30"><Trash2 className="w-4 h-4"/></button></div>)}<button type="button" onClick={()=>commitLayers(layers)} className="h-9 px-3 rounded-lg bg-emerald-500 text-slate-950 font-bold">Apply Layers to Texture</button></div>}
                          {activeTool === 'pan' && <p className="text-xs text-slate-300">Seret satu jari untuk menggeser canvas. Cubit dengan dua jari untuk zoom dan pan. Gunakan tombol Brush untuk kembali menggambar.</p>}
                          {activeTool === 'new' && <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-300">
                            <span>Buat texture PNG transparan baru 1024 × 1024 untuk objek aktif. Texture saat ini akan diganti.</span>
                            <button type="button" onClick={() => importInputRef.current?.click()} className="h-9 px-3 rounded-lg bg-emerald-500 text-slate-950 font-bold">Import Image</button>
                            <input ref={importInputRef} type="file" accept="image/*" className="hidden" onChange={e => { importImageFile(e.target.files?.[0]); e.currentTarget.value=''; }} />
                            <button type="button" onClick={() => {
                              if (!window.confirm('Buat gambar kosong baru? Texture saat ini pada objek aktif akan diganti.')) return;
                              const canvas = document.createElement('canvas');
                              canvas.width = 1024; canvas.height = 1024;
                              const blank = canvas.toDataURL('image/png');
                              const id = 'image-' + Date.now();
                              setImageBlocks(current => [...current, { id, name: activeObject.name + ' Image', dataUrl: blank, width: 1024, height: 1024 }]);
                              setSelectedImageBlockId(id);
                              commitLayers([{ id: 'base', name: 'Base', dataUrl: blank, visible: true, opacity: 1 }], id);
                              setSelectedLayerId('base'); setSelection([]);
                              setActiveTool('brush');
                            }} className="h-9 px-3 rounded-lg bg-sky-500 text-slate-950 font-bold">Create Image</button>
                          </div>}
                          {activeTool === 'edit' && <div className="flex flex-wrap items-center gap-2 text-xs text-slate-300">
                            <button type="button" onClick={() => {
                              const source=paintCanvasRef.current;if(!source)return;
                              const copy=document.createElement('canvas');copy.width=1024;copy.height=1024;const ctx=copy.getContext('2d');if(!ctx)return;
                              if(selection.length>=3){ctx.beginPath();selection.forEach((p,i)=>i===0?ctx.moveTo(p.x,p.y):ctx.lineTo(p.x,p.y));ctx.closePath();ctx.clip();}
                              ctx.drawImage(source,0,0);setClipboardImage(copy.toDataURL('image/png'));
                            }} className="h-9 px-3 rounded-lg bg-white/10 flex items-center gap-2"><Copy className="w-4 h-4"/> Copy Selection</button>
                            <button type="button" disabled={!clipboardImage} onClick={() => {
                              if(!clipboardImage)return;const img=new Image();img.onload=()=>{const pasted=document.createElement('canvas');pasted.width=1024;pasted.height=1024;const ctx=pasted.getContext('2d');if(!ctx)return;
                                if(selection.length>=3){ctx.beginPath();selection.forEach((p,i)=>i===0?ctx.moveTo(p.x,p.y):ctx.lineTo(p.x,p.y));ctx.closePath();ctx.clip();}
                                ctx.drawImage(img,0,0,1024,1024);const id='layer-paste-'+Date.now();const next=[...layers,{id,name:'Pasted Image',dataUrl:pasted.toDataURL('image/png'),visible:true,opacity:1}];setLayers(next);setSelectedLayerId(id);
                                const output=document.createElement('canvas');output.width=1024;output.height=1024;const out=output.getContext('2d');if(!out)return;let i=0;const draw=()=>{const layer=next.filter(l=>l.visible)[i++];if(!layer){onCommitTexture(activeObject.id,output.toDataURL('image/png'));return;}const image=new Image();image.onload=()=>{out.globalAlpha=layer.opacity;out.drawImage(image,0,0,1024,1024);out.globalAlpha=1;draw();};image.src=layer.dataUrl;};draw();
                              };img.src=clipboardImage;
                            }} className="h-9 px-3 rounded-lg bg-sky-500 text-slate-950 font-bold disabled:opacity-40 flex items-center gap-2"><Clipboard className="w-4 h-4"/> Paste as New Layer</button>
                            <span className="text-slate-500">{selection.length>=3?'Operasi dibatasi area seleksi.':'Belum ada seleksi: operasi menggunakan seluruh gambar.'}</span>
                          </div>}
                          {activeTool === 'info' && <div className="space-y-2 text-xs text-slate-300">
                            <p className="font-semibold text-slate-100">Image Texture nodes yang menggunakan data block ini</p>
                            <p className="font-semibold text-slate-100 pt-2">Image Data Blocks ({imageBlocks.length})</p>
                            <div className="grid grid-cols-1 gap-1.5 max-h-44 overflow-y-auto">
                              {imageBlocks.map(block => <button key={block.id} type="button" onClick={() => openImageBlock(block)} className={'flex items-center gap-2 rounded-lg border p-2 text-left '+(selectedImageBlockId===block.id?'border-amber-400 bg-amber-500/10':'border-white/10 bg-white/5')}>
                                <img src={block.dataUrl} alt="" className="w-10 h-10 rounded object-contain bg-black/30"/>
                                <span className="min-w-0 flex-1"><span className="block truncate text-slate-100">{block.name}</span><span className="text-[10px] text-slate-500">{block.width} × {block.height}</span></span>
                                <span role="button" aria-label={'Hapus ' + block.name} title="Hapus datablock" onClick={event => { event.stopPropagation(); if (!window.confirm('Hapus image datablock ini?')) return; setImageBlocks(current => current.filter(item => item.id !== block.id)); if (selectedImageBlockId === block.id) setSelectedImageBlockId(null); }} className="p-2 rounded-md text-red-300 hover:bg-red-500/15"><Trash2 className="w-4 h-4"/></span>
                              </button>)}
                              {!imageBlocks.length && <p className="text-slate-500">Belum ada image data block.</p>}
                            </div>
                            {(() => {
                              const usages = objects.flatMap(object => (object.materialNodes ?? [])
                                .filter(node => node.type === 'imageTexture' && (
                                  (selectedImageBlockId && node.imageBlockId === selectedImageBlockId) ||
                                  (!selectedImageBlockId && selectedLayer && node.imageDataUrl === selectedLayer.dataUrl)
                                ))
                                .map(node => ({ object, node })));
                              return usages.length ? usages.map(({ object, node }) => (
                                <div key={object.id + ':' + node.id} className="flex items-center justify-between gap-2">
                                  <span className="truncate">{object.name} · {node.name}</span>
                                  <span className="text-emerald-300 shrink-0">Image Texture</span>
                                </div>
                              )) : <p className="text-slate-500">Tidak ada Image Texture node yang menggunakan data block ini.</p>;
                            })()}
                          </div>}
                          {activeTool === 'unwrap' && <p className="text-xs text-slate-300">UV map objek aktif dibuat ulang menggunakan Auto Unwrap. Aktifkan UV Lines di header untuk melihat hasilnya.</p>}
                          {activeTool === 'reset' && <p className="text-xs text-slate-300">Reset menghapus texture gambar objek aktif dan kembali menggunakan warna dasar objek.</p>}
                        </div>
          </div>}
          <footer className="shrink-0 bg-[#11151d] border-t border-white/10 px-3 sm:px-5 pt-2 pb-[max(10px,env(safe-area-inset-bottom))] space-y-2">
            <div className="flex items-center gap-1.5 overflow-x-auto overscroll-x-contain whitespace-nowrap no-scrollbar pb-1 touch-pan-x">
              {([
                { id: 'brush', label: 'Brush', icon: <Brush className="w-4 h-4" /> },
                { id: 'picker', label: 'Picker', icon: <Pipette className="w-4 h-4" /> },
                { id: 'move', label: 'Move', icon: <Move className="w-4 h-4" /> },
                { id: 'eraser', label: 'Eraser', icon: <Eraser className="w-4 h-4" /> },
                { id: 'fill', label: 'Fill', icon: <PaintBucket className="w-4 h-4" /> },
                { id: 'pan', label: 'Pan', icon: <Move className="w-4 h-4" /> },
                { id: 'select', label: 'Freehand Select', icon: <Lasso className="w-4 h-4" /> },
                { id: 'warp', label: 'Warp', icon: <Move3d className="w-4 h-4" /> },
                { id: 'layers', label: 'Layers', icon: <Layers className="w-4 h-4" /> },
                { id: 'new', label: 'New Image', icon: <ImagePlus className="w-4 h-4" /> },
                { id: 'edit', label: 'Edit', icon: <Copy className="w-4 h-4" /> },
                { id: 'info', label: 'Info', icon: <Info className="w-4 h-4" /> },
                { id: 'unwrap', label: 'Auto Unwrap', icon: <Sparkles className="w-4 h-4" /> },
                { id: 'reset', label: 'Reset', icon: <RotateCcw className="w-4 h-4" /> },
              ] as { id: typeof activeTool; label: string; icon: React.ReactNode }[]).map((tool) => (
                <button key={tool.id} type="button"
                  onPointerDown={() => {
                    toolHoldTriggeredRef.current = false;
                    if (toolHoldTimerRef.current) clearTimeout(toolHoldTimerRef.current);
                    toolHoldTimerRef.current = setTimeout(() => {
                      toolHoldTriggeredRef.current = true;
                      setActiveTool(tool.id);
                      setToolSettingsOpen(true);
                    }, 450);
                  }}
                  onPointerUp={() => {
                    if (toolHoldTimerRef.current) clearTimeout(toolHoldTimerRef.current);
                    toolHoldTimerRef.current = null;
                  }}
                  onPointerLeave={() => {
                    if (toolHoldTimerRef.current) clearTimeout(toolHoldTimerRef.current);
                    toolHoldTimerRef.current = null;
                  }}
                  onContextMenu={event => event.preventDefault()}
                  onClick={() => {
                    if (toolHoldTriggeredRef.current) {
                      toolHoldTriggeredRef.current = false;
                      return;
                    }
                    setToolSettingsOpen(false);
                    setActiveTool(tool.id);
                    if (tool.id === 'brush' || tool.id === 'eraser' || tool.id === 'fill') onUpdatePaintSettings({ tool: tool.id });
                    if (tool.id === 'unwrap') onAutoUnwrap();
                    if (tool.id === 'warp') startWarp();
                    if (tool.id === 'reset' && window.confirm('Reset texture objek ini?')) onResetTexture(activeObject.id);
                  }}
                  aria-pressed={activeTool === tool.id}
                  className={`h-10 shrink-0 px-3 rounded-lg text-xs font-semibold flex items-center gap-1.5 border ${activeTool === tool.id ? 'bg-amber-500 text-slate-950 border-amber-400' : 'bg-white/5 text-slate-300 border-white/10'}`}>
                  {tool.icon}<span>{tool.label}</span>
                </button>
              ))}
            </div>

          </footer>
        </div>
      )}
    </>
  );
};
