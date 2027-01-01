# Compiled Editor Scripts

Every file matching `*.script.ts` in this folder is discovered by Vite at build time and included in the application bundle. The Script panel is populated automatically from these modules.

There is no runtime filesystem scan, script editor, `eval`, or arbitrary source execution.

## Add a script

1. Create a TypeScript file whose name ends in `.script.ts`.
2. Default-export one `EditorScriptDefinition`.
3. Give it a stable unique `id`, a user-facing `name`, an optional `description`, and a `run(context)` function.
4. Use `context.zeliya` for high-level modeling. The editor context remains available for advanced integrations.
5. Build the app; Vite discovers and bundles the new file, and the Script panel lists it automatically.

## Zeliya Modeling Language

The preferred modeling API is documented in [`src/zeliya/README.md`](../zeliya/README.md).

```ts
import type { EditorScriptDefinition } from './types';

const example: EditorScriptDefinition = {
  id: 'example-script',
  name: 'Example script',
  run: ({ zeliya }) => {
    zeliya.model('Simple prop', (z) => {
      z.cube('Body', [2, 2, 1])
        .move(0, 0, 0.5)
        .face('top')
        .extrude(0.5)
        .color('#8b5cf6');
    });
  },
};

export default example;
```

A `zeliya.model()` call is a scene transaction: all generated objects are committed in one history step. If the build callback throws, its pending objects are discarded. Primitive creation, transforms, material values, and semantic face extrusion are handled by the ZML runtime.

## Editor script context

The `EditorScriptContext` type is defined in `types.ts`. It exposes:
- `zeliya`: high-level TypeScript modeling API.
- Current `objects` snapshot.
- `pushHistory` and selection setters for advanced editor integrations.
- `setActiveDrawer` and `showToast` for editor feedback.

Scripts are compiled application code and therefore trusted repository code. Do not load scripts from user-controlled URLs or execute arbitrary source strings.
