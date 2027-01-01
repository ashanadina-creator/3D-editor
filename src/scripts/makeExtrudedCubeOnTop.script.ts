import type { EditorScriptDefinition } from './types';

const makeExtrudedCubeOnTop: EditorScriptDefinition = {
  id: 'make-extruded-cube-on-top',
  name: 'make extruded cube on top',
  description: 'Create a cube and extrude its top face upward using Zeliya Modeling Language.',
  run: ({ zeliya, showToast }) => {
    zeliya.model('Extruded Cube', (z) => {
      z.cube('Extruded Cube', 1.4)
        .face('top')
        .extrude(0.9)
        .color('#8badd8')
        .roughness(0.45)
        .metallic(0.1);
    });
    showToast('ZML: kubus dibuat dan sisi atas berhasil di-extrude.');
  },
};

export default makeExtrudedCubeOnTop;
