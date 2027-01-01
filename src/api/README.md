# Headless Modeling API Bridge

This folder exposes a transport-neutral API that an MCP server can call to operate
the **existing editor instance** without rendering or interacting with its UI.

## Documentation

- [Public TypeScript API reference](./PUBLIC_API.md): Javadoc-style reference for direct programmatic use, types, methods, parameters, return values, side effects, and examples.
- [MCP adapter reference](./API.md): bridge contract, MCP tool schemas, behavior, examples, and error handling.
- [Agent skill](./skill.md): operating procedure and constraints for agents using the modeling API.

## Architecture

- `createModelingApi(bridge)` creates a small facade over the host application's
  current scene state.
- `EditorBridge` is the only connection to editor state. The host supplies
  getters/setters that read and update the same state used by the React editor.
- Modeling operations reuse `src/engine/meshOps.ts`; this API does not create a
  Three.js renderer, scene, duplicate mesh store, or separate modeling engine.
- `MODELING_MCP_TOOLS` contains MCP-compatible tool names and JSON input schemas.
  `callModelingTool` dispatches tool calls to the facade.

## Host integration

Create the bridge where the application already owns its scene state (for example,
inside the editor runtime/controller), then pass it to the MCP server:

```ts
import { createModelingApi, MODELING_MCP_TOOLS, callModelingTool } from './api';

const modelingApi = createModelingApi(editorBridge);

// Register each descriptor with your MCP SDK and delegate its handler:
for (const tool of MODELING_MCP_TOOLS) {
  server.tool(tool.name, tool.description, tool.inputSchema, async (args) => {
    const result = callModelingTool(modelingApi, tool.name, args);
    return {
      content: [{ type: 'text', text: JSON.stringify(result) }],
      isError: !result.ok,
    };
  });
}
```

The exact `editorBridge` adapter must be implemented by the host runtime so its
selection and mesh updates flow through the editor's normal state/history pipeline.
The API deliberately does not import React or instantiate an engine.

## Initial tools

### `select_elements`

- Object-like selection: `mode: "object"` and `objectIds: ["object-id"]`.
- Component selection: `mode: "vertex" | "edge" | "face"` with the matching ID
  array. Edge keys use the editor's canonical `"minVertexId:maxVertexId"` format.
- Set `additive: true` to add IDs to the current selection.

### `extrude`

Extrudes the current face or edge selection on the active mesh. Optional arguments:
`objectId`, `distance` (default 0.45), and `inset` (default 0). Vertex extrusion
is intentionally not included in this initial experiment.
