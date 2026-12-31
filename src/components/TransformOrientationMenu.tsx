import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Axis3d,
  Box,
  Camera,
  Check,
  ChevronDown,
  Compass,
  GitBranch,
  Globe,
  Layers,
  Link2,
  Lock,
  Move3d,
  Pencil,
  Plus,
  Square,
  Trash2,
  X,
} from 'lucide-react';
import {
  BuiltInGizmoOrientation,
  CustomTransformOrientation,
  GizmoOrientation,
  SceneObject,
  SelectionMode,
} from '../engine/types';
import {
  BUILT_IN_ORIENTATIONS,
  getCustomOrientationId,
  getOrientationDisplayName,
  isCustomOrientation,
  makeCustomOrientationKey,
} from '../engine/transformOrientation';

export type CreateCustomOrientationRequest =
  | { kind: 'object'; objectId: string; name?: string }
  | { kind: 'faces'; objectId: string; faceIds: number[]; name?: string }
  | { kind: 'faceGroup'; objectId: string; faceGroupId: string; name?: string };

interface TransformOrientationMenuProps {
  gizmoOrientation: GizmoOrientation;
  customOrientations: CustomTransformOrientation[];
  activeObject: SceneObject | null;
  selectionMode: SelectionMode;
  selectedFaces: number[];
  onChangeGizmoOrientation: (orientation: GizmoOrientation) => void;
  onCreateCustomOrientation: (req: CreateCustomOrientationRequest) => void;
  onDeleteCustomOrientation: (id: string) => void;
  onRenameCustomOrientation: (id: string, name: string) => void;
  onToggleCustomOrientationLive: (id: string) => void;
}

const BUILT_IN_ICONS: Record<BuiltInGizmoOrientation, React.ReactNode> = {
  default: <Compass className="w-3.5 h-3.5 text-amber-300" />,
  world: <Globe className="w-3.5 h-3.5 text-sky-300" />,
  local: <Box className="w-3.5 h-3.5 text-emerald-300" />,
  normal: <Axis3d className="w-3.5 h-3.5 text-cyan-300" />,
  gimbal: <Move3d className="w-3.5 h-3.5 text-violet-300" />,
  view: <Camera className="w-3.5 h-3.5 text-pink-300" />,
  parent: <GitBranch className="w-3.5 h-3.5 text-orange-300" />,
};

export const TransformOrientationMenu: React.FC<TransformOrientationMenuProps> = ({
  gizmoOrientation,
  customOrientations,
  activeObject,
  selectionMode,
  selectedFaces,
  onChangeGizmoOrientation,
  onCreateCustomOrientation,
  onDeleteCustomOrientation,
  onRenameCustomOrientation,
  onToggleCustomOrientationLive,
}) => {
  const [open, setOpen] = useState(false);
  const [creatorOpen, setCreatorOpen] = useState(false);
  const [createKind, setCreateKind] = useState<'object' | 'faces' | 'faceGroup'>('object');
  const [customName, setCustomName] = useState('');
  const [selectedFaceGroupId, setSelectedFaceGroupId] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingName, setEditingName] = useState('');
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const [anchorRect, setAnchorRect] = useState<DOMRect | null>(null);

  const faceGroups = useMemo(
    () => (activeObject?.faceGroups ?? []).filter((g) => g.faceIds.length > 0),
    [activeObject?.faceGroups]
  );

  const canFromObject = Boolean(activeObject);
  const canFromFaces = Boolean(activeObject && selectionMode === 'face' && selectedFaces.length > 0);
  const canFromFaceGroup = Boolean(activeObject && faceGroups.length > 0);

  const activeLabel = getOrientationDisplayName(gizmoOrientation, customOrientations);
  const activeIsCustom = isCustomOrientation(gizmoOrientation);
  const activeCustomId = getCustomOrientationId(gizmoOrientation);

  useEffect(() => {
    if (!open) return;
    setAnchorRect(triggerRef.current?.getBoundingClientRect() ?? null);
    const onResize = () => setAnchorRect(triggerRef.current?.getBoundingClientRect() ?? null);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, [open]);

  useEffect(() => {
    if (!faceGroups.length) {
      setSelectedFaceGroupId('');
    } else if (!faceGroups.some((g) => g.id === selectedFaceGroupId)) {
      setSelectedFaceGroupId(faceGroups[0].id);
    }
  }, [faceGroups, selectedFaceGroupId]);

  const openCreatorWithSmartDefault = () => {
    if (canFromFaces) {
      setCreateKind('faces');
    } else if (canFromFaceGroup && selectionMode !== 'object') {
      setCreateKind('faceGroup');
    } else {
      setCreateKind('object');
    }
    setCustomName('');
    setCreatorOpen(true);
  };

  const handleConfirmCreate = () => {
    if (!activeObject) return;
    const trimmed = customName.trim() || undefined;
    if (createKind === 'object') {
      onCreateCustomOrientation({ kind: 'object', objectId: activeObject.id, name: trimmed });
    } else if (createKind === 'faces' && canFromFaces) {
      onCreateCustomOrientation({
        kind: 'faces',
        objectId: activeObject.id,
        faceIds: selectedFaces,
        name: trimmed,
      });
    } else if (createKind === 'faceGroup' && selectedFaceGroupId) {
      onCreateCustomOrientation({
        kind: 'faceGroup',
        objectId: activeObject.id,
        faceGroupId: selectedFaceGroupId,
        name: trimmed,
      });
    } else {
      return;
    }
    setCustomName('');
    setCreatorOpen(false);
    setOpen(false);
  };

  const commitRename = (id: string) => {
    const next = editingName.trim();
    if (next) onRenameCustomOrientation(id, next);
    setEditingId(null);
    setEditingName('');
  };

  const sourceBadge = (ori: CustomTransformOrientation) => {
    if (ori.source.kind === 'object') {
      return (
        <span className="inline-flex items-center gap-0.5 rounded bg-emerald-500/15 border border-emerald-400/30 px-1 py-0.5 text-[9px] font-semibold text-emerald-200 shrink-0">
          <Box className="w-2.5 h-2.5" />
          Obj
        </span>
      );
    }
    if (ori.source.kind === 'faces') {
      return (
        <span className="inline-flex items-center gap-0.5 rounded bg-cyan-500/15 border border-cyan-400/30 px-1 py-0.5 text-[9px] font-semibold text-cyan-200 shrink-0">
          <Square className="w-2.5 h-2.5" />
          {ori.source.faceIds.length}F
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-0.5 rounded bg-purple-500/15 border border-purple-400/30 px-1 py-0.5 text-[9px] font-semibold text-purple-200 shrink-0">
        <Layers className="w-2.5 h-2.5" />
        FG
      </span>
    );
  };

  const triggerIcon = activeIsCustom ? (
    <Axis3d className="w-3.5 h-3.5 text-emerald-300 shrink-0" />
  ) : (
    <span className="shrink-0 flex items-center">
      {BUILT_IN_ICONS[gizmoOrientation as BuiltInGizmoOrientation] ?? BUILT_IN_ICONS.default}
    </span>
  );

  // Position panel nicely on wider screens while defaulting to a clean bottom sheet on mobile.
  const isWide = typeof window !== 'undefined' && window.innerWidth >= 640 && anchorRect;
  const desktopStyle: React.CSSProperties | undefined = isWide
    ? {
        top: Math.min(window.innerHeight - 80, anchorRect.bottom + 8),
        left: Math.max(12, Math.min(window.innerWidth - 332, anchorRect.left - 80)),
        width: 320,
        maxHeight: `calc(100dvh - ${anchorRect.bottom + 24}px)`,
      }
    : undefined;

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        onClick={() => {
          setCreatorOpen(false);
          setOpen((v) => !v);
        }}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label="Transform Orientation"
        title={`Transform Orientation: ${activeLabel}`}
        className={`min-h-[40px] max-w-[126px] rounded-lg border px-2 text-[11px] font-semibold flex items-center gap-1.5 shrink-0 transition-colors ${
          activeIsCustom
            ? 'border-emerald-400/45 bg-emerald-500/15 text-emerald-100 hover:bg-emerald-500/20'
            : 'border-white/10 bg-[#222630] text-slate-200 hover:bg-[#2a2f3b]'
        }`}
      >
        {triggerIcon}
        <span className="truncate">{activeLabel}</span>
        <ChevronDown className="w-3 h-3 text-slate-400 shrink-0" />
      </button>

      {open &&
        typeof document !== 'undefined' &&
        createPortal(
          <div className="fixed inset-0 z-[1200] flex items-end sm:block">
            {/* Backdrop */}
            <button
              type="button"
              aria-label="Tutup Transform Orientation"
              onClick={() => {
                setOpen(false);
                setEditingId(null);
              }}
              className="fixed inset-0 bg-black/55 backdrop-blur-[1px]"
            />

            {/* Mobile bottom sheet / Desktop popover */}
            <div
              role="dialog"
              aria-label="Transform Orientation"
              style={desktopStyle}
              className="relative sm:fixed w-full sm:w-[320px] max-h-[82dvh] flex flex-col rounded-t-2xl sm:rounded-xl border border-white/15 bg-[#151922]/98 text-slate-100 shadow-2xl overflow-hidden"
            >
              {/* Drag indicator for mobile */}
              <div className="sm:hidden flex justify-center pt-2 pb-1 shrink-0">
                <span className="w-9 h-1 rounded-full bg-white/20" />
              </div>

              {/* Header */}
              <div className="shrink-0 flex items-center justify-between gap-2 px-3.5 py-2.5 border-b border-white/10 bg-[#1a1f2b]">
                <div className="flex items-center gap-2 min-w-0">
                  <Compass className="w-4 h-4 text-amber-300 shrink-0" />
                  <div className="min-w-0">
                    <div className="text-xs font-bold tracking-tight truncate">
                      Transform Orientation
                    </div>
                    <div className="text-[10px] text-slate-400 truncate">
                      Aktif: <span className={activeIsCustom ? 'text-emerald-300' : 'text-amber-200'}>{activeLabel}</span>
                    </div>
                  </div>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    disabled={!activeObject}
                    onClick={() => {
                      if (creatorOpen) setCreatorOpen(false);
                      else openCreatorWithSmartDefault();
                    }}
                    aria-label="Tambah Custom Orientation"
                    title="Tambah dari Objek / Face / Face Group"
                    className={`min-h-[34px] px-2.5 rounded-lg border text-[11px] font-semibold flex items-center gap-1 transition-colors disabled:opacity-40 ${
                      creatorOpen
                        ? 'bg-emerald-500/25 border-emerald-400/50 text-emerald-100'
                        : 'bg-[#232937] border-white/10 text-emerald-200 hover:bg-[#2c3445]'
                    }`}
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Baru</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setOpen(false);
                      setEditingId(null);
                    }}
                    aria-label="Tutup"
                    className="w-[34px] h-[34px] rounded-lg bg-[#232937] hover:bg-[#2c3445] border border-white/10 text-slate-300 flex items-center justify-center"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              </div>

              {/* Scrollable body */}
              <div className="flex-1 overflow-y-auto px-3 py-3 space-y-3.5 overscroll-contain">
                {/* Inline Custom Orientation Creator */}
                {creatorOpen && (
                  <div className="rounded-xl border border-emerald-400/35 bg-emerald-500/10 p-2.5 space-y-2.5">
                    <div className="text-[10px] font-bold uppercase tracking-wider text-emerald-200">
                      Buat Orientasi Kustom
                    </div>
                    <div className="grid grid-cols-3 gap-1.5">
                      <button
                        type="button"
                        disabled={!canFromObject}
                        onClick={() => setCreateKind('object')}
                        className={`min-h-[36px] rounded-lg border text-[10px] font-semibold flex items-center justify-center gap-1 disabled:opacity-35 ${
                          createKind === 'object'
                            ? 'bg-emerald-500/25 border-emerald-400/60 text-emerald-100'
                            : 'bg-[#121721] border-white/10 text-slate-300'
                        }`}
                      >
                        <Box className="w-3.5 h-3.5" />
                        Objek
                      </button>
                      <button
                        type="button"
                        disabled={!canFromFaces}
                        onClick={() => setCreateKind('faces')}
                        className={`min-h-[36px] rounded-lg border text-[10px] font-semibold flex items-center justify-center gap-1 disabled:opacity-35 ${
                          createKind === 'faces'
                            ? 'bg-cyan-500/25 border-cyan-400/60 text-cyan-100'
                            : 'bg-[#121721] border-white/10 text-slate-300'
                        }`}
                      >
                        <Square className="w-3.5 h-3.5" />
                        Face{canFromFaces ? ` (${selectedFaces.length})` : ''}
                      </button>
                      <button
                        type="button"
                        disabled={!canFromFaceGroup}
                        onClick={() => setCreateKind('faceGroup')}
                        className={`min-h-[36px] rounded-lg border text-[10px] font-semibold flex items-center justify-center gap-1 disabled:opacity-35 ${
                          createKind === 'faceGroup'
                            ? 'bg-purple-500/25 border-purple-400/60 text-purple-100'
                            : 'bg-[#121721] border-white/10 text-slate-300'
                        }`}
                      >
                        <Layers className="w-3.5 h-3.5" />
                        Group
                      </button>
                    </div>

                    {createKind === 'object' && activeObject && (
                      <div className="text-[10px] text-slate-300 bg-[#121721]/80 rounded-lg border border-white/10 px-2.5 py-1.5">
                        Sumber: <span className="text-emerald-200 font-semibold">{activeObject.name}</span>
                      </div>
                    )}
                    {createKind === 'faces' && (
                      <div className="text-[10px] text-slate-300 bg-[#121721]/80 rounded-lg border border-white/10 px-2.5 py-1.5">
                        {canFromFaces ? (
                          <>
                            Sumber: <span className="text-cyan-200 font-semibold">{selectedFaces.length} face terpilih</span> di {activeObject?.name}
                          </>
                        ) : (
                          'Pilih minimal 1 face di mode Face terlebih dahulu.'
                        )}
                      </div>
                    )}
                    {createKind === 'faceGroup' && (
                      <div className="space-y-1">
                        {faceGroups.length > 0 ? (
                          <div className="grid grid-cols-1 gap-1 max-h-28 overflow-y-auto">
                            {faceGroups.map((g) => {
                              const picked = g.id === selectedFaceGroupId;
                              return (
                                <button
                                  key={g.id}
                                  type="button"
                                  onClick={() => setSelectedFaceGroupId(g.id)}
                                  className={`min-h-[34px] rounded-lg border px-2.5 flex items-center justify-between gap-2 text-[11px] ${
                                    picked
                                      ? 'bg-purple-500/25 border-purple-400/60 text-purple-100'
                                      : 'bg-[#121721] border-white/10 text-slate-300'
                                  }`}
                                >
                                  <span className="flex items-center gap-2 min-w-0">
                                    <span
                                      className="w-2.5 h-2.5 rounded-full shrink-0"
                                      style={{ backgroundColor: g.color }}
                                    />
                                    <span className="truncate font-medium">{g.name}</span>
                                  </span>
                                  <span className="text-[10px] text-slate-400 shrink-0">
                                    {g.faceIds.length}f
                                  </span>
                                </button>
                              );
                            })}
                          </div>
                        ) : (
                          <div className="text-[10px] text-slate-400 bg-[#121721]/80 rounded-lg border border-white/10 px-2.5 py-1.5">
                            Objek aktif belum memiliki Face Group.
                          </div>
                        )}
                      </div>
                    )}

                    <input
                      type="text"
                      value={customName}
                      onChange={(e) => setCustomName(e.target.value)}
                      placeholder={
                        createKind === 'object'
                          ? `Nama (default: ${activeObject?.name ?? 'Obj'} (Obj))`
                          : createKind === 'faces'
                          ? `Nama (default: Face #${selectedFaces[0] ?? 1})`
                          : 'Nama (default: nama Face Group)'
                      }
                      className="w-full min-h-[36px] rounded-lg bg-[#11151d] border border-white/15 px-2.5 text-xs text-slate-100 placeholder:text-slate-500 outline-none focus:border-emerald-400"
                    />

                    <div className="flex gap-1.5">
                      <button
                        type="button"
                        onClick={() => setCreatorOpen(false)}
                        className="flex-1 min-h-[36px] rounded-lg bg-[#1c222e] border border-white/10 text-[11px] font-semibold text-slate-300"
                      >
                        Batal
                      </button>
                      <button
                        type="button"
                        disabled={
                          !activeObject ||
                          (createKind === 'faces' && !canFromFaces) ||
                          (createKind === 'faceGroup' && !selectedFaceGroupId)
                        }
                        onClick={handleConfirmCreate}
                        className="flex-[1.5] min-h-[36px] rounded-lg bg-emerald-500 hover:bg-emerald-400 disabled:opacity-40 text-slate-950 text-[11px] font-bold flex items-center justify-center gap-1"
                      >
                        <Check className="w-3.5 h-3.5" />
                        Simpan &amp; Pakai
                      </button>
                    </div>
                  </div>
                )}

                {/* Built-in orientations */}
                <section className="space-y-1.5">
                  <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400 px-0.5">
                    Bawaan
                  </div>
                  <div className="grid grid-cols-2 gap-1.5">
                    {BUILT_IN_ORIENTATIONS.map((item) => {
                      const active = gizmoOrientation === item.id;
                      return (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => {
                            onChangeGizmoOrientation(item.id);
                            setOpen(false);
                          }}
                          className={`min-h-[44px] rounded-lg border px-2.5 py-1.5 text-left flex items-start gap-2 transition-colors ${
                            active
                              ? 'bg-amber-500/15 border-amber-400/55 text-amber-100'
                              : 'bg-[#1c212c] border-white/10 text-slate-200 hover:bg-[#242a37]'
                          }`}
                        >
                          <span className="mt-0.5 shrink-0">{BUILT_IN_ICONS[item.id]}</span>
                          <span className="min-w-0 flex-1">
                            <span className="flex items-center justify-between gap-1">
                              <span className="text-[11px] font-semibold truncate">
                                {item.label}
                              </span>
                              {active && <Check className="w-3 h-3 text-amber-300 shrink-0" />}
                            </span>
                            <span className="block text-[9px] leading-tight text-slate-400 line-clamp-1">
                              {item.description}
                            </span>
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </section>

                {/* Custom orientations */}
                <section className="space-y-1.5">
                  <div className="flex items-center justify-between px-0.5">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                      Kustom ({customOrientations.length})
                    </span>
                    {!creatorOpen && activeObject && (
                      <button
                        type="button"
                        onClick={openCreatorWithSmartDefault}
                        className="text-[10px] font-semibold text-emerald-300 hover:text-emerald-200 flex items-center gap-0.5"
                      >
                        <Plus className="w-3 h-3" />
                        Tambah
                      </button>
                    )}
                  </div>

                  {customOrientations.length === 0 ? (
                    <div className="rounded-xl border border-dashed border-white/15 bg-[#12161f] px-3 py-3 text-center space-y-2">
                      <div className="text-[10px] text-slate-400 leading-snug">
                        Belum ada orientasi kustom. Simpan arah sumbu dari Objek, Face terpilih, atau Face Group.
                      </div>
                      <div className="flex flex-wrap justify-center gap-1.5">
                        <button
                          type="button"
                          disabled={!canFromObject}
                          onClick={() => {
                            if (activeObject) {
                              onCreateCustomOrientation({
                                kind: 'object',
                                objectId: activeObject.id,
                              });
                              setOpen(false);
                            }
                          }}
                          className="min-h-[32px] px-2.5 rounded-lg bg-[#1d2330] border border-emerald-400/30 text-[10px] font-semibold text-emerald-200 flex items-center gap-1 disabled:opacity-35"
                        >
                          <Box className="w-3 h-3" />
                          + Objek
                        </button>
                        <button
                          type="button"
                          disabled={!canFromFaces}
                          onClick={() => {
                            if (activeObject && canFromFaces) {
                              onCreateCustomOrientation({
                                kind: 'faces',
                                objectId: activeObject.id,
                                faceIds: selectedFaces,
                              });
                              setOpen(false);
                            }
                          }}
                          className="min-h-[32px] px-2.5 rounded-lg bg-[#1d2330] border border-cyan-400/30 text-[10px] font-semibold text-cyan-200 flex items-center gap-1 disabled:opacity-35"
                        >
                          <Square className="w-3 h-3" />
                          + Face
                        </button>
                        <button
                          type="button"
                          disabled={!canFromFaceGroup}
                          onClick={() => {
                            setCreateKind('faceGroup');
                            setCustomName('');
                            setCreatorOpen(true);
                          }}
                          className="min-h-[32px] px-2.5 rounded-lg bg-[#1d2330] border border-purple-400/30 text-[10px] font-semibold text-purple-200 flex items-center gap-1 disabled:opacity-35"
                        >
                          <Layers className="w-3 h-3" />
                          + Face Group
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="space-y-1.5">
                      {customOrientations.map((ori) => {
                        const isActive = activeCustomId === ori.id;
                        const isEditing = editingId === ori.id;
                        const isLive = ori.live !== false;
                        return (
                          <div
                            key={ori.id}
                            className={`rounded-lg border px-2 py-1.5 flex items-center gap-1.5 transition-colors ${
                              isActive
                                ? 'bg-emerald-500/15 border-emerald-400/55'
                                : 'bg-[#1c212c] border-white/10'
                            }`}
                          >
                            {isEditing ? (
                              <div className="flex-1 flex items-center gap-1 min-w-0">
                                <input
                                  type="text"
                                  value={editingName}
                                  onChange={(e) => setEditingName(e.target.value)}
                                  className="flex-1 min-w-0 min-h-[32px] rounded bg-[#11151d] border border-emerald-400/50 px-2 text-xs text-slate-100 outline-none"
                                  aria-label="Ubah nama orientasi"
                                />
                                <button
                                  type="button"
                                  onClick={() => commitRename(ori.id)}
                                  aria-label="Simpan nama"
                                  className="w-8 h-8 rounded-lg bg-emerald-500 text-slate-950 flex items-center justify-center shrink-0"
                                >
                                  <Check className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            ) : (
                              <>
                                <button
                                  type="button"
                                  onClick={() => {
                                    onChangeGizmoOrientation(makeCustomOrientationKey(ori.id));
                                    setOpen(false);
                                  }}
                                  className="flex-1 min-w-0 min-h-[34px] flex items-center gap-1.5 text-left"
                                >
                                  {sourceBadge(ori)}
                                  <span
                                    className={`text-[11px] font-semibold truncate flex-1 ${
                                      isActive ? 'text-emerald-100' : 'text-slate-200'
                                    }`}
                                  >
                                    {ori.name}
                                  </span>
                                  {isActive && (
                                    <Check className="w-3.5 h-3.5 text-emerald-300 shrink-0" />
                                  )}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => onToggleCustomOrientationLive(ori.id)}
                                  title={
                                    isLive
                                      ? 'Live (mengikuti perubahan sumber) — ketuk untuk kunci'
                                      : 'Terkunci (snapshot tetap) — ketuk untuk ikuti sumber'
                                  }
                                  aria-label={isLive ? 'Kunci orientasi' : 'Aktifkan live tracking'}
                                  className={`w-8 h-8 rounded-lg border flex items-center justify-center shrink-0 ${
                                    isLive
                                      ? 'bg-sky-500/15 border-sky-400/35 text-sky-200'
                                      : 'bg-[#151922] border-white/10 text-slate-400'
                                  }`}
                                >
                                  {isLive ? (
                                    <Link2 className="w-3.5 h-3.5" />
                                  ) : (
                                    <Lock className="w-3.5 h-3.5" />
                                  )}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setEditingId(ori.id);
                                    setEditingName(ori.name);
                                  }}
                                  aria-label={`Ubah nama ${ori.name}`}
                                  className="w-8 h-8 rounded-lg bg-[#151922] border border-white/10 text-slate-300 hover:text-white flex items-center justify-center shrink-0"
                                >
                                  <Pencil className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => onDeleteCustomOrientation(ori.id)}
                                  aria-label={`Hapus ${ori.name}`}
                                  className="w-8 h-8 rounded-lg bg-[#151922] border border-white/10 text-slate-400 hover:text-red-300 hover:border-red-400/40 flex items-center justify-center shrink-0"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </section>
              </div>
            </div>
          </div>,
          document.body
        )}
    </>
  );
};
