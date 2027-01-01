# Zelia3D Modeling API

This document describes the transport-neutral modeling facade in `src/api`. It is intended for the editor host and MCP adapter implementers.

## Status

The TypeScript facade, tool descriptors, and dispatcher are implemented. A host integration must still supply an `EditorBridge` connected to the live editor state and register the descriptors with an MCP server. The existence of these files alone does not mean an MCP endpoint is running or that an external agent can control an open browser session.

The Script panel in the Bottom Dock is separate: its **make extruded cube on top** button invokes a statically bundled TypeScript callback. It does not evaluate user-entered code and is not dispatched through this API.

## Architecture

```text
MCP client
  -> host MCP server
      -> MODELING_MCP_TOOLS
      -> callModelingTool(api, name, args)
          -> createModelingApi(editorBridge)
              -> EditorBridge
                  -> current React/editor scene state and history
              -> existing src/engine/meshOps.ts
```

- `types.ts`: editor snapshot, bridge contract, and result envelope.
- `modelingApi.ts`: typed selection and extrusion operations.
- `mcpTools.ts`: MCP-compatible names, JSON input schemas, and dispatcher.
- `index.ts`: public exports.

The API does not instantiate a renderer, scene, duplicate mesh store, or separate modeling engine. It reuses `startExtrudeSession` and `updateExtrudeMesh` from `src/engine/meshOps.ts`.

## Public exports

```ts
import {
  createModelingApi,
  MODELING_MCP_TOOLS,
  callModelingTool,
} from './api';
import type {
  ApiResult,
  EditorBridge,
  EditorSnapshot,
} from './api';
```

## Bridge contract

The host owns the scene and provides an adapter implementing:

```ts
interface EditorSnapshot {
  objects: SceneObject[];
  activeObjectId: string | null;
  selectedObjectIds: string[];
  selectionMode: SelectionMode;
  selectedVertexIds: number[];
  selectedEdgeKeys: EdgeKey[];
  selectedFaceIds: number[];
}

interface EditorBridge {
  getSnapshot(): EditorSnapshot;
  setObjectSelection(objectIds: string[], activeObjectId: string | null): void;
  setComponentSelection(input: {
    objectId: string;
    mode: 'vertex' | 'edge' | 'face';
    vertexIds?: number[];
    edgeKeys?: EdgeKey[];
    faceIds?: number[];
  }): void;
  replaceObjectMesh(objectId: string, mesh: MeshData): void;
}
```

The host must ensure that setters update the same scene state used by the editor UI. In particular, `replaceObjectMesh` must use the normal editor state/history pipeline so the viewport, selection, undo, and redo remain coherent.

## Result envelope

Every operation returns:

```ts
type ApiResult<T = unknown> = {
  ok: boolean;
  data?: T;
  error?: string;
};
```

On failure, `ok` is false and `error` describes the validation or operation failure. Consumers must check `ok` before treating the call as successful.

## Tool: `select_elements`

Select scene objects or mesh components.

### Input schema

| Field | Type | Required | Description |
|---|---|---:|---|
| `mode` | `object \| group \| bone \| vertex \| edge \| face` | Yes | Selection type. |
| `objectIds` | `string[]` | No | Object IDs. For component selection, the first ID can identify the target object. |
| `activeObjectId` | `string \| null` | No | Active object. |
| `vertexIds` | `number[]` | No | Vertex IDs for vertex mode. |
| `edgeKeys` | `string[]` | No | Canonical edge keys for edge mode. |
| `faceIds` | `number[]` | No | Face IDs for face mode. |
| `additive` | `boolean` | No | Merge with current selection; defaults to false. |

### Edge key format

An edge key is the two endpoint vertex IDs in ascending numeric order, separated by a colon. For example, an edge between vertex IDs 2 and 7 is `"2:7"`, never `"7:2"`.

### Behavior

- In `object`, `group`, or `bone` mode, `objectIds` must contain at least one known scene object ID. The bridge receives `setObjectSelection`.
- In component modes, the target object is `objectIds[0]`, then `activeObjectId`, then the current active object.
- The target must exist and must not be an empty object.
- Component IDs are validated against the target mesh before selection is applied.
- With `additive: true`, IDs are merged with the current selection using a set to remove duplicates.

**Implementation note:** the current facade maps `group` and `bone` modes to the object-selection bridge method. Dedicated group and armature/bone selection APIs are not implemented yet.

### Example: select face 3 on the active object

```ts
const result = api.select({
  mode: 'face',
  faceIds: [3],
});
```

### Example: select an object

```ts
const result = api.select({
  mode: 'object',
  objectIds: ['object-id'],
  activeObjectId: 'object-id',
});
```

## Tool: `extrude`

Extrudes the active face or edge selection using the editor's existing mesh operation.

### Input schema

| Field | Type | Required | Default | Description |
|---|---|---:|---:|---|
| `objectId` | `string` | No | Active object | Target mesh object. |
| `distance` | `number` | No | `0.45` | Extrusion distance. Must be finite. |
| `inset` | `number` | No | `0` | Inset amount passed to the engine. |

The MCP descriptor documents an inset range of -0.5 to 0.85. The facade itself currently validates that distance and inset are finite numbers; callers should honor the descriptor range.

### Preconditions and behavior

- The target object must exist and must have an editable mesh.
- Current selection mode must be `face` or `edge`.
- The selection must produce a valid extrusion session.
- The facade calls `startExtrudeSession`, then `updateExtrudeMesh`, then `replaceObjectMesh`.
- The resulting extruded components are selected through `setComponentSelection`.
- Vertex extrusion is not supported.

### Example

```ts
const selection = api.select({
  mode: 'face',
  objectIds: ['cube-id'],
  faceIds: [3],
});

if (!selection.ok) {
  throw new Error(selection.error);
}

const extrusion = api.extrude({
  objectId: 'cube-id',
  distance: 0.9,
  inset: 0,
});
```

### Success data

A successful extrusion returns data containing:

- `objectId`
- `mode` (`face` or `edge`)
- `distance` and `inset`
- `createdVertices`
- `selectedFaces`
- `selectedEdges`

## MCP registration example

The host creates the bridge using the editor's existing state setters, then registers each descriptor. Adapt the registration call to the MCP SDK version used by the host.

```ts
const api = createModelingApi(editorBridge);

for (const tool of MODELING_MCP_TOOLS) {
  server.tool(
    tool.name,
    tool.description,
    tool.inputSchema,
    async (args) => {
      const result = callModelingTool(
        api,
        tool.name,
        args as Record<string, unknown>
      );

      return {
        content: [{ type: 'text', text: JSON.stringify(result) }],
        isError: !result.ok,
      };
    }
  );
}
```

## Error handling

Typical error messages include:

- `No active object. Select a mesh object first.`
- `objectIds must contain at least one object id.`
- `Unknown object id(s): ...`
- `Unknown vertex id(s): ...`
- `Unknown edge key(s): ...`
- `Unknown face id(s): ...`
- `Extrude currently supports face and edge selection modes.`
- `Nothing valid is selected to extrude.`
- `distance and inset must be finite numbers.`

## Non-goals and current gaps

- No arbitrary JavaScript or Python execution.
- No standalone renderer or headless duplicate scene.
- No object creation, deletion, transforms, materials, modifiers, or file import/export tools yet.
- No dedicated group or bone selection behavior despite those values being accepted by the current selection mode schema.
- No network transport or MCP server is started by this folder.
- Live browser/editor control depends on a host-provided bridge and MCP registration.
