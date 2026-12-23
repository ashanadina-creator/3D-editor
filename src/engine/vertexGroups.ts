import { MeshData, VertexGroup, VertexGroupCollection } from './types';

export const DEFAULT_VERTEX_GROUP_ID = 'default';
export const ROOT_VERTEX_GROUP_COLLECTION_ID = '';

/** Returns a default Vertex Group list containing the implicit Default group. */
export function createDefaultVertexGroups(): VertexGroup[] {
  return [
    {
      id: DEFAULT_VERTEX_GROUP_ID,
      name: 'Default',
      vertexIds: [],
      hidden: false,
      isDefault: true,
    },
  ];
}

/** Guarantees a non-empty vertex group list with an implicit Default group present. */
export function ensureVertexGroups(groups?: VertexGroup[]): VertexGroup[] {
  if (!groups || groups.length === 0) return createDefaultVertexGroups();
  const hasDefault = groups.some((g) => g.isDefault);
  return hasDefault ? groups : [...groups, ...createDefaultVertexGroups()];
}

/** Clones vertex groups deeply so undo/redo snapshots never share mutable arrays. */
export function cloneVertexGroups(groups?: VertexGroup[]): VertexGroup[] | undefined {
  if (!groups) return undefined;
  return groups.map((g) => ({ ...g, vertexIds: [...g.vertexIds] }));
}

/** Clones vertex group collections deeply. */
export function cloneVertexGroupCollections(
  collections?: VertexGroupCollection[]
): VertexGroupCollection[] | undefined {
  if (!collections) return undefined;
  return collections.map((c) => ({ ...c }));
}

/** Normalizes a vertex group collection ID: missing or deleted IDs resolve to Root (''). */
export function normalizeVertexGroupCollectionId(
  collectionId: string | undefined,
  collections?: VertexGroupCollection[]
): string {
  if (!collectionId) return ROOT_VERTEX_GROUP_COLLECTION_ID;
  if (collections && !collections.some((c) => c.id === collectionId)) {
    return ROOT_VERTEX_GROUP_COLLECTION_ID;
  }
  return collectionId;
}

/** Returns the effective collection key of a group (undefined/unknown -> ''). */
export function getVertexGroupCollectionKey(
  group: VertexGroup,
  collections?: VertexGroupCollection[]
): string {
  return normalizeVertexGroupCollectionId(group.collectionId, collections);
}

/**
 * Filters a vertex group list strictly to the active "For Editing Case" collection
 * (plus the implicit Default group). Groups from other collections never affect
 * visibility, locking, or editing protection.
 */
export function filterGroupsForEditingCase(
  groups: VertexGroup[] | undefined,
  activeCollectionId?: string,
  collections?: VertexGroupCollection[]
): VertexGroup[] {
  if (!groups?.length) return [];
  const scopeKey = normalizeVertexGroupCollectionId(activeCollectionId, collections);
  return groups.filter(
    (g) => g.isDefault || getVertexGroupCollectionKey(g, collections) === scopeKey
  );
}

/** Returns true if setting collectionId.parentCollectionId = newParentId would create a cycle. */
export function wouldCreateVertexGroupCollectionCycle(
  collections: VertexGroupCollection[],
  collectionId: string,
  newParentId: string | undefined
): boolean {
  if (!newParentId) return false;
  if (newParentId === collectionId) return true;
  const byId = new Map(collections.map((c) => [c.id, c]));
  let cur: string | undefined = newParentId;
  const visited = new Set<string>([collectionId]);
  while (cur) {
    if (visited.has(cur)) return true;
    visited.add(cur);
    cur = byId.get(cur)?.parentCollectionId;
  }
  return false;
}

export interface VertexGroupCollectionTreeRow {
  collection: VertexGroupCollection;
  depth: number;
  hasChildren: boolean;
}

/** Builds an indented depth-first order for vertex group collection folders. */
export function buildVertexGroupCollectionTreeRows(
  collections: VertexGroupCollection[]
): VertexGroupCollectionTreeRow[] {
  const ids = new Set(collections.map((c) => c.id));
  const childrenByParent = new Map<string, VertexGroupCollection[]>();
  const roots: VertexGroupCollection[] = [];

  for (const col of collections) {
    if (
      col.parentCollectionId &&
      col.parentCollectionId !== col.id &&
      ids.has(col.parentCollectionId)
    ) {
      const list = childrenByParent.get(col.parentCollectionId);
      if (list) list.push(col);
      else childrenByParent.set(col.parentCollectionId, [col]);
    } else {
      roots.push(col);
    }
  }

  const rows: VertexGroupCollectionTreeRow[] = [];
  const visited = new Set<string>();
  const visit = (col: VertexGroupCollection, depth: number) => {
    if (visited.has(col.id)) return;
    visited.add(col.id);
    const kids = childrenByParent.get(col.id) ?? [];
    rows.push({ collection: col, depth, hasChildren: kids.length > 0 });
    if (!col.collapsed) {
      for (const child of kids) visit(child, depth + 1);
    }
  };

  for (const root of roots) visit(root, 0);
  for (const col of collections) visit(col, 0);
  return rows;
}

function collectGroupMemberIds(
  mesh: MeshData,
  groups: VertexGroup[] | undefined,
  predicate: (group: VertexGroup) => boolean
): Set<number> {
  const list = groups ?? [];
  const result = new Set<number>();
  if (list.length === 0) return result;
  const namedGroups = list.filter((g) => !g.isDefault);
  const assignedToNamed = new Set(namedGroups.flatMap((g) => g.vertexIds));
  for (const group of list) {
    if (!predicate(group)) continue;
    if (group.isDefault) {
      for (const v of mesh.vertices) {
        if (!assignedToNamed.has(v.id)) result.add(v.id);
      }
    } else {
      for (const id of group.vertexIds) result.add(id);
    }
  }
  return result;
}

/**
 * Returns all vertex IDs hidden by any hidden vertex group inside the active
 * "For Editing Case" collection (including implicit Default).
 */
export function getHiddenVertexIds(
  mesh: MeshData,
  groups?: VertexGroup[],
  activeCollectionId?: string,
  collections?: VertexGroupCollection[]
): Set<number> {
  const scoped = filterGroupsForEditingCase(groups, activeCollectionId, collections);
  return collectGroupMemberIds(mesh, scoped, (g) => Boolean(g.hidden));
}

/**
 * Returns all vertex IDs locked by any locked vertex group inside the active
 * "For Editing Case" collection (including implicit Default).
 */
export function getLockedVertexIds(
  mesh: MeshData,
  groups?: VertexGroup[],
  activeCollectionId?: string,
  collections?: VertexGroupCollection[]
): Set<number> {
  const scoped = filterGroupsForEditingCase(groups, activeCollectionId, collections);
  return collectGroupMemberIds(mesh, scoped, (g) => Boolean(g.locked));
}

/**
 * Returns all vertex IDs belonging to any opt-out (exclusive) vertex group
 * outside the given collection (or outside `excludeGroupId`).
 * Vertices inside an Opt-Out group cannot be collected by groups in other collections.
 */
export function getExclusiveVertexIds(
  groups: VertexGroup[] | undefined,
  excludeGroupId?: string,
  excludeCollectionKey?: string,
  collections?: VertexGroupCollection[]
): Set<number> {
  const result = new Set<number>();
  if (!groups?.length) return result;
  for (const g of groups) {
    if (!g.exclusive || g.isDefault) continue;
    if (excludeGroupId && g.id === excludeGroupId) continue;
    if (
      excludeCollectionKey !== undefined &&
      getVertexGroupCollectionKey(g, collections) === excludeCollectionKey
    ) {
      continue;
    }
    for (const id of g.vertexIds) result.add(id);
  }
  return result;
}

/** Returns true if setting groupId.parentGroupId = newParentId would create a cycle. */
export function wouldCreateVertexGroupCycle(
  groups: VertexGroup[],
  groupId: string,
  newParentId: string | undefined
): boolean {
  if (!newParentId) return false;
  if (newParentId === groupId) return true;
  const byId = new Map(groups.map((g) => [g.id, g]));
  let cur: string | undefined = newParentId;
  const visited = new Set<string>([groupId]);
  while (cur) {
    if (visited.has(cur)) return true;
    visited.add(cur);
    cur = byId.get(cur)?.parentGroupId;
  }
  return false;
}

export interface VertexGroupTreeRow {
  group: VertexGroup;
  depth: number;
  hasChildren: boolean;
}

/** Builds an indented depth-first order for vertex groups using parentGroupId. */
export function buildVertexGroupTreeRows(
  groups: VertexGroup[],
  includeDefaults = true
): VertexGroupTreeRow[] {
  const named = groups.filter((g) => !g.isDefault);
  const defaults = includeDefaults ? groups.filter((g) => g.isDefault) : [];
  const ids = new Set(named.map((g) => g.id));
  const childrenByParent = new Map<string, VertexGroup[]>();
  const roots: VertexGroup[] = [];

  for (const g of named) {
    if (g.parentGroupId && g.parentGroupId !== g.id && ids.has(g.parentGroupId)) {
      const list = childrenByParent.get(g.parentGroupId);
      if (list) list.push(g);
      else childrenByParent.set(g.parentGroupId, [g]);
    } else {
      roots.push(g);
    }
  }

  const rows: VertexGroupTreeRow[] = [];
  const visited = new Set<string>();
  const visit = (g: VertexGroup, depth: number) => {
    if (visited.has(g.id)) return;
    visited.add(g.id);
    const kids = childrenByParent.get(g.id) ?? [];
    rows.push({ group: g, depth, hasChildren: kids.length > 0 });
    for (const child of kids) visit(child, depth + 1);
  };

  for (const root of roots) visit(root, 0);
  for (const g of named) visit(g, 0);
  for (const d of defaults) rows.push({ group: d, depth: 0, hasChildren: false });
  return rows;
}

export interface MoveVerticesResult {
  groups: VertexGroup[];
  movedCount: number;
  skippedLockedCount: number;
  skippedExclusiveCount: number;
}

/**
 * Moves `vertexIds` into `targetGroupId` **exclusively within the target group's collection**.
 * - Within the SAME collection: a vertex belongs to at most 1 group (prevents lock/edit conflicts).
 * - Across DIFFERENT collections: other collections are untouched unless `target.exclusive` (Opt-Out) is true.
 * - Vertices locked in the target group's collection or marked Opt-Out in another collection are skipped.
 */
export function moveVerticesToGroupWithinCollection(
  groups: VertexGroup[],
  targetGroupId: string,
  vertexIds: number[],
  collections?: VertexGroupCollection[]
): MoveVerticesResult {
  const uniqueIds = Array.from(new Set(vertexIds));
  const target = groups.find((g) => g.id === targetGroupId);
  if (!target || uniqueIds.length === 0) {
    return { groups, movedCount: 0, skippedLockedCount: 0, skippedExclusiveCount: 0 };
  }
  if (target.locked) {
    return {
      groups,
      movedCount: 0,
      skippedLockedCount: uniqueIds.length,
      skippedExclusiveCount: 0,
    };
  }

  const targetColKey = target.isDefault
    ? undefined
    : getVertexGroupCollectionKey(target, collections);

  // Only locks inside the SAME collection apply (or all if moving into implicit Default).
  const lockedIds = new Set(
    groups
      .filter((g) => {
        if (!g.locked || g.isDefault) return false;
        if (targetColKey === undefined) return true;
        return getVertexGroupCollectionKey(g, collections) === targetColKey;
      })
      .flatMap((g) => g.vertexIds)
  );

  // Opt-Out groups in OTHER collections block their vertices from being collected here.
  const exclusiveBlockedIds = target.isDefault
    ? new Set<number>()
    : getExclusiveVertexIds(groups, target.id, targetColKey, collections);

  const movable: number[] = [];
  let skippedLockedCount = 0;
  let skippedExclusiveCount = 0;

  for (const id of uniqueIds) {
    if (lockedIds.has(id)) {
      skippedLockedCount++;
      continue;
    }
    if (exclusiveBlockedIds.has(id)) {
      skippedExclusiveCount++;
      continue;
    }
    movable.push(id);
  }

  if (movable.length === 0) {
    return { groups, movedCount: 0, skippedLockedCount, skippedExclusiveCount };
  }

  const movableSet = new Set(movable);
  const nextGroups = groups.map((g) => {
    if (g.locked) return g;
    if (g.id === targetGroupId) {
      if (g.isDefault) return g;
      return { ...g, vertexIds: Array.from(new Set([...g.vertexIds, ...movable])) };
    }
    if (g.isDefault) return g;
    const sameCollection =
      targetColKey === undefined ||
      getVertexGroupCollectionKey(g, collections) === targetColKey;
    if (sameCollection || target.exclusive) {
      const filtered = g.vertexIds.filter((id) => !movableSet.has(id));
      return filtered.length === g.vertexIds.length ? g : { ...g, vertexIds: filtered };
    }
    return g;
  });

  return {
    groups: nextGroups,
    movedCount: movable.length,
    skippedLockedCount,
    skippedExclusiveCount,
  };
}

/** Filters out faces referencing any hidden vertex inside the active Editing Case collection. */
export function filterVisibleFacesMesh(
  mesh: MeshData,
  groups?: VertexGroup[],
  activeCollectionId?: string,
  collections?: VertexGroupCollection[]
): MeshData {
  const hidden = getHiddenVertexIds(mesh, groups, activeCollectionId, collections);
  if (hidden.size === 0) return mesh;
  return {
    ...mesh,
    faces: mesh.faces.filter((face) => !face.vertIds.some((id) => hidden.has(id))),
  };
}

/** Restores positions of vertices locked inside the active Editing Case collection. */
export function protectLockedVertexPositions(
  nextMesh: MeshData,
  previousMesh: MeshData,
  groups?: VertexGroup[],
  activeCollectionId?: string,
  collections?: VertexGroupCollection[]
): MeshData {
  const lockedIds = getLockedVertexIds(previousMesh, groups, activeCollectionId, collections);
  if (lockedIds.size === 0) return nextMesh;
  const previousById = new Map(previousMesh.vertices.map((vertex) => [vertex.id, vertex]));
  return {
    ...nextMesh,
    vertices: nextMesh.vertices.map((vertex) => {
      if (!lockedIds.has(vertex.id)) return vertex;
      const previous = previousById.get(vertex.id);
      return previous ? { ...vertex, pos: [...previous.pos] as [number, number, number] } : vertex;
    }),
  };
}

/** Removes vertex IDs that no longer exist in `mesh` (e.g. after delete/dissolve). */
export function pruneDeletedVertexIdsFromGroups(
  mesh: MeshData,
  groups?: VertexGroup[]
): VertexGroup[] | undefined {
  if (!groups?.length) return groups;
  const alive = new Set(mesh.vertices.map((v) => v.id));
  let changed = false;
  const next = groups.map((g) => {
    if (g.isDefault) return g;
    const filtered = g.vertexIds.filter((id) => alive.has(id));
    if (filtered.length !== g.vertexIds.length) changed = true;
    return filtered.length === g.vertexIds.length ? g : { ...g, vertexIds: filtered };
  });
  return changed ? next : groups;
}

/**
 * Assigns newly created vertices (present in `nextMesh` but not `previousMesh`) to either
 * an explicit unlocked target group or automatically by topology connectivity inside the
 * active "For Editing Case" collection: direct edge neighbors carry weight 2, shared-face-only
 * neighbors carry weight 1, with iterative multi-hop propagation across connected new vertices.
 */
export function assignNewVerticesToGroups(
  previousMesh: MeshData | undefined,
  nextMesh: MeshData,
  existingGroups: VertexGroup[] | undefined,
  targetGroupId: string,
  activeCollectionId?: string,
  collections?: VertexGroupCollection[]
): VertexGroup[] | undefined {
  if (!previousMesh || !existingGroups?.length) return existingGroups;
  const previousIds = new Set(previousMesh.vertices.map((vertex) => vertex.id));
  const added = nextMesh.vertices.filter((vertex) => !previousIds.has(vertex.id));
  if (added.length === 0) return existingGroups;

  const groups = existingGroups.map((group) => ({ ...group, vertexIds: [...group.vertexIds] }));
  const explicitTarget =
    targetGroupId && targetGroupId !== '__auto__'
      ? groups.find((group) => group.id === targetGroupId && !group.locked)
      : undefined;

  if (explicitTarget) {
    const targetColKey = getVertexGroupCollectionKey(explicitTarget, collections);
    added.forEach((vertex) => {
      // Exclusive within the target group's collection (and across collections if Opt-Out).
      groups.forEach((group) => {
        if (group.locked || group.isDefault || group.id === explicitTarget.id) return;
        const sameCol = getVertexGroupCollectionKey(group, collections) === targetColKey;
        if (sameCol || explicitTarget.exclusive) {
          group.vertexIds = group.vertexIds.filter((id) => id !== vertex.id);
        }
      });
      if (!explicitTarget.vertexIds.includes(vertex.id)) explicitTarget.vertexIds.push(vertex.id);
    });
    return groups;
  }

  const scopeKey = normalizeVertexGroupCollectionId(activeCollectionId, collections);

  const edgeNeighbors = new Map<number, Set<number>>();
  const faceNeighbors = new Map<number, Set<number>>();
  const addLink = (map: Map<number, Set<number>>, a: number, b: number) => {
    if (a === b) return;
    let set = map.get(a);
    if (!set) {
      set = new Set<number>();
      map.set(a, set);
    }
    set.add(b);
  };

  nextMesh.faces.forEach((face) => {
    const verts = face.vertIds;
    const n = verts.length;
    for (let i = 0; i < n; i++) {
      const a = verts[i];
      const b = verts[(i + 1) % n];
      addLink(edgeNeighbors, a, b);
      addLink(edgeNeighbors, b, a);
      for (let j = i + 1; j < n; j++) {
        addLink(faceNeighbors, a, verts[j]);
        addLink(faceNeighbors, verts[j], a);
      }
    }
  });

  const memberToGroup = new Map<number, string>();
  const unlockedNamedGroups = groups.filter(
    (group) =>
      !group.isDefault &&
      !group.locked &&
      getVertexGroupCollectionKey(group, collections) === scopeKey
  );
  const unlockedNamedIds = new Set(unlockedNamedGroups.map((g) => g.id));
  unlockedNamedGroups.forEach((group) => {
    group.vertexIds.forEach((id) => {
      if (!memberToGroup.has(id)) memberToGroup.set(id, group.id);
    });
  });

  const pending = new Set<number>(added.map((v) => v.id));
  let progressed = true;
  while (progressed && pending.size > 0) {
    progressed = false;
    const batchAssign = new Map<number, string>();

    pending.forEach((newId) => {
      const votes = new Map<string, number>();
      const addVote = (nbId: number, weight: number) => {
        const gId = memberToGroup.get(nbId);
        if (!gId || !unlockedNamedIds.has(gId)) return;
        votes.set(gId, (votes.get(gId) ?? 0) + weight);
      };

      const eNbs = edgeNeighbors.get(newId);
      const fNbs = faceNeighbors.get(newId);
      if (eNbs) eNbs.forEach((nb) => addVote(nb, 2));
      if (fNbs) {
        fNbs.forEach((nb) => {
          if (!eNbs?.has(nb)) addVote(nb, 1);
        });
      }

      if (votes.size === 0) return;

      let bestGroupId: string | null = null;
      let bestVotes = -1;
      unlockedNamedGroups.forEach((group) => {
        const count = votes.get(group.id) ?? 0;
        if (count > bestVotes && count > 0) {
          bestVotes = count;
          bestGroupId = group.id;
        }
      });
      if (bestGroupId) batchAssign.set(newId, bestGroupId);
    });

    if (batchAssign.size > 0) {
      progressed = true;
      batchAssign.forEach((groupId, newId) => {
        pending.delete(newId);
        memberToGroup.set(newId, groupId);
        groups.forEach((group) => {
          if (
            !group.locked &&
            !group.isDefault &&
            getVertexGroupCollectionKey(group, collections) === scopeKey
          ) {
            group.vertexIds = group.vertexIds.filter((id) => id !== newId);
          }
        });
        const target = groups.find((group) => group.id === groupId);
        if (target && !target.vertexIds.includes(newId)) target.vertexIds.push(newId);
      });
    }
  }

  return groups;
}
