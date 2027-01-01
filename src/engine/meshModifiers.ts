import { evaluateGeometryNodeGraph, PreviewCurveEntry } from './geometryNodes';
import { computeFaceCentroid, getEdgeMap, getVertMap } from './meshOps';
import { applyMirrorModifierWithOrigins, MirrorEvalResult } from './mirrorModifier';
import { cloneMeshData, makeEdgeKey } from './primitives';
import { getCreaseEdgeWeights } from './edgeGroups';
import { applyArmatureModifier, getArmatureModifierConfig } from './rigging';
import { applyCurveModifier, getCurveModifierConfig } from './curveEngine';
import { applyCurveSkinBendModifier } from './curveSkinEngine';
import {
  ArmatureData,
  EdgeKey,
  GeometryLink,
  GeometryNode,
  GeometryNodesModifierConfig,
  LaplacianSmoothModifierConfig,
  MeshData,
  MeshFace,
  MeshVertex,
  SceneObject,
  ShrinkwrapModifierConfig,
  DisplaceModifierConfig,
  SmoothModifierConfig,
  SubdivideModifierConfig,
  Vec3,
} from './types';

export function createDefaultSubdivide(): SubdivideModifierConfig {
  return {
    enabled: false,
    levels: 1,
    mode: 'catmull',
  };
}

export function createDefaultSmoothModifier(): SmoothModifierConfig {
  return {
    enabled: false,
    factor: 0.5,
    iterations: 2,
    preserveVolume: true,
  };
}

export function createDefaultLaplacianSmooth(): LaplacianSmoothModifierConfig {
  return {
    enabled: false,
    lambdaFactor: 0.5,
    lambdaBorder: 0.25,
    iterations: 4,
    preserveVolume: true,
    normalized: true,
  };
}

export function createDefaultShrinkwrap(): ShrinkwrapModifierConfig {
  return {
    enabled: false,
    targetObjectId: null,
    mode: 'outside',
    offset: 0.02,
  };
}

export function createDefaultDisplace(): DisplaceModifierConfig {
  return {
    enabled: false,
    strength: 0.35,
    midlevel: 0.5,
    scale: 2.5,
    detail: 3,
    textureType: 'noise',
    direction: 'normal',
  };
}

export function getDisplaceConfig(obj?: Pick<SceneObject, 'displace'>): DisplaceModifierConfig {
  return obj?.displace
    ? { ...createDefaultDisplace(), ...obj.displace }
    : createDefaultDisplace();
}

export function getSubdivideConfig(obj?: Pick<SceneObject, 'subdivide'>): SubdivideModifierConfig {
  return obj?.subdivide ? { ...createDefaultSubdivide(), ...obj.subdivide } : createDefaultSubdivide();
}

export function getSmoothModifierConfig(obj?: Pick<SceneObject, 'smoothMod'>): SmoothModifierConfig {
  return obj?.smoothMod
    ? { ...createDefaultSmoothModifier(), ...obj.smoothMod }
    : createDefaultSmoothModifier();
}

export function getLaplacianSmoothConfig(
  obj?: Pick<SceneObject, 'laplacianSmooth'>
): LaplacianSmoothModifierConfig {
  return obj?.laplacianSmooth
    ? { ...createDefaultLaplacianSmooth(), ...obj.laplacianSmooth }
    : createDefaultLaplacianSmooth();
}

export function getShrinkwrapConfig(obj?: Pick<SceneObject, 'shrinkwrap'>): ShrinkwrapModifierConfig {
  return obj?.shrinkwrap
    ? { ...createDefaultShrinkwrap(), ...obj.shrinkwrap }
    : createDefaultShrinkwrap();
}

export function graphUsesBaseGeometry(nodes?: GeometryNode[]): boolean {
  if (!nodes || nodes.length === 0) return false;
  return nodes.some((n) => {
    if (n.type === 'geometryInput') return true;
    if (n.childNodes && graphUsesBaseGeometry(n.childNodes)) return true;
    return false;
  });
}

export function createDefaultGeometryNodesModifier(): GeometryNodesModifierConfig {
  return {
    enabled: false,
  };
}

export function getGeometryNodesModifierConfig(
  obj?: Pick<
    SceneObject,
    'geometryNodesMod' | 'geometryNodes' | 'geometryNodeBlockId'
  >
): GeometryNodesModifierConfig {
  if (obj?.geometryNodesMod) {
    return {
      ...obj.geometryNodesMod,
      enabled: Boolean(obj.geometryNodesMod.enabled),
      blockId: obj.geometryNodesMod.blockId ?? obj.geometryNodeBlockId,
    };
  }
  const hasGraph = Boolean(obj?.geometryNodes && obj.geometryNodes.length > 0);
  if (!hasGraph) {
    return createDefaultGeometryNodesModifier();
  }
  // Backward compatibility for legacy scenes without geometryNodesMod:
  // Pure procedural graphs (no geometryInput) stay live; base-mesh graphs stay off
  // until enabled so already-baked legacy meshes are never double-transformed.
  return {
    enabled: !graphUsesBaseGeometry(obj?.geometryNodes),
    blockId: obj?.geometryNodeBlockId,
  };
}

function shiftMeshByDelta(mesh: MeshData, dx: number, dy: number, dz: number): MeshData {
  if (Math.abs(dx) < 1e-6 && Math.abs(dy) < 1e-6 && Math.abs(dz) < 1e-6) return mesh;
  return {
    ...mesh,
    vertices: mesh.vertices.map((v) => ({
      ...v,
      pos: [v.pos[0] + dx, v.pos[1] + dy, v.pos[2] + dz],
    })),
  };
}

export function applyGeometryNodesModifierDetailed(
  baseMesh: MeshData,
  nodes: GeometryNode[] | undefined,
  links: GeometryLink[] | undefined,
  role: 'primary' | 'secondary' = 'primary',
  currentOrigin?: Vec3,
  baseOrigin?: Vec3,
  faceGroups?: SceneObject['faceGroups']
): { mesh: MeshData | null; previewCurves: PreviewCurveEntry[] } {
  if (!nodes || nodes.length === 0) return { mesh: null, previewCurves: [] };
  const evaluated = evaluateGeometryNodeGraph(nodes, links ?? [], baseMesh, { faceGroups });
  const out = role === 'secondary' ? evaluated.secondary : evaluated.primary;
  if (out.vertices.length === 0) {
    return { mesh: null, previewCurves: evaluated.previewCurves };
  }
  const finalMesh =
    !graphUsesBaseGeometry(nodes) && currentOrigin && baseOrigin
      ? shiftMeshByDelta(
          out,
          currentOrigin[0] - baseOrigin[0],
          currentOrigin[1] - baseOrigin[1],
          currentOrigin[2] - baseOrigin[2]
        )
      : out;
  return { mesh: finalMesh, previewCurves: evaluated.previewCurves };
}

export function applyGeometryNodesModifier(
  baseMesh: MeshData,
  nodes: GeometryNode[] | undefined,
  links: GeometryLink[] | undefined,
  role: 'primary' | 'secondary' = 'primary',
  currentOrigin?: Vec3,
  baseOrigin?: Vec3,
  faceGroups?: SceneObject['faceGroups']
): MeshData | null {
  return applyGeometryNodesModifierDetailed(
    baseMesh,
    nodes,
    links,
    role,
    currentOrigin,
    baseOrigin,
    faceGroups
  ).mesh;
}

export function computeMeshOrigin(mesh: MeshData): Vec3 {
  if (mesh.vertices.length === 0) return [0, 0.8, 0];
  let sx = 0;
  let sy = 0;
  let sz = 0;
  for (const v of mesh.vertices) {
    sx += v.pos[0];
    sy += v.pos[1];
    sz += v.pos[2];
  }
  const n = mesh.vertices.length;
  return [sx / n, sy / n, sz / n];
}

export function getObjectOrigin(obj?: Pick<SceneObject, 'mesh' | 'origin'>): Vec3 {
  if (!obj) return [0, 0.8, 0];
  if (obj.origin) return [obj.origin[0], obj.origin[1], obj.origin[2]];
  return computeMeshOrigin(obj.mesh);
}

function interpolateFaceUV(
  face: MeshFace,
  cornerIdx: number,
  nextCornerIdx: number
): {
  currUv?: [number, number];
  prevMidUv?: [number, number];
  nextMidUv?: [number, number];
  centerUv?: [number, number];
} {
  if (!face.uvs || face.uvs.length !== face.vertIds.length) return {};
  const n = face.vertIds.length;
  const prevIdx = (cornerIdx - 1 + n) % n;
  const uvCurr = face.uvs[cornerIdx];
  const uvPrev = face.uvs[prevIdx];
  const uvNext = face.uvs[nextCornerIdx];

  let su = 0;
  let sv = 0;
  for (const [u, v] of face.uvs) {
    su += u;
    sv += v;
  }

  return {
    currUv: [uvCurr[0], uvCurr[1]],
    prevMidUv: [(uvPrev[0] + uvCurr[0]) * 0.5, (uvPrev[1] + uvCurr[1]) * 0.5],
    nextMidUv: [(uvCurr[0] + uvNext[0]) * 0.5, (uvCurr[1] + uvNext[1]) * 0.5],
    centerUv: [su / n, sv / n],
  };
}

function subdivideSimpleOnce(mesh: MeshData): MeshData {
  const working = cloneMeshData(mesh);
  const vertMap = getVertMap(working);
  const edgeMidpoints = new Map<EdgeKey, number>();

  const getEdgeMidpoint = (a: number, b: number): number => {
    const ek = makeEdgeKey(a, b);
    const existing = edgeMidpoints.get(ek);
    if (existing !== undefined) return existing;
    const pA = vertMap.get(a)!.pos;
    const pB = vertMap.get(b)!.pos;
    const mid: Vec3 = [(pA[0] + pB[0]) * 0.5, (pA[1] + pB[1]) * 0.5, (pA[2] + pB[2]) * 0.5];
    const id = working.nextVertId++;
    const v: MeshVertex = { id, pos: mid };
    working.vertices.push(v);
    vertMap.set(id, v);
    edgeMidpoints.set(ek, id);
    return id;
  };

  const newFaces: MeshFace[] = [];
  for (const f of working.faces) {
    const n = f.vertIds.length;
    if (n < 3) continue;

    const cPos = computeFaceCentroid(f, vertMap);
    const centerId = working.nextVertId++;
    const centerV: MeshVertex = { id: centerId, pos: cPos };
    working.vertices.push(centerV);
    vertMap.set(centerId, centerV);

    const mids: number[] = [];
    for (let i = 0; i < n; i++) {
      mids.push(getEdgeMidpoint(f.vertIds[i], f.vertIds[(i + 1) % n]));
    }

    for (let i = 0; i < n; i++) {
      const prevMid = mids[(i - 1 + n) % n];
      const currV = f.vertIds[i];
      const currMid = mids[i];
      const uvParts = interpolateFaceUV(f, i, (i + 1) % n);
      const uvs =
        uvParts.prevMidUv && uvParts.currUv && uvParts.nextMidUv && uvParts.centerUv
          ? [uvParts.prevMidUv, uvParts.currUv, uvParts.nextMidUv, uvParts.centerUv]
          : undefined;

      newFaces.push({
        id: working.nextFaceId++,
        vertIds: [prevMid, currV, currMid, centerId],
        uvs,
      });
    }
  }

  working.faces = newFaces;
  return working;
}

function subdivideCatmullClarkOnce(
  mesh: MeshData,
  creaseWeights?: Map<EdgeKey, number>
): { mesh: MeshData; nextCreases: Map<EdgeKey, number> } {
  const working = cloneMeshData(mesh);
  const nextCreases = new Map<EdgeKey, number>();
  if (working.faces.length === 0 || working.vertices.length === 0) {
    return { mesh: working, nextCreases };
  }

  const vertMap = getVertMap(working);
  const edgeMap = getEdgeMap(working);

  // 1. Compute Face Points
  const facePoints = new Map<number, Vec3>();
  const faceVertIds = new Map<number, number>();
  const vertIncidentFaces = new Map<number, number[]>();

  for (const v of working.vertices) {
    vertIncidentFaces.set(v.id, []);
  }

  for (const f of working.faces) {
    if (f.vertIds.length < 3) continue;
    const fp = computeFaceCentroid(f, vertMap);
    facePoints.set(f.id, fp);
    const id = working.nextVertId++;
    faceVertIds.set(f.id, id);
    for (const vid of f.vertIds) {
      vertIncidentFaces.get(vid)?.push(f.id);
    }
  }

  // 2. Compute Edge Points & adjacency (honoring crease weights)
  const edgeVertIds = new Map<EdgeKey, number>();
  const edgeMidpoints = new Map<EdgeKey, Vec3>();
  const edgePoints = new Map<EdgeKey, Vec3>();
  const vertIncidentEdges = new Map<number, EdgeKey[]>();
  const vertBoundaryNeighbors = new Map<number, number[]>();
  const vertCreaseNeighbors = new Map<number, { nid: number; weight: number }[]>();

  for (const v of working.vertices) {
    vertIncidentEdges.set(v.id, []);
    vertBoundaryNeighbors.set(v.id, []);
    vertCreaseNeighbors.set(v.id, []);
  }

  for (const edge of edgeMap.values()) {
    const vA = vertMap.get(edge.a);
    const vB = vertMap.get(edge.b);
    if (!vA || !vB) continue;

    const mid: Vec3 = [
      (vA.pos[0] + vB.pos[0]) * 0.5,
      (vA.pos[1] + vB.pos[1]) * 0.5,
      (vA.pos[2] + vB.pos[2]) * 0.5,
    ];
    edgeMidpoints.set(edge.key, mid);
    vertIncidentEdges.get(edge.a)?.push(edge.key);
    vertIncidentEdges.get(edge.b)?.push(edge.key);

    const creaseW = Math.max(0, Math.min(1, creaseWeights?.get(edge.key) ?? 0));
    if (creaseW > 0) {
      vertCreaseNeighbors.get(edge.a)?.push({ nid: edge.b, weight: creaseW });
      vertCreaseNeighbors.get(edge.b)?.push({ nid: edge.a, weight: creaseW });
    }

    let ep: Vec3;
    if (edge.faceIds.length === 2) {
      const f1 = facePoints.get(edge.faceIds[0]);
      const f2 = facePoints.get(edge.faceIds[1]);
      if (f1 && f2) {
        const smoothEp: Vec3 = [
          (vA.pos[0] + vB.pos[0] + f1[0] + f2[0]) * 0.25,
          (vA.pos[1] + vB.pos[1] + f1[1] + f2[1]) * 0.25,
          (vA.pos[2] + vB.pos[2] + f1[2] + f2[2]) * 0.25,
        ];
        ep =
          creaseW > 0
            ? [
                smoothEp[0] + (mid[0] - smoothEp[0]) * creaseW,
                smoothEp[1] + (mid[1] - smoothEp[1]) * creaseW,
                smoothEp[2] + (mid[2] - smoothEp[2]) * creaseW,
              ]
            : smoothEp;
      } else {
        ep = mid;
      }
    } else {
      ep = mid;
      if (edge.faceIds.length === 1) {
        vertBoundaryNeighbors.get(edge.a)?.push(edge.b);
        vertBoundaryNeighbors.get(edge.b)?.push(edge.a);
      }
    }

    const newEdgeVid = working.nextVertId++;
    edgePoints.set(edge.key, ep);
    edgeVertIds.set(edge.key, newEdgeVid);
    // Propagate reduced crease weight (Blender-style sharpness decay or exact if 1.0) to split sub-edges
    if (creaseW > 0) {
      const childW = creaseW >= 0.999 ? 1 : creaseW;
      nextCreases.set(makeEdgeKey(edge.a, newEdgeVid), childW);
      nextCreases.set(makeEdgeKey(edge.b, newEdgeVid), childW);
    }
  }

  // 3. Update Original Vertex Positions (Catmull-Clark rule with boundary preservation)
  const outVertices: MeshVertex[] = [];
  for (const v of working.vertices) {
    const bNeighbors = vertBoundaryNeighbors.get(v.id) ?? [];
    let newPos: Vec3 = [v.pos[0], v.pos[1], v.pos[2]];

    if (bNeighbors.length >= 2) {
      // Boundary smoothing rule: 3/4 * V + 1/8 * (N1 + N2)
      let sx = 0;
      let sy = 0;
      let sz = 0;
      for (const nid of bNeighbors) {
        const np = vertMap.get(nid)?.pos;
        if (np) {
          sx += np[0];
          sy += np[1];
          sz += np[2];
        }
      }
      const avgWeight = 0.25 / bNeighbors.length;
      newPos = [
        v.pos[0] * 0.75 + sx * avgWeight,
        v.pos[1] * 0.75 + sy * avgWeight,
        v.pos[2] * 0.75 + sz * avgWeight,
      ];
    } else {
      const incFaces = vertIncidentFaces.get(v.id) ?? [];
      const incEdges = vertIncidentEdges.get(v.id) ?? [];
      const n = incFaces.length;
      const m = incEdges.length;

      if (n >= 3 && m === n) {
        let qx = 0;
        let qy = 0;
        let qz = 0;
        for (const fid of incFaces) {
          const fp = facePoints.get(fid)!;
          qx += fp[0];
          qy += fp[1];
          qz += fp[2];
        }
        qx /= n;
        qy /= n;
        qz /= n;

        let rx = 0;
        let ry = 0;
        let rz = 0;
        for (const ek of incEdges) {
          const mp = edgeMidpoints.get(ek)!;
          rx += mp[0];
          ry += mp[1];
          rz += mp[2];
        }
        rx /= m;
        ry /= m;
        rz /= m;

        newPos = [
          (qx + 2 * rx + (n - 3) * v.pos[0]) / n,
          (qy + 2 * ry + (n - 3) * v.pos[1]) / n,
          (qz + 2 * rz + (n - 3) * v.pos[2]) / n,
        ];
      }
      const cNeighbors = vertCreaseNeighbors.get(v.id) ?? [];
      if (cNeighbors.length >= 2) {
        const avgWeight = Math.max(
          0,
          Math.min(1, cNeighbors.reduce((s, c) => s + c.weight, 0) / cNeighbors.length)
        );
        let sharpPos: Vec3;
        if (cNeighbors.length >= 3) {
          // Sharp corner rule: pin original vertex
          sharpPos = [v.pos[0], v.pos[1], v.pos[2]];
        } else {
          // Sharp crease rule: 3/4 * V + 1/8 * (N1 + N2)
          const p1 = vertMap.get(cNeighbors[0].nid)?.pos ?? v.pos;
          const p2 = vertMap.get(cNeighbors[1].nid)?.pos ?? v.pos;
          sharpPos = [
            v.pos[0] * 0.75 + (p1[0] + p2[0]) * 0.125,
            v.pos[1] * 0.75 + (p1[1] + p2[1]) * 0.125,
            v.pos[2] * 0.75 + (p1[2] + p2[2]) * 0.125,
          ];
        }
        newPos = [
          newPos[0] + (sharpPos[0] - newPos[0]) * avgWeight,
          newPos[1] + (sharpPos[1] - newPos[1]) * avgWeight,
          newPos[2] + (sharpPos[2] - newPos[2]) * avgWeight,
        ];
      }
    }

    outVertices.push({ id: v.id, pos: newPos, ...(v.attrs ? { attrs: v.attrs } : {}) });
  }

  for (const [ek, id] of edgeVertIds.entries()) {
    outVertices.push({ id, pos: edgePoints.get(ek)! });
  }
  for (const [fid, id] of faceVertIds.entries()) {
    outVertices.push({ id, pos: facePoints.get(fid)! });
  }

  // 4. Emit subdivided quad faces
  const newFaces: MeshFace[] = [];
  for (const f of working.faces) {
    const n = f.vertIds.length;
    if (n < 3) continue;
    const centerId = faceVertIds.get(f.id);
    if (centerId === undefined) continue;

    for (let i = 0; i < n; i++) {
      const prevV = f.vertIds[(i - 1 + n) % n];
      const currV = f.vertIds[i];
      const nextV = f.vertIds[(i + 1) % n];

      const prevEdgeId = edgeVertIds.get(makeEdgeKey(prevV, currV));
      const currEdgeId = edgeVertIds.get(makeEdgeKey(currV, nextV));
      if (prevEdgeId === undefined || currEdgeId === undefined) continue;

      const uvParts = interpolateFaceUV(f, i, (i + 1) % n);
      const uvs =
        uvParts.prevMidUv && uvParts.currUv && uvParts.nextMidUv && uvParts.centerUv
          ? [uvParts.prevMidUv, uvParts.currUv, uvParts.nextMidUv, uvParts.centerUv]
          : undefined;

      newFaces.push({
        id: working.nextFaceId++,
        vertIds: [prevEdgeId, currV, currEdgeId, centerId],
        uvs,
      });
    }
  }

  return {
    mesh: {
      vertices: outVertices,
      faces: newFaces,
      nextVertId: working.nextVertId,
      nextFaceId: working.nextFaceId,
    },
    nextCreases,
  };
}

export function applySubdivideModifier(
  mesh: MeshData,
  config?: SubdivideModifierConfig,
  creaseWeights?: Map<EdgeKey, number>
): MeshData {
  if (!config || !config.enabled || config.levels <= 0) return mesh;
  const levels = Math.max(1, Math.min(3, Math.round(config.levels)));
  let current = cloneMeshData(mesh);
  let activeCreases = creaseWeights;

  for (let i = 0; i < levels; i++) {
    // Safety cap to keep real-time mobile WebGL smooth
    if (current.faces.length > 4500) break;
    if (config.mode === 'simple') {
      current = subdivideSimpleOnce(current);
    } else {
      const step = subdivideCatmullClarkOnce(current, activeCreases);
      current = step.mesh;
      activeCreases = step.nextCreases;
    }
  }
  return current;
}

function laplacianPass(
  positions: Map<number, Vec3>,
  adjacency: Map<number, number[]>,
  boundaryNeighbors: Map<number, number[]>,
  weight: number
): void {
  const nextPositions = new Map<number, Vec3>();

  for (const [vid, pos] of positions.entries()) {
    const bNeigh = boundaryNeighbors.get(vid);
    const neigh = bNeigh && bNeigh.length >= 2 ? bNeigh : adjacency.get(vid);
    if (!neigh || neigh.length === 0) {
      nextPositions.set(vid, pos);
      continue;
    }

    let ax = 0;
    let ay = 0;
    let az = 0;
    for (const nid of neigh) {
      const np = positions.get(nid)!;
      ax += np[0];
      ay += np[1];
      az += np[2];
    }
    const inv = 1 / neigh.length;
    ax *= inv;
    ay *= inv;
    az *= inv;

    nextPositions.set(vid, [
      pos[0] + (ax - pos[0]) * weight,
      pos[1] + (ay - pos[1]) * weight,
      pos[2] + (az - pos[2]) * weight,
    ]);
  }

  for (const [vid, pos] of nextPositions.entries()) {
    positions.set(vid, pos);
  }
}

export function applySmoothModifier(
  mesh: MeshData,
  config?: SmoothModifierConfig
): MeshData {
  if (!config || !config.enabled || config.iterations <= 0 || config.factor <= 0) {
    return mesh;
  }

  const working = cloneMeshData(mesh);
  if (working.vertices.length === 0 || working.faces.length === 0) return working;

  const adjacency = new Map<number, Set<number>>();
  for (const v of working.vertices) adjacency.set(v.id, new Set());

  const edgeMap = getEdgeMap(working);
  const boundaryNeighbors = new Map<number, number[]>();

  for (const edge of edgeMap.values()) {
    adjacency.get(edge.a)?.add(edge.b);
    adjacency.get(edge.b)?.add(edge.a);
    if (edge.faceIds.length === 1) {
      if (!boundaryNeighbors.has(edge.a)) boundaryNeighbors.set(edge.a, []);
      if (!boundaryNeighbors.has(edge.b)) boundaryNeighbors.set(edge.b, []);
      boundaryNeighbors.get(edge.a)!.push(edge.b);
      boundaryNeighbors.get(edge.b)!.push(edge.a);
    }
  }

  const adjArrays = new Map<number, number[]>();
  for (const [vid, set] of adjacency.entries()) {
    adjArrays.set(vid, Array.from(set));
  }

  const positions = new Map<number, Vec3>();
  for (const v of working.vertices) {
    positions.set(v.id, [v.pos[0], v.pos[1], v.pos[2]]);
  }

  const iterations = Math.max(1, Math.min(12, Math.round(config.iterations)));
  const factor = Math.max(0, Math.min(1, config.factor));

  if (config.preserveVolume) {
    // Taubin lambda / mu smoothing: removes jaggies while preserving volume
    const lambda = factor * 0.6;
    const mu = -lambda * 1.03;
    for (let it = 0; it < iterations; it++) {
      laplacianPass(positions, adjArrays, boundaryNeighbors, lambda);
      laplacianPass(positions, adjArrays, boundaryNeighbors, mu);
    }
  } else {
    for (let it = 0; it < iterations; it++) {
      laplacianPass(positions, adjArrays, boundaryNeighbors, factor);
    }
  }

  for (const v of working.vertices) {
    v.pos = positions.get(v.id) ?? v.pos;
  }
  return working;
}

function computeSignedMeshVolume(
  mesh: MeshData,
  positions: Map<number, Vec3>,
  center: Vec3
): number {
  let vol = 0;
  const cx = center[0];
  const cy = center[1];
  const cz = center[2];
  for (const f of mesh.faces) {
    const ids = f.vertIds;
    if (ids.length < 3) continue;
    const p0 = positions.get(ids[0]);
    if (!p0) continue;
    const ax = p0[0] - cx;
    const ay = p0[1] - cy;
    const az = p0[2] - cz;
    for (let i = 1; i + 1 < ids.length; i++) {
      const p1 = positions.get(ids[i]);
      const p2 = positions.get(ids[i + 1]);
      if (!p1 || !p2) continue;
      const bx = p1[0] - cx;
      const by = p1[1] - cy;
      const bz = p1[2] - cz;
      const dx = p2[0] - cx;
      const dy = p2[1] - cy;
      const dz = p2[2] - cz;
      vol +=
        ax * (by * dz - bz * dy) +
        ay * (bz * dx - bx * dz) +
        az * (bx * dy - by * dx);
    }
  }
  return Math.abs(vol / 6);
}

function computeCentroidOfPositions(positions: Map<number, Vec3>): Vec3 {
  let sx = 0;
  let sy = 0;
  let sz = 0;
  let count = 0;
  for (const p of positions.values()) {
    sx += p[0];
    sy += p[1];
    sz += p[2];
    count++;
  }
  if (count === 0) return [0, 0, 0];
  const inv = 1 / count;
  return [sx * inv, sy * inv, sz * inv];
}

function addCotanWeight(
  weights: Map<number, Map<number, number>>,
  a: number,
  b: number,
  w: number
): void {
  if (!Number.isFinite(w) || w <= 0) return;
  let rowA = weights.get(a);
  if (!rowA) {
    rowA = new Map();
    weights.set(a, rowA);
  }
  rowA.set(b, (rowA.get(b) ?? 0) + w);

  let rowB = weights.get(b);
  if (!rowB) {
    rowB = new Map();
    weights.set(b, rowB);
  }
  rowB.set(a, (rowB.get(a) ?? 0) + w);
}

function computeTriCotan(pCorner: Vec3, p1: Vec3, p2: Vec3): number {
  const ux = p1[0] - pCorner[0];
  const uy = p1[1] - pCorner[1];
  const uz = p1[2] - pCorner[2];
  const vx = p2[0] - pCorner[0];
  const vy = p2[1] - pCorner[1];
  const vz = p2[2] - pCorner[2];
  const dot = ux * vx + uy * vy + uz * vz;
  const cx = uy * vz - uz * vy;
  const cy = uz * vx - ux * vz;
  const cz = ux * vy - uy * vx;
  const sinArea = Math.hypot(cx, cy, cz);
  if (sinArea < 1e-8) return 0;
  // Clamp cotangent for degenerate/skinny triangles to match Blender stability
  return Math.max(0.05, Math.min(8, dot / sinArea));
}

function buildCotangentWeights(
  mesh: MeshData,
  positions: Map<number, Vec3>
): Map<number, Map<number, number>> {
  const weights = new Map<number, Map<number, number>>();
  for (const v of mesh.vertices) weights.set(v.id, new Map());

  for (const f of mesh.faces) {
    const ids = f.vertIds;
    if (ids.length < 3) continue;
    // Fan-triangulate polygon consistently
    const id0 = ids[0];
    const p0 = positions.get(id0);
    if (!p0) continue;
    for (let i = 1; i + 1 < ids.length; i++) {
      const id1 = ids[i];
      const id2 = ids[i + 1];
      const p1 = positions.get(id1);
      const p2 = positions.get(id2);
      if (!p1 || !p2) continue;
      const w01 = 0.5 * computeTriCotan(p2, p0, p1);
      const w12 = 0.5 * computeTriCotan(p0, p1, p2);
      const w20 = 0.5 * computeTriCotan(p1, p2, p0);
      addCotanWeight(weights, id0, id1, w01);
      addCotanWeight(weights, id1, id2, w12);
      addCotanWeight(weights, id2, id0, w20);
    }
  }
  return weights;
}

/**
 * Blender-style Laplacian Smooth supporting cotangent-weighted normalized
 * smoothing, separate interior/border lambda factors, volume preservation,
 * and optional vertex subset targeting (for the Edit Mode Smooth Tool).
 */
export function applyLaplacianSmoothToVertices(
  mesh: MeshData,
  config?: LaplacianSmoothModifierConfig,
  targetVertexIds?: Set<number>
): MeshData {
  if (!config || !config.enabled || config.iterations <= 0) {
    return mesh;
  }
  if (config.lambdaFactor <= 0 && config.lambdaBorder <= 0) {
    return mesh;
  }

  const working = cloneMeshData(mesh);
  if (working.vertices.length === 0 || working.faces.length === 0) return working;

  const adjacency = new Map<number, Set<number>>();
  for (const v of working.vertices) adjacency.set(v.id, new Set());

  const edgeMap = getEdgeMap(working);
  const boundaryNeighbors = new Map<number, number[]>();
  for (const edge of edgeMap.values()) {
    adjacency.get(edge.a)?.add(edge.b);
    adjacency.get(edge.b)?.add(edge.a);
    if (edge.faceIds.length === 1) {
      if (!boundaryNeighbors.has(edge.a)) boundaryNeighbors.set(edge.a, []);
      if (!boundaryNeighbors.has(edge.b)) boundaryNeighbors.set(edge.b, []);
      boundaryNeighbors.get(edge.a)!.push(edge.b);
      boundaryNeighbors.get(edge.b)!.push(edge.a);
    }
  }

  const positions = new Map<number, Vec3>();
  for (const v of working.vertices) {
    positions.set(v.id, [v.pos[0], v.pos[1], v.pos[2]]);
  }

  const canPreserveFullVolume =
    config.preserveVolume && (!targetVertexIds || targetVertexIds.size >= working.vertices.length);
  const initialCenter = computeCentroidOfPositions(positions);
  const initialVolume = canPreserveFullVolume
    ? computeSignedMeshVolume(working, positions, initialCenter)
    : 0;

  const iterations = Math.max(1, Math.min(20, Math.round(config.iterations)));
  const rawLambda = Math.max(0, Math.min(5, config.lambdaFactor));
  const rawBorder = Math.max(0, Math.min(5, config.lambdaBorder));
  // Explicit Euler stability sub-stepping for higher lambda values
  const maxLambda = Math.max(rawLambda, rawBorder);
  const substeps = Math.max(1, Math.ceil(maxLambda / 0.65));
  const stepLambda = rawLambda / substeps;
  const stepBorder = rawBorder / substeps;

  const adjArrays = new Map<number, number[]>();
  for (const [vid, set] of adjacency.entries()) {
    adjArrays.set(vid, Array.from(set));
  }

  const totalSteps = iterations * substeps;
  for (let step = 0; step < totalSteps; step++) {
    const cotWeights = config.normalized ? buildCotangentWeights(working, positions) : null;
    const nextPositions = new Map<number, Vec3>();

    for (const [vid, pos] of positions.entries()) {
      if (targetVertexIds && !targetVertexIds.has(vid)) {
        nextPositions.set(vid, pos);
        continue;
      }

      const bNeigh = boundaryNeighbors.get(vid);
      const isBorder = Boolean(bNeigh && bNeigh.length >= 2);
      const lambda = isBorder ? stepBorder : stepLambda;
      if (lambda <= 0) {
        nextPositions.set(vid, pos);
        continue;
      }

      let wx = 0;
      let wy = 0;
      let wz = 0;
      let wSum = 0;

      if (isBorder && bNeigh) {
        for (const nid of bNeigh) {
          const np = positions.get(nid);
          if (!np) continue;
          const dist = config.normalized
            ? Math.max(1e-5, Math.hypot(np[0] - pos[0], np[1] - pos[1], np[2] - pos[2]))
            : 1;
          const w = config.normalized ? 1 / dist : 1;
          wx += np[0] * w;
          wy += np[1] * w;
          wz += np[2] * w;
          wSum += w;
        }
      } else if (cotWeights) {
        const row = cotWeights.get(vid);
        if (row && row.size > 0) {
          for (const [nid, w] of row.entries()) {
            const np = positions.get(nid);
            if (!np || w <= 0) continue;
            wx += np[0] * w;
            wy += np[1] * w;
            wz += np[2] * w;
            wSum += w;
          }
        }
      } else {
        const neigh = adjArrays.get(vid);
        if (neigh) {
          for (const nid of neigh) {
            const np = positions.get(nid);
            if (!np) continue;
            wx += np[0];
            wy += np[1];
            wz += np[2];
            wSum += 1;
          }
        }
      }

      if (wSum <= 1e-8) {
        nextPositions.set(vid, pos);
        continue;
      }

      const ax = wx / wSum;
      const ay = wy / wSum;
      const az = wz / wSum;
      nextPositions.set(vid, [
        pos[0] + (ax - pos[0]) * lambda,
        pos[1] + (ay - pos[1]) * lambda,
        pos[2] + (az - pos[2]) * lambda,
      ]);
    }

    for (const [vid, pos] of nextPositions.entries()) {
      positions.set(vid, pos);
    }

    // Taubin anti-shrink pass on full/partial smoothing when preserveVolume is enabled
    if (config.preserveVolume && !canPreserveFullVolume) {
      const mu = -stepLambda * 0.92;
      const inflate = new Map<number, Vec3>();
      for (const [vid, pos] of positions.entries()) {
        if (targetVertexIds && !targetVertexIds.has(vid)) {
          inflate.set(vid, pos);
          continue;
        }
        const bNeigh = boundaryNeighbors.get(vid);
        const neigh = bNeigh && bNeigh.length >= 2 ? bNeigh : adjArrays.get(vid);
        if (!neigh || neigh.length === 0) {
          inflate.set(vid, pos);
          continue;
        }
        let ax = 0;
        let ay = 0;
        let az = 0;
        for (const nid of neigh) {
          const np = positions.get(nid)!;
          ax += np[0];
          ay += np[1];
          az += np[2];
        }
        const inv = 1 / neigh.length;
        const w = bNeigh && bNeigh.length >= 2 ? -stepBorder * 0.92 : mu;
        inflate.set(vid, [
          pos[0] + (ax * inv - pos[0]) * w,
          pos[1] + (ay * inv - pos[1]) * w,
          pos[2] + (az * inv - pos[2]) * w,
        ]);
      }
      for (const [vid, pos] of inflate.entries()) {
        positions.set(vid, pos);
      }
    }
    if (canPreserveFullVolume && initialVolume > 1e-8) {
      const stepCenter = computeCentroidOfPositions(positions);
      const stepVolume = computeSignedMeshVolume(working, positions, stepCenter);
      if (stepVolume > 1e-8) {
        const scale = Math.max(0.5, Math.min(2.0, Math.cbrt(initialVolume / stepVolume)));
        for (const [vid, pos] of positions.entries()) {
          positions.set(vid, [
            initialCenter[0] + (pos[0] - stepCenter[0]) * scale,
            initialCenter[1] + (pos[1] - stepCenter[1]) * scale,
            initialCenter[2] + (pos[2] - stepCenter[2]) * scale,
          ]);
        }
      }
    }
  }

  for (const v of working.vertices) {
    v.pos = positions.get(v.id) ?? v.pos;
  }
  return working;
}

export function applyLaplacianSmoothModifier(
  mesh: MeshData,
  config?: LaplacianSmoothModifierConfig
): MeshData {
  return applyLaplacianSmoothToVertices(mesh, config);
}

export interface SmoothToolOptions {
  mode: 'standard' | 'laplacian';
  factor: number;
  iterations: number;
  preserveVolume: boolean;
}

/**
 * Interactive one-shot Smooth Tool (for "Lainnya" panel).
 * Applies smoothing to `targetVertexIds` when provided, or the entire mesh otherwise.
 */
export function applySmoothToolToMesh(
  mesh: MeshData,
  options: SmoothToolOptions,
  targetVertexIds?: Set<number>
): MeshData {
  const iterations = Math.max(1, Math.min(20, Math.round(options.iterations)));
  const factor = Math.max(0, Math.min(1, options.factor));
  if (factor <= 0) return mesh;

  if (options.mode === 'laplacian') {
    return applyLaplacianSmoothToVertices(
      mesh,
      {
        enabled: true,
        lambdaFactor: factor * 1.2,
        lambdaBorder: factor * 0.6,
        iterations,
        preserveVolume: options.preserveVolume,
        normalized: true,
      },
      targetVertexIds
    );
  }

  // Standard (Uniform / Taubin fairing) supporting optional vertex subset
  const working = cloneMeshData(mesh);
  if (working.vertices.length === 0 || working.faces.length === 0) return working;

  const adjacency = new Map<number, Set<number>>();
  for (const v of working.vertices) adjacency.set(v.id, new Set());

  const edgeMap = getEdgeMap(working);
  const boundaryNeighbors = new Map<number, number[]>();
  for (const edge of edgeMap.values()) {
    adjacency.get(edge.a)?.add(edge.b);
    adjacency.get(edge.b)?.add(edge.a);
    if (edge.faceIds.length === 1) {
      if (!boundaryNeighbors.has(edge.a)) boundaryNeighbors.set(edge.a, []);
      if (!boundaryNeighbors.has(edge.b)) boundaryNeighbors.set(edge.b, []);
      boundaryNeighbors.get(edge.a)!.push(edge.b);
      boundaryNeighbors.get(edge.b)!.push(edge.a);
    }
  }

  const adjArrays = new Map<number, number[]>();
  for (const [vid, set] of adjacency.entries()) adjArrays.set(vid, Array.from(set));

  const positions = new Map<number, Vec3>();
  for (const v of working.vertices) positions.set(v.id, [v.pos[0], v.pos[1], v.pos[2]]);

  const maskedPass = (weight: number) => {
    const nextPositions = new Map<number, Vec3>();
    for (const [vid, pos] of positions.entries()) {
      if (targetVertexIds && !targetVertexIds.has(vid)) {
        nextPositions.set(vid, pos);
        continue;
      }
      const bNeigh = boundaryNeighbors.get(vid);
      const neigh = bNeigh && bNeigh.length >= 2 ? bNeigh : adjArrays.get(vid);
      if (!neigh || neigh.length === 0) {
        nextPositions.set(vid, pos);
        continue;
      }
      let ax = 0;
      let ay = 0;
      let az = 0;
      for (const nid of neigh) {
        const np = positions.get(nid)!;
        ax += np[0];
        ay += np[1];
        az += np[2];
      }
      const inv = 1 / neigh.length;
      nextPositions.set(vid, [
        pos[0] + (ax * inv - pos[0]) * weight,
        pos[1] + (ay * inv - pos[1]) * weight,
        pos[2] + (az * inv - pos[2]) * weight,
      ]);
    }
    for (const [vid, pos] of nextPositions.entries()) positions.set(vid, pos);
  };

  if (options.preserveVolume) {
    const lambda = factor * 0.6;
    const mu = -lambda * 1.03;
    for (let it = 0; it < iterations; it++) {
      maskedPass(lambda);
      maskedPass(mu);
    }
  } else {
    for (let it = 0; it < iterations; it++) {
      maskedPass(factor);
    }
  }

  for (const v of working.vertices) {
    v.pos = positions.get(v.id) ?? v.pos;
  }
  return working;
}

interface ShrinkwrapTriangle {
  ax: number;
  ay: number;
  az: number;
  bx: number;
  by: number;
  bz: number;
  cx: number;
  cy: number;
  cz: number;
  minX: number;
  minY: number;
  minZ: number;
  maxX: number;
  maxY: number;
  maxZ: number;
  idA: number;
  idB: number;
  idC: number;
  nx: number;
  ny: number;
  nz: number;
}

function normalizeVec3Safe(x: number, y: number, z: number): Vec3 {
  const len = Math.hypot(x, y, z);
  if (len < 1e-8) return [0, 1, 0];
  const inv = 1 / len;
  return [x * inv, y * inv, z * inv];
}

const INSIDE_RAY_DIRECTIONS: Vec3[] = [
  normalizeVec3Safe(0.812381, 0.331217, 0.479113),
  normalizeVec3Safe(-0.413719, 0.871243, -0.264197),
  normalizeVec3Safe(0.291847, -0.461923, -0.837183),
];

export interface ShrinkwrapSurface {
  triangles: ShrinkwrapTriangle[];
  vertNorms: Map<number, Vec3>;
  edgeNorms: Map<EdgeKey, Vec3>;
  closed: boolean;
  scale: number;
}

function isClosedTriangleSurface(mesh: MeshData): boolean {
  const edgeUse = new Map<EdgeKey, number>();
  for (const face of mesh.faces) {
    for (let i = 0; i < face.vertIds.length; i++) {
      const key = makeEdgeKey(face.vertIds[i], face.vertIds[(i + 1) % face.vertIds.length]);
      edgeUse.set(key, (edgeUse.get(key) ?? 0) + 1);
    }
  }
  return edgeUse.size > 0 && Array.from(edgeUse.values()).every((count) => count === 2);
}

function isPointInsideTriangleSurface(
  point: Vec3,
  triangles: ShrinkwrapTriangle[],
  rayDirection: Vec3
): boolean {
  const [dx, dy, dz] = rayDirection;
  let intersections = 0;
  const epsilon = 1e-9;

  for (const tri of triangles) {
    const e1x = tri.bx - tri.ax;
    const e1y = tri.by - tri.ay;
    const e1z = tri.bz - tri.az;
    const e2x = tri.cx - tri.ax;
    const e2y = tri.cy - tri.ay;
    const e2z = tri.cz - tri.az;
    const hx = dy * e2z - dz * e2y;
    const hy = dz * e2x - dx * e2z;
    const hz = dx * e2y - dy * e2x;
    const determinant = e1x * hx + e1y * hy + e1z * hz;
    if (Math.abs(determinant) < epsilon) continue;

    const invDet = 1 / determinant;
    const sx = point[0] - tri.ax;
    const sy = point[1] - tri.ay;
    const sz = point[2] - tri.az;
    const u = invDet * (sx * hx + sy * hy + sz * hz);
    if (u < -epsilon || u > 1 + epsilon) continue;

    const qx = sy * e1z - sz * e1y;
    const qy = sz * e1x - sx * e1z;
    const qz = sx * e1y - sy * e1x;
    const v = invDet * (dx * qx + dy * qy + dz * qz);
    if (v < -epsilon || u + v > 1 + epsilon) continue;

    const distance = invDet * (e2x * qx + e2y * qy + e2z * qz);
    if (distance > epsilon) intersections++;
  }
  return intersections % 2 === 1;
}

function isPointInsideTriangleSurfaceRobust(
  point: Vec3,
  triangles: ShrinkwrapTriangle[]
): boolean {
  const v0 = isPointInsideTriangleSurface(point, triangles, INSIDE_RAY_DIRECTIONS[0]);
  const v1 = isPointInsideTriangleSurface(point, triangles, INSIDE_RAY_DIRECTIONS[1]);
  if (v0 === v1) return v0;
  return isPointInsideTriangleSurface(point, triangles, INSIDE_RAY_DIRECTIONS[2]);
}

function resolveOutwardNormal(
  point: Vec3,
  normal: Vec3,
  triangles: ShrinkwrapTriangle[],
  closedSurface: boolean,
  scale: number
): Vec3 {
  if (!closedSurface) return normal;
  const epsilon = Math.max(1e-7, scale * 1e-5);
  const plus: Vec3 = [
    point[0] + normal[0] * epsilon,
    point[1] + normal[1] * epsilon,
    point[2] + normal[2] * epsilon,
  ];
  const minus: Vec3 = [
    point[0] - normal[0] * epsilon,
    point[1] - normal[1] * epsilon,
    point[2] - normal[2] * epsilon,
  ];
  const plusInside = isPointInsideTriangleSurfaceRobust(plus, triangles);
  const minusInside = isPointInsideTriangleSurfaceRobust(minus, triangles);
  return plusInside && !minusInside
    ? [-normal[0], -normal[1], -normal[2]]
    : normal;
}

export function buildShrinkwrapSurface(
  targetMesh: MeshData | null | undefined
): ShrinkwrapSurface | null {
  if (!targetMesh || targetMesh.faces.length === 0) return null;

  const targetVerts = getVertMap(targetMesh);
  const triangles: ShrinkwrapTriangle[] = [];
  const vertNormAccum = new Map<number, [number, number, number]>();
  const edgeNormAccum = new Map<EdgeKey, [number, number, number]>();

  const addAccum = <K,>(
    map: Map<K, [number, number, number]>,
    key: K,
    nx: number,
    ny: number,
    nz: number
  ) => {
    const existing = map.get(key);
    if (existing) {
      existing[0] += nx;
      existing[1] += ny;
      existing[2] += nz;
    } else {
      map.set(key, [nx, ny, nz]);
    }
  };

  let scale = 1;
  for (const face of targetMesh.faces) {
    const ids = face.vertIds;
    if (ids.length < 3) continue;
    for (let i = 1; i < ids.length - 1; i++) {
      const idA = ids[0];
      const idB = ids[i];
      const idC = ids[i + 1];
      const vA = targetVerts.get(idA);
      const vB = targetVerts.get(idB);
      const vC = targetVerts.get(idC);
      if (!vA || !vB || !vC) continue;

      const ax = vA.pos[0];
      const ay = vA.pos[1];
      const az = vA.pos[2];
      const bx = vB.pos[0];
      const by = vB.pos[1];
      const bz = vB.pos[2];
      const cx = vC.pos[0];
      const cy = vC.pos[1];
      const cz = vC.pos[2];

      const abx = bx - ax;
      const aby = by - ay;
      const abz = bz - az;
      const acx = cx - ax;
      const acy = cy - ay;
      const acz = cz - az;
      const crx = aby * acz - abz * acy;
      const cry = abz * acx - abx * acz;
      const crz = abx * acy - aby * acx;
      const crLen = Math.hypot(crx, cry, crz);
      if (crLen < 1e-8) continue;

      const nx = crx / crLen;
      const ny = cry / crLen;
      const nz = crz / crLen;

      // Angle-weighted vertex pseudo-normals (Baerentzen-Aanaes)
      const [uabx, uaby, uabz] = normalizeVec3Safe(abx, aby, abz);
      const [uacx, uacy, uacz] = normalizeVec3Safe(acx, acy, acz);
      const [ubcx, ubcy, ubcz] = normalizeVec3Safe(cx - bx, cy - by, cz - bz);

      const angleA = Math.acos(
        Math.max(-1, Math.min(1, uabx * uacx + uaby * uacy + uabz * uacz))
      );
      const angleB = Math.acos(
        Math.max(-1, Math.min(1, -uabx * ubcx - uaby * ubcy - uabz * ubcz))
      );
      const angleC = Math.max(0, Math.PI - angleA - angleB);

      addAccum(vertNormAccum, idA, nx * angleA, ny * angleA, nz * angleA);
      addAccum(vertNormAccum, idB, nx * angleB, ny * angleB, nz * angleB);
      addAccum(vertNormAccum, idC, nx * angleC, ny * angleC, nz * angleC);

      addAccum(edgeNormAccum, makeEdgeKey(idA, idB), nx, ny, nz);
      addAccum(edgeNormAccum, makeEdgeKey(idB, idC), nx, ny, nz);
      addAccum(edgeNormAccum, makeEdgeKey(idC, idA), nx, ny, nz);

      const minX = Math.min(ax, bx, cx);
      const minY = Math.min(ay, by, cy);
      const minZ = Math.min(az, bz, cz);
      const maxX = Math.max(ax, bx, cx);
      const maxY = Math.max(ay, by, cy);
      const maxZ = Math.max(az, bz, cz);
      scale = Math.max(scale, maxX - minX, maxY - minY, maxZ - minZ);

      triangles.push({
        ax,
        ay,
        az,
        bx,
        by,
        bz,
        cx,
        cy,
        cz,
        minX,
        minY,
        minZ,
        maxX,
        maxY,
        maxZ,
        idA,
        idB,
        idC,
        nx,
        ny,
        nz,
      });
    }
  }

  if (triangles.length === 0) return null;

  const vertNorms = new Map<number, Vec3>();
  for (const [vid, acc] of vertNormAccum.entries()) {
    vertNorms.set(vid, normalizeVec3Safe(acc[0], acc[1], acc[2]));
  }
  const edgeNorms = new Map<EdgeKey, Vec3>();
  for (const [ek, acc] of edgeNormAccum.entries()) {
    edgeNorms.set(ek, normalizeVec3Safe(acc[0], acc[1], acc[2]));
  }

  return {
    triangles,
    vertNorms,
    edgeNorms,
    closed: isClosedTriangleSurface(targetMesh),
    scale,
  };
}

interface ClosestSurfaceHit {
  qx: number;
  qy: number;
  qz: number;
  nx: number;
  ny: number;
  nz: number;
  distSq: number;
}

function findClosestPointOnSurface(
  px: number,
  py: number,
  pz: number,
  surface: ShrinkwrapSurface
): ClosestSurfaceHit | null {
  const { triangles, vertNorms, edgeNorms } = surface;
  let bestDistSq = Infinity;
  let bestQx = px;
  let bestQy = py;
  let bestQz = pz;
  let bestNx = 0;
  let bestNy = 1;
  let bestNz = 0;

  for (let tIdx = 0; tIdx < triangles.length; tIdx++) {
    const tri = triangles[tIdx];

    // Fast AABB squared-distance rejection
    const dxBox = px < tri.minX ? tri.minX - px : px > tri.maxX ? px - tri.maxX : 0;
    const dyBox = py < tri.minY ? tri.minY - py : py > tri.maxY ? py - tri.maxY : 0;
    const dzBox = pz < tri.minZ ? tri.minZ - pz : pz > tri.maxZ ? pz - tri.maxZ : 0;
    if (dxBox * dxBox + dyBox * dyBox + dzBox * dzBox >= bestDistSq) {
      continue;
    }

    const abx = tri.bx - tri.ax;
    const aby = tri.by - tri.ay;
    const abz = tri.bz - tri.az;
    const acx = tri.cx - tri.ax;
    const acy = tri.cy - tri.ay;
    const acz = tri.cz - tri.az;

    // Closest point on triangle (Ericson Voronoi region test)
    const apx = px - tri.ax;
    const apy = py - tri.ay;
    const apz = pz - tri.az;
    const d1 = abx * apx + aby * apy + abz * apz;
    const d2 = acx * apx + acy * apy + acz * apz;

    let qx: number;
    let qy: number;
    let qz: number;
    let pNorm: Vec3 | undefined;

    if (d1 <= 0 && d2 <= 0) {
      qx = tri.ax;
      qy = tri.ay;
      qz = tri.az;
      pNorm = vertNorms.get(tri.idA);
    } else {
      const bpx = px - tri.bx;
      const bpy = py - tri.by;
      const bpz = pz - tri.bz;
      const d3 = abx * bpx + aby * bpy + abz * bpz;
      const d4 = acx * bpx + acy * bpy + acz * bpz;

      if (d3 >= 0 && d4 <= d3) {
        qx = tri.bx;
        qy = tri.by;
        qz = tri.bz;
        pNorm = vertNorms.get(tri.idB);
      } else {
        const vc = d1 * d4 - d3 * d2;
        if (vc <= 0 && d1 >= 0 && d3 <= 0) {
          const v = d1 / (d1 - d3);
          qx = tri.ax + v * abx;
          qy = tri.ay + v * aby;
          qz = tri.az + v * abz;
          pNorm = edgeNorms.get(makeEdgeKey(tri.idA, tri.idB));
        } else {
          const cpx = px - tri.cx;
          const cpy = py - tri.cy;
          const cpz = pz - tri.cz;
          const d5 = abx * cpx + aby * cpy + abz * cpz;
          const d6 = acx * cpx + acy * cpy + acz * cpz;

          if (d6 >= 0 && d5 <= d6) {
            qx = tri.cx;
            qy = tri.cy;
            qz = tri.cz;
            pNorm = vertNorms.get(tri.idC);
          } else {
            const vb = d5 * d2 - d1 * d6;
            if (vb <= 0 && d2 >= 0 && d6 <= 0) {
              const w = d2 / (d2 - d6);
              qx = tri.ax + w * acx;
              qy = tri.ay + w * acy;
              qz = tri.az + w * acz;
              pNorm = edgeNorms.get(makeEdgeKey(tri.idC, tri.idA));
            } else {
              const va = d3 * d6 - d5 * d4;
              if (va <= 0 && d4 - d3 >= 0 && d5 - d6 >= 0) {
                const w = (d4 - d3) / (d4 - d3 + (d5 - d6));
                qx = tri.bx + w * (tri.cx - tri.bx);
                qy = tri.by + w * (tri.cy - tri.by);
                qz = tri.bz + w * (tri.cz - tri.bz);
                pNorm = edgeNorms.get(makeEdgeKey(tri.idB, tri.idC));
              } else {
                const denom = 1 / (va + vb + vc);
                const v = vb * denom;
                const w = vc * denom;
                qx = tri.ax + abx * v + acx * w;
                qy = tri.ay + aby * v + acy * w;
                qz = tri.az + abz * v + acz * w;
                pNorm = [tri.nx, tri.ny, tri.nz];
              }
            }
          }
        }
      }
    }

    const dx = px - qx;
    const dy = py - qy;
    const dz = pz - qz;
    const distSq = dx * dx + dy * dy + dz * dz;
    if (distSq < bestDistSq) {
      bestDistSq = distSq;
      bestQx = qx;
      bestQy = qy;
      bestQz = qz;
      const resolved = pNorm ?? [tri.nx, tri.ny, tri.nz];
      bestNx = resolved[0];
      bestNy = resolved[1];
      bestNz = resolved[2];
    }
  }

  if (bestDistSq === Infinity) return null;
  const n = normalizeVec3Safe(bestNx, bestNy, bestNz);
  return {
    qx: bestQx,
    qy: bestQy,
    qz: bestQz,
    nx: n[0],
    ny: n[1],
    nz: n[2],
    distSq: bestDistSq,
  };
}

function raySegmentIntersectSurface(
  from: Vec3,
  to: Vec3,
  surface: ShrinkwrapSurface
): { t: number; hitPos: Vec3; normal: Vec3 } | null {
  const dx = to[0] - from[0];
  const dy = to[1] - from[1];
  const dz = to[2] - from[2];
  const segLenSq = dx * dx + dy * dy + dz * dz;
  if (segLenSq < 1e-12) return null;

  const eps = 1e-7;
  let bestT = Infinity;
  let bestTri: ShrinkwrapTriangle | null = null;

  for (let i = 0; i < surface.triangles.length; i++) {
    const tri = surface.triangles[i];
    const e1x = tri.bx - tri.ax;
    const e1y = tri.by - tri.ay;
    const e1z = tri.bz - tri.az;
    const e2x = tri.cx - tri.ax;
    const e2y = tri.cy - tri.ay;
    const e2z = tri.cz - tri.az;
    const hx = dy * e2z - dz * e2y;
    const hy = dz * e2x - dx * e2z;
    const hz = dx * e2y - dy * e2x;
    const det = e1x * hx + e1y * hy + e1z * hz;
    if (Math.abs(det) < 1e-10) continue;

    const invDet = 1 / det;
    const sx = from[0] - tri.ax;
    const sy = from[1] - tri.ay;
    const sz = from[2] - tri.az;
    const u = invDet * (sx * hx + sy * hy + sz * hz);
    if (u < -eps || u > 1 + eps) continue;

    const qx = sy * e1z - sz * e1y;
    const qy = sz * e1x - sx * e1z;
    const qz = sx * e1y - sy * e1x;
    const v = invDet * (dx * qx + dy * qy + dz * qz);
    if (v < -eps || u + v > 1 + eps) continue;

    const t = invDet * (e2x * qx + e2y * qy + e2z * qz);
    if (t >= -eps && t <= 1 + eps && t < bestT) {
      bestT = Math.max(0, Math.min(1, t));
      bestTri = tri;
    }
  }

  if (!bestTri) return null;
  const hitPos: Vec3 = [
    from[0] + dx * bestT,
    from[1] + dy * bestT,
    from[2] + dz * bestT,
  ];
  const outward = resolveOutwardNormal(
    hitPos,
    normalizeVec3Safe(bestTri.nx, bestTri.ny, bestTri.nz),
    surface.triangles,
    surface.closed,
    surface.scale
  );
  // Only block rays moving from outside toward inside (opposite the outward normal)
  if (dx * outward[0] + dy * outward[1] + dz * outward[2] > 1e-6) {
    return null;
  }
  return { t: bestT, hitPos, normal: outward };
}

/**
 * Prevents a moving vertex from penetrating or tunneling through a Shrinkwrap
 * target surface in `outside` mode. When a drag crosses from outside to inside,
 * it stops at the entry face and slides tangentially so it never jumps to the
 * opposite side of the target mesh.
 */
export function clampVertexShrinkwrapOutside(
  beforePos: Vec3,
  candidatePos: Vec3,
  surface: ShrinkwrapSurface | null | undefined,
  offset: number
): Vec3 {
  if (!surface) return candidatePos;
  const clearance = Math.max(0, Number.isFinite(offset) ? offset : 0);

  // 1. Check segment entry crossing first so fast drags cannot jump to the far side
  const entry = raySegmentIntersectSurface(beforePos, candidatePos, surface);
  if (entry) {
    const n = entry.normal;
    const rx = candidatePos[0] - entry.hitPos[0];
    const ry = candidatePos[1] - entry.hitPos[1];
    const rz = candidatePos[2] - entry.hitPos[2];
    const rDotN = rx * n[0] + ry * n[1] + rz * n[2];
    const slid: Vec3 = [
      entry.hitPos[0] + (rx - rDotN * n[0]) + n[0] * clearance,
      entry.hitPos[1] + (ry - rDotN * n[1]) + n[1] * clearance,
      entry.hitPos[2] + (rz - rDotN * n[2]) + n[2] * clearance,
    ];
    const slidInside = surface.closed
      ? isPointInsideTriangleSurfaceRobust(slid, surface.triangles)
      : false;
    if (!slidInside) {
      const slidClosest = findClosestPointOnSurface(slid[0], slid[1], slid[2], surface);
      if (
        !slidClosest ||
        slidClosest.distSq >= Math.max(0, clearance - 1e-4) * Math.max(0, clearance - 1e-4)
      ) {
        return slid;
      }
    }
    return [
      entry.hitPos[0] + n[0] * clearance,
      entry.hitPos[1] + n[1] * clearance,
      entry.hitPos[2] + n[2] * clearance,
    ];
  }

  // 2. Fallback for vertices already inside or entering the offset shell smoothly
  const closest = findClosestPointOnSurface(
    candidatePos[0],
    candidatePos[1],
    candidatePos[2],
    surface
  );
  if (!closest) return candidatePos;

  const outward = resolveOutwardNormal(
    [closest.qx, closest.qy, closest.qz],
    [closest.nx, closest.ny, closest.nz],
    surface.triangles,
    surface.closed,
    surface.scale
  );
  const isInside = surface.closed
    ? isPointInsideTriangleSurfaceRobust(candidatePos, surface.triangles)
    : (candidatePos[0] - closest.qx) * outward[0] +
        (candidatePos[1] - closest.qy) * outward[1] +
        (candidatePos[2] - closest.qz) * outward[2] < 0;

  if (isInside || closest.distSq < clearance * clearance) {
    return [
      closest.qx + outward[0] * clearance,
      closest.qy + outward[1] * clearance,
      closest.qz + outward[2] * clearance,
    ];
  }
  return candidatePos;
}

export function applyShrinkwrapModifier(
  mesh: MeshData,
  targetMesh: MeshData | null | undefined,
  config?: ShrinkwrapModifierConfig
): MeshData {
  if (!config || !config.enabled || !targetMesh || targetMesh.faces.length === 0) {
    return mesh;
  }

  const surface = buildShrinkwrapSurface(targetMesh);
  if (!surface) return mesh;

  const working = cloneMeshData(mesh);
  const offset = Number.isFinite(config.offset) ? config.offset : 0;

  for (const vert of working.vertices) {
    const px = vert.pos[0];
    const py = vert.pos[1];
    const pz = vert.pos[2];

    const best = findClosestPointOnSurface(px, py, pz, surface);
    if (!best) continue;

    if (config.mode === 'outside') {
      const outwardNormal = resolveOutwardNormal(
        [best.qx, best.qy, best.qz],
        [best.nx, best.ny, best.nz],
        surface.triangles,
        surface.closed,
        surface.scale
      );
      const isInside = surface.closed
        ? isPointInsideTriangleSurfaceRobust([px, py, pz], surface.triangles)
        : (px - best.qx) * outwardNormal[0] +
            (py - best.qy) * outwardNormal[1] +
            (pz - best.qz) * outwardNormal[2] < 0;
      const clearance = Math.max(0, offset);

      // Outside mode is a one-sided collision constraint: vertices outside the
      // clearance shell remain untouched; vertices inside or too close are pushed out.
      if (isInside || best.distSq < clearance * clearance) {
        vert.pos = [
          best.qx + outwardNormal[0] * clearance,
          best.qy + outwardNormal[1] * clearance,
          best.qz + outwardNormal[2] * clearance,
        ];
      }
    } else if (config.mode === 'outsideSurface') {
      const outwardNormal = resolveOutwardNormal(
        [best.qx, best.qy, best.qz],
        [best.nx, best.ny, best.nz],
        surface.triangles,
        surface.closed,
        surface.scale
      );
      const d = Math.abs(offset);
      vert.pos = [
        best.qx + outwardNormal[0] * d,
        best.qy + outwardNormal[1] * d,
        best.qz + outwardNormal[2] * d,
      ];
    } else {
      // 'onSurface'
      vert.pos = [
        best.qx + best.nx * offset,
        best.qy + best.ny * offset,
        best.qz + best.nz * offset,
      ];
    }
  }

  return working;
}


/** Deterministic smooth value noise for real-time procedural displacement. */
function displaceHash(x: number, y: number, z: number): number {
  const n = Math.sin(x * 127.1 + y * 311.7 + z * 74.7) * 43758.5453123;
  return n - Math.floor(n);
}
function smoothNoise(x: number, y: number, z: number): number {
  const ix = Math.floor(x), iy = Math.floor(y), iz = Math.floor(z);
  const fx0 = x - ix, fy0 = y - iy, fz0 = z - iz;
  const fx = fx0 * fx0 * (3 - 2 * fx0), fy = fy0 * fy0 * (3 - 2 * fy0), fz = fz0 * fz0 * (3 - 2 * fz0);
  const c000 = displaceHash(ix, iy, iz), c100 = displaceHash(ix + 1, iy, iz);
  const c010 = displaceHash(ix, iy + 1, iz), c110 = displaceHash(ix + 1, iy + 1, iz);
  const c001 = displaceHash(ix, iy, iz + 1), c101 = displaceHash(ix + 1, iy, iz + 1);
  const c011 = displaceHash(ix, iy + 1, iz + 1), c111 = displaceHash(ix + 1, iy + 1, iz + 1);
  const x00 = c000 + (c100 - c000) * fx, x10 = c010 + (c110 - c010) * fx;
  const x01 = c001 + (c101 - c001) * fx, x11 = c011 + (c111 - c011) * fx;
  const y0 = x00 + (x10 - x00) * fy, y1 = x01 + (x11 - x01) * fy;
  return y0 + (y1 - y0) * fz;
}
const displaceHeightMapCache = new Map<string, Uint8Array>();
function getDisplaceHeightPixels(data: string, expectedSize: number): Uint8Array | null {
  const cached = displaceHeightMapCache.get(data);
  if (cached) return cached;
  try {
    const binary = atob(data);
    const pixels = new Uint8Array(Math.min(binary.length, expectedSize));
    for (let i = 0; i < pixels.length; i++) pixels[i] = binary.charCodeAt(i);
    if (pixels.length !== expectedSize) return null;
    if (displaceHeightMapCache.size > 4) displaceHeightMapCache.clear();
    displaceHeightMapCache.set(data, pixels);
    return pixels;
  } catch { return null; }
}
function sampleHeightMap(
  u: number, v: number, config: DisplaceModifierConfig, pixels: Uint8Array
): number {
  const width = Math.max(1, config.heightMapWidth ?? 1);
  const height = Math.max(1, config.heightMapHeight ?? 1);
  const wrap = (n: number) => config.extension === 'repeat' ? ((n % 1) + 1) % 1 : Math.max(0, Math.min(1, n));
  const x = wrap(u) * (width - 1), y = (1 - wrap(v)) * (height - 1);
  const x0 = Math.floor(x), y0 = Math.floor(y), x1 = Math.min(width - 1, x0 + 1), y1 = Math.min(height - 1, y0 + 1);
  const fx = x - x0, fy = y - y0;
  const a = pixels[y0 * width + x0] / 255, b = pixels[y0 * width + x1] / 255;
  const c = pixels[y1 * width + x0] / 255, d = pixels[y1 * width + x1] / 255;
  return (a + (b - a) * fx) * (1 - fy) + (c + (d - c) * fx) * fy;
}
function sampleDisplaceTexture(pos: Vec3, config: DisplaceModifierConfig): number {
  const scale = Math.max(0.001, config.scale);
  if (config.textureType === 'wave') {
    return 0.5 + 0.5 * Math.sin((pos[0] + pos[1] * 0.37 + pos[2] * 0.19) * scale * Math.PI * 2);
  }
  let amplitude = 0.5, frequency = scale, total = 0, weight = 0;
  const octaves = Math.max(1, Math.min(6, Math.round(config.detail)));
  for (let i = 0; i < octaves; i++) {
    total += smoothNoise(pos[0] * frequency, pos[1] * frequency, pos[2] * frequency) * amplitude;
    weight += amplitude; amplitude *= 0.5; frequency *= 2;
  }
  const noise = weight > 0 ? total / weight : 0.5;
  return config.textureType === 'clouds' ? Math.min(1, Math.max(0, Math.abs(noise - 0.5) * 2)) : noise;
}

export function applyDisplaceModifier(mesh: MeshData, config?: DisplaceModifierConfig): MeshData {
  if (!config?.enabled || Math.abs(config.strength) < 1e-8 || mesh.vertices.length === 0) return mesh;
  const working = cloneMeshData(mesh);
  const vertMap = getVertMap(working);
  const normals = new Map<number, Vec3>();
  for (const vertex of working.vertices) normals.set(vertex.id, [0, 0, 0]);
  for (const face of working.faces) {
    if (face.vertIds.length < 3) continue;
    const a = vertMap.get(face.vertIds[0])?.pos;
    if (!a) continue;
    for (let i = 1; i < face.vertIds.length - 1; i++) {
      const b = vertMap.get(face.vertIds[i])?.pos, c = vertMap.get(face.vertIds[i + 1])?.pos;
      if (!b || !c) continue;
      const abx=b[0]-a[0], aby=b[1]-a[1], abz=b[2]-a[2];
      const acx=c[0]-a[0], acy=c[1]-a[1], acz=c[2]-a[2];
      const n: Vec3 = [aby*acz-abz*acy, abz*acx-abx*acz, abx*acy-aby*acx];
      for (const id of [face.vertIds[0], face.vertIds[i], face.vertIds[i+1]]) {
        const acc = normals.get(id);
        if (acc) { acc[0]+=n[0]; acc[1]+=n[1]; acc[2]+=n[2]; }
      }
    }
  }
  const midlevel = Math.max(0, Math.min(1, config.midlevel));
  const mapWidth = Math.max(1, config.heightMapWidth ?? 1);
  const mapHeight = Math.max(1, config.heightMapHeight ?? 1);
  const heightPixels = config.heightMapData
    ? getDisplaceHeightPixels(config.heightMapData, mapWidth * mapHeight)
    : null;
  const bounds = working.vertices.reduce((acc, vertex) => ({
    min: [Math.min(acc.min[0], vertex.pos[0]), Math.min(acc.min[1], vertex.pos[1]), Math.min(acc.min[2], vertex.pos[2])] as Vec3,
    max: [Math.max(acc.max[0], vertex.pos[0]), Math.max(acc.max[1], vertex.pos[1]), Math.max(acc.max[2], vertex.pos[2])] as Vec3,
  }), { min: [...working.vertices[0].pos] as Vec3, max: [...working.vertices[0].pos] as Vec3 });
  const uvByVertex = new Map<number, [number, number]>();
  const uvCounts = new Map<number, number>();
  for (const face of working.faces) {
    if (!face.uvs || face.uvs.length !== face.vertIds.length) continue;
    face.vertIds.forEach((id, index) => {
      const uv = face.uvs![index];
      const sum = uvByVertex.get(id) ?? [0, 0];
      uvByVertex.set(id, [sum[0] + uv[0], sum[1] + uv[1]]);
      uvCounts.set(id, (uvCounts.get(id) ?? 0) + 1);
    });
  }
  for (const vertex of working.vertices) {
    let sample = sampleDisplaceTexture(vertex.pos, config);
    if (heightPixels) {
      let u: number, v: number;
      const uv = uvByVertex.get(vertex.id);
      if (config.mapping !== 'generated' && uv && (uvCounts.get(vertex.id) ?? 0) > 0) {
        const count = uvCounts.get(vertex.id)!;
        u = uv[0] / count; v = uv[1] / count;
      } else {
        u = (vertex.pos[0] - bounds.min[0]) / Math.max(1e-8, bounds.max[0] - bounds.min[0]);
        v = (vertex.pos[1] - bounds.min[1]) / Math.max(1e-8, bounds.max[1] - bounds.min[1]);
      }
      sample = sampleHeightMap(u, v, config, heightPixels);
    }
    const amount = (sample - midlevel) * config.strength;
    const n = normals.get(vertex.id) ?? [0, 1, 0];
    const direction: Vec3 = config.direction === 'normal'
      ? normalizeVec3Safe(n[0], n[1], n[2])
      : config.direction === 'x' ? [1, 0, 0] : config.direction === 'y' ? [0, 1, 0] : [0, 0, 1];
    vertex.pos = [
      vertex.pos[0] + direction[0] * amount,
      vertex.pos[1] + direction[1] * amount,
      vertex.pos[2] + direction[2] * amount,
    ];
  }
  return working;
}

export interface EvaluatedModifierStack {
  mesh: MeshData;
  preArmatureMesh: MeshData;
  mirrorEval: MirrorEvalResult | null;
  shrinkwrapCageMesh: MeshData | null;
  shrinkwrapTargetMesh: MeshData | null;
  previewCurves: PreviewCurveEntry[];
  hasMirror: boolean;
  hasGeometryNodes: boolean;
  hasSubdivide: boolean;
  hasSmooth: boolean;
  hasLaplacianSmooth: boolean;
  hasShrinkwrap: boolean;
  hasDisplace: boolean;
  hasCurve: boolean;
  hasArmature: boolean;
  armatureId: string | null;
  hasPostMirrorModifiers: boolean;
}

export function evaluateObjectModifiers(
  obj: SceneObject,
  allObjects?: SceneObject[],
  visitedIds?: Set<string>,
  armatures?: ArmatureData[]
): EvaluatedModifierStack {
  const hasMirror = Boolean(
    obj.mirror.enabled && (obj.mirror.axisX || obj.mirror.axisY || obj.mirror.axisZ)
  );
  const objOrigin = getObjectOrigin(obj);
  const mirrorEval = hasMirror
    ? applyMirrorModifierWithOrigins(obj.mesh, obj.mirror, objOrigin)
    : null;

  const cageBaseMesh = mirrorEval ? mirrorEval.mesh : obj.mesh;
  let currentMesh = cageBaseMesh;

  const geoModCfg = getGeometryNodesModifierConfig(obj);
  let hasGeometryNodes = false;
  let previewCurves: PreviewCurveEntry[] = [];
  if (geoModCfg.enabled && obj.geometryNodes && obj.geometryNodes.length > 0) {
    const geoRes = applyGeometryNodesModifierDetailed(
      currentMesh,
      obj.geometryNodes,
      obj.geometryLinks,
      obj.geometryOutputRole ?? 'primary',
      objOrigin,
      geoModCfg.baseOrigin,
      obj.faceGroups
    );
    previewCurves = geoRes.previewCurves;
    if (geoRes.mesh) {
      currentMesh = geoRes.mesh;
      hasGeometryNodes = true;
    }
  }

  const subCfg = getSubdivideConfig(obj);
  const hasSubdivide = subCfg.enabled && subCfg.levels > 0;
  if (hasSubdivide) {
    const creaseWeights = getCreaseEdgeWeights(obj.edgeGroups);
    currentMesh = applySubdivideModifier(currentMesh, subCfg, creaseWeights);
  }

  const smoothCfg = getSmoothModifierConfig(obj);
  const hasSmooth = smoothCfg.enabled && smoothCfg.iterations > 0 && smoothCfg.factor > 0;
  if (hasSmooth) {
    currentMesh = applySmoothModifier(currentMesh, smoothCfg);
  }

  const laplacianCfg = getLaplacianSmoothConfig(obj);
  const hasLaplacianSmooth =
    laplacianCfg.enabled &&
    laplacianCfg.iterations > 0 &&
    (laplacianCfg.lambdaFactor > 0 || laplacianCfg.lambdaBorder > 0);
  if (hasLaplacianSmooth) {
    currentMesh = applyLaplacianSmoothModifier(currentMesh, laplacianCfg);
  }

  const shrinkCfg = getShrinkwrapConfig(obj);
  let hasShrinkwrap = false;
  let shrinkwrapCageMesh: MeshData | null = null;
  let shrinkwrapTargetMesh: MeshData | null = null;
  if (
    shrinkCfg.enabled &&
    shrinkCfg.targetObjectId &&
    shrinkCfg.targetObjectId !== obj.id &&
    allObjects
  ) {
    const visited = visitedIds ?? new Set<string>([obj.id]);
    if (!visited.has(shrinkCfg.targetObjectId)) {
      const targetObj = allObjects.find((o) => o.id === shrinkCfg.targetObjectId);
      if (targetObj) {
        const nextVisited = new Set(visited);
        nextVisited.add(targetObj.id);
        const targetEval = evaluateObjectModifiers(targetObj, allObjects, nextVisited, armatures);
        shrinkwrapTargetMesh = targetEval.mesh;
        currentMesh = applyShrinkwrapModifier(currentMesh, targetEval.mesh, shrinkCfg);
        shrinkwrapCageMesh =
          hasGeometryNodes || hasSubdivide || hasSmooth || hasLaplacianSmooth
            ? applyShrinkwrapModifier(cageBaseMesh, targetEval.mesh, shrinkCfg)
            : currentMesh;
        hasShrinkwrap = true;
      }
    }
  }

  const displaceCfg = getDisplaceConfig(obj);
  const hasDisplace = displaceCfg.enabled;
  if (hasDisplace) currentMesh = applyDisplaceModifier(currentMesh, displaceCfg);

  const curveCfg = getCurveModifierConfig(obj);
  let hasCurve = false;
  if (
    curveCfg.enabled &&
    curveCfg.curveObjectId &&
    curveCfg.curveObjectId !== obj.id &&
    allObjects
  ) {
    const curveObj = allObjects.find((o) => o.id === curveCfg.curveObjectId);
    if (curveObj && curveObj.objectType === 'curve' && curveObj.curveData && curveObj.curveData.points.length >= 2) {
      currentMesh = applyCurveModifier(currentMesh, curveObj, curveCfg, objOrigin);
      hasCurve = true;
    }
  }

  if (obj.curveSkinBinding?.bendToCurve && allObjects) {
    const skinParent = allObjects.find((o) => o.id === obj.curveSkinBinding!.curveSkinId);
    if (skinParent && skinParent.objectType === 'curveSkin' && skinParent.curveSkinData) {
      currentMesh = applyCurveSkinBendModifier(currentMesh, skinParent, obj.curveSkinBinding);
      hasCurve = true;
    }
  }

  const preArmatureMesh = currentMesh;
  const armCfg = getArmatureModifierConfig(obj);
  let hasArmature = false;
  let armatureId: string | null = null;
  if (armCfg.enabled && armCfg.armatureId && armatures) {
    const targetArm = armatures.find((a) => a.id === armCfg.armatureId);
    if (targetArm && targetArm.bones.length > 0) {
      currentMesh = applyArmatureModifier(currentMesh, targetArm, armCfg);
      hasArmature = true;
      armatureId = targetArm.id;
    }
  }

  return {
    mesh: currentMesh,
    preArmatureMesh,
    mirrorEval,
    shrinkwrapCageMesh,
    shrinkwrapTargetMesh,
    previewCurves,
    hasMirror,
    hasGeometryNodes,
    hasSubdivide,
    hasSmooth,
    hasLaplacianSmooth,
    hasShrinkwrap,
    hasDisplace,
    hasCurve,
    hasArmature,
    armatureId,
    hasPostMirrorModifiers:
      hasGeometryNodes ||
      hasSubdivide ||
      hasSmooth ||
      hasLaplacianSmooth ||
      hasShrinkwrap ||
      hasDisplace ||
      hasCurve ||
      hasArmature,
  };
}
