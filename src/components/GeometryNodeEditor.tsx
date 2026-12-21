import React, { useMemo, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  ChevronDown,
  ChevronRight,
  Copy,
  Database,
  GitBranch,
  Plus,
  RefreshCw,
  Shuffle,
  Trash2,
  X,
} from 'lucide-react';
import {
  GeometryLink,
  GeometryNode,
  GeometryNodeGraphData,
  GeometryNodeType,
  GeometrySocketKind,
  SceneObject,
} from '../engine/types';
import {
  createBlankGeometryNodeGraph,
  createDefaultGeometryNode,
  createTreeGeometryNodeGraph,
  evaluateGeometryNodeGraph,
  GEOMETRY_NODE_COLORS,
  GEOMETRY_NODE_GROUPS,
  GEOMETRY_NODE_INPUTS,
  GEOMETRY_NODE_OUTPUTS,
  GEOMETRY_SOCKET_DOT_CLASS,
} from '../engine/geometryNodes';
import { useDataBlockActions, useDataBlocks } from '../engine/dataBlocks';
import { DEFAULT_TREE_PARAMS, TREE_PRESETS, TreeSpeciesId } from '../addons/tree/treeEngine';
import { AnimatableSlider } from './AnimatableValue';

interface Props {
  object: SceneObject | undefined;
  objects: SceneObject[];
  onSelectObject: (id: string) => void;
  onCommitGraph: (
    targetObjectId: string,
    nodes: GeometryNode[],
    links: GeometryLink[],
    options?: {
      blockId?: string;
      applyToSharedBlock?: boolean;
      toastMessage?: string;
    }
  ) => void;
  onClose: () => void;
  onNotify?: (message: string) => void;
}

const KIND_COMPAT: Record<GeometrySocketKind, GeometrySocketKind[]> = {
  geometry: ['geometry'],
  curve: ['curve'],
  points: ['points'],
  number: ['number'],
  vector: ['vector'],
};

function readNodeField(node: GeometryNode, key: keyof GeometryNode, fallback = 0): number {
  const val = node[key];
  return typeof val === 'number' && Number.isFinite(val) ? val : fallback;
}

export const GeometryNodeEditor: React.FC<Props> = ({
  object,
  objects,
  onSelectObject,
  onCommitGraph,
  onClose,
  onNotify,
}) => {
  const dataBlockActions = useDataBlockActions();
  const allBlocks = useDataBlocks();
  const savedGeoBlocks = useMemo(
    () => allBlocks.filter((b) => b.type === 'geometryNodes'),
    [allBlocks]
  );

  const [collapsed, setCollapsed] = useState<string[]>([]);
  const [addMenuOpen, setAddMenuOpen] = useState(false);
  const [blocksOpen, setBlocksOpen] = useState(false);
  const [applyToShared, setApplyToShared] = useState(true);
  const [blockNameInput, setBlockNameInput] = useState('');

  const nodes = useMemo(() => object?.geometryNodes ?? [], [object?.geometryNodes]);
  const links = useMemo(() => object?.geometryLinks ?? [], [object?.geometryLinks]);
  const blockId = object?.geometryNodeBlockId;

  const sharedObjects = useMemo(
    () => (blockId ? objects.filter((o) => o.geometryNodeBlockId === blockId) : object ? [object] : []),
    [blockId, object, objects]
  );

  const stats = useMemo(() => {
    if (!nodes.length) return null;
    try {
      return evaluateGeometryNodeGraph(nodes, links).stats;
    } catch {
      return null;
    }
  }, [nodes, links]);

  const commit = (
    nextNodes: GeometryNode[],
    nextLinks: GeometryLink[],
    opts?: { blockId?: string; toastMessage?: string }
  ) => {
    if (!object) return;
    const nextBlockId = opts?.blockId ?? blockId;
    onCommitGraph(object.id, nextNodes, nextLinks, {
      blockId: nextBlockId,
      applyToSharedBlock: applyToShared && Boolean(nextBlockId),
      toastMessage: opts?.toastMessage,
    });
    if (nextBlockId) {
      const existing = savedGeoBlocks.find((b) => b.id === nextBlockId);
      if (existing) {
        const data: GeometryNodeGraphData = {
          nodes: nextNodes,
          links: nextLinks,
          sourceAddonId: (existing.data as unknown as GeometryNodeGraphData | undefined)?.sourceAddonId,
          label: existing.name,
        };
        void dataBlockActions.upsert({
          id: nextBlockId,
          name: existing.name,
          type: 'geometryNodes',
          data,
        });
      }
    }
  };

  const setNode = (nodeId: string, patch: Partial<GeometryNode>) => {
    commit(
      nodes.map((n) => (n.id === nodeId ? { ...n, ...patch, id: n.id } : n)),
      links
    );
  };

  const connect = (toNodeId: string, toSocket: string, rawSource: string) => {
    const cleaned = links.filter((l) => !(l.toNodeId === toNodeId && l.toSocket === toSocket));
    if (!rawSource) {
      commit(nodes, cleaned);
      return;
    }
    const [fromNodeId, fromSocket] = rawSource.split(':');
    if (!fromNodeId || !fromSocket) return;
    commit(nodes, [
      ...cleaned,
      {
        id: `gl-${fromNodeId}-${fromSocket}-${toNodeId}-${toSocket}`,
        fromNodeId,
        fromSocket,
        toNodeId,
        toSocket,
      },
    ]);
  };

  const addNode = (type: GeometryNodeType) => {
    const created = createDefaultGeometryNode(type);
    const outIdx = nodes.findIndex((n) => n.type === 'groupOutput');
    const next = [...nodes];
    if (outIdx >= 0 && type !== 'groupOutput') {
      next.splice(outIdx, 0, created);
    } else {
      next.push(created);
    }
    commit(next, links, { toastMessage: `Node "${created.name}" ditambahkan` });
    setAddMenuOpen(false);
  };

  const removeNode = (nodeId: string) => {
    const target = nodes.find((n) => n.id === nodeId);
    if (!target || target.type === 'groupOutput') return;
    commit(
      nodes.filter((n) => n.id !== nodeId),
      links.filter((l) => l.fromNodeId !== nodeId && l.toNodeId !== nodeId)
    );
  };

  const duplicateNode = (node: GeometryNode) => {
    if (node.type === 'groupOutput') return;
    const copyId = `geo-${node.type}-copy-${Date.now()}`;
    const clone: GeometryNode = {
      ...node,
      id: copyId,
      name: `${node.name} Copy`,
    };
    const idx = nodes.findIndex((n) => n.id === node.id);
    const next = [...nodes];
    next.splice(Math.min(idx + 1, next.length), 0, clone);
    const clonedInputs = links
      .filter((l) => l.toNodeId === node.id)
      .map((l) => ({ ...l, id: `gl-${copyId}-${l.toSocket}-${Date.now()}`, toNodeId: copyId }));
    commit(next, [...links, ...clonedInputs]);
  };

  const moveNode = (nodeId: string, dir: -1 | 1) => {
    const idx = nodes.findIndex((n) => n.id === nodeId);
    if (idx < 0) return;
    const target = nodes[idx];
    if (target.type === 'groupOutput') return;
    const nextIdx = idx + dir;
    if (nextIdx < 0 || nextIdx >= nodes.length) return;
    if (nodes[nextIdx].type === 'groupOutput') return;
    const next = [...nodes];
    const [moved] = next.splice(idx, 1);
    next.splice(nextIdx, 0, moved);
    commit(next, links);
  };

  const applyTreePreset = (species: TreeSpeciesId) => {
    const preset = TREE_PRESETS.find((p) => p.id === species) ?? TREE_PRESETS[0];
    const graph = createTreeGeometryNodeGraph({
      ...DEFAULT_TREE_PARAMS,
      ...preset.defaults,
      species: preset.id,
      seed: Math.floor(Math.random() * 9000) + 100,
    });
    commit(graph.nodes, graph.links, { toastMessage: `Geometry Nodes "${preset.label}" dimuat` });
  };

  const applyBlankGraph = () => {
    const graph = createBlankGeometryNodeGraph();
    commit(graph.nodes, graph.links, { toastMessage: 'Geometry Node graph kosong dibuat' });
  };

  const handleSaveAsDataBlock = async () => {
    if (!object || !nodes.length) return;
    const id = blockId || `geonodes-${Date.now()}`;
    const name = blockNameInput.trim() || `${object.name.replace(/ · (Batang|Daun)$/, '')} Graph`;
    const data: GeometryNodeGraphData = {
      nodes,
      links,
      label: name,
    };
    await dataBlockActions.upsert({
      id,
      name,
      type: 'geometryNodes',
      data,
    });
    commit(nodes, links, { blockId: id, toastMessage: `Geometry Nodes "${name}" disimpan ke Data-Blocks` });
    setBlockNameInput('');
    onNotify?.(`"${name}" tersimpan di Data-Blocks`);
  };

  const handleLoadDataBlock = (bId: string, name: string, raw: unknown) => {
    const data = raw as Partial<GeometryNodeGraphData> | undefined;
    if (!data || !Array.isArray(data.nodes) || !Array.isArray(data.links)) return;
    commit(data.nodes, data.links, { blockId: bId, toastMessage: `Data-Block "${name}" diterapkan` });
    setBlocksOpen(false);
  };

  const shuffleGraphSeed = () => {
    const nextSeed = Math.floor(Math.random() * 99999) + 1;
    const hasGroupInput = nodes.some((n) => n.type === 'groupInput');
    const nextNodes = nodes.map((n) => {
      if (hasGroupInput && n.type === 'groupInput') return { ...n, seed: nextSeed };
      if (!hasGroupInput && typeof n.seed === 'number') return { ...n, seed: nextSeed };
      return n;
    });
    commit(nextNodes, links, { toastMessage: `Seed diubah ke #${nextSeed % 1000}` });
  };

  const toggleCollapse = (id: string) => {
    setCollapsed((cur) => (cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id]));
  };

  const sourceOptionsFor = (targetIndex: number, targetKind: GeometrySocketKind) => {
    const allowed = new Set(KIND_COMPAT[targetKind]);
    const list: { value: string; label: string; kind: GeometrySocketKind }[] = [];
    for (let i = 0; i < targetIndex; i++) {
      const n = nodes[i];
      if (n.type === 'groupOutput') continue;
      for (const out of GEOMETRY_NODE_OUTPUTS[n.type] ?? []) {
        if (allowed.has(out.kind)) {
          list.push({
            value: `${n.id}:${out.id}`,
            label: `${n.name} · ${out.label}`,
            kind: out.kind,
          });
        }
      }
    }
    return list;
  };

  const renderNodeControls = (node: GeometryNode) => {
    const anim = `geonode:${object?.id ?? 'obj'}:${node.id}`;
    switch (node.type) {
      case 'groupInput':
        return (
          <div className="space-y-2">
            <AnimatableSlider
              id={`${anim}.seed`}
              label="Seed"
              value={readNodeField(node, 'seed', 1042)}
              min={1}
              max={9999}
              step={1}
              onChangeLive={(v) => setNode(node.id, { seed: Math.round(v) })}
              formatValue={(v) => `#${Math.round(v)}`}
              labelWidthClass="w-20"
              valueWidthClass="w-12"
            />
            <AnimatableSlider
              id={`${anim}.height`}
              label="Height"
              value={readNodeField(node, 'height', 3.8)}
              min={1.4}
              max={8.0}
              step={0.1}
              onChangeLive={(v) => setNode(node.id, { height: v })}
              formatValue={(v) => `${v.toFixed(1)}m`}
              labelWidthClass="w-20"
              valueWidthClass="w-12"
            />
            <AnimatableSlider
              id={`${anim}.radius`}
              label="Trunk R"
              value={readNodeField(node, 'radius', 0.24)}
              min={0.06}
              max={0.55}
              step={0.01}
              onChangeLive={(v) => setNode(node.id, { radius: v })}
              labelWidthClass="w-20"
              valueWidthClass="w-12"
            />
            <AnimatableSlider
              id={`${anim}.rootFlare`}
              label="Root Flare"
              value={readNodeField(node, 'rootFlare', 0.65)}
              min={0}
              max={1.3}
              step={0.05}
              onChangeLive={(v) => setNode(node.id, { rootFlare: v })}
              labelWidthClass="w-20"
              valueWidthClass="w-12"
            />
            <AnimatableSlider
              id={`${anim}.bend`}
              label="Bend"
              value={readNodeField(node, 'bend', 0.28)}
              min={0}
              max={1.2}
              step={0.02}
              onChangeLive={(v) => setNode(node.id, { bend: v })}
              labelWidthClass="w-20"
              valueWidthClass="w-12"
            />
            <AnimatableSlider
              id={`${anim}.twist`}
              label="Twist"
              value={readNodeField(node, 'twist', 0.35)}
              min={0}
              max={1.4}
              step={0.02}
              onChangeLive={(v) => setNode(node.id, { twist: v })}
              labelWidthClass="w-20"
              valueWidthClass="w-12"
            />
            <AnimatableSlider
              id={`${anim}.count`}
              label="Branches"
              value={readNodeField(node, 'count', 5)}
              min={2}
              max={8}
              step={1}
              onChangeLive={(v) => setNode(node.id, { count: Math.round(v) })}
              formatValue={(v) => `${Math.round(v)}`}
              labelWidthClass="w-20"
              valueWidthClass="w-12"
            />
            <AnimatableSlider
              id={`${anim}.size`}
              label="Leaf Size"
              value={readNodeField(node, 'size', 0.68)}
              min={0.25}
              max={1.4}
              step={0.02}
              onChangeLive={(v) => setNode(node.id, { size: v })}
              labelWidthClass="w-20"
              valueWidthClass="w-12"
            />
            <AnimatableSlider
              id={`${anim}.density`}
              label="Leaf Dens"
              value={readNodeField(node, 'density', 1.0)}
              min={0.4}
              max={2.2}
              step={0.05}
              onChangeLive={(v) => setNode(node.id, { density: v })}
              labelWidthClass="w-20"
              valueWidthClass="w-12"
            />
          </div>
        );

      case 'geoValue':
        return (
          <AnimatableSlider
            id={`${anim}.value`}
            label="Value"
            value={readNodeField(node, 'value', 1)}
            min={-5}
            max={10}
            step={0.05}
            onChangeLive={(v) => setNode(node.id, { value: v })}
            labelWidthClass="w-20"
            valueWidthClass="w-12"
          />
        );

      case 'geoMath':
        return (
          <div className="space-y-2">
            <select
              value={node.operation ?? 'multiply'}
              onChange={(e) => setNode(node.id, { operation: e.target.value as GeometryNode['operation'] })}
              className="w-full min-h-[32px] rounded-lg bg-[#141922] border border-white/10 px-2 text-xs text-slate-100"
            >
              <option value="add">Add (+)</option>
              <option value="subtract">Subtract (−)</option>
              <option value="multiply">Multiply (×)</option>
              <option value="divide">Divide (÷)</option>
            </select>
            <AnimatableSlider
              id={`${anim}.value`}
              label="Value A"
              value={readNodeField(node, 'value', 1)}
              min={-5}
              max={10}
              step={0.05}
              onChangeLive={(v) => setNode(node.id, { value: v })}
              labelWidthClass="w-20"
              valueWidthClass="w-12"
            />
            <AnimatableSlider
              id={`${anim}.valueB`}
              label="Value B"
              value={readNodeField(node, 'valueB', 1)}
              min={0.05}
              max={4}
              step={0.02}
              onChangeLive={(v) => setNode(node.id, { valueB: v })}
              labelWidthClass="w-20"
              valueWidthClass="w-12"
            />
          </div>
        );

      case 'curveLine':
        return (
          <div className="space-y-2">
            <AnimatableSlider
              id={`${anim}.segments`}
              label="Segments"
              value={readNodeField(node, 'segments', 7)}
              min={3}
              max={14}
              step={1}
              onChangeLive={(v) => setNode(node.id, { segments: Math.round(v) })}
              formatValue={(v) => `${Math.round(v)}`}
              labelWidthClass="w-20"
              valueWidthClass="w-12"
            />
            <AnimatableSlider
              id={`${anim}.tipRatio`}
              label="Tip Ratio"
              value={readNodeField(node, 'tipRatio', 0.34)}
              min={0.05}
              max={1}
              step={0.02}
              onChangeLive={(v) => setNode(node.id, { tipRatio: v })}
              labelWidthClass="w-20"
              valueWidthClass="w-12"
            />
            <AnimatableSlider
              id={`${anim}.height`}
              label="Height"
              value={readNodeField(node, 'height', 2.75)}
              min={0.5}
              max={8}
              step={0.1}
              onChangeLive={(v) => setNode(node.id, { height: v })}
              formatValue={(v) => `${v.toFixed(1)}m`}
              labelWidthClass="w-20"
              valueWidthClass="w-12"
            />
          </div>
        );

      case 'curveBend':
        return (
          <div className="space-y-2">
            <AnimatableSlider
              id={`${anim}.bend`}
              label="Bend"
              value={readNodeField(node, 'bend', 0.28)}
              min={0}
              max={1.2}
              step={0.02}
              onChangeLive={(v) => setNode(node.id, { bend: v })}
              labelWidthClass="w-20"
              valueWidthClass="w-12"
            />
            <AnimatableSlider
              id={`${anim}.twist`}
              label="Twist"
              value={readNodeField(node, 'twist', 0.35)}
              min={0}
              max={1.4}
              step={0.02}
              onChangeLive={(v) => setNode(node.id, { twist: v })}
              labelWidthClass="w-20"
              valueWidthClass="w-12"
            />
          </div>
        );

      case 'rootButtress':
        return (
          <div className="space-y-2">
            <div className="grid grid-cols-2 gap-1.5">
              {(['separate', 'welded'] as const).map((mode) => (
                <button
                  key={mode}
                  type="button"
                  onClick={() => setNode(node.id, { joinMode: mode })}
                  className={`min-h-[30px] rounded-lg border text-[10px] font-semibold ${
                    (node.joinMode ?? 'separate') === mode
                      ? 'bg-orange-500/25 border-orange-400/50 text-orange-100'
                      : 'bg-[#121720] border-white/10 text-slate-400'
                  }`}
                >
                  {mode === 'separate' ? 'Terpisah' : 'Terhubung (Boolean)'}
                </button>
              ))}
            </div>
            <AnimatableSlider
              id={`${anim}.count`}
              label="Roots"
              value={readNodeField(node, 'count', 5)}
              min={2}
              max={9}
              step={1}
              onChangeLive={(v) => setNode(node.id, { count: Math.round(v) })}
              formatValue={(v) => `${Math.round(v)}`}
              labelWidthClass="w-20"
              valueWidthClass="w-12"
            />
            <AnimatableSlider
              id={`${anim}.reach`}
              label="Reach"
              value={readNodeField(node, 'reach', 1.8)}
              min={1.0}
              max={3.5}
              step={0.05}
              onChangeLive={(v) => setNode(node.id, { reach: v })}
              labelWidthClass="w-20"
              valueWidthClass="w-12"
            />
            <AnimatableSlider
              id={`${anim}.radialSegments`}
              label="Sides"
              value={readNodeField(node, 'radialSegments', 5)}
              min={4}
              max={8}
              step={1}
              onChangeLive={(v) => setNode(node.id, { radialSegments: Math.round(v) })}
              formatValue={(v) => `${Math.round(v)}`}
              labelWidthClass="w-20"
              valueWidthClass="w-12"
            />
          </div>
        );

      case 'recursiveBranches':
        return (
          <div className="space-y-2">
            <div className="grid grid-cols-2 gap-1.5">
              {(['separate', 'welded'] as const).map((mode) => (
                <button
                  key={mode}
                  type="button"
                  onClick={() => setNode(node.id, { joinMode: mode })}
                  className={`min-h-[30px] rounded-lg border text-[10px] font-semibold ${
                    (node.joinMode ?? 'separate') === mode
                      ? 'bg-orange-500/25 border-orange-400/50 text-orange-100'
                      : 'bg-[#121720] border-white/10 text-slate-400'
                  }`}
                >
                  {mode === 'separate' ? 'Terpisah' : 'Terhubung (Boolean)'}
                </button>
              ))}
            </div>
            <AnimatableSlider
              id={`${anim}.levels`}
              label="Levels"
              value={readNodeField(node, 'levels', 2)}
              min={0}
              max={3}
              step={1}
              onChangeLive={(v) => setNode(node.id, { levels: Math.round(v) })}
              formatValue={(v) => `${Math.round(v)}`}
              labelWidthClass="w-20"
              valueWidthClass="w-12"
            />
            <AnimatableSlider
              id={`${anim}.count`}
              label="Count"
              value={readNodeField(node, 'count', 5)}
              min={2}
              max={8}
              step={1}
              onChangeLive={(v) => setNode(node.id, { count: Math.round(v) })}
              formatValue={(v) => `${Math.round(v)}`}
              labelWidthClass="w-20"
              valueWidthClass="w-12"
            />
            <AnimatableSlider
              id={`${anim}.spreadDeg`}
              label="Spread"
              value={readNodeField(node, 'spreadDeg', 52)}
              min={15}
              max={88}
              step={1}
              onChangeLive={(v) => setNode(node.id, { spreadDeg: v })}
              formatValue={(v) => `${Math.round(v)}°`}
              labelWidthClass="w-20"
              valueWidthClass="w-12"
            />
            <AnimatableSlider
              id={`${anim}.upward`}
              label="Upward"
              value={readNodeField(node, 'upward', 0.55)}
              min={-0.3}
              max={1.1}
              step={0.05}
              onChangeLive={(v) => setNode(node.id, { upward: v })}
              labelWidthClass="w-20"
              valueWidthClass="w-12"
            />
            <AnimatableSlider
              id={`${anim}.droop`}
              label="Droop"
              value={readNodeField(node, 'droop', 0.1)}
              min={-0.35}
              max={0.35}
              step={0.02}
              onChangeLive={(v) => setNode(node.id, { droop: v })}
              labelWidthClass="w-20"
              valueWidthClass="w-12"
            />
            <AnimatableSlider
              id={`${anim}.lengthRatio`}
              label="Len Ratio"
              value={readNodeField(node, 'lengthRatio', 0.64)}
              min={0.35}
              max={0.9}
              step={0.02}
              onChangeLive={(v) => setNode(node.id, { lengthRatio: v })}
              labelWidthClass="w-20"
              valueWidthClass="w-12"
            />
            <AnimatableSlider
              id={`${anim}.radiusRatio`}
              label="Rad Ratio"
              value={readNodeField(node, 'radiusRatio', 0.68)}
              min={0.35}
              max={0.95}
              step={0.02}
              onChangeLive={(v) => setNode(node.id, { radiusRatio: v })}
              labelWidthClass="w-20"
              valueWidthClass="w-12"
            />
            <AnimatableSlider
              id={`${anim}.radialSegments`}
              label="Tube Sides"
              value={readNodeField(node, 'radialSegments', 7)}
              min={5}
              max={10}
              step={1}
              onChangeLive={(v) => setNode(node.id, { radialSegments: Math.round(v) })}
              formatValue={(v) => `${Math.round(v)}`}
              labelWidthClass="w-20"
              valueWidthClass="w-12"
            />
            <label className="flex items-center gap-2 text-[10px] text-slate-300 pt-0.5">
              <input
                type="checkbox"
                checked={node.includeTip !== false}
                onChange={(e) => setNode(node.id, { includeTip: e.target.checked })}
                className="rounded border-white/20 bg-[#141922]"
              />
              Sertakan titik daun puncak
            </label>
          </div>
        );

      case 'curveToMesh':
        return (
          <div className="space-y-2">
            <AnimatableSlider
              id={`${anim}.radialSegments`}
              label="Sides"
              value={readNodeField(node, 'radialSegments', 7)}
              min={5}
              max={10}
              step={1}
              onChangeLive={(v) => setNode(node.id, { radialSegments: Math.round(v) })}
              formatValue={(v) => `${Math.round(v)}`}
              labelWidthClass="w-20"
              valueWidthClass="w-12"
            />
            <label className="flex items-center gap-2 text-[10px] text-slate-300">
              <input
                type="checkbox"
                checked={node.capBottom !== false}
                onChange={(e) => setNode(node.id, { capBottom: e.target.checked })}
                className="rounded border-white/20 bg-[#141922]"
              />
              Tutup alas bawah (watertight)
            </label>
          </div>
        );

      case 'pineTiers':
        return (
          <div className="space-y-2">
            <AnimatableSlider
              id={`${anim}.count`}
              label="Tiers"
              value={readNodeField(node, 'count', 7)}
              min={3}
              max={10}
              step={1}
              onChangeLive={(v) => setNode(node.id, { count: Math.round(v) })}
              formatValue={(v) => `${Math.round(v)}`}
              labelWidthClass="w-20"
              valueWidthClass="w-12"
            />
            <AnimatableSlider
              id={`${anim}.startT`}
              label="Start T"
              value={readNodeField(node, 'startT', 0.28)}
              min={0.05}
              max={0.6}
              step={0.02}
              onChangeLive={(v) => setNode(node.id, { startT: v })}
              labelWidthClass="w-20"
              valueWidthClass="w-12"
            />
            <AnimatableSlider
              id={`${anim}.radialSegments`}
              label="Skirt Segs"
              value={readNodeField(node, 'radialSegments', 12)}
              min={6}
              max={20}
              step={1}
              onChangeLive={(v) => setNode(node.id, { radialSegments: Math.round(v) })}
              formatValue={(v) => `${Math.round(v)}`}
              labelWidthClass="w-20"
              valueWidthClass="w-12"
            />
          </div>
        );

      case 'curveToPoints':
        return (
          <div className="space-y-2">
            <AnimatableSlider
              id={`${anim}.count`}
              label="Count"
              value={readNodeField(node, 'count', 7)}
              min={1}
              max={20}
              step={1}
              onChangeLive={(v) => setNode(node.id, { count: Math.round(v) })}
              formatValue={(v) => `${Math.round(v)}`}
              labelWidthClass="w-20"
              valueWidthClass="w-12"
            />
            <AnimatableSlider
              id={`${anim}.radialCount`}
              label="Ring N"
              value={readNodeField(node, 'radialCount', 5)}
              min={1}
              max={10}
              step={1}
              onChangeLive={(v) => setNode(node.id, { radialCount: Math.round(v) })}
              formatValue={(v) => `${Math.round(v)}`}
              labelWidthClass="w-20"
              valueWidthClass="w-12"
            />
            <AnimatableSlider
              id={`${anim}.radialOffset`}
              label="Ring Off"
              value={readNodeField(node, 'radialOffset', 0.72)}
              min={0}
              max={2.0}
              step={0.05}
              onChangeLive={(v) => setNode(node.id, { radialOffset: v })}
              labelWidthClass="w-20"
              valueWidthClass="w-12"
            />
          </div>
        );

      case 'distributeFoliage':
        return (
          <div className="space-y-2">
            <div className="grid grid-cols-2 gap-1.5">
              {(['clusters', 'cards'] as const).map((style) => (
                <button
                  key={style}
                  type="button"
                  onClick={() => setNode(node.id, { leafStyle: style })}
                  className={`min-h-[30px] rounded-lg border text-[10px] font-semibold ${
                    (node.leafStyle ?? 'clusters') === style
                      ? 'bg-lime-500/25 border-lime-400/50 text-lime-100'
                      : 'bg-[#121720] border-white/10 text-slate-400'
                  }`}
                >
                  {style === 'clusters' ? 'Cluster Puff' : 'Kartu Daun (UV 0–1)'}
                </button>
              ))}
            </div>
            <AnimatableSlider
              id={`${anim}.size`}
              label="Size"
              value={readNodeField(node, 'size', 0.68)}
              min={0.2}
              max={1.5}
              step={0.02}
              onChangeLive={(v) => setNode(node.id, { size: v })}
              labelWidthClass="w-20"
              valueWidthClass="w-12"
            />
            <AnimatableSlider
              id={`${anim}.density`}
              label="Density"
              value={readNodeField(node, 'density', 1.0)}
              min={0.3}
              max={2.2}
              step={0.05}
              onChangeLive={(v) => setNode(node.id, { density: v })}
              labelWidthClass="w-20"
              valueWidthClass="w-12"
            />
            <label className="flex items-center gap-2 text-[10px] text-slate-300">
              <input
                type="checkbox"
                checked={Boolean(node.droopCards)}
                onChange={(e) => setNode(node.id, { droopCards: e.target.checked })}
                className="rounded border-white/20 bg-[#141922]"
              />
              Daun menggantung (gaya willow)
            </label>
          </div>
        );

      case 'transformGeometry': {
        const loc = node.location ?? [0, 0, 0];
        const rot = node.rotation ?? [0, 0, 0];
        const scl = node.scale ?? [1, 1, 1];
        return (
          <div className="space-y-1.5">
            {(['X', 'Y', 'Z'] as const).map((axis, i) => (
              <AnimatableSlider
                key={`loc-${axis}`}
                id={`${anim}.loc${axis}`}
                label={`Loc ${axis}`}
                value={loc[i]}
                min={-5}
                max={5}
                step={0.05}
                onChangeLive={(v) => {
                  const next: [number, number, number] = [...loc];
                  next[i] = v;
                  setNode(node.id, { location: next });
                }}
                labelWidthClass="w-16"
                valueWidthClass="w-11"
              />
            ))}
            {(['X', 'Y', 'Z'] as const).map((axis, i) => (
              <AnimatableSlider
                key={`rot-${axis}`}
                id={`${anim}.rot${axis}`}
                label={`Rot ${axis}`}
                value={rot[i]}
                min={-180}
                max={180}
                step={1}
                onChangeLive={(v) => {
                  const next: [number, number, number] = [...rot];
                  next[i] = v;
                  setNode(node.id, { rotation: next });
                }}
                formatValue={(v) => `${Math.round(v)}°`}
                labelWidthClass="w-16"
                valueWidthClass="w-11"
              />
            ))}
            <AnimatableSlider
              id={`${anim}.scaleAll`}
              label="Scale"
              value={scl[0]}
              min={0.1}
              max={3}
              step={0.05}
              onChangeLive={(v) => setNode(node.id, { scale: [v, v, v] })}
              labelWidthClass="w-16"
              valueWidthClass="w-11"
            />
          </div>
        );
      }

      default:
        return null;
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-[#0e1218]/95 backdrop-blur-md flex flex-col">
      {/* Header */}
      <div className="shrink-0 px-3 py-2.5 border-b border-white/10 bg-[#141922] flex items-center gap-2">
        <div className="w-8 h-8 rounded-lg bg-cyan-500/15 border border-cyan-400/35 text-cyan-300 flex items-center justify-center shrink-0">
          <GitBranch className="w-4 h-4" />
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5">
            <h2 className="text-xs font-bold text-slate-100 truncate">Geometry Nodes</h2>
            {sharedObjects.length > 1 && (
              <span className="text-[9px] font-semibold px-1.5 py-0.5 rounded bg-cyan-500/15 border border-cyan-400/30 text-cyan-200 shrink-0">
                {sharedObjects.length} objek terhubung
              </span>
            )}
          </div>
          <select
            aria-label="Pilih objek Geometry Nodes"
            value={object?.id ?? ''}
            onChange={(e) => onSelectObject(e.target.value)}
            className="mt-0.5 max-w-full bg-transparent text-[11px] text-slate-300 focus:outline-none truncate"
          >
            {objects.map((o) => (
              <option key={o.id} value={o.id} className="bg-[#141922]">
                {o.name}
                {o.geometryOutputRole === 'primary'
                  ? ' [Output: Primary]'
                  : o.geometryOutputRole === 'secondary'
                  ? ' [Output: Secondary]'
                  : ''}
              </option>
            ))}
          </select>
        </div>

        <button
          type="button"
          onClick={() => setBlocksOpen((v) => !v)}
          className="min-h-[34px] px-2.5 rounded-lg bg-[#1d2430] hover:bg-[#273142] border border-white/10 text-sky-200 text-[10px] font-semibold flex items-center gap-1 shrink-0"
        >
          <Database className="w-3.5 h-3.5" />
          <span className="hidden sm:inline">Data-Blocks</span>
        </button>

        {nodes.length > 0 && (
          <button
            type="button"
            onClick={shuffleGraphSeed}
            title="Acak seed"
            className="w-8 h-8 rounded-lg bg-[#1d2430] hover:bg-[#273142] border border-white/10 text-emerald-200 flex items-center justify-center shrink-0"
          >
            <Shuffle className="w-3.5 h-3.5" />
          </button>
        )}

        <button
          type="button"
          onClick={onClose}
          aria-label="Tutup Geometry Nodes"
          className="w-8 h-8 rounded-lg bg-[#1d2430] hover:bg-red-500/20 border border-white/10 text-slate-200 flex items-center justify-center shrink-0"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Data-Blocks drawer */}
      {blocksOpen && (
        <div className="shrink-0 px-3 py-2.5 bg-[#111620] border-b border-white/10 space-y-2">
          <div className="flex gap-1.5">
            <input
              value={blockNameInput}
              onChange={(e) => setBlockNameInput(e.target.value)}
              placeholder="Nama Geometry Node Data-Block..."
              className="flex-1 min-h-[34px] rounded-lg bg-[#1a212e] border border-white/10 px-2.5 text-xs text-slate-100"
            />
            <button
              type="button"
              onClick={() => void handleSaveAsDataBlock()}
              className="min-h-[34px] px-3 rounded-lg bg-sky-500/25 hover:bg-sky-500/35 border border-sky-400/40 text-sky-100 text-[11px] font-semibold shrink-0"
            >
              Simpan
            </button>
          </div>
          {savedGeoBlocks.length > 0 && (
            <div className="max-h-36 overflow-y-auto space-y-1">
              {savedGeoBlocks.map((b) => (
                <div
                  key={b.id}
                  className="flex items-center gap-2 rounded-lg bg-[#19202b] border border-white/10 px-2.5 py-1.5"
                >
                  <GitBranch className="w-3.5 h-3.5 text-cyan-300 shrink-0" />
                  <span className="text-[11px] text-slate-200 truncate flex-1">{b.name}</span>
                  <button
                    type="button"
                    onClick={() => handleLoadDataBlock(b.id, b.name, b.data)}
                    className="min-h-[26px] px-2 rounded bg-cyan-500/20 text-cyan-200 text-[10px] font-semibold"
                  >
                    Pakai
                  </button>
                  <button
                    type="button"
                    onClick={() => void dataBlockActions.remove(b.id)}
                    aria-label={`Hapus ${b.name}`}
                    className="w-7 h-7 rounded hover:bg-red-500/20 text-slate-400 hover:text-red-300 flex items-center justify-center"
                  >
                    <Trash2 className="w-3 h-3" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Preset strip */}
      <div className="shrink-0 px-3 py-2 border-b border-white/10 bg-[#121720] flex items-center gap-1.5 overflow-x-auto [scrollbar-width:thin]">
        <button
          type="button"
          onClick={() => setAddMenuOpen((v) => !v)}
          className="shrink-0 min-h-[32px] px-2.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-[11px] font-bold flex items-center gap-1"
        >
          <Plus className="w-3.5 h-3.5" />
          Tambah Node
        </button>
        {TREE_PRESETS.map((preset) => (
          <button
            key={preset.id}
            type="button"
            onClick={() => applyTreePreset(preset.id)}
            className="shrink-0 min-h-[32px] px-2.5 rounded-lg bg-[#1c2330] hover:bg-[#252f40] border border-white/10 text-slate-200 text-[10px] font-semibold flex items-center gap-1.5"
          >
            <span className="w-2 h-2 rounded-full" style={{ backgroundColor: preset.swatch }} />
            {preset.label}
          </button>
        ))}
        <button
          type="button"
          onClick={applyBlankGraph}
          className="shrink-0 min-h-[32px] px-2.5 rounded-lg bg-[#1c2330] hover:bg-[#252f40] border border-white/10 text-slate-400 text-[10px] font-semibold"
        >
          Graph Kosong
        </button>
      </div>

      {/* Add Node Category Panel */}
      {addMenuOpen && (
        <div className="shrink-0 max-h-64 overflow-y-auto px-3 py-2.5 bg-[#10151d] border-b border-white/15 space-y-2.5">
          {GEOMETRY_NODE_GROUPS.map((grp) => (
            <div key={grp.title}>
              <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-1">
                {grp.title}
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                {grp.items.map((item) => (
                  <button
                    key={item.type}
                    type="button"
                    onClick={() => addNode(item.type)}
                    className={`text-left rounded-lg border px-2.5 py-2 bg-[#1a212c] hover:bg-[#222b3a] ${GEOMETRY_NODE_COLORS[item.type]}`}
                  >
                    <div className="text-[11px] font-semibold text-slate-100">{item.label}</div>
                    <div className="text-[10px] text-slate-400 leading-tight">{item.description}</div>
                  </button>
                ))}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Main vertical mobile-first card stack */}
      <div className="flex-1 overflow-y-auto px-3 py-3 space-y-2.5">
        {sharedObjects.length > 1 && (
          <label className="flex items-center gap-2 rounded-xl bg-cyan-500/10 border border-cyan-400/25 px-3 py-2 text-[11px] text-cyan-100">
            <input
              type="checkbox"
              checked={applyToShared}
              onChange={(e) => setApplyToShared(e.target.checked)}
              className="rounded border-cyan-300/40 bg-[#141922]"
            />
            <span>
              Sinkronkan perubahan ke semua objek yang berbagi Data-Block ini (
              {sharedObjects.map((o) => o.name).join(', ')})
            </span>
          </label>
        )}

        {nodes.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-white/15 bg-[#151b24] p-6 text-center space-y-3">
            <GitBranch className="w-8 h-8 text-cyan-400/70 mx-auto" />
            <div className="space-y-1">
              <h3 className="text-sm font-semibold text-slate-100">
                Objek ini belum memiliki Geometry Nodes
              </h3>
              <p className="text-xs text-slate-400 max-w-md mx-auto">
                Muat contoh pohon prosedural (sudah terpecah menjadi node kurva, akar, cabang, & daun) atau mulai dari graph kosong.
              </p>
            </div>
            <div className="flex flex-wrap justify-center gap-2">
              <button
                type="button"
                onClick={() => applyTreePreset('fantasy_oak')}
                className="min-h-[38px] px-4 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-bold"
              >
                Muat Tree Oak (Nodes)
              </button>
              <button
                type="button"
                onClick={applyBlankGraph}
                className="min-h-[38px] px-4 rounded-xl bg-[#242c3a] hover:bg-[#2d3748] border border-white/10 text-slate-100 text-xs font-semibold"
              >
                Mulai Kosong
              </button>
            </div>
          </div>
        ) : (
          <div className="max-w-2xl mx-auto space-y-2.5 pb-6">
            {nodes.map((node, index) => {
              const isCollapsed = collapsed.includes(node.id);
              const nodeInputs = GEOMETRY_NODE_INPUTS[node.type] ?? [];
              const nodeOutputs = GEOMETRY_NODE_OUTPUTS[node.type] ?? [];
              return (
                <div
                  key={node.id}
                  className={`rounded-xl border bg-[#171d26] overflow-hidden ${GEOMETRY_NODE_COLORS[node.type]}`}
                >
                  {/* Node header */}
                  <div className="flex items-center gap-1.5 px-2.5 py-2 bg-[#1c2330] border-b border-white/5">
                    <button
                      type="button"
                      onClick={() => toggleCollapse(node.id)}
                      className="text-slate-300 hover:text-white p-0.5"
                      aria-label={isCollapsed ? 'Buka node' : 'Ciutkan node'}
                    >
                      {isCollapsed ? (
                        <ChevronRight className="w-4 h-4" />
                      ) : (
                        <ChevronDown className="w-4 h-4" />
                      )}
                    </button>
                    <input
                      value={node.name}
                      onChange={(e) => setNode(node.id, { name: e.target.value })}
                      className="min-w-0 flex-1 bg-transparent text-xs font-semibold text-slate-100 focus:outline-none"
                    />
                    <span className="text-[9px] uppercase tracking-wider text-slate-400 hidden sm:inline">
                      {node.type}
                    </span>
                    {node.type !== 'groupOutput' && (
                      <div className="flex items-center gap-0.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => moveNode(node.id, -1)}
                          className="w-7 h-7 rounded hover:bg-white/10 text-slate-400 flex items-center justify-center"
                          title="Geser atas"
                        >
                          <ArrowUp className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => moveNode(node.id, 1)}
                          className="w-7 h-7 rounded hover:bg-white/10 text-slate-400 flex items-center justify-center"
                          title="Geser bawah"
                        >
                          <ArrowDown className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => duplicateNode(node)}
                          className="w-7 h-7 rounded hover:bg-white/10 text-slate-400 flex items-center justify-center"
                          title="Duplikasi"
                        >
                          <Copy className="w-3 h-3" />
                        </button>
                        <button
                          type="button"
                          onClick={() => removeNode(node.id)}
                          className="w-7 h-7 rounded hover:bg-red-500/20 text-slate-400 hover:text-red-300 flex items-center justify-center"
                          title="Hapus node"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    )}
                  </div>

                  {!isCollapsed && (
                    <div className="p-2.5 space-y-2.5">
                      {/* Input sockets */}
                      {nodeInputs.length > 0 && (
                        <div className="space-y-1.5">
                          {nodeInputs.map((inp) => {
                            const linked = links.find(
                              (l) => l.toNodeId === node.id && l.toSocket === inp.id
                            );
                            const currentValue = linked
                              ? `${linked.fromNodeId}:${linked.fromSocket}`
                              : '';
                            const opts = sourceOptionsFor(index, inp.kind);
                            return (
                              <div key={inp.id} className="flex items-center gap-2">
                                <span
                                  className={`w-2.5 h-2.5 rounded-full shrink-0 ${GEOMETRY_SOCKET_DOT_CLASS[inp.kind]}`}
                                />
                                <span className="text-[10px] text-slate-300 w-24 shrink-0 truncate">
                                  {inp.label}
                                </span>
                                <select
                                  value={currentValue}
                                  onChange={(e) => connect(node.id, inp.id, e.target.value)}
                                  className="min-w-0 flex-1 min-h-[28px] rounded-md bg-[#11161f] border border-white/10 px-2 text-[10px] text-slate-200"
                                >
                                  <option value="">— Nilai Lokal —</option>
                                  {opts.map((o) => (
                                    <option key={o.value} value={o.value}>
                                      {o.label}
                                    </option>
                                  ))}
                                </select>
                              </div>
                            );
                          })}
                        </div>
                      )}

                      {/* Node parameters */}
                      {renderNodeControls(node)}

                      {/* Output socket legend */}
                      {nodeOutputs.length > 0 && (
                        <div className="flex flex-wrap gap-1.5 pt-1 border-t border-white/5">
                          {nodeOutputs.map((out) => (
                            <span
                              key={out.id}
                              className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-[#121720] border border-white/5 text-[9px] text-slate-300"
                            >
                              <span
                                className={`w-2 h-2 rounded-full ${GEOMETRY_SOCKET_DOT_CLASS[out.kind]}`}
                              />
                              {out.label}
                            </span>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Compact editor footer */}
      <div className="shrink-0 px-3 py-2 border-t border-white/10 bg-[#141922] flex items-center justify-between gap-2 text-[10px] text-slate-400">
        <div className="truncate">
          {stats ? (
            <span>
              Primary: {stats.primaryVerts}v/{stats.primaryFaces}f · Secondary:{' '}
              {stats.secondaryVerts}v/{stats.secondaryFaces}f · {stats.nodeCount} nodes ·{' '}
              {stats.evalMs.toFixed(1)}ms
            </span>
          ) : (
            <span>Belum ada output geometry</span>
          )}
        </div>
        {nodes.length > 0 && (
          <button
            type="button"
            onClick={() => commit(nodes, links, { toastMessage: 'Geometry Nodes dievaluasi ulang' })}
            className="shrink-0 min-h-[30px] px-2.5 rounded-lg bg-[#1e2634] hover:bg-[#273142] border border-white/10 text-emerald-200 font-semibold flex items-center gap-1"
          >
            <RefreshCw className="w-3 h-3" />
            Evaluate
          </button>
        )}
      </div>
    </div>
  );
};
