# Compiled Editor Scripts

Every file matching `*.script.ts` in this folder is discovered by Vite at build time and included in the application bundle. The Script panel is populated automatically from these modules.

There is no runtime filesystem scan, script editor, `eval`, or arbitrary source execution.

## Add a script

1. Create a TypeScript file whose name ends in `.script.ts`.
2. Default-export one `EditorScriptDefinition`.
3. Give it a stable unique `id`, a user-facing `name`, an optional `description`, and a `run(context)` function.
4. Implement the modeling operation in `run` using imported engine functions and the explicit context methods.
5. Build the app; Vite discovers and bundles the new file, and the Script panel lists it automatically.

Example:

```ts
import type { EditorScriptDefinition } from './types';

const example: EditorScriptDefinition = {
  id: 'example-script',
  name: 'Example script',
  description: 'A short explanation shown in the Script panel.',
  run: ({ showToast }) => {
    showToast('Example script executed');
  },
};

export default example;
```

## Script context

The `EditorScriptContext` type is defined in `types.ts`. It currently exposes:
- Current `objects` snapshot.
- `pushHistory` for committing a new object array through the editor history pipeline.
- Selection setters for active object, object IDs, selection mode, vertices, edges, and faces.
- `setActiveDrawer` to close the active drawer.
- `showToast` for user feedback.

Scripts are compiled application code and therefore trusted repository code. Do not load scripts from user-controlled URLs or execute arbitrary source strings. Each script needs only the small metadata object and a `run` implementation; no central panel registration or extra App.tsx button is needed.
