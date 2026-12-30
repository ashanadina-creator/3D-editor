import { FaceGroup, MeshData } from './types';

export const FACE_GROUP_DEFAULT_COLOR = '#a855f7'; // violet
export const FACE_GROUP_PALETTE = [
  '#a855f7', // violet
  '#10b981', // emerald
  '#06b6d4', // cyan
  '#f59e0b', // amber
  '#f43f5e', // rose
  '#3b82f6', // blue
  '#f97316', // orange
];

/** Deep-clones face groups so undo/redo snapshots never share mutable arrays. */
export function cloneFaceGroups(groups?: FaceGroup[]): FaceGroup[] | undefined {
  if (!groups) return undefined;
  return groups.map((g) => ({ ...g, faceIds: [...g.faceIds] }));
}

/** Resolves the viewport highlight hex color for a face group. */
export function getFaceGroupColor(group: FaceGroup): string {
  return group.color || FACE_GROUP_DEFAULT_COLOR;
}

/** Removes face IDs that no longer exist in `mesh` (e.g. after delete/dissolve). */
export function pruneDeletedFacesFromGroups(
  mesh: MeshData,
  groups?: FaceGroup[]
): FaceGroup[] | undefined {
  if (!groups?.length) return groups;
  const alive = new Set<number>(mesh.faces.map((f) => f.id));
  let changed = false;
  const next = groups.map((g) => {
    const filtered = g.faceIds.filter((id) => alive.has(id));
    if (filtered.length !== g.faceIds.length) changed = true;
    return filtered.length === g.faceIds.length ? g : { ...g, faceIds: filtered };
  });
  return changed ? next : groups;
}

/**
 * Groups highlighted face IDs by color hex string for batched translucent mesh overlays.
 * Later highlighted groups override earlier colors if a face belongs to multiple groups.
 */
export function collectHighlightedFacesByColor(
  groups?: FaceGroup[]
): Map<string, Set<number>> {
  const faceColor = new Map<number, string>();
  if (groups?.length) {
    for (const g of groups) {
      if (!g.highlight || g.faceIds.length === 0) continue;
      const hex = getFaceGroupColor(g);
      for (const fid of g.faceIds) {
        faceColor.set(fid, hex);
      }
    }
  }
  const byColor = new Map<string, Set<number>>();
  for (const [fid, hex] of faceColor.entries()) {
    let bucket = byColor.get(hex);
    if (!bucket) {
      bucket = new Set<number>();
      byColor.set(hex, bucket);
    }
    bucket.add(fid);
  }
  return byColor;
}
