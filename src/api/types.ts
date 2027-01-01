import type { EdgeKey, MeshData, SceneObject, SelectionMode } from '../engine/types';

/**
 * Narrow adapter over the editor's existing state. The host owns the scene and
 * supplies these callbacks; the API never creates a renderer or modeling engine.
 */
export interface EditorSnapshot {
  objects: SceneObject[];
  activeObjectId: string | null;
  selectedObjectIds: string[];
  selectionMode: SelectionMode;
  selectedVertexIds: number[];
  selectedEdgeKeys: EdgeKey[];
  selectedFaceIds: number[];
}

export interface EditorBridge {
  getSnapshot(): EditorSnapshot;
  setObjectSelection(objectIds: string[], activeObjectId: string | null): void;
  setComponentSelection(input: {
    mode: Extract<SelectionMode, 'vertex' | 'edge' | 'face'>;
    vertexIds?: number[];
    edgeKeys?: EdgeKey[];
    faceIds?: number[];
  }): void;
  /** Must update the existing scene object through the host's normal state/history pipeline. */
  replaceObjectMesh(objectId: string, mesh: MeshData): void;
}

export interface ApiResult<T = unknown> {
  ok: boolean;
  data?: T;
  error?: string;
}
