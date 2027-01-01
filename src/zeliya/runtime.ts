import type { SceneObject, Vec3 } from '../engine/types';
import { computeMeshOrigin, createDefaultDisplace, createDefaultShrinkwrap, createDefaultSmoothModifier, createDefaultSubdivide } from '../engine/meshModifiers';
import { createDefaultMaterialGraph } from '../engine/materialGraph';
import { createDefaultMirrorConfig, createUniqueId } from '../engine/objectCore';
import { createPrimitiveMesh } from '../engine/primitives';
import { startExtrudeSession, updateExtrudeMesh } from '../engine/meshOps';
import type { EditorScriptContext } from '../scripts/types';
import type { ZeliyaFace, ZeliyaModelingApi, ZeliyaObject, ZeliyaPrimitive } from './types';

const FACE_AXIS: Record<ZeliyaFace, Vec3> = {
  top: [0, 1, 0],
  bottom: [0, -1, 0],
  front: [0, 0, 1],
  back: [0, 0, -1],
  right: [1, 0, 0],
  left: [-1, 0, 0],
};

function assertFinite(values: number[], label: string): void {
  if (values.some((value) => !Number.isFinite(value))) {
    throw new Error(`${label} must contain only finite numbers.`);
  }
}

function makeSceneObject(type: ZeliyaPrimitive, name: string, color: string): SceneObject {
  const mesh = createPrimitiveMesh(type);
  return {
    id: createUniqueId('zml'),
    name,
    mesh,
    origin: computeMeshOrigin(mesh),
    color,
    roughness: 0.45,
    metalness: 0.1,
    ...createDefaultMaterialGraph(color),
    mirror: createDefaultMirrorConfig(),
    subdivide: createDefaultSubdivide(),
    smoothMod: createDefaultSmoothModifier(),
    shrinkwrap: createDefaultShrinkwrap(),
    displace: createDefaultDisplace(),
    smoothShading: false,
    visible: true,
  };
}

function faceNormal(face: SceneObject['mesh']['faces'][number], object: SceneObject): Vec3 {
  const points = face.vertIds.map((id) => object.mesh.vertices.find((vertex) => vertex.id === id)?.pos);
  if (points.length < 3 || points.some((point) => !point)) return [0, 0, 0];
  const a = points[0]!;
  const b = points[1]!;
  const c = points[2]!;
  const ab: Vec3 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
  const ac: Vec3 = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
  const normal: Vec3 = [
    ab[1] * ac[2] - ab[2] * ac[1],
    ab[2] * ac[0] - ab[0] * ac[2],
    ab[0] * ac[1] - ab[1] * ac[0],
  ];
  const length = Math.hypot(...normal) || 1;
  return [normal[0] / length, normal[1] / length, normal[2] / length];
}

function bestFaceId(object: SceneObject, direction: ZeliyaFace): number {
  const axis = FACE_AXIS[direction];
  let bestId = -1;
  let bestScore = -Infinity;
  for (const face of object.mesh.faces) {
    const normal = faceNormal(face, object);
    const score = normal[0] * axis[0] + normal[1] * axis[1] + normal[2] * axis[2];
    if (score > bestScore) {
      bestScore = score;
      bestId = face.id;
    }
  }
  if (bestId < 0 || bestScore < 0.5) {
    throw new Error(`Could not find the "${direction}" face on "${object.name}".`);
  }
  return bestId;
}

class ZeliyaObjectHandle implements ZeliyaObject {
  constructor(
    private object: SceneObject,
    private readonly pending: SceneObject[],
  ) {}

  get id(): string { return this.object.id; }
  get name(): string { return this.object.name; }

  private update(mutator: (object: SceneObject) => SceneObject): this {
    const next = mutator(this.object);
    this.object = next;
    const index = this.pending.findIndex((item) => item.id === next.id);
    if (index >= 0) this.pending[index] = next;
    return this;
  }

  move(x: number, y: number, z: number): this {
    assertFinite([x, y, z], 'move');
    return this.update((object) => {
      const mesh = { ...object.mesh, vertices: object.mesh.vertices.map((vertex) => ({
        ...vertex, pos: [vertex.pos[0] + x, vertex.pos[1] + y, vertex.pos[2] + z] as Vec3,
      })) };
      const origin = object.origin ?? computeMeshOrigin(object.mesh);
      return { ...object, mesh, origin: [origin[0] + x, origin[1] + y, origin[2] + z] };
    });
  }

  rotate(x: number, y: number, z: number): this {
    assertFinite([x, y, z], 'rotate');
    return this.update((object) => {
      const origin = object.origin ?? computeMeshOrigin(object.mesh);
      const cx = Math.cos(x), sx = Math.sin(x);
      const cy = Math.cos(y), sy = Math.sin(y);
      const cz = Math.cos(z), sz = Math.sin(z);
      const vertices = object.mesh.vertices.map((vertex) => {
        let px = vertex.pos[0] - origin[0];
        let py = vertex.pos[1] - origin[1];
        let pz = vertex.pos[2] - origin[2];
        [py, pz] = [py * cx - pz * sx, py * sx + pz * cx];
        [px, pz] = [px * cy + pz * sy, -px * sy + pz * cy];
        [px, py] = [px * cz - py * sz, px * sz + py * cz];
        return { ...vertex, pos: [px + origin[0], py + origin[1], pz + origin[2]] as Vec3 };
      });
      const previous = object.rotation ?? [0, 0, 0];
      return { ...object, mesh: { ...object.mesh, vertices }, rotation: [previous[0] + x, previous[1] + y, previous[2] + z] };
    });
  }

  scale(value: number | Vec3): this {
    const factors: Vec3 = typeof value === 'number' ? [value, value, value] : value;
    assertFinite(factors, 'scale');
    if (factors.some((factor) => factor === 0)) throw new Error('Scale values cannot be zero.');
    return this.update((object) => {
      const origin = object.origin ?? computeMeshOrigin(object.mesh);
      const vertices = object.mesh.vertices.map((vertex) => ({
        ...vertex,
        pos: [
          origin[0] + (vertex.pos[0] - origin[0]) * factors[0],
          origin[1] + (vertex.pos[1] - origin[1]) * factors[1],
          origin[2] + (vertex.pos[2] - origin[2]) * factors[2],
        ] as Vec3,
      }));
      const previous = object.scale ?? [1, 1, 1];
      return { ...object, mesh: { ...object.mesh, vertices }, scale: [previous[0] * factors[0], previous[1] * factors[1], previous[2] * factors[2]] };
    });
  }

  color(value: string): this {
    return this.update((object) => ({
      ...object,
      color: value,
      materialNodes: object.materialNodes?.map((node) => node.type === 'solidColor' ? { ...node, color: value } : node),
    }));
  }

  roughness(value: number): this {
    if (!Number.isFinite(value) || value < 0 || value > 1) throw new Error('roughness must be between 0 and 1.');
    return this.update((object) => ({
      ...object,
      roughness: value,
      materialNodes: object.materialNodes?.map((node) => node.type === 'principled' ? { ...node, roughness: value } : node),
    }));
  }

  metallic(value: number): this {
    if (!Number.isFinite(value) || value < 0 || value > 1) throw new Error('metallic must be between 0 and 1.');
    return this.update((object) => ({
      ...object,
      metalness: value,
      materialNodes: object.materialNodes?.map((node) => node.type === 'principled' ? { ...node, metallic: value } : node),
    }));
  }

  smoothShading(enabled = true): this {
    return this.update((object) => ({ ...object, smoothShading: enabled }));
  }

  face(direction: ZeliyaFace) {
    return {
      extrude: (distance: number, inset = 0) => {
        assertFinite([distance, inset], 'extrude');
        if (distance === 0) throw new Error('extrude distance cannot be zero.');
        const faceId = bestFaceId(this.object, direction);
        const result = startExtrudeSession(this.object.id, this.object.mesh, 'face', [], [], [faceId], distance);
        if (!result) throw new Error(`Unable to extrude the ${direction} face of "${this.object.name}".`);
        const mesh = updateExtrudeMesh(result.mesh, result.session, distance, inset);
        this.update((object) => ({ ...object, mesh, origin: computeMeshOrigin(mesh) }));
        return this;
      },
    };
  }

  inspect(): Readonly<SceneObject> {
    return this.object;
  }
}

export function createZeliyaModelingApi(context: Omit<EditorScriptContext, 'zeliya'>): ZeliyaModelingApi {
  let pending: SceneObject[] | null = null;
  const handles: ZeliyaObjectHandle[] = [];

  const api: ZeliyaModelingApi = {
    model<T>(_name: string, build: (zeliya: ZeliyaModelingApi) => T): T {
      if (pending) throw new Error('Nested zeliya.model() transactions are not supported.');
      pending = [];
      handles.length = 0;
      try {
        const result = build(api);
        if (pending.length > 0) {
          context.pushHistory([...context.objects, ...pending]);
          const last = pending[pending.length - 1];
          context.setActiveObjectId(last.id);
          context.setSelectedObjectIds([last.id]);
          context.setSelectionMode('object');
          context.setSelectedVerts([]);
          context.setSelectedEdges([]);
          context.setSelectedFaces([]);
          context.setActiveDrawer(null);
        }
        return result;
      } finally {
        pending = null;
        handles.length = 0;
      }
    },
    cube(name, size = 1.4) {
      const object = makeSceneObject('cube', name, '#cbd5e1');
      const target = requirePending();
      target.push(object);
      const handle = new ZeliyaObjectHandle(object, target);
      const factors: Vec3 = typeof size === 'number' ? [size / 1.4, size / 1.4, size / 1.4] : [size[0] / 1.4, size[1] / 1.4, size[2] / 1.4];
      handle.scale(factors);
      handles.push(handle);
      return handle;
    },
    sphere(name, radius = 0.85) {
      const target = requirePending();
      const object = makeSceneObject('sphere', name, '#cbd5e1');
      target.push(object);
      const handle = new ZeliyaObjectHandle(object, target);
      handle.scale(radius / 0.85);
      handles.push(handle);
      return handle;
    },
    cylinder(name, radius = 0.7, height = 1.5) {
      const target = requirePending();
      const object = makeSceneObject('cylinder', name, '#cbd5e1');
      target.push(object);
      const handle = new ZeliyaObjectHandle(object, target);
      handle.scale([radius / 0.7, height / 1.5, radius / 0.7]);
      handles.push(handle);
      return handle;
    },
    torus(name, radius = 0.85, tube = 0.28) {
      const target = requirePending();
      const object = makeSceneObject('torus', name, '#cbd5e1');
      target.push(object);
      const handle = new ZeliyaObjectHandle(object, target);
      handle.scale(radius / 0.85);
      // Tube thickness is controlled independently from the major radius.
      handle.scale([1, tube / 0.28, 1]);
      handles.push(handle);
      return handle;
    },
    plane(name, size = 2.2) {
      const target = requirePending();
      const object = makeSceneObject('plane', name, '#cbd5e1');
      target.push(object);
      const handle = new ZeliyaObjectHandle(object, target);
      handle.scale(size / 2.2);
      handles.push(handle);
      return handle;
    },
    add(...objects) {
      const target = requirePending();
      for (const handle of objects) {
        const object = handle.inspect();
        if (!target.some((item) => item.id === object.id)) target.push(object as SceneObject);
      }
    },
  };

  function requirePending(): SceneObject[] {
    if (!pending) throw new Error('Create geometry inside zeliya.model(name, build).');
    return pending;
  }

  return api;
}
