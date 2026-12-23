import React, { useMemo, useState } from 'react';
import {
  ChevronDown,
  ChevronRight,
  Eye,
  EyeOff,
  Folder,
  FolderOpen,
  FolderPlus,
  GitBranch,
  Link2,
  Puzzle,
  Trash2,
} from 'lucide-react';
import { SceneCollection, SceneObject } from '../engine/types';
import {
  buildCollectionTreeRows,
  buildObjectTreeRows,
  getDescendantObjectIds,
  getObjectCollectionIds,
  isObjectInCollection,
  wouldCreateCollectionCycle,
} from '../engine/sceneTree';
import { getAddonLabel, isAddonEnabled } from '../addons/registry';
import { EditorAddonsState } from '../addons/types';
import { resolveObjectAddonId } from '../engine/geometryNodes';

interface CollectionTreeViewProps {
  objects: SceneObject[];
  collections: SceneCollection[];
  activeObjectId: string | undefined;
  addonsState: EditorAddonsState;
  compact?: boolean;
  onSelectObject: (id: string) => void;
  onUpdateObject: (id: string, patch: Partial<SceneObject>) => void;
  onDeleteObject: (id: string) => void;
  onSetObjectParent: (childId: string, parentId: string | undefined) => void;
  onMoveObjectToCollection: (objectId: string, collectionId: string | undefined) => void;
  onToggleObjectCollection: (objectId: string, collectionId: string) => void;
  onToggleObjectMultiCollection: (objectId: string) => void;
  onCreateCollection: (name: string, parentCollectionId?: string) => void;
  onToggleCollectionVisibility: (collectionId: string) => void;
  onToggleCollectionCollapsed: (collectionId: string) => void;
  onDeleteCollection: (collectionId: string) => void;
}

export const CollectionTreeView: React.FC<CollectionTreeViewProps> = ({
  objects,
  collections,
  activeObjectId,
  addonsState,
  compact = false,
  onSelectObject,
  onUpdateObject,
  onDeleteObject,
  onSetObjectParent,
  onMoveObjectToCollection,
  onToggleObjectCollection,
  onToggleObjectMultiCollection,
  onCreateCollection,
  onToggleCollectionVisibility,
  onToggleCollectionCollapsed,
  onDeleteCollection,
}) => {
  const [newColName, setNewColName] = useState('');
  const [newColParentId, setNewColParentId] = useState('');
  const [expandedObjControlsId, setExpandedObjControlsId] = useState<string | null>(null);

  const collectionById = useMemo(
    () => new Map(collections.map((c) => [c.id, c])),
    [collections]
  );

  const collectionRows = useMemo(
    () => buildCollectionTreeRows(collections),
    [collections]
  );

  // Root objects (no valid collection assigned)
  const ungroupedObjects = useMemo(
    () =>
      objects.filter(
        (o) => !getObjectCollectionIds(o).some((cid) => collectionById.has(cid))
      ),
    [objects, collectionById]
  );

  const renderObjectRow = (
    containerKey: string,
    obj: SceneObject,
    depth: number,
    hasChildren: boolean,
    isChildOfHidden = false
  ) => {
    const isSel = activeObjectId === obj.id;
    const ownerAddonId = resolveObjectAddonId(obj);
    const ownerAddonEnabled = isAddonEnabled(addonsState, ownerAddonId);
    const showControls = expandedObjControlsId === obj.id;
    const isMarkedMulti = Boolean(obj.allowMultiCollection);
    const objColIds = getObjectCollectionIds(obj).filter((cid) => collectionById.has(cid));
    const isLinkedMultiple = objColIds.length > 1;
    const invalidParentIds = getDescendantObjectIds(objects, obj.id);
    invalidParentIds.add(obj.id);
    const parentObj = obj.parentId ? objects.find((o) => o.id === obj.parentId) : undefined;
    const indentPx = Math.min(4, depth) * 14;

    const rowSurfaceClass = isMarkedMulti
      ? isSel
        ? 'bg-cyan-500/20 border-cyan-300/75 ring-1 ring-amber-400/50'
        : 'bg-cyan-950/65 border-cyan-400/45 hover:border-cyan-300/70'
      : isSel
        ? 'bg-amber-500/15 border-amber-500/45'
        : 'bg-[#222630] border-white/10 hover:border-white/20';

    return (
      <div key={`${containerKey}:${obj.id}`} className="space-y-1">
        <div
          className={`rounded-xl border flex items-center justify-between gap-1.5 transition-colors ${
            compact ? 'px-2 py-1.5' : 'px-2.5 py-2'
          } ${rowSurfaceClass} ${isChildOfHidden ? 'opacity-60' : ''}`}
          style={{ marginLeft: indentPx }}
        >
          <button
            type="button"
            onClick={() => onSelectObject(obj.id)}
            className="flex-1 text-left min-h-[30px] flex items-center gap-1.5 min-w-0"
          >
            {depth > 0 && (
              <span className="text-[11px] text-slate-500 shrink-0 leading-none select-none">
                └
              </span>
            )}
            <span
              className="w-3 h-3 rounded-sm shrink-0 border border-white/20"
              style={{ backgroundColor: obj.color }}
            />
            <span className="text-xs font-semibold text-slate-100 truncate">
              {obj.name}
            </span>
            {hasChildren && (
              <span
                title="Parent objek (anak ikut bergerak saat parent digeser)"
                className="inline-flex items-center gap-0.5 rounded px-1 py-0.5 text-[9px] font-semibold shrink-0 border border-sky-400/35 bg-sky-500/15 text-sky-200"
              >
                <GitBranch className="w-2.5 h-2.5" />
              </span>
            )}
            {ownerAddonId && (
              <span
                title={`Dibuat oleh add-on: ${getAddonLabel(ownerAddonId)}${
                  ownerAddonEnabled ? '' : ' (Nonaktif)'
                }`}
                className={`inline-flex items-center gap-0.5 rounded px-1 py-0.5 text-[9px] font-semibold shrink-0 border ${
                  ownerAddonEnabled
                    ? 'bg-emerald-500/15 border-emerald-400/35 text-emerald-200'
                    : 'bg-amber-500/15 border-amber-400/35 text-amber-200'
                }`}
              >
                <Puzzle className="w-2.5 h-2.5" />
              </span>
            )}
            {isLinkedMultiple && (
              <span
                title={`Tertaut di ${objColIds.length} folder collection (bukan duplikasi)`}
                className="inline-flex items-center gap-0.5 rounded px-1 py-0.5 text-[9px] font-semibold shrink-0 border border-cyan-400/45 bg-cyan-500/20 text-cyan-200 font-mono-num"
              >
                {objColIds.length}F
              </span>
            )}
            <span className="text-[10px] text-slate-400 font-mono-num shrink-0 hidden sm:inline">
              {obj.mesh.vertices.length}v
            </span>
          </button>

          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={() =>
                setExpandedObjControlsId((prev) => (prev === obj.id ? null : obj.id))
              }
              title="Atur Parent & Collection"
              aria-label={`Atur hierarki ${obj.name}`}
              aria-expanded={showControls}
              className={`min-w-[28px] min-h-[28px] rounded-lg flex items-center justify-center border transition-colors ${
                showControls
                  ? 'bg-sky-500/20 border-sky-400/45 text-sky-200'
                  : 'bg-[#181c24] border-transparent text-slate-400 hover:text-slate-200'
              }`}
            >
              <GitBranch className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => onToggleObjectMultiCollection(obj.id)}
              aria-label={
                isMarkedMulti
                  ? `Matikan multi-collection untuk ${obj.name}`
                  : `Mark ${obj.name} agar bisa dikoleksi ke banyak folder`
              }
              aria-pressed={isMarkedMulti}
              title={
                isMarkedMulti
                  ? 'Opt-In aktif: objek bisa ditautkan ke banyak folder (checkbox)'
                  : 'Mark Opt-In: izinkan objek ditautkan ke banyak folder (bukan duplikasi)'
              }
              className={`min-w-[28px] min-h-[28px] rounded-lg flex items-center justify-center border transition-colors ${
                isMarkedMulti
                  ? 'bg-cyan-500/25 border-cyan-400/60 text-cyan-200'
                  : 'bg-[#181c24] border-transparent text-slate-400 hover:text-slate-200'
              }`}
            >
              <Link2 className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => onUpdateObject(obj.id, { visible: !obj.visible })}
              aria-label={obj.visible ? `Sembunyikan ${obj.name}` : `Tampilkan ${obj.name}`}
              className="min-w-[28px] min-h-[28px] rounded-lg bg-[#181c24] text-slate-300 flex items-center justify-center"
            >
              {obj.visible ? (
                <Eye className="w-3.5 h-3.5" />
              ) : (
                <EyeOff className="w-3.5 h-3.5 text-slate-500" />
              )}
            </button>
            <button
              type="button"
              onClick={() => onDeleteObject(obj.id)}
              aria-label={`Hapus ${obj.name}`}
              title={`Hapus ${obj.name}`}
              className="min-w-[28px] min-h-[28px] rounded-lg bg-red-500/15 hover:bg-red-500/25 text-red-300 flex items-center justify-center"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {showControls && (
          <div
            className="rounded-lg bg-[#141820] border border-white/10 p-2 grid grid-cols-1 sm:grid-cols-2 gap-1.5"
            style={{ marginLeft: indentPx }}
          >
            <label className="flex items-center gap-1.5 text-[10px] text-slate-400 min-w-0">
              <span className="shrink-0 w-12">Parent</span>
              <select
                value={parentObj?.id ?? ''}
                onChange={(e) => onSetObjectParent(obj.id, e.target.value || undefined)}
                className="min-w-0 flex-1 h-7 px-1.5 rounded bg-[#0f131a] border border-white/10 text-[10px] text-slate-100"
              >
                <option value="">Tanpa parent (Root)</option>
                {objects
                  .filter((cand) => !invalidParentIds.has(cand.id))
                  .map((cand) => (
                    <option key={cand.id} value={cand.id}>
                      {cand.name}
                    </option>
                  ))}
              </select>
            </label>
            {isMarkedMulti ? (
              <div className="space-y-1 min-w-0">
                <div className="flex items-center justify-between gap-2 text-[10px]">
                  <span className="text-cyan-300 font-semibold">Collection (Multi-link)</span>
                  <span className="text-slate-400 font-mono-num">
                    {objColIds.length === 0 ? 'Scene Root' : `${objColIds.length} folder`}
                  </span>
                </div>
                {collections.length === 0 ? (
                  <div className="text-[10px] text-slate-500 italic">
                    Belum ada folder collection.
                  </div>
                ) : (
                  <div className="flex flex-wrap gap-1.5">
                    {collections.map((col) => {
                      const checked = objColIds.includes(col.id);
                      return (
                        <label
                          key={col.id}
                          className={`inline-flex items-center gap-1.5 px-2 py-1 rounded-md border text-[10px] cursor-pointer select-none transition-colors ${
                            checked
                              ? 'bg-cyan-500/20 border-cyan-400/55 text-cyan-100'
                              : 'bg-[#0f131a] border-white/10 text-slate-300 hover:border-white/25'
                          }`}
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => onToggleObjectCollection(obj.id, col.id)}
                            className="w-3 h-3 accent-cyan-400 rounded"
                          />
                          <span className="truncate max-w-[120px]">{col.name}</span>
                        </label>
                      );
                    })}
                  </div>
                )}
              </div>
            ) : (
              <label className="flex items-center gap-1.5 text-[10px] text-slate-400 min-w-0">
                <span className="shrink-0 w-14">Collection</span>
                <select
                  value={objColIds[0] ?? ''}
                  onChange={(e) =>
                    onMoveObjectToCollection(obj.id, e.target.value || undefined)
                  }
                  className="min-w-0 flex-1 h-7 px-1.5 rounded bg-[#0f131a] border border-white/10 text-[10px] text-slate-100"
                >
                  <option value="">Scene Root</option>
                  {collections.map((col) => (
                    <option key={col.id} value={col.id}>
                      {col.name}
                    </option>
                  ))}
                </select>
              </label>
            )}
          </div>
        )}
      </div>
    );
  };

  const handleCreate = () => {
    const trimmed = newColName.trim();
    if (!trimmed) return;
    onCreateCollection(trimmed, newColParentId || undefined);
    setNewColName('');
  };

  return (
    <div className="space-y-2">
      {/* Create collection folder */}
      <div className="flex flex-wrap gap-1.5">
        <input
          value={newColName}
          onChange={(e) => setNewColName(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') handleCreate();
          }}
          placeholder="Nama collection baru..."
          className="min-w-[120px] flex-1 h-8 px-2.5 rounded-lg bg-[#11151d] border border-white/10 text-xs text-slate-100 placeholder:text-slate-500"
        />
        {collections.length > 0 && (
          <select
            value={newColParentId}
            onChange={(e) => {
              const val = e.target.value;
              setNewColParentId(val);
            }}
            className="h-8 px-2 rounded-lg bg-[#11151d] border border-white/10 text-[10px] text-slate-300 max-w-[120px]"
            title="Induk collection"
          >
            <option value="">Di Root</option>
            {collections.map((col) => (
              <option key={col.id} value={col.id}>
                ↳ {col.name}
              </option>
            ))}
          </select>
        )}
        <button
          type="button"
          disabled={!newColName.trim()}
          onClick={handleCreate}
          className="h-8 px-2.5 rounded-lg bg-amber-500 text-slate-950 text-[11px] font-bold flex items-center gap-1 disabled:opacity-40 shrink-0"
        >
          <FolderPlus className="w-3.5 h-3.5" />
          <span>Buat</span>
        </button>
      </div>

      {/* Empty scene state */}
      {objects.length === 0 && collections.length === 0 && (
        <div className="rounded-xl border border-dashed border-white/15 bg-[#151922]/60 px-3 py-4 text-center text-xs text-slate-400">
          Scene kosong. Tambah objek baru dari tab <strong className="text-slate-200">Buat</strong> atau buat folder collection.
        </div>
      )}

      {/* Collection folders + their object trees */}
      <div className={`space-y-1.5 ${compact ? 'max-h-52 overflow-y-auto overscroll-contain pr-0.5' : ''}`}>
        {collectionRows.map(({ collection, depth }) => {
          const members = objects.filter((o) => isObjectInCollection(o, collection.id));
          const rows = buildObjectTreeRows(members);
          const colHidden = !collection.visible;
          const validColParent = !wouldCreateCollectionCycle(
            collections,
            collection.id,
            collection.parentCollectionId
          );
          const indentPx = validColParent ? Math.min(3, depth) * 12 : 0;

          return (
            <div
              key={collection.id}
              className="rounded-xl border border-white/10 bg-[#171b24]/90 overflow-hidden"
              style={{ marginLeft: indentPx }}
            >
              <div className="flex items-center gap-1.5 px-2 py-1.5 bg-[#1d222e]">
                <button
                  type="button"
                  onClick={() => onToggleCollectionCollapsed(collection.id)}
                  className="w-6 h-6 rounded flex items-center justify-center text-slate-400 hover:text-slate-100"
                  aria-label={collection.collapsed ? `Buka ${collection.name}` : `Tutup ${collection.name}`}
                >
                  {collection.collapsed ? (
                    <ChevronRight className="w-3.5 h-3.5" />
                  ) : (
                    <ChevronDown className="w-3.5 h-3.5" />
                  )}
                </button>
                {collection.collapsed ? (
                  <Folder className="w-3.5 h-3.5 text-amber-300 shrink-0" />
                ) : (
                  <FolderOpen className="w-3.5 h-3.5 text-amber-300 shrink-0" />
                )}
                <span className="text-xs font-semibold text-slate-100 truncate flex-1">
                  {collection.name}
                </span>
                <span className="text-[10px] text-slate-400 font-mono-num shrink-0">
                  {members.length}
                </span>
                <button
                  type="button"
                  onClick={() => onToggleCollectionVisibility(collection.id)}
                  aria-label={collection.visible ? `Sembunyikan collection ${collection.name}` : `Tampilkan collection ${collection.name}`}
                  className={`min-w-[26px] min-h-[26px] rounded flex items-center justify-center ${
                    colHidden ? 'bg-slate-800 text-slate-500' : 'bg-white/5 text-slate-300'
                  }`}
                >
                  {collection.visible ? (
                    <Eye className="w-3.5 h-3.5" />
                  ) : (
                    <EyeOff className="w-3.5 h-3.5" />
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => onDeleteCollection(collection.id)}
                  aria-label={`Hapus collection ${collection.name}`}
                  title="Hapus folder (objek dipindah ke Root)"
                  className="min-w-[26px] min-h-[26px] rounded bg-red-500/15 hover:bg-red-500/25 text-red-300 flex items-center justify-center"
                >
                  <Trash2 className="w-3 h-3" />
                </button>
              </div>
              {!collection.collapsed && (
                <div className="p-1.5 space-y-1">
                  {rows.length === 0 ? (
                    <div className="text-[10px] text-slate-500 italic px-2 py-1">
                      Folder kosong — tekan ikon cabang pada objek untuk memindahkan ke sini.
                    </div>
                  ) : (
                    rows.map(({ object, depth: objDepth, hasChildren }) =>
                      renderObjectRow(collection.id, object, objDepth, hasChildren, colHidden)
                    )
                  )}
                </div>
              )}
            </div>
          );
        })}

        {/* Root / ungrouped objects tree */}
        {ungroupedObjects.length > 0 && (
          <div className="space-y-1">
            {collections.length > 0 && (
              <div className="text-[10px] font-semibold uppercase tracking-wide text-slate-500 px-1 pt-1">
                Scene Root ({ungroupedObjects.length})
              </div>
            )}
            {buildObjectTreeRows(ungroupedObjects).map(({ object, depth, hasChildren }) =>
              renderObjectRow('root', object, depth, hasChildren, false)
            )}
          </div>
        )}
      </div>
    </div>
  );
};
