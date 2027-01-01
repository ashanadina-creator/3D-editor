---
name: zelia3d-editor
description: Operate the existing Zelia3D editor through its modeling API bridge. Use for selecting scene objects or mesh components and extruding selected faces or edges. Do not claim live editor access unless the host has connected the bridge and exposed the MCP tools.
---

# Zelia3D Editor Skill

## Purpose

Use the Zelia3D modeling API to make small, explicit modeling changes in the user's existing editor scene. The API is a transport-neutral TypeScript facade over the editor's current scene state and existing mesh operations.

## Availability and limitations

- The API source currently defines two MCP-compatible tools: `select_elements` and `extrude`.
- The descriptors and dispatcher live in `src/api/mcpTools.ts`; the facade is exported from `src/api/index.ts`.
- A host runtime must create an `EditorBridge`, pass it to `createModelingApi`, and register `MODELING_MCP_TOOLS` with an MCP SDK before an external agent can call the tools.
- Do not claim that the API is connected to a running browser/editor unless the host confirms that integration and the tools are actually available.
- The Script tab in the editor is a separate, compiled-in example UI. Its `make extruded cube on top` button runs a bundled TypeScript callback; it is not a general-purpose script interpreter and is not an MCP endpoint.

## Operating procedure

1. Confirm that the modeling tools are available in the connected host.
2. Read the current scene snapshot through the host bridge when that capability is exposed. Identify the active object and the intended component IDs; do not guess IDs.
3. For object selection, call `select_elements` with `mode: "object"` and known `objectIds`.
4. For component selection, use the exact mode and matching IDs:
   - `vertex` with `vertexIds`
   - `edge` with canonical `edgeKeys` such as `"2:7"`
   - `face` with `faceIds`
5. Call `extrude` only after a face or edge selection is active. Supply a finite distance and, optionally, an inset.
6. Check the returned `ok` value. If it is false, report the returned error and do not pretend the operation succeeded.
7. Keep operations scoped to the requested object and components. Do not perform unrelated scene edits.

## Tool reference

### `select_elements`

Selects objects or mesh components in the existing editor.

- `mode`: required; `object`, `group`, `bone`, `vertex`, `edge`, or `face`.
- `objectIds`: object IDs for object-like selection; for component selection, the first ID may identify the target object.
- `activeObjectId`: optional active object ID.
- `vertexIds`, `edgeKeys`, `faceIds`: IDs for the selected component mode.
- `additive`: optional; merges the requested IDs with the current selection.

The current facade maps `object`, `group`, and `bone` modes to the editor's object-selection bridge method. It does not yet expose dedicated group or rig-bone selection operations.

### `extrude`

Extrudes the currently selected faces or edges on the target mesh.

- `objectId`: optional; defaults to the active object.
- `distance`: optional finite number; defaults to `0.45`.
- `inset`: optional finite number; defaults to `0`.

Vertex extrusion is not supported by this initial API.

## Safety and correctness

- Never fabricate object, vertex, edge, or face IDs.
- Validate selection mode before extruding. The facade rejects extrusion unless the active selection mode is `face` or `edge`.
- Edge keys must use the canonical lower-ID-first form: `minVertexId:maxVertexId`.
- Use the tool result as the source of truth. A successful result reports the object, mode, distance, inset, created vertex count, and resulting selected components.
- The host's `EditorBridge.replaceObjectMesh` must route mesh changes through the editor's normal state/history pipeline.
- Do not use `eval`, `Function`, or execute arbitrary source text. This API exposes typed operations, not a browser-side scripting runtime.
