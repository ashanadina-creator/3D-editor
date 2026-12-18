import * as THREE from 'three';
import { computeFaceNormal, getEdgeMap, getVertMap } from './meshOps';
import { EdgeKey, MeshData } from './types';

export interface BuiltMeshGeometries {
  solidGeo: THREE.BufferGeometry;
  wireGeo: THREE.BufferGeometry;
  selectedFaceGeo: THREE.BufferGeometry;
  selectedEdgeGeo: THREE.BufferGeometry;
  triToFaceId: number[];
}

export function buildThreeGeometries(
  mesh: MeshData,
  smoothShading: boolean,
  selectedFaceIds: number[] = [],
  selectedEdgeKeys: EdgeKey[] = []
): BuiltMeshGeometries {
  const vertMap = getVertMap(mesh);
  const edgeMap = getEdgeMap(mesh);

  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  const triToFaceId: number[] = [];

  // Precompute smooth normals if needed
  const smoothVertNormals = new Map<number, THREE.Vector3>();
  if (smoothShading) {
    for (const v of mesh.vertices) smoothVertNormals.set(v.id, new THREE.Vector3());
    for (const f of mesh.faces) {
      const fn = computeFaceNormal(f, vertMap);
      for (const vid of f.vertIds) {
        const acc = smoothVertNormals.get(vid);
        if (acc) acc.add(new THREE.Vector3(fn[0], fn[1], fn[2]));
      }
    }
    for (const acc of smoothVertNormals.values()) {
      if (acc.lengthSq() > 1e-8) acc.normalize();
      else acc.set(0, 1, 0);
    }
  }

  const selFaceSet = new Set(selectedFaceIds);
  const selFacePositions: number[] = [];

  for (const face of mesh.faces) {
    if (face.vertIds.length < 3) continue;
    const flatN = computeFaceNormal(face, vertMap);
    const v0Id = face.vertIds[0];
    const v0 = vertMap.get(v0Id);
    if (!v0) continue;

    const isSelected = selFaceSet.has(face.id);

    for (let i = 1; i < face.vertIds.length - 1; i++) {
      const v1Id = face.vertIds[i];
      const v2Id = face.vertIds[i + 1];
      const v1 = vertMap.get(v1Id);
      const v2 = vertMap.get(v2Id);
      if (!v1 || !v2) continue;

      positions.push(
        v0.pos[0],
        v0.pos[1],
        v0.pos[2],
        v1.pos[0],
        v1.pos[1],
        v1.pos[2],
        v2.pos[0],
        v2.pos[1],
        v2.pos[2]
      );

      if (smoothShading) {
        const n0 = smoothVertNormals.get(v0Id)!;
        const n1 = smoothVertNormals.get(v1Id)!;
        const n2 = smoothVertNormals.get(v2Id)!;
        normals.push(n0.x, n0.y, n0.z, n1.x, n1.y, n1.z, n2.x, n2.y, n2.z);
      } else {
        normals.push(
          flatN[0],
          flatN[1],
          flatN[2],
          flatN[0],
          flatN[1],
          flatN[2],
          flatN[0],
          flatN[1],
          flatN[2]
        );
      }

      if (face.uvs && face.uvs.length === face.vertIds.length) {
        const uv0 = face.uvs[0];
        const uv1 = face.uvs[i];
        const uv2 = face.uvs[i + 1];
        uvs.push(uv0[0], uv0[1], uv1[0], uv1[1], uv2[0], uv2[1]);
      } else {
        uvs.push(0, 0, 0, 0, 0, 0);
      }

      triToFaceId.push(face.id);

      if (isSelected) {
        const off = 0.003;
        selFacePositions.push(
          v0.pos[0] + flatN[0] * off,
          v0.pos[1] + flatN[1] * off,
          v0.pos[2] + flatN[2] * off,
          v1.pos[0] + flatN[0] * off,
          v1.pos[1] + flatN[1] * off,
          v1.pos[2] + flatN[2] * off,
          v2.pos[0] + flatN[0] * off,
          v2.pos[1] + flatN[1] * off,
          v2.pos[2] + flatN[2] * off
        );
      }
    }
  }

  const solidGeo = new THREE.BufferGeometry();
  solidGeo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  solidGeo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  solidGeo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  solidGeo.computeBoundingBox();
  solidGeo.computeBoundingSphere();

  const wirePositions: number[] = [];
  const selEdgeSet = new Set(selectedEdgeKeys);
  const selEdgePositions: number[] = [];

  for (const edge of edgeMap.values()) {
    const vA = vertMap.get(edge.a);
    const vB = vertMap.get(edge.b);
    if (!vA || !vB) continue;
    wirePositions.push(
      vA.pos[0],
      vA.pos[1],
      vA.pos[2],
      vB.pos[0],
      vB.pos[1],
      vB.pos[2]
    );
    if (selEdgeSet.has(edge.key)) {
      // Lift selected edges slightly along their adjacent surface normal.
      // This avoids depth-buffer fighting with the solid mesh so the highlight
      // remains visible in the viewport.
      const adjacentFaces = edge.faceIds
        .map((faceId) => mesh.faces.find((face) => face.id === faceId))
        .filter((face): face is MeshData['faces'][number] => Boolean(face));
      const normal = new THREE.Vector3();
      for (const face of adjacentFaces) {
        const faceNormal = computeFaceNormal(face, vertMap);
        normal.add(new THREE.Vector3(faceNormal[0], faceNormal[1], faceNormal[2]));
      }
      if (normal.lengthSq() > 1e-8) normal.normalize();
      else normal.set(0, 1, 0);
      const offset = 0.012;
      selEdgePositions.push(
        vA.pos[0] + normal.x * offset,
        vA.pos[1] + normal.y * offset,
        vA.pos[2] + normal.z * offset,
        vB.pos[0] + normal.x * offset,
        vB.pos[1] + normal.y * offset,
        vB.pos[2] + normal.z * offset
      );
    }
  }

  const wireGeo = new THREE.BufferGeometry();
  wireGeo.setAttribute('position', new THREE.Float32BufferAttribute(wirePositions, 3));

  const selectedFaceGeo = new THREE.BufferGeometry();
  selectedFaceGeo.setAttribute(
    'position',
    new THREE.Float32BufferAttribute(selFacePositions, 3)
  );

  const selectedEdgeGeo = new THREE.BufferGeometry();
  selectedEdgeGeo.setAttribute(
    'position',
    new THREE.Float32BufferAttribute(selEdgePositions, 3)
  );

  return {
    solidGeo,
    wireGeo,
    selectedFaceGeo,
    selectedEdgeGeo,
    triToFaceId,
  };
}
