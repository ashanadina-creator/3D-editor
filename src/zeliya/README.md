# Zeliya Modeling Language (ZML)

ZML is the TypeScript-first, high-level modeling API for compiled Zelia3D scripts. It is a fluent API over the existing editor geometry engine, not a replacement geometry engine.

## Example

```ts
import type { EditorScriptDefinition } from '../scripts/types';

const house: EditorScriptDefinition = {
  id: 'house',
  name: 'House',
  run: ({ zeliya }) => {
    zeliya.model('House', (z) => {
      z.cube('Walls', [4, 4, 3])
        .move(0, 0, 1.5)
        .color('#d7b98e');

      z.cube('Roof', [4.6, 4.6, 0.35])
        .move(0, 0, 3.2)
        .rotate(0, 0, 0.12)
        .color('#8b4545');

      z.cylinder('Chimney', 0.22, 1.1)
        .move(1.1, 0.7, 3.7)
        .color('#55545a');
    });
  },
};

export default house;
```

## API

- Primitives: `cube(name, size?)`, `sphere(name, radius?)`, `cylinder(name, radius?, height?)`, `torus(name, radius?, tube?)`, `plane(name, size?)`.
- Transforms: `move(x, y, z)`, `rotate(x, y, z)` (radians), and `scale(number | [x, y, z])`.
- Materials: `color(hex)`, `roughness(0..1)`, `metallic(0..1)`, `smoothShading()`.
- Semantic face selection: `face('top' | 'bottom' | 'front' | 'back' | 'left' | 'right').extrude(distance, inset?)`.
- Scene transaction: `zeliya.model(name, build)` commits all generated objects in one editor history step. If the callback throws, pending objects are discarded.
- Inspection: `object.inspect()` returns a read-only view of the current scene object data.

Geometry is built with existing Zelia3D primitives and mesh operations. The runtime handles object defaults, IDs, scene insertion, selection, and history. Scripts must be compiled into the app; ZML does not evaluate user-provided source strings.
