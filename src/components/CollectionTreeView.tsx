import React, { useMemo, useState } from 'react';
import {
  Bone,
  Boxes,
  ChevronDown,
  ChevronRight,
  Crosshair,
  Spline,
  Eye,
  EyeOff,
  Folder,
  FolderOpen,
  FolderPlus,
  GitBranch,
  Link2,
  Lock,
  Puzzle,
  Trash2,
} from 'lucide-react';
import { ArmatureData, ObjectGroup, RigSelection, SceneCollection, SceneObject } from '../engine/types';
import {
  buildBoneTreeRows,
  buildCollectionTreeRows,
  buildObjectTreeRows,
  getArmatureCollectionIds,
  getDescendantObjectIds,
  getObjectCollectionIds,
  isArmatureInCollection,
  isObjectInCollection,
  wouldCreateCollectionCycle,
} from '../engine/sceneTree';
import { isCurveObject, isCurveSkinObject, isEmptyObject, isInternalObject } from '../engine/objectCore';
import { getAddonLabel, isAddonEnabled } from '../addons/registry';
import { EditorAddonsState } from '../addons/types';
import { resolveObjectAddonId } from '../engine/geometryNodes';

interface CollectionTreeViewProps {
  objects: SceneObject[];
  collections: SceneCollection[];
  objectGroups?: ObjectGroup[];
  armatures?: ArmatureData[];
  activeObjectId: string | undefined;
  selectedObjectIds?: string[];
  selectedGroupId?: string | null;
  activeArmatureId?: string | null;
  rigSelection?: RigSelection;
  addonsState: EditorAddonsState;
  compact?: boolean;
  onSelectObject: (id: string, options?: { multi?: boolean; fromOutliner?: boolean }) => void;
  onSelectGroup?: (groupId: string) => void;
  onUpdateObject: (id: string, patch: Partial<SceneObject>) => void;
  onDeleteObject: (id: string) => void;
  onSelectArmature?: (id: string) => void;
  onSelectBone?: (armatureId: string, boneId: string) => void;
  onToggleArmatureVisibility?: (id: string) => void;
  onDeleteArmature?: (id: string) => void;
  onMoveArmatureToCollection?: (armatureId: string, collectionId: string | undefined) => void;
  onToggleArmatureCollection?: (armatureId: string, collectionId: string) => void;
  onToggleArmatureMultiCollection?: (armatureId: string) => void;
  onSetObjectParent: (childId: string, parentId: string | undefined) => void;
  onMoveObjectToCollection: (objectId: string, collectionId: string | undefined) => void;
  onToggleObjectCollection: (objectId: string, collectionId: string) => void;
  onToggleObjectMultiCollection: (objectId: string) => void;
  onCreateCollection: (name: string, parentCollectionId?: string) => void;
  onToggleCollectionVisibility: (collectionId: string) => void;
  onToggleCollectionCollapsed: (collectionId: string) => void;
  onDeleteCollection: (collectionId: string) => void;
  onCreateObjectGroup?: (name: string) => void;
  onToggleObjectGroupVisibility?: (groupId: string) => void;
  onToggleObjectGroupCollapsed?: (groupId: string) => void;
  onDeleteObjectGroup?: (groupId: string) => void;
  onAssignObjectToGroup?: (objectId: string, groupId: string | undefined) => void;
  onAssignArmatureToGroup?: (armatureId: string, groupId: string | undefined) => void;
}

export const CollectionTreeView: React.FC<CollectionTreeViewProps> = ({
  objects,
  collections,
  objectGroups = [],
  armatures = [],
  activeObjectId,
  selectedObjectIds,
  selectedGroupId = null,
  activeArmatureId,
  rigSelection = null,
  addonsState,
  compact = false,
  onSelectObject,
  onSelectGroup,
  onUpdateObject,
  onDeleteObject,
  onSelectArmature,
  onSelectBone,
  onToggleArmatureVisibility,
  onDeleteArmature,
  onMoveArmatureToCollection,
  onToggleArmatureCollection,
  onToggleArmatureMultiCollection,
  onSetObjectParent,
  onMoveObjectToCollection,
  onToggleObjectCollection,
  onToggleObjectMultiCollection,
  onCreateCollection,
  onToggleCollectionVisibility,
  onToggleCollectionCollapsed,
  onDeleteCollection,
  onCreateObjectGroup,
  onToggleObjectGroupVisibility,
  onToggleObjectGroupCollapsed,
  onDeleteObjectGroup,
  onAssignObjectToGroup,
  onAssignArmatureToGroup,
}) => {
  const [newColName, setNewColName] = useState('');
  const [newColParentId, setNewColParentId] = useState('');
  const [newGroupName, setNewGroupName] = useState('');
  const [expandedObjControlsId, setExpandedObjControlsId] = useState<string | null>(null);
  const [expandedArmControlsId, setExpandedArmControlsId] = useState<string | null>(null);
  const [collapsedArmIds, setCollapsedArmIds] = useState<Set<string>>(() => new Set());
  const [collapsedParentIds, setCollapsedParentIds] = useState<Set<string>>(() => new Set());

  const toggleArmCollapsed = (armId: string) => {
    setCollapsedArmIds((prev) => {
      const next = new Set(prev);
      if (next.has(armId)) next.delete(armId);
      else next.add(armId);
      return next;
    });
  };

  const toggleParentCollapsed = (parentId: string) => {
    setCollapsedParentIds((prev) => {
      const next = new Set(prev);
      if (next.has(parentId)) next.delete(parentId);
      else next.add(parentId);
      return next;
    });
  };

  const hasCollapsedAncestor = (obj: SceneObject): boolean => {
    let cur = obj.parentId;
    const seen = new Set<string>();
    while (cur && !seen.has(cur)) {
      if (collapsedParentIds.has(cur)) return true;
      seen.add(cur);
      cur = objects.find((o) => o.id === cur)?.parentId;
    }
    return false;
  };

  const collectionById = useMemo(
    () => new Map(collections.map((c) => [c.id, c])),
    [collections]
  );
  const groupById = useMemo(
    () => new Map(objectGroups.map((g) => [g.id, g])),
    [objectGroups]
  );

  const collectionRows = useMemo(
    () => buildCollectionTreeRows(collections),
    [collections]
  );

  // Root objects (no valid collection and no valid ObjectGroup assigned)
  const ungroupedObjects = useMemo(
    () =>
      objects.filter(
        (o) =>
          !getObjectCollectionIds(o).some((cid) => collectionById.has(cid)) &&
          !(o.groupId && groupById.has(o.groupId))
      ),
    [objects, collectionById, groupById]
  );

  const ungroupedArmatures = useMemo(
    () =>
      armatures.filter(
        (a) =>
          !getArmatureCollectionIds(a).some((cid) => collectionById.has(cid)) &&
          !(a.groupId && groupById.has(a.groupId))
      ),
    [armatures, collectionById, groupById]
  );

  const renderObjectRow = (
    containerKey: string,
    obj: SceneObject,
    depth: number,
    hasChildren: boolean,
    isChildOfHidden = false
  ) => {
    if (hasCollapsedAncestor(obj)) return null;
    const isInternal = isInternalObject(obj);
    const isCurveSkin = isCurveSkinObject(obj);
    const isParentCollapsed = hasChildren && collapsedParentIds.has(obj.id);
    const selList = selectedObjectIds && selectedObjectIds.length > 0
      ? selectedObjectIds
      : activeObjectId
        ? [activeObjectId]
        : [];
    const selOrder = selList.indexOf(obj.id);
    const isSel = selOrder === 0;
    const isSecondarySel = selOrder > 0;
    const isMultiActive = selList.length >= 2;
    const ownerAddonId = resolveObjectAddonId(obj);
    const ownerAddonEnabled = isAddonEnabled(addonsState, ownerAddonId);
    const showControls = expandedObjControlsId === obj.id;
    const isMarkedMulti = Boolean(obj.allowMultiCollection);
    const objColIds = getObjectCollectionIds(obj).filter((cid) => collectionById.has(cid));
    const isLinkedMultiple = objColIds.length > 1;
    const invalidParentIds = getDescendantObjectIds(objects, obj.id);
    invalidParentIds.add(obj.id);
    const parentObj = obj.parentId ? objects.find((o) => o.id === obj.parentId) : undefined;
    const parentArm = obj.parentArmatureId
      ? armatures.find((a) => a.id === obj.parentArmatureId)
      : undefined;
    const parentBone =
      parentArm && obj.parentBoneId
        ? parentArm.bones.find((b) => b.id === obj.parentBoneId)
        : undefined;
    const indentPx = Math.min(4, depth) * 14;

    const rowSurfaceClass = isMarkedMulti
      ? isSel
        ? 'bg-cyan-500/20 border-cyan-300/75 ring-1 ring-amber-400/50'
        : isSecondarySel
          ? 'bg-amber-200/20 border-amber-200/85 ring-1 ring-amber-200/40'
          : 'bg-cyan-950/65 border-cyan-400/45 hover:border-cyan-300/70'
      : isSel
        ? 'bg-amber-500/15 border-amber-500/55'
        : isSecondarySel
          ? 'bg-amber-200/20 border-amber-200/85 ring-1 ring-amber-200/40'
          : 'bg-[#222630] border-white/10 hover:border-white/20';

    return (
      <div key={`${containerKey}:${obj.id}`} className="space-y-1">
        <div
          className={`rounded-xl border flex items-center justify-between gap-1.5 transition-colors ${
            compact ? 'px-2 py-1.5' : 'px-2.5 py-2'
          } ${rowSurfaceClass} ${isChildOfHidden ? 'opacity-60' : ''}`}
          style={{ marginLeft: indentPx }}
        >
          {hasChildren && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                toggleParentCollapsed(obj.id);
              }}
              aria-label={isParentCollapsed ? `Expand ${obj.name}` : `Collapse ${obj.name}`}
              title={isParentCollapsed ? 'Tampilkan child' : 'Sembunyikan child'}
              className="min-w-[22px] min-h-[26px] rounded flex items-center justify-center text-slate-400 hover:text-slate-100 hover:bg-white/10 shrink-0"
            >
              {isParentCollapsed ? (
                <ChevronRight className="w-3.5 h-3.5" />
              ) : (
                <ChevronDown className="w-3.5 h-3.5" />
              )}
            </button>
          )}
          <button
            type="button"
            onClick={(e) => onSelectObject(obj.id, { multi: e.shiftKey, fromOutliner: true })}
            className="flex-1 text-left min-h-[30px] flex items-center gap-1.5 min-w-0"
          >
            {depth > 0 && (
              <span className="text-[11px] text-slate-500 shrink-0 leading-none select-none">
                └
              </span>
            )}
            {isEmptyObject(obj) ? (
              <Crosshair
                className={`w-3.5 h-3.5 shrink-0 ${
                  obj.ikLink?.role === 'target'
                    ? 'text-cyan-300'
                    : obj.ikLink?.role === 'pole'
                    ? 'text-pink-300'
                    : 'text-amber-300'
                }`}
              />
            ) : isCurveSkin ? (
              <Spline className="w-3.5 h-3.5 shrink-0 text-amber-300" />
            ) : isCurveObject(obj) ? (
              <Spline className="w-3.5 h-3.5 shrink-0 text-sky-300" />
            ) : (
              <span
                className="w-3 h-3 rounded-sm shrink-0 border border-white/20"
                style={{ backgroundColor: obj.color }}
              />
            )}
            <span className="text-xs font-semibold text-slate-100 truncate">
              {obj.name}
            </span>
            {isEmptyObject(obj) && (
              <span
                className={`inline-flex items-center rounded px-1 py-0.5 text-[9px] font-semibold shrink-0 border ${
                  obj.ikLink?.role === 'target'
                    ? 'border-cyan-400/35 bg-cyan-500/15 text-cyan-200'
                    : obj.ikLink?.role === 'pole'
                    ? 'border-pink-400/35 bg-pink-500/15 text-pink-200'
                    : 'border-amber-400/35 bg-amber-500/15 text-amber-200'
                }`}
              >
                {obj.ikLink ? 'IK Empty' : 'Empty'}
              </span>
            )}
            {isCurveSkin && (
              <span className="inline-flex items-center rounded px-1 py-0.5 text-[9px] font-semibold shrink-0 border border-amber-400/40 bg-amber-500/15 text-amber-200">
                curveSkin
              </span>
            )}
            {isCurveObject(obj) && (
              <span className="inline-flex items-center rounded px-1 py-0.5 text-[9px] font-semibold shrink-0 border border-sky-400/35 bg-sky-500/15 text-sky-200">
                Curve
              </span>
            )}
            {isInternal && (
              <span
                title="Objek internal — dikelola oleh induknya (tidak bisa diedit/transform generik)"
                className="inline-flex items-center gap-0.5 rounded px-1 py-0.5 text-[9px] font-semibold shrink-0 border border-slate-400/35 bg-slate-500/20 text-slate-200"
              >
                <Lock className="w-2.5 h-2.5" />
                <span>Internal</span>
              </span>
            )}
            {isMultiActive && isSel && (
              <span
                title="Objek aktif pertama (akan menjadi Parent pada Jadikan Anak)"
                className="inline-flex items-center rounded px-1 py-0.5 text-[9px] font-bold shrink-0 border border-amber-400/60 bg-amber-500/25 text-amber-200 font-mono-num"
              >
                #1 Parent
              </span>
            )}
            {isMultiActive && isSecondarySel && (
              <span
                title="Objek pilihan sekunder (akan menjadi Anak pada Jadikan Anak)"
                className="inline-flex items-center rounded px-1 py-0.5 text-[9px] font-bold shrink-0 border border-amber-200/80 bg-amber-200/25 text-amber-50 font-mono-num"
              >
                #{selOrder + 1}
              </span>
            )}
            {parentBone && (
              <span
                title={`Anak dari bone "${parentBone.name}" (${parentArm?.name ?? 'Armature'})`}
                className="inline-flex items-center gap-0.5 rounded px-1 py-0.5 text-[9px] font-semibold shrink-0 border border-sky-400/35 bg-sky-500/15 text-sky-200 max-w-[80px] truncate"
              >
                <Bone className="w-2.5 h-2.5 shrink-0" />
                <span className="truncate">{parentBone.name}</span>
              </span>
            )}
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
            {!isEmptyObject(obj) && (
              <span className="text-[10px] text-slate-400 font-mono-num shrink-0 hidden sm:inline">
                {obj.mesh.vertices.length}v
              </span>
            )}
          </button>

          <div className="flex items-center gap-1 shrink-0">
            {!isInternal && (
              <>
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
              </>
            )}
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
            {!isInternal && (
              <button
                type="button"
                onClick={() => onDeleteObject(obj.id)}
                aria-label={`Hapus ${obj.name}`}
                title={`Hapus ${obj.name}`}
                className="min-w-[28px] min-h-[28px] rounded-lg bg-red-500/15 hover:bg-red-500/25 text-red-300 flex items-center justify-center"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            )}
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
            {onAssignObjectToGroup && (
              <label className="flex items-center gap-1.5 text-[10px] text-slate-400 min-w-0 sm:col-span-2">
                <span className="shrink-0 w-14 text-emerald-300">Group</span>
                <select
                  value={obj.groupId && groupById.has(obj.groupId) ? obj.groupId : ''}
                  onChange={(e) =>
                    onAssignObjectToGroup(obj.id, e.target.value || undefined)
                  }
                  className="min-w-0 flex-1 h-7 px-1.5 rounded bg-[#0f131a] border border-emerald-500/30 text-[10px] text-slate-100"
                >
                  <option value="">Tanpa Group</option>
                  {objectGroups.map((grp) => (
                    <option key={grp.id} value={grp.id}>
                      {grp.name}
                    </option>
                  ))}
                </select>
                <span className="text-[9px] text-slate-500 shrink-0 hidden sm:inline">
                  1 group/objek
                </span>
              </label>
            )}
          </div>
        )}
      </div>
    );
  };

  const renderArmatureRow = (
    containerKey: string,
    arm: ArmatureData,
    depth: number,
    isChildOfHidden = false,
    candidateChildObjects: SceneObject[] = []
  ) => {
    const isSel = activeArmatureId === arm.id;
    const showControls = expandedArmControlsId === arm.id;
    const isMarkedMulti = Boolean(arm.allowMultiCollection);
    const armColIds = getArmatureCollectionIds(arm).filter((cid) => collectionById.has(cid));
    const isLinkedMultiple = armColIds.length > 1;
    const isCollapsed = collapsedArmIds.has(arm.id);
    const boneRows = buildBoneTreeRows(arm.bones);
    const boneIdSet = new Set(arm.bones.map((b) => b.id));
    const orphanArmObjects = candidateChildObjects.filter(
      (o) => !o.parentBoneId || !boneIdSet.has(o.parentBoneId)
    );
    const hasExpandable = boneRows.length > 0 || orphanArmObjects.length > 0;
    const indentPx = Math.min(4, depth) * 14;

    const rowSurfaceClass = isMarkedMulti
      ? isSel
        ? 'bg-cyan-500/20 border-cyan-300/75 ring-1 ring-sky-400/50'
        : 'bg-cyan-950/65 border-cyan-400/45 hover:border-cyan-300/70'
      : isSel
        ? 'bg-sky-500/15 border-sky-400/50'
        : 'bg-[#1e2532] border-white/10 hover:border-white/20';

    return (
      <div key={`${containerKey}:arm:${arm.id}`} className="space-y-1">
        <div
          className={`rounded-xl border flex items-center justify-between gap-1.5 transition-colors ${
            compact ? 'px-2 py-1.5' : 'px-2.5 py-2'
          } ${rowSurfaceClass} ${isChildOfHidden ? 'opacity-60' : ''}`}
          style={{ marginLeft: indentPx }}
        >
          {hasExpandable && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                toggleArmCollapsed(arm.id);
              }}
              aria-label={isCollapsed ? `Tampilkan child bone ${arm.name}` : `Sembunyikan child bone ${arm.name}`}
              aria-expanded={!isCollapsed}
              className="w-5 h-6 -ml-0.5 rounded flex items-center justify-center text-sky-300/80 hover:text-sky-100 hover:bg-white/5 shrink-0"
            >
              {isCollapsed ? (
                <ChevronRight className="w-3.5 h-3.5" />
              ) : (
                <ChevronDown className="w-3.5 h-3.5" />
              )}
            </button>
          )}
          <button
            type="button"
            onClick={() => onSelectArmature?.(arm.id)}
            className="flex-1 text-left min-h-[30px] flex items-center gap-1.5 min-w-0"
          >
            {depth > 0 && (
              <span className="text-[11px] text-slate-500 shrink-0 leading-none select-none">
                └
              </span>
            )}
            <Bone className="w-3.5 h-3.5 text-sky-300 shrink-0" />
            <span className="text-xs font-semibold text-slate-100 truncate">
              {arm.name}
            </span>
            <span className="inline-flex items-center rounded px-1 py-0.5 text-[9px] font-semibold shrink-0 border border-sky-400/35 bg-sky-500/15 text-sky-200">
              Bone ({arm.bones.length})
            </span>
            {isLinkedMultiple && (
              <span
                title={`Tertaut di ${armColIds.length} folder collection`}
                className="inline-flex items-center gap-0.5 rounded px-1 py-0.5 text-[9px] font-semibold shrink-0 border border-cyan-400/45 bg-cyan-500/20 text-cyan-200 font-mono-num"
              >
                {armColIds.length}F
              </span>
            )}
          </button>

          {/* Identical 4-button action bar as regular SceneObject rows */}
          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={() =>
                setExpandedArmControlsId((prev) => (prev === arm.id ? null : arm.id))
              }
              title="Atur Collection & Group"
              aria-label={`Atur hierarki ${arm.name}`}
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
              disabled={!onToggleArmatureMultiCollection}
              onClick={() => onToggleArmatureMultiCollection?.(arm.id)}
              aria-label={
                isMarkedMulti
                  ? `Matikan multi-collection untuk ${arm.name}`
                  : `Mark ${arm.name} agar bisa dikoleksi ke banyak folder`
              }
              aria-pressed={isMarkedMulti}
              title={
                isMarkedMulti
                  ? 'Opt-In aktif: armature bisa ditautkan ke banyak folder (checkbox)'
                  : 'Mark Opt-In: izinkan armature ditautkan ke banyak folder'
              }
              className={`min-w-[28px] min-h-[28px] rounded-lg flex items-center justify-center border transition-colors disabled:opacity-35 ${
                isMarkedMulti
                  ? 'bg-cyan-500/25 border-cyan-400/60 text-cyan-200'
                  : 'bg-[#181c24] border-transparent text-slate-400 hover:text-slate-200'
              }`}
            >
              <Link2 className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              disabled={!onToggleArmatureVisibility}
              onClick={() => onToggleArmatureVisibility?.(arm.id)}
              aria-label={arm.visible ? `Sembunyikan ${arm.name}` : `Tampilkan ${arm.name}`}
              className="min-w-[28px] min-h-[28px] rounded-lg bg-[#181c24] text-slate-300 flex items-center justify-center disabled:opacity-35"
            >
              {arm.visible ? (
                <Eye className="w-3.5 h-3.5" />
              ) : (
                <EyeOff className="w-3.5 h-3.5 text-slate-500" />
              )}
            </button>
            <button
              type="button"
              disabled={!onDeleteArmature}
              onClick={() => onDeleteArmature?.(arm.id)}
              aria-label={`Hapus ${arm.name}`}
              title={`Hapus ${arm.name}`}
              className="min-w-[28px] min-h-[28px] rounded-lg bg-red-500/15 hover:bg-red-500/25 text-red-300 flex items-center justify-center disabled:opacity-35"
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
            <div className="flex items-center gap-1.5 text-[10px] text-slate-500 min-w-0">
              <span className="shrink-0 w-12">Parent</span>
              <span className="flex-1 truncate px-1.5 py-1 rounded bg-[#0f131a]/60 border border-white/5 text-slate-400">
                Armature Root ({arm.bones.length} bone)
              </span>
            </div>
            {onMoveArmatureToCollection && (
              isMarkedMulti && onToggleArmatureCollection ? (
                <div className="space-y-1 min-w-0">
                  <div className="flex items-center justify-between gap-2 text-[10px]">
                    <span className="text-cyan-300 font-semibold">Collection (Multi-link)</span>
                    <span className="text-slate-400 font-mono-num">
                      {armColIds.length === 0 ? 'Scene Root' : `${armColIds.length} folder`}
                    </span>
                  </div>
                  {collections.length === 0 ? (
                    <div className="text-[10px] text-slate-500 italic">
                      Belum ada folder collection.
                    </div>
                  ) : (
                    <div className="flex flex-wrap gap-1.5">
                      {collections.map((col) => {
                        const checked = armColIds.includes(col.id);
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
                              onChange={() => onToggleArmatureCollection(arm.id, col.id)}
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
                    value={armColIds[0] ?? ''}
                    onChange={(e) =>
                      onMoveArmatureToCollection(arm.id, e.target.value || undefined)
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
              )
            )}
            {onAssignArmatureToGroup && (
              <label className="flex items-center gap-1.5 text-[10px] text-slate-400 min-w-0 sm:col-span-2">
                <span className="shrink-0 w-14 text-emerald-300">Group</span>
                <select
                  value={arm.groupId && groupById.has(arm.groupId) ? arm.groupId : ''}
                  onChange={(e) =>
                    onAssignArmatureToGroup(arm.id, e.target.value || undefined)
                  }
                  className="min-w-0 flex-1 h-7 px-1.5 rounded bg-[#0f131a] border border-emerald-500/30 text-[10px] text-slate-100"
                >
                  <option value="">Tanpa Group</option>
                  {objectGroups.map((grp) => (
                    <option key={grp.id} value={grp.id}>
                      {grp.name}
                    </option>
                  ))}
                </select>
              </label>
            )}
          </div>
        )}

        {/* Child Bone Hierarchy inside the Armature */}
        {!isCollapsed && (boneRows.length > 0 || orphanArmObjects.length > 0) && (
          <div className="space-y-1">
            {boneRows.map(({ bone, depth: bDepth }) => {
              const isBoneActive =
                rigSelection?.kind === 'bone' &&
                rigSelection.armatureId === arm.id &&
                rigSelection.boneId === bone.id;
              const boneIndent = Math.min(5, depth + 1 + bDepth) * 14;
              const boneAttachedObjs = candidateChildObjects.filter(
                (o) => o.parentBoneId === bone.id
              );
              const boneAttachedRows = buildObjectTreeRows(boneAttachedObjs);

              return (
                <React.Fragment key={`${containerKey}:arm:${arm.id}:bone:${bone.id}`}>
                  <button
                    type="button"
                    onClick={() => {
                      if (onSelectBone) onSelectBone(arm.id, bone.id);
                      else onSelectArmature?.(arm.id);
                    }}
                    className={`w-full text-left rounded-lg border flex items-center gap-1.5 transition-colors ${
                      compact ? 'px-2 py-1' : 'px-2.5 py-1.5'
                    } ${
                      isBoneActive
                        ? 'bg-amber-500/20 border-amber-400/60 text-amber-100'
                        : 'bg-[#171c26] border-white/8 text-slate-200 hover:border-sky-400/40'
                    } ${isChildOfHidden || !arm.visible ? 'opacity-55' : ''}`}
                    style={{ marginLeft: boneIndent, width: `calc(100% - ${boneIndent}px)` }}
                  >
                    <span className="text-[11px] text-slate-500 shrink-0 leading-none select-none">
                      └
                    </span>
                    <Bone
                      className={`w-3 h-3 shrink-0 ${
                        isBoneActive
                          ? 'text-amber-300'
                          : bone.side === 'left'
                            ? 'text-sky-300'
                            : bone.side === 'right'
                              ? 'text-rose-300'
                              : 'text-slate-400'
                      }`}
                    />
                    <span className="text-[11px] font-medium truncate flex-1">
                      {bone.name}
                    </span>
                    {bone.parentId && (
                      <span className="text-[9px] text-slate-500 shrink-0">
                        child
                      </span>
                    )}
                  </button>
                  {boneAttachedRows.map(({ object, depth: oDepth, hasChildren }) =>
                    renderObjectRow(
                      containerKey,
                      object,
                      depth + 2 + bDepth + oDepth,
                      hasChildren,
                      isChildOfHidden || !arm.visible
                    )
                  )}
                </React.Fragment>
              );
            })}
            {buildObjectTreeRows(orphanArmObjects).map(({ object, depth: oDepth, hasChildren }) =>
              renderObjectRow(containerKey, object, depth + 1 + oDepth, hasChildren, isChildOfHidden || !arm.visible)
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

  const handleCreateGroup = () => {
    const trimmed = newGroupName.trim();
    if (!trimmed || !onCreateObjectGroup) return;
    onCreateObjectGroup(trimmed);
    setNewGroupName('');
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

      {/* Create Object Group (strictly 1 group per object) */}
      {onCreateObjectGroup && (
        <div className="space-y-1">
          <div className="flex items-center justify-between px-0.5">
            <span className="text-[10px] font-semibold uppercase tracking-wide text-emerald-300/90 flex items-center gap-1">
              <Boxes className="w-3 h-3" />
              Objek Group
            </span>
            <span className="text-[9px] text-slate-500">1 group per objek</span>
          </div>
          <div className="flex flex-wrap gap-1.5">
            <input
              value={newGroupName}
              onChange={(e) => setNewGroupName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') handleCreateGroup();
              }}
              placeholder="Nama objek group baru..."
              className="min-w-[120px] flex-1 h-8 px-2.5 rounded-lg bg-[#11151d] border border-emerald-500/25 text-xs text-slate-100 placeholder:text-slate-500"
            />
            <button
              type="button"
              disabled={!newGroupName.trim()}
              onClick={handleCreateGroup}
              className="h-8 px-2.5 rounded-lg bg-emerald-500 text-slate-950 text-[11px] font-bold flex items-center gap-1 disabled:opacity-40 shrink-0"
            >
              <Boxes className="w-3.5 h-3.5" />
              <span>Buat Group</span>
            </button>
          </div>
        </div>
      )}

      {/* Empty scene state */}
      {objects.length === 0 && armatures.length === 0 && collections.length === 0 && objectGroups.length === 0 && (
        <div className="rounded-xl border border-dashed border-white/15 bg-[#151922]/60 px-3 py-4 text-center text-xs text-slate-400">
          Scene kosong. Tambah objek baru dari tab <strong className="text-slate-200">Buat</strong> atau buat folder collection.
        </div>
      )}

      {/* Object Groups + Collection folders + ungrouped trees */}
      <div className={`space-y-1.5 ${compact ? 'max-h-56 overflow-y-auto overscroll-contain pr-0.5' : ''}`}>
        {objectGroups.map((group) => {
          const memberObjs = objects.filter((o) => o.groupId === group.id);
          const memberArms = armatures.filter((a) => a.groupId === group.id);
          const totalMembers = memberObjs.length + memberArms.length;
          const rows = buildObjectTreeRows(memberObjs);
          const grpHidden = !group.visible;

          const isGroupSelected = selectedGroupId === group.id;

          return (
            <div
              key={group.id}
              className={`rounded-xl border overflow-hidden transition-colors ${
                isGroupSelected
                  ? 'border-emerald-400 bg-emerald-950/35 ring-1 ring-emerald-400/60'
                  : 'border-emerald-500/30 bg-[#151d20]/90'
              }`}
            >
              <div
                onClick={() => onSelectGroup?.(group.id)}
                className={`flex items-center gap-1.5 px-2 py-1.5 cursor-pointer transition-colors ${
                  isGroupSelected ? 'bg-emerald-500/20' : 'bg-[#1b272a] hover:bg-[#203033]'
                }`}
              >
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onToggleObjectGroupCollapsed?.(group.id);
                  }}
                  className="w-6 h-6 rounded flex items-center justify-center text-emerald-300/80 hover:text-emerald-100"
                  aria-label={group.collapsed ? `Buka group ${group.name}` : `Tutup group ${group.name}`}
                >
                  {group.collapsed ? (
                    <ChevronRight className="w-3.5 h-3.5" />
                  ) : (
                    <ChevronDown className="w-3.5 h-3.5" />
                  )}
                </button>
                <Boxes className={`w-3.5 h-3.5 shrink-0 ${isGroupSelected ? 'text-emerald-400' : 'text-emerald-300'}`} />
                <span className={`text-xs font-semibold truncate flex-1 ${isGroupSelected ? 'text-emerald-200' : 'text-emerald-50'}`}>
                  {group.name}
                </span>
                <span className="text-[10px] text-emerald-200/75 font-mono-num shrink-0">
                  {totalMembers}
                </span>
                {onToggleObjectGroupVisibility && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onToggleObjectGroupVisibility(group.id);
                    }}
                    aria-label={group.visible ? `Sembunyikan group ${group.name}` : `Tampilkan group ${group.name}`}
                    className={`min-w-[26px] min-h-[26px] rounded flex items-center justify-center ${
                      grpHidden ? 'bg-slate-800 text-slate-500' : 'bg-white/5 text-slate-200'
                    }`}
                  >
                    {group.visible ? (
                      <Eye className="w-3.5 h-3.5" />
                    ) : (
                      <EyeOff className="w-3.5 h-3.5" />
                    )}
                  </button>
                )}
                {onDeleteObjectGroup && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onDeleteObjectGroup(group.id);
                    }}
                    aria-label={`Hapus group ${group.name}`}
                    title="Hapus group (objek tetap ada di Scene Root)"
                    className="min-w-[26px] min-h-[26px] rounded bg-red-500/15 hover:bg-red-500/25 text-red-300 flex items-center justify-center"
                  >
                    <Trash2 className="w-3 h-3" />
                  </button>
                )}
              </div>
              {!group.collapsed && (
                <div className="p-1.5 space-y-1">
                  {totalMembers === 0 ? (
                    <div className="text-[10px] text-slate-500 italic px-2 py-1">
                      Group kosong — pilih group ini pada dropdown objek atau armature.
                    </div>
                  ) : (
                    (() => {
                      const armIds = new Set(memberArms.map((a) => a.id));
                      const remainingObjs = memberObjs.filter(
                        (o) => !o.parentArmatureId || !armIds.has(o.parentArmatureId) || Boolean(o.parentId)
                      );
                      const remainingRows = buildObjectTreeRows(remainingObjs);
                      return (
                        <>
                          {memberArms.map((arm) => {
                            const boneKids = memberObjs.filter(
                              (o) => o.parentArmatureId === arm.id && !o.parentId
                            );
                            return renderArmatureRow(group.id, arm, 1, grpHidden, boneKids);
                          })}
                          {remainingRows.map(({ object, depth: objDepth, hasChildren }) =>
                            renderObjectRow(group.id, object, objDepth + 1, hasChildren, grpHidden)
                          )}
                        </>
                      );
                    })()
                  )}
                </div>
              )}
            </div>
          );
        })}

        {collectionRows.map(({ collection, depth }) => {
          const members = objects.filter((o) => isObjectInCollection(o, collection.id));
          const colArms = armatures.filter((a) => isArmatureInCollection(a, collection.id));
          const colArmIds = new Set(colArms.map((a) => a.id));
          const remainingColObjs = members.filter(
            (o) => !o.parentArmatureId || !colArmIds.has(o.parentArmatureId) || Boolean(o.parentId)
          );
          const rows = buildObjectTreeRows(remainingColObjs);
          const totalCount = members.length + colArms.length;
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
                  {totalCount}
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
                  {totalCount === 0 ? (
                    <div className="text-[10px] text-slate-500 italic px-2 py-1">
                      Folder kosong — tekan ikon cabang pada objek atau bone untuk memindahkan ke sini.
                    </div>
                  ) : (
                    <>
                      {colArms.map((arm) => {
                        const boneKids = members.filter(
                          (o) => o.parentArmatureId === arm.id && !o.parentId
                        );
                        return renderArmatureRow(collection.id, arm, 0, colHidden, boneKids);
                      })}
                      {rows.map(({ object, depth: objDepth, hasChildren }) =>
                        renderObjectRow(collection.id, object, objDepth, hasChildren, colHidden)
                      )}
                    </>
                  )}
                </div>
              )}
            </div>
          );
        })}

        {/* Root / ungrouped objects & armatures tree */}
        {(ungroupedObjects.length > 0 || ungroupedArmatures.length > 0) && (
          <div className="space-y-1">
            {(collections.length > 0 || objectGroups.length > 0) && (
              <div className="text-[10px] font-semibold uppercase tracking-wide text-slate-500 px-1 pt-1">
                Scene Root ({ungroupedObjects.length + ungroupedArmatures.length})
              </div>
            )}
            {(() => {
              const armIds = new Set(ungroupedArmatures.map((a) => a.id));
              const remainingRootObjs = ungroupedObjects.filter(
                (o) => !o.parentArmatureId || !armIds.has(o.parentArmatureId) || Boolean(o.parentId)
              );
              return (
                <>
                  {ungroupedArmatures.map((arm) => {
                    const boneKids = ungroupedObjects.filter(
                      (o) => o.parentArmatureId === arm.id && !o.parentId
                    );
                    return renderArmatureRow('root', arm, 0, false, boneKids);
                  })}
                  {buildObjectTreeRows(remainingRootObjs).map(({ object, depth, hasChildren }) =>
                    renderObjectRow('root', object, depth, hasChildren, false)
                  )}
                </>
              );
            })()}
          </div>
        )}
      </div>
    </div>
  );
};
