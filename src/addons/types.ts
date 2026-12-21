import { SceneObject } from '../engine/types';

export type EditorAddonId = string;

export type EditorAddonCategory = 'environment' | 'modeling' | 'material' | 'utility';

export interface EditorAddonManifest {
  id: EditorAddonId;
  name: string;
  version: string;
  author: string;
  category: EditorAddonCategory;
  description: string;
  accent: 'emerald' | 'amber' | 'sky' | 'violet';
}

export interface EditorAddonEntryState {
  enabled: boolean;
  settings?: Record<string, unknown>;
}

export type EditorAddonsState = Record<EditorAddonId, EditorAddonEntryState>;

export interface AddonGuidedStep {
  addonId: EditorAddonId;
  step: number;
  steps: number;
  title: string;
  instruction: string;
}

export interface AddonObjectPayload {
  /** If provided and matching an existing object id, updates that object in place. */
  targetObjectId?: string;
  name: string;
  mesh: SceneObject['mesh'];
  color?: string;
  roughness?: number;
  metalness?: number;
  smoothShading?: boolean;
  textureDataUrl?: string;
  materialNodes?: SceneObject['materialNodes'];
  materialLinks?: SceneObject['materialLinks'];
  geometryNodes?: SceneObject['geometryNodes'];
  geometryLinks?: SceneObject['geometryLinks'];
  geometryNodeBlockId?: SceneObject['geometryNodeBlockId'];
  geometryOutputRole?: SceneObject['geometryOutputRole'];
  geometryNodesMod?: SceneObject['geometryNodesMod'];
  /** Optional explicit parent object ID. */
  parentId?: string;
  /** Optional index in the same batchCreateOrUpdateObjects call to use as parent. */
  parentIndex?: number;
  /** Optional SceneCollection folder ID. */
  collectionId?: string;
  /** Optional owning add-on ID persisted on the created/updated SceneObject. */
  sourceAddonId?: string;
  selectAfter?: boolean;
  /** Optional metadata label for undo/redo toast messaging. */
  toastMessage?: string;
}

export interface EditorAddonContext {
  objects: SceneObject[];
  selectedObject: SceneObject | undefined;
  activeObject: SceneObject | undefined;
  createOrUpdateObject: (payload: AddonObjectPayload) => string;
  batchCreateOrUpdateObjects?: (payloads: AddonObjectPayload[]) => string[];
  openGeometryNodes?: (objectId?: string) => void;
  notify: (message: string) => void;
  getSettings: <T = Record<string, unknown>>() => T | undefined;
  setSettings: <T = Record<string, unknown>>(next: T) => void;
  setGuidedStep: (step: AddonGuidedStep | null) => void;
}
