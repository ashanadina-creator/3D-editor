import { startExtrudeSession, updateExtrudeMesh } from '../engine/meshOps';
import type { EdgeKey, SelectionMode } from '../engine/types';
import type { ApiResult, EditorBridge } from './types';

export interface SelectInput {
  mode: SelectionMode;
  objectIds?: string[];
  activeObjectId?: string | null;
  vertexIds?: number[];
  edgeKeys?: EdgeKey[];
  faceIds?: number[];
  additive?: boolean;
}

export interface ExtrudeInput {
  objectId?: string;
  distance?: number;
  inset?: number;
}

/**
 * API facade for MCP/automation hosts. All operations delegate to the editor's
 * existing state bridge and engine functions; no second scene or engine exists.
 */
export function createModelingApi(bridge: EditorBridge) {
  return {
    select(input: SelectInput): ApiResult {
      const snapshot = bridge.getSnapshot();
      if (input.mode === 'object' || input.mode === 'group' || input.mode === 'bone') {
        const ids = input.objectIds ?? [];
        if (!ids.length) return { ok: false, error: 'objectIds must contain at least one object id.' };
        const known = new Set(snapshot.objects.map((object) => object.id));
        const missing = ids.filter((id) => !known.has(id));
        if (missing.length) return { ok: false, error: `Unknown object id(s): ${missing.join(', ')}` };
        const nextIds = input.additive
          ? Array.from(new Set([...snapshot.selectedObjectIds, ...ids]))
          : ids;
        const active = input.activeObjectId ?? ids[ids.length - 1] ?? snapshot.activeObjectId;
        if (active && !known.has(active)) return { ok: false, error: `Unknown activeObjectId: ${active}` };
        bridge.setObjectSelection(nextIds, active);
        return { ok: true, data: { mode: input.mode, objectIds: nextIds, activeObjectId: active } };
      }

      const activeObjectId = input.objectIds?.[0] ?? input.activeObjectId ?? snapshot.activeObjectId;
      if (!activeObjectId) return { ok: false, error: 'No active object. Select a mesh object first.' };
      const object = snapshot.objects.find((item) => item.id === activeObjectId);
      if (!object?.mesh) return { ok: false, error: `Object "${activeObjectId}" was not found or has no mesh.` };

      const additive = Boolean(input.additive);
      const merge = <T,>(current: T[], incoming: T[] | undefined) =>
        additive ? Array.from(new Set([...current, ...(incoming ?? [])])) : (incoming ?? []);

      if (input.mode === 'vertex') {
        const ids = input.vertexIds ?? [];
        const valid = new Set(object.mesh.vertices.map((vertex) => vertex.id));
        const invalid = ids.filter((id) => !valid.has(id));
        if (invalid.length) return { ok: false, error: `Unknown vertex id(s): ${invalid.join(', ')}` };
        bridge.setComponentSelection({ mode: 'vertex', vertexIds: merge(snapshot.selectedVertexIds, ids) });
        return { ok: true, data: { mode: 'vertex', vertexIds: merge(snapshot.selectedVertexIds, ids) } };
      }
      if (input.mode === 'edge') {
        const ids = input.edgeKeys ?? [];
        const valid = new Set<string>();
        for (const face of object.mesh.faces) {
          face.vertIds.forEach((id, index) => {
            const next = face.vertIds[(index + 1) % face.vertIds.length];
            valid.add(id < next ? `${id}:${next}` : `${next}:${id}`);
          });
        }
        const invalid = ids.filter((id) => !valid.has(id));
        if (invalid.length) return { ok: false, error: `Unknown edge key(s): ${invalid.join(', ')}` };
        const selected = merge(snapshot.selectedEdgeKeys, ids);
        bridge.setComponentSelection({ mode: 'edge', edgeKeys: selected });
        return { ok: true, data: { mode: 'edge', edgeKeys: selected } };
      }
      const ids = input.faceIds ?? [];
      const valid = new Set(object.mesh.faces.map((face) => face.id));
      const invalid = ids.filter((id) => !valid.has(id));
      if (invalid.length) return { ok: false, error: `Unknown face id(s): ${invalid.join(', ')}` };
      const selected = merge(snapshot.selectedFaceIds, ids);
      bridge.setComponentSelection({ mode: 'face', faceIds: selected });
      return { ok: true, data: { mode: 'face', faceIds: selected } };
    },

    extrude(input: ExtrudeInput = {}): ApiResult {
      const snapshot = bridge.getSnapshot();
      const objectId = input.objectId ?? snapshot.activeObjectId;
      if (!objectId) return { ok: false, error: 'No active object. Select a mesh object first.' };
      const object = snapshot.objects.find((item) => item.id === objectId);
      if (!object?.mesh) return { ok: false, error: `Object "${objectId}" was not found or has no mesh.` };
      const distance = input.distance ?? 0.45;
      const inset = input.inset ?? 0;
      if (!Number.isFinite(distance) || !Number.isFinite(inset)) {
        return { ok: false, error: 'distance and inset must be finite numbers.' };
      }
      if (snapshot.selectionMode !== 'face' && snapshot.selectionMode !== 'edge') {
        return { ok: false, error: 'Extrude currently supports face and edge selection modes.' };
      }
      const result = startExtrudeSession(
        objectId,
        object.mesh,
        snapshot.selectionMode,
        snapshot.selectedVertexIds,
        snapshot.selectedEdgeKeys,
        snapshot.selectedFaceIds,
        distance
      );
      if (!result) return { ok: false, error: 'Nothing valid is selected to extrude.' };
      const mesh = updateExtrudeMesh(result.mesh, result.session, distance, inset);
      bridge.replaceObjectMesh(objectId, mesh);
      bridge.setComponentSelection({
        mode: snapshot.selectionMode,
        vertexIds: result.nextSelectedVerts,
        edgeKeys: result.nextSelectedEdges,
        faceIds: result.nextSelectedFaces,
      });
      return {
        ok: true,
        data: {
          objectId,
          mode: snapshot.selectionMode,
          distance,
          inset,
          createdVertices: result.session.extrudedVertIds.length,
          selectedFaces: result.nextSelectedFaces,
          selectedEdges: result.nextSelectedEdges,
        },
      };
    },
  };
}

export type ModelingApi = ReturnType<typeof createModelingApi>;
