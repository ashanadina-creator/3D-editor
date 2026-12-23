import React, { useMemo, useState } from 'react';
import {
  ChevronDown,
  ChevronRight,
  Folder,
  FolderOpen,
  FolderPlus,
  Lock,
  Shield,
  ShieldAlert,
  Trash2,
  Unlock,
} from 'lucide-react';
import { VertexGroup, VertexGroupCollection } from '../engine/types';
import {
  buildVertexGroupCollectionTreeRows,
  buildVertexGroupTreeRows,
  getVertexGroupCollectionKey,
  normalizeVertexGroupCollectionId,
  ROOT_VERTEX_GROUP_COLLECTION_ID,
} from '../engine/vertexGroups';

interface VertexGroupsPanelProps {
  vertexGroups: VertexGroup[];
  vertexGroupCollections: VertexGroupCollection[];
  activeCollectionId: string | undefined;
  vertexGroupNewVertexTarget: string;
  selectedVertexCount: number;
  onActiveCollectionChange: (collectionId: string | undefined) => void;
  onCreateCollection: (name: string, parentCollectionId?: string) => void;
  onToggleCollectionCollapsed: (collectionId: string) => void;
  onDeleteCollection: (collectionId: string) => void;
  onMoveGroupToCollection: (groupId: string, collectionId: string | undefined) => void;
  onVertexGroupNewVertexTargetChange: (targetId: string) => void;
  onCreateVertexGroup: (name: string, parentGroupId?: string, collectionId?: string) => void;
  onToggleVertexGroupVisibility: (groupId: string) => void;
  onToggleVertexGroupLock: (groupId: string) => void;
  onToggleVertexGroupExclusive: (groupId: string) => void;
  onAssignSelectedToGroup: (groupId: string) => void;
}

export const VertexGroupsPanel: React.FC<VertexGroupsPanelProps> = ({
  vertexGroups,
  vertexGroupCollections,
  activeCollectionId,
  vertexGroupNewVertexTarget,
  selectedVertexCount,
  onActiveCollectionChange,
  onCreateCollection,
  onToggleCollectionCollapsed,
  onDeleteCollection,
  onMoveGroupToCollection,
  onVertexGroupNewVertexTargetChange,
  onCreateVertexGroup,
  onToggleVertexGroupVisibility,
  onToggleVertexGroupLock,
  onToggleVertexGroupExclusive,
  onAssignSelectedToGroup,
}) => {
  const [newColName, setNewColName] = useState('');
  const [newColParentId, setNewColParentId] = useState('');
  const [newGroupName, setNewGroupName] = useState('Group');
  const [assignGroupId, setAssignGroupId] = useState('default');
  const [expandedGroupId, setExpandedGroupId] = useState<string | null>(null);

  const normalizedActiveColKey = normalizeVertexGroupCollectionId(
    activeCollectionId,
    vertexGroupCollections
  );

  const collectionRows = useMemo(
    () => buildVertexGroupCollectionTreeRows(vertexGroupCollections),
    [vertexGroupCollections]
  );

  const collectionById = useMemo(
    () => new Map(vertexGroupCollections.map((c) => [c.id, c])),
    [vertexGroupCollections]
  );

  const rootNamedGroups = useMemo(
    () =>
      vertexGroups.filter(
        (g) =>
          !g.isDefault &&
          getVertexGroupCollectionKey(g, vertexGroupCollections) ===
            ROOT_VERTEX_GROUP_COLLECTION_ID
      ),
    [vertexGroups, vertexGroupCollections]
  );

  const defaultGroup = useMemo(
    () => vertexGroups.find((g) => g.isDefault),
    [vertexGroups]
  );

  const activeColNamedGroups = useMemo(
    () =>
      vertexGroups.filter(
        (g) =>
          !g.isDefault &&
          getVertexGroupCollectionKey(g, vertexGroupCollections) === normalizedActiveColKey
      ),
    [vertexGroups, vertexGroupCollections, normalizedActiveColKey]
  );

  const effectiveAssignGroupId = useMemo(() => {
    if (vertexGroups.some((g) => g.id === assignGroupId)) return assignGroupId;
    return defaultGroup?.id ?? vertexGroups[0]?.id ?? 'default';
  }, [assignGroupId, vertexGroups, defaultGroup]);

  const handleCreateCollection = () => {
    const trimmed = newColName.trim();
    if (!trimmed) return;
    onCreateCollection(trimmed, newColParentId || undefined);
    setNewColName('');
  };

  const renderGroupRow = (
    group: VertexGroup,
    depth: number,
    isActiveCase: boolean
  ) => {
    const isExclusive = Boolean(group.exclusive);
    const isLocked = Boolean(group.locked);
    const showMove = expandedGroupId === group.id && !group.isDefault;
    const colKey = getVertexGroupCollectionKey(group, vertexGroupCollections);

    return (
      <div key={group.id} className="space-y-1">
        <div
          style={{ marginLeft: Math.min(3, depth) * 12 }}
          className={`flex items-center gap-1.5 rounded-lg border px-2 py-1.5 transition-colors ${
            isExclusive
              ? 'bg-rose-950/60 border-rose-400/50'
              : 'bg-[#11151d] border-white/5'
          } ${isActiveCase || group.isDefault ? '' : 'opacity-65'}`}
        >
          <button
            type="button"
            onClick={() => onToggleVertexGroupVisibility(group.id)}
            aria-label={group.hidden ? 'Tampilkan ' + group.name : 'Sembunyikan ' + group.name}
            title={
              isActiveCase || group.isDefault
                ? group.hidden
                  ? 'Tampilkan group'
                  : 'Sembunyikan group'
                : 'Nonaktif untuk Editing Case saat ini (pilih koleksinya di dropdown For Editing Case)'
            }
            className={`w-7 h-7 rounded-md flex items-center justify-center shrink-0 ${
              group.hidden ? 'bg-slate-700 text-slate-400' : 'bg-amber-500/15 text-amber-300'
            }`}
          >
            <span className="text-sm">{group.hidden ? '◌' : '◉'}</span>
          </button>

          {!group.isDefault && (
            <button
              type="button"
              onClick={() => onToggleVertexGroupExclusive(group.id)}
              aria-label={isExclusive ? 'Lepas Opt-Out ' + group.name : 'Mark Opt-Out ' + group.name}
              aria-pressed={isExclusive}
              title={
                isExclusive
                  ? 'Opt-Out aktif: vertex di group ini tidak boleh dikoleksi oleh folder/collection lain'
                  : 'Mark Opt-Out: cegah vertex di group ini dikoleksi oleh folder/collection lain'
              }
              className={`w-7 h-7 rounded-md flex items-center justify-center border shrink-0 transition-colors ${
                isExclusive
                  ? 'bg-rose-500/25 border-rose-400/60 text-rose-200'
                  : 'bg-white/5 border-transparent text-slate-500 hover:text-slate-200'
              }`}
            >
              {isExclusive ? (
                <ShieldAlert className="w-3.5 h-3.5" />
              ) : (
                <Shield className="w-3.5 h-3.5" />
              )}
            </button>
          )}

          <span className="min-w-0 flex-1 truncate text-xs text-slate-200">
            {depth > 0 ? '↳ ' : ''}
            {group.name}
            {group.isDefault ? ' · otomatis' : ''}
          </span>

          {isExclusive && (
            <span className="rounded px-1 py-0.5 text-[9px] font-semibold bg-rose-500/20 border border-rose-400/40 text-rose-200 shrink-0">
              Opt-Out
            </span>
          )}

          {!group.isDefault && (
            <span className="text-[10px] text-slate-400 font-mono-num shrink-0">
              {group.vertexIds.length}v
            </span>
          )}

          {!group.isDefault && vertexGroupCollections.length > 0 && (
            <button
              type="button"
              onClick={() => setExpandedGroupId((prev) => (prev === group.id ? null : group.id))}
              aria-label={`Pindahkan folder ${group.name}`}
              title="Pindahkan group ke collection lain"
              className={`w-7 h-7 rounded-md flex items-center justify-center shrink-0 ${
                showMove
                  ? 'bg-sky-500/20 text-sky-200 border border-sky-400/45'
                  : 'bg-white/5 text-slate-500 hover:text-slate-200'
              }`}
            >
              <Folder className="w-3.5 h-3.5" />
            </button>
          )}

          <button
            type="button"
            onClick={() => onToggleVertexGroupLock(group.id)}
            aria-label={isLocked ? 'Buka kunci ' + group.name : 'Kunci ' + group.name}
            aria-pressed={isLocked}
            title={
              isLocked
                ? 'Buka kunci group'
                : 'Kunci group agar anggotanya tidak berubah (berlaku saat koleksi ini aktif di For Editing Case)'
            }
            className={`w-7 h-7 rounded-md flex items-center justify-center shrink-0 ${
              isLocked ? 'bg-orange-500/20 text-orange-300' : 'bg-white/5 text-slate-500'
            }`}
          >
            {isLocked ? <Lock className="w-3.5 h-3.5" /> : <Unlock className="w-3.5 h-3.5" />}
          </button>
        </div>

        {showMove && (
          <label
            style={{ marginLeft: Math.min(3, depth) * 12 }}
            className="flex items-center gap-2 rounded-lg bg-[#141820] border border-white/10 px-2 py-1.5 text-[10px] text-slate-400"
          >
            <span className="shrink-0">Collection</span>
            <select
              value={colKey}
              onChange={(e) => {
                onMoveGroupToCollection(group.id, e.target.value || undefined);
                setExpandedGroupId(null);
              }}
              className="min-w-0 flex-1 h-7 px-1.5 rounded bg-[#0f131a] border border-white/10 text-[10px] text-slate-100"
            >
              <option value="">Default (Root)</option>
              {vertexGroupCollections.map((col) => (
                <option key={col.id} value={col.id}>
                  {col.name}
                </option>
              ))}
            </select>
          </label>
        )}
      </div>
    );
  };

  return (
    <div className="border-t border-white/10 pt-2 space-y-2">
      {/* Header */}
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-semibold text-slate-200">Vertex Groups</span>
        <span className="text-[10px] text-slate-400">{selectedVertexCount} vertex dipilih</span>
      </div>

      {/* For Editing Case dropdown — single source of truth for edit, lock & visibility */}
      <label className="flex items-center gap-2 text-[11px] text-amber-200">
        <span className="shrink-0 font-semibold">For Editing Case</span>
        <select
          value={normalizedActiveColKey}
          onChange={(e) => onActiveCollectionChange(e.target.value || undefined)}
          className="min-w-0 flex-1 h-8 px-2 rounded-lg bg-[#11151d] border border-amber-400/45 text-xs text-amber-100 font-medium"
        >
          <option value="">Default (Root)</option>
          {vertexGroupCollections.map((col) => (
            <option key={col.id} value={col.id}>
              {col.name}
            </option>
          ))}
        </select>
      </label>

      {/* Create Vertex Group Collection folder */}
      <div className="flex flex-wrap gap-1.5">
        <input
          value={newColName}
          onChange={(e) => setNewColName(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') handleCreateCollection();
          }}
          placeholder="Nama collection baru..."
          className="min-w-[120px] flex-1 h-8 px-2.5 rounded-lg bg-[#11151d] border border-white/10 text-xs text-slate-100 placeholder:text-slate-500"
        />
        {vertexGroupCollections.length > 0 && (
          <select
            value={newColParentId}
            onChange={(e) => setNewColParentId(e.target.value)}
            title="Induk collection vertex group"
            className="h-8 px-2 rounded-lg bg-[#11151d] border border-white/10 text-[10px] text-slate-300 max-w-[110px]"
          >
            <option value="">Di Root</option>
            {vertexGroupCollections.map((col) => (
              <option key={col.id} value={col.id}>
                ↳ {col.name}
              </option>
            ))}
          </select>
        )}
        <button
          type="button"
          disabled={!newColName.trim()}
          onClick={handleCreateCollection}
          className="h-8 px-2.5 rounded-lg bg-[#2a3140] hover:bg-[#343d50] border border-white/10 text-slate-100 text-[11px] font-semibold flex items-center gap-1 disabled:opacity-40 shrink-0"
        >
          <FolderPlus className="w-3.5 h-3.5" />
          <span>Buat</span>
        </button>
      </div>

      {/* Create Vertex Group inside the active collection */}
      <div className="flex gap-2">
        <input
          value={newGroupName}
          onChange={(e) => setNewGroupName(e.target.value)}
          placeholder="Nama group"
          className="min-w-0 flex-1 h-9 px-3 rounded-lg bg-[#11151d] border border-white/10 text-xs text-slate-100"
        />
        <button
          type="button"
          disabled={!newGroupName.trim()}
          onClick={() => {
            onCreateVertexGroup(
              newGroupName.trim(),
              vertexGroupNewVertexTarget === '__auto__'
                ? undefined
                : vertexGroupNewVertexTarget || undefined,
              normalizedActiveColKey || undefined
            );
            setNewGroupName('');
          }}
          className="min-h-9 px-3 rounded-lg bg-amber-500 text-slate-950 text-xs font-bold disabled:opacity-40 shrink-0"
        >
          Buat + Assign
        </button>
      </div>

      {/* Auto-assign target for newly created vertices (scoped to active Editing Case) */}
      <label className="flex items-center gap-2 text-[11px] text-slate-400">
        <span className="shrink-0">Masukkan ke</span>
        <select
          value={vertexGroupNewVertexTarget}
          onChange={(e) => onVertexGroupNewVertexTargetChange(e.target.value)}
          className="min-w-0 flex-1 h-8 px-2 rounded-lg bg-[#11151d] border border-white/10 text-xs text-slate-200"
        >
          <option value="__auto__">Otomatis</option>
          <option value="">Tanpa induk</option>
          {activeColNamedGroups.map((group) => (
            <option key={group.id} value={group.id} disabled={Boolean(group.locked)}>
              {group.name}
              {group.locked ? ' · terkunci' : ''}
            </option>
          ))}
        </select>
      </label>

      {/* Collection folders + nested groups */}
      <div className="space-y-1.5 max-h-48 overflow-y-auto overscroll-contain pr-0.5">
        {collectionRows.map(({ collection, depth }) => {
          const members = vertexGroups.filter(
            (g) => !g.isDefault && getVertexGroupCollectionKey(g, vertexGroupCollections) === collection.id
          );
          const isActiveCase = normalizedActiveColKey === collection.id;
          return (
            <div
              key={collection.id}
              style={{ marginLeft: Math.min(3, depth) * 12 }}
              className={`rounded-xl border overflow-hidden ${
                isActiveCase
                  ? 'border-amber-400/55 bg-[#191f2a]'
                  : 'border-white/10 bg-[#151922]/90'
              }`}
            >
              <div
                className={`flex items-center gap-1.5 px-2 py-1.5 ${
                  isActiveCase ? 'bg-amber-500/15' : 'bg-[#1d222e]'
                }`}
              >
                <button
                  type="button"
                  onClick={() => onToggleCollectionCollapsed(collection.id)}
                  aria-label={collection.collapsed ? `Buka ${collection.name}` : `Tutup ${collection.name}`}
                  className="w-6 h-6 rounded flex items-center justify-center text-slate-400 hover:text-slate-100"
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
                <button
                  type="button"
                  onClick={() => onActiveCollectionChange(collection.id)}
                  title="Jadikan For Editing Case aktif"
                  className="text-left text-xs font-semibold text-slate-100 truncate flex-1"
                >
                  {collection.name}
                </button>
                {isActiveCase && (
                  <span className="rounded px-1.5 py-0.5 text-[9px] font-bold bg-amber-500/25 border border-amber-400/50 text-amber-200 shrink-0">
                    Editing
                  </span>
                )}
                <span className="text-[10px] text-slate-400 font-mono-num shrink-0">
                  {members.length}
                </span>
                <button
                  type="button"
                  onClick={() => onDeleteCollection(collection.id)}
                  aria-label={`Hapus collection ${collection.name}`}
                  title="Hapus collection (group dipindah ke Root)"
                  className="min-w-[24px] min-h-[24px] rounded bg-red-500/15 hover:bg-red-500/25 text-red-300 flex items-center justify-center"
                >
                  <Trash2 className="w-3 h-3" />
                </button>
              </div>
              {!collection.collapsed && (
                <div className="p-1.5 space-y-1">
                  {members.length === 0 ? (
                    <div className="text-[10px] text-slate-500 italic px-2 py-1">
                      Collection kosong — buat group saat koleksi ini dipilih di For Editing Case.
                    </div>
                  ) : (
                    buildVertexGroupTreeRows(members, false).map(({ group, depth: gDepth }) =>
                      renderGroupRow(group, gDepth, isActiveCase)
                    )
                  )}
                </div>
              )}
            </div>
          );
        })}

        {/* Default / Root groups */}
        <div
          className={`space-y-1 rounded-xl border p-1.5 ${
            normalizedActiveColKey === ROOT_VERTEX_GROUP_COLLECTION_ID
              ? 'border-amber-400/45 bg-[#191f2a]/70'
              : 'border-white/5 bg-[#141820]/50'
          }`}
        >
          {vertexGroupCollections.length > 0 && (
            <div className="flex items-center justify-between px-1 pb-0.5">
              <button
                type="button"
                onClick={() => onActiveCollectionChange(undefined)}
                className="text-[10px] font-semibold uppercase tracking-wide text-slate-400 hover:text-slate-200"
              >
                Default (Root)
              </button>
              {normalizedActiveColKey === ROOT_VERTEX_GROUP_COLLECTION_ID && (
                <span className="rounded px-1.5 py-0.5 text-[9px] font-bold bg-amber-500/25 border border-amber-400/50 text-amber-200">
                  Editing
                </span>
              )}
            </div>
          )}
          {buildVertexGroupTreeRows(rootNamedGroups, false).map(({ group, depth: gDepth }) =>
            renderGroupRow(
              group,
              gDepth,
              normalizedActiveColKey === ROOT_VERTEX_GROUP_COLLECTION_ID
            )
          )}
          {defaultGroup && renderGroupRow(defaultGroup, 0, true)}
        </div>
      </div>

      {/* Restored: Pindahkan Seleksi (exclusive within the target group's collection) */}
      <div className="flex gap-2">
        <select
          value={effectiveAssignGroupId}
          onChange={(e) => setAssignGroupId(e.target.value)}
          aria-label="Group untuk seleksi terpilih"
          className="min-w-0 flex-1 h-9 px-2 rounded-lg bg-[#11151d] border border-white/10 text-xs text-slate-200"
        >
          {vertexGroups.map((group) => {
            const colName = !group.isDefault
              ? collectionById.get(getVertexGroupCollectionKey(group, vertexGroupCollections))?.name
              : undefined;
            return (
              <option key={group.id} value={group.id} disabled={Boolean(group.locked)}>
                {colName ? `[${colName}] ` : ''}
                {group.name}
                {group.exclusive ? ' · Opt-Out' : ''}
                {group.locked ? ' · terkunci' : ''}
              </option>
            );
          })}
        </select>
        <button
          type="button"
          disabled={
            selectedVertexCount === 0 ||
            !vertexGroups.some((group) => group.id === effectiveAssignGroupId) ||
            Boolean(vertexGroups.find((group) => group.id === effectiveAssignGroupId)?.locked)
          }
          onClick={() => onAssignSelectedToGroup(effectiveAssignGroupId)}
          className="min-h-9 px-3 rounded-lg bg-[#303746] text-xs font-semibold text-slate-100 disabled:opacity-40 shrink-0"
        >
          Pindahkan Seleksi
        </button>
      </div>

      <p className="text-[10px] text-slate-500">
        Dalam 1 collection, tiap vertex hanya boleh di 1 group agar kunci & visibilitas tidak saling bertentangan. Antar collection berbeda, vertex boleh masuk ke group berbeda kecuali ditandai Opt-Out (perisai).
      </p>
    </div>
  );
};
