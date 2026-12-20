import * as THREE from 'three';
import { computeFaceNormal, getEdgeMap, getVertMap } from './meshOps';
import { EdgeKey, MeshData } from './types';

export interface BuiltMeshGeometries {
  solidGeo: THREE.BufferGeometry;
  wireGeo: THREE.BufferGeometry;
  selectedFaceGeo: THREE.BufferGeometry;
  triToFaceId: number[];
  cornerVertIds: number[];
  wireVertIds: number[];
}

export function buildThreeGeometries(
  mesh: MeshData,
  smoothShading: boolean,
  selectedFaceIds: number[] = [],
  selectedEdgeKeys: EdgeKey[] = [],
  weightColorsByVertId?: Map<number, [number, number, number]>
): BuiltMeshGeometries {
  const vertMap = getVertMap(mesh);
  const edgeMap = getEdgeMap(mesh);

  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  const attrs: number[] = [];
  const vertColors: number[] = [];
  const cornerVertIds: number[] = [];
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
      cornerVertIds.push(v0Id, v1Id, v2Id);
      attrs.push(
        v0.attrs?.path ?? 0,
        v0.attrs?.river ?? 0,
        v0.attrs?.cavity ?? 0.5,
        v1.attrs?.path ?? 0,
        v1.attrs?.river ?? 0,
        v1.attrs?.cavity ?? 0.5,
        v2.attrs?.path ?? 0,
        v2.attrs?.river ?? 0,
        v2.attrs?.cavity ?? 0.5
      );

      if (weightColorsByVertId) {
        const c0 = weightColorsByVertId.get(v0Id) ?? [0.1, 0.2, 0.9];
        const c1 = weightColorsByVertId.get(v1Id) ?? [0.1, 0.2, 0.9];
        const c2 = weightColorsByVertId.get(v2Id) ?? [0.1, 0.2, 0.9];
        vertColors.push(c0[0], c0[1], c0[2], c1[0], c1[1], c1[2], c2[0], c2[1], c2[2]);
      }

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
  solidGeo.setAttribute('aAttr', new THREE.Float32BufferAttribute(attrs, 3));
  if (weightColorsByVertId) {
    solidGeo.setAttribute('color', new THREE.Float32BufferAttribute(vertColors, 3));
  }
  solidGeo.computeBoundingBox();
  solidGeo.computeBoundingSphere();

  const wirePositions: number[] = [];
  const wireColors: number[] = [];
  const wireVertIds: number[] = [];
  const selEdgeSet = new Set(selectedEdgeKeys);

  for (const edge of edgeMap.values()) {
    const vA = vertMap.get(edge.a);
    const vB = vertMap.get(edge.b);
    if (!vA || !vB) continue;
    wirePositions.push(
      vA.pos[0], vA.pos[1], vA.pos[2],
      vB.pos[0], vB.pos[1], vB.pos[2]
    );
    wireVertIds.push(edge.a, edge.b);
    const isSelected = selEdgeSet.has(edge.key);
    // Keep selected edges orange in the base cage; the dedicated overlay
    // supplies the extra width only to selected edges.
    const edgeColor = isSelected
      ? new THREE.Color(0xf06e18)
      : new THREE.Color(0x1e293b);
    wireColors.push(
      edgeColor.r, edgeColor.g, edgeColor.b,
      edgeColor.r, edgeColor.g, edgeColor.b
    );
  }

  const wireGeo = new THREE.BufferGeometry();
  wireGeo.setAttribute('position', new THREE.Float32BufferAttribute(wirePositions, 3));
  wireGeo.setAttribute('color', new THREE.Float32BufferAttribute(wireColors, 3));

  const selectedFaceGeo = new THREE.BufferGeometry();
  selectedFaceGeo.setAttribute(
    'position',
    new THREE.Float32BufferAttribute(selFacePositions, 3)
  );


  return {
    solidGeo,
    wireGeo,
    selectedFaceGeo,
    triToFaceId,
    cornerVertIds,
    wireVertIds,
  };
}
