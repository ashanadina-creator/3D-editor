# Zelia3D Public TypeScript API Reference

> **Audience:** application integrators and AI coding agents that need to write TypeScript against Zelia3D's programmatic API.
>
> **Scope:** this reference documents the public exports in `src/api/index.ts`. It is a programmatic API reference, independent of MCP transport. It does not claim that every internal engine function is a supported public API.

## 1. API availability and execution model

The current public API is a TypeScript facade over an existing Zelia3D editor instance. It does not create or own a scene.

To call it, an execution environment must:
1. Load the Zelia3D application code (or a build that exposes this module).
2. Provide an `EditorBridge` connected to the live editor state.
3. Construct an API instance with `createModelingApi(bridge)`.
4. Call the returned methods.

Providing this document to an AI is enough for the AI to understand the documented signatures and author compatible TypeScript. It does **not** by itself load the implementation, expose the API to a browser, or execute generated code. A script runner, application integration, plugin, or other runtime channel is still required.

This API is transport-neutral. It can be called directly by application code; an MCP server is only one possible adapter and is not required.

## 2. Import

```ts
import { createModelingApi } from './api';
import type {
  ApiResult,
  EditorBridge,
  EditorSnapshot,
  SelectInput,
  ExtrudeInput,
  ModelingApi,
} from './api';
```

The API module currently exports:
- `ApiResult<T>`
- `EditorSnapshot`
- `EditorBridge`
- `SelectInput`
- `ExtrudeInput`
- `createModelingApi(bridge)`
- `ModelingApi`
- `MODELING_MCP_TOOLS` and `callModelingTool` (optional MCP adapter helpers; not needed for direct API use)

## 3. Common result type

### `ApiResult<T = unknown>`

All modeling operations return a result object.

| Property | Type | Meaning |
|---|---|---|
| `ok` | `boolean` | `true` only when the operation completed successfully. |
| `data` | `T` (optional) | Operation-specific result data. |
| `error` | `string` (optional) | Human-readable failure reason. |

Always check `ok` before using `data`.

```ts
const result = api.select({ mode: 'object', objectIds: ['cube-id'] });

if (!result.ok) {
  throw new Error(result.error ?? 'Zelia3D operation failed');
}
```

## 4. Editor integration contract

### `EditorSnapshot`

A read-only-by-convention snapshot of the current editor selection and scene objects. The bridge returns the current values; callers should not mutate the returned objects.

| Property | Type | Description |
|---|---|---|
| `objects` | `SceneObject[]` | Current scene objects. |
| `activeObjectId` | `string \| null` | Active object ID. |
| `selectedObjectIds` | `string[]` | Selected object IDs. |
| `selectionMode` | `SelectionMode` | Current mode: object, group, vertex, edge, face, or bone. |
| `selectedVertexIds` | `number[]` | Selected vertex IDs for the active component selection. |
| `selectedEdgeKeys` | `EdgeKey[]` | Selected canonical edge keys. |
| `selectedFaceIds` | `number[]` | Selected face IDs. |

`SceneObject`, `SelectionMode`, `MeshData`, and `EdgeKey` are defined by the engine types in `src/engine/types.ts`. An `EdgeKey` is a canonical string in the form `"minVertexId:maxVertexId"`, for example `"2:7"`.

### `EditorBridge`

The host must implement this interface and connect each method to the same state used by the visible editor.

| Method | Signature | Required behavior |
|---|---|---|
| `getSnapshot` | `() => EditorSnapshot` | Return the current scene and selection state. |
| `setObjectSelection` | `(objectIds: string[], activeObjectId: string \| null) => void` | Apply object selection and active object. |
| `setComponentSelection` | `(input: ComponentSelectionInput) => void` | Apply vertex, edge, or face selection. |
| `replaceObjectMesh` | `(objectId: string, mesh: MeshData) => void` | Replace an object's mesh through the editor's normal state/history pipeline. |

The component selection input has this shape:

```ts
{
  objectId: string;
  mode: 'vertex' | 'edge' | 'face';
  vertexIds?: number[];
  edgeKeys?: EdgeKey[];
  faceIds?: number[];
}
```

**Integration requirement:** `replaceObjectMesh` must update the live scene state, not a detached copy. It should preserve the editor's normal undo/redo and viewport update behavior. Selection setters must likewise update the visible editor.

## 5. API factory

### `createModelingApi(bridge: EditorBridge): ModelingApi`

Creates an API object bound to the supplied editor bridge.

- `bridge` — host adapter for the live editor state.
- Returns — an object exposing `select` and `extrude`.
- Side effects — none during construction; side effects occur when methods are called.

The returned API instance is bound to the bridge passed at construction time. Create a new instance if the host needs to bind it to a different editor instance.

## 6. Selection

### `api.select(input: SelectInput): ApiResult`

Selects scene objects or mesh components.

#### `SelectInput`

| Property | Type | Default | Description |
|---|---|---|---|
| `mode` | `SelectionMode` | required | One of `object`, `group`, `bone`, `vertex`, `edge`, `face`. |
| `objectIds` | `string[]` | — | Object IDs. For component selection, the first ID is used as the target object. |
| `activeObjectId` | `string \| null` | current active object (fallback) | Explicit active object. |
| `vertexIds` | `number[]` | `[]` | Vertex IDs when mode is `vertex`. |
| `edgeKeys` | `EdgeKey[]` | `[]` | Canonical edge keys when mode is `edge`. |
| `faceIds` | `number[]` | `[]` | Face IDs when mode is `face`. |
| `additive` | `boolean` | `false` | Merge incoming IDs with the current selection. |

#### Object selection behavior

For `object`, `group`, and `bone` modes:
- `objectIds` must contain at least one ID.
- Every ID must exist in the current snapshot.
- `activeObjectId`, if provided, must also exist.
- Calls `bridge.setObjectSelection(...)`.

**Current limitation:** `group` and `bone` are accepted as mode values but currently use the same object-selection bridge method. They do not perform dedicated group selection or armature bone selection.

#### Component selection behavior

For `vertex`, `edge`, and `face` modes:
- Target object resolution order: `objectIds[0]`, then `activeObjectId`, then snapshot's `activeObjectId`.
- Target must exist and must not be an empty object.
- IDs are validated against the target object's mesh.
- If `additive` is true, incoming IDs are merged with the current selection and duplicates are removed.
- Calls `bridge.setComponentSelection(...)`.

For edge mode, keys must be canonical. The endpoints are ordered numerically ascending: `"2:7"` is valid; `"7:2"` is not.

#### Examples

Select an object:

```ts
const result = api.select({
  mode: 'object',
  objectIds: ['cube-id'],
  activeObjectId: 'cube-id',
});
```

Select a face on the active object:

```ts
const result = api.select({
  mode: 'face',
  faceIds: [3],
});
```

Add another face to the current face selection:

```ts
const result = api.select({
  mode: 'face',
  faceIds: [4],
  additive: true,
});
```

Select an edge:

```ts
const result = api.select({
  mode: 'edge',
  edgeKeys: ['2:7'],
});
```

#### Possible errors

- `objectIds must contain at least one object id.`
- `Unknown object id(s): ...`
- `Unknown activeObjectId: ...`
- `No active object. Select a mesh object first.`
- `Object "<id>" was not found or has no editable mesh.`
- `Unknown vertex id(s): ...`
- `Unknown edge key(s): ...`
- `Unknown face id(s): ...`

## 7. Extrusion

### `api.extrude(input?: ExtrudeInput): ApiResult`

Extrudes the currently selected mesh faces or edges on a target object.

#### `ExtrudeInput`

| Property | Type | Default | Description |
|---|---|---|---|
| `objectId` | `string` | current active object | Target mesh object. |
| `distance` | `number` | `0.45` | Extrusion distance. Must be finite. |
| `inset` | `number` | `0` | Inset amount passed to the mesh operation. Must be finite. |

The MCP tool descriptor additionally advertises an inset range of -0.5 through 0.85. The direct facade currently validates finiteness but does not enforce that range. Callers should stay within the advertised range.

#### Preconditions

- Target object exists and is not an empty object.
- Current selection mode is `face` or `edge`.
- A valid extrusion selection exists on the target object.

#### Behavior and side effects

1. Reads the current snapshot.
2. Resolves the target object from `input.objectId` or the active object.
3. Starts an extrusion session using the existing engine mesh operation.
4. Computes the resulting mesh with the requested distance and inset.
5. Calls `bridge.replaceObjectMesh` to update the target mesh.
6. Applies the resulting component selection with `bridge.setComponentSelection`.

This mutates the editor scene through the host bridge. It is not a pure calculation.

#### Example: select then extrude

```ts
const selection = api.select({
  mode: 'face',
  objectIds: ['cube-id'],
  faceIds: [3],
});

if (!selection.ok) {
  throw new Error(selection.error ?? 'Face selection failed');
}

const extrusion = api.extrude({
  objectId: 'cube-id',
  distance: 0.9,
  inset: 0,
});

if (!extrusion.ok) {
  throw new Error(extrusion.error ?? 'Extrusion failed');
}
```

#### Success data

On success, `data` contains:
- `objectId` — target object ID.
- `mode` — `face` or `edge`.
- `distance` and `inset` — applied values.
- `createdVertices` — number of newly extruded vertices.
- `selectedFaces` — resulting selected face IDs.
- `selectedEdges` — resulting selected edge keys.

#### Possible errors

- `No active object. Select a mesh object first.`
- `Object "<id>" was not found or has no editable mesh.`
- `distance and inset must be finite numbers.`
- `Extrude currently supports face and edge selection modes.`
- `Nothing valid is selected to extrude.`

## 8. End-to-end integration example

The following is host-side integration pseudocode. The bridge callbacks must be connected to the actual editor state setters; the example does not create a working bridge by itself.

```ts
const bridge: EditorBridge = {
  getSnapshot: () => readCurrentEditorSnapshot(),
  setObjectSelection: (ids, activeId) => updateEditorObjectSelection(ids, activeId),
  setComponentSelection: (selection) => updateEditorComponentSelection(selection),
  replaceObjectMesh: (objectId, mesh) => updateEditorMeshWithHistory(objectId, mesh),
};

const api = createModelingApi(bridge);

// The active object must already exist, and face ID 3 must be valid.
const selected = api.select({ mode: 'face', faceIds: [3] });
if (!selected.ok) throw new Error(selected.error);

const extruded = api.extrude({ distance: 0.75 });
if (!extruded.ok) throw new Error(extruded.error);
```

The `readCurrentEditorSnapshot` and `updateEditor...` names above are illustrative host functions, not Zelia3D exports.

## 9. Current API surface and unsupported operations

The current public facade supports:
- Reading a snapshot through the host-provided bridge.
- Selecting objects.
- Selecting vertices, edges, and faces.
- Extruding selected faces or edges.

It does not currently expose public facade methods for:
- Creating or deleting objects.
- Primitive creation (cube, sphere, cylinder, etc.).
- Moving, rotating, or scaling objects or components.
- Inset as a standalone operation.
- Bevel, loop cut, bridge, dissolve, or subdivision as facade methods.
- Materials, UV editing, modifiers, rigging, animation, or file import/export.
- Arbitrary JavaScript/Python execution.

Some lower-level functions exist elsewhere in the source tree, but they are not automatically part of this supported facade. Do not assume an internal engine export is stable or callable from an external runtime unless it is explicitly exposed and integrated.

## 10. Guidance for AI agents

When using this reference to author modeling code:
1. Use only documented methods and types unless the user explicitly supplies another API reference.
2. Never invent object, vertex, edge, or face IDs. Read them from the current editor snapshot or ask the host for them.
3. Check every `ApiResult.ok` before continuing.
4. Do not assume a method changed the visible scene unless the bridge is connected to the live editor.
5. Do not claim that a script was executed when only code was generated.
6. Prefer small operations and verify the scene snapshot after mutations when the host exposes readback.
7. If a requested modeling operation is not in this API, explain that limitation rather than fabricating a method.

## 11. Related documentation

- [MCP adapter and tool schema reference](./API.md)
- [AI agent skill instructions](./skill.md)
- [API module overview](./README.md)
