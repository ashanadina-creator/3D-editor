import type { EditorScriptDefinition } from './types';
import { startExtrudeSession } from '../engine/meshOps';
import { createPrimitiveMesh } from '../engine/primitives';
import {
  computeMeshOrigin,
  createDefaultDisplace,
  createDefaultShrinkwrap,
  createDefaultSmoothModifier,
  createDefaultSubdivide,
} from '../engine/meshModifiers';
import { createDefaultMaterialGraph } from '../engine/materialGraph';
import { createDefaultMirrorConfig, createUniqueId } from '../engine/objectCore';
import type { SceneObject } from '../engine/types';

const makeExtrudedCubeOnTop: EditorScriptDefinition = {
  id: 'make-extruded-cube-on-top',
  name: 'make extruded cube on top',
  description: 'Create a cube and extrude its top face upward.',
  run: ({ objects, pushHistory, setActiveObjectId, setSelectedObjectIds, setSelectionMode, setSelectedVerts, setSelectedEdges, setSelectedFaces, setActiveDrawer, showToast }) => {
    const cubeMesh = createPrimitiveMesh('cube');
    const extrude = startExtrudeSession(
      'script-cube',
      cubeMesh,
      'face',
      [],
      [],
      [3],
      0.9
    );

    if (!extrude) {
      showToast('Script gagal: sisi atas kubus tidak dapat di-extrude.');
      return;
    }

    const id = createUniqueId('script-cube');
    const mesh = extrude.mesh;
    const nextMesh = {
      ...mesh,
      vertices: mesh.vertices.map((vertex) => {
        const initial = extrude.session.initialPositions[vertex.id];
        const normal = extrude.session.vertNormals[vertex.id];
        if (!initial || !normal) return vertex;
        return {
          ...vertex,
          pos: [
            initial[0] + normal[0] * 0.9,
            initial[1] + normal[1] * 0.9,
            initial[2] + normal[2] * 0.9,
          ] as [number, number, number],
        };
      }),
    };

    const newObject: SceneObject = {
      id,
      name: `Script Cube ${objects.length + 1}`,
      mesh: nextMesh,
      origin: computeMeshOrigin(nextMesh),
      color: '#8badd8',
      roughness: 0.45,
      metalness: 0.1,
      ...createDefaultMaterialGraph('#8badd8'),
      mirror: createDefaultMirrorConfig(),
      subdivide: createDefaultSubdivide(),
      smoothMod: createDefaultSmoothModifier(),
      shrinkwrap: createDefaultShrinkwrap(),
      displace: createDefaultDisplace(),
      smoothShading: false,
      visible: true,
    };

    pushHistory([...objects, newObject]);
    setActiveObjectId(id);
    setSelectedObjectIds([id]);
    setSelectionMode('face');
    setSelectedVerts([]);
    setSelectedEdges([]);
    setSelectedFaces(extrude.nextSelectedFaces);
    setActiveDrawer(null);
    showToast('Script selesai: kubus dibuat dan sisi atas berhasil di-extrude.');
  },
};

export default makeExtrudedCubeOnTop;
