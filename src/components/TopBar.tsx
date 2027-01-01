import React, { useEffect, useRef } from 'react';
import {
  Bone,
  Box,
  Boxes,
  Save,
  FolderOpen,
  Download,
  Eye,
  Grid,
  Layers,
  Redo2,
  Square,
  Undo2,
  CircleDot,
  Slash,
  Maximize,
  Minimize,
  PenTool,
} from 'lucide-react';
import {
  CustomTransformOrientation,
  GizmoOrientation,
  SceneObject,
  SelectionMode,
  ShadingMode,
} from '../engine/types';
import {
  CreateCustomOrientationRequest,
  TransformOrientationMenu,
} from './TransformOrientationMenu';

interface TopBarProps {
  selectionMode: SelectionMode;
  boneModeActive?: boolean;
  groupModeActive?: boolean;
  emptyModeActive?: boolean;
  curveModeActive?: boolean;
  curveEditActive?: boolean;
  curveDrawActive?: boolean;
  onCurveModeAction?: (mode: 'object' | 'edit' | 'draw') => void;
  curveSkinModeActive?: boolean;
  curveSkinEditActive?: boolean;
  curveSkinDrawActive?: boolean;
  curveSkinChildMeshEditActive?: boolean;
  onCurveSkinModeAction?: (mode: 'object' | 'edit' | 'draw') => void;
  shadingMode: ShadingMode;
  gizmoOrientation: GizmoOrientation;
  customOrientations: CustomTransformOrientation[];
  activeObject: SceneObject | null;
  selectedFaces: number[];
  onChangeGizmoOrientation: (orientation: GizmoOrientation) => void;
  onCreateCustomOrientation: (req: CreateCustomOrientationRequest) => void;
  onDeleteCustomOrientation: (id: string) => void;
  onRenameCustomOrientation: (id: string, name: string) => void;
  onToggleCustomOrientationLive: (id: string) => void;
  canUndo: boolean;
  canRedo: boolean;
  onChangeSelectionMode: (mode: SelectionMode) => void;
  onOpenVertexSettings: () => void;
  onCycleShading: () => void;
  onUndo: () => void;
  onRedo: () => void;
  onExportObj: (fileName: string) => void;
  onSaveZeliya: (fileName: string) => void;
  onLoadFile: (file: File) => void;
  isFullscreen: boolean;
  onToggleFullscreen: () => void;
}

const MODES: { id: SelectionMode; label: string; icon: React.ReactNode }[] = [
  { id: 'object', label: 'Obj', icon: <Box className="w-4 h-4" /> },
  { id: 'vertex', label: 'Vert', icon: <CircleDot className="w-4 h-4" /> },
  { id: 'edge', label: 'Edge', icon: <Slash className="w-4 h-4" /> },
  { id: 'face', label: 'Face', icon: <Square className="w-4 h-4" /> },
];

const BONE_MODES: { id: SelectionMode; label: string; icon: React.ReactNode }[] = [
  { id: 'object', label: 'Obj', icon: <Box className="w-4 h-4" /> },
  { id: 'bone', label: 'Bone', icon: <Bone className="w-4 h-4" /> },
];

const EMPTY_MODES: { id: SelectionMode; label: string; icon: React.ReactNode }[] = [
  { id: 'object', label: 'Obj', icon: <Box className="w-4 h-4" /> },
];

export const TopBar: React.FC<TopBarProps> = ({
  selectionMode,
  boneModeActive = false,
  groupModeActive = false,
  emptyModeActive = false,
  curveModeActive = false,
  curveEditActive = false,
  curveDrawActive = false,
  onCurveModeAction,
  curveSkinModeActive = false,
  curveSkinEditActive = false,
  curveSkinDrawActive = false,
  curveSkinChildMeshEditActive = false,
  onCurveSkinModeAction,
  shadingMode,
  gizmoOrientation,
  customOrientations,
  activeObject,
  selectedFaces,
  onChangeGizmoOrientation,
  onCreateCustomOrientation,
  onDeleteCustomOrientation,
  onRenameCustomOrientation,
  onToggleCustomOrientationLive,
  canUndo,
  canRedo,
  onChangeSelectionMode,
  onOpenVertexSettings,
  onCycleShading,
  onUndo,
  onRedo,
  onExportObj,
  onSaveZeliya,
  onLoadFile,
  isFullscreen,
  onToggleFullscreen,
}) => {
  const holdTimerRef = useRef<number | null>(null);
  const holdFiredRef = useRef<boolean>(false);
  const holdStartRef = useRef<{ x: number; y: number } | null>(null);
  const [saveMenuOpen, setSaveMenuOpen] = React.useState(false);
  const [saveDialogFormat, setSaveDialogFormat] = React.useState<'zeliya' | 'obj' | null>(null);
  const [saveFileName, setSaveFileName] = React.useState('untitled');
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const clearHold = () => {
    if (holdTimerRef.current !== null) {
      window.clearTimeout(holdTimerRef.current);
      holdTimerRef.current = null;
    }
    holdStartRef.current = null;
  };

  useEffect(() => clearHold, []);

  return (
    <header className="w-full h-13 px-2 sm:px-4 bg-[#161920] border-b border-white/10 flex items-center gap-2 z-30 shrink-0 overflow-hidden">
      <span className="text-[8px] sm:text-base font-bold tracking-tight text-slate-100 whitespace-nowrap shrink-0 pr-1 h-9 sm:h-auto flex items-center [writing-mode:vertical-rl] [text-orientation:mixed] rotate-180 sm:rotate-0">Zeliya3D</span>
      <div className="min-w-0 flex-1 overflow-x-auto overflow-y-hidden no-scrollbar touch-pan-x">
        <div className="w-max min-w-full flex items-center justify-between gap-2">
      {/* Zone 1: Undo/Redo */}
      <div className="flex items-center gap-1 sm:gap-2 shrink-0">
                <button
          type="button"
          onClick={onUndo}
          disabled={!canUndo}
          aria-label="Undo"
          title="Undo"
          className="min-w-[40px] min-h-[40px] sm:min-w-[44px] sm:min-h-[44px] flex items-center justify-center rounded-lg text-slate-200 hover:bg-white/10 active:bg-white/15 disabled:opacity-30 disabled:pointer-events-none transition-colors"
        >
          <Undo2 className="w-4 h-4" />
        </button>
        <button
          type="button"
          onClick={onRedo}
          disabled={!canRedo}
          aria-label="Redo"
          title="Redo"
          className="min-w-[40px] min-h-[40px] sm:min-w-[44px] sm:min-h-[44px] flex items-center justify-center rounded-lg text-slate-200 hover:bg-white/10 active:bg-white/15 disabled:opacity-30 disabled:pointer-events-none transition-colors"
        >
          <Redo2 className="w-4 h-4" />
        </button>
      </div>

      {/* Zone 2: Selection Mode Switcher */}
      <div
        role="tablist"
        aria-label="Selection Mode"
        className="flex items-center bg-[#111318] p-1 rounded-xl border border-white/10 gap-0.5 shrink-0"
      >
        {curveSkinModeActive && !boneModeActive && selectionMode !== 'bone' ? (
          <>
            {[
              { id: 'object' as const, label: 'Obj', icon: <Box className="w-4 h-4" />, active: !curveSkinChildMeshEditActive && !curveSkinEditActive && !curveSkinDrawActive },
              { id: 'edit' as const, label: 'Edit', icon: <CircleDot className="w-4 h-4" />, active: !curveSkinChildMeshEditActive && curveSkinEditActive && !curveSkinDrawActive },
              { id: 'draw' as const, label: 'Draw', icon: <PenTool className="w-4 h-4" />, active: !curveSkinChildMeshEditActive && curveSkinDrawActive },
            ].map((cm) => (
              <button
                key={cm.id}
                type="button"
                role="tab"
                aria-selected={cm.active}
                onClick={() => onCurveSkinModeAction?.(cm.id)}
                className={`select-none min-h-[36px] px-2.5 sm:px-3 rounded-lg flex items-center gap-1.5 text-xs font-semibold whitespace-nowrap shrink-0 transition-colors ${
                  cm.active
                    ? 'bg-amber-400 text-slate-950'
                    : 'text-slate-300 hover:text-white hover:bg-white/5'
                }`}
              >
                {cm.icon}
                <span className="hidden xs:inline sm:inline">{cm.label}</span>
              </button>
            ))}
            {curveSkinChildMeshEditActive && (
              <>
                <div className="w-px h-5 bg-white/15 mx-0.5 shrink-0" />
                {[
                  { id: 'vertex' as SelectionMode, label: 'Vert', icon: <CircleDot className="w-4 h-4" /> },
                  { id: 'edge' as SelectionMode, label: 'Edge', icon: <Slash className="w-4 h-4" /> },
                  { id: 'face' as SelectionMode, label: 'Face', icon: <Square className="w-4 h-4" /> },
                ].map((m) => {
                  const active = selectionMode === m.id;
                  return (
                    <button
                      key={m.id}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      onClick={() => onChangeSelectionMode(m.id)}
                      className={`select-none min-h-[36px] px-2.5 sm:px-3 rounded-lg flex items-center gap-1.5 text-xs font-semibold whitespace-nowrap shrink-0 transition-colors ${
                        active
                          ? 'bg-sky-500 text-slate-950'
                          : 'text-slate-300 hover:text-white hover:bg-white/5'
                      }`}
                    >
                      {m.icon}
                      <span className="hidden xs:inline sm:inline">{m.label}</span>
                    </button>
                  );
                })}
              </>
            )}
          </>
        ) : curveModeActive && !boneModeActive && selectionMode !== 'bone' ? (
          <>
            {[
              { id: 'object' as const, label: 'Obj', icon: <Box className="w-4 h-4" />, active: !curveEditActive && !curveDrawActive },
              { id: 'edit' as const, label: 'Titik', icon: <CircleDot className="w-4 h-4" />, active: curveEditActive },
              { id: 'draw' as const, label: 'Draw', icon: <PenTool className="w-4 h-4" />, active: curveDrawActive },
            ].map((cm) => (
              <button
                key={cm.id}
                type="button"
                role="tab"
                aria-selected={cm.active}
                onClick={() => onCurveModeAction?.(cm.id)}
                className={`select-none min-h-[36px] px-2.5 sm:px-3.5 rounded-lg flex items-center gap-1.5 text-xs font-semibold whitespace-nowrap shrink-0 transition-colors ${
                  cm.active
                    ? 'bg-sky-500 text-slate-950'
                    : 'text-slate-300 hover:text-white hover:bg-white/5'
                }`}
              >
                {cm.icon}
                <span className="hidden xs:inline sm:inline">{cm.label}</span>
              </button>
            ))}
          </>
        ) : (() => {
          const baseModes =
            boneModeActive || selectionMode === 'bone'
              ? BONE_MODES
              : emptyModeActive
              ? EMPTY_MODES
              : MODES;
          if (groupModeActive || selectionMode === 'group') {
            return [
              baseModes[0],
              { id: 'group' as SelectionMode, label: 'Group', icon: <Boxes className="w-4 h-4" /> },
              ...baseModes.slice(1),
            ];
          }
          return baseModes;
        })().map((m) => {
          const active = selectionMode === m.id;
          const isVertex = m.id === 'vertex';
          const isGroup = m.id === 'group';
          return (
            <button
              key={m.id}
              type="button"
              role="tab"
              aria-selected={active}
              title={
                isVertex
                  ? 'Ketuk untuk mode Vertex · Tahan lama untuk pengaturan ukuran vertex'
                  : undefined
              }
              onPointerDown={
                isVertex
                  ? (e) => {
                      clearHold();
                      holdFiredRef.current = false;
                      if (e.pointerType === 'mouse' && e.button !== 0) return;
                      holdStartRef.current = { x: e.clientX, y: e.clientY };
                      holdTimerRef.current = window.setTimeout(() => {
                        holdTimerRef.current = null;
                        holdStartRef.current = null;
                        holdFiredRef.current = true;
                        if (typeof navigator !== 'undefined' && navigator.vibrate) {
                          navigator.vibrate(15);
                        }
                        onOpenVertexSettings();
                      }, 420);
                    }
                  : undefined
              }
              onPointerMove={
                isVertex
                  ? (e) => {
                      if (!holdStartRef.current || holdTimerRef.current === null) return;
                      if (
                        Math.hypot(
                          e.clientX - holdStartRef.current.x,
                          e.clientY - holdStartRef.current.y
                        ) > 8
                      ) {
                        clearHold();
                      }
                    }
                  : undefined
              }
              onPointerUp={isVertex ? clearHold : undefined}
              onPointerCancel={isVertex ? clearHold : undefined}
              onPointerLeave={isVertex ? clearHold : undefined}
              onContextMenu={
                isVertex ? (e) => e.preventDefault() : undefined
              }
              onClick={() => {
                if (isVertex && holdFiredRef.current) {
                  holdFiredRef.current = false;
                  return;
                }
                onChangeSelectionMode(m.id);
              }}
              className={`select-none min-h-[36px] px-2.5 sm:px-3.5 rounded-lg flex items-center gap-1.5 text-xs font-semibold whitespace-nowrap shrink-0 transition-colors ${
                active
                  ? isGroup
                    ? 'bg-emerald-500 text-slate-950'
                    : 'bg-amber-500 text-slate-950'
                  : isGroup
                  ? 'text-emerald-300 hover:text-emerald-100 hover:bg-emerald-500/15'
                  : 'text-slate-300 hover:text-white hover:bg-white/5'
              }`}
            >
              {m.icon}
              <span className="hidden xs:inline sm:inline">{m.label}</span>
            </button>
          );
        })}
      </div>

      {/* Transform Orientation (Blender-style menu with Object / Face / Face Group custom orientations) */}
      <TransformOrientationMenu
        gizmoOrientation={gizmoOrientation}
        customOrientations={customOrientations}
        activeObject={activeObject}
        selectionMode={selectionMode}
        selectedFaces={selectedFaces}
        onChangeGizmoOrientation={onChangeGizmoOrientation}
        onCreateCustomOrientation={onCreateCustomOrientation}
        onDeleteCustomOrientation={onDeleteCustomOrientation}
        onRenameCustomOrientation={onRenameCustomOrientation}
        onToggleCustomOrientationLive={onToggleCustomOrientationLive}
      />

      {/* Zone 3: Shading & Export */}
      <div className="flex items-center gap-1 shrink-0">
        <button
          type="button"
          onClick={onCycleShading}
          title={`Shading: ${shadingMode}`}
          className="min-h-[40px] px-2.5 sm:px-3 rounded-lg bg-[#222630] hover:bg-[#2a2f3b] border border-white/10 text-xs font-medium text-slate-200 flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors"
        >
          {shadingMode === 'solid' && <Layers className="w-4 h-4 text-amber-400" />}
          {shadingMode === 'wireframe' && <Grid className="w-4 h-4 text-sky-400" />}
          {shadingMode === 'xray' && <Eye className="w-4 h-4 text-emerald-400" />}
          <span className="hidden md:inline capitalize">{shadingMode}</span>
        </button>

        <input ref={fileInputRef} type="file" accept=".zeliya,.obj,.glb,model/gltf-binary,application/octet-stream,text/plain" className="hidden" onChange={(event) => { const file = event.target.files?.[0]; if (file) onLoadFile(file); event.target.value = ''; }} />
        <button type="button" onClick={() => fileInputRef.current?.click()} title="Open GLB, OBJ, or Zeliya project" className="min-h-[40px] px-2.5 rounded-lg bg-[#222630] border border-white/10 text-slate-200 text-xs font-semibold flex items-center gap-1.5"><FolderOpen className="w-4 h-4" /><span className="hidden sm:inline">Open</span></button>
        <div className="relative">
          <button type="button" onClick={() => setSaveMenuOpen(open => !open)} title="Save project or export OBJ" aria-expanded={saveMenuOpen} className="min-h-[40px] px-3 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-semibold flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 transition-colors">
            <Save className="w-4 h-4" /><span>Save</span>
          </button>
          {saveMenuOpen && <>
            <button type="button" aria-label="Close save menu" className="fixed inset-0 z-40 cursor-default" onClick={() => setSaveMenuOpen(false)} />
            <div className="fixed right-2 top-[3.75rem] z-50 min-w-44 rounded-xl border border-white/10 bg-[#202530] p-1.5 shadow-2xl">
              <button type="button" onClick={() => { setSaveMenuOpen(false); setSaveFileName('untitled'); setSaveDialogFormat('zeliya'); }} className="w-full min-h-10 rounded-lg px-3 flex items-center gap-2 text-left text-xs font-semibold text-slate-100 hover:bg-white/10"><Save className="w-4 h-4 text-amber-400" />Save Zeliya (.zeliya)</button>
              <button type="button" onClick={() => { setSaveMenuOpen(false); setSaveFileName('forma3d-model'); setSaveDialogFormat('obj'); }} className="w-full min-h-10 rounded-lg px-3 flex items-center gap-2 text-left text-xs font-semibold text-slate-100 hover:bg-white/10"><Download className="w-4 h-4 text-sky-400" />Export OBJ (.obj)</button>
            </div>
          </>}
        </div>
        <button
          type="button"
          onClick={onToggleFullscreen}
          aria-label={isFullscreen ? 'Keluar dari Full Screen' : 'Masuk Full Screen'}
          aria-pressed={isFullscreen}
          title={isFullscreen ? 'Keluar dari Full Screen' : 'Masuk Full Screen'}
          className="sm:hidden min-h-[40px] min-w-[40px] rounded-lg bg-[#222630] border border-white/10 text-slate-200 flex items-center justify-center shrink-0 hover:bg-[#2a2f3b] active:bg-white/10 transition-colors"
        >
          {isFullscreen ? <Minimize className="w-4 h-4" /> : <Maximize className="w-4 h-4" />}
        </button>
      </div>
        </div>
      </div>
      {saveDialogFormat && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/65 p-4" onMouseDown={(event) => { if (event.target === event.currentTarget) setSaveDialogFormat(null); }}>
          <form
            onSubmit={(event) => {
              event.preventDefault();
              const safeName = saveFileName.trim().replace(/[\\/:*?"<>|]/g, '-').replace(/\.(zeliya|obj)$/i, '');
              if (!safeName) return;
              if (saveDialogFormat === 'zeliya') onSaveZeliya(safeName);
              else onExportObj(safeName);
              setSaveDialogFormat(null);
            }}
            className="w-full max-w-sm rounded-2xl border border-white/10 bg-[#202530] p-4 shadow-2xl"
          >
            <h2 className="mb-1 text-sm font-bold text-slate-100">Nama file</h2>
            <p className="mb-3 text-xs text-slate-400">Masukkan nama file yang ingin disimpan.</p>
            <div className="flex items-center gap-2 rounded-lg border border-white/15 bg-[#111318] px-3 focus-within:border-amber-400">
              <input
                autoFocus
                value={saveFileName}
                onChange={(event) => setSaveFileName(event.target.value)}
                placeholder="Nama file"
                className="min-w-0 flex-1 bg-transparent py-3 text-sm text-white outline-none"
                aria-label="Nama file"
              />
              <span className="shrink-0 text-xs text-slate-400">.{saveDialogFormat}</span>
            </div>
            <div className="mt-4 flex gap-2">
              <button type="button" onClick={() => setSaveDialogFormat(null)} className="min-h-11 flex-1 rounded-lg border border-white/10 px-3 text-xs font-semibold text-slate-300 hover:bg-white/5">Batal</button>
              <button type="submit" disabled={!saveFileName.trim()} className="min-h-11 flex-1 rounded-lg bg-amber-500 px-3 text-xs font-bold text-slate-950 disabled:opacity-40">Simpan</button>
            </div>
          </form>
        </div>
      )}
    </header>
  );
};
