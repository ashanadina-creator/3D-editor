import { cloneMeshData } from './primitives';
import { MeshData, MeshFace, MeshVertex, MirrorConfig, Vec3 } from './types';

export type MirrorSign = [1 | -1, 1 | -1, 1 | -1];

export interface MirrorVertOrigin {
  origVertId: number | null;
  sign: MirrorSign;
}

export interface MirrorFaceOrigin {
  origFaceId: number;
  sign: MirrorSign;
}

export interface MirrorEvalResult {
  mesh: MeshData;
  vertOrigins: Map<number, MirrorVertOrigin>;
  faceOrigins: Map<number, MirrorFaceOrigin>;
}

export function getMirrorOffsets(config: MirrorConfig): Vec3 {
  return [config.offsetX ?? 0, config.offsetY ?? 0, config.offsetZ ?? 0];
}

export function getMirrorWorldOffsets(
  config: MirrorConfig,
  origin: Vec3 = [0, 0, 0]
): Vec3 {
  return [
    origin[0] + (config.offsetX ?? 0),
    origin[1] + (config.offsetY ?? 0),
    origin[2] + (config.offsetZ ?? 0),
  ];
}

export function clampVertexMirrorCrossing(
  beforePos: Vec3,
  nextPos: Vec3,
  config: MirrorConfig,
  origin: Vec3 = [0, 0, 0]
): Vec3 {
  if (!config.enabled || config.preventCrossing === false) {
    return nextPos;
  }
  const out: Vec3 = [nextPos[0], nextPos[1], nextPos[2]];
  const [offX, offY, offZ] = getMirrorWorldOffsets(config, origin);
  const eps = 1e-4;

  if (config.axisX) {
    out[0] =
      beforePos[0] >= offX - eps
        ? Math.max(offX, out[0])
        : Math.min(offX, out[0]);
  }
  if (config.axisY) {
    out[1] =
      beforePos[1] >= offY - eps
        ? Math.max(offY, out[1])
        : Math.min(offY, out[1]);
  }
  if (config.axisZ) {
    out[2] =
      beforePos[2] >= offZ - eps
        ? Math.max(offZ, out[2])
        : Math.min(offZ, out[2]);
  }
  return out;
}

function flipSign(sign: MirrorSign, axis: 0 | 1 | 2): MirrorSign {
  const next: MirrorSign = [sign[0], sign[1], sign[2]];
  next[axis] = (next[axis] * -1) as 1 | -1;
  return next;
}

function clipPolygonPositiveAxis(
  verts: { pos: Vec3; origId: number | null; sign: MirrorSign }[],
  axis: 0 | 1 | 2,
  offset: number,
  eps = 1e-5
): { pos: Vec3; origId: number | null; sign: MirrorSign }[] {
  if (verts.length === 0) return [];
  const out: { pos: Vec3; origId: number | null; sign: MirrorSign }[] = [];

  for (let i = 0; i < verts.length; i++) {
    const curr = verts[i];
    const next = verts[(i + 1) % verts.length];
    const cVal = curr.pos[axis] - offset;
    const nVal = next.pos[axis] - offset;
    const cIn = cVal >= -eps;
    const nIn = nVal >= -eps;

    if (cIn && nIn) {
      out.push(next);
    } else if (cIn && !nIn) {
      const t = cVal / (cVal - nVal);
      const inter: Vec3 = [
        curr.pos[0] + (next.pos[0] - curr.pos[0]) * t,
        curr.pos[1] + (next.pos[1] - curr.pos[1]) * t,
        curr.pos[2] + (next.pos[2] - curr.pos[2]) * t,
      ];
      inter[axis] = offset;
      out.push({ pos: inter, origId: null, sign: curr.sign });
    } else if (!cIn && nIn) {
      const t = cVal / (cVal - nVal);
      const inter: Vec3 = [
        curr.pos[0] + (next.pos[0] - curr.pos[0]) * t,
        curr.pos[1] + (next.pos[1] - curr.pos[1]) * t,
        curr.pos[2] + (next.pos[2] - curr.pos[2]) * t,
      ];
      inter[axis] = offset;
      out.push({ pos: inter, origId: null, sign: next.sign });
      out.push(next);
    }
  }

  // Deduplicate adjacent identical points
  const deduped: { pos: Vec3; origId: number | null; sign: MirrorSign }[] = [];
  for (const item of out) {
    const prev = deduped[deduped.length - 1];
    if (
      !prev ||
      Math.hypot(
        item.pos[0] - prev.pos[0],
        item.pos[1] - prev.pos[1],
        item.pos[2] - prev.pos[2]
      ) > 1e-5
    ) {
      deduped.push(item);
    }
  }
  if (deduped.length > 1) {
    const first = deduped[0];
    const last = deduped[deduped.length - 1];
    if (
      Math.hypot(
        first.pos[0] - last.pos[0],
        first.pos[1] - last.pos[1],
        first.pos[2] - last.pos[2]
      ) <= 1e-5
    ) {
      deduped.pop();
    }
  }
  return deduped;
}

function mirrorAcrossAxis(
  state: MirrorEvalResult,
  axis: 0 | 1 | 2,
  offset: number,
  config: MirrorConfig
): MirrorEvalResult {
  let working = cloneMeshData(state.mesh);
  let vertOrigins = new Map(state.vertOrigins);
  let faceOrigins = new Map(state.faceOrigins);
  const threshold = config.mergeCenter
    ? Math.max(0, Number.isFinite(config.mergeThreshold) ? config.mergeThreshold : 0)
    : 0;

  if (config.bisect) {
    const vertMap = new Map<number, MeshVertex>();
    for (const v of working.vertices) vertMap.set(v.id, v);

    const clippedVertices: MeshVertex[] = [];
    const clippedFaces: MeshFace[] = [];
    const nextVertOrigins = new Map<number, MirrorVertOrigin>();
    const nextFaceOrigins = new Map<number, MirrorFaceOrigin>();
    const keptOldVertMap = new Map<number, number>();
    let nextVId = 1;
    let nextFId = 1;

    const getOrAddOrigVert = (
      prevId: number,
      pos: Vec3,
      origin: MirrorVertOrigin
    ): number => {
      const existing = keptOldVertMap.get(prevId);
      if (existing !== undefined) return existing;
      const newPos: Vec3 = [...pos];
      if (config.mergeCenter && Math.abs(newPos[axis] - offset) <= threshold) {
        newPos[axis] = offset;
      }
      const id = nextVId++;
      keptOldVertMap.set(prevId, id);
      clippedVertices.push({ id, pos: newPos });
      nextVertOrigins.set(id, origin);
      return id;
    };

    const newSplitVerts: { pos: Vec3; id: number }[] = [];
    const getOrAddSplitVert = (pos: Vec3, sign: MirrorSign): number => {
      for (const sv of newSplitVerts) {
        if (
          Math.hypot(sv.pos[0] - pos[0], sv.pos[1] - pos[1], sv.pos[2] - pos[2]) < 1e-4
        ) {
          return sv.id;
        }
      }
      const id = nextVId++;
      const p: Vec3 = [...pos];
      p[axis] = offset;
      newSplitVerts.push({ pos: p, id });
      clippedVertices.push({ id, pos: p });
      nextVertOrigins.set(id, { origVertId: null, sign });
      return id;
    };

    for (const f of working.faces) {
      const fOrigin = faceOrigins.get(f.id) ?? {
        origFaceId: f.id,
        sign: [1, 1, 1] as MirrorSign,
      };
      const poly = f.vertIds
        .map((vid) => {
          const v = vertMap.get(vid);
          if (!v) return null;
          const vOrg = vertOrigins.get(vid) ?? {
            origVertId: vid,
            sign: [1, 1, 1] as MirrorSign,
          };
          return {
            pos: [...v.pos] as Vec3,
            origId: v.id as number | null,
            prevId: v.id,
            vOrigin: vOrg,
          };
        })
        .filter((item): item is NonNullable<typeof item> => Boolean(item));

      const clipped = clipPolygonPositiveAxis(
        poly.map((p) => ({ pos: p.pos, origId: p.origId, sign: p.vOrigin.sign })),
        axis,
        offset,
        threshold
      );

      if (clipped.length >= 3) {
        const newIds: number[] = [];
        for (const pt of clipped) {
          let id: number;
          if (pt.origId !== null) {
            const origEntry = vertOrigins.get(pt.origId) ?? {
              origVertId: pt.origId,
              sign: [1, 1, 1] as MirrorSign,
            };
            id = getOrAddOrigVert(pt.origId, pt.pos, origEntry);
          } else {
            id = getOrAddSplitVert(pt.pos, pt.sign);
          }
          if (newIds[newIds.length - 1] !== id) newIds.push(id);
        }
        if (newIds.length > 1 && newIds[0] === newIds[newIds.length - 1]) {
          newIds.pop();
        }
        if (newIds.length >= 3) {
          const fid = nextFId++;
          clippedFaces.push({ id: fid, vertIds: newIds });
          nextFaceOrigins.set(fid, fOrigin);
        }
      }
    }

    working = {
      vertices: clippedVertices,
      faces: clippedFaces,
      nextVertId: nextVId,
      nextFaceId: nextFId,
    };
    vertOrigins = nextVertOrigins;
    faceOrigins = nextFaceOrigins;
  }

  const outVertices: MeshVertex[] = [];
  const outFaces: MeshFace[] = [];
  const outVertOrigins = new Map<number, MirrorVertOrigin>();
  const outFaceOrigins = new Map<number, MirrorFaceOrigin>();
  const mirrorVertMap = new Map<number, number>();
  let nextVertId = working.nextVertId;
  let nextFaceId = working.nextFaceId;

  for (const v of working.vertices) {
    const vOrg = vertOrigins.get(v.id) ?? {
      origVertId: v.id,
      sign: [1, 1, 1] as MirrorSign,
    };
    const pos: Vec3 = [...v.pos];
    const onPlane = config.mergeCenter && Math.abs(pos[axis] - offset) <= threshold;
    if (onPlane) {
      pos[axis] = offset;
      outVertices.push({ id: v.id, pos });
      outVertOrigins.set(v.id, vOrg);
      mirrorVertMap.set(v.id, v.id);
    } else {
      outVertices.push({ id: v.id, pos });
      outVertOrigins.set(v.id, vOrg);
      const mirroredPos: Vec3 = [...pos];
      mirroredPos[axis] = 2 * offset - mirroredPos[axis];
      const mId = nextVertId++;
      outVertices.push({ id: mId, pos: mirroredPos });
      outVertOrigins.set(mId, {
        origVertId: vOrg.origVertId,
        sign: flipSign(vOrg.sign, axis),
      });
      mirrorVertMap.set(v.id, mId);
    }
  }

  for (const f of working.faces) {
    const fOrg = faceOrigins.get(f.id) ?? {
      origFaceId: f.id,
      sign: [1, 1, 1] as MirrorSign,
    };
    const clonedUvs = f.uvs
      ? f.uvs.map((uv) => [uv[0], uv[1]] as [number, number])
      : undefined;
    outFaces.push({ id: f.id, vertIds: [...f.vertIds], uvs: clonedUvs });
    outFaceOrigins.set(f.id, fOrg);

    const mirroredIds = f.vertIds.map((vid) => mirrorVertMap.get(vid) ?? vid).reverse();
    const allWelded = mirroredIds.every((mid, idx) => {
      const origRev = f.vertIds[f.vertIds.length - 1 - idx];
      return mid === origRev;
    });
    if (!allWelded && new Set(mirroredIds).size >= 3) {
      const mirroredUvs = f.uvs
        ? [...f.uvs].reverse().map((uv) => [uv[0], uv[1]] as [number, number])
        : undefined;
      const mfId = nextFaceId++;
      outFaces.push({ id: mfId, vertIds: mirroredIds, uvs: mirroredUvs });
      outFaceOrigins.set(mfId, {
        origFaceId: fOrg.origFaceId,
        sign: flipSign(fOrg.sign, axis),
      });
    }
  }

  return {
    mesh: {
      vertices: outVertices,
      faces: outFaces,
      nextVertId,
      nextFaceId,
    },
    vertOrigins: outVertOrigins,
    faceOrigins: outFaceOrigins,
  };
}

export function applyMirrorModifierWithOrigins(
  mesh: MeshData,
  config: MirrorConfig,
  origin: Vec3 = [0, 0, 0]
): MirrorEvalResult {
  const initialVertOrigins = new Map<number, MirrorVertOrigin>();
  for (const v of mesh.vertices) {
    initialVertOrigins.set(v.id, { origVertId: v.id, sign: [1, 1, 1] });
  }
  const initialFaceOrigins = new Map<number, MirrorFaceOrigin>();
  for (const f of mesh.faces) {
    initialFaceOrigins.set(f.id, { origFaceId: f.id, sign: [1, 1, 1] });
  }

  let state: MirrorEvalResult = {
    mesh: cloneMeshData(mesh),
    vertOrigins: initialVertOrigins,
    faceOrigins: initialFaceOrigins,
  };

  if (!config.enabled || (!config.axisX && !config.axisY && !config.axisZ)) {
    return state;
  }

  const [offX, offY, offZ] = getMirrorWorldOffsets(config, origin);
  if (config.axisX) state = mirrorAcrossAxis(state, 0, offX, config);
  if (config.axisY) state = mirrorAcrossAxis(state, 1, offY, config);
  if (config.axisZ) state = mirrorAcrossAxis(state, 2, offZ, config);
  return state;
}

export function applyMirrorModifier(
  mesh: MeshData,
  config: MirrorConfig,
  origin: Vec3 = [0, 0, 0]
): MeshData {
  if (!config.enabled || (!config.axisX && !config.axisY && !config.axisZ)) {
    return mesh;
  }
  return applyMirrorModifierWithOrigins(mesh, config, origin).mesh;
}
