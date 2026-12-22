import type { MeshData, ShapeKey, Vec3, VertexGroup } from './types';

const clamp = (value: number, min: number, max: number): number =>
  Math.min(max, Math.max(min, Number.isFinite(value) ? value : 0));

const cloneVec3 = (value: Vec3): Vec3 => [value[0], value[1], value[2]];

const cloneOffsets = (offsets: Record<number, Vec3>): Record<number, Vec3> =>
  Object.fromEntries(
    Object.entries(offsets).map(([vertexId, offset]) => [vertexId, cloneVec3(offset)])
  );

/** Creates a relative key whose initial shape is identical to the Basis. */
export function createShapeKey(
  mesh: MeshData,
  name = 'Key',
  id = `shape-key-${Date.now().toString(36)}`
): MeshData {
  const baseName = name.trim() || 'Key';
  let uniqueName = baseName;
  let suffix = 1;
  while ((mesh.shapeKeys ?? []).some((key) => key.name === uniqueName)) {
    uniqueName = `${baseName}.${String(suffix++).padStart(3, '0')}`;
  }

  const key: ShapeKey = {
    id,
    name: uniqueName,
    vertexOffsets: {},
    value: 0,
    sliderMin: 0,
    sliderMax: 1,
    mute: false,
    vertexGroupId: null,
  };

  return {
    ...mesh,
    shapeKeys: [...(mesh.shapeKeys ?? []), key],
    activeShapeKeyId: key.id,
  };
}

/** Duplicates a key, including its offsets and slider/mask settings. */
export function duplicateShapeKey(
  mesh: MeshData,
  shapeKeyId: string,
  id = `shape-key-${Date.now().toString(36)}`
): MeshData {
  const source = (mesh.shapeKeys ?? []).find((key) => key.id === shapeKeyId);
  if (!source) return mesh;

  const copy: ShapeKey = {
    ...source,
    id,
    name: `${source.name}_copy`,
    vertexOffsets: cloneOffsets(source.vertexOffsets),
  };
  return {
    ...mesh,
    shapeKeys: [...(mesh.shapeKeys ?? []), copy],
    activeShapeKeyId: copy.id,
  };
}

export function renameShapeKey(mesh: MeshData, shapeKeyId: string, name: string): MeshData {
  const nextName = name.trim();
  if (!nextName) return mesh;
  return {
    ...mesh,
    shapeKeys: (mesh.shapeKeys ?? []).map((key) =>
      key.id === shapeKeyId ? { ...key, name: nextName } : key
    ),
  };
}

export function removeShapeKey(mesh: MeshData, shapeKeyId: string): MeshData {
  const shapeKeys = (mesh.shapeKeys ?? []).filter((key) => key.id !== shapeKeyId);
  if (shapeKeys.length === (mesh.shapeKeys ?? []).length) return mesh;
  return {
    ...mesh,
    shapeKeys,
    activeShapeKeyId:
      mesh.activeShapeKeyId === shapeKeyId ? shapeKeys[0]?.id ?? null : mesh.activeShapeKeyId,
  };
}

export function setActiveShapeKey(mesh: MeshData, shapeKeyId: string | null): MeshData {
  if (shapeKeyId !== null && !(mesh.shapeKeys ?? []).some((key) => key.id === shapeKeyId)) {
    return mesh;
  }
  return { ...mesh, activeShapeKeyId: shapeKeyId };
}

export function updateShapeKey(
  mesh: MeshData,
  shapeKeyId: string,
  patch: Partial<Pick<ShapeKey, 'value' | 'sliderMin' | 'sliderMax' | 'mute' | 'vertexGroupId'>>
): MeshData {
  return {
    ...mesh,
    shapeKeys: (mesh.shapeKeys ?? []).map((key) => {
      if (key.id !== shapeKeyId) return key;
      const sliderMin = patch.sliderMin ?? key.sliderMin;
      const sliderMax = patch.sliderMax ?? key.sliderMax;
      return {
        ...key,
        ...patch,
        sliderMin,
        sliderMax,
        value: clamp(patch.value ?? key.value, sliderMin, sliderMax),
      };
    }),
  };
}

/**
 * Records a vertex's edited position as an offset from Basis.
 * The supplied position is the desired key-space position, not an absolute
 * replacement for the underlying Basis vertex.
 */
export function setShapeKeyVertexPosition(
  mesh: MeshData,
  shapeKeyId: string,
  vertexId: number,
  position: Vec3
): MeshData {
  const basisVertex = mesh.vertices.find((vertex) => vertex.id === vertexId);
  if (!basisVertex) return mesh;

  return {
    ...mesh,
    shapeKeys: (mesh.shapeKeys ?? []).map((key) => {
      if (key.id !== shapeKeyId) return key;
      return {
        ...key,
        vertexOffsets: {
          ...key.vertexOffsets,
          [vertexId]: [
            position[0] - basisVertex.pos[0],
            position[1] - basisVertex.pos[1],
            position[2] - basisVertex.pos[2],
          ],
        },
      };
    }),
  };
}

/** Evaluates all unmuted relative keys on top of the Basis mesh. */
export function evaluateShapeKeys(
  mesh: MeshData,
  vertexGroups: VertexGroup[] = []
): MeshData {
  const keys = (mesh.shapeKeys ?? []).filter((key) => !key.mute && key.value !== 0);
  if (keys.length === 0) return mesh;

  const groupById = new Map(vertexGroups.map((group) => [group.id, new Set(group.vertexIds)]));
  const vertices = mesh.vertices.map((vertex) => {
    let x = vertex.pos[0];
    let y = vertex.pos[1];
    let z = vertex.pos[2];

    for (const key of keys) {
      const offset = key.vertexOffsets[vertex.id];
      if (!offset) continue;

      const group = key.vertexGroupId ? groupById.get(key.vertexGroupId) : undefined;
      if (key.vertexGroupId && !group) continue;
      const weight = group ? (group.has(vertex.id) ? 1 : 0) : 1;
      const influence = key.value * weight;
      x += offset[0] * influence;
      y += offset[1] * influence;
      z += offset[2] * influence;
    }

    return { ...vertex, pos: [x, y, z] as Vec3 };
  });

  return { ...mesh, vertices };
}
