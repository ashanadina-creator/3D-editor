import { MeshData, MeshFace, MeshVertex, PrimitiveType, Vec3 } from './types';

export function cloneMeshData(mesh: MeshData): MeshData {
  return {
    vertices: mesh.vertices.map((v) => ({
      id: v.id,
      pos: [v.pos[0], v.pos[1], v.pos[2]],
      ...(v.attrs ? { attrs: { ...v.attrs } } : {}),
    })),
    faces: mesh.faces.map((f) => ({
      id: f.id,
      vertIds: [...f.vertIds],
      uvs: f.uvs ? f.uvs.map((uv) => [uv[0], uv[1]]) : undefined,
    })),
    nextVertId: mesh.nextVertId,
    nextFaceId: mesh.nextFaceId,
    ...(mesh.shapeKeys ? {
      shapeKeys: mesh.shapeKeys.map((key) => ({
        ...key,
        vertexOffsets: Object.fromEntries(
          Object.entries(key.vertexOffsets ?? {}).map(([vertexId, offset]) => [
            vertexId,
            [offset[0], offset[1], offset[2]],
          ])
        ),
      })),
    } : {}),
    ...(mesh.activeShapeKeyId !== undefined
      ? { activeShapeKeyId: mesh.activeShapeKeyId }
      : {}),
  };
}

export function createEmptyMesh(): MeshData {
  return {
    vertices: [],
    faces: [],
    nextVertId: 1,
    nextFaceId: 1,
  };
}

export function makeEdgeKey(a: number, b: number): string {
  return a < b ? `${a}:${b}` : `${b}:${a}`;
}

export function parseEdgeKey(key: string): [number, number] {
  const parts = key.split(':');
  return [Number(parts[0]), Number(parts[1])];
}

export function createCubeMesh(size = 1.6, center: Vec3 = [0, 0.8, 0]): MeshData {
  const h = size / 2;
  const [cx, cy, cz] = center;
  const coords: Vec3[] = [
    [cx - h, cy - h, cz + h], // 0: front-bottom-left
    [cx + h, cy - h, cz + h], // 1: front-bottom-right
    [cx + h, cy + h, cz + h], // 2: front-top-right
    [cx - h, cy + h, cz + h], // 3: front-top-left
    [cx - h, cy - h, cz - h], // 4: back-bottom-left
    [cx + h, cy - h, cz - h], // 5: back-bottom-right
    [cx + h, cy + h, cz - h], // 6: back-top-right
    [cx - h, cy + h, cz - h], // 7: back-top-left
  ];

  const vertices: MeshVertex[] = coords.map((pos, idx) => ({ id: idx + 1, pos }));
  const faceIndices = [
    [1, 2, 3, 4], // front (+Z)
    [6, 5, 8, 7], // back (-Z)
    [4, 3, 7, 8], // top (+Y)
    [5, 6, 2, 1], // bottom (-Y)
    [2, 6, 7, 3], // right (+X)
    [5, 1, 4, 8], // left (-X)
  ];

  const faces: MeshFace[] = faceIndices.map((vertIds, idx) => ({
    id: idx + 1,
    vertIds,
  }));

  return {
    vertices,
    faces,
    nextVertId: vertices.length + 1,
    nextFaceId: faces.length + 1,
  };
}

export function createBoxMesh(
  sizeX: number,
  sizeY: number,
  sizeZ: number,
  center: Vec3 = [0, 0, 0],
  axisX: Vec3 = [1, 0, 0],
  axisY: Vec3 = [0, 1, 0],
  axisZ: Vec3 = [0, 0, 1]
): MeshData {
  const mesh = createCubeMesh(1, [0, 0.5, 0]);
  mesh.vertices = mesh.vertices.map((vertex) => ({
    id: vertex.id,
    pos: [
      center[0] +
        axisX[0] * vertex.pos[0] * sizeX +
        axisY[0] * (vertex.pos[1] - 0.5) * sizeY +
        axisZ[0] * vertex.pos[2] * sizeZ,
      center[1] +
        axisX[1] * vertex.pos[0] * sizeX +
        axisY[1] * (vertex.pos[1] - 0.5) * sizeY +
        axisZ[1] * vertex.pos[2] * sizeZ,
      center[2] +
        axisX[2] * vertex.pos[0] * sizeX +
        axisY[2] * (vertex.pos[1] - 0.5) * sizeY +
        axisZ[2] * vertex.pos[2] * sizeZ,
    ],
  }));
  return mesh;
}

export function createPlaneMesh(size = 2, center: Vec3 = [0, 0.01, 0]): MeshData {
  const h = size / 2;
  const [cx, cy, cz] = center;
  const vertices: MeshVertex[] = [
    { id: 1, pos: [cx - h, cy, cz + h] },
    { id: 2, pos: [cx + h, cy, cz + h] },
    { id: 3, pos: [cx + h, cy, cz - h] },
    { id: 4, pos: [cx - h, cy, cz - h] },
  ];
  return {
    vertices,
    faces: [{ id: 1, vertIds: [1, 2, 3, 4] }],
    nextVertId: 5,
    nextFaceId: 2,
  };
}

export function createCylinderMesh(
  radius = 0.75,
  height = 1.6,
  radialSegments = 12,
  openEnded = false,
  center: Vec3 = [0, 0.8, 0]
): MeshData {
  const [cx, cy, cz] = center;
  const halfH = height / 2;
  const vertices: MeshVertex[] = [];
  const faces: MeshFace[] = [];
  let nextVertId = 1;
  let nextFaceId = 1;

  const bottomIds: number[] = [];
  const topIds: number[] = [];

  for (let i = 0; i < radialSegments; i++) {
    const theta = (i / radialSegments) * Math.PI * 2;
    const x = cx + Math.cos(theta) * radius;
    const z = cz + Math.sin(theta) * radius;
    const bId = nextVertId++;
    const tId = nextVertId++;
    vertices.push({ id: bId, pos: [x, cy - halfH, z] });
    vertices.push({ id: tId, pos: [x, cy + halfH, z] });
    bottomIds.push(bId);
    topIds.push(tId);
  }

  for (let i = 0; i < radialSegments; i++) {
    const next = (i + 1) % radialSegments;
    // Outward normal: bottom[next] -> bottom[i] -> top[i] -> top[next]
    faces.push({
      id: nextFaceId++,
      vertIds: [bottomIds[next], bottomIds[i], topIds[i], topIds[next]],
    });
  }

  if (!openEnded) {
    // Cap top (+Y) and bottom (-Y)
    faces.push({
      id: nextFaceId++,
      vertIds: [...topIds].reverse(),
    });
    faces.push({
      id: nextFaceId++,
      vertIds: [...bottomIds],
    });
  }

  return { vertices, faces, nextVertId, nextFaceId };
}

export function createSphereMesh(
  radius = 0.9,
  widthSegments = 12,
  heightSegments = 8,
  center: Vec3 = [0, 0.9, 0]
): MeshData {
  const [cx, cy, cz] = center;
  const vertices: MeshVertex[] = [];
  const faces: MeshFace[] = [];
  let nextVertId = 1;
  let nextFaceId = 1;

  const topPoleId = nextVertId++;
  vertices.push({ id: topPoleId, pos: [cx, cy + radius, cz] });

  const rings: number[][] = [];
  for (let y = 1; y < heightSegments; y++) {
    const phi = (y / heightSegments) * Math.PI;
    const ring: number[] = [];
    for (let x = 0; x < widthSegments; x++) {
      const theta = (x / widthSegments) * Math.PI * 2;
      const px = cx + radius * Math.sin(phi) * Math.cos(theta);
      const py = cy + radius * Math.cos(phi);
      const pz = cz + radius * Math.sin(phi) * Math.sin(theta);
      const id = nextVertId++;
      vertices.push({ id, pos: [px, py, pz] });
      ring.push(id);
    }
    rings.push(ring);
  }

  const bottomPoleId = nextVertId++;
  vertices.push({ id: bottomPoleId, pos: [cx, cy - radius, cz] });

  // Top cap triangles
  const firstRing = rings[0];
  for (let x = 0; x < widthSegments; x++) {
    const next = (x + 1) % widthSegments;
    faces.push({ id: nextFaceId++, vertIds: [topPoleId, firstRing[next], firstRing[x]] });
  }

  // Middle quads
  for (let y = 0; y < rings.length - 1; y++) {
    const r0 = rings[y];
    const r1 = rings[y + 1];
    for (let x = 0; x < widthSegments; x++) {
      const next = (x + 1) % widthSegments;
      faces.push({
        id: nextFaceId++,
        vertIds: [r0[x], r0[next], r1[next], r1[x]],
      });
    }
  }

  // Bottom cap triangles
  const lastRing = rings[rings.length - 1];
  for (let x = 0; x < widthSegments; x++) {
    const next = (x + 1) % widthSegments;
    faces.push({ id: nextFaceId++, vertIds: [bottomPoleId, lastRing[x], lastRing[next]] });
  }

  return { vertices, faces, nextVertId, nextFaceId };
}

export function createTorusMesh(
  majorRadius = 0.85,
  minorRadius = 0.3,
  majorSegs = 14,
  minorSegs = 8,
  center: Vec3 = [0, 0.9, 0]
): MeshData {
  const [cx, cy, cz] = center;
  const vertices: MeshVertex[] = [];
  const faces: MeshFace[] = [];
  let nextVertId = 1;
  let nextFaceId = 1;

  const rings: number[][] = [];
  for (let i = 0; i < majorSegs; i++) {
    const u = (i / majorSegs) * Math.PI * 2;
    const cosU = Math.cos(u);
    const sinU = Math.sin(u);
    const ring: number[] = [];
    for (let j = 0; j < minorSegs; j++) {
      const v = (j / minorSegs) * Math.PI * 2;
      const cosV = Math.cos(v);
      const sinV = Math.sin(v);
      const r = majorRadius + minorRadius * cosV;
      const x = cx + r * cosU;
      const y = cy + minorRadius * sinV;
      const z = cz + r * sinU;
      const id = nextVertId++;
      vertices.push({ id, pos: [x, y, z] });
      ring.push(id);
    }
    rings.push(ring);
  }

  for (let i = 0; i < majorSegs; i++) {
    const nextI = (i + 1) % majorSegs;
    for (let j = 0; j < minorSegs; j++) {
      const nextJ = (j + 1) % minorSegs;
      faces.push({
        id: nextFaceId++,
        vertIds: [rings[i][j], rings[i][nextJ], rings[nextI][nextJ], rings[nextI][j]],
      });
    }
  }

  return { vertices, faces, nextVertId, nextFaceId };
}

/**
 * Creates a twin-tube mesh with open top loops ready to test Bridge Edge Loops,
 * or general arch modeling!
 */
export function createArchDemoMesh(): MeshData {
  const left = createCylinderMesh(0.45, 1.0, 8, false, [-1.0, 0.5, 0]);
  const right = createCylinderMesh(0.45, 1.0, 8, false, [1.0, 0.5, 0]);
  // Remove top caps (face id radialSegments + 1) so both pillars have clean open top loops
  left.faces = left.faces.filter((_, idx) => idx !== 8);
  right.faces = right.faces.filter((_, idx) => idx !== 8);
  return mergeMeshesIntoOne(left, right);
}

export function mergeMeshesIntoOne(base: MeshData, addition: MeshData): MeshData {
  const result = cloneMeshData(base);
  const idMap = new Map<number, number>();

  for (const v of addition.vertices) {
    const newId = result.nextVertId++;
    idMap.set(v.id, newId);
    result.vertices.push({ id: newId, pos: [...v.pos] });
  }

  for (const f of addition.faces) {
    const newVertIds = f.vertIds.map((vid) => idMap.get(vid)!);
    result.faces.push({ id: result.nextFaceId++, vertIds: newVertIds });
  }

  return result;
}

export function createPrimitiveMesh(type: PrimitiveType): MeshData {
  switch (type) {
    case 'cube':
      return createCubeMesh(1.4, [0, 0.7, 0]);
    case 'cylinder':
      return createCylinderMesh(0.7, 1.5, 12, false, [0, 0.75, 0]);
    case 'sphere':
      return createSphereMesh(0.85, 14, 10, [0, 0.85, 0]);
    case 'torus':
      return createTorusMesh(0.85, 0.28, 16, 8, [0, 0.85, 0]);
    case 'plane':
      return createPlaneMesh(2.2, [0, 0.02, 0]);
    case 'archDemo':
      return createArchDemoMesh();
  }
}
