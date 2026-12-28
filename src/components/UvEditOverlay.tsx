import React, { useMemo, useRef, useState } from 'react';
import { EdgeKey, MeshData } from '../engine/types';
import { UvIslandInfo, UvNodeRef, extractUvIslands } from '../engine/uvUnwrap';
import { cloneMeshData, makeEdgeKey } from '../engine/primitives';

export type UvSelectMode = 'island' | 'face' | 'vertex';

export interface UvEditOverlayProps {
  mesh: MeshData;
  seamEdgeKeys: Set<EdgeKey>;
  selectMode: UvSelectMode;
  selectedFaceIds: Set<number>;
  selectedVertexKeys: Set<string>;
  onSelectFaces: (next: Set<number>) => void;
  onSelectVertices: (next: Set<string>) => void;
  onCommitMesh: (nextMesh: MeshData) => void;
  onAutoUnwrap: () => void;
  hasValidUvs: boolean;
  viewScale: number;
  clientToCanvas: (clientX: number, clientY: number) => { x: number; y: number };
}

type DragState =
  | {
      kind: 'move-faces';
      pointerId: number;
      startU: number;
      startV: number;
      baseMesh: MeshData;
      refs: UvNodeRef[];
      origUvs: [number, number][];
      moved: boolean;
    }
  | {
      kind: 'move-verts';
      pointerId: number;
      startU: number;
      startV: number;
      baseMesh: MeshData;
      refs: UvNodeRef[];
      origUvs: [number, number][];
      moved: boolean;
    }
  | {
      kind: 'scale';
      pointerId: number;
      pivotU: number;
      pivotV: number;
      startDist: number;
      baseMesh: MeshData;
      refs: UvNodeRef[];
      origUvs: [number, number][];
      moved: boolean;
    }
  | {
      kind: 'rotate';
      pointerId: number;
      pivotU: number;
      pivotV: number;
      startAngle: number;
      baseMesh: MeshData;
      refs: UvNodeRef[];
      origUvs: [number, number][];
      moved: boolean;
    };

const UV_SIZE = 1024;
const uvToPx = (u: number, v: number): [number, number] => [u * UV_SIZE, (1 - v) * UV_SIZE];
const pxToUv = (x: number, y: number): [number, number] => [x / UV_SIZE, 1 - y / UV_SIZE];

export const makeUvVertKey = (faceId: number, cornerIdx: number, vertId: number) =>
  `${vertId}:${faceId}:${cornerIdx}`;

function collectRefsForFaces(mesh: MeshData, faceIds: Set<number>): UvNodeRef[] {
  const refs: UvNodeRef[] = [];
  for (const f of mesh.faces) {
    if (!faceIds.has(f.id) || !f.uvs) continue;
    for (let i = 0; i < f.uvs.length; i++) {
      refs.push({ faceId: f.id, cornerIdx: i });
    }
  }
  return refs;
}

function getNodeKey(island: UvIslandInfo, nodeId: number) {
  return `n:${island.id}:${nodeId}`;
}

export const UvEditOverlay: React.FC<UvEditOverlayProps> = ({
  mesh,
  seamEdgeKeys,
  selectMode,
  selectedFaceIds,
  selectedVertexKeys,
  onSelectFaces,
  onSelectVertices,
  onCommitMesh,
  onAutoUnwrap,
  hasValidUvs,
  viewScale,
  clientToCanvas,
}) => {
  const [draftMesh, setDraftMesh] = useState<MeshData | null>(null);
  const draftMeshRef = useRef<MeshData | null>(null);
  const dragRef = useRef<DragState | null>(null);

  const displayMesh = draftMesh ?? mesh;
  const islands = useMemo(() => (hasValidUvs ? extractUvIslands(displayMesh) : []), [displayMesh, hasValidUvs]);

  const faceToIsland = useMemo(() => {
    const map = new Map<number, UvIslandInfo>();
    for (const isl of islands) {
      for (const fid of isl.faceIds) map.set(fid, isl);
    }
    return map;
  }, [islands]);

  const faceById = useMemo(() => {
    const map = new Map<number, MeshData['faces'][number]>();
    for (const f of displayMesh.faces) map.set(f.id, f);
    return map;
  }, [displayMesh]);

  const selectionBounds = useMemo(() => {
    if (selectMode === 'vertex' || selectedFaceIds.size === 0) return null;
    let minU = Infinity;
    let minV = Infinity;
    let maxU = -Infinity;
    let maxV = -Infinity;
    let found = false;
    for (const fid of selectedFaceIds) {
      const f = faceById.get(fid);
      if (!f?.uvs) continue;
      for (const [u, v] of f.uvs) {
        found = true;
        if (u < minU) minU = u;
        if (u > maxU) maxU = u;
        if (v < minV) minV = v;
        if (v > maxV) maxV = v;
      }
    }
    if (!found) return null;
    return {
      minU,
      minV,
      maxU,
      maxV,
      cu: (minU + maxU) * 0.5,
      cv: (minV + maxV) * 0.5,
    };
  }, [faceById, selectedFaceIds, selectMode]);

  const invScale = 1 / Math.max(0.25, Math.min(8, viewScale));
  const strokeW = Math.max(0.75, 1.4 * invScale);
  const seamW = Math.max(1.2, 2.2 * invScale);
  const vertR = Math.max(3.5, Math.min(12, 6.5 * invScale));
  const handleR = Math.max(6, Math.min(18, 10 * invScale));

  const applyDragMove = (clientX: number, clientY: number) => {
    const drag = dragRef.current;
    if (!drag) return;
    const pt = clientToCanvas(clientX, clientY);
    const [u, v] = pxToUv(pt.x, pt.y);
    const next = cloneMeshData(drag.baseMesh);
    const map = new Map(next.faces.map((f) => [f.id, f]));

    if (drag.kind === 'move-faces' || drag.kind === 'move-verts') {
      const du = u - drag.startU;
      const dv = v - drag.startV;
      if (Math.hypot(du, dv) > 0.0005) drag.moved = true;
      for (let i = 0; i < drag.refs.length; i++) {
        const ref = drag.refs[i];
        const f = map.get(ref.faceId);
        if (f?.uvs?.[ref.cornerIdx]) {
          f.uvs[ref.cornerIdx] = [drag.origUvs[i][0] + du, drag.origUvs[i][1] + dv];
        }
      }
    } else if (drag.kind === 'scale') {
      const dist = Math.max(0.005, Math.hypot(u - drag.pivotU, v - drag.pivotV));
      const factor = Math.max(0.05, Math.min(8, dist / Math.max(0.005, drag.startDist)));
      if (Math.abs(factor - 1) > 0.002) drag.moved = true;
      for (let i = 0; i < drag.refs.length; i++) {
        const ref = drag.refs[i];
        const f = map.get(ref.faceId);
        if (f?.uvs?.[ref.cornerIdx]) {
          f.uvs[ref.cornerIdx] = [
            drag.pivotU + (drag.origUvs[i][0] - drag.pivotU) * factor,
            drag.pivotV + (drag.origUvs[i][1] - drag.pivotV) * factor,
          ];
        }
      }
    } else if (drag.kind === 'rotate') {
      const angle = Math.atan2(v - drag.pivotV, u - drag.pivotU);
      const delta = angle - drag.startAngle;
      if (Math.abs(delta) > 0.002) drag.moved = true;
      const c = Math.cos(delta);
      const s = Math.sin(delta);
      for (let i = 0; i < drag.refs.length; i++) {
        const ref = drag.refs[i];
        const f = map.get(ref.faceId);
        if (f?.uvs?.[ref.cornerIdx]) {
          const rx = drag.origUvs[i][0] - drag.pivotU;
          const ry = drag.origUvs[i][1] - drag.pivotV;
          f.uvs[ref.cornerIdx] = [
            drag.pivotU + rx * c - ry * s,
            drag.pivotV + rx * s + ry * c,
          ];
        }
      }
    }

    draftMeshRef.current = next;
    setDraftMesh(next);
  };

  const finishDrag = (e: React.PointerEvent<SVGElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;
    dragRef.current = null;
    const latest = draftMeshRef.current;
    draftMeshRef.current = null;
    if (drag.moved && latest) {
      onCommitMesh(latest);
    }
    setDraftMesh(null);
  };

  const startFaceDrag = (e: React.PointerEvent<SVGElement>, faceId: number) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    e.preventDefault();
    e.stopPropagation();

    const isl = faceToIsland.get(faceId);
    let nextSelected: Set<number>;
    if (selectMode === 'island' && isl) {
      const allSelected = isl.faceIds.every((id) => selectedFaceIds.has(id));
      if (e.shiftKey) {
        nextSelected = new Set(selectedFaceIds);
        if (allSelected) {
          for (const id of isl.faceIds) nextSelected.delete(id);
        } else {
          for (const id of isl.faceIds) nextSelected.add(id);
        }
      } else if (allSelected && selectedFaceIds.size > 0) {
        nextSelected = new Set(selectedFaceIds);
      } else {
        nextSelected = new Set(isl.faceIds);
      }
    } else {
      if (e.shiftKey) {
        nextSelected = new Set(selectedFaceIds);
        if (nextSelected.has(faceId)) nextSelected.delete(faceId);
        else nextSelected.add(faceId);
      } else if (selectedFaceIds.has(faceId)) {
        nextSelected = new Set(selectedFaceIds);
      } else {
        nextSelected = new Set([faceId]);
      }
    }
    onSelectFaces(nextSelected);

    if (nextSelected.size === 0) return;
    const pt = clientToCanvas(e.clientX, e.clientY);
    const [startU, startV] = pxToUv(pt.x, pt.y);
    const baseMesh = cloneMeshData(mesh);
    const refs = collectRefsForFaces(baseMesh, nextSelected);
    const map = new Map(baseMesh.faces.map((f) => [f.id, f]));
    const origUvs = refs.map((r) => {
      const uv = map.get(r.faceId)?.uvs?.[r.cornerIdx] ?? [0, 0];
      return [uv[0], uv[1]] as [number, number];
    });
    dragRef.current = {
      kind: 'move-faces',
      pointerId: e.pointerId,
      startU,
      startV,
      baseMesh,
      refs,
      origUvs,
      moved: false,
    };
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const startVertexDrag = (
    e: React.PointerEvent<SVGElement>,
    island: UvIslandInfo,
    nodeId: number
  ) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    e.preventDefault();
    e.stopPropagation();

    const key = getNodeKey(island, nodeId);
    let nextSelected: Set<string>;
    if (e.shiftKey) {
      nextSelected = new Set(selectedVertexKeys);
      if (nextSelected.has(key)) nextSelected.delete(key);
      else nextSelected.add(key);
    } else if (selectedVertexKeys.has(key)) {
      nextSelected = new Set(selectedVertexKeys);
    } else {
      nextSelected = new Set([key]);
    }
    onSelectVertices(nextSelected);

    if (nextSelected.size === 0) return;
    const refs: UvNodeRef[] = [];
    for (const isl of islands) {
      for (const n of isl.nodes) {
        if (nextSelected.has(getNodeKey(isl, n.id))) {
          for (const c of n.corners) refs.push(c);
        }
      }
    }
    if (refs.length === 0) return;
    const pt = clientToCanvas(e.clientX, e.clientY);
    const [startU, startV] = pxToUv(pt.x, pt.y);
    const baseMesh = cloneMeshData(mesh);
    const map = new Map(baseMesh.faces.map((f) => [f.id, f]));
    const origUvs = refs.map((r) => {
      const uv = map.get(r.faceId)?.uvs?.[r.cornerIdx] ?? [0, 0];
      return [uv[0], uv[1]] as [number, number];
    });
    dragRef.current = {
      kind: 'move-verts',
      pointerId: e.pointerId,
      startU,
      startV,
      baseMesh,
      refs,
      origUvs,
      moved: false,
    };
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const startGizmoDrag = (e: React.PointerEvent<SVGElement>, kind: 'scale' | 'rotate') => {
    if (!selectionBounds || selectedFaceIds.size === 0) return;
    e.preventDefault();
    e.stopPropagation();
    const pt = clientToCanvas(e.clientX, e.clientY);
    const [u, v] = pxToUv(pt.x, pt.y);
    const baseMesh = cloneMeshData(mesh);
    const refs = collectRefsForFaces(baseMesh, selectedFaceIds);
    const map = new Map(baseMesh.faces.map((f) => [f.id, f]));
    const origUvs = refs.map((r) => {
      const uv = map.get(r.faceId)?.uvs?.[r.cornerIdx] ?? [0, 0];
      return [uv[0], uv[1]] as [number, number];
    });
    if (kind === 'scale') {
      dragRef.current = {
        kind: 'scale',
        pointerId: e.pointerId,
        pivotU: selectionBounds.cu,
        pivotV: selectionBounds.cv,
        startDist: Math.max(0.005, Math.hypot(u - selectionBounds.cu, v - selectionBounds.cv)),
        baseMesh,
        refs,
        origUvs,
        moved: false,
      };
    } else {
      dragRef.current = {
        kind: 'rotate',
        pointerId: e.pointerId,
        pivotU: selectionBounds.cu,
        pivotV: selectionBounds.cv,
        startAngle: Math.atan2(v - selectionBounds.cv, u - selectionBounds.cu),
        baseMesh,
        refs,
        origUvs,
        moved: false,
      };
    }
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  if (!hasValidUvs) {
    return (
      <div
        data-uv-edit-ui="true"
        className="absolute inset-0 z-[65] flex flex-col items-center justify-center gap-3 bg-[#090d14]/85 text-center p-6"
      >
        <p className="text-sm font-semibold text-slate-100">Objek belum memiliki UV map</p>
        <p className="text-xs text-slate-400 max-w-xs">
          Jalankan Auto Unwrap untuk membuat UV map (mendukung Mark Seam dari Edge Group).
        </p>
        <button
          type="button"
          onClick={onAutoUnwrap}
          className="min-h-10 px-4 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-bold transition-colors"
        >
          Auto Unwrap Sekarang
        </button>
      </div>
    );
  }

  const handleMove = (e: React.PointerEvent<SVGElement>) => {
    if (!dragRef.current || dragRef.current.pointerId !== e.pointerId) return;
    e.preventDefault();
    e.stopPropagation();
    applyDragMove(e.clientX, e.clientY);
  };

  const handleBackgroundDown = (e: React.PointerEvent<SVGElement>) => {
    if (e.target !== e.currentTarget) return;
    if (selectMode === 'vertex') onSelectVertices(new Set());
    else onSelectFaces(new Set());
  };

  const gridLines = [];
  for (let i = 1; i < 8; i++) {
    const pos = (i / 8) * UV_SIZE;
    const major = i === 4;
    gridLines.push(
      <line
        key={`v-${i}`}
        x1={pos}
        y1={0}
        x2={pos}
        y2={UV_SIZE}
        stroke={major ? 'rgba(148,163,184,0.28)' : 'rgba(148,163,184,0.12)'}
        strokeWidth={major ? strokeW * 1.1 : strokeW * 0.7}
      />,
      <line
        key={`h-${i}`}
        x1={0}
        y1={pos}
        x2={UV_SIZE}
        y2={pos}
        stroke={major ? 'rgba(148,163,184,0.28)' : 'rgba(148,163,184,0.12)'}
        strokeWidth={major ? strokeW * 1.1 : strokeW * 0.7}
      />
    );
  }

  const seamLines: React.ReactNode[] = [];
  if (seamEdgeKeys.size > 0) {
    for (const f of displayMesh.faces) {
      if (!f.uvs || f.uvs.length < 3) continue;
      const n = f.vertIds.length;
      for (let i = 0; i < n; i++) {
        const j = (i + 1) % n;
        const ek = makeEdgeKey(f.vertIds[i], f.vertIds[j]);
        if (!seamEdgeKeys.has(ek)) continue;
        const [x1, y1] = uvToPx(f.uvs[i][0], f.uvs[i][1]);
        const [x2, y2] = uvToPx(f.uvs[j][0], f.uvs[j][1]);
        seamLines.push(
          <line
            key={`seam-${f.id}-${i}`}
            x1={x1}
            y1={y1}
            x2={x2}
            y2={y2}
            stroke="#fb7185"
            strokeWidth={seamW}
            strokeLinecap="round"
            pointerEvents="none"
          />
        );
      }
    }
  }

  return (
    <svg
      data-uv-edit-ui="true"
      viewBox={`0 0 ${UV_SIZE} ${UV_SIZE}`}
      className="absolute inset-0 z-[65] w-full h-full overflow-visible select-none"
      style={{ touchAction: 'none' }}
      onPointerDown={handleBackgroundDown}
      onPointerMove={handleMove}
      onPointerUp={finishDrag}
      onPointerCancel={finishDrag}
    >
      {/* Subtle UV [0..1] grid */}
      <g pointerEvents="none">
        {gridLines}
        <rect
          x={0}
          y={0}
          width={UV_SIZE}
          height={UV_SIZE}
          fill="none"
          stroke="rgba(148,163,184,0.45)"
          strokeWidth={strokeW * 1.3}
        />
      </g>

      {/* UV Face polygons */}
      <g>
        {displayMesh.faces.map((face) => {
          if (!face.uvs || face.uvs.length < 3) return null;
          const isSelected = selectMode !== 'vertex' && selectedFaceIds.has(face.id);
          const points = face.uvs
            .map(([u, v]) => {
              const [x, y] = uvToPx(u, v);
              return `${x.toFixed(2)},${y.toFixed(2)}`;
            })
            .join(' ');
          return (
            <polygon
              key={face.id}
              points={points}
              fill={
                isSelected
                  ? 'rgba(251, 191, 36, 0.24)'
                  : selectMode === 'vertex'
                    ? 'rgba(56, 189, 248, 0.08)'
                    : 'rgba(56, 189, 248, 0.14)'
              }
              stroke={isSelected ? '#fbbf24' : 'rgba(125, 211, 252, 0.85)'}
              strokeWidth={isSelected ? strokeW * 1.35 : strokeW}
              strokeLinejoin="round"
              style={{ cursor: selectMode === 'vertex' ? 'default' : 'move', touchAction: 'none' }}
              onPointerDown={selectMode === 'vertex' ? undefined : (e) => startFaceDrag(e, face.id)}
              onPointerMove={handleMove}
              onPointerUp={finishDrag}
              onPointerCancel={finishDrag}
            />
          );
        })}
      </g>

      {/* Marked Seam edges */}
      {seamLines.length > 0 && <g pointerEvents="none">{seamLines}</g>}

      {/* Vertex handles in Vertex mode */}
      {selectMode === 'vertex' && (
        <g>
          {islands.map((isl) =>
            isl.nodes.map((node) => {
              const key = getNodeKey(isl, node.id);
              const selected = selectedVertexKeys.has(key);
              const [x, y] = uvToPx(node.u, node.v);
              return (
                <circle
                  key={key}
                  cx={x}
                  cy={y}
                  r={selected ? vertR * 1.3 : vertR}
                  fill={selected ? '#fbbf24' : node.isBoundary ? '#f8fafc' : '#38bdf8'}
                  stroke="#0f172a"
                  strokeWidth={strokeW * 1.1}
                  style={{ cursor: 'grab', touchAction: 'none' }}
                  onPointerDown={(e) => startVertexDrag(e, isl, node.id)}
                  onPointerMove={handleMove}
                  onPointerUp={finishDrag}
                  onPointerCancel={finishDrag}
                />
              );
            })
          )}
        </g>
      )}

      {/* Transform Gizmo around selected islands/faces */}
      {selectionBounds &&
        (() => {
          const [x0, y0] = uvToPx(selectionBounds.minU, selectionBounds.maxV);
          const [x1, y1] = uvToPx(selectionBounds.maxU, selectionBounds.minV);
          const cx = (x0 + x1) * 0.5;
          const rotOffset = Math.max(26, 38 * invScale);
          const corners: [number, number][] = [
            [x0, y0],
            [x1, y0],
            [x1, y1],
            [x0, y1],
          ];
          return (
            <g>
              <rect
                x={x0}
                y={y0}
                width={Math.max(1, x1 - x0)}
                height={Math.max(1, y1 - y0)}
                fill="none"
                stroke="#fbbf24"
                strokeWidth={strokeW * 1.2}
                strokeDasharray={`${6 * invScale} ${4 * invScale}`}
                pointerEvents="none"
              />
              <line
                x1={cx}
                y1={y0}
                x2={cx}
                y2={y0 - rotOffset}
                stroke="#fbbf24"
                strokeWidth={strokeW * 1.2}
                pointerEvents="none"
              />
              <circle
                cx={cx}
                cy={y0 - rotOffset}
                r={handleR}
                fill="#f59e0b"
                stroke="#0f172a"
                strokeWidth={strokeW * 1.2}
                style={{ cursor: 'grab', touchAction: 'none' }}
                onPointerDown={(e) => startGizmoDrag(e, 'rotate')}
                onPointerMove={handleMove}
                onPointerUp={finishDrag}
                onPointerCancel={finishDrag}
              />
              {corners.map(([hx, hy], idx) => (
                <rect
                  key={idx}
                  x={hx - handleR * 0.8}
                  y={hy - handleR * 0.8}
                  width={handleR * 1.6}
                  height={handleR * 1.6}
                  rx={handleR * 0.25}
                  fill="#ffffff"
                  stroke="#f59e0b"
                  strokeWidth={strokeW * 1.2}
                  style={{ cursor: idx % 2 === 0 ? 'nwse-resize' : 'nesw-resize', touchAction: 'none' }}
                  onPointerDown={(e) => startGizmoDrag(e, 'scale')}
                  onPointerMove={handleMove}
                  onPointerUp={finishDrag}
                  onPointerCancel={finishDrag}
                />
              ))}
            </g>
          );
        })()}
    </svg>
  );
};
