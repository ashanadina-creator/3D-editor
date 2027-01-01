import type { SceneObject, SelectionMode } from '../engine/types';

export interface EditorScriptContext {
  objects: SceneObject[];
  pushHistory: (objects: SceneObject[]) => void;
  setActiveObjectId: (id: string) => void;
  setSelectedObjectIds: (ids: string[]) => void;
  setSelectionMode: (mode: SelectionMode) => void;
  setSelectedVerts: (ids: number[]) => void;
  setSelectedEdges: (ids: string[]) => void;
  setSelectedFaces: (ids: number[]) => void;
  setActiveDrawer: (drawer: null) => void;
  showToast: (message: string) => void;
}

export interface EditorScriptDefinition {
  /** Stable identifier used by the Script panel to invoke this script. */
  id: string;
  /** Human-readable name displayed in the Script panel. */
  name: string;
  /** Short explanation displayed below the script name. */
  description?: string;
  /** Compiled TypeScript implementation called when the user taps Run. */
  run: (context: EditorScriptContext) => void;
}
