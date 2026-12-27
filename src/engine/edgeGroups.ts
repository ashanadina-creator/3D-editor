import { getEdgeMap } from './meshOps';
import { EdgeGroup, EdgeKey, MeshData } from './types';

export const EDGE_GROUP_DEFAULT_COLOR = '#22d3ee'; // cyan
export const EDGE_GROUP_SEAM_COLOR = '#f43f5e'; // rose-red (Blender-like UV seam)
export const EDGE_GROUP_CREASE_COLOR = '#d946ef'; // magenta (Blender-like crease)
export const EDGE_GROUP_SEAM_CREASE_COLOR = '#fbbf24'; // amber (both seam & crease)

/** Deep-clones edge groups so undo/redo snapshots never share mutable arrays. */
export function cloneEdgeGroups(groups?: EdgeGroup[]): EdgeGroup[] | undefined {
  if (!groups) return undefined;
  return groups.map((g) => ({ ...g, edgeKeys: [...g.edgeKeys] }));
}

/** Resolves the viewport highlight hex color for an edge group based on its role flags. */
export function getEdgeGroupColor(group: EdgeGroup): string {
  if (group.color) return group.color;
  if (group.markSeam && group.markCrease) return EDGE_GROUP_SEAM_CREASE_COLOR;
  if (group.markSeam) return EDGE_GROUP_SEAM_COLOR;
  if (group.markCrease) return EDGE_GROUP_CREASE_COLOR;
  return EDGE_GROUP_DEFAULT_COLOR;
}

/** Returns the union of all edge keys marked as UV seams across an object's edge groups. */
export function getSeamEdgeKeys(groups?: EdgeGroup[]): Set<EdgeKey> {
  const result = new Set<EdgeKey>();
  if (!groups?.length) return result;
  for (const g of groups) {
    if (!g.markSeam) continue;
    for (const key of g.edgeKeys) result.add(key);
  }
  return result;
}

/** Returns per-edge max crease weight (0..1) across all edge groups marked as crease. */
export function getCreaseEdgeWeights(groups?: EdgeGroup[]): Map<EdgeKey, number> {
  const result = new Map<EdgeKey, number>();
  if (!groups?.length) return result;
  for (const g of groups) {
    if (!g.markCrease) continue;
    const w = Math.max(0, Math.min(1, g.creaseWeight ?? 1));
    if (w <= 0) continue;
    for (const key of g.edgeKeys) {
      const prev = result.get(key) ?? 0;
      if (w > prev) result.set(key, w);
    }
  }
  return result;
}

/** Removes edge keys that no longer exist in `mesh` (e.g. after delete/dissolve). */
export function pruneDeletedEdgesFromGroups(
  mesh: MeshData,
  groups?: EdgeGroup[]
): EdgeGroup[] | undefined {
  if (!groups?.length) return groups;
  const alive = getEdgeMap(mesh);
  let changed = false;
  const next = groups.map((g) => {
    const filtered = g.edgeKeys.filter((k) => alive.has(k));
    if (filtered.length !== g.edgeKeys.length) changed = true;
    return filtered.length === g.edgeKeys.length ? g : { ...g, edgeKeys: filtered };
  });
  return changed ? next : groups;
}

/**
 * Returns highlighted edge keys grouped by color hex string for batched LineSegments2 rendering.
 * Priority when an edge appears in multiple highlighted groups:
 * Seam+Crease > Seam > Crease > Custom/Default highlight.
 */
export function collectHighlightedEdgesByColor(
  groups?: EdgeGroup[]
): Map<string, Set<EdgeKey>> {
  const byColor = new Map<string, Set<EdgeKey>>();
  if (!groups?.length) return byColor;

  const edgeMeta = new Map<EdgeKey, { seam: boolean; crease: boolean; custom?: string }>();
  for (const g of groups) {
    if (!g.highlight || g.edgeKeys.length === 0) continue;
    for (const key of g.edgeKeys) {
      let meta = edgeMeta.get(key);
      if (!meta) {
        meta = { seam: false, crease: false };
        edgeMeta.set(key, meta);
      }
      if (g.markSeam) meta.seam = true;
      if (g.markCrease) meta.crease = true;
      if (g.color && !meta.custom) meta.custom = g.color;
    }
  }

  for (const [key, meta] of edgeMeta.entries()) {
    const hex =
      meta.seam && meta.crease
        ? EDGE_GROUP_SEAM_CREASE_COLOR
        : meta.seam
        ? EDGE_GROUP_SEAM_COLOR
        : meta.crease
        ? EDGE_GROUP_CREASE_COLOR
        : meta.custom ?? EDGE_GROUP_DEFAULT_COLOR;
    let bucket = byColor.get(hex);
    if (!bucket) {
      bucket = new Set<EdgeKey>();
      byColor.set(hex, bucket);
    }
    bucket.add(key);
  }
  return byColor;
}
