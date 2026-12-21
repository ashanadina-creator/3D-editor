import { SceneCollection, SceneObject } from './types';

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

/** Checks object visibility including parent object chain and owning collection chain. */
export function isObjectEffectivelyVisible(
  obj: SceneObject,
  objectsById: Map<string, SceneObject>,
  collectionsById?: Map<string, SceneCollection>
): boolean {
  if (!obj.visible) return false;
  // Walk collection chain
  if (collectionsById && obj.collectionId) {
    let colId: string | undefined = obj.collectionId;
    const seenCols = new Set<string>();
    while (colId && !seenCols.has(colId)) {
      seenCols.add(colId);
      const col = collectionsById.get(colId);
      if (!col) break;
      if (!col.visible) return false;
      colId = col.parentCollectionId;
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
