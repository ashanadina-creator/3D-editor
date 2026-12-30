import { ArmatureData, BoneData, ObjectGroup, SceneCollection, SceneObject } from './types';

/** Returns all descendant object IDs under rootId (cycle-safe, excludes rootId). */
export function getDescendantObjectIds(
  objects: SceneObject[],
  rootId: string
): Set<string> {
  const childrenByParent = new Map<string, string[]>();
  for (const obj of objects) {
    if (!obj.parentId || obj.parentId === obj.id) continue;
    const list = childrenByParent.get(obj.parentId);
    if (list) list.push(obj.id);
    else childrenByParent.set(obj.parentId, [obj.id]);
  }
  const result = new Set<string>();
  const stack = [...(childrenByParent.get(rootId) ?? [])];
  while (stack.length > 0) {
    const id = stack.pop()!;
    if (id === rootId || result.has(id)) continue;
    result.add(id);
    const next = childrenByParent.get(id);
    if (next) {
      for (const childId of next) {
        if (!result.has(childId)) stack.push(childId);
      }
    }
  }
  return result;
}

/** Returns true if setting childId.parentId = newParentId would create a cycle. */
export function wouldCreateObjectCycle(
  objects: SceneObject[],
  childId: string,
  newParentId: string | undefined
): boolean {
  if (!newParentId) return false;
  if (newParentId === childId) return true;
  const descendants = getDescendantObjectIds(objects, childId);
  return descendants.has(newParentId);
}

/** Returns true if setting collectionId.parentCollectionId = newParentId would cycle. */
export function wouldCreateCollectionCycle(
  collections: SceneCollection[],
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

/** Returns the deduplicated list of collection IDs this object belongs to. */
export function getObjectCollectionIds(obj: SceneObject): string[] {
  if (obj.collectionIds && obj.collectionIds.length > 0) {
    return Array.from(new Set(obj.collectionIds.filter(Boolean)));
  }
  return obj.collectionId ? [obj.collectionId] : [];
}

/** Returns true if the object belongs to the given collection ID. */
export function isObjectInCollection(obj: SceneObject, collectionId: string): boolean {
  return getObjectCollectionIds(obj).includes(collectionId);
}

/** Returns a new SceneObject with collectionIds and primary collectionId kept in sync. */
export function setObjectCollections(
  obj: SceneObject,
  collectionIds: string[]
): SceneObject {
  const unique = Array.from(new Set(collectionIds.filter(Boolean)));
  return {
    ...obj,
    collectionId: unique[0],
    collectionIds: unique.length > 0 ? unique : undefined,
  };
}

/** Toggles membership of an object in a single collection folder without duplicating the object. */
export function toggleObjectCollection(
  obj: SceneObject,
  collectionId: string
): SceneObject {
  const current = getObjectCollectionIds(obj);
  const next = current.includes(collectionId)
    ? current.filter((id) => id !== collectionId)
    : [...current, collectionId];
  return setObjectCollections(obj, next);
}

/** Returns the deduplicated list of collection IDs an armature belongs to. */
export function getArmatureCollectionIds(arm: ArmatureData): string[] {
  if (arm.collectionIds && arm.collectionIds.length > 0) {
    return Array.from(new Set(arm.collectionIds.filter(Boolean)));
  }
  return arm.collectionId ? [arm.collectionId] : [];
}

/** Returns true if the armature belongs to the given collection ID. */
export function isArmatureInCollection(arm: ArmatureData, collectionId: string): boolean {
  return getArmatureCollectionIds(arm).includes(collectionId);
}

/** Returns a new ArmatureData with collectionIds and primary collectionId kept in sync. */
export function setArmatureCollections(
  arm: ArmatureData,
  collectionIds: string[]
): ArmatureData {
  const unique = Array.from(new Set(collectionIds.filter(Boolean)));
  return {
    ...arm,
    collectionId: unique[0],
    collectionIds: unique.length > 0 ? unique : undefined,
  };
}

/** Toggles membership of an armature in a single collection folder. */
export function toggleArmatureCollection(
  arm: ArmatureData,
  collectionId: string
): ArmatureData {
  const current = getArmatureCollectionIds(arm);
  const next = current.includes(collectionId)
    ? current.filter((id) => id !== collectionId)
    : [...current, collectionId];
  return setArmatureCollections(arm, next);
}

export interface BoneTreeRow {
  bone: BoneData;
  depth: number;
  hasChildren: boolean;
}

/**
 * Builds an indented depth-first hierarchy list for bones inside an armature.
 * Cycle-safe: any bone whose parent is missing or cyclic appears at depth 0.
 */
export function buildBoneTreeRows(bones: BoneData[]): BoneTreeRow[] {
  const ids = new Set(bones.map((b) => b.id));
  const childrenByParent = new Map<string, BoneData[]>();
  const roots: BoneData[] = [];

  for (const bone of bones) {
    if (bone.parentId && bone.parentId !== bone.id && ids.has(bone.parentId)) {
      const list = childrenByParent.get(bone.parentId);
      if (list) list.push(bone);
      else childrenByParent.set(bone.parentId, [bone]);
    } else {
      roots.push(bone);
    }
  }

  const rows: BoneTreeRow[] = [];
  const visited = new Set<string>();
  const visit = (bone: BoneData, depth: number) => {
    if (visited.has(bone.id)) return;
    visited.add(bone.id);
    const kids = childrenByParent.get(bone.id) ?? [];
    rows.push({ bone, depth, hasChildren: kids.length > 0 });
    for (const child of kids) {
      visit(child, depth + 1);
    }
  };

  for (const root of roots) visit(root, 0);
  for (const bone of bones) visit(bone, 0);
  return rows;
}

function isCollectionChainVisible(
  collectionId: string,
  collectionsById: Map<string, SceneCollection>
): boolean {
  let colId: string | undefined = collectionId;
  const seenCols = new Set<string>();
  while (colId && !seenCols.has(colId)) {
    seenCols.add(colId);
    const col = collectionsById.get(colId);
    if (!col) break;
    if (!col.visible) return false;
    colId = col.parentCollectionId;
  }
  return true;
}

/** Checks object visibility including parent object chain, owning ObjectGroup, and collection chain(s). */
export function isObjectEffectivelyVisible(
  obj: SceneObject,
  objectsById: Map<string, SceneObject>,
  collectionsById?: Map<string, SceneCollection>,
  objectGroupsById?: Map<string, ObjectGroup>
): boolean {
  if (!obj.visible) return false;
  if (obj.groupId && objectGroupsById) {
    const grp = objectGroupsById.get(obj.groupId);
    if (grp && !grp.visible) return false;
  }
  // Walk collection chain(s): if linked to multiple collections, visible when at least one valid collection is visible.
  if (collectionsById) {
    const colIds = getObjectCollectionIds(obj).filter((id) => collectionsById.has(id));
    if (colIds.length > 0 && !colIds.some((id) => isCollectionChainVisible(id, collectionsById))) {
      return false;
    }
  }
  // Walk parent object chain
  let parentId: string | undefined = obj.parentId;
  const seenObjs = new Set<string>([obj.id]);
  while (parentId && !seenObjs.has(parentId)) {
    seenObjs.add(parentId);
    const parent = objectsById.get(parentId);
    if (!parent) break;
    if (!parent.visible) return false;
    parentId = parent.parentId;
  }
  return true;
}

/**
 * Links legacy Tree Generator secondary (Daun) objects to their matching
 * primary (Batang) object sharing the same geometryNodeBlockId if unparented.
 */
export function autoHealTreeParentLinks(objects: SceneObject[]): SceneObject[] {
  const trunkByBlock = new Map<string, string>();
  for (const obj of objects) {
    if (obj.geometryNodeBlockId && obj.geometryOutputRole === 'primary') {
      trunkByBlock.set(obj.geometryNodeBlockId, obj.id);
    }
  }
  if (trunkByBlock.size === 0) return objects;
  let changed = false;
  const next = objects.map((obj) => {
    if (
      !obj.parentId &&
      obj.geometryNodeBlockId &&
      obj.geometryOutputRole === 'secondary'
    ) {
      const trunkId = trunkByBlock.get(obj.geometryNodeBlockId);
      if (trunkId && trunkId !== obj.id) {
        changed = true;
        return { ...obj, parentId: trunkId };
      }
    }
    return obj;
  });
  return changed ? next : objects;
}

export interface ObjectTreeRow {
  object: SceneObject;
  depth: number;
  hasChildren: boolean;
}

/**
 * Builds an indented depth-first order for a subset of objects.
 * Objects whose parent is missing or outside the visible subset appear at root depth 0.
 */
export function buildObjectTreeRows(objects: SceneObject[]): ObjectTreeRow[] {
  const ids = new Set(objects.map((o) => o.id));
  const childrenByParent = new Map<string, SceneObject[]>();
  const roots: SceneObject[] = [];

  for (const obj of objects) {
    if (obj.parentId && obj.parentId !== obj.id && ids.has(obj.parentId)) {
      const list = childrenByParent.get(obj.parentId);
      if (list) list.push(obj);
      else childrenByParent.set(obj.parentId, [obj]);
    } else {
      roots.push(obj);
    }
  }

  const rows: ObjectTreeRow[] = [];
  const visited = new Set<string>();
  const visit = (obj: SceneObject, depth: number) => {
    if (visited.has(obj.id)) return;
    visited.add(obj.id);
    const kids = childrenByParent.get(obj.id) ?? [];
    rows.push({ object: obj, depth, hasChildren: kids.length > 0 });
    for (const child of kids) {
      visit(child, depth + 1);
    }
  };

  for (const root of roots) visit(root, 0);
  // Safety net for any cycle
  for (const obj of objects) visit(obj, 0);
  return rows;
}

export interface CollectionTreeRow {
  collection: SceneCollection;
  depth: number;
  hasChildren: boolean;
}

export function buildCollectionTreeRows(
  collections: SceneCollection[]
): CollectionTreeRow[] {
  const ids = new Set(collections.map((c) => c.id));
  const childrenByParent = new Map<string, SceneCollection[]>();
  const roots: SceneCollection[] = [];

  for (const col of collections) {
    if (col.parentCollectionId && col.parentCollectionId !== col.id && ids.has(col.parentCollectionId)) {
      const list = childrenByParent.get(col.parentCollectionId);
      if (list) list.push(col);
      else childrenByParent.set(col.parentCollectionId, [col]);
    } else {
      roots.push(col);
    }
  }

  const rows: CollectionTreeRow[] = [];
  const visited = new Set<string>();
  const visit = (col: SceneCollection, depth: number) => {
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
