import { cloneMeshData, makeEdgeKey } from './primitives';
import { EdgeKey, MeshData, MeshFace, MeshVertex, Vec3 } from './types';
import { getEdgeMap, getVertMap, computeFaceNormal, normalizeVec } from './meshOps';

const mix = (a: Vec3, b: Vec3, t: number): Vec3 => [
  a[0] + (b[0] - a[0]) * t,
  a[1] + (b[1] - a[1]) * t,
  a[2] + (b[2] - a[2]) * t,
];

const add3 = (a: Vec3, b: Vec3): Vec3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const sub3 = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const scale3 = (a: Vec3, s: number): Vec3 => [a[0] * s, a[1] * s, a[2] * s];
const len3 = (a: Vec3): number => Math.hypot(a[0], a[1], a[2]);
const dot3 = (a: Vec3, b: Vec3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross3 = (a: Vec3, b: Vec3): Vec3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];

// Quadratic Bezier curve between p0 and p1 pulled gently toward control point `ctrl`
function quadBezier(p0: Vec3, ctrl: Vec3, p1: Vec3, t: number): Vec3 {
  const u = 1 - t;
  return [
    u * u * p0[0] + 2 * u * t * ctrl[0] + t * t * p1[0],
    u * u * p0[1] + 2 * u * t * ctrl[1] + t * t * p1[1],
    u * u * p0[2] + 2 * u * t * ctrl[2] + t * t * p1[2],
  ];
}

// Removes consecutive duplicate vertex IDs (including wrap-around).
function cleanCycle(ids: number[]): number[] {
  const out: number[] = [];
  for (const id of ids) {
    if (out.length === 0 || out[out.length - 1] !== id) {
      out.push(id);
    }
  }
  while (out.length > 1 && out[out.length - 1] === out[0]) {
    out.pop();
  }
  return out;
}

function orientPolygonOutward(
  ids: number[],
  vertById: Map<number, MeshVertex>,
  desiredNormal: Vec3
): number[] {
  if (ids.length < 3) return ids;
  // Newell normal for robust orientation on both convex and non-planar polygons
  let nx = 0;
  let ny = 0;
  let nz = 0;
  for (let i = 0; i < ids.length; i++) {
    const p0 = vertById.get(ids[i])?.pos;
    const p1 = vertById.get(ids[(i + 1) % ids.length])?.pos;
    if (!p0 || !p1) continue;
    nx += (p0[1] - p1[1]) * (p0[2] + p1[2]);
    ny += (p0[2] - p1[2]) * (p0[0] + p1[0]);
    nz += (p0[0] - p1[0]) * (p0[1] + p1[1]);
  }
  if (nx * desiredNormal[0] + ny * desiredNormal[1] + nz * desiredNormal[2] < 0) {
    return ids.slice().reverse();
  }
  return ids;
}

function getFaceEdgeInfoAt(
  face: MeshFace,
  v: number
): { prev: number; next: number; inKey: EdgeKey; outKey: EdgeKey } | null {
  const n = face.vertIds.length;
  const idx = face.vertIds.indexOf(v);
  if (idx === -1) return null;
  const prev = face.vertIds[(idx + n - 1) % n];
  const next = face.vertIds[(idx + 1) % n];
  return {
    prev,
    next,
    inKey: makeEdgeKey(prev, v),
    outKey: makeEdgeKey(v, next),
  };
}

interface FanEdge {
  edgeKey: EdgeKey;
  other: number;
}

interface VertexFan {
  isClosed: boolean;
  edges: FanEdge[];
  faces: number[];
}

function buildVertexFan(
  v: number,
  incidentFaceIds: number[],
  faceById: Map<number, MeshFace>,
  edgeMap: ReturnType<typeof getEdgeMap>
): VertexFan | null {
  if (incidentFaceIds.length === 0) return null;

  // Map each incident edge to the incident faces that contain it.
  const edgeToFaces = new Map<EdgeKey, number[]>();
  const faceEdges = new Map<number, [FanEdge, FanEdge]>();

  for (const fid of incidentFaceIds) {
    const face = faceById.get(fid);
    if (!face) continue;
    const info = getFaceEdgeInfoAt(face, v);
    if (!info) continue;
    const eIn: FanEdge = { edgeKey: info.inKey, other: info.prev };
    const eOut: FanEdge = { edgeKey: info.outKey, other: info.next };
    faceEdges.set(fid, [eIn, eOut]);

    for (const e of [eIn, eOut]) {
      const list = edgeToFaces.get(e.edgeKey) ?? [];
      if (!list.includes(fid)) list.push(fid);
      edgeToFaces.set(e.edgeKey, list);
    }
  }

  if (faceEdges.size === 0) return null;

  // Prefer starting at a boundary edge so open fans walk end-to-end.
  let startEdge: FanEdge | null = null;
  let startFaceId: number | null = null;
  for (const [fid, [eIn, eOut]] of faceEdges) {
    const inCount = (edgeMap.get(eIn.edgeKey)?.faceIds.length ?? 0);
    const outCount = (edgeMap.get(eOut.edgeKey)?.faceIds.length ?? 0);
    if (inCount === 1) {
      startEdge = eIn;
      startFaceId = fid;
      break;
    }
    if (outCount === 1) {
      startEdge = eOut;
      startFaceId = fid;
      break;
    }
  }

  if (!startEdge || startFaceId === null) {
    const first = faceEdges.entries().next().value as [number, [FanEdge, FanEdge]];
    startFaceId = first[0];
    startEdge = first[1][0];
  }

  const edges: FanEdge[] = [startEdge];
  const faces: number[] = [];
  const visitedFaces = new Set<number>();

  let curEdge = startEdge;
  let curFaceId: number | null = startFaceId;

  while (curFaceId !== null && !visitedFaces.has(curFaceId)) {
    visitedFaces.add(curFaceId);
    faces.push(curFaceId);
    const pair = faceEdges.get(curFaceId);
    if (!pair) break;
    const nextEdge = pair[0].edgeKey === curEdge.edgeKey ? pair[1] : pair[0];

    if (nextEdge.edgeKey === startEdge.edgeKey) {
      return { isClosed: true, edges, faces };
    }
    edges.push(nextEdge);

    const neighbors = (edgeToFaces.get(nextEdge.edgeKey) ?? []).filter(
      (fid) => fid !== curFaceId && !visitedFaces.has(fid)
    );
    curEdge = nextEdge;
    curFaceId = neighbors.length > 0 ? neighbors[0] : null;
  }

  const isClosed =
    edges.length === faces.length &&
    faces.length === incidentFaceIds.length &&
    (edgeToFaces.get(edges[0].edgeKey)?.length ?? 0) === 2;

  return { isClosed, edges, faces };
}

interface FanSector {
  startSelEdge: FanEdge | null;
  endSelEdge: FanEdge | null;
  faces: number[];
  internalEdges: FanEdge[];
}

function splitFanIntoSectors(fan: VertexFan, selected: Set<EdgeKey>): FanSector[] {
  const m = fan.faces.length;
  if (m === 0) return [];

  if (fan.isClosed) {
    const selIndices: number[] = [];
    for (let i = 0; i < fan.edges.length; i++) {
      if (selected.has(fan.edges[i].edgeKey)) selIndices.push(i);
    }
    if (selIndices.length === 0) return [];

    const sectors: FanSector[] = [];
    for (let s = 0; s < selIndices.length; s++) {
      const startIdx = selIndices[s];
      const endIdx = selIndices[(s + 1) % selIndices.length];
      const span =
        s === selIndices.length - 1 && selIndices.length === 1
          ? fan.edges.length
          : (endIdx - startIdx + fan.edges.length) % fan.edges.length;

      const sectorFaces: number[] = [];
      const internalEdges: FanEdge[] = [];
      for (let step = 0; step < span; step++) {
        const fi = (startIdx + step) % fan.faces.length;
        sectorFaces.push(fan.faces[fi]);
        if (step < span - 1) {
          const ei = (startIdx + step + 1) % fan.edges.length;
          internalEdges.push(fan.edges[ei]);
        }
      }
      sectors.push({
        startSelEdge: fan.edges[startIdx],
        endSelEdge: fan.edges[endIdx],
        faces: sectorFaces,
        internalEdges,
      });
    }
    return sectors;
  }

  // Open boundary fan
  const sectors: FanSector[] = [];
  let startSel: FanEdge | null = selected.has(fan.edges[0].edgeKey) ? fan.edges[0] : null;
  let curFaces: number[] = [];
  let curInternal: FanEdge[] = [];

  for (let i = 0; i < m; i++) {
    curFaces.push(fan.faces[i]);
    const rightEdge = fan.edges[i + 1];
    if (selected.has(rightEdge.edgeKey)) {
      sectors.push({
        startSelEdge: startSel,
        endSelEdge: rightEdge,
        faces: curFaces,
        internalEdges: curInternal,
      });
      startSel = rightEdge;
      curFaces = [];
      curInternal = [];
    } else if (i < m - 1) {
      curInternal.push(rightEdge);
    }
  }
  if (curFaces.length > 0) {
    sectors.push({
      startSelEdge: startSel,
      endSelEdge: null,
      faces: curFaces,
      internalEdges: curInternal,
    });
  }
  return sectors;
}

export function bevelEdgesFromMesh(
  mesh: MeshData,
  edgeKeys: EdgeKey[],
  amount: number,
  segments = 1
): MeshData {
  const edgeMap = getEdgeMap(mesh);
  const selected = new Set<EdgeKey>();
  for (const k of edgeKeys) {
    const info = edgeMap.get(k);
    // Only interior manifold edges (2 adjacent faces) can be cleanly beveled.
    if (info && info.faceIds.length === 2) {
      selected.add(k);
    }
  }
  const valid = Array.from(selected);
  if (!valid.length) return cloneMeshData(mesh);

  const source = cloneMeshData(mesh);
  const originalVerts = getVertMap(mesh);
  const vertById = getVertMap(source);
  const faceById = new Map<number, MeshFace>(mesh.faces.map((f) => [f.id, f]));

  const clamped = Math.max(0.005, Math.min(0.45, amount));
  const segmentCount = Math.max(1, Math.min(16, Math.round(segments)));

  // Uniform world-space bevel distance based on the average length of selected edges
  let totalLen = 0;
  for (const k of valid) {
    const [a, b] = k.split(':').map(Number);
    const pa = originalVerts.get(a)?.pos;
    const pb = originalVerts.get(b)?.pos;
    if (pa && pb) totalLen += len3(sub3(pb, pa));
  }
  const avgSelectedLen = totalLen / Math.max(1, valid.length);
  const bevelDist = avgSelectedLen * clamped;

  const addVert = (pos: Vec3): number => {
    const id = source.nextVertId++;
    const v: MeshVertex = { id, pos };
    source.vertices.push(v);
    vertById.set(id, v);
    return id;
  };

  // Offset along an unselected edge (v -> other) keeping distance `bevelDist` from adjacent beveled edge(s)
  const computeEdgeOffsetPos = (
    vPos: Vec3,
    edgeOtherPos: Vec3,
    selOthersPos: Vec3[]
  ): Vec3 => {
    const edgeVec = sub3(edgeOtherPos, vPos);
    const edgeLen = len3(edgeVec);
    if (edgeLen < 1e-6) return [...vPos];
    const edgeDir = scale3(edgeVec, 1 / edgeLen);

    let slideDist = 0;
    if (selOthersPos.length > 0) {
      let sum = 0;
      let count = 0;
      for (const sPos of selOthersPos) {
        const sVec = sub3(sPos, vPos);
        const sLen = len3(sVec);
        if (sLen < 1e-6) continue;
        const sDir = scale3(sVec, 1 / sLen);
        const c = dot3(edgeDir, sDir);
        const sinTheta = Math.max(0.28, Math.sqrt(Math.max(0, 1 - c * c)));
        sum += bevelDist / sinTheta;
        count++;
      }
      slideDist = count > 0 ? sum / count : bevelDist;
    } else {
      slideDist = bevelDist;
    }

    const maxSlide = edgeLen * 0.45;
    const minSlide = Math.min(maxSlide, edgeLen * 0.005);
    const d = Math.max(minSlide, Math.min(maxSlide, slideDist));
    return add3(vPos, scale3(edgeDir, d));
  };

  // Corner miter offset inside a single face bounded by two selected edges
  const computeMiterOffsetPos = (
    vPos: Vec3,
    otherAPos: Vec3,
    otherBPos: Vec3
  ): Vec3 => {
    const vecA = sub3(otherAPos, vPos);
    const vecB = sub3(otherBPos, vPos);
    const lenA = len3(vecA);
    const lenB = len3(vecB);
    if (lenA < 1e-6 || lenB < 1e-6) return [...vPos];
    const dirA = scale3(vecA, 1 / lenA);
    const dirB = scale3(vecB, 1 / lenB);
    const c = dot3(dirA, dirB);
    const sinTheta = Math.max(0.28, Math.sqrt(Math.max(0, 1 - c * c)));

    const maxA = lenA * 0.45;
    const maxB = lenB * 0.45;
    const s = Math.min(bevelDist / sinTheta, maxA, maxB);
    return add3(vPos, scale3(add3(dirA, dirB), s));
  };

  // Shared endpoint segment chains keyed by `(vertexId, min(idA, idB), max(idA, idB))`.
  // Miter corners (`k === 2`) automatically reuse the exact same intermediate vertices!
  const endpointChainCache = new Map<string, number[]>();
  const getEndpointChain = (vId: number, idA: number, idB: number): number[] => {
    if (idA === idB) return [idA];
    const lo = Math.min(idA, idB);
    const hi = Math.max(idA, idB);
    const cacheKey = `${vId}:${lo}:${hi}`;
    const cached = endpointChainCache.get(cacheKey);
    if (cached) {
      return idA === lo ? cached : cached.slice().reverse();
    }

    const pLo = vertById.get(lo)?.pos;
    const pHi = vertById.get(hi)?.pos;
    const origPos = originalVerts.get(vId)?.pos;
    if (!pLo || !pHi || !origPos) {
      return [idA, idB];
    }

    const chain: number[] = [lo];
    if (segmentCount > 1) {
      // Quadratic Bezier control pulled toward original sharp vertex (0.828 approximates a circular 90° arc)
      const mid = mix(pLo, pHi, 0.5);
      const ctrl = mix(mid, origPos, 0.828);
      for (let step = 1; step < segmentCount; step++) {
        const t = step / segmentCount;
        chain.push(addVert(quadBezier(pLo, ctrl, pHi, t)));
      }
    }
    chain.push(hi);
    endpointChainCache.set(cacheKey, chain);
    return idA === lo ? chain : chain.slice().reverse();
  };

  // Collect affected vertices and their incident faces
  const affectedVerts = new Set<number>();
  for (const key of valid) {
    const [a, b] = key.split(':').map(Number);
    affectedVerts.add(a);
    affectedVerts.add(b);
  }
  const vertIncidentFaces = new Map<number, number[]>();
  for (const face of mesh.faces) {
    for (const vid of face.vertIds) {
      if (!affectedVerts.has(vid)) continue;
      const list = vertIncidentFaces.get(vid) ?? [];
      list.push(face.id);
      vertIncidentFaces.set(vid, list);
    }
  }

  // Per-(face, vertex) replacement sequence in rebuilt original faces
  const faceCornerReplace = new Map<number, Map<number, number[]>>();
  const setReplace = (faceId: number, vId: number, ids: number[]) => {
    let inner = faceCornerReplace.get(faceId);
    if (!inner) {
      inner = new Map<number, number[]>();
      faceCornerReplace.set(faceId, inner);
    }
    inner.set(vId, ids);
  };

  // Side vertex ID for each (selectedEdgeKey, faceId, vertexId)
  const sideVertMap = new Map<string, number>();
  const setSideVert = (edgeKey: EdgeKey, faceId: number, vId: number, newId: number) => {
    sideVertMap.set(`${edgeKey}|${faceId}|${vId}`, newId);
  };
  const getSideVert = (edgeKey: EdgeKey, faceId: number, vId: number): number | undefined =>
    sideVertMap.get(`${edgeKey}|${faceId}|${vId}`);

  // Pending middle face replacements for single-edge degree-3 corners (clean absorption, no leftover cap!)
  const pendingMiddleFaces: {
    faceId: number;
    vId: number;
    firstEdgeKey: EdgeKey;
    firstId: number;
    lastId: number;
  }[] = [];

  // Per-vertex corner cap descriptors
  interface VertexCapInfo {
    vId: number;
    avgNormal: Vec3;
    selCount: number;
    // Ordered list of sector corner descriptors around the vertex
    sectorBridges: {
      startEdgeKey: EdgeKey | null;
      endEdgeKey: EdgeKey | null;
      firstId: number;
      lastId: number;
      keepOrigVert: boolean;
    }[];
  }
  const vertexCapInfos: VertexCapInfo[] = [];

  // 1. Partition each affected vertex's fan into sectors and allocate shared corner vertices
  for (const vId of affectedVerts) {
    const vOrig = originalVerts.get(vId);
    const incidentFaces = vertIncidentFaces.get(vId) ?? [];
    if (!vOrig || incidentFaces.length === 0) continue;

    const fan = buildVertexFan(vId, incidentFaces, faceById, edgeMap);
    if (!fan) continue;

    const sectors = splitFanIntoSectors(fan, selected);
    if (sectors.length === 0) continue;

    const avgNormal = normalizeVec(
      incidentFaces.reduce((acc, fid) => {
        const f = faceById.get(fid);
        return f ? add3(acc, computeFaceNormal(f, originalVerts)) : acc;
      }, [0, 0, 0] as Vec3)
    );

    const selCount = fan.edges.filter((e) => selected.has(e.edgeKey)).length;
    const sectorBridges: VertexCapInfo['sectorBridges'] = [];

    for (const sector of sectors) {
      const fCount = sector.faces.length;

      if (fCount === 1) {
        const fid = sector.faces[0];
        let cid: number;
        if (sector.startSelEdge && sector.endSelEdge && sector.startSelEdge.edgeKey !== sector.endSelEdge.edgeKey) {
          const pA = originalVerts.get(sector.startSelEdge.other)?.pos ?? vOrig.pos;
          const pB = originalVerts.get(sector.endSelEdge.other)?.pos ?? vOrig.pos;
          cid = addVert(computeMiterOffsetPos(vOrig.pos, pA, pB));
        } else if (sector.startSelEdge || sector.endSelEdge) {
          // Open boundary vertex touching a selected edge
          const selEdge = (sector.startSelEdge ?? sector.endSelEdge)!;
          const fObj = faceById.get(fid);
          const feInfo = fObj ? getFaceEdgeInfoAt(fObj, vId) : null;
          const bndOtherId = feInfo
            ? feInfo.inKey === selEdge.edgeKey
              ? feInfo.next
              : feInfo.prev
            : selEdge.other;
          const bndPos = originalVerts.get(bndOtherId)?.pos ?? vOrig.pos;
          const selPos = originalVerts.get(selEdge.other)?.pos ?? vOrig.pos;
          cid = addVert(computeEdgeOffsetPos(vOrig.pos, bndPos, [selPos]));
        } else {
          cid = vId;
        }
        setReplace(fid, vId, [cid]);
        if (sector.startSelEdge) setSideVert(sector.startSelEdge.edgeKey, fid, vId, cid);
        if (sector.endSelEdge) setSideVert(sector.endSelEdge.edgeKey, fid, vId, cid);

        sectorBridges.push({
          startEdgeKey: sector.startSelEdge?.edgeKey ?? null,
          endEdgeKey: sector.endSelEdge?.edgeKey ?? null,
          firstId: cid,
          lastId: cid,
          keepOrigVert: false,
        });
      } else if (fCount === 2) {
        // Two faces sharing ONE unselected edge -> weld them to ONE single vertex on that edge!
        const [f0, f1] = sector.faces;
        const midEdge = sector.internalEdges[0];
        const midOtherPos = originalVerts.get(midEdge.other)?.pos ?? vOrig.pos;
        const selOthersPos: Vec3[] = [];
        if (sector.startSelEdge) {
          const p = originalVerts.get(sector.startSelEdge.other)?.pos;
          if (p) selOthersPos.push(p);
        }
        if (sector.endSelEdge && sector.endSelEdge.edgeKey !== sector.startSelEdge?.edgeKey) {
          const p = originalVerts.get(sector.endSelEdge.other)?.pos;
          if (p) selOthersPos.push(p);
        }
        const midId = addVert(computeEdgeOffsetPos(vOrig.pos, midOtherPos, selOthersPos));

        setReplace(f0, vId, [midId]);
        setReplace(f1, vId, [midId]);
        if (sector.startSelEdge) setSideVert(sector.startSelEdge.edgeKey, f0, vId, midId);
        if (sector.endSelEdge) setSideVert(sector.endSelEdge.edgeKey, f1, vId, midId);

        sectorBridges.push({
          startEdgeKey: sector.startSelEdge?.edgeKey ?? null,
          endEdgeKey: sector.endSelEdge?.edgeKey ?? null,
          firstId: midId,
          lastId: midId,
          keepOrigVert: false,
        });
      } else {
        // 3+ faces in this sector
        const fFirst = sector.faces[0];
        const fLast = sector.faces[fCount - 1];
        const eFirst = sector.internalEdges[0];
        const eLast = sector.internalEdges[sector.internalEdges.length - 1];

        let firstId = vId;
        if (sector.startSelEdge) {
          const ePos = originalVerts.get(eFirst.other)?.pos ?? vOrig.pos;
          const sPos = originalVerts.get(sector.startSelEdge.other)?.pos ?? vOrig.pos;
          firstId = addVert(computeEdgeOffsetPos(vOrig.pos, ePos, [sPos]));
          setSideVert(sector.startSelEdge.edgeKey, fFirst, vId, firstId);
        }
        setReplace(fFirst, vId, [firstId]);

        let lastId = vId;
        if (sector.endSelEdge) {
          const ePos = originalVerts.get(eLast.other)?.pos ?? vOrig.pos;
          const sPos = originalVerts.get(sector.endSelEdge.other)?.pos ?? vOrig.pos;
          lastId = addVert(computeEdgeOffsetPos(vOrig.pos, ePos, [sPos]));
          setSideVert(sector.endSelEdge.edgeKey, fLast, vId, lastId);
        }
        setReplace(fLast, vId, [lastId]);

        // Clean single-edge bevel on a degree-3 vertex (e.g. cube corner):
        // The middle face absorbs the entire bevel end chain — original sharp vertex is completely removed!
        if (
          fan.isClosed &&
          selCount === 1 &&
          fCount === 3 &&
          sector.startSelEdge &&
          sector.endSelEdge
        ) {
          pendingMiddleFaces.push({
            faceId: sector.faces[1],
            vId,
            firstEdgeKey: eFirst.edgeKey,
            firstId,
            lastId,
          });
        } else {
          // Degree-4+ vertex or multiple untouched faces: preserve original vertex cleanly in interior faces
          if (fCount === 3) {
            const fMid = sector.faces[1];
            const midObj = faceById.get(fMid);
            const info = midObj ? getFaceEdgeInfoAt(midObj, vId) : null;
            if (info && info.inKey === eFirst.edgeKey) {
              setReplace(fMid, vId, [firstId, vId, lastId]);
            } else {
              setReplace(fMid, vId, [lastId, vId, firstId]);
            }
          } else {
            const f1 = sector.faces[1];
            const f1Obj = faceById.get(f1);
            const info1 = f1Obj ? getFaceEdgeInfoAt(f1Obj, vId) : null;
            if (info1 && info1.inKey === eFirst.edgeKey) {
              setReplace(f1, vId, [firstId, vId]);
            } else {
              setReplace(f1, vId, [vId, firstId]);
            }

            const fPen = sector.faces[fCount - 2];
            const fPenObj = faceById.get(fPen);
            const infoPen = fPenObj ? getFaceEdgeInfoAt(fPenObj, vId) : null;
            if (infoPen && infoPen.outKey === eLast.edgeKey) {
              setReplace(fPen, vId, [vId, lastId]);
            } else {
              setReplace(fPen, vId, [lastId, vId]);
            }

            for (let k = 2; k < fCount - 2; k++) {
              setReplace(sector.faces[k], vId, [vId]);
            }
          }

          sectorBridges.push({
            startEdgeKey: sector.startSelEdge?.edgeKey ?? null,
            endEdgeKey: sector.endSelEdge?.edgeKey ?? null,
            firstId,
            lastId,
            keepOrigVert: true,
          });
        }
      }
    }

    if (fan.isClosed && sectorBridges.length > 0) {
      vertexCapInfos.push({ vId, avgNormal, selCount, sectorBridges });
    }
  }

  // 2. Fill pending middle-face bevel end chains (degree-3 single-edge bevel corners)
  for (const pm of pendingMiddleFaces) {
    const face = faceById.get(pm.faceId);
    const info = face ? getFaceEdgeInfoAt(face, pm.vId) : null;
    const forward = !info || info.inKey === pm.firstEdgeKey;
    const chain = forward
      ? getEndpointChain(pm.vId, pm.firstId, pm.lastId)
      : getEndpointChain(pm.vId, pm.lastId, pm.firstId);
    setReplace(pm.faceId, pm.vId, chain);
  }

  // 3. Rebuild every original face first and register directed half-edges for exact topological winding
  const nextFaces: MeshFace[] = [];
  const directedEdgeUsed = new Set<string>();
  const registerDirectedEdges = (ids: number[]) => {
    for (let i = 0; i < ids.length; i++) {
      directedEdgeUsed.add(`${ids[i]}->${ids[(i + 1) % ids.length]}`);
    }
  };
  const orientAndRegister = (ids: number[], fallbackNormal: Vec3): number[] => {
    let conflicts = 0;
    let matches = 0;
    for (let i = 0; i < ids.length; i++) {
      const a = ids[i];
      const b = ids[(i + 1) % ids.length];
      if (directedEdgeUsed.has(`${a}->${b}`)) conflicts++;
      if (directedEdgeUsed.has(`${b}->${a}`)) matches++;
    }
    let result = ids;
    if (conflicts > matches) {
      result = ids.slice().reverse();
    } else if (conflicts === 0 && matches === 0) {
      result = orientPolygonOutward(ids, vertById, fallbackNormal);
    }
    registerDirectedEdges(result);
    return result;
  };

  for (const face of mesh.faces) {
    const replacements = faceCornerReplace.get(face.id);
    let cleaned: number[];
    if (!replacements) {
      cleaned = face.vertIds.slice();
    } else {
      const expanded: number[] = [];
      for (const vid of face.vertIds) {
        const rep = replacements.get(vid);
        if (rep) {
          for (const r of rep) expanded.push(r);
        } else {
          expanded.push(vid);
        }
      }
      cleaned = cleanCycle(expanded);
    }
    if (cleaned.length >= 3) {
      nextFaces.push({ ...face, vertIds: cleaned });
      registerDirectedEdges(cleaned);
    }
  }

  // 4. Build longitudinal bevel strips for every selected edge
  const addedFaces: MeshFace[] = [];
  for (const key of valid) {
    const info = edgeMap.get(key)!;
    const [fa, fb] = info.faceIds;
    const fA = faceById.get(fa);
    const fB = faceById.get(fb);
    if (!fA || !fB) continue;

    const [a, b] = key.split(':').map(Number);
    const aa = getSideVert(key, fa, a);
    const ba = getSideVert(key, fa, b);
    const ab = getSideVert(key, fb, a);
    const bb = getSideVert(key, fb, b);
    if (aa === undefined || ba === undefined || ab === undefined || bb === undefined) {
      continue;
    }

    const chainA = getEndpointChain(a, aa, ab);
    const chainB = getEndpointChain(b, ba, bb);
    if (chainA.length !== chainB.length || chainA.length < 2) continue;

    const nA = computeFaceNormal(fA, originalVerts);
    const nB = computeFaceNormal(fB, originalVerts);
    const desiredNormal = normalizeVec(add3(nA, nB));

    // Decide strip orientation once from adjacent face edges so all segments match cleanly
    let stripReverse = false;
    const firstQuad = cleanCycle([chainA[0], chainB[0], chainB[1], chainA[1]]);
    if (firstQuad.length >= 3) {
      let conflicts = 0;
      let matches = 0;
      for (let i = 0; i < firstQuad.length; i++) {
        const u = firstQuad[i];
        const w = firstQuad[(i + 1) % firstQuad.length];
        if (directedEdgeUsed.has(`${u}->${w}`)) conflicts++;
        if (directedEdgeUsed.has(`${w}->${u}`)) matches++;
      }
      if (conflicts > matches) {
        stripReverse = true;
      } else if (conflicts === 0 && matches === 0) {
        const oriented = orientPolygonOutward(firstQuad, vertById, desiredNormal);
        stripReverse = oriented[1] !== firstQuad[1];
      }
    }

    for (let s = 0; s < chainA.length - 1; s++) {
      let quad = stripReverse
        ? cleanCycle([chainA[s], chainA[s + 1], chainB[s + 1], chainB[s]])
        : cleanCycle([chainA[s], chainB[s], chainB[s + 1], chainA[s + 1]]);
      if (quad.length < 3) continue;
      registerDirectedEdges(quad);
      addedFaces.push({ id: source.nextFaceId++, vertIds: quad });
    }
  }

  // 5. Build clean vertex corner caps only where needed
  for (const cap of vertexCapInfos) {
    const origPos = originalVerts.get(cap.vId)?.pos;
    if (!origPos) continue;

    if (cap.selCount === 1) {
      // Single-edge bevel ending at a degree-4+ vertex (e.g. inside a quad grid)
      const bridge = cap.sectorBridges.find((b) => b.keepOrigVert);
      if (!bridge) continue;
      const chain = getEndpointChain(cap.vId, bridge.firstId, bridge.lastId);
      const poly = cleanCycle([...chain, cap.vId]);
      if (poly.length >= 3) {
        addedFaces.push({
          id: source.nextFaceId++,
          vertIds: orientAndRegister(poly, cap.avgNormal),
        });
      }
      continue;
    }

    if (cap.selCount === 2) {
      // Pure miter (`k === 2`, both sectors <= 2 faces): bevel strips weld directly, zero cap needed!
      const hasKeptVert = cap.sectorBridges.some((b) => b.keepOrigVert);
      if (!hasKeptVert) continue;

      const loop: number[] = [];
      for (let i = 0; i < cap.sectorBridges.length; i++) {
        const cur = cap.sectorBridges[i];
        const next = cap.sectorBridges[(i + 1) % cap.sectorBridges.length];
        if (cur.keepOrigVert) {
          loop.push(cur.firstId, cap.vId, cur.lastId);
        } else {
          loop.push(cur.lastId);
        }
        const edgeChain = getEndpointChain(cap.vId, cur.lastId, next.firstId);
        for (let t = 1; t < edgeChain.length - 1; t++) {
          loop.push(edgeChain[t]);
        }
      }
      const poly = cleanCycle(loop);
      if (poly.length >= 3) {
        addedFaces.push({
          id: source.nextFaceId++,
          vertIds: orientAndRegister(poly, cap.avgNormal),
        });
      }
      continue;
    }

    // 3+ selected edges meeting at a vertex (e.g. cube corner with all edges beveled)
    const bridges = cap.sectorBridges;
    const allPure = bridges.every((b) => !b.keepOrigVert);

    if (allPure && bridges.length === 3) {
      const c0 = bridges[0].lastId;
      const c1 = bridges[1].lastId;
      const c2 = bridges[2].lastId;
      if (c0 === c1 || c1 === c2 || c2 === c0) continue;

      if (segmentCount === 1) {
        const tri = orientAndRegister([c0, c1, c2], cap.avgNormal);
        addedFaces.push({ id: source.nextFaceId++, vertIds: tri });
      } else {
        // Curved triangular lattice patch matching all 3 bevel chains with zero T-junctions
        const ch0 = getEndpointChain(cap.vId, c0, c1);
        const ch1 = getEndpointChain(cap.vId, c1, c2);
        const ch2 = getEndpointChain(cap.vId, c2, c0);
        const n = segmentCount;
        const p0 = vertById.get(c0)?.pos;
        const p1 = vertById.get(c1)?.pos;
        const p2 = vertById.get(c2)?.pos;

        if (
          ch0.length === n + 1 &&
          ch1.length === n + 1 &&
          ch2.length === n + 1 &&
          p0 &&
          p1 &&
          p2
        ) {
          const grid: number[][] = [];
          for (let i = 0; i <= n; i++) {
            const row: number[] = [];
            for (let j = 0; j <= n - i; j++) {
              if (j === 0) {
                row.push(ch0[i]);
              } else if (i + j === n) {
                row.push(ch1[j]);
              } else if (i === 0) {
                row.push(ch2[n - j]);
              } else {
                const w0 = (n - i - j) / n;
                const w1 = i / n;
                const w2 = j / n;
                const flat: Vec3 = [
                  w0 * p0[0] + w1 * p1[0] + w2 * p2[0],
                  w0 * p0[1] + w1 * p1[1] + w2 * p2[1],
                  w0 * p0[2] + w1 * p1[2] + w2 * p2[2],
                ];
                // Smooth spherical bulge peaking at center (w0=w1=w2=1/3) and vanishing on boundaries
                const bulge = 27 * w0 * w1 * w2 * 0.36;
                row.push(addVert(mix(flat, origPos, bulge)));
              }
            }
            grid.push(row);
          }

          // Determine consistent patch orientation once from the boundary edge `ch0[0] -> ch0[1]`
          let patchReverse = directedEdgeUsed.has(`${ch0[0]}->${ch0[1]}`);
          if (!patchReverse && !directedEdgeUsed.has(`${ch0[1]}->${ch0[0]}`)) {
            const sample = orientPolygonOutward(
              [grid[0][0], grid[1][0], grid[0][1]],
              vertById,
              cap.avgNormal
            );
            patchReverse = sample[1] !== grid[1][0];
          }

          for (let i = 0; i < n; i++) {
            for (let j = 0; j < n - i; j++) {
              const raw1 = patchReverse
                ? [grid[i][j], grid[i][j + 1], grid[i + 1][j]]
                : [grid[i][j], grid[i + 1][j], grid[i][j + 1]];
              const t1 = cleanCycle(raw1);
              if (t1.length === 3) {
                registerDirectedEdges(t1);
                addedFaces.push({ id: source.nextFaceId++, vertIds: t1 });
              }
              if (i + j + 1 < n) {
                const raw2 = patchReverse
                  ? [grid[i + 1][j], grid[i][j + 1], grid[i + 1][j + 1]]
                  : [grid[i + 1][j], grid[i + 1][j + 1], grid[i][j + 1]];
                const t2 = cleanCycle(raw2);
                if (t2.length === 3) {
                  registerDirectedEdges(t2);
                  addedFaces.push({ id: source.nextFaceId++, vertIds: t2 });
                }
              }
            }
          }
        }
      }
      continue;
    }

    // General pole (4+ selected edges or mixed kept vertex)
    const loop: number[] = [];
    for (let i = 0; i < bridges.length; i++) {
      const cur = bridges[i];
      const next = bridges[(i + 1) % bridges.length];
      if (cur.keepOrigVert) {
        loop.push(cur.firstId, cap.vId, cur.lastId);
      } else {
        loop.push(cur.lastId);
      }
      const edgeChain = getEndpointChain(cap.vId, cur.lastId, next.firstId);
      for (let t = 1; t < edgeChain.length - 1; t++) {
        loop.push(edgeChain[t]);
      }
    }
    const poly = cleanCycle(loop);
    if (poly.length < 3) continue;

    if (segmentCount === 1 && allPure) {
      addedFaces.push({
        id: source.nextFaceId++,
        vertIds: orientAndRegister(poly, cap.avgNormal),
      });
    } else {
      const orientedLoop = (() => {
        let conflicts = 0;
        let matches = 0;
        for (let i = 0; i < poly.length; i++) {
          const a = poly[i];
          const b = poly[(i + 1) % poly.length];
          if (directedEdgeUsed.has(`${a}->${b}`)) conflicts++;
          if (directedEdgeUsed.has(`${b}->${a}`)) matches++;
        }
        if (conflicts > matches) return poly.slice().reverse();
        if (conflicts === 0 && matches === 0) {
          return orientPolygonOutward(poly, vertById, cap.avgNormal);
        }
        return poly;
      })();

      const avgPos: Vec3 = [0, 0, 0];
      let cnt = 0;
      for (const id of orientedLoop) {
        const p = vertById.get(id)?.pos;
        if (!p) continue;
        avgPos[0] += p[0];
        avgPos[1] += p[1];
        avgPos[2] += p[2];
        cnt++;
      }
      if (cnt > 0) {
        avgPos[0] /= cnt;
        avgPos[1] /= cnt;
        avgPos[2] /= cnt;
        const centerId = addVert(mix(avgPos, origPos, 0.36));
        for (let i = 0; i < orientedLoop.length; i++) {
          const tri = cleanCycle([
            centerId,
            orientedLoop[i],
            orientedLoop[(i + 1) % orientedLoop.length],
          ]);
          if (tri.length === 3) {
            registerDirectedEdges(tri);
            addedFaces.push({ id: source.nextFaceId++, vertIds: tri });
          }
        }
      }
    }
  }

  source.faces = nextFaces.concat(addedFaces);
  const used = new Set<number>();
  for (const f of source.faces) {
    for (const id of f.vertIds) used.add(id);
  }
  source.vertices = source.vertices.filter((v) => used.has(v.id));
  return source;
}

export function insetFacesFromMesh(
  mesh: MeshData,
  faceIds: number[],
  amount: number
): MeshData {
  const source = cloneMeshData(mesh);
  const selected = new Set(faceIds);
  if (!selected.size) return source;
  const factor = Math.max(0.02, Math.min(0.85, amount));
  const kept: MeshFace[] = [];
  const added: MeshFace[] = [];

  for (const face of source.faces) {
    if (!selected.has(face.id) || face.vertIds.length < 3) {
      kept.push(face);
      continue;
    }
    const points = face.vertIds.map(
      (id) => source.vertices.find((v) => v.id === id)?.pos
    );
    if (points.some((p) => !p)) {
      kept.push(face);
      continue;
    }
    const ps = points as Vec3[];
    const center: Vec3 = ps.reduce(
      (s, p) => [
        s[0] + p[0] / ps.length,
        s[1] + p[1] / ps.length,
        s[2] + p[2] / ps.length,
      ],
      [0, 0, 0] as Vec3
    );
    const inner = ps.map((p) => {
      const id = source.nextVertId++;
      source.vertices.push({ id, pos: mix(p, center, factor) });
      return id;
    });
    for (let i = 0; i < face.vertIds.length; i++) {
      const j = (i + 1) % face.vertIds.length;
      added.push({
        id: source.nextFaceId++,
        vertIds: [face.vertIds[i], face.vertIds[j], inner[j], inner[i]],
      });
    }
    kept.push({ ...face, vertIds: inner });
  }
  source.faces = kept.concat(added);
  return source;
}