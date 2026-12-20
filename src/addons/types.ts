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
  selectAfter?: boolean;
  /** Optional metadata label for undo/redo toast messaging. */
  toastMessage?: string;
}

export interface EditorAddonContext {
  objects: SceneObject[];
  selectedObject: SceneObject | undefined;
  activeObject: SceneObject | undefined;
  createOrUpdateObject: (payload: AddonObjectPayload) => string;
  notify: (message: string) => void;
  getSettings: <T = Record<string, unknown>>() => T | undefined;
  setSettings: <T = Record<string, unknown>>(next: T) => void;
  setGuidedStep: (step: AddonGuidedStep | null) => void;
}
